// The drum-position guide (guide.js): the free page's onboarding overlay over the 3D kit.
//
//   node tests/e2e/guide.cjs [appDir] [port]
//
// The 3D part needs the three.js CDN. Where it cannot load the guide must still run its three steps
// over the ring fallback, so one check blocks the CDN and walks the same steps. A phone viewport
// checks the real touch targets. The return flight, sweep and playable 3D kit are checked in a
// fresh profile; a return visit must open the kit directly. No drum and no account.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { withApp, newPage, openFreeControls, chooseFreeMode, sleep } = require('./lib.cjs');
const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = process.argv[3] || '8851';

// The eight strips from the player's left to right, the order of the lanes and of the keys. ink is the printed head of
// each strip, its colour across its whole width and the drawing of its instrument [left, top, right, bottom], in pixels
// on the 2048×1176 mat artwork (the drawings all lie between rows 290 and 442).
const PADS = [
  { id: 'hat', name: '踩镲', key: 'A', ink: [448, 290, 626, 442] },
  { id: 'crash', name: '碎音镲', key: 'S', ink: [648, 290, 827, 442] },
  { id: 'snare', name: '军鼓', key: 'D', ink: [849, 290, 1027, 442] },
  { id: 'tomHi', name: '高音通鼓', key: 'F', ink: [1049, 290, 1228, 442] },
  { id: 'kick', name: '底鼓', key: 'H', ink: [1250, 290, 1428, 442] },
  { id: 'tomMid', name: '中音通鼓', key: 'J', ink: [1450, 290, 1628, 442] },
  { id: 'tomLo', name: '低音通鼓', key: 'K', ink: [1650, 290, 1829, 442] },
  { id: 'ride', name: '叮叮镲', key: 'L', ink: [1851, 290, 2029, 442] },
];

// Leave playback intact and capture the voices it receives in this page.
function observeSounds(page) {
  return page.evaluateHandle(() => {
    const ids = [];
    const hit = BeatAudio.prototype.hit;
    BeatAudio.prototype.hit = function (id, ...args) {
      ids.push(id);
      return hit.call(this, id, ...args);
    };
    return ids;
  });
}

async function checkLandedPatterns(page) {
  const labels = await page.locator('.dg-pill').evaluateAll((pills) => pills.map((pill) => {
    const image = pill.querySelector('.dg-pattern image');
    const svg = image?.ownerSVGElement;
    return {
      name: pill.querySelector('b').textContent,
      text: pill.innerText,
      visible: svg?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
      src: image?.getAttribute('href'),
      crop: svg?.getAttribute('viewBox'),
      flightCrop: pill.closest('.dg-chip').querySelector('.dg-tile svg').getAttribute('viewBox'),
    };
  }));
  assert.deepEqual(labels.map((label) => label.name), PADS.map((pad) => pad.name));
  assert.equal(await page.locator('.dg-pill kbd:visible').count(), 0, 'no keycaps on the kit');
  assert.doesNotMatch(await page.locator('.dg-text').innerText(), /键盘|快捷键/);
  for (const [index, label] of labels.entries()) {
    const { name, ink: [left, top, right, bottom] } = PADS[index];
    assert.ok(label.visible, name + ' has a visible mat pattern after landing');
    assert.ok(label.text.trim() && !/[ASDFHJKL]/.test(label.text), name + ' is labelled without a key letter');
    assert.equal(new URL(label.src, page.url()).pathname, '/assets/drums/drums-face.webp');
    assert.equal(label.crop, label.flightCrop, name + ' keeps the same cut-out throughout its flight');
    const [x, y, w, h] = label.crop.trim().split(/[\s,]+/).map(Number);
    assert.ok(x <= left && y <= top && x + w >= right && y + h >= bottom, name + ' crop contains its complete outer contour');
    assert.ok(w <= (right - left) * 1.1 && h <= (bottom - top) * 1.1, name + ' crop isolates the zone');
  }
}

