// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the vessel · materials
//  Physically based where it pays (MeshPhysicalMaterial + injected GLSL):
//    hull   black enamel over engine-turned metal, clear-coated, inlaid with
//           gold tracery (chine and spine lines, a lancet arcade, a belly rose)
//    gold   polished gold for spars, collar, halo, bezel
//    glass  thin-film sails in leaded panes: per-pane film thickness, gold ribs,
//           light carried along the veins, forward-scattered key light
//    gem    a marquise of high-index crystal; the seed of light is computed per
//           facet along the refracted ray, so every facet shows it displaced
//  plus custom shaders for the rose-window ion grid, the plume and the lamps.
//  Output is linear HDR radiance (the engine tonemaps).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { HASH, NOISE, COMMON } from '../shared/glsl.js';
import { HUB, RIB_ENDS, RINGS } from './shape.js';

// thinFilm() from the shared chunk, safe to include beside three's own `common` chunk
const THIN_FILM = '#ifndef TAU\n#define TAU 6.28318530718\n#endif\n' + COMMON.match(/vec3 thinFilm[^\n]*\n/)[0];
const f = (x) => (+x).toFixed(5);

const VGLSL = /* glsl */`
float aaLine(float d, float w) {           // energy-conserving, never thinner than a pixel
  float aa = max(fwidth(d), 1e-6);
  float ww = max(w, aa);
  return (w / ww) * (1.0 - smoothstep(ww - 0.5 * aa, ww + 0.5 * aa, d));
}
vec3 bumpN(vec3 p, vec3 n, float h, float face) {   // analytic height → perturbed normal
  vec3 sx = dFdx(p), sy = dFdy(p);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - grad);
}
`;

const GOLD = new THREE.Color().setRGB(1.0, 0.74, 0.33, THREE.LinearSRGBColorSpace);

function inject(mat, key, uniforms, { vpars = '', vmain = '', fpars = '', after = {}, replace = {} }) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vpars)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vmain);
    let fs = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + fpars);
    for (const k in after) fs = fs.replace(`#include <${k}>`, `#include <${k}>\n${after[k]}`);
    for (const k in replace) fs = fs.replace(`#include <${k}>`, replace[k]);
    sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => 'anima-vessel-' + key;
  return mat;
}

// ── hull ────────────────────────────────────────────────────────────────────
export function hullMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color().setRGB(0.034, 0.038, 0.052, THREE.LinearSRGBColorSpace),
    metalness: 0.55, roughness: 0.3, clearcoat: 1.0, clearcoatRoughness: 0.045, ior: 1.5,
  });
  return inject(m, 'hull', U, {
    vpars: 'attribute vec3 aHull;\nvarying vec3 vHull;\nvarying vec3 vObj;',
    vmain: 'vHull = aHull; vObj = position;',
    fpars: /* glsl */`
      uniform float uTime, uWave, uGlow, uRim, uEngrave;
      uniform vec3 uRimCol;
      varying vec3 vHull;
      varying vec3 vObj;
      ${VGLSL}
      float lancetD(vec2 p, float b, float jamb) {      // an equilateral pointed arch on jambs
        float apex = 1.7320508 * b;
        if (p.y >= 0.0) {
          if (p.y > apex) return length(p - vec2(0.0, apex));
          vec2 c = vec2(p.x >= 0.0 ? -b : b, 0.0);
          return abs(length(p - c) - 2.0 * b);
        }
        return length(vec2(abs(p.x) - b, max(-p.y - jamb, 0.0)));
      }
      float roseD(vec2 p, float R) {                     // an eight-foiled rose
        float r = length(p), seg = PI2 / 8.0;
        float af = abs(mod(atan(p.y, p.x), seg) - 0.5 * seg);
        vec2 q = r * vec2(cos(af), sin(af));
        float d = min(abs(r - R), abs(r - 0.36 * R));
        return min(d, abs(length(q - vec2(0.67 * R, 0.0)) - 0.27 * R));
      }
      vec2 hullTracery(vec3 h, vec3 o) {
        float sig = h.x, chine = h.y, keel = h.z, u = abs(sig), z = o.z;
        float top = step(u, chine), bot = 1.0 - top;
        float g = aaLine(abs(u - chine), 0.0023) * smoothstep(-0.432, -0.41, z);
        g = max(g, aaLine(u, 0.0017) * clamp(smoothstep(-0.012, 0.0, z) + smoothstep(-0.42, -0.39, z) * (1.0 - smoothstep(-0.282, -0.27, z)), 0.0, 1.0));
        float k = clamp(floor((z - 0.045) / 0.072 + 0.5), 0.0, 3.0);
        vec2 lp = vec2(z - (0.045 + 0.072 * k), (chine - u) - 0.012);
        float ld = min(lancetD(lp, 0.025, 0.007), length(vec2(lp.x, max(max(-lp.y - 0.007, lp.y - 0.027), 0.0))));   // twin lights under one arch
        g = max(g, aaLine(ld, 0.0014) * top);
        float kd = keel - u;
        g = max(g, aaLine(kd, 0.0015) * bot * smoothstep(-0.4, -0.36, z) * smoothstep(0.036, 0.04, abs(z + 0.14)));
        g = max(g, aaLine(roseD(vec2(z + 0.14, (sig >= 0.0 ? 1.0 : -1.0) * kd), 0.032), 0.0014) * bot);
        float dc = length(vec2(z + 0.14, u * 0.6));
        float wave = exp(-pow((dc - uWave) / 0.055, 2.0));
        return vec2(g, g * (0.5 + 2.4 * wave));
      }`,
    after: {
      color_fragment: 'vec2 vFil = hullTracery(vHull, vObj); float vGold = vFil.x;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.74, 0.33), vGold);',
      roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, 0.24, vGold);',
      metalnessmap_fragment: 'metalnessFactor = mix(metalnessFactor, 1.0, vGold);',
      normal_fragment_maps: /* glsl */`{
        // engine-turned guilloché under the enamel (the clear coat stays smooth), faded before it can alias
        float ph = vHull.x * 260.0 + 0.45 * sin(vObj.z * 70.0);
        float amp = uEngrave * (1.0 - smoothstep(0.16, 0.4, fwidth(ph))) * (1.0 - vGold);
        normal = bumpN(-vViewPosition, normal, amp * 0.00011 * sin(PI2 * ph), faceDirection);
      }`,
      emissivemap_fragment: /* glsl */`{
        float vnv = saturate(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += vec3(1.0, 0.68, 0.32) * vFil.y * uGlow;
        totalEmissiveRadiance += uRimCol * pow(1.0 - vnv, 4.0) * uRim;
      }`,
    },
  });
}

// ── gold ────────────────────────────────────────────────────────────────────
export function goldMaterial(rough = 0.2) {
  return new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: rough, side: THREE.DoubleSide, emissive: new THREE.Color(0, 0, 0) });
}

// ── wing glass ──────────────────────────────────────────────────────────────
export function glassMaterial(U) {
  const ang = RIB_ENDS.map(([x, z]) => Math.atan2(z - HUB[1], x - HUB[0]));
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x000000, metalness: 0, roughness: 0.05, ior: 1.5,
    iridescence: 1.0, iridescenceIOR: 1.42, iridescenceThicknessMinimum: 230, iridescenceThicknessMaximum: 520,
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  m.forceSinglePass = true;
  return inject(m, 'glass', U, {
    vpars: 'attribute vec4 aWing;\nvarying vec4 vWing;',
    vmain: 'vWing = aWing;',
    fpars: /* glsl */`
      uniform float uTime, uWave, uSheen, uVein;
      uniform vec3 uKeyDir, uKeyCol;
      varying vec4 vWing;
      ${VGLSL}
      ${HASH}
      ${THIN_FILM}
      const vec2 HUBP = vec2(${f(HUB[0])}, ${f(HUB[1])});
      const vec2 RIBE[6] = vec2[6](${RIB_ENDS.map(([x, z]) => `vec2(${f(x)}, ${f(z)})`).join(', ')});
      const float RIBA[6] = float[6](${ang.map(f).join(', ')});
      const vec3 RINGR = vec3(${RINGS.map(f).join(', ')});
      float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
      float triW(float x) { return abs(fract(x) - 0.5) * 2.0; }
      // fan-vault veins: ribs from the springing point to the cusps, concentric liernes, rims
      float wingVeins(vec4 w, out float cell, out float dmin, out float r) {
        vec2 p = w.xy, hp = p - HUBP;
        r = length(hp);
        float d = 1e3;
        for (int k = 0; k < 6; k++) d = min(d, sdSeg(p, HUBP, RIBE[k]));
        float dr = min(min(abs(r - RINGR.x), abs(r - RINGR.y)), abs(r - RINGR.z));
        float dte = (1.0 - w.z) * w.w, dle = w.z * w.w;
        float v = max(max(aaLine(d, 0.0026), aaLine(dr, 0.0018)), max(aaLine(dte, 0.0024), aaLine(dle, 0.003)));
        float a = atan(hp.y, hp.x), sec = 0.0;
        for (int k = 0; k < 6; k++) sec += step(RIBA[k], a);
        cell = sec * 4.0 + step(RINGR.x, r) + step(RINGR.y, r) + step(RINGR.z, r);
        dmin = min(min(d, dr), min(dte, dle));
        return v;
      }`,
    after: {
      color_fragment: /* glsl */`
        float vCell, vDmin, vR;
        float vVein = wingVeins(vWing, vCell, vDmin, vR);
        float vTf = triW(0.36 + 0.26 * hash12(vec2(vCell, 1.3)) + 0.35 * vR + 0.05 * sin(uTime * 0.37 + vCell * 1.7 + vWing.x * 11.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.74, 0.33), vVein);`,
      roughnessmap_fragment: 'roughnessFactor = mix(roughnessFactor, 0.26, vVein);',
      metalnessmap_fragment: 'metalnessFactor = mix(metalnessFactor, 1.0, vVein);',
      normal_fragment_maps: /* glsl */`{
        // leaded panes: each pane bulges a little, by its own amount; faded before it can alias
        float pill = smoothstep(0.0, 0.03, vDmin);
        float hh = pill * (0.0005 + 0.0009 * hash12(vec2(vCell, 2.3))) * (1.0 - smoothstep(0.004, 0.012, fwidth(vDmin)));
        normal = bumpN(-vViewPosition, normal, hh, faceDirection);
      }`,
      emissivemap_fragment: /* glsl */`{
        vec3 V = normalize(vViewPosition);
        float nv = abs(dot(normal, V));
        vec3 L = normalize((viewMatrix * vec4(uKeyDir, 0.0)).xyz);
        vec3 film = thinFilm((vTf * 0.8 + 0.1) * (0.72 + 0.28 * nv));   // thinner at grazing: the hue slides as the sail turns
        film = mix(vec3(1.0, 0.84, 0.6), film, 0.4);      // champagne: the film's hue rides on pale gold, never a candy rainbow
        float fr = pow(1.0 - nv, 3.0);
        float wv = exp(-pow((vR - uWave) / 0.07, 2.0));
        float pane = 1.0 - vVein;
        vec3 Rv = reflect(-V, normal);
        float lobe = pow(saturate(dot(Rv, L)), 6.0);
        // clear panes: a sheen only towards grazing, and light bleeding in from the gold leading
        totalEmissiveRadiance += pane * film * uSheen * (0.006 + 0.2 * fr + 0.05 * wv);
        totalEmissiveRadiance += pane * uKeyCol * film * lobe * 0.05;
        totalEmissiveRadiance += pane * vec3(1.0, 0.6, 0.26) * uVein * exp(-vDmin / 0.006) * (0.045 + 0.2 * wv);
        // against the light the panes burn like a rose window
        float behind = step(dot(normal, L), 0.0);
        float fwd = pow(saturate(dot(-V, L)), 8.0);
        vec3 stain = mix(vec3(1.0, 0.4, 0.1), vec3(1.0, 0.76, 0.36), hash12(vec2(vCell, 5.1)));          // amber to gold, pane by pane
        stain = mix(stain, vec3(0.9, 0.3, 0.24), step(0.84, hash12(vec2(vCell, 7.7))));                // now and then a garnet
        totalEmissiveRadiance += pane * uKeyCol * stain * behind * (0.002 + 0.1 * fwd);
        totalEmissiveRadiance += vec3(1.0, 0.68, 0.32) * vVein * uVein * (0.7 + 2.6 * wv);
      }`,
      lights_physical_fragment: /* glsl */`
        #ifdef USE_IRIDESCENCE
          material.iridescenceThickness = mix(iridescenceThicknessMinimum, iridescenceThicknessMaximum, vTf);
          material.iridescence = 0.5 * (1.0 - vVein);
        #endif`,
    },
    replace: {
      opaque_fragment: /* glsl */`
        float vFres = 0.04 + 0.96 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 5.0);
        gl_FragColor = vec4(outgoingLight, mix(0.1 + 0.6 * vFres, 1.0, vVein));`,
    },
  });
}

