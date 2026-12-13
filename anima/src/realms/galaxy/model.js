// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · galaxy · the model shared by every shader and by the CPU.
//
//  Conventions: centre at the origin, disk in the XZ plane, rotation counter-
//  clockwise seen from +Y. Angles live in "q-space" q = (x, −z), where a
//  positive angle is counter-clockwise seen from +Y; world = (q.x, y, −q.y).
//
//  Physics: flat rotation curve v(r) = V0·r/√(r²+Rc²) (solid body inside Rc),
//  so Ω(r) = V0/√(r²+Rc²). Two trailing logarithmic arms (pitch 13°) start at the
//  bar ends; arms + bar are one density-wave pattern turning rigidly at Ω_p
//  (corotation beyond the disk edge), while every star orbits at its own Ω(r)
//  and so streams through the arms. Young clusters are born at the shock on
//  the arms' inner edge (where the dust lanes are) and drift downstream as they age.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

export const DEG = Math.PI / 180;
export const G = {
  R: 1200,          // visible disk radius
  EXT: 1500,        // half-size of the baked disk map (pattern frame)
  RD: 300,          // old-disk exponential scale length
  H_OLD: 8.0,       // thin-disk sech² scale height (old stars)
  H_THICK: 24.0,    // thick disk
  H_YOUNG: 5.0, H_HII: 4.0, H_DUST: 4.5,
  H_REF: 6.0,       // reference profile used to place march steps
  HS: 72,           // half-height of the marched slab
  RMAX: 1480,       // radius of the marched cylinder
  V0: 8.0,          // flat rotation speed (units / s)
  RC: 110,          // rotation-curve core radius
  RCR: 1350,        // corotation radius of the spiral pattern
  PITCH: 16 * DEG,
  R0: 190,          // arms start at the bar ends
  RBAR: 175,        // bar half-length
  NR: 34,           // nuclear ring radius
  PHI0: 0.6,        // pattern orientation at t = 0
  KLIFE: 0.32,      // a young cluster drifts KLIFE·π (pattern frame) over its life
};
G.COT = 1 / Math.tan(G.PITCH);
G.SINP = Math.sin(G.PITCH);
G.OMP = G.V0 / Math.hypot(G.RCR, G.RC);   // pattern speed (rad / s)

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const omega = (r) => G.V0 / Math.hypot(r, G.RC);
export const wob = (l, k) => 0.11 * Math.sin(2.3 * l + 1.1 + 2.1 * k) + 0.05 * Math.sin(5.3 * l + 0.4 + 1.7 * k) + 0.025 * Math.sin(11.1 * l + 2.0 * k);
export const armAngle = (r, k) => { const l = Math.log(Math.max(r, 1) / G.R0); return G.PHI0 + k * Math.PI - G.COT * l + wob(l, k); };
export const lifeP = (r) => Math.min(900, Math.max(60, G.KLIFE * Math.PI / Math.max(omega(r) - G.OMP, 1e-4)));
export const patAngle = (t) => G.OMP * t;
export const armEnv = (r) => smooth(G.R0 * 0.8, G.R0 * 1.45, r) * (1 - smooth(1000, 1420, r));
export const polarToWorld = (r, phi, y = 0, out = new THREE.Vector3()) => out.set(r * Math.cos(phi), y, -r * Math.sin(phi));

const f = (x) => { const s = Number(x).toPrecision(9); return /[.e]/.test(s) ? s : s + '.0'; };

export const MODEL_GLSL = /* glsl */ `
const float R0A = ${f(G.R0)};
const float COTP = ${f(G.COT)};
const float SINP = ${f(G.SINP)};
const float PHI0 = ${f(G.PHI0)};
const float V0 = ${f(G.V0)};
const float RCORE = ${f(G.RC)};
const float OMP = ${f(G.OMP)};
const float KLIFE = ${f(G.KLIFE)};
const float RDISK = ${f(G.RD)};
const float RBAR = ${f(G.RBAR)};
const float NRING = ${f(G.NR)};
const float H_OLD = ${f(G.H_OLD)};
const float H_THICK = ${f(G.H_THICK)};
const float H_YOUNG = ${f(G.H_YOUNG)};
const float H_HII = ${f(G.H_HII)};
const float H_DUST = ${f(G.H_DUST)};
const float H_REF = ${f(G.H_REF)};
const float HSLAB = ${f(G.HS)};
const float RMAXC = ${f(G.RMAX)};
float omegaR(float r) { return V0 / sqrt(r * r + RCORE * RCORE); }
float wob(float l, float k) { return 0.11 * sin(2.3 * l + 1.1 + 2.1 * k) + 0.05 * sin(5.3 * l + 0.4 + 1.7 * k) + 0.025 * sin(11.1 * l + 2.0 * k); }
float armAngle(float r, float k) { float l = log(max(r, 1.0) / R0A); return PHI0 + k * 3.14159265 - COTP * l + wob(l, k); }
float wrapPi(float a) { return a - 6.28318531 * floor((a + 3.14159265) / 6.28318531); }
float lifeP(float r) { return clamp(KLIFE * 3.14159265 / max(omegaR(r) - OMP, 1e-4), 60.0, 900.0); }
vec2 rot2(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
`;

// Sampling the baked map (pattern frame) and the dust column between two points.
// Needs MODEL_GLSL first and the uniforms declared here.
export const MAP_GLSL = /* glsl */ `
uniform sampler2D uMap;
uniform float uExt, uPat, uTexel, uKappa;
uniform vec3 uRedden;
vec4 mapAt(vec2 xz, float lod) {
  vec2 qp = rot2(vec2(xz.x, -xz.y), -uPat);
  vec2 uv = qp / (2.0 * uExt) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return textureLod(uMap, uv, lod);
}
// ∫ over a ray segment of a normalised sech² profile (scale h): exact for a straight segment
float vint(float ya, float yb, float dt, float h) {
  float dy = yb - ya;
  if (abs(dy) < 1e-3 * h) { float c = 1.0 / cosh(clamp(0.5 * (ya + yb) / h, -30.0, 30.0)); return 0.5 / h * c * c * dt; }
  return 0.5 * (tanh(yb / h) - tanh(ya / h)) / dy * dt;
}
// transmittance through the dust layer from a to b (5 analytic segments, mip-filtered map)
vec3 dustTrans(vec3 a, vec3 b) {
  vec3 d = b - a; float len = length(d);
  float s0 = 0.0, s1 = 1.0, HD = 6.0 * H_DUST;
  if (abs(d.y) > 1e-6) { float sa = (-HD - a.y) / d.y, sb = (HD - a.y) / d.y; s0 = max(s0, min(sa, sb)); s1 = min(s1, max(sa, sb)); }
  else if (abs(a.y) > HD) return vec3(1.0);
  if (s1 <= s0 || len < 1e-4) return vec3(1.0);
  float tau = 0.0;
  float segL = (s1 - s0) * len * 0.2;
  float lod = log2(max(0.5 * segL * length(d.xz) / len / uTexel, 1.0));
  for (int i = 0; i < 5; i++) {
    float sa = s0 + (s1 - s0) * float(i) * 0.2, sb = s0 + (s1 - s0) * float(i + 1) * 0.2;
    vec3 pm = a + d * (0.5 * (sa + sb));
    tau += mapAt(pm.xz, lod).a * vint(a.y + d.y * sa, a.y + d.y * sb, (sb - sa) * len, H_DUST);
  }
  return exp(-uKappa * tau * uRedden);
}
`;
