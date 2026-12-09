// Browser checks for the sensor drum in the prototype (drum-sensor.js, drum-input.js): connecting
// through Web Serial, the panel, the data processing and the way hits reach the pages.
//
//   node tests/e2e/drum-input.cjs [appDir] [port] [only=name,name]
//
// No drum is needed and no real serial port is opened: a stand-in for navigator.serial plays the
// drum's part (one 1024-byte frame every 10 ms, pressed where a check says), and one check feeds
// the page a capture of the real drum (tests/fixtures/drum-pc-idle.bin). What this cannot show is
// the browser's own port chooser and a real port; that needs a person and a drum.
// Requirements and environment variables: see lib.cjs. The script starts its own preview server
// on `port` (default 8842, must be free) and never touches a preview that is already running.
'use strict';
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { withApp, newPage, openFreeControls, sleep, passPlayPrompts } = require('./lib.cjs');
const sensor = require('../../drum-sensor.js');
const args = process.argv.slice(2);
const ONLY = args.find(a => a.startsWith('only=')) || '';
const plain = args.filter(a => !a.startsWith('only='));
const APP = path.resolve(plain[0] || path.join(__dirname, '..', '..'));
const PORT = plain[1] || '8842';
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'beatlab-drum-'));
const only = ONLY.replace(/^only=/, '').split(',').filter(Boolean);
const REAL = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'drum-pc-idle.bin'));

