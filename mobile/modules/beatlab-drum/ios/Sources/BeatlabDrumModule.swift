import ExpoModulesCore
import Foundation

struct ConnectOptions: Record {
  @Field var deviceId: String? = nil
  /// A USB setting; kept so the page's command is accepted unchanged, and echoed back.
  @Field var baudRate: Int = 1_000_000
  @Field var connectionId: String = ""
}

struct DrumSettings: Record {
  @Field var kit: String? = nil
  @Field var volume: Double? = nil
  /// Eight entries, one for each zone: the name of the pad it plays, or "off".
  @Field var zonePads: [String]? = nil
  @Field var sensitivity: Double? = nil
  @Field var retriggerMs: Double? = nil
  /// 0 – 255, taken off every reading of the mat.
  @Field var noiseFloor: Double? = nil
  /// "auto", "prefix" or "suffix". Bluetooth frames always start with the marker; kept for the page.
  @Field var frameMode: String? = nil
  @Field var monitor: Bool? = nil
  /// "drum" or "piano": the side of the mat that is up. Anything but "piano" reads the drums.
  @Field var instrument: String? = nil
}

/// Native side of the drum app on iOS: the same module, functions, events and error codes as
/// `BeatlabDrumModule.kt`, so App.tsx and the pages work unchanged.
///
/// Bluetooth LE -> M2P2 records -> frames -> hits -> AVAudioEngine happens entirely here, so the
/// sound of a hit never waits for JavaScript. The same hit is then sent to JS as an event for the
/// on-screen feedback and scoring. All state changes happen on one serial queue
/// ("beatlab-control"), which is also the queue CoreBluetooth calls back on.
///
/// Differences from Android, all visible to the page only through values it already handles:
/// - `listDevices` lists Bluetooth drums: `id` is the peripheral identifier, `vendorId` and
///   `productId` are 0. Before Bluetooth may be used it lists one entry without permission;
///   connecting to it is what asks the player for Bluetooth.
/// - `connect` ignores `baudRate` and returns it unchanged.
/// - hits carry `source: "bluetooth"`.
/// - `adapterState` is new: whether Bluetooth is on and allowed, for the panel's wording.
public final class BeatlabDrumModule: Module, DrumSessionListener {
  private static let ports = [38765, 38766, 38767, 38768, 38769]
  private static let webRoot = "beatlab-web"
  private static let statsIntervalMs = 500
  private static let testIdleNanos: UInt64 = 4_000_000_000
  private static let zoneOff = "off"

  private let control = DispatchQueue(label: "beatlab-control", qos: .userInteractive)
  private let mixer = DrumMixer()
  private lazy var bluetooth: DrumBluetooth = makeBluetooth()
  private var server: AssetHttpServer?
  private var session: DrumSession?
  private var statsTimer: DispatchSourceTimer?
  private var statsNanos: UInt64 = 0
  private var statsFrames = 0
  private var statsBytes = 0
  private var lastTestNanos: UInt64 = 0
  private var testSequence = 0
  private var monitor = false
  private var frameMode = FrameMode.auto
  private var kit = DrumVoices.studio
  private var volume: Float = 0.68
  private var detectorConfig = DetectorConfig()

