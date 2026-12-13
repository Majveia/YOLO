// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · galaxy · resolved light: stars, HII regions, cluster glows.
//  Every population is animated in its vertex shader from uTime (no CPU work
//  per frame). Stars are energy-conserving PSFs: flux ∝ L/d², spread over a
//  Gaussian of at least ~0.8 px (stable, twinkle-free), dimmed by the dust
//  column between camera and star, coloured by blackbody(T).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { HASH, NOISE, COMMON, BLACKBODY } from '../../shared/glsl.js';
import { G, MODEL_GLSL, MAP_GLSL, armEnv, smooth } from './model.js';

const TAU = Math.PI * 2;
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const gauss = (R) => Math.sqrt(-2 * Math.log(Math.max(R(), 1e-9))) * Math.cos(TAU * R());

// ── star material ───────────────────────────────────────────────────────────
const CLUSTER_GLSL = /* glsl */ `
vec3 clusterPos(float rc, float psi, float k, float cid, vec3 off, out float age) {
  float P = lifeP(rc);
  float cyc = uTime / P + psi;
  float n = floor(cyc); age = cyc - n;
  vec3 hh = hash33(vec3(cid * 0.1373 + 1.3, n * 0.7071 + 0.2, 3.7));
  float rcn = rc + (hh.x - 0.5) * 50.0;
  float tb = (n - psi) * P;
  float r = max(rcn + off.x, 5.0);
  float phib = armAngle(rcn, k) + (-0.05 + 0.1 * (hh.y - 0.5)) * 3.14159265 + off.y / r + OMP * tb;
  float phi = phib + omegaR(r) * age * P;
  float y = off.z * (1.0 + 0.8 * age) + (hh.z - 0.5) * 3.0;
  return vec3(r * cos(phi), y, -r * sin(phi));
}
void tilt(inout vec3 p, float inc, float node) {
  float ci = cos(inc), si = sin(inc);
  p = vec3(p.x, -p.z * si, p.z * ci);
  float cn = cos(node), sn = sin(node);
  p = vec3(cn * p.x + sn * p.z, p.y, -sn * p.x + cn * p.z);
}
`;

const POS = {
  // old disk: epicycles + density-wave bunching toward the arms + vertical oscillation
  disk: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float r0 = position.x;
  float Om = omegaR(r0);
  float pe = 1.4142 * Om * uTime + aB.z;
  float r = r0 + aB.y * cos(pe);
  float psi = position.y + (Om - OMP) * uTime;
  float ph = psi - 0.5 * aB.w * sin(2.0 * (psi - armAngle(r, 0.0))) - 1.4142 * aB.y / max(r0, 1.0) * sin(pe);
  float phi = ph + OMP * uTime;
  float y = position.z * sin((2.4 * Om + 0.004) * uTime + aB.x);
  wp = vec3(r * cos(phi), y, -r * sin(phi));
  I = aC.x; T = aC.y;
}`,
  // circular orbits in tilted planes around uCenter (bulge, halo, nuclear cluster, the sun)
  orbit: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float r = position.x;
  float th = position.y + omegaR(r) * aB.y * uTime;
  vec3 p = vec3(r * cos(th), 0.0, -r * sin(th));
  tilt(p, position.z, aB.x);
  wp = p + uCenter;
  I = aC.x; T = aC.y;
}`,
  // the bar: x1-like ellipses streaming inside the rigidly rotating bar
  bar: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float a = position.x;
  float Om = omegaR(a);
  float th = position.y + (Om - OMP) * 0.85 * uTime;
  vec2 lb = vec2(a * cos(th), a * aB.y * sin(th));
  vec2 qq = rot2(lb, PHI0 + OMP * uTime);
  float y = position.z * sin(2.2 * Om * uTime + aB.x);
  wp = vec3(qq.x, y, -qq.y);
  I = aC.x; T = aC.y;
}`,
  // young clusters: born at the shock, drifting downstream, shearing, fading by mass
  young: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float age;
  wp = clusterPos(position.x, position.y, position.z, aC.z, aB.xyz, age);
  float f = aB.w;
  I = aC.x * smoothstep(0.0, 0.035, age) * (1.0 - smoothstep(0.7 * f, f, age));
  T = aC.y;
}`,
  // pattern-frame static (the star-forming complex of the nebula portal)
  pattern: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float ang = position.y + OMP * uTime;
  wp = vec3(position.x * cos(ang), position.z, -position.x * sin(ang));
  I = aC.x; T = aC.y;
}`,
  // S-stars: Kepler ellipses around the black hole
  kepler: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float a = position.x, e = position.y;
  float M = mod(position.z + aB.w * uTime, 6.2831853);
  float E = M + e * sin(M);
  for (int i = 0; i < 6; i++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
  vec2 o = rot2(vec2(a * (cos(E) - e), a * sqrt(1.0 - e * e) * sin(E)), aB.z);
  vec3 p = vec3(o.x, 0.0, -o.y);
  tilt(p, aB.x, aB.y);
  wp = p; I = aC.x; T = aC.y;
}`,
  // globular clusters: members (position = offset) riding the cluster's tilted orbit (aB)
  gc: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float r = aB.x;
  float th = aB.y + omegaR(r) * aC.z * uTime;
  vec3 p = vec3(r * cos(th), 0.0, -r * sin(th));
  tilt(p, aB.z, aB.w);
  wp = p + position; I = aC.x; T = aC.y;
}`,
  // satellites: local offsets, slow spin, oriented and placed by uniforms
  sat: /* glsl */ `
