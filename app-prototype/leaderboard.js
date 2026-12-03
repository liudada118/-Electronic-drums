// BeatLeaderboard: the leaderboard page. For every song that has a board: the public board or one of my circles'
// boards, this week or of all time; a podium with crowns for the first three; where I stand and how far it is to the
// next place; and the circles themselves (join, create, invite code, members, leave). app.js hands it a container and
// the songs (mount / unmount); every answer comes from BeatAccount, and every name in it is escaped here.
(function (root) {
  'use strict';
  if (!root || !root.document) return;

  const DAY = 86400 * 1000;
  const CHINA = 8 * 3600 * 1000;      // the weekly boards start again on Monday 00:00, China time (UTC+8)
  const FRESH = 60 * 1000;            // a board read in the last minute is shown without asking again
  const DOUBLE = 400;                 // ms: a press this soon after the one that asked for a confirmation is the second click of a double click (as in app.js)
  const TOP = 100;                    // the best score there is: nobody passes it, at the same score whoever got there first stands higher
  const esc = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const initial = name => Array.from(String(name || '').trim())[0] || '?';
  const hue = id => (Math.abs(Number(id) || 0) * 137) % 360;
  const reducedMotion = () => Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const PATHS = {
    play: 'm9 5 11 7-11 7z',
    globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3.2 3.2 3.2 14.8 0 18M12 3c-3.2 3.2-3.2 14.8 0 18',
    users: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM21 19v-1a4 4 0 0 0-3-3.9M15.5 3.6a3.5 3.5 0 0 1 0 6.8',
    plus: 'M12 5v14M5 12h14',
    copy: 'M9 9h10v10H9zM5 15V5h10',
    bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
    retry: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    flame: 'M12 22c4 0 7-2.8 7-7 0-3-1.6-5.6-3.6-7.4.1 1.7-.6 3.3-1.9 4C13.9 8.4 12 5 9 2.5c.3 3-1.5 5.4-3 7.2C4.7 11.3 5 13 5 15c0 4.2 3 7 7 7z',
    lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z'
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
  // scope: 'public' or 'circle:<id>'; circles: my circles (null until read); circle: the open one with its members;
  // confirm: a press that waits for its second press ('quit', 'kick:<id>'), armed at armedAt; notice: { where, kind, text };
  // lastRun: my latest run when the page was last drawn; circlesFailed / membersFailed: a list that could not be read.
  const view = { owner: null, onBoard: null, scope: 'public', item: '', period: 'week', lastRun: undefined, circles: null, circle: null,
    confirm: '', armedAt: 0, notice: null, drafts: {}, focusCircles: false, highlight: false, circlesFailed: false, membersFailed: 0 };
  const cache = new Map();            // `${scope}|${item}|${period}` -> { at, board, best, animate }
  const tickets = { board: 0, circles: 0, circle: 0 };
  let host = null, opts = null, current = null, unsubscribe = null, timer = 0, frame = 0, resetAt = 0, highlightTimer = 0;

  const account = () => (opts && opts.account) || null;
  const signedIn = () => Boolean(account() && account().configured && account().user);
  const myId = () => (signedIn() ? account().user.id : 0);
  const items = () => (opts && Array.isArray(opts.items) ? opts.items : []);
  const itemOf = id => items().find(item => item.id === id) || null;
  const circleId = scope => (typeof scope === 'string' && scope.startsWith('circle:') ? Number(scope.slice(7)) : 0);
  const circleOf = id => (view.circle && view.circle.id === id ? view.circle : (view.circles || []).find(c => c.id === id) || null);
  const keyOf = () => `${view.scope}|${view.item}|${view.period}`;

  // ---- what is drawn --------------------------------------------------------------------------------------------

  function heroHTML() {
    return `<section class="lb-hero">
      <div class="lb-hero-copy"><div class="lb-eyebrow">${icon('flame')}LEADERBOARD · 冲榜进行时</div><h1 class="lb-title">敲出你的名次</h1>
        <p>每首歌每人只算最好的一次，所有速度和难度同榜比拼。本周榜每周一清零重来，每个人都有机会登顶。</p></div>
      <div class="lb-countdown"><span>本周榜结算倒计时</span><strong data-lb-countdown>${countdown(Date.now())}</strong><small>每周一 0:00（北京时间）重新开始</small></div>
    </section>`;
  }
  function chip(scope, label) {
    const on = view.scope === scope;
    return `<button class="lb-chip${on ? ' active' : ''}" type="button" data-lb-scope="${esc(scope)}" aria-pressed="${on}">${label}</button>`;
  }
  function scopesHTML() {
    const circles = (view.circles || []).map(c => chip('circle:' + c.id, `${icon('users')}<span>${esc(c.name)}</span><small>${c.memberCount} 人</small>`));
    // Not read (no network): the circles are not shown as if I had none.
    const failed = view.circlesFailed ? `<button class="lb-chip lb-chip-retry" type="button" data-lb-circles>${icon('retry')}<span>圈子列表没有加载出来</span><small>重新加载</small></button>` : '';
    return [chip('public', `${icon('globe')}<span>全站榜</span>`), ...circles, failed,
      `<button class="lb-chip lb-chip-add" type="button" data-lb-manage>${icon('plus')}<span>加入 / 新建圈子</span></button>`].join('');
  }
  function periodsHTML() {
    return `<div class="lb-periods" role="group" aria-label="榜单周期">${[['week', '本周榜'], ['all', '总榜']].map(([id, label]) =>
      `<button type="button" data-lb-period="${id}" class="${view.period === id ? 'active' : ''}" aria-pressed="${view.period === id}">${label}</button>`).join('')}</div>`;
  }
  function songsHTML() {
    return items().map(item => {
      const on = item.id === view.item;
      return `<button class="lb-song${on ? ' active' : ''}" type="button" data-lb-item="${esc(item.id)}" aria-pressed="${on}"><img src="${esc(item.cover)}" alt=""><span>${esc(item.title)}</span></button>`;
    }).join('');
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
    return `<div class="lb-board-head"><div><h2>${esc(item ? item.title : '')}</h2><span>${where} · ${view.period === 'week' ? '本周榜' : '总榜'}${count ? ` · ${count} 人上榜` : ''}</span></div>`
      + `<button class="btn lb-go-small" type="button" data-lb-play>${icon('play')}去冲榜</button></div>`;
  }
  function boardHTML() {
    if (!current || current.loading) {
      return `${boardHeadHTML(0)}<ol class="lb-podium lb-loading" aria-label="正在加载排行榜">${[1, 2, 3].map(rank => `<li class="lb-seat lb-seat-${rank} vacant"><div class="lb-crown-wrap">${crown(rank)}</div><span class="lb-halo"><span class="lb-avatar"></span></span><strong class="lb-seat-name lb-shimmer">&nbsp;</strong><span class="lb-seat-score">&nbsp;</span><div class="lb-pedestal"><span>${rank}</span></div></li>`).join('')}</ol>`;
    }
    if (current.error) {
      return `${boardHeadHTML(0)}<div class="lb-empty"><p>${esc(current.error)}</p><button class="btn secondary" type="button" data-lb-retry>${icon('retry')}重新加载</button></div>`;
    }
    const entries = current.board.entries, me = myId();
    const podium = `<ol class="lb-podium" aria-label="前三名">${[1, 2, 3].map(rank => seatHTML(entries[rank - 1], rank, me)).join('')}</ol>`;
    const rest = entries.slice(3);
    const optedOut = !circleId(view.scope) && !account().user.onBoard;   // nothing I play shows on the public board
    const empty = entries.length ? '' : `<p class="lb-empty-line">${view.period === 'week' ? '这周还没有人上榜' : '还没有人上榜'}${optedOut ? '。' : '，现在打一局，你就是第一名！'}</p>`;
    return `${boardHeadHTML(entries.length)}${podium}${empty}${rest.length ? `<ol class="lb-list" start="4">${rest.map((e, i) => rowHTML(e, i, me, entries[0].score)).join('')}</ol>` : ''}`;
  }

  // My place on the board that is showing, and what it takes to climb.
  function meHTML() {
    const go = `<button class="btn lb-go" type="button" data-lb-play>${icon('bolt')}去冲榜</button>`;
    if (!current || current.loading) return `<section class="lb-me"><div class="lb-me-label">我的排名</div><p class="lb-muted">正在计算…</p></section>`;
    if (current.error) return '';
    const user = account().user, entries = current.board.entries, best = current.best;
    const index = entries.findIndex(e => e.userId === user.id), mine = entries[index];
    const where = circleId(view.scope) ? '圈内排名' : view.period === 'week' ? '本周排名' : '总排名';
    if (mine) {
      const beaten = entries.length > 1 ? Math.round(100 * (entries.length - 1 - index) / (entries.length - 1)) : 100;
      let line, detail, progress;
      if (index === 0) {
        const second = entries[1];
        line = '王座是你的';
        detail = second ? `领先第二名「${esc(second.nickname)}」${mine.score - second.score} 分，守住它！` : '目前只有你上榜，叫上朋友来挑战吧。';
        progress = 100;
      } else if (entries[index - 1].score >= TOP) {   // a full score cannot be passed, only equalled
        const ahead = entries[index - 1];
        line = mine.score >= TOP ? '你也是满分' : `再拿 ${TOP - mine.score} 分就是满分`;
        detail = mine.score >= TOP ? `「${esc(ahead.nickname)}」比你先拿到 100 分，同分时先拿到的排在前面`
          : `「${esc(ahead.nickname)}」已经拿到满分，同分时先拿到的排在前面，打出满分就能追平分数`;
        progress = Math.max(6, mine.score);
      } else {
        const ahead = entries[index - 1], need = ahead.score - mine.score + 1;
        line = `再拿 ${need} 分`;
        detail = `就能超过「${esc(ahead.nickname)}」，升到第 ${ahead.rank} 名${ahead.rank <= 3 ? '，戴上皇冠' : ''}`;
        progress = Math.max(6, Math.min(96, Math.round(100 * mine.score / (ahead.score + 1))));
      }
      return `<section class="lb-me${index < 3 ? ` podium-${index + 1}` : ''}"><div class="lb-me-label">${where}</div>`
        + `<div class="lb-me-rank"><b>${mine.rank}</b><span>名</span>${index < 3 ? `<span class="lb-me-crown">${crown(index + 1)}</span>` : ''}</div>`
        + `<div class="lb-me-score">最好成绩 <b>${mine.score}</b> 分 · ${beaten > 0 ? `超过了 ${beaten}% 的上榜玩家` : '已经上榜，往上冲吧'}</div>`
        + `<div class="lb-progress" aria-hidden="true"><i style="width:${progress}%"></i></div><p class="lb-me-line"><strong>${line}</strong>${detail}</p>${go}</section>`;
    }
    let line, detail, extra = '';
    if (!circleId(view.scope) && !user.onBoard) {   // with or without a score: nothing I play shows on this board
      line = best ? `最好成绩 ${best.score} 分` : view.period === 'week' ? '这周还没有成绩' : '还没有成绩';
      detail = '你没有参加公开排行榜，成绩只显示在圈子排行榜上。';
      extra = '<button class="small-link lb-link" type="button" data-account="open">去「我的账号」参加公开排行榜</button>';
    } else if (best) {
      const last = entries[entries.length - 1];
      line = `最好成绩 ${best.score} 分`;
      detail = !last ? '成绩正在上榜的路上，稍后刷新看看。'
        : last.score >= TOP ? '榜上的人都是满分，同分时先拿到的排在前面。'
          : `榜上最后一名是 ${last.score} 分，再拿 ${Math.max(1, last.score - best.score + 1)} 分就能挤进来`;
    } else {
      line = view.period === 'week' ? '这周还没有成绩' : '还没有成绩';
      detail = !entries.length ? '现在打一局，你就是第一名！'
        : entries.length < 3 ? '领奖台还有空位，打一局就能戴上皇冠。'
          : `第 3 名是 ${entries[2].score} 分，冲一冲就能戴上皇冠。`;
    }
    return `<section class="lb-me"><div class="lb-me-label">${where}</div><div class="lb-me-rank"><b>—</b><span>未上榜</span></div>`
      + `<p class="lb-me-line"><strong>${line}</strong>${detail}</p>${extra}${go}</section>`;
  }

  function noticeHTML(where) {
    const n = view.notice;
    return n && n.where === where ? `<p class="lb-notice ${n.kind}" role="${n.kind === 'error' ? 'alert' : 'status'}">${esc(n.text)}</p>` : '';
  }
  function circleHTML() {
    const id = circleId(view.scope), circle = circleOf(id);
    if (!circle) return '';
    const me = myId(), owner = circle.ownerId === me;
    const members = view.circle && view.circle.id === id && Array.isArray(view.circle.members) ? view.circle.members : null;
    const memberRows = members
      ? members.map(m => {
        const press = view.confirm === 'kick:' + m.userId ? '确认移出' : '移出';
        const kick = owner && m.userId !== me
          ? `<button class="lb-kick" type="button" data-lb-kick="${m.userId}" aria-label="${press} ${esc(m.nickname)}">${press}</button>` : '';
        return `<li><span class="lb-avatar small" style="--hue:${hue(m.userId)}">${esc(initial(m.nickname))}</span><span class="lb-member-name">${esc(m.nickname)}${m.userId === circle.ownerId ? '<i>圈主</i>' : ''}${m.userId === me ? '<i class="me">我</i>' : ''}</span>${kick}</li>`;
      }).join('')
      : view.membersFailed === id
        ? '<li class="lb-muted">成员名单没有加载出来<button class="lb-again" type="button" data-lb-members>重新加载</button></li>'
        : '<li class="lb-muted">正在加载成员…</li>';
    // Codes mix upper and lower case: shown in a type where I / l / 1 and O / 0 / o differ, in groups of four.
    const code = circle.inviteCode ? circle.inviteCode.match(/.{1,4}/g).map(part => `<span>${esc(part)}</span>`).join('') : '—';
    const quit = view.confirm === 'quit'
      ? `<div class="lb-confirm"><p>${owner ? '解散后，这个圈子和它的排行榜都会删除，邀请码也不能再用。' : '退出后你不再出现在这个圈子的排行榜上，想回来要重新输入邀请码。'}</p>`
        + `<div><button class="btn secondary" type="button" data-lb-cancel>先不了</button><button class="btn lb-danger" type="button" data-lb-quit>${owner ? '确认解散' : '确认退出'}</button></div></div>`
      : `<button class="lb-quit" type="button" data-lb-quit>${owner ? '解散圈子' : '退出圈子'}</button>`;
    return `<section class="lb-card lb-circle"><div class="lb-card-head"><h2>${icon('users')}${esc(circle.name)}</h2><span>${members ? members.length : circle.memberCount} 位成员${owner ? ' · 我建的' : ''}</span></div>`
      + `<div class="lb-invite"><div><small>邀请码 · 区分大小写</small><strong>${code}</strong></div>${circle.inviteCode ? `<button class="btn secondary" type="button" data-lb-copy>${icon('copy')}复制</button>` : ''}</div>`
      + `<p class="lb-muted">发给家人、同学或朋友，他们在「加入圈子」里输入就能加入。邀请码一直有效。</p>`
      + `<ul class="lb-members">${memberRows}</ul>${noticeHTML('circle')}${quit}</section>`;
  }
  function joinHTML() {
    return `<section class="lb-card lb-join${view.highlight ? ' highlight' : ''}" id="lb-join"><div class="lb-card-head"><h2>${icon('users')}加入或新建圈子</h2></div>`
      + `<p class="lb-muted">和家人、同学组成圈子，圈子里有自己的排行榜，没参加公开榜的成员也在。</p>`
      + `<form class="lb-form" data-lb-form="join" novalidate><label><span>输入邀请码</span><span class="lb-inline"><input data-lb-draft="join" name="code" maxlength="16" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="12 位字母或数字，区分大小写" value="${esc(view.drafts.join || '')}"><button class="btn" type="submit">加入</button></span></label></form>`
      + `<form class="lb-form" data-lb-form="create" novalidate><label><span>新建圈子</span><span class="lb-inline"><input data-lb-draft="create" name="name" maxlength="30" autocomplete="off" placeholder="例如：周末鼓手团" value="${esc(view.drafts.create || '')}"><button class="btn secondary" type="submit">新建</button></span></label></form>`
      + `${noticeHTML('join')}</section>`;
  }

  function guestHTML() {
    const seat = rank => `<li class="lb-seat lb-seat-${rank} vacant"><div class="lb-crown-wrap">${crown(rank)}</div><span class="lb-halo"><span class="lb-avatar">${icon('lock')}</span></span><strong class="lb-seat-name">登录后上榜</strong><span class="lb-seat-score">&nbsp;</span><div class="lb-pedestal"><span>${rank}</span></div></li>`;
    return `<div class="lb">${heroHTML()}<section class="lb-board lb-guest"><ol class="lb-podium" aria-hidden="true">${[1, 2, 3].map(seat).join('')}</ol>`
      + `<div class="lb-guest-copy"><h2>登录后参加排行榜</h2><p>登录后，每一局的成绩都会自动上榜，还能和家人、同学建圈子比一比。不登录也能照常玩，成绩只保存在这台设备上。</p>`
      + `<button class="btn" type="button" data-account="open">${icon('bolt')}登录 / 注册</button></div></section></div>`;
  }
  function pageHTML() {
    if (!account() || !account().configured) {
      return `<div class="lb">${heroHTML()}<div class="lb-board lb-empty"><p>这个版本没有接入账号服务，排行榜暂时用不了。</p></div></div>`;
    }
    if (!signedIn()) return guestHTML();
    return `<div class="lb">${heroHTML()}
      <div class="lb-bar"><div class="lb-scopes" data-lb-region="scopes">${scopesHTML()}</div><div data-lb-region="periods">${periodsHTML()}</div></div>
      <div class="lb-songs" data-lb-region="songs" role="group" aria-label="选择歌曲">${songsHTML()}</div>
      <div class="lb-grid">
        <section class="lb-board" data-lb-region="board">${boardHTML()}</section>
        <aside class="lb-side"><div data-lb-region="me">${meHTML()}</div><div data-lb-region="circle">${circleHTML()}</div><div data-lb-region="join">${joinHTML()}</div></aside>
      </div><p class="sr-only" data-lb-live aria-live="polite"></p></div>`;
  }

  const REGIONS = { scopes: scopesHTML, periods: periodsHTML, songs: songsHTML, board: boardHTML, me: meHTML, circle: circleHTML, join: joinHTML };
  function keepDrafts() {
    if (host) host.querySelectorAll('[data-lb-draft]').forEach(el => { view.drafts[el.dataset.lbDraft] = el.value; });
  }
  // The control with the keyboard focus gets it back in its new copy (the same switch, the same member's 移出); from
  // 解散 / 退出 it goes to 先不了, and back.
  const FOCUS_NEXT = { 'data-lb-quit': '[data-lb-cancel]', 'data-lb-cancel': '[data-lb-quit]' };
  function paint(...names) {
    if (!host) return;
    keepDrafts();
    const had = root.document.activeElement;
    const region = had && had !== host && host.contains(had) ? had.closest('[data-lb-region]') : null;
    const mark = region && names.includes(region.dataset.lbRegion) ? [...had.attributes].find(a => a.name.startsWith('data-lb-')) : null;
    names.forEach(name => {
      const el = host.querySelector(`[data-lb-region="${name}"]`);
      if (!el) return;
      el.innerHTML = REGIONS[name]();
      if (name === 'board') el.classList.remove('lb-animate');
    });
    if (!mark || had.isConnected) return;
    const twin = (FOCUS_NEXT[mark.name] && region.querySelector(FOCUS_NEXT[mark.name]))
      || [...region.querySelectorAll(`[${mark.name}]`)].find(el => el.getAttribute(mark.name) === mark.value);
    if (!twin) return;
    twin.focus({ preventScroll: true });
    if (twin.tagName === 'INPUT') twin.setSelectionRange(twin.value.length, twin.value.length);
  }
  function paintAll() {
    if (!host) return;
    keepDrafts();
    host.innerHTML = pageHTML();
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
    const board = `${item ? item.title : ''}，${circle ? `圈子「${circle.name}」` : '全站'}${view.period === 'week' ? '本周榜' : '总榜'}`;
    let text;
    if (current.error) text = `${board}：${current.error}`;
    else {
      const entries = current.board.entries, mine = entries.find(e => e.userId === myId());
      text = `${board}，${entries.length ? `${entries.length} 人上榜` : '还没有人上榜'}${mine ? `，你排第 ${mine.rank} 名` : ''}`;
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
    const key = keyOf(), scope = view.scope, item = view.item, period = view.period, ticket = ++tickets.board, hit = cache.get(key);
    if (hit) {
      showBoard(hit);
      if (!force && Date.now() - hit.at < FRESH) return;
    } else {
      current = { loading: true };
      paint('board', 'me');
    }
    const acct = account();
    try {
      const reading = circleId(scope) ? acct.getCircleLeaderboard(circleId(scope), item, period) : acct.getLeaderboard(item, period);
      const [board, mine] = await Promise.all([reading, acct.getMyBest(item, period).catch(() => null)]);
      if (ticket !== tickets.board || !host) return;
      const entry = { at: Date.now(), board, best: (mine && mine.best) || null, animate: !hit };
      cache.set(key, entry);
      // Read again and nothing changed: what is on screen (drawn from the same board just above) stays as it is.
      if (hit && current === hit && sameBoard(hit, entry)) { current = entry; return; }
      showBoard(entry);
    } catch (error) {
      if (ticket !== tickets.board || !host) return;
      if (circleId(scope) && (error.status === 403 || error.status === 404)) { circleGone(circleId(scope)); return; }
      if (!hit) { current = { error: error.message || '排行榜没有加载出来，请稍后再试。' }; paint('board', 'me'); announce(); }
    }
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
    if (open && !view.circles.some(c => c.id === open)) { view.scope = 'public'; view.circle = null; paint('board', 'me', 'circle'); loadBoard(); }
    paint('scopes', 'circle');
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
      else if (circleId(view.scope) === id) { view.membersFailed = id; paint('circle'); }
      return;
    }
    if (ticket !== tickets.circle || !host || circleId(view.scope) !== id || !circle) return;
    view.circle = circle;
    view.circles = (view.circles || []).map(c => (c.id === id ? Object.assign({}, c, { name: circle.name, inviteCode: circle.inviteCode, memberCount: circle.members.length || circle.memberCount }) : c));
    paint('circle', 'scopes');
  }
  // Disbanded, or I was taken out of it in the meantime. The service's own words ("你还不在这个圈子里") would read
  // oddly to someone who was just removed.
  function circleGone(id) {
    if (view.circles) view.circles = view.circles.filter(c => c.id !== id);
    if (circleId(view.scope) === id) { view.scope = 'public'; view.circle = null; view.confirm = ''; }
    [...cache.keys()].forEach(key => { if (key.startsWith(`circle:${id}|`)) cache.delete(key); });
    view.notice = { where: 'join', kind: 'error', text: '这个圈子已经解散，或者你已经不在里面了' };
    paint('scopes', 'circle', 'join');
    loadBoard();
    loadCircles();   // a list asked for before this would bring the circle back
  }

  // ---- what is done ---------------------------------------------------------------------------------------------

  function selectScope(scope) {
    if (scope === view.scope) return;
    view.scope = scope; view.confirm = ''; view.notice = null; view.membersFailed = 0;
    const id = circleId(scope);
    if (id && (!view.circle || view.circle.id !== id)) view.circle = null;
    paint('scopes', 'circle', 'join');
    loadBoard();
    if (id) loadCircle(id);
  }
  function selectItem(id) {
    if (id === view.item || !itemOf(id)) return;
    view.item = id;
    paint('songs');
    loadBoard();
  }
  function selectPeriod(period) {
    if (period === view.period) return;
    view.period = period;
    paint('periods');
    loadBoard();
  }
  // From the account dialog ("我的圈子 → 打开"): my first circle, or the join / create card when there is none.
  function applyFocus() {
    if (!view.circles) return;
    view.focusCircles = false;
    if (view.circles.length) { if (!circleId(view.scope)) selectScope('circle:' + view.circles[0].id); }
    else focusJoin();
  }
  function focusJoin() {
    const card = host && host.querySelector('#lb-join');
    if (!card) return;
    view.highlight = true;
    card.classList.add('highlight');
    card.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
    const input = card.querySelector('input');
    if (input) input.focus({ preventScroll: true });
    clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => { view.highlight = false; const el = host && host.querySelector('#lb-join'); if (el) el.classList.remove('highlight'); }, 1800);
  }
  function notify(where, kind, text) {
    view.notice = { where, kind, text };
    paint(where);
  }
  // Who is asking. An answer that comes back after a sign-out, or after someone else has signed in on this device,
  // is not shown to the next person: still() is false then.
  function asker() {
    const acct = account(), id = myId();
    return () => Boolean(acct && acct.user && acct.user.id === id);
  }
  // A press that waits for its second press; armedJustNow(): this press is the second click of a double click.
  function arm(what) { view.confirm = what; view.armedAt = performance.now(); paint('circle'); }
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
    view.notice = { where: 'circle', kind: 'ok', text };
    paint('scopes', 'circle', 'join');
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
  async function copyCode() {
    const circle = circleOf(circleId(view.scope)), code = circle && circle.inviteCode;
    if (!code) return;
    try { await root.navigator.clipboard.writeText(code); notify('circle', 'ok', '邀请码已复制，发给想加入的人吧'); }
    catch (_) { notify('circle', 'ok', `没能自动复制，请手动记下邀请码：${code}`); }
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
    if (circleId(view.scope) === id) { view.scope = 'public'; view.circle = null; view.confirm = ''; }
    view.notice = { where: 'join', kind: 'ok', text: disband ? `圈子「${circle.name}」已解散` : `已退出「${circle.name}」` };
    paint('scopes', 'circle', 'join');
    loadBoard();
    loadCircles();   // a list asked for before the change would bring the circle back
  }

  function onClick(event) {
    const button = event.target.closest('button');
    if (!button || !host || !host.contains(button) || button.disabled) return;
    const data = button.dataset;
    if (data.lbScope) selectScope(data.lbScope);
    else if (data.lbItem) selectItem(data.lbItem);
    else if (data.lbPeriod) selectPeriod(data.lbPeriod);
    else if ('lbManage' in data) focusJoin();
    else if ('lbPlay' in data) { if (opts.play && view.item) opts.play(view.item); }
    else if ('lbRetry' in data) { loadBoard(true); if (view.circlesFailed) loadCircles(); }
    else if ('lbCircles' in data) loadCircles();
    else if ('lbMembers' in data) { loadCircle(circleId(view.scope)); paint('circle'); }
    else if ('lbCopy' in data) copyCode();
    else if (data.lbKick) kick(Number(data.lbKick), button);
    else if ('lbQuit' in data) quit(button);
    else if ('lbCancel' in data) { view.confirm = ''; paint('circle'); }
  }
  function onSubmit(event) {
    const form = event.target.closest('[data-lb-form]');
    if (!form || !host || !host.contains(form)) return;
    event.preventDefault();
    if (form.dataset.lbForm === 'join') join(form); else create(form);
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

  function mount(container, options) {
    unmount();
    if (!container) return;
    host = container;
    opts = options || {};
    const owner = myId();
    if (view.owner !== owner) {   // another person: nothing of the previous one stays
      Object.assign(view, { owner, scope: 'public', item: '', lastRun: undefined, circles: null, circle: null, drafts: {}, highlight: false });
      cache.clear();
    }
    // A press still waiting for its confirmation, a notice or a failed read belongs to the visit it happened in.
    Object.assign(view, { confirm: '', notice: null, circlesFailed: false, membersFailed: 0 });
    // Taking part in the public board or not, changed on another page since the last visit: the public boards I saw
    // then are read again before they count as fresh.
    const onBoard = signedIn() ? account().user.onBoard : null;
    if (view.onBoard !== null && onBoard !== view.onBoard) cache.forEach((entry, key) => { if (key.startsWith('public|')) entry.at = 0; });
    view.onBoard = onBoard;
    // The song: that of my latest run when there has been one since the last visit, else the one chosen before.
    // recent: the songs of my runs, latest first; lastRun: the id of the latest run (app.js, lessons left out).
    const recent = opts.recent || [];
    if (opts.lastRun !== view.lastRun) { view.lastRun = opts.lastRun; if (itemOf(recent[0])) view.item = recent[0]; }
    if (!itemOf(view.item)) {
      const ids = items().map(item => item.id);
      view.item = recent.find(id => ids.includes(id)) || ids[0] || '';
    }
    view.focusCircles = opts.focus === 'circles';   // only for this visit: never left over for a later one
    current = cache.get(keyOf()) || null;
    host.addEventListener('click', onClick);
    host.addEventListener('submit', onSubmit);
    const acct = account();
    unsubscribe = acct && typeof acct.onChange === 'function' ? acct.onChange(onAccount) : null;
    paintAll();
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
    if (typeof unsubscribe === 'function') unsubscribe();
    unsubscribe = null;
    clearInterval(timer);
    clearTimeout(highlightTimer);
    cancelAnimationFrame(frame);
    tickets.board += 1; tickets.circles += 1; tickets.circle += 1;   // answers still on their way are dropped
    view.highlight = false;
    host = null;
    opts = null;
  }

  // A run of this song has just been accepted by the account service (app.js): every board of it, and my best on it,
  // is read again instead of being shown from before the run.
  function invalidate(itemId) {
    [...cache.keys()].forEach(key => { if (key.split('|')[1] === itemId) cache.delete(key); });
    if (host && view.item === itemId) loadBoard(true);
  }

  root.BeatLeaderboard = { mount, unmount, nextReset, invalidate };
})(typeof window !== 'undefined' ? window : null);
