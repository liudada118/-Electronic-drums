import Foundation

/// Decoded audio: one array of samples in -1..1 for each channel, all of the same length.
struct Pcm {
  let sampleRate: Int
  let channels: [[Float]]
  var frames: Int { channels.first?.count ?? 0 }
}

enum WavError: Error, CustomStringConvertible {
  case invalid(String)
  var description: String { if case let .invalid(reason) = self { return reason }; return "invalid WAV" }
}

/// Reads 16-bit PCM RIFF/WAVE files with one or two channels, which is what the bundled drum
/// recordings are. A port of `WavReader.kt`, so both apps read the same files the same way.
enum WavReader {
  static func read(_ bytes: [UInt8]) throws -> Pcm {
    guard bytes.count >= 12, tag(bytes, 0) == "RIFF", tag(bytes, 8) == "WAVE" else { throw WavError.invalid("not a RIFF/WAVE file") }
    var sampleRate = 0
    var channelCount = 0
    var position = 12
    while position + 8 <= bytes.count {
      let id = tag(bytes, position)
      let declared = int32(bytes, position + 4)
      let body = position + 8
      // A size that runs past the end of the file is cut to what is there.
      let size = declared < 0 || declared > bytes.count - body ? bytes.count - body : declared
      if id == "fmt " {
        guard size >= 16 else { throw WavError.invalid("format chunk too short") }
        var format = uint16(bytes, body)
        // WAVE_FORMAT_EXTENSIBLE carries the real format in the first two bytes of its sub-format.
        if format == 0xfffe && size >= 26 { format = uint16(bytes, body + 24) }
        channelCount = uint16(bytes, body + 2)
        sampleRate = int32(bytes, body + 4)
        let blockAlign = uint16(bytes, body + 12)
        let bits = uint16(bytes, body + 14)
        guard format == 1 else { throw WavError.invalid("only uncompressed PCM is supported (format \(format))") }
        guard bits == 16 else { throw WavError.invalid("only 16-bit samples are supported (\(bits))") }
        guard (1...2).contains(channelCount) else { throw WavError.invalid("only mono and stereo are supported (\(channelCount) channels)") }
        guard blockAlign == channelCount * 2 else { throw WavError.invalid("unexpected block size \(blockAlign)") }
        guard (8000...192_000).contains(sampleRate) else { throw WavError.invalid("unsupported sample rate \(sampleRate)") }
      } else if id == "data" {
        guard channelCount > 0 else { throw WavError.invalid("audio data before the format chunk") }
        let frames = size / (channelCount * 2)
        guard frames > 0 else { throw WavError.invalid("no audio data") }
        var channels = [[Float]](repeating: [Float](repeating: 0, count: frames), count: channelCount)
        var at = body
        for frame in 0..<frames {
          for channel in 0..<channelCount {
            let sample = Int16(bitPattern: UInt16(bytes[at]) | (UInt16(bytes[at + 1]) << 8))
            channels[channel][frame] = Float(sample) / 32768
            at += 2
          }
        }
        return Pcm(sampleRate: sampleRate, channels: channels)
      }
      position = body + size + (size & 1)
    }
    throw WavError.invalid("no audio data chunk")
  }

  private static func tag(_ bytes: [UInt8], _ at: Int) -> String {
    String(bytes: bytes[at..<(at + 4)], encoding: .isoLatin1) ?? ""
  }

  private static func uint16(_ bytes: [UInt8], _ at: Int) -> Int { Int(bytes[at]) | (Int(bytes[at + 1]) << 8) }

  private static func int32(_ bytes: [UInt8], _ at: Int) -> Int {
    Int(Int32(bitPattern: UInt32(uint16(bytes, at)) | (UInt32(uint16(bytes, at + 2)) << 16)))
  }
}
