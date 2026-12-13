// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · nebula · layout: the geography of the stellar nursery.
//  Units: the vessel is ≈1 unit. The ionising cluster sits at the origin inside a
//  carved cavity (R ≈ 330) bitten into a giant molecular cloud that lies below
//  (a floor) and behind (a wall, z ≈ −420). The cavity opens toward +y/+z: a blister
//  HII region, like Orion or M16. Pillars stand on the cavity floor and walls and
//  point at the cluster; globules and proplyds drift in the cavity.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const C = new THREE.Vector3(0, 0, 0);      // the cluster
export const CAV_R = 330;                            // mean cavity radius
// the molecular cloud: union of two ellipsoids (floor + back wall), noise-displaced
export const CLOUDS = [
  { c: [0, -540, -300], r: [1150, 480, 900] },
  { c: [-60, -60, -760], r: [1000, 620, 340] },
];
// baked-volume box with a per-axis warp that concentrates voxels near the pillar field
export const BOX = { c: [0, -120, -60], h: [1120, 780, 1020], k: 1.3 };
export const RMAX = 1750;                           // radial extent of the light field

// pillars: tip → base (base buried in the cloud); head / base radius; bend; density; seed
export const PILLARS = [
  { name: 'I', tip: [-50, -125, 55], base: [-150, -380, 168], rh: 30, rb: 56, ph: 0.6, bend: 0.05, dens: 2.3, seed: 1.3 },
  { name: 'II', tip: [42, -168, 92], base: [100, -400, 200], rh: 24, rb: 47, ph: 2.1, bend: 0.05, dens: 2.3, seed: 4.7 },
  { name: 'III', tip: [128, -206, 42], base: [232, -402, 92], rh: 19, rb: 40, ph: 4.0, bend: 0.04, dens: 2.3, seed: 7.9 },
  { name: 'mystic', tip: [-185, -70, -60], base: [-425, -160, -136], rh: 22, rb: 48, ph: 1.0, bend: 0.07, dens: 2.3, seed: 2.2 },
  { name: 'back', tip: [10, -120, -172], base: [22, -300, -425], rh: 20, rb: 44, ph: 3.3, bend: 0.05, dens: 2.3, seed: 5.5 },
  { name: 'east', tip: [200, -62, -82], base: [442, -190, -152], rh: 18, rb: 40, ph: 5.1, bend: 0.06, dens: 2.3, seed: 9.1 },
];

// Bok / cometary globules: centre, radius
export const GLOBULES = [
  { c: [-62, 30, 88], r: 13 },
  { c: [72, 56, 32], r: 6 },
  { c: [-112, -48, 128], r: 9 },
  { c: [32, -82, 140], r: 5.5 },
  { c: [-22, 112, 40], r: 7 },
  { c: [162, 22, 112], r: 10 },
  { c: [112, -118, 150], r: 6 },
  { c: [-152, 62, -40], r: 8 },
];

// Herbig–Haro jets: born inside a pillar head, perpendicular to the pillar
function jetFrom(pi, tilt, len, inset) {
  const p = PILLARS[pi];
  const tip = new THREE.Vector3(...p.tip), base = new THREE.Vector3(...p.base);
  const ax = base.clone().sub(tip).normalize();
  const ref = new THREE.Vector3(0, 1, 0);
  const a = new THREE.Vector3().crossVectors(ax, ref).normalize();
  a.applyAxisAngle(ax, tilt);
  return { src: tip.clone().addScaledVector(ax, inset), axis: a, len, pillar: pi };
}
export const JETS = [
  { ...jetFrom(3, 0.35, 78, 11), width: 1.1, speed: 0.045, bright: 1.0 },
  { ...jetFrom(0, -0.5, 52, 12), width: 0.9, speed: 0.055, bright: 0.8 },
];

export const PORTAL_GALAXY = new THREE.Vector3(-260, 430, 760);

// ── CPU helpers (flight speed, key light) ────────────────────────────────────
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3();
function capsule(p, a, b) {
  _a.fromArray(a); _b.fromArray(b);
  const ab = _b.sub(_a); const t = Math.max(0, Math.min(1, _p.copy(p).sub(_a).dot(ab) / ab.lengthSq()));
  return { d: _p.copy(_a).addScaledVector(ab, t).distanceTo(p), t };
}
function ell(p, c, r) {
  const x = (p.x - c[0]) / r[0], y = (p.y - c[1]) / r[1], z = (p.z - c[2]) / r[2];
  const k0 = Math.hypot(x, y, z), k1 = Math.hypot(x / r[0], y / r[1], z / r[2]);
  return k0 * (k0 - 1) / k1;
}
// approximate distance (units) from p to the nearest dense structure
export function structureDistance(p) {
  let d = 1e9;
  for (const pl of PILLARS) { const c = capsule(p, pl.tip, pl.base); d = Math.min(d, c.d - (pl.rh + (pl.rb - pl.rh) * c.t)); }
  for (const g of GLOBULES) d = Math.min(d, Math.hypot(p.x - g.c[0], p.y - g.c[1], p.z - g.c[2]) - g.r);
  const r = p.distanceTo(C);
  const cloud = Math.min(...CLOUDS.map((c) => ell(p, c.c, c.r)));
  // inside the cavity the wall is at CAV_R; outside, the cloud surface
  d = Math.min(d, r < CAV_R ? Math.max(CAV_R - r, cloud) : Math.max(cloud, 0));
  return d;
}
