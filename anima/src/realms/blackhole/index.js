// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: blackhole · "where light bends"
//  A Schwarzschild black hole with a thin Novikov–Thorne accretion disk, ray
//  traced per pixel along null geodesics (see shader.js for the physics).
//
//  Coordinates: the hole sits at the origin, the disk lies in the XZ plane
//  (y up) and turns counter-clockwise seen from +y. One gravitational radius
//  M = GM/c² = 60 realm units, so the vessel (≈1 unit) is 1/120 of r_s:
//    horizon r_s = 2M = 120 u · photon sphere 3M = 180 u · ISCO 6M = 360 u
//    disk to 28M = 1680 u · spawn at 31M = 1860 u.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { FullscreenSky } from '../../shared/sky.js';
import { blackbodyRGB } from '../../shared/glsl.js';
import { makeFragment } from './shader.js';

export const M = 60;                 // realm units per GM/c²
const RIN = 6, ROUT = 28;            // disk edges in M (ISCO → outer rim)
const TPEAK = 3300;                  // K at the hottest radius (49/36 r_isco)
const SPIN = 6.6;                    // GM/c³ of disk time per second: inner edge turns in ~14 s
const R_HARD = 3.4 * M, R_SOFT = 5.0 * M;

// position on a sphere around the hole: r in M, elevation above the disk, azimuth from +z toward +x
const sph = (r, el, az) => {
  const e = THREE.MathUtils.degToRad(el), a = THREE.MathUtils.degToRad(az);
  return [M * r * Math.cos(e) * Math.sin(a), M * r * Math.sin(e), M * r * Math.cos(e) * Math.cos(a)];
};

export default class BlackholeRealm extends Realm {
  static id = 'blackhole';
  static title = 'The Black Hole';
  static gloss = 'where light bends';

  async init() {
    const low = this.app.quality === 'low';
    // Novikov–Thorne profile normaliser: f(r) = r^-3/4 (1 − √(rin/r))^1/4, peak at r = 49/36 rin
    const rp = (49 / 36) * RIN;
    const fpeak = Math.pow(rp, -0.75) * Math.pow(1 - Math.sqrt(RIN / rp), 0.25);
    // the galactic band: a great circle passing behind the hole as seen from the establishing view
    const c = new THREE.Vector3(...sph(1, 12, 20)).normalize();
    const right = new THREE.Vector3().crossVectors(c, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, c).normalize();
    const along = right.clone().multiplyScalar(Math.cos(0.6)).addScaledVector(up, Math.sin(0.6));
    const galN = new THREE.Vector3().crossVectors(c.clone().negate(), along).normalize();
    const galC = c.clone().negate().multiplyScalar(Math.cos(0.5)).addScaledVector(along, Math.sin(0.5)).normalize();

    this.U = {
      uM: { value: M }, uRin: { value: RIN }, uRout: { value: ROUT },
      uTpeak: { value: TPEAK }, uFpeak: { value: fpeak },
      uDiskGain: { value: 0.62 }, uBeamPow: { value: 4.0 },
      uStarGain: { value: 1.0 }, uTau: { value: 0 },
      uGalN: { value: galN }, uGalC: { value: galC },
    };
    this.sky = new FullscreenSky({
      fragmentShader: makeFragment({ maxSteps: low ? 90 : 170, hq: !low, ss: !low }),
      uniforms: this.U, noise: this.app.noise3D,
    });
    this.scene.add(this.sky);
    // director hooks: multipliers for intros and transitions (1 = as designed)
    this.fx = { disk: 1, sky: 1 };

    this.near = 0.05; this.far = 4e5;
    this.flight = { cruise: 40, boost: 420, accel: 1.6, camDist: 3.2, camHeight: 0.9, scale: 1 };
    this.flight.speedScale = (p) => this.speedScale(p);
    this.keyLight = { dir: new THREE.Vector3(-0.6, 0.1, -0.8).normalize(), color: new THREE.Color(...blackbodyRGB(6200)), intensity: 2.6 };

    this.portals = [
      { id: 'galaxy', to: 'galaxy', position: new THREE.Vector3(...sph(120, 17, 14)), radius: 650, label: 'The Galaxy', gloss: 'home' },
    ];

    this.presets = [
      // the icon: just above the disk plane, shadow + photon ring + the far disk lensed over and under
      { name: 'classic', pos: sph(30, 7.5, 0), target: [0, 0.6 * M, 0], fov: 44, t: 18 },
      // a steeper look down on the disk: the far side rears up over the shadow
      { name: 'steep', pos: sph(26, 25, -28), target: [0, -0.5 * M, 0], fov: 48, t: 40 },
      // edge-on, a hair above the plane: the near disk a blade of light, its far side a halo
      { name: 'edgeon', pos: sph(34, 0.6, 38), target: [0, 0.2 * M, 0], fov: 40, t: 60 },
      // the photon ring and inner disk on the approaching limb, close and narrow
      { name: 'ring', pos: sph(13, 8, 12), target: [-2.9 * M, 3.6 * M, 0.6 * M], fov: 26, t: 25 },
      // far establishing view: the whole system on the left third, the lensed starfield around it
      { name: 'establishing', pos: sph(110, 9, 20), target: [4.51 * M, 0.5 * M, -1.64 * M], fov: 17, t: 5 },
      // beaming: the approaching side blazes, the receding side sinks into embers
      { name: 'beaming', pos: sph(17, 13, -55), target: sph(3.5, 0, -140), fov: 62, t: 75 },
      // from below the disk
      { name: 'below', pos: sph(28, -13, 165), target: [0, 2.0 * M, 0], fov: 52, t: 33 },
      // the threshold: deep in the well, the shadow fills half the sky
      { name: 'threshold', pos: sph(9.5, 9, 30), target: sph(2, 1.5, 0), fov: 78, t: 12 },
    ];
  }

