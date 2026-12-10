import XCTest
@testable import BeatlabDrumCore

/// Ports of the AudioTest.kt cases that need no audio hardware.
final class AudioTests: XCTestCase {
  private func sample(_ name: String) throws -> [UInt8] {
    let url = try XCTUnwrap(Bundle.module.url(forResource: name, withExtension: "wav", subdirectory: "samples"))
    return [UInt8](try Data(contentsOf: url))
  }

  func testBundledRecordingsAreReadable() throws {
    for name in ["kick_01", "snare_01"] {
      let pcm = try WavReader.read(try sample(name))
      XCTAssertEqual(pcm.sampleRate, 44100, name)
      XCTAssertEqual(pcm.channels.count, 2, name)
      XCTAssertGreaterThan(pcm.frames, 0, name)
    }
  }

  func testWavReaderDecodes16BitStereo() throws {
    // RIFF header, fmt chunk (PCM, 2 channels, 44100 Hz, 16 bit), data chunk with three frames.
    var bytes: [UInt8] = Array("RIFF".utf8) + [36 + 12, 0, 0, 0] + Array("WAVE".utf8)
    bytes += Array("fmt ".utf8) + [16, 0, 0, 0, 1, 0, 2, 0, 0x44, 0xac, 0, 0, 0x10, 0xb1, 2, 0, 4, 0, 16, 0]
    bytes += Array("data".utf8) + [12, 0, 0, 0]
    // left 0, right 0.5 / left -1, right 32767 / left 1, right -1   (in 1/32768 steps)
    bytes += [0x00, 0x00, 0x00, 0x40, 0x00, 0x80, 0xff, 0x7f, 0x01, 0x00, 0xff, 0xff]
    let pcm = try WavReader.read(bytes)
    XCTAssertEqual(pcm.frames, 3)
    XCTAssertEqual(pcm.channels[0], [0, -1, 1 / 32768])
    XCTAssertEqual(pcm.channels[1], [0.5, 32767 / 32768, -1 / 32768])
  }

  func testResamplerOutputLengths() {
    XCTAssertEqual(Resampler.outputLength(frames: 44100, fromRate: 44100, toRate: 48000), 48000)
    XCTAssertEqual(Resampler.outputLength(frames: 48000, fromRate: 48000, toRate: 44100), 44100)
    XCTAssertEqual(Resampler.outputLength(frames: 1, fromRate: 44100, toRate: 48000), 2)
    XCTAssertEqual(Resampler.outputLength(frames: 0, fromRate: 44100, toRate: 48000), 0)
  }

  func testResamplerKeepsASteadyLevel() {
    let steady = [Float](repeating: 0.5, count: 4410)
    let out = Resampler.resample([steady], fromRate: 44100, toRate: 48000)
    // Away from the two ends the filter sees only the steady level.
    for index in 200..<(out[0].count - 200) {
      XCTAssertEqual(out[0][index], 0.5, accuracy: 0.0005)
    }
  }

  func testEveryPadHasAVoiceInBothKits() throws {
    let bank = DrumVoices.render(sampleRate: 48000) { pad in
      // Only two recordings are bundled with the tests: the rest must fall back to synthesis.
      switch DrumVoices.studioFiles[pad] {
      case "kick_01": return try? self.sample("kick_01")
      case "snare_01": return try? self.sample("snare_01")
      default: return nil
      }
    }
    XCTAssertEqual(bank.voices.count, DrumVoices.kits)
    for kit in 0..<DrumVoices.kits {
      XCTAssertEqual(bank.voices[kit].count, DrumVoices.pads)
      for voice in bank.voices[kit] { XCTAssertGreaterThan(voice.size, 0) }
    }
    XCTAssertEqual(bank.samplePads, 2)
    XCTAssertTrue(bank.sampled[DrumVoices.padIndex("kick")])
    XCTAssertTrue(bank.sampled[DrumVoices.padIndex("snare")])
  }

  func testPadNamesAndKits() {
    XCTAssertEqual(DrumVoices.padNames, ["crash", "tomHi", "ride", "snare", "tomMid", "hat", "kick", "tomLo"])
    XCTAssertEqual(DrumVoices.padNames.map { DrumVoices.padIndex($0) }, Array(0..<8))
    XCTAssertEqual(["tom", "off"].map { DrumVoices.padIndex($0) }, [-1, -1])
    XCTAssertEqual(DrumVoices.padIndex(nil), -1)
    XCTAssertEqual(DrumVoices.kitIndex("electronic"), DrumVoices.electronic)
    XCTAssertEqual(DrumVoices.kitIndex("studio"), DrumVoices.studio)
  }

  func testMixerSoundsAHitAndFallsSilent() {
    let bank = DrumVoices.render(sampleRate: 48000) { _ in nil }
    let mixer = VoiceMixer(bank: bank)
    let frames = 256
    let left = UnsafeMutablePointer<Float>.allocate(capacity: frames)
    let right = UnsafeMutablePointer<Float>.allocate(capacity: frames)
    defer { left.deallocate(); right.deallocate() }

    mixer.mix(left: left, right: right, frames: frames)
    XCTAssertEqual((0..<frames).map { left[$0] }.max(), 0)

    mixer.start(pad: DrumVoices.padIndex("kick"), velocity: 0.8)
    XCTAssertEqual(mixer.activeVoices, 1)
    mixer.mix(left: left, right: right, frames: frames)
    XCTAssertGreaterThan((0..<frames).map { abs(left[$0]) }.max() ?? 0, 0.01)
    // The soft ceiling keeps every sample inside -1..1.
    XCTAssertTrue((0..<frames).allSatisfy { abs(left[$0]) <= 1 && abs(right[$0]) <= 1 })

    // Long enough for the kick to end.
    for _ in 0..<400 { mixer.mix(left: left, right: right, frames: frames) }
    XCTAssertEqual(mixer.activeVoices, 0)
  }
}
