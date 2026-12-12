// ── EMPYREAN · shared GLSL ──────────────────────────────────────────────────
precision highp float;
precision highp sampler3D;
#define PI  3.14159265359
#define TAU 6.28318530718
uniform vec2  uRes;
uniform float uTime;      // film time (s)
uniform float uT;         // scene-local time (s)
uniform vec3  uCamPos;
uniform mat3  uCamRot;    // columns: right, up, back
uniform float uFov;       // tan(fov/2)
uniform sampler3D uNoise;
uniform vec4  uP0, uP1, uP2, uP3;   // scene parameters from the director
uniform vec4  uAud;       // kick, snare, bell, heart envelopes
uniform vec4  uAud2;      // rms, low, high, words
uniform float uSeed;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

float sat(float x) { return clamp(x, 0.0, 1.0); }
vec3  sat(vec3 x)  { return clamp(x, 0.0, 1.0); }
mat2  rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2  hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
vec3  hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 p) { return texture(uNoise, p * (1.0 / 64.0)).r; }
vec4  noise4(vec3 p) { return texture(uNoise, p * (1.0 / 64.0)); }
float fbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; }
  return s;
}
float fbm3(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * noise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; }
  return s;
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// interleaved gradient noise: a stable per-pixel jitter
float ign(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }
vec3 camRay(vec2 frag) {
  vec2 uv = (2.0 * frag - uRes) / uRes.y;
  return normalize(uCamRot * vec3(uv * uFov, -1.0));
}
// blackbody-ish palette for fire & gold
vec3 fire(float t) {
  t = sat(t);
  return vec3(1.6, 0.62, 0.18) * t * t + vec3(0.0, 0.25, 0.32) * t * t * t * t * 2.0 + vec3(0.25, 0.04, 0.0) * t;
}
// thin-film iridescence (soap/oil): thickness → rgb
vec3 thinFilm(float d) {
  vec3 w = vec3(650.0, 532.0, 450.0);
  return 0.5 + 0.5 * cos(TAU * (2.0 * 1.33 * d) / w * 1.0 + vec3(0.0, 0.6, 1.2));
}
void writeOut(vec3 col, float depth) { oColor = vec4(col, 1.0); oDepth = vec4(depth, 0.0, 0.0, 1.0); }
