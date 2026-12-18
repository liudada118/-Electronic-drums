package expo.modules.beatlabdrum

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import expo.modules.beatlabdrum.audio.DrumMixer
import expo.modules.beatlabdrum.ble.BleDrumLink
import expo.modules.beatlabdrum.audio.DrumVoices
import expo.modules.beatlabdrum.detect.DetectorConfig
import expo.modules.beatlabdrum.detect.HitDetector
import expo.modules.beatlabdrum.detect.SensorMap
import expo.modules.beatlabdrum.protocol.FrameMode
import expo.modules.beatlabdrum.usb.Ch340Baud
import expo.modules.beatlabdrum.usb.CdcAcmSerial
import expo.modules.beatlabdrum.usb.Ch340Serial
import expo.modules.beatlabdrum.web.AndroidAssetSource
import expo.modules.beatlabdrum.web.AssetHttpServer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt

class ConnectOptions : Record {
  @Field val deviceId: String? = null
  @Field val baudRate: Int = 1000000
  @Field val connectionId: String = ""
  /** "usb" (default) or "bluetooth". */
  @Field val transport: String? = null
}

class DrumSettings : Record {
  @Field val kit: String? = null
  @Field val volume: Double? = null
  /** Eight entries, one for each zone: the name of the pad it plays, or "off". */
  @Field val zonePads: List<String>? = null
  @Field val sensitivity: Double? = null
  @Field val retriggerMs: Double? = null
  /** 0 – 255, taken off every reading of the mat. */
  @Field val noiseFloor: Double? = null
  /** "auto", "prefix" or "suffix": where the frame marker sits. */
  @Field val frameMode: String? = null
  @Field val monitor: Boolean? = null
  /** "drum" or "piano": the side of the mat the page plays. */
  @Field val instrument: String? = null
}

/**
 * Native side of the drum app.
 *
 * USB CH340 -> frames -> hits -> AudioTrack happens entirely here, so the sound of a hit never
 * waits for JavaScript. The same hit is then sent to JS as an event for the on-screen feedback and
 * scoring. All connection state is changed on one thread ("beatlab-control").
 */
class BeatlabDrumModule : Module() {
  private class PendingConnect(val device: UsbDevice, val options: ConnectOptions, val promise: Promise)

  private val control = Executors.newSingleThreadScheduledExecutor { task -> Thread(task, "beatlab-control") }
  // Bluetooth connect waits for the permission dialog and for the GATT link: never on the control thread.
  private val bleWork = Executors.newSingleThreadExecutor { task -> Thread(task, "beatlab-ble") }
  private var server: AssetHttpServer? = null
  private var receiver: BroadcastReceiver? = null
  private var session: DrumSession? = null
  private var ble: BleDrumLink? = null
  private var pending: PendingConnect? = null
  private var statsTask: ScheduledFuture<*>? = null
  private var backgroundTask: ScheduledFuture<*>? = null
  private var statsNanos = 0L
  private var statsFrames = 0L
  private var statsBytes = 0L
  private var lastTestNanos = 0L
  private var testSequence = 0L
  private var monitor = false
  private var frameMode = FrameMode.AUTO
  private var kit = DrumVoices.STUDIO
  private var volume = 0.68f
  @Volatile private var mixer: DrumMixer? = null
  @Volatile private var detectorConfig = DetectorConfig()

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val usb: UsbManager
    get() = context.getSystemService(Context.USB_SERVICE) as UsbManager