const names = PADS.map(pad => pad.name);
const voices = PADS.map(pad => pad.id);
const guide = '#drum-guide';
const seenKey = 'beatlab-free-guide-seen';

async function stepOne(page) {
  await page.locator(guide + '.shown').waitFor();
  assert.equal(await page.evaluate(() => BeatGuide.step), 1);
  await page.locator('.dg-card img').evaluate(img => img.decode());
  assert.deepEqual(await page.locator('.dg-card img').evaluate(img => [img.naturalWidth, img.naturalHeight]), [2048, 1176]);
}

async function split(page) {
  // The labels fade in before their automatic landing sounds have finished.
  // Observe all eight landings before testing notes from the player's own input.
  const landed = await page.evaluateHandle(() => {
    const chips = new Set();
    const observer = new MutationObserver(changes => {
      for (const {target} of changes) {
        if (target.matches('.dg-chip.lit')) chips.add(target);
      }
      if (chips.size === 8) observer.disconnect();
    });
    observer.observe(document.querySelector('.dg-chips'), {attributes:true, subtree:true, attributeFilter:['class']});
    return chips;
  });
  await page.locator('.dg-next').click();
  await page.waitForFunction(chips => chips.size === 8 && !document.querySelector('.dg-chip.lit') && BeatGuide.step === 2 &&
    [...document.querySelectorAll('.dg-pill')].filter(el => Number(el.style.opacity) === 1).length === 8, landed);
  await landed.dispose();
  await checkLandedPatterns(page);
}

async function waitForClosed(page) {
  await page.locator(guide).waitFor({state: 'hidden'});
  assert.equal(await page.evaluate(() => BeatGuide.isOpen), false);
  assert.equal(await page.evaluate(() => BeatLab.getState().page), 'free');
}

async function checkStage(page) {
  const stage = page.locator('.free-stage-view');
  await stage.locator('#free-kit.has3d canvas').waitFor();
  assert.match(await stage.locator('h1').innerText(), /JQTempo/);
  assert.equal(await page.locator('#free-stage-panel').isHidden(), true, 'free play opens without the settings drawer');
  const fits = await stage.locator('#free-kit canvas').evaluate(canvas => {
    const r = canvas.getBoundingClientRect();
    return Math.max(Math.abs(r.left), Math.abs(r.top), Math.abs(r.right - innerWidth), Math.abs(r.bottom - innerHeight));
  });
  assert.ok(fits < 3, 'the playable 3D canvas fills the viewport: ' + fits);
}

