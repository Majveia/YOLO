// ─────────────────────────────────────────────────────────────────────────────
//  genesis · GLSL (ES 3.0, ShaderMaterial + glslVersion GLSL3)
// ─────────────────────────────────────────────────────────────────────────────
import { HASH, NOISE, BLACKBODY, COMMON } from '../../shared/glsl.js';

// ── fullscreen triangle helpers ─────────────────────────────────────────────
export const FULL_VS = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// upsample the half-resolution sky into the HDR target (soft 5-tap tent)
export const COMPOSITE_FS = /* glsl */ `
uniform sampler2D tSky;
uniform vec2 uTexel;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  // cubic B-spline reconstruction in 4 bilinear taps: smooth, no screen-door pattern from the dither
  vec2 size = 1.0 / uTexel;
  vec2 p = vUv * size - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 u0 = (i - 1.0 + w1 / g0 + 0.5) * uTexel, u1 = (i + 1.0 + w3 / g1 + 0.5) * uTexel;
  vec3 c = g0.y * (g0.x * texture(tSky, u0).rgb + g1.x * texture(tSky, vec2(u1.x, u0.y)).rgb)
         + g1.y * (g0.x * texture(tSky, vec2(u0.x, u1.y)).rgb + g1.x * texture(tSky, u1).rgb);
  oColor = vec4(c, 1.0);
}`;

// ── the sky pass: primordial plasma, last-scattering shell, matter density ──
export const SKY_VS = /* glsl */ `
uniform mat4 uCamWorld, uInvProj;
out vec3 vDir;
void main() {
  vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
  v /= v.w;
  vDir = (uCamWorld * vec4(v.xyz, 0.0)).xyz;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const SKY_FS = /* glsl */ `
in vec3 vDir;
layout(location = 0) out vec4 oColor;
uniform vec3 uCamPos;
uniform float uT;
// plasma
uniform float uPlasma, uSig, uFreq, uKappa, uPGain, uTemp, uRidge, uFar, uCore, uFireR, uFarGlow, uDepthFade, uRush;
uniform vec3 uE;
// last-scattering surface
uniform samplerCube uCMB;
uniform float uCMBGain, uCMBRed, uCMBSmooth;
// matter density: coarse lattice snapshots (every stage) + fine particle snapshots (late stages)
uniform highp sampler3D uSnapA, uSnapB, uFine;
uniform vec4 uW0, uW1, uWF;
uniform float uBias, uSAmp, uRip, uRipGain, uWebG, uWebGain, uVolFar, uL, uGridN, uFineN, uFineMix, uBreath;
${COMMON}
${HASH}
${NOISE}
${BLACKBODY}

// the last-scattering sphere in mother-of-pearl tones: cobalt, lilac, rose, gold, ivory
vec3 cmbColor(float d) {
  float t = clamp(d * 0.2 + 0.5, 0.0, 1.0);
  vec3 c = mix(vec3(0.46, 0.58, 1.0), vec3(0.74, 0.70, 1.0), smoothstep(0.0, 0.34, t));
  c = mix(c, vec3(1.0, 0.78, 0.82), smoothstep(0.32, 0.52, t));
  c = mix(c, vec3(1.0, 0.84, 0.60), smoothstep(0.54, 0.76, t));
  c = mix(c, vec3(1.0, 0.96, 0.90), smoothstep(0.78, 1.0, t));
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.9);
  return c * (0.3 + 1.1 * pow(t, 1.5));
}

// self-similar turbulence: octave j has a fixed comoving pattern; as the scale
// factor grows (uSig = log2 a) octaves stream outward, fade out at the large end
// and are born at the small end, so the cascade never runs out of detail.
float pfield(vec3 w, out float ridge) {
  float f = fract(uSig), base = floor(uSig);
  vec3 wq = w * uFreq;
  vec3 warp = noise4(wq * 0.31 + vec3(0.0, uT * 0.045, uT * 0.03)).xyz - 0.5;
  float s = 0.0, ws = 0.0, rs = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i) - f;
    float wg = sin(PI * (fi + 1.0) * 0.25); wg *= wg;
    float a = exp2(-fi * 0.62) * wg;
    vec3 off = hash33(vec3(base + float(i), 7.31, 3.17)) * 8.0;
    float n = noise(wq * exp2(fi) + warp * 1.6 + off);
    s += a * n; ws += a;
    float rg = (n - 0.5) * 45.0;
    rs += a * exp(-rg * rg);          // thin sheets on the iso-surfaces
  }
  ridge = rs / ws;
  return s / ws;
}

