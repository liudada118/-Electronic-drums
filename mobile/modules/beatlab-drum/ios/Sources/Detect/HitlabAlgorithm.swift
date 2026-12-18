import Foundation

/// HITLAB's hit algorithm, mode "sensitive" (HITLAB-current-algorithm.js of 2026-12-08, 敏感优先版; the pages run
/// that file itself as hitlab-algorithm.js). A port of `HitlabAlgorithm.kt`, step for step and in the same
/// arithmetic, so that the same frames give the same strikes on both phones and in the pages.
///
/// Every frame: the pressed points are grouped into blobs (8-connected), blobs are matched to the contacts of the
/// frame before (shared points first, then centres no more than `matchRadius` apart), and on each contact the points
/// that rise faster than both a floor (`quantizationSteps` readings per typical frame) and `noiseMultiplier` times
/// that point's own noise start a strike. A strike is reported once its peak has been looked for: `peakWindowMs`
/// after it began, at most `maxPeakWindowMs` after the first rise. A load at rest and a slow press never rise fast
/// enough; a press already on the mat when reading starts, or when the time between frames breaks off (0 or less,
/// or more than `maxFrameGapMs`), plays nothing until it has been let go.
///
/// `cells` are the 704 points in cell order (row * 32 + column), `time` is in milliseconds.
final class HitlabAlgorithm {
  static let rows = 22
  static let cols = 32
  static let cells = rows * cols
  private static let typicalStart = 10.3

  /// HITLAB's DEFAULTS of the sensitive mode; the two the panel sets are quantizationSteps and minRetriggerMs.
  struct Config: Equatable {
    var quantizationSteps = 2.0
    var noiseMultiplier = 3.0
    var noiseTauMs = 250.0
    var corePoints = 3
    var peakWindowMs = 30.0
    var maxPeakWindowMs = 60.0
    var windowSlackMs = 2.0
    var retriggerRatio = 0.08
    var recoveryMs = 100.0
    var backgroundTauMs = 250.0
    var releaseMs = 20.0
    var minRetriggerMs = 30.0
    var matchRadius = 3.0
    var zoneMaxDistance = 4.0
    var fullScaleIncrement = 450.0
    var velocityCurve = 0.7
    var startupFrames = 3
    var maxFrameGapMs = 80.0

    /// As sensitiveConfig() of HITLAB: every value inside its limits.
    func clamped() -> Config {
      func clamp(_ value: Double, _ low: Double, _ high: Double) -> Double { Swift.max(low, Swift.min(high, value)) }
      var out = self
      out.quantizationSteps = clamp(quantizationSteps, 1, 32)
      out.noiseMultiplier = clamp(noiseMultiplier, 1, 30)
      out.noiseTauMs = clamp(noiseTauMs, 20, 5000)
      out.corePoints = Swift.max(1, Swift.min(16, corePoints))
      out.peakWindowMs = clamp(peakWindowMs, 1, 100)
      out.maxPeakWindowMs = Swift.max(out.peakWindowMs, clamp(maxPeakWindowMs, 1, 150))
      out.windowSlackMs = clamp(windowSlackMs, 0, 10)
      out.retriggerRatio = clamp(retriggerRatio, 0, 3)
      out.recoveryMs = clamp(recoveryMs, 0, 3000)
      out.backgroundTauMs = clamp(backgroundTauMs, 20, 5000)
      out.releaseMs = clamp(releaseMs, 0, 1000)
      out.minRetriggerMs = clamp(minRetriggerMs, 0, 1000)
      out.matchRadius = clamp(matchRadius, 0.1, 10)
      out.zoneMaxDistance = clamp(zoneMaxDistance, 0, 20)
      out.fullScaleIncrement = clamp(fullScaleIncrement, 1, 10000)
      out.velocityCurve = clamp(velocityCurve, 0.1, 3)
      out.startupFrames = Swift.max(0, Swift.min(100, startupFrames))
      out.maxFrameGapMs = clamp(maxFrameGapMs, 20, 1000)
      return out
    }
  }

