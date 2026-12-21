/* BeatDrumSongs: the drum side's 原创跟练, short original play-alongs.

   Each song is a groove of BeatEngine.createChart (`pattern`, see PATTERNS in engine.js) at its own tempo and
   length; app.js lists and plays them, tools/export-charts.cjs builds the account service's charts from the
   same list, so a song added here is on the leaderboard once the charts are exported again.
   Ids: letters, digits and '-', never starting with 'piano-' (those are the piano's) and never a course
   lesson's id. The cover is assets/cover-<id>.svg (tools/make-covers.cjs draws the missing ones). */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BeatDrumSongs = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var SONGS = [
    // The first six, as they have always been (their charts and leaderboards stay the same).
    { id: 'sunset', title: '日落慢拍', en: 'SUNSET GROOVE', genre: '流行', bpm: 90, bars: 8, pattern: 'pop', level: 1, desc: '让第一拍，落在喜欢的节奏里。' },
    { id: 'neon', title: '霓虹漫游', en: 'NEON WALK', genre: '电子', bpm: 110, bars: 8, pattern: 'electro', level: 2, desc: '跟着合成器，走进夜色。' },
    { id: 'city', title: '城市律动', en: 'CITY IN MOTION', genre: '放克', bpm: 100, bars: 8, pattern: 'funk', level: 2, desc: '在轻与重之间，找到律动。' },
    { id: 'moon', title: '月光电台', en: 'MOONLIGHT RADIO', genre: '轻松', bpm: 75, bars: 8, pattern: 'lofi', level: 1, desc: '放慢一点，听见每一次敲击。' },
    { id: 'pulse', title: '心跳引力', en: 'PULSE THEORY', genre: '摇滚', bpm: 120, bars: 8, pattern: 'rock', level: 3, desc: '让坚定的鼓点，带你向前。' },
    { id: 'blue', title: '蓝调午后', en: 'BLUE AFTERNOON', genre: '轻松', bpm: 85, bars: 8, pattern: 'jazz', level: 2, desc: '一次轻松的节奏小旅行。' },

    // 流行
    { id: 'morning', title: '晨光跑道', en: 'MORNING RUNWAY', genre: '流行', bpm: 96, bars: 8, pattern: 'pop', level: 1, desc: '清晨出发，一步踩一拍。' },
    { id: 'kite', title: '风筝线', en: 'KITE STRING', genre: '流行', bpm: 72, bars: 8, pattern: 'ballad', level: 1, desc: '慢慢放线，稳稳落在每一拍上。' },
    { id: 'soda', title: '汽水糖', en: 'SODA CANDY', genre: '流行', bpm: 112, bars: 8, pattern: 'motown', level: 2, desc: '跳跳的军鼓，甜甜的律动。' },
    { id: 'starlight', title: '星光合唱', en: 'STARLIGHT CHORUS', genre: '流行', bpm: 80, bars: 16, pattern: 'ballad', level: 2, desc: '一段更长的抒情，从轻敲到饱满。' },
    { id: 'sea-breeze', title: '夏日海风', en: 'SEA BREEZE', genre: '流行', bpm: 104, bars: 12, pattern: 'pop', level: 1, desc: '十二小节，吹着风把节奏走完。' },
    { id: 'balloon', title: '气球派对', en: 'BALLOON PARTY', genre: '流行', bpm: 124, bars: 8, pattern: 'motown', level: 3, desc: '快一点的拍手节奏，派对开始了。' },

    // 电子
    { id: 'laser', title: '激光舞池', en: 'LASER FLOOR', genre: '电子', bpm: 116, bars: 8, pattern: 'disco', level: 1, desc: '每一拍都有底鼓，跟着舞池一起踩。' },
    { id: 'mirror-ball', title: '镜面球', en: 'MIRROR BALL', genre: '电子', bpm: 124, bars: 16, pattern: 'disco', level: 2, desc: '反拍的踩镲，让灯光转起来。' },
    { id: 'circuit', title: '电路板', en: 'CIRCUIT BOARD', genre: '电子', bpm: 126, bars: 8, pattern: 'techno', level: 2, desc: '四拍底鼓稳如时钟，信号一路传下去。' },
    { id: 'night-metro', title: '午夜地铁', en: 'NIGHT METRO', genre: '电子', bpm: 132, bars: 16, pattern: 'techno', level: 3, desc: '列车不停，十六小节一口气敲完。' },
    { id: 'orbit', title: '轨道漫步', en: 'ORBIT WALK', genre: '电子', bpm: 128, bars: 8, pattern: 'breakbeat', level: 3, desc: '碎拍的底鼓，在失重里找到落点。' },
    { id: 'glacier', title: '冰川回声', en: 'GLACIER ECHO', genre: '电子', bpm: 140, bars: 8, pattern: 'halftime', level: 2, desc: '速度很快，军鼓却只在第三拍落下。' },

    // 放克
    { id: 'bounce', title: '弹跳步', en: 'BOUNCE STEP', genre: '放克', bpm: 96, bars: 8, pattern: 'funk', level: 2, desc: '膝盖跟着弹起来，律动就对了。' },
    { id: 'velvet', title: '天鹅绒', en: 'VELVET GROOVE', genre: '放克', bpm: 88, bars: 8, pattern: 'neosoul', level: 3, desc: '轻轻的装饰音，藏在军鼓的缝隙里。' },
    { id: 'cocoa', title: '可可工坊', en: 'COCOA WORKSHOP', genre: '放克', bpm: 82, bars: 12, pattern: 'neosoul', level: 2, desc: '慢一点的灵魂乐，敲出浓浓的味道。' },
    { id: 'brass', title: '铜管街角', en: 'BRASS CORNER', genre: '放克', bpm: 100, bars: 8, pattern: 'linear', level: 3, desc: '每次只敲一个鼓，左右手轮流接力。' },

    // 轻松
    { id: 'rain', title: '窗边小雨', en: 'RAIN ON GLASS', genre: '轻松', bpm: 70, bars: 8, pattern: 'lofi', level: 1, desc: '雨点很慢，一下一下数着敲。' },
    { id: 'tea', title: '午后红茶', en: 'AFTERNOON TEA', genre: '轻松', bpm: 78, bars: 8, pattern: 'chillhop', level: 1, desc: '泡一杯茶，跟着叮叮镲慢慢摇。' },
    { id: 'reading-room', title: '安静阅览室', en: 'QUIET READING ROOM', genre: '轻松', bpm: 72, bars: 12, pattern: 'chillhop', level: 2, desc: '轻轻翻页，最后一拍留一个小装饰。' },
    { id: 'cloud', title: '云朵枕头', en: 'CLOUD PILLOW', genre: '轻松', bpm: 66, bars: 8, pattern: 'lofi', level: 1, desc: '最慢的一首，适合热身。' },

    // 摇滚
    { id: 'storm', title: '风暴公路', en: 'STORM HIGHWAY', genre: '摇滚', bpm: 132, bars: 8, pattern: 'rock', level: 3, desc: '油门踩到底，通鼓过门冲过去。' },
    { id: 'rehearsal', title: '车库排练', en: 'GARAGE REHEARSAL', genre: '摇滚', bpm: 144, bars: 8, pattern: 'punk', level: 3, desc: '最快的一首，底鼓军鼓来回交替。' },
    { id: 'skate', title: '滑板少年', en: 'SKATE KID', genre: '摇滚', bpm: 138, bars: 8, pattern: 'punk', level: 2, desc: '速度很快，基础谱只有底鼓和军鼓。' },
    { id: 'gallop', title: '草原奔马', en: 'PRAIRIE GALLOP', genre: '摇滚', bpm: 116, bars: 8, pattern: 'gallop', level: 3, desc: '哒哒哒的马蹄声，全靠底鼓。' },
    { id: 'steam', title: '蒸汽机车', en: 'STEAM ENGINE', genre: '摇滚', bpm: 112, bars: 8, pattern: 'train', level: 2, desc: '军鼓一路连敲，像火车在铁轨上。' },
    { id: 'stadium', title: '体育场之光', en: 'STADIUM LIGHTS', genre: '摇滚', bpm: 76, bars: 8, pattern: 'halftime', level: 1, desc: '大而慢的节奏，每一下都要敲响。' },

    // 嘻哈
    { id: 'block', title: '街区节拍', en: 'BLOCK BEAT', genre: '嘻哈', bpm: 90, bars: 8, pattern: 'boombap', level: 2, desc: '老派嘻哈，底鼓在反拍上点一下。' },
    { id: 'high-tops', title: '高帮鞋', en: 'HIGH TOPS', genre: '嘻哈', bpm: 72, bars: 8, pattern: 'trap', level: 3, desc: '密密的踩镲，底鼓躲在缝里。' },
    { id: 'skyline', title: '天际线', en: 'SKYLINE FLOW', genre: '嘻哈', bpm: 78, bars: 8, pattern: 'trap', level: 3, desc: '十六分音符的踩镲，一口气别断。' },
    { id: 'graffiti', title: '涂鸦墙', en: 'GRAFFITI WALL', genre: '嘻哈', bpm: 96, bars: 8, pattern: 'breakbeat', level: 2, desc: '碎拍底鼓，像喷漆一样随性。' },

    // 拉丁
    { id: 'palm-beach', title: '椰林沙滩', en: 'PALM BEACH', genre: '拉丁', bpm: 120, bars: 8, pattern: 'bossa', level: 2, desc: '巴萨诺瓦的底鼓，踩在沙滩上。' },
    { id: 'corner-cafe', title: '街角咖啡', en: 'CORNER CAFE', genre: '拉丁', bpm: 100, bars: 8, pattern: 'bossa', level: 2, desc: '叮叮镲配轻轻的军鼓边击。' },
    { id: 'tango', title: '红裙探戈', en: 'RED TANGO', genre: '拉丁', bpm: 92, bars: 8, pattern: 'habanera', level: 2, desc: '哈巴涅拉的切分，一步一停。' },
    { id: 'carnival', title: '嘉年华之夜', en: 'CARNIVAL NIGHT', genre: '拉丁', bpm: 96, bars: 8, pattern: 'dembow', level: 2, desc: '热闹的切分军鼓，跟着人群一起跳。' },

    // 爵士
    { id: 'midnight-club', title: '午夜俱乐部', en: 'MIDNIGHT CLUB', genre: '爵士', bpm: 120, bars: 8, pattern: 'swing', level: 2, desc: '叮叮镲上的摇摆，长短长短。' },
    { id: 'walking-bass', title: '散步贝斯', en: 'WALKING BASS', genre: '爵士', bpm: 100, bars: 12, pattern: 'swing', level: 2, desc: '像贝斯一样一步一步走下去。' },
    { id: 'boogie', title: '布吉摇摆', en: 'BOOGIE TIME', genre: '爵士', bpm: 112, bars: 8, pattern: 'shuffle', level: 2, desc: '三连音的踩镲，摇起来。' },
    { id: 'roadhouse', title: '路边小馆', en: 'ROADHOUSE', genre: '爵士', bpm: 96, bars: 12, pattern: 'shuffle', level: 2, desc: '十二小节的摇摆，最后一下用军鼓收。' },
    { id: 'carousel', title: '旋转木马', en: 'CAROUSEL', genre: '爵士', bpm: 84, bars: 8, pattern: 'triplet', level: 2, desc: '一拍三下，像木马一圈圈转。' },

    // 世界
    { id: 'campfire', title: '篝火鼓圈', en: 'CAMPFIRE CIRCLE', genre: '世界', bpm: 100, bars: 8, pattern: 'tribal', level: 2, desc: '围着篝火，底鼓和通鼓一问一答。' },
    { id: 'canyon', title: '峡谷回声', en: 'CANYON ECHO', genre: '世界', bpm: 88, bars: 12, pattern: 'tribal', level: 2, desc: '三个通鼓轮流响，像山谷里的回声。' },
    { id: 'island', title: '小岛电台', en: 'ISLAND RADIO', genre: '世界', bpm: 76, bars: 8, pattern: 'rockers', level: 1, desc: '雷鬼的慢律动，军鼓落在第三拍。' },
    { id: 'fan-dance', title: '红扇舞', en: 'RED FAN DANCE', genre: '世界', bpm: 84, bars: 8, pattern: 'habanera', level: 1, desc: '慢慢的切分，跟着扇子转一圈。' },
    { id: 'cradle', title: '摇篮夜曲', en: 'CRADLE NIGHT', genre: '世界', bpm: 64, bars: 8, pattern: 'triplet', level: 1, desc: '很慢的三连音，像摇篮轻轻晃。' }
  ];

  SONGS.forEach(function (s) {
    s.artist = 'JQTempo'; s.status = 'ready'; s.cover = s.id;
  });
  return SONGS;
});
