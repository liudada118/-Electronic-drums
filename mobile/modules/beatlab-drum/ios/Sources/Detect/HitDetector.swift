import Foundation

/// Detection settings. `threshold` and `fullScale` are in the unit of a zone's energy: the sum,
/// over the zone's cells, of how far each reading is above `noiseFloor`. A port of `DetectorConfig`.
struct DetectorConfig {
  static let defaultSensitivity = 0.6
  static let defaultNoiseFloor = 8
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
  var retriggerNanos: UInt64 = 55_000_000
  /// A zone that rises less than this share of the strongest zone is treated as spill-over.
  var crosstalk: Float = 0.3
  /// Read the piano side of the mat (the eight keys of SensorMap.keyRaw) instead of the drum zones.
  /// The page says which side is up: one press alone cannot tell.
  var piano = false

  func withSensitivity(_ sensitivity: Double) -> DetectorConfig {
    var copy = self
    let threshold = DetectorConfig.thresholdFor(sensitivity)
    copy.threshold = threshold
    copy.fullScale = threshold * DetectorConfig.fullScaleRatio
    return copy
  }

  func withNoiseFloor(_ noiseFloor: Int) -> DetectorConfig {
    var copy = self
    copy.noiseFloor = min(255, max(0, noiseFloor))
    return copy
  }

  /// 0 = least sensitive (needs a rise of 500), 1 = most sensitive (60). Not calibrated on a drum yet.
  static func thresholdFor(_ sensitivity: Double) -> Int {
    let clamped = min(1.0, max(0.0, sensitivity))
    return Int((60 + (1 - clamped) * 440).rounded())
  }
}

/// Turns complete pressure frames into drum hits on the eight zones of SensorMap. A port of
/// `HitDetector.kt`, arithmetic for arithmetic, so the two apps hear the same hits.
///
/// A hit is a zone whose energy jumps by at least `threshold` against the lower of its two previous
/// frames. It is reported on the frame where the jump is first seen, so the sound does not wait for
/// the pressure peak; the strength is therefore taken from that first frame. A zone then stays
/// quiet for `retriggerNanos`, and a weaker jump in another zone at the same moment counts as
/// spill-over. A load simply resting on the pad never jumps, so it does not trigger.
///
/// With `config.piano` the other side of the mat is read: eight keys (SensorMap.keyRaw) that are
/// pressed, not struck, with the key rules of the pages' drum-sensor.js (presses, onCore,
/// plausible), ported arithmetic for arithmetic. A key is reported with pad `keyPad + key`;
/// `zonePads` do not apply to it. Turning to the other side starts the detector afresh.
///
/// Not thread-safe: `process` and `reset` belong to the thread that reads the drum. `configure`
/// may be called from any thread.
final class HitDetector {
  typealias Sink = (_ zone: Int, _ pad: Int, _ velocity: Float, _ rise: Int, _ timeNanos: UInt64) -> Void

  static let zones = SensorMap.zones
  /// Frames needed before a jump can be told from a load that was already there.
  static let warmUp = 2
  static let spillWindowNanos: UInt64 = 25_000_000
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
  private var hitBase = [Int](repeating: 0, count: HitDetector.zones)
  private var seen = 0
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
    for zone in 0..<HitDetector.zones {
      var sum = 0
      for raw in SensorMap.zoneRaw[zone] {
        let value = Int(frame[base + raw])
        if value > floor { sum += value - floor }
      }
      energy[zone] = sum
    }

    var hits = 0
    if seen >= HitDetector.warmUp {
      var strongest = 0
      // What a zone that was just hit has risen to by now: spill-over is judged against that, not
      // against the first, possibly partial, frame of the hit.
      var reference = 0
      for zone in 0..<HitDetector.zones {
        if pads[zone] < 0 {
          rise[zone] = 0
          continue
        }
        // Kotlin's signed difference would go negative if time ran backwards, which reads as "just
        // hit" (no retrigger, inside the spill window); 0 keeps that meaning on an unsigned clock.
        let sinceHit: UInt64 = hasHit[zone] ? (timeNanos >= lastHit[zone] ? timeNanos - lastHit[zone] : 0) : UInt64.max
        let jump = energy[zone] - min(previous[zone], earlier[zone])
        rise[zone] = jump >= config.threshold && sinceHit >= config.retriggerNanos ? jump : 0
        if rise[zone] > strongest { strongest = rise[zone] }
        if sinceHit <= HitDetector.spillWindowNanos { reference = max(reference, energy[zone] - hitBase[zone]) }
      }
      if strongest > 0 {
        let minimum = Float(max(reference, strongest)) * config.crosstalk
        for zone in 0..<HitDetector.zones {
          let jump = rise[zone]
          if jump == 0 || Float(jump) < minimum { continue }
          hasHit[zone] = true
          lastHit[zone] = timeNanos
          hitBase[zone] = energy[zone] - jump
          sink(zone, pads[zone], HitDetector.velocityOf(rise: jump, fullScale: config.fullScale), jump, timeNanos)
          hits += 1
        }
      }
    }
    for zone in 0..<HitDetector.zones {
      earlier[zone] = previous[zone]
      previous[zone] = energy[zone]
    }
    seen += 1
    return hits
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
      sink(zone, HitDetector.keyPad + zone, HitDetector.velocityOf(rise: speed, fullScale: HitDetector.keyFull), rise[zone], time)
      hits += 1
    }
    return hits
  }

  /// Whether the key's quiet time since it last played is over (on the clock only: frameMs is 0 here).
  private func quietAt(_ zone: Int, _ time: UInt64, _ config: DetectorConfig) -> Bool {
    // Time running backwards reads as "just played", as for the drums.
    let sinceHit: UInt64 = hasHit[zone] ? (time >= lastHit[zone] ? time - lastHit[zone] : 0) : UInt64.max
    return sinceHit >= config.retriggerNanos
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