// Capture actual rendered rectangles and class transitions in the page. Matching only
// the final DOM would miss a flash that started while some pieces were still in flight.
function observeReturn(page) {
  return page.evaluateHandle(() => {
    const root = document.querySelector('#drum-guide');
    const art = root.querySelector('.dg-card img');
    const chips = [...root.querySelectorAll('.dg-chip')];
    const tiles = chips.map(chip => chip.querySelector('.dg-tile'));
    const starts = chips.map(chip => chip.querySelector('.dg-pattern').getBoundingClientRect());
    const result = { travelling: Array(8).fill(false), flashes: [], lastError: null, simultaneous: [], earlyStart: false };
    const delta = (a, b) => Math.max(...['left', 'top', 'width', 'height'].map(key => Math.abs(a[key] - b[key])));
    function destination(i, mat) {
      const {x, y, width, height} = tiles[i].querySelector('svg').viewBox.baseVal;
      return {left: mat.left + x * mat.width / art.naturalWidth, top: mat.top + y * mat.height / art.naturalHeight,
        width: width * mat.width / art.naturalWidth, height: height * mat.height / art.naturalHeight};
    }
    const frame = () => {
      if (!root.classList.contains('shown')) return;
      if (BeatGuide.step === 3) {
        if (root.dataset.phase !== 'ready' && !root.querySelector('.dg-next').disabled) result.earlyStart = true;
        const mat = art.getBoundingClientRect();
        tiles.forEach((tile, i) => {
          const rect = tile.getBoundingClientRect();
          if (Number(getComputedStyle(tile).opacity) > 0.1 && delta(rect, starts[i]) > 4 && delta(rect, destination(i, mat)) > 6) {
            result.travelling[i] = true;
          }
        });
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const observer = new MutationObserver(changes => {
      if (!root.classList.contains('shown')) {
        observer.disconnect();
        return;
      }
      if (BeatGuide.step !== 3) return;
      for (const {target, oldValue} of changes) {
        if (!chips.includes(target) || oldValue.split(' ').includes('lit') || !target.classList.contains('lit')) continue;
        if (!result.flashes.length) {
          const mat = art.getBoundingClientRect();
          result.lastError = tiles.map((tile, i) => delta(tile.getBoundingClientRect(), destination(i, mat)));
        }
        result.flashes.push(target.querySelector('.dg-pill b').textContent);
        result.simultaneous.push(chips.filter(chip => chip.classList.contains('lit')).length);
      }
    });
    observer.observe(root, {subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true});
    return result;
  });
}

async function recallThenPlay(page, {checkTravel = false, rehear = false} = {}) {
  const report = await observeReturn(page);
  await page.locator('.dg-next').click();
  const start = page.getByRole('button', {name: '开始演奏', exact: true});
  assert.ok(await start.isVisible() && await start.isDisabled(), 'start is visible and disabled during the return');
  await page.waitForSelector('#drum-guide[data-phase="ready"]');
  await sleep(750); // longer than a sweep beat: the last state must wait for the player
  assert.equal(await page.evaluate(() => BeatGuide.step), 3);
  assert.equal(await page.locator('.dg-chip.lit').count(), 0);
  assert.ok(await start.isEnabled());
  const actual = await report.jsonValue();
  assert.deepEqual(actual.flashes, names, 'the assembled mat recalls exactly eight zones in physical order');
  assert.ok(actual.lastError.every(px => px < 3), 'all original crops must be in place before the first flash: ' + actual.lastError);
  assert.deepEqual(actual.simultaneous, Array(8).fill(1), 'one flash at a time');
  assert.equal(actual.earlyStart, false, 'start stays disabled until both the flight and the sweep finish');
  if (checkTravel) assert.deepEqual(actual.travelling, Array(8).fill(true), 'all eight crops travel visibly between kit and mat');
  const mat = await page.locator('.dg-card img').boundingBox();
  const viewport = page.viewportSize();
  assert.ok(mat.width > viewport.width * 0.28 && mat.x + mat.width <= viewport.width && mat.y >= 0);
  if (viewport.width >= 980) {
    assert.ok(mat.x > viewport.width / 2, 'the complete mat stays on the right of the kit');
  } else {
    assert.ok(mat.y + mat.height < viewport.height / 2, 'the complete mat stays above the kit on a phone');
  }
  const labels = await page.locator('.dg-chip .dg-pill').evaluateAll(buttons => buttons.map(button => {
    const text = [...button.querySelectorAll('b,i')].find(el => el.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}));
    return {name:button.getAttribute('aria-label'), rect:text?.getBoundingClientRect().toJSON()};
  }));
  assert.equal(labels.length, PADS.length);
  for (const [index, label] of labels.entries()) {
    const pad = PADS[index];
    assert.ok(label.rect && label.name.includes(pad.name), 'the final mat labels ' + pad.name);
    const r = label.rect;
    const x = (r.x + r.width / 2 - mat.x) * 2048 / mat.width, y = (r.y + r.height / 2 - mat.y) * 1176 / mat.height;
    const [left, top, right, bottom] = pad.ink;
    assert.ok(x > left && x < right && y > top && y < bottom, pad.name + ' sits inside its own physical pattern');
    for (const other of labels.slice(0, index)) {
      const t = other.rect;
      assert.ok(r.right <= t.left || r.left >= t.right || r.bottom <= t.top || r.top >= t.bottom, 'the mat names do not overlap');
    }
  }
  if (rehear) {
    const heard = await observeSounds(page);
    await page.getByRole('button', {name: '试听军鼓', exact: true}).click();
    await page.keyboard.press('KeyH');
    assert.deepEqual(await heard.jsonValue(), ['snare', 'kick'], 'the assembled mat can be rehearsed before entering free play');
  }
  await start.click();
  await waitForClosed(page);
  await report.dispose();
}

