import XCTest
@testable import BeatlabDrumCore

/// Ports of HitDetectorTest.kt and SensorMapTest.kt with the same expected values, so the iOS and
/// Android apps hear the same hits.
final class HitDetectorTests: XCTestCase {
  private struct Hit {
    let zone: Int, pad: Int, velocity: Float, rise: Int, time: UInt64, onset: UInt64
  }

  private let frameNanos: UInt64 = 10_000_000

  /// Top-left cell (row, column on the front of the mat) of a 3 x 3 patch inside each zone: the strips are
  /// four columns wide (zone z is columns 4z to 4z + 3), the patches at different heights.
  private let spots = [(9, 0), (4, 4), (12, 8), (7, 12), (14, 16), (3, 20), (10, 24), (16, 28)]

  /// Sets a patch of crossing points, given in the canonical view. The frame position of a point is
  /// written out here, not taken from the code under test.
  private func press(_ frame: [UInt8], _ row: Int, _ column: Int, _ value: Int, rows: Int = 3, columns: Int = 3) -> [UInt8] {
    var out = frame
    for y in row..<(row + rows) {
      for x in column..<(column + columns) { out[x * 32 + 21 - y] = UInt8(value) }
    }
    return out
  }

  private func pressZone(_ frame: [UInt8], _ zone: Int, _ value: Int) -> [UInt8] {
    press(frame, spots[zone].0, spots[zone].1, value)
  }

  private func blank() -> [UInt8] { [UInt8](repeating: 0, count: 1024) }
  private func quiet(_ count: Int) -> [[UInt8]] { (0..<count).map { _ in blank() } }

  /// A strike held for two frames on `zone` after four quiet frames, then quiet again (HITLAB reports it 30 ms in).
  private func strikeOn(_ zone: Int, _ value: Int = 200) -> [[UInt8]] {
    quiet(4) + [pressZone(blank(), zone, value), pressZone(blank(), zone, value)] + quiet(6)
  }

  private func run(_ detector: HitDetector, _ frames: [[UInt8]], start: UInt64 = 0) -> [Hit] {
    var hits: [Hit] = []
    for (index, frame) in frames.enumerated() {
      detector.process(frame[...], timeNanos: start + UInt64(index) * frameNanos) { zone, pad, velocity, rise, time, onset in
        hits.append(Hit(zone: zone, pad: pad, velocity: velocity, rise: rise, time: time, onset: onset))
      }
    }
    return hits
  }

  func testEachZoneReportsItsOwnPadOnceWithTheTimeItBegan() {
    XCTAssertEqual(HitDetector.zones, 8)
    for zone in 0..<8 {
      let hits = run(HitDetector(), strikeOn(zone))
      XCTAssertEqual(hits.count, 1)
      XCTAssertEqual(hits[0].zone, zone)
      XCTAssertEqual(hits[0].pad, DetectorConfig.defaultZonePads[zone])
      XCTAssertEqual(hits[0].rise, 9 * (200 - 8))
      XCTAssertEqual(hits[0].onset, 4 * frameNanos)
      XCTAssertEqual(hits[0].time, 7 * frameNanos)
      XCTAssertEqual(hits[0].velocity, 0.97, accuracy: 1e-6)
    }
    XCTAssertEqual(DetectorConfig.defaultZonePads, [2, 7, 4, 6, 1, 3, 0, 5])
  }

  func testHarderStrikeIsLouder() {
    let soft = run(HitDetector(), strikeOn(4, 30))
    let hard = run(HitDetector(), strikeOn(4, 250))
    XCTAssertEqual(soft.count, 1)
    XCTAssertEqual(hard.count, 1)
    XCTAssertGreaterThan(hard[0].velocity, soft[0].velocity)
    XCTAssertTrue(soft[0].velocity >= 0.05 && hard[0].velocity <= 1)
    XCTAssertEqual(soft[0].velocity, Float((100 * pow(9.0 * 22 / 1800, 0.7)).rounded()) / 100, accuracy: 1e-6)
  }

