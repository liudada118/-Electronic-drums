// Draws the app icon from the site's own mark and writes every size the two stores ask for.
// Needs Chrome (CHROME_PATH, default: the standard Windows install). Run: node tools/make-icons.cjs
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
const chrome = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jq-icon-'));

// The mark is the favicon's: four bars on the product pink, one rounded square.
const page = (size, { round = false, bleed = false, transparent = false } = {}) => `<!doctype html>
<meta charset="utf-8">
<style>
  html,body{margin:0;padding:0;background:transparent}
  .tile{width:${size}px;height:${size}px;display:grid;place-items:center;
    background:${transparent ? 'transparent' : 'linear-gradient(150deg,#ff6b8f 0%,#ff5e9c 46%,#c83fd0 100%)'};
    border-radius:${round ? '50%' : bleed ? '0' : Math.round(size * 0.22) + 'px'};
    overflow:hidden}
  .inner{width:${bleed ? size : Math.round(size * 0.62)}px;height:${bleed ? size : Math.round(size * 0.62)}px;
    display:grid;place-items:center}
  svg{width:100%;height:100%;display:block}
</style>
<div class="tile"><div class="inner">
  <svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
    <path d="M16 38V25m10 22V17m11 27V20m11 18V25" stroke="#ffffff" stroke-width="6"
          stroke-linecap="round" fill="none"/>
  </svg>
</div></div>`;

function shot(size, opts, out) {
  const file = path.join(tmp, `icon-${size}-${Math.abs(hash(JSON.stringify(opts)))}.html`);
  fs.writeFileSync(file, page(size, opts), 'utf8');
  execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    `--user-data-dir=${path.join(tmp, 'profile')}`,
    '--default-background-color=00000000',
    `--window-size=${size},${size}`,
    `--screenshot=${out}`,
    'file:///' + file.replace(/\\/g, '/'),
  ], { stdio: 'ignore' });
  return out;
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

const ANDROID = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [density, scale] of Object.entries(ANDROID)) {
  const dir = path.join(res, `mipmap-${density}`);
  if (!fs.existsSync(dir)) continue;
  shot(Math.round(48 * scale), { bleed: true }, path.join(dir, 'ic_launcher.png'));
  shot(Math.round(48 * scale), { round: true }, path.join(dir, 'ic_launcher_round.png'));
  // An adaptive foreground keeps the mark inside the safe zone (66 of 108 dp).
  const fg = Math.round(108 * scale);
  shot(fg, { bleed: true, transparent: true }, path.join(dir, 'ic_launcher_foreground.png'));
}

// The store icon: 1024, square, fully opaque.
const storeDir = path.join(root, 'store');
fs.mkdirSync(storeDir, { recursive: true });
shot(1024, {}, path.join(storeDir, 'icon-1024.png'));

fs.rmSync(tmp, { recursive: true, force: true });
console.log('icons written');
