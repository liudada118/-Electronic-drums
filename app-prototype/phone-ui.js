/* JQTempo 手机横屏版 (2026-12-16): the pages of a phone held sideways, each one screen.
   Only while the phone-landscape query matches (the one of phone-landscape.css and phone-rail.js); a tablet, a computer
   and a phone held upright draw the pages of app.js exactly as before. app.js asks this module first (pageHTML,
   topbarHTML, itemPanelHTML) and falls back to its own markup where it returns nothing.

   What is drawn here:
     the top bar      乐器开关 (曲库 / 闯关) · 搜索 (曲库) · 闯关进度 · 连接鼓 · 登录 / 头像
     曲库             one row of tabs (原创跟练 | 免费整曲, categories, sort) over a two-column list of short rows
     the song panel   cover and name, 难度 and 跟法 as two segmented rows, 先听示范 / 开始演奏; the words behind ⓘ
     闯关练习          a route map of the chapters and a 继续 card; a chapter opens its own page of levels
     我的             a profile row over a list of rows; each row opens its own page
   The other pages (演奏, 结算, 排行榜, 自由演奏, 回放) keep their markup and are laid out by phone-landscape.css.

   Everything is drawn from app.js's own data, words and handlers (attach): the buttons carry the same data-song,
   data-filter, data-lesson, data-action … as the pages of a computer, so app.js handles them as it always has. This
   module only adds the secondary pages (a chapter, a list of 我的), their back buttons, the ⓘ popovers and the guest
   bar, and tells the app's Android back button about them (back()). */
