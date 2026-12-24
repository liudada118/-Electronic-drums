/* BeatDrumInput: the sensor drum in the browser.

   Reads the drum's USB serial port with Web Serial (Edge or Chrome on a PC, page opened through
   http://127.0.0.1 or localhost), runs BeatSensor on the bytes and plays every hit through
   BeatLab.receiveHit, like a key or a tap. Its panel (鼓设备, the same shape as the app's) offers two
   ways in, 蓝牙 and 直连 (the USB cable: the local service when there is one, else the browser's Web
   Serial), and shows the drum face lighting up where it is hit. Everything technical — port and baud
   rate, the processing, the monitor for the data (every point of the mat with its reading, where
   each strike landed) — is under 高级设置, collapsed by default. Loaded after drum-sensor.js and app.js.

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
  // How the browser's Bluetooth list last ended without a drum. drum-bluetooth.js counts every
  // NotFoundError as "closed without a choice"; the browser also says so when the computer has no
  // Bluetooth on, and that has to be told apart.
  let btRefusal = null;
  // The browser's Bluetooth as drum-bluetooth.js uses it, with the chooser's refusal noted on the way.
  // requestDevice is still called within the click: nothing is awaited before it.
  function btEnvironment() {
    const real = navigator.bluetooth;
    const place = window.location || {};
    return {
      secure: window.isSecureContext === true || /^(127\.0\.0\.1|localhost)$/.test(place.hostname || ''),
      bluetooth: real && typeof real.requestDevice === 'function'
        ? { requestDevice: (options) => real.requestDevice(options).catch((error) => { btRefusal = error; throw error; }) }
        : null,
    };
  }
  let btClient = bluetooth ? bluetooth.createClient(btEnvironment(), {}) : null;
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
  // The zones in the order the player meets them on the drum side, left to right: hi-hat, crash, snare, high tom, kick,
  // middle tom, floor tom, ride (the lanes of the game; zone 01 is the ride at the far right).
  const ZONE_ORDER = [7, 6, 5, 4, 3, 2, 1, 0];
  const PAD_INFO = {
    crash: ['碎音镲', '碎镲', '#e8ebf0'], tomHi: ['高音通鼓', '高通', '#f0a8cf'], ride: ['叮叮镲', '叮镲', '#86cdea'], snare: ['军鼓', '军鼓', '#a5dbca'],
    tomMid: ['中音通鼓', '中通', '#bdacf0'], hat: ['踩镲', '踩镲', '#e7cf90'], kick: ['底鼓', '底鼓', '#ff8968'], tomLo: ['低音通鼓', '低通', '#8fa4ee'],
  };
  // Stream errors after which the port goes on with a new stream; anything else means the drum is gone.
  const RECOVERABLE = ['BufferOverrunError', 'BreakError', 'FramingError', 'ParityError'];
  // The two ways in, drawn as the app's panel draws them.
  const ICON_BLUETOOTH = '<svg class="sp-glyph" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>';
  const ICON_USB = '<svg class="sp-glyph" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V4M9.5 6.5 12 4l2.5 2.5M12 16.5 7.5 13.5V11M12 13.5l4.5-3V8"/><circle cx="12" cy="20" r="1.6" fill="currentColor" stroke="none"/><circle cx="7.5" cy="10" r="1.5" fill="currentColor" stroke="none"/><path d="M15.4 6.6h2.2v2.2h-2.2z" fill="currentColor" stroke="none"/></svg>';
  const ICON_CLOSE = '<svg class="sp-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const ICON_CHEVRON = '<svg class="sp-chevron" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10l5 5 5-5"/></svg>';
  const ICON_GEAR = '<svg class="sp-gear" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/></svg>';
  const ICON_SOUND = '<svg class="sp-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
  const FACE_HINT = '敲到哪里，哪里就亮。走线带在左手边。';
  // The page measures whether the data comes in time and whole, not how late the sound is.
  const DATA_NOTE = '这些数字说明鼓的数据来得够不够快、完不完整。从敲下去到听见声音的延迟这里测不出来，要用外部设备（比如慢动作录像）测。';
  const PICK_STATE = { idle: '连接', connecting: '正在连接…', connected: '已连接', closing: '正在断开…', retry: '重试断开', off: '不可用' };
  // The drum reaches a computer through a WCH serial chip (vendor 0x1A86: CH340, CH343, CH9102 …).
  const WCH_VENDOR = 0x1a86;
  const drumLike = (item) => item.usbVendorId === WCH_VENDOR || /\bCH3\d\d|\bCH9\d{3}|WCH/i.test(item.label || '');
  // What the status line says when a cable connection fails, and the short reason kept for 实测数据.
  const WIRE_TROUBLE = {
    noDrum: ['没找到插着的鼓。把鼓的 USB 线插到这台电脑上，再点“直连”。', '没有找到串口'],
    many: ['插着好几个 USB 设备，认不出哪个是鼓。请在“高级设置”里选一下，再点“直连”。', '有好几个串口，没有选哪一个'],
    busy: ['打不开鼓：可能被别的程序或网页占着，或者线松了。关掉它们、检查线，再点“直连”。', '串口打不开'],
    timeout: ['鼓没有回应。拔下 USB 线重新插上，等几秒再点“直连”。', '串口没有回应'],
    gone: ['刚才的鼓不见了。检查 USB 线，再点“直连”。', '串口不见了'],
    service: ['这台电脑上的本机服务没有回应。请重新启动它，再点“直连”。', '本机服务没有回应'],
    chooser: ['浏览器没有弹出选择列表。再点一次“直连”；还不行就看看浏览器是否禁止了这个网页。', '浏览器没有弹出串口列表'],
  };
  // 直连 goes through the local service when there is one (it reads the port outside the browser), else
  // through the browser's own Web Serial; null: neither is there.
  const wireOf = (choice) => (choice === 'browser'
    ? (browserSerial ? 'browser' : localSerial ? 'local' : null)
    : (localSerial ? 'local' : browserSerial ? 'browser' : null));
  // transport: the way in use or last used ('local' | 'browser' | 'bluetooth'); wire: the way 直连 takes;
  // advanced: 高级设置 left open.
  const defaults = Object.assign({}, sensor.DEFAULTS, { baudRate: 1000000, transport: localSerial ? 'local' : browserSerial ? 'browser' : 'bluetooth', wire: localSerial ? 'local' : 'browser', autoConnect: true, view: 'processed', hold: false, side: 'drum', advanced: false });

  const $ = (selector, root = document) => root.querySelector(selector);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const zoneLabel = (zone) => String(zone + 1).padStart(2, '0');
  const two = (value) => String(value).padStart(2, '0');
  const rowOf = (cell) => Math.floor(cell / sensor.COLS);
  const columnOf = (cell) => cell % sensor.COLS;
  // The exact words of a failed connection, kept for 实测数据; the status line says it plainly.
  const errorText = (error) => String((error && (error.message || error.name)) || '').slice(0, 200);
  const problem = (why, error) => ({ why, raw: error ? errorText(error) : '' });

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
    // 连击间隔 saved before HITLAB (30 - 150, default 55) belonged to the old detection: HITLAB's own 30 ms is used
    // instead. One saved since (retriggerVersion 2) is kept.
    if (Number.isFinite(saved.retriggerMs) && saved.retriggerVersion === 2) settings.retriggerMs = clamp(saved.retriggerMs, 20, 150);
    if (BAUD_RATES.includes(saved.baudRate)) settings.baudRate = saved.baudRate;
    if (typeof saved.autoConnect === 'boolean') settings.autoConnect = saved.autoConnect;
    // A serial way this browser does not have becomes the other one (a page without Web Serial on this
    // computer still reaches the drum through the local service), so 直连 and the status line agree.
    const savedWire = saved.wire === 'local' || saved.wire === 'browser' ? saved.wire : saved.transport === 'local' || saved.transport === 'browser' ? saved.transport : null;
    if (savedWire && wireOf(savedWire)) settings.wire = wireOf(savedWire);
    if (saved.transport === 'bluetooth' && bluetooth) settings.transport = 'bluetooth';
    else if ((saved.transport === 'local' || saved.transport === 'browser') && wireOf(saved.transport)) settings.transport = wireOf(saved.transport);
    if (settings.transport !== 'bluetooth' && wireOf(settings.transport)) settings.wire = settings.transport;
    if (saved.view === 'raw' || saved.view === 'processed') settings.view = saved.view;
    if (typeof saved.hold === 'boolean') settings.hold = saved.hold;
    if (saved.side === 'drum' || saved.side === 'front') settings.side = saved.side;
    if (typeof saved.advanced === 'boolean') settings.advanced = saved.advanced;
    return settings;
  }

  const settings = loadSettings();
  let serial = settings.transport === 'local' ? localSerial : settings.transport === 'browser' ? browserSerial : null;
  const wire = () => wireOf(settings.wire);
  // Whether this browser reaches a drum at all, one way or the other.
  const anyWay = () => !!(bluetooth || wire());
  const kindOf = (transport) => (transport === 'bluetooth' ? 'bluetooth' : 'usb');
  const kindName = (kind) => (kind === 'bluetooth' ? '蓝牙' : '直连');
  let localPorts = [], selectedPath = '', portsMessage = '', portsLoading = false, portsGeneration = 0, portOptions = '';
  const saveSettings = () => { try { localStorage.setItem(STORE, JSON.stringify(Object.assign({}, settings, { retriggerVersion: 2 }))); } catch (_) { /* storage full or blocked */ } };
  const msPerByte = () => 10000 / settings.baudRate;       // ten bits on the wire for every byte

  let status = 'idle';         // idle | connecting | connected | closing | error
  let message = '';
  let connectedAt = 0;         // when the drum was connected, so a silent one is told apart from a slow start
  let port = null;             // the owned/opening port; retained if closing fails
  let activeReader = null;
  let loop = null;             // the running read loop, as a promise
  let manualOff = false;       // the user disconnected on purpose: do not reconnect behind their back
  let generation = 0;
  let pendingConnect = null;
  let closing = null;
  let overruns = 0;            // times the browser lost bytes because they were not taken in time
  let lastProblem = null;      // the last failed connection, for 实测数据: { why: plain words, raw: the browser's own }
  let askPort = false;         // 直连 found several ports and needs the user to pick the drum's (高级设置)
  let previewAudio = null;     // the voices of 试听鼓声, made at its first click
  let advancedAtOpen = false;  // 高级设置 was left open: shown straight under the connection, not at the column's foot
  let notice = '';             // why a click on the other way in was refused, for a few seconds in the status line
  let noticeTimer = 0;
  let opener = null;           // what had the focus before the panel opened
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

  // A strike on the drums comes from HITLAB once it has found the strike's peak; it brings that frame
  // (hit.peak, hit.raw), so what is shown is the strike at its fullest straight away. A key is first
  // seen on the frame where it plays: the record starts with that frame and is moved on to the
  // strongest of the next few.
  function onHit(hit) {
    const now = performance.now();
    const previous = strikes[strikes.length - 1];
    zoneHitAt[hit.zone] = now;
    const drum = !!hit.peak;
    strikes.push({
      id: ++strikeCount, zone: hit.zone, pad: hit.pad, layout: hit.layout, velocity: hit.velocity, rise: hit.rise, time: hit.time,
      latency: Number.isFinite(hit.latency) ? hit.latency : null,
      clock: new Date(), gap: previous ? hit.time - previous.time : null, markedAt: now,
      baseline: hit.baseline, position: hit.position,
      raw: Uint8Array.from(drum && hit.raw ? hit.raw : pipeline.raw), cells: Uint8Array.from(drum ? hit.peak : pipeline.cells), energy: pipeline.levels[hit.zone],
      frames: 0, open: !drum,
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
    notice = '';
    clearTimeout(noticeTimer);
    if (next === 'idle') delete document.documentElement.dataset.sensor;
    else document.documentElement.dataset.sensor = next;
    if (before === 'connected' && next !== 'connected') {
      if (window.BeatLab && window.BeatLab.pause) window.BeatLab.pause();
      toast(message || '鼓已断开，演奏已暂停');
    } else if (before !== 'connected' && next === 'connected') {
      connectedAt = performance.now();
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

  // Which of the local service's ports is the drum's: the one the user chose, the only one, the one
  // opened last time, or the only one behind a WCH chip. '' when that leaves several (高级设置 asks).
  function guessPort(found) {
    const has = (path) => !!path && found.some((item) => item.path === path);
    if (has(selectedPath)) return selectedPath;
    if (found.length === 1) return found[0].path;
    let remembered = '';
    try { remembered = localStorage.getItem('beatlab-local-port') || ''; } catch (_) { /* storage blocked */ }
    if (has(remembered)) return remembered;
    const drums = found.filter(drumLike);
    return drums.length === 1 ? drums[0].path : '';
  }

  // The port 直连 opens through the local service, so the user need not choose one in the usual case.
  async function pickLocalPort() {
    const found = await localSerial.listPorts();
    localPorts = found;
    portsMessage = found.length ? '' : '没有找到串口。插好鼓后点“刷新”。';
    if (!found.length) throw Object.assign(new Error('没有找到串口'), { trouble: 'noDrum' });
    const path = guessPort(found);
    if (!path) throw Object.assign(new Error(`有 ${found.length} 个串口`), { trouble: 'many' });
    selectedPath = path;
    return path;
  }

  // A failed cable connection, in WIRE_TROUBLE's terms. The local service names its failures by code.
  function wireTrouble(error, local, choosing) {
    if (error && error.trouble) return error.trouble;
    if (!local) return choosing ? 'chooser' : 'busy';
    const code = error && error.code;
    if (code === 'open_timeout' || code === 'close_timeout') return 'timeout';
    if (code === 'invalid_port') return 'gone';
    if (['dependency_missing', 'ports_unavailable', 'bridge_stopped'].includes(code) || (error && (error.name === 'NotSupportedError' || error.name === 'TypeError'))) return 'service';
    return 'busy';
  }

  // `chosen` is a port the page may already use; without it the browser asks the user to pick one,
  // which only works from a click. The local service needs no click: 直连 picks the drum's port.
  function connect(chosen) {
    if (settings.transport === 'bluetooth') return connectBluetooth();
    if (!serial || pendingConnect || closing || port || status === 'connecting' || status === 'connected') return Promise.resolve();
    const run = ++generation;
    const local = settings.transport === 'local';
    manualOff = false;
    askPort = false;
    setStatus('connecting', '');
    let target = chosen || null;
    let choosing = !target;
    const task = (async () => {
      try {
        if (!target && local) {
          const path = await pickLocalPort();
          if (run !== generation) return;
          target = await serial.requestPort({ path });
        } else if (!target) target = await serial.requestPort();
        if (run !== generation) return;
        choosing = false;
        // Own the attempt before open() settles so disconnect() can close a late success.
        port = target;
        await target.open({ baudRate: settings.baudRate, bufferSize: BUFFER_BYTES });
        if (run !== generation) return;
      } catch (error) {
        if (run !== generation) return;
        if (port === target) port = null;
        // NotFoundError from the browser's list: it was closed without a choice. Not a failure.
        if (!local && choosing && error && error.name === 'NotFoundError') {
          lastProblem = null;
          setStatus('idle', '');
          return;
        }
        const trouble = wireTrouble(error, local, choosing);
        askPort = trouble === 'many';
        lastProblem = problem(WIRE_TROUBLE[trouble][1], error && !error.trouble ? error : null);
        setStatus('error', WIRE_TROUBLE[trouble][0]);
        if (askPort && settings.advanced) showPortChoice();
        return;
      }
      if (local && target.path) {
        selectedPath = target.path;
        if (!localPorts.some(item => item.path === target.path)) localPorts.push({ path: target.path, label: target.label || target.path });
      }
      pipeline.reset();
      pipeline.configure({ msPerByte: msPerByte() });
      lastProblem = null;
      resetSession();
      setStatus('connected', '');
      loop = readLoop(target);
    })();
    // The panel was drawn while the attempt still ran: draw it again now that it is over.
    const settled = task.finally(() => { if (pendingConnect === settled) { pendingConnect = null; render(); } });
    pendingConnect = settled;
    return settled;
  }

  // Bluetooth: no port, no baud rate. drum-bluetooth.js opens the chooser from this click, subscribes
  // to the drum's notifications and turns them into UART frames for the same pipeline.
  function connectBluetooth() {
    if (!btClient || pendingConnect || closing || status === 'connecting' || status === 'connected') return Promise.resolve();
    // A client that was disconnected once keeps refusing to connect (drum-bluetooth.js leaves its
    // `stopping` set): every attempt gets a fresh one while nothing is linked.
    if (!btClient.connected) btClient = bluetooth.createClient(btEnvironment(), {});
    const client = btClient;
    const run = ++generation;
    manualOff = false;
    askPort = false;
    btRefusal = null;
    setStatus('connecting', '');
    const task = (async () => {
      let linked = null;
      try {
        linked = await client.connect({
          onBytes: (bytes, at) => { if (run === generation) onBytes(bytes, Number.isFinite(at) ? at : performance.now()); },
          onSixteenBit: () => {
            if (run === generation) toast('鼓发来的是 16 位压力数据：这里只接收 8 位，请把设备的 BYTES 设为 1。');
          },
          onDisconnect: () => { if (run === generation) closeBluetooth('error', '鼓的连接断了。确认鼓开着、离电脑不远，再点“蓝牙”。'); },
        });
      } catch (error) {
        if (run !== generation) return;
        const code = error && error.code;
        if (code === 'bleUnsupported') { lastProblem = problem('浏览器没有蓝牙接口', error); setStatus('error', '这个浏览器用不了蓝牙。请用电脑上的 Chrome 或 Edge。'); return; }
        if (code === 'bleInsecure') { lastProblem = problem('网页地址不安全', error); setStatus('error', '蓝牙只能在 https 或本机地址（127.0.0.1）的网页上使用。'); return; }
        if (code === 'blePermissions') { lastProblem = problem('浏览器没有允许使用蓝牙', error); setStatus('error', '浏览器没有允许这个网页使用蓝牙。请在地址栏左边的网站设置里允许“蓝牙”，再点“蓝牙”。'); return; }
        // The wrong device, a drum that is off or out of reach: what exactly failed is in 实测数据.
        lastProblem = problem('选中的设备没有连上', error);
        setStatus('error', '蓝牙没有连上。确认选的是鼓、鼓开着，再点“蓝牙”。');
        return;
      }
      if (run !== generation) { client.disconnect(); return; }
      if (!linked) {
        // The list ended without a drum. The browser says why only in its words: the user closed it, or
        // the computer has no Bluetooth on.
        const refusal = btRefusal ? errorText(btRefusal) : '';
        if (/adapter|not available|unavailable|turned off|powered/i.test(refusal) && !/cancel|no device selected/i.test(refusal)) {
          lastProblem = problem('电脑的蓝牙没有打开', btRefusal);
          setStatus('error', '电脑的蓝牙没有打开（或者这台电脑没有蓝牙）。打开蓝牙后再点“蓝牙”。');
          return;
        }
        lastProblem = null;
        setStatus('idle', '');
        return;
      }
      pipeline.reset();
      pipeline.configure({ msPerByte: 0 });      // notification times are when the page took them
      lastProblem = null;
      resetSession();
      setStatus('connected', '');
    })();
    // The panel was drawn while the attempt still ran: draw it again now that it is over.
    const settled = task.finally(() => { if (pendingConnect === settled) { pendingConnect = null; render(); } });
    pendingConnect = settled;
    return settled;
  }

  function closeBluetooth(finalStatus, text) {
    if (closing) return closing;
    ++generation;
    // An attempt given up while the browser still connects: its late answer is ignored (generation) and
    // the next attempt gets a new client, so it does not hold the next click back.
    const stale = pendingConnect;
    setStatus('closing', '正在断开鼓，请稍候…');
    const task = (async () => {
      try { if (btClient) await btClient.disconnect(); } catch (_) { /* the link is already gone */ }
      if (stale && pendingConnect === stale) pendingConnect = null;
      setStatus(finalStatus, text);
    })();
    const settled = task.finally(() => { if (closing === settled) { closing = null; render(); } });
    closing = settled;
    return settled;
  }

  async function readLoop(target) {
    let stop = false;
    let readError = null;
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
        else { stop = true; readError = error; }
      } finally {
        if (activeReader === reader) activeReader = null;
        try { if (reader) reader.releaseLock(); } catch (_) { /* already released */ }
      }
    }
    if (port !== target) return;           // disconnect() is closing it
    lastProblem = problem('读数据时断开了', readError);
    await closeConnection('error', '鼓的连接断了。检查 USB 线，再点“直连”。', true);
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
      catch (error) {
        if (target.readable || target.writable || target.isOpen === true) {
          port = target;
          lastProblem = problem('断开时没有关上', error);
          setStatus('error', '连接尚未关闭。请点“直连”上的“重试断开”，关好之后再连接。');
          return;
        }
        // A removed/already-closed port exposes no streams and has nothing left to release.
      }
      loop = null;
      setStatus(finalStatus, text);
    })();
    const settled = task.finally(() => { if (closing === settled) { closing = null; render(); } });
    closing = settled;
    return settled;
  }

  function disconnect() {
    manualOff = true;
    if (settings.transport === 'bluetooth') return closeBluetooth('idle', '');
    return closeConnection('idle', '');
  }

  // A fresh start on another way in, as choosing it in the old list of ways was.
  function useTransport(next) {
    ++generation;
    settings.transport = next;
    if (next !== 'bluetooth') settings.wire = next;
    serial = next === 'local' ? localSerial : next === 'browser' ? browserSerial : null;
    saveSettings();
    setStatus('idle', '');
  }

  // One of the two big buttons, kind 'bluetooth' or 'usb'. On the way in use a second click disconnects
  // (or retries a close that failed, or gives up an attempt still running), as the old 连接/断开 button
  // did. The other one switches over without asking, but not while an attempt or a close is still
  // running: that is refused and the status line says why.
  // Nothing is awaited before connect() unless a connection has to be closed first: the browser opens its
  // chooser only from the click itself.
  function choose(kind) {
    const next = kind === 'bluetooth' ? (bluetooth ? 'bluetooth' : null) : wire();
    if (!next) return Promise.resolve();
    const mine = kindOf(settings.transport) === kind;
    if (mine && status === 'connecting' && !closing) return disconnect();
    if (status === 'connecting' || status === 'closing' || pendingConnect || closing) {
      if (!mine) say(status === 'closing' || closing ? '正在断开鼓，请稍候再换。' : `正在用${kindName(kindOf(settings.transport))}连接，等它连上或者失败了，再换${kindName(kind)}。`);
      return Promise.resolve();
    }
    if (mine && (port || status === 'connected')) return disconnect();
    if (port && status === 'error') { say('直连还没有断开：先点“直连”上的“重试断开”。'); return Promise.resolve(); }
    const start = () => { if (settings.transport !== next) useTransport(next); return connect(); };
    if (status !== 'connected') return start();
    return disconnect().then(() => { if (!port && !closing && status === 'idle') return start(); return undefined; });
  }

  // Which way 直连 takes (高级设置). The way in use changes with it while it is a serial one and idle.
  function setWire(value) {
    const next = wireOf(value);
    const serialBusy = settings.transport !== 'bluetooth' && !!(port || pendingConnect || closing);
    if (next && next !== settings.wire && !serialBusy) {
      ++portsGeneration; portsLoading = false;
      settings.wire = next;
      if (settings.transport !== 'bluetooth') { manualOff = true; useTransport(next); } else saveSettings();
      refreshPorts();
    }
    render();
  }

  function say(text) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice = ''; render(); }, 4000);
    render();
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

  // The ports of the local service, for 高级设置 › 连接. 直连 picks the drum's by itself (guessPort).
  async function refreshPorts() {
    if (!localSerial || wire() !== 'local' || port || pendingConnect || closing) return;
    const run = ++portsGeneration;
    portsLoading = true;
    portsMessage = '正在查找串口…';
    renderPorts();
    try {
      const found = await localSerial.listPorts();
      if (run !== portsGeneration || wire() !== 'local') return;
      localPorts = found;
      selectedPath = guessPort(found);
      portsMessage = found.length ? '' : '没有找到串口。插好鼓后点“刷新”。';
    } catch (error) {
      if (run !== portsGeneration || wire() !== 'local') return;
      localPorts = []; selectedPath = '';
      portsMessage = error.message || '本机串口服务未响应，请重启 serve.py。';
    } finally {
      if (run === portsGeneration) { portsLoading = false; renderPorts(); }
    }
  }

  function renderPorts() {
    if (!dialog) return;
    const local = wire() === 'local';
    const busy = !!(port || pendingConnect || closing);
    $('#sp-local-row', dialog).hidden = !local;
    $('#sp-port-note', dialog).hidden = !local || !portsMessage;
    const select = $('#sp-port', dialog);
    const options = `<option value="">${localPorts.length > 1 ? '选择鼓的串口' : '自动'}</option>` + localPorts.map(item => `<option value="${escapeHtml(item.path)}">${escapeHtml(item.path)} · ${escapeHtml(item.label || item.path)}</option>`).join('');
    // Written again only when the list changed, so an open list is not closed under the pointer.
    if (portOptions !== options) { portOptions = options; select.innerHTML = options; }
    select.value = selectedPath;
    select.disabled = busy || portsLoading;
    $('#sp-refresh', dialog).disabled = busy || portsLoading;
    $('#sp-port-note', dialog).textContent = portsMessage;
    // 直连 could not tell which port is the drum's: the list asks, and the 高级设置 row points at it.
    const asking = local && askPort;
    $('#sp-local-row', dialog).classList.toggle('sp-ask', asking);
    $('#sp-adv-flag', dialog).hidden = !asking || !!settings.advanced;
  }

  // 高级设置 › 连接 in view, with the port list focused: 直连 needs the user to say which port is the drum.
  // `scroll` false: the caller has already scrolled it into view.
  function showPortChoice(scroll = true) {
    const select = $('#sp-port', dialog);
    if (!select || select.closest('[hidden]')) return;
    const group = $('#sp-group-connect', dialog);
    requestAnimationFrame(() => {
      if (scroll) group.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      select.focus({ preventScroll: true });
    });
  }
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // A strike without a landing spot (nothing found in its zone) reads as —, rather than stopping the panel.
  const place = (row, column, digits = 0) => (Number.isFinite(row) && Number.isFinite(column) ? `行 ${row.toFixed(digits)} · 列 ${column.toFixed(digits)}` : '—');
  const placeOfCell = (cell) => (cell >= 0 ? `${place(rowOf(cell), columnOf(cell))} · 通道 CH ${sensor.channelOf(cell)}` : '—');
  const strikeName = (strike) => `第 ${strike.id} 次 · ${zoneLabel(strike.zone)} ${zoneInfo(strike.zone, strike.layout).name}`;
  // A zone as the picture names it: the drums' number and short name, or the piano key.
  const zoneTag = (zone, side) => { const info = zoneInfo(zone, side); return (side || layout().name) === 'piano' ? info.name : `${zoneLabel(zone)} ${info.short}`; };

  /** The strike the picture is held on, or null while it shows the live data (always, with 高级设置 closed). */
  function heldStrike() {
    if (!settings.advanced) return null;
    if (selected !== null) return strikes.find((strike) => strike.id === selected) || null;
    return settings.hold && strikes.length ? strikes[strikes.length - 1] : null;
  }

  // One line on what to do next, in plain words, for whichever way is in use. The figures (frames a
  // second, the exact failure) are under 高级设置 › 实测数据.
  function statusLine() {
    if (notice) return notice;
    if (!anyWay()) {
      return `这个浏览器连不了鼓。请在电脑上用 Edge 或 Chrome${window.isSecureContext === false ? '，通过 https 或 http://127.0.0.1:8765' : ''} 打开这个网页。`;
    }
    const cable = settings.transport !== 'bluetooth';
    if (status === 'connected') {
      if (rate.fps > 0) return '已连接，敲一下试试。';
      if (performance.now() - connectedAt < 4000) return '已连接，正在等鼓的数据…';
      return cable
        ? '已连接，但一直没收到鼓的数据。拔下 USB 线重新插上再试，原因在“高级设置”里。'
        : '已连接，但一直没收到鼓的数据。确认鼓开着、离电脑不远，再点两下“蓝牙”重连。';
    }
    if (status === 'connecting') {
      if (!cable) return '正在连接…在浏览器弹出的蓝牙列表里选鼓，再确认。';
      return settings.transport === 'local' ? '正在连接鼓…' : '正在连接…在浏览器弹出的列表里选鼓（名字里通常有 USB-SERIAL 或 CH340），再点“连接”。';
    }
    if (message) return message;
    return idleLine();
  }

  function idleLine() {
    const usb = wire();
    if (usb && bluetooth) return '插上鼓的线点“直连”，或者打开鼓的电源点“蓝牙”。';
    if (usb === 'local') return '把鼓的 USB 线插到这台电脑上，再点“直连”。';
    if (usb) return '把鼓的 USB 线插到这台电脑上，点“直连”，在弹出的列表里选它。';
    return '打开鼓的电源，点“蓝牙”，在浏览器弹出的列表里选它。';
  }

  // The caption of each big button: how that way works, why it is not there, or how to undo it.
  function pickNote(kind, state) {
    if (kind === 'bluetooth' ? !bluetooth : !wire()) return kind === 'bluetooth' ? '这个浏览器用不了蓝牙' : '这个浏览器用不了 USB 线';
    if (state === 'connected') return '再点一下断开';
    if (state === 'connecting') return '再点一下取消';
    if (state === 'closing') return '请稍候';
    if (state === 'retry') return '还没断开，点一下再试';
    if (kind === 'bluetooth') return '不用线，在弹出的列表里选鼓';
    return wire() === 'local' ? '用 USB 线插到这台电脑上' : '插上线，在弹出的列表里选鼓';
  }

  // Under the picture: which way round it is drawn.
  function hintLine() {
    if (piano()) return '按到哪里，哪里就亮。1 在左边，走线带在右手边。';
    if (!mirrored()) return '图是传感器正面，和你面前的鼓面左右相反。';
    return FACE_HINT;
  }

  // The eight cards of the side being read: the drum's eight zones from the player's left to right, or the piano's keys.
  function zoneCardsHTML() {
    if (piano()) return layout().pads.map((_, zone) => `<div class="sp-zone key" data-zone="${zone}"><span>${escapeHtml(zoneInfo(zone).name)}</span><div class="sp-meter"><i></i><b></b></div></div>`).join('');
    return ZONE_ORDER.map((zone) => `<div class="sp-zone" data-zone="${zone}"><span>${zoneLabel(zone)} ${escapeHtml(zoneInfo(zone).name)}</span><div class="sp-meter"><i></i><b></b></div></div>`).join('');
  }

  function build() {
    dialog = document.createElement('dialog');
    dialog.id = 'sensor-panel';
    dialog.setAttribute('aria-labelledby', 'sensor-panel-title');
    const choice = (name, label, options) => `<div class="segmented" role="group" aria-label="${label}">${options.map(([value, text]) => `<button type="button" data-sp-${name}="${value}">${text}</button>`).join('')}</div>`;
    // A big button for each way in, drawn as the app draws it: icon, name, what it is doing, and a caption
    // on how it works or how to undo it.
    const pick = (kind) => {
      const usb = kind === 'usb';
      return `<button type="button" class="sp-pick ${kind}" data-sp="connect" data-transport="${kind}" id="${usb ? 'sp-connect' : 'sp-bt'}" aria-pressed="false" aria-labelledby="sp-${kind}-title sp-${kind}-state" aria-describedby="sp-${kind}-note">`
        + `<span class="sp-pick-icon">${usb ? ICON_USB : ICON_BLUETOOTH}</span>`
        + `<span class="sp-pick-name" id="sp-${kind}-title"><strong>${usb ? '直连' : '蓝牙'}</strong>${usb ? '<em>USB 线</em>' : ''}</span>`
        + `<span class="sp-pick-state" id="sp-${kind}-state"></span>`
        + `<small class="sp-pick-note" id="sp-${kind}-note"></small></button>`;
    };
    const field = (id, label, min, max, step) => `<div class="sp-field"><div class="sp-label"><label for="${id}">${label}</label><output id="${id}-label"></output></div><input type="range" id="${id}" min="${min}" max="${max}" step="${step}"></div>`;
    dialog.innerHTML = `<div class="sp-body">
      <div class="sp-top"><h2 id="sensor-panel-title">鼓设备</h2><button type="button" class="sp-close" data-sp="close" aria-label="关闭">${ICON_CLOSE}</button></div>
      <div class="sp-layout">
        <div class="sp-side" id="sp-side">
          <div class="sp-connect">
            <p class="sp-status" id="sp-status" role="status"></p>
            <h3 class="sp-how" id="sp-how">怎么连</h3>
            <div class="sp-picks" role="group" aria-labelledby="sp-how">${pick('bluetooth')}${pick('usb')}</div>
            <div class="sp-quick">
              <label class="sp-check sp-switch" id="sp-auto-row"><input type="checkbox" id="sp-auto"><span>找到鼓后自动连接</span></label>
              <button type="button" class="sp-test" data-sp="test" id="sp-test">${ICON_SOUND}<span id="sp-test-label">试听鼓声</span></button>
            </div>
          </div>
          <button type="button" class="sp-adv-row" id="sp-adv-toggle" data-sp="advanced" aria-expanded="false" aria-controls="sp-advanced sp-monitor">${ICON_GEAR}<span>高级设置</span><i class="sp-adv-flag" id="sp-adv-flag" aria-hidden="true" hidden></i>${ICON_CHEVRON}</button>
          <div class="sp-advanced" id="sp-advanced" role="region" aria-label="高级设置" hidden>
            <section class="sp-group" id="sp-group-connect"><h3>连接</h3>
              <div class="sp-row"><label for="sp-transport">直连方式</label><select id="sp-transport"><option value="local">本机服务（推荐）</option><option value="browser">浏览器串口</option></select></div>
              <p class="hint" id="sp-mode-note"></p>
              <div class="sp-row sp-port-line" id="sp-local-row"><label for="sp-port">鼓的串口</label><select id="sp-port"><option value="">自动</option></select><button type="button" class="btn ghost sp-small" data-sp="refresh" id="sp-refresh">刷新</button></div>
              <p class="hint sp-port-note" id="sp-port-note" role="status"></p>
              <div class="sp-row" id="sp-baud-row"><label for="sp-baud" id="sp-baud-label">波特率</label><select id="sp-baud">${BAUD_RATES.map((value) => `<option value="${value}">${value}</option>`).join('')}</select></div>
              <label class="sp-check"><input type="checkbox" id="sp-strict"> 只接受完整的帧（缺了字节的帧直接丢掉）</label>
              <p class="hint">串口、波特率和帧只在直连时用，一般不用改。蓝牙收的是鼓的通知（服务 FFF0、特征 FFF1），不用波特率。</p>
            </section>
            <section class="sp-group"><h3>鼓面</h3>
              <div class="sp-tools">
                ${choice('view', '图上写哪一种数值', [['processed', '处理后的数值'], ['raw', '原始读数']])}
                ${choice('hold', '图上是实时数据还是停在击打的时候', [['live', '实时'], ['hit', '停在击打瞬间']])}
                <div id="sp-side-choice">${choice('side', '从哪一面看', [['drum', '鼓面视角'], ['front', '传感器正面']])}</div>
              </div>
              ${field('sp-noise', '底噪扣除', 0, 255, 1)}
              <p class="hint">每个点的读数（0–255）都先减去这个数，再用来显示和识别击打。不敲鼓时图里有点在闪、或者没敲也响，就往上调，调到图里没有亮点为止。</p>
              <p class="hint" id="sp-side-note"></p>
            </section>
            <section class="sp-group"><h3>击打</h3>
              <div class="sp-zones" id="sp-zones">${zoneCardsHTML()}</div>
              <p class="hint" id="sp-zones-note"></p>
              ${field('sp-sensitivity', '灵敏度', 0, 100, 1)}
              ${field('sp-retrigger', '连击间隔', 20, 150, 5)}
              <p class="hint" id="sp-hits-note">轻轻敲没反应，就把灵敏度调高；没敲也响，就调低，或者把“底噪扣除”调高。连击间隔是同一个位置两下之间最短隔多久，快速连打时漏了就调小。</p>
            </section>
            <section class="sp-group"><h3>实测数据</h3>
              <dl class="sp-stats" id="sp-stats"></dl>
              <p class="sp-raw" id="sp-raw" hidden></p>
              <div class="sp-info">
                <section class="sp-card" id="sp-hit" aria-live="polite"></section>
                <section class="sp-card" id="sp-now"></section>
                <section class="sp-card sp-wide" id="sp-hits"></section>
              </div>
              <p class="hint">${DATA_NOTE}</p>
            </section>
            <section class="sp-group"><h3>其他</h3>
              <button type="button" class="btn ghost sp-small" data-sp="save">保存最近 ${RECORD_SECONDS} 秒的原始数据</button>
              <p class="hint" id="sp-note" role="status"></p>
              <p class="hint">原声鼓组采样：Pearl Master Studio Pack 1，作者 enoe，CC BY 3.0（creativecommons.org/licenses/by/3.0），文件未作修改；来源 oramics.github.io/sampled。电子鼓组为合成音色。</p>
            </section>
          </div>
        </div>
        <div class="sp-main">
          <div class="sp-stage"><div class="sp-mat"><span class="sp-band" aria-hidden="true">走线带</span><canvas id="sp-map" role="img" aria-label="鼓面的八个区和实时压力，敲到哪里哪里亮"></canvas></div></div>
          <div class="sp-under"><p class="sp-hint" id="sp-hint"></p><span class="sp-flash" id="sp-flash" aria-hidden="true" hidden></span></div>
          <div class="sp-monitor" id="sp-monitor" role="region" aria-label="鼓面读数" hidden>
            <p class="sp-shown" id="sp-shown" role="status"></p>
            <p class="sp-last" id="sp-last"></p>
            <p class="hint" id="sp-readout"></p>
          </div>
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
      else if (data.sp === 'connect') { choose(data.transport === 'bluetooth' ? 'bluetooth' : 'usb'); return; }
      else if (data.sp === 'advanced') { toggleAdvanced(); return; }
      else if (data.sp === 'test') { preview(); return; }
      else return;
      saveSettings();
      infoStale = true;
      render();
    });
    dialog.addEventListener('change', (event) => {
      const target = event.target;
      if (target.id === 'sp-baud') { settings.baudRate = Number(target.value); saveSettings(); }
      else if (target.id === 'sp-port') {
        selectedPath = target.value;
        // The port 直连 was waiting for is chosen: what to do next is to click it.
        if (askPort && selectedPath) { askPort = false; if (status === 'error') setStatus('idle', ''); else render(); }
      }
      else if (target.id === 'sp-transport') setWire(target.value);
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
    dialog.addEventListener('close', () => { cancelAnimationFrame(drawing); returnFocus(); });
    const canvas = $('#sp-map', dialog);
    canvas.addEventListener('pointermove', (event) => {
      const box = canvas.getBoundingClientRect();
      const shown = Math.floor((event.clientX - box.left) / box.width * GRID_COLS) - 1;
      const row = Math.floor((event.clientY - box.top) / box.height * GRID_ROWS) - 1;
      pointerCell = shown >= 0 && shown < sensor.COLS && row >= 0 && row < sensor.ROWS ? row * sensor.COLS + columnAt(shown) : -1;
    });
    canvas.addEventListener('pointerleave', () => { pointerCell = -1; });
  }

  // 高级设置 opens in place and stays as it was left. Its figures are written while it is open. Opened low
  // in the part that scrolls (the left column of a wide window, else the whole dialog), that part scrolls
  // its row to the top, where the row stays while the settings scroll under it.
  function toggleAdvanced() {
    settings.advanced = !settings.advanced;
    advancedAtOpen = false;
    saveSettings();
    selected = null;
    infoStale = true;
    render();
    if (!settings.advanced) return;
    renderNow(); drawLevels();
    const row = $('#sp-adv-toggle', dialog);
    requestAnimationFrame(() => {
      const scroller = [$('#sp-side', dialog), dialog].find((box) => box.scrollHeight > box.clientHeight + 1 && getComputedStyle(box).overflowY !== 'visible');
      if (scroller) {
        const view = scroller.getBoundingClientRect();
        const spot = row.getBoundingClientRect();
        if (view.bottom - spot.bottom < 300) scroller.scrollTo({ top: scroller.scrollTop + spot.top - view.top - scroller.clientTop, behavior: reducedMotion() ? 'auto' : 'smooth' });
      }
      // 直连 is waiting for a port: 连接, right under the row, has the list focused.
      if (askPort) showPortChoice(false);
    });
  }

  // 试听鼓声: the eight voices one after another, each zone lighting up as it sounds (the piano side
  // plays its eight keys). A voice of its own: the page's is not reachable from here, and this one is
  // the same kit at the level the page starts with.
  async function preview() {
    const Voices = window.BeatAudio;
    if (!Voices) return;
    if (!previewAudio) { previewAudio = new Voices(); previewAudio.setVolume(0.65); }
    try { await previewAudio.unlock(); } catch (_) { toast('声音没有启动，请再点一次“试听”。'); return; }
    const side = layout();
    const order = side.name === 'piano' ? side.pads.map((_, zone) => zone) : ZONE_ORDER;
    const start = previewAudio.now + 0.05;
    order.forEach((zone, index) => {
      const pad = side.pads[zone];
      const key = side.name === 'piano' && window.BeatPiano ? window.BeatPiano.keyOf(pad) : null;
      const at = start + index * 0.22;
      if (key) previewAudio.piano(key.midi, 0.6, at); else previewAudio.hit(pad, 0.6, at);
      setTimeout(() => { if (layout() === side) zoneHitAt[zone] = performance.now(); }, Math.max(0, (at - previewAudio.now) * 1000));
    });
  }

  // The focus goes back where it was; if that is gone with the dialog it came from, to the page's
  // input and sound pill, rather than to nowhere.
  function returnFocus() {
    setTimeout(() => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      const usable = (element) => element && element !== document.body && element.isConnected && element.getClientRects().length && !element.closest('dialog:not([open])');
      const back = [opener, ...document.querySelectorAll('.connection-pill[data-action="device"]')].find(usable);
      if (back) back.focus({ preventScroll: true });
    }, 0);
  }

  function openPanel() {
    const pageDialog = $('#dialog');
    const fresh = !dialog || !dialog.open;
    if (fresh) opener = document.activeElement;
    if (pageDialog && pageDialog.open) pageDialog.close();
    if (!dialog) build();
    if (fresh) advancedAtOpen = !!settings.advanced;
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

  // 实测数据: how fast and how whole the data comes, and why the last connection failed: in plain words,
  // then the browser's (or the local service's) own, in small type for whoever needs it.
  function renderStats() {
    if (!dialog) return;
    const live = status === 'connected';
    const stats = pipeline.stats;
    const rows = [
      ['数据帧率', live ? `${Math.round(rate.fps)} 帧/秒（${Math.round(rate.bps / 1000)} KB/秒）` : '—'],
      [settings.strict ? '丢掉的坏帧 / 丢弃字节' : '帧边界出错 / 丢弃字节', live ? `${stats.bad} / ${stats.dropped}` : '—'],
      ['击打', live ? String(stats.hits) : '—'],
    ];
    // Bytes but no frame: the usual cause is a baud rate other than the drum's.
    if (live && settings.transport !== 'bluetooth' && rate.bps > 0 && !(rate.fps > 0)) rows.push(['收不到完整的帧', '检查上面“连接”里的波特率']);
    if (overruns) rows.push(['浏览器来不及读', `${overruns} 次`]);
    if (lastProblem) rows.push(['上次没连上', lastProblem.why]);
    $('#sp-stats', dialog).innerHTML = rows.map(([name, value]) => `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd>`).join('');
    const raw = $('#sp-raw', dialog);
    const words = lastProblem && lastProblem.raw ? lastProblem.raw : '';
    raw.hidden = !words;
    const html = words ? `<span>${settings.transport === 'local' ? '本机服务原文' : '浏览器原文'}</span><code>${escapeHtml(words)}</code>` : '';
    if (raw.innerHTML !== html) raw.innerHTML = html;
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
      lastLine = `${held ? '' : '最近一击：'}${strikeName(strike)} · 落点 ${place(figures.row, figures.column, 1)} · 力度 ${Math.round(strike.velocity * 100)}%`;
    }
    $('#sp-last', dialog).textContent = lastLine;
    if (!strike) {
      card.innerHTML = `<h4>这一次击打</h4><p class="hint">还没有击打。连上鼓之后敲一下，这里显示它落在哪里、有多重。</p>`;
    } else {
      const figures = strikeFigures(strike);
      const clock = strike.clock;
      const rows = [
        ['落点', place(figures.row, figures.column, 1)],
        ['最重的点', placeOfCell(figures.cell)],
        ['最重的点的读数', `原始 ${figures.rawPeak} · 处理后 ${figures.processedPeak}`],
        ['鼓区里受力的点', `${figures.points} 个`],
        ['力度', strike.layout === 'piano' ? `${Math.round(strike.velocity * 100)}%（触发时琴键升高 ${strike.rise}，门槛 ${pipeline.threshold}）` : `${Math.round(strike.velocity * 100)}%（这一下增加的压力 ${strike.rise}）`],
        ...(strike.latency === null ? [] : [['识别用时', `${Math.round(strike.latency)} 毫秒（等这一下到最重）`]]),
        ['时间', `${two(clock.getHours())}:${two(clock.getMinutes())}:${two(clock.getSeconds())}.${String(clock.getMilliseconds()).padStart(3, '0')}${strike.gap === null ? '' : ` · 距上一次 ${Math.round(strike.gap)} 毫秒`}`],
      ];
      card.innerHTML = `<h4>${selected !== null ? '选中的击打' : '这一次击打'}</h4><p class="sp-hit-title"><i style="background:${escapeHtml(zoneInfo(strike.zone, strike.layout).color)}"></i>${escapeHtml(strikeName(strike))}</p>${listHtml(rows)}`;
    }

    const list = strikes.slice(-STRIKES_LISTED).reverse();
    $('#sp-hits', dialog).innerHTML = `<h4>最近的击打</h4>${list.length
      ? `<ol class="sp-hit-list">${list.map((item) => {
        const figures = strikeFigures(item);
        return `<li><button type="button" data-strike="${item.id}"${held && held.id === item.id ? ' class="active"' : ''}>第 ${item.id} 次 · ${escapeHtml(zoneInfo(item.zone, item.layout).name)} · ${place(figures.row, figures.column, 1)} · 原始 ${figures.rawPeak} · 力度 ${Math.round(item.velocity * 100)}%</button></li>`;
      }).join('')}</ol><p class="hint">点一条，鼓面的图就停在那一击压力最大的时候。</p>`
      : '<p class="hint">敲过的每一下会列在这里。</p>'}`;

    let shown = status === 'connected' ? '图上是实时数据。' : '连上鼓之后，图上显示实时数据。';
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
      card.innerHTML = '<h4>现在鼓面上</h4><p class="hint">连上鼓之后，这里显示当前的读数。</p>';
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
    card.innerHTML = `<h4>现在鼓面上</h4>${listHtml([
      ['有读数的点', `${pressed} 个，处理后 ${left} 个`],
      ['最大原始读数', peakCell < 0 ? '0' : `${peak} · ${placeOfCell(peakCell)}`],
      ['压力中心（处理后）', centre ? place(centre.row, centre.column, 1) : '—'],
    ])}`;
  }

  // The two big buttons: what each way is doing, and whether it can be used now.
  function renderPicks() {
    const active = kindOf(settings.transport);
    const busy = status === 'connecting' || status === 'closing';
    dialog.querySelectorAll('.sp-pick').forEach((button) => {
      const kind = button.dataset.transport;
      const ready = kind === 'bluetooth' ? !!bluetooth : !!wire();
      const mine = ready && active === kind;
      let state = 'idle';
      if (mine && port && status === 'error') state = 'retry';
      else if (mine && (status === 'connected' || status === 'connecting' || status === 'closing')) state = status;
      button.dataset.state = ready ? state : 'off';
      button.disabled = !ready;
      button.setAttribute('aria-pressed', String(state !== 'idle'));
      // A click on its own attempt gives it up; while it closes it waits. The other one only says why it
      // waits (the status line), while an attempt or a close is running or a port that failed to close is held.
      const waits = ready && (mine ? state === 'closing' : busy || (!!port && status === 'error'));
      if (waits) button.setAttribute('aria-disabled', 'true'); else button.removeAttribute('aria-disabled');
      $('.sp-pick-state', button).textContent = PICK_STATE[ready ? state : 'off'];
      $('.sp-pick-note', button).textContent = pickNote(kind, state);
    });
  }

  function render() {
    if (!dialog) return;
    const line = $('#sp-status', dialog);
    line.textContent = statusLine();
    line.dataset.state = anyWay() ? (notice ? 'notice' : status) : 'error';
    renderPicks();
    renderPorts();
    const busy = !!port || status === 'connecting' || status === 'closing';
    const serialBusy = settings.transport !== 'bluetooth' && busy;
    const way = wire();
    const transport = $('#sp-transport', dialog);
    transport.options[0].disabled = !localSerial;
    transport.options[1].disabled = !browserSerial;
    transport.value = way || 'local';
    transport.disabled = serialBusy || !way;
    $('#sp-mode-note', dialog).textContent = !way
      ? '这个浏览器读不了串口：Web Serial 要用电脑上的 Edge 或 Chrome，本机服务要通过 http://127.0.0.1:8765 打开本页面。'
      : way === 'local'
        ? '由这台电脑上的本机服务读串口，页面只接收数据。只插着一个串口、或者认得出鼓的芯片（CH340 等）时，“直连”会自己选好。'
        : '由浏览器自己读串口（Web Serial）。CH341 在此电脑上曾在接收数据时蓝屏，建议用本机服务。';
    const baud = $('#sp-baud', dialog);
    baud.value = String(settings.baudRate);
    baud.disabled = serialBusy;
    $('#sp-strict', dialog).checked = settings.strict;
    $('#sp-auto', dialog).checked = settings.autoConnect;
    // Only a cable connects by itself (Bluetooth needs a click every time).
    $('#sp-auto-row', dialog).hidden = !way;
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
    $('#sensor-panel-title', dialog).textContent = piano() ? '鼓设备 · 琴键面' : '鼓设备';
    $('#sp-test-label', dialog).textContent = piano() ? '试听琴声' : '试听鼓声';
    $('#sp-test', dialog).hidden = !window.BeatAudio;
    $('#sp-side-choice', dialog).hidden = piano();
    $('#sp-zones-note', dialog).textContent = piano()
      ? '现在读的是鼓垫背面的八个琴键（要弹的是钢琴）。横条是这个琴键自己的压力：旁边琴键按下时压过来的那一点不算在里面。横条越过竖线（触发门槛）就响；响过以后要松开一半才会再响。'
      : '横条是这个鼓区处理后的压力总和。哪个点的压力突然往上冲，就算敲了一下；慢慢压下去、一直压着都不算。';
    $('#sp-side-note', dialog).textContent = piano()
      ? '行、列是传感器自己的编号，从 0 数起：行 0 在最上面，列 31 靠走线带一侧；通道 CH 是硬件通道表里的编号。琴键这面朝上时，看到的就是传感器正面：1 在左、1↑ 靠走线带，每个琴键占 4 列。帧里另外 320 个没有交叉点的位置不在图上。'
      : '行、列是传感器自己的编号，从 0 数起：行 0 在最上面，列 31 靠走线带一侧；通道 CH 是硬件通道表里的编号。“鼓面视角”和你面前的鼓面方向一致（走线带在左手边），“传感器正面”是它的镜像。帧里另外 320 个没有交叉点的位置不在图上。';
    $('#sp-hint', dialog).textContent = hintLine();
    const open = !!settings.advanced;
    $('#sp-adv-toggle', dialog).setAttribute('aria-expanded', String(open));
    $('#sp-advanced', dialog).hidden = !open;
    $('#sp-monitor', dialog).hidden = !open;
    dialog.classList.toggle('adv-open', open);
    dialog.classList.toggle('adv-held', open && advancedAtOpen);
    renderSliders();
    renderStats();
  }

  // ---------- the picture ----------

  // Column of the sensor shown at a place in the picture, and the other way round. Seen from the
  // drum side the sensor's own picture is mirrored left to right.
  // The piano side is the mat turned over, so the player sees the sensor's own picture there.
  // The tools of the picture (view, hold, side) are part of 高级设置: with it closed the picture is the
  // plain live one, seen as the player sees the mat.
  const mirrored = () => (settings.side === 'drum' || !settings.advanced) && !piano();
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
    const axes = !!settings.advanced;      // the sensor's row and column numbers are for 高级设置
    const key = [canvas.width, canvas.height, ratio, mirrored(), numbers, layout().name, axes].join('|');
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
    if (axes) {
      for (let shown = 0; shown < cols; shown += 1) if (columnAt(shown) % step === 0) context.fillText(String(columnAt(shown)), left(shown) + cell / 2, cell / 2);
      for (let row = 0; row < rows; row += 1) if (row % step === 0) context.fillText(String(row), cell / 2, top(row) + cell / 2);
    }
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
      const text = zoneTag(zone);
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
    const showRaw = settings.advanced && settings.view === 'raw';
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
    if (pointerCell >= 0 && settings.advanced) {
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
      const mark = card.querySelector('.sp-meter b');
      mark.hidden = !pipeline.threshold;
      mark.style.left = `${clamp(pipeline.threshold / scale, 0, 1) * 100}%`;
      card.classList.toggle('hit', now - zoneHitAt[zone] < 160);
    });
  }

  // For a moment after a strike, the zone (named as the picture names it) and its force, beside the
  // line under the picture: on the picture it would cover the zones.
  function drawFlash(now) {
    const chip = $('#sp-flash', dialog);
    const last = strikes[strikes.length - 1];
    const age = last ? now - last.markedAt : Infinity;
    if (!(age >= 0 && age < MARK_MS)) { if (!chip.hidden) chip.hidden = true; return; }
    if (chip.dataset.id !== String(last.id)) {
      const info = zoneInfo(last.zone, last.layout);
      chip.dataset.id = String(last.id);
      chip.innerHTML = `<i style="background:${escapeHtml(info.color)}"></i>${escapeHtml(zoneTag(last.zone, last.layout))}<b>${Math.round(last.velocity * 100)}%</b>`;
    }
    chip.hidden = false;
    chip.style.opacity = String(clamp((MARK_MS - age) / (MARK_MS * 0.4), 0, 1));
  }

  function frame(now) {
    if (!dialog || !dialog.open) return;
    if (now - lastDraw >= 30) {
      lastDraw = now;
      drawMap();
      drawFlash(performance.now());
      // The figures of 高级设置 are written only while they can be seen.
      if (settings.advanced) {
        drawLevels();
        if (infoStale) { infoStale = false; renderStrikes(); }
        if (now - lastInfo >= 200) { lastInfo = now; renderNow(); }
      }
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
    get supported() { return anyWay(); },
    open: openPanel,
    connect,
    disconnect,
    /** A few words for the pages' own dialog. */
    statusText: () => (!anyWay() ? '此浏览器不支持' : status === 'connected' ? '已连接' : status === 'connecting' ? '正在连接…' : status === 'closing' ? '正在断开…' : port ? '断开未完成' : status === 'error' ? '已断开' : '未连接'),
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
        supported: anyWay(), status, message, settings: Object.assign({}, settings), open: !!(dialog && dialog.open), layout: layout().name,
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
