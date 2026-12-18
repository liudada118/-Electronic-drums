package expo.modules.beatlabdrum.detect

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * HITLAB's hit algorithm, mode "sensitive" (HITLAB-current-algorithm.js of 2026-12-08, 敏感优先版; the pages run
 * that file itself as hitlab-algorithm.js). A port, step for step and in the same arithmetic, so that the same
 * frames give the same strikes on the phone as in the pages; HitlabParityTest feeds both the same frames.
 *
 * Every frame: the pressed points are grouped into blobs (8-connected), blobs are matched to the contacts of the
 * frame before (shared points first, then centres no more than `matchRadius` apart), and on each contact the points
 * that rise faster than both a floor (`quantizationSteps` readings per typical frame) and `noiseMultiplier` times
 * that point's own noise start a strike. A strike is reported once its peak has been looked for: `peakWindowMs` after
 * it began, at most `maxPeakWindowMs` after the first rise. A load at rest and a slow press never rise fast enough;
 * a press already on the mat when reading starts, or when the time between frames breaks off (0 or less, or more than
 * `maxFrameGapMs`), plays nothing until it has been let go.
 *
 * `cells` are the 704 points in cell order (row * 32 + column), `time` is in milliseconds.
 */
class HitlabAlgorithm(zoneCells: Array<IntArray>, config: Config = Config()) {
  /** HITLAB's DEFAULTS of the sensitive mode; the two the panel sets are quantizationSteps and minRetriggerMs. */
  data class Config(
    val quantizationSteps: Double = 2.0,
    val noiseMultiplier: Double = 3.0,
    val noiseTauMs: Double = 250.0,
    val corePoints: Int = 3,
    val peakWindowMs: Double = 30.0,
    val maxPeakWindowMs: Double = 60.0,
    val windowSlackMs: Double = 2.0,
    val retriggerRatio: Double = 0.08,
    val recoveryMs: Double = 100.0,
    val backgroundTauMs: Double = 250.0,
    val releaseMs: Double = 20.0,
    val minRetriggerMs: Double = 30.0,
    val matchRadius: Double = 3.0,
    val zoneMaxDistance: Double = 4.0,
    val fullScaleIncrement: Double = 450.0,
    val velocityCurve: Double = 0.7,
    val startupFrames: Int = 3,
    val maxFrameGapMs: Double = 80.0
  ) {
    /** As sensitiveConfig() of HITLAB: every value inside its limits. */
    fun clamped(): Config {
      val peak = peakWindowMs.coerceIn(1.0, 100.0)
      return copy(
        quantizationSteps = quantizationSteps.coerceIn(1.0, 32.0),
        noiseMultiplier = noiseMultiplier.coerceIn(1.0, 30.0),
        noiseTauMs = noiseTauMs.coerceIn(20.0, 5000.0),
        corePoints = corePoints.coerceIn(1, 16),
        peakWindowMs = peak,
        maxPeakWindowMs = max(peak, maxPeakWindowMs.coerceIn(1.0, 150.0)),
        windowSlackMs = windowSlackMs.coerceIn(0.0, 10.0),
        retriggerRatio = retriggerRatio.coerceIn(0.0, 3.0),
        recoveryMs = recoveryMs.coerceIn(0.0, 3000.0),
        backgroundTauMs = backgroundTauMs.coerceIn(20.0, 5000.0),
        releaseMs = releaseMs.coerceIn(0.0, 1000.0),
        minRetriggerMs = minRetriggerMs.coerceIn(0.0, 1000.0),
        matchRadius = matchRadius.coerceIn(0.1, 10.0),
        zoneMaxDistance = zoneMaxDistance.coerceIn(0.0, 20.0),
        fullScaleIncrement = fullScaleIncrement.coerceIn(1.0, 10000.0),
        velocityCurve = velocityCurve.coerceIn(0.1, 3.0),
        startupFrames = startupFrames.coerceIn(0, 100),
        maxFrameGapMs = maxFrameGapMs.coerceIn(20.0, 1000.0)
      )
    }
  }

  /** One strike, as HITLAB's hit event. `velocity` is 1 – 127; `zone` is -1 outside every zone. */
  class Hit(
    val zone: Int,
    val velocity: Int,
    /** The pressure the strike added over the mat before it (HITLAB's impulseSum, unrounded). */
    val increment: Double,
    /** When it began and how long the peak was looked for, in the milliseconds of `time`. */
    val onsetMs: Double,
    val latencyMs: Double,
    val peakSum: Int,
    val row: Double,
    val column: Double
  )

