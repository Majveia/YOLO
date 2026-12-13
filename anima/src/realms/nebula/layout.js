// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · nebula · layout: the geography of the stellar nursery.
//  Units: the vessel is ≈1 unit; the nursery is ≈2000 units across.
//  The ionising cluster sits at the origin. A giant molecular cloud forms a box
//  canyon around it: a floor (y ≈ −300…−370), a back wall (z ≈ −420, rising to a
//  ragged cliff edge at y ≈ +150…+460) and two side banks (x ≈ −600, x ≈ +620).
//  The canyon opens toward +z and +y (a blister HII region, like M16 / Carina).
//  Pillars stand on the floor and walls and point at the cluster; cometary
//  globules drift in the cavity with tails pointing away from it.
//  Everything here is mirrored in GLSL (SDF_GLSL) so CPU flight and GPU pixels agree.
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

export const C = new THREE.Vector3(0, 0, 0);   // the cluster
export const RB = 1650;                          // radius of the ray-marched world (cluster-centred)

// ── pillars: base on a cloud surface, axis toward the cluster, a gentle bend ──
// len: base→tip, rb/rn/rh: base / neck / head radius, sink: how far the root is buried
const PILLAR_SPEC = [
  { name: 'I', base: [-95, -318, 245], len: 240, rb: 40, rn: 16, rh: 22, sink: 60, bend: 0.06, twist: 0.4 },
  { name: 'II', base: [25, -322, 270], len: 190, rb: 31, rn: 12.5, rh: 17, sink: 60, bend: -0.05, twist: 1.0 },
  { name: 'III', base: [125, -316, 215], len: 140, rb: 25, rn: 10.5, rh: 14, sink: 60, bend: 0.07, twist: 2.0 },
  { name: 'mystic', base: [-585, -150, 30], len: 300, rb: 46, rn: 14, rh: 19, sink: 70, bend: 0.05, twist: 0.3 },
  { name: 'back', base: [70, -40, -415], len: 200, rb: 36, rn: 13, rh: 18, sink: 60, bend: 0.06, twist: 2.5 },
  { name: 'east', base: [330, -305, -40], len: 220, rb: 34, rn: 13, rh: 18, sink: 60, bend: -0.06, twist: 0.7 },
  { name: 'small', base: [270, -300, 360], len: 150, rb: 24, rn: 10, rh: 13, sink: 50, bend: 0.08, twist: 1.7 },
];
const UP = new THREE.Vector3(0, 1, 0);
export const PILLARS = PILLAR_SPEC.map((o) => {
  const B = new THREE.Vector3(...o.base);
  const ax = B.clone().negate().normalize();
  const side = new THREE.Vector3().crossVectors(ax, UP);
  if (side.lengthSq() < 1e-3) side.set(1, 0, 0);
  side.normalize().applyAxisAngle(ax, o.twist);
  const S = [-o.sink / o.len, 0.3, 0.6, 0.83, 1.0];
  const R = [o.rb * 1.2, o.rb, o.rb * 0.6 + o.rn * 0.4, o.rn, o.rh];
  const pts = S.map((s, i) => {
    const b = o.bend * o.len * Math.sin(Math.PI * Math.max(0, s) * 0.85);
    const p = B.clone().addScaledVector(ax, s * o.len).addScaledVector(side, b);
    return [p.x, p.y, p.z, R[i]];
  });
  // bounding capsule: root → tip, radius covers bend + radii + displacement + smooth-min bulge
  const a = new THREE.Vector3(...pts[0]), b = new THREE.Vector3(...pts[4]);
  let rad = 0;
  for (const q of pts) {
    const v = new THREE.Vector3(q[0], q[1], q[2]);
    const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, v.clone().sub(a).dot(ab) / ab.lengthSq()));
    rad = Math.max(rad, v.distanceTo(a.clone().addScaledVector(ab, t)) + q[3]);
  }
  rad += 14;
  const tip = new THREE.Vector3(...pts[4]);
  return { ...o, pts, bound: [a.x, a.y, a.z, rad, b.x, b.y, b.z, 0], tip, axis: ax, side };
});

// cometary globules: head centre, head radius, tail length (tail points away from the cluster)
export const GLOBULES = [
  { c: [-70, 38, 150], r: 15, tail: 75 },
  { c: [80, 60, 60], r: 6, tail: 30 },
  { c: [-130, -30, 120], r: 8, tail: 40 },
  { c: [40, -70, 150], r: 5, tail: 26 },
  { c: [-20, 110, 60], r: 7, tail: 35 },
  { c: [170, 20, 110], r: 9, tail: 45 },
  { c: [110, -110, 140], r: 5.5, tail: 28 },
  { c: [-160, 60, -50], r: 8, tail: 40 },
].map((g) => {
  const c = new THREE.Vector3(...g.c), d = c.clone().normalize();
  const e = c.clone().addScaledVector(d, g.tail);
  return { ...g, a: [c.x, c.y, c.z, g.r], b: [e.x, e.y, e.z, g.r * 0.22] };
});

