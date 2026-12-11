<<<<<<< HEAD
# PhysicsOne 3D

A deterministic 3D rigid-body sandbox built as a desk toy: lathe-turned apples, pears and tomatoes on walnut market stands, plus clay, steel and oak props in five shapes — spheres, cubes, triangular prisms, cylinders and capsules — simulated by a physics engine written from scratch and rendered with Three.js.

The simulation runs at a fixed 1/120 s timestep and never depends on the renderer. No Cannon, Rapier, Ammo or Box2D — every contact, impulse and sleep decision comes from the code in `src/engine`.

![PhysicsOne 3D](docs/preview.png)

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # 18 engine contracts (Vitest)
npm run build        # production bundle in dist/
npm run build:single # release/PhysicsOne-3D.html, one file, opens from disk
```

Requires a WebGL2-capable browser. `three` is used for rendering only. The single-file build bundles JS, CSS and icon into one HTML document with no server and no sibling assets.

## What you can do

- **Presets:** Market Day, Shape Study, Mechanisms, Domino Run, Box Pyramid, Jenga Tower, Newton's Cradle, Wrecking Ball, Produce Rain, Moon Gravity, Ragdoll Drop.
- **Spawn:** sphere, cube, triangular prism, capsule, cylinder, or a static block; drop it on the floor by clicking.
- **Drag:** grab any dynamic body with a camera-facing spring and throw it. No gizmo appears on a plain click, so click-drag-throw works immediately.
- **Joints:** click two bodies to create a ball joint at the midpoint (max 5 m apart); presets use hinge and slider joints with limits.
- **Move / rotate:** opt in from the Inspector (Move / Rotate buttons or keys 1 / 2), with optional 10 cm / 15° snapping; the simulation pauses while you drag.
- **Hanging ropes:** Newton's Cradle strings and the Wrecking Ball cable are drawn as physical cylinders that follow their joints.
- **Undo / redo:** every spawn, deletion, joint, material change and gizmo move is recorded; Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z (or Ctrl+Y).
- **Impulse:** launch a body away from the camera with one click.
- **Record / replay:** capture up to 2400 fixed steps, scrub the timeline, then restore the live scene.
- **Inspect & finish:** edit friction/restitution, apply clay/steel/oak/rubber/brass finishes, or switch a sphere/capsule to painted produce (apple, pear, tomato, lemon, onion, carrot).
- **Debug:** AABBs, contact points, joints, sleeping tint, trails, grid, max penetration.
- **Files:** export/import the full world as JSON (bodies, joints, triggers, materials, seed, time).
- **Themes:** warm dark studio and warm daylight; the backdrop, floor, light rings and exposure follow the theme.
- **Sound:** procedural impact thumps and knocks, panned by world position (toggle in Settings).

### Controls

| Input | Action |
| --- | --- |
| Left-drag empty space | Orbit |
| Left-drag a body | Spring-grab and throw |
| Right-drag | Pan |
| Wheel / pinch | Zoom |
| W / A / S / D | Pan camera (Shift = faster) |
| ← / → | Orbit camera |
| ↑ / ↓ | Zoom in / out |
| Click | Select (or apply the active tool) |
| Space | Pause / play |
| `.` | Single fixed step |
| O | Debug AABBs + contacts |
| G / T | Grid / trails |
| F | Focus selection (or reset camera) |
| R | Reset camera |
| 1 / 2 | Move / rotate gizmo |
| Ctrl/Cmd+Z | Undo |
| Shift+Ctrl/Cmd+Z, Ctrl+Y | Redo |
| Z | Undo (plain key) |
| Esc | Clear selection / cancel joint pick |

## Engine

Everything below lives in plain ES modules with no DOM or Three.js imports.

### Step pipeline

```
accumulator += min(frameDt, 0.1)
while accumulator >= h (max 8 substeps): simulate()   h = 1/120
alpha = accumulator / h                               render interpolation
```

`simulate()` order:

1. Snapshot start-of-step poses and velocities (`pos0`, `quat0`, `vel0`, `angVel0`).
2. Integrate external forces (gravity, drag spring, joint motors) into velocity.
3. Build contacts (spatial-hash broadphase → narrowphase); jointed pairs skip collision.
4. Warm-start cached normal/tangent impulses.
5. 24 velocity iterations: sequential impulses, Coulomb friction, restitution bias, joints.
6. Integrate positions with the trapezoidal average of start/end velocity; integrate quaternions.
7. 3 position iterations: split-impulse correction (β = 0.3, slop = 0.005 m, max 0.2 m), recomputing world anchors from local contact points each pass.
8. Sleep updates, sphere CCD, sanitize, trigger-volume transitions, impact events, optional frame capture.

### State representation

A body stores position `p`, unit quaternion `q`, linear velocity `v`, angular velocity `ω`, mass `m` (0 = static), body-space inverse inertia `I⁻¹`, and material coefficients. World-space inertia is never mutated:

```
I⁻¹_world · x = R · (I⁻¹_body ⊙ (Rᵀ x))
```

Quaternions integrate with `q̇ = ½ ω q` and are renormalized each step. A per-body force accumulator is cleared after integration. Static bodies take no part in integration, sleeping or CCD.

### Collision detection

- **Box/box:** SAT over 15 axes (3 + 3 + 9 cross products), reference-face selection, incident-face clipping to 4 points, then edge/edge candidates for the remaining axes. Ties are resolved in favour of the face axis: when boxes sit nearly parallel, a cross-product axis duplicates a face normal, and treating that tie as an edge contact would pair perpendicular edges and reduce the manifold to a single off-centre point. Each contact point carries its own normal and penetration depth.
- **Triangular prism:** generic convex-hull SAT (`src/engine/convex.js`) over both hulls' face normals plus the cross products of their edge directions, with reference/incident face clipping. Hulls are the box and the wedge; wedge vertices are placed around the centroid so inertia and contacts stay symmetric.
- **Sphere/box:** closest point in the box's local frame; a center-inside fallback picks the least-penetrating face.
- **Sphere/prism and capsule/prism:** closest point on hull faces and edges; capsules are sampled with three spheres along the segment.
- **Sphere/sphere:** analytic single point.
- **Capsule:** sphere tests at segment samples; **cylinder:** sampled rim/face points. These manifolds are approximate by construction and are documented as such.
- **Broadphase:** uniform spatial hash with 2 m cells, deduplicated pairs, stable body-id ordering. Cells are nested integer maps (no per-cell string keys).
- **CCD:** spheres are swept against static boxes when the predicted motion exceeds the radius; boxes rely on the small fixed step.

### Solver

Sequential impulses with accumulated normal and two-tangent friction impulses. Effective mass along a direction `n`:

```
K = 1/mA + 1/mB + n · ( (I⁻¹A (rA × n)) × rA + (I⁻¹B (rB × n)) × rB )
λ = -(v_rel · n + bias) / K
```

- Warm starting caches normal and friction impulses per contact pair. Cached points are stored as body-local anchors and matched to the nearest new contact by combined local-anchor distance (3 cm), so the match survives depth sorting, rotation and translation. Each cached entry is consumed once per pair.
- Speculative contacts keep contact points separated by a small per-pair margin (1 cm plus body travel). The solver admits approach only fast enough to close that gap during the step, which stops fast boxes, wedges, capsules and cylinders at thin floors; restitution waits until the point is actually touching.
- Restitution uses the approach speed from the start of the step and only applies above 0.5 m/s; bouncy points opt out of warm starting.
- Friction is clamped to `μ · λ_normal` per tangent, with `μ = sqrt(μA · μB)`.
- Penetration is corrected by a separate split-impulse pass so it does not inject kinetic energy.
- Rolling resistance is applied after the position pass as contact-only exponential damping on angular velocity (plus a gentler decay on horizontal velocity), so round produce rolls to a stop instead of drifting forever.
- `world.stats` reports contact count, awake bodies, steps and `maxPenetration` for the HUD and tests.
- Speeds are clamped (80 m/s linear, 32 rad/s angular) and non-finite states are reset to a safe pose.

### Determinism

- Fixed timestep, seeded `mulberry32`, stable body ordering, deterministic pair ordering.
- FNV-1a checksum over positions, quaternions and velocities quantized to 1e-4, plus `checksumExact()` which hashes every byte of every float64 for bit-identical run comparison.
- `World.serialize()` / `World.fromJSON()` round-trip bodies, joints, triggers (including current occupants), materials, gravity, seed and time; the checksum of a restored world matches the original.

Determinism is bit-stable within the same JavaScript engine and build. It is not claimed across different browsers or floating-point implementations.

### Sleeping

Bodies sleep after 0.6 s below 0.008 m/s and 0.02 rad/s. Islands are found with union-find over contacts and joints; an island sleeps atomically once every dynamic member has been below threshold for the full interval, so neighbours cannot sleep out of phase and wake each other. A sleeping body is only woken by a neighbour that is still moving at the end of the previous step. Static bodies never sleep and never keep an island awake.

### Queries and triggers

```js
world.raycast({ x: 0, y: 2, z: 0 }, { x: 0, y: -1, z: 0 }, 10); // { body, distance, normal } | null
world.overlapSphere(center, radius, { includeStatic: false });   // bodies
world.overlapPoint(point);

