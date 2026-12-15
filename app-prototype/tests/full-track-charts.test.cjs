'use strict';
// The shipped cue arrangements, expanded exactly as the app expands them, must stay playable.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createSongChart, beatIndex, startsBar, PADS } = require('../engine.js');
const charts = require('../full-track-charts.js');

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'full-tracks-data.js'), 'utf8'), sandbox);
// Copied into this realm, so that node:assert compares plain arrays and objects.
const catalog = JSON.parse(JSON.stringify(sandbox.window.BeatFullTrackCatalog));
const expand = (id, difficulty) => createSongChart(charts[id], { difficulty, duration: catalog.find(t => t.id === id).duration });

// What differs from song to song. The two open-licence songs keep time on a cymbal throughout and
// have many short sections; the internal demo songs follow the drum parts of their recordings, which
// keep time on the hi-hat most of the way and leave whole sections without drums.
const SONGS = {
  funkorama: { crashes: 9, hatBars: 20, rideBars: 20, backBeat: true },
  carefree: { crashes: 9, hatBars: 20, rideBars: 20, backBeat: true },
  tianwailaiwu: { crashes: 5, hatBars: 20, rideBars: 10, backBeat: false },
  'tme-wozhende': { crashes: 9, hatBars: 40, rideBars: 12, backBeat: false },
  'tme-nanhai': { crashes: 10, hatBars: 40, rideBars: 10, backBeat: false }
};

// Where a cue is in the music: bar (from 1) and beats into that bar, on an even grid or a tempo map.
function placer(chart) {
  const starts = [];
  const beats = Math.ceil(beatIndex(chart, chart.duration)) + 1;
  for (let i = 0; i <= beats; i += 1) if (startsBar(chart, i)) starts.push(i);
  return time => {
    const index = beatIndex(chart, time);
    let bar = 0;
    while (bar + 1 < starts.length && starts[bar + 1] <= Math.floor(index + 1e-6)) bar += 1;
    return { bar: bar + 1, position: index - starts[bar] };
  };
}
const whole = value => Math.abs(value - Math.round(value)) < 1e-4;

// Counts the MPEG-1 Layer III frames of a file: the number the app needs to stay aligned after a pause.
function scanMp3(file) {
  const b = fs.readFileSync(file);
  let pos = 0;
  if (b.toString('latin1', 0, 3) === 'ID3') pos = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
  const bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const rates = [44100, 48000, 32000, 0];
  let frames = 0, sampleRate = 0, tagged = false;
  while (pos + 4 <= b.length) {
    const h = b.readUInt32BE(pos);
    if ((h >>> 21) !== 0x7ff || ((h >>> 19) & 3) !== 3 || ((h >>> 17) & 3) !== 1) break;      // MPEG-1 Layer III only
    const bitrate = bitrates[(h >>> 12) & 15] * 1000, rate = rates[(h >>> 10) & 3];
    if (!bitrate || !rate) break;
    if (!frames) {
      sampleRate = rate;
      const side = ((h >>> 6) & 3) === 3 ? 17 : 32;
      const tag = b.toString('latin1', pos + 4 + side, pos + 8 + side);
      tagged = tag === 'Xing' || tag === 'Info';
    }
    frames += 1;
    pos += Math.floor(144 * bitrate / rate) + ((h >>> 9) & 1);
  }
  // The gapless note iTunes writes; Chromium trims the start of the timeline by the delay it declares.
  const note = b.toString('latin1', 0, Math.min(b.length, 300000)).match(/iTunSMPB\0 [0-9A-F]{8} ([0-9A-F]{8}) /);
  return { frames, sampleRate, tagged, trailing: b.length - pos, declaredDelay: note ? parseInt(note[1], 16) : null };
}

test('every song has its own expectations here', () => {
  assert.deepEqual(Object.keys(SONGS).sort(), catalog.map(t => t.id).sort());
});

