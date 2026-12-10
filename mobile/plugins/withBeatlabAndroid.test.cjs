const assert = require('node:assert/strict');
const { test } = require('node:test');
const { applyManifest, applyGradleProperties } = require('./withBeatlabAndroid.cjs');

const ATTACHED = 'android.hardware.usb.action.USB_DEVICE_ATTACHED';

function manifest() {
  return {
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      application: [{
        $: { 'android:name': '.MainApplication' },
        activity: [{
          $: { 'android:name': '.MainActivity' },
          'intent-filter': [{ action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }], category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }] }],
        }],
      }],
    },
  };
}

test('the manifest gets USB host, the attach filter and the loopback network rule', () => {
  const result = applyManifest(manifest()).manifest;
  assert.deepEqual(result['uses-feature'], [{ $: { 'android:name': 'android.hardware.usb.host', 'android:required': 'false' } }]);
  const application = result.application[0];
  assert.equal(application.$['android:networkSecurityConfig'], '@xml/beatlab_network_security');
  const activity = application.activity[0];
  assert.equal(activity['intent-filter'].length, 2);
  assert.deepEqual(activity['intent-filter'][1], { action: [{ $: { 'android:name': ATTACHED } }] });
  assert.deepEqual(activity['meta-data'], [{ $: { 'android:name': ATTACHED, 'android:resource': '@xml/beatlab_usb_devices' } }]);
  // the launcher entry is untouched
  assert.equal(activity['intent-filter'][0].action[0].$['android:name'], 'android.intent.action.MAIN');
});

test('running the plugin twice changes nothing more', () => {
  const once = applyManifest(manifest());
  const twice = applyManifest(JSON.parse(JSON.stringify(once)));
  assert.deepEqual(twice, once);
});

test('only 64-bit ARM is built, replacing the template value', () => {
  const properties = [
    { type: 'comment', value: 'x' },
    { type: 'property', key: 'reactNativeArchitectures', value: 'armeabi-v7a,arm64-v8a,x86,x86_64' },
    { type: 'property', key: 'newArchEnabled', value: 'true' },
  ];
  const result = applyGradleProperties(properties);
  assert.equal(result.filter((item) => item.key === 'reactNativeArchitectures').length, 1);
  assert.equal(result.find((item) => item.key === 'reactNativeArchitectures').value, 'arm64-v8a');
  assert.equal(result.find((item) => item.key === 'newArchEnabled').value, 'true');
  assert.deepEqual(applyGradleProperties([]), [{ type: 'property', key: 'reactNativeArchitectures', value: 'arm64-v8a' }]);
});
