// The follow-along guide (play-guide.js): before the first play-along that is not a demonstration, and
// from the game's ⓘ button over a paused game.
//
//   node tests/e2e/play-guide.cjs [appDir] [port] [screenshotDir]
//
// Runs a private copy of serve.py; no drum and no account. The sensor drum is stood in for by
// BeatLab.receiveHit, the way drum-input.js delivers its hits.
'use strict';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { withApp, newPage, newFirstVisitPage, passPlayPrompts, sleep } = require('./lib.cjs');
const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = process.argv[3] || '8853';
const OUT = process.argv[4] || fs.mkdtempSync(path.join(os.tmpdir(), 'beatlab-play-guide-'));

const results = [];
function record(name, ok, detail) { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  — ' + detail : '')); }
const only = (process.env.ONLY || '').split(',').filter(Boolean);   // ONLY=full,phone: the checks whose names start so
async function check(name, fn) {
  if (only.length && !only.some(o => name.startsWith(o))) return;
  try { const detail = await fn(); record(name, true, detail || ''); }
  catch (error) { record(name, false, String(error.message || error).split('\n').filter(Boolean).slice(0, 3).join(' / ').slice(0, 400)); }
}
function expect(cond, message) { if (!cond) throw new Error(message); }

const guide = '#play-guide';
const seenKey = 'beatlab-play-guide-seen-2';
const keyOf = { hat: 'a', crash: 's', ride: 'd', tomHi: 'f', tomMid: 'h', snare: 'j', kick: 'k', tomLo: 'l' };
const ORDER = ['kick', 'hat', 'snare', 'crash', 'tomHi', 'ride', 'tomMid', 'tomLo'];
const app = page => page.evaluate(() => BeatLab.getState());
const guideState = page => page.evaluate(() => ({ open: BeatPlayGuide.isOpen, step: BeatPlayGuide.step }));
const judge = page => page.locator(guide + ' .pg-judge').innerText();
const status = page => page.locator(guide + ' .pg-status').innerText();
// The control of a pad that is on screen: a zone of the printed mat, or the label over the 3D kit that replaces it.
const padControl = (page, id) => page.locator(`${guide} [data-pg-pad="${id}"]:visible, ${guide} [data-pg-kit="${id}"]:visible`).first();

// The second lesson, through the reminders, up to its 开始演奏. Lessons open in order (course-data.js): the
// first counts as passed on this device, so the second is open.
async function openLesson(page, base, n = 1) {
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.setItem('beatlab-lessons-passed', JSON.stringify(['pulse'])));
  await page.locator('[data-nav="lessons"]').first().click();
  await page.locator('[data-lesson]').nth(n).click();
  await passPlayPrompts(page);
  await page.locator('#dialog [data-action="start-play"]').waitFor();
}
async function shown(page) {
  await page.locator(guide + '.shown').waitFor();
  await page.waitForFunction(() => BeatPlayGuide.isOpen);
}
// A snare hit through the sensor path exactly when the next note reaches the line.
async function onTimeSnare(page) {
  await page.waitForFunction(() => BeatPlayGuide.nextNoteAt !== null);
  const at = await page.evaluate(() => BeatPlayGuide.nextNoteAt);
  await page.waitForFunction(t => performance.now() >= t, at, { polling: 'raf', timeout: 8000 });
  await page.evaluate(t => BeatLab.receiveHit({ pad: 'snare', velocity: 0.8, at: t }), at);
}
// The overlay fades in over 0.3 s and the zones change over 0.2 s: a picture waits for both.
async function shot(page, file) { await sleep(450); await page.screenshot({ path: path.join(OUT, file) }); }
async function noOverflow(page, label) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth, gw: document.querySelector('#play-guide').scrollWidth }));
  expect(o.sw <= o.w && o.gw <= o.w, label + ' overflows sideways: ' + JSON.stringify(o));
}
async function inView(page, selector, label) {
  const b = await page.locator(selector).boundingBox();
  const vp = page.viewportSize();
  expect(b && b.y >= 0 && b.y + b.height <= vp.height + 0.5 && b.x >= 0 && b.x + b.width <= vp.width + 0.5, label + ' is not inside the viewport: ' + JSON.stringify(b));
}

