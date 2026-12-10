package expo.modules.beatlabdrum.audio

import java.util.Random
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * The synthesised drum sounds of the fabric drum workbench (client/src/drum/sounds.ts) and an
 * offline version of how its audio.ts plays them: every layer is an oscillator or filtered white
 * noise with its own envelope, and the layers are added up.
 *
 * The table below is the workbench's, value for value. The rendering follows the Web Audio graph
 * it builds; it is the same recipe, not a sample-identical copy of a browser's output. One hit is
 * rendered once, so the noise in a sound is the same on every hit, where the browser picks a new
 * stretch of noise each time.
 */
object DrumSounds {
  enum class Wave { SINE, TRIANGLE, SQUARE }
  enum class Filter { LOWPASS, HIGHPASS, BANDPASS }

  /** `freqEnd` / `freqDecay`: the pitch glides there, exponentially, in that many seconds. `detune` is in cents. */
  class Osc(
    val wave: Wave,
    val freq: Double,
    val freqEnd: Double?,
    val freqDecay: Double?,
    val gain: Double,
    val attack: Double,
    val decay: Double,
    val detune: Double
  )

  /** White noise through one filter. `q` is in decibels for low-pass and high-pass, as in Web Audio. */
  class Noise(
    val gain: Double,
    val attack: Double,
    val decay: Double,
    val filter: Filter,
    val frequency: Double,
    val q: Double
  )

  class Sound(val id: String, val masterGain: Double, val osc: List<Osc>, val noise: List<Noise>) {
    /** Seconds until the last layer has stopped. */
    val seconds: Double
      get() = max(osc.maxOfOrNull { it.attack + it.decay } ?: 0.0, noise.maxOfOrNull { it.attack + it.decay } ?: 0.0) + STOP
  }

