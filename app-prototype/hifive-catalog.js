/* HIFIVE song browser. Only metadata is cached; credentials stay on the local server. */
(() => {
  'use strict';
  const API = 'http://127.0.0.1:8766';
  const PAGE_SIZE = 20;
  const cache = new Map();
  const requests = new Set();
  const covers = ['moon', 'city', 'sunset', 'blue', 'neon', 'pulse'];
  const state = { initialized:false, channels:[], channel:'', sheets:[], sheetTotal:0, sheetPage:1,
    mode:'sheets', selectedSheet:null, songs:[], songTotal:0, songPage:1, query:'',
    busy:false, error:'', loading:'', retry:null };
  let root = null, generation = 0, queue = Promise.resolve(), lastRequest = 0;
  let preview = null, previewSerial = 0, returnFocus = null, returnSongId = null;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const alive = token => root && generation === token;
  const cancelled = () => new DOMException('已离开曲库', 'AbortError');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${({search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',music:'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0',arrow:'M4 12h15M14 7l5 5-5 5',back:'M20 12H5M10 7l-5 5 5 5',close:'m6 6 12 12M18 6 6 18',refresh:'M4 9a8 8 0 1 1 0 7M4 3v6h6'})[name] || ''}"/></svg>`;
  const recordList = data => Array.isArray(data) ? data : Array.isArray(data?.record) ? data.record : [];
  const total = (data, records) => Math.max(records.length, Number(data?.meta?.totalCount ?? data?.totalCount) || records.length);
  function artists(value) {
    if (typeof value === 'string') return value;
    return (Array.isArray(value) ? value : value ? [value] : []).map(a => typeof a === 'string' ? a : a.name || a.artistName || '').filter(Boolean).join(' / ') || '歌手信息未提供';
  }
  function normalizeSongs(data) {
    return recordList(data).filter(s => s.musicId !== undefined && s.musicId !== null).map(s => ({
      id:String(s.musicId), title:String(s.musicName || '未命名歌曲'), artist:artists(s.artist), duration:Number(s.duration) || 0
    }));
  }
  function message(error) {
    if (error.name === 'TimeoutError') return '曲库响应较慢，请稍后重试。';
    if (error.name === 'AbortError') return '请求已取消，可以重新尝试。';
    return error.userMessage || '曲库服务暂时未连接，请确认本机音乐服务已启动，再重试。';
  }
  function failure(text) { const error = new Error(text); error.userMessage = text; return error; }
  async function fetchJSON(path, options, token) {
    if (!alive(token)) throw cancelled();
    const controller = new AbortController();
    requests.add(controller);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 25000);
    try {
      const response = await fetch(API + path, {...options, signal:controller.signal, cache:'no-store'});
      const payload = await response.json();
      if (!alive(token)) throw cancelled();
      if (!response.ok) {
        if (response.status === 429) throw failure('请求较频繁或今日试用次数已用完，请稍后再试。');
        if (response.status === 502) throw failure('音乐服务暂时没有响应，请稍后再试。');
        throw failure(payload.error || '曲库请求未完成，请重试。');
      }
      return payload;
    } catch (error) {
      if (timedOut) { const timeout = new Error('timeout'); timeout.name = 'TimeoutError'; throw timeout; }
      throw error;
    } finally { clearTimeout(timer); requests.delete(controller); }
  }
  function call(action, params, token, force = false) {
    const key = JSON.stringify([action, params]);
    if (action !== 'TrafficTrial' && !force && cache.has(key)) return Promise.resolve(cache.get(key));
    const task = queue.catch(() => {}).then(async () => {
      if (!alive(token)) throw cancelled();
      await wait(Math.max(0, 1100 - (performance.now() - lastRequest)));
      if (!alive(token)) throw cancelled();
      lastRequest = performance.now();
      const result = await fetchJSON('/api/call', {method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action, params, version:'V4.2.0'})}, token);
      const upstream = result.upstream;
      if (![10200, 200].includes(Number(upstream?.code))) {
        if (Number(upstream?.code) === 422) throw failure('这首歌暂未开放试听，请选择其他曲目。');
        throw failure(upstream?.msg || upstream?.message || '音乐服务暂未提供这项内容。');
      }
      if (action !== 'TrafficTrial') cache.set(key, upstream.data);
      return upstream.data;
    });
    queue = task.catch(() => {});
    return task;
  }
  async function run(task, loading, remember = true) {
    if (!root || state.busy) return;
    const token = generation;
    state.busy = true; state.error = ''; state.loading = loading;
    if (remember) state.retry = () => run(task, loading);
    render();
    try { await task(token); }
    catch (error) { if (alive(token)) state.error = message(error); }
    finally { if (alive(token)) { state.busy = false; state.loading = ''; render(); } }
  }
  async function ensureService(token) {
    const status = await fetchJSON('/api/status', {}, token);
    if (!status.configured) throw failure('本机音乐服务尚未配置账号，请完成配置后重试。');
  }
  async function loadSheets(token, page = 1, force = false) {
    const data = await call('ChannelSheet', {GroupId:state.channel, Page:page, PageSize:PAGE_SIZE}, token, force);
    if (!alive(token)) return;
    state.sheets = recordList(data).filter(s => s.sheetId !== undefined && s.sheetId !== null).map(s => ({
      id:String(s.sheetId), title:String(s.sheetName || '未命名歌单'), count:Math.max(0, Number(s.musicTotal) || 0)
    }));
    state.sheetTotal = total(data, state.sheets); state.sheetPage = page; state.mode = 'sheets'; state.initialized = true;
  }
  async function initialize(token, force = false) {
    await ensureService(token);
    const data = await call('Channel', {}, token, force);
    if (!alive(token)) return;
    state.channels = recordList(data).filter(c => c.groupId !== undefined && c.groupId !== null)
      .map(c => ({id:String(c.groupId), title:String(c.groupName || '未命名电台')}));
    if (!state.channels.some(c => c.id === state.channel)) state.channel = state.channels[0]?.id || '';
    if (state.channel) await loadSheets(token, 1, force);
    else { state.sheets = []; state.sheetTotal = 0; state.mode = 'sheets'; state.initialized = true; }
  }
  async function loadSongs(token, page = 1, force = false) {
    const searching = state.mode === 'search';
    const data = await call(searching ? 'SearchMusic' : 'SheetMusic', searching ?
      {Keyword:state.query.trim(), Page:page, PageSize:PAGE_SIZE} :
      {SheetId:state.selectedSheet.id, Page:page, PageSize:PAGE_SIZE}, token, force);
    if (!alive(token)) return;
    state.songs = normalizeSongs(data); state.songTotal = total(data, state.songs); state.songPage = page;
  }
  function search(query) {
    if (state.busy || !query.trim()) return;
    state.query = query.trim().slice(0, 160); state.mode = 'search'; state.songs = []; state.songTotal = 0; state.songPage = 1;
    run(token => loadSongs(token), '正在寻找匹配的歌曲…');
  }
  function pageControls(page, count, kind) {
    const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
    if (pages < 2) return '';
    return `<nav class="hf-pagination" aria-label="${kind === 'sheets' ? '歌单' : '歌曲'}分页"><button class="btn secondary" data-hf-page="${page - 1}" ${page === 1 || state.busy ? 'disabled' : ''}>上一页</button><span>第 ${page} / ${pages} 页</span><button class="btn secondary" data-hf-page="${page + 1}" ${page >= pages || state.busy ? 'disabled' : ''}>下一页</button></nav>`;
  }
  function sheetsHTML() {
    if (!state.sheets.length) return `<div class="hf-empty">${icon('music')}<h3>${state.channels.length ? '这个电台还没有歌单' : '暂时没有可浏览的歌单'}</h3><p>可以搜索歌名、歌手，或稍后刷新曲库。</p></div>`;
    return `<div class="hf-sheets">${state.sheets.map((sheet, index) => `<button class="hf-sheet" data-hf-sheet="${index}" ${state.busy ? 'disabled' : ''}><span class="hf-sheet-cover"><img src="assets/cover-${covers[index % covers.length]}.svg" alt="" width="160" height="160"><span>${icon('music')}</span></span><strong>${esc(sheet.title)}</strong><small>${sheet.count} 首歌曲</small><span class="hf-sheet-action">查看歌单 ${icon('arrow')}</span></button>`).join('')}</div>${pageControls(state.sheetPage, state.sheetTotal, 'sheets')}`;
  }
  function songsHTML() {
    if (!state.songs.length) return `<div class="hf-empty">${icon('search')}<h3>${state.mode === 'search' ? '暂时没有找到这首歌' : '这个歌单暂时没有可选歌曲'}</h3><p>${state.mode === 'search' ? '试试其他歌名或歌手。当前搜索范围是这个账号开放的曲库。' : '当前账号返回的歌单内容为空，可以返回浏览其他歌单。'}</p><button class="btn secondary" data-hf-action="browse" ${state.busy ? 'disabled' : ''}>浏览歌单</button></div>`;
    return `<div class="hf-song-list">${state.songs.map((song, index) => `<article class="hf-song-row"><span class="hf-number">${String((state.songPage - 1) * PAGE_SIZE + index + 1).padStart(2, '0')}</span><button class="hf-song-title" data-hf-song="${index}" ${state.busy ? 'disabled' : ''}><span class="hf-song-art">${icon('music')}</span><span><strong>${esc(song.title)}</strong><small>${esc(song.artist)}</small></span></button><span class="hf-duration">${song.duration ? `${Math.floor(song.duration / 60)}:${String(Math.floor(song.duration % 60)).padStart(2,'0')}` : '—'}</span><button class="btn secondary" data-hf-song="${index}" ${state.busy ? 'disabled' : ''}>选择试听</button></article>`).join('')}</div>${pageControls(state.songPage, state.songTotal, 'songs')}`;
  }
  function render() {
    if (!root) return;
    const sheetsMode = state.mode === 'sheets';
    const title = sheetsMode ? '发现歌单' : state.mode === 'search' ? `“${state.query}”的搜索结果` : state.selectedSheet?.title || '歌单歌曲';
    const hasRecords = (sheetsMode ? state.sheets : state.songs).length > 0;
    const resultsHTML = state.error && !hasRecords ? '' : state.busy && !hasRecords ?
      '<div class="hf-loading-space" aria-hidden="true"></div>' : sheetsMode ? sheetsHTML() : songsHTML();
    root.innerHTML = `<section class="hf-catalog" aria-label="HIFIVE 在线曲库" aria-busy="${state.busy}"><div class="hf-toolbar"><form id="hf-search-form" class="hf-search"><label for="hf-search" class="sr-only">搜索 HIFIVE 歌曲或歌手</label>${icon('search')}<input id="hf-search" name="query" type="search" maxlength="160" placeholder="搜索歌名、歌手" value="${esc(state.query)}" required ${state.busy ? 'disabled' : ''}><button type="submit" class="btn" ${state.busy ? 'disabled' : ''}>搜索</button></form><button class="hf-refresh" data-hf-action="refresh" ${state.busy ? 'disabled' : ''}>${icon('refresh')}刷新曲库</button></div><div class="hf-intro"><span class="hf-provider">HIFIVE</span><p>来自在线曲库的实时内容。选中歌曲可试听约 15 秒，整曲跟练暂未开放。</p></div><div class="hf-section-head"><div>${!sheetsMode ? `<button class="hf-back" data-hf-action="browse" ${state.busy ? 'disabled' : ''}>${icon('back')}歌单</button>` : ''}<h2>${esc(title)} <span>${sheetsMode ? state.sheetTotal : state.songTotal}${sheetsMode ? ' 个' : ' 首'}</span></h2></div>${sheetsMode && state.channels.length ? `<label class="hf-channel"><span>电台</span><select id="hf-channel" ${state.busy ? 'disabled' : ''}>${state.channels.map((c, i) => `<option value="${i}" ${c.id === state.channel ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select></label>` : ''}</div><div class="hf-status" role="status" aria-live="polite">${state.busy ? `<span class="hf-loading-dot"></span>${esc(state.loading)}` : ''}</div>${state.error ? `<div class="hf-error" role="alert"><div><strong>这次没有加载成功</strong><p>${esc(state.error)}</p></div><button class="btn secondary" data-hf-action="retry">重试</button></div>` : ''}<div class="hf-results">${resultsHTML}</div><p class="hf-footnote">歌单与歌曲由当前账号的曲库权限决定。封面是 JQTempo 原创插画。</p></section>`;
    restoreCatalogFocus();
  }
  function stopPreviewAudio() {
    const audio = preview?.querySelector('audio');
    if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  }
  function restoreCatalogFocus() {
    if (preview || !root || state.busy || returnSongId === null) return;
    const index = state.songs.findIndex(song => song.id === returnSongId);
    const button = index >= 0 ? root.querySelector(`[data-hf-song="${index}"]`) : null;
    if (button) button.focus({preventScroll:true});
    else if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
    returnFocus = null; returnSongId = null;
  }
  function closePreview() {
    previewSerial++; stopPreviewAudio();
    if (preview) { preview.close(); preview.remove(); preview = null; }
    restoreCatalogFocus();
  }
  function previewBody(song, body) {
    if (!preview) return;
    const active = document.activeElement;
    const hadFocus = preview.contains(active);
    const focusSelectors = active?.matches('[data-hf-preview-retry]') ? ['[data-hf-preview-retry]', 'audio', '[data-hf-close]'] :
      active?.tagName === 'AUDIO' ? ['audio', '[data-hf-close]'] : ['[data-hf-close]'];
    preview.innerHTML = `<div class="hf-dialog-body"><div class="dialog-top"><h2 id="hf-dialog-title">歌曲试听</h2><button class="icon-btn" data-hf-close aria-label="关闭试听">${icon('close')}</button></div><div class="hf-preview-song"><span class="hf-preview-art">${icon('music')}</span><div><span class="hf-provider">HIFIVE · 约 15 秒</span><h3>${esc(song.title)}</h3><p>${esc(song.artist)}</p></div></div><div class="hf-preview-content">${body}</div><p class="hf-preview-note">此处用于选曲试听，尚未提供这首歌的整曲音源和跟练鼓谱。</p></div>`;
    if (hadFocus) focusSelectors.map(selector => preview.querySelector(selector)).find(Boolean)?.focus({preventScroll:true});
  }
  function loadPreview(song) {
    const serial = previewSerial;
    run(async token => {
      previewBody(song, '<p class="hf-player-message" role="status">正在准备试听…</p>');
      try {
        const data = await call('TrafficTrial', {MusicId:song.id}, token);
        if (!alive(token) || !preview || serial !== previewSerial) return;
        let url;
        try { url = new URL(data?.fileUrl); } catch { throw failure('这首歌还没有可用的试听地址。'); }
        let expires = Number(data?.expires) || 0;
        if (expires > 0 && expires < 1e12) expires *= 1000;
        if (url.protocol !== 'https:') throw failure('这首歌还没有可用的试听地址。');
        if (expires && expires <= Date.now()) throw failure('试听链接已过期，请重新获取。');
        previewBody(song, '<audio class="hf-audio" controls preload="none" aria-label="歌曲试听播放器"></audio><p class="hf-player-message" role="status">点击播放器开始试听。</p>');
        const audio = preview.querySelector('audio');
        audio.src = url.href;
        const setMessage = text => { if (preview && serial === previewSerial) preview.querySelector('.hf-player-message').textContent = text; };
        audio.addEventListener('play', () => {
          if (expires && Date.now() >= expires) { audio.pause(); setMessage('试听链接已过期，请关闭后重新选择歌曲。'); return; }
          setMessage('正在播放试听片段。');
        });
        audio.addEventListener('ended', () => setMessage('试听结束，可以继续挑选下一首。'));
        audio.addEventListener('error', () => { if (audio.getAttribute('src')) setMessage('音频未能播放，请关闭后重新选择歌曲。'); });
      } catch (error) {
        if (alive(token) && preview && serial === previewSerial) {
          previewBody(song, `<div class="hf-preview-error" role="alert"><p>${esc(message(error))}</p><button class="btn secondary" data-hf-preview-retry>重新获取试听</button></div>`);
        }
      }
    }, '正在准备歌曲试听…', false);
  }
  function openPreview(song, button) {
    if (state.busy) return;
    closePreview(); returnFocus = button; returnSongId = song.id;
    preview = document.createElement('dialog'); preview.className = 'hf-dialog'; preview.setAttribute('aria-labelledby', 'hf-dialog-title');
    document.body.append(preview);
    previewBody(song, '<p class="hf-player-message" role="status">正在准备试听…</p>');
    preview.addEventListener('click', event => {
      if (event.target === preview || event.target.closest('[data-hf-close]')) closePreview();
      else if (event.target.closest('[data-hf-preview-retry]')) loadPreview(song);
    });
    preview.addEventListener('cancel', event => { event.preventDefault(); closePreview(); });
    preview.showModal(); loadPreview(song);
  }
  function browse() {
    if (!state.initialized) { run(token => initialize(token), '正在加载在线歌单…'); return; }
    state.mode = 'sheets'; state.error = ''; render();
  }
  function onClick(event) {
    const button = event.target.closest('button');
    if (!button || !root?.contains(button) || button.disabled || state.busy) return;
    if (button.dataset.hfSheet !== undefined) {
      const sheet = state.sheets[Number(button.dataset.hfSheet)];
      if (!sheet) return;
      state.selectedSheet = sheet; state.mode = 'songs'; state.songs = []; state.songTotal = 0; state.songPage = 1;
      run(token => loadSongs(token), '正在加载歌单里的歌曲…');
    } else if (button.dataset.hfSong !== undefined) {
      const song = state.songs[Number(button.dataset.hfSong)]; if (song) openPreview(song, button);
    } else if (button.dataset.hfPage !== undefined) {
      const page = Number(button.dataset.hfPage);
      if (Number.isInteger(page) && page > 0) run(token => state.mode === 'sheets' ? loadSheets(token, page) : loadSongs(token, page), '正在加载下一页…');
    } else if (button.dataset.hfAction === 'browse') browse();
    else if (button.dataset.hfAction === 'retry') state.retry?.();
    else if (button.dataset.hfAction === 'refresh') {
      if (state.mode === 'sheets') run(token => initialize(token, true), '正在更新在线歌单…');
      else run(token => loadSongs(token, state.songPage, true), '正在更新歌曲列表…');
    }
  }
  function onSubmit(event) {
    if (event.target.id !== 'hf-search-form') return;
    event.preventDefault(); search(new FormData(event.target).get('query') || '');
  }
  function onChange(event) {
    if (event.target.id !== 'hf-channel' || state.busy) return;
    const channel = state.channels[Number(event.target.value)]; if (!channel) return;
    state.channel = channel.id; state.sheets = []; state.sheetTotal = 0;
    run(token => loadSheets(token), '正在加载这个电台的歌单…');
  }
  function onVisibility() { if (document.hidden) preview?.querySelector('audio')?.pause(); }
  function onPageHide() { closePreview(); }
  function unmount() {
    if (root && state.busy && state.loading !== '正在准备歌曲试听…') state.error = '上次加载已暂停，点击重试继续。';
    generation++;
    for (const controller of requests) controller.abort();
    requests.clear();
    closePreview();
    returnFocus = null; returnSongId = null;
    if (root) { root.removeEventListener('click', onClick); root.removeEventListener('submit', onSubmit); root.removeEventListener('change', onChange); }
    document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', onPageHide);
    root = null; state.busy = false; state.loading = '';
  }
  function mount(container, options = {}) {
    unmount();
    if (!(container instanceof HTMLElement)) return;
    root = container;
    root.addEventListener('click', onClick); root.addEventListener('submit', onSubmit); root.addEventListener('change', onChange);
    document.addEventListener('visibilitychange', onVisibility); window.addEventListener('pagehide', onPageHide);
    render();
    if (typeof options.query === 'string' && options.query.trim()) search(options.query);
    else if (!state.initialized && state.mode === 'sheets') run(token => initialize(token), '正在加载在线歌单…');
  }
  window.BeatHifive = {mount, unmount};
})();
