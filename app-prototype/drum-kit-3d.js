/* JQTempo · the 3D drum kit, modelled in three.js.

   One builder for every page that shows the kit: the drum-position guide and free play (guide.js) stand it as a real
   kit seen from the stool (KIT); the game (game-kit.js) stands each piece under its own lane. three.js is handed in
   (T), so this file loads nothing itself.

   The pieces are modelled after a real kit: sparkle-lacquered shells, chrome hoops with their rolled flange, tube lugs
   with tension rods and their bolts, coated heads (worn where the stick lands), wooden hoops with claws on the kick,
   lathed bronze cymbals (bell, bow, tonal grooves, felts and wing nut), the hi-hat's two cymbals and clutch, and the
   stands: tripods with braces, boom arms with counterweights, the snare basket, the tom rack on the kick, floor-tom legs,
   the kick's spurs (and in the real kit the pedals and the stool). The surfaces are painted once on canvases and
   shared by every kit.

   buildKit(T, { pads, layout, hasEnv, stands, logoFacing })
     pads       [{id, color}]: the pieces to build and their colours (window.BeatLab.pads)
     layout     where each piece is: {id: {pos, normal, radius, depth?}} in metres; pos is the centre of the playing
                surface, normal points out of it (KIT by default)
     hasEnv     whether the scene has an environment map (shinier metal)
     stands     'kit': the stands of a real kit, its pedals and stool, on the floor at y = 0; anything else (the game):
                the stands stop on a floor just under the lowest drum, the toms joined to the kick, no pedals
     logoFacing 'audience' (the resonant head, away from the drummer) or 'player' (the head the drummer sees)
   returns { group, pads, strike, animate, dispose }
     pads       {id: {id, group, mats, anchor, normal, radius, color, restPos, restQuat, world, hitAt, hitV}}; mats are the
                materials the page lights in the piece's colour when it is struck (a drum's shell, and the kick's head,
                a cymbal; the other heads have a light of their own in their ripple)
     strike(id, velocity, now)  starts a piece's motion: a cymbal sways on its felt and settles (the hi-hat only
                shivers); a drum shakes a little and a ripple runs out over its head from the middle, its crests lit
                in the piece's colour
     animate(now)               moves every piece for the time `now` (ms); true while anything still moves
     dispose()                  frees the geometry and materials (the painted surfaces stay for the next kit) */

// Where each piece of the built-in kit sits, in metres (drum-3d-demo.html): the playing surface centre and its
// normal. The drummer sits at +z looking towards -z.
export const KIT = {
  kick: { pos: [0, 0.29, 0.09], normal: [0, 0, 1], radius: 0.28, depth: 0.40 },
  snare: { pos: [-0.31, 0.64, 0.17], normal: [0.06, 1, 0.1], radius: 0.18, depth: 0.14 },
  hat: { pos: [-0.64, 0.94, 0.08], normal: [0.05, 1, 0.04], radius: 0.18 },
  tomHi: { pos: [-0.16, 0.87, -0.05], normal: [-0.12, 1, 0.42], radius: 0.13, depth: 0.18 },
  tomMid: { pos: [0.18, 0.87, -0.05], normal: [0.12, 1, 0.42], radius: 0.15, depth: 0.20 },
  tomLo: { pos: [0.52, 0.56, 0.18], normal: [0, 1, 0.04], radius: 0.20, depth: 0.38 },
  crash: { pos: [-0.50, 1.28, -0.28], normal: [0.22, 1, 0.32], radius: 0.23 },
  ride: { pos: [0.74, 1.12, -0.14], normal: [-0.28, 1, 0.28], radius: 0.28 },
};
export const CYMBALS = ['crash', 'ride', 'hat'];
export const DRUMS = ['kick', 'snare', 'tomHi', 'tomMid', 'tomLo'];
const KIND = { kick: 'kick', snare: 'snare', tomHi: 'tom', tomMid: 'tom', tomLo: 'floor' };
const LUGS = { kick: 10, snare: 10, tom: 6, floor: 8 };
const TAU = Math.PI * 2;

// ---------- the painted surfaces, made once per three.js ----------

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function paint(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  return canvas;
}

export function logoTexture(T) {
  return surfaces(T).logo;
}

