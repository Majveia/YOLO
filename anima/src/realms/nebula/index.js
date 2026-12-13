// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: nebula — "The Nursery". A blister HII region ray-marched
//  from a baked dust / gas / light-transmission volume, with an ionising cluster,
//  embedded protostars, proplyds and Herbig–Haro jets as instanced sprites.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { FullscreenSky } from '../../shared/sky.js';
import { Starfield } from '../../shared/starfield.js';
import { HASH, NOISE, BLACKBODY, COMMON, blackbodyRGB } from '../../shared/glsl.js';
import { bake, DIM, GMAX, BOX_MIN, BOX_SIZE } from './bake.js';
import { rng, PILLARS, GLOBULES, JETS, PORTAL_GALAXY, structureDistance } from './layout.js';

const VOL_FS = /* glsl */ `
${HASH}${NOISE}${COMMON}
uniform highp sampler3D uVol;
uniform vec3 uBoxMin, uBoxSize;
uniform float uSteps, uGmax, uTime;
uniform vec3 uCamPos;
vec3 toUVW(vec3 p) { return (p - uBoxMin) / uBoxSize; }
float hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
void main() {
  vec3 ro = uCamPos, rd = normalize(vDir);
  vec3 inv = 1.0 / rd;
  vec3 ta = (uBoxMin - ro) * inv, tb = (uBoxMin + uBoxSize - ro) * inv;
  vec3 tmn = min(ta, tb), tmx = max(ta, tb);
  float t0 = max(max(tmn.x, tmn.y), max(tmn.z, 0.0)), t1 = min(min(tmx.x, tmx.y), tmx.z);
  vec3 col = vec3(0.0); float T = 1.0;
  float jit = ign(gl_FragCoord.xy + uAccSeed * 5.588);
  float tc = max(dot(-ro, rd), 0.0);
  float hc = length(ro + rd * tc);
  float Tc = 1.0; bool crossed = false;
  const vec3 cHa = vec3(0.85, 0.035, 0.11), cOIII = vec3(0.03, 0.78, 0.68), cSII = vec3(0.42, 0.01, 0.02);
  float tEnd = t0;
  vec3 du = vec3(5.0) / uBoxSize;
  if (t1 > t0) {
    float t = t0 + jit * 3.0;
    float flow = uTime * 0.012;
    for (int i = 0; i < 160; i++) {
      if (float(i) >= uSteps || t >= t1 || T < 0.012) break;
      vec3 p = ro + rd * t;
      vec3 uvw = toUVW(p);
      vec4 v = texture(uVol, uvw);
      float sd = (v.r - 0.5) * 120.0;
      float base = clamp(3.5 + t * 0.012, 3.5, 20.0);
      float dt = base * mix(3.2, 1.0, smoothstep(0.01, 0.12, v.g * 0.5));
      if (sd < 58.0) dt = min(dt, max(2.0 + t * 0.004, sd * 0.55 + 1.5));
      dt = max(dt, (t1 - t) / max(uSteps - float(i), 1.0));
      if (!crossed && t + dt > tc) { Tc = T; crossed = true; }
      if (v.g > 0.004 || sd < 34.0) {
        float far = 1.0 - smoothstep(500.0, 1500.0, t);
        vec3 q = p * (1.0 / 24.0) + vec3(0.0, 0.0, flow);
        vec3 w = noise4(q * 0.45 + vec3(0.0, flow * 1.5, 0.0)).xyz - 0.5;
        float n = fbm3(q + w * 1.3);
        float n2 = noise(q * 3.3 + w * 2.0 + vec3(flow * 3.0));
        float sdE = sd + ((n - 0.5) * 9.0 + (n2 - 0.5) * 3.0) * far * smoothstep(58.0, 25.0, sd);
        float D = 1.0 - smoothstep(-1.4, 1.4, sdE);
        float band = exp(-((sdE - 2.0) / 3.0) * ((sdE - 2.0) / 3.0));
        float r = length(p);
        float Bt = v.b;
        float F = 1.0 / (1.0 + (r / 190.0) * (r / 190.0));
        float lit = Bt * F;
        float facing = 1.0;
        if (band > 0.03 || D > 0.02) {
          vec3 gr = vec3(texture(uVol, uvw + vec3(du.x, 0.0, 0.0)).r - texture(uVol, uvw - vec3(du.x, 0.0, 0.0)).r,
                         texture(uVol, uvw + vec3(0.0, du.y, 0.0)).r - texture(uVol, uvw - vec3(0.0, du.y, 0.0)).r,
                         texture(uVol, uvw + vec3(0.0, 0.0, du.z)).r - texture(uVol, uvw - vec3(0.0, 0.0, du.z)).r);
          vec3 nrm = gr / (length(gr) + 1e-5);
          facing = smoothstep(-0.1, 0.5, dot(nrm, -p / max(r, 1.0)));
        }
        float fil = pow(1.0 - abs(2.0 * n - 1.0), 3.0);
        float g = v.g * uGmax * (0.30 + 1.9 * fil * (0.4 + n2));
        float U = Bt * pow(190.0 / max(r, 50.0), 2.0);
        float wO = smoothstep(0.45, 2.2, U), wS = 1.0 - smoothstep(0.02, 0.30, U);
        vec3 gasCol = mix(mix(cHa, cSII, wS * 0.85), cOIII, wO * 0.9);
        vec3 L = p / max(r, 1.0);
        float ph = hg(dot(-rd, L), 0.55);
        vec3 E = gasCol * pow(g, 1.3) * lit * F * 0.0032;
        vec3 rimCol = mix(vec3(1.0, 0.16, 0.09), vec3(1.0, 0.62, 0.30), clamp(pow(lit, 0.6) * 0.7, 0.0, 1.0));
        E += rimCol * band * facing * lit * (0.45 + 1.1 * n2) * 0.34 * mix(1.0, 0.5, wO);
        float skin = D * exp(min(sdE, 0.0) / 3.0);
        E += vec3(0.30, 0.48, 1.0) * skin * facing * lit * 0.05 * (0.3 + wO);
        E += vec3(0.55, 0.72, 1.0) * g * Bt * F * ph * 0.00006;
        float wisp = pow(1.0 - abs(2.0 * noise(q * 0.8 + 7.0 + w) - 1.0), 7.0) * smoothstep(0.02, 0.2, v.g);
        float sig = D * 0.55 + g * 0.0011 + wisp * 0.06;
        float a = exp(-sig * dt);
        float S = sig > 1e-4 ? (1.0 - a) / sig : dt;
        col += T * E * S;
        T *= a;
      }
      t += dt;
      tEnd = t;
    }
  }
  if (!crossed) Tc = (tc < t0) ? 1.0 : T;
  float hp = sqrt(hc * hc + 20.0 * 20.0);
  float fr = (atan((tEnd - tc) / hp) - atan((0.0 - tc) / hp)) / 3.14159;
  vec3 hcol = mix(vec3(0.45, 0.62, 1.0), vec3(0.18, 0.85, 0.75), 0.3);
  col += hcol * 1.2e4 * 3.14159 / (2.0 * hp * hp * hp) * fr * Tc;
  oColor = vec4(col, T);
}`;

