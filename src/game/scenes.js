// Preset sandbox scenes. Each builds a complete world from a fixed seed so
// runs stay deterministic and shareable.
import { vec } from '../engine/math.js';
import { createJoint, localAnchorFromWorld } from '../engine/joints.js';
import { physicsMaterial } from './materials.js';

const CLAY = physicsMaterial('clay');
const STEEL = physicsMaterial('steel');
const OAK = physicsMaterial('oak');
const RUBBER = physicsMaterial('rubber');
const APPLE = physicsMaterial('apple');
const PEAR = physicsMaterial('pear');
const TOMATO = physicsMaterial('tomato');
const LEMON = physicsMaterial('lemon');
const ONION = physicsMaterial('onion');
const CARROT = physicsMaterial('carrot');

function addFloor(world, size = 24, material = OAK) {
  return world.addBody({
    shape: { type: 'box', halfExtents: [size, 0.5, size] },
    position: [0, -0.5, 0],
    mass: 0,
    material,
    color: '#4a3f35',
  });
}

function box(world, half, pos, material, opts = {}) {
  return world.addBody({
    shape: { type: 'box', halfExtents: half },
    position: pos,
    mass: opts.mass ?? 1,
    rotation: opts.rotation,
    velocity: opts.velocity,
    material,
    color: opts.color,
  });
}

function sphere(world, radius, pos, material, opts = {}) {
  return world.addBody({
    shape: { type: 'sphere', radius },
    position: pos,
    mass: opts.mass ?? 1,
    velocity: opts.velocity,
    material,
    color: opts.color,
  });
}

function capsule(world, radius, halfLength, pos, material, opts = {}) {
  return world.addBody({
    shape: { type: 'capsule', radius, halfLength },
    position: pos,
    mass: opts.mass ?? 1,
    rotation: opts.rotation,
    material,
    color: opts.color,
  });
}

function cylinder(world, radius, halfHeight, pos, material, opts = {}) {
  return world.addBody({
    shape: { type: 'cylinder', radius, halfHeight },
    position: pos,
    mass: opts.mass ?? 1,
    rotation: opts.rotation,
    velocity: opts.velocity,
    material,
    color: opts.color,
  });
}

function wedge(world, half, pos, material, opts = {}) {
  return world.addBody({
    shape: { type: 'wedge', halfExtents: half },
    position: pos,
    mass: opts.mass ?? 0.9,
    rotation: opts.rotation,
    velocity: opts.velocity,
    material,
    color: opts.color,
  });
}

function anchorJoint(world, a, b, worldPoint, length) {
  const anchorA = localAnchorFromWorld(a, worldPoint);
  // A length joint must measure between body centers; anchoring both ends at
  // the shared pivot would leave zero separation and the rod never engages.
  const anchorB = length ? localAnchorFromWorld(b, b.pos) : localAnchorFromWorld(b, worldPoint);
  const joint = createJoint(
    {
      type: length ? 'distance' : 'ball',
      aId: a.id,
      bId: b.id,
      anchorA: [anchorA.x, anchorA.y, anchorA.z],
      anchorB: [anchorB.x, anchorB.y, anchorB.z],
      length,
    },
    (id) => world.getBody(id),
  );
  if (joint) world.addJoint(joint);
  return joint;
}

function buildDominoes(world) {
  addFloor(world);
  const n = 22;
  for (let i = 0; i < n; i++) {
    const x = -3.6 + i * 0.34;
    const z = Math.sin(i * 0.22) * 0.6;
    box(world, [0.06, 0.5, 0.26], [x, 0.5, z], CLAY, { mass: 0.45 });
  }
  const first = world.bodies[world.bodies.length - n];
  first.vel.x = 2.2;
}

function buildPyramid(world) {
  addFloor(world);
  const layers = 10;
  const h = 0.35;
  for (let layer = 0; layer < layers; layer++) {
    const count = layers - layer;
    for (let i = 0; i < count; i++) {
      box(world, [h, h, h], [
        (i - (count - 1) / 2) * (h * 2 + 0.015),
        h + layer * (h * 2 + 0.002),
        0,
      ], layer % 3 === 0 ? STEEL : CLAY, { mass: 1.1 });
    }
  }
}

