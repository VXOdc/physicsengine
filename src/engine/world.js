import {
  vec, copyV, copyQ, dotV, lengthSqV, lengthV, invRotateV, rotateV, qIntegrate,
  clamp,
} from './math.js';
import { mulberry32, range } from './rng.js';
import { Body, clonePose } from './body.js';
import { collide } from './collision.js';
import { shapeAABB, boundingRadius } from './shapes.js';
import {
  prepareContacts, warmStartContacts, solveVelocityIteration, solvePositionIteration,
  storeImpulses,
} from './solver.js';
import { solveJointVelocity, solveJointPosition, createJoint } from './joints.js';
import { raycastBodies, overlapSphereBodies, overlapPointBodies, sphereOverlapsBody } from './queries.js';

const FIXED_DT = 1 / 120;
const GRID_SIZE = 2;
// Speculative contacts: each pair is tested with a margin covering how far
// its surfaces can travel in one step, so fast bodies cannot tunnel.
const BASE_MARGIN = 0.01;
const MAX_BODY_TRAVEL = 0.9;
const SLEEP_LINEAR = 0.008;
const SLEEP_ANGULAR = 0.02;
const SLEEP_TIME = 0.6;
// An awake body only wakes a sleeping neighbour if it is actually moving.
// Without this gate, two settled islands keep waking each other through mere
// contact and a pile never sleeps.
const WAKE_LINEAR = 0.02;
const WAKE_ANGULAR = 0.05;

function bodyTravel(body, h) {
  if (body.isStatic || body.sleeping) return 0;
  const lin = lengthV(body.vel) * h;
  const ang = Math.min(lengthV(body.angVel) * boundingRadius(body.shape), 24) * h;
  return Math.min(lin + ang, MAX_BODY_TRAVEL);
}

// Uses the start-of-step velocity: vel has already been kicked by gravity for
// this step, so every resting body would look like it is moving.
function wakesSleeper(body) {
  return body.vel0.x * body.vel0.x + body.vel0.y * body.vel0.y + body.vel0.z * body.vel0.z > WAKE_LINEAR * WAKE_LINEAR ||
    body.angVel0.x * body.angVel0.x + body.angVel0.y * body.angVel0.y + body.angVel0.z * body.angVel0.z > WAKE_ANGULAR * WAKE_ANGULAR;
}

function pairKey(a, b) {
  return a.id < b.id ? a.id * 100000 + b.id : b.id * 100000 + a.id;
}

function sweepSphereBox(center0, center1, radius, boxBody) {
  const q = boxBody.quat;
  invRotateV(_la, q, { x: center0.x - boxBody.pos.x, y: center0.y - boxBody.pos.y, z: center0.z - boxBody.pos.z });
  invRotateV(_lb, q, { x: center1.x - boxBody.pos.x, y: center1.y - boxBody.pos.y, z: center1.z - boxBody.pos.z });
  const h = boxBody.shape.halfExtents;
  const ex = h.x + radius;
  const ey = h.y + radius;
  const ez = h.z + radius;
  if (Math.abs(_la.x) <= ex && Math.abs(_la.y) <= ey && Math.abs(_la.z) <= ez) return -1;
  const dx = _lb.x - _la.x;
  const dy = _lb.y - _la.y;
  const dz = _lb.z - _la.z;
  let tmin = 0;
  let tmax = 1;
  const orig = [_la.x, _la.y, _la.z];
  const dir = [dx, dy, dz];
  const ext = [ex, ey, ez];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-9) {
      if (orig[i] < -ext[i] || orig[i] > ext[i]) return -1;
    } else {
      let t1 = (-ext[i] - orig[i]) / dir[i];
      let t2 = (ext[i] - orig[i]) / dir[i];
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin > 0 && tmin <= 1 ? tmin : -1;
}

const _la = vec();
const _lb = vec();
const _aabb = { min: vec(), max: vec() };

function relativeVelocity(a, b, rA, rB, out) {
  out.x = (b.vel.x + b.angVel.y * rB.z - b.angVel.z * rB.y) -
    (a.vel.x + a.angVel.y * rA.z - a.angVel.z * rA.y);
  out.y = (b.vel.y + b.angVel.z * rB.x - b.angVel.x * rB.z) -
    (a.vel.y + a.angVel.z * rA.x - a.angVel.x * rA.z);
  out.z = (b.vel.z + b.angVel.x * rB.y - b.angVel.y * rB.x) -
    (a.vel.z + a.angVel.x * rA.y - a.angVel.y * rA.x);
}