// log density → deep cobalt / violet (faint) → gold (threads) → white-hot (nodes)
vec3 densColor(float lr) {
  vec3 c = mix(vec3(0.24, 0.38, 1.0), vec3(0.52, 0.36, 1.0), smoothstep(0.9, 1.3, lr));
  c = mix(c, vec3(1.0, 0.66, 0.30), smoothstep(1.3, 1.9, lr));
  return mix(c, vec3(1.0, 0.94, 0.86), smoothstep(2.1, 2.9, lr));
}

float density(vec3 p) {
  vec3 uvw = (p + 0.5 * uL) / uL;
  float lo = dot(texture(uSnapA, uvw + 0.5 / uGridN), uW0) + dot(texture(uSnapB, uvw + 0.5 / uGridN), uW1) + uBias;
  if (uFineMix < 0.001) return lo;
  return mix(lo, dot(texture(uFine, uvw + 0.5 / uFineN), uWF), uFineMix);
}

void main() {
  vec3 rd = normalize(vDir);
  float jit = hash12(gl_FragCoord.xy + fract(uT * 0.618) * 113.0);   // white-noise dither (no pattern)
  vec3 col = vec3(0.0);
  float tr = 1.0;

  if (uPlasma > 0.001) {
    const int STEPS = 48;
    float ds = uFar / float(STEPS);
    float s = ds * (0.2 + 0.8 * jit);
    vec3 dirE = normalize(uE - uCamPos);
    for (int i = 0; i < STEPS; i++) {
      vec3 p = uCamPos + rd * s;
      vec3 w = p - uE;
      float rr = length(w);
      if (rr < uFireR) {
        float ridge;
        float n = pfield(w, ridge);
        // clouds with clear gaps: sharp density boundaries, hotter cores
        float c = mix((n - 0.5) / 0.08, ridge * 6.0 - 1.5, uRidge);   // ~unit variance
        float m = smoothstep(-0.1, 0.7, c);
        float inner = smoothstep(0.6, 1.7, c);
        float k = uKappa * (0.06 + 2.0 * m);
        vec3 S = blackbody(uTemp * (0.84 + 0.3 * inner)) * (0.04 + 0.7 * m + 2.4 * inner * inner);
        if (uRush > 0.001) {
          // the rush: hotter cores, cooler gaps, emission ∝ T⁴
          float Tl = uTemp * (0.72 + 0.28 * m + 0.25 * inner);
          float q = Tl / uTemp; q *= q; q *= q;
          S = mix(S, blackbody(Tl) * q * (0.06 + 0.9 * m), uRush);
        }
        float a = 1.0 - exp(-k * ds);
        S *= uPGain * exp(-s * uDepthFade);
        col += tr * a * S;
        tr *= 1.0 - a;
        if (tr < 0.01) break;
      }
      s += ds;
    }
    // the medium continues beyond the march (an opaque glow toward the source)
    float toward = pow(max(dot(rd, dirE), 0.0), 6.0);
    vec3 farS = blackbody(uTemp) * uPGain * (0.1 + 0.5 * toward);
    col += tr * farS * uFarGlow * (uFireR > 1e4 ? 1.0 : 0.0);
    vec3 we = uE - uCamPos;
    float al = dot(we, rd);
    if (al > 0.0) {
      float b2 = max(dot(we, we) - al * al, 0.0);
      col += blackbody(uTemp * 1.5) * uCore * (exp(-b2 * 0.8) + 0.12 * exp(-b2 * 0.08)) * (0.45 + 0.55 * tr);
    }
    col *= uPlasma;
    tr = mix(1.0, tr, uPlasma);
  }

  if (uRip + uWebG > 0.001) {
    const int VSTEPS = 48;
    float far = uVolFar * 2.2;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < VSTEPS; i++) {
      float u = (float(i) + jit) / float(VSTEPS);
      float s = far * u * u, ds = far * 2.0 * u / float(VSTEPS);   // finer steps near the eye
      vec3 p = uCamPos + rd * s;
      float rho = max(density(p), 0.0);
      float fade = exp(-s / uVolFar) * smoothstep(4.0, 40.0, s);
      // the dark ages: tiny overdensities, contrast-normalised so their growth reads
      float dn = (rho - 1.0) / max(uSAmp, 1e-3);
      vec3 rip = mix(vec3(0.20, 0.32, 1.0), vec3(0.56, 0.52, 1.0), smoothstep(1.2, 2.8, dn)) * pow(max(dn - 0.1, 0.0), 1.6);
      // the web: luminous gas along sheets, filaments and nodes
      float lr = log(max(rho, 1e-3));
      float e = smoothstep(2.2, 4.2, rho) * min(pow(rho, 1.15), 60.0);
      vec3 web = densColor(lr) * e * (1.0 + 0.05 * uBreath * sin(uT * 0.7 + lr * 2.0));
      acc += (uRip * uRipGain * rip + uWebG * uWebGain * web) * fade * ds;
    }
    col += tr * acc / 400.0;
  }

  if (uCMBGain > 0.0) {
    vec2 cm = texture(uCMB, rd).rg;          // r: acoustic (~1°) field, g: large-scale field
    float d = cm.g + mix(0.18, 0.1, uCMBSmooth) * cm.r;
    vec3 c = cmbColor(d);
    c = mix(c, c * vec3(1.0, 0.42, 0.34) * (0.7 + 0.3 * smoothstep(-1.0, 1.5, d)), uCMBRed);
    col += tr * c * uCMBGain;
  }
  oColor = vec4(col, 1.0);
}`;

// ── CMB bake: a Gaussian random field on the sphere as a sum of random plane
//    waves |k|R = ℓ (Berry's random-wave model; the 3D acoustic field projected
//    onto the last-scattering sphere). ℓ drawn from the D_ℓ shape on the CPU.
export const CMB_VS = /* glsl */ `
out vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const CMB_FS = /* glsl */ `
uniform sampler2D uWaves;
uniform int uN, uNG;
in vec3 vDir;
layout(location = 0) out vec4 oColor;
void main() {
  vec3 n = normalize(vDir);
  float vg = 0.0, va = 0.0;
  for (int i = 0; i < uN; i++) {
    vec4 w = texelFetch(uWaves, ivec2(i, 0), 0);
    float c = cos(dot(w.xyz, n) + w.w);
    if (i < uNG) vg += c; else va += c;
  }
  vg *= sqrt(2.0 / float(uNG));
  va *= sqrt(2.0 / float(max(uN - uNG, 1)));
  oColor = vec4(va, vg, 0.0, 1.0);
}`;

