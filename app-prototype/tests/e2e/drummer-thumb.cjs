// Uses the same PLAYWRIGHT_DIR and BROWSER_PATH as drummer-pose.cjs.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { withApp, newPage } = require('./lib.cjs');

const app = path.resolve(process.argv[2] || path.join(__dirname, '..', '..'));
const port = Number(process.argv[3] || 29887);

function inspectThumbs() {
  const { THREE, avatar, sticks, renderer, updateAvatar } = window.thumbTest;
  const editor = window.Drum3D.poseEditor;
  renderer.setAnimationLoop(null);
  const vector = () => new THREE.Vector3();

  function faces(geometry) {
    const { index, attributes } = geometry;
    const count = index ? index.count : attributes.position.count;
    const result = [];
    for (let i = 0; i < count; i += 3) {
      result.push([i, i + 1, i + 2].map(j => index ? index.getX(j) : j));
    }
    return result;
  }

  function thumbSkin(side) {
    const patches = [];
    avatar.root.traverse(mesh => {
      if (!mesh.isSkinnedMesh) return;
      const { skinIndex, skinWeight } = mesh.geometry.attributes;
      const thumb = mesh.skeleton.bones.map(bone => /^Thumb[123]/.test(bone.name) && bone.name.endsWith(side));
      const vertices = new Set();
      for (let i = 0; i < skinWeight.count; i++) {
        let weight = 0;
        for (let j = 0; j < 4; j++) {
          if (thumb[skinIndex.getComponent(i, j)]) weight += skinWeight.getComponent(i, j);
        }
        if (weight >= 0.5) vertices.add(i);
      }
      const triangles = faces(mesh.geometry).filter(face => face.some(i => vertices.has(i)));
      if (triangles.length) patches.push({ mesh, triangles });
    });
    if (!patches.length) throw new Error('No thumb skin found for ' + side);
    return patches;
  }

  // The shaft and bead are convex meshes. Clip the thumb triangle against their
  // actual faces in stick space. Allow surface contact to within 0.1 mm.
  const solids = sticks.L.children.map(part => {
    part.updateMatrix();
    const positions = part.geometry.attributes.position;
    return faces(part.geometry).map(face => {
      const points = face.map(i => vector().fromBufferAttribute(positions, i).applyMatrix4(part.matrix));
      return new THREE.Plane().setFromCoplanarPoints(...points);
    }).filter(plane => plane.normal.lengthSq() > 0.9);
  });
  function penetrates(triangle, planes) {
    let polygon = triangle;
    for (const plane of planes) {
      const clipped = [];
      let previous = polygon[polygon.length - 1];
      let from = plane.distanceToPoint(previous) + 0.0001;
      for (const point of polygon) {
        const to = plane.distanceToPoint(point) + 0.0001;
        if ((from < 0) !== (to < 0)) clipped.push(previous.clone().lerp(point, from / (from - to)));
        if (to < 0) clipped.push(point);
        previous = point;
        from = to;
      }
      if (!clipped.length) return false;
      polygon = clipped;
    }
    return true;
  }

  const samples = [[90, 0, 11], [0, 0, 11], [-90, 0, 11], [-180, 0, 11], [180, 0, 11],
    [90, 80, 2], [90, -80, 25], [-45, 35, 11], [45, -35, 11], [90, 0, 25]];
  const sides = ['L', 'R'];
  const skins = Object.fromEntries(sides.map(side => [side, thumbSkin(side)]));
  for (const phase of ['ready', 'contact']) {
    editor.setPhase(phase);
    const initial = {};
    for (const [stickYaw, stickPitch, grip] of samples) {
      const profile = window.DrumPose.defaults();
      for (const side of sides) Object.assign(profile[side], { stickYaw, stickPitch, grip });
      editor.setPose(profile);
      updateAvatar(1 / 60, performance.now());
      for (const side of sides) {
        const describe = [avatar.gender, phase, side, stickYaw, stickPitch, grip].join('/');
        const joints = [1, 2, 3].map(j => avatar.bones['Thumb' + j + side]);
        const angles = joints.map(bone => bone.quaternion.clone().normalize());
        const stick = sticks[side];
        stick.updateWorldMatrix(true, true);
        if (!initial[side]) initial[side] = { angles, shaft: stick.quaternion.clone() };
        // On the head the shaft points at the drum, so the strike decides its direction and the
        // 鼓棒 angles only shape the resting pose.
        if (phase === 'ready' && stickYaw === 0 && stick.quaternion.angleTo(initial[side].shaft) < 1) {
          throw new Error('Expected the shaft to turn at ' + describe);
        }
        if (angles.some((q, i) => q.angleTo(initial[side].angles[i]) > 1e-5)) {
          throw new Error('Thumb rotated with the stick at ' + describe);
        }
        const inverseStick = stick.matrixWorld.clone().invert();
        for (const { mesh, triangles } of skins[side]) {
          mesh.skeleton.update();
          const transform = inverseStick.clone().multiply(mesh.matrixWorld);
          const vertices = new Map();
          for (const triangle of triangles) {
            const points = triangle.map(i => {
              if (!vertices.has(i)) vertices.set(i, mesh.getVertexPosition(i, vector()).applyMatrix4(transform));
              return vertices.get(i);
            });
            if (solids.some(planes => penetrates(points, planes))) throw new Error('Stick cuts thumb skin at ' + describe);
          }
        }
      }
    }
  }
}

withApp(app, port, async ({ browser, base }) => {
  const { page, context } = await newPage(browser);
  // Expose renderer internals in this isolated response only.
  await page.route('**/drum-3d-demo.html*', async route => {
    const response = await route.fetch();
    const source = await response.text();
    const marker = 'window.Drum3D = {';
    assert.ok(source.includes(marker), 'drummer module entry point');
    const hook = 'window.thumbTest = { THREE, get avatar(){ return avatar; }, sticks, renderer, updateAvatar };';
    await route.fulfill({ response, body: source.replace(marker, hook + '\n' + marker) });
  });
  for (const gender of ['male', 'female']) {
    await page.goto(base + '/drum-3d-demo.html?posePreview=1&gender=' + gender);
    await page.waitForFunction(() => window.Drum3D?.poseEditor?.ready, null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.Drum3D.avatar), gender);
    await page.evaluate(inspectThumbs);
  }
  await context.close();
  console.log('Both drumsticks rotate independently and clear the posed thumb meshes.');
}).catch(error => { console.error(error); process.exitCode = 1; });