const painted = new WeakMap();
function surfaces(T) {
  if (painted.has(T)) return painted.get(T);
  const rand = random(7);
  const texture = (canvas, colour, repeat) => {
    const t = new T.CanvasTexture(canvas);
    if (colour) t.colorSpace = T.SRGBColorSpace;
    if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    t.anisotropy = 4;
    return t;
  };
  // A coated head: a slightly mottled white, darker at the collar where it turns over the edge, stick marks in the
  // middle.
  const head = paint(512, 512, (g, w) => {
    g.fillStyle = '#ece8de';
    g.fillRect(0, 0, w, w);
    const image = g.getImageData(0, 0, w, w), d = image.data;
    for (let i = 0; i < d.length; i += 4) { const n = (rand() - 0.5) * 12; d[i] += n; d[i + 1] += n; d[i + 2] += n - 1; }
    g.putImageData(image, 0, 0);
    for (let k = 0; k < 170; k += 1) {
      const x = rand() * w, y = rand() * w, r = 6 + rand() * 28, light = rand() < 0.5;
      const blot = g.createRadialGradient(x, y, 0, x, y, r);
      blot.addColorStop(0, light ? `rgba(255,255,250,${0.05 + rand() * 0.06})` : `rgba(196,190,178,${0.05 + rand() * 0.06})`);
      blot.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = blot;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const collar = g.createRadialGradient(w / 2, w / 2, w * 0.43, w / 2, w / 2, w * 0.5);
    collar.addColorStop(0, 'rgba(120,112,98,0)');
    collar.addColorStop(0.75, 'rgba(120,112,98,0.28)');
    collar.addColorStop(1, 'rgba(70,64,56,0.5)');
    g.fillStyle = collar;
    g.fillRect(0, 0, w, w);
    for (let k = 0; k < 90; k += 1) {
      const a = rand() * TAU, r = Math.pow(rand(), 0.7) * w * 0.16;
      g.fillStyle = `rgba(104,96,86,${0.04 + rand() * 0.08})`;
      g.beginPath();
      g.ellipse(w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r, 2 + rand() * 6, 1 + rand() * 2, rand() * Math.PI, 0, TAU);
      g.fill();
    }
  });
  // The coating's grain as a height, for the light to catch.
  const coat = paint(256, 256, (g, w) => {
    const image = g.createImageData(w, w), d = image.data;
    for (let i = 0; i < d.length; i += 4) { const v = 120 + rand() * 30; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    g.putImageData(image, 0, 0);
  });
  // Metal flake under the lacquer: a roughness that is low at scattered points, so they glint.
  const flake = paint(256, 256, (g, w) => {
    const image = g.createImageData(w, w), d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = rand() < 0.06 ? 30 + rand() * 50 : 150 + rand() * 80;
      d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
  });
  // A cymbal's tonal grooves cut on the lathe: stripes along the profile (the lathe's v), finer and fainter on the bell.
  const grooves = paint(4, 1024, (g, w, h) => {
    for (let y = 0; y < h; y += 1) {
      const bell = y / h < 0.33;
      const groove = Math.sin(y * TAU / (bell ? 7 : 3.1) + rand() * 0.6);
      const value = Math.round(150 + groove * (bell ? 14 : 46) + (rand() - 0.5) * (bell ? 10 : 34));
      g.fillStyle = `rgb(${value},${value},${value})`;
      g.fillRect(0, y, w, 1);
    }
  });
  // The kick's head with the kit's logo.
  const logo = paint(512, 512, (g, w) => {
    const sheen = g.createRadialGradient(w * 0.42, w * 0.38, w * 0.05, w / 2, w / 2, w * 0.52);
    sheen.addColorStop(0, '#2a2c34');
    sheen.addColorStop(1, '#0c0d11');
    g.fillStyle = sheen;
    g.fillRect(0, 0, w, w);
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.lineWidth = 10;
    g.beginPath(); g.arc(w / 2, w / 2, w * 0.47, 0, TAU); g.stroke();
    g.strokeStyle = '#ff8968';
    g.lineWidth = 14;
    g.beginPath(); g.arc(w / 2, w / 2, w * 0.34, 0, TAU); g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '700 72px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('JQTempo', w / 2, w / 2);
  });
  const out = {
    head: texture(head, true), coat: texture(coat, false), flake: texture(flake, false, [7, 2]),
    grooves: texture(grooves, false), logo: texture(logo, true),
  };
  painted.set(T, out);
  return out;
}
const isShared = (T, texture) => Object.values(surfaces(T)).includes(texture);

// A drum head that can ripple. The head is a disc in its own x-y plane; after a stroke it first sinks a little, then
// rings run out from the middle, rising and falling and dying away, and fade towards the hoop. The normals follow the
// waves, so the light moves over them, and the crests are lit in the piece's colour.
//   uRipT the time since the stroke (s), uRipA the height of the waves (m), uRipR the head's radius (m),
//   uRipG how bright the crests are, uRipH a faint even tint of the whole head, uRipC their colour
function rippleHead(T, map, radius) {
  const material = new T.MeshStandardMaterial({ color: 0xbdb9b1, map, roughness: 0.55, metalness: 0, bumpMap: surfaces(T).coat, bumpScale: 0.6 });
  const ripple = { uRipT: { value: 100 }, uRipA: { value: 0 }, uRipR: { value: radius }, uRipG: { value: 0 }, uRipH: { value: 0 }, uRipC: { value: new T.Color() } };
  material.userData.ripple = ripple;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ripple);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uRipT;
uniform float uRipA;
uniform float uRipR;
varying float vRip;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
float ripR = length(position.xy);
float ripQ = clamp(ripR / uRipR, 0.0, 1.0);
float ripWin = 1.0 - ripQ * ripQ;
float ripFrontAt = uRipT * uRipR * 3.2;
float ripFront = 1.0 - smoothstep(ripFrontAt - 0.3 * uRipR, ripFrontAt + 0.3 * uRipR, ripR);
float ripK = 6.2831853 * 2.0 / uRipR;
float ripPhase = ripK * ripR - 6.2831853 * 5.5 * uRipT;
float ripE = uRipA * exp(-uRipT / 0.5) * ripFront;
float ripDip = uRipA * 0.7 * exp(-uRipT / 0.07);
float ripD = (ripE * sin(ripPhase) - ripDip) * ripWin;
float ripSlope = ripE * (ripK * cos(ripPhase) * ripWin - sin(ripPhase) * 2.0 * ripR / (uRipR * uRipR)) + ripDip * 2.0 * ripR / (uRipR * uRipR);
vec2 ripDir = ripR > 1e-5 ? position.xy / ripR : vec2(0.0);
objectNormal = normalize(vec3(-ripSlope * ripDir, 1.0));
vRip = uRipA > 0.0 ? (ripE / uRipA) * sin(ripPhase) * ripWin : 0.0;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed.z += ripD;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uRipC;
uniform float uRipG;
uniform float uRipH;
varying float vRip;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += uRipC * (uRipH + uRipG * max(vRip, 0.0));`);
  };
  material.customProgramCacheKey = () => 'jq-drumhead';
  return material;
}

// Joins the meshes directly under `group` that share a material into one mesh each (fewer draw calls).
function mergeByMaterial(T, group) {
  const buckets = new Map();
  for (const child of group.children) {
    if (!child.isMesh) continue;
    child.updateMatrix();
    if (!buckets.has(child.material)) buckets.set(child.material, []);
    buckets.get(child.material).push(child);
  }
  for (const [material, list] of buckets) {
    if (list.length < 2) continue;
    const parts = list.map((mesh) => {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      g.applyMatrix4(mesh.matrix);
      return g;
    });
    const merged = new T.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      if (!parts.every((g) => g.attributes[name])) continue;
      const size = parts[0].attributes[name].itemSize;
      const array = new Float32Array(parts.reduce((n, g) => n + g.attributes[name].count * size, 0));
      let offset = 0;
      for (const g of parts) { array.set(g.attributes[name].array, offset); offset += g.attributes[name].count * size; }
      merged.setAttribute(name, new T.BufferAttribute(array, size));
    }
    for (const mesh of list) { group.remove(mesh); mesh.geometry.dispose(); }
    for (const g of parts) g.dispose();
    group.add(new T.Mesh(merged, material));
  }
}

export function buildKit(T, { pads, layout = KIT, hasEnv = false, stands = 'kit', logoFacing = 'audience' } = {}) {
  const S = surfaces(T);
  const UP = new T.Vector3(0, 1, 0);
  const X = new T.Vector3(1, 0, 0);
  const vec = (a) => new T.Vector3().fromArray(a);
  const group = new T.Group();
  const rig = new T.Group();            // the stands: they do not move
  group.add(rig);
  const parts = {};
  const realKit = stands === 'kit';

  // ---------- materials ----------
  const metal = hasEnv ? 1 : 0.45;
  const chrome = new T.MeshStandardMaterial({ color: 0xeef1f6, metalness: metal, roughness: hasEnv ? 0.12 : 0.34 });
  const chromeBand = chrome.clone();
  chromeBand.side = T.DoubleSide;
  const black = new T.MeshStandardMaterial({ color: 0x17181d, metalness: 0.35, roughness: 0.42 });
  const rubber = new T.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.92 });
  const felt = new T.MeshStandardMaterial({ color: 0x4a3566, roughness: 1 });
  const lacquer = () => new T.MeshPhysicalMaterial({
    color: 0x1f3270, metalness: hasEnv ? 0.6 : 0.3, roughness: 0.5, roughnessMap: S.flake,
    clearcoat: 1, clearcoatRoughness: 0.05, side: T.DoubleSide,
  });
  const plainHead = new T.MeshStandardMaterial({ color: 0xe6e1d6, map: S.head, roughness: 0.7 });
  const leather = new T.MeshStandardMaterial({ color: 0x141418, roughness: 0.55, metalness: 0.05 });

  // ---------- shapes ----------
  const mesh = (geometry, material, at, quaternion) => {
    const m = new T.Mesh(geometry, material);
    if (at) m.position.copy(at);
    if (quaternion) m.quaternion.copy(quaternion);
    return m;
  };
  const along = (from, to) => new T.Quaternion().setFromUnitVectors(UP, to.clone().sub(from).normalize());
  const tube = (parent, from, to, radius, material = chrome, sides = 12) => {
    const length = from.distanceTo(to);
    if (length < 1e-4) return;
    parent.add(mesh(new T.CylinderGeometry(radius, radius, length, sides), material, from.clone().add(to).multiplyScalar(0.5), along(from, to)));
  };
  // a clamp or memory lock round a tube, along `axis`
  const clamp = (parent, at, axis, radius, height = 0.02) => {
    parent.add(mesh(new T.CylinderGeometry(radius, radius, height, 14), black, at, new T.Quaternion().setFromUnitVectors(UP, axis.clone().normalize())));
  };
  const foot = (parent, at) => parent.add(mesh(new T.CapsuleGeometry(0.011, 0.02, 3, 8), rubber, at.clone().add(new T.Vector3(0, 0.012, 0))));
  // three legs from a collar on the tube, braced half-way down, rubber feet on the floor
  const tripod = (parent, x, z, collarY, spread, floor, turn = 0.5) => {
    const collar = new T.Vector3(x, collarY, z);
    clamp(parent, collar, UP, 0.018, 0.035);
    const brace = new T.Vector3(x, floor + (collarY - floor) * 0.42, z);
    clamp(parent, brace, UP, 0.016, 0.022);
    for (let i = 0; i < 3; i += 1) {
      const a = turn + i * TAU / 3;
      const end = new T.Vector3(x + Math.cos(a) * spread, floor, z + Math.sin(a) * spread);
      tube(parent, collar, end, 0.0065);
      tube(parent, brace, collar.clone().lerp(end, 0.55), 0.0045);
      foot(parent, end);
    }
  };

  // ---------- drums ----------
  // In the drum's own frame the playing head is on top (+y) and the shell runs down to the resonant head.
  const drum = (id, radius, depth, logoOnTop, logoUnder) => {
    const kind = KIND[id], g = new T.Group(), R = radius, half = depth / 2;
    const shellMat = lacquer();
    g.add(mesh(new T.CylinderGeometry(R, R, depth, 72, 1, true), shellMat));
    // the heads: the playing one can ripple
    const headMat = rippleHead(T, logoOnTop ? S.logo : S.head, R * 0.99);
    const top = mesh(new T.RingGeometry(0, R * 0.99, 72, 22), headMat, new T.Vector3(0, half + 0.002, 0));
    top.rotation.x = -Math.PI / 2;
    const bottomMat = logoUnder ? new T.MeshStandardMaterial({ map: S.logo, roughness: 0.5 }) : plainHead;
    const bottom = mesh(new T.CircleGeometry(R * 0.99, 72), bottomMat, new T.Vector3(0, -half - 0.002, 0));
    bottom.rotation.x = Math.PI / 2;
    if (logoUnder) bottom.rotation.z = Math.PI;      // the resonant head faces the audience: its logo upright
    g.add(top, bottom);
    const n = LUGS[kind];
    if (kind === 'kick') {
      // wooden hoops in the shell's finish with a chrome inlay, claws and T-rods, long tube lugs between
      const hoopMat = lacquer();
      for (const side of [1, -1]) {
        const y = side * (half + 0.004);
        g.add(mesh(new T.CylinderGeometry(R + 0.008, R + 0.008, 0.042, 72, 1, true), hoopMat, new T.Vector3(0, y, 0)));
        g.add(mesh(new T.CylinderGeometry(R + 0.0085, R + 0.0085, 0.007, 72, 1, true), chromeBand, new T.Vector3(0, y, 0)));
        const rim = mesh(new T.RingGeometry(R - 0.004, R + 0.008, 72), hoopMat, new T.Vector3(0, y + side * 0.021, 0));
        rim.rotation.x = -side * Math.PI / 2;
        g.add(rim);
        for (let i = 0; i < n; i += 1) {
          const a = (i + 0.5) / n * TAU, c = Math.cos(a), s = Math.sin(a);
          const turn = new T.Quaternion().setFromAxisAngle(UP, -a);
          g.add(mesh(new T.BoxGeometry(0.014, 0.034, 0.012), chrome, new T.Vector3(c * (R + 0.015), y - side * 0.004, s * (R + 0.015)), turn));
          const from = new T.Vector3(c * (R + 0.017), y + side * 0.004, s * (R + 0.017));
          tube(g, from, new T.Vector3(c * (R + 0.017), side * depth * 0.16, s * (R + 0.017)), 0.0028);
          const handle = from.clone().add(new T.Vector3(0, side * 0.012, 0));
          g.add(mesh(new T.CylinderGeometry(0.003, 0.003, 0.03, 8), chrome, handle, turn.clone().multiply(new T.Quaternion().setFromAxisAngle(X, Math.PI / 2))));
        }
      }
      for (let i = 0; i < n; i += 1) {
        const a = (i + 0.5) / n * TAU;
        g.add(mesh(new T.CapsuleGeometry(0.0075, depth * 0.3, 4, 10), chrome, new T.Vector3(Math.cos(a) * (R + 0.015), 0, Math.sin(a) * (R + 0.015))));
      }
    } else {
      // chrome hoops (the band round the head and its rolled flange), with ears for the tension rods and their bolts
      for (const side of [1, -1]) {
        const y = side * (half + 0.004);
        g.add(mesh(new T.CylinderGeometry(R + 0.004, R + 0.004, 0.019, 72, 1, true), chromeBand, new T.Vector3(0, y, 0)));
        const flange = mesh(new T.TorusGeometry(R + 0.0045, 0.0042, 8, 72), chrome, new T.Vector3(0, y + side * 0.0095, 0));
        flange.rotation.x = Math.PI / 2;
        g.add(flange);
      }
      const lug = kind === 'floor' ? depth * 0.62 : kind === 'snare' ? depth * 0.42 : depth * 0.5;
      const out = R + 0.013;
      for (let i = 0; i < n; i += 1) {
        const a = (i + 0.5) / n * TAU, c = Math.cos(a), s = Math.sin(a);
        const turn = new T.Quaternion().setFromAxisAngle(UP, -a);
        g.add(mesh(new T.CapsuleGeometry(0.0062, lug, 4, 10), chrome, new T.Vector3(c * out, 0, s * out)));
        for (const side of [1, -1]) {
          const post = mesh(new T.CylinderGeometry(0.0038, 0.0038, 0.014, 8), chrome, new T.Vector3(c * (R + 0.006), side * lug * 0.42, s * (R + 0.006)));
          post.quaternion.setFromUnitVectors(UP, new T.Vector3(c, 0, s));
          g.add(post);
          const ear = new T.Vector3(c * (R + 0.012), side * (half + 0.006), s * (R + 0.012));
          g.add(mesh(new T.BoxGeometry(0.016, 0.006, 0.013), chrome, ear, turn));
          tube(g, ear.clone().add(new T.Vector3(0, side * 0.003, 0)), new T.Vector3(c * out, side * (lug / 2 + 0.004), s * out), 0.0022, chrome, 8);
          g.add(mesh(new T.CylinderGeometry(0.0046, 0.0046, 0.006, 6), chrome, ear.clone().add(new T.Vector3(0, side * 0.0062, 0))));
        }
      }
      if (kind === 'snare') {
        // the strainer with its throw-off lever, the butt plate opposite
        g.add(mesh(new T.BoxGeometry(0.026, 0.05, 0.03), chrome, new T.Vector3(R + 0.016, -half * 0.25, 0)));
        g.add(mesh(new T.BoxGeometry(0.008, 0.038, 0.012), black, new T.Vector3(R + 0.031, -half * 0.18, 0)));
        g.add(mesh(new T.BoxGeometry(0.02, 0.036, 0.026), chrome, new T.Vector3(-R - 0.012, -half * 0.25, 0)));
      }
      // the badge with the air vent, towards the drummer
      g.add(mesh(new T.CylinderGeometry(0.009, 0.009, 0.004, 16), chrome, new T.Vector3(0, -half * 0.15, R + 0.002), new T.Quaternion().setFromAxisAngle(X, Math.PI / 2)));
    }
    mergeByMaterial(T, g);
    // the kick shows the head it is played on more than its shell (in the game it faces the player): that head lights too
    return { group: g, mats: kind === 'kick' ? [shellMat, headMat] : [shellMat], ripple: headMat.userData.ripple, kind };
  };

  // ---------- cymbals ----------
  // The profile from the centre hole out: the domed bell, then the bow curving down to the edge.
  const cymbalShape = (radius, kind, flip = false) => {
    const bellR = radius * (kind === 'ride' ? 0.27 : kind === 'hat' ? 0.3 : 0.23);
    const bellH = radius * (kind === 'hat' ? 0.1 : 0.125);
    const drop = radius * (kind === 'ride' ? 0.075 : kind === 'hat' ? 0.05 : 0.09);
    const points = [new T.Vector2(0.0045, bellH)];
    for (let i = 1; i <= 10; i += 1) {
      const t = i / 10;
      points.push(new T.Vector2(0.0045 + (bellR - 0.0045) * t, bellH * (1 - Math.pow(t, 2.2))));
    }
    for (let i = 1; i <= 20; i += 1) {
      const s = i / 20;
      points.push(new T.Vector2(bellR + (radius - bellR) * s, -drop * (1 - Math.pow(1 - s, 1.5))));
    }
    if (flip) for (const p of points) p.y = -p.y;
    return { geometry: new T.LatheGeometry(points, 96), bellH, drop };
  };
  const cymbal = (id, radius) => {
    const g = new T.Group(), kind = id;
    const material = new T.MeshPhysicalMaterial({
      color: 0xd3a24f, metalness: hasEnv ? 1 : 0.6, roughness: 0.46, roughnessMap: S.grooves,
      bumpMap: S.grooves, bumpScale: 0.6, anisotropy: 0.6, anisotropyRotation: Math.PI / 2, side: T.DoubleSide,
    });
    const top = cymbalShape(radius, kind);
    g.add(mesh(top.geometry, material));
    // the felt under the wing nut, on the stand's rod
    g.add(mesh(new T.CylinderGeometry(0.017, 0.017, 0.009, 18), felt, new T.Vector3(0, top.bellH + 0.0045, 0)));
    if (kind === 'hat') {
      // the bottom cymbal, bell down, its edge just under the top one's; the clutch on the pull rod
      const lower = cymbalShape(radius, kind, true);
      g.add(mesh(lower.geometry, material, new T.Vector3(0, -(2 * top.drop + 0.004), 0)));
      g.add(mesh(new T.CylinderGeometry(0.012, 0.012, 0.03, 14), black, new T.Vector3(0, top.bellH + 0.024, 0)));
      g.add(mesh(new T.CylinderGeometry(0.0032, 0.0032, 0.1, 8), chrome, new T.Vector3(0, top.bellH + 0.02, 0)));
    } else {
      g.add(mesh(new T.CylinderGeometry(0.003, 0.003, 0.05, 8), chrome, new T.Vector3(0, top.bellH, 0)));
      const nut = new T.Vector3(0, top.bellH + 0.016, 0);
      g.add(mesh(new T.CylinderGeometry(0.006, 0.007, 0.01, 10), chrome, nut));
      g.add(mesh(new T.BoxGeometry(0.03, 0.009, 0.003), chrome, nut.clone().add(new T.Vector3(0, 0.004, 0))));
    }
    mergeByMaterial(T, g);
    return { group: g, mats: [material] };
  };

  // ---------- the pieces ----------
  const wanted = new Set(pads.map((pad) => pad.id));
  for (const id of DRUMS) {
    if (!wanted.has(id)) continue;
    const L = layout[id], normal = vec(L.normal).normalize(), anchor = vec(L.pos);
    const kick = id === 'kick';
    const b = drum(id, L.radius, L.depth, kick && logoFacing === 'player', kick && logoFacing === 'audience');
    b.group.position.copy(anchor).addScaledVector(normal, -L.depth / 2);
    b.group.quaternion.setFromUnitVectors(UP, normal);
    group.add(b.group);
    parts[id] = { ...b, anchor, normal, radius: L.radius, depth: L.depth };
  }
  for (const id of CYMBALS) {
    if (!wanted.has(id)) continue;
    const L = layout[id], normal = vec(L.normal).normalize(), anchor = vec(L.pos);
    const c = cymbal(id, L.radius);
    c.group.position.copy(anchor);
    c.group.quaternion.setFromUnitVectors(UP, normal);
    group.add(c.group);
    parts[id] = { ...c, anchor, normal, radius: L.radius, kind: 'cymbal' };
  }

  // ---------- stands ----------
  const ids = Object.keys(parts);
  const centreOf = (id) => parts[id].group.position.clone();    // a drum's shell centre, a cymbal's bell
  // the lowest point of a drum (a cylinder along its normal) or of a cymbal's edge
  const bottomOf = (id) => {
    const p = parts[id];
    if (p.kind === 'cymbal') return p.anchor.y - p.radius;
    const across = Math.sqrt(Math.max(0, 1 - p.normal.y * p.normal.y));
    return centreOf(id).y - (p.depth / 2) * Math.abs(p.normal.y) - p.radius * across;
  };
  const floor = realKit ? 0 : Math.min(...ids.map(bottomOf)) - 0.02;
  const centreX = ids.reduce((sum, id) => sum + parts[id].anchor.x, 0) / Math.max(1, ids.length);
  const outward = (x) => (x < centreX ? -1 : 1);
  const collarY = (y) => floor + Math.min(0.3, Math.max(0.12, (y - floor) * 0.45));

  for (const id of ['crash', 'ride']) {
    if (!parts[id]) continue;
    const { anchor, normal, radius } = parts[id];
    // a boom stand behind and outside the cymbal, its arm reaching in under the bell, a counterweight on the end
    const under = anchor.clone().addScaledVector(normal, -0.03);
    const back = new T.Vector3(outward(anchor.x) * 0.5, 0, -0.86).normalize();
    const top = under.clone().addScaledVector(back, Math.max(0.2, radius * 1.1)).add(new T.Vector3(0, -0.12, 0));
    tube(rig, under, top, 0.0072);
    clamp(rig, under, top.clone().sub(under), 0.013, 0.028);
    const tail = top.clone().addScaledVector(top.clone().sub(under).normalize(), 0.1);
    tube(rig, top, tail, 0.0072);
    rig.add(mesh(new T.CylinderGeometry(0.016, 0.016, 0.05, 14), chrome, tail, along(top, tail)));
    clamp(rig, top, UP, 0.016, 0.034);
    const low = collarY(top.y);
    const mid = new T.Vector3(top.x, low + (top.y - low) * 0.5, top.z);
    tube(rig, top, mid, 0.0085);
    clamp(rig, mid, UP, 0.016, 0.03);
    tube(rig, mid, new T.Vector3(top.x, low, top.z), 0.0115);
    tripod(rig, top.x, top.z, low, 0.3, floor, outward(anchor.x) > 0 ? 0.2 : 0.9);
  }
  if (parts.hat) {
    const { anchor, normal } = parts.hat;
    const seat = anchor.clone().addScaledVector(normal, -0.03);
    const low = collarY(seat.y);
    tube(rig, new T.Vector3(anchor.x, low, anchor.z), new T.Vector3(seat.x, seat.y - 0.05, seat.z), 0.011);
    tube(rig, new T.Vector3(seat.x, seat.y - 0.05, seat.z), seat, 0.006);
    rig.add(mesh(new T.CylinderGeometry(0.017, 0.012, 0.03, 16), black, new T.Vector3(seat.x, seat.y - 0.035, seat.z)));
    tripod(rig, anchor.x, anchor.z, low, 0.28, floor, 1.2);
    if (realKit) {
      // the pedal, towards the drummer, and the pull rod down the inside
      rig.add(mesh(new T.BoxGeometry(0.1, 0.012, 0.3), black, new T.Vector3(anchor.x, floor + 0.03, anchor.z + 0.2), new T.Quaternion().setFromAxisAngle(X, 0.12)));
      tube(rig, new T.Vector3(anchor.x, floor + 0.04, anchor.z + 0.04), new T.Vector3(anchor.x, low, anchor.z), 0.004);
    }
  }
  if (parts.snare) {
    const { anchor, normal, radius, depth } = parts.snare;
    // the basket: three arms holding the bottom hoop, on a post with its tripod
    const base = anchor.clone().addScaledVector(normal, -depth - 0.018);
    const hub = base.clone().add(new T.Vector3(0, -0.07, 0));
    rig.add(mesh(new T.CylinderGeometry(0.018, 0.014, 0.04, 14), black, hub));
    for (let i = 0; i < 3; i += 1) {
      const a = 0.4 + i * TAU / 3;
      const tip = base.clone().add(new T.Vector3(Math.cos(a) * radius * 0.92, 0, Math.sin(a) * radius * 0.92));
      const knee = hub.clone().add(new T.Vector3(Math.cos(a) * radius * 0.5, -0.01, Math.sin(a) * radius * 0.5));
      tube(rig, hub, knee, 0.0055);
      tube(rig, knee, tip, 0.0055);
      rig.add(mesh(new T.CapsuleGeometry(0.008, 0.012, 3, 8), rubber, tip));
    }
    const low = collarY(hub.y);
    tube(rig, hub, new T.Vector3(hub.x, low, hub.z), 0.011);
    tripod(rig, hub.x, hub.z, low, 0.26, floor, 0.3);
  }
  const racked = ['tomHi', 'tomMid'].filter((id) => parts[id]);
  const Z = new T.Vector3(0, 0, 1);
  // a chrome plate on a tom's shell where its arm goes in, square to `out`
  const tomMount = (shell, out) => rig.add(mesh(new T.BoxGeometry(0.05, 0.05, 0.01), chrome, shell.clone().addScaledVector(out, 0.006), new T.Quaternion().setFromUnitVectors(Z, out)));
  const roomUnder = parts.kick && racked.length
    && Math.min(...racked.map(bottomOf)) - 0.03 >= centreOf('kick').y + parts.kick.radius + 0.045;
  if (roomUnder) {
    // the tom rack: a mount on top of the kick, a short post up to a crossbar running under both toms, and each tom
    // held by a short arm straight up from the bar, through a ball joint into the mount low on the side of its shell
    // that faces the kick. The three drums are one piece; from the front the bar reads as the shelf the toms sit on.
    const kick = parts.kick, kc = centreOf('kick');
    const alongX = new T.Quaternion().setFromUnitVectors(UP, X);
    const mounts = racked.map((id) => {
      const { normal, radius, depth } = parts[id];
      // the side of the shell towards the kick, square to the drum's axis, low on it
      const back = kc.clone().sub(centreOf(id)).setY(0);
      back.addScaledVector(normal, -back.dot(normal));
      if (back.lengthSq() < 1e-6) back.set(0, -1, 0);
      back.normalize();
      const shell = centreOf(id).addScaledVector(back, radius).addScaledVector(normal, -depth * 0.3);
      return { id, shell, back, at: shell.clone().addScaledVector(back, 0.03), z: centreOf(id).z };
    });
    const reach = kick.depth * 0.35;
    const barZ = Math.min(kc.z + reach, Math.max(kc.z - reach, mounts.reduce((sum, m) => sum + m.z, 0) / mounts.length));
    const base = new T.Vector3(kc.x, kc.y + kick.radius, barZ);
    const barY = Math.max(base.y + 0.045, Math.min(...racked.map(bottomOf)) - 0.03);
    // the mount on the kick's shell and the post, its memory lock under the bar
    rig.add(mesh(new T.BoxGeometry(0.06, 0.01, 0.08), chrome, base.clone().add(new T.Vector3(0, 0.004, 0))));
    rig.add(mesh(new T.CylinderGeometry(0.02, 0.024, 0.036, 16), black, base.clone().add(new T.Vector3(0, 0.026, 0))));
    tube(rig, base.clone().add(new T.Vector3(0, 0.04, 0)), new T.Vector3(kc.x, barY, barZ), 0.0125);
    if (barY - base.y > 0.09) clamp(rig, new T.Vector3(kc.x, barY - 0.032, barZ), UP, 0.018, 0.022);
    // the crossbar through the T clamp on the post, rubber caps on its ends
    const xs = mounts.map((m) => m.at.x).concat(kc.x);
    const ends = [Math.min(...xs) - 0.035, Math.max(...xs) + 0.035].map((x) => new T.Vector3(x, barY, barZ));
    tube(rig, ends[0], ends[1], 0.0115, chrome, 16);
    rig.add(mesh(new T.CylinderGeometry(0.021, 0.021, 0.05, 18), black, new T.Vector3(kc.x, barY, barZ), alongX));
    for (const end of ends) rig.add(mesh(new T.CylinderGeometry(0.0135, 0.0135, 0.014, 14), rubber, end, alongX));
    for (const m of mounts) {
      const onBar = new T.Vector3(m.at.x, barY, barZ);
      rig.add(mesh(new T.CylinderGeometry(0.019, 0.019, 0.036, 16), black, onBar, alongX));
      tube(rig, onBar, m.at, 0.0095);
      rig.add(mesh(new T.SphereGeometry(0.015, 16, 12), chrome, m.at));
      // the mount: a chrome plate on the shell, a rubber collar where the arm goes in
      tomMount(m.shell, m.back);
      rig.add(mesh(new T.CylinderGeometry(0.015, 0.015, 0.018, 14), rubber, m.shell.clone().addScaledVector(m.back, 0.02), new T.Quaternion().setFromUnitVectors(UP, m.back)));
    }
  } else if (parts.kick && racked.length) {
    // no room under the toms (the game stands them level with the kick): a short arm from a clamp on the side of the
    // kick's shell, through a ball joint into the mount on the near side of each tom
    const kick = parts.kick, kc = centreOf('kick');
    const square = (v, axis) => {
      v.addScaledVector(axis, -v.dot(axis));
      return v.lengthSq() < 1e-8 ? v.set(0, 1, 0) : v.normalize();
    };
    for (const id of racked) {
      const { normal, radius, depth } = parts[id];
      const tc = centreOf(id);
      const out = square(tc.clone().sub(kc), kick.normal);
      const inward = square(kc.clone().sub(tc).setY(0), normal);     // the side facing the kick, not the drummer
      const from = kc.clone().addScaledVector(out, kick.radius + 0.012);
      const shell = tc.clone().addScaledVector(inward, radius).addScaledVector(normal, -depth * 0.1);
      const at = shell.clone().addScaledVector(inward, 0.03);
      rig.add(mesh(new T.BoxGeometry(0.034, 0.03, 0.05), black, from, new T.Quaternion().setFromUnitVectors(UP, out)));
      tube(rig, from, at, 0.0095);
      rig.add(mesh(new T.SphereGeometry(0.015, 16, 12), chrome, at));
      tomMount(shell, inward);
    }
  } else {
    for (const id of racked) {
      const { normal, depth } = parts[id];
      const under = parts[id].anchor.clone().addScaledVector(normal, -depth - 0.03);
      const low = collarY(under.y);
      tube(rig, under, new T.Vector3(under.x, low, under.z), 0.011);
      tripod(rig, under.x, under.z, low, 0.26, floor);
    }
  }
  if (parts.tomLo) {
    const { radius, depth } = parts.tomLo;
    const centre = centreOf('tomLo');
    // three legs in brackets on the shell, splayed out to the floor
    for (let i = 0; i < 3; i += 1) {
      const a = 0.5 + i * TAU / 3;
      const out = new T.Vector3(Math.cos(a), 0, Math.sin(a));
      const bracket = centre.clone().addScaledVector(out, radius + 0.02).add(new T.Vector3(0, depth * 0.12, 0));
      rig.add(mesh(new T.BoxGeometry(0.03, 0.05, 0.03), chrome, bracket));
      const end = bracket.clone().addScaledVector(out, 0.12).setY(floor);
      tube(rig, bracket.clone().add(new T.Vector3(0, 0.03, 0)), end, 0.0072);
      foot(rig, end);
    }
  }
  if (parts.kick) {
    const { normal, radius, depth } = parts.kick;
    const centre = centreOf('kick');
    // two spurs at the front of the shell, angled out to the floor
    const across = new T.Vector3().crossVectors(UP, normal).normalize();
    for (const side of [-1, 1]) {
      const from = centre.clone().addScaledVector(across, side * radius * 0.96).addScaledVector(normal, -depth * 0.28).add(new T.Vector3(0, -radius * 0.25, 0));
      const to = from.clone().addScaledVector(across, side * 0.12).addScaledVector(normal, -0.05).setY(Math.min(floor, from.y - 0.1));
      rig.add(mesh(new T.BoxGeometry(0.03, 0.04, 0.03), chrome, from));
      tube(rig, from, to, 0.0085);
      foot(rig, to);
    }
    if (realKit) {
      // the pedal and its beater against the head the drummer faces
      const head = parts.kick.anchor;
      rig.add(mesh(new T.BoxGeometry(0.1, 0.014, 0.26), black, new T.Vector3(head.x, floor + 0.03, head.z + 0.17), new T.Quaternion().setFromAxisAngle(X, 0.16)));
      const pivot = new T.Vector3(head.x, floor + 0.09, head.z + 0.05);
      rig.add(mesh(new T.BoxGeometry(0.14, 0.05, 0.04), chrome, pivot));
      const beater = head.clone().add(new T.Vector3(0, -radius * 0.25, 0.045));
      tube(rig, pivot, beater, 0.0035);
      rig.add(mesh(new T.CylinderGeometry(0.024, 0.024, 0.04, 16), felt, beater, new T.Quaternion().setFromAxisAngle(X, Math.PI / 2)));
    }
  }
  if (realKit) {
    // the drummer's stool: a padded seat on its post and tripod
    const seat = new T.Vector3(0, 0.5, 0.66);
    const cushion = new T.LatheGeometry([[0, 0.045], [0.1, 0.044], [0.155, 0.036], [0.172, 0.012], [0.17, -0.02], [0.15, -0.03], [0, -0.03]]
      .map(([x, y]) => new T.Vector2(Math.max(1e-4, x), y)), 48);
    rig.add(mesh(cushion, leather, seat));
    tube(rig, new T.Vector3(0, 0.3, 0.66), new T.Vector3(0, 0.47, 0.66), 0.016);
    tripod(rig, 0, 0.66, 0.3, 0.26, 0, 0.5);
  }
  mergeByMaterial(T, rig);

  group.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });

  const out = {};
  for (const pad of pads) {
    const part = parts[pad.id];
    if (!part) continue;
    part.group.traverse((object) => { if (object.isMesh) object.userData.pad = pad.id; });
    const color = new T.Color(pad.color);
    if (part.ripple) part.ripple.uRipC.value.copy(color);
    const side = new T.Vector3().crossVectors(part.normal, Math.abs(part.normal.y) > 0.9 ? X : UP).normalize();
    out[pad.id] = {
      id: pad.id, group: part.group, mats: part.mats,
      anchor: part.anchor, normal: part.normal, radius: part.radius,
      color, restPos: part.group.position.clone(), restQuat: part.group.quaternion.clone(),
      world: new T.Vector3(), hitAt: -1e9, hitV: 0,
      kind: part.kind, ripple: part.ripple, side, spin: 0,
    };
  }

  function strike(id, velocity = 0.8, now = performance.now()) {
    const p = out[id];
    if (!p) return;
    p.hitAt = now;
    p.hitV = Math.max(0.2, Math.min(1, velocity));
    p.spin = Math.random() * TAU;
  }
  const axis = new T.Vector3();
  function animate(now = performance.now()) {
    let busy = false;
    for (const id in out) {
      const p = out[id], e = (now - p.hitAt) / 1000;
      if (p.kind === 'cymbal') {
        // a cymbal sways on its felt and settles; its axis turns slowly, so it wobbles rather than rocks
        const hat = id === 'hat';
        const tau = hat ? 0.1 : 0.75, freq = hat ? 7 : 1.5, amp = (hat ? 0.02 : 0.075) * p.hitV;
        p.group.position.copy(p.restPos);
        p.group.quaternion.copy(p.restQuat);
        if (e >= 0 && e < tau * 6) {
          busy = true;
          const phi = p.spin + TAU * 0.4 * e;
          axis.set(Math.cos(phi), 0, Math.sin(phi));
          p.group.rotateOnAxis(axis, amp * Math.exp(-e / tau) * Math.sin(TAU * freq * e + 0.9));
          if (hat) p.group.position.addScaledVector(p.normal, -0.004 * p.hitV * Math.exp(-e / 0.04));
        }
      } else {
        // a drum shakes a little under the stick and its head ripples
        const scale = p.radius / 0.15, u = p.ripple;
        if (e >= 0 && e < 1.8) {
          busy = true;
          const shake = 0.0014 * scale * p.hitV * Math.exp(-e / 0.07) * Math.sin(TAU * 21 * e);
          const give = 0.002 * scale * p.hitV * Math.exp(-e / 0.05);
          p.group.position.copy(p.restPos).addScaledVector(p.side, shake).addScaledVector(p.normal, -give);
          u.uRipT.value = e;
          u.uRipA.value = 0.004 * scale * p.hitV;
          u.uRipG.value = 1.4 * p.hitV;
          u.uRipH.value = 0.22 * p.hitV * Math.exp(-e / 0.18);
        } else {
          p.group.position.copy(p.restPos);
          u.uRipT.value = 100;
          u.uRipA.value = 0;
          u.uRipG.value = 0;
          u.uRipH.value = 0;
        }
      }
    }
    return busy;
  }
  function dispose() {
    group.traverse((object) => {
      if (!object.isMesh) return;
      object.geometry.dispose();
      for (const m of [].concat(object.material)) {
        for (const key of ['map', 'bumpMap', 'roughnessMap']) if (m[key] && !isShared(T, m[key])) m[key].dispose();
        m.dispose();
      }
    });
  }
  return { group, pads: out, strike, animate, dispose };
}
