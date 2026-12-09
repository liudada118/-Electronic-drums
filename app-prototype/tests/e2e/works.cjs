// 我的作品 end to end: a finished run is kept as its own data (the strikes, never the song), 我的 lists it,
// and one work's page plays the song with the player's own strikes, draws every strike against the beat and
// says what the software teacher heard. Deleting a work keeps its score in 练习记录.
//
//   node tests/e2e/works.cjs [appDir] [port]
//   SHOTS            folder for screenshots (optional)
//   see lib.cjs for PLAYWRIGHT_DIR and BROWSER_PATH
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { withApp, newPage, sleep, passPlayPrompts } = require('./lib.cjs');

const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = Number(process.argv[3] || 8850);
const SHOTS = process.env.SHOTS || '';
let checks = 0;
const pass = text => { checks += 1; console.log('PASS works: ' + text); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); };

(async () => {
  await withApp(APP, PORT, async ({ browser, base }) => {
    const { context, page, problems } = await newPage(browser);
    try {
      await page.goto(base);
      await page.waitForFunction(() => window.BeatLab && window.BeatWorks);

      // ---- a finished run is kept as work data, not as a sound file -------------------------------------------------
      await page.click('[data-nav="lessons"]');
      await page.waitForSelector('[data-lesson="pulse"]');
      await page.click('[data-lesson="pulse"]');
      await passPlayPrompts(page);
      await page.click('#dialog [data-action="start-play"]');
      await page.waitForFunction(() => { const s = window.BeatLab.getState().session; return window.BeatLab.getState().page === 'game' && s && !s.paused; }, null, { timeout: 10000 });
      // A few real key presses while the short lesson runs: the work must hold what was actually played.
      for (const key of ['k', 'k', 'j', 'k', 'k', 'j', 'k', 'k', 'k', 'j']) { await page.keyboard.press(key); await sleep(330); }
      await page.waitForFunction(() => window.BeatLab.getState().page === 'result', null, { timeout: 60000 });
      await shot(page, 'result');
      await page.click('[data-result-choice="local"]');   // a lesson has no board: keep it in 我的 only
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-works')));
      assert.ok(Array.isArray(saved) && saved.length === 1, 'one work after one run: ' + JSON.stringify(saved));
      const work = saved[0];
      assert.equal(work.v, 1);
      assert.equal(work.itemId, 'pulse');
      assert.equal(work.title, '找到第一拍');
      assert.equal(work.kind, 'pattern');
      assert.ok(work.events.length >= 4, 'the strikes are kept: ' + work.events.length);
      assert.ok(work.events.every(event => Array.isArray(event) && event.length === 5), 'each strike is five numbers: time, pad, force, rating, early/late');
      assert.ok(work.bars.length >= 2, 'the bar lines of the chart are kept: ' + JSON.stringify(work.bars));
      assert.ok(!('audio' in work) && !('sound' in work), 'no sound is stored in a work');
      assert.equal(await page.evaluate(() => window.BeatLab.getState().worksCount), 1);
      pass('a finished run is kept as works data: every strike with its time, pad, force and how far from the beat, plus the bar lines');

      // ---- 我的: 练习记录 and 我的作品 are the same run ------------------------------------------------------------
      await page.click('[data-nav="history"]');
      await page.waitForSelector('.me-tabs');
      assert.match(await page.textContent('.me-tabs [data-my-tab="runs"]'), /练习记录/);
      assert.equal(await page.locator('.history-row').count(), 1);
      assert.equal(await page.locator('[data-history-take]').count(), 1, 'the record offers its replay');
      await page.click('[data-my-tab="works"]');
      await page.waitForSelector('.work-card');
      assert.equal(await page.locator('.work-card').count(), 1);
      assert.match(await page.textContent('.work-card'), /找到第一拍/);
      assert.match(await page.textContent('.work-card'), /分/);
      await shot(page, 'mine-works');
      pass('我的 shows the run in 练习记录 and as a card in 我的作品, both opening the same take');

      // ---- one work: the replay, the chart, the teacher ------------------------------------------------------------
      await page.click('[data-my-tab="runs"]');
      await page.click('[data-history-take]');   // the record's headphones button opens the same page
      await page.waitForFunction(() => window.BeatLab.getState().page === 'work');
      const opened = await page.evaluate(() => window.BeatLab.getState().work);
      assert.ok(opened && opened.events === work.events.length, 'the page holds the same take: ' + JSON.stringify(opened));
      assert.ok(await page.locator('.take-teacher li').count() >= 1, 'the teacher says something about the run');
      assert.ok(await page.locator('.take-bar').count() >= 2, 'a button per bar');
      assert.ok(await page.locator('#take-canvas').isVisible());
      const before = await page.locator('#take-canvas').evaluate(canvas => canvas.toDataURL().length);
      assert.ok(before > 1000, 'the chart of strikes was drawn');
      await shot(page, 'take');

      await page.click('#take-play-button');
      await page.waitForFunction(() => { const w = window.BeatLab.getState().work; return w && w.playing; }, null, { timeout: 8000 });
      await sleep(900);
      const played = await page.evaluate(() => window.BeatLab.getState().work);
      assert.ok(played.playing && played.time > 0.1, 'the replay is running: ' + JSON.stringify(played));
      await page.click('#take-play-button');
      await page.waitForFunction(() => { const w = window.BeatLab.getState().work; return w && w.paused; }, null, { timeout: 8000 });
      assert.equal(await page.textContent('#take-play-button'), '继续听', 'the button offers to go on');
      pass('听回放 plays the run from its own strikes; 暂停 stops it and the button offers 继续听');

      // ---- a bar button starts the replay there ---------------------------------------------------------------------
      const barStart = await page.evaluate(() => { const list = JSON.parse(localStorage.getItem('beatlab-works'))[0].bars; return list[1] / 1000; });
      await page.click('[data-take-bar="1"]');
      await page.waitForFunction(() => { const w = window.BeatLab.getState().work; return w && w.playing; }, null, { timeout: 8000 });
      await sleep(200);
      const fromBar = await page.evaluate(() => window.BeatLab.getState().work);
      assert.ok(fromBar.time >= barStart - 0.5, `the replay starts at bar 2 (${barStart} s): ${fromBar.time}`);
      assert.match(await page.textContent('#take-time'), /^0:0[23] /, 'the clock shows the new position');
      await page.click('#take-play-button');   // pause before leaving the page
      pass('a bar button starts the replay at that bar, with the clock and playhead following');

      // ---- 再练一次: the same song, difficulty and speed again -------------------------------------------------------
      await page.click('[data-action="take-again"]');
      await page.waitForFunction(() => { const s = window.BeatLab.getState().session; return s && s.item === 'pulse' && s.speed === 1; }, null, { timeout: 10000 });
      assert.equal(await page.evaluate(() => window.BeatLab.getState().work), null, 'the replay page is gone while playing');
      await page.click('[data-nav="history"]');   // leaving a run in progress asks first
      await page.waitForSelector('#dialog[open]');
      assert.match(await page.textContent('#dialog'), /先离开这段节奏/);
      await page.click('[data-leave="history"]');
      await page.waitForFunction(() => window.BeatLab.getState().page === 'history');
      pass('再练一次 starts the same lesson at the same settings from the work');

      // ---- deleting the work keeps the score in 练习记录 -------------------------------------------------------------
      await page.click('[data-my-tab="works"]');
      await page.waitForSelector('.work-card');
      await page.click('.work-card');
      await page.waitForFunction(() => window.BeatLab.getState().page === 'work');
      await page.click('.take-actions [data-action="take-delete"]');
      await page.waitForSelector('#dialog[open]');
      assert.match(await page.textContent('#dialog'), /删除这个作品/);
      await page.click('#dialog [data-action="take-confirm-delete"]');
      await page.waitForFunction(() => window.BeatLab.getState().page === 'history' && window.BeatLab.getState().myTab === 'works');
      assert.equal(await page.evaluate(() => window.BeatLab.getState().worksCount), 0);
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-works')).length), 0);
      await page.click('[data-my-tab="runs"]');
      assert.equal(await page.locator('.history-row').count(), 1, 'the score stays in 练习记录');
      assert.equal(await page.locator('[data-history-take]').count(), 0, 'and no replay is offered any more');
      pass('deleting a work removes its strikes from this device and keeps the run in 练习记录');

      assert.deepEqual(problems, []);
      console.log(`works: ${checks} checks passed`);
    } finally {
      await context.close();
    }
  });
})().catch(error => { console.error('HARNESS FAIL', error.stack || error.message); process.exitCode = 2; });