// ── shared Zel'dovich displacement for every Lagrangian tracer ─────────────
const ZEL = /* glsl */ `
uniform float uS, uL;
uniform vec3 uWrapC;
vec3 zelPos(vec3 q, vec3 psi, out float edge) {
  vec3 x = q + uS * psi;
  vec3 rel = mod(x - uWrapC + 0.5 * uL, uL) - 0.5 * uL;
  float m = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  edge = smoothstep(0.5 * uL, 0.37 * uL, m);
  return uWrapC + rel;
}`;

// ── a soft spotlight on the home node (periodic distance) ──────────────────
const FOCUS = /* glsl */ `
uniform vec3 uFocusP;
uniform float uFocus, uFocusR;
float focusW(vec3 p) {
  vec3 r = mod(p - uFocusP + 0.5 * uL, uL) - 0.5 * uL;
  return mix(1.0, 0.3 + 0.7 * exp(-length(r) / uFocusR), uFocus);
}`;

// ── the cosmic web: Lagrangian particles, brightness from the Jacobian ─────
export const WEB_VS = /* glsl */ `
${ZEL}
${FOCUS}
uniform float uPx, uGain, uNearFade, uFar, uT, uBreath, uZ0, uAmp, uPS, uGridN, uBias;
uniform highp sampler3D uSnapA, uSnapB;
uniform vec4 uW0, uW1;
in vec3 aPsi;
in vec3 aDiag;
in vec3 aOff;
in vec2 aRnd;
out vec3 vCol;
// environment density → deep cobalt / violet (faint) → gold (threads) → white-hot (nodes)
vec3 webColor(float lr) {
  vec3 c = mix(vec3(0.26, 0.34, 1.0), vec3(0.60, 0.34, 0.98), smoothstep(0.5, 1.1, lr));
  c = mix(c, vec3(1.0, 0.64, 0.28), smoothstep(1.05, 1.85, lr));
  return mix(c, vec3(1.0, 0.95, 0.88), smoothstep(2.5, 3.2, lr));
}
void main() {
  float edge;
  vec3 wp = zelPos(position, aPsi, edge);
  mat3 Tm = mat3(aDiag.x, aOff.x, aOff.y, aOff.x, aDiag.y, aOff.z, aOff.y, aOff.z, aDiag.z);
  float det = determinant(mat3(1.0) + uS * Tm);
  float rs = 1.0 / max(abs(det), 0.04);                         // own stream: caustics glow
  vec3 uvw = (wp + 0.5 * uL) / uL + 0.5 / uGridN;
  float re = dot(texture(uSnapA, uvw), uW0) + dot(texture(uSnapB, uvw), uW1) + uBias;   // all streams
  float rv = max(1.0 + (re - 1.0) * uAmp, 0.0);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  float z = -mv.z, d = length(mv.xyz);
  float fade = edge * smoothstep(uNearFade * 0.3, uNearFade, d) * exp(-d / uFar);
  float dist = min(uZ0 * uZ0 / max(z * z, 1e-3), 1.0);         // a point source: flux ∝ 1/z² (capped near)
  float br = pow(rv, 0.8) * pow(rs, 0.25) * smoothstep(0.8, 2.4, rv) * (0.8 + 0.4 * aRnd.x);
  br *= 1.0 + uBreath * 0.08 * sin(uT * 0.9 + aRnd.x * 6.2831);
  vCol = webColor(log(max(rv, 1e-3))) * br * uGain * fade * dist * focusW(wp);
  gl_PointSize = uPS;
  if (vCol.r + vCol.g + vCol.b < 2e-4 || z < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const WEB_FS = /* glsl */ `