void starPos(out vec3 wp, out float I, out float T) {
  float a = uSpin * uTime; float c = cos(a), s = sin(a);
  vec3 p = vec3(c * position.x + s * position.z, position.y, -s * position.x + c * position.z);
  wp = uCenter + uOrient * p; I = aC.x; T = aC.y;
}`,
};

const STAR_VS = (pos) => /* glsl */ `
uniform float uTime, uGain, uPPR, uSig0, uCut, uSoft, uE0;
uniform float uBright, uFar0, uFar1, uFarW, uSpin, uDim, uClear;
uniform vec2 uNF;
uniform vec3 uCenter;
uniform mat3 uOrient;
in vec4 aB; in vec4 aC;
out vec3 vCol; out float vSig;
${HASH}
${COMMON}
${BLACKBODY}
${MODEL_GLSL}
${MAP_GLSL}
${CLUSTER_GLSL}
${pos}
void main() {
  vec3 wp; float I, T;
  starPos(wp, I, T);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float d2 = dot(mv.xyz, mv.xyz), d = sqrt(d2);
  float E = I * uGain * uBright * uPPR * uPPR / (d2 + uSoft) * mix(uFarW, 1.0, smoothstep(uFar1, uFar0, d)) * smoothstep(uNF.x, uNF.y, d) * uDim;
  if (uClear > 0.01) E *= smoothstep(0.55 * uClear, uClear, length(wp));
  float sig = uSig0 * (1.0 + 0.11 * log2(1.0 + E / uE0));
  float peak = min(E / (6.2832 * sig * sig), 2.0e4);
  if (peak < uCut || mv.z > -0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0); vSig = 1.0; return; }
  float hs = min(ceil(3.2 * sig) + 0.5, 24.0);
  gl_PointSize = 2.0 * hs;
  gl_Position = projectionMatrix * mv;
  vCol = blackbody(T) * dustTrans(cameraPosition, wp) * peak * smoothstep(uCut, 4.0 * uCut, peak);
  vSig = sig / hs;
}`;

const STAR_FS = /* glsl */ `
in vec3 vCol; in float vSig;
layout(location = 0) out vec4 oColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = exp(-0.5 * dot(p, p) / (vSig * vSig));
  if (a < 0.002) discard;
  oColor = vec4(vCol * a, 1.0);
}`;

function starPoints(U, kind, P, B, C, opts = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('aB', new THREE.BufferAttribute(B, 4));
  g.setAttribute('aC', new THREE.BufferAttribute(C, 4));
  const uniforms = {
    ...U,
    uBright: { value: opts.bright ?? 1 }, uFar0: { value: opts.far0 ?? 1e6 }, uFar1: { value: opts.far1 ?? 2e6 }, uFarW: { value: opts.farW ?? 1 },
    uSpin: { value: opts.spin ?? 0 }, uCenter: { value: opts.center ?? new THREE.Vector3() }, uOrient: { value: opts.orient ?? new THREE.Matrix3() },
  };
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: STAR_VS(POS[kind]), fragmentShader: STAR_FS, uniforms,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.onBeforeRender = (renderer, scene, camera) => {
    const rt = renderer.getRenderTarget();
    const h = rt ? rt.height : renderer.domElement.height;
    U.uPPR.value = 0.5 * h * camera.projectionMatrix.elements[5];
  };
  return pts;
}

// ── HII regions: instanced, noise-structured billboards ─────────────────────
const HII_VS = /* glsl */ `
uniform float uTime, uPPR, uHii;
in vec4 iA; in vec4 iB;
out vec2 vUv; out vec3 vCol; out float vSeed; out float vHot; out float vBig;
${HASH}
${COMMON}
${MODEL_GLSL}
${MAP_GLSL}
${CLUSTER_GLSL}
void main() {
  vec3 c; float env = 1.0, R = iB.x;
  if (iA.w < 0.5) {
    float age;
    c = clusterPos(iA.x, iA.y, iA.z, iB.w, vec3(0.0), age);
    env = smoothstep(0.0, 0.02, age) * (1.0 - smoothstep(0.15, 0.4, age));
    R *= 0.55 + 0.75 * sqrt(clamp(age / 0.34, 0.0, 1.0));
  } else {
    float ang = iA.y + OMP * uTime;
    c = vec3(iA.x * cos(ang), iA.z, -iA.x * sin(ang));
  }
  vec3 toC = cameraPosition - c; float d = max(length(toC), 1e-3);
  vec3 f = toC / d;
  vec3 ax = abs(f.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 rt = normalize(cross(ax, f)), up = cross(f, rt);
  float px = R / d * uPPR, dim = 1.0;
  if (px < 1.4) { dim = px * px / 1.96; R *= 1.4 / max(px, 1e-4); }
  float near = 1.0 - smoothstep(0.1, 0.28, R / d);
  gl_Position = projectionMatrix * viewMatrix * vec4(c + (rt * position.x + up * position.y) * R, 1.0);
  if (env * near < 1e-3) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vCol = dustTrans(cameraPosition, c) * iB.y * uHii * env * dim * near;
  vUv = position.xy; vSeed = iB.z; vHot = fract(iB.z * 7.31); vBig = clamp(iB.x / 30.0, 0.0, 1.0);
}`;

const HII_FS = /* glsl */ `
precision highp sampler3D;
in vec2 vUv; in vec3 vCol; in float vSeed; in float vHot; in float vBig;
layout(location = 0) out vec4 oColor;
${NOISE}
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec3 np = vec3(vUv * 1.6, vSeed * 17.3);
  vec3 w = vec3(noise(np * 1.9 + 3.1), noise(np * 1.9 + 7.7), 0.0) - 0.5;
  float n = fbm3(np + w * 1.3);
  float fil = ridged(np * 1.2 + w);
  float fall = 1.0 - smoothstep(0.0, 1.0, r);
  float body = exp(-r * r * 3.2) * (0.2 + 1.6 * n * n) + fall * fall * fil * fil * 0.5;
  // the ionising cluster: a white-blue core, and in the giants a few bright knots
  float core = exp(-r * r * 20.0) * (0.35 + 1.3 * vBig) + vBig * smoothstep(0.62, 0.9, noise(np * 2.6 + 11.0)) * exp(-r * r * 4.0) * 1.4;
  vec3 ha = vec3(1.0, 0.2, 0.4);
  vec3 o3 = vec3(0.45, 0.85, 0.95);
  vec3 col = ha * body + mix(vec3(0.78, 0.86, 1.0), o3, 0.35 * vHot) * core;
  oColor = vec4(vCol * col, 1.0);
}`;

// ── unresolved glows (globular clusters, satellites): Gaussian billboards ───
const GLOW_VS = /* glsl */ `
uniform float uTime, uPPR;
in vec4 iA; in vec4 iB; in vec3 iC;
out vec2 vUv; out vec3 vCol; out float vQ;
${HASH}
${COMMON}
${MODEL_GLSL}
${MAP_GLSL}
${CLUSTER_GLSL}
void main() {
  vec3 c;
  if (iB.w > 0.5) {
    float th = iA.y + omegaR(iA.x) * iB.y * uTime;
    c = vec3(iA.x * cos(th), 0.0, -iA.x * sin(th));
    tilt(c, iA.z, iA.w);
  } else c = iA.xyz;
  float sg = iB.x;
  vec3 toC = cameraPosition - c; float d = max(length(toC), 1e-3);
  vec3 f = toC / d;
  vec3 ax = abs(f.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 rt = normalize(cross(ax, f)), up = cross(f, rt);
  float px = sg / d * uPPR, dim = 1.0;
  if (px < 0.9) { dim = px * px / 0.81; sg *= 0.9 / max(px, 1e-4); }
  float R = 3.2 * sg;
  vec2 cs = vec2(cos(iB.z), sin(iB.z));
  vec2 lp = vec2(position.x * cs.x - position.y * cs.y, position.x * cs.y + position.y * cs.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(c + (rt * lp.x + up * lp.y) * R, 1.0);
  vCol = iC * dustTrans(cameraPosition, c) * dim * (1.0 - smoothstep(0.4, 1.0, R / d));
  vUv = position.xy * 3.2; vQ = 1.0;
}`;
const GLOW_FS = /* glsl */ `
in vec2 vUv; in vec3 vCol; in float vQ;
layout(location = 0) out vec4 oColor;
void main() {
  float a = exp(-0.5 * dot(vUv, vUv));
  if (a < 0.003) discard;
  oColor = vec4(vCol * a, 1.0);
}`;

function quadGeo(n, attrs) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const k in attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(attrs[k].data, attrs[k].size));
  g.instanceCount = n;
  return g;
}

// ── generators ──────────────────────────────────────────────────────────────
function tempLum(R, kind) {
  const u = R();
  if (kind === 'old') {
    if (u < 0.55) return [3300 + 1700 * R(), 0.35 + 0.8 * R()];
    if (u < 0.86) return [5000 + 1800 * R(), 0.8 + 1.6 * R()];
    if (u < 0.965) return [3700 + 1100 * R(), 3 + 14 * Math.pow(R(), 3)];
    return [6800 + 4200 * R(), 2 + 6 * R()];
  }
  if (kind === 'bulge') {
    if (u < 0.7) return [3500 + 1600 * R(), 0.4 + 1.0 * R()];
    if (u < 0.95) return [3800 + 1000 * R(), 2 + 10 * Math.pow(R(), 3)];
    return [5200 + 1500 * R(), 1 + 2 * R()];
  }
  // halo / globular: metal-poor, warm-white
  if (u < 0.8) return [4300 + 1500 * R(), 0.5 + 1.2 * R()];
  return [4000 + 900 * R(), 3 + 9 * Math.pow(R(), 3)];
}

export function buildStars({ U, hi, sats, complex }) {
  const S = hi ? 1 : 0.25;
  const out = { group: new THREE.Group(), mats: [] };
  const add = (o) => { out.group.add(o); out.mats.push(o.material); return o; };

  // ── old thin + thick disk
  {
    const R = rng(11), n = Math.round(150000 * S);
    const P = new Float32Array(n * 3), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      let r;
      do { r = -G.RD * Math.log(Math.max(1e-9, R() * R())); } while (r > 1460 || (r > 1080 && R() < (r - 1080) / 380) || R() > 0.3 + 0.7 * smooth(0.35 * G.R0, 1.1 * G.R0, r));
      const h = R() < 0.12 ? G.H_THICK : G.H_OLD;
      const y0 = h * Math.atanh(Math.min(0.995, Math.max(-0.995, 2 * R() - 1)));
      P[i * 3] = r; P[i * 3 + 1] = R() * TAU; P[i * 3 + 2] = Math.abs(y0) * 1.3;
      B[i * 4] = R() * TAU; B[i * 4 + 1] = r * 0.035 * R(); B[i * 4 + 2] = R() * TAU; B[i * 4 + 3] = 0.66 * armEnv(r);
      const [T, I] = tempLum(R, 'old');
      C[i * 4] = I; C[i * 4 + 1] = T; C[i * 4 + 2] = R();
    }
    out.disk = add(starPoints(U, 'disk', P, B, C, { bright: 0.75, far0: 160, far1: 900, farW: 0.12 }));
  }

  // ── bulge (tilted orbits) + nuclear star cluster
  {
    const R = rng(12), n = Math.round(42000 * S), nn = Math.round(1800 * S);
    const P = new Float32Array((n + nn) * 3), B = new Float32Array((n + nn) * 4), C = new Float32Array((n + nn) * 4);
    for (let i = 0; i < n + nn; i++) {
      const nsc = i >= n;
      let r = nsc ? Math.min(28, 0.6 - 4.5 * Math.log(Math.max(1e-6, R()))) : Math.min(260, 3 - 26 * Math.log(Math.max(1e-9, R() * R())));
      P[i * 3] = r; P[i * 3 + 1] = R() * TAU;
      P[i * 3 + 2] = nsc ? Math.acos(2 * R() - 1) : gauss(R) * 0.62;
      B[i * 4] = R() * TAU; B[i * 4 + 1] = nsc ? 2.2 + 1.6 * R() : 0.5 + 0.5 * R();
      const [T, I] = nsc && R() < 0.15 ? [9000 + 16000 * R(), 3 + 6 * R()] : tempLum(R, 'bulge');
      C[i * 4] = nsc ? I * 0.35 : I * 0.6; C[i * 4 + 1] = T; C[i * 4 + 2] = R();
    }
    out.bulge = add(starPoints(U, 'orbit', P, B, C, { bright: 0.9, far0: 120, far1: 700, farW: 0.1 }));
  }

  // ── bar stars
  {
    const R = rng(13), n = Math.round(26000 * S);
    const P = new Float32Array(n * 3), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      P[i * 3] = 12 + (G.RBAR * 1.05 - 12) * Math.pow(R(), 0.8); P[i * 3 + 1] = R() * TAU; P[i * 3 + 2] = Math.abs(gauss(R)) * 16;
      B[i * 4] = R() * TAU; B[i * 4 + 1] = 0.26 + 0.2 * R();
      const [T, I] = tempLum(R, 'bulge');
      C[i * 4] = I; C[i * 4 + 1] = T; C[i * 4 + 2] = R();
    }
    out.bar = add(starPoints(U, 'bar', P, B, C, { bright: 0.9, far0: 120, far1: 700, farW: 0.1 }));
  }

  // ── young clusters + OB associations (life cycle) and their HII regions
  const hiiA = [], hiiB = [];
  {
    const R = rng(14), nCl = Math.round(3600 * S), nAs = Math.round(900 * S);
    const PA = [], BA = [], CA = [];
    const rmin = G.R0 * 1.05, rmax = 1260;
    for (let c = 0; c < nCl + nAs; c++) {
      const assoc = c >= nCl;
      let rc;
      const k = R() < 0.5 ? 0 : 1, psi = R();
      const clump = (x) => { const w = 0.5 + 0.5 * Math.sin(x / 31 + 2.3 * Math.sin(x / 83 + 1.7 * k) + 4.1 * k); return 0.12 + 0.88 * w * w; };
      do { rc = rmin * Math.exp(R() * Math.log(rmax / rmin)); } while (R() > Math.sqrt(rc / rmax) * armEnv(rc) * (1 - 0.5 * smooth(900, 1260, rc)) * (assoc ? 1 : clump(rc)));
      const big = Math.pow(R(), 2.2);
      const nm = assoc ? 8 + Math.floor(12 * R()) : Math.round(6 + 40 * big);
      const sc = assoc ? 10 + 25 * R() : 1.0 + 3.5 * Math.sqrt(big) + R();
      for (let m = 0; m < nm; m++) {
        const f = 0.1 + 0.9 * Math.pow(R(), 0.7);
        PA.push(rc, psi, k);
        BA.push(gauss(R) * sc, gauss(R) * sc * 1.4, gauss(R) * Math.min(sc, 6) * 0.45, f);
        CA.push(4 * Math.pow(f, -1.35) * (0.6 + 0.8 * R()), 7800 + 26000 * Math.pow(1 - f, 2.2), c, 0);
      }
      if (!assoc && nm >= 9 && R() < 0.8) {
        // heavy-tailed: many faint pink knots, a few giant complexes where the arm is clumpy (no pearl necklace)
        const sz = Math.min(70, 2.2 * Math.pow(1 - 0.999 * big, -0.65) * (0.75 + 0.5 * R()));
        const b2 = Math.min(1, sz / 30);
        hiiA.push(rc, psi, k, 0);
        hiiB.push(sz, (0.45 + 0.9 * R()) * (0.5 + 2.6 * b2) * (0.5 + clump(rc)), R() * 100, c);
      }
    }
    out.young = add(starPoints(U, 'young', new Float32Array(PA), new Float32Array(BA), new Float32Array(CA), { bright: 0.3 }));
  }

  // ── the great star-forming complex (nebula portal): fixed in the pattern frame
  {
    const R = rng(15), n = Math.round(700 * Math.max(S, 0.5));
    const P = new Float32Array(n * 3), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const rr = complex.r + gauss(R) * 16, ang = complex.ang + gauss(R) * 26 / complex.r;
      P[i * 3] = rr; P[i * 3 + 1] = ang; P[i * 3 + 2] = complex.y + gauss(R) * 4;
      const f = 0.1 + 0.9 * Math.pow(R(), 0.7);
      C[i * 4] = 3 * Math.pow(f, -1.3); C[i * 4 + 1] = 8000 + 26000 * Math.pow(1 - f, 2.0); C[i * 4 + 2] = R();
    }
    out.complexStars = add(starPoints(U, 'pattern', P, B, C, { bright: 0.6 }));
    for (let i = 0; i < 16; i++) {
      const rr = complex.r + gauss(R) * 14, ang = complex.ang + gauss(R) * 20 / complex.r;
      hiiA.push(rr, ang, complex.y + gauss(R) * 3, 1);
      hiiB.push(i === 0 ? 34 : 9 + 18 * R(), i === 0 ? 3.0 : 2.4 + 2.6 * R(), R() * 100, 0);
    }
  }

  // ── S-stars around the black hole
  {
    const R = rng(16), n = 26;
    const P = new Float32Array(n * 3), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const a = 4 + 10 * R(), e = 0.2 + 0.7 * R();
      P[i * 3] = a; P[i * 3 + 1] = e; P[i * 3 + 2] = R() * TAU;
      B[i * 4] = Math.acos(2 * R() - 1); B[i * 4 + 1] = R() * TAU; B[i * 4 + 2] = R() * TAU; B[i * 4 + 3] = Math.sqrt(40 / (a * a * a));
      C[i * 4] = 6 + 10 * R(); C[i * 4 + 1] = 18000 + 9000 * R();
    }
    out.sstars = add(starPoints(U, 'kepler', P, B, C, { bright: 1 }));
  }

  // ── stellar halo
  {
    const R = rng(17), n = Math.round(7000 * S);
    const P = new Float32Array(n * 3), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      P[i * 3] = Math.min(3200, 220 / Math.pow(Math.max(R(), 1e-3), 0.85)); P[i * 3 + 1] = R() * TAU; P[i * 3 + 2] = Math.acos(2 * R() - 1);
      B[i * 4] = R() * TAU; B[i * 4 + 1] = 0.25 * (R() < 0.5 ? 1 : -1);
      const [T, I] = tempLum(R, 'halo');
      C[i * 4] = I * 2.2; C[i * 4 + 1] = T;
    }
    out.halo = add(starPoints(U, 'orbit', P, B, C, { bright: 1 }));
  }

  // ── globular clusters (stars + unresolved glow)
  const glowA = [], glowB = [], glowC = [];
  {
    const R = rng(18), nG = 38, per = Math.round(150 * Math.max(S, 0.4));
    const P = new Float32Array(nG * per * 3), B = new Float32Array(nG * per * 4), C = new Float32Array(nG * per * 4);
    for (let g = 0; g < nG; g++) {
      const r = Math.min(2200, 160 / Math.pow(Math.max(R(), 0.02), 0.75)), th = R() * TAU, inc = Math.acos(2 * R() - 1), node = R() * TAU, w = 0.5 * (R() < 0.7 ? 1 : -1);
      const a = 1.4 + 1.2 * R();
      for (let m = 0; m < per; m++) {
        const j = g * per + m;
        const rm = Math.min(16, a / Math.sqrt(Math.pow(Math.max(R(), 1e-3), -2 / 3) - 1));
        const ct = 2 * R() - 1, st = Math.sqrt(1 - ct * ct), ph = R() * TAU;
        P[j * 3] = rm * st * Math.cos(ph); P[j * 3 + 1] = rm * ct; P[j * 3 + 2] = rm * st * Math.sin(ph);
        B[j * 4] = r; B[j * 4 + 1] = th; B[j * 4 + 2] = inc; B[j * 4 + 3] = node;
        const [T, I] = tempLum(R, 'halo');
        C[j * 4] = I * 0.8; C[j * 4 + 1] = T; C[j * 4 + 2] = w;
      }
      glowA.push(r, th, inc, node); glowB.push(a * 1.3, w, 0, 1); glowC.push(1.0 * 0.5, 0.86 * 0.5, 0.68 * 0.5);
    }
    out.gcs = add(starPoints(U, 'gc', P, B, C, { bright: 1 }));
  }

  // ── satellite galaxies: a Magellanic irregular and a dwarf elliptical
  for (const s of sats) {
    const R = rng(s.seed), n = Math.round(s.n * Math.max(S, 0.4));
    const P = new Float32Array(n * 3), B = new Float32Array(n * 4), C = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      let x, y, z, T, I;
      if (s.type === 'irr') {
        const u = R();
        if (u < 0.3) { x = gauss(R) * 42; y = gauss(R) * 10; z = gauss(R) * 16; }              // bar
        else if (u < 0.5) { const k = Math.floor(R() * 5); x = [-70, 55, 20, -30, 80][k] + gauss(R) * 12; y = gauss(R) * 8; z = [30, -45, 60, -55, 15][k] + gauss(R) * 12; }
        else { const rr = -40 * Math.log(Math.max(1e-6, R() * R())); const a = R() * TAU; x = rr * Math.cos(a) + 25; y = gauss(R) * 10; z = rr * Math.sin(a) * 0.8 - 10; }
        const young = R() < 0.3;
        [T, I] = young ? [9000 + 18000 * Math.pow(R(), 2), 3 + 18 * Math.pow(R(), 3)] : tempLum(R, 'old');
      } else {
        x = gauss(R) * 42; y = gauss(R) * 30; z = gauss(R) * 34;
        [T, I] = tempLum(R, 'bulge');
      }
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      C[i * 4] = I * 1.6; C[i * 4 + 1] = T;
    }
    s.points = add(starPoints(U, 'sat', P, B, C, { bright: 1, center: s.center, orient: s.orient, spin: s.spin }));
    for (const gl of s.glows) {
      const c = new THREE.Vector3().fromArray(gl.off).applyMatrix3(s.orient).add(s.center);
      glowA.push(c.x, c.y, c.z, 0); glowB.push(gl.sigma, 0, gl.angle ?? 0, 0); glowC.push(gl.col[0] * gl.amp, gl.col[1] * gl.amp, gl.col[2] * gl.amp);
    }
    for (const h of s.hii || []) {
      const c = new THREE.Vector3().fromArray(h.off).applyMatrix3(s.orient).add(s.center);
      // static world-space HII: encode as pattern mode with uTime compensation is not needed → use radius/angle of a fixed point
      const r = Math.hypot(c.x, c.z), ang = Math.atan2(-c.z, c.x);
      hiiA.push(r, ang, c.y, 2); hiiB.push(h.R, h.I, h.seed, 0);
    }
  }

  // HII billboards
  {
    const n = hiiA.length / 4;
    const g = quadGeo(n, { iA: { data: new Float32Array(hiiA), size: 4 }, iB: { data: new Float32Array(hiiB), size: 4 } });
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: HII_VS.replace('if (iA.w < 0.5) {', 'if (iA.w < 0.5) {').replace('float ang = iA.y + OMP * uTime;', 'float ang = iA.y + (iA.w < 1.5 ? OMP * uTime : 0.0);'),
      fragmentShader: HII_FS, uniforms: { ...U, uHii: { value: 1 } },
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 2;
    out.hii = add(mesh);
  }
  // glows
  {
    const n = glowA.length / 4;
    const g = quadGeo(n, { iA: { data: new Float32Array(glowA), size: 4 }, iB: { data: new Float32Array(glowB), size: 4 }, iC: { data: new Float32Array(glowC), size: 3 } });
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: GLOW_VS, fragmentShader: GLOW_FS, uniforms: { ...U },
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 1;
    out.glows = add(mesh);
  }
  return out;
}

// the sun of the system portal: one bright G2 star on a circular orbit in the disk
export function buildSun(U, sun) {
  const P = new Float32Array([sun.r, sun.ang0, 0]), B = new Float32Array([0, 1, 0, 0]), C = new Float32Array([sun.I, 5780, 0, 0]);
  return starPoints(U, 'orbit', P, B, C, { bright: 1 });
}
