// Local-connection UI regression with intercepted HTTP only. Never opens a real COM port.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withApp, newPage, sleep } = require('./lib.cjs');
const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = process.argv[3] || '8843';
const capture = fs.readFileSync(path.join(APP, 'tests', 'fixtures', 'drum-pc-idle.bin'));

async function fixture(browser, base) {
  const app = await newPage(browser);
  const calls = { opens: 0, closes: 0, reads: 0, native: 0, offset: 0, opened: false, closeFails: false, openFails: false };
  await app.page.addInitScript(() => {
    localStorage.setItem('beatlab-sensor', JSON.stringify({ autoConnect: false }));
    window.__nativeSerialCalls = 0;
    Object.defineProperty(navigator, 'serial', { configurable: true, value: {
      requestPort() { window.__nativeSerialCalls++; throw new Error('Native Web Serial must not be used'); },
      getPorts: async () => [], addEventListener() {},
    } });
  });
  await app.page.route('**/api/drum/**', async route => {
    const url = new URL(route.request().url());
    const json = (status, data) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.pathname.endsWith('/ports')) return json(200, { available: true, ports: [
      { path: 'COM42', label: '测试鼓（模拟设备）', usbVendorId: 0x1a86, usbProductId: 0x7523 },
    ] });
    if (url.pathname.endsWith('/open')) {
      calls.opens++;
      assert.deepEqual(route.request().postDataJSON(), { port: 'COM42', baudRate: 1000000 });
      if (calls.openFails) return json(503, { error: 'open_failed', message: '测试：串口正在使用中' });
      calls.opened = true;
      return json(200, { session: 'mock-session-only' });
    }
    if (url.pathname.endsWith('/read')) {
      assert.equal(url.searchParams.get('session'), 'mock-session-only');
      calls.reads++;
      await sleep(20);
      const body = calls.opened ? capture.subarray(calls.offset, calls.offset += 4096) : Buffer.alloc(0);
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body }).catch(() => {});
    }
    if (url.pathname.endsWith('/close')) {
      calls.closes++;
      assert.equal(route.request().postDataJSON().session, 'mock-session-only');
      if (calls.closeFails) return json(409, { error: 'close_pending', message: '测试：串口尚未关闭，请重试断开' });
      calls.opened = false;
      return json(200, { closed: true });
    }
    throw new Error('Unexpected API: ' + url.pathname);
  });
  await app.page.goto(base);
  await app.page.evaluate(() => BeatDrumInput.open());
  await app.page.waitForSelector('#sp-port option[value="COM42"]', { state: 'attached' });
  await app.page.selectOption('#sp-port', 'COM42');
  return { ...app, calls };
}

withApp(APP, PORT, async ({ browser, base }) => {
  const app = await fixture(browser, base);
  try {
    assert.equal((await app.page.evaluate(() => BeatDrumInput.getState())).settings.transport, 'local');
    assert.equal(app.calls.opens, 0);
    await app.page.click('#sp-connect');
    await app.page.waitForFunction(() => BeatDrumInput.getState().stats.frames > 40);
    const state = await app.page.evaluate(() => BeatDrumInput.getState());
    assert.equal(state.status, 'connected');
    assert.equal(state.stats.bad, 0);
    assert.equal(app.calls.opens, 1);
    assert.equal(await app.page.evaluate(() => window.__nativeSerialCalls), 0);
    assert.equal(await app.page.isDisabled('#sp-transport'), true);
    await app.page.click('#sp-connect');
    await app.page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
    assert.equal(app.calls.closes, 1);
    console.log('PASS local: explicit selection -> mocked bytes -> real frame pipeline -> disconnect, no native browser serial');
  } finally { await app.context.close(); }

  const failure = await fixture(browser, base);
  try {
    failure.calls.openFails = true;
    await failure.page.click('#sp-connect');
    await failure.page.waitForFunction(() => BeatDrumInput.getState().status === 'error');
    assert.match(await failure.page.textContent('#sp-status'), /串口正在使用中/);
    assert.equal(await failure.page.isEnabled('#sp-connect'), true);
    assert.equal(await failure.page.evaluate(() => window.__nativeSerialCalls), 0);
    console.log('PASS local: backend open error remains visible without falling back to native serial');
  } finally { await failure.context.close(); }

  const closing = await fixture(browser, base);
  try {
    await closing.page.click('#sp-connect');
    await closing.page.waitForFunction(() => BeatDrumInput.getState().status === 'connected');
    closing.calls.closeFails = true;
    await closing.page.click('#sp-connect');
    await closing.page.waitForFunction(() => BeatDrumInput.getState().status === 'error');
    assert.equal(closing.calls.opens, 1);
    closing.calls.closeFails = false;
    await closing.page.click('#sp-connect');
    await closing.page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
    assert.equal(closing.calls.opens, 1);
    assert.equal(closing.calls.closes, 2);
    console.log('PASS local: failed close retains ownership; next click retries close instead of opening another session');
  } finally { await closing.context.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });
