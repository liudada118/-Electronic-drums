import AVFoundation
import Foundation
import os

/// Plays drum hits through one always-running AVAudioEngine source node, the iOS counterpart of
/// `DrumMixer.kt`. A hit is picked up at the next render block (a few milliseconds) and mixed in
/// from its first sample, so its sound never waits for JavaScript.
///
/// Threads:
/// - the engine, the audio session and the voice bank belong to a private serial queue
///   ("beatlab-audio"). `start` and `stop` wait for it; a restart after a route change or an
///   interruption runs there without holding up the Bluetooth queue that delivers hits.
/// - `trigger`, `setKit`, `setVolume`, `stats` and `resetHandOverMax` may be called from any
///   thread: they only touch the mailbox under a lock held for a few instructions.
/// - the render callback runs on the real-time audio thread and only ever try-locks the mailbox,
///   so it never waits, and it never allocates or frees.
final class DrumMixer {
  struct Stats {
    var running = false
    var sampleRate = 0
    var blockFrames = 0
    var bufferFrames = 0
    var lowLatency = false
    var underruns = 0
    var samplePads = -1
    var outputLatencyMs = -1.0
    var handOverMs = -1.0
    var handOverMaxMs = -1.0
  }

  private struct Trigger {
    var pad = 0
    var velocity: Float = 0
    var detectNanos: UInt64 = 0
  }

  private static let capacity = 64
  /// About 128 frames at 48 kHz; iOS rounds it to what the hardware offers and reports that.
  private static let preferredBuffer: TimeInterval = 0.003

  private let audio = DispatchQueue(label: "beatlab-audio", qos: .userInitiated)

  // --- mailbox: written by anyone under `lock`, read by the render callback with a try-lock ---
  private let lock: UnsafeMutablePointer<os_unfair_lock>
  private var queued = [Trigger](repeating: Trigger(), count: DrumMixer.capacity)
  private var queuedCount = 0
  private var accepting = false
  private var wantedKit = DrumVoices.studio
  private var wantedVolume: Float = 0.68
  private var lastHandOverMs = -1.0
  private var maxHandOverMs = -1.0
  private var lastBlock = 0
  /// What `stats` reports about the output, copied in by the audio queue after each start or stop.
  private var published = Stats()

  // --- render thread; written by the audio queue only while the engine is stopped ---
  private var voices: VoiceMixer?

  // --- audio queue only ---
  private var engine: AVAudioEngine?
  private var bank: VoiceBank?
  /// The output is wanted: between a successful `start` and `stop`. The engine itself can still be
  /// stopped by the system (a call, Siri, a route change); it is then rebuilt.
  private var wanted = false
  /// An engine was started by this class and not torn down since. Whether it still renders is
  /// `engine?.isRunning`.
  private var running = false
  private var restarting = false
  private var observers: [NSObjectProtocol] = []