  /// One strike, as HITLAB's hit event. `velocity` is 1 – 127; `zone` is -1 outside every zone.
  struct Hit {
    let zone: Int
    let velocity: Int
    /// The pressure the strike added over the mat before it (HITLAB's impulseSum, unrounded).
    let increment: Double
    /// When it began and how long the peak was looked for, in the milliseconds of `time`.
    let onsetMs: Double
    let latencyMs: Double
    let peakSum: Int
    let row: Double
    let column: Double
  }

  private struct Blob {
    let sum: Int, max: Int, y: Double, x: Double, cells: [Int]
  }

  private final class Pending {
    let start: Double
    var attackOnset: Double
    let baseline: [Double]
    var risingPoints: Int
    var riseCells: [Int]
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
    var support: [Int] = []

    init(start: Double, baseline: [Double], risingPoints: Int, riseCells: [Int]) {
      self.start = start
      attackOnset = start
      self.baseline = baseline
      self.risingPoints = risingPoints
      self.riseCells = riseCells
    }
  }

  private final class Track {
    var y: Double
    var x: Double
    var sum = 0
    var max = 0
    var cells: [Int] = []
    var previousSum = 0
    var previousPoints = 0
    var nextCells: [Int] = []
    var wy = 0.0
    var wx = 0.0
    var anchors: [Int]
    var support: [Int]
    var armed: Bool
    var fresh = true
    var pending: Pending?
    var zeroSince: Double?
    var lastHit = -Double.infinity
    var lastSeen: Double
    var contactStart: Double
    var hasHit = false
    /// Points whose rise has been used by a strike, in the order they were added, with when each went still.
    var busyCells: [Int] = []
    var busyQuiet: [Int: Double] = [:]
    var zone = -1

    init(blob: Blob, anchors: [Int], armed: Bool, time: Double) {
      y = blob.y
      x = blob.x
      self.anchors = anchors
      support = blob.cells
      self.armed = armed
      lastSeen = time
      contactStart = time
    }
  }

  private var nearZone = [Int](repeating: -1, count: HitlabAlgorithm.cells)
  /// HITLAB keeps these distances in a Float32Array: stored rounded to Float, compared unrounded.
  private var nearDist = [Float](repeating: .infinity, count: HitlabAlgorithm.cells)

  private(set) var config: Config
  private var tracks: [Track] = []
  private var seen = 0
  private var previous = [Int](repeating: 0, count: HitlabAlgorithm.cells)
  private var previousTime: Double?
  private var typicalMs = HitlabAlgorithm.typicalStart
  private var noise = [Double](repeating: 0, count: HitlabAlgorithm.cells)
  private var background = [Double](repeating: 0, count: HitlabAlgorithm.cells)
  private var recoveryUntil = [Double](repeating: 0, count: HitlabAlgorithm.cells)
  private var label = [Int](repeating: 0, count: HitlabAlgorithm.cells)
  private var stack = [Int](repeating: 0, count: HitlabAlgorithm.cells)

  init(zoneCells: [[Int]], config: Config = Config()) {
    self.config = config.clamped()
    let count = HitlabAlgorithm.cells, cols = HitlabAlgorithm.cols
    var zoneOf = [Int](repeating: -1, count: count)
    for (zone, list) in zoneCells.enumerated() { for cell in list { zoneOf[cell] = zone } }
    // The nearest zone of every point outside the zones (HITLAB: once, when its file loads).
    for c in 0..<count {
      if zoneOf[c] >= 0 { nearZone[c] = zoneOf[c]; nearDist[c] = 0; continue }
      let r0 = c / cols, c0 = c % cols
      for o in 0..<count where zoneOf[o] >= 0 {
        let d = HitlabAlgorithm.jsHypot(Double(o / cols - r0), Double(o % cols - c0))
        if d < Double(nearDist[c]) { nearDist[c] = Float(d); nearZone[c] = zoneOf[o] }
      }
    }
  }

  /// New settings; what has been learnt about the mat is kept.
  func configure(_ config: Config) {
    self.config = config.clamped()
  }

  /// Forget everything, for a new connection.
  func reset() {
    tracks = []
    seen = 0
    for c in 0..<HitlabAlgorithm.cells {
      previous[c] = 0
      noise[c] = 0
      background[c] = 0
      recoveryUntil[c] = 0
    }
    previousTime = nil
    typicalMs = HitlabAlgorithm.typicalStart
  }

