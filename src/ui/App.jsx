import { useEffect, useRef, useState } from 'react';
import { World } from '../engine/world.js';
import { loadScene, SCENES } from '../game/scenes.js';
import { Viewport } from '../render/viewport.js';
import { materialFor, physicsMaterial } from '../game/materials.js';
import { createJoint, localAnchorFromWorld } from '../engine/joints.js';
import { StatsHud, Timeline } from './hud.jsx';
import { RightPanel } from './RightPanel.jsx';
import { Icon } from './icons.jsx';
import './styles.css';

const TOOLS = [
  ['select', 'Select / drag'],
  ['sphere', 'Spawn sphere'],
  ['box', 'Spawn cube'],
  ['triangle', 'Spawn triangle'],
  ['capsule', 'Spawn capsule'],
  ['cylinder', 'Spawn cylinder'],
  ['static', 'Static block'],
  ['joint', 'Ball joint'],
  ['force', 'Apply impulse'],
  ['delete', 'Delete body'],
];

function pushGraph(arr, v) {
  arr.push(v);
  if (arr.length > 48) arr.shift();
}

function applyReplayFrame(world, rep) {
  if (!rep.frames.length) return;
  const idx = Math.max(0, Math.min(rep.frames.length - 1, Math.floor(rep.t / world.fixedDt)));
  const frame = rep.frames[idx];
  if (!frame) return;
  const { ids, data } = frame;
  for (let i = 0; i < ids.length; i++) {
    const body = world.getBody(ids[i]);
    if (!body) continue;
    const o = i * 7;
    body.pos.x = body.prevPos.x = data[o];
    body.pos.y = body.prevPos.y = data[o + 1];
    body.pos.z = body.prevPos.z = data[o + 2];
    body.quat.x = body.prevQuat.x = data[o + 3];
    body.quat.y = body.prevQuat.y = data[o + 4];
    body.quat.z = body.prevQuat.z = data[o + 5];
    body.quat.w = body.prevQuat.w = data[o + 6];
  }
  world.alpha = 0;
}

function snapshotBody(body) {
  if (!body) return null;
  return {
    id: body.id,
    type: body.shape.type,
    mass: body.mass,
    friction: body.material.friction,
    restitution: body.material.restitution,
    sleeping: body.sleeping,
    speed: Math.hypot(body.vel.x, body.vel.y, body.vel.z),
    position: [body.pos.x, body.pos.y, body.pos.z],
    velocity: [body.vel.x, body.vel.y, body.vel.z],
  };
}