const STAR_VS = /* glsl */ `
precision highp float; precision highp sampler3D;
uniform highp sampler3D uVol;
uniform vec3 uBoxMin, uBoxSize;
uniform vec2 uRes; uniform float uTime, uPx;
in vec2 corner; in vec3 iPos, iCol; in vec4 iA, iMove;
out vec2 vUv; out vec3 vCol; out float vSpike, vHs;
float dens(vec3 p) {
  vec3 u = (p - uBoxMin) / uBoxSize;
  if (any(lessThan(u, vec3(0.0))) || any(greaterThan(u, vec3(1.0)))) return 0.0;
  return 1.0 - smoothstep(-7.0, 7.0, (textureLod(uVol, u, 0.0).r - 0.5) * 120.0);
}
void main() {
  vec3 pos = iPos; float fade = 1.0;
  if (iMove.w > 0.0) { float f = fract(iA.w + uTime * iMove.w); pos += iMove.xyz * f; vec3 pp = normalize(cross(iMove.xyz, vec3(0.3, 1.0, 0.1))); vec3 pq = normalize(cross(iMove.xyz, pp)); pos += (pp * sin(f * 11.0 + uTime * 1.3) + pq * cos(f * 8.0 + uTime)) * 1.1 * f; fade = sin(3.14159 * f); }
  float flick = iMove.w > 0.0 ? fade * (0.45 + 0.9 * pow(0.5 + 0.5 * sin(fract(iA.w + uTime * iMove.w) * 38.0 - uTime * 2.0 + iA.w * 9.0), 3.0)) : 1.0 + 0.18 * sin(uTime * iA.z + iA.w * 40.0) * step(0.001, iA.z);
  vec3 toCam = cameraPosition - pos; float d = length(toCam);
  float tau = 0.0;
  for (int i = 1; i <= 26; i++) {
    float f = float(i) / 26.0; f = f * f;
    float prev = float(i - 1) / 26.0; prev *= prev;
    tau += dens(pos + toCam * f) * (f - prev) * d * 0.15;
  }
  float app = 1.0 / (d * d / 40000.0 + 0.12);
  float lum = app * exp(-tau) * flick;
  float hs = clamp(iA.y * pow(max(lum, 1e-4), 0.22) * uPx, 1.0, 520.0 * uPx);
  vHs = hs; vSpike = iA.x;
  vCol = min(iCol * lum, vec3(300.0)); if (!(lum >= 0.0)) vCol = vec3(0.0);
  vUv = corner;
  vec4 cp = projectionMatrix * viewMatrix * vec4(pos, 1.0);
  if (cp.w < 0.1) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  cp.xy += corner * hs * 2.0 / uRes * cp.w;
  gl_Position = cp;
}`;
const STAR_FS = /* glsl */ `
precision highp float;
in vec2 vUv; in vec3 vCol; in float vSpike, vHs;
layout(location = 0) out vec4 oColor;
void main() {
  vec2 u = vUv * vHs;
  float r2 = dot(u, u);
  float core = vSpike < 0.0 ? 0.6 * exp(-r2 / (vHs * vHs * 0.3 + 0.5)) : exp(-r2 / 1.1);
  float halo = 0.06 / (1.0 + r2 / 5.0) * exp(-sqrt(r2) / (vHs * 0.5));
  float sp = 0.0;
  for (int k = 0; k < 2; k++) {
    float ang = 0.21 + float(k) * 0.7854;
    vec2 a = vec2(cos(ang), sin(ang)), b = vec2(-a.y, a.x);
    float al = abs(dot(u, a)), pe = dot(u, b);
    float w = k == 0 ? 1.0 : 0.38;
    sp += w * exp(-pe * pe / (0.35 + al * 0.012)) * exp(-al / (vHs * 0.7 + 1.0)) * (1.0 / (1.0 + al * 0.05));
    float al2 = abs(dot(u, b)), pe2 = dot(u, a);
    sp += w * exp(-pe2 * pe2 / (0.35 + al2 * 0.012)) * exp(-al2 / (vHs * 0.7 + 1.0)) * (1.0 / (1.0 + al2 * 0.05));
  }
  float a = core + halo + sp * max(vSpike, 0.0) * 0.5;
  if (!(a >= 0.002)) discard;
  oColor = vec4(vCol * a, 1.0);
}`;

