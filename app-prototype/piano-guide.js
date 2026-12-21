/* JQTempo · 琴键引导 (piano-position guide)

   The piano side of free play, opened from its 琴键引导 button (app.js). Laid out like the drums' 鼓位引导
   (guide.js) so that the two sides of the mat teach the same way: a full-screen stage, the printed mat in
   front, the words at the bottom left, the buttons at the bottom right.

   Step 1  实物琴垫: the mat's 电子琴 face (assets/piano/piano-face.webp), eight keys from 1 to 1↑, beside the 3D
           keyboard
   Step 2  一一对应: the eight printed key caps are cut out of the artwork, fly onto their keys of the 3D
           keyboard (piano-3d.js) and stay beside them as a name and its keyboard letter; every landing
           plays that key
   Step 3  合并记住: the key caps fly back into the artwork; once it is whole again it lights each key in
           reading order, then a key can be tapped to hear it again and 开始演奏 returns to free play

   Without WebGL (offline, no WebGL) the same three steps run with the key caps flying to a ring instead.

   window.BeatPianoGuide.open({velocity, sound(id, velocity), unlock(), onClose(reason)}) — app.js gives it the
   sound (and a way to start it on a tap) and decides what closing means: 'complete' 开始演奏, 'skip' 跳过引导, 'close' ✕ / Esc, 'leave' the page
   changed. hit(pad, velocity, silent) takes the sensor keyboard's strikes; isOpen and step tell app.js
   where it is.

   演奏指导 of a piano play-along (2026-12-09), as the drums' (guide.js openPlay): the 钢琴 page's 使用指导, the first
   play-along of a piano song and the ⓘ over a paused piano game, opened with openPlay(opts). Steps 1-3 as above, then
   Step 4  对应琴轨: the key caps leave the mat and line up under the eight lanes of the piano's road, 1 to 1↑ from left
           to right; a note then falls into one lane after another and waits on the line until its key is played.
   opts: {mode: 'start'|'review'|'learn', item: {title}, setting, velocity, sound(id, velocity), unlock(), onClose(reason)};
   closing: 'start' 开始演奏, 'skip' 跳过指导, 'close' ✕ / Esc, 'done' 完成 / 回到演奏, 'leave' the page changed. playOpen tells
   whether it is open; isOpen stays the free page's 琴键引导 alone. */
