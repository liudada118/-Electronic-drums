'use strict';
// 原创跟练 on the drum side: drum-songs.js lists the songs, engine.js plays their grooves.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PADS, PATTERNS, createChart } = require('../engine.js');
const SONGS = require('../drum-songs.js');
const course = require('../course-data.js');

const pads = chart => chart.notes.reduce((used, n) => used.add(n.pad), new Set());
const SOFT_OLD = ['jazz', 'lofi'];

test('fifty songs, each with its own id, a known groove and a cover', () => {
  assert.equal(SONGS.length, 50);
  const ids = SONGS.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  // The first six keep their place and their charts (leaderboards are filed under these ids).
  assert.deepEqual(ids.slice(0, 6), ['sunset', 'neon', 'city', 'moon', 'pulse', 'blue']);
  const lessonIds = new Set((course.lessons || []).map(l => l.id));
  for (const s of SONGS) {
    assert.match(s.id, /^[a-z0-9-]{1,40}$/, s.id);
    assert.ok(!s.id.startsWith('piano-') && !s.id.startsWith('full-') && !s.id.startsWith('lesson-'), s.id);
    if (s.id !== 'pulse') assert.ok(!lessonIds.has(s.id), `${s.id} is a lesson id`);
    assert.ok(PATTERNS.includes(s.pattern), `${s.id}: unknown pattern ${s.pattern}`);
    assert.ok(s.title && s.en && s.genre && s.desc, s.id);
    assert.ok([1, 2, 3].includes(s.level), s.id);
    assert.ok(Number.isInteger(s.bars) && s.bars >= 4 && s.bars <= 32 && s.bars % 4 === 0, s.id);
    assert.ok(s.bpm >= 60 && s.bpm <= 150, s.id);
    // the three board speeds stay inside the engine's tempo range
    assert.ok(Math.round(s.bpm * 0.75) >= 40 && Math.round(s.bpm * 1.25) <= 180, s.id);
    assert.equal(s.artist, 'JQTempo');
    assert.equal(s.status, 'ready');
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', `cover-${s.cover}.svg`)), `${s.id}: no cover`);
  }
  assert.ok(new Set(SONGS.map(s => s.pattern)).size >= PATTERNS.length, 'every groove is used by some song');
});

test('every groove stays playable on eight pads at both difficulties', () => {
  for (const pattern of PATTERNS) {
    for (const bars of [4, 8, 12, 16]) {
      const easy = createChart({ bpm: 100, bars, difficulty: 'easy', pattern });
      const normal = createChart({ bpm: 100, bars, difficulty: 'normal', pattern });
      for (const chart of [easy, normal]) {
        assert.ok(chart.notes.length >= bars * 2, `${pattern}: enough cues`);
        assert.ok(chart.notes.every(n => PADS.includes(n.pad)), pattern);
        assert.ok(chart.notes.every(n => n.time >= 0 && n.time < chart.duration), pattern);
        assert.ok(chart.notes.every(n => n.velocity > 0 && n.velocity <= 1), pattern);
        const keys = chart.notes.map(n => `${n.pad}:${n.time}`);
        assert.equal(new Set(keys).size, keys.length, `${pattern}: no repeated cue`);
        assert.ok(chart.notes.every((n, i) => n.id === `n${i}`), pattern);
        assert.deepEqual(chart, createChart({ bpm: 100, bars, difficulty: chart === easy ? 'easy' : 'normal', pattern }), `${pattern}: deterministic`);
      }
      assert.equal(new Set(easy.notes.map(n => n.time)).size, easy.notes.length, `${pattern} easy: one pad at a time`);
      const together = new Map();
      normal.notes.forEach(n => together.set(n.time, (together.get(n.time) || 0) + 1));
      assert.ok(Math.max(...together.values()) <= 2, `${pattern} normal: at most two pads at once`);
      assert.notEqual(easy.notes[0].pad, 'crash', `${pattern}: the first easy cue is never a crash`);
      // the crash only ever opens a bar, and in 基础 it stands alone
      const beat = 60 / 100;
      easy.notes.concat(normal.notes).filter(n => n.pad === 'crash').forEach(n => assert.ok(Math.abs(n.time / (beat * 4) - Math.round(n.time / (beat * 4))) < 1e-6, `${pattern}: crash off the bar line`));
      // one time-keeping cymbal per groove: ride in the soft ones (which have no crash), hi-hat elsewhere
      if (!['pop', 'electro', 'funk', 'lofi', 'rock', 'jazz'].includes(pattern)) {
        assert.ok(!(pads(normal).has('hat') && pads(normal).has('ride')), `${pattern}: hat and ride mixed`);
        if (pads(normal).has('ride')) assert.ok(!pads(normal).has('crash') && !pads(easy).has('crash'), `${pattern}: a soft groove with a crash`);
      } else if (bars === 8) {
        assert.equal(pads(normal).has('ride'), SOFT_OLD.includes(pattern), pattern);
      }
    }
  }
});

test('the new grooves are not the old ones under another name, nor each other', () => {
  const shapes = new Map();
  for (const pattern of PATTERNS) {
    const shape = ['easy', 'normal'].map(d => createChart({ bpm: 100, bars: 8, difficulty: d, pattern }).notes.map(n => `${n.pad}@${n.time}`).join(',')).join('|');
    assert.ok(!shapes.has(shape), `${pattern} plays the same as ${shapes.get(shape)}`);
    shapes.set(shape, pattern);
  }
});

test('an unknown pattern still falls back to the pop groove, as before', () => {
  assert.deepEqual(createChart({ bpm: 90, bars: 8, pattern: 'nope' }), createChart({ bpm: 90, bars: 8, pattern: 'pop' }));
  // lessons ignore the written-out grooves
  assert.deepEqual(createChart({ bpm: 80, bars: 4, lesson: 'pulse', pattern: 'disco' }), createChart({ bpm: 80, bars: 4, lesson: 'pulse' }));
});

test('the exported charts cover every song at every board key', () => {
  const file = path.join(__dirname, '..', '..', 'account-service', 'charts', 'all_charts.json');
  const charts = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const s of SONGS) {
    for (const difficulty of ['easy', 'normal']) {
      for (const [speed, key] of [[0.75, '0.75'], [1, '1.0'], [1.25, '1.25']]) {
        const saved = charts[`${s.id}:${difficulty}:${key}`];
        assert.ok(saved, `${s.id}:${difficulty}:${key} missing — run node tools/export-charts.cjs`);
        const chart = createChart({ bpm: Math.round(s.bpm * speed), bars: s.bars, difficulty, pattern: s.pattern });
        assert.deepEqual(saved.notes.map(n => [n.pad, n.time]), chart.notes.map(n => [n.pad, n.time]), `${s.id}:${difficulty}:${key} is stale — run node tools/export-charts.cjs`);
      }
    }
  }
});
