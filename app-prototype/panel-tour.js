/* JQTempo 歌曲面板的新手引导：其余地方变暗变模糊，一圈亮光圈住一处，旁边一张小卡片说明它，点「下一步」走到下一处。
   app.js 在第一次打开一首歌的面板时调用 window.BeatPanelTour.start({ root, steps, piano })：
   root 是 #dialog（引导层放在它里面，所以在模态对话框之上、也能点），steps 是 [{ target, title, text, sub, demo }]，
   target 是 root 里的选择器，demo 是 'hand'（跟手）或 'tap'（跟拍）的小图例。样式在 panel-tour.css。 */
(() => {
  'use strict';
  const GAP = 10, EDGE = 8, PAD = 5;
  const pathClip = !!(window.CSS && CSS.supports && CSS.supports('clip-path', 'path(evenodd, "M0 0H1V1Z")'));
  let tour = null;

  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

  // 跟手：音符落到判定线就停住，「等你…」，敲对了才走。跟拍：音符按拍子一直往下落，右上角的四个点是拍子，没跟上的变灰「漏击」。
  function demoHTML(kind) {
    const lanes = '<i class="pd-lane l1"></i><i class="pd-lane l2"></i><i class="pd-lane l3"></i><i class="pd-line"></i>';
    if (kind === 'hand') return `<div class="pd hand" aria-hidden="true">${lanes}<i class="pd-n"></i><i class="pd-wait">等你…</i><i class="pd-tap"></i><i class="pd-ok">✓</i></div>`;
    if (kind === 'tap') return `<div class="pd tap" aria-hidden="true">${lanes}<i class="pd-n n1"></i><i class="pd-n n2"></i><i class="pd-n n3"></i><i class="pd-n n4"></i><i class="pd-miss">漏击</i><span class="pd-beat"><i></i><i></i><i></i><i></i></span></div>`;
    return '';
  }

  const target = () => {
    const step = tour && tour.steps[tour.i];
    const el = step && tour.root.querySelector(step.target);
    return el && el.getClientRects().length ? el : null;
  };

  function render() {
    const { steps, i, card } = tour, step = steps[i], last = i === steps.length - 1;
    card.classList.remove('show');
    card.setAttribute('aria-label', `${i + 1}/${steps.length} ${step.title}`);
    card.innerHTML = `<div class="ptour-head"><span class="ptour-count">${i + 1}/${steps.length}</span><h3 class="ptour-title">${esc(step.title)}</h3></div>`
      + `<div class="ptour-body${step.demo ? ' has-demo' : ''}">${demoHTML(step.demo)}<div class="ptour-text"><p>${esc(step.text)}</p>${step.sub ? `<p class="ptour-sub">${esc(step.sub)}</p>` : ''}</div></div>`
      + `<div class="ptour-foot"><span class="ptour-dots" aria-hidden="true">${steps.map((_, k) => `<i${k === i ? ' class="on"' : ''}></i>`).join('')}</span>`
      + `${last ? '' : '<button type="button" class="ptour-skip" data-ptour="skip">跳过</button>'}<button type="button" class="ptour-next" data-ptour="next">${last ? '知道了' : '下一步'}</button></div>`;
    const el = target();
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    place();
    requestAnimationFrame(() => { if (tour) { card.classList.add('show'); card.querySelector('[data-ptour="next"]').focus({ preventScroll: true }); } });
  }

  function roundRect(x, y, w, h, r) {
    return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}`
      + `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
  }

  // The ring and the hole in the shade go round the target; the card goes below it, else above, else beside it,
  // else wherever there is most room (over the blurred rest of the panel).
  function place() {
    if (!tour) return;
    tour.frame = 0;
    if (!tour.el.isConnected) tour.root.appendChild(tour.el);   // the panel drawn anew (a turn of the phone) took it out
    for (const child of tour.root.children) if (child !== tour.el) child.inert = true;   // a panel drawn again stays behind the tour
    const el = target();
    if (!el) { next(); return; }
    const vw = document.documentElement.clientWidth || innerWidth, vh = innerHeight;
    const b = el.getBoundingClientRect();
    const x = Math.round(b.left - PAD), y = Math.round(b.top - PAD), w = Math.round(b.width + PAD * 2), h = Math.round(b.height + PAD * 2);
    const radius = Math.min(h / 2, w / 2, (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 8) + PAD);
    Object.assign(tour.ring.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${radius}px` });
    tour.shade.style.clipPath = pathClip
      ? `path(evenodd, "M0 0H${vw}V${vh}H0Z${roundRect(x, y, w, h, radius)}")`
      : `polygon(evenodd, 0 0, ${vw}px 0, ${vw}px ${vh}px, 0 ${vh}px, 0 0, ${x}px ${y}px, ${x + w}px ${y}px, ${x + w}px ${y + h}px, ${x}px ${y + h}px, ${x}px ${y}px)`;
    const card = tour.card, cw = card.offsetWidth, ch = card.offsetHeight;
    const clampX = (v) => Math.max(EDGE, Math.min(vw - cw - EDGE, v)), clampY = (v) => Math.max(EDGE, Math.min(vh - ch - EDGE, v));
    const below = vh - (y + h) - GAP - EDGE, above = y - GAP - EDGE, right = vw - (x + w) - GAP - EDGE, left = x - GAP - EDGE;
    let top, lx;
    if (ch <= below) { top = y + h + GAP; lx = clampX(x + w / 2 - cw / 2); }
    else if (ch <= above) { top = y - GAP - ch; lx = clampX(x + w / 2 - cw / 2); }
    else if (cw <= right) { lx = x + w + GAP; top = clampY(y + h / 2 - ch / 2); }
    else if (cw <= left) { lx = x - GAP - cw; top = clampY(y + h / 2 - ch / 2); }
    else { top = below >= above ? vh - ch - EDGE : EDGE; lx = clampX(x + w / 2 - cw / 2); }
    card.style.left = `${Math.round(lx)}px`;
    card.style.top = `${Math.round(top)}px`;
  }
  const later = () => { if (tour && !tour.frame) tour.frame = requestAnimationFrame(place); };

  function next() {
    if (!tour) return;
    if (tour.i >= tour.steps.length - 1) { close('done'); return; }
    tour.i += 1;
    render();
  }

  function onKey(event) {
    if (!tour) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close('skip'); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); next(); }
  }
  function onClick(event) {
    const button = event.target instanceof Element && event.target.closest('[data-ptour]');
    if (!button || !tour) return;
    if (button.dataset.ptour === 'next') next(); else close('skip');
  }
  // A close event comes as a task: one queued by a dialog closed and opened again at once (游客继续) is not this one's.
  const onClosed = () => { if (tour && !tour.root.open) close('closed'); };

  function start({ root, steps, piano = false, onEnd } = {}) {
    if (tour || !root || !Array.isArray(steps) || !steps.length) return false;
    const el = document.createElement('div');
    el.className = `ptour${piano ? ' piano' : ''}`;
    el.innerHTML = '<div class="ptour-shade"></div><div class="ptour-ring" aria-hidden="true"></div><div class="ptour-card" role="dialog" aria-modal="true"></div>';
    root.appendChild(el);
    tour = { root, steps, i: 0, el, onEnd, frame: 0, shade: el.children[0], ring: el.children[1], card: el.children[2] };
    tour.observer = new MutationObserver(later);
    tour.observer.observe(root, { childList: true, subtree: true });
    el.addEventListener('click', onClick);
    root.addEventListener('scroll', later, true);
    root.addEventListener('close', onClosed);
    window.addEventListener('resize', later);
    document.addEventListener('keydown', onKey, true);
    render();
    return true;
  }

  function close(reason = 'skip') {
    if (!tour) return;
    const { root, el, observer, onEnd, frame } = tour;
    tour = null;
    cancelAnimationFrame(frame);
    observer.disconnect();
    root.removeEventListener('scroll', later, true);
    root.removeEventListener('close', onClosed);
    window.removeEventListener('resize', later);
    document.removeEventListener('keydown', onKey, true);
    el.remove();
    for (const child of root.children) child.inert = false;
    if (reason !== 'closed') root.querySelector('[data-action="start-play"]')?.focus({ preventScroll: true });
    if (typeof onEnd === 'function') onEnd(reason);
  }

  window.BeatPanelTour = { start, close, get isOpen() { return !!tour; } };
})();
