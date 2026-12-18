package expo.modules.beatlabdrum.detect

import expo.modules.beatlabdrum.audio.DrumVoices
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * Detection settings. The drums are read by HITLAB (HitlabAlgorithm): `steps` and `retriggerNanos` are its
 * quantizationSteps and minRetriggerMs. `threshold` and `fullScale` belong to the keys, in the unit of a key's
 * weight: the sum, over its cells, of how far each reading is above `noiseFloor`.
 */
data class DetectorConfig(
  /** Pad played by each of the eight zones (an index into DrumVoices.PAD_NAMES), or OFF. */
  val zonePads: List<Int> = DEFAULT_ZONE_PADS,
  val threshold: Int = thresholdFor(DEFAULT_SENSITIVITY),
  val fullScale: Int = thresholdFor(DEFAULT_SENSITIVITY) * FULL_SCALE_RATIO,
  /** Taken off every reading (0 – 255) before anything else is done with it; what is left below zero counts as zero. */
  val noiseFloor: Int = DEFAULT_NOISE_FLOOR,
  /** The drums: how far one point has to rise in one frame for a strike to begin (HITLAB's quantizationSteps). */
  val steps: Int = stepsFor(DEFAULT_SENSITIVITY),
  /** The drums: the shortest time between two strikes on one spot (HITLAB's minRetriggerMs). */
  val retriggerNanos: Long = DEFAULT_RETRIGGER_NANOS,
  /**
   * Read the piano side of the mat (the eight keys of SensorMap.KEY_RAW) instead of the drum zones.
   * The page says which side is up: one press alone cannot tell.
   */
  val piano: Boolean = false
) {
  fun withSensitivity(sensitivity: Double): DetectorConfig {
    val threshold = thresholdFor(sensitivity)
    return copy(threshold = threshold, fullScale = threshold * FULL_SCALE_RATIO, steps = stepsFor(sensitivity))
  }

  fun withNoiseFloor(noiseFloor: Int): DetectorConfig = copy(noiseFloor = noiseFloor.coerceIn(0, 255))

  companion object {
    const val DEFAULT_SENSITIVITY = 0.6
    const val DEFAULT_NOISE_FLOOR = 8
    const val DEFAULT_RETRIGGER_NANOS = 30_000_000L
    const val FULL_SCALE_RATIO = 12
    /** A zone that is switched off: it reports no hits and takes no part in the spill-over test. */
    const val OFF = -1
    /**
     * Pad of each zone (01 ... 08). The zones run left to right on the sensor face and the player sees
     * each row mirrored, so the top row reads hat, crash, ride (A S D), the middle tomHi, tomMid (F H)
     * and the bottom snare, kick, tomLo (J K L): ZONE_PADS of the pages' drum-sensor.js.
     */
    val DEFAULT_ZONE_PADS = listOf(
      DrumVoices.RIDE, DrumVoices.CRASH, DrumVoices.HAT,
      DrumVoices.TOM_MID, DrumVoices.TOM_HI,
      DrumVoices.TOM_LO, DrumVoices.KICK, DrumVoices.SNARE
    )

    /** The keys: 0 = least sensitive (needs a rise of 500), 1 = most sensitive (60). */
    fun thresholdFor(sensitivity: Double): Int =
      (60 + (1 - sensitivity.coerceIn(0.0, 1.0)) * 440).roundToInt()

    /** The drums: HITLAB's quantizationSteps, 5 (least sensitive) to 1; 0.6 gives HITLAB's own 2. stepsFor of drum-sensor.js. */
    fun stepsFor(sensitivity: Double): Int =
      maxOf(1, HitlabAlgorithm.jsRound((1 - sensitivity.coerceIn(0.0, 1.0)) * 5).toInt())
  }
}

fun interface HitSink {
  /**
   * `timeNanos` is when the frame that reported the hit was read; `onsetNanos` when the frame on which it began was
   * (the same for a key; for a drum strike about 30 ms earlier: HITLAB reports it once it has found its peak).
   */
  fun onHit(zone: Int, pad: Int, velocity: Float, rise: Int, timeNanos: Long, onsetNanos: Long)
}

