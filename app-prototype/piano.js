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
      chords: 'C G C C C G C C G G C C C G C C' },

    // ---- level 1: a small range, mostly quarter notes ----
    // A tune that dips below Do but never uses its own Fa is moved up a fourth (月光下, 老麦克唐纳, 奇异恩典):
    // its home note is then key 4 and its low Sol key 1, still with no black key; its chords are mostly F and C.
    { id: 'piano-hotbuns', title: '热十字面包', en: 'HOT CROSS BUNS', genre: '儿歌', bpm: 96, level: 1,
      origin: '英国童谣', desc: '只用 3、2、1 三个键，中间一句越敲越密。',
      melody: '3 2 1- 3 2 1- 1_ 1_ 1_ 1_ 2_ 2_ 2_ 2_ 3 2 1- 3 2 1- 3 2 1- 1_ 1_ 1_ 1_ 2_ 2_ 2_ 2_ 3 2 1-',
      chords: 'C C C:G C C C C:G C' },
    { id: 'piano-raindrops', title: '小雨点', en: 'RAINDROPS', genre: '原创', bpm: 88, level: 1,
      origin: 'JQTempo 原创练习曲', desc: '滴答滴答，一个音敲两下再落下来。',
      melody: '5 5 3- 5 5 3- 4 4 6- 5--- 6 6 4- 5 5 3- 4 3 2- 1---',
      chords: 'C C F C F C G C' },
    { id: 'piano-moonlight', title: '月光下', en: 'AU CLAIR DE LA LUNE', genre: '儿歌', bpm: 92, level: 1,
      origin: '法国童谣，十八世纪', desc: '在月光下轻轻弹，音都挨在一起。',
      melody: '4 4 4 5 6- 5- 4 6 5 5 4--- 4 4 4 5 6- 5- 4 6 5 5 4--- 5 5 5 5 2- 2- 5 4 3 2 1--- 4 4 4 5 6- 5- 4 6 5 5 4---',
      chords: 'F F:C F:C F F F:C F:C F C Dm C C F F:C F:C F' },
    { id: 'piano-steps', title: '慢慢走', en: 'SLOW STEPS', genre: '原创', bpm: 76, level: 1,
      origin: 'JQTempo 原创练习曲', desc: '一步一个键，往上走，再走回来。',
      melody: '1 2 3- 3 2 1- 4 5 6- 5--- 6 5 4 3 2 3 2- 3 1 2- 1---',
      chords: 'C C F C F:C G C:G C' },
    { id: 'piano-tigers', title: '两只老虎', en: 'FRERE JACQUES', genre: '儿歌', bpm: 100, level: 1,
      origin: '法国童谣', desc: '两只老虎跑得快，最后一句搬到高音 1↑ 上。',
      melody: '1 2 3 1 1 2 3 1 3 4 5- 3 4 5- 5_ 6_ 5_ 4_ 3 1 5_ 6_ 5_ 4_ 3 1 8 5 8- 8 5 8-',
      chords: 'C C C C C C C C' },
    { id: 'piano-clouds', title: '云朵', en: 'CLOUDS', genre: '原创', bpm: 72, level: 1,
      origin: 'JQTempo 原创练习曲', desc: '每个音都按住两拍，像云一样慢慢飘。',
      melody: '3- 5- 6- 8- 6- 4- 5--- 4- 6- 5- 3- 4- 2- 1---',
      chords: 'C Am F C F C G C' },
    { id: 'piano-rhody', title: '去告诉罗迪阿姨', en: 'GO TELL AUNT RHODY', genre: '民谣', bpm: 96, level: 1,
      origin: '美国民谣，曲调源自卢梭（1752）', desc: '一句往下走，一句往上回，适合刚上手。',
      melody: '3- 3 2 1- 1- 2- 2 4 3 2 1- 5- 5 4 3- 3- 2 1 2 3 1---',
      chords: 'C C G C C:G C G:C C' },
    { id: 'piano-goodnight', title: '晚安曲', en: 'GOODNIGHT SONG', genre: '原创', bpm: 69, level: 1,
      origin: 'JQTempo 原创练习曲', desc: '睡前弹一弹，三个音一组轻轻摇。',
      melody: '3 4 5- 5 4 3- 2 3 4- 4 3 2- 3 4 5 8 7 5 6- 5 4 3 2 1---',
      chords: 'C C G G C G:F G C' },
    { id: 'piano-ducklings', title: '小鸭子', en: 'ALL MY DUCKLINGS', genre: '儿歌', bpm: 96, level: 1,
      origin: '德国童谣《Alle meine Entchen》', desc: '小鸭排队下水，同一个音连敲四下。',
      melody: '1 2 3 4 5- 5- 6 6 6 6 5--- 6 6 6 6 5--- 4 4 4 4 3- 3- 2 2 2 2 1---',
      chords: 'C C F C F C G C G C' },
    { id: 'piano-boat', title: '摇摇船', en: 'ROCKING BOAT', genre: '原创', bpm: 84, level: 1,
      origin: 'JQTempo 原创练习曲', desc: '像小船一样左右摇，两个音轮流敲。',
      melody: '3 5 3 5 2 5 2 5 3 5 3 1 2--- 4 6 4 6 3 5 3 5 2 4 3 2 1---',
      chords: 'C G C G F C G C' },
    { id: 'piano-camptown', title: '康城赛马', en: 'CAMPTOWN RACES', genre: '民谣', bpm: 108, level: 1,
      origin: 'Stephen Foster，1850', desc: '「嘟嗒、嘟嗒」，跟着赛马的歌一起唱。',
      melody: '5 5 3 5 6 5 3- 3 2-- 3 2-- 5 5 3 5 6 5 3- 2 2 3 2 1---',
      chords: 'C C C:G C:G C C G C' },
    { id: 'piano-saints', title: '圣者进行曲', en: 'WHEN THE SAINTS GO MARCHING IN', genre: '民谣', bpm: 112, level: 1,
      origin: '美国黑人灵歌', desc: '空一拍再进来，跟着队伍一起往前走。',
      melody: '0 1 3 4 5--- 0 1 3 4 5--- 0 1 3 4 5- 3- 1- 3- 2--- 0 3 3 2 1-- 1 3- 5 5 4--- 0 0 3 4 5- 3- 1- 2- 1---',
      chords: 'C C C C C C C G C C C F C C C:G C' },
    { id: 'piano-michael', title: '迈克尔划船', en: 'MICHAEL, ROW THE BOAT ASHORE', genre: '民谣', bpm: 92, level: 1,
      origin: '美国黑人灵歌，1860 年代', desc: '一边划桨一边唱，「哈利路亚」落回 1。',
      melody: '1 3 5. 3_ 5 6 5- 3 5 6- 5--- 3 5 5. 3_ 4 3 2- 1 2 3. 2_ 1---',
      chords: 'C C C:F C C G C C' },

    // ---- level 2: eighth notes, dotted rhythms, leaps within a chord ----
    { id: 'piano-painter', title: '粉刷匠', en: 'THE LITTLE PAINTER', genre: '儿歌', bpm: 104, level: 2,
      origin: '波兰民歌', desc: '刷子左右刷，5 和 3 来回跳。',
      melody: '5_ 3_ 5_ 3_ 5_ 3_ 1 2_ 4_ 3_ 2_ 5- 5_ 3_ 5_ 3_ 5_ 3_ 1 2_ 4_ 3_ 2_ 1- 2_ 2_ 4_ 4_ 3_ 1_ 5 2_ 4_ 3_ 2_ 5- 5_ 3_ 5_ 3_ 5_ 3_ 1 2_ 4_ 3_ 2_ 1-',
      chords: 'C G C G:C Dm:C G C G:C' },
    { id: 'piano-pinwheel', title: '风车转转', en: 'PINWHEEL', genre: '原创', bpm: 100, level: 2,
      origin: 'JQTempo 原创练习曲', desc: '四个快音转一圈，再停一停。',
      melody: '3_ 2_ 3_ 5_ 3- 2_ 1_ 2_ 5_ 2- 3_ 2_ 3_ 5_ 8 5 4 3 2- 6_ 5_ 6_ 8_ 6- 5_ 4_ 5_ 8_ 5- 4_ 3_ 2_ 3_ 4 2 1---',
      chords: 'C G C G F C G C' },
    { id: 'piano-oldman', title: '这个老人', en: 'THIS OLD MAN', genre: '儿歌', bpm: 108, level: 2,
      origin: '英国童谣', desc: '一边数数一边敲，节奏轻快好上口。',
      melody: '5 3 5- 5 3 5- 6 5 4 3 2 3 4 3_ 4_ 5 1 1_ 1_ 1 1_ 2_ 3_ 4_ 5- 5 2 2 4 3 2 1-',
      chords: 'C C F:C G C C:G G C' },
    { id: 'piano-fireflies', title: '萤火虫', en: 'FIREFLIES', genre: '原创', bpm: 96, level: 2,
      origin: 'JQTempo 原创练习曲', desc: '一闪一闪，短短的音中间留个小空。',
      melody: '3_ 0_ 6_ 0_ 8 6 5_ 0_ 7_ 0_ 5 3 4_ 0_ 6_ 0_ 8 6 7- 5- 3_ 0_ 6_ 0_ 8 6 5_ 0_ 7_ 0_ 5 3 4 6 5 7 6---',
      chords: 'Am Em F G Am Em F:G Am' },
    { id: 'piano-farm', title: '老麦克唐纳', en: 'OLD MACDONALD', genre: '儿歌', bpm: 112, level: 2,
      origin: '美国童谣', desc: '农场里热热闹闹，同一个键要连着敲好几下。',
      melody: '4 4 4 1 2 2 1- 6 6 5 5 4-- 1 4 4 4 1 2 2 1- 6 6 5 5 4-- 1_ 1_ 4 4 4 1_ 1_ 4 4 4- 4_ 4_ 4 4_ 4_ 4 4_ 4_ 4_ 4_ 4 4 4 4 4 1 2 2 1- 6 6 5 5 4---',
      chords: 'F Dm:F F:C F F Dm:F F:C F F F F F F Dm:F F:C F' },
    { id: 'piano-seaside', title: '海边散步', en: 'SEASIDE WALK', genre: '原创', bpm: 88, level: 2,
      origin: 'JQTempo 原创练习曲', desc: '一长一短，像踩着浪花慢慢走。',
      melody: '1. 2_ 3 5 6. 5_ 3- 4. 5_ 6 8 7. 6_ 5- 3. 4_ 5 3 6. 5_ 4 6 5. 4_ 2- 1---',
      chords: 'C Am F G C F G C' },
    { id: 'piano-weasel', title: '砰！黄鼠狼', en: 'POP GOES THE WEASEL', genre: '儿歌', bpm: 100, level: 2,
      origin: '英国童谣，十九世纪', desc: '最后一句「砰」地跳到 6，别错过。',
      melody: '1. 1_ 2. 2_ 3_ 5_ 3 1- 1. 1_ 2. 2_ 3- 1- 1. 1_ 2. 2_ 3_ 5_ 3 1- 6- 2. 4_ 3- 1-',
      chords: 'C:G C C:G C C:G C F:G C' },
    { id: 'piano-rowboat', title: '划小船', en: 'ROW ROW ROW YOUR BOAT', genre: '儿歌', bpm: 112, level: 2,
      origin: '美国童谣，十九世纪', desc: '轻轻划呀划，最后从高音 1↑ 一路落下来。',
      melody: '1- 1- 1. 2_ 3- 3. 2_ 3. 4_ 5--- 8_ 8_ 8 5_ 5_ 5 3_ 3_ 3 1_ 1_ 1 5. 4_ 3. 2_ 1---',
      chords: 'C C C C C C G C' },
    { id: 'piano-train', title: '小火车', en: 'LITTLE TRAIN', genre: '原创', bpm: 112, level: 2,
      origin: 'JQTempo 原创练习曲', desc: '咔嚓咔嚓，每个音连敲两下往前开。',
      melody: '1_ 1_ 3_ 3_ 5 5 2_ 2_ 4_ 4_ 5 5 3_ 3_ 5_ 5_ 8 5 5_ 5_ 7_ 7_ 5- 1_ 1_ 3_ 3_ 5 5 4_ 4_ 6_ 6_ 8 6 7_ 7_ 5_ 5_ 4 2 5 3 1-',
      chords: 'C G C G C F G C' },
    { id: 'piano-grace', title: '奇异恩典', en: 'AMAZING GRACE', genre: '民谣', bpm: 84, level: 2,
      origin: '美国赞美诗曲调《New Britain》，1829', desc: '三拍的老赞美诗放慢成四拍，每个长音都按满。',
      melody: '0-- 1 4-- 6_ 4_ 6-- 5 4-- 2 1-- 1 4-- 6_ 4_ 6-- 5 8--- 8-- 6 8-- 6_ 4_ 6-- 5 4-- 2 1-- 1 4-- 6_ 4_ 6-- 5 4---',
      chords: 'F F F Dm F F F C C:F F F Dm F F F:C F' },
    { id: 'piano-susanna', title: '哦，苏珊娜', en: 'OH! SUSANNA', genre: '民谣', bpm: 112, level: 2,
      origin: 'Stephen Foster，1848', desc: '弹着班卓琴出发，附点节奏走起来。',
      melody: '0-- 1_ 2_ 3 5 5. 6_ 5 3 1. 2_ 3 3 2 1 2-- 1_ 2_ 3 5 5. 6_ 5 3 1. 2_ 3 3 2 2 1--- 4- 4- 6 6- 6 5 5 3 1 2-- 1_ 2_ 3 5 5. 6_ 5 3 1. 2_ 3 3 2 2 1---',
      chords: 'C C C C G C C C:G C F F C G C C C:G C' },
    { id: 'piano-swanee', title: '故乡的亲人', en: 'OLD FOLKS AT HOME', genre: '民谣', bpm: 76, level: 2,
      origin: 'Stephen Foster，1851', desc: '慢慢弹，从 1 一下跳到高音 1↑ 再落回来。',
      melody: '3. 2_ 1 3 2 1 8 6 8 5- 3_ 1_ 2--- 3. 2_ 1 3 2 1 8 6 8 5- 3_ 2_ 2 1--',
      chords: 'C C:F C G C C:F C G:C' },
    { id: 'piano-deckhalls', title: '装饰大厅', en: 'DECK THE HALLS', genre: '节日', bpm: 108, level: 2,
      origin: '威尔士民歌，十八世纪', desc: '节日到了，一串「法啦啦」快音跟着跳，按八个键改编。',
      melody: '5. 4_ 3 2 1 2 3 1 2_ 3_ 4_ 2_ 3. 2_ 1 2 1- 5. 4_ 3 2 1 2 3 1 2_ 3_ 4_ 2_ 3. 2_ 1 2 1- 2. 3_ 4 2 3. 4_ 5 2 3_ 4_ 5 6_ 7_ 8 7 6 5- 5. 4_ 3 2 1 2 3 1 6_ 6_ 6_ 6_ 5. 4_ 3 2 1-',
      chords: 'C C G:C C C C G:C C G C:G C:Am G C C F:G C' },
    { id: 'piano-noel', title: '第一个圣诞', en: 'THE FIRST NOWELL', genre: '节日', bpm: 96, level: 2,
      origin: '英国传统圣诞颂歌', desc: '从 1 一路爬到高音 1↑，同一句旋律唱两遍。',
      melody: '0- 3 2 1. 2_ 3 4 5- 6 7 8 7 6- 5- 6 7 8 7 6- 5 6 7 8 5- 4- 3- 3 2 1. 2_ 3 4 5- 6 7 8 7 6- 5- 6 7 8 7 6- 5 6 7 8 5- 4- 3---',
      chords: 'C C C:G C:F C:G C:F C G C C C:G C:F C:G C:F C G C' },
    { id: 'piano-plane', title: '纸飞机', en: 'PAPER PLANE', genre: '原创', bpm: 108, level: 2,
      origin: 'JQTempo 原创练习曲', desc: '一口气飞上去，再慢慢滑下来。',
      melody: '1_ 2_ 3_ 4_ 5- 6_ 5_ 4_ 5_ 6- 7_ 6_ 5_ 6_ 7- 8--- 8_ 7_ 6_ 5_ 6- 6_ 5_ 4_ 3_ 4- 5_ 4_ 3_ 4_ 2- 1---',
      chords: 'C F G C Am F G C' },
    { id: 'piano-jasmine', title: '茉莉花', en: 'JASMINE FLOWER', genre: '民谣', bpm: 72, level: 2,
      origin: '江苏民歌', desc: '好一朵茉莉花，五个音柔柔地唱。',
      melody: '3 3_ 5_ 6_ 8_ 8_ 6_ 5 5_ 6_ 5- 3 3_ 5_ 6_ 8_ 8_ 6_ 5 5_ 6_ 5- 5 5 5 3_ 5_ 6 6 5- 3 2_ 3_ 5 3_ 2_ 1 1_ 2_ 1-',
      chords: 'C:F C C:F C C F:C C:G C' },
    { id: 'piano-farewell', title: '送别', en: 'FAREWELL', genre: '民谣', bpm: 76, level: 2,
      origin: 'J. P. Ordway《梦见家和母亲》，1851', desc: '长亭外，古道边，一首慢慢唱的老歌，按八个键改编。',
      melody: '5 3_ 5_ 8- 6 8 5- 5 1_ 2_ 3 2_ 1_ 2-- 0 5 3_ 5_ 8. 7_ 6 8 5- 5 2_ 3_ 4. 2_ 1-- 0 6 8 8- 7 6_ 7_ 8- 6_ 7_ 8_ 6_ 6_ 5_ 3_ 1_ 2-- 0 5 3_ 5_ 8. 7_ 6 8 5- 5 2_ 3_ 4. 2_ 1-- 0',
      chords: 'C F:C C G C F:C C:G C F G:C F:C G C F:C C:G C' },
    { id: 'piano-brahms', title: '摇篮曲', en: 'BRAHMS LULLABY', genre: '古典', bpm: 72, level: 2,
      origin: '勃拉姆斯，1868', desc: '长音按住，两个短音轻轻跟上，像在哄宝宝睡；三拍子改成四拍弹。',
      melody: '0-- 3_ 3_ 5-- 3_ 3_ 5-- 3_ 5_ 8- 7 6 6- 5 2_ 3_ 4- 2 2_ 3_ 4-- 2_ 4_ 7_ 6_ 5- 7 8-- 1_ 1_ 8-- 6_ 4_ 5-- 3_ 1_ 4 5 6- 5-- 1_ 1_ 8-- 6_ 4_ 5-- 3_ 1_ 4 3 2- 1---',
      chords: 'C C C F G G G G C F C F C F C G C' },
    { id: 'piano-largo', title: '自新世界', en: 'NEW WORLD LARGO', genre: '古典', bpm: 66, level: 2,
      origin: '德沃夏克《自新世界》，1893', desc: '思乡的慢旋律，附点按稳，每个音唱满。',
      melody: '3. 5_ 5- 3. 2_ 1- 2 3 5 3 2--- 3. 5_ 5- 3. 2_ 1- 2 3 2. 1_ 1---',
      chords: 'C C G:C G C C G:C C' },
    { id: 'piano-morning', title: '晨景', en: 'MORNING MOOD', genre: '古典', bpm: 90, level: 2,
      origin: '格里格《培尔·金特》，1875', desc: '清晨的长笛旋律，5 3 2 1 来回绕；原曲六拍子，按八个键改编。',
      melody: '5 3_ 2 1_ 2 3_ 5 3_ 2 1_ 2 3_ 2 3_ 5 3_ 5 6_ 3 6_ 5 3_ 2 1_ 5 3_ 2 1_ 2 3_ 5 3_ 2 1_ 2 3_ 2 3_ 5 3_ 5 6_ 3 6_ 5 3_ 2 1_----',
      chords: 'C C C C:Am C C C C:Am Am:C C' },

    // ---- level 3: runs of eighths, syncopation, wide leaps, two keys at once ----
    { id: 'piano-minuet', title: '小步舞曲', en: 'MINUET IN G', genre: '古典', bpm: 100, level: 3,
      origin: '佩措尔德，约 1725（曾归于巴赫）', desc: '宫廷舞曲的步子，八分音符要匀；三拍子改成四拍，按八个键改编。',
      melody: '5- 1_ 2_ 3_ 4_ 5- 1 1 6- 4_ 5_ 6_ 7_ 8- 1 1 4- 5_ 4_ 3_ 2_ 3- 4_ 3_ 2_ 1_ 2- 1_ 2_ 3_ 1_ 2--- 5- 1_ 2_ 3_ 4_ 5- 1 1 6- 4_ 5_ 6_ 7_ 8- 1 1 4- 5_ 4_ 3_ 2_ 3- 4_ 3_ 2_ 1_ 2- 3_ 2_ 1_ 2_ 1---',
      chords: 'C C F C F C G:C G C C F C F C G C' },
    { id: 'piano-canon', title: '卡农', en: 'CANON', genre: '古典', bpm: 72, level: 3,
      origin: '帕赫贝尔《D 大调卡农》，约 1680', desc: '同一组和弦转三圈：先长音，再四分音，最后八分音。',
      melody: '8- 7- 6- 5- 4- 3- 4- 5- 1 3 5 4 3 1 3 2 8 6 8 5 4 6 5 4 5_ 3_ 5_ 8_ 7_ 5_ 7_ 2_ 6_ 3_ 6_ 8_ 7_ 3_ 5_ 7_ 6_ 4_ 6_ 8_ 5_ 3_ 5_ 8_ 6_ 4_ 6_ 8_ 7_ 5_ 7_ 2_ 1+5---',
      chords: 'C:G Am:Em F:C F:G C:G Am:Em F:C F:G C:G Am:Em F:C F:G C' },
    { id: 'piano-nightflight', title: '夜航', en: 'NIGHT FLIGHT', genre: '原创', bpm: 92, level: 3,
      origin: 'JQTempo 原创练习曲', desc: '八个快音绕着和弦转，最后两个键一起按。',
      melody: '3_ 6_ 8_ 6_ 3_ 6_ 8_ 6_ 4_ 6_ 8_ 6_ 4_ 6_ 8_ 6_ 3_ 5_ 8_ 5_ 3_ 5_ 8_ 5_ 2_ 5_ 7_ 5_ 2_ 5_ 7_ 5_ 3+6- 8 6 4+6- 8 6 2+5- 7 5 3+6---',
      chords: 'Am F C G Am F G Am' },
    { id: 'piano-cancan', title: '康康舞曲', en: 'CAN-CAN', genre: '古典', bpm: 120, level: 3,
      origin: '奥芬巴赫《地狱中的奥菲欧》，1858', desc: '舞台上的快节奏，八分音符一路飞奔。',
      melody: '1- 2_ 4_ 3_ 2_ 5 5 5_ 6_ 3_ 4_ 2 2 2_ 4_ 3_ 2_ 1_ 8_ 7_ 6_ 5_ 4_ 3_ 2_ 1- 2_ 4_ 3_ 2_ 5 5 5_ 6_ 3_ 4_ 2 2 2_ 4_ 3_ 2_ 1_ 5_ 2_ 3_ 1-',
      chords: 'C:G G G C:G C:G G G C' },
    { id: 'piano-rainbow', title: '彩虹桥', en: 'RAINBOW BRIDGE', genre: '原创', bpm: 96, level: 3,
      origin: 'JQTempo 原创练习曲', desc: '八个键一口气跑上去，像走过一座彩虹桥。',
      melody: '1_ 2_ 3_ 4_ 5_ 6_ 7_ 8_ 7_ 6_ 5_ 4_ 3_ 2_ 1_ 2_ 4_ 5_ 6_ 7_ 8 6 5 3 1- 6_ 7_ 8_ 7_ 6_ 5_ 4_ 3_ 2_ 3_ 4_ 5_ 6 4 5_ 6_ 7_ 8_ 7 5 5+8---',
      chords: 'C G:C F C Am Dm G C' },
    { id: 'piano-snow', title: '雪地脚印', en: 'FOOTPRINTS IN THE SNOW', genre: '原创', bpm: 84, level: 3,
      origin: 'JQTempo 原创练习曲', desc: '一深一浅踩在雪上，长短音轮流来。',
      melody: '5_. 3__ 5_. 3__ 8 5 4_. 2__ 4_. 2__ 7 5 3_. 1__ 3_. 5__ 8 3 2- 5- 6_. 4__ 6_. 8__ 6 4 5_. 3__ 5_. 8__ 5 3 4_. 2__ 4_. 5__ 7 2 1---',
      chords: 'C G C G F C G C' },
    { id: 'piano-neon', title: '霓虹街角', en: 'NEON CORNER', genre: '原创', bpm: 100, level: 3,
      origin: 'JQTempo 原创练习曲', desc: '重音落在两拍中间，跟着切分节奏晃起来。',
      melody: '1_ 3 3_ 5 3 6_ 8 8_ 6 3 4_ 6 6_ 8 6 5_ 7 7_ 5- 1_ 3 3_ 5 8 8_ 6 6_ 3 6 4_ 6_ 8_ 6_ 5_ 7_ 2_ 7_ 1+5---',
      chords: 'C Am F G C Am F:G C' },
    { id: 'piano-breeze', title: '晚风', en: 'EVENING BREEZE', genre: '原创', bpm: 76, level: 3,
      origin: 'JQTempo 原创练习曲', desc: '两个键一起按，听和声像风一样吹过。',
      melody: '3+5- 1+3- 3+6- 1+6- 4+6- 6+8- 5+7- 2+5- 3+5 1+3 3+5 5+8 4+6 6+8 4+6 1+4 5+7 2+5 5+7 2+4 1+5---',
      chords: 'C Am F G C F G C' },
    { id: 'piano-joy', title: '普世欢腾', en: 'JOY TO THE WORLD', genre: '节日', bpm: 88, level: 3,
      origin: 'Lowell Mason 编曲，1839', desc: '从高音 1↑ 一路走下八个键，后面的十六分音符要弹得轻快。',
      melody: '8 7_. 6__ 5. 4_ 3 2 1. 5_ 6. 6_ 7. 7_ 8. 8_ 8_ 7_ 6_ 5_ 5_. 4__ 3_ 8_ 8_ 7_ 6_ 5_ 5_. 4__ 3_ 3_ 3_ 3_ 3_ 3__ 4__ 5. 4__ 3__ 2_ 2_ 2_ 2__ 3__ 4. 3__ 2__ 1_ 8 6_ 5_. 4__ 3_ 4_ 3 2 1---',
      chords: 'C:G C F:G C C G:C C:G G:F C:G C' },
    { id: 'piano-journey', title: '远行', en: 'JOURNEY', genre: '原创', bpm: 88, level: 3,
      origin: 'JQTempo 原创练习曲', desc: '十六小节的长路，前半段唱旋律，后半段换成快音。',
      melody: '5 5_ 6_ 5 3 7 7_ 8_ 7 5 6 6_ 7_ 8 6 4. 5_ 6- 5 5_ 6_ 5 3 7 7_ 8_ 7 5 6 4 5 2 1--- 8_ 6_ 4_ 6_ 8 6 5_ 3_ 1_ 3_ 5 3 4_ 6_ 4_ 2_ 4 6 5_ 4_ 5_ 7_ 5- 7_ 5_ 3_ 5_ 7 5 8_ 6_ 3_ 6_ 8 6 4+6 6+8 5+7 2+5 1+5---',
      chords: 'C G Am F C G F:G C F C Dm G Em Am F:G C' },
    { id: 'piano-finish', title: '终点线', en: 'FINISH LINE', genre: '原创', bpm: 116, level: 3,
      origin: 'JQTempo 原创练习曲', desc: '最后冲刺，连着三个快音往前冲，两下收尾。',
      melody: '5_ 5_ 5_ 3_ 5 8 7_ 7_ 7_ 5_ 7 5 6_ 6_ 6_ 3_ 6 8 7_ 5_ 4_ 2_ 5- 6_ 6_ 6_ 4_ 6 8 5_ 5_ 5_ 3_ 5 8 7_ 8_ 7_ 5_ 4_ 5_ 7_ 2_ 1+8 0 1+8-',
      chords: 'C G Am G F C G C' }
  ];
  SONGS.forEach(function (s) {
    s.piano = true; s.artist = s.origin; s.status = 'ready'; s.cover = s.id;
    s.bars = Math.round(beatsOf(s.melody) / 4);
  });

  var LESSONS = [
    { id: 'piano-three', title: 'Do Re Mi 三兄弟', desc: '只用前三个键，听清每个音的高低。', bpm: 72, icon: 'keys',
      melody: '1 2 3- 3 2 1- 1 2 3 2 1---', chords: 'C C C C' }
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
    'piano-hotbuns': ['#3d220f', '#ffb36b', '♩'], 'piano-raindrops': ['#0f2a44', '#6bc4ff', '☂'],
    'piano-moonlight': ['#141a3d', '#e8e2ff', '☾'], 'piano-steps': ['#1f3312', '#9be07a', '♪'],
    'piano-tigers': ['#3d2208', '#ffa94c', '♬'], 'piano-clouds': ['#1a2b47', '#bcd8ff', '☁'],
    'piano-rhody': ['#2f1d3d', '#d39bff', '♩'], 'piano-goodnight': ['#120f33', '#ffd66b', '☾'],
    'piano-ducklings': ['#3a3208', '#ffe26b', '♪'], 'piano-boat': ['#0c2f3d', '#4cd4ff', '⚓'],
    'piano-camptown': ['#3d1a0c', '#ff8a5c', '♫'], 'piano-saints': ['#2a1440', '#ffcf5c', '✦'],
    'piano-michael': ['#0d3330', '#5ce0c0', '♬'],
    'piano-painter': ['#3d1030', '#ff7ac8', '❖'], 'piano-pinwheel': ['#1c1f4d', '#7a8cff', '✶'],
    'piano-oldman': ['#33240f', '#ffc46b', '♩'], 'piano-fireflies': ['#0f1f14', '#d4ff6b', '✦'],
    'piano-farm': ['#24360f', '#b8e05c', '☘'], 'piano-seaside': ['#0a2d3d', '#5cd6ff', '♪'],
    'piano-weasel': ['#3d1414', '#ff6b6b', '♬'], 'piano-rowboat': ['#0f2f47', '#6be0ff', '♫'],
    'piano-train': ['#2e1a3d', '#ff9a4c', '♦'], 'piano-grace': ['#2a2240', '#f2d9a0', '✶'],
    'piano-susanna': ['#3d2a0f', '#ffd08a', '♥'], 'piano-swanee': ['#13303d', '#8ad6c4', '☁'],
    'piano-deckhalls': ['#0f3320', '#ff5e7a', '❄'], 'piano-noel': ['#1a1440', '#ffe28a', '★'],
    'piano-plane': ['#16324d', '#9fd0ff', '♪'], 'piano-jasmine': ['#14331f', '#f6f3ff', '✿'],
    'piano-farewell': ['#3a2a14', '#ffcc8a', '☘'], 'piano-brahms': ['#1d1840', '#c9b8ff', '☾'],
    'piano-largo': ['#2d1a0f', '#ffb07a', '☀'], 'piano-morning': ['#3d2f0c', '#ffe08a', '☀'],
    'piano-minuet': ['#2b1640', '#e0a8ff', '♛'], 'piano-canon': ['#1a2440', '#9fc2ff', '♬'],
    'piano-nightflight': ['#0b1030', '#7aa2ff', '★'], 'piano-cancan': ['#40102a', '#ff5ea8', '♦'],
    'piano-rainbow': ['#2a1440', '#ffd66b', '☼'], 'piano-snow': ['#132a40', '#e0f0ff', '❄'],
    'piano-neon': ['#300c3d', '#ff4cf0', '✦'], 'piano-breeze': ['#0f2d33', '#7ae0d4', '❀'],
    'piano-joy': ['#3d0f14', '#ffd66b', '★'], 'piano-journey': ['#1f2a14', '#c4e07a', '⚘'],
    'piano-finish': ['#3d0c0c', '#ff6b4c', '✶'],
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
