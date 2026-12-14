// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: vessel — a showcase for screenshots only.
//  The ship alone in deep space: a warm galactic glow with dust lanes, a far
//  Hα/[OIII] nebula, a key star; the vessel's reflections are a PMREM of this
//  same sky. Each preset flies the ship along an analytic path that ends at the
//  origin (nose −Z) at the preset's time, so the trails are real history.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { Starfield } from '../../shared/starfield.js';
import { FullscreenSky } from '../../shared/sky.js';
import { HASH, NOISE, COMMON, blackbodyRGB } from '../../shared/glsl.js';
import { Vessel } from '../../vessel/index.js';

const KEY = new THREE.Vector3(0.55, 0.62, -0.56).normalize();
const GC = new THREE.Vector3(-0.62, -0.2, 0.76).normalize();                    // galactic centre: behind the hero shot
const BAND = new THREE.Vector3().crossVectors(GC, new THREE.Vector3(0.35, 1, 0.1)).normalize();
const NEB = new THREE.Vector3(-0.38, 0.06, -1).normalize();                    // ahead and left of the chase camera

const SKY = /* glsl */`
uniform vec3 uKeyDir, uKeyCol, uBandN, uCore, uNeb;
uniform float uEnv;
${HASH}
${NOISE}
${COMMON}
vec3 sky(vec3 d) {
  float h = dot(d, uBandN), al = dot(d, uCore);
  float band = exp(-h * h / 0.016);
  float bulge = exp(-max(1.0 - al, 0.0) * 6.0) * exp(-h * h / 0.06);
  float n1 = fbm(d * 3.2 + vec3(2.0, 7.0, 1.0));
  float n2 = fbm(d * 8.5 + vec3(5.0, 1.0, 3.0));
  float lane = smoothstep(0.45, 0.72, n2) * exp(-h * h / 0.0035);
  vec3 col = vec3(1.0, 0.8, 0.56) * band * (0.004 + 0.03 * n1 * n1) * (0.45 + 1.6 * max(al, 0.0));
  col += vec3(1.0, 0.85, 0.64) * bulge * (0.04 + 0.12 * n1 * n1);
  col *= 1.0 - 0.82 * lane;
  float nr = max(1.0 - dot(d, uNeb), 0.0);
  float w1 = fbm(d * 4.5 + vec3(9.0, 2.0, 4.0)), rr = ridged(d * 3.2 + vec3(1.0, 4.0, 6.0));
  float ha = exp(-nr * 7.0) * smoothstep(0.42, 0.85, w1) * (0.3 + 1.0 * rr);
  float o3 = exp(-nr * 24.0) * smoothstep(0.45, 0.8, w1 + 0.1 * rr);
  col += vec3(1.0, 0.33, 0.4) * ha * 0.045 + vec3(0.22, 0.8, 0.74) * o3 * 0.022;
  float ks = max(dot(d, uKeyDir), 0.0);
  col += uKeyCol * ((1.0 - uEnv) * pow(ks, 14000.0) * 30.0 + pow(ks, 700.0) * 0.8 + pow(ks, 60.0) * 0.05 + pow(ks, 8.0) * 0.008);
  return col;
}
void main() { oColor = vec4(sky(normalize(vDir)), 1.0); }`;

// yaw rate ω(τ) = w0 + w1·τ (+ = left), pitch θ(τ) = p1·τ, speed v; τ = t − tEnd ≤ 0
const SHIPS = {
  hero: { v: 3.2, w0: 0.16, w1: 0, speed: 1, boost: 0 },
  profile: { v: 3.2, w0: 0, w1: 0, speed: 1, boost: 0 },
  below: { v: 3, w0: -0.55, w1: 0, speed: 1, boost: 0 },
  chase: { v: 6, w0: 0.14, w1: 0.05, speed: 1, boost: 0 },
  top: { v: 3, w0: 0.06, w1: 0, speed: 1, boost: 0 },
  core: { v: 3, w0: 0.1, w1: 0, speed: 0.8, boost: 0 },
  boost: { v: 12, w0: 0.85, w1: 0.32, p1: 0.08, speed: 2, boost: 1, hist: 3.2 },
  silhouette: { v: 3, w0: 0.8, w1: 0, yaw0: -2.28, speed: 1, boost: 0 },
};

export default class VesselRealm extends Realm {
  static id = 'vessel';
  static title = 'The Vessel';
  static gloss = 'a reliquary that flies';

