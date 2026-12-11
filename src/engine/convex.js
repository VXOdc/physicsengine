// Convex polyhedron support used by the triangular-prism ("wedge") body.
// Hulls are precomputed in local space (vertices, outward face loops, unique
// edge directions, unit inertia) and transformed per contact query. SAT uses
// face normals plus edge-direction cross products; contact points come from
// clipping the incident face against the reference face.
import {
  vec, subV, addV, scaleV, dotV, crossV, lengthV, normalizeV, rotateV,
} from './math.js';

const hullCache = new Map();
const CONTACT_MARGIN = 0.01;

function faceNormal(vertices, loop) {
  // Newell's method: robust for planar quads and triangles.
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = vertices[loop[i]];
    const b = vertices[loop[(i + 1) % loop.length]];
    x += (a.y - b.y) * (a.z + b.z);
    y += (a.z - b.z) * (a.x + b.x);
    z += (a.x - b.x) * (a.y + b.y);
  }
  return normalizeV(vec(), vec(x, y, z));
}

function massProperties(vertices, faces) {
  let volume = 0;
  let cx = 0, cy = 0, cz = 0;
  let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;

  for (const loop of faces) {
    for (let i = 1; i < loop.length - 1; i++) {
      const a = vertices[loop[0]];
      const b = vertices[loop[i]];
      const c = vertices[loop[i + 1]];
      const vol = dotV(a, crossV(vec(), b, c)) / 6;
      volume += vol;
      const sx = a.x + b.x + c.x;
      const sy = a.y + b.y + c.y;
      const sz = a.z + b.z + c.z;
      cx += vol * sx * 0.25;
      cy += vol * sy * 0.25;
      cz += vol * sz * 0.25;
      const k = vol / 20;
      xx += k * (a.x * a.x + b.x * b.x + c.x * c.x + sx * sx);
      yy += k * (a.y * a.y + b.y * b.y + c.y * c.y + sy * sy);
      zz += k * (a.z * a.z + b.z * b.z + c.z * c.z + sz * sz);
      xy += k * (a.x * a.y + b.x * b.y + c.x * c.y + sx * sy);
      xz += k * (a.x * a.z + b.x * b.z + c.x * c.z + sx * sz);
      yz += k * (a.y * a.z + b.y * b.z + c.y * c.z + sy * sz);
    }
  }
  if (Math.abs(volume) < 1e-9) return { volume: 0, inertia: vec(1, 1, 1) };
  cx /= volume;
  cy /= volume;
  cz /= volume;

  // Move the second-moment integrals to the centroid.
  const ixx = (yy + zz) - volume * (cy * cy + cz * cz);
  const iyy = (xx + zz) - volume * (cx * cx + cz * cz);
  const izz = (xx + yy) - volume * (cx * cx + cy * cy);
  // Inertia per unit mass (mass = density * volume).
  return {
    volume,
    center: vec(cx, cy, cz),
    inertia: vec(ixx / volume, iyy / volume, izz / volume),
  };
}

function makeHull(vertices, faces) {
  const loops = faces.map((loop) => [...loop]);
  const normals = loops.map((loop) => faceNormal(vertices, loop));
  const edges = [];
  const edgeDirs = [];
  for (const loop of loops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      const dir = normalizeV(vec(), subV(vec(), vertices[b], vertices[a]));
      const dup = edgeDirs.some((d) => Math.abs(dotV(d, dir)) > 0.9999);
      if (dup) continue;
      edgeDirs.push(dir);
      edges.push({ a, b, dir });
    }
  }
  let radius = 0;
  for (const v of vertices) radius = Math.max(radius, lengthV(v));
  const props = massProperties(vertices, loops);
  return {
    vertices,
    faces: loops.map((loop, i) => ({ loop, normal: normals[i] })),
    edges,
    edgeDirs,
    radius,
    volume: props.volume,
    inertia: props.inertia,
  };
}

function boxHull(h) {
  const x = h.x, y = h.y, z = h.z;
  return makeHull(
    [
      vec(-x, -y, -z), vec(x, -y, -z), vec(x, y, -z), vec(-x, y, -z),
      vec(-x, -y, z), vec(x, -y, z), vec(x, y, z), vec(-x, y, z),
    ],
    [
      [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4],
      [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5],
    ],
  );
}

function wedgeHull(h) {
  const x = h.x, z = h.z;
  const yb = -h.y * 2 / 3;
  const ya = h.y * 4 / 3;
  return makeHull(
    [
      vec(-x, yb, -z), vec(x, yb, -z), vec(0, ya, -z),
      vec(-x, yb, z), vec(x, yb, z), vec(0, ya, z),
    ],
    [
      [0, 2, 1], [3, 4, 5], [0, 1, 4, 3],
      [1, 2, 5, 4], [2, 0, 3, 5],
    ],
  );
}