class StarSprites extends THREE.Mesh {
  constructor(list, vol, extra = {}) {
    const n = list.length;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('corner', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), A = new Float32Array(n * 4), M = new Float32Array(n * 4);
    list.forEach((s, i) => {
      pos.set(s.p, i * 3); col.set(s.c, i * 3);
      A.set([s.spike || 0, s.size || 3, s.flick || 0, s.phase || 0, ], i * 4);
      M.set(s.move || [0, 0, 0, 0], i * 4);
    });
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3));
    g.setAttribute('iCol', new THREE.InstancedBufferAttribute(col, 3));
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4));
    g.setAttribute('iMove', new THREE.InstancedBufferAttribute(M, 4));
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: STAR_VS, fragmentShader: STAR_FS,
      uniforms: { uVol: { value: vol }, uBoxMin: { value: new THREE.Vector3(...BOX_MIN) }, uBoxSize: { value: new THREE.Vector3(...BOX_SIZE) }, uRes: { value: new THREE.Vector2(1280, 720) }, uTime: { value: 0 }, uPx: { value: 1 } },
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    super(g, m);
    this.frustumCulled = false; this.renderOrder = 10;
  }
  onBeforeRender(renderer, scene, camera) {
    const t = renderer.getRenderTarget();
    const u = this.material.uniforms;
    if (t) u.uRes.value.set(t.width, t.height); else renderer.getDrawingBufferSize(u.uRes.value);
    u.uPx.value = u.uRes.value.y / 720;
  }
}

const V3 = (a) => new THREE.Vector3(...a);

export default class NebulaRealm extends Realm {
  static id = 'nebula';
  static title = 'The Nursery';
  static gloss = 'where suns are born';

