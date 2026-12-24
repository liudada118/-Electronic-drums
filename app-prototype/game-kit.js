/* JQTempo · the game's 3D kit (鼓面改造, 2026-12-22)

   Under the eight lanes of a drum play-along stands a kit, each piece straight under its own lane, so a note falls
   along one straight line onto the piece it asks for. app.js decides the picture: the band under the judging line
   that the kit fills, and for each piece how far down that band its playing surface sits and how wide it is as a
   share of its lane (KIT_SPOTS). This file stands the pieces there in 3D and plays the one that is struck.

   The pieces are the kit of the guide and free play (drum-kit-3d.js), each placed by turning its spot on the screen
   back into the scene: the camera keeps one horizontal angle of view, so every lane is as wide at a piece's distance
   as on the screen, whatever the shape of the stage. A piece's size follows its lane, so nearer and farther pieces look
   alike in size; the nearer ones only cover the farther ones where they meet. The stands come down to a floor just
   under the kick, the toms joined to the kick, as in a real kit.

   A strike lights the piece in its lane's colour for a moment; a cymbal sways a little and settles, a drum shakes a
   little and a faint ripple runs over its head (drum-kit-3d.js strike / animate).

   window.BeatGameKit
     mount(stage)               puts the kit's canvas at the back of the game's stage (fetches three.js the first time)
     layout({w, top, h, lanes}) the kit's picture (stage pixels: its top, a little over the judging line, and its
                                height) and the lanes: [{id, color, x, size, y}] with x the lane's centre in pixels,
                                size the piece's radius in pixels, y its centre as a share of the picture's height
     show(pad, velocity)        a strike: the piece lights in its colour, a cymbal sways, a drum head ripples
     want(ids)                  the pieces the next notes ask for glow faintly (a Set or array of ids)
     unmount()                  takes the canvas away and stops drawing (the scene is kept for the next game)
     ready                      true once a frame of the kit is on screen; until then (and without WebGL) app.js
                                draws its own flat kit */
import { buildKit } from './drum-kit-3d.js?v=20261223.1';   // the same address in guide.js and game-kit.js: one module

// How far each piece stands from the camera (metres), and how far its playing surface turns towards the camera
// (0: level, 1: facing it). The cymbals hang farthest back, the kick and the toms on it in the middle, the hi-hat, the
// snare and the floor tom nearest the player.
const DEPTH = { hat: 2.62, crash: 2.95, snare: 2.55, tomHi: 2.8, kick: 2.86, tomMid: 2.8, tomLo: 2.56, ride: 2.95 };
const TILT = { hat: 0.22, crash: 0.32, snare: 0.26, tomHi: 0.42, kick: 1, tomMid: 0.42, tomLo: 0.2, ride: 0.3 };
// Shell depth of each drum as a share of its radius.
const SHELL = { snare: 0.7, tomHi: 1.15, tomMid: 1.15, tomLo: 1.45, kick: 1.3 };
const FOV_X = 46;                       // the camera's horizontal angle of view, degrees
const EYE = [0, 1.8, 2.6], LOOK = [0, 0.6, 0];

const K = {
  T: null, RoomEnvironment: null, loading: null, failed: false,
  renderer: null, scene: null, camera: null, kit: null, canvas: null,
  stage: null, box: null, raf: 0, dirty: false, animateUntil: 0, want: new Set(), ready: false,
};
const now = () => performance.now();

async function load() {
  if (K.T || K.failed) return;
  if (!K.loading) {
    K.loading = (async () => {
      try { K.T = await import('three'); } catch (_) { K.failed = true; return; }
      try { ({ RoomEnvironment: K.RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js')); } catch (_) { K.RoomEnvironment = null; }
    })();
  }
  await K.loading;
}

function createScene() {
  const T = K.T;
  const canvas = document.createElement('canvas');
  canvas.className = 'kit-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (_) { K.failed = true; return false; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  const scene = new T.Scene();
  let hasEnv = false;
  if (K.RoomEnvironment) {
    try {
      const pmrem = new T.PMREMGenerator(renderer);
      const room = new K.RoomEnvironment();
      scene.environment = pmrem.fromScene(room, 0.04).texture;
      scene.environmentIntensity = 0.65;
      room.dispose();
      pmrem.dispose();
      hasEnv = true;
    } catch (_) { hasEnv = false; }
  }
  scene.add(new T.HemisphereLight(0x8090b0, 0x0a0c12, 0.9));
  const key = new T.DirectionalLight(0xfff1e0, 2.3);
  key.position.set(1.4, 4, 3.4);
  scene.add(key);
  const fill = new T.DirectionalLight(0xc8d0ff, 0.6);
  fill.position.set(-2.5, 2, 2);
  scene.add(fill);
  for (const [color, x] of [[0x6c7cff, -3.2], [0xff6a8a, 3.2]]) {
    const rim = new T.SpotLight(color, 14, 9, 0.8, 0.85, 1.5);
    rim.position.set(x, 2.4, -1.6);
    rim.target.position.set(0, 0.5, 0.6);
    scene.add(rim, rim.target);
  }
  const camera = new T.PerspectiveCamera(30, 2, 0.1, 30);
  camera.position.fromArray(EYE);
  camera.lookAt(new T.Vector3().fromArray(LOOK));
  camera.updateMatrixWorld();
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); K.ready = false; });
  canvas.addEventListener('webglcontextrestored', () => { K.dirty = true; rebuild(); });
  Object.assign(K, { renderer, scene, camera, canvas, hasEnv });
  return true;
}

function disposeKit() {
  if (!K.kit) return;
  K.scene.remove(K.kit.group);
  K.kit.dispose();
  K.kit = null;
}

