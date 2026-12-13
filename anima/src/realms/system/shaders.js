// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · system realm shaders (GLSL ES 3.0 fragments / vertices)
// ─────────────────────────────────────────────────────────────────────────────
import { HASH, NOISE, COMMON, BLACKBODY } from '../../shared/glsl.js';

export const LIB = /* glsl */ `
precision highp float;
precision highp int;
${HASH}
${NOISE}
${COMMON}
${BLACKBODY}
uniform float uTime;
uniform vec3 uSunPos;
// irradiance: gently compressed inverse-square so the outer worlds are still lit
float sunE(vec3 p) { return 2.8 * pow(3400.0 / max(length(p - uSunPos), 600.0), 0.55); }
// soft sphere occluder (s.xyz centre, s.w radius): penumbra grows with distance
float sphShadow(vec3 p, vec3 L, vec4 s) {
  if (s.w <= 0.0) return 1.0;
  vec3 oc = s.xyz - p; float tc = dot(oc, L);
  if (tc <= 0.0) return 1.0;
  float d = length(oc - L * tc);
  float w = tc * 0.045 + 0.4;
  return smoothstep(s.w - w, s.w + w * 0.6, d);
}
vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
// screen-space bump: perturb N by the gradient of scalar h (world units scaled by k)
vec3 bumpN(vec3 N, vec3 wp, float h, float k) {
  vec3 dpx = dFdx(wp), dpy = dFdy(wp);
  float hx = dFdx(h), hy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det) * (hx * r1 + hy * r2);
  return normalize(abs(det) * N - k * g);
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
`;

