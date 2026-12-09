/* BeatDrumInput: the sensor drum in the browser.

   Reads the drum's USB serial port with Web Serial (Edge or Chrome on a PC, page opened through
   http://127.0.0.1 or localhost), runs BeatSensor on the bytes and plays every hit through
   BeatLab.receiveHit, like a key or a tap. Its panel connects the drum, holds the settings of the
   processing, and is the monitor for the data: every point of the mat with its reading, and where
   each strike landed. Loaded after drum-sensor.js and app.js.

   The mat has two sides, the drums and a piano (drum-sensor.js: LAYOUTS). Which one is read is what
   the page is playing: BeatLab.instrument() at the start, then every 'beatlab:instrument' event.

   Inside the Android app this file does nothing: there the native module reads the drum. */
(function () {
  'use strict';
  if (window.ReactNativeWebView) return;
  const sensor = window.BeatSensor;
  if (!sensor) return;

  const browserSerial = navigator.serial && typeof navigator.serial.requestPort === 'function' ? navigator.serial : null;
  const localSerial = window.BeatLocalSerial && window.BeatLocalSerial.supported ? window.BeatLocalSerial : null;
  // Web Bluetooth (M2P2 notifications); drum-bluetooth.js is loaded just before this file.
  const bluetooth = window.BeatBluetooth && window.BeatBluetooth.supported && window.BeatBluetooth.supported() ? window.BeatBluetooth : null;
  const btClient = bluetooth ? bluetooth.createClient(null, {}) : null;
  const STORE = 'beatlab-sensor';
  const BAUD_RATES = [1000000, 921600, 460800, 230400, 115200];
  const BUFFER_BYTES = 1 << 16;        // the port's read buffer; the default of 255 bytes holds 2.5 ms of data
  const RECORD_SECONDS = 15;
  const NUMBERS_FROM = 20;             // CSS pixels a point needs before its reading is written into it
  const STRIKE_FRAMES = 6;             // frames after the first in which a strike is followed to its strongest one
  const STRIKES_KEPT = 30;
  const STRIKES_LISTED = 10;
  const MARK_MS = 1500;                // how long the live picture keeps the mark of the last strike
  // The picture has a row of column numbers on top and a column of row numbers on the left.
  const GRID_COLS = sensor.COLS + 1;
  const GRID_ROWS = sensor.ROWS + 1;
  // Zones as the player sees them on the drum side of the mat: the sensor's own picture mirrored.
  const ZONE_ROWS = [[2, 1, 0], [4, 3], [7, 6, 5]];
  const PAD_INFO = {
    crash: ['碎音镲', '碎镲', '#e8ebf0'], tomHi: ['高音通鼓', '高通', '#f0a8cf'], ride: ['叮叮镲', '叮镲', '#86cdea'], snare: ['军鼓', '军鼓', '#a5dbca'],
    tomMid: ['中音通鼓', '中通', '#bdacf0'], hat: ['踩镲', '踩镲', '#e7cf90'], kick: ['底鼓', '底鼓', '#ff8968'], tomLo: ['低音通鼓', '低通', '#8fa4ee'],
  };
  // Stream errors after which the port goes on with a new stream; anything else means the drum is gone.
  const RECOVERABLE = ['BufferOverrunError', 'BreakError', 'FramingError', 'ParityError'];
  const defaults = Object.assign({}, sensor.DEFAULTS, { baudRate: 1000000, transport: localSerial ? 'local' : browserSerial ? 'browser' : 'bluetooth', autoConnect: true, view: 'processed', hold: false, side: 'drum' });

  const $ = (selector, root = document) => root.querySelector(selector);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const zoneLabel = (zone) => String(zone + 1).padStart(2, '0');
  const two = (value) => String(value).padStart(2, '0');
  const rowOf = (cell) => Math.floor(cell / sensor.COLS);
  const columnOf = (cell) => cell % sensor.COLS;

  function padInfo(pad) {
    const page = window.BeatLab && Array.isArray(window.BeatLab.pads) ? window.BeatLab.pads.find((item) => item.id === pad) : null;
    const key = window.BeatPiano ? window.BeatPiano.keyOf(pad) : null;
    const known = PAD_INFO[pad];
    if (page) return { name: page.name, short: page.short || page.name, color: page.color };
    if (key) return { name: `${key.num} ${key.solfa}`, short: key.num, color: key.color };
    return known ? { name: known[0], short: known[1], color: known[2] } : { name: pad, short: pad, color: '#a9a4c6' };
  }
  // The side of the mat being read, and a zone of it (or of the side a strike was read on).
  // A BeatSensor without sides (an older copy, or a stand-in in a test) is the drum side alone.
  const DRUM_SIDE = sensor.LAYOUTS ? sensor.LAYOUTS.drum : { name: 'drum', pads: sensor.ZONE_PADS, zoneOfCell: sensor.ZONE_OF_CELL, zoneCells: sensor.ZONE_CELLS };
  const sideNamed = (name) => (sensor.LAYOUTS && sensor.LAYOUTS[name]) || DRUM_SIDE;
  const layout = () => pipeline.layout || DRUM_SIDE;
  const piano = () => layout().name === 'piano';
  const zoneInfo = (zone, side) => padInfo((side ? sideNamed(side) : layout()).pads[zone]);

  function loadSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (_) { saved = {}; }
    const settings = Object.assign({}, defaults);
    if (typeof saved.strict === 'boolean') settings.strict = saved.strict;
    if (Number.isFinite(saved.noiseFloor)) settings.noiseFloor = clamp(Math.round(saved.noiseFloor), 0, 255);
    if (Number.isFinite(saved.sensitivity)) settings.sensitivity = clamp(saved.sensitivity, 0, 1);
    if (Number.isFinite(saved.retriggerMs)) settings.retriggerMs = clamp(saved.retriggerMs, 30, 150);
    if (BAUD_RATES.includes(saved.baudRate)) settings.baudRate = saved.baudRate;
    if (typeof saved.autoConnect === 'boolean') settings.autoConnect = saved.autoConnect;
    if (saved.transport === 'browser' || (saved.transport === 'local' && localSerial) || (saved.transport === 'bluetooth' && bluetooth)) settings.transport = saved.transport;
    if (saved.view === 'raw' || saved.view === 'processed') settings.view = saved.view;
    if (typeof saved.hold === 'boolean') settings.hold = saved.hold;
    if (saved.side === 'drum' || saved.side === 'front') settings.side = saved.side;
    return settings;
  }

  const settings = loadSettings();
  let serial = settings.transport === 'local' ? localSerial : settings.transport === 'browser' ? browserSerial : null;
  const transportReady = () => (settings.transport === 'bluetooth' ? !!bluetooth : !!serial);
  let localPorts = [], selectedPath = '', portsMessage = '', portsLoading = false, portsGeneration = 0;
  const saveSettings = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch (_) { /* storage full or blocked */ } };
  const msPerByte = () => 10000 / settings.baudRate;       // ten bits on the wire for every byte

  let status = 'idle';         // idle | connecting | connected | closing | error
  let message = '';
  let port = null;             // the owned/opening port; retained if closing fails
  let activeReader = null;
  let loop = null;             // the running read loop, as a promise
  let manualOff = false;       // the user disconnected on purpose: do not reconnect behind their back
  let generation = 0;
  let pendingConnect = null;
  let closing = null;
  let overruns = 0;            // times the browser lost bytes because they were not taken in time
  let dialog = null;
  let drawing = 0;
  let lastDraw = 0;
  let lastInfo = 0;
  let infoStale = true;        // the strike texts have to be written again
  let pointerCell = -1;
  let geometry = { cell: 10, ratio: 1 };   // a point in canvas pixels, canvas pixels per CSS pixel
  // The last RECORD_SECONDS of raw bytes, in a buffer of a fixed size: new bytes overwrite the
  // oldest ones. A list of the chunks as they came would have to drop one from its front for every
  // read, and the port delivers a few thousand reads a second — that stalls the page.
  let record = new Uint8Array(0);
  let recordAt = 0;            // where the next byte goes
  let recordFilled = 0;        // bytes in it; once it is full, the oldest byte is at recordAt
  let strikes = [];            // the last strikes, newest last
  let strikeCount = 0;
  let selected = null;         // id of the strike picked from the list, if any
  const rate = { frames: 0, bytes: 0, at: 0, fps: 0, bps: 0 };
  const zoneHitAt = sensor.ZONE_PADS.map(() => 0);

  const pipeline = sensor.createPipeline(Object.assign({}, settings, { msPerByte: msPerByte(), onHit, onFrame }));

  let toastTimer = 0;
  function toast(text) {
    const element = $('#toast');
    if (!element) return;
    element.textContent = text;
    element.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('visible'), 3200);
  }

  // A strike is first seen on the frame where its zone jumps, which may be before the pressure is
  // at its highest. The record starts with that frame and is moved on to the strongest of the next
  // few frames, so what is shown is the strike at its fullest.
  function onHit(hit) {
    const now = performance.now();
    const previous = strikes[strikes.length - 1];
    zoneHitAt[hit.zone] = now;
    strikes.push({
      id: ++strikeCount, zone: hit.zone, pad: hit.pad, layout: hit.layout, velocity: hit.velocity, rise: hit.rise, time: hit.time,
      clock: new Date(), gap: previous ? hit.time - previous.time : null, markedAt: now,
      baseline: hit.baseline, position: hit.position,
      raw: Uint8Array.from(pipeline.raw), cells: Uint8Array.from(pipeline.cells), energy: pipeline.levels[hit.zone],
      frames: 0, open: true,
    });
    if (strikes.length > STRIKES_KEPT) strikes.shift();
    infoStale = true;
    if (window.BeatLab) window.BeatLab.receiveHit({ pad: hit.pad, velocity: hit.velocity, at: hit.time });
  }

  function onFrame() {
    for (let index = strikes.length - 1; index >= 0; index -= 1) {
      const strike = strikes[index];
      if (!strike.open) break;                         // older ones were closed before this one
      strike.frames += 1;
      const energy = pipeline.levels[strike.zone];
      if (strike.frames > 1 && energy > strike.energy) {
        strike.energy = energy;
        strike.raw.set(pipeline.raw);
        strike.cells.set(pipeline.cells);
        strike.position = sensor.locate(pipeline.cells, strike.baseline, sideNamed(strike.layout).zoneCells[strike.zone]) || strike.position;
        infoStale = true;
      }
      if (strike.frames > STRIKE_FRAMES) strike.open = false;
    }
  }

  function onBytes(bytes, now) {
    for (let offset = 0; offset < bytes.length;) {
      const piece = Math.min(bytes.length - offset, record.length - recordAt);
      record.set(bytes.subarray(offset, offset + piece), recordAt);
      offset += piece;
      recordAt = (recordAt + piece) % record.length;
      recordFilled = Math.min(record.length, recordFilled + piece);
    }
    pipeline.push(bytes, now);
  }

  // ---------- the port ----------

  function setStatus(next, text) {
    const before = status;
    status = next;
    message = text || '';
    if (next === 'idle') delete document.documentElement.dataset.sensor;
    else document.documentElement.dataset.sensor = next;
    if (before === 'connected' && next !== 'connected') {
      if (window.BeatLab && window.BeatLab.pause) window.BeatLab.pause();
      toast(message || '鼓已断开，演奏已暂停');
    } else if (before !== 'connected' && next === 'connected') {
      toast('鼓已连接，敲一下试试');
    } else if (next === 'error' && message) {
      toast(message);
    }
    infoStale = true;
    render();
  }

  // A new connection starts from nothing: no unfinished frame, no strikes from the last time.
  function resetSession() {
    overruns = 0;
    record = new Uint8Array(Math.max(1, Math.ceil(RECORD_SECONDS * settings.baudRate / 10)));
    recordAt = 0;
    recordFilled = 0;
    strikes = [];
    strikeCount = 0;
    selected = null;
    rate.frames = 0; rate.bytes = 0; rate.at = performance.now(); rate.fps = 0; rate.bps = 0;
  }

  // `chosen` is a port the page may already use; without it the browser asks the user to pick one,
  // which only works from a click.
  function connect(chosen) {
    if (settings.transport === 'bluetooth') return connectBluetooth();
    if (!serial || pendingConnect || closing || port || status === 'connecting' || status === 'connected') return Promise.resolve();
    const run = ++generation;
    manualOff = false;
    setStatus('connecting', '');
    let target = chosen || null;
    let choosing = !target;
    const task = (async () => {
      try {
        if (!target) target = await serial.requestPort(settings.transport === 'local' ? { path: selectedPath || undefined } : undefined);
        if (run !== generation) return;
        choosing = false;
        // Own the attempt before open() settles so disconnect() can close a late success.
        port = target;
        await target.open({ baudRate: settings.baudRate, bufferSize: BUFFER_BYTES });
        if (run !== generation) return;
      } catch (error) {
        if (run !== generation) return;
        if (port === target) port = null;
        // NotFoundError: the list was closed without a choice. Anything else: the browser did not show the list.
        if (settings.transport === 'local') setStatus('error', error.message || '本机连接失败。请检查预览服务是否已经重启。');
        else if (choosing && error && error.name === 'NotFoundError') setStatus('idle', '');
        else setStatus('error', choosing
          ? '浏览器没有弹出串口列表。请直接点“连接鼓”按钮；如果仍然没有，检查浏览器是否禁止了本页面使用串口。'
          : '打不开这个串口。它可能正被别的程序或别的标签页占用，关掉它们再点“连接鼓”。');
        return;
      }
      if (settings.transport === 'local' && target.path) {
        selectedPath = target.path;
        if (!localPorts.some(item => item.path === target.path)) localPorts.push({ path: target.path, label: target.label || target.path });
      }
      pipeline.reset();
      pipeline.configure({ msPerByte: msPerByte() });
      resetSession();
      setStatus('connected', '');
      loop = readLoop(target);
    })();
    const settled = task.finally(() => { if (pendingConnect === settled) pendingConnect = null; });
    pendingConnect = settled;
    return settled;
  }

  // Bluetooth: no port, no baud rate. drum-bluetooth.js opens the chooser from this click, subscribes
  // to the drum's notifications and turns them into UART frames for the same pipeline.
  function connectBluetooth() {
    if (!btClient || pendingConnect || closing || status === 'connecting' || status === 'connected') return Promise.resolve();
    const run = ++generation;
    manualOff = false;
    setStatus('connecting', '');
    const task = (async () => {
      try {
        await btClient.connect({
          onBytes: (bytes, at) => { if (run === generation) onBytes(bytes, Number.isFinite(at) ? at : performance.now()); },
          onSixteenBit: () => {
            if (run === generation) toast('鼓发来的是 16 位压力数据：这里只接收 8 位，请把设备的 BYTES 设为 1。');
          },
          onDisconnect: () => { if (run === generation) closeBluetooth('error', '鼓的连接断了。检查电量和配对，再点“连接鼓”。'); },
        });
      } catch (error) {
        if (run !== generation) return;
        if (error && error.code === 'bleUnsupported') { setStatus('error', '这个浏览器没有蓝牙接口。请用电脑上的 Chrome 或 Edge。'); return; }
        if (error && error.code === 'bleInsecure') { setStatus('error', '蓝牙只能在 https 或本机地址（127.0.0.1）的页面上使用。'); return; }
        setStatus('error', (error && error.message) || '蓝牙连接失败，再试一次。');
        return;
      }
      if (run !== generation) { btClient.disconnect(); return; }
      pipeline.reset();
      pipeline.configure({ msPerByte: 0 });      // notification times are when the page took them
      resetSession();
      setStatus('connected', '');
    })();
    const settled = task.finally(() => { if (pendingConnect === settled) pendingConnect = null; });
    pendingConnect = settled;
    return settled;
  }

  function closeBluetooth(finalStatus, text) {
    if (closing) return closing;
    ++generation;
    setStatus('closing', '正在断开鼓，请稍候…');
    const task = (async () => {
      try { if (btClient) await btClient.disconnect(); } catch (_) { /* the link is already gone */ }
      setStatus(finalStatus, text);
    })();
    const settled = task.finally(() => { if (closing === settled) closing = null; });
    closing = settled;
    return settled;
  }

  async function readLoop(target) {
    let stop = false;
    while (!stop && port === target && target.readable) {
      let reader = null;
      try {
        reader = target.readable.getReader();
        activeReader = reader;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) { stop = true; break; }
          if (value && value.length) onBytes(value, performance.now());
        }
      } catch (error) {
        if (error && RECOVERABLE.includes(error.name)) overruns += 1;
        else stop = true;
      } finally {
        if (activeReader === reader) activeReader = null;
        try { if (reader) reader.releaseLock(); } catch (_) { /* already released */ }
      }
    }
    if (port !== target) return;           // disconnect() is closing it
    await closeConnection('error', '鼓的连接断了。检查 USB 线，再点“连接鼓”。', true);
  }

  function closeConnection(finalStatus, text, fromReadLoop = false) {
    if (closing) return closing;
    ++generation;
    const target = port;
    const opening = pendingConnect;
    const reader = activeReader;
    const reading = fromReadLoop ? null : loop;
    port = null;
    if (!target && !opening) { setStatus(finalStatus, text); return Promise.resolve(); }
    setStatus('closing', '正在断开鼓，请稍候…');
    const task = (async () => {
      // Do not close a port until an in-flight open() and its reader have settled.
      try { if (opening) await opening; } catch (_) { /* the connect attempt reports its own failure */ }
      try { if (reader) await reader.cancel(); } catch (_) { /* wait for the loop before closing */ }
      try { if (reading) await reading; } catch (_) { /* the reader has released its lock */ }
      try { if (target) await target.close(); }
      catch (_) {
        if (target.readable || target.writable || target.isOpen === true) {
          port = target;
          setStatus('error', '串口尚未关闭。请点“重试断开”，确认关闭后再连接。');
          return;
        }
        // A removed/already-closed port exposes no streams and has nothing left to release.
      }
      loop = null;
      setStatus(finalStatus, text);
    })();
    const settled = task.finally(() => { if (closing === settled) closing = null; });
    closing = settled;
    return settled;
  }

  function disconnect() {
    manualOff = true;
    if (settings.transport === 'bluetooth') return closeBluetooth('idle', '');
    return closeConnection('idle', '');
  }

  // A drum the page was allowed to use before is opened without asking: after a reload, and when
  // it is plugged in again. Bluetooth always asks (the chooser needs a click), so it never does this.
  async function autoConnect(candidate) {
    if (settings.transport === 'bluetooth' || !serial || !settings.autoConnect || manualOff || pendingConnect || closing || port) return;
    const run = generation;
    let target = candidate || null;
    if (!target) {
      let ports = [];
      try { ports = await serial.getPorts(); } catch (_) { return; }
      if (ports.length !== 1) return;      // none allowed yet, or several: the user chooses
      target = ports[0];
    }
    if (run !== generation || !settings.autoConnect || manualOff || pendingConnect || closing || port) return;
    return connect(target);
  }

  // ---------- what the panel says ----------

  async function refreshPorts() {
    if (!localSerial || settings.transport !== 'local' || port || pendingConnect || closing) return;
    const run = ++portsGeneration;
    portsLoading = true;
    portsMessage = '正在查找串口…';
    renderPorts();
    try {
      const found = await localSerial.listPorts();
      if (run !== portsGeneration || settings.transport !== 'local') return;
      localPorts = found;
      if (!found.some(item => item.path === selectedPath)) selectedPath = found.length === 1 ? found[0].path : '';
      portsMessage = found.length ? '' : '没有找到串口。插好鼓后点“刷新”。';
    } catch (error) {
      if (run !== portsGeneration || settings.transport !== 'local') return;
      localPorts = []; selectedPath = '';
      portsMessage = error.message || '本机串口服务未响应，请重启 serve.py。';
    } finally {
      if (run === portsGeneration) { portsLoading = false; renderPorts(); }
    }
  }

  function renderPorts() {
    if (!dialog) return;
    const local = settings.transport === 'local';
    const busy = !!(port || pendingConnect || closing);
    $('#sp-local-row', dialog).hidden = !local;
    $('#sp-port-note', dialog).hidden = !local;
    const select = $('#sp-port', dialog);
    select.innerHTML = '<option value="">选择鼓的串口</option>' + localPorts.map(item => `<option value="${escapeHtml(item.path)}">${escapeHtml(item.path)} · ${escapeHtml(item.label || item.path)}</option>`).join('');
    select.value = selectedPath;
    select.disabled = busy || portsLoading;
    $('#sp-refresh', dialog).disabled = busy || portsLoading;
    $('#sp-port-note', dialog).textContent = portsMessage;
  }

  // A strike without a landing spot (nothing found in its zone) reads as —, rather than stopping the panel.
  const place = (row, column, digits = 0) => (Number.isFinite(row) && Number.isFinite(column) ? `行 ${row.toFixed(digits)} · 列 ${column.toFixed(digits)}` : '—');
  const placeOfCell = (cell) => (cell >= 0 ? `${place(rowOf(cell), columnOf(cell))} · 通道 CH ${sensor.channelOf(cell)}` : '—');
  const strikeName = (strike) => `第 ${strike.id} 次 · ${zoneLabel(strike.zone)} ${zoneInfo(strike.zone, strike.layout).name}`;

  /** The strike the picture is held on, or null while it shows the live data. */
  function heldStrike() {
    if (selected !== null) return strikes.find((strike) => strike.id === selected) || null;
    return settings.hold && strikes.length ? strikes[strikes.length - 1] : null;
  }

  function statusLine() {
    if (settings.transport === 'bluetooth') {
      if (!bluetooth) return '这个浏览器用不了蓝牙。请在电脑上用 Chrome 或 Edge，通过 https 或 http://127.0.0.1 打开本页面。';
      if (status === 'connected') return rate.fps > 0 ? `已连接 · 每秒约 ${Math.round(rate.fps)} 帧（蓝牙通知）` : '已连接，正在等鼓的数据…一直没数据的话，确认鼓开着并且已经配对。';
      if (status === 'connecting') return '正在连接…在浏览器弹出的蓝牙列表里选鼓，再确认。';
      if (message) return message;
      return '打开鼓的电源，点“连接鼓”，在浏览器弹出的列表里选它。服务 FFF0、通知 FFF1，不需要波特率。';
    }
    if (!serial) return '这个浏览器读不了串口。请在电脑上用 Edge 或 Chrome，通过 http://127.0.0.1:8765 打开本页面。';
    if (status === 'connected') {
      if (!(rate.fps > 0)) return '已连接，正在等鼓的数据…一直没有的话，检查波特率。';
      return `已连接 · 每秒 ${Math.round(rate.fps)} 帧`;
    }
    if (status === 'connecting') return settings.transport === 'local' ? '正在连接鼓…' : '正在连接…在浏览器弹出的列表里选鼓的串口（名字里通常有 USB 和 SERIAL），再点“连接”。';
    if (message) return message;
    return settings.transport === 'local' ? '把鼓的 USB 线插到这台电脑上，选择串口，再点“连接鼓”。' : '把鼓的 USB 线插到这台电脑上，点“连接鼓”，在弹出的列表里选它的串口。';
  }

  // The eight cards of the side being read: the drum's 3-2-3, or the piano's eight keys in a row.
  function zoneCardsHTML() {
    if (piano()) return layout().pads.map((_, zone) => `<div class="sp-zone key" data-zone="${zone}"><span>${escapeHtml(zoneInfo(zone).name)}</span><div class="sp-meter"><i></i><b></b></div></div>`).join('');
    return ZONE_ROWS.map((row) => row.map((zone) => `<div class="sp-zone${row.length === 2 ? ' wide' : ''}" data-zone="${zone}"><span>${zoneLabel(zone)} ${escapeHtml(zoneInfo(zone).name)}</span><div class="sp-meter"><i></i><b></b></div></div>`).join('')).join('');
  }

  function build() {
    dialog = document.createElement('dialog');
    dialog.id = 'sensor-panel';
    dialog.setAttribute('aria-labelledby', 'sensor-panel-title');
    const choice = (name, label, options) => `<div class="segmented" role="group" aria-label="${label}">${options.map(([value, text]) => `<button type="button" data-sp-${name}="${value}">${text}</button>`).join('')}</div>`;
    dialog.innerHTML = `<div class="sp-body">
      <div class="sp-top"><h2 id="sensor-panel-title">传感器鼓</h2><button type="button" class="icon-btn" data-sp="close" aria-label="关闭">×</button></div>
      <div class="sp-layout">
        <div class="sp-connect">
          <p class="sp-status" id="sp-status" role="status"></p>
          <div class="sp-row sp-transport-row"><label for="sp-transport">连接方式</label><select id="sp-transport"><option value="local" ${localSerial ? '' : 'disabled'}>本机连接（推荐）</option><option value="browser" ${browserSerial ? '' : 'disabled'}>浏览器直连</option><option value="bluetooth" ${bluetooth ? '' : 'disabled'}>蓝牙连接</option></select></div>
          <p class="hint" id="sp-mode-note"></p>
          <div class="sp-row" id="sp-local-row"><label for="sp-port">串口</label><select id="sp-port"><option value="">选择鼓的串口</option></select><button type="button" class="btn ghost" data-sp="refresh" id="sp-refresh">刷新</button></div>
          <p class="hint" id="sp-port-note" role="status"></p>
          <div class="sp-row" id="sp-baud-row"><label for="sp-baud" id="sp-baud-label">波特率</label><select id="sp-baud">${BAUD_RATES.map((value) => `<option value="${value}">${value}</option>`).join('')}</select><button type="button" class="btn" data-sp="connect" id="sp-connect">连接鼓</button></div>
        </div>
        <div class="sp-main">
          <h3>传感器数据</h3>
          <div class="sp-tools">
            ${choice('view', '图上写哪一种数值', [['processed', '处理后的数值'], ['raw', '原始读数']])}
            ${choice('hold', '图上是实时数据还是停在击打的时候', [['live', '实时'], ['hit', '停在击打瞬间']])}
            <div id="sp-side-choice">${choice('side', '从哪一面看', [['drum', '鼓面视角'], ['front', '传感器正面']])}</div>
          </div>
          <p class="sp-shown" id="sp-shown" role="status"></p>
          <p class="sp-last" id="sp-last"></p>
          <div class="sp-view">
          <div class="sp-picture">
          <div class="sp-mat"><span class="sp-band" aria-hidden="true">走线带</span><canvas id="sp-map" role="img" aria-label="传感器 22 行 32 列每个点的读数、八个鼓区和击打落点"></canvas></div>
          <p class="hint" id="sp-readout"></p>
          </div>
          <div class="sp-info">
            <section class="sp-card" id="sp-hit" aria-live="polite"></section>
            <section class="sp-card" id="sp-now"></section>
            <section class="sp-card" id="sp-hits"></section>
          </div>
          </div>
          <p class="hint" id="sp-side-note"></p>
        </div>
        <div class="sp-side">
          <h3>数据处理</h3>
          <label class="sp-check"><input type="checkbox" id="sp-strict"> 只接受完整的帧（缺了字节的帧直接丢掉）</label>
          <div class="sp-field"><div class="sp-label"><label for="sp-noise">底噪扣除</label><output id="sp-noise-label"></output></div><input type="range" id="sp-noise" min="0" max="255" step="1"></div>
          <p class="hint">每个点的读数（0–255）都先减去这个数，再用来显示和识别击打。</p>
          <h3>击打识别</h3>
          <div class="sp-zones" id="sp-zones">${zoneCardsHTML()}</div>
          <p class="hint" id="sp-zones-note"></p>
          <div class="sp-field"><div class="sp-label"><label for="sp-sensitivity">灵敏度</label><output id="sp-sensitivity-label"></output></div><input type="range" id="sp-sensitivity" min="0" max="100" step="1"></div>
          <div class="sp-field"><div class="sp-label"><label for="sp-retrigger">连击间隔</label><output id="sp-retrigger-label"></output></div><input type="range" id="sp-retrigger" min="30" max="150" step="5"></div>
          <h3>实测数据</h3>
          <dl class="sp-stats" id="sp-stats"></dl>
          <label class="sp-check"><input type="checkbox" id="sp-auto"> 刷新页面或重新插上鼓后自动连接</label>
          <div class="sp-footer"><button type="button" class="btn ghost" data-sp="save">保存最近 ${RECORD_SECONDS} 秒的原始数据</button><p class="hint" id="sp-note" role="status"></p></div>
        </div>
      </div>
    </div>`;
    document.body.appendChild(dialog);

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) { closePanel(); return; }
      const target = event.target.closest('button');
      if (!target) return;
      const data = target.dataset;
      if (data.spView) settings.view = data.spView;
      else if (data.spSide) settings.side = data.spSide;
      else if (data.spHold) { settings.hold = data.spHold === 'hit'; selected = null; }
      else if (data.strike) { selected = Number(data.strike); }
      else if (data.sp === 'close') { closePanel(); return; }
      else if (data.sp === 'save') { saveRecording(); return; }
      else if (data.sp === 'refresh') { refreshPorts(); return; }
      else if (data.sp === 'connect') { if (port || status === 'connected') disconnect(); else connect(); return; }
      else return;
      saveSettings();
      infoStale = true;
      render();
    });
    dialog.addEventListener('change', (event) => {
      const target = event.target;
      if (target.id === 'sp-baud') { settings.baudRate = Number(target.value); saveSettings(); }
      else if (target.id === 'sp-port') { selectedPath = target.value; }
      else if (target.id === 'sp-transport') {
        if (port || pendingConnect || closing) { render(); return; }
        ++generation; ++portsGeneration; portsLoading = false;
        const value = target.value;
        if (value === 'local' && localSerial) settings.transport = 'local';
        else if (value === 'browser' && browserSerial) settings.transport = 'browser';
        else if (value === 'bluetooth' && bluetooth) settings.transport = 'bluetooth';
        serial = settings.transport === 'local' ? localSerial : settings.transport === 'browser' ? browserSerial : null;
        manualOff = true;
        saveSettings(); setStatus('idle', ''); refreshPorts();
      }
      else if (target.id === 'sp-strict') { settings.strict = target.checked; saveSettings(); pipeline.configure({ strict: settings.strict }); }
      else if (target.id === 'sp-auto') { settings.autoConnect = target.checked; saveSettings(); }
    });
    dialog.addEventListener('input', (event) => {
      const target = event.target;
      if (target.id === 'sp-noise') settings.noiseFloor = clamp(Math.round(Number(target.value)) || 0, 0, 255);
      else if (target.id === 'sp-sensitivity') settings.sensitivity = Number(target.value) / 100;
      else if (target.id === 'sp-retrigger') settings.retriggerMs = Number(target.value);
      else return;
      saveSettings();
      pipeline.configure(settings);
      renderSliders();
    });
    // Keys pressed in the panel are for the panel: the pages behind it would play drums or resume a song.
    dialog.addEventListener('keydown', (event) => event.stopPropagation());
    dialog.addEventListener('close', () => cancelAnimationFrame(drawing));
    const canvas = $('#sp-map', dialog);
    canvas.addEventListener('pointermove', (event) => {
      const box = canvas.getBoundingClientRect();
      const shown = Math.floor((event.clientX - box.left) / box.width * GRID_COLS) - 1;
      const row = Math.floor((event.clientY - box.top) / box.height * GRID_ROWS) - 1;
      pointerCell = shown >= 0 && shown < sensor.COLS && row >= 0 && row < sensor.ROWS ? row * sensor.COLS + columnAt(shown) : -1;
    });
    canvas.addEventListener('pointerleave', () => { pointerCell = -1; });
  }

  function openPanel() {
    const pageDialog = $('#dialog');
    if (pageDialog && pageDialog.open) pageDialog.close();
    if (!dialog) build();
    if (window.BeatLab && window.BeatLab.pause) window.BeatLab.pause();
    $('#sp-note', dialog).textContent = '';
    infoStale = true;
    render();
    if (!dialog.open) dialog.showModal();
    refreshPorts();
    cancelAnimationFrame(drawing);
    lastDraw = 0;
    drawing = requestAnimationFrame(frame);
  }

  function closePanel() {
    if (dialog && dialog.open) dialog.close();
  }

  function renderSliders() {
    $('#sp-noise', dialog).value = String(settings.noiseFloor);
    $('#sp-noise-label', dialog).textContent = String(settings.noiseFloor);
    $('#sp-sensitivity', dialog).value = String(Math.round(settings.sensitivity * 100));
    $('#sp-sensitivity-label', dialog).textContent = `${Math.round(settings.sensitivity * 100)}%`;
    $('#sp-retrigger', dialog).value = String(settings.retriggerMs);
    $('#sp-retrigger-label', dialog).textContent = `${settings.retriggerMs} 毫秒`;
  }

  const listHtml = (rows) => `<dl class="sp-stats">${rows.map(([name, value]) => `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl>`;

  function renderStats() {
    if (!dialog) return;
    const live = status === 'connected';
    const stats = pipeline.stats;
    const rows = [
      ['数据帧率', live ? `${Math.round(rate.fps)} 帧/秒（${Math.round(rate.bps / 1000)} KB/秒）` : '—'],
      [settings.strict ? '丢掉的坏帧 / 丢弃字节' : '帧边界出错 / 丢弃字节', live ? `${stats.bad} / ${stats.dropped}` : '—'],
      ['击打', live ? String(stats.hits) : '—'],
    ];
    if (overruns) rows.push(['浏览器来不及读', `${overruns} 次`]);
    $('#sp-stats', dialog).innerHTML = rows.map(([name, value]) => `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd>`).join('');
  }

  /** The figures of one strike, at its strongest frame. */
  function strikeFigures(strike) {
    const position = strike.position;
    if (!position) return { rawPeak: '—', processedPeak: '—', cell: -1, row: NaN, column: NaN, points: 0 };
    const cell = position.peakCell;
    return {
      rawPeak: strike.raw[sensor.RAW_INDEX[cell]], processedPeak: strike.cells[cell], cell,
      row: position.row, column: position.column, points: position.points,
    };
  }

  // The texts about strikes: the one in question, the list, and what the picture is showing.
  function renderStrikes() {
    const held = heldStrike();
    const strike = held || strikes[strikes.length - 1] || null;
    const card = $('#sp-hit', dialog);
    // One line right above the picture, so that the landing spot is in view together with it.
    let lastLine = '还没有击打。';
    if (strike) {
      const figures = strikeFigures(strike);
      lastLine = `${held ? '' : '最近一击：'}${strikeName(strike)} · 落点 ${place(figures.row, figures.column, 1)} · 最重的点原始 ${figures.rawPeak}、处理后 ${figures.processedPeak} · 力度 ${Math.round(strike.velocity * 100)}%`;
    }
    $('#sp-last', dialog).textContent = lastLine;
    if (!strike) {
      card.innerHTML = `<h3>这一次击打</h3><p class="hint">还没有击打。连接鼓之后敲一下，这里显示它落在哪里、有多重。</p>`;
    } else {
      const figures = strikeFigures(strike);
      const clock = strike.clock;
      const rows = [
        ['落点', place(figures.row, figures.column, 1)],
        ['最重的点', placeOfCell(figures.cell)],
        ['最重的点的读数', `原始 ${figures.rawPeak} · 处理后 ${figures.processedPeak}`],
        ['鼓区里受力的点', `${figures.points} 个`],
        ['力度', `${Math.round(strike.velocity * 100)}%（触发时鼓区升高 ${strike.rise}，门槛 ${pipeline.threshold}）`],
        ['时间', `${two(clock.getHours())}:${two(clock.getMinutes())}:${two(clock.getSeconds())}.${String(clock.getMilliseconds()).padStart(3, '0')}${strike.gap === null ? '' : ` · 距上一次 ${Math.round(strike.gap)} 毫秒`}`],
      ];
      card.innerHTML = `<h3>${selected !== null ? '选中的击打' : '这一次击打'}</h3><p class="sp-hit-title"><i style="background:${escapeHtml(zoneInfo(strike.zone, strike.layout).color)}"></i>${escapeHtml(strikeName(strike))}</p>${listHtml(rows)}`;
    }

    const list = strikes.slice(-STRIKES_LISTED).reverse();
    $('#sp-hits', dialog).innerHTML = `<h3>最近的击打</h3>${list.length
      ? `<ol class="sp-hit-list">${list.map((item) => {
        const figures = strikeFigures(item);
        return `<li><button type="button" data-strike="${item.id}"${held && held.id === item.id ? ' class="active"' : ''}>第 ${item.id} 次 · ${escapeHtml(zoneInfo(item.zone, item.layout).name)} · ${place(figures.row, figures.column, 1)} · 原始 ${figures.rawPeak} · 力度 ${Math.round(item.velocity * 100)}%</button></li>`;
      }).join('')}</ol><p class="hint">点一条，上面的图就停在那一击压力最大的时候。</p>`
      : '<p class="hint">敲过的每一下会列在这里。</p>'}`;

    let shown = status === 'connected' ? '图上是实时数据。' : '连接鼓之后，图上显示实时数据。';
    if (held) {
      shown = `图上停在${strikeName(held)}压力最大的那一帧。${selected !== null ? '点“实时”回到实时数据。' : '再敲一下，会换成新的一次。'}`;
    } else if (settings.hold) {
      shown = '敲一下，图会停在那一击压力最大的时候。';
    }
    $('#sp-shown', dialog).textContent = shown;
    dialog.querySelectorAll('[data-sp-hold]').forEach((item) => {
      const active = (item.dataset.spHold === 'hit') === (settings.hold || selected !== null);
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
  }

  // What is on the mat right now, whatever the picture is held on.
  function renderNow() {
    const card = $('#sp-now', dialog);
    if (status !== 'connected') {
      card.innerHTML = '<h3>现在鼓面上</h3><p class="hint">连接鼓之后，这里显示当前的读数。</p>';
      return;
    }
    let peak = 0, peakCell = -1, pressed = 0, left = 0;
    for (let cell = 0; cell < sensor.CELLS; cell += 1) {
      const reading = pipeline.raw[sensor.RAW_INDEX[cell]];
      if (reading > 0) pressed += 1;
      if (pipeline.cells[cell] > 0) left += 1;
      if (reading > peak) { peak = reading; peakCell = cell; }
    }
    const centre = sensor.locate(pipeline.cells);
    card.innerHTML = `<h3>现在鼓面上</h3>${listHtml([
      ['有读数的点', `${pressed} 个，处理后 ${left} 个`],
      ['最大原始读数', peakCell < 0 ? '0' : `${peak} · ${placeOfCell(peakCell)}`],
      ['压力中心（处理后）', centre ? place(centre.row, centre.column, 1) : '—'],
    ])}`;
  }

  function render() {
    if (!dialog) return;
    const line = $('#sp-status', dialog);
    line.textContent = statusLine();
    line.dataset.state = transportReady() ? status : 'error';
    const busy = !!port || status === 'connecting' || status === 'closing';
    const transport = $('#sp-transport', dialog);
    transport.value = settings.transport;
    transport.disabled = busy;
    $('#sp-mode-note', dialog).textContent = settings.transport === 'bluetooth'
      ? '通过蓝牙接收鼓的通知（服务 FFF0 / 特征 FFF1），不需要波特率，也不需要插 USB 线。'
      : settings.transport === 'local'
        ? '由当前本机服务连接鼓，页面接收数据。'
        : 'CH341 在此电脑上曾在接收数据时蓝屏，建议使用本机连接。';
    renderPorts();
    // The connect button sits in the baud row; over Bluetooth only the baud rate goes away, not the button.
    const bluetoothTransport = settings.transport === 'bluetooth';
    const baudRow = $('#sp-baud-row', dialog);
    if (baudRow) baudRow.classList.toggle('sp-connect-only', bluetoothTransport);
    const baudLabel = $('#sp-baud-label', dialog);
    if (baudLabel) baudLabel.hidden = bluetoothTransport;
    const baud = $('#sp-baud', dialog);
    baud.hidden = bluetoothTransport;
    baud.value = String(settings.baudRate);
    baud.disabled = busy;
    const button = $('#sp-connect', dialog);
    button.textContent = port && status === 'error' ? '重试断开' : status === 'connected' ? '断开' : status === 'connecting' ? '正在连接…' : status === 'closing' ? '正在断开…' : '连接鼓';
    button.disabled = !transportReady() || status === 'connecting' || status === 'closing';
    $('#sp-strict', dialog).checked = settings.strict;
    $('#sp-auto', dialog).checked = settings.autoConnect;
    for (const [name, value] of [['View', settings.view], ['Side', settings.side]]) {
      dialog.querySelectorAll(`[data-sp-${name.toLowerCase()}]`).forEach((item) => {
        const active = item.dataset[`sp${name}`] === value;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', String(active));
      });
    }
    $('.sp-mat', dialog).classList.toggle('front', !mirrored());
    const zones = $('#sp-zones', dialog);
    if (zones.dataset.layout !== layout().name) {
      zones.dataset.layout = layout().name;
      zones.classList.toggle('keys', piano());
      zones.innerHTML = zoneCardsHTML();
    }
    dialog.querySelectorAll('.sp-zone').forEach((card) => card.style.setProperty('--pad-color', zoneInfo(Number(card.dataset.zone)).color));
    $('#sensor-panel-title', dialog).textContent = piano() ? '传感器鼓 · 琴键面' : '传感器鼓';
    $('#sp-side-choice', dialog).hidden = piano();
    $('#sp-zones-note', dialog).textContent = piano()
      ? '现在读的是鼓垫背面的八个琴键（要弹的是钢琴）。横条是这个琴键自己的压力：旁边琴键按下时压过来的那一点不算在里面。横条越过竖线（触发门槛）就响；响过以后要松开一半才会再响。'
      : '横条是这个鼓区处理后的压力总和，竖线是触发门槛：横条一下子跳过竖线那么多，就算敲了一下。';
    $('#sp-side-note', dialog).textContent = piano()
      ? '行、列是传感器自己的编号，从 0 数起：行 0 在最上面，列 31 靠走线带一侧；通道 CH 是硬件通道表里的编号。琴键这面朝上时，看到的就是传感器正面：1 在左、1↑ 靠走线带，每个琴键占 4 列。帧里另外 320 个没有交叉点的位置不在图上。'
      : '行、列是传感器自己的编号，从 0 数起：行 0 在最上面，列 31 靠走线带一侧；通道 CH 是硬件通道表里的编号。“鼓面视角”和你面前的鼓面方向一致（走线带在左手边），“传感器正面”是它的镜像。帧里另外 320 个没有交叉点的位置不在图上。';
    renderSliders();
    renderStats();
  }

  // ---------- the picture ----------

  // Column of the sensor shown at a place in the picture, and the other way round. Seen from the
  // drum side the sensor's own picture is mirrored left to right.
  // The piano side is the mat turned over, so the player sees the sensor's own picture there.
  const mirrored = () => settings.side === 'drum' && !piano();
  const columnAt = (shown) => (mirrored() ? sensor.COLS - 1 - shown : shown);
  const shownAt = (column) => (mirrored() ? sensor.COLS - 1 - column : column);

  function fitCanvas(canvas) {
    const ratio = window.devicePixelRatio || 1;
    const cell = Math.max(4, Math.floor((canvas.clientWidth || 330) * ratio / GRID_COLS));
    if (canvas.width !== cell * GRID_COLS || canvas.height !== cell * GRID_ROWS) {
      canvas.width = cell * GRID_COLS;
      canvas.height = cell * GRID_ROWS;
    }
    geometry = { cell, ratio };
  }

  // What does not change from one frame to the next is drawn once and kept: `under` has the
  // background, the numbers of the rows and columns and the tint of the zones, `over` has the
  // outlines and names of the zones. The readings go between the two.
  let layers = null;
  function staticLayers(canvas, numbers) {
    const { cell, ratio } = geometry;
    const key = [canvas.width, canvas.height, ratio, settings.side, numbers, layout().name].join('|');
    if (layers && layers.key === key) return layers;
    const { ROWS: rows, COLS: cols } = sensor;
    const zoneOfCell = layout().zoneOfCell;
    const font = '"Segoe UI","Microsoft YaHei",sans-serif';
    const left = (shown) => (shown + 1) * cell;
    const top = (row) => (row + 1) * cell;
    const zoneAt = (row, shown) => (row < 0 || row >= rows || shown < 0 || shown >= cols ? -1 : zoneOfCell[row * cols + columnAt(shown)]);
    const layer = () => { const made = document.createElement('canvas'); made.width = canvas.width; made.height = canvas.height; return made; };
    const under = layer();
    const over = layer();

    let context = under.getContext('2d');
    context.fillStyle = '#15181c';
    context.fillRect(0, 0, under.width, under.height);
    // The sensor's own numbers of the rows and columns, every one when there is room, else every fourth.
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#858b96';
    context.font = `${Math.max(7 * ratio, Math.min(11 * ratio, cell * 0.55))}px ${font}`;
    const step = numbers ? 1 : 4;
    for (let shown = 0; shown < cols; shown += 1) if (columnAt(shown) % step === 0) context.fillText(String(columnAt(shown)), left(shown) + cell / 2, cell / 2);
    for (let row = 0; row < rows; row += 1) if (row % step === 0) context.fillText(String(row), cell / 2, top(row) + cell / 2);
    const firstCell = layout().pads.map(() => null);      // top-left point of each zone in the picture
    const sums = layout().pads.map(() => [0, 0, 0]);
    context.globalAlpha = 0.17;
    for (let row = 0; row < rows; row += 1) {
      for (let shown = 0; shown < cols; shown += 1) {
        const zone = zoneAt(row, shown);
        if (zone < 0) continue;
        context.fillStyle = zoneInfo(zone).color;
        context.fillRect(left(shown), top(row), cell, cell);
        if (!firstCell[zone]) firstCell[zone] = [left(shown), top(row)];
        sums[zone][0] += left(shown) + cell / 2; sums[zone][1] += top(row) + cell / 2; sums[zone][2] += 1;
      }
    }

    context = over.getContext('2d');
    // Outline of every zone: an edge wherever the neighbouring point belongs to something else.
    context.lineWidth = Math.max(2, Math.round(1.5 * ratio));
    const inset = context.lineWidth / 2;
    for (let row = 0; row < rows; row += 1) {
      for (let shown = 0; shown < cols; shown += 1) {
        const zone = zoneAt(row, shown);
        if (zone < 0) continue;
        const x = left(shown);
        const y = top(row);
        context.strokeStyle = zoneInfo(zone).color;
        context.beginPath();
        if (zoneAt(row - 1, shown) !== zone) { context.moveTo(x, y + inset); context.lineTo(x + cell, y + inset); }
        if (zoneAt(row + 1, shown) !== zone) { context.moveTo(x, y + cell - inset); context.lineTo(x + cell, y + cell - inset); }
        if (zoneAt(row, shown - 1) !== zone) { context.moveTo(x + inset, y); context.lineTo(x + inset, y + cell); }
        if (zoneAt(row, shown + 1) !== zone) { context.moveTo(x + cell - inset, y); context.lineTo(x + cell - inset, y + cell); }
        context.stroke();
      }
    }
    // The name of every zone: in its middle while the points are too small for readings, else as
    // a tag on its upper edge, out of the way of the numbers.
    context.textBaseline = 'middle';
    sums.forEach(([x, y, count], zone) => {
      if (!count) return;
      const info = zoneInfo(zone);
      const text = `${zoneLabel(zone)} ${info.short}`;
      if (!numbers) {
        context.textAlign = 'center';
        context.fillStyle = '#f4f4ee';
        context.font = `600 ${Math.max(8 * ratio, Math.min(12 * ratio, cell * 1.1))}px ${font}`;
        context.fillText(text, x / count, y / count);
        return;
      }
      context.font = `600 ${10 * ratio}px ${font}`;
      context.textAlign = 'left';
      const width = context.measureText(text).width + 8 * ratio;
      const height = 14 * ratio;
      const [tagX, tagY] = [firstCell[zone][0] + 4 * ratio, firstCell[zone][1] - height / 2];
      context.fillStyle = '#15181c';
      context.fillRect(tagX, tagY, width, height);
      context.fillStyle = info.color;
      context.fillText(text, tagX + 4 * ratio, tagY + height / 2 + ratio);
    });
    layers = { key, under, over };
    return layers;
  }

  function drawMap() {
    const canvas = $('#sp-map', dialog);
    fitCanvas(canvas);
    const context = canvas.getContext('2d');
    const { cell, ratio } = geometry;
    const { CELLS: count, COLS: cols, RAW_INDEX: rawIndex } = sensor;
    const zoneOfCell = layout().zoneOfCell;
    const held = heldStrike();
    const live = status === 'connected';
    const raw = held ? held.raw : pipeline.raw;
    const cells = held ? held.cells : pipeline.cells;
    const have = !!held || live;
    const showRaw = settings.view === 'raw';
    const numbers = cell / ratio >= NUMBERS_FROM;
    const now = performance.now();
    const left = (shown) => (shown + 1) * cell;
    const top = (row) => (row + 1) * cell;
    const still = staticLayers(canvas, numbers);

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.drawImage(still.under, 0, 0);

    // A zone that was just hit lights up for a moment.
    if (!held) {
      context.globalAlpha = 0.33;
      zoneHitAt.forEach((at, zone) => {
        if (now - at >= 160) return;
        context.fillStyle = zoneInfo(zone).color;
        for (const index of layout().zoneCells[zone]) context.fillRect(left(shownAt(columnOf(index))), top(rowOf(index)), cell, cell);
      });
      context.globalAlpha = 1;
    }

    // The readings: colour for how hard, and the number itself where there is room for it.
    if (have) {
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = `600 ${Math.min(12 * ratio, cell * 0.46)}px "Segoe UI","Microsoft YaHei",sans-serif`;
      for (let index = 0; index < count; index += 1) {
        const value = showRaw ? raw[rawIndex[index]] : cells[index];
        if (value <= 0) continue;
        const x = left(shownAt(columnOf(index)));
        const y = top(rowOf(index));
        const level = value / 255;
        // from the accent colour towards white for the hardest pressure
        const hot = Math.max(0, level * 2 - 1);
        context.globalAlpha = Math.min(1, 0.3 + level * 1.4);
        context.fillStyle = `rgb(255,${Math.round(137 + 118 * hot)},${Math.round(104 + 151 * hot)})`;
        context.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        context.globalAlpha = 1;
        if (numbers) {
          context.fillStyle = level > 0.45 ? '#1b1410' : '#f4f4ee';
          context.fillText(String(value), x + cell / 2, y + cell / 2 + ratio);
        }
      }
    }
    context.drawImage(still.over, 0, 0);

    // Where the strike landed: the one the picture is held on, or for a moment the last one.
    const last = strikes[strikes.length - 1];
    const marked = held || (last && now - last.markedAt < MARK_MS ? last : null);
    if (marked && marked.position) {
      const fade = held ? 1 : 1 - (now - marked.markedAt) / MARK_MS;
      const position = marked.position;
      const x = left(mirrored() ? cols - 1 - position.column : position.column) + cell / 2;
      const y = top(position.row) + cell / 2;
      const radius = Math.max(cell * 0.9, 6 * ratio);
      context.globalAlpha = clamp(fade, 0, 1);
      for (const [color, width] of [['#15181c', 4 * ratio], ['#ffffff', 2 * ratio]]) {
        context.strokeStyle = color;
        context.lineWidth = width;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.moveTo(x - radius * 1.7, y); context.lineTo(x - radius * 0.45, y);
        context.moveTo(x + radius * 0.45, y); context.lineTo(x + radius * 1.7, y);
        context.moveTo(x, y - radius * 1.7); context.lineTo(x, y - radius * 0.45);
        context.moveTo(x, y + radius * 0.45); context.lineTo(x, y + radius * 1.7);
        context.stroke();
      }
      context.globalAlpha = 1;
    }

    let readout = '把鼠标移到某个点上，看它的行、列、通道号和读数。';
    if (pointerCell >= 0) {
      context.strokeStyle = '#ff8968';
      context.lineWidth = Math.max(2, 1.5 * ratio);
      context.strokeRect(left(shownAt(columnOf(pointerCell))) + 1, top(rowOf(pointerCell)) + 1, cell - 2, cell - 2);
      const zone = zoneOfCell[pointerCell];
      readout = `鼠标所指的点：${placeOfCell(pointerCell)}${have ? ` · 原始 ${raw[rawIndex[pointerCell]]} · 处理后 ${cells[pointerCell]}` : ''} · ${zone < 0 ? (piano() ? '不属于任何琴键' : '不属于任何鼓区') : `属于 ${zoneLabel(zone)} ${zoneInfo(zone).name}`}`;
    }
    const line = $('#sp-readout', dialog);
    if (line.textContent !== readout) line.textContent = readout;
  }

  function drawLevels() {
    const scale = Math.max(1, pipeline.fullScale);
    const live = status === 'connected';
    const now = performance.now();
    dialog.querySelectorAll('.sp-zone').forEach((card) => {
      const zone = Number(card.dataset.zone);
      card.querySelector('.sp-meter i').style.width = `${live ? clamp(pipeline.levels[zone] / scale, 0, 1) * 100 : 0}%`;
      card.querySelector('.sp-meter b').style.left = `${clamp(pipeline.threshold / scale, 0, 1) * 100}%`;
      card.classList.toggle('hit', now - zoneHitAt[zone] < 160);
    });
  }

  function frame(now) {
    if (!dialog || !dialog.open) return;
    if (now - lastDraw >= 30) {
      lastDraw = now;
      drawMap();
      drawLevels();
      if (infoStale) { infoStale = false; renderStrikes(); }
      if (now - lastInfo >= 200) { lastInfo = now; renderNow(); }
    }
    drawing = requestAnimationFrame(frame);
  }

  function saveRecording() {
    const note = $('#sp-note', dialog);
    if (!recordFilled) { note.textContent = '还没有数据可以保存：先连接鼓。'; return; }
    // Oldest bytes first: while the buffer is not full yet they start at its beginning, afterwards at recordAt.
    const parts = recordFilled < record.length ? [record.subarray(0, recordFilled)] : [record.subarray(recordAt), record.subarray(0, recordAt)];
    const blob = new Blob(parts, { type: 'application/octet-stream' });
    const now = new Date();
    const name = `beatlab-drum-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.bin`;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    note.textContent = `已保存 ${name}：${(recordFilled / record.length * RECORD_SECONDS).toFixed(1)} 秒，${Math.round(recordFilled / 1000)} KB，在浏览器的下载文件夹里。`;
  }

  // ---------- start ----------

  setInterval(() => {
    if (status !== 'connected') return;
    const now = performance.now();
    const stats = pipeline.stats;
    const seconds = (now - rate.at) / 1000;
    if (seconds > 0) {
      rate.fps = (stats.frames - rate.frames) / seconds;
      rate.bps = (stats.bytes - rate.bytes) / seconds;
    }
    rate.frames = stats.frames; rate.bytes = stats.bytes; rate.at = now;
    if (dialog && dialog.open) { $('#sp-status', dialog).textContent = statusLine(); renderStats(); }
  }, 500);

  // The row in the pages' "input and sound" dialog opens the panel. The second click of a double
  // click lands on a dialog that the first one opened: that one does not count.
  document.addEventListener('click', (event) => {
    const opener = event.target.closest && event.target.closest('[data-sensor="open"]');
    if (opener && event.detail < 2) openPanel();
  });

  if (browserSerial) browserSerial.addEventListener('connect', (event) => {
    if (settings.transport === 'browser') autoConnect(event.target && typeof event.target.open === 'function' ? event.target : null);
  });
  if (serial) autoConnect();

  // Which side of the mat is up is what the page is playing: the drums, or the piano on the back.
  // Changing it starts the detection afresh (drum-sensor.js) and redraws the zones of the panel.
  // The strikes of the other side are dropped: the picture draws a strike on the zones and the view of
  // the side being read, which are not the ones it was read on.
  function setLayout(name) {
    const next = name === 'piano' ? 'piano' : 'drum';
    if (layout().name === next || !sensor.LAYOUTS) return;
    pipeline.configure({ layout: next });
    zoneHitAt.fill(0);
    strikes = [];
    selected = null;
    infoStale = true;
    if (dialog && dialog.open) render();
  }
  if (typeof window.addEventListener === 'function') window.addEventListener('beatlab:instrument', (event) => setLayout(event.detail && event.detail.instrument));
  if (window.BeatLab && typeof window.BeatLab.instrument === 'function') setLayout(window.BeatLab.instrument());

  window.BeatDrumInput = {
    get supported() { return transportReady(); },
    open: openPanel,
    connect,
    disconnect,
    /** A few words for the pages' own dialog. */
    statusText: () => (!transportReady() ? '此浏览器不支持' : status === 'connected' ? '已连接' : status === 'connecting' ? '正在连接…' : status === 'closing' ? '正在断开…' : port ? '断开未完成' : status === 'error' ? '已断开' : '未连接'),
    /**
     * Where a point of the sensor is in the picture. x, y: a spot inside it that no number, name
     * or outline covers, in canvas pixels. fx, fy: its middle as a share of the picture's width and height.
     */
    pointOf: (row, column) => {
      const shown = shownAt(column);
      return {
        x: Math.round((shown + 1.25) * geometry.cell), y: Math.round((row + 1.85) * geometry.cell), cell: geometry.cell,
        fx: (shown + 1.5) / GRID_COLS, fy: (row + 1.5) / GRID_ROWS,
      };
    },
    getState: () => {
      const held = heldStrike();
      return {
        supported: transportReady(), status, message, settings: Object.assign({}, settings), open: !!(dialog && dialog.open), layout: layout().name,
        bluetooth: btClient ? btClient.stats() : null,
        stats: Object.assign(pipeline.stats, { framesPerSecond: rate.fps, bytesPerSecond: rate.bps, overruns }),
        levels: Array.from(pipeline.levels), threshold: pipeline.threshold, fullScale: pipeline.fullScale, recordedBytes: recordFilled,
        /** Which strike the picture is held on, or 'live'. */
        showing: held ? held.id : 'live',
        strikes: strikes.map((strike) => Object.assign({ id: strike.id, zone: strike.zone, pad: strike.pad, velocity: strike.velocity, rise: strike.rise, peakRow: strike.position ? rowOf(strike.position.peakCell) : null, peakColumn: strike.position ? columnOf(strike.position.peakCell) : null }, strikeFigures(strike))),
      };
    },
  };
})();
