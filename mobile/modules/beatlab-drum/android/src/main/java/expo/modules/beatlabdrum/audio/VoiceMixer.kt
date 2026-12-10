package expo.modules.beatlabdrum.audio

import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.tanh

/**
 * Sums the voices that are sounding, in stereo. Not thread-safe: start() and mix() belong to the
 * audio thread; kit and volume may be set from any thread.
 */
class VoiceMixer(private val bank: Array<Array<Voice>>, voices: Int = 24) {
  @Volatile var kit = DrumVoices.STUDIO
  @Volatile var volume = 0.68f

  private val data = arrayOfNulls<Voice>(voices)
  private val position = IntArray(voices)
  private val gain = FloatArray(voices)

  val activeVoices: Int get() = data.count { it != null }

  /** Same strength curve as BeatAudio.hit(): 0.12 + level^1.25 * 0.88. */
  fun start(pad: Int, velocity: Float) {
    if (pad !in 0 until DrumVoices.PADS) return
    val level = velocity.coerceIn(0f, 1f)
    if (level <= 0f) return
    var slot = -1
    var oldest = -1
    for (index in data.indices) {
      if (data[index] == null) { slot = index; break }
      if (oldest < 0 || position[index] > position[oldest]) oldest = index
    }
    if (slot < 0) slot = oldest
    data[slot] = bank[kit.coerceIn(0, DrumVoices.KITS - 1)][pad]
    position[slot] = 0
    gain[slot] = 0.12f + level.pow(1.25f) * 0.88f
  }

  fun stopAll() {
    for (index in data.indices) data[index] = null
  }

  /** Writes `frames` stereo frames to `out` as left, right, left, right, ..., each in -1..1. */
  fun mix(out: FloatArray, frames: Int) {
    java.util.Arrays.fill(out, 0, frames * 2, 0f)
    for (index in data.indices) {
      val voice = data[index] ?: continue
      val left = voice.left
      val right = voice.right
      val from = position[index]
      val count = minOf(frames, voice.size - from)
      val level = gain[index]
      for (offset in 0 until count) {
        out[offset * 2] += left[from + offset] * level
        out[offset * 2 + 1] += right[from + offset] * level
      }
      position[index] = from + count
      if (position[index] >= voice.size) data[index] = null
    }
    val master = volume * MAKE_UP
    for (offset in 0 until frames * 2) out[offset] = shape(out[offset] * master)
  }

  companion object {
    /**
     * The prototype sends its drum bus through a compressor that lifts quiet hits by about 4.8 dB
     * and holds the loudest ones near 0.7. A fixed gain and a soft ceiling come close to that level.
     */
    const val MAKE_UP = 1.7f
    private const val KNEE = 0.6f
    private const val ROOM = 0.38f

    fun shape(value: Float): Float {
      val size = abs(value)
      if (size <= KNEE) return value
      val limited = KNEE + ROOM * tanh((size - KNEE) / ROOM)
      return if (value < 0) -limited else limited
    }
  }
}
