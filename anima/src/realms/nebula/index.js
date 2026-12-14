// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: nebula — "The Nursery".
//  A blister HII region: a box canyon of molecular cloud around a young cluster.
//  · Dust (pillars, cliffs, globules) is an analytic SDF: round-cone chains + a
//    cloud body, with per-pixel LOD displacement. Silhouettes are cone-traced
//    (coverage AA), interiors are opaque and near-black.
//  · Light: one GPU pass at init bakes a spherical "first hit" map from the
//    cluster (shadow map) → volumetric shafts, cast shadows, shielded [SII] edges.
//  · Gas: photo-evaporation layers integrated analytically over each step
//    (thin bright ionisation fronts, haloes), flowing curtains and filaments,
//    [OIII] only in the hot inner bubble, Hα everywhere else, blue reflection haze.
//  · Stars: sprites with JWST-like six-ray spikes, occluded and reddened by the
//    same SDF; jets, proplyds and a flickering protostar.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { FullscreenSky } from '../../shared/sky.js';
import { Starfield } from '../../shared/starfield.js';
import { HASH, NOISE, COMMON, blackbodyRGB } from '../../shared/glsl.js';
import { rng, PILLARS, GLOBULES, JETS, PORTAL_GALAXY, SDF_GLSL, RB, makeNoise, makeSD } from './layout.js';

// ── the spherical first-hit map, traced from the cluster (equirect, poles on ±z) ──
const SHADOW_VS = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SHADOW_FS = /* glsl */ `
precision highp float; precision highp sampler3D;
${HASH}${NOISE}${COMMON}${SDF_GLSL}
uniform float uTexAng;
in vec2 vUv;
layout(location = 0) out vec4 oColor;
void main() {
  float phi = (vUv.x - 0.5) * TAU, th = vUv.y * PI;
  vec3 d = vec3(sin(th) * cos(phi), sin(th) * sin(phi), cos(th));
  float t = 16.0, rh = 6000.0;
  for (int i = 0; i < 240; i++) {
    float pw = t * uTexAng;
    float sd = sdDust(d * t, pw);
    if (sd < 0.3 + 0.3 * pw) { rh = t; break; }
    t += max(sd * 0.6, 0.25 + t * 0.0015);
    if (t > 2400.0) break;
  }
  oColor = vec4(rh, 0.0, 0.0, 1.0);
}`;

