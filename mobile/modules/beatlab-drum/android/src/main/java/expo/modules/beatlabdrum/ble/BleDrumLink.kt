package expo.modules.beatlabdrum.ble

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import android.os.SystemClock
import expo.modules.beatlabdrum.DrumStream
import expo.modules.beatlabdrum.protocol.M2P2Parser
import java.util.UUID

/**
 * The sensor drum over Bluetooth LE: the Android counterpart of DrumBluetooth.swift.
 *
 * - Scans without a service filter, as iOS does: the mat is known to advertise its name ("JQ-…"),
 *   whether it lists FFF0 in the advertisement is not. FFF0 alone is not taken as a drum either:
 *   many generic BLE modules use that number.
 * - Connects, enables notifications on FFF1 and decodes the M2P2 records they carry. Every 8-bit
 *   record becomes `AA 55 03 99` + 1024 pressure bytes, the same frame the USB line carries, so
 *   DrumSession's reader does not know which transport it has.
 * - Other JQ sensors (e.g. 16 x 16 pads with an attitude sensor) use the same names and service
 *   numbers but stream another format. [open] only reports success once a valid M2P2 record has
 *   arrived; a peripheral that sends something else is left off the list for the rest of the run.
 * - [devices] is ordered best first: the drum used last, drums used before, those that advertise
 *   FFF0, then the strongest signal.
 */
@SuppressLint("MissingPermission")   // the module checks BLUETOOTH_SCAN / BLUETOOTH_CONNECT before calling in
class BleDrumLink(private val context: Context) : DrumStream {
  companion object {
    val SERVICE: UUID = UUID.fromString("0000fff0-0000-1000-8000-00805f9b34fb")
    val NOTIFY: UUID = UUID.fromString("0000fff1-0000-1000-8000-00805f9b34fb")
    private val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    /** The name the drums advertise with (DrumBluetooth.namePrefix). */
    const val NAME_PREFIX = "JQ-"
    private const val READY_TIMEOUT_MS = 20_000L
    /** A drum not heard for this long has been switched off or carried away (iOS: staleSeconds). */
    private const val STALE_MS = 6_000L
    /** At most one list update per this interval, besides a newly found drum. */
    private const val LIST_INTERVAL_MS = 1_500L
    private const val MAX_QUEUED = 64 * M2P2Parser.WIRE
    private const val KNOWN_STORE = "beatlab.drum.bluetooth"
    private const val KNOWN_KEY = "known"
    private const val LAST_KEY = "last"
    /** How long a newly subscribed peripheral has to send one valid M2P2 record. */
    private const val VERIFY_MS = 3_000L
    /**
     * This much data without a valid record: another format. A drum sends a record every 11 ms, 44 – 130
     * bytes at rest and up to about 1.1 KB while pressed hard; the first one may arrive cut off.
     */
    private const val VERIFY_BYTES = 4096L
    private val SERVICE_UUID = ParcelUuid(SERVICE)
  }

  /** What the module shows in its device list. `rssi` is smoothed. */
  data class Found(val address: String, val name: String, val rssi: Int, val lastSeen: Long, val advertised: Boolean = false)

  /**
   * Why [open] gave no drum. [tryAnother]: the peripheral is not a drum or stayed silent, another one
   * may do. [notDrum]: it sent data in another format.
   */
  data class OpenFailure(val message: String, val tryAnother: Boolean, val notDrum: Boolean = false)

  interface Listener {
    /** The list of drums changed; the module re-emits it. */
    fun onDevices(link: BleDrumLink)
    /** The link dropped after a successful open. */
    fun onLost(link: BleDrumLink, message: String)
  }

  var listener: Listener? = null

  private val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
  private val adapter: BluetoothAdapter? = manager?.adapter
  private val prefs = context.getSharedPreferences(KNOWN_STORE, Context.MODE_PRIVATE)