// Herbig–Haro jets: born inside a pillar head, perpendicular to the pillar axis
function jetFrom(name, tilt, len, inset) {
  const p = PILLARS.find((q) => q.name === name);
  const a = new THREE.Vector3().crossVectors(p.axis, UP).normalize();
  a.applyAxisAngle(p.axis, tilt);
  return { src: p.tip.clone().addScaledVector(p.axis, -inset), axis: a, len, pillar: name };
}
export const JETS = [
  { ...jetFrom('mystic', 1.25, 95, 9), width: 1.1, speed: 0.045, bright: 1.0 },
  { ...jetFrom('I', -0.4, 60, 10), width: 0.9, speed: 0.055, bright: 0.8 },
];

export const PORTAL_GALAXY = new THREE.Vector3(-260, 430, 760);

// ── GLSL: the dust signed distance (positive in gas, negative inside dust) ──
const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(4)));
const vec4s = (rows) => rows.map((r) => `vec4(${r.map(f).join(', ')})`).join(',\n  ');
export const NP = PILLARS.length, NG = GLOBULES.length;
export const SDF_GLSL = /* glsl */ `
#define NP ${NP}
#define NG ${NG}
const vec4 PIL[${NP * 5}] = vec4[](
  ${vec4s(PILLARS.flatMap((p) => p.pts))});
const vec4 PBD[${NP * 2}] = vec4[](
  ${vec4s(PILLARS.flatMap((p) => [p.bound.slice(0, 4), p.bound.slice(4)]))});
const vec4 GLB[${NG * 2}] = vec4[](
  ${vec4s(GLOBULES.flatMap((g) => [g.a, g.b]))});
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float lodW(float lam, float fw) { return smoothstep(1.5, 3.5, lam / fw); }
float bil(float n) { return abs(2.0 * n - 1.0); }
// radially stretched noise space: features elongate toward the cluster (striations, furrows)
vec3 radQ(vec3 p, float r) { return p * ((170.0 + 0.3 * r) / max(r, 1.0)); }
float sdRoundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a; float l2 = dot(ba, ba); float rr = r1 - r2; float a2 = l2 - rr * rr; float il2 = 1.0 / l2;
  vec3 pa = p - a; float y = dot(pa, ba); float z = y - l2;
  vec3 xv = pa * l2 - ba * y; float x2 = dot(xv, xv);
  float y2 = y * y * l2; float z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
float cloudBase(vec3 p) {
  float yf = -300.0 - 70.0 * exp(-(p.x * p.x + (p.z + 40.0) * (p.z + 40.0)) * 8.65e-6) + 28.0 * sin(p.x * 0.0047 + 1.3) * cos(p.z * 0.0039 - 0.4);
  float dF = (p.y - yf) * 0.93;
  float dB = smax((p.z + 420.0 - 0.00022 * p.x * p.x) * 0.92, (p.y - (300.0 + 110.0 * sin(p.x * 0.0041 + 0.7) + 55.0 * sin(p.x * 0.011 + 2.0))) * 0.7, 50.0);
  float dL = smax((p.x + 600.0 - 0.00035 * (p.z + 80.0) * (p.z + 80.0)) * 0.85, (p.y - (60.0 + 70.0 * sin(p.z * 0.006 + 0.5) + 30.0 * sin(p.z * 0.017 + 1.0))) * 0.73, 50.0);
  float dR = smax((620.0 + 0.0003 * (p.z + 40.0) * (p.z + 40.0) - p.x) * 0.88, (p.y - (-120.0 + 60.0 * sin(p.z * 0.005 + 2.2))) * 0.95, 50.0);
  return smin(smin(dF, dB, 150.0), min(dL, dR), 130.0);
}
// the sculpted relief of the cloud faces (centred, ±~30)
float dispCloud(vec3 q, float fw) {
  float a = 30.0 * (bil(noise(q * (1.0 / 150.0) + vec3(0.0, 3.1, 7.7))) - 0.5);
  a += 13.0 * (bil(noise(q * (1.0 / 52.0) + vec3(5.2, 1.3, 2.8))) - 0.5);
  float w = lodW(17.0, fw); if (w > 0.0) a += 5.0 * w * (bil(noise(q * (1.0 / 17.0) + vec3(9.1, 4.4, 0.6))) - 0.5);
  w = lodW(6.0, fw); if (w > 0.0) a += 2.0 * w * (noise(q * (1.0 / 6.0) + vec3(2.2, 8.8, 5.5)) - 0.5);
  w = lodW(2.2, fw); if (w > 0.0) a += 0.8 * w * (noise(q * (1.0 / 2.2) + vec3(7.1, 0.3, 3.3)) - 0.5);
  return a;
}
// pillar relief: lumpy billows, longitudinal striations (radial stretch), fine crinkle (±~8)
float dispPil(vec3 q, float fw) {
  float a = 9.0 * (bil(noise(q * (1.0 / 40.0) + vec3(3.3, 0.1, 5.0))) - 0.5);
  float w = lodW(14.0, fw); if (w > 0.0) a += 4.0 * w * (bil(noise(q * (1.0 / 14.0) + vec3(1.7, 6.2, 2.9))) - 0.5);
  w = lodW(5.0, fw); if (w > 0.0) a += 1.6 * w * (bil(noise(q * (1.0 / 5.0) + vec3(8.4, 2.6, 7.3))) - 0.5);
  w = lodW(1.8, fw); if (w > 0.0) a += 0.6 * w * (noise(q * (1.0 / 1.8) + vec3(4.9, 9.9, 1.2)) - 0.5);
  w = lodW(0.7, fw); if (w > 0.0) a += 0.24 * w * (noise(q * (1.0 / 0.7) + vec3(0.6, 5.1, 8.8)) - 0.5);
  return a;
}
// fw: world-space footprint (pixel cone radius) → detail level
float sdDust(vec3 p, float fw) {
  float r = length(p);
  vec3 q = radQ(p, r);
  float dc = cloudBase(p);
  if (abs(dc) < 60.0) dc -= dispCloud(q, fw); else dc -= sign(dc) * 26.0;
  float dp = 1e5, dpb = 1e5;
  for (int i = 0; i < NP; i++) {
    vec4 A = PBD[2 * i], B = PBD[2 * i + 1];
    float bd = sdCapsule(p, A.xyz, B.xyz, A.w);
    if (bd > 4.0) { dpb = min(dpb, bd); continue; }
    float e = sdRoundCone(p, PIL[5 * i].xyz, PIL[5 * i + 1].xyz, PIL[5 * i].w, PIL[5 * i + 1].w);
    e = smin(e, sdRoundCone(p, PIL[5 * i + 1].xyz, PIL[5 * i + 2].xyz, PIL[5 * i + 1].w, PIL[5 * i + 2].w), 8.0);
    e = smin(e, sdRoundCone(p, PIL[5 * i + 2].xyz, PIL[5 * i + 3].xyz, PIL[5 * i + 2].w, PIL[5 * i + 3].w), 6.0);
    e = smin(e, sdRoundCone(p, PIL[5 * i + 3].xyz, PIL[5 * i + 4].xyz, PIL[5 * i + 3].w, PIL[5 * i + 4].w), 5.0);
    dp = min(dp, e);
  }
  float dg = 1e5;
  for (int i = 0; i < NG; i++) {
    vec4 A = GLB[2 * i], B = GLB[2 * i + 1];
    float bd = length(p - A.xyz) - A.w - distance(A.xyz, B.xyz) - 6.0;
    if (bd > 4.0) { dg = min(dg, bd); continue; }
    dg = min(dg, sdRoundCone(p, A.xyz, B.xyz, A.w, B.w));
  }
  if (min(dp, dg) < 12.0) {
    float dd = dispPil(q, fw);
    dp -= dd; dg -= dd * 0.35;
  } else { dp -= 8.0; dg -= 3.0; }
  return min(smin(dc, min(dp, dpb), 34.0), dg);
}
`;

