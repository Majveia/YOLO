// ─────────────────────────────────────────────────────────────────────────────
//  Starfield: stars at infinity with physically motivated colours and a
//  crisp, energy-conserving point spread (sharp core, faint halo). Realms may
//  use it as their distant sky. Options let a realm add a galactic band.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { BLACKBODY } from '../../shared/glsl.js';

export class Starfield extends THREE.Points {
  constructor({ count = 24000, seed = 1, band = 0.0, bandNormal = new THREE.Vector3(0, 1, 0), brightness = 1.0, radius = 1000, sizeScale = 1.0 } = {}) {
    let s = seed >>> 0;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const pos = new Float32Array(count * 3), mag = new Float32Array(count), temp = new Float32Array(count);
    const n = bandNormal.clone().normalize();
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      // uniform sphere, optionally squeezed toward a band (a galactic plane)
      v.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
      while (v.lengthSq() > 1 || v.lengthSq() < 1e-4) v.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1);
      v.normalize();
      if (band > 0 && rnd() < band) { const h = v.dot(n); v.addScaledVector(n, -h * (1 - 0.12 * rnd())).normalize(); }
      pos.set([v.x, v.y, v.z], i * 3);
      // magnitude: many faint, few bright (N(<m) ∝ 10^(0.35 m))
      mag[i] = Math.pow(rnd(), 6.5);
      // temperature: weighted toward cool stars, a few hot ones
      const r = rnd();
      temp[i] = r < 0.62 ? 3000 + 2800 * rnd() : r < 0.9 ? 5200 + 2500 * rnd() : 7500 + 17000 * Math.pow(rnd(), 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
    g.setAttribute('aTemp', new THREE.BufferAttribute(temp, 1));
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { uRadius: { value: radius }, uBright: { value: brightness }, uPx: { value: 1.0 }, uSize: { value: sizeScale } },
      vertexShader: /* glsl */ `
        uniform float uRadius, uBright, uPx, uSize;
        in float aMag; in float aTemp;
        out vec3 vCol; out float vCore;
        ${BLACKBODY}
        void main() {
          vec3 wp = cameraPosition + normalize(position) * uRadius;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          float b = 0.02 + 2.6 * aMag;                         // radiance of the star
          float px = clamp(1.6 + 3.2 * sqrt(aMag), 1.6, 6.0) * uPx * uSize;
          gl_PointSize = px * 2.0;
          // keep energy constant as the sprite grows: brightness spreads over area
          vCol = blackbody(aTemp) * b * uBright;
          vCore = px;
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        in vec3 vCol; in float vCore;
        layout(location = 0) out vec4 oColor;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(q, q) * vCore * vCore;   // r² in pixels
          float core = exp(-r2 * 0.9);            // sub-pixel sharp core
          float halo = exp(-sqrt(r2) * 0.9) * 0.08;
          float a = core + halo;
          if (a < 0.002) discard;
          oColor = vec4(vCol * a, 1.0);
        }`,
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    });
    super(g, m);
    this.frustumCulled = false;
    this.renderOrder = -900;
  }
  setPixelScale(px) { this.material.uniforms.uPx.value = px; }
}