// ── the volume: gas + dust, composited over the starfield (rgb + transmittance) ──
const VOL_FS = /* glsl */ `
${HASH}${NOISE}${COMMON}
uniform vec3 uCamPos, uFlow;
uniform float uTime, uPixAng, uSteps;
uniform sampler2D uShadow;
${SDF_GLSL}
const vec3 cHa = vec3(1.0, 0.13, 0.22), cO3 = vec3(0.10, 0.86, 0.80), cS2 = vec3(0.85, 0.05, 0.03);
const vec3 cGold = vec3(1.0, 0.72, 0.42), cRefl = vec3(0.38, 0.58, 1.0), cDust = vec3(0.52, 0.31, 0.18);
float flux(float r) { return 1.0 / (1.0 + r * r * (1.0 / 52900.0)); }
vec2 eqUV(vec3 d) { return vec2(atan(d.y, d.x) * (0.5 / PI) + 0.5, acos(clamp(d.z, -1.0, 1.0)) * (1.0 / PI)); }
float rHit(vec3 d) { return texture(uShadow, eqUV(d)).r; }
// ∫ exp(-s/h) along a step where s goes linearly s0 → s1 over length L
float layerInt(float s0, float s1, float L, float h) {
  float a = s0 / h, b = s1 / h, dd = b - a;
  return abs(dd) < 1e-3 ? L * exp(-0.5 * (a + b)) : L * (exp(-a) - exp(-b)) / dd;
}
vec3 dustNormal(vec3 p, float pw) {
  float e = max(0.2, pw * 1.5);
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * sdDust(p + k.xyy * e, pw) + k.yyx * sdDust(p + k.yyx * e, pw) +
                   k.yxy * sdDust(p + k.yxy * e, pw) + k.xxx * sdDust(p + k.xxx * e, pw));
}
vec3 shadeDust(vec3 p, vec3 n, vec3 rd, float pw) {
  float r = length(p); vec3 L = -p / max(r, 1.0);
  float ndl = dot(n, L);
  float vis = clamp((rHit(-L) - r + 16.0) * (1.0 / 12.0), 0.0, 1.0);
  float lit = flux(r) * vis;
  float tex = 0.45 + 0.9 * noise(p * 0.09 + 3.0) * (0.55 + 0.9 * noise(p * 0.31 + 1.0));
  vec3 c = cDust * tex * lit * max(ndl, 0.0) * 0.5;
  // the photo-dissociation skin on faces that see the cluster, limb-brightened
  float face = smoothstep(-0.05, 0.7, ndl);
  float limb = pow(1.0 - abs(dot(n, -rd)), 3.0);
  c += mix(cHa * vec3(1.0, 1.4, 1.2), cGold, smoothstep(0.25, 0.75, lit)) * lit * face * (0.10 + 0.55 * limb) * (0.6 + 0.8 * tex);
  // faint glow of the surrounding nebula on the dark side (never flat grey)
  c += vec3(0.030, 0.004, 0.008) * flux(r * 0.7) * (0.5 + 0.5 * max(n.y, 0.0));
  return c;
}
void main() {
  vec3 ro = uCamPos, rd = normalize(vDir);
  float b = dot(ro, rd), c = dot(ro, ro) - ${RB.toFixed(1)} * ${RB.toFixed(1)}, h = b * b - c;
  vec3 col = vec3(0.0); float T = 1.0;
  float jit = ign(gl_FragCoord.xy + uAccSeed * 5.588);
  float tc = max(-b, 0.0), hc = length(ro + rd * tc);
  float Tc = 1.0; bool crossed = false; float tEnd = 0.0;
  if (h > 0.0) {
    h = sqrt(h);
    float t0 = max(-b - h, 0.0), t1 = -b + h;
    float t = t0;
    float pw0 = max(t * uPixAng, 0.03);
    float sdPrev = sdDust(ro + rd * t, pw0);
    float dtPrev = clamp(sdPrev * 0.65, 0.3, 3.0 + t * 0.028) * jit;
    t += dtPrev;
    float covMax = 0.0; vec3 surf = vec3(0.0);
    for (int i = 0; i < 200; i++) {
      if (float(i) >= uSteps || t > t1 || T < 0.006) break;
      vec3 p = ro + rd * t;
      float r = length(p);
      float pw = max(t * uPixAng, 0.03);
      float sd = sdDust(p, pw);
      if (!crossed && t > tc) { Tc = T; crossed = true; }
      // ── gas over the step [t - dtPrev, t] ──
      if (r < 1500.0) {
        vec3 dc = p / max(r, 1e-3);
        float vis = clamp((rHit(dc) - r + 6.0) * (1.0 / 14.0), 0.0, 1.0);
        float F = flux(r);
        float lit = F * vis;
        float gw = max(pw, dtPrev * 0.5);
        float s0 = max(sdPrev, 0.0), s1 = max(sd, 0.0);
        float front = layerInt(s0, s1, dtPrev, 2.6);
        float halo = layerInt(s0, s1, dtPrev, 24.0);
        // flowing curtains: domain-warped sheets (edge-on = filaments), two scales + fine shimmer
        vec3 fp = p - uFlow;
        vec4 w4 = noise4(fp * (1.0 / 170.0) + vec3(0.0, 0.0, uTime * 0.0025));
        vec3 wp = fp + (w4.xyz - 0.5) * 120.0;
        float a1 = noise(wp * (1.0 / 95.0));
        float c1 = 1.0 - abs(2.0 * a1 - 1.0); c1 *= c1; c1 *= c1;
        float f2 = lodW(30.0, gw);
        float a2 = noise(wp * (1.0 / 30.0) + vec3(4.1, 7.3, 1.9) + uFlow * 0.03);
        float c2 = 1.0 - abs(2.0 * a2 - 1.0); c2 = c2 * c2 * c2;
        c2 = mix(0.3, c2, f2);
        float f3 = lodW(9.0, gw);
        float a3 = f3 > 0.0 ? mix(0.5, noise(wp * (1.0 / 9.0) + vec3(1.1, 2.2, 3.3) - uFlow * 0.06), f3) : 0.5;
        float env = smoothstep(25.0, 150.0, r) / (1.0 + pow(r * (1.0 / 600.0), 3.0));
        float shell = exp(-pow((r - 105.0) * (1.0 / 38.0), 2.0));
        float n = env * (0.10 + 1.7 * c1 * (0.35 + 1.1 * c2) + 0.55 * c2) * (0.6 + 0.8 * a3) + shell * (0.25 + 1.4 * c2 * a3);
        // ionisation structure: [OIII] only in the hot inner bubble, [SII] at shielded edges
        float wO = smoothstep(0.62, 0.9, F);
        float wS = smoothstep(0.6, 0.06, vis) * smoothstep(0.0, 0.05, vis);
        vec3 gcol = mix(mix(cHa, cO3, wO), cS2, wS * 0.8);
        vec3 E = gcol * (n * 0.0034 * dtPrev + halo * 0.011 * (0.35 + 1.5 * c2 * a3)) * lit;
        // the ionisation fronts: thin, very bright, white-gold where the flux is strong
        E += mix(cHa * vec3(1.0, 1.5, 1.3), cGold, smoothstep(0.25, 0.75, lit)) * front * 0.32 * lit * (0.55 + 0.9 * a3);
        // photo-evaporating wisps streaming off the surfaces toward the cluster
        if (s1 < 50.0) {
          vec3 qs = p * ((50.0 + 0.06 * r) / max(r, 1.0)) - uFlow * 0.05;
          float wi = 1.0 - abs(2.0 * noise(qs * (1.0 / 5.0) + vec3(0.0, uTime * 0.01, 0.0)) - 1.0);
          E += cHa * vec3(1.0, 1.3, 1.2) * pow(wi, 4.0) * exp(-s1 * (1.0 / 16.0)) * lit * 0.05 * dtPrev;
        }
        // blue reflection haze: dust near the bright stars
        E += cRefl * (n + 0.3) * vis * 0.0022 * dtPrev / (1.0 + r * r * (1.0 / 4900.0));
        // dark dust lanes in the outer gas, dusty skins near the cloud
        float lane = smoothstep(0.56, 0.78, w4.w) * smoothstep(110.0, 320.0, r);
        float sig = 0.0009 * n + 0.0065 * lane + 0.004 * halo / max(dtPrev, 1e-3) * smoothstep(0.4, 0.0, vis);
        col += T * E;
        T *= exp(-sig * dtPrev);
      }
      // ── dust: cone-traced coverage (anti-aliased silhouettes, opaque interiors) ──
      if (sd < pw) {
        float cov = clamp(0.5 - 0.5 * sd / pw, 0.0, 1.0);
        if (cov > covMax) {
          if (covMax == 0.0) surf = shadeDust(p, dustNormal(p, pw), rd, pw);
          float a = (cov - covMax) / max(1.0 - covMax, 1e-3);
          col += T * a * surf; T *= 1.0 - a; covMax = cov;
        }
      } else if (sd > 2.0 * pw) covMax = 0.0;
      float dg = (3.0 + t * 0.028) * (r > 1000.0 ? 2.5 : 1.0);
      float dn = clamp(sd * 0.65, max(0.5 * pw, 0.004 * t + 0.12), dg);
      sdPrev = sd; dtPrev = dn; t += dn; tEnd = t;
    }
    if (!crossed) Tc = (tc < t0) ? 1.0 : T;
  }
  // the cluster's own glow: in-scatter of a point source along the ray, analytic
  float hp = sqrt(hc * hc + 144.0);
  float da = (atan((tEnd - tc) / hp) - atan(-tc / hp)) * (1.0 / PI);
  col += vec3(0.55, 0.72, 1.0) * (120.0 / hp * exp(-hc * (1.0 / 90.0)) + 3000.0 / (hp * hp)) * max(da, 0.0) * Tc;
  oColor = vec4(col, T);
}`;

