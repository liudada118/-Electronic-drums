import Foundation

/// One prepared drum sound at the output sample rate. The samples live in buffers allocated once,
/// so the audio thread reads them without touching Swift array storage.
final class Voice {
  let left: UnsafeMutableBufferPointer<Float>
  let right: UnsafeMutableBufferPointer<Float>
  private let shared: Bool

  var size: Int { left.count }

  init(left: [Float], right: [Float]?) {
    let leftBuffer = UnsafeMutableBufferPointer<Float>.allocate(capacity: left.count)
    _ = leftBuffer.initialize(from: left)
    self.left = leftBuffer
    if let right, right.count == left.count {
      let rightBuffer = UnsafeMutableBufferPointer<Float>.allocate(capacity: right.count)
      _ = rightBuffer.initialize(from: right)
      self.right = rightBuffer
      shared = false
    } else {
      // A sound without stereo content uses one buffer for both sides.
      self.right = leftBuffer
      shared = true
    }
  }

  deinit {
    left.deallocate()
    if !shared { right.deallocate() }
  }
}

/// `voices[kit][pad]`, and for each pad whether the studio kit plays its recording (true) or a
/// synthesised stand-in.
final class VoiceBank {
  let voices: [[Voice]]
  let sampled: [Bool]
  let sampleRate: Int

  init(voices: [[Voice]], sampled: [Bool], sampleRate: Int) {
    self.voices = voices
    self.sampled = sampled
    self.sampleRate = sampleRate
  }

  var samplePads: Int { sampled.filter { $0 }.count }
}

/// The eight pads and two kits of the fabric drum workbench, prepared once so that a hit only has
/// to be mixed. A port of `DrumVoices.kt`. The studio kit plays the workbench's recordings
/// ("Pearl Master Studio Pack 1" by enoe, CC BY 3.0); the electronic kit is its 808-style synthesis.
enum DrumVoices {
  /// Pad n is the sound of zone n on the mat: top row, the two large middle zones, bottom row.
  static let pads = 8
  static let studio = 0
  static let electronic = 1
  static let kits = 2

  static let padNames = ["crash", "tomHi", "ride", "snare", "tomMid", "hat", "kick", "tomLo"]

  /// Sound of each pad, by its id in DrumSounds; KIT_DEFAULTS of the workbench's mapping.ts.
  static let studioSounds = ["crash", "tom-hi", "ride", "snare", "tom-mid", "hihat-closed", "kick", "tom-lo"]
  static let electronicSounds = ["808-crash", "808-tom", "808-ride", "808-snare", "808-tom", "808-hihat", "808-kick", "808-clap"]

  /// Recording of each studio pad: the file name in the module's resources, without ".wav".
  static let studioFiles = ["crash_01", "tom_01", "ride_01", "snare_01", "tom_02", "hihat_closed", "kick_01", "tom_03"]

  /// Headroom shared with the page, which scales its drum sounds by the same factor.
  static let level: Float = 0.8

  static func padIndex(_ name: String?) -> Int { name.flatMap { padNames.firstIndex(of: $0) } ?? -1 }

  static func kitIndex(_ name: String?) -> Int { name == "electronic" ? electronic : studio }

  /// Prepares every voice for `sampleRate`. `recording` returns the bytes of a studio pad's WAV
  /// file, or nil; a pad whose recording is missing or unreadable plays the workbench's synthesised
  /// version of the same drum, so no pad is ever silent.
  static func render(sampleRate: Int, recording: (Int) -> [UInt8]?) -> VoiceBank {
    var synthesised: [String: Voice] = [:]
    func synth(_ id: String) -> Voice {
      if let voice = synthesised[id] { return voice }
      let voice = synthesise(DrumSounds.sound(id), sampleRate: sampleRate)
      synthesised[id] = voice
      return voice
    }

    var sampled = [Bool](repeating: false, count: pads)
    var studioVoices: [Voice] = []
    for pad in 0..<pads {
      let sound = DrumSounds.sound(studioSounds[pad])
      var voice: Voice?
      if let bytes = recording(pad), let pcm = try? WavReader.read(bytes) {
        voice = fromRecording(pcm, sampleRate: sampleRate, gain: Float(sound.masterGain) * level)
      }
      sampled[pad] = voice != nil
      studioVoices.append(voice ?? synth(sound.id))
    }
    let electronicVoices = (0..<pads).map { synth(electronicSounds[$0]) }
    return VoiceBank(voices: [studioVoices, electronicVoices], sampled: sampled, sampleRate: sampleRate)
  }

  /// One hit of a synthesised sound, at its master gain.
  static func synthesise(_ sound: DrumSounds.Sound, sampleRate: Int) -> Voice {
    var samples = DrumSounds.render(sound, rate: sampleRate)
    let gain = Float(sound.masterGain) * level
    for index in samples.indices { samples[index] *= gain }
    return Voice(left: samples, right: nil)
  }

  /// A recording as the workbench plays it (audio.ts sampleVoice() and playBuffer()): brought to
  /// the output rate, started at most 1 ms before its first audible sample, with a 0.5 ms fade-in
  /// and a 3 ms fade-out so that neither end clicks. Nil for an empty recording.
  static func fromRecording(_ pcm: Pcm, sampleRate: Int, gain: Float) -> Voice? {
    let channels = Resampler.resample(pcm.channels, fromRate: pcm.sampleRate, toRate: sampleRate)
    guard let first = channels.first else { return nil }
    let frames = first.count
    // Only the first 100 ms are searched, so a quiet attack or intended silence is left alone.
    let limit = min(frames, sampleRate / 10)
    var onset = 0
    while onset < limit && channels.allSatisfy({ abs($0[onset]) < silenceFloor }) { onset += 1 }
    let offset = onset < limit ? max(0, onset - sampleRate / 1000) : 0
    let length = frames - offset
    guard length > 0 else { return nil }

    let duration = Double(length) / Double(sampleRate)
    let fadeIn = min(0.0005, duration / 4)
    let fadeOut = max(duration / 2, duration - 0.003)
    var shaped = [[Float]](repeating: [Float](repeating: 0, count: length), count: channels.count)
    for index in 0..<length {
      let time = Double(index) / Double(sampleRate)
      let envelope: Double
      if time < fadeIn { envelope = time / fadeIn } else if time <= fadeOut { envelope = 1 } else { envelope = (duration - time) / (duration - fadeOut) }
      let level = Float(envelope) * gain
      for channel in 0..<channels.count { shaped[channel][index] = channels[channel][offset + index] * level }
    }
    return Voice(left: shaped[0], right: shaped.count > 1 ? shaped[1] : nil)
  }

  /// Below this a sample counts as silence when looking for the start of a recording.
  private static let silenceFloor: Float = 0.0001
}