const _rv = vec();
const _triggerAABB = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };

export class World {
  constructor(opts = {}) {
    this.seed = opts.seed ?? 1337;
    this.rng = mulberry32(this.seed);
    this.gravity = vec(...(opts.gravity || [0, -9.81, 0]));
    this.fixedDt = opts.fixedDt ?? FIXED_DT;
    this.maxSubSteps = opts.maxSubSteps ?? 8;
    // Tall stacks need more solver passes to redistribute load when a support
    // disappears. At 12 iterations removing one Jenga block collapsed the whole
    // tower; 24 keeps the remaining columns standing and is still ~0.1 ms/step.
    this.velocityIterations = opts.velocityIterations ?? 24;
    this.positionIterations = opts.positionIterations ?? 3;
    this.sleepingEnabled = opts.sleeping !== false;
    this.maxSpeed = opts.maxSpeed ?? 80;
    this.maxAngularSpeed = opts.maxAngularSpeed ?? 32;
    this.bodies = [];
    this.joints = [];
    this.contacts = [];
    this.contactCache = new Map();
    this.springs = new Map();
    this.events = [];
    this.lastImpactEvent = new Map();
    this.triggers = [];
    this.triggerEvents = [];
    this.nextTriggerId = 1;
    this.time = 0;
    this.mdTime = 0;
    this.accumulator = 0;
    this.alpha = 0;
    this.nextId = 0;
    this.stats = { contacts: 0, awake: 0, steps: 0, maxPenetration: 0 };
    this.recording = null;
    this.recordLimit = 7200;
    this._lastImpactKey = new Map();
  }

  addBody(cfg) {
    const body = new Body(cfg, cfg.id ?? this.nextId++);
    if (cfg.id !== undefined) this.nextId = Math.max(this.nextId, cfg.id + 1);
    this.bodies.push(body);
    return body;
  }

  getBody(id) {
    return this.bodies.find((b) => b.id === id);
  }

  removeBody(id) {
    this.bodies = this.bodies.filter((b) => b.id !== id);
    this.joints = this.joints.filter((j) => j.a.id !== id && j.b.id !== id);
    this.springs.delete(id);
    for (const b of this.bodies) b.wake();
  }

  addJoint(joint) {
    this.joints.push(joint);
    joint.a.wake();
    joint.b.wake();
  }

  createBallJoint(a, b, anchorA, anchorB) {
    const joint = createJoint(
      { type: 'ball', aId: a.id, bId: b.id, anchorA: [anchorA.x, anchorA.y, anchorA.z], anchorB: [anchorB.x, anchorB.y, anchorB.z] },
      (id) => this.getBody(id),
    );
    if (joint) this.addJoint(joint);
    return joint;
  }

  wakeBody(id) {
    const body = this.getBody(id);
    if (body) body.wake();
  }

  raycast(origin, direction, maxDist = 100, opts = {}) {
    return raycastBodies(this.bodies, origin, direction, maxDist, opts);
  }

  overlapSphere(center, radius, opts = {}) {
    return overlapSphereBodies(this.bodies, center, radius, opts);
  }

  overlapPoint(point, opts = {}) {
    return overlapPointBodies(this.bodies, point, opts);
  }

  // Trigger volumes report body enter/exit transitions once per fixed step.
  // Pair with drainTriggerEvents() to consume them alongside impact events.
  addTrigger(cfg = {}) {
    const trigger = {
      id: this.nextTriggerId++,
      center: vec(...(cfg.position || [0, 0, 0])),
      radius: cfg.radius ?? 0.75,
      halfExtents: cfg.halfExtents
        ? { x: cfg.halfExtents[0], y: cfg.halfExtents[1], z: cfg.halfExtents[2] }
        : null,
      tag: cfg.tag ?? null,
      inside: new Set(),
    };
    this.triggers.push(trigger);
    return trigger;
  }

  removeTrigger(id) {
    this.triggers = this.triggers.filter((t) => t.id !== id);
    this.triggerEvents = this.triggerEvents.filter((ev) => ev.triggerId !== id);
  }

