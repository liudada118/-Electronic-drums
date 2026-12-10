import Foundation

/// The synthesised drum sounds of the fabric drum workbench (client/src/drum/sounds.ts) and an
/// offline version of how its audio.ts plays them. A port of `DrumSounds.kt`, value for value: the
/// two apps' electronic kit and the studio kit's stand-ins sound the same.
///
/// One hit is rendered once, so the noise in a sound is the same on every hit, where the browser
/// picks a new stretch of noise each time.
enum DrumSounds {
  enum Wave { case sine, triangle, square }
  enum Filter { case lowpass, highpass, bandpass }

  /// `freqEnd` / `freqDecay`: the pitch glides there, exponentially, in that many seconds. `detune` is in cents.
  struct Osc {
    let wave: Wave
    let freq: Double
    let freqEnd: Double?
    let freqDecay: Double?
    let gain: Double
    let attack: Double
    let decay: Double
    let detune: Double
  }

  /// White noise through one filter. `q` is in decibels for low-pass and high-pass, as in Web Audio.
  struct Noise {
    let gain: Double
    let attack: Double
    let decay: Double
    let filter: Filter
    let frequency: Double
    let q: Double
  }

  struct Sound {
    let id: String
    let masterGain: Double
    let osc: [Osc]
    let noise: [Noise]

    /// Seconds until the last layer has stopped.
    var seconds: Double {
      max(osc.map { $0.attack + $0.decay }.max() ?? 0, noise.map { $0.attack + $0.decay }.max() ?? 0) + DrumSounds.stop
    }
  }

  private static func o(_ wave: Wave, _ freq: Double, _ freqEnd: Double?, _ freqDecay: Double?, _ gain: Double, _ attack: Double, _ decay: Double, _ detune: Double) -> Osc {
    Osc(wave: wave, freq: freq, freqEnd: freqEnd, freqDecay: freqDecay, gain: gain, attack: attack, decay: decay, detune: detune)
  }

  private static func n(_ gain: Double, _ attack: Double, _ decay: Double, _ filter: Filter, _ frequency: Double, _ q: Double) -> Noise {
    Noise(gain: gain, attack: attack, decay: decay, filter: filter, frequency: frequency, q: q)
  }

