/* JQTempo · 鼓位引导 (drum-position guide)

   The free page's onboarding, opened from its 鼓位引导 button (app.js), by the
   'beatlab:open-guide' event, or with ?guide=1 in the address. window.BeatGuide.open() / close()
   also work, and show(pad) lights a hit from the sensor drum while the guide is open.

   Step 1  the mat artwork (assets/drums/drums-face.webp, the physical 自由演奏 diagram)
   Step 2  its eight zones are cut out of the artwork, fly to the matching piece of the 3D kit
           and stay beside it as a pattern and instrument name; every landing strikes that piece
   Step 3  the patterns fly back into the printed mat; once assembled, it lights each pattern
           in reading order, then the player can try a pattern or choose 开始演奏

   The 3D kit is the built-in kit of drum-3d-demo.html, drawn without the serial panel, the
   drummer or the model panel. three.js comes from the CDN import map in index.html and is
   fetched when free play or the guide is first opened. If it cannot load (offline) the same three
   steps run with the zones flying out to a ring instead of the 3D pieces. */
(() => {
  'use strict';

  const MAT = { src: 'assets/drums/drums-face.webp', w: 2048, h: 1176 };
  // Each crop encloses one complete printed pattern in the original image's pixel coordinates.
  const zones = [
    { crop: [498, 54, 438, 225], outline: 'upper-left' },
    { crop: [1011, 54, 451, 181] },
    { crop: [1539, 54, 438, 225], outline: 'upper-right' },
    { crop: [547, 264, 693, 650], outline: 'circular' },
    { crop: [1265, 264, 689, 650], outline: 'circular' },
    { crop: [498, 897, 438, 226], outline: 'lower-left' },
    { crop: [1011, 943, 451, 180] },
    { crop: [1539, 897, 438, 226], outline: 'lower-right' },
  ];
  const PADS = window.BeatLab.pads.map((pad, index) => ({
    ...pad, ...zones[index],
  }));
  const STEPS = [
    { eyebrow: 'STEP 1 / 3 · 实物鼓垫', title: '先看一眼你的电子鼓垫。',
      text: '上排 3 个、中排 2 个、下排 3 个，一共八个击打区。下一步，把它们一个个对应到 3D 鼓组上。', next: '下一步 · 拆开看看' },
    { eyebrow: 'STEP 2 / 3 · 一一对应', title: '八个区域，各自对应一个鼓位。',
      text: '看鼓垫上的蓝色图案飞到对应的乐器旁。点一下图案，听听这件乐器的声音。', next: '下一步 · 合并回去' },
    { eyebrow: 'STEP 3 / 3 · 合并记住', title: '回到一张图，把八个位置记下来。',
      text: '八块图案归位后会依次亮起。亮完后，点图案可以再听一次，准备好了就开始演奏。', next: '开始演奏' },
  ];
  // Where the name pill sits around its piece, so that the eight labels do not cover each other.
  const SIDE = { ride: 'right', tomHi: 'up', crash: 'left', tomMid: 'up', snare: 'right', tomLo: 'right', kick: 'down', hat: 'left' };
  const PHONE_SIDE = { ...SIDE, hat: 'up', ride: 'up', tomMid: 'right', tomLo: 'up' };
  // Where each piece of the built-in kit sits, in metres (drum-3d-demo.html): the playing surface
  // centre and its normal. The drummer sits at +z looking towards -z.
  const KIT = {
    kick: { pos: [0, 0.29, 0.09], normal: [0, 0, 1], radius: 0.28, depth: 0.40 },
    snare: { pos: [-0.31, 0.64, 0.17], normal: [0.06, 1, 0.1], radius: 0.18, depth: 0.14 },
    hat: { pos: [-0.64, 0.94, 0.08], normal: [0.05, 1, 0.04], radius: 0.18 },
    tomHi: { pos: [-0.16, 0.87, -0.05], normal: [-0.12, 1, 0.42], radius: 0.13, depth: 0.18 },
    tomMid: { pos: [0.18, 0.87, -0.05], normal: [0.12, 1, 0.42], radius: 0.15, depth: 0.20 },
    tomLo: { pos: [0.52, 0.56, 0.18], normal: [0, 1, 0.04], radius: 0.20, depth: 0.38 },
    crash: { pos: [-0.50, 1.28, -0.28], normal: [0.22, 1, 0.32], radius: 0.23 },
    ride: { pos: [0.74, 1.12, -0.14], normal: [-0.28, 1, 0.28], radius: 0.28 },
  };

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const dur = (ms) => (reduced.matches ? Math.min(ms, 90) : ms);
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  const G = {
    open: false, step: 0, root: null, canvas: null, card: null, layer: null,
    eyebrow: null, title: null, text: null, noteEl: null, next: null, back: null, steps: [],
    chips: [], raf: 0, audio: undefined, sweepTimer: 0, opener: null,
  };
  // K: the 3D scene while it is loaded; false once it is known not to work here.
  let K = null;
  let noteText = '';

  // ==================== DOM ====================

  function build() {
    if (G.root) return;
    const root = document.createElement('div');
    root.className = 'dg';
    root.id = 'drum-guide';
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'dg-title');
    root.innerHTML = `
      <canvas class="dg-canvas" aria-hidden="true"></canvas>
      <div class="dg-veil" aria-hidden="true"></div>
      <svg class="dg-ink-filter" width="0" height="0" aria-hidden="true"><defs>
        <filter id="dg-print" color-interpolation-filters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0   0 1 0 0 0   0 0 1 0 0   0 0 2 0 -0.04"/>
        </filter>
      </defs></svg>
      <figure class="dg-card">
        <img src="${MAT.src}" width="${MAT.w}" height="${MAT.h}" alt="电子鼓垫示意图：上排三个、中排两个、下排三个击打区" draggable="false">
        <figcaption>实物鼓垫 · 08 PADS</figcaption>
      </figure>
      <div class="dg-chips"></div>
      <header class="dg-top">
        <div class="dg-brand"><b>JQTempo</b><span>鼓位引导</span></div>
        <ol class="dg-progress" aria-label="引导进度">
          ${['认识鼓垫', '对应鼓位', '记住鼓点'].map((t, i) => `<li data-step="${i + 1}"><i>0${i + 1}</i><span>${t}</span></li>`).join('')}
        </ol>
        <button type="button" class="dg-x" data-dg="close" aria-label="关闭引导">✕</button>
      </header>
      <div class="dg-copy">
        <p class="dg-eyebrow"></p>
        <h2 id="dg-title" tabindex="-1"></h2>
        <p class="dg-text"></p>
        <p class="dg-note"></p>
      </div>
      <footer class="dg-foot">
        <button type="button" class="dg-skip" data-dg="skip">跳过引导</button>
        <div class="dg-buttons">
          <button type="button" class="dg-back" data-dg="back" hidden>上一步</button>
          <button type="button" class="dg-next" data-dg="next">下一步</button>
        </div>
      </footer>`;
    document.body.appendChild(root);
    Object.assign(G, {
      root,
      canvas: root.querySelector('.dg-canvas'),
      card: root.querySelector('.dg-card'),
      layer: root.querySelector('.dg-chips'),
      eyebrow: root.querySelector('.dg-eyebrow'),
      title: root.querySelector('#dg-title'),
      text: root.querySelector('.dg-text'),
      noteEl: root.querySelector('.dg-note'),
      next: root.querySelector('.dg-next'),
      back: root.querySelector('.dg-back'),
      steps: [...root.querySelectorAll('.dg-progress li')],
    });
    noteText = '';

    G.chips = PADS.map((pad) => {
      const art = `<svg viewBox="${pad.crop.join(' ')}" width="${pad.crop[2]}" height="${pad.crop[3]}" aria-hidden="true"><image href="${MAT.src}" width="${MAT.w}" height="${MAT.h}"/></svg>`;
      const el = document.createElement('div');
      el.className = `dg-chip p-${SIDE[pad.id]} ${pad.outline || ''}`;
      el.style.setProperty('--sx', '0px');
      el.style.setProperty('--c', pad.color);
      el.innerHTML = `<div class="dg-tile">${art}</div>
        <span class="dg-dot"></span>
        <button type="button" class="dg-pill" aria-label="试听${pad.name}"><span class="dg-pattern">${art}</span><b>${pad.name}</b><i>${pad.short}</i></button>`;
      G.layer.appendChild(el);
      const chip = {
        pad, el, tileEl: el.querySelector('.dg-tile'), patternEl: el.querySelector('.dg-pattern'),
        dotEl: el.querySelector('.dg-dot'), pillEl: el.querySelector('.dg-pill'),
        side: SIDE[pad.id], shift: 0, pw: 0,
        x: 0, y: 0, w: 0, h: 0, mode: 'idle', fly: null, land: null, anims: [],
        tA: 0, tS: 1, pA: 0, dA: 0, litTimer: 0,
      };
      chip.pillEl.addEventListener('click', () => { if (G.open && canAudition()) lit(pad, 0.9, true); });
      return chip;
    });

    root.addEventListener('click', (event) => {
      const b = event.target.closest('[data-dg]');
      if (!G.open || !b) return;
      if (b.dataset.dg === 'next') {
        ensureAudio();
        nextStep();
      } else if (b.dataset.dg === 'back') setStep(G.step - 1);
      else close();
    });
    window.addEventListener('resize', () => { if (G.open) resize(); });
  }

  function note(text) {
    noteText = text || '';
    if (G.noteEl) G.noteEl.textContent = noteText;
  }

  // ==================== steps ====================

  function nextStep() {
    if (G.step < 3) setStep(G.step + 1);
    else if (G.root.dataset.phase === 'ready') close('complete');
  }

  function canAudition() {
    return G.step === 2 || G.root.dataset.phase === 'ready';
  }

  function clearHighlights() {
    clearTimeout(G.sweepTimer);
    for (const c of G.chips) {
      clearTimeout(c.litTimer);
      c.el.classList.remove('lit');
    }
  }

  function setStep(n, instant) {
    n = clamp(n, 1, 3);
    const prev = G.step;
    // Read what the player can see before the step change hides the instrument markers.
    const origins = n === 3 ? G.chips.map((c) => {
      const r = (c.tA > c.pA ? c.tileEl : c.patternEl).getBoundingClientRect();
      // A rapid double tap can advance before the first outgoing animation has painted.
      const center = c.tA === 0 && c.pA === 0 ? padPoint(c.pad) : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      return { x: center.x, y: center.y, w: r.width, h: r.height };
    }) : null;
    clearHighlights();
    G.step = n;
    const s = STEPS[n - 1];
    G.eyebrow.textContent = s.eyebrow;
    G.title.textContent = s.title;
    G.text.textContent = s.text;
    G.next.disabled = n === 3;
    G.next.textContent = s.next;
    G.back.hidden = n === 1;
    G.steps.forEach((li, i) => {
      li.classList.toggle('on', i === n - 1);
      li.classList.toggle('done', i < n - 1);
    });
    G.root.classList.toggle('merge', n === 3);
    G.root.classList.toggle('mapping', n === 2);
    G.root.dataset.phase = n === 3 ? 'returning' : '';
    for (const c of G.chips) {
      c.pw = 0;
      c.pillEl.disabled = n !== 2;
    }
    const source = G.card.getBoundingClientRect();
    placeCard(n, instant);
    moveCamera(n, instant);

    if (n === 1) {
      G.chips.forEach((c) => {
        c.mode = 'idle'; c.fly = null; c.land = null; c.anims = [];
        c.tA = 0; c.pA = 0; c.dA = 0;
      });
    } else if (n === 2 && prev === 3) {
      // Back from the merge: the pills go out to the pieces again.
      G.chips.forEach((c, i) => {
        c.mode = 'pad'; c.anims = []; c.land = null; c.tA = 0; c.tS = 1; c.dA = 1;
        anim(c, 'pA', 1, 200);
        c.fly = { from: { x: c.x, y: c.y }, at: performance.now() + dur(60 + 45 * i), ms: dur(950) };
      });
    } else if (n === 2) {
      // The eight zones lift out of the artwork and fly to their pieces.
      G.chips.forEach((c, i) => {
        const { x, y, w, h } = cropRect(c.pad, source);
        c.mode = 'pad'; c.anims = []; c.land = null;
        // Start on the artwork: the flight begins a little later, so it takes the zone as its start.
        c.x = x; c.y = y; c.tS = 1; c.tA = 0; c.pA = 0; c.dA = 0;
        sizeChip(c, w, h);
        anim(c, 'tA', 1, 170, 30 + 30 * i);
        c.fly = { from: { x, y }, at: performance.now() + dur(360 + 55 * i), ms: dur(1000) };
        anim(c, 'tS', 0.32, 460, 620 + 55 * i);
        anim(c, 'tA', 0, 260, 900 + 55 * i);
        anim(c, 'dA', 1, 220, 950 + 55 * i);
        anim(c, 'pA', 1, 280, 970 + 55 * i);
        c.land = () => lit(c.pad, 0.75);
      });
    } else {
      const now = performance.now();
      G.chips.forEach((c, i) => {
        c.anims = []; c.land = null; c.mode = 'mat';
        c.tA = 1; c.tS = 1; c.dA = 0; c.pA = 0;
        c.fly = { from: origins[i], at: now + dur(60 * i), ms: dur(1050) };
      });
      G.title.focus({ preventScroll: true });
    }
  }

  function sweep() {
    G.root.dataset.phase = 'recall';
    G.chips.forEach((c) => { c.pA = 1; });
    const gap = reduced.matches ? 300 : 520;
    const tick = (i) => {
      if (!G.open || G.step !== 3) return;
      if (i === PADS.length) {
        G.root.dataset.phase = 'ready';
        G.chips.forEach((c) => { c.pillEl.disabled = false; });
        G.next.disabled = false;
        return;
      }
      const pad = PADS[i];
      lit(pad, 0.9, false, gap - 90);
      G.sweepTimer = setTimeout(() => tick(i + 1), gap);
    };
    G.sweepTimer = setTimeout(() => tick(0), reduced.matches ? 120 : 280);
  }

  function anim(chip, key, to, ms, delay) {
    chip.anims.push({
      key, to, ms: Math.max(30, dur(ms || 200)),
      at: performance.now() + dur(delay || 0), from: null,
    });
  }

  // ==================== where the chips are ====================

  function placeCard(n, instant) {
    const vw = innerWidth, vh = innerHeight, wide = vw >= 980, ratio = MAT.h / MAT.w;
    let w, left, top, opacity = 1;
    if (wide) {
      if (n === 1) {
        w = Math.round(Math.min(600, vw * 0.46));
        left = Math.round((vw - w) / 2);
        top = Math.round(Math.max(92, (vh - w * ratio) / 2 - 26));
      } else {
        w = Math.round(Math.min(520, vw * 0.38));
        left = Math.round(vw - w - Math.max(44, vw * 0.045));
        top = Math.round(Math.max(96, (vh - w * ratio) / 2));
        opacity = n === 2 ? 0.58 : 1;
      }
    } else {
      w = Math.round(vw * 0.88);
      if (n === 3) w = Math.min(w, Math.round(Math.max(100, vh - 190) / ratio));
      left = Math.round((vw - w) / 2);
      top = n === 3 ? Math.round(Math.max(76, vh * 0.1)) : Math.round(Math.max(76, (vh - w * ratio) / 2 - 46));
      if (n === 2) opacity = 0;
    }
    if (instant) G.card.style.transition = 'none';
    Object.assign(G.card.style, { width: w + 'px', left: left + 'px', top: top + 'px', opacity: String(opacity) });
    if (instant) { void G.card.offsetWidth; G.card.style.transition = ''; }
  }

  function cropRect(pad, card) {
    const [left, top, width, height] = pad.crop;
    const w = width * card.width / MAT.w, h = height * card.height / MAT.h;
    return { x: card.left + left * card.width / MAT.w + w / 2, y: card.top + top * card.height / MAT.h + h / 2, w, h };
  }

  function padPoint(pad) {
    const p = K && K.points && K.points[pad.id];
    if (p && p.ok) return p;
    return ringPoint(PADS.indexOf(pad));
  }

  // Without the 3D scene the pieces sit on a ring in the free part of the screen.
  function ringPoint(i) {
    const vw = innerWidth, vh = innerHeight, wide = vw >= 980, m = Math.min(vw, vh);
    const cx = vw * (wide ? 0.33 : 0.5), cy = vh * (wide ? 0.42 : 0.32);
    const a = -Math.PI / 2 + i * Math.PI / 4;
    return { x: cx + Math.cos(a) * m * (wide ? 0.27 : 0.36), y: cy + Math.sin(a) * m * (wide ? 0.2 : 0.24), ok: true };
  }

  // Move a label beside or along its instrument when it approaches the edge of the screen.
  function placePill(c) {
    const sides = innerWidth <= 640 ? PHONE_SIDE : SIDE;
    let side = sides[c.pad.id], shift = 0;
    if (!c.pw) c.pw = c.pillEl.offsetWidth;
    const vw = innerWidth, room = 8;
    if (side === 'right' && c.x + 13 + c.pw > vw - room) side = 'left';
    else if (side === 'left' && c.x - 13 - c.pw < room) side = 'right';
    else if (side === 'up' || side === 'down') shift = clamp(c.x, room + c.pw / 2, vw - room - c.pw / 2) - c.x;
    if (c.side !== side) {
      c.el.classList.remove(`p-${c.side}`);
      c.el.classList.add(`p-${side}`);
      c.side = side;
    }
    const s = Math.round(shift);
    if (c.shift !== s) { c.shift = s; c.el.style.setProperty('--sx', s + 'px'); }
  }

  function sizeChip(c, w, h) {
    c.w = w; c.h = h;
    c.el.style.setProperty('--crop-width', w + 'px');
    c.el.style.setProperty('--crop-height', h + 'px');
  }

  function updateChips(now) {
    const card = G.step === 3 ? G.card.getBoundingClientRect() : null;
    for (const c of G.chips) {
      if (c.anims.length) {
        // An animation takes its start value when it starts, so that several queued on one key
        // (fade in, then fade out) run one after the other instead of overwriting each other.
        for (const a of c.anims) {
          if (now < a.at) continue;
          if (a.from === null) a.from = c[a.key];
          const k = clamp((now - a.at) / a.ms, 0, 1);
          c[a.key] = a.from + (a.to - a.from) * ease(k);
          if (k >= 1) a.done = true;
        }
        if (c.anims.some((a) => a.done)) c.anims = c.anims.filter((a) => !a.done);
      }
      const t = card ? cropRect(c.pad, card) : c.mode === 'pad' ? padPoint(c.pad) : null;
      if (c.fly) {
        const k = clamp((now - c.fly.at) / c.fly.ms, 0, 1);
        if (t) {
          const e = ease(k);
          c.x = c.fly.from.x + (t.x - c.fly.from.x) * e;
          c.y = c.fly.from.y + (t.y - c.fly.from.y) * e;
          if (card) sizeChip(c, c.fly.from.w + (t.w - c.fly.from.w) * e, c.fly.from.h + (t.h - c.fly.from.h) * e);
        }
        if (k >= 1) {
          c.fly = null;
          const land = c.land; c.land = null;
          if (land) land();
        }
      } else if (card) {
        c.x = t.x; c.y = t.y;
        if (c.w !== t.w || c.h !== t.h) sizeChip(c, t.w, t.h);
      } else if (t) {
        c.x += (t.x - c.x) * 0.22;
        c.y += (t.y - c.y) * 0.22;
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

  // ==================== light and sound ====================

  function lit(padOrId, v, fromInput = false, flashDuration = 640) {
    const pad = typeof padOrId === 'string' ? PADS.find((p) => p.id === padOrId) : padOrId;
    if (!pad) return;
    const now = performance.now();
    if (K && K.pads[pad.id]) spot(pad.id, v, now);
    hitSound(pad, 0.5 + v * 0.4, fromInput);
    flashChip(pad, flashDuration);
  }

  function flashChip(pad, hold = 640) {
    const c = G.chips.find((item) => item.pad === pad);
    if (!c) return;
    c.el.classList.add('lit');
    clearTimeout(c.litTimer);
    c.litTimer = setTimeout(() => c.el.classList.remove('lit'), hold);
  }

  function ensureAudio() {
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    if (G.audio === undefined) {
      try {
        G.audio = window.BeatAudio ? new window.BeatAudio() : null;
        if (G.audio) G.audio.setVolume(0.8);
      } catch (_) { G.audio = null; }
    }
    if (G.audio && !G.audio.ready) return G.audio.unlock().catch(() => {});
  }

  function hitSound(pad, v, fromInput = false) {
    const unlocking = fromInput ? ensureAudio() : null;
    if (G.audio?.ready) G.audio.hit(pad.id, v);
    else if (unlocking) {
      const step = G.step;
      unlocking.then(() => { if (G.open && G.step === step && G.audio.ready) G.audio.hit(pad.id, v); });
    }
  }

  // ==================== the 3D kit ====================

  function cameraPlace(n) {
    const wide = innerWidth >= 980;
    const view = wide
      ? (n === 1 ? { pos: [1.7, 1.42, 2.1], target: [0, 0.68, 0], fov: 40 }
        : { pos: [1.3, 1.62, 2.0], target: [0.66, 0.8, -0.05], fov: 42 })
      : (n === 2 ? { pos: [0.45, 1.85, 1.75], target: [0, 0.85, -0.08], fov: 50 }
        : { pos: [1.25, 1.6, 2.1], target: [0, 0.7, 0], fov: 46 });
    // A narrow screen steps back, so that the whole kit still fits from side to side.
    const aspect = K ? K.camera.aspect : innerWidth / innerHeight;
    const back = aspect < 1.2 ? Math.pow(1.2 / aspect, 0.7) : 1;
    return {
      pos: view.pos.map((v, i) => view.target[i] + (v - view.target[i]) * back),
      target: view.target, fov: view.fov,
    };
  }

  function moveCamera(n, instant) {
    if (!K || !K.ready) return;
    const T = K.THREE, place = cameraPlace(n);
    if (instant) {
      K.camera.position.fromArray(place.pos);
      K.controls.target.fromArray(place.target);
      K.camera.fov = place.fov;
      K.camera.updateProjectionMatrix();
      K.move = null;
      return;
    }
    K.move = {
      at: performance.now(), ms: dur(1100),
      fromPos: K.camera.position.clone(), fromTarget: K.controls.target.clone(), fromFov: K.camera.fov,
      pos: new T.Vector3().fromArray(place.pos), target: new T.Vector3().fromArray(place.target), fov: place.fov,
    };
  }

  function stepCameraMove(now) {
    const m = K && K.move;
    if (!m) return;
    const k = ease(clamp((now - m.at) / m.ms, 0, 1));
    K.camera.position.lerpVectors(m.fromPos, m.pos, k);
    K.controls.target.lerpVectors(m.fromTarget, m.target, k);
    K.camera.fov = m.fromFov + (m.fov - m.fromFov) * k;
    K.camera.updateProjectionMatrix();
    if (k >= 1) K.move = null;
  }

  function logoTexture(T) {
    const size = 512, paint = document.createElement('canvas');
    paint.width = paint.height = size;
    const g = paint.getContext('2d');
    g.fillStyle = '#121419'; g.fillRect(0, 0, size, size);
    g.strokeStyle = '#ff8968'; g.lineWidth = 14;
    g.beginPath(); g.arc(size / 2, size / 2, size * 0.36, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#ffffff'; g.font = '700 74px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('JQTempo', size / 2, size / 2);
    const texture = new T.CanvasTexture(paint);
    texture.colorSpace = T.SRGBColorSpace;
    return texture;
  }

  function buildKit(T, hasEnv) {
    const UP = new T.Vector3(0, 1, 0);
    const vec = (a) => new T.Vector3().fromArray(a);
    const group = new T.Group();
    const parts = {};

    const chrome = new T.MeshStandardMaterial({ color: 0xd9dee8, metalness: hasEnv ? 0.95 : 0.35, roughness: hasEnv ? 0.22 : 0.4 });
    const dark = new T.MeshStandardMaterial({ color: 0x16181e, roughness: 0.55, metalness: 0.2 });

    const rod = (from, to, radius, material) => {
      const length = from.distanceTo(to);
      const mesh = new T.Mesh(new T.CylinderGeometry(radius, radius, length, 10), material);
      mesh.position.copy(from).add(to).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(UP, to.clone().sub(from).normalize());
      return mesh;
    };
    const tripod = (x, z, top, spread, material) => {
      for (let i = 0; i < 3; i += 1) {
        const angle = i * Math.PI * 2 / 3 + 0.5;
        group.add(rod(new T.Vector3(x, top, z), new T.Vector3(x + Math.cos(angle) * spread, 0.01, z + Math.sin(angle) * spread), 0.007, material));
      }
    };
    const drum = (radius, depth, outerHead) => {
      const g = new T.Group();
      const shell = new T.Mesh(new T.CylinderGeometry(radius, radius, depth, 56, 1, true),
        new T.MeshPhysicalMaterial({ color: 0x24355f, metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 }));
      const headMat = new T.MeshStandardMaterial({ color: 0xece8df, roughness: 0.6 });
      const headGeo = new T.CircleGeometry(radius * 0.985, 56);
      const top = new T.Mesh(headGeo, headMat);
      top.rotation.x = -Math.PI / 2;
      top.position.y = depth / 2;
      const bottom = new T.Mesh(headGeo, outerHead || headMat);
      bottom.rotation.x = Math.PI / 2;
      bottom.position.y = -depth / 2;
      g.add(shell, top, bottom);
      const hoop = new T.TorusGeometry(radius * 1.01, 0.008, 8, 56);
      for (const y of [depth / 2, -depth / 2]) {
        const ring = new T.Mesh(hoop, chrome);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = y;
        g.add(ring);
      }
      const lugs = Math.max(6, Math.round(radius * 40));
      const lug = new T.BoxGeometry(0.014, Math.min(0.06, depth * 0.45), 0.018);
      for (let i = 0; i < lugs; i += 1) {
        const angle = i / lugs * Math.PI * 2;
        const box = new T.Mesh(lug, chrome);
        box.position.set(Math.cos(angle) * (radius + 0.008), 0, Math.sin(angle) * (radius + 0.008));
        box.rotation.y = -angle;
        g.add(box);
      }
      return { group: g, shell, top };
    };
    const cymbal = (radius) => {
      // Include the centre of the bell so tapping the middle hits the cymbal at every pixel ratio.
      const points = [[0, 0.022], [0.006, 0.022], [0.028, 0.02], [0.05, 0.012], [0.07, 0.006], [radius * 0.6, 0], [radius, -0.014]];
      return new T.Mesh(new T.LatheGeometry(points.map(([x, y]) => new T.Vector2(x, y)), 72),
        new T.MeshStandardMaterial({ color: 0xc8a052, metalness: 1, roughness: 0.4, side: T.DoubleSide }));
    };

    for (const id of ['kick', 'snare', 'tomHi', 'tomMid', 'tomLo']) {
      const L = KIT[id], normal = vec(L.normal).normalize(), anchor = vec(L.pos);
      const outer = id === 'kick' ? new T.MeshStandardMaterial({ map: logoTexture(T), roughness: 0.5 }) : null;
      const b = drum(L.radius, L.depth, outer);
      b.group.position.copy(anchor).addScaledVector(normal, -L.depth / 2);
      b.group.quaternion.setFromUnitVectors(UP, normal);
      group.add(b.group);
      parts[id] = { group: b.group, mats: [b.shell.material, b.top.material], anchor, normal, radius: L.radius };
    }
    // The resonant head of the kick faces the audience; turn the logo upright.
    parts.kick.group.children[2].rotation.z = Math.PI;

    for (const id of ['crash', 'ride', 'hat']) {
      const L = KIT[id], normal = vec(L.normal).normalize(), anchor = vec(L.pos);
      const g = new T.Group();
      const top = cymbal(L.radius);
      g.add(top);
      g.position.copy(anchor);
      g.quaternion.setFromUnitVectors(UP, normal);
      group.add(g);
      if (id === 'hat') {
        const lower = cymbal(L.radius);
        lower.userData.pad = id;
        lower.position.copy(anchor).addScaledVector(normal, -0.02);
        lower.quaternion.copy(g.quaternion);
        lower.scale.y = -1;
        group.add(lower);
      }
      group.add(rod(new T.Vector3(anchor.x, 0.05, anchor.z), anchor.clone().addScaledVector(normal, -0.025), 0.009, chrome));
      tripod(anchor.x, anchor.z, 0.34, 0.28, chrome);
      parts[id] = { group: g, mats: [top.material], anchor, normal, radius: L.radius };
    }

    // Stands, mounts and the stool.
    const snare = parts.snare.group.position;
    group.add(rod(new T.Vector3(snare.x, 0.32, snare.z), snare.clone().setY(snare.y - 0.07), 0.009, chrome));
    tripod(snare.x, snare.z, 0.32, 0.25, chrome);
    for (const id of ['tomHi', 'tomMid']) {
      const L = KIT[id];
      const bottom = vec(L.pos).addScaledVector(vec(L.normal).normalize(), -L.depth - 0.01);
      group.add(rod(new T.Vector3(L.pos[0] * 0.4, KIT.kick.pos[1] + 0.27, -0.12), bottom, 0.011, chrome));
    }
    const floorTom = parts.tomLo.group.position, floorRadius = KIT.tomLo.radius;
    for (let i = 0; i < 3; i += 1) {
      const angle = i * Math.PI * 2 / 3 + 0.3;
      const side = new T.Vector3(floorTom.x + Math.cos(angle) * (floorRadius + 0.02), floorTom.y, floorTom.z + Math.sin(angle) * (floorRadius + 0.02));
      group.add(rod(side, new T.Vector3(floorTom.x + Math.cos(angle) * (floorRadius + 0.07), 0.01, floorTom.z + Math.sin(angle) * (floorRadius + 0.07)), 0.007, chrome));
    }
    const seat = new T.Mesh(new T.CylinderGeometry(0.17, 0.16, 0.08, 40), dark);
    seat.position.set(0, 0.5, 0.66);
    group.add(seat, rod(new T.Vector3(0, 0.3, 0.66), new T.Vector3(0, 0.46, 0.66), 0.014, chrome));
    tripod(0, 0.66, 0.3, 0.26, chrome);

    group.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });

    const pads = {};
    for (const pad of PADS) {
      const part = parts[pad.id];
      part.group.traverse((object) => { if (object.isMesh) object.userData.pad = pad.id; });
      pads[pad.id] = {
        id: pad.id, group: part.group, mats: part.mats,
        anchor: part.anchor, normal: part.normal, radius: part.radius,
        color: new T.Color(pad.color),
        restPos: part.group.position.clone(), restQuat: part.group.quaternion.clone(),
        world: new T.Vector3(), hitAt: -1e9, hitV: 0,
      };
    }
    return { group, pads };
  }

  function buildScene(T, OrbitControls, RoomEnvironment) {
    const canvas = G.canvas;
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(innerWidth, innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;

    const scene = new T.Scene();
    scene.fog = new T.Fog(0x07060e, 4.2, 10.5);
    let env = null;
    if (RoomEnvironment) {
      try {
        const pmrem = new T.PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        const target = pmrem.fromScene(room, 0.04);
        env = target.texture;
        room.dispose();
        scene.userData.environmentTarget = target;
        scene.environment = env;
        scene.environmentIntensity = 0.45;
        pmrem.dispose();
      } catch (_) { env = null; }
    }

    const camera = new T.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 50);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.minPolarAngle = 0.55;
    controls.maxPolarAngle = 1.32;
    controls.minAzimuthAngle = -0.15;
    controls.maxAzimuthAngle = 1.4;
    controls.addEventListener('start', () => { if (K) K.move = null; });

    scene.add(new T.HemisphereLight(0x8090b0, 0x0a0c12, 0.75));
    const key = new T.DirectionalLight(0xfff1e0, 2.2);
    key.position.set(1.4, 4, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 10 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.camera.updateProjectionMatrix();
    scene.add(key);
    const fill = new T.DirectionalLight(0xffe6d2, 0.9);
    fill.position.set(0.8, 2.4, -3.4);
    fill.target.position.set(0, 1, -1);
    scene.add(fill, fill.target);
    for (const [color, x] of [[0x6c7cff, -2.6], [0xff6a8a, 2.6]]) {
      const rim = new T.SpotLight(color, 16, 9, 0.75, 0.85, 1.5);
      rim.position.set(x, 2.6, -2.6);
      rim.target.position.set(0, 0.7, 0);
      scene.add(rim, rim.target);
    }

    const floor = new T.Mesh(new T.CircleGeometry(9, 64), new T.MeshStandardMaterial({ color: 0x0f1219, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const rug = new T.Mesh(new T.CircleGeometry(1.35, 72), new T.MeshStandardMaterial({ color: 0x1a1f2e, roughness: 1 }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.y = 0.002;
    rug.receiveShadow = true;
    scene.add(rug);
    const stageRing = new T.Mesh(new T.RingGeometry(1.38, 1.42, 128),
      new T.MeshBasicMaterial({ color: 0xff8968, transparent: true, opacity: 0.26, depthWrite: false }));
    stageRing.rotation.x = -Math.PI / 2;
    stageRing.position.y = 0.004;
    scene.add(stageRing);

    const fx = new T.Group();
    scene.add(fx);
    const built = buildKit(T, !!env);
    scene.add(built.group);

    // Hit effects: a ring rising off the head and a light. A fixed pool of both: adding lights
    // while playing would rebuild every shader.
    const ringGeo = new T.RingGeometry(0.88, 1, 64);
    const rings = Array.from({ length: 8 }, () => {
      const mesh = new T.Mesh(ringGeo, new T.MeshBasicMaterial({
        transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
      }));
      mesh.visible = false;
      fx.add(mesh);
      return { mesh, start: -1e9, radius: 0.1, strength: 0 };
    });
    const flashes = Array.from({ length: 2 }, () => {
      const light = new T.PointLight(0xffffff, 0, 1.4, 2);
      scene.add(light);
      return { light, start: -1e9, peak: 0 };
    });

    const surfaces = [];
    built.group.traverse((object) => { if (object.userData.pad) surfaces.push(object); });
    K = {
      THREE: T, renderer, scene, camera, controls, pads: built.pads, rings, flashes,
      ray: new T.Raycaster(), surfaces,
      points: {}, move: null, ready: false, Z: new T.Vector3(0, 0, 1),
    };
    canvas.addEventListener('webglcontextlost', (event) => {
      if (canvas !== G.canvas || !K) return;
      event.preventDefault();
      K.ready = false;
      K.points = {};
      free.width = 0;
      G.root.classList.remove('has3d');
      note('3D 画面暂时不可用，先用示意图完成引导。');
      freeFallback();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (canvas !== G.canvas || !K) return;
      K.ready = true;
      G.root.classList.add('has3d');
      note('');
      if (G.open) { resize(); moveCamera(G.step, true); }
      else activateFreeCanvas();
    });
  }

  function spot(id, v, now) {
    const p = K && K.pads[id];
    if (!p) return;
    p.hitAt = now;
    p.hitV = v;
    const ring = K.rings.reduce((oldest, item) => (item.start < oldest.start ? item : oldest));
    ring.start = now;
    ring.radius = p.radius;
    ring.strength = 0.35 + 0.65 * v;
    ring.mesh.material.color.copy(p.color);
    ring.mesh.position.copy(p.anchor).addScaledVector(p.normal, 0.008);
    ring.mesh.quaternion.setFromUnitVectors(K.Z, p.normal);
    ring.mesh.visible = true;
    const flash = K.flashes.reduce((oldest, item) => (item.start < oldest.start ? item : oldest));
    flash.start = now;
    flash.peak = 0.05 + 0.3 * v;
    flash.light.color.copy(p.color);
    flash.light.position.copy(p.anchor).addScaledVector(p.normal, 0.22);
  }

  function update3D(now, width = innerWidth, height = innerHeight) {
    for (const id in K.pads) {
      const p = K.pads[id];
      const e = now - p.hitAt;
      const glow = e < 1200 ? p.hitV * Math.exp(-e / 240) : 0;
      for (const m of p.mats) { m.emissive.copy(p.color); m.emissiveIntensity = glow * 1.35; }
      const lift = e < 1400 ? 0.055 * p.hitV * Math.sin(Math.min(1, e / 220) * Math.PI / 2) * Math.exp(-Math.max(0, e - 220) / 620) : 0;
      p.group.position.copy(p.restPos).addScaledVector(p.normal, lift);
      p.world.copy(G.open ? p.restPos : p.anchor).addScaledVector(p.normal, lift + 0.012);
      const v = p.world.clone().project(K.camera);
      K.points[id] = { x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * height, ok: v.z < 1 };
    }
    for (const r of K.rings) {
      if (!r.mesh.visible) continue;
      const t = (now - r.start) / 520;
      if (t >= 1) { r.mesh.visible = false; continue; }
      const grow = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(r.radius * (0.5 + grow));
      r.mesh.material.opacity = Math.pow(1 - t, 1.5) * r.strength;
    }
    for (const f of K.flashes) {
      const e = now - f.start;
      f.light.intensity = e < 700 ? f.peak * Math.exp(-e / 130) : 0;
    }
  }

  let loading3D;
  function start3D() {
    if (K !== null || loading3D) return;
    loading3D = loadScene().finally(() => { loading3D = null; });
  }

  async function loadScene() {
    let T, OrbitControls, RoomEnvironment = null;
    note('3D 鼓组加载中…');
    try {
      T = await import('three');
      ({ OrbitControls } = await import('three/addons/controls/OrbitControls.js'));
    } catch (_) {
      K = false;
      note('3D 鼓组没有加载出来（需要联网）。下面用示意图完成同样的对应。');
      freeFallback();
      return;
    }
    try {
      ({ RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'));
    } catch (_) { RoomEnvironment = null; }
    if (!G.open && !free.root) return;
    try {
      buildScene(T, OrbitControls, RoomEnvironment);
      K.ready = true;
      G.root.classList.add('has3d');
      if (G.open) moveCamera(G.step, true);
      else activateFreeCanvas();
      note('');
    } catch (_) {
      K = false;
      G.root.classList.remove('has3d');
      note('这台设备没能启动 3D 画面，先用示意图完成引导。');
      freeFallback();
    }
  }

  // The free page borrows the guide's canvas, kit and hit effects. Only its current owner renders.
  const free = {
    root: null, buttons: [], status: null, resize: null, onStrike: null,
    raf: 0, animateUntil: 0, releaseTimer: 0, width: 0, height: 0,
  };

  function freeFallback() {
    if (!free.root) return;
    free.root.classList.remove('has3d');
    free.status.textContent = '3D 鼓组未能加载，可以用下方八个鼓区继续演奏。';
  }

  function borrowGuideCanvas() {
    clearTimeout(free.releaseTimer);
    cancelAnimationFrame(free.raf);
    free.raf = 0;
    free.width = 0;
    free.root?.classList.remove('has3d');
    if (G.canvas.parentElement !== G.root) G.root.prepend(G.canvas);
    if (K) {
      K.controls.enabled = true;
      K.camera.clearViewOffset();
      K.scene.fog.near = 4.2;
      K.scene.fog.far = 10.5;
    }
  }

  function drawFreeScene(now) {
    free.raf = 0;
    if (!free.root || G.open || !K || !free.width) return;
    update3D(now, free.width, free.height);
    K.renderer.render(K.scene, K.camera);
    for (const button of free.buttons) {
      const point = K.points[button.dataset.pad];
      button.style.setProperty('--x', Math.round(point.x) + 'px');
      button.style.setProperty('--y', Math.round(point.y) + 'px');
    }
    if (now < free.animateUntil) free.raf = requestAnimationFrame(drawFreeScene);
  }

  // Framing the instruments and stands (excluding the rug and floor) keeps every playable
  // surface visible in both orientations. Cache the static mesh bounds in camera coordinates.
  function freeCameraFrame(portrait) {
    if (K.freeFrame?.portrait === portrait) return K.freeFrame;
    const T = K.THREE, target = new T.Vector3(0.025, 0.66, 0);
    // Look diagonally along the kit on a phone, so its depth fills the tall screen.
    const direction = (portrait ? new T.Vector3(0.604, 0.766, 0.22) : new T.Vector3(0.18, 0.98, 1.9)).normalize();
    const view = new T.Matrix4().lookAt(direction, new T.Vector3(), new T.Vector3(0, 1, 0)).setPosition(target).invert();
    const rig = K.pads.kick.group.parent, corners = [];
    rig.updateWorldMatrix(true, true);
    rig.traverse((mesh) => {
      if (!mesh.isMesh) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox;
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        corners.push(new T.Vector3(x, y, z).applyMatrix4(mesh.matrixWorld).applyMatrix4(view));
      }
    });
    K.freeFrame = { target, direction, corners, portrait };
    return K.freeFrame;
  }

  function sizeFreeCanvas() {
    if (!free.root || G.open || !K || !K.ready) return;
    const width = free.root.clientWidth, height = free.root.clientHeight;
    if (!width || !height || (free.width === width && free.height === height)) return;
    free.width = width; free.height = height;
    K.renderer.setSize(width, height, false);
    K.camera.aspect = width / height;
    const portrait = width <= 640 && width < height;
    // Use a consistent horizontal field of view for the oblique shot across phones.
    K.camera.fov = portrait ? 360 / Math.PI * Math.atan(Math.tan(7.5 * Math.PI / 180) / K.camera.aspect) : 39;
    const bar = free.root.parentElement.querySelector('.free-stage-bar');
    const status = free.root.parentElement.querySelector('.free-stage-hit');
    const top = Math.min(height / 3, (bar?.offsetHeight || 0) + 6);
    const bottom = Math.min(height / 5, status ? height - status.offsetTop + 4 : 12);
    const style = getComputedStyle(bar || free.root);
    const left = Math.max(10, parseFloat(style.paddingLeft) || 0), right = Math.max(10, parseFloat(style.paddingRight) || 0);
    const tan = Math.tan(K.camera.fov * Math.PI / 360);
    const tanX = tan * (width - left - right) / height;
    const tanY = tan * (height - top - bottom) / height;
    const { target, direction, corners } = freeCameraFrame(portrait);
    let distance = 0;
    for (const p of corners) distance = Math.max(distance, p.z + Math.abs(p.x) / tanX, p.z + Math.abs(p.y) / tanY);
    K.scene.fog.near = Math.max(4.2, distance + 1);
    K.scene.fog.far = Math.max(10.5, distance + 7);
    K.controls.target.copy(target);
    K.camera.position.copy(target).addScaledVector(direction, distance);
    K.camera.lookAt(K.controls.target);
    K.camera.setViewOffset(width, height, (right - left) / 2, (bottom - top) / 2, width, height);
    K.camera.updateMatrixWorld();
    cancelAnimationFrame(free.raf);
    drawFreeScene(performance.now());
  }

  function activateFreeCanvas() {
    if (!free.root || G.open) return;
    if (K === false) { freeFallback(); return; }
    if (G.canvas.parentElement !== free.root) free.root.appendChild(G.canvas);
    if (!K) { start3D(); return; }
    if (!K.ready) { freeFallback(); return; }
    K.move = null;
    K.controls.enabled = false;
    free.status.textContent = '';
    free.root.classList.add('has3d');
    sizeFreeCanvas();
  }

  function strikeFreeSurface(event) {
    if (event.target !== G.canvas || G.open || !K || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const rect = G.canvas.getBoundingClientRect();
    K.ray.setFromCamera({
      x: 2 * (event.clientX - rect.left) / rect.width - 1,
      y: 1 - 2 * (event.clientY - rect.top) / rect.height,
    }, K.camera);
    const hit = K.ray.intersectObjects(K.surfaces, false)[0];
    if (hit) {
      event.preventDefault();
      free.onStrike(hit.object.userData.pad, event);
    }
  }

  function mountFree(root, onStrike) {
    if (!root) return;
    if (root === free.root) { free.onStrike = onStrike; return; }
    unmountFree();
    clearTimeout(free.releaseTimer);
    build();
    free.root = root;
    free.onStrike = onStrike;
    free.buttons = [...root.querySelectorAll('button[data-pad]')];
    for (const button of free.buttons) {
      button.dataset.short = PADS.find((pad) => pad.id === button.dataset.pad).short;
    }
    free.status = document.createElement('span');
    free.status.className = 'free-kit-status';
    free.status.setAttribute('role', 'status');
    root.prepend(free.status);
    root.addEventListener('pointerdown', strikeFreeSurface);
    free.resize = new ResizeObserver(sizeFreeCanvas);
    free.resize.observe(root);
    activateFreeCanvas();
  }

  function releaseSceneWhenUnused() {
    if (free.root || G.open || !K) return;
    // Navigating away releases the single context; an immediate re-render can reclaim it.
    clearTimeout(free.releaseTimer);
    free.releaseTimer = setTimeout(() => {
      if (free.root || G.open || !K) return;
      K.controls.dispose();
      K.scene.userData.environmentTarget?.dispose();
      K.renderer.dispose();
      K.renderer.forceContextLoss();
      const fresh = G.canvas.cloneNode(false);
      G.canvas.replaceWith(fresh);
      G.canvas = fresh;
      G.root.classList.remove('has3d');
      K = null;
    }, 400);
  }

  function unmountFree() {
    if (!free.root) return;
    free.resize.disconnect();
    free.root.removeEventListener('pointerdown', strikeFreeSurface);
    free.root.classList.remove('has3d');
    free.status.remove();
    free.root = free.status = free.resize = free.onStrike = null;
    free.buttons = [];
    free.width = free.height = free.animateUntil = 0;
    cancelAnimationFrame(free.raf);
    free.raf = 0;
    if (!G.open) {
      if (G.canvas.parentElement !== G.root) G.root.prepend(G.canvas);
      releaseSceneWhenUnused();
    }
  }

  function showFreeHit(pad, velocity = 0.8) {
    if (!free.root || G.open || !K || !free.width) return;
    const now = performance.now();
    spot(pad, velocity, now);
    free.animateUntil = now + 1450;
    if (!free.raf) free.raf = requestAnimationFrame(drawFreeScene);
  }

  // ==================== the loop ====================

  function resize() {
    if (!G.root) return;
    G.chips.forEach((c) => { c.pw = 0; });
    placeCard(G.step || 1, true);
    if (K && K.renderer) {
      K.renderer.setSize(innerWidth, innerHeight, false);
      K.camera.aspect = innerWidth / innerHeight;
      K.camera.updateProjectionMatrix();
    }
  }

  function frame(now) {
    if (!G.open) return;
    G.raf = requestAnimationFrame(frame);
    if (K && K.ready) {
      K.controls.update();
      stepCameraMove(now);
      update3D(now);
      K.renderer.render(K.scene, K.camera);
    }
    updateChips(now);
  }

  // ==================== open / close ====================

  function open() {
    if (G.open) return;
    build();
    G.open = true;
    borrowGuideCanvas();
    G.opener = document.activeElement;
    document.body.classList.add('guide-open');
    G.root.hidden = false;
    G.root.classList.remove('shown');
    requestAnimationFrame(() => { if (G.open) G.root.classList.add('shown'); });
    G.root.classList.toggle('has3d', !!(K && K.ready));
    note(noteText);
    resize();
    setStep(1, true);
    if (!K) start3D();
    G.raf = requestAnimationFrame(frame);
    G.next.focus({ preventScroll: true });
  }

  function close(reason = 'skip') {
    if (!G.open) return;
    G.open = false;
    G.step = 0;
    clearHighlights();
    cancelAnimationFrame(G.raf);
    G.root.classList.remove('shown');
    document.body.classList.remove('guide-open');
    const root = G.root;
    setTimeout(() => { if (!G.open) root.hidden = true; }, 400);
    if (reason !== 'leave') {
      const opener = G.opener && G.opener !== document.body && G.opener.isConnected && G.opener.getClientRects().length
        ? G.opener : document.querySelector('[data-action="guide"]');
      opener?.focus({ preventScroll: true });
    }
    G.opener = null;
    activateFreeCanvas();
    releaseSceneWhenUnused();
    window.dispatchEvent(new CustomEvent('beatlab:guide-closed', { detail: { reason } }));
  }

  // ==================== keys ====================

  window.addEventListener('keydown', (event) => {
    if (!G.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
      return;
    }
    if (event.key === 'Tab') {
      const list = [...G.root.querySelectorAll('button:enabled')].filter((b) => !b.hidden && b.offsetParent !== null);
      if (!list.length) return;
      const i = list.indexOf(document.activeElement);
      if (event.shiftKey && i <= 0) { event.preventDefault(); list[list.length - 1].focus(); }
      else if (!event.shiftKey && (i === -1 || i === list.length - 1)) { event.preventDefault(); list[0].focus(); }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const pad = PADS.find((p) => event.code === `Key${p.key}`) || PADS.find((p) => p.key.toLowerCase() === String(event.key).toLowerCase());
    if (pad && !event.repeat) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (G.step === 1 || canAudition()) lit(pad, 0.9, true);
    }
  }, true);

  // show(pad): a hit that has already been heard (the sensor drum, through app.js) lights its piece
  // and its name without a second sound.
  function show(id) {
    const pad = PADS.find((p) => p.id === id);
    if (!G.open || !pad || !canAudition()) return;
    if (K && K.pads[pad.id]) spot(pad.id, 0.85, performance.now());
    flashChip(pad);
  }

  window.BeatGuide = {
    open, close, show,
    get isOpen() { return G.open; },
    get step() { return G.step; },
  };
  window.BeatFreeKit = { mount: mountFree, unmount: unmountFree, show: showFreeHit };
  window.dispatchEvent(new Event('beatlab:free-kit-ready'));
})();
