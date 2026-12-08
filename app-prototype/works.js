/* JQTempo 我的作品: what a finished run leaves behind, and what the software teacher reads in it.
   A work is the run itself, not a sound file: every judged strike (time, pad, force, rating, how far from
   the beat) together with the bar lines of the chart, so that replaying it re-synthesises the drum sounds
   the player made in the app, with the song playing as it did during the run. Nothing of the song is stored
   here, and no audio is rendered or exported (see MUSIC-LICENSES.md).
   The records stay small: one array of five numbers per strike. build() writes them, valid() checks what
   comes back from storage, analyze() is what the teacher card says, add() keeps the newest KEEP.
   No DOM in this file: it runs in Node as well (tests/works.test.cjs). */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatWorks = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  // Lane order of the app's padInfo: a strike's pad is stored as its index in this list.
  const PADS = ['hat', 'crash', 'ride', 'tomHi', 'tomMid', 'snare', 'kick', 'tomLo'];
  const NAMES = ['perfect', 'good', 'wrong', 'extra', 'miss'];
  const RATINGS = 'pgwxm';   // the five, one letter each in a record
  const KEEP = 24;           // works kept on this device; the best run of each song stays
  const TEXT = /^[^<>]{1,120}$/;   // titles and other labels: no markup (drawn escaped as well)
  const engine = (typeof window !== 'undefined' ? window.BeatEngine : null) || (typeof globalThis !== 'undefined' ? globalThis.BeatEngine : null) || null;

  const clamped = (value, low, high) => Math.min(high, Math.max(low, value));
  const isNumber = value => typeof value === 'number' && Number.isFinite(value);
  const label = (value, fallback = '') => (typeof value === 'string' && TEXT.test(value) ? value : fallback);
  const padAt = index => (Number.isInteger(index) && index >= 0 && index < PADS.length ? PADS[index] : null);

  // One bar of a chart in seconds, or NaN when it cannot be told. A short pattern keeps neither its beat
  // length nor its bar count in the chart; the speed it was played at and the item's bar count give it.
  function barLength(chart, count, bpm) {
    if (isNumber(chart.beat) && chart.beat > 0 && Number(chart.beatsPerBar) > 0) return chart.beat * chart.beatsPerBar;
    const beats = Number(chart.beatsPerBar) > 0 ? Number(chart.beatsPerBar) : 4;
    if (isNumber(bpm) && bpm > 0) return beats * 60 / bpm;
    const duration = Number(chart.duration) || 0;
    if (Number.isInteger(count) && count > 0 && duration > 0) return duration / count;
    return NaN;
  }

  // The bar lines of a chart in milliseconds: where each bar begins, and one more time for the end of the
  // last one. Bar lengths can differ inside a song (a tempo map), so the run stores each beginning.
  function barLines(chart, count = 0, bpm = 0) {
    const duration = Math.max(0, Number(chart.duration) || 0);
    const beats = Array.isArray(chart.beatTimes) ? chart.beatTimes : [];
    const lines = [0];
    if (beats.length > 1 && engine && typeof engine.startsBar === 'function') {
      const grid = { beatTimes: beats, barBeats: chart.barBeats, beatsPerBar: chart.beatsPerBar };
      for (let index = 1; index < beats.length; index += 1) {
        if (engine.startsBar(grid, index)) lines.push(beats[index]);
      }
    } else {
      // A short pattern has even bars; without its bar count or beat length, one bar is the whole chart.
      const bar = barLength(chart, count, bpm);
      if (Number.isFinite(bar) && bar > 0) for (let t = bar; t < duration - 1e-6; t += bar) lines.push(t);
    }
    const end = Math.max(duration, lines[lines.length - 1], beats.length ? beats[beats.length - 1] : 0);
    lines.push(end);
    return lines.map(t => Math.round(t * 1000));
  }

  // A finished run (lastResult in app.js) as a record. forces: the pad strengths in the order they were
  // struck, because the judge keeps none; fallbackForce stands in for any strike without one.
  function build(run, options = {}) {
    if (!run || !run.item || !run.stats || !run.stats._chart) return null;
    const strikes = Array.isArray(run.stats._events) ? run.stats._events : [];
    const forces = Array.isArray(options.forces) ? options.forces : [];
    const fallback = isNumber(options.fallbackForce) ? clamped(options.fallbackForce, 0.05, 1) : 0.7;
    const events = [];
    let struck = 0;
    for (const strike of strikes) {
      const rating = strike && NAMES.indexOf(strike.rating) >= 0 ? RATINGS[NAMES.indexOf(strike.rating)] : '';
      const index = strike ? PADS.indexOf(strike.pad) : -1;
      if (!rating || index < 0 || !isNumber(strike.t)) continue;
      let force = fallback;
      if (rating !== 'm') { if (isNumber(forces[struck])) force = forces[struck]; struck += 1; }
      events.push([Math.round(strike.t * 1000), index, Number(clamped(force, 0.05, 1).toFixed(2)), rating,
        isNumber(strike.deltaMs) ? Math.round(clamped(strike.deltaMs, -2000, 2000)) : null]);
    }
    if (!events.length) return null;
    const chart = run.stats._chart, stats = run.stats;
    return {
      v: 1,
      id: options.id || Date.now().toString(36),
      date: options.date || new Date().toISOString(),
      itemId: label(String(run.item.id || '')),
      title: label(run.item.title, '未命名'),
      cover: label(run.item.cover || run.item.id, 'sunset'),
      lesson: run.item.lesson ? label(String(run.item.lesson)) : null,
      kind: run.item.fullTrack ? 'full' : 'pattern',
      difficulty: run.difficulty === 'normal' ? 'normal' : 'easy',
      speed: clamped(Number(run.speed) || 1, 0.1, 4),
      bpm: clamped(Math.round(Number(run.bpm) || 0), 0, 1000),
      score: clamped(Math.round(Number(stats.score) || 0), 0, 100),
      combo: clamped(Math.round(Number(stats.maxCombo) || 0), 0, 100000),
      duration: clamped(Number(stats._duration ?? chart.duration) || 0, 0, 7200),
      bars: barLines(chart, Number(run.item.bars) || 0, Number(run.bpm) || 0),
      events
    };
  }

  // What may come back from storage, rebuilt field by field. Null when nothing usable is left.
  function valid(raw) {
    if (!raw || typeof raw !== 'object' || raw.v !== 1 || !Array.isArray(raw.events) || !raw.events.length) return null;
    const events = [];
    for (const event of raw.events) {
      if (!Array.isArray(event) || event.length !== 5) continue;
      const [t, index, force, rating, delta] = event;
      if (!isNumber(t) || t < 0 || t > 7200000 || !padAt(index)) continue;
      if (typeof rating !== 'string' || rating.length !== 1 || RATINGS.indexOf(rating) < 0) continue;
      if (!isNumber(force) || force < 0 || force > 1) continue;
      if (delta !== null && (!isNumber(delta) || Math.abs(delta) > 2000)) continue;
      events.push([Math.round(t), index, clamped(force, 0.05, 1), rating, delta === null ? null : Math.round(delta)]);
    }
    if (!events.length) return null;
    events.sort((a, b) => a[0] - b[0]);
    const lines = Array.isArray(raw.bars) ? raw.bars.filter(t => isNumber(t) && t >= 0).map(Math.round).slice(0, 4096) : [];
    const duration = clamped(Number(raw.duration) || 0, 0, 7200);
    const speed = Number(raw.speed);
    return {
      v: 1,
      id: label(String(raw.id || ''), String(events[0][0])),
      date: label(String(raw.date || ''), new Date(0).toISOString()),
      itemId: label(String(raw.itemId || '')),
      title: label(raw.title, '未命名'),
      cover: label(raw.cover, 'sunset'),
      lesson: raw.lesson ? label(String(raw.lesson)) : null,
      kind: raw.kind === 'full' ? 'full' : 'pattern',
      difficulty: raw.difficulty === 'normal' ? 'normal' : 'easy',
      speed: isNumber(speed) && speed >= 0.1 && speed <= 4 ? speed : 1,
      bpm: clamped(Math.round(Number(raw.bpm) || 0), 0, 1000),
      score: clamped(Math.round(Number(raw.score) || 0), 0, 100),
      combo: clamped(Math.round(Number(raw.combo) || 0), 0, 100000),
      duration,
      bars: lines.length > 1 ? lines : [0, Math.round(duration * 1000)],
      events
    };
  }

  // The bars of a record as [{start, end}] in seconds, for drawing and for jumping.
  function bars(work) {
    const lines = work && Array.isArray(work.bars) ? work.bars : [];
    const list = [];
    for (let i = 1; i < lines.length; i += 1) list.push({ start: lines[i - 1] / 1000, end: Math.max(lines[i - 1], lines[i]) / 1000 });
    if (!list.length) list.push({ start: 0, end: Math.max(0, Number(work && work.duration) || 0) });
    return list;
  }

  // The first bar holding a strike, so a full song's replay starts where the player came in.
  function firstBar(work) {
    const list = bars(work);
    const first = work && work.events && work.events.length ? work.events[0][0] / 1000 : 0;
    for (let i = 0; i < list.length - 1; i += 1) if (first < list[i].end) return i;
    return list.length - 1;
  }

  const empty = () => ({ hits: 0, perfect: 0, good: 0, wrong: 0, extra: 0, miss: 0, sum: 0, sq: 0, tries: 0 });
  function tally(b, rating, delta) {
    b.tries += 1;
    if (rating === 'p') { b.hits += 1; b.perfect += 1; } else if (rating === 'g') { b.hits += 1; b.good += 1; } else if (rating === 'w') b.wrong += 1;
    else if (rating === 'x') b.extra += 1; else b.miss += 1;
    if (isNumber(delta) && rating !== 'x' && rating !== 'm') { b.sum += delta; b.sq += delta * delta; }
  }
  function close(b, extra = {}) {
    const tries = Math.max(1, b.tries);
    const timed = b.hits + b.wrong;
    const mean = timed ? b.sum / timed : 0;
    return Object.assign({
      tries: b.tries,
      hits: b.hits, wrong: b.wrong, extra: b.extra, miss: b.miss,
      hit: b.hits / tries, wrongRate: b.wrong / tries, missRate: b.miss / tries, extraRate: b.extra / tries,
      meanMs: Math.round(mean),
      spreadMs: timed > 1 ? Math.round(Math.sqrt(Math.max(0, b.sq / timed - mean * mean))) : 0
    }, extra);
  }

  // What the software teacher reads in a work. goodWindow: the judge's hit window (seconds) the run was
  // played with, so a tendency ("on average 60 ms late") is only named when it is clearly wider than it.
  function analyze(work, options = {}) {
    const events = work && Array.isArray(work.events) ? work.events : [];
    const goodWindow = isNumber(options.goodWindow) && options.goodWindow > 0 ? options.goodWindow : 0.15;
    const lines = bars(work);
    const all = empty();
    const pads = PADS.map(empty);
    const rows = lines.map(line => Object.assign({ start: line.start, end: line.end }, empty()));
    for (const [time, index, force, rating, delta] of events) {
      void force;
      const t = time / 1000;
      let row = rows[rows.length - 1];
      for (let i = 0; i < rows.length - 1; i += 1) { if (t < rows[i].end) { row = rows[i]; break; } }
      tally(all, rating, delta);
      tally(pads[index], rating, delta);
      tally(row, rating, delta);
    }
    const total = close(all);
    const padRows = pads.map((b, i) => close(b, { pad: PADS[i] }));
    const barRows = rows.map(b => close(b, { start: b.start, end: b.end }));
    // Bars worth practising: a miss counts most, then a wrong zone and an extra strike; one stray is not enough
    // to send anyone back to a bar, so only rows with at least one of those are offered.
    const weakBars = barRows
      .map((row, i) => ({ i, weight: row.miss * 2 + row.wrong + row.extra * 0.5 }))
      .filter(entry => entry.weight > 0)
      .sort((a, b) => b.weight - a.weight || a.i - b.i)
      .slice(0, 3)
      .map(entry => entry.i);
    const weakPads = padRows.filter(row => row.tries && row.hit < 0.98).sort((a, b) => a.hit - b.hit || b.tries - a.tries);
    const tendency = total.tries >= 8 && Math.abs(total.meanMs) >= Math.max(25, goodWindow * 750) ? (total.meanMs < 0 ? 'early' : 'late') : 'none';
    const steadiness = total.tries < 4 ? 'unknown' : total.spreadMs <= 45 ? 'steady' : total.spreadMs <= 80 ? 'fair' : 'loose';
    return {
      strikes: total.tries,
      hits: total.hits, wrong: total.wrong, extra: total.extra, miss: total.miss,
      rates: { hit: total.hit, wrong: total.wrongRate, miss: total.missRate, extra: total.extraRate },
      meanMs: total.meanMs, spreadMs: total.spreadMs, tendency, steadiness,
      bars: barRows,
      weakBars,
      weakestPad: weakPads.length ? weakPads[0].pad : null,
      weakestPadHit: weakPads.length ? Math.round(weakPads[0].hit * 100) : 100,
      pads: padRows,
      goodWindow
    };
  }

  // This run against the last one of the same song, difficulty and speed ({score, hit}), or null.
  function beyond(work, previous) {
    if (!work || !previous || !isNumber(previous.score)) return null;
    return {
      scoreDelta: Math.round(work.score - previous.score),
      hitDelta: isNumber(previous.hit) ? Math.round((analyze(work).rates.hit - previous.hit) * 100) : null,
      previous
    };
  }

  // Newest first, at most `keep`. When the list is full, the oldest work whose song this list still holds a
  // better run of goes first, so every song keeps its best one.
  function add(list, work, keep = KEEP) {
    const next = [work].concat((Array.isArray(list) ? list : []).filter(item => item && work && item.id !== work.id)).filter(Boolean);
    if (next.length <= keep) return next;
    const best = new Map();
    for (const item of next) best.set(item.itemId, Math.max(best.get(item.itemId) ?? -1, item.score));
    const out = next.slice();
    while (out.length > keep) {
      let drop = -1;
      for (let i = out.length - 1; i >= 1; i -= 1) { if (out[i].score < (best.get(out[i].itemId) ?? -1)) { drop = i; break; } }
      if (drop < 0) drop = out.length - 1;
      out.splice(drop, 1);
    }
    return out;
  }

  return { PADS, KEEP, build, valid, analyze, beyond, add, bars, firstBar };
});
