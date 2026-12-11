# Changelog

## [2.6.0] - 2026-12-11

Solver accuracy fixes, visible ropes, and direct grab-and-throw.

### Fixed

- **Position solver re-applied stale corrections.** `solvePositionIteration` reused the world-space contact anchors captured when the manifold was built, so every position iteration replayed the same correction. Total over-correction scaled with the iteration count, which is why tall-stack drift and hinge misalignment got *worse* as iterations increased (the aligned column drifted 8.4 cm at 24/3 but only 0.2 cm at 30/3). Anchors now rotate from body-local points each pass and the correction converges monotonically.
- **Jenga collapse on block removal.** Removing one outer block used to bring the whole tower down (top at 0.47 m). With 24 velocity iterations and the corrected position pass, the remaining columns carry the upper ten layers (top stays above 1.49 m).
- **Hinges fought their pivot geometry.** Joint-connected bodies still collided, so the static pivot block that overlaps an attached plank pushed it against the pin every step (steady 2.6 cm sag). Jointed pairs now skip collision, standard rigid-body behavior; the hinge pin holds to millimetres.
- **Hinge position rows left a fixed residual.** Axis-alignment and swing-limit corrections ran after the point pin and moved the anchor after it had been corrected; the pin is now the final row each iteration.
- **Newton's Cradle frame blocked its own pendulum.** The new gallows posts at ±1.5 m clipped the lifted ball's swing (it bounced off the post at 0.34 s and the strike never reached the row). Posts moved to ±2.6 m with a wider top rail; the far ball now lifts to 2.33 m.
- Camera hint text removed from the FPS panel; settings no longer show the removed guide.

### Added

- **Rope rendering.** Joints tagged `visual: 'rope'` draw as connected cylinders each frame: five 9 mm strings on the Cradle and a 28 mm cable on the Wrecking Ball.
- **Direct throw.** A transform gizmo no longer drops onto a body when you select it; click-drag throws immediately. The gizmo stays available from the Inspector (Move / Rotate / Off, or keys 1 / 2).
- Regression tests: Jenga survives one outer-block removal; Cradle and Wrecking Ball expose their rope visuals. Suite now 25 tests.

### Changed

- Default velocity iterations 12 → 24; position iterations remain 3.
- Cradle gallows posts widened to ±2.6 m so the full swing arc is clear.

### Verification

- `npm test`: 25/25 passing, including the new removal and rope checks.
- Headless Chrome against the rebuilt single-file release: all eleven presets load, ropes visible, cradle strike transfers, 60 FPS, zero console errors.

## [2.5.0] - 2026-12-10

Human-friendly camera navigation with a bounded studio stage.

### Added

- **WASD panning.** W / A / S / D slide the whole orbit rig across the desk in screen-relative directions, with speed scaled by zoom distance so panning feels the same close up and far away. Hold Shift for a 1.9x faster pan.
- **Arrow-key camera.** Left / Right orbit around the current target; Up / Down dolly in and out between the 1.6 m and 20 m limits.
- **Stage walls.** The orbit target is clamped to the 10 m stage footprint and the eye is boxed inside a 28 x 28 x 16 m volume above the 48 m floor, so panning, orbiting, zooming or mouse perspective shortcuts can never drift under the desk or out into the void. Any key or mouse move cancels a running camera tween.
- Keyboard controls are ignored while typing in inputs and while dragging a body or gizmo handle.

### Changed

- Debug overlay toggle moved from `D` to `O`, and gizmo mode switching moved from `W` / `E` to `1` / `2`, freeing the WASD cluster for camera movement. Panel hints and the README shortcut table are updated.
- Camera zoom-out limit tightened from 40 m to 20 m.

## [2.4.2] - 2026-12-10

Fixed settled scenes never sleeping and gave Newton's Cradle a real strike.

### Fixed

- **Sleep islands.** Bodies were sleeping one at a time inside a contact island. The sleeping body then sat next to an awake one, which woke it every step, so piles in Market Day, Produce Rain, Shape Study, Moon Gravity and Mechanisms stayed awake indefinitely. An island now sleeps atomically: every member must have been slow for the full 0.6 s, and all of them sleep on the same step.
- **Wake gate.** A sleeping body is now woken only by a neighbour that was still moving at the end of the previous step (start-of-step velocity, above 2 cm/s or 0.05 rad/s). Previously any contact with an awake body woke it, including bodies that had only just received the per-step gravity kick. Resting islands no longer wake each other through mere contact.

### Changed

- **Newton's Cradle.** The balls use a dedicated near-elastic steel preset (restitution 0.96) and start 2.8 cm apart instead of 1.2 cm. With stock steel (0.32) and flush balls the row absorbed the strike and swung as one block; now the far ball is knocked out to a visibly higher arc.
- **Ragdoll Drop** now starts with a small sideways nudge and spin, so the perfectly symmetric figure flops onto the desk instead of balancing upright on its feet forever.