  async init() {
    this.near = 0.01; this.far = 4000;
    const kc = blackbodyRGB(5600);
    this.keyLight = { dir: KEY.clone(), color: new THREE.Color(kc[0], kc[1], kc[2]), intensity: 3.0 };
    const U = {
      uKeyDir: { value: KEY.clone() }, uKeyCol: { value: new THREE.Color(kc[0], kc[1], kc[2]) },
      uBandN: { value: BAND.clone() }, uCore: { value: GC.clone() }, uNeb: { value: NEB.clone() },
    };
    this.sky = new FullscreenSky({ fragmentShader: SKY, uniforms: { ...U, uEnv: { value: 0 } }, noise: this.app.noise3D });
    this.scene.add(this.sky);
    this.stars = new Starfield({ count: this.app.quality === 'low' ? 6000 : 12000, seed: 9, band: 0.22, bandNormal: BAND, brightness: 0.85 });
    this.scene.add(this.stars);

    // reflections: a PMREM of this very sky (the star's disc left to the key light)
    const envScene = new THREE.Scene();
    const envSky = new FullscreenSky({ fragmentShader: SKY, uniforms: { ...U, uEnv: { value: 1 } }, noise: this.app.noise3D });
    envScene.add(envSky);
    const pm = new THREE.PMREMGenerator(this.app.renderer);
    this.envRT = pm.fromScene(envScene, 0, 0.1, 100, { size: 256 });
    pm.dispose(); envSky.geometry.dispose(); envSky.material.dispose();
    this.app.renderer.setRenderTarget(null);

    this.vessel = new Vessel(this.app);
    this.scene.add(this.vessel.group, this.vessel.world);
    this.vessel.setEnvironment(this.envRT.texture, this.keyLight);

    this.flight = { cruise: 6, boost: 60, accel: 2.2, camDist: 3.2, camHeight: 0.9, scale: 1 };
    this.portals = [];
    const P = (name, pos, target, fov, extra = {}) => ({ name, pos, target, fov, t: 12, ship: SHIPS[name], ...extra });
    this.presets = [
      P('hero', [0.95, 0.85, -1.22], [0.0, -0.02, 0.06], 32),
      P('profile', [2.0, 0.42, 0.04], [0.0, 0.0, 0.02], 30),
      P('below', [-0.95, -0.82, -0.98], [0.02, 0.02, 0.06], 36),
      P('chase', [0, 0.9, 3.2], [0, -0.15, -4], 50),
      P('top', [0, 2.6, 0.02], [0, 0, 0], 32, { up: [0, 0, -1] }),
      P('core', [0.38, 0.2, -0.5], [0, 0.06, -0.15], 30),
      P('boost', [-1.05, 0.6, -1.15], [0.25, -0.1, 0.5], 48),
      P('silhouette', [-1.145, -1.426, 1.368], [0.05, 0.03, -0.02], 38),
    ];
    this.cfg = SHIPS.hero; this.tEnd = 12;
    this._q1 = new THREE.Quaternion(); this._q2 = new THREE.Quaternion();
    this._st = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(), speed01: 1, boost: 0, bank: 0, time: 0 };
  }

  // analytic flight that arrives at the origin, nose −Z, at tEnd
  _state(cfg, tau, time) {
    const v = cfg.v, w0 = cfg.w0 || 0, w1 = cfg.w1 || 0, p1 = cfg.p1 || 0;
    const psiAt = (u) => (cfg.yaw0 || 0) + w0 * u + 0.5 * w1 * u * u;
    const dir = (u, o) => { const ps = psiAt(u), th = p1 * u; return o.set(-Math.sin(ps) * Math.cos(th), Math.sin(th), -Math.cos(ps) * Math.cos(th)); };
    const n = Math.max(1, Math.ceil(Math.abs(tau) * 240)), h = tau / n, d = new THREE.Vector3();
    const st = this._st;
    st.position.set(0, 0, 0);
    for (let i = 0; i < n; i++) st.position.addScaledVector(dir((i + 0.5) * h, d), v * h);
    dir(tau, d); st.velocity.copy(d).multiplyScalar(v);
    this._q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), psiAt(tau));
    this._q2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), p1 * tau);
    st.quaternion.copy(this._q1).multiply(this._q2);
    st.bank = Math.max(-1, Math.min(1, -(w0 + w1 * tau) * 1.3));
    st.speed01 = cfg.speed; st.boost = cfg.boost; st.time = time;
    return st;
  }

  setTime(t, ctx) {
    const p = ctx && ctx.preset;
    this.cfg = (p && p.ship) || SHIPS.hero;
    this.tEnd = t;
    this.vessel.resetTrails();
    const warm = (p && p.warm) || 2, t0 = t - (this.cfg.hist || 3.0), t1 = t - (warm - 0.5) / 60;
    for (let k = 0; t0 + k / 60 < t1; k++) { const tt = t0 + k / 60; this.vessel.update(1 / 60, this._state(this.cfg, tt - t, tt)); }
  }

  enter() { return { position: new THREE.Vector3(0, 0, 0), forward: new THREE.Vector3(0, 0, -1) }; }

  update(dt, t) { this.vessel.update(dt, this._state(this.cfg, t - this.tEnd, t)); }

  post(t, ctx) {
    const n = ctx && ctx.preset && ctx.preset.name;
    return { exposure: n === 'silhouette' ? 1.15 : 1.0, bloom: 0.085, bloomSpread: 0.8, streak: 0.03, streakThresh: 2.5, ca: 0.18, grain: 0.022, vignette: 0.42, contrast: 1.04, sat: 1.0 };
  }

  dispose() { this.vessel.dispose(); this.envRT.dispose(); super.dispose(); }
}