const results = [];
function record(name, ok, detail) { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  — ' + detail : '')); }
async function check(name, fn) {
  if (only.length && !only.some(o => name.startsWith(o))) return;
  try { const detail = await fn(); record(name, true, detail || ''); }
  catch (error) { record(name, false, String(error.message || error).split('\n')[0].slice(0, 300)); }
}
function expect(cond, message) { if (!cond) throw new Error(message); }

// Runs in the page before any of its scripts: a serial port that the checks feed, and a drum on it.
function standIn() {
  // This suite exercises the browser-serial adapter. The local bridge has its own
  // integration checks and must never enumerate the machine's real COM ports here.
  const saved = JSON.parse(localStorage.getItem('beatlab-sensor') || '{}');
  localStorage.setItem('beatlab-sensor', JSON.stringify(Object.assign(saved, { transport: 'browser' })));
  const MARKER = [0xaa, 0x55, 0x03, 0x99];
  // top-left cell (row, column on the front of the mat) of a 3 x 3 patch inside each zone
  const SPOTS = [[2, 3], [2, 13], [2, 23], [9, 7], [9, 21], [18, 3], [18, 13], [18, 23]];
  class Port {
    constructor() { this.readable = null; this.options = null; this.controller = null; this.opens = 0; }
    stream() { this.readable = new ReadableStream({ start: (controller) => { this.controller = controller; } }); }
    async open(options) {
      if (window.__serial.busy) throw new DOMException('Failed to open serial port.', 'NetworkError');
      this.options = options; this.opens += 1; this.stream();
    }
    async close() { this.readable = null; this.options = null; }
    feed(bytes) { if (this.readable && this.controller) this.controller.enqueue(bytes); }
    // the drum is pulled out: the stream fails and the port has no other
    unplug() { const controller = this.controller; this.readable = null; this.controller = null; if (controller) controller.error(new DOMException('The device has been lost.', 'NetworkError')); }
    // the browser could not keep up: the stream fails, the port goes on with a new one
    overrun() { const controller = this.controller; this.stream(); controller.error(new DOMException('Buffer overrun.', 'BufferOverrunError')); }
  }
  const listeners = { connect: [], disconnect: [] };
  const port = new Port();
  window.__serial = {
    port, requests: 0, choose: true, busy: false,
    // what the browser remembers of an earlier choice; the tab's session storage stands in for it
    granted: () => (sessionStorage.getItem('stand-in-granted') ? [port] : []),
    emit: (type) => listeners[type].forEach((listener) => listener({ type, target: port })),
  };
  Object.defineProperty(navigator, 'serial', { configurable: true, value: {
    requestPort: async () => {
      window.__serial.requests += 1;
      if (!window.__serial.choose) throw new DOMException('No port selected by the user.', 'NotFoundError');
      sessionStorage.setItem('stand-in-granted', '1');
      return port;
    },
    getPorts: async () => window.__serial.granted(),
    addEventListener: (type, listener) => { (listeners[type] || (listeners[type] = [])).push(listener); },
  } });
  // The drum sends frames without a pause; here one every 10 ms, each followed at once by the marker of the next.
  window.__drum = {
    timer: 0, first: true, hum: 0, pressed: [], lose: 0, sent: 0,
    frame() {
      const data = new Uint8Array(1024).fill(this.hum);
      this.pressed = this.pressed.filter((item) => item.frames > 0);
      for (const item of this.pressed) {
        if (item.wait > 0) { item.wait -= 1; continue; }
        if (item.shape) {
          // rows of readings, the first of them at (row, column) of the front of the mat
          item.shape.forEach((line, dy) => line.forEach((value, dx) => { if (value) data[(item.column + dx) * 32 + 21 - (item.row + dy)] = value; }));
        } else {
          const [row, column] = SPOTS[item.zone];
          for (let y = row; y < row + 3; y += 1) for (let x = column; x < column + 3; x += 1) data[x * 32 + 21 - y] = item.value;
        }
        item.frames -= 1;
      }
      return data;
    },
    tick() {
      let data = this.frame();
      if (this.lose) { data = data.subarray(this.lose); this.lose = 0; }      // bytes that never arrived
      const out = new Uint8Array((this.first ? 4 : 0) + data.length + 4);
      if (this.first) out.set(MARKER, 0);
      out.set(data, this.first ? 4 : 0);
      out.set(MARKER, out.length - 4);
      this.first = false;
      port.feed(out);
      this.sent += 1;
    },
    start() { clearInterval(this.timer); this.first = true; this.timer = setInterval(() => this.tick(), 10); },
    stop() { clearInterval(this.timer); this.timer = 0; },
    strike(zone, value = 200, frames = 3) { this.pressed.push({ zone, value, frames }); },
    hold(zone, value) { this.pressed.push({ zone, value, frames: Infinity }); },
    strikeAt(row, column, shape, frames = 4) { this.pressed.push({ row, column, shape, frames }); },
    // seen half-way up on its first frame, at full weight from the second
    rising(zone, first, full) { this.pressed.push({ zone, value: first, frames: 1 }, { zone, value: full, frames: 3, wait: 1 }); },
    release() { this.pressed = []; },
  };
}

const state = page => page.evaluate(() => BeatDrumInput.getState());
const pillText = page => page.locator('.connection-pill[data-action="device"]').first().evaluate(el => getComputedStyle(el, '::after').content);
const pixel = (page, x, y) => page.locator('#sp-map').evaluate((canvas, at) => Array.from(canvas.getContext('2d').getImageData(at[0], at[1], 1, 1).data), [x, y]);
// A point of the sensor (row, column of its front view), sampled where no number, name or outline is drawn.
const spot = async (page, row, column) => { const at = await page.evaluate(([r, c]) => BeatDrumInput.pointOf(r, c), [row, column]); return pixel(page, at.x, at.y); };
// Column of the picture (0 on the left) in which a column of the sensor is drawn right now.
const shownColumn = (page, column) => page.evaluate(c => { const at = BeatDrumInput.pointOf(0, c); return Math.round(at.x / at.cell - 1.25); }, column);
// Whether something is written into a point: pixels in its middle that differ clearly from its own colour.
const written = (page, row, column) => page.locator('#sp-map').evaluate((canvas, [r, c]) => {
  const at = BeatDrumInput.pointOf(r, c);
  const context = canvas.getContext('2d');
  const own = context.getImageData(at.x, at.y, 1, 1).data;
  const left = Math.round(at.x - at.cell * 0.25) + 3, top = Math.round(at.y - at.cell * 0.85) + 3, size = at.cell - 6;
  const data = context.getImageData(left, top, size, size).data;
  let different = 0;
  for (let index = 0; index < data.length; index += 4) if (Math.abs(data[index] - own[0]) + Math.abs(data[index + 1] - own[1]) + Math.abs(data[index + 2] - own[2]) > 150) different += 1;
  return different;
}, [row, column]);
const mouseTo = async (page, row, column) => {
  const at = await page.evaluate(([r, c]) => BeatDrumInput.pointOf(r, c), [row, column]);
  const box = await page.locator('#sp-map').boundingBox();
  await page.mouse.move(box.x + box.width * at.fx, box.y + box.height * at.fy);
};
const lit = rgba => rgba[0] - rgba[2] > 25;       // the pressure colour (red over blue), however faint; the background and the tints of these zones are not
const NAMES = { crash: '碎音镲', tomHi: '高音通鼓', ride: '叮叮镲', snare: '军鼓', tomMid: '中音通鼓', hat: '踩镲', kick: '底鼓', tomLo: '低音通鼓' };
async function openPanel(page) {
  if (await page.locator('.free-stage-view').isVisible()) await openFreeControls(page);
  await page.locator('.connection-pill[data-action="device"]:visible').first().click();
  await page.locator('#dialog [data-sensor="open"]').click();
  await page.waitForFunction(() => document.querySelector('#sensor-panel') && document.querySelector('#sensor-panel').open);
}
const closePanel = page => page.locator('#sensor-panel [data-sp="close"]').click();
const connected = page => page.waitForFunction(() => { const s = BeatDrumInput.getState(); return s.status === 'connected' && s.stats.framesPerSecond > 60; }, null, { timeout: 8000 });

(async () => {
  await withApp(APP, Number(PORT), async ({ browser, base }) => {
    const desk = await newPage(browser, { width: 1440, height: 1000 });
    await desk.context.addInitScript(standIn);
    const { page, problems } = desk;
    await page.goto(base + '/');
    await page.waitForFunction(() => window.BeatLab && window.BeatDrumInput);

    await check('entry: the input dialog has a row for the sensor drum, and it opens the panel', async () => {
      expect(await pillText(page) === 'none', 'the pill should keep its own label while no drum is connected');
      await page.locator('.connection-pill[data-action="device"]').first().click();
      const row = page.locator('#dialog .device-state', { hasText: '传感器鼓' });
      expect((await row.innerText()).includes('未连接'), await row.innerText());
      expect((await page.locator('#dialog .device-copy').innerText()).includes('把传感器鼓插到这台电脑'), 'the dialog still says no sensor can be connected');
      await row.locator('[data-sensor="open"]').click();
      expect(await page.locator('#sensor-panel').evaluate(d => d.open), 'the panel did not open');
      expect(!(await page.locator('#dialog').evaluate(d => d.open)), 'the input dialog stayed open under it');
      expect((await page.locator('#sp-status').innerText()).includes('点“连接鼓”'), await page.locator('#sp-status').innerText());
      expect(await page.locator('#sp-connect').isEnabled() && await page.locator('#sp-connect').innerText() === '连接鼓', 'connect button');
      expect((await page.locator('#sp-stats').innerText()).includes('—'), 'figures shown without a drum');
      const s = await state(page);
      expect(s.supported && s.status === 'idle' && s.settings.strict === true && s.settings.noiseFloor === 8 && s.settings.sensitivity === 0.6 && s.settings.retriggerMs === 55 && s.settings.baudRate === 1000000, JSON.stringify(s.settings));
    });

    await check('connect: the browser is asked for a port, it is opened at the chosen speed and the data rate shows', async () => {
      // closing the browser's list without a choice is not an error
      await page.evaluate(() => { window.__serial.choose = false; });
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => window.__serial.requests === 1 && BeatDrumInput.getState().status === 'idle');
      expect(!(await page.locator('#sp-status').innerText()).includes('打不开'), 'a closed list was reported as a failure');
      await page.evaluate(() => { window.__serial.choose = true; });
      await page.locator('#sp-baud').selectOption('921600');
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'connected');
      let options = await page.evaluate(() => window.__serial.port.options);
      expect(options.baudRate === 921600 && options.bufferSize >= 16384, JSON.stringify(options));
      expect((await page.locator('#sp-status').innerText()).includes('正在等鼓的数据'), await page.locator('#sp-status').innerText());
      expect(await page.locator('#sp-connect').innerText() === '断开' && await page.locator('#sp-baud').isDisabled(), 'controls while connected');
      // back to the drum's own speed
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
      await page.locator('#sp-baud').selectOption('1000000');
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'connected');
      options = await page.evaluate(() => window.__serial.port.options);
      expect(options.baudRate === 1000000, JSON.stringify(options));
      await page.evaluate(() => window.__drum.start());
      await connected(page);
      const s = await state(page);
      expect(s.stats.framesPerSecond > 80 && s.stats.framesPerSecond < 110 && s.stats.bad === 0, JSON.stringify(s.stats));
      expect(/已连接 · 每秒 \d+ 帧/.test(await page.locator('#sp-status').innerText()), await page.locator('#sp-status').innerText());
      expect((await pillText(page)).includes('传感器鼓已连接'), await pillText(page));
      const figures = await page.locator('#sp-stats').innerText();
      expect(/\d+ 帧\/秒（\d+ KB\/秒）/.test(figures) && figures.includes('丢掉的坏帧'), figures.replace(/\n/g, ' | '));
      return `${Math.round(s.stats.framesPerSecond)} frames a second from the stand-in drum`;
    });

    await check('picture: every point of the mat with its reading, seen as the player sees it, and the noise slider takes its value off each', async () => {
      // a mat that hums at 6 everywhere and is pressed to 230 in the mid tom zone: rows 9-11, columns 7-9 of the sensor
      await page.evaluate(() => { window.__drum.hum = 6; window.__drum.hold(3, 230); });
      await page.waitForFunction(() => BeatDrumInput.getState().levels[3] > 1500);
      await sleep(150);
      // the drum side is the sensor's picture mirrored: its column 8 is drawn in column 23, the wiring band is on the left
      expect(await shownColumn(page, 8) === 23 && await shownColumn(page, 31) === 0, `column 8 drawn in column ${await shownColumn(page, 8)}`);
      expect(lit(await spot(page, 10, 8)), `pressed point not lit: ${await spot(page, 10, 8)}`);
      expect(!lit(await spot(page, 10, 23)), `the same spot not mirrored is lit: ${await spot(page, 10, 23)}`);
      expect((await spot(page, 0, 31)).join() === '21,24,28,255', `hum below the floor is drawn: ${await spot(page, 0, 31)}`);
      // the reading is written into the point; a point that reads nothing after the processing stays empty
      expect(await written(page, 10, 8) > 12, `no number in the pressed point (${await written(page, 10, 8)} pixels)`);
      expect(await written(page, 0, 31) === 0, 'something is written into a point that reads nothing');
      await page.waitForFunction(() => /最大原始读数\s*230 · 行 (9|10|11) · 列 (7|8|9) · 通道 CH \d+/.test(document.querySelector('#sp-now').innerText));
      const now = (await page.locator('#sp-now').innerText()).replace(/\s+/g, ' ');
      expect(now.includes('有读数的点 704 个，处理后 9 个') && /压力中心（处理后） 行 10\.0 · 列 8\.0/.test(now), now);
      const meter = await page.locator('.sp-zone[data-zone="3"] .sp-meter i').evaluate(el => parseFloat(el.style.width));
      const tick = await page.locator('.sp-zone[data-zone="3"] .sp-meter b').evaluate(el => parseFloat(el.style.left));
      expect(Math.abs(meter - 9 * 222 / (236 * 12) * 100) < 0.5 && Math.abs(tick - 100 / 12) < 0.1, `meter ${meter}% tick ${tick}%`);
      // nothing taken off: the hum shows, with its number
      await page.locator('#sp-noise').fill('0');
      await sleep(150);
      expect(lit(await spot(page, 0, 31)) && await written(page, 0, 31) > 4, `with nothing taken off the hum is not drawn: ${await spot(page, 0, 31)}`);
      expect(await page.locator('#sp-noise-label').innerText() === '0', 'label');
      // more than the press: the processed picture is empty, the raw one is not
      await page.locator('#sp-noise').fill('240');
      await sleep(150);
      expect(!lit(await spot(page, 10, 8)) && !lit(await spot(page, 0, 31)), 'something is still drawn above a floor of 240');
      expect((await state(page)).levels[3] === 0, 'the zone still has energy above a floor of 240');
      await page.locator('[data-sp-view="raw"]').click();
      await sleep(150);
      expect(lit(await spot(page, 10, 8)) && lit(await spot(page, 0, 31)), 'the raw picture should not depend on the slider');
      // the point under the mouse: where it is, its channel, both readings, its zone
      await mouseTo(page, 10, 8);
      await page.waitForFunction(() => document.querySelector('#sp-readout').textContent.includes('行 10 · 列 8 · 通道 CH 268 · 原始 230 · 处理后 0 · 属于 04 中音通鼓'));
      await mouseTo(page, 0, 0);
      await page.waitForFunction(() => document.querySelector('#sp-readout').textContent.includes('行 0 · 列 0 · 通道 CH 22 · 原始 6 · 处理后 0 · 不属于任何鼓区'));
      const box = await page.locator('#sp-map').boundingBox();
      await page.mouse.move(box.x - 40, box.y - 40);
      // seen from the front of the sensor nothing is mirrored and the band is on the other side
      await page.locator('[data-sp-side="front"]').click();
      await sleep(150);
      expect(await shownColumn(page, 8) === 8 && lit(await spot(page, 10, 8)), 'front view');
      expect(await page.locator('.sp-mat').evaluate(mat => mat.classList.contains('front') && mat.querySelector('.sp-band').getBoundingClientRect().left > mat.querySelector('canvas').getBoundingClientRect().left), 'the wiring band did not change sides');
      await page.locator('[data-sp-side="drum"]').click();
      await page.locator('[data-sp-view="processed"]').click();
      await page.locator('#sp-noise').fill('20');
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-sensor')));
      expect(saved.noiseFloor === 20 && saved.view === 'processed' && saved.side === 'drum' && saved.hold === false && saved.baudRate === 1000000, JSON.stringify(saved));
      await page.locator('#sp-noise').fill('8');
      await page.evaluate(() => { window.__drum.hum = 0; window.__drum.release(); });
      await sleep(200);
    });

    await check('landing: a strike shows where it landed and how hard, and the picture can be held on it', async () => {
      let lastId = ((await state(page)).strikes.pop() || { id: 0 }).id;
      const struck = async () => {
        await page.waitForFunction(id => { const list = BeatDrumInput.getState().strikes; return list.length && list[list.length - 1].id > id; }, lastId, { timeout: 5000 });
        await sleep(180);
        const strike = (await state(page)).strikes.pop();
        lastId = strike.id;
        return strike;
      };
      // an even 3 x 3 press in the mid tom zone: rows 9-11, columns 7-9
      await page.evaluate(() => window.__drum.strike(3, 200, 4));
      const first = await struck();
      expect(first.zone === 3 && first.pad === 'tomMid' && Math.abs(first.row - 10) < 0.01 && Math.abs(first.column - 8) < 0.01 && first.points === 9 && first.rawPeak === 200 && first.processedPeak === 192 && first.rise === 9 * 192, JSON.stringify(first));
      let card = (await page.locator('#sp-hit').innerText()).replace(/\s+/g, ' ');
      for (const text of [`第 ${first.id} 次 · 04 中音通鼓`, '落点 行 10.0 · 列 8.0', '原始 200 · 处理后 192', '9 个', '触发时鼓区升高 1728，门槛 236', '力度 74%']) expect(card.includes(text), `${text} missing in: ${card}`);
      expect((await page.locator('#sp-last').innerText()).includes(`最近一击：第 ${first.id} 次 · 04 中音通鼓 · 落点 行 10.0 · 列 8.0`), await page.locator('#sp-last').innerText());
      // the strike is over: the live picture is empty again, held on the strike it is still there
      expect((await state(page)).showing === 'live' && !lit(await spot(page, 10, 8)), 'the live picture still shows the strike');
      expect((await page.locator('#sp-shown').innerText()).includes('实时数据'), await page.locator('#sp-shown').innerText());
      await page.locator('[data-sp-hold="hit"]').click();
      await sleep(150);
      expect((await state(page)).showing === first.id && lit(await spot(page, 10, 8)) && await written(page, 10, 8) > 12, 'the picture is not held on the strike');
      expect((await page.locator('#sp-shown').innerText()).includes(`停在第 ${first.id} 次 · 04 中音通鼓压力最大的那一帧`), await page.locator('#sp-shown').innerText());
      // a lopsided strike in the kick zone: most of it on row 19, column 13, some of it one column on
      await page.evaluate(() => window.__drum.strikeAt(18, 12, [[0, 60, 0], [60, 240, 120], [0, 60, 0]]));
      const second = await struck();
      expect(second.zone === 6 && Math.abs(second.row - 19) < 0.01 && Math.abs(second.column - 13.12) < 0.01 && second.peakRow === 19 && second.peakColumn === 13 && second.points === 5 && second.rawPeak === 240, JSON.stringify(second));
      card = (await page.locator('#sp-hit').innerText()).replace(/\s+/g, ' ');
      for (const text of [`第 ${second.id} 次 · 07 底鼓`, '落点 行 19.0 · 列 13.1', '最重的点 行 19 · 列 13 · 通道 CH 419', '原始 240 · 处理后 232', '5 个', '距上一次']) expect(card.includes(text), `${text} missing in: ${card}`);
      // held on the newest: the picture moved on to it
      expect((await state(page)).showing === second.id && lit(await spot(page, 19, 13)) && !lit(await spot(page, 10, 8)), 'the picture did not move on to the new strike');
      // a strike that is still rising when it is first seen is shown at its fullest
      await page.evaluate(() => window.__drum.rising(1, 110, 230));
      const third = await struck();
      expect(third.zone === 1 && third.rise === 9 * (110 - 8) && third.rawPeak === 230 && Math.abs(third.row - 3) < 0.01 && Math.abs(third.column - 14) < 0.01, JSON.stringify(third));
      // the list: the newest first; picking one holds the picture on it
      const list = await page.locator('#sp-hits [data-strike]').evaluateAll(items => items.map(item => Number(item.dataset.strike)));
      expect(list[0] === third.id && list[1] === second.id && list[2] === first.id, `list order ${list}`);
      await page.locator(`#sp-hits [data-strike="${first.id}"]`).click();
      await sleep(150);
      expect((await state(page)).showing === first.id && lit(await spot(page, 10, 8)) && !lit(await spot(page, 3, 14)), 'picking a strike from the list did not show it');
      expect((await page.locator('#sp-hit').innerText()).includes('选中的击打') && await page.locator(`#sp-hits [data-strike="${first.id}"]`).evaluate(item => item.classList.contains('active')), 'the picked strike is not marked');
      // a new strike does not take the picked one away
      await page.evaluate(() => window.__drum.strike(5, 180, 4));
      await struck();
      expect((await state(page)).showing === first.id, 'a new strike replaced the one that was picked');
      await page.screenshot({ path: path.join(OUT, 'panel-desktop.png') });
      await page.locator('[data-sp-hold="live"]').click();
      await sleep(150);
      expect((await state(page)).showing === 'live' && !lit(await spot(page, 10, 8)), 'back to the live picture');
      expect((await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-sensor')))).hold === false, 'setting not saved');
    });

    await check('zones: a strike on each of the eight zones plays its own drum, with the page\'s sound', async () => {
      await closePanel(page);
      await page.locator('[data-nav="free"]').first().click();
      await page.locator('[data-free-mode="drum"]').click();   // 自由演奏 asks: drums or piano
      await page.locator('.dg-x').click();
      await page.evaluate(() => {
        window.__voiced = [];
        const hit = BeatAudio.prototype.hit;
        BeatAudio.prototype.hit = function (pad, velocity) { window.__voiced.push(pad); return hit.apply(this, arguments); };
      });
      const before = (await state(page)).stats.hits;
      // Frames arrive in sensor-front order, mirrored left to right from the player's mat.
      const expectedVoices = ['ride', 'crash', 'hat', 'tomMid', 'tomHi', 'tomLo', 'kick', 'snare'];
      for (const [zone, pad] of expectedVoices.entries()) {
        await page.evaluate(z => window.__drum.strike(z), zone);
        await page.waitForFunction(name => document.querySelector('#last-pad') && document.querySelector('#last-pad').textContent.includes(name), NAMES[pad], { timeout: 5000 });
        await sleep(90);
      }
      const voiced = await page.evaluate(() => window.__voiced);
      expect(voiced.join() === expectedVoices.join(), `drums played: ${voiced.join()}`);
      expect((await state(page)).stats.hits === before + 8, `hits counted: ${(await state(page)).stats.hits - before}`);
      // a harder strike is a louder one
      await page.evaluate(() => window.__drum.strike(6, 40));
      await page.waitForFunction(() => document.querySelector('#last-pad').textContent.includes('底鼓'));
      const soft = await page.locator('#last-pad').innerText();
      await sleep(120);
      await page.evaluate(() => window.__drum.strike(6, 255));
      await page.waitForFunction(() => document.querySelector('#last-pad').textContent.includes('重击'));
      expect(soft.includes('轻击'), `a light strike was shown as: ${soft}`);
      // the page stalls in the middle of a strike, as it does while the browser starts its sound: still one hit
      await sleep(150);
      const counted = (await state(page)).stats.hits;
      await page.evaluate(() => {
        const receive = BeatLab.receiveHit;
        BeatLab.receiveHit = (hit) => {
          BeatLab.receiveHit = receive;
          const until = performance.now() + 90;
          while (performance.now() < until) { /* the page is busy; the next frames wait */ }
          return receive(hit);
        };
        window.__drum.strike(2, 200, 12);
      });
      await sleep(300);
      expect((await state(page)).stats.hits === counted + 1, `a strike with a stall in it counted as ${(await state(page)).stats.hits - counted}`);
    });

    await check('damaged: a frame that lost bytes is thrown away and plays nothing; taken as it comes it would', async () => {
      // something rests on the ride zone, as on the real mat; then a frame arrives 64 bytes short
      await page.evaluate(() => window.__drum.hold(0, 200));
      await sleep(200);
      let before = await state(page);
      await page.evaluate(() => { window.__drum.lose = 64; });
      await sleep(250);
      let after = await state(page);
      expect(after.stats.bad === before.stats.bad + 1 && after.stats.hits === before.stats.hits, `complete frames only: ${JSON.stringify(before.stats)} -> ${JSON.stringify(after.stats)}`);
      // the same with the check switched off in the panel
      await openPanel(page);
      await page.locator('#sp-strict').uncheck();
      await closePanel(page);
      await sleep(200);
      before = await state(page);
      await page.evaluate(() => { window.__drum.lose = 64; });
      await sleep(250);
      after = await state(page);
      expect(after.stats.hits > before.stats.hits, `taken as it comes the short frame should have looked like a strike: ${JSON.stringify(before.stats)} -> ${JSON.stringify(after.stats)}`);
      expect((await page.locator('#last-pad').innerText()).includes('叮叮镲'), await page.locator('#last-pad').innerText());
      await openPanel(page);
      expect((await page.locator('#sp-stats').innerText()).includes('帧边界出错'), 'the figures do not say which rule is in use');
      await page.locator('#sp-strict').check();
      expect((await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-sensor')))).strict === true, 'setting not saved');
      await closePanel(page);
      await page.evaluate(() => window.__drum.release());
      return `${after.stats.hits - before.stats.hits} phantom hit(s) without the check, none with it`;
    });

    await check('song: after a reload the drum is back by itself, and its hits are judged in a play-along', async () => {
      await page.goto(base + '/?source=full');
      await page.waitForFunction(() => window.BeatLab && window.BeatDrumInput && BeatDrumInput.getState().status === 'connected');
      expect(await page.evaluate(() => window.__serial.requests) === 0, 'the browser was asked for a port again after a reload');
      await page.evaluate(() => window.__drum.start());
      await connected(page);
      await page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(page);   // a guest: the sign-in reminder; the drum is connected, so there is none for it
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && !s.paused && s.time > 0.3; }, null, { timeout: 20000 });
      const notes = await page.evaluate(() => BeatEngine.createSongChart(BeatFullTrackCharts.funkorama, { difficulty: 'easy', duration: 201 }).notes);
      const due = notes.filter(n => n.time < notes[0].time + 6);
      for (const n of due) {
        await page.waitForFunction(t => BeatLab.getState().session.time >= t - 0.01, n.time, { polling: 'raf', timeout: 30000 });
        await page.evaluate(z => window.__drum.strike(z), sensor.ZONE_PADS.indexOf(n.pad));
      }
      await sleep(150);
      const session = await page.evaluate(() => BeatLab.getState().session);
      expect(due.length >= 4 && new Set(due.map(n => n.pad)).size >= 2, `too few cues to tell: ${due.length}`);
      expect(session.stats.hits === due.length && session.stats.miss === 0 && session.stats.wrong === 0 && session.stats.extra === 0, `${JSON.stringify(session.stats)} for ${due.length} cues`);
      return `${session.stats.hits}/${due.length} cues hit (perfect ${session.stats.perfect}) on ${new Set(due.map(n => n.pad)).size} different drums`;
    });

    await check('lost: pulling the drum out pauses the song and says so; plugged in again it reconnects', async () => {
      await page.evaluate(() => window.__serial.port.unplug());
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'error');
      expect(await page.evaluate(() => BeatLab.getState().session.paused) === true, 'the song went on without the drum');
      expect((await pillText(page)).includes('传感器鼓已断开'), await pillText(page));
      expect((await page.locator('#toast').innerText()).includes('鼓的连接断了'), await page.locator('#toast').innerText());
      await page.evaluate(() => window.__serial.emit('connect'));
      await connected(page);
      expect(await page.evaluate(() => window.__serial.port.opens) === 2, 'the port was not opened again');
      // the browser falling behind is counted, and the drum plays on
      await page.evaluate(() => window.__serial.port.overrun());
      await sleep(300);
      const s = await state(page);
      expect(s.status === 'connected' && s.stats.overruns === 1, JSON.stringify(s.stats));
      await connected(page);
    });

    await check('keys: what is typed in the panel stays in the panel', async () => {
      await openPanel(page);
      expect(await page.evaluate(() => BeatLab.getState().session.paused) === true, 'opening the panel should leave the song paused');
      await page.locator('#sp-noise').focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('k');
      await sleep(200);
      expect(await page.evaluate(() => BeatLab.getState().session.paused) === true, 'Space in the panel resumed the song behind it');
      expect((await page.locator('#sp-stats').innerText()).includes('浏览器来不及读'), 'the overrun is not shown');
    });

    await check('save: the raw bytes of the last seconds can be saved as a file', async () => {
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('#sensor-panel [data-sp="save"]').click()]);
      const file = path.join(OUT, download.suggestedFilename());
      await download.saveAs(file);
      const bytes = fs.readFileSync(file);
      expect(/^beatlab-drum-\d{8}-\d{6}\.bin$/.test(download.suggestedFilename()), download.suggestedFilename());
      const reader = sensor.createFrameReader();
      let frames = 0;
      reader.push(bytes, 0, () => { frames += 1; });
      expect(bytes.length > 50000 && frames > 40 && reader.stats.bad === 0, `${bytes.length} bytes, ${frames} frames, ${reader.stats.bad} damaged`);
      expect((await page.locator('#sp-note').innerText()).includes(download.suggestedFilename()), await page.locator('#sp-note').innerText());
      return `${bytes.length} bytes, ${frames} complete frames`;
    });

    // The port sends thousands of small reads a second. Keeping the last seconds as a list of those
    // reads stalled the page once the list was full; the buffer now has a fixed size and wraps.
    // The port sends a few thousand small reads a second. Keeping the last seconds as a list of
    // those reads stalled the page once the list was full (a list of 90 000 chunks, one dropped from
    // its front per read); the buffer now has a fixed size and wraps. At 115200 baud 15 s are
    // 172 800 bytes, and the stand-in drum fills and wraps that in under a second.
    await check('buffer: the last seconds are kept in a fixed buffer that wraps, and stay whole frames', async () => {
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
      await page.locator('#sp-baud').selectOption('115200');
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'connected');
      const size = Math.ceil(15 * 115200 / 10);
      await page.waitForFunction(n => BeatDrumInput.getState().recordedBytes === n, size, { timeout: 10000 });
      const before = (await state(page)).recordedBytes;
      await sleep(1500);                       // several more wraps while the drum keeps sending
      const after = (await state(page)).recordedBytes;
      expect(before === size && after === size, `${before} then ${after} bytes, expected a fixed ${size}`);
      const [download] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('#sensor-panel [data-sp="save"]').click()]);
      const file = path.join(OUT, 'wrapped-' + download.suggestedFilename());
      await download.saveAs(file);
      const bytes = fs.readFileSync(file);
      expect(bytes.length === size, `${bytes.length} bytes saved, expected ${size}`);
      // Read in order from the oldest byte: a buffer that wrapped in the wrong order would lose the
      // frame boundaries and show up here as damaged frames.
      const reader = sensor.createFrameReader();
      let frames = 0;
      reader.push(bytes, 0, () => { frames += 1; });
      expect(reader.stats.bad === 0 && frames >= Math.floor(size / 1028) - 1, `${frames} frames, ${reader.stats.bad} damaged`);
      expect((await page.locator('#sp-note').innerText()).includes('15.0 秒'), await page.locator('#sp-note').innerText());
      // back to the drum's own speed for the checks that follow
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
      await page.locator('#sp-baud').selectOption('1000000');
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'connected');
      return `${size} bytes kept through several wraps, ${frames} complete frames`;
    });

    await check('manual: a drum the user disconnected stays disconnected, and the settings survive a reload', async () => {
      await page.locator('#sp-sensitivity').fill('85');
      await page.locator('#sp-retrigger').fill('90');
      expect(await page.locator('#sp-sensitivity-label').innerText() === '85%' && await page.locator('#sp-retrigger-label').innerText() === '90 毫秒', 'labels');
      expect((await state(page)).threshold === 126, `threshold ${(await state(page)).threshold}`);
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
      expect(await pillText(page) === 'none', 'the pill still shows the drum');
      await page.evaluate(() => window.__serial.emit('connect'));
      await sleep(300);
      expect((await state(page)).status === 'idle', 'reconnected behind the user\'s back');
      await page.locator('#sp-auto').uncheck();
      await page.goto(base + '/');
      await page.waitForFunction(() => window.BeatLab && window.BeatDrumInput);
      await sleep(400);
      const s = await state(page);
      expect(s.status === 'idle', 'connected by itself although that is switched off');
      expect(s.settings.sensitivity === 0.85 && s.settings.retriggerMs === 90 && s.settings.autoConnect === false && s.settings.noiseFloor === 8 && s.settings.strict === true, JSON.stringify(s.settings));
      // a port that something else is using
      await openPanel(page);
      await page.evaluate(() => { window.__serial.busy = true; });
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'error');
      expect((await page.locator('#sp-status').innerText()).includes('打不开这个串口'), await page.locator('#sp-status').innerText());
      expect(await page.locator('#sp-connect').isEnabled() && await page.locator('#sp-connect').innerText() === '连接鼓', 'no way to try again');
      await page.evaluate(() => { window.__serial.busy = false; });
      await page.locator('#sp-sensitivity').fill('60');
      await page.locator('#sp-retrigger').fill('55');
      await page.locator('#sp-auto').check();
    });

    await check('real: the capture of the real drum runs through the page: every frame complete, nothing plays, its readings are in the picture', async () => {
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'connected');
      await page.locator('[data-sp-view="raw"]').click();
      // fed the way a port delivers it: a few dozen bytes at a time
      await page.evaluate(async (text) => {
        const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
        for (let offset = 0; offset < bytes.length; offset += 4096) {
          for (let inner = offset; inner < Math.min(bytes.length, offset + 4096); inner += 31) window.__serial.port.feed(bytes.slice(inner, Math.min(bytes.length, offset + 4096, inner + 31)));
          await new Promise(resolve => setTimeout(resolve, 5));
        }
      }, REAL.toString('base64'));
      await page.waitForFunction(() => BeatDrumInput.getState().stats.frames === 120, null, { timeout: 8000 });
      const s = await state(page);
      expect(s.stats.bytes === 123364 && s.stats.bad === 0 && s.stats.dropped === 0 && s.stats.hits === 0 && s.strikes.length === 0, JSON.stringify(s.stats));
      await sleep(300);
      // what rests on the mat in that capture: sensor row 4, column 4 reads about 150
      expect(lit(await spot(page, 4, 4)) && await written(page, 4, 4) > 12, `the resting load is not drawn: ${await spot(page, 4, 4)}`);
      const now = (await page.locator('#sp-now').innerText()).replace(/\s+/g, ' ');
      const peak = Number((now.match(/最大原始读数 (\d+) · 行 \d+ · 列 4 /) || [])[1]);
      expect(peak > 120 && peak < 200, `largest raw reading shown: ${now}`);
      await mouseTo(page, 4, 4);
      await page.waitForFunction(() => /行 4 · 列 4 · 通道 CH 146 · 原始 1\d\d · 处理后 1\d\d · 属于 01 叮叮镲/.test(document.querySelector('#sp-readout').textContent));
      await page.screenshot({ path: path.join(OUT, 'panel-real-raw.png') });
      const box = await page.locator('#sp-map').boundingBox();
      await page.mouse.move(box.x - 40, box.y - 40);
      await page.locator('[data-sp-view="processed"]').click();
      await page.locator('#sp-connect').click();
      await page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
      return `120 frames, 0 damaged, 0 hits; largest raw reading ${peak}`;
    });

    await check('errors: nothing on the page raised an error', async () => {
      expect(problems.length === 0, problems.join(' ; '));
    });
    await desk.context.close();

    await check('phone: the panel fits a narrow screen', async () => {
      const small = await newPage(browser, { width: 360, height: 740 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      await small.context.addInitScript(standIn);
      await small.page.goto(base + '/');
      await small.page.waitForFunction(() => window.BeatLab && window.BeatDrumInput);
      await small.page.evaluate(() => BeatDrumInput.open());
      const fit = await small.page.locator('#sensor-panel').evaluate(panel => ({ overflow: panel.scrollWidth - panel.clientWidth, cards: [...panel.querySelectorAll('.sp-zone')].map(card => Math.round(card.getBoundingClientRect().width)), shape: (() => { const box = panel.querySelector('#sp-map').getBoundingClientRect(); return box.width / box.height; })(), numbers: BeatDrumInput.pointOf(0, 0).cell >= 20 }));
      await small.page.screenshot({ path: path.join(OUT, 'panel-phone.png') });
      await small.context.close();
      expect(fit.overflow <= 0 && fit.cards.every(width => width >= 80) && Math.abs(fit.shape - 33 / 23) < 0.02 && fit.numbers === false, JSON.stringify(fit));
      expect(small.problems.length === 0, small.problems.join(' ; '));
    });

    // The reminders that come before a song's settings (app.js, playPrompt). No account is involved here:
    // the player goes on as a guest; signing in from the reminder is checked in account.cjs.
    const reminder = page => page.evaluate(() => {
      const d = document.querySelector('#dialog'), pass = d.querySelector('[data-action="prompt-guest"], [data-action="prompt-keys"]');
      return { open: d.open, reminder: pass ? pass.dataset.action : '', settings: !!d.querySelector('[data-action="start-play"]'), panel: !!(document.querySelector('#sensor-panel') || {}).open, text: d.innerText.replace(/\s+/g, ' ') };
    });
    await check('reminder: without a drum a song asks for one; connecting from there goes on to the song; with a drum it does not ask', async () => {
      const b = await newPage(browser, { width: 1280, height: 900 });
      await b.context.addInitScript(standIn);
      await b.page.goto(base + '/?source=full');
      await b.page.waitForFunction(() => window.BeatLab && window.BeatDrumInput);
      await b.page.locator('[data-full-guided="funkorama"]').click();
      await b.page.locator('#dialog [data-action="prompt-guest"]').click();
      let now = await reminder(b.page);
      expect(now.open && now.reminder === 'prompt-keys' && !now.settings, 'no reminder to connect the drum: ' + JSON.stringify(now));
      expect(now.text.includes('还没有连接传感器鼓') && now.text.includes('Funkorama') && now.text.includes('未连接') && now.text.includes('去连接设备'), now.text);
      await b.page.screenshot({ path: path.join(OUT, 'reminder-drum.png') });
      // going to connect, then closing the panel without a drum: the same reminder again, not the one to sign in
      await b.page.locator('#dialog [data-action="prompt-device"]').click();
      now = await reminder(b.page);
      expect(now.panel && !now.open, 'the panel should replace the reminder: ' + JSON.stringify(now));
      await closePanel(b.page);
      await b.page.waitForFunction(() => document.querySelector('#dialog').open);
      now = await reminder(b.page);
      expect(now.reminder === 'prompt-keys' && !now.panel, 'after closing the panel without a drum: ' + JSON.stringify(now));
      // connecting from the reminder: closing the panel goes on to the settings of the same song
      await b.page.locator('#dialog [data-action="prompt-device"]').click();
      await b.page.locator('#sp-connect').click();
      await b.page.waitForFunction(() => BeatDrumInput.getState().status === 'connected');
      await b.page.evaluate(() => window.__drum.start());
      await closePanel(b.page);
      await b.page.waitForFunction(() => document.querySelector('#dialog').open);
      now = await reminder(b.page);
      expect(now.settings && !now.reminder && now.text.includes('Funkorama'), 'after connecting, the settings of the song should open: ' + JSON.stringify(now));
      // the next song: the drum is there, so only the sign-in reminder comes up
      await b.page.keyboard.press('Escape');
      await b.page.locator('[data-full-guided="carefree"]').click();
      const first = await reminder(b.page);
      await b.page.locator('#dialog [data-action="prompt-guest"]').click();
      now = await reminder(b.page);
      expect(first.reminder === 'prompt-guest' && now.settings && !now.reminder && now.text.includes('Carefree'), 'with a drum connected: ' + JSON.stringify([first, now]));
      // the keys still play when the reminder is passed by: disconnect, pass both reminders, start
      await b.page.keyboard.press('Escape');
      await b.page.evaluate(() => { window.__drum.stop(); return BeatDrumInput.disconnect(); });
      await b.page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
      await b.page.locator('[data-full-guided="funkorama"]').click();
      await passPlayPrompts(b.page);
      await b.page.locator('#dialog [data-action="start-play"]').click();
      await b.page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.3; }, null, { timeout: 20000 });
      await b.context.close();
      expect(b.problems.length === 0, b.problems.join(' ; '));
      return 'reminder shows the state of the drum; panel closed without a drum: reminder again; connected: settings; no reminder while connected; a song starts after passing it';
    });

    await check('reminder-absent: a browser that cannot reach a drum is not asked for one, and inside the Android app nothing is asked', async () => {
      const plain = await newPage(browser, { width: 1280, height: 900 });
      await plain.context.addInitScript(() => {
        Object.defineProperty(navigator, 'serial', { configurable: true, value: undefined });
        localStorage.setItem('beatlab-sensor', JSON.stringify({ transport: 'browser' }));
      });
      await plain.page.goto(base + '/?source=full');
      await plain.page.waitForFunction(() => window.BeatLab && window.BeatDrumInput);
      const supported = await plain.page.evaluate(() => BeatDrumInput.supported);
      await plain.page.locator('[data-full-guided="funkorama"]').click();
      const first = await reminder(plain.page);
      await plain.page.locator('#dialog [data-action="prompt-guest"]').click();
      const second = await reminder(plain.page);
      await plain.context.close();
      expect(supported === false && first.reminder === 'prompt-guest' && second.settings && !second.reminder, 'without a way to a drum: ' + JSON.stringify([supported, first, second]));
      expect(plain.problems.length === 0, plain.problems.join(' ; '));
      const app = await newPage(browser, { width: 412, height: 915 });
      await app.context.addInitScript(() => { window.ReactNativeWebView = { postMessage() {} }; });
      await app.page.goto(base + '/?source=full');
      await app.page.waitForFunction(() => window.BeatLab && window.BeatAccount);
      await app.page.locator('[data-full-guided="funkorama"]').click();
      const inApp = await reminder(app.page);
      await app.context.close();
      expect(inApp.settings && !inApp.reminder, 'inside the app the settings should open at once: ' + JSON.stringify(inApp));
      expect(app.problems.length === 0, app.problems.join(' ; '));
    });

    await check('unsupported: a browser without Web Serial is told what to use', async () => {
      const plain = await newPage(browser, { width: 1280, height: 900 });
      await plain.context.addInitScript(() => {
        Object.defineProperty(navigator, 'serial', { configurable: true, value: undefined });
        localStorage.setItem('beatlab-sensor', JSON.stringify({ transport: 'browser' }));
      });
      await plain.page.goto(base + '/');
      await plain.page.waitForFunction(() => window.BeatLab && window.BeatDrumInput);
      await plain.page.locator('.connection-pill[data-action="device"]').first().click();
      const row = await plain.page.locator('#dialog .device-state', { hasText: '传感器鼓' }).innerText();
      await plain.page.locator('#dialog [data-sensor="open"]').click();
      const line = await plain.page.locator('#sp-status').innerText();
      const disabled = await plain.page.locator('#sp-connect').isDisabled();
      // keys and touch still play
      await plain.page.locator('#sensor-panel [data-sp="close"]').click();
      await plain.page.locator('[data-nav="free"]').first().click();
      await plain.page.locator('[data-free-mode="drum"]').click();
      await plain.page.locator('.dg-x').click();
      await plain.page.keyboard.press('k');
      await plain.page.waitForFunction(() => document.querySelector('#last-pad').textContent.includes('底鼓'));
      await plain.context.close();
      expect(row.includes('此浏览器不支持'), row);
      expect(line.includes('Edge 或 Chrome') && disabled, line);
      expect(plain.problems.length === 0, plain.problems.join(' ; '));
    });

    await check('app: inside the Android app this code stays out of the way', async () => {
      const app = await newPage(browser, { width: 412, height: 915 });
      await app.context.addInitScript(standIn);
      await app.context.addInitScript(() => { window.ReactNativeWebView = { postMessage() {} }; });
      await app.page.goto(base + '/');
      await app.page.waitForFunction(() => window.BeatLab && window.BeatSensor);
      await sleep(300);
      const inert = await app.page.evaluate(() => ({ module: typeof window.BeatDrumInput, asked: window.__serial.requests, opened: window.__serial.port.opens, attribute: document.documentElement.dataset.sensor }));
      await app.page.locator('.connection-pill[data-action="device"]').first().click();
      const rows = await app.page.locator('#dialog [data-sensor="open"]').count();
      const copy = await app.page.locator('#dialog .device-copy').innerText();
      await app.context.close();
      expect(inert.module === 'undefined' && inert.asked === 0 && inert.opened === 0 && inert.attribute === undefined, JSON.stringify(inert));
      expect(rows === 0 && !copy.includes('传感器鼓插到这台电脑'), 'the row for the PC\'s serial port is offered inside the app');
      expect(app.problems.length === 0, app.problems.join(' ; '));
    });

    const failed = results.filter(r => !r.ok);
    fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
    console.log('');
    console.log((results.length - failed.length) + ' passed, ' + failed.length + ' failed of ' + results.length + '  (details and screenshots: ' + OUT + ')');
    if (failed.length) process.exitCode = 1;
  });
})().catch(e => { console.error('HARNESS FAIL', e.stack || e.message); process.exit(2); });
