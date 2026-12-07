'use strict';
// BeatSensor: bytes of the drum's serial stream -> frames -> processed cells -> hits.
// Frame positions of crossing points are written out here (column * 32 + 21 - row), not taken from
// the code under test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sensor = require('../drum-sensor.js');

const MARKER = [0xaa, 0x55, 0x03, 0x99];
const blank = () => new Uint8Array(1024);
/** Sets a patch of crossing points (row, column on the front of the mat) to `value`. */
function press(frame, row, column, value, rows = 3, columns = 3) {
  for (let y = row; y < row + rows; y += 1) for (let x = column; x < column + columns; x += 1) frame[x * 32 + 21 - y] = value;
  return frame;
}
/** Top-left cell of a 3 x 3 patch inside each of the eight zones. */
const SPOTS = [[2, 3], [2, 13], [2, 23], [9, 7], [9, 21], [18, 3], [18, 13], [18, 23]];
const pressZone = (frame, zone, value) => press(frame, SPOTS[zone][0], SPOTS[zone][1], value);
/** Frames as the drum sends them, one after the other, closed by the marker of the frame that would follow. */
function wire(frames) {
  const out = new Uint8Array(frames.length * 1028 + 4);
  frames.forEach((frame, index) => { out.set(MARKER, index * 1028); out.set(frame, index * 1028 + 4); });
  out.set(MARKER, frames.length * 1028);
  return out;
}
/** Feeds `bytes` in chunks of the given sizes (repeated), returns copies of the frames delivered. */
function read(reader, bytes, sizes, time = 0) {
  const frames = [];
  for (let offset = 0, index = 0; offset < bytes.length; index += 1) {
    const size = sizes[index % sizes.length];
    reader.push(bytes.subarray(offset, offset + size), time, (frame, at) => frames.push({ data: Uint8Array.from(frame), at }));
    offset += size;
  }
  return frames;
}
const numbered = (count) => Array.from({ length: count }, (_, index) => blank().fill(index + 1));
const same = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);
/** Runs frames through a detector, 10 ms apart, with the noise floor of the settings. */
function detect(frames, settings = {}, start = 0) {
  const processor = sensor.createProcessor(settings);
  const detector = settings.detector || sensor.createDetector(settings);
  const hits = [];
  frames.forEach((frame, index) => hits.push(...detector.process(processor.apply(frame), start + index * 10)));
  return hits;
}

test('the surface: 704 crossing points in a 1024-byte frame, eight zones', () => {
  assert.equal(sensor.CELLS, 704);
  // corners of the front view: channels 22, 1014 (top) and 1, 993 (bottom), counted from one
  assert.deepEqual([sensor.RAW_INDEX[0], sensor.RAW_INDEX[31], sensor.RAW_INDEX[21 * 32], sensor.RAW_INDEX[21 * 32 + 31]], [21, 1013, 0, 992]);
  assert.equal(new Set(sensor.RAW_INDEX).size, 704);
  assert.ok(Array.from(sensor.RAW_INDEX).every((index) => index % 32 <= 21));
  assert.deepEqual(sensor.ZONE_CELLS.map((cells) => cells.length), [24, 24, 24, 88, 88, 26, 29, 26]);
  assert.equal(Array.from(sensor.ZONE_OF_CELL).filter((zone) => zone >= 0).length, 329);
  SPOTS.forEach(([row, column], zone) => assert.equal(sensor.ZONE_OF_CELL[(row + 1) * 32 + column + 1], zone));
  // Player's rows, read from left to right. Each row is mirrored on the sensor face.
  const playerZones = [2, 1, 0, 4, 3, 7, 6, 5];
  assert.deepEqual(playerZones.map((zone) => sensor.ZONE_PADS[zone]),
    ['hat', 'crash', 'ride', 'tomHi', 'tomMid', 'snare', 'kick', 'tomLo']);
});

