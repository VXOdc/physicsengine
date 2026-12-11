// Sequential-impulse contact solver with warm starting and split position correction.
import {
  vec, crossV, dotV, scaleV, setV, applyInvInertia, qMulTo, qNormalize,
  quat, lengthV, rotateV, invRotateV,
} from './math.js';

const _t1 = vec();
const _t2 = vec();
const _t3 = vec();
const _t4 = vec();
const _dv = vec();
const _p = vec();
const _armA = vec();
const _armB = vec();
const _dq = quat();
const _zero = vec();
const _la = vec();
const _lb = vec();

const RESTITUTION_THRESHOLD = 0.5;
const SLOP = 0.005;
const POSITION_BETA = 0.3;
const MAX_CORRECTION = 0.2;
// Contact anchors are stored in body-local space, which makes them stable
// feature ids: while two bodies stay in contact their local anchors barely
// change even as the pair drifts through the world. Matching on the combined
// local-anchor distance survives depth-sorting, rotation and travel.
const WARM_MATCH_LOCAL = 0.03;

function effInvMass(body) {
  return body.isStatic || body.sleeping ? 0 : body.invMass;
}

function massAlong(a, b, rA, rB, dir) {
  let k = effInvMass(a) + effInvMass(b);
  if (!a.isStatic && !a.sleeping) {
    crossV(_t1, rA, dir);
    applyInvInertia(_t2, a.quat, a.invInertia, _t1);
    k += dotV(_t1, _t2);
  }
  if (!b.isStatic && !b.sleeping) {
    crossV(_t1, rB, dir);
    applyInvInertia(_t2, b.quat, b.invInertia, _t1);
    k += dotV(_t1, _t2);
  }
  return k;
}

export function applyImpulsePair(a, b, rA, rB, p) {
  if (!a.isStatic && !a.sleeping) {
    a.vel.x -= p.x * a.invMass;
    a.vel.y -= p.y * a.invMass;
    a.vel.z -= p.z * a.invMass;
    crossV(_t1, rA, p);
    applyInvInertia(_t2, a.quat, a.invInertia, _t1);
    a.angVel.x -= _t2.x;
    a.angVel.y -= _t2.y;
    a.angVel.z -= _t2.z;
  }
  if (!b.isStatic && !b.sleeping) {
    b.vel.x += p.x * b.invMass;
    b.vel.y += p.y * b.invMass;
    b.vel.z += p.z * b.invMass;
    crossV(_t1, rB, p);
    applyInvInertia(_t2, b.quat, b.invInertia, _t1);
    b.angVel.x += _t2.x;
    b.angVel.y += _t2.y;
    b.angVel.z += _t2.z;
  }
}

function rotateBodyBy(body, rx, ry, rz) {
  _dq.x = rx * 0.5; _dq.y = ry * 0.5; _dq.z = rz * 0.5; _dq.w = 1;
  qMulTo(_dq, _dq, body.quat);
  qNormalize(body.quat, _dq);
}

export function applyPositionPair(a, b, rA, rB, p) {
  if (!a.isStatic && !a.sleeping) {
    a.pos.x -= p.x * a.invMass;
    a.pos.y -= p.y * a.invMass;
    a.pos.z -= p.z * a.invMass;
    crossV(_t1, rA, p);
    applyInvInertia(_t2, a.quat, a.invInertia, _t1);
    rotateBodyBy(a, -_t2.x, -_t2.y, -_t2.z);
  }
  if (!b.isStatic && !b.sleeping) {
    b.pos.x += p.x * b.invMass;
    b.pos.y += p.y * b.invMass;
    b.pos.z += p.z * b.invMass;
    crossV(_t1, rB, p);
    applyInvInertia(_t2, b.quat, b.invInertia, _t1);
    rotateBodyBy(b, _t2.x, _t2.y, _t2.z);
  }
}

function tangentBasis(n, t1, t2) {
  if (Math.abs(n.x) > Math.abs(n.y) && Math.abs(n.x) > Math.abs(n.z)) setV(_t3, 1, 0, 0);
  else if (Math.abs(n.y) > Math.abs(n.z)) setV(_t3, 0, 1, 0);
  else setV(_t3, 0, 0, 1);
  crossV(t1, n, _t3);
  if (lengthV(t1) < 1e-6) setV(t1, 1, 0, 0);
  const inv = 1 / lengthV(t1);
  t1.x *= inv; t1.y *= inv; t1.z *= inv;
  crossV(t2, n, t1);
}