  updateTriggers() {
    for (const t of this.triggers) {
      const inside = new Set();
      for (const b of this.bodies) {
        if (b.isStatic) continue;
        let hit;
        if (t.halfExtents) {
          shapeAABB(_triggerAABB, b.shape, b.pos, b.quat);
          const h = t.halfExtents;
          hit = _triggerAABB.min.x <= t.center.x + h.x && _triggerAABB.max.x >= t.center.x - h.x &&
            _triggerAABB.min.y <= t.center.y + h.y && _triggerAABB.max.y >= t.center.y - h.y &&
            _triggerAABB.min.z <= t.center.z + h.z && _triggerAABB.max.z >= t.center.z - h.z;
        } else {
          hit = sphereOverlapsBody(t.center, t.radius, b);
        }
        if (hit) inside.add(b.id);
      }
      for (const id of inside) {
        if (!t.inside.has(id) && this.triggerEvents.length < 64) {
          this.triggerEvents.push({ type: 'trigger-enter', triggerId: t.id, tag: t.tag, bodyId: id });
        }
      }
      for (const id of t.inside) {
        if (!inside.has(id) && this.triggerEvents.length < 64) {
          this.triggerEvents.push({ type: 'trigger-exit', triggerId: t.id, tag: t.tag, bodyId: id });
        }
      }
      t.inside = inside;
    }
  }

  drainTriggerEvents() {
    const out = this.triggerEvents;
    this.triggerEvents = [];
    return out;
  }

  setSpring(id, point) {
    const body = this.getBody(id);
    if (!body || body.isStatic) return;
    body.wake();
    this.springs.set(id, { target: vec(point.x, point.y, point.z) });
  }

  clearSpring(id) {
    this.springs.delete(id);
  }

  respawnSeed(seed) {
    this.seed = seed >>> 0;
    this.rng = mulberry32(this.seed);
  }

  random() {
    return this.rng();
  }

  clear() {
    this.bodies = [];
    this.joints = [];
    this.contacts = [];
    this.contactCache.clear();
    this.springs.clear();
    this.events = [];
    this.triggers = [];
    this.triggerEvents = [];
    this.nextTriggerId = 1;
    this.time = 0;
    this.mdTime = 0;
    this.accumulator = 0;
    this.nextId = 0;
    this.recording = null;
    this._lastImpactKey.clear();
  }

  advance(seconds) {
    this.accumulator += Math.min(seconds, 0.1);
    let steps = 0;
    const h = this.fixedDt;
    while (this.accumulator >= h && steps < this.maxSubSteps) {
      this.simulate();
      this.accumulator -= h;
      steps++;
    }
    if (steps >= this.maxSubSteps) this.accumulator = 0;
    this.alpha = this.accumulator / h;
    return steps;
  }

  stepOnce() {
    this.simulate();
    this.alpha = 0;
  }