(() => {
  'use strict';
  const QUERY = '(max-height:500px) and (min-width:571px)';
  const media = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  const on = () => !!(media && media.matches);
  const DIFFICULTY_KEY = 'beatlab-phone-difficulty';
  const EXTRA = {
    sort: 'M4 6h12M4 12h8M4 18h4M18 8v12M15 17l3 3 3-3',
    left: 'M15 5l-7 7 7 7',
    flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  };
  let A = null;   // what app.js hands over (attach)
  // The secondary pages: the open chapter of 闯关练习 (its index), the open list of 我的 ('works' | 'runs' | 'downloads')
  // and the 圈子 of 排行榜.
  const view = { chapter: null, my: null, circles: false };
  const svg = (path) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const icon = (name) => (EXTRA[name] ? svg(EXTRA[name]) : A.icon(name));
  const esc = (value) => A.esc(value);

  // ---- ⓘ: a small button that shows a few lines over the page --------------------------------------------------
  // The words live in a <template> beside the button (valid anywhere, even inside a <p>); the popover shows a copy.
  let tipCount = 0;   // never reset: a page drawn again under an open panel must not repeat the panel's ids
  function tipHTML(html, label = '说明') {
    const id = `ph-tip-${++tipCount}`;
    return `<button type="button" class="ph-i" data-ph-tip="${id}" aria-expanded="false" aria-label="${esc(label)}">${icon('info')}</button><template id="${id}">${html}</template>`;
  }
  let pop = null, popFor = null, popAt = 0;
  function closeTip() {
    if (!pop || pop.hidden) return false;
    pop.hidden = true;
    if (popFor) popFor.setAttribute('aria-expanded', 'false');
    popFor = null;
    return true;
  }
  function openTip(button) {
    // Either the button's own <template>, or the page's own words (data-ph-tip-from: every element that matches).
    const from = button.dataset.phTipFrom;
    const html = from ? [...document.querySelectorAll(from)].map((el) => `<p>${el.innerHTML}</p>`).join('')
      : (document.getElementById(button.dataset.phTip) || {}).innerHTML;
    if (!html) return;
    if (popFor === button && pop && !pop.hidden) { closeTip(); return; }
    closeTip();
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'ph-pop';
      pop.className = 'ph-pop';
      pop.setAttribute('role', 'note');
    }
    // Inside a dialog the popover has to be in the dialog, which is drawn over everything else.
    const host = button.closest('dialog') || document.body;
    if (pop.parentNode !== host) host.appendChild(pop);
    pop.innerHTML = html;
    pop.hidden = false;
    popFor = button;
    popAt = Date.now();
    button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-controls', pop.id);
    const r = button.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    const width = Math.min(320, vw - 24);
    pop.style.width = `${width}px`;
    const left = Math.max(12, Math.min(vw - width - 12, r.left + r.width / 2 - width / 2));
    const below = r.bottom + 8, height = pop.offsetHeight;
    const top = below + height <= vh - 8 || r.top < vh / 2 ? Math.min(below, vh - height - 8) : Math.max(8, r.top - 8 - height);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(Math.max(8, top))}px`;
  }

  // ---- the top bar ---------------------------------------------------------------------------------------------
  function topbarHTML(page) {
    if (page === 'game' || page === 'result') return '';   // their own header is the bar
    const s = A.state;
    const lead = page === 'library' || page === 'lessons' ? A.instrumentSwitch() : `<h1 class="ph-title">${esc(A.navNames[page] || '')}</h1>`;
    let middle = '';
    if (page === 'library' && !(s.instrument === 'drum' && s.librarySource === 'full')) {
      middle = `<label class="search ph-search">${icon('search')}<input id="song-search" type="search" aria-label="搜索曲名或风格" placeholder="搜索曲名或风格" value="${esc(s.query)}"></label>`;
    } else if (page === 'lessons') middle = courseMeterHTML();
    else if (page === 'leaderboard') {
      // The rules are the page's own words (leaderboard.js), shown from the ⓘ; the week's countdown sits on the right.
      // A guest's ⓘ also says what signing in brings (the words of the guest card, which shows only its title here).
      middle = `<button type="button" class="ph-i" data-ph-tip data-ph-tip-from=".lb-head-note, .lb-guest-copy p" aria-expanded="false" aria-label="排行榜规则">${icon('info')}</button><span class="ph-reset" id="ph-reset">${resetText()}</span>`;
      if (circlesOpen()) middle += `<button type="button" class="ph-tool${view.circles ? ' active' : ''}" data-phone-circles aria-pressed="${view.circles}">${icon('users')}<span>圈子</span></button>`;
    }
    return `<header class="topbar ph-top">${lead}${middle}<div class="top-actions">${A.topActionsHTML()}</div></header>`;
  }
  // 本周榜 starts again on Monday 00:00, China time (as leaderboard.js counts it).
  function resetText(now = Date.now()) {
    const DAY = 864e5, CHINA = 8 * 36e5, local = new Date(now + CHINA);
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    const next = midnight + (((8 - local.getUTCDay()) % 7) || 7) * DAY - CHINA;
    const left = Math.max(0, Math.floor((next - now) / 60000)), two = (n) => String(n).padStart(2, '0');
    return `本周榜 · <b>${Math.floor(left / 1440)} 天 ${two(Math.floor(left % 1440 / 60))}:${two(left % 60)}</b> 后结算`;
  }
  setInterval(() => { const el = document.getElementById('ph-reset'); if (el) el.innerHTML = resetText(); }, 20000);

  // ---- 曲库 -----------------------------------------------------------------------------------------------------
  function libraryHTML() {
    const s = A.state, piano = s.instrument === 'piano', full = !piano && s.librarySource === 'full';
    let tabs = '';
    if (!piano) {
      tabs += `<div class="ph-seg" role="group" aria-label="选择曲库">${[['curated', '原创跟练'], ['full', '免费整曲']].map(([id, label]) =>
        `<button type="button" data-library-source="${id}" aria-pressed="${s.librarySource === id}" class="${s.librarySource === id ? 'active' : ''}">${label}</button>`).join('')}</div>`;
    }
    if (full) {
      tabs += `<span class="ph-tabs-note">完整歌曲 · 看着鼓点跟着打</span>${tipHTML(fullTracksInfoHTML(), '免费整曲说明')}`;
    } else {
      const filters = piano ? ['全部', ...new Set(A.pianoSongs.map((x) => x.genre))] : ['全部', ...new Set(A.songs.map((x) => x.genre)), '已收藏'];
      tabs += `<div class="ph-chips" role="group" aria-label="${piano ? '钢琴曲目分类' : '曲库分类'}">${filters.map((f) =>
        `<button type="button" class="chip ${s.filter === f ? 'active' : ''}" data-filter="${esc(f)}" aria-pressed="${s.filter === f}">${esc(f)}${f === '已收藏' ? ` <span id="wanted-count">${A.favoriteCount()}</span>` : ''}</button>`).join('')}</div>`;
      if (piano) {
        tabs += `<button type="button" class="ph-entry" data-action="piano-free">${icon('piano')}<span>自由弹奏</span></button>${tipHTML(pianoInfoHTML(), '钢琴说明')}`;
      } else {
        const sorts = [['recommended', '推荐'], ['title', '曲名'], ['tempo', '由慢到快']];
        tabs += `<label class="ph-sort" title="排序">${icon('sort')}<span aria-hidden="true">${(sorts.find(([v]) => v === s.sort) || sorts[0])[1]}</span><select id="catalog-sort" aria-label="曲目排序">${sorts.map(([v]) =>
          `<option value="${v}" ${s.sort === v ? 'selected' : ''}>${{ recommended: '推荐顺序', title: '按曲名', tempo: '速度由慢到快' }[v]}</option>`).join('')}</select></label>`;
      }
    }
    return `<div class="ph-lib instrument-view" data-instrument="${piano ? 'piano' : 'drum'}"><div class="ph-tabs">${tabs}</div><div class="ph-list" id="ph-list">${listHTML()}</div></div>`;
  }
  // A row says how hard the song is where the data says so, and its style otherwise.
  const genreChip = (genre) => (genre ? `<em class="ph-chip">${esc(genre)}</em>` : '');
  const levelHTML = (level) => {
    const n = Math.max(0, Math.min(3, Number(level) || 0));
    return n ? `<span class="ph-level" title="难度 ${n} / 3" aria-label="难度 ${n} / 3">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>` : '';
  };
  function rowHTML({ open, cover, coverId, title, chips, meta, side }) {
    return `<article class="ph-row"><button type="button" class="ph-row-main" ${open} aria-label="打开 ${esc(title)}"><span class="ph-cover cover-wrap"${coverId ? ` data-cover-id="${esc(coverId)}"` : ''}><img src="${cover}" alt="" width="40" height="40" loading="lazy">${coverId ? A.championHTML(coverId) : ''}</span>`
      + `<span class="ph-row-text"><span class="ph-row-title"><strong>${esc(title)}</strong>${chips}</span><small>${meta}</small></span></button>${side || ''}</article>`;
  }
  function listHTML() {
    const s = A.state, piano = s.instrument === 'piano', full = !piano && s.librarySource === 'full';
    let rows = [];
    if (full) {
      rows = fullTracks().map((t) => {
        const guided = !!A.fullItem(t.id);
        return rowHTML({
          open: guided ? `data-full-guided="${esc(t.id)}"` : `data-full-track="${esc(t.id)}"`, cover: A.cover(t.cover), coverId: t.internal ? '' : `full-${t.id}`,
          title: t.title, chips: `${genreChip(t.genre || '完整音乐')}${t.internal ? '<em class="ph-chip warn">内部演示</em>' : ''}`,
          meta: `${esc(t.bpm)} BPM · ${A.formatTime(t.duration)} · ${esc(t.artist)}`,   // the artist gives way first on a narrow row
          side: guided ? `<button type="button" class="ph-side" data-full-track="${esc(t.id)}" aria-label="自由跟打：${esc(t.title)}" title="自由跟打（不看鼓点）">${icon('drums')}</button>` : '',
        });
      });
    } else if (piano) {
      rows = A.pianoFiltered().map((x) => rowHTML({
        open: `data-piano-song="${esc(x.id)}"`, cover: A.cover(x.id), title: x.title, chips: levelHTML(x.level) || genreChip(x.genre),
        meta: `${x.bpm} BPM · ${A.formatTime(A.songDuration(x))}`,
      }));
    } else {
      rows = A.filteredSongs().map((x) => {
        const saved = s.favorites.includes(x.id);
        return rowHTML({
          open: `data-song="${esc(x.id)}"`, cover: A.cover(x.cover), coverId: x.id, title: x.title,
          chips: `${x.id === A.starterSong ? '<em class="ph-chip hot">入门</em>' : ''}${levelHTML(x.level) || genreChip(x.genre)}`,
          meta: `${x.bpm} BPM · ${A.formatTime(A.songDuration(x))}`,
          side: `<button type="button" class="favorite ph-side ${saved ? 'saved' : ''}" data-favorite="${esc(x.id)}" aria-label="${saved ? '取消收藏' : '收藏'} ${esc(x.title)}" aria-pressed="${saved}">${icon('heart')}</button>`,
        });
      });
    }
    if (rows.length) return rows.join('');
    if (full) return '<div class="ph-empty"><p>完整歌曲正在准备中。</p></div>';
    return `<div class="ph-empty"><p>${s.filter === '已收藏' && !piano ? '没有符合条件的收藏' : '没有找到匹配的曲目'}</p><button type="button" class="btn secondary" data-action="reset-search">查看全部曲目</button></div>`;
  }
  const fullTracks = () => (Array.isArray(window.BeatFullTrackCatalog) ? window.BeatFullTrackCatalog : [])
    .filter((t) => typeof t.id === 'string' && /^assets\/music\/[a-z0-9-]+\.mp3$/.test(t.src));
  function fullTracksInfoHTML() {
    const items = fullTracks();
    const credit = (t) => {
      if (t.internal) return `“${esc(t.title)}” ${esc(t.artist)} · ${esc(t.notice || '内部演示 · 不得对外分发')}`;
      const license = /^https:\/\//.test(t.licenseUrl) ? `<a href="${esc(t.licenseUrl)}" target="_blank" rel="noopener noreferrer">Licensed under ${esc(t.licenseName || t.license)}</a>` : esc(t.licenseName || t.license || '');
      return `“${esc(t.title)}” ${esc(t.artist)}${t.creditSite ? ` (${esc(t.creditSite)})` : ''} · ${license}`;
    };
    return `<p>无需账号，播放完整歌曲。鼓点方块落到判定线时敲对应的鼓；右边的鼓图标是不看提示、自由跟打。</p><p>鼓点提示由 JQTempo 按录音的拍子编配，用于练习，不是原曲的官方鼓谱。自由跟打不评分。</p>${items.map((t) => `<p class="ph-credit">${credit(t)}</p>`).join('')}`;
  }
  const pianoInfoHTML = () => `<p>Do Re Mi Fa Sol La Si Do，八个键从左到右排开。键盘上按 ${esc(A.pianoKeyHint)}，或直接点琴键。</p><p>${A.pianoSongs.length} 首公版旋律，按八个键重新编配；鼓垫上标着 1 到 7 和 1↑，跟着数字弹即可。想按章节练，去「闯关」。</p>`;
  function refreshList() {
    const list = document.getElementById('ph-list');
    if (!list) return;
    list.innerHTML = listHTML();
    document.querySelectorAll('.ph-tabs .chip[data-filter]').forEach((el) => {
      const active = el.dataset.filter === A.state.filter;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
    });
    const wanted = document.getElementById('wanted-count');
    if (wanted) wanted.textContent = A.favoriteCount();
    const sort = document.querySelector('.ph-sort span');
    if (sort) sort.textContent = { recommended: '推荐', title: '曲名', tempo: '由慢到快' }[A.state.sort] || '推荐';
  }

  // ---- the song panel -------------------------------------------------------------------------------------------
  const DIFFICULTIES = ['easy', 'normal'];
  const askDifficulty = (item) => !(item.piano && item.lesson);   // a piano lesson is one fixed chart
  function difficulty(item) {
    if (item && !askDifficulty(item)) return 'easy';
    try { const saved = localStorage.getItem(DIFFICULTY_KEY); return DIFFICULTIES.includes(saved) ? saved : 'easy'; } catch (_) { return 'easy'; }
  }
  function setDifficulty(value) {
    try { if (DIFFICULTIES.includes(value)) localStorage.setItem(DIFFICULTY_KEY, value); } catch (_) { /* this visit only */ }
  }
  function segmentHTML(name, choices, current, disabled = () => false) {
    return `<div class="segmented ph-segmented" role="group">${choices.map(([value, label, badge]) => {
      const off = disabled(value), active = value === current;
      return `<button type="button" data-${name}="${value}" class="${active ? 'active' : ''}" aria-pressed="${active}"${off ? ' disabled' : ''}>${label}${badge ? `<em>${badge}</em>` : ''}</button>`;
    }).join('')}</div>`;
  }
  function itemPanelHTML(item, options) {
    const piano = !!item.piano, full = !!item.fullTrack, lesson = !!item.lesson;
    const track = full ? fullTracks().find((t) => t.id === item.fullTrack) : null;
    const genre = full ? (track && track.genre) || '' : lesson ? '' : item.genre || '';
    const duration = full ? item.duration : A.songDuration(item);
    const place = lesson && item.chapterIndex != null ? A.lessonPlace(item) : '';
    const meta = [place, `${Math.round(item.bpm)} BPM`, genre, duration ? A.formatTime(duration) : ''].filter(Boolean).map(esc).join(' · ');
    // ⓘ beside the name: what the song is, how to play it, where it comes from, and the guide.
    const info = [];
    if (item.desc) info.push(`<p>${esc(item.desc)}</p>`);
    if (lesson) info.push(`<p>${place ? `${esc(place)} · ` : ''}${(A.course && A.course.PASS) || 60} 分解锁下一关。</p>`);
    if (full) info.push(`<p>整首 ${A.formatTime(item.duration)}，鼓点方块落到判定线时敲对应的鼓。鼓点提示由 JQTempo 按录音的拍子编配，不是原曲的官方鼓谱。</p><p class="ph-credit">“${esc(item.title)}” ${esc(item.artist)}${item.creditSite ? ` (${esc(item.creditSite)})` : ''} · ${item.notice ? esc(item.notice) : `Licensed under ${esc(item.licenseName)}`}</p>`);
    info.push(piano
      ? `<p>使用 ${esc(A.pianoKeyHint)} 或点击屏幕琴键，数字键 1–8 也可以。1 是中间的 Do，1↑ 是高一个八度的 Do。首次开始会启用声音。</p>`
      : `<p>使用 ${esc(A.padKeys)} 或点击屏幕鼓面，八个鼓的排列与鼓垫一致。首次开始会启用声音。</p>`);
    if (piano && !lesson) {
      const keys = A.pianoKeyRange(item);
      info.push(`<p>${keys ? `${esc(keys)} · ` : ''}旋律：${esc(item.origin || '传统曲目')}，公有领域作品；按八个琴键重新编配，伴奏和弦由页面合成。</p>`);
    }
    info.push(`<button type="button" class="small-link guide-link" data-action="item-guide">${icon('info')}先看一遍使用指导</button>`);
    const diff = A.difficultyChoices(item);
    const diffTip = diff.map(([, name, what]) => `<p><b>${esc(name)}</b> · ${esc(what)}</p>`).join('');
    const modes = A.followModes(item);
    const followTip = modes.map(([value, name, tag, how, after]) => `<p><b>${esc(name)}</b> · ${esc(tag)}${value === 'hand' && !full ? ' · 新手推荐' : ''}<br>${esc(how)}<br><span class="ph-muted">${esc(after)}</span></p>`).join('')
      + (full ? `<p class="ph-muted">${esc(A.followLockedText)}</p>` : '');
    const follow = full ? 'tap' : options.follow;
    const rows = [];
    if (askDifficulty(item)) rows.push(`<div class="ph-opt"><span class="ph-opt-label">难度${tipHTML(diffTip, '难度说明')}</span>${segmentHTML('difficulty', diff.map(([v, name]) => [v, name]), options.difficulty)}</div>`);
    rows.push(`<div class="ph-opt"><span class="ph-opt-label">跟法${tipHTML(followTip, '跟法说明')}</span>${segmentHTML('follow', modes.map(([v, name]) => [v, name, v === 'hand' && !full ? '推荐' : '']), follow, (v) => full && v === 'hand')}</div>`);
    const board = piano ? '' : A.itemBoardHTML(item);
    return `<div class="ph-panel${piano ? ' piano' : ''}"><div class="ph-panel-head"><img src="${A.cover(item.cover || item.id)}" alt="" width="60" height="60"><div class="ph-panel-title"><h2 id="dialog-title">${esc(item.title)}</h2><p>${meta}</p></div>${board}<div class="ph-panel-tools">${tipHTML(info.join(''), '这首曲子的说明')}<button type="button" class="icon-btn ph-x" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div></div>`
      + `<div class="ph-opts">${rows.join('')}</div>${piano ? '' : A.dialogCircleHTML()}`
      + `<div class="dialog-footer ph-panel-foot">${full ? `<button type="button" class="btn secondary ph-free-play" data-full-track="${esc(item.fullTrack)}">${icon('drums')}自由跟打</button>` : ''}<button type="button" class="btn secondary" data-action="start-demo">${icon('headphones')}先听示范</button><button type="button" class="btn" data-action="start-play">${icon('play')}开始演奏</button></div></div>`;
  }

  // ---- the guest bar: over everything, for three seconds --------------------------------------------------------
  let notice = null, noticeTimer = 0;
  const popoverSupported = typeof HTMLElement !== 'undefined' && Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'popover');
  function hideNotice() {
    clearTimeout(noticeTimer);
    if (!notice) return;
    notice.classList.remove('show');
    if (popoverSupported && notice.matches(':popover-open')) notice.hidePopover();
    else notice.hidden = true;
  }
  function guestNotice() {
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'ph-notice';
      notice.className = 'ph-notice';
      notice.setAttribute('role', 'status');
      notice.innerHTML = `${icon('person')}<span>游客模式：记录只保存在这台设备上</span><button type="button" data-action="phone-login">登录</button>`;
      if (popoverSupported) notice.popover = 'manual';
      notice.addEventListener('click', (event) => { if (event.target.closest('button')) hideNotice(); });
    }
    clearTimeout(noticeTimer);
    // The top layer: shown after the song's panel, so it is drawn above it. Without popovers it goes into the panel.
    if (popoverSupported) {
      if (notice.parentNode !== document.body) document.body.appendChild(notice);
      if (notice.matches(':popover-open')) notice.hidePopover();
      notice.showPopover();
    } else {
      const dialog = document.getElementById('dialog');
      (dialog && dialog.open ? dialog : document.body).appendChild(notice);
      notice.hidden = false;
    }
    void notice.offsetWidth;
    notice.classList.add('show');
    noticeTimer = setTimeout(hideNotice, 3000);
  }

  // ---- 闯关练习: the route map and a chapter's page --------------------------------------------------------------
  function courseNow() {
    const s = A.state, piano = s.instrument === 'piano', c = piano && A.pianoCourse ? A.pianoCourse : A.course;
    const done = A.lessonsDone();
    return { piano, c, done, p: c.progress(done), next: c.nextLesson(done) };
  }
  function courseMeterHTML() {
    const { piano, c, p } = courseNow();
    const pct = p.total ? Math.round(100 * p.done / p.total) : 0;
    const intro = piano ? `${c.chapters.length} 章 ${p.total} 关，从第一个键走到完整的一首。` : `${c.chapters.length} 章 ${p.total} 关，从第一拍走到完整律动。`;
    return `<div class="ph-meter"><span>已完成 <b>${p.done}</b> / ${p.total} 关</span><i aria-hidden="true"><b style="width:${pct}%"></b></i>${tipHTML(`<p>${intro}</p><p>每关 ${c.PASS} 分解锁下一关；一章全部通过，解锁下一章。</p><p class="ph-muted">这里的分数反映本次节奏命中情况，不代表真实姿势或发力测量。</p>`, '闯关说明')}</div>`;
  }
  const bestScores = () => {
    const best = new Map();
    for (const r of A.state.history) if (r && r.lesson) best.set(r.lesson, Math.max(best.get(r.lesson) ?? 0, Number(r.score) || 0));
    return best;
  };
  // The road: five stops, up and down across the screen (percentages of the map).
  const STOPS = [[9, 64], [29, 30], [50, 64], [71, 30], [91, 64]];
  function lessonsHTML() {
    const now = courseNow(), { c, done, p, next } = now;
    if (view.chapter != null && c.chapters[view.chapter]) return chapterHTML(now, view.chapter);
    view.chapter = null;
    const stops = c.chapters.map((ch, i) => STOPS[Math.round(i * (STOPS.length - 1) / Math.max(1, c.chapters.length - 1))] || STOPS[i % STOPS.length]);
    const here = next ? next.chapterIndex : -1;
    const path = stops.map(([x, y], i) => {
      if (!i) return `M${x} ${y}`;
      const [px, py] = stops[i - 1], mx = (px + x) / 2;
      return `C${mx} ${py} ${mx} ${y} ${x} ${y}`;
    }).join(' ');
    const reached = here < 0 ? stops.length - 1 : here;
    const walked = stops.slice(0, reached + 1).map(([x, y], i, all) => {
      if (!i) return `M${x} ${y}`;
      const [px, py] = all[i - 1], mx = (px + x) / 2;
      return `C${mx} ${py} ${mx} ${y} ${x} ${y}`;
    }).join(' ');
    const nodes = c.chapters.map((ch, ci) => {
      const cp = p.chapters[ci], open = ci === 0 || c.isUnlocked(ch.lessons[0].id, done);
      const kind = cp.complete ? 'done' : open ? 'open' : 'locked';
      const [x, y] = stops[ci], pct = cp.total ? Math.round(100 * cp.done / cp.total) : 0;
      const mark = cp.complete ? icon('check') : open ? `<b>${ci + 1}</b>` : icon('lock');
      return `<button type="button" class="ph-node ${kind}${ci === here ? ' here' : ''}" data-phone-chapter="${ci}" style="--x:${x}%;--y:${y}%;--p:${pct}" aria-label="第 ${ci + 1} 章 ${esc(ch.title)}，已完成 ${cp.done} / ${cp.total}${kind === 'locked' ? '，未解锁' : ''}">`
        + `${ci === here ? '<span class="ph-here">你在这里</span>' : ''}<span class="ph-node-ring">${mark}</span><span class="ph-node-name">${esc(ch.title)}</span><span class="ph-node-count">${kind === 'locked' ? '未解锁' : `${cp.done} / ${cp.total}`}</span></button>`;
    }).join('');
    const card = next
      ? `<section class="ph-next"><span class="ph-next-icon">${icon('flag')}</span><div class="ph-next-copy"><small>继续 · 第 ${next.chapterIndex + 1} 章 · 第 ${next.indexInChapter + 1} 关</small><strong>${esc(next.title)}</strong><span>${next.bpm} BPM · ${esc(next.desc)}</span></div><button type="button" class="btn" data-lesson-next="${esc(next.id)}">${icon('play')}开始</button></section>`
      : `<section class="ph-next all"><span class="ph-next-icon">${icon('trophy')}</span><div class="ph-next-copy"><small>全部 ${p.total} 关</small><strong>这一面全部通关了</strong><span>随时回到任意一关重练，或者用进阶谱面再走一遍。</span></div><button type="button" class="btn secondary" data-lesson-next="${esc(c.lessons[0].id)}">回到第 1 关</button></section>`;
    return `<div class="ph-course instrument-view" data-instrument="${now.piano ? 'piano' : 'drum'}"><div class="ph-map"><svg class="ph-road" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="ph-road-all" d="${path}"/><path class="ph-road-done" d="${walked}"/></svg>${nodes}</div>${card}</div>`;
  }
  function chapterHTML({ piano, c, done, p }, ci) {
    const ch = c.chapters[ci], cp = p.chapters[ci], best = bestScores();
    const cols = ch.lessons.length <= 4 ? ch.lessons.length : 3;
    const cards = ch.lessons.map((l, i) => {
      const passed = done.has(l.id), unlocked = c.isUnlocked(l.id, done), kind = passed ? 'done' : unlocked ? 'now' : 'locked';
      const score = best.get(l.id);
      const foot = kind === 'done' ? `<span class="ph-lv-score">${icon('check')}${score != null ? `${score} 分` : '已通过'}</span>`
        : kind === 'now' ? `<span class="ph-lv-go">${icon('play')}开始</span>`
          : `<span class="ph-lv-lock">${icon('lock')}${i > 0 ? `先过第 ${i} 关` : `先过第 ${ci} 章`}</span>`;
      const attr = unlocked ? `data-lesson="${esc(l.id)}"` : `data-lesson-locked="${esc(l.id)}" aria-disabled="true"`;
      return `<li><button type="button" class="ph-lv ${kind}" ${attr}><span class="ph-lv-num">第 ${i + 1} 关</span><strong>${esc(l.title)}</strong><span class="ph-lv-meta">${l.bpm} BPM</span>${foot}</button></li>`;
    }).join('');
    return `<div class="ph-chapter instrument-view" data-instrument="${piano ? 'piano' : 'drum'}"><div class="ph-subhead"><button type="button" class="ph-back" data-phone-back aria-label="返回闯关地图">${icon('left')}</button><h1>第 ${ci + 1} 章 · ${esc(ch.title)}</h1><span class="ph-count">${cp.done} / ${cp.total}</span>${tipHTML(`<p>${esc(ch.desc)}</p><p class="ph-muted">每关 ${c.PASS} 分解锁下一关。</p>`, '这一章说明')}</div><ol class="ph-levels" style="--cols:${cols}">${cards}</ol></div>`;
  }

  // ---- 我的 -----------------------------------------------------------------------------------------------------
  const MY = {
    works: ['我的作品', 'headphones', (f) => `${f.works} 首`],
    runs: ['练习记录', 'history', (f) => `${f.runs} 次`],
    downloads: ['我的下载', 'download', () => ''],
  };
  function myHTML() {
    if (view.my && MY[view.my]) return mySubHTML(view.my);
    view.my = null;
    const account = window.BeatAccount, user = account && account.user, f = A.myFacts();
    const guide = A.state.instrument === 'piano' ? 'piano' : 'drum';
    const button = account && account.configured ? `<button type="button" class="btn secondary ph-me-btn" data-action="account">${icon('person')}${user ? '编辑' : '登录'}</button>` : '';
    const row = (attrs, ico, label, note) => `<button type="button" class="ph-me-row" ${attrs}><span class="ph-me-ico">${icon(ico)}</span><span class="ph-me-label">${label}</span><span class="ph-me-note">${note}</span>${icon('chevron')}</button>`;
    const rows = Object.entries(MY).map(([id, [label, ico, count]]) => row(`data-phone-my="${id}"`, ico, label, count(f)))
      .concat(row(`data-action="page-guide" data-guide="${guide}"`, 'info', '使用指导', guide === 'piano' ? '钢琴' : '架子鼓'));
    return `<div class="ph-me"><section class="ph-profile"><span class="me-avatar ph-avatar" aria-hidden="true">${user ? esc(Array.from(String(user.nickname).trim())[0] || '我') : icon('person')}</span><div class="ph-profile-id"><h1>${user ? esc(user.nickname) : '本机游客'}</h1><p>${user ? `ID：${esc(String(user.id))}` : '记录只在这台设备上'}${tipHTML(`<p>作品和练习记录保存在这台设备上${user ? '，跟随当前账号' : '，不联网也能看'}。</p>`, '记录说明')}</p></div>`
      + `<dl class="ph-facts"><div><dt>作品</dt><dd>${f.works}</dd></div><div><dt>练习</dt><dd>${f.runs}</dd></div><div><dt>活跃</dt><dd>${f.days}<small>天</small></dd></div></dl>${button}</section><nav class="ph-me-rows" aria-label="我的内容">${rows.join('')}</nav></div>`;
  }
  function mySubHTML(id) {
    const [label, , count] = MY[id], f = A.myFacts();
    const body = id === 'works' ? A.worksListHTML() : id === 'runs' ? A.runsHTML() : A.downloadsHTML();
    const tip = id === 'works' ? tipHTML('<p>演奏完一段，在结算页选「存本地」，这里就会留下这一遍的每一击。点一张卡片，带着歌听这一遍的回放。</p>', '作品说明') : '';
    return `<div class="ph-sub" data-my="${id}"><div class="ph-subhead"><button type="button" class="ph-back" data-phone-back aria-label="返回我的">${icon('left')}</button><h1>${label}</h1><span class="ph-count">${count(f)}</span>${tip}</div><div class="ph-scroll">${body}</div></div>`;
  }

  // ---- 排行榜 ---------------------------------------------------------------------------------------------------
  // leaderboard.js draws the page into #leaderboard-page, as on a computer. Here its first screen is the board and the
  // bar of my place; the circles (mine and the ones recommended) are their own page, opened from 圈子 in the top bar.
  const circlesOpen = () => {
    const account = window.BeatAccount;
    return !!(account && account.configured && account.user && window.BeatLeaderboard);
  };
  function boardHTML() {
    if (!circlesOpen()) view.circles = false;
    return `<div class="ph-board${view.circles ? ' ph-circles' : ''}"><div class="ph-subhead ph-circles-head"><button type="button" class="ph-back" data-phone-back aria-label="返回排行榜">${icon('left')}</button><h1>圈子</h1></div><div id="leaderboard-page"></div></div>`;
  }
  // Between the board and 圈子 without drawing the page again: the leaderboard keeps what it has loaded.
  function showCircles(open) {
    view.circles = open;
    const board = document.querySelector('.ph-board'), toggle = document.querySelector('[data-phone-circles]');
    if (board) board.classList.toggle('ph-circles', open);
    if (toggle) { toggle.classList.toggle('active', open); toggle.setAttribute('aria-pressed', String(open)); }
    const list = board && board.querySelector('.lb-circles');
    if (list) list.scrollTop = 0;
  }

  // ---- what app.js asks ---------------------------------------------------------------------------------------
  function pageHTML(page) {
    if (page === 'library') return libraryHTML();
    if (page === 'lessons') return lessonsHTML();
    if (page === 'history') return myHTML();
    if (page === 'leaderboard') return boardHTML();
    return null;
  }
  // Called as a page is drawn: a popover belongs to the page it was opened on.
  function settle() { closeTip(); }
  // The Android back button: a popover, a dialog the app's host does not know (the account, a circle's), then a
  // secondary page goes back to its parent. true: handled.
  function back() {
    if (!on() || !A) return false;
    if (closeTip()) return true;
    // 使用指导 (opened from 我的 or a song's ⓘ) lies over the page: it closes, as its ✕ does.
    const guide = window.BeatPlayGuide && window.BeatPlayGuide.isOpen ? () => window.BeatPlayGuide.close('close')
      : window.BeatGuide && window.BeatGuide.playOpen ? () => window.BeatGuide.closePlay('close')
        : window.BeatPianoGuide && window.BeatPianoGuide.playOpen ? () => window.BeatPianoGuide.closePlay('close') : null;
    if (guide && A.state.page !== 'game') { guide(); return true; }
    const other = [...document.querySelectorAll('dialog[open]')].find((d) => d.id !== 'dialog');
    if (other) {
      const close = other.querySelector('[data-account="close"],[data-lb-dialog-close],[data-sp="close"],[aria-label="关闭"]');
      if (close) close.click(); else other.close();
      return true;
    }
    const page = A.state.page;
    if (page === 'lessons' && view.chapter != null) { view.chapter = null; A.render(); return true; }
    if (page === 'history' && view.my) { view.my = null; A.render(); return true; }
    if (page === 'leaderboard' && view.circles) { showCircles(false); return true; }
    if (page === 'work') { view.my = 'works'; A.navTo('history'); return true; }   // to the list it was opened from
    if (page === 'result') {
      const home = document.querySelector('.result-page .page-heading [data-nav]');
      if (home) { home.click(); return true; }
    }
    return false;
  }

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const tip = target.closest('[data-ph-tip]');
    if (tip) { openTip(tip); return; }
    if (pop && !pop.hidden && !target.closest('.ph-pop')) closeTip();
    if (!A || !on()) return;
    const button = target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-phone-back')) { back(); return; }
    // 返回我的 on 听回放 goes back to the list of works it was opened from, as the back button does.
    if (A.state.page === 'work' && button.dataset.nav === 'history' && button.closest('.page-heading')) view.my = 'works';
    if (button.dataset.phoneChapter != null) { view.chapter = Number(button.dataset.phoneChapter); A.render(); window.scrollTo(0, 0); return; }
    if (button.dataset.phoneMy) { view.my = button.dataset.phoneMy; A.render(); window.scrollTo(0, 0); return; }
    if (button.hasAttribute('data-phone-circles')) { showCircles(!view.circles); return; }
    // A circle picked on 圈子 shows its board (leaderboard.js changes the board as on a computer).
    if (view.circles && button.dataset.lbScope && button.closest('.lb-circles')) showCircles(false);
    // The rail goes to a page's own first screen; on the page already shown, back to it from a secondary page.
    if (button.closest('.sidebar') && button.dataset.nav) {
      const open = view.chapter != null || view.my != null || view.circles;
      view.chapter = null; view.my = null; view.circles = false;
      if (open && button.dataset.nav === A.state.page) A.render();
    }
  }, true);
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && closeTip()) event.stopPropagation(); }, true);
  // A scroll of the page under it closes it (not one still settling from the tap that opened it, nor one inside it).
  window.addEventListener('resize', closeTip);
  document.addEventListener('scroll', (event) => {
    if (Date.now() - popAt > 400 && !(event.target instanceof Element && event.target.closest('.ph-pop'))) closeTip();
  }, true);

  // Turning into or out of phone landscape draws the page again in the other layout (not a running game or free
  // play, whose layout is the style sheet's alone), and the song's panel with it.
  function relayout() {
    closeTip();
    if (!on()) hideNotice();
    if (!A || ['game', 'free'].includes(A.state.page)) return;
    A.render();
    A.redrawDialog();
  }
  if (media) {
    if (typeof media.addEventListener === 'function') media.addEventListener('change', relayout);
    else if (typeof media.addListener === 'function') media.addListener(relayout);
  }

  function attach(api) { A = api; }
  window.BeatPhoneUI = { on, attach, settle, back, topbarHTML, pageHTML, refreshList, itemPanelHTML, difficulty, setDifficulty, guestNotice, tipHTML };
})();