  val ALL: List<Sound> = listOf(
    Sound(
      "kick", 1.0,
      listOf(
        Osc(Wave.SINE, 150.0, 30.0, 0.12, 1.0, 0.001, 0.35, 0.0),
        Osc(Wave.SINE, 60.0, null, null, 0.4, 0.001, 0.25, 0.0),
      ),
      listOf(
        Noise(0.1, 0.001, 0.02, Filter.HIGHPASS, 2000.0, 1.0),
      )
    ),
    Sound(
      "snare", 0.9,
      listOf(
        Osc(Wave.SINE, 200.0, 120.0, 0.04, 0.5, 0.001, 0.12, 0.0),
        Osc(Wave.TRIANGLE, 400.0, null, null, 0.15, 0.001, 0.06, 0.0),
      ),
      listOf(
        Noise(0.55, 0.001, 0.15, Filter.HIGHPASS, 2000.0, 1.0),
        Noise(0.2, 0.001, 0.08, Filter.BANDPASS, 5000.0, 2.0),
      )
    ),
    Sound(
      "hihat-closed", 0.7,
      listOf(
        Osc(Wave.SQUARE, 6000.0, null, null, 0.08, 0.001, 0.03, 50.0),
      ),
      listOf(
        Noise(0.4, 0.001, 0.06, Filter.HIGHPASS, 7000.0, 2.0),
        Noise(0.15, 0.001, 0.03, Filter.BANDPASS, 10000.0, 3.0),
      )
    ),
    Sound(
      "tom-hi", 0.85,
      listOf(
        Osc(Wave.SINE, 300.0, 180.0, 0.08, 0.8, 0.002, 0.25, 0.0),
        Osc(Wave.SINE, 600.0, 300.0, 0.05, 0.15, 0.002, 0.1, 0.0),
      ),
      listOf(
        Noise(0.08, 0.001, 0.04, Filter.BANDPASS, 3000.0, 1.0),
      )
    ),
    Sound(
      "tom-mid", 0.875,
      listOf(
        Osc(Wave.SINE, 225.0, 130.0, 0.1, 0.85, 0.002, 0.3, 0.0),
        Osc(Wave.SINE, 450.0, 220.0, 0.065, 0.175, 0.002, 0.125, 0.0),
      ),
      listOf(
        Noise(0.07, 0.001, 0.045, Filter.BANDPASS, 2250.0, 1.0),
      )
    ),
    Sound(
      "tom-lo", 0.9,
      listOf(
        Osc(Wave.SINE, 150.0, 80.0, 0.12, 0.9, 0.002, 0.35, 0.0),
        Osc(Wave.SINE, 300.0, 140.0, 0.08, 0.2, 0.002, 0.15, 0.0),
      ),
      listOf(
        Noise(0.06, 0.001, 0.05, Filter.BANDPASS, 1500.0, 1.0),
      )
    ),
    Sound(
      "crash", 0.75,
      listOf(
        Osc(Wave.SQUARE, 4000.0, null, null, 0.06, 0.001, 0.15, 30.0),
        Osc(Wave.SQUARE, 5500.0, null, null, 0.04, 0.001, 0.1, -20.0),
      ),
      listOf(
        Noise(0.4, 0.001, 0.6, Filter.HIGHPASS, 4000.0, 0.8),
        Noise(0.15, 0.001, 0.3, Filter.BANDPASS, 8000.0, 1.5),
      )
    ),
    Sound(
      "ride", 0.65,
      listOf(
        Osc(Wave.SINE, 5000.0, null, null, 0.1, 0.001, 0.08, 0.0),
        Osc(Wave.SQUARE, 7000.0, null, null, 0.03, 0.001, 0.05, 15.0),
      ),
      listOf(
        Noise(0.2, 0.001, 0.4, Filter.HIGHPASS, 6000.0, 1.0),
      )
    ),
    Sound(
      "808-kick", 1.0,
      listOf(
        Osc(Wave.SINE, 200.0, 30.0, 0.2, 1.0, 0.001, 0.6, 0.0),
        Osc(Wave.SINE, 55.0, null, null, 0.5, 0.005, 0.4, 0.0),
      ),
      listOf(
        Noise(0.08, 0.001, 0.015, Filter.HIGHPASS, 3000.0, 1.0),
      )
    ),
    Sound(
      "808-snare", 0.85,
      listOf(
        Osc(Wave.SINE, 180.0, 100.0, 0.05, 0.5, 0.001, 0.15, 0.0),
      ),
      listOf(
        Noise(0.6, 0.001, 0.2, Filter.HIGHPASS, 1500.0, 1.0),
      )
    ),
    Sound(
      "808-hihat", 0.7,
      listOf(
        Osc(Wave.SQUARE, 6000.0, null, null, 0.1, 0.001, 0.03, 60.0),
        Osc(Wave.SQUARE, 8000.0, null, null, 0.06, 0.001, 0.02, -30.0),
      ),
      listOf(
        Noise(0.35, 0.001, 0.05, Filter.HIGHPASS, 8000.0, 2.5),
      )
    ),
    Sound(
      "808-clap", 0.8,
      emptyList(),
      listOf(
        Noise(0.4, 0.001, 0.008, Filter.BANDPASS, 2000.0, 4.0),
        Noise(0.35, 0.006, 0.008, Filter.BANDPASS, 2000.0, 4.0),
        Noise(0.3, 0.012, 0.008, Filter.BANDPASS, 2000.0, 4.0),
        Noise(0.5, 0.02, 0.15, Filter.BANDPASS, 2500.0, 2.0),
      )
    ),
    Sound(
      "808-tom", 0.85,
      listOf(
        Osc(Wave.SINE, 225.0, 100.0, 0.1, 0.85, 0.002, 0.4, 0.0),
        Osc(Wave.SINE, 450.0, 200.0, 0.065, 0.175, 0.002, 0.125, 0.0),
      ),
      listOf(
        Noise(0.07, 0.001, 0.045, Filter.BANDPASS, 2250.0, 1.0),
      )
    ),
    Sound(
      "808-crash", 0.75,
      listOf(
        Osc(Wave.SQUARE, 4000.0, null, null, 0.06, 0.001, 0.15, 30.0),
        Osc(Wave.SQUARE, 5500.0, null, null, 0.04, 0.001, 0.1, -20.0),
        Osc(Wave.SQUARE, 8000.0, null, null, 0.06, 0.001, 0.12, -30.0),
      ),
      listOf(
        Noise(0.4, 0.001, 0.6, Filter.HIGHPASS, 4000.0, 0.8),
        Noise(0.15, 0.001, 0.3, Filter.BANDPASS, 8000.0, 1.5),
      )
    ),
    Sound(
      "808-ride", 0.65,
      listOf(
        Osc(Wave.SQUARE, 5000.0, null, null, 0.1, 0.001, 0.08, 0.0),
        Osc(Wave.SQUARE, 7000.0, null, null, 0.03, 0.001, 0.05, 15.0),
      ),
      listOf(
        Noise(0.2, 0.001, 0.4, Filter.HIGHPASS, 6000.0, 1.0),
      )
    )
  )

  private val BY_ID = ALL.associateBy { it.id }

  fun sound(id: String): Sound = BY_ID.getValue(id)

  /** Mono samples of one hit at full strength, before the sound's master gain. */
  fun render(sound: Sound, rate: Int): FloatArray {
    val out = FloatArray(ceil(sound.seconds * rate).toInt())
    for (layer in sound.osc) addOscillator(out, layer, rate)
    sound.noise.forEachIndexed { index, layer ->
      // Each layer gets its own stretch of noise, so that layers of one sound do not line up.
      addNoise(out, layer, rate, Random(NOISE_SEED + sound.id.hashCode() * 31L + index))
    }
    return out
  }

