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
  vec2 o = uTexel * 0.75;
  vec3 c = texture(tSky, vUv).rgb * 0.4
         + 0.15 * (texture(tSky, vUv + vec2(o.x, o.y)).rgb + texture(tSky, vUv + vec2(-o.x, o.y)).rgb
                 + texture(tSky, vUv + vec2(o.x, -o.y)).rgb + texture(tSky, vUv - o).rgb);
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
uniform float uPlasma, uSig, uFreq, uKappa, uPGain, uTemp, uRidge, uFar, uCore, uFireR, uFarGlow, uDepthFade;
uniform vec3 uE;
// last-scattering surface
uniform samplerCube uCMB;
uniform float uCMBGain, uCMBRed, uCMBSmooth;
// matter density (Eulerian snapshots, periodic)
uniform highp sampler3D uSnapA, uSnapB;
uniform vec4 uW0, uW1;
uniform float uBias, uSAmp, uRip, uRipGain, uWebG, uWebGain, uVolFar, uL, uGridN, uBreath;
${COMMON}
${HASH}
${NOISE}
${BLACKBODY}

// a statistically isotropic temperature field → warm gold / rose / cobalt
vec3 cmbColor(float d) {
  float x = clamp(d * 0.45, -1.3, 1.3);
  vec3 cold = vec3(0.28, 0.40, 0.95), mid = vec3(0.90, 0.52, 0.55), warm = vec3(1.00, 0.70, 0.36), hot = vec3(1.00, 0.93, 0.80);
  vec3 c = x < 0.0 ? mix(mid, cold, smoothstep(0.05, 0.95, -x)) : mix(mid, warm, smoothstep(0.0, 0.65, x));
  c = mix(c, hot, smoothstep(0.8, 1.3, x));
  return c * exp(0.75 * x);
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

vec3 densColor(float lr) { // log density → cobalt / ivory / gold
  vec3 c = mix(vec3(0.26, 0.40, 1.0), vec3(1.0, 0.90, 0.78), smoothstep(0.2, 1.7, lr));
  return mix(c, vec3(1.0, 0.68, 0.34), smoothstep(2.0, 3.2, lr));
}

float density(vec3 p) {
  vec3 uvw = (p + 0.5 * uL) / uL + 0.5 / uGridN;
  return dot(texture(uSnapA, uvw), uW0) + dot(texture(uSnapB, uvw), uW1) + uBias;
}

void main() {
  vec3 rd = normalize(vDir);
  float jit = ign(gl_FragCoord.xy);
  vec3 col = vec3(0.0);
  float tr = 1.0;

  if (uPlasma > 0.001) {
    const int STEPS = 26;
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
        float a = 1.0 - exp(-k * ds);
        vec3 S = blackbody(uTemp * (0.84 + 0.3 * inner)) * uPGain * (0.04 + 0.7 * m + 2.4 * inner * inner);
        S *= exp(-s * uDepthFade);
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
    const int VSTEPS = 40;
    float far = uVolFar * 2.2;
    float ds = far / float(VSTEPS);
    float s = ds * (0.3 + jit);
    vec3 acc = vec3(0.0);
    for (int i = 0; i < VSTEPS; i++) {
      vec3 p = uCamPos + rd * s;
      float rho = max(density(p), 0.0);
      float fade = exp(-s / uVolFar) * smoothstep(4.0, 40.0, s);
      // the dark ages: tiny overdensities, contrast-normalised so their growth reads
      float dn = (rho - 1.0) / max(uSAmp, 1e-3);
      vec3 rip = mix(vec3(0.30, 0.38, 0.80), vec3(0.95, 0.66, 0.70), smoothstep(0.6, 2.4, dn)) * pow(max(dn, 0.0), 2.0);
      // the web: a soft glow around sheets, filaments and nodes
      float lr = log(max(rho, 1e-3));
      vec3 web = densColor(lr) * min(max(rho - 1.25, 0.0), 14.0) * (1.0 + 0.04 * uBreath * sin(uT * 0.7 + lr * 2.0));
      acc += (uRip * uRipGain * rip + uWebG * uWebGain * web) * fade;
      s += ds;
    }
    col += tr * acc * (ds / 400.0);
  }

  if (uCMBGain > 0.0) {
    vec2 cm = texture(uCMB, rd).rg;
    float d = mix(cm.r, cm.g * 1.1, uCMBSmooth);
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
uniform int uN;
in vec3 vDir;
layout(location = 0) out vec4 oColor;
void main() {
  vec3 n = normalize(vDir);
  float v = 0.0, vl = 0.0, nl = 0.0;
  for (int i = 0; i < uN; i++) {
    vec4 w = texelFetch(uWaves, ivec2(i, 0), 0);
    float c = cos(dot(w.xyz, n) + w.w);
    v += c;
    if (dot(w.xyz, w.xyz) < 6400.0) { vl += c; nl += 1.0; }
  }
  v *= sqrt(2.0 / float(uN));
  vl *= sqrt(2.0 / max(nl, 1.0));
  oColor = vec4(v, vl, 0.0, 1.0);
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

// ── the cosmic web: Lagrangian particles, brightness from the Jacobian ─────
export const WEB_VS = /* glsl */ `
${ZEL}
uniform float uPx, uGain, uRadius, uNearFade, uFar, uT, uBreath, uMaxPx, uRhoPow;
in vec3 aPsi;
in vec3 aDiag;
in vec3 aOff;
in vec2 aRnd;
out vec3 vCol;
void main() {
  float edge;
  vec3 wp = zelPos(position, aPsi, edge);
  mat3 Tm = mat3(aDiag.x, aOff.x, aOff.y, aOff.x, aDiag.y, aOff.z, aOff.y, aOff.z, aDiag.z);
  float det = determinant(mat3(1.0) + uS * Tm);
  float rho = 1.0 / max(abs(det), 0.035);   // stream density: caustics glow
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  float z = -mv.z, d = length(mv.xyz);
  float rpx = uRadius * uPx / max(z, 0.05);
  float px = clamp(rpx, 0.7, uMaxPx);
  float energy = min(rpx * rpx / (px * px), 1.0);
  float fade = edge * smoothstep(uNearFade * 0.3, uNearFade, d) * exp(-d / uFar);
  float lr = log(rho);
  vec3 c = mix(vec3(0.34, 0.48, 1.0), vec3(1.0, 0.92, 0.80), smoothstep(-0.3, 1.3, lr));
  c = mix(c, vec3(1.0, 0.72, 0.40), smoothstep(1.7, 3.1, lr));
  float br = pow(rho, uRhoPow) * (0.85 + 0.3 * aRnd.x);
  br *= 1.0 + uBreath * 0.08 * sin(uT * 0.9 + aRnd.x * 6.2831);
  vCol = c * br * uGain * energy * fade;
  gl_PointSize = px * 3.0;
  if (fade * energy * uGain < 0.002 || z < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const WEB_FS = /* glsl */ `
in vec3 vCol;
layout(location = 0) out vec4 oColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a = exp(-dot(q, q) * 3.2);
  if (a < 0.03) discard;
  oColor = vec4(vCol * a, 1.0);
}`;

// ── the first stars: hot, blue-white sparks igniting densest-first ─────────
export const STAR_VS = /* glsl */ `
${ZEL}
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
  float flare = on * (0.55 + 5.5 * exp(-max(dt - 0.06, 0.0) / 0.32));
  flare = mix(flare, 0.55 + 0.2 * sin(uT * 2.1 + aIgn.y * 40.0), uSteady);
  float fade = edge * smoothstep(uNearFade * 0.3, uNearFade, d) * exp(-d / uFar);
  float T = mix(14000.0, 34000.0, aIgn.y);
  vCol = blackbody(T) * flare * uGain * fade * (180.0 / max(d, 60.0));
  vPx = clamp(1.4 + flare * 1.2, 1.2, 7.0);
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
  vI = uGain * inten * fade * smoothstep(0.0, 0.25, form);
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
uniform float uT, uV, uVF, uTrail, uTrailF, uKap;
in float aS;
in vec4 aPh; // t0, tFree, sScatter, random
out float vS;
out float vHead;
out float vTrail;
out float vFog;
void main() {
  float head = uT < aPh.y ? (uT - aPh.x) * uV : aPh.z + (uT - aPh.y) * uVF;
  vTrail = mix(uTrail, uTrailF, smoothstep(aPh.y, aPh.y + 1.4, uT));
  vec4 mv = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = length(mv.xyz);
  vFog = exp(-uKap * d) * smoothstep(0.5, 2.5, d) * (0.6 + 0.8 * aPh.w);
  vS = aS; vHead = head;
}`;

export const PHOTON_FS = /* glsl */ `
uniform vec3 uCol;
in float vS;
in float vHead;
in float vTrail;
in float vFog;
layout(location = 0) out vec4 oColor;
void main() {
  float b = vHead - vS;
  if (b < 0.0 || b > vTrail) discard;
  float x = 1.0 - b / vTrail;
  float a = x * x + smoothstep(0.9, 1.0, x) * 2.5;
  oColor = vec4(uCol * a * vFog, 1.0);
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
  float edge = smoothstep(1.0, 0.8, max(abs(vPx.x), abs(vPx.y)) / uSizePx);
  vec3 col = uColCore * core + uColHalo * (halo + rings) + uColSpike * spike;
  oColor = vec4(col * edge, 1.0);
}`;