// ── the gem and its seed of light ────────────────────────────────────────────
export function gemMaterial(U) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x000000, metalness: 0, roughness: 0.03, ior: 2.1,
    iridescence: 0.12, iridescenceIOR: 1.9, iridescenceThicknessMinimum: 260, iridescenceThicknessMaximum: 720,
    flatShading: true, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  return inject(m, 'gem', U, {
    fpars: 'uniform vec3 uCoreW, uCoreAx, uCoreCol, uKeyDir, uKeyCol;\nuniform float uCoreI;\n' + THIN_FILM,
    after: {
      emissivemap_fragment: /* glsl */`{
        vec3 pv = -vViewPosition;
        vec3 I = normalize(pv);
        vec3 cv = (viewMatrix * vec4(uCoreW, 1.0)).xyz;
        vec3 ax = normalize((viewMatrix * vec4(uCoreAx, 0.0)).xyz);
        vec3 Rr = refract(I, normal, 0.47);
        if (dot(Rr, Rr) < 1e-4) Rr = reflect(I, normal);
        vec3 rel = cv - pv;
        vec3 q = rel - Rr * max(dot(rel, Rr), 0.0);
        float al = dot(q, ax);
        vec3 pe = q - ax * al;
        float d2 = dot(pe, pe) + al * al * 0.2;           // a seed: drawn out along the keel
        float hot = exp(-d2 / 7.0e-5);
        float halo = 1.0 / (1.0 + d2 / 4.0e-4);
        totalEmissiveRadiance += uCoreCol * uCoreI * (hot * 2.4 + halo * 0.22 + 0.03);
        // flat facets catch a soft studio and the key: each facet one crisp value, so the cut reads
        vec3 Rw = normalize((vec4(reflect(I, normal), 0.0) * viewMatrix).xyz);
        float Fg = 0.17 + 0.83 * pow(1.0 - saturate(dot(normal, -I)), 5.0);
        vec3 studio = uKeyCol * (pow(saturate(dot(Rw, uKeyDir)), 40.0) * 0.25 + pow(saturate(dot(Rw, uKeyDir)), 5.0) * 0.035)
                    + vec3(0.3, 0.36, 0.5) * pow(saturate(Rw.y), 2.0) * 0.07;
        totalEmissiveRadiance += studio * Fg * 2.0;
        // fire: the heart's light split by the cut, a different hue per facet
        vec3 fire = thinFilm(dot(normal, vec3(0.31, 0.57, 0.76)) * 3.0 + 0.2);
        totalEmissiveRadiance += fire * uCoreCol * uCoreI * (hot * 0.5 + halo * 0.04);
      }`,
    },
    replace: {
      opaque_fragment: /* glsl */`
        float vFres = 0.17 + 0.83 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 5.0);
        gl_FragColor = vec4(outgoingLight, saturate(0.32 + vFres));`,
    },
  });
}

// ── rose-window ion grid (blue-white plasma behind gold tracery) ─────────────
export function roseMaterial(U, noise, radius) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uTime: U.uTime, uPower: { value: 1 }, uRot: { value: 0 }, uNoise: { value: noise } },
    vertexShader: /* glsl */`
      out vec2 vP;
      void main() { vP = position.xy / ${f(radius)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      precision highp float;
      ${NOISE}
      ${COMMON}
      uniform float uTime, uPower, uRot;
      in vec2 vP;
      layout(location = 0) out vec4 oColor;
      float aaL(float d, float w) { float aa = max(fwidth(d), 1e-6), ww = max(w, aa); return (w / ww) * (1.0 - smoothstep(ww - 0.5 * aa, ww + 0.5 * aa, d)); }
      void main() {
        vec2 p = vP;
        float r = length(p), seg = TAU / 8.0;
        float af = abs(mod(atan(p.y, p.x) + uRot, seg) - 0.5 * seg);
        vec2 q = r * vec2(cos(af), sin(af));
        float d = min(abs(r - 0.93), abs(r - 0.3));
        d = min(d, (r > 0.3 && r < 0.93) ? r * sin(0.5 * seg - af) : 1.0);
        d = min(d, abs(length(q - vec2(0.62, 0.0)) - 0.2));
        d = min(d, abs(length(q - vec2(0.62, 0.0)) - 0.07));
        float tr = aaL(d, 0.03);
        float n = 0.6 * noise(vec3(p * 2.5, uTime * 0.6)) + 0.4 * noise(vec3(p * 6.0 + 3.0, uTime * 1.3));
        vec3 plasma = mix(vec3(0.3, 0.48, 1.0), vec3(0.86, 0.92, 1.0), exp(-r * r * 2.2)) * uPower * (0.75 + 0.5 * n);
        vec3 col = mix(plasma, vec3(1.0, 0.74, 0.33) * (0.04 + 0.06 * uPower), tr);
        col *= smoothstep(1.0, 0.94, r);
        oColor = vec4(col, 1.0);
      }`,
  });
}

