import Foundation

/// Detection settings. The drums are read by HITLAB (HitlabAlgorithm): `steps` and `retriggerNanos` are its
/// quantizationSteps and minRetriggerMs. `threshold` and `fullScale` belong to the keys, in the unit of a key's
/// weight: the sum, over its cells, of how far each reading is above `noiseFloor`. A port of `DetectorConfig`.
struct DetectorConfig {
  static let defaultSensitivity = 0.6
  static let defaultNoiseFloor = 8
  static let defaultRetriggerNanos: UInt64 = 30_000_000
  static let fullScaleRatio = 12
  /// A zone that is switched off: it reports no hits and takes no part in the spill-over test.
  static let off = -1
  /// Pad of each zone (01 ... 08). The zones run left to right on the sensor face and the player sees
  /// each row mirrored, so the top row reads hat, crash, ride (A S D), the middle tomHi, tomMid (F H)
  /// and the bottom snare, kick, tomLo (J K L): ZONE_PADS of the pages' drum-sensor.js.
  static let defaultZonePads: [Int] = ["ride", "crash", "hat", "tomMid", "tomHi", "tomLo", "kick", "snare"]
    .map { DrumVoices.padIndex($0) }

  /// Pad played by each of the eight zones (an index into DrumVoices.padNames), or `off`.
  var zonePads: [Int] = DetectorConfig.defaultZonePads
  var threshold: Int = DetectorConfig.thresholdFor(DetectorConfig.defaultSensitivity)
  var fullScale: Int = DetectorConfig.thresholdFor(DetectorConfig.defaultSensitivity) * DetectorConfig.fullScaleRatio
  /// Taken off every reading (0 – 255) before anything else; what is left below zero counts as zero.
  var noiseFloor: Int = DetectorConfig.defaultNoiseFloor
  /// The drums: how far one point has to rise in one frame for a strike to begin (HITLAB's quantizationSteps).
  var steps: Int = DetectorConfig.stepsFor(DetectorConfig.defaultSensitivity)
  /// The drums: the shortest time between two strikes on one spot (HITLAB's minRetriggerMs).
  var retriggerNanos: UInt64 = DetectorConfig.defaultRetriggerNanos
  /// Read the piano side of the mat (the eight keys of SensorMap.keyRaw) instead of the drum zones.
  /// The page says which side is up: one press alone cannot tell.
  var piano = false

  func withSensitivity(_ sensitivity: Double) -> DetectorConfig {
    var copy = self
    let threshold = DetectorConfig.thresholdFor(sensitivity)
    copy.threshold = threshold
    copy.fullScale = threshold * DetectorConfig.fullScaleRatio
    copy.steps = DetectorConfig.stepsFor(sensitivity)
    return copy
  }

  func withNoiseFloor(_ noiseFloor: Int) -> DetectorConfig {
    var copy = self
    copy.noiseFloor = min(255, max(0, noiseFloor))
    return copy
  }

  /// The keys: 0 = least sensitive (needs a rise of 500), 1 = most sensitive (60).
  static func thresholdFor(_ sensitivity: Double) -> Int {
    let clamped = min(1.0, max(0.0, sensitivity))
    return Int((60 + (1 - clamped) * 440).rounded())
  }

  /// The drums: HITLAB's quantizationSteps, 5 (least sensitive) to 1; 0.6 gives HITLAB's own 2. stepsFor of
  /// drum-sensor.js.
  static func stepsFor(_ sensitivity: Double) -> Int {
    let clamped = min(1.0, max(0.0, sensitivity))
    return max(1, Int(HitlabAlgorithm.jsRound((1 - clamped) * 5)))
  }

  var hitlab: HitlabAlgorithm.Config {
    var config = HitlabAlgorithm.Config()
    config.quantizationSteps = Double(steps)
    config.minRetriggerMs = Double(retriggerNanos) / 1e6
    return config
  }
}

