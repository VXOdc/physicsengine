// Procedural produce visuals, inspired by the "Still Good" model language:
// lathe profiles with painted skin/bump maps, stems and leaves. Geometry and
// textures are cached per kind; materials are cloned per body so selection
// tinting stays local. Visual only — collision uses the primitive shape.
import * as THREE from 'three';

const KINDS = {
  apple: {
    color: '#c44434', blush: '#d98a45', leaf: '#7fa23c',
    roughness: 0.3, clearcoat: 0.65, sheen: 0.12, bump: 0.35,
    profile: [[0, 0], [0.53, 0.07], [0.83, 0.3], [0.91, 0.66], [0.88, 1.02], [0.76, 1.35], [0.53, 1.58], [0.32, 1.64], [0, 1.58]],
  },
  pear: {
    color: '#b9d65a', blush: '#e3c25a', leaf: '#7fa23c',
    roughness: 0.46, clearcoat: 0.24, sheen: 0.3, bump: 0.85,
    profile: [[0, 0], [0.45, 0.08], [0.75, 0.32], [0.91, 0.72], [0.86, 1.05], [0.62, 1.42], [0.38, 1.72], [0.28, 1.98], [0.3, 2.12], [0, 2.15]],
  },
  tomato: {
    color: '#e2523a', blush: '#f08a4a', leaf: '#5f9142',
    roughness: 0.24, clearcoat: 0.8, sheen: 0.06, bump: 0.22,
    profile: [[0, 0], [0.48, 0.08], [0.82, 0.28], [0.96, 0.6], [0.91, 0.92], [0.72, 1.13], [0.42, 1.23], [0, 1.15]],
  },
  lemon: {
    color: '#e5c64a', blush: '#d8a63c', leaf: '#6f963c',
    roughness: 0.38, clearcoat: 0.4, sheen: 0.2, bump: 0.7,
    profile: [[0, 0], [0.3, 0.03], [0.58, 0.14], [0.76, 0.4], [0.82, 0.72], [0.72, 1.0], [0.46, 1.2], [0.2, 1.3], [0, 1.34]],
  },
  onion: {
    color: '#b58bd2', blush: '#7d4f9c', leaf: '#8aa857',
    roughness: 0.48, clearcoat: 0.3, sheen: 0.55, bump: 0.75,
    profile: [[0, 0], [0.45, 0.08], [0.78, 0.35], [0.92, 0.76], [0.82, 1.16], [0.55, 1.48], [0.25, 1.67], [0.06, 1.8], [0, 1.82]],
  },
  carrot: {
    color: '#ee8a3a', blush: '#cf5f22', leaf: '#62923f',
    roughness: 0.55, clearcoat: 0.1, sheen: 0.18, bump: 0.9,
    profile: [[0, 0], [0.18, 0.07], [0.34, 0.35], [0.49, 0.8], [0.54, 1.3], [0.46, 1.78], [0.36, 2.05], [0.24, 2.16], [0, 2.16]],
  },
};

export const PRODUCE_KINDS = Object.keys(KINDS);

export function canRenderProduce(kind, shape) {
  if (!KINDS[kind]) return false;
  if (shape.type === 'sphere') return kind !== 'carrot';
  if (shape.type === 'capsule') return kind === 'carrot';
  return false;
}

