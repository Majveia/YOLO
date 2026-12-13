// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: galaxy — a living grand-design barred spiral.
//  Disk radius R = 1200 units in the XZ plane, centred at the origin, turning
//  counter-clockwise seen from +Y. See model.js for the physics and units.
//    volume.js   integrated starlight + dust (ray-marched, exact per segment)
//    diskmap.js  the pattern-frame disk map baked on the GPU at init
//    stars.js    resolved stars, HII regions, clusters, satellites (GPU-animated)
//  Hooks for the director: setCoreFlare(x), setTime(t), portals (moving ones are
//  updated in place every frame), enter(from), speedScale(p).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { blackbodyRGB } from '../../shared/glsl.js';
import { G, DEG, omega, armAngle, polarToWorld, smooth } from './model.js';
import { bakeDiskMap } from './diskmap.js';
import { GalaxyVolume, setGauss } from './volume.js';
import { buildStars, buildSun } from './stars.js';
import { buildBlackHole } from './bh.js';

const V3 = THREE.Vector3;
const bb = (T) => blackbodyRGB(T);

export default class GalaxyRealm extends Realm {
  static id = 'galaxy';
  static title = 'The Galaxy';
  static gloss = 'a river of suns';

  async init() {
    const hi = this.app.quality !== 'low';
    this.hi = hi;
    this.near = 0.05; this.far = 3e4;
    this.t = 0; this.coreFlare = 0;
    const mapSize = hi ? 2048 : 1024;
    this.mapRT = bakeDiskMap(this.app.renderer, this.app.noise3D, mapSize);

    // shared uniforms (one object, referenced by every material)
    const U = this.U = {
      uTime: { value: 0 }, uPat: { value: 0 }, uNoise: { value: this.app.noise3D },
      uMap: { value: this.mapRT.texture }, uExt: { value: G.EXT }, uTexel: { value: 2 * G.EXT / mapSize },
      uKappa: { value: 1.0 }, uRedden: { value: new V3(0.74, 1.0, 1.34) },
      uGain: { value: 0.6 }, uPPR: { value: 800 }, uSig0: { value: 0.8 }, uCut: { value: 0.004 }, uSoft: { value: 0.25 }, uE0: { value: 40 },
      uNF: { value: new THREE.Vector2(0.6, 4.0) }, uDim: { value: 1 }, uClear: { value: 0 },
    };

    this.volume = new GalaxyVolume({ U, noise: this.app.noise3D, maxSteps: hi ? 64 : 32 });
    const vu = this.volume.material.uniforms;
    vu.uColOld.value.fromArray(bb(4900)).multiplyScalar(1.0);
    vu.uColYoung.value.fromArray(bb(16000)).multiplyScalar(1.15);
    vu.uColHii.value.set(1.0, 0.2, 0.4);
    vu.uStep.value.set(hi ? 2.0 : 3.0, hi ? 0.06 : 0.12);
    vu.uDC.value = hi ? 0.125 : 0.2;
    this.scene.add(this.volume);

    // ── geometry of the showpieces at the reference time
    const T0 = 30;
    this.T0 = T0;
    const barAng = G.PHI0 + G.OMP * T0;
    // the intro camera: 35° above the disk, 2.2 R away, bar diagonal on screen
    const aI = barAng - 0.96, el = 35 * DEG, D = 2.2 * G.R;
    this.introPos = new V3(D * Math.cos(el) * Math.cos(aI), D * Math.sin(el), -D * Math.cos(el) * Math.sin(aI));
    const fwd = this.introPos.clone().negate().normalize();
    const right = new V3().crossVectors(fwd, new V3(0, 1, 0)).normalize();
    const up = new V3().crossVectors(right, fwd);
    const at = (r, u, f) => new V3().addScaledVector(right, r).addScaledVector(up, u).addScaledVector(fwd, f);

    // satellites: a Magellanic irregular (upper left of the intro) and a dwarf elliptical (lower right)
    const rotM = (x, y, z) => new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z)));
    const sats = [
      {
        type: 'irr', seed: 21, n: 6500, center: at(-1700, 560, 650), orient: rotM(0.6, 0.4, 0.3), spin: 0.006,
        glows: [
          { off: [0, 0, 0], sigma: 26, amp: 0.10, col: [0.86, 0.9, 1.0] },
          { off: [-45, 0, 0], sigma: 20, amp: 0.07, col: [0.9, 0.92, 1.0] },
          { off: [45, 0, 0], sigma: 20, amp: 0.07, col: [0.9, 0.92, 1.0] },
          { off: [25, 0, -10], sigma: 60, amp: 0.035, col: [0.82, 0.88, 1.0] },
        ],
        hii: [
          { off: [-62, 3, 18], R: 14, I: 2.4, seed: 3.1 }, { off: [40, -2, -40], R: 9, I: 2.0, seed: 7.7 },
          { off: [10, 0, 35], R: 7, I: 1.8, seed: 12.2 }, { off: [-20, 2, -22], R: 6, I: 1.6, seed: 19.4 },
        ],
      },
      {
        type: 'de', seed: 22, n: 3200, center: at(1250, -620, -380), orient: rotM(0.2, 0.9, 0.0), spin: 0.002,
        glows: [
          { off: [0, 0, 0], sigma: 34, amp: 0.10, col: [1.0, 0.86, 0.68] },
          { off: [0, 0, 0], sigma: 9, amp: 0.22, col: [1.0, 0.9, 0.76] },
        ],
      },
    ];
    this.sats = sats;

    // the great star-forming complex on arm 0 (portal → nebula): fixed in the pattern frame
    const rN = 640;
    this.complex = { r: rN, ang: armAngle(rN, 0) - 0.03 * Math.PI, y: 3 };
    // a sun-like star at 0.55 R, between the arms at the reference time (portal → system)
    const rS = 0.55 * G.R;
    this.sun = { r: rS, ang0: armAngle(rS, 0) + 0.42 * Math.PI + G.OMP * T0 - omega(rS) * T0, I: 30 };

    const st = this.stars = buildStars({ U, hi, sats, complex: this.complex });
    this.scene.add(st.group);
    this.sunPts = buildSun(U, this.sun);
    this.scene.add(this.sunPts);
    for (const o of [...st.group.children, this.sunPts]) {
      o.onBeforeRender = (renderer, scene, camera) => {
        const rt = renderer.getRenderTarget();
        U.uPPR.value = 0.5 * (rt ? rt.height : renderer.domElement.height) * camera.projectionMatrix.elements[5];
      };
    }

    // ── portals (positions of the moving ones are refreshed every frame)
    this.portals = [
      { id: 'blackhole', to: 'blackhole', position: new V3(0, 0, 0), radius: 9, label: 'The Black Hole', gloss: 'where light bends' },
      { id: 'nebula', to: 'nebula', position: new V3(), radius: 34, label: 'The Stellar Nursery', gloss: 'where stars are born' },
      { id: 'system', to: 'system', position: new V3(), radius: 5, label: 'A Sun Like Ours', gloss: 'where a world wakes' },
      { id: 'genesis', to: 'genesis', position: new V3(0, 3 * G.R, 0), radius: 140, label: 'The Cosmic Web', gloss: 'where it all began' },
    ];

    // ── flight: graceful in the disk, fast across emptiness (cross the disk at boost in ~25 s)
    this.flight = { cruise: 14, boost: 95, accel: 2.2, camDist: 3.2, camHeight: 0.9, scale: 1, speedScale: (p) => this.speedScale(p) };
    this.keyLight = { dir: new V3(0, 0, 1), color: new THREE.Color(1.0, 0.86, 0.68), intensity: 1.6 };

    this.bh = buildBlackHole({ noise: this.app.noise3D });
    this.bh.userData.U.uGain.value = 42.0;
    this.scene.add(this.bh);
    this.nucFade = 1;

    this.presets = this._presets(T0, barAng, at);
    this.setTime(T0);
  }

  // ── presets: the portfolio ────────────────────────────────────────────────
  _presets(T0, barAng, at) {
    const p = [];
    const A = (v) => v.toArray().map((x) => +x.toFixed(2));
    const pol = (r, ang, y) => polarToWorld(r, ang, y);
    const pat = G.OMP * T0;
    // 1. the establishing shot: 35° above the disk, 2.2 R away, the nucleus flaring open
    p.push({ name: 'establishing', pos: A(this.introPos), target: [0, 0, 0], fov: 42, t: T0, flare: 0.55 });
    // 2. face-on, majestic
    p.push({ name: 'faceon', pos: A(pol(300, barAng + 2.2, 2350)), target: [0, 0, 0], fov: 52, t: T0 });
    // 3. edge-on with the dust lane cutting the bulge
    p.push({ name: 'edgeon', pos: A(pol(1550, barAng - 0.8, 58)), target: [0, 8, 0], fov: 40, t: T0 });
    // 4. inside the disk, between the arms, looking toward the core
    const aIn = armAngle(780, 0) + 0.27 * Math.PI + pat;
    p.push({ name: 'inside', pos: A(pol(780, aIn, 0.8)), target: [0, 0, 0], fov: 60, t: T0 });
    // 5. skimming an arm: HII regions and blue clusters along its leading edge
    const c0 = pol(455, armAngle(455, 0) + 0.12 * Math.PI + pat, 48), c1 = this.complexAt(T0);
    p.push({ name: 'arm', pos: A(c0), target: A(c1), fov: 60, t: T0 });
    // 6. near the bulge: bar, offset dust lanes, nuclear ring
    p.push({ name: 'bulge', pos: A(pol(430, barAng + Math.PI / 2 + 0.35, 165)), target: [0, 0, 0], fov: 52, t: T0 });
    // 7. approaching the black hole
    p.push({ name: 'blackhole', pos: A(pol(14.5, barAng + 1.1, 5.2)), target: [0, 0.15, 0], fov: 44, t: T0, exposure: 0.11 });
    // 8. beside the sun of the system portal, the band and the bulge beyond
    const s = this.sunAt(T0), sr = s.clone().setY(0).normalize(), stg = new V3(-sr.z, 0, sr.x);
    p.push({ name: 'sun', pos: A(s.clone().addScaledVector(sr, 16).addScaledVector(stg, 9).add(new V3(0, 1.0, 0))), target: [0, 0, 0], fov: 66, t: T0 });
    return p;
  }

  sunAt(t, out = new V3()) { return polarToWorld(this.sun.r, this.sun.ang0 + omega(this.sun.r) * t, 0, out); }
  complexAt(t, out = new V3()) { return polarToWorld(this.complex.r, this.complex.ang + G.OMP * t, this.complex.y, out); }

  setCoreFlare(x) { this.coreFlare = Math.max(0, x); this._gauss(this.t); }

  speedScale(p) {
    const r = Math.hypot(p.x, p.z), h = Math.abs(p.y);
    const out = Math.max(h - 60, 0) + Math.max(r - 1350, 0);
    let s = 1 + out / 140;
    s *= 0.2 + 0.8 * smooth(4, 140, p.length());
    return Math.min(16, Math.max(0.15, s));
  }

  enter(from) {
    const t = this.t;
    if (from === 'blackhole') {
      const d = new V3(0.8, 0.32, 0.5).normalize();
      return { position: d.clone().multiplyScalar(48), forward: new V3(d.x, -0.15, d.z).normalize() };
    }
    if (from === 'nebula') {
      const c = this.complexAt(t), rr = c.clone().setY(0).normalize(), tg = new V3(-rr.z, 0, rr.x);
      const pos = c.clone().addScaledVector(rr, 40).addScaledVector(tg, 70).add(new V3(0, 14, 0));
      return { position: pos, forward: c.clone().addScaledVector(rr, 400).sub(pos).normalize() };
    }
    if (from === 'system') {
      const s = this.sunAt(t), rr = s.clone().setY(0).normalize(), tg = new V3(-rr.z, 0, rr.x);
      const pos = s.clone().addScaledVector(tg, 26).add(new V3(0, 5, 0));
      return { position: pos, forward: new V3(0, 30, 0).sub(pos).normalize() };
    }
    // from genesis / first arrival: just inside the establishing shot, facing the core
    const pos = this.introPos.clone().multiplyScalar(0.985);
    return { position: pos, forward: pos.clone().negate().normalize() };
  }

  // the volume's Gaussians: nucleus, bulge (3), bar + ansae (rotating with the pattern), halo
  _gauss(t, camPos) {
    const v = this.volume, ang = G.PHI0 + G.OMP * t;
    const ex = new V3(Math.cos(ang), 0, -Math.sin(ang)), ey = new V3(0, 1, 0), ez = new V3(Math.sin(ang), 0, Math.cos(ang));
    const X = new V3(1, 0, 0), Z = new V3(0, 0, 1), O = new V3();
    const fl = this.coreFlare;
    const pix = this._pix || 0.0013;
    // widen small Gaussians to the pixel footprint (flux-conserving), so the nucleus never aliases
    const W = (c, s, a) => { const d = camPos ? camPos.distanceTo(c) : 2600; const w = 0.75 * d * pix; const se = Math.sqrt(s * s + w * w); return [se, a * Math.pow(s / se, 3)]; };
    let [s0, a0] = W(O, 1.1, 22 * (1 + 30 * fl) * this.nucFade);
    setGauss(v, 0, O, X, ey, Z, s0, s0, s0, [1, 0.95, 0.88], a0);
    let [s1, a1] = W(O, 12, 0.30 * (1 + 2.5 * fl) * (0.25 + 0.75 * this.nucFade));
    setGauss(v, 1, O, X, ey, Z, s1, s1 * 0.8, s1, bb(4700), a1);
    setGauss(v, 2, O, X, ey, Z, 55, 37, 55, bb(4300), 0.015 * (1 + 0.4 * fl));
    setGauss(v, 3, O, X, ey, Z, 130, 78, 130, bb(4100), 0.0015);
    setGauss(v, 4, O, ex, ey, ez, 105, 24, 30, bb(4300), 0.018);
    setGauss(v, 5, ex.clone().multiplyScalar(0.78 * G.RBAR), ex, ey, ez, 30, 15, 20, bb(4500), 0.016);
    setGauss(v, 6, ex.clone().multiplyScalar(-0.78 * G.RBAR), ex, ey, ez, 30, 15, 20, bb(4500), 0.016);
    setGauss(v, 7, O, X, ey, Z, 520, 286, 520, bb(4700), 1.4e-5);
  }

  setTime(t, ctx) {
    this.t = t;
    this.U.uTime.value = t;
    this.U.uPat.value = G.OMP * t;
    const cam = ctx?.camera;
    if (cam) {
      const h = this.app.engine?.hdr?.height || 720;
      this._pix = 2 * Math.tan(cam.fov * DEG / 2) / h;
    }
    if (ctx?.preset && ctx.preset.flare !== undefined) this.coreFlare = ctx.preset.flare;
    const dc = cam ? cam.position.length() : 2600;
    this.nucFade = smooth(30, 260, dc);
    // deep in the nuclear cluster: the eye adapts to the black hole, nearby suns step aside
    const nc = 1 - smooth(18, 90, dc);
    this.U.uNF.value.set(0.6 + 3.4 * nc, 4 + 12 * nc);
    this.U.uDim.value = 1 - 0.92 * nc;
    this.U.uClear.value = 7.5 * nc; // keep the shadow and the photon ring clean
    // the smooth bulge light around the camera is resolved into stars (all of it beside the black hole);
    // inside the disk the near field is left to the particles, so the band stays crisp, not a haze
    const vu = this.volume.material.uniforms;
    vu.uNearG.value = 30 + 90 * nc;
    vu.uNearKeep.value = 0.15 * (1 - nc) + 0.04 * nc;
    const cy = cam ? Math.abs(cam.position.y) : 1500, cr = cam ? Math.hypot(cam.position.x, cam.position.z) : 2000;
    const inD = (1 - smooth(15, 90, cy)) * (1 - smooth(1150, 1600, cr)) * (1 - nc);
    vu.uNear.value.set(6 + 14 * inD, 60 + 80 * inD);
    vu.uCloud.value = inD;
    this._gauss(t, cam?.position);
    if (this.bh) {
      this.bh.userData.U.uTime.value = t;
      const ppr = 1 / (this._pix || 0.0013);
      this.bh.visible = this.bh.userData.size / Math.max(dc, 1e-3) * ppr > 2.5;
    }
    this.complexAt(t, this.portals[1].position);
    this.sunAt(t, this.portals[2].position);
  }

  update(dt, t, ctx) {
    this.setTime(t, ctx);
    const p = ctx?.vessel?.position || ctx?.camera?.position;
    if (p) {
      const d = p.length();
      this.keyLight.dir.copy(p).negate().normalize();
      this.keyLight.intensity = 1.2 + 2.8 * Math.exp(-d / 450);
    }
  }

  post(t, ctx) {
    const c = ctx?.camera?.position;
    const h = c ? Math.abs(c.y) : 1500, r = c ? Math.hypot(c.x, c.z) : 2000;
    const inDisk = (1 - smooth(25, 420, h)) * (1 - smooth(1100, 1700, r));
    const dcore = c ? c.length() : 2600;
    let exposure = THREE.MathUtils.lerp(0.85, 0.7, inDisk) * (0.2 + 0.8 * smooth(15, 900, dcore));
    if (ctx?.preset?.exposure) exposure = ctx.preset.exposure;
    const fl = this.coreFlare;
    return {
      exposure, bloom: 0.06 + 0.05 * fl, bloomSpread: 0.8, streak: 0.035 + 0.09 * fl, streakThresh: 3.0,
      sat: 1.15, contrast: 1.1, vignette: 0.42, grain: 0.02, ca: 0.2,
    };
  }
}