  // ---- stream state, guarded by `lock` ----
  private val lock = Object()
  private val queue = ByteArray(MAX_QUEUED)
  private var head = 0
  private var size = 0
  private var closed = false
  private var failure: String? = null
  private var ready = false
  @Volatile private var opened = false

  private var gatt: BluetoothGatt? = null
  private val parser = M2P2Parser { frame, width, _ -> onRecord(frame, width) }

  /** Records decoded / rejected, for the stats line. */
  val records: Long get() = parser.frames
  val rejected: Long get() = parser.invalidFrames + sixteenBit
  @Volatile var sixteenBit = 0L; private set
  /** Bytes received since [open] began, for the check that the peripheral is a drum. */
  @Volatile private var bytesIn = 0L

  // ---- scan state ----
  @Volatile private var scanning = false
  private val found = LinkedHashMap<String, Found>()
  private var lastList = 0L

  fun isSupported(): Boolean =
    adapter != null && context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)

  /** "unsupported", "off" or "ready". Permission is checked by the module. */
  fun state(): String = when {
    !isSupported() -> "unsupported"
    adapter?.isEnabled != true -> "off"
    else -> "ready"
  }

  /** Drums heard in the last few seconds, best first (see the class comment). */
  fun devices(): List<Found> {
    val now = SystemClock.elapsedRealtime()
    val known = known()
    val last = prefs.getString(LAST_KEY, null)
    return synchronized(found) {
      found.values.removeAll { now - it.lastSeen > STALE_MS || it.address in notDrums }
      // Within 6 dB counts as equal, so two drums at a similar distance do not swap places all the time.
      found.values.sortedWith(
        compareByDescending<Found> { it.address == last }
          .thenByDescending { it.address in known }
          .thenByDescending { it.advertised }
          .thenByDescending { Math.round(it.rssi / 6.0) }
          .thenBy { it.name }
      )
    }
  }

  /** Peripherals that sent data which is not M2P2 during this run. */
  private val notDrums: MutableSet<String> = java.util.Collections.synchronizedSet(HashSet())

  private fun known(): Set<String> = prefs.getStringSet(KNOWN_KEY, emptySet()) ?: emptySet()

  private fun remember(address: String) {
    val next = known().toMutableSet()
    next.add(address)
    prefs.edit().putStringSet(KNOWN_KEY, next).putString(LAST_KEY, address).apply()
  }

  /** [address] streams another format: off the list for this run, and no longer remembered as a drum. */
  private fun forget(address: String) {
    notDrums.add(address)
    val next = known().toMutableSet()
    val editor = prefs.edit()
    if (next.remove(address)) editor.putStringSet(KNOWN_KEY, next)
    if (prefs.getString(LAST_KEY, null) == address) editor.remove(LAST_KEY)
    editor.apply()
    synchronized(found) { found.remove(address) }
    listener?.onDevices(this)
  }

  fun startScan(): Boolean {
    val ble = adapter?.takeIf { it.isEnabled }?.bluetoothLeScanner ?: return false
    if (scanning) return true
    val settings = ScanSettings.Builder()
      .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
      .build()
    return try {
      // No filter: see the class comment.
      ble.startScan(null, settings, scanCallback)
      scanning = true
      true
    } catch (_: Exception) {
      scanning = false
      false
    }
  }

  fun stopScan() {
    if (!scanning) return
    scanning = false
    try {
      adapter?.bluetoothLeScanner?.stopScan(scanCallback)
    } catch (_: Exception) {
      // the adapter may have gone away
    }
  }

  /**
   * Connects to the drum at [address], waits until its notifications are on and until they carry
   * a valid M2P2 record. Returns null when the drum is ready, or what went wrong.
   */
  fun open(address: String, timeoutMs: Long = READY_TIMEOUT_MS): OpenFailure? {
    val ble = adapter ?: return OpenFailure("这台设备没有蓝牙", false)
    val device: BluetoothDevice = try {
      ble.getRemoteDevice(address)
    } catch (_: IllegalArgumentException) {
      return OpenFailure("找不到这个蓝牙设备", true)
    }
    stopScan()
    synchronized(lock) {
      closed = false
      failure = null
      ready = false
      head = 0
      size = 0
    }
    opened = false
    synchronized(parser) { parser.reset() }
    sixteenBit = 0
    bytesIn = 0
    val created = device.connectGatt(context, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
      ?: return OpenFailure("无法连接这个蓝牙设备", true)
    gatt = created
    val deadline = SystemClock.elapsedRealtime() + timeoutMs
    synchronized(lock) {
      while (!ready && failure == null && SystemClock.elapsedRealtime() < deadline) lock.wait(200)
      val message = failure ?: if (!ready) "连接蓝牙鼓超时。确认鼓已开机并靠近手机，再点“连接鼓”" else null
      if (message != null) {
        closeGatt()
        return OpenFailure(message, false)
      }
    }
    // Notifications are on: the data has to be the drum's before the link is used.
    val verifyUntil = SystemClock.elapsedRealtime() + VERIFY_MS
    while (synchronized(parser) { parser.frames } == 0L) {
      val lost = synchronized(lock) { failure }
      if (lost != null) {
        closeGatt()
        return OpenFailure(lost, false)
      }
      val now = SystemClock.elapsedRealtime()
      if (bytesIn >= VERIFY_BYTES || (bytesIn > 0 && now >= verifyUntil)) {
        closeGatt()
        forget(address)
        return OpenFailure("这个蓝牙设备不是鼓（数据格式不同），已跳过", true, notDrum = true)
      }
      if (now >= verifyUntil) {
        closeGatt()
        return OpenFailure("连上了，但鼓没有发数据。请重新打开鼓的电源再试", true)
      }
      Thread.sleep(20)
    }
    opened = true
    remember(address)
    return null
  }

  // ---- DrumStream ----

  override val packetSize: Int get() = 128

  override fun read(buffer: ByteArray, timeoutMs: Int): Int {
    synchronized(lock) {
      val deadline = SystemClock.elapsedRealtime() + timeoutMs
      while (size == 0 && !closed) {
        val left = deadline - SystemClock.elapsedRealtime()
        if (left <= 0) return 0
        lock.wait(left)
      }
      if (size == 0) return -1
      val count = minOf(buffer.size, size)
      val first = minOf(count, queue.size - head)
      System.arraycopy(queue, head, buffer, 0, first)
      if (count > first) System.arraycopy(queue, 0, buffer, first, count - first)
      head = (head + count) % queue.size
      size -= count
      return count
    }
  }

  override fun close() {
    stopScan()
    opened = false
    closeGatt()
  }

  private fun closeGatt() {
    val current = gatt
    gatt = null
    synchronized(lock) {
      closed = true
      size = 0
      lock.notifyAll()
    }
    if (current != null) {
      try { current.disconnect() } catch (_: Exception) { /* already gone */ }
      try { current.close() } catch (_: Exception) { /* closing twice is harmless */ }
    }
  }

  // ---- records to frames ----

  private fun onRecord(frame: ByteArray, width: Int) {
    if (width != 1) {
      // Two bytes per point: decoded and checked, but the 8-bit detector cannot play it (as on iOS).
      sixteenBit += 1
      return
    }
    synchronized(lock) {
      if (closed) return
      // Nothing is reading: drop whole old frames rather than grow, so the reader stays on frame boundaries.
      while (size + M2P2Parser.WIRE > queue.size) {
        head = (head + M2P2Parser.WIRE) % queue.size
        size -= M2P2Parser.WIRE
      }
      var tail = (head + size) % queue.size
      for (index in 0 until M2P2Parser.WIRE) {
        queue[tail] = frame[index]
        tail = if (tail + 1 == queue.size) 0 else tail + 1
      }
      size += M2P2Parser.WIRE
      lock.notifyAll()
    }
  }

  private fun fail(message: String) {
    synchronized(lock) {
      if (failure == null) failure = message
      lock.notifyAll()
    }
  }

  private val gattCallback = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
      if (newState == BluetoothProfile.STATE_CONNECTED) {
        // A larger MTU lets one notification carry a whole record; discovery follows the answer.
        if (!gatt.requestMtu(247)) gatt.discoverServices()
        return
      }
      if (newState == BluetoothProfile.STATE_DISCONNECTED) {
        val wasOpen = opened
        fail(if (status == 133) "连不上这个鼓（133）。请重新打开鼓的电源再试" else "鼓的蓝牙连接断开了")
        if (wasOpen) {
          opened = false
          listener?.onLost(this@BleDrumLink, "鼓的蓝牙连接断开了")
        }
      }
    }

    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
      gatt.discoverServices()
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
      if (status != BluetoothGatt.GATT_SUCCESS) return fail("读不到鼓的蓝牙服务（$status）")
      val characteristic = gatt.getService(SERVICE)?.getCharacteristic(NOTIFY)
        ?: return fail("这个设备没有鼓的数据服务（FFF0 / FFF1），可能不是传感器鼓")
      if (!gatt.setCharacteristicNotification(characteristic, true)) return fail("无法打开鼓的数据通知")
      val descriptor = characteristic.getDescriptor(CCCD)
      if (descriptor == null) {
        // Some modules notify without a CCCD; take the link as ready and let the data say.
        synchronized(lock) { ready = true; lock.notifyAll() }
        return
      }
      val written = if (Build.VERSION.SDK_INT >= 33) {
        gatt.writeDescriptor(descriptor, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == BluetoothGatt.GATT_SUCCESS
      } else {
        @Suppress("DEPRECATION")
        descriptor.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        @Suppress("DEPRECATION")
        gatt.writeDescriptor(descriptor)
      }
      if (!written) fail("无法打开鼓的数据通知")
    }

    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
      if (descriptor.uuid != CCCD) return
      if (status != BluetoothGatt.GATT_SUCCESS) return fail("鼓没有接受数据通知的开关（$status）")
      synchronized(lock) { ready = true; lock.notifyAll() }
    }

    // Android 13 added a second callback; older systems call only the first. Each feeds the parser once.
    @Deprecated("Deprecated in Java")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
      if (Build.VERSION.SDK_INT >= 33 || characteristic.uuid != NOTIFY) return
      @Suppress("DEPRECATION")
      val value = characteristic.value ?: return
      bytesIn += value.size
      synchronized(parser) { parser.push(value) }
    }

    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) {
      if (characteristic.uuid != NOTIFY) return
      bytesIn += value.size
      synchronized(parser) { parser.push(value) }
    }
  }

  private val scanCallback = object : ScanCallback() {
    override fun onScanResult(callbackType: Int, result: ScanResult) {
      val device = result.device ?: return
      if (device.address in notDrums) return
      val name = result.scanRecord?.deviceName ?: try { device.name } catch (_: SecurityException) { null }
      val isDrum = name?.startsWith(NAME_PREFIX) == true || device.address in known()
      if (!isDrum) return
      val advertised = result.scanRecord?.serviceUuids?.contains(SERVICE_UUID) == true
      val now = SystemClock.elapsedRealtime()
      val isNew: Boolean
      synchronized(found) {
        val before = found[device.address]
        isNew = before == null
        val rssi = if (before == null) result.rssi else Math.round(before.rssi * 0.7 + result.rssi * 0.3).toInt()
        found[device.address] = Found(device.address, name ?: "JQ 鼓垫", rssi, now, advertised || before?.advertised == true)
      }
      if (isNew || now - lastList >= LIST_INTERVAL_MS) {
        lastList = now
        listener?.onDevices(this@BleDrumLink)
      }
    }

    override fun onScanFailed(errorCode: Int) {
      scanning = false
      listener?.onDevices(this@BleDrumLink)
    }
  }
}
