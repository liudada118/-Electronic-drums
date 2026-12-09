// Browser checks for the full-song feature: the free play-along player, the guided mode with drum cues,
// and the things that must not change. Every check uses real mouse, keyboard or touch input.
//
//   node tests/e2e/full-songs.cjs [appDir] [port] [only=name,name]
//
// appDir defaults to this project; pointing it at an older copy shows which checks failed before a fix.
// Requirements and environment variables: see lib.cjs. The script starts its own preview server on
// `port` (default 8841, must be free) and never touches a preview that is already running.
'use strict';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { withApp, newReturningPlayerPage: newPage, openFreeControls, sleep, passPlayPrompts } = require('./lib.cjs');
const args = process.argv.slice(2);
const ONLY = args.find(a => a.startsWith('only=')) || '';
const plain = args.filter(a => !a.startsWith('only='));
const APP = path.resolve(plain[0] || path.join(__dirname, '..', '..'));
const PORT = plain[1] || '8841';
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'beatlab-e2e-'));     // screenshots and the result file
const only = ONLY.replace(/^only=/, '').split(',').filter(Boolean);

const results = [];
function record(name, ok, detail) { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  — ' + detail : '')); }
async function check(name, fn) {
  if (only.length && !only.some(o => name.startsWith(o))) return;
  try { const detail = await fn(); record(name, true, detail || ''); }
  catch (error) { record(name, false, String(error.message || error).split('\n')[0].slice(0, 300)); }
}
function expect(cond, message) { if (!cond) throw new Error(message); }

const ft = page => page.evaluate(() => BeatFullTracks.getState());
const keyOf = { hat: 'a', crash: 's', ride: 'd', tomHi: 'f', tomMid: 'h', snare: 'j', kick: 'k', tomLo: 'l' };
const lastPad = page => page.locator('#last-pad').innerText();
async function freePlay(page, base, track = 'funkorama', showControls = true) {
  await page.goto(base + '/?source=full');
  await page.locator(`[data-full-track="${track}"]`).click();
  await page.waitForFunction(() => { const s = BeatFullTracks.getState(); return !s.paused && s.currentTime > 0.6; }, null, { timeout: 15000 });
  if (showControls) await openFreeControls(page);
}
async function bar(page) { const b = await page.locator('#ft-progress').boundingBox(); return { x: b.x, y: b.y + b.height / 2, w: b.width }; }

(async () => {
  await withApp(APP, Number(PORT), async ({ browser, base, serverLog }) => {
    // ---------- free play-along player ----------
    await check('keys-after-seek: the eight drum keys still drum after clicking the progress bar', async () => {
      const { context, page, problems } = await newPage(browser);
      await freePlay(page, base);
      const b = await bar(page);
      await page.mouse.click(b.x + b.w * 0.6, b.y);
      await page.waitForFunction(() => BeatFullTracks.getState().currentTime > 100, null, { timeout: 8000 });
      const seen = [];
      for (const k of ['a', 's', 'd', 'f', 'h', 'j', 'k', 'l']) { await page.keyboard.press(k); seen.push(await lastPad(page)); }
      const s = await ft(page);
      await context.close();
      expect(['踩镲', '碎音镲', '叮叮镲', '高音通鼓', '中音通鼓', '军鼓', '底鼓', '低音通鼓'].every((name, i) => seen[i].includes(name)), 'pads after seek: ' + JSON.stringify(seen));
      expect(!s.paused && s.currentTime > 100, 'music should keep playing after the seek: ' + JSON.stringify(s));
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return 'landed at ' + s.currentTime.toFixed(1) + ' s, pads ' + seen.join(' / ');
    });

    await check('keys-after-volume: drum keys work after moving the music volume slider', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      const v = await page.locator('#ft-music-volume').boundingBox();
      await page.mouse.click(v.x + v.width * 0.8, v.y + v.height / 2);
      await page.keyboard.press('k');
      const pad = await lastPad(page); const vol = (await ft(page)).volume;
      await context.close();
      expect(pad.includes('底鼓'), 'pad after volume change: ' + pad);
      expect(vol > 0.7, 'volume should have changed: ' + vol);
      return 'volume ' + vol + ', pad ' + pad;
    });

    await check('keys-in-select: F with the song dropdown focused drums instead of switching song', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base, 'carefree');
      await page.locator('#ft-track-select').focus();
      await sleep(1200);
      await page.keyboard.press('f');
      await sleep(300);
      const pad = await lastPad(page); const s = await ft(page);
      // a key that is held down auto-repeats: the repeats must not reach the dropdown either
      await sleep(1200);
      await page.keyboard.down('f'); await sleep(30); await page.keyboard.down('f'); await sleep(30); await page.keyboard.down('f'); await page.keyboard.up('f');
      await sleep(300);
      const held = await ft(page);
      await context.close();
      expect(s.trackId === 'carefree' && !s.paused, 'song must stay Carefree and keep playing: ' + JSON.stringify(s));
      expect(pad.includes('高音通鼓'), 'the high tom should register: ' + pad);
      expect(held.trackId === 'carefree' && !held.paused, 'holding F switched the song: ' + JSON.stringify(held));
      return 'still ' + held.trackId + ' at ' + held.currentTime.toFixed(1) + ' s after a press and a held key, pad ' + pad;
    });

    await check('drag-back: clock and bar keep running after a drag that ends where it started', async () => {
      const { context, page } = await newPage(browser);
      await page.goto(base + '/');
      await page.locator('[data-nav="free"]').first().click();
      await page.locator('[data-free-mode="drum"]').click();   // 自由演奏 asks: drums or piano
      await openFreeControls(page);
      await page.waitForFunction(() => { const p = document.querySelector('#ft-progress'); return p && !p.disabled; }, null, { timeout: 15000 });
      const b = await bar(page);
      await page.mouse.move(b.x + 8, b.y); await page.mouse.down();
      for (const dx of [40, 120, 200, 120, 40, 0, -30]) { await page.mouse.move(b.x + 8 + dx, b.y, { steps: 3 }); }
      await page.mouse.up();
      await page.locator('[data-ft-action="toggle"]').click();
      await page.waitForFunction(() => BeatFullTracks.getState().currentTime > 3.2, null, { timeout: 15000 });
      const shown = await page.locator('#ft-current-time').innerText();
      const value = Number(await page.locator('#ft-progress').inputValue());
      await context.close();
      expect(shown !== '0:00' && value >= 2, 'display frozen: clock ' + shown + ', bar value ' + value);
      return 'clock ' + shown + ', bar ' + value;
    });

    await check('drag-seek: dragging the thumb still seeks to where it is released', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      const b = await bar(page);
      const cur = (await ft(page)).currentTime, dur = (await ft(page)).duration;
      const x0 = b.x + 8 + (b.w - 16) * cur / dur;
      await page.mouse.move(x0, b.y); await page.mouse.down();
      await page.mouse.move(b.x + b.w * 0.5, b.y, { steps: 10 });
      const during = await page.locator('#ft-current-time').innerText();
      await page.mouse.up();
      await sleep(600);
      const s = await ft(page);
      await context.close();
      expect(Math.abs(s.currentTime - dur * 0.5) < 6 && !s.paused, 'expected about ' + (dur * 0.5).toFixed(0) + ' s, got ' + JSON.stringify(s));
      return 'released at 50% -> ' + s.currentTime.toFixed(1) + ' s (preview while dragging ' + during + ')';
    });

    await check('arrow-keys: ArrowRight / ArrowLeft on the bar move by 5 s', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      await page.locator('[data-ft-action="toggle"]').click();   // pause, so positions are exact
      await page.locator('#ft-progress').focus();
      const t0 = (await ft(page)).currentTime;
      await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
      const t1 = (await ft(page)).currentTime;
      await page.keyboard.press('ArrowLeft');
      const t2 = (await ft(page)).currentTime;
      await page.keyboard.press('Home'); const t3 = (await ft(page)).currentTime;
      await context.close();
      expect(Math.abs(t1 - t0 - 10) < 1.2 && Math.abs(t2 - t1 + 5) < 1.2, `steps: ${t0.toFixed(2)} -> ${t1.toFixed(2)} -> ${t2.toFixed(2)}`);
      expect(t3 < 1, 'Home should go to the start: ' + t3);
      return `${t0.toFixed(1)} -> ${t1.toFixed(1)} -> ${t2.toFixed(1)} -> Home ${t3.toFixed(1)}`;
    });

    await check('nav-same-page: closing and reopening the free-stage controls does not stop or rewind the song', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      await page.waitForFunction(() => BeatFullTracks.getState().currentTime > 2.5);
      await page.keyboard.press('Escape');
      await openFreeControls(page);
      await sleep(700);
      const s = await ft(page);
      await context.close();
      expect(!s.paused && s.currentTime > 2.5, 'song should keep playing: ' + JSON.stringify(s));
      return 'still playing at ' + s.currentTime.toFixed(1) + ' s';
    });

    await check('double-click-card: a double click on 自由跟打 at phone width leaves the music playing', async () => {
      const { context, page } = await newPage(browser, { width: 375, height: 667 });
      await page.goto(base + '/?source=full');
      const btn = page.locator('[data-full-track="carefree"]');
      await btn.scrollIntoViewIfNeeded();
      const r = await btn.boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      await sleep(150);
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      await sleep(1500);
      const s = await ft(page);
      await context.close();
      expect(!s.paused && s.currentTime > 0.5, 'music should be playing: ' + JSON.stringify(s));
      return 'playing at ' + s.currentTime.toFixed(1) + ' s';
    });

    await check('replay-focus: focus stays on the play button after 重新播放, Enter pauses again', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      await page.locator('#ft-progress').focus();
      await page.keyboard.press('End');
      await page.waitForFunction(() => BeatFullTracks.getState().ended, null, { timeout: 8000 });
      await page.locator('[data-ft-action="toggle"]').focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => { const s = BeatFullTracks.getState(); return !s.paused && s.currentTime > 0.4 && s.currentTime < 10; }, null, { timeout: 8000 });
      const focused = await page.evaluate(() => document.activeElement && document.activeElement.dataset.ftAction);
      await page.keyboard.press('Enter');
      await sleep(400);
      const s = await ft(page);
      await context.close();
      expect(focused === 'toggle', 'focus moved to: ' + focused);
      expect(s.paused, 'second Enter should pause: ' + JSON.stringify(s));
      return 'focus on the button, paused at ' + s.currentTime.toFixed(1) + ' s';
    });

    await check('live-region: the clock is not announced every second and the status is written only on change', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      const r = await page.evaluate(async () => {
        const status = document.querySelector('#ft-player-status'); let writes = 0;
        const mo = new MutationObserver(list => { writes += list.length; });
        mo.observe(status, { childList: true, characterData: true, subtree: true });
        await new Promise(res => setTimeout(res, 5000)); mo.disconnect();
        return { writes, clockTag: document.querySelector('#ft-current-time').tagName, durTag: document.querySelector('#ft-duration').tagName };
      });
      await context.close();
      expect(r.clockTag !== 'OUTPUT' && r.durTag !== 'OUTPUT', 'clock elements are live regions: ' + JSON.stringify(r));
      expect(r.writes <= 2, 'status rewritten ' + r.writes + ' times in 5 s');
      return JSON.stringify(r);
    });

    await check('external-pause: a pause from outside the player updates the status line', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      await page.evaluate(() => document.querySelector('#full-track-player audio').pause());
      await sleep(400);
      const text = await page.locator('#ft-player-status').innerText(); const label = await page.locator('[data-ft-action="toggle"]').innerText();
      await context.close();
      expect(text.includes('已暂停') && label.includes('播放音乐'), 'status: ' + text + ' / button: ' + label);
      return text;
    });

    await check('credit-text: the credit names incompetech.com and the full licence in visible text', async () => {
      const { context, page } = await newPage(browser);
      await page.goto(base + '/?source=full');
      const texts = await page.locator('.ft-track-card .ft-credits').allInnerTexts();
      const sizes = await page.locator('.ft-track-card .ft-credits').evaluateAll(els => els.map(e => parseFloat(getComputedStyle(e).fontSize)));
      const links = await page.locator('.ft-track-card .ft-credits a').evaluateAll(els => els.map(a => a.href + ' ' + a.target + ' ' + a.rel));
      await context.close();
      const open = texts.filter(t => !t.includes('内部演示')), internal = texts.filter(t => t.includes('内部演示'));
      expect(open.length === 2 && open.every(t => t.includes('incompetech.com') && t.includes('Creative Commons: By Attribution 4.0') && t.includes('Kevin MacLeod')), 'credit text: ' + JSON.stringify(texts));
      // A song that is only for trying inside the team says so, says what was done to the recording, and claims no licence.
      expect(internal.every(t => t.includes('不得对外分发') && t.includes('去除鼓声') && !t.includes('Licensed under') && !t.includes('未改动')), 'internal demo credit: ' + JSON.stringify(internal));
      expect(sizes.every(s => s >= 11), 'credit font size: ' + sizes);
      expect(links.length === 4 && links.every(l => l.includes('_blank') && l.includes('noopener')), 'links: ' + JSON.stringify(links));
      return texts[0].replace(/\s+/g, ' ');
    });

    await check('missing-module: the page still renders when a full-song script fails to load', async () => {
      const a = await newPage(browser);
      await a.context.route('**/full-tracks.js*', r => r.abort());
      await a.page.goto(base + '/?source=full');
      const children = await a.page.evaluate(() => document.querySelector('#app').children.length);
      const errs = a.problems.filter(p => p.startsWith('pageerror'));
      await a.context.close();
      const b = await newPage(browser);
      await b.context.route('**/full-tracks-data.js*', r => r.abort());
      await b.page.goto(base + '/');
      const state = await b.page.evaluate(() => { try { return typeof BeatLab.getState().fullTrackCount; } catch (e) { return 'THROWS ' + e.message; } });
      await b.context.close();
      expect(children > 0 && !errs.length, 'blank page or script error: children=' + children + ' ' + errs.join('; '));
      expect(state === 'number', 'getState: ' + state);
      return 'page renders, getState ok';
    });

    await check('touch-swipe: a scroll swipe that starts on the progress bar or the volume slider neither seeks nor changes the volume', async () => {
      const { context, page } = await newPage(browser, { width: 390, height: 844 }, { hasTouch: true, isMobile: true });
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-track="funkorama"]').tap();
      await page.waitForFunction(() => { const s = BeatFullTracks.getState(); return !s.paused && s.currentTime > 0.6; }, null, { timeout: 15000 });
      await openFreeControls(page);
      const cdp = await context.newCDPSession(page);
      // a finger lands on a point and drags vertically in 16 ms steps, like a real scroll swipe
      const swipe = async (x, y, dy) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
        for (let i = 1; i <= 12; i++) { await sleep(16); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy * i / 12, id: 1 }] }); }
        await sleep(16); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      const out = {};
      for (const id of ['ft-progress', 'ft-music-volume']) {
        // put the slider in the middle of the screen with room to scroll both ways
        await page.locator('#' + id).evaluate(el => el.scrollIntoView({block: 'center'}));
        await sleep(250);
        const r = await page.locator('#' + id).boundingBox();
        const panel = page.locator('#free-stage-panel');
        const before = await ft(page); const y0 = await panel.evaluate(el => el.scrollTop);
        const room = await panel.evaluate(el => ({up: el.scrollTop, down: el.scrollHeight - el.clientHeight - el.scrollTop}));
        await swipe(Math.round(r.x + r.width * 0.7), Math.round(r.y + r.height / 2), room.down > 150 ? -240 : 240);
        await sleep(500);
        const after = await ft(page); const y1 = await panel.evaluate(el => el.scrollTop);
        out[id] = { scrolled: Math.round(y1 - y0), t0: +before.currentTime.toFixed(2), t1: +after.currentTime.toFixed(2), v0: before.volume, v1: after.volume };
      }
      // a deliberate tap on the bar must still seek
      await page.locator('#ft-progress').evaluate(el => el.scrollIntoView({block: 'center'}));
      await sleep(250);
      const r = await page.locator('#ft-progress').boundingBox();
      await page.touchscreen.tap(r.x + r.width * 0.5, r.y + r.height / 2);
      await sleep(500);
      const tapped = await ft(page);
      await context.close();
      const p = out['ft-progress'], v = out['ft-music-volume'];
      expect(Math.abs(p.scrolled) > 60 && Math.abs(v.scrolled) > 60, 'the swipe did not scroll the page, so the test proves nothing: ' + JSON.stringify(out));
      expect(p.t1 - p.t0 < 4, 'swipe on the progress bar moved the song: ' + JSON.stringify(p));
      expect(Math.abs(v.v1 - v.v0) < 0.001, 'swipe on the volume slider changed the volume: ' + JSON.stringify(v));
      expect(Math.abs(tapped.currentTime - tapped.duration * 0.5) < 8, 'a tap should still seek: ' + tapped.currentTime);
      return JSON.stringify(out) + ' | tap -> ' + tapped.currentTime.toFixed(1) + ' s';
    });

    await check('switch-focus: choosing another song with the keyboard keeps focus on the dropdown', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      await page.locator('#ft-track-select').focus();
      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(() => BeatFullTracks.getState().trackId === 'carefree', null, { timeout: 5000 });
      const active = await page.evaluate(() => document.activeElement && document.activeElement.id);
      await context.close();
      expect(active === 'ft-track-select', 'focus after the switch: ' + active);
      return 'focus stays on the dropdown after switching';
    });

    await check('pads-in-view: all eight pads are visible on arrival at laptop, tablet and phone sizes', async () => {
      const seen = [];
      for (const [w, h] of [[1440, 900], [1536, 730], [1024, 768], [768, 1024], [390, 844], [375, 667]]) {
        const { context, page } = await newPage(browser, { width: w, height: h });
        await freePlay(page, base, 'funkorama', false);
        await page.locator('#free-kit.has3d canvas').waitFor();
        const m = await page.evaluate(() => ({
          pads: [...document.querySelectorAll('.drum-pad')].map(el => { const r = el.getBoundingClientRect(); return Math.round(100 * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height); }),
          overflow: document.documentElement.scrollWidth - innerWidth,
        }));
        await context.close();
        seen.push(w + 'x' + h + ':' + m.pads.join('/'));
        expect(m.overflow <= 0, w + 'x' + h + ' horizontal overflow ' + m.overflow);
        expect(m.pads.length === 8 && m.pads.every(v => v >= 95), w + 'x' + h + ' pads visible ' + m.pads.join('/'));
      }
      return seen.join('  ');
    });

    await check('retry-position: 重试播放 after a refused start continues where the song was, not at 0:00', async () => {
      const { context, page } = await newPage(browser);
      await freePlay(page, base);
      await page.waitForFunction(() => BeatFullTracks.getState().currentTime > 4, null, { timeout: 15000 });
      await page.locator('[data-ft-action="toggle"]').click();                       // pause
      const paused = (await ft(page)).currentTime;
      // the next start is refused once, as a browser does without a user gesture
      await page.evaluate(() => {
        const real = HTMLMediaElement.prototype.play; let refused = false;
        HTMLMediaElement.prototype.play = function () { if (!refused) { refused = true; return Promise.reject(new DOMException('blocked', 'NotAllowedError')); } return real.apply(this, arguments); };
      });
      await page.locator('[data-ft-action="toggle"]').click();
      await page.waitForFunction(() => BeatFullTracks.getState().error, null, { timeout: 5000 });
      const label = await page.locator('[data-ft-action="toggle"]').innerText();
      await page.locator('[data-ft-action="toggle"]').click();                       // retry
      await page.waitForFunction(() => { const s = BeatFullTracks.getState(); return !s.paused && !s.error; }, null, { timeout: 8000 });
      await sleep(800);
      const after = await ft(page);
      await context.close();
      expect(label.includes('重试'), 'button after the refused start: ' + label);
      expect(after.currentTime > paused && after.currentTime < paused + 4, 'position after retry ' + after.currentTime + ' vs paused ' + paused);
      return 'paused at ' + paused.toFixed(1) + ' s, after retry at ' + after.currentTime.toFixed(1) + ' s';
    });

    await check('no-range-server: on a server without Range support the seek bar is disabled instead of restarting the song', async () => {
      const { context, page } = await newPage(browser);
      const body = fs.readFileSync(path.join(APP, 'assets', 'music', 'carefree.mp3'));
      await context.route('**/assets/music/carefree.mp3', r => r.fulfill({ status: 200, contentType: 'audio/mpeg', body }));
      await freePlay(page, base, 'carefree');
      await sleep(600);
      const info = await page.evaluate(() => { const a = document.querySelector('#full-track-player audio'); const p = document.querySelector('#ft-progress'); return { seekableEnd: a.seekable.length ? a.seekable.end(a.seekable.length - 1) : 0, duration: a.duration, disabled: p.disabled, title: p.title }; });
      const playing = await ft(page);
      await context.close();
      if (info.seekableEnd >= info.duration - 1) return 'this browser can seek the intercepted response (seekable to ' + info.seekableEnd.toFixed(0) + ' s), so the case does not arise here';
      expect(info.disabled && info.title.includes('serve.py'), 'bar should be disabled with a hint: ' + JSON.stringify(info));
      expect(!playing.paused, 'music should still play');
      return 'seekable end ' + info.seekableEnd + ' s -> bar disabled, hint shown, music playing';
    });

    await check('cancel-start: a click while the start is pending cancels it', async () => {
      const { context, page } = await newPage(browser);
      await context.route('**/assets/music/*.mp3', async r => { await sleep(2500); await r.continue(); });
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-track="funkorama"]').click();
      await openFreeControls(page);
      await sleep(700);
      const during = await page.locator('[data-ft-action="toggle"]').innerText();
      await page.locator('[data-ft-action="toggle"]').click();
      await sleep(3500);
      const s = await ft(page); const label = await page.locator('[data-ft-action="toggle"]').innerText();
      await context.close();
      expect(during.includes('正在开始'), 'label while starting: ' + during);
      expect(s.paused && !s.loading && label.includes('播放音乐'), 'after cancelling: ' + JSON.stringify(s) + ' ' + label);
      return 'start cancelled, button back to ' + label;
    });

    // ---------- guided mode (falling drum cues over the full song) ----------
    await check('guided-entry: every song offers 看鼓点跟着打; the reminders and the setup dialog survive a double click', async () => {
      const { context, page } = await newPage(browser);
      await page.goto(base + '/?source=full');
      const n = await page.locator('[data-full-guided]').count();
      const songs = await page.evaluate(() => BeatFullTrackCatalog.length);
      expect(n === songs && n >= 2, 'guided buttons: ' + n + ' for ' + songs + ' songs');
      const btn = page.locator('[data-full-guided="funkorama"]'); const r = await btn.boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await sleep(150);
      await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await sleep(500);
      const open = await page.evaluate(() => document.querySelector('#dialog').open);
      await passPlayPrompts(page);
      const text = (await page.locator('#dialog').innerText()).replace(/\s+/g, ' ');
      await context.close();
      expect(open, 'dialog closed by the second click');
      expect(text.includes('基础') && text.includes('进阶') && text.includes('0.75') && text.includes('先听示范') && text.includes('incompetech.com'), 'dialog content: ' + text.slice(0, 200));
      // Wherever the card button sits, the second click of a double click must not press a dialog control.
      // The same holds for the button that passes a reminder: its second click lands on the dialog that opens next.
      const picked = [];
      for (const [w, h, touch] of [[1366, 650, false], [375, 667, true], [360, 740, true], [1440, 900, false]]) {
        for (const id of ['funkorama', 'carefree']) {
          const b = await newPage(browser, { width: w, height: h }, touch ? { hasTouch: true, isMobile: true } : {});
          const where = w + 'x' + h + ' ' + id;
          await b.page.goto(base + '/?source=full');
          const twice = async target => {
            await target.scrollIntoViewIfNeeded();
            const box = await target.boundingBox(); const x = box.x + box.width / 2, y = box.y + box.height / 2;
            if (touch) { await b.page.touchscreen.tap(x, y); await sleep(120); await b.page.touchscreen.tap(x, y); }
            else { await b.page.mouse.click(x, y); await sleep(120); await b.page.mouse.click(x, y); }
            await sleep(500);
          };
          // which dialog is showing: a reminder (by the action of its "go on without" button) or the settings
          const showing = () => b.page.evaluate(() => {
            const d = document.querySelector('#dialog'), other = [...document.querySelectorAll('dialog[open]')].filter(el => el !== d).map(el => el.id);
            const pass = d.querySelector('[data-action="prompt-guest"], [data-action="prompt-keys"]'), speed = d.querySelector('[data-speed].active'), difficulty = d.querySelector('[data-difficulty].active');
            return { open: d.open, other, page: BeatLab.getState().page, reminder: pass ? pass.dataset.action : '', speed: speed && speed.dataset.speed, difficulty: difficulty && difficulty.dataset.difficulty };
          });
          const untouched = state => state.open && !state.other.length && state.page === 'library';
          await twice(b.page.locator('[data-full-guided="' + id + '"]'));
          let state = await showing();
          expect(untouched(state) && state.reminder === 'prompt-guest', 'after a double click on the card the sign-in reminder should be showing at ' + where + ': ' + JSON.stringify(state));
          await twice(b.page.locator('#dialog [data-action="prompt-guest"]'));
          state = await showing();
          expect(untouched(state) && state.reminder === 'prompt-keys', 'after a double click on 游客继续 the drum reminder should be showing at ' + where + ': ' + JSON.stringify(state));
          await twice(b.page.locator('#dialog [data-action="prompt-keys"]'));
          state = await showing();
          await b.context.close();
          picked.push(where);
          expect(untouched(state) && !state.reminder && state.speed === '1' && state.difficulty === 'easy', 'double click changed the dialog at ' + where + ': ' + JSON.stringify(state));
        }
      }
      return 'dialog open with difficulty, speed, demo and credit; double clicks on the card and on both reminders leave what opens next untouched in ' + picked.length + ' placements';
    });

    await check('guided-play: cues are judged against the music; pause freezes; resume plays a lead-in and the cues go on from the same place', async () => {
      const { context, page, problems } = await newPage(browser);
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(page);
      await page.locator('[data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
      const notes = await page.evaluate(() => BeatEngine.createSongChart(BeatFullTrackCharts.funkorama, { difficulty: 'easy', duration: 201 }).notes);
      // a key pressed during the intro, long before the first cue, must not cost anything
      await page.keyboard.press('d');
      const early = await page.evaluate(() => BeatLab.getState().session.stats);
      const due = notes.filter(n => n.time < notes[0].time + 9);
      for (const n of due) {
        await page.waitForFunction(t => BeatLab.getState().session.time >= t - 0.01, n.time, { polling: 'raf', timeout: 30000 });
        await page.keyboard.press(keyOf[n.pad]);
      }
      const mid = await page.evaluate(() => BeatLab.getState().session);
      await page.keyboard.press('Space');
      const p1 = await page.evaluate(() => BeatLab.getState().session); await sleep(600);
      const p2 = await page.evaluate(() => BeatLab.getState().session);
      await page.keyboard.press('Space');
      await page.waitForFunction(() => !BeatLab.getState().session.paused, null, { timeout: 8000 });
      const c1 = await page.evaluate(() => BeatLab.getState().session);
      await page.waitForFunction(() => { const m = document.querySelector('#stage-message'); return !m.classList.contains('paused') && /[1-4]/.test(m.innerText); }, null, { timeout: 3000 });
      const msg = (await page.locator('#stage-message').innerText()).replace(/\s+/g, ' ');
      await page.keyboard.press('f');                       // a hit during the lead-in is sound only
      const c2 = await page.evaluate(() => BeatLab.getState().session);
      // after the lead-in the cues go on: play the next three as they come due
      const rest = notes.slice(due.length, due.length + 3);
      for (const n of rest) {
        await page.waitForFunction(t => BeatLab.getState().session.time >= t - 0.01, n.time, { polling: 'raf', timeout: 30000 });
        await page.keyboard.press(keyOf[n.pad]);
      }
      const after = await page.evaluate(() => BeatLab.getState().session);
      await context.close();
      expect(early.extra === 0 && early.wrong === 0, 'intro key press was judged: ' + JSON.stringify(early));
      expect(mid.stats.hits === due.length && mid.stats.miss === 0 && mid.stats.wrong === 0 && mid.stats.extra === 0, 'judging: ' + JSON.stringify(mid.stats) + ' for ' + due.length + ' cues');
      expect(mid.music.graph === true, 'music should run through the drum audio graph');
      expect(p1.paused && p1.time === p2.time && p1.music.position === p2.music.position, 'pause not frozen');
      expect(c1.time === p1.time, 'the cue clock should wait at the pause point during the lead-in: ' + c1.time + ' vs ' + p1.time);
      // the music comes back 3.35 to 4.35 beats (2.0 to 2.6 s at 101 BPM) before the pause point
      const back = p1.music.position - c1.music.position;
      expect(back > 1.4 && back < 3.0, 'lead-in should start about one bar earlier, went back ' + back.toFixed(2) + ' s');
      expect(/[1-4]/.test(msg) && msg.includes('数拍'), 'lead-in message: ' + msg);
      expect(c2.stats.extra === mid.stats.extra && c2.stats.wrong === mid.stats.wrong && c2.stats.hits === mid.stats.hits, 'a key press during the lead-in was judged');
      expect(after.music.position > p1.music.position, 'music must pass the pause point and go on: ' + p1.music.position + ' -> ' + after.music.position);
      expect(after.stats.hits === mid.stats.hits + rest.length && after.stats.miss === 0 && after.stats.extra === 0, 'cues after the resume: ' + JSON.stringify(after.stats));
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return `${mid.stats.hits}/${due.length} cues hit (perfect ${mid.stats.perfect}); paused at ${p1.time.toFixed(2)} s, lead-in from ${back.toFixed(2)} s earlier, then ${rest.length} more cues hit (perfect ${after.stats.perfect - mid.stats.perfect}), no miss`;
    });

    await check('guided-tempo-map: a song whose tempo changes is judged, paused and resumed on its own beats, and is marked as an internal demo', async () => {
      const { context, page, problems } = await newPage(browser);
      await page.goto(base + '/?source=full');
      const mapped = await page.evaluate(() => BeatFullTrackCatalog.find(t => Array.isArray(BeatFullTrackCharts[t.id] && BeatFullTrackCharts[t.id].tempo)) || null);
      if (!mapped) { await context.close(); return 'no song with a tempo map in this copy'; }
      // Without the audio (it is not in git) there is nothing to play.
      const present = await page.evaluate(src => fetch(src, { method: 'HEAD' }).then(r => r.ok, () => false), mapped.src);
      if (!present) { await context.close(); return mapped.id + ': audio file not present, skipped'; }
      await page.locator('[data-full-guided="' + mapped.id + '"]').click();
      await passPlayPrompts(page);
      const dialog = (await page.locator('#dialog').innerText()).replace(/\s+/g, ' ');
      await page.locator('[data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
      const chart = await page.evaluate(id => { const track = BeatFullTrackCatalog.find(t => t.id === id); return BeatEngine.createSongChart(BeatFullTrackCharts[id], { difficulty: 'easy', duration: track.duration }); }, mapped.id);
      const credit = (await page.locator('.game-credit').innerText()).replace(/\s+/g, ' ');
      const play = async list => {
        for (const n of list) {
          await page.waitForFunction(t => BeatLab.getState().session.time >= t - 0.01, n.time, { polling: 'raf', timeout: 30000 });
          await page.keyboard.press(keyOf[n.pad]);
        }
      };
      const due = chart.notes.slice(0, 5);
      await play(due);
      const mid = await page.evaluate(() => BeatLab.getState().session);
      await page.keyboard.press('Space');
      const p1 = await page.evaluate(() => BeatLab.getState().session); await sleep(500);
      await page.keyboard.press('Space');
      await page.waitForFunction(() => !BeatLab.getState().session.paused, null, { timeout: 8000 });
      const c1 = await page.evaluate(() => BeatLab.getState().session);
      await page.waitForFunction(() => { const m = document.querySelector('#stage-message'); return !m.classList.contains('paused') && /[1-4]/.test(m.innerText); }, null, { timeout: 3000 });
      const rest = chart.notes.slice(due.length, due.length + 3);
      await play(rest);
      const after = await page.evaluate(() => BeatLab.getState().session);
      await context.close();
      expect(Array.isArray(chart.beatTimes) && chart.beatTimes.length > 200 && chart.barBeats.length > 50, 'the chart lists its beats and bars');
      expect(mid.stats.hits === due.length && mid.stats.miss === 0 && mid.stats.wrong === 0 && mid.stats.extra === 0, 'judging: ' + JSON.stringify(mid.stats) + ' for ' + due.length + ' cues');
      // the music comes back 3.35 to 4.35 beats before the pause point, counted on the beats the chart lists
      const beatAt = t => { const b = chart.beatTimes; let i = 0; while (i + 2 < b.length && b[i + 1] <= t) i += 1; return i + (t - b[i]) / (b[i + 1] - b[i]); };
      const back = beatAt(p1.music.position) - beatAt(c1.music.position);
      expect(back > 3.0 && back < 4.7, 'lead-in should start about one bar earlier, went back ' + back.toFixed(2) + ' beats');
      expect(after.stats.hits === mid.stats.hits + rest.length && after.stats.miss === 0 && after.stats.extra === 0, 'cues after the resume: ' + JSON.stringify(after.stats));
      if (mapped.internal) {
        expect(dialog.includes('内部演示') && !dialog.includes('Licensed under'), 'setup dialog: ' + dialog.slice(-160));
        expect(credit.includes('内部演示') && credit.includes('不得对外分发') && !credit.includes('Licensed under'), 'credit under the stage: ' + credit);
      }
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return `${mapped.id}: ${mid.stats.hits}/${due.length} cues hit (perfect ${mid.stats.perfect}); lead-in from ${back.toFixed(2)} beats earlier, then ${rest.length} more cues hit (perfect ${after.stats.perfect - mid.stats.perfect}), no miss`;
    });

    await check('guided-demo: the demonstration plays the cues, shows no score and saves no record', async () => {
      const { context, page, problems } = await newPage(browser);
      await page.goto(base + '/?source=full');
      await page.evaluate(() => { const hit = BeatAudio.prototype.hit; window.__n = 0; BeatAudio.prototype.hit = function () { window.__n++; return hit.apply(this, arguments); }; });
      await page.locator('[data-full-guided="carefree"]').click();
      await passPlayPrompts(page);
      await page.locator('[data-action="start-demo"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.demo && s.time > 9; }, null, { timeout: 30000 });
      const n = await page.evaluate(() => window.__n);
      const score = await page.locator('#game-score').innerText();
      const hist = await page.evaluate(() => BeatLab.getState().historyCount);
      await context.close();
      expect(n >= 4, 'demonstration hits scheduled: ' + n);
      expect(score.trim() === '—' && hist === 0, 'score ' + score + ', history ' + hist);
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return n + ' demonstration hits in the first 9 s';
    });

    await check('guided-early-pause: pausing before the music starts does not report a failure', async () => {
      const { context, page } = await newPage(browser);
      await context.route('**/assets/music/*.mp3', async r => { await sleep(1500); await r.continue(); });
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(page);
      await page.locator('[data-action="start-play"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'game');
      await page.keyboard.press('Space');
      await sleep(2500);
      const dialog = await page.evaluate(() => document.querySelector('#dialog').open ? document.querySelector('#dialog').innerText : '');
      const s = await page.evaluate(() => BeatLab.getState().session);
      await page.keyboard.press('Space');
      await page.waitForFunction(() => { const x = BeatLab.getState().session; return x && !x.paused && x.music.position > 0.5; }, null, { timeout: 15000 });
      await context.close();
      expect(!dialog, 'unexpected dialog: ' + dialog.replace(/\s+/g, ' '));
      expect(s.paused, 'session should be paused');
      return 'paused during loading, resumed and playing';
    });

    await check('guided-error: an unreachable music file is reported, with a way back', async () => {
      const { context, page } = await newPage(browser);
      await context.route('**/assets/music/*.mp3', r => r.abort());
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(page);
      await page.locator('[data-action="start-play"]').click();
      await page.waitForFunction(() => document.querySelector('#dialog').open && document.querySelector('#dialog').innerText.includes('音乐'), null, { timeout: 15000 });
      const text = (await page.locator('#dialog').innerText()).replace(/\s+/g, ' ');
      const pauseLabel = await page.locator('#pause-button').getAttribute('aria-label');
      expect(pauseLabel === '继续', 'the pause button should show that the session is paused: ' + pauseLabel);
      await page.keyboard.press('Escape');
      await sleep(300);
      await page.locator('#stage-message [data-action="pause-game"]').click();
      await page.waitForFunction(() => document.querySelector('#dialog').open && document.querySelector('#dialog').innerText.includes('音乐'), null, { timeout: 8000 });
      await page.locator('#dialog [data-leave="library"]').click();
      await sleep(300);
      const s = await page.evaluate(() => BeatLab.getState());
      await context.close();
      expect(s.page === 'library' && s.session === null, 'after leaving: ' + s.page);
      return text.slice(0, 60);
    });

    await check('guided-finish: a run played to the end shows the result and is saved as a full-song record', async () => {
      const { context, page, problems } = await newPage(browser);
      // keep a handle on the music element so the test can jump near the end instead of playing three minutes
      await context.addInitScript(() => { const A = window.Audio; window.__audios = []; window.Audio = function (...a) { const el = new A(...a); window.__audios.push(el); return el; }; });
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="carefree"]').click();
      await passPlayPrompts(page);
      await page.locator('[data-speed="1.25"]').click();
      await page.locator('[data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
      const header = (await page.locator('.game-song').innerText()).replace(/\s+/g, ' ');
      const credit = (await page.locator('.game-credit').innerText()).replace(/\s+/g, ' ');
      const dur = await page.evaluate(() => BeatLab.getState().session.duration);
      await page.evaluate(d => { const el = window.__audios[window.__audios.length - 1]; el.currentTime = d - 5; }, dur);
      await page.waitForFunction(() => BeatLab.getState().page === 'result', null, { timeout: 30000 });
      await page.click('[data-result-choice="local"]');   // the run is kept only when the player chooses
      const head = (await page.locator('.page-heading').innerText()).replace(/\s+/g, ' ');
      const hist = await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-history') || '[]'));
      const still = await page.evaluate(() => window.__audios.map(a => [a.paused, a.hasAttribute('src')]));
      // 以更慢速度再练 steps through the calibrated speeds only: 1.25x -> 1x -> 0.75x, then the link is gone
      const speeds = [];
      for (let i = 0; i < 2; i++) {
        await page.locator('[data-action="result-slow"]').click();
        await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
        speeds.push(await page.evaluate(() => { const s = BeatLab.getState().session; return [s.speed, s.music.rate]; }));
        await page.evaluate(d => { const el = window.__audios[window.__audios.length - 1]; el.currentTime = d - 5; }, dur);
        await page.waitForFunction(() => BeatLab.getState().page === 'result', null, { timeout: 30000 });
      }
      const slowerLinks = await page.locator('[data-action="result-slow"]').count();
      await page.locator('[data-nav="history"]').first().click();
      const row = (await page.locator('.history-row').last().innerText()).replace(/\s+/g, ' ');
      await context.close();
      expect(JSON.stringify(speeds) === JSON.stringify([[1, 1], [0.75, 0.75]]), 'slower-speed steps: ' + JSON.stringify(speeds));
      expect(slowerLinks === 0, 'the slower-speed link should be gone at 0.75x');
      expect(header.includes('1.25') && header.includes('120 BPM'), 'header: ' + header);
      expect(credit.includes('incompetech.com') && credit.includes('JQTempo') && credit.includes('1.25'), 'credit: ' + credit);
      expect(hist.length === 1 && hist[0].itemId === 'full-carefree' && hist[0].speed === 1.25, 'history: ' + JSON.stringify(hist));
      expect(row.includes('整曲') && row.includes('Carefree'), 'history row: ' + row);
      expect(still.every(a => a[0] && !a[1]), 'music element not released: ' + JSON.stringify(still));
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return head.slice(0, 70) + ' | ' + row;
    });

    await check('guided-phone: on phones the stage and pads fit without sideways scrolling and taps on the pads are judged', async () => {
      const seen = [];
      for (const [w, h] of [[390, 844], [360, 740], [375, 667]]) {
        const { context, page, problems } = await newPage(browser, { width: w, height: h }, { hasTouch: true, isMobile: true });
        await page.goto(base + '/?source=full');
        await page.locator('[data-full-guided="carefree"]').tap();
        await passPlayPrompts(page);
        await page.locator('[data-action="start-play"]').tap();
        await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
        const m = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - innerWidth,
          widths: [...document.querySelectorAll('.game-pad')].map(p => Math.round(p.getBoundingClientRect().width)),
          // is each pad the top element at its centre, or is something (the fixed bottom navigation) lying over it?
          onTop: [...document.querySelectorAll('.game-pad')].map(p => { const r = p.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(e && e.closest('.game-pad')); }),
        }));
        // the first cue of the beginner chart is a kick: tap the kick pad when it is due
        const first = await page.evaluate(() => BeatEngine.createSongChart(BeatFullTrackCharts.carefree, { difficulty: 'easy', duration: 205 }).notes[0]);
        // where the navigation lies over the pads the player scrolls down a little first; do the same
        if (!m.onTop.every(Boolean)) { await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await sleep(300); }
        const box = await page.locator('.game-pad[data-pad="' + first.pad + '"]').boundingBox();
        const clear = await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('.game-pad')); }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(clear, w + 'x' + h + ' the pad cannot be reached even after scrolling');
        await page.waitForFunction(t => BeatLab.getState().session.time >= t - 0.01, first.time, { polling: 'raf', timeout: 30000 });
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        await sleep(200);
        const stats = await page.evaluate(() => BeatLab.getState().session.stats);
        if (w === 390) await page.screenshot({ path: path.join(OUT, 'guided-phone.png') });
        await context.close();
        seen.push(w + 'x' + h + ': pads uncovered ' + m.onTop.filter(Boolean).length + '/8, tap judged ' + (stats.hits === 1 ? 'hit' : JSON.stringify(stats)));
        expect(m.overflow <= 0, w + 'x' + h + ' horizontal overflow ' + m.overflow);
        expect(m.widths.length === 8 && m.widths.every(v => v >= 44), w + 'x' + h + ' pad widths ' + m.widths);
        expect(stats.hits === 1 && stats.wrong === 0 && stats.extra === 0, w + 'x' + h + ' tap on the due pad: ' + JSON.stringify(stats));
        expect(m.onTop.every(Boolean), w + 'x' + h + ' pads covered by the navigation on arrival: ' + m.onTop);
        expect(!problems.length, 'page problems: ' + problems.join('; '));
      }
      return seen.join(' | ');
    });

    await check('guided-short-window: the pad row with the key names is in view when the screen opens in a short window', async () => {
      const seen = [];
      for (const [w, h] of [[1366, 650], [1280, 720], [1536, 730], [1440, 900]]) {
        const { context, page } = await newPage(browser, { width: w, height: h });
        await page.goto(base + '/?source=full');
        await page.locator('[data-full-guided="funkorama"]').click();
        await passPlayPrompts(page);
        await page.locator('[data-action="start-play"]').click();
        await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
        const m = await page.evaluate(() => ({ stage: Math.round(document.querySelector('.stage').getBoundingClientRect().height), padBottom: Math.round(Math.max(...[...document.querySelectorAll('.game-pad')].map(p => p.getBoundingClientRect().bottom))), vh: innerHeight, canvas: document.querySelector('#chart').height > 0 }));
        await context.close();
        seen.push(w + 'x' + h + ': stage ' + m.stage + ' px, pads end at ' + m.padBottom);
        expect(m.padBottom <= m.vh && m.stage >= 200 && m.canvas, w + 'x' + h + ' ' + JSON.stringify(m));
      }
      return seen.join(' | ');
    });

    await check('guided-tablet-stats: at 768 px width the stage does not move while the hit counts grow', async () => {
      const { context, page } = await newPage(browser, { width: 768, height: 1024 }, { hasTouch: true });
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(page);
      await page.locator('[data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 15000 });
      const top0 = await page.evaluate(() => Math.round(document.querySelector('.stage').getBoundingClientRect().top));
      // the widest values the bar ever has to hold
      const m = await page.evaluate(() => {
        document.querySelector('#game-score').textContent = '100%'; document.querySelector('#game-combo').textContent = '618';
        document.querySelector('#game-hit').textContent = '618 / 723'; document.querySelector('#game-time').textContent = '3:19 / 3:21';
        return { top: Math.round(document.querySelector('.stage').getBoundingClientRect().top), overflow: document.documentElement.scrollWidth - innerWidth, bar: Math.round(document.querySelector('.game-stats').getBoundingClientRect().height) };
      });
      await context.close();
      expect(m.top === top0, 'stage moved from ' + top0 + ' to ' + m.top + ' px');
      expect(m.overflow <= 0, 'horizontal overflow ' + m.overflow);
      return 'stage stays at ' + m.top + ' px with the widest values, stats bar ' + m.bar + ' px';
    });

    // ---------- reminders before a playable song (app.js, playPrompt) ----------
    await check('reminder-guest: playable practice asks a guest to sign in each time; free play starts directly', async () => {
      const { context, page, problems } = await newPage(browser);
      const accountCalls = [];
      page.on('request', request => { if (/^http:\/\/127\.0\.0\.1:8767\//.test(request.url())) accountCalls.push(request.url()); });
      await page.goto(base + '/');
      const showing = () => page.evaluate(() => {
        const d = document.querySelector('#dialog'), pass = d.querySelector('[data-action="prompt-guest"], [data-action="prompt-keys"]');
        return { open: d.open, reminder: pass ? pass.dataset.action : '', title: d.open ? d.querySelector('h2').textContent : '', text: d.open ? d.innerText.replace(/\s+/g, ' ') : '', page: BeatLab.getState().page, other: [...document.querySelectorAll('dialog[open]')].filter(el => el !== d).length };
      });
      const seen = [];
      const expectReminder = async (where, name) => {
        const state = await showing();
        expect(state.open && state.reminder === 'prompt-guest' && state.title.includes('登录') && state.text.includes(name) && state.text.includes('游客继续') && state.text.includes('去登录'), where + ': ' + JSON.stringify(state));
        seen.push(where);
      };
      // an original demo song from the list
      await page.locator('.catalog-row [data-song="sunset"]').first().click();
      await expectReminder('demo song', '日落慢拍');
      await page.screenshot({ path: path.join(OUT, 'reminder-sign-in.png') });
      // closing it: no dialog, nothing started, and the same song asks again
      await page.locator('#dialog [data-action="close-dialog"]').click();
      let state = await showing();
      expect(!state.open && state.page === 'library' && !state.other, 'after closing the reminder: ' + JSON.stringify(state));
      await page.locator('.catalog-row [data-song="sunset"]').first().click();
      await expectReminder('demo song again', '日落慢拍');
      // passed once, it still comes up the next time
      await passPlayPrompts(page);
      state = await showing();
      expect(state.open && !state.reminder && state.text.includes('开始演奏'), 'settings after passing the reminders: ' + JSON.stringify(state));
      await page.keyboard.press('Escape');
      await page.locator('.catalog-row [data-song="sunset"]').first().click();
      await expectReminder('demo song after passing it once', '日落慢拍');
      await page.keyboard.press('Escape');
      // a lesson
      await page.locator('[data-nav="lessons"]').first().click();
      await page.locator('[data-lesson="pulse"]').click();
      await expectReminder('lesson', '找到第一拍');
      await page.keyboard.press('Escape');
      // a full song with drum cues asks; the same song played freely does not
      await page.goto(base + '/?source=full');
      await page.locator('[data-full-guided="funkorama"]').click();
      await expectReminder('full song with cues', 'Funkorama');
      await page.keyboard.press('Escape');
      await page.locator('[data-full-track="funkorama"]').click();
      await page.waitForFunction(() => BeatLab.getState().page === 'free');
      state = await showing();
      await context.close();
      expect(!state.open && !state.other, 'free play should start without a reminder: ' + JSON.stringify(state));
      expect(accountCalls.length === 0, 'a guest who only sees the reminder must not contact the account service: ' + accountCalls.join(' '));
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return seen.length + ' reminders: ' + seen.join(', ') + '; free play started directly';
    });

    // ---------- things that must not change ----------
    await check('unchanged-demo-song: an original demo song still plays to its result and saves a record', async () => {
      const { context, page, problems } = await newPage(browser);
      await page.goto(base + '/');
      await page.locator('.catalog-row [data-song="sunset"]').first().click();
      await passPlayPrompts(page);
      await page.locator('[data-speed="1.25"]').click();
      await page.locator('[data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.time > 0.05; }, null, { timeout: 15000 });
      const notes = await page.evaluate(() => BeatEngine.createChart({ bpm: Math.round(90 * 1.25), bars: 8, difficulty: 'easy', pattern: 'pop' }).notes);
      for (const n of notes) {
        await page.waitForFunction(t => { const s = BeatLab.getState().session; return !s || s.time >= t - 0.01; }, n.time, { polling: 'raf', timeout: 30000 });
        await page.keyboard.press(keyOf[n.pad]);
      }
      await page.waitForFunction(() => BeatLab.getState().page === 'result', null, { timeout: 30000 });
      await page.click('[data-result-choice="local"]');   // the run is kept only when the player chooses
      // the score counts up to its value as the result page opens
      await page.waitForFunction(() => { const el = document.querySelector('.score-orbit strong'); return el && el.textContent === el.dataset.score; }, null, { timeout: 5000 });
      const score = await page.locator('.score-orbit strong').innerText();
      const hist = await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-history') || '[]'));
      await context.close();
      expect(Number(score) >= 90, 'score ' + score);
      expect(hist.length === 1 && hist[0].itemId === 'sunset', 'history ' + JSON.stringify(hist));
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return 'score ' + score + ', ' + notes.length + ' cues';
    });

    await check('playable-catalog: current and retired catalog links lead to usable songs, with search and favorites', async () => {
      const { context, page, problems } = await newPage(browser);
      const previewRequests = [];
      page.on('request', request => {
        const url = new URL(request.url());
        if (/apple\.com$|hifive/i.test(url.hostname) || url.port === '8766' || /\/(?:hifive-catalog|catalog)\.js$/.test(url.pathname)) previewRequests.push(url.href);
      });
      await page.addInitScript(() => {
        if (!localStorage.getItem('beatlab-favs')) localStorage.setItem('beatlab-favs', JSON.stringify(['cn-1-1', 'sunset']));
      });
      try {
        for (const query of ['', '?source=curated', '?source=hifive']) {
          await page.goto(base + '/' + query);
          const s = await page.evaluate(() => BeatLab.getState());
          expect(s.librarySource === 'curated' && s.readyCount === 6 && s.catalogCount === 6 && s.previewCount === 0, 'expected a playable catalog at ' + query);
          expect(await page.locator('.catalog-row').count() === 6, 'expected six original songs at ' + query);
          expect(!/试听|Apple Music|HIFIVE|待接入/i.test(await page.locator('main').innerText()), 'a retired source is still being offered');
          if (query === '?source=hifive') expect(new URL(page.url()).searchParams.get('source') === 'curated', 'retired link was not replaced');
        }
        await page.locator('[data-filter="已收藏"]').first().click();
        expect(await page.locator('.catalog-row').count() === 1 && await page.locator('[data-favorite="sunset"]').isVisible(), 'retired favorites must not mask the remaining song');
        await page.locator('[data-filter="全部"]').first().click();
        await page.locator('#song-search').fill('演员');
        expect(await page.locator('.catalog-row').count() === 0, 'search found a retired preview');
        await page.locator('#song-search').fill('蓝调');
        expect(await page.locator('.catalog-row').count() === 1, 'search should find one original');
        await page.locator('[data-favorite="blue"]').click();
        await page.reload();
        await page.locator('[data-filter="已收藏"]').first().click();
        expect(await page.locator('.catalog-row').count() === 2 && await page.locator('[data-favorite="blue"]').isVisible(), 'new and existing playable favorites should persist');
        await page.locator('[data-library-source="full"]').click();
        for (const id of ['carefree', 'funkorama']) expect(await page.locator('[data-full-guided="' + id + '"]').isVisible(), id + ' is missing');
        expect(!previewRequests.length, 'obsolete catalog requests: ' + previewRequests.join(', '));
        expect(!problems.length, 'page problems: ' + problems.join('; '));
        return 'six originals, legacy link, search, favorites and both public tracks';
      } finally { await context.close(); }
    });

    await check('server-abort: cancelled music downloads leave no traceback in the server window', async () => {
      const net = require('node:net');
      const before = serverLog().length;
      // a browser cancels media requests at any moment: before the first byte is read, or part-way through
      for (let i = 0; i < 24; i++) {
        await new Promise(resolve => {
          const s = net.connect(Number(PORT), '127.0.0.1', () => {
            s.write('GET /assets/music/funkorama.mp3 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
            if (i % 2 === 0) setTimeout(() => s.destroy(), 5);
          });
          let got = 0;
          s.on('data', d => { got += d.length; if (i % 2 === 1 && got > 200000) s.destroy(); });
          s.on('close', resolve); s.on('error', resolve);
        });
      }
      await sleep(1000);
      const log = serverLog().slice(before);
      const tb = (log.match(/Traceback/g) || []).length;
      const { context, page } = await newPage(browser);
      const resp = await page.goto(base + '/');
      await context.close();
      expect(resp.status() === 200, 'server stopped answering');
      expect(tb === 0, tb + ' tracebacks after 24 aborted downloads');
      return '24 aborted downloads (12 before the first byte), 0 tracebacks, server still answers';
    });

    // ---------- drum voices ----------
    // Plays every pad of both kits on a second BeatAudio of the page and reads the level on its output.
    const voiceLevels = page => page.evaluate(async () => {
      const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
      const audio = new BeatAudio();
      await audio.unlock();
      await audio._decoding;
      const analyser = audio.context.createAnalyser();
      analyser.fftSize = 2048;
      audio._compressor.connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      const out = { loaded: audio.sampleState.loaded, levels: {}, refused: audio.hit('tom', 0.9) === false && audio.hit('cowbell', 0.9) === false };
      for (const kit of ['studio', 'electronic']) {
        audio.setKit(kit);
        for (const pad of BeatAudio.PADS) {
          const played = audio.hit(pad, 0.9);
          let peak = 0;
          for (let i = 0; i < 6; i += 1) {
            await wait(25);
            analyser.getFloatTimeDomainData(data);
            for (const value of data) peak = Math.max(peak, Math.abs(value));
          }
          out.levels[kit + ':' + pad] = played ? Math.round(peak * 1000) / 1000 : -1;
          audio.stop();
          await wait(60);
        }
      }
      await audio.context.close();
      return out;
    });

    await check('drum-voices: all eight pads sound in both kits, the studio kit from its recordings', async () => {
      const { context, page, problems } = await newPage(browser);
      await page.goto(base + '/');
      await page.locator('[data-nav="free"]').first().click();
      await page.locator('[data-free-mode="drum"]').click();
      await page.locator('.drum-pad[data-pad="snare"]').click();
      await page.waitForFunction(() => BeatLab.getState().drumSamples === 8, null, { timeout: 8000 });
      const v = await voiceLevels(page);
      await context.close();
      const quiet = Object.entries(v.levels).filter(([, level]) => !(level > 0.03));
      expect(v.loaded.length === 8, 'recordings decoded: ' + v.loaded.join(','));
      expect(Object.keys(v.levels).length === 16 && !quiet.length, 'silent voices: ' + JSON.stringify(quiet));
      expect(v.refused, 'a pad that does not exist was played');
      expect(!problems.length, 'page problems: ' + problems.join('; '));
      return Object.entries(v.levels).map(([name, level]) => name.replace('studio:', 's:').replace('electronic:', 'e:') + ' ' + level).join(', ');
    });

    await check('drum-sample-missing: a recording that cannot be read leaves only that pad on its synthesized stand-in', async () => {
      const { context, page } = await newPage(browser);
      await page.route(/kick-01\.wav/, route => route.abort());
      await page.goto(base + '/');
      await page.locator('[data-nav="free"]').first().click();
      await page.locator('[data-free-mode="drum"]').click();
      await page.locator('.drum-pad[data-pad="kick"]').click();
      await page.waitForFunction(() => BeatLab.getState().drumSamples === 7, null, { timeout: 8000 });
      const pad = await lastPad(page);
      const v = await voiceLevels(page);
      await context.close();
      expect(pad.includes('底鼓'), 'the kick did not register: ' + pad);
      expect(v.loaded.length === 7 && !v.loaded.includes('kick'), 'recordings decoded: ' + v.loaded.join(','));
      expect(v.levels['studio:kick'] > 0.03 && v.levels['studio:snare'] > 0.03, 'levels: ' + JSON.stringify(v.levels));
      return '7 recordings in use, kick stand-in at ' + v.levels['studio:kick'] + ', snare recording at ' + v.levels['studio:snare'];
    });

    const failed = results.filter(r => !r.ok);
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
    console.log('');
    console.log((results.length - failed.length) + ' passed, ' + failed.length + ' failed of ' + results.length + '  (details and screenshots: ' + OUT + ')');
    if (failed.length) process.exitCode = 1;
  });
})().catch(e => { console.error('HARNESS FAIL', e.stack || e.message); process.exit(2); });