test('complete frames come out whole, however the bytes are cut into chunks', () => {
  const frames = numbered(7);
  for (const sizes of [[1], [31, 1], [127], [1028], [1030, 5], [5000], [16384], [70000]]) {
    const reader = sensor.createFrameReader();
    const got = read(reader, wire(frames), sizes);
    assert.equal(got.length, 7, `chunks of ${sizes}`);
    got.forEach((frame, index) => assert.ok(same(frame.data, frames[index]), `frame ${index} with chunks of ${sizes}`));
    assert.deepEqual(reader.stats, { bytes: 7 * 1028 + 4, frames: 7, bad: 0, dropped: 0 });
  }
});

test('a frame that lost or gained bytes is thrown away, and the ones around it are untouched', () => {
  const frames = numbered(6);
  const stream = wire(frames);
  for (const [name, change] of [
    ['one byte lost', (bytes) => [...bytes.slice(0, 2 * 1028 + 500), ...bytes.slice(2 * 1028 + 501)]],
    ['64 bytes lost', (bytes) => [...bytes.slice(0, 2 * 1028 + 500), ...bytes.slice(2 * 1028 + 564)]],
    ['the first data byte lost', (bytes) => [...bytes.slice(0, 2 * 1028 + 4), ...bytes.slice(2 * 1028 + 5)]],
    ['three extra bytes', (bytes) => [...bytes.slice(0, 2 * 1028 + 500), 9, 9, 9, ...bytes.slice(2 * 1028 + 500)]],
    ['half a marker lost', (bytes) => [...bytes.slice(0, 2 * 1028), ...bytes.slice(2 * 1028 + 2)]],
  ]) {
    const reader = sensor.createFrameReader();
    const got = read(reader, Uint8Array.from(change(Array.from(stream))), [200]);
    const kept = name === 'half a marker lost' ? [0, 3, 4, 5] : [0, 1, 3, 4, 5];   // without its marker frame 3 takes the one before it along
    assert.deepEqual(got.map((frame) => frame.data[0]), kept.map((index) => index + 1), name);
    got.forEach((frame) => assert.ok(frame.data.every((value) => value === frame.data[0]), `${name}: a frame was delivered out of place`));
    assert.equal(reader.stats.bad, 1, name);
    assert.ok(reader.stats.dropped > 0, name);
  }
});

test('the marker bytes inside the pressure data do not cut a frame, and a stream joined half-way is picked up', () => {
  const frames = numbered(4);
  frames[1].set(MARKER, 300);
  frames[1].set(MARKER, 1020);
  frames[2].set(MARKER, 0);
  const reader = sensor.createFrameReader();
  const got = read(reader, wire(frames), [97]);
  assert.equal(got.length, 4);
  got.forEach((frame, index) => assert.ok(same(frame.data, frames[index])));
  assert.equal(reader.stats.bad, 0);

  // joined in the middle of a frame whose tail contains the marker bytes
  const joined = sensor.createFrameReader();
  const tail = wire(frames).subarray(1028 + 200);
  const later = read(joined, tail, [64]);
  assert.equal(later.length, 2);
  assert.ok(same(later[0].data, frames[2]) && same(later[1].data, frames[3]));
  // the two marker patterns in the tail were tried and rejected; nothing wrong was delivered
  assert.equal(joined.stats.bad, 2);
});