// ── stars as sprites: crisp core, soft halo, six-ray spikes; occluded by the dust SDF ──
const STAR_VS = /* glsl */ `
precision highp float; precision highp sampler3D;
${HASH}${NOISE}${COMMON}${SDF_GLSL}
uniform vec2 uRes; uniform float uTime, uPx;
in vec2 corner; in vec3 iPos, iCol; in vec4 iA, iMove;
out vec2 vUv; out vec3 vCol; out float vSpike, vHs;
float dustTau(vec3 pos) {
  vec3 toC = cameraPosition - pos; float L = length(toC); vec3 dir = toC / max(L, 1e-3);
  float t = 0.0, tau = 0.0;
  for (int i = 0; i < 56; i++) {
    float sd = sdDust(pos + dir * t, 2.0);
    float st = max(abs(sd) * 0.8, 0.8);
    if (sd < 0.0) tau += min(st, L - t) * 0.32;
    t += st;
    if (t >= L || tau > 14.0) break;
  }
  return tau;
}
void main() {
  vec3 pos = iPos; float fade = 1.0, ph = 0.0;
  if (iMove.w > 0.0) {
    float f = fract(iA.w + uTime * iMove.w); pos += iMove.xyz * f;
    vec3 pp = normalize(cross(iMove.xyz, vec3(0.3, 1.0, 0.1))), pq = normalize(cross(iMove.xyz, pp));
    pos += (pp * sin(f * 11.0 + uTime * 1.3) + pq * cos(f * 8.0 + uTime)) * 1.1 * f;
    fade = sin(3.14159 * f); ph = f;
  }
  float flick = iMove.w > 0.0 ? fade * (0.45 + 0.9 * pow(0.5 + 0.5 * sin(ph * 38.0 - uTime * 2.0 + iA.w * 9.0), 3.0))
                              : 1.0 + 0.35 * sin(uTime * iA.z + iA.w * 40.0) * step(0.001, iA.z) + 0.25 * sin(uTime * iA.z * 2.7 + iA.w * 13.0) * step(0.001, iA.z);
  float d = length(cameraPosition - pos);
  float tau = dustTau(pos);
  vec3 ext = exp(-tau * vec3(0.5, 1.0, 1.8));
  float app = 1.0 / (d * d / 40000.0 + 0.12);
  vec3 c = iCol * app * flick * ext;
  float m = max(c.r, max(c.g, c.b));
  float hs = iA.x > 0.0 ? clamp(iA.y * sqrt(max(m, 1e-4)), 3.0, 460.0) : clamp(iA.y * pow(max(m, 1e-4), 0.22), 1.6, 40.0);
  hs *= uPx;
  vHs = hs; vSpike = iA.x;
  vCol = min(c, vec3(400.0)); if (!(m >= 0.0)) vCol = vec3(0.0);
  vUv = corner;
  vec4 cp = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  if (cp.w < 0.1 || m < 1e-4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  cp.xy += corner * hs * 2.0 / uRes * cp.w;
  gl_Position = cp;
}`;
const STAR_FS = /* glsl */ `
precision highp float;
in vec2 vUv; in vec3 vCol; in float vSpike, vHs;
layout(location = 0) out vec4 oColor;
void main() {
  vec2 u = vUv * vHs;
  float r2 = dot(u, u), rr = sqrt(r2);
  float a;
  if (vSpike < 0.0) a = 0.6 * exp(-r2 / (vHs * vHs * 0.3 + 0.5));
  else {
    a = exp(-r2 * 0.55) + 0.05 * exp(-rr / max(1.2, vHs * 0.035)) + 0.008 * exp(-rr / (vHs * 0.2 + 1.0));
    if (vSpike > 0.0) {
      float sp = 0.0;
      for (int k = 0; k < 3; k++) {
        float ang = 1.5708 + float(k) * 1.0472;
        vec2 ax = vec2(cos(ang), sin(ang));
        float al = abs(dot(u, ax)), pe = dot(u, vec2(-ax.y, ax.x));
        float w = 0.72 + al * 0.004;
        sp += exp(-pe * pe / (w * w)) * (0.11 * exp(-al / (vHs * 0.14)) + 0.035 * exp(-al / (vHs * 0.42))) * (0.82 + 0.18 * cos(al * 0.75));
      }
      float w = 0.7 + abs(u.x) * 0.003;
      sp += exp(-u.y * u.y / (w * w)) * 0.06 * exp(-abs(u.x) / (vHs * 0.07));
      a += sp * vSpike;
    }
    a *= smoothstep(1.0, 0.8, length(vUv));
  }
  if (!(a >= 0.0015)) discard;
  oColor = vec4(vCol * a, 1.0);
}`;