  private class Blob(val sum: Int, val max: Int, val y: Double, val x: Double, val cells: IntArray)

  private class Pending(
    val start: Double,
    var attackOnset: Double,
    val baseline: DoubleArray,
    var risingPoints: Int,
    val riseCells: ArrayList<Int>
  ) {
    var increment = 0.0
    var effectivePoints = 0
    var peakSum = 0
    var peakCell = 0
    var peakPoints = 0
    var merged = 0
    var fallSeen = false
    var zone = -1
    var y = 0.0
    var x = 0.0
    var support: IntArray = IntArray(0)
  }

  private class Track(blob: Blob, val anchors0: IntArray, armed: Boolean, time: Double) {
    var y = blob.y
    var x = blob.x
    var sum = 0
    var max = 0
    var cells: IntArray = IntArray(0)
    var previousSum = 0
    var previousPoints = 0
    var nextCells = ArrayList<Int>()
    var wy = 0.0
    var wx = 0.0
    var anchors: IntArray = anchors0
    var support: IntArray = blob.cells.copyOf()
    var armed = armed
    var fresh = true
    var pending: Pending? = null
    var zeroSince = Double.NaN
    var lastHit = Double.NEGATIVE_INFINITY
    var lastSeen = time
    var contactStart = time
    var hasHit = false
    /** Points whose rise has been used by a strike, in the order they were added, with when each went still. */
    val busyCells = ArrayList<Int>()
    val busyQuiet = HashMap<Int, Double>()
    var zone = -1
  }

  private val zoneOf = IntArray(CELLS) { -1 }
  private val nearZone = IntArray(CELLS) { -1 }
  // HITLAB keeps these distances in a Float32Array: stored rounded to Float, compared unrounded.
  private val nearDist = FloatArray(CELLS) { Float.POSITIVE_INFINITY }

  private var cfg = config.clamped()
  private var tracks = ArrayList<Track>()
  private var seen = 0
  private val previous = IntArray(CELLS)
  private var previousTime = Double.NaN
  private var typicalMs = TYPICAL_MS
  private val noise = DoubleArray(CELLS)
  private val background = DoubleArray(CELLS)
  private val recoveryUntil = DoubleArray(CELLS)
  private val label = IntArray(CELLS)
  private val stack = IntArray(CELLS)

  init {
    // The nearest zone of every point outside the zones (HITLAB: once, when its file loads).
    for (zone in zoneCells.indices) for (cell in zoneCells[zone]) zoneOf[cell] = zone
    for (c in 0 until CELLS) {
      if (zoneOf[c] >= 0) { nearZone[c] = zoneOf[c]; nearDist[c] = 0f; continue }
      val r0 = c / COLS
      val c0 = c % COLS
      for (o in 0 until CELLS) {
        if (zoneOf[o] < 0) continue
        val d = hypot((o / COLS - r0).toDouble(), (o % COLS - c0).toDouble())
        if (d < nearDist[c].toDouble()) { nearDist[c] = d.toFloat(); nearZone[c] = zoneOf[o] }
      }
    }
  }

  val config: Config get() = cfg

  /** New settings; what has been learnt about the mat is kept. */
  fun configure(config: Config) {
    cfg = config.clamped()
  }

  /** Forget everything, for a new connection. */
  fun reset() {
    tracks = ArrayList()
    seen = 0
    previous.fill(0)
    previousTime = Double.NaN
    typicalMs = TYPICAL_MS
    noise.fill(0.0)
    background.fill(0.0)
    recoveryUntil.fill(0.0)
  }

