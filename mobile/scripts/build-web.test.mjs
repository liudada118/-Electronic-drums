import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildWeb, defaultSource, injectHost } from './build-web.mjs';

const page = `<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="styles.css?v=1">
  <link rel="stylesheet" href="full-tracks.css?v=1">
  <script defer src="audio.js?v=1"></script>
  <script defer src="app.js?v=2"></script>
</head>
<body></body>
</html>`;

test('the host files are added in the right order', () => {
  const result = injectHost(page);
  const order = ['full-tracks.css?v=1', 'mobile-host.css', 'audio.js?v=1', 'mobile-host.js', 'app.js?v=2'].map((name) => result.indexOf(name));
  assert.ok(order.every((position) => position > 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(result.match(/mobile-host\.js/g).length, 1);
  assert.ok(result.includes('user-scalable=no'));
  assert.equal(result.match(/<meta name="viewport"/g).length, 1);
});

test('a page that changed shape is refused instead of being packed half-working', () => {
  assert.throws(() => injectHost(page.replace('<script defer src="app.js?v=2"></script>', '')), /结构变了/);
  assert.throws(() => injectHost(page.replace(/<link[^>]*>\n/g, '')), /结构变了/);
  assert.throws(() => injectHost(injectHost(page)), /已经包含/);
  assert.throws(() => injectHost(page.replace(/<meta name="viewport"[^>]*>/, '')), /viewport/);
});

test('packing copies pages and media, and leaves notes, tests and evidence behind', async () => {
  const work = await mkdtemp(path.join(os.tmpdir(), 'beatlab-web-'));
  try {
    const source = path.join(work, 'source');
    const target = path.join(work, 'target');
    await mkdir(path.join(source, 'assets', 'music', 'license-evidence'), { recursive: true });
    await mkdir(path.join(source, 'tests'), { recursive: true });
    await writeFile(path.join(source, 'index.html'), page);
    const hostApp = "const MAT_ZONES={tomHi:[.5,.3,.07]};window.BeatLab={pads:[{id:'tomHi'}],mat:MAT_ZONES,receiveHit:({pad,silent})=>0,pause:()=>0};";
    const drumAudio = "const SAMPLE_DIR = 'assets/drums/kit/'; const PADS = { kick: { file: 'kick-01.wav' }, snare: { file: 'snare-01.wav' } };";
    await writeFile(path.join(source, 'app.js'), hostApp);
    await writeFile(path.join(source, 'audio.js'), drumAudio);
    await mkdir(path.join(source, 'assets', 'drums', 'kit'), { recursive: true });
    await writeFile(path.join(source, 'assets', 'drums', 'kit', 'kick-01.wav'), 'RIFF');
    await writeFile(path.join(source, 'assets', 'drums', 'kit', 'snare-01.wav'), 'RIFF');
    await writeFile(path.join(source, 'assets', 'drums', 'kit', 'ATTRIBUTION.txt'), 'credit');
    await writeFile(path.join(source, 'styles.css'), '');
    await writeFile(path.join(source, 'README.md'), 'notes');
    await writeFile(path.join(source, 'serve.py'), 'print(1)');
    await writeFile(path.join(source, 'preview.png'), 'x');
    await writeFile(path.join(source, 'tests', 'engine.test.cjs'), '');
    await writeFile(path.join(source, 'assets', 'cover.svg'), '<svg/>');
    await writeFile(path.join(source, 'assets', 'music', 'song.mp3'), 'ID3');
    await writeFile(path.join(source, 'assets', 'music', 'license-evidence', 'scan.png'), 'x');
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, 'stale.js'), 'old');

    const result = await buildWeb({ source, target });
    assert.deepEqual((await readdir(target)).sort(), ['app.js', 'assets', 'audio.js', 'index.html', 'mobile-host.css', 'mobile-host.js', 'styles.css']);
    assert.ok(existsSync(path.join(target, 'assets', 'cover.svg')));
    assert.ok(existsSync(path.join(target, 'assets', 'music', 'song.mp3')));
    assert.ok(!existsSync(path.join(target, 'assets', 'music', 'license-evidence')));
    assert.ok((await readFile(path.join(target, 'index.html'), 'utf8')).includes('mobile-host.js'));
    assert.deepEqual((await readdir(path.join(target, 'assets', 'drums', 'kit'))).sort(), ['ATTRIBUTION.txt', 'kick-01.wav', 'snare-01.wav']);
    assert.equal(result.files, 11);

    // a drum recording or its credit that did not make it into the package stops the build
    await rm(path.join(source, 'assets', 'drums', 'kit', 'snare-01.wav'));
    await assert.rejects(buildWeb({ source, target }), /鼓采样没有打包完整：snare-01\.wav/);
    await writeFile(path.join(source, 'assets', 'drums', 'kit', 'snare-01.wav'), 'RIFF');
    await rm(path.join(source, 'assets', 'drums', 'kit', 'ATTRIBUTION.txt'));
    await assert.rejects(buildWeb({ source, target }), /缺少署名文件/);
    await writeFile(path.join(source, 'assets', 'drums', 'kit', 'ATTRIBUTION.txt'), 'credit');
    await buildWeb({ source, target });

    // an older prototype without the host interface, or still with four pads, must not be packed
    await writeFile(path.join(source, 'app.js'), 'window.BeatLab={receiveHit:({pad})=>0};');
    await assert.rejects(buildWeb({ source, target }), /缺少宿主需要的接口/);
    await writeFile(path.join(source, 'app.js'), 'window.BeatLab={receiveHit:({pad,silent})=>0,pause:()=>0};');
    await assert.rejects(buildWeb({ source, target }), /圆形鼓区版本/);
    // the pages of the three-row mat: their zones are not the app's any more
    await writeFile(path.join(source, 'app.js'), "window.BeatLab={pads:[{id:'tomHi'}],matRows:[[0]],receiveHit:({pad,silent})=>0,pause:()=>0};");
    await assert.rejects(buildWeb({ source, target }), /圆形鼓区版本/);
    await assert.rejects(buildWeb({ source: path.join(work, 'nowhere'), target }), /找不到 BEATLAB 页面/);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('the real prototype can be packed', { skip: !existsSync(path.join(defaultSource, 'index.html')) && 'prototype folder not found' }, async () => {
  const work = await mkdtemp(path.join(os.tmpdir(), 'beatlab-web-real-'));
  try {
    const result = await buildWeb({ source: defaultSource, target: work });
    const html = await readFile(path.join(work, 'index.html'), 'utf8');
    assert.ok(html.indexOf('mobile-host.js') < html.indexOf('app.js'));
    assert.ok(html.indexOf('audio.js') < html.indexOf('mobile-host.js'));
    for (const name of ['app.js', 'audio.js', 'engine.js', 'sync-player.js', 'styles.css', 'mobile-host.js', 'mobile-host.css']) {
      assert.ok(existsSync(path.join(work, name)), name);
    }
    const drums = path.join(work, 'assets', 'drums', 'pearl-master-studio');
    assert.deepEqual((await readdir(drums)).sort(), ['ATTRIBUTION.txt', 'crash-01.wav', 'hihat-closed.wav', 'kick-01.wav', 'ride-01.wav', 'snare-01.wav', 'tom-01.wav', 'tom-02.wav', 'tom-03.wav']);
    assert.ok(!existsSync(path.join(work, 'serve.py')));
    assert.ok(!existsSync(path.join(work, 'tests')));
    assert.ok(result.bytes < 40 * 1024 * 1024);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