  async init() {
    this.near = 0.1; this.far = 6000;
    this.flight = {
      cruise: 26, boost: 380, accel: 2.0, camDist: 3.4, camHeight: 1.0,
      speedScale: (p) => { const d = structureDistance(p); return Math.min(4, Math.max(0.12, d / 45)); },
    };
    this.keyLight = { dir: new THREE.Vector3(0, 0.2, 1).normalize(), color: new THREE.Color(0.7, 0.82, 1.0), intensity: 3.0 };

    this.stars = new Starfield({ count: 9000, seed: 414, brightness: 0.55 });
    this.scene.add(this.stars);

    this.vol = bake();
    const low = this.app && this.app.quality === 'low';
    this.sky = new FullscreenSky({
      fragmentShader: VOL_FS, noise: this.app.noise3D, transparent: true,
      uniforms: { uVol: { value: this.vol }, uBoxMin: { value: new THREE.Vector3(...BOX_MIN) }, uBoxSize: { value: new THREE.Vector3(...BOX_SIZE) }, uSteps: { value: low ? 70 : 150 }, uGmax: { value: GMAX } },
    });
    // composite over the starfield: out = emission + dst * transmittance
    Object.assign(this.sky.material, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor });
    this.sky.renderOrder = -800;
    this.scene.add(this.sky);

