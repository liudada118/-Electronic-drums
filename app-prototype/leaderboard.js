// BeatLeaderboard: the leaderboard page. For every song that has a board: the public board or one of my circles'
// boards, for one difficulty and one speed, this week or of all time; a podium with crowns for the first three; where
// I stand and how far it is to the next place (also below the hundred places a board lists); the circles themselves
// (join, create, invite code, members, leave, who may join) and the public circles suggested to someone without one.
// app.js hands it a container and the songs (mount / unmount); every answer comes from BeatAccount, and every name in
// it is escaped here.
(function (root) {
  'use strict';
  if (!root || !root.document) return;

  const DAY = 86400 * 1000;
  const CHINA = 8 * 3600 * 1000;      // the weekly boards start again on Monday 00:00, China time (UTC+8)
  const FRESH = 60 * 1000;            // a board read in the last minute is shown without asking again
  const DOUBLE = 400;                 // ms: a press this soon after the one that asked for a confirmation is the second click of a double click (as in app.js)
  const TOP = 100;                    // the best score there is: nobody passes it, at the same score whoever got there first stands higher
  const LIST = 100;                   // a board lists its first hundred places; my own place below them comes with my best
  // Every song has a board per difficulty and speed: a score only meets scores played the same way.
  const DIFFICULTIES = [['easy', '基础'], ['normal', '进阶']];
  // The two sides of the mat: every song belongs to one of them (app.js gives each item its instrument).
  const INSTRUMENTS = [['drum', '架子鼓'], ['piano', '钢琴']];
  const SPEEDS = [1];   // one speed only (原速): the speed switch is not drawn
  const FIRST_DIFFICULTY = 'easy', FIRST_SPEED = 1;   // the board shown until a run of mine picks another: 基础 · 1× (the cover's key too)
  const CAP_MIN = 2, CAP_MAX = 200, CAP_FIRST = 50;   // a circle open to recommendations takes a set number of people
  const esc = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const initial = name => Array.from(String(name || '').trim())[0] || '?';
  const hue = id => (Math.abs(Number(id) || 0) * 137) % 360;
  const reducedMotion = () => Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const diffLabel = id => (DIFFICULTIES.find(([key]) => key === id) || DIFFICULTIES[0])[1];
  const speedLabel = speed => `${speed}×`;

  const PATHS = {
    play: 'm9 5 11 7-11 7z',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3.2 3.2 3.2 14.8 0 18M12 3c-3.2 3.2-3.2 14.8 0 18',
    users: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 19v-1a4 4 0 0 0-3-3.9M15.5 3.6a3.5 3.5 0 0 1 0 6.8',
    plus: 'M12 5v14M5 12h14',
    copy: 'M9 9h10v10H9zM5 15V5h10',
    bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
    retry: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    flame: 'M12 22c4 0 7-2.8 7-7 0-3-1.6-5.6-3.6-7.4.1 1.7-.6 3.3-1.9 4C13.9 8.4 12 5 9 2.5c.3 3-1.5 5.4-3 7.2C4.7 11.3 5 13 5 15c0 4.2 3 7 7 7z',
    lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
    star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
    chevron: 'm9 5 7 7-7 7',
    info: 'M12 8v1M12 12v5M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    close: 'm6 6 12 12M18 6 6 18',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4'
  };
  const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
  const crown = rank => `<svg class="lb-crown" viewBox="-6 -8 76 62" aria-hidden="true"><path d="M7 43 1 13l16.5 12L32 2l14.5 23L63 13l-6 30z"/><rect x="7" y="45" width="50" height="7" rx="2.5"/><circle cx="1" cy="12" r="5"/><circle cx="32" cy="1" r="5.5"/><circle cx="63" cy="12" r="5"/><circle class="lb-gem" cx="32" cy="31" r="${rank === 1 ? 5.5 : 4.5}"/></svg>`;

  // The week the weekly boards count: from Monday 00:00 China time to the next one.
  function nextReset(now) {
    const local = new Date(now + CHINA);
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    return midnight + (((8 - local.getUTCDay()) % 7) || 7) * DAY - CHINA;
  }
  const weekStart = now => nextReset(now) - 7 * DAY;
  function countdown(now) {
    let left = Math.max(0, Math.floor((nextReset(now) - now) / 1000));
    const days = Math.floor(left / 86400);
    left %= 86400;
    const two = n => String(n).padStart(2, '0');
    return `${days} 天 ${two(Math.floor(left / 3600))}:${two(Math.floor(left % 3600 / 60))}:${two(left % 60)}`;
  }

  // Kept across mounts: app.js draws the whole page again on many occasions (sign-in, navigation, ...).
  // scope: 'public' or 'circle:<id>'; difficulty / speed: which of the song's boards; circles: my circles (null until
  // read); circle: the open one with its members; recommend: public circles suggested while I have none (null until
  // read), recFailed: that list could not be read, recBusy: the id of the one being joined; joinOpen: the join / create
  // card unfolded although I already have circles; circleDraft: { id, visibility, memberCap } changed but not saved;
  // confirm: a press that waits for its second press ('quit', 'kick:<id>'), armed at armedAt; notice: { where, kind,
  // text }; lastRun: the id of my latest run when the page was last drawn; circlesFailed / membersFailed: a list that
  // could not be read. instrument: the side whose songs the song picker offers; picked: the song last chosen on each
  // side; open: the picker unfolded ('songs' or 'scopes', at most one), find: what each picker's search field holds.
  const view = { owner: null, onBoard: null, scope: 'public', item: '', instrument: 'drum', picked: {}, open: '', find: { songs: '', scopes: '' }, period: 'week', difficulty: FIRST_DIFFICULTY, speed: FIRST_SPEED, dialog: null,
    lastRun: undefined, circles: null, circle: null, recommend: null, recFailed: false, recBusy: false, joinOpen: false, circleDraft: null,
    circleSaving: 0, confirm: '', armedAt: 0, notice: null, drafts: {}, focusCircles: false, highlight: false, circlesFailed: false, membersFailed: 0 };
  const cache = new Map();            // `${scope}|${item}|${difficulty}|${speed}|${period}` -> { at, board, best, animate }
  const tickets = { board: 0, circles: 0, circle: 0, recommend: 0 };
  let host = null, opts = null, current = null, unsubscribe = null, timer = 0, frame = 0, resetAt = 0, highlightTimer = 0;

  const account = () => (opts && opts.account) || null;
  const signedIn = () => Boolean(account() && account().configured && account().user);
  const myId = () => (signedIn() ? account().user.id : 0);
  const items = () => (opts && Array.isArray(opts.items) ? opts.items : []);
  const itemOf = id => items().find(item => item.id === id) || null;
  const instrumentOf = item => (item && item.instrument === 'piano' ? 'piano' : 'drum');
  const shelf = side => items().filter(item => instrumentOf(item) === side);
  // A title matches when it contains what was typed (letters in any case).
  const songHit = (item, query) => !query || String(item.title).toLowerCase().includes(query);
  const findOf = name => view.find[name].trim().toLowerCase();
  const circleId = scope => (typeof scope === 'string' && scope.startsWith('circle:') ? Number(scope.slice(7)) : 0);
  const circleOf = id => (view.circle && view.circle.id === id ? view.circle : (view.circles || []).find(c => c.id === id) || null);
  const keyOf = () => `${view.scope}|${view.item}|${view.difficulty}|${view.speed}|${view.period}`;
  const visibilityOf = circle => (circle && (circle.visibility === 'public' || circle.visibility === 'featured') ? circle.visibility : 'private');
  // On the public board my runs only count when I take part in it; a circle board shows every member.
  const counted = () => Boolean(circleId(view.scope) || (signedIn() && account().user.onBoard));

  // ---- what is drawn --------------------------------------------------------------------------------------------

  function headHTML() {
    return `<header class="lb-head">
      <div><h1>排行榜</h1><p class="lb-head-note">${SPEEDS.length > 1 ? '同一首歌、同一难度、同一速度' : '同一首歌、同一难度'}的成绩排在一起，每人只算最好的一次。本周榜在每周一 0:00（北京时间）重新开始，同分时先到先排。</p></div>
      <div class="lb-reset"><span>本周榜</span><strong data-lb-countdown>${countdown(Date.now())}</strong><small>后结算</small></div>
    </header>`;
  }
  // The board's scope (全站榜, my circles), folded like the song into one button; unfolded, a search over the circles.
  // 加入 / 新建圈子 and 重新加载 are not searched: they are always there. On a phone in landscape phone-board.js shows
  // the chips in its own picker.
  function scopesHTML() {
    const query = findOf('scopes'), open = view.open === 'scopes';
    const named = [['public', '全站榜', icon('globe'), '']].concat((view.circles || []).map(c => ['circle:' + c.id, c.name, icon('users'), `<small style="width:47px">${c.memberCount} 人</small>`]));
    const chips = named.map(([scope, name, mark, extra]) => {
      const on = view.scope === scope;
      return `<button class="lb-chip${on ? ' active' : ''}" type="button" data-lb-scope="${esc(scope)}" data-lb-find="${esc(name)}" aria-pressed="${on}"${hitName(name, query) ? '' : ' hidden'}>${mark}<span>${esc(name)}</span>${extra}</button>`;
    });
    // Not read (no network): the circles are not shown as if I had none.
    if (view.circlesFailed) chips.push(`<button class="lb-chip lb-chip-retry" type="button" data-lb-circles>${icon('retry')}<span>圈子列表没有加载出来</span><small>重新加载</small></button>`);
    chips.push(`<button class="lb-chip lb-chip-add" type="button" data-lb-manage>${icon('plus')}<span>加入 / 新建圈子</span></button>`);
    const circle = circleOf(circleId(view.scope)), shown = named.filter(([, name]) => hitName(name, query)).length;
    const label = view.scope === 'public' ? '全站榜' : circle ? circle.name : '圈子榜';
    return foldHTML('scopes', `<span class="lb-fold-mark">${icon(view.scope === 'public' ? 'globe' : 'users')}</span>`, label,
      `<div class="lb-scope-list">${chips.join('')}</div>`, shown, named.length);
  }
  // One folded picker: the button that holds the choice, and under it (unfolded) the search, the choices and a line
  // for a search that finds nothing.
  const FOLDS = { songs: ['选择歌曲', '搜索歌曲名', '首'], scopes: ['选择榜单', '搜索圈子名', '个'] };
  function foldHTML(name, mark, label, list, shown, total) {
    const [title, find, unit] = FOLDS[name], open = view.open === name, query = view.find[name].trim();
    return `<button type="button" class="lb-fold" data-lb-fold="${name}" aria-expanded="${open}" aria-controls="lb-${name}-panel">`
      + `${mark}<span class="lb-fold-text"><small>${title}</small><strong>${esc(label)}</strong></span>${icon('chevron')}</button>`
      + `<div class="lb-fold-panel" id="lb-${name}-panel"${open ? '' : ' hidden'}>`
      + `<div class="lb-fold-tools"><strong>${title}</strong><label class="lb-fold-search">${icon('search')}<input type="search" data-lb-find-input="${name}" value="${esc(view.find[name])}" placeholder="${find}" aria-label="${find}" autocomplete="off" enterkeyhint="search"></label>`
      + `<span class="lb-fold-count">${countText(query, shown, total, unit)}</span></div>${list}`
      + `<p class="lb-fold-none"${shown ? ' hidden' : ''}>${esc(noneText(query))}</p></div>`;
  }
  const hitName = (text, query) => !query || String(text).toLowerCase().includes(query);
  const countText = (query, shown, total, unit) => (query ? `${shown} / ${total} ${unit}` : `${total} ${unit}`);
  const noneText = query => `没有找到「${query}」，换个字试试`;
  function periodsHTML() {
    return `<div class="lb-periods" role="group" aria-label="榜单周期">${[['week', '本周榜'], ['all', '总榜']].map(([id, label]) =>
      `<button type="button" data-lb-period="${id}" class="${view.period === id ? 'active' : ''}" aria-pressed="${view.period === id}">${label}</button>`).join('')}</div>`;
  }
  // The key of the board: one difficulty and one speed.
  function filtersHTML() {
    const group = (label, name, value, choices) => `<div class="lb-filter-group" role="group" aria-label="${label}"><span class="lb-filter-label" aria-hidden="true">${label}</span>${choices.map(([id, text, spoken]) => {
      const on = String(id) === String(value);
      return `<button type="button" data-lb-${name}="${id}" class="${on ? 'active' : ''}" aria-pressed="${on}"${spoken ? ` aria-label="${spoken}"` : ''}>${text}</button>`;
    }).join('')}</div>`;
    return group('难度', 'difficulty', view.difficulty, DIFFICULTIES)
      + (SPEEDS.length > 1 ? group('速度', 'speed', view.speed, SPEEDS.map(speed => [speed, speedLabel(speed), `${speed} 倍速`])) : '');
  }
  // The song is the board's selector, not the page's biggest picture: 架子鼓 / 钢琴, then the chosen song folded into
  // one button. Unfolded, it shows a search field over the songs of that side. On a phone in landscape the folded
  // button, the switch and the search are not drawn: phone-board.js offers the .lb-song buttons in its own picker.
  function instrumentsHTML() {
    const offered = INSTRUMENTS.filter(([id]) => shelf(id).length);
    if (offered.length < 2) return '';
    return `<div class="lb-instruments" role="group" aria-label="选择乐器">${offered.map(([id, label]) => {
      const on = id === view.instrument;
      return `<button type="button" class="lb-instrument${on ? ' on' : ''}" data-lb-instrument="${id}" aria-pressed="${on}">${label}</button>`;
    }).join('')}</div>`;
  }
  function songsHTML() {
    const list = shelf(view.instrument), chosen = itemOf(view.item), query = findOf('songs');
    const shown = list.filter(item => hitName(item.title, query)).length;
    const cover = item => (item && item.cover ? `<img src="${esc(item.cover)}" alt="" width="28" height="28" loading="lazy">` : '');
    const songs = list.map(item => {
      const on = item.id === view.item;
      return `<button class="lb-song${on ? ' active' : ''}" type="button" data-lb-item="${esc(item.id)}" data-lb-find="${esc(item.title)}" aria-pressed="${on}"${hitName(item.title, query) ? '' : ' hidden'}>${cover(item)}<span>${esc(item.title)}</span></button>`;
    }).join('');
    return instrumentsHTML() + foldHTML('songs', cover(chosen), chosen ? chosen.title : '还没有歌曲', `<div class="lb-song-list">${songs}</div>`, shown, list.length);
  }
  // The search filters the drawn choices in place: typing (an IME composition too) is never interrupted by a repaint.
  function filterFold(name) {
    const region = host && host.querySelector(`[data-lb-region="${name}"]`);
    if (!region) return;
    const query = findOf(name), choices = [...region.querySelectorAll('[data-lb-find]')];
    let shown = 0;
    choices.forEach(button => { const hit = hitName(button.dataset.lbFind, query); button.hidden = !hit; if (hit) shown += 1; });
    const none = region.querySelector('.lb-fold-none'), count = region.querySelector('.lb-fold-count');
    if (none) { none.hidden = shown > 0; none.textContent = noneText(view.find[name].trim()); }
    if (count) count.textContent = countText(query, shown, choices.length, FOLDS[name][2]);
  }

  function seatHTML(entry, rank, me) {
    if (!entry) {
      return `<li class="lb-seat lb-seat-${rank} vacant" aria-label="第 ${rank} 名，虚位以待"><div class="lb-crown-wrap">${crown(rank)}</div><span class="lb-halo"><span class="lb-avatar">?</span></span>`
        + `<strong class="lb-seat-name">虚位以待</strong><span class="lb-seat-score">等你来坐</span><div class="lb-pedestal"><span>${rank}</span></div></li>`;
    }
    const mine = entry.userId === me;
    return `<li class="lb-seat lb-seat-${rank}${mine ? ' me' : ''}" aria-label="第 ${rank} 名 ${esc(entry.nickname)} ${entry.score} 分"><div class="lb-crown-wrap">${crown(rank)}</div>`
      + `<span class="lb-halo"><span class="lb-avatar" style="--hue:${hue(entry.userId)}">${esc(initial(entry.nickname))}</span></span>`
      + `<strong class="lb-seat-name">${esc(entry.nickname)}${mine ? '<em>我</em>' : ''}</strong>`
      + `<span class="lb-seat-score"><b data-count="${entry.score}" aria-hidden="true">${entry.score}</b><span class="sr-only">${entry.score}</span>分</span><div class="lb-pedestal"><span>${rank}</span></div></li>`;
  }
  function rowHTML(entry, index, me, top) {
    const mine = entry.userId === me;
    const fresh = view.period === 'all' && entry.submittedAt && Date.parse(entry.submittedAt) >= weekStart(Date.now());
    const width = Math.max(4, Math.round(100 * entry.score / (top || 1)));
    return `<li class="lb-row${mine ? ' me' : ''}" style="--i:${Math.min(index, 14)}"><span class="lb-rank">${entry.rank}</span>`
      + `<span class="lb-avatar small" style="--hue:${hue(entry.userId)}">${esc(initial(entry.nickname))}</span>`
      + `<span class="lb-name">${esc(entry.nickname)}${mine ? '<em>我</em>' : ''}${fresh ? '<i class="lb-new">本周</i>' : ''}</span>`
      + `<span class="lb-meter" aria-hidden="true"><i style="width:${width}%"></i></span><b class="lb-score">${entry.score}</b></li>`;
  }
  function boardHeadHTML(count) {
    const item = itemOf(view.item), circle = circleOf(circleId(view.scope));
    const where = circle ? `圈子「${esc(circle.name)}」` : '全站';
    const many = count >= LIST ? ` · 显示前 ${LIST} 名` : count ? ` · ${count} 人上榜` : '';
    return `<div class="lb-board-head"><h2>${esc(item ? item.title : '')}</h2><span>${where} · ${diffLabel(view.difficulty)}${SPEEDS.length > 1 ? ` · ${speedLabel(view.speed)}` : ''} · ${view.period === 'week' ? '本周榜' : '总榜'}${many}</span></div>`;
  }
  // My own place when the list stops before it: the service still says where I stand.
  function pinnedRow(best, me) {
    const nick = (account().user && account().user.nickname) || '我';
    return `<li class="lb-row me"><span class="lb-rank">${best.rank}</span><span class="lb-avatar small" style="--hue:${hue(me)}">${esc(initial(nick))}</span>`
      + `<span class="lb-name">${esc(nick)}<em>我</em></span><span class="lb-meter" aria-hidden="true"><i style="width:${Math.max(4, Math.round(100 * best.score / TOP))}%"></i></span><b class="lb-score">${best.score}</b></li>`;
  }
  function boardHTML() {
    if (!current || current.loading) {
      return `${boardHeadHTML(0)}<ol class="lb-podium lb-loading" aria-label="正在加载排行榜">${[1, 2, 3].map(rank => `<li class="lb-seat lb-seat-${rank} vacant"><div class="lb-crown-wrap">${crown(rank)}</div><span class="lb-halo"><span class="lb-avatar"></span></span><strong class="lb-seat-name">&nbsp;</strong><span class="lb-seat-score">&nbsp;</span><div class="lb-pedestal"><span>${rank}</span></div></li>`).join('')}</ol>`;
    }
    if (current.error) {
      return `${boardHeadHTML(0)}<div class="lb-empty"><p>${esc(current.error)}</p><button class="btn secondary" type="button" data-lb-retry>${icon('retry')}重新加载</button></div>`;
    }
    const entries = current.board.entries, me = myId();
    const podium = `<ol class="lb-podium" aria-label="前三名">${[1, 2, 3].map(rank => seatHTML(entries[rank - 1], rank, me)).join('')}</ol>`;
    const rest = entries.slice(3);
    const optedOut = !circleId(view.scope) && !account().user.onBoard;
    const id = circleId(view.scope), circle = id ? circleOf(id) : null;
    const empty = !entries.length
      ? `<div class="lb-empty-stage"><div class="lb-empty-mark" aria-hidden="true">${crown(1)}</div>`
        + `<h3>${view.period === 'week' ? '本周' : '总榜'}的第一顶皇冠，等你来拿</h3>`
        + `<p>${optedOut ? '你已关闭全站榜，仍可参加圈子榜。' : id ? '先打出第一局，再邀请鼓友一起冲榜。' : '打出第一局，站上领奖台。'}</p>`
        + `<div class="lb-empty-actions">${circle && circle.inviteCode ? `<button class="btn secondary" type="button" data-lb-copy>${icon('copy')}复制邀请码</button>` : ''}${noticeHTML('board')}</div></div>`
      : '';
    const invite = entries.length > 0 && entries.length < 3
      ? `<div class="lb-board-invite"><span class="lb-invite-crown" aria-hidden="true">${crown(3)}</span><div><strong>还有 ${3 - entries.length} 个领奖台空位</strong><p>打一局这首歌，就能站上来。</p></div></div>`
      : '';
    const mineOnList = entries.some(e => e.userId === me);
    const best = current.best;
    const offlist = !mineOnList && best && best.rank > 0
      ? `<div class="lb-offlist"><p class="lb-offlist-note">榜上只显示前 ${LIST} 名，你的名次照样算数。</p><ol class="lb-list">${pinnedRow(best, me)}</ol></div>`
      : '';
    return `${boardHeadHTML(entries.length)}${podium}${invite}${empty}${offlist}${rest.length ? `<ol class="lb-list" start="4">${rest.map((e, i) => rowHTML(e, i, me, entries[0].score)).join('')}</ol>` : ''}`;
  }

  // 我的名次：整页第一眼要看的就是它。名次在左，差距在中间，右边只有一个「去冲榜」。
  function standingHTML(rank, label, line, detail, progress, extra = '') {
    return `<section class="lb-standing"><div class="lb-standing-board"><span class="lb-standing-label">${label}</span><div class="lb-standing-rank"><b>${rank}</b>${/^\d+$/.test(String(rank)) ? '<span>名</span>' : ''}</div></div>`
      + `<div class="lb-standing-body"><p class="lb-standing-line">${line}</p><p class="lb-standing-meta">${detail}</p>`
      + (progress == null ? '' : `<div class="lb-progress" aria-hidden="true"><i style="width:${progress}%"></i></div>`) + extra + `</div>`
      + `<button class="btn lb-standing-go" type="button" data-lb-play>${icon('bolt')}去冲榜</button></section>`;
  }
  // My place on the board that is showing, and what it takes to climb.
  function meHTML() {
    if (!current || current.loading) return standingHTML('—', '我的名次', '正在计算你的名次…', '榜单加载完就会显示。', null);
    if (current.error) return '';
    const user = account().user, entries = current.board.entries, best = current.best;
    const index = entries.findIndex(e => e.userId === user.id), mine = entries[index];
    const where = circleId(view.scope) ? '圈内名次' : view.period === 'week' ? '本周名次' : '总名次';
    if (mine) {
      const beaten = entries.length > 1 ? Math.round(100 * (entries.length - 1 - index) / (entries.length - 1)) : 100;
      let line, detail, progress;
      if (index === 0) {
        const second = entries[1];
        line = '<strong>王座是你的</strong>';
        detail = second ? `领先第二名「${esc(second.nickname)}」${mine.score - second.score} 分。最好成绩 ${mine.score} 分。` : `目前只有你上榜。最好成绩 ${mine.score} 分。`;
        progress = 100;
      } else if (entries[index - 1].score >= TOP) {
        const ahead = entries[index - 1];
        line = mine.score >= TOP ? '<strong>你也是满分</strong>' : `<strong>再拿 ${TOP - mine.score} 分</strong>就是满分`;
        detail = mine.score >= TOP ? `「${esc(ahead.nickname)}」比你先拿到 100 分，同分时先拿到的排在前面。` : `「${esc(ahead.nickname)}」已经拿到满分，同分时先拿到的排在前面。`;
        progress = Math.max(6, mine.score);
      } else {
        const ahead = entries[index - 1], need = ahead.score - mine.score + 1;
        line = `<strong>再拿 ${need} 分</strong>就能超过「${esc(ahead.nickname)}」`;
        detail = `升到第 ${ahead.rank} 名${ahead.rank <= 3 ? '，戴上皇冠' : ''}。最好成绩 ${mine.score} 分${beaten > 0 ? `，超过了 ${beaten}% 的上榜玩家` : ''}。`;
        progress = Math.max(6, Math.min(96, Math.round(100 * mine.score / (ahead.score + 1))));
      }
      return standingHTML(mine.rank, where, line, detail, progress);
    }
    let line, detail, extra = '';
    if (!circleId(view.scope) && !user.onBoard) {
      line = best ? `<strong>最好成绩 ${best.score} 分</strong>` : view.period === 'week' ? '<strong>这周还没有成绩</strong>' : '<strong>还没有成绩</strong>';
      detail = '你没有参加公开排行榜，成绩只显示在圈子排行榜上。';
      extra = '<button class="small-link lb-link" type="button" data-account="open">去「我的账号」参加公开排行榜</button>';
    } else if (best && best.rank > 0) {
      const last = entries[entries.length - 1];
      let progress = null;
      if (best.rank > LIST && last && last.score < TOP) {
        line = `<strong>再拿 ${Math.max(1, last.score - best.score + 1)} 分</strong>就能进前 ${LIST}`;
        detail = `榜上只显示前 ${LIST} 名，你的名次照样算数。最好成绩 ${best.score} 分。`;
        progress = Math.max(6, Math.min(96, Math.round(100 * best.score / (last.score + 1))));
      } else if (best.rank > LIST) {
        line = `<strong>榜上只显示前 ${LIST} 名</strong>`;
        detail = last ? `前 ${LIST} 名都是满分，同分时先拿到的排在前面。最好成绩 ${best.score} 分。` : `你的名次照样算数。最好成绩 ${best.score} 分。`;
      } else {
        line = '<strong>成绩正在上榜的路上</strong>';
        detail = '榜单还在更新，稍后刷新看看。';
      }
      return standingHTML(best.rank, where, line, detail, progress);
    } else if (best) {
      const last = entries[entries.length - 1];
      line = `<strong>最好成绩 ${best.score} 分</strong>`;
      detail = !last ? '成绩正在上榜的路上，稍后刷新看看。'
        : last.score >= TOP ? '榜上的人都是满分，同分时先拿到的排在前面。'
          : `榜上最后一名是 ${last.score} 分，再拿 ${Math.max(1, last.score - best.score + 1)} 分就能挤进来。`;
    } else {
      line = view.period === 'week' ? '<strong>这周还没有成绩</strong>' : '<strong>还没有成绩</strong>';
      detail = !entries.length ? '现在打一局，你就是第一名！'
        : entries.length < 3 ? '领奖台还有空位，打一局就能戴上皇冠。'
          : `第 3 名是 ${entries[2].score} 分，冲一冲就能戴上皇冠。`;
    }
    return standingHTML('—', '未上榜', line, detail, null, extra);
  }

  function noticeHTML(where) {
    const n = view.notice;
    return n && n.where === where ? `<p class="lb-notice ${n.kind}" role="${n.kind === 'error' ? 'alert' : 'status'}">${esc(n.text)}</p>` : '';
  }
  // Who may join, for the owner: by invite code only, or also recommended to people without a circle and joined
  // without the code, up to a member cap. A featured circle is the operators' choice and has no settings here.
  function circleSettingsHTML(circle) {
    const draft = view.circleDraft && view.circleDraft.id === circle.id ? view.circleDraft : null;
    const visibility = draft ? draft.visibility : circle.visibility === 'public' ? 'public' : 'private';
    const cap = draft && draft.memberCap !== undefined ? draft.memberCap : Number(circle.memberCap) > 0 ? circle.memberCap : CAP_FIRST;
    const saving = view.circleSaving === circle.id ? ' disabled' : '';
    const choice = (id, text) => `<button type="button" data-lb-visibility="${id}" class="${visibility === id ? 'active' : ''}" aria-pressed="${visibility === id}"${saving}>${text}</button>`;
    return `<form class="lb-circle-settings" data-lb-form="circle" novalidate><p class="lb-settings-label">谁能加入</p>`
      + `<div class="lb-filter-group" role="group" aria-label="谁能加入">${choice('private', '仅邀请码')}${choice('public', '公开推荐')}</div>`
      + (visibility === 'public' ? `<label class="lb-cap"><span>人数上限</span><input type="number" name="cap" data-lb-cap min="${CAP_MIN}" max="${CAP_MAX}" step="1" inputmode="numeric" value="${esc(cap)}"><span>人</span></label>` : '')
      + `<p class="lb-muted">${visibility === 'public' ? `其他玩家会在排行榜页看到这个圈子，不用邀请码也能直接加入，到人数上限（${CAP_MIN}–${CAP_MAX} 人）为止。` : '只有拿到邀请码的人能加入，人数不限。'}</p>`
      + `<button class="btn secondary" type="submit" data-lb-circle-save${saving}>${saving ? '正在保存…' : '保存'}</button>${noticeHTML('settings')}</form>`;
  }
  // The side card lists the circles I am in; the full detail (invite code, members, settings, leaving) opens in the
  // dialog below, so the column stays short and both columns can end on the same line.
  function circleRow(c) {
    const selected = circleId(view.scope) === c.id, visibility = visibilityOf(c);
    const note = visibility === 'featured' ? '精选' : visibility === 'public' ? '公开' : '';
    return `<li class="lb-circle-row${selected ? ' on' : ''}"><button class="lb-circle-pick" type="button" data-lb-scope="circle:${c.id}" aria-pressed="${selected}"><span class="lb-avatar small" style="--hue:${hue(c.id)}">${esc(initial(c.name))}</span>`
      + `<span class="lb-circle-row-copy"><strong>${esc(c.name)}</strong><small>${c.memberCount} 人${note ? ` · ${note}` : ''}</small></span><span class="lb-circle-chevron">${icon('chevron')}</span></button>`
      + `<button class="lb-circle-detail" type="button" data-lb-open-detail="${c.id}" aria-label="查看「${esc(c.name)}」的详情">${icon('users')}</button></li>`;
  }
  function circleHTML() {
    if (!view.circles) return '';
    if (!view.circles.length) {
      return `<div class="lb-col lb-mycircles empty"><div class="lb-card-head"><h2>${icon('users')}我的圈子</h2><span>还没有</span></div>`
        + `<p class="lb-muted">加入一个圈子，和鼓友一起比。</p><button class="btn lb-open-join" type="button" data-lb-open-join>${icon('plus')}加入 / 新建圈子</button>${noticeHTML('circle')}</div>`;
    }
    return `<div class="lb-col lb-mycircles"><div class="lb-card-head"><h2>${icon('users')}我的圈子</h2><span>${view.circles.length} 个</span></div>`
      + `<ul class="lb-circle-list" data-lb-fit>${view.circles.map(circleRow).join('')}</ul>`
      + `<button class="lb-open-join quiet" type="button" data-lb-open-join>${icon('plus')}加入 / 新建圈子</button>${noticeHTML('circle')}</div>`;
  }
  // The full detail in the dialog: invite code, members, the owner's visibility and cap, and leaving.
  function circleDetailHTML(circle) {
    const me = myId(), owner = circle.ownerId === me;
    const members = view.circle && view.circle.id === circle.id && Array.isArray(view.circle.members) ? view.circle.members : null;
    const memberCount = members ? members.length : Number(circle.memberCount) || 0;
    const memberRows = members
      ? members.map(m => {
        const press = view.confirm === 'kick:' + m.userId ? '确认移出' : '移出';
        const kick = owner && m.userId !== me
          ? `<button class="lb-kick" type="button" data-lb-kick="${m.userId}" aria-label="${press} ${esc(m.nickname)}">${press}</button>` : '';
        return `<li><span class="lb-avatar small" style="--hue:${hue(m.userId)}">${esc(initial(m.nickname))}</span><span class="lb-member-name">${esc(m.nickname)}${m.userId === circle.ownerId ? '<i>圈主</i>' : ''}${m.userId === me ? '<i class="me">我</i>' : ''}</span>${kick}</li>`;
      }).join('')
      : view.membersFailed === circle.id
        ? '<li class="lb-muted">成员名单没有加载出来<button class="lb-again" type="button" data-lb-members>重新加载</button></li>'
        : '<li class="lb-muted">正在加载成员…</li>';
    // Codes mix upper and lower case: shown in a type where I / l / 1 and O / 0 / o differ, in groups of four.
    const code = circle.inviteCode ? circle.inviteCode.match(/.{1,4}/g).map(part => `<span>${esc(part)}</span>`).join('') : '—';
    const quit = view.confirm === 'quit'
      ? `<div class="lb-confirm"><p>${owner ? '解散后，这个圈子和它的排行榜都会删除，邀请码也不能再用。' : '退出后你不再出现在这个圈子的排行榜上，想回来要重新输入邀请码。'}</p>`
        + `<div><button class="btn secondary" type="button" data-lb-cancel>先不了</button><button class="btn lb-danger" type="button" data-lb-quit>${owner ? '确认解散' : '确认退出'}</button></div></div>`
      : `<button class="lb-quit" type="button" data-lb-quit>${owner ? '解散圈子' : '退出圈子'}</button>`;
    const visibility = visibilityOf(circle), cap = Number(circle.memberCap) || 0;
    const badge = visibility === 'featured' ? `${icon('star')}精选`
      : visibility === 'public' ? `${icon('globe')}公开推荐 · ${cap > 0 ? `${memberCount >= cap ? '已满 ' : ''}${memberCount}/${cap}` : '人数不限'}`
        : `${icon('lock')}仅邀请码`;
    return `<div class="lb-dialog-head"><span class="lb-circle-badge ${visibility}">${badge}</span><h2 id="lb-dialog-title">${esc(circle.name)}</h2><p>${memberCount} 位成员${owner ? ' · 我建的' : ''}</p></div>`
      + (owner && visibility !== 'featured' ? circleSettingsHTML(circle) : '')
      + `<div class="lb-invite"><div><small>邀请码 · 区分大小写</small><strong>${code}</strong></div>${circle.inviteCode ? `<button class="btn secondary" type="button" data-lb-copy>${icon('copy')}复制</button>` : ''}</div>`
      + `<p class="lb-muted">发给家人、同学或朋友，他们在「加入圈子」里输入就能加入。邀请码一直有效。</p>`
      + `<ul class="lb-members">${memberRows}</ul>${noticeHTML('circle')}${quit}`;
  }
  function openCircleDialog(mode) {
    if (!host) return;
    view.dialog = mode === 'detail' ? 'detail' : 'join';
    view.notice = null;
    paint('join');
    const dialog = host.querySelector('#lb-circle-dialog');
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    }
    requestAnimationFrame(() => {
      const focus = host && host.querySelector('#lb-circle-dialog [data-lb-draft], #lb-circle-dialog .lb-dialog-close');
      if (focus) focus.focus({ preventScroll: true });
    });
  }
  function closeCircleDialog() {
    const dialog = host && host.querySelector('#lb-circle-dialog');
    if (dialog && dialog.open) dialog.close();
    view.dialog = null;
  }
  // Public circles the service suggests, always: with circles too, a new one is one press away. Nothing is joined
  // without a press; a list that could not be read says so instead of showing nothing.
  function recommendHTML() {
    const head = `<div class="lb-card-head"><h2>${icon('globe')}发现圈子</h2><span>公开推荐</span></div>`;
    const circles = view.recommend || [];
    if (circles.length) {
      const busy = view.recBusy ? ' disabled' : '';
      const cards = circles.map(circle => {
        const members = Number(circle.memberCount) || 0, cap = Number(circle.memberCap) || 0;
        const featured = visibilityOf(circle) === 'featured';
        return `<li class="lb-rec-card${featured ? ' featured' : ''}"><div class="lb-rec-head"><span class="lb-avatar small" style="--hue:${hue(circle.id)}">${esc(initial(circle.name))}</span>`
          + `<div class="lb-rec-copy"><h3>${esc(circle.name)}</h3><p><span class="lb-circle-badge ${featured ? 'featured' : 'public'}">${featured ? icon('star') : icon('globe')}${featured ? '精选' : '公开圈子'}</span>${members} 人${cap > 0 ? ` · 上限 ${cap} 人` : ''}</p></div></div>`
          + `<div class="lb-rec-actions"><button class="btn" type="button" data-lb-rec-join="${circle.id}" aria-label="加入「${esc(circle.name)}」"${busy}>${view.recBusy === circle.id ? '正在加入…' : '加入'}</button>`
          + `<button class="btn secondary" type="button" data-lb-rec-dismiss="${circle.id}" aria-label="暂不加入「${esc(circle.name)}」"${busy}>暂不加入</button></div></li>`;
      }).join('');
      return `<div class="lb-col lb-rec">${head}<p class="lb-muted">不用邀请码，点「加入」就能进圈一起比。</p><ul class="lb-rec-list" data-lb-fit>${cards}</ul>${noticeHTML('recommend')}<div class="lb-rec-foot">${icon('info')}<span>圈子排行榜单独计算，没参加公开榜的成员也在。邀请码一直有效。</span></div></div>`;
    }
    const foot = `<div class="lb-rec-foot">${icon('info')}<span>圈子排行榜单独计算，没参加公开榜的成员也在。邀请码一直有效。</span></div>`;
    if (view.recFailed) return `<div class="lb-col lb-rec">${head}<p class="lb-muted">推荐的圈子没有加载出来<button class="lb-again" type="button" data-lb-rec-retry>重新加载</button></p>${foot}</div>`;
    if (!view.recommend) return `<div class="lb-col lb-rec loading">${head}<p class="lb-muted">正在寻找公开圈子…</p>${foot}</div>`;
    return `<div class="lb-col lb-rec empty">${head}<p class="lb-muted">暂时没有可以加入的公开圈子，过一会儿再来看看。</p>${foot}</div>`;
  }
  // The dialog's content: the circle's detail when 详情 was pressed, otherwise the invite-code and new-circle forms.
  function joinHTML() {
    if (!view.dialog) return '';
    const id = circleId(view.scope), circle = id ? circleOf(id) : null;
    if (view.dialog === 'detail' && circle) return circleDetailHTML(circle);
    return `<div class="lb-dialog-head"><h2 id="lb-dialog-title">${icon('users')}加入或新建圈子</h2><p>和家人、同学组成圈子，圈子里有自己的排行榜，没参加公开榜的成员也在。</p></div>`
      + `<form class="lb-form" data-lb-form="join" novalidate><label><span>输入邀请码</span><span class="lb-inline"><input data-lb-draft="join" name="code" maxlength="16" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="12 位字母或数字，区分大小写" value="${esc(view.drafts.join || '')}"><button class="btn" type="submit">加入</button></span></label></form>`
      + `<form class="lb-form" data-lb-form="create" novalidate><label><span>新建圈子</span><span class="lb-inline"><input data-lb-draft="create" name="name" maxlength="30" autocomplete="off" placeholder="例如：周末鼓手团" value="${esc(view.drafts.create || '')}"><button class="btn secondary" type="submit">新建</button></span></label></form>`
      + `${noticeHTML('join')}`;
  }
  function guestHTML() {
    const seat = rank => `<li class="lb-seat lb-seat-${rank} vacant"><div class="lb-crown-wrap">${crown(rank)}</div><span class="lb-halo"><span class="lb-avatar">${icon('lock')}</span></span><strong class="lb-seat-name">登录后上榜</strong><span class="lb-seat-score">&nbsp;</span><div class="lb-pedestal"><span>${rank}</span></div></li>`;
    return `<div class="lb">${headHTML()}<section class="lb-board lb-guest"><ol class="lb-podium" aria-hidden="true">${[1, 2, 3].map(seat).join('')}</ol>`
      + `<div class="lb-guest-copy"><h2>登录后参加排行榜</h2><p>登录后，完成演奏时可以选择全网上榜，还能和家人、同学建圈子比一比。不登录也能照常玩，成绩只保存在这台设备上。</p>`
      + `<button class="btn" type="button" data-account="open">${icon('bolt')}登录 / 注册</button></div></section></div>`;
  }
  function pageHTML() {
    if (!account() || !account().configured) {
      return `<div class="lb">${headHTML()}<div class="lb-board lb-empty"><p>这个版本没有接入账号服务，排行榜暂时用不了。</p></div></div>`;
    }
    if (!signedIn()) return guestHTML();
    return `<div class="lb">
      ${headHTML()}
      <div data-lb-region="me">${meHTML()}</div>
      <section class="lb-board" aria-label="排行榜">
        <div class="lb-songs" data-lb-region="songs" role="group" aria-label="选择歌曲">${songsHTML()}</div>
        <div class="lb-scopes" data-lb-region="scopes">${scopesHTML()}</div>
        <div class="lb-controls"><div data-lb-region="periods">${periodsHTML()}</div><div data-lb-region="filters">${filtersHTML()}</div></div>
        <div data-lb-region="board">${boardHTML()}</div>
      </section>
      <section class="lb-circles" aria-label="圈子">
        <div data-lb-region="circle">${circleHTML()}</div>
        <div data-lb-region="recommend">${recommendHTML()}</div>
      </section>
      <dialog class="lb-dialog" id="lb-circle-dialog" aria-labelledby="lb-dialog-title"><div class="lb-dialog-card"><button class="lb-dialog-close" type="button" data-lb-dialog-close aria-label="关闭">${icon('close')}</button><div data-lb-region="join">${joinHTML()}</div></div></dialog>
      <p class="sr-only" data-lb-live aria-live="polite"></p></div>`;
  }

  const REGIONS = { scopes: scopesHTML, periods: periodsHTML, filters: filtersHTML, songs: songsHTML, board: boardHTML, me: meHTML,
    circle: circleHTML, recommend: recommendHTML, join: joinHTML };
  function keepDrafts() {
    if (host) host.querySelectorAll('[data-lb-draft]').forEach(el => { view.drafts[el.dataset.lbDraft] = el.value; });
  }
  // ---- the strips that scroll rather than grow ------------------------------------------------------------------
  // The two lists in the side column show three rows at a time and scroll the rest; a fade at the edge with more
  // beyond it says so when no scrollbar shows. (The board's scope is folded like the song: see scopesHTML.)
  const STRIPS = { circle: '.lb-circle-list', recommend: '.lb-rec-list' };
  const ANY_STRIP = Object.values(STRIPS).join(',');
  const SHOWN = 3;   // rows a side list shows before it scrolls
  // A list is drawn anew inside its region.
  function stripIn(name) {
    const region = host && host.querySelector(`[data-lb-region="${name}"]`);
    return region && region.querySelector(STRIPS[name]);
  }
  function edges(el) {
    el.classList.toggle('has-start', el.scrollTop > 1);
    el.classList.toggle('has-end', el.scrollTop < el.scrollHeight - el.clientHeight - 1);
  }
  // Three rows at a time, measured from the rows themselves: the two lists' rows differ, and a suggestion card grows
  // when its text wraps in a narrower column. offsetTop: not moved by the list's scroll or a card lifted on hover.
  function fitLists() {
    host.querySelectorAll('[data-lb-fit]').forEach(list => {
      const last = list.children[SHOWN - 1], more = list.children.length > SHOWN && last.offsetHeight > 0;
      const css = more ? root.getComputedStyle(list) : null;
      list.style.maxHeight = more ? `${last.offsetTop + last.offsetHeight + parseFloat(css.paddingBottom) + parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth)}px` : '';
      list.classList.toggle('lb-scrolls', more);
    });
  }
  // Moves only the list, never the page, and only when the row is out of sight in it.
  function reveal(strip, item) {
    const start = item.getBoundingClientRect().top - strip.getBoundingClientRect().top, size = item.getBoundingClientRect().height;
    if (start >= 0 && start + size <= strip.clientHeight) return;
    strip.scrollBy({ top: start < 0 ? start - 8 : start + size - strip.clientHeight + 8, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  // The chosen board's row in 我的圈子 is brought into view when the board changes, not at every repaint: a scroll of
  // my own stays where I left it. Not marked as shown before the row is there to show.
  function showChosen() {
    const strip = stripIn('circle'), region = strip && strip.closest('[data-lb-region]'), item = strip && strip.querySelector('.lb-circle-row.on');
    if (!strip || region.dataset.shown === view.scope || (!item && circleId(view.scope))) return;
    region.dataset.shown = view.scope;
    if (item) reveal(strip, item);
  }
  // After a repaint of any of them, a resize or a font arriving. kept: the lists' scroll from before their repaint.
  function settle(kept) {
    if (!host) return;
    fitLists();
    Object.keys(kept || {}).forEach(name => { const strip = stripIn(name); if (strip) strip.scrollTop = kept[name]; });
    showChosen();
    host.querySelectorAll(ANY_STRIP).forEach(edges);
  }
  function onScroll(event) {
    const el = event.target;
    if (el && el.nodeType === 1 && el.matches(ANY_STRIP)) edges(el);
  }
  const onResize = () => settle();

  // The control with the keyboard focus gets it back in its new copy (the same switch, the same member's 移出); from
  // 解散 / 退出 it goes to 先不了, and back; from 收起 to the folded row.
  const FOCUS_NEXT = { 'data-lb-quit': '[data-lb-cancel]', 'data-lb-cancel': '[data-lb-quit]', 'data-lb-collapse': '[data-lb-manage]' };
  function paint(...names) {
    if (!host) return;
    keepDrafts();
    const had = root.document.activeElement;
    const region = had && had !== host && host.contains(had) ? had.closest('[data-lb-region]') : null;
    const mark = region && names.includes(region.dataset.lbRegion) ? [...had.attributes].find(a => a.name.startsWith('data-lb-')) : null;
    const kept = {};
    names.forEach(name => {
      const el = host.querySelector(`[data-lb-region="${name}"]`);
      if (!el) return;
      const strip = STRIPS[name] && stripIn(name);
      if (strip && strip.scrollTop) kept[name] = strip.scrollTop;
      el.innerHTML = REGIONS[name]();
      if (name === 'board') el.classList.remove('lb-animate');
    });
    if (names.some(name => STRIPS[name])) settle(kept);
    if (!mark || had.isConnected) return;
    const twin = (FOCUS_NEXT[mark.name] && region.querySelector(FOCUS_NEXT[mark.name]))
      || [...region.querySelectorAll(`[${mark.name}]`)].find(el => el.getAttribute(mark.name) === mark.value);
    if (!twin) return;
    twin.focus({ preventScroll: true });
    if (twin.tagName === 'INPUT') {
      try { twin.setSelectionRange(twin.value.length, twin.value.length); } catch (_) { /* a number field has no caret to place */ }
    }
  }
  function paintAll() {
    if (!host) return;
    keepDrafts();
    host.innerHTML = pageHTML();
    settle();
  }
  // After a card went away under the keyboard focus: the first of these that is there takes it. Focus that is
  // somewhere else on the page is left where it is.
  function refocus(...selectors) {
    const active = root.document.activeElement;
    if (!host || (active && active !== root.document.body && active.isConnected)) return;
    for (const selector of selectors) {
      const el = host.querySelector(selector);
      if (el && !el.disabled) { el.focus({ preventScroll: true }); return; }
    }
  }

  // Scores count up when a board arrives; the podium rises once per answer, not at every repaint.
  function animateBoard() {
    const el = host && host.querySelector('[data-lb-region="board"]');
    if (!el || reducedMotion()) return;
    el.classList.add('lb-animate');
    const numbers = [...el.querySelectorAll('[data-count]')];
    if (!numbers.length) return;
    const start = performance.now(), length = 900;
    cancelAnimationFrame(frame);
    const step = now => {
      const t = Math.min(1, (now - start) / length), eased = 1 - Math.pow(1 - t, 3);
      numbers.forEach(n => { n.textContent = Math.round(Number(n.dataset.count) * eased); });
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  // ---- what is read ---------------------------------------------------------------------------------------------

  // One sentence for screen readers per board that arrives. The board itself is not a live region: it would be read
  // out whole at every switch, and every step of the count-up with it.
  function announce() {
    const el = host && host.querySelector('[data-lb-live]');
    if (!el || !current || current.loading) return;
    const item = itemOf(view.item), circle = circleOf(circleId(view.scope));
    const board = `${item ? item.title : ''}，${circle ? `圈子「${circle.name}」` : '全站'}，${diffLabel(view.difficulty)}难度，${SPEEDS.length > 1 ? `${view.speed} 倍速，` : ''}${view.period === 'week' ? '本周榜' : '总榜'}`;
    let text;
    if (current.error) text = `${board}：${current.error}`;
    else {
      const entries = current.board.entries, mine = entries.find(e => e.userId === myId());
      const rank = mine ? mine.rank : counted() && current.best && current.best.rank > 0 ? current.best.rank : 0;
      const many = entries.length >= LIST ? `显示前 ${LIST} 名` : entries.length ? `${entries.length} 人上榜` : '还没有人上榜';
      text = `${board}，${many}${rank ? `，你排第 ${rank} 名` : ''}`;
    }
    if (el.textContent !== text) el.textContent = text;
  }
  function showBoard(entry) {
    current = entry;
    paint('board', 'me');
    announce();
    if (entry.animate) { entry.animate = false; animateBoard(); }
  }
  const sameBoard = (a, b) => JSON.stringify([a.board.entries, a.best]) === JSON.stringify([b.board.entries, b.best]);
  async function loadBoard(force) {
    if (!signedIn() || !view.item) return;
    const key = keyOf(), scope = view.scope, item = view.item, period = view.period, difficulty = view.difficulty, speed = view.speed;
    const id = circleId(scope), ticket = ++tickets.board, hit = cache.get(key);
    if (view.notice && view.notice.where === 'board') view.notice = null;   // a 复制邀请码 answer belongs to the board it was given on
    if (hit) {
      showBoard(hit);
      if (!force && Date.now() - hit.at < FRESH) return;
    } else {
      current = { loading: true };
      paint('board', 'me');
    }
    const acct = account();
    try {
      const reading = id ? acct.getCircleLeaderboard(id, item, period, difficulty, speed) : acct.getLeaderboard(item, period, difficulty, speed);
      // My best on this very board; with the circle (id 0: none) its rank is my place in the circle.
      const [board, mine] = await Promise.all([reading, acct.getMyBest(item, period, difficulty, speed, id).catch(() => null)]);
      if (ticket !== tickets.board || !host) return;
      const entry = { at: Date.now(), board, best: (mine && mine.best) || null, animate: !hit };
      cache.set(key, entry);
      // Read again and nothing changed: what is on screen (drawn from the same board just above) stays as it is.
      if (hit && current === hit && sameBoard(hit, entry)) { current = entry; return; }
      showBoard(entry);
    } catch (error) {
      if (ticket !== tickets.board || !host) return;
      if (id && (error.status === 403 || error.status === 404)) { circleGone(id); return; }
      if (!hit) { current = { error: error.message || '排行榜没有加载出来，请稍后再试。' }; paint('board', 'me'); announce(); }
    }
  }
  async function loadRecommend() {
    if (!signedIn() || typeof account().getRecommendedCircles !== 'function') return;
    const ticket = ++tickets.recommend;
    let answer = null;
    try { answer = await account().getRecommendedCircles(); } catch (_) { /* below */ }
    if (ticket !== tickets.recommend || !host) return;
    if (view.notice && view.notice.where === 'recommend') view.notice = null;
    // A failed read keeps the suggestions shown before; with none, a quiet line offers to read again.
    if (answer && Array.isArray(answer.circles)) { view.recommend = answer.circles; view.recFailed = false; }
    else view.recFailed = true;
    paint('recommend');
  }
  async function loadCircles() {
    if (!signedIn()) return;
    const ticket = ++tickets.circles;
    let circles = null;
    try { circles = await account().listCircles(); } catch (_) { /* below */ }
    if (ticket !== tickets.circles || !host) return;
    // A failed read keeps the list known from before. With none known, the page does not act as if I had no circles:
    // the chips say so and offer to read again, and 我的圈子 → 打开 waits for the list.
    if (circles) view.circles = circles;
    view.circlesFailed = !view.circles;
    if (view.circlesFailed) { paint('scopes'); return; }
    const open = circleId(view.scope);
    if (open && !view.circles.some(c => c.id === open)) { view.scope = 'public'; view.circle = null; view.circleDraft = null; paint('board', 'me', 'circle'); loadBoard(); }
    paint('scopes', 'circle', 'recommend', 'join');
    if (circles) loadRecommend();
    if (view.focusCircles) applyFocus();
  }
  async function loadCircle(id) {
    const ticket = ++tickets.circle;
    view.membersFailed = 0;
    let circle;
    try { circle = await account().getCircle(id); }
    catch (error) {
      if (ticket !== tickets.circle || !host) return;
      if (error.status === 403 || error.status === 404) circleGone(id);
      else if (circleId(view.scope) === id) { view.membersFailed = id; paint('join'); }
      return;
    }
    if (ticket !== tickets.circle || !host || circleId(view.scope) !== id || !circle) return;
    view.circle = circle;
    view.circles = (view.circles || []).map(c => (c.id === id ? Object.assign({}, c, { name: circle.name, inviteCode: circle.inviteCode,
      memberCount: circle.members.length || circle.memberCount, visibility: circle.visibility, memberCap: circle.memberCap }) : c));
    paint('circle', 'scopes');
    if (view.dialog === 'detail') paint('join');
  }
  // Disbanded, or I was taken out of it in the meantime. The service's own words ("你还不在这个圈子里") would read
  // oddly to someone who was just removed.
  function circleGone(id) {
    closeCircleDialog();
    if (view.circles) view.circles = view.circles.filter(c => c.id !== id);
    if (circleId(view.scope) === id) { view.scope = 'public'; view.circle = null; view.circleDraft = null; view.confirm = ''; }
    [...cache.keys()].forEach(key => { if (key.startsWith(`circle:${id}|`)) cache.delete(key); });
    view.notice = { where: 'circle', kind: 'error', text: '这个圈子已经解散，或者你已经不在里面了' };
    paint('scopes', 'circle', 'join');
    loadBoard();
    loadCircles();   // a list asked for before this would bring the circle back
  }

  // ---- what is done ---------------------------------------------------------------------------------------------

  function selectScope(scope) {
    const fold = view.open === 'scopes';
    if (fold) { view.open = ''; view.find.scopes = ''; }
    if (scope === view.scope) { if (fold) { paint('scopes'); focusFold('scopes'); } return; }
    view.scope = scope; view.confirm = ''; view.notice = null; view.membersFailed = 0; view.circleDraft = null;
    const id = circleId(scope);
    if (id && (!view.circle || view.circle.id !== id)) view.circle = null;
    paint('scopes', 'circle', 'join');
    if (fold) focusFold('scopes');
    loadBoard();
    if (id) loadCircle(id);
  }
  function selectItem(id) {
    const item = itemOf(id);
    if (!item) return;
    const fold = view.open === 'songs';
    if (fold) { view.open = ''; view.find.songs = ''; }
    if (id === view.item) { if (fold) { paint('songs'); focusFold('songs'); } return; }
    view.item = id; view.instrument = instrumentOf(item); view.picked[view.instrument] = id;
    paint('songs');
    if (fold) focusFold('songs');
    loadBoard();
  }
  // The other side of the mat: the song last chosen there, else the latest one I played there, else its first song.
  function selectInstrument(side) {
    if (side === view.instrument || !INSTRUMENTS.some(([id]) => id === side)) return;
    const ids = shelf(side).map(item => item.id);
    if (!ids.length) return;
    const recent = (opts && opts.recent) || [];
    view.instrument = side;
    const id = ids.includes(view.picked[side]) ? view.picked[side] : recent.find(each => ids.includes(each)) || ids[0];
    view.item = id; view.picked[side] = id;
    paint('songs');
    loadBoard();
  }
  function toggleFold(name, open) {
    if (open === (view.open === name)) return;
    const other = view.open && view.open !== name ? view.open : '';
    view.open = open ? name : '';
    view.find[name] = open ? view.find[name] : '';
    if (other) view.find[other] = '';
    paint(...[name, other].filter(Boolean));
    const field = open && host && host.querySelector(`[data-lb-find-input="${name}"]`);
    if (field && field.offsetParent) field.focus({ preventScroll: true });
    else if (!open) focusFold(name);
  }
  // The keyboard goes back to the folded button when the picker folds under it.
  function focusFold(name) {
    const button = host && host.querySelector(`[data-lb-fold="${name}"]`);
    const active = root.document.activeElement;
    if (button && button.offsetParent && (!active || active === root.document.body || !active.isConnected || button.closest('[data-lb-region]').contains(active))) button.focus({ preventScroll: true });
  }
  // A press anywhere outside the open picker folds it. The event's path was fixed when it was sent, so a press on a
  // button the picker drew anew since still counts as inside.
  function onOutside(event) {
    if (!view.open || !host) return;
    const region = host.querySelector(`[data-lb-region="${view.open}"]`);
    if (!region || (event.composedPath ? event.composedPath() : []).includes(region)) return;
    toggleFold(view.open, false);
  }
  function onKey(event) {
    const field = event.target, name = view.open;
    if (!name || !host || !field || !field.closest || !field.closest(`[data-lb-region="${name}"]`)) return;
    if (event.key === 'Escape') { event.preventDefault(); toggleFold(name, false); return; }
    // Enter in the search field takes the first choice that matches.
    if (event.key === 'Enter' && field.matches('[data-lb-find-input]') && !event.isComposing) {
      event.preventDefault();
      const first = [...host.querySelectorAll(`[data-lb-region="${name}"] [data-lb-find]`)].find(button => !button.hidden);
      if (first) first.click();
    }
  }
  function selectPeriod(period) {
    if (period === view.period) return;
    view.period = period;
    paint('periods');
    loadBoard();
  }
  function selectDifficulty(difficulty) {
    if (difficulty === view.difficulty || !DIFFICULTIES.some(([id]) => id === difficulty)) return;
    view.difficulty = difficulty;
    paint('filters');
    loadBoard();
  }
  function selectSpeed(value) {
    const speed = Number(value);
    if (speed === view.speed || !SPEEDS.includes(speed)) return;
    view.speed = speed;
    paint('filters');
    loadBoard();
  }
  // From the account dialog ("我的圈子 → 打开"): my first circle, or the join / create card when there is none.
  function applyFocus() {
    if (!view.circles) return;
    view.focusCircles = false;
    if (view.circles.length) { if (!circleId(view.scope)) selectScope('circle:' + view.circles[0].id); }
    else focusJoin();
  }
  // Unfolds the join / create card (when it is folded), then brings it into view with the keyboard in the code field.
  function focusJoin() { openCircleDialog('join'); }
  function notify(where, kind, text) {
    view.notice = { where, kind, text };
    paint(where === 'settings' ? 'join' : where === 'circle' ? 'circle' : where);
    if (where === 'circle' && view.dialog === 'detail') paint('join');
  }
  // Who is asking. An answer that comes back after a sign-out, or after someone else has signed in on this device,
  // is not shown to the next person: still() is false then.
  function asker() {
    const acct = account(), id = myId();
    return () => Boolean(acct && acct.user && acct.user.id === id);
  }
  // A press that waits for its second press; armedJustNow(): this press is the second click of a double click.
  function arm(what) { view.confirm = what; view.armedAt = performance.now(); paint('join'); }
  const armedJustNow = () => performance.now() - view.armedAt < DOUBLE;
  async function busy(form, where, work) {
    const buttons = [...form.querySelectorAll('button')], still = asker();
    buttons.forEach(b => { b.disabled = true; });
    try { await work(still); }
    catch (error) { if (host && still()) notify(where, 'error', error.message || '没有成功，请稍后再试'); }
    finally { buttons.forEach(b => { if (b.isConnected) b.disabled = false; }); }
  }
  function enterCircle(circle, text) {
    if (!circle) return;
    view.circles = [...(view.circles || []).filter(c => c.id !== circle.id), circle];
    view.scope = 'circle:' + circle.id;
    view.circle = circle.members && circle.members.length ? circle : null;
    view.confirm = '';
    view.joinOpen = false;
    view.circleDraft = null;
    closeCircleDialog();
    view.notice = { where: 'circle', kind: 'ok', text };
    paint('scopes', 'circle', 'recommend', 'join');
    refocus(`[data-lb-scope="circle:${circle.id}"]`);
    loadBoard(true);
    if (!view.circle) loadCircle(circle.id);
    loadCircles();   // a list asked for before the change would leave the circle out
  }
  async function join(form) {
    const code = (form.querySelector('input').value || '').replace(/\s+/g, '');
    if (!code) { notify('join', 'error', '请输入邀请码'); return; }
    if (!/^[A-Za-z0-9]{12}$/.test(code)) { notify('join', 'error', '邀请码是 12 位字母或数字，请核对后再输入'); return; }
    await busy(form, 'join', async still => {
      const circle = await account().joinCircle(code).catch(error => {
        if (error.code === 'circle_not_found') error.message = '没有这个邀请码。邀请码区分大小写，请核对后再输入';
        throw error;
      });
      if (!still()) return;
      view.drafts.join = '';
      const field = host && host.querySelector('[data-lb-draft="join"]');
      if (field) field.value = '';
      enterCircle(circle, `已加入「${circle.name}」`);
    });
  }
  async function create(form) {
    const name = (form.querySelector('input').value || '').trim().replace(/\s+/g, ' ');
    if (!name || Array.from(name).length > 30) { notify('join', 'error', '圈子名称需要 1–30 个字符'); return; }
    await busy(form, 'join', async still => {
      const circle = await account().createCircle(name);
      if (!still()) return;
      view.drafts.create = '';
      const field = host && host.querySelector('[data-lb-draft="create"]');
      if (field) field.value = '';
      enterCircle(circle, '圈子建好了，把邀请码发给想加入的人吧');
    });
  }
  // 加入 on a suggested circle: no invite code needed. Every suggestion waits while one is being joined.
  async function joinRecommend(id) {
    const circle = (view.recommend || []).find(c => c.id === id);
    if (!circle || view.recBusy) return;
    const still = asker();
    view.recBusy = id;
    if (view.notice && view.notice.where === 'recommend') view.notice = null;
    paint('recommend');
    let joined;
    try { joined = await account().joinPublicCircle(id); }
    catch (error) {
      view.recBusy = false;
      if (!host || !still()) return;
      notify('recommend', 'error', error.message || '没有加入成功，请稍后再试');   // full (circle_full), no longer open, offline...
      refocus(`[data-lb-rec-join="${id}"]`);
      return;
    }
    view.recBusy = false;
    if (!host || !still()) return;
    const entered = joined || circle;
    enterCircle(entered, `已加入「${entered.name}」`);
  }
  // 暂不加入: the card goes at once; it comes back, with the reason, only if the service could not take the answer.
  async function dismissRecommend(id) {
    const list = view.recommend || [], index = list.findIndex(c => c.id === id);
    if (index < 0 || view.recBusy) return;
    const still = asker();
    if (view.notice && view.notice.where === 'recommend') view.notice = null;
    view.recommend = list.filter(c => c.id !== id);
    paint('recommend');
    refocus('[data-lb-rec-dismiss]', '[data-lb-open-join]');
    try { await account().dismissCircleRecommendation(id); }
    catch (error) {
      if (!host || !still() || !view.recommend) return;
      const back = view.recommend.filter(c => c.id !== id);
      back.splice(Math.min(index, back.length), 0, list[index]);
      view.recommend = back;
      notify('recommend', 'error', error.message || '没有成功，请稍后再试');
    }
  }
  // The owner's 仅邀请码 / 公开推荐: kept as a draft (with the cap typed so far) until 保存.
  function chooseVisibility(visibility) {
    const circle = circleOf(circleId(view.scope));
    if (!circle || circle.ownerId !== myId() || visibilityOf(circle) === 'featured' || view.circleSaving || (visibility !== 'private' && visibility !== 'public')) return;
    const draft = view.circleDraft && view.circleDraft.id === circle.id ? view.circleDraft : null;
    const field = host && host.querySelector('[data-lb-cap]');
    if (view.notice && view.notice.where === 'settings') view.notice = null;   // the saved answer was about the last state
    view.circleDraft = { id: circle.id, visibility, memberCap: field ? field.value : draft ? draft.memberCap : undefined };
    paint('join');
  }
  // A cap being typed survives the card being drawn again (members arriving, a switch pressed).
  function onInput(event) {
    const field = event.target;
    if (field && field.matches && field.matches('[data-lb-find-input]') && host && host.contains(field)) {
      const name = field.dataset.lbFindInput;
      if (!FOLDS[name]) return;
      view.find[name] = field.value.slice(0, 40);
      filterFold(name);
      return;
    }
    if (!field || !field.matches || !field.matches('[data-lb-cap]') || !host || !host.contains(field)) return;
    const circle = circleOf(circleId(view.scope));
    if (!circle) return;
    const draft = view.circleDraft && view.circleDraft.id === circle.id ? view.circleDraft : null;
    if (view.notice && view.notice.where === 'settings') view.notice = null;
    view.circleDraft = { id: circle.id, visibility: draft ? draft.visibility : 'public', memberCap: field.value };
  }
  // The answer to 保存 shows under the button, not at the foot of a long member list.
  function settingsNotice(kind, text) {
    view.notice = { where: 'settings', kind, text };
    paint('join');
    refocus('[data-lb-circle-save]');
  }
  async function saveCircle(form) {
    const id = circleId(view.scope), circle = circleOf(id);
    if (!circle || circle.ownerId !== myId() || visibilityOf(circle) === 'featured' || view.circleSaving) return;
    const draft = view.circleDraft && view.circleDraft.id === id ? view.circleDraft : null;
    const visibility = draft ? draft.visibility : circle.visibility === 'public' ? 'public' : 'private';
    let memberCap = 0;   // by invite code only: no limit
    if (visibility === 'public') {
      const field = form.querySelector('[data-lb-cap]'), typed = String(field ? field.value : '').trim();
      memberCap = typed === '' || Number(typed) === 0 ? CAP_FIRST : Number(typed);   // a public circle always has a cap
      if (!Number.isInteger(memberCap) || memberCap < CAP_MIN || memberCap > CAP_MAX) { settingsNotice('error', `人数上限需要是 ${CAP_MIN}–${CAP_MAX} 之间的整数`); return; }
    }
    const buttons = [...form.querySelectorAll('button')], still = asker();
    view.circleSaving = id;
    buttons.forEach(b => { b.disabled = true; });
    let updated = null, failure = null;
    try { updated = await account().updateCircle(id, visibility, memberCap); } catch (error) { failure = error; }
    view.circleSaving = 0;
    buttons.forEach(b => { if (b.isConnected) b.disabled = false; });
    if (!host || !still()) return;
    if (failure) {
      if (failure.status === 404) circleGone(id);   // disbanded meanwhile
      else if (circleId(view.scope) !== id) return;
      else if (failure.code === 'circle_featured') {   // made featured by the operators meanwhile: the card shows it
        notify('circle', 'error', failure.message || '精选圈子由运营管理，暂时不能修改');
        loadCircle(id);
      } else settingsNotice('error', failure.message || '没有保存成功，请稍后再试');
      return;
    }
    const patch = { visibility: updated ? updated.visibility : visibility, memberCap: updated ? updated.memberCap : memberCap };
    if (updated && updated.name) patch.name = updated.name;
    if (updated && updated.inviteCode) patch.inviteCode = updated.inviteCode;
    if (view.circle && view.circle.id === id) view.circle = Object.assign({}, view.circle, patch);
    view.circles = (view.circles || []).map(c => (c.id === id ? Object.assign({}, c, patch) : c));
    if (view.circleDraft && view.circleDraft.id === id) view.circleDraft = null;
    if (circleId(view.scope) !== id) return;
    paint('circle', 'scopes');
    if (patch.visibility === 'featured') { notify('circle', 'ok', '这个圈子已被设为精选'); return; }   // no settings left to show it under
    settingsNotice('ok', patch.visibility === 'public' ? `已开启公开推荐，最多 ${patch.memberCap || memberCap} 人` : '已改为只能凭邀请码加入');
  }
  // From the circle card, or from an empty circle board (the answer then shows on the board, where it was asked).
  async function copyCode(where) {
    const circle = circleOf(circleId(view.scope)), code = circle && circle.inviteCode;
    if (!code) return;
    try { await root.navigator.clipboard.writeText(code); notify(where, 'ok', '邀请码已复制，发给想加入的人吧'); }
    catch (_) { notify(where, 'ok', `没能自动复制，请手动记下邀请码：${code}`); }
  }
  async function kick(userId, button) {
    const id = circleId(view.scope);
    if (!id) return;
    if (view.confirm !== 'kick:' + userId) { arm('kick:' + userId); return; }   // a second press confirms,
    if (armedJustNow()) return;                                               // but not the second click of a double click
    const still = asker();
    let text = '已移出圈子';
    button.disabled = true;
    try { await account().kickMember(id, userId); }
    catch (error) {
      if (!host || !still()) return;
      if (error.code === 'member_not_found') text = '这个人已经不在圈子里了';   // left on their own meanwhile: as good as removed
      else if (error.status === 403 || error.status === 404) { circleGone(id); return; }
      else {
        if (circleId(view.scope) === id) { view.confirm = ''; notify('circle', 'error', error.message || '没有移出，请稍后再试'); }
        return;
      }
    }
    if (!still()) return;
    [...cache.keys()].forEach(key => { if (key.startsWith(`circle:${id}|`)) cache.delete(key); });   // the board lists members only
    if (view.circle && view.circle.id === id) {
      const members = view.circle.members.filter(m => m.userId !== userId);
      view.circle = Object.assign({}, view.circle, { members, memberCount: members.length });
      view.circles = (view.circles || []).map(c => (c.id === id ? Object.assign({}, c, { memberCount: members.length }) : c));
    }
    if (!host || circleId(view.scope) !== id) return;
    view.confirm = '';
    notify('circle', 'ok', text);
    paint('scopes');
    loadBoard(true);
  }
  async function quit(button) {
    const id = circleId(view.scope), circle = circleOf(id);
    if (!circle) return;
    if (view.confirm !== 'quit') { arm('quit'); return; }
    if (armedJustNow()) return;
    const disband = circle.ownerId === myId(), still = asker();
    button.disabled = true;
    try { await (disband ? account().disbandCircle(id) : account().leaveCircle(id)); }
    catch (error) {
      if (!host || !still()) return;
      if (error.status === 403 || error.status === 404) circleGone(id);
      else if (circleId(view.scope) === id) notify('circle', 'error', error.message || '没有成功，请稍后再试');
      return;
    }
    if (!still()) return;
    if (view.circles) view.circles = view.circles.filter(c => c.id !== id);
    [...cache.keys()].forEach(key => { if (key.startsWith(`circle:${id}|`)) cache.delete(key); });
    if (circleId(view.scope) === id) { view.scope = 'public'; view.circle = null; view.circleDraft = null; view.confirm = ''; }
    closeCircleDialog();
    view.notice = { where: 'circle', kind: 'ok', text: disband ? `圈子「${circle.name}」已解散` : `已退出「${circle.name}」` };
    paint('scopes', 'circle', 'join');
    loadBoard();
    loadCircles();   // a list asked for before the change would bring the circle back
  }

  function onClick(event) {
    if (event.target && event.target.id === 'lb-circle-dialog') { closeCircleDialog(); return; }   // the backdrop
    const button = event.target.closest('button');
    if (!button || !host || !host.contains(button) || button.disabled) return;
    const data = button.dataset;
    if ('lbDialogClose' in data) { closeCircleDialog(); return; }
    if (data.lbOpenDetail) {
      const id = Number(data.lbOpenDetail);
      if (id && circleId(view.scope) !== id) selectScope('circle:' + id);
      openCircleDialog('detail');
      return;
    }
    if ('lbOpenJoin' in data) { openCircleDialog('join'); return; }
    if (data.lbScope) selectScope(data.lbScope);
    else if (data.lbItem) selectItem(data.lbItem);
    else if (data.lbInstrument) selectInstrument(data.lbInstrument);
    else if (data.lbFold && FOLDS[data.lbFold]) toggleFold(data.lbFold, view.open !== data.lbFold);
    else if (data.lbPeriod) selectPeriod(data.lbPeriod);
    else if (data.lbDifficulty) selectDifficulty(data.lbDifficulty);
    else if (data.lbSpeed) selectSpeed(data.lbSpeed);
    else if ('lbManage' in data) { if (view.open === 'scopes') toggleFold('scopes', false); openCircleDialog('join'); }
    else if ('lbCollapse' in data) { view.joinOpen = false; paint('join'); }
    else if ('lbPlay' in data) { if (opts.play && view.item) opts.play(view.item); }
    else if ('lbRetry' in data) { loadBoard(true); if (view.circlesFailed) loadCircles(); }
    else if ('lbCircles' in data) loadCircles();
    else if ('lbRecRetry' in data) loadRecommend();
    else if ('lbMembers' in data) { loadCircle(circleId(view.scope)); paint('join'); }
    else if ('lbCopy' in data) { const region = button.closest('[data-lb-region]'); copyCode(region && region.dataset.lbRegion === 'board' ? 'board' : 'circle'); }
    else if (data.lbVisibility) chooseVisibility(data.lbVisibility);
    else if (data.lbRecJoin) joinRecommend(Number(data.lbRecJoin));
    else if (data.lbRecDismiss) dismissRecommend(Number(data.lbRecDismiss));
    else if (data.lbKick) kick(Number(data.lbKick), button);
    else if ('lbQuit' in data) quit(button);
    else if ('lbCancel' in data) { view.confirm = ''; paint('join'); }
  }
  function onDialogClosed(event) {
    if (!event.target || event.target.id !== 'lb-circle-dialog') return;
    view.dialog = null;
    if (host) paint('join');
  }
  function onSubmit(event) {
    const form = event.target.closest('[data-lb-form]');
    if (!form || !host || !host.contains(form)) return;
    event.preventDefault();
    const kind = form.dataset.lbForm;
    if (kind === 'join') join(form);
    else if (kind === 'create') create(form);
    else if (kind === 'circle') saveCircle(form);
  }
  function onAccount(reason) {
    // Taking part in the public board or not changes who is on it. Other profile answers (a refresh when the page
    // comes back into view, a new nickname) leave the boards as they are.
    if (reason !== 'profile' || !host || !signedIn()) return;
    const onBoard = account().user.onBoard;
    if (onBoard === view.onBoard) return;
    view.onBoard = onBoard;
    [...cache.keys()].forEach(key => { if (key.startsWith('public|')) cache.get(key).at = 0; });   // stale: read again, shown meanwhile
    if (view.scope === 'public') loadBoard(true);
  }
  function tick() {
    const el = host && host.querySelector('[data-lb-countdown]');
    const now = Date.now();
    if (el) el.textContent = countdown(now);
    const reset = nextReset(now);
    if (resetAt && reset !== resetAt) {   // a new week: every weekly board starts empty again
      [...cache.keys()].forEach(key => { if (key.endsWith('|week')) cache.delete(key); });
      if (view.period === 'week') loadBoard(true);
    }
    resetAt = reset;
  }

  // ---- mount / unmount ------------------------------------------------------------------------------------------

  // My latest run as app.js hands it: the id of its record (older), or { id, difficulty, speed }.
  function lastRunOf(value) {
    if (value && typeof value === 'object') {
      return { id: value.id == null ? '' : String(value.id), difficulty: value.difficulty, speed: Number(value.speed) };
    }
    return { id: value == null ? '' : String(value), difficulty: '', speed: 0 };
  }
  function mount(container, options) {
    unmount();
    if (!container) return;
    host = container;
    opts = options || {};
    const owner = myId();
    if (view.owner !== owner) {   // another person: nothing of the previous one stays
      Object.assign(view, { owner, scope: 'public', item: '', instrument: 'drum', picked: {}, difficulty: FIRST_DIFFICULTY, speed: FIRST_SPEED, lastRun: undefined, circles: null,
        circle: null, recommend: null, recBusy: false, circleSaving: 0, drafts: {}, highlight: false, dialog: null });
      cache.clear();
    }
    // A press still waiting for its confirmation, a notice, a failed read, a folded-out card or an unsaved setting
    // belongs to the visit it happened in.
    Object.assign(view, { open: '', find: { songs: '', scopes: '' }, confirm: '', notice: null, circlesFailed: false, membersFailed: 0, recFailed: false, joinOpen: false, circleDraft: null, dialog: null });
    // Taking part in the public board or not, changed on another page since the last visit: the public boards I saw
    // then are read again before they count as fresh.
    const onBoard = signedIn() ? account().user.onBoard : null;
    if (view.onBoard !== null && onBoard !== view.onBoard) cache.forEach((entry, key) => { if (key.startsWith('public|')) entry.at = 0; });
    view.onBoard = onBoard;
    // The board: that of my latest run when there has been one since the last visit (its song, and its difficulty
    // and speed when they have a board), else the one chosen before. recent: the songs of my runs, latest first.
    const recent = opts.recent || [], run = lastRunOf(opts.lastRun);
    if (run.id !== view.lastRun) {
      view.lastRun = run.id;
      if (run.id && itemOf(recent[0])) {   // a run of a song that has boards: its song, then its difficulty and speed
        view.item = recent[0];
        if (DIFFICULTIES.some(([name]) => name === run.difficulty)) view.difficulty = run.difficulty;
        if (SPEEDS.includes(run.speed)) view.speed = run.speed;
      }
    }
    if (!itemOf(view.item)) {
      // Nothing chosen yet: the side of the mat the app is on (app.js), its latest song of mine, else its first.
      const side = opts.instrument === 'piano' || opts.instrument === 'drum' ? opts.instrument : 'drum';
      const ids = items().map(item => item.id), mine = shelf(side).map(item => item.id);
      view.item = recent.find(id => mine.includes(id)) || mine[0] || recent.find(id => ids.includes(id)) || ids[0] || '';
    }
    view.instrument = instrumentOf(itemOf(view.item));
    if (view.item) view.picked[view.instrument] = view.item;
    view.focusCircles = opts.focus === 'circles';   // only for this visit: never left over for a later one
    current = cache.get(keyOf()) || null;
    host.addEventListener('click', onClick);
    host.addEventListener('submit', onSubmit);
    host.addEventListener('close', onDialogClosed, true);
    host.addEventListener('input', onInput);
    host.addEventListener('keydown', onKey);
    root.document.addEventListener('click', onOutside);
    host.addEventListener('scroll', onScroll, true);   // a strip's own scroll does not bubble
    root.addEventListener('resize', onResize);
    const acct = account();
    unsubscribe = acct && typeof acct.onChange === 'function' ? acct.onChange(onAccount) : null;
    paintAll();
    if (root.document.fonts && root.document.fonts.ready) root.document.fonts.ready.then(onResize);   // rows measured in the final font
    resetAt = nextReset(Date.now());
    timer = setInterval(tick, 1000);
    if (!signedIn()) return;
    if (current) animateBoard();
    loadBoard(true);   // a board kept from before stays on screen while it is read again: a run here or elsewhere since
    loadCircles();
    if (circleId(view.scope)) loadCircle(circleId(view.scope));
    // Not before the navigation that draws this page has scrolled it to the top (app.js go()): that would undo the scroll.
    if (view.focusCircles && view.circles) requestAnimationFrame(() => { if (host && view.focusCircles) applyFocus(); });
  }
  function unmount() {
    if (!host) return;
    keepDrafts();
    host.removeEventListener('click', onClick);
    host.removeEventListener('submit', onSubmit);
    host.removeEventListener('close', onDialogClosed, true);
    host.removeEventListener('input', onInput);
    host.removeEventListener('keydown', onKey);
    root.document.removeEventListener('click', onOutside);
    host.removeEventListener('scroll', onScroll, true);
    root.removeEventListener('resize', onResize);
    if (typeof unsubscribe === 'function') unsubscribe();
    unsubscribe = null;
    clearInterval(timer);
    clearTimeout(highlightTimer);
    cancelAnimationFrame(frame);
    tickets.board += 1; tickets.circles += 1; tickets.circle += 1; tickets.recommend += 1;   // answers still on their way are dropped
    view.highlight = false;
    host = null;
    opts = null;
  }

  // A run of this song has just been accepted by the account service (app.js): every board of it (every scope,
  // difficulty, speed and period), and my best on it, is read again instead of being shown from before the run.
  function invalidate(itemId) {
    [...cache.keys()].forEach(key => { if (key.split('|')[1] === itemId) cache.delete(key); });
    if (host && view.item === itemId) loadBoard(true);
  }

  root.BeatLeaderboard = { mount, unmount, nextReset, invalidate };
})(typeof window !== 'undefined' ? window : null);