  simulate() {
    const h = this.fixedDt;
    this.time += h;
    this.events.length = 0;
    this.stats.steps++;

    for (const body of this.bodies) {
      if (body.isStatic) continue;
      clonePose(body);
      body.vel0.x = body.vel.x; body.vel0.y = body.vel.y; body.vel0.z = body.vel.z;
      body.angVel0.x = body.angVel.x; body.angVel0.y = body.angVel.y; body.angVel0.z = body.angVel.z;
      body.impact *= 0.9;
      body.age += h;
    }

    for (const body of this.bodies) {
      if (body.isStatic || body.sleeping) { body.force.x = body.force.y = body.force.z = 0; continue; }
      const spring = this.springs.get(body.id);
      if (spring) {
        const dx = spring.target.x - body.pos.x;
        const dy = spring.target.y - body.pos.y;
        const dz = spring.target.z - body.pos.z;
        const k = 55 * body.mass;
        const d = 16 * body.mass;
        let fx = dx * k - body.vel.x * d;
        let fy = dy * k - body.vel.y * d;
        let fz = dz * k - body.vel.z * d;
        const mag = Math.hypot(fx, fy, fz);
        const maxF = 900 * body.mass;
        if (mag > maxF) { fx *= maxF / mag; fy *= maxF / mag; fz *= maxF / mag; }
        body.force.x += fx; body.force.y += fy; body.force.z += fz;
      }
      body.vel.x += (this.gravity.x + body.force.x * body.invMass) * h;
      body.vel.y += (this.gravity.y + body.force.y * body.invMass) * h;
      body.vel.z += (this.gravity.z + body.force.z * body.invMass) * h;
      body.force.x = body.force.y = body.force.z = 0;

      const speedSq = lengthSqV(body.vel);
      if (speedSq > this.maxSpeed * this.maxSpeed) {
        const s = this.maxSpeed / Math.sqrt(speedSq);
        body.vel.x *= s; body.vel.y *= s; body.vel.z *= s;
      }
      const angSq = lengthSqV(body.angVel);
      if (angSq > this.maxAngularSpeed * this.maxAngularSpeed) {
        const s = this.maxAngularSpeed / Math.sqrt(angSq);
        body.angVel.x *= s; body.angVel.y *= s; body.angVel.z *= s;
      }
    }

    this.buildContacts();

    for (const j of this.joints) {
      if (j.prepare) j.prepare(h);
    }

    if (this.contacts.length) {
      prepareContacts(this);
      warmStartContacts(this);
    }
    for (let i = 0; i < this.velocityIterations; i++) {
      solveVelocityIteration(this);
      solveJointVelocity(this);
    }
    if (this.contacts.length) storeImpulses(this);
    else this.contactCache.clear();

    for (const body of this.bodies) {
      if (body.isStatic || body.sleeping) continue;
      // Trapezoidal (average-velocity) integration keeps the discrete
      // trajectory accurate and prevents elastic bounces from gaining energy.
      const vx = 0.5 * (body.vel0.x + body.vel.x);
      const vy = 0.5 * (body.vel0.y + body.vel.y);
      const vz = 0.5 * (body.vel0.z + body.vel.z);
      body.pos.x += vx * h;
      body.pos.y += vy * h;
      body.pos.z += vz * h;
      qIntegrate(
        body.quat,
        0.5 * (body.angVel0.x + body.angVel.x),
        0.5 * (body.angVel0.y + body.angVel.y),
        0.5 * (body.angVel0.z + body.angVel.z),
        h,
      );
    }

    this.applyCCD();

    for (let i = 0; i < this.positionIterations; i++) {
      solvePositionIteration(this);
      solveJointPosition(this);
    }

    this.applyRollingResistance(h);
    this.updateSleeping(h);
    this.sanitize();
    this.updateTriggers();
    if (this.recording) this.captureFrame();
  }

  // Contact-only rolling drag. Keeps fruit from rolling forever on the desk
  // without damping free-flight spin or altering the frictionless tests.
  applyRollingResistance(h) {
    if (!this.contacts.length) return;
    const touched = new Set();
    for (const m of this.contacts) {
      if (!m.a.isStatic && !m.a.sleeping) touched.add(m.a);
      if (!m.b.isStatic && !m.b.sleeping) touched.add(m.b);
    }
    for (const b of touched) {
      const rf = b.material.rollingFriction || 0;
      if (rf <= 0) continue;
      const angular = Math.exp(-rf * 14 * h);
      b.angVel.x *= angular;
      b.angVel.y *= angular;
      b.angVel.z *= angular;
      const linear = Math.exp(-rf * 2.2 * h);
      b.vel.x *= linear;
      b.vel.z *= linear;
    }
  }

