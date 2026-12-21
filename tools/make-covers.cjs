// Draws the record cover of every drum song in app-prototype/drum-songs.js that has none yet
// (assets/cover-<id>.svg), in the style of the first six: a flat colour, one geometric motif, the
// JQTempo header and the track number. An existing cover is never replaced.
// Run: node tools/make-covers.cjs
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'app-prototype', 'assets');
const songs = require(path.join(root, 'app-prototype', 'drum-songs.js'));

// [background, ink, light, accent], each pair readable on the other.
const PALETTES = [
  ['#ff805b', '#70352e', '#f7d578', '#ffb08f'], ['#b7a7f5', '#30204d', '#f3c2cf', '#6a559a'],
  ['#85d6c3', '#123f36', '#e6efd6', '#347965'], ['#f0d68a', '#30302b', '#fff0bc', '#b2a05e'],
  ['#eaa0b7', '#5b2237', '#f6d4df', '#b4556f'], ['#91bdde', '#1d3d54', '#e6f0e6', '#4d7fa3'],
  ['#f4b860', '#4a2a12', '#fde9c4', '#c9772f'], ['#a8d98a', '#23401b', '#effadf', '#5f9442'],
  ['#e58f8f', '#4d1c1c', '#fbe0d6', '#b24b4b'], ['#9fb4ff', '#1f2a5c', '#e9eeff', '#5a6fc4'],
  ['#ffd36e', '#3d2c06', '#fff4cf', '#d39b1c'], ['#7fd1e6', '#0f3a45', '#e2f7fb', '#3a8ea3'],
  ['#d7a6ef', '#3b1a4d', '#f6e6fd', '#9a5cbd'], ['#f7a072', '#4b2212', '#fde3d3', '#c4643a'],
];

const GENRE_MOTIF = { 流行: 'sun', 电子: 'grid', 放克: 'stripes', 轻松: 'waves', 摇滚: 'bolt', 嘻哈: 'blocks', 拉丁: 'palm', 爵士: 'rings', 世界: 'peaks' };