test('the last frame waits for the marker of the next one; with strict off it does not, and damage gets through', () => {
  const frames = numbered(3);
  const all = wire(frames);
  const strict = sensor.createFrameReader();
  assert.equal(read(strict, all.subarray(0, 3 * 1028), [500]).length, 2);
  assert.equal(read(strict, all.subarray(3 * 1028), [4]).length, 1);

  const loose = sensor.createFrameReader({ strict: false });
  assert.equal(loose.strict, false);
  assert.equal(read(loose, all.subarray(0, 3 * 1028), [500]).length, 3);

  // one byte lost in the second frame: taken as it comes, the rest of that frame is out of place
  const lossy = Uint8Array.from([...all.slice(0, 1028 + 100), ...all.slice(1028 + 101)]);
  const taken = read(sensor.createFrameReader({ strict: false }), lossy, [333]);
  assert.equal(taken[1].data[0], 2);
  assert.notEqual(taken[1].data[1023], 2, 'the frame that lost a byte should end with bytes of the next one');
  const kept = read(sensor.createFrameReader(), lossy, [333]);
  assert.deepEqual(kept.map((frame) => frame.data[0]), [1, 3]);

  // switching while running
  const reader = sensor.createFrameReader({ strict: false });
  reader.configure({ strict: true });
  assert.equal(reader.strict, true);
  assert.deepEqual(read(reader, lossy, [333]).map((frame) => frame.data[0]), [1, 3]);
});

test('a frame is timed by its last byte, not by when the chunk was read', () => {
  const stream = wire(numbered(3));                    // 3088 bytes, read in one go at t = 1000
  const reader = sensor.createFrameReader({ msPerByte: 0.01 });
  const got = read(reader, stream, [stream.length], 1000);
  const expected = [1000 - (3088 - 1028) * 0.01, 1000 - (3088 - 2056) * 0.01, 1000 - 4 * 0.01];
  got.forEach((frame, index) => assert.ok(Math.abs(frame.at - expected[index]) < 1e-9, `frame ${index}: ${frame.at}`));
  // a chunk larger than the reader's own buffer is timed the same way
  const long = wire(numbered(40));
  const times = read(sensor.createFrameReader({ msPerByte: 0.01 }), long, [long.length], 5000).map((frame) => frame.at);
  times.forEach((at, index) => assert.ok(Math.abs(at - (5000 - (long.length - (index + 1) * 1028) * 0.01)) < 1e-9, `frame ${index}`));
  // without a rate the time is passed on as it is
  assert.deepEqual(read(sensor.createFrameReader(), stream, [stream.length], 77).map((frame) => frame.at), [77, 77, 77]);
  // reset forgets the unfinished frame and the counters
  reader.push(stream.subarray(0, 700), 0, () => assert.fail('no frame expected'));
  reader.reset();
  assert.deepEqual(reader.stats, { bytes: 0, frames: 0, bad: 0, dropped: 0 });
  assert.equal(read(reader, stream, [stream.length]).length, 3);
});

test('the noise floor is taken off every reading of the mat', () => {
  const frame = blank().fill(20);
  frame[5 * 32 + 21 - 3] = 200;                         // row 3, column 5
  for (const [floor, left, pressed] of [[0, 20, 200], [8, 12, 192], [20, 0, 180], [60, 0, 140], [255, 0, 0]]) {
    const cells = sensor.createProcessor({ noiseFloor: floor }).apply(frame);
    assert.equal(cells.length, 704);
    assert.equal(cells[3 * 32 + 5], pressed, `floor ${floor}`);
    assert.ok(Array.from(cells).every((value, cell) => cell === 3 * 32 + 5 || value === left), `floor ${floor}`);
  }
  const processor = sensor.createProcessor();
  assert.equal(processor.noiseFloor, 8);
  for (const [given, used] of [[-5, 0], [300, 255], [12.6, 13], [NaN, 13], ['7', 13]]) {
    processor.configure({ noiseFloor: given });
    assert.equal(processor.noiseFloor, used, `given ${given}`);
  }
});

test('each of the eight zones reports its own drum, once for one strike', () => {
  for (let zone = 0; zone < 8; zone += 1) {
    const hits = detect([blank(), blank(), pressZone(blank(), zone, 200)]);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].zone, zone);
    assert.equal(hits[0].pad, sensor.ZONE_PADS[zone]);
    assert.equal(hits[0].rise, 9 * (200 - 8));
    assert.equal(hits[0].time, 20);
  }
  const strike = pressZone(blank(), 0, 180);
  const louder = pressZone(blank(), 0, 240);
  const hits = detect([blank(), blank(), blank(), strike, louder, strike, blank(), blank()]);
  assert.deepEqual(hits.map((hit) => [hit.pad, hit.time, hit.rise]), [['ride', 30, 9 * (180 - 8)]]);
  const soft = detect([blank(), blank(), pressZone(blank(), 4, 60)])[0];
  const hard = detect([blank(), blank(), pressZone(blank(), 4, 250)])[0];
  assert.ok(hard.velocity > soft.velocity && soft.velocity >= 0.05 && hard.velocity <= 1);
});