  /// One frame. `cells` are its 704 values (0 – 255) in cell order; returns the strikes reported on it.
  func process(_ cells: [Int], time: Double) -> [Hit] {
    precondition(cells.count == HitlabAlgorithm.cells && time.isFinite, "算法需要704个点与有限的毫秒时间戳")
    let cfg = config
    var out: [Hit] = []
    var first = previousTime == nil
    var discontinuity = false
    var dt = first ? typicalMs : time - previousTime!
    if !first && (dt <= 0 || dt > cfg.maxFrameGapMs) {
      reset()
      first = true
      discontinuity = true
      dt = typicalMs
    }
    if !first { typicalMs += 0.1 * (dt - typicalMs) }
    let quantumRate = cfg.quantizationSteps * 1000 / typicalMs
    let startup = discontinuity || seen < cfg.startupFrames
    seen += 1
    let found = blobs(cells)

    // Blobs to the contacts they continue: shared points first, then the nearest centre; a blob that shares points
    // with a contact already continued joins it as a fragment.
    var assignments = [Int](repeating: -1, count: found.count)
    var pairs: [(blob: Int, track: Int, overlap: Int, distance: Double, order: Int)] = []
    for b in found.indices {
      for t in tracks.indices {
        var overlap = 0
        let members = tracks[t].cells
        for cell in found[b].cells where members.contains(cell) { overlap += 1 }
        let distance = HitlabAlgorithm.jsHypot(found[b].y - tracks[t].y, found[b].x - tracks[t].x)
        if overlap > 0 || distance <= cfg.matchRadius {
          let order = pairs.count
          pairs.append((blob: b, track: t, overlap: overlap, distance: distance, order: order))
        }
      }
    }
    // Array.prototype.sort is stable: pairs that compare equal keep the order they were made in.
    pairs.sort { a, b in
      if a.overlap != b.overlap { return a.overlap > b.overlap }
      if a.distance != b.distance { return a.distance < b.distance }
      if a.track != b.track { return a.track < b.track }
      return a.order < b.order
    }
    var primary = [Bool](repeating: false, count: tracks.count)
    var claimed = [Bool](repeating: false, count: found.count)
    for pair in pairs {
      if claimed[pair.blob] || primary[pair.track] { continue }
      assignments[pair.blob] = pair.track; claimed[pair.blob] = true; primary[pair.track] = true
    }
    for pair in pairs where !claimed[pair.blob] && pair.overlap > 0 {
      assignments[pair.blob] = pair.track; claimed[pair.blob] = true
    }
    for tr in tracks {
      tr.previousSum = tr.sum
      tr.previousPoints = tr.sum != 0 ? tr.cells.count : 0
      tr.sum = 0; tr.max = 0; tr.nextCells = []; tr.wy = 0; tr.wx = 0
    }
    for (bi, blob) in found.enumerated() {
      var target = assignments[bi]
      if target < 0 {
        target = tracks.count
        tracks.append(Track(blob: blob, anchors: strongest(blob.cells, cells, cfg.corePoints), armed: !startup, time: time))
      }
      let dst = tracks[target]
      dst.sum += blob.sum
      dst.max = Swift.max(dst.max, blob.max)
      dst.nextCells.append(contentsOf: blob.cells)
      dst.wy += blob.y * Double(blob.sum)
      dst.wx += blob.x * Double(blob.sum)
    }

    for tk in tracks {
      if tk.sum > 0 {
        if tk.fresh && tk.previousSum == 0 { tk.contactStart = time }
        tk.cells = tk.nextCells
        tk.y = tk.wy / Double(tk.sum)
        tk.x = tk.wx / Double(tk.sum)
        tk.lastSeen = time
        tk.zeroSince = nil
        if tk.fresh && tk.pending == nil { tk.anchors = strongest(tk.cells, cells, cfg.corePoints); tk.support = tk.cells }
      } else if tk.zeroSince == nil {
        tk.zeroSince = time
      }
      // A used point stays used while it keeps rising, until it falls, goes to zero, leaves the contact or rests
      // still for releaseMs.
      tk.busyCells = tk.busyCells.filter { cell in
        if cells[cell] < previous[cell] || cells[cell] == 0 || !tk.cells.contains(cell) { tk.busyQuiet[cell] = nil; return false }
        if cells[cell] == previous[cell] {
          if tk.busyQuiet[cell] == nil { tk.busyQuiet[cell] = time }
          if time - tk.busyQuiet[cell]! >= cfg.releaseMs { tk.busyQuiet[cell] = nil; return false }
        } else {
          tk.busyQuiet[cell] = nil
        }
        return true
      }
      // A strike whose window has passed (by more than the slack) is settled before the frame is looked at.
      if let p = tk.pending, time > Swift.min(p.attackOnset + cfg.peakWindowMs, p.start + cfg.maxPeakWindowMs) + cfg.windowSlackMs {
        emit(tk, p, time: time, cells: cells, out: &out, expired: true)
        tk.pending = nil
      }
      // Points rising on the contact: its strongest points while it is new, then all that carried its last peak.
      let eligible = tk.fresh ? tk.anchors : tk.support
      var bestRate = -Double.infinity
      var bestThreshold = quantumRate
      var risingPoints = 0
      var excursion = false
      var riseCells: [Int] = []
      for cell in eligible {
        if !tk.cells.contains(cell) || (tk.pending == nil && tk.busyCells.contains(cell)) { continue }
        let rate = Double(cells[cell] - previous[cell]) * 1000 / dt
        let threshold = Swift.max(quantumRate, cfg.noiseMultiplier * noise[cell])
        let ref = tk.fresh ? Double(previous[cell]) : background[cell]
        let margin = Swift.max(cfg.quantizationSteps, ref * cfg.retriggerRatio)
        if rate > threshold {
          risingPoints += 1
          if tk.fresh || Double(cells[cell]) - ref > margin {
            excursion = true
            riseCells.append(cell)
            if rate > bestRate { bestRate = rate; bestThreshold = threshold }
          }
        }
      }
      if let p = tk.pending {
        let oldPeak = p.increment
        let currentIncrement = snapshot(tk, p, cells)
        for cell in riseCells where !p.riseCells.contains(cell) { p.riseCells.append(cell) }
        // A stronger rise right after a small touch that fell away: the same strike, looked at again from here.
        if p.fallSeen && excursion && currentIncrement > oldPeak + cfg.quantizationSteps && time - p.start < cfg.maxPeakWindowMs {
          p.attackOnset = time
          p.risingPoints = risingPoints
          p.merged += 1
          p.fallSeen = false
        }
        if currentIncrement < p.increment * 0.5 { p.fallSeen = true }
        if time - p.attackOnset >= cfg.peakWindowMs || time - p.start >= cfg.maxPeakWindowMs {
          emit(tk, p, time: time, cells: cells, out: &out, expired: false)
          tk.pending = nil
        }
      } else if tk.armed && !startup && tk.sum > 0 && excursion && time - tk.lastHit >= cfg.minRetriggerMs {
        let baseline = tk.fresh ? previous.map(Double.init) : background
        let started = Pending(start: time, baseline: baseline, risingPoints: risingPoints, riseCells: riseCells)
        _ = snapshot(tk, started, cells)
        tk.pending = started
        tk.fresh = false
      }
      if tk.sum > 0 { tk.fresh = false }
      if tk.sum == 0, tk.pending == nil, let zero = tk.zeroSince, time - zero >= cfg.releaseMs {
        tk.armed = true
        tk.fresh = true
        tk.busyCells = []
        tk.busyQuiet = [:]
        tk.hasHit = false
      }
    }

    // Each point's background and noise. The background follows a falling point only slowly, and not at all for
    // recoveryMs after a fast fall; the noise is clipped so that one strike does not raise it to the strike itself.
    let noiseAlpha = 1 - HitlabAlgorithm.jsExp(-dt / cfg.noiseTauMs)
    let bgAlpha = 1 - HitlabAlgorithm.jsExp(-dt / cfg.backgroundTauMs)
    for c in 0..<HitlabAlgorithm.cells {
      let cellRate = first ? 0 : Double(cells[c] - previous[c]) * 1000 / dt
      let cellThreshold = Swift.max(quantumRate, cfg.noiseMultiplier * noise[c])
      if cellRate < -cellThreshold { recoveryUntil[c] = time + cfg.recoveryMs }
      let value = Double(cells[c])
      if value >= background[c] {
        background[c] = value
      } else if time >= recoveryUntil[c] && Swift.abs(cellRate) <= cellThreshold {
        background[c] += bgAlpha * (value - background[c])
      }
      let clippedRate = Swift.min(Swift.abs(cellRate), 3 * Swift.max(noise[c], quantumRate))
      noise[c] += noiseAlpha * (clippedRate - noise[c])
    }
    let keep = Swift.max(cfg.releaseMs, cfg.minRetriggerMs)
    tracks = tracks.filter { $0.sum > 0 || $0.pending != nil || !$0.fresh || time - $0.lastSeen < keep }
    for c in 0..<HitlabAlgorithm.cells { previous[c] = cells[c] }
    previousTime = time
    return out
  }

