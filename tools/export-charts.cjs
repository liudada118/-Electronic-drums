'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const vm = require('vm');

const REPO = path.resolve(__dirname, '..');
const BeatEngine = require(path.join(REPO, 'app-prototype', 'engine.js'));
const BeatFullTrackCharts = require(path.join(REPO, 'app-prototype', 'full-track-charts.js'));

// full-tracks-data.js sets window.BeatFullTrackCatalog; run it in a vm context
const catalogSrc = fs.readFileSync(path.join(REPO, 'app-prototype', 'full-tracks-data.js'), 'utf8');
const catalogCtx = { window: {} };
vm.createContext(catalogCtx);
vm.runInContext(catalogSrc, catalogCtx);
const BeatFullTrackCatalog = catalogCtx.window.BeatFullTrackCatalog;

// Static data from app.js (lines 44 and 61)
const songs = [
  { id: 'sunset', bpm: 90,  bars: 8, pattern: 'pop'    },
  { id: 'neon',   bpm: 110, bars: 8, pattern: 'electro' },
  { id: 'city',   bpm: 100, bars: 8, pattern: 'funk'    },
  { id: 'moon',   bpm: 75,  bars: 8, pattern: 'lofi'    },
  { id: 'pulse',  bpm: 120, bars: 8, pattern: 'rock'    },
  { id: 'blue',   bpm: 85,  bars: 8, pattern: 'jazz'    }
];

const lessons = [
  { id: 'pulse',       bpm: 75 },
  { id: 'alternating', bpm: 80 },
  { id: 'twohands',    bpm: 75 },
  { id: 'dynamics',    bpm: 75 },
  { id: 'fill',        bpm: 80 },
  { id: 'groove',      bpm: 90 }
];

const SPEEDS = [0.75, 1.0, 1.25];
const SPEED_STRS = { 0.75: '0.75', 1.0: '1.0', 1.25: '1.25' };
const DIFFICULTIES = ['easy', 'normal'];

function computeHash(notes) {
  const data = JSON.stringify(
    notes.map(function (n) { return { id: n.id, pad: n.pad, t: parseFloat(n.time.toFixed(6)) }; })
  );
  return crypto.createHash('sha256').update(data).digest('hex');
}

const output = {};
let songCount = 0;
let lessonCount = 0;
let fullCount = 0;

// Short songs: key "<itemId>:<difficulty>:<speed>"
songs.forEach(function (song) {
  DIFFICULTIES.forEach(function (difficulty) {
    SPEEDS.forEach(function (speed) {
      const bpm = Math.round(song.bpm * speed);
      const chart = BeatEngine.createChart({
        bpm: bpm,
        bars: song.bars || 8,
        difficulty: difficulty,
        pattern: song.pattern || 'pop'
      });
      const key = song.id + ':' + difficulty + ':' + SPEED_STRS[speed];
      output[key] = { notes: chart.notes, duration: chart.duration, hash: computeHash(chart.notes) };
      songCount += 1;
    });
  });
});

// Lessons: key "lesson-<lessonId>:<difficulty>:<speed>", isLesson:true
// Prefix avoids collision with song id 'pulse' which shares the bare id with the lesson 'pulse'.
// The score-submission handler must look up "lesson-{itemId}" when the submitted item is a lesson.
lessons.forEach(function (lesson) {
  DIFFICULTIES.forEach(function (difficulty) {
    SPEEDS.forEach(function (speed) {
      const bpm = Math.round(lesson.bpm * speed);
      const chart = BeatEngine.createChart({
        bpm: bpm,
        bars: 4,
        difficulty: difficulty,
        lesson: lesson.id
      });
      const key = 'lesson-' + lesson.id + ':' + difficulty + ':' + SPEED_STRS[speed];
      output[key] = { notes: chart.notes, duration: chart.duration, hash: computeHash(chart.notes), isLesson: true };
      lessonCount += 1;
    });
  });
});

// Full songs (exclude internal:true, e.g. tianwailaiwu): key "full-<id>:<difficulty>"
BeatFullTrackCatalog.forEach(function (track) {
  if (track.internal) return;
  DIFFICULTIES.forEach(function (difficulty) {
    const spec = BeatFullTrackCharts[track.id];
    if (!spec) {
      console.warn('警告: 找不到谱面规格 ' + track.id);
      return;
    }
    const chart = BeatEngine.createSongChart(spec, { difficulty: difficulty, duration: track.duration });
    const key = 'full-' + track.id + ':' + difficulty;
    output[key] = { notes: chart.notes, duration: chart.duration, hash: computeHash(chart.notes) };
    fullCount += 1;
  });
});

const outPath = path.join(REPO, 'account-service', 'charts', 'all_charts.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

const total = Object.keys(output).length;
console.log('导出完成: 共 ' + total + ' 个谱面（唯一 key）');
console.log('  短曲 (songs):        ' + songCount + ' 个');
console.log('  练习 (lessons):      ' + lessonCount + ' 个');
console.log('  完整曲目 (full):     ' + fullCount + ' 个');
console.log('示例 key:', Object.keys(output).slice(0, 6));