test('a load that rests on the mat or grows slowly is not a strike, a strike on top of it is', () => {
  assert.equal(detect(Array.from({ length: 6 }, () => press(blank(), 2, 2, 200, 3, 8))).length, 0);
  assert.equal(detect(Array.from({ length: 40 }, (_, index) => pressZone(blank(), 5, (index + 1) * 5))).length, 0);
  const resting = press(blank(), 2, 2, 120, 3, 8);
  const struck = pressZone(Uint8Array.from(resting), 3, 220);
  assert.deepEqual(detect([resting, resting, resting, struck]).map((hit) => [hit.zone, hit.rise]), [[3, 9 * (220 - 8)]]);
  // pressure outside the zones is not looked at
  const between = press(press(press(blank(), 0, 0, 255, 2, 32), 5, 0, 255, 1, 32), 21, 0, 255, 1, 32);
  for (let index = 0; index < 1024; index += 1) if (index % 32 > 21) between[index] = 255;
  assert.equal(detect([blank(), blank(), between, blank(), between]).length, 0);
});

test('retrigger time, strikes together, spill-over and sensitivity', () => {
  const strike = pressZone(blank(), 1, 200);
  // 10 ms frames: strike, release, again 20 ms later (inside 55 ms), then 80 ms later
  const repeated = detect([blank(), blank(), strike, blank(), strike, blank(), blank(), blank(), blank(), blank(), strike]);
  assert.deepEqual(repeated.map((hit) => hit.time), [20, 100]);
  assert.deepEqual(detect([blank(), blank(), strike, blank(), strike], { retriggerMs: 20 }).map((hit) => hit.time), [20, 40]);

  const both = pressZone(pressZone(blank(), 0, 200), 7, 170);
  assert.deepEqual(detect([blank(), blank(), both]).map((hit) => hit.pad).sort(), ['ride', 'snare']);

  // a strike on the left middle zone, a faint rise in the right one: in the same frame, and one frame later
  const hard = press(blank(), 8, 6, 230, 4, 4);
  assert.deepEqual(detect([blank(), blank(), press(Uint8Array.from(hard), 9, 20, 45)]).map((hit) => hit.zone), [3]);
  const early = press(blank(), 8, 6, 110, 4, 4);
  const late = press(press(blank(), 8, 6, 230, 4, 4), 9, 20, 60);
  assert.deepEqual(detect([blank(), blank(), early, late]).map((hit) => hit.zone), [3]);

  const light = pressZone(blank(), 6, 30);
  assert.equal(detect([blank(), blank(), light], { sensitivity: 0 }).length, 0);
  assert.equal(detect([blank(), blank(), light], { sensitivity: 1 }).length, 1);
  assert.deepEqual([sensor.thresholdFor(0), sensor.thresholdFor(0.6), sensor.thresholdFor(1)], [500, 236, 60]);

  // hum that flickers between 12 and 30 looks like strikes until the noise floor is above it
  const low = blank().fill(12);
  const high = blank().fill(30);
  const flicker = [low, low, high, low, low, low, low, low, low, high];
  assert.ok(detect(flicker).length > 0);
  assert.equal(detect(flicker, { noiseFloor: 30 }).length, 0);

  // a new connection needs two frames again
  const detector = sensor.createDetector();
  detect([blank(), blank(), blank()], { detector });
  detector.reset();
  assert.equal(detect([pressZone(blank(), 0, 200)], { detector }, 1000).length, 0);
});