const gate = world.addTrigger({ position: [0, 1.5, 0], radius: 0.8, tag: 'gate' });
for (const ev of world.drainTriggerEvents()) { /* trigger-enter / trigger-exit */ }
```

Ray tests are analytic for spheres, OBBs, convex hulls, cylinders and capsules; overlaps use the same closest-point queries. Triggers may be spheres or AABBs, skip static bodies, and report each dynamic body's enter/exit transition once per fixed step. They are deterministic, independent of impact events and do not affect the simulation.

## Rendering

`src/render/viewport.js` is the only module that imports Three.js. It does not feed anything back into the simulation except explicit user input.

- PBR materials: clay, steel, oak, rubber and brass (`MeshPhysicalMaterial`), instanced per body, with procedural bump maps for each finish.
- Produce visuals (`src/render/produce.js`): each fruit is a `SplineCurve` + `LatheGeometry` profile with a painted canvas skin (gradient blush, speckle, stem and leaf), cloned per body so instances can tint independently. Apples, pears, tomatoes, lemons, onions and carrots are all procedural — no external assets.
- Studio presentation (`src/render/studio.js`): a canvas cyclorama backdrop with a warm key glow and vignette, plus a matching floor color and fog. Two palettes (dark/light) drive the background, floor material, light-ring colors, pool glow and tone-mapping exposure.
- RoomEnvironment PMREM IBL, ACES filmic tone mapping, PCF soft shadows with a 4096² key-light map, bloom, light pool and additive stage rings.
- Ground-truth ambient occlusion (`GTAOPass`) with a custom subclass that hides the scene background while its gbuffer renders; otherwise the backdrop texture is drawn as a dark quad into the normal/depth buffers. AO is toggleable in Settings.
- MSAA (4×) half-float composer target so bloom and tone mapping keep clean edges; anisotropic filtering on every procedural surface map.
- Contact shadows (blob decals), dust rings and surface sparks driven by `world.drainEvents()`.
- Procedural impact audio (`src/render/audio.js`): WebAudio noise band-pass plus a low sine thump, panned by world x, throttled and enabled per preference.
- Interpolated rendering between previous and current poses, so motion stays smooth above the 120 Hz simulation rate.
- Orbit camera with damping, tweened preset views, WASD/arrow keyboard navigation, a bounded studio-stage clamp, resize handling, mobile touch support.

## UI

React 18 + Vite. The simulation lives in refs and is read once per animation frame; React only renders the HUD. The right panel has five tabs (Simulate, Inspector, Finish, Debug, Settings), the timeline has play/pause, step, record/replay, 0.1–2× slow motion, scrubbing, step-time and energy graphs, and JSON export/import.

## Benchmarks and verification

Measured on an Apple Silicon Mac by running the engine headlessly; the renderer is excluded.

| Measurement | Result |
| --- | --- |
| Pyramid preset (56 bodies, 297 contacts) | ~0.13 ms per fixed step |
| 30 s pyramid run (3600 steps) | max horizontal drift 2.2 mm, all bodies asleep |
| Elastic ball energy over 4 s | relative error < 0.001 % |
| Production bundle | 888.6 kB JS (~241 kB gzip), 11.1 kB CSS (~3.0 kB gzip) |
| Single-file build | 0.86 MB (`release/PhysicsOne-3D.html`), no external requests |

The renderer's FPS in headless Chrome is not reported: it uses SwiftShader software WebGL and is not representative of a GPU. The single-file build was verified over `file://` in headless Chrome with hardware ANGLE at 60 FPS and no console errors.