/// Turns complete pressure frames into drum hits on the eight zones of SensorMap. A port of
/// `HitDetector.kt`, arithmetic for arithmetic, so the two apps hear the same hits.
///
/// The drums are read by HITLAB (HitlabAlgorithm, the same as hitlab-algorithm.js of the pages): a point that
/// rises fast starts a strike, which is reported once its peak has been looked for, about 30 ms later, with
/// HITLAB's velocity. A load at rest and a slow press do not start one; a strike more than four points away from
/// every zone plays nothing. The frames are timed by FrameClock, as in the pages. The levels are each zone's energy
/// (the sum of its readings above `noiseFloor`), for the panel's meters.
///
/// With `config.piano` the other side of the mat is read: eight keys (SensorMap.keyRaw) that are
/// pressed, not struck, with the key rules of the pages' drum-sensor.js (presses, onCore,
/// plausible), ported arithmetic for arithmetic. A key is reported with pad `keyPad + key`;
/// `zonePads` do not apply to it. Turning to the other side starts the detector afresh.
///
/// Not thread-safe: `process` and `reset` belong to the thread that reads the drum. `configure`
/// may be called from any thread.
final class HitDetector {
  /// `timeNanos` is when the frame that reported the hit arrived; `onsetNanos` when the frame it began on did (the
  /// same for a key; for a drum strike about 30 ms earlier: HITLAB reports it once it has found its peak).
  typealias Sink = (_ zone: Int, _ pad: Int, _ velocity: Float, _ rise: Int, _ timeNanos: UInt64, _ onsetNanos: UInt64) -> Void

  static let zones = SensorMap.zones
  /// Keys: frames needed before a press can be told from a load that was already there.
  static let warmUp = 2
  /// Keys: the quiet time after a press (55 ms, as before HITLAB; the drums' 连击间隔 does not apply to them).
  static let keyQuietNanos: UInt64 = 55_000_000
  /// Where the drums' meters end: the pressure a strike of full strength adds (HITLAB's fullScaleIncrement).
  static let hitlabFull = 450
  /// Frames kept to find the one a strike began on (a strike is reported at most 60 ms after it began).
  private static let recentFrames = 10
  /// The cells of each drum zone, in cell order (row * 32 + column), as ZONE_CELLS of drum-sensor.js.
  static let zoneCells: [[Int]] = (0..<SensorMap.zones).map { zone in (0..<SensorMap.points).filter { SensorMap.zoneOfCell[$0] == zone } }
  /// Pad of key 0; key k is reported as `keyPad + k`, named `keyNames[k]`.
  static let keyPad = 100
  static let keyNames = ["do", "re", "mi", "fa", "sol", "la", "si", "doHi"]
  /// The key rules, KEY_* of drum-sensor.js (see there for what each one is for).
  static let keySpill = 0.25
  static let keyCore = 0.3
  static let keyPace = 50.0
  static let keyRelease = 0.5
  static let keyRepress = 0.35
  static let keyAgain = 0.2
  static let keyCreep = 0.08
  static let keyFall = 0.7
  static let keyFull = 800

  private let lock = NSLock()
  private var current: DetectorConfig
  private var energy = [Int](repeating: 0, count: HitDetector.zones)
  private var previous = [Int](repeating: 0, count: HitDetector.zones)
  private var earlier = [Int](repeating: 0, count: HitDetector.zones)
  private var rise = [Int](repeating: 0, count: HitDetector.zones)
  private var hasHit = [Bool](repeating: false, count: HitDetector.zones)
  private var lastHit = [UInt64](repeating: 0, count: HitDetector.zones)
  private var seen = 0
  // The drums: HITLAB with the settings it was given last, the frame clock, this frame's readings, and for the
  // last frames their time on that clock and when they arrived.
  private let algorithm: HitlabAlgorithm
  private var algorithmConfig: HitlabAlgorithm.Config
  private let clock = FrameClock()
  private var cells = [Int](repeating: 0, count: SensorMap.points)
  private var recent: [(at: Double, nanos: UInt64)] = []
  /// The side of the mat the frames were read as last time.
  private var readingPiano = false
  // Keys only: the key's weight, the level it rests at, its own weight above that, what it gained
  // this frame, the weight on its core and the level that rests at, its fastest gain since its own
  // weight left zero, and while down the most it has carried and the least since then.
  private var total = [Int](repeating: 0, count: HitDetector.zones)
  private var base = [Double](repeating: 0, count: HitDetector.zones)
  private var own = [Double](repeating: 0, count: HitDetector.zones)
  private var gain = [Int](repeating: 0, count: HitDetector.zones)
  private var core = [Int](repeating: 0, count: HitDetector.zones)
  private var coreBase = [Double](repeating: 0, count: HitDetector.zones)
  private var pace = [Double](repeating: 0, count: HitDetector.zones)
  private var down = [Bool](repeating: false, count: HitDetector.zones)
  private var fell = [Bool](repeating: false, count: HitDetector.zones)
  private var peak = [Int](repeating: 0, count: HitDetector.zones)
  private var valley = [Int](repeating: 0, count: HitDetector.zones)
  private var lastAll = 0
  private var skipped = false