  public func definition() -> ModuleDefinition {
    Name("BeatlabDrum")

    Events("onHit", "onState", "onStats", "onMonitor")

    OnCreate {
      // Reading and resampling the drum recordings takes a moment; do it before the first connection.
      self.mixer.prepare()
    }

    AsyncFunction("startWebServer") { (promise: Promise) in
      self.control.async { self.startWebServer(promise) }
    }

    AsyncFunction("listDevices") { (promise: Promise) in
      self.control.async { promise.resolve(self.bluetooth.devices()) }
    }

    AsyncFunction("adapterState") { (promise: Promise) in
      self.control.async { promise.resolve(self.bluetooth.adapter.rawValue) }
    }

    AsyncFunction("searchBluetooth") { (promise: Promise) in
      self.control.async {
        self.bluetooth.search()
        promise.resolve()
      }
    }

    AsyncFunction("describeSurface") { (promise: Promise) in
      promise.resolve(SensorMap.describe(pads: DrumVoices.padNames, zonePads: DetectorConfig.defaultZonePads.map { DrumVoices.padNames[$0] }))
    }

    AsyncFunction("connect") { (options: ConnectOptions, promise: Promise) in
      self.control.async { self.connect(options, promise) }
    }

    AsyncFunction("disconnect") { (promise: Promise) in
      self.control.async {
        let closed = self.session
        self.release()
        self.emitState("disconnected", closed?.connectionId, closed?.deviceId, nil)
        promise.resolve()
      }
    }

    AsyncFunction("configure") { (settings: DrumSettings, promise: Promise) in
      self.control.async {
        self.configure(settings)
        promise.resolve()
      }
    }

    AsyncFunction("testSound") { (promise: Promise) in
      self.control.async { self.testSound(promise) }
    }

    // iOS suspends an app soon after it leaves the screen, so the drum is closed at once (Android
    // waits a few seconds because its USB permission dialog also hides the app; iOS asks for
    // Bluetooth in an alert that does not). App.tsx connects again when the app is back.
    OnAppEntersBackground {
      self.control.async {
        let closed = self.session
        self.bluetooth.shutdown(reason: "应用进入后台，连接已取消")
        self.release()
        if let closed { self.emitState("disconnected", closed.connectionId, closed.deviceId, "应用进入后台，鼓已断开") }
      }
    }

    OnAppEntersForeground {
      // The listening socket may not have survived a suspension. The check can take a moment,
      // so it runs off the control queue.
      self.control.async {
        guard let server = self.server else { return }
        DispatchQueue.global(qos: .userInitiated).async { server.reviveIfNeeded() }
      }
    }

    OnDestroy { self.shutdown() }
  }

  // MARK: pages

