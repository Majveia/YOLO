// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · galaxy · the disk map, baked once on the GPU (pattern frame).
//  RGBA16F, mipmapped:  R old-star surface brightness · G young (OB) light ·
//  B diffuse Hα · A dust column (face-on optical depth, κ = 1).
//  Grand design: two log arms from the bar ends, dust lanes on their inner
//  (upstream) edge, young light and Hα just downstream, feathers/spurs sheared
//  out of the arms, flocculent dust, offset dust lanes on the bar's leading
//  edges, and a star-forming nuclear ring with a nuclear dust spiral.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { HASH, NOISE, COMMON } from '../../shared/glsl.js';
import { G, MODEL_GLSL } from './model.js';

const VS = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FS = /* glsl */ `
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 oColor;
uniform float uExt;
${HASH}
${NOISE}
${COMMON}
${MODEL_GLSL}
float gauss(float x, float s) { return exp(-0.5 * x * x / (s * s)); }
float agauss(float x, float sl, float sr) { float s = x < 0.0 ? sl : sr; return exp(-0.5 * x * x / (s * s)); }

void main() {
  vec2 q = (vUv * 2.0 - 1.0) * uExt;
  float r = length(q);
  float phi = atan(q.y, q.x);
  float lr = log(max(r, 1.0) / R0A);
  float env = smoothstep(R0A * 0.8, R0A * 1.45, r) * (1.0 - smoothstep(1000.0, 1420.0, r));
  float taper = 1.0 - smoothstep(940.0, 1470.0, r);
  float ell = r / SINP;                                   // arc length along a log spiral

  // feathers: open log spirals (pitch ≈ 40°), warped, sheared out of each arm downstream
  float fw = (fbm3(vec3(q / 70.0, 3.3)) - 0.5) * 0.9;
  float fcv = (phi + lr * 1.19) * 44.0 / 6.28318531 + fw;
  float fid = mod(floor(fcv), 44.0);
  float ffr = fract(fcv) - 0.5;
  float fprof = exp(-ffr * ffr / 0.010);
  float fil = ridged(vec3(q / 7.0, 6.1));

  float dY = fract(fcv - 0.22) - 0.5;
  float fprofY = exp(-dY * dY / 0.03);                    // young spurs ride just beside the dust feathers

  float young = 0.0, hii = 0.0, lane = 0.0, armOld = 0.0, feathD = 0.0, feathY = 0.0;
  for (int k = 0; k < 4; k++) {
    // arms 0,1 are the grand-design pair; 2,3 are branches that split off each arm in the outer disk
    float fk = float(k - (k / 2) * 2);
    float br = float(k / 2);
    float rb = 470.0 + 170.0 * fk;
    float bw = br * smoothstep(rb, rb + 110.0, r) * (0.55 + 0.45 * fk);
    if (br > 0.5 && bw < 1e-3) continue;
    float split = br * 0.30 * 3.14159265 * smoothstep(rb, rb + 520.0, r);
    float u = wrapPi(phi - armAngle(r, fk) - split) / 3.14159265;
    float s = u * 3.14159265 * r * SINP;
    // the two arms are not twins: arm 0 grows outward, arm 1 hands its outer half to its branch
    float asym = br > 0.5 ? 1.0 : (fk < 0.5 ? 1.0 + 0.3 * smoothstep(450.0, 900.0, r) : 1.0 - 0.55 * smoothstep(620.0, 1000.0, r));
    float w8 = (br > 0.5 ? bw : 1.0) * asym;
    float nA = fbm3(vec3(ell / 230.0, 1.3 + 4.0 * fk + 9.0 * br, 2.2));
    float seg = smoothstep(0.22, 0.62, noise(vec3(ell / 85.0, 3.1 + 2.0 * fk + 5.0 * br, 1.7)));
    float strength = env * w8 * (0.12 + 1.5 * smoothstep(0.3, 0.72, nA)) * (0.4 + 0.8 * seg);
    float laneS = env * w8 * (0.55 + 0.6 * smoothstep(0.3, 0.7, nA));
    float n2 = noise(vec3(s / 8.0, ell / 17.0, 5.1 + 3.0 * fk + 5.0 * br));
    float n3 = noise(vec3(s / 4.0, ell / 7.0, 8.4 + 2.0 * fk + 4.0 * br));
    float rid = ridged(vec3(s / 6.5, ell / 36.0, 9.2 + 4.0 * fk + 3.0 * br));
    float bead = smoothstep(0.35, 0.75, noise(vec3(s / 22.0, ell / 70.0, 2.7 + 5.0 * fk + 7.0 * br)));
    float cloud = pow(smoothstep(0.5, 0.86, noise(vec3(s / 30.0, ell / 58.0, 4.4 + 6.0 * fk + 2.0 * br))), 1.5);
    float wig = (fbm3(vec3(ell / 80.0, 7.7 + fk + 3.0 * br, 0.5)) - 0.5) * 0.05;
    float wd = 1.0 + 0.8 * (fbm3(vec3(ell / 150.0, 3.0 + fk, 7.0 + br)) - 0.5);      // the arm breathes in width
    armOld += gauss(u + 0.04, 0.11 * wd) * env * w8;
    lane += agauss(u + 0.075 * wd + wig, 0.012, 0.026 * wd) * (0.3 + 1.5 * rid) * laneS;
    young += agauss(u + 0.03, 0.03, 0.2 * wd) * (0.1 + 1.2 * n2 * n2 * (0.5 + 1.0 * n3)) * (0.25 + 1.1 * bead + 2.6 * cloud) * strength;
    hii += agauss(u + 0.03, 0.03, 0.12 * wd) * pow(n2 * (0.5 + n3), 2.5) * 3.0 * (0.15 + 0.9 * bead + 2.2 * cloud) * strength;
    vec3 hf = hash33(vec3(fid, fk + 1.0 + 2.0 * br, 7.0));
    float Lf = mix(0.12, 0.46, hf.y);
    float fm = step(0.3, hf.x) * smoothstep(-0.03, 0.035, u) * (1.0 - smoothstep(0.45 * Lf, Lf, u)) * env * w8;
    feathD += fprof * fm * (0.35 + hf.z) * (0.3 + 1.2 * fil);
    feathY += fprofY * fm * (0.2 + 0.8 * hf.z) * (0.3 + 1.2 * n3) * smoothstep(0.38, 0.72, noise(vec3(q / 48.0, 7.0 + fk + 3.0 * br)));
  }

  // flocculent dust: sheared ridged filaments everywhere in the inner disk
  float flo = ridged(vec3(rot2(q, 0.3 * sin(lr * 3.0)) / vec2(34.0, 18.0), 1.7));
  float flo2 = ridged(vec3(rot2(q, 0.5 + 0.3 * sin(lr * 5.0)) / vec2(11.0, 6.0), 5.3));
  float floc = (flo * flo * (0.5 + 0.9 * fil) + 0.7 * flo2 * flo2 * flo2) * exp(-r / 620.0) * (0.35 + 1.2 * min(armOld, 1.0));
  float mottle = 0.62 + 0.76 * fbm3(vec3(q / 55.0, 4.2));

  // bar frame: offset dust lanes on the bar's leading edges, nuclear ring and nuclear dust spiral
  vec2 qb = rot2(q, -PHI0);
  float ax = abs(qb.x), sx = qb.x >= 0.0 ? 1.0 : -1.0;
  float yl = sx * (0.05 * RBAR + 0.12 * ax - 0.00018 * ax * ax);
  float barLane = gauss(qb.y - yl, 2.8 + 0.035 * ax) * smoothstep(NRING * 0.8, NRING * 1.6, ax) * (1.0 - smoothstep(RBAR * 0.85, RBAR * 1.2, ax));
  barLane *= 0.45 + 1.1 * ridged(vec3(qb / vec2(14.0, 5.0), 4.4));
  float ring = gauss(r - NRING, 3.4) * (0.6 + 0.6 * noise(vec3(q / 9.0, 2.0)));
  float nchi = phi + log(max(r, 0.5) / NRING) * 2.4;
  float nsp = pow(0.5 + 0.5 * cos(2.0 * nchi + 0.5), 4.0) * smoothstep(2.5, 9.0, r) * (1.0 - smoothstep(NRING * 0.8, NRING * 1.15, r));
  nsp *= 0.4 + 1.2 * ridged(vec3(q / 4.0, 3.0));
  // the inner pseudo-ring where the arms leave the bar
  float iring = gauss(r - R0A * 1.02, 9.0) * (0.5 + 0.8 * fbm3(vec3(q / 25.0, 9.0)));

  float expd = exp(-r / RDISK);
  float desert = mix(0.28, 1.0, smoothstep(0.35 * R0A, 1.1 * R0A, r));
  float laneC = min(lane + barLane, 1.0);
  float old = 0.5 * expd * desert * mottle * (0.26 + 1.45 * min(armOld, 1.2)) * (1.0 - 0.5 * laneC) * taper;
  float radY = (0.45 + 0.55 * smoothstep(180.0, 520.0, r)) * (1.0 - 0.35 * smoothstep(850.0, 1300.0, r));
  float yl2 = 0.38 * (young + 0.45 * feathY) * radY * taper + 0.06 * iring + 0.6 * ring;
  float h2 = 0.09 * hii * radY + 0.02 * iring * fil + 0.9 * ring * pow(noise(vec3(q / 3.5, 8.0)), 3.0) * 2.5;
  float dust = (4.2 * lane + 1.4 * feathD + 0.9 * floc + 2.4 * barLane + 1.6 * nsp + 0.25 * iring) * taper;
  oColor = vec4(old, yl2, h2, dust);
}`;

export function bakeDiskMap(renderer, noise, size) {
  const rt = new THREE.WebGLRenderTarget(size, size, {
    type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true,
    wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
  });
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS,
    uniforms: { uNoise: { value: noise }, uExt: { value: G.EXT } }, depthTest: false, depthWrite: false,
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(mesh);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  geo.dispose(); mat.dispose();
  return rt;
}
