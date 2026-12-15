// 「跟拍 / 跟手」 end to end: the cards in a song's settings (跟手 first, recommended and chosen on a first visit,
// the last choice kept on the device), what each card says, and what
// 跟手 does once it runs. 跟拍 is how every play-along has always worked (the clock is the authority); 跟手
// holds the chart at the next target until the right pad is struck, so nothing is ever missed, nothing is
// scored, and nothing is kept as a result.
//
//   node tests/e2e/follow-mode.cjs [appDir] [port]
//   SHOTS            folder for screenshots (optional)
//   see lib.cjs for PLAYWRIGHT_DIR and BROWSER_PATH
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { withApp, newPage, sleep, passPlayPrompts } = require('./lib.cjs');

const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = Number(process.argv[3] || 8851);
const SHOTS = process.env.SHOTS || '';
let checks = 0;
const pass = text => { checks += 1; console.log('PASS follow: ' + text); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: true }); };

const session = page => page.evaluate(() => window.BeatLab.getState().session);
const page_ = page => page.evaluate(() => window.BeatLab.getState().page);
const waitFollow = (page, mode) => page.waitForFunction(want => {
  const state = window.BeatLab.getState();
  return state.page === 'game' && state.session && state.session.follow === want;
}, mode, { timeout: 15000 });

// Press the pads of the waiting target until the run reaches its result page. Every target is struck right, so a
// 跟手 run always ends on its own once its last target is done and the chart's clock has run out.
async function playToEnd(page, keys) {
  let guard = 0;
  while (await page_(page) === 'game' && guard < 400) {
    guard += 1;
    const state = await session(page);
    if (state && state.step) for (const pad of state.step) await page.keyboard.press(keys[pad].toLowerCase());
    await sleep(state && state.step ? 70 : 120);
  }
  assert.notEqual(await page_(page), 'game', 'the run reached its result');
}