### Added

- Regression tests: two touching resting boxes must both fall asleep; the Cradle must knock the far ball above 2.28 m without any ball leaving its joint; every preset must stay finite and above the floor after 10 s. Suite now 23 tests.

### Verification

- `npm test`: 23/23 passing.
- Engine audit of all eleven presets: Market Day 0/14 awake, Produce Rain 0/28, Moon Gravity 0/21, Shape Study settles by 40 s, towers 0 awake, Cradle swinging on its joints.
- Headless Chrome against the rebuilt single-file release: all eleven presets loaded through the UI, 60 FPS, zero console errors.

## [2.4.1] - 2026-12-10

Fixed the tower presets collapsing as soon as they load.

### Fixed

- **Box/box SAT tie-break.** With two nearly parallel boxes, a cross-product axis duplicates a face normal and, depending on floating-point noise, could win the 15-axis test. The resulting edge contact paired perpendicular edges and collapsed the manifold to a single off-centre point, so stacked boxes lost their support and toppled. Edge axes now need to beat the best face axis by 0.1 mm; aligned boxes always yield a 4-point face manifold.
- **Jenga preset.** Rotated layers offset their three blocks along X while those blocks' long axis had also rotated onto X, so each rotated block spawned inside its neighbours. Rotated layers now distribute along Z.
- **Tall-stack convergence.** The default velocity iteration count is 12 instead of 8, which lets the 14-layer Jenga tower settle and sleep; the Settings slider and world state follow the new default. The pyramid and shorter stacks were already stable at 8.

### Added

- Regression tests for a six-box aligned column and for the full Jenga preset, bringing the suite to 20 tests.

### Verification

- `npm test`: 20/20 passing.
- All eleven presets simulated headlessly: towers stand, dominoes fall by design, no non-finite states.
- Headless Chrome: Jenga and Box Pyramid stay standing at 60 FPS with no console errors; single-file release rebuilt.

## [2.4.0] - 2026-12-10

Second review tier: editor gizmos with history, robust speculative contacts, local-anchor warm starts, engine queries and triggers, and clean AO.

### Added

- **Editor gizmos.** Every dynamic selection gets a `TransformControls` move/rotate gizmo (`W` / `E`, or the Inspector buttons). Dragging pauses the simulation and resumes it on release; optional snapping is 10 cm and 15°. Solver velocity is zeroed on the edited body so it does not jump when simulation resumes.
- **Undo / redo.** Full-world JSON snapshots (`World.serialize()`) cover spawns, deletions, joint creation, material changes and gizmo moves, with a 50-entry history. `Ctrl/Cmd+Z` undoes, `Shift+Ctrl/Cmd+Z` or `Ctrl+Y` redoes, and plain `Z` still undoes. Selection is preserved across restores, and switching scenes clears the history.
- **Engine queries** (`src/engine/queries.js`): `World.raycast()` against boxes, wedges, spheres, cylinders and capsules, plus `World.overlapSphere()` and `World.overlapPoint()`. Rays report body, distance and world normal; overlaps can include or exclude static bodies.
- **Trigger volumes.** `World.addTrigger()` accepts a sphere or AABB volume and emits `trigger-enter` / `trigger-exit` events once per fixed step for dynamic bodies, drained with `drainTriggerEvents()`. Triggers and their current occupants are part of `serialize()` / `fromJSON()`, so exports and undo snapshots keep them.
- **Hinge and slider joints** (`src/engine/joints.js`) with optional angular / linear limits, plus a **Mechanisms** preset that hangs a swinging plank and a sliding block.
- **Speculative contacts for every shape.** The narrowphase keeps points separated by up to a per-pair margin, and the solver allows approach only fast enough to close the gap, so boxes, wedges, capsules and cylinders no longer tunnel through thin floors at speed. Broadphase AABBs are padded by the same margin.

### Changed

- **Warm-start matching uses body-local anchors** instead of world-space proximity. Cached contacts from a pair are matched by combined local-anchor distance within 3 cm, which is stable under rotation and travel, and each cached entry is consumed once.
- The AO pass temporarily hides the scene background while it renders its gbuffer. The backdrop texture was being drawn as a dark quad into the normal/depth buffers and producing a black square over the scene; AO now only sees geometry.
- README documents queries, triggers, hinges and sliders, the editor controls and the updated test suite; version 2.4.0.

### Verification

- `npm test`: 18/18 passing (trigger transitions, hinge limits, slider travel, raycasts, overlaps, speculative thin-floor stops added).
- Headless Chrome: AO on/off in both themes, gizmo drag with pause/resume, spawn undo/redo round trip, no console errors at 60 FPS.
- `npm run build:single`: regenerated `release/PhysicsOne-3D.html`.

