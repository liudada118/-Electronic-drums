'use strict';
// 我的作品 (works.js): the record of a finished run, what may come back from storage, and what the
// software teacher reads in it. The module has no DOM, so it is checked here in Node.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createChart, createSongChart } = require('../engine.js');
const Works = require('../works.js');

const chartOf = (bpm = 120, bars = 2) => createChart({ bpm, bars, difficulty: 'easy', pattern: 'pop' });

// A run as finishGame() leaves it: the chart, the judge's strikes, the counts.
function run(events, chart = chartOf(), extra = {}) {
  return {
    item: { id: 'sunset', title: '日落慢拍', cover: 'sunset' },
    bpm: 120, speed: 1, difficulty: 'easy', demo: false,
    stats: Object.assign({ score: 80, total: 8, hits: 6, perfect: 4, good: 2, miss: 1, wrong: 1, extra: 0, maxCombo: 3,
      _chart: chart, _duration: chart.duration, _events: events }, extra)
  };
}
const hit = (pad, t, rating = 'perfect', deltaMs = 0) => ({ pad, t, rating, deltaMs, noteId: 'n1' });

test('build keeps each judged strike as five numbers, newest record first in the list', () => {
  const work = Works.build(run([hit('kick', 0, 'perfect', -12), hit('snare', 0.5, 'good', 80),
    { pad: 'hat', t: 0.75, rating: 'extra', deltaMs: null }, { pad: 'snare', t: 1, rating: 'miss', deltaMs: 260 }]),
  { forces: [1, 0.4], id: 'w1', date: '2026-12-07T00:00:00.000Z' });
  assert.deepEqual(work.events, [
    [0, 6, 1, 'p', -12],        // kick
    [500, 5, 0.4, 'g', 80],     // snare, its own force
    [750, 0, 0.7, 'x', null],   // an extra strike: no target, no force recorded, the fallback
    [1000, 5, 0.7, 'm', 260]    // a miss: the note's pad and time, nothing struck
  ]);
  assert.equal(work.id, 'w1');
  assert.equal(work.itemId, 'sunset');
  assert.equal(work.kind, 'pattern');
  // two bars of four beats at 120 bpm: every bar line, then the end
  assert.deepEqual(work.bars, [0, 2000, 4000]);
  assert.equal(work.score, 80);
  assert.equal(work.duration, 4);
});

test('build drops strikes it cannot place and gives nothing for a run with none', () => {
  const work = Works.build(run([hit('cowbell', 0), hit('kick', 0.1, 'perfect', 5), { pad: 'snare', t: 'x', rating: 'good' }]));
  assert.equal(work.events.length, 1);
  assert.equal(work.events[0][3], 'p');
  assert.equal(Works.build(run([])), null);
  assert.equal(Works.build(null), null);
});

test('the bar lines follow an uneven tempo map', () => {
  const chart = createSongChart({
    bpm: 100, beatsPerBar: 4, downbeat: 0,
    tempo: [[1, 120, 4], [2, 60, 4], [3, 120, 4]],
    easy: [[1, 3, [0, 'kick']]]
  }, { duration: 8 });
  assert.ok(Array.isArray(chart.beatTimes));
  const work = Works.build(run([hit('kick', 0.1)], chart));
  // 120 bpm: bars of 2 s; then 60 bpm: a bar of 4 s; then 120 bpm again
  assert.deepEqual(work.bars.slice(0, 4), [0, 2000, 6000, 8000]);
});

test('valid rebuilds a stored record and refuses what is not one', () => {
  const work = Works.build(run([hit('kick', 0.25, 'good', -40)]), { id: 'w2' });
  const stored = JSON.parse(JSON.stringify(work));
  const back = Works.valid(stored);
  assert.deepEqual(back, stored);
  assert.equal(Works.valid(Object.assign({}, stored, { v: 2 })), null);
  assert.equal(Works.valid(Object.assign({}, stored, { events: [] })), null);
  assert.equal(Works.valid({ v: 1, events: [[0, 9, 0.5, 'p', 0]] }), null, 'pad outside the eight');
  assert.equal(Works.valid({ v: 1, events: [[0, 0, 0.5, 'z', 0]] }), null, 'unknown rating');
  assert.equal(Works.valid({ v: 1, events: [[-5, 0, 0.5, 'p', 0]] }), null, 'negative time');
  const mixed = Works.valid({ v: 1, events: [[0, 0, 0.5, 'p', 0], 'junk', [1, 0, 3, 'q', 0], [1200, 6, 0.5, 'g', 30]] });
  assert.equal(mixed.events.length, 2, 'only the two usable strikes survive');
  // labels never carry markup; anything else falls back
  const clean = Works.valid({ v: 1, title: '<img src=x onerror=1>', itemId: 'a<b', events: [[0, 0, 0.5, 'p', 0]] });
  assert.equal(clean.title, '未命名');
  assert.equal(clean.itemId, '');
});

