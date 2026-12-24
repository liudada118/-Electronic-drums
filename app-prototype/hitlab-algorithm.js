/* HITLAB 用户算法唯一入口（2026-12-08 敏感优先版）。
 * 默认 mode:"sensitive"：逐点快速上升 -> 短时找峰；不要求回落，单点可触发。
 * mode:"adaptive" 保留12月4日固定核心短窗回落实验版，便于逐条兼容对照。
 * 持压背景、恢复保护、启动已有接触锁独立维护；不再以总压力涨幅70决定击打。
 * mode:"legacy"：保留 efc0a49 短窗总和增量行为，仅作对照，不是验证过的真值。
 * 所有参数仍是可调工程初值；没有独立轻碰/慢压标签，不能保证区分物理动作。
 * 敏感优先允许快速按压起始也输出，接受额外轻碰风险；诊断不是动作真值。
 * 原始数据不改变、不平滑；流末未达到找峰时限的候选不补造后续帧。
 */
(function (root, factory) {
  'use strict';
  var protocol = root && root.HitProtocol;
  if (!protocol && typeof require === 'function') { try { protocol = require('./protocol.js'); } catch (_) { protocol = null; } }
  var api = factory(protocol);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HitUserAlgorithm = api;
})(typeof window !== 'undefined' ? window : globalThis, function (P) {
  'use strict';
  var ROWS = 22, COLS = 32, CELLS = ROWS * COLS;
  var NAMES = ['碎镲', '高通', '叮镲', '军鼓', '中通', '踩镲', '底鼓', '低通'];
  var LEGACY_DEFAULTS = Object.freeze({
    riseDelta: 70,        // 触发：压力和相对前 riseFrames 帧内最低点的涨幅 ≥ 该值（旧版短窗增量；70未经动作真值验证）
    riseFrames: 2,        // 计算涨幅的回看帧数（2 帧约 21 ms）；慢慢压下去涨幅小，不会触发
    riseRatio: 0.5,       // 相对斜率：涨幅还需 ≥ 原有压力 × 该值（从 0 起步的击打不受影响；挡住常驻大压力的分裂/合并跳变）
    onSum: 0,             // 可选的绝对下限：峰值压力和低于它不触发（0 = 不用）；同时是力度换算的起点
    offSum: 20,           // 低于该值视为释放
    releaseFrames: 4,     // 连续释放帧数后，接触点才算结束（可输出 release 事件、清理轨迹）；再次击打靠“再次上升”触发，不必等释放
    peakWaitFrames: 2,    // 过阈值后最多再等几帧找峰值（约 21 ms）；读数回落 20% 时提前输出
    minRetriggerMs: 70,   // 同一位置两次击打的最短间隔；数据中尖峰掉零后的弹回都在起点后 31–41 ms，双击最短 154 ms
    matchRadius: 3,       // 跨帧认作同一接触点的最大质心距离（格）
    zoneMaxDistance: 4,   // 模块外的斑点归入该距离内的最近模块；更远则 zone=-1
    fullScaleSum: 1800,   // 力度 100 对应的峰值压力和（2026-12-07 两段实测 168 次击打：中位 161、p90 591、最大 1520）
    velocityCurve: 0.7,   // 力度曲线指数：<1 让轻击力度值更高
    emitRelease: false,   // true 时额外输出 release 事件（含接触时长），用于观察按住
    startupFrames: 3      // 旧版仅预填历史；不具备严格先释放锁，保留行为用于对照
  });

  // 每个点位所属模块，以及模块外点位到最近模块点的距离（只算一次）。
  var zoneOf = new Int8Array(CELLS).fill(-1), nearZone = new Int8Array(CELLS).fill(-1), nearDist = new Float32Array(CELLS).fill(Infinity);
  if (P && P.ZONE_CELLS) {
    for (var z = 0; z < P.ZONE_CELLS.length; z += 1) for (var k = 0; k < P.ZONE_CELLS[z].length; k += 1) zoneOf[P.ZONE_CELLS[z][k]] = z;
    for (var c = 0; c < CELLS; c += 1) {
      if (zoneOf[c] >= 0) { nearZone[c] = zoneOf[c]; nearDist[c] = 0; continue; }
      var r0 = Math.floor(c / COLS), c0 = c % COLS;
      for (var o = 0; o < CELLS; o += 1) {
        if (zoneOf[o] < 0) continue;
        var d = Math.hypot(Math.floor(o / COLS) - r0, (o % COLS) - c0);
        if (d < nearDist[c]) { nearDist[c] = d; nearZone[c] = zoneOf[o]; }
      }
    }
  }

  function merge(config) {
    var out = {};
    for (var key in LEGACY_DEFAULTS) {
      var value = config && config[key];
      out[key] = typeof value === typeof LEGACY_DEFAULTS[key] && (typeof value !== 'number' || Number.isFinite(value)) ? value : LEGACY_DEFAULTS[key];
    }
    return out;
  }

  // 8 邻域连通斑点。
  var label = new Int32Array(CELLS), stack = new Int32Array(CELLS);
  function blobs(cells) {
    label.fill(0);
    var list = [], next = 0;
    for (var start = 0; start < CELLS; start += 1) {
      if (!cells[start] || label[start]) continue;
      next += 1;
      var top = 0, sum = 0, max = 0, wy = 0, wx = 0, members = [];
      stack[top++] = start; label[start] = next;
      while (top) {
        var cell = stack[--top], v = cells[cell], row = Math.floor(cell / COLS), col = cell % COLS;
        sum += v; if (v > max) max = v; wy += row * v; wx += col * v; members.push(cell);
        for (var dr = -1; dr <= 1; dr += 1) for (var dc = -1; dc <= 1; dc += 1) {
          var rr = row + dr, cc = col + dc;
          if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
          var n = rr * COLS + cc;
          if (cells[n] && !label[n]) { label[n] = next; stack[top++] = n; }
        }
      }
      list.push({ sum: sum, max: max, y: wy / sum, x: wx / sum, cells: members });
    }
    return list;
  }

  function zoneFor(cellList, cells, maxDistance) {
    var weight = [0, 0, 0, 0, 0, 0, 0, 0], best = -1, bestWeight = 0;
    for (var i = 0; i < cellList.length; i += 1) {
      var cell = cellList[i], zone = nearDist[cell] <= maxDistance ? nearZone[cell] : -1;
      if (zone >= 0) weight[zone] += cells[cell];
    }
    for (var zz = 0; zz < 8; zz += 1) if (weight[zz] > bestWeight) { bestWeight = weight[zz]; best = zz; }
    return best;
  }
  function round1(value) { return Math.round(value * 10) / 10; }

  function createLegacyAlgorithm(initialConfig) {
    var cfg = merge(initialConfig), tracks = [], hitCount = 0, seen = 0;

    function velocity(peak) {
      var span = Math.max(1, cfg.fullScaleSum - cfg.onSum), x = Math.min(1, Math.max(0, (peak - cfg.onSum) / span));
      return Math.max(1, Math.min(100, Math.round(100 * Math.pow(x, cfg.velocityCurve))));
    }
    function emitHit(tk, time, index, out) {
      hitCount += 1; tk.lastHit = tk.onset;
      out.push({
        type: 'hit', id: hitCount, zone: tk.zone, module: tk.zone >= 0 ? NAMES[tk.zone] : '未分区',
        velocity: velocity(tk.peak), peakSum: tk.peak, peakCell: tk.peakCell, row: round1(tk.y), col: round1(tk.x),
        onsetMs: round1(tk.onset), latencyMs: round1(time - tk.onset), frame: index
      });
    }

    return {
      configure: function (nextConfig) { cfg = merge(nextConfig); },
      reset: function () { tracks = []; hitCount = 0; seen = 0; },
      process: function (frame, context) {
        if (context && context.config) cfg = merge(context.config);
        var cells = frame.cells, time = frame.time, out = [], startup = seen < cfg.startupFrames;
        seen += 1;
        var found = blobs(cells), taken = new Uint8Array(found.length);

        // 1. 斑点分配给已有接触点：质心距离 ≤ matchRadius；同一接触点的碎片合并。
        for (var t = 0; t < tracks.length; t += 1) {
          var tr = tracks[t], sum = 0, max = 0, wy = 0, wx = 0, members = [];
          for (var b = 0; b < found.length; b += 1) {
            if (taken[b] || Math.hypot(found[b].y - tr.y, found[b].x - tr.x) > cfg.matchRadius) continue;
            taken[b] = 1; sum += found[b].sum; if (found[b].max > max) max = found[b].max;
            wy += found[b].y * found[b].sum; wx += found[b].x * found[b].sum; members = members.concat(found[b].cells);
          }
          tr.sum = sum; tr.max = max;
          if (sum > 0) { tr.y = wy / sum; tr.x = wx / sum; tr.cells = members; tr.missing = 0; } else tr.missing += 1;
        }
        // 2. 新出现的斑点建立接触点。
        for (var nb = 0; nb < found.length; nb += 1) {
          if (taken[nb]) continue;
          tracks.push({ y: found[nb].y, x: found[nb].x, sum: found[nb].sum, max: found[nb].max, cells: found[nb].cells,
            hist: startup ? [found[nb].sum, found[nb].sum, found[nb].sum] : [0, 0, 0], state: startup ? 'held' : 'idle', low: 0, missing: 0, lastHit: -Infinity, onset: 0, peak: 0, peakCell: 0, wait: 0, zone: -1 });
        }
        // 3. 状态机：任何非 rising 状态下，压力和“相对前几帧最低点涨幅 ≥ riseDelta”即触发 → rising（等峰值）→ 输出 → held。
        for (var i = 0; i < tracks.length; i += 1) {
          var tk = tracks[i], base = Infinity;
          for (var q = Math.max(0, tk.hist.length - cfg.riseFrames); q < tk.hist.length; q += 1) if (tk.hist[q] < base) base = tk.hist[q];
          var rise = tk.sum - base;
          if (tk.state !== 'rising') {
            if (rise >= cfg.riseDelta && rise >= cfg.riseRatio * base && tk.sum >= cfg.onSum && time - tk.lastHit >= cfg.minRetriggerMs) {
              tk.state = 'rising'; tk.onset = time; tk.peak = tk.sum; tk.peakCell = tk.max; tk.wait = 0;
              tk.zone = zoneFor(tk.cells, cells, cfg.zoneMaxDistance);
            } else if (tk.state === 'held') {
              if (tk.sum < cfg.offSum) {
                tk.low += 1;
                if (tk.low >= cfg.releaseFrames) {
                  tk.state = 'idle';
                  if (cfg.emitRelease) out.push({ type: 'release', zone: tk.zone, module: tk.zone >= 0 ? NAMES[tk.zone] : '未分区', contactMs: Math.round(time - tk.onset), frame: frame.index });
                }
              } else tk.low = 0;
            }
          } else {
            if (tk.sum > tk.peak) { tk.peak = tk.sum; tk.zone = zoneFor(tk.cells, cells, cfg.zoneMaxDistance); }
            if (tk.max > tk.peakCell) tk.peakCell = tk.max;
            tk.wait += 1;
            if (tk.sum < tk.peak * 0.8 || tk.wait >= cfg.peakWaitFrames) { emitHit(tk, time, frame.index, out); tk.state = 'held'; tk.low = 0; }
          }
          tk.hist.push(tk.sum); if (tk.hist.length > 8) tk.hist.shift();
        }
        // 4. 清理已释放、连续无斑点且过了重复触发保护期的接触点。
        tracks = tracks.filter(function (tk) {
          return !(tk.state === 'idle' && tk.missing > cfg.releaseFrames && time - tk.lastHit >= cfg.minRetriggerMs);
        });
        return out;
      }
    };
  }
  // 实验版：这些是工程初值，不是已经标注验证的物理击打分界。
  var DEFAULTS = Object.freeze({
    mode: 'adaptive',
    quantizationSteps: 2,     // 逐点速率的最低保护：约两个ADC字节级步长/典型帧时间；不是总压力门槛
    noiseMultiplier: 6,       // 逐点背景绝对变化率的截尾EWMA倍数
    noiseTauMs: 250,
    confirmMs: 40,           // 必须在此窗内看到冲击后的回落，否则保持“不确定”
    dropRatio: 0.08,          // 固定核心点相对冲击增量至少回落此比例
    corePoints: 3,            // 候选开始时锁定最多几个强点；不会随当前非零点数改变分母
    retriggerRatio: 0.25,     // 持压时须超过近期背景；不能只从局部低谷恢复
    recoveryMs: 180,          // 明显下降后背景暂不向下追随
    backgroundTauMs: 250,
    releaseMs: 40,            // 连续全零的时间；不再用总和<20来抹掉弱接触
    minRetriggerMs: 60,
    matchRadius: 3,
    zoneMaxDistance: 4,
    fullScaleIncrement: 1800,  // 力度按相对背景的正增量标定，不是识别门槛
    velocityCurve: 0.7,
    startupFrames: 3,
    maxFrameGapMs: 80,
    emitRelease: false,
    emitDiagnostics: false
  });
  var LIMITS = {
    quantizationSteps: [1, 32], noiseMultiplier: [1, 30], noiseTauMs: [20, 5000],
    confirmMs: [1, 150], dropRatio: [0.01, 1], corePoints: [1, 16], retriggerRatio: [0, 3],
    recoveryMs: [0, 3000], backgroundTauMs: [20, 5000], releaseMs: [0, 1000],
    minRetriggerMs: [0, 1000], matchRadius: [0.1, 10], zoneMaxDistance: [0, 20],
    fullScaleIncrement: [1, 10000], velocityCurve: [0.1, 3], startupFrames: [0, 100], maxFrameGapMs: [20, 1000]
  };
  function adaptiveConfig(config) {
    var out = {};
    for (var key in DEFAULTS) {
      var value = config && config[key], def = DEFAULTS[key];
      out[key] = typeof value === typeof def && (typeof value !== 'number' || Number.isFinite(value)) ? value : def;
      if (LIMITS[key]) out[key] = Math.max(LIMITS[key][0], Math.min(LIMITS[key][1], out[key]));
    }
    out.corePoints = Math.round(out.corePoints); out.startupFrames = Math.round(out.startupFrames);
    out.mode = 'adaptive'; return out;
  }
  function strongest(members, cells, count) {
    return members.slice().sort(function (a, b) { return cells[b] - cells[a] || a - b; }).slice(0, count);
  }
  function meanAt(values, members) {
    var sum = 0; for (var i = 0; i < members.length; i += 1) sum += values[members[i]];
    return members.length ? sum / members.length : 0;
  }
  function createAdaptiveAlgorithm(initialConfig) {
    var cfg = adaptiveConfig(initialConfig), tracks = [], seen = 0, count = 0;
    var previous = new Uint8Array(CELLS), previousTime = null, typicalMs = 10.3;
    var noise = new Float64Array(CELLS), background = new Float64Array(CELLS), recoveryUntil = new Float64Array(CELLS);

    function clear() {
      tracks = []; seen = 0; count = 0; previous.fill(0); previousTime = null; typicalMs = 10.3;
      noise.fill(0); background.fill(0); recoveryUntil.fill(0);
    }
    function diagnostic(out, reason, tk, time, extra) {
      if (!cfg.emitDiagnostics) return;
      out.push(Object.assign({ type: 'diagnostic', reason: reason, timeMs: round1(time), row: round1(tk.y), col: round1(tk.x) }, extra || {}));
    }
    function emit(tk, p, time, index, cells, out) {
      count += 1; tk.lastHit = p.onset; tk.hasHit = true; tk.zone = p.zone;
      var level = Math.min(1, Math.max(0, p.increment / cfg.fullScaleIncrement));
      out.push({
        type: 'hit', id: count, zone: p.zone, module: p.zone >= 0 ? NAMES[p.zone] : '未分区',
        velocity: Math.max(1, Math.min(100, Math.round(100 * Math.pow(level, cfg.velocityCurve)))),
        peakSum: p.peakSum, peakCell: p.peakCell, impulseSum: round1(p.increment), activePoints: p.peakPoints,
        row: round1(p.y), col: round1(p.x), onsetMs: round1(p.onset), latencyMs: round1(time - p.onset), frame: index,
        evidence: { coreRate: round1(p.rate), thresholdRate: round1(p.threshold), coreRise: round1(p.peakCore - p.baseCore),
          areaDelta: p.areaDelta, confirmation: 'short-window-fall', status: 'experimental-waveform-only' }
      });
    }
    function positiveIncrement(tk, baseline, cells) {
      var increment = 0;
      for (var k = 0; k < tk.cells.length; k += 1) {
        var cell = tk.cells[k]; increment += Math.max(0, cells[cell] - baseline[cell]);
      }
      return increment;
    }
    function peakSnapshot(tk, pending, cells) {
      pending.peakSum = tk.sum; pending.peakCell = Math.max(pending.peakCell, tk.max); pending.peakPoints = tk.cells.length;
      pending.zone = zoneFor(tk.cells, cells, cfg.zoneMaxDistance); pending.y = tk.y; pending.x = tk.x;
      pending.increment = Math.max(pending.increment, positiveIncrement(tk, pending.baseline, cells));
    }
    return {
      configure: function (next) { cfg = adaptiveConfig(next); },
      reset: clear,
      process: function (frame, context) {
        if (context && context.config) cfg = adaptiveConfig(context.config);
        if (!frame.cells || frame.cells.length !== CELLS || !Number.isFinite(frame.time)) throw new TypeError('算法需要704个点与有限的毫秒时间戳');
        var cells = frame.cells, time = frame.time, out = [], first = previousTime === null, discontinuity = false;
        var dt = first ? typicalMs : time - previousTime;
        if (!first && (dt <= 0 || dt > cfg.maxFrameGapMs)) {
          // 不补造斜率。时间断点后重新启动布防，已有压力先释放。
          clear(); first = true; discontinuity = true; dt = typicalMs;
          if (cfg.emitDiagnostics) out.push({ type: 'diagnostic', reason: 'time-discontinuity', timeMs: round1(time) });
        }
        if (!first) typicalMs += 0.1 * (dt - typicalMs);
        var quantumRate = cfg.quantizationSteps * 1000 / typicalMs;
        var startup = discontinuity || seen < cfg.startupFrames; seen += 1;
        var found = blobs(cells), assignments = found.map(function () { return -1; });
        var pairs = [], primary = new Uint8Array(tracks.length), claimed = new Uint8Array(found.length);
        // 成员重叠优先于质心：面积扩大不能凭质心越界丢掉启动锁。
        for (var b = 0; b < found.length; b += 1) {
          for (var t = 0; t < tracks.length; t += 1) {
            var overlap = 0;
            for (var m = 0; m < found[b].cells.length; m += 1) if (tracks[t].cells.indexOf(found[b].cells[m]) >= 0) overlap += 1;
            var distance = Math.hypot(found[b].y - tracks[t].y, found[b].x - tracks[t].x);
            if (overlap > 0 || distance <= cfg.matchRadius) pairs.push({ blob: b, track: t, overlap: overlap, distance: distance });
          }
        }
        pairs.sort(function (a, b) { return b.overlap - a.overlap || a.distance - b.distance || a.track - b.track || a.blob - b.blob; });
        for (var pairIndex = 0; pairIndex < pairs.length; pairIndex += 1) {
          var pair = pairs[pairIndex];
          if (claimed[pair.blob] || primary[pair.track]) continue;
          assignments[pair.blob] = pair.track; claimed[pair.blob] = 1; primary[pair.track] = 1;
        }
        // 只有确实与原成员重叠的碎片才可并入同轨迹；距离近的新斑点保留独立身份。
        for (var fragment = 0; fragment < pairs.length; fragment += 1) {
          var fragmentPair = pairs[fragment];
          if (!claimed[fragmentPair.blob] && fragmentPair.overlap > 0) {
            assignments[fragmentPair.blob] = fragmentPair.track; claimed[fragmentPair.blob] = 1;
          }
        }
        for (var ti = 0; ti < tracks.length; ti += 1) {
          var tr = tracks[ti]; tr.previousSum = tr.sum; tr.previousPoints = tr.sum ? tr.cells.length : 0;
          tr.sum = 0; tr.max = 0; tr.nextCells = []; tr.wy = 0; tr.wx = 0;
        }
        for (var bi = 0; bi < found.length; bi += 1) {
          var blob = found[bi], target = assignments[bi];
          if (target < 0) {
            target = tracks.length;
            tracks.push({ y: blob.y, x: blob.x, sum: 0, max: 0, cells: [], previousSum: 0, previousPoints: 0,
              nextCells: [], wy: 0, wx: 0, anchors: strongest(blob.cells, cells, cfg.corePoints),
              armed: !startup, fresh: true, pending: null, zeroSince: null, lastHit: -Infinity,
              lastSeen: time, contactStart: time, hasHit: false });
          }
          var dst = tracks[target]; dst.sum += blob.sum; dst.max = Math.max(dst.max, blob.max);
          dst.nextCells = dst.nextCells.concat(blob.cells); dst.wy += blob.y * blob.sum; dst.wx += blob.x * blob.sum;
        }
        for (var i = 0; i < tracks.length; i += 1) {
          var tk = tracks[i];
          if (tk.sum > 0) {
            if (tk.fresh && tk.previousSum === 0) tk.contactStart = time;
            tk.cells = tk.nextCells; tk.y = tk.wy / tk.sum; tk.x = tk.wx / tk.sum; tk.lastSeen = time;
            tk.zeroSince = null;
            if (tk.fresh && !tk.pending) tk.anchors = strongest(tk.cells, cells, cfg.corePoints);
          } else if (tk.zeroSince === null) tk.zeroSince = time;
          var core = meanAt(cells, tk.anchors), prevCore = meanAt(previous, tk.anchors);
          var rate = (core - prevCore) * 1000 / dt;
          var threshold = Math.max(quantumRate, cfg.noiseMultiplier * meanAt(noise, tk.anchors));
          var ref = tk.fresh ? prevCore : meanAt(background, tk.anchors);
          var margin = Math.max(cfg.quantizationSteps, ref * cfg.retriggerRatio);
          var pending = tk.pending;
          if (pending) {
            var pendingCore = meanAt(cells, pending.anchors);
            if (pendingCore > pending.peakCore) pending.peakCore = pendingCore;
            pending.increment = Math.max(pending.increment, positiveIncrement(tk, pending.baseline, cells));
            pending.peakCell = Math.max(pending.peakCell, tk.max);
            if (tk.sum > pending.peakSum) peakSnapshot(tk, pending, cells);
            var drop = pending.peakCore - pendingCore;
            var requiredDrop = Math.max(cfg.quantizationSteps / pending.anchors.length, cfg.dropRatio * (pending.peakCore - pending.baseCore));
            var inWindow = time - pending.onset <= cfg.confirmMs;
            if (inWindow && rate < 0 && drop >= requiredDrop && tk.sum < pending.peakSum) {
              emit(tk, pending, time, frame.index, cells, out); tk.pending = null;
            } else if (!inWindow) {
              diagnostic(out, 'unconfirmed-contact', tk, time, { onsetMs: round1(pending.onset), peakSum: pending.peakSum, coreRate: round1(pending.rate) });
              tk.pending = null;
            }
          } else if (tk.armed && !startup && tk.sum > 0 && rate > threshold && time - tk.lastHit >= cfg.minRetriggerMs) {
            // 已接触时只看锁定的原受力点；面积增长不会改变核心点分母。
            var enoughExcursion = tk.fresh || core - ref > margin;
            if (enoughExcursion) {
              var baseline = new Float64Array(CELLS);
              baseline.set(tk.fresh ? previous : background);
              pending = { onset: time, anchors: tk.anchors.slice(), baseCore: ref, peakCore: core,
                rate: rate, threshold: threshold, baseline: baseline, increment: 0,
                peakSum: 0, peakCell: 0, peakPoints: 0, areaDelta: tk.cells.length - tk.previousPoints };
              peakSnapshot(tk, pending, cells); tk.pending = pending; tk.fresh = false;
              diagnostic(out, 'pending-impulse', tk, time, { coreRate: round1(rate), thresholdRate: round1(threshold), activePoints: tk.cells.length });
            } else diagnostic(out, 'recovery-or-background', tk, time, { coreRate: round1(rate), core: round1(core), reference: round1(ref) });
          } else if (tk.armed && tk.previousSum > 0 && tk.cells.length > tk.previousPoints && tk.sum > tk.previousSum && rate <= threshold) {
            diagnostic(out, 'area-expansion-only', tk, time, { activePoints: tk.cells.length, coreRate: round1(rate) });
          }
          if (tk.sum === 0 && tk.zeroSince !== null && time - tk.zeroSince >= cfg.releaseMs) {
            if (!tk.armed) diagnostic(out, 'startup-rearmed-after-release', tk, time);
            tk.armed = true; tk.fresh = true;
            if (tk.hasHit && cfg.emitRelease) {
              out.push({ type: 'release', zone: tk.zone, module: tk.zone >= 0 ? NAMES[tk.zone] : '未分区', contactMs: Math.round(time - tk.contactStart), frame: frame.index });
            }
            tk.hasHit = false;
          }
          // “首次接触”与“首次达到候选”不是同一状态：即使没有候选也立即锁定核心。
          if (tk.sum > 0) tk.fresh = false;
        }
        // 背景只在速率较小时慢慢向下追随；下降后的恢复不把低谷当新基线。
        var noiseAlpha = 1 - Math.exp(-dt / cfg.noiseTauMs), bgAlpha = 1 - Math.exp(-dt / cfg.backgroundTauMs);
        for (var c = 0; c < CELLS; c += 1) {
          var cellRate = first ? 0 : (cells[c] - previous[c]) * 1000 / dt;
          var cellThreshold = Math.max(quantumRate, cfg.noiseMultiplier * noise[c]);
          if (cellRate < -cellThreshold) recoveryUntil[c] = time + cfg.recoveryMs;
          if (cells[c] >= background[c]) background[c] = cells[c];
          else if (time >= recoveryUntil[c] && Math.abs(cellRate) <= cellThreshold) background[c] += bgAlpha * (cells[c] - background[c]);
          // 截尾更新：大冲击不能一步把背景噪声抬到冲击本身。
          var clippedRate = Math.min(Math.abs(cellRate), 3 * Math.max(noise[c], quantumRate));
          noise[c] += noiseAlpha * (clippedRate - noise[c]);
        }
        tracks = tracks.filter(function (tk) {
          return tk.sum > 0 || tk.pending || !tk.fresh || time - tk.lastSeen < Math.max(cfg.releaseMs, cfg.minRetriggerMs);
        });
        previous.set(cells); previousTime = time;
        return out;
      }
    };
  }

  // 敏感优先的工程初值：点数只作为证据，没有最少受力点或总和70门槛。
  // 力度 1–100（0 不输出）：100 × (增量 / 1800)^0.7，取整；1800 以上按 100 计。逆算：增量 = 1800 × (力度/100)^(1/0.7)。
  // 1800 留出余量：实测最重一击 1520 落在 89，更重的敲击仍能继续变响。
  var SENSITIVE_DEFAULTS = Object.freeze({
    mode: 'sensitive', quantizationSteps: 2, noiseMultiplier: 3, noiseTauMs: 250,
    corePoints: 3, peakWindowMs: 30, maxPeakWindowMs: 60, windowSlackMs: 2,
    retriggerRatio: 0.08, recoveryMs: 100, backgroundTauMs: 250,
    releaseMs: 20, minRetriggerMs: 30, matchRadius: 3, zoneMaxDistance: 4,
    fullScaleIncrement: 1800, velocityCurve: 0.7, startupFrames: 3,
    maxFrameGapMs: 80, emitRelease: false, emitDiagnostics: false
  });
  function sensitiveConfig(config) {
    var out = {};
    for (var key in SENSITIVE_DEFAULTS) {
      var value = config && config[key], def = SENSITIVE_DEFAULTS[key];
      out[key] = typeof value === typeof def && (typeof value !== 'number' || Number.isFinite(value)) ? value : def;
      var limit = key === 'peakWindowMs' ? [1, 100] : key === 'maxPeakWindowMs' ? [1, 150]
        : key === 'windowSlackMs' ? [0, 10] : LIMITS[key];
      if (limit) out[key] = Math.max(limit[0], Math.min(limit[1], out[key]));
    }
    out.corePoints = Math.round(out.corePoints); out.startupFrames = Math.round(out.startupFrames);
    out.maxPeakWindowMs = Math.max(out.peakWindowMs, out.maxPeakWindowMs);
    out.mode = 'sensitive'; return out;
  }
  function createSensitiveAlgorithm(initialConfig) {
    var cfg = sensitiveConfig(initialConfig), tracks = [], seen = 0, count = 0;
    var previous = new Uint8Array(CELLS), previousTime = null, typicalMs = 10.3;
    var noise = new Float64Array(CELLS), background = new Float64Array(CELLS), recoveryUntil = new Float64Array(CELLS);
    function clear() {
      tracks = []; seen = 0; count = 0; previous.fill(0); previousTime = null; typicalMs = 10.3;
      noise.fill(0); background.fill(0); recoveryUntil.fill(0);
    }
    function diagnostic(out, reason, tk, time, extra) {
      if (cfg.emitDiagnostics) out.push(Object.assign({ type: 'diagnostic', reason: reason, timeMs: round1(time),
        row: round1(tk.y), col: round1(tk.x) }, extra || {}));
    }
    function increment(tk, baseline, cells) {
      var sum = 0, points = 0;
      for (var i = 0; i < tk.cells.length; i += 1) {
        var cell = tk.cells[i], delta = Math.max(0, cells[cell] - baseline[cell]);
        sum += delta; if (delta >= cfg.quantizationSteps) points += 1;
      }
      return { sum: sum, points: points };
    }
    function snapshot(tk, p, cells) {
      var delta = increment(tk, p.baseline, cells);
      if (tk.sum > p.peakSum) {
        p.peakSum = tk.sum; p.peakPoints = tk.cells.length;
        p.zone = zoneFor(tk.cells, cells, cfg.zoneMaxDistance); p.y = tk.y; p.x = tk.x;
        p.support = tk.cells.slice();
      }
      p.peakCell = Math.max(p.peakCell, tk.max);
      p.increment = Math.max(p.increment, delta.sum); p.effectivePoints = Math.max(p.effectivePoints, delta.points);
      return delta.sum;
    }
    function emit(tk, p, time, index, out, expired) {
      count += 1; tk.lastHit = p.attackOnset; tk.hasHit = true; tk.zone = p.zone;
      // 消费的是实际贡献上升证据的物理点；其他点下降不能让同点连续主升重复触发。
      if (!expired || !p.fallSeen) {
        for (var b = 0; b < p.riseCells.length; b += 1) {
          var cell = p.riseCells[b];
          if (cellsAtCurrent[cell] > 0 && tk.busyCells.indexOf(cell) < 0) tk.busyCells.push(cell);
          delete tk.busyQuiet[cell];
        }
      }
      tk.support = p.support.slice();
      var level = Math.min(1, Math.max(0, p.increment / cfg.fullScaleIncrement));
      out.push({ type: 'hit', id: count, zone: p.zone, module: p.zone >= 0 ? NAMES[p.zone] : '未分区',
        velocity: Math.max(1, Math.min(100, Math.round(100 * Math.pow(level, cfg.velocityCurve)))),
        peakSum: p.peakSum, peakCell: p.peakCell, impulseSum: round1(p.increment), activePoints: p.peakPoints,
        row: round1(p.y), col: round1(p.x), onsetMs: round1(p.attackOnset), latencyMs: round1(time - p.attackOnset), frame: index,
        evidence: { coreRate: round1(p.rate), thresholdRate: round1(p.threshold), risingPoints: p.risingPoints,
          effectivePoints: p.effectivePoints, precursorOnsetMs: round1(p.start), mergedAttacks: p.merged,
          confirmation: 'rise-peak-window', status: 'sensitive-experimental-no-ground-truth' } });
    }
    var cellsAtCurrent = previous;
    return {
      configure: function (next) { cfg = sensitiveConfig(next); }, reset: clear,
      process: function (frame, context) {
        if (context && context.config) cfg = sensitiveConfig(context.config);
        if (!frame.cells || frame.cells.length !== CELLS || !Number.isFinite(frame.time)) throw new TypeError('算法需要704个点与有限的毫秒时间戳');
        var cells = frame.cells, time = frame.time, out = [], first = previousTime === null, discontinuity = false;
        cellsAtCurrent = cells;
        var dt = first ? typicalMs : time - previousTime;
        if (!first && (dt <= 0 || dt > cfg.maxFrameGapMs)) {
          clear(); first = true; discontinuity = true; dt = typicalMs;
          if (cfg.emitDiagnostics) out.push({ type: 'diagnostic', reason: 'time-discontinuity', timeMs: round1(time) });
        }
        if (!first) typicalMs += 0.1 * (dt - typicalMs);
        var quantumRate = cfg.quantizationSteps * 1000 / typicalMs;
        var startup = discontinuity || seen < cfg.startupFrames; seen += 1;
        var found = blobs(cells), assignments = found.map(function () { return -1; });
        var pairs = [], primary = new Uint8Array(tracks.length), claimed = new Uint8Array(found.length);
        for (var b = 0; b < found.length; b += 1) {
          for (var t = 0; t < tracks.length; t += 1) {
            var overlap = 0;
            for (var m = 0; m < found[b].cells.length; m += 1) if (tracks[t].cells.indexOf(found[b].cells[m]) >= 0) overlap += 1;
            var distance = Math.hypot(found[b].y - tracks[t].y, found[b].x - tracks[t].x);
            if (overlap > 0 || distance <= cfg.matchRadius) pairs.push({ blob: b, track: t, overlap: overlap, distance: distance });
          }
        }
        pairs.sort(function (a, b) { return b.overlap - a.overlap || a.distance - b.distance || a.track - b.track; });
        for (var pi = 0; pi < pairs.length; pi += 1) {
          var pair = pairs[pi];
          if (claimed[pair.blob] || primary[pair.track]) continue;
          assignments[pair.blob] = pair.track; claimed[pair.blob] = 1; primary[pair.track] = 1;
        }
        for (var fi = 0; fi < pairs.length; fi += 1) {
          var fragment = pairs[fi];
          if (!claimed[fragment.blob] && fragment.overlap > 0) { assignments[fragment.blob] = fragment.track; claimed[fragment.blob] = 1; }
        }
        for (var ti = 0; ti < tracks.length; ti += 1) {
          var tr = tracks[ti]; tr.previousSum = tr.sum; tr.previousPoints = tr.sum ? tr.cells.length : 0;
          tr.sum = 0; tr.max = 0; tr.nextCells = []; tr.wy = 0; tr.wx = 0;
        }
        for (var bi = 0; bi < found.length; bi += 1) {
          var blob = found[bi], target = assignments[bi];
          if (target < 0) {
            target = tracks.length;
            tracks.push({ y: blob.y, x: blob.x, sum: 0, max: 0, cells: [], previousSum: 0, previousPoints: 0,
              nextCells: [], wy: 0, wx: 0, anchors: strongest(blob.cells, cells, cfg.corePoints),
              support: blob.cells.slice(), armed: !startup, fresh: true, pending: null, zeroSince: null,
              lastHit: -Infinity, lastSeen: time, contactStart: time, hasHit: false, busyCells: [], busyQuiet: {} });
          }
          var dst = tracks[target]; dst.sum += blob.sum; dst.max = Math.max(dst.max, blob.max);
          dst.nextCells = dst.nextCells.concat(blob.cells); dst.wy += blob.y * blob.sum; dst.wx += blob.x * blob.sum;
        }
        for (var i = 0; i < tracks.length; i += 1) {
          var tk = tracks[i];
          if (tk.sum > 0) {
            if (tk.fresh && tk.previousSum === 0) tk.contactStart = time;
            tk.cells = tk.nextCells; tk.y = tk.wy / tk.sum; tk.x = tk.wx / tk.sum; tk.lastSeen = time; tk.zeroSince = null;
            if (tk.fresh && !tk.pending) { tk.anchors = strongest(tk.cells, cells, cfg.corePoints); tk.support = tk.cells.slice(); }
          } else if (tk.zeroSince === null) tk.zeroSince = time;
          tk.busyCells = tk.busyCells.filter(function (cell) {
            if (cells[cell] < previous[cell] || cells[cell] === 0 || tk.cells.indexOf(cell) < 0) {
              delete tk.busyQuiet[cell]; return false;
            }
            if (cells[cell] === previous[cell]) {
              if (tk.busyQuiet[cell] === undefined) tk.busyQuiet[cell] = time;
              if (time - tk.busyQuiet[cell] >= cfg.releaseMs) { delete tk.busyQuiet[cell]; return false; }
            } else delete tk.busyQuiet[cell];
            return true;
          });
          // 只允许有限的采样抖动余量；窗外帧先结算旧候选，再独立检查当前上升。
          var p = tk.pending;
          if (p && time > Math.min(p.attackOnset + cfg.peakWindowMs, p.start + cfg.maxPeakWindowMs) + cfg.windowSlackMs) {
            emit(tk, p, time, frame.index, out, true); tk.pending = null;
          }
          // 在同物理点比较；允许一个点提供上升证据，不用多点平均稀释轻击。
          // 再触发用最近峰值的全部受力点，不把衰减尾部新出现的微点当独立冲击。
          var eligible = tk.fresh ? tk.anchors : tk.support;
          var bestRate = -Infinity, bestThreshold = quantumRate, risingPoints = 0, excursion = false, riseCells = [];
          for (var k = 0; k < eligible.length; k += 1) {
            var cell = eligible[k];
            if (tk.cells.indexOf(cell) < 0 || (!tk.pending && tk.busyCells.indexOf(cell) >= 0)) continue;
            var rate = (cells[cell] - previous[cell]) * 1000 / dt;
            var threshold = Math.max(quantumRate, cfg.noiseMultiplier * noise[cell]);
            var ref = tk.fresh ? previous[cell] : background[cell];
            var margin = Math.max(cfg.quantizationSteps, ref * cfg.retriggerRatio);
            if (rate > threshold) {
              risingPoints += 1;
              if (tk.fresh || cells[cell] - ref > margin) {
                excursion = true;
                riseCells.push(cell);
                if (rate > bestRate) { bestRate = rate; bestThreshold = threshold; }
              }
            }
          }
          p = tk.pending;
          if (p) {
            var oldPeak = p.increment, currentIncrement = snapshot(tk, p, cells);
            for (var rc = 0; rc < riseCells.length; rc += 1) if (p.riseCells.indexOf(riseCells[rc]) < 0) p.riseCells.push(riseCells[rc]);
            // 小前触/短掉零后出现更强主上升：合并且重新计短找峰，不让前触占用不应期。
            if (p.fallSeen && excursion && currentIncrement > oldPeak + cfg.quantizationSteps && time - p.start < cfg.maxPeakWindowMs) {
              p.attackOnset = time; p.rate = bestRate; p.threshold = bestThreshold; p.risingPoints = risingPoints;
              p.merged += 1; p.fallSeen = false;
              diagnostic(out, 'merged-main-rise', tk, time, { precursorOnsetMs: round1(p.start), impulseSum: round1(currentIncrement) });
            }
            if (currentIncrement < p.increment * 0.5) p.fallSeen = true;
            if (time - p.attackOnset >= cfg.peakWindowMs || time - p.start >= cfg.maxPeakWindowMs) {
              emit(tk, p, time, frame.index, out); tk.pending = null;
            }
          } else if (tk.armed && !startup && tk.sum > 0 && excursion && time - tk.lastHit >= cfg.minRetriggerMs) {
            var baseline = new Float64Array(CELLS); baseline.set(tk.fresh ? previous : background);
            p = { start: time, attackOnset: time, baseline: baseline, rate: bestRate, threshold: bestThreshold,
              risingPoints: risingPoints, increment: 0, effectivePoints: 0, peakSum: 0, peakCell: 0,
              peakPoints: 0, merged: 0, fallSeen: false, riseCells: riseCells.slice() };
            snapshot(tk, p, cells); tk.pending = p; tk.fresh = false;
            diagnostic(out, 'pending-rise', tk, time, { coreRate: round1(bestRate), thresholdRate: round1(bestThreshold), risingPoints: risingPoints });
          } else if (tk.armed && !startup && tk.sum > 0 && risingPoints > 0 && !excursion) {
            diagnostic(out, 'recovery-or-background', tk, time, { risingPoints: risingPoints });
          } else if (tk.armed && tk.previousSum > 0 && tk.cells.length > tk.previousPoints && tk.sum > tk.previousSum && !excursion) {
            diagnostic(out, 'area-expansion-only', tk, time, { activePoints: tk.cells.length });
          }
          if (tk.sum > 0) tk.fresh = false;
          if (tk.sum === 0 && !tk.pending && tk.zeroSince !== null && time - tk.zeroSince >= cfg.releaseMs) {
            if (!tk.armed) diagnostic(out, 'startup-rearmed-after-release', tk, time);
            tk.armed = true; tk.fresh = true;
            tk.busyCells = []; tk.busyQuiet = {};
            if (tk.hasHit && cfg.emitRelease) out.push({ type: 'release', zone: tk.zone, module: tk.zone >= 0 ? NAMES[tk.zone] : '未分区',
              contactMs: Math.round(time - tk.contactStart), frame: frame.index });
            tk.hasHit = false;
          }
        }
        var noiseAlpha = 1 - Math.exp(-dt / cfg.noiseTauMs), bgAlpha = 1 - Math.exp(-dt / cfg.backgroundTauMs);
        for (var c = 0; c < CELLS; c += 1) {
          var cellRate = first ? 0 : (cells[c] - previous[c]) * 1000 / dt;
          var cellThreshold = Math.max(quantumRate, cfg.noiseMultiplier * noise[c]);
          if (cellRate < -cellThreshold) recoveryUntil[c] = time + cfg.recoveryMs;
          if (cells[c] >= background[c]) background[c] = cells[c];
          else if (time >= recoveryUntil[c] && Math.abs(cellRate) <= cellThreshold) background[c] += bgAlpha * (cells[c] - background[c]);
          var clippedRate = Math.min(Math.abs(cellRate), 3 * Math.max(noise[c], quantumRate));
          noise[c] += noiseAlpha * (clippedRate - noise[c]);
        }
        tracks = tracks.filter(function (tk) {
          return tk.sum > 0 || tk.pending || !tk.fresh || time - tk.lastSeen < Math.max(cfg.releaseMs, cfg.minRetriggerMs);
        });
        previous.set(cells); previousTime = time; return out;
      }
    };
  }

  // 切换三模式会明确重置状态；旧算法均保留显式对照。
  function createAlgorithm(initialConfig) {
    var mode, implementation;
    function select(config) {
      var nextMode = config && config.mode === 'legacy' ? 'legacy' : config && config.mode === 'adaptive' ? 'adaptive' : 'sensitive';
      if (!implementation || mode !== nextMode) {
        mode = nextMode;
        implementation = mode === 'legacy' ? createLegacyAlgorithm(config) : mode === 'adaptive' ? createAdaptiveAlgorithm(config) : createSensitiveAlgorithm(config);
      } else implementation.configure(config);
    }
    select(initialConfig);
    return {
      configure: select,
      reset: function () { implementation.reset(); },
      process: function (frame, context) {
        if (context && context.config) select(context.config);
        return implementation.process(frame, context);
      }
    };
  }
  return Object.freeze({ createAlgorithm: createAlgorithm, DEFAULTS: SENSITIVE_DEFAULTS, ADAPTIVE_DEFAULTS: DEFAULTS,
    LEGACY_DEFAULTS: LEGACY_DEFAULTS, MODULE_NAMES: NAMES });
});
