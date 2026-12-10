package expo.modules.beatlabdrum.audio

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.sin

/**
 * Changes the sample rate of a recording once, before it is played: a windowed-sinc filter read at
 * exact fractional positions. When the output rate is lower, the filter is widened so that nothing
 * above the new upper limit is left to fold back. No delay is added: output sample n sits at the
 * same time as input position n * fromRate / toRate.
 */
object Resampler {
  /** Width of the filter on each side, in zero crossings. */
  private const val ZERO_CROSSINGS = 24
  /** Above this many distinct fractional positions the weights are computed as they are needed. */
  private const val MAX_PHASES = 4096

  fun outputLength(frames: Int, fromRate: Int, toRate: Int): Int {
    val divisor = gcd(fromRate, toRate)
    val up = toRate / divisor
    val down = fromRate / divisor
    return ((frames.toLong() * up + down - 1) / down).toInt()
  }

  /** All channels must have the same length. Returns copies when the two rates are equal. */
  fun resample(channels: Array<FloatArray>, fromRate: Int, toRate: Int): Array<FloatArray> {
    require(fromRate > 0 && toRate > 0) { "sample rates must be positive" }
    if (fromRate == toRate || channels.isEmpty() || channels[0].isEmpty()) return Array(channels.size) { channels[it].copyOf() }
    val divisor = gcd(fromRate, toRate)
    val up = toRate / divisor
    val down = fromRate / divisor
    val cutoff = minOf(1.0, toRate.toDouble() / fromRate)
    val half = ceil(ZERO_CROSSINGS / cutoff).toInt()
    val frames = channels[0].size
    val length = outputLength(frames, fromRate, toRate)
    val output = Array(channels.size) { FloatArray(length) }
    // Output sample n lies `phase / up` of an input sample after input sample `whole`; only `up`
    // different fractions occur, so their weights are prepared once.
    val table = if (up <= MAX_PHASES) Array(up) { weights(it.toDouble() / up, half, cutoff) } else null
    for (index in 0 until length) {
      val position = index.toLong() * down
      val whole = (position / up).toInt()
      val phase = (position % up).toInt()
      val taps = table?.get(phase) ?: weights(phase.toDouble() / up, half, cutoff)
      // taps[k] belongs to input sample first + k; samples outside the recording count as silence.
      val first = whole - half + 1
      val from = maxOf(0, -first)
      val to = minOf(taps.size, frames - first)
      for (channel in channels.indices) {
        val input = channels[channel]
        var sum = 0f
        for (k in from until to) sum += input[first + k] * taps[k]
        output[channel][index] = sum
      }
    }
    return output
  }

  /** Weights of the 2 * half input samples around a point `fraction` of a sample past the middle-left one. */
  private fun weights(fraction: Double, half: Int, cutoff: Double): FloatArray {
    val values = DoubleArray(half * 2)
    var total = 0.0
    for (k in values.indices) {
      // Distance from this input sample to the output point, in input samples: -half .. half.
      val x = fraction + half - 1 - k
      val angle = PI * cutoff * x
      val sinc = if (Math.abs(angle) < 1e-9) 1.0 else sin(angle) / angle
      val window = 0.42 + 0.5 * cos(PI * x / half) + 0.08 * cos(2 * PI * x / half)
      values[k] = cutoff * sinc * window
      total += values[k]
    }
    // A steady level must come out at the same level.
    return FloatArray(values.size) { (values[it] / total).toFloat() }
  }

  private fun gcd(a: Int, b: Int): Int = if (b == 0) a else gcd(b, a % b)
}