// Stands every piece at its spot: the ray from the camera through the spot, followed to the piece's distance.
function rebuild() {
  if (!K.renderer || !K.box) return;
  const T = K.T, { w, h, lanes } = K.box;
  if (!(w > 0 && h > 0) || !lanes.length) return;
  const aspect = w / h;
  const tanX = Math.tan((FOV_X * Math.PI) / 360);
  K.camera.aspect = aspect;
  K.camera.fov = (Math.atan(tanX / aspect) * 360) / Math.PI;
  K.camera.updateProjectionMatrix();
  K.camera.updateMatrixWorld();
  K.renderer.setSize(w, h, false);
  const forward = K.camera.getWorldDirection(new T.Vector3());
  const eye = K.camera.position;
  const layout = {};
  for (const lane of lanes) {
    const dist = DEPTH[lane.id] || 2.8;
    const ndc = new T.Vector3((lane.x / w) * 2 - 1, 1 - 2 * lane.y, 0.5).unproject(K.camera);
    const dir = ndc.sub(eye).normalize();
    const pos = eye.clone().addScaledVector(dir, dist / dir.dot(forward));
    // a pixel at this distance, in metres
    const metre = (2 * dist * tanX) / w;
    const radius = lane.size * metre;
    const toEye = eye.clone().sub(pos).normalize();
    const t = TILT[lane.id] ?? 0.5;
    const normal = new T.Vector3(0, 1, 0).multiplyScalar(1 - t).addScaledVector(toEye, t).normalize();
    if (lane.id === 'kick') normal.copy(toEye).setY(toEye.y + 0.12).normalize();
    layout[lane.id] = { pos: pos.toArray(), normal: normal.toArray(), radius, depth: radius * (SHELL[lane.id] || 1) };
  }
  disposeKit();
  K.kit = buildKit(T, { pads: lanes, layout, hasEnv: K.hasEnv, stands: 'game', logoFacing: 'player' });
  K.scene.add(K.kit.group);
  applyWant();
  K.dirty = true;
  loop();
}

function applyWant() {
  if (!K.kit) return;
  for (const id in K.kit.pads) K.kit.pads[id].want = K.want.has(id);
}

function update(t) {
  let busy = K.kit.animate(t);
  for (const id in K.kit.pads) {
    const p = K.kit.pads[id];
    const e = t - p.hitAt;
    // the struck piece lights in its colour and fades; the ones the next notes ask for glow faintly
    const glow = e < 1200 ? p.hitV * Math.exp(-e / 200) : 0;
    if (glow > 0.01) busy = true;
    const rest = p.want ? 0.16 : 0;
    const strength = p.kind === 'cymbal' ? 0.5 : 0.9;
    for (const m of p.mats) { m.emissive.copy(p.color); m.emissiveIntensity = Math.max(rest, glow * strength); }
  }
  return busy;
}

function loop() {
  if (K.raf || !K.canvas || !K.canvas.isConnected) return;
  K.raf = requestAnimationFrame(function frame() {
    K.raf = 0;
    if (!K.kit || !K.canvas.isConnected) return;
    const t = now();
    const busy = update(t);
    if (busy || K.dirty || t < K.animateUntil) {
      K.renderer.render(K.scene, K.camera);
      K.dirty = false;
      if (!K.ready) { K.ready = true; K.stage?.classList.add('kit-ready'); }
    }
    if (busy || t < K.animateUntil) loop();
  });
}

function placeCanvas() {
  if (!K.canvas || !K.box) return;
  const style = K.canvas.style;
  style.top = `${K.box.top}px`;
  style.height = `${K.box.h}px`;
  style.width = `${K.box.w}px`;
}

window.BeatGameKit = {
  get ready() { return K.ready && !!K.canvas && K.canvas.isConnected; },
  async mount(stage) {
    K.stage = stage;
    await load();
    if (K.failed || K.stage !== stage || !stage.isConnected) return;
    if (!K.renderer && !createScene()) return;
    stage.prepend(K.canvas);
    placeCanvas();
    if (K.kit) { K.dirty = true; loop(); }
    else rebuild();
  },
  layout(box) {
    const same = K.box && K.box.w === box.w && K.box.h === box.h && K.box.top === box.top &&
      K.box.lanes.length === box.lanes.length && K.box.lanes.every((lane, i) => {
        const next = box.lanes[i];
        return lane.id === next.id && Math.abs(lane.x - next.x) < 0.5 && Math.abs(lane.size - next.size) < 0.5 && lane.y === next.y;
      });
    K.box = { w: box.w, top: box.top, h: box.h, lanes: box.lanes.map((lane) => ({ ...lane })) };
    placeCanvas();
    if (!same) rebuild();
  },
  show(pad, velocity = 0.8) {
    const p = K.kit && K.kit.pads[pad];
    if (!p) return;
    const t = now();
    K.kit.strike(pad, Math.max(0.25, Math.min(1, velocity)), t);
    K.animateUntil = t + 60;
    loop();
  },
  want(ids) {
    const next = new Set(ids || []);
    if (next.size === K.want.size && [...next].every((id) => K.want.has(id))) return;
    K.want = next;
    applyWant();
    K.dirty = true;
    loop();
  },
  unmount() {
    if (K.raf) cancelAnimationFrame(K.raf);
    K.raf = 0;
    K.canvas?.remove();
    K.stage?.classList.remove('kit-ready');
    K.stage = null;
    K.ready = false;
  },
};
// app.js may have drawn a game before this module arrived: tell it the kit is here.
window.dispatchEvent(new Event('beatlab:game-kit'));