/**
 * Turns complete pressure frames into drum hits on the eight zones of SensorMap.
 *
 * The drums are read by HITLAB (HitlabAlgorithm, the same as hitlab-algorithm.js of the pages): a point that rises
 * fast starts a strike, which is reported once its peak has been looked for, about 30 ms later, with HITLAB's
 * velocity. A load at rest and a slow press do not start one; a strike more than four points away from every zone
 * plays nothing. The frames are timed as createDetector() of drum-sensor.js times them (FrameClock), so that a burst
 * of frames that arrive together does not look like a gap or a jump. The levels are each zone's energy (the sum of
 * its readings above `noiseFloor`), for the panel's meters.
 *
 * With `DetectorConfig.piano` the other side of the mat is read: eight keys that are pressed, not
 * struck, with the rules of the pages' drum-sensor.js (see processKeys). A key is reported with the
 * pad KEY_PAD + key; zonePads do not apply to it.
 */
class HitDetector(config: DetectorConfig = DetectorConfig()) {
  @Volatile private var current = config
  private val energy = IntArray(ZONES)
  private val previous = IntArray(ZONES)
  private val earlier = IntArray(ZONES)
  private val rise = IntArray(ZONES)
  private val hasHit = BooleanArray(ZONES)
  private val lastHit = LongArray(ZONES)
  private var seen = 0L
  // The drums: HITLAB with the settings it was given last, the frame clock, this frame's readings, and for the last
  // frames their time on that clock and when they were read (a ring of RECENT).
  private val hitlab = HitlabAlgorithm(ZONE_CELLS, hitlabConfig(config))
  private var hitlabSettings = hitlabConfig(config)
  private val clock = FrameClock()
  private val cells = IntArray(SensorMap.POINTS)
  private val recentAt = DoubleArray(RECENT)
  private val recentNanos = LongArray(RECENT)
  private var recentCount = 0L
  // The side of the mat read last: true for the keys.
  private var piano = config.piano
  // Keys only: the key's weight and the weight on its core in this frame, what it gained this frame,
  // the levels they rest at, its own weight above that (see processKeys), its fastest gain since its
  // own weight left zero, and while down the most it has carried and the least since then.
  private val total = IntArray(ZONES)
  private val core = IntArray(ZONES)
  private val gain = IntArray(ZONES)
  private val base = DoubleArray(ZONES)
  private val own = DoubleArray(ZONES)
  private val coreBase = DoubleArray(ZONES)
  private val pace = DoubleArray(ZONES)
  private val down = BooleanArray(ZONES)
  private val fell = BooleanArray(ZONES)
  private val peak = IntArray(ZONES)
  private val valley = IntArray(ZONES)
  // Keys only: what the whole mat carried in the last frame that was read, and whether the frame
  // after it was skipped as a dropout.
  private var lastAll = 0
  private var skipped = false

  val config: DetectorConfig get() = current

  fun configure(config: DetectorConfig) {
    current = config
  }

  /** Forget the previous frames, for a new connection. */
  fun reset() {
    hitlab.reset()
    clock.reset()
    recentCount = 0
    seen = 0
    for (zone in 0 until ZONES) {
      energy[zone] = 0
      previous[zone] = 0
      earlier[zone] = 0
      hasHit[zone] = false
      total[zone] = 0
      core[zone] = 0
      gain[zone] = 0
      base[zone] = 0.0
      own[zone] = 0.0
      coreBase[zone] = 0.0
      pace[zone] = 0.0
      down[zone] = false
      fell[zone] = false
      peak[zone] = 0
      valley[zone] = 0
    }
    lastAll = 0
    skipped = false
  }

  /**
   * Energy of each zone in the frame processed last, including zones that are switched off. For the
   * keys: what each carries above the level it rests at (its own weight, rounded).
   */
  fun copyLevels(into: IntArray) {
    System.arraycopy(energy, 0, into, 0, ZONES)
  }

