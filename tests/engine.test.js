import { describe, it, expect } from 'vitest';
import { World } from '../src/engine/world.js';
import { createJoint, worldAnchor } from '../src/engine/joints.js';
import { SCENES, loadScene } from '../src/game/scenes.js';

function addFloor(world, halfThickness = 0.5, size = 20) {
  return world.addBody({
    shape: { type: 'box', halfExtents: [size, halfThickness, size] },
    position: [0, -halfThickness, 0],
    mass: 0,
    material: { friction: 0.6, restitution: 0.2 },
  });
}

function buildScene(world) {
  addFloor(world);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col <= row; col++) {
      world.addBody({
        shape: { type: 'box', halfExtents: [0.4, 0.4, 0.4] },
        position: [(col - row * 0.5) * 0.81, 0.4 + (3 - row) * 0.81, 0],
        mass: 1,
        material: { friction: 0.6, restitution: 0.1 },
      });
    }
  }
}

function simulate(world, seconds) {
  const steps = Math.round(seconds / world.fixedDt);
  for (let i = 0; i < steps; i++) world.simulate();
}

describe('PhysicsOne 3D engine', () => {
  it('is deterministic across identical runs and a save/load round trip', () => {
    const a = new World({ seed: 42 });
    const b = new World({ seed: 42 });
    buildScene(a);
    buildScene(b);
    simulate(a, 5);
    simulate(b, 5);
    expect(a.checksum()).toBe(b.checksum());

    const restored = World.fromJSON(JSON.parse(JSON.stringify(a.serialize())));
    expect(restored.checksum()).toBe(a.checksum());
    expect(a.checksumExact()).toBe(b.checksumExact());
  });

  it('settles a box flat on the floor', () => {
    const world = new World({ seed: 7 });
    addFloor(world);
    const box = world.addBody({
      shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
      position: [0, 1.5, 0],
      mass: 1,
      material: { friction: 0.6, restitution: 0.05 },
    });
    simulate(world, 3);
    expect(Math.abs(box.vel.x)).toBeLessThan(0.05);
    expect(Math.abs(box.vel.y)).toBeLessThan(0.05);
    expect(Math.abs(box.vel.z)).toBeLessThan(0.05);
    expect(box.pos.y).toBeGreaterThan(0.47);
    expect(box.pos.y).toBeLessThan(0.56);
    expect(Number.isFinite(box.pos.x + box.pos.y + box.pos.z)).toBe(true);
    expect(world.stats.maxPenetration).toBeLessThan(0.02);
  });

  it('keeps a pyramid standing with minimal drift and puts it to sleep', () => {
    const world = new World({ seed: 99 });
    addFloor(world);
    const boxes = [];
    for (let layer = 0; layer < 4; layer++) {
      const count = 4 - layer;
      for (let i = 0; i < count; i++) {
        boxes.push(world.addBody({
          shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
          position: [(i - (count - 1) / 2) * 1.0, 0.5 + layer * 1.0, 0],
          mass: 1,
          material: { friction: 0.65, restitution: 0.05 },
        }));
      }
    }
    const start = boxes.map((b) => ({ x: b.pos.x, z: b.pos.z }));
    simulate(world, 30);
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      expect(Math.abs(b.pos.x - start[i].x)).toBeLessThan(0.01);
      expect(Math.abs(b.pos.z - start[i].z)).toBeLessThan(0.01);
      expect(Number.isFinite(b.pos.y)).toBe(true);
    }
    const awake = boxes.filter((b) => !b.sleeping).length;
    expect(awake).toBe(0);
  });

  it('keeps a tall column of aligned boxes upright', () => {
    const world = new World({ seed: 71 });
    addFloor(world);
    const column = [];
    for (let i = 0; i < 6; i++) {
      column.push(world.addBody({
        shape: { type: 'box', halfExtents: [0.35, 0.35, 0.35] },
        position: [0, 0.35 + i * 0.702, 0],
        mass: 1,
        material: { friction: 0.6, restitution: 0.05 },
      }));
    }
    const start = column.map((b) => ({ x: b.pos.x, z: b.pos.z }));
    simulate(world, 10);
    for (let i = 0; i < column.length; i++) {
      expect(Math.hypot(column[i].pos.x - start[i].x, column[i].pos.z - start[i].z)).toBeLessThan(0.03);
    }
    expect(column[5].pos.y).toBeGreaterThan(3.8);
  });

  it('keeps the Jenga preset standing and puts it to sleep', () => {
    const scene = SCENES.find((s) => s.id === 'jenga');
    const world = new World({ seed: scene.seed });
    loadScene(world, scene);
    const blocks = world.bodies.filter((b) => !b.isStatic);
    const start = blocks.map((b) => ({ x: b.pos.x, z: b.pos.z }));
    simulate(world, 6);
    expect(Math.max(...blocks.map((b) => b.pos.y))).toBeGreaterThan(1.4);
    const drift = Math.max(...blocks.map((b, i) =>
      Math.hypot(b.pos.x - start[i].x, b.pos.z - start[i].z)));
    expect(drift).toBeLessThan(0.03);
    expect(blocks.filter((b) => !b.sleeping).length).toBe(0);
  });

  it('keeps the Jenga tower standing when one outer block is removed', () => {
    const scene = SCENES.find((s) => s.id === 'jenga');
    const world = new World({ seed: scene.seed });
    loadScene(world, scene);
    simulate(world, 3);
    const doomed = world.bodies.find((b) => !b.isStatic &&
      Math.abs(b.pos.y - 0.712) < 0.02 && b.pos.x > 0.2);
    expect(doomed).toBeTruthy();
    world.removeBody(doomed.id);
    simulate(world, 5);
    const top = Math.max(...world.bodies.filter((b) => !b.isStatic).map((b) => b.pos.y));
    // With a converged solver the remaining columns carry the upper ten layers.
    expect(top).toBeGreaterThan(1.4);
  });

  it('gives the hanging ball scenes visible ropes', () => {
    for (const id of ['cradle', 'wrecking']) {
      const scene = SCENES.find((s) => s.id === id);
      const world = new World({ seed: scene.seed });
      loadScene(world, scene);
      const ropes = world.joints.filter((j) => j.visual === 'rope');
      expect(ropes.length).toBe(id === 'cradle' ? 5 : 1);
    }
  });

  it('lets touching resting bodies fall asleep instead of waking each other', () => {
    const world = new World({ seed: 23 });
    addFloor(world);
    const make = (x) => world.addBody({
      shape: { type: 'box', halfExtents: [0.4, 0.4, 0.4] },
      position: [x, 0.4, 0],
      mass: 1,
      material: { friction: 0.6, restitution: 0.05 },
    });
    const left = make(-0.401);
    const right = make(0.401);
    simulate(world, 8);
    expect(left.sleeping).toBe(true);
    expect(right.sleeping).toBe(true);
    expect(world.stats.awake).toBe(0);
  });

  it("transfers the Newton's Cradle strike to the far ball", () => {
    const scene = SCENES.find((s) => s.id === 'cradle');
    const world = new World({ seed: scene.seed });
    loadScene(world, scene);
    const balls = world.bodies.filter((b) => !b.isStatic);
    let farMax = 0;
    let lowest = Infinity;
    for (let i = 0; i < Math.round(12 / world.fixedDt); i++) {
      world.simulate();
      farMax = Math.max(farMax, balls[4].pos.y);
      if (i % 120 === 0) lowest = Math.min(lowest, ...balls.map((b) => b.pos.y));
    }
    // Resting height is 2.15, the lifted ball starts at 2.65. The far ball
    // must actually be knocked out, not just absorb the sway of the row.
    expect(farMax).toBeGreaterThan(2.28);
    expect(lowest).toBeGreaterThan(2.0);
  });

  it('keeps every preset finite and supported after ten seconds', () => {
    for (const scene of SCENES) {
      const world = new World({ seed: scene.seed });
      loadScene(world, scene);
      simulate(world, 10);
      for (const b of world.bodies) {
        if (b.isStatic) continue;
        expect(Number.isFinite(b.pos.x + b.pos.y + b.pos.z + b.quat.w)).toBe(true);
        expect(b.pos.y).toBeGreaterThan(-0.02);
      }
    }
  });

  it('conserves energy for an elastic bounce', () => {
    const world = new World({ seed: 5 });
    addFloor(world);
    const ball = world.addBody({
      shape: { type: 'sphere', radius: 0.3 },
      position: [0, 3, 0],
      mass: 2,
      material: { friction: 0, restitution: 1 },
    });
    world.bodies[0].material.restitution = 1;
    const e0 = world.energy();
    simulate(world, 4);
    const e1 = world.energy();
    expect(Math.abs(e1 - e0) / Math.abs(e0)).toBeLessThan(0.01);
    expect(ball.pos.y).toBeGreaterThan(0.1);
  });

  it('prevents a 200 m/s sphere from tunnelling through a thin floor', () => {
    const world = new World({ seed: 11, maxSpeed: 400 });
    world.addBody({
      shape: { type: 'box', halfExtents: [5, 0.05, 5] },
      position: [0, -0.05, 0],
      mass: 0,
      material: { friction: 0.3, restitution: 0.4 },
    });
    const ball = world.addBody({
      shape: { type: 'sphere', radius: 0.15 },
      position: [0, 3, 0],
      velocity: [0, -200, 0],
      mass: 1,
      material: { friction: 0.3, restitution: 0.4 },
    });
    simulate(world, 1);
    expect(ball.pos.y).toBeGreaterThan(0);
    expect(Number.isFinite(ball.pos.y)).toBe(true);
  });

  it('holds a box on a 20 degree ramp at mu 0.5 and slides it at mu 0.2', () => {
    const angle = (20 * Math.PI) / 180;
    const makeRamp = (mu) => {
      const world = new World({ seed: 3 });
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rot = [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
      world.addBody({
        shape: { type: 'box', halfExtents: [4, 0.25, 2.5] },
        position: [0, 0, 0],
        rotation: rot,
        mass: 0,
        material: { friction: mu, restitution: 0 },
      });
      const topX = sin * 0.25;
      const topY = cos * 0.25;
      // Ramp top-face normal is (-sin, cos); place the box along it with a 1 cm gap.
      const boxCenterX = topX - sin * 0.51;
      const boxCenterY = topY + cos * 0.51 + 0.01;
      const box = world.addBody({
        shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
        position: [boxCenterX, boxCenterY, 0],
        rotation: rot,
        mass: 1,
        material: { friction: mu, restitution: 0 },
      });
      const start = { x: box.pos.x, y: box.pos.y };
      simulate(world, 2);
      return { box, start };
    };

    const held = makeRamp(0.5);
    const slide = held.box.pos;
    const startHeld = held.start;
    const heldDist = Math.hypot(slide.x - startHeld.x, slide.y - startHeld.y);
    expect(heldDist).toBeLessThan(0.08);

    const low = makeRamp(0.2);
    const lowDist = Math.hypot(low.box.pos.x - low.start.x, low.box.pos.y - low.start.y);
    expect(lowDist).toBeGreaterThan(0.35);
  });

  it('rests capsules and cylinders without falling through the floor', () => {
    const world = new World({ seed: 21 });
    addFloor(world);
    const capsule = world.addBody({
      shape: { type: 'capsule', radius: 0.25, halfLength: 0.4 },
      position: [-1, 2, 0],
      mass: 1,
      material: { friction: 0.6, restitution: 0.1 },
    });
    const cylinder = world.addBody({
      shape: { type: 'cylinder', radius: 0.3, halfHeight: 0.4 },
      position: [1, 2, 0],
      mass: 1,
      material: { friction: 0.6, restitution: 0.1 },
    });
    simulate(world, 3);
    expect(capsule.pos.y).toBeGreaterThan(0.15);
    expect(cylinder.pos.y).toBeGreaterThan(0.15);
    expect(Number.isFinite(capsule.pos.y + cylinder.pos.y)).toBe(true);
  });

  it('slows a rolling sphere when rolling resistance is set', () => {
    const roll = (rollingFriction) => {
      const world = new World({ seed: 5 });
      addFloor(world, 0.5, 10);
      world.bodies[0].material.friction = 0.9;
      const ball = world.addBody({
        shape: { type: 'sphere', radius: 0.3 },
        position: [0, 0.301, 0],
        velocity: [3, 0, 0],
        mass: 1,
        material: { friction: 0.9, restitution: 0, rollingFriction },
      });
      simulate(world, 2);
      return ball.vel.x;
    };
    const free = roll(0);
    const damped = roll(0.3);
    expect(free).toBeGreaterThan(1);
    expect(damped).toBeLessThan(free * 0.3);
  });

  it('rests triangular prisms on the floor and on a static box', () => {
    const world = new World({ seed: 31 });
    addFloor(world);
    const hy = 0.4;
    const wedge = world.addBody({
      shape: { type: 'wedge', halfExtents: [0.4, hy, 0.3] },
      position: [0, 2, 0],
      mass: 1,
      material: { friction: 0.6, restitution: 0.05 },
    });
    const platform = world.addBody({
      shape: { type: 'box', halfExtents: [0.6, 0.3, 0.6] },
      position: [1.8, 0.3, 0],
      mass: 0,
      material: { friction: 0.6, restitution: 0.05 },
    });
    const stacked = world.addBody({
      shape: { type: 'wedge', halfExtents: [0.35, 0.3, 0.28] },
      position: [1.8, 1.4, 0],
      mass: 1,
      material: { friction: 0.6, restitution: 0.05 },
    });
    simulate(world, 4);
    const restY = (hy * 2) / 3;
    expect(wedge.pos.y).toBeGreaterThan(restY - 0.02);
    expect(wedge.pos.y).toBeLessThan(restY + 0.03);
    expect(Math.abs(wedge.vel.y)).toBeLessThan(0.05);
    expect(stacked.pos.y).toBeGreaterThan(0.6 + (0.3 * 2) / 3 - 0.02);
    expect(stacked.pos.y).toBeLessThan(0.6 + (0.3 * 2) / 3 + 0.03);
    expect(Number.isFinite(wedge.pos.y + stacked.pos.y)).toBe(true);
    expect(platform.pos.y).toBeCloseTo(0.3, 5);
    expect(world.stats.maxPenetration).toBeLessThan(0.02);
  });

  it('round-trips triangular prisms through save/load', () => {
    const world = new World({ seed: 17 });
    addFloor(world);
    world.addBody({
      shape: { type: 'wedge', halfExtents: [0.4, 0.36, 0.3] },
      position: [0, 1.2, 0],
      mass: 1,
      material: { friction: 0.5, restitution: 0.1 },
    });
    simulate(world, 1.5);
    const data = JSON.parse(JSON.stringify(world.serialize()));
    expect(data.bodies[1].shape.type).toBe('wedge');
    const restored = World.fromJSON(data);
    expect(restored.checksum()).toBe(world.checksum());
    simulate(world, 1);
    simulate(restored, 1);
    expect(restored.checksum()).toBe(world.checksum());
  });

  it('keeps a 45 kg wrecking ball on its rod and scatters 0.7 kg crates', () => {
    const scene = SCENES.find((s) => s.id === 'wrecking');
    const world = new World({ seed: scene.seed });
    loadScene(world, scene);
    const crates = world.bodies.filter((b) => !b.isStatic && b.mass < 10);
    const ball = world.bodies.find((b) => b.mass > 10);
    const start = crates.map((b) => ({ x: b.pos.x, y: b.pos.y, z: b.pos.z }));
    const pivot = { x: -1.35, y: 4.6 };
    simulate(world, 8);
    const biggest = Math.max(...crates.map((b, i) =>
      Math.hypot(b.pos.x - start[i].x, b.pos.y - start[i].y, b.pos.z - start[i].z)));
    expect(biggest).toBeGreaterThan(0.5);
    expect(Math.hypot(ball.pos.x - pivot.x, ball.pos.y - pivot.y)).toBeCloseTo(3.2, 1);
    expect(world.stats.maxPenetration).toBeLessThan(0.02);
    for (const b of world.bodies) {
      expect(Number.isFinite(b.pos.x + b.pos.y + b.pos.z)).toBe(true);
    }
  });

  it('hinges a plank on one axis and enforces swing limits', () => {
    const world = new World({ seed: 61 });
    const pivot = world.addBody({
      shape: { type: 'box', halfExtents: [0.05, 0.05, 0.05] },
      position: [0, 2, 0],
      mass: 0,
    });
    const plank = world.addBody({
      shape: { type: 'box', halfExtents: [0.1, 0.8, 0.3] },
      position: [0, 1.2, 0],
      mass: 1,
      angularVelocity: [0, 0, 3],
    });
    const localAnchor = { x: 0, y: 0.8, z: 0 };
    world.addJoint(createJoint(
      { type: 'hinge', aId: pivot.id, bId: plank.id, anchorA: [0, 0, 0], anchorB: [0, 0.8, 0], axisA: [0, 0, 1], axisB: [0, 0, 1], limits: [-0.5, 0.5] },
      (id) => world.getBody(id),
    ));
    simulate(world, 3);
    const anchor = worldAnchor(plank, localAnchor);
    expect(Math.hypot(anchor.x, anchor.y - 2, anchor.z)).toBeLessThan(0.02);
    // The plank swings freely, so its center must ride the 0.8 m arc around
    // the pinned anchor rather than sit near its start pose.
    expect(Math.abs(Math.hypot(plank.pos.x, plank.pos.y - 2, plank.pos.z) - 0.8)).toBeLessThan(0.02);
    const hinge = world.joints[0];
    expect(hinge.angle).toBeGreaterThan(-0.6);
    expect(hinge.angle).toBeLessThan(0.6);
    const data = JSON.parse(JSON.stringify(world.serialize()));
    expect(data.joints[0].type).toBe('hinge');
    const restored = World.fromJSON(data);
    expect(restored.checksum()).toBe(world.checksum());
  });

  it('slides a block along one axis and clamps its travel', () => {
    const world = new World({ seed: 62 });
    const rail = world.addBody({
      shape: { type: 'box', halfExtents: [2, 0.1, 0.3] },
      position: [0, 0.5, 0],
      mass: 0,
    });
    const block = world.addBody({
      shape: { type: 'box', halfExtents: [0.2, 0.2, 0.2] },
      position: [0, 0.8, 0],
      mass: 1,
      velocity: [2, 0, 2],
      material: { friction: 0 },
    });
    world.addJoint(createJoint(
      { type: 'slider', aId: rail.id, bId: block.id, anchorA: [0, 0.3, 0], anchorB: [0, 0, 0], axisA: [1, 0, 0], axisB: [1, 0, 0], limits: [-1, 1] },
      (id) => world.getBody(id),
    ));
    simulate(world, 2);
    expect(block.pos.x).toBeGreaterThan(0.85);
    expect(block.pos.x).toBeLessThan(1.06);
    expect(Math.abs(block.pos.z)).toBeLessThan(0.03);
    expect(Math.abs(block.pos.y - 0.8)).toBeLessThan(0.03);
  });

  it('raycasts every shape and picks the nearest hit', () => {
    const world = new World({ seed: 5 });
    const box = world.addBody({
      shape: { type: 'box', halfExtents: [0.5, 0.5, 0.5] },
      position: [0, 0, 0],
      mass: 0,
    });
    const sphere = world.addBody({
      shape: { type: 'sphere', radius: 0.4 },
      position: [3, 0, 0],
      mass: 1,
    });
    const wedge = world.addBody({
      shape: { type: 'wedge', halfExtents: [1, 0.6, 0.5] },
      position: [0, 0, 4],
      mass: 1,
    });
    const cylinder = world.addBody({
      shape: { type: 'cylinder', radius: 0.5, halfHeight: 1 },
      position: [0, 0, 8],
      mass: 1,
    });
    const capsule = world.addBody({
      shape: { type: 'capsule', radius: 0.3, halfLength: 0.6 },
      position: [0, 0, 12],
      mass: 1,
    });

    const hit = world.raycast({ x: -10, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 100);
    expect(hit.body).toBe(box);
    expect(hit.distance).toBeCloseTo(9.5, 5);
    expect(hit.normal.x).toBeCloseTo(-1, 5);

    const sphereHit = world.raycast({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 100, { ignore: new Set([box.id]) });
    expect(sphereHit.body).toBe(sphere);
    expect(sphereHit.distance).toBeCloseTo(2.6, 5);

    const wedgeHit = world.raycast({ x: 0.5, y: 3, z: 4 }, { x: 0, y: -1, z: 0 }, 10);
    expect(wedgeHit.body).toBe(wedge);
    expect(wedgeHit.normal.y).toBeGreaterThan(0.2);

    const cylHit = world.raycast({ x: 0, y: 3, z: 8 }, { x: 0, y: -1, z: 0 }, 10);
    expect(cylHit.body).toBe(cylinder);
    expect(cylHit.distance).toBeCloseTo(2, 5);
    expect(cylHit.normal.y).toBeCloseTo(1, 5);

    const capHit = world.raycast({ x: 0, y: 3, z: 12 }, { x: 0, y: -1, z: 0 }, 10);
    expect(capHit.body).toBe(capsule);
    expect(capHit.distance).toBeCloseTo(2.1, 5);
    expect(capHit.normal.y).toBeCloseTo(1, 5);

    expect(world.raycast({ x: 0, y: 10, z: -5 }, { x: 0, y: 0, z: -1 }, 10)).toBeNull();
  });

  it('answers sphere and point overlap queries', () => {
    const world = new World({ seed: 6 });
    const box = world.addBody({
      shape: { type: 'box', halfExtents: [1, 1, 1] },
      position: [0, 0, 0],
      mass: 0,
    });
    const sphere = world.addBody({
      shape: { type: 'sphere', radius: 0.5 },
      position: [3, 0, 0],
      mass: 1,
    });
    const cylinder = world.addBody({
      shape: { type: 'cylinder', radius: 0.5, halfHeight: 1 },
      position: [0, 0, 5],
      mass: 1,
    });
    expect(world.overlapSphere({ x: 0, y: 0, z: 0 }, 0.1)).toContain(box);
    expect(world.overlapPoint({ x: 3, y: 0, z: 0 })).toContain(sphere);
    expect(world.overlapPoint({ x: 0, y: 0.5, z: 5 })).toContain(cylinder);
    expect(world.overlapPoint({ x: 3.6, y: 0, z: 0 })).not.toContain(sphere);
    expect(world.overlapPoint({ x: 0.6, y: 0, z: 5 })).not.toContain(cylinder);
    expect(world.overlapSphere({ x: 5, y: 0, z: 0 }, 1.6)).toContain(sphere);
    expect(world.overlapSphere({ x: 5, y: 0, z: 0 }, 1.4)).not.toContain(sphere);
    expect(world.overlapSphere({ x: 0, y: 1.4, z: 0 }, 0.5)).toContain(box);
    expect(world.overlapSphere({ x: 0, y: 1.6, z: 0 }, 0.5)).not.toContain(box);
    expect(world.overlapSphere({ x: 0, y: 0, z: 0 }, 5, { includeStatic: false }).every((b) => !b.isStatic)).toBe(true);
  });

  it('speculative contacts stop fast bodies of every shape at a thin floor', () => {
    const world = new World({ seed: 77 });
    addFloor(world, 0.05, 20);
    const bodies = [
      world.addBody({ shape: { type: 'box', halfExtents: [0.4, 0.4, 0.4] }, position: [0, 6, 0], velocity: [0, -60, 0], mass: 1, material: { restitution: 0.1 } }),
      world.addBody({ shape: { type: 'wedge', halfExtents: [0.45, 0.4, 0.35] }, position: [3, 6, 0], velocity: [0, -60, 0], mass: 1, material: { restitution: 0.1 } }),
      world.addBody({ shape: { type: 'capsule', radius: 0.3, halfLength: 0.5 }, position: [6, 6, 0], velocity: [0, -60, 0], mass: 1, material: { restitution: 0.1 } }),
      world.addBody({ shape: { type: 'cylinder', radius: 0.4, halfHeight: 0.5 }, position: [9, 6, 0], velocity: [0, -60, 0], mass: 1, material: { restitution: 0.1 } }),
    ];
    let lowest = Infinity;
    for (let i = 0; i < 360; i++) {
      world.simulate();
      for (const b of bodies) lowest = Math.min(lowest, b.pos.y);
    }
    for (const b of bodies) {
      expect(Number.isFinite(b.pos.x + b.pos.y + b.pos.z)).toBe(true);
      expect(b.pos.y).toBeGreaterThan(0.05);
    }
    expect(lowest).toBeGreaterThan(-0.25);
    expect(world.stats.maxPenetration).toBeLessThan(0.06);
  });

  it('reports trigger enter and exit transitions', () => {
    const world = new World({ seed: 91 });
    addFloor(world);
    const sphereTrigger = world.addTrigger({ position: [0, 1.5, 0], radius: 0.8, tag: 'gate' });
    const boxTrigger = world.addTrigger({ position: [6, 0.8, 0], halfExtents: [0.8, 0.8, 0.8], tag: 'zone' });
    const faller = world.addBody({
      shape: { type: 'sphere', radius: 0.3 },
      position: [0, 3.6, 0],
      mass: 1,
    });
    const rider = world.addBody({
      shape: { type: 'box', halfExtents: [0.3, 0.3, 0.3] },
      position: [6, 0.3, 0],
      mass: 1,
    });
    const enters = [];
    const exits = [];
    for (let i = 0; i < 240; i++) {
      world.stepOnce();
      for (const ev of world.drainTriggerEvents()) {
        if (ev.type === 'trigger-enter') enters.push(ev);
        else exits.push(ev);
      }
    }
    expect(sphereTrigger.tag).toBe('gate');
    expect(enters.some((ev) => ev.triggerId === sphereTrigger.id && ev.bodyId === faller.id)).toBe(true);
    expect(exits.some((ev) => ev.triggerId === sphereTrigger.id && ev.bodyId === faller.id)).toBe(true);
    // The static rider sits inside the box trigger and stays there.
    expect(enters.some((ev) => ev.triggerId === boxTrigger.id && ev.bodyId === rider.id)).toBe(true);
    expect(exits.some((ev) => ev.triggerId === boxTrigger.id && ev.bodyId === rider.id)).toBe(false);
    world.removeTrigger(sphereTrigger.id);
    expect(world.triggers.length).toBe(1);

    const restored = World.fromJSON(JSON.parse(JSON.stringify(world.serialize())));
    expect(restored.triggers.length).toBe(1);
    expect(restored.triggers[0].tag).toBe('zone');
    expect(restored.triggers[0].inside.has(rider.id)).toBe(true);
    restored.stepOnce();
    expect(restored.drainTriggerEvents().length).toBe(0);
  });

  it('never produces NaN in a chaotic scene', () => {
    const world = new World({ seed: 1234 });
    addFloor(world);
    for (let i = 0; i < 40; i++) {
      world.addBody({
        shape: i % 3 === 0
          ? { type: 'sphere', radius: 0.25 }
          : { type: 'box', halfExtents: [0.3, 0.2, 0.25] },
        position: [(world.random() - 0.5) * 3, 1 + i * 0.4, (world.random() - 0.5) * 3],
        velocity: [(world.random() - 0.5) * 4, -world.random() * 5, (world.random() - 0.5) * 4],
        mass: 0.6 + world.random(),
        material: { friction: 0.4, restitution: 0.3 },
      });
    }
    simulate(world, 8);
    for (const b of world.bodies) {
      expect(Number.isFinite(b.pos.x + b.pos.y + b.pos.z)).toBe(true);
      expect(Number.isFinite(b.quat.x + b.quat.y + b.quat.z + b.quat.w)).toBe(true);
    }
  });
});
