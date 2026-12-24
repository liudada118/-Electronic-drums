/* BEATLAB inside the Android app: joins the pages to the native drum module.
   Loaded after audio.js and before app.js. In a normal browser (no app around) it does nothing. */
(function () {
  'use strict';
  const native = window.ReactNativeWebView;
  if (!native || typeof native.postMessage !== 'function') return;

  // The eight pads in the native module's order, with the names and colours used until the pages'
  // own list (BeatLab.pads) is there.
  const PADS = ['crash', 'tomHi', 'ride', 'snare', 'tomMid', 'hat', 'kick', 'tomLo'];
  // Pad of each zone (01 … 08), as ZONE_PADS in the pages' drum-sensor.js. Eight strips of four columns side by
  // side, like the keys of the piano side; they run left to right on the sensor face, so right to left on the
  // playing side, where they read hat, crash, snare, tomHi, kick, tomMid, tomLo, ride (A S D F H J K L), the order
  // of the game's lanes.
  const ZONE_PADS = ['ride', 'tomLo', 'tomMid', 'kick', 'tomHi', 'snare', 'crash', 'hat'];
  // The zones' layout the saved choices belong to. Choices saved for an earlier mat (three rows, then round zones
  // laid out like a kit) name zones that are now elsewhere on the mat, so they are dropped for the new defaults.
  const ZONE_VERSION = 3;
  // The eight keys on the piano side of the mat, as the pages name them (piano.js KEYS), key 0 … 7.
  const PIANO_KEYS = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si', 'doHi'];
  const PAD_INFO = {
    crash: ['碎音镲', '碎镲', '#e8ebf0'], tomHi: ['高音通鼓', '高通', '#f0a8cf'], ride: ['叮叮镲', '叮镲', '#86cdea'], snare: ['军鼓', '军鼓', '#a5dbca'],
    tomMid: ['中音通鼓', '中通', '#bdacf0'], hat: ['踩镲', '踩镲', '#e7cf90'], kick: ['底鼓', '底鼓', '#ff8968'], tomLo: ['低音通鼓', '低通', '#8fa4ee'],
  };
  // Zones as the player sees them on the drum side of the mat, left to right (zone 08 first).
  const ZONE_ORDER = [7, 6, 5, 4, 3, 2, 1, 0];
  const FRAME_MODES = [['auto', '自动识别'], ['prefix', '帧头在前'], ['suffix', '帧尾在后']];
  const BAUD_RATES = [1000000, 921600, 460800, 230400, 115200];
  // The two ways in, one button each. The native module is always told which one: left to itself it
  // guesses (Bluetooth whenever no cable is in).
  const svg = (body, cls = 'dh-glyph') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const CHOICES = {
    bluetooth: { name: '蓝牙', tag: '', note: '不用线，点开后选要连的鼓', icon: svg('<path d="M7 7l10 10-5 5V2l5 5L7 17"/>') },
    usb: { name: '直连', tag: 'USB 线', note: '用 OTG 转接头插到手机上', icon: svg('<path d="M12 21V4M9.5 6.5 12 4l2.5 2.5M12 16.5 7.5 13.5V11M12 13.5l4.5-3V8"/><circle cx="12" cy="20" r="1.6" fill="currentColor" stroke="none"/><circle cx="7.5" cy="10" r="1.5" fill="currentColor" stroke="none"/><path d="M15.4 6.6h2.2v2.2h-2.2z" fill="currentColor" stroke="none"/>') },
  };
  const ICON_CLOSE = svg('<path d="M6 6l12 12M18 6 6 18"/>', 'dh-icon');
  const ICON_BLUETOOTH = svg('<path d="M7 7l10 10-5 5V2l5 5L7 17"/>', 'dh-glyph');
  const ICON_SOUND = svg('<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>', 'dh-icon');
  const ICON_CHEVRON = svg('<path d="M7 10l5 5 5-5"/>', 'dh-chevron');
  const FACE_HINT = '敲到哪里，哪里就亮。走线带在左手边。';
  const ICON_GEAR = svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>', 'dh-icon');
  // The iOS module reaches the drum over Bluetooth only. Its WebView is WKWebView, where the app's bridge
  // is a message handler under window.webkit; on Android the bridge is a Java object and there is no
  // window.webkit at all.
  const IOS_APP = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ReactNativeWebView);
  const usbPossible = () => !IOS_APP;
  const STORE = 'beatlab-host';
  const CELL = 10;             // canvas pixels per sensing point
  const NOISE_MAX = 100;       // top of the noise slider; a reading is 0-255
  const defaults = {
    zonePads: ZONE_PADS.slice(),
    sensitivity: 0.6,
    // The shortest time between two strikes on one spot: HITLAB's own minRetriggerMs.
    retriggerMs: 30,
    noiseFloor: 8,
    frameMode: 'auto',
    baudRate: 1000000,
    autoConnect: true,
    // The Bluetooth drum picked last: the only one connected without being picked again. A new one is picked from the list.
    lastBluetooth: '',
    // 高级设置 open or closed: closed each time the panel opens (openPanel), opened from its row.
    advancedOpen: false,
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const zoneLabel = (zone) => String(zone + 1).padStart(2, '0');

  function padInfo(pad) {
    const page = window.BeatLab && Array.isArray(window.BeatLab.pads) ? window.BeatLab.pads.find((item) => item.id === pad) : null;
    const known = PAD_INFO[pad];
    if (page) return { name: page.name, short: page.short || page.name, color: page.color };
    return known ? { name: known[0], short: known[1], color: known[2] } : { name: '关闭', short: '关闭', color: '#5a606a' };
  }

  // Settings saved by the four-block version (a layout name and four pads per layout) are not carried
  // over: its blocks do not correspond to zones of the mat.
  function loadSettings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (_) { saved = {}; }
    const settings = JSON.parse(JSON.stringify(defaults));
    if (saved.zoneVersion === ZONE_VERSION && Array.isArray(saved.zonePads) && saved.zonePads.length === PADS.length && saved.zonePads.every((pad) => pad === 'off' || PADS.includes(pad))) {
      settings.zonePads = saved.zonePads.slice();
    }
    if (Number.isFinite(saved.sensitivity)) settings.sensitivity = clamp(saved.sensitivity, 0, 1);
    // 连击间隔 saved before the drums were read by HITLAB (30 - 150, default 55) belonged to the old detection: HITLAB's
    // own 30 ms is used instead. One saved since (retriggerVersion 2) is kept.
    if (Number.isFinite(saved.retriggerMs) && saved.retriggerVersion === 2) settings.retriggerMs = clamp(saved.retriggerMs, 20, 150);
    if (Number.isFinite(saved.noiseFloor)) settings.noiseFloor = clamp(Math.round(saved.noiseFloor), 0, NOISE_MAX);
    if (FRAME_MODES.some(([id]) => id === saved.frameMode)) settings.frameMode = saved.frameMode;
    if (BAUD_RATES.includes(saved.baudRate)) settings.baudRate = saved.baudRate;
    if (typeof saved.autoConnect === 'boolean') settings.autoConnect = saved.autoConnect;
    if (typeof saved.lastBluetooth === 'string' && saved.lastBluetooth.length <= 256) settings.lastBluetooth = saved.lastBluetooth;
    return settings;
  }

  const settings = loadSettings();
  const saveSettings = () => { try { localStorage.setItem(STORE, JSON.stringify(Object.assign({}, settings, { retriggerVersion: 2, zoneVersion: ZONE_VERSION }))); } catch (_) { /* storage full or blocked */ } };
  const sound = { kit: 'studio', volume: 0.68 };
  // The side of the mat the pages play, so the native module reads the drum zones or the piano keys.
  // Not saved: the pages say it again when they load.
  let instrument = 'drum';
  let announced = false;
  let host = { available: true, status: 'idle', message: '', devices: [], deviceId: null, connectionId: null, baudRate: settings.baudRate, nativeSound: false };
  let stats = null;
  let surface = null;          // the mat as the native module describes it
  let requestId = 0;
  let manualOff = false;       // the user disconnected on purpose: do not reconnect behind their back
  let lastTransport = null;    // the side the last connection was asked for, by a button or by itself
  let notice = '';             // why a tap did nothing, shown in the status line for a moment
  let noticeTimer = 0;
  let autoTried = '';          // the drum the last automatic connection was for: one that fails is not tried in a loop
  let autoTimer = null;
  const AUTO_SETTLE_MS = 800;
  // While the list of Bluetooth drums is open it is asked for again this often, so drums that come and go and
  // their signal show.
  const PICK_REFRESH_MS = 2000;
  // The phone holds the panel sideways: the drum face and the advanced settings share the right-hand pane.
  const phoneLayout = window.matchMedia ? window.matchMedia('(max-height:500px) and (min-width:571px)') : null;
  const isPhoneLayout = () => !!(phoneLayout && phoneLayout.matches);
  let chosenDevice = null;
  // The list of Bluetooth drums, open after a tap on 蓝牙: the player picks the drum, nothing is chosen for them.
  let picking = false;
  let pickTimer = null;
  let picker = null;
  let pickerHtml = '';
  let dialog = null;
  let bypassPill = false;
  let lastLevels = null;
  let lastFrame = null;        // the latest 1024 raw bytes, as a binary string
  let lastPeak = -1;           // the highest reading on the mat in that frame, before the noise is taken off
  const zoneHitAt = PADS.map(() => 0);

  function send(action, extra) {
    native.postMessage(JSON.stringify(Object.assign({ type: 'host.command', version: 1, requestId: String(++requestId), action }, extra || {})));
  }
  const configure = (part) => send('configure', { settings: part });
  function pushSettings() {
    configure({ kit: sound.kit, volume: sound.volume, zonePads: settings.zonePads, sensitivity: settings.sensitivity, retriggerMs: settings.retriggerMs, noiseFloor: settings.noiseFloor, frameMode: settings.frameMode, monitor: !!(dialog && dialog.open), instrument });
  }

  // Anything but the piano is the drums, as in the pages' drum-input.js.
  const instrumentOf = (value) => (value === 'piano' ? 'piano' : 'drum');
  function setInstrument(value) {
    const next = instrumentOf(value);
    if (next === instrument) return;
    instrument = next;
    // Before the page has reported ready, pushSettings() carries it.
    if (announced) configure({ instrument });
  }
  window.addEventListener('beatlab:instrument', (event) => setInstrument(event.detail && event.detail.instrument));

  // The native drum sound follows the kit and volume chosen in the pages.
  const voice = window.BeatAudio && window.BeatAudio.prototype;
  if (voice) {
    const setKit = voice.setKit;
    const setVolume = voice.setVolume;
    voice.setKit = function (kit) {
      setKit.call(this, kit);
      const next = kit === 'electronic' ? 'electronic' : 'studio';
      if (next !== sound.kit) { sound.kit = next; configure({ kit: next }); }
    };
    voice.setVolume = function (value) {
      setVolume.call(this, value);
      const next = Number(value);
      if (Number.isFinite(next) && Math.abs(clamp(next, 0, 1) - sound.volume) > 0.001) { sound.volume = clamp(next, 0, 1); configure({ volume: sound.volume }); }
    };
  }

  // Native times and performance.now() run on the same clock with different zero points. Every
  // message carries a native time; the smallest "arrival minus native time" seen is the difference
  // of the zero points plus the fastest trip, so a hit is placed at most that trip too late.
  const trips = [];
  function noteTrip(nativeTime) {
    if (!Number.isFinite(nativeTime)) return;
    trips.push(performance.now() - nativeTime);
    if (trips.length > 240) trips.shift();
  }
  function pageTime(nativeTime) {
    const now = performance.now();
    if (!trips.length || !Number.isFinite(nativeTime)) return now;
    const at = nativeTime + Math.min.apply(null, trips);
    // A hit cannot be in the future, and one that looks very old means the clocks do not match.
    if (at > now) return now;
    if (now - at > 250) { trips.length = 0; return now; }
    return at;
  }

  let toastTimer = 0;
  function toast(text) {
    let element = $('#drum-host-toast');
    if (!element) {
      element = document.createElement('div');
      element.id = 'drum-host-toast';
      element.setAttribute('role', 'status');
      document.body.appendChild(element);
    }
    element.textContent = text;
    element.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => element.classList.remove('show'), 3200);
  }

  // Which side a listed drum belongs to. The Android module says it on every entry; an iOS entry has
  // no such field, so the module's own current transport stands in.
  function transportOf(device) {
    if (device && (device.transport === 'bluetooth' || device.transport === 'usb')) return device.transport;
    if (device && device.vendorId) return 'usb';
    return host.transport === 'bluetooth' ? 'bluetooth' : 'usb';
  }
  const transportName = (transport) => (transport === 'usb' ? '直连' : '蓝牙');
  const listed = (id) => (id ? host.devices.find((item) => item.id === id) : undefined);

  // What the panel is talking to, or about to: the drum's own side while connected, the one that was
  // asked for while connecting, otherwise the chosen drum's or the first one listed.
  function activeTransport() {
    if (!usbPossible()) return 'bluetooth';
    if (host.status === 'connected') {
      const connected = listed(host.deviceId);
      return connected ? transportOf(connected) : (lastTransport || host.transport || 'usb');
    }
    if (host.status === 'connecting') return lastTransport || transportOf(listed(host.deviceId));
    const chosen = listed(chosenDevice) || host.devices[0];
    return chosen ? transportOf(chosen) : 'usb';
  }
  const isBluetooth = () => activeTransport() === 'bluetooth';
  const bluetoothBroken = () => host.adapter === 'unsupported';

  // The native messages name the old single button (连接鼓, 连接, 刷新); the panel's buttons are now
  // 蓝牙 and 直连, so the one the message is about takes its place: by what the message says, else the
  // one last used. A Bluetooth search's failures need not say 蓝牙 (附近只找到其他 JQ 传感器…, 没有搜到…):
  // searching is Bluetooth's. iOS has only 蓝牙.
  const plain = (message) => {
    const text = String(message || '');
    const side = !usbPossible() || /蓝牙|传感器|搜/.test(text) ? 'bluetooth' : /USB/.test(text) ? 'usb' : (lastTransport || activeTransport());
    return text.replace(/“(连接鼓|连接|刷新)”/g, `“${transportName(side)}”`);
  };
  // Some phones open a cable drum only once "OTG" is switched on in their settings.
  const OTG_NOTE = 'OPPO、一加、vivo 要先在设置里打开“OTG 连接”。';
  // A message with no Chinese in it is a system error text: it is said plainly here, and the text
  // itself is under 高级设置 › 实测数据.
  const readable = (text) => /[\u4e00-\u9fff]/.test(text);
  function messageLine(message) {
    const text = String(message || '');
    // The cable found nothing: that is where the OTG setting matters.
    if (/USB/.test(text) && /没有找到鼓/.test(text)) return `没找到插着的鼓，请检查线和转接头。${OTG_NOTE}`;
    if (!readable(text)) return `鼓没有连好。再点一次“${transportName(lastTransport || activeTransport())}”试试，原因在“高级设置”的实测数据里。`;
    return plain(text);
  }

  function statusLine() {
    if (notice) return notice;
    if (!host.available) return '这个安装包没有鼓模块，只能用触控演奏。';
    if (host.status === 'connected') {
      if (!stats || !(stats.framesPerSecond > 0)) return '已连接，正在等鼓的数据…';
      // Plain words only: the frame rate and how the sound is made are under 高级设置 › 实测数据.
      return '已连接，敲一下试试。';
    }
    if (host.status === 'connecting') {
      return activeTransport() === 'bluetooth' ? '正在连接蓝牙鼓…第一次使用时，请在弹窗里允许使用蓝牙。' : '正在连接…如果弹出 USB 授权，请选“确定”。';
    }
    if (host.message) return messageLine(host.message);
    return usbPossible() ? androidLine() : bluetoothLine();
  }

  // Android reaches the drum either way: one line that says what to do next, pointing at the buttons.
  function androidLine() {
    const best = host.devices[0];
    if (best) {
      if (!host.devices.some((device) => device.hasPermission)) return '已发现插着的鼓，还没有授权。点“直连”，在弹窗里选“确定”。';
      return transportOf(best) === 'bluetooth' ? '已发现蓝牙鼓，点“蓝牙”选择要连的鼓。' : '已发现插着的鼓，点“直连”开始。';
    }
    if (host.adapter === 'unauthorized') return '点“蓝牙”搜索蓝牙鼓，第一次会请你允许“附近的设备”。也可以插上线点“直连”。';
    if (host.adapter === 'poweredOff') return '手机蓝牙已关闭。打开蓝牙后点“蓝牙”，或者插上线点“直连”。';
    if (host.adapter === 'location') return '这台手机搜索蓝牙需要打开“定位服务”。打开后点“蓝牙”，或者插上线点“直连”。';
    if (host.adapter === 'unsupported') return '这台设备不支持蓝牙低功耗。请用 OTG 转接头把鼓插到手机上，再点“直连”。';
    // The OTG setting some phones need is under 高级设置 › 连接, not in the first thing to read.
    return '插上鼓的线点“直连”，或者打开鼓的电源点“蓝牙”。';
  }

  // iOS: Bluetooth only.
  function bluetoothLine() {
    if (host.adapter === 'unauthorized') return '没有蓝牙权限。请到 设置 → BEATLAB 打开“蓝牙”。';
    if (host.adapter === 'poweredOff') return '手机蓝牙已关闭。请在控制中心打开蓝牙。';
    if (host.adapter === 'unsupported') return '这台设备不支持蓝牙低功耗，只能用触控演奏。';
    if (!host.devices.length) return '正在搜索蓝牙鼓…请打开鼓的电源并靠近手机。不需要在系统设置里配对。';
    if (!host.devices.some((device) => device.hasPermission)) return '点“蓝牙”开始搜索。第一次会请你允许使用蓝牙。';
    return '已发现鼓，点“蓝牙”选择要连的鼓。';
  }

  function build() {
    dialog = document.createElement('dialog');
    dialog.id = 'drum-host';
    dialog.setAttribute('aria-labelledby', 'drum-host-title');
    const padOptions = PADS.map((pad) => `<option value="${pad}">${padInfo(pad).name}</option>`).join('') + '<option value="off">关闭</option>';
    const zoneCard = (zone) => `<div class="dh-zone" data-zone="${zone}"><span class="dh-zone-number">${zoneLabel(zone)} 区</span><select aria-label="${zoneLabel(zone)} 区对应的鼓" data-zone-pad="${zone}">${padOptions}</select><div class="dh-meter"><i></i><b></b></div></div>`;
    const choice = (transport) => {
      const item = CHOICES[transport];
      return `<button type="button" class="dh-choice" data-host="connect" data-transport="${transport}"${transport === 'usb' ? ' id="dh-connect"' : ''} aria-pressed="false">`
        + `<span class="dh-choice-icon">${item.icon}</span>`
        + `<span class="dh-choice-name"><strong>${item.name}</strong>${item.tag ? `<em>${item.tag}</em>` : ''}</span>`
        + `<span class="dh-choice-state" data-choice-state>连接</span>`
        + `<small class="dh-choice-note" data-choice-note>${item.note}</small></button>`;
    };
    // The status cell keeps room for two lines, so a longer message grows the line into it and nothing
    // under it moves; the line itself is only as tall as what it says.
    dialog.innerHTML = `<div class="dh-body">
      <div class="dh-top"><h2 id="drum-host-title">鼓设备</h2><button type="button" class="dh-close" data-host="close" aria-label="关闭">${ICON_CLOSE}</button></div>
      <div class="dh-main">
        <div class="dh-status-cell"><p class="dh-status" id="dh-status" role="status"></p></div>
        <h3 class="dh-howto" id="dh-howto">怎么连</h3>
        <div class="dh-choices" role="group" aria-labelledby="dh-howto">${choice('bluetooth')}${choice('usb')}</div>
        <div class="dh-quick">
          <label class="dh-check"><input type="checkbox" id="dh-auto"><span id="dh-auto-label">找到鼓后自动连接</span></label>
          <button type="button" class="dh-test" data-host="test">${ICON_SOUND}<span>试听鼓声</span></button>
        </div>
        <div class="dh-face">
          <div class="dh-mat-block" id="dh-mat-block">
            <div class="dh-mat"><span class="dh-band" aria-hidden="true">走线带</span><canvas id="dh-map" width="${32 * CELL}" height="${22 * CELL}" role="img" aria-label="鼓面的八个鼓区和实时压力，走线带在左"></canvas></div>
            <p class="hint" id="dh-face-hint">${FACE_HINT}</p>
          </div>
          <div class="dh-face-sizer" aria-hidden="true"><div class="dh-mat"><span class="dh-band"></span><span class="dh-sizer-map"></span></div><p class="hint">${FACE_HINT}</p></div>
        </div>
        <button type="button" class="dh-advanced-row" id="dh-advanced-toggle" data-host="advanced" aria-expanded="false" aria-controls="dh-advanced">${ICON_GEAR}<span>高级设置</span>${ICON_CHEVRON}</button>
        <div class="dh-advanced" id="dh-advanced" role="region" aria-label="高级设置" hidden>
          <section class="dh-group" data-group="face"><h4>鼓面</h4>
            <div class="dh-face-slot" id="dh-mat-slot"></div>
            <div class="dh-field"><div class="dh-label"><label for="dh-noise">底噪扣除</label><output id="dh-noise-label"></output></div><input type="range" id="dh-noise" min="0" max="${NOISE_MAX}" step="1"></div>
            <p class="hint">鼓面每个点的读数（0–255）都先减去这个数，再用来显示和识别击打。不敲鼓时图里有点在闪、或者没敲也响，就往上调，调到图里没有亮点为止。现在鼓面最大读数（未扣除）：<span id="dh-noise-peak">—</span></p>
            <div class="dh-zones" id="dh-zones">${ZONE_ORDER.map(zoneCard).join('')}</div>
            <p class="hint">八个格子的位置和鼓面一一对应，默认已经配好。横条是这个区的压力。不想用的区可以选“关闭”。</p>
            <div class="dh-reset"><button type="button" class="btn ghost dh-small" data-host="reset-zones">恢复默认对应</button></div>
          </section>
          <section class="dh-group" data-group="hits"><h4>击打</h4>
            <div class="dh-field"><div class="dh-label"><label for="dh-sensitivity">灵敏度</label><output id="dh-sensitivity-label"></output></div><input type="range" id="dh-sensitivity" min="0" max="100" step="1"></div>
            <div class="dh-field"><div class="dh-label"><label for="dh-retrigger">连击间隔</label><output id="dh-retrigger-label"></output></div><input type="range" id="dh-retrigger" min="20" max="150" step="5"></div>
            <p class="hint">轻轻敲没反应，就把灵敏度调高；没敲也响，就调低，或者把“底噪扣除”调高。连击间隔是同一个位置两下之间最短隔多久，快速连打时漏了就调小。</p>
          </section>
          <section class="dh-group" data-group="connect"><h4>连接</h4>
            <div class="dh-row"><label for="dh-device">设备</label><select id="dh-device"></select><button type="button" class="btn secondary dh-small" data-host="refresh">刷新</button></div>
            <p class="hint" id="dh-usb-note"></p>
            <div class="dh-row"><label for="dh-baud">波特率</label><select id="dh-baud">${BAUD_RATES.map((rate) => `<option value="${rate}">${rate}</option>`).join('')}</select></div>
            <div class="dh-row"><label for="dh-frame">分帧</label><select id="dh-frame">${FRAME_MODES.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></div>
            <p class="hint" id="dh-baud-note">波特率和分帧只在直连（USB 线）时用，一般不用改。</p>
          </section>
          <section class="dh-group" data-group="stats"><h4>实测数据</h4>
            <dl class="dh-stats" id="dh-stats"></dl>
            <p class="hint" id="dh-latency-note">延迟只算手机内部：从读到这一帧数据到声音交给扬声器。传感器扫描、USB 传输和扬声器本身不在内，整条链路要用外部设备测。</p>
          </section>
          <section class="dh-group" data-group="other"><h4>其他</h4>
            <button type="button" class="btn ghost dh-small" data-host="keyboard">键盘 / 触控设置</button>
            <p class="hint">原声鼓组采样：Pearl Master Studio Pack 1，作者 enoe，CC BY 3.0（creativecommons.org/licenses/by/3.0），文件未作修改；来源 oramics.github.io/sampled。电子鼓组为合成音色。</p>
          </section>
        </div>
        <button type="button" class="dh-more" id="dh-more" data-host="more" hidden>${ICON_CHEVRON}<span>向下滑动，查看更多设置</span></button>
      </div>
    </div>`;
    document.body.appendChild(dialog);
    $('#dh-advanced', dialog).addEventListener('scroll', renderMore, { passive: true });

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) { closePanel(); return; }
      const button = event.target.closest('[data-host]');
      if (!button) return;
      const action = button.dataset.host;
      if (action === 'close') closePanel();
      else if (action === 'refresh') send('refresh');
      else if (action === 'test') send('test');
      else if (action === 'connect') chooseTransport(button.dataset.transport === 'usb' ? 'usb' : 'bluetooth');
      else if (action === 'advanced') toggleAdvanced();
      else if (action === 'more') { const pane = $('#dh-advanced', dialog); pane.scrollBy({ top: pane.clientHeight * 0.7, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
      else if (action === 'reset-zones') {
        settings.zonePads = ZONE_PADS.slice();
        saveSettings();
        configure({ zonePads: settings.zonePads });
        render();
      } else if (action === 'keyboard') {
        closePanel();
        const pill = $('[data-action="device"]');
        if (pill) { bypassPill = true; try { pill.click(); } finally { bypassPill = false; } }
      }
    });
    dialog.addEventListener('change', (event) => {
      const target = event.target;
      if (target.id === 'dh-device') chosenDevice = target.value || null;
      else if (target.id === 'dh-baud') { settings.baudRate = Number(target.value); saveSettings(); }
      else if (target.id === 'dh-frame') { settings.frameMode = target.value; saveSettings(); configure({ frameMode: settings.frameMode }); }
      else if (target.id === 'dh-auto') { settings.autoConnect = target.checked; saveSettings(); }
      else if (target.dataset.zonePad !== undefined) {
        settings.zonePads[Number(target.dataset.zonePad)] = target.value;
        saveSettings();
        configure({ zonePads: settings.zonePads });
        render();
      }
    });
    dialog.addEventListener('input', (event) => {
      const target = event.target;
      if (target.id === 'dh-sensitivity') {
        settings.sensitivity = Number(target.value) / 100;
        saveSettings();
        configure({ sensitivity: settings.sensitivity });
        renderSliders();
      } else if (target.id === 'dh-retrigger') {
        settings.retriggerMs = Number(target.value);
        saveSettings();
        configure({ retriggerMs: settings.retriggerMs });
        renderSliders();
      } else if (target.id === 'dh-noise') {
        settings.noiseFloor = clamp(Math.round(Number(target.value)) || 0, 0, NOISE_MAX);
        saveSettings();
        configure({ noiseFloor: settings.noiseFloor });
        renderSliders();
        drawMap();
      }
    });
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); closePanel(); });
    if (phoneLayout) {
      const moved = () => { if (dialog) { placeFace(); renderMore(); } };
      if (phoneLayout.addEventListener) phoneLayout.addEventListener('change', moved);
      else if (phoneLayout.addListener) phoneLayout.addListener(moved);
    }
  }

  // Connects one way, always named: without it the module guessed (Bluetooth whenever no cable was in).
  // A drum id goes along only when it is a drum of that kind.
  function connect(transport, device) {
    manualOff = false;
    lastTransport = transport;
    // Asked for now: an automatic connection about to start would only race this one.
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    const target = { transport, baudRate: settings.baudRate };
    if (device && transportOf(device) === transport) target.deviceId = device.id;
    send('connect', target);
  }

  // One of the two big buttons. On its own connection a second tap disconnects (or cancels, while it is
  // still connecting), as the old 断开 / 取消 button did. The other one switches over, but not while an
  // attempt is still running: that is refused and the status line says why.
  function chooseTransport(transport) {
    if (!host.available) return;
    if (transport === 'usb' && !usbPossible()) return;
    const current = activeTransport();
    if (host.status === 'connecting') {
      if (current === transport) { manualOff = true; send('disconnect'); return; }
      showNotice(`正在用${transportName(current)}连接。要换${transportName(transport)}，先点“${transportName(current)}”取消。`);
      return;
    }
    if (host.status === 'connected') {
      if (current === transport) { manualOff = true; send('disconnect'); return; }
      // Close this drum first, so it does not go on sounding natively if the other way finds nothing. Not
      // reconnected by itself either, if the list below is closed without a choice.
      manualOff = true;
      send('disconnect');
    }
    // 蓝牙 lists the drums nearby and the player picks one: the nearest is not simply taken.
    if (transport === 'bluetooth') { openPicker(); return; }
    const chosen = host.devices.find((item) => item.id === chosenDevice);
    connect(transport, chosen && transportOf(chosen) === transport ? chosen : null);
  }

  function showNotice(text) {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice = ''; render(); }, 4000);
    render();
  }

  function toggleAdvanced() {
    settings.advancedOpen = !settings.advancedOpen;
    moreSeen = false;
    renderAdvanced();
    // Opened from the row: from the top, where 鼓面 and its picture are.
    if (settings.advancedOpen) $('#dh-advanced', dialog).scrollTop = 0;
    requestAnimationFrame(renderMore);
  }

  // On a phone held sideways 高级设置 opens in the right-hand pane, which shows only its first group: a note at the
  // pane's foot says there is more below, until the pane is scrolled (a tap on it scrolls it too).
  let moreSeen = false;
  function renderMore() {
    const pane = dialog && $('#dh-advanced', dialog), more = dialog && $('#dh-more', dialog);
    if (!pane || !more) return;
    if (pane.scrollTop > 8) moreSeen = true;
    more.hidden = !settings.advancedOpen || !isPhoneLayout() || moreSeen || pane.scrollHeight - pane.clientHeight < 24;
  }

  // On a phone held sideways the drum face shares the right-hand pane with 高级设置: while that is open
  // the picture moves into its 鼓面 group, the first one, above the noise slider that refers to it.
  // An empty copy of its shape keeps the pane, and so the panel, the same size meanwhile.
  function placeFace() {
    const block = $('#dh-mat-block', dialog);
    const target = settings.advancedOpen && isPhoneLayout() ? $('#dh-mat-slot', dialog) : $('.dh-face', dialog);
    if (block && target && block.parentElement !== target) target.insertBefore(block, target.firstChild);
  }

  function renderAdvanced() {
    const open = !!settings.advancedOpen;
    $('#dh-advanced-toggle', dialog).setAttribute('aria-expanded', String(open));
    $('#dh-advanced', dialog).hidden = !open;
    dialog.classList.toggle('advanced-open', open);
    placeFace();
  }

  function openPanel() {
    if (!dialog) build();
    if (!dialog.open) { settings.advancedOpen = false; moreSeen = false; }
    if (window.BeatLab && window.BeatLab.pause) window.BeatLab.pause();
    render();
    if (!dialog.open) dialog.showModal();
    configure({ monitor: true });
    send('refresh');
  }

  function closePanel() {
    closePicker();
    if (dialog && dialog.open) dialog.close();
    configure({ monitor: false });
  }

  function renderSliders() {
    $('#dh-sensitivity', dialog).value = String(Math.round(settings.sensitivity * 100));
    $('#dh-sensitivity-label', dialog).textContent = `${Math.round(settings.sensitivity * 100)}%`;
    $('#dh-retrigger', dialog).value = String(settings.retriggerMs);
    $('#dh-retrigger-label', dialog).textContent = `${settings.retriggerMs} 毫秒`;
    $('#dh-noise', dialog).value = String(settings.noiseFloor);
    $('#dh-noise-label', dialog).textContent = String(settings.noiseFloor);
  }

  function renderPeak() {
    if (dialog) $('#dh-noise-peak', dialog).textContent = lastPeak >= 0 ? String(lastPeak) : '—';
  }

  function renderStats() {
    if (!dialog) return;
    const audio = stats && stats.audio;
    const known = (value) => Number.isFinite(value) && value >= 0;
    const live = stats && host.status === 'connected';
    const rows = [];
    // What the status line no longer says: the way in use, how the sound is made, a system error text.
    rows.push(['连接', host.status === 'connected' ? `${transportName(activeTransport())}${activeTransport() === 'usb' ? '（USB 线）' : ''}` : host.status === 'connecting' ? '正在连接…' : '未连接']);
    if (host.status === 'connected') rows.push(['鼓声', host.nativeSound ? '手机原生发声（低延迟）' : '原生鼓声不可用，改由页面发声']);
    if (host.message && !readable(host.message)) rows.push(['上次的错误', host.message]);
    rows.push(['数据帧率', live ? `${Math.round(stats.framesPerSecond)} 帧/秒（${Math.round(stats.bytesPerSecond / 1000)} KB/秒）` : '—']);
    // Bluetooth records are decoded and checked natively; there is no framing to choose.
    if (isBluetooth()) rows.push(['数据格式', live ? '蓝牙 M2P2（已校验）' : '—']);
    else rows.push(['分帧', live ? (stats.frameMode === 'prefix' ? '帧头在前' : stats.frameMode === 'suffix' ? '帧尾在后' : '识别中…') + (settings.frameMode === 'auto' ? '（自动）' : '') : '—']);
    rows.push(['坏帧 / 丢弃字节', live ? `${stats.rejected} / ${known(stats.droppedBytes) ? stats.droppedBytes : '—'}` : '—']);
    rows.push(['击打', live ? String(stats.hits) : '—']);
    if (audio && audio.running) {
      const handOver = known(audio.handOverMaxMs) ? audio.handOverMaxMs : audio.handOverMs;
      const total = known(handOver) && known(audio.outputLatencyMs) ? `${(handOver + audio.outputLatencyMs).toFixed(1)} 毫秒` : '敲一下后显示';
      rows.push(['识别到出声（估计）', total]);
      rows.push(['其中：交给系统', known(handOver) ? `${handOver.toFixed(1)} 毫秒` : '—']);
      rows.push(['其中：系统输出', known(audio.outputLatencyMs) ? `${audio.outputLatencyMs.toFixed(1)} 毫秒` : '—']);
      rows.push(['低延迟通道', `${audio.lowLatency ? '是' : '否'} · ${audio.sampleRate} Hz · 缓冲 ${audio.bufferFrames} 帧${audio.underruns ? ` · 断流 ${audio.underruns} 次` : ''}`]);
      // How many pads of the studio kit play their recording; the rest fell back to the synthesized voice.
      if (known(audio.samplePads)) rows.push(['原声鼓采样', audio.samplePads >= PADS.length ? `${PADS.length} 个鼓全部就绪` : `${audio.samplePads} / ${PADS.length} 个鼓，其余用合成音`]);
    } else if (host.status !== 'connected') {
      // (While connected the 鼓声 row above already says how the sound is made.)
      rows.push(['原生鼓声', '连接鼓或点“试听鼓声”后启动']);
    }
    $('#dh-stats', dialog).innerHTML = rows.map(([name, value]) => `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd>`).join('');
  }

  // The two big buttons: 连接 / 正在连接… / 已连接 on the side in use, the plain offer on the other.
  function renderChoices() {
    const active = activeTransport();
    const busy = host.status === 'connected' || host.status === 'connecting';
    const usb = usbPossible();
    dialog.querySelectorAll('.dh-choice').forEach((button) => {
      const transport = button.dataset.transport;
      const mine = busy && active === transport;
      const state = mine ? host.status : 'idle';
      button.dataset.state = state;
      button.setAttribute('aria-pressed', String(mine));
      // While the other side is still connecting a tap only explains why it waits.
      if (host.status === 'connecting' && !mine) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
      // A phone without Bluetooth LE: the button stays, greyed, and says so.
      const broken = transport === 'bluetooth' && bluetoothBroken() && !mine;
      $('[data-choice-state]', button).textContent = state === 'connected' ? '已连接' : state === 'connecting' ? '正在连接…' : broken ? '不可用' : '连接';
      $('[data-choice-note]', button).textContent = state === 'connected' ? '再点一下断开' : state === 'connecting' ? '再点一下取消' : broken ? '这台手机用不了蓝牙鼓' : CHOICES[transport].note;
      // Usable with an empty list too: the first press is what asks for the permission and starts
      // the search, and nothing can be listed before that.
      button.disabled = !host.available || broken;
      if (transport === 'usb') button.hidden = !usb;
    });
    dialog.classList.toggle('bluetooth-only', !usb);
  }

  function render() {
    document.documentElement.dataset.drum = host.available ? host.status : 'none';
    if (!dialog) return;
    $('#dh-status', dialog).textContent = statusLine();
    $('#dh-status', dialog).dataset.state = notice ? 'notice' : host.status;
    renderChoices();
    renderAdvanced();
    const devices = $('#dh-device', dialog);
    // The drums on the cable: a Bluetooth drum is picked from the list 蓝牙 opens. The drum picked here stays
    // shown (and is the one 直连 connects) while it is listed; the list is published again on every scan, with
    // the drum connected last still in host.deviceId.
    const cables = host.devices.filter((device) => transportOf(device) === 'usb');
    const picked = listed(chosenDevice) ? chosenDevice : null;
    const current = (host.status === 'connected' && host.deviceId) || picked || host.deviceId || (cables[0] && cables[0].id) || '';
    const bluetooth = isBluetooth();
    devices.innerHTML = cables.length
      ? cables.map((device) => `<option value="${escapeHtml(device.id)}">${escapeHtml(plain(device.name))}${device.hasPermission ? '' : '（未授权）'}</option>`).join('')
      : '<option value="">未发现插着的鼓</option>';
    devices.value = cables.some((device) => device.id === current) ? current : (cables[0] ? cables[0].id : '');
    const busy = host.status === 'connected' || host.status === 'connecting';
    devices.disabled = busy || !cables.length;
    const baud = $('#dh-baud', dialog);
    baud.value = String(settings.baudRate);
    baud.disabled = busy;
    $('#dh-frame', dialog).value = settings.frameMode;
    // The device, baud rate and framing belong to the cable: iOS, which has only Bluetooth, has none of them.
    const usb = usbPossible();
    $('[data-group="connect"]', dialog).hidden = !usb;
    $('#dh-usb-note', dialog).textContent = `插着的鼓在这里选，再点“直连”。蓝牙鼓点“蓝牙”后在列表里选。${OTG_NOTE}`;
    $('#dh-latency-note', dialog).textContent = bluetooth
      ? '延迟只算手机内部：从收到这一帧数据到声音交给扬声器。传感器扫描、蓝牙传输和扬声器本身不在内，整条链路要用外部设备测。'
      : '延迟只算手机内部：从读到这一帧数据到声音交给扬声器。传感器扫描、USB 传输和扬声器本身不在内，整条链路要用外部设备测。';
    $('[data-host="test"]', dialog).disabled = !host.available;
    dialog.querySelectorAll('.dh-zone').forEach((card) => {
      const pad = settings.zonePads[Number(card.dataset.zone)];
      card.dataset.pad = pad;
      card.style.setProperty('--pad-color', padInfo(pad).color);
      card.querySelector('select').value = pad;
    });
    $('[data-host="reset-zones"]', dialog).disabled = settings.zonePads.every((pad, zone) => pad === ZONE_PADS[zone]);
    $('#dh-auto', dialog).checked = settings.autoConnect;
    renderSliders();
    renderPeak();
    renderStats();
    renderLevels();
    drawMap();
    renderPicker();
  }

  // ---- 蓝牙: the drums heard nearby, one row each, for the player to pick from ----
  const nearbyDrums = () => host.devices.filter((device) => transportOf(device) === 'bluetooth' && device.hasPermission);
  // Bars from the smoothed signal (dBm). iOS lists no signal before the first reading.
  const signalOf = (rssi) => (!Number.isFinite(rssi) ? 0 : rssi >= -62 ? 3 : rssi >= -76 ? 2 : 1);
  const SIGNAL_WORDS = ['', '信号弱', '信号中等', '信号强'];

  function buildPicker() {
    picker = document.createElement('dialog');
    picker.id = 'dh-picker';
    picker.setAttribute('aria-labelledby', 'dh-picker-title');
    picker.innerHTML = `<div class="dp-top"><h2 id="dh-picker-title">选择蓝牙鼓</h2><button type="button" class="dp-close" data-pick="close" aria-label="关闭">${ICON_CLOSE}</button></div>
      <p class="dp-status" id="dp-status" role="status"></p>
      <ul class="dp-list" id="dp-list" aria-labelledby="dh-picker-title"></ul>
      <div class="dp-foot"><p class="dp-hint">鼓开机后几秒内会出现在这里，不需要在系统设置里配对。</p><button type="button" class="dp-allow" data-pick="search" hidden>允许并搜索</button></div>`;
    document.body.appendChild(picker);
    picker.addEventListener('click', (event) => {
      if (event.target === picker) { closePicker(); return; }
      const button = event.target.closest('[data-pick]');
      if (!button) return;
      if (button.dataset.pick === 'close') closePicker();
      else if (button.dataset.pick === 'search') send('search');
      else if (button.dataset.pick === 'drum') pick(button.dataset.id);
    });
    picker.addEventListener('cancel', (event) => { event.preventDefault(); closePicker(); });
  }

  function openPicker() {
    if (!picker) buildPicker();
    picking = true;
    // Nothing connects by itself while the player is choosing.
    if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    pickerHtml = '';
    renderPicker();
    if (!picker.open) picker.showModal();
    // The first time, this is what asks for Bluetooth; the list then fills as drums are heard.
    send('search');
    clearInterval(pickTimer);
    pickTimer = setInterval(() => send('refresh'), PICK_REFRESH_MS);
  }

  function closePicker() {
    picking = false;
    clearInterval(pickTimer);
    pickTimer = null;
    if (picker && picker.open) picker.close();
  }

  function pick(id) {
    const device = nearbyDrums().find((item) => item.id === id);
    if (!device) return;
    closePicker();
    connect('bluetooth', device);
  }

  // What the list says above the drums: why it cannot search, that it is searching, or how many it found.
  function pickerLine(count) {
    if (host.adapter === 'unsupported') return [usbPossible() ? '这台手机不支持蓝牙低功耗，请用“直连”。' : '这台设备不支持蓝牙低功耗，只能用触控演奏。', 'error'];
    if (host.adapter === 'poweredOff') return ['手机蓝牙已关闭。打开蓝牙后，这里会自动开始搜索。', 'error'];
    if (host.adapter === 'location') return ['这台手机搜索蓝牙需要打开“定位服务”。打开后，这里会自动开始搜索。', 'error'];
    if (host.adapter === 'unauthorized') {
      return [usbPossible() ? '还没有允许使用“附近的设备”。点“允许并搜索”；没有弹窗时，请到 设置 → 应用 → BEATLAB → 权限 里打开。' : '没有蓝牙权限。请到 设置 → BEATLAB 打开“蓝牙”。', 'error'];
    }
    if (!count) return ['正在搜索附近的鼓…请打开鼓的电源并靠近手机。', 'searching'];
    return [`找到 ${count} 个鼓，点要连的那一个。`, 'found'];
  }

  function renderPicker() {
    if (!picker || !picking) return;
    const drums = nearbyDrums();
    const [line, state] = pickerLine(drums.length);
    const status = $('#dp-status', picker);
    status.textContent = line;
    status.dataset.state = state;
    $('[data-pick="search"]', picker).hidden = !(usbPossible() && host.adapter === 'unauthorized');
    // Drawn again only when something shown changed, so a row is not replaced under a finger.
    const html = drums.map((device) => {
      const bars = signalOf(Number(device.rssi));
      const last = !!settings.lastBluetooth && device.id === settings.lastBluetooth;
      const words = [last ? '上次用的鼓' : '', SIGNAL_WORDS[bars]].filter(Boolean).join(' · ') || '附近的鼓';
      return `<li><button type="button" class="dp-drum${last ? ' last' : ''}" data-pick="drum" data-id="${escapeHtml(device.id)}">`
        + `<span class="dp-icon">${ICON_BLUETOOTH}</span>`
        + `<span class="dp-name"><strong>${escapeHtml(device.name || '蓝牙鼓')}</strong><small>${words}</small></span>`
        + `<span class="dp-signal" data-level="${bars}" aria-hidden="true"><i></i><i></i><i></i></span>`
        + '<span class="dp-go">连接</span></button></li>';
    }).join('');
    if (html !== pickerHtml) { pickerHtml = html; $('#dp-list', picker).innerHTML = html; }
  }

  function renderLevels() {
    if (!dialog || !lastLevels) return;
    const { levels, threshold, fullScale } = lastLevels;
    const scale = Math.max(1, fullScale);
    dialog.querySelectorAll('.dh-zone').forEach((card) => {
      const level = Array.isArray(levels) ? levels[Number(card.dataset.zone)] : 0;
      card.querySelector('.dh-meter i').style.width = `${clamp((level || 0) / scale, 0, 1) * 100}%`;
      // The drums have no line to cross (HITLAB looks for a fast rise, not a level): the module sends threshold 0.
      const mark = card.querySelector('.dh-meter b');
      mark.hidden = !(threshold > 0);
      mark.style.left = `${clamp(threshold / scale, 0, 1) * 100}%`;
    });
  }

  function acceptSurface(message) {
    const { rows, cols, zoneOfCell, rawIndex } = message;
    const count = rows * cols;
    const whole = (list, low, high) => Array.isArray(list) && list.length === count && list.every((value) => Number.isInteger(value) && value >= low && value <= high);
    if (rows !== 22 || cols !== 32 || !whole(zoneOfCell, -1, PADS.length - 1) || !whole(rawIndex, 0, 1023)) return;
    surface = { rows, cols, zoneOfCell, rawIndex };
    drawMap();
  }

  // The drum side of the mat, as the player sees it: the sensor's own picture mirrored left to right.
  function drawMap() {
    const canvas = dialog && $('#dh-map', dialog);
    if (!canvas) return;
    // Drawn at the screen's density (up to 2x) so the zone names stay sharp; coordinates stay in CELL units.
    const density = (window.devicePixelRatio || 1) >= 1.5 ? 2 : 1;
    if (canvas.width !== 32 * CELL * density) { canvas.width = 32 * CELL * density; canvas.height = 22 * CELL * density; }
    const context = canvas.getContext('2d');
    context.setTransform(density, 0, 0, density, 0, 0);
    context.fillStyle = '#15181c';
    context.fillRect(0, 0, 32 * CELL, 22 * CELL);
    if (!surface) return;
    const { rows, cols, zoneOfCell, rawIndex } = surface;
    const now = performance.now();
    const cellAt = (row, shown) => row * cols + (cols - 1 - shown);
    const zoneAt = (row, shown) => (row < 0 || row >= rows || shown < 0 || shown >= cols ? -1 : zoneOfCell[cellAt(row, shown)]);
    const colorOf = (zone) => padInfo(settings.zonePads[zone]).color;
    const sums = PADS.map(() => [0, 0, 0]);
    for (let row = 0; row < rows; row += 1) {
      for (let shown = 0; shown < cols; shown += 1) {
        const cell = cellAt(row, shown);
        const zone = zoneOfCell[cell];
        const x = shown * CELL;
        const y = row * CELL;
        if (zone >= 0) {
          const off = settings.zonePads[zone] === 'off';
          context.globalAlpha = off ? 0.06 : now - zoneHitAt[zone] < 160 ? 0.5 : 0.17;
          context.fillStyle = off ? '#ffffff' : colorOf(zone);
          context.fillRect(x, y, CELL, CELL);
          context.globalAlpha = 1;
          sums[zone][0] += x + CELL / 2; sums[zone][1] += y + CELL / 2; sums[zone][2] += 1;
        }
        // what is left of the reading once the noise has been taken off, as the hit detection sees it
        const level = lastFrame ? Math.max(0, lastFrame.charCodeAt(rawIndex[cell]) - settings.noiseFloor) / 255 : 0;
        if (level > 0) {
          // from the accent colour towards white for the hardest pressure
          const hot = Math.max(0, level * 2 - 1);
          context.globalAlpha = Math.min(1, 0.3 + level * 1.4);
          context.fillStyle = `rgb(255,${Math.round(137 + 118 * hot)},${Math.round(104 + 151 * hot)})`;
          context.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
          context.globalAlpha = 1;
        }
      }
    }
    // Outline of every zone: an edge wherever the neighbouring point belongs to something else.
    context.lineWidth = 2;
    for (let row = 0; row < rows; row += 1) {
      for (let shown = 0; shown < cols; shown += 1) {
        const zone = zoneAt(row, shown);
        if (zone < 0) continue;
        const x = shown * CELL;
        const y = row * CELL;
        context.strokeStyle = settings.zonePads[zone] === 'off' ? '#4a505a' : colorOf(zone);
        context.beginPath();
        if (zoneAt(row - 1, shown) !== zone) { context.moveTo(x, y + 1); context.lineTo(x + CELL, y + 1); }
        if (zoneAt(row + 1, shown) !== zone) { context.moveTo(x, y + CELL - 1); context.lineTo(x + CELL, y + CELL - 1); }
        if (zoneAt(row, shown - 1) !== zone) { context.moveTo(x + 1, y); context.lineTo(x + 1, y + CELL); }
        if (zoneAt(row, shown + 1) !== zone) { context.moveTo(x + CELL - 1, y); context.lineTo(x + CELL - 1, y + CELL); }
        context.stroke();
      }
    }
    // Each zone's name in its middle, with a dark edge so a press lit under it does not wash it out.
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = '600 12px "Segoe UI","Microsoft YaHei",sans-serif';
    context.lineJoin = 'round';
    context.lineWidth = 3.5;
    context.strokeStyle = 'rgba(13,15,19,0.92)';
    sums.forEach(([x, y, count], zone) => {
      if (!count) return;
      const text = `${zoneLabel(zone)} ${padInfo(settings.zonePads[zone]).short}`;
      context.strokeText(text, x / count, y / count);
      context.fillStyle = '#f4f4ee';
      context.fillText(text, x / count, y / count);
    });
  }

  function onMonitor(message) {
    lastLevels = message;
    if (typeof message.frame === 'string') {
      let bytes = null;
      try { bytes = atob(message.frame); } catch (_) { bytes = null; }
      lastFrame = bytes && bytes.length === 1024 ? bytes : null;
      lastPeak = -1;
      if (lastFrame && surface) for (const index of surface.rawIndex) lastPeak = Math.max(lastPeak, lastFrame.charCodeAt(index));
    }
    if (dialog && dialog.open) { renderLevels(); renderPeak(); drawMap(); }
  }

  function flashZone(zone) {
    if (!(zone >= 0 && zone < zoneHitAt.length)) return;
    zoneHitAt[zone] = performance.now();
    const element = dialog && dialog.querySelector(`.dh-zone[data-zone="${zone}"]`);
    if (!element) return;
    element.classList.add('hit');
    clearTimeout(element._flash);
    element._flash = setTimeout(() => { element.classList.remove('hit'); if (dialog.open) drawMap(); }, 170);
    if (dialog.open) drawMap();
  }

  function onState(next) {
    const before = host;
    host = Object.assign({}, host, next);
    if (!Array.isArray(host.devices)) host.devices = [];
    // A refusal shown in the status line is about the state it was made in.
    if (notice && host.status !== before.status) { notice = ''; clearTimeout(noticeTimer); }
    if (before.status === 'connected' && host.status !== 'connected') {
      stats = null;
      lastLevels = null;
      lastFrame = null;
      lastPeak = -1;
      if (window.BeatLab && window.BeatLab.pause) window.BeatLab.pause();
      toast(host.message ? messageLine(host.message) : '鼓已断开，演奏已暂停');
    } else if (before.status !== 'connected' && host.status === 'connected') {
      toast('鼓已连接，敲一下试试');
      pushSettings();
      // The Bluetooth drum in use is the one connected again by itself next time; no other is.
      if (host.deviceId && activeTransport() === 'bluetooth' && settings.lastBluetooth !== host.deviceId) {
        settings.lastBluetooth = host.deviceId;
        saveSettings();
      }
    } else if (host.status === 'error' && host.message && host.message !== before.message) {
      toast(messageLine(host.message));
    }
    if (picking && host.status === 'connected') closePicker();
    render();
    // A drum that is plugged in and allowed is connected without being asked, and again every time
    // it comes back: one that dropped off the bus returns under a new id. The id that was connected
    // or tried last is left alone until it has gone, so a drum that fails is not tried in a loop.
    // Over Bluetooth only the drum the player picked last is: any other is picked from the list.
    const best = autoBest();
    if (host.status === 'connected' && host.deviceId) autoTried = host.deviceId;
    else if (!best) autoTried = '';
    else if (autoWanted(best)) scheduleAuto();
  }

  const autoBest = () => host.devices.find((device) => device.hasPermission
    && (transportOf(device) === 'usb' || (!!settings.lastBluetooth && device.id === settings.lastBluetooth))) || null;
  const autoWanted = (best) => !!best && settings.autoConnect && !manualOff && !picking && (host.status === 'idle' || host.status === 'error') && autoTried !== best.id;

  // A short wait before connecting by itself: a better drum that advertises a moment later (the one
  // used last) can still take the first place on the list.
  function scheduleAuto() {
    if (autoTimer) return;
    autoTimer = setTimeout(() => {
      autoTimer = null;
      const best = autoBest();
      if (!autoWanted(best)) return;
      autoTried = best.id;
      connect(transportOf(best), best);
    }, AUTO_SETTLE_MS);
  }

  function onStats(message) {
    noteTrip(message.nativeNow);
    stats = message;
    if (dialog && dialog.open) { $('#dh-status', dialog).textContent = statusLine(); renderStats(); }
  }

  function onHit(message) {
    // On the piano side the native module reports keys; it has not played them.
    const key = PIANO_KEYS.includes(message.pad);
    if (!key && !PADS.includes(message.pad)) return;
    // A drum strike's `time` is when it began (about 30 ms before the module reported it, see reportedAt): its clock
    // is read from when the report arrived.
    noteTrip(Number.isFinite(message.reportedAt) ? message.reportedAt : message.time);
    // The zone cards of the panel are drum zones, not keys.
    if (!key && message.zone >= 0) flashZone(message.zone);
    if (!window.BeatLab) return;
    // The app has already played a drum hit through the native output unless that could not be opened.
    const silent = message.source === 'test' || (!key && host.nativeSound);
    window.BeatLab.receiveHit({ pad: message.pad, velocity: clamp(Number(message.velocity) || 0.7, 0.05, 1), at: pageTime(message.time), silent });
  }

  function onBack() {
    if (picker && picker.open) { closePicker(); return; }
    if (dialog && dialog.open) { closePanel(); return; }
    // The tour over a song's panel (panel-tour.js) goes first; the panel stays.
    if (window.BeatPanelTour && window.BeatPanelTour.isOpen) { window.BeatPanelTour.close('skip'); return; }
    const pageDialog = $('#dialog');
    if (pageDialog && pageDialog.open) {
      // Back means "stay" for the page's own questions, e.g. "leave this song?".
      const close = pageDialog.querySelector('[data-action="close-dialog"],[data-action="keep-playing"]');
      if (close) close.click(); else pageDialog.close();
      return;
    }
    // The phone's own secondary pages (a chapter of 闯关练习, a list of 我的, a ⓘ): back goes to their parent first.
    if (window.BeatPhoneUI && window.BeatPhoneUI.back && window.BeatPhoneUI.back()) return;
    const state = window.BeatLab && window.BeatLab.getState ? window.BeatLab.getState() : null;
    if (state && state.page === 'game') {
      if (state.session && !state.session.paused && window.BeatLab.pause) { window.BeatLab.pause(); return; }
      const exit = $('[data-action="exit-game"]');
      if (exit) { exit.click(); return; }
    }
    // Free play (phone UI off: a tablet, or the phone held upright): what lies over it closes first, as its ✕ does
    // (鼓位引导, 琴键引导, 演奏设置); then its ← in the corner, which goes to 曲库. After a switch to the piano that ← reads
    // 返回钢琴 and leads to page 'piano', which has no page of its own any more, so it is pointed at 曲库 first.
    if (state && state.page === 'free') {
      if (window.BeatGuide && window.BeatGuide.isOpen) { window.BeatGuide.close('close'); return; }
      if (window.BeatPianoGuide && window.BeatPianoGuide.isOpen) { window.BeatPianoGuide.close('close'); return; }
      const shut = $('#free-stage-panel:not([hidden]) [data-action="close-free-controls"]');
      if (shut) { shut.click(); return; }
      const leave = $('.free-stage-bar .free-back');
      if (leave) { leave.dataset.nav = 'library'; leave.click(); return; }
    }
    if (state && state.page !== 'library') {
      const library = $('[data-nav="library"]');
      if (library) { library.click(); return; }
    }
    send('exit');
  }

  window.BeatLabHost = {
    receive(message) {
      if (!message || message.version !== 1) return;
      if (message.type === 'host.state') onState(message);
      else if (message.type === 'host.surface') acceptSurface(message);
      else if (message.type === 'drum.hit') onHit(message);
      else if (message.type === 'host.stats') onStats(message);
      else if (message.type === 'drum.monitor') onMonitor(message);
      else if (message.type === 'host.back') onBack();
    },
    open: openPanel,
    getState: () => ({ host, settings, sound, instrument, stats, surface: !!surface, open: !!(dialog && dialog.open), clockSamples: trips.length }),
  };

  // The pages' own "input and sound" pill becomes the way into the drum panel.
  document.addEventListener('click', (event) => {
    if (bypassPill || !host.available) return;
    const pill = event.target.closest && event.target.closest('[data-action="device"]');
    if (!pill) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openPanel();
  }, true);

  document.documentElement.dataset.drum = 'idle';
  const announce = () => {
    announced = true;
    if (window.BeatLab && typeof window.BeatLab.instrument === 'function') instrument = instrumentOf(window.BeatLab.instrument());
    native.postMessage(JSON.stringify({ type: 'web.ready', version: 1 }));
    pushSettings();
  };
  if (document.readyState === 'complete') announce();
  else window.addEventListener('load', announce, { once: true });
})();
