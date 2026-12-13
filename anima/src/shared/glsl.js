// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · shared GLSL (ES 3.0). Concatenate into ShaderMaterial sources.
//  NOISE expects `uniform highp sampler3D uNoise;` (app.noise3D, 64³, RGBA,
//  tileable, wrap=repeat). Lattice features are ~1 unit in noise space.
// ─────────────────────────────────────────────────────────────────────────────
export const HASH = /* glsl */ `
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3) { p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec3 hash33(vec3 p3) { p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
// interleaved gradient noise: per-pixel jitter for ray marchers
float ign(vec2 f) { return fract(52.9829189 * fract(dot(f, vec2(0.06711056, 0.00583715)))); }
`;

export const NOISE = /* glsl */ `
uniform highp sampler3D uNoise;
vec4 noise4(vec3 p) { return texture(uNoise, p * (1.0 / 8.0)); }
float noise(vec3 p) { return texture(uNoise, p * (1.0 / 8.0)).x; }
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s / 0.96875; }
float fbm3(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s / 0.875; }
// ridged multifractal (filaments, lightning, nebular ridges)
float ridged(vec3 p) { float a = 0.5, s = 0.0, w = 1.0; for (int i = 0; i < 5; i++) { float n = 1.0 - abs(noise(p) * 2.0 - 1.0); n *= n * w; w = clamp(n * 2.0, 0.0, 1.0); s += a * n; p = p * 2.07 + vec3(3.1, 1.3, 7.7); a *= 0.5; } return s; }
`;

// Planckian locus (Kim et al. 2002) → CIE xy → linear sRGB, normalised to max = 1.
// Accurate star colours: hot stars are pale blue-white, cool stars orange, never saturated primaries.
export const BLACKBODY = /* glsl */ `
vec3 blackbody(float T) {
  T = clamp(T, 1667.0, 25000.0);
  float t = 1.0 / T, t2 = t * t, t3 = t2 * t;
  float x = T < 4000.0 ? (-0.2661239e9 * t3 - 0.2343589e6 * t2 + 0.8776956e3 * t + 0.179910)
                       : (-3.0258469e9 * t3 + 2.1070379e6 * t2 + 0.2226347e3 * t + 0.240390);
  float x2 = x * x, x3 = x2 * x;
  float y = T < 2222.0 ? (-1.1063814 * x3 - 1.34811020 * x2 + 2.18555832 * x - 0.20219683)
          : T < 4000.0 ? (-0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867)
                       : ( 3.0817580 * x3 - 5.87338670 * x2 + 3.75112997 * x - 0.37001483);
  vec3 XYZ = vec3(x / y, 1.0, (1.0 - x - y) / y);
  vec3 c = mat3(3.2406, -0.9689, 0.0557, -1.5372, 1.8758, -0.2040, -0.4986, 0.0415, 1.0570) * XYZ;
  c = max(c, 0.0);
  return c / max(max(c.r, c.g), max(c.b, 1e-4));
}
`;

export const COMMON = /* glsl */ `
#ifndef PI
#define PI 3.14159265359
#endif
#ifndef TAU
#define TAU 6.28318530718
#endif
float sat(float x) { return clamp(x, 0.0, 1.0); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
// thin-film interference (soap / oil sheen), d in ~[0,1]
vec3 thinFilm(float d) { return 0.5 + 0.5 * cos(TAU * (d * vec3(1.0, 1.08, 1.17) + vec3(0.0, 0.33, 0.67))); }
`;

// JS twin of blackbody() for CPU-side colours
export function blackbodyRGB(T) {
  T = Math.min(25000, Math.max(1667, T));
  const t = 1 / T, t2 = t * t, t3 = t2 * t;
  const x = T < 4000 ? (-0.2661239e9 * t3 - 0.2343589e6 * t2 + 0.8776956e3 * t + 0.179910) : (-3.0258469e9 * t3 + 2.1070379e6 * t2 + 0.2226347e3 * t + 0.240390);
  const x2 = x * x, x3 = x2 * x;
  const y = T < 2222 ? (-1.1063814 * x3 - 1.3481102 * x2 + 2.18555832 * x - 0.20219683) : T < 4000 ? (-0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867) : (3.081758 * x3 - 5.8733867 * x2 + 3.75112997 * x - 0.37001483);
  const X = x / y, Y = 1, Z = (1 - x - y) / y;
  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z, g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z, b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  r = Math.max(r, 0); g = Math.max(g, 0); b = Math.max(b, 0);
  const m = Math.max(r, g, b, 1e-4);
  return [r / m, g / m, b / m];
}