### Test suite

`tests/engine.test.js` (23 tests, all passing):

1. Identical worlds produce identical checksums and bit-identical state, and a save/load round trip preserves the quantized checksum.
2. A box dropped on the floor settles flat with near-zero velocity and sub-centimetre penetration.
3. A 4-layer pyramid drifts < 1 cm over 30 s and falls asleep.
4. A six-box column stays upright, guarding the face-contact tie-break in box SAT.
5. The Jenga preset (14 layers) stays standing, drifts < 3 cm and falls asleep.
6. Two touching boxes at rest both fall asleep, guarding atomic island sleeping.
7. Newton's Cradle knocks the far ball out instead of letting the row absorb the strike.
8. Every preset runs for 10 s with finite poses and no body below the floor.
9. A perfectly elastic ball conserves total energy within 1 %.
10. A 200 m/s sphere does not tunnel through a 0.1 m floor.
11. A box holds on a 20° ramp at μ = 0.5 and slides at μ = 0.2.
12. Capsule and cylinder bodies rest on the floor without falling through.
13. Rolling resistance measurably slows a rolling sphere compared with a frictionless test.
14. A triangular prism rests on the floor and on a static box at the centroid-correct height with sub-2 cm penetration.
15. A wedge scene round-trips through save/load and stays deterministic afterwards.
16. The 45 kg / 0.7 kg wrecking-ball scene keeps the ball on its rod, scatters the crates and stays finite with sub-2 cm penetration.
17. A hinge holds its anchor, keeps its swing inside the configured limits and round-trips through save/load.
18. A slider keeps the block on its axis, clamps travel at the limit and holds the other two axes.
19. Raycasts hit boxes, spheres, wedges, cylinders and capsules with the nearest hit and correct normals.
20. Sphere and point overlap queries include and exclude static bodies as configured.
21. Fast boxes, wedges, capsules and cylinders stop at a 0.1 m floor under speculative contacts.
22. Trigger volumes report enter and exit for a passing body, enter-only for a resting body inside, survive save/load with their occupants, and can be removed.
23. A chaotic 40-body scene produces no NaN in position or orientation.

