/* BEATLAB · 演奏指导 (2026-12-07): the overlay between 开始演奏 and the count-in of a first play-along
   (demonstrations excluded), and over a paused game from its ⓘ button. Laid out like the free page's 鼓位引导
   (guide.js): a full-screen stage, the words at the bottom left, the buttons at the bottom right. Three steps:
     1 认清鼓区 / 认清琴键  the free page's 3D kit (or keyboard) fills the stage, as in free play; each of the eight
       is struck once, in lane order
     2 看准时机  the kit steps back into a card and the game's road comes in; notes come down it and each hit on
       the first target is judged with the game's windows
     3 开始之前  count-in, judgments, pause and restart, a slower speed or the demonstration (a tune plays itself)
   Two instruments: the drums (the printed mat, the 3D kit of guide.js) and the piano (a flat keyboard, the 3D
   keyboard of piano-3d.js), chosen by opts.piano. app.js owns everything outside the overlay: open(opts) brings
   the pads, the sound and the ticks; the hits of the sensor drum come in through hit(); onClose(reason) decides
   what closing means:
     'start' (开始演奏) · 'skip' (跳过指导) · 'close' (✕ / Esc) · 'done' (回到演奏, 完成) · 'leave' (the page changed).
   opts.mode 'learn' is the 使用指导 button of a page, with no song: no 跳过, and the last step ends on 完成. */