/* ------------------------------------------------------------------ */
/* Deterministic canvas painting                                       */
/* ------------------------------------------------------------------ */

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mix(a, b, t) {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

function canvasTexture(w, h, paint, srgb) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

const W = 768;
const H = 384;

function makeSkin(kind, f) {
  const seed = kind.length * 977 + kind.charCodeAt(0) * 31;
  const map = canvasTexture(W, H, (ctx) => {
    const rand = rng(seed);
    const grad = ctx.createLinearGradient(0, H, 0, 0);
    grad.addColorStop(0, mix(f.color, '#000000', 0.22));
    grad.addColorStop(0.32, f.color);
    grad.addColorStop(0.78, mix(f.color, f.blush, 0.26));
    grad.addColorStop(1, mix(f.color, '#2f2a12', 0.32));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    for (let i = 0; i < 22; i++) {
      const x = rand() * W;
      const y = rand() * H;
      const r = 40 + rand() * 120;
      const c = rand() > 0.5 ? f.blush : mix(f.color, '#ffffff', 0.35);
      for (const dx of [-W, 0, W]) {
        const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        g.addColorStop(0, `${c}55`);
        g.addColorStop(1, `${c}00`);
        ctx.fillStyle = g;
        ctx.fillRect(x + dx - r, y - r, r * 2, r * 2);
      }
    }

    if (kind === 'apple') {
      ctx.globalAlpha = 0.22;
      for (let i = 0; i < 130; i++) {
        const x = rand() * W;
        ctx.strokeStyle = rand() > 0.4 ? '#f4c96a' : '#7a1713';
        ctx.lineWidth = 1.5 + rand() * 5;
        ctx.beginPath();
        ctx.moveTo(x, H);
        ctx.quadraticCurveTo(x + (rand() - 0.5) * 30, H * 0.5, x + (rand() - 0.5) * 24, rand() * H * 0.4);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (kind === 'pear' || kind === 'lemon') {
      const count = kind === 'pear' ? 800 : 420;
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = `rgba(112,84,38,${0.12 + rand() * 0.3})`;
        ctx.beginPath();
        ctx.arc(rand() * W, rand() * H, 0.7 + rand() * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (kind === 'onion') {
      ctx.globalAlpha = 0.28;
      for (let i = 0; i < 240; i++) {
        const x = rand() * W;
        ctx.strokeStyle = rand() > 0.5 ? '#4a2a63' : '#e6cdf1';
        ctx.lineWidth = 1 + rand() * 2.5;
        ctx.beginPath();
        ctx.moveTo(x, H);
        ctx.bezierCurveTo(x + 12, H * 0.66, x - 12, H * 0.33, x + (rand() - 0.5) * 16, 0);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (kind === 'carrot') {
      for (let i = 0; i < 60; i++) {
        const y = rand() * H;
        ctx.strokeStyle = `rgba(122,52,12,${0.18 + rand() * 0.22})`;
        ctx.lineWidth = 1 + rand() * 2;
        const x = rand() * W;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 30 + rand() * 90, y + (rand() - 0.5) * 3);
        ctx.stroke();
      }
    }
    if (kind === 'tomato') {
      ctx.globalAlpha = 0.1;
      for (let i = 0; i < 6; i++) {
        const x = (i / 6) * W;
        const g = ctx.createLinearGradient(x - 30, 0, x + 30, 0);
        g.addColorStop(0, '#00000000');
        g.addColorStop(0.5, '#000000');
        g.addColorStop(1, '#00000000');
        ctx.fillStyle = g;
        ctx.fillRect(x - 30, 0, 60, H);
      }
      ctx.globalAlpha = 1;
    }
  }, true);

  const bump = canvasTexture(W, H, (ctx) => {
    const rand = rng(seed + 7);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, W, H);
    const count = kind === 'pear' || kind === 'carrot' || kind === 'onion' ? 4200 : 1300;
    for (let i = 0; i < count; i++) {
      const v = 95 + Math.floor(rand() * 85);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rand() * W, rand() * H, 1 + rand() * 2, 1 + rand() * 2);
    }
    if (kind === 'carrot') {
      for (let y = 0; y < H; y += 16 + Math.floor(rand() * 14)) {
        ctx.fillStyle = 'rgba(40,40,40,.5)';
        ctx.fillRect(0, y, W, 2);
      }
    }
  }, false);

  return { map, bump };
}

/* ------------------------------------------------------------------ */
/* Geometry cache                                                      */
/* ------------------------------------------------------------------ */

const cache = new Map();

function smoothProfile(raw) {
  const curve = new THREE.SplineCurve(raw.map(([r, h]) => new THREE.Vector2(r, h)));
  const points = curve.getPoints(64).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  points[0].x = 0;
  points[points.length - 1].x = 0;
  return points;
}

function leafGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.14, 0.07, 0.3, 0);
  shape.quadraticCurveTo(0.14, -0.07, 0, 0);
  return new THREE.ShapeGeometry(shape, 10);
}

function build(kind) {
  const f = KINDS[kind];
  const points = smoothProfile(f.profile);
  const top = points[points.length - 1].y;
  const maxR = Math.max(...points.map((p) => p.x));
  const geometry = new THREE.LatheGeometry(points, 64);
  geometry.translate(0, -top / 2, 0);

  const { map, bump } = makeSkin(kind, f);
  const skin = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap: bump,
    bumpScale: f.bump * 0.35,
    roughness: f.roughness,
    metalness: 0,
    clearcoat: f.clearcoat,
    clearcoatRoughness: 0.3,
    sheen: f.sheen,
    sheenColor: new THREE.Color(f.blush),
    sheenRoughness: 0.55,
    envMapIntensity: 1.0,
  });

  const stemMat = new THREE.MeshStandardMaterial({ color: '#6b4a2a', roughness: 0.85 });
  const leafMat = new THREE.MeshStandardMaterial({
    color: f.leaf, roughness: 0.62, side: THREE.DoubleSide,
  });
  const leafGeo = leafGeometry();
  const tops = [];

  if (kind === 'carrot') {
    const frondGeo = new THREE.CylinderGeometry(0.008, 0.022, 0.6, 6);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      tops.push({
        geometry: frondGeo,
        material: leafMat,
        position: [Math.cos(a) * 0.08, top / 2 + 0.24, Math.sin(a) * 0.08],
        rotation: [Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35],
      });
    }
  } else {
    const stemGeo = new THREE.CylinderGeometry(0.015, 0.024, 0.24, 8);
    tops.push({
      geometry: stemGeo,
      material: stemMat,
      position: [0, top / 2 + 0.1, 0],
      rotation: [0.12, 0, 0.08],
    });
    const leaves = kind === 'tomato' ? 5 : 1;
    for (let i = 0; i < leaves; i++) {
      const a = (i / leaves) * Math.PI * 2;
      tops.push({
        geometry: leafGeo,
        material: leafMat,
        position: [0, top / 2 + 0.02, 0],
        rotation: [-Math.PI / 2 + 0.18, a, 0],
        scale: kind === 'tomato' ? 1.35 : 1.1,
      });
    }
    if (kind === 'onion') {
      tops.push({
        geometry: new THREE.ConeGeometry(0.05, 0.34, 8),
        material: stemMat,
        position: [0, top / 2 + 0.16, 0],
        rotation: [0, 0, 0.12],
      });
    }
  }

  cache.set(kind, { geometry, skin, tops, top, maxR });
}

