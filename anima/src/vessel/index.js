// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the vessel — "a reliquary that flies, a seed of light"
//
//  const v = new Vessel(app);                  // app: { renderer, noise3D, quality, device }
//  scene.add(v.group); scene.add(v.world);     // ship (moves) · world-space trails + lights (stays at origin)
//  v.setEnvironment(pmremTexture | null, { dir, color, intensity });
//  v.update(dt, { position, quaternion, velocity, speed01, boost, bank, time });
//  v.setScale(k); v.resetTrails(); v.dispose();
//
//  Conventions: forward −Z, up +Y, origin at the centre of mass, ≈1 unit nose to tail.
//  s.quaternion is the flight attitude WITHOUT visual roll; the vessel adds
//  bank × bankAngle (0.62 rad) of roll about its own axis (bank +1 = right wing down).
//  keyLight.dir points from the vessel TOWARD the light.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { buildHull, buildCollar, buildHalo, buildWing, buildSpar, buildGem, buildBezel, ENGINE, WING_PIVOT, WING_TIP, CORE, smooth } from './shape.js';
import { hullMaterial, goldMaterial, glassMaterial, gemMaterial, roseMaterial, plumeMaterial, glowMaterial, pixelK } from './materials.js';
import { Trails } from './trails.js';
import { FullscreenSky } from '../shared/sky.js';

