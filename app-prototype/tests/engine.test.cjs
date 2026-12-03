'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PADS, createChart, createSongChart, createJudge, beatTime, beatIndex, startsBar } = require('../engine.js');

const note = (id, pad, time) => ({ id, pad, time, velocity: 0.75 });

test('charts are deterministic, bounded and free of duplicate pad/time targets', () => {
  for (const lesson of [null, 'pulse', 'alternating', 'twohands', 'dynamics', 'fill', 'groove']) {
    for (const difficulty of ['easy', 'normal']) {
      const chart = createChart({ bpm: 120, bars: 2, lesson, difficulty, pattern: 'funk' });
      assert.equal(chart.duration, 4);
      assert.ok(chart.notes.length > 0);
      const keys = chart.notes.map(n => `${n.pad}:${n.time}`);
      assert.equal(new Set(keys).size, keys.length);
      assert.ok(chart.notes.every(n => n.time >= 0 && n.time < chart.duration));
      assert.deepEqual(chart, createChart({ bpm: 120, bars: 2, lesson, difficulty, pattern: 'funk' }));
    }
  }
});

test('the engine knows eight pads and rejects the old single tom', () => {
  assert.deepEqual(PADS, ['kick', 'snare', 'hat', 'tomHi', 'tomMid', 'tomLo', 'crash', 'ride']);
  // The exported list is a copy: changing it does not teach the engine a new pad.
  PADS.push('cowbell');
  try { assert.equal(createJudge([note('c', 'cowbell', 1)]).stats().total, 0); } finally { PADS.pop(); }
  const judge = createJudge([note('a', 'tom', 1), note('b', 'ride', 2)]);
  assert.equal(judge.stats().total, 1);
  assert.equal(judge.hit('ride', 2).rating, 'perfect');
});

test('short charts stay playable on eight pads', () => {
  const pads = chart => chart.notes.reduce((used, n) => used.add(n.pad), new Set());
  for (const pattern of ['pop', 'electro', 'funk', 'lofi', 'rock', 'jazz']) {
    const easy = createChart({ bpm: 100, bars: 8, difficulty: 'easy', pattern });
    const normal = createChart({ bpm: 100, bars: 8, difficulty: 'normal', pattern });
    for (const chart of [easy, normal]) assert.ok(chart.notes.every(n => PADS.includes(n.pad)));
    assert.equal(new Set(easy.notes.map(n => n.time)).size, easy.notes.length, `${pattern} easy: one pad at a time`);
    const together = new Map();
    normal.notes.forEach(n => together.set(n.time, (together.get(n.time) || 0) + 1));
    assert.ok(Math.max(...together.values()) <= 2, `${pattern} normal: at most two pads at once`);
    // one time-keeping cymbal per style: ride for the quiet ones (and no crash), hi-hat for the rest
    const soft = pattern === 'jazz' || pattern === 'lofi';
    assert.equal(pads(normal).has('ride'), soft, pattern);
    assert.equal(pads(normal).has('hat'), !soft, pattern);
    assert.equal(pads(normal).has('crash'), !soft, pattern);
    assert.equal(pads(easy).has('crash'), !soft, pattern);
    // the first cue of an easy chart is never a crash
    assert.equal(easy.notes[0].pad, 'kick');
  }
  const used = new Set();
  for (const pattern of ['pop', 'electro', 'funk', 'lofi', 'rock', 'jazz']) pads(createChart({ bpm: 100, bars: 8, difficulty: 'normal', pattern })).forEach(pad => used.add(pad));
  assert.deepEqual([...used].sort(), [...PADS].sort(), 'between them the six songs use every pad');
});

test('the fill lesson walks from the snare down the three toms', () => {
  const easy = createChart({ bpm: 80, bars: 1, lesson: 'fill', difficulty: 'easy' });
  assert.deepEqual(easy.notes.map(n => n.pad), ['snare', 'tomHi', 'tomMid', 'tomLo']);
  const normal = createChart({ bpm: 80, bars: 1, lesson: 'fill', difficulty: 'normal' });
  assert.deepEqual(normal.notes.map(n => n.pad), ['snare', 'snare', 'tomHi', 'tomHi', 'tomMid', 'tomMid', 'tomLo', 'tomLo']);
});

