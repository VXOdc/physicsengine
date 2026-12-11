// Material presets shared by the renderer and the physics bodies. Produce
// presets additionally drive the procedural fruit/vegetable meshes; the
// remaining presets render as primitives with their surface finish.
export const MATERIALS = [
  {
    key: 'apple',
    label: 'Apple',
    produce: 'apple',
    color: '#cf4f3f',
    roughness: 0.3,
    metalness: 0.0,
    friction: 0.62,
    restitution: 0.24,
    rollingFriction: 0.09,
  },
  {
    key: 'pear',
    label: 'Pear',
    produce: 'pear',
    color: '#b9d65a',
    roughness: 0.44,
    metalness: 0.0,
    friction: 0.58,
    restitution: 0.18,
    rollingFriction: 0.08,
  },
  {
    key: 'tomato',
    label: 'Tomato',
    produce: 'tomato',
    color: '#e2523a',
    roughness: 0.24,
    metalness: 0.0,
    friction: 0.64,
    restitution: 0.18,
    rollingFriction: 0.1,
  },
  {
    key: 'lemon',
    label: 'Lemon',
    produce: 'lemon',
    color: '#e5c64a',
    roughness: 0.38,
    metalness: 0.0,
    friction: 0.52,
    restitution: 0.22,
    rollingFriction: 0.07,
  },
  {
    key: 'onion',
    label: 'Onion',
    produce: 'onion',
    color: '#b58bd2',
    roughness: 0.48,
    metalness: 0.0,
    friction: 0.66,
    restitution: 0.12,
    rollingFriction: 0.07,
  },
  {
    key: 'carrot',
    label: 'Carrot',
    produce: 'carrot',
    color: '#ee8a3a',
    roughness: 0.55,
    metalness: 0.0,
    friction: 0.6,
    restitution: 0.15,
    rollingFriction: 0.08,
  },
  {
    key: 'clay',
    label: 'Terracotta',
    color: '#c9714b',
    roughness: 0.82,
    metalness: 0.0,
    friction: 0.72,
    restitution: 0.08,
    rollingFriction: 0.02,
  },
  {
    key: 'steel',
    label: 'Brushed Steel',
    color: '#d7dde2',
    roughness: 0.34,
    metalness: 0.6,
    friction: 0.34,
    restitution: 0.32,
    rollingFriction: 0.004,
  },
  {
    key: 'oak',
    label: 'Oak',
    color: '#a97a45',
    roughness: 0.62,
    metalness: 0.0,
    friction: 0.58,
    restitution: 0.14,
    rollingFriction: 0.015,
  },
  {
    key: 'rubber',
    label: 'Rubber',
    color: '#33363a',
    roughness: 0.95,
    metalness: 0.0,
    friction: 1.0,
    restitution: 0.58,
    rollingFriction: 0.09,
  },
  {
    key: 'brass',
    label: 'Brass',
    color: '#d3a94f',
    roughness: 0.34,
    metalness: 0.8,
    friction: 0.42,
    restitution: 0.22,
    rollingFriction: 0.004,
  },
  {
    key: 'glass',
    label: 'Frosted Glass',
    color: '#cfe2df',
    roughness: 0.22,
    metalness: 0.0,
    transmission: 0.86,
    thickness: 0.6,
    friction: 0.24,
    restitution: 0.28,
    rollingFriction: 0.01,
  },
];

export const MATERIAL_BY_KEY = Object.fromEntries(MATERIALS.map((m) => [m.key, m]));

export function materialFor(key) {
  return MATERIAL_BY_KEY[key] || MATERIAL_BY_KEY.clay;
}

export function physicsMaterial(key) {
  const m = materialFor(key);
  return {
    key: m.key,
    friction: m.friction,
    restitution: m.restitution,
    rollingFriction: m.rollingFriction ?? 0,
  };
}
