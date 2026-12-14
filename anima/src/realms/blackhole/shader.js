// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · black hole · the ray tracer (fragment shader for FullscreenSky)
//
//  Every pixel's photon is integrated backwards along its Schwarzschild null
//  geodesic. Geodesics are planar, so each ray is solved in its own orbital
//  plane with the Binet equation  u'' + u = 3 M u²  (u = 1/r, ' = d/dφ),
//  RK4 with an adaptive step in φ. Units: G = c = M = 1 (r_s = 2).
//  • The camera is a static observer: the local ray direction is mapped to the
//    coordinate direction with the lapse √(1 − 2/r), so the shadow has its exact
//    size (b_c = 3√3 M) and the sky is blueshifted by 1/√(1 − 2/r).
//  • Disk-plane crossings sit at known angles φ_k = φ₀ + kπ along each ray, so
//    the integrator lands on them exactly: crisp disk edges, no stair-steps.
//  • A neighbour ray, one pixel away in the same plane, is integrated in lockstep
//    (a ray differential): its crossing radius gives the true pixel footprint on
//    the disk, used to band-limit the disk's texture and soften its edges.
//  • Thin Novikov–Thorne disk, T ∝ r^(-3/4)(1 − √(r_isco/r))^(1/4); observed
//    colour = blackbody(g T), intensity ∝ (T/T_peak)⁴ g⁴ with g the full
//    redshift (Keplerian Doppler + gravitational + observer). Streak brightness
//    is read as temperature (I ∝ T⁴), so fainter gas is redder, never grey.
//  • Escape: once outbound beyond R_ESC, the remaining bend is added analytically
//    (first order in M). Stars are drawn as screen-space points through the
//    lensing Jacobian, brightened by the magnification.
//  • The photon-ring band is supersampled with radially stratified sub-rays.
// ─────────────────────────────────────────────────────────────────────────────
import { HASH, BLACKBODY } from '../../shared/glsl.js';