test('the frame count the catalog states for each MP3 is the one in the file', () => {
  for (const track of catalog) {
    const file = path.join(__dirname, '..', track.src);
    // The audio of an internal demo song is not in git; elsewhere there is nothing to check.
    if (track.internal && !fs.existsSync(file)) continue;
    const scan = scanMp3(file);
    assert.equal(scan.trailing, 0, `${track.id}: the scan reaches the end of the file`);
    // A file with a Xing/Info header would need a different alignment rule than the one in sync-player.js.
    assert.equal(scan.tagged, false, `${track.id}: no Xing/Info header`);
    // The rule also counts on the timeline starting 528 samples into the decoded audio.
    assert.equal(scan.declaredDelay, 528, `${track.id}: gapless note with a delay of 528 samples`);
    assert.deepEqual(track.mp3, { frames: scan.frames, sampleRate: scan.sampleRate });
    assert.equal(scan.sampleRate, 44100);
    // The browser trims the encoder delay, so the playable length is a little under frames x 1152 samples.
    const seconds = scan.frames * 1152 / scan.sampleRate;
    assert.ok(seconds > track.duration && seconds - track.duration < 1, `${track.id}: ${seconds} s of frames`);
  }
});

test('every bundled song has a chart whose tempo matches the catalog', () => {
  assert.deepEqual(Object.keys(charts).sort(), catalog.map(t => t.id).sort());
  for (const track of catalog) {
    const spec = charts[track.id];
    assert.equal(spec.bpm, track.bpm);
    assert.equal(spec.beatsPerBar, 4);
    assert.ok(spec.downbeat >= 0 && spec.downbeat < 60 / spec.bpm, 'bar 1 starts within the first beat of the file');
    assert.ok(spec.lastEvent < track.duration, 'the music ends before the file does');
    for (const plan of [spec.easy, spec.normal]) {
      for (const row of plan) for (const name of row.slice(2)) assert.ok(Array.isArray(spec.patterns[name]), `pattern ${name} exists`);
    }
  }
});

test('cues are sorted, unique, inside the music and leave time to get ready', () => {
  for (const track of catalog) for (const difficulty of ['easy', 'normal']) {
    const chart = expand(track.id, difficulty);
    const { notes, duration, gridOffset } = chart;
    assert.ok(notes.length > 150, `${track.id} ${difficulty}: ${notes.length} cues`);
    assert.equal(duration, track.duration);
    assert.equal(gridOffset, charts[track.id].downbeat);
    assert.ok(notes[0].time >= 2.5, 'first cue leaves at least 2.5 s of intro');
    assert.ok(notes[notes.length - 1].time <= charts[track.id].lastEvent, 'no cue after the last musical event');
    const keys = new Set();
    notes.forEach((n, i) => {
      assert.ok(PADS.includes(n.pad));
      assert.ok(n.velocity > 0 && n.velocity <= 1);
      assert.equal(n.id, `n${i}`);
      if (i) assert.ok(n.time >= notes[i - 1].time);
      keys.add(`${n.pad}:${n.time}`);
      // every cue lies on the eighth-note grid of the recording
      assert.ok(whole(beatIndex(chart, n.time) * 2), `${track.id} cue at ${n.time} is off the grid`);
    });
    assert.equal(keys.size, notes.length);
  }
});

test('easy charts use quarter notes with one pad at a time; normal charts never ask for three pads at once', () => {
  for (const track of catalog) {
    const easy = expand(track.id, 'easy');
    const times = easy.notes.map(n => n.time);
    assert.equal(new Set(times).size, times.length, `${track.id} easy: one pad at a time`);
    for (const n of easy.notes) assert.ok(whole(beatIndex(easy, n.time)), `${track.id} easy cue at ${n.time} is not on a beat`);
    const normal = expand(track.id, 'normal');
    const together = new Map();
    normal.notes.forEach(n => together.set(n.time, (together.get(n.time) || 0) + 1));
    assert.ok(Math.max(...together.values()) <= 2, `${track.id} normal: at most two pads at once`);
    // density stays playable: no more than eight cues inside any one second
    normal.notes.forEach((n, i) => {
      let j = i; while (j < normal.notes.length && normal.notes[j].time < n.time + 1) j += 1;
      assert.ok(j - i <= 8, `${track.id} normal: ${j - i} cues in the second after ${n.time}`);
    });
    assert.ok(normal.notes.length > easy.notes.length);
  }
});

test('all eight pads have a part: normal charts use every one, easy charts add the crash and the three toms', () => {
  assert.deepEqual(PADS, ['kick', 'snare', 'hat', 'tomHi', 'tomMid', 'tomLo', 'crash', 'ride']);
  for (const track of catalog) {
    const used = difficulty => new Set(expand(track.id, difficulty).notes.map(n => n.pad));
    assert.deepEqual([...used('normal')].sort(), [...PADS].sort(), `${track.id} normal`);
    assert.deepEqual([...used('easy')].sort(), ['crash', 'kick', 'snare', 'tomHi', 'tomLo', 'tomMid'], `${track.id} easy`);
  }
});