## Project layout

```
index.html
main.jsx
src/
  engine/            pure simulation (no DOM, no Three.js)
    math.js          vectors, quaternions, inertia helpers
    body.js          rigid-body state and wake/sleep
    shapes.js        mass properties, support mappings
    collision.js     narrowphase dispatch
    boxCollision.js  SAT, clipping, edge contacts
    convex.js        convex hulls, generic SAT, mass properties, hull queries
    queries.js       ray, sphere and point queries against every shape
    solver.js        sequential impulses, warm start, friction, position pass
    joints.js        ball, distance, hinge and slider constraints
    world.js         step loop, broadphase, islands, CCD, triggers, JSON, checksum
  game/
    materials.js     visual + physical material presets (finishes and produce)
    scenes.js        the eleven presets
  render/
    viewport.js      Three.js scene, camera, gizmos, post, FX, picking
    produce.js       lathe profiles, painted skin maps, shared geometry cache
    studio.js        studio backdrop canvas and surface bump maps
    audio.js         procedural impact audio
  ui/
    App.jsx          loop, tools, timeline, replay, history, import/export
    RightPanel.jsx   tabbed inspector
    hud.jsx          stats, graphs, timeline
    icons.jsx        SVG icon set
    styles.css       warm dark/daylight tokens
tests/
  engine.test.js
scripts/
  build-single.mjs   inlines the Vite bundle into release/PhysicsOne-3D.html
release/
  PhysicsOne-3D.html  self-contained production build
legacy/
  physics-sandbox.jsx  the original 2D canvas sandbox (kept for reference)
```

## Known limitations

- Cylinder and capsule contact manifolds are sampled, not analytic; very thin or highly tilted contacts can pop. Ray and overlap queries against them are analytic.
- Continuous collision detection is sphere-vs-static-box only. Other fast shapes rely on speculative contacts and the 1/120 s step; extreme speeds can still tunnel through thin geometry.
- Joints are ball, distance, hinge and slider constraints with limits. There are no motors or drives yet.
- Triggers report dynamic bodies only; they are volumes, not rigid bodies, and do not collide.
- Undo history stores whole-world snapshots, not per-command deltas, so the 50-entry cap trades memory for simplicity.
- Ground-truth AO is screen-space; very small creases and off-screen occluders fade out.
- The solver is not a full LCP/block solver; tall stacks are stable but extreme mass ratios (>100:1) can be soft.
- Cloth, soft bodies, fluid and fracture are out of scope.
- Three.js, React and Vite are third-party dependencies; the simulation itself has none.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Noah Ly.
=======
<p align="center">
  <img src="https://i.postimg.cc/TKfnzd1j/Gemini-Generated-Image-aocx43aocx43aocx-removebg-preview.png" height="300" width="auto" alt="PhysicsOne Engine Logo" />
