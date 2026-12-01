// Complete browser -> HTTP -> Python worker -> recorded drum bytes regression.
// The Python fixture injects a captured-data device; it never opens a real port.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { withApp, newPage } = require('./lib.cjs');
const APP = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const PORT = process.argv[3] || '8846';
withApp(APP, PORT, async ({ browser, base }) => {
  const app = await newPage(browser);
  try {
    await app.page.addInitScript(() => {
      localStorage.setItem('beatlab-sensor', JSON.stringify({ autoConnect: false }));
      window.__nativeSerialCalls = 0;
      Object.defineProperty(navigator, 'serial', { configurable: true, value: {
        getPorts: async () => [], addEventListener() {},
        requestPort() { window.__nativeSerialCalls++; throw new Error('Native serial must not be used'); },
      } });
    });
    await app.page.goto(base);
    await app.page.evaluate(() => BeatDrumInput.open());
    await app.page.waitForSelector('#sp-port option[value="COM42"]', { state: 'attached' });
    await app.page.click('#sp-connect');
    await app.page.waitForFunction(() => BeatDrumInput.getState().stats.frames > 70);
    const state = await app.page.evaluate(() => BeatDrumInput.getState());
    assert.equal(state.status, 'connected');
    assert.equal(state.stats.bad, 0);
    assert.equal(await app.page.evaluate(() => window.__nativeSerialCalls), 0);
    if (process.env.BEATLAB_PREVIEW) await app.page.screenshot({ path: process.env.BEATLAB_PREVIEW });
    await app.page.click('#sp-connect');
    await app.page.waitForFunction(() => BeatDrumInput.getState().status === 'idle');
    const errors = app.problems.filter(item => !item.includes('/api/drum/read') || !item.includes('ERR_ABORTED'));
    assert.deepEqual(errors, []);
    console.log(`PASS full bridge: real HTTP + Python simulated device, ${state.stats.frames} captured frames, 0 damaged, no browser native serial calls; close confirmed`);
  } finally { await app.context.close(); }
}, { serverFile: 'tests/fixtures/serve_drum_mock.py' }).catch(error => { console.error(error); process.exitCode = 1; });