  /**
   * `frame[offset until offset + 1024]` is one frame in wire order.
   * Returns the number of hits reported for it.
   */
  fun process(frame: ByteArray, offset: Int, timeNanos: Long, sink: HitSink): Int {
    val config = current
    // Turning to the other side starts afresh: the sums of its zones have no history yet, and
    // comparing them with the old ones would look like a jump.
    if (config.piano != piano) {
      reset()
      piano = config.piano
    }
    if (piano) return processKeys(frame, offset, timeNanos, config, sink)
    val pads = config.zonePads
    val floor = config.noiseFloor
    val raw = SensorMap.RAW_INDEX
    for (cell in 0 until SensorMap.POINTS) {
      val value = (frame[offset + raw[cell]].toInt() and 0xff) - floor
      cells[cell] = if (value > 0) value else 0
    }
    for (zone in 0 until ZONES) {
      var sum = 0
      for (cell in ZONE_CELLS[zone]) sum += cells[cell]
      energy[zone] = sum
    }
    val settings = hitlabConfig(config)
    if (settings != hitlabSettings) { hitlab.configure(settings); hitlabSettings = settings }
    val at = clock.at(timeNanos / 1e6)
    val found = hitlab.process(cells, at)
    // This frame's time on the clock and when it was read, for the frame a strike began on.
    val slot = (recentCount % RECENT).toInt()
    recentAt[slot] = at
    recentNanos[slot] = timeNanos
    recentCount++
    var hits = 0
    for (hit in found) {
      val zone = hit.zone
      if (zone < 0 || zone >= ZONES || pads[zone] < 0) continue
      val velocity = (hit.velocity / 127f).coerceIn(0.05f, 1f)
      val rise = HitlabAlgorithm.jsRound(HitlabAlgorithm.jsRound(hit.increment * 10) / 10).toInt()
      sink.onHit(zone, pads[zone], velocity, rise, timeNanos, onsetOf(hit, timeNanos))
      hits++
    }
    seen++
    return hits
  }

  /** When the frame a strike began on was read: the earliest kept frame at or after its onset on the clock. */
  private fun onsetOf(hit: HitlabAlgorithm.Hit, timeNanos: Long): Long {
    var found = -1L
    val kept = minOf(recentCount, RECENT.toLong()).toInt()
    for (back in 0 until kept) {
      val slot = ((recentCount - 1 - back) % RECENT).toInt()
      if (recentAt[slot] >= hit.onsetMs - 0.5) found = recentNanos[slot] else break
    }
    return if (found >= 0) found else timeNanos - (hit.latencyMs * 1e6).toLong()
  }

  /**
   * The keys, as createDetector() of drum-sensor.js reads them (layout 'piano'). A press climbs for
   * about 100 ms to its full weight, rests there while the finger stays and falls away on release;
   * its edge reaches the next key, by up to 13 % of its own weight while it rises.
   *
   * A key's weight is the sum of its four columns. What plays it is its own weight: every frame, what
   * the key gained, less KEY_SPILL of what its neighbour gained in the same frame. Next to a key that
   * carries more, a key plays only when at least KEY_CORE of what it carries is on its core and it went
   * down at KEY_PACE or faster since its own weight left zero (onCore). A key that is up plays once its
   * own weight reaches the threshold. While down it is followed on its whole weight: up again at
   * KEY_RELEASE of the most it carried; still loaded, a fall of KEY_REPRESS and a rise of KEY_AGAIN
   * play it again. The rise is looked at before the most it carried moves up, so that a second press
   * deeper than the first still counts. Strength is how fast the key went down: its biggest gain in
   * the last two frames. A frame that cannot be a reading of the mat is skipped (plausible).
   */
  private fun processKeys(frame: ByteArray, offset: Int, timeNanos: Long, config: DetectorConfig, sink: HitSink): Int {
    val floor = config.noiseFloor
    val threshold = config.threshold
    if (!plausible(frame, offset, floor, threshold)) return 0
    for (key in 0 until ZONES) {
      total[key] = sumAboveFloor(frame, offset, SensorMap.KEY_RAW[key], floor)
      core[key] = sumAboveFloor(frame, offset, SensorMap.KEY_CORE_RAW[key], floor)
    }
    // At the first frame (a connection, or the page turning to the piano) a key already loaded is
    // taken as down, so a press under way when it started does not play on its own.
    if (seen == 0L) for (key in 0 until ZONES) {
      base[key] = 0.0
      own[key] = 0.0
      coreBase[key] = core[key].toDouble()
      down[key] = total[key] >= threshold / 2.0
      if (!down[key]) base[key] = total[key].toDouble()
      peak[key] = total[key]
      valley[key] = total[key]
      fell[key] = false
    }
    for (key in 0 until ZONES) gain[key] = if (seen > 0) total[key] - previous[key] else 0
    for (key in 0 until ZONES) {
      val weight = total[key]
      rise[key] = 0
      // its own weight: what it gained, less the share of a neighbour's gain that may be that neighbour's edge
      val next = maxOf(if (key > 0) gain[key - 1] else 0, if (key + 1 < ZONES) gain[key + 1] else 0, 0)
      own[key] = minOf(maxOf(0.0, own[key] + gain[key] - KEY_SPILL * next), maxOf(0.0, weight - base[key]))
      // pace: its fastest gain in one frame since its own weight left zero
      pace[key] = if (own[key] > 0) maxOf(pace[key], gain[key].toDouble()) else 0.0
      if (down[key]) {
        val carried = peak[key] - base[key]
        if (weight < valley[key]) valley[key] = weight
        if (peak[key] - valley[key] >= maxOf(threshold.toDouble(), carried * KEY_REPRESS)) fell[key] = true
        if (fell[key] && weight - valley[key] >= maxOf(threshold.toDouble(), carried * KEY_AGAIN) && quietAt(key, timeNanos)) {
          rise[key] = weight - valley[key]
        } else if (weight - base[key] <= carried * KEY_RELEASE) {
          down[key] = false
          base[key] = weight.toDouble()
          coreBase[key] = core[key].toDouble()
          own[key] = 0.0
        } else if (weight > peak[key]) {
          peak[key] = weight
          valley[key] = weight
          fell[key] = false
        }
      } else {
        if (weight < base[key]) base[key] = maxOf(weight.toDouble(), base[key] * KEY_FALL)
        else if (weight - base[key] < threshold / 2.0) base[key] += (weight - base[key]) * KEY_CREEP
        if (core[key] < coreBase[key]) coreBase[key] = maxOf(core[key].toDouble(), coreBase[key] * KEY_FALL)
        else if (core[key] - coreBase[key] < threshold / 4.0) coreBase[key] += (core[key] - coreBase[key]) * KEY_CREEP
        if (own[key] >= threshold && quietAt(key, timeNanos) && onCore(key)) rise[key] = own[key].roundToInt()
      }
      energy[key] = own[key].roundToInt()
    }
    var hits = 0
    if (seen >= WARM_UP) {
      for (key in 0 until ZONES) {
        if (rise[key] == 0) continue
        val speed = maxOf(gain[key], previous[key] - earlier[key], 0)
        down[key] = true
        fell[key] = false
        peak[key] = total[key]
        valley[key] = total[key]
        hasHit[key] = true
        lastHit[key] = timeNanos
        sink.onHit(key, KEY_PAD + key, velocityOf(speed, KEY_FULL), rise[key], timeNanos, timeNanos)
        hits++
      }
    }
    for (key in 0 until ZONES) {
      earlier[key] = previous[key]
      previous[key] = total[key]
    }
    seen++
    return hits
  }

  private fun sumAboveFloor(frame: ByteArray, offset: Int, cells: IntArray, floor: Int): Int {
    var sum = 0
    for (raw in cells) {
      val value = frame[offset + raw].toInt() and 0xff
      if (value > floor) sum += value - floor
    }
    return sum
  }

  private fun quietAt(key: Int, timeNanos: Long): Boolean =
    !hasHit[key] || timeNanos - lastHit[key] >= KEY_QUIET_NANOS

  /** Whether a key may be pressed for its core and its pace: always, unless a neighbour carries more. */
  private fun onCore(key: Int): Boolean {
    val carries = total[key] - base[key]
    val more = (key > 0 && total[key - 1] - base[key - 1] >= carries) ||
      (key + 1 < ZONES && total[key + 1] - base[key + 1] >= carries)
    return !more || (core[key] - coreBase[key] >= KEY_CORE * carries && pace[key] >= KEY_PACE)
  }

  /**
   * Whether a frame can be a reading of the mat (keys only): not when more than half of all points
   * are near full scale, nor when nearly nothing is left right after a frame that carried weight (a
   * dropout in the middle of a press; a real release takes 15 to 20 frames). Only one frame in a row
   * is skipped as a dropout. A frame that is skipped changes nothing else.
   */
  private fun plausible(frame: ByteArray, offset: Int, floor: Int, threshold: Int): Boolean {
    var all = 0
    var full = 0
    for (raw in SensorMap.RAW_INDEX) {
      val value = (frame[offset + raw].toInt() and 0xff) - floor
      if (value > 0) {
        all += value
        if (value >= NEAR_FULL) full++
      }
    }
    if (full > SensorMap.POINTS / 2) return false
    val dropout = !skipped && lastAll >= 2 * threshold && all < lastAll * DROPOUT_SHARE
    skipped = dropout
    if (dropout) return false
    lastAll = all
    return true
  }

