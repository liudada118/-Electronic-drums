import Foundation

/// One decoded M2P2 record: the UART frame the drum would have sent over a serial line.
///
/// The device sends M2P2 records on the notify characteristic (service FFF0, characteristic FFF1).
/// A record is a 16-byte header — "M2P2", 0x01, 0x00, a 16-bit little-endian payload length, a
/// 32-bit little-endian sequence number and a 32-bit little-endian CRC32 — followed by a PackBits
/// coded UART frame. Decoding it gives the same `AA 55 03 99` + 1024 pressure bytes the serial
/// parser expects, so the rest of the pipeline is shared with the USB path.
struct M2P2Frame {
  let sequence: UInt32
  /// Includes the 4-byte `AA 55 03 99` header, then 1024 one-byte or 512 two-byte points.
  let uartFrame: [UInt8]
  /// Bytes after the pressure points (16, 36 or 52), empty when the record carries none.
  let attitude: [UInt8]
  /// 1 for one byte per point, 2 for two. The 8-bit engine only plays the first kind.
  let bytesPerPoint: Int
  /// The 1024 pressure readings; for `bytesPerPoint == 2` every pair makes one little-endian value.
  let pressure: [UInt16]
}

/// Decodes the M2P2 record stream. A port of `drum-bluetooth.js` and of the workbench's
/// `docs/bluetooth-m2p2.md`, kept byte for byte so both paths agree.
///
/// The parser keeps its own buffer: a BLE notification may carry a whole record (the drum sends
/// about 90 a second, about 44 bytes each at rest) but also half of one.
final class M2P2Parser {
  static let magic: [UInt8] = [0x4d, 0x32, 0x50, 0x32]          // "M2P2"
  static let uartHeader: [UInt8] = [0xaa, 0x55, 0x03, 0x99]
  static let headerSize = 16
  static let points = 1024
  static let wire = uartHeader.count + points                    // 1028
  static let maxUART = 2104                                      // 8 or 16 bit pressure plus the longest tail
  static let maxPayload = 2 * maxUART                            // one command produces at least one byte
  static let minPayload = 2 * ((wire + 127) / 128)               // the shortest run of repeat commands
  static let maxRecord = headerSize + maxPayload
  static let attitudeLengths = [0, 16, 36, 52]

  /// IEEE CRC32: reflected polynomial 0xEDB88320, initial and final XOR 0xFFFFFFFF.
  private static let crcTable: [UInt32] = {
    var table = [UInt32](repeating: 0, count: 256)
    for index in 0..<256 {
      var crc = UInt32(index)
      for _ in 0..<8 {
        crc = (crc >> 1) ^ (crc & 1 != 0 ? 0xedb8_8320 : 0)
      }
      table[index] = crc
    }
    return table
  }()

  static func crc32IEEE(_ bytes: ArraySlice<UInt8>) -> UInt32 {
    var crc: UInt32 = 0xffff_ffff
    for byte in bytes {
      crc = (crc >> 8) ^ crcTable[Int((crc ^ UInt32(byte)) & 0xff)]
    }
    return (crc ^ 0xffff_ffff)
  }

  static func crc32IEEE(_ bytes: [UInt8]) -> UInt32 {
    return crc32IEEE(bytes[...])
  }

  // Counters, read from the stats timer.
  private(set) var frames = 0
  private(set) var invalidFrames = 0
  private(set) var crcErrors = 0
  private(set) var decodeErrors = 0
  private(set) var formatErrors = 0
  private(set) var droppedBytes = 0
  private(set) var lastSequence: UInt32?

  var buffered: Int { end - start }

  private var buffer = [UInt8](repeating: 0, count: M2P2Parser.maxRecord)
  private var start = 0
  private var end = 0
  private let onFrame: (M2P2Frame) -> Void

  init(onFrame: @escaping (M2P2Frame) -> Void) {
    self.onFrame = onFrame
  }

  func reset() {
    start = 0
    end = 0
    frames = 0
    invalidFrames = 0
    crcErrors = 0
    decodeErrors = 0
    formatErrors = 0
    droppedBytes = 0
    lastSequence = nil
  }

  func push(_ bytes: [UInt8]) {
    var offset = 0
    while offset < bytes.count {
      if end == buffer.count {
        buffer.replaceSubrange(0..<(end - start), with: buffer[start..<end])
        end -= start
        start = 0
      }
      let count = min(bytes.count - offset, buffer.count - end)
      buffer.replaceSubrange(end..<(end + count), with: bytes[offset..<(offset + count)])
      end += count
      offset += count
      parse()
    }
  }