  func testRestingOrCreepingLoadDoesNotTrigger() {
    let resting = (0..<20).map { _ in press(blank(), 2, 2, 200, rows: 3, columns: 8) }
    XCTAssertEqual(run(HitDetector(), resting).count, 0)
    let creeping = quiet(4) + (1...60).map { pressZone(blank(), 5, $0 + 8) }
    XCTAssertEqual(run(HitDetector(), creeping).count, 0)
  }

  func testStrikeOnTopOfRestingLoadTriggers() {
    let resting = press(blank(), 2, 2, 120, rows: 3, columns: 8)
    let struck = pressZone(resting, 3, 220)
    let hits = run(HitDetector(), Array(repeating: resting, count: 5) + [struck, struck] + Array(repeating: resting, count: 4))
    XCTAssertEqual(hits.count, 1)
    XCTAssertEqual(hits[0].zone, 3)
    XCTAssertEqual(hits[0].onset, 5 * frameNanos)
  }

  func testSecondStrikeCountsOnlyAfterTheQuietTime() {
    let held = pressZone(blank(), 1, 120)
    let again = pressZone(blank(), 1, 230)
    let frames = quiet(4) + Array(repeating: held, count: 5) + [again, again] + quiet(8)
    XCTAssertEqual(run(HitDetector(), frames).map(\.onset), [4 * frameNanos, 9 * frameNanos])
    var slow = DetectorConfig()
    slow.retriggerNanos = 60_000_000
    XCTAssertEqual(run(HitDetector(config: slow), frames).map(\.onset), [4 * frameNanos])
    XCTAssertEqual(DetectorConfig().retriggerNanos, 30_000_000)
  }

  func testTwoZonesStruckTogetherBothCount() {
    let both = pressZone(pressZone(blank(), 0, 200), 7, 170)
    XCTAssertEqual(Set(run(HitDetector(), quiet(4) + [both, both] + quiet(6)).map(\.zone)), [0, 7])
  }

  func testNoiseFloorIsClampedAndApplied() {
    XCTAssertEqual(DetectorConfig().noiseFloor, 8)
    XCTAssertEqual(DetectorConfig().withNoiseFloor(-5).noiseFloor, 0)
    XCTAssertEqual(DetectorConfig().withNoiseFloor(300).noiseFloor, 255)
    let flicker = (0..<40).map { $0 > 4 && $0 % 6 == 0 ? press(blank(), 3, 24, 6, rows: 1, columns: 2) : blank() }
    XCTAssertGreaterThan(run(HitDetector(config: DetectorConfig().withNoiseFloor(0)), flicker).count, 0)
    XCTAssertEqual(run(HitDetector(), flicker).count, 0)
  }

  func testSensitivitySetsHowFarOnePointMustRise() {
    XCTAssertEqual([0, 0.2, 0.4, 0.6, 0.8, 1].map(DetectorConfig.stepsFor), [5, 4, 3, 2, 1, 1])
    XCTAssertEqual(DetectorConfig().steps, 2)
    func light(_ rise: Int) -> [[UInt8]] { quiet(4) + [pressZone(blank(), 6, 8 + rise), pressZone(blank(), 6, 8 + rise)] + quiet(6) }
    for (sensitivity, steps) in [(0.0, 5), (0.4, 3), (0.6, 2), (1.0, 1)] {
      let config = DetectorConfig().withSensitivity(sensitivity)
      XCTAssertEqual(run(HitDetector(config: config), light(steps)).count, 1)
      if steps > 1 { XCTAssertEqual(run(HitDetector(config: config), light(steps - 1)).count, 0) }
    }
    // the keys keep their threshold
    XCTAssertEqual(DetectorConfig.thresholdFor(0.6), 236)
  }

  func testZoneSwitchedOffReportsNothing() {
    var off = DetectorConfig()
    off.zonePads[1] = DetectorConfig.off
    XCTAssertEqual(run(HitDetector(config: off), strikeOn(1, 250)).count, 0)
  }