(() => {
  'use strict';
  const P = window.BeatPiano;
  if (!P) return;
  const KEYS = P.KEYS;

  const MAT = { src: 'assets/piano/piano-face.webp', w: 2048, h: 1176 };
  // A phone held sideways (phone-landscape.css): the words on the left, the mat on the right (as guide.js).
  const land = () => innerWidth >= 571 && innerHeight <= 500;
  // The printed key cap of each key on the mat, in the image's pixels, left to right.
  const ZONES = [
    [46, 816, 171, 311], [240, 816, 170, 311], [434, 816, 169, 311], [627, 816, 170, 311],
    [820, 816, 170, 311], [1014, 816, 170, 311], [1207, 816, 170, 311], [1400, 816, 171, 311],
  ];
  const PADS = KEYS.map((k, i) => ({
    id: k.id, name: k.solfa, short: k.num, key: k.key, digit: k.digit, midi: k.midi, color: k.color, crop: ZONES[i],
  }));
  const STEPS = [
    { eyebrow: 'STEP 1 / 3 · 实物琴垫', title: '先看一眼你的电子琴垫。',
      text: '八个键从左到右是 1 到 1↑：1 是中间的 Do，1↑ 高一个八度，每个键的下方印着音名和数字。下一步，把它们一个个对应到 3D 键盘上。', next: '下一步 · 拆开看看' },
    { eyebrow: 'STEP 2 / 3 · 一一对应', title: '八个琴键，各自对应一个键位。',
      text: '看琴垫上的蓝色琴键飞到 3D 键盘的对应琴键上。点一下键名，听听这个键的声音。', next: '下一步 · 合并回去' },
    { eyebrow: 'STEP 3 / 3 · 合并记住', title: '回到一张图，把八个键位记下来。',
      text: '八块琴键归位后会依次亮起。亮完后，点琴键可以再听一次，准备好了就开始演奏。', next: '开始演奏' },
  ];
  // Play mode: the same first steps, the third leading on to the lanes, and the lanes.
  const PLAY_STEPS = [
    { ...STEPS[0], eyebrow: 'STEP 1 / 4 · 实物琴垫',
      text: '八个键从左到右是 1 到 1↑：1 是中间的 Do，1↑ 高一个八度。先把它们一个个对应到 3D 键盘上，再看演奏时它们在哪条琴轨。' },
    { ...STEPS[1], eyebrow: 'STEP 2 / 4 · 一一对应' },
    { ...STEPS[2], eyebrow: 'STEP 3 / 4 · 合并记住',
      text: '八块琴键归位后会依次亮起。亮完后，点琴键可以再听一次；下一步把它们排到演奏的琴轨上。', next: '下一步 · 对应琴轨' },
    { eyebrow: 'STEP 4 / 4 · 对应琴轨', title: '八个琴键，排成八条琴轨。',
      text: '琴轨从左到右，就是琴垫上的 1 到 1↑。演奏时音符顺着琴轨落下，落到白线时按它的琴键，音符上写着要弹的数字。先从左到右把八个琴键挨个过一遍：音符停在哪条琴轨，就按哪个琴键。', next: '开始演奏' },
  ];
  const ROAD_FAR = 1.45, NOTE_FALL = 1040;   // the road's perspective (app.js drawChart) and a waiting note's fall in ms

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const dur = (ms) => (reduced.matches ? Math.min(ms, 90) : ms);
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  const G = {
    open: false, step: 0, root: null, stage: null, card: null, layer: null,
    eyebrow: null, title: null, text: null, noteEl: null, next: null, back: null, steps: [],
    chips: [], raf: 0, sweepTimer: 0, opener: null, t: 0, last: 0, opts: null, cardBox: null, copy: null, stageBox: null, boxSig: '',
    // play mode: {mode, song}, the road canvas, the step-4 state (lane), the verdict over the road, the song and status
    play: null, road: null, roadCtx: null, roadSize: { w: 0, h: 0, dpr: 1 }, lane: null,
    judgeEl: null, songEl: null, statusEl: null, skip: null, brand: null, closeEl: null, mark: null,
  };
  // The guide's own clock for its flights and camera moves: it follows the screen's frames and moves at most 40 ms a
  // frame, so a stall (the 3D scene still loading, a shader compiling) holds a flight where it is instead of letting it
  // jump the rest of the way in one frame — the zones came down all at once, as if thrown, now and then.
  const clock = () => G.t;
  function tickClock(now) { G.t += clamp(now - (G.last || now), 0, 40); G.last = now; }
  const padById = (id) => PADS.find((p) => p.id === id);
  const playing = () => !!G.play;
  const steps = () => (playing() ? PLAY_STEPS : STEPS);
  const named = (pad) => `${pad.short} ${pad.name}`;   // 1 Do
  const cardRect = () => G.card.getBoundingClientRect();

  // ==================== DOM ====================

  function build() {
    if (G.root) return;
    const root = document.createElement('div');
    root.className = 'dg piano';
    root.id = 'piano-guide';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'pgk-title');
    root.innerHTML = `
      <div class="pgk-stage" aria-hidden="true"></div>
      <div class="dg-veil" aria-hidden="true"></div>
      <canvas class="dg-road" aria-hidden="true"></canvas>
      <div class="dg-judge" role="status" aria-live="polite"></div>
      <svg class="dg-ink-filter" width="0" height="0" aria-hidden="true"><defs>
        <filter id="pgk-print" color-interpolation-filters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0   0 1 0 0 0   0 0 1 0 0   0 0 2 0 -0.04"/>
        </filter>
      </defs></svg>
      <figure class="dg-card">
        <img src="${MAT.src}" width="${MAT.w}" height="${MAT.h}" alt="电子琴垫示意图：从左到右八个琴键，1 到 1↑" draggable="false">
        <figcaption>实物琴垫 · 08 KEYS</figcaption>
        <span class="dg-mark" aria-hidden="true" hidden></span>
      </figure>
      <div class="dg-chips"></div>
      <header class="dg-top">
        <div class="dg-brand"><b>JQTempo</b><span>琴键引导</span></div>
        <ol class="dg-progress" aria-label="引导进度">
          ${['认识琴键', '对应琴位', '记住琴键', '对应琴轨'].map((t, i) => `<li data-step="${i + 1}"${i === 3 ? ' hidden' : ''}><i>0${i + 1}</i><span>${t}</span></li>`).join('')}
        </ol>
        <button type="button" class="dg-x" data-pgk="close" aria-label="关闭引导">✕</button>
      </header>
      <div class="dg-copy">
        <p class="dg-eyebrow"></p>
        <h2 id="pgk-title" tabindex="-1"></h2>
        <p class="dg-text"></p>
        <p class="dg-song"></p>
        <p class="dg-status"></p>
        <p class="dg-note"></p>
      </div>
      <footer class="dg-foot">
        <button type="button" class="dg-skip" data-pgk="skip">跳过引导</button>
        <div class="dg-buttons">
          <button type="button" class="dg-back" data-pgk="back" hidden>上一步</button>
          <button type="button" class="dg-next" data-pgk="next">下一步</button>
        </div>
      </footer>`;
    document.body.appendChild(root);
    Object.assign(G, {
      root,
      stage: root.querySelector('.pgk-stage'),
      card: root.querySelector('.dg-card'),
      layer: root.querySelector('.dg-chips'),
      eyebrow: root.querySelector('.dg-eyebrow'),
      title: root.querySelector('#pgk-title'),
      text: root.querySelector('.dg-text'),
      noteEl: root.querySelector('.dg-note'),
      next: root.querySelector('.dg-next'),
      back: root.querySelector('.dg-back'),
      steps: [...root.querySelectorAll('.dg-progress li')],
      copy: root.querySelector('.dg-copy'),
      road: root.querySelector('.dg-road'),
      judgeEl: root.querySelector('.dg-judge'),
      songEl: root.querySelector('.dg-song'),
      statusEl: root.querySelector('.dg-status'),
      skip: root.querySelector('.dg-skip'),
      brand: root.querySelector('.dg-brand span'),
      closeEl: root.querySelector('.dg-x'),
      mark: root.querySelector('.dg-mark'),
    });
    G.roadCtx = G.road.getContext('2d');
    // The keyboard takes the room the words leave, and the words grow and shrink from step to step (and with the
    // status line of step 4, where a phone's road ends where the words begin).
    new ResizeObserver(() => {
      if (!G.open) return;
      placeStage(G.step || 1);
      if (G.lane) { G.lane.geo = roadGeometry(); placeJudge(); }
    }).observe(G.copy);

    G.chips = PADS.map((pad) => {
      const art = `<svg viewBox="${pad.crop.join(' ')}" width="${pad.crop[2]}" height="${pad.crop[3]}" aria-hidden="true"><image href="${MAT.src}" width="${MAT.w}" height="${MAT.h}"/></svg>`;
      const el = document.createElement('div');
      el.className = 'dg-chip p-down';
      el.style.setProperty('--c', pad.color);
      el.innerHTML = `<div class="dg-tile">${art}</div>
        <span class="dg-dot"></span>
        <button type="button" class="dg-pill" data-key="${pad.id}" aria-label="试听${pad.name}（${pad.short}）">
          <b>${pad.name}</b><i>${pad.short}</i><kbd>${pad.key}</kbd></button>`;
      G.layer.appendChild(el);
      return {
        pad, el, tileEl: el.querySelector('.dg-tile'), dotEl: el.querySelector('.dg-dot'), pillEl: el.querySelector('.dg-pill'),
        x: 0, y: 0, w: 0, h: 0, mode: 'idle', fly: null, land: null, anims: [], tA: 0, tS: 1, pA: 0, dA: 0, pw: 0, litTimer: 0,
      };
    });

    root.addEventListener('click', (event) => {
      if (!G.open) return;
      G.opts.unlock?.();   // a tap is what lets the page start its sound
      const pill = event.target.closest('.dg-pill');
      if (pill && !pill.disabled) { strike(padById(pill.dataset.key), 0.9); return; }
      const b = event.target.closest('[data-pgk]');
      if (!b) return;
      if (b.dataset.pgk === 'next') nextStep();
      else if (b.dataset.pgk === 'back') setStep(G.step - 1);
      else close(b.dataset.pgk);
    });
    window.addEventListener('resize', () => { if (G.open) resize(); });
  }

  function note(text) {
    if (G.noteEl) G.noteEl.textContent = text || '';
  }

  // ==================== steps ====================

  function nextStep() {
    if (G.step < steps().length) setStep(G.step + 1);
    else close(!playing() ? 'complete' : G.play.mode === 'start' ? 'start' : 'done');
  }

  function setStep(n, instant) {
    n = clamp(n, 1, steps().length);
    const prev = G.step;
    // Where each key cap is before the step change hides the instrument markers.
    const origins = n >= 3 ? G.chips.map((c) => (c.w ? { x: c.x, y: c.y, w: c.w, h: c.h } : keySlot(c.pad))) : null;
    clearHighlights();
    G.lane = null;
    G.mark.hidden = true;
    G.step = n;
    const s = steps()[n - 1];
    G.eyebrow.textContent = s.eyebrow;
    G.title.textContent = s.title;
    G.text.textContent = s.text;
    G.next.disabled = n === 3;   // step 3 waits for the caps to land and light up
    // a page's 使用指导 ends on 完成, the ⓘ over a paused game on 回到演奏
    G.next.textContent = playing() && n === steps().length && G.play.mode !== 'start' ? (G.play.mode === 'review' ? '回到演奏' : '完成') : s.next;
    G.next.classList.remove('ready');
    G.back.hidden = n === 1;
    G.songEl.textContent = n === 4 && playing() ? G.play.song : '';
    G.statusEl.textContent = '';
    G.statusEl.classList.remove('done');
    G.judgeEl.className = 'dg-judge';
    G.judgeEl.textContent = '';
    G.steps.forEach((li, i) => {
      li.classList.toggle('on', i === n - 1);
      li.classList.toggle('done', i < n - 1);
    });
    G.root.classList.toggle('merge', n === 3);
    G.root.classList.toggle('mapping', n === 2);
    G.root.classList.toggle('lanes', n === 4);
    G.root.dataset.phase = n === 3 ? 'returning' : n === 4 ? 'lanes' : '';
    G.chips.forEach((c, i) => {
      c.pw = 0;
      c.pillEl.disabled = n !== 2 && n !== 4 && G.root.dataset.phase !== 'ready';
      c.pillEl.setAttribute('aria-label', n === 4 ? `${named(c.pad)}，第 ${i + 1} 条琴轨，键盘 ${c.pad.key}` : `试听${c.pad.name}（${c.pad.short}）`);
      c.el.classList.remove('target');
    });

    if (n === 1) {
      G.chips.forEach((c) => {
        c.mode = 'idle'; c.fly = null; c.land = null; c.anims = [];
        c.tA = 0; c.tS = 1; c.pA = 0; c.dA = 0;
      });
    } else if (n === 2 && prev === 3) {
      // Back from the merge: the key caps go out to the keys again.
      G.chips.forEach((c, i) => {
        c.mode = 'key'; c.anims = []; c.land = null; c.tA = 1; c.tS = 1; c.dA = 0; c.pA = 1;
        c.fly = { from: { x: c.x, y: c.y, w: c.w, h: c.h }, at: clock() + dur(80 + 90 * i), ms: dur(1500) };
      });
    } else if (n === 2) {
      // The eight key caps lift out of the artwork and fly onto their keys.
      G.chips.forEach((c, i) => {
        const { x, y, w, h } = cropRect(c.pad, cardRect());
        c.mode = 'key'; c.anims = []; c.land = null;
        c.x = x; c.y = y; c.tS = 1; c.tA = 0; c.pA = 0; c.dA = 0;
        sizeChip(c, w, h);
        // one after the other and slowly (1.6 s each, 110 ms apart), so the eye can follow each cap to its key
        anim(c, 'tA', 1, 200, 30 + 40 * i);
        c.fly = { from: { x, y, w, h }, at: clock() + dur(420 + 110 * i), ms: dur(1600) };
        anim(c, 'dA', 1, 350, 1360 + 110 * i);
        anim(c, 'pA', 1, 420, 1400 + 110 * i);
        c.land = () => lit(c.pad, 0.75);
      });
    } else if (n === 3) {
      const now = clock();
      G.chips.forEach((c, i) => {
        c.anims = []; c.land = null; c.mode = 'mat';
        c.tA = 1; c.tS = 1; c.dA = 0; c.pA = 0;
        c.fly = { from: origins[i], at: now + dur(60 * i), ms: dur(1050) };
      });
      G.title.focus({ preventScroll: true });
    } else {
      startLanes(origins);   // the road takes the room the mat leaves
      G.title.focus({ preventScroll: true });
    }
    placeCard(n, instant);
  }

  // Once every key cap is back on the mat, the artwork lights its keys one after another, left to right.
  function sweep() {
    G.root.dataset.phase = 'recall';
    G.chips.forEach((c) => { c.tA = 1; c.pA = 1; });
    const gap = reduced.matches ? 300 : 520;
    const tick = (i) => {
      if (!G.open || G.step !== 3) return;
      if (i === PADS.length) {
        G.root.dataset.phase = 'ready';
        G.chips.forEach((c) => { c.pillEl.disabled = false; });
        G.next.disabled = false;
        G.next.classList.add('ready');
        return;
      }
      lit(PADS[i], 0.9);
      G.sweepTimer = setTimeout(() => tick(i + 1), gap);
    };
    G.sweepTimer = setTimeout(() => tick(0), reduced.matches ? 120 : 280);
  }

  function anim(chip, key, to, ms, delay) {
    chip.anims.push({
      key, to, ms: Math.max(30, dur(ms || 200)), at: clock() + dur(delay || 0), from: null,
    });
  }

  function clearHighlights() {
    clearTimeout(G.sweepTimer);
    for (const c of G.chips) {
      clearTimeout(c.litTimer);
      c.el.classList.remove('lit');
    }
  }

  // ==================== where things are ====================

  // The mat artwork: centre of a key cap on the card, and its size there.
  function cropRect(pad, card) {
    const [left, top, width, height] = pad.crop;
    const w = width * card.width / MAT.w, h = height * card.height / MAT.h;
    return { x: card.left + left * card.width / MAT.w + w / 2, y: card.top + top * card.height / MAT.h + h / 2, w, h };
  }

  // Where a key cap lands on screen: the middle of the key's top face and its front edge are projected by
  // piano-3d.js, and the cap sits on the key face between them (or on the ring when there is no 3D).
  function keySlot(pad) {
    const tops = window.BeatPianoKit?.tops?.() || {}, fronts = window.BeatPianoKit?.points?.() || {};
    const top = tops[pad.id], front = fronts[pad.id];
    const width = (w) => ({ w, h: w * pad.crop[3] / pad.crop[2] });
    if (top && top.ok) {
      // piano-3d.js measures from the corner of the stage, which is not the corner of the screen
      const box = G.stage.getBoundingClientRect();
      const y = front && Number.isFinite(front.y) ? top.y + (front.y - top.y) * 0.5 : top.y;
      return Object.assign({ x: box.left + top.x, y: box.top + y }, width(clamp(keySpacing() * 0.5, 24, 96)));
    }
    const r = ringPoint(PADS.indexOf(pad));
    return Object.assign({}, r, width(clamp(Math.min(innerWidth, innerHeight) * 0.05, 24, 60)));
  }

  function keySpacing() {
    const tops = window.BeatPianoKit?.tops?.() || {};
    const xs = PADS.map((p) => tops[p.id]).filter((p) => p && p.ok).map((p) => p.x).sort((a, b) => a - b);
    if (xs.length < 2) return innerWidth / 9;
    let sum = 0;
    for (let i = 1; i < xs.length; i += 1) sum += xs[i] - xs[i - 1];
    return sum / (xs.length - 1);
  }

  // Without the 3D keyboard the key caps sit on a ring in the free part of the screen.
  function ringPoint(i) {
    const b = G.stageBox || { left: 0, top: 0, width: innerWidth, height: innerHeight }, r = Math.min(b.width, b.height) * 0.36;
    const a = -Math.PI / 2 + i * Math.PI / 4;
    return { x: b.left + b.width / 2 + Math.cos(a) * r * 1.25, y: b.top + b.height / 2 + Math.sin(a) * r, ok: true };
  }

  // As in the drums' 鼓位引导 the mat never leaves the screen, and it never lies over the keyboard: on every step it
  // stands to one side — on the right on a wide screen or a phone held sideways, at the top of a phone held upright — and
  // the 3D keyboard takes the rest of the room above the words, so the mat, the keys and the words are all on one screen.
  function placeCard(n, instant) {
    const vw = innerWidth, vh = innerHeight, wide = vw >= 980, ratio = MAT.h / MAT.w;
    let w, left, top, opacity = 1;
    if (land()) {
      if (n === 4) {
        // The mat small at the top left, the words under it, the road on the right.
        w = Math.round(Math.min(vw * 0.26, (vh - 70) / ratio * 0.7));
        left = 20;
        top = 54;
      } else if (n === 1) {
        // The mat on the right, the 3D keyboard beside it in the room above the words on the left.
        w = Math.round(Math.min(vw * 0.52, (vh - 56) / ratio));
        left = Math.round(vw - w - 14);
        top = Math.round(Math.max(54, (vh - w * ratio) / 2));
      } else {
        // Steps 2 and 3: the mat on the right, the 3D keyboard in the room above the words on the left.
        w = Math.round(Math.min(vw * 0.42, (vh - 70) / ratio));
        left = Math.round(vw - w - 14);
        top = Math.round(Math.max(54, (vh - w * ratio) / 2));
      }
    } else if (n === 4 && wide) {
      // Step 4, as the drums': the mat at the top left, above the words, the road beside it.
      top = 96;
      const room = G.copy.getBoundingClientRect().top - 18 - top;
      w = Math.round(clamp(Math.min(440, vw * 0.32, room / ratio), 180, 440));
      left = Math.round(vw * 0.05);
    } else if (n === 4) {
      // A phone: a smaller mat at the top, the road under it, the words under the road.
      w = Math.round(Math.min(vw * 0.84, vh * 0.2 / ratio));
      left = Math.round((vw - w) / 2);
      top = 72;
    } else if (wide) {
      w = Math.round(Math.min(520, vw * 0.36));
      left = Math.round(vw - w - Math.max(44, vw * 0.045));
      top = Math.round(Math.max(96, (stageBottom() + 72 - w * ratio) / 2));
    } else {
      w = Math.round(Math.min(vw * 0.88, (vh * 0.24) / ratio));
      left = Math.round((vw - w) / 2);
      top = 70;
    }
    if (n === 2) opacity = 0.58;   // the keys take off from it, the keyboard is what to look at
    G.cardBox = { left, top, w, h: w * ratio };
    if (instant) G.card.style.transition = 'none';
    Object.assign(G.card.style, { width: w + 'px', left: left + 'px', top: top + 'px', opacity: String(opacity) });
    if (instant) { void G.card.offsetWidth; G.card.style.transition = ''; }
    placeStage(n);
  }

  // Where the words begin: the keyboard ends a little above them.
  function stageBottom() {
    const copyTop = G.copy ? G.copy.getBoundingClientRect().top : innerHeight - 200;
    return Math.max(160, copyTop - 10);
  }

  // Where the 3D keyboard is framed: the room beside (or under) the mat in steps 1-3, the whole canvas in step 4. The
  // canvas always covers the screen and keeps its size — resizing a WebGL canvas blanks it until the next draw, which
  // flickered on every step — and piano-3d.js moves the keyboard into the box with its camera.
  function placeStage(n) {
    if (!G.stage || !G.cardBox) return;
    const vw = innerWidth, wide = vw >= 980, c = G.cardBox;
    let box = null;   // step 4: the whole canvas (it dims the keyboard behind the road, guide.css)
    if (n === 4) box = null;
    // 手机横屏: the keyboard's near corners come out wider than the box (it is seen from above), so it keeps clear of
    // the mat by more than the box's own margin.
    else if (land()) box = { left: 0, top: 50, width: Math.max(240, c.left - 44), height: Math.max(110, stageBottom() - 50) };
    else if (wide) box = { left: 0, top: 70, width: Math.max(240, c.left - 20), height: Math.max(200, stageBottom() - 70) };
    else {
      const top = Math.round(c.top + c.h + 8);
      box = { left: 0, top, width: vw, height: Math.max(150, stageBottom() - top) };
    }
    if (box) for (const key in box) box[key] = Math.round(box[key]);
    const sig = JSON.stringify(box);
    G.stageBox = box;
    if (sig === G.boxSig) return;   // the words' observer calls this often; only a new box moves the camera
    G.boxSig = sig;
    window.BeatPianoKit?.frameBox?.(box);
  }

  // The name of a key sits just under its cap, kept inside the screen.
  function placePill(c) {
    if (!c.pw) c.pw = c.pillEl.offsetWidth;
    const vw = innerWidth, room = 8;
    const shift = Math.round(clamp(c.x, room + c.pw / 2, vw - room - c.pw / 2) - c.x);
    c.el.style.setProperty('--sx', shift + 'px');
    c.el.style.setProperty('--pill-top', Math.round(c.h / 2 + 10) + 'px');
  }

  function sizeChip(c, w, h) {
    c.w = w; c.h = h;
    c.el.style.setProperty('--crop-width', w + 'px');
    c.el.style.setProperty('--crop-height', h + 'px');
  }

  function updateChips(now) {
    const card = G.step === 3 ? cardRect() : null;
    const lanes = G.step === 4 && !!(G.lane && G.lane.geo);
    G.root.classList.toggle('tight', keySpacing() < 60);   // room for 「1 Do A」 under each key, or the number alone
    for (const c of G.chips) {
      if (c.anims.length) {
        // An animation takes its start value when it starts, so that several queued on one key run in order.
        for (const a of c.anims) {
          if (now < a.at) continue;
          if (a.from === null) a.from = c[a.key];
          const k = clamp((now - a.at) / a.ms, 0, 1);
          c[a.key] = a.from + (a.to - a.from) * ease(k);
          if (k >= 1) a.done = true;
        }
        if (c.anims.some((a) => a.done)) c.anims = c.anims.filter((a) => !a.done);
      }
      const t = card ? cropRect(c.pad, card) : lanes ? lanePoint(c.pad) : G.step === 2 ? keySlot(c.pad) : null;
      if (c.fly) {
        const k = clamp((now - c.fly.at) / c.fly.ms, 0, 1);
        if (t) {
          const e = ease(k);
          c.x = c.fly.from.x + (t.x - c.fly.from.x) * e;
          c.y = c.fly.from.y + (t.y - c.fly.from.y) * e;
          sizeChip(c, c.fly.from.w + (t.w - c.fly.from.w) * e, c.fly.from.h + (t.h - c.fly.from.h) * e);
        }
        if (k >= 1) {
          c.fly = null;
          const land = c.land; c.land = null;
          if (land) land();
        }
      } else if (t) {
        c.x = t.x; c.y = t.y;
        if (c.w !== t.w || c.h !== t.h) sizeChip(c, t.w, t.h);
      }
      if (!c.w) continue;
      if (G.step === 2) placePill(c);
      c.el.style.transform = `translate3d(${c.x.toFixed(1)}px,${c.y.toFixed(1)}px,0)`;
      c.tileEl.style.opacity = c.tA.toFixed(3);
      c.tileEl.style.transform = `translate(-50%,-50%) scale(${c.tS.toFixed(3)})`;
      c.dotEl.style.opacity = c.dA.toFixed(3);
      c.pillEl.style.opacity = c.pA.toFixed(3);
    }
    if (card && G.root.dataset.phase === 'returning' && G.chips.every((c) => !c.fly)) sweep();
  }

  // ==================== step 4: the lanes (play mode) ====================

  // The road's box on the screen: beside the mat on a wide screen, under it on a phone (as the drums').
  function roadBox() {
    const vw = innerWidth, vh = innerHeight, wide = vw >= 980;
    const copyTop = G.copy ? G.copy.getBoundingClientRect().top : vh - 220;
    if (land()) {
      const left = Math.round((G.cardBox ? G.cardBox.left + G.cardBox.w : vw * 0.3) + 14);
      return { left, top: 52, width: Math.round(vw - left - 14), height: Math.round(vh - 60) };
    }
    if (wide) {
      const left = Math.round(Math.max(vw * 0.42, (G.cardBox ? G.cardBox.left + G.cardBox.w : 0) + 48));
      const right = Math.round(vw * 0.95);
      return { left, top: 92, width: right - left, height: Math.max(220, vh - 92 - 112) };
    }
    const top = Math.round((G.cardBox ? G.cardBox.top + G.cardBox.h : 72) + 16);
    return { left: Math.round(vw * 0.04), top, width: Math.round(vw * 0.92), height: Math.max(170, copyTop - 12 - top) };
  }

  // The road's geometry, as app.js drawChart draws it: u is 0 at the judging line and 1 at the far end. Under the
  // line, each lane's key cap and its name and key (a tall key cap needs more room than a drum pattern).
  function roadGeometry() {
    const R = roadBox(), n = PADS.length;
    const label = clamp(R.height * 0.3, 74, 124);
    const top = R.top, hitY = R.top + R.height - label, mid = R.left + R.width / 2, roadW = R.width * 0.96, span = hitY - top;
    const halfAt = (u) => roadW / 2 / (1 + u * ROAD_FAR);
    return {
      R, n, label, top, hitY, mid, roadW, span, halfAt,
      ln: (u) => roadW / n / (1 + u * ROAD_FAR),
      lx: (i, u) => mid + (i - n / 2) / n * 2 * halfAt(u),
      yAt: (u) => hitY - span * (1 - 1 / (1 + u * ROAD_FAR)) / (1 - 1 / (1 + ROAD_FAR)),
    };
  }

  // A key cap's slot under its lane: its own shape, as tall as the room under the line leaves above its name and key.
  function lanePoint(pad) {
    const g = G.lane.geo, i = PADS.indexOf(pad);
    const room = g.ln(0) * 0.8, box = g.label - 8 - 30;
    const [, , cw, ch] = pad.crop, k = Math.min(room / cw, box / ch);
    return { x: g.lx(i + 0.5, 0), y: g.hitY + 8 + ch * k / 2, w: cw * k, h: ch * k };
  }

  function startLanes(origins) {
    sizeRoad();
    G.lane = { geo: null, index: 0, found: new Set(), flashes: {}, bursts: [], spawnAt: performance.now() + dur(1300), ready: false };
    placeCard(4);
    G.lane.geo = roadGeometry();
    placeJudge();
    const now = clock();
    // The key caps fly from where they are (the mat) down under their lanes, left to right.
    G.chips.forEach((c, i) => {
      c.anims = []; c.land = null; c.mode = 'lane';
      c.tA = 1; c.tS = 1; c.dA = 0; c.pA = 0;
      const from = origins && origins[i];
      if (from) { c.x = from.x; c.y = from.y; if (from.w) sizeChip(c, from.w, from.h); }
      c.fly = { from: { x: c.x, y: c.y, w: c.w || 30, h: c.h || 54 }, at: now + dur(80 + 70 * i), ms: dur(900) };
      anim(c, 'pA', 1, 260, 760 + 70 * i);
      c.land = i === G.chips.length - 1 ? () => { if (G.lane) { G.lane.ready = true; laneStatus(); } } : null;
    });
    laneStatus();
  }

  // The lanes are taken in their own order, left to right: 1, 2 … 1↑.
  function laneTarget() {
    return G.lane && G.lane.ready ? PADS[G.lane.index].id : '';
  }

  // The verdict of a strike shows large over the middle of the road.
  function placeJudge() {
    const g = G.lane && G.lane.geo;
    if (!g) return;
    G.judgeEl.style.left = Math.round(g.mid) + 'px';
    G.judgeEl.style.top = Math.round(g.top + (g.hitY - g.top) * 0.42) + 'px';
  }

  // The status line under the words: the dots of the keys found, and the key to play.
  function laneStatus() {
    const S = G.lane;
    if (!S) return;
    const done = S.found.size >= PADS.length, pad = PADS[S.index];
    G.statusEl.innerHTML = `<span class="dg-dots">${PADS.map((p) => `<i class="${S.found.has(p.id) ? 'on' : ''}" style="--c:${p.color}"></i>`).join('')}</span>`
      + `<span>${done ? '八条琴轨都对上了，可以开始演奏'
        : !S.ready ? '琴键正排到琴轨下…'
          : `已对上 ${S.found.size} / ${PADS.length} · 现在按 <b style="color:${pad.color}">${named(pad)}</b> · 第 ${S.index + 1} 条琴轨 · 键盘 ${pad.key}`}</span>`;
    G.statusEl.classList.toggle('done', done);
    G.next.classList.toggle('ready', done);
    const want = laneTarget();
    for (const c of G.chips) c.el.classList.toggle('target', !done && c.pad.id === want);
    markKey(done ? '' : want);
  }

  // The key to play, outlined on the mat at the top.
  function markKey(id) {
    const pad = id && padById(id);
    G.mark.hidden = !pad;
    if (!pad) return;
    const [x, y, w, h] = pad.crop;
    Object.assign(G.mark.style, {
      left: (x / MAT.w * 100).toFixed(2) + '%', top: (y / MAT.h * 100).toFixed(2) + '%',
      width: (w / MAT.w * 100).toFixed(2) + '%', height: (h / MAT.h * 100).toFixed(2) + '%',
    });
    G.mark.style.setProperty('--c', pad.color);
  }

  function laneSay(text, kind) {
    const el = G.judgeEl;
    el.className = 'dg-judge';
    el.textContent = text;
    if (!text) return;
    void el.offsetWidth;
    el.classList.add('show', kind || 'info');
  }

  // A strike in step 4: it sounds and lights its lane and its 3D key; the right key takes the waiting note.
  function laneStrike(pad, v, silent) {
    const S = G.lane;
    if (!S) return;
    v = Number.isFinite(v) ? v : G.opts.velocity;
    if (window.BeatPianoKit) window.BeatPianoKit.show(pad.id, v);
    if (!silent) sound(pad, v);
    S.flashes[pad.id] = performance.now();
    flashChip(pad, 260);
    const want = laneTarget();
    if (!want || S.found.size >= PADS.length) return;
    if (pad.id !== want) {
      const target = padById(want);
      laneSay(`这是${named(pad)} · 找${named(target)}（${target.key}）`, 'bad');
      return;
    }
    S.found.add(pad.id);
    S.bursts.push({ i: PADS.indexOf(pad), at: performance.now(), color: pad.color });
    laneSay(`${named(pad)} · 第 ${PADS.indexOf(pad) + 1} 条琴轨`, 'perfect');
    if (S.found.size < PADS.length) {
      S.index = (S.index + 1) % PADS.length;
      while (S.found.has(PADS[S.index].id)) S.index = (S.index + 1) % PADS.length;
      S.spawnAt = performance.now() + dur(380);
    }
    laneStatus();
  }

  function sizeRoad() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = innerWidth, h = innerHeight;
    G.road.width = Math.round(w * dpr);
    G.road.height = Math.round(h * dpr);
    G.roadSize = { w, h, dpr };
  }

  // The road as the piano's game draws it (app.js drawChart): eight lanes in the keys' colours, the waiting note with
  // the number of its key, the white judging line.
  function drawRoad(now) {
    const ctx = G.roadCtx, { w, h, dpr } = G.roadSize;
    if (!ctx || !w) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const S = G.lane;
    if (G.step !== 4 || !S || !S.geo) return;
    const g = S.geo, { n, top, hitY, mid, roadW, lx, ln, yAt, halfAt } = g;
    const done = S.found.size >= PADS.length, want = laneTarget(), focus = PADS.findIndex((p) => p.id === want);
    const lane = (i, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(lx(i, 0), hitY); ctx.lineTo(lx(i, 1), top); ctx.lineTo(lx(i + 1, 1), top); ctx.lineTo(lx(i + 1, 0), hitY); ctx.closePath(); ctx.fill(); };
    // the light of the stage: a violet pool under the road
    const wash = ctx.createRadialGradient(mid, hitY, 10, mid, hitY, Math.max(g.R.width * 0.8, 320));
    wash.addColorStop(0, 'rgba(139,92,246,.26)'); wash.addColorStop(1, 'rgba(139,92,246,0)');
    ctx.fillStyle = wash; ctx.fillRect(0, 0, w, h);
    // the road, fading into the dark at its far end
    ctx.beginPath(); ctx.moveTo(mid - halfAt(0), hitY); ctx.lineTo(mid - halfAt(1), top); ctx.lineTo(mid + halfAt(1), top); ctx.lineTo(mid + halfAt(0), hitY); ctx.closePath();
    const road = ctx.createLinearGradient(0, top, 0, hitY); road.addColorStop(0, 'rgba(22,17,48,0)'); road.addColorStop(0.25, 'rgba(22,17,48,.75)'); road.addColorStop(1, 'rgba(12,10,28,.96)');
    ctx.fillStyle = road; ctx.fill();
    const edge = ctx.createLinearGradient(0, top, 0, hitY); edge.addColorStop(0, 'rgba(139,92,246,0)'); edge.addColorStop(0.3, 'rgba(139,92,246,.6)'); edge.addColorStop(1, 'rgba(167,139,250,.75)');
    ctx.strokeStyle = edge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(mid - halfAt(0), hitY); ctx.lineTo(mid - halfAt(1), top); ctx.moveTo(mid + halfAt(0), hitY); ctx.lineTo(mid + halfAt(1), top); ctx.stroke();
    // each lane in its key's colour, faintly; found lanes a little stronger, the wanted lane strongest
    PADS.forEach((p, i) => lane(i, p.color + (i === focus ? '30' : S.found.has(p.id) ? '16' : '0a')));
    ctx.lineWidth = 1;
    for (let i = 1; i < n; i++) {
      const lg = ctx.createLinearGradient(0, top, 0, hitY); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(255,255,255,.09)');
      ctx.strokeStyle = lg; ctx.beginPath(); ctx.moveTo(lx(i, 0), hitY); ctx.lineTo(lx(i, 1), top); ctx.stroke();
    }
    // a strike lights its lane for a moment
    PADS.forEach((p, i) => {
      const f = S.flashes[p.id] ? 1 - (now - S.flashes[p.id]) / 320 : 0;
      if (f <= 0) return;
      const fg = ctx.createLinearGradient(0, hitY, 0, yAt(0.55));
      fg.addColorStop(0, p.color + Math.round(f * 168).toString(16).padStart(2, '0')); fg.addColorStop(1, p.color + '00');
      lane(i, fg);
    });
    // the waiting note: it falls down its lane and waits on the line, breathing; it says which key, as in the game
    if (!done && focus >= 0 && now >= S.spawnAt) {
      const u = Math.max(0, 1 - (now - S.spawnAt) / dur(NOTE_FALL));
      const x = lx(focus + 0.5, u), lw = ln(u), y = yAt(u), bw = lw * 0.72, bh = Math.max(6, Math.min(24, lw * 0.27)), c = PADS[focus].color;
      const fade = Math.max(0, Math.min(1, (1 - u) / 0.25));
      ctx.globalAlpha = (u === 0 ? 0.3 + 0.25 * Math.sin(now / 160) : 0.3) * fade; ctx.fillStyle = c;
      ctx.beginPath(); ctx.roundRect(x - bw / 2 - bh * 0.8, y - bh * 0.85, bw + bh * 1.6, bh * 1.7, bh); ctx.fill();
      ctx.globalAlpha = fade;
      ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, Math.min(bh / 2, bw * 0.22)); ctx.fill();
      if (bh >= 11) {
        ctx.fillStyle = '#120e22'; ctx.font = `800 ${Math.round(bh * 0.78)}px Outfit,"Segoe UI",sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(PADS[focus].short, x, y + 1);
      }
      ctx.globalAlpha = 1;
    }
    // the judging line
    ctx.fillStyle = 'rgba(255,94,156,.2)'; ctx.fillRect(mid - halfAt(0), hitY - 4, roadW, 8);
    ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(mid - halfAt(0), hitY); ctx.lineTo(mid + halfAt(0), hitY); ctx.stroke();
    // a ring where a strike landed
    S.bursts = S.bursts.filter((b) => now - b.at < 420);
    for (const b of S.bursts) {
      const k = (now - b.at) / 420, r = 6 + k * ln(0) * 0.75;
      ctx.strokeStyle = b.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 3 - 2 * k;
      ctx.beginPath(); ctx.ellipse(lx(b.i + 0.5, 0), hitY, r, r * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // low to high, at the far end of the road
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 11px "Noto Sans SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(207,201,234,.7)';
    ctx.fillText('低', lx(0.5, 0.08), yAt(0.08) - 2);
    ctx.fillText('高', lx(n - 0.5, 0.08), yAt(0.08) - 2);
  }

  // ==================== light and sound ====================

  function canAudition() {
    return G.step === 2 || G.root.dataset.phase === 'ready';
  }

  function sound(pad, v) {
    G.opts?.sound?.(pad.id, clamp(0.45 + (Number.isFinite(v) ? v : 0.75) * 0.45, 0.2, 1));
  }

  // A key, a tap or a strike of the sensor keyboard: it sounds and lights its key on the first step, on the second,
  // and once the merged mat has lit up (not while the caps are flying back). silent: already heard.
  function strike(pad, v, { silent = false } = {}) {
    if (G.open && pad && G.step === 4) { laneStrike(pad, v, silent); return; }
    if (!G.open || !pad || !(G.step === 1 || canAudition())) return;
    if (window.BeatPianoKit) window.BeatPianoKit.show(pad.id, Number.isFinite(v) ? v : 0.75);
    if (!silent) sound(pad, v);
    flashChip(pad, 640);
  }

  function lit(pad, v) {
    if (!G.open) return;
    if (window.BeatPianoKit) window.BeatPianoKit.show(pad.id, v);
    sound(pad, v);
    flashChip(pad, 640);
  }

  function flashChip(pad, hold = 640) {
    const c = G.chips.find((item) => item.pad === pad);
    if (!c) return;
    c.el.classList.add('lit');
    clearTimeout(c.litTimer);
    c.litTimer = setTimeout(() => c.el.classList.remove('lit'), hold);
  }

  // ==================== the 3D keyboard ====================

  function mountKit() {
    if (!window.BeatPianoKit) { note('3D 键盘没有加载出来，先用示意图完成引导。'); return; }
    // handoff: the keyboard on the free page comes over as it is, one scene, and its camera glides to the guide's shot
    window.BeatPianoKit.mount(G.stage, (id, event) => {
      if (!G.open) return;
      strike(padById(id), event && event.pressure > 0 ? event.pressure : G.opts.velocity);
    }, { handoff: true });
    if (window.BeatPianoKit.tops && Object.keys(window.BeatPianoKit.tops()).length) note('');
    // a fresh mount frames the whole canvas: give it this step's box again
    G.boxSig = '';
    if (G.step) placeStage(G.step);
  }

  // ==================== the loop ====================

  function resize() {
    if (!G.root) return;
    G.chips.forEach((c) => { c.pw = 0; });
    placeCard(G.step || 1, true);
    if (G.lane) { sizeRoad(); G.lane.geo = roadGeometry(); placeJudge(); }
    G.sideways = land();   // a phone held sideways frames the keyboard with placeStage
  }

  function frame(now) {
    if (!G.open) return;
    G.raf = requestAnimationFrame(frame);
    tickClock(now);
    if (window.BeatPianoKit?.tick) window.BeatPianoKit.tick();   // the key positions follow the 3D keyboard
    updateChips(clock());
    if (playing()) drawRoad(now);
  }

  // ==================== open / close ====================

  // opts: {velocity, sound(id, velocity), unlock(), onClose(reason)}
  function open(opts = {}) {
    if (G.open) return false;
    build();
    setMode(null);
    return start(opts);
  }

  // opts as in the header: the 演奏指导 of a piano play-along, the same overlay with a fourth step.
  function openPlay(opts) {
    if (G.open || !opts) return false;
    build();
    setMode(opts);
    return start(opts);
  }

  // The free page's guide (opts null) or the play-along's; the parts that differ between them.
  function setMode(opts) {
    const mode = opts ? opts.mode || 'start' : '';
    G.play = opts ? { mode, song: '' } : null;
    if (opts && mode !== 'learn') {
      const title = `《${(opts.item && opts.item.title) || ''}》${opts.setting ? ' · ' + opts.setting : ''}`;
      G.play.song = mode === 'review' ? `${title} 已暂停，回去后点「继续演奏」接着来。` : `即将演奏 ${title}`;
    }
    G.brand.textContent = opts ? '演奏指导' : '琴键引导';
    G.steps[3].hidden = !opts;
    G.skip.textContent = opts ? '跳过指导' : '跳过引导';
    G.skip.hidden = mode === 'review' || mode === 'learn';
    G.closeEl.setAttribute('aria-label', opts ? '关闭演奏指导' : '关闭引导');
    G.root.classList.toggle('play', !!opts);
  }

  function start(opts) {
    G.open = true;
    G.opts = Object.assign({ velocity: 0.75 }, opts);
    G.opener = document.activeElement;
    document.body.classList.add('guide-open');
    G.root.hidden = false;
    G.root.classList.remove('shown', 'handoff', 'from-page');
    clearTimeout(G.fromPageTimer);
    requestAnimationFrame(() => { if (G.open) G.root.classList.add('shown'); });
    note('');
    mountKit();
    // The keyboard was on screen already and stays: the guide brings its backdrop, mat and words in around it
    // (guide.css .from-page) instead of fading in over a keyboard that would blink out and back.
    if (window.BeatPianoKit?.root === G.stage && G.stage.classList.contains('handoff')) {
      G.root.classList.add('from-page');
      G.fromPageTimer = setTimeout(() => G.root.classList.remove('from-page'), 450);
    }
    resize();
    G.last = 0;
    setStep(1, true);
    G.raf = requestAnimationFrame(frame);
    G.next.focus({ preventScroll: true });
    return true;
  }

  function close(reason = 'skip') {
    if (!G.open) return;
    const play = G.play;
    G.open = false;
    G.step = 0;
    G.lane = null;
    clearHighlights();
    cancelAnimationFrame(G.raf);
    G.raf = 0;
    drawRoad(0);   // clears the road
    const kit = window.BeatPianoKit;
    const had = reason !== 'leave' && !!kit && kit.root === G.stage && G.stage.classList.contains('has3d');
    clearTimeout(G.fromPageTimer);
    G.root.classList.remove('shown', 'merge', 'mapping', 'lanes', 'from-page', 'handoff');
    document.body.classList.remove('guide-open');
    const root = G.root;
    setTimeout(() => { if (!G.open) root.hidden = true; }, 400);
    const done = G.opts && G.opts.onClose;
    G.opts = null;
    G.play = null;
    if (typeof done === 'function') done(reason);
    if (kit && kit.root === G.stage) kit.unmount();   // nobody took it back: give the context up
    else if (had && kit.root) {
      // The free page took the keyboard back as it is (app.js mounts it there with a handoff) and its camera glides
      // to the page's shot: the guide drops its backdrop at once (guide.css .handoff) and fades its mat and words,
      // the free stage starts from the guide's backdrop and brings its bar and key names in (.from-guide).
      G.root.classList.add('handoff');
      const view = kit.root.parentElement;
      view?.classList.add('from-guide');
      setTimeout(() => view?.classList.remove('from-guide'), 1600);
    }
    if (reason !== 'leave') {
      const opener = G.opener && G.opener !== document.body && G.opener.isConnected && G.opener.getClientRects().length
        ? G.opener : play ? null : document.querySelector('[data-action="guide"]');
      opener?.focus({ preventScroll: true });
    }
    G.opener = null;
  }

  // ==================== keys ====================

  // Everything typed while the guide is open stays here: the keys play it, Space and Enter work its buttons,
  // and nothing reaches the page underneath.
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
    const pad = PADS.find((p) => event.code === `Key${p.key}`) || PADS.find((p) => p.key.toLowerCase() === String(event.key).toLowerCase())
      || PADS.find((p) => p.digit && (event.code === `Digit${p.digit}` || event.code === `Numpad${p.digit}`));
    if (pad && !event.repeat) {
      event.preventDefault();
      strike(pad, event.shiftKey ? 1 : 0.9);
    }
  }, true);

  // piano-3d.js is a module and may arrive after the guide has opened.
  window.addEventListener('beatlab:piano-kit-ready', () => { if (G.open) mountKit(); });

  window.BeatPianoGuide = {
    open, close,
    // hit(pad, velocity, silent): a strike of the sensor keyboard, already heard when silent.
    hit: (id, velocity, silent) => strike(padById(id), velocity, { silent: silent === true }),
    // play mode (演奏指导 of a piano play-along): see the header
    openPlay,
    closePlay: (reason = 'close') => { if (G.open && playing()) close(reason); },
    // isOpen is the free page's 琴键引导 alone, as app.js expects; playOpen the play-along's
    get isOpen() { return G.open && !playing(); },
    get playOpen() { return G.open && playing(); },
    get step() { return G.step; },
  };
})();
