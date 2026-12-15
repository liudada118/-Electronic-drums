'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, steps } = require('../follow.js');

const note = (pad, time) => ({ pad, time, velocity: 0.75 });

test('notes at one moment are one target, and the chart counts targets', () => {
  const chart = [note('snare', 2), note('kick', 0), note('hat', 0.5), note('crash', 1), note('kick', 1.005)];
  const list = steps(chart);
  assert.deepEqual(list.map(step => step.time), [0, 0.5, 1, 2]);
  assert.equal(list[2].notes.length, 2, 'a crash and a kick on one beat are one target');
  assert.equal(create(chart).count, 4);
  assert.equal(create(chart).stats().total, 5, 'the figures still count notes');
});

test('the chart clock only moves up to the target that waits', () => {
  const run = create([note('kick', 1), note('snare', 1.5)]);
  assert.equal(run.t, 1);
  assert.equal(run.limit(), 1);
  for (let i = 0; i < 100; i += 1) run.advance(0.1);
  assert.equal(run.t, 1, 'the clock never passes a target nobody struck');
  assert.equal(run.waiting(), true);
  run.hit('kick', 10);
  assert.equal(run.limit(), 1.5, 'the clock may now go on to the next target');
  run.advance(5);
  assert.equal(run.t, 1.5);
});

test('the lead puts the first target a little ahead of the chart clock', () => {
  const run = create([note('kick', 2)], { lead: 0.5 });
  assert.equal(run.t, 1.5);
  assert.equal(run.waiting(), false);
  run.advance(0.5);
  assert.equal(run.waiting(), true);
});

test('the right pad moves the chart on; any other pad leaves it waiting', () => {
  const run = create([note('kick', 0), note('snare', 1)]);
  const wrong = run.hit('snare', 0);
  assert.equal(wrong.kind, 'wrong');
  assert.deepEqual(wrong.pads, ['kick'], 'a wrong pad says what was wanted');
  assert.equal(run.index, 0);
  assert.equal(run.stats().wrong, 1);
  assert.equal(run.hit('kick', 0).kind, 'step');
  assert.equal(run.index, 1);
});

test('a pad struck twice for one target counts once', () => {
  const run = create([note('kick', 0)]);
  assert.equal(run.hit('kick', 0).kind, 'step');
  assert.equal(run.hit('kick', 0).kind, 'extra', 'the target is done and nothing waits for it');
  assert.equal(run.stats().hits, 1);
});

test('a target struck early takes the chart with it', () => {
  const run = create([note('kick', 0), note('snare', 4)]);
  run.hit('kick', 0);
  run.advance(0.1);
  assert.equal(run.t, 0.1);
  run.hit('snare', 0.1);
  assert.equal(run.t, 4, 'the chart catches up with a player who goes faster than the song');
  assert.equal(run.done(), true);
});

test('a target of two pads takes both, in either order', () => {
  const run = create([note('kick', 0), note('crash', 0), note('snare', 1)]);
  assert.equal(run.count, 2);
  const part = run.hit('crash', 0);
  assert.equal(part.kind, 'part');
  assert.deepEqual(part.pads, ['kick']);
  const step = run.hit('kick', 0);
  assert.equal(step.kind, 'step');
  assert.deepEqual(step.pads, ['snare']);
  assert.equal(run.stats().hits, 2);
});

test('clean targets are the targets struck without a wrong pad', () => {
  const run = create([note('kick', 0), note('kick', 1), note('snare', 2)]);
  run.hit('hat', 0);             // a wrong pad on the first target
  run.hit('kick', 0);
  run.hit('kick', 1);
  run.hit('snare', 2);
  const s = run.stats();
  assert.equal(s.hits, 3);
  assert.equal(s.steps, 3);
  assert.equal(s.clean, 2);
  assert.equal(s.wrong, 1);
  assert.equal(s.miss, 0);
  assert.equal(s.score, 67);
});

test('the pace is the player’s tempo against the chart’s', () => {
  const onTime = create([note('kick', 0), note('kick', 1), note('kick', 2), note('kick', 3)]);
  onTime.hit('kick', 10); onTime.hit('kick', 11); onTime.hit('kick', 12);
  assert.ok(Math.abs(onTime.pace() - 1) < 1e-6);
  const half = create([note('kick', 0), note('kick', 1), note('kick', 2)]);
  half.hit('kick', 0); half.hit('kick', 2); half.hit('kick', 4);
  assert.ok(Math.abs(half.pace() - 0.5) < 1e-6);
  assert.equal(create([note('kick', 0)]).pace(), null, 'one target says nothing about a pace');
});

test('an empty chart opens and stays empty', () => {
  const run = create([]);
  assert.equal(run.count, 0);
  assert.equal(run.t, 0);
  assert.equal(run.limit(), Infinity);
  run.advance(3);
  assert.equal(run.t, 3);
  assert.equal(run.hit('kick', 3).kind, 'extra');
});

test('over a recording, an early strike only says so, and the clock never jumps to the target', () => {
  // early: a quarter beat counts; catchUp: false keeps the clock on real time (app.js passes both with a recording).
  const run = create([note('kick', 1), note('snare', 2.5)], { lead: 0.5, early: 0.25, catchUp: false });
  assert.equal(run.t, 0.5, 'the first target starts half a second off');
  const tooEarly = run.hit('kick', 10);
  assert.equal(tooEarly.kind, 'early', 'half a second ahead is answered, not taken');
  assert.equal(run.index, 0, 'the target still waits');
  assert.equal(run.t, 0.5, 'and nothing moved');
  const st = run.stats();
  assert.equal(st.hits, 0, 'an early strike is not a hit');
  assert.equal(st.wrong, 0, 'nor a mistake');

  run.advance(0.35);                       // t = 0.85, a sixth of a second before the target
  assert.equal(run.hit('kick', 10.35).kind, 'step', 'inside the window the target is done');
  assert.ok(Math.abs(run.t - 0.85) < 1e-9, 'but the clock is not raised to the target: 0.85, not 1');
  assert.equal(run.limit(), 2.5, 'the next target is measured from where the clock really is');
  assert.equal(run.stats().clean, 1, 'an early answer does not spoil the target');
});

test('without those options a chart still catches up with an early player', () => {
  const run = create([note('kick', 1)], { lead: 0.5 });
  run.advance(0.35);
  assert.equal(run.hit('kick', 10).kind, 'step');
  assert.equal(run.t, 1, 'the clock is taken to the target, as it always was');
  assert.equal(create([note('kick', 1)], { lead: 0.5, early: 0.25 }).hit('kick', 10).kind, 'early', 'early alone is enough to refuse');
});

test('a target of several pads goes down as one, not one note at a time', () => {
  const run = create([note('kick', 0), note('crash', 0), note('snare', 1)]);
  const part = run.hit('kick', 0);
  assert.equal(part.kind, 'part');
  assert.deepEqual(part.notes.map(n => n.pad), ['kick'], 'the pad struck so far is named');
  assert.deepEqual(part.pads, ['crash'], 'and the other pad still waits');
  const step = run.hit('crash', 0);
  assert.equal(step.kind, 'step');
  assert.deepEqual(step.notes.map(n => n.pad).sort(), ['crash', 'kick'], 'every note of the moment comes back at once');
});
