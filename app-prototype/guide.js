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
   steps run with the zones flying out to a ring instead of the 3D pieces.

   演奏指导 (play mode, 2026-12-08): the same overlay before a drum play-along from the library and over a paused
   game, opened with BeatGuide.openPlay(opts) (app.js openPlayGuide). Steps 1-3 as above, then
   Step 4  对应鼓轨: the patterns leave the mat and line up under the eight lanes of the game's road, in lane
           order (the mat read row by row); a note then falls into one lane after another and waits on the line
           until its zone is struck.
   opts: {mode: 'start'|'review'|'learn', item: {title}, setting, velocity, sound(pad, velocity), onClose(reason)}, as
   for play-guide.js; 'learn' is the 使用指导 button of a page, with no song: it ends on 完成 ('done'). app.js brings the sound and decides what closing means (onClose: 'start' 开始演奏, 'skip' 跳过,
   'close' ✕ / Esc, 'done' 回到演奏, 'leave' the page changed); hit(pad, velocity, at, silent) takes the sensor
   drum's hits; playOpen tells whether it is open. BeatGuide.isOpen stays the free page's guide alone. */
(() => {
  'use strict';

  const MAT = { src: 'assets/drums/drums-face.webp', w: 2048, h: 1176 };
  // A phone held sideways (phone-landscape.css): the mat stands on the right, the words on the left, and the mat's
  // printed caption is never under them; on the steps that show the mat, the kit stands above the words, beside it.
  const land = () => innerWidth >= 571 && innerHeight <= 500;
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
  // Play mode: the same first steps, the third leading on to the lanes, and the lanes.
  const PLAY_STEPS = [
    { ...STEPS[0], eyebrow: 'STEP 1 / 4 · 实物鼓垫', text: '上排 3 个、中排 2 个、下排 3 个，一共八个击打区。先把它们一个个对应到 3D 鼓组上，再看演奏时它们在哪条鼓轨。' },
    { ...STEPS[1], eyebrow: 'STEP 2 / 4 · 一一对应' },
    { ...STEPS[2], eyebrow: 'STEP 3 / 4 · 合并记住', text: '八块图案归位后会依次亮起。亮完后，点图案可以再听一次；下一步把它们排到演奏的鼓轨上。', next: '下一步 · 对应鼓轨' },
    { eyebrow: 'STEP 4 / 4 · 对应鼓轨', title: '八个鼓区，排成八条鼓轨。',
      text: '鼓轨从左到右，就是鼓垫上、中、下三排从左往右读。演奏时音符顺着鼓轨落下，落到白线时敲它的鼓区。先从左到右，把八个鼓区挨个过一遍：音符停在哪条鼓轨，就敲哪个鼓区。', next: '开始演奏' },
  ];
  // Step 4: the waiting notes take the lanes in their own order, left to right — the mat read row by row — so
  // every drum is gone through once, in the order the lanes are laid out.
  const LANE_ORDER = PADS.map((pad) => pad.id);
  const ROAD_FAR = 1.45, ROAD_TRAVEL = 1.3;   // the road's perspective (app.js drawChart) and a note's fall in seconds
  // The mat's rows, as lane numbers (app.js MAT_ROWS): the lanes read the mat row by row, left to right.
  const MAT_ROWS = (window.BeatLab.matRows || [[0, 1, 2], [3, 4], [5, 6, 7]]).map((row) => [...row]);
  const ROW_NAMES = ['上排', '中排', '下排'];
  // Where the name pill sits around its piece, so that the eight labels do not cover each other.
  const SIDE = { ride: 'right', tomHi: 'up', crash: 'left', tomMid: 'up', snare: 'right', tomLo: 'right', kick: 'down', hat: 'left' };
  const PHONE_SIDE = { ...SIDE, hat: 'up', ride: 'up', tomMid: 'right', tomLo: 'up' };
  // A phone held sideways draws the kit small, left of the faded mat: the kick's marker comes up under the snare's
  // label, so the snare's goes left; the two toms' labels side by side would cover each other, so the middle one's
  // goes right.
  const LAND_SIDE = { ...SIDE, snare: 'left', tomMid: 'right' };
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
    chips: [], raf: 0, audio: undefined, sweepTimer: 0, opener: null, t: 0, last: 0,
    // play mode: mode 'play', its options and song line ({opts, song}), the road canvas, the step-4 state (lane),
    // the verdict over the road, the song and status lines
    mode: 'free', play: null, road: null, roadCtx: null, roadSize: { w: 0, h: 0, dpr: 1 }, lane: null,
    judgeEl: null, songEl: null, statusEl: null, skip: null, brand: null, closeEl: null, copy: null,
  };
  // The guide's own clock for its flights and camera moves: it follows the screen's frames and moves at most 40 ms a
  // frame, so a stall (the 3D scene still loading, a shader compiling) holds a flight where it is instead of letting it
  // jump the rest of the way in one frame — the zones came down all at once, as if thrown, now and then.
  const clock = () => G.t;
  function tickClock(now) { G.t += clamp(now - (G.last || now), 0, 40); G.last = now; }
  const playing = () => G.mode === 'play';
  const padById = (id) => PADS.find((p) => p.id === id);
  const steps = () => (playing() ? PLAY_STEPS : STEPS);
  const lastStep = () => steps().length;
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
      <canvas class="dg-road" aria-hidden="true"></canvas>
      <div class="dg-judge" role="status" aria-live="polite"></div>
      <svg class="dg-ink-filter" width="0" height="0" aria-hidden="true"><defs>
        <filter id="dg-print" color-interpolation-filters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0   0 1 0 0 0   0 0 1 0 0   0 0 2 0 -0.04"/>
        </filter>
      </defs></svg>
      <figure class="dg-card">
        <img src="${MAT.src}" width="${MAT.w}" height="${MAT.h}" alt="电子鼓垫示意图：上排三个、中排两个、下排三个击打区" draggable="false">
        <figcaption>实物鼓垫 · 08 PADS</figcaption>
        <span class="dg-mark" aria-hidden="true"></span>
      </figure>
      <div class="dg-chips"></div>
      <header class="dg-top">
        <div class="dg-brand"><b>JQTempo</b><span>鼓位引导</span></div>
        <ol class="dg-progress" aria-label="引导进度">
          ${['认识鼓垫', '对应鼓位', '记住鼓点', '对应鼓轨'].map((t, i) => `<li data-step="${i + 1}"${i === 3 ? ' hidden' : ''}><i>0${i + 1}</i><span>${t}</span></li>`).join('')}
        </ol>
        <button type="button" class="dg-x" data-dg="close" aria-label="关闭引导">✕</button>
      </header>
      <div class="dg-copy">
        <p class="dg-eyebrow"></p>
        <h2 id="dg-title" tabindex="-1"></h2>
        <p class="dg-text"></p>
        <p class="dg-song"></p>
        <p class="dg-status"></p>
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
      road: root.querySelector('.dg-road'),
      judgeEl: root.querySelector('.dg-judge'),
      songEl: root.querySelector('.dg-song'),
      statusEl: root.querySelector('.dg-status'),
      skip: root.querySelector('.dg-skip'),
      brand: root.querySelector('.dg-brand span'),
      closeEl: root.querySelector('.dg-x'),
      copy: root.querySelector('.dg-copy'),
      mark: root.querySelector('.dg-mark'),
    });
    G.roadCtx = G.road.getContext('2d');
    // On a phone the road ends where the words begin, and the words grow as the status line changes.
    new ResizeObserver(() => { if (G.lane) { G.lane.geo = roadGeometry(); placeJudge(); } }).observe(G.copy);
    noteText = '';

    G.chips = PADS.map((pad) => {
      const art = `<svg viewBox="${pad.crop.join(' ')}" width="${pad.crop[2]}" height="${pad.crop[3]}" aria-hidden="true"><image href="${MAT.src}" width="${MAT.w}" height="${MAT.h}"/></svg>`;
      const el = document.createElement('div');
      el.className = `dg-chip p-${SIDE[pad.id]} ${pad.outline || ''}`;
      el.style.setProperty('--sx', '0px');
      el.style.setProperty('--c', pad.color);
      el.innerHTML = `<div class="dg-tile">${art}</div>
        <span class="dg-dot"></span>
        <button type="button" class="dg-pill" aria-label="试听${pad.name}"><span class="dg-pattern">${art}</span><b>${pad.name}</b><i>${pad.short}</i><kbd>${pad.key}</kbd></button>`;
      G.layer.appendChild(el);
      const chip = {
        pad, el, tileEl: el.querySelector('.dg-tile'), patternEl: el.querySelector('.dg-pattern'),
        dotEl: el.querySelector('.dg-dot'), pillEl: el.querySelector('.dg-pill'),
        side: SIDE[pad.id], shift: 0, pw: 0,
        x: 0, y: 0, w: 0, h: 0, mode: 'idle', fly: null, land: null, anims: [],
        tA: 0, tS: 1, pA: 0, dA: 0, litTimer: 0,
      };
      chip.pillEl.addEventListener('click', () => { if (G.open) strike(pad, 0.9, { fromInput: true }); });
      return chip;
    });

    root.addEventListener('click', (event) => {
      const b = event.target.closest('[data-dg]');
      if (!G.open || !b) return;
      if (b.dataset.dg === 'next') {
        if (!playing()) ensureAudio();   // play mode sounds through the app's own kit
        nextStep();
      } else if (b.dataset.dg === 'back') setStep(G.step - 1);
      else close(playing() ? b.dataset.dg : undefined);   // play mode: 'close' (✕) or 'skip'
    });
    window.addEventListener('resize', () => { if (G.open) resize(); });
  }

  function note(text) {
    noteText = text || '';
    if (G.noteEl) G.noteEl.textContent = noteText;
  }

  // ==================== steps ====================

  function nextStep() {
    if (G.step < lastStep()) setStep(G.step + 1);
    else if (G.step === 4 || G.root.dataset.phase === 'ready') close(!playing() ? 'complete' : G.play.opts.mode === 'start' ? 'start' : 'done');
  }

  // A key, a tap on a pattern or a hit of the sensor drum (play mode). Step 4 judges it against the
  // waiting note; before that it sounds and lights its zone where trying a zone is allowed.
  function strike(pad, v, { fromInput = false, silent = false, at, anyStep = false } = {}) {
    if (!G.open) return;
    if (G.step === 4) { laneStrike(pad, v, at, silent, fromInput); return; }
    if ((anyStep && G.step === 1) || canAudition()) lit(pad, v, fromInput, 640, silent);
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
    n = clamp(n, 1, lastStep());
    const prev = G.step;
    // Read what the player can see before the step change hides the instrument markers.
    const origins = n >= 3 ? G.chips.map((c) => {
      // On the mat or under the lanes the chip itself is where the pattern is.
      if (prev >= 3 && c.w) return { x: c.x, y: c.y, w: c.w, h: c.h };
      const r = (c.tA > c.pA ? c.tileEl : c.patternEl).getBoundingClientRect();
      // A rapid double tap can advance before the first outgoing animation has painted.
      const center = c.tA === 0 && c.pA === 0 ? padPoint(c.pad) : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      return { x: center.x, y: center.y, w: r.width, h: r.height };
    }) : null;
    clearHighlights();
    G.lane = null;
    G.mark.hidden = true;
    G.step = n;
    const s = steps()[n - 1];
    G.eyebrow.textContent = s.eyebrow;
    G.title.textContent = s.title;
    G.text.textContent = s.text;
    G.next.disabled = n === 3;   // step 3 waits for the patterns to land and light up (sweep)
    G.next.textContent = playing() && n === lastStep() && G.play.opts.mode !== 'start' ? (G.play.opts.mode === 'review' ? '回到演奏' : '完成') : s.next;
    G.next.classList.remove('ready');
    G.back.hidden = n === 1;
    G.songEl.textContent = n === 4 ? G.play.song : '';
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
    for (const c of G.chips) {
      c.pw = 0;
      c.pillEl.disabled = n !== 2 && n !== 4;
      c.pillEl.setAttribute('aria-label', n === 4 ? `${c.pad.name}，鼓垫${where(c.pad)}，键盘 ${c.pad.key}` : `试听${c.pad.name}`);
      c.el.classList.remove('target');
    }
    const source = G.card.getBoundingClientRect();
    if (n === 4) startLanes(origins);   // before the card moves: the road takes the room the card leaves
    placeCard(n, instant);
    if (n < 4) moveCamera(n, instant);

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
        c.fly = { from: { x: c.x, y: c.y }, at: clock() + dur(80 + 90 * i), ms: dur(1500) };
      });
    } else if (n === 2) {
      // The eight zones lift out of the artwork and fly to their pieces.
      G.chips.forEach((c, i) => {
        const { x, y, w, h } = cropRect(c.pad, source);
        c.mode = 'pad'; c.anims = []; c.land = null;
        // Start on the artwork: the flight begins a little later, so it takes the zone as its start. One after the
        // other and slowly (1.6 s each, 110 ms apart), so the eye can follow each zone to its piece.
        c.x = x; c.y = y; c.tS = 1; c.tA = 0; c.pA = 0; c.dA = 0;
        sizeChip(c, w, h);
        anim(c, 'tA', 1, 200, 30 + 40 * i);
        c.fly = { from: { x, y }, at: clock() + dur(420 + 110 * i), ms: dur(1600) };
        anim(c, 'tS', 0.32, 700, 840 + 110 * i);
        anim(c, 'tA', 0, 400, 1290 + 110 * i);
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
      at: clock() + dur(delay || 0), from: null,
    });
  }

  // ==================== where the chips are ====================

  function placeCard(n, instant) {
    const vw = innerWidth, vh = innerHeight, wide = vw >= 980, ratio = MAT.h / MAT.w;
    let w, left, top, opacity = 1;
    if (land()) {
      // The words take the bottom of the left column and the kit the room above them (cameraPlace); the mat keeps the
      // right, as tall as the screen allows. Step 2: the mat smaller and faded, as on a wide screen — the patterns take
      // off from it, and the kit beside it gets the room for their eight labels.
      if (n === 4) {
        w = Math.round(Math.min(vw * 0.26, (vh - 70) / ratio * 0.7));
        left = 20;
        top = 54;
      } else ({ w, left, top } = landMat(n));
      if (n === 2) opacity = 0.58;
    } else if (wide) {
      if (n === 4) {
        // Step 4: the mat at the top left, above the words, the road beside it.
        top = 96;
        const room = G.copy.getBoundingClientRect().top - 18 - top;
        w = Math.round(clamp(Math.min(440, vw * 0.32, room / ratio), 180, 440));
        left = Math.round(vw * 0.05);
      } else {
        // Steps 1-3: the mat on the right, the kit beside it on the left (cameraPlace).
        w = Math.round(Math.min(520, vw * 0.38));
        left = Math.round(vw - w - Math.max(44, vw * 0.045));
        top = Math.round(Math.max(96, (vh - w * ratio) / 2));
        opacity = n === 2 ? 0.58 : 1;
      }
    } else if (n === 4) {
      // A phone: a smaller mat at the top, the road under it, the words under the road.
      w = Math.round(Math.min(vw * 0.84, vh * 0.2 / ratio));
      left = Math.round((vw - w) / 2);
      top = 72;
    } else {
      // An upright phone, steps 1-3: the mat at the top, the kit under it (cameraPlace), the words under the kit.
      w = Math.round(Math.min(vw * 0.88, Math.max(100, vh - 190) / ratio, vh * 0.3 / ratio));
      left = Math.round((vw - w) / 2);
      top = Math.round(Math.max(76, vh * 0.1));
      if (n === 2) opacity = 0;
    }
    G.cardBox = { left, top, w, h: w * ratio };
    if (instant) G.card.style.transition = 'none';
    Object.assign(G.card.style, { width: w + 'px', left: left + 'px', top: top + 'px', opacity: String(opacity) });
    if (instant) { void G.card.offsetWidth; G.card.style.transition = ''; }
  }

  // 手机横屏, steps 1-3: the mat on the right, as tall as the screen allows (step 2 smaller).
  function landMat(n) {
    const vw = innerWidth, vh = innerHeight, ratio = MAT.h / MAT.w;
    const w = Math.round(Math.min(vw * (n === 2 ? 0.4 : 0.52), (vh - 56) / ratio));
    return { w, left: Math.round(vw - w - 14), top: Math.round(Math.max(54, (vh - w * ratio) / 2)) };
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
    if (land()) {
      // Where the kit would stand: left of the mat, above the words.
      const b = kitBox(2) || { left: 12, top: vh * 0.15, right: vw * 0.45, bottom: vh * 0.65 }, a = -Math.PI / 2 + i * Math.PI / 4;
      return { x: (b.left + b.right) / 2 + Math.cos(a) * (b.right - b.left) * 0.36, y: (b.top + b.bottom) / 2 + Math.sin(a) * (b.bottom - b.top) * 0.36, ok: true };
    }
    const cx = vw * (wide ? 0.33 : 0.5), cy = vh * (wide ? 0.42 : 0.32);
    const a = -Math.PI / 2 + i * Math.PI / 4;
    return { x: cx + Math.cos(a) * m * (wide ? 0.27 : 0.36), y: cy + Math.sin(a) * m * (wide ? 0.2 : 0.24), ok: true };
  }

  // Move a label beside or along its instrument when it approaches the edge of the screen.
  function placePill(c) {
    const sides = land() ? LAND_SIDE : innerWidth <= 640 ? PHONE_SIDE : SIDE;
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
    const lanes = G.step === 4 && !!(G.lane && G.lane.geo);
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
      const t = card ? cropRect(c.pad, card) : lanes ? lanePoint(c.pad) : c.mode === 'pad' ? padPoint(c.pad) : null;
      const sized = card || lanes;   // a target with a size: the zone on the mat, or its slot under a lane
      if (c.fly) {
        const k = clamp((now - c.fly.at) / c.fly.ms, 0, 1);
        if (t) {
          const e = ease(k);
          c.x = c.fly.from.x + (t.x - c.fly.from.x) * e;
          c.y = c.fly.from.y + (t.y - c.fly.from.y) * e;
          if (sized) sizeChip(c, c.fly.from.w + (t.w - c.fly.from.w) * e, c.fly.from.h + (t.h - c.fly.from.h) * e);
        }
        if (k >= 1) {
          c.fly = null;
          const land = c.land; c.land = null;
          if (land) land();
        }
      } else if (sized) {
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

  // ==================== step 4: the lanes (play mode) ====================

  // Where a pad sits on the mat, e.g. 下排左.
  function where(pad) {
    const i = PADS.indexOf(pad), r = MAT_ROWS.findIndex((cells) => cells.includes(i));
    if (r < 0) return '';
    const c = MAT_ROWS[r].indexOf(i), cols = MAT_ROWS[r].length === 3 ? ['左', '中', '右'] : ['左', '右'];
    return ROW_NAMES[r] + (cols[c] || '');
  }

  // The road's box on the screen: beside the mat on a wide screen, under it on a phone.
  function roadBox() {
    const vw = innerWidth, vh = innerHeight, wide = vw >= 980;
    const copyTop = G.copy ? G.copy.getBoundingClientRect().top : vh - 220;
    if (land()) {
      // Beside the small mat at the top left, the whole height of the screen: the words sit under the mat.
      const left = Math.round((G.cardBox ? G.cardBox.left + G.cardBox.w : vw * 0.3) + 14);
      return { left, top: 52, width: Math.round(vw - left - 14), height: Math.round(vh - 60) };
    }
    if (wide) {
      const left = Math.round(Math.max(vw * 0.42, (G.cardBox ? G.cardBox.left + G.cardBox.w : 0) + 48));
      const right = Math.round(vw * 0.95);
      return { left, top: 92, width: right - left, height: Math.max(220, vh - 92 - 112) };
    }
    const top = Math.round((G.cardBox ? G.cardBox.top + G.cardBox.h : 72) + 16);
    return { left: Math.round(vw * 0.04), top, width: Math.round(vw * 0.92), height: Math.max(160, copyTop - 12 - top) };
  }

  // The road's geometry, as app.js drawChart draws it: u is 0 at the judging line and 1 at the far end.
  function roadGeometry() {
    const R = roadBox(), n = PADS.length;
    const label = clamp(R.height * 0.22, 52, 72);   // the room under the line for the patterns and their names
    const top = R.top, hitY = R.top + R.height - label, mid = R.left + R.width / 2, roadW = R.width * 0.96, span = hitY - top;
    const halfAt = (u) => roadW / 2 / (1 + u * ROAD_FAR);
    return {
      R, n, label, top, hitY, mid, roadW, span, halfAt,
      ln: (u) => roadW / n / (1 + u * ROAD_FAR),
      lx: (i, u) => mid + (i - n / 2) / n * 2 * halfAt(u),
      yAt: (u) => hitY - span * (1 - 1 / (1 + u * ROAD_FAR)) / (1 - 1 / (1 + ROAD_FAR)),
    };
  }

  // A pattern's slot under its lane: its own shape, scaled to fit the lane's width and the upper half of the room
  // under the line (its name and key go under it).
  function lanePoint(pad) {
    const g = G.lane.geo, i = PADS.indexOf(pad);
    const room = g.ln(0) * 0.9, box = (g.label - 6) * 0.55;
    const [, , cw, ch] = pad.crop, k = Math.min(room / cw, box / ch);
    return { x: g.lx(i + 0.5, 0), y: g.hitY + 6 + box / 2, w: cw * k, h: ch * k };
  }

  function startLanes(origins) {
    sizeRoad();
    G.lane = {
      geo: null, index: 0, found: new Set(), flashes: {}, bursts: [], spawnAt: performance.now() + dur(1300),
      ready: false,
    };
    placeCard(4);
    G.lane.geo = roadGeometry();
    placeJudge();
    const now = clock();
    // The patterns fly from where they are (the mat) down to their lanes, in lane order.
    G.chips.forEach((c, i) => {
      c.anims = []; c.land = null; c.mode = 'lane';
      c.tA = 1; c.tS = 1; c.dA = 0; c.pA = 0;
      const from = origins && origins[i];
      if (from) { c.x = from.x; c.y = from.y; if (from.w) sizeChip(c, from.w, from.h); }
      c.fly = { from: { x: c.x, y: c.y, w: c.w || 40, h: c.h || 24 }, at: now + dur(80 + 70 * i), ms: dur(900) };
      anim(c, 'pA', 1, 260, 760 + 70 * i);
      c.land = i === G.chips.length - 1 ? () => { if (G.lane) { G.lane.ready = true; laneStatus(); } } : null;
    });
    laneStatus();
  }

  function laneTarget() {
    return G.lane && G.lane.ready ? LANE_ORDER[G.lane.index] : '';
  }

  // The verdict of a hit shows large over the middle of the road.
  function placeJudge() {
    const g = G.lane && G.lane.geo;
    if (!g) return;
    G.judgeEl.style.left = Math.round(g.mid) + 'px';
    G.judgeEl.style.top = Math.round(g.top + (g.hitY - g.top) * 0.42) + 'px';
  }

  // The status line under the words: the dots of the found zones, and the zone to find.
  function laneStatus() {
    const S = G.lane;
    if (!S) return;
    const done = S.found.size >= LANE_ORDER.length, pad = padById(LANE_ORDER[S.index]);
    G.statusEl.innerHTML = `<span class="dg-dots">${LANE_ORDER.map((id) => `<i class="${S.found.has(id) ? 'on' : ''}" style="--c:${padById(id).color}"></i>`).join('')}</span>`
      + `<span>${done ? '八条鼓轨都对上了，可以开始演奏'
        : !S.ready ? '图案正排到鼓轨下…'
          : `已对上 ${S.found.size} / ${LANE_ORDER.length} · 现在敲 <b style="color:${pad.color}">${pad.name}</b> · 鼓垫${where(pad)} · 键盘 ${pad.key}`}</span>`;
    G.statusEl.classList.toggle('done', done);
    G.next.classList.toggle('ready', done);
    const want = laneTarget();
    for (const c of G.chips) c.el.classList.toggle('target', !done && c.pad.id === want);
    markZone(done ? '' : want);
  }

  // The zone to strike, outlined on the mat at the top.
  function markZone(id) {
    const pad = id && padById(id);
    G.mark.hidden = !pad;
    if (!pad) return;
    const [x, y, w, h] = pad.crop;
    Object.assign(G.mark.style, {
      left: (x / MAT.w * 100).toFixed(2) + '%', top: (y / MAT.h * 100).toFixed(2) + '%',
      width: (w / MAT.w * 100).toFixed(2) + '%', height: (h / MAT.h * 100).toFixed(2) + '%',
    });
    G.mark.style.setProperty('--c', pad.color);
    G.mark.classList.toggle('round', pad.outline === 'circular');
  }

  function laneSay(text, kind) {
    const el = G.judgeEl;
    el.className = 'dg-judge';
    el.textContent = text;
    if (!text) return;
    void el.offsetWidth;
    el.classList.add('show', kind || 'info');
  }

  // A hit in step 4: it sounds and lights its lane; the right zone takes the waiting note.
  function laneStrike(pad, v, at, silent, fromInput) {
    const S = G.lane;
    if (!S) return;
    if (!silent) hitSound(pad, 0.5 + (Number.isFinite(v) ? v : 0.75) * 0.4, fromInput);
    if (K && K.pads[pad.id]) spot(pad.id, Number.isFinite(v) ? v : 0.75, performance.now());
    S.flashes[pad.id] = performance.now();
    flashChip(pad, 260);
    const want = laneTarget();
    if (!want || S.found.size >= LANE_ORDER.length) return;
    if (pad.id !== want) {
      const target = padById(want);
      laneSay(`这是${pad.name} · 找${target.name}（${target.key}）`, 'bad');
      return;
    }
    S.found.add(pad.id);
    S.bursts.push({ i: PADS.indexOf(pad), at: performance.now(), color: pad.color });
    laneSay(`${pad.name} · 鼓垫${where(pad)}`, 'perfect');
    if (S.found.size < LANE_ORDER.length) {
      S.index = (S.index + 1) % LANE_ORDER.length;
      while (S.found.has(LANE_ORDER[S.index])) S.index = (S.index + 1) % LANE_ORDER.length;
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

  function drawRoad(now) {
    const ctx = G.roadCtx, { w, h, dpr } = G.roadSize;
    if (!ctx || !w) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const S = G.lane;
    if (G.step !== 4 || !S || !S.geo) return;
    const g = S.geo, { n, top, hitY, mid, roadW, lx, ln, yAt, halfAt } = g;
    const done = S.found.size >= LANE_ORDER.length, want = laneTarget(), focus = PADS.findIndex((p) => p.id === want);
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
    // each lane in its pad's colour, faintly; found lanes a little stronger, the wanted lane strongest
    PADS.forEach((p, i) => lane(i, p.color + (i === focus ? '30' : S.found.has(p.id) ? '16' : '0a')));
    // lane lines; the rows of the mat get brighter ones
    ctx.lineWidth = 1;
    for (let i = 1; i < n; i++) {
      const rowEdge = MAT_ROWS.some((cells) => cells[0] === i);
      const lg = ctx.createLinearGradient(0, top, 0, hitY); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(1, rowEdge ? 'rgba(167,139,250,.45)' : 'rgba(255,255,255,.09)');
      ctx.strokeStyle = lg; ctx.beginPath(); ctx.moveTo(lx(i, 0), hitY); ctx.lineTo(lx(i, 1), top); ctx.stroke();
    }
    // a hit lights its lane for a moment
    PADS.forEach((p, i) => {
      const f = S.flashes[p.id] ? 1 - (now - S.flashes[p.id]) / 320 : 0;
      if (f <= 0) return;
      const fg = ctx.createLinearGradient(0, hitY, 0, yAt(0.55));
      fg.addColorStop(0, p.color + Math.round(f * 168).toString(16).padStart(2, '0')); fg.addColorStop(1, p.color + '00');
      lane(i, fg);
    });
    // the waiting note: it falls down its lane and waits on the line, breathing
    if (!done && focus >= 0 && now >= S.spawnAt) {
      const fall = dur(ROAD_TRAVEL * 1000 * 0.8);
      const u = Math.max(0, 1 - (now - S.spawnAt) / fall);
      const x = lx(focus + 0.5, u), lw = ln(u), y = yAt(u), bw = lw * 0.72, bh = Math.max(5, Math.min(18, lw * 0.2)), c = PADS[focus].color;
      const fade = Math.max(0, Math.min(1, (1 - u) / 0.25));
      ctx.globalAlpha = (u === 0 ? 0.3 + 0.25 * Math.sin(now / 160) : 0.3) * fade; ctx.fillStyle = c;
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
    S.bursts = S.bursts.filter((b) => now - b.at < 420);
    for (const b of S.bursts) {
      const k = (now - b.at) / 420, r = 6 + k * ln(0) * 0.75;
      ctx.strokeStyle = b.color; ctx.globalAlpha = 1 - k; ctx.lineWidth = 3 - 2 * k;
      ctx.beginPath(); ctx.ellipse(lx(b.i + 0.5, 0), hitY, r, r * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    }
    // the row names over the lanes, at the far end: 上排 · 中排 · 下排
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 11px "Noto Sans SC","Microsoft YaHei",sans-serif';
    MAT_ROWS.forEach((cells, r) => {
      const x = (lx(cells[0], 0.08) + lx(cells[cells.length - 1] + 1, 0.08)) / 2;
      ctx.fillStyle = 'rgba(207,201,234,.7)';
      ctx.fillText(ROW_NAMES[r], x, yAt(0.08) - 2);
    });
  }

  // ==================== light and sound ====================

  // silent: the hit has already been heard (the sensor drum played it itself).
  function lit(padOrId, v, fromInput = false, flashDuration = 640, silent = false) {
    const pad = typeof padOrId === 'string' ? PADS.find((p) => p.id === padOrId) : padOrId;
    if (!pad) return;
    const now = performance.now();
    if (K && K.pads[pad.id]) spot(pad.id, v, now);
    if (!silent) hitSound(pad, 0.5 + v * 0.4, fromInput);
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
    // Play mode sounds through the app's own drum kit, already unlocked by 开始演奏 or the game.
    if (playing()) { G.play.opts.sound?.(pad.id, v); return; }
    const unlocking = fromInput ? ensureAudio() : null;
    if (G.audio?.ready) G.audio.hit(pad.id, v);
    else if (unlocking) {
      const step = G.step;
      unlocking.then(() => { if (G.open && G.step === step && G.audio.ready) G.audio.hit(pad.id, v); });
    }
  }

  // ==================== the 3D kit ====================

  // The middle of the kit: what the camera looks at, and turns round, when the kit is framed beside the mat.
  const KIT_MID = [0, 0.7, 0];

  // Where the kit goes while the mat is on screen beside it (steps 1 and 3, and step 2 on a wide screen or a phone held
  // sideways, where the mat stays, faded): the room the mat, the top bar and the words leave. Left of the mat on a phone
  // held sideways and on a wide screen, under it on a phone held upright. null: the kit is framed as before (step 2 on
  // a phone held upright, where the mat is gone; step 4), or the room is too small to frame it in.
  function kitBox(n) {
    const vw = innerWidth, wide = vw >= 980, side = land(), c = G.cardBox;
    if (!c || n === 4 || (n === 2 && !side && !wide)) return null;
    const top = G.closeEl.getBoundingClientRect().bottom + (wide && !side ? 14 : 4);
    const bottom = G.copy.getBoundingClientRect().top - (wide && !side ? 16 : 10);
    const box = side ? { left: 12, top, right: c.left - 14, bottom }
      : wide ? { left: Math.max(16, vw * 0.03), top, right: c.left - Math.max(24, vw * 0.025), bottom }
        : { left: 8, top: c.top + c.h + 10, right: vw - 8, bottom };
    return box.right - box.left >= 160 && box.bottom - box.top >= 100 ? box : null;
  }

  // Points on every part of the kit (some of the vertices of each mesh), in the world; cached with the scene.
  function kitCorners() {
    if (K.corners) return K.corners;
    const T = K.THREE, rig = K.pads.kick.group.parent, corners = [];
    rig.updateWorldMatrix(true, true);
    rig.traverse((mesh) => {
      const at = mesh.isMesh && mesh.geometry.attributes.position;
      if (!at) return;
      const step = Math.max(1, Math.floor(at.count / 160));
      for (let i = 0; i < at.count; i += step) corners.push(new T.Vector3().fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld));
    });
    K.corners = corners;
    return corners;
  }

  // The shot that frames the whole kit in box (screen pixels), seen from where view stands: the camera looks at the
  // middle of the kit from that side, as near as the kit still fits, and its view offset moves the picture into the box.
  function fitKit(view, box) {
    const T = K.THREE, W = innerWidth, H = innerHeight, mid = new T.Vector3().fromArray(KIT_MID);
    const back = new T.Vector3().fromArray(view.pos).sub(mid).normalize();   // from the kit towards the camera
    const right = new T.Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
    const pts = kitCorners().map((p) => { const q = p.clone().sub(mid); return [q.dot(right), q.dot(up), q.dot(back)]; });
    const F = H / 2 / Math.tan(view.fov * Math.PI / 360);
    // The kit's picture from distance d, in pixels from the middle of the screen (y down).
    const picture = (d) => {
      const f = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
      for (const [x, y, z] of pts) {
        const k = F / (d - z);
        f.l = Math.min(f.l, x * k); f.r = Math.max(f.r, x * k); f.t = Math.min(f.t, -y * k); f.b = Math.max(f.b, -y * k);
      }
      return f;
    };
    let near = Math.max(...pts.map((p) => p[2])) + 0.3, far = 40;
    for (let i = 0; i < 32; i += 1) {
      const d = (near + far) / 2, f = picture(d);
      if (f.r - f.l <= box.right - box.left && f.b - f.t <= box.bottom - box.top) far = d;
      else near = d;
    }
    const f = picture(far);
    return {
      pos: mid.clone().addScaledVector(back, far).toArray(), target: mid.toArray(), fov: view.fov,
      offsetX: W / 2 + (f.l + f.r) / 2 - (box.left + box.right) / 2,
      offsetY: H / 2 + (f.t + f.b) / 2 - (box.top + box.bottom) / 2,
    };
  }

  function cameraPlace(n) {
    const wide = innerWidth >= 980;
    const view = wide
      ? (n === 1 ? { pos: [1.7, 1.42, 2.1], target: [0, 0.68, 0], fov: 40 }
        : { pos: [1.3, 1.62, 2.0], target: [0.66, 0.8, -0.05], fov: 42 })
      : (n === 2 ? { pos: [0.45, 1.85, 1.75], target: [0, 0.85, -0.08], fov: 50 }
        : { pos: [1.25, 1.6, 2.1], target: [0, 0.7, 0], fov: 46 });
    // The mat on screen: the kit stands beside it (or under it), the two apart.
    const box = K && K.ready ? kitBox(n) : null;
    if (box) return fitKit(view, box);
    // A narrow screen steps back, so that the whole kit still fits from side to side.
    const aspect = K ? K.camera.aspect : innerWidth / innerHeight;
    const back = aspect < 1.2 ? Math.pow(1.2 / aspect, 0.7) : 1;
    const pos = view.pos.map((v, i) => view.target[i] + (v - view.target[i]) * back);
    return { pos, target: view.target, fov: view.fov, offsetX: 0, offsetY: 0 };
  }

  // The picture moved by (x, y) pixels, as the free page's shots do (freePose): the kit framed beside the mat.
  function viewOffset(x, y) {
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) K.camera.clearViewOffset();
    else K.camera.setViewOffset(innerWidth, innerHeight, x, y, innerWidth, innerHeight);
  }

  function moveCamera(n, instant) {
    if (!K || !K.ready) return;
    const T = K.THREE, place = cameraPlace(n);
    if (instant) {
      K.camera.position.fromArray(place.pos);
      K.controls.target.fromArray(place.target);
      K.camera.fov = place.fov;
      viewOffset(place.offsetX, place.offsetY);
      K.camera.updateProjectionMatrix();
      K.move = null;
      return;
    }
    const from = K.camera.view && K.camera.view.enabled ? K.camera.view : { offsetX: 0, offsetY: 0 };
    K.move = {
      at: clock(), ms: dur(1100),
      fromPos: K.camera.position.clone(), fromTarget: K.controls.target.clone(), fromFov: K.camera.fov,
      fromX: from.offsetX, fromY: from.offsetY,
      pos: new T.Vector3().fromArray(place.pos), target: new T.Vector3().fromArray(place.target), fov: place.fov,
      x: place.offsetX, y: place.offsetY,
    };
  }

  function stepCameraMove(now) {
    const m = K && K.move;
    if (!m) return;
    const k = ease(clamp((now - m.at) / m.ms, 0, 1));
    K.camera.position.lerpVectors(m.fromPos, m.pos, k);
    K.controls.target.lerpVectors(m.fromTarget, m.target, k);
    K.camera.fov = m.fromFov + (m.fov - m.fromFov) * k;
    viewOffset(m.fromX + (m.x - m.fromX) * k, m.fromY + (m.y - m.fromY) * k);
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
      note('');   // first: the kit is framed in the room above the words (cameraPlace), without the loading line
      if (G.open) moveCamera(G.step, true);
      else activateFreeCanvas();
    } catch (_) {
      K = false;
      G.root.classList.remove('has3d');
      note('这台设备没能启动 3D 画面，先用示意图完成引导。');
      freeFallback();
    }
  }

  // The free page borrows the guide's canvas, kit and hit effects. Only its current owner renders.
  // flight: the camera's way from the guide to the free page's shot ({at, ms, from, to}), while it lasts.
  const free = {
    root: null, buttons: [], status: null, resize: null, onStrike: null,
    raf: 0, animateUntil: 0, releaseTimer: 0, width: 0, height: 0, flight: null, fadeTimer: 0,
    // 手机横屏: the way in round the kit ({at, ms, to}) while it lasts, and whether one is due when the kit is first drawn
    intro: null, introDue: false,
    // 手机横屏, a mode switch (app.js): the way in waits behind the stage's colour bars until reveal(), and drawn() is
    // told once the kit's first frame is on screen
    hold: false, drawn: null,
  };
  // 手机横屏 (land()): the free page puts the player on the drum stool. The camera sits just behind and above a seated
  // drummer's head, so the kit wraps around the screen: the hi-hat on the left, the snare in front, the toms across the
  // top, the cymbals up at the sides, the floor tom on the right and the kick at the bottom. hub: what the way in turns
  // round. STAGE: the colour behind the kit (phone-free.css), the fog's own, so the far floor melts into it.
  const SEAT = { eye: [0.02, 1.5, 1.0], look: [0.06, 0.66, -0.04], hub: [0.06, 0.7, -0.06] };
  const STAGE = 0x07060e;

  function freeFallback() {
    if (!free.root) return;
    free.root.classList.remove('has3d');
    if (land()) free.root.classList.add('no3d');   // 手机横屏 shows the flat pads only now, not while the kit loads (phone-free.css)
    free.status.textContent = '3D 鼓组未能加载，可以用下方八个鼓区继续演奏。';
  }

  function borrowGuideCanvas() {
    clearTimeout(free.releaseTimer);
    cancelAnimationFrame(free.raf);
    free.raf = 0;
    free.width = 0;
    endFreeFlight();
    endSeatIntro();
    free.root?.classList.remove('has3d');
    if (G.canvas.parentElement !== G.root) G.root.prepend(G.canvas);
    if (K) {
      K.controls.enabled = true;
      K.camera.clearViewOffset();
      K.scene.fog.near = 4.2;
      K.scene.fog.far = 10.5;
      K.renderer.setClearColor(0x000000, 0);   // the guide's backdrop shows through, as before
    }
  }

  function drawFreeScene(now) {
    free.raf = 0;
    if (!free.root || G.open || !K || !free.width) return;
    stepFreeFlight(now);
    stepSeatIntro(now);
    update3D(now, free.width, free.height);
    K.renderer.render(K.scene, K.camera);
    for (const button of free.buttons) {
      const point = K.points[button.dataset.pad];
      button.style.setProperty('--x', Math.round(point.x) + 'px');
      button.style.setProperty('--y', Math.round(point.y) + 'px');
    }
    if (free.drawn) { const told = free.drawn; free.drawn = null; requestAnimationFrame(() => told()); }
    // a way in held behind the bars stays on its first frame: nothing to draw until reveal()
    if (now < free.animateUntil || free.flight || (free.intro && !free.intro.held)) free.raf = requestAnimationFrame(drawFreeScene);
  }

  // 手机横屏: the free page draws on an opaque backdrop of the stage's colour, so no frame of whatever lies behind the
  // canvas ever shows; the camera flying in from the guide still sees the guide's backdrop until it lands.
  // Other screens: a clear canvas over the stage's gradient, as before.
  function freeLook() {
    const seat = land() && !free.flight;
    K.renderer.setClearColor(seat ? STAGE : 0x000000, seat ? 1 : 0);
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

  // The free page's shot for a stage of width × height: where the camera stands and looks, its field of view, the
  // view offset that keeps the kit clear of the top bar and the status line, and the fog behind it.
  function freePose(width, height) {
    if (land()) return seatPose(width, height);
    const portrait = width <= 640 && width < height;
    // Use a consistent horizontal field of view for the oblique shot across phones.
    const fov = portrait ? 360 / Math.PI * Math.atan(Math.tan(7.5 * Math.PI / 180) / (width / height)) : 39;
    const bar = free.root.parentElement.querySelector('.free-stage-bar');
    const status = free.root.parentElement.querySelector('.free-stage-hit');
    const top = Math.min(height / 3, (bar?.offsetHeight || 0) + 6);
    const bottom = Math.min(height / 5, status ? height - status.offsetTop + 4 : 12);
    const style = getComputedStyle(bar || free.root);
    const left = Math.max(10, parseFloat(style.paddingLeft) || 0), right = Math.max(10, parseFloat(style.paddingRight) || 0);
    const tan = Math.tan(fov * Math.PI / 360);
    const tanX = tan * (width - left - right) / height;
    const tanY = tan * (height - top - bottom) / height;
    const { target, direction, corners } = freeCameraFrame(portrait);
    let distance = 0;
    for (const p of corners) distance = Math.max(distance, p.z + Math.abs(p.x) / tanX, p.z + Math.abs(p.y) / tanY);
    return {
      pos: target.clone().addScaledVector(direction, distance), target: target.clone(), fov,
      offsetX: (right - left) / 2, offsetY: (bottom - top) / 2,
      fogNear: Math.max(4.2, distance + 1), fogFar: Math.max(10.5, distance + 7),
    };
  }

  // 手机横屏: each playing surface seen from the stool, in the camera's coordinates as tangents (x right, y down): its rim
  // and the point its name sits on. Cached with the scene.
  function seatFrame() {
    if (K.seatFrame) return K.seatFrame;
    const T = K.THREE, pos = new T.Vector3().fromArray(SEAT.eye), target = new T.Vector3().fromArray(SEAT.look);
    const view = new T.Matrix4().lookAt(pos, target, new T.Vector3(0, 1, 0)).setPosition(pos).invert();
    const tan = (v) => { const q = v.clone().applyMatrix4(view); return [q.x / -q.z, q.y / q.z]; };
    const pads = Object.values(K.pads).map((p) => {
      const rim = padRim(p);
      return { id: p.id, rim: rim.map(tan), mid: tan(p.anchor.clone().addScaledVector(p.normal, 0.012)) };
    });
    K.seatFrame = { pos, target, pads };
    return K.seatFrame;
  }

  // Sixteen points round a pad's playing surface, in the world (cached on the pad).
  function padRim(p) {
    if (p.rim) return p.rim;
    const T = K.THREE, up = Math.abs(p.normal.y) < 0.9 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0);
    const a = new T.Vector3().crossVectors(up, p.normal).normalize(), b = new T.Vector3().crossVectors(p.normal, a);
    p.rim = Array.from({ length: 16 }, (_, i) => {
      const t = i / 16 * Math.PI * 2;
      return p.anchor.clone().addScaledVector(a, Math.cos(t) * p.radius).addScaledVector(b, Math.sin(t) * p.radius);
    });
    return p.rim;
  }

  // 手机横屏: the shot from the stool for a stage of width × height. The camera stays put; its zoom and view offset are the
  // largest that keep every rim and every name on the screen, the rims and names out from under the buttons along the
  // top, and the names off the status line.
  function seatPose(width, height) {
    const { pos, target, pads } = seatFrame();
    const stage = free.root.parentElement, origin = free.root.getBoundingClientRect();
    const boxes = (selector) => [...stage.querySelectorAll(selector)].filter((el) => el.offsetWidth).map((el) => {
      const r = el.getBoundingClientRect();
      return { l: r.left - origin.left - 4, r: r.right - origin.left + 4, t: r.top - origin.top - 4, b: r.bottom - origin.top + 4 };
    });
    const above = boxes('.free-stage-bar :is(.free-back,.mode-switch,.free-stage-actions)'), below = boxes('.free-stage-hit');
    const sizes = free.buttons.map((b) => [b.offsetWidth, b.offsetHeight]);
    const hw = Math.max(20, ...sizes.map((s) => s[0])) / 2 + 2, hh = Math.max(12, ...sizes.map((s) => s[1])) / 2 + 2;
    const edge = 6;
    // Every point that has to fit: its tangents (u, v), half its size (w, h) and the pixels its centre may take.
    const pts = [];
    for (const p of pads) {
      for (const [u, v] of p.rim) pts.push({ u, v, w: 0, h: 0, rim: true });
      pts.push({ u: p.mid[0], v: p.mid[1], w: hw, h: hh, rim: false });
    }
    for (const q of pts) Object.assign(q, { x0: q.w + edge, x1: width - q.w - edge, y0: q.h + edge, y1: height - q.h - edge });
    // The largest scale (pixels per tangent) that fits along one axis, and where the centre goes at that scale.
    const scale = (t, lo, hi) => {
      let F = Infinity;
      for (const a of pts) for (const b of pts) if (b[t] > a[t] + 1e-6) F = Math.min(F, (b[hi] - a[lo]) / (b[t] - a[t]));
      return F;
    };
    const centre = (t, lo, hi, F) => {
      let from = -Infinity, to = Infinity;
      for (const q of pts) { from = Math.max(from, q[lo] - F * q[t]); to = Math.min(to, q[hi] - F * q[t]); }
      return (from + to) / 2;
    };
    let F = 0, cx = 0, cy = 0;
    // A rim or a name that lands under a button goes below it, a name on the status line above it: fit again.
    for (let pass = 0; pass < 6; pass += 1) {
      F = Math.min(scale('u', 'x0', 'x1'), scale('v', 'y0', 'y1'));
      cx = centre('u', 'x0', 'x1', F); cy = centre('v', 'y0', 'y1', F);
      let moved = false;
      for (const q of pts) {
        const x = cx + F * q.u, y = cy + F * q.v;
        for (const b of above) {
          if (x + q.w > b.l && x - q.w < b.r && y - q.h < b.b && q.y0 < b.b + q.h) { q.y0 = b.b + q.h; moved = true; }
        }
        if (!q.rim) for (const b of below) {
          if (x + q.w > b.l && x - q.w < b.r && y + q.h > b.t && q.y1 > b.t - q.h) { q.y1 = b.t - q.h; moved = true; }
        }
      }
      if (!moved) break;
    }
    const fov = 360 / Math.PI * Math.atan(height / 2 / F);
    const reach = pos.distanceTo(target);
    return {
      pos: pos.clone(), target: target.clone(), fov,
      offsetX: width / 2 - cx, offsetY: height / 2 - cy,
      fogNear: reach + 0.8, fogFar: reach + 5,   // the floor is gone into the backdrop long before its edge
    };
  }

  // 手机横屏: the way in. The camera comes round the kit from the floor tom's side, higher and further out, and settles
  // on the stool, fast at first and gently at the end. k: 0 the start, 1 the stool.
  function seatIntroPose(to, k) {
    const T = K.THREE, hub = new T.Vector3().fromArray(SEAT.hub), s = Math.pow(1 - k, 3);
    const rel = to.pos.clone().sub(hub), r = rel.length() * (1 + 0.6 * s);
    const az = Math.atan2(rel.x, rel.z) + 1.75 * s, el = Math.asin(rel.y / rel.length()) + 0.38 * s;
    const pos = hub.clone().add(new T.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(r));
    const far = r - rel.length();
    return {
      pos, target: hub.clone().lerp(to.target, 1 - s), fov: to.fov + 8 * s,
      offsetX: to.offsetX * (1 - s), offsetY: to.offsetY * (1 - s),
      fogNear: to.fogNear + far, fogFar: to.fogFar + far,
    };
  }

  // Less motion (prefers-reduced-motion): the kit only fades in where it stays. The fade is drawn here, as the page's
  // style sheets turn every CSS animation off then.
  // held: behind the bars of a mode switch the kit waits, whole, on the first frame of the way in; the bars uncover it
  // and reveal() starts the way in (no fade: at: Infinity keeps k at 0).
  function startSeatIntro(to) {
    free.introDue = false;
    const still = reduced.matches, held = free.hold && !still;
    free.intro = { at: held ? Infinity : performance.now(), ms: still ? 320 : 1450, to, still, held, fade: !held };
    free.root.style.transition = 'none';
    free.root.style.opacity = held ? '' : '0';
    if (!still) free.root.classList.add('seat-intro');
    applyPose(still ? to : seatIntroPose(to, 0));
  }

  // 手机横屏: the bars of a mode switch go (app.js): the way in round the kit starts now, or as soon as the kit is drawn
  function revealFree() {
    free.hold = false;
    const f = free.intro;
    if (!f || !f.held || !free.root) return;
    f.held = false;
    f.at = performance.now();
    if (!free.raf) free.raf = requestAnimationFrame(drawFreeScene);
  }

  function stepSeatIntro(now) {
    const f = free.intro;
    if (!f) return;
    const k = clamp((now - f.at) / f.ms, 0, 1);
    if (f.fade) free.root.style.opacity = String(clamp((now - f.at) / (f.still ? f.ms : 260), 0, 1));
    if (!f.still) applyPose(seatIntroPose(f.to, k));
    // the names come in as the camera settles
    if (k > 0.78) free.root.classList.remove('seat-intro');
    if (k < 1) return;
    endSeatIntro();
    window.dispatchEvent(new Event('beatlab:free-kit-seated'));   // app.js: the drums of a switch answer now
  }

  function endSeatIntro() {
    const f = free.intro;
    free.intro = null;
    if (!f || !free.root) return;
    free.root.classList.remove('seat-intro');
    free.root.style.opacity = free.root.style.transition = '';
    if (K && !G.open && free.width) applyPose(f.to);
  }

  // The same description of wherever the camera is now (the guide's view offset frames the kit beside its mat).
  function currentPose() {
    const view = K.camera.view?.enabled ? K.camera.view : { offsetX: 0, offsetY: 0 };
    return {
      pos: K.camera.position.clone(), target: K.controls.target.clone(), fov: K.camera.fov,
      offsetX: view.offsetX, offsetY: view.offsetY, fogNear: K.scene.fog.near, fogFar: K.scene.fog.far,
    };
  }

  // k: 0 is pose a, 1 is pose b.
  function applyPose(a, b = a, k = 1) {
    const mix = (x, y) => x + (y - x) * k;
    K.controls.target.lerpVectors(a.target, b.target, k);
    K.camera.position.lerpVectors(a.pos, b.pos, k);
    K.camera.lookAt(K.controls.target);
    K.camera.fov = mix(a.fov, b.fov);
    K.camera.setViewOffset(free.width, free.height, mix(a.offsetX, b.offsetX), mix(a.offsetY, b.offsetY), free.width, free.height);
    K.camera.updateMatrixWorld();
    K.scene.fog.near = mix(a.fogNear, b.fogNear);
    K.scene.fog.far = mix(a.fogFar, b.fogFar);
  }

  // After 开始演奏 the camera flies on from the guide's last shot to the free page's (see close()).
  function stepFreeFlight(now) {
    const f = free.flight;
    if (!f) return;
    if (!f.to) { endFreeFlight(); return; }   // no stage to fly to: leave the camera where the guide left it
    const k = clamp((now - f.at) / f.ms, 0, 1);
    applyPose(f.from, f.to, ease(k));
    if (k >= 1) endFreeFlight();
  }

  // from: the guide's last shot. Where it lands is set once the free stage has its size (sizeFreeCanvas).
  function startFreeFlight(from) {
    endFreeFlight();
    free.flight = { at: performance.now(), ms: dur(1400), from, to: null };
    free.root.parentElement.classList.add('from-guide');
    // Also ends a flight that never got a frame (a stage with no size yet).
    free.fadeTimer = setTimeout(endFreeFlight, free.flight.ms + 500);
  }

  function endFreeFlight() {
    const flew = !!free.flight;
    free.flight = null;
    clearTimeout(free.fadeTimer);
    free.root?.parentElement?.classList.remove('from-guide');
    if (flew && K && free.root && !G.open) freeLook();
  }

  function sizeFreeCanvas() {
    if (!free.root || G.open || !K || !K.ready) return;
    const width = free.root.clientWidth, height = free.root.clientHeight;
    if (!width || !height || (free.width === width && free.height === height)) return;
    const first = !free.width;
    free.width = width; free.height = height;
    K.renderer.setSize(width, height, false);
    K.camera.aspect = width / height;
    freeLook();
    const pose = freePose(width, height);
    // During the flight from the guide or the way in, a new size only moves where it lands.
    if (free.flight) free.flight.to = pose;
    else if (free.intro && land()) free.intro.to = pose;
    else {
      endSeatIntro();
      applyPose(pose);
      if (first && free.introDue && land()) startSeatIntro(pose);
    }
    free.introDue = false;
    cancelAnimationFrame(free.raf);
    drawFreeScene(performance.now());
  }

  function activateFreeCanvas() {
    if (!free.root || G.open) return;
    if (K === false) { freeFallback(); return; }
    if (G.canvas.parentElement !== free.root) free.root.appendChild(G.canvas);
    if (!K) {
      // 手机横屏 keeps the flat pads hidden while the kit loads, unless that takes long
      if (land()) {
        const root = free.root;
        free.status.textContent = '3D 鼓组加载中…';
        setTimeout(() => { if (free.root === root && !G.open && !root.classList.contains('has3d')) root.classList.add('no3d'); }, 6000);
      }
      start3D();
      return;
    }
    if (!K.ready) { freeFallback(); return; }
    K.move = null;
    K.controls.enabled = false;
    free.status.textContent = '';
    free.root.classList.remove('no3d');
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
    // 手机横屏: a tap just off a drum or a cymbal still plays the one it was meant for
    const pad = hit ? hit.object.userData.pad : land() ? nearestPad(event.clientX - rect.left, event.clientY - rect.top) : null;
    if (pad) {
      event.preventDefault();
      free.onStrike(pad, event);
    }
  }

  // The pad whose rim is nearest to (x, y) on the canvas, within a fingertip; null if none is that close.
  function nearestPad(x, y) {
    let best = null, gap = 28;
    const v = new K.THREE.Vector3();
    for (const id in K.pads) {
      for (const point of padRim(K.pads[id])) {
        v.copy(point).project(K.camera);
        const d = Math.hypot((v.x + 1) / 2 * free.width - x, (1 - v.y) / 2 * free.height - y);
        if (v.z < 1 && d < gap) { gap = d; best = id; }
      }
    }
    return best;
  }

  // opts.hold (手机横屏, a mode switch of app.js): the kit comes up behind the stage's colour bars and its way in waits
  // there until reveal(); opts.drawn() is told once its first frame is on screen.
  function mountFree(root, onStrike, opts = {}) {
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
    free.introDue = land();   // 手机横屏: the way in round the kit, once it is drawn
    free.hold = !!opts.hold;
    free.drawn = opts.drawn || null;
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
    endFreeFlight();
    endSeatIntro();
    free.introDue = free.hold = false;
    free.drawn = null;
    free.root.classList.remove('no3d');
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

  // 手机横屏: the Android back key (mobile-host.js asks BeatPhoneUI.back() before it leaves the page) first closes what
  // lies over free play, as its ✕ does: 鼓位引导, 琴键引导 or 演奏设置; then it leaves the page as the ← in the corner
  // does (the host's own way out looks for 返回曲库 and closes the app without it). Whatever back() handles stays first.
  function freeBack() {
    if (!window.BeatPhoneUI.on() || window.BeatLab?.getState?.().page !== 'free') return false;
    if (G.open && !playing()) { close(); return true; }
    if (window.BeatPianoGuide?.isOpen) { window.BeatPianoGuide.close('close'); return true; }
    const shut = document.querySelector('#free-stage-panel:not([hidden]) [data-action="close-free-controls"]') || document.querySelector('.free-stage-bar .free-back');
    if (shut?.dataset.nav) shut.dataset.nav = 'library';   // 返回钢琴 of a switch made upright: page 'piano' is the desktop one
    shut?.click();
    return !!shut;
  }
  const phoneBack = window.BeatPhoneUI?.back;
  if (typeof phoneBack === 'function') window.BeatPhoneUI.back = function () { return phoneBack.apply(this, arguments) || freeBack(); };

  // ==================== the loop ====================

  function resize() {
    if (!G.root) return;
    G.chips.forEach((c) => { c.pw = 0; });
    placeCard(G.step || 1, true);
    if (G.lane) { sizeRoad(); G.lane.geo = roadGeometry(); placeJudge(); }
    if (K && K.renderer) {
      K.renderer.setSize(innerWidth, innerHeight, false);
      K.camera.aspect = innerWidth / innerHeight;
      K.camera.updateProjectionMatrix();
    }
    // The kit is framed in the room the mat and the words leave (cameraPlace), which changes with the screen.
    if (G.step && G.step < 4) moveCamera(G.step, true);
  }

  function frame(now) {
    if (!G.open) return;
    G.raf = requestAnimationFrame(frame);
    tickClock(now);
    if (K && K.ready) {
      K.controls.update();
      stepCameraMove(clock());
      update3D(now);
      K.renderer.render(K.scene, K.camera);
    }
    updateChips(clock());
    if (playing()) drawRoad(now);
  }

  // ==================== open / close ====================

  function open() {
    if (G.open) return;
    build();
    setMode(null);
    start();
  }

  // opts as in the header: the same overlay as the 演奏指导 of a drum play-along.
  function openPlay(opts) {
    if (G.open || !opts) return false;
    build();
    setMode(opts);
    start();
    return true;
  }

  // The free page's guide (opts null) or the play-along's; the parts that differ between them.
  function setMode(opts) {
    G.mode = opts ? 'play' : 'free';
    G.play = opts ? { opts: { mode: 'start', velocity: 0.75, ...opts }, song: '' } : null;
    const review = !!opts && G.play.opts.mode === 'review', learn = !!opts && G.play.opts.mode === 'learn';
    if (opts && !learn) {
      const item = G.play.opts.item || {}, title = `《${item.title || ''}》${G.play.opts.setting ? ' · ' + G.play.opts.setting : ''}`;
      G.play.song = review ? `${title} 已暂停，回去后点「继续演奏」接着来。` : `即将演奏 ${title}`;
    }
    G.brand.textContent = opts ? '演奏指导' : '鼓位引导';
    G.steps[3].hidden = !opts;
    G.skip.textContent = opts ? '跳过指导' : '跳过引导';
    G.skip.hidden = review || learn;
    G.closeEl.setAttribute('aria-label', opts ? '关闭演奏指导' : '关闭引导');
    G.root.classList.toggle('play', !!opts);
  }

  function start() {
    G.open = true;
    borrowGuideCanvas();
    G.opener = document.activeElement;
    document.body.classList.add('guide-open');
    G.root.hidden = false;
    G.root.classList.remove('shown', 'handoff');
    requestAnimationFrame(() => { if (G.open) G.root.classList.add('shown'); });
    G.root.classList.toggle('has3d', !!(K && K.ready));
    note(noteText);
    resize();
    G.last = 0;
    setStep(1, true);
    if (!K) start3D();
    G.raf = requestAnimationFrame(frame);
    G.next.focus({ preventScroll: true });
  }

  function close(reason = 'skip') {
    if (!G.open) return;
    const play = G.play;
    // 开始演奏 does not cut to the free page: the kit stays on screen and the camera flies on from the guide's shot
    // to the free page's, while the guide's mat, words and buttons fade around it (guide.css .handoff, .from-guide).
    const flyFrom = !play && reason === 'complete' && K && K.ready && free.root ? currentPose() : null;
    G.open = false;
    G.step = 0;
    G.lane = null;
    clearHighlights();
    cancelAnimationFrame(G.raf);
    G.root.classList.toggle('handoff', !!flyFrom);
    G.root.classList.remove('shown');
    document.body.classList.remove('guide-open');
    const root = G.root;
    setTimeout(() => { if (!G.open) root.hidden = true; }, 400);
    if (reason !== 'leave') {
      const opener = G.opener && G.opener !== document.body && G.opener.isConnected && G.opener.getClientRects().length
        ? G.opener : play ? null : document.querySelector('[data-action="guide"]');
      opener?.focus({ preventScroll: true });
    }
    G.opener = null;
    G.mode = 'free';
    G.play = null;
    if (flyFrom) startFreeFlight(flyFrom);
    activateFreeCanvas();
    releaseSceneWhenUnused();
    // The play-along decides what its closing means; the free page hears of its own guide only.
    if (play) play.opts.onClose?.(reason);
    else window.dispatchEvent(new CustomEvent('beatlab:guide-closed', { detail: { reason } }));
  }

  // ==================== keys ====================

  window.addEventListener('keydown', (event) => {
    if (!G.open) return;
    // In play mode nothing typed reaches the page underneath: Space there would pause or resume the game.
    if (playing()) event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close(playing() ? 'close' : undefined);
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
      strike(pad, event.shiftKey ? 1 : 0.9, { fromInput: true, at: event.timeStamp, anyStep: true });
    }
  }, true);

  // show(pad): a hit that has already been heard (the sensor drum, through app.js) lights its piece
  // and its name without a second sound.
  function show(id) {
    const pad = PADS.find((p) => p.id === id);
    if (!G.open || playing() || !pad || !canAudition()) return;
    if (K && K.pads[pad.id]) spot(pad.id, 0.85, performance.now());
    flashChip(pad);
  }

  // hit(pad, velocity, at, silent): a hit of the sensor drum in play mode; `at` on the performance.now() clock.
  function hitPlay(id, velocity, at, silent) {
    const pad = PADS.find((p) => p.id === id);
    if (!G.open || !playing() || !pad) return;
    strike(pad, Number.isFinite(velocity) ? velocity : G.play.opts.velocity, { at, silent: silent === true, anyStep: true });
  }

  window.BeatGuide = {
    open, close, show,
    // play mode (演奏指导 of a drum play-along): see the header
    openPlay, hit: hitPlay,
    closePlay: (reason = 'close') => { if (G.open && playing()) close(reason); },
    // isOpen is the free page's guide alone, as app.js expects; playOpen the play-along's
    get isOpen() { return G.open && !playing(); },
    get playOpen() { return G.open && playing(); },
    get step() { return G.step; },
  };
  window.BeatFreeKit = { mount: mountFree, unmount: unmountFree, show: showFreeHit, reveal: revealFree };
  window.dispatchEvent(new Event('beatlab:free-kit-ready'));
})();
