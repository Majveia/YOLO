// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the vessel · trails
//  World-space ribbons: two luminous wingtip ribbons and a soft engine wake.
//  Each emitter keeps a ring buffer of keys (time, position, emission, width)
//  committed at ≤ 90 Hz; every frame the polyline is refined with centripetal
//  Catmull–Rom (no cusps, no stair-steps), the head is pinned to the emitter,
//  and a camera-facing strip is built in the vertex shader. Strips are never
//  thinner than ~1.6 px (energy is conserved instead), fade near the camera,
//  and record the emission at the moment of passage, so a boost stays written
//  in the wake as it drifts away.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { pixelK } from './materials.js';

const VS = /* glsl */`
in vec3 aTan;
in vec4 aInfo;     // age (s), side (−1|1), distance from the head, kind (0 tip, 1 engine)
in vec2 aEm;       // emission, glow half-width at the moment of passage
uniform float uPxK, uScale;
uniform vec2 uLife;
uniform vec3 uShip;
out float vX;
out float vK;
out float vA;
out float vCf;
out vec3 vC;
void main() {
  vec3 P = position;
  vec3 V = cameraPosition - P;
  float dist = max(length(V), 1e-4);
  V /= dist;
  vec3 S = cross(aTan, V);
  float sl = length(S);
  S = sl > 1e-5 ? S / sl : normalize(cross(vec3(0.0001, 1.0, 0.0), V));
  float tip = 1.0 - step(0.5, aInfo.w);
  float a = clamp(aInfo.x / mix(uLife.y, uLife.x, tip), 0.0, 1.0);
  // a ribbon diffuses as it ages: it widens, and its light spreads with it
  float grow = tip > 0.5 ? 1.0 + 1.5 * a + 4.0 * a * a : 1.0 + 3.0 * a + 4.0 * a * a;
  float W = aEm.y * uScale * grow;
  float px = uPxK * dist;
  float wd = max(W, px * 1.6);
  P += S * aInfo.y * wd;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
  float fade = tip > 0.5 ? pow(1.0 - a, 1.5) * exp(-2.2 * a) : pow(1.0 - a, 2.4);
  float head = smoothstep(0.0, 0.05 * uScale, aInfo.z);
  // what streams past the camera dissolves first (scaled by how far the camera sits from the ship)
  float dShip = length(cameraPosition - uShip);
  // only the first quarter of the way back toward the lens may glow: nearer than that, perspective flings
  // a straight wake to the frame's edge like a kite string (arcs that swing wide of the lens stay far, and sing)
  float near = smoothstep(0.72 * dShip, 1.0 * dShip, dist);
  // a ribbon seen end-on (streaming straight at the lens) projects to a long hard line: let it whisper,
  // and let the arcs carved by a turn sing
  float axial = mix(0.3, 1.0, smoothstep(0.15, 0.55, sl));
  float I = aEm.x * fade * pow(grow, -0.6) * (W / wd) * head * near * axial;
  vec3 c0 = tip > 0.5 ? vec3(1.0, 0.8, 0.5) : vec3(0.62, 0.78, 1.0);
  vec3 c1 = tip > 0.5 ? vec3(1.0, 0.46, 0.2) : vec3(0.36, 0.48, 1.0);
  vC = mix(c0, c1, smoothstep(0.0, 0.6, a)) * I;
  vX = aInfo.y;
  vK = aInfo.w;
  vA = a;
  // the hot thread inside the glow: ~0.0025 half-width in the world, never under ~0.75 px
  vCf = clamp(max(0.0025 * uScale * (1.0 + a) / wd, 0.75 * px / wd), 0.02, 1.0);
}`;
const FS = /* glsl */`
precision highp float;
in float vX;
in float vK;
in float vA;
in float vCf;
in vec3 vC;
layout(location = 0) out vec4 oColor;
void main() {
  float x2 = vX * vX;
  float glow = exp(-x2 * 2.8) * (1.0 - x2);
  float prof = glow;
  if (vK < 0.5) {
    float c = vX / vCf;
    prof = exp(-c * c * 2.0) * (1.0 - smoothstep(0.0, 0.5, vA)) + glow * 0.22;
  }
  oColor = vec4(vC * prof, 1.0);
}`;

