/* JQTempo: playable songs and original rhythm exercises. */
(() => {
  'use strict';
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const paths = {
    library:'M4 4h6v16H4zM14 4h6v16h-6zM7 8v8M17 8v8',
    levels:'M4 18h4v-4h4v-4h4V6h4M4 6h4M6 4v4',
    drums:'M4 10c0-4 16-4 16 0v7c0 4-16 4-16 0zM4 10c0 4 16 4 16 0M8 2l9 5M16 2L7 7M8 13v5M16 13v5',
    history:'M4 10a8 8 0 1 1 1 8M4 4v6h6M12 7v5l3 2',
    person:'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
    folder:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    trophy:'M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
    users:'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 19v-1a4 4 0 0 0-3-3.9M15.5 3.6a3.5 3.5 0 0 1 0 6.8',
    play:'m9 5 11 7-11 7z', pause:'M8 5v14M16 5v14',
    arrow:'M4 12h15M14 7l5 5-5 5', chevron:'m9 5 7 7-7 7',
    back:'M20 12H5M10 7l-5 5 5 5', close:'m6 6 12 12M18 6 6 18',
    search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
    sort:'M4 6h12M4 12h8M4 18h4M18 8v12M15 17l3 3 3-3',
    heart:'M12 20S2 14 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 6-10 12-10 12',
    headphones:'M4 14v-3a8 8 0 0 1 16 0v3M4 12H2v7h4v-7zM20 12h2v7h-4v-7z',
    keys:'M3 5h18v14H3zM6 9h1M10 9h1M14 9h1M18 9h1M6 13h1M10 13h7',
    speaker:'m4 9 5 0 5-4v14l-5-4H4zM17 8c3 2 3 6 0 8',
    wave:'M3 10v4M7 6v12M12 3v18M17 7v10M21 10v4',
    reset:'M4 9a8 8 0 1 1 0 7M4 3v6h6', check:'m5 12 4 4L20 5',
    star:'m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
    target:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.5v1',
    miss:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9l6 6M15 9l-6 6',
    bolt:'M13 2 4 14h7l-1 8 9-12h-7z',
    lock:'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
    plus:'M12 5v14M5 12h14',
    crown:'M4 7l4 4 4-6 4 6 4-4-1.4 11H5.4L4 7zM6 21h12',
    setting:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
    info:'M12 8v1M12 12v5M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    phone:'M7 2h10v20H7zM11 18h2', download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
    piano:'M3 4h18v16H3zM7.5 13v7M12 13v7M16.5 13v7M6 4v9h3V4M10.5 4v9h3V4M15 4v9h3V4',
    music:'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    musicOff:'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM3 3l18 18',
    expand:'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', shrink:'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5'
  };
  const icon = (name, cls='') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.wave}"/></svg>`;
  // The eight pieces of the kit from the player's left to right, as their strips run across the drum mat (like the
  // keys of the piano side: drum-sensor.js ZONE_COLUMNS) and as they stand in the 3D kit of the game. The lanes, the
  // on-screen pads and the keys A S D F H J K L all follow this order, so every lane falls straight onto its own piece.
  const padInfo = [
    {id:'hat',name:'踩镲',short:'踩镲',en:'HI-HAT',key:'A',color:'#ffa24c',cymbal:true},
    {id:'crash',name:'碎音镲',short:'碎镲',en:'CRASH',key:'S',color:'#ffd66b',cymbal:true},
    {id:'snare',name:'军鼓',short:'军鼓',en:'SNARE',key:'D',color:'#34e0a1'},
    {id:'tomHi',name:'高音通鼓',short:'高通',en:'TOM 1',key:'F',color:'#ff5e9c'},
    {id:'kick',name:'底鼓',short:'底鼓',en:'KICK',key:'H',color:'#ff6b57'},
    {id:'tomMid',name:'中音通鼓',short:'中通',en:'TOM 2',key:'J',color:'#a78bfa'},
    {id:'tomLo',name:'低音通鼓',short:'低通',en:'TOM 3',key:'K',color:'#5b7cff'},
    {id:'ride',name:'叮叮镲',short:'叮镲',en:'RIDE',key:'L',color:'#57c7ff',cymbal:true}
  ];
  // Where each strip is printed on the mat (assets/drums/drums-face.webp, 2048 x 1176): left, top, width and height as
  // shares of the picture's width and height. Each strip covers four sensor columns from the top row to the bottom one.
  const MAT_ZONES={hat:[.2188,.0306,.0871,.9388],crash:[.3166,.0306,.0871,.9388],snare:[.4145,.0306,.0871,.9388],tomHi:[.5123,.0306,.0871,.9388],kick:[.6102,.0306,.0871,.9388],tomMid:[.708,.0306,.0871,.9388],tomLo:[.8059,.0306,.0871,.9388],ride:[.9037,.0306,.0871,.9388]};
  const padKeys=padInfo.map(p=>p.key).join(' ');
  // The game's kit (game-kit.js): a band under the judging line where each piece stands under its lane. For each piece,
  // how far down the band the centre of its playing surface sits and its radius as a share of the lane's width. As in a
  // real kit the cymbals hang high, the toms ride on the kick, the snare and the floor tom stand lower and the kick's
  // front head is at the bottom; the pieces are wider than their lanes, so neighbours overlap a little, as they do.
  const KIT_SPOTS={hat:{y:.42,size:.48},crash:{y:.2,size:.56},snare:{y:.62,size:.48},tomHi:{y:.36,size:.42},kick:{y:.72,size:.52},tomMid:{y:.36,size:.44},tomLo:{y:.62,size:.54},ride:{y:.24,size:.58}};
  // The band takes one and a half lane widths in height, at most 40 % of the stage and 300 px: what the stage has
  // beyond that goes to the lanes, which then show more of what is coming (the kit keeps its size, a little more of
  // its lower half goes under the stage's edge). Narrow lanes (a phone held
  // upright) are too small for a name over a piece, so there the names get a row of their own under the kit (room).
  // The 3D kit's picture reaches a little over the line (rise), so the tops of the cymbals show behind the lanes.
  const kitBand=(w,h)=>{const lane=w/padInfo.length,area=Math.round(Math.min(h*.4,300,Math.max(70,lane*1.5))),room=lane<64?22:0,hitY=h-area-room;return {lane,area,room,kitH:area+room,hitY,rise:Math.round(Math.min(lane*.5,hitY*.3))};};
  // Before there were eight pads the single tom was called 'tom'; old recordings and callers still say so.
  const padId=id=>id==='tom'?'tomMid':id;
  // The mat's back side (piano.js): eight keys, 1 (Do) to 1↑ (Do an octave up), played like the pads. A song or a
  // lesson of the piano carries piano:true, and everything that depends on the instrument asks lanesFor(item).
  const Piano=window.BeatPiano||null;
  const pianoKeys=Piano?Piano.KEYS.map(k=>({id:k.id,name:k.solfa,short:k.num,num:k.num,solfa:k.solfa,cn:k.cn,en:k.solfa.toUpperCase(),key:k.key,digit:k.digit,color:k.color,midi:k.midi})):[];
  const pianoSongs=Piano?Piano.SONGS:[],pianoLessons=Piano?Piano.LESSONS:[];
  const pianoKeyHint=pianoKeys.map(k=>k.key).join(' ');
  const isPianoPad=id=>pianoKeys.some(k=>k.id===id);
  const isPianoItemId=id=>String(id).startsWith('piano-');
  const lanesFor=item=>item?.piano?pianoKeys:padInfo;
  // Where 返回 leads from a play-along and its result: the page the item lives on now.
  const homeOf=item=>item?.lesson?'lessons':'library';
  const homeName=item=>item?.lesson?'关卡':'曲库';
  // 入门推荐: the song the library offers a beginner first.
  const starterSong='sunset';
  // 原创跟练 (drum-songs.js): short original play-alongs, each a groove of BeatEngine.createChart.
  const songs = window.BeatDrumSongs || [];
  // Complete recordings with a cue chart have their own tab alongside the original exercises.
  const fullItem=id=>{
    const track=(window.BeatFullTrackCatalog||[]).find(t=>t.id===id),chart=window.BeatFullTrackCharts?.[id];
    if(!track||!chart||!window.BeatSyncPlayer||typeof BeatEngine.createSongChart!=='function'||!/^assets\/music\/[a-z0-9-]+\.mp3$/.test(track.src))return null;
    return {id:`full-${track.id}`,fullTrack:track.id,title:track.title,artist:track.artist,en:`FULL SONG · ${track.artist}`.toUpperCase(),desc:track.description,bpm:Math.round(chart.bpm),cover:track.cover,status:'ready',src:track.src,mp3:track.mp3,duration:Number(track.duration)||0,chart,creditSite:track.creditSite||'',licenseName:track.licenseName||track.license||'',licenseUrl:/^https:\/\//.test(track.licenseUrl)?track.licenseUrl:'',notice:track.internal?String(track.notice||'内部演示 · 不得对外分发'):'',internal:track.internal===true};
  };
  // 闯关练习 is a course (course-data.js): chapters of lessons, each opened by passing the one before it.
  const course = window.BeatCourse;
  // 钢琴闯关 (piano-course.js) 与鼓的课程同形，两套课程共用同一份解锁与进度记录。
  const pianoCourse = window.BeatPianoCourse || null;
  const courseFor = id => (pianoCourse && pianoCourse.lessonById(id)) || course.lessonById(id);
  const courseOf = id => (pianoCourse && pianoCourse.lessonById(id)) ? pianoCourse : course;
  const lessons = course.lessons;
  const lessonItem = l => ({...l,lesson:l.id,bars:l.bars||4});
  // Signed in (account.js), favourites, history and the last recording live under the account's own keys
  // and follow the account; a guest keeps the plain keys, which signing in never touches.
  const storeKey = key => window.BeatAccount?.storageKey(key) ?? key;
  function readStore(key, fallback) { try {return JSON.parse(localStorage.getItem(storeKey(key))) ?? fallback;} catch{return fallback;} }
  function saveStore(key, value) { try{localStorage.setItem(storeKey(key),JSON.stringify(value));}catch{toast('浏览器未允许保存，本次仍可体验');return;} window.BeatAccount?.dataChanged(key); }
  const audio = new window.BeatAudio();
  // A recording saved by an earlier version: the old tom becomes the mid tom, anything unknown is dropped.
  function readRecording(){
    const saved=readStore('beatlab-recording',null);
    if(!saved||!Array.isArray(saved.notes)||!Number.isFinite(saved.duration))return null;
    const notes=saved.notes.filter(n=>n&&Number.isFinite(n.time)).map(n=>({...n,pad:padId(n.pad)})).filter(n=>padInfo.some(p=>p.id===n.pad)||isPianoPad(n.pad));
    return notes.length?{notes,duration:saved.duration}:null;
  }
  // 跟拍 / 跟手 (followFieldHTML): the one last chosen is kept on this device (not with the account). A first visit
  // gets 跟手, the one that waits for you: it is the way in, and 跟拍 is where a player goes once the song sits.
  const followModeKey='beatlab-follow-mode';
  function readFollowMode(){try{return localStorage.getItem(followModeKey)==='tap'?'tap':'hand';}catch{return 'hand';}}
  // 曲库与闯关练习共用一面乐器：同一张鼓垫，一面是八个鼓区，翻过来是八个琴键。记住上次翻到哪一面。
  const instrumentKey='beatlab-instrument';
  // A first visit opens on the piano (钢琴 comes first); a side chosen once is kept.
  function readInstrument(){try{return localStorage.getItem(instrumentKey)==='drum'?'drum':'piano';}catch{return 'piano';}}
  const state = {page:'library',filter:'全部',sort:'recommended',query:'',favorites:readStore('beatlab-favs',[]),history:readStore('beatlab-history',[]),volume:.65,kit:'studio',strength:.7,input:true,session:null,recording:false,record:[],lastRecording:readRecording(),replaying:false,metro:false,bpm:90,lastHit:0,musicVolume:.55,freeMode:'drum',pianoTab:'songs',pianoTone:'grand',follow:readFollowMode(),instrument:readInstrument()};
  // 我的作品 (works.js): the newest first, kept on this device. myTab: which list the 我的 page shows
  // (练习记录 first, the way this page was before). workId: the work whose replay is on screen.
  const works = window.BeatWorks;
  function readWorks(){const saved=readStore('beatlab-works',[]);return (Array.isArray(saved)?saved:[]).map(item=>works?.valid(item)).filter(Boolean);}
  state.works=readWorks();state.myTab='runs';state.workId=null;
  let toastTimer, replayTimer, replayFrame, recordingTimer, tickTimer, nextMetro=0, dialogItem=null, dialogGuest=false, lastResult=null, raf=0, canvasSize={w:0,h:0};
  let modalOptions = {difficulty:'easy',speed:1,follow:'tap'};
  // The result page settles a run by the player's own choice: null until 存本地 / 放弃 / 全网上榜 is pressed.
  // resultSubmitState: 'pending' while the account service is answering, then 'none' or the {ok, reason} answer.
  // resultIntroFor: the result whose entrance (count-up, grade, confetti) has been played; a page drawn again shows the end.
  let resultChoice=null, resultSubmitState=null, resultIntroFor=null;
  // The song dialog's circle invitation: the circles I am in, and the one public circle offered when I have none.
  // dialogCircleWanted: read again when the next dialog opens (a circle joined elsewhere since then counts).
  let dialogCircleLoading=false, dialogCircleCache=null, dialogCircleTicket=0, dialogCircleWanted=true;
  // The cover champions (基础 / 1× / 总榜): itemId -> {itemId, userId, nickname, score}, read at most every five minutes.
  // seenUserId / seenOnBoard: the signed-in person's public-board choice, whose change clears them.
  let championsAt=0, championsLoading=false, championsTicket=0, championsMap=new Map();
  let seenUserId=window.BeatAccount?.user?.id??null, seenOnBoard=window.BeatAccount?.user?.onBoard??null;
  const entry = new URLSearchParams(location.search);
  const viewportMeta=document.querySelector('meta[name="viewport"]');
  const normalViewport=viewportMeta.content;
  state.librarySource = entry.get('source') === 'full' ? 'full' : 'curated';
  if (entry.has('source') && entry.get('source') !== state.librarySource) {
    const url = new URL(location.href);
    url.searchParams.set('source', state.librarySource);
    history.replaceState(null, '', url);
  }
  const guideSeenKey = 'beatlab-free-guide-seen';
  let guideSeenThisVisit = false;
  // The piano side of free play has its own 琴键引导 (piano-guide.js), shown by itself on a first visit too.
  const pianoFreeGuideSeenKey = 'beatlab-free-piano-guide-seen';
  let pianoFreeGuideSeenThisVisit = false;
  let guideRequested = entry.get('guide') === '1';
  let trackAfterGuide = null;
  // 演奏指导 (play-guide.js): shown once, before the first play-along that is not a demonstration, and
  // openable any time from a song's dialog. The key carries a version, so a rebuilt guide is shown once again
  // (3: the drums' guide became the free page's 鼓位引导 plus the lanes, 2026-12-08).
  // The piano's guide is remembered on its own: a drummer still sees it the first time they play the piano.
  const playGuideSeenKey = 'beatlab-play-guide-seen-3', pianoGuideSeenKey = 'beatlab-piano-guide-seen-1';
  let playGuideSeenThisVisit = {drum:false,piano:false}, playGuidePage = '';
  if (guideRequested || entry.get('page') === 'free') state.page = 'free';
  // ?page=free&mode=piano opens free play on the piano (the drum guide always means the drums).
  if (Piano && !guideRequested && entry.get('mode') === 'piano') state.freeMode = 'piano';
  state.fullTrackId = window.BeatFullTrackCatalog?.[0]?.id || '';
  const esc = str => String(str).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const formatTime=t=>`${Math.floor(Math.max(0,t)/60)}:${String(Math.floor(Math.max(0,t)%60)).padStart(2,'0')}`;
  const cover=id=>Piano&&isPianoItemId(id)?Piano.cover(id):`assets/cover-${id}.svg`;
  const songDuration=s=>s.bars*4*60/s.bpm;
  // The cover's champion: the top of the agreed key (基础 / 1× / 总榜). Read only for a signed-in player: a guest
  // keeps the pages working with no account service at all. A failed read is not asked again straight away.
  // Cleared (a run accepted, the public-board choice changed) while a read is on its way: that answer is dropped and
  // the champions are read again.
  function clearChampions(){championsAt=0;championsMap=new Map();championsTicket++;}
  async function loadChampions(){
    const account=window.BeatAccount;
    if(!account?.configured||!account.user||typeof account.getChampions!=='function'||championsLoading||Date.now()-championsAt<300000)return;
    const ticket=championsTicket;let answer=null;
    championsLoading=true;
    try{answer=await account.getChampions('easy',1,'all');}catch(_){answer=null;}
    championsLoading=false;
    if(ticket!==championsTicket){loadChampions();return;}
    if(answer)championsMap=new Map((Array.isArray(answer.champions)?answer.champions:[]).filter(c=>c&&typeof c.itemId==='string'&&c.itemId&&typeof c.nickname==='string'&&c.nickname).map(c=>[c.itemId,c]));
    championsAt=Date.now();
    paintCoverChampions();
  }
  // A cover wrapper carries data-cover-id (the song's board id); its badge is drawn with the cards when the champions
  // are already known, and put in afterwards when they arrive. No champion, no badge.
  const championHTML=id=>{const c=id?championsMap.get(id):null;if(!c)return'';return `<span class="cover-champion" title="总榜榜首（基础 · 1×）：${esc(c.nickname)}${Number.isFinite(c.score)?` · ${c.score} 分`:''}">${icon('crown')}<span>${esc(c.nickname)}</span></span>`;};
  function paintCoverChampions(){$$('[data-cover-id]').forEach(wrap=>{$('.cover-champion',wrap)?.remove();wrap.insertAdjacentHTML('beforeend',championHTML(wrap.dataset.coverId));});}
  function toast(message) {const el=$('#toast');el.textContent=message;el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),2700);}
  // 关闭音乐 in the game's header: the song, or the accompaniment under the drums and keys, is silent; the drums,
  // the keys and a lesson's click still sound. Remembered on this device, for every song.
  const musicKey='beatlab-music';
  let musicOn=(()=>{try{return localStorage.getItem(musicKey)!=='off';}catch{return true;}})();
  function setMusic(on){
    musicOn=!!on;try{localStorage.setItem(musicKey,musicOn?'on':'off');}catch{/* this visit only */}
    audio.setAccompaniment?.(musicOn);state.session?.music?.setVolume(musicOn?state.musicVolume:0);
    $$('[data-action="toggle-music"]').forEach(b=>{b.classList.toggle('off',!musicOn);b.setAttribute('aria-pressed',String(!musicOn));b.setAttribute('aria-label',musicOn?'关闭音乐':'打开音乐');b.title=musicOn?'关闭音乐，只留鼓声或琴声':'打开音乐';b.innerHTML=icon(musicOn?'music':'musicOff');});
  }
  const musicToggleHTML=()=>`<button class="icon-btn music-toggle${musicOn?'':' off'}" data-action="toggle-music" aria-pressed="${!musicOn}" aria-label="${musicOn?'关闭音乐':'打开音乐'}" title="${musicOn?'关闭音乐，只留鼓声或琴声':'打开音乐'}">${icon(musicOn?'music':'musicOff')}</button>`;
  const gameVolumeHTML=()=>`<label class="game-volume" title="音量">${icon('speaker')}<span class="sr-only">音量</span><input type="range" id="game-volume" min="0" max="100" value="${Math.round(state.volume*100)}"></label>`;
  async function enableAudio(){try{await audio.unlock();audio.setVolume(state.volume);audio.setKit(state.kit);audio.setPianoTone?.(state.pianoTone);return true;}catch(e){toast('声音未能启动，请点击声音设置重试');return false;}}
  // One way to sound a pad or a key, scheduled or now.
  function playSound(id,velocity,when){const k=pianoKeys.find(k=>k.id===id);return k?audio.piano(k.midi,velocity,when):audio.hit(id,velocity,when);}
  // What the pads and keys play right now: the piano on its own pages, the drums everywhere else.
  // pendingItem: the song or lesson being set up (its dialog, the reminders before it, the sensor panel opened from
  // them), from openItem() until it starts, the page is left, or its dialog is closed without starting.
  // The drum play guide (play-guide.js) is always drums, whatever page it opens on.
  let pendingItem=null;
  function currentInstrument(){if(window.BeatPlayGuide?.isOpen)return'drum';if(['game','result'].includes(state.page)&&state.session)return state.session.item.piano?'piano':'drum';if(pendingItem)return pendingItem.piano?'piano':'drum';if(state.page==='free')return state.freeMode;if(['library','lessons','piano'].includes(state.page))return state.instrument;return'drum';}
  // The sensor reads the side of the mat that is being played (drum-input.js listens); said once per change.
  let announcedInstrument=null;
  function announceInstrument(){const now=currentInstrument();if(now===announcedInstrument)return;announcedInstrument=now;window.dispatchEvent(new CustomEvent('beatlab:instrument',{detail:{instrument:now}}));}
  // 手机横屏版 (phone-ui.js): the same pages laid out for a phone held sideways. Only while its media query matches;
  // everything else draws exactly as before.
  const Phone=window.BeatPhoneUI||null;
  const phoneOn=()=>!!Phone?.on();
  const navNames={library:'曲库',lessons:'闯关练习',free:'自由演奏',history:'我的',leaderboard:'排行榜',game:'正在演奏',result:'演奏结果',work:'听回放'};
  function render(){
    if(playGuideOpen()&&state.page!==playGuidePage){if(window.BeatPlayGuide?.isOpen)window.BeatPlayGuide.close('leave');window.BeatGuide?.closePlay?.('leave');window.BeatPianoGuide?.closePlay?.('leave');}
    if(state.page!=='free'){
      trackAfterGuide=null;
      guideRequested=false;
      if(window.BeatGuide?.isOpen)window.BeatGuide.close('leave');
      if(window.BeatPianoGuide?.isOpen)window.BeatPianoGuide.close('leave');
      const url=new URL(location.href);
      if(url.searchParams.get('page')==='free' || url.searchParams.get('guide')==='1' || url.searchParams.has('mode')){
        url.searchParams.delete('page');url.searchParams.delete('guide');url.searchParams.delete('mode');
        history.replaceState(null,'',url);
      }
    }else{
      const url=new URL(location.href),want=state.freeMode==='piano'?'piano':null;
      if(url.searchParams.get('mode')!==want){if(want)url.searchParams.set('mode',want);else url.searchParams.delete('mode');history.replaceState(null,'',url);}
    }
    window.BeatFreeKit?.unmount();
    window.BeatPianoKit?.unmount();
    window.BeatGameKit?.unmount();
    window.BeatFullTracks?.unmount();
    window.BeatLeaderboard?.unmount();
    const active=['game','result'].includes(state.page)?homeOf(state.session?.item):state.page==='work'?'history':state.page;
    document.body.classList.toggle('free-stage',state.page==='free');
    const viewport=state.page==='free' ? normalViewport+', viewport-fit=cover' : normalViewport;
    if(viewportMeta.content!==viewport)viewportMeta.content=viewport;
    const phone=phoneOn();
    if(phone)Phone.settle(state.page);
    if(state.page==='free')$('#app').innerHTML=`<main id="main" tabindex="-1">${freeHTML()}</main>`;
    else $('#app').innerHTML=`<div class="shell${phone?' ph-shell':''}"><aside class="sidebar"><div class="logo"><span class="logo-mark">${icon('wave')}</span><span class="wordmark">JQTempo</span></div><div class="brand-sub">节奏实验室</div><div class="nav-label">你的音乐空间</div><nav class="nav" aria-label="主要导航">${[['library','library','曲库'],['lessons','levels','闯关练习'],['free','drums','自由演奏'],['history','person','我的'],...(window.BeatAccount?.configured&&window.BeatLeaderboard?[['leaderboard','trophy','排行榜']]:[])].map(([id,ico,label],i)=>`${id==='history'&&i>0?'<div class="nav-divider"></div>':''}<button data-nav="${id}" class="${active===id?'active':''}" ${active===id?'aria-current="page"':''} title="${label}">${icon(ico)}<span>${label}</span></button>`).join('')}</nav><button class="rail-toggle" data-rail="collapse" hidden aria-label="收起导航栏" title="收起导航栏">${icon('chevron')}</button><div class="sidebar-bottom"><div class="sidebar-tip">${icon('headphones')}<br><strong>每一下，都有回应</strong><p>戴上有线耳机，<br>听见自己的第一段节奏。</p><button class="small-link" data-action="device">输入与声音 ${icon('arrow')}</button></div><div class="version">INTERACTIVE PROTOTYPE · 03</div></div></aside><button class="rail-handle" data-rail="expand" hidden aria-label="展开导航栏" title="展开导航栏">${icon('chevron')}</button><div class="main-wrap">${phone?Phone.topbarHTML(state.page):`<header class="topbar"><div class="breadcrumb"><span>我的音乐空间</span>${icon('chevron')}<b>${navNames[state.page]}</b></div><div class="top-actions">${topActionsHTML()}</div></header>`}<main class="page ${state.page==='game'?'game-page':''}" id="main" tabindex="-1">${pageHTML()}</main></div></div>`;
    audio.setAccompaniment?.(state.page!=='game'||musicOn);
    applyPlayFocus();
    if(state.page==='game'){resizeCanvas();mountGameKit();}
    if(state.page==='result'){loadResultLeaderboard();if(resultIntroFor!==lastResult){resultIntroFor=lastResult;playResultIntro(lastResult);}}
    if(state.page==='leaderboard'){window.BeatLeaderboard?.mount($('#leaderboard-page'),{account:window.BeatAccount,items:boardItems.map(item=>({id:item.id,title:item.title,cover:cover(item.cover),instrument:item.instrument})),instrument:state.instrument,recent:state.history.filter(r=>!r.lesson).map(r=>r.itemId),lastRun:(run=>run?{id:run.id,difficulty:run.difficulty,speed:run.speed}:undefined)(state.history.find(r=>!r.lesson)),play:playBoardItem,focus:leaderboardFocus});leaderboardFocus=null;}
    if(state.page==='free'){syncFree();window.BeatFullTracks?.mount($('#full-track-player'),{trackId:state.fullTrackId,enableDrums:enableAudio,onTrackChange:id=>{state.fullTrackId=id;}});if(state.freeMode==='piano')mountPianoKit();else mountFreeKit();}
    if(state.page==='work'){syncTake();drawTake(take.playing?takePosition():0);}
    if(state.page==='library'){paintCoverChampions();loadChampions();}   // full-tracks.js draws its cards without champion badges
    announceInstrument();
  }
  // The connection pill and the account button of the top bar.
  const connectionPillHTML=()=>`<button class="connection-pill ${state.input?'':'off'}" data-action="device"><i class="dot"></i>${state.input?'键盘 / 触控体验':'输入已暂停'}</button>`;
  const topActionsHTML=()=>`${connectionPillHTML()}${window.BeatAccount?.avatarHTML()||'<button class="avatar" data-nav="history" aria-label="打开我的记录">ME</button>'}`;
  function pageHTML(){if(phoneOn()){const html=Phone.pageHTML(state.page);if(html!=null)return html;}switch(state.page){case'library':return libraryHTML();case'lessons':return lessonsHTML();case'free':return freeHTML();case'game':return gameHTML();case'result':return resultHTML();case'history':return historyHTML();case'work':return workHTML();case'leaderboard':return '<div id="leaderboard-page"></div>';default:return libraryHTML();}}
  // 乐器开关：曲库与闯关练习共用，记住了上次翻到哪一面。
  // 钢琴 comes first (left), 架子鼓 second, here and in free play's 琴 | 鼓 and its 今天想弹什么？
  const instrumentSwitch=()=>{
    const piano=state.instrument==='piano';
    return `<div class="instrument-switch" role="group" aria-label="选择乐器" data-active="${piano?'piano':'drum'}"><span class="instrument-thumb" aria-hidden="true"></span><button type="button" class="instrument-option${piano?' on':''}" data-instrument="piano" aria-pressed="${piano}">${icon('piano')}<span>钢琴</span></button><button type="button" class="instrument-option${piano?'':' on'}" data-instrument="drum" aria-pressed="${!piano}">${icon('drums')}<span>架子鼓</span></button></div>`;
  };
  // 翻到另一面：只重绘页面，不跳页。搜索词与「已收藏」是鼓的内容，翻面时清掉。
  function selectInstrument(which,level){
    const next=which==='piano'?'piano':'drum';
    if(next===state.instrument&&!level)return;
    closeDialog();leaveResult();stopActivities();state.session=null;
    state.instrument=next;state.query='';state.filter='全部';
    try{localStorage.setItem(instrumentKey,next);}catch{}
    announceInstrument();
    render();
    if(level){const el=$(`.level[data-level="${Number(level)}"]`);if(el){el.scrollIntoView({block:'center'});return;}}
    window.scrollTo(0,0);
    $(`.instrument-option[data-instrument="${next}"]`)?.focus({preventScroll:true});
  }
  function libraryHTML(){
    const top=`<div class="view-top">${instrumentSwitch()}${guideButtonHTML(state.instrument==='piano'?'piano':'drum')}</div>`;
    if(state.instrument==='piano')return `<div class="instrument-view" data-instrument="piano">${top}${pianoLibraryHTML()}</div>`;
    const original=state.librarySource==='curated';
    const sources=`<div class="library-sources" role="group" aria-label="选择曲库">
      <button data-library-source="curated" aria-pressed="${original}" class="${original?'active':''}">原创跟练</button>
      <button data-library-source="full" aria-pressed="${!original}" class="${original?'':'active'}">免费整曲 <span>自由跟打</span></button>
    </div>`;
    const library=original?curatedLibraryHTML():window.BeatFullTracks?.libraryHTML(state.query);
    return `<div class="instrument-view" data-instrument="drum">${top}${sources}${library??'<p class="footer-hint">免费整曲暂时无法显示，请刷新页面后再试。</p>'}</div>`;
  }
  // 钢琴曲库里，一首曲子用到哪几个键就是它的难度信号。
  const pianoKeyRange=s=>{
    const nums=new Set();
    String(s.melody||'').trim().split(/\s+/).forEach(t=>{const m=/^([0-8])/.exec(t);if(m&&m[1]!=='0')nums.add(Number(m[1]));});
    if(!nums.size)return'';
    const min=Math.min(...nums),max=Math.max(...nums),label=n=>n===8?'1↑':String(n);
    return min===max?`只用 ${label(min)}`:`用键 ${label(min)} 到 ${label(max)}`;
  };
  const pianoRowsHTML=list=>list.map((s,i)=>`<article class="catalog-row piano-row"><span class="row-number">${String(i+1).padStart(2,'0')}</span><button class="catalog-song" data-piano-song="${esc(s.id)}" aria-label="查看 ${esc(s.title)}"><span class="cover-wrap"><img src="${cover(s.id)}" alt="" width="64" height="64"></span><span><strong>${esc(s.title)}</strong><small>${esc(s.origin)}</small></span></button>
      <span class="row-genre">${esc(s.genre)}</span><div class="row-content"><span class="catalog-badge ready">可跟练</span><small>${s.bpm} BPM · ${s.bars} 小节 · ${pianoKeyRange(s)}</small></div><div class="row-actions"><button class="btn" data-piano-song="${esc(s.id)}">${icon('play')}弹这首</button></div></article>`).join('');
  const pianoFiltered=()=>{
    const query=state.query.trim().toLowerCase();
    return pianoSongs.filter(s=>(state.filter==='全部'||(state.filter==='已收藏'?state.favorites.includes(s.id):s.genre===state.filter))&&`${s.title} ${s.origin} ${s.genre}`.toLowerCase().includes(query));
  };
  function refreshPianoCatalog(){
    if(phoneOn()){Phone.refreshList();return;}
    const root=$('.instrument-view[data-instrument="piano"]');
    if(!root)return;
    const list=pianoFiltered();
    const box=root.querySelector('.catalog-list');
    if(box)box.innerHTML=pianoRowsHTML(list)||'<div class="empty"><h3>没有找到匹配的曲目</h3><button class="btn secondary" data-action="reset-search">查看全部曲目</button></div>';
    const count=root.querySelector('.catalog-section .count');
    if(count)count.textContent=`${list.length} 首`;
    root.querySelectorAll('.chip[data-filter]').forEach(el=>{el.classList.toggle('active',el.dataset.filter===state.filter);el.setAttribute('aria-pressed',String(el.dataset.filter===state.filter));});
  }
  function pianoLibraryHTML(){
    const genres=['全部',...new Set(pianoSongs.map(s=>s.genre))];
    const list=pianoFiltered();
    const head=`<div class="page-heading"><div><h1>钢琴曲目</h1><p>${pianoSongs.length} 首曲目：公版旋律和原创练习曲，都按八个键编配。想按章节练，去「闯关练习」。</p></div><div class="heading-actions"><label class="search">${icon('search')}<input id="song-search" type="search" aria-label="搜索曲名或风格" placeholder="搜索曲名或风格" value="${esc(state.query)}"></label></div></div>`;    const hero=`<section class="piano-hero compact"><div class="piano-hero-copy"><h2>翻到鼓垫的另一面。</h2><p>Do Re Mi Fa Sol La Si Do，八个键从左到右排开。键盘上按 ${pianoKeyHint}，或直接点琴键。</p><div class="piano-hero-actions"><button class="btn" data-action="piano-free">${icon('play')}进钢琴模式弹一弹</button></div></div><div class="piano-hero-keys">${pianoKeyboard()}</div><span class="piano-hero-glow" aria-hidden="true"></span></section>`;
    const chips=`<div class="chips" role="group" aria-label="钢琴曲目分类">${genres.map(g=>`<button class="chip ${state.filter===g?'active':''}" data-filter="${esc(g)}" aria-pressed="${state.filter===g}">${esc(g)}</button>`).join('')}</div>`;
    return `${head}${hero}${chips}<div class="section-head catalog-section"><h2>曲目 <span class="count">${list.length} 首</span></h2></div><div class="catalog-list">${pianoRowsHTML(list)||'<div class="empty"><h3>没有找到匹配的曲目</h3><button class="btn secondary" data-action="reset-search">查看全部曲目</button></div>'}</div><p class="footer-hint">${icon('info')}这些旋律都是传统曲目或已过版权保护期的作品；鼓垫上标着 1 到 7 和 1↑，跟着数字弹即可。</p>`;
  }
  function selectLibrarySource(source){
    closeDialog();leaveResult();stopActivities();state.page='library';state.session=null;
    state.librarySource=source==='full'?'full':'curated';
    const url=new URL(location.href);url.searchParams.set('source',state.librarySource);history.replaceState(null,'',url);
    render();window.scrollTo(0,0);
  }
  function hasSeenFreePianoGuide(){
    if(pianoFreeGuideSeenThisVisit)return true;
    try{return localStorage.getItem(pianoFreeGuideSeenKey)==='1';}catch{return false;}
  }
  function hasSeenFreeGuide(){
    if(guideSeenThisVisit)return true;
    try{return localStorage.getItem(guideSeenKey)==='1';}catch{return false;}
  }
  // The mode switch of free play, in place: the light sweep, then the other stage. The music, the metronome and a
  // recording keep going; the drum guide only comes back with the drums on its own first visit (guide: false from
  // the switch, whose entrance is the drums striking one after another).
  let modeWarping=false,modeRoll=null;
  function switchFreeMode(mode,from,quiet=false){
    const next=mode==='piano'?'piano':'drum';
    if(state.page!=='free'||modeWarping||next===state.freeMode)return;
    modeWarping=true;
    modeRoll?.();   // 手机横屏: a roll still waiting for the last switch's drums is dropped
    state.freeMode=next;
    announceInstrument();   // the sensor turns to the other side straight away, not after the sweep
    stopReplay();
    const piano=next==='piano',root=$('.free-stage-view');
    root?.querySelector('.mode-switch')?.classList.toggle('is-piano',piano);
    // the sweep takes the colours of what is coming: the eight keys, or the eight pads
    const warp=root?.querySelector('.mode-warp');
    if(warp){warp.dataset.to=next;[...warp.querySelectorAll('i')].forEach((bar,i)=>bar.style.setProperty('--c',(piano?pianoKeys:padInfo)[i]?.color||'#8b5cf6'));}
    const emblem=root?.querySelector('.mode-warp-emblem');
    if(emblem)emblem.innerHTML=`${icon(piano?'piano':'drums')}<b>${piano?'PIANO MODE':'DRUM MODE'}</b><small>${piano?'钢琴 · Do Re Mi':'鼓组 · 八个鼓区'}</small>`;
    if(from?.getBoundingClientRect&&emblem&&!reducedMotion()){
      const r=from.getBoundingClientRect();
      emblem.style.setProperty('--ox',`${Math.round(r.left+r.width/2-innerWidth/2)}px`);
      emblem.style.setProperty('--oy',`${Math.round(r.top+r.height/2-innerHeight/2)}px`);
    }
    // 手机横屏: the other instrument comes up behind the bars and waits there on the first frame of its way in (guide.js /
    // piano-3d.js mount opts.hold); curtain.drawn() hears when that frame is on screen. Set up below.
    const curtain=phoneOn()&&!quiet&&!reducedMotion()?{up:false,seen:false,roll:null,drawn:null}:null;
    const settle=()=>{
      if(!curtain)modeWarping=false;   // 手机横屏: a switch is taken again once the bars have gone
      if(state.page!=='free')return;
      const stage=$('.free-stage-view');
      stage?.classList.toggle('piano-mode',piano);
      stage?.classList.toggle('drum-mode',!piano);
      const kit=$('#free-kit'),pen=$('#free-piano');
      if(piano&&kit)kit.outerHTML=freeStageHTML();
      if(!piano&&pen)pen.outerHTML=freeStageHTML();
      const tone=$('#free-tone-card');if(tone)tone.innerHTML=toneCardHTML();
      const hint=$('#free-hint');if(hint)hint.innerHTML=freeHintHTML();
      const last=$('#last-pad');if(last)last.textContent=piano?'按下第一个琴键':'等待你的第一下';
      // 手机横屏: no page of the piano's own there (page 'piano' draws the desktop library), so ← goes to 曲库 either way
      const back=$('.free-back'),home=piano&&!phoneOn();if(back){back.innerHTML=`${icon('back')}返回${home?'钢琴':'曲库'}`;back.dataset.nav=home?'piano':'library';}
      const guide=$('.free-guide');if(guide){guide.innerHTML=`${icon(piano?'piano':'drums')}${piano?'琴键引导':'鼓位引导'}`;guide.dataset.guide=piano?'piano':'drum';}
      for(const b of $$('[data-mode]')){const on=b.dataset.mode===next;b.classList.toggle('on',on);b.setAttribute('aria-pressed',String(on));}
      const brand=$('.free-stage-brand');if(brand)brand.innerHTML=`JQTempo<span class="sr-only"> ${piano?'钢琴':'自由演奏'}</span>`;
      $('#free-piano, #free-kit')?.classList.toggle('entering',!quiet&&!reducedMotion()&&!phoneOn());
      if(piano){window.BeatFreeKit?.unmount();mountPianoKit(true,false,curtain);}
      else{window.BeatPianoKit?.unmount();mountFreeKit(!quiet,curtain);}
      syncFree();
      if(quiet)return;
      if(reducedMotion()){toast(piano?'已切换到钢琴':'已切换到架子鼓');return;}
      // The entrance is heard and seen together: the keys run up as they rise out of the piano (piano-3d.js), the
      // eight drums answer one after another on the kit.
      const roll=()=>{
        if(state.page!=='free'||state.freeMode!==next)return;
        if(audio.ready){const at=audio.now;if(piano)pianoKeys.forEach((k,i)=>audio.piano(k.midi,.55,at+.6+i*.075));else padInfo.forEach((p,i)=>audio.hit(p.id,.66,at+.12+i*.075));}
        if(!piano)padInfo.forEach((p,i)=>setTimeout(()=>{if(state.page==='free'&&state.freeMode==='drum'&&!window.BeatGuide?.isOpen)window.BeatFreeKit?.show(p.id,.75);},120+i*75));
      };
      // 手机横屏: the drums answer once the camera has come round the kit and settled on the stool (guide.js); the keys
      // run up with the piano's way in, as the bars go (lift below).
      if(phoneOn()&&!piano){const go=(play)=>{modeRoll=null;clearTimeout(late);removeEventListener('beatlab:free-kit-seated',go);if(play!==false&&!window.BeatGuide?.isOpen)roll();},late=setTimeout(go,3200);modeRoll=()=>go(false);addEventListener('beatlab:free-kit-seated',go);}
      else if(curtain)curtain.roll=roll;
      else roll();
    };
    if(quiet||reducedMotion()){settle();return;}
    root?.classList.remove('warp');void root?.offsetWidth;root?.classList.add('warp');
    // 手机横屏: the bars stay over the stage until the new instrument has drawn the first frame of its way in behind them,
    // at the earliest when they go on other screens (560 ms after the tap), at the latest 1.2 s after it, drawn or not
    // (the stage's dark backdrop shows until it is). As the first bars go (phone-free.css .warp-out) its camera turns
    // into the seat (reveal), a few frames after them, so the turn's quick start shows through the first gaps instead of
    // passing under the bars. No light flash and no blur on the 3D canvas there.
    if(curtain){
      const at=performance.now();
      let turned=false;
      const turn=()=>{
        turned=true;
        if(state.page!=='free'||state.freeMode!==next)return;
        (piano?window.BeatPianoKit:window.BeatFreeKit)?.reveal?.();
        if(curtain.seen||$('#free-piano.no3d'))curtain.roll?.();   // no 3D keyboard: the keys are heard all the same
      };
      const lift=()=>{
        if(curtain.up)return;
        curtain.up=true;clearTimeout(cap);
        if(state.page==='free'&&state.freeMode===next){$('.free-stage-view')?.classList.add('warp-out');setTimeout(turn,80);}
        setTimeout(()=>{$('.free-stage-view')?.classList.remove('warp','warp-out');modeWarping=false;},640);
      };
      const cap=setTimeout(lift,1200);
      // drawn after the bars had to go: its way in starts as it is drawn, and the keys run up with it
      curtain.drawn=()=>{curtain.seen=true;if(turned)curtain.roll?.();else if(!curtain.up)setTimeout(lift,Math.max(0,at+560-performance.now()));};
      setTimeout(settle,430);
      return;
    }
    setTimeout(settle,430);
    setTimeout(()=>{$('.free-stage-view')?.classList.remove('warp');$('#free-piano, #free-kit')?.classList.remove('entering');},1200);
  }
  // 自由演奏 from the sidebar asks which instrument first; 钢琴 opens its own page, and free play from there is piano.
  function freeModeDialog(){
    showDialog(`<div class="dialog-top"><h2 id="dialog-title">今天想弹什么？</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><p class="device-copy" style="margin-bottom:18px">同一张鼓垫的两面：正面是八个鼓区，翻过来是八个琴键。进去以后随时可以在顶部切换。</p><div class="mode-choice">
      <button class="mode-card piano" data-free-mode="piano"><span class="mode-card-icon">${icon('piano')}</span><b>钢琴</b><span>八个琴键 · 1 到 1↑ · 小星星</span><i class="mode-card-keys">${pianoKeys.map(k=>k.key).join(' ')}</i></button>
      <button class="mode-card drum" data-free-mode="drum"><span class="mode-card-icon">${icon('drums')}</span><b>架子鼓</b><span>八个鼓区 · 鼓位引导 · 整曲跟打</span><i class="mode-card-keys">${padInfo.map(p=>p.key).join(' ')}</i></button>
    </div>`);
  }
  function enterFreeMode(mode){
    closeDialog();
    state.freeMode=mode==='piano'?'piano':'drum';
    if(state.page==='free'){render();return;}
    go('free');
  }
  function openPianoItem(id){
    const song=pianoSongs.find(s=>s.id===id),lesson=pianoLessons.find(l=>l.id===id)||(pianoCourse&&pianoCourse.lessonById(id));
    if(song)openItem(song);
    else if(lesson)openItem({...lesson,lesson:lesson.id,bars:lesson.bars});
  }
  function openFreeGuide(){
    if(!window.BeatGuide){
      guideRequested=true;
      if(location.protocol==='file:')toast('请通过本机预览地址打开鼓位引导');
      return;
    }
    guideRequested=false;
    if(window.BeatGuide.isOpen)return;
    setFreeControls(false);
    window.BeatFullTracks?.pause();
    if(state.recording)stopRecording();
    stopReplay();
    clearInterval(tickTimer);
    state.metro=false;
    syncFree();
    window.BeatGuide.open();
  }
  function setFreeControls(open){
    const panel=$('#free-stage-panel');
    if(!panel || open===!panel.hidden)return;
    const toggle=$('[data-action="free-controls"]');
    panel.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    (open ? panel.querySelector('.free-stage-panel-close') : toggle).focus({preventScroll:true});
  }
  // guide: false when the drums come back by the mode switch, which plays its own entrance instead of the guide.
  // curtain (手机横屏, switchFreeMode): the kit comes up behind the bars and its way in waits for them to go.
  function mountFreeKit(guide=true,curtain=null){
    if(state.page!=='free'||state.freeMode!=='drum')return;
    window.BeatFreeKit?.mount($('#free-kit'),strikeFromPointer,curtain?{hold:true,drawn:()=>curtain.drawn?.()}:undefined);
    if(guide && window.BeatGuide && (guideRequested || !hasSeenFreeGuide())){
      const track=window.BeatFullTracks?.getState();
      if(track && (!track.paused || track.loading))trackAfterGuide=track.trackId;
      openFreeGuide();
    }
  }
  // guide: false when the keyboard comes back from its own guide. While the 琴键引导 is open it has the keyboard.
  // handoff: it comes back from the guide as it is, one scene, the camera gliding to the page's shot (piano-3d.js).
  // curtain: as mountFreeKit's.
  function mountPianoKit(guide=true,handoff=false,curtain=null){
    if(state.page!=='free'||state.freeMode!=='piano'||window.BeatPianoGuide?.isOpen)return;
    window.BeatPianoKit?.mount($('#free-piano'),strikeFromPointer,curtain?{handoff,hold:true,drawn:()=>curtain.drawn?.()}:{handoff});
    if(guide&&window.BeatPianoGuide&&!hasSeenFreePianoGuide())openFreePianoGuide();
  }
  // The piano side's 琴键引导: the drums' 鼓位引导 for the eight keys (piano-guide.js). Like the drums' it stops
  // the metronome, a recording or its replay and the music first.
  function openFreePianoGuide(){
    if(!window.BeatPianoGuide||window.BeatPianoGuide.isOpen||state.page!=='free'||state.freeMode!=='piano')return;
    setFreeControls(false);
    window.BeatFullTracks?.pause();
    if(state.recording)stopRecording();
    stopReplay();
    clearInterval(tickTimer);
    state.metro=false;
    syncFree();
    window.BeatPianoGuide.open({velocity:state.strength,
      sound:(id,velocity)=>{if(audio.ready)playSound(id,velocity);},
      unlock:()=>{if(!audio.ready&&(!navigator.userActivation||navigator.userActivation.isActive))enableAudio();},
      onClose:reason=>{
        if(reason==='leave')return;
        pianoFreeGuideSeenThisVisit=true;
        try{localStorage.setItem(pianoFreeGuideSeenKey,'1');}catch{/* private browsing: remember for this visit */}
        mountPianoKit(false,true);
      }});
  }
  window.addEventListener('beatlab:free-kit-ready',()=>mountFreeKit());
  window.addEventListener('beatlab:piano-kit-ready',()=>mountPianoKit());
  window.addEventListener('beatlab:open-guide',()=>{
    if(state.page!=='free'){state.freeMode='drum';navTo('free');}
    else if(state.freeMode!=='drum'){switchFreeMode('drum',null,true);return;}
    if(state.page==='free')openFreeGuide();
  });
  window.addEventListener('beatlab:guide-closed',event=>{
    if(event.detail?.reason==='leave'||state.page!=='free')return;
    guideSeenThisVisit=true;
    try{localStorage.setItem(guideSeenKey,'1');}catch{/* private browsing: remember for this visit */}
    const url=new URL(location.href);
    if(url.searchParams.get('guide')==='1'){
      url.searchParams.delete('guide');
      url.searchParams.set('page','free');
      history.replaceState(null,'',url);
    }
    if(trackAfterGuide && trackAfterGuide===state.fullTrackId)window.BeatFullTracks?.play();
    trackAfterGuide=null;
  });
  // Drums and piano each have their guide seen once: the piano's is about its eight keys, not the mat's zones.
  const playGuideKey=piano=>piano?pianoGuideSeenKey:playGuideSeenKey;
  function hasSeenPlayGuide(piano=false){
    if(playGuideSeenThisVisit[piano?'piano':'drum'])return true;
    try{return localStorage.getItem(playGuideKey(piano))==='1';}catch{return false;}
  }
  // The 使用指导 button of a page (曲库, 闯关练习, 钢琴, 自由演奏): the same guide as a play-along's, in learn mode,
  // with no song — it says what the instrument is and stops at 完成.
  const guideButtonHTML=instrument=>`<button type="button" class="small-link guide-link" data-action="page-guide" data-guide="${instrument}">${icon('info')}使用指导</button>`;
  // Any 演奏指导: the drums' (guide.js play mode), the piano's (piano-guide.js play mode) or the fallback (play-guide.js).
  const playGuideOpen=()=>!!(window.BeatPlayGuide?.isOpen||window.BeatGuide?.playOpen||window.BeatPianoGuide?.playOpen);
  // mode 'start': after 开始演奏 and before the count-in, nothing playing yet. 开始演奏 and 跳过 start the play-along
  // with the same settings; ✕ / Esc goes back to the song's settings (or stays on the result page it came from).
  // mode 'review': over a paused game (its ⓘ button), which stays paused afterwards until 继续演奏 or Space.
  // The drums get the free page's 鼓位引导 entire (BeatGuide.openPlay): the printed mat, each zone flying onto its
  // 3D piece, the merge, and then the same eight zones under the game's lanes. The piano, the same way, gets the free
  // page's 琴键引导 entire (BeatPianoGuide.openPlay): the 电子琴 face of the mat, its key caps onto the 3D keyboard, the
  // merge, and the eight keys under the piano's lanes (对应琴轨). BeatPlayGuide is the fallback of both (guide.js is a
  // module and does not load from a file:// address).
  function openPlayGuide(mode,item,options={}){
    const speed=Number(options.speed)||1,piano=!!item.piano,learn=mode==='learn',opener=document.activeElement;
    const setting=learn?'':`${item.lesson?(piano?'钢琴闯关':'关卡练习'):options.difficulty==='normal'?'进阶谱面':'基础谱面'} · ${speed===1?'原速':`${speed}×`}`;
    const onClose=reason=>{
      if(reason==='leave')return;
      // A page's 使用指导 (learn) is not a first play: the first 开始演奏 of that instrument still opens its guide.
      if(!learn){
        playGuideSeenThisVisit[piano?'piano':'drum']=true;
        try{localStorage.setItem(playGuideKey(piano),'1');}catch{/* private browsing: remember for this visit */}
      }
      if(mode==='review'){$('[data-action="play-guide"]')?.focus({preventScroll:true});return;}
      if(reason==='start'||reason==='skip'){startGame(item,{...options,guided:true},false);return;}
      // the piano side of free play gets back the 3D keyboard the guide borrowed, as it is
      if(state.page==='free'&&state.freeMode==='piano')mountPianoKit(false,true);
      // a page's 使用指导: nothing to start, the page stays as it was
      if(learn){if(opener?.isConnected)opener.focus({preventScroll:true});return;}
      if(dialogItem===item&&state.page===playGuidePage&&!['game','result'].includes(state.page))itemDialog();
    };
    if(piano&&window.BeatPianoGuide?.openPlay){
      if(window.BeatPianoGuide.isOpen||playGuideOpen())return false;
      playGuidePage=state.page;
      return window.BeatPianoGuide.openPlay({mode,item:{title:item.title},setting,velocity:state.strength,
        sound:(id,velocity)=>{if(audio.ready)playSound(id,velocity);},
        unlock:()=>{if(!audio.ready&&(!navigator.userActivation||navigator.userActivation.isActive))enableAudio();},
        onClose});
    }
    if(piano||!window.BeatGuide?.openPlay){
      if(!window.BeatPlayGuide||playGuideOpen())return false;
      playGuidePage=state.page;
      return window.BeatPlayGuide.open({mode,piano,item:{title:item.title,fullTrack:!!item.fullTrack},setting,
        bpm:Math.round((item.fullTrack?item.chart?.bpm:item.bpm)||90),
        pads:piano?pianoKeys.map(k=>({id:k.id,name:k.solfa,short:k.num,key:k.key,digit:k.digit,color:k.color}))
          :padInfo.map(p=>({id:p.id,name:p.name,short:p.short,key:p.key,color:p.color})),
        mat:piano?undefined:MAT_ZONES,velocity:state.strength,icon,
        sound:(pad,velocity)=>{if(audio.ready)playSound(pad,velocity);},
        tick:(delay,accent)=>{if(audio.ready)audio.tick(audio.now+delay,accent);},
        onClose});
    }
    if(window.BeatGuide.isOpen||playGuideOpen())return false;
    playGuidePage=state.page;
    return window.BeatGuide.openPlay({mode,item:{title:item.title},setting,velocity:state.strength,
      sound:(pad,velocity)=>{if(audio.ready)audio.hit(pad,velocity);},
      onClose});
  }
  async function openFullTrack(id){
    if(!window.BeatFullTracks||!(window.BeatFullTrackCatalog||[]).some(track=>track.id===id))return;
    state.fullTrackId=id;closeDialog();go('free');
    if(window.BeatGuide?.isOpen){trackAfterGuide=id;return;}
    $('[data-action="free-controls"]')?.focus({preventScroll:true});
    await window.BeatFullTracks.play();
  }
  function openGuidedTrack(id){
    const item=fullItem(id);
    if(!item){toast('这首歌的鼓点提示还没有准备好');return;}
    window.BeatFullTracks?.pause();state.fullTrackId=id;openItem(item);
  }
  function favoriteCount(){
    return songs.filter(song=>state.favorites.includes(song.id)).length;
  }
  function curatedLibraryHTML(){
    const filters=['全部', ...new Set(songs.map(s=>s.genre)), '已收藏'];
    const list=filteredSongs();
    return `<div class="page-heading"><div><h1>原创节奏跟练</h1><p>${songs.length} 首原创短曲，选一首跟着鼓点敲。</p></div><label class="search">${icon('search')}<input id="song-search" type="search" aria-label="搜索曲名或风格" placeholder="搜索曲名或风格" value="${esc(state.query)}"></label></div>
      <section class="catalog-hero"><div><div class="eyebrow">入门推荐</div><h2>日落慢拍</h2><p>90 BPM · 流行 · 8 小节</p><button class="btn" data-song="${starterSong}">${icon('play')}跟练这首</button></div><div class="catalog-collage" aria-hidden="true"><img src="${cover('moon')}" alt=""><img src="${cover('city')}" alt=""><img src="${cover('sunset')}" alt=""></div></section>
      <div class="section-head catalog-section"><h2>练习曲目 <span class="count" id="catalog-count">${list.length} 首</span></h2>${catalogSortHTML()}</div>
      <div class="chips" role="group" aria-label="曲库分类">${filters.map(f=>`<button class="chip ${state.filter===f?'active':''}" data-filter="${f}" aria-pressed="${state.filter===f}">${f}${f==='已收藏'?` <span id="wanted-count">${favoriteCount()}</span>`:''}</button>`).join('')}</div>
      <div class="catalog-labels" aria-hidden="true"><span>#</span><span>曲名 / 作者</span><span>风格</span><span>跟练内容</span><span>收藏 / 操作</span></div><div class="catalog-list" id="song-grid">${songCards(list)}</div>`;
  }
  // 排序: a button and, under it, a small menu with a line on what each order is for (the phone's own is in
  // phone-ui.js; a native <select> drew the system's plain list).
  const CATALOG_SORTS=[['recommended','推荐顺序','先练入门的，再往难的走'],['title','按曲名','按名字排，方便找歌'],['tempo','速度由慢到快','从慢歌练起，BPM 由低到高']];
  const catalogSortOf=value=>CATALOG_SORTS.find(([id])=>id===value)||CATALOG_SORTS[0];
  function catalogSortHTML(){
    const [current,name]=catalogSortOf(state.sort);
    return `<div class="catalog-sort"><button type="button" class="catalog-sort-button" data-catalog-sort aria-haspopup="menu" aria-expanded="false" aria-controls="catalog-sort-menu" aria-label="曲目排序：${name}">${icon('sort')}<span class="catalog-sort-label" aria-hidden="true">排序</span><strong aria-hidden="true">${name}</strong>${icon('chevron','catalog-sort-chevron')}</button>`
      +`<div class="catalog-sort-menu" id="catalog-sort-menu" role="menu" aria-label="曲目排序" hidden><div class="catalog-sort-head" aria-hidden="true">排序方式</div>${CATALOG_SORTS.map(([id,label,note])=>`<button type="button" role="menuitemradio" aria-checked="${id===current}" data-catalog-sort-pick="${id}"><span><b>${label}</b><small>${note}</small></span><i aria-hidden="true">${icon('check')}</i></button>`).join('')}</div></div>`;
  }
  function closeCatalogSort(focus){
    const menu=$('#catalog-sort-menu'),button=$('[data-catalog-sort]');
    if(!menu||menu.hidden)return;
    menu.hidden=true;
    if(button){button.setAttribute('aria-expanded','false');if(focus)button.focus({preventScroll:true});}
  }
  function toggleCatalogSort(){
    const menu=$('#catalog-sort-menu'),button=$('[data-catalog-sort]');
    if(!menu||!button)return;
    if(!menu.hidden){closeCatalogSort(false);return;}
    menu.querySelectorAll('[data-catalog-sort-pick]').forEach(item=>item.setAttribute('aria-checked',String(item.dataset.catalogSortPick===state.sort)));
    menu.hidden=false;
    button.setAttribute('aria-expanded','true');
    (menu.querySelector('[aria-checked="true"]')||menu.querySelector('button')).focus({preventScroll:true});
  }
  function pickCatalogSort(value){
    closeCatalogSort(true);
    if(!CATALOG_SORTS.some(([id])=>id===value)||state.sort===value)return;
    state.sort=value;
    const name=catalogSortOf(value)[1],button=$('[data-catalog-sort]');
    if(button){button.querySelector('strong').textContent=name;button.setAttribute('aria-label',`曲目排序：${name}`);}
    refreshCatalog();
  }
  function filteredSongs(){
    const query=state.query.trim().toLowerCase();
    const list=songs.filter(song=>{
      const inCategory=state.filter==='已收藏' ? state.favorites.includes(song.id) : state.filter==='全部'||song.genre===state.filter;
      return inCategory && `${song.title} ${song.artist} ${song.en} ${song.genre}`.toLowerCase().includes(query);
    });
    if(state.sort==='tempo')list.sort((a,b)=>a.bpm-b.bpm);
    if(state.sort==='title')list.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'));
    return list;
  }
  function songCards(list){
    if(!list.length)return `<div class="empty">${icon('search')}<h3>${state.filter==='已收藏'?'没有符合条件的收藏':'没有找到匹配的曲目'}</h3><button class="btn secondary" data-action="reset-search">查看全部曲目</button></div>`;
    return list.map((s,i)=>{
      const saved=state.favorites.includes(s.id);
      return `<article class="catalog-row"><span class="row-number">${String(i+1).padStart(2,'0')}</span><button class="catalog-song" data-song="${s.id}" aria-label="查看 ${esc(s.title)}"><span class="cover-wrap" data-cover-id="${esc(s.id)}"><img src="${cover(s.cover)}" alt="" width="64" height="64">${championHTML(s.id)}</span><span><strong>${esc(s.title)}</strong><small>${esc(s.artist)}</small></span></button>
        <span class="row-genre">${s.genre}</span><div class="row-content"><span class="catalog-badge ready">可跟练</span><small>${s.bpm} BPM · ${formatTime(songDuration(s))}</small></div><div class="row-actions"><button class="favorite ${saved?'saved':''}" data-favorite="${s.id}" aria-label="${saved?'取消收藏':'收藏'} ${esc(s.title)}" aria-pressed="${saved}">${icon('heart')}</button><button class="btn" data-song="${s.id}">${icon('play')}跟练</button></div></article>`;
    }).join('');
  }
  function refreshCatalog(){
    if(phoneOn()){Phone.refreshList();return;}
    if(state.librarySource==='full'&&state.instrument!=='piano'){window.BeatFullTracks?.filter?.(state.query);return;}
    const grid=$('#song-grid');
    if(!grid)return;
    const list=filteredSongs();
    grid.innerHTML=songCards(list);
    $('#wanted-count').textContent=favoriteCount();
    $('#catalog-count').textContent=`${list.length} 首`;
    $$('.chip[data-filter]').forEach(el=>{
      el.classList.toggle('active',el.dataset.filter===state.filter);
      el.setAttribute('aria-pressed',el.dataset.filter===state.filter);
    });
  }
  // A lesson passed once stays passed. 我的记录 keeps only the last 30 runs, so each pass is also noted on this
  // device: under the signed-in account's own key, never sent to the account service.
  const passedKey=()=>{const id=window.BeatAccount?.user?.id;return id!=null?`beatlab-lessons-passed-${id}`:'beatlab-lessons-passed';};
  function lessonsDone(){
    const done=course.completedSet(state.history);
    if(pianoCourse)for(const id of pianoCourse.completedSet(state.history))done.add(id);
    try{const saved=JSON.parse(localStorage.getItem(passedKey()));if(Array.isArray(saved))saved.forEach(id=>{if(courseFor(id))done.add(id);});}catch{}
    return done;
  }
  function notePassed(id){if(!courseFor(id))return;const done=lessonsDone();done.add(id);try{localStorage.setItem(passedKey(),JSON.stringify([...done]));}catch{}}
  const lessonPlace=l=>`第 ${l.chapterIndex+1} 章 · 第 ${l.indexInChapter+1} 关`;
  // 闯关练习：一页两面。当前乐器展开成一条等级路径，另一面在同级收成一行。
  // 继续卡永远是当前乐器的下一关；每一关都写明它解锁什么。
  function lessonsHTML(){
    const piano=state.instrument==='piano';
    const c=piano&&pianoCourse?pianoCourse:course;
    const other=piano?course:(pianoCourse||null);
    const done=lessonsDone(),p=c.progress(done),next=c.nextLesson(done),q=other?other.progress(done):null;
    const meter=(n,of)=>`<span class="course-meter" aria-hidden="true"><i style="width:${of?Math.round(100*n/of):0}%"></i></span>`;
    const selfName=piano?'钢琴':'架子鼓',otherName=piano?'架子鼓':'钢琴';
    const now=next
      ?`<section class="path-now"><div class="path-now-copy"><h2>${esc(next.title)}</h2><p class="path-now-meta">第 ${next.chapterIndex+1} 章 · ${esc(c.chapters[next.chapterIndex].title)} · 第 ${next.indexInChapter+1} 关 · ${next.bpm} BPM</p>${meter(p.done,p.total)}<p class="course-meter-label">${p.total} 关已完成 ${p.done} 关。每关 ${c.PASS} 分解锁下一关。</p></div><button class="btn" data-lesson-next="${next.id}">${icon('play')}${p.done?`继续第 ${next.indexInChapter+1} 关`:'从第一关开始'}</button></section>`
      :`<section class="path-now"><div class="path-now-copy"><h2>这一面全部通关了。</h2><p class="path-now-meta">${p.total} 关都已完成。随时回到任意一关重练，或者用进阶谱面再走一遍。</p>${meter(1,1)}</div><button class="btn secondary" data-lesson-next="${c.lessons[0].id}">回到第 1 关</button></section>`;
    const levels=c.chapters.map((ch,ci)=>{
      const cp=p.chapters[ci];
      const open=ci===0||c.isUnlocked(ch.lessons[0].id,done);
      const levelState=cp.complete?'done':open?'current':'locked';
      const steps=ch.lessons.map((l,i)=>{
        const passed=done.has(l.id),unlocked=c.isUnlocked(l.id,done);
        const cls=passed?'done':unlocked?'now':'locked';
        const tail=ch.lessons[i+1]?`通过后解锁 第 ${i+2} 关「${esc(ch.lessons[i+1].title)}」`:ci+1<c.chapters.length?`通过这一关解锁 第 ${ci+2} 章`:'通过这一关，整套课程就走完了';
        const body=unlocked
          ?`<button type="button" data-lesson="${l.id}"><span class="step-dot">${passed?icon('check'):''}</span><span class="step-main"><span class="step-title">${esc(l.title)}</span><span class="step-goal">${esc(l.desc)}</span>${cls==='now'?`<span class="step-unlock">${tail}</span>`:''}</span><span class="step-bpm">${l.bpm}</span></button>`
          :`<button type="button" data-lesson-locked="${l.id}" aria-disabled="true"><span class="step-dot">${icon('lock')}</span><span class="step-main"><span class="step-title">${esc(l.title)}</span><span class="step-goal">${i>0?`先通过第 ${i} 关`:`先通过第 ${ci} 章`}</span></span><span class="step-bpm">${l.bpm}</span></button>`;
        return `<li class="step ${cls}">${body}</li>`;
      }).join('');
      const oc=other&&other.chapters[ci],ocp=q&&q.chapters[ci];
      const stub=oc&&ocp&&(ocp.done>0||ocp.complete||other.isUnlocked(oc.lessons[0].id,done))
        ?`<button class="chapter-stub" type="button" data-instrument="${piano?'drum':'piano'}" data-level="${ci+1}">${icon(piano?'drums':'piano')}<span class="chapter-stub-name"><b>${otherName}</b> 第 ${ci+1} 章 · ${esc(oc.title)}</span><em class="chapter-stub-count">${ocp.done} / ${ocp.total}</em>${icon('chevron')}</button>`
        :'';
      return `<section class="level" data-level="${ci+1}" data-state="${levelState}" aria-label="第 ${ci+1} 级"><div class="level-head"><span class="level-num" aria-hidden="true">${String(ci+1).padStart(2,'0')}</span></div><div class="level-body"><p class="level-note">${selfName}：${esc(ch.title)}${oc?` · ${otherName}：${esc(oc.title)}`:''}</p><article class="chapter" data-instrument="${piano?'piano':'drum'}" data-state="${cp.complete?'done':'open'}"><div class="chapter-top"><h3>第 ${ci+1} 章 · ${esc(ch.title)}</h3><span class="chapter-count"><b>${cp.done}</b> / ${cp.total}</span></div><p class="chapter-note">${esc(ch.desc)}</p><ol class="steps">${steps}</ol></article>${stub}</div></section>`;
    }).join('');
    const head=`<div class="page-heading"><div><h1>闯关练习</h1><p>${piano?`${c.chapters.length} 章 ${p.total} 关，从第一个键走到完整的一首。`:`${c.chapters.length} 章 ${p.total} 关，从第一拍走到完整律动。`}</p></div><div class="heading-actions">${instrumentSwitch()}${guideButtonHTML(piano?'piano':'drum')}</div></div>`;
    return `<div class="instrument-view" data-instrument="${piano?'piano':'drum'}">${head}${now}<div class="practice-path">${levels}</div><p class="footer-hint">${icon('info')}这里的分数反映本次节奏命中情况，不代表真实姿势或发力测量。</p></div>`;
  }
  function padButtons(type){return padInfo.map(p=>`<button class="${type==='free'?'drum-pad':'game-pad'}${p.cymbal?' cymbal':''}" data-pad="${p.id}" style="--pad-color:${p.color}" aria-label="${p.name}，快捷键 ${p.key}"><${type==='free'?'strong':'span'}>${p.name}</${type==='free'?'strong':'span'}>${type==='free'?'':`<span class="pad-short" aria-hidden="true">${p.short}</span>`}${type==='free'?`<span>${p.en}</span>`:''}<kbd>${p.key}</kbd></button>`).join('');}
  // ---- piano (the mat's back side) ------------------------------------------------------------------------------
  // The mat now has a piano on its back: its eight keys are 1 (Do) … 1↑ (Do an octave up), laid left to right like
  // the numbers printed on it. The page mirrors the drum library: a song list, six little lessons, and free play.
  const PIANO_TONES=[['grand','Grand · 三角钢琴'],['electric','Electric · 电钢琴'],['musicbox','Music Box · 八音盒']];
  const keyChip=(k,i)=>`<span class="pkey" style="--c:${k.color};--n:${i}"><b>${k.num}</b><i>${k.solfa}</i></span>`;
  const pianoKeyboard=()=>`<div class="pkeyboard" aria-hidden="true">${pianoKeys.map(keyChip).join('')}</div>`;

  // Free play carries the drums and the piano; the mode moves in place, without reloading, so the music and a
  // recording go on. switchFreeMode plays the light sweep (free-kit.css: .mode-warp) and swaps the stage halfway.
  const modeSwitch=()=>{
    const piano=state.freeMode==='piano';
    return `<div class="mode-switch${piano?' is-piano':''}" role="group" aria-label="切换乐器"><span class="mode-thumb" aria-hidden="true"></span><button type="button" data-mode="piano" aria-pressed="${piano}" class="${piano?'on':''}">${icon('piano')}<span>琴</span></button><button type="button" data-mode="drum" aria-pressed="${!piano}" class="${piano?'':'on'}">${icon('drums')}<span>鼓</span></button></div>`;
  };
  const pianoCardHTML=()=>`<section class="control-card piano-tone"><h3>琴键音色与力度</h3><label class="sr-only" for="piano-tone">琴键音色</label><select id="piano-tone">${PIANO_TONES.map(([v,t])=>`<option value="${v}" ${state.pianoTone===v?'selected':''}>${t}</option>`).join('')}</select><div class="range-label" style="margin-top:17px"><label for="volume">琴键音量</label><output id="volume-label">${Math.round(state.volume*100)}%</output></div><input type="range" id="volume" min="0" max="100" value="${state.volume*100}"><div class="range-label"><label>模拟按键强弱</label></div><div class="strengths" role="group" aria-label="模拟力度">${[[.35,'轻'],[.7,'中'],[1,'重']].map(([v,t])=>`<button data-strength="${v}" class="${state.strength===v?'active':''}" aria-pressed="${state.strength===v}">${t}</button>`).join('')}</div><div class="meter"><span id="hit-meter"></span></div><p class="hint" id="strength-readout">键盘和触控使用选定的力度</p></section>`;
  const toneCardHTML=()=>state.freeMode==='piano'?pianoCardHTML():`<section class="control-card kit-card"><h3>鼓声音色与力度</h3><label class="sr-only" for="kit-select">鼓组音色</label><select id="kit-select"><option value="studio" ${state.kit==='studio'?'selected':''}>Studio · 原声鼓组</option><option value="electronic" ${state.kit==='electronic'?'selected':''}>Electric · 电子鼓组</option></select><div class="range-label" style="margin-top:17px"><label for="volume">鼓声音量</label><output id="volume-label">${Math.round(state.volume*100)}%</output></div><input type="range" id="volume" min="0" max="100" value="${state.volume*100}"><div class="range-label"><label>模拟击打强弱</label></div><div class="strengths" role="group" aria-label="模拟力度">${[[.35,'轻'],[.7,'中'],[1,'重']].map(([v,t])=>`<button data-strength="${v}" class="${state.strength===v?'active':''}" aria-pressed="${state.strength===v}">${t}</button>`).join('')}</div><div class="meter"><span id="hit-meter"></span></div><p class="hint" id="strength-readout">键盘和触控使用选定的力度</p></section>`;
  const freeStageHTML=()=>state.freeMode==='piano'
    ?`<div class="free-kit free-piano" id="free-piano" role="group" aria-label="自由演奏钢琴">${pianoKeys.map(k=>`<button type="button" class="piano-key" data-pad="${k.id}" style="--pad-color:${k.color}" aria-label="${k.solfa}（${k.num}），快捷键 ${k.key}"><b>${k.num}</b><span>${k.solfa}</span><span class="ko">${k.cn}</span><kbd>${k.key}</kbd></button>`).join('')}</div>`
    :`<div class="free-kit" id="free-kit" role="group" aria-label="自由演奏鼓组">${padButtons('free')}</div>`;
  const freeHintHTML=()=>state.freeMode==='piano'
    ?`<p class="room-hint">点琴键，或按 ${pianoKeyHint} 演奏 · 数字键 1–8 也可以 · 按住 Shift 模拟重弹</p><p class="room-credit">琴键声音由页面合成：三角钢琴（部分音 + 琴弦走音）、电钢琴（FM 颤音）和八音盒，没有使用录音采样。</p>`
    :`<p class="room-hint">点鼓或镲片，或按 ${padKeys} 演奏 · 按住 Shift 模拟重击</p><p class="room-credit">原声鼓组采样：Pearl Master Studio Pack 1，作者 enoe，<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener noreferrer">CC BY 3.0</a>（<a href="https://oramics.github.io/sampled/DRUMS/pearl-master-studio/" target="_blank" rel="noopener noreferrer">来源</a>），文件未作修改。电子鼓组为合成音色。</p>`;
  function freeHTML(){
    const piano=state.freeMode==='piano';
    return `<section class="free-stage-view ${piano?'piano-mode':'drum-mode'}" aria-label="${piano?'钢琴':'自由演奏'}">
      ${freeStageHTML()}
      <header class="free-stage-bar">
        <button type="button" class="free-back" data-nav="library">${icon('back')}返回曲库</button>
        <h1 class="free-stage-brand">JQTempo<span class="sr-only"> ${piano?'钢琴':'自由演奏'}</span></h1>
        ${modeSwitch()}
        <div class="free-stage-actions">
          <button type="button" class="free-guide" data-action="guide" data-guide="${piano?'piano':'drum'}">${icon(piano?'piano':'drums')}${piano?'琴键引导':'鼓位引导'}</button>
          <button type="button" data-action="free-controls" aria-controls="free-stage-panel" aria-expanded="false">${icon('setting')}演奏设置</button>
        </div>
      </header>
      <span id="last-pad" class="free-stage-hit">${piano?'按下第一个琴键':'等待你的第一下'}</span>
      <aside class="free-stage-panel" id="free-stage-panel" aria-labelledby="free-panel-title" hidden>
        <div class="free-panel-heading"><h2 id="free-panel-title">演奏设置</h2><button type="button" class="icon-btn free-stage-panel-close" data-action="close-free-controls" aria-label="关闭演奏设置">${icon('close')}</button></div>
        <div class="free-panel-tools"><button class="connection-pill ${state.input?'':'off'}" data-action="device"><i class="dot"></i>输入与声音</button><button class="btn secondary" data-action="sound">${icon('speaker')}试音</button>${window.BeatAccount?.avatarHTML()||'<button class="avatar" data-nav="history" aria-label="我的记录">ME</button>'}</div>
        <section id="full-track-player" aria-label="整曲自由跟打"></section>
        <div class="free-controls" id="free-tone-card">${toneCardHTML()}
        <section class="control-card"><div class="section-head" style="margin-bottom:12px"><h3 style="margin:0">节拍器</h3><button class="icon-btn" data-action="metronome" id="metro-button" aria-label="开启节拍器" aria-pressed="${state.metro}">${icon(state.metro?'pause':'play')}</button></div><div class="range-label"><label for="bpm">节拍器</label><output id="bpm-label">${state.bpm} BPM</output></div><input id="bpm" type="range" min="50" max="150" step="5" value="${state.bpm}"></section>
        <section class="control-card"><h3>演奏录音</h3><div class="record-controls"><button class="btn secondary" data-action="record" id="record-button"><i class="record-dot"></i>开始录制</button><button class="icon-btn" data-action="replay" id="replay-button" aria-label="回放上次录音" ${state.lastRecording?'':'disabled'}>${icon('play')}</button></div><div class="record-time" id="record-time">${state.lastRecording?`上次录音 ${formatTime(state.lastRecording.duration)} · ${state.lastRecording.notes.length} 次击打`:'最长 60 秒 · 自动保存在本机'}</div></section></div>
        <div id="free-hint">${freeHintHTML()}</div>
      </aside>
      <div class="mode-warp" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><span class="mode-warp-emblem"></span></div>
    </section>`;
  }
  const pianoGamePads=()=>pianoKeys.map(k=>`<button class="piano-key game-key" data-pad="${k.id}" style="--pad-color:${k.color}" aria-label="${k.solfa}（${k.num}），快捷键 ${k.key}"><b>${k.num}</b><span>${k.solfa}</span><kbd>${k.key}</kbd></button>`).join('');
  function gameHTML(){const s=state.session;return `<div class="game-header"><div class="game-song"><button class="icon-btn" data-action="exit-game" aria-label="退出演奏">${icon('back')}</button><img src="${cover(s.item.cover||s.item.id)}" alt=""><div><h1>${s.item.title}</h1><p>${s.bpm} BPM · ${s.item.lesson?'关卡练习':s.difficulty==='easy'?'基础谱面':'进阶谱面'}${s.music?` · 整首歌${s.speed===1?'':` ${s.speed}×`}`:''}${s.item.piano?' · 钢琴':''}${s.mode==='hand'?' · 跟手 · 不计分':''} · ${s.demo?'示范播放，不计分':'键盘 / 触控体验'}</p></div></div><div class="game-actions">${gameVolumeHTML()}${musicToggleHTML()}${phoneOn()?connectionPillHTML():''}<button class="icon-btn play-guide-btn" data-action="play-guide" aria-label="演奏指导" title="演奏指导">${icon('info')}</button><button class="icon-btn" data-action="restart-game" aria-label="重新开始">${icon('reset')}</button>${playFocusHTML()}<button class="icon-btn" data-action="pause-game" id="pause-button" aria-label="暂停">${icon('pause')}</button></div></div><div class="game-stats"><div class="stat-pair"><small>${s.mode==='hand'?'你的速度 · BPM':s.music?'到目前命中率':'当前得分'}</small><strong id="game-score">${s.demo||s.music?'—':'0'}</strong></div><div class="stat-pair"><small>连续命中</small><strong id="game-combo" style="color:var(--mint)">${s.demo?'—':'0'}</strong></div><div class="stat-pair"><small>命中目标</small><strong id="game-hit">0 / ${s.chart.notes.length}</strong></div><div class="stat-pair"><small>演奏进度</small><strong id="game-time" style="font-size:17px">0:00 / ${formatTime(s.chart.duration)}</strong></div></div><div class="game-progress"><span id="game-progress"></span></div><div class="stage${s.item.piano?'':' kit-stage'}"><canvas id="chart" aria-label="${s.item.piano?'八条琴键轨道，音符到达下方判定线时按对应琴键':'八条鼓轨，每条正下方是它的鼓，音符落到判定线时敲这只鼓'}"></canvas>${s.item.piano?'':`<div class="game-pads kit-pads">${padButtons('game')}</div>`}<div class="judgment" id="judgment" aria-live="off"></div><div class="stage-message" id="stage-message"></div></div>${s.item.piano?`<div class="game-pads piano-pads">${pianoGamePads()}</div>`:''}<div class="game-bottom"><span>${s.mode==='hand'?`音符停在判定线上：${s.item.piano?'按对了才走下一个':'敲对了才走下一个'} · Space 暂停`:`音符到达判定线时${s.item.piano?'按下琴键':'敲击'} · Space 暂停${s.item.piano?` · 数字键 1–8 也可以`:''}`}</span>${s.music?`<label class="game-music"><span>音乐音量</span><input type="range" id="game-music-volume" min="0" max="100" value="${Math.round(state.musicVolume*100)}"><output id="game-music-volume-label">${Math.round(state.musicVolume*100)}%</output></label>`:`<span>${s.item.piano?'1 是中间的 Do，1↑ 比 1 高一个八度 · 用有线耳机更容易听清':s.item.lesson==='dynamics'?'Shift 或下方按钮模拟重击；强弱暂不计分':'支持两区同时敲击 · 用有线耳机体验声音'}</span>`}</div>${s.music?`<p class="game-credit">“${esc(s.item.title)}” ${esc(s.item.artist)}${s.item.creditSite?` (${esc(s.item.creditSite)})`:''} · ${s.item.notice?esc(s.item.notice):s.item.licenseUrl?`<a href="${esc(s.item.licenseUrl)}" target="_blank" rel="noopener noreferrer">Licensed under ${esc(s.item.licenseName)}</a>`:esc(s.item.licenseName)} · 鼓点提示与鼓声由 JQTempo 制作，与音乐同步播放${s.speed===1?'':` · 本次以 ${s.speed}× 速度播放`}</p>`:''}${s.item.lesson==='dynamics'?`<div class="strengths" style="max-width:240px;margin:14px auto">${[[.35,'轻击'],[1,'重击']].map(([v,t])=>`<button data-strength="${v}" class="${state.strength===v?'active':''}">${t}</button>`).join('')}</div>`:''}`;}
  // 跟手's own result: no score, no grade, no board and nothing kept — it is a pass through the chart, not a run to
  // compare. It says what the pass was: the targets done, the longest clean streak, and the times the wrong pad was
  // struck. The last line explains the mode, which is also how a player finds out the mode exists.
  function handResultHTML(r){
    const s=r.stats,total=Math.max(1,s.steps);
    const meta=[r.item.lesson?'关卡练习':'',r.difficulty==='normal'?'进阶':'基础',`${r.bpm} BPM`,'跟手 · 不计分'].filter(Boolean).join(' · ');
    const figure=(value,label,sub)=>`<div class="hand-figure"><strong>${value}</strong><span>${label}</span>${sub?`<small>${sub}</small>`:''}</div>`;
    return `<div class="result-page hand-result"><div class="page-heading"><div><div class="eyebrow">ONE BY ONE · 跟手</div><h1 class="result-title">一个目标，一个目标，走完了。</h1><p>${esc(r.item.title)} · ${meta}</p></div><button class="btn ghost" data-nav="${homeOf(r.item)}">${icon('back')}返回${homeName(r.item)}</button></div><section class="result-hero hand-hero"><span class="hero-frame" aria-hidden="true"></span><span class="hero-beams" aria-hidden="true"><i></i><i></i></span><div class="hero-stage"><div class="hero-core"><div class="hand-figures">${figure(`${s.hits}<small>/ ${s.total}</small>`,`完成的${r.item.piano?'音':'鼓点'}`)}${figure(s.maxCombo,'最长连续',`共 ${total} 个目标`)}${figure(s.wrong,`${r.item.piano?'按':'敲'}错了`,'')}</div><p class="hero-tag">${s.wrong===0?'每一处都对上了。':`${r.item.piano?'按':'敲'}错的地方，再走一遍就顺了。`}</p></div></div></section><section class="result-next"><span class="next-icon" aria-hidden="true">${icon('info')}</span><div class="next-copy"><div class="eyebrow">ABOUT THIS MODE</div><h3>跟手不计分，也不保存成绩</h3><p>它只管这一下${r.item.piano?'按':'敲'}在哪，所以没有漏击，也没法比较快慢。想看看自己能拿多少分，切回跟拍再来一遍。</p><button class="small-link" data-action="result-hand-tap">换成跟拍再试 ${icon('arrow')}</button></div><div class="result-buttons"><button class="btn" data-action="result-retry">${icon('play')}再来一遍</button></div></section><p class="footer-hint">${icon('info')}跟手按你${r.item.piano?'按':'敲'}的顺序推进，停在某一下多久都不会扣分。</p></div>`;
  }
  function resultHTML(){const r=lastResult;if(!r)return'';if(r.follow==='hand')return handResultHTML(r);const advice=r.demo?'现在，轮到你的节奏。':r.stats.hits===0?'先听一遍，再跟第一拍。':r.stats.miss>r.stats.hits?'放慢一点，让每一下都来得及。':r.stats.wrong>2?'看清鼓区，再稳稳落下。':r.stats.extra>3?'少敲一点，把每一下留给目标。':r.stats.score>=85?'这段节奏，已经有你的样子。':'再来一次，把节奏敲得更稳。';const g=r.demo?null:gradeOf(r.stats),board=resultBoardHTML(r);return `<canvas class="result-confetti" aria-hidden="true"></canvas><div class="result-page ${resultIntroFor===r?'played':'intro'} grade-${g?g.tier:'a'}"><div class="page-heading"><div><h1 class="result-title">${r.demo?'听过了，现在试试。':'这一段，属于你。'}</h1><p>${esc(r.item.title)} · ${r.bpm} BPM · <span id="result-status">${resultHeading(r)}</span></p></div><button class="btn ghost" data-nav="${homeOf(r.item)}">${icon('back')}返回${homeName(r.item)}</button></div><div class="result-layout${board?'':' solo'}"><div class="result-main">${resultHeroHTML(r,g)}${resultChoiceHTML(r)}${r.demo?'':resultPerfHTML(r.stats)}${resultNextHTML(r,g,advice)}</div>${board}</div><p class="footer-hint">${icon('info')}成绩来自本次输入判定。原型未接入实体传感器，未测量真实力度或动作。</p></div>`;}
  // ---- 我的: the works, the practice records and the downloads ------------------------------------------------
  // A work is the run itself (works.js): every strike, with how far from the beat it landed. 我的 lists them
  // newest first; one work opens on its own page, where 听回放 plays the song with the player's own drumming
  // on it and the software teacher says what it heard. Nothing of the song is stored, nothing is exported.
  const workItem=id=>state.works.find(w=>w.id===id)||null;
  const workGrade=w=>gradeOf({score:w.score,hits:w.events.filter(e=>e[3]==='p'||e[3]==='g').length,extra:w.events.filter(e=>e[3]==='x').length,total:w.events.filter(e=>e[3]!=='x').length,maxCombo:Number(w.combo)||0});
  const workKind=w=>w.lesson?'关卡':w.kind==='full'?'整曲':'曲库';
  const workStats=w=>({hits:w.events.filter(e=>e[3]==='p'||e[3]==='g').length,miss:w.events.filter(e=>e[3]==='m').length,wrong:w.events.filter(e=>e[3]==='w').length,extra:w.events.filter(e=>e[3]==='x').length});
  function whenText(date){
    const at=new Date(date);if(isNaN(at.getTime()))return'';
    const now=new Date();
    const days=Math.round((new Date(now.getFullYear(),now.getMonth(),now.getDate())-new Date(at.getFullYear(),at.getMonth(),at.getDate()))/86400000);
    const clock=`${String(at.getHours()).padStart(2,'0')}:${String(at.getMinutes()).padStart(2,'0')}`;
    if(days<=0)return`今天 ${clock}`;if(days===1)return`昨天 ${clock}`;if(days<7)return`${days} 天前 ${clock}`;
    return`${at.getMonth()+1} 月 ${at.getDate()} 日 ${clock}`;
  }
  function myFacts(){
    const days=new Set();
    for(const r of state.history)days.add(String(r.date||'').slice(0,10));
    for(const w of state.works)days.add(String(w.date||'').slice(0,10));
    days.delete('');
    return{works:state.works.length,runs:state.history.length,days:days.size};
  }
  function tabsHTML(facts){
    const tabs=[['works','我的作品',facts.works],['runs','练习记录',facts.runs],['downloads','我的下载',null]];
    return `<div class="me-tabs" role="group" aria-label="我的内容">${tabs.map(([id,label,count])=>`<button data-my-tab="${id}" class="${state.myTab===id?'active':''}" aria-pressed="${state.myTab===id}">${label}${count===null?'':` <span>${count}</span>`}</button>`).join('')}</div>`;
  }
  function workCardHTML(w){
    const g=workGrade(w);
    return `<button class="work-card" data-work="${esc(w.id)}" aria-label="听 ${esc(w.title)} 这一遍的回放"><span class="work-cover"><img src="${cover(w.cover)}" alt=""><span class="work-grade ${g.tier}">${gradeText(g)}</span></span><span class="work-copy"><strong>${esc(w.title)}</strong><small>${w.difficulty==='normal'?'进阶':'基础'} · ${w.speed}× · ${w.score} 分 · ${esc(whenText(w.date))}</small></span><span class="work-play">${icon('play')}</span></button>`;
  }
  function worksListHTML(){
    if(!state.works.length)return `<div class="empty">${icon('headphones')}<h3>还没有作品。</h3><p>演奏完一段，在结算页选「存本地」，这里就会留下这一遍的每一击，可以带着歌听回来。</p><button class="btn" data-nav="library">去选一首 ${icon('arrow')}</button></div>`;
    return `<div class="section-head"><h2>最近的演奏 <span class="count">${state.works.length} 首</span></h2><p class="me-hint">点一张卡片，听这一遍的演奏</p></div><div class="works-grid">${state.works.map(workCardHTML).join('')}</div>`;
  }
  function runsHTML(){
    return `<div class="section-head"><h2>练习记录 <span class="count">${state.history.length} 次</span></h2>${state.history.length?`<button class="btn ghost" data-action="clear-history">清空记录</button>`:''}</div><div class="history-list">${state.history.length?state.history.map(r=>`<article class="history-row"><img src="${cover(r.cover)}" alt=""><div><h3>${esc(r.title)}</h3><p>${new Date(r.date).toLocaleDateString('zh-CN')} · ${r.bpm} BPM · ${r.lesson?'关卡':String(r.itemId).startsWith('full-')?'整曲':'曲库'} · ${formatTime(r.duration)}</p></div><span class="score">${r.score}<small> 分</small></span>${workItem(r.id)?`<button class="icon-btn" data-history-take="${esc(r.id)}" aria-label="听 ${esc(r.title)} 这一遍的回放">${icon('headphones')}</button>`:''}<button class="icon-btn" data-history-retry="${r.id}" aria-label="再玩 ${esc(r.title)}">${icon('play')}</button></article>`).join(''):`<div class="empty">${icon('history')}<h3>你的第一段节奏，值得被记住。</h3><p>完成一首短曲后，在这里回顾自己的演奏。</p><button class="btn" data-nav="library">去选一首 ${icon('arrow')}</button></div>`}</div>`;
  }
  function downloadsHTML(){
    return `<div class="empty">${icon('download')}<h3>离线练习还没有开通。</h3><p>把歌曲存到设备上、断网也能练，需要音乐方的授权（协议里的 D13）。在谈定之前，请在联网时练习；练习记录和作品本来就不需要联网。</p></div>`;
  }
  function myBodyHTML(){
    if(state.myTab==='works')return worksListHTML();
    if(state.myTab==='downloads')return downloadsHTML();
    return runsHTML();
  }
  function historyHTML(){
    const account=window.BeatAccount,user=account?.user,facts=myFacts();
    return `<div class="page-heading"><div><h1>我的</h1><p>作品和练习记录保存在这台设备上${user?'，跟随当前账号':'，不联网也能看'}。</p></div>${account?.configured&&!user?`<button class="btn secondary" data-action="account">${icon('person')}登录</button>`:''}</div>
      <section class="me-card"><span class="me-avatar" aria-hidden="true">${user?'ME':icon('person')}</span><div class="me-id"><h2>${user?esc(user.nickname):'本机游客'}</h2><p>${user?`ID：${esc(String(user.id))}`:'还没有登录，作品只在这台浏览器上'}</p></div><dl class="me-facts"><div><dt>作品</dt><dd>${facts.works}<small> 首</small></dd></div><div><dt>练习</dt><dd>${facts.runs}<small> 次</small></dd></div><div><dt>活跃</dt><dd>${facts.days}<small> 天</small></dd></div></dl></section>
      ${tabsHTML(facts)}<div class="me-body" id="my-body">${myBodyHTML()}</div>
      <section class="me-links" aria-label="设置"><button data-action="device"><span>${icon('speaker')}输入与声音</span>${icon('chevron')}</button>${account?.configured?`<button data-action="account"><span>${icon('person')}账号与登录</span>${icon('chevron')}</button>`:''}</section>`;
  }

  // ---- one work: 听回放, the chart of its strikes, and what the software teacher heard -------------------------
  // The teacher reads the record, not the sound: on average early or late, how even the timing is, which bar
  // and which pad need practice, and how this run compares with the last one of the same song and settings.
  function previousWork(w){
    const at=state.works.findIndex(item=>item.id===w.id);
    return at<0?null:state.works.slice(at+1).find(item=>item.itemId===w.itemId&&item.difficulty===w.difficulty&&item.speed===w.speed)||null;
  }
  function takeTeacher(w,seen){
    const pad=padInfo.find(p=>p.id===seen.weakestPad),prev=previousWork(w),lines=[];
    if(seen.tendency==='early')lines.push(`平均早了 ${Math.abs(seen.meanMs)} 毫秒：手比拍点先落下。先数着拍子，等音符到线的那一刻再落鼓棒。`);
    else if(seen.tendency==='late')lines.push(`平均晚了 ${seen.meanMs} 毫秒：每一击都慢半拍。手抬早一点，把落下的那一下交给拍点。`);
    else if(seen.rates.hit>=.9)lines.push('拍子踩得很稳，几乎没有抢拍或拖拍。');
    else lines.push('拍子大体在点上，没有一边倒的抢拍或拖拍。');
    if(seen.weakBars.length){
      const row=seen.bars[seen.weakBars[0]],parts=[];
      if(row.miss)parts.push(`漏了 ${row.miss} 下`);if(row.wrong)parts.push(`错区 ${row.wrong} 下`);if(row.extra)parts.push(`多敲 ${row.extra} 下`);
      lines.push(`第 ${seen.weakBars[0]+1} 小节最需要单独练：${parts.join('、')}。点下面的小节块，就从那里开始听。`);
    }else if(pad&&seen.weakestPadHit<80)lines.push(`${pad.name}只有 ${seen.weakestPadHit}% 敲准，单独多敲这一面。`);
    if(prev){
      const cmp=works.beyond(w,{score:prev.score,hit:works.analyze(prev,{goodWindow:.15*prev.speed}).rates.hit});
      if(cmp&&cmp.scoreDelta!==0)lines.push(`和上一遍比，${cmp.scoreDelta>0?`多了 ${cmp.scoreDelta} 分`:`少了 ${Math.abs(cmp.scoreDelta)} 分`}${cmp.hitDelta?`，命中率${cmp.hitDelta>0?'高':'低'}了 ${Math.abs(cmp.hitDelta)}%`:''}。`);
    }else if(seen.steadiness==='loose')lines.push(`每一击离拍点的距离差别较大（约 ±${seen.spreadMs} 毫秒），时快时慢。先听一遍示范，再跟着走一遍。`);
    else if(seen.steadiness==='steady'&&seen.strikes>=4)lines.push(`每一击离拍点的距离都在 ±${seen.spreadMs} 毫秒左右，节奏很匀。`);
    const g=workGrade(w);
    return{title:g.tier==='s'||g.tier==='a'?'这一遍，已经有你的样子。':seen.rates.hit<.5?'先慢下来，把每一下放在线上。':'再稳一点，就更好了。',lines:lines.slice(0,3)};
  }
  function takeBarsHTML(seen){
    return seen.bars.map((bar,i)=>{
      const level=!bar.tries?'none':bar.hit>=.9?'good':bar.hit>=.7?'fair':'weak';
      const copy=bar.tries?`${Math.round(bar.hit*100)}% 命中`:'没有鼓点';
      return `<button class="take-bar ${level}" data-take-bar="${i}" title="第 ${i+1} 小节 · ${copy}" aria-label="从第 ${i+1} 小节开始听，${copy}">${i+1}</button>`;
    }).join('');
  }
  function workHTML(){
    const w=currentWork();
    if(!w)return `<div class="empty">${icon('info')}<h3>这个作品不在了。</h3><p>它可能已经被删除，或者这台设备换了一个人。</p><button class="btn" data-nav="history">回到我的</button></div>`;
    const seen=works.analyze(w,{goodWindow:.15*w.speed}),g=workGrade(w),teacher=takeTeacher(w,seen),counts=workStats(w);
    // The phone held sideways keeps the chart's legend and the note on what a work holds behind ⓘ (phone-ui.js).
    const phone=phoneOn(),legend='中线是拍点：越靠上越早，越靠下越晚。绿色是准确，黄色是稍偏，红色是敲错了鼓区，空心是漏击，最下面一行的灰点是多敲的。',holds='作品里只有你的每一击和击打时间，不含歌曲录音。回放时歌曲在线播放，鼓声由 App 现场合成。';
    return `<div class="page-heading"><div><div class="eyebrow">MY TAKE · ${esc(workKind(w))}</div><h1>${esc(w.title)}</h1><p>${w.difficulty==='normal'?'进阶谱面':'基础谱面'} · ${w.speed===1?'原速':`${w.speed}×`} · ${w.bpm} BPM · ${esc(whenText(w.date))}${phone?Phone.tipHTML(`<p>${holds}</p>`,'作品里有什么'):''}</p></div><button class="btn ghost" data-nav="history">${icon('back')}返回我的</button></div>
      <section class="take-hero"><div class="take-grade ${g.tier}"><strong>${gradeText(g)}</strong><span>${w.score} 分</span></div><div class="take-song"><img src="${cover(w.cover)}" alt=""><div><h2>${esc(w.title)}</h2><p>${counts.hits} 次命中 · ${counts.miss} 次漏击 · ${counts.wrong} 次错区${counts.extra?` · ${counts.extra} 次多敲`:''} · 最长连击 ${Number(w.combo)||0}</p></div></div><button class="btn" data-action="take-play" id="take-play-button" aria-controls="take-canvas">${icon('play')}听回放</button></section>
      <div class="take-progress" aria-hidden="true"><span id="take-progress-bar"></span></div><p class="take-time" id="take-time">0:00 / ${formatTime(w.duration)}</p>
      <section class="take-chart" aria-labelledby="take-chart-title"><div class="take-chart-head"><div><h3 id="take-chart-title">每一击的早晚${phone?Phone.tipHTML(`<p>${legend}</p>`,'怎么看这张图'):''}</h3>${phone?'':`<p>${legend}</p>`}</div><button class="small-link" data-action="take-restart">从头听 ${icon('arrow')}</button></div><canvas id="take-canvas" role="img" aria-label="这一遍里每一击相对拍点的早晚"></canvas><div class="take-bars" role="group" aria-label="按小节回放">${takeBarsHTML(seen)}</div></section>
      <section class="take-teacher" aria-labelledby="take-teacher-title"><div class="eyebrow">SOFTWARE TEACHER</div><h3 id="take-teacher-title">${esc(teacher.title)}</h3><ul>${teacher.lines.map(line=>`<li>${esc(line)}</li>`).join('')}</ul></section>
      <div class="take-actions"><button class="btn" data-action="take-again">${icon('play')}再练一次</button><button class="btn secondary" data-action="take-restart">${icon('headphones')}再听一遍</button><button class="btn ghost" data-action="take-delete">删除这个作品</button></div>${phone?'':`
      <p class="footer-hint">${icon('info')}${holds}</p>`}`;
  }
  function openWork(id){
    if(!workItem(id)){toast('这个作品不在了');return;}
    stopTake();stopActivities();state.session=null;state.workId=id;state.page='work';render();window.scrollTo(0,0);
  }
  // The replay: the song from a given point, with the player's own strikes at their recorded moments, scheduled
  // on the same clock the game used — the music's own clock for a full song, a drum clock for a short pattern.
  const take={playing:false,paused:false,pausedAt:0,from:0,clock:0,next:0,beat:0,nextBeat:0,music:null,frame:0};
  const currentWork=()=>workItem(state.workId);
  function takePosition(){return take.music?take.music.time():Math.max(0,audio.now-take.clock);}
  function syncTake(){
    const w=currentWork(),button=$('#take-play-button'),time=$('#take-time'),at=take.playing?takePosition():take.paused?take.pausedAt:take.from;
    if(button)button.innerHTML=take.playing?`${icon('pause')}暂停`:`${icon('play')}${take.paused?'继续听':'听回放'}`;
    if(time&&w)time.textContent=`${formatTime(at)} / ${formatTime(w.duration)}`;
    const bar=$('#take-progress-bar');if(bar&&w)bar.style.width=`${Math.min(100,at/Math.max(.1,w.duration)*100)}%`;
  }
  function stopTake(){
    if(take.frame)cancelAnimationFrame(take.frame);take.frame=0;
    if(take.music){try{take.music.pause();take.music.dispose();}catch(_){/* already gone */}take.music=null;}
    if(take.playing)audio.stop();
    take.playing=false;take.paused=false;
  }
  async function startTake(from=0){
    const w=currentWork();if(!w||!works)return;
    if(!await enableAudio())return;
    stopTake();
    const start=Math.max(0,Math.min(Number(from)||0,Math.max(0,w.duration-.05)));
    take.from=start;take.pausedAt=start;take.playing=true;
    take.next=w.events.findIndex(event=>event[0]/1000>=start-1e-3);if(take.next<0)take.next=w.events.length;
    if(w.kind==='full'){
      const track=fullItem(String(w.itemId).replace(/^full-/,''));
      if(track){
        const music=new BeatSyncPlayer({src:track.src,mp3:track.mp3,context:audio.context,rate:w.speed,volume:state.musicVolume,onEnded:()=>{stopTake();syncTake();}});
        take.music=music;
        try{music.realign(start);await music.play();}catch(_){take.music=null;/* the drums alone when the song cannot play */}
      }
    }
    if(!take.music){take.clock=audio.now+.12-start;take.beat=60/Math.max(40,Number(w.bpm)||90);take.nextBeat=Math.ceil(start/take.beat);}
    syncTake();drawTake(start);take.frame=requestAnimationFrame(takeFrame);
  }
  function pauseTake(){
    if(!take.playing)return;
    take.pausedAt=takePosition();stopTake();take.paused=true;
    syncTake();drawTake(take.pausedAt);
  }
  async function toggleTake(){if(take.playing)pauseTake();else await startTake(take.paused?take.pausedAt:0);}
  function takeFrame(){
    const w=currentWork();
    if(!w||!take.playing)return;
    if(take.music)take.music.sample();
    const now=audio.now,horizon=now+.14;
    if(take.music){
      while(take.next<w.events.length){
        const event=w.events[take.next],at=take.music.contextTimeAt(event[0]/1000)-audio.outputDelay;
        if(at>horizon)break;
        take.next+=1;if(at>=now-.03)audio.hit(works.PADS[event[1]],event[2],Math.max(now,at));
      }
    }else{
      while(take.next<w.events.length){
        const event=w.events[take.next],at=take.clock+event[0]/1000;
        if(at>horizon)break;
        take.next+=1;if(at>=now-.03)audio.hit(works.PADS[event[1]],event[2],Math.max(now,at));
      }
      // a short pattern keeps time on its own four chords, as the game plays them
      while(take.nextBeat*take.beat<w.duration&&take.clock+take.nextBeat*take.beat<=horizon){
        const at=take.clock+take.nextBeat*take.beat;
        if(at>=now-.03&&take.nextBeat%2===0)audio.backing(Math.floor(take.nextBeat/8)%4,Math.max(now,at),take.beat*1.6);
        take.nextBeat+=1;
      }
    }
    const at=takePosition();
    drawTake(at);syncTake();
    if(at>=w.duration+.2){stopTake();take.pausedAt=0;syncTake();drawTake(0);return;}
    take.frame=requestAnimationFrame(takeFrame);
  }
  // The chart of one work: the beat in the middle, the judging window as a band, each strike where it landed.
  function drawTake(t=0){
    const canvas=$('#take-canvas'),w=currentWork();
    if(!canvas||!w)return;
    const box=canvas.getBoundingClientRect();
    const width=Math.max(1,Math.round(box.width)),height=Math.max(1,Math.round(box.height)),dpr=Math.min(2,window.devicePixelRatio||1);
    if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);}
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
    const seen=works.analyze(w,{goodWindow:.15*w.speed}),duration=Math.max(.1,w.duration);
    const x=time=>10+(width-20)*Math.min(1,Math.max(0,time/duration)),mid=height*.5,band=Math.max(18,Math.min(height*.36,46));
    ctx.strokeStyle='rgba(255,255,255,.08)';ctx.lineWidth=1;
    seen.bars.forEach(bar=>{const at=x(bar.start)+.5;ctx.beginPath();ctx.moveTo(at,8);ctx.lineTo(at,height-8);ctx.stroke();});
    ctx.fillStyle='rgba(52,224,161,.07)';ctx.fillRect(10,mid-band,width-20,band*2);
    ctx.strokeStyle='rgba(255,255,255,.22)';ctx.beginPath();ctx.moveTo(10,mid+.5);ctx.lineTo(width-10,mid+.5);ctx.stroke();
    const windowMs=Math.max(1,(seen.goodWindow||.15)*1000);
    for(const [time,index,force,rating,delta] of w.events){
      void index;void force;
      const px=x(time/1000);
      if(rating==='x'){ctx.fillStyle='rgba(160,155,190,.55)';ctx.fillRect(px-1.5,height-16,3,8);continue;}
      if(rating==='m'){ctx.strokeStyle='rgba(255,107,87,.85)';ctx.lineWidth=1.4;ctx.beginPath();ctx.arc(px,mid,3.6,0,Math.PI*2);ctx.stroke();continue;}
      const y=mid-Math.max(-1.15,Math.min(1.15,(Number(delta)||0)/windowMs))*band;
      ctx.fillStyle=rating==='p'?'#34e0a1':rating==='g'?'#ffd66b':'#ff6b57';
      ctx.beginPath();ctx.arc(px,y,rating==='w'?3.6:3,0,Math.PI*2);ctx.fill();
    }
    if(t>0){const px=x(t);ctx.strokeStyle='rgba(167,139,250,.9)';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(px,4);ctx.lineTo(px,height-4);ctx.stroke();}
  }
  let dialogOpenedAt=0,dialogOpener=null,lastClick=null;
  function showDialog(html){const d=$('#dialog');d.innerHTML=`<div class="dialog-body">${html}</div>`;if(!d.open){d.showModal();dialogOpenedAt=performance.now();dialogOpener=lastClick;}}
  function closeDialog(){$('#dialog').close();}
  // On the phone a guest is not stopped by the sign-in reminder: a bar over the song's panel says it, every time.
  function openItem(item,asGuest=false){if(!item)return;dialogItem=item;pendingItem=item;announceInstrument();const phone=phoneOn();dialogGuest=asGuest;startAsk=null;touchChosen=false;modalOptions={difficulty:phone?Phone.difficulty():'easy',speed:1,follow:state.follow};resetDialogCircle();const ask=playPrompt(asGuest);if(ask)promptDialog(ask);else itemDialog();}
  // The sensor drum this page can reach, if any: the app's own (mobile-host.js, BeatLabHost: the phone's Bluetooth or
  // USB) or the browser's (drum-input.js). panel: the id of the dialog that connects it.
  function sensor(){
    const host=window.BeatLabHost?.getState?.().host;
    if(host)return host.available?{connected:host.status==='connected',text:host.status==='connected'?'已连接':host.status==='connecting'?'正在连接…':'未连接',open:()=>window.BeatLabHost.open(),panel:'drum-host'}:null;
    const drum=window.BeatDrumInput;
    return drum?.supported?{connected:drum.getState().status==='connected',text:drum.statusText(),open:()=>drum.open(),panel:'sensor-panel'}:null;
  }
  const sensorMissing=()=>{const s=sensor();return !!s&&!s.connected;};
  // Before the settings of a playable item, two reminders, each with a way past it: sign in (where there is an
  // account service and nobody is signed in), then connect the sensor drum (where one can be reached and none is
  // connected). Playing as a guest and playing with keys or touch stay possible. On a phone the drum is asked for at
  // 开始演奏 instead (startOrAsk): its song panel comes first.
  // asGuest: the sign-in reminder has been passed by for this item.
  function playPrompt(asGuest){
    const account=window.BeatAccount;
    if(!asGuest&&account?.configured&&!account.user)return'login';
    return !phoneOn()&&sensorMissing()?'device':'';
  }
  // 开始演奏 on a phone with no drum connected: the reminder first. 先用触控玩 plays on, and is not asked again until a
  // song is opened anew; 去连接设备 comes back here once the panel is closed: connected, the song starts.
  // startAsk: the start waiting on the reminder; touchChosen: 先用触控玩 was chosen (both reset in openItem).
  let startAsk=null,touchChosen=false;
  async function startOrAsk(item,options){
    if(phoneOn()&&!touchChosen&&sensorMissing()){startAsk={item,options};dialogItem=item;pendingItem=item;promptDialog('device');return;}
    startAsk=null;
    await startGame(item,options,false);
  }
  function promptDialog(kind){
    const item=dialogItem,login=kind==='login';
    // Where there is no keyboard to speak of (a phone, the app) the way past it is the screen alone.
    const touch=phoneOn()||!!window.BeatLabHost;
    if($('#dialog').open)closeDialog();   // opened anew, so the second click of a double click is ignored on it as well
    showDialog(`<div class="dialog-top"><h2 id="dialog-title">${login?'登录后，记录跟着你走':'还没有连接传感器鼓'}</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-album"><img src="${cover(item.cover||item.id)}" alt=""><div><h3>${esc(item.title)}</h3><p>${login?'当前是游客，还没有登录':`传感器鼓 · ${esc(sensor()?.text||'未连接')}`}</p></div></div><p class="device-copy">${login?'登录后，收藏、成绩和录音会跟随账号保存，换一台设备也能接着练。不登录也可以演奏，记录保存在这台设备上。':item.piano?`连接后，把鼓垫翻到琴键这一面，按琴键就能弹这一首。${touch?'也可以先点屏幕上的琴键来弹。':`也可以先用键盘 ${pianoKeyHint} 或点击屏幕琴键来玩。`}`:`连接后，敲鼓垫就能演奏这一首。${touch?'也可以先点屏幕上的鼓面来玩。':`也可以先用键盘 ${padKeys} 或点击屏幕鼓面来玩。`}`}</p><div class="dialog-footer"><button class="btn secondary" data-action="${login?'prompt-guest':'prompt-keys'}">${login?'游客继续':item.piano?(touch?'先用屏幕琴键弹':'先用键盘 / 屏幕琴键弹'):(touch?'先用触控玩':'先用键盘 / 触控玩')}</button><button class="btn" data-action="${login?'prompt-login':'prompt-device'}">${login?'去登录':'去连接设备'}</button></div>`);
  }
  // The account dialog and the sensor panel belong to their own modules: fn runs once the one just opened is closed.
  function afterClosing(id,fn){const d=document.getElementById(id);if(d?.open)d.addEventListener('close',fn,{once:true});}
  // 跟拍 / 跟手: who the chart follows. 跟拍 is the clock (the way every play-along has always run): the notes fall
  // on the beat and a note you do not reach is a miss. 跟手 is you: the chart stops at the next target and moves on
  // when the right pad is struck, so it is never a race, it has no misses, and it has no score or board. 跟手 is the
  // easier one and the one to train with, so its card comes first and is marked 新手推荐; 跟拍 is for when the song sits.
  // Each card says how it runs and what it leaves behind, so the choice is made knowing both. The cards sit with
  // difficulty in every settings dialog that opens a chart. A recording cannot stop and wait, so 整曲 keeps the
  // cards, disabled, and says why — that is where a player finds out the mode exists.
  // [value, title, tag, how it runs, what it leaves behind]; locked: why a recording keeps only 跟拍.
  function followModes(item){
    const verb=item.piano?'按':'敲',ranked=!!boardId(item);
    return [
      ['hand','跟手','等你一下',`音符停在判定线上等你，${verb}对了才走下一个，快慢由你。`,`最好上手，专心练准 · 不计分${item.lesson?'、不算过关':ranked?'、不上榜':''}`],
      ['tap','跟拍','按拍子敲','音符按固定拍子落下，节奏不会等人，没跟上就算漏击。',`练熟了再来 · 有得分和评级${item.lesson?`，${course.PASS} 分过关`:ranked?'，可以上榜':''}`]];
  }
  const followLockedText='整首歌的录音没法停下来等你，所以这一首只能跟拍。想一下一下来，可以选曲库里的短节奏或闯关练习。';
  // The two charts of a song: [value, name, what it is].
  const difficultyChoices=item=>item.piano?[['easy','基础','旋律'],['normal','进阶','加上伴奏音']]:[['easy','基础','慢慢找到感觉'],['normal','进阶','多一点挑战']];
  function followFieldHTML(item){
    const locked=!!item.fullTrack,modes=followModes(item);
    const on=v=>locked?v==='tap':modalOptions.follow===v;
    const card=([v,title,tag,how,after])=>`<button type="button" data-follow="${v}" class="follow-card${on(v)?' active':''}" aria-pressed="${on(v)}"${locked?' disabled':''}><span class="follow-card-head"><b>${title}</b><small>${tag}</small>${v==='hand'&&!locked?'<em class="follow-pick">新手推荐</em>':''}<i class="follow-radio" aria-hidden="true"></i></span><span class="follow-card-how">${how}</span><span class="follow-card-after">${after}</span></button>`;
    return `<div class="field follow-field"><span class="field-title">这一遍怎么跟</span><div class="follow-choices" role="group" aria-label="跟练方式">${modes.map(card).join('')}</div>${locked?`<p class="field-hint" id="follow-hint">${icon('info')}${followLockedText}</p>`:''}</div>`;
  }
  // A mode chosen on a card or by starting a run with it is the one the next dialog opens with, here and next visit.
  function setFollowMode(mode){state.follow=mode==='tap'?'tap':'hand';try{localStorage.setItem(followModeKey,state.follow);}catch{/* private browsing: this visit only */}}
  function itemDialog(){
    const item=dialogItem;
    // The phone: one small panel that fits the screen, the explanations behind ⓘ (phone-ui.js).
    if(phoneOn()){showDialog(Phone.itemPanelHTML(item,modalOptions));if(!item.piano)loadItemLeaderboard(item);loadDialogCircle();maybePanelTour();return;}
    // The piano: the same settings, with the eight keys under the song, and no speed either (原速; 以更慢速度再练 on
    // the result page slows it down). A lesson is one fixed short chart, so it asks only how to follow; the piano
    // has no leaderboard; it has the circle invitation, as the drums do.
    if(item.piano){
      const keys=`<div class="piano-keys-strip" aria-hidden="true">${pianoKeys.map(k=>`<span style="--c:${k.color}"><b>${k.num}</b><i>${k.solfa}</i></span>`).join('')}</div>`;
      showDialog(`<div class="dialog-top"><h2 id="dialog-title">${item.lesson?'准备好这一小步':'选一种舒服的跟法'}</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-album"><img src="${cover(item.cover||item.id)}" alt=""><div><div class="eyebrow" style="color:var(--muted);font-size:9px">${item.lesson?'SMALL STEPS / BIG RHYTHM':esc(item.en||'PIANO')}</div><h3>${item.title}</h3><p>${item.desc}</p></div></div>${keys}${item.lesson?'':`<div class="field"><span class="field-title">谱面难度</span><div class="segmented">${difficultyChoices(item).map(([v,name,what])=>[v,`${name} · ${what}`]).map(([v,t])=>`<button data-difficulty="${v}" class="${modalOptions.difficulty===v?'active':''}" aria-pressed="${modalOptions.difficulty===v}">${t}</button>`).join('')}</div></div>`}${followFieldHTML(item)}${dialogCircleHTML()}<p class="hint">${icon('keys')} 使用 ${pianoKeyHint} 或点击屏幕琴键，数字键 1–8 也可以。1 是中间的 Do，1↑ 是高一个八度的 Do。首次开始会启用声音。</p><button class="small-link guide-link" data-action="item-guide">${icon('info')}先看一遍使用指导</button><div class="dialog-footer"><button class="btn secondary" data-action="start-demo">${icon('headphones')}先听示范</button><button class="btn" data-action="start-play">${icon('play')}开始演奏</button></div><p class="hint">旋律：${esc(item.origin||'传统曲目')}，公有领域作品；按八个琴键重新编配，伴奏和弦由页面合成。</p>`);
      loadDialogCircle();maybePanelTour();
      return;
    }
    showDialog(`<div class="dialog-top"><h2 id="dialog-title">${item.lesson?'准备好这一小步':'选一种舒服的跟法'}</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-album"><img src="${cover(item.cover||item.id)}" alt=""><div><div class="eyebrow" style="color:var(--muted);font-size:9px">${item.lesson?(item.chapterIndex!=null?`${lessonPlace(item)} · ${course.PASS} 分解锁下一关`:'SMALL STEPS / BIG RHYTHM'):item.en}</div><h3>${item.title}</h3><p>${item.desc}</p></div>${itemBoardHTML(item)}</div><div class="field"><span class="field-title">谱面难度</span><div class="segmented">${difficultyChoices(item).map(([v,name,what])=>[v,`${name} · ${what}`]).map(([v,t])=>`<button data-difficulty="${v}" class="${modalOptions.difficulty===v?'active':''}" aria-pressed="${modalOptions.difficulty===v}">${t}</button>`).join('')}</div></div>${followFieldHTML(item)}${dialogCircleHTML()}<p class="hint">${icon('keys')} 使用 ${padKeys} 或点击屏幕鼓面，八个鼓的排列与鼓垫一致。首次开始会启用声音。</p><button class="small-link guide-link" data-action="item-guide">${icon('info')}先看一遍使用指导</button><div class="dialog-footer"><button class="btn secondary" data-action="start-demo">${icon('headphones')}先听示范</button><button class="btn" data-action="start-play">${icon('play')}开始演奏</button></div>${item.fullTrack?`<button class="small-link example-link" data-full-track="${esc(item.fullTrack)}">不看提示，自由跟打 ${icon('arrow')}</button><p class="hint">整首 ${formatTime(item.duration)}，鼓点方块落到判定线时敲对应的鼓。鼓点提示由 JQTempo 按录音的拍子编配，不是原曲的官方鼓谱。<br>“${esc(item.title)}” ${esc(item.artist)}${item.creditSite?` (${esc(item.creditSite)})`:''} · ${item.notice?esc(item.notice):`Licensed under ${esc(item.licenseName)}`}</p>`:''}`);loadItemLeaderboard(item);loadDialogCircle();maybePanelTour();
  }
  function deviceDialog(){if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();showDialog(`<div class="dialog-top"><h2 id="dialog-title">输入与声音</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="device-visual">${icon('keys')}<span class="device-line"></span>${icon('phone')}<span class="device-line"></span>${icon('speaker')}</div><h3>先用双手，试试这段节奏。</h3><p class="device-copy" style="margin-top:10px">${window.BeatDrumInput?'可以用键盘和触控模拟鼓面，也可以把传感器鼓插到这台电脑的 USB 口上直接敲。声音在本机浏览器生成，无需联网。':'当前是可交互原型，使用键盘和触控模拟鼓面输入，尚未连接真实传感器。声音在本机浏览器生成，无需联网。'}</p>${window.BeatDrumInput?`<div class="device-state"><span>传感器鼓 · ${esc(window.BeatDrumInput.statusText())}</span><button class="btn secondary" data-sensor="open">连接与调试</button></div>`:''}<div class="device-state"><span>键盘 / 触控输入</span><button class="btn secondary" data-action="toggle-input">${state.input?'暂停输入':'恢复输入'}</button></div><div class="device-state"><span>本机音源</span><span style="color:var(--mint)" id="audio-status">${audio.ready?'已启用':'等待点击启用'}</span></div><div class="field" style="margin:20px 0 0"><div class="range-label"><label for="modal-volume">鼓声音量</label><output id="modal-volume-label">${Math.round(state.volume*100)}%</output></div><input type="range" id="modal-volume" min="0" max="100" value="${state.volume*100}"></div><p class="hint">建议先调低系统音量，再试敲。这里不代表真实传感延迟测试。</p><div class="dialog-footer"><button class="btn" data-action="test-sound">${icon('speaker')}试敲声音</button></div>`);}
  function stopActivities(){window.BeatFullTracks?.pause();state.session?.music?.dispose();cancelAnimationFrame(raf);cancelAnimationFrame(replayFrame);clearTimeout(replayTimer);clearInterval(recordingTimer);clearInterval(tickTimer);if(state.recording)stopRecording();state.replaying=false;state.metro=false;stopTake();audio.stop();}
  function go(page){leaveResult();stopActivities();state.session=null;pendingItem=null;state.page=page;render();window.scrollTo(0,0);}
  // focus: what the leaderboard page shows first. It goes with the 离开 button of the prompt, so a prompt that is
  // declined (继续演奏, Esc) leaves nothing behind for a later visit.
  function navTo(page,focus){if(state.session&&state.page==='game'&&!state.session.ended){if(!state.session.paused)pauseGame();showDialog(`<div class="dialog-top"><h2 id="dialog-title">先离开这段节奏？</h2></div><p class="device-copy">当前演奏尚未完成，不会保存为完整成绩。</p><div class="dialog-footer"><button class="btn secondary" data-action="keep-playing">继续演奏</button><button class="btn" data-leave="${page}"${focus?` data-focus="${esc(focus)}"`:''}>离开</button></div>`);}else if(page!==state.page){leaderboardFocus=focus||null;go(page);}else window.scrollTo(0,0);}
  // The leaderboard page: from the sidebar, or from 我的圈子 in the account dialog (focus 'circles': my first circle).
  let leaderboardFocus=null;
  function openLeaderboard(focus){if(state.page==='leaderboard'){leaderboardFocus=focus||null;render();return;}navTo('leaderboard',focus);}
  // 去冲榜 on the leaderboard page: the song's own dialog, as from the library.
  function playBoardItem(id){const track=String(id).startsWith('full-')?String(id).slice(5):'';if(track){openGuidedTrack(track);return;}const song=songs.find(s=>s.id===id);if(song){openItem(song);return;}if(pianoSongs.some(s=>s.id===id))openPianoItem(id);}
  async function startGame(item, options={}, demo=false){
    if(!item||(!item.lesson&&item.status!=='ready')){toast('这首歌的整曲鼓谱跟练尚未开通');return;}
    if(!state.input){toast('请先恢复键盘 / 触控输入');return;}
    if(!await enableAudio())return;
    // The first play-along (not a demonstration) has the 演奏指导 first; it starts the game itself (guided).
    if(!demo&&!options.guided&&!hasSeenPlayGuide(!!item.piano)&&(window.BeatPlayGuide||window.BeatGuide?.openPlay||window.BeatPianoGuide?.openPlay)&&!playGuideOpen()){
      closeDialog();stopActivities();if(state.page==='free')syncFree();   // its ticks and drums alone
      if(openPlayGuide('start',item,options))return;
    }
    leaveResult();   // 再来一次 / 以更慢速度再练 / 听示范 from the result page
    stopActivities();pendingItem=null;closeDialog();
    if(item.fullTrack)return startSongGame(item,options,demo);
    const bpm=Math.max(40,Math.min(180,Math.round(item.bpm*(options.speed||1))));
    // A piano chart comes from its melody (piano.js); its notes are keys, which the judge is told about.
    // A course lesson with its cues written out (course-data.js); the first chapter's lessons come from the engine.
    const bars=item.lesson?item.bars||4:item.bars||8,steps=!item.piano&&item.lesson?course.notesFor(course.lessonById(item.lesson),options.difficulty,bars):null;
    const chart=item.piano?Piano.createChart(item,{difficulty:options.difficulty,speed:options.speed||1}):steps?BeatEngine.createLessonChart(steps,{bpm,bars}):BeatEngine.createChart({bpm,bars,difficulty:options.difficulty||'easy',pattern:item.pattern||'pop',lesson:item.lesson||null});
    const beat=60/bpm;
    // 跟手: the chart waits for the player (follow.js). A demonstration plays itself and a recording is its own
    // clock, so both stay on 跟拍.
    if(!demo&&options.follow==='hand'){setFollowMode('hand');return startHand(item,{bpm,chart,difficulty:options.difficulty||'easy',speed:options.speed||1});}
    if(!demo&&options.follow)setFollowMode('tap');
    const start=audio.now+beat*4;
    state.session={item,bpm,beat,chart,judge:BeatEngine.createJudge(chart.notes,item.piano?{pads:Piano.IDS}:undefined),difficulty:options.difficulty||'easy',speed:options.speed||1,demo,mode:options.follow==='hand'?'hand':'tap',start,paused:false,pausedTime:0,readyAt:start,nextBeat:0,demoIndex:0,backIndex:0,judged:new Set(),flashes:{},ended:false,lastUI:0,judgmentUntil:0};
    state.page='game';render();window.scrollTo(0,0);for(let i=0;i<4;i++)audio.tick(start-(4-i)*beat,i===0);
    raf=requestAnimationFrame(gameFrame);
  }
  // 跟手 (follow.js): no count-in, the first target glides down two beats and waits on the line. The chart's clock is
  // s.hand.t; it runs at the song's tempo only up to the target that is waiting (followFrame). The judge is a stand-in
  // so that the page's figures and getState read the same way in both modes; nothing here is ever timed or ranked.
  function startHand(item,{bpm,chart,difficulty,speed}){
    const beat=60/bpm,hand=BeatFollow.create(chart.notes,{lead:beat*2});
    if(!hand.count){toast('这一段还没有可以跟的音符');return;}
    state.session={item,bpm,beat,chart,hand,judge:{update:()=>[],stats:()=>hand.stats(),hit:()=>({rating:'extra'}),get _events(){return [];}},difficulty,speed,demo:false,mode:'hand',
      start:audio.now,readyAt:audio.now,startedAt:audio.now,handLast:audio.now,pausedTotal:0,pauseAt:0,waitSince:performance.now(),
      paused:false,pausedTime:0,nextBeat:0,demoIndex:0,backIndex:0,judged:new Set(),flashes:{},ended:false,lastUI:0,judgmentUntil:0};
    state.page='game';render();window.scrollTo(0,0);
    raf=requestAnimationFrame(gameFrame);
  }
  // The player's clock in 跟手: the audio clock less the time spent paused, so a pause does not read as slow playing.
  const handClock=s=>audio.now-s.pausedTotal;
  // One frame of 跟手: the chart clock moves on (stopping at the waiting target) and the accompaniment that lies
  // before that target goes on the audio clock. What sits exactly on the target waits for it, and sounds with the
  // strike; when an early strike moves the clock on, whatever it jumped over is left out rather than played late.
  function followFrame(s){
    const h=s.hand,now=audio.now;
    if(s.paused){s.handLast=now;return;}
    h.advance(now-s.handLast);s.handLast=now;
    const t=h.t,limit=h.limit(),end=s.chart.duration,due=time=>time<limit-1e-6&&time-t<.1,at=time=>now+Math.max(0,time-t);
    while(s.nextBeat*s.beat<end){const bt=s.nextBeat*s.beat;if(!due(bt))break;if(bt>=t-.05){const when=at(bt);if(!s.item.piano&&s.nextBeat%2===0)audio.backing(Math.floor(s.nextBeat/8)%4,when,s.beat*1.6);if(s.item.lesson)audio.tick(when,s.nextBeat%4===0);}s.nextBeat++;}
    if(s.item.piano&&s.chart.backing){while(s.backIndex<s.chart.backing.length){const c=s.chart.backing[s.backIndex];if(!due(c.time))break;s.backIndex++;if(c.time>=t-.05)audio.chord(c.midis,at(c.time),c.length*.96);}}
  }
  const handName=(s,id)=>{if(s.item.piano){const k=pianoKeys.find(k=>k.id===id);return k?`${k.num} ${k.solfa}`:id;}return padInfo.find(p=>p.id===id)?.name||id;};
  // A strike in 跟手: the right pad moves the chart on, any other leaves it where it is.
  function followHit(s,pad,velocity){
    const r=s.hand.hit(pad,handClock(s));
    s.flashes[pad]=performance.now();(s.forces=s.forces||[]).push(velocity);
    for(const n of r.notes)s.judged.add(n.id);
    const names=r.pads.map(id=>handName(s,id)).join(' + ');
    if(r.kind==='wrong')showJudgment(`不是这个 · 找「${names}」`,true);
    else if(r.kind==='part')showJudgment(`还有「${names}」`);
    else if(r.kind==='step'){showJudgment(r.done?'走完了':'对了');s.waitSince=performance.now();}
  }
  // The line over the stage in 跟手: how it works while the first target waits, and later only if one waits long.
  function followMessage(s,message){
    const h=s.hand,verb=s.item.piano?'按':'敲',what=s.item.piano?'琴键':'鼓区';let html='';
    if(h.waiting()){
      const names=h.pending().map(id=>handName(s,id)).join(' + ');
      if(h.index===0)html=`<strong>跟手</strong><span>音符停在线上等你 · ${verb}「${names}」，下一个才会来</span>`;
      else if(performance.now()-s.waitSince>3500)html=`<span>慢慢来，曲子在等你 · ${verb}亮起的${what}「${names}」</span>`;
    }
    if(s.messageHTML!==html){s.messageHTML=html;message.innerHTML=html;message.classList.remove('paused','lead');}
  }
  // The figures over the stage in 跟手: the player's own tempo, the streak, the targets done; the pads of the waiting
  // target glow on the screen's pads as well as on the road.
  function followUI(s,t){
    const h=s.hand,st=h.stats(),pace=h.pace(6),want=new Set(h.pending());
    $('#game-score').textContent=pace?`${Math.round(s.bpm*pace)}`:'—';
    $('#game-combo').textContent=st.combo;
    $('#game-hit').textContent=`${st.hits} / ${st.total}`;
    $('#game-time').textContent=`${formatTime(Math.max(0,t))} / ${formatTime(s.chart.duration)}`;
    $('#game-progress').style.width=`${Math.min(100,100*h.index/Math.max(1,h.count))}%`;
    $$('.game-pads [data-pad]').forEach(b=>b.classList.toggle('want',want.has(b.dataset.pad)));
  }
  // A full recording: the music is the clock and every cue is a fixed position on its timeline.
  const songSpeeds=[1];    // one speed only: 原速
  async function startSongGame(item,options,demo){
    // Only the speeds the music clock was measured at (see sync-player.js); anything else snaps to the nearest.
    const speed=songSpeeds.reduce((best,v)=>Math.abs(v-(Number(options.speed)||1))<Math.abs(best-(Number(options.speed)||1))?v:best,1),difficulty=options.difficulty==='normal'?'normal':'easy';
    const chart=BeatEngine.createSongChart(item.chart,{difficulty,duration:item.duration});
    if(!chart.notes.length){toast('这首歌的鼓点提示还没有准备好');return;}
    const music=new BeatSyncPlayer({src:item.src,mp3:item.mp3,context:audio.context,rate:speed,volume:musicOn?state.musicVolume:0,onEnded:finishGame,onError:()=>songFailed(music)});
    // The judging windows stay 75 / 150 ms of real time at any playback speed.
    const s=state.session={item,bpm:Math.round(item.chart.bpm*speed),beat:chart.beat,gridOffset:chart.gridOffset,chart,judge:BeatEngine.createJudge(chart.notes,{goodWindow:.15*speed,perfectWindow:.075*speed}),difficulty,speed,demo,music,cueFrom:chart.notes[0].time,judgeFrom:chart.notes[0].time-.15*speed,judgeUntil:chart.notes[chart.notes.length-1].time+.15*speed,leadIn:false,leadBeat:0,leadLast:0,clock:0,start:0,readyAt:0,nextBeat:0,paused:false,pausedTime:0,demoIndex:0,shown:0,judged:new Set(),flashes:{},ended:false,lastUI:0,judgmentUntil:0};
    state.page='game';render();window.scrollTo(0,0);raf=requestAnimationFrame(gameFrame);
    try{await music.play();}catch(error){if(state.session===s&&!s.ended&&!s.paused&&error?.name!=='AbortError')songFailed(music);}
  }
  function songFailed(music){
    const s=state.session;if(!s||s.music!==music||s.ended||state.page!=='game')return;
    if(!s.paused){s.pausedTime=gameTime();s.paused=true;}
    s.leadIn=false;music.pause();audio.stop();
    const button=$('#pause-button');if(button){button.innerHTML=icon('play');button.setAttribute('aria-label','继续');}
    showDialog(`<div class="dialog-top"><h2 id="dialog-title">音乐没有播放起来</h2></div><p class="device-copy">音乐文件没有加载成功。请确认页面是通过本机预览地址打开的，然后再试一次。</p><div class="dialog-footer"><button class="btn secondary" data-leave="library">返回曲库</button><button class="btn" data-action="restart-game">再试一次</button></div>`);
  }
  function songMessage(s,t,message){
    let html='';
    if(s.music.waiting)html='<span>正在加载音乐…</span>';
    else if(s.leadIn)html=`<strong>${Math.max(1,Math.min(4,s.leadLast-Math.floor(BeatEngine.beatIndex(s.chart,s.music.time())+1e-6)+1))}</strong><span>先跟着音乐数拍，鼓点从刚才停下的地方继续</span>`;
    else{
      const beats=BeatEngine.beatIndex(s.chart,s.cueFrom)-BeatEngine.beatIndex(s.chart,t);
      if(beats>4)html=`<span>${s.demo?'前奏 · 听一遍示范，看鼓点怎样落下':'前奏 · 先听音乐，鼓点落到线上再敲'}</span>`;
      else if(beats>0)html=`<strong>${Math.ceil(beats)}</strong><span>${s.demo?'示范马上开始':'准备，跟着音乐敲第一下'}</span>`;
    }
    if(s.messageHTML!==html){s.messageHTML=html;message.innerHTML=html;message.classList.remove('paused');message.classList.toggle('lead',s.leadIn);}
  }
  // 跟手 is new, so 跟拍 does more than list it: six cues missed in a row is the moment a player would give up on
  // the clock, and the toast names the mode that does not have one. Once per run; a recording cannot wait, so it
  // says nothing there.
  function nudgeFollow(s){
    if(!s||s.followNudged||s.demo||s.music||s.item.fullTrack)return;
    s.followNudged=true;
    toast(`跟不上？下次在设置里选「跟手」：每个${s.item.piano?'音':'鼓点'}都会停下来等你`);
  }
  function gameTime(at){const s=state.session;if(!s)return 0;if(s.hand)return s.hand.t;if(s.paused)return s.pausedTime;if(s.music){const t=Math.max(s.music.time(at),s.pausedTime);return Number.isFinite(at)?t:(s.clock=Math.max(s.clock,t));}if(audio.now<s.readyAt)return s.pausedTime;return Math.max(0,audio.now-s.start);}
  function gameFrame(){const s=state.session;if(!s||s.ended||state.page!=='game')return;
    if(s.hand){followFrame(s);if(s.hand.done()&&s.hand.t>=s.chart.duration+.35){finishGame();return;}}
    if(s.music)s.music.sample();
    const now=audio.now,t=gameTime();
    if(s.music&&!s.paused&&s.leadIn){
      // Lead-in after a pause: the game clock waits at the pause point while the music plays up to it.
      for(;s.leadBeat<=s.leadLast;s.leadBeat++){
        const at=s.music.contextTimeAt(BeatEngine.beatTime(s.chart,s.leadBeat))-audio.outputDelay;if(at>now+.12)break;
        if(at>=now-.025)audio.tick(Math.max(now,at),BeatEngine.startsBar(s.chart,s.leadBeat));
      }
      if(s.music.time()>=s.pausedTime)s.leadIn=false;
    }
    if(s.music&&!s.paused){
      if(s.demo){
        // Each demonstration hit is put on the drum clock at the moment its beat of the recording sounds.
        while(s.demoIndex<s.chart.notes.length){const n=s.chart.notes[s.demoIndex],at=s.music.contextTimeAt(n.time)-audio.outputDelay;if(at>now+.12)break;s.demoIndex++;if(at>=now-.025)audio.hit(n.pad,n.velocity,Math.max(now,at));}
        while(s.shown<s.chart.notes.length&&s.chart.notes[s.shown].time<=t){const n=s.chart.notes[s.shown++];if(!s.judged.has(n.id)){s.judged.add(n.id);s.flashes[n.pad]=performance.now();flashPad(n.pad);}}
      }else for(const miss of s.judge.update(t)){if(miss.note)s.judged.add(miss.note.id);showJudgment('漏击，再跟上下一拍',true);}
      if(t>=s.chart.duration-.02){finishGame();return;}
    }else if(!s.paused&&!s.hand){
      const horizon=now+.10;
      while(s.start+s.nextBeat*s.beat<horizon && s.nextBeat*s.beat<s.chart.duration){const at=s.start+s.nextBeat*s.beat;if(at>=now-.025){if(!s.item.piano&&s.nextBeat%2===0)audio.backing(Math.floor(s.nextBeat/8)%4,Math.max(now,at),s.beat*1.6);if(s.item.lesson)audio.tick(Math.max(now,at),s.nextBeat%4===0);}s.nextBeat++;}
      // the piano's accompaniment: the song's own chords, quietly under the melody
      if(s.item.piano&&s.chart.backing){while(s.backIndex<s.chart.backing.length&&s.start+s.chart.backing[s.backIndex].time<horizon){const c=s.chart.backing[s.backIndex++],at=s.start+c.time;if(at>=now-.025)audio.chord(c.midis,Math.max(now,at),c.length*.96);}}
      if(s.demo){while(s.demoIndex<s.chart.notes.length&&s.start+s.chart.notes[s.demoIndex].time<horizon){const n=s.chart.notes[s.demoIndex++];if(s.start+n.time>=now-.025)playSound(n.pad,n.velocity,Math.max(now,s.start+n.time));}for(const n of s.chart.notes){if(n.time<=t&&now>=s.readyAt&&!s.judged.has(n.id)){s.judged.add(n.id);s.flashes[n.pad]=performance.now();flashPad(n.pad);}}}
      else if(now>=s.readyAt){for(const miss of s.judge.update(t)){if(miss.note)s.judged.add(miss.note.id);showJudgment('漏击，再跟上下一拍',true);s.missRun=(s.missRun||0)+1;if(s.missRun>=6)nudgeFollow(s);}}
      if(now>=s.readyAt&&t>=s.chart.duration+.35){finishGame();return;}
    }
    drawChart(t);const message=$('#stage-message');
    if(s.paused){if(!message.classList.contains('paused')){s.messageHTML=null;message.classList.add('paused');message.innerHTML=`<strong>稍停一拍</strong><span>准备好了，再回到节奏里。</span><button class="btn" data-action="pause-game" style="margin-top:15px">${icon('play')}继续演奏</button>`;}}
    else if(s.music)songMessage(s,t,message);
    else if(s.hand)followMessage(s,message);
    else if(now<s.readyAt){message.classList.remove('paused');const count=Math.ceil((s.readyAt-now)/s.beat);message.innerHTML=`<strong>${Math.min(4,count)}</strong><span>${s.demo?'听一遍示范，看看音符怎样落下':'准备好，跟着四拍开始'}</span>`;}
    else if(message.innerHTML){message.innerHTML='';message.classList.remove('paused');}
    if(performance.now()>s.judgmentUntil)$('#judgment')?.classList.remove('show');
    if(s.hand){if(performance.now()-s.lastUI>70){followUI(s,t);s.lastUI=performance.now();}}
    else if(performance.now()-s.lastUI>70){const stats=s.judge.stats(),seen=stats.hits+stats.miss+stats.wrong+stats.extra;$('#game-score').textContent=s.demo?'—':s.music?(seen?`${Math.round(100*stats.hits/seen)}%`:'—'):stats.score;$('#game-combo').textContent=s.demo?'—':stats.combo;$('#game-hit').textContent=`${s.demo?s.judged.size:stats.hits} / ${stats.total}`;$('#game-time').textContent=`${formatTime(t)} / ${formatTime(s.chart.duration)}`;$('#game-progress').style.width=`${Math.min(100,t/s.chart.duration*100)}%`;s.lastUI=performance.now();}
    raf=requestAnimationFrame(gameFrame);
  }
  // 全屏演奏: the side bar and the top bar go, the title and the numbers share one thin row, and the stage takes the
  // rest of the screen; where the browser allows it the page goes full screen as well. The choice is kept on this
  // device and comes back with the next game (play-focus in game-layout.css).
  let playFocus=(()=>{try{return localStorage.getItem('beatlab-play-focus')==='1';}catch{return false;}})(),focusFull=false,focusAskedFor=null;
  const focusLabel=on=>on?'退出全屏':'全屏演奏';
  const playFocusHTML=()=>`<button class="icon-btn play-focus-btn" data-action="play-focus" aria-pressed="${playFocus}" aria-label="${focusLabel(playFocus)}" title="${focusLabel(playFocus)}">${icon(playFocus?'shrink':'expand')}</button>`;
  function askFullscreen(){const el=document.documentElement;if(document.fullscreenElement||!el.requestFullscreen)return;
    try{el.requestFullscreen({navigationUI:'hide'}).then(()=>{focusFull=true;},()=>{});}catch{}}
  function applyPlayFocus(){const on=playFocus&&state.page==='game';document.documentElement.classList.toggle('play-focus',on);
    const b=$('[data-action="play-focus"]');if(b){b.innerHTML=icon(on?'shrink':'expand');b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',focusLabel(on));b.title=focusLabel(on);}
    if(on&&focusAskedFor!==state.session){focusAskedFor=state.session;askFullscreen();}
    if(!on&&focusFull){focusFull=false;if(document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});}}
  function setPlayFocus(on){playFocus=on;try{localStorage.setItem('beatlab-play-focus',on?'1':'0');}catch{}
    if(on)askFullscreen();applyPlayFocus();requestAnimationFrame(resizeCanvas);}
  // leaving the browser's full screen (Esc) leaves 全屏演奏 too
  document.addEventListener('fullscreenchange',()=>{if(document.fullscreenElement||!focusFull)return;focusFull=false;if(playFocus&&state.page==='game')setPlayFocus(false);});
  function resizeCanvas(){const canvas=$('#chart');if(!canvas)return;const rect=canvas.getBoundingClientRect();const dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);canvasSize={w:rect.width,h:rect.height,dpr};layoutGameKit();}
  // The 3D kit of a drum game sits at the back of the stage, in the band under the line (game-kit.js).
  function mountGameKit(){const stage=$('.stage.kit-stage');if(!stage||!window.BeatGameKit)return;layoutGameKit();window.BeatGameKit.mount(stage).then(layoutGameKit);}
  function layoutGameKit(){const s=state.session,{w,h}=canvasSize;if(state.page!=='game'||!s||s.item.piano||!window.BeatGameKit||!w||!h)return;const b=kitBand(w,h);
    $('.stage.kit-stage')?.style.setProperty('--kit-h',b.kitH+'px');
    window.BeatGameKit.layout({w,top:b.hitY-b.rise,h:b.area+b.rise,lanes:padInfo.map((p,i)=>({id:p.id,color:p.color,x:(i+.5)*b.lane,size:KIT_SPOTS[p.id].size*b.lane,y:(b.rise+KIT_SPOTS[p.id].y*b.area)/(b.area+b.rise)}))});}
  window.addEventListener('beatlab:game-kit',()=>{if(state.page==='game')mountGameKit();});
  // Night stage (the piano; a drum game is drawKitChart): the notes come down a road in perspective, about two seconds
  // of it on screen. Depth u is 0 at the judging line and 1 at the top edge; the road narrows and the notes shrink with
  // it. Timing is unchanged: a note reaches the line exactly at its time. Under the line each key is drawn, the key of
  // the next note outlined, and a hit sends its colour up its lane.
  function drawChart(t){const canvas=$('#chart');const s=state.session;if(!canvas||!s)return;const ctx=canvas.getContext('2d');const {w,h,dpr}=canvasSize;if(!w||!h)return;
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    if(!s.item.piano){drawKitChart(ctx,t,w,h);return;}
    const lanes=lanesFor(s.item),piano=!!s.item.piano,n=lanes.length,lane=w/n,hitY=h-47,travel=2.2,FAR=1.45,mid=w/2,roadW=w*.94;
    const halfAt=u=>roadW/2/(1+u*FAR),ln=u=>roadW/n/(1+u*FAR),lx=(i,u)=>mid+(i-n/2)/n*2*halfAt(u);
    const yAt=u=>hitY-hitY*(1-1/(1+u*FAR))/(1-1/(1+FAR));
    const lit=Math.min(1,Math.max(0,t/.6));
    // the room: dark violet floor, light pooled under the road, two soft beams
    const bg=ctx.createLinearGradient(0,0,0,h);bg.addColorStop(0,'#0d0b20');bg.addColorStop(.55,'#0a0918');bg.addColorStop(1,'#07060f');ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
    const wash=ctx.createRadialGradient(mid,hitY,10,mid,hitY,w*.62);wash.addColorStop(0,'rgba(139,92,246,.26)');wash.addColorStop(1,'rgba(139,92,246,0)');ctx.fillStyle=wash;ctx.fillRect(0,0,w,h);
    [[.16,-.2],[.84,.2]].forEach(([fx,tilt])=>{const x=fx*w,foot=x+w*tilt,bw=w*.16;ctx.fillStyle='rgba(139,92,246,.05)';ctx.beginPath();ctx.moveTo(x-bw*.2,0);ctx.lineTo(x+bw*.2,0);ctx.lineTo(foot+bw*.55,hitY);ctx.lineTo(foot-bw*.55,hitY);ctx.closePath();ctx.fill();});
    // the road and its lanes (the boundary between the rows of the mat drawn a little brighter)
    ctx.beginPath();ctx.moveTo(mid-halfAt(0),hitY);ctx.lineTo(mid-halfAt(1),0);ctx.lineTo(mid+halfAt(1),0);ctx.lineTo(mid+halfAt(0),hitY);ctx.closePath();
    const road=ctx.createLinearGradient(0,0,0,hitY);road.addColorStop(0,'rgba(22,17,48,.9)');road.addColorStop(1,'rgba(12,10,28,.96)');ctx.fillStyle=road;ctx.fill();
    ctx.strokeStyle='rgba(139,92,246,.6)';ctx.lineWidth=1.5;ctx.stroke();
    ctx.lineWidth=1;
    for(let i=1;i<n;i++){ctx.strokeStyle='rgba(255,255,255,.06)';ctx.beginPath();ctx.moveTo(lx(i,0),hitY);ctx.lineTo(lx(i,1),0);ctx.stroke();}
    // a hit lights its lane for a moment
    lanes.forEach((p,i)=>{const at=s.flashes&&s.flashes[p.id];const f=at?1-(performance.now()-at)/320:0;if(f<=0)return;const g=ctx.createLinearGradient(0,hitY,0,yAt(.55));g.addColorStop(0,p.color+Math.round(f*168).toString(16).padStart(2,'0'));g.addColorStop(1,p.color+'00');ctx.fillStyle=g;ctx.beginPath();ctx.moveTo(lx(i,0),hitY);ctx.lineTo(lx(i,1),0);ctx.lineTo(lx(i+1,1),0);ctx.lineTo(lx(i+1,0),hitY);ctx.closePath();ctx.fill();});
    // beat lines: a full song has its own grid (uneven when the recording has a tempo map), a short pattern starts at 0
    const grid=s.music?s.chart:{beat:s.beat,gridOffset:0,beatsPerBar:4},low=Math.floor(BeatEngine.beatIndex(grid,t))-1,high=Math.ceil(BeatEngine.beatIndex(grid,t+travel));
    for(let b=low;b<=high;b++){const at=BeatEngine.beatTime(grid,b);if(at<0)continue;const u=(at-t)/travel;if(u<0||u>1)continue;const y=yAt(u),hw=halfAt(u),bar=BeatEngine.startsBar(grid,b);ctx.strokeStyle=bar?'rgba(167,139,250,.4)':'rgba(255,255,255,.07)';ctx.lineWidth=bar?1.5:1;ctx.beginPath();ctx.moveTo(mid-hw,y);ctx.lineTo(mid+hw,y);ctx.stroke();}
    // the notes, far ones first, each with a soft bloom behind it
    const list=[];
    for(const note of s.chart.notes){if(s.judged.has(note.id)||note.time<t-.25||note.time>t+travel*1.1)continue;const i=lanes.findIndex(p=>p.id===note.pad);if(i>=0)list.push([(note.time-t)/travel,i,note]);}
    list.sort((a,b)=>b[0]-a[0]);
    for(const [u,i,note] of list){const x=lx(i+.5,u),lw=ln(u),y=yAt(u),bw=lw*.72,bh=Math.max(5,Math.min(20,lw*.2))*(s.item.lesson==='dynamics'?(note.velocity>.6?1.45:.8):1)*(piano?1.35:1),c=lanes[i].color;
      ctx.globalAlpha=.3;ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x-bw/2-bh*.8,y-bh*.85,bw+bh*1.6,bh*1.7,bh);ctx.fill();ctx.globalAlpha=1;
      ctx.beginPath();ctx.roundRect(x-bw/2,y-bh/2,bw,bh,Math.min(bh/2,bw*.22));ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.62)';ctx.beginPath();ctx.roundRect(x-bw/2+bh*.5,y-bh/2+bh*.2,Math.max(0,bw-bh),Math.max(1,bh*.24),bh*.12);ctx.fill();
      // a piano note says which key: its number, once it is large enough to read
      if(piano&&bh>=11){ctx.fillStyle='#120e22';ctx.font=`800 ${Math.round(bh*.78)}px Outfit,"Segoe UI",sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(lanes[i].num,x,y+1);ctx.textBaseline='alphabetic';}}
    // the judging line
    ctx.fillStyle='rgba(139,92,246,.08)';ctx.fillRect(0,hitY,w,h-hitY);
    ctx.fillStyle='rgba(255,94,156,'+(.18*lit).toFixed(3)+')';ctx.fillRect(mid-halfAt(0),hitY-4,roadW,8);
    ctx.strokeStyle='rgba(255,255,255,'+(.35+.6*lit).toFixed(3)+')';ctx.lineWidth=2.5;ctx.beginPath();ctx.moveTo(mid-halfAt(0),hitY);ctx.lineTo(mid+halfAt(0),hitY);ctx.stroke();
    // under the line: each key and its name, the key of the next note outlined
    const next=list.reduce((pick,[u,i])=>u>=-.02&&u<pick[0]?[u,i]:pick,[Infinity,-1])[1];
    // 跟手 lights every pad of the target that waits, not only the one note nearest the line.
    const want=s.hand?new Set(s.hand.pending().map(id=>lanes.findIndex(p=>p.id===id))):null,same=i=>want?want.has(i):i===next;
    ctx.font=`600 ${lane<64?10:11}px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif`;ctx.textAlign='center';
    // the piano: under each lane its key, a little white key with its colour, the next one outlined
    if(piano){lanes.forEach((p,i)=>{const kw=Math.min(lane-10,34),kx=(i+.5)*lane-kw/2,ky=hitY+6;
      ctx.fillStyle=same(i)?'#ffffff':'rgba(246,243,238,.82)';ctx.beginPath();ctx.roundRect(kx,ky,kw,18,[2,2,5,5]);ctx.fill();
      ctx.fillStyle=p.color;ctx.fillRect(kx+2,ky+14,kw-4,3);
      if(same(i)){ctx.strokeStyle=p.color;ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(kx-2.5,ky-2.5,kw+5,23,[4,4,7,7]);ctx.stroke();}
      ctx.fillStyle='#16122a';ctx.font=`800 11px Outfit,"Segoe UI",sans-serif`;ctx.fillText(p.num,(i+.5)*lane,ky+12);
      ctx.font=`600 ${lane<64?10:11}px "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif`;ctx.fillStyle=same(i)?'#ffffff':'#c9c3e6';ctx.fillText(p.solfa,(i+.5)*lane,h-5);});}
  }
  // A drum game (鼓面改造): eight straight lanes, the judging line, and under it the kit, each piece straight under its lane
  // (game-kit.js draws it in 3D at the back of the stage; until it is there, or without WebGL, a flat kit is drawn here).
  // A note falls down its lane at an even speed and reaches the line exactly at its time; a strike lights the lane, and
  // the light runs on down to the piece. The pieces the next notes ask for are outlined on the line and glow on the kit.
  function drawKitChart(ctx,t,w,h){const s=state.session,lanes=padInfo,n=lanes.length,{lane,area,hitY,rise}=kitBand(w,h);
    const travel=Math.min(2.8,Math.max(1.1,hitY/170)),yAt=u=>hitY-u*hitY,lit=Math.min(1,Math.max(0,t/.6)),nowMs=performance.now();
    const spotY=p=>hitY+KIT_SPOTS[p.id].y*area,spotR=p=>KIT_SPOTS[p.id].size*lane,hex=a=>Math.round(Math.max(0,Math.min(1,a))*255).toString(16).padStart(2,'0');
    // the room over the line, each lane a faint column of its own colour that brightens towards the line
    // (where the 3D kit reaches over the line, the room fades out so the tops of the cymbals show through)
    const up=window.BeatGameKit?.ready?rise:0,bg=ctx.createLinearGradient(0,0,0,hitY);bg.addColorStop(0,'#0d0b20');bg.addColorStop(1,'#0b0a1a');ctx.fillStyle=bg;ctx.fillRect(0,0,w,hitY-up);
    if(up){const fade=ctx.createLinearGradient(0,hitY-up,0,hitY);fade.addColorStop(0,'#0c0a1d');fade.addColorStop(1,'#0b0a1a00');ctx.fillStyle=fade;ctx.fillRect(0,hitY-up,w,up);}
    lanes.forEach((p,i)=>{const g=ctx.createLinearGradient(0,0,0,hitY);g.addColorStop(0,p.color+'00');g.addColorStop(1,p.color+'24');ctx.fillStyle=g;ctx.fillRect(i*lane+lane*.16,0,lane*.68,hitY);});
    ctx.lineWidth=1;ctx.strokeStyle='rgba(255,255,255,.06)';
    for(let i=1;i<n;i++){const x=Math.round(i*lane)+.5;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,hitY);ctx.stroke();}
    // a strike lights its lane for a moment
    lanes.forEach((p,i)=>{const at=s.flashes&&s.flashes[p.id];const f=at?1-(nowMs-at)/320:0;if(f<=0)return;const g=ctx.createLinearGradient(0,hitY*.3,0,hitY);g.addColorStop(0,p.color+'00');g.addColorStop(1,p.color+hex(f*.62));ctx.fillStyle=g;ctx.fillRect(i*lane+1,hitY*.3,lane-2,hitY*.7);});
    // beat lines: a full song has its own grid (uneven when the recording has a tempo map), a short pattern starts at 0
    const grid=s.music?s.chart:{beat:s.beat,gridOffset:0,beatsPerBar:4},low=Math.floor(BeatEngine.beatIndex(grid,t))-1,high=Math.ceil(BeatEngine.beatIndex(grid,t+travel));
    for(let b=low;b<=high;b++){const at=BeatEngine.beatTime(grid,b);if(at<0)continue;const u=(at-t)/travel;if(u<0||u>1)continue;const y=Math.round(yAt(u))+.5,bar=BeatEngine.startsBar(grid,b);ctx.strokeStyle=bar?'rgba(167,139,250,.34)':'rgba(255,255,255,.06)';ctx.lineWidth=bar?1.5:1;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
    // the notes, each with a soft bloom behind it
    const list=[];
    for(const note of s.chart.notes){if(s.judged.has(note.id)||note.time<t-.12||note.time>t+travel*1.05)continue;const i=lanes.findIndex(p=>p.id===note.pad);if(i>=0)list.push([(note.time-t)/travel,i,note]);}
    const bw=Math.min(lane*.66,96),baseH=Math.max(8,Math.min(16,lane*.13));
    for(const [u,i,note] of list){const x=(i+.5)*lane,y=yAt(u),bh=baseH*(s.item.lesson==='dynamics'?(note.velocity>.6?1.45:.8):1),c=lanes[i].color;
      if(y>hitY+bh)continue;
      ctx.globalAlpha=.3;ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x-bw/2-bh*.7,y-bh*.85,bw+bh*1.4,bh*1.7,bh);ctx.fill();ctx.globalAlpha=1;
      ctx.beginPath();ctx.roundRect(x-bw/2,y-bh/2,bw,bh,bh/2);ctx.fill();
      ctx.fillStyle='rgba(255,255,255,.62)';ctx.beginPath();ctx.roundRect(x-bw/2+bh*.6,y-bh/2+bh*.2,Math.max(0,bw-bh*1.2),Math.max(1,bh*.24),bh*.12);ctx.fill();}
    // which pieces the next notes ask for: 跟手 waits on every pad of its target, otherwise the note nearest the line
    const next=list.reduce((pick,[u,i])=>u>=-.02&&u<pick[0]?[u,i]:pick,[Infinity,-1]);
    const want=s.hand?new Set(s.hand.pending().map(id=>lanes.findIndex(p=>p.id===id))):new Set(list.filter(([u])=>u>=-.02&&Math.abs(u-next[0])<.004).map(([,i])=>i));
    window.BeatGameKit?.want([...want].map(i=>lanes[i]?.id).filter(Boolean));
    // the judging line, with a target for each lane
    ctx.fillStyle='rgba(255,94,156,'+(.16*lit).toFixed(3)+')';ctx.fillRect(0,hitY-4,w,8);
    ctx.strokeStyle='rgba(255,255,255,'+(.3+.55*lit).toFixed(3)+')';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,hitY);ctx.lineTo(w,hitY);ctx.stroke();
    lanes.forEach((p,i)=>{const x=(i+.5)*lane,on=want.has(i),at=s.flashes&&s.flashes[p.id],f=at?Math.max(0,1-(nowMs-at)/260):0;
      ctx.strokeStyle=p.color+hex(on?1:.5+.5*f);ctx.lineWidth=on?3:2;ctx.fillStyle=p.color+hex(.1+.5*f);ctx.beginPath();ctx.roundRect(x-bw/2,hitY-baseH/2-1,bw,baseH+2,(baseH+2)/2);ctx.fill();ctx.stroke();
      // the lane runs on, straight down onto its piece
      const top=hitY+baseH/2+2,bottom=spotY(p)-spotR(p)*.3;if(bottom>top){const g=ctx.createLinearGradient(0,top,0,bottom);g.addColorStop(0,p.color+hex((on?.55:.28)+.6*f));g.addColorStop(1,p.color+'00');ctx.fillStyle=g;ctx.fillRect(x-(1+3*f),top,2+6*f,bottom-top);}});
    if(!window.BeatGameKit?.ready)drawFlatKit(ctx,lanes,lane,spotY,spotR,want,nowMs);
  }
  // The kit without 3D: each piece seen a little from above, a cymbal a gold disc, a drum a head on its shell, the
  // kick its front head. A strike or a piece asked for lights in its colour.
  function drawFlatKit(ctx,lanes,lane,spotY,spotR,want,nowMs){const s=state.session;
    lanes.forEach((p,i)=>{const x=(i+.5)*lane,y=spotY(p),r=spotR(p),at=s.flashes&&s.flashes[p.id],f=at?Math.max(0,1-(nowMs-at)/420):0,glow=Math.max(want.has(i)?.35:0,f);
      ctx.save();ctx.shadowColor=p.color;ctx.shadowBlur=glow*24;
      if(p.cymbal){const g=ctx.createRadialGradient(x,y,r*.08,x,y,r);g.addColorStop(0,'#f1d48b');g.addColorStop(.55,'#c8a052');g.addColorStop(1,'#8a6a2c');ctx.fillStyle=g;ctx.beginPath();ctx.ellipse(x,y,r,r*.42,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#e9cf8a';ctx.beginPath();ctx.ellipse(x,y,r*.18,r*.08,0,0,Math.PI*2);ctx.fill();}
      else if(p.id==='kick'){ctx.fillStyle='#24355f';ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();ctx.fillStyle='#ece8df';ctx.beginPath();ctx.arc(x,y,r*.9,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#ff8968';ctx.lineWidth=Math.max(1.5,r*.06);ctx.beginPath();ctx.arc(x,y,r*.55,0,Math.PI*2);ctx.stroke();}
      else{const d=r*(p.id==='tomLo'?.9:.6);ctx.fillStyle='#24355f';ctx.fillRect(x-r,y,r*2,d);ctx.beginPath();ctx.ellipse(x,y+d,r,r*.42,0,0,Math.PI);ctx.fill();ctx.fillStyle='#ece8df';ctx.beginPath();ctx.ellipse(x,y,r,r*.42,0,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#c5cad4';ctx.lineWidth=Math.max(1,r*.06);ctx.stroke();}
      if(glow>0){ctx.globalAlpha=glow*.5;ctx.fillStyle=p.color;ctx.beginPath();ctx.ellipse(x,y,r,r*(p.id==='kick'?1:.42),0,0,Math.PI*2);ctx.fill();}
      ctx.restore();});
  }
  function showJudgment(text,bad=false){const el=$('#judgment');if(!el)return;el.textContent=text;el.className=`judgment show ${bad?'bad':''}`;if(state.session)state.session.judgmentUntil=performance.now()+520;}
  function flashPad(pad,velocity=.7){
    $$(`[data-pad="${pad}"]`).forEach(b=>{b.classList.add('hit');clearTimeout(b._flash);b._flash=setTimeout(()=>b.classList.remove('hit'),120);});
    if(state.page==='game')window.BeatGameKit?.show(pad,velocity);
    if(state.page==='free'&&!window.BeatGuide?.isOpen&&!window.BeatPianoGuide?.isOpen){if(isPianoPad(pad))window.BeatPianoKit?.show(pad,velocity);else window.BeatFreeKit?.show(pad,velocity);}
  }
  // silent: the hit has already been heard (an app played it through its own low-latency output).
  async function hitPad(pad,velocity=state.strength,at,silent=false){if(!state.input){toast('输入已暂停，请在输入与声音中恢复');return;}
    // A drum pad does not play the piano's keys, nor a key the drums.
    const playing=currentInstrument(),instrument=isPianoPad(pad)?'piano':padInfo.some(p=>p.id===pad)?'drum':'';
    if(instrument&&instrument!==playing)return;if(window.BeatPianoGuide?.isOpen||window.BeatPianoGuide?.playOpen){window.BeatPianoGuide.hit(pad,velocity,silent);return;}if(window.BeatPlayGuide?.isOpen){window.BeatPlayGuide.hit(pad,velocity,at,silent);return;}if(window.BeatGuide?.playOpen){window.BeatGuide.hit(pad,velocity,at,silent);return;}if(!['game','free'].includes(state.page))return;
    if(state.session?.paused)return;if(!audio.ready&&!await enableAudio())return;if(!silent)playSound(pad,velocity);flashPad(pad,velocity);window.BeatGuide?.show(pad);state.lastHit=performance.now();
    const info=padInfo.find(p=>p.id===pad)||pianoKeys.find(k=>k.id===pad);if(state.page==='free'){if($('#last-pad'))$('#last-pad').textContent=`${pianoKeys.some(k=>k.id===pad)?`${info.solfa} · ${info.num}`:info.name} · ${velocity>.8?'重':velocity<.5?'轻':'中'}击`;if($('#hit-meter'))$('#hit-meter').style.width=`${velocity*100}%`;if($('#strength-readout'))$('#strength-readout').textContent=`本次模拟强度 ${Math.round(velocity*100)}% · 非真实测力`;if(state.recording)state.record.push({pad,velocity,time:audio.now-state.recordStart});return;}
    const s=state.session;if(!s||audio.now<s.readyAt)return;if(s.hand){followHit(s,pad,velocity);return;}if(s.demo)return;const t=gameTime(at);if(s.music&&(s.leadIn||t<s.judgeFrom||t>s.judgeUntil))return;s.flashes[pad]=performance.now();for(const m of s.judge.update(t)){if(m.note)s.judged.add(m.note.id);}const r=s.judge.hit(pad,t,velocity);(s.forces=s.forces||[]).push(velocity);if(['perfect','good'].includes(r.rating))s.missRun=0;if(r.note)s.judged.add(r.note.id);showJudgment(r.rating==='perfect'?'PERFECT · 准确':r.rating==='good'?`${r.deltaMs<0?'稍早一点':'稍晚一点'} · 命中`:r.rating==='wrong'?(s.item.piano?'看清琴键，再来一次':'看清鼓区，再来一次'):(s.item.piano?'等音符到线再按':'等音符到线再敲'),!['perfect','good'].includes(r.rating));
  }
  async function pauseGame(){const s=state.session;if(!s||s.ended||s.resuming)return;if(!s.paused){s.pausedTime=gameTime();s.paused=true;s.pauseAt=audio.now;if(s.music){s.music.pause();s.leadIn=false;s.clock=s.pausedTime;const next=s.chart.notes.findIndex(n=>n.time>s.pausedTime);s.demoIndex=next<0?s.chart.notes.length:next;}audio.stop();$('#pause-button').innerHTML=icon('play');$('#pause-button').setAttribute('aria-label','继续');}else if(s.music){
      if(!state.input){toast('请先恢复输入');return;}
      s.resuming=true;
      try{
        if(!await enableAudio()||state.session!==s||state.page!=='game'||!state.input||s.ended)return;
        // The music comes back about one bar before the place it stopped, with a click on each of its
        // last four beats (see gameFrame); the cues wait and go on from where they stopped. Everything
        // follows the music's own clock, and realign() keeps that clock exact after the jump back.
        s.leadLast=Math.ceil(BeatEngine.beatIndex(s.chart,s.pausedTime)-.05)-1;
        s.leadBeat=Math.max(0,s.leadLast-3);
        s.music.realign(BeatEngine.beatTime(s.chart,s.leadBeat-.3));
        try{await s.music.play();}catch(error){if(state.session===s&&error?.name!=='AbortError'){if(s.music.element.error)songFailed(s.music);else toast('音乐没有继续播放，请再点一次继续');}return;}
        if(state.session!==s||state.page!=='game'||s.ended){s.music.pause();return;}
        s.leadIn=true;s.paused=false;$('#pause-button').innerHTML=icon('pause');$('#pause-button').setAttribute('aria-label','暂停');
      }finally{s.resuming=false;}
    }else if(s.hand){
      // 跟手 has no beat to come back in on: the chart simply goes on from where it stood.
      if(!state.input){toast('请先恢复输入');return;}
      s.resuming=true;const enabled=await enableAudio();s.resuming=false;
      if(!enabled||state.session!==s||state.page!=='game'||!state.input||s.ended)return;
      s.pausedTotal+=audio.now-s.pauseAt;s.handLast=audio.now;s.waitSince=performance.now();s.paused=false;
      $('#pause-button').innerHTML=icon('pause');$('#pause-button').setAttribute('aria-label','暂停');
    }else{if(!state.input){toast('请先恢复输入');return;}s.resuming=true;const enabled=await enableAudio();s.resuming=false;if(!enabled||state.session!==s||state.page!=='game'||!state.input)return;s.paused=false;s.readyAt=audio.now+s.beat*4;s.start=s.readyAt-s.pausedTime;s.nextBeat=Math.ceil(s.pausedTime/s.beat);s.demoIndex=s.chart.notes.findIndex(n=>n.time>=s.pausedTime);if(s.demoIndex<0)s.demoIndex=s.chart.notes.length;if(s.chart.backing){s.backIndex=s.chart.backing.findIndex(c=>c.time>=s.pausedTime-1e-6);if(s.backIndex<0)s.backIndex=s.chart.backing.length;}for(let i=0;i<4;i++)audio.tick(s.readyAt-(4-i)*s.beat,i===0);$('#pause-button').innerHTML=icon('pause');$('#pause-button').setAttribute('aria-label','暂停');}}
  // Leaderboards (account.js, signed in only). A board is one song at one key: difficulty and speed are part of it,
  // so the cover's key (基础 / 1× / 总榜) and any other view of a song never read each other's numbers by accident.
  // Lessons and the internal demo recording are not ranked, nor is a short song slowed below the three speeds the
  // account service has charts for (0.75 / 1 / 1.25). A finished play sends its strikes only when the player chooses
  // to; the account service judges them again before the score counts.
  const boardSpeeds=[1];   // one speed only: 原速
  const boardId=item=>!item||item.lesson||item.status!=='ready'?null:item.fullTrack?(item.internal?null:`full-${item.fullTrack}`):songs.some(s=>s.id===item.id)||pianoSongs.some(s=>s.id===item.id)?item.id:null;
  // The leaderboard's songs, the drum's (short songs, then the full tracks) and the piano's; instrument: the side of the mat.
  const boardItems=[...songs,...(window.BeatFullTrackCatalog||[]).map(t=>fullItem(t.id)),...pianoSongs].filter(item=>boardId(item)).map(item=>({id:boardId(item),title:item.fullTrack?`${item.title} · 整曲`:item.title,cover:item.cover||item.id,instrument:item.piano?'piano':'drum'}));
  const BOARD_TTL=60000;   // a public board read in the last minute
  const boardKey=(itemId,difficulty,speed,period)=>`${itemId}|${difficulty}|${speed}|${period}`;
  const boardCache=new Map(),boardLoading=new Set();   // key -> {at, board, best}: a public board read in the last minute
  let lastSubmit=Promise.resolve(null),boardTicket=0;
  const boardRows=entries=>`<div class="leaderboard">${entries.map(e=>`<div class="leaderboard-row${e.userId===window.BeatAccount?.user?.id?' me':''}"><span class="rank">${e.rank}</span><span class="nick">${esc(e.nickname)}</span><span class="score">${e.score}</span></div>`).join('')}</div>`;
  const clearBoards=itemId=>{[...boardCache.keys()].forEach(key=>{if(key.startsWith(`${itemId}|`))boardCache.delete(key);});};
  // Resolves {ok:true, id}, {ok:false, reason} or null (nothing to send: a guest, a demonstration, a song without a board).
  async function submitScore(r){
    if(!window.BeatAccount?.user||!r||r.demo||!r.stats)return null;
    const itemId=boardId(r.item),chart=r.stats._chart;if(!itemId||!chart)return null;
    if(!boardSpeeds.includes(r.speed))return {ok:false,reason:'只有原速（1×）的成绩计入排行榜'};
    if(!globalThis.crypto?.subtle)return {ok:false,reason:'当前页面不是安全连接，成绩无法校验'};
    try{
      // The canonical form of tools/export-charts.cjs, whose hashes the account service knows.
      const canonical=JSON.stringify(chart.notes.map(n=>({id:n.id,pad:n.pad,t:parseFloat(n.time.toFixed(6))})));
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
      const chartHash=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
      const {score,hits,perfect,good,miss,wrong,extra,maxCombo,total}=r.stats;
      const saved=await window.BeatAccount.submitScore({itemId,difficulty:r.difficulty,speed:r.speed,chartHash,events:r.stats._events||[],stats:{score,hits,perfect,good,miss,wrong,extra,maxCombo,total},duration:r.stats._duration??chart.duration});
      clearBoards(itemId);clearChampions();window.BeatLeaderboard?.invalidate(itemId);   // the leaderboard page reads this song's boards again
      return {ok:true,id:saved?.score?.id};
    }catch(error){return {ok:false,reason:error?.status===401?'':String(error?.message||'')};}
  }
  // ---- the result page: the player settles the run; finishing it never saves or sends anything on its own -------------
  // A run that can go on a public board: a song with one, at one of the board speeds.
  const rankable=r=>!!r&&!r.demo&&r.follow!=='hand'&&!!boardId(r.item)&&boardSpeeds.includes(r.speed);
  const keyLabel=r=>`${r.difficulty==='normal'?'进阶':'基础'}${r.speed===1?'':` · ${r.speed}×`}`;
  // The record of 我的记录, written as it always has been, and the work beside it: the same id, so the record
  // can open the run it came from. The work is the run itself (works.js); the same strike list is what the
  // boards are sent, never the sound.
  function saveResultLocal(r){
    const id=Date.now().toString(36);
    state.history.unshift({id,itemId:r.item.id,title:r.item.title,cover:r.item.cover||r.item.id,lesson:r.item.lesson||null,bpm:r.bpm,difficulty:r.difficulty,speed:r.speed,score:r.stats.score,duration:r.stats._chart.duration,date:new Date().toISOString()});
    state.history=state.history.slice(0,30);
    saveStore('beatlab-history',state.history);
    if(r.item.lesson&&r.stats.score>=course.PASS)notePassed(r.item.lesson);
    const work=works?.build(r,{id,forces:r.forces||[],fallbackForce:state.strength});
    if(work){state.works=works.add(state.works,work);saveStore('beatlab-works',state.works);}
  }
  // mode: 'local' (my records only, 不上榜) | 'board' (local first, then sent to the boards) | 'discard' (nothing kept,
  // nothing sent). Settled once per run; a demonstration has nothing to settle. leaving: the page is going away, so
  // nothing is drawn again.
  function settleResult(mode,leaving=false){
    const r=lastResult;
    if(!r||r.demo||r.follow==='hand'||resultChoice||!['local','board','discard'].includes(mode))return;
    resultChoice=mode;
    if(mode!=='discard')saveResultLocal(r);
    if(mode==='board'){
      resultSubmitState='pending';
      lastSubmit=submitScore(r);   // on success it clears this song's boards, the leaderboard page's and the champions
      // The board is already waiting for this answer (loadResultLeaderboard); the receipt only needs to say how it went.
      lastSubmit.catch(()=>null).then(sent=>{if(lastResult!==r)return;resultSubmitState=sent||'none';if(state.page==='result')refreshResultChoice();});
    }
    if(!leaving&&state.page==='result')refreshResultView();
  }
  // Leaving the result page undecided (another page, 再来一次, 听示范, closing the tab) keeps the run in my records only;
  // it never goes on a board by itself.
  function leaveResult(){if(state.page==='result')settleResult('local',true);}
  // Once the run is settled, the page changes only where it says so (the line under the heading, the choice, the
  // board's place) instead of being drawn again: the celebration that may still be on screen goes on. The receipt
  // starts at the height of the choice it replaces and settles to its own, so the board beside it follows smoothly.
  function refreshResultView(){
    const r=lastResult;if(!r)return;
    const status=$('#result-status');if(status)status.textContent=resultHeading(r);
    const box=$('#result-choice');
    if(box){
      const was=box.offsetHeight;box.outerHTML=resultChoiceHTML(r);
      const next=$('#result-choice');
      if(next){
        next.classList.add('just');   // the receipt arrives with a little pop, this once
        if(!reducedMotion()&&was>next.offsetHeight){
          next.style.minHeight=was+'px';void next.offsetHeight;
          requestAnimationFrame(()=>{next.style.minHeight='0px';});
          next.addEventListener('transitionend',()=>{next.style.minHeight='';},{once:true});
        }
        next.focus({preventScroll:true});
      }
    }
    const place=$('#result-place');if(place)place.innerHTML=resultPlacePending()||resultPlaceLoading();
    loadResultLeaderboard();
  }
  function refreshResultChoice(){const box=$('#result-choice');if(!box||!resultChoice)return;box.className=receiptClass()+(box.classList.contains('just')?' just':'');box.innerHTML=receiptInner();}
  // What became of the run, as the receipt that replaces the choice says it.
  function receiptState(){
    const sent=resultSubmitState,circlesOnly=window.BeatAccount?.user?.onBoard===false;
    if(resultChoice==='discard')return {kind:'discard',ico:'close',title:'已放弃',text:'这次成绩没有保存。'};
    if(resultChoice==='local')return {kind:'local',ico:'check',title:'已存本地',text:'保存在我的记录，不上榜。'};
    if(sent==='pending')return {kind:'pending',ico:'trophy',title:'正在上榜…',text:'已保存在我的记录，正在提交排行榜。'};
    if(sent?.ok)return {kind:'board',ico:'trophy',title:circlesOnly?'已进入圈子榜':'已全网上榜',text:circlesOnly?'已保存在我的记录，并进入圈子排行榜。':'已保存在我的记录，并参加了总榜和本周榜。'};
    if(sent?.ok===false)return {kind:'failed',ico:'info',title:'上榜没有成功',text:`已保存在我的记录${sent.reason?`；${esc(sent.reason)}`:'。'}`};
    if(sent==='none')return {kind:'local',ico:'check',title:'已保存',text:'已保存在我的记录；这次没有提交到排行榜。'};
    return {kind:'local',ico:'check',title:'已保存',text:'已保存在我的记录。'};
  }
  const receiptClass=()=>`result-choice settled ${receiptState().kind}`;
  const receiptInner=()=>{const s=receiptState();return `<span class="receipt-icon" aria-hidden="true">${s.kind==='pending'?'<span class="rb-spin"></span>':icon(s.ico)}</span><div class="receipt-copy"><strong>${s.title}</strong><p>${s.text}</p></div><span class="receipt-rank" id="result-receipt-rank" hidden></span>`;};
  const resultHeading=r=>r.demo?'示范不产生个人成绩':resultChoice==='discard'?'这次成绩没有保存':resultChoice?'已保存在我的记录':'在下方选择是否保存这次成绩';
  // Right under the score: 全网上榜 as the big button for a signed-in player whose run can go on a board, else 存本地;
  // 放弃 always. A guest is told that signing in lets the run go on the board (the sign-in button is on the board's
  // side). Once settled, a receipt says what became of the run (and, on the board, its place).
  function resultChoiceHTML(r){
    if(!r||r.demo)return'';
    if(resultChoice)return `<div class="${receiptClass()}" id="result-choice" tabindex="-1" role="status">${receiptInner()}</div>`;
    const account=window.BeatAccount,user=account?.user,onBoard=!!user&&rankable(r);
    // forecast: the place this run would take, written in once the board has been read (loadResultLeaderboard).
    const card=(mode,ico,title,copy,kind,forecast=false)=>`<button class="choice-card ${kind}" data-result-choice="${mode}"><span class="choice-icon" aria-hidden="true">${icon(ico)}</span><span class="choice-text"><strong>${title}</strong><span>${copy}</span>${forecast?'<em class="choice-forecast" id="choice-forecast" hidden></em>':''}</span>${kind.startsWith('hero')?`<span class="choice-go" aria-hidden="true">${icon('arrow')}</span>`:''}</button>`;
    const cards=onBoard
      ?[card('board','trophy','全网上榜',user.onBoard===false?'只进入圈子排行榜：你已退出公开排行榜':'保存并参加总榜和本周榜，同时进入圈子榜','hero board',user.onBoard!==false),card('local','download','存本地','保存在我的记录，不上榜','plain'),card('discard','close','放弃','不保存这次成绩','ghost')]
      :[card('local','download','存本地','保存在我的记录，不上榜','hero local'),card('discard','close','放弃','不保存这次成绩','ghost')];
    let note='';
    if(!user&&account?.configured&&rankable(r))note=`<p class="choice-note">${icon('info')}<span>登录后，这次成绩可以放上排行榜；不登录也可以先存本地。</span></p>`;
    else if(boardId(r.item)&&!boardSpeeds.includes(r.speed))note=`<p class="choice-note">${icon('info')}<span>只有原速（1×）的成绩可以上榜。</span></p>`;
    return `<section class="result-choice" id="result-choice" aria-labelledby="result-choice-title"><span class="choice-frame" aria-hidden="true"></span><div class="choice-head"><span class="choice-badge"><i></i>待处理</span><h3 id="result-choice-title">这次成绩怎么处理？</h3><span class="choice-tip">离开本页默认存本地</span></div><div class="choice-actions ${cards.length>2?'three':'two'}">${cards.join('')}</div>${note}</section>`;
  }

  // ---- how the result looks: the grade, the score ring, the run in numbers, the next step ----------------------------
  // The grade: the score gives the letter and its sign (S 95, A+ 90, A 85, A− 80, B+ 75, B 70, B− 65, C+ 60, C 50, C−
  // below 50); S+ is a flawless run, every cue hit and nothing struck besides. A run whose longest streak covers at
  // least half of the cues climbs one step, up to A+: an S takes 95 points.
  const GRADES=['C-','C','C+','B-','B','B+','A-','A','A+','S','S+'],GRADE_FLOORS=[0,50,60,65,70,75,80,85,90,95];
  const GRADE_RULES='评级看得分：S+ 全部命中且没有多敲，S 95 分以上，A+ 90，A 85，A− 80，B+ 75，B 70，B− 65，C+ 60，C 50，C− 50 分以下。最大连击达到全曲一半时再升一档（最高到 A+）。';
  function gradeOf(stats){
    const score=Number(stats?.score)||0,total=Number(stats?.total)||0;
    let base=0;GRADE_FLOORS.forEach((floor,i)=>{if(score>=floor)base=i;});
    if(total>0&&stats.hits>=total&&!stats.extra)base=10;
    const step=total>0&&(Number(stats?.maxCombo)||0)*2>=total&&base<8?base+1:base,label=GRADES[step];
    return {label,letter:label[0],sign:label.slice(1),boosted:step>base,tier:label[0].toLowerCase()};
  }
  const gradeText=g=>`${g.letter}${g.sign==='+'?'+':g.sign?'−':''}`;
  const GAUGE=389.56;   // 2π × 62: the length of the score ring
  function resultHeroHTML(r,g){
    const s=r.stats,score=Math.max(0,Math.min(100,Number(s.score)||0));
    const meta=[r.item.lesson?'关卡练习':'',r.difficulty==='normal'?'进阶':'基础',r.speed===1?'':`${r.speed}×`,`${r.bpm} BPM`].filter(Boolean).join(' · ');
    const song=`<div class="hero-song"><img src="${cover(r.item.cover||r.item.id)}" alt=""><div><div class="eyebrow">${r.demo?'LISTEN · THEN PLAY':'YOUR SESSION'}</div><h2>${esc(r.item.title)}</h2><p>${meta}</p></div></div>`;
    const gauge=off=>`<svg class="score-gauge" viewBox="0 0 160 160" aria-hidden="true"><defs><linearGradient id="result-score-grad" x1="0" y1="0" x2="1" y2="1"><stop class="g-stop1" offset="0"/><stop class="g-stop2" offset=".55"/><stop class="g-stop3" offset="1"/></linearGradient></defs><circle class="gauge-ticks" cx="80" cy="80" r="74"/><circle class="gauge-track" cx="80" cy="80" r="62"/><circle class="gauge-fill" cx="80" cy="80" r="62" transform="rotate(-90 80 80)" style="--off:${off}px"/></svg>`;
    const frame='<span class="hero-frame" aria-hidden="true"></span><span class="hero-beams" aria-hidden="true"><i></i><i></i></span>';
    if(r.demo)return `<section class="result-hero">${frame}${song}<div class="hero-stage"><div class="hero-core"><div class="score-orbit" role="img" aria-label="示范完成">${gauge(0)}<div class="score-core" aria-hidden="true"><strong>♪</strong><span>示范完成</span></div></div></div><p class="hero-tag">跟着提示，敲出自己的声音</p></div></section>`;
    const tag=g.tier==='s'?'完美的节奏，这一段闪闪发光':g.tier==='a'?'节奏感正在发光':g.tier==='b'?'不错，继续保持':'第一步，就是开始';
    const sign=g.sign?`<sup>${g.sign==='+'?'+':'−'}</sup>`:'';
    return `<section class="result-hero">${frame}${song}<div class="hero-stage"><div class="hero-core">`
      +`<div class="grade-emblem" role="img" aria-label="评级 ${gradeText(g)}" title="${GRADE_RULES}"><span class="grade-rays" aria-hidden="true"></span><span class="grade-disc" aria-hidden="true"></span><span class="grade-sparks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span><span class="grade-letter" aria-hidden="true">${g.letter}${sign}</span><span class="grade-caption" aria-hidden="true">RANK</span></div>`
      +`<div class="score-orbit" role="img" aria-label="本次得分 ${score} 分">${gauge((GAUGE*(1-score/100)).toFixed(2))}<div class="score-core" aria-hidden="true"><strong data-score="${score}">${score}</strong><span>本次得分 / 100</span></div></div>`
      +`</div><p class="hero-tag">${tag}</p>${g.boosted?`<p class="hero-chip">${icon('bolt')}最大连击超过全曲一半，评级升一档</p>`:''}</div></section>`;
  }
  // The run in numbers, as a rhythm game shows it: hits, the longest streak and the misses in large figures, then every
  // judgement with its share of the chart's cues. 命中 = 准确 + 稍偏; 未命中 = 错区 + 漏击; 额外击打 are strikes with no cue.
  function resultPerfHTML(s){
    const total=Math.max(1,Number(s.total)||0),share=n=>Math.max(0,Math.min(100,Math.round(100*n/total))),misses=s.miss+s.wrong;
    const metric=(kind,label,value,sub,part)=>`<div class="perf-metric ${kind}"><span class="perf-label">${label}</span><strong>${value}</strong><span class="perf-sub">${sub}</span><span class="perf-line" aria-hidden="true"><i style="width:${part}%"></i></span></div>`;
    const judge=(kind,name,en,n)=>`<li class="${kind}"><span class="j-name">${name}<em>${en}</em></span><span class="j-bar" aria-hidden="true"><i style="width:${n?Math.max(3,share(n)):0}%"></i></span><b>${n}</b></li>`;
    return `<section class="result-perf" aria-labelledby="result-perf-title"><div class="perf-head"><div><div class="eyebrow">PERFORMANCE</div><h3 id="result-perf-title">本次表现</h3></div><span class="perf-extra" title="没有对应鼓点的敲击">额外击打 <b>${s.extra}</b></span></div>`
      +`<div class="perf-metrics">${metric('hit','命中',`${s.hits}<small>/ ${s.total}</small>`,`命中率 ${share(s.hits)}%`,share(s.hits))}${metric('combo','最大连击',s.maxCombo,`全曲 ${s.total} 个鼓点`,share(s.maxCombo))}${metric('miss','未命中',misses,`错区 ${s.wrong} · 漏击 ${s.miss}`,share(misses))}</div>`
      +`<ul class="perf-judges">${judge('perfect','准确','PERFECT',s.perfect)}${judge('good','稍偏','GOOD',s.good)}${judge('wrong','错区','WRONG',s.wrong)}${judge('miss','漏击','MISS',s.miss)}</ul></section>`;
  }
  // The lesson after this one in the course, for a lesson run that reached the pass mark.
  const passedNext=r=>{if(!r||r.demo||!r.item.lesson||r.stats.score<course.PASS)return null;const c=courseOf(r.item.lesson),l=c.lessonById(r.item.lesson);return l?c.lessons[l.index+1]||null:null;};
  function resultNextHTML(r,g,advice){
    const lesson=!r.demo&&r.item.lesson?courseFor(r.item.lesson):null,passed=!!lesson&&r.stats.score>=course.PASS,next=passedNext(r);
    const tip=r.demo?(r.item.piano?`点击开始演奏，用 ${pianoKeyHint} 或屏幕琴键跟上旋律。`:`点击开始演奏，用 ${padKeys} 或屏幕鼓面跟上节奏。`)
      :lesson?(next?`得分达到 ${course.PASS}，下一关「${esc(next.title)}」已解锁。`:passed?'最后一关也完成了，整套课程全部通关。':`得分达到 ${course.PASS} 就能解锁下一关，可以先听一遍示范。`)
      :g&&(g.tier==='s'||g.tier==='a')?(r.difficulty!=='normal'?'试试进阶谱面，挑战更高的评级。':'状态正好，再来一次冲击更高分。')
      :'先听一遍示范，再跟着完成这一段。';
    const slow='';   // one speed only (原速): no 以更慢速度再练
    const buttons=next
      ?`<button class="btn" data-action="result-next-lesson">${icon('arrow')}下一关</button><button class="btn secondary" data-action="result-retry">${icon('play')}再来一次</button>`
      :`<button class="btn" data-action="result-retry">${icon('play')}${r.demo?'开始演奏':'再来一次'}</button><button class="btn secondary" data-action="result-demo">${icon('headphones')}听示范</button>`;
    return `<section class="result-next"><span class="next-icon" aria-hidden="true">${icon('star')}</span><div class="next-copy"><div class="eyebrow">NEXT LITTLE STEP</div><h3>${advice}</h3><p>${tip}</p>${slow}</div><div class="result-buttons">${buttons}</div></section>`;
  }

  // ---- the board on the right: the run's own board (总榜 at its difficulty and speed), always ten places ---------------
  const BOARD_ROWS=10;
  const hueOf=id=>(Math.abs(Number(id)||0)*137)%360;
  const initialOf=name=>Array.from(String(name||'').trim())[0]||'?';
  function resultBoardHTML(r){
    const account=window.BeatAccount;
    if(!account?.configured||!r||r.demo||!rankable(r))return'';
    const head=`<div class="rb-head"><span class="rb-icon">${icon('trophy')}</span><div><h2 id="result-board-title">排行榜</h2><p>总榜 · ${keyLabel(r)}</p></div><span class="rb-top10">TOP 10</span></div>`;
    if(!account.user){
      // Nothing is read for a guest: ten locked places behind the invitation to sign in.
      const ghost=Array.from({length:BOARD_ROWS},(_,i)=>`<li class="rb-row${i<3?` rb-${i+1}`:''}"><span class="rb-rank">${i+1}</span><span class="rb-avatar">${icon('lock')}</span><span class="rb-name">？？？</span><span class="rb-meter"><i style="width:${96-i*8}%"></i></span><b class="rb-score">—</b></li>`).join('');
      return `<aside class="result-board guest" aria-labelledby="result-board-title">${head}<div class="rb-body"><ol class="rb-list rb-ghost" aria-hidden="true">${ghost}</ol><div class="rb-guest-card"><span class="rb-guest-icon">${icon('trophy')}</span><strong>登录后查看排行榜</strong><p>成绩可以上排行榜，也能和圈子里的朋友比一比。</p><button class="btn" data-account="open">${icon('trophy')}登录 / 注册</button></div></div></aside>`;
    }
    const skeleton=Array.from({length:BOARD_ROWS},()=>'<li class="rb-row skeleton"><span class="rb-rank"></span><span class="rb-avatar"></span><span class="rb-name"></span><span class="rb-meter"></span><b class="rb-score"></b></li>').join('');
    return `<aside class="result-board" aria-labelledby="result-board-title">${head}<div class="rb-place" id="result-place">${resultPlacePending()||resultPlaceLoading()}</div><div class="rb-body" id="result-leaderboard" aria-busy="true"><ol class="rb-list" aria-label="正在加载排行榜">${skeleton}</ol></div><div class="rb-foot"><span>每人只算最好的一次</span><button class="small-link" data-nav="leaderboard">查看完整排行榜 ${icon('arrow')}</button></div></aside>`;
  }
  const resultPlacePending=()=>resultChoice==='board'&&resultSubmitState==='pending'?'<p class="rb-hint"><span class="rb-spin" aria-hidden="true"></span><span>正在提交，马上揭晓本次名次…</span></p>':'';
  const resultPlaceLoading=()=>'<p class="rb-hint rb-hint-skeleton" aria-hidden="true"></p>';
  // The place this run would take on the board if it were sent: 0 when it would not beat my best there, -1 when the
  // board is not known, 101 when it would land below the hundred places a board lists. Worked out from the board
  // itself: at the same score whoever got there first stays ahead, so every score as high or higher counts.
  function forecastRank(r,best,entries,me){
    const score=r.stats.score;
    if(best&&best.score>=score)return 0;
    if(!Array.isArray(entries))return -1;
    const ahead=entries.filter(e=>e.userId!==me&&e.score>=score).length;
    return ahead<100?ahead+1:101;
  }
  // This run's place, above the list: a banner once it is on the board; before the choice, the place it would take.
  function resultPlaceHTML(r,{sent,submitted,best,week,onBoard,entries,me}){
    if(sent&&sent.ok===false)return `<p class="rb-note error">${icon('info')}<span>这次成绩没有计入排行榜${sent.reason?`：${esc(sent.reason)}`:'。'}</span></p>`;
    if(!onBoard)return `<p class="rb-note">${icon('info')}<span>${submitted?'这次成绩只进入圈子排行榜：':''}你没有参加公开排行榜，成绩只在圈子排行榜上显示，可以在「我的账号」里打开。</span></p>`;
    if(submitted&&best&&sent.id!=null&&best.id===sent.id){
      const weekRank=week?(week.best?week.best.rank:0):null;   // null: this week's place could not be read
      const sub=weekRank>0?`本周第 ${weekRank} 名`:weekRank===0?'本周还没有上榜':'';
      if(!(best.rank>0))return `<div class="rb-banner"><div class="rb-banner-copy"><small>本次成绩已提交</small><strong>${sub||'排行榜稍后更新'}</strong></div></div>`;
      const podium=best.rank<=3;
      return `<div class="rb-banner${podium?' podium':''}">${podium?`<span class="rb-banner-crown">${icon('crown')}</span>`:''}<div class="rb-banner-copy"><small>本次成绩 · 总榜</small><strong>第<b>${best.rank}</b>名</strong></div>${sub?`<span class="rb-banner-week">${sub}</span>`:''}</div>`;
    }
    if(submitted&&best)return `<div class="rb-banner muted"><div class="rb-banner-copy"><small>本次 ${r.stats.score} 分 · 没有超过你的最好成绩</small><strong>最好 <b>${best.score}</b> 分${best.rank>0?` · 总榜第 ${best.rank} 名`:''}</strong></div></div>`;
    const mine=best?`你在这张榜的最好成绩 <b>${best.score}</b> 分${best.rank>0?` · 第 ${best.rank} 名`:''}`:'';
    if(!resultChoice){
      const rank=forecastRank(r,best,entries,me);
      if(rank===0)return `<p class="rb-hint">${icon('trophy')}<span>${mine}，这次没有超过它。</span></p>`;
      const could=rank<0?'看看能排第几':rank>100?'就可以进入总榜':`就可以排到第 <b>${rank}</b> 名`;
      return `<p class="rb-hint strong">${icon(rank>0&&rank<=3?'crown':'trophy')}<span>这次 <b>${r.stats.score}</b> 分，选「全网上榜」${could}！</span></p>`;
    }
    return `<p class="rb-hint">${icon('trophy')}<span>${mine||'这张榜上还没有你的成绩。'}</span></p>`;
  }
  // Always ten places: the first ten of the board, then 虚位以待 for those nobody holds yet. enter: the first rows drawn
  // for this result rise one after another; fresh: my row has just landed there.
  function resultRowsHTML(entries,me,enter,fresh){
    const rows=entries.slice(0,BOARD_ROWS).map((e,i)=>{const mine=e.userId===me;return `<li class="rb-row${e.rank<=3?` rb-${e.rank}`:''}${mine?' me':''}${mine&&fresh?' fresh':''}" style="--i:${i}"><span class="rb-rank">${e.rank}</span><span class="rb-avatar" style="--hue:${hueOf(e.userId)}">${esc(initialOf(e.nickname))}</span><span class="rb-name">${esc(e.nickname)}${mine?'<em>我</em>':''}</span><span class="rb-meter" aria-hidden="true"><i style="width:${Math.max(4,Math.min(100,e.score))}%"></i></span><b class="rb-score">${e.score}</b></li>`;});
    // The first free place is the one up for grabs: it says so.
    const firstFree=rows.length+1;
    for(let rank=firstFree;rank<=BOARD_ROWS;rank++){const open=rank===firstFree;rows.push(`<li class="rb-row vacant${open?' next':''}${rank<=3?` rb-${rank}`:''}" style="--i:${rank-1}"><span class="rb-rank">${rank}</span><span class="rb-avatar" aria-hidden="true">${icon('plus')}</span><span class="rb-name">虚位以待${open?'<i class="rb-tag">等你来</i>':''}</span><span class="rb-meter" aria-hidden="true"><i></i></span><b class="rb-score" aria-hidden="true">—</b></li>`);}
    return `<ol class="rb-list${enter?' enter':''}" aria-label="前 ${BOARD_ROWS} 名">${rows.join('')}</ol>`;
  }
  // Once the run has been sent (when it was), where it landed, then the first ten at the run's own key. Before the run
  // is settled, the same board helps to decide.
  async function loadResultLeaderboard(){
    const ticket=++boardTicket,r=lastResult,account=window.BeatAccount,itemId=boardId(r?.item);
    if(!rankable(r)||!account?.user||!$('#result-leaderboard'))return;
    const sent=await lastSubmit.catch(()=>null);
    if(ticket!==boardTicket||lastResult!==r||!$('#result-leaderboard'))return;   // drawn again or left meanwhile
    const owner=account.user?.id,submitted=resultChoice==='board'&&sent?.ok===true;
    const [board,mine,week]=await Promise.all([
      account.getLeaderboard(itemId,'all',r.difficulty,r.speed).catch(()=>null),
      account.getMyBest(itemId,'all',r.difficulty,r.speed).catch(()=>null),
      account.getMyBest(itemId,'week',r.difficulty,r.speed).catch(()=>null)]);
    const el=$('#result-leaderboard'),place=$('#result-place');if(ticket!==boardTicket||lastResult!==r||!el)return;
    el.removeAttribute('aria-busy');
    if(!account.user){if(place)place.innerHTML='';el.innerHTML=`<div class="rb-empty">${icon('lock')}<p>登录已失效，请重新登录后再查看排行榜。</p></div>`;return;}
    const best=mine?.best||null,pb=submitted&&best&&sent.id!=null&&best.id===sent.id;
    if(board&&account.user.id===owner)boardCache.set(boardKey(itemId,r.difficulty,r.speed,'all'),{at:Date.now(),board,best});
    if(place)place.innerHTML=resultPlaceHTML(r,{sent,submitted,best,week,onBoard:account.user.onBoard!==false,entries:board?board.entries:null,me:account.user.id});
    const pill=$('#result-receipt-rank');
    if(pill&&pb&&best.rank>0){pill.hidden=false;pill.innerHTML=`${icon(best.rank<=3?'crown':'trophy')}<span>总榜第 ${best.rank} 名</span>`;}
    // Before the choice, the big 全网上榜 button says where this run would land.
    const forecast=$('#choice-forecast');
    if(forecast&&!resultChoice&&board&&account.user.onBoard!==false){
      const rank=forecastRank(r,best,board.entries,account.user.id);
      if(rank>0){forecast.hidden=false;forecast.innerHTML=`${icon(rank<=3?'crown':'trophy')}<span>${rank>100?'预计进入总榜':`预计总榜第 ${rank} 名`}</span>`;}
    }
    const first=!el.dataset.shown;el.dataset.shown='1';
    el.innerHTML=!board?`<div class="rb-empty">${icon('info')}<p>排行榜暂时没有加载出来。</p><button class="btn secondary" data-action="result-board-retry">${icon('reset')}重新加载</button></div>`
      :resultRowsHTML(board.entries,account.user.id,first,pb&&!first);
  }

  // ---- the entrance: once per run ------------------------------------------------------------------------------------
  // The score counts up while its ring fills, then the grade lands like a stamp and fireworks go off around it, over
  // the whole page. Drawn again later (a sign-in, coming back to the tab), the page simply shows where it all ended;
  // with reduced motion nothing moves.
  const reducedMotion=()=>!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function playResultIntro(r){
    if(!r||r.demo||reducedMotion())return;
    const number=$('.score-orbit strong[data-score]');
    if(number)countUp(number,Number(number.dataset.score)||0,1250);
    const g=gradeOf(r.stats);
    setTimeout(()=>{if(lastResult===r&&state.page==='result')launchConfetti($('.result-confetti'),g);},1150);
  }
  function countUp(el,target,ms){
    const start=performance.now();el.textContent='0';
    const step=now=>{if(!el.isConnected)return;const t=Math.min(1,(now-start)/ms);el.textContent=String(Math.round(target*(1-Math.pow(1-t,3))));if(t<1)requestAnimationFrame(step);};
    requestAnimationFrame(step);
  }
  // Confetti, sparks and fireworks on a canvas over the page, starting from the grade. The higher the grade, the bigger
  // the show: an S gets three fireworks and two rounds of poppers from the score card's corners, a C a small, friendly
  // burst. It stops by itself after a few seconds, or as soon as the page is left.
  const CONFETTI={s:['#fff4c9','#ffd25e','#ffb347','#ff8968','#ffffff','#bdacf0'],a:['#a5dbca','#dcfff4','#6fd0e8','#bdacf0','#ffffff','#e7cf90'],b:['#bdacf0','#8fa4ee','#e2dbff','#a5dbca','#ffffff'],c:['#ff9d7f','#e7cf90','#ffd8c9','#a5dbca','#ffffff']};
  function launchConfetti(canvas,g){
    if(!canvas||!canvas.isConnected)return;
    const W=document.documentElement.clientWidth||window.innerWidth,H=document.documentElement.clientHeight||window.innerHeight,ctx=canvas.getContext('2d');if(!W||!H||!ctx)return;
    const dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
    const em=$('.grade-emblem')?.getBoundingClientRect(),hero=$('.result-hero')?.getBoundingClientRect();
    const ox=em?em.left+em.width/2:W/2,oy=em?em.top+em.height/2:H/3;
    const clampX=x=>Math.max(36,Math.min(W-36,x)),clampY=y=>Math.max(36,Math.min(H-36,y));
    const floor=Math.min(H-6,hero?hero.bottom-6:H-6),leftX=hero?Math.max(10,hero.left+16):16,rightX=hero?Math.min(W-10,hero.right-16):W-16;
    const tier=g.tier,power={s:1,a:.82,b:.64,c:.5}[tier]||.5,colors=CONFETTI[tier]||CONFETTI.a,parts=[];
    const pick=()=>colors[Math.random()*colors.length|0];
    const add=(x,y,angle,speed,kind,extra)=>parts.push(Object.assign({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,kind,color:pick(),
      size:kind==='spark'?1.3+Math.random()*1.5:kind==='glitter'?1+Math.random()*1.4:kind==='dot'?1.6+Math.random()*2:5+Math.random()*5,
      rot:Math.random()*6.28,vr:(Math.random()-.5)*.32,tilt:Math.random()*6.28,vt:.07+Math.random()*.13,life:0,
      max:kind==='spark'?50+Math.random()*28:kind==='glitter'?70+Math.random()*50:kind==='dot'?70+Math.random()*40:130+Math.random()*70},extra));
    const burst=n=>{for(let i=0;i<n;i++){const roll=Math.random();add(ox,oy,Math.random()*6.283,(2.4+Math.random()*4.6)*(.75+power*.35),roll<.4?'spark':roll<.55?'dot':'paper');}};
    // A firework: one colour, sparks on a ring that slows and falls, glitter twinkling in the middle.
    const firework=(x,y,n)=>{x=clampX(x);y=clampY(y);const color=pick(),turn=Math.random()*6.283;
      for(let i=0;i<n;i++)add(x,y,turn+i/n*6.283+(Math.random()-.5)*.12,3.3+Math.random()*1.1,'spark',{color,drag:.958,gravity:.03,max:66+Math.random()*26});
      for(let i=0;i<Math.round(n*.5);i++)add(x,y,Math.random()*6.283,Math.random()*3,'glitter');};
    const popper=(x,dir,n)=>{for(let i=0;i<n;i++)add(x,floor,-Math.PI/2+dir*(.25+Math.random()*.55),6+Math.random()*6.5,Math.random()<.2?'dot':'paper');};
    const pops=n=>{popper(leftX,1,n);popper(rightX,-1,n);};
    const plan=({
      s:[[0,()=>burst(90)],[160,()=>firework(ox-210,oy-70,60)],[420,()=>firework(ox+230,oy-110,60)],[650,()=>pops(34)],[900,()=>firework(ox+30,oy-180,68)],[1150,()=>firework(ox+620,oy-40,64)],[1350,()=>{pops(28);burst(40);}],[1700,()=>firework(ox+560,oy+220,56)]],
      a:[[0,()=>burst(72)],[300,()=>firework(ox-190,oy-80,52)],[560,()=>firework(ox+210,oy-100,52)],[700,()=>pops(26)],[1000,()=>firework(ox+600,oy-20,48)]],
      b:[[0,()=>burst(56)],[380,()=>firework(ox+180,oy-90,40)],[520,()=>pops(18)]],
      c:[[0,()=>burst(42)],[420,()=>firework(ox-150,oy-80,30)]]
    })[tier]||[[0,()=>burst(50)]];
    const begin=performance.now();let last=begin;
    const frame=now=>{
      if(!canvas.isConnected)return;
      const t=now-begin,dt=Math.min(2.5,(now-last)/16.7);last=now;
      while(plan.length&&plan[0][0]<=t)plan.shift()[1]();
      ctx.clearRect(0,0,W,H);
      for(let i=parts.length-1;i>=0;i--){
        const p=parts[i];p.life+=dt;
        const drag=Math.pow(p.drag||(p.kind==='spark'?.94:p.kind==='glitter'?.96:.985),dt);
        p.vx*=drag;p.vy=p.vy*drag+(p.gravity??(p.kind==='spark'?.05:p.kind==='glitter'?.03:.11))*dt;
        if(p.kind==='paper'){p.tilt+=p.vt*dt;p.rot+=p.vr*dt;p.vx+=Math.sin(p.tilt)*.04*dt;}
        p.x+=p.vx*dt;p.y+=p.vy*dt;
        const left=1-p.life/p.max;
        if(left<=0||p.y>H+30){parts.splice(i,1);continue;}
        ctx.globalAlpha=Math.min(1,left*1.8)*(p.kind==='glitter'?.35+Math.random()*.65:1);ctx.fillStyle=ctx.strokeStyle=p.color;
        if(p.kind==='spark'){ctx.globalCompositeOperation='lighter';ctx.lineWidth=p.size;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(p.x-p.vx*2.6,p.y-p.vy*2.6);ctx.lineTo(p.x,p.y);ctx.stroke();ctx.globalCompositeOperation='source-over';}
        else if(p.kind==='dot'||p.kind==='glitter'){ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,6.283);ctx.fill();}
        else{ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);ctx.scale(1,Math.cos(p.tilt));ctx.fillRect(-p.size/2,-p.size*.3,p.size,p.size*.6);ctx.restore();}
      }
      ctx.globalAlpha=1;
      if(parts.length||plan.length)requestAnimationFrame(frame);else ctx.clearRect(0,0,W,H);
    };
    requestAnimationFrame(frame);
  }
  // The song dialog: the first place of the board the song is about to be played on (总榜, the chosen difficulty,
  // 原速), in a small card beside the cover, with my own place under it when I am further down; a board read in the
  // last minute is drawn straight away instead of being asked for again. The key is part of the cache, so the
  // dialog and the result page never read each other's numbers. The full board is on the leaderboard page.
  const avatarInitial=name=>Array.from(String(name||'').trim())[0]||'?';
  const avatarHue=id=>(Math.abs(Number(id)||0)*137)%360;
  function itemBoardBody(board,best){
    if(!board)return '<p class="album-board-note">暂时没有加载出来</p>';
    const user=window.BeatAccount?.user,me=user?.id,top=board.entries[0],mine=!!top&&top.userId===me,rank=best?.rank||0;
    const champ=top?`<div class="album-board-champ${mine?' me':''}"><span class="dialog-avatar" style="--hue:${avatarHue(top.userId)}">${esc(avatarInitial(top.nickname))}</span><span class="album-board-name">${esc(top.nickname)}${mine?'<em>我</em>':''}</span><span class="album-board-score">${top.score}</span></div>`
      :'<div class="album-board-champ vacant"><span class="dialog-avatar" aria-hidden="true">?</span><span class="album-board-name">虚位以待</span><span class="album-board-score" aria-hidden="true">—</span></div>';
    return champ+(!mine&&rank>0&&user?`<p class="album-board-note">我：第 ${rank} 名 · ${best.score}</p>`:'');
  }
  // failed: the read just made did not come back (not kept, so the next opening asks again).
  function itemBoardInner(key,difficulty,failed=false){
    const hit=boardCache.get(key),fresh=hit&&Date.now()-hit.at<BOARD_TTL;
    return `<div class="album-board-head"><span>${icon('crown')}排行榜第一</span><small>${difficulty==='normal'?'进阶':'基础'}</small></div>${fresh?itemBoardBody(hit.board,hit.best):failed?itemBoardBody(null):'<p class="album-board-note">加载中…</p>'}`;
  }
  function itemBoardHTML(item){
    const id=boardId(item);if(!id||!window.BeatAccount?.user)return'';
    const difficulty=modalOptions.difficulty,key=boardKey(id,difficulty,modalOptions.speed,'all');
    return `<div class="album-board" id="item-leaderboard-${esc(id)}" data-board-key="${esc(key)}" role="group" aria-label="排行榜第一名" title="总榜 · ${difficulty==='normal'?'进阶':'基础'} · 原速，每人只算最好的一次">${itemBoardInner(key,difficulty)}</div>`;
  }
  async function loadItemLeaderboard(item){
    const account=window.BeatAccount,id=boardId(item);if(!id||!account?.user)return;
    const difficulty=modalOptions.difficulty,speed=modalOptions.speed,period='all',key=boardKey(id,difficulty,speed,period);
    const hit=boardCache.get(key);if(hit&&Date.now()-hit.at<BOARD_TTL||boardLoading.has(key))return;
    boardLoading.add(key);
    const [board,best]=await Promise.all([account.getLeaderboard(id,period,difficulty,speed).catch(()=>null),account.getMyBest(id,period,difficulty,speed).catch(()=>null)]);
    boardLoading.delete(key);
    if(board&&account.user)boardCache.set(key,{at:Date.now(),board,best:best?.best||null});
    const el=document.getElementById(`item-leaderboard-${id}`);
    if(el&&el.dataset.boardKey===key)el.innerHTML=itemBoardInner(key,difficulty,!board);   // another key on show by now: leave it alone
  }

  // ---- the circle invitation under the board ----------------------------------------------------------------
  // A signed-in player with no circle sees one suggestion: 矩侨工业 when the service offers it (it is featured),
  // otherwise the first public circle. Nobody is joined without a press; with any circle, there is no card.
  const DEFAULT_CIRCLE='矩侨工业';
  function resetDialogCircle(){dialogCircleLoading=false;dialogCircleCache=null;dialogCircleWanted=true;dialogCircleTicket+=1;}
  // Anyone without a circle is offered one, 矩侨工业 first: a signed-in player joins it here, a guest signs in first
  // (登录加入, then the panel comes back with 加入圈子).
  function dialogCircleHTML(){
    const account=window.BeatAccount,user=account?.user,empty='<div id="dialog-circle-slot"></div>';
    const card=(name,button)=>`<div id="dialog-circle-slot"><section class="dialog-circle-card" aria-label="推荐圈子"><span class="dialog-circle-icon" aria-hidden="true">${icon('users')}</span><div class="dialog-circle-copy"><strong>还没有圈子？加入「${esc(name)}」</strong><p>${dialogItem?.piano?'和朋友一起练，架子鼓成绩在圈子里有自己的排行榜。':'和鼓友一起冲榜，圈子里有自己的排行榜。'}</p></div>${button}</section></div>`;
    if(typeof account?.getRecommendedCircles!=='function')return empty;
    if(!user)return account.configured?card(DEFAULT_CIRCLE,`<button class="btn dialog-circle-join" type="button" data-action="circle-login">${icon('person')}登录加入</button>`):empty;
    if(!dialogCircleCache)return empty;   // not known yet: nothing, rather than a card that may vanish
    if(dialogCircleCache?.count)return empty;
    const rec=dialogCircleCache?.recommend?.[0];
    if(!rec)return empty;
    return card(rec.name,`<button class="btn dialog-circle-join" type="button" data-dialog-circle-join="${rec.id}">${icon('plus')}加入圈子</button>`);
  }
  function paintDialogCircle(){const slot=document.getElementById('dialog-circle-slot');if(slot)slot.outerHTML=dialogCircleHTML();if(panelTourPending)maybePanelTour(true);}
  // The first song panel ever opened has a short tour over it (panel-tour.js): the circle card when there is one,
  // then 跟手 and 跟拍, each with a small moving picture, one 下一步 at a time. A signed-in player's circle card is
  // looked up first (at most 1.5 s), so that the tour can start with it.
  const panelTourKey='beatlab-panel-tour-seen-1';
  let panelTourSeen=(()=>{try{return localStorage.getItem(panelTourKey)==='1';}catch{return false;}})(),panelTourPending=false,panelTourTimer=0;
  function maybePanelTour(waited=false){
    clearTimeout(panelTourTimer);panelTourPending=false;
    const tour=window.BeatPanelTour,d=$('#dialog'),item=dialogItem;
    if(panelTourSeen||!tour||tour.isOpen||!d?.open||!item||!d.querySelector('[data-action="start-play"]')||!d.querySelector('[data-follow="tap"]'))return;
    if(!waited&&window.BeatAccount?.user&&!dialogCircleCache&&dialogCircleLoading){panelTourPending=true;panelTourTimer=setTimeout(()=>maybePanelTour(true),1500);return;}
    const steps=[],signedIn=!!window.BeatAccount?.user,circle=dialogCircleCache?.recommend?.[0]?.name||DEFAULT_CIRCLE;
    if(d.querySelector('.dialog-circle-card'))steps.push({target:'.dialog-circle-card',title:'推荐加入圈子',text:`还没有圈子？加入「${circle}」，和大家一起冲榜，圈子里有自己的排行榜。`,sub:signedIn?'点「加入圈子」就加入了。':'点「登录加入」，登录后就能加入。'});
    for(const [v,name,tag,how,after] of followModes(item))steps.push({target:`[data-follow="${v}"]`,title:`${name} · ${tag}`,text:how,demo:v,
      sub:item.fullTrack&&v==='hand'?'整首歌的录音没法停下来等你，这一首只能跟拍。':after});
    tour.start({root:d,steps,piano:!!item.piano,onEnd:()=>{panelTourSeen=true;try{localStorage.setItem(panelTourKey,'1');}catch{/* private browsing: this visit only */}}});
  }
  async function loadDialogCircle(){
    const account=window.BeatAccount,user=account?.user;
    if(!user||!dialogCircleWanted||dialogCircleLoading||typeof account?.getRecommendedCircles!=='function')return;
    const ticket=++dialogCircleTicket;dialogCircleLoading=true;dialogCircleWanted=false;
    let circles=null,recs=null;
    try{circles=await account.listCircles();}catch(_){}
    if(ticket===dialogCircleTicket&&circles&&!circles.length){try{recs=await account.getRecommendedCircles();}catch(_){}}
    if(ticket!==dialogCircleTicket)return;
    dialogCircleLoading=false;
    if(!circles){dialogCircleWanted=true;return;}   // not read: the card stays as it was, the next opening asks again
    const list=(recs?.circles||[]).slice(0,3),preferred=list.find(c=>c.name===DEFAULT_CIRCLE&&c.visibility==='featured')||list[0];
    dialogCircleCache={count:circles.length,recommend:preferred?[preferred]:[]};
    paintDialogCircle();
  }
  // The run ends here; nothing is saved or sent until the player settles it on the result page. A demonstration is
  // never saved.
  function finishGame(){
    const s=state.session;if(!s||s.ended)return;
    const played=Math.min(s.chart.duration,gameTime());s.ended=true;
    if(!s.demo)s.judge.update(s.chart.duration+.4);
    audio.stop();s.music?.dispose();cancelAnimationFrame(raf);
    lastResult={item:s.item,bpm:s.bpm,speed:s.speed,difficulty:s.difficulty,stats:s.judge.stats(),demo:s.demo,follow:s.hand?'hand':'tap',mode:s.mode||'tap'};
    lastResult.stats._chart=s.chart;lastResult.stats._events=s.judge._events||[];lastResult.stats._duration=played;
    lastResult.forces=(s.forces||[]).slice();   // the judge keeps no strengths; a work does
    lastSubmit=Promise.resolve(null);resultChoice=null;resultSubmitState=null;
    state.page='result';render();window.scrollTo(0,0);
  }
  function syncFree(){if($('#metro-button')){$('#metro-button').innerHTML=icon(state.metro?'pause':'play');$('#metro-button').setAttribute('aria-pressed',state.metro);$('#metro-button').setAttribute('aria-label',state.metro?'关闭节拍器':'开启节拍器');}if($('#record-button')){$('#record-button').innerHTML=`<i class="record-dot"></i>${state.recording?'结束录制':'开始录制'}`;$('#record-button').classList.toggle('recording',state.recording);}if($('#replay-button')){$('#replay-button').disabled=!state.lastRecording||state.recording;$('#replay-button').innerHTML=icon(state.replaying?'pause':'play');}}
  async function toggleMetro(){if(!await enableAudio()||state.page!=='free'||window.BeatGuide?.isOpen)return;state.metro=!state.metro;clearInterval(tickTimer);if(state.metro){let count=0;nextMetro=audio.now+.03;tickTimer=setInterval(()=>{while(nextMetro<audio.now+.1){audio.tick(Math.max(audio.now,nextMetro),count++%4===0);nextMetro+=60/state.bpm;}},25);}syncFree();}
  async function toggleRecording(){if(state.recording){stopRecording();return;}if(!state.input){toast('请先恢复输入');return;}if(!await enableAudio()||state.page!=='free'||window.BeatGuide?.isOpen)return;stopReplay();state.record=[];state.recordStart=audio.now;state.recording=true;syncFree();recordingTimer=setInterval(()=>{if(!state.recording)return;const t=audio.now-state.recordStart;if($('#record-time'))$('#record-time').textContent=`正在录制 ${formatTime(t)} / 1:00 · ${state.record.length} 次击打`;if(t>=60)stopRecording();},100);}
  function stopRecording(){if(!state.recording)return;clearInterval(recordingTimer);state.recording=false;const duration=Math.min(60,Math.max(.1,audio.now-state.recordStart));if(state.record.length){state.lastRecording={notes:state.record.filter(n=>n.time<=60),duration};saveStore('beatlab-recording',state.lastRecording);toast('这一段节奏，已经保存');}else toast('这次还没有击打，再试一下吧');syncFree();if($('#record-time'))$('#record-time').textContent=state.lastRecording?`上次录音 ${formatTime(state.lastRecording.duration)} · ${state.lastRecording.notes.length} 次击打`:'最长 60 秒 · 自动保存在本机';}
  function stopReplay(){clearTimeout(replayTimer);cancelAnimationFrame(replayFrame);if(state.replaying){audio.stop();state.replaying=false;}syncFree();}
  async function replay(){
    if(state.replaying){stopReplay();return;}
    if(!state.lastRecording||!await enableAudio()||state.page!=='free'||window.BeatGuide?.isOpen)return;
    if(state.metro){clearInterval(tickTimer);state.metro=false;audio.stop();}
    state.replaying=true;
    // A recording may hold both sides (the mode was switched while recording): each note plays its own sound.
    const {notes,duration}=state.lastRecording;
    const start=audio.now+.1;
    for(const note of notes)playSound(note.pad,note.velocity,start+note.time);
    let next=0;
    function drawHits(){
      if(!state.replaying)return;
      const elapsed=audio.now-start;
      while(next<notes.length && notes[next].time<=elapsed){
        const note=notes[next++];
        flashPad(note.pad,note.velocity);
      }
      if(next<notes.length)replayFrame=requestAnimationFrame(drawHits);
    }
    drawHits();syncFree();
    replayTimer=setTimeout(()=>{state.replaying=false;syncFree();},(duration+.3)*1000);
  }
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button'),point={x:e.clientX,y:e.clientY};
    // The second click of a double click lands on the dialog that the first one opened: ignore it there.
    const repeat=b&&b.closest('#dialog')&&dialogOpener&&performance.now()-dialogOpenedAt<400&&Math.hypot(point.x-dialogOpener.x,point.y-dialogOpener.y)<24;
    lastClick=point;
    if(!b||repeat)return;
    if(b.dataset.catalogSort!==undefined){toggleCatalogSort();return;}
    if(b.dataset.catalogSortPick){pickCatalogSort(b.dataset.catalogSortPick);return;}
    if(b.dataset.fullGuided){openGuidedTrack(b.dataset.fullGuided);return;}
    if(b.dataset.fullTrack){await openFullTrack(b.dataset.fullTrack);return;}
    if(b.dataset.librarySource){selectLibrarySource(b.dataset.librarySource);return;}
    // the instrument: chosen when free play opens, switched inside it, or the piano's own pages
    if(b.dataset.freeMode){enterFreeMode(b.dataset.freeMode);return;}
    if(b.dataset.mode&&b.closest('.mode-switch')){await enableAudio();switchFreeMode(b.dataset.mode,b);return;}
    if(b.dataset.instrument){selectInstrument(b.dataset.instrument,b.dataset.level);return;}
    if(b.dataset.pianoSong){openPianoItem(b.dataset.pianoSong);return;}
    if(b.dataset.pianoLesson){openPianoItem(b.dataset.pianoLesson);return;}
    if(b.dataset.nav==='free'&&Piano&&!(state.session&&state.page==='game'&&!state.session.ended)){freeModeDialog();return;}
    if(b.dataset.nav){navTo(b.dataset.nav);return;}
    if(b.dataset.leave){closeDialog();leaderboardFocus=b.dataset.focus||null;go(b.dataset.leave);return;}
    if(b.dataset.song){openItem(songs.find(s=>s.id===b.dataset.song));return;}
    if(b.dataset.lesson||b.dataset.lessonNext){const id=b.dataset.lesson||b.dataset.lessonNext,l=courseFor(id),c=courseOf(id);if(l&&c&&c.isUnlocked(l.id,lessonsDone()))openItem(lessonItem(l));return;}
    if(b.dataset.lessonLocked){const id=b.dataset.lessonLocked,l=courseFor(id),c=courseOf(id);if(l)toast(l.indexInChapter?`先完成「${c.lessons[l.index-1].title}」，这一关就会解锁`:`先完成第 ${l.chapterIndex} 章的全部关卡，这一章就会解锁`);return;}
    if(b.dataset.filter){state.filter=b.dataset.filter;if(state.instrument==='piano'&&state.page==='library')refreshPianoCatalog();else refreshCatalog();return;}
    if(b.dataset.favorite){
      const id=b.dataset.favorite;
      state.favorites=state.favorites.includes(id)?state.favorites.filter(x=>x!==id):[...state.favorites,id];
      saveStore('beatlab-favs',state.favorites);refreshCatalog();
      const focusTarget=$(`[data-favorite="${id}"]`)||$('.chip.active');
      focusTarget?.focus({preventScroll:true});
      return;
    }
    if(b.dataset.difficulty){modalOptions.difficulty=b.dataset.difficulty;if(phoneOn())Phone.setDifficulty(modalOptions.difficulty);itemDialog();$(`#dialog [data-difficulty="${modalOptions.difficulty}"]`)?.focus();return;}
    if(b.dataset.follow){modalOptions.follow=b.dataset.follow==='hand'?'hand':'tap';setFollowMode(modalOptions.follow);itemDialog();$(`#dialog [data-follow="${modalOptions.follow}"]`)?.focus({preventScroll:true});return;}
    if(b.dataset.dialogCircleJoin){
      const id=Number(b.dataset.dialogCircleJoin);
      if(!id||b.disabled)return;
      b.disabled=true;b.innerHTML=`${icon('users')}正在加入…`;
      try{
        const circle=await window.BeatAccount.joinPublicCircle(id);
        dialogCircleCache={count:(dialogCircleCache?.count||0)+1,recommend:[]};
        paintDialogCircle();toast(`已加入「${circle?.name||'圈子'}」`);
      }catch(error){b.disabled=false;b.innerHTML=`${icon('plus')}加入圈子`;toast(error?.message||'没有加入成功，请稍后再试');}
      return;
    }
    if(b.dataset.resultChoice){settleResult(b.dataset.resultChoice);return;}
    if(b.dataset.strength){state.strength=Number(b.dataset.strength);$$('[data-strength]').forEach(el=>{el.classList.toggle('active',Number(el.dataset.strength)===state.strength);el.setAttribute('aria-pressed',Number(el.dataset.strength)===state.strength);});return;}
    if(b.dataset.historyRetry){const r=state.history.find(r=>r.id===b.dataset.historyRetry);if(r&&isPianoItemId(r.itemId)){openPianoItem(r.itemId);return;}openItem(r.lesson?{...lessons.find(l=>l.id===r.itemId),lesson:r.lesson,bars:4}:String(r.itemId).startsWith('full-')?fullItem(String(r.itemId).slice(5)):songs.find(s=>s.id===r.itemId));return;}
    if(b.dataset.myTab){state.myTab=['works','runs','downloads'].includes(b.dataset.myTab)?b.dataset.myTab:'runs';render();$(`[data-my-tab="${state.myTab}"]`)?.focus({preventScroll:true});return;}
    if(b.dataset.work){openWork(b.dataset.work);return;}
    if(b.dataset.historyTake){openWork(b.dataset.historyTake);return;}
    if(b.dataset.takeBar){const w=currentWork(),bar=w?works.bars(w)[Number(b.dataset.takeBar)]:null;if(bar)startTake(bar.start);return;}
    switch(b.dataset.action){
      case'close-dialog':closeDialog();break;
      case'device':deviceDialog();break;
      case'sound':if(await enableAudio()){audio.hit('snare',.5);toast('声音已启用，试着敲敲鼓面');}break;
      // 鼓位引导 (guide.js): the music, the metronome and a recording stop first, so that only the guide is heard.
      case'guide':{if(state.freeMode==='piano'){enableAudio();openFreePianoGuide();}else openFreeGuide();break;}
      // 使用指导 from a page (曲库, 闯关练习, 钢琴): the same guide, no song.
      case'page-guide':{const piano=b.dataset.guide==='piano';enableAudio();openPlayGuide('learn',piano?{title:'钢琴',piano:true}:{title:'架子鼓'});break;}
      case'piano-free':enterFreeMode('piano');break;
      case'free-controls':setFreeControls($('#free-stage-panel').hidden);break;
      case'close-free-controls':setFreeControls(false);break;
      case'test-sound':if(await enableAudio()){const start=audio.now+.05;padInfo.forEach((p,i)=>audio.hit(p.id,.6,start+i*.22));$('#audio-status').textContent='已启用';}break;
      case'toggle-input':state.input=!state.input;if(!state.input){if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();if(state.recording)stopRecording();clearInterval(tickTimer);state.metro=false;stopReplay();audio.stop();}deviceDialog();$$('.connection-pill').filter(el=>el.dataset.action==='device').forEach(el=>{el.classList.toggle('off',!state.input);el.innerHTML=`<i class="dot"></i>${state.input?'键盘 / 触控体验':'输入已暂停'}`;});break;
      // The reminders before a playable item (see playPrompt). Going to sign in or to connect comes back to the
      // same item when that dialog is closed: signed in or connected it moves on, otherwise the reminder is there again.
      case'prompt-guest':closeDialog();openItem(dialogItem,true);break;
      case'prompt-keys':{const go=startAsk;startAsk=null;closeDialog();if(go){touchChosen=true;await startGame(go.item,go.options,false);}else itemDialog();break;}
      case'prompt-login':{const item=dialogItem;window.BeatAccount.open();afterClosing('account-dialog',()=>openItem(item));break;}
      // 登录 in the phone's guest bar: the same, from over the song's panel.
      case'circle-login':{const item=dialogItem,asGuest=dialogGuest;window.BeatAccount?.open();if(item)afterClosing('account-dialog',()=>openItem(item,asGuest));break;}
      case'phone-login':{const item=$('#dialog').open?dialogItem:null;window.BeatAccount?.open();if(item)afterClosing('account-dialog',()=>openItem(item));break;}
      case'prompt-device':{const item=dialogItem,asGuest=dialogGuest,go=startAsk,drum=sensor();if(!drum)break;closeDialog();drum.open();afterClosing(drum.panel,()=>go?startOrAsk(go.item,go.options):openItem(item,asGuest));break;}
      case'start-play':b.disabled=true;await startOrAsk(dialogItem,modalOptions);b.disabled=false;break;
      case'start-demo':b.disabled=true;await startGame(dialogItem,modalOptions,true);b.disabled=false;break;
      // 使用指导 from the song's dialog: the same guide the first play-along shows, any time. Its last step
      // starts the game with the settings already chosen; ✕ comes back to this dialog.
      case'item-guide':{const item=dialogItem;if(!item||!(window.BeatPlayGuide||window.BeatGuide?.openPlay||window.BeatPianoGuide?.openPlay))break;closeDialog();enableAudio();openPlayGuide('start',item,{...modalOptions});break;}
      case'pause-game':pauseGame();break;
      case'play-focus':setPlayFocus(!playFocus);break;
      case'toggle-music':setMusic(!musicOn);break;
      case'play-guide':{const s=state.session;if(!s||s.ended||s.resuming)break;if(!s.paused)pauseGame();openPlayGuide('review',s.item,{speed:s.speed,difficulty:s.difficulty});break;}
      case'restart-game':{const s=state.session;await startGame(s.item,{speed:s.speed,difficulty:s.difficulty,follow:s.mode},s.demo);break;}
      case'exit-game':if(state.session&&!state.session.paused)pauseGame();showDialog(`<div class="dialog-top"><h2 id="dialog-title">先离开这段节奏？</h2></div><p class="device-copy">未完成的演奏不保存成绩。你可以稍后再来。</p><div class="dialog-footer"><button class="btn secondary" data-action="keep-playing">继续演奏</button><button class="btn" data-leave="${homeOf(state.session.item)}">返回${homeName(state.session.item)}</button></div>`);break;
      case'keep-playing':closeDialog();if(state.session?.paused)pauseGame();break;
      // after 听示范 the button is 开始演奏: the first play of the song, so the drum is asked for as at the panel's
      case'result-retry':{const options={speed:lastResult.speed,difficulty:lastResult.difficulty,follow:lastResult.follow};if(lastResult.demo)await startOrAsk(lastResult.item,options);else await startGame(lastResult.item,options,false);break;}
      case'result-hand-tap':await startGame(lastResult.item,{speed:lastResult.speed,difficulty:lastResult.difficulty,follow:'tap'},false);break;
      // Going on to the next lesson leaves this result as leaving the page would: saved, so the pass counts.
      case'result-next-lesson':{const next=passedNext(lastResult);if(!next)break;settleResult('local');const c=courseOf(next.id);if(c&&c.isUnlocked(next.id,lessonsDone()))openItem(lessonItem(next));else toast('这次成绩没有保存，下一关还没有解锁');break;}
      case'result-slow':await startGame(lastResult.item,{speed:1,difficulty:lastResult.difficulty,follow:lastResult.follow},false);break;
      case'result-board-retry':loadResultLeaderboard();break;
      case'result-demo':await startGame(lastResult.item,{speed:lastResult.speed,difficulty:lastResult.difficulty,follow:lastResult.follow},true);break;
      case'account':window.BeatAccount?.open();break;
      // ---- one work's replay --------------------------------------------------------------------------------
      case'take-play':await toggleTake();break;
      case'take-restart':await startTake(0);break;
      case'take-again':{
        const w=currentWork();if(!w)break;
        const item=w.lesson?{...lessons.find(l=>l.id===w.lesson),lesson:w.lesson,bars:4}:w.kind==='full'?fullItem(String(w.itemId).slice(5)):songs.find(s=>s.id===w.itemId);
        stopTake();await startGame(item,{speed:w.speed,difficulty:w.difficulty},false);
        break;
      }
      case'take-delete':{
        const w=currentWork();if(!w)break;
        showDialog(`<div class="dialog-top"><h2 id="dialog-title">删除这个作品？</h2></div><p class="device-copy">「${esc(w.title)}」这一遍的每一击会从这台设备删除，练习记录里的分数保留。删除后无法恢复。</p><div class="dialog-footer"><button class="btn secondary" data-action="close-dialog">保留</button><button class="btn" data-action="take-confirm-delete">删除</button></div>`);
        break;
      }
      case'take-confirm-delete':{
        const w=currentWork();
        if(w){state.works=state.works.filter(item=>item.id!==w.id);saveStore('beatlab-works',state.works);}
        stopTake();closeDialog();toast('作品已删除');
        state.workId=null;state.page='history';state.myTab='works';render();
        break;
      }
      case'metronome':await toggleMetro();break;
      case'record':await toggleRecording();break;
      case'replay':await replay();break;
      case'reset-search':state.query='';state.filter='全部';render();break;
      case'clear-history':showDialog(`<div class="dialog-top"><h2 id="dialog-title">${window.BeatAccount?.user?'清空这个账号的演奏记录？':'清空本机演奏记录？'}</h2></div><p class="device-copy">${window.BeatAccount?.user?'云端保存的演奏记录也会清空。':''}收藏和自由演奏录音会保留。</p><div class="dialog-footer"><button class="btn secondary" data-action="close-dialog">保留记录</button><button class="btn" data-action="confirm-clear">清空记录</button></div>`);break;
      case'confirm-clear':state.history=[];window.BeatAccount?.dataCleared?.('beatlab-history');saveStore('beatlab-history',[]);closeDialog();render();break;
    }
  });
  function strikeFromPointer(pad,event){
    if($('#dialog').open||window.BeatGuide?.isOpen||window.BeatPianoGuide?.isOpen||playGuideOpen())return;
    event.preventDefault();
    const velocity=event.pointerType==='pen'&&event.pressure>0?event.pressure:(event.shiftKey?1:state.strength);
    hitPad(pad,velocity,event.timeStamp);
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]') && !window.BeatGuide?.isOpen && !window.BeatPianoGuide?.isOpen && $('#free-stage-panel:not([hidden])')){
      e.preventDefault();setFreeControls(false);
    }
  });
  document.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-pad]');if(b)strikeFromPointer(b.dataset.pad,e);});
  document.addEventListener('click',e=>{const b=e.target.closest('[data-pad]');if(b&&e.detail===0&&!$('#dialog').open)hitPad(b.dataset.pad,state.strength);});
  // Sliders and dropdowns have no use for the drum keys, so they still play after one was used
  // (in a dropdown the key would otherwise jump to another song by type-ahead). Text fields are left alone.
  // The physical key is what counts (e.code), so an input method or another layout does not get in the way.
  const typingTarget=el=>el.tagName==='TEXTAREA'||(el.tagName==='INPUT'&&el.type!=='range');
  document.addEventListener('keydown',e=>{if(e.ctrlKey||e.metaKey||e.altKey||$('#dialog').open||typingTarget(e.target))return;const set=currentInstrument()==='piano'?pianoKeys:padInfo;const p=set.find(p=>e.code===`Key${p.key}`)||set.find(p=>p.key.toLowerCase()===String(e.key).toLowerCase())||(set===pianoKeys?pianoKeys.find(k=>e.code===`Digit${k.digit}`||e.code===`Numpad${k.digit}`):null);if(p&&['game','free'].includes(state.page)){e.preventDefault();if(!e.repeat)hitPad(p.id,e.shiftKey?1:state.strength,e.timeStamp);}if(!e.repeat&&e.code==='Space'&&state.page==='game'&&e.target.tagName!=='SELECT'){e.preventDefault();pauseGame();}});
  document.addEventListener('input',e=>{if(e.target.id==='song-search'){state.query=e.target.value;if(state.instrument==='piano'&&state.page==='library')refreshPianoCatalog();else refreshCatalog();}if(['volume','modal-volume','game-volume'].includes(e.target.id)){state.volume=Number(e.target.value)/100;audio.setVolume(state.volume);const out=$(`#${e.target.id}-label`);if(out)out.textContent=`${Math.round(state.volume*100)}%`;}if(e.target.id==='bpm'){state.bpm=Number(e.target.value);$('#bpm-label').textContent=`${state.bpm} BPM`;}if(e.target.id==='game-music-volume'){state.musicVolume=Number(e.target.value)/100;if(!musicOn)setMusic(true);state.session?.music?.setVolume(state.musicVolume);$('#game-music-volume-label').textContent=`${Math.round(state.musicVolume*100)}%`;}});
  // The sort menu folds on a press outside it, on Escape (back to its button) and when Tab leaves it; the arrows move in it.
  document.addEventListener('click',e=>{if(!e.target.closest('.catalog-sort'))closeCatalogSort(false);});
  document.addEventListener('keydown',e=>{
    const menu=$('#catalog-sort-menu');
    if(!menu||menu.hidden||!(e.target instanceof Element)||!e.target.closest('.catalog-sort'))return;
    if(e.key==='Escape'){e.preventDefault();closeCatalogSort(true);return;}
    if(e.key==='Tab'){closeCatalogSort(false);return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const items=[...menu.querySelectorAll('[data-catalog-sort-pick]')],at=items.indexOf(document.activeElement);
    const next=e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;
    items[next].focus();
  });
  document.addEventListener('change',e=>{if(e.target.id==='kit-select'){state.kit=e.target.value;audio.setKit(state.kit);toast(state.kit==='studio'?'已切换原声鼓组':'已切换电子鼓组');}if(e.target.id==='piano-tone'){state.pianoTone=['grand','electric','musicbox'].includes(e.target.value)?e.target.value:'grand';audio.setPianoTone?.(state.pianoTone);if(audio.ready)audio.piano(Piano.keyOf('do').midi,.7);toast(state.pianoTone==='grand'?'已切换三角钢琴':state.pianoTone==='electric'?'已切换电钢琴':'已切换八音盒');}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){window.BeatFullTracks?.pause();if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();if(state.recording)stopRecording();stopReplay();clearInterval(tickTimer);state.metro=false;audio.stop();syncFree();}});
  $('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog')&&performance.now()-dialogOpenedAt>400)closeDialog();});
  // A song's dialog closed without starting it: the sensor goes back to what the page plays. Not while the sensor
  // panel opened from its reminder is up (it closed the dialog to open), nor while the dialog was only redrawn,
  // nor while a 演奏指导 opened from it is up.
  $('#dialog').addEventListener('close',()=>{if($('#dialog').open||document.getElementById('sensor-panel')?.open||document.getElementById('drum-host')?.open||playGuideOpen())return;pendingItem=null;announceInstrument();});
  window.addEventListener('resize',()=>{resizeCanvas();if(state.page==='work')drawTake(take.playing?takePosition():take.paused?take.pausedAt:0);});
  // Closing or reloading the page on an undecided result keeps the run in my records, as leaving it for another page
  // does; a page brought back from the browser's cache then shows the settled line instead of the choices.
  window.addEventListener('pagehide',()=>leaveResult());
  window.addEventListener('pageshow',e=>{if(e.persisted&&state.page==='result')render();});
  // Integration seam only. Production input requires protocol/time calibration.
  // pads / mat: the eight pads in lane order and where each is printed on the mat (MAT_ZONES: left, top, width, height).
  // receiveHit: `pad` is one of the eight ids ('tom' is still taken as the mid tom); `at` is the time
  // of the hit on the performance.now() clock (default: now); `silent` skips the page's own drum sound.
  // pause() stops a running play-along, e.g. when the drum disconnects.
  // boardItems: the songs that have a leaderboard, [{id, title}], for the circle boards in account.js.
  window.BeatLab={openLeaderboard,pads:padInfo.map(p=>({id:p.id,name:p.name,short:p.short,key:p.key,color:p.color})),mat:Object.fromEntries(Object.entries(MAT_ZONES).map(([id,zone])=>[id,[...zone]])),boardItems:boardItems.map(item=>({...item})),instrument:currentInstrument,receiveHit:({pad,velocity=.7,at,silent=false})=>{const id=padId(pad);if(padInfo.some(p=>p.id===id)||isPianoPad(id))return hitPad(id,Math.max(.05,Math.min(1,velocity)),Number.isFinite(at)?at:undefined,silent===true);},pause:()=>{if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();},getState:()=>({page:state.page,input:state.input,audioReady:audio.ready,drumSamples:audio.sampleState.loaded.length,recording:state.recording,replaying:state.replaying,historyCount:state.history.length,worksCount:state.works.length,myTab:state.myTab,work:state.page==='work'?(work=>work?{id:work.id,title:work.title,score:work.score,events:work.events.length,strikes:work.events.filter(e=>e[3]!=='m').length,playing:take.playing,paused:take.paused,time:take.playing?takePosition():take.pausedAt}:null)(currentWork()):null,librarySource:state.librarySource,freeMode:state.freeMode,pianoSongCount:pianoSongs.length,fullTrackCount:(window.BeatFullTrackCatalog||[]).length,fullTrack:window.BeatFullTracks?.getState(),catalogCount:songs.length,readyCount:songs.length,previewCount:0,guidedTrackCount:(window.BeatFullTrackCatalog||[]).filter(t=>fullItem(t.id)).length,session:state.session?{demo:state.session.demo,follow:state.session.hand?'hand':'tap',ready:audio.now>=state.session.readyAt,...(state.session.hand?(h=>({stepIndex:h.index,steps:h.count,step:h.done()?null:h.pending(),waiting:h.waiting(),hits:h.stats().hits,wrong:h.stats().wrong}))(state.session.hand):{}),paused:state.session.paused,time:gameTime(),stats:state.session.judge.stats(),duration:state.session.chart.duration,targets:state.session.chart.notes.length,item:state.session.item.id,speed:state.session.speed,music:state.session.music?{graph:state.session.music.graph,position:state.session.music.element.currentTime,rate:state.session.music.rate,waiting:state.session.music.waiting}:null}:null})};
  // Sign-in, sign-out, or records arriving from the account: the three records now come from other keys.
  // A running play-along is left alone (its result is saved under the keys in force when it is settled), and on the
  // free-play page only the recording controls are refreshed, so the music keeps playing.
  // The boards kept here carry my own best and rank, so another person (or my public-board choice) reads them again;
  // the cover champions are public and are read again only when my public-board choice changes.
  window.BeatAccount?.onChange(reason=>{
    if(['profile','session'].includes(reason)){
      boardCache.clear();if(reason==='session')resetDialogCircle();
      const user=window.BeatAccount.user;
      // An undecided result page says what 全网上榜 would do, so it is drawn again with the new choice.
      if(user&&user.id===seenUserId&&user.onBoard!==seenOnBoard){clearChampions();paintCoverChampions();if(state.page==='library')loadChampions();if(reason==='profile'&&state.page==='result')render();}
      if(!user&&championsMap.size){clearChampions();paintCoverChampions();}   // signed out: a guest reads nothing from the service
      seenUserId=user?.id??null;seenOnBoard=user?.onBoard??null;
    }
    if(!['session','data'].includes(reason))return;state.favorites=readStore('beatlab-favs',[]);state.history=readStore('beatlab-history',[]);state.lastRecording=readRecording();state.works=readWorks();if(state.page==='game')return;if(state.page==='work'){stopTake();if(reason==='session'){state.workId=null;state.page='history';render();}return;}if(state.page==='leaderboard'&&reason==='data')return;if(state.page==='free'){stopReplay();if(!state.recording&&$('#record-time'))$('#record-time').textContent=state.lastRecording?`上次录音 ${formatTime(state.lastRecording.duration)} · ${state.lastRecording.notes.length} 次击打`:'最长 60 秒 · 自动保存在本机';return;}render();});
  // What the phone layout draws with: the same data, words and handlers as the pages above.
  Phone?.attach({state,icon,esc,cover,formatTime,songDuration,songs,starterSong,pianoSongs,pianoKeyRange,filteredSongs,pianoFiltered,favoriteCount,championHTML,instrumentSwitch,course,pianoCourse,lessonsDone,lessonPlace,myFacts,worksListHTML,runsHTML,downloadsHTML,fullItem,topActionsHTML,followModes,followLockedText,difficultyChoices,itemBoardHTML,dialogCircleHTML,padKeys,pianoKeyHint,navTo,navNames,
    render:()=>{if(state.page!=='free')render();},
    redrawDialog:()=>{const d=$('#dialog');if(d?.open&&dialogItem&&d.querySelector('[data-action="start-demo"]'))itemDialog();}});
  render();
})();
