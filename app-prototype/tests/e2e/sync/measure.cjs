// Measures how well the guided full-song mode keeps drum sounds on the beats of the recording.
// While the app plays a demonstration, the music stream and the drum stream are recorded inside the
// audio graph, sample by sample; analyse.py then compares where each drum hit starts with where its
// beat of the recording is at that moment. Use it to re-check the constants in sync-player.js
// (per-rate lag, realign after a pause) and BeatAudio.outputDelay after a browser update.
//
//   node tests/e2e/sync/measure.cjs <outDir> [track] [difficulty] [speed] [seconds] [port] [pauses]
//   python tests/e2e/sync/analyse.py <outDir> <tag printed by this script>
//
// track: funkorama | carefree; difficulty: easy | normal; speed: 0.75 | 1 | 1.25;
// pauses: "pauses" makes two short pauses and one of 24 s (long enough for the browser to put the paused
// element to sleep). Recordings are several MB each: use a temporary folder as outDir, not the project.
'use strict';
const fs = require('node:fs'); const path = require('node:path');
const { withApp, newPage, sleep } = require('../lib.cjs');
const [,, OUT, TRACK = 'funkorama', DIFF = 'normal', SPEED = '1', SECONDS = '30', PORT = '8843', PAUSES = ''] = process.argv;
const APP = path.resolve(__dirname, '..', '..', '..');
if (!OUT) { console.error('usage: node measure.cjs <outDir> [track] [difficulty] [speed] [seconds] [port] [pauses]'); process.exit(2); }

// Runs before the page scripts: every node that gets connected to the speakers is also recorded.
const TAP = `(() => {
  const connect = AudioNode.prototype.connect;
  const tap = window.__tap = { chunks: { drums: [], music: [] }, recorders: {}, ready: null, context: null };
  const code = [
    'class Rec extends AudioWorkletProcessor{',
    ' constructor(){super();this.on=true;this.port.onmessage=e=>{if(e.data==="stop")this.on=false;};}',
    ' process(inputs){const ch=inputs[0]&&inputs[0][0];if(this.on){const c=ch?new Float32Array(ch):new Float32Array(128);this.port.postMessage({f:currentFrame,d:c},[c.buffer]);}return true;}',
    '}',
    'registerProcessor("rec",Rec);'
  ].join(String.fromCharCode(10));
  AudioNode.prototype.connect = function (destination) {
    const result = connect.apply(this, arguments);
    if (destination instanceof AudioDestinationNode) {
      const node = this, context = node.context;
      // The drum bus ends in a compressor; the music player ends in a gain node.
      const name = node instanceof DynamicsCompressorNode ? 'drums' : 'music';
      tap.context = context;
      tap.ready = (tap.ready || context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))).then(() => {
        const recorder = new AudioWorkletNode(context, 'rec', { numberOfInputs: 1, numberOfOutputs: 1 });
        const silent = context.createGain(); silent.gain.value = 0;
        connect.call(node, recorder); connect.call(recorder, silent); connect.call(silent, context.destination);
        const list = tap.chunks[name] = [];
        recorder.port.onmessage = event => list.push(event.data);
        tap.recorders[name] = recorder;
      });
    }
    return result;
  };
})();`;