export function makeFragment({ maxSteps = 160, hq = true, ss = true } = {}) {
  return /* glsl */ `
#define MAXS ${maxSteps | 0}
#define HQ ${hq ? 1 : 0}
#define SSAA ${ss ? 1 : 0}
#define NSS 16
#define PI 3.14159265359
#define BC 5.196152422706632
#define KREL ${hq ? '0.09' : '0.14'}
#define HMAX ${hq ? '0.11' : '0.17'}
#define RESC 55.0
#define SOCT ${hq ? 3 : 2}
#define TCYC 120.0

uniform vec3 uCamPos;
uniform float uTime;
uniform vec2 uResolution;
uniform highp sampler3D uNoise;

uniform float uM;          // realm units per M
uniform float uRin;        // inner disk edge (ISCO), M
uniform float uRout;       // outer disk edge, M
uniform float uTpeak;      // disk temperature at its hottest radius (K)
uniform float uFpeak;      // normaliser of the temperature profile
uniform float uDiskGain;   // radiance of the disk at T_peak, g = 1
uniform float uBeamPow;    // Doppler intensity exponent (4 = bolometric)
uniform float uStarGain;
uniform float uTau;        // disk time, in units of GM/c³
uniform vec3 uGalN;        // galactic plane normal
uniform vec3 uGalC;        // direction of the galactic centre
${HASH}
${BLACKBODY}

float nz(vec3 p) { return textureLod(uNoise, p * 0.125, 0.0).x; }

// fbm whose octaves fade out once they are finer than the pixel footprint fp
// (fp in noise units): band-limited, so it never aliases or shimmers.
float fbmL(vec3 p, float fp, int oct) {
  float a = 0.5, s = 0.0, f = 1.0;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    float k = 1.0 - smoothstep(0.1, 0.32, fp * f);
    s += a * mix(0.5, nz(p), k);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1); f *= 2.03; a *= 0.5;
  }
  return s / (1.0 - a * 2.0 + 1e-6);
}

// ── the lensed sky ───────────────────────────────────────────────────────────
void cubeUV(vec3 d, out float face, out vec2 uv) {
  vec3 a = abs(d);
  if (a.x >= a.y && a.x >= a.z) { face = d.x > 0.0 ? 0.0 : 1.0; uv = d.yz / a.x; }
  else if (a.y >= a.z) { face = d.y > 0.0 ? 2.0 : 3.0; uv = d.xz / a.y; }
  else { face = d.z > 0.0 ? 4.0 : 5.0; uv = d.xy / a.z; }
}
vec3 cubeDir(float face, vec2 uv) {
  vec3 d;
  if (face < 1.5) d = vec3(face < 0.5 ? 1.0 : -1.0, uv.x, uv.y);
  else if (face < 3.5) d = vec3(uv.x, face < 2.5 ? 1.0 : -1.0, uv.y);
  else d = vec3(uv.x, uv.y, face < 4.5 ? 1.0 : -1.0);
  return normalize(d);
}
float bandProfile(vec3 d) { float s = dot(d, uGalN); return exp(-s * s * 40.0); }

// sky offset → screen offset (pixels) through the lensing Jacobian J = [jx jy]
vec2 toScreen(vec3 dl, vec3 jx, vec3 jy) {
  float a = dot(jx, jx), b = dot(jx, jy), c = dot(jy, jy);
  float det = max(a * c - b * b, 1e-30);
  vec2 r = vec2(dot(jx, dl), dot(jy, dl));
  return vec2(c * r.x - b * r.y, a * r.y - b * r.x) / det;
}

// one layer of point stars: one candidate per cube-face cell. A star is a point
// source: its image is a fixed screen-space PSF (σ ≈ 0.62 px) at its lensed
// position, brightened by the magnification mu. Where the sky is demagnified
// beyond the cell size the layer fades to its mean radiance (no sparkle).
vec3 starLayer(vec3 d, float face, vec2 uv, float N, float seed, float dens, float pk, float pw,
               vec3 jx, vec3 jy, float mu, float fp, float pix, float gobs, float pts) {
  float fade = pts * (1.0 - smoothstep(0.08, 0.25, fp * N * 0.5));
  float meanR = dens * pk / (pw + 1.0) * 1.155 * pix * pix * N * N;
  vec3 res = vec3(0.0);
  if (fade > 0.0) {
    vec2 cell = floor((uv * 0.5 + 0.5) * N);
    vec3 h = hash33(vec3(cell + seed * 17.0, face * 7.31 + seed));
    vec2 suv = (cell + 0.24 + 0.52 * h.yz) / N * 2.0 - 1.0;
    vec3 sd = cubeDir(face, suv);
    if (h.x < dens * (0.45 + 1.1 * bandProfile(sd))) {
      vec2 dp = toScreen(sd - d, jx, jy);
      float q = dot(dp, dp);
      if (q < 12.0) {
        float h2 = hash12(cell * 1.731 + vec2(face * 7.0 + seed, seed * 3.3));
        float h3 = hash12(cell * 0.917 + vec2(face * 3.0 - seed, seed * 1.37));
        float T = h3 < 0.55 ? 3100.0 + 2700.0 * h3 / 0.55 : (h3 < 0.88 ? 5600.0 + 2400.0 * (h3 - 0.55) / 0.33 : 8000.0 + 16000.0 * pow((h3 - 0.88) / 0.12, 2.0));
        res = blackbody(T * gobs) * (pk * pow(h2, pw) * mu * exp(-1.3 * q));
      }
    }
  }
  return res * fade + vec3(1.0, 0.9, 0.8) * meanR * (1.0 - fade);
}

vec3 sky(vec3 d, float fp, vec3 jx, vec3 jy, float mu, float pix, float gobs, float pts) {
  float face; vec2 uv;
  cubeUV(d, face, uv);
  vec3 c = starLayer(d, face, uv, 15.0, 1.0, 0.75, 14.0, 3.0, jx, jy, mu, fp, pix, gobs, pts);
  c += starLayer(d, face, uv, 48.0, 2.0, 0.85, 2.2, 3.0, jx, jy, mu, fp, pix, gobs, pts);
  c += starLayer(d, face, uv, 130.0, 3.0, 0.55, 0.7, 2.0, jx, jy, mu, fp, pix, gobs, pts);
  float g2 = gobs * gobs;
  return c * uStarGain * g2 * g2;
}

// ── the disk ─────────────────────────────────────────────────────────────────
// one flow phase of the disk texture. th: co-moving azimuth, lr = ln r,
// fr/ft: pixel footprint (radial, tangential) relative to r.
// x: streaks (two decorrelated fields, long along the orbit, thin across it)
// y, z: lane fields (thin dark lanes at their zero crossings), w: broad blotches
vec4 diskLayer(float th, float lr, float seed, float fr, float ft) {
  vec3 o = hash33(vec3(seed, seed * 1.7, 3.1)) * 8.0;
  float c = cos(th), s = sin(th);
  vec3 qa = vec3(c * 1.5 + lr * 7.0, s * 1.5 + lr * 3.0, lr * 34.0) + o;
  vec3 qb = vec3(c * 2.2 - lr * 5.0, s * 2.2 + lr * 6.5, lr * 88.0) + o.zxy;
  vec3 qc = vec3(c * 1.1 - lr * 2.6, s * 1.1 + lr * 1.9, lr * 9.0) + o.yzx;
  float sc = fbmL(qc, max(9.0 * fr, 1.1 * ft), 2);
  float sa = fbmL(qa, max(34.0 * fr, 1.5 * ft), SOCT);
  float sb = fbmL(qb, max(88.0 * fr, 2.2 * ft), SOCT);
  float l1 = nz(vec3(c * 0.4 + o.y, s * 0.4 + 1.7, lr * 7.0));
  float l2 = nz(vec3(c * 0.6 + 6.3, s * 0.6 + o.x, lr * 24.0 + 2.0));
  float bl = nz(vec3(c * 1.1 + 9.0, s * 1.1 + o.z, lr * 2.6));
  // fine filaments, resolved only when the vessel is close to the gas (faded to their mean otherwise)
  float wf = 1.0 - smoothstep(0.2, 0.55, 240.0 * fr);
  float sf = wf > 0.0 ? nz(vec3(c * 2.5 + o.z, s * 2.5 - o.y, lr * 240.0)) - 0.5 : 0.0;
  return vec4(0.3 * sc + 0.35 * (sa + sb) + 0.35 * wf * sf, l1, l2, bl);
}

// returns emitted radiance (already × alpha), alpha = opacity (solid but for the outer fringe)
vec3 diskEmit(vec3 p, float r, float g, float fpR, float fpT, out float alpha) {
  float ph = atan(-p.z, p.x);                 // increases with the (counter-clockwise) flow
  float lr = log(r);
  float Om = pow(r, -1.5);                    // Keplerian angular velocity
  // two crossfaded flow phases (a flow map): each pattern is advected and
  // sheared by differential rotation for one cycle, then gives way.
  float cyc = uTau / TCYC;
  float fa = fract(cyc), fb = fract(cyc + 0.5);
  float wa = 1.0 - abs(2.0 * fa - 1.0), wb = 1.0 - wa;
  float fr = fpR / r + 1e-4, ft = fpT / r + 1e-4;
  vec4 na = diskLayer(ph - Om * fa * TCYC, lr, floor(cyc), fr, ft);
  vec4 nb = diskLayer(ph - Om * fb * TCYC, lr, floor(cyc + 0.5) + 0.5, fr, ft);
  vec4 n = 0.5 + (wa * (na - 0.5) + wb * (nb - 0.5)) / sqrt(wa * wa + wb * wb);
  float s = clamp((n.x - 0.5) * 3.4 + 0.5, 0.0, 1.0);
  // thin lanes along the orbit, faded once narrower than the footprint
  float lane1 = mix(smoothstep(0.012, 0.05, abs(n.y - 0.5)), 0.92, smoothstep(0.03, 0.09, 7.0 * fr));
  float lane2 = mix(smoothstep(0.01, 0.04, abs(n.z - 0.5)), 0.92, smoothstep(0.03, 0.09, 24.0 * fr));
  float lane = (0.2 + 0.8 * lane1) * (0.62 + 0.38 * lane2);
  float blot = 1.0 + 0.9 * (n.w - 0.5);       // broad variation, about ±12 %, brightness only
  // inner disk: a continuous sheet of streaks; outer disk: fewer, brighter streaks over black
  float outer = smoothstep(9.0, uRout * 0.9, r);
  float sheet = 0.42 + 1.15 * s;
  float sp = smoothstep(0.45, 0.88, s);
  float lodS = smoothstep(0.08, 0.3, max(34.0 * fr, 1.5 * ft));
  float sparse = mix(0.18 + 1.9 * sp * sp, 0.4, lodS);     // filtered → its mean, never a black seam
  float dens = mix(sheet, sparse, outer) * lane;
  // Novikov–Thorne temperature (normalised to 1 at its peak, r = 49/36 r_isco);
  // the streaks' brightness is read as temperature (I ∝ T⁴): dim gas is redder.
  float x = sqrt(uRin / r);
  float f = pow(r, -0.75) * pow(max(1.0 - x, 0.0), 0.25) / uFpeak;
  float gain = uDiskGain * mix(1.0, 0.6, smoothstep(9.0, 14.0, r));
  float B = gain * f * f * f * f * pow(g, uBeamPow);       // the smooth, beamed disk
  // local-contrast tone mapping: where the smooth disk is bright enough for the highlight roll-off to
  // flatten it, the streak contrast is widened in step, so the brightest gas still reads as filaments
  // (a display choice, like dodge-and-burn; geometry, ordering and the beaming ratio are untouched).
  // Close to the hole (r_cam < 15M) the near disk fills the view, so its smooth part is also soft-compressed.
  float kc = smoothstep(0.6, 5.0, B);
  float Kc = mix(1.8, 60.0, smoothstep(10.0, 15.0, length(uCamPos) / uM));
  B = B / (1.0 + B / Kc);
  float T = uTpeak * f * pow(clamp(dens, 0.02, 3.0), 0.25 + 0.1 * kc);
  float I = B * pow(max(dens * blot, 1e-3), 1.0 + 1.2 * kc);
  float aIn = smoothstep(uRin, uRin + max(0.1, 1.2 * fpR), r);
  float aOut = (1.0 - 0.8 * smoothstep(0.7 * uRout, uRout, r)) * (1.0 - smoothstep(0.93 * uRout - fpR, uRout, r));
  alpha = aIn * aOut;
  // emissive chroma: ember → orange → gold, relaxing to the true blackbody (white-gold) where the gas is hottest
  float Tg = T * g;
  return pow(blackbody(Tg), vec3(mix(1.8, 1.15, smoothstep(3600.0, 5600.0, Tg)))) * I * alpha;
}

vec4 F(vec4 s) { return vec4(s.y, -s.x + 3.0 * s.x * s.x, s.w, -s.z + 3.0 * s.z * s.z); }

// trace one camera ray. Lo: emitted radiance gathered on the way; Tr: remaining
// transmittance; esc: escape direction (zero if captured).
void trace(vec3 rd, vec3 e1, float r0, float lapse0, float gobs, float pix,
           out vec3 Lo, out float Tr, out vec3 esc) {
  Lo = vec3(0.0); Tr = 1.0; esc = vec3(0.0);
  float nr = dot(rd, e1);
  vec3 tv = rd - nr * e1;
  float nt = length(tv);
  vec3 e2;
  if (nt < 1e-6) { e2 = normalize(cross(e1, abs(e1.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); nt = 1e-6; }
  else e2 = tv / nt;
  float u0 = 1.0 / r0;
  float b = r0 * nt / lapse0;                      // impact parameter (conserved)
  float lzO = b * cross(e1, e2).y;                 // g = √(1−3/r) / (1 + Ω lzO)
  float psi = atan(nt, nr);
  float dpsi = psi < 1.5707963 ? pix : -pix;       // neighbour ray, one pixel over
  vec4 S = vec4(u0, -u0 * lapse0 * nr / nt, u0, -u0 * lapse0 / tan(psi + dpsi));
  // the disk plane y = 0 cuts this orbital plane at φ = φc + kπ
  float A = e1.y, B = e2.y;
  float phc = 1e9;
  if (A * A + B * B > 1e-14) { phc = mod(atan(B, A) + 0.5 * PI, PI); if (phc < 1e-5) phc += PI; }
  float dth = pix / max(nt, 1e-4);                 // out-of-plane footprint per unit r
  float phi = 0.0;
  for (int i = 0; i < MAXS; i++) {
    float u = S.x, w = S.y;
    float k = u < 0.018 ? 0.3 : KREL;
    float h = clamp(k * u / (abs(w) + 1e-9), 2e-4, HMAX);
    bool cr = phi + h >= phc;
    if (cr) h = max(phc - phi, 0.0);
    vec4 k1 = F(S), k2 = F(S + 0.5 * h * k1), k3 = F(S + 0.5 * h * k2), k4 = F(S + h * k3);
    S += h * (k1 + 2.0 * k2 + 2.0 * k3 + k4) / 6.0;
    S.z = clamp(S.z, -2.0, 2.0);
    phi += h;
    if (S.x > 0.5) break;                               // through the horizon
    if (cr) {
      float ru = 1.0 / S.x;
      if (ru > uRin && ru < uRout) {
        vec3 pNew = (cos(phi) * e1 + sin(phi) * e2) * ru;
        float r2 = 1.0 / max(S.z, 1e-4);
        float fpR = abs(r2 - ru);
        if (!(fpR < 60.0)) fpR = 60.0;
        float cp = cos(phi), sp = sin(phi);
        vec3 vt = (-sp * e1 + cp * e2) * ru - (S.y * ru * ru) * (cp * e1 + sp * e2);
        float sinc = abs(vt.y) / max(length(vt), 1e-6);
        float fpG = length(pNew - e1 * r0) * pix / max(sinc, 0.03);
        fpR = max(fpR, fpG);
        float fpT = max(ru * abs(sp) * dth, 0.5 * fpG) + 0.02 * fpR;
        float Om = pow(ru, -1.5);
        float g = sqrt(1.0 - 3.0 / ru) / (1.0 + Om * lzO) * gobs;
        float a;
        vec3 em = diskEmit(pNew, ru, g, fpR, fpT, a);
        Lo += Tr * em;
        Tr *= 1.0 - a;
        if (Tr < 0.004) { Tr = 0.0; break; }
      }
      phc += PI;
    }
    if (S.y < 0.0 && S.x < 1.0 / RESC) {                 // outbound and far: finish analytically
      float C = S.y * S.y + S.x * S.x - 2.0 * S.x * S.x * S.x;
      float s0 = S.x * inversesqrt(C);
      if (s0 < 0.8) {
        float sq = sqrt(1.0 - s0 * s0);
        float pf = phi + asin(s0) - sqrt(C) * (1.0 / sq + sq - 2.0);
        esc = cos(pf) * e1 + sin(pf) * e2;
        break;
      }
    }
  }
}

// hue-preserving highlight roll-off on the max channel (knee 1, ceiling 2.6): through
// ACES the blazing side tops out white-gold (≈ 246/232/205), not neutral white.
vec3 rolloff(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  if (m <= 1.0) return c;
  return c * ((1.0 + (m - 1.0) / (1.0 + (m - 1.0) / 2.0)) / m);
}

void main() {
  vec3 dX = dFdx(vDir), dY = dFdy(vDir);
  // still mode: per-frame subpixel jitter (R2 sequence) so accumulated stills converge
  vec2 jit = uAccSeed > 0.5 ? fract(0.5 + uAccSeed * vec2(0.7548777, 0.5698403)) - 0.5 : vec2(0.0);
  vec3 rdC = normalize(vDir + jit.x * dX + jit.y * dY);
  vec3 nd = normalize(vDir);
  float pix = max(length(dFdx(nd)), length(dFdy(nd)));
  vec3 ro = uCamPos / uM;
  float r0 = max(length(ro), 2.3);
  vec3 e1 = normalize(ro + vec3(0.0, 1e-7, 0.0));
  float lapse0 = sqrt(1.0 - 2.0 / r0);
  float gobs = 1.0 / lapse0;

  vec3 L0; float T0; vec3 E0;
  trace(rdC, e1, r0, lapse0, gobs, pix, L0, T0, E0);
  // lensing Jacobian of the sky map (uniform control flow): sky offset per pixel
  vec3 jx = dFdx(E0), jy = dFdy(E0);
  float fp = max(length(jx), length(jy));
  bool okJ = dot(E0, E0) > 0.5 && fp < 40.0 * pix;
  float mu = okJ ? clamp(pix * pix / max(length(cross(jx, jy)), 1e-24), 0.0, 5.0) : 0.0;
  fp = okJ ? max(fp, 0.5 * pix) : 2.0;
  vec3 col = rolloff(L0);
  if (T0 > 0.003 && dot(E0, E0) > 0.5) col += T0 * sky(E0, fp, jx, jy, mu, pix, gobs, 1.0);

  // photon-ring band: radially stratified sub-rays with a ~1.6 px gaussian profile
  float nrC = dot(rdC, e1);
  float bC = r0 * sqrt(max(1.0 - nrC * nrC, 0.0)) / lapse0;
  vec2 gb = vec2(dFdx(bC), dFdy(bC));
  float fwb = abs(gb.x) + abs(gb.y);
#if SSAA
  if (nrC < 0.0 && abs(bC - BC) < 4.0 * fwb + 4e-3) {
    vec2 rdir = gb / max(length(gb), 1e-12);
    vec2 tdir = vec2(-rdir.y, rdir.x);
    vec3 acc = col; float wsum = 1.0;
    for (int k = 0; k < NSS; k++) {
      float t = ((float(k) + 0.5) / float(NSS) * 2.0 - 1.0) * 1.2;
      float tt = (fract(float(k) * 0.618034 + 0.31) - 0.5) * 1.2;
      vec2 o = rdir * t + tdir * tt;
      float w = exp(-dot(o, o) / (2.0 * 0.58 * 0.58));
      vec3 rd = normalize(vDir + (o.x + jit.x) * dX + (o.y + jit.y) * dY);
      vec3 Ls; float Ts; vec3 Es;
      trace(rd, e1, r0, lapse0, gobs, pix, Ls, Ts, Es);
      vec3 c = rolloff(Ls);
      if (Ts > 0.003 && dot(Es, Es) > 0.5) c += Ts * sky(Es, 2.0, jx, jy, mu, pix, gobs, 0.0);
      acc += w * c; wsum += w;
    }
    col = acc / wsum;
  }
#endif
  if (!(col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0)) col = vec3(0.0);
  oColor = vec4(min(col, vec3(60000.0)), 1.0);
}
`;
}