export function hullForShape(shape) {
  if (shape.type === 'box') {
    const h = shape.halfExtents;
    const key = `b:${h.x}:${h.y}:${h.z}`;
    let hull = hullCache.get(key);
    if (!hull) { hull = boxHull(h); hullCache.set(key, hull); }
    return hull;
  }
  if (shape.type === 'wedge') {
    const h = shape.halfExtents;
    const key = `w:${h.x}:${h.y}:${h.z}`;
    let hull = hullCache.get(key);
    if (!hull) { hull = wedgeHull(h); hullCache.set(key, hull); }
    return hull;
  }
  return null;
}

function worldHull(body) {
  const hull = hullForShape(body.shape);
  const verts = hull.vertices.map((v) => addV(
    vec(),
    body.pos,
    rotateV(vec(), body.quat, v),
  ));
  return { hull, verts };
}

function intervalOverlap(va, vb, axis) {
  let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
  for (const p of va) {
    const d = dotV(p, axis);
    if (d < amin) amin = d;
    if (d > amax) amax = d;
  }
  for (const p of vb) {
    const d = dotV(p, axis);
    if (d < bmin) bmin = d;
    if (d > bmax) bmax = d;
  }
  return Math.min(amax, bmax) - Math.max(amin, bmin);
}

function faceMostAligned(hull, quat, dir, sign) {
  let best = -Infinity;
  let face = hull.faces[0];
  for (const f of hull.faces) {
    const align = dotV(rotateV(vec(), quat, f.normal), dir) * sign;
    if (align > best) { best = align; face = f; }
  }
  return face;
}

function clipPolygon(poly, point, normal) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = dotV(subV(vec(), p, point), normal);
    const dq = dotV(subV(vec(), q, point), normal);
    const pIn = dp <= 1e-6;
    const qIn = dq <= 1e-6;
    if (pIn) out.push(p);
    if (pIn !== qIn) {
      const t = dp / (dp - dq);
      out.push(vec(
        p.x + (q.x - p.x) * t,
        p.y + (q.y - p.y) * t,
        p.z + (q.z - p.z) * t,
      ));
    }
  }
  return out;
}