## [2.3.0] - 2026-12-10

Review response: contact-cache correctness, determinism proof and rebuilt demos.

### Fixed

- **Warm-start matching** now uses contact position instead of point index. Manifold points are depth-sorted every step (box/box, convex and sampled shapes), so an index-based cache could apply a cached impulse to a different point. Cached impulses are matched to the nearest new contact within 6 cm and each cached entry is consumed once per pair.
- **Distance joints in presets** were built with both anchors at the same pivot, so the constraint started at zero separation and the rod never engaged. Wrecking Ball and Newton's Cradle now anchor at the body centers, and the wrecking scene was re-rigged (longer arm, tower under the swing) so the 45 kg ball actually strikes the 0.7 kg crates.

### Added

- `World.checksumExact()`: a byte-level FNV hash over every float64 in the state, used by the determinism test to prove bit-identical runs (the existing quantized checksum still covers save/load).
- Mass-ratio regression test for the wrecking-ball scene: ball stays within 5 cm of its rod length, crates scatter, penetration stays under 2 cm.
- Review notes in README: proximity warm starts, exact checksum, nested-map broadphase.

### Changed

- Spatial-hash broadphase uses nested integer `Map`s instead of allocating `"x,y,z"` strings for every cell of every body every step.
- Wrecking Ball view and description updated; 12 tests in total.

### Verification

- `npm test`: 12/12 passing.
- Headless Chrome: Wrecking Ball swings, smashes the tower and settles without console errors at 60 FPS.
- `npm run build:single`: regenerated `release/PhysicsOne-3D.html`.

## [2.2.0] - 2026-12-10

Triangular prisms, sharper rendering and a single-file production build.

### Added

- **Triangular prism** (`wedge`) rigid body: a real 3D convex shape with centroid-centered vertices, mass properties from signed tetrahedral decomposition, cached unit inertia and JSON serialization.
- Generic convex-hull SAT (`src/engine/convex.js`): face normals from both hulls plus edge-direction cross products, reference/incident face clipping, sphere/capsule/point-to-hull queries. Used for prism/box, prism/prism, prism/sphere and prism/capsule contacts.
- Triangle tool in the UI rail; spawning drops a prism and it participates in selection, dragging, joints, forces and deletion.
- **Shape Study** preset: sphere, cube, triangular prism, cylinder and capsule resting on one oak plinth, with mixed prisms and produce dropping in.
- `npm run build:single` (`scripts/build-single.mjs`): produces `release/PhysicsOne-3D.html`, one self-contained file that runs from `file://` with no server or assets.
- Two wedge contracts in the test suite: rest height on floor and static box, and save/load determinism.

### Changed

- Rendering: 4× MSAA half-float composer target, 4096² key-light shadow map, stronger but tighter bloom, anisotropic surface maps. Verified at 60 FPS in both themes.
- Version 2.2.0; README documents the convex solver, prism pipeline and single-file release.

### Fixed

- Split-impulse position correction used world-space anchors but re-rotated them by the body orientation, so rotated bodies (including prisms) could sink into the floor and sleep embedded. The position pass now measures separation directly from the stored world anchors. This also improves resting accuracy for all rotated boxes.
- Single-file bundler initially corrupted the inlined script because `String.replace` interpreted `$$`/`$&` sequences from the minified React bundle; replacements now use replacer functions, and the result is syntax-checked.

### Verification

- `npm test`: 11/11 passing.
- `npm run build`: 812.6 kB JS / 222 kB gzip, 11.1 kB CSS / 3.0 kB gzip.
- `npm run build:single`: 0.79 MB HTML, 60 FPS, zero console errors over `file://` in hardware-ANGLE headless Chrome.
- Shape Study verified in dark and light themes; triangle spawn, selection and settle confirmed.

## [2.1.0] - 2026-12-10

Visual and tactile revamp, plus physics tuning for more believable play.

### Added

- Procedural produce (`src/render/produce.js`): lathe-turned apple, pear, tomato, lemon, onion and carrot meshes with painted canvas skins (blush gradients, speckle, calyx, stems, leaves), shared geometry cache and per-body cloned materials. No external assets.
- Warm studio presentation (`src/render/studio.js`): canvas cyclorama backdrop with horizon glow and vignette, matched fog, stone-bumped floor material, light pool and additive stage rings. Dark and light palettes drive the whole stage.
- Market Day preset: three walnut produce stands holding mixed fruit and vegetables, plus carrots and loose fruit on the floor. Produce Rain replaces Ball Rain.
- Procedural impact audio (`src/render/audio.js`): noise band-pass plus sine thump, panned by world x, throttled; toggle in Settings.
- Rolling resistance per material, applied only while in contact, so round produce slows naturally instead of drifting.
- `maxPenetration` in world stats and the Debug tab (millimetres).
- Surface bump maps for clay, oak, steel, rubber, brass and stone; rounded-box geometry for prop crates.