  static let all: [Sound] = [
    Sound(id: "kick", masterGain: 1.0,
          osc: [o(.sine, 150, 30, 0.12, 1.0, 0.001, 0.35, 0), o(.sine, 60, nil, nil, 0.4, 0.001, 0.25, 0)],
          noise: [n(0.1, 0.001, 0.02, .highpass, 2000, 1.0)]),
    Sound(id: "snare", masterGain: 0.9,
          osc: [o(.sine, 200, 120, 0.04, 0.5, 0.001, 0.12, 0), o(.triangle, 400, nil, nil, 0.15, 0.001, 0.06, 0)],
          noise: [n(0.55, 0.001, 0.15, .highpass, 2000, 1.0), n(0.2, 0.001, 0.08, .bandpass, 5000, 2.0)]),
    Sound(id: "hihat-closed", masterGain: 0.7,
          osc: [o(.square, 6000, nil, nil, 0.08, 0.001, 0.03, 50)],
          noise: [n(0.4, 0.001, 0.06, .highpass, 7000, 2.0), n(0.15, 0.001, 0.03, .bandpass, 10000, 3.0)]),
    Sound(id: "tom-hi", masterGain: 0.85,
          osc: [o(.sine, 300, 180, 0.08, 0.8, 0.002, 0.25, 0), o(.sine, 600, 300, 0.05, 0.15, 0.002, 0.1, 0)],
          noise: [n(0.08, 0.001, 0.04, .bandpass, 3000, 1.0)]),
    Sound(id: "tom-mid", masterGain: 0.875,
          osc: [o(.sine, 225, 130, 0.1, 0.85, 0.002, 0.3, 0), o(.sine, 450, 220, 0.065, 0.175, 0.002, 0.125, 0)],
          noise: [n(0.07, 0.001, 0.045, .bandpass, 2250, 1.0)]),
    Sound(id: "tom-lo", masterGain: 0.9,
          osc: [o(.sine, 150, 80, 0.12, 0.9, 0.002, 0.35, 0), o(.sine, 300, 140, 0.08, 0.2, 0.002, 0.15, 0)],
          noise: [n(0.06, 0.001, 0.05, .bandpass, 1500, 1.0)]),
    Sound(id: "crash", masterGain: 0.75,
          osc: [o(.square, 4000, nil, nil, 0.06, 0.001, 0.15, 30), o(.square, 5500, nil, nil, 0.04, 0.001, 0.1, -20)],
          noise: [n(0.4, 0.001, 0.6, .highpass, 4000, 0.8), n(0.15, 0.001, 0.3, .bandpass, 8000, 1.5)]),
    Sound(id: "ride", masterGain: 0.65,
          osc: [o(.sine, 5000, nil, nil, 0.1, 0.001, 0.08, 0), o(.square, 7000, nil, nil, 0.03, 0.001, 0.05, 15)],
          noise: [n(0.2, 0.001, 0.4, .highpass, 6000, 1.0)]),
    Sound(id: "808-kick", masterGain: 1.0,
          osc: [o(.sine, 200, 30, 0.2, 1.0, 0.001, 0.6, 0), o(.sine, 55, nil, nil, 0.5, 0.005, 0.4, 0)],
          noise: [n(0.08, 0.001, 0.015, .highpass, 3000, 1.0)]),
    Sound(id: "808-snare", masterGain: 0.85,
          osc: [o(.sine, 180, 100, 0.05, 0.5, 0.001, 0.15, 0)],
          noise: [n(0.6, 0.001, 0.2, .highpass, 1500, 1.0)]),
    Sound(id: "808-hihat", masterGain: 0.7,
          osc: [o(.square, 6000, nil, nil, 0.1, 0.001, 0.03, 60), o(.square, 8000, nil, nil, 0.06, 0.001, 0.02, -30)],
          noise: [n(0.35, 0.001, 0.05, .highpass, 8000, 2.5)]),
    Sound(id: "808-clap", masterGain: 0.8,
          osc: [],
          noise: [
            n(0.4, 0.001, 0.008, .bandpass, 2000, 4.0),
            n(0.35, 0.006, 0.008, .bandpass, 2000, 4.0),
            n(0.3, 0.012, 0.008, .bandpass, 2000, 4.0),
            n(0.5, 0.02, 0.15, .bandpass, 2500, 2.0),
          ]),
    Sound(id: "808-tom", masterGain: 0.85,
          osc: [o(.sine, 225, 100, 0.1, 0.85, 0.002, 0.4, 0), o(.sine, 450, 200, 0.065, 0.175, 0.002, 0.125, 0)],
          noise: [n(0.07, 0.001, 0.045, .bandpass, 2250, 1.0)]),
    Sound(id: "808-crash", masterGain: 0.75,
          osc: [
            o(.square, 4000, nil, nil, 0.06, 0.001, 0.15, 30),
            o(.square, 5500, nil, nil, 0.04, 0.001, 0.1, -20),
            o(.square, 8000, nil, nil, 0.06, 0.001, 0.12, -30),
          ],
          noise: [n(0.4, 0.001, 0.6, .highpass, 4000, 0.8), n(0.15, 0.001, 0.3, .bandpass, 8000, 1.5)]),
    Sound(id: "808-ride", masterGain: 0.65,
          osc: [o(.square, 5000, nil, nil, 0.1, 0.001, 0.08, 0), o(.square, 7000, nil, nil, 0.03, 0.001, 0.05, 15)],
          noise: [n(0.2, 0.001, 0.4, .highpass, 6000, 1.0)]),
  ]

  private static let byId: [String: Sound] = Dictionary(uniqueKeysWithValues: all.map { ($0.id, $0) })

  static func sound(_ id: String) -> Sound {
    guard let sound = byId[id] else { preconditionFailure("unknown drum sound \(id)") }
    return sound
  }

  /// Mono samples of one hit at full strength, before the sound's master gain.
  static func render(_ sound: Sound, rate: Int) -> [Float] {
    var out = [Float](repeating: 0, count: Int((sound.seconds * Double(rate)).rounded(.up)))
    for layer in sound.osc { addOscillator(&out, layer, rate) }
    for (index, layer) in sound.noise.enumerated() {
      // Each layer gets its own stretch of noise, so that layers of one sound do not line up.
      var random = SeededRandom(seed: noiseSeed &+ UInt64(stableHash(sound.id)) &* 31 &+ UInt64(index))
      addNoise(&out, layer, rate, &random)
    }
    return out
  }

  /// Gain curve of audio.ts envelope(): a straight rise to `peak` in `attack` seconds, an
  /// exponential fall to 0.00001 over `decay` seconds, then 5 ms down to nothing.
  static func envelope(time: Double, peak: Double, attack: Double, decay: Double) -> Double {
    let fall = time - attack
    if time < 0 { return 0 }
    if fall < 0 { return peak * time / attack }
    if fall < decay { return peak * pow(floorLevel / peak, fall / decay) }
    if fall < decay + release { return floorLevel * (1 - (fall - decay) / release) }
    return 0
  }

  private static func layerSamples(_ out: [Float], _ attack: Double, _ decay: Double, _ rate: Int) -> Int {
    min(out.count, Int((attack + decay + stop) * Double(rate)))
  }