  private func emit(_ tk: Track, _ p: Pending, time: Double, cells: [Int], out: inout [Hit], expired: Bool) {
    tk.lastHit = p.attackOnset
    tk.hasHit = true
    tk.zone = p.zone
    // The points that carried the rise are used up: rising on further, they do not start another strike.
    if !expired || !p.fallSeen {
      for cell in p.riseCells {
        if cells[cell] > 0 && !tk.busyCells.contains(cell) { tk.busyCells.append(cell) }
        tk.busyQuiet[cell] = nil
      }
    }
    tk.support = p.support
    let level = Swift.min(1, Swift.max(0, p.increment / config.fullScaleIncrement))
    let velocity = Int(Swift.max(1, Swift.min(127, HitlabAlgorithm.jsRound(1 + 126 * HitlabAlgorithm.jsPow(level, config.velocityCurve)))))
    out.append(Hit(zone: p.zone, velocity: velocity, increment: p.increment, onsetMs: p.attackOnset,
                   latencyMs: time - p.attackOnset, peakSum: p.peakSum, row: p.y, column: p.x))
  }

  /// What the contact adds over the strike's baseline now; the peak of the strike follows the contact's largest sum.
  private func snapshot(_ tk: Track, _ p: Pending, _ cells: [Int]) -> Double {
    var sum = 0.0
    var points = 0
    for cell in tk.cells {
      let delta = Swift.max(0, Double(cells[cell]) - p.baseline[cell])
      sum += delta
      if delta >= config.quantizationSteps { points += 1 }
    }
    if tk.sum > p.peakSum {
      p.peakSum = tk.sum
      p.peakPoints = tk.cells.count
      p.zone = zoneFor(tk.cells, cells)
      p.y = tk.y
      p.x = tk.x
      p.support = tk.cells
    }
    p.peakCell = Swift.max(p.peakCell, tk.max)
    p.increment = Swift.max(p.increment, sum)
    p.effectivePoints = Swift.max(p.effectivePoints, points)
    return sum
  }

