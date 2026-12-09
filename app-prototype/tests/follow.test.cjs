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