  private static func addOscillator(_ out: inout [Float], _ layer: Osc, _ rate: Int) {
    let detune = pow(2.0, layer.detune / 1200)
    let glide: Double
    if layer.freqEnd != nil, let decay = layer.freqDecay, decay > 0 { glide = decay } else { glide = 0 }
    let target = max(1.0, layer.freqEnd ?? layer.freq)
    let nyquist = Double(rate) / 2
    var phase = 0.0
    for index in 0..<layerSamples(out, layer.attack, layer.decay, rate) {
      let time = Double(index) / Double(rate)
      let base: Double
      if glide == 0 { base = layer.freq } else if time < glide { base = layer.freq * pow(target / layer.freq, time / glide) } else { base = target }
      let frequency = detune * base
      out[index] += Float(wave(layer.wave, phase, frequency, nyquist) * envelope(time: time, peak: layer.gain, attack: layer.attack, decay: layer.decay))
      phase += frequency / Double(rate)
      if phase >= 1 { phase -= phase.rounded(.down) }
    }
  }

  /// One sample of a waveform at `phase` (in turns). Square and triangle are built from their
  /// harmonics below half the sample rate, so that high notes do not fold back.
  private static func wave(_ type: Wave, _ phase: Double, _ frequency: Double, _ nyquist: Double) -> Double {
    if frequency <= 0 || frequency >= nyquist { return 0 }
    let angle = 2 * Double.pi * phase
    if type == .sine { return sin(angle) }
    var sum = 0.0
    var harmonic = 1
    var sign = 1.0
    while Double(harmonic) * frequency < nyquist && harmonic < maxHarmonic {
      let h = Double(harmonic)
      sum += type == .square ? sin(h * angle) / h : sign * sin(h * angle) / (h * h)
      harmonic += 2
      sign = -sign
    }
    return type == .square ? squareScale * sum : 8 / (Double.pi * Double.pi) * sum
  }

  private static func addNoise(_ out: inout [Float], _ layer: Noise, _ rate: Int, _ random: inout SeededRandom) {
    // Web Audio biquad coefficients; the browser code keeps the frequency just below half the rate.
    let omega = 2 * Double.pi * min(layer.frequency, Double(rate) * 0.49) / Double(rate)
    let cosine = cos(omega)
    let alpha = layer.filter == .bandpass ? sin(omega) / (2 * layer.q) : sin(omega) / (2 * pow(10.0, layer.q / 20))
    let b0: Double, b1: Double, b2: Double
    switch layer.filter {
    case .lowpass: b0 = (1 - cosine) / 2; b1 = 1 - cosine; b2 = (1 - cosine) / 2
    case .highpass: b0 = (1 + cosine) / 2; b1 = -(1 + cosine); b2 = (1 + cosine) / 2
    case .bandpass: b0 = alpha; b1 = 0; b2 = -alpha
    }
    let a0 = 1 + alpha
    let a1 = -2 * cosine
    let a2 = 1 - alpha
    var x1 = 0.0, x2 = 0.0, y1 = 0.0, y2 = 0.0
    for index in 0..<layerSamples(out, layer.attack, layer.decay, rate) {
      let x0 = random.nextDouble() * 2 - 1
      let y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
      x2 = x1; x1 = x0
      y2 = y1; y1 = y0
      out[index] += Float(y0 * envelope(time: Double(index) / Double(rate), peak: layer.gain, attack: layer.attack, decay: layer.decay))
    }
  }

  /// A hash of the sound id that does not change between launches (Swift's `hashValue` does).
  private static func stableHash(_ text: String) -> UInt32 {
    var hash: UInt32 = 0
    for unit in text.utf16 { hash = hash &* 31 &+ UInt32(unit) }
    return hash
  }

  private static let floorLevel = 0.00001
  private static let release = 0.005
  /// The browser stops each source 6 ms after its fall has ended.
  static let stop = 0.006
  private static let maxHarmonic = 129
  /// 4 / pi, divided by 1.179: Chromium scales its square wave so that the full waveform peaks at 1.
  private static let squareScale = 4 / Double.pi / 1.179
  private static let noiseSeed: UInt64 = 20_261_116
}

/// A small deterministic generator (SplitMix64), so a sound renders the same way on every launch.
/// The noise is not the Kotlin `java.util.Random` sequence; only its character has to match.
struct SeededRandom {
  private var state: UInt64

  init(seed: UInt64) { state = seed }

  mutating func next() -> UInt64 {
    state &+= 0x9e37_79b9_7f4a_7c15
    var z = state
    z = (z ^ (z >> 30)) &* 0xbf58_476d_1ce4_e5b9
    z = (z ^ (z >> 27)) &* 0x94d0_49bb_1331_11eb
    return z ^ (z >> 31)
  }

  /// Uniform in [0, 1).
  mutating func nextDouble() -> Double { Double(next() >> 11) * (1.0 / 9_007_199_254_740_992.0) }
}