  /// The zone that carries most of the contact, counting points outside the zones for the nearest one within reach.
  private func zoneFor(_ members: [Int], _ cells: [Int]) -> Int {
    var weight = [Double](repeating: 0, count: 8)
    var best = -1
    var bestWeight = 0.0
    for cell in members {
      let zone = Double(nearDist[cell]) <= config.zoneMaxDistance ? nearZone[cell] : -1
      if zone >= 0 { weight[zone] += Double(cells[cell]) }
    }
    for z in 0..<8 where weight[z] > bestWeight { bestWeight = weight[z]; best = z }
    return best
  }

  /// The `count` strongest of `members`, ties to the lower cell.
  private func strongest(_ members: [Int], _ cells: [Int], _ count: Int) -> [Int] {
    Array(members.sorted { a, b in cells[a] != cells[b] ? cells[a] > cells[b] : a < b }.prefix(count))
  }

  /// 8-connected blobs of pressed points, in the order HITLAB finds them.
  private func blobs(_ cells: [Int]) -> [Blob] {
    let rows = HitlabAlgorithm.rows, cols = HitlabAlgorithm.cols
    for index in 0..<HitlabAlgorithm.cells { label[index] = 0 }
    var list: [Blob] = []
    var next = 0
    for start in 0..<HitlabAlgorithm.cells {
      if cells[start] == 0 || label[start] != 0 { continue }
      next += 1
      var top = 0, sum = 0, max = 0
      var wy = 0.0, wx = 0.0
      var members: [Int] = []
      stack[top] = start; top += 1
      label[start] = next
      while top > 0 {
        top -= 1
        let cell = stack[top]
        let v = cells[cell], row = cell / cols, col = cell % cols
        sum += v
        if v > max { max = v }
        wy += Double(row * v)
        wx += Double(col * v)
        members.append(cell)
        for dr in -1...1 {
          for dc in -1...1 {
            let rr = row + dr, cc = col + dc
            if rr < 0 || rr >= rows || cc < 0 || cc >= cols { continue }
            let n = rr * cols + cc
            if cells[n] != 0 && label[n] == 0 { label[n] = next; stack[top] = n; top += 1 }
          }
        }
      }
      list.append(Blob(sum: sum, max: max, y: wy / Double(sum), x: wx / Double(sum), cells: members))
    }
    return list
  }