const TAU = Math.PI * 2;
const _Z = new THREE.Vector3(0, 0, 1);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Vessel {
  constructor(app) {
    this.app = app;
    const hi = (this.hi = app.quality !== 'low');
    this.group = new THREE.Group(); this.group.name = 'vessel';
    this.world = new THREE.Group(); this.world.name = 'vessel-world';
    this.body = new THREE.Group(); this.group.add(this.body);
    this.bankAngle = 0.62;
    this.scale = 1;
    this._bank = 0; this._t = 0; this._q = new THREE.Quaternion(); this._v = new THREE.Vector3();

    const U = (this.U = {
      uTime: { value: 0 }, uWave: { value: 0 }, uGlow: { value: 1 }, uRim: { value: 0.2 }, uEngrave: { value: hi ? 1 : 0 },
      uRimCol: { value: new THREE.Color(0.3, 0.42, 0.75) }, uSheen: { value: 1 }, uVein: { value: 1 },
      uKeyDir: { value: new THREE.Vector3(0.4, 0.6, 0.7).normalize() }, uKeyCol: { value: new THREE.Color(2, 1.9, 1.76) },
      uCoreW: { value: new THREE.Vector3() }, uCoreAx: { value: new THREE.Vector3(0, 0, -1) },
      uCoreCol: { value: new THREE.Color(1.0, 0.8, 0.56) }, uCoreI: { value: 1 },
    });
    this.mHull = hullMaterial(U);
    this.mGold = goldMaterial(0.2);
    this.mHalo = goldMaterial(0.15);
    this.mGlass = glassMaterial(U);
    this.mGem = gemMaterial(U);
    this.mRose = roseMaterial(U, app.noise3D, ENGINE.rGrid);
    this.mPlume = plumeMaterial(U, app.noise3D, hi);
    this.pbr = [this.mHull, this.mGold, this.mHalo, this.mGlass, this.mGem];

    const add = (g, m, parent = this.body, ro = 0) => { const o = new THREE.Mesh(g, m); o.renderOrder = ro; parent.add(o); return o; };
    this.hull = add(buildHull(hi), this.mHull);
    this.collar = add(buildCollar(hi), this.mGold);
    this.halo = add(buildHalo(hi), this.mHalo);
    const rg = new THREE.CircleGeometry(ENGINE.rGrid, hi ? 72 : 40); rg.translate(0, 0, ENGINE.zGrid);
    this.rose = add(rg, this.mRose);
    this.bezel = add(buildBezel(), this.mGold);
    this.gem = add(buildGem(), this.mGem, this.body, 2);
    // the heart's aura: lets the seed of light read at chase distance and feed the bloom
    this.aura = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMaterial(new THREE.Color(1.0, 0.8, 0.56), 0.0055, 2.4, 7));
    this.aura.position.copy(CORE); this.aura.frustumCulled = false; this.aura.renderOrder = 7;
    this.aura.onBeforeRender = (r, s, c) => { this.aura.material.uniforms.uPxK.value = pixelK(r, c); };
    this.body.add(this.aura);

    this.wings = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * WING_PIVOT.x, WING_PIVOT.y, WING_PIVOT.z);
      this.body.add(pivot);
      const glass = add(buildWing(side, hi), this.mGlass, pivot, 3);
      const spar = add(buildSpar(side, hi), this.mGold, pivot);
      const tip = new THREE.Object3D();
      tip.position.set(side * (WING_TIP.x - WING_PIVOT.x), WING_TIP.y - WING_PIVOT.y, WING_TIP.z - WING_PIVOT.z);
      pivot.add(tip);
      add(new THREE.SphereGeometry(0.0062, 16, 12), this.mGold, tip);
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMaterial(new THREE.Color(1.0, 0.86, 0.66), 0.0048, 22, 7));
      lamp.position.set(side * 0.0016, 0.0042, 0.001); lamp.frustumCulled = false; lamp.renderOrder = 7;
      lamp.onBeforeRender = (r, s, c) => { lamp.material.uniforms.uPxK.value = pixelK(r, c); };
      tip.add(lamp);
      return { side, pivot, glass, spar, tip, lamp };
    });

    const pg = new THREE.CylinderGeometry(0.17, 0.17, 1, hi ? 24 : 14, 1, false);
    pg.rotateX(Math.PI / 2); pg.translate(0, 0, 0.5);
    this.plume = new THREE.Mesh(pg, this.mPlume);
    this.plume.position.set(0, 0, ENGINE.zGrid);
    this.plume.frustumCulled = false; this.plume.renderOrder = 6;
    this.plume.onBeforeRender = (r, s, cam) => { this.plume.worldToLocal(this.mPlume.uniforms.uCam.value.setFromMatrixPosition(cam.matrixWorld)); };
    this.body.add(this.plume);

    // lights the vessel owns: a key oriented from the realm, a cool fill from below, the heart, the engine
    this.key = { dir: new THREE.Vector3(0.4, 0.6, 0.7).normalize(), color: new THREE.Color(1, 0.95, 0.88), intensity: 2 };
    this.keyLight = new THREE.DirectionalLight(0xffffff, 2);
    this.fillLight = new THREE.DirectionalLight(new THREE.Color(0.42, 0.55, 1.0), 0.25);
    this.world.add(this.keyLight, this.keyLight.target, this.fillLight, this.fillLight.target);
    this.coreLight = new THREE.PointLight(new THREE.Color(1.0, 0.74, 0.44), 0.002, 0.3, 2);
    this.coreLight.position.copy(CORE).add(new THREE.Vector3(0, 0.006, 0));
    this.engineLight = new THREE.PointLight(new THREE.Color(0.5, 0.66, 1.0), 0.004, 0.6, 2);
    this.engineLight.position.set(0, 0, ENGINE.zExit + 0.07);
    this.body.add(this.coreLight, this.engineLight);
    this._fill = new THREE.Vector3();

    this.trails = new Trails({ hi });
    this.world.add(this.trails.object);
    this._heads = [0, 1, 2].map(() => ({ p: new THREE.Vector3(), e: 0, w: 0.004 }));

    this._defaultEnv = this._makeDefaultEnv();
    this.setEnvironment(null, null);
  }

  // a soft "studio in space" so the vessel reads even before a realm hands over its own reflections
  _makeDefaultEnv() {
    const r = this.app.renderer, prev = r.getRenderTarget();
    const sc = new THREE.Scene();
    const sky = new FullscreenSky({
      fragmentShader: /* glsl */`
        uniform vec3 uK;
        void main() {
          vec3 d = normalize(vDir);
          float k = max(dot(d, uK), 0.0), up = d.y * 0.5 + 0.5;
          vec3 c = vec3(0.003, 0.004, 0.007) + vec3(0.016, 0.02, 0.034) * up * up
                 + vec3(1.0, 0.86, 0.68) * (pow(k, 90.0) * 2.0 + pow(k, 6.0) * 0.03)
                 + vec3(0.25, 0.35, 0.65) * pow(max(-dot(d, uK), 0.0), 3.0) * 0.02;
          oColor = vec4(c, 1.0);
        }`,
      uniforms: { uK: { value: new THREE.Vector3(0.4, 0.6, 0.7).normalize() } },
    });
    sc.add(sky);
    const pm = new THREE.PMREMGenerator(r);
    const rt = pm.fromScene(sc, 0, 0.1, 100, { size: 256 });
    pm.dispose(); sky.geometry.dispose(); sky.material.dispose();
    r.setRenderTarget(prev);
    return rt;
  }

  setEnvironment(env, key) {
    const tex = env || this._defaultEnv.texture;
    for (const m of this.pbr) if (m.envMap !== tex) { m.envMap = tex; m.needsUpdate = true; }
    if (key) {
      if (key.dir) this.key.dir.copy(key.dir).normalize();
      if (key.color) this.key.color.copy(key.color);
      if (key.intensity != null) this.key.intensity = key.intensity;
    }
    this.U.uKeyDir.value.copy(this.key.dir);
    this.U.uKeyCol.value.copy(this.key.color).multiplyScalar(this.key.intensity);
    this.keyLight.color.copy(this.key.color); this.keyLight.intensity = this.key.intensity;
    this.fillLight.intensity = 0.12 * this.key.intensity;
  }

  setScale(k) {
    this.scale = k;
    this.group.scale.setScalar(k);
    this.trails.setScale(k);
    for (const w of this.wings) w.lamp.material.uniforms.uSize.value = 0.0048 * k;
    this.aura.material.uniforms.uSize.value = 0.0055 * k;
    this.coreLight.distance = 0.3 * k; this.engineLight.distance = 0.6 * k;
  }

  resetTrails() { this.trails.reset(); }

  update(dt, s = {}) {
    const t = s.time != null ? s.time : (this._t += dt);
    const boost = clamp(s.boost ?? 0, 0, 1), sp = clamp(s.speed01 ?? 1, 0, 2.5);
    this._bank += (clamp(s.bank ?? 0, -1, 1) - this._bank) * (1 - Math.exp(-Math.max(dt, 0) / 0.08));
    if (s.position) this.group.position.copy(s.position);
    this._q.setFromAxisAngle(_Z, -this._bank * this.bankAngle);
    if (s.quaternion) this.group.quaternion.copy(s.quaternion).multiply(this._q); else this.group.quaternion.copy(this._q);

    // it breathes: a whisper of heave, pitch and roll
    this.body.position.y = 0.0035 * Math.sin(t * 1.27);
    this.body.rotation.set(0.006 * Math.sin(t * 0.83 + 1.1), 0, 0.008 * Math.sin(t * 0.61 + 2.3));
    // the sails sweep back at boost and lift a little
    const fold = 0.17 * boost + 0.02 * clamp(sp - 1, 0, 1);
    for (const w of this.wings) { w.pivot.rotation.y = -w.side * fold; w.pivot.rotation.z = w.side * 0.03 * boost; }

    // the heart: a slow breath; each breath sends a wave of light out through the tracery
    const U = this.U, ph = (t / 4.4) % 1, breath = 0.5 + 0.5 * Math.cos(TAU * ph);
    U.uTime.value = t;
    U.uWave.value = ph * 1.25 - 0.04;
    U.uCoreI.value = (0.8 + 0.3 * breath) * (1 + 0.35 * boost);
    U.uGlow.value = (0.85 + 0.25 * breath) * (1 + 0.6 * boost);
    U.uVein.value = (0.75 + 0.25 * breath) * (1 + 0.8 * boost);
    U.uSheen.value = 1 + 1.2 * boost;
    this.aura.material.uniforms.uI.value = 2.4 * U.uCoreI.value;

    // engine: throttle and boost
    const thr = smooth(0, 1, Math.min(sp, 1)), over = clamp(sp - 1, 0, 1);
    const power = 0.35 + 0.75 * thr + 0.35 * over + 1.6 * boost;
    this.mRose.uniforms.uPower.value = 3.0 * power * (0.96 + 0.04 * Math.sin(t * 23.0));
    this.mRose.uniforms.uRot.value = t * 0.05;
    const pu = this.mPlume.uniforms;
    pu.uLen.value = 0.22 + 0.18 * thr + 0.15 * over + 0.75 * boost;
    pu.uPower.value = 14 * power;
    pu.uHot.value = 0.6 + 1.6 * boost;
    this.plume.scale.z = pu.uLen.value;
    this.engineLight.intensity = 0.004 * power;
    this.coreLight.intensity = 0.0016 * U.uCoreI.value;
    this.mHalo.emissive.setRGB(1.0, 0.68, 0.32).multiplyScalar(0.04 + 0.05 * breath + 0.12 * boost);
    this.mGold.emissive.setRGB(1.0, 0.68, 0.32).multiplyScalar(0.01 + 0.01 * breath);
    for (const w of this.wings) w.lamp.material.uniforms.uI.value = 16 * (0.88 + 0.12 * Math.sin(t * 1.9 + w.side)) * (1 + 0.8 * boost);

    // lights follow the ship
    const gp = this.group.position;
    this.keyLight.position.copy(gp).addScaledVector(this.key.dir, 4); this.keyLight.target.position.copy(gp);
    this._fill.copy(this.key.dir).negate(); this._fill.y = -Math.abs(this._fill.y) - 0.35; this._fill.normalize();
    this.fillLight.position.copy(gp).addScaledVector(this._fill, 4); this.fillLight.target.position.copy(gp);

    this.group.updateMatrixWorld(true);
    this.body.localToWorld(U.uCoreW.value.copy(CORE));
    U.uCoreAx.value.set(0, 0, -1).transformDirection(this.group.matrixWorld);

    // trails: emission and width recorded at the moment of passage
    const H = this._heads, on = smooth(0.04, 0.6, sp);
    for (let k = 0; k < 2; k++) {
      this.wings[k].tip.getWorldPosition(H[k].p);
      H[k].e = on * (1.6 + 0.4 * over + 2.4 * boost);
      H[k].w = 0.012 * (1 + 0.5 * boost);
    }
    this.body.localToWorld(H[2].p.set(0, 0, ENGINE.zExit + 0.04));
    H[2].e = on * (0.06 + 0.06 * over + 0.45 * boost);
    H[2].w = 0.02 * (1 + 0.5 * boost);
    this.trails.update(t, H, this.group.position);
  }

  dispose() {
    const done = new Set();
    const free = (o) => {
      if (o.geometry && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); }
      if (o.material && !done.has(o.material)) { done.add(o.material); o.material.dispose(); }
    };
    this.group.traverse(free);
    this.trails.dispose();
    this._defaultEnv.dispose();
    this.keyLight.dispose(); this.fillLight.dispose();
    this.group.removeFromParent(); this.world.removeFromParent();
  }
}