test('analyze names the tendency, the steadiness and the bars worth practising', () => {
  const work = Works.build(run([
    hit('kick', 0.00, 'good', 120), hit('snare', 0.50, 'good', 100), hit('kick', 1.00, 'good', 140),
    hit('snare', 1.50, 'good', 110), hit('kick', 2.00, 'perfect', 130), hit('snare', 2.50, 'good', 90),
    { pad: 'snare', t: 2.75, rating: 'extra', deltaMs: null },
    { pad: 'snare', t: 3.00, rating: 'miss', deltaMs: 400 }
  ], chartOf(120, 4)), {});
  const seen = Works.analyze(work);
  assert.equal(seen.strikes, 8);
  assert.ok(seen.meanMs >= 100 && seen.meanMs <= 130, 'on average late: ' + seen.meanMs);
  assert.equal(seen.tendency, 'late');
  assert.equal(seen.weakBars.length, 1);
  assert.equal(seen.weakBars[0], 1, 'the second bar holds the extra strike and the miss');
  assert.equal(seen.weakestPad, 'snare');
  // a tendency is only named when it is clearly wider than the judge window
  const narrow = Works.analyze(Works.build(run([hit('kick', 0, 'perfect', 40), hit('snare', 0.5, 'perfect', 35)])));
  assert.equal(narrow.tendency, 'none');
});

test('analyze copes with a single strike and with every strike missed', () => {
  const one = Works.analyze(Works.build(run([hit('kick', 0.1, 'perfect', 3)])));
  assert.equal(one.steadiness, 'unknown', 'one strike says nothing about steadiness');
  assert.equal(one.spreadMs, 0);
  const none = Works.analyze(Works.build(run([{ pad: 'kick', t: 0, rating: 'miss', deltaMs: 300 }])));
  assert.equal(none.rates.hit, 0);
  assert.equal(none.tendency, 'none');
});

test('beyond compares with the previous run of the same key', () => {
  const work = Works.build(run([hit('kick', 0, 'perfect'), hit('snare', 0.5, 'perfect')], chartOf(), { score: 90, hits: 2, perfect: 2, good: 0, miss: 0, wrong: 0 }));
  const seen = Works.beyond(work, { score: 75, hit: 0.5 });
  assert.equal(seen.scoreDelta, 15);
  assert.equal(seen.hitDelta, 50);
  assert.equal(Works.beyond(work, null), null);
  assert.equal(Works.beyond(work, { score: 10 }).hitDelta, null);
});

test('add keeps the newest works and the best run of every song', () => {
  const make = (id, itemId, score, date) => Works.valid({ v: 1, id, itemId, title: itemId, score, date, duration: 1,
    bars: [0, 1000], events: [[0, 0, 0.5, 'p', 0]] });
  let list = [];
  for (let i = 0; i < 5; i += 1) list = Works.add(list, make('a' + i, 'alpha', 50 + i, '2026-12-0' + (i + 1)), 4);
  assert.deepEqual(list.map(w => w.id), ['a4', 'a3', 'a2', 'a1'], 'the best alpha (a4) stays, the oldest alpha goes');
  list = Works.add(list, make('b0', 'beta', 90, '2026-12-09'), 4);
  assert.equal(list[0].id, 'b0');
  assert.ok(list.some(w => w.id === 'a4'), 'alpha keeps its best run');
  assert.equal(list.length, 4);
  // an empty list, a repeated id, and KEEP by default
  assert.deepEqual(Works.add(null, null), []);
  assert.equal(Works.add([make('x', 'one', 10)], make('x', 'one', 20)).length, 1);
  let many = [];
  for (let i = 0; i < Works.KEEP + 6; i += 1) many = Works.add(many, make('m' + i, 'song' + i, i));
  assert.equal(many.length, Works.KEEP);
  assert.equal(many[0].id, 'm' + (Works.KEEP + 5));
});

test('the replay starts at the first bar the player struck in', () => {
  const chart = chartOf(120, 4);   // 8 s, bars of 2 s
  const work = Works.build(run([hit('kick', 5.1, 'perfect')], chart));
  assert.equal(Works.firstBar(work), 2);
  const bars = Works.bars(work);
  assert.equal(bars.length, 4);
  assert.deepEqual(bars[2], { start: 4, end: 6 });
});