  buildContacts() {
    this.contacts = [];
    const pairs = this.broadphase();
    // Jointed pairs skip collision: pivot blocks overlap their attached part
    // by design, and resolving those overlaps fights the joint every step.
    const connected = new Set();
    for (const j of this.joints) connected.add(pairKey(j.a, j.b));
    let contactCount = 0;
    let maxPenetration = 0;
    for (const pair of pairs) {
      const a = pair[0];
      const b = pair[1];
      if (a.isStatic && b.isStatic) continue;
      if (connected.has(pairKey(a, b))) continue;
      if (a.sleeping && b.sleeping) continue;
      if (a.sleeping && !b.isStatic && !b.sleeping) {
        if (!wakesSleeper(b)) continue;
        a.wake();
      }
      if (b.sleeping && !a.isStatic && !a.sleeping) {
        if (!wakesSleeper(a)) continue;
        b.wake();
      }
      if (a.sleeping || b.sleeping) continue;

      const margin = BASE_MARGIN + bodyTravel(a, this.fixedDt) + bodyTravel(b, this.fixedDt);
      const m = collide(a, b, margin);
      if (!m) continue;
      m.a = a;
      m.b = b;
      m.friction = Math.sqrt(a.material.friction * b.material.friction);
      m.restitution = Math.max(a.material.restitution, b.material.restitution);
      this.contacts.push(m);
      contactCount += m.points.length;
      for (const pt of m.points) {
        if (pt.separation < 0) maxPenetration = Math.max(maxPenetration, -pt.separation);
      }

      let bestSpeed = 0;
      let bestPoint = null;
      for (const pt of m.points) {
        if (pt.separation > 0.02) continue;
        const rA = { x: pt.pa.x - a.pos.x, y: pt.pa.y - a.pos.y, z: pt.pa.z - a.pos.z };
        const rB = { x: pt.pb.x - b.pos.x, y: pt.pb.y - b.pos.y, z: pt.pb.z - b.pos.z };
        relativeVelocity(a, b, rA, rB, _rv);
        const vn = dotV(_rv, pt.normal);
        if (vn < -bestSpeed) { bestSpeed = -vn; bestPoint = pt; }
      }
      if (bestSpeed > 1.4 && bestPoint) {
        const key = pairKey(a, b);
        const last = this.lastImpactEvent.get(key) ?? -Infinity;
        if (this.time - last > 0.1) {
          this.lastImpactEvent.set(key, this.time);
          a.impact = Math.min(1, a.impact + bestSpeed / 16);
          b.impact = Math.min(1, b.impact + bestSpeed / 16);
          if (this.events.length < 8) {
            this.events.push({
              speed: bestSpeed,
              x: (bestPoint.pa.x + bestPoint.pb.x) * 0.5,
              y: (bestPoint.pa.y + bestPoint.pb.y) * 0.5,
              z: (bestPoint.pa.z + bestPoint.pb.z) * 0.5,
              nx: bestPoint.normal.x,
              ny: bestPoint.normal.y,
              nz: bestPoint.normal.z,
              a: a.id,
              b: b.id,
            });
          }
        }
      }
    }
    this.stats.contacts = contactCount;
    this.stats.maxPenetration = maxPenetration;
  }

  broadphase() {
    const cells = new Map();
    const seen = new Set();
    const pairs = [];
    const size = GRID_SIZE;
    for (const body of this.bodies) {
      shapeAABB(_aabb, body.shape, body.pos, body.quat);
      const pad = 0.03 + bodyTravel(body, this.fixedDt);
      const minX = Math.floor((_aabb.min.x - pad) / size);
      const maxX = Math.floor((_aabb.max.x + pad) / size);
      const minY = Math.floor((_aabb.min.y - pad) / size);
      const maxY = Math.floor((_aabb.max.y + pad) / size);
      const minZ = Math.floor((_aabb.min.z - pad) / size);
      const maxZ = Math.floor((_aabb.max.z + pad) / size);
      for (let x = minX; x <= maxX; x++) {
        for (let y = minY; y <= maxY; y++) {
          for (let z = minZ; z <= maxZ; z++) {
            // Nested integer maps avoid allocating "x,y,z" strings every step.
            let plane = cells.get(x);
            if (!plane) { plane = new Map(); cells.set(x, plane); }
            let row = plane.get(y);
            if (!row) { row = new Map(); plane.set(y, row); }
            let bucket = row.get(z);
            if (!bucket) { bucket = []; row.set(z, bucket); }
            for (const other of bucket) {
              if (other.id === body.id) continue;
              const pk = pairKey(body, other);
              if (seen.has(pk)) continue;
              seen.add(pk);
              pairs.push(other.id < body.id ? [other, body] : [body, other]);
            }
            bucket.push(body);
          }
        }
      }
    }
    return pairs;
  }

  applyCCD() {
    const statics = this.bodies.filter((b) => b.isStatic && b.shape.type === 'box');
    if (!statics.length) return;
    for (const body of this.bodies) {
      if (body.isStatic || body.sleeping || body.shape.type !== 'sphere') continue;
      if (lengthSqV(body.vel) < 4) continue;
      let bestT = 2;
      for (const sb of statics) {
        const t = sweepSphereBox(body.prevPos, body.pos, body.shape.radius, sb);
        if (t >= 0 && t < bestT) bestT = t;
      }
      if (bestT < 1 && bestT > 0) {
        const t = Math.max(0, bestT - 0.0005);
        body.pos.x = body.prevPos.x + (body.pos.x - body.prevPos.x) * t;
        body.pos.y = body.prevPos.y + (body.pos.y - body.prevPos.y) * t;
        body.pos.z = body.prevPos.z + (body.pos.z - body.prevPos.z) * t;
      }
    }
  }

