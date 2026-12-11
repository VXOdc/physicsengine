// Three.js viewport: PBR desk-toy presentation plus picking, dragging,
// camera moves, impact FX and debug overlays. Rendering only — no physics.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { materialFor } from '../game/materials.js';
import { shapeAABB } from '../engine/shapes.js';
import { canRenderProduce, createProduceVisual, disposeProduceCache } from './produce.js';
import { createBackdrop, createSurfaceMaps } from './studio.js';
import { ImpactAudio } from './audio.js';

const UP = new THREE.Vector3(0, 1, 0);
// The camera is boxed in over the desk so it can never leave the studio.
// The floor is 48 m across, so these limits keep the eye far from its edge.
const PAN_LIMIT = 5;
const CAMERA_XZ_LIMIT = 14;
const CAMERA_Y_MIN = 0.5;
const CAMERA_Y_MAX = 16;
const PAN_SPEED = 0.4;
const ORBIT_SPEED = 0.9;
const ZOOM_SPEED = 0.85;
const CAMERA_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]);
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _aabb = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };

function radialTexture(inner = 'rgba(255,255,255,0.9)', outer = 'rgba(255,255,255,0)') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.55, inner.replace(/[\d.]+\)$/, '0.25)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function geometryFor(shape) {
  switch (shape.type) {
    case 'sphere':
      return new THREE.SphereGeometry(shape.radius, 40, 28);
    case 'capsule': {
      const r = shape.radius;
      return new THREE.CapsuleGeometry(r, shape.halfLength * 2, 12, 24);
    }
    case 'cylinder':
      return new THREE.CylinderGeometry(shape.radius, shape.radius, shape.halfHeight * 2, 40, 1);
    case 'wedge': {
      // Triangular prism matching the physics hull: base 2hx, height 2hy,
      // depth 2hz, extruded along Z with a small visual bevel.
      const h = shape.halfExtents;
      const tri = new THREE.Shape();
      tri.moveTo(-h.x, -h.y * 2 / 3);
      tri.lineTo(h.x, -h.y * 2 / 3);
      tri.lineTo(0, h.y * 4 / 3);
      tri.closePath();
      const geo = new THREE.ExtrudeGeometry(tri, {
        depth: h.z * 2,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 2,
        curveSegments: 1,
      });
      geo.translate(0, 0, -h.z);
      geo.computeVertexNormals();
      return geo;
    }
    default: {
      const h = shape.halfExtents;
      const bevel = Math.min(0.035, Math.min(h.x, h.y, h.z) * 0.3);
      return new RoundedBoxGeometry(h.x * 2, h.y * 2, h.z * 2, 3, bevel);
    }
  }
}

const BUMP_SCALE = { clay: 0.035, oak: 0.05, steel: 0.018, rubber: 0.04, brass: 0.02, stone: 0.06 };

function isGroundBody(body) {  return body.isStatic && body.shape.type === 'box' &&
    Math.min(body.shape.halfExtents.x, body.shape.halfExtents.z) >= 12;
}

function renderMaterialFor(body, maps) {
  const preset = materialFor(body.material.key);
  const color = body.color || preset.color;
  if (preset.transmission) {
    return new THREE.MeshPhysicalMaterial({
      color,
      roughness: preset.roughness,
      metalness: preset.metalness,
      transmission: preset.transmission,
      thickness: preset.thickness ?? 0.5,
      transparent: true,
      opacity: 0.9,
      ior: 1.45,
      envMapIntensity: 1.1,
    });
  }
  const bumpKey = maps[preset.key] ? preset.key : 'clay';
  return new THREE.MeshStandardMaterial({
    color,
    roughness: preset.roughness,
    metalness: preset.metalness,
    bumpMap: maps[bumpKey],
    bumpScale: BUMP_SCALE[bumpKey] ?? 0.03,
    envMapIntensity: preset.metalness > 0.5 ? 1.35 : 1.0,
  });
}

// Transparent decor (contact-shadow decals, stage pool, rings, dust) must not
// enter the AO gbuffer: the normal pass would treat those quads as solid
// occluders and multiply the floor beneath them to black.
class OcclusionPass extends GTAOPass {
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    // The backdrop canvas texture gets drawn as a dark quad into the gbuffer,
    // poisoning the normal/AO buffers. AO only needs geometry.
    const background = this.scene.background;
    this.scene.background = null;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    this.scene.background = background;
  }

  overrideVisibility() {
    super.overrideVisibility();
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some((m) => m.transparent || m.blending !== THREE.NormalBlending)) {
        cache.set(o, o.visible);
        o.visible = false;
      }
    });
  }
}

