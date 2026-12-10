package expo.modules.beatlabdrum.audio

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * One prepared drum sound at the output sample rate. `left` and `right` have the same length; a
 * sound without stereo content uses one array for both.
 */
class Voice(val left: FloatArray, val right: FloatArray) {
  val size: Int get() = left.size
}

/** `voices[kit][pad]`, and for each pad whether the studio kit plays its recording (true) or a synthesised stand-in. */
class VoiceBank(val voices: Array<Array<Voice>>, val sampled: BooleanArray) {
  val samplePads: Int get() = sampled.count { it }
}

/**
 * The eight pads and two kits of the fabric drum workbench, prepared once so that a hit only has to
 * be mixed. The studio kit plays the workbench's recordings ("Pearl Master Studio Pack 1" by enoe,
 * CC BY 3.0, see SAMPLES-ATTRIBUTION.txt); the electronic kit is its 808-style synthesis.
 */
object DrumVoices {
  /** Pad n is the sound of zone n on the mat: top row, the two large middle zones, bottom row. */
  const val CRASH = 0
  const val TOM_HI = 1
  const val RIDE = 2
  const val SNARE = 3
  const val TOM_MID = 4
  const val HAT = 5
  const val KICK = 6
  const val TOM_LO = 7
  const val PADS = 8

  const val STUDIO = 0
  const val ELECTRONIC = 1
  const val KITS = 2

  val PAD_NAMES = listOf("crash", "tomHi", "ride", "snare", "tomMid", "hat", "kick", "tomLo")

  /** Sound of each pad, by its id in DrumSounds; KIT_DEFAULTS of the workbench's mapping.ts. */
  val STUDIO_SOUNDS = listOf("crash", "tom-hi", "ride", "snare", "tom-mid", "hihat-closed", "kick", "tom-lo")
  val ELECTRONIC_SOUNDS = listOf("808-crash", "808-tom", "808-ride", "808-snare", "808-tom", "808-hihat", "808-kick", "808-clap")

  /** Recording of each studio pad: the file name in res/raw, without ".wav". */
  val STUDIO_FILES = listOf("crash_01", "tom_01", "ride_01", "snare_01", "tom_02", "hihat_closed", "kick_01", "tom_03")

  /** Headroom shared with the page, which scales its drum sounds by the same factor. */
  const val LEVEL = 0.8f

  fun padIndex(name: String?): Int = PAD_NAMES.indexOf(name)

  fun kitIndex(name: String?): Int = if (name == "electronic") ELECTRONIC else STUDIO

  /**
   * Prepares every voice for `sampleRate`. `recording` returns the bytes of a studio pad's WAV file,
   * or null when it cannot be had; a pad whose recording is missing or unreadable plays the
   * workbench's synthesised version of the same drum, so no pad is ever silent.
   */
  fun render(sampleRate: Int, recording: (pad: Int) -> ByteArray?): VoiceBank {
    val synthesised = HashMap<String, Voice>()
    fun synth(id: String) = synthesised.getOrPut(id) { synthesise(DrumSounds.sound(id), sampleRate) }

    val sampled = BooleanArray(PADS)
    val studio = Array(PADS) { pad ->
      val sound = DrumSounds.sound(STUDIO_SOUNDS[pad])
      val voice = try {
        recording(pad)?.let { fromRecording(WavReader.read(it), sampleRate, sound.masterGain.toFloat() * LEVEL) }
      } catch (_: Exception) {
        null
      }
      sampled[pad] = voice != null
      voice ?: synth(sound.id)
    }
    val electronic = Array(PADS) { pad -> synth(ELECTRONIC_SOUNDS[pad]) }
    return VoiceBank(arrayOf(studio, electronic), sampled)
  }

  /** One hit of a synthesised sound, at its master gain. */
  fun synthesise(sound: DrumSounds.Sound, sampleRate: Int): Voice {
    val samples = DrumSounds.render(sound, sampleRate)
    val gain = sound.masterGain.toFloat() * LEVEL
    for (index in samples.indices) samples[index] *= gain
    return Voice(samples, samples)
  }

  /**
   * A recording as the workbench plays it (audio.ts sampleVoice() and playBuffer()): brought to the
   * output rate, started at most 1 ms before its first audible sample, with a 0.5 ms fade-in and a
   * 3 ms fade-out so that neither end clicks.
   */
  fun fromRecording(pcm: Pcm, sampleRate: Int, gain: Float): Voice {
    val channels = Resampler.resample(pcm.channels, pcm.sampleRate, sampleRate)
    val frames = channels[0].size
    // Only the first 100 ms are searched, so a quiet attack or intended silence is left alone.
    val limit = min(frames, sampleRate / 10)
    var onset = 0
    while (onset < limit && channels.all { abs(it[onset]) < SILENCE_FLOOR }) onset++
    val offset = if (onset < limit) max(0, onset - sampleRate / 1000) else 0
    val length = frames - offset
    require(length > 0) { "empty recording" }

    val duration = length.toDouble() / sampleRate
    val fadeIn = min(0.0005, duration / 4)
    val fadeOut = max(duration / 2, duration - 0.003)
    val shaped = Array(channels.size) { FloatArray(length) }
    for (index in 0 until length) {
      val time = index.toDouble() / sampleRate
      val envelope = when {
        time < fadeIn -> time / fadeIn
        time <= fadeOut -> 1.0
        else -> (duration - time) / (duration - fadeOut)
      }
      val level = (envelope * gain).toFloat()
      for (channel in channels.indices) shaped[channel][index] = channels[channel][offset + index] * level
    }
    return Voice(shaped[0], shaped[if (shaped.size > 1) 1 else 0])
  }

  /** Below this a sample counts as silence when looking for the start of a recording. */
  private const val SILENCE_FLOOR = 0.0001f
}
