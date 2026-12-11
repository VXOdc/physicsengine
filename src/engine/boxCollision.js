// Box/box collision via SAT over 15 candidate axes with face clipping.
import {
  vec, copyV, subV, scaleV, dotV, crossV, lengthV, axesFromQuat, normalizeV,
} from './math.js';

const _d = vec();
const _u = vec();
// Cross-product axes that merely duplicate a face normal (boxes nearly
// aligned) tie with that face in overlap. Resolving the tie as an edge
// contact pairs perpendicular edges and collapses the manifold to one point,
// which lets stacks tilt. Prefer the face axis unless the edge axis wins by
// more than 0.1 mm.
const EDGE_AXIS_BIAS = 1e-4;

function projRadius(half, axes, axis) {
  return Math.abs(dotV(axis, axes[0])) * half.x +
    Math.abs(dotV(axis, axes[1])) * half.y +
    Math.abs(dotV(axis, axes[2])) * half.z;
}

// Sutherland-Hodgman half-space clip: keep dot(p - center, normal) <= offset.
function clipPolygon(poly, center, normal, offset) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = dotV(subV(vec(), p, center), normal) - offset;
    const dq = dotV(subV(vec(), q, center), normal) - offset;
    const pIn = dp <= 1e-6;
    const qIn = dq <= 1e-6;
    if (pIn) out.push(p);
    if (pIn !== qIn) {
      const t = dp / (dp - dq);
      const r = vec(
        p.x + (q.x - p.x) * t,
        p.y + (q.y - p.y) * t,
        p.z + (q.z - p.z) * t,
      );
      out.push(r);
    }
  }
  return out;
}

function faceContacts(ref, inc, refAxes, incAxes, refHalf, incHalf, refIdx, refOutward, nAB, refIsA, margin) {
  // Incident face: the face of `inc` most opposed to the reference outward normal.
  let incIdx = 0;
  let bestAlign = -1;
  for (let i = 0; i < 3; i++) {
    const align = Math.abs(dotV(incAxes[i], refOutward));
    if (align > bestAlign) { bestAlign = align; incIdx = i; }
  }
  const incSign = dotV(incAxes[incIdx], refOutward) > 0 ? -1 : 1;
  const cI = vec(
    inc.pos.x + incAxes[incIdx].x * incHalf[`${['x', 'y', 'z'][incIdx]}`] * incSign,
    inc.pos.y + incAxes[incIdx].y * incHalf[`${['x', 'y', 'z'][incIdx]}`] * incSign,
    inc.pos.z + incAxes[incIdx].z * incHalf[`${['x', 'y', 'z'][incIdx]}`] * incSign,
  );
  const iu = incAxes[(incIdx + 1) % 3];
  const iv = incAxes[(incIdx + 2) % 3];
  const hu = incHalf[['x', 'y', 'z'][(incIdx + 1) % 3]];
  const hv = incHalf[['x', 'y', 'z'][(incIdx + 2) % 3]];

  let poly = [
    vec(cI.x + iu.x * hu + iv.x * hv, cI.y + iu.y * hu + iv.y * hv, cI.z + iu.z * hu + iv.z * hv),
    vec(cI.x - iu.x * hu + iv.x * hv, cI.y - iu.y * hu + iv.y * hv, cI.z - iu.z * hu + iv.z * hv),
    vec(cI.x - iu.x * hu - iv.x * hv, cI.y - iu.y * hu - iv.y * hv, cI.z - iu.z * hu - iv.z * hv),
    vec(cI.x + iu.x * hu - iv.x * hv, cI.y + iu.y * hu - iv.y * hv, cI.z + iu.z * hu - iv.z * hv),
  ];

  const rAxisKey = ['x', 'y', 'z'][refIdx];
  const refSign = dotV(refOutward, refAxes[refIdx]) >= 0 ? 1 : -1;
  const cR = vec(
    ref.pos.x + refAxes[refIdx].x * refHalf[rAxisKey] * refSign,
    ref.pos.y + refAxes[refIdx].y * refHalf[rAxisKey] * refSign,
    ref.pos.z + refAxes[refIdx].z * refHalf[rAxisKey] * refSign,
  );

  const side1 = refAxes[(refIdx + 1) % 3];
  const side2 = refAxes[(refIdx + 2) % 3];
  const h1 = refHalf[['x', 'y', 'z'][(refIdx + 1) % 3]];
  const h2 = refHalf[['x', 'y', 'z'][(refIdx + 2) % 3]];

  poly = clipPolygon(poly, cR, side1, h1);
  scaleV(_u, side1, -1);
  poly = clipPolygon(poly, cR, _u, h1);
  poly = clipPolygon(poly, cR, side2, h2);
  scaleV(_u, side2, -1);
  poly = clipPolygon(poly, cR, _u, h2);

  const points = [];
  for (const p of poly) {
    const sep = dotV(subV(vec(), p, cR), refOutward);
    if (sep > margin) continue;
    let pa;
    let pb;
    if (refIsA) {
      pa = vec(p.x - nAB.x * sep, p.y - nAB.y * sep, p.z - nAB.z * sep);
      pb = p;
    } else {
      pa = p;
      pb = vec(p.x + nAB.x * sep, p.y + nAB.y * sep, p.z + nAB.z * sep);
    }
    points.push({ pa, pb, separation: sep });
  }

  points.sort((x, y) => x.separation - y.separation);
  return points.slice(0, 4);
}

function supportPoint(body, axes, half, dir, out) {
  out.x = body.pos.x; out.y = body.pos.y; out.z = body.pos.z;
  const h = [half.x, half.y, half.z];
  for (let i = 0; i < 3; i++) {
    const s = dotV(axes[i], dir) >= 0 ? 1 : -1;
    out.x += axes[i].x * h[i] * s;
    out.y += axes[i].y * h[i] * s;
    out.z += axes[i].z * h[i] * s;
  }
  return out;
}