function entry(kind) {
  if (!cache.has(kind)) build(kind);
  return cache.get(kind);
}

export function createProduceVisual(kind, shape) {
  const data = entry(kind);
  const group = new THREE.Group();

  const skin = data.skin.clone();
  skin.map = data.skin.map;
  skin.bumpMap = data.skin.bumpMap;
  const shell = new THREE.Mesh(data.geometry, skin);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  for (const t of data.tops) {
    const mesh = new THREE.Mesh(t.geometry, t.material);
    mesh.position.set(...t.position);
    mesh.rotation.set(...t.rotation);
    if (t.scale) mesh.scale.setScalar(t.scale);
    mesh.castShadow = true;
    group.add(mesh);
  }

  if (shape.type === 'sphere') {
    const r = shape.radius;
    group.scale.set(r / data.maxR, (r * 1.94) / data.top, r / data.maxR);
  } else {
    const r = shape.radius;
    const height = shape.halfLength * 2 + r * 2;
    group.scale.set((r * 1.02) / data.maxR, height / data.top, (r * 1.02) / data.maxR);
  }

  return { group, material: skin };
}

export function disposeProduceCache() {
  for (const data of cache.values()) {
    data.geometry.dispose();
    data.skin.map?.dispose();
    data.skin.bumpMap?.dispose();
    data.skin.dispose();
    for (const t of data.tops) t.material.dispose();
    if (data.tops[0]?.geometry) {
      const seen = new Set();
      for (const t of data.tops) {
        if (!seen.has(t.geometry)) {
          seen.add(t.geometry);
          t.geometry.dispose();
        }
      }
    }
  }
  cache.clear();
}
