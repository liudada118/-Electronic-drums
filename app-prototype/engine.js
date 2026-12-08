(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // The eight zones of the sensor drum. This order only decides how cues that fall on the same
  // moment are sorted; the order of the lanes on screen is the app's (see padInfo in app.js).
  var PADS = ['kick', 'snare', 'hat', 'tomHi', 'tomMid', 'tomLo', 'crash', 'ride'];
  var EPSILON = 1e-9;
  var FILL = ['snare', 'tomHi', 'tomMid', 'tomLo'];

  function numberInRange(value, fallback, min, max) {
    var n = Number(value);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  }

  // These short patterns are original demonstration material, not song transcriptions.
  function createChart(options) {
    options = options || {};
    var bpm = numberInRange(options.bpm, 90, 40, 180);
    var bars = Math.round(numberInRange(options.bars, 8, 1, 32));
    var normal = options.difficulty === 'normal';
    var pattern = options.pattern || 'pop';
    var lesson = options.lesson;
    var beat = 60 / bpm;
    var notes = [];
    var occupied = new Set();
    // The quieter styles keep time on the ride and have no crash; the others use the hi-hat.
    var soft = pattern === 'jazz' || pattern === 'lofi';
    var cymbal = soft ? 'ride' : 'hat';

    function add(pad, position, velocity) {
      var time = Math.round(position * beat * 1e6) / 1e6;
      var key = pad + ':' + time;
      if (occupied.has(key)) return;
      occupied.add(key);
      notes.push({ pad: pad, time: time, velocity: velocity == null ? 0.75 : velocity });
    }

    for (var bar = 0; bar < bars; bar += 1) {
      var base = bar * 4;
      for (var b = 0; b < 4; b += 1) {
        var pos = base + b;
        if (lesson === 'pulse') {
          add('kick', pos, b === 0 ? 0.9 : 0.65);
        } else if (lesson === 'alternating') {
          add(b % 2 ? 'snare' : 'kick', pos, 0.75);
        } else if (lesson === 'twohands') {
          add('kick', pos, 0.8);
          add('hat', pos, 0.55);
        } else if (lesson === 'dynamics') {
          add('snare', pos, b === 2 ? 0.95 : 0.35);
        } else if (lesson === 'fill') {
          // One beat on each drum: snare, then down the three toms.
          var step = FILL[b];
          add(step, pos, b === 0 ? 0.85 : 0.7);
          if (normal) add(step, pos + 0.5, 0.5);
        } else {
          // A simple kick/snare pulse remains readable at the easy level.
          var pad = b % 2 ? 'snare' : 'kick';
          if (pattern === 'jazz' && b === 2) pad = 'tomHi';
          if (pattern === 'electro' && b === 2) pad = 'kick';
          if (pattern === 'lofi' && b === 3 && bar % 2) pad = 'tomMid';
          if (pattern === 'rock' && b === 3 && bar % 4 === 3) pad = 'tomLo';
          // A crash opens each four-bar phrase. At the easy level it takes the place of the kick,
          // so there is still one pad at a time; the first bar is left alone.
          var opening = b === 0 && bar % 4 === 0 && !soft;
          if (opening && !normal && bar > 0) pad = 'crash';
          add(pad, pos, b === 0 ? 0.9 : 0.72);
          if (normal) {
            add(cymbal, pos + 0.5, 0.48);
            // Never three pads at once: on a phrase opening the crash replaces the time-keeping cymbal.
            if (opening) add('crash', pos, 0.8);
            else if (b === 0 || b === 2) add(cymbal, pos, 0.5);
          } else if (bar % 2 === 1 && b === 3) {
            add(cymbal, pos + 0.5, 0.5);
          }
        }
      }
      if ((!lesson || lesson === 'groove') && normal) {
        if (pattern === 'funk') add('kick', base + 2.5, 0.65);
        if (pattern === 'electro') add(bar % 2 ? 'tomMid' : 'tomHi', base + 3.5, 0.65);
        if (pattern === 'rock' && bar % 4 === 3) add('tomMid', base + 2.5, 0.8);
        if (pattern === 'jazz') add('tomMid', base + 1.5, 0.5);
      }
    }

    notes.sort(function (a, b) {
      return a.time - b.time || PADS.indexOf(a.pad) - PADS.indexOf(b.pad);
    });
    notes.forEach(function (note, index) { note.id = 'n' + index; });
    return { notes: notes, duration: bars * 4 * beat };
  }

  // A course lesson whose cues are written out (course-data.js, notesFor): steps are
  // [positionInBeats, pad, velocity] counted from the first beat of the lesson. The chart lasts
  // `bars` bars of four beats; a cue outside them, on an unknown pad or repeated is left out.
  function createLessonChart(steps, options) {
    options = options || {};
    var bpm = numberInRange(options.bpm, 90, 40, 180);
    var bars = Math.round(numberInRange(options.bars, 4, 1, 32));
    var beat = 60 / bpm;
    var beats = bars * 4;
    var notes = [];
    var occupied = new Set();
    (Array.isArray(steps) ? steps : []).forEach(function (step) {
      if (!Array.isArray(step)) return;
      var position = Number(step[0]);
      var pad = step[1];
      if (PADS.indexOf(pad) === -1 || !(position >= 0) || position >= beats) return;
      var time = Math.round(position * beat * 1e6) / 1e6;
      var key = pad + ':' + time;
      if (occupied.has(key)) return;
      occupied.add(key);
      notes.push({ pad: pad, time: time, velocity: numberInRange(step[2], 0.75, 0.05, 1) });
    });
    notes.sort(function (a, b) {
      return a.time - b.time || PADS.indexOf(a.pad) - PADS.indexOf(b.pad);
    });
    notes.forEach(function (note, index) { note.id = 'n' + index; });
    return { notes: notes, duration: beats * beat };
  }

  // Cue list for a full recording, built from a bar-by-bar arrangement. Times are seconds on the
  // recording's own timeline (bar 1 starts at spec.downbeat), so the cues stay locked to the audio.
  // spec.easy / spec.normal list [firstBar, lastBar, patternName, ...]; with several names the bars
  // take them in turn (a two-bar groove is [5, 12, 'a', 'b']). A later row replaces an earlier one
  // for the bars they share. A pattern is one bar of [positionInBeats, pad, velocity].
  // A recording whose tempo or bar length changes adds spec.tempo: rows of [firstBar, bpm,
  // beatsInBar], each applying from its bar on (leave beatsInBar out to keep the count). The chart
  // then also lists every beat (beatTimes) and which of them begin a bar (barBeats); see beatTime.
  function createSongChart(spec, options) {
    spec = spec || {};
    options = options || {};
    var bpm = Number(spec.bpm);
    var beatsPerBar = Math.round(numberInRange(spec.beatsPerBar, 4, 1, 12));
    var downbeat = Number.isFinite(Number(spec.downbeat)) ? Number(spec.downbeat) : 0;
    var beat = bpm > 0 && Number.isFinite(bpm) ? 60 / bpm : 0;
    if (!beat) return { notes: [], duration: 0, beat: 0, gridOffset: downbeat, beatsPerBar: beatsPerBar };

    var map = tempoMap(spec.tempo);
    // With a tempo map: start, beat length and beat count of each bar, worked out as far as needed.
    var mapped = [];
    var next = { start: downbeat, beat: beat, beats: beatsPerBar, row: 0 };
    function mappedBar(bar) {
      while (mapped.length < bar) {
        while (next.row < map.length && map[next.row].bar <= mapped.length + 1) {
          next.beat = map[next.row].beat;
          if (map[next.row].beats) next.beats = map[next.row].beats;
          next.row += 1;
        }
        mapped.push({ start: next.start, beat: next.beat, beats: next.beats });
        next.start += next.beat * next.beats;
      }
      return mapped[bar - 1];
    }

    // 0.5 is a straight off-beat eighth; a shuffle sits later in the beat.
    var swing = numberInRange(spec.swing, 0.5, 0.5, 0.75);
    var lastEvent = Number.isFinite(Number(spec.lastEvent)) ? Number(spec.lastEvent) : Infinity;
    var patterns = spec.patterns || {};
    var plan = spec[options.difficulty === 'normal' ? 'normal' : 'easy'];
    var bars = new Map();
    (Array.isArray(plan) ? plan : []).forEach(function (row) {
      if (!Array.isArray(row)) return;
      var from = Math.round(Number(row[0]));
      var to = Math.round(Number(row[1]));
      if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 2000) return;
      var names = row.slice(2);
      if (!names.length || !names.every(function (name) { return Array.isArray(patterns[name]); })) return;
      for (var bar = from; bar <= to; bar += 1) bars.set(bar, patterns[names[(bar - from) % names.length]]);
    });

    var notes = [];
    var occupied = new Set();
    bars.forEach(function (pattern, bar) {
      if (map && (bar < 1 || bar > MAX_MAPPED_BARS)) return;
      var own = map ? mappedBar(bar) : null;
      var count = own ? own.beats : beatsPerBar;
      pattern.forEach(function (step) {
        if (!Array.isArray(step)) return;
        var position = Number(step[0]);
        var pad = step[1];
        if (PADS.indexOf(pad) === -1 || !(position >= 0) || position >= count) return;
        var whole = Math.floor(position);
        var fraction = position - whole;
        if (Math.abs(fraction - 0.5) < 1e-6) fraction = swing;
        var seconds = own ? own.start + (whole + fraction) * own.beat : downbeat + ((bar - 1) * beatsPerBar + whole + fraction) * beat;
        var time = Math.round(seconds * 1e6) / 1e6;
        if (time < 0 || time > lastEvent + EPSILON) return;
        var key = pad + ':' + time;
        if (occupied.has(key)) return;
        occupied.add(key);
        notes.push({ pad: pad, time: time, velocity: numberInRange(step[2], 0.75, 0.05, 1) });
      });
    });

    notes.sort(function (a, b) {
      return a.time - b.time || PADS.indexOf(a.pad) - PADS.indexOf(b.pad);
    });
    notes.forEach(function (note, index) { note.id = 'n' + index; });
    var lastNote = notes.length ? notes[notes.length - 1].time : 0;
    var length = Number(options.duration);
    var duration = Number.isFinite(length) && length > lastNote ? length : lastNote + beatsPerBar * beat;
    var chart = { notes: notes, duration: duration, beat: beat, gridOffset: downbeat, beatsPerBar: beatsPerBar };
    if (map) {
      // Every beat up to the end of the bar in which the recording ends.
      chart.beatTimes = [];
      chart.barBeats = [];
      for (var number = 1; number <= MAX_MAPPED_BARS; number += 1) {
        var each = mappedBar(number);
        if (number > 1 && each.start >= duration) break;
        chart.barBeats.push(chart.beatTimes.length);
        for (var k = 0; k < each.beats; k += 1) chart.beatTimes.push(Math.round((each.start + k * each.beat) * 1e6) / 1e6);
      }
    }
    return chart;
  }

  var MAX_MAPPED_BARS = 4000;

  // The usable rows of spec.tempo in bar order, or null when there are none.
  function tempoMap(rows) {
    if (!Array.isArray(rows)) return null;
    var map = [];
    rows.forEach(function (row) {
      if (!Array.isArray(row)) return;
      var bar = Number(row[0]);
      var tempo = Number(row[1]);
      var beats = Number(row[2]);
      if (!Number.isInteger(bar) || bar < 1 || bar > MAX_MAPPED_BARS || !(tempo >= 20 && tempo <= 400)) return;
      map.push({ bar: bar, beat: 60 / tempo, beats: Number.isInteger(beats) && beats >= 1 && beats <= 12 ? beats : 0 });
    });
    map.sort(function (a, b) { return a.bar - b.bar; });
    return map.length ? map : null;
  }

  // Beats of a song chart, counted from 0 at the first beat of bar 1; a fraction is a place inside
  // a beat. They are evenly spaced unless the chart lists them (a recording with a tempo map); before
  // the first and after the last listed beat the nearest spacing carries on.
  function beatTime(chart, index) {
    var times = chart.beatTimes;
    if (!times || times.length < 2) return (chart.gridOffset || 0) + index * chart.beat;
    var last = times.length - 1;
    if (index <= 0) return times[0] + index * (times[1] - times[0]);
    if (index >= last) return times[last] + (index - last) * (times[last] - times[last - 1]);
    var whole = Math.floor(index);
    return times[whole] + (index - whole) * (times[whole + 1] - times[whole]);
  }

  function beatIndex(chart, time) {
    var times = chart.beatTimes;
    if (!times || times.length < 2) return (time - (chart.gridOffset || 0)) / chart.beat;
    var last = times.length - 1;
    if (time <= times[0]) return (time - times[0]) / (times[1] - times[0]);
    if (time >= times[last]) return last + (time - times[last]) / (times[last] - times[last - 1]);
    var low = 0;
    var high = last;
    while (high - low > 1) {
      var middle = (low + high) >> 1;
      if (times[middle] <= time) low = middle; else high = middle;
    }
    return low + (time - times[low]) / (times[low + 1] - times[low]);
  }

  // Whether beat `index` (a whole number) is the first beat of a bar.
  function startsBar(chart, index) {
    var bars = chart.barBeats;
    var size = chart.beatsPerBar || 4;
    if (bars && bars.length) {
      var lastBar = bars[bars.length - 1];
      if (index >= 0 && index <= lastBar) return bars.indexOf(index) !== -1;
      // Outside the listed bars the first and the last bar length carry on.
      if (index > lastBar) { size = chart.beatTimes.length - lastBar; index -= lastBar; }
      else if (bars.length > 1) size = bars[1];
    }
    return ((index % size) + size) % size === 0;
  }

  function createJudge(notes, options) {
    options = options || {};
    var goodWindow = numberInRange(options.goodWindow, 0.15, 0.001, 1);
    var perfectWindow = numberInRange(options.perfectWindow, 0.075, 0, goodWindow);
    // options.pads: the targets a chart may use when they are not the eight drum zones (the piano's keys).
    var allowed = Array.isArray(options.pads) && options.pads.length ? options.pads : PADS;
    var entries = (Array.isArray(notes) ? notes : []).filter(function (note) {
      return note && allowed.indexOf(note.pad) !== -1 && Number.isFinite(note.time);
    }).map(function (note) {
      return { note: Object.assign({}, note), state: 'pending' };
    }).sort(function (a, b) { return a.note.time - b.note.time; });
    var total = entries.length;
    var counts;
    // Every strike in the order it was judged (hits, wrong zones, extras and the notes the clock left
    // behind as misses). The account service plays them through its own judge before a submitted score counts.
    var strikes;

    function reset() {
      entries.forEach(function (entry) { entry.state = 'pending'; });
      counts = { hits: 0, perfect: 0, good: 0, miss: 0, wrong: 0, extra: 0, combo: 0, maxCombo: 0 };
      strikes = [];
    }

    function event(rating, entry, delta) {
      return {
        rating: rating,
        note: entry ? Object.assign({}, entry.note) : null,
        deltaMs: Number.isFinite(delta) ? Math.round(delta * 1000) : null
      };
    }

    function nearest(time, pad, matchPad) {
      var chosen = null;
      var distance = Infinity;
      entries.forEach(function (entry) {
        if (entry.state !== 'pending') return;
        if (matchPad && entry.note.pad !== pad) return;
        var d = Math.abs(time - entry.note.time);
        if (d <= goodWindow + EPSILON && d < distance - EPSILON) {
          chosen = entry;
          distance = d;
        }
      });
      return chosen;
    }

    function strike(pad, time, result) {
      strikes.push({
        pad: pad,
        t: Number.isFinite(time) ? time : null,
        rating: result.rating,
        deltaMs: result.deltaMs,
        noteId: result.note && result.note.id != null ? String(result.note.id) : null
      });
      return result;
    }

    function hit(pad, time, velocity) {
      // Velocity is intentionally excluded from score until sensor calibration is verified.
      void velocity;
      var target = Number.isFinite(time) ? nearest(time, pad, true) : null;
      if (target) {
        var delta = time - target.note.time;
        var rating = Math.abs(delta) <= perfectWindow + EPSILON ? 'perfect' : 'good';
        target.state = rating;
        counts.hits += 1;
        counts[rating] += 1;
        counts.combo += 1;
        counts.maxCombo = Math.max(counts.maxCombo, counts.combo);
        return strike(pad, time, event(rating, target, delta));
      }
      var wrongTarget = Number.isFinite(time) ? nearest(time, pad, false) : null;
      counts.combo = 0;
      if (wrongTarget) {
        wrongTarget.state = 'wrong';
        counts.wrong += 1;
        return strike(pad, time, event('wrong', wrongTarget, time - wrongTarget.note.time));
      }
      counts.extra += 1;
      return strike(pad, time, event('extra', null, null));
    }

    function update(time) {
      if (!Number.isFinite(time)) return [];
      var misses = [];
      entries.forEach(function (entry) {
        if (entry.state === 'pending' && time - entry.note.time > goodWindow + EPSILON) {
          entry.state = 'miss';
          counts.miss += 1;
          counts.combo = 0;
          misses.push(strike(entry.note.pad, entry.note.time, event('miss', entry, time - entry.note.time)));
        }
      });
      return misses;
    }

    function stats() {
      return Object.assign({
        score: total ? Math.round(100 * counts.hits / (total + counts.extra)) : 0,
        accuracy: total ? Math.round(100 * counts.hits / total) : 0,
        total: total
      }, counts);
    }

    reset();
    return {
      hit: hit, update: update, stats: stats, reset: reset,
      // A copy each time: the record of a run cannot be changed from outside.
      get _events() { return strikes.map(function (s) { return Object.assign({}, s); }); }
    };
  }

  return {
    PADS: PADS.slice(), createChart: createChart, createLessonChart: createLessonChart, createSongChart: createSongChart, createJudge: createJudge,
    beatTime: beatTime, beatIndex: beatIndex, startsBar: startsBar
  };
});
