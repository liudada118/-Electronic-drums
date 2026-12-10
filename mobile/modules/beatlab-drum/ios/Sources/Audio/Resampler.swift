import Foundation

/// Changes the sample rate of a recording once, before it is played: a windowed-sinc filter read
/// at exact fractional positions. A port of `Resampler.kt`. When the output rate is lower, the
/// filter is widened so that nothing above the new upper limit folds back. No delay is added:
/// output sample n sits at the same time as input position n * fromRate / toRate.
enum Resampler {
  /// Width of the filter on each side, in zero crossings.
  private static let zeroCrossings = 24
  /// Above this many distinct fractional positions the weights are computed as they are needed.
  private static let maxPhases = 4096

  static func outputLength(frames: Int, fromRate: Int, toRate: Int) -> Int {
    let divisor = gcd(fromRate, toRate)
    let up = toRate / divisor
    let down = fromRate / divisor
    return (frames * up + down - 1) / down
  }

  /// All channels must have the same length. Returns copies when the two rates are equal.
  static func resample(_ channels: [[Float]], fromRate: Int, toRate: Int) -> [[Float]] {
    precondition(fromRate > 0 && toRate > 0, "sample rates must be positive")
    if fromRate == toRate || channels.isEmpty || channels[0].isEmpty { return channels }
    let divisor = gcd(fromRate, toRate)
    let up = toRate / divisor
    let down = fromRate / divisor
    let cutoff = min(1.0, Double(toRate) / Double(fromRate))
    let half = Int((Double(zeroCrossings) / cutoff).rounded(.up))
    let frames = channels[0].count
    let length = outputLength(frames: frames, fromRate: fromRate, toRate: toRate)
    var output = [[Float]](repeating: [Float](repeating: 0, count: length), count: channels.count)
    // Output sample n lies `phase / up` of an input sample after input sample `whole`; only `up`
    // different fractions occur, so their weights are prepared once.
    let table: [[Float]]? = up <= maxPhases ? (0..<up).map { weights(Double($0) / Double(up), half, cutoff) } : nil
    for index in 0..<length {
      let position = index * down
      let whole = position / up
      let phase = position % up
      let taps = table?[phase] ?? weights(Double(phase) / Double(up), half, cutoff)
      // taps[k] belongs to input sample first + k; samples outside the recording count as silence.
      let first = whole - half + 1
      let from = max(0, -first)
      let to = min(taps.count, frames - first)
      if from >= to { continue }
      for channel in 0..<channels.count {
        let input = channels[channel]
        var sum: Float = 0
        for k in from..<to { sum += input[first + k] * taps[k] }
        output[channel][index] = sum
      }
    }
    return output
  }

  /// Weights of the 2 * half input samples around a point `fraction` of a sample past the middle-left one.
  private static func weights(_ fraction: Double, _ half: Int, _ cutoff: Double) -> [Float] {
    var values = [Double](repeating: 0, count: half * 2)
    var total = 0.0
    for k in 0..<values.count {
      // Distance from this input sample to the output point, in input samples: -half .. half.
      let x = fraction + Double(half - 1 - k)
      let angle = Double.pi * cutoff * x
      let sinc = abs(angle) < 1e-9 ? 1.0 : sin(angle) / angle
      let window = 0.42 + 0.5 * cos(Double.pi * x / Double(half)) + 0.08 * cos(2 * Double.pi * x / Double(half))
      values[k] = cutoff * sinc * window
      total += values[k]
    }
    // A steady level must come out at the same level.
    return values.map { Float($0 / total) }
  }

  private static func gcd(_ a: Int, _ b: Int) -> Int { b == 0 ? a : gcd(b, a % b) }
}
