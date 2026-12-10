import XCTest
@testable import BeatlabDrumCore

/// Ports of HitDetectorTest.kt and SensorMapTest.kt with the same expected values, so the iOS and
/// Android apps hear the same hits.
final class HitDetectorTests: XCTestCase {
  private struct Hit {
    let zone: Int, pad: Int, velocity: Float, rise: Int, time: UInt64
  }

  private let frameNanos: UInt64 = 10_000_000

  /// Top-left cell (row, column on the front of the mat) of a 3 x 3 patch inside each zone.
  private let spots = [(2, 3), (2, 13), (2, 23), (9, 7), (9, 21), (18, 3), (18, 13), (18, 23)]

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

  private func run(_ detector: HitDetector, _ frames: [[UInt8]], start: UInt64 = 0) -> [Hit] {
    var hits: [Hit] = []
    for (index, frame) in frames.enumerated() {
      detector.process(frame[...], timeNanos: start + UInt64(index) * frameNanos) { zone, pad, velocity, rise, time in
        hits.append(Hit(zone: zone, pad: pad, velocity: velocity, rise: rise, time: time))
      }
    }
    return hits
  }

  func testEachZoneReportsItsOwnPad() {
    XCTAssertEqual(HitDetector.zones, 8)
    for zone in 0..<8 {
      let hits = run(HitDetector(), [blank(), blank(), pressZone(blank(), zone, 200)])
      XCTAssertEqual(hits.count, 1)
      XCTAssertEqual(hits[0].zone, zone)
      XCTAssertEqual(hits[0].pad, DetectorConfig.defaultZonePads[zone])
      XCTAssertEqual(hits[0].rise, 9 * (200 - 8))
    }
    XCTAssertEqual(DetectorConfig.defaultZonePads, [2, 0, 5, 4, 1, 7, 6, 3])
  }

  func testOneStrikeIsOneHitOnTheFrameItAppears() {
    let strike = pressZone(blank(), 0, 180)
    let louder = pressZone(blank(), 0, 240)
    let hits = run(HitDetector(), [blank(), blank(), blank(), strike, louder, strike, blank(), blank()])
    XCTAssertEqual(hits.count, 1)
    XCTAssertEqual(hits[0].zone, 0)
    XCTAssertEqual(hits[0].time, 3 * frameNanos)
    XCTAssertEqual(hits[0].rise, 9 * (180 - 8))
  }

  func testHarderStrikeIsLouder() {
    let soft = run(HitDetector(), [blank(), blank(), pressZone(blank(), 4, 60)])
    let hard = run(HitDetector(), [blank(), blank(), pressZone(blank(), 4, 250)])
    XCTAssertEqual(soft.count, 1)
    XCTAssertEqual(hard.count, 1)
    XCTAssertGreaterThan(hard[0].velocity, soft[0].velocity)
    XCTAssertTrue(soft[0].velocity >= 0.05 && hard[0].velocity <= 1)
  }

  func testRestingOrCreepingLoadDoesNotTrigger() {
    let resting = (0..<6).map { _ in press(blank(), 2, 2, 200, rows: 3, columns: 8) }
    XCTAssertEqual(run(HitDetector(), resting).count, 0)
    let creeping = (1...40).map { pressZone(blank(), 5, $0 * 5) }
    XCTAssertEqual(run(HitDetector(), creeping).count, 0)
  }

  func testStrikeOnTopOfRestingLoadTriggers() {
    let resting = press(blank(), 2, 2, 120, rows: 3, columns: 8)
    let struck = pressZone(resting, 3, 220)
    let hits = run(HitDetector(), [resting, resting, resting, struck])
    XCTAssertEqual(hits.count, 1)
    XCTAssertEqual(hits[0].zone, 3)
    XCTAssertEqual(hits[0].rise, 9 * (220 - 8))
  }

  func testSecondStrikeCountsOnlyAfterTheQuietTime() {
    let strike = pressZone(blank(), 1, 200)
    let frames = [blank(), blank(), strike, blank(), strike, blank(), blank(), blank(), blank(), blank(), strike]
    let hits = run(HitDetector(), frames)
    XCTAssertEqual(hits.map(\.time), [2 * frameNanos, 10 * frameNanos])
    XCTAssertTrue(hits.allSatisfy { $0.zone == 1 })
  }

  func testTwoZonesStruckTogetherBothCount() {
    let both = pressZone(pressZone(blank(), 0, 200), 7, 170)
    XCTAssertEqual(Set(run(HitDetector(), [blank(), blank(), both]).map(\.zone)), [0, 7])
  }

  func testNoiseFloorIsClampedAndApplied() {
    XCTAssertEqual(DetectorConfig().noiseFloor, 8)
    XCTAssertEqual(DetectorConfig().withNoiseFloor(-5).noiseFloor, 0)
    XCTAssertEqual(DetectorConfig().withNoiseFloor(300).noiseFloor, 255)
    let quiet = DetectorConfig().withNoiseFloor(30)
    let high = [UInt8](repeating: 30, count: 1024)
    let hits = run(HitDetector(config: quiet), [high, high, pressZone(high, 3, 200)])
    XCTAssertEqual(hits.count, 1)
    XCTAssertEqual(hits[0].rise, 9 * (200 - 30))
  }

  func testSensitivityThresholds() {
    XCTAssertEqual(DetectorConfig.thresholdFor(0), 500)
    XCTAssertEqual(DetectorConfig.thresholdFor(1), 60)
    XCTAssertEqual(DetectorConfig.thresholdFor(0.6), 236)
    XCTAssertEqual(DetectorConfig().fullScale, 236 * 12)
  }

  func testZoneSwitchedOffReportsNothing() {
    var off = DetectorConfig()
    off.zonePads[1] = DetectorConfig.off
    XCTAssertEqual(run(HitDetector(config: off), [blank(), blank(), pressZone(blank(), 1, 250)]).count, 0)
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

  func testZoneSizesMatchTheWorkbench() {
    XCTAssertEqual(SensorMap.zoneRaw.map(\.count), [24, 24, 24, 88, 88, 26, 29, 26])
  }

  // MARK: DrumSession end to end

  private final class Recorder: DrumSessionListener {
    var hits: [(zone: Int, pad: Int)] = []
    func session(_ session: DrumSession, hitZone zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: UInt64, sequence: Int) {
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
    let frames = [blank(), blank(), pressZone(blank(), 6, 220)]
    for (index, frame) in frames.enumerated() {
      session.accept(Data(record(frame, seq: UInt32(index))), timeNanos: UInt64(index) * frameNanos)
    }
    XCTAssertEqual(session.frames, 3)
    XCTAssertEqual(session.rejected, 0)
    XCTAssertEqual(recorder.hits.count, 1)
    XCTAssertEqual(recorder.hits.first?.zone, 6)
    XCTAssertEqual(recorder.hits.first?.pad, 6)
  }
}
