// Geometry queries for scripting and tooling: raycasts against every body
// shape and sphere/point overlap tests. World-space, read-only.
import {
  vec, rotateV, invRotateV, subV, addV, scaleV, dotV, lengthV, normalizeV,
} from './math.js';
import { hullForShape, closestPointOnHull } from './convex.js';

const UP = vec(0, 1, 0);

function bodySegment(body, outA, outB) {
  rotateV(outA, body.quat, UP);
  const ax = outA.x * body.shape.halfLength;
  const ay = outA.y * body.shape.halfLength;
  const az = outA.z * body.shape.halfLength;
  outA.x = body.pos.x - ax; outA.y = body.pos.y - ay; outA.z = body.pos.z - az;
  outB.x = body.pos.x + ax; outB.y = body.pos.y + ay; outB.z = body.pos.z + az;
}

function hit(out, body, t, point, normal) {
  out.body = body;
  out.distance = t;
  out.point = point;
  out.normal = normal;
  return out;
}

function raySphere(origin, dir, body, maxDist, out) {
  const c = body.pos;
  const ox = origin.x - c.x;
  const oy = origin.y - c.y;
  const oz = origin.z - c.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const cc = ox * ox + oy * oy + oz * oz - body.shape.radius * body.shape.radius;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  let t = -b - s;
  if (t < 0) t = -b + s;
  if (t < 0 || t > maxDist) return null;
  const p = vec(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t);
  const n = normalizeV(vec(), subV(vec(), p, c));
  return hit(out, body, t, p, n);
}

// Local-space axis-aligned slab test for boxes.
function rayBox(origin, dir, body, maxDist, out) {
  const h = body.shape.halfExtents;
  const o = invRotateV(vec(), body.quat, subV(vec(), origin, body.pos));
  const d = invRotateV(vec(), body.quat, dir);
  const ext = [h.x, h.y, h.z];
  const org = [o.x, o.y, o.z];
  const dr = [d.x, d.y, d.z];
  let tmin = 0;
  let tmax = maxDist;
  let axis = -1;
  let sign = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dr[i]) < 1e-9) {
      if (org[i] < -ext[i] || org[i] > ext[i]) return null;
    } else {
      let t1 = (-ext[i] - org[i]) / dr[i];
      let t2 = (ext[i] - org[i]) / dr[i];
      let s = -1;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (axis < 0) return null;
  const p = vec(origin.x + dir.x * tmin, origin.y + dir.y * tmin, origin.z + dir.z * tmin);
  const localN = vec(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
  const n = rotateV(vec(), body.quat, localN);
  return hit(out, body, tmin, p, n);
}

function rayHull(origin, dir, body, maxDist, out) {
  const hull = hullForShape(body.shape);
  if (!hull) return null;
  const o = invRotateV(vec(), body.quat, subV(vec(), origin, body.pos));
  const d = invRotateV(vec(), body.quat, dir);
  let tEnter = 0;
  let tExit = maxDist;
  let enterNormal = null;
  for (const face of hull.faces) {
    const n = face.normal;
    const v0 = hull.vertices[face.loop[0]];
    const denom = dotV(n, d);
    const dist = dotV(n, subV(vec(), v0, o));
    if (Math.abs(denom) < 1e-9) {
      if (dist < 0) return null;
      continue;
    }
    const t = dist / denom;
    if (denom < 0) {
      if (t > tEnter) { tEnter = t; enterNormal = n; }
    } else if (t < tExit) {
      tExit = t;
    }
    if (tEnter > tExit) return null;
  }
  if (!enterNormal || tEnter > maxDist) return null;
  const p = vec(origin.x + dir.x * tEnter, origin.y + dir.y * tEnter, origin.z + dir.z * tEnter);
  const n = rotateV(vec(), body.quat, enterNormal);
  return hit(out, body, tEnter, p, n);
}

function rayCylinder(origin, dir, body, maxDist, out) {
  const r = body.shape.radius;
  const hh = body.shape.halfHeight;
  const o = invRotateV(vec(), body.quat, subV(vec(), origin, body.pos));
  const d = invRotateV(vec(), body.quat, dir);
  let best = Infinity;
  let normal = null;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-9) {
    const b = 2 * (o.x * d.x + o.z * d.z);
    const c = o.x * o.x + o.z * o.z - r * r;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
        if (t < 0 || t >= best) continue;
        const y = o.y + d.y * t;
        if (Math.abs(y) > hh) continue;
        best = t;
        normal = vec((o.x + d.x * t) / r, 0, (o.z + d.z * t) / r);
      }
    }
  }
  if (Math.abs(d.y) > 1e-9) {
    for (const cap of [-hh, hh]) {
      const t = (cap - o.y) / d.y;
      if (t < 0 || t >= best) continue;
      const x = o.x + d.x * t;
      const z = o.z + d.z * t;
      if (x * x + z * z > r * r) continue;
      best = t;
      normal = vec(0, cap > 0 ? 1 : -1, 0);
    }
  }
  if (best > maxDist) return null;
  const p = vec(origin.x + dir.x * best, origin.y + dir.y * best, origin.z + dir.z * best);
  return hit(out, body, best, p, rotateV(vec(), body.quat, normal));
}