test('a crash marks where a section begins and never comes with a third pad', () => {
  for (const track of catalog) for (const difficulty of ['easy', 'normal']) {
    const chart = expand(track.id, difficulty), place = placer(chart);
    const crashes = chart.notes.filter(n => n.pad === 'crash');
    assert.ok(crashes.length >= SONGS[track.id].crashes, `${track.id} ${difficulty}: ${crashes.length} crashes`);
    for (const crash of crashes) {
      assert.ok(Math.abs(place(crash.time).position) < 1e-4, `${track.id} ${difficulty}: crash at ${crash.time} is not on beat 1`);
      const together = chart.notes.filter(n => n.time === crash.time).map(n => n.pad).sort();
      assert.deepEqual(together, difficulty === 'easy' ? ['crash'] : ['crash', 'kick'], `${track.id} ${difficulty} at ${crash.time}`);
    }
  }
});

test('the time-keeping cymbal changes with the section: hi-hat and ride never share a bar', () => {
  for (const track of catalog) {
    const chart = expand(track.id, 'normal'), place = placer(chart);
    const bars = new Map();
    for (const n of chart.notes) {
      if (n.pad !== 'hat' && n.pad !== 'ride') continue;
      const bar = place(n.time).bar;
      bars.set(bar, (bars.get(bar) || new Set()).add(n.pad));
    }
    assert.ok([...bars.values()].every(pads => pads.size === 1), `${track.id}: a bar mixes hi-hat and ride`);
    const count = pad => [...bars.values()].filter(pads => pads.has(pad)).length;
    assert.ok(count('hat') >= SONGS[track.id].hatBars && count('ride') >= SONGS[track.id].rideBars, `${track.id}: ${count('hat')} hi-hat bars, ${count('ride')} ride bars`);
  }
});

test('the back-beat is where the recordings have it: snare on beats 2 and 4, never on 1', () => {
  for (const track of catalog.filter(t => SONGS[t.id].backBeat)) for (const difficulty of ['easy', 'normal']) {
    const chart = expand(track.id, difficulty), place = placer(chart);
    const onBeat = { 0: 0, 1: 0, 2: 0, 3: 0 };
    for (const n of chart.notes.filter(n => n.pad === 'snare')) {
      const position = place(n.time).position;
      if (whole(position)) onBeat[Math.round(position) % 4] += 1;
    }
    assert.equal(onBeat[0], 0, `${track.id} ${difficulty}: snare on beat 1`);
    assert.equal(onBeat[2], 0, `${track.id} ${difficulty}: snare on beat 3`);
    assert.ok(onBeat[1] > 50 && onBeat[3] > 50, `${track.id} ${difficulty}: ${JSON.stringify(onBeat)}`);
    const kicksOnOne = chart.notes.filter(n => n.pad === 'kick' && Math.abs(place(n.time).position) < 1e-4).length;
    assert.ok(kicksOnOne > 60, `${track.id} ${difficulty}: kick on beat 1 in ${kicksOnOne} bars`);
  }
});

test('Funkorama rests where the recording stops and Carefree ends on its final chord', () => {
  const beat = 60 / charts.funkorama.bpm, bar = n => charts.funkorama.downbeat + (n - 1) * 4 * beat;
  for (const difficulty of ['easy', 'normal']) {
    const { notes } = expand('funkorama', difficulty);
    // intro: nothing before the drums enter in bar 4
    assert.ok(notes.every(n => n.time >= bar(4) - 1e-6));
    // the four stop bars: no cue after beat 2
    for (const stop of [20, 36, 68, 84]) {
      const late = notes.filter(n => n.time > bar(stop) + 1.01 * beat && n.time < bar(stop + 1) - 1e-6);
      assert.deepEqual(late, [], `cue during the stop in bar ${stop}`);
    }
    // the quiet middle section (bars 49-51) keeps only the kick on beat 1
    const quiet = notes.filter(n => n.time >= bar(49) - 1e-6 && n.time < bar(52) - 1e-6);
    assert.deepEqual(quiet.map(n => n.pad), ['kick', 'kick', 'kick']);
  }
  for (const difficulty of ['easy', 'normal']) {
    const { notes } = expand('carefree', difficulty);
    const last = notes[notes.length - 1];
    assert.ok(Math.abs(last.time - (charts.carefree.downbeat + 80 * 4 * 60 / charts.carefree.bpm)) < 1e-4, 'last cue on beat 1 of bar 81');
  }
});