  init(config: DetectorConfig = DetectorConfig()) {
    current = config
    algorithmConfig = config.hitlab
    algorithm = HitlabAlgorithm(zoneCells: HitDetector.zoneCells, config: config.hitlab)
  }

  var config: DetectorConfig {
    lock.lock(); defer { lock.unlock() }
    return current
  }

  func configure(_ config: DetectorConfig) {
    lock.lock(); defer { lock.unlock() }
    current = config
  }

  /// Forget the previous frames, for a new connection or the other side of the mat.
  func reset() {
    algorithm.reset()
    clock.reset()
    recent = []
    seen = 0
    for zone in 0..<HitDetector.zones {
      energy[zone] = 0
      previous[zone] = 0
      earlier[zone] = 0
      hasHit[zone] = false
      total[zone] = 0
      base[zone] = 0
      own[zone] = 0
      gain[zone] = 0
      core[zone] = 0
      coreBase[zone] = 0
      pace[zone] = 0
      down[zone] = false
      fell[zone] = false
      peak[zone] = 0
      valley[zone] = 0
    }
    lastAll = 0
    skipped = false
  }

  /// Energy of each zone in the frame processed last, including zones that are switched off. For
  /// the keys, the own weight of each (what it carries above its resting level), rounded.
  func levels() -> [Int] { energy }

  /// `frame` holds one frame of 1024 bytes in wire order. Returns the number of hits reported.
  @discardableResult
  func process(_ frame: ArraySlice<UInt8>, timeNanos: UInt64, sink: Sink) -> Int {
    precondition(frame.count >= SensorMap.rawSize, "a frame is \(SensorMap.rawSize) bytes")
    let config = self.config
    if config.piano != readingPiano {
      // The other side of the mat: the sums of its zones have no history yet, and comparing them
      // with the old ones would look like a jump.
      reset()
      readingPiano = config.piano
    }
    if config.piano { return processKeys(frame, timeNanos: timeNanos, config: config, sink: sink) }
    let pads = config.zonePads
    let floor = config.noiseFloor
    let base = frame.startIndex
    for cell in 0..<SensorMap.points {
      let value = Int(frame[base + SensorMap.rawIndexOfCell[cell]]) - floor
      cells[cell] = value > 0 ? value : 0
    }
    for zone in 0..<HitDetector.zones {
      var sum = 0
      for cell in HitDetector.zoneCells[zone] { sum += cells[cell] }
      energy[zone] = sum
    }
    let settings = config.hitlab
    if settings != algorithmConfig { algorithm.configure(settings); algorithmConfig = settings }
    let at = clock.at(Double(timeNanos) / 1e6)
    let found = algorithm.process(cells, time: at)
    recent.append((at: at, nanos: timeNanos))
    if recent.count > HitDetector.recentFrames { recent.removeFirst() }
    var hits = 0
    for hit in found {
      let zone = hit.zone
      if zone < 0 || zone >= HitDetector.zones || pads[zone] < 0 { continue }
      let velocity = min(1, max(0.05, Float(hit.velocity) / 127))
      let rise = Int(HitlabAlgorithm.jsRound(HitlabAlgorithm.jsRound(hit.increment * 10) / 10))
      sink(zone, pads[zone], velocity, rise, timeNanos, onset(of: hit, timeNanos))
      hits += 1
    }
    seen += 1
    return hits
  }

