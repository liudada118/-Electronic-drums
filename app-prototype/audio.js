/* BeatLab prototype: drum voices for the eight pads, played with Web Audio.
   Studio kit: recordings from "Pearl Master Studio Pack 1" by enoe (CC BY 3.0), unmodified files in
   assets/drums/, read from the page's own address. Until a recording is decoded, or if it cannot be
   read, that pad plays a synthesized stand-in, so no pad is ever silent.
   Electric kit: 808-style synthesis, no recordings.
   The voices and their balance follow the sensor drum workbench (sounds.ts / audio.ts there); the
   Android app renders the same recipes natively. */
(function (global) {
  'use strict';

  const SAMPLE_DIR = 'assets/drums/pearl-master-studio/';
  const MAX_SAMPLE_BYTES = 20 * 1024 * 1024;
  const MAX_SAMPLE_SECONDS = 30;
  // Every voice is this far below its recipe's level, leaving room for two pads at once.
  const KIT_LEVEL = 0.8;
  // The piano and its chords are this far below the drums, so one volume suits both: at the same setting a
  // melody measured about 4 dB louder than a drum groove through full-range speakers and 9 dB through a
  // phone's (which lose the kick's low end). Halved, it sits between the two.
  const PIANO_LEVEL = 0.5;

  // Oscillator layer: [wave, frequency, gain, attack, decay, endFrequency, glideTime, detuneCents].
  // Noise layer (white): [gain, attack, decay, filterType, filterFrequency, filterQ].
  const SOUNDS = {
    'kick': { gain: 1, osc: [['sine', 150, 1, 0.001, 0.35, 30, 0.12], ['sine', 60, 0.4, 0.001, 0.25]], noise: [[0.1, 0.001, 0.02, 'highpass', 2000, 1]] },
    'snare': { gain: 0.9, osc: [['sine', 200, 0.5, 0.001, 0.12, 120, 0.04], ['triangle', 400, 0.15, 0.001, 0.06]], noise: [[0.55, 0.001, 0.15, 'highpass', 2000, 1], [0.2, 0.001, 0.08, 'bandpass', 5000, 2]] },
    'hihat-closed': { gain: 0.7, osc: [['square', 6000, 0.08, 0.001, 0.03, null, null, 50]], noise: [[0.4, 0.001, 0.06, 'highpass', 7000, 2], [0.15, 0.001, 0.03, 'bandpass', 10000, 3]] },
    'tom-hi': { gain: 0.85, osc: [['sine', 300, 0.8, 0.002, 0.25, 180, 0.08], ['sine', 600, 0.15, 0.002, 0.1, 300, 0.05]], noise: [[0.08, 0.001, 0.04, 'bandpass', 3000, 1]] },
    'tom-mid': { gain: 0.875, osc: [['sine', 225, 0.85, 0.002, 0.3, 130, 0.1], ['sine', 450, 0.175, 0.002, 0.125, 220, 0.065]], noise: [[0.07, 0.001, 0.045, 'bandpass', 2250, 1]] },
    'tom-lo': { gain: 0.9, osc: [['sine', 150, 0.9, 0.002, 0.35, 80, 0.12], ['sine', 300, 0.2, 0.002, 0.15, 140, 0.08]], noise: [[0.06, 0.001, 0.05, 'bandpass', 1500, 1]] },
    'crash': { gain: 0.75, osc: [['square', 4000, 0.06, 0.001, 0.15, null, null, 30], ['square', 5500, 0.04, 0.001, 0.1, null, null, -20]], noise: [[0.4, 0.001, 0.6, 'highpass', 4000, 0.8], [0.15, 0.001, 0.3, 'bandpass', 8000, 1.5]] },
    'ride': { gain: 0.65, osc: [['sine', 5000, 0.1, 0.001, 0.08], ['square', 7000, 0.03, 0.001, 0.05, null, null, 15]], noise: [[0.2, 0.001, 0.4, 'highpass', 6000, 1]] },
    '808-kick': { gain: 1, osc: [['sine', 200, 1, 0.001, 0.6, 30, 0.2], ['sine', 55, 0.5, 0.005, 0.4]], noise: [[0.08, 0.001, 0.015, 'highpass', 3000, 1]] },
    '808-snare': { gain: 0.85, osc: [['sine', 180, 0.5, 0.001, 0.15, 100, 0.05]], noise: [[0.6, 0.001, 0.2, 'highpass', 1500, 1]] },
    '808-hihat': { gain: 0.7, osc: [['square', 6000, 0.1, 0.001, 0.03, null, null, 60], ['square', 8000, 0.06, 0.001, 0.02, null, null, -30]], noise: [[0.35, 0.001, 0.05, 'highpass', 8000, 2.5]] },
    '808-clap': { gain: 0.8, osc: [], noise: [[0.4, 0.001, 0.008, 'bandpass', 2000, 4], [0.35, 0.006, 0.008, 'bandpass', 2000, 4], [0.3, 0.012, 0.008, 'bandpass', 2000, 4], [0.5, 0.02, 0.15, 'bandpass', 2500, 2]] },
    '808-tom': { gain: 0.85, osc: [['sine', 225, 0.85, 0.002, 0.4, 100, 0.1], ['sine', 450, 0.175, 0.002, 0.125, 200, 0.065]], noise: [[0.07, 0.001, 0.045, 'bandpass', 2250, 1]] },
    '808-crash': { gain: 0.75, osc: [['square', 4000, 0.06, 0.001, 0.15, null, null, 30], ['square', 5500, 0.04, 0.001, 0.1, null, null, -20], ['square', 8000, 0.06, 0.001, 0.12, null, null, -30]], noise: [[0.4, 0.001, 0.6, 'highpass', 4000, 0.8], [0.15, 0.001, 0.3, 'bandpass', 8000, 1.5]] },
    '808-ride': { gain: 0.65, osc: [['square', 5000, 0.1, 0.001, 0.08], ['square', 7000, 0.03, 0.001, 0.05, null, null, 15]], noise: [[0.2, 0.001, 0.4, 'highpass', 6000, 1]] }
  };
  // Pad -> recording, stand-in voice and electric voice. The electric kit follows the workbench's
  // default table: it has one 808 tom, shared by the high and mid tom, and a clap on the low tom.
  const PADS = {
    crash: { file: 'crash-01.wav', studio: 'crash', electronic: '808-crash' },
    tomHi: { file: 'tom-01.wav', studio: 'tom-hi', electronic: '808-tom' },
    ride: { file: 'ride-01.wav', studio: 'ride', electronic: '808-ride' },
    snare: { file: 'snare-01.wav', studio: 'snare', electronic: '808-snare' },
    tomMid: { file: 'tom-02.wav', studio: 'tom-mid', electronic: '808-tom' },
    hat: { file: 'hihat-closed.wav', studio: 'hihat-closed', electronic: '808-hihat' },
    kick: { file: 'kick-01.wav', studio: 'kick', electronic: '808-kick' },
    tomLo: { file: 'tom-03.wav', studio: 'tom-lo', electronic: '808-clap' }
  };
  const PAD_IDS = Object.keys(PADS);

  const CHORDS = [
    [130.8128, 155.5635, 195.9977, 233.0819],
    [103.8262, 130.8128, 155.5635, 195.9977],
    [87.3071, 103.8262, 130.8128, 155.5635],
    [116.5409, 146.8324, 174.6141, 207.6523]
  ];
  const clamp = (number, low, high) => Math.min(high, Math.max(low, number));

  // Where a recording really starts: leading samples below -80 dB are skipped (at most 100 ms of
  // them), keeping one millisecond before the first sound. Found once, when the file is decoded.
  function sampleVoice(buffer) {
    const limit = Math.min(buffer.length, Math.floor(buffer.sampleRate * 0.1));
    const channels = [];
    for (let index = 0; index < buffer.numberOfChannels; index += 1) channels.push(buffer.getChannelData(index));
    let onset = 0;
    while (onset < limit && channels.every((channel) => Math.abs(channel[onset]) < 0.0001)) onset += 1;
    return { buffer, offset: onset < limit ? Math.max(0, onset / buffer.sampleRate - 0.001) : 0 };
  }

  class BeatAudio {
    constructor() {
      this._ctx = null;
      this._master = null;
      // The accompaniment (backing, chord) goes through its own gain, so 关闭音乐 silences it, even what is
      // already scheduled, and leaves the drums, the keys and the click alone.
      this._accomp = null;
      this._accompOn = true;
      this._compressor = null;
      this._noise = null;
      this._voices = new Set();
      this._volume = 0.68;
      this._kit = 'studio';
      this._unlocking = null;
      this._bytes = new Map();
      this._samples = new Map();
      this._decoding = null;
      // The files are read as soon as the page loads, so they are ready to decode at the first tap.
      this._fetchSamples();
    }

    get now() { return this._ctx ? this._ctx.currentTime : 0; }
    get ready() { return !!this._ctx && this._ctx.state === 'running'; }
    get context() { return this._ctx; }
    // The bus compressor looks ahead 6 ms (measured 6.0 ms in Edge 157), so every voice is heard
    // that long after the time it was scheduled for. Callers that line a hit up with other audio
    // subtract this.
    get outputDelay() { return this._compressor ? 0.006 : 0; }
    // Which pads play their recording; the others play the synthesized stand-in.
    get sampleState() {
      return { total: PAD_IDS.length, loaded: PAD_IDS.filter((pad) => this._samples.has(pad)) };
    }

    _fetchSamples() {
      // A page opened straight from disk cannot read files; it keeps the synthesized stand-ins.
      if (typeof global.fetch !== 'function' || (global.location && global.location.protocol === 'file:')) return;
      PAD_IDS.forEach((pad) => {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = setTimeout(() => { if (controller) controller.abort(); }, 8000);
        const request = global.fetch(SAMPLE_DIR + PADS[pad].file, controller ? { signal: controller.signal } : undefined)
          .then((response) => {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.arrayBuffer();
          })
          .then((bytes) => (bytes.byteLength && bytes.byteLength <= MAX_SAMPLE_BYTES ? bytes : null))
          .catch(() => null);
        request.then(() => clearTimeout(timer));
        this._bytes.set(pad, request);
      });
    }

    // One missing or damaged file leaves the other pads' recordings in place.
    _decodeSamples(ctx) {
      this._samples = new Map();
      const jobs = [];
      this._bytes.forEach((pending, pad) => {
        jobs.push(pending.then(async (bytes) => {
          if (!bytes || this._ctx !== ctx) return;
          try {
            // decodeAudioData empties the buffer it is given; ours is kept for a later context.
            const buffer = await ctx.decodeAudioData(bytes.slice(0));
            if (this._ctx === ctx && buffer.length && buffer.duration > 0 && buffer.duration <= MAX_SAMPLE_SECONDS) {
              this._samples.set(pad, sampleVoice(buffer));
            }
          } catch (_) { /* this pad keeps its synthesized stand-in */ }
        }));
      });
      this._decoding = Promise.all(jobs);
    }

    // Call from a click / pointer / keyboard gesture before playing any voice.
    async unlock() {
      if (this._unlocking) return this._unlocking;
      this._unlocking = (async () => {
        if (!this._ctx || this._ctx.state === 'closed') {
          const Context = global.AudioContext || global.webkitAudioContext;
          if (!Context) throw new Error('当前浏览器不支持 Web Audio，请使用新版浏览器。');
          this._ctx = new Context({ latencyHint: 'interactive' });
          this._voices.clear();
          this._master = this._ctx.createGain();
          this._master.gain.value = this._volume;
          this._compressor = this._ctx.createDynamicsCompressor();
          this._compressor.threshold.value = -10;
          this._compressor.knee.value = 12;
          this._compressor.ratio.value = 12;
          this._compressor.attack.value = 0.003;
          this._compressor.release.value = 0.14;
          this._master.connect(this._compressor);
          this._compressor.connect(this._ctx.destination);
          this._accomp = this._ctx.createGain();
          this._accomp.gain.value = this._accompOn ? 1 : 0;
          this._accomp.connect(this._master);

          // Reuse one noise buffer. Each hit owns its source and amplitude envelope.
          this._noise = this._ctx.createBuffer(1, this._ctx.sampleRate * 2, this._ctx.sampleRate);
          const data = this._noise.getChannelData(0);
          for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
          this._decodeSamples(this._ctx);
        }
        // resume() is called before anything is awaited, while the tap still counts as a gesture.
        if (this._ctx.state !== 'running') await this._ctx.resume();
        if (this._ctx.state !== 'running') {
          throw new Error('声音尚未启用，请再次点击开始或鼓面。');
        }
        // Give the recordings a moment, so that the very first hit is already the real kit. Decoding
        // takes a few milliseconds; a slow or failed file is not waited for.
        if (this._decoding) await Promise.race([this._decoding, new Promise((resolve) => setTimeout(resolve, 150))]);
        return true;
      })();
      try { return await this._unlocking; }
      finally { this._unlocking = null; }
    }

    setVolume(value) {
      if (!Number.isFinite(Number(value))) return;
      this._volume = clamp(Number(value), 0, 1);
      if (this._master && this._ctx.state !== 'closed') {
        const at = this.now;
        const param = this._master.gain;
        param.cancelScheduledValues(at);
        param.setValueAtTime(param.value, at);
        param.linearRampToValueAtTime(this._volume, at + 0.015);
      }
    }

    // false: the accompaniment is silent (关闭音乐); the drums and the keys still sound.
    setAccompaniment(on) {
      this._accompOn = on !== false;
      if (this._accomp && this._ctx.state !== 'closed') {
        const at = this.now;
        const param = this._accomp.gain;
        param.cancelScheduledValues(at);
        param.setValueAtTime(param.value, at);
        param.linearRampToValueAtTime(this._accompOn ? 1 : 0, at + 0.03);
      }
    }

    setKit(kit) {
      this._kit = kit === 'electronic' ? 'electronic' : 'studio';
    }

    _time(when) {
      return Number.isFinite(when) ? Math.max(this.now, when) : this.now;
    }

    _voice(bus) {
      const output = this._ctx.createGain();
      output.gain.value = 1;
      output.connect(bus || this._master);
      const voice = { output, nodes: [output], sources: [], active: 0, disposed: false };
      this._voices.add(voice);
      return voice;
    }

    _node(voice, node) {
      voice.nodes.push(node);
      return node;
    }

    _dispose(voice) {
      if (voice.disposed) return;
      voice.disposed = true;
      voice.nodes.forEach((node) => { try { node.disconnect(); } catch (_) { /* already disconnected */ } });
      this._voices.delete(voice);
    }

    // `offset` (seconds into the buffer) is only for buffer sources.
    _start(voice, source, at, duration, offset) {
      voice.sources.push(source);
      voice.active += 1;
      source.onended = () => {
        voice.active -= 1;
        if (voice.active === 0) this._dispose(voice);
      };
      if (offset === undefined) source.start(at);
      else source.start(at, offset);
      source.stop(at + duration + 0.015);
    }

    _env(voice, at, duration, amplitude, attack = 0.003) {
      const gain = this._node(voice, this._ctx.createGain());
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(Math.max(0.0001, amplitude), at + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      return gain;
    }

    _tone(voice, at, duration, frequency, amplitude, type = 'sine', endFrequency) {
      const source = this._node(voice, this._ctx.createOscillator());
      source.type = type;
      source.frequency.setValueAtTime(frequency, at);
      if (Number.isFinite(endFrequency)) {
        source.frequency.exponentialRampToValueAtTime(endFrequency, at + Math.min(duration * 0.6, 0.13));
      }
      const envelope = this._env(voice, at, duration, amplitude);
      source.connect(envelope);
      envelope.connect(voice.output);
      this._start(voice, source, at, duration);
      return source;
    }

    // Envelope of one layer of a drum voice: straight up to its peak, then an exponential fall.
    _layerEnv(voice, at, peak, attack, decay) {
      const gain = this._node(voice, this._ctx.createGain());
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(peak, at + attack);
      gain.gain.exponentialRampToValueAtTime(0.00001, at + attack + decay);
      gain.gain.linearRampToValueAtTime(0, at + attack + decay + 0.005);
      return gain;
    }

    _synth(voice, at, sound) {
      sound.osc.forEach(([type, frequency, gain, attack, decay, endFrequency, glide, detune]) => {
        const source = this._node(voice, this._ctx.createOscillator());
        source.type = type;
        source.frequency.setValueAtTime(frequency, at);
        if (endFrequency && glide) source.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), at + glide);
        if (detune) source.detune.setValueAtTime(detune, at);
        const envelope = this._layerEnv(voice, at, gain, attack, decay);
        source.connect(envelope);
        envelope.connect(voice.output);
        this._start(voice, source, at, attack + decay);
      });
      sound.noise.forEach(([gain, attack, decay, filterType, filterFrequency, q]) => {
        const source = this._node(voice, this._ctx.createBufferSource());
        source.buffer = this._noise;
        source.loop = true;
        const filter = this._node(voice, this._ctx.createBiquadFilter());
        filter.type = filterType;
        filter.frequency.value = Math.min(filterFrequency, this._ctx.sampleRate * 0.49);
        filter.Q.value = q;
        const envelope = this._layerEnv(voice, at, gain, attack, decay);
        source.connect(filter);
        filter.connect(envelope);
        envelope.connect(voice.output);
        // A different stretch of the noise each time, so repeated hits are not identical.
        this._start(voice, source, at, attack + decay, Math.random() * this._noise.duration);
      });
    }

    _sample(voice, at, sample) {
      const source = this._node(voice, this._ctx.createBufferSource());
      source.buffer = sample.buffer;
      const duration = sample.buffer.duration - sample.offset;
      const envelope = this._node(voice, this._ctx.createGain());
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(1, at + Math.min(0.0005, duration / 4));
      envelope.gain.setValueAtTime(1, at + Math.max(duration / 2, duration - 0.003));
      envelope.gain.linearRampToValueAtTime(0, at + duration);
      source.connect(envelope);
      envelope.connect(voice.output);
      this._start(voice, source, at, duration, sample.offset);
    }

    hit(pad, velocity = 0.75, when) {
      if (!this.ready || !Object.prototype.hasOwnProperty.call(PADS, pad)) return false;
      const rawVelocity = Number.isFinite(Number(velocity)) ? Number(velocity) : 0.75;
      const level = clamp(rawVelocity, 0, 1);
      if (level === 0) return false;
      // Squared: a normal strike sits well below a hard one (0.10 + level^2 * 0.90; was 0.12 + level^1.25 * 0.88).
      const amplitude = 0.10 + Math.pow(level, 2) * 0.90;
      const at = this._time(when);
      const electronic = this._kit === 'electronic';
      const sound = SOUNDS[PADS[pad][electronic ? 'electronic' : 'studio']];
      const sample = electronic ? null : this._samples.get(pad);
      const voice = this._voice();
      // The strength of the hit is applied once, here; the layers keep their fixed balance.
      voice.output.gain.value = amplitude * sound.gain * KIT_LEVEL;
      if (sample) this._sample(voice, at, sample);
      else this._synth(voice, at, sound);
      return true;
    }

    tick(when, accent = false) {
      if (!this.ready) return false;
      const voice = this._voice();
      this._tone(voice, this._time(when), 0.035, accent ? 1320 : 880, accent ? 0.13 : 0.085, 'sine');
      return true;
    }

    // A quiet Cm7 – Abmaj7 – Fm7 – Bb progression; never supplies target drum hits.
    backing(chordIndex, when, duration = 0.4) {
      if (!this.ready) return false;
      const number = Number.isFinite(Number(chordIndex)) ? Math.trunc(Number(chordIndex)) : 0;
      const chord = CHORDS[((number % CHORDS.length) + CHORDS.length) % CHORDS.length];
      const length = clamp(Number(duration) || 0.4, 0.08, 8);
      const at = this._time(when);
      const voice = this._voice(this._accomp);

      this._tone(voice, at, length, chord[0] / 2, 0.115, 'sine');
      chord.forEach((frequency, index) => {
        const source = this._node(voice, this._ctx.createOscillator());
        source.type = 'triangle';
        source.frequency.value = frequency * 2;
        source.detune.value = index % 2 ? 3 : -3;
        const filter = this._node(voice, this._ctx.createBiquadFilter());
        filter.type = 'lowpass';
        filter.frequency.value = 1500;
        const envelope = this._env(voice, at, length, 0.045, Math.min(0.025, length / 3));
        source.connect(filter);
        filter.connect(envelope);
        envelope.connect(voice.output);
        this._start(voice, source, at, length);
      });
      return true;
    }

    // ---- the piano (the mat's back side): synthesized, no recordings ----------------------------------------
    // Three tones: 'grand' (struck strings: inharmonic partials, a felt hammer, a two-stage fall),
    // 'electric' (a tine piano by FM) and 'musicbox' (a comb, an octave up, bell-like).
    setPianoTone(tone) {
      this._pianoTone = tone === 'electric' || tone === 'musicbox' ? tone : 'grand';
    }

    // One partial: up in 2–3 ms, a quick first fall to `hold` of its peak, then the long fall to silence.
    _partial(voice, at, frequency, peak, decay, destination, type = 'sine', hold = 0.45, detune = 0) {
      if (!(frequency > 20 && frequency < this._ctx.sampleRate * 0.45) || peak <= 0) return null;
      const source = this._node(voice, this._ctx.createOscillator());
      source.type = type;
      source.frequency.setValueAtTime(frequency, at);
      if (detune) source.detune.setValueAtTime(detune, at);
      const gain = this._node(voice, this._ctx.createGain());
      const first = Math.min(0.16, decay * 0.18);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(peak, at + 0.0025);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * hold), at + 0.0025 + first);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      source.connect(gain);
      gain.connect(destination);
      this._start(voice, source, at, decay);
      return source;
    }

    _grand(voice, at, frequency, level) {
      // Low notes ring longer; a harder strike is brighter.
      const decay = clamp(3.6 - (frequency - 261.6) / 260, 1.4, 4.2);
      const filter = this._node(voice, this._ctx.createBiquadFilter());
      filter.type = 'lowpass';
      filter.Q.value = 0.6;
      const open = Math.min(this._ctx.sampleRate * 0.45, frequency * (5 + 11 * level));
      filter.frequency.setValueAtTime(open, at);
      filter.frequency.exponentialRampToValueAtTime(Math.max(frequency * 2.2, 400), at + 0.9);
      filter.connect(voice.output);
      const B = 0.00035;   // string stiffness: the upper partials sit a little sharp
      [1, 0.55, 0.34, 0.2, 0.13, 0.08, 0.05].forEach((amp, index) => {
        const n = index + 1;
        const f = n * frequency * Math.sqrt(1 + B * n * n);
        this._partial(voice, at, f, amp * 0.34 * (index ? 0.6 + 0.4 * level : 1), decay / (1 + 0.45 * index), filter, 'sine', index ? 0.38 : 0.5);
      });
      // A second string a little out of tune with the first: the slow beating of a real unison.
      this._partial(voice, at, frequency, 0.16, decay * 0.9, filter, 'triangle', 0.5, 1.6);
      // The felt hammer: a short knock of filtered noise.
      const knock = this._node(voice, this._ctx.createBufferSource());
      knock.buffer = this._noise;
      const band = this._node(voice, this._ctx.createBiquadFilter());
      band.type = 'bandpass';
      band.frequency.value = Math.min(4200, frequency * 6);
      band.Q.value = 1.1;
      const env = this._layerEnv(voice, at, 0.05 + 0.07 * level, 0.001, 0.035);
      knock.connect(band);
      band.connect(env);
      env.connect(voice.output);
      this._start(voice, knock, at, 0.04, Math.random() * this._noise.duration);
    }

    _electric(voice, at, frequency, level) {
      const decay = clamp(3 - (frequency - 261.6) / 300, 1.2, 3.2);
      const carrier = this._node(voice, this._ctx.createOscillator());
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(frequency, at);
      const modulator = this._node(voice, this._ctx.createOscillator());
      modulator.type = 'sine';
      modulator.frequency.setValueAtTime(frequency, at);
      const depth = this._node(voice, this._ctx.createGain());
      depth.gain.setValueAtTime(frequency * (1.2 + 2.6 * level), at);
      depth.gain.exponentialRampToValueAtTime(frequency * 0.12, at + 0.9);
      modulator.connect(depth);
      depth.connect(carrier.frequency);
      const gain = this._node(voice, this._ctx.createGain());
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(0.42, at + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.2, at + 0.25);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      carrier.connect(gain);
      gain.connect(voice.output);
      this._start(voice, carrier, at, decay);
      this._start(voice, modulator, at, decay);
      // The tine's metallic ping.
      this._partial(voice, at, frequency * 7.02, 0.05 * level, 0.25, voice.output, 'sine', 0.3);
      this._partial(voice, at, frequency * 2, 0.08, decay * 0.6, voice.output, 'sine', 0.5);
    }

    _musicBox(voice, at, frequency, level) {
      const f = frequency * 2, decay = clamp(2.2 - (f - 523) / 700, 0.9, 2.4);
      this._partial(voice, at, f, 0.36, decay, voice.output, 'sine', 0.55);
      this._partial(voice, at, f * 2.76, 0.1 + 0.06 * level, decay * 0.35, voice.output, 'sine', 0.35);
      this._partial(voice, at, f * 5.4, 0.05 * level, decay * 0.16, voice.output, 'sine', 0.3);
      this._partial(voice, at, f * 1.002, 0.1, decay * 0.9, voice.output, 'triangle', 0.5);
    }

    // midi: 60 is middle C (the mat's 1 / Do). Returns false until unlock().
    piano(midi, velocity = 0.75, when) {
      if (!this.ready) return false;
      const note = Number(midi);
      if (!Number.isFinite(note) || note < 21 || note > 108) return false;
      const level = clamp(Number.isFinite(Number(velocity)) ? Number(velocity) : 0.75, 0, 1);
      if (level === 0) return false;
      const frequency = 440 * Math.pow(2, (note - 69) / 12);
      const at = this._time(when);
      const voice = this._voice();
      voice.output.gain.value = (0.16 + Math.pow(level, 1.15) * 0.7) * KIT_LEVEL * PIANO_LEVEL;
      const tone = this._pianoTone || 'grand';
      if (tone === 'electric') this._electric(voice, at, frequency, level);
      else if (tone === 'musicbox') this._musicBox(voice, at, frequency, level);
      else this._grand(voice, at, frequency, level);
      return true;
    }

    // A soft accompaniment for the piano songs: the root an octave down and the chord as a quiet pad.
    // midis: the chord's notes (MIDI numbers); never supplies target notes.
    chord(midis, when, duration = 1.6) {
      if (!this.ready || !Array.isArray(midis) || !midis.length) return false;
      const notes = midis.map(Number).filter((n) => Number.isFinite(n) && n >= 24 && n <= 96);
      if (!notes.length) return false;
      const length = clamp(Number(duration) || 1.6, 0.1, 8);
      const at = this._time(when);
      const voice = this._voice(this._accomp);
      voice.output.gain.value = PIANO_LEVEL;
      const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
      this._tone(voice, at, length, hz(notes[0] - 12), 0.12, 'sine');
      notes.forEach((n, index) => {
        const source = this._node(voice, this._ctx.createOscillator());
        source.type = 'triangle';
        source.frequency.value = hz(n);
        source.detune.value = index % 2 ? 4 : -4;
        const filter = this._node(voice, this._ctx.createBiquadFilter());
        filter.type = 'lowpass';
        filter.frequency.value = 1400;
        const envelope = this._env(voice, at, length, 0.04, Math.min(0.06, length / 3));
        source.connect(filter);
        filter.connect(envelope);
        envelope.connect(voice.output);
        this._start(voice, source, at, length);
      });
      return true;
    }

    // Keep the audio context usable. This cancels scheduled future voices too.
    stop() {
      if (!this._ctx || this._ctx.state === 'closed') return;
      const at = this.now;
      this._voices.forEach((voice) => {
        voice.output.gain.cancelScheduledValues(at);
        voice.output.gain.setValueAtTime(voice.output.gain.value, at);
        voice.output.gain.linearRampToValueAtTime(0, at + 0.012);
        voice.sources.forEach((source) => {
          try { source.stop(at + 0.015); } catch (_) { /* already ended */ }
        });
      });
    }
  }

  BeatAudio.PADS = PAD_IDS.slice();
  global.BeatAudio = BeatAudio;
})(window);
