// 钢琴闯关的课程表：五章二十关，与鼓的课程（course-data.js）同形、同规则：按顺序解锁，每关 60 分算完成。
//
// 顺序是一条真实的入门路径：先认键再认拍（第 1 章），再练级进与音高方向（第 2 章），
// 然后是三度、五度、八度跳进（第 3 章），接着是八分、重音、休止和后半拍（第 4 章），
// 最后用一首熟悉的曲调把音高和节奏合起来（第 5 章）。
// 八个键是 C 大调的自然音，没有黑键，也没有左手，所以课程只练旋律与和声感，不涉及双手配合。
// 谱面用钢琴的记谱法（piano.js 的 parse）：1–8 是音，0 是休止，1+3 是同时按，_ 减半，. 加半拍，- 加一拍。
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatPianoCourse = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // 一关达到这个分数就算完成，并解锁下一关（与鼓的课程一致）。
  var PASS = 60;

  var chapters = [
    {
      id: 'keys', title: '一个键，一拍', en: 'ONE KEY, ONE BEAT',
      desc: '先认键，再认拍。只有一两个键的时候，注意力可以全部放在每一拍上。',
      lessons: [
        { id: 'piano-meet-1-5', title: '认识 1 和 5', desc: '只按最左的 1 和最右的 5，一小节一个音，听清哪个高哪个低。', bpm: 60, icon: 'keys',
          melody: '1--- 5--- 1--- 5---', chords: 'C C C C' },
        { id: 'piano-steady-1', title: '1 上的稳定拍', desc: '只按 1，每拍一下，不抢不拖，跟住节拍器。', bpm: 60, icon: 'target',
          melody: '1 1 1 1 1 1 1 1 1 1 1 1 1 1 1 1', chords: 'C C C C' },
        { id: 'piano-turn-5', title: '三下 1，一下 5', desc: '前三拍按 1，第四拍换成 5，练在拍子上换键。', bpm: 64, icon: 'levels',
          melody: '1 1 1 5 1 1 1 5 1 1 1 5 1 1 1 5', chords: 'C C C C' },
        { id: 'piano-pairs-1-5', title: '一拍两个音', desc: '1 和 5 各按两下，把一拍平均分成两半。', bpm: 56, icon: 'wave',
          melody: '1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_ 1_ 5_', chords: 'C C C C' },
        { id: 'piano-phrase-1-5', title: '第一段四小节', desc: '把 1 和 5 连成四小节乐句，从头到尾不停。', bpm: 72, icon: 'star',
          melody: '1 1 5 5 1- 5- 5 5 1 1 5---', chords: 'C C F C' }
      ]
    },
    {
      id: 'steps', title: '相邻的音', en: 'STEP BY STEP',
      desc: '级进是旋律最自然的走向。这一章把「按得响」变成「走得到」。',
      lessons: [
        { id: 'piano-walk-up-123', title: '从 1 走到 3', desc: '1 2 3 上行，每拍一个音，手指不要离键面太远。', bpm: 72, icon: 'levels',
          melody: '1 2 3- 1 2 3- 1 2 3- 3---', chords: 'C C C C' },
        { id: 'piano-walk-down-321', title: '再从 3 走回来', desc: '3 2 1 下行，听同样的三个音倒过来是什么样。', bpm: 72, icon: 'levels',
          melody: '3 2 1- 3 2 1- 3 2 1- 1---', chords: 'C C C C' },
        { id: 'piano-scale-5', title: '五个音来回', desc: '1 到 5 上下行各走一遍，八小节走完。', bpm: 76, icon: 'arrow',
          melody: '1 2 3 4 5--- 5 4 3 2 1--- 1 2 3 4 5--- 5 4 3 2 1---', chords: 'C C G C C C G C' },
        { id: 'piano-scale-octave', title: '一直爬到 1↑', desc: '1 到 8 上下行，把最右边那个高八度的 1 也用上。', bpm: 80, icon: 'arrow',
          melody: '1 2 3 4 5 6 7 8 8 7 6 5 4 3 2 1', chords: 'C G C C' }
      ]
    },
    {
      id: 'skips', title: '隔一个键', en: 'SKIPS AND LEAPS',
      desc: '跳进要求手离开当前位置，是从「按得到」到「找得到」的分界。',
      lessons: [
        { id: 'piano-thirds', title: '隔一个按一下', desc: '1 3 5 的三度跳进，先慢到能看清落点。', bpm: 68, icon: 'wave',
          melody: '1 3 5- 1 3 5- 1 3 5- 1---', chords: 'C C C C' },
        { id: 'piano-skip-back', title: '跳上去，走下来', desc: '1 3 5 4 3 2 1，跳进之后接级进回落。', bpm: 72, icon: 'levels',
          melody: '1 3 5 4 3 2 1- 1 3 5 4 3 2 1-', chords: 'C G C G' },
        { id: 'piano-fifths', title: '1 和 5 的距离', desc: '1 5、2 6 两组五度来回，跨度最大的组合。', bpm: 66, icon: 'target',
          melody: '1- 5- 2- 6- 1- 5- 2- 6- 1- 5- 2- 6- 1- 5- 2- 6-', chords: 'C C G G C C G G' },
        { id: 'piano-reach-doHi', title: '够到最上面的 1', desc: '5 8 5 3 1，八度跳进后回到主音收尾。', bpm: 72, icon: 'star',
          melody: '5 8 5 3 1--- 5 8 5 3 1---', chords: 'C C C C' }
      ]
    },
    {
      id: 'time', title: '拍子与留白', en: 'TIME AND SPACE',
      desc: '节奏的难点不在按键，而在不按的时候。让旋律有呼吸。',
      lessons: [
        { id: 'piano-eighths-run', title: '一拍分成两半', desc: '连续八分音符，1 和 5 逐拍交替，两下要一样长。', bpm: 60, icon: 'wave',
          melody: '1_ 5_ 3_ 5_ 1_ 5_ 3_ 5_ 1_ 5_ 3_ 5_ 1_ 5_ 3_ 5_ 1_ 5_ 3_ 5_ 1_ 5_ 3_ 5_ 1_ 5_ 3_ 5_ 1_ 5_ 3_ 5_', chords: 'C C C C' },
        { id: 'piano-accent-first', title: '第一拍重一点', desc: '同样的四个音，每小节第一拍按得更重，听出小节的头。', bpm: 72, icon: 'target',
          melody: '1 1 3 5 1 1 3 5 1 1 3 5 1---', chords: 'C C C C' },
        { id: 'piano-rest-in', title: '空一拍再进', desc: '第 1 拍休止，第 2 拍接着按 2 3 4，练留白之后准确落键。', bpm: 68, icon: 'reset',
          melody: '0 2 3 4 0 2 3 4 0 2 3 4 2 3 4-', chords: 'C C C C' },
        { id: 'piano-offbeat', title: '后半拍进入', desc: '音符落在每拍的后半，心里数「一 和 二 和」。', bpm: 56, icon: 'levels',
          melody: '0_ 1_ 0_ 3_ 0_ 5_ 0_ 3_ 0_ 1_ 0_ 3_ 0_ 5_ 0_ 3_ 0_ 1_ 0_ 3_ 0_ 5_ 0_ 3_ 0_ 1_ 0_ 3_ 0_ 5_ 0_ 3_', chords: 'C C C C' }
      ]
    },
    {
      id: 'piece', title: '完整的一首', en: 'A WHOLE PIECE',
      desc: '用一首熟悉的曲调，把前四章的音高与节奏合起来。',
      lessons: [
        { id: 'piano-twinkle-a', title: '小星星 前四小节', desc: '1 1 5 5 6 6 5，句尾的 5 要拖满两拍。', bpm: 84, icon: 'star',
          melody: '1 1 5 5 6 6 5- 4 4 3 3 2 2 1-', chords: 'C F C G' },
        { id: 'piano-twinkle-b', title: '小星星 后四小节', desc: '5 5 4 4 3 2 1，回到主音收尾。', bpm: 84, icon: 'star',
          melody: '4 4 3 3 2 2 1- 5 5 4 4 3 2 1-', chords: 'F G C C' },
        { id: 'piano-twinkle-full', title: '小星星 完整八小节', desc: '两句接起来，跟伴奏一次弹完，中途不停。', bpm: 90, icon: 'trophy',
          melody: '1 1 5 5 6 6 5- 4 4 3 3 2 2 1- 5 5 4 4 3 3 2- 5 5 4 4 3 3 2-', chords: 'C F C G C F C G' }
      ]
    }
  ];

  // 与钢琴的谱面同一套记谱：拍数决定小节数，chords 每格一小节。
  function beatsOf(melody) {
    var at = 0;
    String(melody || '').trim().split(/\s+/).forEach(function (token) {
      var m = /^([0-8](?:\+[1-8])*)(_*)(\.?)(-*)$/.exec(token);
      if (!m) return;
      var beats = Math.pow(0.5, m[2].length);
      if (m[3]) beats *= 1.5;
      at += beats + m[4].length;
    });
    return at;
  }

  var lessons = [];
  chapters.forEach(function (chapter, chapterIndex) {
    chapter.lessons.forEach(function (lesson, indexInChapter) {
      lesson.chapterId = chapter.id;
      lesson.chapterIndex = chapterIndex;
      lesson.indexInChapter = indexInChapter;
      lesson.index = lessons.length;
      lesson.piano = true;
      lesson.bars = Math.round(beatsOf(lesson.melody) / 4);
      lesson.cover = 'piano-lesson';
      lessons.push(lesson);
    });
  });

  var byId = new Map();
  lessons.forEach(function (lesson) { byId.set(lesson.id, lesson); });

  function lessonById(id) { return byId.get(id) || null; }

  // 我的记录里，达到 PASS 的关卡算完成。只认 lesson 字段。
  function completedSet(history) {
    var done = new Set();
    (Array.isArray(history) ? history : []).forEach(function (record) {
      if (record && record.lesson && Number(record.score) >= PASS && byId.has(record.lesson)) done.add(record.lesson);
    });
    return done;
  }

  // 顺序解锁：每章第一关要上一章全部完成，其余关卡要上一关完成；已完成的关卡随时可以重练。
  function isUnlocked(id, completed) {
    var lesson = byId.get(id);
    if (!lesson) return false;
    if (completed && completed.has(id)) return true;
    if (lesson.indexInChapter > 0) return !!(completed && completed.has(lessons[lesson.index - 1].id));
    if (lesson.chapterIndex > 0) return chapters[lesson.chapterIndex - 1].lessons.every(function (before) { return !!(completed && completed.has(before.id)); });
    return true;
  }

  function progress(completed) {
    var done = 0;
    var chaptersDone = chapters.map(function (chapter) {
      var count = chapter.lessons.filter(function (lesson) { return !!(completed && completed.has(lesson.id)); }).length;
      done += count;
      return { id: chapter.id, title: chapter.title, done: count, total: chapter.lessons.length, complete: count === chapter.lessons.length };
    });
    return { done: done, total: lessons.length, chapters: chaptersDone };
  }

  function nextLesson(completed) {
    for (var i = 0; i < lessons.length; i += 1) if (!(completed && completed.has(lessons[i].id))) return lessons[i];
    return null;
  }

  return {
    PASS: PASS, chapters: chapters, lessons: lessons,
    lessonById: lessonById, beatsOf: beatsOf,
    completedSet: completedSet, isUnlocked: isUnlocked, progress: progress, nextLesson: nextLesson
  };
});
