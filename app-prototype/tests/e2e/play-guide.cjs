// The 演奏指导: before the first play-along that is not a demonstration, and from the game's ⓘ button over a
// paused game.
//   drums  the free page's 鼓位引导 entire (guide.js, BeatGuide.openPlay): 认识鼓垫 → 对应鼓位 → 记住鼓点, then
//          04 对应鼓轨, where the eight zones line up under the game's lanes and a note waits for each
//   piano  play-guide.js (BeatPlayGuide) on its eight keys: 认清琴键 → 看准时机 → 开始之前; the drums fall back
//          to it where guide.js, a module, does not load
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

const dg = '#drum-guide', pg = '#play-guide', kg = '#piano-guide';
const drumKey = 'beatlab-play-guide-seen-3', pianoKey = 'beatlab-piano-guide-seen-1';
const keyOf = { hat: 'a', crash: 's', snare: 'd', tomHi: 'f', kick: 'h', tomMid: 'j', tomLo: 'k', ride: 'l' };
// The notes wait in lane order, left to right: PADS as app.js orders them (its padInfo).
const LANES = ['hat', 'crash', 'snare', 'tomHi', 'kick', 'tomMid', 'tomLo', 'ride'];
const app = page => page.evaluate(() => BeatLab.getState());
const drums = page => page.evaluate(() => ({ open: BeatGuide.playOpen, free: BeatGuide.isOpen, step: BeatGuide.step }));
const drumText = (page, cls) => page.locator(`${dg} .${cls}`).innerText();
const seen = (page, key) => page.evaluate(k => localStorage.getItem(k), key);
// Steps 1-3 of the piano's 演奏指导, as the free page's 琴键引导, on to 04 对应琴轨 (step 3's button waits for the
// key caps to come back into the mat and light up), until the first note waits.
async function toPianoLanes(page, touch = false) {
  const next = kg + ' [data-pgk="next"]';
  await press(page, next, touch);
  expect(await page.evaluate(() => BeatPianoGuide.step) === 2, 'not on step 2');
  await press(page, next, touch);
  await page.waitForFunction(() => !document.querySelector('#piano-guide .dg-next').disabled, null, { timeout: 20000 });
  expect(await page.locator(kg + ' [data-pgk="next"]').innerText() === '下一步 · 对应琴轨', 'step 3 does not lead to the lanes');
  await press(page, next, touch);
  expect(await page.evaluate(() => BeatPianoGuide.step) === 4, 'not on step 4');
  await page.waitForFunction(() => /现在按/.test(document.querySelector('#piano-guide .dg-status').textContent), null, { timeout: 10000 });
}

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
async function drumsShown(page) {
  await page.locator(dg + '.shown').waitFor();
  await page.waitForFunction(() => BeatGuide.playOpen);
}
const press = (page, sel, touch) => (touch ? page.locator(sel).tap() : page.locator(sel).click());
// Steps 1–3 of the drums' guide, as the free page's 鼓位引导: on to 04 对应鼓轨 once the patterns have flown out,
// come back into the mat and lit up one by one (step 3's button waits for that), until the first note waits.
async function toLanes(page, touch = false) {
  const next = dg + ' [data-dg="next"]';
  await press(page, next, touch);
  expect((await drums(page)).step === 2, 'not on step 2');
  await press(page, next, touch);
  expect((await drums(page)).step === 3 && await page.locator(next).isDisabled(), 'step 3 does not wait for the merge');
  await page.waitForFunction(() => !document.querySelector('#drum-guide .dg-next').disabled, null, { timeout: 15000 });
  await press(page, next, touch);
  expect((await drums(page)).step === 4, 'not on step 4');
  await page.waitForFunction(() => /现在敲/.test(document.querySelector('#drum-guide .dg-status').innerText), null, { timeout: 8000 });
}
// A pattern under its lane (step 4), by the pad's name.
const lanePill = (page, name) => page.locator(`${dg} .dg-pill[aria-label^="${name}，"]`);
// The overlay fades in over 0.3 s and the patterns move for a while: a picture waits for both.
async function shot(page, file) { await sleep(450); await page.screenshot({ path: path.join(OUT, file) }); }
async function noOverflow(page, root, label) {
  const o = await page.evaluate(sel => ({ sw: document.documentElement.scrollWidth, w: innerWidth, gw: document.querySelector(sel).scrollWidth }), root);
  expect(o.sw <= o.w && o.gw <= o.w, label + ' overflows sideways: ' + JSON.stringify(o));
}
async function inView(page, selector, label) {
  const b = await page.locator(selector).first().boundingBox();
  const vp = page.viewportSize();
  expect(b && b.y >= 0 && b.y + b.height <= vp.height + 0.5 && b.x >= 0 && b.x + b.width <= vp.width + 0.5, label + ' is not inside the viewport: ' + JSON.stringify(b));
}
// A Do through the sensor path exactly when the next note of the piano's 看准时机 reaches the line.
async function onTime(page, pad) {
  await page.waitForFunction(() => BeatPlayGuide.nextNoteAt !== null);
  const at = await page.evaluate(() => BeatPlayGuide.nextNoteAt);
  await page.waitForFunction(t => performance.now() >= t, at, { polling: 'raf', timeout: 8000 });
  await page.evaluate(([t, p]) => BeatLab.receiveHit({ pad: p, velocity: 0.8, at: t }), [at, pad]);
}

