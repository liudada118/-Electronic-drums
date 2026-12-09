'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const course = require('../course-data.js');
const { PADS, createChart, createLessonChart } = require('../engine.js');

// The chart of a lesson as the app builds it (app.js, startGame).
function chartOf(lesson, difficulty, speed = 1) {
  const bpm = Math.max(40, Math.min(180, Math.round(lesson.bpm * speed)));
  const bars = lesson.bars || 4;
  const steps = course.notesFor(lesson, difficulty, bars);
  return steps ? createLessonChart(steps, { bpm, bars }) : createChart({ bpm, bars, difficulty, lesson: lesson.id });
}

// Every pad of the mat is played by hand. Two hands can play a list of cues when any three cues in a row
// (simultaneous ones counted one by one) span at least HAND seconds: the hands then simply take turns.
const HAND = 0.17;

test('the course has chapters of lessons with unique ids, in a flat list in the same order', () => {
  assert.ok(course.chapters.length >= 3);
  const flat = course.chapters.flatMap(chapter => chapter.lessons);
  assert.deepEqual(course.lessons.map(l => l.id), flat.map(l => l.id));
  assert.equal(new Set(flat.map(l => l.id)).size, flat.length, 'lesson ids are unique');
  assert.equal(new Set(course.chapters.map(c => c.id)).size, course.chapters.length, 'chapter ids are unique');
  course.lessons.forEach((lesson, index) => {
    assert.equal(lesson.index, index);
    assert.equal(course.lessonById(lesson.id), lesson);
    for (const field of ['title', 'desc', 'cover', 'icon']) assert.ok(typeof lesson[field] === 'string' && lesson[field], `${lesson.id}.${field}`);
    assert.ok(lesson.bpm >= 40 && lesson.bpm <= 180, `${lesson.id} bpm`);
  });
  assert.equal(course.lessonById('nope'), null);
});

test('the first chapter keeps the six original lessons and their engine charts', () => {
  const first = course.chapters[0].lessons;
  assert.deepEqual(first.map(l => l.id), ['pulse', 'alternating', 'twohands', 'dynamics', 'fill', 'groove']);
  for (const lesson of first) {
    assert.equal(course.notesFor(lesson, 'easy'), null, `${lesson.id} has no written chart`);
    assert.deepEqual(chartOf(lesson, 'normal'), createChart({ bpm: lesson.bpm, bars: 4, difficulty: 'normal', lesson: lesson.id }));
  }
});

test('every lesson chart is playable on eight pads with two hands, at every speed and both difficulties', () => {
  for (const lesson of course.lessons) {
    for (const difficulty of ['easy', 'normal']) {
      for (const speed of [0.75, 1]) {
        const label = `${lesson.id} ${difficulty} ${speed}×`;
        const chart = chartOf(lesson, difficulty, speed);
        assert.ok(chart.notes.length >= 8, `${label}: has cues`);
        assert.ok(chart.notes.every(n => PADS.includes(n.pad)), `${label}: known pads`);
        assert.ok(chart.notes.every(n => n.time >= 0 && n.time < chart.duration), `${label}: inside the chart`);
        const keys = chart.notes.map(n => `${n.pad}:${n.time}`);
        assert.equal(new Set(keys).size, keys.length, `${label}: no duplicate cue`);
        for (let i = 0; i + 2 < chart.notes.length; i += 1) {
          const span = chart.notes[i + 2].time - chart.notes[i].time;
          assert.ok(span >= HAND - 1e-9, `${label}: three cues within ${span.toFixed(3)} s at ${chart.notes[i].time}s (${chart.notes.slice(i, i + 3).map(n => n.pad).join(', ')})`);
        }
        assert.deepEqual(chart, chartOf(lesson, difficulty, speed), `${label}: deterministic`);
      }
    }
  }
});

test('a written lesson starts on the first beat and its harder chart asks for more', () => {
  for (const lesson of course.lessons.filter(l => l.lessonChart)) {
    const easy = chartOf(lesson, 'easy'), normal = chartOf(lesson, 'normal');
    assert.equal(easy.notes[0].time, 0, `${lesson.id}: the first cue is on beat one`);
    assert.ok(normal.notes.length >= easy.notes.length, `${lesson.id}: normal has at least as many cues`);
    assert.notDeepEqual(normal.notes.map(n => `${n.pad}:${n.time}`), easy.notes.map(n => `${n.pad}:${n.time}`), `${lesson.id}: the two charts differ`);
  }
});

test('the course runs quarters → eighths → sixteenths → triplets and shuffle → grooves', () => {
  assert.deepEqual(course.chapters.map(c => c.id), ['first-beats', 'eighths', 'sixteenths', 'triplets', 'grooves']);
  assert.deepEqual(course.chapters.map(c => c.num), ['01', '02', '03', '04', '05']);
  assert.equal(course.lessons.length, 25);
  assert.deepEqual(course.chapters[3].lessons.map(l => l.id), ['triplet-hat', 'triplet-accent', 'shuffle']);
  assert.equal(course.chapters[4].lessons[0].id, 'four-floor');
});

