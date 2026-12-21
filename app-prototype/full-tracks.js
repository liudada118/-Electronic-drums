/* Complete, openly licensed songs: library cards and the free play-along player. */
(() => {
  'use strict';
  let root = null, player = null, options = {}, currentTrack = null;
  let generation = 0, operation = 0, volume = .45, starting = false, dragging = false, mountedAt = 0, releaseTimer = 0;
  let cancelled = false, volumeBefore = volume;
  let status = '选择一首歌，开始自由跟打。', failed = false;
  const listeners = [];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const tracks = () => (Array.isArray(window.BeatFullTrackCatalog) ? window.BeatFullTrackCatalog : [])
    .filter(track => typeof track.id === 'string' && /^assets\/music\/[a-z0-9-]+\.mp3$/.test(track.src));
  const time = value => { const t = Math.max(0, Math.floor(Number(value) || 0)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const art = track => `assets/cover-${['city','sunset','moon','blue','neon','pulse'].includes(track.cover) ? track.cover : 'city'}.svg`;
  // A song has falling drum cues when a chart for it is loaded (see full-track-charts.js).
  const guided = track => !!(window.BeatFullTrackCharts && window.BeatFullTrackCharts[track.id] && window.BeatSyncPlayer);
  function external(value) { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; } }
  function credits(track) {
    // Not licensed, only for trying inside the team: say so, and say what was done to the recording.
    if (track.internal) return `<span>“${esc(track.title)}” ${esc(track.artist)}</span><span>${esc(track.notice || '内部演示 · 不得对外分发')}</span>${track.processing ? `<span>${esc(track.processing)}</span>` : ''}`;
    const source = external(track.sourceUrl), license = external(track.licenseUrl);
    const name = track.licenseName || track.license || '开放许可';
    return `<span>“${esc(track.title)}” ${esc(track.artist)}${track.creditSite ? ` (${esc(track.creditSite)})` : ''}</span>${license ? `<a href="${esc(license)}" target="_blank" rel="noopener noreferrer" aria-label="Licensed under ${esc(name)}（许可说明，新标签页打开）">Licensed under ${esc(name)}</a>` : `<span>${esc(name)}</span>`}${source ? `<a href="${esc(source)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(track.title)} 作品来源（新标签页打开）">作品来源</a>` : ''}<span>音频文件未改动</span>`;
  }
  // The search of the library (app.js keeps what was typed, state.query, the same field as 原创跟练's): a song matches
  // when its title, artist or style holds it.
  const matches = (track, query) => { const q = String(query || '').trim().toLowerCase(); return !q || `${track.title} ${track.artist} ${track.genre || ''}`.toLowerCase().includes(q); };
  const SEARCH_ICON = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0"/></svg>';
  const emptyText = query => `没有找到「${String(query || '').trim()}」，换个曲名或歌手试试`;
  function libraryHTML(query = '') {
    const items = tracks(), shown = items.filter(track => matches(track, query)).length;
    return `<div class="page-heading"><div><div class="eyebrow catalog-eyebrow">FULL SONGS / FREE PLAY</div><h1>这一首，从头敲到尾。</h1><p>完整音乐配上你的鼓声。选一首，看着鼓点提示跟着敲。</p></div>${items.length ? `<label class="search">${SEARCH_ICON}<input id="song-search" type="search" aria-label="搜索曲名或歌手" placeholder="搜索曲名或歌手" value="${esc(query)}"></label>` : ''}</div><div class="ft-library-intro"><span>免费整曲</span><p>无需账号，播放完整歌曲。鼓点方块落到判定线时敲对应的鼓，结束后查看命中情况；也可以不看提示自由跟打。</p></div><div class="ft-track-grid">${items.map(track => `<article class="ft-track-card" data-ft-id="${esc(track.id)}"${matches(track, query) ? '' : ' hidden'}><span class="cover-wrap ft-cover-wrap"${track.internal ? '' : ` data-cover-id="full-${esc(track.id)}"`}><img class="ft-cover" src="${art(track)}" alt="" width="240" height="180"></span><div class="ft-track-copy"><span class="ft-genre">${esc(track.genre || '完整音乐')}</span><h2>${esc(track.title)}</h2><p class="ft-artist">${esc(track.artist)}</p><p class="ft-description">${esc(track.description || '听着音乐，自由加入你的鼓点。')}</p><div class="ft-track-meta"><span>${time(track.duration)} · 完整版</span><span>${esc(track.bpm)} BPM</span>${guided(track) ? '<span>基础 / 进阶鼓点</span>' : ''}</div><div class="ft-actions">${guided(track) ? `<button class="btn" data-full-guided="${esc(track.id)}" aria-label="看鼓点跟着打：${esc(track.title)}">看鼓点跟着打 <span aria-hidden="true">→</span></button><button class="btn secondary" data-full-track="${esc(track.id)}" aria-label="自由跟打：${esc(track.title)}">自由跟打</button>` : `<button class="btn" data-full-track="${esc(track.id)}" aria-label="自由跟打：${esc(track.title)}">自由跟打 <span aria-hidden="true">→</span></button>`}</div><div class="ft-credits">${credits(track)}</div></div></article>`).join('')}</div><div class="empty ft-empty"${items.length && !shown ? '' : ' hidden'}><h3>${esc(emptyText(query))}</h3><button class="btn secondary" data-action="reset-search">查看全部歌曲</button></div>${items.length ? `<p class="ft-library-note">${items.some(track => track.internal) ? '标有“内部演示”的歌曲未获版权方授权，只供团队内部体验，不得对外分发；其余' : ''}歌曲依照所标注的开放许可使用，署名和许可链接随歌曲保留。鼓点提示由 JQTempo 按录音的拍子编配，用于练习，不是原曲的官方鼓谱。自由跟打不评分。</p>` : '<p class="ft-library-note">完整歌曲正在准备中。</p>'}`;
  }
  const find = selector => root?.querySelector(selector);
  function listen(target, event, callback) { target.addEventListener(event, callback); listeners.push(() => target.removeEventListener(event, callback)); }
  function duration() { return Number.isFinite(player?.duration) && player.duration > 0 ? player.duration : Number(currentTrack?.duration) || 0; }
  function active(token, serial, audio) { return root && generation === token && operation === serial && player === audio; }
  function setText(element, value) { if (element && element.textContent !== value) element.textContent = value; }
  function setAttr(element, name, value) { if (element.getAttribute(name) !== value) element.setAttribute(name, value); }
  function sync() {
    if (!root || !player) return;
    const playing = !player.paused && !player.ended;
    const button = find('[data-ft-action="toggle"]'), progress = find('#ft-progress');
    setText(button, starting ? '正在开始…' : playing ? '暂停音乐' : player.ended ? '重新播放' : failed ? '重试播放' : '播放音乐');
    // Not `disabled`: that drops keyboard focus from the button. A click while starting cancels the start.
    setAttr(button, 'aria-busy', String(starting));
    setText(find('#ft-player-status'), status);
    find('#ft-player-status').classList.toggle('is-error', failed);
    setText(find('#ft-duration'), time(duration()));
    progress.max = String(duration() || 1);
    if (!dragging) {
      setText(find('#ft-current-time'), time(player.currentTime));
      progress.value = String(player.currentTime || 0);
    }
    const ready = Number.isFinite(player.duration) && player.duration > 0;
    const seekable = ready && player.seekable.length > 0 && player.seekable.end(player.seekable.length - 1) >= player.duration - 1;
    progress.disabled = !seekable;
    progress.title = ready && !seekable ? '当前预览服务不支持跳转进度，请用 serve.py 启动预览' : '';
    setAttr(progress, 'aria-valuetext', `${time(dragging ? progress.value : player.currentTime)} / ${time(duration())}`);
  }
  function stopElement() {
    if (!player) return;
    for (const remove of listeners.splice(0)) remove();
    player.pause(); player.removeAttribute('src'); player.load(); player.remove(); player = null;
  }
  function build(track) {
    operation++; starting = false; dragging = false; failed = false;
    stopElement(); currentTrack = track;
    status = '点击播放音乐，用鼓面或键盘 A S D F · H J K L 自由跟打。';
    // Rebuilding the markup would drop keyboard focus to the page; put it back on the same control.
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    const focusSelector = focused ? (focused.id ? `#${focused.id}` : focused.dataset.ftAction ? `[data-ft-action="${focused.dataset.ftAction}"]` : '') : '';
    root.innerHTML = `<div class="ft-player"><div class="ft-player-heading"><div><span class="ft-kicker">完整音乐 · 自由跟打</span><h2>${esc(track.title)}</h2></div><label class="ft-select"><span class="sr-only">切换完整歌曲</span><select id="ft-track-select">${tracks().map(item => `<option value="${esc(item.id)}" ${item.id === track.id ? 'selected' : ''}>${esc(item.title)} · ${esc(item.bpm)} BPM</option>`).join('')}</select></label></div><div class="ft-player-main"><div class="ft-transport"><button class="btn" data-ft-action="toggle">播放音乐</button><button class="btn secondary" data-ft-action="restart" aria-label="音乐从头开始">从头</button></div><div class="ft-timeline"><label for="ft-progress" class="sr-only">音乐进度</label><input type="range" id="ft-progress" min="0" max="${Number(track.duration) || 1}" step="1" value="0" disabled><div class="ft-times"><span id="ft-current-time">0:00</span><span>完整歌曲 <span id="ft-duration">${time(track.duration)}</span></span></div></div><div class="ft-volume"><div><label for="ft-music-volume">音乐音量</label><span id="ft-music-volume-value">${Math.round(volume * 100)}%</span></div><input type="range" id="ft-music-volume" min="0" max="100" value="${Math.round(volume * 100)}"></div></div><p id="ft-player-status" class="ft-player-status" role="status" aria-live="polite">${status}</p><div class="ft-player-bottom"><div class="ft-credits">${credits(track)}</div>${guided(track) ? `<button class="small-link ft-guided-link" data-full-guided="${esc(track.id)}">不知道怎么打？看鼓点提示 <span aria-hidden="true">→</span></button>` : '<span>自由跟打，不评分</span>'}</div></div>`;
    if (focusSelector) find(focusSelector)?.focus({preventScroll:true});
    const audio = document.createElement('audio'); player = audio;
    audio.preload = 'metadata'; audio.volume = volume; audio.hidden = true;
    audio.src = 'assets/music/' + encodeURIComponent(track.src.split('/').pop());
    root.append(audio);
    listen(audio, 'loadedmetadata', sync);
    listen(audio, 'durationchange', sync);
    listen(audio, 'canplay', sync);
    listen(audio, 'progress', sync);
    listen(audio, 'timeupdate', sync);
    listen(audio, 'seeking', () => { if (!audio.paused) status = '正在跳转音乐…'; sync(); });
    listen(audio, 'seeked', () => { status = audio.paused ? '已暂停，可以继续播放。' : '跟着音乐，加入你的鼓点。'; sync(); });
    listen(audio, 'playing', () => { if (audio.paused) return; failed = false; status = '跟着音乐，加入你的鼓点。'; sync(); });
    listen(audio, 'waiting', () => { if (!audio.paused) { status = '正在加载音乐…'; sync(); } });
    listen(audio, 'pause', () => { if (!starting && !failed && !audio.ended) { status = audio.currentTime > 0 ? '已暂停，可以继续播放。' : '点击播放音乐，开始自由跟打。'; sync(); } });
    listen(audio, 'ended', () => { starting = false; status = '这首歌已播放结束，可以重新播放或换一首。'; sync(); });
    listen(audio, 'error', () => { starting = false; failed = true; status = '音乐未能加载，请点击重试播放。'; sync(); });
    sync();
  }
  async function play() {
    if (!root || !player || starting) return false;
    const token = generation, serial = ++operation, audio = player;
    starting = true; status = '正在准备音乐与鼓声…';
    if (failed) {
      failed = false;
      if (audio.error || audio.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
        const at = audio.ended ? 0 : audio.currentTime;
        audio.load();
        if (at > 0) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = at; } catch {} }, {once:true});
      }
    }
    if (audio.ended) audio.currentTime = 0;
    sync();
    try {
      // Start both inside the user gesture; neither track nor drum audio is autoplayed on mount.
      const drums = typeof options.enableDrums === 'function' ? Promise.resolve(options.enableDrums()) : Promise.resolve(true);
      const music = audio.play();
      const [enabled] = await Promise.all([drums, music]);
      if (!active(token, serial, audio)) return false;
      if (!enabled) { audio.pause(); failed = true; status = '鼓声未能启用，请点击重试播放。'; return false; }
      failed = false; status = '跟着音乐，加入你的鼓点。'; return true;
    } catch (error) {
      if (!active(token, serial, audio)) return false;
      audio.pause(); failed = true;
      status = error.name === 'NotAllowedError' ? '浏览器需要点击才能播放，请再点一次播放音乐。' : '音乐未能播放，请点击重试播放。';
      return false;
    } finally { if (active(token, serial, audio)) { starting = false; sync(); } }
  }
  function pause() {
    operation++; starting = false;
    if (player) { player.pause(); if (!failed && !player.ended) status = player.currentTime > 0 ? '已暂停，可以继续播放。' : '点击播放音乐，开始自由跟打。'; sync(); }
  }
  function onClick(event) {
    const action = event.target.closest('[data-ft-action]')?.dataset.ftAction;
    if (!action || !player) return;
    // The second click of a double click on a library card lands here once the page has changed.
    if (performance.now() - mountedAt < 400) return;
    if (action === 'toggle') { if (starting || !player.paused) pause(); else play(); }
    if (action === 'restart') { pause(); try { player.currentTime = 0; } catch {} play(); }
  }
  // On a touch screen a scroll gesture that begins on a slider moves the thumb at touchstart, is then
  // taken over by the browser for scrolling (pointercancel), and still ends with a change event.
  function onPointerDown(event) {
    if (event.target.id === 'ft-progress' || event.target.id === 'ft-music-volume') { cancelled = false; volumeBefore = volume; }
  }
  function onPointerCancel(event) {
    if (event.target.id === 'ft-progress') { cancelled = true; dragging = false; sync(); }
    if (event.target.id === 'ft-music-volume') { cancelled = true; setVolume(volumeBefore); }
  }
  function setVolume(value) {
    volume = Math.max(0, Math.min(1, value));
    if (player) player.volume = volume;
    const slider = find('#ft-music-volume');
    if (slider) slider.value = String(Math.round(volume * 100));
    setText(find('#ft-music-volume-value'), `${Math.round(volume * 100)}%`);
  }
  function onInput(event) {
    if (cancelled && (event.target.id === 'ft-progress' || event.target.id === 'ft-music-volume')) {
      if (event.target.id === 'ft-music-volume') setVolume(volumeBefore); else sync();
      return;
    }
    if (event.target.id === 'ft-music-volume') {
      volume = Math.max(0, Math.min(1, Number(event.target.value) / 100));
      if (player) player.volume = volume;
      find('#ft-music-volume-value').textContent = `${Math.round(volume * 100)}%`;
    }
    if (event.target.id === 'ft-progress') { dragging = true; find('#ft-current-time').textContent = time(event.target.value); }
  }
  // Releasing the thumb on the value the drag started from fires no change event; without this the
  // clock and the bar would stay frozen at the preview position while the music plays on.
  function onRelease() {
    if (!dragging) return;
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => { if (dragging) { dragging = false; sync(); } }, 80);
  }
  function seekTo(seconds) {
    if (!player || !Number.isFinite(player.duration)) return;
    dragging = false;
    const target = Math.max(0, Math.min(player.duration, Number(seconds) || 0));
    // Leave the playback alone when the bar is released where the music already is.
    if (Math.abs(target - player.currentTime) >= .5 || player.ended) player.currentTime = target;
    sync();
  }
  function onKeydown(event) {
    if (event.target.id === 'ft-progress' || event.target.id === 'ft-music-volume') cancelled = false;
    if (event.target.id !== 'ft-progress' || !player || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = {ArrowRight:5, ArrowUp:5, ArrowLeft:-5, ArrowDown:-5}[event.key];
    if (!step) return;
    event.preventDefault();
    seekTo(player.currentTime + step);
  }
  function onChange(event) {
    if (event.target.id === 'ft-track-select') {
      const track = tracks().find(item => item.id === event.target.value);
      if (track) { build(track); options.onTrackChange?.(track.id); }
    }
    if (event.target.id === 'ft-progress' && player) {
      if (cancelled) { cancelled = false; dragging = false; sync(); } else seekTo(event.target.value);
    }
    if (event.target.id === 'ft-music-volume' && cancelled) { cancelled = false; setVolume(volumeBefore); }
  }
  function unmount() {
    generation++; operation++; starting = false; dragging = false; cancelled = false; failed = false;
    status = '选择一首歌，开始自由跟打。';
    clearTimeout(releaseTimer);
    stopElement();
    document.removeEventListener('pointerup', onRelease); document.removeEventListener('pointercancel', onRelease);
    if (root) { root.removeEventListener('click', onClick); root.removeEventListener('input', onInput); root.removeEventListener('change', onChange); root.removeEventListener('keydown', onKeydown); root.removeEventListener('focusout', onRelease); root.removeEventListener('pointerdown', onPointerDown); root.removeEventListener('pointercancel', onPointerCancel); root.replaceChildren(); }
    root = null; options = {}; currentTrack = null;
  }
  function mount(container, config = {}) {
    unmount();
    if (!(container instanceof HTMLElement)) return;
    root = container; options = config; mountedAt = performance.now();
    root.addEventListener('click', onClick); root.addEventListener('input', onInput); root.addEventListener('change', onChange); root.addEventListener('keydown', onKeydown); root.addEventListener('focusout', onRelease);
    root.addEventListener('pointerdown', onPointerDown); root.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('pointerup', onRelease); document.addEventListener('pointercancel', onRelease);
    const track = tracks().find(item => item.id === config.trackId) || tracks()[0];
    if (track) { build(track); options.onTrackChange?.(track.id); }
    else root.innerHTML = '<p class="ft-player-status">完整歌曲正在准备中。</p>';
  }
  function getState() { return {trackId:currentTrack?.id || null, paused:player?.paused ?? true, currentTime:player?.currentTime || 0, duration:duration(), volume, ended:player?.ended ?? false, loading:starting, error:failed}; }
  // Typing in the search: the cards on the page are shown or hidden where they are (the field keeps its focus).
  function filter(query) {
    const byId = new Map(tracks().map(track => [track.id, track]));
    let shown = 0;
    document.querySelectorAll('.ft-track-card[data-ft-id]').forEach(card => {
      const track = byId.get(card.dataset.ftId), hit = !!track && matches(track, query);
      card.hidden = !hit;
      if (hit) shown += 1;
    });
    const empty = document.querySelector('.ft-empty');
    if (empty) { empty.hidden = shown > 0; const title = empty.querySelector('h3'); if (title) title.textContent = emptyText(query); }
  }
  window.BeatFullTracks = {libraryHTML, filter, mount, unmount, pause, play, getState};
})();
