// BeatBluetooth without a browser: the M2P2 decoder on the documented sample, and the client against
// a fake Web Bluetooth device. Run: node --test tests/bluetooth-m2p2.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { M2P2Parser, crc32IEEE, createClient, SERVICE_UUID, NOTIFY_UUID } = require('../drum-bluetooth.js');

const UART = [0xaa, 0x55, 0x03, 0x99];
const SAMPLE_HEADER = [0x4d, 0x32, 0x50, 0x32, 0x01, 0x00, 0x15, 0x00, 0x01, 0x00, 0x00, 0x00, 0xcd, 0x38, 0x29, 0x8c];
const SAMPLE_PAYLOAD = [0x03, 0xaa, 0x55, 0x03, 0x99, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00];

function literalPayload(bytes) {
  const out = [];
  for (let at = 0; at < bytes.length; at += 128) out.push(...[Math.min(128, bytes.length - at) - 1, ...bytes.slice(at, at + 128)]);
  return out;
}

function record(uart, { seq = 1, crc = crc32IEEE(Uint8Array.from(uart)), code = 1, reserved = 0, payload = null } = {}) {
  const body = payload || literalPayload(uart);
  const header = new Uint8Array(16);
  header.set([0x4d, 0x32, 0x50, 0x32, code, reserved], 0);
  new DataView(header.buffer).setUint16(6, body.length, true);
  new DataView(header.buffer).setUint32(8, seq, true);
  new DataView(header.buffer).setUint32(12, crc, true);
  return Uint8Array.from([...header, ...body]);
}

function frame8(pressure = new Array(1024).fill(0), attitude = []) {
  return [...UART, ...pressure, ...attitude];
}

function collect() {
  const frames = [];
  const parser = new M2P2Parser(frame => frames.push(frame));
  return { frames, parser };
}

test('the documented all-zero sample decodes: 1028 bytes, 1024 zeros, CRC 8C2938CD', () => {
  const { frames, parser } = collect();
  parser.push(Uint8Array.from([...SAMPLE_HEADER, ...SAMPLE_PAYLOAD]));
  assert.equal(frames.length, 1);
  const frame = frames[0];
  assert.equal(frame.sequence, 1);
  assert.equal(frame.bytesPerPoint, 1);
  assert.equal(frame.uartFrame.length, 1028);
  assert.deepEqual([...frame.uartFrame.slice(0, 4)], UART);
  assert.equal(frame.pressure.length, 1024);
  assert.ok(frame.pressure.every(value => value === 0));
  assert.equal(frame.attitude.length, 0);
  assert.equal(crc32IEEE(frame.uartFrame), 0x8c2938cd);
  assert.equal(parser.frames, 1);
  assert.equal(parser.invalidFrames, 0);
});

test('0x80 repeats once and 0xFF repeats 128 times', () => {
  const once = [0x80, 0x00];                       // 1024 single-zero repeats
  const payload = [...literalPayload(UART), ...Array.from({ length: 1024 }, () => once).flat()];
  assert.equal(payload.length, 5 + 2048);
  const { frames, parser } = collect();
  parser.push(record(frame8(), { payload }));
  assert.equal(parser.invalidFrames, 0);
  assert.equal(frames.length, 1);
  assert.ok(frames[0].pressure.every(value => value === 0));
});

test('literal runs carry arbitrary pressure', () => {
  const pressure = new Array(1024).fill(0xab);
  const { frames } = collect();
  const parser = new M2P2Parser(frame => frames.push(frame));
  parser.push(record(frame8(pressure)));
  assert.equal(frames.length, 1);
  assert.ok(frames[0].pressure.every(value => value === 0xab));
});

test('a wrong CRC is rejected and counted', () => {
  const { frames, parser } = collect();
  parser.push(record(frame8(), { crc: 0x12345678 }));
  assert.equal(frames.length, 0);
  assert.equal(parser.crcErrors, 1);
  assert.equal(parser.invalidFrames, 1);
});

test('garbage before a record is dropped and the record still decodes', () => {
  const { frames, parser } = collect();
  parser.push(Uint8Array.from([0x00, 0x11, 0x22, ...record(frame8())]));
  assert.equal(frames.length, 1);
  assert.equal(parser.droppedBytes, 3);
});

test('a record split over two notifications is decoded once, at the end', () => {
  const { frames, parser } = collect();
  const bytes = record(frame8());
  parser.push(bytes.slice(0, 20));
  assert.equal(frames.length, 0);
  assert.ok(parser.buffered() > 0);
  parser.push(bytes.slice(20));
  assert.equal(frames.length, 1);
});

