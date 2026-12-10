// Browser check of the packed pages with the app's host script, without a phone.
// A stand-in for the React Native side records what the page sends and plays the native module's
// part by calling BeatLabHost.receive(). Run `npm run build:web` first.
//
//   node tests/web-host.browser.cjs [port] [screenshotDir]
//
//   PLAYWRIGHT_DIR   folder that contains node_modules/playwright
//   BROWSER_PATH     browser executable (default: Microsoft Edge)
'use strict';
const { createRequire } = require('node:module');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const WEB = path.join(__dirname, '..', 'modules', 'beatlab-drum', 'android', 'src', 'main', 'assets', 'beatlab-web');
const PORT = Number(process.argv[2] || 8844);
const OUT = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'beatlab-host-'));
const BROWSER = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', mp3: 'audio/mpeg', wav: 'audio/wav', json: 'application/json', txt: 'text/plain; charset=utf-8' };

function loadPlaywright() {
  try { return require('playwright'); } catch (_) { /* not installed in this project */ }
  const dir = process.env.PLAYWRIGHT_DIR || 'C:/Users/23823/.cache/codex-runtimes/codex-primary-runtime/dependencies/node';
  return createRequire(path.join(path.resolve(dir), 'package.json'))('playwright');
}

function portFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

// What the page needs from a server: the files, and byte ranges for the music.
function serve(request, response) {
  const name = decodeURIComponent(new URL(request.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.join(WEB, name);
  if (!file.startsWith(WEB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404).end(); return; }
  const size = fs.statSync(file).size;
  const headers = { 'Content-Type': TYPES[path.extname(file).slice(1)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || '');
  if (range && Number(range[1]) < size) {
    const start = Number(range[1]);
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    response.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(response);
  } else {
    response.writeHead(200, { ...headers, 'Content-Length': size });
    fs.createReadStream(file).pipe(response);
  }
}

const results = [];
async function check(name, run) {
  try {
    const detail = await run();
    results.push({ name, ok: true });
    console.log(`PASS ${name}${detail ? `  — ${detail}` : ''}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL ${name}  — ${String(error.message || error).split('\n')[0].slice(0, 300)}`);
  }
}
const expect = (condition, message) => { if (!condition) throw new Error(message); };

const DEVICE = { id: '/dev/bus/usb/001/002', name: 'USB Serial', vendorId: 6790, productId: 29987, hasPermission: true };
const stateOf = (extra) => ({ type: 'host.state', version: 1, available: true, status: 'idle', message: '', devices: [], deviceId: null, connectionId: null, baudRate: 1000000, nativeSound: false, ...extra });
const CONNECTED = stateOf({ status: 'connected', devices: [DEVICE], deviceId: DEVICE.id, connectionId: 'c1', nativeSound: true });
const statsOf = (nativeNow, extra) => ({
  type: 'host.stats', version: 1, nativeNow, connectionId: 'c1', framesPerSecond: 96.4, bytesPerSecond: 99100, frames: 4820, rejected: 2, droppedBytes: 512, frameMode: 'suffix', hits: 37,
  audio: { running: true, sampleRate: 48000, blockFrames: 192, bufferFrames: 384, lowLatency: true, underruns: 0, outputLatencyMs: 14.2, handOverMs: 2.1, handOverMaxMs: 3.4, samplePads: 8 }, ...extra,
});

const PADS = ['crash', 'tomHi', 'ride', 'snare', 'tomMid', 'hat', 'kick', 'tomLo'];
// Pad of each zone by default (ZONE_PADS in mobile-host.js and the native module).
const ZONE_PADS = ['ride', 'crash', 'hat', 'tomMid', 'tomHi', 'tomLo', 'kick', 'snare'];
// Outlines of the eight zones in sensing coordinates (x = column 0-32, y = row 0-22), seen from the front of the sensor.
const OUTLINES = [
  [[1.8, 1.6], [10.2, 1.6], [10.2, 4.6], [4.3, 4.6], [4.3, 5.3], [1.8, 5.3]],
  [[12, 1.6], [20.3, 1.6], [20.3, 4.6], [18.6, 4.6], [18.6, 5.3], [13.6, 5.3], [13.6, 4.6], [12, 4.6]],
  [[22.2, 1.6], [30.5, 1.6], [30.5, 5.3], [28.2, 5.3], [28.2, 4.6], [22.2, 4.6]],
  [[6, 6.2], [12, 6.2], [12, 7.2], [13.1, 7.2], [13.1, 8.2], [14.2, 8.2], [14.2, 13.9], [13.1, 13.9], [13.1, 14.9], [12, 14.9], [12, 15.9], [6, 15.9], [6, 14.9], [4.9, 14.9], [4.9, 13.9], [3.8, 13.9], [3.8, 8.2], [4.9, 8.2], [4.9, 7.2], [6, 7.2]],
  [[20.3, 6.2], [26.3, 6.2], [26.3, 7.2], [27.4, 7.2], [27.4, 8.2], [28.5, 8.2], [28.5, 13.9], [27.4, 13.9], [27.4, 14.9], [26.3, 14.9], [26.3, 15.9], [20.3, 15.9], [20.3, 14.9], [19.2, 14.9], [19.2, 13.9], [18.1, 13.9], [18.1, 8.2], [19.2, 8.2], [19.2, 7.2], [20.3, 7.2]],
  [[1.8, 17.1], [4.3, 17.1], [4.3, 17.8], [10.2, 17.8], [10.2, 20.6], [1.8, 20.6]],
  [[13.5, 17.1], [18.5, 17.1], [18.5, 17.8], [20.3, 17.8], [20.3, 20.6], [11.9, 20.6], [11.9, 17.8], [13.5, 17.8]],
  [[28.2, 17.1], [30.5, 17.1], [30.5, 20.6], [22.1, 20.6], [22.1, 17.8], [28.2, 17.8]],
];
function inside(x, y, points) {
  let within = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}
const cells = Array.from({ length: 22 * 32 }, (_, cell) => ({ row: Math.floor(cell / 32), col: cell % 32 }));
const SURFACE = {
  type: 'host.surface', version: 1, rows: 22, cols: 32, pads: PADS, zonePads: ZONE_PADS,
  zoneOfCell: cells.map(({ row, col }) => OUTLINES.findIndex((points) => inside(col + 0.5, row + 0.5, points))),
  rawIndex: cells.map(({ row, col }) => col * 32 + 21 - row),
};

async function open(browser, viewport, before) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console: ${message.text()}`); });
  // Stand-in for react-native-webview's bridge, present before any page script runs.
  await page.addInitScript(() => {
    window.__posted = [];
    window.ReactNativeWebView = { postMessage: (text) => window.__posted.push(JSON.parse(text)) };
  });
  if (before) await page.addInitScript(before);
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.waitForFunction(() => window.BeatLabHost && window.BeatLab && window.__posted.some((m) => m.type === 'web.ready'));
  const receive = (message) => page.evaluate((m) => window.BeatLabHost.receive(m), message);
  const posted = (filter) => page.evaluate((f) => window.__posted.filter((m) => Object.keys(f).every((key) => m[key] === f[key])), filter || {});
  const clear = () => page.evaluate(() => { window.__posted.length = 0; });
  return { context, page, problems, receive, posted, clear };
}

(async () => {
  if (!fs.existsSync(path.join(WEB, 'mobile-host.js'))) throw new Error('packed pages not found; run `npm run build:web` first');
  if (!(await portFree(PORT))) throw new Error(`port ${PORT} is in use; refusing to talk to an unknown service`);
  const server = http.createServer(serve);
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
  const { chromium } = loadPlaywright();
  // The WebView in the app lets audio start without a tap; the browser needs a flag for the same.
  const browser = await chromium.launch({ executablePath: BROWSER, headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const phone = await open(browser, { width: 412, height: 915 });
    const { page, receive, posted, clear } = phone;

    await check('the page reports ready and sends its saved drum settings', async () => {
      const all = await posted();
      expect(all[0].type === 'web.ready' && all[0].version === 1, `first message was ${JSON.stringify(all[0])}`);
      const configure = all.find((m) => m.action === 'configure');
      expect(configure, 'no configure command');
      const s = configure.settings;
      expect(s.layout === undefined && s.zonePads.join() === ZONE_PADS.join() && s.frameMode === 'auto' && s.sensitivity === 0.6 && s.retriggerMs === 55 && s.noiseFloor === 8 && s.monitor === false && s.instrument === 'drum', JSON.stringify(s));
      expect(s.kit === 'studio' && s.volume === 0.68, JSON.stringify(s));
      expect(typeof configure.requestId === 'string' && configure.requestId.length > 0, 'request id missing');
    });

    await check('the pill shows the drum state and the online catalogue is hidden', async () => {
      await receive(stateOf({}));
      const pill = page.locator('.connection-pill').first();
      expect(await page.evaluate(() => document.documentElement.dataset.drum) === 'idle', 'state attribute');
      expect((await pill.evaluate((el) => getComputedStyle(el, '::after').content)).includes('连接鼓'), 'pill label');
      expect(await page.locator('[data-library-source="hifive"]').isHidden(), 'HIFIVE tab is visible');
      expect(await page.locator('[data-library-source="full"]').isVisible(), 'free songs tab is hidden');
    });

    await check('tapping the pill opens the drum panel, not the keyboard dialog', async () => {
      await clear();
      await page.locator('.connection-pill').first().click();
      expect(await page.locator('#drum-host').evaluate((d) => d.open), 'drum panel closed');
      expect(!(await page.locator('#dialog').evaluate((d) => d.open)), 'prototype dialog opened too');
      expect((await posted({ action: 'refresh' })).length === 1, 'no refresh');
      expect((await posted({ action: 'configure' })).some((m) => m.settings.monitor === true), 'monitor not switched on');
      expect((await page.locator('#dh-status').innerText()).includes('没有发现鼓'), await page.locator('#dh-status').innerText());
      expect(await page.locator('#dh-connect').isDisabled(), 'connect enabled without a device');
    });

    await check('a found drum can be connected at the chosen baud rate', async () => {
      await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('beatlab-host') || '{}'); s.autoConnect = false; localStorage.setItem('beatlab-host', JSON.stringify(s)); });
      await page.locator('#dh-auto').uncheck();
      await clear();
      await receive(stateOf({ devices: [{ ...DEVICE, hasPermission: false }] }));
      expect((await page.locator('#dh-device').innerText()).includes('USB Serial（未授权）'), await page.locator('#dh-device').innerText());
      expect((await posted({ action: 'connect' })).length === 0, 'connected without being asked');
      await page.locator('#dh-baud').selectOption('921600');
      await page.locator('#dh-connect').click();
      const connect = await posted({ action: 'connect' });
      expect(connect.length === 1 && connect[0].deviceId === DEVICE.id && connect[0].baudRate === 921600, JSON.stringify(connect));
      await page.locator('#dh-baud').selectOption('1000000');
    });

    await check('connected: pill, status line and measured figures', async () => {
      await receive(CONNECTED);
      expect(await page.evaluate(() => document.documentElement.dataset.drum) === 'connected', 'state attribute');
      expect((await page.locator('#dh-status').innerText()).includes('正在等鼓的数据'), await page.locator('#dh-status').innerText());
      expect(await page.locator('#dh-connect').innerText() === '断开', 'button label');
      expect(await page.locator('#dh-device').isDisabled() && await page.locator('#dh-baud').isDisabled(), 'device controls still editable');
      await receive(statsOf(await page.evaluate(() => performance.now() + 5000)));
      expect((await page.locator('#dh-status').innerText()).includes('每秒 96 帧'), await page.locator('#dh-status').innerText());
      // a kit that lost recordings says so
      await receive(statsOf(await page.evaluate(() => performance.now() + 5000), { audio: { running: true, sampleRate: 48000, blockFrames: 192, bufferFrames: 384, lowLatency: true, underruns: 0, outputLatencyMs: 14.2, handOverMs: 2.1, handOverMaxMs: 3.4, samplePads: 6 } }));
      expect((await page.locator('#dh-stats').innerText()).includes('6 / 8 个鼓，其余用合成音'), 'missing recordings are not reported');
      await receive(statsOf(await page.evaluate(() => performance.now() + 5000)));
      const figures = await page.locator('#dh-stats').innerText();
      for (const text of ['96 帧/秒', '帧尾在后（自动）', '2 / 512', '37', '17.6 毫秒', '3.4 毫秒', '14.2 毫秒', '是 · 48000 Hz · 缓冲 384 帧', '8 个鼓全部就绪']) expect(figures.includes(text), `${text} missing in: ${figures.replace(/\n/g, ' | ')}`);
    });

    await check('the panel shows the eight zones where they are on the mat', async () => {
      expect(SURFACE.zoneOfCell.filter((zone) => zone >= 0).length > 250 && PADS.every((_, zone) => SURFACE.zoneOfCell.includes(zone)), 'stand-in surface is wrong');
      await receive(SURFACE);
      expect(await page.evaluate(() => BeatLabHost.getState().surface) === true, 'surface not accepted');
      const cards = await page.locator('.dh-zone').evaluateAll((items) => items.map((item) => { const box = item.getBoundingClientRect(); return { zone: Number(item.dataset.zone), pad: item.dataset.pad, x: box.left, y: box.top, w: box.width, value: item.querySelector('select').value }; }));
      expect(cards.length === 8 && cards.every((card) => card.pad === ZONE_PADS[card.zone] && card.value === card.pad), JSON.stringify(cards));
      // as the player sees the drum side: zone 03 top left, 01 top right; 05 and 04 in the middle; 08 bottom left, 06 bottom right
      const rows = [...new Set(cards.map((card) => Math.round(card.y)))].sort((a, b) => a - b).map((y) => cards.filter((card) => Math.round(card.y) === y).sort((a, b) => a.x - b.x).map((card) => card.zone));
      expect(JSON.stringify(rows) === '[[2,1,0],[4,3],[7,6,5]]', JSON.stringify(rows));
      expect(cards.every((card) => card.w >= 88), `cards too narrow: ${cards.map((card) => Math.round(card.w))}`);
      const options = await page.locator('[data-zone-pad="0"] option').evaluateAll((items) => items.map((item) => item.value + ':' + item.textContent));
      expect(options.join() === 'crash:碎音镲,tomHi:高音通鼓,ride:叮叮镲,snare:军鼓,tomMid:中音通鼓,hat:踩镲,kick:底鼓,tomLo:低音通鼓,off:关闭', options.join());
      // an outline is drawn where a zone ends: zone 04 (the mid tom) covers sensor columns 4-13, shown mirrored at 18-27
      const outline = await page.locator('#dh-map').evaluate((canvas) => Array.from(canvas.getContext('2d').getImageData(215, 61, 1, 1).data));
      expect(outline[2] > 200 && outline[1] < outline[0] && outline[0] < outline[2], `no mid tom outline at the top of zone 04: ${outline}`);
      // a surface that does not describe a 22 x 32 mat is ignored
      await receive({ ...SURFACE, zoneOfCell: SURFACE.zoneOfCell.slice(1) });
      await receive({ ...SURFACE, rawIndex: SURFACE.rawIndex.map(() => 4096) });
      expect(await page.evaluate(() => BeatLabHost.getState().surface) === true, 'a bad surface replaced the good one');
    });

    await check('the pressure picture and zone meters follow the sensor', async () => {
      const frame = Buffer.alloc(1024);
      // sensor rows 9-12, columns 7-10: inside the snare zone (04)
      for (let row = 9; row < 13; row += 1) for (let column = 7; column < 11; column += 1) frame[column * 32 + 21 - row] = 230;
      await receive({ type: 'drum.monitor', version: 1, connectionId: 'c1', frame: frame.toString('base64'), levels: [0, 0, 0, 1420, 0, 0, 40, 0], threshold: 236, fullScale: 2832 });
      const width = (zone) => page.locator(`.dh-zone[data-zone="${zone}"] .dh-meter i`).evaluate((item) => parseFloat(item.style.width));
      const widths = [await width(3), await width(0), await width(6)];
      expect(Math.abs(widths[0] - 50.14) < 0.2 && widths[1] === 0 && widths[2] > 1 && widths[2] < 2, widths.join());
      const marker = await page.locator('.dh-meter b').first().evaluate((item) => parseFloat(item.style.left));
      expect(Math.abs(marker - 8.33) < 0.1, `threshold marker at ${marker}%`);
      // the picture is the drum side of the mat: sensor column 8 is shown at column 23
      const pixels = await page.locator('#dh-map').evaluate((canvas) => {
        const context = canvas.getContext('2d');
        return [[235, 95], [85, 95], [5, 5]].map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data));
      });
      expect(pixels[0][0] > 240 && pixels[0][1] > 200, `pressed cell ${pixels[0]}`);
      expect(pixels[1][0] < 120, `the same spot not mirrored is lit: ${pixels[1]}`);
      expect(pixels[2].join() === '21,24,28,255', `a point outside every zone ${pixels[2]}`);
      const shape = await page.locator('#dh-map').evaluate((canvas) => { const box = canvas.getBoundingClientRect(); return box.width / box.height; });
      expect(Math.abs(shape - 32 / 22) < 0.02, `picture is not 32 : 22 (${shape.toFixed(3)})`);
    });

    await check('the noise slider takes its value off every reading of the mat', async () => {
      // a mat that hums at 6 everywhere, pressed to 230 at the same spot as before
      const frame = Buffer.alloc(1024, 6);
      for (let row = 9; row < 13; row += 1) for (let column = 7; column < 11; column += 1) frame[column * 32 + 21 - row] = 230;
      const monitor = { type: 'drum.monitor', version: 1, connectionId: 'c1', frame: frame.toString('base64'), levels: [0, 0, 0, 1420, 0, 0, 0, 0], threshold: 236, fullScale: 2832 };
      const spots = () => page.locator('#dh-map').evaluate((canvas) => [[5, 5], [235, 95]].map(([x, y]) => Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data)));
      const sent = async () => (await posted({ action: 'configure' })).pop().settings;
      await receive(monitor);
      expect(await page.locator('#dh-noise').inputValue() === '8' && await page.locator('#dh-noise-label').innerText() === '8', 'the slider does not start at 8');
      expect(await page.locator('#dh-noise-peak').innerText() === '230', `highest reading shown as ${await page.locator('#dh-noise-peak').innerText()}`);
      let [idle, pressed] = await spots();
      expect(idle.join() === '21,24,28,255', `hum below the floor is drawn: ${idle}`);
      expect(pressed[0] > 240 && pressed[1] > 200, `pressed cell ${pressed}`);
      // nothing taken off: the hum shows
      await clear();
      await page.locator('#dh-noise').fill('0');
      expect(JSON.stringify(await sent()) === '{"noiseFloor":0}', JSON.stringify(await sent()));
      [idle] = await spots();
      expect(idle[0] > 60, `with nothing taken off the hum is not drawn: ${idle}`);
      // more than the hard press: the picture is empty
      await page.locator('#dh-noise').fill('100');
      [idle, pressed] = await spots();
      expect((await sent()).noiseFloor === 100 && await page.locator('#dh-noise-label').innerText() === '100', 'slider at its top');
      expect(idle.join() === '21,24,28,255' && pressed[0] > 240, `at 100: ${idle} / ${pressed}`);
      await page.locator('#dh-noise').fill('20');
      expect((await sent()).noiseFloor === 20, 'value not sent');
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-host')).noiseFloor) === 20, 'value not remembered');
      // the next picture from the drum is drawn with the new value, and the highest reading stays the raw one
      await receive({ ...monitor, frame: Buffer.alloc(1024, 19).toString('base64') });
      [idle, pressed] = await spots();
      expect(idle.join() === '21,24,28,255' && pressed[0] < 120, `hum of 19 under a floor of 20: ${idle} / ${pressed}`);
      expect(await page.locator('#dh-noise-peak').innerText() === '19', 'highest reading not updated');
      await page.locator('#dh-noise').fill('8');
      await receive({ ...monitor, frame: Buffer.alloc(1024).toString('base64') });
    });

    await check('a hit lights its zone in the panel', async () => {
      await receive({ type: 'drum.hit', version: 1, source: 'usb', connectionId: 'c1', pad: 'tomLo', zone: 7, velocity: 0.8, rise: 1400, time: 1, sequence: 1 });
      expect(await page.locator('.dh-zone[data-zone="7"]').evaluate((zone) => zone.classList.contains('hit')), 'zone not lit');
      expect((await page.locator('.dh-zone.hit').count()) === 1, 'more than one zone lit');
      await page.waitForFunction(() => !document.querySelector('.dh-zone.hit'));
    });

    await check('zone-to-drum mapping, framing and sliders reach the app and are remembered', async () => {
      await clear();
      expect(await page.locator('[data-host="reset-zones"]').isDisabled(), 'reset offered although nothing was changed');
      await page.locator('[data-zone-pad="5"]').selectOption('ride');
      let sent = (await posted({ action: 'configure' })).pop().settings;
      expect(sent.zonePads.join() === 'ride,crash,hat,tomMid,tomHi,ride,kick,snare', JSON.stringify(sent));
      await page.locator('[data-zone-pad="7"]').selectOption('off');
      sent = (await posted({ action: 'configure' })).pop().settings;
      expect(sent.zonePads.join() === 'ride,crash,hat,tomMid,tomHi,ride,kick,off', JSON.stringify(sent));
      expect(await page.locator('.dh-zone[data-zone="7"]').getAttribute('data-pad') === 'off', 'card not marked as off');
      await page.screenshot({ path: path.join(OUT, 'panel-portrait.png') });
      await page.locator('[data-host="reset-zones"]').click();
      sent = (await posted({ action: 'configure' })).pop().settings;
      expect(sent.zonePads.join() === ZONE_PADS.join(), JSON.stringify(sent));
      await page.locator('[data-zone-pad="5"]').selectOption('ride');
      await page.locator('#dh-frame').selectOption('prefix');
      sent = (await posted({ action: 'configure' })).pop().settings;
      expect(sent.frameMode === 'prefix' && Object.keys(sent).length === 1, JSON.stringify(sent));
      await page.locator('#dh-sensitivity').fill('85');
      sent = (await posted({ action: 'configure' })).pop().settings;
      expect(sent.sensitivity === 0.85, JSON.stringify(sent));
      expect(await page.locator('#dh-sensitivity-label').innerText() === '85%', 'label');
      await page.locator('#dh-retrigger').fill('90');
      sent = (await posted({ action: 'configure' })).pop().settings;
      expect(sent.retriggerMs === 90, JSON.stringify(sent));
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('beatlab-host')));
      expect(saved.layout === undefined && saved.zonePads.join() === 'ride,crash,hat,tomMid,tomHi,ride,kick,snare' && saved.frameMode === 'prefix' && saved.sensitivity === 0.85 && saved.retriggerMs === 90, JSON.stringify(saved));
      await page.locator('[data-host="reset-zones"]').click();
      await page.locator('#dh-frame').selectOption('auto');
    });

    await check('closing the panel stops the monitor; the sound test is a command', async () => {
      await clear();
      await page.locator('[data-host="test"]').click();
      expect((await posted({ action: 'test' })).length === 1, 'no test command');
      await page.locator('[data-host="close"]').click();
      expect(!(await page.locator('#drum-host').evaluate((d) => d.open)), 'panel still open');
      expect((await posted({ action: 'configure' })).pop().settings.monitor === false, 'monitor left on');
    });

    await check('a drum hit plays through the page only when the app has not played it', async () => {
      await page.locator('[data-nav="free"]').first().click();
      await page.evaluate(() => {
        window.__voiced = 0;
        const hit = BeatAudio.prototype.hit;
        BeatAudio.prototype.hit = function (...args) { window.__voiced += 1; return hit.apply(this, args); };
      });
      const hit = (pad, extra) => receive({ type: 'drum.hit', version: 1, source: 'usb', connectionId: 'c1', pad, zone: 0, velocity: 0.9, rise: 2000, time: 1, sequence: 2, ...extra });
      await hit('snare');
      await page.waitForFunction(() => document.querySelector('#last-pad') && document.querySelector('#last-pad').textContent.includes('军鼓'));
      expect((await page.locator('#last-pad').innerText()).includes('重击'), await page.locator('#last-pad').innerText());
      expect(await page.evaluate(() => window.__voiced) === 0, 'the page played a hit the app had already played');
      expect(await page.evaluate(() => BeatLab.getState().audioReady), 'page audio did not start without a tap');
      await receive({ ...CONNECTED, nativeSound: false });
      await hit('kick');
      await page.waitForFunction(() => document.querySelector('#last-pad').textContent.includes('底鼓'));
      expect(await page.evaluate(() => window.__voiced) === 1, 'the page stayed silent although the app has no native sound');
      await hit('gong');
      await hit('tom');                                  // the pad name of the four-pad version is not one of the app's
      expect((await page.locator('#last-pad').innerText()).includes('底鼓') && await page.evaluate(() => window.__voiced) === 1, 'an unknown pad name was played');
      await hit('hat', { source: 'test', connectionId: null, zone: -1 });
      await page.waitForFunction(() => document.querySelector('#last-pad').textContent.includes('踩镲'));
      expect(await page.evaluate(() => window.__voiced) === 1, 'a sound-test hit was played twice');
      // every one of the eight pads reaches its own drum on the page
      await receive(CONNECTED);
      const names = { crash: '碎音镲', tomHi: '高音通鼓', ride: '叮叮镲', snare: '军鼓', tomMid: '中音通鼓', hat: '踩镲', kick: '底鼓', tomLo: '低音通鼓' };
      for (const [zone, pad] of PADS.entries()) {
        await hit(pad, { zone });
        await page.waitForFunction((name) => document.querySelector('#last-pad').textContent.includes(name), names[pad]);
        expect(await page.locator(`.drum-pad[data-pad="${pad}"]`).count() === 1, `no pad on the page for ${pad}`);
      }
      expect(await page.evaluate(() => window.__voiced) === 1, 'the page played hits the app had already played');
      await receive(CONNECTED);
    });

    await check('a hit is placed at the time it happened, not when the message arrived', async () => {
      const result = await page.evaluate(async () => {
        const offset = 123456.5;                       // native clock = page clock + offset
        const seen = [];
        const original = BeatLab.receiveHit;
        BeatLab.receiveHit = (hit) => { seen.push({ at: hit.at, now: performance.now(), silent: hit.silent }); return original(hit); };
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        // messages arrive 4-9 ms after they were stamped; the fastest one sets the clock difference
        for (const trip of [9, 4, 7]) {
          const stamped = performance.now() + offset;
          await wait(trip);
          BeatLabHost.receive({ type: 'host.stats', version: 1, nativeNow: stamped, connectionId: 'c1', framesPerSecond: 96, bytesPerSecond: 99000, frames: 1, rejected: 0, hits: 0, audio: { running: false } });
        }
        const struck = performance.now();
        await wait(40);
        BeatLabHost.receive({ type: 'drum.hit', version: 1, source: 'usb', connectionId: 'c1', pad: 'snare', zone: 0, velocity: 0.5, rise: 900, time: struck + offset, sequence: 3 });
        BeatLabHost.receive({ type: 'drum.hit', version: 1, source: 'usb', connectionId: 'c1', pad: 'snare', zone: 0, velocity: 0.5, rise: 900, time: performance.now() + offset + 500, sequence: 4 });
        BeatLab.receiveHit = original;
        return { late: seen[0].at - struck, age: seen[0].now - seen[0].at, future: seen[1].at - seen[1].now, silent: seen[0].silent, samples: BeatLabHost.getState().clockSamples };
      });
      expect(result.late >= 0 && result.late < 8, `placed ${result.late.toFixed(1)} ms after the strike`);
      expect(result.age > 30, `only ${result.age.toFixed(1)} ms before arrival`);
      expect(result.future <= 0, 'a hit was placed in the future');
      expect(result.silent === true, 'silent flag lost');
      return `placed ${result.late.toFixed(1)} ms late for a message that took ${result.age.toFixed(0)} ms`;
    });

    await check('losing the drum pauses a running song and says why', async () => {
      await page.evaluate(() => { window.__paused = 0; const pause = BeatLab.pause; BeatLab.pause = () => { window.__paused += 1; return pause(); }; });
      await receive(stateOf({ status: 'error', message: '鼓的 USB 线已拔出', devices: [] }));
      expect(await page.evaluate(() => window.__paused) === 1, 'pause was not requested');
      expect(await page.locator('#drum-host-toast').innerText() === '鼓的 USB 线已拔出', await page.locator('#drum-host-toast').innerText());
      expect(await page.evaluate(() => document.documentElement.dataset.drum) === 'error', 'state attribute');
      expect((await page.locator('.connection-pill').first().evaluate((el) => getComputedStyle(el, '::after').content)).includes('鼓已断开'), 'pill label');
    });

    await check('pause() really pauses a play-along and receiveHit still works without the new fields', async () => {
      await page.goto(`http://127.0.0.1:${PORT}/index.html?source=full`);
      await page.waitForFunction(() => window.BeatLabHost && window.BeatLab);
      await page.locator('[data-full-guided]').first().click();
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState(); return s.page === 'game' && s.session && !s.session.paused; }, null, { timeout: 20000 });
      await page.evaluate(() => BeatLab.pause());
      expect(await page.evaluate(() => BeatLab.getState().session.paused) === true, 'still running');
      expect(await page.evaluate(() => BeatLab.receiveHit({ pad: 'kick' }) instanceof Promise), 'old call form broke');
      expect(await page.evaluate(() => BeatLab.receiveHit({ pad: 'tom' }) instanceof Promise), 'the old tom is no longer taken as the mid tom');
      expect(await page.evaluate(() => BeatLab.pads.length === 8 && JSON.stringify(BeatLab.matRows) === '[[0,1,2],[3,4],[5,6,7]]'), 'pad list of the pages');
      expect(await page.evaluate(() => BeatLab.receiveHit({ pad: 'nope' })) === undefined, 'unknown pad accepted');
    });

    await check('the back button closes what is open, asks before leaving a song, then leaves the app', async () => {
      await clear();
      const asked = () => page.locator('#dialog').evaluate((d) => d.open);
      // The pages ignore a second tap within 0.4 s of a dialog opening, so presses are spaced like a person's.
      await receive({ type: 'host.back', version: 1 });            // paused song -> the page asks before leaving
      expect(await asked(), 'no question before leaving the song');
      expect((await page.locator('#dialog-title').innerText()).includes('离开'), await page.locator('#dialog-title').innerText());
      await page.waitForTimeout(450);
      await receive({ type: 'host.back', version: 1 });            // back again = stay
      expect(!(await asked()), 'the question stayed open');
      expect(await page.evaluate(() => BeatLab.getState().page) === 'game', 'left the song without being asked');
      await page.waitForTimeout(450);
      // the song has resumed: the next press pauses it, the one after asks again
      for (let press = 0; press < 3 && !(await asked()); press += 1) {
        await receive({ type: 'host.back', version: 1 });
        await page.waitForTimeout(150);
      }
      await page.locator('#dialog [data-leave]').click();
      await page.waitForFunction(() => BeatLab.getState().page !== 'game');
      await page.locator('.connection-pill').first().click();
      expect(await page.locator('#drum-host').evaluate((d) => d.open), 'panel did not open');
      await receive({ type: 'host.back', version: 1 });
      expect(!(await page.locator('#drum-host').evaluate((d) => d.open)), 'back left the panel open');
      await page.locator('[data-nav="lessons"]').first().click();
      await receive({ type: 'host.back', version: 1 });
      await page.waitForFunction(() => BeatLab.getState().page === 'library');
      expect((await posted({ action: 'exit' })).length === 0, 'asked to exit too early');
      await receive({ type: 'host.back', version: 1 });
      expect((await posted({ action: 'exit' })).length === 1, 'no exit request on the start page');
    });

    await check('the keyboard and touch dialog is still reachable from the panel', async () => {
      await page.locator('.connection-pill').first().click();
      await page.locator('[data-host="keyboard"]').click();
      expect(!(await page.locator('#drum-host').evaluate((d) => d.open)), 'panel still open');
      expect(await page.locator('#dialog').evaluate((d) => d.open), 'prototype dialog did not open');
      expect((await page.locator('#dialog-title').innerText()) === '输入与声音', await page.locator('#dialog-title').innerText());
      await page.waitForTimeout(450);
      await receive({ type: 'host.back', version: 1 });
      expect(!(await page.locator('#dialog').evaluate((d) => d.open)), 'back left the dialog open');
    });

    await check('kit and volume chosen in the pages are passed to the native sound', async () => {
      await page.locator('[data-nav="free"]').first().click();
      await page.evaluate(() => BeatLab.receiveHit({ pad: 'kick', silent: true }));      // starts page audio
      await clear();
      await page.locator('#kit-select').selectOption('electronic');
      expect((await posted({ action: 'configure' })).some((m) => m.settings.kit === 'electronic'), 'kit not sent');
      const slider = page.locator('#volume').first();
      await slider.fill('30');
      const volumes = (await posted({ action: 'configure' })).filter((m) => m.settings.volume !== undefined);
      expect(volumes.length > 0 && Math.abs(volumes.pop().settings.volume - 0.3) < 0.001, 'volume not sent');
    });

    await check('nothing on the page raised an error', async () => {
      expect(phone.problems.length === 0, phone.problems.join(' ; '));
    });
    await phone.context.close();

    const fresh = await open(browser, { width: 915, height: 412 });
    await check('a drum that is plugged in and already allowed connects by itself, once', async () => {
      await fresh.receive(stateOf({}));
      await fresh.clear();
      await fresh.receive(stateOf({ devices: [{ ...DEVICE, hasPermission: false }] }));
      expect((await fresh.posted({ action: 'connect' })).length === 0, 'connected to a drum that would raise a permission dialog');
      await fresh.receive(stateOf({}));
      await fresh.receive(stateOf({ devices: [DEVICE] }));
      const connect = await fresh.posted({ action: 'connect' });
      expect(connect.length === 1 && connect[0].deviceId === DEVICE.id && connect[0].baudRate === 1000000, JSON.stringify(connect));
      await fresh.receive(CONNECTED);
      expect((await fresh.posted({ action: 'configure' })).pop().settings.zonePads.join() === ZONE_PADS.join(), 'settings not sent after connecting');
      await fresh.receive(SURFACE);
      // the user disconnects: the same drum must not be reconnected behind their back
      await fresh.page.locator('.connection-pill').first().click();
      await fresh.page.locator('#dh-connect').click();
      expect((await fresh.posted({ action: 'disconnect' })).length === 1, 'no disconnect command');
      await fresh.receive(stateOf({}));
      await fresh.receive(stateOf({ devices: [DEVICE] }));
      expect((await fresh.posted({ action: 'connect' })).length === 1, 'reconnected after a manual disconnect');
      await fresh.receive(CONNECTED);
      await fresh.receive(statsOf(await fresh.page.evaluate(() => performance.now())));
      await fresh.page.screenshot({ path: path.join(OUT, 'panel-landscape.png') });
      expect(fresh.problems.length === 0, fresh.problems.join(' ; '));
    });
    await fresh.context.close();

    // Settings saved by the four-block version: the blocks are gone, the sliders stay.
    const old = await open(browser, { width: 360, height: 740 }, () => {
      localStorage.setItem('beatlab-host', JSON.stringify({ layout: 'columns', pads: { quad: ['hat', 'tom', 'kick', 'snare'], columns: ['tom', 'snare', 'hat', 'kick'], rows: ['kick', 'snare', 'hat', 'tom'] }, sensitivity: 0.8, retriggerMs: 70, baudRate: 921600, autoConnect: false }));
    });
    await check('settings saved by the four-block version do not break the eight zones', async () => {
      const s = (await old.posted({ action: 'configure' }))[0].settings;
      expect(s.zonePads.join() === ZONE_PADS.join() && s.layout === undefined && s.frameMode === 'auto', JSON.stringify(s));
      expect(s.sensitivity === 0.8 && s.retriggerMs === 70, JSON.stringify(s));
      await old.receive(stateOf({ devices: [DEVICE] }));
      expect((await old.posted({ action: 'connect' })).length === 0, 'auto-connect was switched back on');
      await old.receive(SURFACE);
      await old.page.locator('.connection-pill').first().click();
      expect(await old.page.locator('#dh-baud').inputValue() === '921600', 'baud rate lost');
      // the smallest phone width in use: nothing may stick out of the panel
      const fit = await old.page.locator('#drum-host').evaluate((panel) => ({ overflow: panel.scrollWidth - panel.clientWidth, cards: [...panel.querySelectorAll('.dh-zone')].map((card) => Math.round(card.getBoundingClientRect().width)) }));
      expect(fit.overflow <= 0 && fit.cards.every((width) => width >= 88), JSON.stringify(fit));
      await old.page.screenshot({ path: path.join(OUT, 'panel-small-phone.png') });
      expect(old.problems.length === 0, old.problems.join(' ; '));
    });
    await old.context.close();

    const again = await open(browser, { width: 412, height: 915 });
    await check('a drum that drops off USB and comes back under a new id is connected again, but not in a loop', async () => {
      const BACK = { ...DEVICE, id: `${DEVICE.id}7` };
      const connects = () => again.posted({ action: 'connect' });
      await again.receive(stateOf({ devices: [DEVICE] }));
      expect((await connects()).length === 1, 'the drum was not connected by itself');
      await again.receive(CONNECTED);
      await again.clear();
      // it drops off: the loss is reported while the old id is still on the list, then the list is empty
      await again.receive(stateOf({ status: 'error', message: '鼓的 USB 线已拔出', devices: [DEVICE] }));
      await again.receive(stateOf({ status: 'error', message: '鼓的 USB 线已拔出', devices: [] }));
      expect((await connects()).length === 0, 'tried to connect to a drum that had just been lost');
      await again.receive(stateOf({ status: 'error', message: '鼓的 USB 线已拔出', devices: [BACK] }));
      let sent = await connects();
      expect(sent.length === 1 && sent[0].deviceId === BACK.id && sent[0].baudRate === 1000000, JSON.stringify(sent));
      // it cannot be opened: the failure arrives with the same list, twice, and nothing is tried again
      for (let time = 0; time < 2; time += 1) await again.receive(stateOf({ status: 'error', message: '无法打开 USB 设备，请重新插拔后再试', devices: [BACK] }));
      expect((await connects()).length === 1, 'a drum that cannot be opened was tried again');
      // unplugged and plugged in again: one new attempt
      await again.receive(stateOf({ status: 'error', message: '无法打开 USB 设备，请重新插拔后再试', devices: [] }));
      await again.receive(stateOf({ status: 'error', message: '无法打开 USB 设备，请重新插拔后再试', devices: [BACK] }));
      expect((await connects()).length === 2, 'no new attempt after plugging in again');
      await again.receive({ ...CONNECTED, devices: [BACK], deviceId: BACK.id });
      // closed while the app was out of sight: the app reopens it itself, so the page must not ask as well
      await again.receive(stateOf({ message: '应用进入后台，鼓已断开', devices: [BACK] }));
      expect((await connects()).length === 2, 'the page reconnected a drum the app reopens itself');
      // the app reopened it (the page did not ask); then it stops sending but stays plugged in: no loop
      await again.receive({ ...CONNECTED, devices: [BACK], deviceId: BACK.id });
      for (let time = 0; time < 2; time += 1) await again.receive(stateOf({ status: 'error', message: '读不到鼓的数据，USB 可能已断开', devices: [BACK] }));
      expect((await connects()).length === 2, 'a drum that stopped sending was connected again and again');
      // and it comes back under yet another id without the list ever being empty
      const THIRD = { ...DEVICE, id: `${DEVICE.id}9` };
      await again.receive(stateOf({ status: 'error', message: '读不到鼓的数据，USB 可能已断开', devices: [THIRD] }));
      sent = await connects();
      expect(sent.length === 3 && sent[2].deviceId === THIRD.id, JSON.stringify(sent));
      await again.receive({ ...CONNECTED, devices: [THIRD], deviceId: THIRD.id });
      // the panel says what is missing
      await again.receive(stateOf({ devices: [{ ...BACK, hasPermission: false }] }));
      await again.page.locator('.connection-pill').first().click();
      expect((await again.page.locator('#dh-status').innerText()).includes('还没有授权'), await again.page.locator('#dh-status').innerText());
      await again.receive(stateOf({}));
      expect((await again.page.locator('#dh-status').innerText()).includes('OTG 连接'), await again.page.locator('#dh-status').innerText());
      expect((await connects()).length === 3, 'connected to a drum that is not allowed or not there');
      expect(again.problems.length === 0, again.problems.join(' ; '));
    });
    await again.context.close();

    const song = await open(browser, { width: 915, height: 412 });
    await check('hits from the drum are judged in a play-along, each on the cue it was played for', async () => {
      const { page } = song;
      await page.goto(`http://127.0.0.1:${PORT}/index.html?source=full`);
      await page.waitForFunction(() => window.BeatLabHost && window.BeatLab && window.__posted.some((m) => m.type === 'web.ready'));
      await song.receive(CONNECTED);
      await page.locator('[data-full-guided="funkorama"]').click();
      await page.locator('#dialog [data-action="start-play"]').click();
      await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && !s.paused && s.time > 0.3; }, null, { timeout: 20000 });
      const notes = await page.evaluate(() => BeatEngine.createSongChart(BeatFullTrackCharts.funkorama, { difficulty: 'easy', duration: 201 }).notes);
      // the app's clock and the page's differ by a fixed amount, as on a phone
      await page.evaluate(() => {
        window.__offset = 987654.25;
        window.__voiced = 0;
        const hit = BeatAudio.prototype.hit;
        BeatAudio.prototype.hit = function (...args) { window.__voiced += 1; return hit.apply(this, args); };
        for (let n = 0; n < 3; n += 1) BeatLabHost.receive({ type: 'host.stats', version: 1, nativeNow: performance.now() + window.__offset, connectionId: 'c1', framesPerSecond: 96, bytesPerSecond: 99000, frames: 1, rejected: 0, hits: 0, audio: { running: true } });
      });
      const before = await page.evaluate(() => BeatLab.getState().session.stats);
      const due = notes.filter((n) => n.time < notes[0].time + 6);
      for (const [index, n] of due.entries()) {
        await page.waitForFunction((t) => BeatLab.getState().session.time >= t - 0.01, n.time, { polling: 'raf', timeout: 30000 });
        await page.evaluate(({ pad, zone, sequence }) => BeatLabHost.receive({ type: 'drum.hit', version: 1, source: 'usb', connectionId: 'c1', pad, zone, velocity: 0.8, rise: 1500, time: performance.now() + window.__offset, sequence }), { pad: n.pad, zone: PADS.indexOf(n.pad), sequence: index + 1 });
      }
      const after = await page.evaluate(() => BeatLab.getState().session);
      expect(before.hits === 0, `judged before anything was played: ${JSON.stringify(before)}`);
      expect(due.length >= 4 && new Set(due.map((n) => n.pad)).size >= 2, `too few cues to tell: ${due.length}`);
      expect(after.stats.hits === due.length && after.stats.miss === 0 && after.stats.wrong === 0 && after.stats.extra === 0, `${JSON.stringify(after.stats)} for ${due.length} cues`);
      expect(await page.evaluate(() => window.__voiced) === 0, 'the page played hits the app had already played');
      // a drum that is lost stops the song; hits do nothing until it is resumed
      await song.receive(stateOf({ status: 'error', message: '鼓的 USB 线已拔出', devices: [] }));
      expect(await page.evaluate(() => BeatLab.getState().session.paused) === true, 'the song went on without the drum');
      expect(song.problems.length === 0, song.problems.join(' ; '));
      return `${after.stats.hits}/${due.length} cues hit (perfect ${after.stats.perfect}) on ${new Set(due.map((n) => n.pad)).size} different drums`;
    });
    await song.context.close();

    const none = await open(browser, { width: 412, height: 915 });
    await check('without the native module the pages still work by touch', async () => {
      await none.receive(stateOf({ available: false }));
      expect(await none.page.evaluate(() => document.documentElement.dataset.drum) === 'none', 'state attribute');
      await none.page.locator('.connection-pill').first().click();
      expect(await none.page.locator('#dialog').evaluate((d) => d.open), 'the keyboard dialog should open instead');
      expect(!(await none.page.locator('#drum-host').count()), 'drum panel was built');
    });
    await none.context.close();

    const plain = await browser.newContext({ viewport: { width: 412, height: 915 } });
    await check('in an ordinary browser the host script does nothing', async () => {
      const page = await plain.newPage();
      await page.goto(`http://127.0.0.1:${PORT}/index.html`);
      await page.waitForFunction(() => window.BeatLab);
      expect(await page.evaluate(() => window.BeatLabHost === undefined && document.documentElement.dataset.drum === undefined), 'host script ran');
      await page.locator('.connection-pill').first().click();
      expect(await page.locator('#dialog').evaluate((d) => d.open), 'prototype dialog did not open');
    });
    await plain.close();
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed} of ${results.length} checks passed. Screenshots: ${OUT}`);
  process.exit(failed ? 1 : 0);
})().catch((error) => { console.error(error); process.exit(1); });
