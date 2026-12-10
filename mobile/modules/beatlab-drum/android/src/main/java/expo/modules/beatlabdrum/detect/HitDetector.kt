package expo.modules.beatlabdrum.detect

import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * Detection settings. `threshold` and `fullScale` are in the unit of a zone's energy: the sum, over
 * the zone's cells, of how far each reading is above `noiseFloor`.
 */
data class DetectorConfig(
  /** Pad played by each of the eight zones (an index into DrumVoices.PAD_NAMES), or OFF. */
  val zonePads: List<Int> = DEFAULT_ZONE_PADS,
  val threshold: Int = thresholdFor(DEFAULT_SENSITIVITY),
  val fullScale: Int = thresholdFor(DEFAULT_SENSITIVITY) * FULL_SCALE_RATIO,
  /** Taken off every reading (0 – 255) before anything else is done with it; what is left below zero counts as zero. */
  val noiseFloor: Int = DEFAULT_NOISE_FLOOR,
  val retriggerNanos: Long = 55_000_000L,
  /** A zone that rises less than this share of the strongest zone is treated as spill-over. */
  val crosstalk: Float = 0.3f
) {
  fun withSensitivity(sensitivity: Double): DetectorConfig {
    val threshold = thresholdFor(sensitivity)
    return copy(threshold = threshold, fullScale = threshold * FULL_SCALE_RATIO)
  }

  fun withNoiseFloor(noiseFloor: Int): DetectorConfig = copy(noiseFloor = noiseFloor.coerceIn(0, 255))

  companion object {
    const val DEFAULT_SENSITIVITY = 0.6
    const val DEFAULT_NOISE_FLOOR = 8
    const val FULL_SCALE_RATIO = 12
    /** A zone that is switched off: it reports no hits and takes no part in the spill-over test. */
    const val OFF = -1
    /** Zone n plays pad n: the pads are listed in the order of the zones on the mat. */
    val DEFAULT_ZONE_PADS = List(SensorMap.ZONES) { it }

    /** 0 = least sensitive (needs a rise of 500), 1 = most sensitive (60). Not calibrated on a drum yet. */
    fun thresholdFor(sensitivity: Double): Int =
      (60 + (1 - sensitivity.coerceIn(0.0, 1.0)) * 440).roundToInt()
  }
}

fun interface HitSink {
  fun onHit(zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: Long)
}

/**
 * Turns complete pressure frames into drum hits on the eight zones of SensorMap.
 *
 * A hit is a zone whose energy jumps by at least `threshold` against the lower of its two previous
 * frames. It is reported on the frame where the jump is first seen, so the sound does not wait for
 * the pressure peak; the strength is therefore taken from that first frame. A zone then stays quiet
 * for `retriggerNanos`, and a weaker jump in another zone at the same moment counts as spill-over.
 * A load that is simply resting on the pad never jumps, so it does not trigger. Pressure outside
 * the zones is not looked at.
 */
class HitDetector(config: DetectorConfig = DetectorConfig()) {
  @Volatile private var current = config
  private val energy = IntArray(ZONES)
  private val previous = IntArray(ZONES)
  private val earlier = IntArray(ZONES)
  private val rise = IntArray(ZONES)
  private val hasHit = BooleanArray(ZONES)
  private val lastHit = LongArray(ZONES)
  private val hitBase = IntArray(ZONES)
  private var seen = 0L

  val config: DetectorConfig get() = current

  fun configure(config: DetectorConfig) {
    current = config
  }

  /** Forget the previous frames, for a new connection. */
  fun reset() {
    seen = 0
    for (zone in 0 until ZONES) {
      previous[zone] = 0
      earlier[zone] = 0
      hasHit[zone] = false
    }
  }

  /** Energy of each zone in the frame processed last, including zones that are switched off. */
  fun copyLevels(into: IntArray) {
    System.arraycopy(energy, 0, into, 0, ZONES)
  }

  /**
   * `frame[offset until offset + 1024]` is one frame in wire order.
   * Returns the number of hits reported for it.
   */
  fun process(frame: ByteArray, offset: Int, timeNanos: Long, sink: HitSink): Int {
    val config = current
    val pads = config.zonePads
    val floor = config.noiseFloor
    for (zone in 0 until ZONES) {
      var sum = 0
      for (raw in SensorMap.ZONE_RAW[zone]) {
        val value = frame[offset + raw].toInt() and 0xff
        if (value > floor) sum += value - floor
      }
      energy[zone] = sum
    }

    var hits = 0
    if (seen >= WARM_UP) {
      var strongest = 0
      // What a zone that was just hit has risen to by now: spill-over is judged against that, not
      // against the first, possibly partial, frame of the hit.
      var reference = 0
      for (zone in 0 until ZONES) {
        if (pads[zone] < 0) {
          rise[zone] = 0
          continue
        }
        val sinceHit = if (hasHit[zone]) timeNanos - lastHit[zone] else Long.MAX_VALUE
        val jump = energy[zone] - minOf(previous[zone], earlier[zone])
        rise[zone] = if (jump >= config.threshold && sinceHit >= config.retriggerNanos) jump else 0
        if (rise[zone] > strongest) strongest = rise[zone]
        if (sinceHit <= SPILL_WINDOW_NANOS) reference = maxOf(reference, energy[zone] - hitBase[zone])
      }
      if (strongest > 0) {
        val minimum = maxOf(reference, strongest) * config.crosstalk
        for (zone in 0 until ZONES) {
          val jump = rise[zone]
          if (jump == 0 || jump < minimum) continue
          hasHit[zone] = true
          lastHit[zone] = timeNanos
          hitBase[zone] = energy[zone] - jump
          sink.onHit(zone, pads[zone], velocityOf(jump, config.fullScale), jump, timeNanos)
          hits++
        }
      }
    }
    for (zone in 0 until ZONES) {
      earlier[zone] = previous[zone]
      previous[zone] = energy[zone]
    }
    seen++
    return hits
  }

  companion object {
    const val ZONES = SensorMap.ZONES
    /** Frames needed before a jump can be told from a load that was already there. */
    const val WARM_UP = 2L
    const val SPILL_WINDOW_NANOS = 25_000_000L

    /** 0.05 – 1, compressed so that catching only the start of a strike does not sound too quiet. */
    fun velocityOf(rise: Int, fullScale: Int): Float {
      val share = (rise.toFloat() / maxOf(1, fullScale)).coerceIn(0f, 1f)
      return share.pow(0.6f).coerceIn(0.05f, 1f)
    }
  }
}