test('天外来物 follows its recording: the tempo map, the verse and chorus figures, the rests', () => {
  const spec = charts.tianwailaiwu;
  // Bar starts worked out by hand from the tempo map: a bar is 240 / bpm seconds, a half bar half that.
  const verse = 240 / 68, chorus = 240 / 67.7;
  const starts = { 2: spec.downbeat + verse, 23: spec.downbeat + 22 * verse };
  starts[33] = starts[23] + 10 * chorus;
  starts[46] = starts[33] + 13 * verse;
  starts[47] = starts[46] + verse / 2;
  starts[68] = starts[47] + 21 * chorus;
  starts[69] = starts[68] + chorus / 2;
  starts[72] = starts[69] + 2 * verse + 240 / 67.14;
  for (const difficulty of ['easy', 'normal']) {
    const chart = expand('tianwailaiwu', difficulty), place = placer(chart);
    const inBar = bar => chart.notes.filter(n => place(n.time).bar === bar).map(n => [n.pad, Number(place(n.time).position.toFixed(3))]);
    const drums = bar => inBar(bar).filter(([pad]) => pad === 'kick' || pad === 'snare');
    for (const [bar, start] of Object.entries(starts)) {
      assert.ok(Math.abs(chart.beatTimes[chart.barBeats[bar - 1]] - start) < 1e-5, `bar ${bar} starts at ${start}`);
    }
    // nothing in the intro bar; the two half bars have two beats and no cue
    assert.deepEqual(inBar(1), []);
    for (const bar of [46, 68]) {
      assert.equal(chart.barBeats[bar] - chart.barBeats[bar - 1], 2, `bar ${bar} has two beats`);
      assert.deepEqual(inBar(bar), []);
    }
    // verse, first and last time: kick on 1, snare on 2 and 4, as recorded
    for (const bar of [2, 12, 20, 34, 70]) assert.deepEqual(drums(bar), [['kick', 0], ['snare', 1], ['snare', 3]], `verse bar ${bar}`);
    // chorus: kick on 1, snare on 2 and 4
    for (const bar of [24, 28, 59, 65]) {
      const has = (pad, at) => drums(bar).some(step => step[0] === pad && step[1] === at);
      assert.ok(has('kick', 0) && has('snare', 1) && has('snare', 3), `chorus bar ${bar}: ${JSON.stringify(drums(bar))}`);
    }
    // bridge: the recording has no drums there; the cues keep a kick on beats 1 and 3
    for (const bar of [48, 51, 54]) assert.deepEqual(inBar(bar), [['kick', 0], ['kick', 2]], `bridge bar ${bar}`);
    // the last cue is the closing kick on beat 1 of bar 72
    const last = chart.notes[chart.notes.length - 1];
    assert.deepEqual([last.pad, place(last.time).bar, Number(place(last.time).position.toFixed(3))], ['kick', 72, 0]);
  }
});

// One bar of a chart: [pad, beats into the bar] for every cue in it (+ 0 turns a rounded -0 into 0).
const beatsIn = (place, time) => Number(place(time).position.toFixed(3)) + 0;
function barOf(chart) {
  const place = placer(chart);
  return bar => chart.notes.filter(n => place(n.time).bar === bar).map(n => [n.pad, beatsIn(place, n.time)]);
}
const drumsOnly = steps => steps.filter(([pad]) => pad === 'kick' || pad === 'snare');