### Changed

- New camera framing, key/rim lighting, exposure and bloom tuning per theme; ground is rendered from the physics floor body using the active palette instead of a separate decorative disc.
- Produce material presets carry friction/restitution/rolling coefficients; spherical and capsule finishes can be swapped for fruit visuals.
- Body default color is now `null` so material preset colors are no longer overridden by a salmon fallback.
- Backdrop gradient lifted and glow repositioned so the studio wall is visible above the floor.

### Fixed

- Steel, oak, brass and clay bodies all rendered salmon because `Body` forced a default color over the material preset.
- Produce bodies could not be selected or spring-dragged: picking raycast only the top level and missed the fruit groups.
- Z-fighting between the decorative floor and the physics ground body.
- AudioContext errors on React StrictMode remount (resume/close promises now handled).
- Light theme was blown out by the pool glow; exposure, key intensity and palette rebalanced.

### Verification

- `npm test`: 9/9 passing (added rolling resistance contract; settled box now asserts < 2 cm penetration).
- `npm run build`: 796 kB JS / 217 kB gzip, 11.1 kB CSS / 3.0 kB gzip.
- Headless Chrome (hardware ANGLE): Market Day, Box Pyramid and Produce Rain render without console errors; 60 FPS, ~0.3–0.7 ms per fixed step.

## [2.0.0] - 2026-12-10

Complete rebuild as PhysicsOne 3D. The original 2D canvas sandbox is kept in `legacy/` for reference.

### Added

- Deterministic 3D rigid-body engine written from scratch (`src/engine`), with no third-party physics library:
  - fixed 1/120 s timestep, accumulator, max 8 substeps, interpolated rendering;
  - seeded mulberry32 RNG, stable ordering, FNV-1a checksum over quantized state;
  - sphere, box, capsule and cylinder bodies with quaternion orientation and world-space inverse inertia;
  - SAT box/box with face clipping and edge contacts, sphere/box, sphere/sphere, sampled capsule and cylinder contacts;
  - sequential impulses with warm starting, accumulated two-tangent Coulomb friction, restitution threshold;
  - split-impulse position correction with slop and correction clamp;
  - ball and distance joints, mouse drag spring, impulse tool;
  - union-find island sleeping, spatial-hash broadphase, sphere CCD, speed clamps and NaN recovery;
  - JSON scene serialization with checksum-preserving round trip.
- Three.js renderer (`src/render/viewport.js`): PBR clay/steel/oak/rubber/brass/glass, PMREM IBL, ACES tone mapping, soft shadows, bloom, contact blob shadows, impact rings/sparks, debug overlays, damped orbit camera, preset views, mobile gestures.
- React UI: full-screen viewport, tool rail, collapsible five-tab panel, timeline with record/replay/scrub, step-time and energy graphs, JSON export/import, warm dark and daylight themes.
- Eight presets: Domino Run, Box Pyramid, Jenga Tower, Newton's Cradle, Wrecking Ball, Ball Rain, Moon Gravity, Ragdoll Drop.
- Vitest suite covering determinism, save/load, rest stability, 30 s stack drift and sleeping, elastic energy, high-speed tunneling, Coulomb slope behavior, capsule/cylinder rest and NaN safety.

### Changed

- Position integration uses the trapezoidal average of start/end velocity and start-of-step velocities for restitution, removing the bounce energy gain.
- Speed and angular-speed clamps are applied after integration and joints.
- Rendering is fully decoupled from simulation: meshes interpolate between `prevPos/prevQuat` and the current pose.

### Fixed

- `normalizeV` returned a length instead of the out vector, producing NaN at the first sphere/floor contact.
- Elastic impacts gained 8–13 % energy per test window; now below 1 %.
- Ramp test placed the box inside the ramp due to an inverted normal offset.
- Debug overlay created geometries every frame without disposal (GPU leak).
- Impact FX and debug objects were not released when switching worlds.
- Material changes did not rebuild the body mesh.

### Removed

- The single-file 2D `physics-sandbox.jsx` from the application entry point (moved to `legacy/`).
- Placeholder README claims and external demo images that did not describe the 3D build.

### Verification

- `npm test`: 8/8 passing.
- `npm run build`: production bundle builds (769 kB JS / 207 kB gzip, 10.9 kB CSS / 2.9 kB gzip).
- Headless Chrome smoke test: scene switching, spawning, record/replay/scrub, debug overlays, theme switch, no console errors.
