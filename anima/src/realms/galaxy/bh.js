// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · galaxy · the central black hole (the portal to its own realm).
//  A camera-facing billboard whose pixels integrate Schwarzschild null geodesics
//  (x'' = −1.5·h²·x / r⁵, units of r_s): the thin accretion disk's far side is
//  lensed over the shadow, the photon ring emerges from multiple crossings,
//  light is Doppler-beamed (g⁴) and gravitationally redshifted, colours from
//  blackbody(g·T). Premultiplied output: the shadow occludes what lies behind.
//  A small depth-only disk hides the stars behind the shadow.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { HASH, NOISE, BLACKBODY } from '../../shared/glsl.js';

const VS = /* glsl */ `
uniform float uSize;
out vec3 vWp;
void main() {
  vec3 f = normalize(cameraPosition);
  vec3 ax = abs(f.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 rt = normalize(cross(ax, f)), up = cross(f, rt);
  vWp = (rt * position.x + up * position.y) * uSize;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0);
}`;

const FS = /* glsl */ `
precision highp sampler3D;
uniform float uRs, uRin, uRout, uTime, uGain, uSize;
uniform vec3 uN;
in vec3 vWp;
layout(location = 0) out vec4 oColor;
${HASH}
${NOISE}
${BLACKBODY}
void main() {
  vec3 ro = cameraPosition / uRs, rd = normalize(vWp - cameraPosition);
  float R = uSize / uRs * 1.25;
  float b = dot(ro, rd), c = dot(ro, ro) - R * R, D = b * b - c;
  if (D < 0.0) discard;
  float tEnter = max(-b - sqrt(D), 0.0);
  vec3 x = ro + rd * tEnter, v = rd;
  float h2 = dot(cross(x, v), cross(x, v));
  vec3 col = vec3(0.0); float Tr = 1.0; bool cap = false, esc = false;
  vec3 e1 = normalize(cross(uN, abs(uN.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 e2 = cross(uN, e1);
  for (int i = 0; i < 240; i++) {
    float r2 = dot(x, x), r = sqrt(r2);
    if (r < 1.0) { cap = true; break; }
    if (r > R && dot(x, v) > 0.0) { esc = true; break; }
    float dt = clamp(0.07 * r, 0.015, 1.5);
    vec3 a = -1.5 * h2 * x / (r2 * r2 * r);
    vec3 xn = x + v * dt + 0.5 * a * dt * dt;
    float s0 = dot(x, uN), s1 = dot(xn, uN);
    if (s0 * s1 < 0.0) {
      vec3 xc = mix(x, xn, s0 / (s0 - s1));
      float rc = length(xc);
      if (rc > uRin && rc < uRout) {
        float q = uRin / rc;
        float prof = q * q * q * (1.0 - sqrt(q));
        float Te = 21000.0 * pow(q, 0.75) * pow(max(1.0 - sqrt(q), 0.0), 0.25);
        vec3 ph = normalize(cross(uN, xc));
        float beta = sqrt(0.5 / max(rc - 1.0, 0.5));
        float gam = inversesqrt(1.0 - beta * beta);
        float ct = dot(ph, -normalize(v));
        float g = sqrt(1.0 - 1.0 / rc) / (gam * (1.0 - beta * ct));
        float az = atan(dot(xc, e2), dot(xc, e1));
        float om = 1.6 * pow(uRin / rc, 1.5);
        float n = noise(vec3(log(rc) * 7.0, (az - om * uTime) * 2.5, 1.3)) * 0.6 + noise(vec3(log(rc) * 19.0, (az - om * uTime) * 6.0, 4.1)) * 0.4;
        float edge = smoothstep(uRin, uRin * 1.15, rc) * (1.0 - smoothstep(uRout * 0.6, uRout, rc));
        float I = uGain * prof * 7.0 * pow(g, 4.0) * (0.45 + 1.1 * n) * edge;
        float al = clamp(0.25 + 3.0 * prof * 9.0, 0.0, 0.92) * edge;
        col += Tr * al * blackbody(max(Te * g, 1700.0)) * I;
        Tr *= 1.0 - al;
      }
    }
    vec3 an = -1.5 * h2 * xn / pow(dot(xn, xn), 2.5);
    v = normalize(v + 0.5 * (a + an) * dt);
    x = xn;
    if (Tr < 0.01) break;
  }
  float alpha = (cap || !esc) ? 1.0 : 1.0 - Tr;
  // soft edge of the billboard (no lensing beyond it)
  float rr = length(vWp) / uSize;
  float fade = 1.0 - smoothstep(0.85, 1.0, rr);
  oColor = vec4(col * fade, alpha * fade);
}`;

export function buildBlackHole({ noise, rs = 0.35, rin = 3.0, rout = 14.0, normal = new THREE.Vector3(0.25, 1, 0.12).normalize() }) {
  const size = rout * rs * 1.25;
  const geo = new THREE.PlaneGeometry(2, 2);
  const U = {
    uRs: { value: rs }, uRin: { value: rin }, uRout: { value: rout }, uTime: { value: 0 }, uGain: { value: 1 },
    uSize: { value: size }, uN: { value: normal }, uNoise: { value: noise },
  };
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, uniforms: U,
    transparent: true, depthWrite: false, depthTest: false, // coplanar with the depth-only shadow disk: no z-fight
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  const quad = new THREE.Mesh(geo, m);
  quad.frustumCulled = false;
  quad.renderOrder = -550;
  // depth-only shadow: stars behind the hole are hidden, stars in front still shine
  const sg = new THREE.CircleGeometry(2.55 * rs, 48);
  const sm = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: /* glsl */ `void main() {
      vec3 f = normalize(cameraPosition);
      vec3 ax = abs(f.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
      vec3 rt = normalize(cross(ax, f)), up = cross(f, rt);
      gl_Position = projectionMatrix * viewMatrix * vec4(rt * position.x + up * position.y, 1.0); }`,
    fragmentShader: /* glsl */ `layout(location = 0) out vec4 oColor; void main() { oColor = vec4(0.0); }`,
    colorWrite: false, depthWrite: true, depthTest: true,
  });
  const shadow = new THREE.Mesh(sg, sm);
  shadow.frustumCulled = false;
  shadow.renderOrder = -560;
  const group = new THREE.Group();
  group.add(shadow, quad);
  group.userData = { U, size, rs };
  return group;
}
