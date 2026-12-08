// Run with the same PLAYWRIGHT_DIR/BROWSER_PATH as the other browser checks.
// The two pages share a fresh browser context so no real player settings change.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { withApp, newPage } = require('./lib.cjs');
const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = Number(process.argv[3] || 29876);

const input = (page, field) => page.locator('[data-field="' + field + '"] input[type="number"]');
const pick = (page, key, value) => page.locator('[data-' + key + '="' + value + '"]').click();
async function edit(page, field, value) {
  await input(page, field).fill(String(value));
  await input(page, field).press('Tab');
}
async function ready(page, gender) {
  await page.waitForFunction(want => {
    const preview = document.querySelector('#pose-preview')?.contentWindow?.Drum3D;
    return preview?.poseEditor?.ready && preview.avatar === want && !document.querySelector('#test-hit').disabled;
  }, gender, { timeout: 60000 });
}
const stored = (page, gender) => page.evaluate(g => DrumPose.load(g), gender);

withApp(APP, PORT, async ({ browser, base }) => {
  const { page, context } = await newPage(browser, { width: 1360, height: 850 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/drummer-pose.html?gender=male');
  await ready(page, 'male');
  const initial = await stored(page, 'male');
  assert.equal(await input(page, 'wrist').inputValue(), String(initial.L.wrist));

  // One completed slider edit corresponds to one undo. A single hand may then differ.
  const slider = page.locator('[data-field="wrist"] input[type="range"]');
  await slider.focus();
  await slider.press('ArrowRight');
  await slider.press('Tab');
  assert.equal(await input(page, 'wrist').inputValue(), String(initial.L.wrist + 1));
  await page.locator('#undo-pose').click();
  assert.equal(await input(page, 'wrist').inputValue(), String(initial.L.wrist));
  await edit(page, 'wrist', 35);
  await pick(page, 'hand', 'L');
  await edit(page, 'wrist', -24);
  await pick(page, 'hand', 'R');
  assert.equal(await input(page, 'wrist').inputValue(), '35');
  await pick(page, 'hand', 'both');
  assert.equal(await input(page, 'wrist').inputValue(), '', 'mixed values are distinct from zero');
  await pick(page, 'view', 'hand');
  await pick(page, 'phase', 'contact');
  assert.equal(await input(page, 'wristLow').inputValue(), '0');
  await edit(page, 'wristLow', -32);
  await page.locator('#test-hit').click();
  await pick(page, 'phase', 'ready');
  assert.equal(await input(page, 'wrist').inputValue(), '');
  await pick(page, 'view', 'side');
  await pick(page, 'section', 'body');
  await edit(page, 'seatHeight', 5);
  assert.deepEqual(await stored(page, 'male'), initial, 'edits stay private until saved');
  await page.locator('#save-pose').click();
  const saved = await stored(page, 'male');
  assert.equal(saved.L.wrist, -24);
  assert.equal(saved.R.wrist, 35);
  assert.equal(saved.L.wristLow, -32);
  assert.equal(saved.R.wristLow, -32);
  assert.equal(saved.body.seatHeight, 5);
  assert.deepEqual(await stored(page, 'female'), initial);
  await page.locator('#reset-pose').click();
  assert.equal(await input(page, 'seatHeight').inputValue(), '0');
  await page.locator('#undo-pose').click();
  assert.equal(await input(page, 'seatHeight').inputValue(), '5');

  await pick(page, 'gender', 'female');
  await ready(page, 'female');
  await pick(page, 'section', 'hand');
  await pick(page, 'hand', 'both');
  assert.equal(await input(page, 'wrist').inputValue(), '19');
  await edit(page, 'roll', 17);
  await pick(page, 'gender', 'male');
  await ready(page, 'male');
  await pick(page, 'gender', 'female');
  await ready(page, 'female');
  assert.equal(await input(page, 'roll').inputValue(), '17', 'keep an unsaved model draft when switching');
  await page.locator('#save-pose').click();
  assert.equal((await stored(page, 'female')).L.roll, 17);
  assert.deepEqual(await stored(page, 'male'), saved);

  await page.goto(base + '/drummer-pose.html?gender=male');
  await ready(page, 'male');
  await pick(page, 'hand', 'L');
  assert.equal(await input(page, 'wrist').inputValue(), '-24');
  await page.setViewportSize({ width: 390, height: 844 });
  await input(page, 'grip').scrollIntoViewIfNeeded();
  const layout = await page.evaluate(() => {
    const rect = document.querySelector('#pose-preview').getBoundingClientRect();
    return { left: rect.left, right: rect.right, visibleHeight: Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top),
      width: document.documentElement.scrollWidth };
  });
  assert.ok(layout.left >= 0 && layout.right <= 391 && layout.visibleHeight > 100 && layout.width <= 391,
    'mobile adjustments keep the stage visible without horizontal scrolling: ' + JSON.stringify(layout));
  await edit(page, 'grip', 17);
  await page.locator('#save-pose').click();
  assert.equal((await stored(page, 'male')).L.grip, 17);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Male and female pose preview, hand selection, undo, phase, save and mobile controls passed.');

  // Upper arm, forearm and wrist: each control moves the arm the way its label says, both hands mirrored.
  const arm = await newPage(browser, { width: 1360, height: 850 });
  try {
    await arm.page.goto(base + '/drummer-pose.html?gender=female');
    await ready(arm.page, 'female');
    const groups = await arm.page.$$eval('.group-title', titles => titles.map(t => t.textContent));
    assert.deepEqual(groups, ['大臂', '小臂', '手腕', '手指', '鼓棒']);
    // Joints relative to the shoulder, along the drummer's own up / forward / outward (outward = away from the middle).
    const measure = () => arm.page.evaluate(() => new Promise(resolve => {
      const preview = document.querySelector('#pose-preview').contentWindow;
      preview.requestAnimationFrame(() => preview.requestAnimationFrame(() => {
        const out = {};
        for (const side of ['L', 'R']) {
          const j = preview.Drum3D.poseEditor.joints(side);
          const outward = side === 'R' ? j.right : j.right.map(v => -v);
          const rel = p => {
            const d = p.map((v, i) => v - j.shoulder[i]);
            const dot = a => d.reduce((s, v, i) => s + v * a[i], 0);
            return { up: d[1], fwd: dot(j.forward), out: dot(outward), raw: p };
          };
          out[side] = { elbow: rel(j.elbow), wrist: rel(j.wrist), knuckle: rel(j.knuckle), tip: rel(j.stickTip),
            fingertip: rel(j.fingertip), radial: j.index.map((v, i) => v - j.pinky[i]) };
        }
        resolve(out);
      }));
    }));
    const moved = (a, b) => Math.hypot(...a.raw.map((v, i) => v - b.raw[i]));
    const base0 = await measure();
    // Each check moves one control the given number of degrees away from the model's default and back.
    const checks = [
      ['upperRaise', 20, (b, a) => a.wrist.fwd - b.wrist.fwd > 0.03 && a.wrist.up - b.wrist.up > 0.02],
      ['upperOut', 20, (b, a) => a.wrist.out - b.wrist.out > 0.02 && a.elbow.out - b.elbow.out > 0.03],
      ['elbow', 20, (b, a) => a.elbow.out - b.elbow.out > 0.02 && moved(a.wrist, b.wrist) < 0.04],
      ['foreLift', 20, (b, a) => a.wrist.up - b.wrist.up > 0.04 && moved(a.elbow, b.elbow) < 0.002],
      ['foreIn', 20, (b, a) => b.wrist.out - a.wrist.out > 0.04 && moved(a.elbow, b.elbow) < 0.002],
      ['wristSide', 20, (b, a) => moved(a.wrist, b.wrist) < 0.002 && moved(a.tip, b.tip) > 0.03 &&
        a.knuckle.raw.reduce((s, v, i) => s + (v - b.knuckle.raw[i]) * b.radial[i], 0) > 0],
      // 手指弯曲: less curl lets the fingertips out, away from the wrist.
      ['curl', -40, (b, a) => Math.hypot(...a.fingertip.raw.map((v, i) => v - a.wrist.raw[i])) >
        Math.hypot(...b.fingertip.raw.map((v, i) => v - b.wrist.raw[i])) + 0.01],
    ];
    for (const [field, delta, ok] of checks) {
      const standard = await arm.page.evaluate(f => DrumPose.defaults().L[f], field);
      const value = standard + delta;
      await edit(arm.page, field, value);
      const after = await measure();
      for (const side of ['L', 'R']) {
        assert.ok(ok(base0[side], after[side]), field + ' ' + value + ' moves the ' + side + ' arm as labelled: ' +
          JSON.stringify({ before: base0[side], after: after[side] }));
      }
      // back to the model's own default, which is what the whole check started from
      await edit(arm.page, field, standard);
    }
    // 鼓棒: under 双手 each stick has its own controls, and editing one leaves the other stick where it was.
    assert.deepEqual(await arm.page.$$eval('.side-title', titles => titles.map(t => t.textContent)), ['左棒', '右棒']);
    for (const side of ['L', 'R']) {
      const otherSide = side === 'L' ? 'R' : 'L';
      for (const [field, delta] of [['stickYaw', 30], ['stickPitch', -20], ['grip', 6]]) {
        const box = arm.page.locator('[data-field="' + field + '"][data-side="' + side + '"] input[type="number"]');
        const standard = await arm.page.evaluate(([s, f]) => DrumPose.defaults()[s][f], [side, field]);
        await box.fill(String(standard + delta));
        await box.press('Tab');
        const after = await measure();
        assert.ok(moved(after[side].tip, base0[side].tip) > 0.02, side + ' ' + field + ' moves its own stick');
        assert.ok(moved(after[otherSide].tip, base0[otherSide].tip) < 1e-4, side + ' ' + field + ' leaves the ' + otherSide + ' stick alone');
        await box.fill(String(standard));
        await box.press('Tab');
      }
    }
    // One hand selected: only that stick's controls, without the left/right headings.
    await pick(arm.page, 'hand', 'L');
    assert.equal(await arm.page.locator('.side-title').count(), 0);
    assert.equal(await arm.page.locator('[data-field="stickYaw"]').count(), 1);
    await pick(arm.page, 'hand', 'both');
    // Back at the defaults the arm is where it started, so a day's tuning is exactly what was saved.
    const again = await measure();
    for (const side of ['L', 'R']) {
      for (const joint of ['elbow', 'wrist', 'knuckle', 'tip']) assert.ok(moved(again[side][joint], base0[side][joint]) < 1e-4, side + ' ' + joint);
    }
    // 复制到另一模型: the values become the other model's draft, one undo step there, not saved yet.
    const standard = await arm.page.evaluate(() => DrumPose.defaults().L.upperRaise);
    await edit(arm.page, 'upperRaise', standard + 10);
    await arm.page.click('#copy-model');
    assert.match(await arm.page.textContent('#save-status'), /已复制到西装男/);
    await pick(arm.page, 'gender', 'male');
    await ready(arm.page, 'male');
    assert.equal(await input(arm.page, 'upperRaise').inputValue(), String(standard + 10));
    assert.deepEqual(await stored(arm.page, 'male'), await arm.page.evaluate(() => DrumPose.defaults()), 'copying does not save');
    assert.ok(await arm.page.locator('[data-gender="male"]').evaluate(el => el.classList.contains('unsaved')));
    await arm.page.locator('#undo-pose').click();
    assert.equal(await input(arm.page, 'upperRaise').inputValue(), String(standard));
    // 复制为文本: a readable block with the model name and every value, on its way to the clipboard.
    await arm.page.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.__copied = text; }; });
    await arm.page.click('#copy-text');
    const text = await arm.page.evaluate(() => window.__copied);
    assert.match(text, /^西装男\n/);
    assert.match(text, /双手：大臂前抬 11° /);
    assert.match(text, /手掌翻转 -45°/);
    assert.match(text, /手指弯曲 80%/);
    assert.match(text, /握点距棒尾 10cm/);
    assert.match(text, /\n身体：身体前倾 0° · 坐姿高度 0cm/);
    assert.match(await arm.page.textContent('#save-status'), /已复制为文本/);
    // The scene looks for an optional downloaded kit first (models/drum-kit.*); its 404 is expected.
    assert.deepEqual(arm.problems.filter(p => !/models\/drum-kit/.test(p)), []);
    console.log('Upper arm, forearm and wrist-side controls move both arms as labelled and return to the default pose.');
    console.log('Under 双手 the left and right sticks have their own controls; each moves only its own stick.');
    console.log('复制到另一模型 copies the values into the other model as one undoable, unsaved step; 复制为文本 writes them as text.');
  } finally { await arm.context.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });
