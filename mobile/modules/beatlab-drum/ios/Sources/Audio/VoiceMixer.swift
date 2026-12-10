import Foundation

/// Sums the voices that are sounding, in stereo. A port of `VoiceMixer.kt`.
///
/// Belongs to the audio thread: `start`, `mix` and the properties are only used from the render
/// callback, which is why nothing here locks. DrumMixer hands it kit, volume and hits through its
/// own mailbox.
final class VoiceMixer {
  var kit = DrumVoices.studio
  var volume: Float = 0.68

  private let bank: VoiceBank
  private var data: [Voice?]
  private var position: [Int]
  private var gain: [Float]

  init(bank: VoiceBank, voices: Int = 24) {
    self.bank = bank
    data = [Voice?](repeating: nil, count: voices)
    position = [Int](repeating: 0, count: voices)
    gain = [Float](repeating: 0, count: voices)
  }

  var activeVoices: Int { data.filter { $0 != nil }.count }

  /// Same strength curve as BeatAudio.hit(): 0.12 + level^1.25 * 0.88.
  func start(pad: Int, velocity: Float) {
    guard pad >= 0, pad < DrumVoices.pads else { return }
    let level = min(1, max(0, velocity))
    guard level > 0 else { return }
    var slot = -1
    var oldest = -1
    for index in 0..<data.count {
      if data[index] == nil { slot = index; break }
      if oldest < 0 || position[index] > position[oldest] { oldest = index }
    }
    if slot < 0 { slot = oldest }
    data[slot] = bank.voices[min(DrumVoices.kits - 1, max(0, kit))][pad]
    position[slot] = 0
    // In Double, like Kotlin's Float.pow.
    gain[slot] = 0.12 + Float(pow(Double(level), 1.25)) * 0.88
  }

  func stopAll() {
    for index in 0..<data.count { data[index] = nil }
  }

  /// Writes `frames` frames to the two channel buffers, each sample in -1..1.
  func mix(left out0: UnsafeMutablePointer<Float>, right out1: UnsafeMutablePointer<Float>, frames: Int) {
    out0.update(repeating: 0, count: frames)
    out1.update(repeating: 0, count: frames)
    for index in 0..<data.count {
      guard let voice = data[index] else { continue }
      let from = position[index]
      let count = min(frames, voice.size - from)
      let level = gain[index]
      if count > 0 {
        let left = voice.left.baseAddress! + from
        let right = voice.right.baseAddress! + from
        for offset in 0..<count {
          out0[offset] += left[offset] * level
          out1[offset] += right[offset] * level
        }
      }
      position[index] = from + max(0, count)
      if position[index] >= voice.size { data[index] = nil }
    }
    let master = volume * VoiceMixer.makeUp
    for offset in 0..<frames {
      out0[offset] = VoiceMixer.shape(out0[offset] * master)
      out1[offset] = VoiceMixer.shape(out1[offset] * master)
    }
  }

  /// The prototype sends its drum bus through a compressor that lifts quiet hits by about 4.8 dB
  /// and holds the loudest ones near 0.7. A fixed gain and a soft ceiling come close to that level.
  static let makeUp: Float = 1.7
  private static let knee: Float = 0.6
  private static let room: Float = 0.38

  static func shape(_ value: Float) -> Float {
    let size = abs(value)
    if size <= knee { return value }
    let limited = knee + room * Float(tanh(Double((size - knee) / room)))
    return value < 0 ? -limited : limited
  }
}