class StarSprites extends THREE.Mesh {
  constructor(list, noise) {
    const n = list.length;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), A = new Float32Array(n * 4), M = new Float32Array(n * 4);
    list.forEach((s, i) => {
      pos.set(s.p, i * 3); col.set(s.c, i * 3);
      A.set([s.spike || 0, s.size || 3, s.flick || 0, s.phase || 0], i * 4);
      M.set(s.move || [0, 0, 0, 0], i * 4);
    });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3));
    g.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 3));
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4));
    g.setAttribute('iMove', new THREE.InstancedBufferAttribute(M, 4));
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: STAR_VS, fragmentShader: STAR_FS,
      uniforms: { uNoise: { value: noise }, uRes: { value: new THREE.Vector2(1280, 720) }, uTime: { value: 0 }, uPx: { value: 1 } },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    super(g, m);
    this.frustumCulled = false; this.renderOrder = 10;
  }
  onBeforeRender(renderer) {
    const t = renderer.getRenderTarget(), u = this.material.uniforms;
    if (t) u.uRes.value.set(t.width, t.height); else renderer.getDrawingBufferSize(u.uRes.value);
    u.uPx.value = u.uRes.value.y / 720;
  }
}

const V3 = (a) => new THREE.Vector3(...a);
const warm = (T, k) => { const c = blackbodyRGB(T); return [c[0] * k, c[1] * k, c[2] * k]; };

