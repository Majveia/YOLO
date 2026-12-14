// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · post-processing shaders (GLSL ES 3.0, RawShaderMaterial)
//  Ported from EMPYREAN: Karis 13-tap downsample, tent upsample bloom,
//  anamorphic streak, radial CA, ACES, grade, grain outside the blacks.
// ─────────────────────────────────────────────────────────────────────────────
export const VS_FULL = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const FS_DOWN = /* glsl */ `
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform int uFirst;
in vec2 vUv;
out vec4 o;
vec3 s(vec2 uv) { return texture(uSrc, uv).rgb; }
float w(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main() {
  vec2 t = uTexel, uv = vUv;
  vec3 a = s(uv + t * vec2(-2.0, 2.0)), b = s(uv + t * vec2(0.0, 2.0)), c = s(uv + t * vec2(2.0, 2.0));
  vec3 d = s(uv + t * vec2(-2.0, 0.0)), e = s(uv), f = s(uv + t * vec2(2.0, 0.0));
  vec3 g = s(uv + t * vec2(-2.0, -2.0)), h = s(uv + t * vec2(0.0, -2.0)), i = s(uv + t * vec2(2.0, -2.0));
  vec3 j = s(uv + t * vec2(-1.0, 1.0)), k = s(uv + t * vec2(1.0, 1.0)), l = s(uv + t * vec2(-1.0, -1.0)), m = s(uv + t * vec2(1.0, -1.0));
  vec3 r;
  if (uFirst == 1) {
    vec3 g0 = (j + k + l + m) * 0.25, g1 = (a + b + d + e) * 0.25, g2 = (b + c + e + f) * 0.25, g3 = (d + e + g + h) * 0.25, g4 = (e + f + h + i) * 0.25;
    float w0 = w(g0) * 0.5, w1 = w(g1) * 0.125, w2 = w(g2) * 0.125, w3 = w(g3) * 0.125, w4 = w(g4) * 0.125;
    r = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
  } else {
    r = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  o = vec4(max(r, 0.0), 1.0);
}`;

export const FS_UP = /* glsl */ `
precision highp float;
uniform sampler2D uSrc;   // coarser level (accumulated)
uniform sampler2D uCur;   // this level's downsample
uniform vec2 uTexel;      // texel of uSrc
uniform float uMix;
in vec2 vUv;
out vec4 o;
vec3 s(vec2 uv) { return texture(uSrc, uv).rgb; }
void main() {
  vec2 t = uTexel, uv = vUv;
  vec3 up = (s(uv + vec2(-t.x, t.y)) + 2.0 * s(uv + vec2(0.0, t.y)) + s(uv + t)
          + 2.0 * s(uv + vec2(-t.x, 0.0)) + 4.0 * s(uv) + 2.0 * s(uv + vec2(t.x, 0.0))
          + s(uv - t) + 2.0 * s(uv + vec2(0.0, -t.y)) + s(uv + vec2(t.x, -t.y))) / 16.0;
  o = vec4(mix(texture(uCur, uv).rgb, up, uMix), 1.0);
}`;

export const FS_STREAK = /* glsl */ `
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uStep;
uniform float uThresh;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int i = -6; i <= 6; i++) {
    float x = float(i);
    float wgt = exp(-abs(x) * 0.42);
    vec3 c = texture(uSrc, vUv + vec2(x * uStep * uTexel.x, 0.0)).rgb;
    if (uThresh > 0.0) c = max(c - uThresh, 0.0);
    acc += c * wgt; ws += wgt;
  }
  o = vec4(acc / ws, 1.0);
}`;

export const FS_COMP = /* glsl */ `
precision highp float;
uniform sampler2D uHdr, uBloom, uStreak;
uniform vec2 uRes, uHdrTexel;
uniform float uTime, uExposure, uBloomAmt, uMist, uStreakAmt, uCA, uGrain, uVignette, uLetter, uFade, uFlash;
uniform vec3 uLift, uGain, uTint, uStreakTint, uFlashTint;
uniform float uSat, uContrast, uSharp, uWarp;
uniform vec2 uSmear, uWarpCenter;
in vec2 vUv;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 hdrAt(vec2 uv, vec2 off) {
  vec3 c;
  c.r = texture(uHdr, uv - off).r;
  c.g = texture(uHdr, uv).g;
  c.b = texture(uHdr, uv + off).b;
  return c;
}
void main() {
  vec2 uv = vUv;
  vec2 d = uv - 0.5;
  float ar = uRes.x / uRes.y;
  vec2 off = d * uCA * dot(d, d) * 0.012;
  vec3 c;
  if (uWarp > 0.001) {
    // zoom blur toward the warp centre: starlight stretches into lines
    vec2 dir = uv - uWarpCenter;
    c = vec3(0.0); float ws = 0.0;
    float jit = hash12(uv * uRes + fract(uTime * 13.7) * 91.0);
    for (int i = 0; i < 14; i++) {
      float f = (float(i) + jit) / 14.0;
      float wgt = 1.0 - f * 0.65;
      c += hdrAt(uv - dir * f * uWarp * 0.22, off) * wgt; ws += wgt;
    }
    c /= ws;
  } else if (dot(uSmear, uSmear) > 1e-8) {
    c = vec3(0.0);
    for (int i = 0; i < 10; i++) { float f = float(i) / 9.0 - 0.5; c += hdrAt(uv + uSmear * f, off); }
    c *= 0.1;
  } else c = hdrAt(uv, off);
  if (uSharp > 0.0) {
    vec3 nb = texture(uHdr, uv + vec2(uHdrTexel.x, 0.0)).rgb + texture(uHdr, uv - vec2(uHdrTexel.x, 0.0)).rgb
            + texture(uHdr, uv + vec2(0.0, uHdrTexel.y)).rgb + texture(uHdr, uv - vec2(0.0, uHdrTexel.y)).rgb;
    vec3 lo = min(c, nb * 0.25);
    c = max(c + (c - nb * 0.25) * uSharp, lo * 0.5);
  }
  vec3 bl = texture(uBloom, uv).rgb;
  c = mix(c, bl, uBloomAmt);
  c += bl * uMist;
  c += texture(uStreak, uv).rgb * uStreakAmt * uStreakTint;
  c *= uExposure * uTint;
  c = c * (1.0 + uFlash * 2.5) + uFlash * uFlash * 0.35 * uFlashTint;
  c = aces(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c = (c - 0.5) * uContrast + 0.5;
  c = c * uGain + uLift * (1.0 - c);
  c = clamp(c, 0.0, 1.0);
  float v = smoothstep(1.25, 0.25, length(d * vec2(ar, 1.0) / sqrt(ar * ar * 0.25 + 0.25) * 0.72));
  c *= mix(1.0, v, uVignette);
  float g = hash12(uv * uRes + fract(uTime * 23.17) * 311.0) - 0.5;
  c += g * uGrain * smoothstep(0.0, 0.08, l) * (0.4 + 1.2 * sqrt(max(l * (1.0 - l), 0.0)));
  c *= 1.0 - uFade;
  float yb = min(uv.y, 1.0 - uv.y);
  c *= smoothstep(uLetter - 0.0015, uLetter + 0.0015, yb);
  c = srgb(clamp(c, 0.0, 1.0));
  c += (hash12(uv * uRes * 1.37 + 17.0) - 0.5) / 255.0;
  o = vec4(c, 1.0);
}`;
