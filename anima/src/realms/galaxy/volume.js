// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · galaxy · the volume: integrated starlight + dust absorption.
//  A background pass (FullscreenSky) that integrates emission and absorption
//  front to back through the thin disk. Steps are placed by the vertical CDF
//  (dense at the mid-plane) and capped by a geometric growth from the camera,
//  so the same loop works from 3000 units away and from inside the disk.
//  Vertical profiles are integrated exactly per segment (sech² → tanh), the map
//  is mip-filtered to the segment footprint: no jitter, no swimming noise.
//  Bulge, bar, ansae, nucleus and halo are Gaussians whose line integrals are
//  exact (erf), so the dust lane cuts the bulge cleanly at any angle.
//  Behind it all: a sky of distant galaxies, crisp and flux-conserving.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { FullscreenSky } from '../../shared/sky.js';
import { HASH, NOISE, COMMON } from '../../shared/glsl.js';
import { MODEL_GLSL, MAP_GLSL } from './model.js';

export const NG = 8;

const FS = (maxSteps) => /* glsl */ `
#define NG ${NG}
#define MAXS ${maxSteps}
uniform vec3 uCamPos;
uniform float uTime;
uniform vec2 uResolution;
uniform vec3 uColOld, uColYoung, uColHii;
uniform vec2 uNear, uStep;
uniform float uPixAng, uSkyGain, uDC, uDustNoise, uNearG, uNearKeep, uCloud;
uniform vec3 uGc[NG];
uniform mat3 uGm[NG];
uniform vec3 uGa[NG];
${HASH}
${NOISE}
${COMMON}
${MODEL_GLSL}
${MAP_GLSL}

float erfa(float x) {
  float s = sign(x); x = abs(x);
  float t = 1.0 / (1.0 + 0.3275911 * x);
  float y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x);
  return s * y;
}
float gK[NG], gk[NG], gt[NG];
void setupG(vec3 ro, vec3 rd) {
  for (int i = 0; i < NG; i++) {
    vec3 u = uGm[i] * (ro - uGc[i]); vec3 v = uGm[i] * rd;
    float vv = max(dot(v, v), 1e-14), uv = dot(u, v), uu = dot(u, u);
    float m = max(uu - uv * uv / vv, 0.0);
    float a = max(uGa[i].r, max(uGa[i].g, uGa[i].b));
    gK[i] = a > 0.0 ? exp(-0.5 * m) * sqrt(3.14159265 / (2.0 * vv)) : 0.0;
    if (gK[i] * a < 2e-6) gK[i] = 0.0;
    gk[i] = sqrt(0.5 * vv); gt[i] = -uv / vv;
  }
}
vec3 gCum(float t) {
  vec3 s = vec3(0.0);
  for (int i = 0; i < NG; i++) if (gK[i] > 0.0) s += uGa[i] * (gK[i] * erfa(gk[i] * (t - gt[i])));
  return s;
}
// bulge light within uNearG of the camera is mostly resolved into the particles: keep 15 %
vec3 G0, GD;
vec3 gEff(float t) { return t < uNearG ? uNearKeep * gCum(t) + (1.0 - uNearKeep) * G0 : gCum(t) - (1.0 - uNearKeep) * (GD - G0); }
vec3 gTot() {
  vec3 s = vec3(0.0);
  for (int i = 0; i < NG; i++) s += uGa[i] * gK[i];
  return s;
}
bool slab(vec3 ro, vec3 rd, out float t0, out float t1) {
  t0 = 0.0; t1 = 1e7;
  if (abs(rd.y) > 1e-7) { float a = (-HSLAB - ro.y) / rd.y, b = (HSLAB - ro.y) / rd.y; t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b)); }
  else if (abs(ro.y) > HSLAB) return false;
  float A = dot(rd.xz, rd.xz), B = dot(ro.xz, rd.xz), C = dot(ro.xz, ro.xz) - RMAXC * RMAXC;
  if (A < 1e-12) { if (C > 0.0) return false; }
  else { float D = B * B - A * C; if (D < 0.0) return false; D = sqrt(D); t0 = max(t0, (-B - D) / A); t1 = min(t1, (-B + D) / A); }
  return t1 > t0;
}

// ── the distant universe ────────────────────────────────────────────────────
vec3 bgGalaxy(vec2 p, vec3 h, vec3 h2, float sz, float pix) {
  vec2 lp = rot2(p, h.x * 6.2831853);
  lp.y /= mix(0.22, 1.0, h.y);
  float se = sqrt(sz * sz + pix * pix);
  float norm = (sz * sz) / (se * se);
  float rr = length(lp) / se;
  if (h.z < 0.38) return vec3(1.0, 0.80, 0.60) * exp(-2.6 * pow(rr, 0.75)) * norm;
  float th = atan(lp.y, lp.x);
  float arms = 0.55 + 0.45 * cos(2.0 * th - 4.5 * log(rr + 0.08) + h2.x * 6.28);
  float I = exp(-1.7 * rr) * mix(1.0, arms, smoothstep(0.2, 1.2, rr)) + 1.2 * exp(-rr * rr * 14.0);
  return mix(vec3(0.68, 0.78, 1.0), vec3(1.0, 0.86, 0.66), exp(-rr * 1.6)) * I * norm;
}
vec3 bigGalaxy(vec3 d, vec3 dir, vec3 e1, float incl, float sz, float pix, vec3 tint, float seed) {
  float c = dot(d, dir);
  if (c < 0.97) return vec3(0.0);
  vec3 e2 = cross(dir, e1);
  vec2 p = vec2(dot(d, e1), dot(d, e2)) / c;
  p.y /= cos(incl);
  float se = sqrt(sz * sz + pix * pix);
  float rr = length(p) / se;
  float th = atan(p.y, p.x);
  float arms = pow(0.5 + 0.5 * cos(2.0 * th - 5.0 * log(rr + 0.05) + seed), 2.0);
  float disk = exp(-1.4 * rr) * (0.35 + 0.9 * arms * smoothstep(0.25, 1.0, rr));
  float bul = 2.2 * exp(-rr * rr * 9.0);
  float dl = 1.0 - 0.6 * exp(-pow((p.y * cos(incl) / se - 0.12) * 9.0, 2.0)) * smoothstep(0.2, 0.6, rr) * smoothstep(0.85, 0.5, cos(incl));
  return (tint * disk + vec3(1.0, 0.85, 0.65) * bul) * dl;
}
vec3 sky(vec3 d, float pix) {
  vec3 ad = abs(d); vec2 uv; float face;
  if (ad.x >= ad.y && ad.x >= ad.z) { uv = d.zy / ad.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (ad.y >= ad.z) { uv = d.xz / ad.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { uv = d.xy / ad.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  vec3 col = vec3(0.0);
  for (int L = 0; L < 2; L++) {
    float N = L == 0 ? 30.0 : 110.0;
    vec2 g = (uv * 0.5 + 0.5) * N; vec2 cell = floor(g); vec2 fr = fract(g);
    vec3 h = hash33(vec3(cell, face * 7.0 + float(L) * 31.0 + 1.0));
    if (h.x > (L == 0 ? 0.16 : 0.22)) continue;
    vec3 h2 = hash33(h * 91.7 + 3.1), h3 = hash33(h2 * 57.3 + 9.4);
    vec2 p = (fr - (0.32 + 0.36 * h.yz)) * 2.0 / N;
    float sz = L == 0 ? mix(0.0016, 0.0042, h2.y * h2.y) : mix(0.0004, 0.0011, h2.y);
    float br = (L == 0 ? 0.05 : 0.03) * mix(0.25, 1.0, h2.z * h2.z);
    col += bgGalaxy(p, h3, h2, sz, pix) * br;
  }
  col += 0.016 * bigGalaxy(d, normalize(vec3(0.62, 0.20, -0.76)), normalize(vec3(0.77, -0.1, 0.62)), 1.22, 0.012, pix, vec3(0.85, 0.88, 1.0), 1.0);
  col += 0.012 * bigGalaxy(d, normalize(vec3(-0.80, -0.34, 0.49)), normalize(vec3(0.5, 0.1, 0.86)), 0.5, 0.006, pix, vec3(0.75, 0.84, 1.0), 4.0);
  return col;
}

void main() {
  vec3 ro = uCamPos, rd = normalize(vDir);
  setupG(ro, rd);
  vec3 L = vec3(0.0), T = vec3(1.0);
  float t0, t1;
  G0 = gCum(0.0); GD = gCum(uNearG);
  vec3 Bp = G0;
  if (slab(ro, rd, t0, t1)) {
    vec3 B0 = gEff(t0);
    L += B0 - Bp; Bp = B0;
    float t = t0;
    float hor = length(rd.xz);
    for (int i = 0; i < MAXS; i++) {
      float tn = t + uStep.x + uStep.y * t;
      if (abs(rd.y) > 1e-6) {
        float c = tanh((ro.y + rd.y * t) / H_REF);
        float cn = c + (rd.y > 0.0 ? uDC : -uDC);
        if (abs(cn) < 0.9995) tn = min(tn, (H_REF * atanh(cn) - ro.y) / rd.y);
      }
      tn = min(max(tn, t + 0.05), t1);
      float dt = tn - t, tm = 0.5 * (t + tn);
      vec3 pm = ro + rd * tm;
      float ya = ro.y + rd.y * t, yb = ro.y + rd.y * tn;
      float foot = max(tm * uPixAng, 0.3 * dt * hor);
      vec4 M = mapAt(pm.xz, log2(max(foot / uTexel, 1.0)));
      vec3 Bn = gEff(tn);
      float iO = 0.86 * vint(ya, yb, dt, H_OLD) + 0.14 * vint(ya, yb, dt, H_THICK);
      float iY = vint(ya, yb, dt, H_YOUNG), iH = vint(ya, yb, dt, H_HII), iD = vint(ya, yb, dt, H_DUST);
      float nw = smoothstep(uNear.x, uNear.y, tm);
      vec3 E = (M.r * iO * uColOld + M.g * iY * uColYoung + M.b * iH * uColHii) * nw;
      vec2 pq = rot2(vec2(pm.x, -pm.z), -uPat);
      float dn0 = noise(vec3(pq.x, pm.y * 2.0, pq.y) * 0.085) * 0.65 + noise(vec3(pq.x, pm.y * 3.0, pq.y) * 0.31) * 0.35;
      float dn = mix(1.0, 0.15 + 2.2 * dn0 * dn0, uDustNoise);
      if (uCloud > 0.0) { float cn = noise(vec3(pq.x, pm.y * 3.0, pq.y) * 0.035) * 0.6 + noise(vec3(pq.x, pm.y * 4.0, pq.y) * 0.12) * 0.4; E *= mix(1.0, 0.2 + 2.6 * cn * cn, uCloud); }
      vec3 tau = uKappa * M.a * iD * dn * uRedden;
      vec3 Ts = exp(-tau);
      vec3 fs = mix((1.0 - Ts) / max(tau, vec3(1e-3)), 1.0 - 0.5 * tau, lessThan(tau, vec3(1e-3)));
      L += T * (E + (Bn - Bp)) * fs;
      T *= Ts; Bp = Bn; t = tn;
      if (t >= t1 - 1e-3 || max(T.r, max(T.g, T.b)) < 0.003) break;
    }
  }
  L += T * (gTot() - (1.0 - uNearKeep) * (GD - G0) - Bp);
  L += T * sky(rd, uPixAng * 1.27) * uSkyGain;
  oColor = vec4(L, 1.0);
}`;