export default class NebulaRealm extends Realm {
  static id = 'nebula';
  static title = 'The Nursery';
  static gloss = 'where suns are born';

  async init() {
    const low = this.app && this.app.quality === 'low';
    this.near = 0.1; this.far = 6000;
    this.sd = makeSD(makeNoise(this.app.noise3D));
    this.flight = {
      cruise: 26, boost: 380, accel: 2.0, camDist: 3.4, camHeight: 1.0,
      speedScale: (p) => Math.min(4, Math.max(0.12, this.sd(p.x, p.y, p.z) / 45)),
    };
    this.spawn = { position: new THREE.Vector3(-20, -205, 700), forward: new THREE.Vector3(10, 55, -640).normalize() };
    this.keyLight = { dir: this.spawn.position.clone().negate().normalize(), color: new THREE.Color(0.78, 0.86, 1.0), intensity: 2.6 };

    this.stars = new Starfield({ count: 9000, seed: 414, brightness: 0.45 });
    this.scene.add(this.stars);

    // ── bake the first-hit map from the cluster on the GPU (same SDF as the pixels) ──
    const SW = low ? 512 : 1024, SH = SW / 2;
    this.shadowRT = new THREE.WebGLRenderTarget(SW, SH, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
    {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
      const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SHADOW_VS, fragmentShader: SHADOW_FS, depthTest: false, depthWrite: false,
        uniforms: { uNoise: { value: this.app.noise3D }, uTexAng: { value: Math.PI / SH } } });
      const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
      const sc = new THREE.Scene(); sc.add(mesh);
      const r = this.app.renderer, prev = r.getRenderTarget();
      r.setRenderTarget(this.shadowRT); r.render(sc, new THREE.Camera()); r.setRenderTarget(prev);
      g.dispose(); m.dispose();
    }

