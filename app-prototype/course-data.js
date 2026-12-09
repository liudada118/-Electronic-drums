// 闯关练习的课程表：五章二十五关，按顺序解锁。
//
// 前六关是原有的六个练习，引擎（engine.js）按 lesson id 生成谱面，这里只保存课程信息；
// 其余十九关自带谱面数据（lessonChart），由 notesFor() 展开成引擎能播放的提示列表。
// 进阶顺序（四分 → 八分 → 十六分 → 三连音与 Shuffle → 四踩、切分与风格）对照过国内考级教材
// （中国音乐学院、《爵士鼓考级教程》）、Rockschool 分级和 Drumeo / Melodics 的入门路径；
// 谱面和文字都是原创练习，不是任何教材的转录。
// 单跳、双跳、复合跳、开合踩镲和手脚配合不在课程里：鼓垫只报鼓区和力度，分不出左右手，也没有踏板与开合状态。
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatCourse = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // 一关达到这个分数就算完成，并解锁下一关（和原来六关的规则一致）。
  var PASS = 60;
  var BARS = 4;
  var EIGHTH = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
  var SIXTEENTH = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75];

  function hats(positions, velocity) {
    return positions.map(function (position) { return [position, 'hat', velocity]; });
  }
  function all() {
    var out = [];
    for (var i = 0; i < arguments.length; i += 1) out = out.concat(arguments[i]);
    return out;
  }
  // A bar of sixteenth-note hi-hats with one of them accented: the accent moves from bar to bar.
  function accentBar(accent, base, loud) {
    var others = SIXTEENTH.filter(function (position) { return position !== accent; });
    return all(hats(others, base), [[accent, 'hat', loud], [0, 'kick', 0.88], [2, 'kick', 0.8], [1, 'snare', 0.85], [3, 'snare', 0.85]]);
  }
  // 十六分加花：军鼓四步、三个通鼓各四步，从高到低收住一句。
  var FILL_16 = SIXTEENTH.map(function (position, i) {
    var pads = ['snare', 'snare', 'snare', 'snare', 'tomHi', 'tomHi', 'tomHi', 'tomHi', 'tomMid', 'tomMid', 'tomMid', 'tomMid', 'tomLo', 'tomLo', 'tomLo', 'tomLo'];
    return [position, pads[i], i % 4 === 0 ? 0.85 : 0.62];
  });
  var FILL_8 = [
    [0, 'snare', 0.85], [0.5, 'snare', 0.68],
    [1, 'tomHi', 0.82], [1.5, 'tomHi', 0.66],
    [2, 'tomMid', 0.82], [2.5, 'tomMid', 0.66],
    [3, 'tomLo', 0.85], [3.5, 'tomLo', 0.68]
  ];
  // 基本八分律动：踩镲走八分，底鼓 1、3 拍，军鼓 2、4 拍。
  var EIGHTH_GROOVE = all(hats(EIGHTH, 0.42), [[0, 'kick', 0.9], [2, 'kick', 0.8], [1, 'snare', 0.8], [3, 'snare', 0.8]]);
  var EIGHTH_GROOVE_NORMAL = all(hats(EIGHTH, 0.4), [[0, 'kick', 0.9], [1.5, 'kick', 0.62], [2, 'kick', 0.8], [1, 'snare', 0.85], [3, 'snare', 0.85]]);
  // 吊镲开场的一小节：吊镲和底鼓同时落在第一拍，踩镲从半拍接上。
  var CRASH_BAR = all([[0, 'crash', 0.9], [0, 'kick', 0.88], [2, 'kick', 0.8], [1, 'snare', 0.8], [3, 'snare', 0.8]], hats([0.5, 1, 1.5, 2, 2.5, 3, 3.5], 0.42));
  var CRASH_BAR_NORMAL = all([[0, 'crash', 0.92], [0, 'kick', 0.92], [2, 'kick', 0.82], [2.5, 'kick', 0.55], [1, 'snare', 0.86], [3, 'snare', 0.86]], hats([0.5, 1, 1.5, 2, 2.5, 3, 3.5], 0.4));

  // 三连音：一拍平均分成三下。Shuffle 是三连音拿掉中间一下（每拍的第 1、3 下）。
  var TRIPLET = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (i) { return i / 3; });
  var SHUFFLE = TRIPLET.filter(function (position, i) { return i % 3 !== 1; });
  var BACKBEAT = [[0, 'kick', 0.9], [2, 'kick', 0.82], [1, 'snare', 0.86], [3, 'snare', 0.86]];
  var TRIPLET_GROOVE = all(hats(TRIPLET, 0.36), BACKBEAT);
  var SHUFFLE_GROOVE = all(hats(SHUFFLE, 0.42), BACKBEAT);
  // 底鼓补在第 3 拍的最后一个三连音上，把第 4 拍往前带。
  var SHUFFLE_KICK = all(hats(SHUFFLE, 0.42), BACKBEAT, [[8 / 3, 'kick', 0.6]]);
  var CRASH_SHUFFLE = all([[0, 'crash', 0.9]], hats(SHUFFLE.slice(1), 0.42), BACKBEAT);
  // 三连音加花：军鼓、高、中、低音通鼓各一拍三下。
  var FILL_T = TRIPLET.map(function (position, i) {
    return [position, ['snare', 'tomHi', 'tomMid', 'tomLo'][Math.floor(i / 3)], i % 3 === 0 ? 0.85 : 0.62];
  });
  // 三连音重音：每拍的第 n 下（0、1、2）换到军鼓上，其余两下在踩镲。
  function tripletAccent(n, kick) {
    return all(TRIPLET.map(function (position, i) {
      return i % 3 === n ? [position, 'snare', 0.9] : [position, 'hat', 0.36];
    }), kick ? [[0, 'kick', 0.88], [2, 'kick', 0.8]] : []);
  }

  var chapters = [
    {
      id: 'first-beats', num: '01', title: '找到节奏', en: 'FIRST BEATS',
      desc: '四分音符、双手配合和你的第一段律动。',
      lessons: [
        { id: 'pulse', title: '找到第一拍', desc: '只用底鼓，跟上均匀的四拍。', bpm: 75, cover: 'sunset', icon: 'wave' },
        { id: 'alternating', title: '左右有来有回', desc: '底鼓与军鼓交替，把节奏连起来。', bpm: 80, cover: 'city', icon: 'levels' },
        { id: 'twohands', title: '两下，一起到达', desc: '看清两个目标，体验同时击打。', bpm: 75, cover: 'blue', icon: 'drums' },
        { id: 'dynamics', title: '轻一点，重一点', desc: '按提示切换模拟强弱，听声音变化。', bpm: 75, cover: 'moon', icon: 'speaker' },
        { id: 'fill', title: '来一小段加花', desc: '从军鼓出发，依次敲过三个通鼓。', bpm: 80, cover: 'pulse', icon: 'star' },
        { id: 'groove', title: '我的第一段律动', desc: '把刚学会的敲击，放进一段音乐。', bpm: 90, cover: 'neon', icon: 'play' }
      ]
    },
    {
      id: 'eighths', num: '02', title: '八分音符', en: 'EIGHTH NOTES',
      desc: '把一拍分成两下，底鼓、军鼓和踩镲各就各位。',
      lessons: [
        {
          id: 'eighth-hat', title: '踩镲走八步', desc: '踩镲平均敲出八下，底鼓落在第 1、3 拍，军鼓落在第 2、4 拍。', bpm: 80, cover: 'sunset', icon: 'wave',
          lessonChart: {
            easy: { bar: all(hats(EIGHTH, 0.45), [[0, 'kick', 0.9], [2, 'kick', 0.8], [1, 'snare', 0.8], [3, 'snare', 0.8]]) },
            normal: { bar: all(hats([0.5, 1, 1.5, 2.5, 3, 3.5], 0.42), hats([0, 2], 0.62), [[0, 'kick', 0.92], [2, 'kick', 0.82], [2.5, 'kick', 0.55], [1, 'snare', 0.86], [3, 'snare', 0.86]]) }
          }
        },
        {
          id: 'eighth-kick', title: '底鼓的第二下', desc: '在“和”的位置补一下底鼓，节奏就往前推了一点。', bpm: 84, cover: 'city', icon: 'bolt',
          lessonChart: {
            easy: { bar: all(hats(EIGHTH, 0.45), [[0, 'kick', 0.9], [1.5, 'kick', 0.68], [2, 'kick', 0.82], [1, 'snare', 0.8], [3, 'snare', 0.8]]) },
            normal: { bar: all(hats(EIGHTH, 0.42), [[0, 'kick', 0.92], [1.5, 'kick', 0.7], [2, 'kick', 0.84], [2.5, 'kick', 0.6], [3.5, 'kick', 0.55], [1, 'snare', 0.86], [3, 'snare', 0.86]]) }
          }
        },
        {
          id: 'eighth-accent', title: '重音落在二、四拍', desc: '同样的八分音符，让第 2、4 拍的军鼓更响，节奏立刻有了呼吸。', bpm: 84, cover: 'blue', icon: 'target',
          lessonChart: {
            easy: { bar: all(hats(EIGHTH, 0.38), [[0, 'kick', 0.85], [2, 'kick', 0.78], [1, 'snare', 0.98], [3, 'snare', 0.98]]) },
            normal: { bar: all(hats(EIGHTH, 0.36), [[0, 'kick', 0.9], [2, 'kick', 0.82], [2.5, 'kick', 0.58], [1, 'snare', 1], [3, 'snare', 1], [1.5, 'snare', 0.3], [3.5, 'snare', 0.3]]) }
          }
        },
        {
          id: 'eighth-fill', title: '八分加花', desc: '前三小节保持律动，最后一小节用八分音符从军鼓走到低音通鼓。', bpm: 80, cover: 'pulse', icon: 'star',
          lessonChart: {
            easy: { bar: EIGHTH_GROOVE, fill: FILL_8 },
            normal: { bar: EIGHTH_GROOVE_NORMAL, fill: all([[0, 'kick', 0.9]], FILL_8) }
          }
        },
        {
          id: 'eighth-crash', title: '给乐句一个开头', desc: '吊镲每隔两小节响一次，给乐句一个明亮的开头。', bpm: 88, cover: 'moon', icon: 'crown',
          lessonChart: {
            easy: { bars: [CRASH_BAR, EIGHTH_GROOVE, CRASH_BAR, EIGHTH_GROOVE] },
            normal: { bars: [CRASH_BAR_NORMAL, EIGHTH_GROOVE_NORMAL, CRASH_BAR_NORMAL, EIGHTH_GROOVE_NORMAL] }
          }
        },
        {
          id: 'eighth-groove', title: '八分律动完整版', desc: '底鼓切分、军鼓重音和一段加花，八分音符的完整一段。', bpm: 92, cover: 'neon', icon: 'play',
          lessonChart: {
            easy: {
              bars: [
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.92], [1.5, 'kick', 0.6], [2, 'kick', 0.84], [1, 'snare', 0.85], [3, 'snare', 0.85]]),
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.92], [1.5, 'kick', 0.6], [2, 'kick', 0.84], [1, 'snare', 0.85], [3, 'snare', 0.85]]),
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.92], [1.5, 'kick', 0.6], [2, 'kick', 0.84], [1, 'snare', 0.85], [3, 'snare', 0.85]]),
                FILL_8
              ]
            },
            normal: {
              bars: [
                all(hats(EIGHTH, 0.42), [[0, 'kick', 0.94], [1.5, 'kick', 0.64], [2, 'kick', 0.86], [2.5, 'kick', 0.56], [1, 'snare', 0.9], [3, 'snare', 0.9], [3.5, 'snare', 0.3]]),
                all(hats(EIGHTH, 0.42), [[0, 'kick', 0.94], [1.5, 'kick', 0.64], [2, 'kick', 0.86], [2.5, 'kick', 0.56], [1, 'snare', 0.9], [3, 'snare', 0.9], [3.5, 'snare', 0.3]]),
                all(hats(EIGHTH, 0.42), [[0, 'kick', 0.94], [1.5, 'kick', 0.64], [2, 'kick', 0.86], [2.5, 'kick', 0.56], [1, 'snare', 0.9], [3, 'snare', 0.9], [3.5, 'snare', 0.3]]),
                all([[0, 'kick', 0.9]], FILL_8)
              ]
            }
          }
        }
      ]
    },
    {
      id: 'sixteenths', num: '03', title: '十六分音符', en: 'SIXTEENTH NOTES',
      desc: '一拍四下，踩镲连成线，底鼓和重音开始移动。',
      lessons: [
        {
          id: 'sixteenth-hat', title: '十六分踩镲', desc: '一拍敲四下，踩镲连成一条细密的线。', bpm: 68, cover: 'moon', icon: 'levels',
          lessonChart: {
            easy: { bar: all(hats(SIXTEENTH, 0.32), [[0, 'kick', 0.9], [2, 'kick', 0.82], [1, 'snare', 0.85], [3, 'snare', 0.85]]) },
            normal: { bar: all(hats(SIXTEENTH, 0.38), [[0, 'kick', 0.92], [2, 'kick', 0.84], [2.75, 'kick', 0.6], [1, 'snare', 0.88], [3, 'snare', 0.88]]) }
          }
        },
        {
          id: 'sixteenth-kick', title: '十六分底鼓', desc: '底鼓落在十六分的位置上，找到“哒—哒哒”的推进感。', bpm: 72, cover: 'neon', icon: 'bolt',
          lessonChart: {
            easy: { bar: all(hats(EIGHTH, 0.4), [[0, 'kick', 0.9], [0.75, 'kick', 0.62], [2, 'kick', 0.84], [2.75, 'kick', 0.62], [1, 'snare', 0.85], [3, 'snare', 0.85]]) },
            normal: { bar: all(hats(EIGHTH, 0.38), [[0, 'kick', 0.92], [0.75, 'kick', 0.64], [1.5, 'kick', 0.58], [2, 'kick', 0.86], [2.75, 'kick', 0.64], [3.5, 'kick', 0.56], [1, 'snare', 0.88], [3, 'snare', 0.88]]) }
          }
        },
        {
          id: 'sixteenth-accent', title: '重音移位', desc: '重音从第 1 个十六分开始，一小节挪一次位置，听出重音在走。', bpm: 70, cover: 'pulse', icon: 'target',
          lessonChart: {
            easy: { bars: [accentBar(0, 0.3, 0.7), accentBar(0.5, 0.3, 0.72), accentBar(1, 0.3, 0.74), accentBar(1.5, 0.3, 0.76)] },
            normal: { bars: [0, 0.5, 1, 1.5].map(function (accent, i) { return all(accentBar(accent, 0.34, 0.78 + i * 0.02), [[3.5, 'kick', 0.6]]); }) }
          }
        },
        {
          id: 'sixteenth-fill', title: '十六分加花', desc: '最后一小节用十六分音符从军鼓滚到低音通鼓，把句子收住。', bpm: 72, cover: 'city', icon: 'star',
          lessonChart: {
            easy: { bar: EIGHTH_GROOVE, fill: FILL_16 },
            normal: { bar: EIGHTH_GROOVE_NORMAL, fill: FILL_16 }
          }
        },
        {
          id: 'sixteenth-groove', title: '十六分律动完整版', desc: '十六分踩镲、切分底鼓和十六分加花，合成一段完整的律动。', bpm: 76, cover: 'sunset', icon: 'drums',
          lessonChart: {
            easy: {
              bars: [
                all(hats(SIXTEENTH, 0.34), [[0, 'kick', 0.92], [1.5, 'kick', 0.64], [2, 'kick', 0.84], [1, 'snare', 0.88], [3, 'snare', 0.88]]),
                all(hats(SIXTEENTH, 0.34), [[0, 'kick', 0.92], [1.5, 'kick', 0.64], [2, 'kick', 0.84], [2.75, 'kick', 0.6], [1, 'snare', 0.88], [3, 'snare', 0.88]]),
                all(hats(SIXTEENTH, 0.34), [[0, 'kick', 0.92], [1.5, 'kick', 0.64], [2, 'kick', 0.84], [1, 'snare', 0.88], [3, 'snare', 0.88]]),
                FILL_16
              ]
            },
            normal: {
              bars: [
                all(hats(SIXTEENTH, 0.4), [[0, 'kick', 0.94], [1.5, 'kick', 0.68], [2, 'kick', 0.86], [1, 'snare', 0.92], [3, 'snare', 0.92], [1.75, 'snare', 0.3], [3.75, 'snare', 0.3]]),
                all(hats(SIXTEENTH, 0.4), [[0, 'kick', 0.94], [1.5, 'kick', 0.68], [2, 'kick', 0.86], [2.75, 'kick', 0.62], [1, 'snare', 0.92], [3, 'snare', 0.92], [1.75, 'snare', 0.3], [3.75, 'snare', 0.3]]),
                all(hats(SIXTEENTH, 0.4), [[0, 'kick', 0.94], [1.5, 'kick', 0.68], [2, 'kick', 0.86], [1, 'snare', 0.92], [3, 'snare', 0.92], [1.75, 'snare', 0.3], [3.75, 'snare', 0.3]]),
                all([[0, 'kick', 0.9]], FILL_16)
              ]
            }
          }
        }
      ]
    },
    {
      id: 'triplets', num: '04', title: '三连音与摇摆', en: 'TRIPLETS & SHUFFLE',
      desc: '一拍分成三下，再拿掉中间一下，就有了摇摆的感觉。',
      lessons: [
        {
          id: 'triplet-hat', title: '一拍三下', desc: '踩镲每拍平均敲三下，数“1 2 3、2 2 3”，和八分音符换着听。', bpm: 70, cover: 'blue', icon: 'levels',
          lessonChart: {
            easy: { bars: [EIGHTH_GROOVE, TRIPLET_GROOVE, EIGHTH_GROOVE, TRIPLET_GROOVE] },
            normal: {
              bars: [
                TRIPLET_GROOVE,
                all(TRIPLET_GROOVE, [[5 / 3, 'kick', 0.6]]),
                TRIPLET_GROOVE,
                all(TRIPLET_GROOVE, [[5 / 3, 'kick', 0.6], [11 / 3, 'kick', 0.58]])
              ]
            }
          }
        },
        {
          id: 'triplet-accent', title: '三连音重音', desc: '三连音里有一下换到军鼓上：先在第一下，再挪到第二下、第三下。', bpm: 66, cover: 'moon', icon: 'target',
          lessonChart: {
            easy: { bars: [tripletAccent(0), tripletAccent(1), tripletAccent(2), tripletAccent(0)] },
            normal: { bars: [tripletAccent(0, true), tripletAccent(1, true), tripletAccent(2, true), tripletAccent(0, true)] }
          }
        },
        {
          id: 'shuffle', title: 'Shuffle 摇摆', desc: '三连音拿掉中间一下，就是“咚—哒、咚—哒”的摇摆；最后一小节用三连音加花收尾。', bpm: 84, cover: 'sunset', icon: 'speaker',
          lessonChart: {
            easy: { bars: [TRIPLET_GROOVE, SHUFFLE_GROOVE, SHUFFLE_GROOVE, FILL_T] },
            normal: { bars: [all(CRASH_SHUFFLE, [[8 / 3, 'kick', 0.6]]), SHUFFLE_KICK, SHUFFLE_KICK, all([[0, 'kick', 0.9]], FILL_T)] }
          }
        }
      ]
    },
    {
      id: 'grooves', num: '05', title: '律动与风格', en: 'GROOVES & STYLES',
      desc: '四踩、切分、放克和摇滚，把学到的节奏放进真实的律动。',
      lessons: [
        {
          id: 'four-floor', title: '四踩律动', desc: '底鼓每拍都敲，踩镲只落在“和”上，舞曲里最常见的律动。', bpm: 100, cover: 'neon', icon: 'wave',
          lessonChart: {
            easy: { bar: all([[0, 'kick', 0.92], [1, 'kick', 0.86], [2, 'kick', 0.9], [3, 'kick', 0.86]], hats([0.5, 1.5, 2.5, 3.5], 0.5)) },
            normal: { bar: all([[0, 'kick', 0.94], [1, 'kick', 0.88], [2, 'kick', 0.92], [3, 'kick', 0.88], [1, 'snare', 0.9], [3, 'snare', 0.9]], hats([0.5, 1.5, 2.5, 3.5], 0.52)) }
          }
        },
        {
          id: 'syncopation', title: '反拍上的军鼓', desc: '军鼓落在“和”的位置，底鼓守住第一拍，节奏就有了切分感。', bpm: 96, cover: 'blue', icon: 'target',
          lessonChart: {
            easy: { bar: all(hats(EIGHTH, 0.42), [[0, 'kick', 0.92], [2, 'kick', 0.82], [0.5, 'snare', 0.88], [1.5, 'snare', 0.82], [3.5, 'snare', 0.88]]) },
            normal: { bar: all(hats(EIGHTH, 0.4), [[0, 'kick', 0.94], [2, 'kick', 0.84], [2.5, 'kick', 0.6], [0.5, 'snare', 0.92], [1.5, 'snare', 0.84], [3.5, 'snare', 0.92]]) }
          }
        },
        {
          id: 'funk-groove', title: '放克切分', desc: '底鼓落在十六分的位置，军鼓加上轻轻的装饰音，让律动有弹性。', bpm: 84, cover: 'pulse', icon: 'bolt',
          lessonChart: {
            easy: { bar: all(hats(EIGHTH, 0.4), [[0, 'kick', 0.92], [0.75, 'kick', 0.62], [2.5, 'kick', 0.7], [1, 'snare', 0.92], [3, 'snare', 0.92]]) },
            normal: { bar: all(hats(EIGHTH, 0.38), [[0, 'kick', 0.94], [0.75, 'kick', 0.64], [2.5, 'kick', 0.7], [2.75, 'kick', 0.6], [1, 'snare', 0.95], [3, 'snare', 0.95], [1.75, 'snare', 0.3], [3.75, 'snare', 0.3]]) }
          }
        },
        {
          id: 'rock-drive', title: '摇滚推进', desc: '八分踩镲推着走，底鼓在第三拍后半再补一下，音乐往前冲。', bpm: 110, cover: 'pulse', icon: 'star',
          lessonChart: {
            easy: {
              bars: [
                all([[0, 'crash', 0.9]], hats([0.5, 1, 1.5, 2, 2.5, 3, 3.5], 0.46), [[0, 'kick', 0.95], [2, 'kick', 0.9], [2.5, 'kick', 0.62], [1, 'snare', 0.9], [3, 'snare', 0.9]]),
                all(hats(EIGHTH, 0.46), [[0, 'kick', 0.95], [2, 'kick', 0.9], [2.5, 'kick', 0.62], [1, 'snare', 0.9], [3, 'snare', 0.9]]),
                all(hats(EIGHTH, 0.46), [[0, 'kick', 0.95], [2, 'kick', 0.9], [2.5, 'kick', 0.62], [1, 'snare', 0.9], [3, 'snare', 0.9]]),
                all(hats(EIGHTH, 0.46), [[0, 'kick', 0.95], [2, 'kick', 0.9], [2.5, 'kick', 0.62], [1, 'snare', 0.9], [3, 'snare', 0.9]])
              ]
            },
            normal: {
              bars: [
                all([[0, 'crash', 0.92]], hats([0.5, 1, 1.5, 2, 2.5, 3, 3.5], 0.44), [[0, 'kick', 0.96], [2, 'kick', 0.92], [2.5, 'kick', 0.66], [3.5, 'kick', 0.58], [1, 'snare', 0.92], [3, 'snare', 0.92]]),
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.96], [2, 'kick', 0.92], [2.5, 'kick', 0.66], [3.5, 'kick', 0.58], [1, 'snare', 0.92], [3, 'snare', 0.92]]),
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.96], [2, 'kick', 0.92], [2.5, 'kick', 0.66], [3.5, 'kick', 0.58], [1, 'snare', 0.92], [3, 'snare', 0.92]]),
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.96], [2, 'kick', 0.92], [2.5, 'kick', 0.66], [3.5, 'kick', 0.58], [1, 'snare', 0.92], [3, 'snare', 0.92]])
              ]
            }
          }
        },
        {
          id: 'final-groove', title: '毕业律动', desc: '把课程里学过的切分、重音和加花，放进同一段四小节。', bpm: 86, cover: 'neon', icon: 'crown',
          lessonChart: {
            easy: {
              bars: [
                all([[0, 'crash', 0.9]], hats([0.5, 1, 1.5, 2, 2.5, 3, 3.5], 0.44), [[0, 'kick', 0.92], [2, 'kick', 0.84], [1, 'snare', 0.88], [3, 'snare', 0.88]]),
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.92], [1.5, 'kick', 0.62], [2, 'kick', 0.84], [1, 'snare', 0.88], [3, 'snare', 0.88]]),
                all(hats(EIGHTH, 0.44), [[0, 'kick', 0.92], [1.5, 'kick', 0.62], [2.75, 'kick', 0.6], [1, 'snare', 0.9], [3, 'snare', 0.9], [3.5, 'snare', 0.32]]),
                FILL_16
              ]
            },
            normal: {
              bars: [
                all([[0, 'crash', 0.92]], hats([0.5, 1, 1.5, 2, 2.5, 3, 3.5], 0.42), [[0, 'kick', 0.94], [2, 'kick', 0.86], [2.5, 'kick', 0.58], [1, 'snare', 0.92], [3, 'snare', 0.92]]),
                all(hats(EIGHTH, 0.42), [[0, 'kick', 0.94], [1.5, 'kick', 0.64], [2, 'kick', 0.86], [2.5, 'kick', 0.56], [1, 'snare', 0.92], [3, 'snare', 0.92], [3.5, 'snare', 0.3]]),
                all(hats(EIGHTH, 0.42), [[0, 'kick', 0.94], [1.5, 'kick', 0.64], [2.75, 'kick', 0.62], [3.5, 'kick', 0.55], [1, 'snare', 0.92], [3, 'snare', 0.92], [1.75, 'snare', 0.3]]),
                all([[0, 'kick', 0.9]], FILL_16)
              ]
            }
          }
        }
      ]
    }
  ];

  // A flat list in course order: the app draws it chapter by chapter with these same indexes.
  var lessons = [];
  chapters.forEach(function (chapter, chapterIndex) {
    chapter.lessons.forEach(function (lesson, indexInChapter) {
      lesson.chapterId = chapter.id;
      lesson.chapterIndex = chapterIndex;
      lesson.indexInChapter = indexInChapter;
      lesson.index = lessons.length;
      lessons.push(lesson);
    });
  });

  var byId = new Map();
  lessons.forEach(function (lesson) { byId.set(lesson.id, lesson); });

  function lessonById(id) { return byId.get(id) || null; }

  // 把一关的谱面展开成引擎能播放的提示：[[整段中的拍位置, 鼓区, 强弱], ...]。
  // 有 lessonChart 的关卡用它；原来的六关没有，返回 null，交给引擎按 lesson id 生成。
  function notesFor(lesson, difficulty, bars) {
    var spec = lesson && lesson.lessonChart && (lesson.lessonChart[difficulty === 'normal' ? 'normal' : 'easy'] || lesson.lessonChart.easy);
    if (!spec) return null;
    var count = Math.max(1, Math.round(bars || lesson.bars || BARS));
    var out = [];
    for (var bar = 0; bar < count; bar += 1) {
      var steps = null;
      if (Array.isArray(spec.bars)) steps = spec.bars[bar] || spec.bar || spec.bars[spec.bars.length - 1];
      else steps = bar === count - 1 && Array.isArray(spec.fill) ? spec.fill : spec.bar;
      if (!Array.isArray(steps)) continue;
      steps.forEach(function (step) {
        if (!Array.isArray(step)) return;
        var position = Number(step[0]);
        if (!Number.isFinite(position) || position < 0 || position >= 4) return;
        var velocity = Number(step[2]);
        out.push([bar * 4 + position, step[1], Number.isFinite(velocity) ? velocity : 0.75]);
      });
    }
    return out;
  }

  // 我的记录里，达到 PASS 的关卡算完成。只认 lesson 字段：曲库里也有一首 id 为 pulse 的曲子。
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

  // 接下来该练的一关：第一关还没完成的关卡（按顺序解锁，所以它就是当前可玩的那一关）。
  function nextLesson(completed) {
    for (var i = 0; i < lessons.length; i += 1) if (!(completed && completed.has(lessons[i].id))) return lessons[i];
    return null;
  }

  return {
    PASS: PASS, chapters: chapters, lessons: lessons,
    lessonById: lessonById, notesFor: notesFor,
    completedSet: completedSet, isUnlocked: isUnlocked, progress: progress, nextLesson: nextLesson
  };
});
