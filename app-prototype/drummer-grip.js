import { Vector2, Vector3 } from 'three';

// Keep the thumb and the triangles joining it to the hand. The meshes, joint
// weights and even the width of the web differ between the two avatars.
export function collectThumbSkin(root, thumbBones) {
  const patches = [];
  root.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const belongs = mesh.skeleton.bones.map(bone => thumbBones.includes(bone));
    if (!belongs.includes(true)) return;
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const thumb = new Uint8Array(skinIndex.count);
    for (let i = 0; i < thumb.length; i++) {
      let weight = 0;
      for (let j = 0; j < 4; j++) {
        if (belongs[skinIndex.getComponent(i, j)]) weight += skinWeight.getComponent(i, j);
      }
      if (weight >= 0.25) thumb[i] = 1;
    }
    const index = mesh.geometry.index;
    const used = new Set();
    for (let i = 0; i < (index?.count ?? thumb.length); i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      if (thumb[a] || thumb[b] || thumb[c]) { used.add(a); used.add(b); used.add(c); }
    }
    if (used.size) patches.push({ mesh, indices: [...used] });
  });
  return patches;
}

// Looking along the stick turns the shaft into a circle. The outside edge of
// the projected thumb gives the shortest sideways correction at this angle.
function outline(points) {
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  const hull = [];
  function append(p, start) {
    while (hull.length >= start + 2) {
      const a = hull[hull.length - 2], b = hull[hull.length - 1];
      if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
      hull.pop();
    }
    hull.push(p);
  }
  for (const p of points) append(p, 0);
  const start = hull.length - 1;
  for (let i = points.length - 2; i >= 0; i--) append(points[i], start);
  hull.pop();
  return hull;
}

export function clearThumb(grip, shaft, radius, patches) {
  const u = new Vector3(0, 1, 0);
  if (Math.abs(shaft.y) > 0.9) u.set(1, 0, 0);
  u.cross(shaft).normalize();
  const v = new Vector3().crossVectors(shaft, u);
  const vertex = new Vector3(), points = [];
  for (const { mesh, indices } of patches) {
    for (const i of indices) {
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld).sub(grip);
      points.push(new Vector2(vertex.dot(u), vertex.dot(v)));
    }
  }
  const hull = outline(points);
  if (hull.length < 3) return;
  let inside = true, closestSq = Infinity;
  const closest = new Vector2(), outward = new Vector2();
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const dx = b.x - a.x, dy = b.y - a.y, lenSq = dx * dx + dy * dy;
    if (!lenSq) continue;
    if (dy * a.x - dx * a.y < 0) inside = false;
    const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / lenSq));
    const x = a.x + t * dx, y = a.y + t * dy, d = x * x + y * y;
    if (d < closestSq) {
      closestSq = d;
      closest.set(x, y);
      outward.set(dy, -dx).normalize();
    }
  }
  const distance = Math.sqrt(closestSq);
  if (!inside && distance >= radius) return;
  if (distance > 1e-8) outward.copy(closest).multiplyScalar((inside ? 1 : -1) / distance);
  const offset = inside ? radius + distance : radius - distance;
  grip.addScaledVector(u, outward.x * offset).addScaledVector(v, outward.y * offset);
}