// ── plume: a short ray-march through an analytic plasma jet ──────────────────
export function plumeMaterial(U, noise, hi) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uTime: U.uTime, uNoise: { value: noise }, uCam: { value: new THREE.Vector3() }, uLen: { value: 0.6 }, uR0: { value: 0.05 }, uPower: { value: 1 }, uHot: { value: 1 } },
    vertexShader: /* glsl */`
      out vec3 vL;
      void main() { vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      precision highp float;
      ${HASH}
      ${NOISE}
      uniform vec3 uCam;
      uniform float uTime, uLen, uR0, uPower, uHot;
      in vec3 vL;
      layout(location = 0) out vec4 oColor;
      const float RB = 0.17;
      void main() {
        vec3 ro = vec3(uCam.xy, uCam.z * uLen), pe = vec3(vL.xy, vL.z * uLen), rd = normalize(pe - ro);
        float a = dot(rd.xy, rd.xy), b = dot(ro.xy, rd.xy), c = dot(ro.xy, ro.xy) - RB * RB;
        float t0 = 0.0, t1 = 1e4;
        if (a > 1e-7) { float h = b * b - a * c; if (h <= 0.0) discard; h = sqrt(h); t0 = (-b - h) / a; t1 = (-b + h) / a; }
        else if (c > 0.0) discard;
        if (abs(rd.z) > 1e-6) { float za = -ro.z / rd.z, zb = (uLen - ro.z) / rd.z; t0 = max(t0, min(za, zb)); t1 = min(t1, max(za, zb)); }
        t0 = max(t0, 0.0);
        if (t1 <= t0) discard;
        const int N = ${hi ? 14 : 8};
        float dt = (t1 - t0) / float(N), j = ign(gl_FragCoord.xy);
        vec3 acc = vec3(0.0);
        for (int i = 0; i < N; i++) {
          vec3 p = ro + rd * (t0 + (float(i) + j) * dt);
          float u = clamp(p.z / uLen, 0.0, 1.0), r2 = dot(p.xy, p.xy);
          float s = uR0 * (0.5 + 1.4 * u);
          float sheath = exp(-r2 / (s * s)) * exp(-4.2 * u) * smoothstep(0.0, 0.06, u + 0.01);
          float cs = uR0 * (0.2 + 0.18 * u);
          float core = exp(-r2 / (cs * cs)) * exp(-6.5 * u) * smoothstep(0.0, 0.12, u + 0.02);
          float n = noise(vec3(p.xy * 22.0, p.z * 4.0 - uTime * 7.0));
          acc += vec3(0.42, 0.58, 1.0) * sheath * (0.4 + 0.8 * n) + vec3(0.85, 0.92, 1.0) * core * uHot;
        }
        oColor = vec4(acc * dt * uPower, 1.0);
      }`,
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// ── lamps: a crisp core and a soft halo, never smaller than a few pixels ─────
export function glowMaterial(color, size, intensity, halo = 6) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uColor: { value: color.clone() }, uI: { value: intensity }, uSize: { value: size }, uHalo: { value: halo }, uPxK: { value: 0.002 } },
    vertexShader: /* glsl */`
      uniform float uSize, uPxK, uHalo;
      out vec2 vQ; out float vE;
      void main() {
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float s = max(uSize, uPxK * max(-mv.z, 1e-4) * 1.8);
        vE = (uSize / s) * (uSize / s);
        mv.xy += position.xy * s * uHalo;
        vQ = position.xy * uHalo;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform vec3 uColor; uniform float uI;
      in vec2 vQ; in float vE;
      layout(location = 0) out vec4 oColor;
      void main() {
        float r2 = dot(vQ, vQ);
        float core = exp(-r2 * 1.6) * vE;
        float halo = exp(-sqrt(r2) * 1.15) * 0.045 * sqrt(vE);
        oColor = vec4(uColor * uI * (core + halo), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// pixel footprint helper for sprites and ribbons: world size of one pixel at unit distance
export function pixelK(renderer, camera) {
  const rt = renderer.getRenderTarget();
  const h = rt ? rt.height : renderer.domElement.height;
  return 2 / (camera.projectionMatrix.elements[5] * Math.max(1, h));
}