test('16-bit pressure decodes and says so; attitude tails of 16, 36 and 52 bytes are accepted', () => {
  for (const tail of [0, 16, 36, 52]) {
    const wide = [...UART];
    for (let point = 0; point < 1024; point += 1) wide.push(0x34, 0x12);
    wide.push(...new Array(tail).fill(0x5a));
    const frames = [];
    const parser = new M2P2Parser(frame => frames.push(frame));
    parser.push(record(wide));
    assert.equal(frames.length, 1, 'tail ' + tail);
    assert.equal(frames[0].bytesPerPoint, 2);
    assert.equal(frames[0].pressure[0], 0x1234);
    assert.equal(frames[0].attitude.length, tail);
    assert.equal(frames[0].uartFrame.length, 4 + 2048 + tail);
  }
  for (const tail of [16, 36, 52]) {
    const frames = [];
    const parser = new M2P2Parser(frame => frames.push(frame));
    parser.push(record(frame8(new Array(1024).fill(0), new Array(tail).fill(0x33))));
    assert.equal(frames.length, 1, '8-bit tail ' + tail);
    assert.equal(frames[0].bytesPerPoint, 1);
    assert.equal(frames[0].attitude.length, tail);
    assert.equal(frames[0].uartFrame.length, 1028 + tail);
  }
});

test('an unknown record code is rejected as a format error', () => {
  const { frames, parser } = collect();
  parser.push(record(frame8(), { code: 2 }));
  assert.equal(frames.length, 0);
  assert.equal(parser.formatErrors, 1);
});

// ---------- the client against a fake Web Bluetooth ----------

function fakeBluetooth() {
  const listeners = new Set();
  const state = { started: 0, stopped: 0, disconnected: 0 };
  const notify = {
    uuid: NOTIFY_UUID, properties: { notify: true }, value: null,
    addEventListener(type, fn) { if (type === 'characteristicvaluechanged') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'characteristicvaluechanged') listeners.delete(fn); },
    async startNotifications() { state.started += 1; return this; },
    async stopNotifications() { state.stopped += 1; return this; },
  };
  const service = {
    uuid: SERVICE_UUID,
    async getCharacteristic(uuid) { assert.equal(uuid, NOTIFY_UUID); return notify; },
  };
  const gatt = {
    connected: true,
    async connect() { return this; },
    disconnect() { state.disconnected += 1; },
    async getPrimaryService(uuid) { assert.equal(uuid, SERVICE_UUID); return service; },
  };
  const device = { name: 'test-drum', gatt, addEventListener() {}, removeEventListener() {} };
  const environment = {
    secure: true,
    bluetooth: {
      async requestDevice(options) {
        assert.deepEqual(options, { acceptAllDevices: true, optionalServices: [SERVICE_UUID] });
        return device;
      },
    },
  };
  function emit(bytes) {
    const copy = Uint8Array.from(bytes);
    notify.value = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
    for (const fn of listeners) fn({ target: notify });
  }
  return { environment, emit, notify, state, listeners };
}

test('client: connect subscribes, notifications become 8-bit UART frames without the tail, 16-bit is flagged', async () => {
  const fake = fakeBluetooth();
  const got = [];
  const sixteen = [];
  const client = createClient(fake.environment, {
    onBytes: (bytes, at) => got.push({ bytes, at }),
    onSixteenBit: frame => sixteen.push(frame),
  });
  const info = await client.connect();
  assert.deepEqual(info, { name: 'test-drum', serviceUuid: SERVICE_UUID, notifyUuid: NOTIFY_UUID });
  assert.equal(fake.state.started, 1);

  const tail = new Array(52).fill(0x5a);
  fake.emit(record(frame8(new Array(1024).fill(7), tail)));
  assert.equal(got.length, 1);
  assert.equal(got[0].bytes.length, 1028);
  assert.deepEqual([...got[0].bytes.slice(0, 4)], UART);
  assert.ok(got[0].bytes.slice(4).every(value => value === 7));
  assert.equal(typeof got[0].at, 'number');

  const wide = [...UART];
  for (let point = 0; point < 1024; point += 1) wide.push(0x34, 0x12);
  fake.emit(record(wide));
  assert.equal(sixteen.length, 1);
  assert.equal(sixteen[0].bytesPerPoint, 2);
  assert.equal(got.length, 1, '16-bit records are not handed to the 8-bit engine');

  const stats = client.stats();
  assert.equal(stats.frames, 2);
  assert.equal(stats.lastBytesPerPoint, 2);

  await client.disconnect();
  assert.equal(fake.state.stopped, 1);
  assert.equal(fake.state.disconnected, 1);
  assert.equal(fake.listeners.size, 0);
  assert.equal(client.connected, false);
});

test('client: cancelling the chooser returns null and leaves nothing subscribed', async () => {
  const environment = {
    secure: true,
    bluetooth: {
      async requestDevice() {
        const error = new Error('User cancelled the requestDevice() chooser.');
        error.name = 'NotFoundError';
        throw error;
      },
    },
  };
  const client = createClient(environment, { onBytes: () => {} });
  assert.equal(await client.connect(), null);
  assert.equal(client.connected, false);
});

test('client: no Bluetooth or no secure context rejects with a named error', async () => {
  await assert.rejects(() => createClient({ secure: true, bluetooth: null }, {}).connect(), error => error.code === 'bleUnsupported');
  await assert.rejects(() => createClient({ secure: false, bluetooth: {} }, {}).connect(), error => error.code === 'bleInsecure');
});
