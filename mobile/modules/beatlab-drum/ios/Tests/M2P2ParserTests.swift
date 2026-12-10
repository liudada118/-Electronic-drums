import XCTest
@testable import BeatlabDrumCore

/// The same cases as app-prototype/tests/bluetooth-m2p2.test.cjs, plus a record captured from the
/// real drum, so the Swift decoder is held to the browser's and to the device's bytes.
final class M2P2ParserTests: XCTestCase {
  private let uart: [UInt8] = [0xaa, 0x55, 0x03, 0x99]

  /// The documented all-zero sample.
  private let sampleHeader: [UInt8] = [0x4d, 0x32, 0x50, 0x32, 0x01, 0x00, 0x15, 0x00, 0x01, 0x00, 0x00, 0x00, 0xcd, 0x38, 0x29, 0x8c]
  private let samplePayload: [UInt8] = [0x03, 0xaa, 0x55, 0x03, 0x99, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00]

  /// One record from the drum JQ-A4C138C21145 (nRF Connect log, 2026-12-07 17:19:29.442).
  private let captured: [UInt8] = [
    0x4D, 0x32, 0x50, 0x32, 0x01, 0x00, 0x1D, 0x00, 0x7E, 0xFF, 0x04, 0x00, 0x5D, 0x4E, 0xFF, 0x2E,
    0x03, 0xAA, 0x55, 0x03, 0x99, 0xFF, 0x00, 0xD0, 0x00, 0x00, 0x07, 0xFF, 0x00, 0xFF, 0x00, 0xFF,
    0x00, 0xFF, 0x00, 0xFF, 0x00, 0xFF, 0x00, 0x02, 0x00, 0x00, 0x09, 0xAA, 0x00,
  ]

  private func literalPayload(_ bytes: [UInt8]) -> [UInt8] {
    var out: [UInt8] = []
    var at = 0
    while at < bytes.count {
      let count = min(128, bytes.count - at)
      out.append(UInt8(count - 1))
      out.append(contentsOf: bytes[at..<(at + count)])
      at += count
    }
    return out
  }

  private func record(_ uartFrame: [UInt8], seq: UInt32 = 1, crc: UInt32? = nil, code: UInt8 = 1, payload: [UInt8]? = nil) -> [UInt8] {
    let body = payload ?? literalPayload(uartFrame)
    let check = crc ?? M2P2Parser.crc32IEEE(uartFrame)
    var header: [UInt8] = [0x4d, 0x32, 0x50, 0x32, code, 0]
    header += [UInt8(body.count & 0xff), UInt8(body.count >> 8)]
    header += [UInt8(seq & 0xff), UInt8((seq >> 8) & 0xff), UInt8((seq >> 16) & 0xff), UInt8(seq >> 24)]
    header += [UInt8(check & 0xff), UInt8((check >> 8) & 0xff), UInt8((check >> 16) & 0xff), UInt8(check >> 24)]
    return header + body
  }

  private func frame8(_ pressure: [UInt8] = [UInt8](repeating: 0, count: 1024), attitude: [UInt8] = []) -> [UInt8] {
    uart + pressure + attitude
  }

  private func collect() -> (parser: M2P2Parser, frames: () -> [M2P2Frame]) {
    var frames: [M2P2Frame] = []
    let parser = M2P2Parser { frames.append($0) }
    return (parser, { frames })
  }

  func testDocumentedSampleDecodesToZeros() {
    let (parser, frames) = collect()
    parser.push(sampleHeader + samplePayload)
    XCTAssertEqual(frames().count, 1)
    let frame = frames()[0]
    XCTAssertEqual(frame.sequence, 1)
    XCTAssertEqual(frame.bytesPerPoint, 1)
    XCTAssertEqual(frame.uartFrame.count, 1028)
    XCTAssertEqual(Array(frame.uartFrame[0..<4]), uart)
    XCTAssertEqual(frame.pressure.count, 1024)
    XCTAssertTrue(frame.pressure.allSatisfy { $0 == 0 })
    XCTAssertTrue(frame.attitude.isEmpty)
    XCTAssertEqual(M2P2Parser.crc32IEEE(frame.uartFrame), 0x8c29_38cd)
    XCTAssertEqual(parser.frames, 1)
    XCTAssertEqual(parser.invalidFrames, 0)
  }