export class Viewport {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.tool = 'select';
    this.debug = { grid: false, aabbs: false, contacts: false, joints: false, sleeping: false, trails: false };
    this.selectedId = null;
    this.records = new Map();
    this.trailRecords = new Map();
    this.drag = null;
    this.downInfo = null;
    this.theme = 'dark';
    this.time = 0;
    this.impactFx = [];
    this.cameraTween = null;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x3b2a1f, 26, 80);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
    this.camera.position.set(7.0, 4.8, 9.4);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.15, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 20;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.update();
    this.keys = new Set();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    this.maps = createSurfaceMaps();
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    for (const map of Object.values(this.maps)) map.anisotropy = Math.min(8, maxAniso);
    this.backdrops = { dark: createBackdrop('dark'), light: createBackdrop('light') };
    this.groundMaterials = new Set();
    this.audio = new ImpactAudio();
    this._setupLights();
    this._setupStage();

    this.bodyGroup = new THREE.Group();
    this.debugGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.trailGroup = new THREE.Group();
    this.ropeGroup = new THREE.Group();
    this.scene.add(this.bodyGroup, this.debugGroup, this.fxGroup, this.trailGroup, this.ropeGroup);
    this.ropeMeshes = new Map();
    this.ropeGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    this.ropeMaterial = new THREE.MeshStandardMaterial({
      color: 0x241d18, roughness: 0.82, metalness: 0.12,
    });

    this.gizmoMode = 'translate';
    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setSize(0.9);
    this.gizmo.setSpace('world');
    this.gizmo.enabled = false;
    this.gizmoHelper = this.gizmo.getHelper();
    this.scene.add(this.gizmoHelper);
    this.gizmo.addEventListener('dragging-changed', (e) => {
      this.controls.enabled = !e.value;
      if (e.value) {
        this.gizmoChanged = false;
        this.callbacks.onGizmoStart?.(this.gizmo.object?.userData.bodyId ?? null);
      } else {
        this.callbacks.onGizmoEnd?.(this.gizmo.object?.userData.bodyId ?? null, this.gizmoChanged);
        this.gizmoChanged = false;
      }
    });
    this.gizmo.addEventListener('objectChange', () => {
      if (!this.gizmoChanged) {
        this.gizmoChanged = true;
        this.callbacks.onGizmoChange?.(this.gizmo.object?.userData.bodyId ?? null);
      }
      this._applyGizmo();
    });

    this.blobTexture = radialTexture('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
    this.sparkTexture = radialTexture('rgba(255,236,205,0.95)', 'rgba(255,180,110,0)');

    // Multisampled HDR composer target: 4x MSAA with half-float colour keeps
    // geometric edges and produce silhouettes clean through bloom.
    const drawSize = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const composerTarget = new THREE.WebGLRenderTarget(drawSize.x, drawSize.y, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, composerTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Ground-truth ambient occlusion at world scale: soft contact darkening
    // under props, produce and stack seams. Runs before bloom so the bloom
    // threshold sees the occluded image.
    this.gtao = new OcclusionPass(this.scene, this.camera, drawSize.x, drawSize.y);
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.updateGtaoMaterial({
      radius: 0.32,
      distanceExponent: 1.2,
      thickness: 1.0,
      scale: 1.0,
      samples: 16,
      distanceFallOff: 1.0,
      screenSpaceRadius: false,
    });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 16 });
    this.aoEnabled = true;
    this.composer.addPass(this.gtao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.26, 0.55, 0.9);
    this.composer.addPass(this.bloom);

    this._bindPointer();
    this._bindKeyboard();
    this._bindResize();
    this.applyTheme(this.theme);
  }

  _setupLights() {
    this.hemi = new THREE.HemisphereLight(0xfff2e0, 0x22160e, 0.3);
    this.scene.add(this.hemi);

    // Shadowed key from the upper right reads like a product-photo key light.
    const key = new THREE.DirectionalLight(0xffe8cc, 2.0);
    this.keyLight = key;
    key.position.set(6.4, 10.5, 5.2);
    key.target.position.set(0, 0.6, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(4096, 4096);
    key.shadow.camera.left = -11;
    key.shadow.camera.right = 11;
    key.shadow.camera.top = 11;
    key.shadow.camera.bottom = -11;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 34;
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = 3.5;
    this.scene.add(key, key.target);

    // Colored rim accents lifted from the Still Good studio palette.
    const rimA = new THREE.PointLight(0xd8ef86, 13, 22, 1.8);
    rimA.position.set(-6.5, 3.2, -4.5);
    const rimB = new THREE.PointLight(0xc5b7f8, 11, 22, 1.8);
    rimB.position.set(6.8, 2.4, -5.5);
    const rimC = new THREE.PointLight(0xff9a6b, 7, 16, 1.8);
    rimC.position.set(-3.5, 1.4, 6.5);
    this.scene.add(rimA, rimB, rimC);

    const fill = new THREE.DirectionalLight(0xa9c2d6, 0.28);
    fill.position.set(-9, 6.5, -7);
    this.scene.add(fill);
  }

  _setupStage() {
    const poolTexture = radialTexture('rgba(255,255,255,0.85)', 'rgba(255,255,255,0)');
    this.pool = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 18),
      new THREE.MeshBasicMaterial({
        map: poolTexture, color: 0xffcd96, transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    this.pool.rotation.x = -Math.PI / 2;
    this.pool.position.y = 0.003;
    this.pool.renderOrder = 1;
    this.scene.add(this.pool);

    const ring = (inner, outer) => {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 96),
        new THREE.MeshBasicMaterial({
          color: 0xd8ef86, transparent: true, opacity: 0.42,
          side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.005;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      return mesh;
    };
    this.ringA = ring(4.55, 4.585);
    this.ringB = ring(3.06, 3.082);

    this.grid = new THREE.GridHelper(28, 28, 0xc7a583, 0x8a6d54);
    this.grid.position.y = 0.002;
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.16;
    this.grid.visible = this.debug.grid;
    this.scene.add(this.grid);
  }

  _bindResize() {
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    this.gtao.setSize(w, h);
  }

  _createGroundMaterial() {
    const back = this.backdrops[this.theme === 'light' ? 'light' : 'dark'];
    const mat = new THREE.MeshStandardMaterial({
      color: back.floor,
      roughness: 0.86,
      metalness: 0.03,
      bumpMap: this.maps.stone,
      bumpScale: 0.03,
      envMapIntensity: 0.5,
    });
    this.groundMaterials.add(mat);
    return mat;
  }

  applyTheme(theme) {
    this.theme = theme;
    const dark = theme !== 'light';
    const back = this.backdrops[dark ? 'dark' : 'light'];
    this.scene.background = back.texture;
    this.scene.fog.color.set(back.fog);
    for (const mat of this.groundMaterials) mat.color.set(back.floor);
    this.pool.material.color.set(back.pool);
    this.pool.material.opacity = dark ? 0.24 : 0.14;
    this.ringA.material.color.set(back.ringA);
    this.ringB.material.color.set(back.ringB);
    this.ringA.material.opacity = dark ? 0.42 : 0.3;
    this.ringB.material.opacity = dark ? 0.34 : 0.24;
    this.grid.material.opacity = dark ? 0.16 : 0.22;
    this.hemi.intensity = dark ? 0.3 : 0.5;
    this.keyLight.intensity = dark ? 2.0 : 1.55;
    this.scene.environmentIntensity = dark ? 0.55 : 0.6;
    this.renderer.toneMappingExposure = dark ? 0.95 : 0.85;
    this.gtao.blendIntensity = dark ? 0.85 : 0.55;
  }

  setAO(on) {
    this.aoEnabled = !!on;
    this.gtao.enabled = this.aoEnabled;
  }

  setSound(on) {
    this.audio.setEnabled(on);
    if (on) this.audio.unlock();
  }

  _bindPointer() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (e.button !== 0) return;
      // Let the transform gizmo own clicks on its handles.
      if (this.gizmo.enabled && (this.gizmo.dragging || this.gizmo.axis !== null)) return;
      this.downInfo = { x: e.clientX, y: e.clientY, time: performance.now(), moved: false };
      if (this.tool !== 'select') return;
      const hit = this.pickBody(e.clientX, e.clientY);
      if (!hit) return;
      const body = this.world?.getBody(hit.id);
      if (!body || body.isStatic) return;
      this.startDrag(body, hit.point, e);
    });

    el.addEventListener('pointermove', (e) => {
      if (this.gizmo.dragging) return;
      if (this.downInfo && Math.hypot(e.clientX - this.downInfo.x, e.clientY - this.downInfo.y) > 5) {
        this.downInfo.moved = true;
      }
      if (!this.drag) return;
      const p = this.rayToDragPlane(e.clientX, e.clientY);
      if (!p) return;
      this.world.setSpring(this.drag.body.id, p);
      this.drag.last = p;
    });

    const finish = (e) => {
      if (this.gizmo.dragging) return;
      const down = this.downInfo;
      this.downInfo = null;
      if (this.drag) {
        this.world.clearSpring(this.drag.body.id);
        this.controls.enabled = true;
        this.callbacks.onDragEnd?.(this.drag.body.id);
        this.drag = null;
        return;
      }
      if (!down || down.moved || e.type === 'pointercancel') return;
      this._handleClick(e.clientX, e.clientY);
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _bindKeyboard() {
    const typing = (el) => !!el && (
      el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' || el.isContentEditable
    );
    this._onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.keys.add(e.code);
        return;
      }
      if (!CAMERA_KEYS.has(e.code)) return;
      e.preventDefault();
      this.keys.add(e.code);
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onBlur = () => this.keys.clear();
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  _handleClick(cx, cy) {
    if (this.tool === 'select') {
      const hit = this.pickBody(cx, cy);
      this.callbacks.onPick?.(hit ? hit.id : null, hit?.point);
      return;
    }
    const hit = this.pickBody(cx, cy);
    if (this.tool === 'joint') {
      if (hit) this.callbacks.onJointPick?.(hit.id, hit.point);
      return;
    }
    if (this.tool === 'delete') {
      if (hit) this.callbacks.onDelete?.(hit.id);
      return;
    }
    if (this.tool === 'force') {
      if (hit) this.callbacks.onForce?.(hit.id, hit.point);
      return;
    }
    const p = this.pointerToFloor(cx, cy) || this.pickBody(cx, cy)?.point;
    if (p) this.callbacks.onSpawn?.(this.tool, p, hit?.id);
  }

  startDrag(body, point, event) {
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    this.drag = {
      body,
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, new THREE.Vector3(point.x, point.y, point.z)),
      last: point,
    };
    this.controls.enabled = false;
    body.wake();
    this.world.setSpring(body.id, point);
    this.downInfo = { x: event.clientX, y: event.clientY, time: performance.now(), moved: false };
    this.callbacks.onPick?.(body.id, point);
  }

  _ndc(cx, cy) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((cx - rect.left) / rect.width) * 2 - 1,
      -((cy - rect.top) / rect.height) * 2 + 1,
    );
  }

  pickBody(cx, cy) {
    if (!this.bodyGroup.children.length) return null;
    this.raycaster = this.raycaster || new THREE.Raycaster();
    this.raycaster.setFromCamera(this._ndc(cx, cy), this.camera);
    const hits = this.raycaster.intersectObjects(this.bodyGroup.children, true);
    if (!hits.length) return null;
    const h = hits[0];
    let node = h.object;
    while (node && node.userData.bodyId === undefined) node = node.parent;
    if (!node) return null;
    return { id: node.userData.bodyId, point: { x: h.point.x, y: h.point.y, z: h.point.z } };
  }

  pointerToFloor(cx, cy) {
    this.raycaster = this.raycaster || new THREE.Raycaster();
    this.raycaster.setFromCamera(this._ndc(cx, cy), this.camera);
    const plane = new THREE.Plane(UP, 0);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, out) ? { x: out.x, y: 0, z: out.z } : null;
  }

  rayToDragPlane(cx, cy) {
    this.raycaster = this.raycaster || new THREE.Raycaster();
    this.raycaster.setFromCamera(this._ndc(cx, cy), this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.drag.plane, out)
      ? { x: out.x, y: out.y, z: out.z }
      : null;
  }

  setWorld(world) {
    this.world = world;
    this.clearRecords();
    for (const fx of this.impactFx) this._retireFx(fx);
    this.impactFx.length = 0;
    this._clearDebug();
    this.sync(world);
    this._syncGizmo();
  }

  clearRecords() {
    for (const rec of this.records.values()) this._disposeRecord(rec);
    this.records.clear();
    this.bodyGroup.clear();
    this._clearRopes();
    for (const t of this.trailRecords.values()) {
      t.line.geometry.dispose();
      t.line.material.dispose();
    }
    this.trailRecords.clear();
    this.trailGroup.clear();
  }

  _disposeRecord(rec) {
    this.bodyGroup.remove(rec.mesh);
    rec.ownGeometry?.dispose();
    for (const m of rec.ownMaterials) {
      this.groundMaterials.delete(m);
      m.dispose();
    }
    if (rec.blob) {
      this.fxGroup.remove(rec.blob);
      rec.blob.material.dispose();
    }
  }

  _createRecord(body) {
    const preset = materialFor(body.material.key);
    const ground = isGroundBody(body);
    let mesh;
    let material;
    let ownGeometry = null;
    const ownMaterials = [];

    if (!ground && preset.produce && canRenderProduce(preset.produce, body.shape)) {
      const visual = createProduceVisual(preset.produce, body.shape);
      mesh = visual.group;
      material = visual.material;
      ownMaterials.push(visual.material);
    } else {
      ownGeometry = geometryFor(body.shape);
      material = ground ? this._createGroundMaterial() : renderMaterialFor(body, this.maps);
      mesh = new THREE.Mesh(ownGeometry, material);
      mesh.castShadow = !ground;
      mesh.receiveShadow = true;
      ownMaterials.push(material);
    }
    mesh.userData.bodyId = body.id;
    this.bodyGroup.add(mesh);

    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: this.blobTexture, transparent: true, depthWrite: false, color: 0x000000,
      }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.renderOrder = 1;
    this.fxGroup.add(blob);

    const rec = { mesh, material, ownGeometry, ownMaterials, blob, tintable: !ground };
    this.records.set(body.id, rec);
    return rec;
  }

  sync(world) {
    if (!world) return;
    const seen = new Set();
    for (const body of world.bodies) {
      seen.add(body.id);
      if (!this.records.has(body.id)) this._createRecord(body);
      const rec = this.records.get(body.id);
      if (!rec.tintable) continue;
      if (this.selectedId === body.id) {
        rec.material.emissive.setHex(0x3a2416);
        rec.material.emissiveIntensity = 0.9;
      } else if (this.debug.sleeping && body.sleeping) {
        rec.material.emissive.setHex(0x0e1a26);
        rec.material.emissiveIntensity = 0.8;
      } else {
        rec.material.emissive.setHex(0x000000);
      }
    }
    for (const [id, rec] of this.records) {
      if (!seen.has(id)) {
        this._disposeRecord(rec);
        this.records.delete(id);
      }
    }
    this._syncGizmo();
  }

  setSelected(id) {
    this.selectedId = id;
    this._syncGizmo();
  }

  refreshBody(id) {
    const rec = this.records.get(id);
    if (rec) {
      this._disposeRecord(rec);
      this.records.delete(id);
    }
    const body = this.world?.getBody(id);
    if (body) this._createRecord(body);
    this._syncGizmo();
  }

  setDebug(flags) {
    Object.assign(this.debug, flags);
    this.grid.visible = this.debug.grid;
  }

  setTool(tool) {
    this.tool = tool;
    this._syncGizmo();
  }

  setGizmoMode(mode) {
    this.gizmoMode = mode;
    this.gizmo.setMode(mode === 'rotate' ? 'rotate' : 'translate');
    this._syncGizmo();
  }

  setSnap(on) {
    this.gizmo.setTranslationSnap(on ? 0.1 : null);
    this.gizmo.setRotationSnap(on ? THREE.MathUtils.degToRad(15) : null);
  }

  _syncGizmo() {
    const g = this.gizmo;
    const rec = this.selectedId != null ? this.records.get(this.selectedId) : null;
    if (this.gizmoMode !== 'off' && this.tool === 'select' && rec) {
      if (g.object !== rec.mesh) g.attach(rec.mesh);
      g.enabled = true;
    } else {
      if (g.object) g.detach();
      g.enabled = this.gizmoMode !== 'off';
    }
  }

  _applyGizmo() {
    const mesh = this.gizmo.object;
    const body = mesh ? this.world?.getBody(mesh.userData.bodyId) : null;
    if (!body) return;
    const { position: p, quaternion: q } = mesh;
    body.pos.x = p.x; body.pos.y = p.y; body.pos.z = p.z;
    body.prevPos.x = p.x; body.prevPos.y = p.y; body.prevPos.z = p.z;
    body.quat.x = q.x; body.quat.y = q.y; body.quat.z = q.z; body.quat.w = q.w;
    body.prevQuat.x = q.x; body.prevQuat.y = q.y; body.prevQuat.z = q.z; body.prevQuat.w = q.w;
    body.vel.x = body.vel.y = body.vel.z = 0;
    body.angVel.x = body.angVel.y = body.angVel.z = 0;
    body.wake();
    this.callbacks.onGizmoUpdate?.(body.id);
  }

  setView(name) {
    const views = {
      iso: { pos: [7.2, 5.2, 8.6], target: [0, 1.1, 0] },
      front: { pos: [0, 2.6, 12], target: [0, 1.2, 0] },
      top: { pos: [0.01, 15, 0.01], target: [0, 0, 0] },
      side: { pos: [12, 2.8, 0], target: [0, 1.2, 0] },
    };
    const v = views[name] || views.iso;
    this.tweenCamera(new THREE.Vector3(...v.pos), new THREE.Vector3(...v.target));
  }

  applySceneView(view) {
    if (!view) return;
    this.tweenCamera(
      new THREE.Vector3(...(view.position || [7.2, 5.2, 8.6])),
      new THREE.Vector3(...(view.target || [0, 1, 0])),
    );
  }

  focusBody(id) {
    const body = this.world?.getBody(id);
    if (!body) return;
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize();
    const dist = Math.max(1.8, (body.radius || 0.5) * 5.5);
    const target = new THREE.Vector3(body.pos.x, body.pos.y, body.pos.z);
    this.tweenCamera(target.clone().addScaledVector(dir, dist), target);
  }

  resetCamera() {
    this.setView('iso');
  }

  tweenCamera(pos, target) {
    this.cameraTween = {
      fromPos: this.camera.position.clone(),
      toPos: pos,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      t: 0,
    };
  }

  _cameraKeyHeld() {
    for (const k of CAMERA_KEYS) if (this.keys.has(k)) return true;
    return false;
  }

  _applyKeyboardCamera(dt) {
    if (!this._cameraKeyHeld() || this.gizmo.dragging || this.drag) return;
    const keys = this.keys;
    const target = this.controls.target;
    const cam = this.camera.position;

    let mx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    let mz = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    if (mx || mz) {
      let fx = target.x - cam.x;
      let fz = target.z - cam.z;
      const fl = Math.hypot(fx, fz);
      if (fl > 1e-4) {
        fx /= fl;
        fz /= fl;
      } else {
        fx = 0;
        fz = -1;
      }
      const rx = -fz;
      const rz = fx;
      const inv = 1 / Math.hypot(mx, mz);
      mx *= inv;
      mz *= inv;
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.8 : 1;
      const speed = THREE.MathUtils.clamp(cam.distanceTo(target) * PAN_SPEED, 1.8, 8.5) * boost;
      const dx = (fx * mz + rx * mx) * speed * dt;
      const dz = (fz * mz + rz * mx) * speed * dt;
      target.x += dx;
      target.z += dz;
      cam.x += dx;
      cam.z += dz;
    }

    const yaw = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    if (yaw) {
      const angle = yaw * ORBIT_SPEED * dt;
      const ox = cam.x - target.x;
      const oz = cam.z - target.z;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      cam.x = target.x + ox * cos + oz * sin;
      cam.z = target.z - ox * sin + oz * cos;
    }

    const zoom = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
    if (zoom) {
      const offset = _v.subVectors(cam, target);
      const dist = THREE.MathUtils.clamp(
        offset.length() * Math.exp(-zoom * ZOOM_SPEED * dt),
        this.controls.minDistance,
        this.controls.maxDistance,
      );
      cam.copy(target).add(offset.setLength(dist));
    }
  }

  // Hard stage walls: the orbit target stays over the desk and the eye cannot
  // leave the studio box, so panning or zooming can never reveal the void.
  _clampCamera() {
    const target = this.controls.target;
    const cam = this.camera.position;
    const tx = THREE.MathUtils.clamp(target.x, -PAN_LIMIT, PAN_LIMIT);
    const ty = THREE.MathUtils.clamp(target.y, 0, 6);
    const tz = THREE.MathUtils.clamp(target.z, -PAN_LIMIT, PAN_LIMIT);
    let moved = false;
    if (tx !== target.x || ty !== target.y || tz !== target.z) {
      cam.x += tx - target.x;
      cam.y += ty - target.y;
      cam.z += tz - target.z;
      target.set(tx, ty, tz);
      moved = true;
    }
    const cx = THREE.MathUtils.clamp(cam.x, -CAMERA_XZ_LIMIT, CAMERA_XZ_LIMIT);
    const cy = THREE.MathUtils.clamp(cam.y, CAMERA_Y_MIN, CAMERA_Y_MAX);
    const cz = THREE.MathUtils.clamp(cam.z, -CAMERA_XZ_LIMIT, CAMERA_XZ_LIMIT);
    if (cx !== cam.x || cy !== cam.y || cz !== cam.z) {
      cam.set(cx, cy, cz);
      moved = true;
    }
    if (moved) this.camera.lookAt(target);
  }

  _updateCamera(dt) {
    const tw = this.cameraTween;
    if (tw) {
      if (this._cameraKeyHeld()) {
        this.cameraTween = null;
      } else {
        tw.t = Math.min(1, tw.t + dt / 0.55);
        const k = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - Math.pow(-2 * tw.t + 2, 2) / 2;
        this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
        this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
        if (tw.t >= 1) this.cameraTween = null;
      }
    }
    this._applyKeyboardCamera(dt);
    this.controls.update();
    this._clampCamera();
  }

  spawnImpact(event) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.5, 0.62, 28),
      new THREE.MeshBasicMaterial({
        color: 0xffc68c, transparent: true, opacity: 0.55,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    ring.position.set(event.x, event.y, event.z);
    const n = new THREE.Vector3(event.nx || 0, event.ny || 1, event.nz || 0).normalize();
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.fxGroup.add(ring);

    const spark = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.sparkTexture, transparent: true, depthWrite: false,
      color: 0xffd9a8,
    }));
    spark.position.copy(ring.position);
    spark.visible = false;
    spark.scale.setScalar(0.6 + Math.min(event.speed, 20) * 0.08);
    this.fxGroup.add(spark);

    this.impactFx.push({ ring, spark, age: 0, speed: Math.min(event.speed, 20) });
    if (this.impactFx.length > 14) this._retireFx(this.impactFx.shift());
  }

  _retireFx(fx) {
    this.fxGroup.remove(fx.ring, fx.spark);
    fx.ring.geometry.dispose();
    fx.ring.material.dispose();
    fx.spark.material.dispose();
  }

  _updateFx(dt, world) {
    for (let i = this.impactFx.length - 1; i >= 0; i--) {
      const fx = this.impactFx[i];
      fx.age += dt;
      const k = fx.age / 0.45;
      fx.ring.scale.setScalar(0.4 + k * 2.6);
      fx.ring.material.opacity = Math.max(0, 0.55 * (1 - k));
      fx.spark.scale.setScalar((0.6 + fx.speed * 0.08) * (1 + k * 0.9));
      fx.spark.material.opacity = Math.max(0, 0.85 * (1 - k * 1.6));
      if (k >= 1) {
        this.impactFx.splice(i, 1);
        this._retireFx(fx);
      }
    }
    if (world) {
      for (const ev of world.drainEvents()) {
        this.spawnImpact(ev);
        this.audio.play(ev);
      }
    }
  }

  _updateBlobs(world) {
    for (const body of world.bodies) {
      const rec = this.records.get(body.id);
      if (!rec || !rec.blob) continue;
      if (body.isStatic) { rec.blob.visible = false; continue; }
      const r = body.radius || 0.4;
      const height = Math.max(0, body.pos.y - r);
      const fade = THREE.MathUtils.clamp(1 - height / 5.5, 0, 1);
      rec.blob.visible = fade > 0.02;
      rec.blob.position.set(body.pos.x, 0.004, body.pos.z);
      const scale = r * 2.8 * (1 + height * 0.1);
      rec.blob.scale.set(scale, scale, scale);
      rec.blob.material.opacity = 0.32 * fade;
    }
  }

  _clearRopes() {
    for (const mesh of this.ropeMeshes.values()) this.ropeGroup.remove(mesh);
    this.ropeMeshes.clear();
  }

  _updateRopes(world) {
    const seen = new Set();
    for (const joint of world.joints) {
      if (joint.visual !== 'rope') continue;
      seen.add(joint);
      let mesh = this.ropeMeshes.get(joint);
      if (!mesh) {
        mesh = new THREE.Mesh(this.ropeGeometry, this.ropeMaterial);
        mesh.castShadow = true;
        this.ropeGroup.add(mesh);
        this.ropeMeshes.set(joint, mesh);
      }
      const a = joint.a;
      const b = joint.b;
      _q0.set(a.quat.x, a.quat.y, a.quat.z, a.quat.w);
      _q1.set(b.quat.x, b.quat.y, b.quat.z, b.quat.w);
      _v.set(joint.anchorA.x, joint.anchorA.y, joint.anchorA.z)
        .applyQuaternion(_q0)
        .add(_v2.set(a.pos.x, a.pos.y, a.pos.z));
      _v2.set(joint.anchorB.x, joint.anchorB.y, joint.anchorB.z)
        .applyQuaternion(_q1)
        .add(_v3.set(b.pos.x, b.pos.y, b.pos.z));
      _v3.subVectors(_v2, _v);
      const len = _v3.length();
      if (len < 1e-5) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.copy(_v).addScaledVector(_v3, 0.5);
      mesh.quaternion.setFromUnitVectors(UP, _v3.multiplyScalar(1 / len));
      const radius = joint.ropeRadius ?? 0.01;
      mesh.scale.set(radius, len, radius);
    }
    for (const [joint, mesh] of this.ropeMeshes) {
      if (!seen.has(joint)) {
        this.ropeGroup.remove(mesh);
        this.ropeMeshes.delete(joint);
      }
    }
  }

  _updateTrails(world, dt) {
    if (!this.debug.trails) {
      for (const t of this.trailRecords.values()) t.line.visible = false;
      return;
    }
    const seen = new Set();
    for (const body of world.bodies) {
      if (body.isStatic) continue;
      seen.add(body.id);
      let t = this.trailRecords.get(body.id);
      if (!t) {
        const positions = new Float32Array(72 * 3);
        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geom.setDrawRange(0, 0);
        const line = new THREE.Line(geom, new THREE.LineBasicMaterial({
          color: 0xffb27a, transparent: true, opacity: 0.55,
        }));
        line.frustumCulled = false;
        this.trailGroup.add(line);
        t = { line, positions, count: 0, acc: 0 };
        this.trailRecords.set(body.id, t);
        for (let i = 0; i < 72; i++) {
          positions[i * 3] = body.pos.x;
          positions[i * 3 + 1] = body.pos.y;
          positions[i * 3 + 2] = body.pos.z;
        }
        t.count = 72;
      }
      t.line.visible = true;
      t.acc += dt;
      if (t.acc > 1 / 40) {
        t.acc = 0;
        t.positions.copyWithin(0, 3);
        const o = (72 - 1) * 3;
        t.positions[o] = body.pos.x;
        t.positions[o + 1] = body.pos.y;
        t.positions[o + 2] = body.pos.z;
        t.line.geometry.attributes.position.needsUpdate = true;
      }
    }
    for (const [id, t] of this.trailRecords) {
      if (!seen.has(id)) t.line.visible = false;
    }
  }

  _clearDebug() {
    for (const child of this.debugGroup.children) {
      child.geometry?.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else if (child.material) child.material.dispose();
    }
    this.debugGroup.clear();
  }

  _updateDebug(world) {
    this._clearDebug();
    if (this.debug.aabbs) {
      for (const body of world.bodies) {
        shapeAABB(_aabb, body.shape, body.pos, body.quat);
        const box = new THREE.Box3(
          new THREE.Vector3(_aabb.min.x, _aabb.min.y, _aabb.min.z),
          new THREE.Vector3(_aabb.max.x, _aabb.max.y, _aabb.max.z),
        );
        this.debugGroup.add(new THREE.Box3Helper(box, body.sleeping ? 0x6688cc : 0x9ad0a0));
      }
    }
    if (this.debug.contacts) {
      const pts = [];
      for (const m of world.contacts) {
        for (const pt of m.points) {
          pts.push((pt.pa.x + pt.pb.x) / 2, (pt.pa.y + pt.pb.y) / 2, (pt.pa.z + pt.pb.z) / 2);
        }
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const points = new THREE.Points(geom, new THREE.PointsMaterial({
        color: 0xff6b5c, size: 5, sizeAttenuation: false, depthTest: false,
      }));
      this.debugGroup.add(points);
    }
    if (this.debug.joints) {
      const verts = [];
      for (const j of world.joints) {
        const a = new THREE.Vector3(j.a.pos.x, j.a.pos.y, j.a.pos.z);
        const b = new THREE.Vector3(j.b.pos.x, j.b.pos.y, j.b.pos.z);
        const wa = new THREE.Vector3(j.anchorA.x, j.anchorA.y, j.anchorA.z).applyQuaternion(
          new THREE.Quaternion(j.a.quat.x, j.a.quat.y, j.a.quat.z, j.a.quat.w),
        ).add(a);
        const wb = new THREE.Vector3(j.anchorB.x, j.anchorB.y, j.anchorB.z).applyQuaternion(
          new THREE.Quaternion(j.b.quat.x, j.b.quat.y, j.b.quat.z, j.b.quat.w),
        ).add(b);
        verts.push(wa.x, wa.y, wa.z, wb.x, wb.y, wb.z);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      this.debugGroup.add(new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ color: 0xffcf7a })));
    }
  }

  render(world, dt = 1 / 60) {
    this.time += dt;
    this.sync(world);
    const alpha = world?.alpha ?? 0;
    if (world) {
      for (const body of world.bodies) {
        const rec = this.records.get(body.id);
        if (!rec) continue;
        if (body.isStatic) {
          rec.mesh.position.set(body.pos.x, body.pos.y, body.pos.z);
          rec.mesh.quaternion.set(body.quat.x, body.quat.y, body.quat.z, body.quat.w);
        } else {
          const t = body.sleeping ? 1 : alpha;
          rec.mesh.position.set(
            body.prevPos.x + (body.pos.x - body.prevPos.x) * t,
            body.prevPos.y + (body.pos.y - body.prevPos.y) * t,
            body.prevPos.z + (body.pos.z - body.prevPos.z) * t,
          );
          _q0.set(body.prevQuat.x, body.prevQuat.y, body.prevQuat.z, body.prevQuat.w);
          _q1.set(body.quat.x, body.quat.y, body.quat.z, body.quat.w);
          rec.mesh.quaternion.copy(_q0.slerp(_q1, t));
        }
      }
      this._updateBlobs(world);
      this._updateTrails(world, dt);
      this._updateRopes(world);
      this._updateDebug(world);
    }
    this._updateFx(dt, world);
    this._updateCamera(dt);
    this.composer.render();
  }

  dispose() {
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    // TransformControls.dispose() traverses `this`, but the control is not an
    // Object3D in r169; disconnect and let the scene dispose the helper.
    this.gizmo.disconnect();
    this.clearRecords();
    this.records.clear();
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.gizmoHelper.removeFromParent();
    this.envTexture?.dispose();
    this.blobTexture?.dispose();
    this.sparkTexture?.dispose();
    for (const back of Object.values(this.backdrops)) back.texture.dispose();
    for (const map of Object.values(this.maps)) map.dispose();
    this.ringA.geometry.dispose();
    this.ringA.material.dispose();
    this.ringB.geometry.dispose();
    this.ringB.material.dispose();
    this.pool.geometry.dispose();
    this.pool.material.map?.dispose();
    this.pool.material.dispose();
    this.audio.dispose();
    disposeProduceCache();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
