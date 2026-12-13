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
//    the disk, used to filter the disk's texture (no shimmer in the photon ring).
//  • Thin Novikov–Thorne disk, T ∝ r^(-3/4)(1 − √(r_isco/r))^(1/4); observed
//    colour = blackbody(g T), intensity ∝ (T/T_peak)⁴ g^p with g the full
//    redshift (Keplerian Doppler + gravitational + observer).
//  • Escape: once outbound beyond R_ESC, the remaining bend is added analytically
//    (first order in M), then the lensed sky is looked up in that direction.
// ─────────────────────────────────────────────────────────────────────────────
import { HASH, BLACKBODY } from '../../shared/glsl.js';

export function makeFragment({ maxSteps = 160, hq = true, ss = true } = {}) {
  return /* glsl */ `
#define MAXS ${maxSteps | 0}
#define HQ ${hq ? 1 : 0}
#define SSAA ${ss ? 1 : 0}
#define PI 3.14159265359
#define BC 5.196152422706632
#define KREL ${hq ? '0.09' : '0.14'}
#define HMAX ${hq ? '0.11' : '0.17'}
#define RESC 55.0
#define RHAZE 46.0
#define DOCT ${hq ? 5 : 3}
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
uniform float uHazeGain;
uniform float uStarGain;
uniform float uBandGain;
uniform float uTau;        // disk time, in units of GM/c³
uniform vec3 uGalN;        // galactic plane normal
uniform vec3 uGalC;        // direction of the galactic centre
${HASH}
${BLACKBODY}

float nz(vec3 p) { return textureLod(uNoise, p * 0.125, 0.0).x; }
vec4 nz4(vec3 p) { return textureLod(uNoise, p * 0.125, 0.0); }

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
  return s / (1.0 - a * 2.0 + 1e-6) ;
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

// one layer of point stars: one candidate per cube-face cell, analytic gaussian
// PSF widened by the pixel's footprint on the sky (sig2: intrinsic variance,
// fp2: footprint variance). When the footprint nears the cell size the layer
// fades to its mean radiance: lensed, demagnified sky never sparkles.
vec3 starLayer(vec3 d, float face, vec2 uv, float N, float seed, float dens, float pk, float pw,
               float sig2, float fp, float gobs) {
  float cellA = 2.0 / N;
  float fade = 1.0 - smoothstep(0.1, 0.32, fp / cellA);
  float meanR = dens * pk / (pw + 1.0) * 6.2831853 * sig2 * 6.0 * N * N / 12.566 * 0.75;
  vec3 res = vec3(0.0);
  if (fade > 0.0) {
    vec2 g = (uv * 0.5 + 0.5) * N;
    vec2 cell = floor(g);
    vec3 h = hash33(vec3(cell + seed * 17.0, face * 7.31 + seed));
    vec2 suv = (cell + 0.24 + 0.52 * h.yz) / N * 2.0 - 1.0;
    vec3 sd = cubeDir(face, suv);
    float dn = dens * (0.45 + 1.1 * bandProfile(sd));
    if (h.x < dn) {
      vec3 dd = d - sd;
      float se2 = sig2 + 0.18 * fp * fp;
      float e = exp(-0.5 * dot(dd, dd) / se2);
      if (e > 1e-4) {
        float h2 = hash12(cell * 1.731 + vec2(face * 7.0 + seed, seed * 3.3));
        float h3 = hash12(cell * 0.917 + vec2(face * 3.0 - seed, seed * 1.37));
        float T = h3 < 0.55 ? 3100.0 + 2700.0 * h3 / 0.55 : (h3 < 0.88 ? 5600.0 + 2400.0 * (h3 - 0.55) / 0.33 : 8000.0 + 16000.0 * pow((h3 - 0.88) / 0.12, 2.0));
        res = blackbody(T * gobs) * (pk * pow(h2, pw) * e * sig2 / se2);
      }
    }
  }
  return res * fade + vec3(1.0, 0.92, 0.84) * meanR * (1.0 - fade);
}

vec3 galaxyBand(vec3 d, float fp) {
  float s = dot(d, uGalN);
  float c = dot(d, uGalC);
  float core = exp(-s * s * 55.0);
  float wide = exp(-s * s * 7.0);
  float bulge = exp(-(1.0 - c) * 5.0) * exp(-s * s * 18.0);
  float o1 = HQ == 1 ? 4.0 : 3.0;
  float n1 = fbmL(d * 3.2 + 5.0, fp * 3.2, int(o1));
  float n2 = fbmL(d * 11.0 + 1.0, fp * 11.0, int(o1));
  float clouds = smoothstep(0.32, 0.78, 0.55 * n1 + 0.45 * n2);
  float lane = exp(-pow((s - 0.015 + (n2 - 0.5) * 0.07) * 24.0, 2.0)) * smoothstep(0.35, 0.65, n1);
  float I = (core * (0.08 + 1.2 * clouds * clouds) + 0.05 * wide * n1 + 0.7 * bulge * (0.3 + clouds)) * (1.0 - 0.85 * lane);
  vec3 warm = vec3(1.0, 0.83, 0.62), cool = vec3(0.72, 0.82, 1.0);
  vec3 col = mix(warm, cool, smoothstep(0.45, 0.8, n2) * (1.0 - bulge) * 0.7);
  return col * I;
}

vec3 sky(vec3 d, float fp, float pix, float gobs) {
  float face; vec2 uv;
  cubeUV(d, face, uv);
  float sig2 = pix * pix * 0.3;   // intrinsic star PSF: σ ≈ 0.55 px
  vec3 c = galaxyBand(d, fp) * uBandGain;
  c += starLayer(d, face, uv, 15.0, 1.0, 0.75, 14.0, 3.0, sig2, fp, gobs);
  c += starLayer(d, face, uv, 48.0, 2.0, 0.85, 2.2, 3.0, sig2, fp, gobs);
  c += starLayer(d, face, uv, 130.0, 3.0, 0.55, 0.7, 2.0, sig2, fp, gobs);
  return c * uStarGain * gobs * gobs * gobs * gobs;
}

// ── the disk ─────────────────────────────────────────────────────────────────
// one flow phase of the disk's texture. th: co-moving azimuth, lr = ln r,
// fr/ft: pixel footprint (radial, tangential) relative to r.
// x: clumps (≈2.5:1, sheared into arcs); y: fine streaks (≈8:1, like grooves).
vec2 diskLayer(float th, float lr, float seed, float fr, float ft) {
  vec3 o = hash33(vec3(seed, seed * 1.7, 3.1)) * 8.0;
  float c = cos(th), s = sin(th);
  vec3 qc = vec3(c * 2.5 + lr * 1.7, s * 2.5 - lr * 1.1, lr * 10.0) + o;
  vec3 qs = vec3(c * 2.6 + lr * 4.1, s * 2.6 + lr * 2.3, lr * 21.0) + o.zxy;
  float cl = fbmL(qc, max(10.0 * fr, 2.5 * ft), HQ == 1 ? 4 : 3);
  float st = fbmL(qs, max(21.0 * fr, 2.6 * ft), DOCT);
  return vec2(cl, st);
}

// returns emitted radiance (already × alpha), alpha = coverage/opacity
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
  vec2 na = diskLayer(ph - Om * fa * TCYC, lr, floor(cyc), fr, ft);
  vec2 nb = diskLayer(ph - Om * fb * TCYC, lr, floor(cyc + 0.5) + 0.5, fr, ft);
  vec2 n = 0.5 + (wa * (na - 0.5) + wb * (nb - 0.5)) / sqrt(wa * wa + wb * wb);
  float cl = smoothstep(0.26, 0.76, n.x);
  float st = smoothstep(0.28, 0.74, n.y);
  float rg = 1.0 - abs(2.0 * n.y - 1.0); rg *= rg * rg;       // crisp filaments
  float dens = (0.22 + 1.35 * cl * cl) * (0.26 + 1.1 * st + 0.8 * rg);
  // Novikov–Thorne temperature (normalised to 1 at its peak, r = 49/36 r_isco)
  float x = sqrt(uRin / r);
  float f = pow(r, -0.75) * pow(max(1.0 - x, 0.0), 0.25) / uFpeak;
  float T = uTpeak * f * (0.86 + 0.26 * cl);
  float I = uDiskGain * f * f * f * f * pow(g, uBeamPow) * dens;
  float aIn = smoothstep(uRin, uRin + 0.6, r);
  float aOut = 1.0 - smoothstep(uRout * 0.55, uRout, r);
  alpha = aIn * clamp(aOut * (0.35 + 0.75 * dens) + 0.55 * (1.0 - smoothstep(9.0, 17.0, r)), 0.0, 1.0);
  return blackbody(T * g) * I * alpha;
}

// ── haze: optically thin corona hugging the disk, integrated analytically ────
float erfA(float x) {   // |error| < 1.3e-4
  float x2 = x * x;
  return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + 0.147 * x2) / (1.0 + 0.147 * x2)));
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
  vec3 pPrev = e1 * r0;
  float hI = 0.0, hG = 0.0;                        // haze: intensity, intensity-weighted T_obs
  bool done = false;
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
    float ru = 1.0 / max(S.x, 1e-5);
    vec3 pNew = (cos(phi) * e1 + sin(phi) * e2) * ru;
    // haze segment pPrev → pNew
    if (uHazeGain > 0.0 && (S.x > 1.0 / RHAZE || u > 1.0 / RHAZE)) {
      vec3 pm = 0.5 * (pPrev + pNew);
      float rm = length(pm);
      if (rm > 6.0 && rm < RHAZE) {
        float H = 0.045 * rm + 0.12;
        float y0 = pPrev.y / H, y1 = pNew.y / H, dy = y1 - y0;
        float G = abs(dy) > 1e-3 ? 1.2533141 * (erfA(y1 * 0.7071068) - erfA(y0 * 0.7071068)) / dy
                                 : exp(-0.125 * (y0 + y1) * (y0 + y1));
        if (G > 1e-5) {
          float L = length(pNew - pPrev);
          float rho = smoothstep(6.0, 9.5, rm) * pow(rm / 8.0, -2.0) * (1.0 - smoothstep(24.0, RHAZE, rm));
          float Om = pow(rm, -1.5);
          float gH = sqrt(max(1.0 - 3.0 / rm, 0.05)) / (1.0 + Om * lzO) * gobs;
          float xh = sqrt(uRin / max(rm, uRin));
          float fT = pow(rm, -0.75) * pow(max(1.0 - xh, 0.02), 0.25) / uFpeak;
          float dI = Tr * rho * L * G * pow(gH, uBeamPow);
          hI += dI; hG += dI * gH * max(fT, 0.3) * 0.85;
        }
      }
    }
    pPrev = pNew;
    if (S.x > 0.5) { done = true; break; }              // through the horizon
    if (cr) {
      if (ru > uRin && ru < uRout) {
        float r2 = 1.0 / max(S.z, 1e-4);
        float fpR = abs(r2 - ru);
        if (!(fpR < 60.0)) fpR = 60.0;
        float fpT = ru * abs(sin(phi)) * dth + 0.02 * fpR;
        float Om = pow(ru, -1.5);
        float g = sqrt(1.0 - 3.0 / ru) / (1.0 + Om * lzO) * gobs;
        float a;
        vec3 em = diskEmit(pNew, ru, g, fpR, fpT, a);
        Lo += Tr * em;
        Tr *= 1.0 - a;
        if (Tr < 0.004) { Tr = 0.0; done = true; break; }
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
        done = true; break;
      }
    }
  }
  if (hI > 0.0) Lo += blackbody(uTpeak * hG / hI) * hI * uHazeGain;
}

void main() {
  vec3 rdC = normalize(vDir);
  vec3 dX = dFdx(vDir), dY = dFdy(vDir);
  float pix = max(length(dFdx(rdC)), length(dFdy(rdC)));
  vec3 ro = uCamPos / uM;
  float r0 = max(length(ro), 2.3);
  vec3 e1 = normalize(ro + vec3(0.0, 1e-7, 0.0));
  float lapse0 = sqrt(1.0 - 2.0 / r0);
  float gobs = 1.0 / lapse0;
  // centre-ray impact parameter → supersample only the photon-ring band
  float nrC = dot(rdC, e1);
  float bC = r0 * sqrt(max(1.0 - nrC * nrC, 0.0)) / lapse0;
  float fwb = fwidth(bC);
  int n = 1;
#if SSAA
  if (nrC < 0.0 && abs(bC - BC) < 4.0 * fwb + 4e-3) n = 4;
#endif
  vec3 Ls[4]; vec3 Es[4]; float Ts[4];
  for (int s = 0; s < 4; s++) {
    if (s >= n) break;
    vec2 o = n == 1 ? vec2(0.0) : (s == 0 ? vec2(-0.125, -0.375) : s == 1 ? vec2(0.375, -0.125) : s == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125));
    vec3 rd = normalize(vDir + o.x * dX + o.y * dY);
    trace(rd, e1, r0, lapse0, gobs, pix, Ls[s], Ts[s], Es[s]);
  }
  vec3 e0 = Es[0];
  float fp = max(length(dFdx(e0)), length(dFdy(e0)));
  fp = clamp(fp, pix, 2.0);
  vec3 col = vec3(0.0);
  for (int s = 0; s < 4; s++) {
    if (s >= n) break;
    vec3 c = Ls[s];
    if (Ts[s] > 0.003 && dot(Es[s], Es[s]) > 0.5) c += Ts[s] * sky(Es[s], fp, pix, gobs);
    col += c;
  }
  col /= float(n);
  if (!(col.r >= 0.0 && col.g >= 0.0 && col.b >= 0.0)) col = vec3(0.0);
  oColor = vec4(min(col, vec3(60000.0)), 1.0);
}
`;
}
