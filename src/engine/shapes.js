import { vec, rotateV, axesFromQuat, lengthV } from './math.js';
import { hullUnitInertia } from './convex.js';

const _axis = vec();
const _axes = [vec(), vec(), vec()];

export function createShape(cfg = {}) {
  const type = cfg.type || 'box';
  if (type === 'sphere') {
    return { type, radius: cfg.radius ?? 0.4 };
  }
  if (type === 'box') {
    const he = cfg.halfExtents || [0.4, 0.4, 0.4];
    return { type, halfExtents: Array.isArray(he) ? vec(he[0], he[1], he[2]) : vec(he.x, he.y, he.z) };
  }
  if (type === 'capsule') {
    return { type, radius: cfg.radius ?? 0.25, halfLength: cfg.halfLength ?? 0.35 };
  }
  if (type === 'cylinder') {
    return { type, radius: cfg.radius ?? 0.35, halfHeight: cfg.halfHeight ?? 0.4 };
  }
  if (type === 'wedge') {
    // Triangular prism: base 2*hx, height 2*hy, depth 2*hz, origin at the
    // triangle centroid. Extruded along local Z.
    const he = cfg.halfExtents || [0.4, 0.36, 0.3];
    return { type, halfExtents: Array.isArray(he) ? vec(he[0], he[1], he[2]) : vec(he.x, he.y, he.z) };
  }
  throw new Error(`Unknown shape type "${type}"`);
}

// Diagonal inertia tensor in body space.
export function inertiaFor(shape, mass) {
  const m = Math.max(mass, 1e-6);
  if (shape.type === 'sphere') {
    const i = 0.4 * m * shape.radius * shape.radius;
    return vec(i, i, i);
  }
  if (shape.type === 'box') {
    const hx = shape.halfExtents.x, hy = shape.halfExtents.y, hz = shape.halfExtents.z;
    return vec(
      (m / 3) * (hy * hy + hz * hz),
      (m / 3) * (hx * hx + hz * hz),
      (m / 3) * (hx * hx + hy * hy),
    );
  }
  if (shape.type === 'capsule') {
    // Cylinder segment plus rounded caps, approximated as a cylinder of
    // height 2*halfLength + 2r for the transverse inertia.
    const r = shape.radius;
    const h = shape.halfLength * 2 + 2 * r;
    const ix = (m * (3 * r * r + h * h)) / 12;
    return vec(ix, 0.5 * m * r * r, ix);
  }
  if (shape.type === 'wedge') {
    const unit = hullUnitInertia(shape);
    if (!unit) return vec(m / 12, m / 12, m / 12);
    return vec(unit.x * m, unit.y * m, unit.z * m);
  }
  // cylinder
  const r = shape.radius;
  const h = shape.halfHeight * 2;
  const ix = (m * (3 * r * r + h * h)) / 12;
  return vec(ix, 0.5 * m * r * r, ix);
}

export function boundingRadius(shape) {
  if (shape.type === 'sphere') return shape.radius;
  if (shape.type === 'box') return lengthV(shape.halfExtents);
  if (shape.type === 'capsule') return shape.radius + shape.halfLength;
  if (shape.type === 'wedge') {
    const h = shape.halfExtents;
    return Math.hypot(h.x, h.y * 4 / 3, h.z);
  }
  return Math.hypot(shape.radius, shape.halfHeight);
}

// World-space AABB. out must have min/max vecs.
export function shapeAABB(out, shape, pos, quat) {
  if (shape.type === 'sphere') {
    const r = shape.radius;
    out.min.x = pos.x - r; out.min.y = pos.y - r; out.min.z = pos.z - r;
    out.max.x = pos.x + r; out.max.y = pos.y + r; out.max.z = pos.z + r;
    return out;
  }
  if (shape.type === 'box' || shape.type === 'wedge') {
    axesFromQuat(quat, _axes);
    const h = shape.halfExtents;
    // The wedge uses a conservative symmetric box around its centroid.
    const hy = shape.type === 'wedge' ? h.y * 4 / 3 : h.y;
    const ex = Math.abs(_axes[0].x) * h.x + Math.abs(_axes[1].x) * hy + Math.abs(_axes[2].x) * h.z;
    const ey = Math.abs(_axes[0].y) * h.x + Math.abs(_axes[1].y) * hy + Math.abs(_axes[2].y) * h.z;
    const ez = Math.abs(_axes[0].z) * h.x + Math.abs(_axes[1].z) * hy + Math.abs(_axes[2].z) * h.z;
    out.min.x = pos.x - ex; out.min.y = pos.y - ey; out.min.z = pos.z - ez;
    out.max.x = pos.x + ex; out.max.y = pos.y + ey; out.max.z = pos.z + ez;
    return out;
  }
  // capsule / cylinder both align to local +Y
  rotateV(_axis, quat, UP);
  let ex, ey, ez;
  if (shape.type === 'capsule') {
    ex = Math.abs(_axis.x) * shape.halfLength + shape.radius;
    ey = Math.abs(_axis.y) * shape.halfLength + shape.radius;
    ez = Math.abs(_axis.z) * shape.halfLength + shape.radius;
  } else {
    const r = shape.radius;
    const hh = shape.halfHeight;
    ex = Math.abs(_axis.x) * hh + r * Math.sqrt(Math.max(0, 1 - _axis.x * _axis.x));
    ey = Math.abs(_axis.y) * hh + r * Math.sqrt(Math.max(0, 1 - _axis.y * _axis.y));
    ez = Math.abs(_axis.z) * hh + r * Math.sqrt(Math.max(0, 1 - _axis.z * _axis.z));
  }
  out.min.x = pos.x - ex; out.min.y = pos.y - ey; out.min.z = pos.z - ez;
  out.max.x = pos.x + ex; out.max.y = pos.y + ey; out.max.z = pos.z + ez;
  return out;
}

export const UP = vec(0, 1, 0);

export function capsuleSegment(out0, out1, shape, pos, quat) {
  rotateV(_axis, quat, UP);
  out0.x = pos.x - _axis.x * shape.halfLength;
  out0.y = pos.y - _axis.y * shape.halfLength;
  out0.z = pos.z - _axis.z * shape.halfLength;
  out1.x = pos.x + _axis.x * shape.halfLength;
  out1.y = pos.y + _axis.y * shape.halfLength;
  out1.z = pos.z + _axis.z * shape.halfLength;
  return [_axis.x, _axis.y, _axis.z];
}

export function axisOf(shape, quat, out) {
  return rotateV(out, quat, UP);
}
