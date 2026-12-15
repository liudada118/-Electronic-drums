/* Complete recordings, files unmodified, distributed with the required CC BY 4.0 credits.
   mp3.frames is the number of MPEG audio frames in the file: the guided mode needs it to keep the
   drum cues aligned after a pause (see sync-player.js). tests/full-track-charts.test.cjs checks it.
   An entry with internal:true is not licensed: it is for trying the app inside the team only, its
   audio file is not in git, and the app shows `notice` and `processing` in place of licence credits
   (see MUSIC-LICENSES.md). */
window.BeatFullTrackCatalog = [
  {
    id:'funkorama', title:'Funkorama', artist:'Kevin MacLeod', bpm:101, duration:201,
    mp3:{frames:7712, sampleRate:44100},
    src:'assets/music/funkorama.mp3', cover:'city', genre:'放克', creditSite:'incompetech.com',
    licenseName:'Creative Commons: By Attribution 4.0',
    description:'清晰的鼓组与贝斯律动，速度稳定，适合跟着敲。',
    sourceUrl:'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100474',
    license:'CC BY 4.0', licenseUrl:'https://creativecommons.org/licenses/by/4.0/'
  },
  {
    id:'carefree', title:'Carefree', artist:'Kevin MacLeod', bpm:96, duration:205,
    mp3:{frames:7853, sampleRate:44100},
    src:'assets/music/carefree.mp3', cover:'sunset', genre:'轻快配乐', creditSite:'incompetech.com',
    licenseName:'Creative Commons: By Attribution 4.0',
    description:'轻快的尤克里里与打击乐，放松双手，找到舒服的拍子。',
    sourceUrl:'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1400037',
    license:'CC BY 4.0', licenseUrl:'https://creativecommons.org/licenses/by/4.0/'
  },
  {
    id:'tianwailaiwu', title:'天外来物', artist:'薛之谦', bpm:68, duration:257,
    mp3:{frames:9849, sampleRate:44100},
    src:'assets/music/tianwailaiwu.mp3', cover:'moon', genre:'内部演示 · 去鼓伴奏',
    description:'慢速抒情。原曲的鼓声已经去掉，鼓的部分交给你来敲。',
    internal:true, notice:'内部演示 · 未获版权方授权，不得对外分发',
    processing:'伴奏由原曲去除鼓声后重新编码'
  },
  {
    id:'tme-wozhende', title:'我真的受伤了', artist:'王冕', bpm:78, duration:231,
    mp3:{frames:8869, sampleRate:44100},
    src:'assets/music/tme-wozhende.mp3', cover:'blue', genre:'内部演示 · 去鼓伴奏',
    description:'中慢速流行。原曲的鼓声已经去掉，副歌的律动交给你来敲。',
    internal:true, notice:'内部演示 · 未获版权方授权，不得对外分发',
    processing:'伴奏由原曲去除鼓声后重新编码'
  },
  {
    id:'tme-nanhai', title:'男孩', artist:'宇西', bpm:69, duration:321,
    mp3:{frames:12291, sampleRate:44100},
    src:'assets/music/tme-nanhai.mp3', cover:'sunset', genre:'内部演示 · 去鼓伴奏',
    description:'慢速民谣，整首五分多钟。原曲的鼓声已经去掉，从轻轻的底鼓一直敲到最后的副歌。',
    internal:true, notice:'内部演示 · 未获版权方授权，不得对外分发',
    processing:'伴奏由原曲去除鼓声后重新编码'
  }
];