function buildJenga(world) {
  addFloor(world);
  const layers = 14;
  const bx = 0.15;
  const by = 0.055;
  const bz = 0.44;
  for (let layer = 0; layer < layers; layer++) {
    const rotated = layer % 2 === 1;
    const y = by + layer * by * 2.02;
    for (let i = -1; i <= 1; i++) {
      const offset = i * (bx * 2 + 0.012);
      // Rotated layers run along X, so their three blocks sit side by side
      // along Z; the unrotated layers sit along X. Mixing these up spawned
      // each rotated block inside its neighbours.
      const pos = rotated ? [0, y, offset] : [offset, y, 0];
      const rot = rotated ? [0, Math.sin(Math.PI / 4), 0, Math.cos(Math.PI / 4)] : undefined;
      box(world, [bx, by, bz], pos, OAK, { mass: 0.4, rotation: rot });
    }
  }
}

// Newton's cradle needs near-elastic steel, and the balls must start a step's
// worth of travel apart so each collision resolves before the next one. With
// the stock steel restitution (0.32) and flush balls the row absorbs the hit
// and swings as one block instead of knocking the far ball out.
const CRADLE_STEEL = { ...STEEL, restitution: 0.96 };

function buildCradle(world) {
  addFloor(world);
  const count = 5;
  const radius = 0.28;
  const hang = 1.25;
  const spacing = radius * 2 + 0.028;
  // Static gallows: two posts and a top rail, so the balls hang from a real
  // frame instead of floating under invisible hooks. The posts must clear the
  // lifted ball's whole swing arc (it starts at x = -2.18), otherwise they
  // clip the pendulum and the strike never reaches the row.
  box(world, [0.06, 1.7, 0.06], [-2.6, 1.7, 0], STEEL, { mass: 0 });
  box(world, [0.06, 1.7, 0.06], [2.6, 1.7, 0], STEEL, { mass: 0 });
  box(world, [2.66, 0.04, 0.05], [0, 3.44, 0], STEEL, { mass: 0 });
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * spacing;
    const hook = sphere(world, 0.055, [x, 3.4, 0], STEEL, { mass: 0 });
    hook.isStatic = true;
    hook.invMass = 0;
    let px = x;
    let py = 3.4 - hang;
    if (i === 0) {
      px = x - 1.0;
      py = 3.4 - Math.sqrt(Math.max(hang * hang - 1.0, 0.25));
    }
    const ball = sphere(world, radius, [px, py, 0], CRADLE_STEEL, { mass: 1.2 });
    const joint = anchorJoint(world, hook, ball, vec(x, 3.4, 0), Math.hypot(px - x, py - 3.4));
    if (joint) {
      joint.visual = 'rope';
      joint.ropeRadius = 0.009;
    }
  }
}

function buildWrecking(world) {
  addFloor(world);
  box(world, [0.15, 2.3, 0.15], [-1.35, 2.3, -1.1], STEEL, { mass: 0 });
  box(world, [0.15, 2.3, 0.15], [-1.35, 2.3, 1.1], STEEL, { mass: 0 });
  const beam = box(world, [0.15, 0.15, 1.25], [-1.35, 4.6, 0], STEEL, { mass: 0 });
  // Hang long enough that the 45 kg ball reaches the crate tower at the
  // bottom of its swing instead of sailing over it.
  const hang = 3.2;
  const ball = sphere(world, 0.55, [-1.35 - 1.89, 4.6 - 2.59, 0], STEEL, { mass: 45 });
  const cable = anchorJoint(world, beam, ball, vec(-1.35, 4.6, 0), hang);
  if (cable) {
    cable.visual = 'rope';
    cable.ropeRadius = 0.028;
  }
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < 2; i++) {
      box(world, [0.45, 0.45, 0.45], [
        -1.35 + (i - 0.5) * 0.92,
        0.45 + layer * 0.92,
        0,
      ], CLAY, { mass: 0.7 });
    }
  }
}

