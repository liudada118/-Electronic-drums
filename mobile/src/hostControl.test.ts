import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { WebChannel, hostScript, parseHostCommand, type HostState } from './hostControl.ts';

const command = (extra: Record<string, unknown>) => JSON.stringify({ type: 'host.command', version: 1, requestId: 'r1', ...extra });
const settingsOf = (raw: string) => {
  const parsed = parseHostCommand(raw);
  assert.equal(parsed.action, 'configure');
  return parsed.action === 'configure' ? parsed.settings : null;
};

test('simple actions pass through with nothing extra', () => {
  for (const action of ['refresh', 'search', 'disconnect', 'test', 'exit']) {
    assert.deepEqual(parseHostCommand(command({ action, injected: 'x' })), { type: 'host.command', version: 1, requestId: 'r1', action });
  }
});

test('connect needs a whole baud rate in range and a sane device id', () => {
  assert.deepEqual(parseHostCommand(command({ action: 'connect', baudRate: 1000000, deviceId: '/dev/bus/usb/001/002' })),
    { type: 'host.command', version: 1, requestId: 'r1', action: 'connect', baudRate: 1000000, deviceId: '/dev/bus/usb/001/002' });
  assert.deepEqual(parseHostCommand(command({ action: 'connect', baudRate: 115200 })),
    { type: 'host.command', version: 1, requestId: 'r1', action: 'connect', baudRate: 115200 });
  for (const baudRate of [9600, 1000001, 921600.5, '1000000', null, undefined]) {
    assert.throws(() => parseHostCommand(command({ action: 'connect', baudRate })), /波特率/);
  }
  for (const deviceId of ['', '   ', 5, 'x'.repeat(257)]) {
    assert.throws(() => parseHostCommand(command({ action: 'connect', baudRate: 1000000, deviceId })), /设备标识/);
  }
});

test('configure keeps only known, valid settings', () => {
  const zonePads = ['ride', 'tomHi', 'crash', 'off', 'snare', 'tomLo', 'kick', 'hat'];
  const settings = { kit: 'electronic', volume: 0.5, zonePads, sensitivity: 0.8, retriggerMs: 60, noiseFloor: 12, frameMode: 'suffix', monitor: true, instrument: 'piano' };
  // an unknown field is dropped, and so is the block layout of the four-pad version
  assert.deepEqual(settingsOf(command({ action: 'configure', settings: { ...settings, unknown: 1, layout: 'quad' } })), settings);
  for (const frameMode of ['auto', 'prefix', 'suffix']) assert.deepEqual(settingsOf(command({ action: 'configure', settings: { frameMode } })), { frameMode });
  for (const instrument of ['drum', 'piano']) assert.deepEqual(settingsOf(command({ action: 'configure', settings: { instrument } })), { instrument });
  assert.deepEqual(settingsOf(command({ action: 'configure', settings: {} })), {});
  for (const noiseFloor of [0, 255]) assert.deepEqual(settingsOf(command({ action: 'configure', settings: { noiseFloor } })), { noiseFloor });
  for (const noiseFloor of [-1, 256, 7.5, '8', null]) assert.throws(() => parseHostCommand(command({ action: 'configure', settings: { noiseFloor } })), /底噪/);
  const bad: Record<string, unknown>[] = [
    { kit: 'jazz' }, { volume: 1.5 }, { volume: '0.5' }, { zonePads: ['kick', 'snare', 'hat', 'tomMid'] },
    { zonePads: [...zonePads, 'kick'] }, { zonePads: [...zonePads.slice(0, 7), 'tom'] }, { zonePads: [...zonePads.slice(0, 7), 'gong'] }, { zonePads: 'kick' },
    { frameMode: 'middle' }, { frameMode: 1 }, { sensitivity: -0.1 }, { retriggerMs: 5 }, { monitor: 'yes' },
  ];
  for (const settings of bad) assert.throws(() => parseHostCommand(command({ action: 'configure', settings })));
  for (const instrument of ['guitar', 'Piano', 1, null, true]) assert.throws(() => parseHostCommand(command({ action: 'configure', settings: { instrument } })), /乐器/);
  for (const settings of [null, [], 'x', undefined]) assert.throws(() => parseHostCommand(command({ action: 'configure', settings })), /鼓设置/);
});