  /** One frame. `cells` are its 704 values (0 – 255) in cell order; returns the strikes reported on it. */
  fun process(cells: IntArray, time: Double): List<Hit> {
    require(cells.size == CELLS && time.isFinite()) { "算法需要704个点与有限的毫秒时间戳" }
    val out = ArrayList<Hit>(2)
    var first = previousTime.isNaN()
    var discontinuity = false
    var dt = if (first) typicalMs else time - previousTime
    if (!first && (dt <= 0 || dt > cfg.maxFrameGapMs)) {
      reset()
      first = true
      discontinuity = true
      dt = typicalMs
    }
    if (!first) typicalMs += 0.1 * (dt - typicalMs)
    val quantumRate = cfg.quantizationSteps * 1000 / typicalMs
    val startup = discontinuity || seen < cfg.startupFrames
    seen += 1
    val found = blobs(cells)

    // Blobs to the contacts they continue: shared points first, then the nearest centre; a blob that shares points
    // with a contact already continued joins it as a fragment.
    val assignments = IntArray(found.size) { -1 }
    val pairBlob = ArrayList<Int>()
    val pairTrack = ArrayList<Int>()
    val pairOverlap = ArrayList<Int>()
    val pairDistance = ArrayList<Double>()
    for (b in found.indices) {
      for (t in tracks.indices) {
        var overlap = 0
        val members = tracks[t].cells
        for (cell in found[b].cells) if (members.contains(cell)) overlap += 1
        val distance = hypot(found[b].y - tracks[t].y, found[b].x - tracks[t].x)
        if (overlap > 0 || distance <= cfg.matchRadius) {
          pairBlob.add(b); pairTrack.add(t); pairOverlap.add(overlap); pairDistance.add(distance)
        }
      }
    }
    // Array.prototype.sort is stable: pairs that compare equal keep the order they were made in.
    val order = (0 until pairBlob.size).sortedWith { a, b ->
      when {
        pairOverlap[a] != pairOverlap[b] -> pairOverlap[b] - pairOverlap[a]
        pairDistance[a] != pairDistance[b] -> if (pairDistance[a] < pairDistance[b]) -1 else 1
        else -> pairTrack[a] - pairTrack[b]
      }
    }
    val primary = BooleanArray(tracks.size)
    val claimed = BooleanArray(found.size)
    for (index in order) {
      val b = pairBlob[index]; val t = pairTrack[index]
      if (claimed[b] || primary[t]) continue
      assignments[b] = t; claimed[b] = true; primary[t] = true
    }
    for (index in order) {
      val b = pairBlob[index]
      if (!claimed[b] && pairOverlap[index] > 0) { assignments[b] = pairTrack[index]; claimed[b] = true }
    }
    for (tr in tracks) {
      tr.previousSum = tr.sum
      tr.previousPoints = if (tr.sum != 0) tr.cells.size else 0
      tr.sum = 0; tr.max = 0; tr.nextCells = ArrayList(); tr.wy = 0.0; tr.wx = 0.0
    }
    for (bi in found.indices) {
      val blob = found[bi]
      var target = assignments[bi]
      if (target < 0) {
        target = tracks.size
        tracks.add(Track(blob, strongest(blob.cells, cells, cfg.corePoints), !startup, time))
      }
      val dst = tracks[target]
      dst.sum += blob.sum
      dst.max = max(dst.max, blob.max)
      for (cell in blob.cells) dst.nextCells.add(cell)
      dst.wy += blob.y * blob.sum
      dst.wx += blob.x * blob.sum
    }

    for (tk in tracks) {
      if (tk.sum > 0) {
        if (tk.fresh && tk.previousSum == 0) tk.contactStart = time
        tk.cells = tk.nextCells.toIntArray()
        tk.y = tk.wy / tk.sum
        tk.x = tk.wx / tk.sum
        tk.lastSeen = time
        tk.zeroSince = Double.NaN
        if (tk.fresh && tk.pending == null) { tk.anchors = strongest(tk.cells, cells, cfg.corePoints); tk.support = tk.cells.copyOf() }
      } else if (tk.zeroSince.isNaN()) tk.zeroSince = time
      // A used point stays used while it keeps rising, until it falls, goes to zero, leaves the contact or rests still
      // for releaseMs.
      val busy = tk.busyCells.iterator()
      while (busy.hasNext()) {
        val cell = busy.next()
        if (cells[cell] < previous[cell] || cells[cell] == 0 || !tk.cells.contains(cell)) { tk.busyQuiet.remove(cell); busy.remove(); continue }
        if (cells[cell] == previous[cell]) {
          val since = tk.busyQuiet[cell] ?: time.also { tk.busyQuiet[cell] = it }
          if (time - since >= cfg.releaseMs) { tk.busyQuiet.remove(cell); busy.remove() }
        } else tk.busyQuiet.remove(cell)
      }
      // A strike whose window has passed (by more than the slack) is settled before the frame is looked at.
      var p = tk.pending
      if (p != null && time > min(p.attackOnset + cfg.peakWindowMs, p.start + cfg.maxPeakWindowMs) + cfg.windowSlackMs) {
        emit(tk, p, time, cells, out, expired = true)
        tk.pending = null
      }
      // Points rising on the contact: its strongest points while it is new, then all that carried its last peak.
      val eligible = if (tk.fresh) tk.anchors else tk.support
      var bestRate = Double.NEGATIVE_INFINITY
      var bestThreshold = quantumRate
      var risingPoints = 0
      var excursion = false
      val riseCells = ArrayList<Int>()
      for (cell in eligible) {
        if (!tk.cells.contains(cell) || (tk.pending == null && tk.busyCells.contains(cell))) continue
        val rate = (cells[cell] - previous[cell]) * 1000 / dt
        val threshold = max(quantumRate, cfg.noiseMultiplier * noise[cell])
        val ref = if (tk.fresh) previous[cell].toDouble() else background[cell]
        val margin = max(cfg.quantizationSteps, ref * cfg.retriggerRatio)
        if (rate > threshold) {
          risingPoints += 1
          if (tk.fresh || cells[cell] - ref > margin) {
            excursion = true
            riseCells.add(cell)
            if (rate > bestRate) { bestRate = rate; bestThreshold = threshold }
          }
        }
      }
      p = tk.pending
      if (p != null) {
        val oldPeak = p.increment
        val currentIncrement = snapshot(tk, p, cells)
        for (cell in riseCells) if (!p.riseCells.contains(cell)) p.riseCells.add(cell)
        // A stronger rise right after a small touch that fell away: the same strike, looked at again from here.
        if (p.fallSeen && excursion && currentIncrement > oldPeak + cfg.quantizationSteps && time - p.start < cfg.maxPeakWindowMs) {
          p.attackOnset = time
          p.risingPoints = risingPoints
          p.merged += 1
          p.fallSeen = false
        }
        if (currentIncrement < p.increment * 0.5) p.fallSeen = true
        if (time - p.attackOnset >= cfg.peakWindowMs || time - p.start >= cfg.maxPeakWindowMs) {
          emit(tk, p, time, cells, out, expired = false)
          tk.pending = null
        }
      } else if (tk.armed && !startup && tk.sum > 0 && excursion && time - tk.lastHit >= cfg.minRetriggerMs) {
        val baseline = DoubleArray(CELLS)
        if (tk.fresh) for (c in 0 until CELLS) baseline[c] = previous[c].toDouble() else background.copyInto(baseline)
        val started = Pending(time, time, baseline, risingPoints, ArrayList(riseCells))
        snapshot(tk, started, cells)
        tk.pending = started
        tk.fresh = false
      }
      if (tk.sum > 0) tk.fresh = false
      if (tk.sum == 0 && tk.pending == null && !tk.zeroSince.isNaN() && time - tk.zeroSince >= cfg.releaseMs) {
        tk.armed = true
        tk.fresh = true
        tk.busyCells.clear()
        tk.busyQuiet.clear()
        tk.hasHit = false
      }
    }

    // Each point's background and noise. The background follows a falling point only slowly, and not at all for
    // recoveryMs after a fast fall; the noise is clipped so that one strike does not raise it to the strike itself.
    // StrictMath: fdlibm, as Math.exp of JavaScript (V8); java.lang.Math may differ in the last bit.
    val noiseAlpha = 1 - StrictMath.exp(-dt / cfg.noiseTauMs)
    val bgAlpha = 1 - StrictMath.exp(-dt / cfg.backgroundTauMs)
    for (c in 0 until CELLS) {
      val cellRate = if (first) 0.0 else (cells[c] - previous[c]) * 1000 / dt
      val cellThreshold = max(quantumRate, cfg.noiseMultiplier * noise[c])
      if (cellRate < -cellThreshold) recoveryUntil[c] = time + cfg.recoveryMs
      if (cells[c] >= background[c]) background[c] = cells[c].toDouble()
      else if (time >= recoveryUntil[c] && abs(cellRate) <= cellThreshold) background[c] += bgAlpha * (cells[c] - background[c])
      val clippedRate = min(abs(cellRate), 3 * max(noise[c], quantumRate))
      noise[c] += noiseAlpha * (clippedRate - noise[c])
    }
    val keep = max(cfg.releaseMs, cfg.minRetriggerMs)
    tracks.removeAll { tk -> !(tk.sum > 0 || tk.pending != null || !tk.fresh || time - tk.lastSeen < keep) }
    for (c in 0 until CELLS) previous[c] = cells[c]
    previousTime = time
    return out
  }

