// Narrowphase dispatch. Every contact point carries its own world normal,
// so mixed sampled contacts (cylinders) stay correct.
import {
  vec, subV, addV, scaleV, dotV, crossV, lengthV, normalizeV, rotateV,
  invRotateV, clamp,
} from './math.js';
import { boxBox } from './boxCollision.js';
import { convexConvex, sphereHull, pointHull } from './convex.js';
import { capsuleSegment, axisOf } from './shapes.js';

const CONTACT_MARGIN = 0.01;
const _l = vec();
const _w = vec();
const _n = vec();
const _p = vec();

function pointContact(normal, pa, pb, separation) {
  return { normal, pa, pb, separation };
}

function closestPointOnSegment(p, a, b, out) {
  const ab = subV(vec(), b, a);
  const t = clamp(dotV(subV(vec(), p, a), ab) / Math.max(dotV(ab, ab), 1e-9), 0, 1);
  return addV(out, a, scaleV(vec(), ab, t));
}

function closestSegments(p1, q1, p2, q2, out1, out2) {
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
  else if (a <= EPS) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = dotV(d1, r);
    if (e <= EPS) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = dotV(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  out1.x = p1.x + d1.x * s; out1.y = p1.y + d1.y * s; out1.z = p1.z + d1.z * s;
  out2.x = p2.x + d2.x * t; out2.y = p2.y + d2.y * t; out2.z = p2.z + d2.z * t;
}

// Sphere (center, radius) vs OBB. Returned normal points sphere -> box.
function sphereBoxRaw(center, radius, boxBody, margin) {
  const h = boxBody.shape.halfExtents;
  invRotateV(_l, boxBody.quat, subV(vec(), center, boxBody.pos));
  const cx = clamp(_l.x, -h.x, h.x);
  const cy = clamp(_l.y, -h.y, h.y);
  const cz = clamp(_l.z, -h.z, h.z);
  const dx = _l.x - cx;
  const dy = _l.y - cy;
  const dz = _l.z - cz;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (distSq > (radius + margin) * (radius + margin)) return null;

  if (distSq > 1e-10) {
    const dist = Math.sqrt(distSq);
    const closest = addV(vec(), boxBody.pos, rotateV(vec(), boxBody.quat, vec(cx, cy, cz)));
    const n = normalizeV(vec(), subV(vec(), closest, center)); // sphere -> box
    const pa = addV(vec(), center, scaleV(vec(), n, radius));
    return { n, pa, pb: closest, sep: dist - radius };
  }

  // Center inside the box: pick the nearest face and push out of it.
  const ox = h.x - Math.abs(_l.x);
  const oy = h.y - Math.abs(_l.y);
  const oz = h.z - Math.abs(_l.z);
  let outLocal;
  let ov;
  if (ox <= oy && ox <= oz) { outLocal = vec(_l.x >= 0 ? 1 : -1, 0, 0); ov = ox; }
  else if (oy <= oz) { outLocal = vec(0, _l.y >= 0 ? 1 : -1, 0); ov = oy; }
  else { outLocal = vec(0, 0, _l.z >= 0 ? 1 : -1); ov = oz; }
  const outWorld = rotateV(vec(), boxBody.quat, outLocal);
  const n = scaleV(vec(), outWorld, -1);
  const sep = ov - radius;
  const pb = addV(vec(), center, scaleV(vec(), n, sep));
  return { n, pa: vec(center.x, center.y, center.z), pb, sep };
}

function sphereSphere(a, b, margin) {
  const delta = subV(vec(), b.pos, a.pos);
  const dist = lengthV(delta);
  const minDist = a.shape.radius + b.shape.radius;
  if (dist - minDist > margin) return null;
  const n = dist > 1e-6 ? scaleV(vec(), delta, 1 / dist) : vec(1, 0, 0);
  const pa = addV(vec(), a.pos, scaleV(vec(), n, a.shape.radius));
  const pb = addV(vec(), b.pos, scaleV(vec(), n, -b.shape.radius));
  return [pointContact(n, pa, pb, dist - minDist)];
}

function capsuleSphere(capsuleBody, sphereBody, margin) {
  capsuleSegment(_p, _w, capsuleBody.shape, capsuleBody.pos, capsuleBody.quat);
  const cp = closestPointOnSegment(sphereBody.pos, _p, _w, vec());
  const delta = subV(vec(), sphereBody.pos, cp);
  const dist = lengthV(delta);
  const sep = dist - capsuleBody.shape.radius - sphereBody.shape.radius;
  if (sep > margin) return null;
  const n = dist > 1e-6 ? scaleV(vec(), delta, 1 / dist) : vec(0, 1, 0);
  const pa = addV(vec(), cp, scaleV(vec(), n, capsuleBody.shape.radius));
  const pb = addV(vec(), sphereBody.pos, scaleV(vec(), n, -sphereBody.shape.radius));
  return [pointContact(n, pa, pb, sep)];
}

function capsuleCapsule(a, b, margin) {
  capsuleSegment(_p, _w, a.shape, a.pos, a.quat);
  const a0 = vec(_p.x, _p.y, _p.z);
  const a1 = vec(_w.x, _w.y, _w.z);
  capsuleSegment(_p, _w, b.shape, b.pos, b.quat);
  const b0 = vec(_p.x, _p.y, _p.z);
  const b1 = vec(_w.x, _w.y, _w.z);
  const c1 = vec();
  const c2 = vec();
  closestSegments(a0, a1, b0, b1, c1, c2);
  const delta = subV(vec(), c2, c1);
  const dist = lengthV(delta);
  const sep = dist - a.shape.radius - b.shape.radius;
  if (sep > margin) return null;
  const n = dist > 1e-6 ? scaleV(vec(), delta, 1 / dist) : vec(0, 1, 0);
  const pa = addV(vec(), c1, scaleV(vec(), n, a.shape.radius));
  const pb = addV(vec(), c2, scaleV(vec(), n, -b.shape.radius));
  return [pointContact(n, pa, pb, sep)];
}

// Three sphere samples along the capsule segment vs the box.
function capsuleBox(capsuleBody, boxBody, margin) {
  capsuleSegment(_p, _w, capsuleBody.shape, capsuleBody.pos, capsuleBody.quat);
  const points = [];
  for (const t of [0, 0.5, 1]) {
    const center = addV(vec(), _p, scaleV(vec(), subV(vec(), _w, _p), t));
    const raw = sphereBoxRaw(center, capsuleBody.shape.radius, boxBody, margin);
    if (!raw) continue;
    points.push(pointContact(raw.n, raw.pa, raw.pb, raw.sep));
  }
  points.sort((x, y) => x.separation - y.separation);
  return points.slice(0, 3);
}

function sphereWedge(sphereBody, wedgeBody, margin) {
  const raw = sphereHull(sphereBody.pos, sphereBody.shape.radius, wedgeBody, margin);
  return raw ? [pointContact(raw.n, raw.pa, raw.pb, raw.sep)] : null;
}

function capsuleWedge(capsuleBody, wedgeBody, margin) {
  capsuleSegment(_p, _w, capsuleBody.shape, capsuleBody.pos, capsuleBody.quat);
  const points = [];
  for (const t of [0, 0.5, 1]) {
    const center = addV(vec(), _p, scaleV(vec(), subV(vec(), _w, _p), t));
    const raw = sphereHull(center, capsuleBody.shape.radius, wedgeBody, margin);
    if (!raw) continue;
    points.push(pointContact(raw.n, raw.pa, raw.pb, raw.sep));
  }
  points.sort((x, y) => x.separation - y.separation);
  return points.slice(0, 3);
}

function prismPrism(a, b, margin) {
  const m = convexConvex(a, b, margin);
  if (!m) return null;
  return {
    normal: m.normal,
    points: m.points.map((p) => pointContact(m.normal, p.pa, p.pb, p.separation)),
  };
}

// Point (zero-radius sample) vs any shape. Normal points sample -> shape.
function pointVsBody(p, body, margin) {
  const shape = body.shape;
  if (shape.type === 'sphere') {
    const delta = subV(vec(), body.pos, p);
    const dist = lengthV(delta);
    if (dist > shape.radius + margin) return null;
    const n = dist > 1e-6 ? scaleV(vec(), delta, 1 / dist) : vec(0, 1, 0);
    const pb = addV(vec(), body.pos, scaleV(vec(), n, -shape.radius));
    return pointContact(n, vec(p.x, p.y, p.z), pb, dist - shape.radius);
  }
  if (shape.type === 'capsule') {
    capsuleSegment(_p, _w, shape, body.pos, body.quat);
    const cp = closestPointOnSegment(p, _p, _w, vec());
    const delta = subV(vec(), cp, p);
    const dist = lengthV(delta);
    if (dist > shape.radius + margin) return null;
    const n = dist > 1e-6 ? scaleV(vec(), delta, 1 / dist) : vec(0, 1, 0);
    const pb = addV(vec(), cp, scaleV(vec(), n, -shape.radius));
    return pointContact(n, vec(p.x, p.y, p.z), pb, dist - shape.radius);
  }
  if (shape.type === 'box') {
    const h = shape.halfExtents;
    invRotateV(_l, body.quat, subV(vec(), p, body.pos));
    const cx = clamp(_l.x, -h.x, h.x);
    const cy = clamp(_l.y, -h.y, h.y);
    const cz = clamp(_l.z, -h.z, h.z);
    const dx = _l.x - cx;
    const dy = _l.y - cy;
    const dz = _l.z - cz;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > margin * margin) return null;
    if (distSq > 1e-12) {
      const dist = Math.sqrt(distSq);
      const nOut = normalizeV(vec(), rotateV(vec(), body.quat, vec(dx, dy, dz))); // box -> point
      const pb = addV(vec(), body.pos, rotateV(vec(), body.quat, vec(cx, cy, cz)));
      return pointContact(scaleV(vec(), nOut, -1), vec(p.x, p.y, p.z), pb, dist);
    }
    const ox = h.x - Math.abs(_l.x);
    const oy = h.y - Math.abs(_l.y);
    const oz = h.z - Math.abs(_l.z);
    let outLocal;
    let ov;
    if (ox <= oy && ox <= oz) { outLocal = vec(_l.x >= 0 ? 1 : -1, 0, 0); ov = ox; }
    else if (oy <= oz) { outLocal = vec(0, _l.y >= 0 ? 1 : -1, 0); ov = oy; }
    else { outLocal = vec(0, 0, _l.z >= 0 ? 1 : -1); ov = oz; }
    const nOut = rotateV(vec(), body.quat, outLocal);
    const n = scaleV(vec(), nOut, -1);
    const pb = addV(vec(), p, scaleV(vec(), n, -ov));
    return pointContact(n, vec(p.x, p.y, p.z), pb, -ov);
  }
  if (shape.type === 'wedge') {
    const raw = pointHull(p, body, margin);
    return raw ? pointContact(raw.n, raw.pa, raw.pb, raw.sep) : null;
  }
  // cylinder
  const hh = shape.halfHeight;
  const r = shape.radius;
  invRotateV(_l, body.quat, subV(vec(), p, body.pos));
  const rad = Math.hypot(_l.x, _l.z);
  const insideRad = rad <= r;
  const insideY = Math.abs(_l.y) <= hh;
  if (insideRad && insideY) {
    const radial = r - rad;
    const cap = hh - Math.abs(_l.y);
    let outLocal;
    let faceLocal;
    let ov;
    if (radial <= cap) {
      outLocal = rad > 1e-6 ? vec(_l.x / rad, 0, _l.z / rad) : vec(1, 0, 0);
      faceLocal = vec(outLocal.x * r, _l.y, outLocal.z * r);
      ov = radial;
    } else {
      outLocal = vec(0, _l.y >= 0 ? 1 : -1, 0);
      faceLocal = vec(_l.x, outLocal.y * hh, _l.z);
      ov = cap;
    }
    const n = scaleV(vec(), rotateV(vec(), body.quat, outLocal), -1);
    const pb = addV(vec(), p, scaleV(vec(), n, -ov));
    return pointContact(n, vec(p.x, p.y, p.z), pb, -ov);
  }
  const sx = rad > r ? (_l.x / rad) * r : _l.x;
  const sz = rad > r ? (_l.z / rad) * r : _l.z;
  const cy = clamp(_l.y, -hh, hh);
  const closestLocal = vec(sx, cy, sz);
  const delta = subV(vec(), _l, closestLocal);
  const dist = lengthV(delta);
  if (dist > margin) return null;
  if (dist > 1e-9) {
    const nOut = normalizeV(vec(), rotateV(vec(), body.quat, delta)); // cylinder -> point
    const pb = addV(vec(), body.pos, rotateV(vec(), body.quat, closestLocal));
    return pointContact(scaleV(vec(), nOut, -1), vec(p.x, p.y, p.z), pb, dist);
  }
  return null;
}