  private func startWebServer(_ promise: Promise) {
    if let server, server.port != 0 {
      promise.resolve(pageUrl(server.port))
      return
    }
    guard let root = ModuleResources.url(name: BeatlabDrumModule.webRoot, ext: nil),
          FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) else {
      promise.reject("ERR_DRUM_PAGES", "安装包里没有界面文件。请先运行 npm run build:web 再打包")
      return
    }
    let created = AssetHttpServer(root: root)
    do {
      let port = try created.start(candidates: BeatlabDrumModule.ports)
      server = created
      promise.resolve(pageUrl(port))
    } catch {
      promise.reject("ERR_DRUM_SERVER", "无法启动本机页面服务：\(error)")
    }
  }

  private func pageUrl(_ port: Int) -> String { "http://127.0.0.1:\(port)/index.html" }

  // MARK: Bluetooth

  private func makeBluetooth() -> DrumBluetooth {
    let created = DrumBluetooth(queue: control)
    created.onDevicesChanged = { [weak self] in self?.emitState("devices", nil, nil, nil) }
    created.onData = { [weak self] data, time in self?.session?.accept(data, timeNanos: time) }
    created.onLost = { [weak self] message in
      guard let self, let closed = self.session else { return }
      self.release()
      self.emitState("error", closed.connectionId, closed.deviceId, message)
    }
    return created
  }

  private func connect(_ options: ConnectOptions, _ promise: Promise) {
    // The Bluetooth side is left open here: connect() itself ends an attempt in progress with
    // ERR_DRUM_SUPERSEDED, as Android does, and closes the old link.
    releaseSession()
    let id = options.connectionId
    let baudRate = options.baudRate
    bluetooth.connect(deviceId: options.deviceId) { [weak self] result in
      guard let self else { return }
      switch result {
      case let .failure(failure):
        promise.reject(failure.code, failure.message)
      case let .success(device):
        let nativeSound = self.ensureMixer()
        let created = DrumSession(config: self.detectorConfig, connectionId: id, deviceId: device.id, listener: self)
        created.monitor = self.monitor
        self.session = created
        self.startStats()
        promise.resolve([
          "connectionId": id,
          "deviceId": device.id,
          "baudRate": baudRate,
          "nativeSound": nativeSound,
        ] as [String: Any])
      }
    }
  }

  /// Closes the drum and the audio output. The page server keeps running.
  private func release() {
    releaseSession()
    bluetooth.close()
  }

  private func releaseSession() {
    session = nil
    mixer.stop()
    stopStats()
  }

  // MARK: DrumSessionListener

  func session(_ session: DrumSession, hitZone zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: UInt64, onsetNanos: UInt64, sequence: Int) {
    let name: String
    if pad >= HitDetector.keyPad {
      // A piano key: the mixer only has the drums, so the page plays it.
      name = HitDetector.keyNames[pad - HitDetector.keyPad]
    } else {
      mixer.trigger(pad: pad, velocity: velocity, detectNanos: timeNanos)
      name = DrumVoices.padNames[pad]
    }
    emit("onHit", [
      "source": "bluetooth",
      "connectionId": session.connectionId,
      "pad": name,
      "zone": zone,
      "velocity": Double(velocity),
      "rise": rise,
      // when the strike began (the page judges it at that moment), and when it was reported
      "time": Double(onsetNanos) / 1e6,
      "reportedAt": Double(timeNanos) / 1e6,
      "sequence": Double(sequence),
    ])
  }

  func session(_ session: DrumSession, monitorFrame frame: String, levels: [Int]) {
    let config = detectorConfig
    emit("onMonitor", [
      "connectionId": session.connectionId,
      "frame": frame,
      "levels": levels,
      // The keys have a level to reach; the drums (HITLAB) do not: their meters end at a strike of full strength.
      "threshold": config.piano ? config.threshold : 0,
      "fullScale": config.piano ? config.fullScale : HitDetector.hitlabFull,
    ])
  }

  // MARK: settings and sound

  private func configure(_ settings: DrumSettings) {
    if let name = settings.kit {
      kit = DrumVoices.kitIndex(name)
      mixer.setKit(kit)
    }
    if let value = settings.volume {
      volume = Float(min(1, max(0, value)))
      mixer.setVolume(volume)
    }
    var config = detectorConfig
    if let names = settings.zonePads {
      let pads = names.map { $0 == BeatlabDrumModule.zoneOff ? DetectorConfig.off : DrumVoices.padIndex($0) }
      let known = names.indices.allSatisfy { names[$0] == BeatlabDrumModule.zoneOff || pads[$0] >= 0 }
      if names.count == SensorMap.zones && known { config.zonePads = pads }
    }
    if let sensitivity = settings.sensitivity { config = config.withSensitivity(sensitivity) }
    if let retrigger = settings.retriggerMs, retrigger.isFinite { config.retriggerNanos = UInt64(min(200, max(20, retrigger)) * 1e6) }
    // Clamped before it becomes an Int: Int(1e300) would stop the app, where Kotlin saturates.
    if let floor = settings.noiseFloor, floor.isFinite { config = config.withNoiseFloor(Int(min(255, max(0, floor)).rounded())) }
    // The page says which side of the mat is up: one press alone cannot tell.
    if let instrument = settings.instrument { config.piano = instrument == "piano" }
    detectorConfig = config
    session?.configure(config)
    if let mode = FrameMode.from(settings.frameMode) { frameMode = mode }
    if let wanted = settings.monitor {
      monitor = wanted
      session?.monitor = wanted
    }
  }

  private func ensureMixer() -> Bool {
    mixer.setKit(kit)
    mixer.setVolume(volume)
    return mixer.start()
  }

  /// Plays the eight pads through the native output, so the sound path can be checked without a drum.
  private func testSound(_ promise: Promise) {
    guard ensureMixer() else {
      promise.reject("ERR_DRUM_AUDIO", "这台设备打不开原生音频输出")
      return
    }
    lastTestNanos = BeatlabDrumModule.now()
    startStats()
    for pad in 0..<DrumVoices.pads {
      control.asyncAfter(deadline: .now() + .milliseconds(pad * 240)) { [weak self] in
        guard let self else { return }
        let now = BeatlabDrumModule.now()
        self.lastTestNanos = now
        self.mixer.trigger(pad: pad, velocity: 0.75, detectNanos: now)
        self.testSequence += 1
        self.emit("onHit", [
          "source": "test",
          "connectionId": nil,
          "pad": DrumVoices.padNames[pad],
          "zone": -1,
          "velocity": 0.75,
          "rise": 0,
          "time": Double(now) / 1e6,
          "sequence": Double(self.testSequence),
        ])
      }
    }
    promise.resolve()
  }

  // MARK: events

  private func startStats() {
    guard statsTimer == nil else { return }
    statsNanos = BeatlabDrumModule.now()
    statsFrames = session?.frames ?? 0
    statsBytes = session?.bytes ?? 0
    let timer = DispatchSource.makeTimerSource(queue: control)
    let interval = DispatchTimeInterval.milliseconds(BeatlabDrumModule.statsIntervalMs)
    timer.schedule(deadline: .now() + interval, repeating: interval)
    timer.setEventHandler { [weak self] in self?.emitStats() }
    statsTimer = timer
    timer.resume()
  }

  private func stopStats() {
    statsTimer?.cancel()
    statsTimer = nil
  }

  private func emitStats() {
    let now = BeatlabDrumModule.now()
    let current = session
    let audio = mixer.stats()
    if current == nil {
      // Only the sound test keeps the output open without a drum; close it once that is over.
      if !audio.running || now - min(now, lastTestNanos) > BeatlabDrumModule.testIdleNanos {
        mixer.stop()
        stopStats()
        return
      }
    } else {
      // A call, Siri or an alarm can stop the engine without saying when it may start again.
      mixer.ensureRunning()
    }
    let seconds = Double(now - min(now, statsNanos)) / 1e9
    let frames = current?.frames ?? 0
    let bytes = current?.bytes ?? 0
    let framesPerSecond = seconds > 0 ? max(0, Double(frames - statsFrames) / seconds) : 0
    let bytesPerSecond = seconds > 0 ? max(0, Double(bytes - statsBytes) / seconds) : 0
    statsNanos = now
    statsFrames = frames
    statsBytes = bytes
    // Every Bluetooth record starts with the marker: once frames arrive they are read as PREFIX.
    // Null before the first one, like Android's AUTO before it has seen a marker.
    let readAs: Any? = frames > 0 ? FrameMode.prefix.rawValue : nil
    let audioBody: [String: Any] = [
      "running": audio.running,
      "sampleRate": audio.sampleRate,
      "blockFrames": audio.blockFrames,
      "bufferFrames": audio.bufferFrames,
      "lowLatency": audio.lowLatency,
      "samplePads": audio.samplePads,
      "underruns": audio.underruns,
      "outputLatencyMs": audio.outputLatencyMs,
      "handOverMs": audio.handOverMs,
      "handOverMaxMs": audio.handOverMaxMs,
    ]
    emit("onStats", [
      "nativeNow": Double(now) / 1e6,
      "connectionId": current?.connectionId,
      "framesPerSecond": framesPerSecond,
      "bytesPerSecond": bytesPerSecond,
      "frames": Double(frames),
      "rejected": Double(current?.rejected ?? 0),
      "droppedBytes": Double(current?.droppedBytes ?? 0),
      "frameMode": readAs,
      "hits": Double(current?.hits ?? 0),
      "audio": audioBody,
    ])
    mixer.resetHandOverMax()
  }

  private func emitState(_ status: String, _ connectionId: String?, _ deviceId: String?, _ message: String?) {
    emit("onState", ["status": status, "connectionId": connectionId, "deviceId": deviceId, "message": message])
  }

  private func emit(_ name: String, _ body: [String: Any?]) {
    sendEvent(name, body)
  }

  private func shutdown() {
    control.async {
      self.stopStats()
      self.session = nil
      self.bluetooth.shutdown(reason: "应用正在关闭")
      self.mixer.stop()
      self.server?.stop()
      self.server = nil
    }
  }

  private static func now() -> UInt64 { DispatchTime.now().uptimeNanoseconds }
}