  private func findMagic(from: Int) -> Int {
    guard end - M2P2Parser.magic.count >= from else { return -1 }
    var at = from
    while at <= end - M2P2Parser.magic.count {
      if buffer[at] == M2P2Parser.magic[0] {
        var found = true
        for index in 1..<M2P2Parser.magic.count where buffer[at + index] != M2P2Parser.magic[index] {
          found = false
          break
        }
        if found { return at }
      }
      at += 1
    }
    return -1
  }

  private func discardBefore(_ position: Int) {
    droppedBytes += position - start
    start = position
  }

  private func reject(_ kind: String) {
    invalidFrames += 1
    if kind == "decode" { decodeErrors += 1 } else if kind == "crc" { crcErrors += 1 } else { formatErrors += 1 }
    // A real record may start inside this corrupt one: step over the magic only.
    discardBefore(start + 1)
  }

  /// Fixed unsigned PackBits: 0x80 repeats once, 0xFF repeats 128 times.
  private func decode(from: Int, to: Int) -> [UInt8]? {
    var output = [UInt8](repeating: 0, count: M2P2Parser.maxUART)
    var read = from
    var written = 0
    while read < to {
      let control = buffer[read]
      read += 1
      let count = Int(control & 0x7f) + 1
      if written + count > M2P2Parser.maxUART { return nil }
      if control < 0x80 {
        if read + count > to { return nil }
        for index in 0..<count { output[written + index] = buffer[read + index] }
        read += count
      } else {
        if read >= to { return nil }
        let value = buffer[read]
        for index in 0..<count { output[written + index] = value }
        read += 1
      }
      written += count
    }
    return Array(output[0..<written])
  }

  private func toFrame(_ uartFrame: [UInt8], sequence: UInt32) -> M2P2Frame? {
    guard uartFrame.count >= M2P2Parser.uartHeader.count else { return nil }
    for index in 0..<M2P2Parser.uartHeader.count where uartFrame[index] != M2P2Parser.uartHeader[index] {
      return nil
    }
    for width in 1...2 {
      let pressureEnd = M2P2Parser.uartHeader.count + M2P2Parser.points * width
      guard pressureEnd <= uartFrame.count else { continue }
      let tail = uartFrame.count - pressureEnd
      guard M2P2Parser.attitudeLengths.contains(tail) else { continue }
      if width == 1 {
        return M2P2Frame(
          sequence: sequence,
          uartFrame: uartFrame,
          attitude: Array(uartFrame[pressureEnd...]),
          bytesPerPoint: 1,
          pressure: uartFrame[M2P2Parser.uartHeader.count..<pressureEnd].map { UInt16($0) }
        )
      }
      var pressure = [UInt16](repeating: 0, count: M2P2Parser.points)
      for point in 0..<M2P2Parser.points {
        let at = M2P2Parser.uartHeader.count + 2 * point
        pressure[point] = UInt16(uartFrame[at]) | (UInt16(uartFrame[at + 1]) << 8)
      }
      return M2P2Frame(
        sequence: sequence,
        uartFrame: uartFrame,
        attitude: Array(uartFrame[pressureEnd...]),
        bytesPerPoint: 2,
        pressure: pressure
      )
    }
    return nil
  }

  private func parse() {
    while buffered > 0 {
      let magic = findMagic(from: start)
      if magic < 0 {
        // Nothing that could be a record: keep only the last three bytes, which may begin a magic.
        discardBefore(max(start, end - (M2P2Parser.magic.count - 1)))
        return
      }
      discardBefore(magic)
      if buffered < M2P2Parser.headerSize { return }

      let version = buffer[start + 4]
      let kind = buffer[start + 5]
      let size = Int(buffer[start + 6]) | (Int(buffer[start + 7]) << 8)
      guard version == 0x01, kind == 0x00,
            size >= M2P2Parser.minPayload, size <= M2P2Parser.maxPayload else {
        reject("format")
        continue
      }
      let recordEnd = start + M2P2Parser.headerSize + size
      if recordEnd > end { return }

      guard let uartFrame = decode(from: start + M2P2Parser.headerSize, to: recordEnd) else {
        reject("decode")
        continue
      }
      let expected = UInt32(buffer[start + 12])
        | (UInt32(buffer[start + 13]) << 8)
        | (UInt32(buffer[start + 14]) << 16)
        | (UInt32(buffer[start + 15]) << 24)
      guard M2P2Parser.crc32IEEE(uartFrame) == expected else {
        reject("crc")
        continue
      }
      let sequence = UInt32(buffer[start + 8])
        | (UInt32(buffer[start + 9]) << 8)
        | (UInt32(buffer[start + 10]) << 16)
        | (UInt32(buffer[start + 11]) << 24)
      guard let frame = toFrame(uartFrame, sequence: sequence) else {
        reject("format")
        continue
      }
      start = recordEnd
      frames += 1
      lastSequence = frame.sequence
      onFrame(frame)
    }
  }
}
