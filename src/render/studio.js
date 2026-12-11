// Warm studio presentation textures: a soft cyclorama backdrop for the scene
// background and procedural bump maps that keep primitives from looking like
// plastic. All generated on canvas at startup, one set per viewport.
import * as THREE from 'three';

const PALETTES = {
  dark: {
    stops: [[0, '#1c130c'], [0.4, '#2c1d13'], [0.72, '#452c1b'], [1, '#6f4c31']],
    glow: 'rgba(255, 200, 140, 0.34)',
    fog: 0x2b1c12,
    floor: '#241810',
    ringA: '#d8ef86',
    ringB: '#c5b7f8',
    pool: 'rgba(255, 186, 128, 0.42)',
  },
  light: {
    stops: [[0, '#f4eadb'], [0.4, '#ecd9c2'], [0.75, '#dcc0a1'], [1, '#c6a37e']],
    glow: 'rgba(255, 248, 232, 0.55)',
    fog: 0xd8c1a4,
    floor: '#c6a67f',
    ringA: '#8fae50',
    ringB: '#8f83c4',
    pool: 'rgba(255, 240, 220, 0.5)',
  },
};

function canvas(w, h, paint) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const ctx = el.getContext('2d');
  if (ctx) paint(ctx);
  return el;
}

function noise(ctx, w, h, count, alpha, rand) {
  for (let i = 0; i < count; i++) {
    const v = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * rand()})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 1.5, 1 + rand() * 1.5);
  }
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createBackdrop(theme) {
  const p = PALETTES[theme === 'light' ? 'light' : 'dark'];
  const rand = seeded(41);
  const el = canvas(1024, 1024, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 1024);
    for (const [t, c] of p.stops) g.addColorStop(t, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);

    const glow = ctx.createRadialGradient(512, 470, 0, 512, 470, 700);
    glow.addColorStop(0, p.glow);
    glow.addColorStop(0.5, p.glow.replace(/[\d.]+\)$/, '0.1)'));
    glow.addColorStop(1, p.glow.replace(/[\d.]+\)$/, '0.0)'));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 1024, 1024);

    const vignette = ctx.createRadialGradient(512, 460, 240, 512, 460, 780);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, theme === 'light' ? 'rgba(92,62,38,0.16)' : 'rgba(0,0,0,0.38)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, 1024, 1024);

    noise(ctx, 1024, 1024, 2600, 0.05, rand);
  });

  const texture = new THREE.CanvasTexture(el);
  texture.colorSpace = THREE.SRGBColorSpace;
  return {
    texture,
    fog: p.fog,
    floor: p.floor,
    ringA: p.ringA,
    ringB: p.ringB,
    pool: p.pool,
  };
}

function bumpTexture(seed, paint) {
  const rand = seeded(seed);
  const el = canvas(256, 256, (ctx) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    paint(ctx, rand);
    noise(ctx, 256, 256, 4200, 0.22, rand);
  });
  const tex = new THREE.CanvasTexture(el);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export function createSurfaceMaps() {
  return {
    clay: bumpTexture(11, (ctx, rand) => {
      for (let i = 0; i < 90; i++) {
        const v = 118 + Math.floor(rand() * 34);
        ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
        ctx.beginPath();
        ctx.arc(rand() * 256, rand() * 256, 2 + rand() * 14, 0, Math.PI * 2);
        ctx.fill();
      }
    }),
    oak: bumpTexture(23, (ctx, rand) => {
      for (let i = 0; i < 34; i++) {
        ctx.strokeStyle = `rgba(${rand() > 0.5 ? 96 : 158},${rand() > 0.5 ? 84 : 142},70,0.4)`;
        ctx.lineWidth = 0.6 + rand() * 2;
        ctx.beginPath();
        const y = rand() * 256;
        ctx.moveTo(0, y);
        for (let x = 0; x <= 256; x += 16) ctx.lineTo(x, y + Math.sin(x * 0.05 + i) * (2 + rand() * 4));
        ctx.stroke();
      }
    }),
    steel: bumpTexture(31, (ctx, rand) => {
      for (let i = 0; i < 420; i++) {
        const y = rand() * 256;
        ctx.strokeStyle = `rgba(${rand() > 0.5 ? 88 : 176},${rand() > 0.5 ? 88 : 176},${rand() > 0.5 ? 88 : 176},0.16)`;
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(256, y + (rand() - 0.5) * 3);
        ctx.stroke();
      }
    }),
    rubber: bumpTexture(43, (ctx, rand) => {
      for (let i = 0; i < 5000; i++) {
        const v = 90 + Math.floor(rand() * 60);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * 256, rand() * 256, 1.4, 1.4);
      }
    }),
    brass: bumpTexture(53, (ctx, rand) => {
      for (let i = 0; i < 220; i++) {
        ctx.strokeStyle = `rgba(${rand() > 0.5 ? 92 : 170},${rand() > 0.5 ? 92 : 166},${rand() > 0.5 ? 92 : 150},0.2)`;
        ctx.lineWidth = 0.5;
        const y = rand() * 256;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(256, y + (rand() - 0.5) * 8);
        ctx.stroke();
      }
    }),
    stone: bumpTexture(71, (ctx, rand) => {
      for (let i = 0; i < 60; i++) {
        const v = 104 + Math.floor(rand() * 40);
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.beginPath();
        ctx.ellipse(rand() * 256, rand() * 256, 6 + rand() * 30, 4 + rand() * 18, rand() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }),
  };
}
