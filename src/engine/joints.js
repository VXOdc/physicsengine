// Ball-socket, distance, hinge and slider joints, solved with the same
// sequential-impulse scheme.
import {
  vec, crossV, dotV, rotateV, addV, subV, scaleV, normalizeV, lengthV,
  applyInvInertia, qIntegrate, setV,
} from './math.js';
import { applyImpulsePair, applyPositionPair } from './solver.js';

const AXES = [vec(1, 0, 0), vec(0, 1, 0), vec(0, 0, 1)];
const _rA = vec();
const _rB = vec();
const _dv = vec();
const _p = vec();
const _e = vec();
const _t1 = vec();
const _t2 = vec();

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

function relativeVelocity(a, b, rA, rB, out) {
  out.x = (b.vel.x + b.angVel.y * rB.z - b.angVel.z * rB.y) -
    (a.vel.x + a.angVel.y * rA.z - a.angVel.z * rA.y);
  out.y = (b.vel.y + b.angVel.z * rB.x - b.angVel.x * rB.z) -
    (a.vel.y + a.angVel.z * rA.x - a.angVel.x * rA.z);
  out.z = (b.vel.z + b.angVel.x * rB.y - b.angVel.y * rB.x) -
    (a.vel.z + a.angVel.x * rA.y - a.angVel.y * rA.x);
}

const _ax = vec();
const _wRel = vec();
const _ang1 = vec();
const _ang2 = vec();
const _b1 = vec();
const _b2 = vec();
const _b3 = vec();

function relativeAngularVelocity(a, b, out) {
  out.x = b.angVel.x - a.angVel.x;
  out.y = b.angVel.y - a.angVel.y;
  out.z = b.angVel.z - a.angVel.z;
  return out;
}

function angularMass(a, b, axis) {
  let k = 0;
  if (!a.isStatic && !a.sleeping) {
    applyInvInertia(_ang1, a.quat, a.invInertia, axis);
    k += dotV(axis, _ang1);
  }
  if (!b.isStatic && !b.sleeping) {
    applyInvInertia(_ang1, b.quat, b.invInertia, axis);
    k += dotV(axis, _ang1);
  }
  return Math.max(k, 1e-9);
}

function applyAngularImpulse(a, b, axis, lambda) {
  if (!a.isStatic && !a.sleeping) {
    _ang1.x = axis.x * lambda; _ang1.y = axis.y * lambda; _ang1.z = axis.z * lambda;
    applyInvInertia(_ang2, a.quat, a.invInertia, _ang1);
    a.angVel.x -= _ang2.x; a.angVel.y -= _ang2.y; a.angVel.z -= _ang2.z;
  }
  if (!b.isStatic && !b.sleeping) {
    _ang1.x = axis.x * lambda; _ang1.y = axis.y * lambda; _ang1.z = axis.z * lambda;
    applyInvInertia(_ang2, b.quat, b.invInertia, _ang1);
    b.angVel.x += _ang2.x; b.angVel.y += _ang2.y; b.angVel.z += _ang2.z;
  }
}

function applyAngularPosition(a, b, axis, lambda) {
  if (!a.isStatic && !a.sleeping) {
    _ang1.x = axis.x * lambda; _ang1.y = axis.y * lambda; _ang1.z = axis.z * lambda;
    applyInvInertia(_ang2, a.quat, a.invInertia, _ang1);
    qIntegrate(a.quat, -_ang2.x, -_ang2.y, -_ang2.z, 1);
  }
  if (!b.isStatic && !b.sleeping) {
    _ang1.x = axis.x * lambda; _ang1.y = axis.y * lambda; _ang1.z = axis.z * lambda;
    applyInvInertia(_ang2, b.quat, b.invInertia, _ang1);
    qIntegrate(b.quat, _ang2.x, _ang2.y, _ang2.z, 1);
  }
}

function perpendicularBasis(axis, out1, out2) {
  if (Math.abs(axis.x) < 0.57) setV(out1, 1, 0, 0);
  else if (Math.abs(axis.y) < 0.57) setV(out1, 0, 1, 0);
  else setV(out1, 0, 0, 1);
  crossV(out1, out1, axis);
  normalizeV(out1, out1);
  crossV(out2, axis, out1);
  return out1;
}