export const VS_PLANET = /* glsl */ `
out vec3 vObj; out vec3 vWP; out vec3 vN; out vec3 vC;
void main() {
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWP = w.xyz; vC = modelMatrix[3].xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FIN = /* glsl */ `${LIB}
layout(location = 0) out vec4 oColor; in vec3 vObj; in vec3 vWP; in vec3 vN; in vec3 vC;`;

// ───────────────────────────── the living world ─────────────────────────────
const CLOUD = /* glsl */ `
uniform float uCloudAng;
float cloudDen(vec3 c) {
  c = rotY(c, -uCloudAng);
  vec3 wp = noise4(c * 1.7 + vec3(0.0, uTime * 0.003, 0.0)).xyz - 0.5;
  vec3 w = c * 3.0 + 0.9 * wp;
  float base = fbm(w * 1.5 + vec3(uTime * 0.002, 0.0, 0.0));
  float cum = fbm3(c * 15.0 + wp * 2.5);
  float lat = abs(c.y);
  float cir = fbm3(vec3(c.x * 5.0, c.y * 42.0 + wp.x * 4.0, c.z * 5.0));
  float m = base * 0.78 + (cum - 0.5) * 0.3;
  float d = smoothstep(0.54, 0.68, m) * (0.5 + 0.5 * cum);
  d = max(d, smoothstep(0.6, 0.8, cir) * 0.5 * smoothstep(0.4, 0.6, base));
  // cyclones
  for (int i = 0; i < 2; i++) {
    vec3 C = i == 0 ? normalize(vec3(0.6, 0.45, 0.66)) : normalize(vec3(-0.5, -0.5, 0.7));
    vec3 T1 = normalize(cross(C, vec3(0.0, 1.0, 0.0))), T2 = cross(C, T1);
    vec3 q = c - C * dot(c, C); float r = length(q);
    if (r < 0.34) {
      float th = atan(dot(q, T1), dot(q, T2));
      float sp = 0.5 + 0.5 * sin(th * 2.0 - log(r + 0.02) * 5.5 + 0.6 * wp.x * 6.0);
      float dd = smoothstep(0.34, 0.05, r) * smoothstep(0.3, 0.62, sp) * (1.0 - smoothstep(0.03, 0.0, r) * 0.9);
      d = max(d, dd * 0.95);
    }
  }
  return d * (1.0 - 0.4 * smoothstep(0.85, 1.0, lat));
}`;

export const FS_LIVING = /* glsl */ `${FIN}
${CLOUD}
uniform mat3 uInvTilt; uniform float uSpin; uniform vec4 uOcc[2];
const float SEA = 0.525;
float landH(vec3 n) {
  float h = fbm(n * 1.55 + vec3(3.1, 1.2, 7.7));
  h += 0.22 * (fbm3(n * 4.7 + 4.0) - 0.5);
  return h;
}
void main() {
  vec3 n = normalize(vObj), N = normalize(vN), L = normalize(uSunPos - vWP), V = normalize(cameraPosition - vWP);
  float E = sunE(vWP);
  float h = landH(n), lat = abs(n.y);
  float fw = max(fwidth(h), 0.0015);
  float land = smoothstep(-fw, fw, h - SEA);
  // biomes
  float mnt = max(h - SEA, 0.0);
  float temp = 1.0 - pow(lat, 1.5) * 1.3 - mnt * 1.5 + (fbm3(n * 3.0 + 9.0) - 0.5) * 0.3;
  float moist = fbm3(n * 2.6 + vec3(11.0, 3.0, 5.0)) + 0.1 * (fbm3(n * 9.0) - 0.5);
  float det = 0.75 + 0.5 * noise(n * 70.0);
  vec3 desert = mix(vec3(0.34, 0.2, 0.085), vec3(0.5, 0.34, 0.16), noise(n * 22.0));
  vec3 forest = vec3(0.016, 0.052, 0.016) * (0.7 + 0.6 * noise(n * 45.0));
  vec3 grass = vec3(0.075, 0.11, 0.03);
  vec3 col = mix(desert, mix(grass, forest, smoothstep(0.46, 0.7, moist)), smoothstep(0.34, 0.56, moist));
  col = mix(col, vec3(0.1, 0.1, 0.075), smoothstep(0.34, 0.15, temp));
  col = mix(col, vec3(0.09, 0.075, 0.065), smoothstep(0.12, 0.26, mnt));
  col *= det;
  float snow = smoothstep(0.1, 0.0, temp) ;
  col = mix(col, vec3(0.8, 0.86, 0.92), snow);
  // ocean
  float dep = clamp((SEA - h) / 0.1, 0.0, 1.0);
  vec3 sea = mix(vec3(0.012, 0.12, 0.15), vec3(0.002, 0.012, 0.045), smoothstep(0.0, 0.7, dep));
  float ice = smoothstep(0.83, 0.9, lat + 0.07 * (fbm3(n * 8.0) - 0.5));
  // bump
  vec3 Nb = bumpN(N, vWP, h * land, 14.0 * (1.0 - smoothstep(0.0, 1.0, 0.0)));
  Nb = normalize(mix(N, Nb, land * (1.0 - snow * 0.5)));
  float footp = length(fwidth(n)) * 120.0;
  vec3 wv = (noise4(n * 90.0 + vec3(uTime * 0.05, 0.0, 0.0)).xyz - 0.5) + 0.5 * (noise4(n * 260.0 - vec3(0.0, uTime * 0.07, 0.0)).xyz - 0.5);
  vec3 Nw = normalize(N + wv * 0.10 * (1.0 - smoothstep(0.4, 1.4, footp)) + (wv * 0.03));
  // cloud shadow (shifted toward the sun, exaggerated height)
  float mu = dot(N, L);
  vec3 q = vWP + L * (2.9 * 1.25) / max(mu, 0.12);
  vec3 qd = normalize(uInvTilt * (q - vC));
  float cs = cloudDen(qd);
  float shade = (1.0 - 0.72 * cs) * sphShadow(vWP, L, uOcc[0]);
  shade *= mix(1.0, 0.0, smoothstep(0.0, -0.05, mu));
  // lighting
  float dif = max(dot(Nb, L), 0.0);
  vec3 Hh = normalize(L + V);
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(Nw, V), 0.0), 5.0);
  float nh = max(dot(Nw, Hh), 0.0);
  float spec = pow(nh, 1600.0) * (1600.0 + 8.0) / (8.0 * PI) * 0.55 + pow(nh, 160.0) * 0.12;
  float difO = max(dot(N, L), 0.0);
  vec3 oceanC = sea * difO * E * 1.0 + spec * (0.04 + 0.6 * F) * E * 7.0 * (1.0 - ice) * sphShadow(vWP, L, uOcc[0]) + F * vec3(0.05, 0.12, 0.28) * E * 0.35 * smoothstep(-0.1, 0.5, mu);
  float river = (1.0 - smoothstep(0.0, 0.012, abs(noise(n * 26.0 + 3.0) - 0.5))) * smoothstep(0.012, 0.05, mnt) * step(0.28, moist) * (1.0 - snow);
  col = mix(col, vec3(0.015, 0.06, 0.09), river * 0.85);
  col = mix(col, col * vec3(0.7, 1.2, 0.7), smoothstep(0.0, 0.05, river * 0.0 + (1.0 - smoothstep(0.0, 0.05, abs(noise(n * 26.0 + 3.0) - 0.5))) * 0.4));
  vec3 landC = col * dif * E;
  vec3 iceC = vec3(0.75, 0.82, 0.9) * difO * E;
  vec3 rad = mix(oceanC, landC, land);
  rad = mix(rad, mix(iceC, landC, land * 0.0) * 0.9 + 0.0, ice);
  rad *= shade;
  float band = smoothstep(-0.12, 0.0, mu) * (1.0 - smoothstep(0.0, 0.22, mu));
  rad += vec3(1.0, 0.36, 0.1) * E * 0.16 * band * (0.25 + 0.75 * land) * (1.0 - ice * 0.3) * shade;
  // night side: city lights along coasts and rivers
  float nightF = 1.0 - smoothstep(-0.06, 0.16, mu);
  if (nightF > 0.01 && land > 0.01) {
    float coast = 1.0 - smoothstep(0.015, 0.2, h - SEA);
    float pop = smoothstep(0.5, 0.74, fbm3(n * 4.0 + vec3(8.0, 2.0, 6.0)) + 0.18 * coast);
    pop *= smoothstep(0.30, 0.5, moist) * (1.0 - smoothstep(0.05, 0.0, temp + 0.1)) * (1.0 - ice);
    float l1 = 1.0 - smoothstep(0.0, 0.035, abs(noise(n * 30.0) - 0.5));
    float l2 = 1.0 - smoothstep(0.0, 0.03, abs(noise(n * 62.0 + 5.0) - 0.5));
    float net = max(l1, l2 * 0.75) * smoothstep(0.1, 0.5, pop);
    vec3 cc = floor(n * 210.0); vec3 cf = fract(n * 210.0);
    float dots = smoothstep(0.34, 0.0, length(cf - hash33(cc))) * step(0.42, hash13(cc + 7.0)) * pop;
    float glow = pop * pop * (0.25 + 0.75 * noise(n * 18.0));
    float lights = (0.9 * net * pop + 0.9 * dots + 0.3 * glow);
    lights *= 1.0 - 0.9 * smoothstep(0.1, 0.5, cloudDen(rotY(n, uSpin)));
    vec3 cityCol = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.8, 0.5), noise(n * 40.0));
    rad += cityCol * lights * 2.3 * nightF * land;
  }
  oColor = vec4(rad, 1.0);
}`;

export const FS_CLOUDS = /* glsl */ `${FIN}
${CLOUD}
uniform mat3 uInvTilt;
void main() {
  vec3 c = normalize(vObj);
  float d = cloudDen(c);
  if (d < 0.004) discard;
  vec3 N = normalize(vN), L = normalize(uSunPos - vWP);
  float mu = dot(N, L), E = sunE(vWP);
  vec3 Lt = normalize(uInvTilt * L);
  float dl = cloudDen(normalize(c + Lt * 0.025));
  float self = clamp(1.0 - (dl - d) * 2.2, 0.35, 1.0);
  float lit = smoothstep(-0.12, 0.6, mu);
  vec3 col = vec3(0.93, 0.95, 1.0) * E * (0.06 + 0.94 * max(mu, 0.0)) * self;
  col *= mix(vec3(1.0, 0.55, 0.32), vec3(1.0), smoothstep(0.0, 0.35, mu));
  col *= 0.5 + 0.5 * smoothstep(0.0, 0.5, d);
  oColor = vec4(col * step(-0.2, mu), d * 0.88 * smoothstep(-0.18, 0.0, mu + 0.12) + d * 0.4 * (1.0 - lit));
}`;

// ───────────────────────────── atmosphere (single scattering) ─────────────────────────────
export const FS_ATMO = /* glsl */ `${FIN}
uniform float uR, uRa, uH, uBetaM, uG, uGlow;
uniform vec3 uBetaR, uTint;
void main() {
  vec3 ro = cameraPosition - vC; vec3 rd = normalize(vWP - cameraPosition);
  float b = dot(ro, rd); float cc = dot(ro, ro) - uRa * uRa; float hh = b * b - cc;
  if (hh < 0.0) discard;
  hh = sqrt(hh);
  float t0 = max(-b - hh, 0.0), t1 = -b + hh;
  float c2 = dot(ro, ro) - uR * uR; float h2 = b * b - c2;
  bool hitP = false;
  if (h2 > 0.0) { float tp = -b - sqrt(h2); if (tp > 0.0) { t1 = min(t1, tp); hitP = true; } }
  if (t1 <= t0) discard;
  vec3 L = normalize(uSunPos - vC);
  const int NS = 12;
  float dt = (t1 - t0) / float(NS);
  float jit = ign(gl_FragCoord.xy);
  vec3 sumR = vec3(0.0), sumM = vec3(0.0);
  vec3 tau = vec3(0.0);
  float odAir = 0.0;
  float cs = dot(rd, L);
  for (int i = 0; i < NS; i++) {
    float tt = t0 + (float(i) + jit) * dt;
    vec3 p = ro + rd * tt;
    float hgt = max(length(p) - uR, 0.0);
    float rho = exp(-hgt / uH), rhoM = exp(-hgt / (uH * 0.4));
    vec3 dTau = (uBetaR * rho + vec3(uBetaM * rhoM * 1.1)) * dt;
    tau += dTau * 0.5; // half step for the sample
    // optical depth toward the sun (geometric samples)
    vec3 odL = vec3(0.0); bool blocked = false;
    float tl = 0.0;
    float seg[5] = float[5](1.2, 3.5, 9.0, 22.0, 60.0);
    float prev = 0.0;
    for (int k = 0; k < 5; k++) {
      float s = seg[k];
      float sm = 0.5 * (prev + s);
      vec3 pl = p + L * sm;
      float hl = length(pl) - uR;
      if (hl < 0.0) { blocked = true; break; }
      if (length(pl) > uRa) break;
      float rl = exp(-hl / uH), rml = exp(-hl / (uH * 0.4));
      odL += (uBetaR * rl + vec3(uBetaM * rml * 1.1)) * (s - prev);
      prev = s;
    }
    if (!blocked) {
      vec3 Tl = exp(-odL);
      vec3 Tv = exp(-(tau));
      sumR += Tl * Tv * rho * dt;
      sumM += Tl * Tv * rhoM * dt;
    }
    tau += dTau * 0.5;
    odAir += rho * dt;
  }
  float phR = 3.0 / (16.0 * PI) * (1.0 + cs * cs);
  float phM = hg(cs, uG);
  vec3 sc = (uBetaR * sumR * phR + vec3(uBetaM) * sumM * phM) * uTint * sunE(vC) * 1.0;
  // night-side airglow
  vec3 air = vec3(0.05, 0.22, 0.16) * uGlow * (1.0 - exp(-odAir * 0.15)) * 0.05;
  vec3 T = exp(-tau);
  float a = 1.0 - dot(T, vec3(0.33));
  oColor = vec4(sc + air * vec3(1.0), clamp(a, 0.0, 1.0));
}`;

// ───────────────────────────── rock / moon / scorched world ─────────────────────────────
export const FS_ROCK = /* glsl */ `${FIN}
uniform vec3 uBase; uniform float uCrater, uHeat, uBump, uIce; uniform vec4 uOcc[4];
float craters(vec3 p, float seed) {
  vec3 ip = floor(p), fp = fract(p);
  float h = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 g = vec3(float(i), float(j), float(k));
    vec3 r = hash33(ip + g + seed);
    float rad = 0.12 + 0.3 * r.x * r.x * (0.5 + hash13(ip + g + seed + 3.0));
    float d = length(g + r * 0.8 + 0.1 - fp) / rad;
    float bowl = d < 1.0 ? -(1.0 - d * d) * 0.9 : 0.0;
    float rim = exp(-pow((d - 1.0) * 3.2, 2.0)) * 0.55;
    h += (bowl + rim) * rad;
  }
  return h;
}
void main() {
  vec3 n = normalize(vObj), N = normalize(vN), L = normalize(uSunPos - vWP);
  float E = sunE(vWP);
  float hh = craters(n * uCrater, 1.0) + 0.5 * craters(n * uCrater * 2.7, 9.0) + 0.14 * (fbm(n * 6.0) - 0.5) + 0.03 * noise(n * 90.0);
  vec3 Nb = bumpN(N, vWP, hh, uBump);
  float albedoVar = 0.65 + 0.7 * fbm3(n * 5.0 + 3.0) + 0.5 * hh;
  vec3 col = uBase * albedoVar;
  // ejecta rays / fresh bright crater floors
  col *= 1.0 + 0.6 * smoothstep(0.1, 0.4, -hh) * 0.0;
  col = mix(col, vec3(0.7, 0.72, 0.75) * 0.5, uIce * smoothstep(0.35, 0.8, fbm3(n * 3.0 + 1.0)));
  float sh = 1.0;
  for (int i = 0; i < 4; i++) sh *= sphShadow(vWP, L, uOcc[i]);
  float mu = dot(N, L);
  float dif = max(dot(Nb, L), 0.0) * smoothstep(-0.02, 0.06, mu) * sh;
  vec3 rad = col * dif * E;
  // volcanic / heat glow
  if (uHeat > 0.0) {
    float fis = ridged(n * 4.5 + vec3(2.0, 5.0, 1.0)) ;
    float cr = smoothstep(0.58, 0.9, fis) * (0.4 + 0.6 * fbm3(n * 16.0));
    float T = 1100.0 + 700.0 * cr + 250.0 * noise(n * 30.0 + uTime * 0.05);
    vec3 glow = blackbody(T) * cr * uHeat * (0.8 + 0.2 * sin(uTime * 0.6 + n.x * 20.0));
    rad += glow * (1.0 - 0.7 * dif) + vec3(0.9, 0.2, 0.05) * uHeat * 0.02 * (0.5 + hh * 2.0);
  }
  oColor = vec4(rad, 1.0);
}`;

// ───────────────────────────── desert world ─────────────────────────────
export const FS_OCHRE = /* glsl */ `${FIN}
uniform vec4 uOcc[2];
void main() {
  vec3 n = normalize(vObj), N = normalize(vN), L = normalize(uSunPos - vWP);
  float E = sunE(vWP);
  float lat = abs(n.y);
  float big = fbm(n * 1.8 + 4.0);
  float dune = noise(vec3(n.x * 20.0, n.y * 60.0 + 3.0 * big, n.z * 20.0));
  float rid = ridged(n * 7.0 + 2.0);
  float h = 0.5 * big + 0.25 * dune + 0.4 * rid + 0.08 * noise(n * 140.0);
  vec3 plains = vec3(0.13, 0.065, 0.04), ochre = vec3(0.50, 0.26, 0.095), dust = vec3(0.66, 0.44, 0.22);
  vec3 col = mix(plains, ochre, smoothstep(0.35, 0.6, big + 0.15 * dune));
  col = mix(col, dust, smoothstep(0.55, 0.9, fbm3(n * 4.0 + 9.0)) * 0.7);
  col *= 0.8 + 0.35 * dune;
  col = mix(col, vec3(0.1, 0.05, 0.035), smoothstep(0.7, 0.92, rid) * 0.7);
  col = mix(col, vec3(0.75, 0.68, 0.6), smoothstep(0.86, 0.95, lat + 0.05 * noise(n * 15.0)));
  vec3 Nb = bumpN(N, vWP, h, 9.0);
  // dust storms
  vec3 sp = n * 2.6 + vec3(uTime * 0.01, 0.0, 0.0);
  float storm = smoothstep(0.58, 0.78, fbm(sp + 0.7 * (noise4(n * 1.5).xyz - 0.5)) + 0.1 * (noise(n * 11.0 + uTime * 0.03) - 0.5));
  storm *= smoothstep(0.0, 0.25, 1.0 - lat);
  vec3 stormC = vec3(0.7, 0.45, 0.24);
  col = mix(col, stormC, storm * 0.75);
  Nb = normalize(mix(Nb, N, storm * 0.8));
  float mu = dot(N, L);
  float sh = sphShadow(vWP, L, uOcc[0]);
  float dif = max(dot(Nb, L), 0.0) * smoothstep(-0.02, 0.06, mu) * sh;
  oColor = vec4(col * dif * E, 1.0);
}`;

// ───────────────────────────── giants (gas + ice) with optional rings ─────────────────────────────
export const RING_FN = /* glsl */ `
float ringDen(float x) {
  if (x < 0.0 || x > 1.0) return 0.0;
  float C = 0.2 * smoothstep(0.0, 0.04, x) * (1.0 - smoothstep(0.17, 0.22, x));
  float B = 0.97 * smoothstep(0.2, 0.26, x) * (1.0 - smoothstep(0.5, 0.545, x));
  float A = 0.8 * smoothstep(0.605, 0.62, x) * (1.0 - smoothstep(0.925, 0.945, x));
  A *= 1.0 - 0.92 * smoothstep(0.012, 0.0, abs(x - 0.84));   // Encke-like gap
  float Fr = 0.5 * smoothstep(0.012, 0.0, abs(x - 0.985));
  float d = C + B + A + Fr;
  float lets = 0.35 + 0.65 * fbm3(vec3(x * 70.0, 3.3, 1.7));
  float fine = 0.55 + 0.45 * noise(vec3(x * 520.0, 7.1, 2.3));
  float coarse = 0.7 + 0.5 * sin(x * 38.0 + 3.0 * noise(vec3(x * 12.0, 1.0, 0.0)));
  return clamp(d * mix(1.0, lets * fine * coarse * 1.5, 0.85), 0.0, 1.0);
}`;

export const FS_GIANT = /* glsl */ `${FIN}
${RING_FN}
uniform vec3 uC0, uC1, uC2, uC3, uRingN;
uniform float uBandF, uStorm, uContrast, uRingOn, uR, uSwirl;
uniform vec4 uOcc[3];
void main() {
  vec3 n = normalize(vObj), N = normalize(vN), L = normalize(uSunPos - vWP);
  float E = sunE(vWP);
  float lat = n.y;
  float lon = atan(n.z, n.x);
  // zonal shear: each latitude rotates at its own rate
  float sh0 = uTime * (0.012 * cos(lat * 7.0) + 0.006 * sin(lat * 17.0));
  vec3 np = n; np.xz = rot(sh0) * n.xz;
  float yb = lat + 0.045 * (fbm(vec3(np.x * 2.6, lat * 3.0, np.z * 2.6) + vec3(0.0, uTime * 0.003, 0.0)) - 0.5) * 2.0 * uSwirl;
  // great oval storm
  float sl = -0.30;
  float dx = atan(sin(lon - 1.1), cos(lon - 1.1)) * sqrt(max(1.0 - lat * lat, 0.05));
  float ex = dx / 0.30, ey = (lat - sl) / 0.115;
  float e = ex * ex + ey * ey;
  float storm = uStorm * (1.0 - smoothstep(0.85, 1.15, e));
  float halo = uStorm * exp(-e * 0.55);
  yb += uStorm * 0.035 * halo * sign(ey) * (1.0 - smoothstep(0.0, 4.0, e));
  float bands = 0.5 + 0.5 * sin(yb * uBandF + 1.6 * sin(yb * uBandF * 0.37 + 1.0) + 0.6 * sin(yb * 53.0));
  float streak = fbm(vec3(np.x * 1.6, yb * 24.0, np.z * 1.6));
  float eddy = fbm(vec3(np.x * 7.0 + 3.0, yb * 55.0, np.z * 7.0));
  float fine = fbm3(vec3(np.x * 16.0 + 7.0, yb * 120.0, np.z * 16.0));
  float f = clamp(bands * 0.74 + (streak - 0.5) * 0.6 * uContrast + (eddy - 0.5) * 0.34 * uContrast + (fine - 0.5) * 0.2 * uContrast, 0.0, 1.0);
  vec3 col = f < 0.5 ? mix(uC0, uC1, f * 2.0) : mix(uC1, uC2, (f - 0.5) * 2.0);
  col = mix(col, uC3, smoothstep(0.78, 1.0, f) * 0.8);
  // the storm: spiral swirl, rust core, pale rim
  float ang = atan(ey, ex);
  float spiral = 0.5 + 0.5 * sin(ang * 2.0 + log(e + 0.05) * 3.2 - uTime * 0.08);
  vec3 stormC = mix(vec3(0.55, 0.2, 0.1), vec3(0.78, 0.4, 0.22), spiral * (0.5 + 0.5 * fbm3(np * 14.0)));
  col = mix(col, stormC, storm * 0.92);
  col = mix(col, vec3(0.92, 0.84, 0.72), uStorm * smoothstep(0.7, 1.0, e) * (1.0 - smoothstep(1.0, 1.7, e)) * 0.5);
  // shadows: moons, ring plane
  float sh = 1.0;
  for (int i = 0; i < 3; i++) sh *= sphShadow(vWP, L, uOcc[i]);
  if (uRingOn > 0.5) {
    float tpl = -dot(vWP - vC, uRingN) / dot(L, uRingN);
    if (tpl > 0.0) {
      vec3 hit = vWP + L * tpl;
      float rn = length(hit - vC) / uR;
      float x = (rn - 1.34) / (2.46 - 1.34);
      float dn = ringDen(x);
      sh *= 1.0 - 0.93 * (1.0 - exp(-dn * 2.4));
    }
  }
  float mu = dot(N, L);
  float dif = pow(max(mu, 0.0), 0.85) * smoothstep(-0.03, 0.05, mu);
  // faint subsurface-like warmth near the terminator
  vec3 rad = col * (dif * sh) * E;
  rad += col * E * 0.05 * smoothstep(-0.15, 0.1, mu) * (1.0 - smoothstep(0.1, 0.4, mu)) * vec3(1.0, 0.6, 0.35) * sh;
  rad += col * E * 0.022 * smoothstep(0.05, -0.5, mu) * uRingOn * (0.3 + 0.7 * pow(abs(dot(N, uRingN)), 0.5)) * (0.5 + 0.5 * smoothstep(0.0, 0.5, f));
  oColor = vec4(rad, 1.0);
}`;

export const FS_RING = /* glsl */ `${FIN}
${RING_FN}
uniform vec3 uRingN; uniform float uR; uniform vec4 uOcc[4];
void main() {
  float rn = length(vObj);
  float x = (rn - 1.34) / (2.46 - 1.34);
  float dn = ringDen(x);
  if (dn < 0.004) discard;
  vec3 L = normalize(uSunPos - vWP);
  vec3 rd = normalize(vWP - cameraPosition);
  float E = sunE(vWP);
  float tau = dn * 2.6;
  float a = 1.0 - exp(-tau);
  float sunSide = sign(dot(L, uRingN)), viewSide = sign(dot(-rd, uRingN));
  bool same = sunSide * viewSide > 0.0;
  float mu = abs(dot(L, uRingN));
  float cs = dot(rd, L);
  // colour: ice-dust, varying by radius
  float cv = noise(vec3(x * 30.0, 4.0, 2.0));
  vec3 alb = mix(vec3(0.62, 0.5, 0.36), vec3(0.88, 0.8, 0.66), smoothstep(0.2, 0.8, cv));
  alb = mix(alb, vec3(0.55, 0.43, 0.32), smoothstep(0.0, 0.25, 0.25 - x));
  float refl = same ? (0.22 + 0.7 * mu) : 0.0;
  float trans = (same ? 0.04 : 1.4) * (hg(cs, 0.65) * 9.0 + 0.25) * (1.0 - exp(-tau * 0.8)) * exp(-tau * 0.35) * (same ? 1.0 : 1.2);
  vec3 rad = alb * E * (refl * a + trans);
  // planet shadow + moons
  float sh = sphShadow(vWP, L, vec4(vC, uR * 0.995));
  for (int i = 0; i < 4; i++) sh *= sphShadow(vWP, L, uOcc[i]);
  rad *= mix(0.0, 1.0, sh);
  // plane-edge fade
  float edge = smoothstep(0.0, 0.01, x) * smoothstep(1.0, 0.99, x);
  oColor = vec4(rad, a * edge);
}`;

export const FS_STATION = /* glsl */ `${FIN}
uniform vec4 uOcc[1]; uniform float uKind;
in vec3 vLocal;
void main() {
  vec3 N = normalize(vN), L = normalize(uSunPos - vWP), V = normalize(cameraPosition - vWP);
  float E = sunE(vWP);
  float sh = sphShadow(vWP, L, uOcc[0]);
  float dif = max(dot(N, L), 0.0) * sh;
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 120.0) * 6.0 * sh;
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 hull = mix(vec3(0.62, 0.6, 0.55), vec3(0.85, 0.82, 0.74), noise(vLocal * 0.5));
  vec3 rad = hull * dif * E + vec3(1.0, 0.96, 0.9) * spec * E * 0.5 + hull * fres * E * 0.1 * sh;
  float ang = atan(vLocal.z, vLocal.x);
  float cell = floor(ang * 900.0), cf = fract(ang * 900.0);
  float on = step(0.55, hash11(cell)) * smoothstep(0.1, 0.3, cf) * smoothstep(0.9, 0.7, cf) * smoothstep(0.3, 0.8, abs(N.y) * 0.0 + 0.6);
  vec3 win = mix(vec3(1.0, 0.72, 0.4), vec3(0.8, 0.9, 1.0), step(0.85, hash11(cell + 5.0)));
  rad += win * on * 1.8 * uKind;
  float run = pow(0.5 + 0.5 * sin(ang * 40.0 - uTime * 1.5), 14.0);
  rad += vec3(1.0, 0.85, 0.6) * run * 1.2 * (1.0 - uKind * 0.5);
  oColor = vec4(rad, 1.0);
}`;
export const VS_STATION = /* glsl */ `
out vec3 vObj; out vec3 vWP; out vec3 vN; out vec3 vC; out vec3 vLocal;
void main() {
  vObj = position; vLocal = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWP = w.xyz; vC = modelMatrix[3].xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// ───────────────────────────── the sun ─────────────────────────────
export const FS_SUN = /* glsl */ `${FIN}
void vor(vec3 p, float t, out float F1, out float F2, out float id) {
  vec3 ip = floor(p), fp = fract(p);
  F1 = 8.0; F2 = 8.0; id = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 g = vec3(float(i), float(j), float(k));
    vec3 h = hash33(ip + g);
    vec3 o = 0.5 + 0.42 * sin(t * (0.25 + 0.5 * h.yzx) + 6.2831 * h);
    float d = length(g + o - fp);
    if (d < F1) { F2 = F1; F1 = d; id = h.x; } else if (d < F2) F2 = d;
  }
}
float spot(vec3 n, vec3 c, float r, float j) { return smoothstep(r, r * 0.55, acos(clamp(dot(n, normalize(c)), -1.0, 1.0)) + j); }
void main() {
  vec3 n = normalize(vObj), N = normalize(vN), V = normalize(cameraPosition - vWP);
  float mu = clamp(dot(N, V), 0.0, 1.0);
  float t = uTime * 0.6;
  float F1, F2, id;
  vor(n * 105.0, t, F1, F2, id);
  float fp = length(fwidth(n)) * 105.0;
  float lane = smoothstep(0.02, 0.2, F2 - F1);
  float gran = mix(0.3, 1.0, lane) * (0.78 + 0.3 * id) * (1.0 - 0.25 * F1);
  float sg = fbm3(n * 16.0 + vec3(0.0, t * 0.02, 0.0));
  gran *= 0.85 + 0.3 * sg;
  gran = mix(0.7, gran, 1.0 - smoothstep(0.3, 0.9, fp));
  // sunspot groups: umbra + penumbra with radial filaments
  float jn = 0.03 * (noise(n * 45.0) - 0.5);
  float pen = 0.0, umb = 0.0;
  vec3 C0 = vec3(0.95, 0.12, 0.28), C1 = vec3(0.93, 0.1, 0.34), C2 = vec3(0.9, -0.17, -0.42), C3 = vec3(0.3, 0.2, 0.93), C4 = vec3(0.35, -0.3, 0.88);
  pen = max(max(spot(n, C0, 0.085, jn), spot(n, C1, 0.05, jn)), max(max(spot(n, C2, 0.07, jn), spot(n, C3, 0.075, jn)), spot(n, C4, 0.045, jn)));
  umb = max(max(spot(n, C0, 0.035, jn), spot(n, C1, 0.02, jn)), max(max(spot(n, C2, 0.03, jn), spot(n, C3, 0.03, jn)), spot(n, C4, 0.018, jn)));
  pen *= 0.65 + 0.35 * noise(n * 220.0);
  float fac = smoothstep(0.62, 0.9, fbm3(n * 4.0 + 8.0)) * (1.0 - mu);
  float limbI = 0.1 + 0.9 * pow(mu, 1.15);
  float T = mix(4600.0, 6500.0, clamp(gran, 0.0, 1.0)) * (0.6 + 0.4 * pow(mu, 0.5));
  T = mix(T, 3700.0, pen * 0.7);
  vec3 col = blackbody(T);
  float I = gran * limbI * (1.0 - 0.62 * pen - 0.35 * umb) + 0.25 * fac;
  vec3 fd = normalize(vec3(0.5, 0.35, -0.8));
  float fl = exp(-pow(acos(clamp(dot(n, fd), -1.0, 1.0)) / 0.06, 2.0)) * (0.5 + 0.5 * sin(uTime * 0.35));
  I += fl * 0.8;
  oColor = vec4(col * I * 34.0, 1.0);
}`;

export const VS_BILL = /* glsl */ `
uniform float uSize; uniform vec3 uCenter;
out vec2 vP;
void main() {
  vP = position.xy;
  vec4 c = viewMatrix * vec4(uCenter, 1.0);
  c.xy += position.xy * uSize;
  gl_Position = projectionMatrix * c;
}`;

export const FS_CORONA = /* glsl */ `precision highp float; layout(location = 0) out vec4 oColor; in vec2 vP;
${HASH}
${NOISE}
${BLACKBODY}
uniform float uTime, uSizeR;
void main() {
  float rho = length(vP);
  float r = rho * uSizeR;
  float x = r - 1.0;
  vec3 col = vec3(0.0);
  float a = atan(vP.y, vP.x);
  if (r > 0.997) {
    vec3 dir = vec3(cos(a), sin(a), 0.0);
    float st = fbm3(dir * 1.8 + vec3(0.0, 0.0, uTime * 0.006 + r * 0.05));
    float st2 = noise(dir * 4.0 + vec3(3.0, 0.0, uTime * 0.01));
    float I = 0.6 * exp(-x * 4.5) + 0.22 * exp(-x * 1.5) + 0.06 * exp(-x * 0.5);
    I *= mix(0.4, 1.5, st) * (0.85 + 0.3 * st2);
    col = blackbody(6200.0) * I * 1.6;
    float spic = fbm3(vec3(a * 12.0, uTime * 0.15, 2.0));
    float chr = exp(-x * 110.0) * (0.5 + 0.9 * spic) + 0.35 * exp(-x * 28.0) * spic * spic;
    col += vec3(1.0, 0.28, 0.22) * chr * 2.8 * step(0.0, x);
  }
  // smooth glare with a few elegant diffraction rays
  float ray = pow(abs(cos(3.0 * a + 0.5)), 90.0) * 0.5 + pow(abs(cos(2.0 * a + 1.1)), 220.0) * 0.25;
  float gl = 0.5 * exp(-rho * 9.0) + 0.09 / (1.0 + pow(rho * 8.0, 2.0)) + ray * 0.09 / (0.02 + rho * rho * 10.0) * exp(-rho * 2.2);
  col += blackbody(5900.0) * gl * 0.75;
  oColor = vec4(col, 1.0);
}`;

export const FS_PROM = /* glsl */ `precision highp float; layout(location = 0) out vec4 oColor; in vec2 vUv; in vec3 vNn; in vec3 vV; in float vK;
${HASH}
${NOISE}
uniform float uTime;
void main() {
  float f = pow(max(dot(normalize(vNn), normalize(vV)), 0.0), 1.6);
  float flow = noise(vec3(vUv.x * 18.0 - uTime * 0.25, vUv.y * 2.0, vK * 7.0));
  float fil = noise(vec3(vUv.x * 60.0 - uTime * 0.5, vUv.y * 4.0, vK * 3.0 + 4.0));
  float ends = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
  float I = f * (0.2 + 1.0 * flow * flow) * (0.5 + 0.7 * fil) * ends;
  vec3 c = mix(vec3(1.0, 0.18, 0.1), vec3(1.0, 0.5, 0.3), f * f);
  oColor = vec4(c * I * 1.5, 1.0);
}`;
export const VS_PROM = /* glsl */ `
out vec2 vUv; out vec3 vNn; out vec3 vV; out float vK;
uniform float uK;
void main() {
  vUv = uv; vK = uK;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vNn = mat3(modelMatrix) * normal; vV = cameraPosition - w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// ───────────────────────────── sky: faint galactic band ─────────────────────────────
export const FS_SKY = /* glsl */ `precision highp float; layout(location = 0) out vec4 oColor; in vec3 vDirW;
${HASH}
${NOISE}
uniform vec3 uBandN;
void main() {
  vec3 d = normalize(vDirW);
  float s = dot(d, uBandN);
  float band = exp(-s * s / 0.012);
  float wide = exp(-s * s / 0.12);
  float cl = fbm(d * 4.0 + 2.0), cl2 = fbm3(d * 13.0);
  float lane = smoothstep(0.55, 0.3, fbm3(d * 7.0 + vec3(0.0, s * 9.0, 0.0))) * band;
  float I = (band * (0.5 + 0.9 * cl) * (0.7 + 0.6 * cl2) + 0.2 * wide) * (1.0 - 0.7 * lane);
  vec3 c = mix(vec3(0.5, 0.6, 1.0), vec3(1.0, 0.8, 0.55), smoothstep(0.35, 0.75, cl));
  oColor = vec4(c * I * 0.026, 1.0);
}`;
export const VS_SKY = /* glsl */ `
out vec3 vDirW;
void main() { vDirW = position; gl_Position = projectionMatrix * viewMatrix * (modelMatrix * vec4(position, 1.0)); }`;

// ───────────────────────────── asteroids ─────────────────────────────
export const VS_ROCK = /* glsl */ `
precision highp float; precision highp sampler3D;
in vec4 aOrb; in vec4 aTum; in vec4 aSeed;
uniform float uTime; uniform highp sampler3D uNoise;
out vec3 vWP; out vec3 vLoc; out float vSeed; out vec3 vNw;
vec3 rodrigues(vec3 p, vec3 k, float a) { float c = cos(a), s = sin(a); return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c); }
float fn(vec3 p) { return texture(uNoise, p * 0.125).x * 0.6 + texture(uNoise, p * 0.31 + 0.3).x * 0.3 + texture(uNoise, p * 0.83 + 0.7).x * 0.15; }
float disp(vec3 d, vec3 s) { return 0.55 + 1.1 * fn(d * 1.2 + s); }
void main() {
  vec3 d = normalize(position);
  vec3 sd = aSeed.xyz * 6.0 + aOrb.y * 3.0;
  float h = disp(d, sd);
  float e = 0.04;
  vec3 t1 = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), t2 = cross(d, t1);
  float h1 = disp(normalize(d + t1 * e), sd), h2 = disp(normalize(d + t2 * e), sd);
  vec3 nl = normalize(d - ((h1 - h) * t1 + (h2 - h) * t2) / (e * max(h, 0.2)));
  vec3 pl = d * h * aSeed.xyz * aOrb.w;
  float a = aOrb.x;
  float th = aOrb.y + 0.1 * pow(a / 1000.0, -1.5) * uTime;
  vec3 c = vec3(a * cos(th), aOrb.z, a * sin(th));
  vec3 k = normalize(aTum.xyz); float ang = aTum.w * uTime + aOrb.y * 7.0;
  vec3 p = rodrigues(pl, k, ang);
  vNw = rodrigues(nl, k, ang);
  vec4 w = vec4(c + p, 1.0);
  vWP = w.xyz; vLoc = d * h; vSeed = aSeed.w;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const FS_ROCK_INST = /* glsl */ `precision highp float; layout(location = 0) out vec4 oColor;
in vec3 vWP; in vec3 vLoc; in float vSeed; in vec3 vNw;
${HASH}
${NOISE}
${COMMON}
uniform vec3 uSunPos;
void main() {
  vec3 N = normalize(vNw);
  // fine surface relief
  float hh = noise(vLoc * 7.0 + vSeed * 23.0) * 0.6 + noise(vLoc * 21.0) * 0.4;
  vec3 dpx = dFdx(vWP), dpy = dFdy(vWP);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
  vec3 g = sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2);
  N = normalize(abs(det) * N - 0.35 * g * length(dpx) / max(length(dpx), 1e-4) * 0.0 - 2.5 * g);
  vec3 L = normalize(uSunPos - vWP);
  float E = 2.8 * pow(3400.0 / max(length(vWP - uSunPos), 600.0), 0.55);
  float cls = fract(vSeed * 13.7);
  vec3 base = cls < 0.55 ? vec3(0.06, 0.055, 0.05) : cls < 0.85 ? vec3(0.03, 0.03, 0.032) : cls < 0.95 ? vec3(0.16, 0.13, 0.1) : vec3(0.42, 0.4, 0.36);
  vec3 col = base * (0.55 + 0.9 * hh) * (0.8 + 0.4 * noise(vLoc * 3.0 + 9.0));
  float mu = dot(N, L);
  float dif = pow(max(mu, 0.0), 1.15);
  oColor = vec4(col * dif * E * 1.6 + col * E * 0.004, 1.0);
}`;