function buildMarket(world) {
  addFloor(world);
  const stands = [
    { x: -1.75, z: 0.35, sx: 0.85, sz: 0.62, yaw: 0.18 },
    { x: 1.65, z: 0.8, sx: 0.78, sz: 0.58, yaw: -0.32 },
    { x: 0.1, z: -1.7, sx: 0.72, sz: 0.55, yaw: 0.55 },
  ];
  for (const s of stands) {
    const rot = [0, Math.sin(s.yaw / 2), 0, Math.cos(s.yaw / 2)];
    box(world, [s.sx, 0.12, s.sz], [s.x, 0.12, s.z], OAK, { mass: 0, rotation: rot, color: '#7d5535' });
    // Low crate lips read as wooden produce trays rather than plain blocks.
    const lipY = 0.29;
    for (const dz of [-1, 1]) {
      box(world, [s.sx, 0.05, 0.04], [s.x + Math.sin(s.yaw) * dz * (s.sz - 0.04), lipY, s.z + Math.cos(s.yaw) * dz * (s.sz - 0.04)], OAK, { mass: 0, rotation: rot, color: '#7d5535' });
    }
    for (const dx of [-1, 1]) {
      box(world, [0.04, 0.05, s.sz - 0.06], [s.x + Math.cos(s.yaw) * dx * (s.sx - 0.04), lipY, s.z - Math.sin(s.yaw) * dx * (s.sx - 0.04)], OAK, { mass: 0, rotation: rot, color: '#7d5535' });
    }
  }
  const top = 0.25;
  const place = (mat, r, x, z, stand) => {
    const pos = [stand.x + x, top + r, stand.z + z];
    return sphere(world, r, pos, mat, { mass: Math.max(0.25, r * 5.2) });
  };
  place(APPLE, 0.24, -0.36, 0.02, stands[0]);
  place(APPLE, 0.22, 0.16, -0.16, stands[0]);
  place(PEAR, 0.27, 0.38, 0.12, stands[0]);
  place(LEMON, 0.19, -0.1, 0.28, stands[0]);
  place(TOMATO, 0.24, -0.24, -0.06, stands[1]);
  place(TOMATO, 0.21, 0.22, 0.1, stands[1]);
  place(ONION, 0.25, 0.0, -0.24, stands[1]);
  place(LEMON, 0.18, 0.34, -0.2, stands[1]);
  place(APPLE, 0.23, -0.26, -0.1, stands[2]);
  place(ONION, 0.22, 0.26, 0.05, stands[2]);
  capsule(world, 0.09, 0.2, [-2.9, 0.29, 1.8], CARROT, { mass: 0.4 });
  capsule(world, 0.09, 0.2, [-2.62, 0.3, 2.02], CARROT, {
    mass: 0.4, rotation: [0.35, 0.2, 0.15, 0.9],
  });
  sphere(world, 0.26, [2.85, 0.27, -1.4], TOMATO, { mass: 1.3 });
  sphere(world, 0.24, [-2.6, 0.25, -2.1], PEAR, { mass: 1.2 });
}

function buildBallRain(world) {
  addFloor(world);
  const kinds = [APPLE, PEAR, TOMATO, LEMON, ONION];
  for (let i = 0; i < 28; i++) {
    const r = 0.16 + world.random() * 0.18;
    sphere(world, r, [
      (world.random() - 0.5) * 5,
      2.5 + i * 0.42,
      (world.random() - 0.5) * 5,
    ], kinds[i % kinds.length], { mass: r * 6 });
  }
}

function buildShapeStudy(world) {
  addFloor(world);
  box(world, [3.6, 0.22, 1.2], [0, 0.22, 0], OAK, { mass: 0, color: '#7d5535' });
  const top = 0.44;
  sphere(world, 0.3, [-2.5, top + 0.3, 0], STEEL, { mass: 1.4 });
  box(world, [0.3, 0.3, 0.3], [-1.25, top + 0.3, 0], CLAY, { mass: 1 });
  wedge(world, [0.36, 0.32, 0.3], [0, top + (0.32 * 2) / 3, 0], STEEL, { mass: 1.1 });
  cylinder(world, 0.28, 0.32, [1.25, top + 0.32, 0], CLAY, { mass: 1 });
  capsule(world, 0.2, 0.3, [2.5, top + 0.5, 0], CLAY, { mass: 0.8 });
  sphere(world, 0.2, [-2.15, 3.2, 0.5], APPLE, { mass: 1 });
  sphere(world, 0.22, [-0.4, 3.5, -0.4], TOMATO, { mass: 1.1 });
  sphere(world, 0.21, [1.6, 3.35, 0.45], LEMON, { mass: 0.9 });
  for (let i = 0; i < 6; i++) {
    wedge(world, [0.28, 0.24, 0.24], [(world.random() - 0.5) * 2.4, 1.6 + i * 0.7, (world.random() - 0.5) * 1.2], i % 2 ? STEEL : CLAY, {
      mass: 0.7,
      rotation: [0, Math.sin(i * 0.7) * 0.3, 0, Math.cos(i * 0.7) * 0.3],
    });
  }
}