function worldToLocalDir(q, v, out) {
  return rotateV(out, { x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
}

function orientationError(a, b, out) {
  // 2 * vector(qA^-1 qB), expressed in world space: zero means aligned.
  const ax = -a.quat.x, ay = -a.quat.y, az = -a.quat.z, aw = a.quat.w;
  let x = aw * b.quat.x + ax * b.quat.w + ay * b.quat.z - az * b.quat.y;
  let y = aw * b.quat.y - ax * b.quat.z + ay * b.quat.w + az * b.quat.x;
  let z = aw * b.quat.z + ax * b.quat.y - ay * b.quat.x + az * b.quat.w;
  let w = aw * b.quat.w - ax * b.quat.x - ay * b.quat.y - az * b.quat.z;
  if (w < 0) { x = -x; y = -y; z = -z; }
  _b3.x = 2 * x; _b3.y = 2 * y; _b3.z = 2 * z;
  return rotateV(out, a.quat, _b3);
}

function worldAnchors(joint, outA, outB) {
  rotateV(outA, joint.a.quat, joint.anchorA);
  outA.x += joint.a.pos.x; outA.y += joint.a.pos.y; outA.z += joint.a.pos.z;
  rotateV(outB, joint.b.quat, joint.anchorB);
  outB.x += joint.b.pos.x; outB.y += joint.b.pos.y; outB.z += joint.b.pos.z;
}

function wakePair(a, b) {
  if (a.isStatic || b.isStatic) {
    if (a.isStatic && !b.isStatic && !b.sleeping) return;
    if (b.isStatic && !a.isStatic && !a.sleeping) return;
  }
  if (!a.isStatic && !b.isStatic) {
    if (a.sleeping && !b.sleeping) a.wake();
    if (b.sleeping && !a.sleeping) b.wake();
  }
}

export class Joint {
  constructor(a, b, anchorA, anchorB) {
    this.a = a;
    this.b = b;
    this.anchorA = vec(anchorA.x, anchorA.y, anchorA.z);
    this.anchorB = vec(anchorB.x, anchorB.y, anchorB.z);
    this.type = 'base';
  }

  toJSON(type) {
    return {
      type,
      aId: this.a.id,
      bId: this.b.id,
      anchorA: [this.anchorA.x, this.anchorA.y, this.anchorA.z],
      anchorB: [this.anchorB.x, this.anchorB.y, this.anchorB.z],
    };
  }
}

// Holds two local anchor points together (3 DOF point constraint).
export class BallJoint extends Joint {
  constructor(a, b, anchorA, anchorB) {
    super(a, b, anchorA, anchorB);
    this.type = 'ball';
  }

  solveVelocity() {
    wakePair(this.a, this.b);
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    for (const axis of AXES) {
      relativeVelocity(a, b, _rA, _rB, _dv);
      const cdot = dotV(_dv, axis);
      const k = Math.max(massAlong(a, b, _rA, _rB, axis), 1e-9);
      const lambda = -cdot / k;
      _p.x = axis.x * lambda; _p.y = axis.y * lambda; _p.z = axis.z * lambda;
      applyImpulsePair(a, b, _rA, _rB, _p);
    }
  }

  solvePosition() {
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;
    const wA = addV(vec(), a.pos, rotateV(vec(), a.quat, this.anchorA));
    const wB = addV(vec(), b.pos, rotateV(vec(), b.quat, this.anchorB));
    const error = subV(vec(), wB, wA);
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    for (const axis of AXES) {
      const C = dotV(error, axis);
      if (Math.abs(C) < 1e-6) continue;
      const k = Math.max(massAlong(a, b, _rA, _rB, axis), 1e-9);
      const lambda = (-C * 0.35) / k;
      _p.x = axis.x * lambda; _p.y = axis.y * lambda; _p.z = axis.z * lambda;
      applyPositionPair(a, b, _rA, _rB, _p);
    }
  }

  toJSON() {
    return super.toJSON('ball');
  }
}

export class DistanceJoint extends Joint {
  constructor(a, b, anchorA, anchorB, length) {
    super(a, b, anchorA, anchorB);
    this.type = 'distance';
    this.length = length ?? 1;
  }

  solveVelocity() {
    wakePair(this.a, this.b);
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;
    const wA = addV(vec(), a.pos, rotateV(vec(), a.quat, this.anchorA));
    const wB = addV(vec(), b.pos, rotateV(vec(), b.quat, this.anchorB));
    const axis = normalizeV(vec(), subV(vec(), wB, wA));
    if (lengthV(axis) < 1e-6) return;
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    relativeVelocity(a, b, _rA, _rB, _dv);
    const cdot = dotV(_dv, axis);
    const k = Math.max(massAlong(a, b, _rA, _rB, axis), 1e-9);
    const lambda = -cdot / k;
    _p.x = axis.x * lambda; _p.y = axis.y * lambda; _p.z = axis.z * lambda;
    applyImpulsePair(a, b, _rA, _rB, _p);
  }

  solvePosition() {
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;
    const wA = addV(vec(), a.pos, rotateV(vec(), a.quat, this.anchorA));
    const wB = addV(vec(), b.pos, rotateV(vec(), b.quat, this.anchorB));
    const delta = subV(vec(), wB, wA);
    const dist = lengthV(delta);
    if (dist < 1e-6) return;
    const axis = scaleV(vec(), delta, 1 / dist);
    const C = dist - this.length;
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    const k = Math.max(massAlong(a, b, _rA, _rB, axis), 1e-9);
    const lambda = (-C * 0.4) / k;
    _p.x = axis.x * lambda; _p.y = axis.y * lambda; _p.z = axis.z * lambda;
    applyPositionPair(a, b, _rA, _rB, _p);
  }

  toJSON() {
    return { ...super.toJSON('distance'), length: this.length };
  }
}

// Allows relative rotation about one axis only. Two extra angular rows keep
// the hinge axes aligned; optional [lower, upper] limits clamp the swing.
export class HingeJoint extends Joint {
  constructor(a, b, anchorA, anchorB, axisA, axisB, limits) {
    super(a, b, anchorA, anchorB);
    this.type = 'hinge';
    this.axisA = normalizeV(vec(), axisA);
    this.axisB = normalizeV(vec(), axisB);
    this.limits = limits && limits.length === 2 ? [limits[0], limits[1]] : null;
    this.angle = 0;
  }

  prepare(h) {
    rotateV(_ax, this.a.quat, this.axisA);
    relativeAngularVelocity(this.a, this.b, _wRel);
    this.angle += dotV(_wRel, _ax) * h;
  }

  solveVelocity() {
    wakePair(this.a, this.b);
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    for (const axis of AXES) {
      relativeVelocity(a, b, _rA, _rB, _dv);
      const k = Math.max(massAlong(a, b, _rA, _rB, axis), 1e-9);
      const lambda = -dotV(_dv, axis) / k;
      _p.x = axis.x * lambda; _p.y = axis.y * lambda; _p.z = axis.z * lambda;
      applyImpulsePair(a, b, _rA, _rB, _p);
    }

    rotateV(_ax, a.quat, this.axisA);
    perpendicularBasis(_ax, _b1, _b2);
    relativeAngularVelocity(a, b, _wRel);
    for (const t of [_b1, _b2]) {
      const k = angularMass(a, b, t);
      const lambda = -dotV(_wRel, t) / k;
      applyAngularImpulse(a, b, t, lambda);
      relativeAngularVelocity(a, b, _wRel);
    }

    if (this.limits) {
      const cdot = dotV(_wRel, _ax);
      const kAxis = angularMass(a, b, _ax);
      if (this.angle <= this.limits[0] + 1e-3 && cdot < 0) {
        applyAngularImpulse(a, b, _ax, -cdot / kAxis);
      } else if (this.angle >= this.limits[1] - 1e-3 && cdot > 0) {
        applyAngularImpulse(a, b, _ax, -cdot / kAxis);
      }
    }
  }

  solvePosition() {
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;

    // Angular rows run first and the point pin last: rotating the plank for
    // axis alignment or the swing limit moves its anchor, so leaving the pin
    // before those rows bakes a fixed residual offset into every step.
    rotateV(_ax, a.quat, this.axisA);
    const axB = rotateV(_b3, b.quat, this.axisB);
    const rotErr = crossV(vec(), _ax, axB);
    perpendicularBasis(_ax, _b1, _b2);
    for (const t of [_b1, _b2]) {
      const C = dotV(rotErr, t);
      if (Math.abs(C) < 1e-6) continue;
      const k = angularMass(a, b, t);
      const lambda = (-C * 0.35) / k;
      applyAngularPosition(a, b, t, lambda);
    }

    if (this.limits) {
      const kAxis = angularMass(a, b, _ax);
      let C = 0;
      if (this.angle < this.limits[0]) C = this.limits[0] - this.angle;
      else if (this.angle > this.limits[1]) C = this.limits[1] - this.angle;
      if (Math.abs(C) > 1e-4) {
        const lambda = (C * 0.5) / kAxis;
        applyAngularPosition(a, b, _ax, lambda);
        this.angle += C * 0.5;
      }
    }

    const wA = addV(vec(), a.pos, rotateV(vec(), a.quat, this.anchorA));
    const wB = addV(vec(), b.pos, rotateV(vec(), b.quat, this.anchorB));
    const error = subV(vec(), wB, wA);
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    for (const axis of AXES) {
      const C = dotV(error, axis);
      if (Math.abs(C) < 1e-6) continue;
      const k = Math.max(massAlong(a, b, _rA, _rB, axis), 1e-9);
      const lambda = (-C * 0.35) / k;
      _p.x = axis.x * lambda; _p.y = axis.y * lambda; _p.z = axis.z * lambda;
      applyPositionPair(a, b, _rA, _rB, _p);
    }
  }

  toJSON() {
    return {
      ...super.toJSON('hinge'),
      axisA: [this.axisA.x, this.axisA.y, this.axisA.z],
      axisB: [this.axisB.x, this.axisB.y, this.axisB.z],
      limits: this.limits ? [...this.limits] : undefined,
      angle: this.angle,
    };
  }
}

// Prismatic joint: locks translation to one axis and all relative rotation.
// Optional [lower, upper] limits clamp the travel along the axis.
export class SliderJoint extends Joint {
  constructor(a, b, anchorA, anchorB, axisA, axisB, limits) {
    super(a, b, anchorA, anchorB);
    this.type = 'slider';
    this.axisA = normalizeV(vec(), axisA);
    this.axisB = normalizeV(vec(), axisB);
    this.limits = limits && limits.length === 2 ? [limits[0], limits[1]] : null;
  }

  axisWorld(out) {
    return rotateV(out, this.a.quat, this.axisA);
  }

  solveVelocity() {
    wakePair(this.a, this.b);
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    this.axisWorld(_ax);
    perpendicularBasis(_ax, _b1, _b2);

    for (const t of [_b1, _b2]) {
      relativeVelocity(a, b, _rA, _rB, _dv);
      const k = Math.max(massAlong(a, b, _rA, _rB, t), 1e-9);
      const lambda = -dotV(_dv, t) / k;
      _p.x = t.x * lambda; _p.y = t.y * lambda; _p.z = t.z * lambda;
      applyImpulsePair(a, b, _rA, _rB, _p);
    }

    relativeAngularVelocity(a, b, _wRel);
    for (const t of [_ax, _b1, _b2]) {
      const k = angularMass(a, b, t);
      const lambda = -dotV(_wRel, t) / k;
      applyAngularImpulse(a, b, t, lambda);
      relativeAngularVelocity(a, b, _wRel);
    }

    if (this.limits) {
      const wA = addV(vec(), a.pos, _rA);
      const wB = addV(vec(), b.pos, _rB);
      const d = dotV(subV(vec(), wB, wA), _ax);
      relativeVelocity(a, b, _rA, _rB, _dv);
      const cdot = dotV(_dv, _ax);
      const k = Math.max(massAlong(a, b, _rA, _rB, _ax), 1e-9);
      if (d <= this.limits[0] + 1e-3 && cdot < 0) {
        const lambda = -cdot / k;
        _p.x = _ax.x * lambda; _p.y = _ax.y * lambda; _p.z = _ax.z * lambda;
        applyImpulsePair(a, b, _rA, _rB, _p);
      } else if (d >= this.limits[1] - 1e-3 && cdot > 0) {
        const lambda = -cdot / k;
        _p.x = _ax.x * lambda; _p.y = _ax.y * lambda; _p.z = _ax.z * lambda;
        applyImpulsePair(a, b, _rA, _rB, _p);
      }
    }
  }

  solvePosition() {
    const a = this.a;
    const b = this.b;
    if ((a.isStatic || a.sleeping) && (b.isStatic || b.sleeping)) return;
    const wA = addV(vec(), a.pos, rotateV(vec(), a.quat, this.anchorA));
    const wB = addV(vec(), b.pos, rotateV(vec(), b.quat, this.anchorB));
    const error = subV(vec(), wB, wA);
    rotateV(_rA, a.quat, this.anchorA);
    rotateV(_rB, b.quat, this.anchorB);
    this.axisWorld(_ax);
    perpendicularBasis(_ax, _b1, _b2);

    for (const t of [_b1, _b2]) {
      const C = dotV(error, t);
      if (Math.abs(C) < 1e-6) continue;
      const k = Math.max(massAlong(a, b, _rA, _rB, t), 1e-9);
      const lambda = (-C * 0.35) / k;
      _p.x = t.x * lambda; _p.y = t.y * lambda; _p.z = t.z * lambda;
      applyPositionPair(a, b, _rA, _rB, _p);
    }

    const rotErr = orientationError(a, b, vec());
    for (const t of [_ax, _b1, _b2]) {
      const C = dotV(rotErr, t);
      if (Math.abs(C) < 1e-6) continue;
      const k = angularMass(a, b, t);
      const lambda = (-C * 0.35) / k;
      applyAngularPosition(a, b, t, lambda);
    }

    if (this.limits) {
      const d = dotV(error, _ax);
      let C = 0;
      if (d < this.limits[0]) C = this.limits[0] - d;
      else if (d > this.limits[1]) C = this.limits[1] - d;
      if (Math.abs(C) > 1e-4) {
        const k = Math.max(massAlong(a, b, _rA, _rB, _ax), 1e-9);
        const lambda = (C * 0.35) / k;
        _p.x = _ax.x * lambda; _p.y = _ax.y * lambda; _p.z = _ax.z * lambda;
        applyPositionPair(a, b, _rA, _rB, _p);
      }
    }
  }

  toJSON() {
    return {
      ...super.toJSON('slider'),
      axisA: [this.axisA.x, this.axisA.y, this.axisA.z],
      axisB: [this.axisB.x, this.axisB.y, this.axisB.z],
      limits: this.limits ? [...this.limits] : undefined,
    };
  }
}

export function createJoint(cfg, getBody) {
  const a = getBody(cfg.aId);
  const b = getBody(cfg.bId);
  if (!a || !b) return null;
  const anchorA = vec(...(cfg.anchorA || [0, 0, 0]));
  const anchorB = vec(...(cfg.anchorB || [0, 0, 0]));
  if (cfg.type === 'hinge') {
    const joint = new HingeJoint(a, b, anchorA, anchorB, vec(...(cfg.axisA || [0, 1, 0])), vec(...(cfg.axisB || [0, 1, 0])), cfg.limits);
    joint.angle = cfg.angle ?? 0;
    return joint;
  }
  if (cfg.type === 'slider') {
    return new SliderJoint(a, b, anchorA, anchorB, vec(...(cfg.axisA || [1, 0, 0])), vec(...(cfg.axisB || [1, 0, 0])), cfg.limits);
  }
  if (cfg.type === 'distance') return new DistanceJoint(a, b, anchorA, anchorB, cfg.length);
  return new BallJoint(a, b, anchorA, anchorB);
}

export function worldAnchor(body, localAnchor) {
  rotateV(_e, body.quat, localAnchor);
  return addV(vec(), body.pos, _e);
}

export function localAnchorFromWorld(body, worldPoint) {
  return rotateV(vec(), { x: -body.quat.x, y: -body.quat.y, z: -body.quat.z, w: body.quat.w }, subV(vec(), worldPoint, body.pos));
}

export function solveJointVelocity(world) {
  for (const j of world.joints) j.solveVelocity();
}

export function solveJointPosition(world) {
  for (const j of world.joints) j.solvePosition();
}