// ───────────────────────────── luminous traffic around the living world ─────────────────────────────
export const VS_TRAFFIC = /* glsl */ `
in vec4 aA;   // dirA xyz, speed
in vec4 aB;   // dirB xyz, lift
in vec4 aM;   // phase offset, trail index (0..1), hue, size
uniform float uTime, uR; uniform vec3 uCenter; uniform mat3 uFrame;
out vec3 vCol; out float vFade;
void main() {
  float ph = fract(uTime * aA.w * 0.02 + aM.x - aM.y * 0.035);
  vec3 A = normalize(aA.xyz), B = normalize(aB.xyz);
  float om = acos(clamp(dot(A, B), -0.999, 0.999));
  vec3 d = (sin((1.0 - ph) * om) * A + sin(ph * om) * B) / sin(om);
  float r = uR * (1.03 + aB.w * 4.0 * sin(3.14159 * ph) * sin(3.14159 * ph) + 0.01);
  vec3 wp = uCenter + uFrame * (d * r);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  float dist = length(cameraPosition - wp);
  gl_PointSize = clamp(150.0 * aM.w / dist, 1.0, 3.0) * (1.0 - 0.5 * aM.y);
  vec3 c = mix(vec3(1.0, 0.7, 0.35), vec3(0.6, 0.85, 1.0), aM.z);
  float f = (1.0 - aM.y) * (1.0 - aM.y);
  vFade = f * smoothstep(0.0, 0.08, ph) * smoothstep(1.0, 0.92, ph);
  vCol = c * (0.9 + 1.6 * aM.w);
}`;
export const FS_TRAFFIC = /* glsl */ `precision highp float; layout(location = 0) out vec4 oColor; in vec3 vCol; in float vFade;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float a = exp(-dot(q, q) * 3.2); oColor = vec4(vCol * a * vFade, 1.0); }`;