test('triplets fall on thirds of a beat and the shuffle leaves out the middle one', () => {
  const beat = 60 / 70;
  const third = n => Math.round(n * beat / 3 * 1e6) / 1e6;
  // bar 2 of the easy chart is the triplet groove: twelve hi-hats, a third of a beat apart
  const hats = chartOf(course.lessonById('triplet-hat'), 'easy').notes.filter(n => n.pad === 'hat' && n.time >= 4 * beat - 1e-6 && n.time < 8 * beat - 1e-6);
  assert.deepEqual(hats.map(n => n.time), Array.from({ length: 12 }, (_, i) => third(12 + i)));
  // the shuffle: per beat the first and the last of the three, never the middle one
  const shuffle = course.lessonById('shuffle'), b = 60 / shuffle.bpm;
  const bar2 = chartOf(shuffle, 'easy').notes.filter(n => n.pad === 'hat' && n.time >= 4 * b - 1e-6 && n.time < 8 * b - 1e-6);
  const places = bar2.map(n => Math.round((n.time / b - 4) * 3));
  assert.deepEqual(places, [0, 2, 3, 5, 6, 8, 9, 11]);
  // triplet accents: one beat in three moves to the snare, on the first, then the second, then the third of the three
  const accent = chartOf(course.lessonById('triplet-accent'), 'easy');
  const ab = 60 / course.lessonById('triplet-accent').bpm;
  const snareAt = bar => accent.notes.filter(n => n.pad === 'snare' && n.time >= bar * 4 * ab - 1e-6 && n.time < (bar + 1) * 4 * ab - 1e-6).map(n => Math.round((n.time / ab - bar * 4) * 3) % 3);
  assert.deepEqual([0, 1, 2, 3].map(bar => [...new Set(snareAt(bar))]), [[0], [1], [2], [0]]);
});

test('notesFor lays bars end to end and uses the fill for the last bar', () => {
  const lesson = course.lessonById('eighth-fill');
  const steps = course.notesFor(lesson, 'easy', 4);
  const fillPads = steps.filter(s => s[0] >= 12).map(s => s[1]);
  assert.deepEqual(fillPads, ['snare', 'snare', 'tomHi', 'tomHi', 'tomMid', 'tomMid', 'tomLo', 'tomLo']);
  assert.ok(steps.filter(s => s[0] < 12).every(s => ['hat', 'kick', 'snare'].includes(s[1])));
  assert.ok(steps.every(s => s[0] >= 0 && s[0] < 16));
  // an unknown difficulty reads as easy
  assert.deepEqual(course.notesFor(lesson, 'expert', 4), steps);
});

test('createLessonChart keeps the cues inside the lesson and drops bad ones', () => {
  const chart = createLessonChart([[0, 'kick', 0.9], [0, 'kick', 0.4], [1, 'cowbell'], [-1, 'snare'], [4, 'snare'], [3.5, 'hat', 7]], { bpm: 120, bars: 1 });
  assert.equal(chart.duration, 2);
  assert.deepEqual(chart.notes.map(n => [n.pad, n.time, n.velocity]), [['kick', 0, 0.9], ['hat', 1.75, 1]]);
  assert.deepEqual(chart.notes.map(n => n.id), ['n0', 'n1']);
  assert.deepEqual(createLessonChart(null, {}).notes, []);
});

test('lessons unlock in order: the next lesson after a pass, the next chapter after the whole chapter', () => {
  const ids = course.lessons.map(l => l.id);
  const done = new Set();
  assert.ok(course.isUnlocked(ids[0], done));
  assert.ok(!course.isUnlocked(ids[1], done));
  assert.equal(course.nextLesson(done).id, ids[0]);
  done.add(ids[0]);
  assert.ok(course.isUnlocked(ids[1], done));
  assert.ok(!course.isUnlocked(ids[2], done));
  assert.equal(course.nextLesson(done).id, ids[1]);
  // the first lesson of chapter 2 needs every lesson of chapter 1
  const second = course.chapters[1].lessons[0].id;
  const chapterOne = course.chapters[0].lessons.map(l => l.id);
  chapterOne.slice(0, -1).forEach(id => done.add(id));
  assert.ok(!course.isUnlocked(second, done));
  done.add(chapterOne[chapterOne.length - 1]);
  assert.ok(course.isUnlocked(second, done));
  // a lesson already passed stays open even if the one before it is not (an older record, a changed course)
  assert.ok(course.isUnlocked(ids[ids.length - 1], new Set([ids[ids.length - 1]])));
  assert.ok(!course.isUnlocked('nope', done));
  ids.forEach(id => done.add(id));
  assert.equal(course.nextLesson(done), null);
});

test('completion comes from lesson records at the pass mark; a song with a lesson id does not count', () => {
  const history = [
    { itemId: 'pulse', lesson: 'pulse', score: course.PASS },
    { itemId: 'alternating', lesson: 'alternating', score: course.PASS - 1 },
    { itemId: 'pulse', lesson: null, score: 100 },
    { itemId: 'twohands', lesson: 'twohands', score: 95 },
    { itemId: 'gone', lesson: 'gone', score: 100 },
    null
  ];
  assert.deepEqual([...course.completedSet(history)].sort(), ['pulse', 'twohands']);
  assert.deepEqual([...course.completedSet(null)], []);
  const p = course.progress(course.completedSet(history));
  assert.equal(p.done, 2);
  assert.equal(p.total, course.lessons.length);
  assert.deepEqual(p.chapters[0], { id: course.chapters[0].id, title: course.chapters[0].title, done: 2, total: 6, complete: false });
});
