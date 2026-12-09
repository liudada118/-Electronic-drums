/* JQTempo · 3D 钢琴 (the free page's piano mode)

   window.BeatPianoKit.mount(root, onStrike) puts a 3D keyboard of the mat's eight keys behind the eight
   buttons in `root` (button[data-pad], ids from BeatPiano.KEYS); a tap on a key calls onStrike(id, event).
   show(id, velocity) plays a key's light: the key goes down, a beam of its colour rises, notes float up,
   its LED on the back panel and its glow on the floor light. mount() also plays the entrance: the keys rise
   one after another while the camera comes in. mount(root, onStrike, {handoff: true}) moves a keyboard that is on
   screen in another root over as it is (the 琴键引导 and the free page share it): no entrance, the camera glides.
   frameBox(box) frames the keyboard in part of the canvas (the 琴键引导 puts its mat beside it) with the camera,
   without resizing the canvas.

   three.js comes from the import map in index.html, fetched at the first mount. Without it (offline, no
   WebGL) the buttons stay a flat keyboard and nothing else changes. One WebGL context, released shortly
   after unmount (the drum kit of guide.js has its own). Frames are drawn only while something moves. */
(() => {
  'use strict';
  const P = window.BeatPiano;
  if (!P) return;
  const KEYS = P.KEYS;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const ease = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const back = (t) => { t = clamp(t, 0, 1); const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

  // Geometry, in metres: eight white keys along x, the player at +z.
  const PITCH = 0.164, KEY_W = 0.152, KEY_L = 0.6, KEY_H = 0.06, KEY_Y = 0.8;
  const keyX = (i) => (i - 3.5) * PITCH;
  const BLACK_AFTER = [0, 1, 3, 4, 5];

  const S = {
    root: null, onStrike: null, buttons: [], status: null, resize: null,
    raf: 0, animateUntil: 0, width: 0, height: 0, releaseTimer: 0, canvas: null, introAt: -1e9,
    // frameBox(): the part of the canvas the keyboard is framed in (the 琴键引导 puts its mat beside it), and the
    // box it is moving from. The canvas itself keeps its size: resizing a WebGL canvas blanks it until the next draw.
    box: null, boxFrom: null, boxAt: -1e9, boxMs: 650, lender: null,
  };
  let K = null;          // the scene while it is loaded; false when it cannot be
  let loading = null;

  // ---------- textures drawn on a canvas ----------
  function labelTexture(T, key) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = key.color; g.shadowBlur = 18;
    g.fillStyle = key.color;
    g.font = '800 128px Outfit, "Segoe UI", sans-serif';
    g.fillText(key.num, 128, 104);
    g.shadowBlur = 0;
    g.fillStyle = '#2a2640';
    g.font = '700 58px Outfit, "Segoe UI", sans-serif';
    g.fillText(key.solfa, 128, 206);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
  function glyphTexture(T, glyph) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 16;
    g.font = '100px "Segoe UI Symbol", "Apple Symbols", sans-serif';
    g.fillText(glyph, 64, 70);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  function beamTexture(T) {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 256);
    // brightest a little above the key, fading out at both ends, so the white key under it is not burnt out
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.55, 'rgba(255,255,255,.32)');
    grad.addColorStop(0.86, 'rgba(255,255,255,.75)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
    const t = new T.CanvasTexture(c);
    return t;
  }
  function glowTexture(T) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    return new T.CanvasTexture(c);
  }

  // ---------- the scene ----------
  function build(T, RoundedBox, OrbitControls, RoomEnvironment) {
    const canvas = document.createElement('canvas');
    canvas.className = 'pk-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new T.Scene();
    scene.fog = new T.Fog(0x08060f, 4.5, 11);
    if (RoomEnvironment) {
      try {
        const pmrem = new T.PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        const target = pmrem.fromScene(room, 0.04);
        scene.environment = target.texture;
        scene.environmentIntensity = 0.5;
        scene.userData.environmentTarget = target;
        room.dispose(); pmrem.dispose();
      } catch (_) { /* no reflections */ }
    }
    const camera = new T.PerspectiveCamera(36, 1, 0.05, 40);
    // Only used for its target and damping maths; the player cannot turn the piano.
    const controls = OrbitControls ? new OrbitControls(camera, canvas) : null;
    if (controls) { controls.enabled = false; controls.enableZoom = false; }

    scene.add(new T.HemisphereLight(0x8a90c0, 0x0a0812, 0.7));
    const key = new T.DirectionalLight(0xfff2e6, 2.1);
    key.position.set(1.2, 4.2, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 10 });
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    scene.add(key);
    const fill = new T.DirectionalLight(0xd8d0ff, 0.6);
    fill.position.set(-2, 2, 2.5);
    scene.add(fill);
    for (const [color, x] of [[0x7c5cff, -2.8], [0xff5e9c, 2.8]]) {
      const rim = new T.SpotLight(color, 22, 9, 0.7, 0.85, 1.5);
      rim.position.set(x, 2.8, -2.4);
      rim.target.position.set(0, 0.8, 0);
      scene.add(rim, rim.target);
    }

    // floor, rug and the stage ring
    const floor = new T.Mesh(new T.CircleGeometry(9, 64), new T.MeshStandardMaterial({ color: 0x0d0b16, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const ring = new T.Mesh(new T.RingGeometry(1.32, 1.36, 128),
      new T.MeshBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.32, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    scene.add(ring);
    const ring2 = new T.Mesh(new T.RingGeometry(1.5, 1.51, 128),
      new T.MeshBasicMaterial({ color: 0xff5e9c, transparent: true, opacity: 0.2, depthWrite: false }));
    ring2.rotation.x = -Math.PI / 2;
    ring2.position.y = 0.003;
    scene.add(ring2);

    // the instrument: a lacquered case on two side panels
    const lacquer = new T.MeshPhysicalMaterial({ color: 0x0c0b14, metalness: 0.2, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06 });
    const trim = new T.MeshStandardMaterial({ color: 0xcfd3e6, metalness: 0.95, roughness: 0.25 });
    const box = (w, h, d, x, y, z, material, radius = 0.012) => {
      const geo = RoundedBox ? new RoundedBox(w, h, d, 3, radius) : new T.BoxGeometry(w, h, d);
      const mesh = new T.Mesh(geo, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    };
    const body = new T.Group();
    const width = 8 * PITCH + 0.2;
    body.add(box(width, 0.1, 0.84, 0, KEY_Y - 0.075, -0.07, lacquer, 0.02));
    for (const s of [-1, 1]) {
      body.add(box(0.07, 0.11, 0.84, s * (width / 2 - 0.035), KEY_Y + 0.012, -0.07, lacquer, 0.02));
      body.add(box(0.045, KEY_Y - 0.12, 0.46, s * (width / 2 - 0.09), (KEY_Y - 0.12) / 2, -0.12, lacquer, 0.015));
    }
    body.add(box(width - 0.16, 0.035, 0.035, 0, 0.16, -0.12, trim, 0.008));
    // back panel with the LED row
    body.add(box(width, 0.2, 0.12, 0, KEY_Y + 0.04, -0.43, lacquer, 0.02));
    const chrome = box(width - 0.04, 0.008, 0.01, 0, KEY_Y - 0.026, 0.355, trim, 0.003);
    body.add(chrome);
    scene.add(body);

    const leds = [], keys = [], glows = [], beams = [];
    const glowTex = glowTexture(T), beamTex = beamTexture(T);
    const blackMat = new T.MeshPhysicalMaterial({ color: 0x0a0910, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
    const whiteGeo = RoundedBox ? new RoundedBox(KEY_W, KEY_H, KEY_L, 3, 0.012) : new T.BoxGeometry(KEY_W, KEY_H, KEY_L);
    const surfaces = [];
    KEYS.forEach((k, i) => {
      const color = new T.Color(k.color);
      // The pivot sits at the back edge, so a press tips the front down as on a real key.
      const pivot = new T.Group();
      pivot.position.set(keyX(i), KEY_Y, -0.3 - 0.07);
      const material = new T.MeshPhysicalMaterial({ color: 0xf7f4ee, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15, emissive: color, emissiveIntensity: 0 });
      const mesh = new T.Mesh(whiteGeo, material);
      mesh.position.set(0, 0, KEY_L / 2);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.key = k.id;
      pivot.add(mesh);
      // the colour strip on the front face and the printed number
      const strip = new T.Mesh(new T.PlaneGeometry(KEY_W * 0.84, 0.014), new T.MeshBasicMaterial({ color, toneMapped: false }));
      strip.position.set(0, -0.004, KEY_L + 0.0005);
      strip.userData.key = k.id;
      pivot.add(strip);
      const label = new T.Mesh(new T.PlaneGeometry(0.13, 0.13), new T.MeshBasicMaterial({ map: labelTexture(T, k), transparent: true, depthWrite: false }));
      label.rotation.x = -Math.PI / 2;
      label.position.set(0, KEY_H / 2 + 0.0015, KEY_L - 0.1);
      label.userData.key = k.id;
      pivot.add(label);
      scene.add(pivot);
      surfaces.push(mesh, label, strip);

      const led = new T.Mesh(new T.BoxGeometry(KEY_W * 0.7, 0.016, 0.01), new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, toneMapped: false }));
      led.position.set(keyX(i), KEY_Y + 0.09, -0.366);
      scene.add(led);
      leds.push(led);

      const glow = new T.Mesh(new T.PlaneGeometry(0.62, 0.62), new T.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity: 0.12, blending: T.AdditiveBlending, depthWrite: false }));
      glow.rotation.x = -Math.PI / 2;
      glow.position.set(keyX(i) * 1.15, 0.006, 0.05);
      scene.add(glow);
      glows.push(glow);

      const beam = new T.Mesh(new T.CylinderGeometry(0.055, 0.075, 1, 24, 1, true), new T.MeshBasicMaterial({ map: beamTex, color, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      beam.visible = false;
      scene.add(beam);
      beams.push(beam);

      keys.push({ id: k.id, index: i, pivot, material, color, hitAt: -1e9, hitV: 0,
        front: new T.Vector3(keyX(i), KEY_Y - 0.08, 0.39), top: new T.Vector3(keyX(i), KEY_Y + 0.02, -0.07) });
    });
    BLACK_AFTER.forEach((i) => {
      const geo = RoundedBox ? new RoundedBox(0.092, 0.06, 0.36, 3, 0.01) : new T.BoxGeometry(0.092, 0.06, 0.36);
      const mesh = new T.Mesh(geo, blackMat);
      mesh.position.set(keyX(i) + PITCH / 2, KEY_Y + 0.035, -0.37 + 0.18);
      mesh.castShadow = true;
      scene.add(mesh);
    });

    // floating notes: a fixed pool of sprites, and a pool of flash lights (adding lights rebuilds shaders)
    const glyphs = ['♪', '♫', '♬', '♩'].map((g) => glyphTexture(T, g));
    const notes = Array.from({ length: 30 }, (_, n) => {
      const sprite = new T.Sprite(new T.SpriteMaterial({ map: glyphs[n % glyphs.length], transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending }));
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, start: -1e9, x: 0, y: 0, z: 0, vx: 0, vy: 0, sway: 0, life: 1 };
    });
    const flashes = Array.from({ length: 2 }, () => {
      const light = new T.PointLight(0xffffff, 0, 1.2, 2);
      scene.add(light);
      return { light, start: -1e9, peak: 0 };
    });

    K = { THREE: T, renderer, scene, camera, controls, canvas, keys, leds, glows, beams, notes, flashes, surfaces,
      ray: new T.Raycaster(), points: {}, tops: {}, ready: true, view: null };
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      if (!K) return;
      K.ready = false;
      S.root?.classList.remove('has3d');
      if (S.status) S.status.textContent = '3D 钢琴暂时不可用，可以继续用下方八个琴键演奏。';
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (!K) return;
      K.ready = true;
      S.width = 0;
      activate();
    });
  }

  async function load() {
    if (S.status) S.status.textContent = '3D 钢琴加载中…';
    let T, RoundedBox = null, OrbitControls = null, RoomEnvironment = null;
    try { T = await import('three'); } catch (_) {
      K = false;
      if (S.status) S.status.textContent = '3D 钢琴没有加载出来（需要联网），可以用下方八个琴键演奏。';
      return;
    }
    try { ({ RoundedBoxGeometry: RoundedBox } = await import('three/addons/geometries/RoundedBoxGeometry.js')); } catch (_) { RoundedBox = null; }
    try { ({ OrbitControls } = await import('three/addons/controls/OrbitControls.js')); } catch (_) { OrbitControls = null; }
    try { ({ RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js')); } catch (_) { RoomEnvironment = null; }
    try { build(T, RoundedBox, OrbitControls, RoomEnvironment); } catch (_) {
      K = false;
      if (S.status) S.status.textContent = '这台设备没能启动 3D 画面，可以用下方八个琴键演奏。';
      return;
    }
    if (S.root) activate();
    else release();
  }

  // ---------- framing ----------
  // The keyboard fills the width that is free between the bars of the page; a phone held upright looks
  // more from above, so the keys stay large.
  // The whole canvas, kept clear of the page's top bar and of the status line at the bottom.
  function fullBox() {
    const w = S.width, h = S.height;
    const bar = S.root.parentElement?.querySelector('.free-stage-bar');
    return { left: 0, top: 0, width: w, height: h, padTop: Math.min(h / 3, (bar?.offsetHeight || 0) + 4), padBottom: Math.min(h / 4, 64) };
  }

  // The box the keyboard is framed in now: frameBox()'s, eased from the one before.
  function currentBox(now) {
    const to = S.box || fullBox(), from = S.boxFrom || fullBox();
    const k = reduced.matches ? 1 : ease((now - S.boxAt) / S.boxMs);
    if (k >= 1) return to;
    const out = {};
    for (const key of ['left', 'top', 'width', 'height', 'padTop', 'padBottom']) out[key] = from[key] + (to[key] - from[key]) * k;
    return out;
  }

  function frame(now = performance.now()) {
    const T = K.THREE, w = S.width, h = S.height;
    const portrait = w < h;   // the screen, not the box: a phone keeps looking from above, without a jump
    const b = currentBox(now), bw = Math.max(1, b.width), bh = Math.max(1, b.height), top = b.padTop, bottom = b.padBottom;
    K.camera.aspect = bw / bh;
    K.camera.fov = portrait ? 44 : 34;
    const dir = (portrait ? new T.Vector3(0, 1.35, 1) : new T.Vector3(0, 0.78, 1)).normalize();
    const target = new T.Vector3(0, KEY_Y - 0.02, portrait ? -0.04 : -0.02);
    const half = (8 * PITCH + 0.36) / 2;                       // the case and a little room on both sides
    const tanX = Math.tan(K.camera.fov * Math.PI / 360) * K.camera.aspect * (bw - 24) / bw;
    const tanY = Math.tan(K.camera.fov * Math.PI / 360) * (bh - top - bottom) / bh;
    const distance = Math.max(half / tanX + 0.45, 0.42 / tanY + 0.3, 1.6);
    K.view = { target, dir, distance };
    K.scene.fog.near = distance + 1;
    K.scene.fog.far = distance + 8;
    // The camera frames the keyboard as if the canvas were the box, and draws the whole canvas around it.
    K.camera.setViewOffset(bw, bh, -b.left, -b.top + (bottom - top) / 2, w, h);
    place(now);
  }

  // The entrance: the camera comes down from higher and further away while the keys rise.
  function place(now) {
    if (!K.view) return;
    const { target, dir, distance } = K.view;
    const k = reduced.matches ? 1 : ease((now - S.introAt) / 1500);
    const lift = (1 - k) * 0.9, far = 1 + (1 - k) * 0.7, turn = (1 - k) * 0.55;
    const d = dir.clone().applyAxisAngle(new K.THREE.Vector3(0, 1, 0), turn);
    K.camera.position.copy(target).addScaledVector(d, distance * far);
    K.camera.position.y += lift;
    K.camera.lookAt(target);
    K.camera.updateProjectionMatrix();
    K.camera.updateMatrixWorld();
  }

  function size() {
    if (!S.root || !K || !K.ready) return;
    const w = S.root.clientWidth, h = S.root.clientHeight;
    if (!w || !h || (w === S.width && h === S.height)) return;
    S.width = w; S.height = h;
    K.renderer.setSize(w, h, false);
    frame();
    cancelAnimationFrame(S.raf);   // setSize clears the canvas: repaint before the browser shows it
    draw(performance.now());
    kick(200);
  }

  // from: where the keyboard was on screen before a handoff, in this root's pixels ({left, top, width, height, padTop,
  // padBottom}). The scene goes on from there: no entrance, the camera glides from that box to this root's.
  function activate(from = null) {
    if (!S.root) return;
    if (K === false) return;
    if (!K) { if (!loading) loading = load().finally(() => { loading = null; }); return; }
    if (!K.ready) return;
    if (K.canvas.parentElement !== S.root) S.root.prepend(K.canvas);
    S.status.textContent = '';
    S.root.classList.add('has3d');
    S.root.classList.toggle('handoff', !!from);   // piano.css: no fade-in for a canvas that was on screen already
    S.width = 0;
    if (from) {
      S.box = null;
      S.boxFrom = from;
      S.boxAt = performance.now();
      S.boxMs = 900;
    } else intro();
    size();
  }

  // ---------- animation ----------
  function kick(ms) {
    S.animateUntil = Math.max(S.animateUntil, performance.now() + ms);
    if (!S.raf) S.raf = requestAnimationFrame(draw);
  }

  function intro() {
    S.introAt = performance.now();
    kick(reduced.matches ? 120 : 2100);
  }

  function update(now) {
    const t = now - S.introAt;
    K.keys.forEach((k, i) => {
      // entrance: each key comes up from below with a little overshoot and a flash of its colour
      const rise = reduced.matches ? 1 : back((t - 240 - i * 75) / 520);
      const e = now - k.hitAt;
      const press = e < 600 ? k.hitV * (e < 45 ? e / 45 : Math.exp(-(e - 45) / 110)) : 0;
      k.pivot.position.y = KEY_Y - (1 - rise) * 0.28;
      k.pivot.rotation.x = 0.075 * press;
      const flash = reduced.matches ? 0 : clamp(1 - Math.abs(t - 600 - i * 75) / 260, 0, 1) * 0.6;
      const glow = e < 1500 ? k.hitV * Math.exp(-e / 300) : 0;
      k.material.emissiveIntensity = Math.max(glow * 0.9, flash);
      K.leds[i].material.opacity = 0.35 + 0.65 * Math.max(glow, flash);
      K.leds[i].scale.y = 1 + 1.6 * glow;
      K.glows[i].material.opacity = 0.12 + 0.75 * Math.max(glow, flash * 0.6);
      K.glows[i].scale.setScalar(1 + 0.5 * glow);
      const beam = K.beams[i];
      const b = (now - k.hitAt) / 900;
      if (b >= 0 && b < 1) {
        const height = 0.25 + 1.6 * ease(b * 1.6);
        beam.visible = true;
        beam.scale.set(1 + 0.4 * b, height, 1 + 0.4 * b);
        beam.position.set(keyX(i), KEY_Y + 0.07 + height / 2, 0.04);
        beam.material.opacity = (1 - b) * (0.25 + 0.4 * k.hitV);
      } else beam.visible = false;
      // the button under the key follows it on screen
      const v = k.front.clone().project(K.camera);
      K.points[k.id] = { x: (v.x + 1) / 2 * S.width, y: (1 - v.y) / 2 * S.height };
      const tv = k.top.clone().project(K.camera);
      K.tops[k.id] = { x: (tv.x + 1) / 2 * S.width, y: (1 - tv.y) / 2 * S.height, ok: tv.z < 1 };
    });
    for (const n of K.notes) {
      if (!n.sprite.visible) continue;
      const a = (now - n.start) / 1000 / n.life;
      if (a >= 1) { n.sprite.visible = false; continue; }
      const s = (now - n.start) / 1000;
      n.sprite.position.set(n.x + n.vx * s + Math.sin(s * 5 + n.sway) * 0.035, n.y + n.vy * s - 0.12 * s * s, n.z);
      n.sprite.scale.setScalar(0.05 + 0.07 * ease(a * 3));
      n.sprite.material.opacity = (a < 0.15 ? a / 0.15 : 1 - (a - 0.15) / 0.85) * 0.95;
      n.sprite.material.rotation = Math.sin(s * 3 + n.sway) * 0.3;
    }
    for (const f of K.flashes) {
      const e = now - f.start;
      f.light.intensity = e < 700 ? f.peak * Math.exp(-e / 140) : 0;
    }
  }

  function draw(now) {
    S.raf = 0;
    if (!S.root || !K || !K.ready || !S.width) return;
    if (now < S.boxAt + S.boxMs) frame(now);
    else if (now - S.introAt < 1600) place(now);
    update(now);
    K.renderer.render(K.scene, K.camera);
    for (const button of S.buttons) {
      const p = K.points[button.dataset.pad];
      if (!p) continue;
      button.style.setProperty('--x', Math.round(p.x) + 'px');
      button.style.setProperty('--y', Math.round(p.y) + 'px');
    }
    if (now < S.animateUntil) S.raf = requestAnimationFrame(draw);
  }

  function show(id, velocity = 0.8) {
    if (!S.root || !K || !K.ready || !S.width) return;
    const k = K.keys.find((item) => item.id === id);
    if (!k) return;
    const now = performance.now();
    const v = clamp(Number(velocity) || 0.8, 0.2, 1);
    k.hitAt = now; k.hitV = v;
    if (!reduced.matches) {
      const count = v > 0.8 ? 3 : 2;
      for (let c = 0; c < count; c += 1) {
        const n = K.notes.reduce((oldest, item) => (item.start < oldest.start ? item : oldest));
        n.start = now + c * 70;
        n.x = keyX(k.index) + (Math.random() - 0.5) * 0.06;
        n.y = KEY_Y + 0.1;
        n.z = 0.05 + Math.random() * 0.1;
        n.vx = (Math.random() - 0.5) * 0.16;
        n.vy = 0.42 + Math.random() * 0.3 + 0.2 * v;
        n.sway = Math.random() * 6;
        n.life = 1.2 + Math.random() * 0.5;
        n.sprite.material.color.copy(k.color);
        n.sprite.visible = true;
        n.sprite.scale.setScalar(0.001);
      }
    }
    const f = K.flashes.reduce((oldest, item) => (item.start < oldest.start ? item : oldest));
    f.start = now; f.peak = 0.04 + 0.12 * v;
    f.light.color.copy(k.color);
    f.light.position.set(keyX(k.index), KEY_Y + 0.45, -0.05);
    kick(1900);
  }

  function strike(event) {
    if (!K || !K.ready || event.target !== K.canvas || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const rect = K.canvas.getBoundingClientRect();
    K.ray.setFromCamera({ x: 2 * (event.clientX - rect.left) / rect.width - 1, y: 1 - 2 * (event.clientY - rect.top) / rect.height }, K.camera);
    const hit = K.ray.intersectObjects(K.surfaces, false)[0];
    if (hit && S.onStrike) { event.preventDefault(); S.onStrike(hit.object.userData.key, event); }
  }

  // opts.handoff: the keyboard is on screen in another root (the free page's stage, or the 琴键引导's) and moves here as
  // it is, one scene: the same canvas, the keys stay up, and the camera glides from where it was drawn to this root's shot.
  // The root it leaves keeps the class .lent until the keyboard comes back, so the page does not show its flat keys.
  function mount(root, onStrike, opts = {}) {
    if (!root) return;
    if (root === S.root) { S.onStrike = onStrike; return; }
    let from = null;
    if (opts.handoff && S.root && K && K.ready && S.width) {
      const a = S.root.getBoundingClientRect(), b = root.getBoundingClientRect();
      if (a.width && a.height && b.width && b.height) {
        from = Object.assign({}, currentBox(performance.now()));
        from.left += a.left - b.left;
        from.top += a.top - b.top;
      }
    }
    const old = S.root, until = from ? S.animateUntil : 0;   // a press or the entrance in progress plays on
    unmount();
    giveBack();
    if (from) { old.classList.add('lent'); S.lender = old; }
    clearTimeout(S.releaseTimer);
    S.root = root;
    S.onStrike = onStrike;
    S.buttons = [...root.querySelectorAll('button[data-pad]')];
    S.status = document.createElement('span');
    S.status.className = 'free-kit-status';
    S.status.setAttribute('role', 'status');
    root.prepend(S.status);
    root.addEventListener('pointerdown', strike);
    S.resize = new ResizeObserver(size);
    S.resize.observe(root);
    activate(from);
    if (from) kick(Math.max(S.boxMs + 80, until - performance.now()));
  }

  function unmount() {
    if (!S.root) return;
    S.resize.disconnect();
    S.root.removeEventListener('pointerdown', strike);
    S.root.classList.remove('has3d', 'handoff');
    S.status.remove();
    if (K && K.canvas.parentElement === S.root) K.canvas.remove();
    S.root = S.status = S.resize = S.onStrike = null;
    S.buttons = [];
    S.width = S.height = S.animateUntil = 0;
    S.box = S.boxFrom = null;
    S.boxAt = -1e9;
    cancelAnimationFrame(S.raf);
    S.raf = 0;
    release();
  }

  // The root that lent the keyboard shows its own buttons again.
  function giveBack() {
    S.lender?.classList.remove('lent');
    S.lender = null;
  }

  // Leaving the page gives the context back; switching straight back reuses it.
  function release() {
    clearTimeout(S.releaseTimer);
    S.releaseTimer = setTimeout(() => {
      if (S.root || !K) return;
      K.scene.userData.environmentTarget?.dispose();
      K.controls?.dispose();
      K.renderer.dispose();
      K.renderer.forceContextLoss();
      K = null;
    }, 1500);
  }

  window.BeatPianoKit = { mount, unmount: () => { unmount(); giveBack(); }, show, intro: () => { if (S.root && K && K.ready) intro(); },
    // for the 琴键引导 (piano-guide.js): where the keys are on screen now, and a nudge to re-project them
    tick: () => kick(80),   // called every frame while the guide is open: draw every frame, the caps follow the keys
    // the root the keyboard is drawn in now (null when it is not mounted)
    get root() { return S.root; },
    // frameBox({left, top, width, height}) in the root's pixels, or null for the whole canvas: where to frame the keyboard
    frameBox: (box) => {
      box = box ? Object.assign({ padTop: 0, padBottom: 0 }, box) : null;
      if (JSON.stringify(box) === JSON.stringify(S.box)) return;   // already going there: let the glide go on
      const now = performance.now();
      const live = !!(S.root && K && K.ready && S.width);
      S.boxFrom = live ? currentBox(now) : null;
      S.box = box;
      S.boxAt = live ? now : -1e9;
      S.boxMs = 650;   // before the scene is up it simply starts there
      if (live) { frame(now); kick(S.boxMs + 80); }
    },
    points: () => (K && K.points) || {},
    tops: () => (K && K.tops) || {},
  };
  window.dispatchEvent(new Event('beatlab:piano-kit-ready'));
})();