    // ── ionising cluster: steep luminosity function, a few dominant O stars ──
    const R = rng(77), list = [];
    const warm = (T, k) => { const c = blackbodyRGB(T); return [c.r * k, c.g * k, c.b * k]; };
    const nO = low ? 22 : 34;
    for (let i = 0; i < nO; i++) {
      const rr = 8 + Math.pow(R(), 1.4) * 60, th = R() * 6.283, ph = Math.acos(2 * R() - 1);
      const T = 15000 + 28000 * Math.pow(R(), 1.5);
      const L = Math.pow(R(), 5.0);
      list.push({ p: [rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph) * 0.8, rr * Math.sin(ph) * Math.sin(th)], c: warm(T, 0.25 + 9 * L), spike: 0.2 + 0.9 * L, size: 2.2 + 4.0 * L });
    }
    [[3, 2, -1, 46000, 34, 11], [-14, -5, 9, 36000, 22, 9], [17, 8, 12, 29000, 16, 8], [-6, 10, -14, 24000, 9, 6.5]].forEach(([x, y, z, T, k, sz]) => list.push({ p: [x, y, z], c: warm(T, k), spike: 1.6, size: sz }));
    this.cluster = new StarSprites(list, this.vol);
    this.scene.add(this.cluster);

    // ── embedded young stars (most hidden by dust), proplyds, jets ──
    const E = [], R2 = rng(2025);
    PILLARS.forEach((pl, q) => {
      const tip = V3(pl.tip), base = V3(pl.base);
      for (let i = 0; i < 3; i++) {
        const t = Math.pow(R2(), 1.4) * 0.35, c = tip.clone().lerp(base, t);
        c.add(new THREE.Vector3(R2() - 0.5, R2() - 0.5, R2() - 0.5).normalize().multiplyScalar(pl.rh * (0.5 + 0.6 * R2())));
        E.push({ p: c.toArray(), c: warm(2800 + 3000 * R2(), 0.25 + 0.9 * R2()), size: 1.8, flick: 0.5 + R2() * 2, phase: R2() });
      }
    });
    E.push({ p: [-62, 30, 88], c: warm(2600, 1.2), size: 2.6, flick: 3.1, phase: 0.3 });
    for (let i = 0; i < 70; i++) {
      const r = 80 + 420 * Math.cbrt(R2()), th = R2() * 6.283, ph = Math.acos(2 * R2() - 1);
      const L = Math.pow(R2(), 4);
      E.push({ p: [r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.8 + 20, r * Math.sin(ph) * Math.sin(th)], c: warm(3500 + 16000 * R2() * R2(), 0.06 + 2.2 * L), size: 1.3 + 1.4 * L });
    }
    for (let i = 0; i < 6; i++) {
      const r = 95 + 110 * R2(), th = R2() * 6.283, ph = 1.1 + R2() * 1.2;
      const p = new THREE.Vector3(r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.8 - 30, r * Math.sin(ph) * Math.sin(th));
      const dir = p.clone().normalize();
      E.push({ p: p.toArray(), c: [2.6, 1.3, 0.6], size: 2.4, flick: 0.8, phase: R2() });
      for (let k = 1; k < 7; k++) { const q = p.clone().addScaledVector(dir, k * 2.2); const f = Math.exp(-k * 0.5); E.push({ p: q.toArray(), c: [0.9 * f, 0.28 * f, 0.2 * f], size: 2.6 + k * 0.4 }); }
    }
    // Herbig–Haro jets: collimated, wiggling beams of dense beads + knots + bow shock; dusty disk at the source
    JETS.forEach((j, q) => {
      const ax0 = j.axis.clone(), len = j.len * 1.7;
      for (const sgn of [1, -1]) {
        const ax = ax0.clone().multiplyScalar(sgn * len);
        for (let k = 0; k < 260; k++) E.push({ p: j.src.toArray(), c: [0.30 * j.bright, 0.07 * j.bright, 0.06 * j.bright], size: 5.0, spike: -1, phase: k / 260, move: [ax.x, ax.y, ax.z, j.speed * 0.6] });
        const tip = j.src.clone().addScaledVector(ax0, sgn * len);
        E.push({ p: tip.toArray(), c: [0.7 * j.bright, 3.2 * j.bright, 2.8 * j.bright], size: 4.5, flick: 2.0, phase: q * 0.3 });
        E.push({ p: tip.clone().addScaledVector(ax0, sgn * -4).toArray(), c: [2.0, 0.7, 0.5], size: 3.5, flick: 1.3, phase: q });
      }
      E.push({ p: j.src.toArray(), c: warm(3200, 3.5 * j.bright), size: 3.2, flick: 3.0, phase: q * 0.4 });
      const u = new THREE.Vector3().crossVectors(ax0, new THREE.Vector3(0, 1, 0)).normalize(), w = new THREE.Vector3().crossVectors(ax0, u);
      for (let k = 0; k < 20; k++) { const a = k / 20 * 6.283, pp = j.src.clone().addScaledVector(u, Math.cos(a) * 6).addScaledVector(w, Math.sin(a) * 6); E.push({ p: pp.toArray(), c: [0.5, 0.2, 0.1], size: 1.7 }); }
    });
    this.young = new StarSprites(E, this.vol);
    this.scene.add(this.young);

    
    this.portals = [{ id: 'galaxy', to: 'galaxy', position: PORTAL_GALAXY.clone(), radius: 14, label: 'The Galaxy', gloss: 'home' }];

    const J = JETS[0], jp = J.src.clone().addScaledVector(J.axis, J.len * 0.85);
    const toC = jp.clone().normalize().multiplyScalar(-1), side = new THREE.Vector3().crossVectors(J.axis, toC).normalize();
    let jc = jp.clone().addScaledVector(toC, 60).addScaledVector(side, 60);
    for (const [a, b, c] of [[60, 60, 0], [40, -60, 0], [90, 80, 20], [120, -90, 30], [70, 0, 60]]) {
      const cand = jp.clone().addScaledVector(toC, a).addScaledVector(side, b).add(new THREE.Vector3(0, c, 0));
      if (structureDistance(cand) > 30) { jc = cand; break; }
    }
    this.presets = [
      { name: 'establishing', pos: [-250, 60, 600], target: [10, -130, -140], fov: 68, t: 6 },
      { name: 'pillars', pos: [-120, -40, 380], target: [10, -140, 80], fov: 55, t: 12 },
      { name: 'cavity', pos: [110, -20, 250], target: [0, 5, 0], fov: 55, t: 3 },
      { name: 'tip', pos: [-125, -75, -35], target: [-50, -125, 55], fov: 55, t: 9 },
      { name: 'globule', pos: [-112, 54, 159], target: [0, 5, 0], fov: 48, t: 5 },
      { name: 'curtain', pos: [-330, -38, 170], target: [60, -60, -220], fov: 62, t: 15 },
      { name: 'jet', pos: jc.toArray(), target: jp.toArray(), fov: 48, t: 8 },
    ];
  }

  enter() { return { position: new THREE.Vector3(-110, -30, 400), forward: new THREE.Vector3(0.2, -0.1, -1).normalize() }; }

  update(dt, t) {
    this.sky.material.uniforms.uTime.value = t;
    this.cluster.material.uniforms.uTime.value = t;
    this.young.material.uniforms.uTime.value = t;
  }
  post(t, ctx) { return { exposure: 1.0, bloom: 0.08, streak: 0.012, sat: 1.3, contrast: 1.12 }; }
}