    this.sky = new FullscreenSky({
      fragmentShader: VOL_FS, noise: this.app.noise3D, transparent: true,
      uniforms: { uShadow: { value: this.shadowRT.texture }, uPixAng: { value: 0.001 }, uSteps: { value: low ? 72 : 150 }, uFlow: { value: new THREE.Vector3() } },
    });
    // composite over the starfield: out = emission + dst · transmittance
    Object.assign(this.sky.material, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor });
    this.sky.renderOrder = -800;
    const base = this.sky.onBeforeRender.bind(this.sky);
    this.sky.onBeforeRender = (renderer, scene, camera, ...rest) => {
      base(renderer, scene, camera, ...rest);
      const u = this.sky.material.uniforms;
      u.uPixAng.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov || 50) / 2) / Math.max(1, u.uResolution.value.y);
    };
    this.scene.add(this.sky);

    // ── the ionising cluster: a few dominant O stars, many faint ones (steep luminosity function) ──
    const R = rng(77), list = [];
    const nO = low ? 50 : 110;
    for (let i = 0; i < nO; i++) {
      const rr = 6 + Math.pow(R(), 1.8) * 70, th = R() * 6.283, ph = Math.acos(2 * R() - 1);
      const T = 9000 + 32000 * Math.pow(R(), 1.6);
      const L = Math.pow(R(), 7.0);
      list.push({ p: [rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph) * 0.8, rr * Math.sin(ph) * Math.sin(th)], c: warm(T, 0.18 + 5 * L), spike: L > 0.25 ? 0.25 + L : 0, size: L > 0.25 ? 26 : 2.2 + 2.0 * L });
    }
    [[3, 4, -2, 45000, 30, 40], [-13, -6, 9, 40000, 20, 36], [16, 9, 11, 33000, 13, 32], [-6, 12, -15, 30000, 8, 28], [24, -10, -6, 26000, 5, 24]]
      .forEach(([x, y, z, T, k, sz]) => list.push({ p: [x, y, z], c: warm(T, k), spike: 1.0, size: sz }));
    this.cluster = new StarSprites(list, this.app.noise3D);
    this.scene.add(this.cluster);

    // ── embedded young stars (mostly hidden by dust), proplyds, a flickering protostar, jets ──
    const E = [], R2 = rng(2025);
    PILLARS.forEach((pl) => {
      for (let i = 0; i < 4; i++) {
        const s = 0.55 + 0.45 * R2(), p0 = V3(pl.pts[0]), tip = pl.tip;
        const c = p0.clone().lerp(tip, s).add(new THREE.Vector3(R2() - 0.5, R2() - 0.5, R2() - 0.5).normalize().multiplyScalar(pl.rn * (0.4 + 0.6 * R2())));
        E.push({ p: c.toArray(), c: warm(2400 + 2600 * R2(), 0.6 + 2.5 * R2()), size: 2.0, flick: 0.4 + R2() * 1.5, phase: R2() });
      }
    });
    { // the protostar in pillar I's head, just under the skin: a reddened, flickering ember
      const P = PILLARS[0], pp = P.tip.clone().addScaledVector(P.side, P.rh * 0.75).addScaledVector(P.axis, -4);
      E.push({ p: pp.toArray(), c: warm(2600, 9), size: 3.2, flick: 2.3, phase: 0.3 });
    }
    for (let i = 0; i < 90; i++) { // field stars scattered through the cavity
      const r = 120 + 520 * Math.cbrt(R2()), th = R2() * 6.283, ph = Math.acos(2 * R2() - 1);
      const p = [r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.7 - 20, r * Math.sin(ph) * Math.sin(th)];
      const L = Math.pow(R2(), 5);
      E.push({ p, c: warm(3400 + 14000 * R2() * R2(), 0.05 + 1.6 * L), size: 1.2 + 1.2 * L });
    }
    for (let i = 0, k = 0; i < 40 && k < 7; i++) { // proplyds: bright cusp toward the cluster, tail away
      const r = 100 + 130 * R2(), th = R2() * 6.283, ph = 1.0 + R2() * 1.3;
      const p = new THREE.Vector3(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.8 - 20, r * Math.sin(ph) * Math.sin(th));
      if (this.sd(p.x, p.y, p.z) < 12) continue;
      k++;
      const dir = p.clone().normalize();
      E.push({ p: p.clone().addScaledVector(dir, -0.8).toArray(), c: [3.0, 1.6, 0.9], size: 2.2, flick: 0.6, phase: R2() });
      for (let j = 1; j < 8; j++) { const q = p.clone().addScaledVector(dir, j * 1.8); const f = Math.exp(-j * 0.42); E.push({ p: q.toArray(), c: [1.0 * f, 0.22 * f, 0.26 * f], size: 2.4 + j * 0.35 }); }
    }
    JETS.forEach((j, q) => {
      const ax0 = j.axis.clone(), len = j.len * 1.7;
      for (const sgn of [1, -1]) {
        const ax = ax0.clone().multiplyScalar(sgn * len);
        for (let k = 0; k < 260; k++) E.push({ p: j.src.toArray(), c: [0.30 * j.bright, 0.07 * j.bright, 0.07 * j.bright], size: 5.0, spike: -1, phase: k / 260, move: [ax.x, ax.y, ax.z, j.speed * 0.6] });
        const tip = j.src.clone().addScaledVector(ax0, sgn * len);
        E.push({ p: tip.toArray(), c: [1.4 * j.bright, 2.4 * j.bright, 2.6 * j.bright], size: 4.5, flick: 2.0, phase: q * 0.3 });
        E.push({ p: tip.clone().addScaledVector(ax0, sgn * -4).toArray(), c: [2.2, 0.55, 0.5], size: 3.5, flick: 1.3, phase: q });
      }
      E.push({ p: j.src.toArray(), c: warm(3200, 3.5 * j.bright), size: 3.2, flick: 3.0, phase: q * 0.4 });
    });
    this.young = new StarSprites(E, this.app.noise3D);
    this.scene.add(this.young);

    this.portals = [{ id: 'galaxy', to: 'galaxy', position: PORTAL_GALAXY.clone(), radius: 14, label: 'The Galaxy', gloss: 'home' }];

    // ── presets ──
    const P1 = PILLARS[0], tipI = P1.tip;
    const tipCam = tipI.clone().addScaledVector(P1.side, 58).addScaledVector(P1.axis, -30).add(new THREE.Vector3(0, 0, 12));
    const J = JETS[0], jp = J.src.clone().addScaledVector(J.axis, J.len * 0.45);
    const toC = jp.clone().normalize().negate(), side = new THREE.Vector3().crossVectors(J.axis, toC).normalize();
    let jc = jp.clone().addScaledVector(toC, 70).addScaledVector(side, 90);
    for (const [a, b2, c2] of [[70, 90, 0], [60, -90, 0], [100, 110, 20], [120, -110, 30], [80, 0, 70]]) {
      const cand = jp.clone().addScaledVector(toC, a).addScaledVector(side, b2).add(new THREE.Vector3(0, c2, 0));
      if (this.sd(cand.x, cand.y, cand.z) > 25) { jc = cand; break; }
    }
    const G = GLOBULES[0], gdir = V3(G.c).normalize(), gside = new THREE.Vector3().crossVectors(gdir, new THREE.Vector3(0, 1, 0)).normalize();
    const gcam = V3(G.c).addScaledVector(gside, 125).addScaledVector(gdir, 60).add(new THREE.Vector3(0, -12, 0));
    this.presets = [
      { name: 'establishing', pos: [-330, 70, 900], target: [-10, -120, -60], fov: 64, t: 6 },
      { name: 'approach', pos: [-20, -195, 720], target: [-5, -120, 40], fov: 56, t: 2 },
      { name: 'pillars', pos: [-70, -282, 440], target: [-20, -125, 60], fov: 58, t: 12 },
      { name: 'cavity', pos: [170, -40, 235], target: [0, 0, 0], fov: 56, t: 3 },
      { name: 'tip', pos: tipCam.toArray(), target: tipI.clone().addScaledVector(P1.axis, 6).toArray(), fov: 50, t: 9 },
      { name: 'globule', pos: gcam.toArray(), target: G.c, fov: 46, t: 5 },
      { name: 'curtain', pos: [-520, -95, 330], target: [-470, -40, -160], fov: 62, t: 15 },
      { name: 'jet', pos: jc.toArray(), target: jp.toArray(), fov: 46, t: 8 },
    ];
  }

  enter() { return { position: this.spawn.position.clone(), forward: this.spawn.forward.clone() }; }

  // keep the vessel out of the dust: ease it back out along the SDF gradient
  constrain(position) {
    const M = 4, sd = this.sd, p = position;
    const d = sd(p.x, p.y, p.z);
    if (d >= M) return p;
    const e = 1.5;
    const n = new THREE.Vector3(sd(p.x + e, p.y, p.z) - sd(p.x - e, p.y, p.z), sd(p.x, p.y + e, p.z) - sd(p.x, p.y - e, p.z), sd(p.x, p.y, p.z + e) - sd(p.x, p.y, p.z - e));
    if (n.lengthSq() < 1e-8) n.set(0, 1, 0);
    return p.clone().addScaledVector(n.normalize(), M - d);
  }

  update(dt, t) {
    const u = this.sky.material.uniforms;
    u.uTime.value = t;
    u.uFlow.value.set(0.4, 0.9, 1.6).multiplyScalar(t);   // the champagne flow out of the blister
    this.cluster.material.uniforms.uTime.value = t;
    this.young.material.uniforms.uTime.value = t;
  }
  post() { return { exposure: 1.05, bloom: 0.085, bloomSpread: 0.8, streak: 0.0, sat: 1.12, contrast: 1.08, vignette: 0.45, ca: 0.2 }; }
  dispose() { super.dispose(); if (this.shadowRT) this.shadowRT.dispose(); }
}