export default function App() {
  const containerRef = useRef(null);
  const worldRef = useRef(null);
  const viewportRef = useRef(null);
  const replayRef = useRef(null);
  const recordedFramesRef = useRef([]);
  const jointFirstRef = useRef(null);
  const actionsRef = useRef({});
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const gizmoEditRef = useRef(null);
  const gizmoUpdateRef = useRef(0);
  const stepHistoryRef = useRef([]);
  const energyHistoryRef = useRef([]);
  const lastStepMsRef = useRef(0);
  const toastTimerRef = useRef(0);
  const importRef = useRef(null);

  const [sceneId, setSceneId] = useState(SCENES[0].id);
  const [tool, setToolState] = useState('select');
  const [material, setMaterialState] = useState('apple');
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [selectedId, setSelectedId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [theme, setTheme] = useState('dark');
  const [sound, setSound] = useState(true);
  const [ao, setAo] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState('simulate');
  const [debug, setDebug] = useState({
    grid: false, aabbs: false, contacts: false, joints: false, sleeping: false, trails: false,
  });
  const [stats, setStats] = useState({
    fps: 60, bodies: 0, awake: 0, contacts: 0, stepMs: 0, checksum: '00000000',
    steps: 0, energy: 0, time: 0, seed: SCENES[0].seed, maxPenetration: 0,
  });
  const [graphs, setGraphs] = useState({ step: [], energy: [] });
  const [recording, setRecording] = useState(false);
  const [recordingCount, setRecordingCount] = useState(0);
  const [hasReplay, setHasReplay] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [replayProgress, setReplayProgress] = useState(0);
  const [gravity, setGravity] = useState(-9.81);
  const [velIters, setVelItersState] = useState(24);
  const [posIters, setPosItersState] = useState(3);
  // Selection must not drop a transform gizmo over the body: clicking and
  // dragging should simply grab and throw. The gizmo is opt-in from Inspector.
  const [gizmoMode, setGizmoMode] = useState('off');
  const [snap, setSnap] = useState(false);
  const [history, setHistory] = useState({ undo: 0, redo: 0 });
  const [toast, setToast] = useState(null);

  const pausedRef = useRef(paused);
  const speedRef = useRef(speed);
  const selectedIdRef = useRef(selectedId);
  const materialRef = useRef(material);
  const debugRef = useRef(debug);
  const recordingRef = useRef(recording);
  pausedRef.current = paused;
  speedRef.current = speed;
  selectedIdRef.current = selectedId;
  materialRef.current = material;
  debugRef.current = debug;
  recordingRef.current = recording;

  const showToast = (msg) => {
    setToast(msg);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 1700);
  };

  const refreshSelected = (world) => {
    const id = selectedIdRef.current;
    setSelected(id == null ? null : snapshotBody(world.getBody(id)));
  };

  const syncHistory = () => {
    setHistory({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
  };

  const pushHistory = (label) => {
    const world = worldRef.current;
    if (!world) return;
    undoStackRef.current.push({ label, json: world.serialize() });
    if (undoStackRef.current.length > 50) undoStackRef.current.shift();
    redoStackRef.current.length = 0;
    syncHistory();
  };

  const restoreWorld = (json, keepSelection = false) => {
    const world = World.fromJSON(json);
    replayRef.current = null;
    recordedFramesRef.current = [];
    jointFirstRef.current = null;
    gizmoEditRef.current = null;
    worldRef.current = world;
    viewportRef.current?.setWorld(world);
    const keepId = keepSelection && selectedIdRef.current != null && world.getBody(selectedIdRef.current)
      ? selectedIdRef.current
      : null;
    setSelectedId(keepId);
    setSelected(keepId == null ? null : snapshotBody(world.getBody(keepId)));
    viewportRef.current?.setSelected(keepId);
    setGravity(world.gravity.y);
    setVelItersState(world.velocityIterations);
    setPosItersState(world.positionIterations);
    setRecording(false);
    setRecordingCount(0);
    setHasReplay(false);
    setReplaying(false);
    setReplayProgress(0);
    setStats((s) => ({
      ...s,
      seed: world.seed,
      time: world.time,
      steps: 0,
      bodies: world.bodies.length,
      awake: world.stats.awake,
      contacts: 0,
      maxPenetration: 0,
    }));
  };

  const undo = () => {
    const entry = undoStackRef.current.pop();
    if (!entry) return;
    const current = worldRef.current?.serialize();
    if (current) redoStackRef.current.push({ label: entry.label, json: current });
    restoreWorld(entry.json, true);
    syncHistory();
    showToast(`Undo: ${entry.label}`);
  };

  const redo = () => {
    const entry = redoStackRef.current.pop();
    if (!entry) return;
    const current = worldRef.current?.serialize();
    if (current) undoStackRef.current.push({ label: entry.label, json: current });
    restoreWorld(entry.json, true);
    syncHistory();
    showToast(`Redo: ${entry.label}`);
  };

  const switchScene = (id) => {
    const scene = SCENES.find((s) => s.id === id) || SCENES[0];
    const world = new World({ seed: scene.seed });
    loadScene(world, scene);
    replayRef.current = null;
    recordedFramesRef.current = [];
    undoStackRef.current = [];
    redoStackRef.current = [];
    gizmoEditRef.current = null;
    syncHistory();
    worldRef.current = world;
    const vp = viewportRef.current;
    if (vp) {
      vp.setWorld(world);
      vp.applySceneView(scene.view);
    }
    setSceneId(scene.id);
    setSelectedId(null);
    setSelected(null);
    setGravity(world.gravity.y);
    setVelItersState(world.velocityIterations);
    setPosItersState(world.positionIterations);
    setRecording(false);
    setRecordingCount(0);
    setHasReplay(false);
    setReplaying(false);
    setReplayProgress(0);
    setStats((s) => ({ ...s, seed: world.seed, time: 0, steps: 0, contacts: 0, awake: world.stats.awake, bodies: world.bodies.length }));
  };

  const spawn = (kind, point) => {
    const world = worldRef.current;
    if (!world) return;
    const preset = materialFor(materialRef.current);
    const base = { material: physicsMaterial(preset.key), color: preset.color };
    let cfg;
    let centerY;
    if (kind === 'sphere') {
      cfg = { shape: { type: 'sphere', radius: 0.32 }, mass: 1.2 };
      centerY = 1.5;
    } else if (kind === 'box') {
      cfg = { shape: { type: 'box', halfExtents: [0.34, 0.34, 0.34] }, mass: 1 };
      centerY = 1.5;
    } else if (kind === 'triangle') {
      cfg = { shape: { type: 'wedge', halfExtents: [0.4, 0.34, 0.32] }, mass: 0.9 };
      centerY = 1.5;
    } else if (kind === 'capsule') {
      cfg = { shape: { type: 'capsule', radius: 0.23, halfLength: 0.34 }, mass: 1 };
      centerY = 1.6;
    } else if (kind === 'cylinder') {
      cfg = { shape: { type: 'cylinder', radius: 0.3, halfHeight: 0.4 }, mass: 1.1 };
      centerY = 1.6;
    } else if (kind === 'static') {
      cfg = { shape: { type: 'box', halfExtents: [0.85, 0.35, 0.85] }, mass: 0 };
      centerY = 0.35;
    } else {
      return;
    }
    const x = point?.x ?? 0;
    const z = point?.z ?? 0;
    pushHistory('Spawn ' + kind);
    const body = world.addBody({ ...cfg, ...base, position: [x, centerY, z] });
    setSelectedId(body.id);
    setSelected(snapshotBody(body));
    world.wakeBody(body.id);
    showToast('Spawned ' + kind);
  };

  const vpSafe = () => viewportRef.current || {};

  const deleteBody = (id) => {
    const world = worldRef.current;
    if (!world || !world.getBody(id)) return;
    pushHistory('Delete body');
    world.removeBody(id);
    if (selectedIdRef.current === id) {
      setSelectedId(null);
      setSelected(null);
    }
    showToast('Body removed');
  };

  const forceBody = (id, point) => {
    const world = worldRef.current;
    const body = world?.getBody(id);
    if (!body || body.isStatic) return;
    const cam = vpSafe().camera?.position;
    let dx = point.x - (cam?.x ?? 0);
    let dy = point.y - (cam?.y ?? 0);
    let dz = point.z - (cam?.z ?? 0);
    const len = Math.hypot(dx, dy, dz) || 1;
    const j = 7 * body.mass;
    body.wake();
    body.vel.x += (dx / len) * j * body.invMass;
    body.vel.y += (dy / len) * j * body.invMass + 1.2;
    body.vel.z += (dz / len) * j * body.invMass;
    showToast('Impulse applied');
  };

  const jointPick = (id, point) => {
    const world = worldRef.current;
    const first = jointFirstRef.current;
    if (!first) {
      jointFirstRef.current = { id, point };
      showToast('Joint: pick the second body');
      return;
    }
    jointFirstRef.current = null;
    if (first.id === id) return;
    const a = world.getBody(first.id);
    const b = world.getBody(id);
    if (!a || !b) return;
    const dx = b.pos.x - a.pos.x;
    const dy = b.pos.y - a.pos.y;
    const dz = b.pos.z - a.pos.z;
    if (Math.hypot(dx, dy, dz) > 5) {
      showToast('Bodies are too far apart for a joint');
      return;
    }
    const mid = {
      x: (first.point.x + point.x) / 2,
      y: (first.point.y + point.y) / 2,
      z: (first.point.z + point.z) / 2,
    };
    const anchorA = localAnchorFromWorld(a, mid);
    const anchorB = localAnchorFromWorld(b, mid);
    const joint = createJoint(
      {
        type: 'ball',
        aId: a.id,
        bId: b.id,
        anchorA: [anchorA.x, anchorA.y, anchorA.z],
        anchorB: [anchorB.x, anchorB.y, anchorB.z],
      },
      (bid) => world.getBody(bid),
    );
    if (joint) {
      pushHistory('Create joint');
      world.addJoint(joint);
      showToast('Ball joint created');
    }
  };

  const togglePause = () => {
    setPaused((p) => {
      pausedRef.current = !p;
      return !p;
    });
  };

  const toggleRecord = () => {
    const world = worldRef.current;
    if (!world || replayRef.current) return;
    if (recordingRef.current) {
      const frames = world.recording ? world.recording.slice() : [];
      world.stopRecording();
      recordedFramesRef.current = frames;
      setRecording(false);
      setRecordingCount(0);
      setHasReplay(frames.length > 0);
      showToast(`Recorded ${frames.length} frames`);
    } else {
      world.startRecording(2400);
      recordedFramesRef.current = [];
      setRecording(true);
      setRecordingCount(0);
      setPaused(false);
      pausedRef.current = false;
      showToast('Recording simulation');
    }
  };

  const startReplay = () => {
    const world = worldRef.current;
    const frames = recordedFramesRef.current;
    if (!world || !frames.length || replayRef.current) return;
    replayRef.current = {
      frames,
      duration: frames.length * world.fixedDt,
      t: 0,
      snapshot: world.serialize(),
    };
    applyReplayFrame(world, replayRef.current);
    setReplaying(true);
    setReplayProgress(0);
    setPaused(false);
    pausedRef.current = false;
  };

  const stopReplay = () => {
    const rep = replayRef.current;
    if (!rep) return;
    replayRef.current = null;
    const world = World.fromJSON(rep.snapshot);
    worldRef.current = world;
    viewportRef.current?.setWorld(world);
    setReplaying(false);
    setReplayProgress(0);
    setRecording(false);
    setSelectedId(null);
    setSelected(null);
    setStats((s) => ({ ...s, seed: world.seed }));
  };

  const scrubReplay = (v) => {
    const rep = replayRef.current;
    if (!rep) return;
    rep.t = v * rep.duration;
    applyReplayFrame(worldRef.current, rep);
    setReplayProgress(v);
  };

  const stepOnce = () => {
    const rep = replayRef.current;
    setPaused(true);
    pausedRef.current = true;
    const world = worldRef.current;
    if (rep) {
      rep.t = Math.min(rep.duration, rep.t + world.fixedDt);
      applyReplayFrame(world, rep);
      setReplayProgress(rep.duration ? rep.t / rep.duration : 0);
    } else if (world) {
      const t0 = performance.now();
      world.stepOnce();
      lastStepMsRef.current = performance.now() - t0;
    }
  };

  const applyMaterial = (key) => {
    setMaterialState(key);
    const world = worldRef.current;
    const id = selectedIdRef.current;
    if (id != null && world) {
      const body = world.getBody(id);
      if (body) {
        if (body.material.key !== key) pushHistory('Apply material');
        body.material = physicsMaterial(key);
        body.color = materialFor(key).color;
        viewportRef.current?.refreshBody(id);
        setSelected(snapshotBody(body));
        showToast('Material applied');
        return;
      }
    }
  };

  const editSelected = (patch) => {
    const world = worldRef.current;
    const body = world?.getBody(selectedIdRef.current);
    if (!body) return;
    if (patch.friction !== undefined) body.material.friction = patch.friction;
    if (patch.restitution !== undefined) body.material.restitution = patch.restitution;
    setSelected(snapshotBody(body));
  };

  const deleteSelected = () => {
    if (selectedIdRef.current != null) deleteBody(selectedIdRef.current);
  };

  const gizmoStart = () => {
    gizmoEditRef.current = { wasPaused: pausedRef.current, pushed: false };
    if (!pausedRef.current) {
      pausedRef.current = true;
      setPaused(true);
    }
  };

  const gizmoChange = () => {
    const edit = gizmoEditRef.current;
    if (edit && !edit.pushed) {
      edit.pushed = true;
      pushHistory('Move body');
    }
  };

  const gizmoEnd = () => {
    const edit = gizmoEditRef.current;
    gizmoEditRef.current = null;
    if (edit && !edit.wasPaused) {
      pausedRef.current = false;
      setPaused(false);
    }
  };

  const gizmoUpdate = (id) => {
    const now = performance.now();
    if (now - gizmoUpdateRef.current < 90) return;
    gizmoUpdateRef.current = now;
    setSelected(snapshotBody(worldRef.current?.getBody(id)));
  };

  const exportScene = () => {
    const world = worldRef.current;
    if (!world) return;
    const blob = new Blob([JSON.stringify(world.serialize(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'physicsone-scene.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Scene exported');
  };

  const importScene = () => importRef.current?.click();

  const onImportFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const world = World.fromJSON(data);
      replayRef.current = null;
      recordedFramesRef.current = [];
      worldRef.current = world;
      viewportRef.current?.setWorld(world);
      setSceneId('custom');
      setGravity(world.gravity.y);
      setVelItersState(world.velocityIterations);
      setPosItersState(world.positionIterations);
      setSelectedId(null);
      setSelected(null);
      setRecording(false);
      setHasReplay(false);
      setReplaying(false);
      setReplayProgress(0);
      setStats((s) => ({ ...s, seed: world.seed, time: world.time, bodies: world.bodies.length }));
      showToast('Scene imported');
    } catch {
      showToast('Could not read that scene file');
    }
  };

  actionsRef.current = {
    spawn,
    deleteBody,
    forceBody,
    jointPick,
    pick: (id) => {
      setSelectedId(id);
      setSelected(id == null ? null : snapshotBody(worldRef.current?.getBody(id)));
    },
    togglePause,
    step: stepOnce,
    undo,
    redo,
    gizmoStart,
    gizmoChange,
    gizmoEnd,
    gizmoUpdate,
    focusSelected: () => {
      if (selectedIdRef.current != null) viewportRef.current?.focusBody(selectedIdRef.current);
      else viewportRef.current?.resetCamera();
    },
    toggleDebug: () => {
      const d = debugRef.current;
      const on = !(d.aabbs || d.contacts);
      updateDebug({ aabbs: on, contacts: on });
    },
  };

  const updateDebug = (patch) => {
    setDebug((d) => {
      const next = { ...d, ...patch };
      debugRef.current = next;
      viewportRef.current?.setDebug(next);
      return next;
    });
  };

  useEffect(() => {
    const world = new World({ seed: SCENES[0].seed });
    loadScene(world, SCENES[0]);
    worldRef.current = world;
    const vp = new Viewport(containerRef.current, {
      onPick: (id) => actionsRef.current.pick(id),
      onJointPick: (id, point) => actionsRef.current.jointPick(id, point),
      onDelete: (id) => actionsRef.current.deleteBody(id),
      onForce: (id, point) => actionsRef.current.forceBody(id, point),
      onSpawn: (kind, point) => actionsRef.current.spawn(kind, point),
      onGizmoStart: () => actionsRef.current.gizmoStart(),
      onGizmoChange: () => actionsRef.current.gizmoChange(),
      onGizmoEnd: () => actionsRef.current.gizmoEnd(),
      onGizmoUpdate: (id) => actionsRef.current.gizmoUpdate(id),
    });
    viewportRef.current = vp;
    vp.setWorld(world);
    vp.applySceneView(SCENES[0].view);
    setStats((s) => ({ ...s, seed: world.seed, bodies: world.bodies.length, awake: world.stats.awake }));

    let raf = 0;
    let last = performance.now();
    let statTimer = 0;
    let fps = 60;
    let replayPub = 0;

    const tick = (now) => {
      const dtReal = Math.min((now - last) / 1000, 0.1);
      last = now;
      const current = worldRef.current;
      const view = viewportRef.current;
      if (current && view) {
        const rep = replayRef.current;
        if (rep) {
          if (!pausedRef.current) {
            rep.t = Math.min(rep.duration, rep.t + dtReal);
            applyReplayFrame(current, rep);
            if (rep.t >= rep.duration) {
              setPaused(true);
              pausedRef.current = true;
            }
          }
          replayPub += dtReal;
          if (replayPub > 0.08) {
            replayPub = 0;
            setReplayProgress(rep.duration ? rep.t / rep.duration : 0);
          }
        } else if (!pausedRef.current) {
          const t0 = performance.now();
          const steps = current.advance(dtReal * speedRef.current);
          if (steps > 0) lastStepMsRef.current = (performance.now() - t0) / steps;
        }
        view.render(current, dtReal);

        fps = fps * 0.92 + (1 / Math.max(dtReal, 1e-3)) * 0.08;
        statTimer += dtReal;
        if (statTimer >= 0.25) {
          statTimer = 0;
          const energy = current.energy();
          pushGraph(stepHistoryRef.current, lastStepMsRef.current);
          pushGraph(energyHistoryRef.current, energy);
          setGraphs({
            step: stepHistoryRef.current.slice(),
            energy: energyHistoryRef.current.slice(),
          });
          setStats({
            fps,
            bodies: current.bodies.length,
            awake: current.stats.awake,
            contacts: current.stats.contacts,
            stepMs: lastStepMsRef.current,
            checksum: current.checksum().toString(16).padStart(8, '0'),
            steps: current.stats.steps,
            energy,
            time: current.time,
            seed: current.seed,
            maxPenetration: current.stats.maxPenetration,
          });
          refreshSelected(current);
          if (current.recording) setRecordingCount(current.recording.length);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      vp.dispose();
      viewportRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    viewportRef.current?.setTool(tool);
  }, [tool]);

  useEffect(() => {
    viewportRef.current?.setDebug(debug);
  }, [debug]);

  useEffect(() => {
    viewportRef.current?.setSelected(selectedId);
  }, [selectedId]);

  useEffect(() => {
    viewportRef.current?.applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    viewportRef.current?.setSound(sound);
  }, [sound]);

  useEffect(() => {
    viewportRef.current?.setAO(ao);
  }, [ao]);

  useEffect(() => {
    viewportRef.current?.setGizmoMode(gizmoMode);
  }, [gizmoMode]);

  useEffect(() => {
    viewportRef.current?.setSnap(snap);
  }, [snap]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) actionsRef.current.redo();
        else actionsRef.current.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        actionsRef.current.redo();
        return;
      }
      if (mod) return;
      if (e.code === 'Space') {
        e.preventDefault();
        actionsRef.current.togglePause();
      } else if (e.key === '.') {
        e.preventDefault();
        actionsRef.current.step();
      } else if (e.key === 'Escape') {
        jointFirstRef.current = null;
        actionsRef.current.pick(null);
      } else if (e.key.toLowerCase() === 'o') {
        actionsRef.current.toggleDebug();
      } else if (e.key.toLowerCase() === 'g') {
        updateDebug({ grid: !debugRef.current.grid });
      } else if (e.key.toLowerCase() === 't') {
        updateDebug({ trails: !debugRef.current.trails });
      } else if (e.key.toLowerCase() === 'f') {
        actionsRef.current.focusSelected();
      } else if (e.key.toLowerCase() === 'r') {
        viewportRef.current?.resetCamera();
      } else if (e.key === '1') {
        setGizmoMode('translate');
      } else if (e.key === '2') {
        setGizmoMode('rotate');
      } else if (e.key.toLowerCase() === 'z') {
        actionsRef.current.undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sceneLabel = SCENES.find((s) => s.id === sceneId)?.label || 'Custom scene';

  const panelModel = {
    sceneId,
    onScene: switchScene,
    gravity,
    onGravity: (v) => {
      setGravity(v);
      if (worldRef.current) worldRef.current.gravity.y = v;
    },
    velIters,
    onVelIters: (v) => {
      setVelItersState(v);
      if (worldRef.current) worldRef.current.velocityIterations = v;
    },
    posIters,
    onPosIters: (v) => {
      setPosItersState(v);
      if (worldRef.current) worldRef.current.positionIterations = v;
    },
    onResetScene: () => {
      const scene = SCENES.find((s) => s.id === sceneId);
      switchScene(scene ? scene.id : SCENES[0].id);
    },
    onWakeAll: () => {
      worldRef.current?.bodies.forEach((b) => b.wake());
      showToast('All bodies awake');
    },
    selected,
    onEditSelected: editSelected,
    onWakeSelected: () => {
      const body = worldRef.current?.getBody(selectedIdRef.current);
      body?.wake();
      setSelected(snapshotBody(body));
    },
    onSleepSelected: () => {
      const body = worldRef.current?.getBody(selectedIdRef.current);
      body?.sleep();
      setSelected(snapshotBody(body));
    },
    onFocusSelected: () => actionsRef.current.focusSelected(),
    onDeleteSelected: deleteSelected,
    material,
    onMaterial: applyMaterial,
    debug,
    onDebug: (key) => updateDebug({ [key]: !debugRef.current[key] }),
    stats,
    theme,
    onTheme: setTheme,
    sound,
    onSound: setSound,
    ao,
    onAO: setAo,
    gizmoMode,
    onGizmoMode: setGizmoMode,
    snap,
    onSnap: setSnap,
    history,
    onUndo: undo,
    onRedo: redo,
    onView: (name) => {
      if (name === 'iso') viewportRef.current?.setView('iso');
      else viewportRef.current?.setView(name);
    },
    onResetCamera: () => viewportRef.current?.resetCamera(),
    onExport: exportScene,
    onImport: importScene,
  };

  return (
    <div className="app" data-theme={theme}>
      <div className="viewport" ref={containerRef} />
      <div className="hud">
        <div className="rail">
          {TOOLS.map(([id, label], i) => (
            <span key={id} style={{ display: 'contents' }}>
              {i === 5 || i === 8 ? <div className="divider" /> : null}
              <button
                className={tool === id ? 'active' : ''}
                onClick={() => setToolState(id)}
                title={label}
                aria-label={label}
              >
                <Icon name={id} />
              </button>
            </span>
          ))}
        </div>

        <StatsHud label={sceneLabel} stats={stats} />

        <RightPanel
          open={panelOpen}
          onToggle={() => setPanelOpen((v) => !v)}
          tab={tab}
          onTab={setTab}
          model={panelModel}
        />

        <Timeline
          paused={paused}
          onTogglePause={togglePause}
          onStep={stepOnce}
          speed={speed}
          onSpeed={setSpeed}
          simTime={stats.time}
          recording={recording}
          recordingCount={recordingCount}
          onToggleRecord={toggleRecord}
          hasReplay={hasReplay}
          replaying={replaying}
          replayProgress={replayProgress}
          onReplay={startReplay}
          onStopReplay={stopReplay}
          onScrub={scrubReplay}
          graphs={graphs}
          onExport={exportScene}
          onImport={importScene}
        />
      </div>

      {toast ? <div className="toast">{toast}</div> : null}

      <input
        ref={importRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={onImportFile}
      />
    </div>
  );
}
