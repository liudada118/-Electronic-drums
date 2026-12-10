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
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Build
import android.os.ParcelUuid
import expo.modules.beatlabdrum.DrumStream
import java.io.Closeable
import java.util.ArrayDeque
import java.util.UUID

/**
 * The sensor drum over Bluetooth LE, the same link DrumBluetooth.swift opens on iOS:
 * service FFF0, notify characteristic FFF1, no start command (the mat streams on its own).
 *
 * The GATT callbacks arrive on binder threads; read() is a blocking drain of what they delivered,
 * so DrumSession's frame reader does not know which transport it has.
 */
@SuppressLint("MissingPermission")   // the module asks for BLUETOOTH_SCAN / BLUETOOTH_CONNECT first
class BleDrumLink(private val context: Context) : DrumStream {
  companion object {
    val SERVICE: UUID = UUID.fromString("0000fff0-0000-1000-8000-00805f9b34fb")
    val NOTIFY: UUID = UUID.fromString("0000fff1-0000-1000-8000-00805f9b34fb")
    private val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    /** The name the drums advertise with; the service UUID is the stronger signal when it is advertised. */
    const val NAME_PREFIX = "JQ-"
    private const val READY_TIMEOUT_MS = 20_000L
    private const val MAX_QUEUED = 1 shl 20
  }

  /** What the module shows in its device list. */
  data class Found(val address: String, val name: String, val rssi: Int)

  interface Listener {
    /** A device appeared or went away; the module re-emits its list. */
    fun onDevices(link: BleDrumLink)
    /** The link dropped or failed after a successful open. */
    fun onLost(link: BleDrumLink, message: String)
  }

  var listener: Listener? = null

  private val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
  private val adapter: BluetoothAdapter? = manager?.adapter

  private val lock = Object()
  private val pending = ArrayDeque<Byte>()
  private var closed = false
  private var failure: String? = null

  private var gatt: BluetoothGatt? = null
  private var ready = false
  private var opened = false
  private var notify: BluetoothGattCharacteristic? = null

  private var scanning = false
  private val found = LinkedHashMap<String, Found>()

  /** The devices seen since the scan started, strongest first. */
  fun devices(): List<Found> = synchronized(found) { found.values.sortedByDescending { it.rssi } }

  fun isSupported(): Boolean = adapter != null

  /** Off / no permission / no adapter, as a code the module turns into a sentence. */
  fun state(): String = when {
    adapter == null -> "unsupported"
    !context.packageManager.hasSystemFeature(android.content.pm.PackageManager.FEATURE_BLUETOOTH_LE) -> "unsupported"
    !adapter.isEnabled -> "off"
    else -> "ready"
  }