  updateSleeping(h) {
    const dynamic = this.bodies.filter((b) => !b.isStatic);
    this.stats.awake = dynamic.reduce((n, b) => n + (b.sleeping ? 0 : 1), 0);
    if (!this.sleepingEnabled) return;

    const parent = new Map();
    const find = (id) => {
      let root = id;
      let guard = 0;
      while (parent.get(root) !== root && guard++ < 1000) {
        root = parent.get(root);
        if (root === undefined) return id;
      }
      return root;
    };
    for (const b of dynamic) parent.set(b.id, b.id);
    for (const m of this.contacts) {
      if (!m.a.isStatic && !m.b.isStatic) {
        const ra = find(m.a.id);
        const rb = find(m.b.id);
        if (ra !== rb) parent.set(ra, rb);
      }
    }
    for (const j of this.joints) {
      if (!j.a.isStatic && !j.b.isStatic) {
        const ra = find(j.a.id);
        const rb = find(j.b.id);
        if (ra !== rb) parent.set(ra, rb);
      }
    }

    const groups = new Map();
    for (const b of dynamic) {
      if (b.sleeping) continue;
      const root = find(b.id);
      let g = groups.get(root);
      if (!g) { g = { allSlow: true }; groups.set(root, g); }
      if (b.vel.x * b.vel.x + b.vel.y * b.vel.y + b.vel.z * b.vel.z > SLEEP_LINEAR * SLEEP_LINEAR ||
        b.angVel.x * b.angVel.x + b.angVel.y * b.angVel.y + b.angVel.z * b.angVel.z > SLEEP_ANGULAR * SLEEP_ANGULAR) {
        g.allSlow = false;
      }
    }

    // Islands sleep atomically. Sleeping bodies one at a time leaves a
    // sleeping/awake boundary inside the island; the awake neighbour then
    // wakes the sleeper every step, so a settled pile never sleeps.
    const islandTimer = new Map();
    for (const b of dynamic) {
      if (b.sleeping) continue;
      const root = find(b.id);
      const g = groups.get(root);
      if (g && g.allSlow) {
        b.sleepTimer += h;
        const prev = islandTimer.get(root);
        islandTimer.set(root, prev === undefined ? b.sleepTimer : Math.min(prev, b.sleepTimer));
      } else {
        b.sleepTimer = 0;
        islandTimer.set(root, 0);
      }
    }

    let awake = 0;
    for (const b of dynamic) {
      if (b.sleeping) continue;
      if ((islandTimer.get(find(b.id)) ?? 0) > SLEEP_TIME) b.sleep();
      if (!b.sleeping) awake++;
    }
    this.stats.awake = awake;
  }

  sanitize() {
    for (const body of this.bodies) {
      if (body.isStatic) continue;
      if (!Number.isFinite(body.pos.x + body.pos.y + body.pos.z) ||
        !Number.isFinite(body.vel.x + body.vel.y + body.vel.z) ||
        !Number.isFinite(body.quat.x + body.quat.y + body.quat.z + body.quat.w)) {
        body.pos.x = 0; body.pos.y = 2; body.pos.z = 0;
        body.vel.x = body.vel.y = body.vel.z = 0;
        body.angVel.x = body.angVel.y = body.angVel.z = 0;
        body.quat.x = body.quat.y = body.quat.z = 0; body.quat.w = 1;
      }
    }
  }

  checksum() {
    let h = 2166136261 >>> 0;
    const mixInt = (i) => { h ^= i; h = Math.imul(h, 16777619) >>> 0; };
    const mix = (v) => {
      if (!Number.isFinite(v)) { mixInt(0x5eed); return; }
      mixInt(Math.round(v * 10000) | 0);
    };
    mixInt(this.bodies.length);
    for (const b of this.bodies) {
      mixInt(b.id);
      mix(b.pos.x); mix(b.pos.y); mix(b.pos.z);
      mix(b.quat.x); mix(b.quat.y); mix(b.quat.z); mix(b.quat.w);
      mix(b.vel.x); mix(b.vel.y); mix(b.vel.z);
      mix(b.angVel.x); mix(b.angVel.y); mix(b.angVel.z);
    }
    return h >>> 0;
  }