  /// When the frame a strike began on arrived: the earliest kept frame at or after its onset on the clock.
  private func onset(of hit: HitlabAlgorithm.Hit, _ timeNanos: UInt64) -> UInt64 {
    var found: UInt64?
    for frame in recent.reversed() {
      if frame.at >= hit.onsetMs - 0.5 { found = frame.nanos } else { break }
    }
    if let found { return found }
    let waited = UInt64(max(0, hit.latencyMs) * 1e6)
    return timeNanos >= waited ? timeNanos - waited : 0
  }

  // MARK: the keys

  /// One frame of the piano side: process() of drum-sensor.js with `keys`. A frame that cannot be a
  /// reading of the mat changes nothing.
  private func processKeys(_ frame: ArraySlice<UInt8>, timeNanos: UInt64, config: DetectorConfig, sink: Sink) -> Int {
    let floor = config.noiseFloor
    let start = frame.startIndex
    if !plausible(frame, floor: floor, threshold: config.threshold) { return 0 }
    for zone in 0..<HitDetector.zones {
      var sum = 0
      for raw in SensorMap.keyRaw[zone] {
        let value = Int(frame[start + raw])
        if value > floor { sum += value - floor }
      }
      total[zone] = sum
      var mid = 0
      for raw in SensorMap.keyCoreRaw[zone] {
        let value = Int(frame[start + raw])
        if value > floor { mid += value - floor }
      }
      core[zone] = mid
    }
    // Keys at the first frame (a connection, or the page turning to the piano): a key already
    // loaded is taken as down, so a press under way when it started does not play on its own.
    if seen == 0 {
      for zone in 0..<HitDetector.zones {
        base[zone] = 0
        own[zone] = 0
        coreBase[zone] = Double(core[zone])
        down[zone] = Double(total[zone]) >= Double(config.threshold) / 2
        if !down[zone] { base[zone] = Double(total[zone]) }
        peak[zone] = total[zone]
        valley[zone] = total[zone]
        fell[zone] = false
      }
    }
    let hits = presses(timeNanos, config: config, sink: sink)
    for zone in 0..<HitDetector.zones {
      earlier[zone] = previous[zone]
      previous[zone] = total[zone]
    }
    seen += 1
    return hits
  }

  /// presses() of drum-sensor.js. A key that is up plays once its own weight reaches the threshold;
  /// while down it is followed on its whole weight: up again at keyRelease of the most it carried,
  /// still loaded, a fall and a rise of keyRepress play it again. Strength is how fast it went down.
  private func presses(_ time: UInt64, config: DetectorConfig, sink: Sink) -> Int {
    let threshold = Double(config.threshold)
    for zone in 0..<HitDetector.zones { gain[zone] = seen > 0 ? total[zone] - previous[zone] : 0 }
    for zone in 0..<HitDetector.zones {
      let weight = total[zone]
      rise[zone] = 0
      // Its own weight: what it gained, less the share of a neighbour's gain that may be that
      // neighbour's edge.
      let next = max(zone > 0 ? gain[zone - 1] : 0, zone + 1 < HitDetector.zones ? gain[zone + 1] : 0, 0)
      let room = max(0, Double(weight) - base[zone])
      own[zone] = min(room, max(0, own[zone] + Double(gain[zone]) - HitDetector.keySpill * Double(next)))
      // Its fastest gain in one frame since its own weight left zero.
      pace[zone] = own[zone] > 0 ? max(pace[zone], Double(gain[zone])) : 0
      if down[zone] {
        let carried = Double(peak[zone]) - base[zone]
        if weight < valley[zone] { valley[zone] = weight }
        if Double(peak[zone] - valley[zone]) >= max(threshold, carried * HitDetector.keyRepress) { fell[zone] = true }
        if fell[zone] && Double(weight - valley[zone]) >= max(threshold, carried * HitDetector.keyAgain) && quietAt(zone, time, config) {
          rise[zone] = weight - valley[zone]
        } else if Double(weight) - base[zone] <= carried * HitDetector.keyRelease {
          down[zone] = false
          base[zone] = Double(weight)
          coreBase[zone] = Double(core[zone])
          own[zone] = 0
        } else if weight > peak[zone] {
          peak[zone] = weight
          valley[zone] = weight
          fell[zone] = false
        }
      } else {
        if Double(weight) < base[zone] {
          base[zone] = max(Double(weight), base[zone] * HitDetector.keyFall)
        } else if Double(weight) - base[zone] < threshold / 2 {
          base[zone] += (Double(weight) - base[zone]) * HitDetector.keyCreep
        }
        if Double(core[zone]) < coreBase[zone] {
          coreBase[zone] = max(Double(core[zone]), coreBase[zone] * HitDetector.keyFall)
        } else if Double(core[zone]) - coreBase[zone] < threshold / 4 {
          coreBase[zone] += (Double(core[zone]) - coreBase[zone]) * HitDetector.keyCreep
        }
        if own[zone] >= threshold && quietAt(zone, time, config) && onCore(zone) { rise[zone] = Int(own[zone].rounded()) }
      }
      energy[zone] = Int(own[zone].rounded())
    }
    if seen < HitDetector.warmUp { return 0 }
    var hits = 0
    for zone in 0..<HitDetector.zones {
      if rise[zone] == 0 { continue }
      let speed = max(gain[zone], previous[zone] - earlier[zone], 0)
      down[zone] = true
      fell[zone] = false
      peak[zone] = total[zone]
      valley[zone] = total[zone]
      hasHit[zone] = true
      lastHit[zone] = time
      sink(zone, HitDetector.keyPad + zone, HitDetector.velocityOf(rise: speed, fullScale: HitDetector.keyFull), rise[zone], time, time)
      hits += 1
    }
    return hits
  }