(() => {
  'use strict';
  const PERFECT = 0.075, GOOD = 0.15, NEAR = 0.35;   // the game's windows (engine.js); NEAR: still aimed at a note
  const FAR = 1.45, TRAVEL = 1.6;                     // the piano road's perspective (app.js drawChart) and seconds on it; the drums' lanes are straight (drawKitChart)
  const TIMING_PAD = 'snare', TIMING_GOAL = 3;
  const KNOW = 1, TIMING = 2, READY = 3;              // the steps
  const ORDER = ['kick', 'hat', 'snare', 'crash', 'tomHi', 'ride', 'tomMid', 'tomLo'];
  // The printed mat. Where each strip sits on it comes from app.js (opts.mat: left, top, width and height as shares of
  // the picture, MAT_ZONES); a zone's box is its strip with room for the outline, in the image's pixels (as guide.js).
  const MAT = { src: 'assets/drums/drums-face.webp?v=20261222.2', w: 2048, h: 1176 };
  const zoneBox = (id) => {
    const zone = G.opts && G.opts.mat && G.opts.mat[id];
    if (!zone) return [0, 0, 0, 0];
    return [zone[0] * MAT.w - 8, zone[1] * MAT.h - 8, zone[2] * MAT.w + 16, zone[3] * MAT.h + 16];
  };
  // Step 3's groove, one bar: [beat, pad]; every second bar ends on a tom fill.
  const GROOVE = [[0, 'kick'], [0, 'hat'], [0.5, 'hat'], [1, 'snare'], [1, 'hat'], [1.5, 'hat'], [2, 'kick'], [2, 'hat'], [2.5, 'kick'], [2.5, 'hat'], [3, 'snare'], [3, 'hat'], [3.5, 'hat']];
  const FILL = [[0, 'crash'], [0, 'kick'], [1, 'snare'], [2, 'kick'], [2.5, 'kick'], [3, 'tomHi'], [3.33, 'tomMid'], [3.67, 'tomLo']];
  // Step 3's tune for the piano: 小星星's first two bars (the second a step lower), played by itself.
  const TUNE = [[0, 'do'], [0.5, 'do'], [1, 'sol'], [1.5, 'sol'], [2, 'la'], [2.5, 'la'], [3, 'sol']];
  const TUNE2 = [[0, 'fa'], [0.5, 'fa'], [1, 'mi'], [1.5, 'mi'], [2, 're'], [2.5, 're'], [3, 'do']];
  const G = { open: false, step: 0, opts: null, root: null, ctx: null, raf: 0, size: { w: 0, h: 0, dpr: 1 }, flashes: {}, bursts: [], timers: {}, kit: null, kitApi: null, kitObserver: null };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel) => G.root.querySelector(sel);
  const nowSec = () => performance.now() / 1000;
  const ico = (name) => (G.opts && typeof G.opts.icon === 'function' ? G.opts.icon(name) : '');
  const padById = (id) => G.pads.find((p) => p.id === id);
  const pianoMode = () => !!(G.opts && G.opts.piano);
  const timingPad = () => (pianoMode() ? G.pads[0].id : TIMING_PAD);   // the snare, or the piano's first key (Do)
  const laneOrder = () => (pianoMode() ? G.pads.map((p) => p.id) : ORDER);
  const verb = () => (pianoMode() ? '弹' : '敲');
  const named = (pad) => (pianoMode() ? `${pad.short} ${pad.name}` : pad.name);   // 军鼓 · 1 Do

  // Where a pad sits on the mat, e.g. 从左数第 3 个: the zones stand from left to right in the order of the lanes
  // (the piano has no mat: its keys are in a row).
  function where(pad) {
    if (pianoMode()) return '';
    const i = G.pads.indexOf(pad);
    return i < 0 ? '' : `从左数第 ${i + 1} 个`;
  }

  function build() {
    if (G.root) return;
    const root = document.createElement('div');
    root.className = 'pg';
    root.id = 'play-guide';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'pg-title');
    root.innerHTML = `
      <canvas class="pg-canvas" aria-hidden="true"></canvas>
      <header class="pg-top">
        <div class="pg-brand"><b>JQTempo</b><span>演奏指导</span></div>
        <ol class="pg-progress" aria-label="指导进度">
          ${['认清鼓区', '看准时机', '开始之前'].map((t, i) => `<li data-step="${i + 1}"><i>0${i + 1}</i><span>${t}</span></li>`).join('')}
        </ol>
        <button type="button" class="pg-x" data-pg="close" aria-label="关闭演奏指导">✕</button>
      </header>
      <div class="pg-body">
        <div class="pg-road" aria-hidden="true"><div class="pg-judge"></div></div>
        <div class="pg-side">
          <figure class="pg-card">
            <div class="pg-kit"></div>
            <img class="pg-mat" src="${MAT.src}" width="${MAT.w}" height="${MAT.h}" alt="电子鼓垫：八条竖着的击打区，从左到右依次是踩镲、碎音镲、军鼓、高音通鼓、底鼓、中音通鼓、低音通鼓、叮叮镲" draggable="false">
            <div class="pg-zones" role="group" aria-label="鼓垫上的八个鼓区，点按即可敲击"></div>
            <div class="pg-keys" role="group" aria-label="八个琴键，点按即可弹奏"></div>
          </figure>
          <ul class="pg-tips"></ul>
        </div>
        <section class="pg-copy">
          <p class="pg-eyebrow"></p>
          <h2 id="pg-title" tabindex="-1"></h2>
          <p class="pg-text"></p>
          <p class="pg-status" aria-live="polite"></p>
          <p class="pg-say" aria-live="polite"></p>
        </section>
      </div>
      <footer class="pg-foot">
        <button type="button" class="pg-skip" data-pg="skip">跳过指导</button>
        <div class="pg-buttons">
          <button type="button" class="pg-back" data-pg="back" hidden>上一步</button>
          <button type="button" class="pg-next" data-pg="next">下一步</button>
        </div>
      </footer>`;
    document.body.appendChild(root);
    G.root = root;
    G.canvas = $('.pg-canvas');
    G.ctx = G.canvas.getContext('2d');
    G.road = $('.pg-road');
    root.addEventListener('click', (event) => {
      const b = event.target.closest('[data-pg]');
      if (b) { action(b.dataset.pg); return; }
      const zone = event.target.closest('[data-pg-pad],[data-pg-kit]');
      if (zone && event.detail === 0) strike(padOf(zone), G.opts.velocity, performance.now());   // Enter / Space on a zone
    });
    root.addEventListener('pointerdown', (event) => {
      const zone = event.target.closest('[data-pg-pad],[data-pg-kit]');
      if (!zone) return;
      event.preventDefault();
      strike(padOf(zone), event.pointerType === 'pen' && event.pressure > 0 ? event.pressure : G.opts.velocity, event.timeStamp);
    });
  }

  function action(name) {
    if (name === 'close') close('close');
    else if (name === 'skip') close('skip');
    else if (name === 'back') setStep(G.step - 1);
    else if (name === 'next') {
      if (G.step < 3) setStep(G.step + 1);
      else close(G.opts.mode === 'start' ? 'start' : 'done');
    }
  }

  // ==================== steps ====================

  function setStep(n) {
    n = Math.max(1, Math.min(3, n));
    G.step = n;
    G.root.dataset.step = String(n);
    G.flashes = {};
    G.bursts = [];
    say('', '');
    const review = G.opts.mode === 'review', learn = G.opts.mode === 'learn', item = G.opts.item, snare = padById(timingPad()), piano = pianoMode();
    G.root.querySelectorAll('.pg-progress li').forEach((li) => {
      const s = Number(li.dataset.step);
      li.classList.toggle('on', s === n);
      li.classList.toggle('done', s < n);
      if (s === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    const song = `《${item.title}》· ${G.opts.setting || ''}`;
    const first = G.pads[0], last = G.pads[G.pads.length - 1];
    const ready = learn
      ? ['STEP 3 / 3 · 开始之前', `记住这些，就去${piano ? '弹' : '敲'}一首吧。`, `从曲库或闯关选一首，点「开始演奏」后会先响预备拍。`, '完成']
      : ['STEP 3 / 3 · 开始之前', review ? '看完了，回到演奏。' : '准备好了，就开始吧。',
        review ? `${song} 已暂停，回去后点「继续演奏」接着来。` : `即将演奏 ${song}。`,
        review ? '回到演奏' : '开始演奏'];
    const copy = piano ? {
      [KNOW]: ['STEP 1 / 3 · 认清琴键', '先认识这八个琴键。',
        `从左到右是 ${first.short} 到 ${last.short}：${first.short} 是中间的 Do，${last.short} 是高一个八度的 Do，每个键上都标着数字和键盘按键。亮着的就是现在要找的：按鼓垫琴键面上的它、按它的键，或直接点它，把八个都弹一遍。`,
        '下一步 · 看准时机'],
      [TIMING]: ['STEP 2 / 3 · 看准时机', '音符碰到白线，就按下去。',
        `八条轨道从左到右，就是琴键 ${first.short} 到 ${last.short}。音符落到白线的那一刻按它的琴键，早了晚了都会提示。先用 ${snare.short}（${snare.name}）试几下：按最左边的琴键，按键盘 ${snare.key} 或数字 1，或点亮着的琴键。`,
        '下一步 · 开始之前'],
      [READY]: ready,
    }[n] : {
      [KNOW]: ['STEP 1 / 3 · 认清鼓区', '先认识你的八个鼓。',
        '鼓垫上的八条击打区，就是这套鼓的八个部分，像琴键一样从左到右排开，每条都标着名字和键盘按键。亮着的就是现在要找的：敲鼓垫上它的位置、按它的键，或直接点它，把八个都敲一遍。',
        '下一步 · 看准时机'],
      [TIMING]: ['STEP 2 / 3 · 看准时机', '音符碰到白线，就敲下去。',
        `八条轨道从左到右，对应鼓垫上从左到右的八个区。音符落到白线的那一刻敲它的鼓区，早了晚了都会提示。先用${snare.name}试几下：敲鼓垫${where(snare)}，按键盘 ${snare.key}，或点亮着的鼓区。`,
        '下一步 · 开始之前'],
      [READY]: ready,
    }[n];
    $('.pg-eyebrow').textContent = copy[0];
    $('#pg-title').textContent = copy[1];
    $('.pg-text').textContent = copy[2];
    $('.pg-tips').innerHTML = n === READY ? tipsHTML() : '';
    $('.pg-back').hidden = n === 1;
    $('.pg-skip').hidden = review || learn;
    const next = $('.pg-next');
    next.textContent = copy[3];
    next.classList.remove('ready');
    if (n === KNOW) G.know = { index: 0, found: new Set() };
    if (n === TIMING) {
      const beat = 60 / Math.max(70, Math.min(120, Number(G.opts.bpm) || 90));
      G.timing = { t0: nowSec() + 0.6, beat, notes: [], nextNote: 0, nextTick: 0, hits: 0, tried: false };   // after the kit has stepped back
    }
    if (n === READY) G.groove = { t0: nowSec() + 0.4, beat: 0.5, notes: [], nextBar: 0 };
    paintZones();
    status();
    requestAnimationFrame(sizeCanvas);
    if (!G.root.contains(document.activeElement) || document.activeElement.hidden) next.focus({ preventScroll: true });
  }

  // The words of the header's first step follow the instrument.
  function progressLabels() {
    const first = $('.pg-progress li[data-step="1"] span');
    if (first) first.textContent = pianoMode() ? '认清琴键' : '认清鼓区';
  }

  function tipsHTML() {
    const full = G.opts.item.fullTrack;
    const tips = [
      ['wave', '先数拍', full ? '整首歌先放前奏，倒数 3、2、1 后鼓点落下。' : '先响四下预备拍，数完音符就来。'],
      ['target', '看判定', pianoMode() ? 'PERFECT 最准，稍早、稍晚也算命中，弹错琴键不算。音符上写着要弹的数字。' : 'PERFECT 最准，稍早、稍晚也算命中，敲错鼓区不算。'],
      ['pause', '随时停', `Space 或 <span class="pg-ico">${ico('pause')}</span> 暂停，<span class="pg-ico">${ico('reset')}</span> 重来，<span class="pg-ico">${ico('info')}</span> 再看指导。`],
      ['headphones', '跟不上', '先听一遍示范，再跟着来。'],
    ];
    return tips.map(([i, t, d]) => `<li><span class="pg-tip-icon">${ico(i)}</span><b>${t}</b><p>${d}</p></li>`).join('');
  }

  // The free page's own kit — the 3D drums of guide.js (window.BeatFreeKit) or the 3D keyboard of piano-3d.js
  // (window.BeatPianoKit) — each drum / key with a label that names it and strikes it, so a learner sees what a
  // 「嗵鼓」 or a 「1↑」 actually is. It lies over the flat picture (the printed mat, the row of keys) and takes its
  // place once the scene is up; without WebGL the flat picture and its eight buttons stay, as before.
  function mountKit() {
    const host = $('.pg-kit');
    if (!host) return;
    const instrument = pianoMode() ? 'piano' : 'drum';
    if (host.dataset.instrument !== instrument || !host.querySelector('button')) {
      // in the card: the short name; on the full stage of step 1, as on the free page: the name and the key
      host.innerHTML = G.pads.map((p) => `<button type="button" class="pg-kit-pad" data-pad="${esc(p.id)}" data-pg-kit="${esc(p.id)}" style="--c:${esc(p.color)}" aria-label="${esc(p.name)}${pianoMode() ? `（${esc(p.short)}）` : ''}，键盘 ${esc(p.key)}"><span class="pg-kit-short">${esc(p.short)}</span><span class="pg-kit-name">${esc(named(p))}</span><kbd>${esc(p.key)}</kbd></button>`).join('');
      host.dataset.instrument = instrument;
      host.classList.remove('has3d');
      host.closest('.pg-card')?.classList.remove('kit-ready');
      G.root.classList.remove('kit-ready');
    }
    G.kit = host;
    const kit = pianoMode() ? window.BeatPianoKit : window.BeatFreeKit;
    G.kitApi = kit || null;
    if (!kit) return;
    // The kit marks the host .has3d when its scene is ready; the card follows so the flat picture steps back only
    // then, and the overlay too: step 1 gives the whole stage to the kit only once there is a kit to show.
    if (!G.kitObserver) {
      G.kitObserver = new MutationObserver(() => {
        const on = !!(G.kit && G.kit.classList.contains('has3d'));
        const card = G.kit && G.kit.closest('.pg-card');
        if (card) card.classList.toggle('kit-ready', on);
        G.root.classList.toggle('kit-ready', on);
      });
      G.kitObserver.observe(host, { attributes: true, attributeFilter: ['class'] });
    }
    kit.mount(host, (pad, event) => {
      if (G.open) strike(pad, event && event.pressure > 0 ? event.pressure : G.opts.velocity, performance.now());
    });
  }

  // A hit lights its drum on the 3D kit as it lights its lane (silent: the sound is already playing).
  function kitShow(pad, velocity) {
    if (G.kit && G.kitApi) G.kitApi.show(pad.id, Number.isFinite(velocity) ? velocity : 0.75);
  }

  // The zones of the printed mat: each one can be struck; the one to strike glows in its pad's colour.
  function buildZones() {
    $('.pg-zones').innerHTML = G.pads.map((p) => {
      const [x, y, w, h] = zoneBox(p.id);
      const box = `left:${(x / MAT.w * 100).toFixed(2)}%;top:${(y / MAT.h * 100).toFixed(2)}%;width:${(w / MAT.w * 100).toFixed(2)}%;height:${(h / MAT.h * 100).toFixed(2)}%`;
      return `<button type="button" class="pg-zone" data-pg-pad="${esc(p.id)}" style="--c:${esc(p.color)};${box}" aria-label="${esc(p.name)}，键盘 ${esc(p.key)}"><span class="pg-tag">${esc(p.short)}</span></button>`;
    }).join('');
    // The piano's keys, in a row: number on top, solfa under it, its colour along the bottom.
    $('.pg-keys').innerHTML = G.pads.map((p) => `<button type="button" class="pg-key" data-pg-pad="${esc(p.id)}" style="--c:${esc(p.color)}" aria-label="${esc(p.name)}（${esc(p.short)}），键盘 ${esc(p.key)}"><b>${esc(p.short)}</b><span>${esc(p.name)}</span></button>`).join('');
  }
  function target() {
    if (G.step === KNOW) return laneOrder()[G.know.index];
    if (G.step === TIMING) return timingPad();
    return '';
  }
  // The pad of a control: a zone of the printed mat (data-pg-pad) or a name label over the 3D kit (data-pg-kit).
  const padOf = (el) => el.dataset.pgPad || el.dataset.pgKit;
  const padControls = () => G.root.querySelectorAll('[data-pg-pad],[data-pg-kit]');
  function paintZones() {
    const t = target();
    padControls().forEach((b) => {
      const id = padOf(b);
      b.classList.toggle('target', id === t);
      b.classList.toggle('dim', G.step === TIMING && id !== t);
      b.classList.toggle('found', G.step === KNOW && G.know.found.has(id) && id !== t);
    });
  }
  function flashZone(id, cls) {
    padControls().forEach((b) => {
      if (padOf(b) !== id) return;
      b.classList.remove('lit', 'miss');
      void b.offsetWidth;
      b.classList.add(cls);
    });
    clearTimeout(G.timers[id]);
    G.timers[id] = setTimeout(() => {
      if (!G.root) return;
      padControls().forEach((b) => { if (padOf(b) === id) b.classList.remove(cls); });
    }, cls === 'miss' ? 360 : 200);
  }

  function status() {
    const el = $('.pg-status');
    let html = '', done = false;
    if (G.step === TIMING) {
      const n = Math.min(TIMING_GOAL, G.timing.hits);
      done = n >= TIMING_GOAL;
      html = `<span class="pg-dots">${Array.from({ length: TIMING_GOAL }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span><span>${done ? '节奏找到了，可以去下一步' : `准时命中 ${n} / ${TIMING_GOAL}`}</span>`;
    } else if (G.step === KNOW) {
      const S = G.know, order = laneOrder(), pad = padById(order[S.index]);
      done = S.found.size >= order.length;
      html = `<span class="pg-dots">${order.map((id) => `<i class="${S.found.has(id) ? 'on' : ''}" style="--c:${esc(padById(id).color)}"></i>`).join('')}</span><span>${done ? (pianoMode() ? '八个琴键都认识了，可以去下一步' : '八个鼓区都认识了，可以去下一步') : `已找到 ${S.found.size} / ${order.length} · 现在找 <b style="color:${esc(pad.color)}">${esc(named(pad))}</b> · 键盘 ${esc(pad.key)}${pianoMode() ? '' : ` · 鼓垫${where(pad)}`}`}</span>`;
    }
    el.innerHTML = html;
    el.classList.toggle('done', done);
    $('.pg-next').classList.toggle('ready', done);
  }

  // The verdict of a hit: large over the road, and once more in words under the status for a screen reader.
  function say(text, kind) {
    const el = G.root && $('.pg-judge');
    if (!el) return;
    el.className = 'pg-judge';
    el.textContent = text;
    $('.pg-say').textContent = text;
    if (!text) return;
    void el.offsetWidth;
    el.classList.add('show', kind || 'info');
  }

  // ==================== hits ====================

  function strike(id, velocity, at, silent = false) {
    if (!G.open || G.step === READY) return;
    const pad = padById(id);
    if (!pad) return;
    if (!silent) G.opts.sound?.(id, Number.isFinite(velocity) ? velocity : 0.75);
    const ms = performance.now();
    G.flashes[id] = ms;
    kitShow(pad, velocity);
    const t = (Number.isFinite(at) && at <= ms + 5 && ms - at < 1000 ? at : ms) / 1000;
    if (G.step === TIMING) judgeTiming(pad, t);
    else judgeZone(pad);
  }

  function judgeTiming(pad, t) {
    const T = G.timing, snare = padById(timingPad());
    T.tried = true;
    if (pad.id !== timingPad()) {
      flashZone(pad.id, 'miss');
      say(`这是${named(pad)} · 先${verb()}${named(snare)}（${snare.key}）`, 'bad');
      return;
    }
    flashZone(pad.id, 'lit');
    let best = null;
    for (const n of T.notes) if (!n.done && Math.abs(t - n.time) <= NEAR && (!best || Math.abs(t - n.time) < Math.abs(t - best.time))) best = n;
    if (!best) { say(`等音符到线再${verb()}`, 'bad'); return; }
    const d = t - best.time, a = Math.abs(d);
    best.done = true;
    if (a <= GOOD) {
      T.hits++;
      burst(pad, a <= PERFECT);
      say(a <= PERFECT ? 'PERFECT · 准确' : `${d < 0 ? '稍早一点' : '稍晚一点'} · 命中`, a <= PERFECT ? 'perfect' : 'good');
      status();
    } else say(d < 0 ? '早了 · 等它碰到白线' : '晚了 · 快到线就准备', 'bad');
  }

  function judgeZone(pad) {
    const S = G.know, order = laneOrder(), want = padById(order[S.index]);
    if (pad.id !== want.id) {
      flashZone(pad.id, 'miss');
      say(`这是${named(pad)}（${pad.key}）· 找${named(want)}`, 'bad');
      return;
    }
    flashZone(pad.id, 'lit');
    S.found.add(pad.id);
    say(pianoMode() ? named(pad) : `${pad.name} · 鼓垫${where(pad)}`, 'perfect');
    S.index = (S.index + 1) % order.length;
    paintZones();
    status();
  }

  function burst(pad, perfect) {
    G.bursts.push({ i: G.pads.indexOf(pad), at: performance.now(), color: pad.color, perfect });
  }

  // ==================== the stage ====================

  // The canvas covers the whole screen; the road is drawn in the box of .pg-road, wherever the layout put it.
  function sizeCanvas() {
    if (!G.open || !G.canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = innerWidth, h = innerHeight;
    G.canvas.width = Math.round(w * dpr);
    G.canvas.height = Math.round(h * dpr);
    G.size = { w, h, dpr };
  }

  function frame() {
    if (!G.open) return;
    G.raf = requestAnimationFrame(frame);
    const t = nowSec();
    if (G.step === TIMING) timingClock(t);
    if (G.step === READY) grooveClock(t);
    draw(t);
  }

  // Step 2: a steady pulse (a tick on every beat) and a snare note every second beat from the fifth on.
  function timingClock(t) {
    const T = G.timing;
    while (T.t0 + T.nextTick * T.beat < t - 0.03) T.nextTick++;
    for (let at = T.t0 + T.nextTick * T.beat; at < t + 0.12; at = T.t0 + T.nextTick * T.beat) {
      G.opts.tick?.(Math.max(0, at - t), T.nextTick % 4 === 0);
      T.nextTick++;
    }
    for (let at = T.t0 + (4 + 2 * T.nextNote) * T.beat; at < t + TRAVEL + 0.2; at = T.t0 + (4 + 2 * T.nextNote) * T.beat) {
      T.notes.push({ time: at, pad: timingPad(), done: false });
      T.nextNote++;
    }
    for (const n of T.notes) {
      if (!n.done && n.time < t - GOOD) { n.done = true; if (T.tried) say(`没${verb()}到 · 下一个跟上`, 'info'); }
    }
    T.notes = T.notes.filter((n) => n.time > t - 1);
  }

  // Step 3: a groove (the piano: 小星星) plays itself, silently; each note lights its lane as it reaches the line.
  function grooveClock(t) {
    const D = G.groove, bar = D.beat * 4;
    for (let at = D.t0 + D.nextBar * bar; at < t + TRAVEL + 0.3; at = D.t0 + D.nextBar * bar) {
      const notes = pianoMode() ? (D.nextBar % 2 ? TUNE2 : TUNE) : (D.nextBar % 2 ? FILL : GROOVE);
      for (const [b, pad] of notes) D.notes.push({ time: at + b * D.beat, pad, done: false });
      D.nextBar++;
    }
    for (const n of D.notes) {
      if (!n.done && n.time <= t) {
        n.done = true;
        const pad = padById(n.pad);
        if (pad) { G.flashes[pad.id] = performance.now(); burst(pad, false); kitShow(pad, 0.8); }
      }
    }
    D.notes = D.notes.filter((n) => n.time > t - 1);
  }

  function draw(t) {
    const { w, h, dpr } = G.size, ctx = G.ctx;
    if (!w || !h) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (G.step === KNOW) return;   // step 1 is the kit's alone
    const R = G.road.getBoundingClientRect();
    if (R.width < 80 || R.height < 80) return;
    const pads = G.pads, n = pads.length, labels = Math.max(34, Math.min(44, R.height * 0.12));
    const top = R.top, hitY = R.bottom - labels, mid = R.left + R.width / 2, roadW = R.width * 0.94, span = hitY - top;
    // the piano's road narrows into the distance; the drums' lanes run straight down, as in the game
    const far = pianoMode() ? FAR : 0;
    const halfAt = (u) => roadW / 2 / (1 + u * far), ln = (u) => roadW / n / (1 + u * far), lx = (i, u) => mid + (i - n / 2) / n * 2 * halfAt(u);
    const yAt = (u) => (far ? hitY - span * (1 - 1 / (1 + u * far)) / (1 - 1 / (1 + far)) : hitY - span * u);
    const lane = (i, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(lx(i, 0), hitY); ctx.lineTo(lx(i, 1), top); ctx.lineTo(lx(i + 1, 1), top); ctx.lineTo(lx(i + 1, 0), hitY); ctx.closePath(); ctx.fill(); };
    const focus = pads.findIndex((p) => p.id === target());
    const ms = performance.now();
    // the light of the stage: a violet pool under the road and two soft beams onto it
    const wash = ctx.createRadialGradient(mid, hitY, 10, mid, hitY, Math.max(R.width * 0.8, 320)); wash.addColorStop(0, 'rgba(139,92,246,.3)'); wash.addColorStop(1, 'rgba(139,92,246,0)'); ctx.fillStyle = wash; ctx.fillRect(0, 0, w, h);
    [[-0.38, -0.12], [0.38, 0.12]].forEach(([fx, tilt]) => {
      const x = mid + fx * R.width, foot = x + R.width * tilt, bw = R.width * 0.2;
      const g = ctx.createLinearGradient(0, 0, 0, hitY); g.addColorStop(0, 'rgba(139,92,246,0)'); g.addColorStop(1, 'rgba(139,92,246,.08)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - bw * 0.15, 0); ctx.lineTo(x + bw * 0.15, 0); ctx.lineTo(foot + bw * 0.55, hitY); ctx.lineTo(foot - bw * 0.55, hitY); ctx.closePath(); ctx.fill();
    });
    // the road, fading into the dark at its far end
    ctx.beginPath(); ctx.moveTo(mid - halfAt(0), hitY); ctx.lineTo(mid - halfAt(1), top); ctx.lineTo(mid + halfAt(1), top); ctx.lineTo(mid + halfAt(0), hitY); ctx.closePath();
    const road = ctx.createLinearGradient(0, top, 0, hitY); road.addColorStop(0, 'rgba(22,17,48,0)'); road.addColorStop(0.25, 'rgba(22,17,48,.75)'); road.addColorStop(1, 'rgba(12,10,28,.96)'); ctx.fillStyle = road; ctx.fill();
    const edge = ctx.createLinearGradient(0, top, 0, hitY); edge.addColorStop(0, 'rgba(139,92,246,0)'); edge.addColorStop(0.3, 'rgba(139,92,246,.6)'); edge.addColorStop(1, 'rgba(167,139,250,.75)');
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(mid - halfAt(0), hitY); ctx.lineTo(mid - halfAt(1), top); ctx.moveTo(mid + halfAt(0), hitY); ctx.lineTo(mid + halfAt(1), top); ctx.stroke();
    if (focus >= 0) lane(focus, pads[focus].color + '24');
    if (G.step === TIMING) pads.forEach((p, i) => { if (i !== focus) lane(i, 'rgba(5,4,12,.5)'); });
    ctx.lineWidth = 1;
    for (let i = 1; i < n; i++) {
      const g = ctx.createLinearGradient(0, top, 0, hitY); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,.08)');
      ctx.strokeStyle = g; ctx.beginPath(); ctx.moveTo(lx(i, 0), hitY); ctx.lineTo(lx(i, 1), top); ctx.stroke();
    }
    // a hit lights its lane for a moment
    pads.forEach((p, i) => {
      const f = G.flashes[p.id] ? 1 - (ms - G.flashes[p.id]) / 320 : 0;
      if (f <= 0) return;
      const g = ctx.createLinearGradient(0, hitY, 0, yAt(0.55));
      g.addColorStop(0, p.color + Math.round(f * 168).toString(16).padStart(2, '0')); g.addColorStop(1, p.color + '00');
      lane(i, g);
    });
    // beat lines and notes
    const notes = [], clock = G.step === TIMING ? G.timing : G.step === READY ? G.groove : null;
    if (clock) {
      for (let b = Math.max(0, Math.floor((t - clock.t0) / clock.beat)); ; b++) {
        const at = clock.t0 + b * clock.beat, u = (at - t) / TRAVEL;
        if (u > 1) break;
        if (u < 0) continue;
        const hw = halfAt(u), bar = b % 4 === 0;
        ctx.strokeStyle = bar ? 'rgba(167,139,250,.38)' : 'rgba(255,255,255,.07)'; ctx.lineWidth = bar ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(mid - hw, yAt(u)); ctx.lineTo(mid + hw, yAt(u)); ctx.stroke();
      }
      for (const note of clock.notes) if (!note.done) { const u = (note.time - t) / TRAVEL; if (u >= -0.08 && u <= 1) notes.push([u, pads.findIndex((p) => p.id === note.pad)]); }
    }
    notes.sort((a, b) => b[0] - a[0]);
    for (const [u, i] of notes) {
      if (i < 0) continue;
      const x = lx(i + 0.5, u), lw = ln(u), y = yAt(u), bw = lw * 0.72, bh = Math.max(5, Math.min(18, lw * 0.2)), c = pads[i].color;
      const fade = Math.max(0, Math.min(1, (1 - u) / 0.25));   // notes come out of the dark at the far end
      ctx.globalAlpha = 0.3 * fade; ctx.fillStyle = c;
      ctx.beginPath(); ctx.roundRect(x - bw / 2 - bh * 0.8, y - bh * 0.85, bw + bh * 1.6, bh * 1.7, bh); ctx.fill();
      ctx.globalAlpha = fade;
      ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, Math.min(bh / 2, bw * 0.22)); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.62)'; ctx.beginPath(); ctx.roundRect(x - bw / 2 + bh * 0.5, y - bh / 2 + bh * 0.2, Math.max(0, bw - bh), Math.max(1, bh * 0.24), bh * 0.12); ctx.fill();
      ctx.globalAlpha = 1;
    }
    // the judging line
    ctx.fillStyle = 'rgba(255,94,156,.2)'; ctx.fillRect(mid - halfAt(0), hitY - 4, roadW, 8);
    ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(mid - halfAt(0), hitY); ctx.lineTo(mid + halfAt(0), hitY); ctx.stroke();
    // a ring where a hit landed
    G.bursts = G.bursts.filter((b) => ms - b.at < 420);
    for (const b of G.bursts) {
      const k = (ms - b.at) / 420, r = 6 + k * ln(0) * (b.perfect ? 0.75 : 0.55);
      ctx.strokeStyle = b.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 3 - 2 * k;
      ctx.beginPath(); ctx.ellipse(lx(b.i + 0.5, 0), hitY, r, r * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // under the line: each lane's name and key
    const small = roadW / n < 52;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    pads.forEach((p, i) => {
      const x = lx(i + 0.5, 0), on = i === focus;
      ctx.globalAlpha = G.step === TIMING && !on ? 0.4 : 1;
      ctx.fillStyle = on ? p.color : 'rgba(244,242,255,.72)';
      ctx.font = `${on ? 800 : 600} ${small ? 10.5 : 11.5}px "Noto Sans SC","Microsoft YaHei",sans-serif`;
      ctx.fillText(pianoMode() ? `${p.short} ${p.name}` : p.short, x, hitY + labels * 0.38);
      ctx.fillStyle = on ? p.color : 'rgba(169,164,198,.8)';
      ctx.font = `700 ${small ? 9.5 : 10}px Outfit,sans-serif`;
      ctx.fillText(p.key, x, hitY + labels * 0.78);
    });
    ctx.globalAlpha = 1;
  }

  // ==================== open / close ====================

  // opts: {mode: 'start'|'review', piano: true for the piano (default: the drums), item: {title, fullTrack}, setting,
  //        bpm, pads: [{id,name,short,key,color}] (the piano: its keys, short = 1…1↑, name = Do…), mat (drums: app.js MAT_ZONES),
  //        velocity, icon(name), sound(pad, velocity), tick(delaySeconds, accent), onClose(reason)}
  function open(opts) {
    if (G.open || !opts || !Array.isArray(opts.pads) || !opts.pads.length) return false;
    build();
    G.open = true;
    G.opts = Object.assign({ mode: 'start', velocity: 0.75, mat: {} }, opts);
    G.pads = G.opts.pads;
    G.root.classList.toggle('piano', pianoMode());
    progressLabels();
    buildZones();
    mountKit();
    document.body.classList.add('play-guide-open');
    G.root.hidden = false;
    G.root.scrollTop = 0;
    G.root.classList.remove('shown');
    requestAnimationFrame(() => { if (G.open) G.root.classList.add('shown'); });
    G.root.classList.toggle('review', G.opts.mode === 'review');
    setStep(1);
    sizeCanvas();
    cancelAnimationFrame(G.raf);
    G.raf = requestAnimationFrame(frame);
    $('.pg-next').focus({ preventScroll: true });
    return true;
  }

  function close(reason = 'close') {
    if (!G.open) return;
    G.open = false;
    G.step = 0;
    cancelAnimationFrame(G.raf);
    Object.values(G.timers).forEach(clearTimeout);
    G.timers = {};
    G.root.classList.remove('shown');
    document.body.classList.remove('play-guide-open');
    if (G.kitApi) G.kitApi.unmount();   // the 3D scene goes back with the overlay frozen behind it
    G.kit = G.kitApi = null;
    const root = G.root;
    setTimeout(() => { if (!G.open) root.hidden = true; }, 320);
    const done = G.opts.onClose;
    G.opts = null;
    if (typeof done === 'function') done(reason);
  }

  // ==================== keys ====================

  // Everything typed while the guide is open stays here: the drum keys play it, Space and Enter work its buttons,
  // and nothing reaches the page underneath (Space there would pause or resume the game).
  window.addEventListener('keydown', (event) => {
    if (!G.open) return;
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); close('close'); return; }
    if (event.key === 'Tab') {
      const list = [...G.root.querySelectorAll('button:enabled')].filter((b) => !b.hidden && b.offsetParent !== null);
      if (!list.length) return;
      const i = list.indexOf(document.activeElement);
      if (event.shiftKey && i <= 0) { event.preventDefault(); list[list.length - 1].focus(); }
      else if (!event.shiftKey && (i === -1 || i === list.length - 1)) { event.preventDefault(); list[0].focus(); }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const pad = G.pads.find((p) => event.code === `Key${p.key}`) || G.pads.find((p) => p.key.toLowerCase() === String(event.key).toLowerCase())
      || (pianoMode() ? G.pads.find((p) => p.digit && (event.code === `Digit${p.digit}` || event.code === `Numpad${p.digit}`)) : null);
    if (pad) {
      event.preventDefault();
      if (!event.repeat) strike(pad.id, event.shiftKey ? 1 : G.opts.velocity, event.timeStamp);
    }
  }, true);
  window.addEventListener('resize', () => { if (G.open) sizeCanvas(); });

  window.BeatPlayGuide = {
    open, close,
    // hit(pad, velocity, at, silent): a hit from outside (the sensor drum through app.js); `at` on the performance.now() clock.
    hit: (pad, velocity, at, silent) => strike(pad, velocity, at, silent === true),
    get isOpen() { return G.open; },
    get step() { return G.step; },
    // When the next note of step 2 (看准时机) reaches the line (performance.now() ms), or null: for timing checks.
    get nextNoteAt() {
      if (!G.open || G.step !== TIMING) return null;
      const n = G.timing.notes.find((note) => !note.done && note.time > nowSec() - GOOD);
      return n ? n.time * 1000 : null;
    },
  };
})();