  fun startScan() {
    val ble = adapter?.bluetoothLeScanner ?: return
    if (scanning) return
    scanning = true
    synchronized(found) { found.clear() }
    val filters = listOf(
      ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE)).build()
    )
    val settings = ScanSettings.Builder()
      .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
      .build()
    try {
      ble.startScan(filters, settings, callback)
    } catch (_: Exception) {
      // Some stacks reject a filtered scan while another app holds the scanner; the unfiltered one still works.
      try {
        ble.startScan(emptyList(), settings, callback)
      } catch (_: Exception) {
        scanning = false
      }
    }
  }

  fun stopScan() {
    if (!scanning) return
    scanning = false
    try {
      adapter?.bluetoothLeScanner?.stopScan(callback)
    } catch (_: Exception) {
      // the adapter may have gone away
    }
  }

  /**
   * Opens the drum at [address] and waits for notifications to be enabled.
   * Returns null when it is ready, or a message saying what went wrong.
   */
  fun open(address: String, timeoutMs: Long = READY_TIMEOUT_MS): String? {
    val ble = adapter ?: return "这台设备没有蓝牙"
    val device: BluetoothDevice = try {
      ble.getRemoteDevice(address)
    } catch (error: IllegalArgumentException) {
      return "找不到这个蓝牙设备（${error.message ?: address}）"
    }
    stopScan()
    synchronized(lock) {
      closed = false
      failure = null
      ready = false
      opened = false
      pending.clear()
    }
    val created = device.connectGatt(context, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
      ?: return "无法连接这个蓝牙设备"
    gatt = created
    // A larger MTU makes each notification carry more of the stream; the drum works with the default too.
    try {
      created.requestMtu(517)
    } catch (_: Exception) {
      // ignore: 23 bytes per notification still works
    }
    val deadline = System.currentTimeMillis() + timeoutMs
    synchronized(lock) {
      while (!ready && failure == null && System.currentTimeMillis() < deadline) {
        lock.wait(200)
      }
      failure?.let { message ->
        close()
        return message
      }
      if (!ready) {
        close()
        return "连接蓝牙鼓超时。确认鼓已开机并靠近手机，再点“连接鼓”"
      }
    }
    opened = true
    return null
  }

  override val packetSize: Int get() = 20

  override fun read(buffer: ByteArray, timeoutMs: Int): Int {
    synchronized(lock) {
      if (closed && pending.isEmpty()) return -1
      val deadline = System.currentTimeMillis() + timeoutMs
      while (pending.isEmpty() && !closed && System.currentTimeMillis() < deadline) {
        lock.wait(timeoutMs.toLong().coerceAtLeast(1))
      }
      if (pending.isEmpty()) return if (closed) -1 else 0
      var count = 0
      while (count < buffer.size && pending.isNotEmpty()) {
        buffer[count++] = pending.removeFirst()
      }
      return count
    }
  }

  override fun close() {
    stopScan()
    val current = gatt
    gatt = null
    notify = null
    synchronized(lock) {
      closed = true
      pending.clear()
      lock.notifyAll()
    }
    if (current != null) {
      try {
        current.disconnect()
      } catch (_: Exception) {
        // already gone
      }
      try {
        current.close()
      } catch (_: Exception) {
        // closing twice is harmless
      }
    }
  }

  // ---- GATT ----

  private fun enqueue(bytes: ByteArray, offset: Int, length: Int) {
    synchronized(lock) {
      if (closed) return
      if (pending.size + length > MAX_QUEUED) {
        // Nothing is consuming the stream: drop the oldest instead of growing without bound.
        repeat(length.coerceAtMost(pending.size)) { pending.removeFirst() }
      }
      for (index in 0 until length) pending.addLast(bytes[offset + index])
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
        try {
          gatt.discoverServices()
        } catch (error: Exception) {
          fail("蓝牙服务发现失败：${error.message ?: "未知原因"}")
        }
        return
      }
      if (newState == BluetoothProfile.STATE_DISCONNECTED) {
        val wasOpen = opened
        synchronized(lock) {
          if (failure == null) failure = "鼓的蓝牙连接断开了"
          lock.notifyAll()
        }
        if (wasOpen) listener?.onLost(this@BleDrumLink, "鼓的蓝牙连接断开了")
      }
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
      if (status != BluetoothGatt.GATT_SUCCESS) {
        fail("读不到鼓的蓝牙服务（${status}）")
        return
      }
      val service = gatt.getService(SERVICE)
      if (service == null) {
        fail("这个设备没有鼓的数据服务（FFF0），可能不是传感器鼓")
        return
      }
      val characteristic = service.getCharacteristic(NOTIFY)
      if (characteristic == null) {
        fail("这个鼓没有通知特征（FFF1）")
        return
      }
      notify = characteristic
      if (!gatt.setCharacteristicNotification(characteristic, true)) {
        fail("无法打开鼓的数据通知")
        return
      }
      val descriptor = characteristic.getDescriptor(CCCD)
      if (descriptor == null) {
        fail("这个鼓没有通知开关（CCCD）")
        return
      }
      if (Build.VERSION.SDK_INT >= 33) {
        gatt.writeDescriptor(descriptor, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
      } else {
        @Suppress("DEPRECATION")
        descriptor.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        @Suppress("DEPRECATION")
        gatt.writeDescriptor(descriptor)
      }
    }

    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
      if (descriptor.uuid != CCCD) return
      if (status != BluetoothGatt.GATT_SUCCESS) {
        fail("鼓没有接受数据通知的开关（${status}）")
        return
      }
      synchronized(lock) {
        ready = true
        lock.notifyAll()
      }
    }

    // Android 13 changes the callback family; both feed the same queue.
    @Deprecated("Deprecated in Java")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
      if (characteristic.uuid != NOTIFY) return
      @Suppress("DEPRECATION")
      val value = characteristic.value ?: return
      enqueue(value, 0, value.size)
    }

    override fun onCharacteristicChanged(
      gatt: BluetoothGatt,
      characteristic: BluetoothGattCharacteristic,
      value: ByteArray
    ) {
      if (characteristic.uuid != NOTIFY) return
      enqueue(value, 0, value.size)
    }
  }

  private val callback = object : ScanCallback() {
    override fun onScanResult(callbackType: Int, result: ScanResult) {
      val device = result.device ?: return
      val name = try {
        result.scanRecord?.deviceName ?: device.name
      } catch (_: SecurityException) {
        result.scanRecord?.deviceName
      }
      val advertised = result.scanRecord?.serviceUuids?.any { it.uuid == SERVICE } == true
      // Either the drum advertises FFF0, or it is one of ours by name; anything else is another phone's toy.
      if (!advertised && (name == null || !name.startsWith(NAME_PREFIX))) return
      val entry = Found(device.address, name ?: "JQ 鼓垫", result.rssi)
      synchronized(found) {
        val before = found[device.address]
        found[device.address] = entry
        if (before == null || before.rssi != entry.rssi) listener?.onDevices(this@BleDrumLink)
      }
    }

    override fun onScanFailed(errorCode: Int) {
      scanning = false
      listener?.onDevices(this@BleDrumLink)
    }
  }
}