// A small deterministic generator, so a cover is the same every time it is drawn.
function seeded(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
const r1 = n => Math.round(n);

const MOTIFS = {
  sun: (p, rnd) => {
    const cx = 200 + r1(rnd() * 80), cy = 190 + r1(rnd() * 30);
    const bands = [0, 1, 2, 3].map(i => `<rect y="${cy + 10 + i * 26}" width="480" height="${6 + i * 4}"/>`).join('');
    return `<circle cx="${cx}" cy="${cy}" r="130" fill="${p[2]}"/><clipPath id="c"><circle cx="${cx}" cy="${cy}" r="130"/></clipPath><g clip-path="url(#c)" fill="${p[0]}">${bands}</g><path d="M0 330c80-46 160-46 240 0s160 46 240 0v150H0z" fill="${p[1]}"/>`;
  },
  grid: (p, rnd) => {
    const lines = [];
    for (let i = 0; i <= 8; i += 1) lines.push(`M${240 - 30 * i * 2.4} 380L${240 - 10 * i} 230M${240 + 30 * i * 2.4} 380L${240 + 10 * i} 230`);
    const rows = [244, 262, 288, 324, 372].map(y => `M0 ${y}h480`).join('');
    return `<rect y="230" width="480" height="150" fill="${p[1]}"/><path d="${lines.join('')}${rows}" stroke="${p[3]}" stroke-width="2"/><circle cx="${300 + r1(rnd() * 60)}" cy="150" r="84" fill="${p[2]}"/><path d="M180 150h240M196 128h208M212 106h176" stroke="${p[0]}" stroke-width="6"/>`;
  },
  stripes: (p, rnd) => {
    const n = 5 + Math.floor(rnd() * 3);
    const bars = Array.from({ length: n }, (_, i) => { const y = 120 + r1(rnd() * 90); return `<rect x="${r1(40 + i * (400 / n))}" y="${y}" width="${r1(400 / n) - 12}" height="${380 - y}" rx="${r1(200 / n)}" fill="${i % 2 ? p[3] : p[1]}"/>`; }).join('');
    const floor = `<path d="M0 380h480" stroke="${p[1]}" stroke-width="4"/>`;
    return `<circle cx="360" cy="140" r="70" fill="${p[2]}"/>${bars}${floor}`;
  },
  waves: (p, rnd) => {
    const y0 = 220 + r1(rnd() * 30);
    const wave = (y, w) => `<path d="M0 ${y}c60-30 120-30 180 0s120 30 180 0 90-24 120-12" fill="none" stroke="${p[1]}" stroke-width="${w}"/>`;
    return `<circle cx="${150 + r1(rnd() * 180)}" cy="160" r="96" fill="${p[2]}"/>${wave(y0, 6)}${wave(y0 + 34, 4)}${wave(y0 + 62, 3)}${wave(y0 + 86, 2)}<rect y="${y0 + 110}" width="480" height="${370 - y0 - 110}" fill="${p[1]}" opacity=".9"/>`;
  },
  bolt: (p, rnd) => {
    const x = 170 + r1(rnd() * 80);
    return `<circle cx="${x + 70}" cy="210" r="140" fill="${p[1]}"/><path d="M${x + 90} 90L${x + 10} 230h60l-40 140 120-170h-64l44-110z" fill="${p[2]}"/><circle cx="${x + 70}" cy="210" r="170" fill="none" stroke="${p[1]}" stroke-width="3"/>`;
  },
  blocks: (p, rnd) => {
    let out = '';
    for (let i = 0; i < 6; i += 1) {
      const h = 80 + r1(rnd() * 200);
      out += `<rect x="${30 + i * 72}" y="${380 - h}" width="60" height="${h}" fill="${i % 3 === 1 ? p[3] : p[1]}"/>`;
    }
    return `<circle cx="${110 + r1(rnd() * 260)}" cy="140" r="64" fill="${p[2]}"/>${out}<path d="M0 380h480" stroke="${p[1]}" stroke-width="4"/>`;
  },
  palm: (p, rnd) => {
    const x = 140 + r1(rnd() * 120);
    const leaf = a => `<path d="M${x} 170q${r1(Math.cos(a) * 60)} ${r1(Math.sin(a) * 40 - 40)} ${r1(Math.cos(a) * 130)} ${r1(Math.sin(a) * 70)}q${r1(-Math.cos(a) * 60)} ${r1(-20)} ${r1(-Math.cos(a) * 130)} ${r1(-Math.sin(a) * 70)}z" fill="${p[1]}"/>`;
    return `<circle cx="${x + 140}" cy="170" r="90" fill="${p[2]}"/><path d="M${x} 170q20 110 -10 210h24q24-100 -2-210z" fill="${p[1]}"/>${[-0.3, 0.6, 2.5, 3.4].map(leaf).join('')}<path d="M0 360c120-20 240-20 480 0v20H0z" fill="${p[3]}"/>`;
  },
  rings: (p, rnd) => {
    const cx = 220 + r1(rnd() * 60), cy = 210;
    const rings = [150, 118, 86, 54].map((r, i) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${i % 2 ? p[3] : p[1]}" stroke-width="${10 - i * 2}"/>`).join('');
    return `<circle cx="${cx}" cy="${cy}" r="160" fill="${p[2]}"/>${rings}<circle cx="${cx}" cy="${cy}" r="16" fill="${p[1]}"/><path d="M${cx + 150} 90l40 -30" stroke="${p[1]}" stroke-width="6" stroke-linecap="round"/>`;
  },
  peaks: (p, rnd) => {
    const a = 100 + r1(rnd() * 80), b = 260 + r1(rnd() * 80);
    return `<circle cx="${b + 40}" cy="130" r="56" fill="${p[2]}"/><path d="M0 380L${a} 170l90 120 60-70 ${b - a - 30} 160 ${480 - b}-60v60z" fill="${p[1]}"/><path d="M${a} 170l-34 46h20l14-18 18 24 16-12z" fill="${p[2]}"/><path d="M0 380h480" stroke="${p[3]}" stroke-width="4"/>`;
  },
};

function draw(song, index) {
  const rnd = seeded(song.id);
  const p = PALETTES[Math.floor(rnd() * PALETTES.length)];
  const name = GENRE_MOTIF[song.genre] || 'sun';
  const motif = MOTIFS[name];
  // The sunset's hill runs to the bottom edge: the number is light on it, dark on the background elsewhere.
  const numberInk = name === 'sun' ? p[2] : p[1];
  const number = String(index + 1).padStart(2, '0');
  const side = index % 2 ? 'SIDE B' : 'SIDE A';
  const title = `${song.en.charAt(0)}${song.en.slice(1).toLowerCase()}, geometric record cover`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480" role="img" aria-labelledby="title">
  <title id="title">${title.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</title>
  <rect width="480" height="480" fill="${p[0]}"/>
  ${motif(p, rnd)}
  <g fill="${p[1]}" font-family="Arial,sans-serif" font-size="12" letter-spacing="3"><text x="30" y="36">JQTempo</text><text x="350" y="36">${side}</text></g>
  <path d="M30 54h420" stroke="${p[1]}" stroke-width="1"/>
  <text x="30" y="450" fill="${numberInk}" font-family="Arial,sans-serif" font-size="46" font-weight="700">${number}</text>
  <g fill="${numberInk}"><circle cx="400" cy="438" r="3"/><circle cx="416" cy="438" r="3"/><circle cx="432" cy="438" r="3"/></g>
</svg>
`;
}

let made = 0;
songs.forEach((song, index) => {
  const file = path.join(assets, `cover-${song.id}.svg`);
  if (fs.existsSync(file)) return;
  fs.writeFileSync(file, draw(song, index));
  made += 1;
});
console.log(`封面：新画 ${made} 张，已有 ${songs.length - made} 张`);
