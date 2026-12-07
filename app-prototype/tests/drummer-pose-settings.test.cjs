'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'drummer-pose-settings.js'), 'utf8');

function openPage(storage) {
  const window = { localStorage: storage };
  vm.runInNewContext(source, { window });
  return window.DrumPose;
}

test('starts at the existing mirrored grip and each hand can be edited independently', () => {
  const api = openPage();
  const profile = api.defaults();
  assert.deepEqual({ ...profile.body }, { lean: 0, seatHeight: 0 });
  assert.deepEqual({ ...profile.L }, {
    upperRaise: 11, upperOut: 18, elbow: 32, foreLift: -2, foreIn: 0,
    wrist: 19, wristLow: 0, wristSide: 3, roll: -45, curl: 100, stickYaw: 59, stickPitch: 40, grip: 10,
  });
  assert.deepEqual(profile.L, profile.R);
  profile.L.wrist = -30;
  assert.equal(profile.R.wrist, 19);
  assert.equal(api.defaults().L.wrist, 19);
});

test('recovers partial or damaged profiles field by field and limits every joint to its range', () => {
  const api = openPage();
  const profile = api.sanitize({
    body: { lean: 60, seatHeight: 2.8 },
    L: { elbow: -300, grip: null, wrist: 'bad', roll: Infinity, extra: 777 },
    R: { stickYaw: -127, stickPitch: 100 },
  });
  assert.deepEqual({ ...profile.body }, { lean: 20, seatHeight: 3 });
  assert.deepEqual({ ...profile.L }, {
    upperRaise: 11, upperOut: 18, elbow: -75, foreLift: -2, foreIn: 0,
    wrist: 19, wristLow: 0, wristSide: 3, roll: -45, curl: 100, stickYaw: 59, stickPitch: 40, grip: 10,
  });
  assert.equal(profile.R.stickYaw, -127);
  assert.equal(profile.R.stickPitch, 80);
});

test('separate pages share only saved profiles, with separate storage for each model', () => {
  const records = new Map();
  const storage = { getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) };
  const editor = openPage(storage);
  const player = openPage(storage);
  const draft = editor.load('male');
  draft.L.wrist = -37;
  assert.equal(player.load('male').L.wrist, 19);
  editor.save('male', draft);
  assert.equal(player.load('male').L.wrist, -37);
  assert.equal(player.load('female').L.wrist, 19);
  editor.save('female', { R: { grip: 400 } });
  assert.equal(player.load('female').R.grip, 25);
  assert.equal(player.load('male').R.grip, 10);
  records.set(editor.storageKey('male'), '{broken json');
  assert.equal(player.load('male').L.wrist, 19);
});

test('blocked reads start from defaults while blocked writes report the failure to the editor', () => {
  const fail = () => { throw new Error('storage blocked'); };
  const api = openPage({ getItem: fail, setItem: fail });
  assert.deepEqual(api.load('male'), api.defaults());
  assert.throws(() => api.save('male', api.defaults()), /storage blocked/);
});