async function playAll(page, sounds) {
  await sounds.evaluate(ids => { ids.length = 0; });
  for (const {key, name} of PADS) {
    await page.keyboard.press('Key' + key);
    await page.locator('#last-pad').filter({hasText: name}).waitFor();
  }
  assert.deepEqual(await sounds.jsonValue(), voices, 'keyboard -> eight voices, once each');
  await sounds.evaluate(ids => { ids.length = 0; });
  for (const {id, name} of PADS) {
    await page.locator('#free-kit .drum-pad[data-pad="' + id + '"]').click();
    await page.locator('#last-pad').filter({hasText: name}).waitFor();
  }
  assert.deepEqual(await sounds.jsonValue(), voices, 'eight on-screen instruments -> eight voices, once each');
}

withApp(APP, PORT, async ({browser, base}) => {
  const desktop = await newPage(browser, {width: 1440, height: 900});
  try {
    const {page} = desktop;
    await page.goto(base);
    await page.waitForFunction(() => !!window.BeatGuide);
    assert.equal(await page.evaluate(() => BeatGuide.isOpen), false);
    await page.locator('[data-nav="free"]').click();
    await chooseFreeMode(page);   // 自由演奏 first asks 架子鼓 or 钢琴
    await stepOne(page);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), seenKey), null, 'opening the tour does not mark it done');
    await page.locator(guide + '.has3d').waitFor();
    await split(page);
    const sounds = await observeSounds(page);
    for (const {name, key} of PADS) {
      await page.keyboard.press('Key' + key);
      await page.locator('.dg-chip.lit').filter({hasText:name}).waitFor({state:'attached'});
    }
    assert.deepEqual(await sounds.jsonValue(), voices);
    await page.evaluate(() => BeatLab.receiveHit({pad:'hat', velocity:0.8}));
    await page.locator('.dg-chip.lit').filter({hasText:'踩镲'}).waitFor({state:'attached'});
    await page.locator('.dg-chip.lit').first().waitFor({state:'detached'});
    await recallThenPlay(page, {checkTravel:true, rehear:true});
    await checkStage(page);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), seenKey), '1');
    await playAll(page, sounds);
    await sounds.evaluate(ids => { ids.length = 0; });
    // Strike the exposed cymbal surface just beyond the projected label. This exercises
    // picking a 3D mesh, independently of the accessible label buttons checked above.
    const surface = await page.locator('#free-kit [data-pad="ride"]').evaluate(button => {
      const rect = button.getBoundingClientRect(), x = rect.left + rect.width / 2, y = rect.bottom + 3;
      return {x, y, canvas: document.elementFromPoint(x, y) === document.querySelector('#free-kit canvas')};
    });
    assert.ok(surface.canvas, 'the cymbal surface can be clicked directly');
    await page.mouse.click(surface.x, surface.y);
    await page.locator('#last-pad').filter({hasText:'叮叮镲'}).waitFor();
    await page.evaluate(() => BeatLab.receiveHit({pad:'snare', velocity:.81}));
    await page.locator('#last-pad').filter({hasText:'军鼓'}).waitFor();
    assert.deepEqual(await sounds.jsonValue(), ['ride', 'snare'], 'raycast and sensor play exactly one note each');
    console.log('PASS first visit: all eight patterns return, flash once in order and wait for 开始演奏; the 3D kit plays all eight sounds');

    await page.goto(base + '/?page=free');
    await page.locator('#free-kit.has3d canvas').waitFor();
    assert.equal(await page.evaluate(() => BeatGuide.isOpen), false, 'return visits start playing immediately');
    await openFreeControls(page);
    await page.click('[data-action="metronome"]');
    await page.locator('#metro-button[aria-pressed="true"]').waitFor();
    await page.locator('[data-action="close-free-controls"]').click();
    assert.equal(await page.locator('#free-stage-panel').isHidden(), true);
    await page.click('[data-action="guide"]');
    await stepOne(page);
    assert.equal(await page.locator('#metro-button').getAttribute('aria-pressed'), 'false');
    await split(page);
    await page.locator('.dg-next').click();
    await page.locator('.dg-back').click();
    await page.waitForFunction(() => BeatGuide.step === 2);
    await page.keyboard.press('Escape');
    await waitForClosed(page);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'guide');
    await page.click('[data-action="guide"]');
    await stepOne(page);
    // A return flight interrupted by Back/Escape must not close a later visit.
    await sleep(6500);
    assert.equal(await page.evaluate(() => BeatGuide.step), 1);
    await page.locator('.dg-x').click();
    await waitForClosed(page);
    await page.locator('.free-stage-view [data-nav="library"]').click();
    await page.waitForFunction(() => BeatLab.getState().page === 'library');
    await page.locator('[data-nav="free"]').first().click();
    await chooseFreeMode(page);
    await checkStage(page);
    assert.equal(await page.evaluate(() => BeatGuide.isOpen), false);
    assert.deepEqual(desktop.problems, []);
    console.log('PASS returning player: reload opens the kit, manual guide stops the metronome, interrupted recall stays cancelled');
  } finally { await desktop.context.close(); }

  const phone = await newPage(browser, {width:390, height:844}, {hasTouch:true, reducedMotion:'reduce'});
  try {
    const {page} = phone;
    await page.goto(base + '/?page=free');
    await stepOne(page);
    await page.locator(guide + '.has3d').waitFor();
    await split(page);
    const sounds = await observeSounds(page);
    for (const {name} of PADS) {
      await page.getByRole('button', {name:'试听' + name, exact:true}).locator('.dg-pattern').tap();
    }
    assert.deepEqual(await sounds.jsonValue(), voices, 'tapping each mat pattern sounds its own instrument');
    await recallThenPlay(page);
    await checkStage(page);
    const kit = page.locator('#free-kit.has3d');
    await kit.waitFor();
    await kit.locator('.drum-pad[data-pad="snare"]').tap();
    await page.locator('#last-pad').filter({hasText:'军鼓'}).waitFor();
    await page.goto(base + '/?guide=1');
    await stepOne(page);
    await page.locator('.dg-next').click();
    await page.locator('.dg-next').click();
    await page.getByRole('button', {name: '开始演奏', exact: true}).click();
    await waitForClosed(page);
    assert.deepEqual(phone.problems, []);
    console.log('PASS phone: all eight patterns accept touch, reduced motion returns them correctly, deep link and rapid Next lead to free play');
  } finally { await phone.context.close(); }

  const offline = await newPage(browser);
  try {
    const {page} = offline;
    const expected = new Set();
    await page.route('https://cdn.jsdelivr.net/npm/three@*/**', route => {
      const url = route.request().url();
      expected.add('requestfailed ' + url + ' net::ERR_FAILED');
      expected.add('console: Failed to load resource: net::ERR_FAILED ' + url);
      return route.abort('failed');
    });
    await page.goto(base + '/?page=free');
    await stepOne(page);
    await page.reload();
    await stepOne(page); // refreshing a never-completed first visit resumes onboarding
    await page.locator('.dg-note').filter({hasText:/示意图|联网/}).waitFor();
    await split(page);
    await recallThenPlay(page, {checkTravel:true});
    await playAll(page, await observeSounds(page));
    assert.ok(expected.size);
    assert.deepEqual(offline.problems.filter(problem => !expected.has(problem)), []);
    console.log('PASS offline: the ring fallback completes the animated tour and the eight fallback pads still play');
  } finally { await offline.context.close(); }
}).catch(error => {console.error(error); process.exitCode = 1;});