  private fun emit(tk: Track, p: Pending, time: Double, cells: IntArray, out: MutableList<Hit>, expired: Boolean) {
    tk.lastHit = p.attackOnset
    tk.hasHit = true
    tk.zone = p.zone
    // The points that carried the rise are used up: rising on further, they do not start another strike.
    if (!expired || !p.fallSeen) {
      for (cell in p.riseCells) {
        if (cells[cell] > 0 && !tk.busyCells.contains(cell)) tk.busyCells.add(cell)
        tk.busyQuiet.remove(cell)
      }
    }
    tk.support = p.support.copyOf()
    val level = min(1.0, max(0.0, p.increment / cfg.fullScaleIncrement))
    val velocity = max(1.0, min(127.0, jsRound(1 + 126 * StrictMath.pow(level, cfg.velocityCurve)))).toInt()
    out.add(Hit(p.zone, velocity, p.increment, p.attackOnset, time - p.attackOnset, p.peakSum, p.y, p.x))
  }

  /** What the contact adds over the strike's baseline now; the peak of the strike follows the contact's largest sum. */
  private fun snapshot(tk: Track, p: Pending, cells: IntArray): Double {
    var sum = 0.0
    var points = 0
    for (cell in tk.cells) {
      val delta = max(0.0, cells[cell] - p.baseline[cell])
      sum += delta
      if (delta >= cfg.quantizationSteps) points += 1
    }
    if (tk.sum > p.peakSum) {
      p.peakSum = tk.sum
      p.peakPoints = tk.cells.size
      p.zone = zoneFor(tk.cells, cells)
      p.y = tk.y
      p.x = tk.x
      p.support = tk.cells.copyOf()
    }
    p.peakCell = max(p.peakCell, tk.max)
    p.increment = max(p.increment, sum)
    p.effectivePoints = max(p.effectivePoints, points)
    return sum
  }