  // Bit-exact state hash: every float64 byte contributes, so two runs must
  // agree to the last bit, not just within the 1e-4 checksum rounding.
  checksumExact() {
    const view = new DataView(new ArrayBuffer(8));
    let h = 2166136261 >>> 0;
    const mixInt = (i) => { h ^= i; h = Math.imul(h, 16777619) >>> 0; };
    const mix = (v) => {
      if (!Number.isFinite(v)) { mixInt(0x5eed); return; }
      view.setFloat64(0, v, true);
      for (let i = 0; i < 8; i++) mixInt(view.getUint8(i));
    };
    mixInt(this.bodies.length);
    for (const b of this.bodies) {
      mixInt(b.id);
      mix(b.pos.x); mix(b.pos.y); mix(b.pos.z);
      mix(b.quat.x); mix(b.quat.y); mix(b.quat.z); mix(b.quat.w);
      mix(b.vel.x); mix(b.vel.y); mix(b.vel.z);
      mix(b.angVel.x); mix(b.angVel.y); mix(b.angVel.z);
    }
    return h >>> 0;
  }

  energy() {
    let e = 0;
    for (const b of this.bodies) {
      if (b.isStatic) continue;
      const v2 = lengthSqV(b.vel);
      const ke = 0.5 * b.mass * v2;
      const rot = 0.5 * (b.inertia.x * b.angVel.x * b.angVel.x +
        b.inertia.y * b.angVel.y * b.angVel.y +
        b.inertia.z * b.angVel.z * b.angVel.z);
      const pe = -b.mass * (this.gravity.x * b.pos.x + this.gravity.y * b.pos.y + this.gravity.z * b.pos.z);
      e += ke + rot + pe;
    }
    return e;
  }

  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  startRecording(limit = this.recordLimit) {
    this.recording = [];
    this.recordLimit = limit;
  }

  stopRecording() {
    this.recording = null;
  }

  captureFrame() {
    const dyn = this.bodies.filter((b) => !b.isStatic);
    const ids = new Int32Array(dyn.length);
    const data = new Float32Array(dyn.length * 7);
    for (let i = 0; i < dyn.length; i++) {
      const b = dyn[i];
      ids[i] = b.id;
      const o = i * 7;
      data[o] = b.pos.x; data[o + 1] = b.pos.y; data[o + 2] = b.pos.z;
      data[o + 3] = b.quat.x; data[o + 4] = b.quat.y; data[o + 5] = b.quat.z; data[o + 6] = b.quat.w;
    }
    this.recording.push({ ids, data });
    if (this.recording.length > this.recordLimit) this.recording.shift();
  }

  serialize() {
    return {
      version: 1,
      seed: this.seed,
      fixedDt: this.fixedDt,
      gravity: [this.gravity.x, this.gravity.y, this.gravity.z],
      time: this.time,
      bodies: this.bodies.map((b) => ({ id: b.id, ...b.toJSON() })),
      joints: this.joints.map((j) => j.toJSON()),
      triggers: this.triggers.map((t) => ({
        id: t.id,
        center: [t.center.x, t.center.y, t.center.z],
        radius: t.radius,
        halfExtents: t.halfExtents ? [t.halfExtents.x, t.halfExtents.y, t.halfExtents.z] : null,
        tag: t.tag,
        inside: [...t.inside],
      })),
    };
  }

  static fromJSON(data) {
    const world = new World({
      seed: data.seed ?? 1337,
      gravity: data.gravity || [0, -9.81, 0],
      fixedDt: data.fixedDt,
    });
    world.time = data.time || 0;
    for (const cfg of data.bodies || []) {
      const body = new Body(cfg, cfg.id ?? world.nextId++);
      world.nextId = Math.max(world.nextId, body.id + 1);
      if (cfg.sleeping) body.sleep();
      world.bodies.push(body);
    }
    for (const cfg of data.joints || []) {
      const joint = createJoint(cfg, (id) => world.getBody(id));
      if (joint) world.joints.push(joint);
    }
    for (const cfg of data.triggers || []) {
      const trigger = {
        id: cfg.id ?? world.nextTriggerId++,
        center: vec(...(cfg.center || [0, 0, 0])),
        radius: cfg.radius ?? 0.75,
        halfExtents: cfg.halfExtents
          ? { x: cfg.halfExtents[0], y: cfg.halfExtents[1], z: cfg.halfExtents[2] }
          : null,
        tag: cfg.tag ?? null,
        inside: new Set((cfg.inside || []).filter((id) => world.getBody(id))),
      };
      world.triggers.push(trigger);
      world.nextTriggerId = Math.max(world.nextTriggerId, trigger.id + 1);
    }
    return world;
  }
}