test('a strike that is handed over late is still one strike', () => {
  // the reader stalled for 70 ms after the first frame of a strike: the rest of it comes with later times
  const strike = pressZone(blank(), 0, 200);
  const run = (frames, times, settings) => {
    const processor = sensor.createProcessor();
    const detector = sensor.createDetector(settings);
    const hits = [];
    frames.forEach((frame, index) => hits.push(...detector.process(processor.apply(frame), times[index])));
    return hits.map((hit) => hit.time);
  };
  const stalled = [[blank(), blank(), strike, strike, strike, blank(), blank()], [0, 10, 20, 90, 100, 110, 120]];
  assert.deepEqual(run(...stalled, { frameMs: 10.28 }), [20]);
  assert.deepEqual(run(...stalled, {}), [20, 90], 'by the clock alone the late frames are a second strike');
  // two strikes that really are 80 ms apart stay two, and one after 30 ms stays none
  const twice = [blank(), blank(), strike, blank(), strike, blank(), blank(), blank(), blank(), blank(), strike];
  assert.deepEqual(run(twice, twice.map((_, index) => index * 10), { frameMs: 10.28 }), [20, 100]);
  // a slow link has long frames: one frame is already more than the quiet time
  assert.deepEqual(run([blank(), blank(), strike, blank(), strike], [0, 89, 178, 267, 356], { frameMs: 89.2 }), [178, 356]);
  // spill-over that is handed over late is still judged against the strike it belongs to
  const early = press(blank(), 8, 6, 110, 4, 4);
  const late = press(press(blank(), 8, 6, 230, 4, 4), 9, 20, 60);
  assert.deepEqual(run([blank(), blank(), early, late], [0, 10, 20, 95], { frameMs: 10.28 }), [20]);
  // the pipeline tells the detector how long a frame is
  const hits = [];
  const pipeline = sensor.createPipeline({ msPerByte: 0.01, onHit: (hit) => hits.push(hit.pad) });
  const stream = wire(stalled[0]);
  pipeline.push(stream.subarray(0, 3 * 1028 + 4), 31);          // up to the first frame of the strike
  pipeline.push(stream.subarray(3 * 1028 + 4, 4 * 1028 + 4), 120);  // the next frame, 80 ms late
  pipeline.push(stream.subarray(4 * 1028 + 4), 150);
  assert.deepEqual(hits, ['ride']);
});

