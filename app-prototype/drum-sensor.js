/* BeatSensor: from the bytes of the sensor drum's serial stream to drum hits. No DOM, no I/O.

     bytes -> createFrameReader -> 1024-byte frames -> createProcessor -> 704 cell values
           -> createDetector -> hits                      (createPipeline joins the three)
     locate() says where on the mat the pressure is: for a hit, where the stick landed.

   The wire format, the 22 x 32 surface and the eight zones follow the fabric drum workbench
   (protocol.ts, mapping.ts, layout.ts). The drums are read by HITLAB's algorithm
   (hitlab-algorithm.js, loaded right after this file); the Android and iOS apps carry ports of it
   (HitlabAlgorithm.kt, HitlabAlgorithm.swift) that give the same hits for the same frames. */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatSensor = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  var ROWS = 22, COLS = 32, CELLS = ROWS * COLS, FRAME = 1024, ZONES = 8;
  var MARKER = [0xaa, 0x55, 0x03, 0x99];
  var WIRE = FRAME + MARKER.length;
  // Zones 01 ... 08 run left to right on the sensor face, so right to left on the playing side (the face mirrored):
  // zone 01 is the ride at the player's far right, zone 08 the hi-hat at the far left.
  var ZONE_PADS = ['ride', 'tomLo', 'tomMid', 'kick', 'tomHi', 'snare', 'crash', 'hat'];
  // noiseFloor 8: HITLAB looks at every point on its own, so a point that flickers between 0 and a few
  // readings at rest could start a strike; 8 is taken off every reading first, as before.
  // sensitivity 0.6 gives HITLAB's own quantizationSteps (2), retriggerMs 30 its minRetriggerMs (see stepsFor).
  var DEFAULTS = { strict: true, noiseFloor: 8, sensitivity: 0.6, retriggerMs: 30 };
  // FULL_SCALE_RATIO: the meters of the keys end at this many times their threshold. RECENT_FRAMES: the frames kept
  // for the mat before a strike (a strike is reported at most 60 ms, six frames, after it began).
  // WARM_UP: frames the keys need before a press can be told from a load that was already there.
  var FULL_SCALE_RATIO = 12, RECENT_FRAMES = 10, WARM_UP = 2;
  var NONE = Object.freeze([]);

  function clamp(value, low, high) { return Math.min(high, Math.max(low, value)); }

  // ---------- the surface ----------

  // The drum side (鼓面改造, 2026-12-22): eight strips side by side, like the keys of the piano side, one drum each:
  // zone z is the four columns 4z to 4z + 3, all 22 rows. Zones 01 ... 08 run left to right on the sensor's face, so
  // right to left on the playing side, where the strips read hat, crash, snare, tomHi, kick, tomMid, tomLo, ride: the
  // order of the lanes of the game and of the keys A S D F H J K L, so a strike lights the lane straight above it. The
  // printed face (assets/drums/drums-face.webp) has the same strips: sensing column c sits at its pixel
  // x = 437 + 50.1 (32 - c) (2048 x 1176), and the rows span its full height.
  var ZONE_COLUMNS = [];
  for (var stripZone = 0; stripZone < ZONES; stripZone += 1) ZONE_COLUMNS.push([4 * stripZone, 4 * stripZone + 3]);
  // Outlines of the eight zones in sensing coordinates (x along the 32 columns, y down the 22 rows).
  var SHAPES = ZONE_COLUMNS.map(function (columns) {
    var left = columns[0], right = columns[1] + 1;
    return [left, 0, right, 0, right, ROWS, left, ROWS];
  });

  function inShape(x, y, points) {
    var count = points.length / 2, inside = false;
    for (var i = 0, j = count - 1; i < count; j = i, i += 1) {
      var xi = points[i * 2], yi = points[i * 2 + 1], xj = points[j * 2], yj = points[j * 2 + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // The back of the mat is a piano: eight keys side by side along the 32 columns, 1 (Do) at column 0
  // and 1↑ (Do an octave up) by the cable strip. Measured on the mat on 2026-12-07 (one press in the
  // middle of each key, piano side up): the presses were centred on columns 1.9, 5.6, 9.7, 13.6,
  // 17.4, 21.1, 25.1 and 29.2, and each one stayed inside its own four columns. So key k (from 0) is
  // columns 4k to 4k + 3, all 22 rows: the printed bar and the box with its name beside it.
  var PIANO_PADS = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si', 'doHi'];
  var PIANO_SHAPES = PIANO_PADS.map(function (_, key) {
    return [4 * key, 0, 4 * key + 4, 0, 4 * key + 4, ROWS, 4 * key, ROWS];
  });
  // The core of each key: its two middle columns, where a press on the key carries most of its weight
  // (the capture: 60 to 75 %) and where the edge of a press on the next key does not reach.
  var PIANO_CORES = PIANO_PADS.map(function (_, key) {
    var cells = [];
    for (var row = 0; row < ROWS; row += 1) cells.push(row * COLS + 4 * key + 1, row * COLS + 4 * key + 2);
    return cells;
  });

  // A cell is row * 32 + column, seen from the front of the sensor: row 0 at the top, column 0 on
  // the left. Its hardware channel is column * 32 + 22 - row, counted from one, so it sits one
  // before that in the frame. The 320 frame positions left over carry no crossing point.
  var RAW_INDEX = new Uint16Array(CELLS);
  for (var cellIndex = 0; cellIndex < CELLS; cellIndex += 1) RAW_INDEX[cellIndex] = (cellIndex % COLS) * 32 + 21 - Math.floor(cellIndex / COLS);

  // A layout is one side of the mat: which cells make up each of its eight zones, and what they play.
  function layoutOf(name, shapes, pads) {
    var zoneOfCell = new Int8Array(CELLS), zoneCells = [];
    for (var zone = 0; zone < ZONES; zone += 1) zoneCells.push([]);
    for (var cell = 0; cell < CELLS; cell += 1) {
      var row = Math.floor(cell / COLS), column = cell % COLS;
      zoneOfCell[cell] = -1;
      for (var candidate = 0; candidate < ZONES; candidate += 1) {
        if (inShape(column + 0.5, row + 0.5, shapes[candidate])) { zoneOfCell[cell] = candidate; zoneCells[candidate].push(cell); break; }
      }
    }
    return { name: name, pads: pads, zoneOfCell: zoneOfCell, zoneCells: zoneCells, keys: false };
  }
  // The two sides of the mat share the one sensor, so a press alone cannot say which side is up:
  // the page says it (createDetector / createPipeline: configure({ layout })).
  var LAYOUTS = { drum: layoutOf('drum', SHAPES, ZONE_PADS), piano: layoutOf('piano', PIANO_SHAPES, PIANO_PADS) };
  // A key is pressed, not struck, and the same capture shows what that changes (one press of each key,
  // piano side up, 2026-12-07): a press climbs for about 100 ms to its full weight, rests there while
  // the finger stays, and falls away on release. It is three to five columns wide, about one key, and
  // its edge reaches the next key: by up to 13 % of its own weight while it rises, 7 % at its full
  // weight. So the keys have their own rules (presses); the drums keep theirs untouched.
  //
  // A key's weight is the sum of its own four columns. What plays it is its own weight (own): every
  // frame, what the key gained, less KEY_SPILL of what its neighbour gained in the same frame. A
  // neighbour's press reaching into the key is gained only while that neighbour gains more, so it
  // does not add up; a hand resting still on the next key gains nothing, so it takes nothing away from
  // a press beside it; two keys pressed together each keep most of theirs.
  // And next to a key that carries more than it does, a key plays only when at least KEY_CORE of what
  // it carries is on its core (PIANO_CORES), and only if it went down at KEY_PACE or faster at some
  // moment since its own weight left zero: the edge of the other press, leaning or spreading as it
  // rests, or reaching in from both sides between two presses, stays on the key's outer columns, and
  // creeps in at a tenth of the pace of a press (while the other press goes down fast, its edge is
  // taken away by KEY_SPILL, so its own weight starts only when the creeping does).
  //   KEY_SPILL     the share of a neighbour's gain that may be its edge (13 % measured, with room)
  //   KEY_CORE      the share of its weight a key carries on its core, at the least, to be pressed
  //   KEY_PACE      the least gain in one frame of a key pressed beside a heavier one (the capture:
  //                 presses gain 80 to 450 a frame as they go down, a neighbour's edge 10 to 45)
  //   KEY_RELEASE   up again once the key's weight has fallen to half of the most it carried
  //   KEY_REPRESS   pressed again while something still rests on it (it never came up): a fall of this
  //                 share of what it carries, then a rise of KEY_AGAIN of it (real presses sway by at
  //                 most 8 %, so a key held still never plays again)
  //   KEY_CREEP     a key that is up drifts slowly towards a small load left on it
  //   KEY_FALL      once up, the level it rests at follows what is left down by at most this a frame
  //   KEY_FULL      how much a key's weight rises in one frame (about 10 ms) at full strength; the
  //                 presses of the capture rose 210 to 450, which comes out at 0.45 to 0.7
  // A frame that cannot be a reading of the mat is skipped: more than half of all points near full
  // scale, or nearly nothing at all right after a frame that carried weight (a dropout in the middle of
  // a press; a real release takes 15 to 20 frames). Only one frame in a row is skipped as a dropout.
  LAYOUTS.piano.keys = true;
  LAYOUTS.piano.cores = PIANO_CORES;
  var KEY_SPILL = 0.25, KEY_CORE = 0.3, KEY_PACE = 50, KEY_RELEASE = 0.5, KEY_REPRESS = 0.35, KEY_AGAIN = 0.2, KEY_CREEP = 0.08, KEY_FALL = 0.7, KEY_FULL = 800;
  // The drum side, as before there were two.
  var ZONE_OF_CELL = LAYOUTS.drum.zoneOfCell;
  var ZONE_CELLS = LAYOUTS.drum.zoneCells;

  // ---------- the drums: HITLAB ----------

  // The drum side is read by HITLAB's own algorithm (hitlab-algorithm.js: HitUserAlgorithm, the 2026-12-08
  // "敏感优先" version, copied unchanged), in its default mode 'sensitive': a point that rises fast starts a strike,
  // which is reported once its peak has been looked for (30 ms after it began); a resting load and a slow press do
  // not start one. HITLAB takes the cells of its eight zones from HitProtocol.ZONE_CELLS when it loads, so they are
  // put there first, in the order of the zones here: a strike in HITLAB's zone z is a strike in zone z, which plays
  // the pad chosen for it. (HITLAB's own names for its zones, MODULE_NAMES, are not used.)
  if (root && !root.HitProtocol) root.HitProtocol = { ZONE_CELLS: ZONE_CELLS.map(function (cells) { return cells.slice(); }) };
  function hitlab() {
    var found = root && root.HitUserAlgorithm;
    if (!found && typeof require === 'function') { try { found = require('./hitlab-algorithm.js'); } catch (_) { found = null; } }
    if (!found) throw new Error('hitlab-algorithm.js 没有加载：鼓的击打识别要用它');
    return found;
  }
  // The two settings of the panel, in HITLAB's terms; everything else is HITLAB's own (its DEFAULTS).
  //   sensitivity -> quantizationSteps: how much one point has to rise in one frame for a strike to begin,
  //                  1 to 5 readings; the default sensitivity (0.6) gives HITLAB's own 2
  //   retriggerMs -> minRetriggerMs: the shortest time between two strikes on the same spot
  function stepsFor(sensitivity) { return Math.max(1, Math.round((1 - clamp(sensitivity, 0, 1)) * 5)); }
  // A strike of full strength (velocity 100) adds this much pressure: HITLAB's fullScaleIncrement. The zone meters of
  // the panels run up to it. (168 recorded strikes, 2026-12-07: up to 1520; 1800 leaves room for harder ones.)
  var HITLAB_FULL = 1800;
  // The keys keep their own quiet time after a press (the default of the old 连击间隔), whatever the drums use.
  var KEY_QUIET_MS = 55;

  // Frames come in bursts (one read of the port or one Bluetooth notification can finish several), but the drum
  // takes them at a steady pace, and HITLAB measures how fast each point rises per millisecond and starts again
  // when the time between two frames is zero, negative or above 80 ms. So a frame is timed when it arrived, but no
  // sooner than nine tenths of a frame after the one before; the length of a frame is followed as the average time
  // between arrivals. Frames that come at their own pace keep their own times.
  var FRAME_MS = 10.3, FRAME_FOLLOW = 0.05, FRAME_GAP_MAX = 80, FRAME_SPACING = 0.9;
  function createFrameClock() {
    var last = null, arrived = 0, period = FRAME_MS;
    return {
      reset: function () { last = null; arrived = 0; period = FRAME_MS; },
      /** The time (ms) a frame that arrived at `time` is given. */
      at: function (time) {
        if (last === null) { last = time; arrived = time; return time; }
        period += (Math.min(Math.max(time - arrived, 0), FRAME_GAP_MAX) - period) * FRAME_FOLLOW;
        arrived = time;
        last = Math.max(time, last + period * FRAME_SPACING);
        return last;
      }
    };
  }

  // ---------- bytes to frames ----------

  // A frame on the wire is the marker AA 55 03 99 and 1024 pressure bytes; the drum sends them
  // one after the other without a pause.
  //
  // strict (the default): a frame counts only when a marker stands on both sides of exactly 1024
  //   bytes. When bytes were lost on the way, the rest of that frame would be read out of place and
  //   look like pressure in other zones; such a frame is thrown away instead. The last frame is
  //   held back until the first four bytes of the next one have arrived.
  // not strict: the 1024 bytes after a marker are taken as they come, which is what the Android
  //   app did when this was written.
  //
  // onFrame(frame, time): `frame` is valid only during the call. `time` is the time given to
  // push(), moved back by what arrived after the frame's last byte (msPerByte per byte).
  function createFrameReader(options) {
    options = options || {};
    var strict = options.strict !== false;
    var msPerByte = options.msPerByte > 0 ? options.msPerByte : 0;
    var buffer = new Uint8Array(16384);
    var start = 0, end = 0, synced = false;
    var stats = { bytes: 0, frames: 0, bad: 0, dropped: 0 };

    function markerAt(position) {
      return position + 4 <= end && buffer[position] === 0xaa && buffer[position + 1] === 0x55 && buffer[position + 2] === 0x03 && buffer[position + 3] === 0x99;
    }
    // Whether everything from `position` to the end of the input is the beginning of a marker.
    function markerBegins(position) {
      for (var index = 0; position + index < end; index += 1) if (buffer[position + index] !== MARKER[index]) return false;
      return true;
    }
    function skipTo(position) { stats.dropped += position - start; start = position; }

    function parse(time, pending, onFrame) {
      for (;;) {
        if (!markerAt(start)) {
          if (end - start < 4 && markerBegins(start)) return;      // nothing there, or a marker that is still arriving
          if (synced) { stats.bad += 1; synced = false; }
          var next = start + 1;
          while (next + 4 <= end && !markerAt(next)) next += 1;
          if (next + 4 > end) {
            // No marker in sight: keep only the bytes that may be the beginning of one.
            var keep = Math.max(start, end - 3);
            while (keep < end && !markerBegins(keep)) keep += 1;
            skipTo(keep);
            return;
          }
          skipTo(next);
        }
        if (end - start < (strict ? WIRE + 4 : WIRE)) return;
        if (strict && !markerAt(start + WIRE)) {
          // Not 1024 bytes up to the next marker: this frame is damaged. Look for the next one.
          stats.bad += 1;
          synced = false;
          skipTo(start + 4);
          continue;
        }
        var frameEnd = start + WIRE;
        stats.frames += 1;
        synced = true;
        onFrame(buffer.subarray(start + 4, frameEnd), time - (end - frameEnd + pending) * msPerByte);
        start = frameEnd;
      }
    }

    return {
      stats: stats,
      get strict() { return strict; },
      push: function (bytes, time, onFrame) {
        var length = bytes.length, offset = 0;
        stats.bytes += length;
        while (offset < length) {
          if (start > 0 && end + (length - offset) > buffer.length) {
            buffer.copyWithin(0, start, end);
            end -= start;
            start = 0;
          }
          var piece = Math.min(length - offset, buffer.length - end);
          buffer.set(bytes.subarray(offset, offset + piece), end);
          end += piece;
          offset += piece;
          parse(time, length - offset, onFrame);
        }
      },
      configure: function (next) {
        if (next && typeof next.strict === 'boolean' && next.strict !== strict) { strict = next.strict; synced = false; }
        if (next && next.msPerByte >= 0) msPerByte = next.msPerByte;
      },
      // For a new connection: forget the unfinished frame and start counting again.
      reset: function () {
        start = 0; end = 0; synced = false;
        stats.bytes = 0; stats.frames = 0; stats.bad = 0; stats.dropped = 0;
      }
    };
  }

  // One frame as the drum sends it, for tests and stand-ins.
  function encodeFrame(data) {
    if (data.length !== FRAME) throw new Error('a frame has ' + FRAME + ' pressure bytes, not ' + data.length);
    var wire = new Uint8Array(WIRE);
    wire.set(MARKER, 0);
    wire.set(data, MARKER.length);
    return wire;
  }

  // ---------- processing ----------

  // The steps between a raw frame and the values that are shown and searched for hits. A step
  // added here is used by the picture and by the hit detection alike.
  //
  //   1. noiseFloor (0 - 255) is taken off every reading; what falls below zero is zero.
  //
  // apply() returns the 704 values in cell order (row * 32 + column, front view).
  function createProcessor(settings) {
    var noiseFloor = DEFAULTS.noiseFloor;
    var cells = new Uint8Array(CELLS);
    function configure(next) {
      if (next && Number.isFinite(next.noiseFloor)) noiseFloor = clamp(Math.round(next.noiseFloor), 0, 255);
    }
    configure(settings);
    return {
      cells: cells,
      configure: configure,
      get noiseFloor() { return noiseFloor; },
      apply: function (frame) {
        for (var cell = 0; cell < CELLS; cell += 1) {
          var value = frame[RAW_INDEX[cell]] - noiseFloor;
          cells[cell] = value > 0 ? value : 0;
        }
        return cells;
      }
    };
  }

  // ---------- where the pressure is ----------

  /** Hardware channel of a cell, counted from one as on the sensor's own channel table. */
  function channelOf(cell) { return RAW_INDEX[cell] + 1; }

  // Where the mat is pressed. `cells` are processed values in cell order. With `baseline` (the
  // mat as it was before) only what has been added since counts, so a load that was already
  // resting there does not pull the result towards itself. `list` limits the look to some
  // cells, for example those of one zone.
  //
  // row and column are the centre of the pressure in the front view, counted from 0, and can
  // lie between two points; peakCell is the point that carries most; points is how many points
  // carry anything, total is how much they carry together. null when nothing is pressed.
  function locate(cells, baseline, list) {
    var total = 0, rows = 0, columns = 0, points = 0, peak = 0, peakCell = -1;
    var count = list ? list.length : CELLS;
    for (var index = 0; index < count; index += 1) {
      var cell = list ? list[index] : index;
      var weight = cells[cell] - (baseline ? baseline[cell] : 0);
      if (weight <= 0) continue;
      total += weight;
      rows += weight * Math.floor(cell / COLS);
      columns += weight * (cell % COLS);
      points += 1;
      if (weight > peak) { peak = weight; peakCell = cell; }
    }
    if (!total) return null;
    return {
      row: rows / total, column: columns / total, points: points, total: total,
      peakCell: peakCell, peakRow: Math.floor(peakCell / COLS), peakColumn: peakCell % COLS, peak: peak
    };
  }

  // ---------- hits ----------

  // 0 = least sensitive (a zone has to rise by 500), 1 = most sensitive (60).
  function thresholdFor(sensitivity) { return Math.round(60 + (1 - clamp(sensitivity, 0, 1)) * 440); }

  // 0.05 - 1, compressed so that catching only the start of a strike does not sound too quiet.
  function velocityOf(rise, fullScale) {
    return clamp(Math.pow(clamp(rise / Math.max(1, fullScale), 0, 1), 0.6), 0.05, 1);
  }

  // The drums are read by HITLAB (see strikes below); levels are the energy of each zone, the sum of its
  // processed cells, for the panels' meters. The keys have their own rules (presses, KEY_* above).
  //
  // The quiet time of a key is measured twice: on the clock, and in frames (frameMs is how long one
  // frame takes on the wire). The clock alone is not enough where frames can be handed over late: a
  // page that stalls in the middle of a press gets the rest of it with later times.
  //
  // layout ('drum', the default, or 'piano') chooses the side of the mat that is read. Changing it
  // starts the detector afresh.
  function createDetector(settings) {
    var threshold = thresholdFor(DEFAULTS.sensitivity), fullScale = threshold * FULL_SCALE_RATIO, retriggerMs = DEFAULTS.retriggerMs;
    var steps = stepsFor(DEFAULTS.sensitivity);
    var layout = LAYOUTS.drum;
    // The drums: HITLAB (made at the first drum frame, so that the keys work without it), the clock that times its
    // frames, and the last frames as it saw them ({ at, cells }), for the mat as it was before a strike.
    var algorithm = null, clock = createFrameClock(), recent = [];
    var energy = new Int32Array(ZONES), previous = new Int32Array(ZONES), earlier = new Int32Array(ZONES);
    var rise = new Int32Array(ZONES);
    var lastHit = new Float64Array(ZONES).fill(-Infinity);
    var framesSinceHit = new Float64Array(ZONES).fill(Infinity);
    var frameMs = 0, seen = 0;
    // Keys only: the key's weight, the level it rests at, its own weight above that (see above), what
    // it gained this frame, and while down the most it has carried and the least since then.
    var total = new Int32Array(ZONES), base = new Float64Array(ZONES), own = new Float64Array(ZONES), gain = new Int32Array(ZONES);
    var core = new Int32Array(ZONES), coreBase = new Float64Array(ZONES), pace = new Float64Array(ZONES);
    var down = new Uint8Array(ZONES), fell = new Uint8Array(ZONES), peak = new Int32Array(ZONES), valley = new Int32Array(ZONES);
    var lastAll = 0, skipped = false;

    function hitlabSettings() { return { mode: 'sensitive', quantizationSteps: steps, minRetriggerMs: retriggerMs }; }
    function configure(next) {
      if (!next) return;
      if (Number.isFinite(next.sensitivity)) { threshold = thresholdFor(next.sensitivity); fullScale = threshold * FULL_SCALE_RATIO; steps = stepsFor(next.sensitivity); }
      if (Number.isFinite(next.retriggerMs)) retriggerMs = clamp(next.retriggerMs, 20, 200);
      if (next.frameMs >= 0) frameMs = next.frameMs;
      // HITLAB keeps what it has learnt about the mat when its settings change.
      if (algorithm) algorithm.configure(hitlabSettings());
      if (LAYOUTS[next.layout] && LAYOUTS[next.layout] !== layout) { layout = LAYOUTS[next.layout]; reset(); }
    }
    function reset() {
      if (algorithm) algorithm.reset();
      clock.reset(); recent = [];
      seen = 0; energy.fill(0); previous.fill(0); earlier.fill(0); lastHit.fill(-Infinity); framesSinceHit.fill(Infinity);
      total.fill(0); base.fill(0); own.fill(0); gain.fill(0); core.fill(0); coreBase.fill(0); pace.fill(0); down.fill(0); fell.fill(0); peak.fill(0); valley.fill(0); lastAll = 0; skipped = false;
    }
    configure(settings);

    function quietAt(zone, time) {
      return time - lastHit[zone] >= KEY_QUIET_MS && (frameMs === 0 || framesSinceHit[zone] * frameMs >= KEY_QUIET_MS);
    }

    // The drums: the frame goes to HITLAB, timed by the frame clock (see createFrameClock). HITLAB reports a strike
    // once it has looked for its peak, about 30 ms after the strike began. The hit says:
    //   time      when the frame on which the strike began arrived (the clock of `time` given to process())
    //   latency   how long HITLAB waited for the peak (ms)
    //   velocity  HITLAB's (1 - 100) out of 100;  rise  the pressure the strike added (HITLAB's impulseSum)
    //   baseline  the mat on the frame before the strike began;  peak  the frame since then on which its zone
    //             carried most (copies; null when the frame is no longer kept); peakAgo  how many frames ago that was
    // A strike more than four points away from every zone, or in a zone that plays nothing, is not reported.
    function strikes(cells, time) {
      if (!algorithm) algorithm = hitlab().createAlgorithm(hitlabSettings());
      var at = clock.at(time);
      var events = algorithm.process({ cells: cells, time: at, index: seen }, null);
      recent.push({ time: time, at: at, cells: Uint8Array.from(cells) });
      if (recent.length > RECENT_FRAMES) recent.shift();
      var hits = null;
      for (var index = 0; index < events.length; index += 1) {
        var event = events[index];
        if (event.type !== 'hit' || !(event.zone >= 0 && event.zone < ZONES) || !layout.pads[event.zone]) continue;
        // The frame the strike began on: HITLAB gives its time to a tenth of a millisecond, frames are 9 ms or more apart.
        var first = recent.length - 1;
        while (first > 0 && recent[first - 1].at >= event.onsetMs - 0.5) first -= 1;
        var began = recent[first].at >= event.onsetMs - 0.5 ? recent[first] : null;
        var strongest = recent.length - 1;
        for (var at2 = began ? first : recent.length - 1; at2 < recent.length; at2 += 1) {
          if (zoneEnergy(recent[at2].cells, event.zone) > zoneEnergy(recent[strongest].cells, event.zone)) strongest = at2;
        }
        (hits || (hits = [])).push({
          zone: event.zone, pad: layout.pads[event.zone], layout: layout.name, velocity: clamp(event.velocity / 100, 0.05, 1),
          rise: Math.round(event.impulseSum), time: began ? began.time : time - event.latencyMs, latency: event.latencyMs,
          baseline: began && first > 0 ? Uint8Array.from(recent[first - 1].cells) : null,
          peak: Uint8Array.from(recent[strongest].cells), peakAgo: recent.length - 1 - strongest
        });
      }
      return hits;
    }
    function zoneEnergy(cells, zone) {
      var list = layout.zoneCells[zone], sum = 0;
      for (var index = 0; index < list.length; index += 1) sum += cells[list[index]];
      return sum;
    }

    // The keys (see KEY_* above). A key that is up plays once its own weight reaches the threshold,
    // however fast or slowly it got there. While down it is followed on its whole weight: up again at
    // KEY_RELEASE of the most it carried; still loaded, a fall and a rise of KEY_REPRESS play it again.
    // The rise is looked at before the most it carried moves up, so that a second press deeper than the
    // first still counts. Strength is how fast the key went down: its biggest gain in the last two frames.
    function presses(time) {
      var zone, hits = null;
      for (zone = 0; zone < ZONES; zone += 1) gain[zone] = seen ? total[zone] - previous[zone] : 0;
      for (zone = 0; zone < ZONES; zone += 1) {
        framesSinceHit[zone] += 1;
        var weight = total[zone];
        rise[zone] = 0;
        // its own weight: what it gained, less the share of a neighbour's gain that may be that neighbour's edge
        var next = Math.max(zone > 0 ? gain[zone - 1] : 0, zone + 1 < ZONES ? gain[zone + 1] : 0, 0);
        own[zone] = clamp(own[zone] + gain[zone] - KEY_SPILL * next, 0, Math.max(0, weight - base[zone]));
        // pace: its fastest gain in one frame since its own weight left zero
        pace[zone] = own[zone] > 0 ? Math.max(pace[zone], gain[zone]) : 0;
        if (down[zone]) {
          var carried = peak[zone] - base[zone];
          if (weight < valley[zone]) valley[zone] = weight;
          if (peak[zone] - valley[zone] >= Math.max(threshold, carried * KEY_REPRESS)) fell[zone] = 1;
          if (fell[zone] && weight - valley[zone] >= Math.max(threshold, carried * KEY_AGAIN) && quietAt(zone, time)) rise[zone] = weight - valley[zone];
          else if (weight - base[zone] <= carried * KEY_RELEASE) { down[zone] = 0; base[zone] = weight; coreBase[zone] = core[zone]; own[zone] = 0; }
          else if (weight > peak[zone]) { peak[zone] = weight; valley[zone] = weight; fell[zone] = 0; }
        } else {
          if (weight < base[zone]) base[zone] = Math.max(weight, base[zone] * KEY_FALL);
          else if (weight - base[zone] < threshold / 2) base[zone] += (weight - base[zone]) * KEY_CREEP;
          if (core[zone] < coreBase[zone]) coreBase[zone] = Math.max(core[zone], coreBase[zone] * KEY_FALL);
          else if (core[zone] - coreBase[zone] < threshold / 4) coreBase[zone] += (core[zone] - coreBase[zone]) * KEY_CREEP;
          if (own[zone] >= threshold && quietAt(zone, time) && onCore(zone)) rise[zone] = Math.round(own[zone]);
        }
        energy[zone] = Math.round(own[zone]);
      }
      if (seen < WARM_UP) return null;
      for (zone = 0; zone < ZONES; zone += 1) {
        if (!rise[zone]) continue;
        var speed = Math.max(gain[zone], previous[zone] - earlier[zone], 0);
        down[zone] = 1; fell[zone] = 0; peak[zone] = total[zone]; valley[zone] = total[zone];
        lastHit[zone] = time;
        framesSinceHit[zone] = 0;
        (hits || (hits = [])).push({ zone: zone, pad: layout.pads[zone], layout: layout.name, velocity: velocityOf(speed, KEY_FULL), rise: rise[zone], time: time });
      }
      return hits;
    }

    // Whether a key may be pressed for its core and its pace (see KEY_CORE, KEY_PACE): always, unless a
    // neighbour carries more.
    function onCore(zone) {
      var carries = total[zone] - base[zone];
      var more = (zone > 0 && total[zone - 1] - base[zone - 1] >= carries) || (zone + 1 < ZONES && total[zone + 1] - base[zone + 1] >= carries);
      return !more || (core[zone] - coreBase[zone] >= KEY_CORE * carries && pace[zone] >= KEY_PACE);
    }

    // Whether a frame can be a reading of the mat (see above). Keys only: the drums are as they were.
    function plausible(cells) {
      var all = 0, full = 0;
      for (var cell = 0; cell < CELLS; cell += 1) { all += cells[cell]; if (cells[cell] >= 200) full += 1; }
      if (full > CELLS / 2) return false;
      var dropout = !skipped && lastAll >= 2 * threshold && all < lastAll * 0.05;
      skipped = dropout;
      if (dropout) return false;
      lastAll = all;
      return true;
    }

    return {
      /** Energy of each zone in the frame processed last; for keys, what it carries above its resting level. */
      levels: energy,
      /** The keys: how much a key has to carry to play. The drums have no such line (HITLAB): 0. */
      get threshold() { return layout.keys ? threshold : 0; },
      /** Where the meters of the zones end: for the drums, the pressure a strike of full strength adds. */
      get fullScale() { return layout.keys ? fullScale : HITLAB_FULL; },
      /** The side of the mat being read: LAYOUTS.drum or LAYOUTS.piano. */
      get layout() { return layout; },
      configure: configure,
      /** Forget the previous frames, for a new connection. */
      reset: reset,
      /** `cells` are the processed values of one frame, `time` (ms) is when it arrived. Returns the hits it shows. */
      process: function (cells, time) {
        var zone, hits = null, keys = layout.keys;
        if (keys && !plausible(cells)) return NONE;
        for (zone = 0; zone < ZONES; zone += 1) {
          var list = layout.zoneCells[zone], sum = 0;
          for (var index = 0; index < list.length; index += 1) sum += cells[list[index]];
          if (keys) total[zone] = sum; else energy[zone] = sum;
          if (keys) { var inner = layout.cores[zone], mid = 0; for (var at = 0; at < inner.length; at += 1) mid += cells[inner[at]]; core[zone] = mid; }
        }
        // Keys at the first frame (a connection, or the page turning to the piano): a key already
        // loaded is taken as down, so a press under way when it started does not play on its own.
        if (keys && seen === 0) for (zone = 0; zone < ZONES; zone += 1) {
          base[zone] = 0; own[zone] = 0; coreBase[zone] = core[zone];
          down[zone] = total[zone] >= threshold / 2 ? 1 : 0;
          if (!down[zone]) base[zone] = total[zone];
          peak[zone] = total[zone]; valley[zone] = total[zone]; fell[zone] = 0;
        }
        if (keys) hits = presses(time);
        else hits = strikes(cells, time);
        for (zone = 0; zone < ZONES; zone += 1) {
          earlier[zone] = previous[zone];
          previous[zone] = keys ? total[zone] : energy[zone];
        }
        seen += 1;
        return hits || NONE;
      }
    };
  }

  // ---------- the three together ----------

  // options: the settings (strict, noiseFloor, sensitivity, retriggerMs, layout), msPerByte (how long a
  // byte takes on the wire: it times the frames and gives the detector the length of one),
  // onHit(hit) and onFrame(time).
  //
  // A hit from the pipeline also says where it landed: `baseline` is the mat as it was before
  // the strike, `position` is locate() of what the strike added inside its zone, on the frame
  // where it was reported.
  function createPipeline(options) {
    options = options || {};
    var reader = createFrameReader({ strict: options.strict !== false, msPerByte: options.msPerByte });
    var processor = createProcessor(options);
    var detector = createDetector(options);
    detector.configure({ frameMs: WIRE * (options.msPerByte > 0 ? options.msPerByte : 0) });
    var raw = new Uint8Array(FRAME);
    // The processed cells of the two frames before the current one, and the last frames as the drum sent them.
    var before = new Uint8Array(CELLS), earlier = new Uint8Array(CELLS), raws = [];
    var hitCount = 0;

    function zoneSum(cells, zone) {
      var list = detector.layout.zoneCells[zone], sum = 0;
      for (var index = 0; index < list.length; index += 1) sum += cells[list[index]];
      return sum;
    }

    function onFrame(frame, time) {
      raw.set(frame);
      raws.push(Uint8Array.from(frame));
      if (raws.length > RECENT_FRAMES) raws.shift();
      var cells = processor.apply(raw);
      var hits = detector.process(cells, time);
      for (var index = 0; index < hits.length; index += 1) {
        var hit = hits[index];
        // A key: the frame it played on, against the lower of the two frames before it. A strike on the drums (see
        // createDetector): its strongest frame, against the mat before it began; `raw` is that frame as it was sent.
        var shown = hit.peak || cells;
        if (hit.peak) hit.raw = raws[Math.max(0, raws.length - 1 - hit.peakAgo)];
        if (!hit.baseline) hit.baseline = Uint8Array.from(zoneSum(earlier, hit.zone) < zoneSum(before, hit.zone) ? earlier : before);
        // A key pressed slowly may have gained nothing in the frames the baseline comes from: then it is where the key's
        // whole weight is. A strike HITLAB gave to a zone from just outside it is placed on the whole mat.
        var zoneCells = detector.layout.zoneCells[hit.zone];
        hit.position = locate(shown, hit.baseline, zoneCells) || locate(shown, null, zoneCells) || locate(shown, hit.baseline) || locate(shown, null);
        hitCount += 1;
        if (options.onHit) options.onHit(hit);
      }
      earlier.set(before);
      before.set(cells);
      if (options.onFrame) options.onFrame(time);
    }

    return {
      /** The frame processed last as the drum sent it, and the same frame after the processing steps. */
      raw: raw,
      cells: processor.cells,
      levels: detector.levels,
      get threshold() { return detector.threshold; },
      get fullScale() { return detector.fullScale; },
      /** The side of the mat being read (LAYOUTS.drum or LAYOUTS.piano); configure({ layout }) changes it. */
      get layout() { return detector.layout; },
      get stats() {
        return { bytes: reader.stats.bytes, frames: reader.stats.frames, bad: reader.stats.bad, dropped: reader.stats.dropped, hits: hitCount };
      },
      /** `bytes` as read from the port, `time` (ms) when they were read. */
      push: function (bytes, time) { reader.push(bytes, time, onFrame); },
      configure: function (next) {
        reader.configure(next);
        processor.configure(next);
        detector.configure(next);
        if (next && next.msPerByte >= 0) detector.configure({ frameMs: WIRE * next.msPerByte });
      },
      reset: function () {
        reader.reset(); detector.reset();
        raw.fill(0); processor.cells.fill(0); detector.levels.fill(0); before.fill(0); earlier.fill(0); raws = [];
        hitCount = 0;
      }
    };
  }

  return {
    ROWS: ROWS, COLS: COLS, CELLS: CELLS, FRAME: FRAME, ZONES: ZONES,
    MARKER: MARKER.slice(), ZONE_PADS: ZONE_PADS.slice(), ZONE_COLUMNS: ZONE_COLUMNS.map(function (columns) { return columns.slice(); }), DEFAULTS: Object.assign({}, DEFAULTS), HITLAB_FULL: HITLAB_FULL, KEY_QUIET_MS: KEY_QUIET_MS,
    RAW_INDEX: RAW_INDEX, ZONE_OF_CELL: ZONE_OF_CELL, ZONE_CELLS: ZONE_CELLS, LAYOUTS: LAYOUTS,
    KEY: { SPILL: KEY_SPILL, CORE: KEY_CORE, PACE: KEY_PACE, RELEASE: KEY_RELEASE, REPRESS: KEY_REPRESS, AGAIN: KEY_AGAIN, CREEP: KEY_CREEP, FALL: KEY_FALL, FULL: KEY_FULL },
    thresholdFor: thresholdFor, velocityOf: velocityOf, stepsFor: stepsFor, createFrameClock: createFrameClock, encodeFrame: encodeFrame, channelOf: channelOf, locate: locate,
    createFrameReader: createFrameReader, createProcessor: createProcessor, createDetector: createDetector, createPipeline: createPipeline
  };
});