function cylinderSamples(cylBody, otherBody, margin) {
  const shape = cylBody.shape;
  const points = [];
  const count = 12;
  for (let ring = -1; ring <= 1; ring++) {
    const y = ring * shape.halfHeight;
    const ringCenter = addV(vec(), cylBody.pos, rotateV(vec(), cylBody.quat, vec(0, y, 0)));
    for (let k = 0; k < count; k++) {
      const angle = (k / count) * Math.PI * 2 + (ring + 1) * 0.13;
      const local = vec(Math.cos(angle) * shape.radius, y, Math.sin(angle) * shape.radius);
      const sample = addV(vec(), cylBody.pos, rotateV(vec(), cylBody.quat, local));
      const c = pointVsBody(sample, otherBody, margin);
      if (c) points.push(c);
    }
    // Guarantee a true lowest point per ring so flat floors make contact.
    const low = vec(ringCenter.x, ringCenter.y - shape.radius, ringCenter.z);
    const c = pointVsBody(low, otherBody, margin);
    if (c) points.push(c);
  }
  points.sort((x, y) => x.separation - y.separation);
  return points.slice(0, 4);
}

function flipContacts(points) {
  return points.map((c) => pointContact(
    scaleV(vec(), c.normal, -1),
    vec(c.pb.x, c.pb.y, c.pb.z),
    vec(c.pa.x, c.pa.y, c.pa.z),
    c.separation,
  ));
}

