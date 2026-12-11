// Vector / quaternion math. Plain objects, no dependencies, no DOM.
export const EPSILON = 1e-9;

export function vec(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

export function copyV(out, a) {
  out.x = a.x; out.y = a.y; out.z = a.z;
  return out;
}

export function setV(out, x, y, z) {
  out.x = x; out.y = y; out.z = z;
  return out;
}

export function addV(out, a, b) {
  out.x = a.x + b.x; out.y = a.y + b.y; out.z = a.z + b.z;
  return out;
}

export function subV(out, a, b) {
  out.x = a.x - b.x; out.y = a.y - b.y; out.z = a.z - b.z;
  return out;
}

export function scaleV(out, a, s) {
  out.x = a.x * s; out.y = a.y * s; out.z = a.z * s;
  return out;
}

export function addScaledV(out, a, b, s) {
  out.x = a.x + b.x * s; out.y = a.y + b.y * s; out.z = a.z + b.z * s;
  return out;
}

export function crossV(out, a, b) {
  const x = a.y * b.z - a.z * b.y;
  const y = a.z * b.x - a.x * b.z;
  const z = a.x * b.y - a.y * b.x;
  out.x = x; out.y = y; out.z = z;
  return out;
}

export function dotV(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function lengthSqV(a) {
  return a.x * a.x + a.y * a.y + a.z * a.z;
}

export function lengthV(a) {
  return Math.hypot(a.x, a.y, a.z);
}

export function normalizeV(out, a) {
  const len = Math.hypot(a.x, a.y, a.z);
  if (len < EPSILON) { out.x = 0; out.y = 0; out.z = 0; return out; }
  const inv = 1 / len;
  out.x = a.x * inv; out.y = a.y * inv; out.z = a.z * inv;
  return out;
}

export function lerpV(out, a, b, t) {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  return out;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// ---- quaternions (x, y, z, w) ----

export function quat(x = 0, y = 0, z = 0, w = 1) {
  return { x, y, z, w };
}

export function copyQ(out, a) {
  out.x = a.x; out.y = a.y; out.z = a.z; out.w = a.w;
  return out;
}

export function qMulTo(out, a, b) {
  const ax = a.x, ay = a.y, az = a.z, aw = a.w;
  const bx = b.x, by = b.y, bz = b.z, bw = b.w;
  out.x = aw * bx + ax * bw + ay * bz - az * by;
  out.y = aw * by - ax * bz + ay * bw + az * bx;
  out.z = aw * bz + ax * by - ay * bx + az * bw;
  out.w = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export function qNormalize(out, q) {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < EPSILON) {
    out.x = 0; out.y = 0; out.z = 0; out.w = 1;
    return out;
  }
  const inv = 1 / len;
  out.x = q.x * inv; out.y = q.y * inv; out.z = q.z * inv; out.w = q.w * inv;
  return out;
}

// Rotate v by unit quaternion q: v' = v + 2w(qv x v) + 2 qv x (qv x v)
export function rotateV(out, q, v) {
  const vx = v.x, vy = v.y, vz = v.z;
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

// Rotate v by the inverse (conjugate) of q.
export function invRotateV(out, q, v) {
  const vx = v.x, vy = v.y, vz = v.z;
  const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

// dq/dt = 0.5 * omega(quat) * q, then renormalize.
export function qIntegrate(q, wx, wy, wz, dt) {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const dx = 0.5 * (wx * qw + wy * qz - wz * qy);
  const dy = 0.5 * (wy * qw + wz * qx - wx * qz);
  const dz = 0.5 * (wz * qw + wx * qy - wy * qx);
  const dw = 0.5 * (-wx * qx - wy * qy - wz * qz);
  q.x += dx * dt; q.y += dy * dt; q.z += dz * dt; q.w += dw * dt;
  return qNormalize(q, q);
}

export function qFromAxisAngle(axis, angle) {
  const half = angle * 0.5;
  const s = Math.sin(half);
  return quat(axis.x * s, axis.y * s, axis.z * s, Math.cos(half));
}

export function qRotateVectorTo(out, q, angle) {
  // Small rotation about world axis q (unit) applied left-multiplied.
  const half = angle * 0.5;
  const s = Math.sin(half);
  const w = Math.cos(half);
  const dq = quat(q.x * s, q.y * s, q.z * s, w);
  return qMulTo(out, dq, out);
}

// Interpolate unit quaternions (nlerp with hemisphere correction).
export function qSlerp(out, a, b, t) {
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  const dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; }
  out.x = a.x + (bx - a.x) * t;
  out.y = a.y + (by - a.y) * t;
  out.z = a.z + (bz - a.z) * t;
  out.w = a.w + (bw - a.w) * t;
  return qNormalize(out, out);
}

// World-space inverse inertia: I^-1 v = R * diag(invI) * R^T v
export function applyInvInertia(out, q, invI, v) {
  const lx = tmp1.x, ly = tmp1.y, lz = tmp1.z;
  invRotateV(tmp1, q, v);
  tmp1.x *= invI.x; tmp1.y *= invI.y; tmp1.z *= invI.z;
  rotateV(out, q, tmp1);
  tmp1.x = lx; tmp1.y = ly; tmp1.z = lz; // keep tmp reusable
  return out;
}
const tmp1 = vec();

// Write the three world-space axes of a rotation into out[0..2].
export function axesFromQuat(q, out) {
  setV(out[0], 1, 0, 0);
  setV(out[1], 0, 1, 0);
  setV(out[2], 0, 0, 1);
  for (let i = 0; i < 3; i++) rotateV(out[i], q, out[i]);
  return out;
}

export function isFiniteV(v) {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}