test('where the pressure is: the centre of what a strike added, inside its zone', () => {
  // hardware channels of the four corners, counted from one
  assert.deepEqual([sensor.channelOf(0), sensor.channelOf(31), sensor.channelOf(21 * 32), sensor.channelOf(21 * 32 + 31)], [22, 1014, 1, 993]);
  const processor = sensor.createProcessor({ noiseFloor: 0 });
  const cellsOf = (frame) => Uint8Array.from(processor.apply(frame));
  assert.equal(sensor.locate(cellsOf(blank())), null);

  // an even 3 x 3 press: its middle
  let at = sensor.locate(cellsOf(press(blank(), 9, 7, 200)));
  assert.deepEqual([at.row, at.column, at.points, at.total, at.peak], [10, 8, 9, 1800, 200]);
  assert.deepEqual([at.peakRow, at.peakColumn, at.peakCell], [9, 7, 9 * 32 + 7]);
  // a lopsided one leans towards its heavy side
  const lopsided = blank();
  [[18, 13, 60], [19, 12, 60], [19, 13, 240], [19, 14, 120], [20, 13, 60]].forEach(([row, column, value]) => { lopsided[column * 32 + 21 - row] = value; });
  at = sensor.locate(cellsOf(lopsided));
  assert.equal(at.row, 19);
  assert.ok(Math.abs(at.column - (12 * 60 + 13 * 360 + 14 * 120) / 540) < 1e-9, `column ${at.column}`);
  assert.deepEqual([at.peakRow, at.peakColumn, at.peak, at.points], [19, 13, 240, 5]);

  // something already rests on the ride zone; the strike lands further along the same zone
  const resting = press(blank(), 2, 2, 150, 3, 3);
  const struck = press(Uint8Array.from(resting), 3, 7, 200, 2, 2);
  const whole = sensor.locate(cellsOf(struck));
  assert.ok(whole.column < 5.5, `taken as a whole, the centre is pulled towards the load: ${whole.column}`);
  const added = sensor.locate(cellsOf(struck), cellsOf(resting));
  assert.deepEqual([added.row, added.column, added.points, added.peak], [3.5, 7.5, 4, 200]);
  // only some cells: the mid tom zone does not see what is pressed in the kick zone
  const two = press(press(blank(), 9, 7, 200), 18, 13, 250);
  at = sensor.locate(cellsOf(two), null, sensor.ZONE_CELLS[3]);
  assert.deepEqual([at.row, at.column, at.points], [10, 8, 9]);

  // a hit from the pipeline says where it landed, measured against the mat as it was before
  const hits = [];
  const pipeline = sensor.createPipeline({ onHit: (hit) => hits.push(hit) });
  pipeline.push(wire([resting, resting, resting, struck, struck, resting, blank(), blank()]), 0);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].pad, 'ride');
  assert.equal(hits[0].rise, 4 * (200 - 8));
  assert.deepEqual([hits[0].position.row, hits[0].position.column, hits[0].position.points, hits[0].position.peak], [3.5, 7.5, 4, 192]);
  assert.deepEqual([hits[0].position.peakRow, hits[0].position.peakColumn], [3, 7]);
  // the mat before the strike is the hit's own copy: the load is in it, later frames do not change it
  assert.equal(hits[0].baseline.length, 704);
  assert.deepEqual([hits[0].baseline[2 * 32 + 2], hits[0].baseline[3 * 32 + 7]], [150 - 8, 0]);
  // two zones struck in the same frame are each placed in their own zone
  const both = [];
  const second = sensor.createPipeline({ onHit: (hit) => both.push(hit) });
  second.push(wire([blank(), blank(), two, blank()]), 0);
  assert.deepEqual(both.map((hit) => [hit.pad, hit.position.row, hit.position.column]), [['tomMid', 10, 8], ['kick', 19, 14]]);
});

test('the pipeline joins the three and counts', () => {
  const hits = [];
  let framesSeen = 0;
  const pipeline = sensor.createPipeline({ msPerByte: 0.01, onHit: (hit) => hits.push(hit), onFrame: () => { framesSeen += 1; } });
  const hum = () => blank().fill(6);
  const frames = [hum(), hum(), hum(), pressZone(hum(), 6, 210), hum(), hum()];
  const stream = wire(frames);
  // every chunk is read when its last byte is in: 100 bytes per millisecond
  for (let offset = 0; offset < stream.length; offset += 250) pipeline.push(stream.subarray(offset, offset + 250), 1000 + Math.min(stream.length, offset + 250) * 0.01);
  assert.equal(framesSeen, 6);
  assert.deepEqual(hits.map((hit) => hit.pad), ['kick']);
  assert.equal(hits[0].rise, 9 * (210 - 8));
  // the strike is the fourth frame: its last byte is byte 4112 of the stream, whichever chunk it came in
  assert.ok(Math.abs(hits[0].time - (1000 + 4112 * 0.01)) < 1e-6, `hit timed at ${hits[0].time}`);
  assert.deepEqual(pipeline.stats, { bytes: stream.length, frames: 6, bad: 0, dropped: 0, hits: 1 });
  assert.equal(pipeline.raw[0], 6);
  assert.equal(pipeline.cells[0], 0);
  assert.equal(pipeline.threshold, 236);
  assert.equal(pipeline.fullScale, 236 * 12);

  // settings can change while it runs: with the floor at 0 the hum shows in the cells and in the levels
  pipeline.configure({ noiseFloor: 0, sensitivity: 1 });
  pipeline.push(wire([hum()]).subarray(4), 2000);          // the marker in front of this frame is already in
  assert.equal(pipeline.cells[0], 6);
  assert.deepEqual(Array.from(pipeline.levels), [24, 24, 24, 88, 88, 26, 29, 26].map((count) => count * 6));
  assert.equal(pipeline.threshold, 60);
  pipeline.reset();
  assert.deepEqual(pipeline.stats, { bytes: 0, frames: 0, bad: 0, dropped: 0, hits: 0 });
  assert.ok(pipeline.raw.every((value) => value === 0) && Array.from(pipeline.levels).every((value) => value === 0));
});