(async () => {
  await withApp(APP, PORT, async ({ browser, base }) => {
    const { page, problems } = await newPage(browser, undefined, { followMode: null });   // a true first visit
    try {
      await page.goto(base);
      await page.waitForFunction(() => window.BeatLab);
      const keys = await page.evaluate(() => Object.fromEntries(window.BeatLab.pads.map(p => [p.id, p.key])));

      // ---- the switch is in a song's settings: two cards, next to difficulty ---------------------------------------
      await page.waitForSelector('[data-song="sunset"]');
      await page.click('[data-song="sunset"]');
      await passPlayPrompts(page);
      const tap = page.locator('#dialog [data-follow="tap"]');
      const hand = page.locator('#dialog [data-follow="hand"]');
      assert.equal(await tap.count(), 1, 'the 跟拍 side of the switch exists');
      assert.equal(await hand.count(), 1, 'the 跟手 side of the switch exists');
      assert.equal(await hand.getAttribute('aria-pressed'), 'true', '跟手 is chosen on a first visit');
      assert.equal(await page.locator('#dialog .follow-card').first().getAttribute('data-follow'), 'hand', '跟手 is the first card');
      assert.equal(await page.locator('#dialog [data-speed]').count(), 0, 'the drum dialog has no speed choice');
      const tapHint = await tap.innerText();
      assert.match(tapHint, /拍子/, 'the 跟拍 card says the notes fall on the beat: ' + tapHint);
      assert.match(tapHint, /得分/, 'the 跟拍 card says it is scored: ' + tapHint);
      const handCard = await hand.innerText();
      assert.match(handCard, /等你/, 'the 跟手 card says the chart waits, before it is chosen: ' + handCard);
      assert.match(handCard, /不计分/, 'the 跟手 card says it is not scored: ' + handCard);
      assert.match(await hand.locator('.follow-pick').innerText(), /新手推荐/, '跟手 is marked 新手推荐');
      await shot(page, 'dialog-hand');
      pass('the settings dialog offers 跟手 first (recommended, chosen) and 跟拍, each card saying how it works');

      // ---- the choice is kept on this device ----------------------------------------------------------
      await tap.click();
      await sleep(60);
      assert.equal(await page.locator('#dialog .follow-card.active').getAttribute('data-follow'), 'tap', 'the 跟拍 card is the chosen one');
      assert.equal(await page.evaluate(() => localStorage.getItem('beatlab-follow-mode')), 'tap', 'the choice is saved');
      await page.reload();
      await page.waitForFunction(() => window.BeatLab);
      await page.waitForSelector('[data-song="sunset"]');
      await page.click('[data-song="sunset"]');
      await passPlayPrompts(page);
      assert.equal(await page.locator('#dialog [data-follow="tap"]').getAttribute('aria-pressed'), 'true', '跟拍 comes back after a reload');
      await shot(page, 'dialog-tap');
      await page.locator('#dialog [data-follow="hand"]').click();
      await sleep(60);
      assert.equal(await page.locator('#dialog .follow-card.active').getAttribute('data-follow'), 'hand', 'the 跟手 card is the chosen one');
      pass('the chosen card is kept on this device and comes back after a reload');

      // ---- 跟手 runs: the chart holds still, the right pad advances it --------------------------------
      await page.click('#dialog [data-action="start-play"]');
      await waitFollow(page, 'hand');
      assert.match(await page.locator('.game-header p').innerText(), /跟手/, 'the game header says 跟手');
      assert.match(await page.locator('.game-bottom').innerText(), /下一个/, 'the footer says the next one follows your hit');
      await page.waitForFunction(() => window.BeatLab.getState().session.ready === true, null, { timeout: 15000 });
      assert.equal(await page.evaluate(() => localStorage.getItem('beatlab-follow-mode')), 'hand', 'a 跟手 run keeps 跟手 as the choice');
      await shot(page, 'game-hand');
      pass('开始演奏 opens a 跟手 run, and the page says so');

      const first = await session(page);
      assert.equal(first.stepIndex, 0);
      assert.ok(Array.isArray(first.step) && first.step.length >= 1, 'the current target is known: ' + JSON.stringify(first.step));
      assert.ok(first.steps > 4, 'the chart has several targets: ' + first.steps);
      const press = async pad => { await page.keyboard.press(keys[pad].toLowerCase()); await sleep(70); };

      // A wrong pad leaves the target where it is and is counted as a mistake, not as a miss.
      const wrongPad = await page.evaluate(step => window.BeatLab.pads.map(p => p.id).find(id => !step.includes(id)), first.step);
      await press(wrongPad);
      const afterWrong = await session(page);
      assert.equal(afterWrong.stepIndex, 0, 'a wrong pad does not advance the chart');
      assert.equal(afterWrong.wrong, 1, 'the wrong pad is counted: ' + JSON.stringify(afterWrong));
      pass('a wrong pad keeps the target and is counted as a mistake');

      // The right pad advances it, one target at a time, however long the player takes.
      await sleep(600);   // far longer than any judging window: 跟手 never calls that a miss
      const beforeHit = await session(page);
      assert.equal(beforeHit.stats.miss, 0, '跟手 has no misses');
      for (const pad of first.step) await press(pad);
      const afterHit = await session(page);
      assert.equal(afterHit.stepIndex, 1, 'the right pad advances one target');
      assert.equal(afterHit.hits, 1, 'the target counts as done');
      pass('the right pad advances the chart, and waiting never counts as a miss');

      // ---- to the end: a plain finish with no score and nothing kept -------------------------------
      const before = await page.evaluate(() => localStorage.getItem('beatlab-history'));
      await playToEnd(page, keys);
      await page.waitForSelector('.hand-result');
      assert.equal(await page.locator('[data-result-choice]').count(), 0, '跟手 has nothing to settle: no board, no score');
      const body = await page.locator('.result-page').innerText();
      assert.match(body, /跟手/, 'the result says which mode it was: ' + body);
      assert.match(body, /不计分/, 'the result says it is not scored');
      const after = await page.evaluate(() => localStorage.getItem('beatlab-history'));
      assert.equal(after, before, 'a 跟手 run is not written to 我的记录');
      await shot(page, 'result-hand');
      pass('the 跟手 run ends on its own result, with no score, no board and no record');

      // 再来一遍 keeps the mode; 换成跟拍 leaves it.
      await page.click('[data-action="result-retry"]');
      await waitFollow(page, 'hand');
      pass('再来一遍 keeps 跟手');
      await playToEnd(page, keys);
      await page.waitForSelector('.hand-result');
      await page.click('[data-action="result-hand-tap"]');
      await waitFollow(page, 'tap');
      pass('换成跟拍 starts a 跟拍 run, and the switch remembers 跟拍');

      // ---- the mode of the last run is the one the next visit opens with ------------------------------
      await page.goto(base);
      await page.waitForFunction(() => window.BeatLab);
      await page.waitForSelector('[data-song="sunset"]');
      await page.click('[data-song="sunset"]');
      await passPlayPrompts(page);
      assert.equal(await page.locator('#dialog [data-follow="tap"]').getAttribute('aria-pressed'), 'true', '换成跟拍 is kept for the next visit');
      assert.equal(await page.locator('#dialog [data-follow="hand"] .follow-pick').count(), 1, '跟手 stays marked 新手推荐 while 跟拍 is chosen');
      pass('the next visit opens on the mode of the last run, and 跟手 stays recommended');

      // ---- a recording cannot wait for you: the switch is there, disabled, and says why ---------------
      await page.goto(base + '/?source=full');
      await page.waitForSelector('[data-full-guided]');
      await page.click('[data-full-guided]');
      await passPlayPrompts(page);
      assert.ok(await page.locator('#dialog .follow-field').count() >= 1, 'the 整曲 dialog still shows the switch');
      assert.equal(await page.locator('#dialog [data-follow="hand"]').evaluate(el => el.disabled), true, '跟手 is disabled for a recording');
      assert.equal(await page.locator('#dialog [data-follow="tap"]').getAttribute('aria-pressed'), 'true', 'a recording is followed by the beat');
      assert.equal(await page.locator('#dialog .follow-pick').count(), 0, 'a disabled 跟手 is not recommended');
      const lockedHint = await page.locator('#dialog .follow-field').innerText();
      assert.match(lockedHint, /只能跟拍/, 'the disabled switch says why: ' + lockedHint);
      await shot(page, 'dialog-full-track');
      pass('an MP3 play-along shows the switch disabled, with the reason');

      // ---- recordings opened to 跟手: the file is played, and held with the chart -------------------------------
      // The three songs whose chart is dense enough to play along to. The audio is not in git: where it is missing
      // there is nothing to play, and the check says so and moves on.
      const handSongs = await page.evaluate(() => ['tianwailaiwu', 'tme-wozhende', 'tme-nanhai'].map(id => {
        const track = window.BeatFullTrackCatalog.find(t => t.id === id);
        return track ? { id: track.id, src: track.src, name: track.title } : null;
      }).filter(Boolean));
      assert.ok(handSongs.length, 'the 跟手 recordings are in this copy: ' + handSongs.map(s => s.name).join('、'));
      for (const song of handSongs) {
        await page.goto(base + '/?source=full');
        await page.waitForSelector('[data-full-guided="' + song.id + '"]');
        const present = await page.evaluate(src => fetch(src, { method: 'HEAD' }).then(r => r.ok, () => false), song.src);
        if (!present) { pass(song.name + ': audio file not present, 跟手 over the recording skipped'); continue; }
        // Counted from here: a run that is slower than the beat must not seek the recording at every target, because
        // each seek restarts the decoder and replays the last few tens of milliseconds — that is what sounds choppy.
        await page.evaluate(() => {
          const proto = window.BeatSyncPlayer.prototype, realign = proto.realign;
          window.__seeks = 0;
          proto.realign = function (...args) { window.__seeks += 1; return realign.apply(this, args); };
        });
        await page.locator('[data-full-guided="' + song.id + '"]').click();
        await passPlayPrompts(page);
        const handCard = page.locator('#dialog [data-follow="hand"]');
        assert.equal(await handCard.evaluate(el => el.disabled), false, song.name + ': 跟手 is open on this recording');
        assert.match(await page.locator('#dialog .follow-field').innerText(), /录音会跟着停下来等你/, song.name + ': the card says the recording waits');
        await handCard.click();
        assert.equal(await handCard.getAttribute('aria-pressed'), 'true', song.name + ': 跟手 can be chosen');
        await shot(page, 'dialog-hand-recording-' + song.id);
        await page.locator('#dialog [data-action="start-play"]').click();
        await waitFollow(page, 'hand');

        // The file starts at its own beginning, so it runs through the intro and is held at the first target.
        const ran = await page.waitForFunction(() => {
          const s = window.BeatLab.getState().session;
          return !!(s && s.music && !s.music.paused && !s.waiting && s.music.position > 0.2);
        }, null, { timeout: 15000 }).then(() => true, () => false);
        assert.ok(ran, song.name + ': the recording plays while the chart clock runs');

        // A strike on the approaching first target, far ahead of it: answered, not taken, so the file never jumps.
        const awaiting = await session(page);
        for (const pad of awaiting.step) await page.keyboard.press(keys[pad].toLowerCase());
        await sleep(120);
        const early = await session(page);
        assert.equal(early.stepIndex, 0, song.name + ': the target still waits');
        assert.equal(early.hits, 0, song.name + ': the early strike is not counted as a hit');
        assert.equal(early.wrong, 0, song.name + ': nor as a mistake');
        assert.equal(early.music.paused, false, song.name + ': the recording plays on undisturbed');
        assert.match(await page.locator('#judgment').innerText(), /敲快了/, song.name + ': the page says the strike came early');

        // The first target can be nineteen seconds into the song; wait for it to come.
        const held = await page.waitForFunction(() => {
          const s = window.BeatLab.getState().session;
          return !!(s && s.music && s.music.paused && s.step);
        }, null, { timeout: 45000 }).then(() => session(page), () => null);
        assert.ok(held, song.name + ': the recording is held while the first target waits');
        assert.ok(Math.abs(held.music.position - held.time) < 0.5, `${song.name}: held on the target's beat: clock ${held.time.toFixed(2)} file ${held.music.position.toFixed(2)}`);
        await sleep(600);
        const stillHeld = await session(page);
        assert.equal(stillHeld.music.paused, true, song.name + ': the wait does not run the recording on');
        assert.ok(Math.abs(stillHeld.music.position - held.music.position) < 0.4, `${song.name}: the held file stays put: ${held.music.position.toFixed(2)} -> ${stillHeld.music.position.toFixed(2)}`);
        const seeksBefore = await page.evaluate(() => window.__seeks);
        assert.ok(seeksBefore <= 2, `${song.name}: the recording was only placed, not seeked at each target: ${seeksBefore}`);

        for (const pad of stillHeld.step) await page.keyboard.press(keys[pad].toLowerCase());
        await sleep(300);
        const up = await session(page);
        assert.equal(up.music.paused, false, song.name + ': the strike takes the recording up again');
        assert.equal(await page.evaluate(() => window.__seeks), seeksBefore, song.name + ': the strike resumes it where it stopped, with no seek');
        await sleep(500);
        const on = await session(page);
        assert.ok(on.music.position > up.music.position + 0.2, `${song.name}: it runs on from there: ${up.music.position.toFixed(2)} -> ${on.music.position.toFixed(2)}`);
        assert.ok(Math.abs(on.time - on.music.position) < 0.4, `${song.name}: the clock and the file move together: clock ${on.time.toFixed(2)} vs file ${on.music.position.toFixed(2)}`);

        // A run of strikes at mixed lateness: the file must not creep ahead of the chart, or the clock has to jump a
        // quarter of a beat to catch up — which is what a skipped note looks like.
        for (const delay of [0, 120, 300, 80, 500, 250]) {
          await page.waitForFunction(() => {
            const s = window.BeatLab.getState().session;
            return !!(s && s.waiting && s.step);
          }, null, { timeout: 30000 });
          await sleep(delay);
          const due = await session(page);
          for (const pad of due.step) await page.keyboard.press(keys[pad].toLowerCase());
          await sleep(220);
          const after = await session(page);
          assert.ok(after.music.position - after.time < 0.12, `${song.name}: the file does not creep ahead of the chart: ${(after.music.position - after.time).toFixed(3)} s`);
        }
        await shot(page, 'hand-recording-' + song.id);
        pass(song.name + ' opened to 跟手 runs from its intro, waits on its targets and does not jump on an early strike');
      }

      // ---- one moment of two pads goes down as one ---------------------------------------------------------------
      // The 进阶 chart of 天外来物 opens on a kick and a hat together. Struck one at a time, both notes must stay on
      // the chart until the second is in: nothing disappears before its moment.
      await page.goto(base + '/?source=full');
      await page.waitForSelector('[data-full-guided="tianwailaiwu"]');
      await page.locator('[data-full-guided="tianwailaiwu"]').click();
      await passPlayPrompts(page);
      await page.click('#dialog [data-difficulty="normal"]');
      await page.locator('#dialog [data-follow="hand"]').click();
      await page.locator('#dialog [data-action="start-play"]').click();
      await waitFollow(page, 'hand');
      const waiting = await page.waitForFunction(() => {
        const s = window.BeatLab.getState().session;
        return !!(s && s.waiting && s.step && s.step.length === 2);
      }, null, { timeout: 30000 }).then(() => true, () => false);
      assert.ok(waiting, 'a target of two pads is waiting');
      const pair = await session(page);
      assert.equal(pair.judged, 0, 'nothing has been taken down yet');
      const [firstPad, secondPad] = pair.step;
      await page.keyboard.press(keys[firstPad].toLowerCase());
      await sleep(150);
      const half = await session(page);
      assert.equal(half.judged, 0, 'one pad does not take the moment down');
      assert.deepEqual(half.step, [secondPad], 'the other pad still waits');
      await page.keyboard.press(keys[secondPad].toLowerCase());
      await sleep(150);
      const both = await session(page);
      assert.equal(both.judged, 2, 'then both notes go down together');
      pass('a target of two pads waits for both, and the two notes go down together');

      // ---- the piano side has the same switch, and its targets are keys ---------------------------
      await page.goto(base);
      await page.waitForFunction(() => window.BeatLab && window.BeatPiano);
      await page.click('[data-nav="piano"]');
      await page.waitForSelector('[data-piano-song="piano-twinkle"]');
      await page.click('[data-piano-song="piano-twinkle"]');
      await passPlayPrompts(page);
      assert.equal(await page.locator('#dialog [data-follow="hand"]').count(), 1, 'the piano keeps the switch');
      assert.equal(await page.locator('#dialog .follow-card').first().getAttribute('data-follow'), 'hand', '跟手 is the first card on the piano too');
      assert.equal(await page.locator('#dialog [data-speed]').count(), 0, 'the piano dialog has no speed choice');
      await page.locator('#dialog [data-follow="hand"]').click();
      const pianoHint = await page.locator('#dialog [data-follow="hand"]').innerText();
      assert.match(pianoHint, /按对了/, 'the piano says 按 where the drums say 敲: ' + pianoHint);
      await page.click('#dialog [data-action="start-play"]');
      await waitFollow(page, 'hand');
      await page.waitForFunction(() => window.BeatLab.getState().session.ready === true, null, { timeout: 15000 });
      const pianoStep = await session(page);
      assert.equal(await page.evaluate(id => window.BeatPiano.isKey(id), pianoStep.step[0]), true, 'the target is a key: ' + JSON.stringify(pianoStep.step));
      await page.click(`.game-pads [data-pad="${pianoStep.step[0]}"]`);
      await sleep(160);
      assert.equal((await session(page)).stepIndex, 1, 'a key advances the piano chart');
      pass('the piano has the same cards and no speed, and its 跟手 targets are keys');

      // ---- six cues missed in a row: 跟拍 offers the mode that has no clock -------------------------
      await page.goto(base);
      await page.waitForFunction(() => window.BeatLab);
      await page.waitForSelector('[data-song="sunset"]');
      await page.click('[data-song="sunset"]');
      await passPlayPrompts(page);
      assert.equal(await page.locator('#dialog [data-follow="hand"]').getAttribute('aria-pressed'), 'true', 'the 跟手 run on the piano is the one kept');
      await page.locator('#dialog [data-follow="tap"]').click();
      assert.equal(await page.locator('#dialog [data-follow="tap"]').getAttribute('aria-pressed'), 'true', 'the run is a 跟拍 one');
      await page.click('#dialog [data-action="start-play"]');
      await waitFollow(page, 'tap');
      await page.waitForFunction(() => {
        const toast = document.querySelector('#toast');
        return toast && toast.classList.contains('visible') && /跟手/.test(toast.textContent);
      }, null, { timeout: 30000 });
      const nudge = await page.locator('#toast').innerText();
      assert.match(nudge, /停下来等你/, 'the reminder says what 跟手 does: ' + nudge);
      await shot(page, 'toast-nudge');
      pass('missing six cues in a row points at 跟手');

      assert.deepEqual(problems, [], 'the page reported no errors: ' + JSON.stringify(problems));
      console.log(`\n${checks} checks passed`);
    } finally {
      await page.close();
    }
  });
})().catch(error => { console.error('FAIL follow: ' + (error && error.stack || error)); process.exit(1); });