function rayCapsule(origin, dir, body, maxDist, out) {
  const r = body.shape.radius;
  const hl = body.shape.halfLength;
  const o = invRotateV(vec(), body.quat, subV(vec(), origin, body.pos));
  const d = invRotateV(vec(), body.quat, dir);
  let best = Infinity;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-9) {
    const b = 2 * (o.x * d.x + o.z * d.z);
    const c = o.x * o.x + o.z * o.z - r * r;
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      for (const t of [(-b - s) / (2 * a), (-b + s) / (2 * a)]) {
        if (t < 0 || t >= best) continue;
        const y = o.y + d.y * t;
        if (Math.abs(y) > hl) continue;
        best = t;
      }
    }
  }
  for (const cap of [-hl, hl]) {
    const ox = o.x;
    const oy = o.y - cap;
    const oz = o.z;
    const b = ox * d.x + oy * d.y + oz * d.z;
    const cc = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - cc;
    if (disc < 0) continue;
    const s = Math.sqrt(disc);
    for (const t of [-b - s, -b + s]) {
      if (t < 0 || t >= best) continue;
      const y = o.y + d.y * t;
      if (cap > 0 ? y < hl : y > -hl) continue;
      best = t;
    }
  }
  if (best > maxDist) return null;
  const p = vec(origin.x + dir.x * best, origin.y + dir.y * best, origin.z + dir.z * best);
  const local = invRotateV(vec(), body.quat, subV(vec(), p, body.pos));
  const cy = Math.max(-hl, Math.min(hl, local.y));
  const nLocal = normalizeV(vec(), vec(local.x, local.y - cy, local.z));
  return hit(out, body, best, p, rotateV(vec(), body.quat, nLocal));
}

const _hit = { body: null, distance: 0, point: null, normal: null };

export function raycastBodies(bodies, origin, direction, maxDist = 100, opts = {}) {
  const dir = normalizeV(vec(), direction);
  const o = vec(origin.x, origin.y, origin.z);
  const includeStatic = opts.includeStatic !== false;
  const ignore = opts.ignore || null;
  const out = { body: null, distance: 0, point: null, normal: null };
  for (const body of bodies) {
    if (!includeStatic && body.isStatic) continue;
    if (ignore && ignore.has(body.id)) continue;
    let res = null;
    if (body.shape.type === 'sphere') res = raySphere(o, dir, body, maxDist, _hit);
    else if (body.shape.type === 'box') res = rayBox(o, dir, body, maxDist, _hit);
    else if (body.shape.type === 'wedge') res = rayHull(o, dir, body, maxDist, _hit);
    else if (body.shape.type === 'cylinder') res = rayCylinder(o, dir, body, maxDist, _hit);
    else if (body.shape.type === 'capsule') res = rayCapsule(o, dir, body, maxDist, _hit);
    if (res && (!out.body || res.distance < out.distance)) {
      out.body = res.body;
      out.distance = res.distance;
      out.point = res.point;
      out.normal = res.normal;
    }
  }
  return out.body ? out : null;
}

export function sphereOverlapsBody(center, radius, body) {
  if (body.shape.type === 'sphere') {
    const d = subV(vec(), center, body.pos);
    return lengthV(d) <= radius + body.shape.radius;
  }
  if (body.shape.type === 'box' || body.shape.type === 'wedge') {
    const res = closestPointOnHull(body, center);
    return res.inside || res.distance <= radius;
  }
  if (body.shape.type === 'capsule') {
    const a = vec();
    const b = vec();
    bodySegment(body, a, b);
    const ab = subV(vec(), b, a);
    const t = Math.max(0, Math.min(1, dotV(subV(vec(), center, a), ab) / Math.max(dotV(ab, ab), 1e-9)));
    const closest = addV(vec(), a, scaleV(vec(), ab, t));
    return lengthV(subV(vec(), center, closest)) <= radius + body.shape.radius;
  }
  // Cylinder: clamp y into the caps, then clamp the radial offset to the side.
  const p = invRotateV(vec(), body.quat, subV(vec(), center, body.pos));
  const r = body.shape.radius;
  const hh = body.shape.halfHeight;
  const inside = Math.abs(p.y) <= hh && p.x * p.x + p.z * p.z <= r * r;
  if (inside) return true;
  const cy = Math.max(-hh, Math.min(hh, p.y));
  const rad = Math.hypot(p.x, p.z);
  const s = rad > r ? r / rad : 1;
  const dx = p.x - p.x * s;
  const dz = p.z - p.z * s;
  const dy = p.y - cy;
  return dx * dx + dy * dy + dz * dz <= radius * radius;
}

export function overlapSphereBodies(bodies, center, radius, opts = {}) {
  const includeStatic = opts.includeStatic !== false;
  const out = [];
  for (const body of bodies) {
    if (!includeStatic && body.isStatic) continue;
    if (sphereOverlapsBody(center, radius, body)) out.push(body);
  }
  return out;
}

export function overlapPointBodies(bodies, point, opts = {}) {
  return overlapSphereBodies(bodies, point, 0, opts);
}
