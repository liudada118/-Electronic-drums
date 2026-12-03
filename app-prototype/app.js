/* BEATLAB: curated catalog preview plus original playable rhythm exercises. */
(() => {
  'use strict';
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const paths = {
    library:'M4 4h6v16H4zM14 4h6v16h-6zM7 8v8M17 8v8',
    levels:'M4 18h4v-4h4v-4h4V6h4M4 6h4M6 4v4',
    drums:'M4 10c0-4 16-4 16 0v7c0 4-16 4-16 0zM4 10c0 4 16 4 16 0M8 2l9 5M16 2L7 7M8 13v5M16 13v5',
    history:'M4 10a8 8 0 1 1 1 8M4 4v6h6M12 7v5l3 2',
    trophy:'M8 21h8M12 17v4M7 4h10v4a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3',
    play:'m9 5 11 7-11 7z', pause:'M8 5v14M16 5v14',
    arrow:'M4 12h15M14 7l5 5-5 5', chevron:'m9 5 7 7-7 7',
    back:'M20 12H5M10 7l-5 5 5 5', close:'m6 6 12 12M18 6 6 18',
    search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',
    heart:'M12 20S2 14 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 6-10 12-10 12',
    headphones:'M4 14v-3a8 8 0 0 1 16 0v3M4 12H2v7h4v-7zM20 12h2v7h-4v-7z',
    keys:'M3 5h18v14H3zM6 9h1M10 9h1M14 9h1M18 9h1M6 13h1M10 13h7',
    speaker:'m4 9 5 0 5-4v14l-5-4H4zM17 8c3 2 3 6 0 8',
    wave:'M3 10v4M7 6v12M12 3v18M17 7v10M21 10v4',
    reset:'M4 9a8 8 0 1 1 0 7M4 3v6h6', check:'m5 12 4 4L20 5',
    star:'m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
    setting:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2',
    info:'M12 8v1M12 12v5M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    phone:'M7 2h10v20H7zM11 18h2', download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4'
  };
  const icon = (name, cls='') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.wave}"/></svg>`;
  // The eight zones of the drum mat, in the order they are read on the mat: three on top, two large
  // ones in the middle, three below. The lanes, the on-screen pads and the keys all follow this order.
  const padInfo = [
    {id:'ride',name:'叮叮镲',short:'叮镲',en:'RIDE',key:'A',color:'#86cdea',cymbal:true},
    {id:'tomHi',name:'高音通鼓',short:'高通',en:'TOM 1',key:'S',color:'#f0a8cf'},
    {id:'crash',name:'碎音镲',short:'碎镲',en:'CRASH',key:'D',color:'#e8ebf0',cymbal:true},
    {id:'tomMid',name:'中音通鼓',short:'中通',en:'TOM 2',key:'F',color:'#bdacf0',wide:true},
    {id:'snare',name:'军鼓',short:'军鼓',en:'SNARE',key:'H',color:'#a5dbca',wide:true},
    {id:'tomLo',name:'低音通鼓',short:'低通',en:'TOM 3',key:'J',color:'#8fa4ee'},
    {id:'kick',name:'底鼓',short:'底鼓',en:'KICK',key:'K',color:'#ff8968'},
    {id:'hat',name:'踩镲',short:'踩镲',en:'HI-HAT',key:'L',color:'#e7cf90',cymbal:true}
  ];
  const padKeys='A S D F · H J K L';
  // The mat has rows of three, two and three zones; MAT_ROWS[r] lists the lane numbers of row r.
  const MAT_ROWS=[[0,1,2],[3,4],[5,6,7]];
  // Before there were eight pads the single tom was called 'tom'; old recordings and callers still say so.
  const padId=id=>id==='tom'?'tomMid':id;
  const songs = [
    {id:'sunset',title:'日落慢拍',en:'SUNSET GROOVE',genre:'流行',bpm:90,bars:8,pattern:'pop',level:1,desc:'让第一拍，落在喜欢的节奏里。',color:'#ecc19e'},
    {id:'neon',title:'霓虹漫游',en:'NEON WALK',genre:'电子',bpm:110,bars:8,pattern:'electro',level:2,desc:'跟着合成器，走进夜色。'},
    {id:'city',title:'城市律动',en:'CITY IN MOTION',genre:'放克',bpm:100,bars:8,pattern:'funk',level:2,desc:'在轻与重之间，找到律动。'},
    {id:'moon',title:'月光电台',en:'MOONLIGHT RADIO',genre:'轻松',bpm:75,bars:8,pattern:'lofi',level:1,desc:'放慢一点，听见每一次敲击。'},
    {id:'pulse',title:'心跳引力',en:'PULSE THEORY',genre:'摇滚',bpm:120,bars:8,pattern:'rock',level:3,desc:'让坚定的鼓点，带你向前。'},
    {id:'blue',title:'蓝调午后',en:'BLUE AFTERNOON',genre:'轻松',bpm:85,bars:8,pattern:'jazz',level:2,desc:'一次轻松的节奏小旅行。'}
  ];
  songs.forEach(s=>Object.assign(s,{artist:'BEATLAB',status:'ready',sourceLabel:'可跟练示范',cover:s.id,alias:s.en}));
  const allSongs=[...BeatCatalog.songs,...songs];
  const catalogCounts=()=>({preview:allSongs.filter(s=>s.status==='preview').length,pending:allSongs.filter(s=>s.status==='pending').length});
  // Complete recordings that come with a cue chart: playable, but outside the 24-song catalog.
  const fullItem=id=>{
    const track=(window.BeatFullTrackCatalog||[]).find(t=>t.id===id),chart=window.BeatFullTrackCharts?.[id];
    if(!track||!chart||!window.BeatSyncPlayer||typeof BeatEngine.createSongChart!=='function'||!/^assets\/music\/[a-z0-9-]+\.mp3$/.test(track.src))return null;
    return {id:`full-${track.id}`,fullTrack:track.id,title:track.title,artist:track.artist,en:`FULL SONG · ${track.artist}`.toUpperCase(),desc:track.description,bpm:Math.round(chart.bpm),cover:track.cover,status:'ready',src:track.src,mp3:track.mp3,duration:Number(track.duration)||0,chart,creditSite:track.creditSite||'',licenseName:track.licenseName||track.license||'',licenseUrl:/^https:\/\//.test(track.licenseUrl)?track.licenseUrl:'',notice:track.internal?String(track.notice||'内部演示 · 不得对外分发'):'',internal:track.internal===true};
  };
  const lessons = [
    {id:'pulse',title:'找到第一拍',desc:'只用底鼓，跟上均匀的四拍。',bpm:75,cover:'sunset',icon:'wave'},
    {id:'alternating',title:'左右有来有回',desc:'底鼓与军鼓交替，把节奏连起来。',bpm:80,cover:'city',icon:'levels'},
    {id:'twohands',title:'两下，一起到达',desc:'看清两个目标，体验同时击打。',bpm:75,cover:'blue',icon:'drums'},
    {id:'dynamics',title:'轻一点，重一点',desc:'按提示切换模拟强弱，听声音变化。',bpm:75,cover:'moon',icon:'speaker'},
    {id:'fill',title:'来一小段加花',desc:'从军鼓出发，依次敲过三个通鼓。',bpm:80,cover:'pulse',icon:'star'},
    {id:'groove',title:'我的第一段律动',desc:'把刚学会的敲击，放进一段音乐。',bpm:90,cover:'neon',icon:'play'}
  ];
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
    const notes=saved.notes.filter(n=>n&&Number.isFinite(n.time)).map(n=>({...n,pad:padId(n.pad)})).filter(n=>padInfo.some(p=>p.id===n.pad));
    return notes.length?{notes,duration:saved.duration}:null;
  }
  const state = {page:'library',filter:'全部',artist:'全部歌手',sort:'recommended',query:'',favorites:readStore('beatlab-favs',[]),history:readStore('beatlab-history',[]),volume:.65,kit:'studio',strength:.7,input:true,session:null,recording:false,record:[],lastRecording:readRecording(),replaying:false,metro:false,bpm:90,lastHit:0,musicVolume:.55};
  let toastTimer, replayTimer, recordingTimer, tickTimer, nextMetro=0, dialogItem=null, dialogGuest=false, lastResult=null, raf=0, canvasSize={w:0,h:0};
  let modalOptions = {difficulty:'easy',speed:1};
  state.librarySource = ['hifive','full'].includes(new URLSearchParams(location.search).get('source'))?new URLSearchParams(location.search).get('source'):'curated';
  state.fullTrackId = window.BeatFullTrackCatalog?.[0]?.id || '';
  let hifiveQuery = '';
  const esc = str => String(str).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const formatTime=t=>`${Math.floor(Math.max(0,t)/60)}:${String(Math.floor(Math.max(0,t)%60)).padStart(2,'0')}`;
  const cover=id=>`assets/cover-${id}.svg`;
  const songDuration=s=>s.status==='ready'?s.bars*4*60/s.bpm:null;
  function toast(message) {const el=$('#toast');el.textContent=message;el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),2700);}
  async function enableAudio(){try{await audio.unlock();audio.setVolume(state.volume);audio.setKit(state.kit);return true;}catch(e){toast('声音未能启动，请点击声音设置重试');return false;}}
  const navNames={library:'曲库',lessons:'闯关练习',free:'自由演奏',history:'我的记录',leaderboard:'排行榜',game:'正在演奏',result:'演奏结果'};
  function render(){
    window.BeatHifive?.unmount();
    window.BeatFullTracks?.unmount();
    window.BeatLeaderboard?.unmount();
    const active=['game','result'].includes(state.page)?(state.session?.item.lesson?'lessons':'library'):state.page;
    $('#app').innerHTML=`<div class="shell"><aside class="sidebar"><div class="logo"><span class="logo-mark">${icon('wave')}</span><span class="wordmark">BEATLAB</span></div><div class="brand-sub">节奏实验室</div><div class="nav-label">你的音乐空间</div><nav class="nav" aria-label="主要导航">${[['library','library','曲库'],['lessons','levels','闯关练习'],['free','drums','自由演奏'],['history','history','我的记录'],...(window.BeatAccount?.configured&&window.BeatLeaderboard?[['leaderboard','trophy','排行榜']]:[])].map(([id,ico,label],i)=>`${i===3?'<div class="nav-divider"></div>':''}<button data-nav="${id}" class="${active===id?'active':''}" ${active===id?'aria-current="page"':''} title="${label}">${icon(ico)}<span>${label}</span></button>`).join('')}</nav><div class="sidebar-bottom"><div class="sidebar-tip">${icon('headphones')}<br><strong>每一下，都有回应</strong><p>戴上有线耳机，<br>听见自己的第一段节奏。</p><button class="small-link" data-action="device">输入与声音 ${icon('arrow')}</button></div><div class="version">INTERACTIVE PROTOTYPE · 03</div></div></aside><div class="main-wrap"><header class="topbar"><div class="breadcrumb"><span>我的音乐空间</span>${icon('chevron')}<b>${navNames[state.page]}</b></div><div class="top-actions"><button class="connection-pill ${state.input?'':'off'}" data-action="device"><i class="dot"></i>${state.input?'键盘 / 触控体验':'输入已暂停'}</button>${window.BeatAccount?.avatarHTML()||'<button class="avatar" data-nav="history" aria-label="打开我的记录">ME</button>'}</div></header><main class="page ${state.page==='game'?'game-page':''}" id="main" tabindex="-1">${pageHTML()}</main></div></div>`;
    if(state.page==='game') resizeCanvas();
    if(state.page==='result') loadResultLeaderboard();
    if(state.page==='leaderboard'){window.BeatLeaderboard?.mount($('#leaderboard-page'),{account:window.BeatAccount,items:boardItems.map(item=>({id:item.id,title:item.title,cover:cover(item.cover)})),recent:state.history.filter(r=>!r.lesson).map(r=>r.itemId),lastRun:state.history.find(r=>!r.lesson)?.id,play:playBoardItem,focus:leaderboardFocus});leaderboardFocus=null;}
    if(state.page==='free'){syncFree();window.BeatFullTracks?.mount($('#full-track-player'),{trackId:state.fullTrackId,enableDrums:enableAudio,onTrackChange:id=>{state.fullTrackId=id;}});}
    if(state.page==='library'&&state.librarySource==='hifive'){
      window.BeatHifive?.mount($('#hifive-library'),{query:hifiveQuery});
      hifiveQuery='';
    }
  }
  function pageHTML(){switch(state.page){case'library':return libraryHTML();case'lessons':return lessonsHTML();case'free':return freeHTML();case'game':return gameHTML();case'result':return resultHTML();case'history':return historyHTML();case'leaderboard':return '<div id="leaderboard-page"></div>';default:return libraryHTML();}}
  function libraryHTML(){
    const sources=`<div class="library-sources" role="group" aria-label="选择曲库"><button data-library-source="full" aria-pressed="${state.librarySource==='full'}" class="${state.librarySource==='full'?'active':''}">免费整曲 <span>自由跟打</span></button><button data-library-source="curated" aria-pressed="${state.librarySource==='curated'}" class="${state.librarySource==='curated'?'active':''}">华语精选与跟练</button><button data-library-source="hifive" aria-pressed="${state.librarySource==='hifive'}" class="${state.librarySource==='hifive'?'active':''}">HIFIVE 曲库 <span>在线</span></button></div>`;
    return sources+(state.librarySource==='full'?(window.BeatFullTracks?.libraryHTML()??'<p class="footer-hint">免费整曲暂时无法显示，请刷新页面后再试。</p>'):state.librarySource==='hifive'?`<div class="page-heading"><div><div class="eyebrow catalog-eyebrow">MORE MUSIC, ONE LIBRARY</div><h1>在曲库里，找到下一首。</h1><p>浏览歌单或搜索歌名、歌手，选一首试听。</p></div></div><section id="hifive-library" aria-label="HIFIVE 在线曲库"></section>`:curatedLibraryHTML());
  }
  function selectLibrarySource(source,query=''){
    closeDialog();stopActivities();state.page='library';state.session=null;
    state.librarySource=['hifive','full'].includes(source)?source:'curated';hifiveQuery=query;
    const url=new URL(location.href);url.searchParams.set('source',state.librarySource);history.replaceState(null,'',url);
    render();window.scrollTo(0,0);
  }
  async function openFullTrack(id){
    if(!window.BeatFullTracks||!(window.BeatFullTrackCatalog||[]).some(track=>track.id===id))return;
    state.fullTrackId=id;closeDialog();go('free');
    $('#full-track-player [data-ft-action="toggle"]')?.focus({preventScroll:true});
    await window.BeatFullTracks.play();
  }
  function openGuidedTrack(id){
    const item=fullItem(id);
    if(!item){toast('这首歌的鼓点提示还没有准备好');return;}
    window.BeatFullTracks?.pause();state.fullTrackId=id;openItem(item);
  }
  function curatedLibraryHTML(){
    const wanted=state.favorites.filter(id=>allSongs.some(s=>s.id===id)).length;
    return `<div class="page-heading"><div><div class="eyebrow catalog-eyebrow">FIND YOUR NEXT SONG</div><h1>找到你想敲的下一首。</h1><p>听听熟悉的原唱，把想练的歌收进自己的清单。</p></div><label class="search">${icon('search')}<input id="song-search" type="search" aria-label="搜索歌曲或歌手" placeholder="搜索歌曲、歌手" value="${esc(state.query)}"></label></div>
      <section class="catalog-hero"><div><div class="eyebrow">华语精选 / CHINESE FAVORITES</div><h2>从熟悉的旋律，<br>找到你的节奏。</h2><p>薛之谦 · 王力宏 · 周杰伦 · Beyond</p><button class="btn" data-filter="华语流行">浏览华语流行 ${icon('arrow')}</button></div><div class="catalog-collage" aria-hidden="true"><img src="${cover('moon')}" alt=""><img src="${cover('city')}" alt=""><img src="${cover('sunset')}" alt=""><span>PLAY<br>YOUR<br>FAVORITES.</span></div></section>
      <div class="catalog-notice">${icon('info')}<p><strong>华语曲库 · 官方试听</strong><span>${catalogCounts().preview} 首歌曲已连接 Apple Music 官方试听${catalogCounts().pending?`，${catalogCounts().pending} 首仍待接入`:``}。试听约 30 秒；整曲鼓谱跟练尚未开通。另有 6 首原创示范可跟练。</span></p><button data-filter="可跟练" class="small-link">体验跟练 ${icon('arrow')}</button></div>
      <div class="playlist-grid"><button class="playlist" data-filter="抒情流行" style="--list-color:#bdacf0"><span class="playlist-art">${icon('headphones')}</span><span><strong>把慢歌敲进心里</strong><small>薛之谦 / 陈奕迅 · 6 首</small></span>${icon('chevron')}</button><button class="playlist" data-filter="经典摇滚" style="--list-color:#a5dbca"><span class="playlist-art">${icon('wave')}</span><span><strong>经典，总想再来一遍</strong><small>Beyond · 3 首</small></span>${icon('chevron')}</button><button class="playlist" data-filter="已收藏" style="--list-color:#ff8968"><span class="playlist-art">${icon('heart')}</span><span><strong>我的想练清单</strong><small id="wanted-count">${wanted} 首已收藏</small></span>${icon('chevron')}</button></div>
      <div class="section-head catalog-section"><h2>发现曲目 <span class="count" id="catalog-count">${filteredSongs().length} 首</span></h2><div class="catalog-selects"><label><span class="sr-only">按歌手筛选</span><select id="artist-filter">${['全部歌手',...BeatCatalog.artists.map(a=>a.name),'BEATLAB'].map(a=>`<option ${state.artist===a?'selected':''}>${a}</option>`).join('')}</select></label><label><span class="sr-only">曲目排序</span><select id="catalog-sort"><option value="recommended" ${state.sort==='recommended'?'selected':''}>精选顺序</option><option value="artist" ${state.sort==='artist'?'selected':''}>按歌手</option><option value="title" ${state.sort==='title'?'selected':''}>按歌名</option></select></label></div></div>
      <div class="chips" role="group" aria-label="曲库分类">${['全部','可试听','华语流行','抒情流行','经典摇滚','已收藏','可跟练'].map(f=>`<button class="chip ${state.filter===f?'active':''}" data-filter="${f}" aria-pressed="${state.filter===f}">${f}</button>`).join('')}</div>
      <div class="catalog-labels" aria-hidden="true"><span>#</span><span>歌曲 / 歌手</span><span>风格</span><span>跟练内容</span><span>收藏 / 操作</span></div><div class="catalog-list" id="song-grid">${songCards()}</div><p class="footer-hint">${icon('info')}列表封面为原创插画。官方试听由 Apple Music 播放；试听曲目不参与鼓谱评分。</p>`;
  }
  function filteredSongs(){
    const query=state.query.trim().toLowerCase();
    const list=allSongs.filter(s=>(state.filter==='全部'||state.filter==='可试听'&&s.status==='preview'||state.filter==='可跟练'&&s.status==='ready'||state.filter==='已收藏'&&state.favorites.includes(s.id)||s.genre===state.filter)&&(state.artist==='全部歌手'||s.artist===state.artist)&&`${s.title} ${s.artist} ${s.alias||''} ${s.genre}`.toLowerCase().includes(query));
    if(state.sort==='artist')list.sort((a,b)=>a.artist.localeCompare(b.artist,'zh-CN')||a.title.localeCompare(b.title,'zh-CN'));
    if(state.sort==='title')list.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'));
    return list;
  }
  function songCards(){const list=filteredSongs();return list.length?list.map((s,i)=>`<article class="catalog-row"><span class="row-number">${String(i+1).padStart(2,'0')}</span><button class="catalog-song" data-song="${s.id}" aria-label="查看 ${esc(s.title)}"><img src="${cover(s.cover)}" alt="" width="64" height="64"><span><strong>${esc(s.title)}</strong><small>${esc(s.artist)}</small></span></button><span class="row-genre">${s.genre}</span><div class="row-content"><span class="catalog-badge ${s.status==='ready'?'ready':s.status==='preview'?'preview':'pending'}">${s.status==='ready'?'可跟练':s.status==='preview'?'官方试听':'待接入'}</span><small>${s.status==='ready'?`${s.bpm} BPM · ${formatTime(songDuration(s))}`:s.status==='preview'?'约 30 秒 · 原唱':'音源 / 鼓谱'}</small></div><div class="row-actions"><button class="favorite ${state.favorites.includes(s.id)?'saved':''}" data-favorite="${s.id}" aria-label="${state.favorites.includes(s.id)?'取消收藏':'收藏'} ${esc(s.title)}" aria-pressed="${state.favorites.includes(s.id)}">${icon('heart')}</button><button class="btn ${s.status==='ready'?'':'secondary'}" data-song="${s.id}">${s.status==='ready'?icon('play'):s.status==='preview'?'试听':'查看'}${s.status==='ready'?'跟练':''}</button></div></article>`).join(''):`<div class="empty">${icon('search')}<h3>${state.filter==='已收藏'?'还没有符合条件的收藏':'换个词，找找下一首'}</h3><p>支持搜索歌名、歌手；也可以清除分类和歌手筛选。</p><button class="btn secondary" data-action="reset-search">查看全部曲目</button></div>`;}
  function refreshCatalog(){const wanted=$('#wanted-count');if(wanted)wanted.textContent=`${state.favorites.filter(id=>allSongs.some(s=>s.id===id)).length} 首已收藏`;if(!$('#song-grid'))return;$('#song-grid').innerHTML=songCards();const count=$('#catalog-count');if(count)count.textContent=`${filteredSongs().length} 首`;$$('.chip[data-filter]').forEach(el=>{el.classList.toggle('active',el.dataset.filter===state.filter);el.setAttribute('aria-pressed',el.dataset.filter===state.filter);});}
  function previewDialog(item){
    const saved=state.favorites.includes(item.id);
    let embed;try{embed=new URL(item.embedUrl);}catch{return pendingDialog(item);}
    if(embed.protocol!=='https:'||embed.hostname!=='embed.music.apple.com')return pendingDialog(item);
    audio.stop();
    showDialog(`<div class="dialog-top"><h2 id="dialog-title">官方原唱试听</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-album"><img src="${cover(item.cover)}" alt=""><div><span class="catalog-badge preview">Apple Music · 约 30 秒</span><h3 style="margin-top:8px">${esc(item.title)}</h3><p>${esc(item.artist)}</p></div></div><iframe class="official-player" src="${esc(embed.href)}" title="${esc(item.title)}的 Apple Music 官方播放器" allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin" loading="eager"></iframe><p class="hint preview-help">点击播放器中的播放按钮试听。未登录时约 30 秒；完整收听取决于平台账户权益和地区。播放器无法加载时，可前往官方歌曲页。</p><a class="platform-link" href="${esc(item.officialUrl)}" target="_blank" rel="noopener noreferrer">在 Apple Music 打开歌曲 ${icon('arrow')}</a><div class="preview-limit">整曲鼓谱跟练尚未开通；此处仅用于选曲试听。</div><button class="small-link example-link" data-hifive-find="${item.id}">在 HIFIVE 曲库查找这首歌 ${icon('arrow')}</button><div class="dialog-footer"><button class="btn ${saved?'secondary':''}" data-pending-favorite="${item.id}" aria-pressed="${saved}">${icon('heart')}${saved?'已收藏 · 点击取消':'加入想练清单'}</button></div><button class="small-link example-link" data-action="try-example">用原创示范《日落慢拍》体验鼓谱跟练 ${icon('arrow')}</button>`);
  }
  function pendingDialog(item){
    const saved=state.favorites.includes(item.id);
    showDialog(`<div class="dialog-top"><h2 id="dialog-title">曲目详情</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-album"><img src="${cover(item.cover)}" alt=""><div><span class="catalog-badge pending">待接入</span><h3 style="margin-top:8px">${esc(item.title)}</h3><p>${esc(item.artist)} · ${item.genre}</p></div></div><div class="pending-explanation"><h3>先收进想练清单</h3><p>这首歌已列入曲库选曲预览，原唱音源与跟练鼓谱尚未接入。当前不能播放原唱或开始这首歌的跟练。</p><div class="pending-steps"><span>${icon('check')}选曲已收录</span><span>${icon('wave')}音源待接入</span><span>${icon('drums')}鼓谱待接入</span></div></div><div class="dialog-footer"><button class="btn ${saved?'secondary':''}" data-pending-favorite="${item.id}">${icon('heart')}${saved?'已收藏 · 点击取消':'加入想练清单'}</button></div><button class="small-link example-link" data-action="try-example">先用《日落慢拍》体验跟练 ${icon('arrow')}</button><p class="hint">该演示曲是独立原创练习，不是本曲的原音或编配。</p>`);
  }
  function lessonsHTML(){const completed=new Set(state.history.filter(r=>r.lesson&&r.score>=60).map(r=>r.itemId));return `<div class="page-heading"><div><h1>把小练习，敲成大进步。</h1><p>一次专注一件事。先听、再敲，然后找到自己的感觉。</p></div><span class="connection-pill">${icon('check')}${completed.size} / 6 已完成</span></div><section class="challenge-intro"><div><div class="eyebrow">ONE BEAT AT A TIME</div><h2>每一关，都是一次新的发现。</h2><p>六个短练习，自由选择。得分达到 60 即标记完成。</p></div><div class="intro-mark" aria-hidden="true">01—06</div></section><div class="challenge-grid">${lessons.map((l,i)=>`<article class="lesson-card"><div class="lesson-top"><span class="lesson-number">0${i+1}</span>${completed.has(l.id)?'<span class="check-badge">已完成</span>':`<span class="lesson-icon">${icon(l.icon)}</span>`}</div><h3>${l.title}</h3><p>${l.desc}</p><button class="small-link" data-lesson="${l.id}">进入练习 · ${l.bpm} BPM ${icon('arrow')}</button></article>`).join('')}</div><p class="footer-hint">${icon('info')}这里的分数反映本次节奏命中情况，不代表真实姿势或发力测量。</p>`;}
  function padButtons(type){return padInfo.map(p=>`<button class="${type==='free'?'drum-pad':'game-pad'}${p.wide?' wide':''}${p.cymbal?' cymbal':''}" data-pad="${p.id}" style="--pad-color:${p.color}" aria-label="${p.name}，快捷键 ${p.key}"><${type==='free'?'strong':'span'}>${p.name}</${type==='free'?'strong':'span'}>${type==='free'?`<span>${p.en}</span>`:''}<kbd>${p.key}</kbd></button>`).join('');}
  function freeHTML(){return `<div class="page-heading"><div><h1>你的节奏，没有标准答案。</h1><p>先随手敲几下。轻与重，都是自己的表达。</p></div><button class="btn secondary" data-action="sound">${icon('speaker')}试一下声音</button></div><div class="free-layout"><section id="full-track-player" aria-label="整曲自由跟打"></section><section class="drum-room"><div class="room-label"><span>STUDIO KIT / 08 PADS</span><span id="last-pad">等待你的第一下</span></div><div class="drum-kit">${padButtons('free')}</div><p class="room-hint">鼓面的排列与鼓垫一致 · 点击鼓面或使用 ${padKeys} · 按住 Shift 模拟重击</p><p class="room-credit">原声鼓组采样：Pearl Master Studio Pack 1，作者 enoe，<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener noreferrer">CC BY 3.0</a>（<a href="https://oramics.github.io/sampled/DRUMS/pearl-master-studio/" target="_blank" rel="noopener noreferrer">来源</a>），文件未作修改。电子鼓组为合成音色。</p></section><div class="free-controls"><section class="control-card"><h3>让声音像你</h3><label class="sr-only" for="kit-select">鼓组音色</label><select id="kit-select"><option value="studio" ${state.kit==='studio'?'selected':''}>Studio · 原声鼓组</option><option value="electronic" ${state.kit==='electronic'?'selected':''}>Electric · 电子鼓组</option></select><div class="range-label" style="margin-top:17px"><label for="volume">鼓声音量</label><output id="volume-label">${Math.round(state.volume*100)}%</output></div><input type="range" id="volume" min="0" max="100" value="${state.volume*100}"><div class="range-label"><label>模拟击打强弱</label></div><div class="strengths" role="group" aria-label="模拟力度">${[[.35,'轻'],[.7,'中'],[1,'重']].map(([v,t])=>`<button data-strength="${v}" class="${state.strength===v?'active':''}" aria-pressed="${state.strength===v}">${t}</button>`).join('')}</div><div class="meter"><span id="hit-meter"></span></div><p class="hint" id="strength-readout">强弱为交互演示，尚未接入传感器</p></section><section class="control-card"><div class="section-head" style="margin-bottom:12px"><h3 style="margin:0">给节奏一个参照</h3><button class="icon-btn" data-action="metronome" id="metro-button" aria-label="开启节拍器" aria-pressed="${state.metro}">${icon(state.metro?'pause':'play')}</button></div><div class="range-label"><label for="bpm">节拍器</label><output id="bpm-label">${state.bpm} BPM</output></div><input id="bpm" type="range" min="50" max="150" step="5" value="${state.bpm}"></section><section class="control-card"><h3>留住这一段灵感</h3><div class="record-controls"><button class="btn secondary" data-action="record" id="record-button"><i class="record-dot"></i>开始录制</button><button class="icon-btn" data-action="replay" id="replay-button" aria-label="回放上次录音" ${state.lastRecording?'':'disabled'}>${icon('play')}</button></div><div class="record-time" id="record-time">${state.lastRecording?`上次录音 ${formatTime(state.lastRecording.duration)} · ${state.lastRecording.notes.length} 次击打`:'最长 60 秒 · 自动保存在本机'}</div></section></div></div>`;}
  function gameHTML(){const s=state.session;return `<div class="game-header"><div class="game-song"><button class="icon-btn" data-action="exit-game" aria-label="退出演奏">${icon('back')}</button><img src="${cover(s.item.cover||s.item.id)}" alt=""><div><h1>${s.item.title}</h1><p>${s.bpm} BPM · ${s.item.lesson?'关卡练习':s.difficulty==='easy'?'入门谱面':'进阶谱面'}${s.music?` · 整首歌${s.speed===1?'':` ${s.speed}×`}`:''} · ${s.demo?'示范播放，不计分':'键盘 / 触控体验'}</p></div></div><div class="game-actions"><button class="icon-btn" data-action="restart-game" aria-label="重新开始">${icon('reset')}</button><button class="icon-btn" data-action="pause-game" id="pause-button" aria-label="暂停">${icon('pause')}</button></div></div><div class="game-stats"><div class="stat-pair"><small>${s.music?'到目前命中率':'当前得分'}</small><strong id="game-score">${s.demo||s.music?'—':'0'}</strong></div><div class="stat-pair"><small>连续命中</small><strong id="game-combo" style="color:var(--mint)">${s.demo?'—':'0'}</strong></div><div class="stat-pair"><small>命中目标</small><strong id="game-hit">0 / ${s.chart.notes.length}</strong></div><div class="stat-pair"><small>演奏进度</small><strong id="game-time" style="font-size:17px">0:00 / ${formatTime(s.chart.duration)}</strong></div></div><div class="game-progress"><span id="game-progress"></span></div><div class="stage"><canvas id="chart" aria-label="八条鼓区轨道，音符到达下方判定线时敲击对应鼓区"></canvas><div class="judgment" id="judgment" aria-live="off"></div><div class="stage-message" id="stage-message"></div></div><div class="game-pads">${padButtons('game')}</div><div class="game-bottom"><span>音符到达判定线时敲击 · Space 暂停</span>${s.music?`<label class="game-music"><span>音乐音量</span><input type="range" id="game-music-volume" min="0" max="100" value="${Math.round(state.musicVolume*100)}"><output id="game-music-volume-label">${Math.round(state.musicVolume*100)}%</output></label>`:`<span>${s.item.lesson==='dynamics'?'Shift 或下方按钮模拟重击；强弱暂不计分':'支持两区同时敲击 · 用有线耳机体验声音'}</span>`}</div>${s.music?`<p class="game-credit">“${esc(s.item.title)}” ${esc(s.item.artist)}${s.item.creditSite?` (${esc(s.item.creditSite)})`:''} · ${s.item.notice?esc(s.item.notice):s.item.licenseUrl?`<a href="${esc(s.item.licenseUrl)}" target="_blank" rel="noopener noreferrer">Licensed under ${esc(s.item.licenseName)}</a>`:esc(s.item.licenseName)} · 鼓点提示与鼓声由 BEATLAB 制作，与音乐同步播放${s.speed===1?'':` · 本次以 ${s.speed}× 速度播放`}</p>`:''}${s.item.lesson==='dynamics'?`<div class="strengths" style="max-width:240px;margin:14px auto">${[[.35,'轻击'],[1,'重击']].map(([v,t])=>`<button data-strength="${v}" class="${state.strength===v?'active':''}">${t}</button>`).join('')}</div>`:''}`;}
  function resultHTML(){const r=lastResult;if(!r)return'';const advice=r.demo?'现在，轮到你的节奏。':r.stats.hits===0?'先听一遍，再跟第一拍。':r.stats.miss>r.stats.hits?'放慢一点，让每一下都来得及。':r.stats.wrong>2?'看清鼓区，再稳稳落下。':r.stats.extra>3?'少敲一点，把每一下留给目标。':r.stats.score>=85?'这段节奏，已经有你的样子。':'再来一次，把节奏敲得更稳。';return `<div class="page-heading"><div><h1>${r.demo?'听过了，现在试试。':'这一段，属于你。'}</h1><p>${r.item.title} · ${r.bpm} BPM · ${r.demo?'示范不产生个人成绩':'本次演奏已保存在本机'}</p></div><button class="btn ghost" data-nav="${r.item.lesson?'lessons':'library'}">${icon('back')}返回${r.item.lesson?'关卡':'曲库'}</button></div><div class="result-layout"><section class="result-score"><div class="eyebrow">${r.demo?'LISTEN · THEN PLAY':'YOUR SESSION'}</div><div class="score-orbit"><strong>${r.demo?'♪':r.stats.score}</strong><span>${r.demo?'示范完成':'本次得分 / 100'}</span></div><h2>${r.item.title}</h2><p class="result-tag" style="margin-top:10px">${r.demo?'跟着提示，敲出自己的声音':r.stats.score>=85?'节奏感正在发光':r.stats.score>=60?'不错，继续保持':'第一步，就是开始'}</p></section><section class="result-detail"><div class="result-numbers"><div class="result-number"><strong>${r.demo?'—':r.stats.hits}</strong><span>命中 / ${r.stats.total}</span></div><div class="result-number"><strong>${r.demo?'—':r.stats.maxCombo}</strong><span>最大连击</span></div><div class="result-number"><strong>${r.demo?'—':r.stats.miss+r.stats.wrong}</strong><span>未命中</span></div></div><div class="result-advice"><div class="eyebrow">NEXT LITTLE STEP</div><h3>${advice}</h3><p>${r.demo?`点击开始演奏，用 ${padKeys} 或屏幕鼓面跟上节奏。`:`准确 ${r.stats.perfect} · 命中 ${r.stats.good} · 错区 ${r.stats.wrong} · 额外击打 ${r.stats.extra}。尝试放慢速度，先完成这一段，再回到原速。`}</p>${r.item.fullTrack&&r.speed<=.75?'':`<button class="small-link" data-action="result-slow" style="color:var(--mint)">以更慢速度再练 ${icon('arrow')}</button>`}</div><div class="result-buttons"><button class="btn" data-action="result-retry">${icon('play')}${r.demo?'开始演奏':'再来一次'}</button><button class="btn secondary" data-action="result-demo">${icon('headphones')}听示范</button></div>${resultBoardHTML(r)}</section></div><p class="footer-hint">${icon('info')}成绩来自本次输入判定。原型未接入实体传感器，未测量真实力度或动作。</p>`;}
  function historyHTML(){return `<div class="page-heading"><div><h1>每一段节奏，都算数。</h1><p>${window.BeatAccount?.user?'跟随当前账号保存的真实体验记录':'保存在当前浏览器的真实体验记录'}，示范播放不计入。</p></div>${state.history.length?'<button class="btn ghost" data-action="clear-history">清空记录</button>':''}</div><div class="history-list">${state.history.length?state.history.map(r=>`<article class="history-row"><img src="${cover(r.cover)}" alt=""><div><h3>${esc(r.title)}</h3><p>${new Date(r.date).toLocaleDateString('zh-CN')} · ${r.bpm} BPM · ${r.lesson?'关卡':String(r.itemId).startsWith('full-')?'整曲':'曲库'} · ${formatTime(r.duration)}</p></div><span class="score">${r.score}<small> 分</small></span><button class="icon-btn" data-history-retry="${r.id}" aria-label="再玩 ${esc(r.title)}">${icon('play')}</button></article>`).join(''):`<div class="empty">${icon('history')}<h3>你的第一段节奏，值得被记住。</h3><p>完成一首短曲后，在这里回顾自己的演奏。</p><button class="btn" data-nav="library">去选一首 ${icon('arrow')}</button></div>`}</div>`;}
  let dialogOpenedAt=0,dialogOpener=null,lastClick=null;
  function showDialog(html){const d=$('#dialog');d.innerHTML=`<div class="dialog-body">${html}</div>`;if(!d.open){d.showModal();dialogOpenedAt=performance.now();dialogOpener=lastClick;}}
  function closeDialog(){$$('iframe',$('#dialog')).forEach(el=>el.remove());$('#dialog').close();}
  function openItem(item,asGuest=false){if(!item)return;dialogItem=item;dialogGuest=asGuest;modalOptions={difficulty:'easy',speed:1};if(item.status==='pending'){pendingDialog(item);return;}if(item.status==='preview'){previewDialog(item);return;}const ask=playPrompt(asGuest);if(ask){promptDialog(ask);return;}itemDialog();}
  // Before the settings of a playable item, two reminders, each with a way past it: sign in (where there is an
  // account service and nobody is signed in), then connect the sensor drum (where this browser can reach one and
  // none is connected). Playing as a guest and playing with keys or touch stay possible.
  // asGuest: the sign-in reminder has been passed by for this item.
  function playPrompt(asGuest){
    const account=window.BeatAccount,drum=window.BeatDrumInput;
    if(!asGuest&&account?.configured&&!account.user)return'login';
    return drum?.supported&&drum.getState().status!=='connected'?'device':'';
  }
  function promptDialog(kind){
    const item=dialogItem,login=kind==='login';
    if($('#dialog').open)closeDialog();   // opened anew, so the second click of a double click is ignored on it as well
    showDialog(`<div class="dialog-top"><h2 id="dialog-title">${login?'登录后，记录跟着你走':'还没有连接传感器鼓'}</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-album"><img src="${cover(item.cover||item.id)}" alt=""><div><h3>${esc(item.title)}</h3><p>${login?'当前是游客，还没有登录':`传感器鼓 · ${esc(window.BeatDrumInput.statusText())}`}</p></div></div><p class="device-copy">${login?'登录后，收藏、成绩和录音会跟随账号保存，换一台设备也能接着练。不登录也可以演奏，记录保存在这台设备上。':`连接后，敲鼓垫就能演奏这一首。也可以先用键盘 ${padKeys} 或点击屏幕鼓面来玩。`}</p><div class="dialog-footer"><button class="btn secondary" data-action="${login?'prompt-guest':'prompt-keys'}">${login?'游客继续':'先用键盘 / 触控玩'}</button><button class="btn" data-action="${login?'prompt-login':'prompt-device'}">${login?'去登录':'去连接设备'}</button></div>`);
  }
  // The account dialog and the sensor panel belong to their own modules: fn runs once the one just opened is closed.
  function afterClosing(id,fn){const d=document.getElementById(id);if(d?.open)d.addEventListener('close',fn,{once:true});}
  function itemDialog(){const item=dialogItem;showDialog(`<div class="dialog-top"><h2 id="dialog-title">${item.lesson?'准备好这一小步':'找到舒服的速度'}</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="dialog-album"><img src="${cover(item.cover||item.id)}" alt=""><div><div class="eyebrow" style="color:var(--muted);font-size:9px">${item.lesson?'SMALL STEPS / BIG RHYTHM':item.en}</div><h3>${item.title}</h3><p>${item.desc}</p></div></div><div class="field"><span class="field-title">谱面难度</span><div class="segmented">${[['easy','入门 · 慢慢找到感觉'],['normal','进阶 · 多一点挑战']].map(([v,t])=>`<button data-difficulty="${v}" class="${modalOptions.difficulty===v?'active':''}" aria-pressed="${modalOptions.difficulty===v}">${t}</button>`).join('')}</div></div><div class="field"><span class="field-title">演奏速度 · ${Math.round(item.bpm*modalOptions.speed)} BPM</span><div class="segmented">${[.75,1,1.25].map(v=>`<button data-speed="${v}" class="${modalOptions.speed===v?'active':''}" aria-pressed="${modalOptions.speed===v}">${v===1?'原速':v===.75?'慢一点 · 0.75×':'快一点 · 1.25×'}</button>`).join('')}</div></div>${itemBoardHTML(item)}<p class="hint">${icon('keys')} 使用 ${padKeys} 或点击屏幕鼓面，八个鼓的排列与鼓垫一致。首次开始会启用声音。</p><div class="dialog-footer"><button class="btn secondary" data-action="start-demo">${icon('headphones')}先听示范</button><button class="btn" data-action="start-play">${icon('play')}开始演奏</button></div>${item.fullTrack?`<button class="small-link example-link" data-full-track="${esc(item.fullTrack)}">不看提示，自由跟打 ${icon('arrow')}</button><p class="hint">整首 ${formatTime(item.duration)}，鼓点方块落到判定线时敲对应的鼓。鼓点提示由 BEATLAB 按录音的拍子编配，不是原曲的官方鼓谱。<br>“${esc(item.title)}” ${esc(item.artist)}${item.creditSite?` (${esc(item.creditSite)})`:''} · ${item.notice?esc(item.notice):`Licensed under ${esc(item.licenseName)}`}</p>`:''}`);loadItemLeaderboard(item);}
  function deviceDialog(){if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();showDialog(`<div class="dialog-top"><h2 id="dialog-title">输入与声音</h2><button class="icon-btn" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div><div class="device-visual">${icon('keys')}<span class="device-line"></span>${icon('phone')}<span class="device-line"></span>${icon('speaker')}</div><h3>先用双手，试试这段节奏。</h3><p class="device-copy" style="margin-top:10px">${window.BeatDrumInput?'可以用键盘和触控模拟鼓面，也可以把传感器鼓插到这台电脑的 USB 口上直接敲。声音在本机浏览器生成，无需联网。':'当前是可交互原型，使用键盘和触控模拟鼓面输入，尚未连接真实传感器。声音在本机浏览器生成，无需联网。'}</p>${window.BeatDrumInput?`<div class="device-state"><span>传感器鼓 · ${esc(window.BeatDrumInput.statusText())}</span><button class="btn secondary" data-sensor="open">连接与调试</button></div>`:''}<div class="device-state"><span>键盘 / 触控输入</span><button class="btn secondary" data-action="toggle-input">${state.input?'暂停输入':'恢复输入'}</button></div><div class="device-state"><span>本机音源</span><span style="color:var(--mint)" id="audio-status">${audio.ready?'已启用':'等待点击启用'}</span></div><div class="field" style="margin:20px 0 0"><div class="range-label"><label for="modal-volume">鼓声音量</label><output id="modal-volume-label">${Math.round(state.volume*100)}%</output></div><input type="range" id="modal-volume" min="0" max="100" value="${state.volume*100}"></div><p class="hint">建议先调低系统音量，再试敲。这里不代表真实传感延迟测试。</p><div class="dialog-footer"><button class="btn" data-action="test-sound">${icon('speaker')}试敲声音</button></div>`);}
  function stopActivities(){window.BeatFullTracks?.pause();state.session?.music?.dispose();cancelAnimationFrame(raf);clearTimeout(replayTimer);clearInterval(recordingTimer);clearInterval(tickTimer);if(state.recording)stopRecording();state.replaying=false;state.metro=false;audio.stop();}
  function go(page){stopActivities();state.session=null;state.page=page;render();window.scrollTo(0,0);}
  // focus: what the leaderboard page shows first. It goes with the 离开 button of the prompt, so a prompt that is
  // declined (继续演奏, Esc) leaves nothing behind for a later visit.
  function navTo(page,focus){if(state.session&&state.page==='game'&&!state.session.ended){if(!state.session.paused)pauseGame();showDialog(`<div class="dialog-top"><h2 id="dialog-title">先离开这段节奏？</h2></div><p class="device-copy">当前演奏尚未完成，不会保存为完整成绩。</p><div class="dialog-footer"><button class="btn secondary" data-action="keep-playing">继续演奏</button><button class="btn" data-leave="${page}"${focus?` data-focus="${esc(focus)}"`:''}>离开</button></div>`);}else if(page!==state.page){leaderboardFocus=focus||null;go(page);}else window.scrollTo(0,0);}
  // The leaderboard page: from the sidebar, or from 我的圈子 in the account dialog (focus 'circles': my first circle).
  let leaderboardFocus=null;
  function openLeaderboard(focus){if(state.page==='leaderboard'){leaderboardFocus=focus||null;render();return;}navTo('leaderboard',focus);}
  // 去冲榜 on the leaderboard page: the song's own dialog, as from the library.
  function playBoardItem(id){const track=String(id).startsWith('full-')?String(id).slice(5):'';if(track){openGuidedTrack(track);return;}const song=allSongs.find(s=>s.id===id);if(song)openItem(song);}
  async function startGame(item, options={}, demo=false){
    if(!item||(!item.lesson&&item.status!=='ready')){toast('这首歌的整曲鼓谱跟练尚未开通');return;}
    if(!state.input){toast('请先恢复键盘 / 触控输入');return;}
    if(!await enableAudio())return;
    stopActivities();closeDialog();
    if(item.fullTrack)return startSongGame(item,options,demo);
    const bpm=Math.max(40,Math.min(180,Math.round(item.bpm*(options.speed||1))));
    const chart=BeatEngine.createChart({bpm,bars:item.lesson?4:item.bars||8,difficulty:options.difficulty||'easy',pattern:item.pattern||'pop',lesson:item.lesson||null});
    const beat=60/bpm;const start=audio.now+beat*4;
    state.session={item,bpm,beat,chart,judge:BeatEngine.createJudge(chart.notes),difficulty:options.difficulty||'easy',speed:options.speed||1,demo,start,paused:false,pausedTime:0,readyAt:start,nextBeat:0,demoIndex:0,judged:new Set(),flashes:{},ended:false,lastUI:0,judgmentUntil:0};
    state.page='game';render();window.scrollTo(0,0);for(let i=0;i<4;i++)audio.tick(start-(4-i)*beat,i===0);
    raf=requestAnimationFrame(gameFrame);
  }
  // A full recording: the music is the clock and every cue is a fixed position on its timeline.
  const songSpeeds=[.75,1,1.25];
  async function startSongGame(item,options,demo){
    // Only the speeds the music clock was measured at (see sync-player.js); anything else snaps to the nearest.
    const speed=songSpeeds.reduce((best,v)=>Math.abs(v-(Number(options.speed)||1))<Math.abs(best-(Number(options.speed)||1))?v:best,1),difficulty=options.difficulty==='normal'?'normal':'easy';
    const chart=BeatEngine.createSongChart(item.chart,{difficulty,duration:item.duration});
    if(!chart.notes.length){toast('这首歌的鼓点提示还没有准备好');return;}
    const music=new BeatSyncPlayer({src:item.src,mp3:item.mp3,context:audio.context,rate:speed,volume:state.musicVolume,onEnded:finishGame,onError:()=>songFailed(music)});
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
  function gameTime(at){const s=state.session;if(!s)return 0;if(s.paused)return s.pausedTime;if(s.music){const t=Math.max(s.music.time(at),s.pausedTime);return Number.isFinite(at)?t:(s.clock=Math.max(s.clock,t));}if(audio.now<s.readyAt)return s.pausedTime;return Math.max(0,audio.now-s.start);}
  function gameFrame(){const s=state.session;if(!s||s.ended||state.page!=='game')return;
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
    }else if(!s.paused){
      const horizon=now+.10;
      while(s.start+s.nextBeat*s.beat<horizon && s.nextBeat*s.beat<s.chart.duration){const at=s.start+s.nextBeat*s.beat;if(at>=now-.025){if(s.nextBeat%2===0)audio.backing(Math.floor(s.nextBeat/8)%4,Math.max(now,at),s.beat*1.6);if(s.item.lesson)audio.tick(Math.max(now,at),s.nextBeat%4===0);}s.nextBeat++;}
      if(s.demo){while(s.demoIndex<s.chart.notes.length&&s.start+s.chart.notes[s.demoIndex].time<horizon){const n=s.chart.notes[s.demoIndex++];if(s.start+n.time>=now-.025)audio.hit(n.pad,n.velocity,Math.max(now,s.start+n.time));}for(const n of s.chart.notes){if(n.time<=t&&now>=s.readyAt&&!s.judged.has(n.id)){s.judged.add(n.id);s.flashes[n.pad]=performance.now();flashPad(n.pad);}}}
      else if(now>=s.readyAt){for(const miss of s.judge.update(t)){if(miss.note)s.judged.add(miss.note.id);showJudgment('漏击，再跟上下一拍',true);}}
      if(now>=s.readyAt&&t>=s.chart.duration+.35){finishGame();return;}
    }
    drawChart(t);const message=$('#stage-message');
    if(s.paused){if(!message.classList.contains('paused')){s.messageHTML=null;message.classList.add('paused');message.innerHTML=`<strong>稍停一拍</strong><span>准备好了，再回到节奏里。</span><button class="btn" data-action="pause-game" style="margin-top:15px">${icon('play')}继续演奏</button>`;}}
    else if(s.music)songMessage(s,t,message);
    else if(now<s.readyAt){message.classList.remove('paused');const count=Math.ceil((s.readyAt-now)/s.beat);message.innerHTML=`<strong>${Math.min(4,count)}</strong><span>${s.demo?'听一遍示范，看看音符怎样落下':'准备好，跟着四拍开始'}</span>`;}
    else if(message.innerHTML){message.innerHTML='';message.classList.remove('paused');}
    if(performance.now()>s.judgmentUntil)$('#judgment')?.classList.remove('show');
    if(performance.now()-s.lastUI>70){const stats=s.judge.stats(),seen=stats.hits+stats.miss+stats.wrong+stats.extra;$('#game-score').textContent=s.demo?'—':s.music?(seen?`${Math.round(100*stats.hits/seen)}%`:'—'):stats.score;$('#game-combo').textContent=s.demo?'—':stats.combo;$('#game-hit').textContent=`${s.demo?s.judged.size:stats.hits} / ${stats.total}`;$('#game-time').textContent=`${formatTime(t)} / ${formatTime(s.chart.duration)}`;$('#game-progress').style.width=`${Math.min(100,t/s.chart.duration*100)}%`;s.lastUI=performance.now();}
    raf=requestAnimationFrame(gameFrame);
  }
  function resizeCanvas(){const canvas=$('#chart');if(!canvas)return;const rect=canvas.getBoundingClientRect();const dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);canvasSize={w:rect.width,h:rect.height,dpr};}
  function drawChart(t){const canvas=$('#chart');const s=state.session;if(!canvas||!s)return;const ctx=canvas.getContext('2d');const {w,h,dpr}=canvasSize;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);const lane=w/padInfo.length,hitY=h-47,travel=2.2,pixels=(hitY-20)/travel;ctx.fillStyle='#191d22';ctx.fillRect(0,0,w,h);
    // Lanes are shaded in three groups, one for each row of the mat. Under the judging line every
    // lane shows where its zone is on the mat, and its name.
    padInfo.forEach((p,i)=>{const row=MAT_ROWS.findIndex(cells=>cells.includes(i));ctx.fillStyle=row%2?'#20252c':'#191e23';ctx.fillRect(i*lane,0,lane,h);ctx.strokeStyle=i&&MAT_ROWS[row][0]===i?'#4b535f':'#2c323a';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(i*lane,0);ctx.lineTo(i*lane,h);ctx.stroke();const elapsed=performance.now()-(s.flashes[p.id]||0);if(elapsed<180){ctx.globalAlpha=(1-elapsed/180)*.18;ctx.fillStyle=p.color;ctx.fillRect(i*lane,0,lane,h);ctx.globalAlpha=1;}
      const gw=Math.min(lane-10,30),gh=17,gap=1.5,rh=(gh-2*gap)/3,gx=(i+.5)*lane-gw/2,gy=hitY+7;MAT_ROWS.forEach((cells,r)=>{const cw=(gw-gap*(cells.length-1))/cells.length;cells.forEach((cell,c)=>{ctx.fillStyle=cell===i?p.color:'#3b424c';ctx.fillRect(gx+c*(cw+gap),gy+r*(rh+gap),cw,rh);});});
      ctx.fillStyle='#aeb5c0';ctx.font=`600 ${lane<64?10:11}px "Segoe UI","Microsoft YaHei",sans-serif`;ctx.textAlign='center';ctx.fillText(lane<64?p.short:p.name,(i+.5)*lane,h-7);});
    // Beat lines: a full song has its own grid (uneven when the recording has a tempo map), a short pattern starts at 0.
    const grid=s.music?s.chart:{beat:s.beat,gridOffset:0,beatsPerBar:4},low=Math.floor(BeatEngine.beatIndex(grid,t))-1,high=Math.ceil(BeatEngine.beatIndex(grid,t+travel));for(let b=low;b<=high;b++){const at=BeatEngine.beatTime(grid,b);if(at<0)continue;const y=hitY-(at-t)*pixels;ctx.strokeStyle=BeatEngine.startsBar(grid,b)?'#3f4650':'#2a3037';ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
    ctx.strokeStyle='#d3d6dc';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,hitY);ctx.lineTo(w,hitY);ctx.stroke();
    for(const n of s.chart.notes){if(s.judged.has(n.id)||n.time<t-.25||n.time>t+travel+.3)continue;const index=padInfo.findIndex(p=>p.id===n.pad);const x=index*lane+lane*.15,y=hitY-(n.time-t)*pixels,bw=lane*.7,bh=s.item.lesson==='dynamics'?(n.velocity>.6?18:9):14;ctx.fillStyle=padInfo[index].color;ctx.beginPath();ctx.roundRect(x,y-bh/2,bw,bh,4);ctx.fill();ctx.fillStyle='#ffffff75';ctx.fillRect(x+5,y-bh/2+2,bw-10,2);}
  }
  function showJudgment(text,bad=false){const el=$('#judgment');if(!el)return;el.textContent=text;el.className=`judgment show ${bad?'bad':''}`;if(state.session)state.session.judgmentUntil=performance.now()+520;}
  function flashPad(pad){$$(`[data-pad="${pad}"]`).forEach(b=>{b.classList.add('hit');clearTimeout(b._flash);b._flash=setTimeout(()=>b.classList.remove('hit'),120);});}
  // silent: the hit has already been heard (an app played it through its own low-latency output).
  async function hitPad(pad,velocity=state.strength,at,silent=false){if(!state.input){toast('输入已暂停，请在输入与声音中恢复');return;}if(!['game','free'].includes(state.page))return;
    if(state.session?.paused)return;if(!audio.ready&&!await enableAudio())return;if(!silent)audio.hit(pad,velocity);flashPad(pad);state.lastHit=performance.now();
    const info=padInfo.find(p=>p.id===pad);if(state.page==='free'){if($('#last-pad'))$('#last-pad').textContent=`${info.name} · ${velocity>.8?'重':velocity<.5?'轻':'中'}击`;if($('#hit-meter'))$('#hit-meter').style.width=`${velocity*100}%`;if($('#strength-readout'))$('#strength-readout').textContent=`本次模拟强度 ${Math.round(velocity*100)}% · 非真实测力`;if(state.recording)state.record.push({pad,velocity,time:audio.now-state.recordStart});return;}
    const s=state.session;if(!s||s.demo||audio.now<s.readyAt)return;const t=gameTime(at);if(s.music&&(s.leadIn||t<s.judgeFrom||t>s.judgeUntil))return;s.flashes[pad]=performance.now();for(const m of s.judge.update(t)){if(m.note)s.judged.add(m.note.id);}const r=s.judge.hit(pad,t,velocity);if(r.note)s.judged.add(r.note.id);showJudgment(r.rating==='perfect'?'PERFECT · 准确':r.rating==='good'?`${r.deltaMs<0?'稍早一点':'稍晚一点'} · 命中`:r.rating==='wrong'?'看清鼓区，再来一次':'等音符到线再敲',!['perfect','good'].includes(r.rating));
  }
  async function pauseGame(){const s=state.session;if(!s||s.ended||s.resuming)return;if(!s.paused){s.pausedTime=gameTime();s.paused=true;if(s.music){s.music.pause();s.leadIn=false;s.clock=s.pausedTime;const next=s.chart.notes.findIndex(n=>n.time>s.pausedTime);s.demoIndex=next<0?s.chart.notes.length:next;}audio.stop();$('#pause-button').innerHTML=icon('play');$('#pause-button').setAttribute('aria-label','继续');}else if(s.music){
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
    }else{if(!state.input){toast('请先恢复输入');return;}s.resuming=true;const enabled=await enableAudio();s.resuming=false;if(!enabled||state.session!==s||state.page!=='game'||!state.input)return;s.paused=false;s.readyAt=audio.now+s.beat*4;s.start=s.readyAt-s.pausedTime;s.nextBeat=Math.ceil(s.pausedTime/s.beat);s.demoIndex=s.chart.notes.findIndex(n=>n.time>=s.pausedTime);if(s.demoIndex<0)s.demoIndex=s.chart.notes.length;for(let i=0;i<4;i++)audio.tick(s.readyAt-(4-i)*s.beat,i===0);$('#pause-button').innerHTML=icon('pause');$('#pause-button').setAttribute('aria-label','暂停');}}
  // Leaderboards (account.js, signed in only). One board per song: the six original songs and the licensed full
  // songs, every speed and both difficulties together. Lessons and the internal demo recording are not ranked, nor
  // is a short song slowed below the three speeds the account service has charts for (0.75 / 1 / 1.25).
  // A finished play sends its strikes; the account service judges them again before the score counts.
  const boardSpeeds=[.75,1,1.25];
  const boardId=item=>!item||item.lesson||item.status!=='ready'?null:item.fullTrack?(item.internal?null:`full-${item.fullTrack}`):songs.some(s=>s.id===item.id)?item.id:null;
  const boardItems=[...songs,...(window.BeatFullTrackCatalog||[]).map(t=>fullItem(t.id))].filter(item=>boardId(item)).map(item=>({id:boardId(item),title:item.fullTrack?`${item.title} · 整曲`:item.title,cover:item.cover||item.id}));
  const boardCache=new Map(),boardLoading=new Set();   // itemId -> {at, board}: a public board read in the last minute
  let lastSubmit=Promise.resolve(null),boardTicket=0;
  const boardRows=entries=>`<div class="leaderboard">${entries.map(e=>`<div class="leaderboard-row${e.userId===window.BeatAccount?.user?.id?' me':''}"><span class="rank">${e.rank}</span><span class="nick">${esc(e.nickname)}</span><span class="score">${e.score}</span></div>`).join('')}</div>`;
  // Resolves {ok:true}, {ok:false,reason} or null (nothing to send: a guest, a demonstration, a song without a board).
  async function submitScore(r){
    if(!window.BeatAccount?.user||!r||r.demo||!r.stats)return null;
    const itemId=boardId(r.item),chart=r.stats._chart;if(!itemId||!chart)return null;
    if(!boardSpeeds.includes(r.speed))return {ok:false,reason:'只有 0.75×、1×、1.25× 三种速度的成绩计入排行榜'};
    if(!globalThis.crypto?.subtle)return {ok:false,reason:'当前页面不是安全连接，成绩无法校验'};
    try{
      // The canonical form of tools/export-charts.cjs, whose hashes the account service knows.
      const canonical=JSON.stringify(chart.notes.map(n=>({id:n.id,pad:n.pad,t:parseFloat(n.time.toFixed(6))})));
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
      const chartHash=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
      const {score,hits,perfect,good,miss,wrong,extra,maxCombo,total}=r.stats;
      await window.BeatAccount.submitScore({itemId,difficulty:r.difficulty,speed:r.speed,chartHash,events:r.stats._events||[],stats:{score,hits,perfect,good,miss,wrong,extra,maxCombo,total},duration:r.stats._duration??chart.duration});
      boardCache.delete(itemId);window.BeatLeaderboard?.invalidate(itemId);   // the leaderboard page reads this song's boards again
      return {ok:true};
    }catch(error){return {ok:false,reason:error?.status===401?'':String(error?.message||'')};}
  }
  const resultBoardHTML=r=>!window.BeatAccount?.configured||r.demo||!boardId(r.item)?'':`<div class="result-leaderboard" id="result-leaderboard">${window.BeatAccount.user?'<p class="hint">正在加载排行榜…</p>':`<p class="hint">登录后，成绩可以上排行榜，也能和圈子里的朋友比一比。</p><button class="small-link" data-account="open">登录 / 注册 ${icon('arrow')}</button>`}</div>`;
  // The result page: once this play has been sent (so that it can be on the board), the song's top ten and my best.
  async function loadResultLeaderboard(){
    const ticket=++boardTicket,r=lastResult,account=window.BeatAccount,itemId=boardId(r?.item);
    if(!r||r.demo||!itemId||!account?.user||!$('#result-leaderboard'))return;
    const sent=await lastSubmit.catch(()=>null);
    const [board,mine]=await Promise.all([account.getLeaderboard(itemId,'all').catch(()=>null),account.getMyBest(itemId).catch(()=>null)]);
    const el=$('#result-leaderboard');if(ticket!==boardTicket||lastResult!==r||!el)return;
    if(!account.user){el.innerHTML='<p class="hint">登录已失效，请重新登录后再查看排行榜。</p>';return;}
    if(board)boardCache.set(itemId,{at:Date.now(),board});
    const best=mine?.best,entries=board?board.entries.slice(0,10):[];
    el.innerHTML=`<div class="leaderboard-head"><h3>排行榜</h3><span>总榜 · 每人只算最好的一次</span></div>${!board?'<p class="hint">排行榜暂时没有加载出来，请稍后再试。</p>':entries.length?boardRows(entries):'<p class="hint">还没有人上榜。</p>'}${best?`<p class="hint">我的最高分：${best.score} 分</p>`:''}${sent&&!sent.ok?`<p class="hint">这次成绩没有计入排行榜${sent.reason?`：${esc(sent.reason)}`:'。'}</p>`:''}${account.user.onBoard?'':'<p class="hint">你没有参加公开排行榜，成绩只在圈子排行榜上显示，可以在「我的账号」里打开。</p>'}`;
  }
  // The song dialog: the top three. Every option in the dialog draws it again, so a board read in the last minute
  // is shown straight away instead of being asked for again.
  const itemBoardRows=board=>`<span class="field-title">排行榜前三名</span>${!board?'<p class="hint">排行榜暂时没有加载出来。</p>':board.entries.length?boardRows(board.entries.slice(0,3)):'<p class="hint">还没有人上榜，来当第一名吧。</p>'}`;
  const itemBoardHTML=item=>{const id=boardId(item),hit=boardCache.get(id);if(!id||!window.BeatAccount?.user)return'';return `<div class="item-leaderboard" id="item-leaderboard-${esc(id)}">${hit&&Date.now()-hit.at<60000?itemBoardRows(hit.board):'<p class="hint">加载排行榜中…</p>'}</div>`;};
  async function loadItemLeaderboard(item){
    const id=boardId(item),hit=boardCache.get(id);if(!id||!window.BeatAccount?.user||hit&&Date.now()-hit.at<60000||boardLoading.has(id))return;
    boardLoading.add(id);
    const board=await window.BeatAccount.getLeaderboard(id,'all').catch(()=>null);
    boardLoading.delete(id);
    if(board)boardCache.set(id,{at:Date.now(),board});
    const el=document.getElementById(`item-leaderboard-${id}`);if(el)el.innerHTML=itemBoardRows(board);
  }
  function finishGame(){const s=state.session;if(!s||s.ended)return;const played=Math.min(s.chart.duration,gameTime());s.ended=true;if(!s.demo)s.judge.update(s.chart.duration+.4);audio.stop();s.music?.dispose();cancelAnimationFrame(raf);lastResult={item:s.item,bpm:s.bpm,speed:s.speed,difficulty:s.difficulty,stats:s.judge.stats(),demo:s.demo};lastResult.stats._chart=s.chart;lastResult.stats._events=s.judge._events||[];lastResult.stats._duration=played;lastSubmit=Promise.resolve(null);if(!s.demo){state.history.unshift({id:Date.now().toString(36),itemId:s.item.id,title:s.item.title,cover:s.item.cover||s.item.id,lesson:s.item.lesson||null,bpm:s.bpm,difficulty:s.difficulty,speed:s.speed,score:lastResult.stats.score,duration:s.chart.duration,date:new Date().toISOString()});state.history=state.history.slice(0,30);saveStore('beatlab-history',state.history);lastSubmit=submitScore(lastResult);}state.page='result';render();window.scrollTo(0,0);}
  function syncFree(){if($('#metro-button')){$('#metro-button').innerHTML=icon(state.metro?'pause':'play');$('#metro-button').setAttribute('aria-pressed',state.metro);$('#metro-button').setAttribute('aria-label',state.metro?'关闭节拍器':'开启节拍器');}if($('#record-button')){$('#record-button').innerHTML=`<i class="record-dot"></i>${state.recording?'结束录制':'开始录制'}`;$('#record-button').classList.toggle('recording',state.recording);}if($('#replay-button')){$('#replay-button').disabled=!state.lastRecording||state.recording;$('#replay-button').innerHTML=icon(state.replaying?'pause':'play');}}
  async function toggleMetro(){if(!await enableAudio())return;state.metro=!state.metro;clearInterval(tickTimer);if(state.metro){let count=0;nextMetro=audio.now+.03;tickTimer=setInterval(()=>{while(nextMetro<audio.now+.1){audio.tick(Math.max(audio.now,nextMetro),count++%4===0);nextMetro+=60/state.bpm;}},25);}syncFree();}
  async function toggleRecording(){if(state.recording){stopRecording();return;}if(!state.input){toast('请先恢复输入');return;}if(!await enableAudio())return;stopReplay();state.record=[];state.recordStart=audio.now;state.recording=true;syncFree();recordingTimer=setInterval(()=>{if(!state.recording)return;const t=audio.now-state.recordStart;if($('#record-time'))$('#record-time').textContent=`正在录制 ${formatTime(t)} / 1:00 · ${state.record.length} 次击打`;if(t>=60)stopRecording();},100);}
  function stopRecording(){if(!state.recording)return;clearInterval(recordingTimer);state.recording=false;const duration=Math.min(60,Math.max(.1,audio.now-state.recordStart));if(state.record.length){state.lastRecording={notes:state.record.filter(n=>n.time<=60),duration};saveStore('beatlab-recording',state.lastRecording);toast('这一段节奏，已经保存');}else toast('这次还没有击打，再试一下吧');syncFree();if($('#record-time'))$('#record-time').textContent=state.lastRecording?`上次录音 ${formatTime(state.lastRecording.duration)} · ${state.lastRecording.notes.length} 次击打`:'最长 60 秒 · 自动保存在本机';}
  function stopReplay(){clearTimeout(replayTimer);if(state.replaying){audio.stop();state.replaying=false;}syncFree();}
  async function replay(){if(state.replaying){stopReplay();return;}if(!state.lastRecording)return;if(!await enableAudio())return;if(state.metro){clearInterval(tickTimer);state.metro=false;audio.stop();}state.replaying=true;const start=audio.now+.1;for(const n of state.lastRecording.notes)audio.hit(n.pad,n.velocity,start+n.time);syncFree();replayTimer=setTimeout(()=>{state.replaying=false;syncFree();},(state.lastRecording.duration+.3)*1000);}
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button'),point={x:e.clientX,y:e.clientY};
    // The second click of a double click lands on the dialog that the first one opened: ignore it there.
    const repeat=b&&b.closest('#dialog')&&dialogOpener&&performance.now()-dialogOpenedAt<400&&Math.hypot(point.x-dialogOpener.x,point.y-dialogOpener.y)<24;
    lastClick=point;
    if(!b||repeat)return;
    if(b.dataset.fullGuided){openGuidedTrack(b.dataset.fullGuided);return;}
    if(b.dataset.fullTrack){await openFullTrack(b.dataset.fullTrack);return;}
    if(b.dataset.librarySource){selectLibrarySource(b.dataset.librarySource);return;}
    if(b.dataset.hifiveFind){const song=allSongs.find(s=>s.id===b.dataset.hifiveFind);if(song)selectLibrarySource('hifive',song.title);return;}
    if(b.dataset.nav){navTo(b.dataset.nav);return;}
    if(b.dataset.leave){closeDialog();leaderboardFocus=b.dataset.focus||null;go(b.dataset.leave);return;}
    if(b.dataset.song){openItem(allSongs.find(s=>s.id===b.dataset.song));return;}
    if(b.dataset.lesson){const l=lessons.find(l=>l.id===b.dataset.lesson);openItem({...l,lesson:l.id,bars:4});return;}
    if(b.dataset.filter){state.filter=b.dataset.filter;if(b.classList.contains('playlist')||b.closest('.catalog-hero')||b.closest('.catalog-notice')){state.query='';state.artist='全部歌手';render();$('#catalog-count')?.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}else refreshCatalog();return;}
    if(b.dataset.favorite||b.dataset.pendingFavorite){const id=b.dataset.favorite||b.dataset.pendingFavorite;state.favorites=state.favorites.includes(id)?state.favorites.filter(x=>x!==id):[...state.favorites,id];saveStore('beatlab-favs',state.favorites);refreshCatalog();if(b.dataset.pendingFavorite){const saved=state.favorites.includes(id);b.classList.toggle('secondary',saved);b.innerHTML=`${icon('heart')}${saved?'已收藏 · 点击取消':'加入想练清单'}`;b.setAttribute('aria-pressed',saved);}else $(`[data-favorite="${id}"]`)?.focus({preventScroll:true});return;}
    if(b.dataset.difficulty){modalOptions.difficulty=b.dataset.difficulty;itemDialog();$(`#dialog [data-difficulty="${modalOptions.difficulty}"]`)?.focus();return;}
    if(b.dataset.speed){modalOptions.speed=Number(b.dataset.speed);itemDialog();$(`#dialog [data-speed="${modalOptions.speed}"]`)?.focus();return;}
    if(b.dataset.strength){state.strength=Number(b.dataset.strength);$$('[data-strength]').forEach(el=>{el.classList.toggle('active',Number(el.dataset.strength)===state.strength);el.setAttribute('aria-pressed',Number(el.dataset.strength)===state.strength);});return;}
    if(b.dataset.historyRetry){const r=state.history.find(r=>r.id===b.dataset.historyRetry);openItem(r.lesson?{...lessons.find(l=>l.id===r.itemId),lesson:r.lesson,bars:4}:String(r.itemId).startsWith('full-')?fullItem(String(r.itemId).slice(5)):songs.find(s=>s.id===r.itemId));return;}
    switch(b.dataset.action){
      case'close-dialog':closeDialog();break;
      case'try-example':openItem(songs[0]);break;
      case'device':deviceDialog();break;
      case'sound':if(await enableAudio()){audio.hit('snare',.5);toast('声音已启用，试着敲敲鼓面');}break;
      case'test-sound':if(await enableAudio()){const start=audio.now+.05;padInfo.forEach((p,i)=>audio.hit(p.id,.6,start+i*.22));$('#audio-status').textContent='已启用';}break;
      case'toggle-input':state.input=!state.input;if(!state.input){if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();if(state.recording)stopRecording();clearInterval(tickTimer);state.metro=false;stopReplay();audio.stop();}deviceDialog();$$('.connection-pill').filter(el=>el.dataset.action==='device').forEach(el=>{el.classList.toggle('off',!state.input);el.innerHTML=`<i class="dot"></i>${state.input?'键盘 / 触控体验':'输入已暂停'}`;});break;
      // The reminders before a playable item (see playPrompt). Going to sign in or to connect comes back to the
      // same item when that dialog is closed: signed in or connected it moves on, otherwise the reminder is there again.
      case'prompt-guest':closeDialog();openItem(dialogItem,true);break;
      case'prompt-keys':closeDialog();itemDialog();break;
      case'prompt-login':{const item=dialogItem;window.BeatAccount.open();afterClosing('account-dialog',()=>openItem(item));break;}
      case'prompt-device':{const item=dialogItem,asGuest=dialogGuest;window.BeatDrumInput.open();afterClosing('sensor-panel',()=>openItem(item,asGuest));break;}
      case'start-play':case'start-demo':b.disabled=true;await startGame(dialogItem,modalOptions,b.dataset.action==='start-demo');b.disabled=false;break;
      case'pause-game':pauseGame();break;
      case'restart-game':{const s=state.session;await startGame(s.item,{speed:s.speed,difficulty:s.difficulty},s.demo);break;}
      case'exit-game':if(state.session&&!state.session.paused)pauseGame();showDialog(`<div class="dialog-top"><h2 id="dialog-title">先离开这段节奏？</h2></div><p class="device-copy">未完成的演奏不保存成绩。你可以稍后再来。</p><div class="dialog-footer"><button class="btn secondary" data-action="keep-playing">继续演奏</button><button class="btn" data-leave="${state.session.item.lesson?'lessons':'library'}">返回${state.session.item.lesson?'关卡':'曲库'}</button></div>`);break;
      case'keep-playing':closeDialog();if(state.session?.paused)pauseGame();break;
      case'result-retry':await startGame(lastResult.item,{speed:lastResult.speed,difficulty:lastResult.difficulty},false);break;
      case'result-slow':await startGame(lastResult.item,{speed:lastResult.item.fullTrack?(lastResult.speed>1?1:.75):Math.max(.5,lastResult.speed*.75),difficulty:lastResult.difficulty},false);break;
      case'result-demo':await startGame(lastResult.item,{speed:lastResult.speed,difficulty:lastResult.difficulty},true);break;
      case'metronome':await toggleMetro();break;
      case'record':await toggleRecording();break;
      case'replay':await replay();break;
      case'reset-search':state.query='';state.filter='全部';state.artist='全部歌手';render();break;
      case'clear-history':showDialog(`<div class="dialog-top"><h2 id="dialog-title">${window.BeatAccount?.user?'清空这个账号的演奏记录？':'清空本机演奏记录？'}</h2></div><p class="device-copy">${window.BeatAccount?.user?'云端保存的演奏记录也会清空。':''}收藏和自由演奏录音会保留。</p><div class="dialog-footer"><button class="btn secondary" data-action="close-dialog">保留记录</button><button class="btn" data-action="confirm-clear">清空记录</button></div>`);break;
      case'confirm-clear':state.history=[];window.BeatAccount?.dataCleared?.('beatlab-history');saveStore('beatlab-history',[]);closeDialog();render();break;
    }
  });
  document.addEventListener('pointerdown',e=>{const b=e.target.closest('[data-pad]');if(!b||$('#dialog').open)return;e.preventDefault();const v=e.pointerType==='pen'&&e.pressure>0?e.pressure:(e.shiftKey?1:state.strength);hitPad(b.dataset.pad,v,e.timeStamp);});
  document.addEventListener('click',e=>{const b=e.target.closest('[data-pad]');if(b&&e.detail===0&&!$('#dialog').open)hitPad(b.dataset.pad,state.strength);});
  // Sliders and dropdowns have no use for the drum keys, so they still play after one was used
  // (in a dropdown the key would otherwise jump to another song by type-ahead). Text fields are left alone.
  // The physical key is what counts (e.code), so an input method or another layout does not get in the way.
  const typingTarget=el=>el.tagName==='TEXTAREA'||(el.tagName==='INPUT'&&el.type!=='range');
  document.addEventListener('keydown',e=>{if(e.ctrlKey||e.metaKey||e.altKey||$('#dialog').open||typingTarget(e.target))return;const p=padInfo.find(p=>e.code===`Key${p.key}`)||padInfo.find(p=>p.key.toLowerCase()===String(e.key).toLowerCase());if(p&&['game','free'].includes(state.page)){e.preventDefault();if(!e.repeat)hitPad(p.id,e.shiftKey?1:state.strength,e.timeStamp);}if(!e.repeat&&e.code==='Space'&&state.page==='game'&&e.target.tagName!=='SELECT'){e.preventDefault();pauseGame();}});
  document.addEventListener('input',e=>{if(e.target.id==='song-search'){state.query=e.target.value;refreshCatalog();}if(['volume','modal-volume'].includes(e.target.id)){state.volume=Number(e.target.value)/100;audio.setVolume(state.volume);const out=$(`#${e.target.id}-label`);if(out)out.textContent=`${Math.round(state.volume*100)}%`;}if(e.target.id==='bpm'){state.bpm=Number(e.target.value);$('#bpm-label').textContent=`${state.bpm} BPM`;}if(e.target.id==='game-music-volume'){state.musicVolume=Number(e.target.value)/100;state.session?.music?.setVolume(state.musicVolume);$('#game-music-volume-label').textContent=`${Math.round(state.musicVolume*100)}%`;}});
  document.addEventListener('change',e=>{if(e.target.id==='artist-filter'){state.artist=e.target.value;refreshCatalog();}if(e.target.id==='catalog-sort'){state.sort=e.target.value;refreshCatalog();}if(e.target.id==='kit-select'){state.kit=e.target.value;audio.setKit(state.kit);toast(state.kit==='studio'?'已切换原声鼓组':'已切换电子鼓组');}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){window.BeatFullTracks?.pause();if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();if(state.recording)stopRecording();stopReplay();clearInterval(tickTimer);state.metro=false;audio.stop();syncFree();}});
  $('#dialog').addEventListener('close',()=>$$('iframe',$('#dialog')).forEach(el=>el.remove()));
  $('#dialog').addEventListener('click',e=>{if(e.target===$('#dialog')&&performance.now()-dialogOpenedAt>400)closeDialog();});
  window.addEventListener('resize',resizeCanvas);
  // Integration seam only. Production input requires protocol/time calibration.
  // pads / matRows: the eight pads in lane order and how they sit on the mat (rows of lane numbers).
  // receiveHit: `pad` is one of the eight ids ('tom' is still taken as the mid tom); `at` is the time
  // of the hit on the performance.now() clock (default: now); `silent` skips the page's own drum sound.
  // pause() stops a running play-along, e.g. when the drum disconnects.
  // boardItems: the songs that have a leaderboard, [{id, title}], for the circle boards in account.js.
  window.BeatLab={openLeaderboard,pads:padInfo.map(p=>({id:p.id,name:p.name,short:p.short,color:p.color})),matRows:MAT_ROWS.map(row=>[...row]),boardItems:boardItems.map(item=>({...item})),receiveHit:({pad,velocity=.7,at,silent=false})=>{const id=padId(pad);if(padInfo.some(p=>p.id===id))return hitPad(id,Math.max(.05,Math.min(1,velocity)),Number.isFinite(at)?at:undefined,silent===true);},pause:()=>{if(state.page==='game'&&state.session&&!state.session.paused)pauseGame();},getState:()=>({page:state.page,input:state.input,audioReady:audio.ready,drumSamples:audio.sampleState.loaded.length,recording:state.recording,replaying:state.replaying,historyCount:state.history.length,librarySource:state.librarySource,fullTrackCount:(window.BeatFullTrackCatalog||[]).length,fullTrack:window.BeatFullTracks?.getState(),catalogCount:allSongs.length,readyCount:songs.length,previewCount:catalogCounts().preview,guidedTrackCount:(window.BeatFullTrackCatalog||[]).filter(t=>fullItem(t.id)).length,session:state.session?{demo:state.session.demo,paused:state.session.paused,time:gameTime(),stats:state.session.judge.stats(),duration:state.session.chart.duration,targets:state.session.chart.notes.length,item:state.session.item.id,speed:state.session.speed,music:state.session.music?{graph:state.session.music.graph,position:state.session.music.element.currentTime,rate:state.session.music.rate,waiting:state.session.music.waiting}:null}:null})};
  // Sign-in, sign-out, or records arriving from the account: the three records now come from other keys.
  // A running play-along is left alone (its result is saved under the keys in force when it ends), and on the
  // free-play page only the recording controls are refreshed, so the music keeps playing.
  window.BeatAccount?.onChange(reason=>{if(reason==='profile')boardCache.clear();if(!['session','data'].includes(reason))return;state.favorites=readStore('beatlab-favs',[]);state.history=readStore('beatlab-history',[]);state.lastRecording=readRecording();if(state.page==='game')return;if(state.page==='leaderboard'&&reason==='data')return;if(state.page==='free'){stopReplay();if(!state.recording&&$('#record-time'))$('#record-time').textContent=state.lastRecording?`上次录音 ${formatTime(state.lastRecording.duration)} · ${state.lastRecording.notes.length} 次击打`:'最长 60 秒 · 自动保存在本机';return;}render();});
  render();
})();