  companion object {
    const val ZONES = SensorMap.ZONES
    /** Keys: frames needed before a press can be told from a load that was already there. */
    const val WARM_UP = 2L
    /** Keys: the quiet time after a press (55 ms, as before HITLAB; the drums' 连击间隔 does not apply to them). */
    const val KEY_QUIET_NANOS = 55_000_000L
    /** Where the drums' meters end: the pressure a strike of full strength adds (HITLAB's fullScaleIncrement). */
    const val HITLAB_FULL = 450
    /** Frames kept to find the one a strike began on (a strike is reported at most 60 ms after it began). */
    private const val RECENT = 10

    /** The cells of each drum zone, in cell order (row * 32 + column), as ZONE_CELLS of drum-sensor.js. */
    val ZONE_CELLS: Array<IntArray> = Array(ZONES) { zone -> (0 until SensorMap.POINTS).filter { SensorMap.ZONE_OF_CELL[it] == zone }.toIntArray() }

    fun hitlabConfig(config: DetectorConfig) = HitlabAlgorithm.Config(
      quantizationSteps = config.steps.toDouble(),
      minRetriggerMs = config.retriggerNanos / 1e6
    )

    /** A key's hit is reported with the pad KEY_PAD + key, above every drum pad. */
    const val KEY_PAD = 100
    /** The eight keys, Do at column 0 to Do an octave up by the cable strip (PIANO_PADS of drum-sensor.js). */
    val KEY_NAMES = listOf("do", "re", "mi", "fa", "sol", "la", "si", "doHi")

    // The rules of the keys, KEY_* of drum-sensor.js.
    /** The share of a neighbour's gain that may be its edge (13 % measured, with room). */
    const val KEY_SPILL = 0.25
    /** The share of its weight a key carries on its core, at the least, to be pressed beside a heavier one. */
    const val KEY_CORE = 0.3
    /** The least gain in one frame of a key pressed beside a heavier one. */
    const val KEY_PACE = 50
    /** Up again once the key's weight has fallen to this share of the most it carried. */
    const val KEY_RELEASE = 0.5
    /** Pressed again while still loaded: a fall of this share of what it carries, then a rise of KEY_AGAIN of it. */
    const val KEY_REPRESS = 0.35
    const val KEY_AGAIN = 0.2
    /** A key that is up drifts slowly towards a small load left on it. */
    const val KEY_CREEP = 0.08
    /** Once up, the level it rests at follows what is left down by at most this a frame. */
    const val KEY_FALL = 0.7
    /** How much a key's weight rises in one frame (about 10 ms) at full strength. */
    const val KEY_FULL = 800
    /** A point at or above this, after the noise floor, is near full scale. */
    private const val NEAR_FULL = 200
    /** A frame that carries less than this share of the one before it is a dropout. */
    private const val DROPOUT_SHARE = 0.05

    /** 0.05 – 1, compressed so that catching only the start of a strike does not sound too quiet. */
    fun velocityOf(rise: Int, fullScale: Int): Float {
      val share = (rise.toFloat() / maxOf(1, fullScale)).coerceIn(0f, 1f)
      return share.pow(0.6f).coerceIn(0.05f, 1f)
    }
  }
}

/**
 * The time each frame is given for HITLAB: when it arrived, but no sooner than nine tenths of a frame after the one
 * before, the length of a frame being followed as the average time between arrivals. Frames come in bursts (one USB
 * read or one Bluetooth notification can finish several), while the drum takes them at a steady pace, and HITLAB
 * measures how fast each point rises per millisecond and starts again after a gap of 0 or less or more than 80 ms.
 * createFrameClock of drum-sensor.js, the same arithmetic. Times in milliseconds.
 */
class FrameClock {
  private var last = Double.NaN
  private var arrived = 0.0
  private var period = FRAME_MS

  fun reset() {
    last = Double.NaN
    arrived = 0.0
    period = FRAME_MS
  }

  fun at(time: Double): Double {
    if (last.isNaN()) {
      last = time
      arrived = time
      return time
    }
    period += (minOf(maxOf(time - arrived, 0.0), GAP_MAX) - period) * FOLLOW
    arrived = time
    last = maxOf(time, last + period * SPACING)
    return last
  }

  companion object {
    private const val FRAME_MS = 10.3
    private const val FOLLOW = 0.05
    private const val GAP_MAX = 80.0
    private const val SPACING = 0.9
  }
}