// Fill in anchors, tangent basis, effective masses, restitution bias and warm-start impulses.
export function prepareContacts(world) {
  const oldCache = world.contactCache;
  for (const m of world.contacts) {
    const a = m.a;
    const b = m.b;
    const cachedPoints = oldCache.get(`${a.id}:${b.id}`);
    const cacheUsed = cachedPoints ? new Array(cachedPoints.length).fill(false) : null;
    for (let i = 0; i < m.points.length; i++) {
      const pt = m.points[i];
      pt.t1 = pt.t1 || vec();
      pt.t2 = pt.t2 || vec();
      pt.rA = pt.rA || vec();
      pt.rB = pt.rB || vec();
      pt.ra = pt.ra || vec();
      pt.rb = pt.rb || vec();
      pt.ra.x = pt.pa.x - a.pos.x; pt.ra.y = pt.pa.y - a.pos.y; pt.ra.z = pt.pa.z - a.pos.z;
      pt.rb.x = pt.pb.x - b.pos.x; pt.rb.y = pt.pb.y - b.pos.y; pt.rb.z = pt.pb.z - b.pos.z;
      pt.rA.x = pt.ra.x; pt.rA.y = pt.ra.y; pt.rA.z = pt.ra.z;
      pt.rB.x = pt.rb.x; pt.rB.y = pt.rb.y; pt.rB.z = pt.rb.z;
      // Local anchors let the position solver recompute fresh world arms each
      // iteration; reusing one step's arms would re-apply the same correction
      // every pass and over-correct the stack.
      pt.la = pt.la || vec();
      pt.lb = pt.lb || vec();
      invRotateV(pt.la, a.quat, pt.ra);
      invRotateV(pt.lb, b.quat, pt.rb);
      tangentBasis(pt.normal, pt.t1, pt.t2);
      pt.kNormal = Math.max(massAlong(a, b, pt.rA, pt.rB, pt.normal), 1e-9);
      pt.kT1 = Math.max(massAlong(a, b, pt.rA, pt.rB, pt.t1), 1e-9);
      pt.kT2 = Math.max(massAlong(a, b, pt.rA, pt.rB, pt.t2), 1e-9);

      // Approach speed at the start of the step (before gravity), used to set
      // a per-step restitution target that does not inject energy.
      const av = a.isStatic || a.sleeping ? _zero : a.vel0;
      const bv = b.isStatic || b.sleeping ? _zero : b.vel0;
      const aw = a.isStatic || a.sleeping ? _zero : a.angVel0;
      const bw = b.isStatic || b.sleeping ? _zero : b.angVel0;
      _dv.x = (bv.x + bw.y * pt.rB.z - bw.z * pt.rB.y) -
        (av.x + aw.y * pt.rA.z - aw.z * pt.rA.y);
      _dv.y = (bv.y + bw.z * pt.rB.x - bw.x * pt.rB.z) -
        (av.y + aw.z * pt.rA.x - aw.x * pt.rA.z);
      _dv.z = (bv.z + bw.x * pt.rB.y - bw.y * pt.rB.x) -
        (av.z + aw.x * pt.rA.y - aw.y * pt.rA.x);
      const vn = dotV(_dv, pt.normal);
      const e = m.restitution;
      // Speculative points may still be separated: allow approach only fast
      // enough to close the gap this step. Restitution waits for real touch.
      const speculative = pt.separation > 0.005;
      pt.restBias = !speculative && vn < -RESTITUTION_THRESHOLD && e > 0 ? -e * vn : 0;
      pt.bias = pt.restBias - (speculative ? pt.separation / world.fixedDt : 0);
      pt.speculative = speculative;

      let cached = null;
      if (pt.restBias <= 0 && !speculative && cachedPoints) {
        invRotateV(_la, a.quat, pt.ra);
        invRotateV(_lb, b.quat, pt.rb);
        let bestD = WARM_MATCH_LOCAL * WARM_MATCH_LOCAL;
        for (let j = 0; j < cachedPoints.length; j++) {
          if (cacheUsed[j]) continue;
          const c = cachedPoints[j];
          const dx = c.lax - _la.x;
          const dy = c.lay - _la.y;
          const dz = c.laz - _la.z;
          const ex = c.lbx - _lb.x;
          const ey = c.lby - _lb.y;
          const ez = c.lbz - _lb.z;
          const d = dx * dx + dy * dy + dz * dz + ex * ex + ey * ey + ez * ez;
          if (d < bestD) { bestD = d; cached = c; cacheUsed[j] = true; }
        }
      }
      pt.normalImpulse = cached ? cached.n : 0;
      pt.tangent1Impulse = cached ? cached.t1 : 0;
      pt.tangent2Impulse = cached ? cached.t2 : 0;
      pt.noWarm = pt.restBias > 0 || speculative;
    }
  }
}

export function storeImpulses(world) {
  const cache = new Map();
  for (const m of world.contacts) {
    const key = `${m.a.id}:${m.b.id}`;
    let list = cache.get(key);
    if (!list) { list = []; cache.set(key, list); }
    for (const pt of m.points) {
      if (pt.separation > 0.005) continue;
      invRotateV(_la, m.a.quat, pt.ra);
      invRotateV(_lb, m.b.quat, pt.rb);
      list.push({
        lax: _la.x, lay: _la.y, laz: _la.z,
        lbx: _lb.x, lby: _lb.y, lbz: _lb.z,
        n: pt.normalImpulse,
        t1: pt.tangent1Impulse,
        t2: pt.tangent2Impulse,
      });
    }
  }
  world.contactCache = cache;
}