  func testRecordCapturedFromTheRealDrum() {
    let (parser, frames) = collect()
    parser.push(captured)
    XCTAssertEqual(parser.invalidFrames, 0)
    XCTAssertEqual(frames().count, 1)
    let frame = frames()[0]
    XCTAssertEqual(frame.sequence, 327_550)
    XCTAssertEqual(frame.bytesPerPoint, 1)
    XCTAssertEqual(frame.uartFrame.count, 1028)
    XCTAssertEqual(M2P2Parser.crc32IEEE(frame.uartFrame), 0x2eff_4e5d)
    // Two points were above zero when it was recorded (same result as the browser decoder).
    var nonZero: [Int: UInt16] = [:]
    for (index, value) in frame.pressure.enumerated() where value != 0 { nonZero[index] = value }
    XCTAssertEqual(nonZero, [209: 7, 980: 9])
  }

  func testRepeatCommandsCountOnceAnd128Times() {
    let once: [UInt8] = [0x80, 0x00]
    var payload = literalPayload(uart)
    for _ in 0..<1024 { payload += once }
    XCTAssertEqual(payload.count, 5 + 2048)
    let (parser, frames) = collect()
    parser.push(record(frame8(), payload: payload))
    XCTAssertEqual(frames().count, 1)
    XCTAssertTrue(frames()[0].pressure.allSatisfy { $0 == 0 })

    let (other, more) = collect()
    var long = literalPayload(uart)
    for _ in 0..<8 { long += [0xff, 0x07] }
    other.push(record(frame8([UInt8](repeating: 7, count: 1024)), payload: long))
    XCTAssertEqual(more().count, 1)
    XCTAssertTrue(more()[0].pressure.allSatisfy { $0 == 7 })
  }

  func testLiteralRunsCarryAnyPressure() {
    let pressure = (0..<1024).map { UInt8($0 % 256) }
    let (parser, frames) = collect()
    parser.push(record(frame8(pressure)))
    XCTAssertEqual(frames().count, 1)
    XCTAssertEqual(frames()[0].pressure.map { UInt8($0) }, pressure)
  }

  func testWrongCrcIsRejectedAndCounted() {
    let (parser, frames) = collect()
    parser.push(record(frame8(), crc: 0x1234_5678))
    XCTAssertEqual(frames().count, 0)
    XCTAssertEqual(parser.crcErrors, 1)
    XCTAssertEqual(parser.invalidFrames, 1)
  }

  func testGarbageBeforeARecordIsDropped() {
    let (parser, frames) = collect()
    parser.push([0x01, 0x02, 0x4d, 0x32, 0x03] + record(frame8()))
    XCTAssertEqual(frames().count, 1)
    XCTAssertEqual(parser.droppedBytes, 5)
  }

  func testRecordSplitOverNotificationsDecodesOnceAtTheEnd() {
    let bytes = record(frame8([UInt8](repeating: 3, count: 1024)), seq: 42)
    let (parser, frames) = collect()
    parser.push(Array(bytes[0..<10]))
    parser.push(Array(bytes[10..<500]))
    XCTAssertEqual(frames().count, 0)
    parser.push(Array(bytes[500...]))
    XCTAssertEqual(frames().count, 1)
    XCTAssertEqual(frames()[0].sequence, 42)
  }

  func testSixteenBitAndAttitudeTailsAreRecognised() {
    var wide: [UInt8] = uart
    for point in 0..<1024 { wide += [UInt8(point & 0xff), UInt8(point >> 8)] }
    let (parser, frames) = collect()
    parser.push(record(wide))
    XCTAssertEqual(frames().count, 1)
    XCTAssertEqual(frames()[0].bytesPerPoint, 2)
    XCTAssertEqual(frames()[0].pressure[1023], 1023)

    for tail in [16, 36, 52] {
      let (tailed, got) = collect()
      tailed.push(record(frame8(attitude: [UInt8](repeating: 0x5a, count: tail))))
      XCTAssertEqual(got().count, 1, "tail \(tail)")
      XCTAssertEqual(got()[0].attitude.count, tail)
      XCTAssertEqual(got()[0].bytesPerPoint, 1)
    }
  }

  func testUnknownRecordCodeIsAFormatError() {
    let (parser, frames) = collect()
    parser.push(record(frame8(), code: 2))
    XCTAssertEqual(frames().count, 0)
    XCTAssertEqual(parser.formatErrors, 1)
  }

  func testTwoRecordsInOneNotification() {
    let (parser, frames) = collect()
    parser.push(captured + captured)
    XCTAssertEqual(frames().count, 2)
    XCTAssertEqual(parser.invalidFrames, 0)
  }
}