export class GalaxyVolume extends FullscreenSky {
  constructor({ U, noise, maxSteps }) {
    const uniforms = {
      uMap: U.uMap, uExt: U.uExt, uPat: U.uPat, uTexel: U.uTexel, uKappa: U.uKappa, uRedden: U.uRedden,
      uColOld: { value: new THREE.Vector3() }, uColYoung: { value: new THREE.Vector3() }, uColHii: { value: new THREE.Vector3() },
      uNear: { value: new THREE.Vector2(6, 60) }, uStep: { value: new THREE.Vector2(2.0, 0.06) },
      uPixAng: { value: 0.001 }, uSkyGain: { value: 1 }, uDC: { value: 0.125 }, uDustNoise: { value: 1 }, uNearG: { value: 30 }, uNearKeep: { value: 0.15 }, uCloud: { value: 0 },
      uGc: { value: Array.from({ length: NG }, () => new THREE.Vector3()) },
      uGm: { value: Array.from({ length: NG }, () => new THREE.Matrix3()) },
      uGa: { value: Array.from({ length: NG }, () => new THREE.Vector3()) },
    };
    super({ fragmentShader: FS(maxSteps), uniforms, noise });
  }
  onBeforeRender(renderer, scene, camera) {
    super.onBeforeRender(renderer, scene, camera);
    const u = this.material.uniforms;
    const rt = renderer.getRenderTarget();
    const h = rt ? rt.height : renderer.domElement.height;
    u.uPixAng.value = 2 / (camera.projectionMatrix.elements[5] * Math.max(h, 1));
  }
}

// a Gaussian (centre c, local axes ex/ey/ez with sigmas) → the uniform's mat3
export function setGauss(vol, i, c, ex, ey, ez, sx, sy, sz, color, amp) {
  const u = vol.material.uniforms;
  u.uGc.value[i].copy(c);
  u.uGm.value[i].set(ex.x / sx, ex.y / sx, ex.z / sx, ey.x / sy, ey.y / sy, ey.z / sy, ez.x / sz, ez.y / sz, ez.z / sz);
  u.uGa.value[i].set(color[0] * amp, color[1] * amp, color[2] * amp);
}