test('one strike consumes only one target and repeat strike is extra', () => {
  const source = [note('a', 'kick', 1)];
  const judge = createJudge(source);
  assert.equal(judge.hit('kick', 1, 0.5).rating, 'perfect');
  assert.equal(judge.hit('kick', 1.02, 0.5).rating, 'extra');
  assert.equal(judge.stats().hits, 1);
  assert.equal(judge.stats().score, 50);
  assert.equal(judge.stats().combo, 0);
  assert.deepEqual(source, [note('a', 'kick', 1)]);
});

test('same-pad nearest target takes priority over closer different-pad target', () => {
  const judge = createJudge([note('a', 'kick', 1), note('b', 'snare', 1.04)]);
  const result = judge.hit('snare', 1.005, 0.5);
  assert.equal(result.note.id, 'b');
  assert.equal(result.rating, 'perfect');
});

test('wrong-zone event is counted once and never becomes a miss or extra', () => {
  const judge = createJudge([note('a', 'kick', 1)]);
  assert.equal(judge.hit('snare', 1, 0.5).rating, 'wrong');
  assert.deepEqual(judge.update(2), []);
  assert.equal(judge.stats().wrong, 1);
  assert.equal(judge.stats().miss, 0);
  assert.equal(judge.stats().extra, 0);
});

test('simultaneous targets can be independently hit with two inputs', () => {
  const judge = createJudge([note('a', 'kick', 0), note('b', 'hat', 0)]);
  assert.equal(judge.hit('hat', 0).rating, 'perfect');
  assert.equal(judge.hit('kick', 0).rating, 'perfect');
  assert.equal(judge.stats().score, 100);
  assert.equal(judge.stats().maxCombo, 2);
});

test('miss is emitted once, breaks combo and leaves total unchanged', () => {
  const judge = createJudge([note('a', 'kick', 0), note('b', 'snare', 1)]);
  judge.hit('kick', 0);
  assert.deepEqual(judge.update(1.15), []);
  const misses = judge.update(1.151);
  assert.equal(misses.length, 1);
  assert.equal(misses[0].note.id, 'b');
  assert.deepEqual(judge.update(10), []);
  assert.equal(judge.stats().combo, 0);
  assert.equal(judge.stats().maxCombo, 1);
  assert.equal(judge.stats().total, 2);
  assert.equal(judge.stats().accuracy, 50);
});

test('good boundary accepts late input; unmatched input outside the window is extra', () => {
  const judge = createJudge([note('a', 'tomMid', 1)]);
  assert.equal(judge.hit('tomMid', 1.15).rating, 'good');
  judge.reset();
  assert.equal(judge.hit('tomMid', 1.151).rating, 'extra');
  assert.equal(judge.update(1.151).length, 1);
});

test('reset clears all scores and restores targets without mutating source', () => {
  const source = Object.freeze([Object.freeze(note('a', 'kick', 1))]);
  const judge = createJudge(source);
  judge.hit('snare', 1);
  judge.hit('tomMid', 2);
  judge.reset();
  assert.equal(judge.stats().extra, 0);
  assert.equal(judge.stats().wrong, 0);
  assert.equal(judge.stats().total, 1);
  assert.equal(judge.hit('kick', 1).rating, 'perfect');
  assert.equal(judge.stats().score, 100);
});

test('velocity does not change score and empty charts produce finite zero scores', () => {
  const a = createJudge([note('a', 'snare', 1)]);
  const b = createJudge([note('a', 'snare', 1)]);
  a.hit('snare', 1, 0.1);
  b.hit('snare', 1, 1);
  assert.deepEqual(a.stats(), b.stats());
  const empty = createJudge([]);
  assert.equal(empty.stats().score, 0);
  empty.hit('kick', 1);
  assert.equal(empty.stats().score, 0);
});