function faceContacts(ref, inc, refQuat, incQuat, refOutward, nAB, refIsA, margin) {
  const refFace = faceMostAligned(ref.hull, refQuat, refOutward, 1);
  const incFace = faceMostAligned(inc.hull, incQuat, refOutward, -1);
  let poly = incFace.loop.map((i) => vec(inc.verts[i].x, inc.verts[i].y, inc.verts[i].z));
  const refPoint = ref.verts[refFace.loop[0]];

  for (let k = 0; k < refFace.loop.length; k++) {
    const a = ref.verts[refFace.loop[k]];
    const b = ref.verts[refFace.loop[(k + 1) % refFace.loop.length]];
    const side = normalizeV(vec(), crossV(vec(), subV(vec(), b, a), refOutward));
    poly = clipPolygon(poly, a, side);
    if (!poly.length) break;
  }

  const points = [];
  for (const p of poly) {
    const sep = dotV(subV(vec(), p, refPoint), refOutward);
    if (sep > margin) continue;
    if (points.some((c) => Math.abs(c.separation - sep) < 1e-5 &&
      Math.abs(c.pa.x - p.x) < 1e-4 && Math.abs(c.pa.y - p.y) < 1e-4 && Math.abs(c.pa.z - p.z) < 1e-4)) {
      continue;
    }
    if (refIsA) {
      points.push({
        pa: vec(p.x - nAB.x * sep, p.y - nAB.y * sep, p.z - nAB.z * sep),
        pb: p,
        separation: sep,
      });
    } else {
      points.push({
        pa: p,
        pb: vec(p.x + nAB.x * sep, p.y + nAB.y * sep, p.z + nAB.z * sep),
        separation: sep,
      });
    }
  }
  points.sort((x, y) => x.separation - y.separation);
  return points.slice(0, 4);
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
  else if (a <= EPS) { s = 0; t = clamp01(f / e); }
  else {
    const c = dotV(d1, r);
    if (e <= EPS) { t = 0; s = clamp01(-c / a); }
    else {
      const b = dotV(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp01(-c / a); }
      else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    }
  }
  return {
    c1: vec(p1.x + d1.x * s, p1.y + d1.y * s, p1.z + d1.z * s),
    c2: vec(p2.x + d2.x * t, p2.y + d2.y * t, p2.z + d2.z * t),
  };
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function extremeEdge(verts, hull, dir, along) {
  let best = -Infinity;
  let seg = null;
  for (const e of hull.edges) {
    if (Math.abs(dotV(e.dir, dir)) < 0.999) continue;
    const score = dotV(verts[e.a], along) + dotV(verts[e.b], along);
    if (score > best) { best = score; seg = [verts[e.a], verts[e.b]]; }
  }
  return seg;
}

function edgeContact(a, b, A, B, dirA, dirB, n, overlap) {
  const segA = extremeEdge(A.verts, A.hull, dirA, n);
  const segB = extremeEdge(B.verts, B.hull, dirB, scaleV(vec(), n, -1));
  if (!segA || !segB) return null;
  const { c1, c2 } = closestSegments(segA[0], segA[1], segB[0], segB[1]);
  const mid = vec((c1.x + c2.x) * 0.5, (c1.y + c2.y) * 0.5, (c1.z + c2.z) * 0.5);
  const sep = -overlap;
  return [{
    pa: mid,
    pb: vec(mid.x + n.x * sep, mid.y + n.y * sep, mid.z + n.z * sep),
    separation: sep,
  }];
}

// SAT over both hulls' face normals and edge-direction cross products.
// Normals point from body a to body b.
export function convexConvex(a, b, margin = CONTACT_MARGIN) {
  const A = worldHull(a);
  const B = worldHull(b);
  const delta = subV(vec(), b.pos, a.pos);

  let best = Infinity;
  let kind = 0; // 1 = face of a, 2 = face of b, 3 = edge pair
  let dirA = null;
  let dirB = null;
  const bestAxis = vec();
  const axis = vec();

  for (const f of A.hull.faces) {
    rotateV(axis, a.quat, f.normal);
    normalizeV(axis, axis);
    const overlap = intervalOverlap(A.verts, B.verts, axis);
    if (overlap <= -margin) return null;
    if (overlap < best) {
      best = overlap;
      kind = 1;
      bestAxis.x = axis.x; bestAxis.y = axis.y; bestAxis.z = axis.z;
    }
  }
  for (const f of B.hull.faces) {
    rotateV(axis, b.quat, f.normal);
    normalizeV(axis, axis);
    const overlap = intervalOverlap(A.verts, B.verts, axis);
    if (overlap <= -margin) return null;
    if (overlap < best) {
      best = overlap;
      kind = 2;
      bestAxis.x = axis.x; bestAxis.y = axis.y; bestAxis.z = axis.z;
    }
  }

  const edgesA = A.hull.edgeDirs.map((d) => rotateV(vec(), a.quat, d));
  const edgesB = B.hull.edgeDirs.map((d) => rotateV(vec(), b.quat, d));
  for (let i = 0; i < edgesA.length; i++) {
    for (let j = 0; j < edgesB.length; j++) {
      crossV(axis, edgesA[i], edgesB[j]);
      if (lengthV(axis) < 1e-6) continue;
      normalizeV(axis, axis);
      const overlap = intervalOverlap(A.verts, B.verts, axis);
      if (overlap <= -margin) return null;
      if (overlap < best) {
        best = overlap;
        kind = 3;
        dirA = A.hull.edgeDirs[i];
        dirB = B.hull.edgeDirs[j];
        bestAxis.x = axis.x; bestAxis.y = axis.y; bestAxis.z = axis.z;
      }
    }
  }
  if (!kind) return null;

  const n = vec(bestAxis.x, bestAxis.y, bestAxis.z);
  if (dotV(delta, n) < 0) scaleV(n, n, -1);

  let points = null;
  if (kind === 1) {
    points = faceContacts(A, B, a.quat, b.quat, n, n, true, margin);
  } else if (kind === 2) {
    points = faceContacts(B, A, b.quat, a.quat, scaleV(vec(), n, -1), n, false, margin);
  } else {
    points = edgeContact(a, b, A, B, dirA, dirB, n, best);
  }

  if (!points || !points.length) {
    const mid = vec(
      (a.pos.x + b.pos.x) * 0.5,
      (a.pos.y + b.pos.y) * 0.5,
      (a.pos.z + b.pos.z) * 0.5,
    );
    const sep = -best;
    points = [{
      pa: mid,
      pb: vec(mid.x + n.x * sep, mid.y + n.y * sep, mid.z + n.z * sep),
      separation: sep,
    }];
  }
  return { normal: n, points };
}

function closestPointOnSegment(p, a, b) {
  const ab = subV(vec(), b, a);
  const t = clamp01(dotV(subV(vec(), p, a), ab) / Math.max(dotV(ab, ab), 1e-12));
  return addV(vec(), a, scaleV(vec(), ab, t));
}

function pointInFace(point, verts, face, normal) {
  for (let i = 0; i < face.loop.length; i++) {
    const a = verts[face.loop[i]];
    const b = verts[face.loop[(i + 1) % face.loop.length]];
    const side = crossV(vec(), subV(vec(), b, a), normal);
    if (dotV(subV(vec(), point, a), side) > 1e-6) return false;
  }
  return true;
}

// Closest point on a hull surface to a world point. Handles centers inside
// the hull by projecting onto the nearest face.
export function closestPointOnHull(body, p) {
  const { hull, verts } = worldHull(body);
  let bestDist = Infinity;
  let bestPoint = null;
  let bestNormal = null;
  let inside = true;

  for (const face of hull.faces) {
    const normal = normalizeV(vec(), rotateV(vec(), body.quat, face.normal));
    const p0 = verts[face.loop[0]];
    const s = dotV(subV(vec(), p, p0), normal);
    if (s > 1e-9) inside = false;
    const q = subV(vec(), p, scaleV(vec(), normal, s));
    if (pointInFace(q, verts, face, normal)) {
      const dist = Math.abs(s);
      if (dist < bestDist) {
        bestDist = dist;
        bestPoint = q;
        bestNormal = normal;
      }
    } else {
      for (let i = 0; i < face.loop.length; i++) {
        const a = verts[face.loop[i]];
        const b = verts[face.loop[(i + 1) % face.loop.length]];
        const c = closestPointOnSegment(p, a, b);
        const dist = lengthV(subV(vec(), p, c));
        if (dist < bestDist) {
          bestDist = dist;
          bestPoint = c;
          bestNormal = normal;
        }
      }
    }
  }

  if (!bestPoint) {
    const q = vec(p.x, p.y, p.z);
    return { point: q, distance: 0, normal: vec(0, 1, 0), inside: true };
  }
  // Outward face normal for inside points; computed from the point for
  // outside hits so edge/vertex contacts get a radial normal.
  const out = subV(vec(), p, bestPoint);
  const len = lengthV(out);
  const normal = len > 1e-6 ? scaleV(vec(), out, 1 / len) : bestNormal;
  return {
    point: bestPoint,
    distance: bestDist,
    normal: inside ? bestNormal : normal,
    inside,
  };
}

// Sphere vs convex hull. Normal points sphere -> hull; contact fields match
// the sphere/box path in collision.js.
export function sphereHull(center, radius, body, margin = CONTACT_MARGIN) {
  const res = closestPointOnHull(body, center);
  if (res.inside) {
    let n = subV(vec(), center, res.point);
    const len = lengthV(n);
    n = len > 1e-6 ? scaleV(vec(), n, 1 / len) : scaleV(vec(), res.normal, -1);
    const sep = res.distance - radius;
    return {
      n,
      pa: vec(center.x, center.y, center.z),
      pb: addV(vec(), center, scaleV(vec(), n, sep)),
      sep,
    };
  }
  if (res.distance - radius > margin) return null;
  const delta = subV(vec(), res.point, center);
  const dist = lengthV(delta);
  const sep = dist - radius;
  const n = dist > 1e-6
    ? scaleV(vec(), delta, 1 / dist)
    : scaleV(vec(), res.normal, -1);
  return {
    n,
    pa: addV(vec(), center, scaleV(vec(), n, radius)),
    pb: res.point,
    sep,
  };
}

// Zero-radius point sample vs convex hull (used by cylinder sampling).
export function pointHull(p, body, margin = CONTACT_MARGIN) {
  const res = closestPointOnHull(body, p);
  if (res.inside) {
    const out = subV(vec(), p, res.point);
    const len = lengthV(out);
    const n = len > 1e-6 ? scaleV(vec(), out, 1 / len) : res.normal;
    return {
      n,
      pa: vec(p.x, p.y, p.z),
      pb: addV(vec(), p, scaleV(vec(), n, -res.distance)),
      sep: -res.distance,
    };
  }
  if (res.distance > margin) return null;
  const delta = subV(vec(), res.point, p);
  const dist = lengthV(delta);
  const n = dist > 1e-6 ? scaleV(vec(), delta, 1 / dist) : res.normal;
  return {
    n,
    pa: vec(p.x, p.y, p.z),
    pb: res.point,
    sep: dist,
  };
}

export function hullUnitInertia(shape) {
  const hull = hullForShape(shape);
  return hull ? hull.inertia : null;
}