export function warmStartContacts(world) {
  for (const m of world.contacts) {
    const a = m.a;
    const b = m.b;
    for (const pt of m.points) {
      if (pt.noWarm) continue;
      if (pt.normalImpulse === 0 && pt.tangent1Impulse === 0 && pt.tangent2Impulse === 0) continue;
      _p.x = pt.normal.x * pt.normalImpulse + pt.t1.x * pt.tangent1Impulse + pt.t2.x * pt.tangent2Impulse;
      _p.y = pt.normal.y * pt.normalImpulse + pt.t1.y * pt.tangent1Impulse + pt.t2.y * pt.tangent2Impulse;
      _p.z = pt.normal.z * pt.normalImpulse + pt.t1.z * pt.tangent1Impulse + pt.t2.z * pt.tangent2Impulse;
      applyImpulsePair(a, b, pt.rA, pt.rB, _p);
    }
  }
}

function relativeVelocity(a, b, rA, rB, out) {
  out.x = (b.vel.x + b.angVel.y * rB.z - b.angVel.z * rB.y) -
    (a.vel.x + a.angVel.y * rA.z - a.angVel.z * rA.y);
  out.y = (b.vel.y + b.angVel.z * rB.x - b.angVel.x * rB.z) -
    (a.vel.y + a.angVel.z * rA.x - a.angVel.x * rA.z);
  out.z = (b.vel.z + b.angVel.x * rB.y - b.angVel.y * rB.x) -
    (a.vel.z + a.angVel.x * rA.y - a.angVel.y * rA.x);
}

export function solveVelocityIteration(world) {
  for (const m of world.contacts) {
    const { a, b, friction } = m;
    for (const pt of m.points) {
      relativeVelocity(a, b, pt.rA, pt.rB, _dv);
      const vn = dotV(_dv, pt.normal);
      const dJn = (pt.bias - vn) / pt.kNormal;
      const newN = Math.max(pt.normalImpulse + dJn, 0);
      const appliedN = newN - pt.normalImpulse;
      pt.normalImpulse = newN;
      _p.x = pt.normal.x * appliedN; _p.y = pt.normal.y * appliedN; _p.z = pt.normal.z * appliedN;
      applyImpulsePair(a, b, pt.rA, pt.rB, _p);

      relativeVelocity(a, b, pt.rA, pt.rB, _dv);
      const maxF = friction * pt.normalImpulse;
      let vt = dotV(_dv, pt.t1);
      let newT = Math.max(-maxF, Math.min(maxF, pt.tangent1Impulse - vt / pt.kT1));
      let applied = newT - pt.tangent1Impulse;
      pt.tangent1Impulse = newT;
      _p.x = pt.t1.x * applied; _p.y = pt.t1.y * applied; _p.z = pt.t1.z * applied;
      applyImpulsePair(a, b, pt.rA, pt.rB, _p);

      relativeVelocity(a, b, pt.rA, pt.rB, _dv);
      vt = dotV(_dv, pt.t2);
      newT = Math.max(-maxF, Math.min(maxF, pt.tangent2Impulse - vt / pt.kT2));
      applied = newT - pt.tangent2Impulse;
      pt.tangent2Impulse = newT;
      _p.x = pt.t2.x * applied; _p.y = pt.t2.y * applied; _p.z = pt.t2.z * applied;
      applyImpulsePair(a, b, pt.rA, pt.rB, _p);
    }
  }
}

export function solvePositionIteration(world) {
  for (const m of world.contacts) {
    const { a, b } = m;
    for (const pt of m.points) {
      // Rebuild the world-space arms from the local anchors so each iteration
      // sees the penetration left by the previous one instead of replaying
      // the correction captured at contact build time.
      rotateV(_armA, a.quat, pt.la);
      rotateV(_armB, b.quat, pt.lb);
      const sep = (b.pos.x + _armB.x - a.pos.x - _armA.x) * pt.normal.x +
        (b.pos.y + _armB.y - a.pos.y - _armA.y) * pt.normal.y +
        (b.pos.z + _armB.z - a.pos.z - _armA.z) * pt.normal.z;
      if (sep >= 0) continue;
      const C = Math.max(-MAX_CORRECTION, Math.min(0, sep + SLOP));
      if (C >= 0) continue;
      const k = Math.max(massAlong(a, b, _armA, _armB, pt.normal), 1e-9);
      const lambda = (-C * POSITION_BETA) / k;
      _p.x = pt.normal.x * lambda; _p.y = pt.normal.y * lambda; _p.z = pt.normal.z * lambda;
      applyPositionPair(a, b, _armA, _armB, _p);
    }
  }
}
