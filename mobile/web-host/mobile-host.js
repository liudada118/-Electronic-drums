/* BEATLAB inside the Android app: joins the pages to the native drum module.
   Loaded after audio.js and before app.js. In a normal browser (no app around) it does nothing. */
(function () {
  'use strict';
  const native = window.ReactNativeWebView;
  if (!native || typeof native.postMessage !== 'function') return;

  // The eight pads in the native module's order, with the names and colours used until the pages'
  // own list (BeatLab.pads) is there.
  const PADS = ['crash', 'tomHi', 'ride', 'snare', 'tomMid', 'hat', 'kick', 'tomLo'];
  // Pad of each zone (01 … 08), as ZONE_PADS in the pages' drum-sensor.js. The zones run left to right
  // on the sensor face and each row is mirrored on the playing side: top hat, crash, ride (A S D),
  // middle tomHi, tomMid (F H), bottom snare, kick, tomLo (J K L).
  const ZONE_PADS = ['ride', 'crash', 'hat', 'tomMid', 'tomHi', 'tomLo', 'kick', 'snare'];
  // The default before the mirroring: a saved copy of it is the old default, not a choice.
  const OLD_ZONE_PADS = PADS;
  // The eight keys on the piano side of the mat, as the pages name them (piano.js KEYS), key 0 … 7.
  const PIANO_KEYS = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si', 'doHi'];
  const PAD_INFO = {
    crash: ['碎音镲', '碎镲', '#e8ebf0'], tomHi: ['高音通鼓', '高通', '#f0a8cf'], ride: ['叮叮镲', '叮镲', '#86cdea'], snare: ['军鼓', '军鼓', '#a5dbca'],
    tomMid: ['中音通鼓', '中通', '#bdacf0'], hat: ['踩镲', '踩镲', '#e7cf90'], kick: ['底鼓', '底鼓', '#ff8968'], tomLo: ['低音通鼓', '低通', '#8fa4ee'],
  };
  // Zones as the player sees them on the drum side of the mat: three on top, two large ones, three below.
  const ZONE_ROWS = [[2, 1, 0], [4, 3], [7, 6, 5]];
  const FRAME_MODES = [['auto', '自动识别'], ['prefix', '帧头在前'], ['suffix', '帧尾在后']];
  const BAUD_RATES = [1000000, 921600, 460800, 230400, 115200];
  const STORE = 'beatlab-host';
  const STATUS_TEXT = { idle: '未连接', connecting: '正在连接…', connected: '已连接', error: '已断开' };
  const CELL = 10;             // canvas pixels per sensing point
  const NOISE_MAX = 100;       // top of the noise slider; a reading is 0-255
  const defaults = {
    zonePads: ZONE_PADS.slice(),
    sensitivity: 0.6,
    retriggerMs: 55,
    noiseFloor: 8,
    frameMode: 'auto',
    baudRate: 1000000,
    autoConnect: true,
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
    if (Array.isArray(saved.zonePads) && saved.zonePads.length === PADS.length && saved.zonePads.every((pad) => pad === 'off' || PADS.includes(pad))) {
      const old = saved.zonePads.every((pad, zone) => pad === OLD_ZONE_PADS[zone]);
      if (!old) settings.zonePads = saved.zonePads.slice();
    }
    if (Number.isFinite(saved.sensitivity)) settings.sensitivity = clamp(saved.sensitivity, 0, 1);
    if (Number.isFinite(saved.retriggerMs)) settings.retriggerMs = clamp(saved.retriggerMs, 30, 150);
    if (Number.isFinite(saved.noiseFloor)) settings.noiseFloor = clamp(Math.round(saved.noiseFloor), 0, NOISE_MAX);
    if (FRAME_MODES.some(([id]) => id === saved.frameMode)) settings.frameMode = saved.frameMode;
    if (BAUD_RATES.includes(saved.baudRate)) settings.baudRate = saved.baudRate;
    if (typeof saved.autoConnect === 'boolean') settings.autoConnect = saved.autoConnect;
    return settings;
  }

  const settings = loadSettings();
  const saveSettings = () => { try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch (_) { /* storage full or blocked */ } };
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
  let autoTried = '';          // the drum the last automatic connection was for: one that fails is not tried in a loop
  let autoTimer = null;
  const AUTO_SETTLE_MS = 800;
  let chosenDevice = null;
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

  // iOS reaches the drum over Bluetooth; Android can do either, so the chosen device decides.
  const selected = () => host.devices.find((item) => item.id === (chosenDevice || host.deviceId)) || host.devices[0];
  const isBluetooth = () => host.transport === 'bluetooth' || (selected() && selected().transport === 'bluetooth');

  function statusLine() {
    if (!host.available) return '这个安装包没有鼓模块，只能用触控演奏。';
    if (host.status === 'connected') {
      if (!stats || !(stats.framesPerSecond > 0)) return '已连接，正在等鼓的数据…';
      return `已连接 · 每秒 ${Math.round(stats.framesPerSecond)} 帧${host.nativeSound ? '' : ' · 原生鼓声不可用，改由页面发声'}`;
    }
    if (isBluetooth()) return bluetoothLine();
    // The Android app reaches the drum either way: Bluetooth, or a cable through an OTG adapter.
    if (host.status === 'connecting') return '正在连接…如果弹出蓝牙（附近的设备）或 USB 授权，请选“允许”。';
    if (host.message) return host.message;
    if (!host.devices.length) return androidEmptyLine();
    if (!host.devices.some((device) => device.hasPermission)) return '已发现鼓，还没有授权。点“连接鼓”，在弹窗里选“确定”。';
    return '已发现鼓，点“连接鼓”开始。';
  }

  function androidEmptyLine() {
    const cable = '也可以用 OTG 转接头把鼓插到手机上（OPPO、一加、vivo 等要先在系统设置里打开“OTG 连接”）。';
    if (host.adapter === 'unauthorized') return `点“连接鼓”搜索蓝牙鼓，第一次会请你允许“附近的设备”。${cable}`;
    if (host.adapter === 'poweredOff') return `手机蓝牙已关闭。打开蓝牙后点“连接鼓”。${cable}`;
    if (host.adapter === 'location') return `这台手机搜索蓝牙需要打开“定位服务”。打开后点“连接鼓”。${cable}`;
    if (host.adapter === 'unsupported') return '这台设备不支持蓝牙低功耗。请用 OTG 转接头把鼓插到手机上，再点“刷新”。';
    return `正在搜索蓝牙鼓…请打开鼓的电源并靠近手机，不需要在系统设置里配对。${cable}`;
  }

  function bluetoothLine() {
    if (host.status === 'connecting') return '正在连接蓝牙鼓…第一次使用时，请在弹窗里允许使用蓝牙。';
    if (host.message) return host.message;
    if (host.adapter === 'unauthorized') return '没有蓝牙权限。请到 设置 → BEATLAB 打开“蓝牙”。';
    if (host.adapter === 'poweredOff') return '手机蓝牙已关闭。请在控制中心打开蓝牙。';
    if (host.adapter === 'unsupported') return '这台设备不支持蓝牙低功耗，只能用触控演奏。';
    if (!host.devices.length) return '正在搜索蓝牙鼓…请打开鼓的电源并靠近手机。不需要在系统设置里配对。';
    if (!host.devices.some((device) => device.hasPermission)) return '点“连接鼓”开始搜索。第一次会请你允许使用蓝牙。';
    return '已发现鼓，点“连接鼓”开始。';
  }

  function build() {
    dialog = document.createElement('dialog');
    dialog.id = 'drum-host';
    dialog.setAttribute('aria-labelledby', 'drum-host-title');
    const padOptions = PADS.map((pad) => `<option value="${pad}">${padInfo(pad).name}</option>`).join('') + '<option value="off">关闭</option>';
    const zoneCard = (zone, wide) => `<div class="dh-zone${wide ? ' wide' : ''}" data-zone="${zone}"><span class="dh-zone-number">${zoneLabel(zone)} 区</span><select aria-label="${zoneLabel(zone)} 区对应的鼓" data-zone-pad="${zone}">${padOptions}</select><div class="dh-meter"><i></i><b></b></div></div>`;
    dialog.innerHTML = `<div class="dh-body">
      <div class="dh-top"><h2 id="drum-host-title">鼓设备</h2><button type="button" class="dh-close" data-host="close" aria-label="关闭">×</button></div>
      <p class="dh-status" id="dh-status" role="status"></p>
      <div class="dh-row"><label for="dh-device">设备</label><select id="dh-device"></select><button type="button" class="btn secondary" data-host="refresh">刷新</button></div>
      <div class="dh-row"><label for="dh-baud">波特率</label><select id="dh-baud">${BAUD_RATES.map((rate) => `<option value="${rate}">${rate}</option>`).join('')}</select></div>
      <div class="dh-row"><label for="dh-frame">分帧</label><select id="dh-frame">${FRAME_MODES.map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></div>
      <div class="dh-actions"><button type="button" class="btn" data-host="connect" id="dh-connect">连接鼓</button><button type="button" class="btn secondary" data-host="test">试听鼓声</button></div>
      <h3>鼓面</h3>
      <div class="dh-mat"><span class="dh-band" aria-hidden="true">走线带</span><canvas id="dh-map" width="${32 * CELL}" height="${22 * CELL}" role="img" aria-label="鼓面的八个鼓区和实时压力，走线带在左"></canvas></div>
      <p class="hint">图和你看到的鼓面方向一致：鼓面朝上，蓝色走线带在左手边。敲到哪里，哪里就亮。</p>
      <div class="dh-field"><div class="dh-label"><label for="dh-noise">底噪扣除</label><output id="dh-noise-label"></output></div><input type="range" id="dh-noise" min="0" max="${NOISE_MAX}" step="1"></div>
      <p class="hint">鼓面每个点的读数（0–255）都先减去这个数，再用来显示和识别击打。不敲鼓时，调到上面的图里没有亮点为止。现在鼓面最大读数（未扣除）：<span id="dh-noise-peak">—</span></p>
      <h3>每个鼓区敲出哪个鼓</h3>
      <div class="dh-zones" id="dh-zones">${ZONE_ROWS.map((row) => row.map((zone) => zoneCard(zone, row.length === 2)).join('')).join('')}</div>
      <p class="hint">八个格子的位置和鼓面一一对应，默认已经配好。横条是这个区的压力，竖线是触发门槛。不想用的区可以选“关闭”。</p>
      <div class="dh-reset"><button type="button" class="btn ghost" data-host="reset-zones">恢复默认对应</button></div>
      <div class="dh-field"><div class="dh-label"><label for="dh-sensitivity">灵敏度</label><output id="dh-sensitivity-label"></output></div><input type="range" id="dh-sensitivity" min="0" max="100" step="1"></div>
      <div class="dh-field"><div class="dh-label"><label for="dh-retrigger">连击间隔</label><output id="dh-retrigger-label"></output></div><input type="range" id="dh-retrigger" min="30" max="150" step="5"></div>
      <label class="dh-check"><input type="checkbox" id="dh-auto"> <span id="dh-auto-label">插上鼓后自动连接</span></label>
      <h3>实测数据</h3>
      <dl class="dh-stats" id="dh-stats"></dl>
      <p class="hint" id="dh-latency-note">延迟只算手机内部：从读到这一帧数据到声音交给扬声器。传感器扫描、USB 传输和扬声器本身不在内，整条链路要用外部设备测。</p>
      <p class="hint">原声鼓组采样：Pearl Master Studio Pack 1，作者 enoe，CC BY 3.0（creativecommons.org/licenses/by/3.0），文件未作修改；来源 oramics.github.io/sampled。电子鼓组为合成音色。</p>
      <div class="dh-footer"><button type="button" class="btn ghost" data-host="keyboard">键盘 / 触控设置</button></div>
    </div>`;
    document.body.appendChild(dialog);

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) { closePanel(); return; }
      const button = event.target.closest('[data-host]');
      if (!button) return;
      const action = button.dataset.host;
      if (action === 'close') closePanel();
      else if (action === 'refresh') send('refresh');
      else if (action === 'test') send('test');
      else if (action === 'connect') {
        if (host.status === 'connected' || host.status === 'connecting') { manualOff = true; send('disconnect'); }
        else connect();
      } else if (action === 'reset-zones') {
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
  }

  function connect() {
    manualOff = false;
    const device = host.devices.find((item) => item.id === chosenDevice) || host.devices[0];
    send('connect', device ? { deviceId: device.id, baudRate: settings.baudRate, ...(device.transport ? { transport: device.transport } : {}) } : { baudRate: settings.baudRate });
  }

  function openPanel() {
    if (!dialog) build();
    if (window.BeatLab && window.BeatLab.pause) window.BeatLab.pause();
    render();
    if (!dialog.open) dialog.showModal();
    configure({ monitor: true });
    send('refresh');
  }

  function closePanel() {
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
    } else {
      rows.push(['原生鼓声', '连接鼓或点“试听鼓声”后启动']);
    }
    $('#dh-stats', dialog).innerHTML = rows.map(([name, value]) => `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd>`).join('');
  }

  function render() {
    document.documentElement.dataset.drum = host.available ? host.status : 'none';
    if (!dialog) return;
    $('#dh-status', dialog).textContent = statusLine();
    $('#dh-status', dialog).dataset.state = host.status;
    const devices = $('#dh-device', dialog);
    const current = host.deviceId || chosenDevice || (host.devices[0] && host.devices[0].id) || '';
    const bluetooth = isBluetooth();
    devices.innerHTML = host.devices.length
      // Over Bluetooth the entry without permission is the "search" entry, which names itself.
      ? host.devices.map((device) => `<option value="${escapeHtml(device.id)}">${escapeHtml(device.name)}${device.transport === 'bluetooth' ? '（蓝牙）' : ''}${device.hasPermission || bluetooth || device.transport === 'bluetooth' ? '' : '（未授权）'}</option>`).join('')
      : `<option value="">${bluetooth ? '正在搜索…' : '未发现'}</option>`;
    devices.value = host.devices.some((device) => device.id === current) ? current : (host.devices[0] ? host.devices[0].id : '');
    const busy = host.status === 'connected' || host.status === 'connecting';
    devices.disabled = busy || !host.devices.length;
    const baud = $('#dh-baud', dialog);
    baud.value = String(settings.baudRate);
    baud.disabled = busy;
    $('#dh-frame', dialog).value = settings.frameMode;
    // Baud rate and framing are USB settings: Bluetooth has neither.
    baud.closest('.dh-row').hidden = bluetooth;
    $('#dh-frame', dialog).closest('.dh-row').hidden = bluetooth;
    $('#dh-auto-label', dialog).textContent = bluetooth ? '发现鼓后自动连接' : '插上鼓后自动连接';
    $('#dh-latency-note', dialog).textContent = bluetooth
      ? '延迟只算手机内部：从收到这一帧数据到声音交给扬声器。传感器扫描、蓝牙传输和扬声器本身不在内，整条链路要用外部设备测。'
      : '延迟只算手机内部：从读到这一帧数据到声音交给扬声器。传感器扫描、USB 传输和扬声器本身不在内，整条链路要用外部设备测。';
    const button = $('#dh-connect', dialog);
    button.textContent = host.status === 'connected' ? '断开' : host.status === 'connecting' ? '取消' : '连接鼓';
    // Usable with an empty list too: on Android the first press is what asks for the Bluetooth
    // permission and starts the search, and nothing can be listed before that.
    button.disabled = !host.available;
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
  }

  function renderLevels() {
    if (!dialog || !lastLevels) return;
    const { levels, threshold, fullScale } = lastLevels;
    const scale = Math.max(1, fullScale);
    dialog.querySelectorAll('.dh-zone').forEach((card) => {
      const level = Array.isArray(levels) ? levels[Number(card.dataset.zone)] : 0;
      card.querySelector('.dh-meter i').style.width = `${clamp((level || 0) / scale, 0, 1) * 100}%`;
      card.querySelector('.dh-meter b').style.left = `${clamp(threshold / scale, 0, 1) * 100}%`;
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
    const context = canvas.getContext('2d');
    context.fillStyle = '#15181c';
    context.fillRect(0, 0, canvas.width, canvas.height);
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
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    sums.forEach(([x, y, count], zone) => {
      if (!count) return;
      const info = padInfo(settings.zonePads[zone]);
      context.fillStyle = '#f4f4ee';
      context.font = '600 12px "Segoe UI","Microsoft YaHei",sans-serif';
      context.fillText(`${zoneLabel(zone)} ${info.short}`, x / count, y / count);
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
    if (before.status === 'connected' && host.status !== 'connected') {
      stats = null;
      lastLevels = null;
      lastFrame = null;
      lastPeak = -1;
      if (window.BeatLab && window.BeatLab.pause) window.BeatLab.pause();
      toast(host.message || '鼓已断开，演奏已暂停');
    } else if (before.status !== 'connected' && host.status === 'connected') {
      toast('鼓已连接，敲一下试试');
      pushSettings();
    } else if (host.status === 'error' && host.message && host.message !== before.message) {
      toast(host.message);
    }
    render();
    // A drum that is plugged in and allowed is connected without being asked, and again every time
    // it comes back: one that dropped off the bus returns under a new id. The id that was connected
    // or tried last is left alone until it has gone, so a drum that fails is not tried in a loop.
    // Several drums may be listed; the native side puts the best first (the one used last, then
    // drums used before, then the nearest) and skips sensors that turn out not to be drums.
    const best = autoBest();
    if (host.status === 'connected' && host.deviceId) autoTried = host.deviceId;
    else if (!best) autoTried = '';
    else if (autoWanted(best)) scheduleAuto();
  }

  const autoBest = () => (host.devices[0] && host.devices[0].hasPermission ? host.devices[0] : null);
  const autoWanted = (best) => !!best && settings.autoConnect && !manualOff && (host.status === 'idle' || host.status === 'error') && autoTried !== best.id;

  // A short wait before connecting by itself: a better drum that advertises a moment later (the one
  // used last) can still take the first place on the list.
  function scheduleAuto() {
    if (autoTimer) return;
    autoTimer = setTimeout(() => {
      autoTimer = null;
      const best = autoBest();
      if (!autoWanted(best)) return;
      autoTried = best.id;
      connect();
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
    noteTrip(message.time);
    // The zone cards of the panel are drum zones, not keys.
    if (!key && message.zone >= 0) flashZone(message.zone);
    if (!window.BeatLab) return;
    // The app has already played a drum hit through the native output unless that could not be opened.
    const silent = message.source === 'test' || (!key && host.nativeSound);
    window.BeatLab.receiveHit({ pad: message.pad, velocity: clamp(Number(message.velocity) || 0.7, 0.05, 1), at: pageTime(message.time), silent });
  }

  function onBack() {
    if (dialog && dialog.open) { closePanel(); return; }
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