// Float32 data out of the page in base64 pieces.
async function pull(page, prepare, argument) {
  const info = await page.evaluate(prepare, argument);
  if (!info) return null;
  const parts = []; const STEP = 3 * 1024 * 1024;
  for (let offset = 0; offset < info.bytes; offset += STEP) {
    const piece = await page.evaluate(({ offset, STEP }) => {
      const bytes = window.__pull.subarray(offset, offset + STEP); let text = ''; const K = 0x8000;
      for (let i = 0; i < bytes.length; i += K) text += String.fromCharCode.apply(null, bytes.subarray(i, i + K));
      return btoa(text);
    }, { offset, STEP });
    parts.push(Buffer.from(piece, 'base64'));
  }
  info.data = Buffer.concat(parts);
  return info;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await withApp(APP, Number(PORT), async ({ browser, base }) => {
    const { context, page, problems } = await newPage(browser);
    await context.addInitScript(TAP);
    await page.goto(base + '/?source=full');
    // Log every drum hit the app schedules: pad and the audio-clock time it was scheduled for.
    await page.evaluate(() => {
      const hit = BeatAudio.prototype.hit; window.__hits = [];
      BeatAudio.prototype.hit = function (pad, velocity, when) {
        window.__hits.push({ pad, at: this._time(when), now: this.now });
        return hit.call(this, pad, velocity, when);
      };
    });
    await page.locator('[data-full-guided="' + TRACK + '"]').click();
    if (DIFF === 'normal') await page.locator('[data-difficulty="normal"]').click();
    if (SPEED !== '1') await page.locator('[data-speed="' + SPEED + '"]').click();
    await page.locator('[data-action="start-demo"]').click();
    await page.waitForFunction(() => { const s = BeatLab.getState().session; return s && s.music && s.time > 0.2; }, null, { timeout: 15000 });
    const notes = await page.evaluate(({ track, difficulty }) => BeatEngine.createSongChart(BeatFullTrackCharts[track], { difficulty, duration: 999 }).notes, { track: TRACK, difficulty: DIFF });
    const until = seconds => page.waitForFunction(t => BeatLab.getState().session.time >= t, seconds, { polling: 'raf', timeout: (Number(SECONDS) / Number(SPEED) + 90) * 1000 });
    if (PAUSES === 'pauses') {
      for (const [at, wait] of [[9, 600], [15.5, 24000], [24.2, 700]]) {
        if (at > Number(SECONDS) - 3) break;
        await until(at);
        await page.keyboard.press('Space');
        await sleep(wait);
        await page.keyboard.press('Space');
        await page.waitForFunction(() => !BeatLab.getState().session.paused, null, { timeout: 8000 });
      }
    }
    await until(Number(SECONDS));
    const state = await page.evaluate(() => {
      Object.values(window.__tap.recorders).forEach(recorder => recorder.port.postMessage('stop'));
      return { sampleRate: window.__tap.context.sampleRate, hits: window.__hits, graph: BeatLab.getState().session.music.graph };
    });
    await sleep(300);
    const tag = [TRACK, DIFF, 'x' + SPEED, PAUSES || 'straight'].join('-');
    const meta = { track: TRACK, difficulty: DIFF, speed: Number(SPEED), notes, hits: state.hits, sampleRate: state.sampleRate, graph: state.graph, problems, streams: {} };
    for (const name of ['drums', 'music']) {
      // Blocks are kept in arrival order: the audio is contiguous even where the reported frame index is stale.
      const stream = await pull(page, key => {
        const chunks = window.__tap.chunks[key];
        if (!chunks.length) return null;
        const all = new Float32Array(chunks.length * 128);
        chunks.forEach((chunk, i) => all.set(chunk.d, i * 128));
        window.__pull = new Uint8Array(all.buffer);
        return { first: chunks[0].f, frames: all.length, bytes: window.__pull.length };
      }, name);
      if (!stream) { meta.streams[name] = null; continue; }
      fs.writeFileSync(path.join(OUT, tag + '.' + name + '.f32'), stream.data);
      meta.streams[name] = { first: stream.first, frames: stream.frames };
    }
    // The reference: the same MP3 decoded by the same browser, left channel, as far as the run went.
    const source = await pull(page, async ({ track, seconds }) => {
      const data = await (await fetch('assets/music/' + track + '.mp3')).arrayBuffer();
      const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data);
      const left = buffer.getChannelData(0).slice(0, Math.min(buffer.length, Math.ceil((seconds + 5) * 44100)));
      window.__pull = new Uint8Array(left.buffer);
      return { frames: left.length, bytes: window.__pull.length };
    }, { track: TRACK, seconds: Number(SECONDS) });
    fs.writeFileSync(path.join(OUT, tag + '.source.f32'), source.data);
    meta.sourceRate = 44100;
    fs.writeFileSync(path.join(OUT, tag + '.json'), JSON.stringify(meta));
    console.log('tag: ' + tag + '   hits scheduled: ' + state.hits.length + '   through the audio graph: ' + state.graph + '   page problems: ' + JSON.stringify(problems));
  });
})().catch(error => { console.error('FAIL', error.stack || error.message); process.exit(1); });