  override fun definition() = ModuleDefinition {
    Name("BeatlabDrum")

    Events("onHit", "onState", "onStats", "onMonitor")

    OnCreate {
      registerReceiver()
      // Reading and resampling the drum recordings takes a moment; do it before the first connection.
      control.execute {
        try {
          (mixer ?: DrumMixer(context.applicationContext).also { mixer = it }).prepare()
        } catch (_: Exception) {
          // start() prepares the sounds when this could not
        }
      }
    }

    AsyncFunction<String>("startWebServer") { startWebServer() }

    AsyncFunction<List<Map<String, Any?>>>("listDevices") { listDevices() }

    AsyncFunction<String>("bluetoothState") { bluetoothState() }

    AsyncFunction("startBluetoothScan") { promise: Promise ->
      control.execute {
        val state = bluetoothState()
        // Scanning beside a connection costs the radio time the drum's notifications need.
        if (state == "ready" && session == null) bluetoothLink().startScan()
        promise.resolve(state)
      }
    }

    AsyncFunction("stopBluetoothScan") { promise: Promise ->
      control.execute {
        ble?.stopScan()
        promise.resolve(null)
      }
    }

    AsyncFunction<Map<String, Any>>("describeSurface") { SensorMap.describe(DrumVoices.PAD_NAMES, DetectorConfig.DEFAULT_ZONE_PADS.map { DrumVoices.PAD_NAMES[it] }) }

    AsyncFunction("connect") { options: ConnectOptions, promise: Promise ->
      control.execute { connect(options, promise) }
    }

    AsyncFunction("disconnect") { promise: Promise ->
      control.execute {
        val closed = session
        release()
        emitState("disconnected", closed?.connectionId, closed?.deviceId, null)
        promise.resolve()
      }
    }

    AsyncFunction("configure") { settings: DrumSettings, promise: Promise ->
      control.execute {
        configure(settings)
        promise.resolve()
      }
    }

    AsyncFunction("testSound") { promise: Promise ->
      control.execute { testSound(promise) }
    }

    // The drum is closed while the app is out of sight, but not at once: Android also takes the
    // screen away for a moment when it hands over a drum that was plugged in, or asks about one.
    OnActivityEntersBackground {
      control.execute {
        backgroundTask?.cancel(false)
        backgroundTask = control.schedule({
          backgroundTask = null
          val closed = session
          release()
          if (closed != null) emitState("disconnected", closed.connectionId, closed.deviceId, "应用进入后台，鼓已断开")
        }, BACKGROUND_GRACE_SECONDS, TimeUnit.SECONDS)
      }
    }

    OnActivityEntersForeground {
      control.execute {
        backgroundTask?.cancel(false)
        backgroundTask = null
      }
    }

    OnDestroy { shutdown() }
  }

  // region pages

  @Synchronized
  private fun startWebServer(): String {
    server?.port?.takeIf { it != 0 }?.let { return pageUrl(it) }
    val source = AndroidAssetSource(context.assets, WEB_ROOT)
    if (source.find("index.html") == null) {
      throw CodedException("ERR_DRUM_PAGES", "安装包里没有界面文件。请先运行 npm run build:web 再打包", null)
    }
    val created = AssetHttpServer(source)
    val port = try {
      created.start(PORTS)
    } catch (error: IOException) {
      throw CodedException("ERR_DRUM_SERVER", "无法启动本机页面服务：${error.message}", error)
    }
    server = created
    return pageUrl(port)
  }

  private fun pageUrl(port: Int) = "http://127.0.0.1:$port/index.html"

  // endregion

  // region Bluetooth

  private fun bluetoothLink(): BleDrumLink {
    ble?.let { return it }
    val created = BleDrumLink(context.applicationContext)
    created.listener = object : BleDrumLink.Listener {
      override fun onDevices(link: BleDrumLink) {
        emitState("devices", null, null, null)
      }

      override fun onLost(link: BleDrumLink, message: String) {
        control.execute {
          val current = session
          if (current != null && current.stream === link) {
            release()
            emitState("error", current.connectionId, current.deviceId, message)
          }
        }
      }
    }
    ble = created
    return created
  }

  /** "ready", "off", "permission", "location" or "unsupported": the page turns it into a sentence. */
  private fun bluetoothState(): String {
    val link = bluetoothLink()
    val state = link.state()
    if (state != "ready") return state
    if (!hasBluetoothPermission()) return "permission"
    // Up to Android 11 a scan returns nothing while the location service is off.
    if (Build.VERSION.SDK_INT < 31 && !locationOn()) return "location"
    return "ready"
  }