function closestSegments(p1, q1, p2, q2) {
  const d1 = subV(vec(), q1, p1);
  const d2 = subV(vec(), q2, p2);
  const r = subV(vec(), p1, p2);
  const a = dotV(d1, d1);
  const e = dotV(d2, d2);
  const f = dotV(d2, r);
  const EPS = 1e-8;
  let s;
  let t;
  if (a <= EPS && e <= EPS) { s = 0; t = 0; }
  else if (a <= EPS) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = dotV(d1, r);
    if (e <= EPS) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = dotV(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  return {
    c1: vec(p1.x + d1.x * s, p1.y + d1.y * s, p1.z + d1.z * s),
    c2: vec(p2.x + d2.x * s, p2.y + d2.y * s, p2.z + d2.z * s),
  };
}

export function boxBox(a, b, margin = 0.01) {
  const hA = a.shape.halfExtents;
  const hB = b.shape.halfExtents;
  const axA = [vec(), vec(), vec()];
  const axB = [vec(), vec(), vec()];
  axesFromQuat(a.quat, axA);
  axesFromQuat(b.quat, axB);
  const d = subV(_d, b.pos, a.pos);

  let best = Infinity;
  let bestKind = null;
  let bestIndex = 0;
  let bestEdge = [0, 0];
  const bestAxis = vec();

  for (let i = 0; i < 3; i++) {
    const axis = axA[i];
    const overlap = hA[['x', 'y', 'z'][i]] + projRadius(hB, axB, axis) - Math.abs(dotV(d, axis));
    if (overlap <= -margin) return null;
    if (overlap < best) { best = overlap; bestKind = 'A'; bestIndex = i; copyV(bestAxis, axis); }
  }
  for (let i = 0; i < 3; i++) {
    const axis = axB[i];
    const overlap = hB[['x', 'y', 'z'][i]] + projRadius(hA, axA, axis) - Math.abs(dotV(d, axis));
    if (overlap <= -margin) return null;
    if (overlap < best) { best = overlap; bestKind = 'B'; bestIndex = i; copyV(bestAxis, axis); }
  }

  const axis = vec();
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      crossV(axis, axA[i], axB[j]);
      if (lengthV(axis) < 1e-6) continue;
      normalizeV(axis, axis);
      const overlap = projRadius(hA, axA, axis) + projRadius(hB, axB, axis) - Math.abs(dotV(d, axis));
      if (overlap <= -margin) return null;
      if (overlap < best - EDGE_AXIS_BIAS) { best = overlap; bestKind = 'E'; bestIndex = i; bestEdge = [i, j]; copyV(bestAxis, axis); }
    }
  }
  if (!bestKind) return null;

  const n = vec();
  copyV(n, bestAxis);
  if (dotV(d, n) < 0) scaleV(n, n, -1);

  let points;
  if (bestKind === 'A') {
    points = faceContacts(a, b, axA, axB, hA, hB, bestIndex, n, n, true, margin);
  } else if (bestKind === 'B') {
    const refOut = scaleV(vec(), n, -1);
    points = faceContacts(b, a, axB, axA, hB, hA, bestIndex, refOut, n, false, margin);
  } else {
    points = edgeContact(a, b, axA, axB, hA, hB, bestEdge[0], bestEdge[1], n, best);
  }

  if (points.length === 0) {
    const mid = vec(
      (a.pos.x + b.pos.x) * 0.5,
      (a.pos.y + b.pos.y) * 0.5,
      (a.pos.z + b.pos.z) * 0.5,
    );
    const sep = -best;
    points = [{ pa: mid, pb: vec(mid.x + n.x * sep, mid.y + n.y * sep, mid.z + n.z * sep), separation: sep }];
  }
  return { normal: n, points };
}

function edgeContact(a, b, axA, axB, hA, hB, i, j, n, overlap) {
  const negN = scaleV(vec(), n, -1);
  const supA = supportPoint(a, axA, hA, n, vec());
  const supB = supportPoint(b, axB, hB, negN, vec());
  const p1 = vec(
    supA.x - axA[i].x * hA[['x', 'y', 'z'][i]],
    supA.y - axA[i].y * hA[['x', 'y', 'z'][i]],
    supA.z - axA[i].z * hA[['x', 'y', 'z'][i]],
  );
  const q1 = vec(
    supA.x + axA[i].x * hA[['x', 'y', 'z'][i]],
    supA.y + axA[i].y * hA[['x', 'y', 'z'][i]],
    supA.z + axA[i].z * hA[['x', 'y', 'z'][i]],
  );
  const p2 = vec(
    supB.x - axB[j].x * hB[['x', 'y', 'z'][j]],
    supB.y - axB[j].y * hB[['x', 'y', 'z'][j]],
    supB.z - axB[j].z * hB[['x', 'y', 'z'][j]],
  );
  const q2 = vec(
    supB.x + axB[j].x * hB[['x', 'y', 'z'][j]],
    supB.y + axB[j].y * hB[['x', 'y', 'z'][j]],
    supB.z + axB[j].z * hB[['x', 'y', 'z'][j]],
  );
  const { c1, c2 } = closestSegments(p1, q1, p2, q2);
  const mid = vec((c1.x + c2.x) * 0.5, (c1.y + c2.y) * 0.5, (c1.z + c2.z) * 0.5);
  const sep = -overlap;
  return [{
    pa: mid,
    pb: vec(mid.x + n.x * sep, mid.y + n.y * sep, mid.z + n.z * sep),
    separation: sep,
  }];
}
