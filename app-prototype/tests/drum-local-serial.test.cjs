'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'drum-local-serial.js'), 'utf8');
const PORT = { path: 'COM15', label: 'USB-SERIAL CH340 (COM15)', usbVendorId: 0x1a86, usbProductId: 0x7523 };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const deferred = () => { let resolve, reject; const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; }); return { promise, resolve, reject }; };
const tick = () => new Promise((resolve) => setImmediate(resolve));

function harness(route, options = {}) {
  const storage = new Map(Object.entries(options.storage || {}));
  const calls = [];
  const window = {
    location: { protocol: 'http:', hostname: '127.0.0.1', ...(options.location || {}) },
    ReactNativeWebView: options.native,
    localStorage: { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    fetch: async (url, init) => { calls.push({ url, init }); return route(url, init, calls); },
  };
  vm.runInNewContext(source, { window, ReadableStream, AbortController, Uint8Array, setTimeout, clearTimeout, Map, Set, Error, TypeError });
  return { api: window.BeatLocalSerial, calls, storage };
}

function baseRoute(extra) {
  return (url, init) => {
    if (url === '/api/drum/ports') return json({ available: true, ports: [PORT] });
    if (url === '/api/drum/open') return json({ session: 'owned-session' });
    if (url === '/api/drum/close') return json({ closed: true });
    return extra(url, init);
  };
}

test('local mode is restricted to HTTP loopback pages outside the native app', async () => {
  for (const options of [{ location: { hostname: 'example.com' } }, { location: { protocol: 'https:' } }, { location: { protocol: 'file:' } }, { native: {} }]) {
    const env = harness(() => { throw new Error('must not fetch'); }, options);
    assert.equal(env.api.supported, false);
    await assert.rejects(env.api.listPorts(), { name: 'NotSupportedError' });
    assert.equal((await env.api.getPorts()).length, 0);
    assert.equal(env.calls.length, 0);
  }
  assert.equal(harness(() => {}, { location: { hostname: 'localhost' } }).api.supported, true);
});

test('port choice requires an explicit or unique path; wrappers are cached and metadata is usable', async () => {
  const env = harness(() => json({ available: true, ports: [PORT, { path: 'COM16', label: 'Second' }] }));
  await assert.rejects(env.api.requestPort(), { name: 'NotFoundError' });
  await assert.rejects(env.api.requestPort({ path: 'COM99' }), { name: 'NotFoundError' });
  const one = await env.api.requestPort({ path: 'COM15' });
  const two = await env.api.requestPort({ path: 'COM15' });
  assert.equal(one, two);
  assert.equal(one.path, 'COM15');
  assert.equal(one.label, PORT.label);
  assert.equal(one.getInfo().usbVendorId, 0x1a86);
  assert.equal((await env.api.getPorts()).length, 0);
  assert.equal(env.calls.every((call) => call.init.mode === 'same-origin' && call.url.startsWith('/api/drum/')), true);
});

test('only the last successfully opened remembered path is returned when still present', async () => {
  let present = [PORT];
  const env = harness((url) => url === '/api/drum/ports' ? json({ available: true, ports: present }) : json({ session: 'remembered' }));
  const port = await env.api.requestPort();
  assert.equal(env.storage.has('beatlab-local-port'), false);
  await port.open({ baudRate: 1000000 });
  assert.deepEqual(JSON.parse(env.calls.find(call => call.url.endsWith('/open')).init.body), { port: 'COM15', baudRate: 1000000 });
  assert.equal(port.isOpen, true);
  assert.equal(env.storage.get('beatlab-local-port'), 'COM15');
  assert.equal((await env.api.getPorts())[0], port);
  present = [{ path: 'COM16' }];
  assert.equal((await env.api.getPorts()).length, 0);
});

test('backend open failure is surfaced and never remembers a port or creates a read stream', async () => {
  const env = harness((url) => url.endsWith('/ports') ? json({ available: true, ports: [PORT] }) : json({ message: '串口正被另一个程序占用' }, 409));
  const port = await env.api.requestPort();
  await assert.rejects(port.open({ baudRate: 1000000 }), /另一个程序占用/);
  assert.equal(port.readable, null);
  assert.equal(env.storage.has('beatlab-local-port'), false);
  assert.equal(env.calls.filter((call) => call.url.startsWith('/api/drum/read')).length, 0);
});

test('binary chunks arrive unchanged and pending reads use one long poll at a time', async () => {
  const pending = [];
  let inFlight = 0, maxInFlight = 0;
  const env = harness(baseRoute(() => {
    const item = deferred();
    pending.push(item);
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    return item.promise.finally(() => { inFlight -= 1; });
  }));
  const port = await env.api.requestPort();
  await port.open({ baudRate: 1000000 });
  assert.equal(pending.length, 0, 'opening does not start reads before a reader requests bytes');
  const reader = port.readable.getReader();
  const first = reader.read();
  const second = reader.read();
  await tick();
  assert.equal(pending.length, 1);
  pending[0].resolve(new Response(Uint8Array.from([0xaa, 0x55, 0, 255])));
  assert.deepEqual(Array.from((await first).value), [0xaa, 0x55, 0, 255]);
  await tick();
  assert.equal(pending.length, 2);
  pending[1].resolve(new Response(Uint8Array.from([17, 18])));
  assert.deepEqual(Array.from((await second).value), [17, 18]);
  assert.equal(maxInFlight, 1);
  await reader.cancel();
  reader.releaseLock();
  await port.close();
});

test('reader cancellation aborts its pending request; close honors the reader lock and token', async () => {
  let signal;
  const env = harness(baseRoute((url, init) => new Promise((resolve, reject) => {
    signal = init.signal;
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  })));
  const port = await env.api.requestPort();
  await port.open({ baudRate: 1000000 });
  const reader = port.readable.getReader();
  const read = reader.read();
  await tick();
  await assert.rejects(port.close(), { name: 'InvalidStateError' });
  assert.equal(env.calls.filter((call) => call.url.endsWith('/close')).length, 0);
  await reader.cancel();
  assert.equal(signal.aborted, true);
  assert.equal((await read).done, true);
  reader.releaseLock();
  await port.close();
  assert.deepEqual(JSON.parse(env.calls.find((call) => call.url.endsWith('/close')).init.body), { session: 'owned-session' });
});

test('a failed close retains ownership for retry and prevents opening over it', async () => {
  let attempts = 0;
  const env = harness((url) => {
    if (url.endsWith('/ports')) return json({ available: true, ports: [PORT] });
    if (url.endsWith('/open')) return json({ session: 'keep-this-token' });
    attempts += 1;
    return attempts === 1 ? json({ message: '关闭暂时失败' }, 503) : json({ closed: true });
  });
  const port = await env.api.requestPort();
  await port.open({ baudRate: 1000000 });
  await assert.rejects(port.close(), /关闭暂时失败/);
  await assert.rejects(port.open({ baudRate: 1000000 }), { name: 'InvalidStateError' });
  await port.close();
  const closes = env.calls.filter((call) => call.url.endsWith('/close'));
  assert.equal(closes.length, 2);
  assert.equal(JSON.parse(closes[0].init.body).session, JSON.parse(closes[1].init.body).session);
  await port.open({ baudRate: 1000000 });
});

test('fatal 410 read errors error the stream once and preserve the backend message', async () => {
  let reads = 0;
  const env = harness(baseRoute(() => { reads += 1; return json({ message: '串口连接已经失效', code: 'session_invalid' }, 410); }));
  const port = await env.api.requestPort();
  await port.open({ baudRate: 1000000 });
  const reader = port.readable.getReader();
  await assert.rejects(reader.read(), /连接已经失效/);
  assert.equal(port.readable, null);
  reader.releaseLock();
  await tick();
  assert.equal(reads, 1);
  await port.close();
});

test('an empty response waits before polling again and its wait can be cancelled', async () => {
  let reads = 0;
  const env = harness(baseRoute(() => { reads += 1; return new Response(null, { status: 204 }); }));
  const port = await env.api.requestPort();
  await port.open({ baudRate: 1000000 });
  const reader = port.readable.getReader();
  const read = reader.read();
  await tick();
  await tick();
  assert.equal(reads, 1, 'an immediately empty backend response must not create a tight poll loop');
  await reader.cancel();
  assert.equal((await read).done, true);
  reader.releaseLock();
  await port.close();
});

test('only an explicit expired-session 410 acknowledges closure', async () => {
  let closeCode = 'other_problem';
  const env = harness((url) => {
    if (url.endsWith('/ports')) return json({ available: true, ports: [PORT] });
    if (url.endsWith('/open')) return json({ session: 'expiring-token' });
    return json({ code: closeCode, message: '会话不存在' }, 410);
  });
  const port = await env.api.requestPort();
  await port.open({ baudRate: 1000000 });
  await assert.rejects(port.close(), /会话不存在/);
  closeCode = 'session_invalid';
  await port.close();
  await port.open({ baudRate: 1000000 });
});

test('unavailable backend reports its supplied message', async () => {
  const env = harness(() => json({ available: false, ports: [], error: '本机未安装串口组件' }));
  await assert.rejects(env.api.listPorts(), /未安装串口组件/);
});
