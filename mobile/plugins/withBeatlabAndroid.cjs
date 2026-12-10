const { withAndroidManifest, withGradleProperties, AndroidConfig } = require('expo/config-plugins');

const USB_ATTACHED = 'android.hardware.usb.action.USB_DEVICE_ATTACHED';
const USB_HOST = 'android.hardware.usb.host';

/**
 * Manifest entries the drum app needs. Safe to run again on an already patched manifest.
 * - USB host is optional, so the app still installs on devices without it (touch play keeps working).
 * - Plugging in a CH340 offers to open the app, which also grants it the USB permission.
 * - Clear-text HTTP is allowed for the loopback page server only.
 */
function applyManifest(androidManifest) {
  const manifest = androidManifest.manifest;
  manifest['uses-feature'] = manifest['uses-feature'] ?? [];
  if (!manifest['uses-feature'].some((item) => item.$?.['android:name'] === USB_HOST)) {
    manifest['uses-feature'].push({ $: { 'android:name': USB_HOST, 'android:required': 'false' } });
  }
  // Bluetooth LE is optional too: an Android tablet without it still plays by touch.
  if (!manifest['uses-feature'].some((item) => item.$?.['android:name'] === 'android.hardware.bluetooth_le')) {
    manifest['uses-feature'].push({ $: { 'android:name': 'android.hardware.bluetooth_le', 'android:required': 'false' } });
  }

  // The drum reaches the app over BLE (FFF0/FFF1). Android 12 splits the permission in two and the
  // scan no longer implies location; below 12 scanning needed the location permission instead.
  manifest['uses-permission'] = manifest['uses-permission'] ?? [];
  const permission = (name, extra = {}) => {
    if (manifest['uses-permission'].some((item) => item.$?.['android:name'] === name)) return;
    manifest['uses-permission'].push({ $: { 'android:name': name, ...extra } });
  };
  permission('android.permission.BLUETOOTH_SCAN', { 'android:usesPermissionFlags': 'neverForLocation' });
  permission('android.permission.BLUETOOTH_CONNECT');
  permission('android.permission.BLUETOOTH', { 'android:maxSdkVersion': '30' });
  permission('android.permission.BLUETOOTH_ADMIN', { 'android:maxSdkVersion': '30' });
  permission('android.permission.ACCESS_FINE_LOCATION', { 'android:maxSdkVersion': '30' });

  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(androidManifest);
  application.$['android:networkSecurityConfig'] = '@xml/beatlab_network_security';

  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(androidManifest);
  activity['intent-filter'] = activity['intent-filter'] ?? [];
  const hasFilter = activity['intent-filter'].some((filter) =>
    (filter.action ?? []).some((action) => action.$?.['android:name'] === USB_ATTACHED));
  if (!hasFilter) activity['intent-filter'].push({ action: [{ $: { 'android:name': USB_ATTACHED } }] });
  activity['meta-data'] = activity['meta-data'] ?? [];
  if (!activity['meta-data'].some((item) => item.$?.['android:name'] === USB_ATTACHED)) {
    activity['meta-data'].push({ $: { 'android:name': USB_ATTACHED, 'android:resource': '@xml/beatlab_usb_devices' } });
  }
  return androidManifest;
}

/** Build for 64-bit ARM only: every phone and tablet this is tested on, at a quarter of the build time. */
function applyGradleProperties(properties) {
  const wanted = { reactNativeArchitectures: 'arm64-v8a' };
  for (const [key, value] of Object.entries(wanted)) {
    const existing = properties.find((item) => item.type === 'property' && item.key === key);
    if (existing) existing.value = value;
    else properties.push({ type: 'property', key, value });
  }
  return properties;
}

function withBeatlabAndroid(config) {
  config = withAndroidManifest(config, (mod) => {
    mod.modResults = applyManifest(mod.modResults);
    return mod;
  });
  return withGradleProperties(config, (mod) => {
    mod.modResults = applyGradleProperties(mod.modResults);
    return mod;
  });
}

module.exports = withBeatlabAndroid;
module.exports.applyManifest = applyManifest;
module.exports.applyGradleProperties = applyGradleProperties;
