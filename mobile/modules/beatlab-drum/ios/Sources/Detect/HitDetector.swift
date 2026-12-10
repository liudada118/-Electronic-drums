import Foundation

/// Detection settings. `threshold` and `fullScale` are in the unit of a zone's energy: the sum,
/// over the zone's cells, of how far each reading is above `noiseFloor`. A port of `DetectorConfig`.
struct DetectorConfig {
  static let defaultSensitivity = 0.6
  static let defaultNoiseFloor = 8
  static let fullScaleRatio = 12
  /// A zone that is switched off: it reports no hits and takes no part in the spill-over test.
  static let off = -1
  /// Zone n plays pad n: the pads are listed in the order of the zones on the mat.
  static let defaultZonePads: [Int] = Array(0..<SensorMap.zones)

  /// Pad played by each of the eight zones (an index into DrumVoices.padNames), or `off`.
  var zonePads: [Int] = DetectorConfig.defaultZonePads
  var threshold: Int = DetectorConfig.thresholdFor(DetectorConfig.defaultSensitivity)
  var fullScale: Int = DetectorConfig.thresholdFor(DetectorConfig.defaultSensitivity) * DetectorConfig.fullScaleRatio
  /// Taken off every reading (0 – 255) before anything else; what is left below zero counts as zero.
  var noiseFloor: Int = DetectorConfig.defaultNoiseFloor
  var retriggerNanos: UInt64 = 55_000_000
  /// A zone that rises less than this share of the strongest zone is treated as spill-over.
  var crosstalk: Float = 0.3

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
/// Not thread-safe: `process` and `reset` belong to the thread that reads the drum. `configure`
/// may be called from any thread.
final class HitDetector {
  typealias Sink = (_ zone: Int, _ pad: Int, _ velocity: Float, _ rise: Int, _ timeNanos: UInt64) -> Void

  static let zones = SensorMap.zones
  /// Frames needed before a jump can be told from a load that was already there.
  static let warmUp = 2
  static let spillWindowNanos: UInt64 = 25_000_000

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

  /// Forget the previous frames, for a new connection.
  func reset() {
    seen = 0
    for zone in 0..<HitDetector.zones {
      previous[zone] = 0
      earlier[zone] = 0
      hasHit[zone] = false
    }
  }

  /// Energy of each zone in the frame processed last, including zones that are switched off.
  func levels() -> [Int] { energy }

  /// `frame` holds one frame of 1024 bytes in wire order. Returns the number of hits reported.
  @discardableResult
  func process(_ frame: ArraySlice<UInt8>, timeNanos: UInt64, sink: Sink) -> Int {
    precondition(frame.count >= SensorMap.rawSize, "a frame is \(SensorMap.rawSize) bytes")
    let config = self.config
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

  /// 0.05 – 1, compressed so that catching only the start of a strike does not sound too quiet.
  static func velocityOf(rise: Int, fullScale: Int) -> Float {
    let share = min(1, max(0, Float(rise) / Float(max(1, fullScale))))
    // Kotlin's Float.pow works in Double and rounds once; doing the same keeps both apps bit-equal.
    return min(1, max(0.05, Float(pow(Double(share), Double(Float(0.6))))))
  }
}