(async () => {
  await withApp(APP, PORT, async ({ browser, base }) => {
    await check('first 开始演奏: the guide opens before the count-in; on-time sensor hit is PERFECT; wrong pad and early hits are explained', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-action="start-play"]').click();
      await shown(page);
      const s = await app(page);
      expect(s.page === 'lessons' && !s.session, 'the game started under the guide: ' + JSON.stringify({ page: s.page, session: s.session }));
      expect(!(await page.locator('#dialog').evaluate(d => d.open)), 'the settings dialog is still open');
      expect((await guideState(page)).step === 1, 'not on step 1');
      expect(await page.locator(guide + ' .pg-zone.target').getAttribute('data-pg-pad') === 'snare', 'step 1 does not point at the snare');
      expect(await page.evaluate(k => localStorage.getItem(k), seenKey) === null, 'marked seen before it was closed');
      await shot(page, 'desktop-step1.png');
      // a wrong zone
      await page.keyboard.press(keyOf.hat);
      expect(/这是踩镲/.test(await judge(page)), 'wrong pad: ' + await judge(page));
      // Space must not start or pause anything underneath (on a focused button it is that button's own key)
      await page.locator('#pg-title').focus();
      await page.keyboard.press('Space');
      expect((await guideState(page)).step === 1, 'Space moved the guide on');
      expect((await app(page)).page === 'lessons' && (await guideState(page)).open, 'Space changed the page');
      // on time, through the sensor path
      await onTimeSnare(page);
      expect(/PERFECT/.test(await judge(page)), 'on-time hit: ' + await judge(page));
      expect(/准时命中 1 \/ 3/.test(await status(page)), 'status: ' + await status(page));
      // far too early: 0.25 s before the next note
      await page.waitForFunction(() => BeatPlayGuide.nextNoteAt !== null && BeatPlayGuide.nextNoteAt - performance.now() > 400, null, { polling: 'raf', timeout: 8000 });
      const at = await page.evaluate(() => BeatPlayGuide.nextNoteAt - 250);
      await page.waitForFunction(t => performance.now() >= t, at, { polling: 'raf', timeout: 8000 });
      await page.evaluate(t => BeatLab.receiveHit({ pad: 'snare', at: t }), at);
      expect(/早了/.test(await judge(page)), 'early hit: ' + await judge(page));
      await onTimeSnare(page); await onTimeSnare(page);
      await page.waitForFunction(() => /准时命中 2 \/ 3|节奏找到了/.test(document.querySelector('#play-guide .pg-status').innerText));
      await onTimeSnare(page);
      expect(/节奏找到了/.test(await status(page)), 'three on-time hits: ' + await status(page));
      expect(await page.locator(guide + ' .pg-next.ready').count() === 1, 'next is not highlighted');
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'game not started under the guide; wrong pad, early and PERFECT judged; 3 hits complete the step';
    });

    await check('step 2 finds all eight zones by tap and key; step 3 starts the play-along with the chosen settings; next time no guide', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-difficulty="normal"]').click();
      await page.locator('#dialog [data-speed="0.75"]').click();
      await page.locator('#dialog [data-action="start-play"]').click();
      await shown(page);
      await page.locator(guide + ' [data-pg="next"]').click();
      expect((await guideState(page)).step === 2, 'not on step 2');
      // a wrong zone by tap, then the right one by tap
      await padControl(page, 'tomLo').dispatchEvent('pointerdown');
      expect(/这是低音通鼓.*找底鼓/.test(await judge(page)), 'wrong tap: ' + await judge(page));
      await padControl(page, 'kick').click();
      expect(/已找到 1 \/ 8/.test(await status(page)), 'after the kick: ' + await status(page));
      expect(await page.locator(guide + ' .pg-zone.target').getAttribute('data-pg-pad') === 'hat', 'the second target is not the hi-hat');
      await shot(page, 'desktop-step2.png');
      for (const id of ORDER.slice(1)) await page.keyboard.press(keyOf[id]);
      expect(/八个鼓区都认识了/.test(await status(page)), 'after all eight: ' + await status(page));
      await page.locator(guide + ' [data-pg="next"]').click();
      expect((await guideState(page)).step === 3, 'not on step 3');
      expect(await page.locator(guide + ' .pg-tips li').count() === 4, 'four tips');
      const song = await page.locator(guide + ' .pg-text').innerText();
      expect(/即将演奏/.test(song) && /关卡练习 · 0.75×/.test(song), 'song line: ' + song);
      expect(/开始演奏/.test(await page.locator(guide + ' [data-pg="next"]').innerText()), 'final button');
      await shot(page, 'desktop-step3.png');
      await page.locator(guide + ' [data-pg="next"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      const s = (await app(page)).session;
      expect(s && !s.demo && s.speed === 0.75, 'session: ' + JSON.stringify(s));
      expect(!(await guideState(page)).open, 'guide still open');
      expect(await page.evaluate(k => localStorage.getItem(k), seenKey) === '1', 'not marked seen');
      // next time: straight into the game
      await page.locator('[data-action="exit-game"]').click();
      await page.locator('#dialog [data-leave]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'lessons');
      await page.locator('[data-lesson]').nth(0).click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(!(await guideState(page)).open, 'the guide came again');
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return '8 zones by tap and key; started at 0.75× after the guide; second song starts directly';
    });

    await check('✕ / Esc goes back to the settings dialog; a demonstration never shows the guide', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-action="start-demo"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect((await app(page)).session.demo && !(await guideState(page)).open, 'demo showed the guide');
      await page.locator('[data-action="exit-game"]').click();
      await page.locator('#dialog [data-leave]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'lessons');
      await page.locator('[data-lesson]').nth(1).click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await shown(page);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatPlayGuide.isOpen && document.querySelector('#dialog').open);
      expect(await page.locator('#dialog [data-action="start-play"]').count() === 1, 'not back on the settings');
      expect((await app(page)).page === 'lessons', 'page changed');
      await sleep(450);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(!(await guideState(page)).open, 'shown again after closing it');
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'demo direct; Esc back to the dialog, then 开始演奏 starts directly';
    });

    await check('full song: 跳过 starts the music game; ⓘ pauses it, hits stay in the guide, Space does not resume, closing keeps it paused', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await shown(page);
      expect(/跳过/.test(await page.locator(guide + ' [data-pg="skip"]').innerText()), 'no skip button in start mode');
      await page.locator(guide + ' [data-pg="skip"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
      expect(await page.evaluate(k => localStorage.getItem(k), seenKey) === '1', 'skip did not mark it seen');
      await page.locator('[data-action="play-guide"]').click();
      await shown(page);
      const paused = await app(page);
      expect(paused.session.paused, 'the game is not paused under the guide');
      expect(await page.locator(guide + ' [data-pg="skip"]').isHidden(), 'skip shows in review mode');
      const before = JSON.stringify(paused.session.stats);
      for (const k of ['k', 'j', 'a']) await page.keyboard.press(k);
      await page.evaluate(() => BeatLab.receiveHit({ pad: 'kick' }));
      await page.locator('#pg-title').focus();
      await page.keyboard.press('Space');
      expect((await guideState(page)).step === 1, 'Space moved the guide on');
      const during = await app(page);
      expect(during.session.paused && JSON.stringify(during.session.stats) === before, 'the game moved under the guide: ' + JSON.stringify(during.session));
      await page.locator(guide + ' [data-pg="next"]').click();
      await page.locator(guide + ' [data-pg="next"]').click();
      const tip = await page.locator(guide + ' .pg-tips').innerText();
      expect(/前奏/.test(tip), 'full-song count-in tip: ' + tip);
      expect(/回到演奏/.test(await page.locator(guide + ' [data-pg="next"]').innerText()), 'final button in review mode');
      await shot(page, 'desktop-review-step3.png');
      await page.locator(guide + ' [data-pg="next"]').click();
      await page.waitForFunction(() => !BeatPlayGuide.isOpen);
      const after = await app(page);
      expect(after.page === 'game' && after.session.paused, 'not paused on the game page after closing');
      expect(await page.evaluate(() => document.activeElement?.dataset.action) === 'play-guide', 'focus did not return to ⓘ');
      await page.locator('#stage-message [data-action="pause-game"]').click();
      await page.waitForFunction(() => !BeatLab.getState().session.paused, null, { timeout: 8000 });
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'skip → music game; review over a paused game; resumed with 继续演奏';
    });

    await check('phone 390×844 and 375×667: no sideways overflow, buttons and the mat on screen, tips readable', async () => {
      const notes = [];
      for (const viewport of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) {
        const { context, page, problems } = await newFirstVisitPage(browser, viewport, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
        await openLesson(page, base);
        await page.locator('#dialog [data-action="start-play"]').click();
        await shown(page);
        const tag = viewport.width + 'x' + viewport.height;
        await noOverflow(page, tag + ' step 1');
        await inView(page, guide + ' [data-pg="next"]', tag + ' next');
        const snare = `${guide} [data-pg-pad="snare"]:visible, ${guide} [data-pg-kit="snare"]:visible`;
        await inView(page, snare, tag + ' snare zone');
        const h = await padControl(page, 'snare').boundingBox();
        expect(h.height >= 24 && h.width >= 40, tag + ' the snare control is too small: ' + JSON.stringify(h));
        await padControl(page, 'snare').tap();
        await shot(page, tag + '-step1.png');
        await page.locator(guide + ' [data-pg="next"]').tap();
        await shot(page, tag + '-step2.png');
        await page.locator(guide + ' [data-pg="next"]').tap();
        await noOverflow(page, tag + ' step 3');
        await inView(page, guide + ' [data-pg="next"]', tag + ' start');
        await shot(page, tag + '-step3.png');
        await page.locator(guide + ' [data-pg="next"]').tap();
        await page.waitForFunction(() => BeatLab.getState().page === 'game');
        await page.waitForSelector('[data-action="play-guide"]');
        await inView(page, '[data-action="play-guide"]', tag + ' ⓘ in the game header');
        await context.close();
        expect(!problems.length, problems.join(' | '));
        notes.push(tag);
      }
      return notes.join(', ');
    });

    await check('a returning player (newPage) is not interrupted', async () => {
      const { context, page, problems } = await newPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(!(await guideState(page)).open, 'the guide opened for a returning player');
      await context.close();
      expect(!problems.length, problems.join(' | '));
    });

    const failed = results.filter(r => !r.ok);
    console.log('');
    console.log((results.length - failed.length) + ' passed, ' + failed.length + ' failed of ' + results.length + '  (screenshots: ' + OUT + ')');
    if (failed.length) process.exitCode = 1;
  }, { args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
})().catch(e => { console.error('HARNESS FAIL', e.stack || e.message); process.exit(2); });