  /// Whether the key's quiet time since it last played is over (on the clock only: frameMs is 0 here).
  private func quietAt(_ zone: Int, _ time: UInt64, _ config: DetectorConfig) -> Bool {
    // Time running backwards reads as "just played".
    let sinceHit: UInt64 = hasHit[zone] ? (time >= lastHit[zone] ? time - lastHit[zone] : 0) : UInt64.max
    return sinceHit >= HitDetector.keyQuietNanos
  }

  /// Whether a key may be pressed for its core and its pace (keyCore, keyPace): always, unless a
  /// neighbour carries more. The neighbour before it is already at this frame's resting level.
  private func onCore(_ zone: Int) -> Bool {
    let carries = Double(total[zone]) - base[zone]
    let more = (zone > 0 && Double(total[zone - 1]) - base[zone - 1] >= carries)
      || (zone + 1 < HitDetector.zones && Double(total[zone + 1]) - base[zone + 1] >= carries)
    return !more || (Double(core[zone]) - coreBase[zone] >= HitDetector.keyCore * carries && pace[zone] >= HitDetector.keyPace)
  }

  /// Whether a frame can be a reading of the mat: not more than half of all points near full scale,
  /// and not nearly nothing right after a frame that carried weight (a dropout in the middle of a
  /// press; only one frame in a row is taken for one).
  private func plausible(_ frame: ArraySlice<UInt8>, floor: Int, threshold: Int) -> Bool {
    let start = frame.startIndex
    var all = 0
    var full = 0
    for raw in SensorMap.rawIndexOfCell {
      let value = Int(frame[start + raw])
      let cell = value > floor ? value - floor : 0
      all += cell
      if cell >= 200 { full += 1 }
    }
    if full > SensorMap.points / 2 { return false }
    let dropout = !skipped && lastAll >= 2 * threshold && Double(all) < Double(lastAll) * 0.05
    skipped = dropout
    if dropout { return false }
    lastAll = all
    return true
  }

  /// 0.05 – 1, compressed so that catching only the start of a strike does not sound too quiet.
  static func velocityOf(rise: Int, fullScale: Int) -> Float {
    let share = min(1, max(0, Float(rise) / Float(max(1, fullScale))))
    // Kotlin's Float.pow works in Double and rounds once; doing the same keeps both apps bit-equal.
    return min(1, max(0.05, Float(pow(Double(share), Double(Float(0.6))))))
  }
}