uniform float uSigPx, uPS;
in vec3 vCol;
layout(location = 0) out vec4 oColor;
void main() {
  // a sub-pixel gaussian splat with its energy conserved: density makes the light, not dot size
  vec2 q = (gl_PointCoord - 0.5) * uPS;
  float s2 = uSigPx * uSigPx;
  oColor = vec4(vCol * exp(-dot(q, q) / (2.0 * s2)) / (6.2831853 * s2), 1.0);
}`;

// ── the first stars: hot, blue-white sparks igniting densest-first ─────────
export const STAR_VS = /* glsl */ `
${ZEL}
${FOCUS}
${BLACKBODY}
uniform float uPx, uGain, uNearFade, uFar, uT, uSteady;
in vec3 aPsi;
in vec2 aIgn; // ignition time, random
out vec3 vCol;
out float vPx;
void main() {
  float edge;
  vec3 wp = zelPos(position, aPsi, edge);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(mv.xyz);
  float dt = uT - aIgn.x;
  float on = smoothstep(0.0, 0.06, dt);
  float flare = on * (0.3 + 5.5 * exp(-max(dt - 0.06, 0.0) / 0.32));
  flare = mix(flare, 0.3 + 0.1 * sin(uT * 2.1 + aIgn.y * 40.0), uSteady);
  float fade = edge * smoothstep(uNearFade * 0.3, uNearFade, d) * exp(-d / uFar);
  float T = mix(14000.0, 34000.0, aIgn.y);
  vCol = blackbody(T) * flare * uGain * fade * (180.0 / max(d, 60.0)) * focusW(wp);
  vPx = clamp(1.0 + flare * 1.1, 1.0, 6.0);
  gl_PointSize = vPx * 4.0;
  if (vCol.b < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const STAR_FS = /* glsl */ `
in vec3 vCol;
in float vPx;
layout(location = 0) out vec4 oColor;
void main() {
  vec2 q = (gl_PointCoord * 2.0 - 1.0) * vPx * 2.0;
  float r2 = dot(q, q);
  float a = exp(-r2 * 0.9) * 2.2 + 0.12 * exp(-sqrt(r2) * 0.8);
  a *= smoothstep(vPx * 2.0, vPx * 1.4, sqrt(r2));
  if (a < 0.004) discard;
  oColor = vec4(vCol * a, 1.0);
}`;

// ── galaxies: tiny spirals (oriented discs) and ellipticals (billboards) ───
export const GAL_VS = /* glsl */ `
${ZEL}
${FOCUS}
uniform float uPx, uGain, uNearFade, uFar, uT, uFormBase;
in vec3 iQ;
in vec3 iPsi;
in vec3 iNorm;
in vec4 iP;   // size, type (0 spiral, 1 elliptical), seed, formation time
in vec4 iC;   // pitch, axis ratio, angle, warmth
out vec2 vUv;
out vec4 vP;
out vec4 vC;
out float vI;
out float vForm;
void main() {
  float edge;
  vec3 c = zelPos(iQ, iPsi, edge);
  float form = smoothstep(iP.w, iP.w + 2.2, uT + uFormBase);
  vec3 e1, e2;
  if (iP.y < 0.5) {
    vec3 n = normalize(iNorm);
    e1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    e2 = cross(n, e1);
  } else {
    e1 = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    e2 = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  }
  float sz = iP.x * mix(1.6, 1.0, form);
  vec4 mc = viewMatrix * vec4(c, 1.0);
  float z = max(-mc.z, 0.05);
  float rpx = sz * uPx / z;
  float inten = 1.0;
  if (rpx < 1.8) { float k = 1.8 / max(rpx, 1e-3); sz *= k; inten /= k * k; }
  vec3 wp = c + (e1 * position.x + e2 * position.y) * sz;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  float d = length(mc.xyz);
  float fade = edge * smoothstep(uNearFade * 0.25, uNearFade, d) * exp(-d / uFar);
  vUv = position.xy; vP = iP; vC = iC; vForm = form;
  vI = uGain * inten * fade * smoothstep(0.0, 0.25, form) * focusW(c);
  if (vI < 0.0005 || -mc.z < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const GAL_FS = /* glsl */ `
${COMMON}
${HASH}
uniform float uT;
in vec2 vUv;
in vec4 vP;
in vec4 vC;
in float vI;
in float vForm;
layout(location = 0) out vec4 oColor;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  vec3 col;
  float seed = vP.z;
  if (vP.y < 0.5) {
    float th = atan(vUv.y, vUv.x);
    float lr = log(max(r, 0.02));
    float ph = th - lr / vC.x + uT * 0.12 + seed * 6.2831;
    float arm = pow(0.5 + 0.5 * cos(2.0 * ph), 4.0);
    float lane = pow(0.5 + 0.5 * cos(2.0 * ph + 0.55), 12.0) * smoothstep(0.1, 0.32, r);
    float disk = exp(-r / 0.24);
    float bulge = exp(-r / 0.05) * 2.0 + exp(-r / 0.12) * 0.45;
    float knot = step(0.9, hash12(floor(vec2(ph * 2.5, lr * 5.0)) + seed * 17.0)) * arm;
    col = vec3(1.0, 0.80, 0.56) * bulge
        + vec3(0.62, 0.76, 1.0) * disk * (0.22 + 1.5 * arm) * (1.0 - 0.6 * lane)
        + vec3(1.0, 0.45, 0.62) * knot * disk * 1.6;
  } else {
    vec2 u = rot(vC.z) * vUv;
    float re = length(vec2(u.x, u.y / vC.y));
    float I = exp(-7.67 * (pow(max(re, 0.003) / 0.22, 0.25) - 1.0));
    col = mix(vec3(1.0, 0.86, 0.66), vec3(1.0, 0.74, 0.50), vC.w) * min(I, 60.0) * 0.06;
  }
  col *= smoothstep(1.0, 0.72, r);
  // before it settles: a diffuse protogalactic cloud
  col = mix(vec3(0.75, 0.82, 1.0) * exp(-r * 3.2) * 0.35, col, vForm);
  oColor = vec4(col * vI, 1.0);
}`;

// ── the hero galaxy (home): a detailed grand-design spiral ─────────────────
export const HERO_VS = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const HERO_FS = /* glsl */ `
${COMMON}
${HASH}
${NOISE}
uniform float uT, uI, uForm;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  vec2 p = vUv;
  float r = length(p);
  if (r > 1.0) discard;
  float th = atan(p.y, p.x);
  float spin = uT * 0.035;
  float lr = log(max(r, 0.012));
  float ph = th - lr / 0.26 + spin;
  float A = 0.5 + 0.5 * cos(2.0 * ph);
  float A4 = 0.5 + 0.5 * cos(4.0 * ph + 1.3);
  vec2 pr = rot(spin) * p;
  float n1 = fbm(vec3(pr * 7.0, 1.7));
  float n2 = noise(vec3(pr * 26.0, 4.2));
  float n3 = noise(vec3(pr * 61.0, 9.1));
  float arm = pow(A, 3.2) * (0.45 + 1.1 * n1) + 0.22 * pow(A4, 4.0) * n1;
  float disk = exp(-r / 0.21);
  float lane = pow(0.5 + 0.5 * cos(2.0 * ph + 0.5), 9.0) * smoothstep(0.05, 0.22, r) * (0.55 + 0.7 * n2);
  vec2 pb = rot(0.6 + spin) * p;
  float bar = exp(-length(pb * vec2(1.0, 3.4)) / 0.055);
  float bulge = exp(-r / 0.03) * 6.0 + exp(-r / 0.085) * 1.1;
  float hii = smoothstep(0.66, 0.9, n2) * pow(A, 5.0) * smoothstep(0.08, 0.3, r);
  vec3 col = vec3(1.0, 0.80, 0.56) * (bulge + bar * 1.6)
           + vec3(0.60, 0.74, 1.0) * disk * (0.16 + 1.7 * arm)
           + vec3(1.0, 0.40, 0.58) * hii * disk * 3.5;
  col *= 1.0 - 0.78 * lane;
  // resolved stars along the arms
  vec2 g = pr * 150.0;
  vec2 cell = floor(g);
  vec2 h = hash22(cell);
  float sd = length(fract(g) - h);
  float st = step(0.94, hash12(cell + 7.7)) * exp(-sd * sd * 60.0);
  col += vec3(0.85, 0.92, 1.0) * st * (0.4 + 2.5 * arm) * disk * 2.0;
  col += vec3(0.9, 0.95, 1.0) * smoothstep(0.82, 0.97, n3) * arm * disk * 0.8;
  col *= smoothstep(1.0, 0.7, r) * (0.75 + 0.25 * n1);
  col = mix(vec3(0.8, 0.85, 1.0) * exp(-r * 2.6) * 0.5, col, uForm);
  oColor = vec4(col * uI, 1.0);
}`;

// ── photons: random walks in the fire, then free streaming (decoupling) ────
export const PHOTON_VS = /* glsl */ `
uniform float uT, uV, uVF, uTrail, uTrailF, uKap, uHalfW;
uniform vec2 uRes;
in vec3 aB;       // segment end (position = segment start)
in vec2 aSeg;     // arc length at start, end
in vec2 aCorner;  // side (−1, +1), end (0 start, 1 end)
in vec4 aPh;      // t0, tFree, sScatter, random
out float vS;
out float vHead;
out float vTrail;
out float vFog;
out float vXw;
out float vW;
void main() {
  // a camera-facing ribbon of constant pixel width, clipped at the near plane
  vec4 va = viewMatrix * vec4(position, 1.0), vb = viewMatrix * vec4(aB, 1.0);
  float sa = aSeg.x, sb = aSeg.y;
  const float zn = -0.06;
  if (va.z > zn && vb.z > zn) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (va.z > zn) { float f = (zn - va.z) / (vb.z - va.z); va = mix(va, vb, f); sa = mix(sa, sb, f); }
  if (vb.z > zn) { float f = (zn - vb.z) / (va.z - vb.z); vb = mix(vb, va, f); sb = mix(sb, sa, f); }
  vec4 ca = projectionMatrix * va, cb = projectionMatrix * vb;
  vec2 pa = ca.xy / ca.w * 0.5 * uRes, pb = cb.xy / cb.w * 0.5 * uRes;
  vec2 dir = pb - pa;
  float len = length(dir);
  dir = len > 1e-3 ? dir / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  bool atB = aCorner.y > 0.5;
  vec4 c = atB ? cb : ca;
  vec2 off = nrm * aCorner.x * uHalfW + dir * (atB ? uHalfW : -uHalfW);
  c.xy += off * 2.0 / uRes * c.w;
  gl_Position = c;
  float d = length((atB ? vb : va).xyz);
  float flick = 0.8 + 0.2 * sin(uT * 21.0 + aPh.w * 71.0) * sin(uT * 13.0 + aPh.w * 29.0);
  vFog = exp(-uKap * d) * smoothstep(1.5, 4.0, d) * (0.6 + 0.8 * aPh.w) * flick;
  vHead = uT < aPh.y ? (uT - aPh.x) * uV : aPh.z + (uT - aPh.y) * uVF;
  vTrail = mix(uTrail, uTrailF, smoothstep(aPh.y, aPh.y + 1.4, uT));
  vS = atB ? sb : sa;
  vXw = aCorner.x * uHalfW * c.w;   // screen-linear across the ribbon
  vW = c.w;
}`;

export const PHOTON_FS = /* glsl */ `
uniform vec3 uCol;
uniform float uCoreW, uGlowW;
in float vS;
in float vHead;
in float vTrail;
in float vFog;
in float vXw;
in float vW;
layout(location = 0) out vec4 oColor;
void main() {
  float b = vHead - vS;
  if (b < -0.04 || b > vTrail) discard;
  float x = clamp(1.0 - b / vTrail, 0.0, 1.0);
  float along = x * x * (0.35 + 0.65 * x) + 0.8 * smoothstep(0.9, 1.0, x);   // bright head, fading tail
  float px = vXw / vW;
  float across = exp(-px * px / (2.0 * uCoreW * uCoreW)) + 0.35 * exp(-px * px / (2.0 * uGlowW * uGlowW));
  oColor = vec4(uCol * along * across * vFog, 1.0);
}`;

// ── glints: the primordial point, the supernova, the hero's core glow ──────
export const GLINT_VS = /* glsl */ `
uniform vec3 uCenter;
uniform float uSizePx;
uniform vec2 uRes;
out vec2 vPx;
void main() {
  vec4 c = projectionMatrix * viewMatrix * vec4(uCenter, 1.0);
  vPx = position.xy * uSizePx;
  if (c.w <= 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = vec4(c.xy / c.w + position.xy * uSizePx * 2.0 / uRes, 0.0, 1.0);
}`;

export const GLINT_FS = /* glsl */ `
uniform float uCore, uCoreR, uHalo, uHaloR, uRing, uSpike, uSizePx;
uniform vec3 uColCore, uColHalo, uColSpike;
in vec2 vPx;
layout(location = 0) out vec4 oColor;
void main() {
  float r = length(vPx);
  float core = uCore * exp(-r * r / (uCoreR * uCoreR));
  float halo = uHalo * (0.75 * exp(-r / uHaloR) + 0.25 * exp(-r / (uHaloR * 4.0)));
  float x = r * 0.8;
  float sinc = x > 1e-3 ? sin(x) / x : 1.0;
  float rings = uRing * sinc * sinc * smoothstep(2.0, 5.0, r);
  float spike = uSpike * (exp(-abs(vPx.y) / 0.65) * exp(-abs(vPx.x) / (uSizePx * 0.2))
              + 0.35 * exp(-abs(vPx.x) / 0.65) * exp(-abs(vPx.y) / (uSizePx * 0.12)));
  float edge = smoothstep(1.0, 0.6, length(vPx) / uSizePx);   // radial: no square edge on screen
  vec3 col = uColCore * core + uColHalo * (halo + rings) + uColSpike * spike;
  oColor = vec4(col * edge, 1.0);
}`;
