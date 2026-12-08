const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'drum-input.js'), 'utf8');
const turn = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function portFixture({ openGate, closeGate, closeFailures = 0 } = {}) {
  const events = [], read = deferred();
  let opened = false, opens = 0, closes = 0;
  const reader = {
    read() { events.push('read'); return read.promise; },
    cancel() { events.push('cancel'); read.resolve({ done: true }); return Promise.resolve(); },
    releaseLock() { events.push('release'); },
  };
  const stream = { getReader() { events.push('reader'); return reader; } };
  const port = {
    get readable() { return opened ? stream : null; },
    get writable() { return opened ? {} : null; },
    async open() {
      opens++; events.push('open:start');
      if (openGate) await openGate.promise;
      opened = true; events.push('open:done');
    },
    async close() {
      closes++; events.push('close:start');
      if (closeGate) await closeGate.promise;
      if (closeFailures-- > 0) throw new Error('device still open');
      opened = false; events.push('close:done');
    },
  };
  return { port, events, read, get opened() { return opened; }, get opens() { return opens; }, get closes() { return closes; } };
}

function app({ requestPort = async () => { throw Object.assign(new Error('chooser cancelled'), { name: 'NotFoundError' }); }, getPorts = async () => [], autoConnect = false } = {}) {
  const pipeline = { layout: { name: 'drum' }, stats: { frames: 0, bytes: 0 }, levels: new Uint8Array(8), reset() {}, configure() {}, push() {} };
  const serial = { requestPort, getPorts, addEventListener() {} };
  const context = {
    window: { BeatSensor: { DEFAULTS: {}, COLS: 32, ROWS: 22, ZONE_PADS: Array(8).fill('kick'), createPipeline: () => pipeline }, addEventListener() {} },
    document: { documentElement: { dataset: {} }, querySelector: () => null, addEventListener() {} },
    navigator: { serial },
    localStorage: { getItem: () => JSON.stringify({ autoConnect }), setItem() {} },
    performance: { now: () => 1 },
    setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {},
  };
  vm.runInNewContext(source, context, { filename: 'drum-input.js' });
  return context.window.BeatDrumInput;
}

test('disconnect invalidates a pending chooser and does not open its late selection', async () => {
  const chooser = deferred(), selected = portFixture(), other = portFixture();
  const api = app({ requestPort: () => chooser.promise });
  const connecting = api.connect();
  const closing = api.disconnect();
  assert.equal(api.disconnect(), closing, 'repeated disconnect shares the closing barrier');
  await api.connect(other.port);
  assert.equal(other.opens, 0, 'a new connection cannot overtake the chooser cleanup');
  chooser.resolve(selected.port);
  await Promise.all([connecting, closing]);
  assert.equal(selected.opens, 0);
  assert.equal(api.getState().status, 'idle');
});

test('disconnect waits for an in-flight open and closes its late success once', async () => {
  const openGate = deferred(), selected = portFixture({ openGate }), other = portFixture();
  const api = app();
  const connecting = api.connect(selected.port);
  const closing = api.disconnect();
  await api.connect(other.port);
  assert.equal(api.getState().status, 'closing');
  assert.equal(other.opens, 0);
  assert.equal(selected.closes, 0);
  openGate.resolve();
  await Promise.all([connecting, closing]);
  assert.equal(selected.closes, 1);
  assert.equal(selected.opened, false);
  assert.equal(selected.events.includes('reader'), false, 'cancelled open never starts reading');
  assert.equal(api.getState().status, 'idle');
});

test('normal shutdown cancels, releases the reader, then closes before allowing another open', async () => {
  const closeGate = deferred(), selected = portFixture({ closeGate }), other = portFixture();
  const api = app();
  await api.connect(selected.port);
  const closing = api.disconnect();
  assert.equal(api.disconnect(), closing);
  await turn();
  await api.connect(other.port);
  assert.equal(other.opens, 0);
  assert.ok(selected.events.indexOf('cancel') < selected.events.indexOf('release'));
  assert.ok(selected.events.indexOf('release') < selected.events.indexOf('close:start'));
  closeGate.resolve();
  await closing;
  await api.connect(other.port);
  assert.equal(other.opens, 1);
  await api.disconnect();
});

test('an unresolved close failure retains ownership and supports explicit retry', async () => {
  const selected = portFixture({ closeFailures: 1 }), other = portFixture();
  const api = app();
  await api.connect(selected.port);
  await api.disconnect();
  assert.equal(api.getState().status, 'error');
  assert.match(api.getState().message, /尚未关闭/);
  assert.equal(api.statusText(), '断开未完成');
  await api.connect(other.port);
  assert.equal(other.opens, 0);
  await api.disconnect();
  assert.equal(selected.closes, 2);
  assert.equal(api.getState().status, 'idle');
});

test('fatal read cleanup also blocks reconnect when closing the stream fails', async () => {
  const selected = portFixture({ closeFailures: 1 }), other = portFixture();
  const api = app();
  await api.connect(selected.port);
  selected.read.reject(new Error('device read failed'));
  await turn();
  assert.equal(selected.closes, 1);
  assert.equal(api.statusText(), '断开未完成');
  await api.connect(other.port);
  assert.equal(other.opens, 0);
  await api.disconnect();
  assert.equal(selected.opened, false);
});

test('automatic enumeration cannot override a newer manual disconnect', async () => {
  const enumeration = deferred(), selected = portFixture();
  const api = app({ autoConnect: true, getPorts: () => enumeration.promise });
  await api.disconnect();
  enumeration.resolve([selected.port]);
  await turn();
  assert.equal(selected.opens, 0);
  assert.equal(api.getState().status, 'idle');
});

test('automatic enumeration cannot override a newer explicit connection', async () => {
  const enumeration = deferred(), stale = portFixture(), chosen = portFixture();
  const api = app({ autoConnect: true, getPorts: () => enumeration.promise });
  await api.connect(chosen.port);
  enumeration.resolve([stale.port]);
  await turn();
  assert.equal(stale.opens, 0);
  assert.equal(chosen.opens, 1);
  await api.disconnect();
});

test('a single authorized port still connects automatically when the intent is current', async () => {
  const selected = portFixture();
  const api = app({ autoConnect: true, getPorts: async () => [selected.port] });
  await turn();
  assert.equal(selected.opens, 1);
  assert.equal(api.getState().status, 'connected');
  await api.disconnect();
});
