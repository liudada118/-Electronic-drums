/* BeatSensor: from the bytes of the sensor drum's serial stream to drum hits. No DOM, no I/O.

     bytes -> createFrameReader -> 1024-byte frames -> createProcessor -> 704 cell values
           -> createDetector -> hits                      (createPipeline joins the three)
     locate() says where on the mat the pressure is: for a hit, where the stick landed.

   The wire format, the 22 x 32 surface and the eight zones follow the fabric drum workbench
   (protocol.ts, mapping.ts, layout.ts). The hit detection is the one of the BEATLAB Android app
   (HitDetector.kt), so what is tuned here can be carried over to it. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatSensor = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var ROWS = 22, COLS = 32, CELLS = ROWS * COLS, FRAME = 1024, ZONES = 8;
  var MARKER = [0xaa, 0x55, 0x03, 0x99];
  var WIRE = FRAME + MARKER.length;
  // Zones 01 ... 08 run left to right on the sensor face. Each row is mirrored on the playing side.
  var ZONE_PADS = ['ride', 'crash', 'hat', 'tomMid', 'tomHi', 'tomLo', 'kick', 'snare'];
  var DEFAULTS = { strict: true, noiseFloor: 8, sensitivity: 0.6, retriggerMs: 55 };
  var FULL_SCALE_RATIO = 12, CROSSTALK = 0.3, WARM_UP = 2, SPILL_WINDOW_MS = 25;
  var NONE = Object.freeze([]);

  function clamp(value, low, high) { return Math.min(high, Math.max(low, value)); }

  // ---------- the surface ----------

  // Outlines of the eight zones in sensing coordinates (x along the 32 columns, y down the 22 rows).
  var SHAPES = [
    [1.8, 1.6, 10.2, 1.6, 10.2, 4.6, 4.3, 4.6, 4.3, 5.3, 1.8, 5.3],
    [12.0, 1.6, 20.3, 1.6, 20.3, 4.6, 18.6, 4.6, 18.6, 5.3, 13.6, 5.3, 13.6, 4.6, 12.0, 4.6],
    [22.2, 1.6, 30.5, 1.6, 30.5, 5.3, 28.2, 5.3, 28.2, 4.6, 22.2, 4.6],
    [6.0, 6.2, 12.0, 6.2, 12.0, 7.2, 13.1, 7.2, 13.1, 8.2, 14.2, 8.2, 14.2, 13.9, 13.1, 13.9, 13.1, 14.9, 12.0, 14.9,
      12.0, 15.9, 6.0, 15.9, 6.0, 14.9, 4.9, 14.9, 4.9, 13.9, 3.8, 13.9, 3.8, 8.2, 4.9, 8.2, 4.9, 7.2, 6.0, 7.2],
    [20.3, 6.2, 26.3, 6.2, 26.3, 7.2, 27.4, 7.2, 27.4, 8.2, 28.5, 8.2, 28.5, 13.9, 27.4, 13.9, 27.4, 14.9, 26.3, 14.9,
      26.3, 15.9, 20.3, 15.9, 20.3, 14.9, 19.2, 14.9, 19.2, 13.9, 18.1, 13.9, 18.1, 8.2, 19.2, 8.2, 19.2, 7.2, 20.3, 7.2],
    [1.8, 17.1, 4.3, 17.1, 4.3, 17.8, 10.2, 17.8, 10.2, 20.6, 1.8, 20.6],
    [13.5, 17.1, 18.5, 17.1, 18.5, 17.8, 20.3, 17.8, 20.3, 20.6, 11.9, 20.6, 11.9, 17.8, 13.5, 17.8],
    [28.2, 17.1, 30.5, 17.1, 30.5, 20.6, 22.1, 20.6, 22.1, 17.8, 28.2, 17.8]
  ];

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
    return { name: name, pads: pads, zoneOfCell: zoneOfCell, zoneCells: zoneCells, hold: false, velocityScale: 1 };
  }
  // The two sides of the mat share the one sensor, so a press alone cannot say which side is up:
  // the page says it (createDetector / createPipeline: configure({ layout })).
  var LAYOUTS = { drum: layoutOf('drum', SHAPES, ZONE_PADS), piano: layoutOf('piano', PIANO_SHAPES, PIANO_PADS) };
  // A key is pressed, not struck: the same capture shows each press climbing for about 100 ms to its
  // full weight, staying there while the finger rests, and falling away on release. So a key that has
  // played stays down (hold) until its weight has fallen below RELEASE of what the press added, and the
  // first frame of a press, which is all that is waited for, rises less than a stick's: its strength is
  // reckoned on a third of the drum's scale.
  LAYOUTS.piano.hold = true;
  LAYOUTS.piano.velocityScale = 1 / 3;
  var RELEASE = 0.5;
  // The drum side, as before there were two.
  var ZONE_OF_CELL = LAYOUTS.drum.zoneOfCell;
  var ZONE_CELLS = LAYOUTS.drum.zoneCells;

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

  // The energy of a zone is the sum of its processed cells. A hit is a zone whose energy jumps by
  // at least the threshold against the lower of its two previous frames; it is reported on the
  // frame where the jump is first seen. The zone then stays quiet for retriggerMs, and a much
  // weaker jump in another zone at the same moment counts as spill-over. A load that simply rests
  // on the mat never jumps, so it does not trigger.
  //
  // The quiet time is measured twice: on the clock, and in frames (frameMs is how long one frame
  // takes on the wire). The clock alone is not enough where frames can be handed over late: a
  // page that stalls in the middle of a strike gets the rest of that strike with later times,
  // and would take it for a second one.
  //
  // layout ('drum', the default, or 'piano') chooses the side of the mat whose zones are summed.
  // Changing it starts the detector afresh: the sums of the new zones have no history yet, and
  // comparing them with the old ones would look like a jump.
  function createDetector(settings) {
    var threshold = thresholdFor(DEFAULTS.sensitivity), fullScale = threshold * FULL_SCALE_RATIO, retriggerMs = DEFAULTS.retriggerMs;
    var layout = LAYOUTS.drum;
    var energy = new Int32Array(ZONES), previous = new Int32Array(ZONES), earlier = new Int32Array(ZONES);
    var rise = new Int32Array(ZONES), hitBase = new Int32Array(ZONES);
    var lastHit = new Float64Array(ZONES).fill(-Infinity);
    var framesSinceHit = new Float64Array(ZONES).fill(Infinity);
    // Keys only (layout.hold): down since it played, and the most its zone has carried since then.
    var down = new Uint8Array(ZONES), most = new Int32Array(ZONES);
    var frameMs = 0, seen = 0;

    function configure(next) {
      if (!next) return;
      if (Number.isFinite(next.sensitivity)) { threshold = thresholdFor(next.sensitivity); fullScale = threshold * FULL_SCALE_RATIO; }
      if (Number.isFinite(next.retriggerMs)) retriggerMs = clamp(next.retriggerMs, 20, 200);
      if (next.frameMs >= 0) frameMs = next.frameMs;
      if (LAYOUTS[next.layout] && LAYOUTS[next.layout] !== layout) { layout = LAYOUTS[next.layout]; reset(); }
    }
    function reset() { seen = 0; energy.fill(0); previous.fill(0); earlier.fill(0); lastHit.fill(-Infinity); framesSinceHit.fill(Infinity); down.fill(0); most.fill(0); }
    configure(settings);

    return {
      /** Energy of each zone in the frame processed last. */
      levels: energy,
      get threshold() { return threshold; },
      get fullScale() { return fullScale; },
      /** The side of the mat being read: LAYOUTS.drum or LAYOUTS.piano. */
      get layout() { return layout; },
      configure: configure,
      /** Forget the previous frames, for a new connection. */
      reset: reset,
      /** `cells` are the processed values of one frame, `time` is in milliseconds. Returns the hits it shows. */
      process: function (cells, time) {
        var zone, hits = null;
        for (zone = 0; zone < ZONES; zone += 1) {
          var list = layout.zoneCells[zone], sum = 0;
          for (var index = 0; index < list.length; index += 1) sum += cells[list[index]];
          energy[zone] = sum;
        }
        if (seen >= WARM_UP) {
          var strongest = 0;
          // What a zone that was just hit has risen to by now: spill-over is judged against that,
          // not against the first, possibly partial, frame of the hit.
          var reference = 0;
          for (zone = 0; zone < ZONES; zone += 1) {
            framesSinceHit[zone] += 1;
            if (down[zone]) {
              if (energy[zone] > most[zone]) most[zone] = energy[zone];
              else if (energy[zone] - hitBase[zone] <= (most[zone] - hitBase[zone]) * RELEASE) down[zone] = 0;
            }
            var sinceHit = time - lastHit[zone], sinceHitOnWire = framesSinceHit[zone] * frameMs;
            var quiet = !down[zone] && sinceHit >= retriggerMs && (frameMs === 0 || sinceHitOnWire >= retriggerMs);
            var jump = energy[zone] - Math.min(previous[zone], earlier[zone]);
            rise[zone] = jump >= threshold && quiet ? jump : 0;
            if (rise[zone] > strongest) strongest = rise[zone];
            if (sinceHit <= SPILL_WINDOW_MS || (frameMs > 0 && sinceHitOnWire <= SPILL_WINDOW_MS)) reference = Math.max(reference, energy[zone] - hitBase[zone]);
          }
          if (strongest > 0) {
            var minimum = Math.max(reference, strongest) * CROSSTALK;
            for (zone = 0; zone < ZONES; zone += 1) {
              var found = rise[zone];
              if (found === 0 || found < minimum) continue;
              lastHit[zone] = time;
              framesSinceHit[zone] = 0;
              hitBase[zone] = energy[zone] - found;
              if (layout.hold) { down[zone] = 1; most[zone] = energy[zone]; }
              (hits || (hits = [])).push({ zone: zone, pad: layout.pads[zone], layout: layout.name, velocity: velocityOf(found, fullScale * layout.velocityScale), rise: found, time: time });
            }
          }
        }
        for (zone = 0; zone < ZONES; zone += 1) { earlier[zone] = previous[zone]; previous[zone] = energy[zone]; }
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
  // the strike (the frame the detector measured the jump against), `position` is locate() of what
  // the strike added inside its zone, on the frame where it was first seen.
  function createPipeline(options) {
    options = options || {};
    var reader = createFrameReader({ strict: options.strict !== false, msPerByte: options.msPerByte });
    var processor = createProcessor(options);
    var detector = createDetector(options);
    detector.configure({ frameMs: WIRE * (options.msPerByte > 0 ? options.msPerByte : 0) });
    var raw = new Uint8Array(FRAME);
    // The processed cells of the two frames before the current one.
    var before = new Uint8Array(CELLS), earlier = new Uint8Array(CELLS);
    var hitCount = 0;

    function zoneSum(cells, zone) {
      var list = detector.layout.zoneCells[zone], sum = 0;
      for (var index = 0; index < list.length; index += 1) sum += cells[list[index]];
      return sum;
    }

    function onFrame(frame, time) {
      raw.set(frame);
      var cells = processor.apply(raw);
      var hits = detector.process(cells, time);
      for (var index = 0; index < hits.length; index += 1) {
        var hit = hits[index];
        hit.baseline = Uint8Array.from(zoneSum(earlier, hit.zone) < zoneSum(before, hit.zone) ? earlier : before);
        hit.position = locate(cells, hit.baseline, detector.layout.zoneCells[hit.zone]);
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
        raw.fill(0); processor.cells.fill(0); detector.levels.fill(0); before.fill(0); earlier.fill(0);
        hitCount = 0;
      }
    };
  }

  return {
    ROWS: ROWS, COLS: COLS, CELLS: CELLS, FRAME: FRAME, ZONES: ZONES,
    MARKER: MARKER.slice(), ZONE_PADS: ZONE_PADS.slice(), DEFAULTS: Object.assign({}, DEFAULTS),
    RAW_INDEX: RAW_INDEX, ZONE_OF_CELL: ZONE_OF_CELL, ZONE_CELLS: ZONE_CELLS, LAYOUTS: LAYOUTS,
    thresholdFor: thresholdFor, velocityOf: velocityOf, encodeFrame: encodeFrame, channelOf: channelOf, locate: locate,
    createFrameReader: createFrameReader, createProcessor: createProcessor, createDetector: createDetector, createPipeline: createPipeline
  };
});
