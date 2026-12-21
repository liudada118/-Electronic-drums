/* JQTempo 手机横屏版 (2026-12-16): the pages of a phone held sideways, each one screen.
   Only while the phone-landscape query matches (the one of phone-landscape.css and phone-rail.js); a tablet, a computer
   and a phone held upright draw the pages of app.js exactly as before. app.js asks this module first (pageHTML,
   topbarHTML, itemPanelHTML) and falls back to its own markup where it returns nothing.

   What is drawn here:
     the top bar      乐器开关 (曲库 / 闯关) · 搜索 (曲库) · 闯关进度 · 连接鼓 · 登录 / 头像
     曲库             one row of tabs (原创跟练 | 免费整曲, categories, 我的收藏, sort) over a two-column list of short
                      rows: the name with its 易 / 中 / 难 and its style, the tempo and length, a heart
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
  // The secondary pages: the open list of 我的 ('works' | 'runs' | 'downloads') and the 圈子 of 排行榜. The chapter of
  // 闯关练习 unfolded on its road, for each instrument on its own (the drums' and the piano's courses are separate).
  const view = { open: { drum: null, piano: null }, my: null, circles: false };
  // The pages drawn in their own files (phone-course.js: 闯关 and 我的; phone-board.js: 排行榜) register here.
  const pages = {};
  const P = (name) => pages[name] || {};
  const svg = (path) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const icon = (name) => (EXTRA[name] ? svg(EXTRA[name]) : A.icon(name));
  const esc = (value) => A.esc(value);
  // The small marks of a song's row and panel (class gl: sized by their tag, not by .icon).
  const GLYPHS = {
    metronome: 'M8.5 3h7L19 21H5zM12 16l4.5-9M6.6 16h10.8',
    clock: 'M12 7.5V12l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
    mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
    synth: 'M2 12h3.5L8 6l4 12 4-9 2 3h4',
    disc: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    cup: 'M4 9h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 10h1a3 3 0 0 1 0 6h-1.5M8 2.5v3M12 2.5v3',
    bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
    star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
    note: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5',
    spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
    keys: 'M3 6h18v12H3zM9 12v6M15 12v6M7.5 6v6h3V6M13.5 6v6h3V6',
  };
  const glyph = (name) => `<svg class="gl" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${GLYPHS[name]}"/></svg>`;
  // A style's mark and colour (the tag after a song's name, like the 旋律 tag of the reference).
  const GENRES = { 流行: ['mic', 'pink'], 电子: ['synth', 'cyan'], 放克: ['disc', 'amber'], 轻松: ['cup', 'mint'], 摇滚: ['bolt', 'coral'],
    儿歌: ['star', 'amber'], 古典: ['note', 'violet'], 节日: ['bell', 'rose'], 轻快配乐: ['sun', 'mint'] };
  // On a narrow row a tag keeps only its mark (phone-ui.css), its name stays in the title.
  const pill = (mark, tint, label) => `<em class="ph-pill t-${tint}" title="${esc(label)}">${mark ? `<i>${glyph(mark)}</i>` : ''}<span>${esc(label)}</span></em>`;
  const genrePill = (genre) => {
    if (!genre) return '';
    const [mark, tint] = GENRES[genre] || ['note', 'violet'];
    return pill(mark, tint, genre);
  };
  // How hard: 易 / 中 / 难 in a small box (levels 1–3 of the song data).
  const LEVELS = ['', '易', '中', '难'];
  const levelHTML = (level) => {
    const n = Math.max(0, Math.min(3, Number(level) || 0));
    return n ? `<b class="ph-diff lv${n}" title="难度：${LEVELS[n]}">${LEVELS[n]}</b>` : '';
  };
  const tempoHTML = (bpm, seconds) => `<span class="ph-fact">${glyph('metronome')}${esc(Math.round(Number(bpm) || 0))} BPM</span>${seconds ? `<span class="ph-fact">${glyph('clock')}${A.formatTime(seconds)}</span>` : ''}`;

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
    if (host !== document.body) { placeInDialog(r, host.getBoundingClientRect(), vw, vh); return; }
    pop.style.maxHeight = '';
    const width = Math.min(320, vw - 24);
    pop.style.width = `${width}px`;
    const left = Math.max(12, Math.min(vw - width - 12, r.left + r.width / 2 - width / 2));
    const below = r.bottom + 8, height = pop.offsetHeight;
    const top = below + height <= vh - 8 || r.top < vh / 2 ? Math.min(below, vh - height - 8) : Math.max(8, r.top - 8 - height);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(Math.max(8, top))}px`;
  }
  // In a panel the words stay inside the panel's own box: under the ⓘ, over it, or else beside it (on the side with
  // more room), never over the ⓘ itself.
  function placeInDialog(r, d, vw, vh) {
    const box = { left: Math.max(0, d.left) + 8, top: Math.max(0, d.top) + 8, right: Math.min(vw, d.right) - 8, bottom: Math.min(vh, d.bottom) - 8 };
    const size = (width) => { pop.style.width = `${Math.round(width)}px`; pop.style.maxHeight = `${Math.floor(box.bottom - box.top)}px`; return pop.offsetHeight; };
    let width = Math.min(360, box.right - box.left), height = size(width), left, top;
    if (r.bottom + 6 + height <= box.bottom || r.top - 6 - height >= box.top) {
      left = Math.max(box.left, Math.min(box.right - width, r.left + r.width / 2 - width / 2));
      top = r.bottom + 6 + height <= box.bottom ? r.bottom + 6 : r.top - 6 - height;
    } else {
      const roomLeft = r.left - 6 - box.left, roomRight = box.right - r.right - 6, right = roomRight > roomLeft;
      width = Math.min(360, Math.max(roomLeft, roomRight));
      height = size(width);
      left = right ? r.right + 6 : r.left - 6 - width;
      top = Math.max(box.top, Math.min(box.bottom - height, r.top + r.height / 2 - height / 2));
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  // ---- the top bar ---------------------------------------------------------------------------------------------
  // The page draws again when the instrument changes: data-from tells the switch where its thumb slides in from.
  let shownInstrument = null;
  function topbarHTML(page) {
    if (page === 'game' || page === 'result') return '';   // their own header is the bar
    const s = A.state;
    const switcher = page === 'library' || page === 'lessons';
    const from = switcher && shownInstrument && shownInstrument !== s.instrument ? ` data-from="${shownInstrument}"` : '';
    if (switcher) shownInstrument = s.instrument;
    const lead = switcher ? A.instrumentSwitch() : `<h1 class="ph-title">${esc(A.navNames[page] || '')}</h1>`;
    let middle = '';
    if (page === 'library') {
      const hint = s.instrument === 'drum' && s.librarySource === 'full' ? '搜索曲名或歌手' : '搜索曲名或风格';
      middle = `<label class="search ph-search">${icon('search')}<input id="song-search" type="search" aria-label="${hint}" placeholder="${hint}" value="${esc(s.query)}"></label>`;
    } else if (page === 'lessons') middle = P('course').meterHTML ? P('course').meterHTML() : '';
    else if (page === 'leaderboard') middle = P('board').topbarHTML ? P('board').topbarHTML() : '';
    return `<header class="topbar ph-top"${from}>${lead}${middle}<div class="top-actions">${A.topActionsHTML()}</div></header>`;
  }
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
      // 我的收藏 is the filter 已收藏 of app.js (filteredSongs, pianoFiltered), for this instrument's songs.
      const filters = ['全部', ...new Set((piano ? A.pianoSongs : A.songs).map((x) => x.genre)), '已收藏'];
      tabs += `<div class="ph-chips" role="group" aria-label="${piano ? '钢琴曲目分类' : '曲库分类'}">${filters.map((f) =>
        `<button type="button" class="chip${s.filter === f ? ' active' : ''}${f === '已收藏' ? ' ph-fav-chip' : ''}" data-filter="${esc(f)}" aria-pressed="${s.filter === f}">${f === '已收藏'
          ? `${icon('heart')}<span>我的收藏</span><span class="ph-chip-count" id="wanted-count">${favoriteCount()}</span>` : esc(f)}</button>`).join('')}</div>`;
      if (piano) {
        tabs += `<button type="button" class="ph-entry" data-action="piano-free">${icon('piano')}<span>自由弹奏</span></button>${tipHTML(pianoInfoHTML(), '钢琴说明')}`;
      } else {
        tabs += `<button type="button" class="ph-sort" data-ph-sort aria-haspopup="menu" aria-expanded="false" aria-label="曲目排序：${sortName(s.sort)}">${icon('sort')}<span aria-hidden="true">${sortName(s.sort)}</span></button>`;
      }
    }
    shownFilter = s.filter;
    fitLater();
    return `<div class="ph-lib instrument-view" data-instrument="${piano ? 'piano' : 'drum'}"><div class="ph-tabs">${tabs}</div><div class="ph-list" id="ph-list">${listHTML()}</div></div>`;
  }
  // ---- 排序: the drum library's order, picked in a small menu under its button (a native <select> opens the
  // system's own white list on Android) ----
  const SORTS = [
    ['recommended', '推荐', '推荐顺序', '先练入门的，再往难的走'],
    ['title', '曲名', '按曲名', '按名字排，方便找歌'],
    ['tempo', '由慢到快', '速度由慢到快', '从慢歌练起，BPM 由低到高'],
  ];
  const sortName = (value) => (SORTS.find(([v]) => v === value) || SORTS[0])[1];
  let sortMenu = null, sortFor = null;
  function closeSort(focus) {
    if (!sortMenu || sortMenu.hidden) return false;
    sortMenu.hidden = true;
    if (sortFor) {
      sortFor.setAttribute('aria-expanded', 'false');
      if (focus && sortFor.isConnected) sortFor.focus({ preventScroll: true });
    }
    sortFor = null;
    return true;
  }
  function openSort(button) {
    if (sortFor === button && sortMenu && !sortMenu.hidden) { closeSort(); return; }
    closeTip();
    if (!sortMenu) {
      sortMenu = document.createElement('div');
      sortMenu.className = 'ph-sort-menu';
      sortMenu.id = 'ph-sort-menu';
      sortMenu.setAttribute('role', 'menu');
      sortMenu.setAttribute('aria-label', '曲目排序');
      document.body.appendChild(sortMenu);
    }
    const current = A.state.sort;
    sortMenu.innerHTML = `<div class="ph-sort-head">${icon('sort')}排序方式</div>${SORTS.map(([value, , name, note]) =>
      `<button type="button" role="menuitemradio" aria-checked="${value === current}" data-ph-sort-pick="${value}"><span class="ph-sort-text"><b>${name}</b><small>${note}</small></span><i class="ph-sort-tick" aria-hidden="true">${A.icon('check')}</i></button>`).join('')}`;
    sortMenu.hidden = false;
    sortFor = button;
    button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-controls', sortMenu.id);
    // Under the button, its right edge on the button's, kept on the screen.
    const r = button.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    const width = sortMenu.offsetWidth, height = sortMenu.offsetHeight;
    const left = Math.max(8, Math.min(vw - width - 8, r.right - width));
    const top = r.bottom + 6 + height <= vh - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - height);
    sortMenu.style.left = `${Math.round(left)}px`;
    sortMenu.style.top = `${Math.round(top)}px`;
    sortMenu.style.transformOrigin = `${Math.round(r.right - left - r.width / 2)}px ${top > r.top ? 0 : height}px`;
    const on = sortMenu.querySelector('[aria-checked="true"]') || sortMenu.querySelector('button');
    if (on) on.focus({ preventScroll: true });
  }
  function pickSort(value) {
    closeSort(true);
    if (!SORTS.some(([v]) => v === value) || A.state.sort === value) return;
    A.state.sort = value;
    const button = document.querySelector('.ph-sort');
    if (button) button.setAttribute('aria-label', `曲目排序：${sortName(value)}`);
    refreshList();
  }

  // Saved songs of the instrument shown (app.js favoriteCount counts the drum songs only); the drum's include its
  // saved full tracks.
  const favoriteCount = () => {
    const s = A.state;
    if (s.instrument === 'piano') return A.pianoSongs.filter((x) => s.favorites.includes(x.id)).length;
    return A.songs.filter((x) => s.favorites.includes(x.id)).length + savedFull('').length;
  };
  // The chip row fades at an edge only where there is more to scroll to; a chip picked out of sight scrolls in.
  let shownFilter = null;
  function chipEdges(reveal) {
    const row = document.querySelector('.ph-chips');
    if (!row) return;
    const active = reveal && row.querySelector('.chip.active');
    if (active) {
      const r = row.getBoundingClientRect(), a = active.getBoundingClientRect();
      if (a.right > r.right - 20) row.scrollLeft += a.right - r.right + 20;
      else if (a.left < r.left + 20) row.scrollLeft -= r.left + 20 - a.left;
    }
    const max = row.scrollWidth - row.clientWidth;
    row.classList.toggle('more-r', max > 1 && row.scrollLeft < max - 1);
    row.classList.toggle('more-l', max > 1 && row.scrollLeft > 1);
  }
  // A row too narrow for all of it (the smallest phones): the second line drops the artist or the keys first, then
  // a tag keeps only its mark (the style's tag for the name, 入门 for the second line). The name is never cut while
  // they can make room.
  function fitRows() {
    const list = document.getElementById('ph-list');
    if (!list) return;
    const over = (el) => !!el && el.scrollWidth > el.clientWidth + 1;
    for (const row of list.querySelectorAll('.ph-row')) {
      row.classList.remove('fit-meta', 'fit-title', 'fit-lead');
      if (over(row.querySelector('.ph-wide'))) row.classList.add('fit-meta');
      if (over(row.querySelector('.ph-row-title strong'))) row.classList.add('fit-title');
      if (over(row.querySelector('.ph-meta'))) row.classList.add('fit-lead');
    }
  }
  const fitLater = () => requestAnimationFrame(() => { chipEdges(true); fitRows(); });
  // A row: the name with how hard it is and its style; under it the tempo and the length; a heart on the right.
  let popId = null;   // the heart just tapped: it pops as the list draws again
  const heartHTML = (id, title) => {
    const saved = A.state.favorites.includes(id);
    return `<button type="button" class="favorite ph-side ph-fav${saved ? ' saved' : ''}${popId === id ? ' pop' : ''}" data-favorite="${esc(id)}" aria-label="${saved ? '取消收藏' : '收藏'} ${esc(title)}" aria-pressed="${saved}">${icon('heart')}</button>`;
  };
  function rowHTML({ open, cover, coverId, title, tags, facts, side }) {
    return `<article class="ph-row"><button type="button" class="ph-row-main" ${open} aria-label="打开 ${esc(title)}"><span class="ph-cover cover-wrap"${coverId ? ` data-cover-id="${esc(coverId)}"` : ''}><img src="${cover}" alt="" width="40" height="40" loading="lazy">${coverId ? A.championHTML(coverId) : ''}</span>`
      + `<span class="ph-row-text"><span class="ph-row-title"><strong>${esc(title)}</strong>${tags}</span><span class="ph-meta">${facts}</span></span></button>${side || ''}</article>`;
  }
  // A full track (免费整曲, and the drum's 我的收藏): on the right 跟打 (play along freely, without the hints) and its
  // heart. It is saved under app.js's item id of the track (full-<id>).
  const fullId = (t) => `full-${t.id}`;
  function fullRowHTML(t) {
    const guided = !!A.fullItem(t.id);
    return rowHTML({
      open: guided ? `data-full-guided="${esc(t.id)}"` : `data-full-track="${esc(t.id)}"`, cover: A.cover(t.cover), coverId: t.internal ? '' : `full-${t.id}`,
      title: t.title, tags: `${genrePill(t.genre || '完整音乐')}${t.internal ? pill('', 'warn', '内部演示') : ''}`,
      facts: `${tempoHTML(t.bpm, t.duration)}<span class="ph-fact ph-wide">${esc(t.artist)}</span>`,   // the artist gives way first on a narrow row
      side: `${guided ? `<button type="button" class="ph-go" data-full-track="${esc(t.id)}" aria-label="自由跟打：${esc(t.title)}" title="自由跟打（不看鼓点，不评分）">${icon('drums')}<span>跟打</span></button>` : ''}${heartHTML(fullId(t), t.title)}`,
    });
  }
  const savedFull = (query) => {
    const q = String(query || '').trim().toLowerCase();
    return fullTracks().filter((t) => A.state.favorites.includes(fullId(t)) && `${t.title} ${t.artist} ${t.genre || ''}`.toLowerCase().includes(q));
  };
  // An empty list: a round mark, a line in bold and one under it (and a button), in the middle of the list's box.
  const hintHTML = (mark, title, line = '', tone = '', extra = '') =>
    `<div class="ph-hint${tone}"><span class="ph-hint-mark">${icon(mark)}</span><b>${title}</b>${line ? `<span class="ph-hint-line">${line}</span>` : ''}${extra}</div>`;
  function listHTML() {
    const s = A.state, piano = s.instrument === 'piano', full = !piano && s.librarySource === 'full';
    let rows = [];
    if (full) {
      const q = s.query.trim().toLowerCase();
      rows = fullTracks().filter((t) => !q || `${t.title} ${t.artist} ${t.genre || ''}`.toLowerCase().includes(q)).map(fullRowHTML);
    } else if (piano) {
      rows = A.pianoFiltered().map((x) => rowHTML({
        open: `data-piano-song="${esc(x.id)}"`, cover: A.cover(x.id), title: x.title, tags: `${levelHTML(x.level)}${genrePill(x.genre)}`,
        facts: `${tempoHTML(x.bpm, A.songDuration(x))}${(A.pianoKeyRange(x) && `<span class="ph-fact ph-wide">${glyph('keys')}${esc(A.pianoKeyRange(x))}</span>`) || ''}`,
        side: heartHTML(x.id, x.title),
      }));
    } else {
      rows = A.filteredSongs().map((x) => rowHTML({
        open: `data-song="${esc(x.id)}"`, cover: A.cover(x.cover), coverId: x.id, title: x.title, tags: `${levelHTML(x.level)}${genrePill(x.genre)}`,
        facts: `${tempoHTML(x.bpm, A.songDuration(x))}${x.id === A.starterSong ? pill('spark', 'hot', '入门') : ''}`,
        side: heartHTML(x.id, x.title),
      }));
      if (s.filter === '已收藏') rows.push(...savedFull(s.query).map(fullRowHTML));   // after the songs
    }
    popId = null;
    if (rows.length) return rows.join('');
    if (full && s.query.trim() && fullTracks().length) return hintHTML('search', '没有找到匹配的歌曲', '换个曲名或歌手试试', '', '<button type="button" class="ph-link" data-action="reset-search">查看全部歌曲</button>');
    if (full) return hintHTML('headphones', '完整歌曲正在准备中');
    if (s.filter === '已收藏' && !s.query.trim()) return hintHTML('heart', '还没有收藏的歌', `点歌曲右边的 ${icon('heart')} 收藏，下次在这里直接找到`, ' fav');
    return hintHTML('search', s.filter === '已收藏' ? '收藏里没有匹配的曲目' : '没有找到匹配的曲目', '换个曲名或风格试试', '',
      '<button type="button" class="ph-link" data-action="reset-search">查看全部曲目</button>');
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
    return `<p>无需账号，播放完整歌曲。鼓点方块落到判定线时敲对应的鼓；右边的「跟打」是不看提示、自由跟打。点 ♡ 收藏，在「原创跟练」的「我的收藏」里也能找到。</p><p>鼓点提示由 JQTempo 按录音的拍子编配，用于练习，不是原曲的官方鼓谱。自由跟打不评分。</p>${items.map((t) => `<p class="ph-credit">${credit(t)}</p>`).join('')}`;
  }
  const pianoInfoHTML = () => `<p>Do Re Mi Fa Sol La Si Do，八个键从左到右排开。键盘上按 ${esc(A.pianoKeyHint)}，或直接点琴键。</p><p>${A.pianoSongs.length} 首曲目：公版旋律和原创练习曲，都按八个键编配；鼓垫上标着 1 到 7 和 1↑，跟着数字弹即可。想按章节练，去「闯关」。</p>`;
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
    if (wanted) wanted.textContent = favoriteCount();
    const sort = document.querySelector('.ph-sort span');
    if (sort) sort.textContent = sortName(A.state.sort);
    chipEdges(A.state.filter !== shownFilter);
    shownFilter = A.state.filter;
    fitRows();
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
    // Under the name, as in the song's row: where it is (a lesson), 易 / 中 / 难, the style, the tempo and the length.
    const meta = `${place ? `<span class="ph-fact">${esc(place)}</span>` : ''}${lesson || full ? '' : levelHTML(item.level)}${genrePill(genre)}${tempoHTML(item.bpm, duration)}`;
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
    return `<div class="ph-panel${piano ? ' piano' : ''}"><div class="ph-panel-head"><img src="${A.cover(item.cover || item.id)}" alt="" width="60" height="60"><div class="ph-panel-title"><h2 id="dialog-title">${esc(item.title)}</h2><p class="ph-meta">${meta}</p></div>${board}<div class="ph-panel-tools">${tipHTML(info.join(''), '这首曲子的说明')}<button type="button" class="icon-btn ph-x" data-action="close-dialog" aria-label="关闭">${icon('close')}</button></div></div>`
      + `<div class="ph-opts">${rows.join('')}</div>${A.dialogCircleHTML()}`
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

  // ---- what app.js asks ---------------------------------------------------------------------------------------
  function pageHTML(page) {
    if (page === 'library') return libraryHTML();
    if (page === 'lessons' && P('course').lessonsHTML) return P('course').lessonsHTML();
    if (page === 'history' && P('course').myHTML) return P('course').myHTML();
    if (page === 'leaderboard' && P('board').boardHTML) return P('board').boardHTML();
    return null;
  }
  // Called as a page is drawn: a popover belongs to the page it was opened on.
  function settle() { closeTip(); closeSort(); }
  // The Android back button: a popover, a dialog the app's host does not know (the account, a circle's), then a
  // secondary page goes back to its parent. true: handled.
  function back() {
    if (!on() || !A) return false;
    if (closeTip() || closeSort(true)) return true;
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
    if (page === 'lessons' && P('course').closeChapter && P('course').closeChapter()) return true;
    if (page === 'history' && view.my) { view.my = null; A.render(); return true; }
    if (page === 'leaderboard' && view.circles && P('board').showCircles) { P('board').showCircles(false); return true; }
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
    if (tip) { closeSort(); openTip(tip); return; }
    if (pop && !pop.hidden && !target.closest('.ph-pop')) closeTip();
    const pick = target.closest('[data-ph-sort-pick]');
    if (pick) { event.stopPropagation(); pickSort(pick.dataset.phSortPick); return; }
    const sortButton = target.closest('[data-ph-sort]');
    if (sortButton && A) { event.stopPropagation(); openSort(sortButton); return; }
    if (sortMenu && !sortMenu.hidden && !target.closest('.ph-sort-menu')) closeSort();
    if (!A || !on()) return;
    const button = target.closest('button');
    if (!button) return;
    // A heart of the list: app.js saves it and draws the list again (refreshList), where this one pops.
    if (button.dataset.favorite && button.closest('.ph-list')) popId = button.dataset.favorite;
    if (button.hasAttribute('data-phone-back')) { back(); return; }
    // 返回我的 on 听回放 goes back to the list of works it was opened from, as the back button does.
    if (A.state.page === 'work' && button.dataset.nav === 'history' && button.closest('.page-heading')) view.my = 'works';
    if (button.dataset.phoneChapter != null && P('course').toggleChapter) { P('course').toggleChapter(Number(button.dataset.phoneChapter)); return; }
    if (button.dataset.phoneMy) { view.my = button.dataset.phoneMy; A.render(); window.scrollTo(0, 0); return; }
    if (button.hasAttribute('data-phone-circles') && P('board').showCircles) { P('board').showCircles(!view.circles); return; }
    // A circle picked on 圈子 shows its board (leaderboard.js changes the board as on a computer).
    if (view.circles && button.dataset.lbScope && button.closest('.lb-circles') && P('board').showCircles) P('board').showCircles(false);
    // The rail goes to a page's own first screen; on the page already shown, back to it from a secondary page.
    if (button.closest('.sidebar') && button.dataset.nav) {
      const open = view.my != null || view.circles;
      view.my = null; view.circles = false;
      if (open && button.dataset.nav === A.state.page) A.render();
    }
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && (closeTip() || closeSort(true))) { event.stopPropagation(); return; }
    // ↑ ↓ move between the menu's three choices
    if (sortMenu && !sortMenu.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && sortMenu.contains(document.activeElement)) {
      const items = [...sortMenu.querySelectorAll('[data-ph-sort-pick]')], i = items.indexOf(document.activeElement);
      const next = items[(i + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length];
      if (next) { next.focus({ preventScroll: true }); event.preventDefault(); }
    }
  }, true);
  // A scroll of the page under it closes it (not one still settling from the tap that opened it, nor one inside it).
  window.addEventListener('resize', () => { closeTip(); closeSort(); if (on()) { chipEdges(false); fitRows(); } });
  document.addEventListener('scroll', (event) => {
    if (event.target instanceof Element && event.target.classList.contains('ph-chips')) chipEdges(false);
    if (Date.now() - popAt > 400 && !(event.target instanceof Element && event.target.closest('.ph-pop'))) closeTip();
    if (!(event.target instanceof Element && event.target.closest('.ph-sort-menu'))) closeSort();
  }, true);

  // Turning into or out of phone landscape draws the page again in the other layout (not a running game or free
  // play, whose layout is the style sheet's alone), and the song's panel with it.
  function relayout() {
    closeTip();
    closeSort();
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
  // A page module (phone-course.js, phone-board.js) is handed the shared pieces and gives back what it draws.
  function register(name, make) {
    pages[name] = make({ get A() { return A; }, view, on, icon, esc, svg, tipHTML, closeTip, EXTRA }) || {};
  }
  window.BeatPhoneUI = { on, attach, register, settle, back, topbarHTML, pageHTML, refreshList, itemPanelHTML, difficulty, setDifficulty, guestNotice, tipHTML };
})();