  private fun locationOn(): Boolean {
    val location = context.getSystemService(Context.LOCATION_SERVICE) as? android.location.LocationManager ?: return true
    return if (Build.VERSION.SDK_INT >= 28) location.isLocationEnabled
    else location.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER) || location.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER)
  }

  private fun neededPermissions(): Array<String> =
    if (Build.VERSION.SDK_INT >= 31) arrayOf(
      android.Manifest.permission.BLUETOOTH_SCAN,
      android.Manifest.permission.BLUETOOTH_CONNECT
    ) else arrayOf(android.Manifest.permission.ACCESS_FINE_LOCATION)

  private fun hasBluetoothPermission(): Boolean = neededPermissions().all {
    ContextCompat.checkSelfPermission(context, it) == android.content.pm.PackageManager.PERMISSION_GRANTED
  }

  /** Asks for the Bluetooth permission and waits for the answer. Runs on the Bluetooth worker. */
  private fun askBluetoothPermission(): Boolean {
    if (hasBluetoothPermission()) return true
    val activity = appContext.currentActivity ?: return false
    activity.runOnUiThread { ActivityCompat.requestPermissions(activity, neededPermissions(), BLE_PERMISSION_REQUEST) }
    var waited = 0L
    while (!hasBluetoothPermission() && waited < PERMISSION_TIMEOUT_SECONDS * 1000) {
      Thread.sleep(250)
      waited += 250
    }
    return hasBluetoothPermission()
  }

  private fun connectBluetooth(options: ConnectOptions, promise: Promise) {
    val link = bluetoothLink()
    when (link.state()) {
      "unsupported" -> return promise.reject("ERR_BLE_UNSUPPORTED", "这台设备不支持蓝牙低功耗，只能用触控演奏", null)
      "off" -> return promise.reject("ERR_BLE_OFF", "手机蓝牙已关闭。请打开蓝牙，再点“连接鼓”", null)
    }
    bleWork.execute {
      try {
        if (!askBluetoothPermission()) {
          promise.reject("ERR_BLE_PERMISSION", "没有蓝牙权限。请在 设置 → 应用 → BEATLAB → 权限 里允许“附近的设备”，再点“连接鼓”", null)
          return@execute
        }
        if (Build.VERSION.SDK_INT < 31 && !locationOn()) {
          promise.reject("ERR_BLE_LOCATION", "这台手机搜索蓝牙需要打开“定位服务”。请在下拉菜单里打开定位，再点“连接鼓”", null)
          return@execute
        }
        // Close what is open first, and wait for it: the link may be the one about to be reopened.
        control.submit { release() }.get()
        // The drum asked for, else the best one found. A peripheral that turns out to be another
        // kind of JQ sensor (or stays silent) is skipped and the next best is tried, but only when
        // none was asked for: the drum the player picked is the only one connected.
        val picked = options.deviceId?.isNotBlank() == true
        val skipped = HashSet<String>()
        var address: String? = options.deviceId?.takeIf { it.isNotBlank() }
        var lastFailure: BleDrumLink.OpenFailure? = null
        while (true) {
          val target = address ?: findDrum(link, skipped)
          if (target == null) {
            val message = when {
              lastFailure == null -> "没有搜到蓝牙鼓。确认鼓已开机、离手机不远，再点“连接鼓”。不需要在系统设置里配对"
              lastFailure.notDrum -> "附近只找到其他 JQ 传感器，没有找到鼓。确认鼓已开机并靠近手机，再点“连接鼓”"
              else -> lastFailure.message
            }
            promise.reject("ERR_DRUM_NOT_FOUND", message, null)
            return@execute
          }
          val failure = link.open(target)
          if (failure == null) {
            control.execute { openBluetoothSession(link, target, options, promise) }
            return@execute
          }
          if (!failure.tryAnother || picked) {
            promise.reject("ERR_DRUM_CONNECT", failure.message, null)
            return@execute
          }
          skipped += target
          lastFailure = failure
          address = null
        }
      } catch (error: Exception) {
        promise.reject("ERR_DRUM_CONNECT", error.message ?: "连接蓝牙鼓失败", error)
      }
    }
  }

  /**
   * Scans until a drum not in [skipped] shows up, then a moment longer so that a better one that
   * advertises a little later (the one used last, one that lists FFF0) can still come first.
   */
  private fun findDrum(link: BleDrumLink, skipped: Set<String>): String? {
    link.startScan()
    val candidate = { link.devices().firstOrNull { it.address !in skipped }?.address }
    var waited = 0
    while (candidate() == null && waited < SCAN_WAIT_MS) {
      Thread.sleep(250)
      waited += 250
    }
    if (candidate() == null) return null
    Thread.sleep(SCAN_SETTLE_MS)
    return candidate()
  }

  private fun openBluetoothSession(link: BleDrumLink, address: String, options: ConnectOptions, promise: Promise) {
    val previous = session
    if (previous != null && previous.stream !== link) release()
    val nativeSound = ensureMixer()
    // Every decoded record starts with the marker: nothing for the frame mode to guess.
    val created = DrumSession(link, detectorConfig, FrameMode.PREFIX, options.connectionId, address, sessionListener, "bluetooth")
    created.monitor = monitor
    session = created
    created.start()
    startStats()
    promise.resolve(
      mapOf(
        "connectionId" to options.connectionId,
        "deviceId" to address,
        "baudRate" to 0,
        "nativeSound" to nativeSound,
        "transport" to "bluetooth"
      )
    )
  }

  // endregion

  // region USB

  private fun supported(device: UsbDevice) = device.vendorId == VENDOR_WCH && (device.productId in PRODUCTS || device.productId in CDC_PRODUCTS)

  /** CH343 / CH9102 and their kin are CDC-ACM devices; the CH340 family needs WCH's vendor requests. */
  private fun isCdc(device: UsbDevice) = device.productId in CDC_PRODUCTS

  private fun listDevices(): List<Map<String, Any?>> {
    val manager = usb
    val wired = manager.deviceList.values.filter(::supported).map { device ->
      mapOf<String, Any?>(
        "id" to device.deviceName,
        "name" to (device.productName ?: if (isCdc(device)) "CH343" else "CH340"),
        "vendorId" to device.vendorId,
        "productId" to device.productId,
        "hasPermission" to manager.hasPermission(device),
        "transport" to "usb"
      )
    }
    // Bluetooth drums come from the scan the page starts; the same list carries both kinds.
    val wireless = ble?.takeIf { it.isSupported() }?.devices()?.map { found ->
      mapOf<String, Any?>(
        "id" to found.address,
        "name" to found.name,
        "rssi" to found.rssi,
        "hasPermission" to true,
        "transport" to "bluetooth"
      )
    } ?: emptyList()
    return wired + wireless
  }

  private fun registerReceiver() {
    if (receiver != null) return
    val created = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
          ACTION_PERMISSION -> {
            val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
            control.execute { finishPermission(granted) }
          }
          UsbManager.ACTION_USB_DEVICE_DETACHED -> {
            @Suppress("DEPRECATION")
            val device: UsbDevice? = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
            control.execute { detached(device?.deviceName) }
          }
          UsbManager.ACTION_USB_DEVICE_ATTACHED -> control.execute { emitState("devices", null, null, null) }
        }
      }
    }
    val filter = IntentFilter().apply {
      addAction(ACTION_PERMISSION)
      addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
      addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
    }
    val application = context.applicationContext
    if (Build.VERSION.SDK_INT >= 33) {
      application.registerReceiver(created, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      application.registerReceiver(created, filter)
    }
    receiver = created
  }

  private fun connect(options: ConnectOptions, promise: Promise) {
    val wired = usb.deviceList.values.any(::supported)
    if (options.transport == "bluetooth" || (options.transport == null && options.deviceId == null && !wired)) {
      connectBluetooth(options, promise)
      return
    }
    try {
      if (options.baudRate !in 115200..1000000) throw IOException("波特率应在 115200–1000000 之间")
      val manager = usb
      val devices = manager.deviceList.values.filter(::supported)
      // A drum that dropped off the bus comes back under a new name, so a name that is gone means
      // "the drum" as long as only one is plugged in.
      val device = (if (options.deviceId != null) devices.firstOrNull { it.deviceName == options.deviceId } ?: devices.singleOrNull() else devices.firstOrNull())
        ?: throw IOException("没有找到鼓。请检查 USB 线和转接头，再点“刷新”")
      pending?.promise?.reject("ERR_DRUM_SUPERSEDED", "已开始新的连接", null)
      pending = null
      if (manager.hasPermission(device)) {
        open(device, options, promise)
        return
      }
      val request = PendingConnect(device, options, promise)
      pending = request
      val intent = Intent(ACTION_PERMISSION).setPackage(context.packageName)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
      manager.requestPermission(device, PendingIntent.getBroadcast(context, 0, intent, flags))
      control.schedule({
        if (pending === request) {
          pending = null
          promise.reject("ERR_USB_PERMISSION", "等待 USB 授权超时，请再点一次“连接”", null)
        }
      }, PERMISSION_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    } catch (error: Exception) {
      promise.reject("ERR_DRUM_CONNECT", error.message ?: "连接失败", error)
    }
  }

  private fun finishPermission(granted: Boolean) {
    val request = pending ?: return
    pending = null
    if (!granted) {
      request.promise.reject("ERR_USB_PERMISSION", "没有获得 USB 权限。再点一次“连接”，并在弹窗里选“确定”", null)
      return
    }
    try {
      open(request.device, request.options, request.promise)
    } catch (error: Exception) {
      request.promise.reject("ERR_DRUM_CONNECT", error.message ?: "连接失败", error)
    }
  }

  private fun open(device: UsbDevice, options: ConnectOptions, promise: Promise) {
    release()
    val connection = usb.openDevice(device) ?: throw IOException("无法打开 USB 设备，请重新插拔后再试")
    val serial: DrumStream = if (isCdc(device)) {
      val cdc = CdcAcmSerial(device, connection)
      try {
        cdc.open(options.baudRate)
      } catch (error: Exception) {
        cdc.close()
        throw error
      }
      cdc
    } else {
      if (Ch340Baud.registers(options.baudRate) == null) throw IOException("CH340 不支持波特率 ${options.baudRate}")
      val ch340 = Ch340Serial(device, connection)
      try {
        ch340.open(options.baudRate)
      } catch (error: Exception) {
        ch340.close()
        throw error
      }
      ch340
    }
    val nativeSound = ensureMixer()
    val created = DrumSession(serial, detectorConfig, frameMode, options.connectionId, device.deviceName, sessionListener, "usb")
    created.monitor = monitor
    session = created
    created.start()
    startStats()
    promise.resolve(
      mapOf(
        "connectionId" to options.connectionId,
        "deviceId" to device.deviceName,
        "baudRate" to options.baudRate,
        "nativeSound" to nativeSound
      )
    )
  }

  private fun detached(deviceName: String?) {
    val current = session
    if (current != null && current.deviceId == deviceName) {
      release()
      emitState("error", current.connectionId, current.deviceId, "鼓的 USB 线已拔出")
    }
    emitState("devices", null, null, null)
  }

  /** Closes the drum and the audio output. The page server keeps running. */
  private fun release() {
    val current = session
    session = null
    current?.close()
    ble?.stopScan()
    mixer?.stop()
    stopStats()
  }

  private val sessionListener = object : DrumSession.Listener {
    override fun onHit(session: DrumSession, zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: Long, onsetNanos: Long, sequence: Long) {
      // A key of the piano side is played by the page; the mixer only has the drums. The hand-over time the panel shows
      // counts from the frame that reported the hit.
      val key = pad - HitDetector.KEY_PAD
      if (key < 0) mixer?.trigger(pad, velocity, timeNanos)
      emit(
        "onHit",
        mapOf(
          "source" to session.source,
          "connectionId" to session.connectionId,
          "pad" to if (key >= 0) HitDetector.KEY_NAMES[key] else DrumVoices.PAD_NAMES[pad],
          "zone" to zone,
          "velocity" to velocity.toDouble(),
          "rise" to rise,
          // when the strike began (the page judges it at that moment), and when it was reported
          "time" to onsetNanos / 1e6,
          "reportedAt" to timeNanos / 1e6,
          "sequence" to sequence.toDouble()
        )
      )
    }

    override fun onMonitor(session: DrumSession, frame: String, levels: IntArray) {
      val config = detectorConfig
      emit(
        "onMonitor",
        mapOf(
          "connectionId" to session.connectionId,
          "frame" to frame,
          "levels" to levels.toList(),
          // The keys have a level to reach; the drums (HITLAB) do not: their meters end at a strike of full strength.
          "threshold" to if (config.piano) config.threshold else 0,
          "fullScale" to if (config.piano) config.fullScale else HitDetector.HITLAB_FULL
        )
      )
    }

    override fun onFailed(session: DrumSession, message: String) {
      control.execute {
        if (this@BeatlabDrumModule.session === session) {
          release()
          emitState("error", session.connectionId, session.deviceId, message)
        }
      }
    }
  }

  // endregion

  // region settings and sound

  private fun configure(settings: DrumSettings) {
    settings.kit?.let {
      kit = DrumVoices.kitIndex(it)
      mixer?.setKit(kit)
    }
    settings.volume?.let {
      volume = it.toFloat().coerceIn(0f, 1f)
      mixer?.setVolume(volume)
    }
    var config = detectorConfig
    settings.zonePads?.let { names ->
      val pads = names.map { if (it == ZONE_OFF) DetectorConfig.OFF else DrumVoices.padIndex(it) }
      val known = names.indices.all { names[it] == ZONE_OFF || pads[it] >= 0 }
      if (names.size == SensorMap.ZONES && known) config = config.copy(zonePads = pads)
    }
    settings.sensitivity?.let { config = config.withSensitivity(it) }
    settings.retriggerMs?.let { if (it.isFinite()) config = config.copy(retriggerNanos = (it.coerceIn(20.0, 200.0) * 1e6).toLong()) }
    settings.noiseFloor?.let { if (it.isFinite()) config = config.withNoiseFloor(it.roundToInt()) }
    settings.instrument?.let { config = config.copy(piano = it == "piano") }
    detectorConfig = config
    session?.configure(config)
    FrameMode.from(settings.frameMode)?.let {
      frameMode = it
      session?.takeIf { current -> current.source != "bluetooth" }?.setFrameMode(it)
    }
    settings.monitor?.let {
      monitor = it
      session?.monitor = it
    }
  }

  private fun ensureMixer(): Boolean {
    val current = mixer ?: DrumMixer(context.applicationContext).also { mixer = it }
    current.setKit(kit)
    current.setVolume(volume)
    return current.start()
  }

  /** Plays the eight pads through the native output, so the sound path can be checked without a drum. */
  private fun testSound(promise: Promise) {
    if (!ensureMixer()) {
      promise.reject("ERR_DRUM_AUDIO", "这台设备打不开原生音频输出", null)
      return
    }
    lastTestNanos = System.nanoTime()
    startStats()
    for (pad in 0 until DrumVoices.PADS) {
      control.schedule({
        val now = System.nanoTime()
        lastTestNanos = now
        mixer?.trigger(pad, 0.75f, now)
        testSequence += 1
        emit(
          "onHit",
          mapOf(
            "source" to "test",
            "connectionId" to null,
            "pad" to DrumVoices.PAD_NAMES[pad],
            "zone" to -1,
            "velocity" to 0.75,
            "rise" to 0,
            "time" to now / 1e6,
            "sequence" to testSequence.toDouble()
          )
        )
      }, pad * 240L, TimeUnit.MILLISECONDS)
    }
    promise.resolve()
  }

  // endregion

  // region events

  private fun startStats() {
    if (statsTask != null) return
    statsNanos = System.nanoTime()
    statsFrames = session?.frames ?: 0
    statsBytes = session?.bytes ?: 0
    statsTask = control.scheduleAtFixedRate({
      try {
        emitStats()
      } catch (_: Exception) {
        // a failed report must not end the schedule
      }
    }, STATS_INTERVAL_MS, STATS_INTERVAL_MS, TimeUnit.MILLISECONDS)
  }

  private fun stopStats() {
    statsTask?.cancel(false)
    statsTask = null
  }

  private fun emitStats() {
    val now = System.nanoTime()
    val current = session
    val audio = mixer
    if (current == null) {
      // Only the sound test keeps the output open without a drum; close it once that is over.
      if (audio?.isRunning != true || now - lastTestNanos > TEST_IDLE_NANOS) {
        audio?.stop()
        stopStats()
        return
      }
    }
    val seconds = (now - statsNanos) / 1e9
    val frames = current?.frames ?: 0
    val bytes = current?.bytes ?: 0
    val framesPerSecond = if (seconds > 0) maxOf(0.0, (frames - statsFrames) / seconds) else 0.0
    val bytesPerSecond = if (seconds > 0) maxOf(0.0, (bytes - statsBytes) / seconds) else 0.0
    statsNanos = now
    statsFrames = frames
    statsBytes = bytes
    emit(
      "onStats",
      mapOf(
        "nativeNow" to now / 1e6,
        "connectionId" to current?.connectionId,
        "framesPerSecond" to framesPerSecond,
        "bytesPerSecond" to bytesPerSecond,
        "frames" to frames.toDouble(),
        "rejected" to (current?.rejected ?: 0).toDouble(),
        "droppedBytes" to (current?.droppedBytes ?: 0).toDouble(),
        "frameMode" to current?.effectiveMode?.id,
        "hits" to (current?.hits ?: 0).toDouble(),
        "audio" to mapOf(
          "running" to (audio?.isRunning == true),
          "sampleRate" to (audio?.sampleRate ?: 0),
          "blockFrames" to (audio?.blockFrames ?: 0),
          "bufferFrames" to (audio?.bufferFrames ?: 0),
          "lowLatency" to (audio?.lowLatency == true),
          "samplePads" to (audio?.samplePads ?: -1),
          "underruns" to (audio?.underruns ?: 0),
          "outputLatencyMs" to (audio?.outputLatencyMs ?: -1.0),
          "handOverMs" to (audio?.lastHandOverMs ?: -1.0),
          "handOverMaxMs" to (audio?.maxHandOverMs ?: -1.0)
        )
      )
    )
    audio?.resetHandOverMax()
  }

  private fun emitState(status: String, connectionId: String?, deviceId: String?, message: String?) {
    emit("onState", mapOf("status" to status, "connectionId" to connectionId, "deviceId" to deviceId, "message" to message))
  }

  /** Events are sent from the USB reader and the control thread; neither may die because JS is gone. */
  private fun emit(name: String, body: Map<String, Any?>) {
    try {
      sendEvent(name, body)
    } catch (_: Exception) {
      // the JS runtime is reloading or has been torn down
    }
  }

  // endregion

  private fun shutdown() {
    try {
      receiver?.let { context.applicationContext.unregisterReceiver(it) }
    } catch (_: Exception) {
      // context already gone or never registered
    }
    receiver = null
    try {
      control.submit {
        pending?.promise?.reject("ERR_DRUM_CLOSED", "应用正在关闭", null)
        pending = null
        release()
      }.get(2, TimeUnit.SECONDS)
    } catch (_: Exception) {
      // nothing more to do when the control thread cannot finish in time
    }
    control.shutdownNow()
    server?.stop()
    server = null
  }

  companion object {
    private const val BLE_PERMISSION_REQUEST = 0x0B1E
    private const val SCAN_WAIT_MS = 8_000
    private const val SCAN_SETTLE_MS = 700L
    private const val ACTION_PERMISSION = "expo.modules.beatlabdrum.USB_PERMISSION"
    private const val WEB_ROOT = "beatlab-web"
    private const val VENDOR_WCH = 0x1a86
    private val PRODUCTS = setOf(0x7523, 0x7522, 0x5523)
    /** CH343 (the drum's own board), CH9102, CH342/CH344 ports: standard CDC-ACM. */
    private val CDC_PRODUCTS = setOf(0x55d3, 0x55d4, 0x55d5, 0x55d2, 0x55d8)
    /** Fixed, so the pages keep one origin and with it their saved records. */
    private val PORTS = intArrayOf(38765, 38766, 38767, 38768, 38769)
    private const val STATS_INTERVAL_MS = 500L
    private const val PERMISSION_TIMEOUT_SECONDS = 60L
    private const val BACKGROUND_GRACE_SECONDS = 5L
    private const val TEST_IDLE_NANOS = 4_000_000_000L
    private const val ZONE_OFF = "off"
  }
}