test('我真的受伤了 follows its recording: the groove, the verses, the back-beat section, the ending', () => {
  const spec = charts['tme-wozhende'];
  const bar = 240 / 78;
  for (const difficulty of ['easy', 'normal']) {
    const chart = expand('tme-wozhende', difficulty), inBar = barOf(chart);
    // an even grid: bar n starts (n - 1) bars after the downbeat
    for (const n of [8, 28, 60, 72]) {
      const first = chart.notes.find(note => note.time >= spec.downbeat + (n - 1) * bar - 1e-4);
      assert.ok(Math.abs(first.time - (spec.downbeat + (n - 1) * bar)) < 1e-4, `bar ${n} has a cue on beat 1`);
    }
    // nothing before the pickup in bar 7, nothing after the last hit in bar 72
    for (const n of [1, 3, 6, 73, 75]) assert.deepEqual(inBar(n), [], `bar ${n}`);
    // the groove: kick on 1, snare on 2 and 4; in the normal level also the recorded kick on "3 and"
    for (const n of [9, 22, 37, 48, 62]) {
      assert.deepEqual(drumsOnly(inBar(n)), difficulty === 'easy'
        ? [['kick', 0], ['snare', 1], ['snare', 3]]
        : [['kick', 0], ['snare', 1], ['kick', 2.5], ['snare', 3]], `groove bar ${n}`);
    }
    // the first verse is light: kick on 1, snare on 3
    for (const n of [12, 15, 18]) assert.deepEqual(drumsOnly(inBar(n)), [['kick', 0], ['snare', 2]], `verse bar ${n}`);
    // bars 29-34 have only the back-beat
    for (const n of [29, 32, 34]) assert.deepEqual(drumsOnly(inBar(n)), [['snare', 1], ['snare', 3]], `back-beat bar ${n}`);
    // the chorus and the instrumental section open with a crash
    for (const n of [8, 20, 28, 36, 44, 60]) assert.ok(inBar(n).some(([pad, at]) => pad === 'crash' && at === 0), `crash in bar ${n}`);
    // the last cue is the crash on beat 1 of bar 72, before the music fades out
    const last = chart.notes[chart.notes.length - 1], place = placer(chart);
    assert.deepEqual([last.pad, place(last.time).bar, beatsIn(place, last.time)], ['crash', 72, 0]);
  }
});

test('男孩 follows its recording: the tempo map, the five-beat bar, the free-time bars and the rests', () => {
  const spec = charts['tme-nanhai'];
  // Bar starts worked out by hand from the tempo map.
  const len = bpm => 240 / bpm;
  const starts = { 26: spec.downbeat + 25 * len(69.039) };
  starts[37] = starts[26] + 11 * len(69.047);
  starts[46] = starts[37] + 9 * len(69.529);
  starts[56] = starts[46] + 10 * len(69.574);
  starts[60] = starts[56] + 4 * len(71.252);
  starts[61] = starts[60] + 5 * 60 / 66.968;
  starts[66] = starts[61] + 5 * len(69.696);
  starts[72] = starts[66] + 6 * len(70.112);
  starts[77] = starts[72] + 5 * len(69.055);
  starts[88] = starts[77] + 6 * len(69.1) + 5 * len(69.092);
  for (const difficulty of ['easy', 'normal']) {
    const chart = expand('tme-nanhai', difficulty), inBar = barOf(chart);
    for (const [n, start] of Object.entries(starts)) {
      assert.ok(Math.abs(chart.beatTimes[chart.barBeats[n - 1]] - start) < 1e-5, `bar ${n} starts at ${start}`);
    }
    assert.equal(chart.barBeats[60] - chart.barBeats[59], 5, 'bar 60 has five beats');
    // the piano intro, the free-time bars 56-59, the silence of 73-75 and the fade-out after bar 88 have no cue
    for (const n of [1, 4, 56, 57, 58, 59, 73, 74, 75, 89, 92]) assert.deepEqual(inBar(n), [], `bar ${n}`);
    // the groove of the recording: kick on 1 and 3, snare on 2 and 4 (and in the normal level the kick on "3 and")
    for (const n of [28, 33, 40, 62, 83]) {
      assert.deepEqual(drumsOnly(inBar(n)), difficulty === 'easy'
        ? [['kick', 0], ['snare', 1], ['kick', 2], ['snare', 3]]
        : [['kick', 0], ['snare', 1], ['kick', 2], ['kick', 2.5], ['snare', 3]], `groove bar ${n}`);
    }
    // bars 46-49: the floor tom carries the time, no cymbal
    for (const n of [47, 48]) {
      const pads = new Set(inBar(n).map(([pad]) => pad));
      assert.ok(pads.has('tomLo') && !pads.has('hat') && !pads.has('ride'), `tom bar ${n}: ${[...pads]}`);
    }
    // a single accent ends bars 55 and 72; bar 60 leads in on its last beats
    for (const n of [55, 72]) assert.equal(inBar(n).filter(([, at]) => at > 0).length, 0, `one accent in bar ${n}`);
    assert.ok(inBar(60).length > 0 && inBar(60).every(([, at]) => at >= 3), `pickup in bar 60: ${JSON.stringify(inBar(60))}`);
    // the last cue is the crash on beat 1 of bar 88
    const last = chart.notes[chart.notes.length - 1], place = placer(chart);
    assert.deepEqual([last.pad, place(last.time).bar, beatsIn(place, last.time)], ['crash', 88, 0]);
  }
});