  // MARK: the arithmetic of JavaScript (V8)

  /// Math.round: halves go up, without the error of floor(value + 0.5).
  static func jsRound(_ value: Double) -> Double {
    let up = value.rounded(.up)
    return up - 0.5 > value ? up - 1 : up
  }

  /// Math.hypot: the larger of the two takes the scale, the squares are summed with Kahan's compensation.
  static func jsHypot(_ a: Double, _ b: Double) -> Double {
    let x = Swift.abs(a), y = Swift.abs(b)
    let max = Swift.max(x, y)
    if max == .infinity { return .infinity }
    if max == 0 { return 0 }
    var sum = 0.0, compensation = 0.0
    for v in [x, y] {
      let n = v / max
      let summand = n * n - compensation
      let preliminary = sum + summand
      compensation = (preliminary - sum) - summand
      sum = preliminary
    }
    return sum.squareRoot() * max
  }

  /// Math.exp (fdlibm, as V8 and Kotlin's StrictMath) for the small negative arguments used here; the platform's
  /// exp may differ in the last bit. Arguments outside (-0.5 ln 2, 0.5 ln 2) fall back to the platform's exp.
  static func jsExp(_ x: Double) -> Double {
    if Swift.abs(x) >= 0.34657359027997264 { return exp(x) }
    let p1 = 1.66666666666666019037e-01, p2 = -2.77777777770155933842e-03, p3 = 6.61375632143793436117e-05
    let p4 = -1.65339022054652515390e-06, p5 = 4.13813679705723846039e-08
    let t = x * x
    let c = x - t * (p1 + t * (p2 + t * (p3 + t * (p4 + t * p5))))
    return 1 - ((x * c) / (c - 2.0) - x)
  }

  /// Math.pow for a level between 0 and 1. Only 1 - 126 x^curve rounded to a whole number is kept, so the last bit
  /// of the platform's pow does not matter except exactly on a half, which HitlabParityTests would show.
  static func jsPow(_ x: Double, _ y: Double) -> Double { pow(x, y) }
}

/// The time each frame is given for HITLAB: when it arrived, but no sooner than nine tenths of a frame after the
/// one before, the length of a frame being followed as the average time between arrivals. Bluetooth notifications
/// come in bursts, while the drum takes its frames at a steady pace. createFrameClock of drum-sensor.js and
/// FrameClock of the Android module, the same arithmetic. Times in milliseconds.
final class FrameClock {
  private static let frameMs = 10.3, follow = 0.05, gapMax = 80.0, spacing = 0.9
  private var last: Double?
  private var arrived = 0.0
  private var period = FrameClock.frameMs

  func reset() {
    last = nil
    arrived = 0
    period = FrameClock.frameMs
  }

  func at(_ time: Double) -> Double {
    guard let before = last else {
      last = time
      arrived = time
      return time
    }
    period += (Swift.min(Swift.max(time - arrived, 0), FrameClock.gapMax) - period) * FrameClock.follow
    arrived = time
    let next = Swift.max(time, before + period * FrameClock.spacing)
    last = next
    return next
  }
}
