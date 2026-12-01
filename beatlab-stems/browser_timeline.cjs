// How the browser places an MP3 on its timeline: decodes assets/music/<track>.mp3 of the BEATLAB
// prototype in headless Edge and saves the first seconds, so that compare_timeline.py can measure
// the shift against the WAV the MP3 was encoded from. Cue times in the app are on the browser's
// timeline, while the beat analysis in this folder is done on the WAV.
//
//   node browser_timeline.cjs <app-prototype dir> <out dir> <free port> <track>
//   (PLAYWRIGHT_DIR as for the prototype's own browser checks)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const [, , appArg, outArg, port, track] = process.argv;
if (!appArg || !outArg || !port || !track) { console.error('usage: node browser_timeline.cjs <app dir> <out dir> <port> <track>'); process.exit(2); }
const APP = path.resolve(appArg), OUT = path.resolve(outArg), SECONDS = 40;
const { withApp, newPage } = require(path.join(APP, 'tests', 'e2e', 'lib.cjs'));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await withApp(APP, Number(port), async ({ browser, base }) => {
    const { page, problems } = await newPage(browser);
    await page.goto(base + '/');
    const info = await page.evaluate(async ({ track, seconds }) => {
      const url = 'assets/music/' + track + '.mp3';
      const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch(url)).arrayBuffer());
      const element = new Audio(); element.preload = 'metadata';
      await new Promise((resolve, reject) => {
        element.onloadedmetadata = resolve; element.onerror = () => reject(new Error('the audio element could not load ' + url));
        element.src = url;
      });
      const left = buffer.getChannelData(0).slice(0, 44100 * seconds);
      window.__pull = new Uint8Array(left.buffer);
      return { decodedSamples: buffer.length, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels, elementDuration: element.duration, bytes: window.__pull.length };
    }, { track, seconds: SECONDS });
    const parts = [], STEP = 3 * 1024 * 1024;
    for (let offset = 0; offset < info.bytes; offset += STEP) {
      const piece = await page.evaluate(({ offset, STEP }) => {
        const bytes = window.__pull.subarray(offset, offset + STEP); let text = '';
        for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(text);
      }, { offset, STEP });
      parts.push(Buffer.from(piece, 'base64'));
    }
    fs.writeFileSync(path.join(OUT, track + '.browser.f32'), Buffer.concat(parts));
    console.log(JSON.stringify(info) + ' problems: ' + JSON.stringify(problems));
  });
})().catch(error => { console.error('FAIL', error.stack || error.message); process.exit(1); });