// Returns { normal, points:[{normal, pa, pb, separation}] } with normals a -> b.
export function collide(a, b, margin = CONTACT_MARGIN) {
  const ta = a.shape.type;
  const tb = b.shape.type;

  if (ta === 'sphere' && tb === 'sphere') {
    const pts = sphereSphere(a, b, margin);
    return pts ? { points: pts } : null;
  }

  if (ta === 'box' && tb === 'box') {
    const m = boxBox(a, b, margin);
    if (!m) return null;
    return {
      normal: m.normal,
      points: m.points.map((p) => pointContact(m.normal, p.pa, p.pb, p.separation)),
    };
  }

  if (ta === 'sphere' && tb === 'box') {
    const raw = sphereBoxRaw(a.pos, a.shape.radius, b, margin);
    return raw ? { points: [pointContact(raw.n, raw.pa, raw.pb, raw.sep)] } : null;
  }
  if (ta === 'box' && tb === 'sphere') {
    const raw = sphereBoxRaw(b.pos, b.shape.radius, a, margin);
    return raw ? { points: [pointContact(scaleV(vec(), raw.n, -1), raw.pb, raw.pa, raw.sep)] } : null;
  }

  if (ta === 'sphere' && tb === 'wedge') {
    const pts = sphereWedge(a, b, margin);
    return pts ? { points: pts } : null;
  }
  if (ta === 'wedge' && tb === 'sphere') {
    const pts = sphereWedge(b, a, margin);
    return pts ? { points: flipContacts(pts) } : null;
  }
  if (ta === 'capsule' && tb === 'wedge') {
    const pts = capsuleWedge(a, b, margin);
    return pts.length ? { points: pts } : null;
  }
  if (ta === 'wedge' && tb === 'capsule') {
    const pts = capsuleWedge(b, a, margin);
    return pts.length ? { points: flipContacts(pts) } : null;
  }
  if ((ta === 'wedge' || ta === 'box') && (tb === 'wedge' || tb === 'box')) {
    if (ta === 'wedge') return prismPrism(a, b, margin);
    const m = prismPrism(b, a, margin);
    return m ? {
      normal: scaleV(vec(), m.normal, -1),
      points: flipContacts(m.points),
    } : null;
  }

  if (ta === 'capsule' && tb === 'sphere') {
    const pts = capsuleSphere(a, b, margin);
    return pts ? { points: pts } : null;
  }
  if (ta === 'sphere' && tb === 'capsule') {
    const pts = capsuleSphere(b, a, margin);
    return pts ? { points: flipContacts(pts) } : null;
  }
  if (ta === 'capsule' && tb === 'capsule') {
    const pts = capsuleCapsule(a, b, margin);
    return pts ? { points: pts } : null;
  }
  if (ta === 'capsule' && tb === 'box') {
    const pts = capsuleBox(a, b, margin);
    return pts.length ? { points: pts } : null;
  }
  if (ta === 'box' && tb === 'capsule') {
    const pts = capsuleBox(b, a, margin);
    return pts.length ? { points: flipContacts(pts) } : null;
  }

  // Cylinder paths use surface sampling with per-point normals.
  if (ta === 'cylinder' || tb === 'cylinder') {
    let points = [];
    if (ta === 'cylinder' && tb === 'cylinder') {
      points = [...cylinderSamples(a, b, margin), ...flipContacts(cylinderSamples(b, a, margin))];
    } else if (ta === 'cylinder') {
      points = cylinderSamples(a, b, margin);
    } else {
      points = flipContacts(cylinderSamples(b, a, margin));
    }
    if (!points.length) return null;
    points.sort((x, y) => x.separation - y.separation);
    return { points: points.slice(0, 4) };
  }

  return null;
}