</p>

<h1 align="center">PhysicsOne</h1>

<p align="center">
  <b>A Deterministic, High-Performance Real-Time Physics Engine</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Status-In%20Development-orange?style=for-the-badge" alt="Status" />
  <img src="https://img.shields.io/badge/Engine-Low--Level%20Architecture-blue?style=for-the-badge" alt="Architecture" />
  <img src="https://img.shields.io/badge/License-MIT-green?style=for-the-badge" alt="License" />
</p>

<br>

---

## Table of Contents

- [Project Overview](#project-overview)
- [Advanced Engine Systems](#advanced-engine-systems)
- [Engine Demonstrations](#engine-demonstrations)
- [Mathematical Foundation & Architecture](#mathematical-foundation--architecture)
- [Contributing](#contributing)
- [License](#license)

---

## Project Overview

Started on **May 15, 2026**, **PhysicsOne** is a real-time computational physics framework engineered from the ground up. Rather than relying on pre-built physics middleware, this engine directly addresses the fundamental mathematical and architectural challenges of physical simulation.

The core system combines computational physics, Separating Axis Theorem (SAT) collision checking, vector mechanics, and numerical integration into a unified, deterministic framework. These principles form the bedrock of production game engines, industrial robotics simulators, CAD platforms, and aerospace engineering systems.

### The Core Engineering Challenge

Physics programming demands balancing absolute mathematical accuracy, tight hardware performance boundaries, and simulation stability simultaneously. Subtle micro-scale errors — such as floating-point drift or unmanaged contact forces — cause severe simulation artifacts: objects tunneling through boundaries, uncontrollable joint jitter, collision energy explosions, or complete state destabilization. PhysicsOne was architected to systematically prevent and resolve these exact failure states.

<br>

---

## Advanced Engine Systems

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <h3>Geometric Collision Detection</h3>
      <p>Calculates geometric intersections using strict mathematical testing rather than simplified, cheap bounding approximations:</p>
      <ul>
        <li><b>Separating Axis Theorem:</b> Robust convex hull intersection verification.</li>
        <li><b>Manifold Generation:</b> Continuous evaluation of exact penetration depths and surface contact points.</li>
        <li><b>Dynamic Normalization:</b> Real-time computation of precise collision normals.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>Rigid Body Dynamics</h3>
      <p>Simulates physical interactions via precise force-accumulation and impulse-resolution models:</p>
      <ul>
        <li><b>Velocity Integration:</b> Semi-implicit Euler methods to ensure stable positional updates across steps.</li>
        <li><b>Rotational Mechanics:</b> Real-time distribution of mass matrices and angular inertia tensors.</li>
        <li><b>Impulse Resolution:</b> Correct, momentum-preserving instantaneous velocity adjustments.</li>
      </ul>
    </td>
  </tr>
</table>

<br>

---

## Engine Demonstrations

###  Simulation Recordings

<table width="100%">
  <tr>
    <td width="50%" align="center">
      <video src="https://github.com/user-attachments/assets/79a3c5a0-674c-4334-85a3-12720616c2eb" controls width="100%"></video>
    </td>
  </tr>
</table>

### Application Screenshots

<table width="100%">
  <tr>
    <td width="50%" align="center">
      <img src="https://i.postimg.cc/qghyZqhy/Screenshot-2026-05-23-at-12-04-13-PM.png" width="100%" alt="PhysicsOne Screenshot 1" />
    </td>
    <td width="50%" align="center">
      <img src="https://i.postimg.cc/4n7VFy76/Screenshot-2026-05-23-at-12-04-41-PM.png" width="100%" alt="PhysicsOne Screenshot 2" />
    </td>
  </tr>
</table>

<br>

---

## Mathematical Foundation & Architecture

The engine maps data flows across multiple local and global coordinate hierarchies. To guarantee predictability and eliminate structural drift, the system enforces a strict mathematical pipeline.

<br>

---

## Contributing

Contributions are welcome. To get started:

1. Fork the repository and create a feature branch.
2. Keep commits scoped and descriptive.
3. Open a pull request with a clear summary of the change and its motivation.
4. For large changes, open an issue first to discuss the approach.

Please ensure all simulation-related changes include a reproducible test case demonstrating correctness.

<br>

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

<br>

<p align="center">
  Built with precision. Engineered for determinism.
</p>
>>>>>>> 8e8fbca1cc5be7d6cf1a5cccd0e785d269ea604e
