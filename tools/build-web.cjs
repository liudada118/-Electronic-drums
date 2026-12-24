// Builds the folder the native shells load: a copy of app-prototype with only what the app runs.
// Tests, docs, screenshots, the local preview server and the desktop-only workbenches stay out.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const src = path.join(root, 'app-prototype');
const out = path.join(root, 'dist');

// Everything here is loaded by index.html or by a page it opens.
const FILES = [
  'index.html',
  'styles.css', 'stage-theme.css', 'catalog.css', 'result.css', 'free-kit.css', 'follow.css',
  'guide.css', 'play-guide.css', 'piano.css', 'works.css', 'course.css', 'instruments.css',
  'account.css', 'leaderboard.css', 'drum-input.css', 'full-tracks.css', 'hifive-catalog.css',
  'phone-landscape.css', 'phone-ui.css', 'phone-course.css', 'phone-board.css', 'phone-free.css', 'panel-tour.css',
  'game-kit.css', 'game-layout.css',
  'audio.js', 'engine.js', 'drum-songs.js', 'follow.js', 'piano.js', 'piano-3d.js', 'piano-course.js',
  'game-kit.js', 'drum-kit-3d.js',
  'course-data.js', 'full-tracks-data.js', 'full-track-charts.js', 'sync-player.js',
  'full-tracks.js', 'hifive-catalog.js', 'account.js', 'leaderboard.js', 'works.js',
  'phone-rail.js', 'phone-ui.js', 'phone-course.js', 'phone-board.js', 'panel-tour.js', 'app.js', 'play-guide.js', 'piano-guide.js', 'guide.js', 'drum-sensor.js',
  'hitlab-algorithm.js', 'drum-local-serial.js', 'drum-bluetooth.js', 'drum-input.js',
  'drummer-grip.js', 'drummer-pose.js', 'drummer-pose-settings.js',
  'MUSIC-LICENSES.md',
];
// Whole folders the app loads from at run time.
const DIRS = ['assets', 'models'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

let missing = [];
for (const name of FILES) {
  const from = path.join(src, name);
  if (!fs.existsSync(from)) { missing.push(name); continue; }
  fs.copyFileSync(from, path.join(out, name));
}
for (const dir of DIRS) {
  const from = path.join(src, dir);
  if (!fs.existsSync(from)) { missing.push(dir + '/'); continue; }
  fs.cpSync(from, path.join(out, dir), { recursive: true });
}

// three.js ships inside the app: the 3D kit and keyboard must not wait on a CDN in a phone shell.
const three = path.join(root, 'node_modules', 'three');
const vendor = path.join(out, 'vendor', 'three');
const THREE_FILES = [
  'build/three.module.js',
  'examples/jsm/controls/OrbitControls.js',
  'examples/jsm/environments/RoomEnvironment.js',
  'examples/jsm/geometries/RoundedBoxGeometry.js',
];
let threeLocal = fs.existsSync(path.join(three, 'build', 'three.module.js'));
if (threeLocal) {
  for (const rel of THREE_FILES) {
    const from = path.join(three, rel);
    if (!fs.existsSync(from)) { missing.push('three/' + rel); threeLocal = false; continue; }
    const to = path.join(vendor, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
} else {
  missing.push('node_modules/three (run npm install)');
}

// The account service is an https address in a native shell; the loopback default only works in the preview.
const index = path.join(out, 'index.html');
let html = fs.readFileSync(index, 'utf8').replace(
  /<meta name="beatlab-account-api" content="[^"]*">/,
  `<meta name="beatlab-account-api" content="${process.env.BEATLAB_ACCOUNT_API || ''}">`
);
if (threeLocal) {
  html = html
    .replace('https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js', './vendor/three/build/three.module.js')
    .replace('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/', './vendor/three/examples/jsm/');
}

// A phone or tablet that opens the bare front page of the public site, which is what the printed QR code
// points at, is sent on to the download page. Computers open the site as before, and so do links that carry
// a song, a mode or a source (a query or a hash), search engines, and the app shells and previews, which are
// not served from jq-industries.com. iPadOS Safari presents itself as a Mac, hence the touch check.
const TO_DOWNLOAD = `<script>
    (function () {
      if (!/(^|\\.)jq-industries\\.com$/i.test(location.hostname) || location.search || location.hash) return;
      var ua = navigator.userAgent || '';
      if (/bot|spider|crawl|slurp|lighthouse/i.test(ua)) return;
      var touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
      if (/Android|iPhone|iPad|iPod|HarmonyOS|OpenHarmony|Mobile/i.test(ua) || touchMac) location.replace('/download/');
    })();
  </script>`;
const charset = '<meta charset="UTF-8">';
if (!html.includes(charset)) throw new Error('index.html 缺少 <meta charset="UTF-8">，放不下跳转下载页的脚本');
html = html.replace(charset, `${charset}\n  ${TO_DOWNLOAD}`);
fs.writeFileSync(index, html);

const bytes = dir => fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, e) => {
  const p = path.join(dir, e.name);
  return sum + (e.isDirectory() ? bytes(p) : fs.statSync(p).size);
}, 0);
console.log(`dist: ${(bytes(out) / 1048576).toFixed(1)} MB${missing.length ? ` | missing: ${missing.join(', ')}` : ''}`);