function mechanismJoint(world, a, b, type, worldPoint, axis, limits) {
  const anchorA = localAnchorFromWorld(a, worldPoint);
  const anchorB = localAnchorFromWorld(b, worldPoint);
  const joint = createJoint(
    {
      type,
      aId: a.id,
      bId: b.id,
      anchorA: [anchorA.x, anchorA.y, anchorA.z],
      anchorB: [anchorB.x, anchorB.y, anchorB.z],
      axisA: axis,
      axisB: axis,
      limits,
    },
    (id) => world.getBody(id),
  );
  if (joint) world.addJoint(joint);
  return joint;
}

function buildMechanisms(world) {
  addFloor(world);
  // Hinged gate on a vertical axis with a swing limit.
  const post = box(world, [0.07, 0.6, 0.07], [-2.12, 0.65, 0.6], STEEL, { mass: 0 });
  const gate = box(world, [0.6, 0.6, 0.05], [-1.4, 0.65, 0.6], OAK, { mass: 0.9 });
  mechanismJoint(world, post, gate, 'hinge', vec(-2.0, 0.65, 0.6), [0, 1, 0], [-1.1, 1.1]);
  gate.angVel.y = 2.2;

  // Prismatic drawer: slides along z, clamped at both ends.
  const rail = box(world, [0.18, 0.06, 1.7], [1.5, 0.62, 0], STEEL, { mass: 0 });
  box(world, [0.4, 0.03, 0.03], [1.5, 0.75, -1.62], STEEL, { mass: 0 });
  box(world, [0.4, 0.03, 0.03], [1.5, 0.75, 1.62], STEEL, { mass: 0 });
  const drawer = box(world, [0.26, 0.22, 0.34], [1.5, 0.9, 0.62], OAK, { mass: 1.1 });
  mechanismJoint(world, rail, drawer, 'slider', vec(1.5, 0.9, 0.62), [0, 0, 1], [-1.35, 1.35]);
  drawer.vel.z = -2.4;

  // Produce parked in the gate's arc, and crates beside the drawer.
  const r = 1.05;
  for (let i = 0; i < 3; i++) {
    const a = (35 + i * 30) * (Math.PI / 180);
    sphere(world, 0.19, [-2.0 + Math.cos(a) * r, 0.19, 0.6 + Math.sin(a) * r], [APPLE, TOMATO, LEMON][i], { mass: 0.8 });
  }
  box(world, [0.24, 0.24, 0.24], [0.65, 0.24, 0.2], CLAY, { mass: 0.6 });
  box(world, [0.24, 0.24, 0.24], [0.65, 0.72, 0.2], CLAY, { mass: 0.6 });
}

function buildMoon(world) {
  world.gravity.y = -1.62;
  addFloor(world, 24, CLAY);
  for (let layer = 0; layer < 5; layer++) {
    const count = 5 - layer;
    for (let i = 0; i < count; i++) {
      box(world, [0.45, 0.45, 0.45], [
        (i - (count - 1) / 2) * 0.92,
        0.45 + layer * 0.92,
        0,
      ], i % 2 ? CLAY : STEEL, { mass: 1 });
    }
  }
  for (let i = 0; i < 6; i++) {
    const kinds = [APPLE, LEMON, ONION];
    sphere(world, 0.24, [(world.random() - 0.5) * 6, 5 + i * 0.6, (world.random() - 0.5) * 6], kinds[i % 3], { mass: 0.8 });
  }
}