// ───────────────────────────── comet tails ─────────────────────────────
export const VS_TAIL = /* glsl */ `
in vec4 aT; // u along tail, lateral rand xy, kind(0 ion,1 dust)
in vec2 aR;
uniform vec3 uComet, uAway, uSide, uUp; uniform float uLen, uAct, uTime;
out vec3 vCol; out float vA;
void main() {
  float u = aT.x;
  float kind = aT.w;
  float len = mix(uLen, uLen * 0.55, kind);
  float curve = kind * u * u * 0.35 * uLen;
  float spread = mix(0.012, 0.12, kind) * u * uLen + 3.0;
  vec3 wp = uComet + uAway * u * len + uSide * (curve + aT.y * spread) + uUp * aT.z * spread * (1.0 + 2.0 * kind);
  // ion tail waves
  wp += uSide * (1.0 - kind) * sin(u * 18.0 - uTime * 0.8 + aR.x * 6.0) * u * 4.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  float dist = length(cameraPosition - wp);
  gl_PointSize = clamp((mix(2.0, 14.0, u) * (0.5 + aR.y)) * 500.0 / dist, 1.0, 9.0);
  vec3 ion = vec3(0.35, 0.6, 1.3), dust = vec3(1.2, 0.95, 0.65);
  vCol = mix(ion, dust, kind) * pow(1.0 - u, 1.6) * uAct * mix(0.5, 0.22, kind);
  vA = 1.0;
}`;
export const FS_TAIL = /* glsl */ `precision highp float; layout(location = 0) out vec4 oColor; in vec3 vCol; in float vA;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float a = exp(-dot(q, q) * 3.0); oColor = vec4(vCol * a, 1.0); }`;
export const FS_COMA = /* glsl */ `precision highp float; layout(location = 0) out vec4 oColor; in vec2 vP; uniform float uAct;
void main() { float r = length(vP); oColor = vec4(vec3(0.55, 0.8, 1.2) * (0.9 * exp(-r * 8.0) + 0.1 / (1.0 + r * r * 30.0)) * uAct, 1.0); }`;
