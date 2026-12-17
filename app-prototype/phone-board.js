/* JQTempo 手机横屏版：排行榜（顶栏里的规则 ⓘ、结算倒计时、圈子按钮；页面本身由 leaderboard.js 画进 #leaderboard-page）。
   phone-ui.js 的页面模块：只在手机横屏的媒体查询成立时由 phone-ui.js 调用；样式在 phone-board.css。 */
(() => {
  'use strict';
  const Phone = window.BeatPhoneUI;
  if (!Phone || !Phone.register) return;
  Phone.register('board', (U) => {
    const { view, on, icon, esc } = U;
    // 本周榜 starts again on Monday 00:00, China time (as leaderboard.js counts it).
    function resetText(now = Date.now()) {
      const DAY = 864e5, CHINA = 8 * 36e5, local = new Date(now + CHINA);
      const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
      const next = midnight + (((8 - local.getUTCDay()) % 7) || 7) * DAY - CHINA;
      const left = Math.max(0, Math.floor((next - now) / 60000)), two = (n) => String(n).padStart(2, '0');
      return `本周榜 · <b>${Math.floor(left / 1440)} 天 ${two(Math.floor(left % 1440 / 60))}:${two(left % 60)}</b> 后结算`;
    }
    setInterval(() => { const el = document.getElementById('ph-reset'); if (el) el.innerHTML = resetText(); }, 20000);

    // The leaderboard's part of the top bar: the rules behind ⓘ (the page's own words, leaderboard.js), the week's
    // countdown, and 圈子 for a signed-in player. A guest's card says what signing in brings, so ⓘ is the rules only.
    function topbarHTML() {
      let middle = `<button type="button" class="ph-i" data-ph-tip data-ph-tip-from=".lb-head-note" aria-expanded="false" aria-label="排行榜规则">${icon('info')}</button><span class="ph-reset" id="ph-reset">${resetText()}</span>`;
      if (circlesOpen()) middle += `<button type="button" class="ph-tool${view.circles ? ' active' : ''}" data-phone-circles aria-pressed="${view.circles}">${icon('users')}<span>圈子</span></button>`;
      return middle;
    }

    // ---- 排行榜 ---------------------------------------------------------------------------------------------------
    // leaderboard.js draws the page into #leaderboard-page, as on a computer. Here its first screen is one row of
    // pickers and filters, the podium beside the list, and the bar of my place; the circles (mine and the ones
    // recommended) are their own page, opened from 圈子 in the top bar.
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
      closePicker();
      view.circles = open;
      const board = document.querySelector('.ph-board'), toggle = document.querySelector('[data-phone-circles]');
      if (board) board.classList.toggle('ph-circles', open);
      if (toggle) { toggle.classList.toggle('active', open); toggle.setAttribute('aria-pressed', String(open)); }
      // The lists were laid out while hidden: back to their tops, and leaderboard.js measures their fades again (a
      // scroll event is what it listens to).
      if (board) board.querySelectorAll('.lb-circles [data-lb-fit]').forEach((list) => { list.scrollTop = 0; list.dispatchEvent(new Event('scroll')); });
    }

    // ---- 选歌、选榜 -------------------------------------------------------------------------------------------------
    // The song tabs and the board's scope chips (全站榜, my circles, 加入 / 新建圈子) are leaderboard.js's own buttons;
    // the row shows only the chosen one of each (phone-board.css). Pressed, it opens a picker in the place of the podium
    // and the list. The picker is a <dialog> opened without a backdrop, so the back key closes it (phone-ui.js back()
    // presses the 关闭 of any open dialog), and its buttons carry the data-lb-* of the buttons they stand for:
    // leaderboard.js changes the board as it does on a computer.
    const PICKS = { songs: '选择歌曲', scopes: '选择榜单' };
    let pick = null;   // { el, name }
    function closePicker() {
      if (!pick || !pick.el.isConnected || !pick.el.open) { pick = null; return false; }
      pick.el.close();
      return true;
    }
    // The songs with their covers (app.js's boardItems); a whole track (「… · 整曲」) gets a small 整曲 tag.
    function songOptions(region) {
      const items = (window.BeatLab && window.BeatLab.boardItems) || [];
      return [...region.querySelectorAll('.lb-song')].map((b) => {
        const id = b.dataset.lbItem || '', chosen = b.classList.contains('active');
        const item = items.find((x) => x.id === id), [title, tag] = b.textContent.split(' · ');
        let cover = '';
        try { cover = item && item.cover && U.A ? U.A.cover(item.cover) : ''; } catch (_) { /* no cover: the name alone */ }
        return `<button type="button" class="ph-lb-opt${chosen ? ' on' : ''}" data-lb-item="${esc(id)}" aria-pressed="${chosen}">`
          + `${cover ? `<img src="${esc(cover)}" alt="" width="28" height="28" loading="lazy">` : ''}<span>${esc(title.trim())}</span>${tag ? `<em>${esc(tag.trim())}</em>` : ''}</button>`;
      }).join('');
    }
    // 全站榜 and every circle, then 加入 / 新建圈子 (and 重新加载 when the circles could not be read).
    function scopeOptions(region) {
      return [...region.querySelectorAll('button')].map((b) => {
        const chosen = b.classList.contains('active'), extra = b.matches('.lb-chip-add, .lb-chip-retry');
        const marks = [...b.attributes].filter((a) => a.name.startsWith('data-lb-')).map((a) => ` ${a.name}="${esc(a.value)}"`).join('');
        const svg = b.querySelector('svg'), name = b.querySelector('span'), small = b.querySelector('small');
        return `<button type="button" class="ph-lb-opt${chosen ? ' on' : ''}${extra ? ' extra' : ''}"${marks} aria-pressed="${chosen}">${svg ? svg.outerHTML : ''}`
          + `<span>${esc((name || b).textContent.trim())}</span>${small && !extra ? `<small>${esc(small.textContent.trim())}</small>` : ''}</button>`;
      }).join('');
    }
    // The pill of a strip: its chosen button, else (a board not among them yet) the first one.
    const pillOf = (strip) => (strip ? strip.querySelector('.active') || strip.querySelector('button') : null);
    function openPicker(name, trigger) {
      const board = trigger.closest('.lb-board'), region = board && board.querySelector(`[data-lb-region="${name}"]`);
      const open = pick && pick.el.isConnected && pick.el.open ? pick.name : '';
      closePicker();
      if (!region || open === name) return;   // pressed again: closed
      const el = document.createElement('dialog');
      el.className = 'ph-lb-pick';
      el.id = `ph-lb-pick-${name}`;
      el.setAttribute('aria-label', PICKS[name]);
      el.innerHTML = `<div class="ph-lb-pick-head"><strong>${PICKS[name]}</strong><button type="button" class="ph-lb-pick-x" aria-label="关闭">${icon('close')}</button></div>`
        + `<div class="ph-lb-pick-grid${name === 'scopes' ? ' scopes' : ''}">${name === 'songs' ? songOptions(region) : scopeOptions(region)}</div>`;
      // Any button closes it; the press goes on to leaderboard.js (the dialog stays in the page until it has closed).
      el.addEventListener('click', (event) => { if (event.target.closest('button')) el.close(); });
      el.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); el.close(); } });
      // The scope picker is as tall as its few rows: the board stays in sight under it, dimmed (phone-board.css), and is
      // out of reach and out of the reading order until the picker closes. The song picker covers the board.
      const under = name === 'scopes' ? board.querySelector('[data-lb-region="board"]') : null;
      if (under) { under.inert = true; under.setAttribute('aria-hidden', 'true'); }
      el.addEventListener('close', () => {
        const had = el.contains(document.activeElement);
        if (under) { under.inert = false; under.removeAttribute('aria-hidden'); }
        el.remove();
        if (pick && pick.el === el) pick = null;
        document.querySelectorAll(`#leaderboard-page [aria-controls="${el.id}"]`).forEach((b) => { b.setAttribute('aria-expanded', 'false'); b.removeAttribute('aria-controls'); });
        // The keyboard comes back to the pill (drawn again by leaderboard.js when the choice changed).
        const back = had && pillOf(document.querySelector(`#leaderboard-page [data-lb-region="${name}"]`));
        if (back) back.focus({ preventScroll: true });
      });
      board.appendChild(el);
      el.show();
      pick = { el, name };
      trigger.setAttribute('aria-controls', el.id);
      trigger.setAttribute('aria-expanded', 'true');
      const first = el.querySelector('.ph-lb-opt.on') || el.querySelector('.ph-lb-opt');
      if (first) first.focus({ preventScroll: true });
    }
    // The pill, or the strip around it (a press a little off the pill still counts), opens it; a press anywhere else
    // closes an open picker. Another button of the strip (hidden here, pressed by a script) does what it always does.
    document.addEventListener('click', (event) => {
      if (!on()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const strip = target.closest('#leaderboard-page .lb-board>.lb-songs, #leaderboard-page .lb-board>.lb-scopes');
      const trigger = pillOf(strip), pressed = target.closest('button');
      if (trigger && (!pressed || pressed === trigger) && !trigger.closest('.ph-circles')) { openPicker(strip.dataset.lbRegion, trigger); return; }
      if (pick && !target.closest('.ph-lb-pick')) closePicker();
    });

    return { topbarHTML, boardHTML, showCircles };
  });
})();