test('every strike is recorded in order with what it hit, for the account service to judge again', () => {
  const judge = createJudge([note('a', 'kick', 1), note('b', 'snare', 2), note('c', 'tomMid', 3)]);
  assert.deepEqual(judge._events, []);
  judge.hit('kick', 1.04);                                  // perfect (40 ms)
  judge.hit('snare', 2.1);                                  // good (100 ms)
  judge.hit('kick', 1.1);                                   // extra: the kick target is used up
  judge.hit('hat', 3.01);                                   // wrong zone: the nearest unused target is the mid tom
  assert.deepEqual(judge._events, [
    { pad: 'kick', t: 1.04, rating: 'perfect', deltaMs: 40, noteId: 'a' },
    { pad: 'snare', t: 2.1, rating: 'good', deltaMs: 100, noteId: 'b' },
    { pad: 'kick', t: 1.1, rating: 'extra', deltaMs: null, noteId: null },
    { pad: 'hat', t: 3.01, rating: 'wrong', deltaMs: 10, noteId: 'c' }
  ]);
  // A strike without a usable time is judged as an extra and says so.
  const loose = createJudge([note('d', 'tomLo', 0.5)]);
  loose.hit('tomLo', NaN);
  assert.deepEqual(loose._events, [{ pad: 'tomLo', t: null, rating: 'extra', deltaMs: null, noteId: null }]);
});

test('the strike record is a copy, and a reset starts it over', () => {
  const judge = createJudge([note('a', 'kick', 1)]);
  judge.hit('kick', 1);
  const taken = judge._events;
  taken[0].rating = 'extra';
  taken.push('invented');
  assert.equal(judge._events.length, 1);
  assert.equal(judge._events[0].rating, 'perfect');
  judge.reset();
  assert.deepEqual(judge._events, []);
  judge.hit('kick', 1);
  assert.equal(judge._events.length, 1);
});

test('the strike record carries the missed notes too, so slow input is judged the same way on the service', () => {
  const judge = createJudge([note('a', 'kick', 0), note('b', 'snare', 1)]);
  judge.hit('kick', 0);
  assert.equal(judge.update(1.2).length, 1);   // the snare is missed
  assert.deepEqual(judge._events.map(e => [e.rating, e.noteId]), [['perfect', 'a'], ['miss', 'b']]);
  assert.equal(judge._events[1].t, 1);         // a miss stands at the note's own time
});

const song = {
  bpm: 120, beatsPerBar: 4, downbeat: 0.25, swing: 0.5, lastEvent: 9,
  patterns: {
    basic: [[0, 'kick', 0.9], [1, 'snare', 0.7], [2, 'kick', 0.8], [3, 'snare', 0.7]],
    eighths: [[0, 'kick', 0.9], [0, 'hat', 0.5], [0.5, 'hat', 0.4], [1, 'snare', 0.8], [1.5, 'hat', 0.4]],
    fill: [[0, 'kick', 0.9], [3, 'tomMid', 0.8], [3.5, 'tomMid', 0.8]]
  },
  easy: [[2, 4, 'basic']],
  normal: [[1, 4, 'eighths'], [4, 4, 'fill']]
};

test('song cues sit on the recording grid: bar 1 starts at the downbeat offset', () => {
  const chart = createSongChart(song, { difficulty: 'easy', duration: 12 });
  assert.equal(chart.beat, 0.5);
  assert.equal(chart.gridOffset, 0.25);
  assert.equal(chart.beatsPerBar, 4);
  assert.equal(chart.duration, 12);
  // bars 2-4, four quarter notes each; bar 2 beat 1 = 0.25 + 4 * 0.5
  assert.deepEqual(chart.notes.map(n => n.time), [2.25, 2.75, 3.25, 3.75, 4.25, 4.75, 5.25, 5.75, 6.25, 6.75, 7.25, 7.75]);
  assert.deepEqual(chart.notes.slice(0, 4).map(n => n.pad), ['kick', 'snare', 'kick', 'snare']);
  assert.deepEqual(chart.notes.map(n => n.id), chart.notes.map((_, i) => `n${i}`));
  assert.deepEqual(chart, createSongChart(song, { difficulty: 'easy', duration: 12 }));
});

