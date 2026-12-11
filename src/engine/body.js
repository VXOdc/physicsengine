import { vec, quat, copyV, copyQ, lengthSqV } from './math.js';
import { createShape, inertiaFor, shapeAABB, boundingRadius } from './shapes.js';

function parseMaterial(m) {
  return {
    key: m?.key || 'custom',
    friction: m?.friction ?? 0.5,
    restitution: m?.restitution ?? 0.2,
    rollingFriction: m?.rollingFriction ?? 0,
  };
}

export class Body {
  constructor(cfg, id) {
    this.id = id;
    this.shape = createShape(cfg.shape || {});
    this.mass = cfg.mass ?? 1;
    this.isStatic = cfg.static === true || this.mass <= 0;
    if (this.isStatic) this.mass = 0;
    this.invMass = this.mass > 0 ? 1 / this.mass : 0;

    this.pos = vec(...(cfg.position || [0, 0, 0]));
    this.quat = quat(...(cfg.rotation || [0, 0, 0, 1]));
    this.vel = vec(...(cfg.velocity || [0, 0, 0]));
    this.angVel = vec(...(cfg.angularVelocity || [0, 0, 0]));
    // Velocity at the beginning of the current fixed step; used for the
    // restitution target and for trapezoidal position integration.
    this.vel0 = vec(this.vel.x, this.vel.y, this.vel.z);
    this.angVel0 = vec(this.angVel.x, this.angVel.y, this.angVel.z);

    this.prevPos = vec(this.pos.x, this.pos.y, this.pos.z);
    this.prevQuat = quat(this.quat.x, this.quat.y, this.quat.z, this.quat.w);

    this.inertia = this.isStatic ? vec(0, 0, 0) : inertiaFor(this.shape, this.mass);
    this.invInertia = this.isStatic
      ? vec(0, 0, 0)
      : vec(
        1 / Math.max(this.inertia.x, 1e-9),
        1 / Math.max(this.inertia.y, 1e-9),
        1 / Math.max(this.inertia.z, 1e-9),
      );

    this.material = parseMaterial(cfg.material);
    this.color = cfg.color ?? null;
    this.radius = boundingRadius(this.shape);

    this.force = vec();
    this.sleeping = false;
    this.sleepTimer = 0;
    this.age = 0;
    this.impact = 0;
    this.colliding = false;
    this.spawnedAt = 0;
  }

  wake() {
    if (this.isStatic) return;
    this.sleeping = false;
    this.sleepTimer = 0;
  }

  sleep() {
    if (this.isStatic) return;
    this.sleeping = true;
    this.sleepTimer = 1;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.angVel.x = this.angVel.y = this.angVel.z = 0;
  }

  speedSq() {
    return lengthSqV(this.vel);
  }

  aabb(out) {
    return shapeAABB(out, this.shape, this.pos, this.quat);
  }

  toJSON() {
    const shape = this.shape;
    const shapeCfg = (shape.type === 'box' || shape.type === 'wedge')
      ? { type: shape.type, halfExtents: [shape.halfExtents.x, shape.halfExtents.y, shape.halfExtents.z] }
      : { ...shape };
    return {
      shape: shapeCfg,
      mass: this.mass,
      static: this.isStatic,
      position: [this.pos.x, this.pos.y, this.pos.z],
      rotation: [this.quat.x, this.quat.y, this.quat.z, this.quat.w],
      velocity: [this.vel.x, this.vel.y, this.vel.z],
      angularVelocity: [this.angVel.x, this.angVel.y, this.angVel.z],
      material: { ...this.material },
      color: this.color,
      sleeping: this.sleeping,
    };
  }
}

export function clonePose(body) {
  copyV(body.prevPos, body.pos);
  copyQ(body.prevQuat, body.quat);
}