export class Trails {
  constructor({ hi = true, life = [2.4, 0.7] } = {}) {
    this.sub = hi ? 3 : 2;
    this.cap = 300;
    this.keyDt = 1 / 90;
    this.life = life;
    this.scale = 1;
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS,
      uniforms: { uPxK: { value: 0.002 }, uScale: { value: 1 }, uLife: { value: new THREE.Vector2(life[0], life[1]) }, uShip: { value: new THREE.Vector3() } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.object = new THREE.Group();
    this.object.name = 'vessel-trails';
    this.em = [0, 0, 1].map((kind) => this._emitter(kind));
    this._p = [];
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3();
  }
  _emitter(kind) {
    const maxS = (this.cap + 2) * this.sub + 2;
    const g = new THREE.BufferGeometry();
    const mk = (n) => new THREE.BufferAttribute(new Float32Array(maxS * 2 * n), n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', mk(3)); g.setAttribute('aTan', mk(3)); g.setAttribute('aInfo', mk(4)); g.setAttribute('aEm', mk(2));
    const idx = new Uint16Array((maxS - 1) * 6);
    for (let i = 0; i < maxS - 1; i++) { const a = i * 2; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6); }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.frustumCulled = false; mesh.renderOrder = 8;
    mesh.onBeforeRender = (renderer, scene, camera) => { this.material.uniforms.uPxK.value = pixelK(renderer, camera); };
    this.object.add(mesh);
    return { kind, g, maxS, kt: new Float64Array(this.cap), kp: new Float32Array(this.cap * 3), ke: new Float32Array(this.cap * 2), head: -1, n: 0, last: -1e9 };
  }
  reset() { for (const e of this.em) { e.n = 0; e.head = -1; e.last = -1e9; e.g.setDrawRange(0, 0); } }
  setScale(k) { this.scale = k; this.material.uniforms.uScale.value = k; }
  setLife(tip, engine) { this.life = [tip, engine]; this.material.uniforms.uLife.value.set(tip, engine); }

  // heads: [{ p: Vector3, e: emission, w: width }] for [tipL, tipR, engine]; ship: the ship's world position
  update(now, heads, ship) {
    if (ship) this.material.uniforms.uShip.value.copy(ship);
    for (let k = 0; k < 3; k++) {
      const e = this.em[k], h = heads[k];
      // teleport (portal) → start afresh
      if (e.n > 0) {
        const i = e.head * 3, dx = h.p.x - e.kp[i], dy = h.p.y - e.kp[i + 1], dz = h.p.z - e.kp[i + 2];
        if (dx * dx + dy * dy + dz * dz > 2500 * this.scale * this.scale || now < e.kt[e.head]) { e.n = 0; e.head = -1; e.last = -1e9; }
      }
      if (now - e.last >= this.keyDt) {
        e.head = (e.head + 1) % this.cap; e.n = Math.min(e.n + 1, this.cap); e.last = now;
        e.kt[e.head] = now; e.kp.set([h.p.x, h.p.y, h.p.z], e.head * 3); e.ke[e.head * 2] = h.e; e.ke[e.head * 2 + 1] = h.w;
      }
      this._build(e, now, h, this.life[e.kind]);
    }
  }
  _build(e, now, h, life) {
    // gather: the live head, then committed keys newest → oldest within the lifetime
    const P = this._p; P.length = 0;
    P.push([h.p.x, h.p.y, h.p.z, now, h.e, h.w]);
    for (let j = 0; j < e.n; j++) {
      const i = (e.head - j + this.cap) % this.cap, t = e.kt[i];
      if (j === 0 && now - t < 1e-4) continue;   // the head is this key
      P.push([e.kp[i * 3], e.kp[i * 3 + 1], e.kp[i * 3 + 2], t, e.ke[i * 2], e.ke[i * 2 + 1]]);
      if (now - t > life) break;
    }
    const N = P.length;
    if (N < 2) { e.g.setDrawRange(0, 0); return; }
    const pos = e.g.attributes.position.array, tan = e.g.attributes.aTan.array, inf = e.g.attributes.aInfo.array, em = e.g.attributes.aEm.array;
    const sub = this.sub, out = [];
    let S = 0;
    const put = (x, y, z, t, ee, w) => {
      if (S >= e.maxS) return;
      const o = S * 6;
      pos[o] = pos[o + 3] = x; pos[o + 1] = pos[o + 4] = y; pos[o + 2] = pos[o + 5] = z;
      const q = S * 8; inf[q] = inf[q + 4] = now - t; inf[q + 1] = -1; inf[q + 5] = 1; inf[q + 3] = inf[q + 7] = e.kind;
      const r = S * 4; em[r] = em[r + 2] = ee; em[r + 1] = em[r + 3] = w;
      S++;
    };
    for (let i = 0; i < N - 1; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(N - 1, i + 2)];
      // centripetal Catmull–Rom tangents (non-uniform), as in CatmullRomCurve3
      const d01 = Math.max(Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])), 1e-4);
      const d12 = Math.max(Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2])), 1e-4);
      const d23 = Math.max(Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2])), 1e-4);
      for (let k = 0; k < sub; k++) {
        const u = k / sub, u2 = u * u, u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        const c = [0, 0, 0];
        for (let a = 0; a < 3; a++) {
          let t1 = (p1[a] - p0[a]) / d01 - (p2[a] - p0[a]) / (d01 + d12) + (p2[a] - p1[a]) / d12;
          let t2 = (p2[a] - p1[a]) / d12 - (p3[a] - p1[a]) / (d12 + d23) + (p3[a] - p2[a]) / d23;
          t1 *= d12; t2 *= d12;
          c[a] = h00 * p1[a] + h10 * t1 + h01 * p2[a] + h11 * t2;
        }
        put(c[0], c[1], c[2], p1[3] + (p2[3] - p1[3]) * u, p1[4] + (p2[4] - p1[4]) * u, p1[5] + (p2[5] - p1[5]) * u);
      }
    }
    const L = P[N - 1]; put(L[0], L[1], L[2], L[3], L[4], L[5]);
    // tangents and distance from the head
    let along = 0;
    for (let s = 0; s < S; s++) {
      const a = Math.max(0, s - 1), b = Math.min(S - 1, s + 1);
      let tx = pos[a * 6] - pos[b * 6], ty = pos[a * 6 + 1] - pos[b * 6 + 1], tz = pos[a * 6 + 2] - pos[b * 6 + 2];
      const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      const o = s * 6; tan[o] = tan[o + 3] = tx; tan[o + 1] = tan[o + 4] = ty; tan[o + 2] = tan[o + 5] = tz;
      if (s > 0) along += Math.hypot(pos[o] - pos[o - 6], pos[o + 1] - pos[o - 5], pos[o + 2] - pos[o - 4]);
      inf[s * 8 + 2] = inf[s * 8 + 6] = along;
    }
    for (const k of ['position', 'aTan', 'aInfo', 'aEm']) {
      const at = e.g.attributes[k];
      at.clearUpdateRanges(); at.addUpdateRange(0, S * 2 * at.itemSize); at.needsUpdate = true;
    }
    e.g.setDrawRange(0, (S - 1) * 6);
  }
  dispose() { for (const e of this.em) e.g.dispose(); this.material.dispose(); }
}