  func testFramesThatArriveTogetherAreNotAGap() {
    let detector = HitDetector()
    let frames = quiet(4) + [pressZone(blank(), 0, 200), pressZone(blank(), 0, 200)] + quiet(8)
    var onsets: [UInt64] = []
    for (index, frame) in frames.enumerated() {
      let time: UInt64 = index <= 4 ? UInt64(index) * frameNanos : 110_000_000 + UInt64(index) * 10_000
      detector.process(frame[...], timeNanos: time) { _, _, _, _, _, onset in onsets.append(onset) }
    }
    XCTAssertEqual(onsets, [4 * frameNanos])
  }

  // MARK: SensorMap

  func testCornersCarryTheHardwareChannels() {
    XCTAssertEqual(SensorMap.channel(row: 0, column: 0), 22)
    XCTAssertEqual(SensorMap.channel(row: 0, column: 31), 1014)
    XCTAssertEqual(SensorMap.channel(row: 21, column: 0), 1)
    XCTAssertEqual(SensorMap.channel(row: 21, column: 31), 993)
    XCTAssertEqual(SensorMap.rawIndex(row: 0, column: 0), 21)
    XCTAssertEqual(SensorMap.rawIndex(row: 21, column: 31), 992)
  }

  func testFrameHolds704PointsAnd320Unused() {
    XCTAssertEqual(SensorMap.points, 704)
    let used = Set(SensorMap.rawIndexOfCell)
    XCTAssertEqual(used.count, 704)
    XCTAssertTrue(used.allSatisfy { $0 % 32 <= 21 })
    XCTAssertEqual((0..<1024).filter { !used.contains($0) }.count, 320)
  }

  func testZoneSizesMatchThePages() {
    XCTAssertEqual(SensorMap.zoneRaw.map(\.count), Array(repeating: 88, count: 8))
    XCTAssertEqual(SensorMap.zoneOfCell, (0..<SensorMap.points).map { $0 % 32 / 4 })
  }

  // MARK: DrumSession end to end

  private final class Recorder: DrumSessionListener {
    var hits: [(zone: Int, pad: Int)] = []
    func session(_ session: DrumSession, hitZone zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: UInt64, onsetNanos: UInt64, sequence: Int) {
      hits.append((zone, pad))
    }
    func session(_ session: DrumSession, monitorFrame frame: String, levels: [Int]) {}
  }

  /// Bluetooth records in, hits out: the path the app takes on iOS.
  func testSessionTurnsBluetoothRecordsIntoHits() {
    func record(_ pressure: [UInt8], seq: UInt32) -> [UInt8] {
      let uartFrame: [UInt8] = [0xaa, 0x55, 0x03, 0x99] + pressure
      var body: [UInt8] = []
      var at = 0
      while at < uartFrame.count {
        let count = min(128, uartFrame.count - at)
        body.append(UInt8(count - 1))
        body += uartFrame[at..<(at + count)]
        at += count
      }
      let crc = M2P2Parser.crc32IEEE(uartFrame)
      var header: [UInt8] = [0x4d, 0x32, 0x50, 0x32, 1, 0, UInt8(body.count & 0xff), UInt8(body.count >> 8)]
      header += [UInt8(seq & 0xff), UInt8((seq >> 8) & 0xff), UInt8((seq >> 16) & 0xff), UInt8(seq >> 24)]
      header += [UInt8(crc & 0xff), UInt8((crc >> 8) & 0xff), UInt8((crc >> 16) & 0xff), UInt8(crc >> 24)]
      return header + body
    }
    let recorder = Recorder()
    let session = DrumSession(config: DetectorConfig(), connectionId: "c1", deviceId: "d1", listener: recorder)
    let frames = strikeOn(6, 220)
    for (index, frame) in frames.enumerated() {
      session.accept(Data(record(frame, seq: UInt32(index))), timeNanos: UInt64(index) * frameNanos)
    }
    XCTAssertEqual(session.frames, frames.count)
    XCTAssertEqual(session.rejected, 0)
    XCTAssertEqual(recorder.hits.count, 1)
    XCTAssertEqual(recorder.hits.first?.zone, 6)
    XCTAssertEqual(recorder.hits.first?.pad, 6)
  }
}