  init() {
    lock = UnsafeMutablePointer<os_unfair_lock>.allocate(capacity: 1)
    lock.initialize(to: os_unfair_lock())
    let center = NotificationCenter.default
    // Headphones in or out, a Bluetooth speaker, a new sample rate: the engine has stopped itself.
    observers.append(center.addObserver(forName: .AVAudioEngineConfigurationChange, object: nil, queue: nil) { [weak self] note in
      guard let self else { return }
      self.audio.async {
        guard self.wanted, let engine = self.engine, (note.object as AnyObject?) === engine else { return }
        self.restartOnQueue()
      }
    })
    // A phone call, Siri or an alarm took the audio. Hits are not queued while it is away; when it
    // is given back the engine starts again. The end is not guaranteed to be announced, so
    // `ensureRunning` checks as well.
    observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] note in
      guard let self,
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
      if type == .began {
        os_unfair_lock_lock(self.lock)
        self.accepting = false
        os_unfair_lock_unlock(self.lock)
      } else {
        self.audio.async { if self.wanted { self.restartOnQueue() } }
      }
    })
    // The media services were restarted: every audio object is gone and has to be built again.
    observers.append(center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { [weak self] _ in
      guard let self else { return }
      self.audio.async {
        // The old engine belongs to the services that are gone: `startEngine` sees it is not
        // running, tears it down and builds a new one with a fresh session setup.
        if self.wanted { self.restartOnQueue() }
      }
    })
  }

  deinit {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    engine?.stop()
    lock.deinitialize(count: 1)
    lock.deallocate()
  }

  // MARK: any thread

  var isRunning: Bool {
    os_unfair_lock_lock(lock); defer { os_unfair_lock_unlock(lock) }
    return published.running
  }

  func setKit(_ index: Int) {
    os_unfair_lock_lock(lock)
    wantedKit = index
    os_unfair_lock_unlock(lock)
  }

  func setVolume(_ value: Float) {
    os_unfair_lock_lock(lock)
    wantedVolume = min(1, max(0, value))
    os_unfair_lock_unlock(lock)
  }

  /// Hits that arrive while the output is stopped, or more than the mailbox holds, are dropped,
  /// never played late.
  func trigger(pad: Int, velocity: Float, detectNanos: UInt64) {
    os_unfair_lock_lock(lock)
    if accepting, queuedCount < DrumMixer.capacity {
      queued[queuedCount] = Trigger(pad: pad, velocity: velocity, detectNanos: detectNanos)
      queuedCount += 1
    }
    os_unfair_lock_unlock(lock)
  }

  func resetHandOverMax() {
    os_unfair_lock_lock(lock)
    maxHandOverMs = -1
    os_unfair_lock_unlock(lock)
  }

  func stats() -> Stats {
    os_unfair_lock_lock(lock)
    var stats = published
    stats.blockFrames = lastBlock
    stats.handOverMs = lastHandOverMs
    stats.handOverMaxMs = maxHandOverMs
    os_unfair_lock_unlock(lock)
    guard stats.running else { return Stats(samplePads: stats.samplePads) }
    // The output latency changes with the route (speaker, headphones, AirPods); read it now, and
    // outside the lock the render callback try-locks.
    let session = AVAudioSession.sharedInstance()
    stats.outputLatencyMs = (session.outputLatency + session.ioBufferDuration) * 1000
    return stats
  }

  /// Sets up the audio session and prepares every voice for the output rate, so the first
  /// connection does not have to wait for it. `start` does the same when this has not finished.
  func prepare() {
    audio.async {
      self.configureSession()
      _ = self.voicesFor(rate: self.outputRate())
      self.publish()
    }
  }

  /// Opens the output; true once the engine is running.
  @discardableResult
  func start() -> Bool {
    audio.sync {
      wanted = startEngine()
      return wanted
    }
  }

  func stop() {
    audio.sync {
      wanted = false
      teardown()
    }
  }

  /// Rebuilds the engine if the system stopped it and did not say when it could start again.
  /// Called about twice a second while a drum is connected; returns at once.
  func ensureRunning() {
    audio.async {
      guard self.wanted, !self.restarting else { return }
      os_unfair_lock_lock(self.lock)
      let taking = self.accepting
      os_unfair_lock_unlock(self.lock)
      // Stopped by the system, or an interruption began and its end was never announced.
      guard self.engine?.isRunning != true || !taking else { return }
      self.restartOnQueue()
    }
  }

  // MARK: audio queue

  /// Builds and starts an engine, or keeps the one that is rendering.
  private func startEngine() -> Bool {
    if running, engine?.isRunning == true { return true }
    teardown()
    configureSession()
    let rate = outputRate()
    let prepared = voicesFor(rate: rate)
    guard let format = AVAudioFormat(standardFormatWithSampleRate: Double(rate), channels: 2) else { return false }

    let created = AVAudioEngine()
    let source = AVAudioSourceNode(format: format) { [unowned self] isSilence, _, frameCount, bufferList in
      self.render(isSilence: isSilence, frames: Int(frameCount), bufferList: bufferList)
    }
    created.attach(source)
    created.connect(source, to: created.mainMixerNode, format: format)
    created.prepare()

    // The render callback is not running yet, so its voices can be set directly.
    voices = VoiceMixer(bank: prepared)
    os_unfair_lock_lock(lock)
    queuedCount = 0
    lastHandOverMs = -1
    maxHandOverMs = -1
    accepting = true
    os_unfair_lock_unlock(lock)

    do {
      try created.start()
    } catch {
      os_unfair_lock_lock(lock)
      accepting = false
      os_unfair_lock_unlock(lock)
      voices = nil
      return false
    }
    engine = created
    running = true
    publish()
    return true
  }

  /// Stops and drops the engine, whatever state the system left it in.
  private func teardown() {
    os_unfair_lock_lock(lock)
    accepting = false
    queuedCount = 0
    os_unfair_lock_unlock(lock)
    // stop() returns once the render callback has finished, so the voices are released here,
    // on this queue, and never on the audio thread.
    engine?.stop()
    engine = nil
    voices = nil
    let changed = running
    running = false
    if changed { publish() }
    // The session stays active: the pages may be playing music through it.
  }

  /// Starts the engine again, up to three more times half a second apart. Never sleeps on the
  /// queue, so `start` and `stop` from the Bluetooth side are not held up. When every try fails
  /// the output counts as closed (`stats` says so); the next connect starts it afresh.
  private func restartOnQueue(attempt: Int = 0) {
    guard wanted else {
      restarting = false
      return
    }
    restarting = true
    if startEngine() {
      restarting = false
      return
    }
    guard attempt < 3 else {
      restarting = false
      wanted = false
      return
    }
    audio.asyncAfter(deadline: .now() + 0.5 * Double(attempt + 1)) { [weak self] in
      self?.restartOnQueue(attempt: attempt + 1)
    }
  }

  private func publish() {
    let session = AVAudioSession.sharedInstance()
    var next = Stats()
    next.running = running
    next.samplePads = bank?.samplePads ?? -1
    if running {
      next.sampleRate = Int(session.sampleRate.rounded())
      next.bufferFrames = Int((session.ioBufferDuration * session.sampleRate).rounded())
      next.lowLatency = session.ioBufferDuration <= 0.0065
    }
    os_unfair_lock_lock(lock)
    published = next
    os_unfair_lock_unlock(lock)
  }

  private func configureSession() {
    let session = AVAudioSession.sharedInstance()
    // .playback: the drum sounds even with the ring / silent switch on. .mixWithOthers: music
    // from another app keeps playing, and the drum does not interrupt it.
    try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
    try? session.setPreferredIOBufferDuration(DrumMixer.preferredBuffer)
    try? session.setActive(true)
  }

  private func outputRate() -> Int {
    let rate = Int(AVAudioSession.sharedInstance().sampleRate.rounded())
    return (8000...192_000).contains(rate) ? rate : 48000
  }

  /// The prepared voices are kept: the recordings are only read and resampled again when the
  /// output rate changes.
  private func voicesFor(rate: Int) -> VoiceBank {
    if let bank, bank.sampleRate == rate { return bank }
    let created = DrumVoices.render(sampleRate: rate) { pad in
      ModuleResources.bytes(name: DrumVoices.studioFiles[pad], ext: "wav")
    }
    bank = created
    return created
  }

  // MARK: render thread

  /// The render callback: real-time thread, no allocation, no waiting.
  private func render(isSilence: UnsafeMutablePointer<ObjCBool>, frames: Int, bufferList: UnsafeMutablePointer<AudioBufferList>) -> OSStatus {
    let buffers = UnsafeMutableAudioBufferListPointer(bufferList)
    guard let voices, buffers.count >= 2,
          let left = buffers[0].mData?.assumingMemoryBound(to: Float.self),
          let right = buffers[1].mData?.assumingMemoryBound(to: Float.self) else {
      for buffer in buffers {
        if let data = buffer.mData { memset(data, 0, Int(buffer.mDataByteSize)) }
      }
      isSilence.pointee = true
      return noErr
    }

    if os_unfair_lock_trylock(lock) {
      voices.kit = wantedKit
      voices.volume = wantedVolume
      if queuedCount > 0 {
        let now = DispatchTime.now().uptimeNanoseconds
        for index in 0..<queuedCount {
          let trigger = queued[index]
          voices.start(pad: trigger.pad, velocity: trigger.velocity)
          if trigger.detectNanos != 0 && now >= trigger.detectNanos {
            let waited = Double(now - trigger.detectNanos) / 1e6
            lastHandOverMs = waited
            if waited > maxHandOverMs { maxHandOverMs = waited }
          }
        }
        queuedCount = 0
      }
      lastBlock = frames
      os_unfair_lock_unlock(lock)
    }
    // When the lock was busy the hits wait for the next block, a few milliseconds later.
    voices.mix(left: left, right: right, frames: frames)
    return noErr
  }
}

/// Finds the module's resources: in the app bundle when the pod is a static library, in its own
/// framework bundle when it is built as one.
enum ModuleResources {
  private final class Token {}

  static var bundles: [Bundle] {
    var seen = Set<String>()
    return ([Bundle(for: Token.self), Bundle.main] + Bundle.allBundles + Bundle.allFrameworks).filter {
      seen.insert($0.bundlePath).inserted
    }
  }

  static func url(name: String, ext: String?) -> URL? {
    for bundle in bundles {
      if let url = bundle.url(forResource: name, withExtension: ext) { return url }
    }
    return nil
  }

  static func bytes(name: String, ext: String) -> [UInt8]? {
    guard let url = url(name: name, ext: ext), let data = try? Data(contentsOf: url) else { return nil }
    return [UInt8](data)
  }
}
