import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDevices } from './dev.mjs';

test('only phones that are ready are taken from the adb list', () => {
  const text = [
    'List of devices attached',
    '192.168.0.81:45385\tdevice',
    'adb-10AF9K1RDA006G2-uNnoKz._adb-tls-connect._tcp\tdevice',
    'R58M12345\tunauthorized',
    'emulator-5554\toffline',
    '',
  ].join('\r\n');
  assert.deepEqual(parseDevices(text), ['192.168.0.81:45385', 'adb-10AF9K1RDA006G2-uNnoKz._adb-tls-connect._tcp']);
});

test('the long form of the list and an empty list are understood', () => {
  assert.deepEqual(parseDevices('List of devices attached\n10AF9K1RDA006G2         device product:PD2454 model:V2454A device:PD2454 transport_id:7\n\n'), ['10AF9K1RDA006G2']);
  assert.deepEqual(parseDevices('List of devices attached\n\n'), []);
  assert.deepEqual(parseDevices('* daemon not running; starting now at tcp:5037\n* daemon started successfully\nList of devices attached\n'), []);
  assert.deepEqual(parseDevices(''), []);
});