(async () => {
  await withApp(APP, PORT, async ({ browser, base }) => {
    await check('drums, first 开始演奏: the 鼓位引导 opens before the count-in with a fourth step; Space stays in it; the free page keeps three steps', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-action="start-play"]').click();
      await drumsShown(page);
      const s = await app(page);
      expect(s.page === 'lessons' && !s.session, 'the game started under the guide: ' + JSON.stringify({ page: s.page, session: s.session }));
      expect(!(await page.locator('#dialog').evaluate(d => d.open)), 'the settings dialog is still open');
      const d = await drums(page);
      expect(d.open && !d.free && d.step === 1, 'not the play mode on step 1: ' + JSON.stringify(d));
      expect(await page.locator(dg + ' .dg-progress li:visible').count() === 4, 'the header does not show four steps');
      expect(await drumText(page, 'dg-brand span') === '演奏指导', 'brand: ' + await drumText(page, 'dg-brand span'));
      expect(/STEP 1 \/ 4/.test(await drumText(page, 'dg-eyebrow')), 'eyebrow: ' + await drumText(page, 'dg-eyebrow'));
      expect(await page.locator(dg + ' [data-dg="skip"]').innerText() === '跳过指导', 'skip label');
      expect(await seen(page, drumKey) === null, 'marked seen before it was closed');
      await shot(page, 'drums-step1.png');
      // Space must not start or pause anything underneath (on a focused button it is that button's own key)
      await page.locator('#dg-title').focus();
      await page.keyboard.press('Space');
      expect((await drums(page)).step === 1 && (await app(page)).page === 'lessons', 'Space changed the guide or the page');
      // the free page's own 鼓位引导 keeps its three steps (04 对应鼓轨 is the play-along's)
      await page.locator(dg + ' [data-dg="close"]').click();
      await page.waitForFunction(() => !BeatGuide.playOpen && document.querySelector('#dialog').open);
      await page.locator('#dialog [data-action="close-dialog"]').click();
      await page.evaluate(() => window.dispatchEvent(new Event('beatlab:open-guide')));
      await page.waitForFunction(() => BeatGuide.isOpen);
      await page.locator(dg + '.shown').waitFor();
      expect(await page.locator(dg + ' .dg-progress li:visible').count() === 3, 'the free page shows the fourth step');
      expect(await drumText(page, 'dg-brand span') === '鼓位引导', 'free brand');
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'game not started under it; 4 steps, 演奏指导; Space kept; free page 3 steps';
    });

    await check('drums, 04 对应鼓轨: a note waits in each lane until its zone is struck (sensor, key, tap); 开始演奏 starts with the chosen settings; next time no guide', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-difficulty="normal"]').click();
      await page.locator('#dialog [data-action="start-play"]').click();
      await drumsShown(page);
      await toLanes(page);
      expect(/即将演奏/.test(await drumText(page, 'dg-song')) && /关卡练习 · 原速/.test(await drumText(page, 'dg-song')), 'song line: ' + await drumText(page, 'dg-song'));
      expect(/已对上 0 \/ 8.*踩镲.*鼓垫从左数第 1 个.*A/.test(await drumText(page, 'dg-status')), 'first target: ' + await drumText(page, 'dg-status'));
      expect(await page.locator(dg + ' .dg-mark').isVisible(), 'the zone to strike is not outlined on the mat');
      await shot(page, 'drums-step4.png');
      // a wrong zone, through the sensor path
      await page.evaluate(() => BeatLab.receiveHit({ pad: 'tomLo', velocity: 0.8 }));
      expect(/这是低音通鼓.*找踩镲/.test(await drumText(page, 'dg-judge')), 'wrong zone: ' + await drumText(page, 'dg-judge'));
      expect(/已对上 0 \/ 8/.test(await drumText(page, 'dg-status')), 'a wrong zone counted');
      // the eight, in turn: the sensor, a key, a tap on the pattern under the lane
      const names = Object.fromEntries((await page.evaluate(() => BeatLab.pads)).map(p => [p.id, p.name]));
      for (const [i, id] of LANES.entries()) {
        if (i % 3 === 0) await page.evaluate(p => BeatLab.receiveHit({ pad: p, velocity: 0.8 }), id);
        else if (i % 3 === 1) await page.keyboard.press(keyOf[id]);
        else await lanePill(page, names[id]).click();
        if (i < LANES.length - 1) expect(new RegExp(`已对上 ${i + 1} / 8.*${names[LANES[i + 1]]}`).test(await drumText(page, 'dg-status')), `after ${id}: ` + await drumText(page, 'dg-status'));
      }
      expect(/八条鼓轨都对上了/.test(await drumText(page, 'dg-status')), 'after all eight: ' + await drumText(page, 'dg-status'));
      expect(await page.locator(dg + ' .dg-next.ready').count() === 1, '开始演奏 is not highlighted');
      expect(await page.locator(dg + ' [data-dg="next"]').innerText() === '开始演奏', 'final button');
      await shot(page, 'drums-step4-done.png');
      await page.locator(dg + ' [data-dg="next"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      const s = (await app(page)).session;
      expect(s && !s.demo && s.speed === 1, 'session: ' + JSON.stringify(s));
      expect(!(await drums(page)).open, 'guide still open');
      expect(await seen(page, drumKey) === '1' && await seen(page, pianoKey) === null, 'seen marks: ' + await seen(page, drumKey) + ' / ' + await seen(page, pianoKey));
      // next time: straight into the game
      await page.locator('[data-action="exit-game"]').click();
      await page.locator('#dialog [data-leave]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'lessons');
      await page.locator('[data-lesson]').nth(0).click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(!(await drums(page)).open, 'the guide came again');
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'wrong zone explained; 8 lanes by sensor/key/tap; started at 原速; second song starts directly';
    });

    await check('drums: ✕ / Esc goes back to the settings dialog; a demonstration never shows the guide; the dialog link opens it any time', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-action="start-demo"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect((await app(page)).session.demo && !(await drums(page)).open, 'demo showed the guide');
      await page.locator('[data-action="exit-game"]').click();
      await page.locator('#dialog [data-leave]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'lessons');
      await page.locator('[data-lesson]').nth(1).click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await drumsShown(page);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatGuide.playOpen && document.querySelector('#dialog').open);
      expect(await page.locator('#dialog [data-action="start-play"]').count() === 1, 'not back on the settings');
      expect((await app(page)).page === 'lessons', 'page changed');
      await sleep(450);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(!(await drums(page)).open, 'shown again after closing it');
      // a library song's dialog: 先看一遍使用指导
      await page.locator('[data-action="exit-game"]').click();
      await page.locator('#dialog [data-leave]').click();
      await page.locator('[data-nav="library"]').first().click();
      await page.waitForFunction(() => BeatLab.getState().page === 'library');
      await page.locator('[data-song="sunset"]:visible').first().click();
      await passPlayPrompts(page);
      await page.locator('#dialog[open] [data-action="item-guide"]').waitFor();
      await page.locator('#dialog [data-action="item-guide"]').click();
      await drumsShown(page);
      expect((await app(page)).page === 'library', 'the dialog link changed the page');
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'demo direct; Esc back to the dialog, then 开始演奏 starts directly; the link opens it again';
    });

    await check('full song: 跳过 starts the music game; ⓘ pauses it, hits stay in the guide, closing keeps it paused', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await drumsShown(page);
      await page.locator(dg + ' [data-dg="skip"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
      expect(await seen(page, drumKey) === '1', 'skip did not mark it seen');
      await page.locator('[data-action="play-guide"]').click();
      await drumsShown(page);
      const paused = await app(page);
      expect(paused.session.paused, 'the game is not paused under the guide');
      expect(await page.locator(dg + ' [data-dg="skip"]').isHidden(), 'skip shows in review mode');
      const before = JSON.stringify(paused.session.stats);
      for (const k of ['h', 'd', 'a']) await page.keyboard.press(k);
      await page.evaluate(() => BeatLab.receiveHit({ pad: 'kick' }));
      await page.locator('#dg-title').focus();
      await page.keyboard.press('Space');
      const during = await app(page);
      expect((await drums(page)).step === 1, 'Space moved the guide on');
      expect(during.session.paused && JSON.stringify(during.session.stats) === before, 'the game moved under the guide: ' + JSON.stringify(during.session));
      await toLanes(page);
      expect(/已暂停/.test(await drumText(page, 'dg-song')), 'review song line: ' + await drumText(page, 'dg-song'));
      expect(await page.locator(dg + ' [data-dg="next"]').innerText() === '回到演奏', 'final button in review mode');
      await shot(page, 'drums-review-step4.png');
      await page.locator(dg + ' [data-dg="next"]').click();
      await page.waitForFunction(() => !BeatGuide.playOpen);
      const after = await app(page);
      expect(after.page === 'game' && after.session.paused && JSON.stringify(after.session.stats) === before, 'not paused and unchanged after closing');
      expect(await page.evaluate(() => document.activeElement?.dataset.action) === 'play-guide', 'focus did not return to ⓘ');
      await page.locator('#stage-message [data-action="pause-game"]').click();
      await page.waitForFunction(() => !BeatLab.getState().session.paused, null, { timeout: 8000 });
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'skip → music game; review over a paused game, 回到演奏; resumed with 继续演奏';
    });

    await check('piano: its 演奏指导 is the free page\'s 琴键引导 and then 04 对应琴轨 (piano-guide.js), remembered apart from the drums', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await page.goto(base + '/');
      await page.locator('[data-nav="library"]').first().click();
      await page.locator('[data-instrument="piano"]').first().click();
      await page.locator('[data-piano-song]').first().click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.locator(kg + '.shown').waitFor();
      expect(await page.evaluate(() => BeatPianoGuide.playOpen && !BeatPianoGuide.isOpen && !BeatPlayGuide.isOpen && !BeatGuide.playOpen), 'not the piano\'s own 演奏指导');
      expect((await app(page)).page !== 'game', 'the game started under the guide');
      const progress = (await page.locator(kg + ' .dg-progress').innerText()).replace(/\s+/g, ' ');
      expect(/认识琴键.*对应琴位.*记住琴键.*对应琴轨/.test(progress), 'progress: ' + progress);
      expect(await page.locator(kg + ' .dg-brand span').innerText() === '演奏指导', 'brand');
      // steps 1-3 as the 琴键引导: the mat, its key caps onto the 3D keyboard, back into the mat lit one by one
      await toPianoLanes(page);
      expect(/即将演奏 《小星星》/.test(await page.locator(kg + ' .dg-song').innerText()), 'song line: ' + await page.locator(kg + ' .dg-song').innerText());
      // 04 对应琴轨: the key caps under the lanes, 1 to 1↑ left to right, on screen
      const caps = await page.evaluate(() => [...document.querySelectorAll('#piano-guide .dg-chip')].map(chip => {
        const r = chip.querySelector('.dg-tile').getBoundingClientRect();
        return { x: r.left + r.width / 2, left: r.left, right: r.right, bottom: r.bottom };
      }));
      caps.forEach((c, i) => {
        expect(c.left >= 0 && c.right <= 1440 && c.bottom <= 900, `key cap ${i + 1} off screen`);
        if (i) expect(c.x > caps[i - 1].x + 20, `key cap ${i + 1} is not right of ${i}`);
      });
      // a wrong key is named, the right one takes the waiting note; the notes go 1, 2 … 1↑
      await page.keyboard.press('s');
      expect(/这是2 Re.*找1 Do/.test(await page.locator(kg + ' .dg-judge').innerText()), 'wrong key: ' + await page.locator(kg + ' .dg-judge').innerText());
      for (const k of ['a', 's', 'd', 'f', 'g', 'h', 'j']) await page.keyboard.press(k);
      expect(/已对上 7 \/ 8.*1↑ Do/.test(await page.locator(kg + ' .dg-status').innerText()), 'after seven: ' + await page.locator(kg + ' .dg-status').innerText());
      await page.keyboard.press('8');   // the digits play the keys too
      expect(/八条琴轨都对上了/.test(await page.locator(kg + ' .dg-status').innerText()), 'after eight: ' + await page.locator(kg + ' .dg-status').innerText());
      expect(await page.locator(kg + ' [data-pgk="next"]').innerText() === '开始演奏', 'last button');
      await page.locator(kg + ' [data-pgk="next"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(await page.evaluate(() => BeatLab.getState().session.item) === 'piano-twinkle', 'not the piano game: ' + JSON.stringify(await app(page)));
      expect(await page.locator('.game-pads.piano-pads').count() === 1, 'no piano keys in the game');
      expect(await seen(page, pianoKey) === '1' && await seen(page, drumKey) === null, 'seen marks: ' + await seen(page, pianoKey) + ' / ' + await seen(page, drumKey));
      // ⓘ over the game: the same guide over the paused game, no 跳过, ending on 回到演奏; Esc leaves it paused
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.ready; }, null, { timeout: 10000 });
      await page.locator('[data-action="play-guide"]').click();
      await page.locator(kg + '.shown').waitFor();
      expect(await page.evaluate(() => BeatPianoGuide.playOpen && BeatLab.getState().session.paused), 'ⓘ did not open the piano guide over a paused game');
      expect(await page.locator(kg + ' [data-pgk="skip"]').isHidden(), '跳过 shows over a paused game');
      await page.keyboard.press('Space');
      expect(await page.evaluate(() => BeatLab.getState().session.paused), 'Space reached the game under the guide');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatPianoGuide.playOpen);
      expect(await page.evaluate(() => BeatLab.getState().page === 'game' && BeatLab.getState().session.paused), 'the game did not stay paused');
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'mat → 3D keys → mat → eight lanes found, game started; ⓘ over the paused game; the drums still unseen';
    });

    await check('without piano-guide.js the piano falls back to play-guide.js', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await page.route(/\/piano-guide\.js(\?|$)/, route => route.abort());
      await page.goto(base + '/');
      await page.locator('[data-nav="library"]').first().click();
      await page.locator('[data-instrument="piano"]').first().click();
      await page.locator('[data-piano-song]').first().click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.locator(pg + '.shown').waitFor();
      expect(await page.evaluate(() => !window.BeatPianoGuide && BeatPlayGuide.isOpen), 'not the fallback');
      expect(/认清琴键/.test(await page.locator(pg + ' .pg-progress').innerText()), 'not the keys');
      await page.locator(pg + ' [data-pg="skip"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      await context.close();
      const left = problems.filter(p => !/piano-guide\.js/.test(p));
      expect(!left.length, left.join(' | '));
      return 'play-guide.js keys, skip starts the game';
    });

    await check('without guide.js (a module that did not load) the drums fall back to play-guide.js', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await page.route(/\/guide\.js(\?|$)/, route => route.abort());
      await openLesson(page, base);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.locator(pg + '.shown').waitFor();
      expect(await page.evaluate(() => !window.BeatGuide && BeatPlayGuide.isOpen), 'not the fallback');
      expect(/认清鼓区/.test(await page.locator(pg + ' .pg-progress').innerText()), 'not the drums');
      await page.locator(pg + ' [data-pg="skip"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      await context.close();
      const left = problems.filter(p => !/guide\.js/.test(p));
      expect(!left.length, left.join(' | '));
      return 'play-guide.js drums, skip starts the game';
    });

    await check('every page has 使用指导: 曲库 and 闯关练习 open the drum guide, 钢琴 its keys (learn mode, nothing started); free play its 琴键引导 / 鼓位引导', async () => {
      const { context, page, problems } = await newFirstVisitPage(browser);
      await page.goto(base + '/');
      const open = async (sel, which) => {
        await page.locator(sel).first().click();
        await page.waitForFunction(w => (w === 'drums' ? BeatGuide.playOpen && !BeatGuide.isOpen : BeatPianoGuide.playOpen && !BeatPianoGuide.isOpen), which, { timeout: 8000 });
        await page.locator((which === 'drums' ? dg : kg) + '.shown').waitFor();
        expect(await page.locator((which === 'drums' ? dg : kg) + ' [data-' + (which === 'drums' ? 'dg' : 'pgk') + '="skip"]').isHidden(), which + ': 跳过 shows in learn mode');
        const before = await app(page);
        expect(!before.session && ['library', 'lessons', 'piano', 'free'].includes(before.page), 'a session started under the guide: ' + JSON.stringify(before));
        return before.page;
      };
      // 曲库
      expect(await open('[data-action="page-guide"]:visible', 'drums') === 'library', 'not the library');
      await page.locator(dg + ' [data-dg="close"]').click();
      await page.waitForFunction(() => !BeatGuide.playOpen);
      // 闯关练习
      await page.locator('[data-nav="lessons"]:visible').first().click();
      await page.waitForFunction(() => BeatLab.getState().page === 'lessons');
      expect(await open('[data-action="page-guide"]:visible', 'drums') === 'lessons', 'not the lessons');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatGuide.playOpen);
      expect((await app(page)).page === 'lessons', 'Esc left the lessons page');
      // 钢琴: the free page's 琴键引导 and then 04 对应琴轨, ending on 完成
      await page.locator('[data-nav="library"]').first().click();
      await page.locator('[data-instrument="piano"]').first().click();
      await page.waitForFunction(() => BeatLab.getState().instrument === 'piano');
      expect(await open('[data-action="page-guide"]:visible', 'piano') === 'piano', 'not the piano');
      expect(/对应琴轨/.test(await page.locator(kg + ' .dg-progress').innerText()), 'not the keys guide with its lanes');
      await toPianoLanes(page);
      expect(await page.locator(kg + ' .dg-song').innerText() === '', 'learn mode names a song');
      expect(await page.locator(kg + ' [data-pgk="next"]').innerText() === '完成', 'learn mode does not end on 完成');
      await page.locator(kg + ' [data-pgk="next"]').click();
      await page.waitForFunction(() => !BeatPianoGuide.playOpen);
      expect(!(await app(page)).session && (await app(page)).page === 'piano', 'a session started after 完成');
      // 自由演奏 · 钢琴: its 琴键引导 (piano-guide.js) opens by itself the first time, the button brings it back,
      // and the 3D keyboard comes back to the page afterwards
      await page.locator('[data-action="piano-free"]:visible').first().click();
      await page.waitForFunction(() => BeatLab.getState().page === 'free');
      await page.waitForFunction(() => BeatPianoGuide.isOpen, null, { timeout: 15000 });
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatPianoGuide.isOpen);
      const freeBtn = page.locator('.free-stage-bar [data-action="guide"]:visible');
      expect(await freeBtn.innerText() === '琴键引导' && await freeBtn.getAttribute('data-guide') === 'piano', 'the free page button: ' + await freeBtn.innerText());
      await freeBtn.click();
      await page.waitForFunction(() => BeatPianoGuide.isOpen && !BeatPianoGuide.playOpen && !BeatPlayGuide.isOpen);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatPianoGuide.isOpen);
      await page.waitForFunction(() => document.querySelector('#free-piano')?.classList.contains('has3d'), null, { timeout: 15000 });
      // 自由演奏 · 架子鼓 keeps the free page's own 鼓位引导: on a first visit it opens by itself, the button brings it back
      await page.locator('.mode-switch [data-mode="drum"]').click();
      await page.waitForFunction(() => BeatGuide.isOpen, null, { timeout: 15000 });
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatGuide.isOpen);
      const drumBtn = page.locator('.free-stage-bar [data-action="guide"]:visible');
      expect(await drumBtn.innerText() === '鼓位引导' && await drumBtn.getAttribute('data-guide') === 'drum', 'drum free button: ' + await drumBtn.innerText());
      await drumBtn.click();
      await page.waitForFunction(() => BeatGuide.isOpen);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !BeatGuide.isOpen);
      await context.close();
      expect(!problems.length, problems.join(' | '));
      return 'four pages open their own guide in learn mode; nothing started';
    });

    await check('phone 390×844 and 375×667: the drums\' guide fits, the lanes and their patterns are on screen and take a tap', async () => {
      const notes = [];
      for (const viewport of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) {
        const { context, page, problems } = await newFirstVisitPage(browser, viewport, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
        await openLesson(page, base);
        await page.locator('#dialog [data-action="start-play"]').tap();
        await drumsShown(page);
        const tag = viewport.width + 'x' + viewport.height;
        await noOverflow(page, dg, tag + ' step 1');
        await inView(page, dg + ' [data-dg="next"]', tag + ' next');
        await shot(page, tag + '-drums-step1.png');
        await toLanes(page, true);
        await noOverflow(page, dg, tag + ' step 4');
        await inView(page, dg + ' [data-dg="next"]', tag + ' 开始演奏');
        const names = Object.fromEntries((await page.evaluate(() => BeatLab.pads)).map(p => [p.id, p.name]));
        for (const id of LANES) await inView(page, `${dg} .dg-pill[aria-label^="${names[id]}，"]`, tag + ' ' + id + ' under its lane');
        await lanePill(page, names.hat).tap();
        expect(/已对上 1 \/ 8/.test(await drumText(page, 'dg-status')), tag + ' tap: ' + await drumText(page, 'dg-status'));
        await shot(page, tag + '-drums-step4.png');
        await page.locator(dg + ' [data-dg="next"]').tap();
        await page.waitForFunction(() => BeatLab.getState().page === 'game');
        await page.waitForSelector('[data-action="play-guide"]');
        await inView(page, '[data-action="play-guide"]', tag + ' ⓘ in the game header');
        await context.close();
        expect(!problems.length, problems.join(' | '));
        notes.push(tag);
      }
      return notes.join(', ');
    });

    await check('free piano 琴键引导: the drums three steps for the eight keys — the printed mat, its key caps onto the 3D keyboard, back into the mat lit left to right; the keyboard comes back', async () => {
      const notes = [];
      for (const [vp, touch] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
        const tag = vp.width + 'x' + vp.height;
        const { context, page, problems } = await newFirstVisitPage(browser, vp, touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {});
        const kg = '#piano-guide', next = kg + ' [data-pgk="next"]';
        const state = () => page.evaluate(() => ({ open: BeatPianoGuide.isOpen, step: BeatPianoGuide.step, phase: document.querySelector('#piano-guide').dataset.phase }));
        await page.goto(base + '/?page=free&mode=piano');
        await page.waitForFunction(() => window.BeatPianoGuide && BeatPianoGuide.isOpen, null, { timeout: 15000 });
        await page.locator(kg + '.shown').waitFor();
        expect(!(await page.evaluate(() => BeatGuide.isOpen || BeatGuide.playOpen || BeatPlayGuide.isOpen)), tag + ': another guide opened');
        expect(/电子琴垫/.test(await page.locator('#pgk-title').innerText()), tag + ': step 1 is not the mat');
        expect(await page.locator(kg + ' .dg-card img').evaluate(img => img.complete && img.naturalWidth === 2048), tag + ': the piano mat did not load');
        await page.waitForFunction(() => document.querySelector('#piano-guide .pgk-stage').classList.contains('has3d'), null, { timeout: 15000 });
        // the 3D keyboard's canvas never changes size from here on: a resized WebGL canvas is blank until it is drawn
        // again, and resizing it frame by frame while the keyboard moved aside made steps 2 and 3 flicker
        await page.evaluate(() => {
          window.__resized = 0;
          const canvas = document.querySelector('#piano-guide .pgk-stage canvas');
          new MutationObserver(list => { window.__resized += list.length; }).observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
        });
        // step 2: every key cap lands on its own key, left to right, each with its name and key under it
        await press(page, next, touch);
        await sleep(3400);   // eight caps, 110 ms apart, 1.6 s each (piano-guide.js)
        const caps = await page.evaluate(() => {
          const stage = document.querySelector('#piano-guide .pgk-stage').getBoundingClientRect();
          const tops = BeatPianoKit.tops();
          return BeatPiano.KEYS.map((k, i) => {
            const chip = document.querySelectorAll('#piano-guide .dg-chip')[i];
            const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(chip.style.transform) || [];
            const pill = chip.querySelector('.dg-pill').getBoundingClientRect();
            return { id: k.id, x: Number(m[1]), y: Number(m[2]), key: tops[k.id] && stage.left + tops[k.id].x, pill: [pill.left, pill.right, pill.bottom], text: chip.querySelector('.dg-pill').innerText.replace(/\s+/g, ' ') };
          });
        });
        caps.forEach((c, i) => {
          expect(Math.abs(c.x - c.key) < 4, `${tag}: ${c.id} did not land on its key (${c.x} vs ${c.key})`);
          if (i) expect(c.x > caps[i - 1].x, `${tag}: ${c.id} is not right of ${caps[i - 1].id}`);
          expect(c.pill[0] >= 0 && c.pill[1] <= vp.width && c.pill[2] <= vp.height, `${tag}: ${c.id}'s name is off screen`);
        });
        // a phone has room for the number alone under each key
        expect(caps[0].text.includes('1') && (touch || (caps[0].text.includes('Do') && caps[0].text.includes('A'))), tag + ': first name tag: ' + caps[0].text);
        // the mat never leaves the screen, and the keys are beside it (not under it) and above the words
        const onScreen = await page.evaluate(() => {
          const card = document.querySelector('#piano-guide .dg-card').getBoundingClientRect();
          const copy = document.querySelector('#piano-guide .dg-copy').getBoundingClientRect();
          const tops = Object.values(BeatPianoKit.tops()), fronts = Object.values(BeatPianoKit.points());
          const inCard = p => p.x >= card.left && p.x <= card.right && p.y >= card.top && p.y <= card.bottom;
          return { card: card.left >= 0 && card.right <= innerWidth && card.width > 80 && getComputedStyle(document.querySelector('#piano-guide .dg-card')).opacity > 0.3,
            apart: tops.length === 8 && !tops.some(inCard) && !fronts.some(inCard),
            keys: [...tops, ...fronts].every(p => p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < copy.top) };
        });
        expect(onScreen.card, tag + ': the mat left the screen');
        expect(onScreen.apart, tag + ': a key is under the mat');
        expect(onScreen.keys, tag + ': a key is off screen or under the words');
        await page.screenshot({ path: path.join(OUT, `piano-free-${tag}-2.png`) });
        // a key typed (or tapped) on step 2 lights its cap
        if (touch) await page.locator(kg + ' .dg-pill[data-key="mi"]').tap();
        else await page.keyboard.press('d');
        expect(await page.locator(kg + ' .dg-chip.lit .dg-pill[data-key="mi"]').count() === 1, tag + ': Mi did not light');
        // step 3: back into the mat, then lit one after another; 开始演奏 waits for that
        await press(page, next, touch);
        expect(await page.locator(next).isDisabled(), tag + ': 开始演奏 did not wait for the merge');
        await page.waitForFunction(() => !document.querySelector('#piano-guide .dg-next').disabled, null, { timeout: 15000 });
        expect((await state()).phase === 'ready', tag + ': not ready after the sweep');
        expect(await page.evaluate(() => window.__resized) === 0, tag + ': the 3D canvas was resized on steps 2 and 3 (it flickers)');
        const onMat = await page.evaluate(() => {
          const card = document.querySelector('#piano-guide .dg-card').getBoundingClientRect();
          return [...document.querySelectorAll('#piano-guide .dg-chip')].every(chip => {
            const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(chip.style.transform) || [];
            return m[1] >= card.left && m[1] <= card.right && m[2] >= card.top && m[2] <= card.bottom;
          });
        });
        expect(onMat, tag + ': a key cap is not back on the mat');
        await page.screenshot({ path: path.join(OUT, `piano-free-${tag}-3.png`) });
        await press(page, next, touch);
        await page.waitForFunction(() => !BeatPianoGuide.isOpen);
        expect(await seen(page, 'beatlab-free-piano-guide-seen') === '1', tag + ': not remembered');
        expect(await seen(page, 'beatlab-free-guide-seen') === null, tag + ': the drums\' guide was marked seen');
        await page.waitForFunction(() => document.querySelector('#free-piano')?.classList.contains('has3d'), null, { timeout: 15000 });
        // the next visit goes straight to the keyboard
        await page.reload();
        await page.locator('#free-piano').waitFor();
        await sleep(1500);
        expect(!(await page.evaluate(() => BeatPianoGuide.isOpen)), tag + ': opened again on the next visit');
        await context.close();
        expect(!problems.length, problems.join(' | '));
        notes.push(tag);
      }
      return notes.join(', ') + ': mat → 3D keys → mat, remembered';
    });

    await check('free piano 琴键引导 shares the page\'s keyboard as one scene, like the drums: it comes over and back as it is (no entrance, never off screen) and its camera glides', async () => {
      const notes = [];
      for (const [vp, touch] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 844 }, true]]) {
        const tag = vp.width + 'x' + vp.height;
        const { context, page, problems } = await newPage(browser, vp, touch ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {});
        await page.addInitScript(() => localStorage.setItem('beatlab-free-piano-guide-seen', '1'));
        await page.goto(base + '/?page=free&mode=piano');
        await page.waitForFunction(() => document.querySelector('#free-piano')?.classList.contains('has3d'), null, { timeout: 15000 });
        await sleep(2200);   // the page's entrance is over
        // every frame: where key 1 and key 8 are on screen, how visible the keyboard is, and which root has it
        const record = () => page.evaluate(() => {
          window.__frames = [];
          window.__canvas = window.__canvas || document.querySelector('#free-piano canvas');
          const loop = () => {
            const kit = BeatPianoKit, root = kit.root, pts = kit.points(), canvas = window.__canvas;
            let seen = 1;
            for (let el = canvas; el; el = el.parentElement) seen *= Number(getComputedStyle(el).opacity);
            const r = root ? root.getBoundingClientRect() : { left: 0, top: 0 };
            window.__frames.push({ root: root ? root.id || root.className : '', seen, same: canvas.isConnected && canvas.parentElement === root,
              a: pts.do && [r.left + pts.do.x, r.top + pts.do.y], b: pts.doHi && [r.left + pts.doHi.x, r.top + pts.doHi.y] });
            if (window.__frames.length < 120) requestAnimationFrame(loop);
          };
          requestAnimationFrame(loop);
        });
        const review = async (what) => {
          await page.waitForFunction(() => window.__frames.length >= 120, null, { timeout: 10000 });
          const frames = await page.evaluate(() => window.__frames);
          const keys = await page.evaluate(() => BeatPiano.KEYS.map(k => k.id));
          expect(keys[0] === 'do' && keys[7] === 'doHi', 'the keys are not do … doHi: ' + keys.join(' '));
          let jump = 0, low = 1, spread = Infinity;
          frames.forEach((f, i) => {
            low = Math.min(low, f.seen);
            expect(f.same, `${tag}, ${what}: the keyboard's canvas was replaced or left its root (frame ${i})`);
            if (f.a && f.b) spread = Math.min(spread, Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]));
            const g = frames[i - 1];
            if (g && f.a && g.a) jump = Math.max(jump, Math.hypot(f.a[0] - g.a[0], f.a[1] - g.a[1]), Math.hypot(f.b[0] - g.b[0], f.b[1] - g.b[1]));
          });
          // an entrance starts from far away and above: the keyboard would shrink to a fraction and leap
          expect(low > 0.95, `${tag}, ${what}: the keyboard faded out (opacity ${low.toFixed(2)})`);
          expect(jump < 60, `${tag}, ${what}: the keys leapt ${Math.round(jump)}px in one frame`);
          expect(spread > vp.width * 0.35, `${tag}, ${what}: the keyboard shrank to ${Math.round(spread)}px`);
          return `${what} max ${Math.round(jump)}px/frame`;
        };
        const canvasBefore = await page.evaluate(() => { window.__canvas = document.querySelector('#free-piano canvas'); return !!window.__canvas; });
        expect(canvasBefore, tag + ': no keyboard on the page');
        // open from the page's button
        await record();
        const guide = page.locator('.free-stage-bar [data-action="guide"]');
        if (touch) await guide.tap(); else await guide.click();
        await page.waitForFunction(() => BeatPianoGuide.isOpen);
        const opened = await review('opening');
        expect(await page.evaluate(() => document.querySelector('#piano-guide .pgk-stage canvas') === window.__canvas), tag + ': the guide built a keyboard of its own');
        expect(await page.locator('#free-piano.lent').count() === 1, tag + ': the page did not hide its flat keys while the guide has the keyboard');
        // to step 2 and back out with ✕: the keyboard goes back to the page from beside the mat
        await press(page, '#piano-guide [data-pgk="next"]', touch);
        await sleep(1600);
        await record();
        await press(page, '#piano-guide [data-pgk="close"]', touch);
        await page.waitForFunction(() => !BeatPianoGuide.isOpen);
        const closed = await review('closing');
        const back = await page.evaluate(() => {
          const root = document.querySelector('#free-piano'), canvas = root.querySelector('canvas');
          return { same: canvas === window.__canvas, has3d: root.classList.contains('has3d'), lent: root.classList.contains('lent'),
            fade: canvas.getAnimations().some(a => a.animationName === 'pk-in') };
        });
        expect(back.same && back.has3d, tag + ': the keyboard did not come back to the page as it was');
        expect(!back.lent, tag + ': the page still hides its keys');
        expect(!back.fade, tag + ': the keyboard faded in again on the page');
        await page.screenshot({ path: path.join(OUT, `piano-free-${tag}-back.png`) });
        // leaving the page while the guide is open gives the keyboard up
        await press(page, '.free-stage-bar [data-action="guide"]', touch);
        await page.waitForFunction(() => BeatPianoGuide.isOpen);
        await page.evaluate(() => [...document.querySelectorAll('[data-nav]')].find(b => b.dataset.nav !== 'free').click());
        await page.waitForFunction(() => BeatLab.getState().page !== 'free');
        await sleep(400);
        expect(await page.evaluate(() => !BeatPianoGuide.isOpen && !BeatPianoKit.root), tag + ': leaving the page kept the guide or the keyboard');
        await context.close();
        expect(!problems.length, problems.join(' | '));
        notes.push(`${tag}: ${opened}, ${closed}`);
      }
      return notes.join('; ');
    });

    await check('a returning player (newPage) is not interrupted, on the drums or the piano', async () => {
      const { context, page, problems } = await newPage(browser);
      await openLesson(page, base);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(!(await drums(page)).open, 'the guide opened for a returning drummer');
      await page.locator('[data-action="exit-game"]').click();
      await page.locator('#dialog [data-leave]').click();
      await page.locator('[data-nav="library"]').first().click();
      await page.locator('[data-instrument="piano"]').first().click();
      await page.locator('[data-piano-song]').first().click();
      await passPlayPrompts(page);
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      expect(!(await page.evaluate(() => BeatPlayGuide.isOpen)), 'the guide opened for a returning pianist');
      await context.close();
      expect(!problems.length, problems.join(' | '));
    });

    const failed = results.filter(r => !r.ok);
    console.log('');
    console.log((results.length - failed.length) + ' passed, ' + failed.length + ' failed of ' + results.length + '  (screenshots: ' + OUT + ')');
    if (failed.length) process.exitCode = 1;
  }, { args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
})().catch(e => { console.error('HARNESS FAIL', e.stack || e.message); process.exit(2); });
