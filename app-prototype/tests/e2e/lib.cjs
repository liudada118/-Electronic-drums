// Helpers for the browser checks of the full-song feature: a private copy of the preview server and a
// headless Chromium-family browser, both always cleaned up. These scripts install nothing.
//
//   PLAYWRIGHT_DIR   folder that contains node_modules/playwright, for when `require('playwright')` does not resolve
//   BROWSER_PATH     browser executable (default: Microsoft Edge at its standard Windows location)
//   PYTHON           python command (default: python)
'use strict';
const { createRequire } = require('node:module');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

function loadPlaywright() {
  try { return require('playwright'); } catch (_) { /* not installed next to the project */ }
  const dir = process.env.PLAYWRIGHT_DIR;
  if (!dir) throw new Error('Playwright was not found. Set PLAYWRIGHT_DIR to a folder that contains node_modules/playwright.');
  return createRequire(path.join(path.resolve(dir), 'package.json'))('playwright');
}

const BROWSER = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PYTHON = process.env.PYTHON || 'python';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function portFree(port) {
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

// Starts serve.py of `appDir` on `port`, launches the browser, runs fn({ browser, base, serverLog }).
async function withApp(appDir, port, fn, options = {}) {
  if (!(await portFree(port))) throw new Error('port ' + port + ' is in use; refusing to talk to an unknown service');
  const { chromium } = loadPlaywright();
  // -B: do not write __pycache__ into the project.
  const serverScript = options.serverFile ? path.resolve(appDir, options.serverFile) : path.join(appDir, 'serve.py');
  const server = spawn(PYTHON, ['-B', serverScript, '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', chunk => { log += chunk; });
  server.stderr.on('data', chunk => { log += chunk; });
  let browser;
  try {
    for (let i = 0; i < 50 && !log.includes('BEATLAB preview'); i += 1) await sleep(100);
    if (!log.includes('BEATLAB preview')) throw new Error('the preview server did not start: ' + log);
    // --mute-audio: playback still advances normally, nothing is heard.
    browser = await chromium.launch({ executablePath: BROWSER, headless: true, args: ['--mute-audio'].concat(options.args || []) });
    return await fn({ browser, base: 'http://127.0.0.1:' + port, serverLog: () => log });
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }
}

// A fresh browser context (own storage) with a page; `problems` collects page errors and failed requests.
// The one-time 演奏指导 before a first play-along counts as seen, so 开始演奏 starts the song at once;
// play-guide.cjs checks the guide itself with newFirstVisitPage.
async function newPage(browser, viewport, extra) {
  const app = await newFirstVisitPage(browser, viewport, extra);
  await app.page.addInitScript(() => {
    if (location.hostname === '127.0.0.1') {
      localStorage.setItem('beatlab-play-guide-seen-3', '1');
      localStorage.setItem('beatlab-piano-guide-seen-1', '1');
    }
  });
  return app;
}

// As newPage, with nothing seen yet: the 演奏指导 shows before the first play-along.
// A first visit opens a song's settings on 跟手 (it waits for you, nothing is judged on time); the checks that
// time their hits and read the score expect 跟拍, so the page starts on 跟拍 unless `extra.followMode` says
// otherwise ('hand', or null for the app's own first-visit choice). A mode chosen during the check is kept.
async function newFirstVisitPage(browser, viewport = { width: 1440, height: 1000 }, extra = {}) {
  const { followMode = 'tap', ...contextOptions } = extra || {};
  const context = await browser.newContext(Object.assign({ viewport }, contextOptions));
  const page = await context.newPage();
  // A first visit opens on the piano and shows a tour over the first song panel (panel-tour.js); the checks were
  // written for the drums' side and a bare panel, so they start there unless they choose otherwise.
  await page.addInitScript(() => {
    if (location.hostname !== '127.0.0.1') return;
    if (!localStorage.getItem('beatlab-instrument')) localStorage.setItem('beatlab-instrument', 'drum');
    if (!localStorage.getItem('beatlab-panel-tour-seen-1')) localStorage.setItem('beatlab-panel-tour-seen-1', '1');
  });
  if (followMode) {
    await page.addInitScript(mode => {
      if (location.hostname === '127.0.0.1' && !localStorage.getItem('beatlab-follow-mode')) localStorage.setItem('beatlab-follow-mode', mode);
    }, followMode);
  }
  const problems = [];
  page.on('pageerror', error => problems.push('pageerror: ' + error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const url = message.location().url;
    problems.push('console: ' + message.text() + (url ? ' ' + url : ''));
  });
  page.on('response', response => { if (response.status() >= 400) problems.push('http ' + response.status() + ' ' + response.url()); });
  page.on('requestfailed', request => {
    const reason = (request.failure() && request.failure().errorText) || '';
    // Expected: the browser cancels a music download when the element seeks or is released.
    if (/\.mp3(\?|$)/.test(request.url()) && reason === 'net::ERR_ABORTED') return;
    problems.push('requestfailed ' + request.url() + ' ' + reason);
  });
  return { context, page, problems };
}

// Song-player checks exercise controls available after the one-time free-play tour.
async function newReturningPlayerPage(browser, viewport, extra) {
  const app = await newPage(browser, viewport, extra);
  await app.page.addInitScript(() => {
    if (location.hostname === '127.0.0.1') localStorage.setItem('beatlab-free-guide-seen', '1');
  });
  return app;
}

// 自由演奏 first asks 架子鼓 or 钢琴 (app.js freeModeDialog); choose one when the chooser is actually showing.
// The buttons stay in the closed dialog's markup, so ask for visibility, not for the element's existence.
async function chooseFreeMode(page, mode = 'drum') {
  const card = page.locator(`[data-free-mode="${mode}"]`);
  if (await card.isVisible()) { await card.click(); await sleep(350); }
}

async function openFreeControls(page) {
  await chooseFreeMode(page);
  const opener = page.locator('[data-action="free-controls"]');
  if (await opener.getAttribute('aria-expanded') !== 'true') await opener.click();
  await page.locator('#free-stage-panel').waitFor();
}

// A playable song first reminds a guest to sign in and, with no drum connected, to connect one (app.js,
// playPrompt). Call this after opening a song: it presses the "go on without" button of each reminder that
// shows, which leaves the song's settings dialog open. Whether the reminders show is checked elsewhere.
async function passPlayPrompts(page) {
  const skip = page.locator('#dialog [data-action="prompt-guest"], #dialog [data-action="prompt-keys"]');
  for (let i = 0; i < 2; i += 1) {
    await page.waitForSelector('#dialog[open]');
    if (!(await skip.count())) return;
    await skip.click();
    // What opens next has a button in the same place, and the page ignores a click there for the first 0.4 s
    // (the second click of a double click). A person reads first; a script has to wait.
    await sleep(450);
  }
}

module.exports = { withApp, newPage, newFirstVisitPage, newReturningPlayerPage, openFreeControls, chooseFreeMode, sleep, portFree, loadPlaywright, passPlayPrompts, BROWSER, PYTHON };
