/* BeatPiano: the mat's back side, eight keys from 1 (Do, middle C) to 1↑ (Do, an octave up).

   The keys, the piano songs and lessons, their charts (in the shape BeatEngine.createJudge and the game page
   already use) and the covers. No DOM, no sound: app.js draws, audio.js plays (BeatAudio#piano).

   Melodies are written in numbered notation, one token per note:
     1–7 the scale, 8 the high Do (1↑), 0 a rest, 1+3 two keys at once;
     a plain token lasts one beat, each _ halves it, a . adds half again, each - adds a beat.
   The songs are traditional or long out of copyright (see `origin`); arranged here to fit the eight keys. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatPiano = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // Ids are letters only: a recording's notes are kept by the account service under that rule.
  var KEYS = [
    { id: 'do', num: '1', solfa: 'Do', cn: '哆', key: 'A', digit: '1', midi: 60, color: '#ff5e7a' },
    { id: 're', num: '2', solfa: 'Re', cn: '来', key: 'S', digit: '2', midi: 62, color: '#ff9a4c' },
    { id: 'mi', num: '3', solfa: 'Mi', cn: '咪', key: 'D', digit: '3', midi: 64, color: '#ffd66b' },
    { id: 'fa', num: '4', solfa: 'Fa', cn: '发', key: 'F', digit: '4', midi: 65, color: '#7be07a' },
    { id: 'sol', num: '5', solfa: 'Sol', cn: '嗦', key: 'G', digit: '5', midi: 67, color: '#34e0c8' },
    { id: 'la', num: '6', solfa: 'La', cn: '啦', key: 'H', digit: '6', midi: 69, color: '#57a8ff' },
    { id: 'si', num: '7', solfa: 'Si', cn: '西', key: 'J', digit: '7', midi: 71, color: '#a78bfa' },
    { id: 'doHi', num: '1↑', solfa: 'Do', cn: '高音哆', key: 'K', digit: '8', midi: 72, color: '#ff6bd5' }
  ];
  var IDS = KEYS.map(function (k) { return k.id; });

  // Triads on the C major scale, as key numbers (1–8).
  var CHORDS = { C: [1, 3, 5], Dm: [2, 4, 6], Em: [3, 5, 7], F: [4, 6, 8], G: [5, 7, 2], Am: [6, 8, 3] };
  var CHORD_MIDI = { C: [48, 52, 55], Dm: [50, 53, 57], Em: [52, 55, 59], F: [53, 57, 60], G: [55, 59, 62], Am: [57, 60, 64] };

  var SONGS = [
    { id: 'piano-twinkle', title: '小星星', en: 'TWINKLE LITTLE STAR', genre: '儿歌', bpm: 90, level: 1,
      origin: '法国民谣，十八世纪', desc: '最熟悉的第一首，从 1 和 5 开始。',
      melody: '1 1 5 5 6 6 5- 4 4 3 3 2 2 1- 5 5 4 4 3 3 2- 5 5 4 4 3 3 2- 1 1 5 5 6 6 5- 4 4 3 3 2 2 1-',
      chords: 'C F:C F:C G:C C:F C:G C:F C:G C F:C F:C G:C' },
    { id: 'piano-ode', title: '欢乐颂', en: 'ODE TO JOY', genre: '古典', bpm: 100, level: 2,
      origin: '贝多芬《第九交响曲》，1824', desc: '一步一个音，走出最有名的旋律。',
      melody: '3 3 4 5 5 4 3 2 1 1 2 3 3. 2_ 2- 3 3 4 5 5 4 3 2 1 1 2 3 2. 1_ 1-',
      chords: 'C G C G C G C G:C' },
    { id: 'piano-lamb', title: '玛丽有只小羊羔', en: 'MARY HAD A LITTLE LAMB', genre: '儿歌', bpm: 100, level: 1,
      origin: '美国童谣，十九世纪', desc: '只用 1 到 5，轻轻松松弹完整首。',
      melody: '3. 2_ 1 2 3 3 3- 2 2 2- 3 5 5- 3. 2_ 1 2 3 3 3 3 2 2 3 2 1---',
      chords: 'C C G C C C G C' },
    { id: 'piano-bridge', title: '伦敦桥', en: 'LONDON BRIDGE', genre: '儿歌', bpm: 104, level: 2,
      origin: '英国童谣', desc: '上上下下，像在桥上走。',
      melody: '5. 6_ 5 4 3 4 5- 2 3 4- 3 4 5- 5. 6_ 5 4 3 4 5- 2- 5- 3 1--',
      chords: 'C C G C C C G C' },
    { id: 'piano-jingle', title: '铃儿响叮当', en: 'JINGLE BELLS', genre: '节日', bpm: 112, level: 3,
      origin: 'James Lord Pierpont，1857', desc: '连着三下的 3，敲出铃铛的节奏。',
      melody: '3 3 3- 3 3 3- 3 5 1. 2_ 3--- 4 4 4. 4_ 4 3 3 3_ 3_ 3 2 2 3 2- 5- 3 3 3- 3 3 3- 3 5 1. 2_ 3--- 4 4 4. 4_ 4 3 3 3_ 3_ 5 5 4 2 1---',
      chords: 'C C C C F C G G C C C C F C G C' },
    { id: 'piano-bee', title: '小蜜蜂', en: 'LIGHTLY ROW', genre: '儿歌', bpm: 108, level: 2,
      origin: '德国民谣《Hänschen klein》', desc: '嗡嗡嗡，五个音来回飞。',
      melody: '5 3 3- 4 2 2- 1 2 3 4 5 5 5- 5 3 3- 4 2 2- 1 3 5 5 3--- 2 2 2 2 2 3 4- 3 3 3 3 3 4 5- 5 3 3- 4 2 2- 1 3 5 5 1---',
      chords: 'C G C C C G C C G G C C C G C C' }
  ];
  SONGS.forEach(function (s) {
    s.piano = true; s.artist = s.origin; s.status = 'ready'; s.cover = s.id;
    s.bars = Math.round(beatsOf(s.melody) / 4);
  });

  var LESSONS = [
    { id: 'piano-three', title: 'Do Re Mi 三兄弟', desc: '只用前三个键，听清每个音的高低。', bpm: 72, icon: 'keys',
      melody: '1 2 3- 3 2 1- 1 2 3 2 1---', chords: 'C C C C' },
    { id: 'piano-five', title: '五指一路走', desc: '从 1 走到 5，再一步步走回来。', bpm: 76, icon: 'levels',
      melody: '1 2 3 4 5--- 5 4 3 2 1---', chords: 'C G G C' },
    { id: 'piano-scale', title: '爬上一个八度', desc: '八个键全用上：1 一直爬到 1↑。', bpm: 80, icon: 'arrow',
      melody: '1 2 3 4 5 6 7 8 8 7 6 5 4 3 2 1', chords: 'C G C C' },
    { id: 'piano-skip', title: '隔一个键跳', desc: '1 跳到 3，2 跳到 4，手指学会跨越。', bpm: 76, icon: 'wave',
      melody: '1 3 2 4 3 5 4 6 5 7 6 8 8 5 3 1', chords: 'C C:F G:C C' },
    { id: 'piano-chord', title: '两个键一起按', desc: '两个音同时落下，就是和声。', bpm: 70, icon: 'target',
      melody: '1+3- 3+5- 2+4- 4+6- 3+5- 5+8- 1+5---', chords: 'C Dm C C' },
    { id: 'piano-melody', title: '我的第一段旋律', desc: '把学会的音连起来，弹出小星星。', bpm: 84, icon: 'star',
      melody: '1 1 5 5 6 6 5- 4 4 3 3 2 2 1-', chords: 'C F:C F:C G:C' }
  ];
  LESSONS.forEach(function (l) { l.piano = true; l.cover = 'piano-lesson'; l.bars = Math.round(beatsOf(l.melody) / 4); });

  function parse(melody) {
    var events = [];
    var at = 0;
    String(melody || '').trim().split(/\s+/).forEach(function (token) {
      var m = /^([0-8](?:\+[1-8])*)(_*)(\.?)(-*)$/.exec(token);
      if (!m) return;
      var beats = Math.pow(0.5, m[2].length);
      if (m[3]) beats *= 1.5;
      beats += m[4].length;
      var keys = m[1] === '0' ? [] : m[1].split('+').map(function (n) { return Number(n) - 1; });
      if (keys.length) events.push({ keys: keys, start: at, beats: beats });
      at += beats;
    });
    return { events: events, beats: at };
  }
  function beatsOf(melody) { return parse(melody).beats; }

  // One chord per bar; "F:C" splits the bar in two halves.
  function chordPlan(text, bars) {
    var plan = [];
    String(text || '').trim().split(/\s+/).forEach(function (cell, bar) {
      var halves = cell.split(':');
      halves.forEach(function (name, half) {
        if (!CHORDS[name]) return;
        var len = 4 / halves.length;
        plan.push({ name: name, start: bar * 4 + half * len, beats: len });
      });
    });
    return plan.filter(function (c) { return c.start < bars * 4; });
  }

  // A second key under the melody on the first beat of a bar (进阶): a tone of the bar's chord below the
  // melody, or the nearest one above when the melody is already on 1.
  function harmony(melodyKey, chordName) {
    var tones = (CHORDS[chordName] || []).map(function (n) { return n - 1; }).filter(function (k) { return k !== melodyKey; });
    var below = tones.filter(function (k) { return k < melodyKey - 1; }).sort(function (a, b) { return b - a; });
    if (below.length) return below[0];
    var above = tones.filter(function (k) { return k > melodyKey + 1; }).sort(function (a, b) { return a - b; });
    return above.length ? above[0] : -1;
  }

  // item: a song or a lesson above. Returns { notes, duration, beat, beatsPerBar, backing } in seconds.
  function createChart(item, options) {
    options = options || {};
    var speed = Number(options.speed) || 1;
    var bpm = Math.max(40, Math.min(180, Math.round((item.bpm || 90) * speed)));
    var beat = 60 / bpm;
    var parsed = parse(item.melody);
    var bars = Math.ceil(parsed.beats / 4);
    var plan = chordPlan(item.chords, bars);
    var advanced = options.difficulty === 'normal' && !item.lesson;
    var notes = [];
    var seen = new Set();
    var round = function (t) { return Math.round(t * 1e6) / 1e6; };
    function add(index, start, beats, velocity) {
      var key = KEYS[index];
      if (!key) return;
      var time = round(start * beat);
      if (seen.has(key.id + ':' + time)) return;
      seen.add(key.id + ':' + time);
      notes.push({ pad: key.id, time: time, velocity: velocity, length: round(beats * beat), midi: key.midi });
    }
    parsed.events.forEach(function (e) {
      var strong = Math.abs(e.start % 4) < 1e-6;
      e.keys.forEach(function (k) { add(k, e.start, e.beats, strong ? 0.85 : 0.7); });
      if (advanced && strong && e.keys.length === 1) {
        var chord = plan.filter(function (c) { return c.start <= e.start + 1e-6; }).pop();
        var second = chord ? harmony(e.keys[0], chord.name) : -1;
        if (second >= 0) add(second, e.start, e.beats, 0.6);
      }
    });
    notes.sort(function (a, b) { return a.time - b.time || IDS.indexOf(a.pad) - IDS.indexOf(b.pad); });
    notes.forEach(function (n, i) { n.id = 'n' + i; });
    var backing = plan.map(function (c) { return { time: round(c.start * beat), length: round(c.beats * beat), midis: CHORD_MIDI[c.name] }; });
    return { notes: notes, duration: bars * 4 * beat, beat: beat, beatsPerBar: 4, backing: backing, bpm: bpm };
  }

  // ---- covers: drawn here as SVG, so the piano needs no image files ----
  var COVER = {
    'piano-twinkle': ['#1b1d5c', '#ffd66b', '★'], 'piano-ode': ['#3a1659', '#ff5e9c', '♫'],
    'piano-lamb': ['#0f3d3a', '#34e0a1', '♪'], 'piano-bridge': ['#47182a', '#ff9a4c', '♬'],
    'piano-jingle': ['#132a5c', '#57c7ff', '❄'], 'piano-bee': ['#3d300c', '#ffd66b', '♩'],
    'piano-lesson': ['#231848', '#a78bfa', '♪']
  };
  var coverCache = {};
  function cover(id) {
    if (coverCache[id]) return coverCache[id];
    var c = COVER[id] || COVER['piano-lesson'];
    var keys = KEYS.map(function (k, i) {
      var x = 14 + i * 21.5;
      return '<rect x="' + x + '" y="128" width="19" height="58" rx="3" fill="#f6f3ff"/>' +
        '<rect x="' + x + '" y="128" width="19" height="6" rx="2" fill="' + k.color + '"/>';
    }).join('');
    var blacks = [0, 1, 3, 4, 5].map(function (i) {
      return '<rect x="' + (27.5 + i * 21.5) + '" y="128" width="12" height="34" rx="2" fill="#141226"/>';
    }).join('');
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + c[0] + '"/><stop offset="1" stop-color="#0b0a14"/></linearGradient>' +
      '<radialGradient id="r" cx=".72" cy=".28" r=".6"><stop offset="0" stop-color="' + c[1] + '" stop-opacity=".55"/><stop offset="1" stop-color="' + c[1] + '" stop-opacity="0"/></radialGradient></defs>' +
      '<rect width="200" height="200" fill="url(#g)"/><rect width="200" height="200" fill="url(#r)"/>' +
      '<text x="142" y="92" font-size="62" text-anchor="middle" fill="' + c[1] + '" font-family="Segoe UI Symbol,Apple Symbols,sans-serif">' + c[2] + '</text>' +
      '<rect x="8" y="120" width="184" height="72" rx="8" fill="#0b0a14" opacity=".75"/>' + keys + blacks + '</svg>';
    coverCache[id] = 'data:image/svg+xml,' + encodeURIComponent(svg);
    return coverCache[id];
  }

  return {
    KEYS: KEYS, IDS: IDS, SONGS: SONGS, LESSONS: LESSONS,
    parse: parse, createChart: createChart, cover: cover,
    isKey: function (id) { return IDS.indexOf(id) !== -1; },
    keyOf: function (id) { return KEYS[IDS.indexOf(id)] || null; }
  };
});