test('a later arrangement row replaces the bar and simultaneous pads are kept', () => {
  const chart = createSongChart(song, { difficulty: 'normal' });
  const bar4 = chart.notes.filter(n => n.time >= 0.25 + 12 * 0.5);
  assert.deepEqual(bar4.map(n => [n.pad, n.time]), [['kick', 6.25], ['tomMid', 7.75], ['tomMid', 8]]);
  const first = chart.notes.filter(n => n.time === 0.25).map(n => n.pad);
  assert.deepEqual(first, ['kick', 'hat']);
  const keys = chart.notes.map(n => `${n.pad}:${n.time}`);
  assert.equal(new Set(keys).size, keys.length);
  // without a known length the chart ends one bar after the last cue
  assert.equal(chart.duration, 8 + 2);
});

test('several pattern names in one row alternate bar by bar', () => {
  const chart = createSongChart({
    bpm: 120, downbeat: 0,
    patterns: { a: [[0, 'kick', 0.9]], b: [[0, 'snare', 0.8]], c: [[0, 'tomMid', 0.8]] },
    easy: [[1, 5, 'a', 'b'], [4, 4, 'c'], [7, 9, 'a', 'b', 'missing']]
  }, { difficulty: 'easy' });
  assert.deepEqual(chart.notes.map(n => [n.pad, n.time]), [['kick', 0], ['snare', 2], ['kick', 4], ['tomMid', 6], ['kick', 8]]);
});

test('off-beat eighths follow the swing of the recording; other positions do not move', () => {
  const swung = createSongChart({ ...song, swing: 2 / 3 }, { difficulty: 'normal' });
  const bar1 = swung.notes.filter(n => n.time < 2.25).map(n => [n.pad, n.time]);
  assert.deepEqual(bar1, [['kick', 0.25], ['hat', 0.25], ['hat', 0.583333], ['snare', 0.75], ['hat', 1.083333]]);
});

test('cues outside the music and malformed arrangement data are dropped, never thrown', () => {
  const clipped = createSongChart({ ...song, lastEvent: 3.3 }, { difficulty: 'easy' });
  assert.deepEqual(clipped.notes.map(n => n.time), [2.25, 2.75, 3.25]);
  const early = createSongChart({ ...song, downbeat: -1.2, easy: [[1, 1, 'basic']] }, { difficulty: 'easy' });
  assert.deepEqual(early.notes.map(n => n.time), [0.3]);
  const messy = createSongChart({
    bpm: 120, downbeat: 0,
    patterns: { p: [[0, 'kick'], [1, 'cowbell', 1], [4, 'snare', 1], [-1, 'snare', 1], ['x', 'tomMid', 1], null, [2, 'tomMid', 9]] },
    easy: [[1, 1, 'p'], [3, 2, 'p'], [1, 1, 'missing'], 'nonsense', [NaN, 2, 'p']]
  }, {});
  assert.deepEqual(messy.notes.map(n => [n.pad, n.time, n.velocity]), [['kick', 0, 0.75], ['tomMid', 1, 1]]);
  for (const bad of [undefined, null, {}, { bpm: 0 }, { bpm: 'fast' }, { bpm: Infinity }]) {
    const chart = createSongChart(bad, { difficulty: 'easy' });
    assert.deepEqual(chart.notes, []);
    assert.equal(chart.duration, 0);
  }
});

test('a song chart can be judged at a slower playback speed with scaled windows', () => {
  const chart = createSongChart(song, { difficulty: 'easy' });
  const judge = createJudge(chart.notes, { goodWindow: 0.15 * 0.75, perfectWindow: 0.075 * 0.75 });
  assert.equal(judge.hit('kick', 2.25 + 0.05).rating, 'perfect');
  assert.equal(judge.hit('snare', 2.75 + 0.1).rating, 'good');
  assert.equal(judge.hit('kick', 3.25 + 0.12).rating, 'extra');
  assert.equal(judge.stats().total, 12);
});

// A recording that slows down, has one two-beat bar and then returns to the first tempo.
const mappedSong = {
  bpm: 120, beatsPerBar: 4, downbeat: 1,
  tempo: [[1, 120], [2, 60], [3, 60, 2], [4, 120, 4]],
  patterns: { four: [[0, 'kick', 0.9], [1, 'snare', 0.8], [2, 'kick', 0.8], [3.5, 'hat', 0.5]] },
  easy: [[1, 5, 'four']]
};

