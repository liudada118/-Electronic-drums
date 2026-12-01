/* One full recording, played in step with the drum sounds. */
(() => {
  'use strict';
  // Seconds between where the two clock readings place a moment of the recording and where it really
  // enters the audio graph, per playback rate [rate, lag]. Measured twice, independently, in Edge 157
  // (2026-11-12) on both bundled songs. At normal speed the recording arrives 1.7 ms late and a
  // demonstration hit then lands within 1 ms of its beat. Slowed down, the pitch-preserving time
  // stretch delivers the recording about 29 ms ahead of the reported position and moves single
  // beats by roughly +/-10 ms, which no constant can remove; sped up, the mean is right and single
  // beats move by about +/-6 ms.
  // Other rates are not supported: the value does not vary smoothly between these three (at 0.9375,
  // interpolating was 9 ms off), so the app only offers these and an unknown rate takes the nearest.
  const GRAPH_LAG = [[0.75, -0.027], [1, 0.0017], [1.25, 0.002]];
  const lagFor = rate => GRAPH_LAG.reduce((best, entry) => (Math.abs(entry[0] - rate) < Math.abs(best[0] - rate) ? entry : best))[1];
  const READINGS = 40;      // about 0.7 s of frames; the median removes the 3-7 ms reading jitter
  const JUMP = 0.025;       // a larger change is a seek, a stall or a rate change, not jitter
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  // The seek behaviour described at realign() was measured in Chromium (Edge 157) only.
  const chromium = (() => {
    try {
      const brands = navigator.userAgentData && navigator.userAgentData.brands;
      if (Array.isArray(brands)) return brands.some(item => item.brand === 'Chromium');
      return /Chrom(e|ium)\//.test(navigator.userAgent) && !/Firefox|FxiOS/.test(navigator.userAgent);
    } catch (_) { return false; }
  })();

  class SyncPlayer {
    // mp3: { frames, sampleRate } of the file (MPEG-1 Layer III, 1152 samples per frame).
    constructor({ src, context, rate = 1, volume = 0.55, mp3, onEnded, onError }) {
      this.context = context;
      this.rate = clamp(Number(rate) || 1, 0.5, 2);
      this._lag = lagFor(this.rate);
      this._readings = [];
      this._offset = null;
      this._listeners = [];
      this._frames = chromium && mp3 && mp3.frames > 0 && mp3.sampleRate > 0 ? mp3.frames : 0;
      this._sampleRate = mp3 && mp3.sampleRate > 0 ? mp3.sampleRate : 44100;
      this._ahead = 0;      // seconds by which the reported position runs ahead of the audio since the last seek
      const element = this.element = new Audio();
      element.preload = 'auto';
      element.preservesPitch = true;
      element.defaultPlaybackRate = element.playbackRate = this.rate;
      element.src = src;
      // Through the drum graph, music and drums share one clock and one way out to the speakers,
      // so a scheduled drum hit can be placed on a beat of the recording to within a few ms.
      // A page opened from file:// may not read its own media into the graph (it would be silent),
      // so there the recording plays directly and the two clocks are matched by output latency.
      this.graph = false;
      if (location.protocol !== 'file:') {
        try {
          this._source = context.createMediaElementSource(element);
          this._gain = context.createGain();
          this._source.connect(this._gain);
          this._gain.connect(context.destination);
          this.graph = true;
        } catch (_) { this._source = this._gain = null; }
      }
      this.setVolume(volume);
      this._on('ended', () => { if (onEnded) onEnded(); });
      this._on('error', () => { if (onError) onError(element.error); });
      ['seeking', 'ratechange', 'pause', 'playing'].forEach(name => this._on(name, () => this._forget()));
    }

    _on(name, callback) {
      this.element.addEventListener(name, callback);
      this._listeners.push([name, callback]);
    }

    _forget() { this._readings.length = 0; this._offset = null; }

    get paused() { return this.element.paused; }
    get ended() { return this.element.ended; }
    get duration() { return Number.isFinite(this.element.duration) ? this.element.duration : 0; }
    // Asked to play, but the next audio has not arrived yet.
    get waiting() { return !this.element.paused && !this.element.ended && this.element.readyState < 3; }

    play() { return this.element.play(); }

    pause() { this.element.pause(); }

    // Call after a pause, before play(): continue from `position` (seconds of the recording) or up to
    // one MP3 frame (26 ms) before it. Playing on without a seek is exact only after a short pause:
    // once the browser has put a paused element to sleep (about 15 s), it restarts decoding at an MP3
    // frame boundary but keeps reporting the old position, and every cue after that is off by up to
    // 50 ms (measured: -24 ms after a 24 s pause). A seek does the same thing, but predictably:
    // decoding restarts at the frame that contains the target. So always seek, to the middle of a
    // frame, and remember how far the reported position then runs ahead of the audio.
    // Measured against this rule on 78 seeks: mean error 0.06 ms, largest 0.32 ms.
    realign(position) {
      const element = this.element;
      this._forget();
      if (!Number.isFinite(position)) position = element.currentTime - this._ahead;
      position = Math.max(0, position);
      if (!this._frames || !(this.duration > 0)) {
        // Another browser engine or an unknown file layout: a plain seek, without the correction.
        try { element.currentTime = position; } catch (_) { /* metadata not loaded yet */ }
        this._ahead = 0;
        return;
      }
      const perFrame = this.duration / this._frames;          // timeline seconds per MP3 frame
      // Frame j delivers the recording from sample 1152 * j - 528 on (the decoder's own delay is
      // already trimmed from the timeline): take the last frame that begins at or before `position`.
      const frame = Math.min(this._frames - 1, Math.floor((position * this._sampleRate + 528) / 1152));
      try {
        if (frame < 1) { element.currentTime = 0; this._ahead = 0; return; }
        const target = (frame + 0.5) * perFrame;
        element.currentTime = target;
        this._ahead = target - (1152 * frame - 528) / this._sampleRate;
      } catch (_) { this._ahead = 0; }
    }

    setVolume(value) {
      const volume = clamp(Number(value) || 0, 0, 1);
      if (this._gain) { this._gain.gain.value = volume; this.element.volume = 1; }
      else this.element.volume = volume;
    }

    // Call first thing in every animation frame while the recording runs (the browser caches
    // currentTime for the rest of the task): keeps the recording's clock linked to the drum clock.
    sample() {
      const element = this.element;
      if (!this.graph || element.paused || element.seeking) return;
      const position = element.currentTime;
      const offset = this.context.currentTime - position / this.rate;
      if (this._offset !== null && Math.abs(offset - this._offset) > JUMP) this._readings.length = 0;
      this._readings.push(offset);
      if (this._readings.length > READINGS) this._readings.shift();
      const sorted = this._readings.slice().sort((a, b) => a - b);
      this._offset = sorted[sorted.length >> 1];
    }

    _graphOffset() {
      return this._offset !== null ? this._offset : this.context.currentTime - this.element.currentTime / this.rate;
    }

    // Drum-clock time of the sound that leaves the speakers at performance time `at`.
    _heard(at) {
      const context = this.context;
      const now = context.currentTime;
      let heard = NaN;
      try {
        const stamp = context.getOutputTimestamp();
        if (stamp && stamp.performanceTime > 0) heard = stamp.contextTime + (at - stamp.performanceTime) / 1000;
      } catch (_) { /* older browsers */ }
      if (!(heard <= now + 0.02 && heard >= now - 0.5)) {
        heard = now - (context.baseLatency || 0) - (context.outputLatency || 0);
      }
      return heard;
    }

    // Position in the recording that is audible at performance time `at` (default: now).
    time(at) {
      const element = this.element;
      const now = performance.now();
      if (!Number.isFinite(at)) at = now;
      if (element.ended) return this.duration;
      if (element.paused || element.seeking) return Math.max(0, element.currentTime - this._ahead);
      const limit = this.duration || Infinity;
      if (!this.graph) return clamp(element.currentTime - this._ahead - clamp((now - at) / 1000, 0, 0.1) * this.rate, 0, limit);
      return clamp((this._heard(at) - this._graphOffset() - this._lag) * this.rate - this._ahead, 0, limit);
    }

    // Drum-clock time at which a sound has to start so that it is heard together with `position`.
    contextTimeAt(position) {
      if (this.graph) return (position + this._ahead) / this.rate + this._graphOffset() + this._lag;
      return this._heard(performance.now()) + (position + this._ahead - this.element.currentTime) / this.rate;
    }

    dispose() {
      const element = this.element;
      this._listeners.splice(0).forEach(([name, callback]) => element.removeEventListener(name, callback));
      element.pause();
      try {
        if (this._source) this._source.disconnect();
        if (this._gain) this._gain.disconnect();
      } catch (_) { /* already disconnected */ }
      element.removeAttribute('src');
      element.load();
      this._forget();
    }
  }

  window.BeatSyncPlayer = SyncPlayer;
})();
