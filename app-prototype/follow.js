/* BEATLAB · 跟手 (2026-12-08): the chart follows the player instead of the clock.

   In 跟拍 (every play-along until now) the notes fall on the song's beat and BeatEngine's judge times each strike
   against it; a note nobody reaches is a miss. In 跟手 the chart has its own clock: it runs at the song's tempo up
   to the next target and stops there, on the judging line, until that target is struck. Struck early, the chart
   jumps forward to it at once, so a player who goes faster than the song takes the song along. Nothing is ever
   missed and nothing is timed: a target is done or not yet, and a pad that is not part of it is a mistake that
   leaves the chart where it is.

   Over a recording (app.js, handRecordings) that jump would drag the file forward through a seek, and an early
   strike would sound like the song skipping. There the chart is created with `early` (how far ahead of a target a
   strike is still taken) and `catchUp: false` (its clock is real time and is never raised to a target): a strike
   inside that window finishes the target and the file plays on undisturbed, and one further ahead is answered with
   'early', changes nothing and counts as nothing.

   A target (a step) is every note at one moment: a kick under a crash is one step, struck in either order.
   app.js owns the sound and the screen; this file only keeps the clock and the count.

     const run = BeatFollow.create(chart.notes, { lead: 2 * beat });
     const rec = BeatFollow.create(chart.notes, { lead: 2 * beat, early: beat / 4, catchUp: false });
     run.advance(dt)    moves the chart clock on by dt seconds, never past the waiting target; returns run.t
     run.limit()        the time of the waiting target (Infinity once all are done): what lies before it can be
                        scheduled ahead, because the clock will get there without stopping
     run.hit(pad, now)  a strike, `now` on any steadily running clock (for the player's own tempo); returns
                        { kind: 'part' | 'step' | 'again' | 'wrong' | 'early' | 'extra', notes, pads, done } */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatFollow = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var TOGETHER = 0.02;   // notes closer than this are struck together, as one target
  var EPSILON = 1e-6;

  // The chart's notes as targets, in time order.
  function steps(notes) {
    var list = (Array.isArray(notes) ? notes : []).filter(function (note) {
      return note && typeof note.pad === 'string' && Number.isFinite(note.time);
    }).slice().sort(function (a, b) { return a.time - b.time; });
    var out = [];
    list.forEach(function (note) {
      var last = out[out.length - 1];
      if (last && note.time - last.time <= TOGETHER) last.notes.push(note);
      else out.push({ time: note.time, notes: [note] });
    });
    return out;
  }

  function padsOf(step) {
    var pads = [];
    step.notes.forEach(function (note) { if (pads.indexOf(note.pad) === -1) pads.push(note.pad); });
    return pads;
  }

  function create(notes, options) {
    options = options || {};
    var list = steps(notes);
    var total = list.reduce(function (sum, step) { return sum + step.notes.length; }, 0);
    var lead = Number(options.lead) > 0 ? Number(options.lead) : 0;
    // Over a recording the chart is told how far ahead a strike may still count, and not to move its clock on to an
    // early target (see the header). Without them a chart behaves as it always has, catching up with an early player.
    var early = Number(options.early) > 0 ? Number(options.early) : Infinity;
    var catchUp = options.catchUp !== false;
    var t = (list.length ? list[0].time : 0) - lead;
    var index = 0, struck = [], taken = [], slipped = false;
    var hits = 0, wrong = 0, clean = 0, combo = 0, maxCombo = 0;
    var marks = [];   // [chart time, player's time] of each finished target

    function current() { return index < list.length ? list[index] : null; }
    function pending() {
      var step = current();
      return step ? padsOf(step).filter(function (pad) { return struck.indexOf(pad) === -1; }) : [];
    }
    function limit() { var step = current(); return step ? step.time : Infinity; }
    function waiting() { var step = current(); return !!step && t >= step.time - EPSILON; }
    function advance(dt) {
      if (Number.isFinite(dt) && dt > 0) t = Math.min(t + dt, limit());
      return t;
    }

    function hit(pad, now) {
      var step = current();
      if (!step) return { kind: 'extra', notes: [], pads: [], done: true };
      var mine = step.notes.filter(function (note) { return note.pad === pad; });
      if (!mine.length) {
        wrong += 1; combo = 0; slipped = true;
        return { kind: 'wrong', notes: [], pads: pending(), done: false };
      }
      if (struck.indexOf(pad) !== -1) return { kind: 'again', notes: [], pads: pending(), done: false };
      // Further ahead of the target than the chart was told to take: the player is early, the target is not wrong.
      // Nothing is counted and nothing moves, so a recording under the chart does not have to follow a jump.
      if (step.time - t > early) return { kind: 'early', notes: [], pads: pending(), done: false };
      struck.push(pad); taken = taken.concat(mine);
      hits += mine.length; combo += mine.length; maxCombo = Math.max(maxCombo, combo);
      var left = pending();
      if (left.length) return { kind: 'part', notes: taken.slice(), pads: left, done: false };
      // The whole target is struck: the chart catches up with an early player, then goes on to the next one. Over a
      // recording it does not catch up (catchUp: false): the clock there is real time, so the file it plays never
      // has to jump, and the next target comes as far off as it really is. The notes returned are every note of the
      // target, so what the chart is told to take down is the whole moment at once, not one pad after another.
      if (!slipped) clean += 1;
      if (Number.isFinite(now)) marks.push([step.time, now]);
      if (catchUp) t = Math.max(t, step.time);
      index += 1; struck = []; taken = []; slipped = false;
      return { kind: 'step', notes: step.notes.slice(), pads: pending(), done: index >= list.length };
    }

    // The player's pace as a share of the chart's (1 = the song's tempo, 0.5 = half as fast), over the last
    // `last` finished targets, or over all of them; null until two targets are done.
    function pace(last) {
      var from = Number.isFinite(last) && last > 1 ? Math.max(0, marks.length - last) : 0;
      if (marks.length - from < 2) return null;
      var a = marks[from], b = marks[marks.length - 1], chart = b[0] - a[0], played = b[1] - a[1];
      return chart > EPSILON && played > EPSILON ? chart / played : null;
    }

    function stats() {
      return {
        hits: hits, wrong: wrong, total: total, steps: list.length, clean: clean, combo: combo, maxCombo: maxCombo,
        done: index >= list.length,
        // the judge's names, with nothing in the ones 跟手 has no use for
        miss: 0, extra: 0, perfect: 0, good: 0, score: list.length ? Math.round(100 * clean / list.length) : 0
      };
    }

    return {
      get t() { return t; },
      get index() { return index; },
      get count() { return list.length; },
      done: function () { return index >= list.length; },
      pending: pending, limit: limit, waiting: waiting, advance: advance, hit: hit, pace: pace, stats: stats
    };
  }

  return { create: create, steps: steps };
});