test('a tempo map moves the bars: each row sets the tempo and the bar length from its bar on', () => {
  const chart = createSongChart(mappedSong, { difficulty: 'easy', duration: 14 });
  // bar 1: 1-3 s (0.5 s beats); bar 2: 3-7 s (1 s beats); bar 3: 7-9 s (two 1 s beats); bar 4: 9-11 s; bar 5: 11-13 s
  assert.deepEqual(chart.notes.map(n => [n.pad, n.time]), [
    ['kick', 1], ['snare', 1.5], ['kick', 2], ['hat', 2.75],
    ['kick', 3], ['snare', 4], ['kick', 5], ['hat', 6.5],
    ['kick', 7], ['snare', 8],                                   // beats 3 and 4 do not exist in the short bar
    ['kick', 9], ['snare', 9.5], ['kick', 10], ['hat', 10.75],
    ['kick', 11], ['snare', 11.5], ['kick', 12], ['hat', 12.75]
  ]);
  assert.deepEqual(chart.beatTimes, [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 9.5, 10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5]);
  assert.deepEqual(chart.barBeats, [0, 4, 8, 10, 14, 18]);
  assert.equal(chart.beat, 0.5);
  assert.equal(chart.gridOffset, 1);
  assert.deepEqual(chart, createSongChart(mappedSong, { difficulty: 'easy', duration: 14 }));
});

test('beat positions convert both ways, on an even grid and on a tempo map', () => {
  const even = createSongChart(song, { difficulty: 'easy', duration: 12 });
  assert.equal(even.beatTimes, undefined);
  for (const index of [-3, 0, 1, 7.25, 40]) {
    assert.equal(beatTime(even, index), 0.25 + index * 0.5);
    assert.equal(beatIndex(even, 0.25 + index * 0.5), index);
  }
  assert.deepEqual([-4, -1, 0, 3, 4, 8].map(i => startsBar(even, i)), [true, false, true, false, true, true]);

  const mapped = createSongChart(mappedSong, { difficulty: 'easy', duration: 14 });
  mapped.beatTimes.forEach((time, index) => {
    assert.equal(beatTime(mapped, index), time);
    assert.equal(beatIndex(mapped, time), index);
  });
  assert.equal(beatTime(mapped, 4.5), 3.5);          // half-way through a slow beat
  assert.equal(beatIndex(mapped, 6.25), 7.25);
  assert.equal(beatTime(mapped, -2), 0);             // before bar 1 the first tempo carries on
  assert.equal(beatIndex(mapped, 0.25), -1.5);
  assert.equal(beatTime(mapped, 23), 15.5);          // after the last listed beat the last tempo does
  assert.equal(beatIndex(mapped, 15), 22);
  const starts = []; for (let i = -4; i <= 26; i += 1) if (startsBar(mapped, i)) starts.push(i);
  assert.deepEqual(starts, [-4, 0, 4, 8, 10, 14, 18, 22, 26]);
});

test('unusable tempo rows are ignored; without any usable row the grid stays even', () => {
  const messy = createSongChart({ ...mappedSong, tempo: [[2, 60], 'x', [0, 90], [3.5, 90], [5, -1], [4, 120, 99], [1, 120], null] }, { difficulty: 'easy', duration: 14 });
  // row order does not matter; the bad bar count of [4, 120, 99] is dropped but its tempo is kept
  assert.deepEqual(messy.notes.slice(0, 6).map(n => n.time), [1, 1.5, 2, 2.75, 3, 4]);
  assert.deepEqual(messy.barBeats.slice(0, 4), [0, 4, 8, 12]);
  for (const tempo of [undefined, null, [], 'fast', [[0, 60]], [['a', 'b']]]) {
    const chart = createSongChart({ ...mappedSong, tempo }, { difficulty: 'easy', duration: 14 });
    assert.equal(chart.beatTimes, undefined);
    assert.deepEqual(chart.notes.slice(0, 5).map(n => n.time), [1, 1.5, 2, 2.75, 3]);
  }
  const far = createSongChart({ ...mappedSong, easy: [[1, 2, 'four'], [900000, 900001, 'four']] }, { difficulty: 'easy' });
  assert.equal(far.notes.length, 8);
});
