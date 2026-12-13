// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · motes: a wrapping field of faint dust around the camera that
//  streaks along the craft's motion, so speed is felt even in empty space.
//  Each mote is a short line: the head sits where it is, the tail trails back
//  along the velocity in view space; both fade at the edges of the field.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

const VS = /* glsl */ `
uniform vec3 uCam;
uniform vec3 uTail;       // world-space streak (velocity × exposure, capped)
uniform float uBox;       // field size
uniform float uTime;
in float aEnd;            // 0 head, 1 tail
in float aSeed;
out float vA;
out float vEnd;
void main() {
  vec3 p = position * uBox;                         // 0..box
  // gentle drift so the field is alive even at rest
  p += vec3(sin(uTime * 0.07 + aSeed * 40.0), cos(uTime * 0.05 + aSeed * 23.0), sin(uTime * 0.06 + aSeed * 71.0)) * 0.6;
  vec3 rel = mod(p - uCam, uBox) - 0.5 * uBox;      // wrap around the camera
  vec3 w = uCam + rel - uTail * aEnd;
  float d = length(rel) / (0.5 * uBox);
  float edge = smoothstep(1.0, 0.55, d) * smoothstep(0.02, 0.12, d);
  // a fast mote spreads its light along its streak
  vA = edge / (1.0 + length(uTail) / (0.012 * uBox));
  vEnd = aEnd;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const FS = /* glsl */ `
precision highp float;
uniform vec3 uTint;
uniform float uAmount;
in float vA;
in float vEnd;
layout(location = 0) out vec4 oColor;
void main() {
  float a = vA * uAmount * mix(1.0, 0.0, vEnd);
  oColor = vec4(uTint * a, 1.0);
}`;

export class Dust extends THREE.LineSegments {
  constructor(count = 1400, seed = 3) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 6), end = new Float32Array(count * 2), sd = new Float32Array(count * 2);
    let s = seed * 9301 + 49297;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < count; i++) {
      const x = rnd(), y = rnd(), z = rnd(), k = rnd();
      pos.set([x, y, z, x, y, z], i * 6);
      end[i * 2] = 0; end[i * 2 + 1] = 1;
      sd[i * 2] = k; sd[i * 2 + 1] = k;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS,
      uniforms: {
        uCam: { value: new THREE.Vector3() }, uTail: { value: new THREE.Vector3() }, uBox: { value: 60 },
        uTime: { value: 0 }, uTint: { value: new THREE.Color(1, 0.9, 0.75) }, uAmount: { value: 0 },
      },
      transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    });
    super(g, m);
    this.frustumCulled = false;
    this.renderOrder = 5;
  }
  // box: field size in realm units; amount: brightness (0 hides)
  update(camPos, vel, t, { box = 60, tint = null, amount = 1, streak = 0.06 } = {}) {
    const u = this.material.uniforms;
    u.uCam.value.copy(camPos); u.uTime.value = t; u.uBox.value = box;
    u.uTail.value.copy(vel).multiplyScalar(streak);
    const L = u.uTail.value.length(), cap = box * 0.045;
    if (L > cap) u.uTail.value.multiplyScalar(cap / L);
    if (tint) u.uTint.value.copy(tint);
    u.uAmount.value = amount;
    this.visible = amount > 0.002;
  }
}