  /** The zone that carries most of the contact, counting points outside the zones for the nearest one within reach. */
  private fun zoneFor(members: IntArray, cells: IntArray): Int {
    val weight = DoubleArray(8)
    var best = -1
    var bestWeight = 0.0
    for (cell in members) {
      val zone = if (nearDist[cell].toDouble() <= cfg.zoneMaxDistance) nearZone[cell] else -1
      if (zone >= 0) weight[zone] += cells[cell].toDouble()
    }
    for (z in 0 until 8) if (weight[z] > bestWeight) { bestWeight = weight[z]; best = z }
    return best
  }

  /** The `count` strongest of `members`, ties to the lower cell. */
  private fun strongest(members: IntArray, cells: IntArray, count: Int): IntArray =
    members.sortedWith { a, b -> if (cells[b] != cells[a]) cells[b] - cells[a] else a - b }.take(count).toIntArray()

  /** 8-connected blobs of pressed points, in the order HITLAB finds them. */
  private fun blobs(cells: IntArray): List<Blob> {
    label.fill(0)
    val list = ArrayList<Blob>()
    var next = 0
    for (start in 0 until CELLS) {
      if (cells[start] == 0 || label[start] != 0) continue
      next += 1
      var top = 0
      var sum = 0
      var max = 0
      var wy = 0.0
      var wx = 0.0
      val members = ArrayList<Int>()
      stack[top++] = start
      label[start] = next
      while (top > 0) {
        val cell = stack[--top]
        val v = cells[cell]
        val row = cell / COLS
        val col = cell % COLS
        sum += v
        if (v > max) max = v
        wy += (row * v).toDouble()
        wx += (col * v).toDouble()
        members.add(cell)
        for (dr in -1..1) for (dc in -1..1) {
          val rr = row + dr
          val cc = col + dc
          if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue
          val n = rr * COLS + cc
          if (cells[n] != 0 && label[n] == 0) { label[n] = next; stack[top++] = n }
        }
      }
      list.add(Blob(sum, max, wy / sum, wx / sum, members.toIntArray()))
    }
    return list
  }

  companion object {
    const val ROWS = 22
    const val COLS = 32
    const val CELLS = ROWS * COLS
    private const val TYPICAL_MS = 10.3

    /** Math.round of JavaScript (as V8 does it): halves go up, without the error of floor(value + 0.5). */
    fun jsRound(value: Double): Double {
      val up = ceil(value)
      return if (up - 0.5 > value) up - 1.0 else up
    }

    /**
     * Math.hypot of JavaScript (V8): the larger of the two takes the scale, the squares are summed with Kahan's
     * compensation. Not java.lang.Math.hypot, which can differ in the last bit, nor sqrt(a * a + b * b).
     */
    fun hypot(a: Double, b: Double): Double {
      val x = abs(a)
      val y = abs(b)
      val max = max(x, y)
      if (max == Double.POSITIVE_INFINITY) return Double.POSITIVE_INFINITY
      if (max == 0.0) return 0.0
      var sum = 0.0
      var compensation = 0.0
      for (v in doubleArrayOf(x, y)) {
        val n = v / max
        val summand = n * n - compensation
        val preliminary = sum + summand
        compensation = (preliminary - sum) - summand
        sum = preliminary
      }
      return sqrt(sum) * max
    }
  }
}