  // vessel spawn: 30 M out, a few degrees above the disk, facing the eye
  enter(from) {
    const p = new THREE.Vector3(...sph(31, 7.5, 0));
    return { position: p, forward: p.clone().negate().add(new THREE.Vector3(0, 0.4 * M, 0)).normalize() };
  }

  // flight is gentle near the hole and fast across the emptiness
  speedScale(p) {
    const r = p.length() / M;
    return THREE.MathUtils.clamp(Math.pow(r / 12, 1.1), 0.12, 6);
  }

  // never let the camera fall in: inside R_SOFT the vessel is eased back out, never below R_HARD
  constrain(p) {
    const r = p.length();
    if (r >= R_SOFT) return p.clone();
    if (r < 1e-6) return new THREE.Vector3(0, 0, R_SOFT);
    const r2 = Math.max(r + (R_SOFT - r) * 0.06, R_HARD);
    return p.clone().multiplyScalar(r2 / r);
  }

  setTime(t) { this.U.uTau.value = t * SPIN; }

  update(dt, t, ctx) {
    this.U.uTau.value = t * SPIN;
    this.U.uDiskGain.value = 0.62 * this.fx.disk;
    this.U.uStarGain.value = this.fx.sky;
    // key light: from the approaching (Doppler-brightened) side of the inner disk, as seen from the vessel
    const P = (ctx && ctx.vessel && ctx.vessel.position) || (ctx && ctx.camera && ctx.camera.position);
    if (P) {
      const h = new THREE.Vector3(P.x, 0, P.z);
      if (h.lengthSq() < 1e-6) h.set(0, 0, 1);
      h.normalize();
      const q = new THREE.Vector3().crossVectors(h, new THREE.Vector3(0, 1, 0)).multiplyScalar(9 * M);
      this.keyLight.dir.copy(q.sub(P)).normalize();
      const r = P.length() / M;
      this.keyLight.intensity = THREE.MathUtils.clamp(2.6 * Math.pow(30 / Math.max(r, 4), 0.7), 0.6, 7) * this.fx.disk;
    }
  }

  post(t, ctx) {
    // eye adaptation: deep in the well (r < 13 M) the disk fills the sky, so expose down by up to 0.85 stop
    const cam = ctx && ctx.camera;
    const r = cam ? cam.position.length() / M : 30;
    const exposure = 0.5 + 0.5 * THREE.MathUtils.smoothstep(r, 8.5, 14);   // the shader also compresses the near disk inside 15M
    return { exposure, bloom: 0.12, bloomSpread: 0.9, mist: 0.03, streak: 0.02, streakThresh: 3.0, ca: 0.0, grain: 0.02, vignette: 0.4, contrast: 1.05, sat: 1.12 };
  }
}