test('anything else is refused', () => {
  assert.throws(() => parseHostCommand('x'.repeat(2049)), /过长/);
  assert.throws(() => parseHostCommand('not json'));
  assert.throws(() => parseHostCommand('[]'), /格式无效/);
  assert.throws(() => parseHostCommand('null'), /格式无效/);
  assert.throws(() => parseHostCommand(JSON.stringify({ type: 'usb.command', version: 1, requestId: 'r', action: 'refresh' })), /不支持此页面命令/);
  assert.throws(() => parseHostCommand(JSON.stringify({ type: 'host.command', version: 2, requestId: 'r', action: 'refresh' })), /不支持此页面命令/);
  assert.throws(() => parseHostCommand(JSON.stringify({ type: 'host.command', version: 1, action: 'refresh' })), /请求标识/);
  assert.throws(() => parseHostCommand(command({ requestId: 'x'.repeat(81), action: 'refresh' })), /请求标识/);
  assert.throws(() => parseHostCommand(command({ action: 'format-disk' })), /不支持此操作/);
  assert.throws(() => parseHostCommand(command({})), /不支持此操作/);
});

const state: HostState = {
  available: true, status: 'connected', message: '', devices: [{ id: 'd1', name: 'USB Serial', vendorId: 6790, productId: 29987, hasPermission: true }],
  deviceId: 'd1', connectionId: 'c1', baudRate: 1000000, nativeSound: true, transport: 'usb',
};

test('messages reach the page as data, whatever they contain', () => {
  const separators = String.fromCharCode(0x2028, 0x2029);
  const message = `</script><script>alert(1)</script>${separators}"\\`;
  const script = hostScript({ type: 'host.state', version: 1, ...state, message });
  assert.ok(script.startsWith('window.BeatLabHost&&window.BeatLabHost.receive('));
  assert.ok(script.endsWith(');true;'));
  assert.ok(!script.includes('</script>'));
  assert.ok(!script.includes(separators[0]) && !script.includes(separators[1]));
  let received: unknown;
  new Function('window', script)({ BeatLabHost: { receive: (value: unknown) => { received = value; } } });
  assert.deepEqual(received, { type: 'host.state', version: 1, ...state, message });
  // without the page object the script does nothing and does not throw
  new Function('window', script)({});
});

test('the surface description travels as its own message', () => {
  const surface = { rows: 22, cols: 32, pads: ['crash', 'tomHi', 'ride', 'snare', 'tomMid', 'hat', 'kick', 'tomLo'] as const, zoneOfCell: [0, -1, 7], rawIndex: [21, 53, 1002] };
  let received: unknown;
  const script = hostScript({ type: 'host.surface', version: 1, ...surface, pads: [...surface.pads], zonePads: [...surface.pads] });
  new Function('window', script)({ BeatLabHost: { receive: (value: unknown) => { received = value; } } });
  assert.deepEqual(received, { type: 'host.surface', version: 1, ...surface, zonePads: surface.pads });
});

test('a page that is not ready misses messages instead of getting them late', () => {
  const sent: string[] = [];
  const channel = new WebChannel((script) => { sent.push(script); });
  assert.equal(channel.post({ type: 'drum.hit', version: 1, pad: 'kick' }), false);
  assert.equal(sent.length, 0);
  channel.setReady(true);
  assert.equal(channel.isReady, true);
  assert.equal(channel.post({ type: 'drum.hit', version: 1, pad: 'snare' }), true);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].includes('"pad":"snare"') && !sent[0].includes('kick'));
  channel.setReady(false);
  assert.equal(channel.post({ type: 'host.back', version: 1 }), false);
  assert.equal(sent.length, 1);
});

test('a load-start report from the WebView never marks the page as not ready', () => {
  // On Android react-native-webview also reports a load start when the page only changes its
  // address (history.replaceState, as the library tabs do). Resetting the channel on it cut the
  // page off from every hit and every state change until the app was restarted.
  const source = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const view = source.slice(source.lastIndexOf('<WebView'));
  assert.ok(view.includes('onMessage={handleMessage}'), 'the WebView was not found in App.tsx');
  assert.ok(!/onLoad(Start|ingStart)\s*=/.test(view), 'App.tsx reacts to onLoadStart again');
  // the page becomes ready through its own web.ready message, and only there
  assert.equal(source.split('channel.setReady(true)').length - 1, 1);
  assert.ok(/type === 'web\.ready'[^\n]*\n\s*channel\.setReady\(true\)/.test(source), 'web.ready no longer makes the page ready');
});