function buildRagdoll(world) {
  addFloor(world);
  const torso = box(world, [0.3, 0.36, 0.15], [0, 2.6, 0], RUBBER, { mass: 3 });
  // Perfectly symmetric, the figure lands on its feet and balances forever;
  // a small nudge makes the drop read as a ragdoll.
  torso.vel.x = 0.35;
  torso.angVel.z = 0.4;
  const head = sphere(world, 0.24, [0, 3.25, 0], CLAY, { mass: 1.2 });
  const armL = box(world, [0.3, 0.09, 0.09], [-0.62, 2.95, 0], CLAY, { mass: 0.8 });
  const armR = box(world, [0.3, 0.09, 0.09], [0.62, 2.95, 0], CLAY, { mass: 0.8 });
  const legL = box(world, [0.11, 0.34, 0.11], [-0.17, 1.92, 0], RUBBER, { mass: 1.4 });
  const legR = box(world, [0.11, 0.34, 0.11], [0.17, 1.92, 0], RUBBER, { mass: 1.4 });
  anchorJoint(world, torso, head, vec(0, 2.98, 0));
  anchorJoint(world, torso, armL, vec(-0.32, 2.9, 0));
  anchorJoint(world, torso, armR, vec(0.32, 2.9, 0));
  anchorJoint(world, torso, legL, vec(-0.17, 2.26, 0));
  anchorJoint(world, torso, legR, vec(0.17, 2.26, 0));
}

export const SCENES = [
  {
    id: 'market', label: 'Market Day', seed: 31,
    description: 'A produce stall of lathe-turned fruit and vegetables on oak stands.',
    build: buildMarket,
    view: { target: [0, 0.75, 0], position: [5.8, 3.7, 6.8] },
  },
  {
    id: 'shapes', label: 'Shape Study', seed: 44,
    description: 'Spheres, cubes, triangular prisms, cylinders and capsules on one plinth.',
    build: buildShapeStudy,
    view: { target: [0, 1.1, 0], position: [6.2, 4.2, 7.6] },
  },
  {
    id: 'mechanisms', label: 'Mechanisms', seed: 57,
    description: 'A hinged gate with a swing limit and a prismatic drawer sliding on its rail.',
    build: buildMechanisms,
    view: { target: [-0.2, 0.9, 0.4], position: [5.6, 3.6, 6.8] },
  },
  {
    id: 'dominoes', label: 'Domino Run', seed: 12,
    description: 'A curved line of clay tiles with a nudge to start.',
    build: buildDominoes,
    view: { target: [0, 0.8, 0], position: [7.2, 4.6, 8.4] },
  },
  {
    id: 'pyramid', label: 'Box Pyramid', seed: 99,
    description: 'Ten layers of clay and steel, tested for drift and sleep.',
    build: buildPyramid,
    view: { target: [0, 3.5, 0], position: [10, 8.5, 13] },
  },
  {
    id: 'jenga', label: 'Jenga Tower', seed: 7,
    description: 'Fourteen alternating oak layers. Pull one out carefully.',
    build: buildJenga,
    view: { target: [0, 0.9, 0], position: [2.8, 2.6, 3.4] },
  },
  {
    id: 'cradle', label: "Newton's Cradle", seed: 5,
    description: 'Five steel spheres on distance joints. Lift the end ball.',
    build: buildCradle,
    view: { target: [0, 2.4, 0], position: [4.6, 3.6, 5.8] },
  },
  {
    id: 'wrecking', label: 'Wrecking Ball', seed: 21,
    description: 'A 45 kg steel ball on a swing arm smashes a 0.7 kg crate tower.',
    build: buildWrecking,
    view: { target: [-1.1, 1.6, 0], position: [5.0, 4.2, 7.2] },
  },
  {
    id: 'rain', label: 'Produce Rain', seed: 3,
    description: 'Apples, pears, tomatoes, lemons and onions dropping from above.',
    build: buildBallRain,
    view: { target: [0, 2.5, 0], position: [8.4, 6.2, 10] },
  },
  {
    id: 'moon', label: 'Moon Gravity', seed: 8,
    description: 'One sixth of Earth gravity. Everything lands slowly.',
    build: buildMoon,
    view: { target: [0, 1.6, 0], position: [7.5, 5.2, 9] },
  },
  {
    id: 'ragdoll', label: 'Ragdoll Drop', seed: 4,
    description: 'A jointed figure dropped onto the desk.',
    build: buildRagdoll,
    view: { target: [0, 1.9, 0], position: [5.2, 4.2, 6.4] },
  },
];

export function loadScene(world, scene) {
  world.clear();
  world.respawnSeed(scene?.seed ?? 1337);
  world.gravity.x = 0;
  world.gravity.y = -9.81;
  world.gravity.z = 0;
  (scene || SCENES[0]).build(world);
  world.stats.awake = world.bodies.filter((b) => !b.isStatic).length;
}