// ── CPU twin (flight speed, constrain, placement checks) ─────────────────────
// sample the shared 64³ noise exactly like texture(uNoise, p / 8.0) (linear, repeat)
export function makeNoise(tex) {
  const d = tex.image.data, N = tex.image.width, m = N - 1, s = N / 8;
  return (x, y, z) => {
    let fx = x * s - 0.5, fy = y * s - 0.5, fz = z * s - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    fx -= ix; fy -= iy; fz -= iz;
    const x0 = ix & m, x1 = (ix + 1) & m, y0 = (iy & m) * N, y1 = ((iy + 1) & m) * N, z0 = (iz & m) * N * N, z1 = ((iz + 1) & m) * N * N;
    const g = (i) => d[i * 4];
    const a = g(x0 + y0 + z0), b = g(x1 + y0 + z0), c = g(x0 + y1 + z0), e = g(x1 + y1 + z0);
    const h = g(x0 + y0 + z1), k = g(x1 + y0 + z1), l = g(x0 + y1 + z1), n = g(x1 + y1 + z1);
    const l0 = a + (b - a) * fx, l1 = c + (e - c) * fx, l2 = h + (k - h) * fx, l3 = l + (n - l) * fx;
    const m0 = l0 + (l1 - l0) * fy, m1 = l2 + (l3 - l2) * fy;
    return (m0 + (m1 - m0) * fz) / 255;
  };
}
const sminJ = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smaxJ = (a, b, k) => -sminJ(-a, -b, k);
const bilJ = (n) => Math.abs(2 * n - 1);
function roundCone(px, py, pz, A, B) {
  const bax = B[0] - A[0], bay = B[1] - A[1], baz = B[2] - A[2];
  const l2 = bax * bax + bay * bay + baz * baz, rr = A[3] - B[3], a2 = l2 - rr * rr, il2 = 1 / l2;
  const pax = px - A[0], pay = py - A[1], paz = pz - A[2];
  const y = pax * bax + pay * bay + paz * baz, z = y - l2;
  const xx = pax * l2 - bax * y, xy = pay * l2 - bay * y, xz = paz * l2 - baz * y;
  const x2 = xx * xx + xy * xy + xz * xz, y2 = y * y * l2, z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - B[3];
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - A[3];
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - A[3];
}
export function cloudBaseJS(x, y, z) {
  const yf = -300 - 70 * Math.exp(-(x * x + (z + 40) * (z + 40)) * 8.65e-6) + 28 * Math.sin(x * 0.0047 + 1.3) * Math.cos(z * 0.0039 - 0.4);
  const dF = (y - yf) * 0.93;
  const dB = smaxJ((z + 420 - 0.00022 * x * x) * 0.92, (y - (300 + 110 * Math.sin(x * 0.0041 + 0.7) + 55 * Math.sin(x * 0.011 + 2.0))) * 0.7, 50);
  const dL = smaxJ((x + 600 - 0.00035 * (z + 80) * (z + 80)) * 0.85, (y - (60 + 70 * Math.sin(z * 0.006 + 0.5) + 30 * Math.sin(z * 0.017 + 1.0))) * 0.73, 50);
  const dR = smaxJ((620 + 0.0003 * (z + 40) * (z + 40) - x) * 0.88, (y - (-120 + 60 * Math.sin(z * 0.005 + 2.2))) * 0.95, 50);
  return sminJ(sminJ(dF, dB, 150), Math.min(dL, dR), 130);
}
// coarse twin of sdDust (the two largest relief octaves; fine relief is < 3 units)
export function makeSD(noise) {
  return (x, y, z) => {
    const r = Math.max(Math.hypot(x, y, z), 1), s = (170 + 0.3 * r) / r;
    const qx = x * s, qy = y * s, qz = z * s;
    let dc = cloudBaseJS(x, y, z);
    if (Math.abs(dc) < 60) dc -= 30 * (bilJ(noise(qx / 150, qy / 150 + 3.1, qz / 150 + 7.7)) - 0.5) + 13 * (bilJ(noise(qx / 52 + 5.2, qy / 52 + 1.3, qz / 52 + 2.8)) - 0.5);
    else dc -= Math.sign(dc) * 26;
    let dp = 1e5;
    for (const P of PILLARS) {
      const b = P.bound;
      const bd = roundCone(x, y, z, [b[0], b[1], b[2], b[3]], [b[4], b[5], b[6], b[3]]);
      if (bd > 4) { dp = Math.min(dp, bd); continue; }
      const p = P.pts;
      let e = roundCone(x, y, z, p[0], p[1]);
      e = sminJ(e, roundCone(x, y, z, p[1], p[2]), 8);
      e = sminJ(e, roundCone(x, y, z, p[2], p[3]), 6);
      e = sminJ(e, roundCone(x, y, z, p[3], p[4]), 5);
      e -= 9 * (bilJ(noise(qx / 40 + 3.3, qy / 40 + 0.1, qz / 40 + 5.0)) - 0.5) + 4 * (bilJ(noise(qx / 14 + 1.7, qy / 14 + 6.2, qz / 14 + 2.9)) - 0.5);
      dp = Math.min(dp, e);
    }
    let dg = 1e5;
    for (const G of GLOBULES) dg = Math.min(dg, roundCone(x, y, z, G.a, G.b));
    return Math.min(sminJ(dc, dp, 34), dg);
  };
}
