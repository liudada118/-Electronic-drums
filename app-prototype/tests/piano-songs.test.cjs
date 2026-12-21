'use strict';
// The piano side's songs (piano.js): fifty, each readable to the last token, and on the leaderboard like the drum's.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Piano = require('../piano.js');

const TOKEN = /^([0-8](?:\+[1-8])*)(_*)(\.?)(-*)$/;   // piano.js parse()
const CHORDS = new Set(['C', 'Dm', 'Em', 'F', 'G', 'Am']);

test('fifty songs, each with its own id, a full melody, its chords and a cover', () => {
  assert.equal(Piano.SONGS.length, 50);
  const ids = Piano.SONGS.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of Piano.SONGS) {
    assert.match(s.id, /^piano-[a-z0-9-]+$/, s.id);
    assert.ok(s.title && s.en && s.genre && s.origin && s.desc, s.id);
    assert.ok([1, 2, 3].includes(s.level), s.id);
    const tokens = s.melody.trim().split(/\s+/);
    tokens.forEach(token => assert.match(token, TOKEN, `${s.id}: ${token}`));
    const beats = Piano.parse(s.melody).beats;
    assert.equal(beats % 4, 0, `${s.id}: ${beats} beats`);
    const cells = s.chords.trim().split(/\s+/);
    assert.equal(cells.length, beats / 4, `${s.id}: one chord cell per bar`);
    cells.forEach(cell => cell.split(':').forEach(name => assert.ok(CHORDS.has(name), `${s.id}: ${name}`)));
    for (const difficulty of ['easy', 'normal']) {
      const chart = Piano.createChart(s, { difficulty });
      assert.ok(chart.notes.length > 0 && chart.notes.every(n => Piano.IDS.includes(n.pad) && Number.isFinite(n.time)), s.id);
    }
  }
});

test('the exported charts cover every piano song at every board key', () => {
  const file = path.join(__dirname, '..', '..', 'account-service', 'charts', 'all_charts.json');
  const charts = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const s of Piano.SONGS) {
    for (const difficulty of ['easy', 'normal']) {
      for (const [speed, key] of [[0.75, '0.75'], [1, '1.0'], [1.25, '1.25']]) {
        const saved = charts[`${s.id}:${difficulty}:${key}`];
        assert.ok(saved, `${s.id}:${difficulty}:${key} missing — run node tools/export-charts.cjs`);
        const chart = Piano.createChart(s, { difficulty, speed });
        assert.deepEqual(saved.notes.map(n => [n.id, n.pad, n.time]), chart.notes.map(n => [n.id, n.pad, n.time]), `${s.id}:${difficulty}:${key} is stale — run node tools/export-charts.cjs`);
      }
    }
  }
});