// 1.2 s of the real drum (CH340 on a PC, 1 000 000 baud, 2026-11-17), nobody playing: 120 frames
// and the marker of the 121st. Something rests on the left edge of the mat (readings up to 160).
const REAL = fs.readFileSync(path.join(__dirname, 'fixtures', 'drum-pc-idle.bin'));

test('the real drum: every frame of the capture is complete, and a mat at rest plays nothing', () => {
  const hits = [];
  const pipeline = sensor.createPipeline({ msPerByte: 0.01, onHit: (hit) => hits.push(hit) });
  for (let offset = 0; offset < REAL.length; offset += 31) pipeline.push(REAL.subarray(offset, offset + 31), offset * 0.01);
  assert.deepEqual(pipeline.stats, { bytes: 123364, frames: 120, bad: 0, dropped: 0, hits: 0 });
  // the resting load: row 4, column 4 of the front view reads about 150, most of the mat reads nothing
  const frames = read(sensor.createFrameReader(), REAL, [4096]).map((frame) => frame.data);
  const readings = frames.map((frame) => frame[4 * 32 + 21 - 4]);
  assert.ok(Math.min(...readings) > 100 && Math.max(...readings) < 200, `row 4 column 4 read ${Math.min(...readings)}–${Math.max(...readings)}`);
  const quiet = Array.from(sensor.RAW_INDEX).filter((index) => frames.every((frame) => frame[index] === 0)).length;
  assert.ok(quiet > 600, `${quiet} of 704 points read nothing`);
});

test('the real drum with bytes lost on the way: complete frames only keeps the picture and the hits clean', () => {
  const originals = new Set(read(sensor.createFrameReader(), REAL, [4096]).map((frame) => Buffer.from(frame.data).toString('latin1')));
  assert.equal(originals.size, 120);
  // 48 bytes vanish from every fifth frame, at a different place each time (the last frame stays whole)
  const parts = [];
  for (let index = 0; index < 120; index += 1) {
    const frame = REAL.subarray(index * 1028, (index + 1) * 1028);
    if (index % 5 === 3) {
      const cut = 20 + (index * 37) % 900;
      parts.push(frame.subarray(0, cut), frame.subarray(cut + 48));
    } else parts.push(frame);
  }
  parts.push(REAL.subarray(120 * 1028));
  const lossy = Buffer.concat(parts);
  assert.equal(lossy.length, REAL.length - 24 * 48);

  const run = (strict) => {
    const reader = sensor.createFrameReader({ strict });
    const frames = read(reader, lossy, [128]);
    const foreign = frames.filter((frame) => !originals.has(Buffer.from(frame.data).toString('latin1'))).length;
    // the largest jump of a zone against the lower of its two previous frames, as the detector sees it
    const processor = sensor.createProcessor();
    const detector = sensor.createDetector();
    let hits = 0;
    frames.forEach((frame, index) => { hits += detector.process(processor.apply(frame.data), index * 10).length; });
    return { delivered: frames.length, foreign, bad: reader.stats.bad, hits };
  };
  const strict = run(true);
  assert.deepEqual(strict, { delivered: 96, foreign: 0, bad: 24, hits: 0 });
  const loose = run(false);
  assert.ok(loose.foreign >= 20, `taken as they come, ${loose.foreign} frames should be out of place`);
  assert.ok(loose.hits > 0, 'out-of-place frames should look like strikes');
});
