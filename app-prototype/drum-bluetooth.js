/* BeatBluetooth: the sensor drum over Bluetooth, from notification bytes to UART frames.

     notifications -> M2P2Parser -> AA 55 03 99 + 1024 pressure bytes -> drum-input's pipeline

   The device sends M2P2 records on the notify characteristic; a record carries one UART frame,
   PackBits-coded and CRC-checked (see the workbench's docs/bluetooth-m2p2.md). This file only
   decodes; the hit detection stays in drum-sensor.js. Loaded before drum-input.js.

   Defaults: service FFF0, notify FFF1. No start command is sent: the drum streams on its own.

   No DOM beyond the Web Bluetooth API, so the parser and the client can be tested in Node. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatBluetooth = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var MAGIC = [0x4d, 0x32, 0x50, 0x32];          // "M2P2"
  var UART_HEADER = [0xaa, 0x55, 0x03, 0x99];
  var HEADER_SIZE = 16, POINTS = 1024, WIRE = UART_HEADER.length + POINTS;
  var MAX_UART = 2104;                            // 8 or 16 bit pressure plus the longest posture tail
  var MAX_PAYLOAD = 2 * MAX_UART;                 // one command produces at least one byte
  var MIN_PAYLOAD = 2 * Math.ceil(WIRE / 128);    // the shortest run of repeat commands
  var MAX_RECORD = HEADER_SIZE + MAX_PAYLOAD;
  var ATTITUDE_LENGTHS = [0, 16, 36, 52];
  // Full 128-bit form throughout: requestDevice rejects the bare 4-digit alias ("Invalid Service name").
  var SERVICE_UUID = '0000fff0-0000-1000-8000-00805f9b34fb',
    NOTIFY_UUID = '0000fff1-0000-1000-8000-00805f9b34fb';

  var CRC_TABLE = new Uint32Array(256);
  (function () {
    for (var index = 0; index < 256; index += 1) {
      var crc = index;
      for (var bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      CRC_TABLE[index] = crc >>> 0;
    }
  })();

  /** IEEE CRC32: reflected polynomial 0xEDB88320, initial and final XOR 0xFFFFFFFF. */
  function crc32IEEE(bytes) {
    var crc = 0xffffffff;
    for (var index = 0; index < bytes.length; index += 1) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[index]) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  }

  // ---------- M2P2 records ----------

  // onFrame(frame) receives owned snapshots:
  //   { sequence, uartFrame, attitude, bytesPerPoint, pressure }
  // uartFrame includes the 4-byte UART header. For bytesPerPoint 1, the drum-input pipeline takes
  // uartFrame.subarray(0, 1028); a posture tail after the pressure is not a pressure frame.
  function M2P2Parser(onFrame) {
    this.buffer = new Uint8Array(MAX_RECORD);
    this.start = 0;
    this.end = 0;
    this.onFrame = onFrame;
    this.frames = 0;
    this.invalidFrames = 0;
    this.crcErrors = 0;
    this.decodeErrors = 0;
    this.formatErrors = 0;
    this.droppedBytes = 0;
    this.lastSequence = null;
  }

  M2P2Parser.prototype.buffered = function () { return this.end - this.start; };

  M2P2Parser.prototype.reset = function () {
    this.start = this.end = 0;
    this.frames = this.invalidFrames = this.crcErrors = 0;
    this.decodeErrors = this.formatErrors = this.droppedBytes = 0;
    this.lastSequence = null;
  };

  M2P2Parser.prototype.push = function (chunk) {
    var offset = 0;
    while (offset < chunk.length) {
      if (this.end === this.buffer.length) {
        this.buffer.copyWithin(0, this.start, this.end);
        this.end -= this.start;
        this.start = 0;
      }
      var count = Math.min(chunk.length - offset, this.buffer.length - this.end);
      this.buffer.set(chunk.subarray(offset, offset + count), this.end);
      this.end += count;
      offset += count;
      this.parse();
    }
  };

  M2P2Parser.prototype.findMagic = function (from) {
    for (var at = from; at <= this.end - MAGIC.length; at += 1) {
      var found = true;
      for (var index = 0; index < MAGIC.length; index += 1) {
        if (this.buffer[at + index] !== MAGIC[index]) { found = false; break; }
      }
      if (found) return at;
    }
    return -1;
  };

  M2P2Parser.prototype.discardBefore = function (position) {
    this.droppedBytes += position - this.start;
    this.start = position;
  };

  M2P2Parser.prototype.reject = function (kind) {
    this.invalidFrames += 1;
    if (kind === 'decode') this.decodeErrors += 1;
    else if (kind === 'crc') this.crcErrors += 1;
    else this.formatErrors += 1;
    // A real record may start inside this corrupt one: step over the magic only.
    this.discardBefore(this.start + 1);
  };

  /** Fixed unsigned PackBits: 0x80 repeats once, 0xFF repeats 128 times. */
  M2P2Parser.prototype.decode = function (from, to) {
    var output = new Uint8Array(MAX_UART);
    var read = from, written = 0;
    while (read < to) {
      var control = this.buffer[read];
      read += 1;
      var count = (control & 0x7f) + 1;
      if (written + count > MAX_UART) return null;
      if (control < 0x80) {
        if (read + count > to) return null;
        output.set(this.buffer.subarray(read, read + count), written);
        read += count;
      } else {
        if (read >= to) return null;
        output.fill(this.buffer[read], written, written + count);
        read += 1;
      }
      written += count;
    }
    return output.slice(0, written);
  };

  M2P2Parser.prototype.toFrame = function (uartFrame, sequence) {
    for (var index = 0; index < UART_HEADER.length; index += 1) {
      if (uartFrame[index] !== UART_HEADER[index]) return null;
    }
    for (var width = 1; width <= 2; width += 1) {
      var pressureEnd = UART_HEADER.length + POINTS * width;
      var length = uartFrame.length - pressureEnd;
      if (ATTITUDE_LENGTHS.indexOf(length) < 0) continue;
      if (width === 1) {
        return {
          sequence: sequence, uartFrame: uartFrame, attitude: uartFrame.slice(pressureEnd),
          bytesPerPoint: 1, pressure: uartFrame.slice(UART_HEADER.length, pressureEnd),
        };
      }
      var pressure = new Uint16Array(POINTS);
      for (var point = 0; point < POINTS; point += 1) {
        var at = UART_HEADER.length + 2 * point;
        pressure[point] = uartFrame[at] | (uartFrame[at + 1] << 8);
      }
      return {
        sequence: sequence, uartFrame: uartFrame, attitude: uartFrame.slice(pressureEnd),
        bytesPerPoint: 2, pressure: pressure,
      };
    }
    return null;
  };

  M2P2Parser.prototype.parse = function () {
    while (this.buffered() > 0) {
      var magic = this.findMagic(this.start);
      if (magic < 0) {
        // Nothing that could be a record: keep only the last three bytes, which may begin a magic.
        this.discardBefore(Math.max(this.start, this.end - (MAGIC.length - 1)));
        return;
      }
      this.discardBefore(magic);
      if (this.buffered() < HEADER_SIZE) return;
      var header = new DataView(this.buffer.buffer, this.start, HEADER_SIZE);
      var size = header.getUint16(6, true);
      if (header.getUint8(4) !== 0x01 || header.getUint8(5) !== 0x00 || size < MIN_PAYLOAD || size > MAX_PAYLOAD) {
        this.reject('format');
        continue;
      }
      var recordEnd = this.start + HEADER_SIZE + size;
      if (recordEnd > this.end) return;
      var uartFrame = this.decode(this.start + HEADER_SIZE, recordEnd);
      if (uartFrame === null) { this.reject('decode'); continue; }
      if (crc32IEEE(uartFrame) !== header.getUint32(12, true)) { this.reject('crc'); continue; }
      var frame = this.toFrame(uartFrame, header.getUint32(8, true));
      if (frame === null) { this.reject('format'); continue; }
      this.start = recordEnd;
      this.frames += 1;
      this.lastSequence = frame.sequence;
      if (this.onFrame) this.onFrame(frame);
    }
  };

  // ---------- Web Bluetooth ----------

  function now() {
    return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  }

  function bluetoothError(code, message) {
    var error = new Error(message || code);
    error.name = 'BluetoothError';
    error.code = code;
    return error;
  }

  function cancelled(error) {
    return /NotFoundError|AbortError|cancelled|canceled|no device selected/i.test(String(error && error.name || error));
  }

  function mapError(error) {
    if (error && error.code) return error;
    if (/SecurityError|NotAllowedError|permission|policy/i.test(String(error))) return bluetoothError('blePermissions', String(error));
    return error;
  }

  function defaultEnvironment() {
    var scope = typeof window !== 'undefined' ? window : globalThis;
    var bluetooth = null;
    try { bluetooth = scope.navigator && scope.navigator.bluetooth && typeof scope.navigator.bluetooth.requestDevice === 'function' ? scope.navigator.bluetooth : null; } catch (_) { bluetooth = null; }
    return { bluetooth: bluetooth, secure: scope.isSecureContext === true || scope.location && /^(127\.0\.0\.1|localhost)$/.test(scope.location.hostname) };
  }

  // One connection at a time, manual only: requestDevice must run inside the click.
  // handlers: onBytes(Uint8Array, at) for every 8-bit UART frame without its posture tail,
  // onSixteenBit(frame) for a 16-bit record (decoded and checked, not played),
  // onDisconnect(error) when the device goes away.
  function createClient(environment, handlers) {
    var revision = 0;
    var attempt = null;
    var stopping = null;
    var parser = null;
    var name = '';
    var bytesPerPoint = 1;

    function env() { return environment || defaultEnvironment(); }

    function detach(current) {
      if (current.notification && current.characteristic) {
        current.characteristic.removeEventListener('characteristicvaluechanged', current.notification);
      }
      if (current.disconnected && current.device) {
        current.device.removeEventListener('gattserverdisconnected', current.disconnected);
      }
      current.notification = current.disconnected = null;
    }

    function clean(current) {
      detach(current);
      if (attempt && attempt !== current && (attempt.gatt === current.gatt || attempt.device === current.device)) return;
      if (current.notificationsStarted && current.characteristic) {
        current.notificationsStarted = false;
        try { Promise.resolve(current.characteristic.stopNotifications()).catch(function () { /* link already gone */ }); } catch (_) { /* already disconnected */ }
      }
      try { if (current.gatt) current.gatt.disconnect(); } catch (_) { /* best effort */ }
    }

    function current(item) { return attempt === item && item.token === revision; }

    function connect(extraHandlers) {
      if (attempt || stopping) return Promise.resolve(null);
      var target = Object.assign({}, handlers || {}, extraHandlers || {});
      var scope = env();
      if (!scope.secure) return Promise.reject(bluetoothError('bleInsecure', '蓝牙只在 https 或本机地址的页面上可用'));
      if (!scope.bluetooth) return Promise.reject(bluetoothError('bleUnsupported', '这个浏览器没有蓝牙接口'));
      var item = { token: ++revision, device: null, gatt: null, characteristic: null, notification: null, disconnected: null, notificationsStarted: false };
      attempt = item;
      var choosing = true;
      return (async function () {
        try {
          // No await before requestDevice: the click itself opens the chooser.
          var device = await scope.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [SERVICE_UUID] });
          if (!current(item)) return null;
          choosing = false;
          item.device = device;
          name = device.name || device.id || 'Bluetooth';
          if (!device.gatt) throw bluetoothError('bleDisconnected', '设备没有 GATT 服务');
          item.disconnected = function () {
            if (!current(item)) return;
            revision += 1;
            var failed = item;
            (async function () { clean(failed); if (attempt === failed) attempt = null; })();
            if (target.onDisconnect) target.onDisconnect(bluetoothError('bleDisconnected', '鼓的连接断了'));
          };
          device.addEventListener('gattserverdisconnected', item.disconnected);
          var gatt = await device.gatt.connect();
          if (!current(item)) { await clean(item); return null; }
          item.gatt = gatt;
          var service = await gatt.getPrimaryService(SERVICE_UUID);
          if (!current(item)) { await clean(item); return null; }
          var notify = await service.getCharacteristic(NOTIFY_UUID);
          if (!current(item)) { await clean(item); return null; }
          if (!(notify.properties && (notify.properties.notify || notify.properties.indicate))) {
            throw bluetoothError('bleNotifyUnsupported', '这个特征不能接收通知');
          }
          item.characteristic = notify;
          parser = new M2P2Parser(function (frame) {
            bytesPerPoint = frame.bytesPerPoint;
            if (frame.bytesPerPoint === 1) {
              if (target.onBytes) target.onBytes(frame.uartFrame.slice(0, WIRE), now());
            } else if (target.onSixteenBit) {
              target.onSixteenBit(frame);
            }
          });
          item.notification = function () {
            if (!current(item)) return;
            var value = notify.value;
            if (!value) return;
            // Copy this DataView only: the browser reuses its buffer.
            parser.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
          };
          notify.addEventListener('characteristicvaluechanged', item.notification);
          item.notificationsStarted = true;
          await notify.startNotifications();
          if (!current(item)) { await clean(item); return null; }
          if (!gatt.connected) throw bluetoothError('bleDisconnected');
          return { name: name, serviceUuid: SERVICE_UUID, notifyUuid: NOTIFY_UUID };
        } catch (error) {
          var active = current(item);
          if (active) revision += 1;
          await clean(item);
          if (attempt === item) attempt = null;
          if (!active || (choosing && cancelled(error))) return null;
          throw mapError(error);
        }
      })();
    }

    function disconnect() {
      if (stopping) return stopping;
      revision += 1;
      var item = attempt;
      attempt = null;
      if (parser) parser.reset();
      if (!item) { stopping = null; return Promise.resolve(); }
      stopping = (async function () {
        clean(item);
        stopping = null;
      })();
      return stopping;
    }

    function stats() {
      return {
        name: name, lastBytesPerPoint: bytesPerPoint, connected: !!attempt,
        frames: parser ? parser.frames : 0,
        invalidFrames: parser ? parser.invalidFrames : 0,
        crcErrors: parser ? parser.crcErrors : 0,
        decodeErrors: parser ? parser.decodeErrors : 0,
        formatErrors: parser ? parser.formatErrors : 0,
        droppedBytes: parser ? parser.droppedBytes : 0,
        buffered: parser ? parser.buffered() : 0,
        lastSequence: parser ? parser.lastSequence : null,
      };
    }

    return { connect: connect, disconnect: disconnect, stats: stats, get connected() { return !!attempt; } };
  }

  function supported() {
    var scope = env0();
    return !!(scope.bluetooth && scope.secure);
  }
  function env0() { return defaultEnvironment(); }

  return {
    SERVICE_UUID: SERVICE_UUID, NOTIFY_UUID: NOTIFY_UUID,
    WIRE: WIRE, ATTITUDE_LENGTHS: ATTITUDE_LENGTHS.slice(),
    crc32IEEE: crc32IEEE, M2P2Parser: M2P2Parser, createClient: createClient,
    supported: supported,
  };
});