  /**
   * Gain curve of audio.ts envelope(): a straight rise to `peak` in `attack` seconds, an
   * exponential fall to 0.00001 over `decay` seconds, then 5 ms down to nothing.
   */
  fun envelope(time: Double, peak: Double, attack: Double, decay: Double): Double {
    val fall = time - attack
    return when {
      time < 0 -> 0.0
      fall < 0 -> peak * time / attack
      fall < decay -> peak * (FLOOR / peak).pow(fall / decay)
      fall < decay + RELEASE -> FLOOR * (1 - (fall - decay) / RELEASE)
      else -> 0.0
    }
  }

  private fun layerSamples(out: FloatArray, attack: Double, decay: Double, rate: Int) =
    min(out.size, ((attack + decay + STOP) * rate).toInt())

  private fun addOscillator(out: FloatArray, layer: Osc, rate: Int) {
    val detune = 2.0.pow(layer.detune / 1200)
    val glide = if (layer.freqEnd != null && layer.freqDecay != null && layer.freqDecay > 0) layer.freqDecay else 0.0
    val target = max(1.0, layer.freqEnd ?: layer.freq)
    val nyquist = rate / 2.0
    var phase = 0.0
    for (index in 0 until layerSamples(out, layer.attack, layer.decay, rate)) {
      val time = index.toDouble() / rate
      val frequency = detune * when {
        glide == 0.0 -> layer.freq
        time < glide -> layer.freq * (target / layer.freq).pow(time / glide)
        else -> target
      }
      out[index] += (wave(layer.wave, phase, frequency, nyquist) * envelope(time, layer.gain, layer.attack, layer.decay)).toFloat()
      phase += frequency / rate
      if (phase >= 1) phase -= floor(phase)
    }
  }

  /**
   * One sample of a waveform at `phase` (in turns). Square and triangle are built from their
   * harmonics below half the sample rate, so that high notes do not fold back into the audible range.
   */
  private fun wave(type: Wave, phase: Double, frequency: Double, nyquist: Double): Double {
    if (frequency <= 0 || frequency >= nyquist) return 0.0
    val angle = 2 * PI * phase
    if (type == Wave.SINE) return sin(angle)
    var sum = 0.0
    var harmonic = 1
    var sign = 1.0
    while (harmonic * frequency < nyquist && harmonic < MAX_HARMONIC) {
      sum += if (type == Wave.SQUARE) sin(harmonic * angle) / harmonic else sign * sin(harmonic * angle) / (harmonic * harmonic)
      harmonic += 2
      sign = -sign
    }
    return if (type == Wave.SQUARE) SQUARE_SCALE * sum else 8 / (PI * PI) * sum
  }

  private fun addNoise(out: FloatArray, layer: Noise, rate: Int, random: Random) {
    // Web Audio biquad coefficients; the browser code keeps the frequency just below half the rate.
    val omega = 2 * PI * min(layer.frequency, rate * 0.49) / rate
    val cosine = cos(omega)
    val alpha = if (layer.filter == Filter.BANDPASS) sin(omega) / (2 * layer.q) else sin(omega) / (2 * 10.0.pow(layer.q / 20))
    val b0: Double
    val b1: Double
    val b2: Double
    when (layer.filter) {
      Filter.LOWPASS -> { b0 = (1 - cosine) / 2; b1 = 1 - cosine; b2 = (1 - cosine) / 2 }
      Filter.HIGHPASS -> { b0 = (1 + cosine) / 2; b1 = -(1 + cosine); b2 = (1 + cosine) / 2 }
      Filter.BANDPASS -> { b0 = alpha; b1 = 0.0; b2 = -alpha }
    }
    val a0 = 1 + alpha
    val a1 = -2 * cosine
    val a2 = 1 - alpha
    var x1 = 0.0
    var x2 = 0.0
    var y1 = 0.0
    var y2 = 0.0
    for (index in 0 until layerSamples(out, layer.attack, layer.decay, rate)) {
      val x0 = random.nextDouble() * 2 - 1
      val y0 = (b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
      x2 = x1
      x1 = x0
      y2 = y1
      y1 = y0
      out[index] += (y0 * envelope(index.toDouble() / rate, layer.gain, layer.attack, layer.decay)).toFloat()
    }
  }

  private const val FLOOR = 0.00001
  private const val RELEASE = 0.005
  /** The browser stops each source 6 ms after its fall has ended. */
  private const val STOP = 0.006
  private const val MAX_HARMONIC = 129
  /**
   * 4 / pi, divided by 1.179: Chromium scales its square wave so that the waveform with all its
   * harmonics, overshoot at the edges included, peaks at 1, and uses that scale at every pitch.
   */
  private const val SQUARE_SCALE = 4 / PI / 1.179
  private const val NOISE_SEED = 20261116L
}
