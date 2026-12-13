// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: system — "A Living World"
//  A G-type star and five worlds on Keplerian orbits (ω ∝ a^-3/2, small
//  inclinations), an asteroid belt, a comet, a ringed giant with moons and one
//  living, inhabited world. Everything procedural; a pure function of t.
//  Units: vessel ≈ 1.  Sun radius 300, planets 30–260, orbits 1.7k–15.5k.
//  The star sits at the origin; the ecliptic is the xz plane.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { Starfield } from './starfield.js';
import { blackbodyRGB } from '../../shared/glsl.js';
import * as S from './shaders.js';

const SUN_R = 300;
const KW = 0.1; // orbital angular rate scale: ω = KW·(a/1000)^-1.5  (rad/s)
const wOf = (a) => KW * Math.pow(a / 1000, -1.5);

const ORB = {
  cinder:  { a: 1700,  e: 0.06,  ph: 0.6, inc: 0.05,  peri: 0.4, R: 30,  label: 'Cinder',  gloss: 'a scorched rock' },
  aurelia: { a: 3400,  e: 0.017, ph: 2.1, inc: 0.02,  peri: 1.0, R: 90,  label: 'Aurelia', gloss: 'the living world' },
  ochre:   { a: 5400,  e: 0.05,  ph: 4.0, inc: -0.04, peri: 2.5, R: 62,  label: 'Ochre',   gloss: 'dust and canyons' },
  giant:   { a: 10200, e: 0.04,  ph: 0.9, inc: 0.03,  peri: 5.0, R: 260, label: 'Caldera', gloss: 'a banded giant' },
  ice:     { a: 15500, e: 0.045, ph: 3.6, inc: -0.025, peri: 3.3, R: 130, label: 'Glacies', gloss: 'a pale ice giant' },
};
const COMET = { a: 8200, e: 0.93, ph: 0.35, inc: 0.55, peri: 2.0 };
const RING_N = new THREE.Vector3(0.3, 1, 0.12).normalize();
const GMOONS = [
  { name: 'Ember', R: 22, a: 760, w: 0.06, ph: 0.5, base: [0.2, 0.15, 0.1], crater: 5.0, ice: 0.0, heat: 0.0 },
  { name: 'Pallas', R: 34, a: 1010, w: 0.037, ph: 2.4, base: [0.45, 0.42, 0.38], crater: 4.0, ice: 0.7, heat: 0.0 },
  { name: 'Vesper', R: 14, a: 1380, w: 0.021, ph: 4.4, base: [0.3, 0.26, 0.2], crater: 7.0, ice: 0.0, heat: 0.0 },
];
const AMOON = { name: 'Selene', R: 17, a: 310, w: 0.045, ph: 1.0 };

function kepler(o, t, out) {
  const M = o.ph + wOf(o.a) * t;
  let E = M + o.e * Math.sin(M);
  for (let i = 0; i < 5; i++) E -= (E - o.e * Math.sin(E) - M) / (1 - o.e * Math.cos(E));
  const xp = o.a * (Math.cos(E) - o.e), zp = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  const cp = Math.cos(o.peri), sp = Math.sin(o.peri);
  const x = xp * cp + zp * sp, z0 = -xp * sp + zp * cp;
  return out.set(x, z0 * Math.sin(o.inc), z0 * Math.cos(o.inc));
}

const tmpQ = new THREE.Quaternion();
const GQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), RING_N);
const GU = new THREE.Vector3(1, 0, 0).applyQuaternion(GQ), GW = new THREE.Vector3(0, 0, 1).applyQuaternion(GQ);
const AU = new THREE.Vector3(1, 0, 0), AW = new THREE.Vector3(0, 0.12, 0.99).normalize();

export default class SystemRealm extends Realm {
  static id = 'system';
  static title = 'A Living World';
  static gloss = 'a star and its children';

  constructor(app) {
    super(app);
    this.near = 0.3; this.far = 3.5e5;
    this._t = 0;
    this._p = {}; this._m = {};
    for (const k in ORB) this._p[k] = new THREE.Vector3();
    this.flight = {
      cruise: 90, boost: 900, accel: 2.4, camDist: 3.4, camHeight: 1.0, scale: 1,
      speedScale: (pos) => this.speedScale(pos),
    };
    this.keyLight.color.setRGB(...blackbodyRGB(5772));
    this.portals = [{ id: 'galaxy', to: 'galaxy', position: new THREE.Vector3(-13500, 1400, -21000), radius: 140, label: 'The Galaxy', gloss: 'home' }];
    this.bodies = [];
    this.comet = new THREE.Vector3();
  }

  // ── geometry of the system at time t (pure) ──
  planetPos(k, t, out = new THREE.Vector3()) { return kepler(ORB[k], t, out); }
  giantMoonPos(i, t, out = new THREE.Vector3()) {
    const m = GMOONS[i], th = m.ph + m.w * t;
    return this.planetPos('giant', t, out).addScaledVector(GU, m.a * Math.cos(th)).addScaledVector(GW, m.a * Math.sin(th));
  }
  auroraMoonPos(t, out = new THREE.Vector3()) {
    const th = AMOON.ph + AMOON.w * t;
    return this.planetPos('aurelia', t, out).addScaledVector(AU, AMOON.a * Math.cos(th)).addScaledVector(AW, AMOON.a * Math.sin(th));
  }
  cometPos(t, out = new THREE.Vector3()) { return kepler(COMET, t, out); }
  spinOf(t) { return 0.35 + 0.04 * t; }

  async init() {
    const q = this.app.quality;
    const hi = q !== 'low';
    const U = { uTime: { value: 0 }, uSunPos: { value: new THREE.Vector3() }, uNoise: { value: this.app.noise3D } };
    this.U = U;
    const mat = (fs, vs, extra = {}, o = {}) => new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs,
      uniforms: { ...U, ...extra }, ...o,
    });
    const arr4 = (n) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, 0));
    this.occ = {};

    // ── sky ──
    this.scene.add(new Starfield({ count: hi ? 9000 : 5000, seed: 351, band: 0.5, bandNormal: new THREE.Vector3(0.25, 0.9, 0.35), brightness: 0.9, sizeScale: 0.7, radius: 2.0e5 }));
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1.5e5, 48, 24), mat(S.FS_SKY, S.VS_SKY, { uBandN: { value: new THREE.Vector3(0.25, 0.9, 0.35).normalize() } }, { side: THREE.BackSide, depthWrite: false, depthTest: false }));
    sky.renderOrder = -1000; sky.frustumCulled = false; this.sky = sky;
    this.scene.add(sky);

    // ── the star ──
    const sunG = new THREE.Group(); this.sunG = sunG; this.scene.add(sunG);
    const sphere = new THREE.SphereGeometry(1, hi ? 192 : 96, hi ? 96 : 48);
    const sunMesh = new THREE.Mesh(sphere, mat(S.FS_SUN, S.VS_PLANET));
    sunMesh.scale.setScalar(SUN_R); sunG.add(sunMesh); this.sunMesh = sunMesh;
    const quad = new THREE.PlaneGeometry(2, 2);
    this.coronaMat = mat(S.FS_CORONA, S.VS_BILL, { uSize: { value: SUN_R * 9 }, uSizeR: { value: 9 }, uCenter: { value: new THREE.Vector3() } },
      { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const corona = new THREE.Mesh(quad, this.coronaMat); corona.frustumCulled = false; corona.renderOrder = 5; this.scene.add(corona);
    // prominences
    let seed = 77; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 0.75;
    const arches = [{ lon: 0.0, lat: 0.17, span: 0.5, h: 0.3, tw: 3.2 }];
    for (let i = 0; i < 9; i++) arches.push({ lon: rnd() * 6.28, lat: (rnd() - 0.5) * 1.1, span: 0.08 + rnd() * 0.22, h: 0.05 + rnd() * 0.14, tw: 1.0 + rnd() * 1.4 });
    arches.forEach((a, ai) => {
      const strands = ai === 0 ? 24 : 5;
      for (let st = 0; st < strands; st++) {
        const pts = [];
        const sl = a.lon + (rnd() - 0.5) * 0.05, la = a.lat + (rnd() - 0.5) * 0.05, sp = a.span * (0.8 + 0.4 * rnd()), hh = a.h * (0.6 + 0.6 * rnd());
        const jl = (rnd() - 0.5) * 0.06, jh = (rnd() - 0.5) * 0.06, ph = rnd() * 6;
        for (let i = 0; i <= 18; i++) {
          const u = i / 18, ang = sl + (u - 0.5) * sp + jl * Math.sin(Math.PI * u);
          const h = Math.pow(Math.sin(Math.PI * u), 0.8) * hh * (1 + 0.15 * Math.sin(u * 9 + ph)) + (i === 0 || i === 18 ? -0.02 : 0);
          const r = SUN_R * (1 + h + jh * Math.sin(Math.PI * u));
          const lt = la + 0.03 * Math.sin(u * 5.0 + ph) * Math.sin(Math.PI * u);
          pts.push(new THREE.Vector3(Math.cos(lt) * Math.cos(ang), Math.sin(lt), Math.cos(lt) * Math.sin(ang)).multiplyScalar(r));
        }
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 70, a.tw * (0.18 + 0.2 * rnd()), 5, false);
        const pm = mat(S.FS_PROM, S.VS_PROM, { uK: { value: rnd() * 5 } }, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const m = new THREE.Mesh(tube, pm); m.frustumCulled = false; m.renderOrder = 4; sunG.add(m);
      }
    });

    // ── planets ──
    const planetGeo = new THREE.SphereGeometry(1, hi ? 192 : 96, hi ? 112 : 56);
    const atmoGeo = new THREE.SphereGeometry(1, 96, 64);
    const mkAtmo = (R, top, H, betaR, betaM, g, tint, glow, parent) => {
      const m = mat(S.FS_ATMO, S.VS_PLANET, { uR: { value: R }, uRa: { value: top }, uH: { value: H }, uBetaR: { value: new THREE.Vector3(...betaR) }, uBetaM: { value: betaM }, uG: { value: g }, uTint: { value: new THREE.Vector3(...tint) }, uGlow: { value: glow } },
        { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, blendEquation: THREE.AddEquation, side: THREE.FrontSide });
      const mesh = new THREE.Mesh(atmoGeo, m); mesh.scale.setScalar(top); mesh.renderOrder = 6; mesh.frustumCulled = false;
      mesh.userData.top = top; parent.add(mesh); (this.atmos ||= []).push(mesh); return mesh;
    };
    const mkGroup = (k) => { const g = new THREE.Group(); this.scene.add(g); this._g = this._g || {}; this._g[k] = g; return g; };

    // Cinder: scorched basalt, glowing fissures
    {
      const g = mkGroup('cinder'); this.occ.cinder = arr4(4);
      const m = mat(S.FS_ROCK, S.VS_PLANET, { uBase: { value: new THREE.Vector3(0.07, 0.06, 0.055) }, uCrater: { value: 4.5 }, uHeat: { value: 1.6 }, uBump: { value: 6.0 }, uIce: { value: 0 }, uOcc: { value: this.occ.cinder } });
      const mesh = new THREE.Mesh(planetGeo, m); mesh.scale.setScalar(ORB.cinder.R); g.add(mesh); this.cinderMesh = mesh;
    }
    // Aurelia: the living world
    {
      const g = mkGroup('aurelia'); const R = ORB.aurelia.R;
      this.occ.aurelia = arr4(2);
      const tilt = new THREE.Group(); tilt.rotation.z = 0.41; g.add(tilt); this.tilt = tilt;
      tilt.updateMatrixWorld(true);
      const invTilt = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(tilt.quaternion.clone().invert()));
      this.cloudAng = { value: 0 }; this.spinU = { value: 0 };
      const common = { uInvTilt: { value: invTilt }, uCloudAng: this.cloudAng };
      const surf = new THREE.Mesh(planetGeo, mat(S.FS_LIVING, S.VS_PLANET, { ...common, uSpin: this.spinU, uOcc: { value: this.occ.aurelia } }));
      surf.scale.setScalar(R); tilt.add(surf); this.aSurf = surf;
      const cl = new THREE.Mesh(planetGeo, mat(S.FS_CLOUDS, S.VS_PLANET, common, { transparent: true, depthWrite: false }));
      cl.scale.setScalar(R * 1.025); cl.renderOrder = 3; tilt.add(cl);
      mkAtmo(R, R + 6.5, 1.35, [0.07, 0.16, 0.4], 0.03, 0.78, [1, 1, 1], 1, g);
      // orbital ring station: slender truss, habitat arcs, spokes, docking spires
      const st = new THREE.Group(); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.2, 1, -0.14).normalize()); g.add(st);
      const spin = new THREE.Group(); st.add(spin); this.stSpin = spin;
      const hullM = mat(S.FS_STATION, S.VS_STATION, { uOcc: { value: this.occ.aurelia }, uKind: { value: 0 } });
      const habM = mat(S.FS_STATION, S.VS_STATION, { uOcc: { value: this.occ.aurelia }, uKind: { value: 1 } });
      const RR = R * 1.3;
      const tor = (r, tube, seg, rad, arc) => { const gg = new THREE.TorusGeometry(r, tube, rad, seg, arc); gg.rotateX(Math.PI / 2); return gg; };
      spin.add(new THREE.Mesh(tor(RR, 0.3, 900, 6, Math.PI * 2), hullM));
      for (const yy of [-1.6, 1.6]) { const m = new THREE.Mesh(tor(RR, 0.12, 700, 4, Math.PI * 2), hullM); m.position.y = yy; spin.add(m); }
      spin.add(new THREE.Mesh(tor(RR - 15, 0.2, 700, 5, Math.PI * 2), hullM));
      const habG = tor(RR, 1.05, 24, 12, 0.2);
      for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(habG, habM); m.rotation.y = -(i / 12) * Math.PI * 2; spin.add(m); }
      const spk = new THREE.CylinderGeometry(0.1, 0.1, 15, 4); spk.rotateZ(Math.PI / 2);
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + 0.26; const m = new THREE.Mesh(spk, hullM); m.position.set(Math.cos(a) * (RR - 7.5), 0, Math.sin(a) * (RR - 7.5)); m.rotation.y = -a; spin.add(m); }
      const spire = new THREE.CylinderGeometry(0.12, 0.4, 10, 6), spireV = new THREE.CylinderGeometry(0.1, 0.3, 8, 6);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.5; const m = new THREE.Mesh(spire, hullM); m.geometry = spire;
        m.position.set(Math.cos(a) * (RR + 4), 0, Math.sin(a) * (RR + 4)); m.rotation.set(0, -a, -Math.PI / 2); spin.add(m);
        const v = new THREE.Mesh(spireV, hullM); v.position.set(Math.cos(a + 0.3) * RR, 4.5, Math.sin(a + 0.3) * RR); spin.add(v);
      }
      // luminous traffic
      const NS = hi ? 70 : 30, NT = 10, N = NS * NT;
      const aA = new Float32Array(N * 4), aB = new Float32Array(N * 4), aM = new Float32Array(N * 4);
      const rv = () => { const v = new THREE.Vector3(rnd() * 2 - 1, (rnd() * 2 - 1) * 0.7, rnd() * 2 - 1); return v.length() < 0.1 ? v.set(1, 0, 0) : v.normalize(); };
      for (let s = 0; s < NS; s++) {
        const A = rv(); let B = rv().multiplyScalar(0.8).add(A).normalize();
        if (rnd() < 0.5) B = rv();
        const sp = 0.5 + rnd() * 1.1, lift = 0.01 + rnd() * 0.05, ph = rnd(), hue = rnd() < 0.7 ? rnd() * 0.3 : 0.7 + rnd() * 0.3, sz = 0.5 + rnd() * 0.8;
        for (let k = 0; k < NT; k++) {
          const i = s * NT + k;
          aA.set([A.x, A.y, A.z, sp], i * 4); aB.set([B.x, B.y, B.z, lift], i * 4);
          aM.set([ph, k / (NT - 1), hue, k === 0 ? sz * 1.4 : sz], i * 4);
        }
      }
      const tgeo = new THREE.BufferGeometry();
      tgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      tgeo.setAttribute('aA', new THREE.BufferAttribute(aA, 4)); tgeo.setAttribute('aB', new THREE.BufferAttribute(aB, 4)); tgeo.setAttribute('aM', new THREE.BufferAttribute(aM, 4));
      this.trafficU = { uTime: U.uTime, uR: { value: R }, uCenter: { value: new THREE.Vector3() }, uFrame: { value: new THREE.Matrix3() } };
      const tr = new THREE.Points(tgeo, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: S.VS_TRAFFIC, fragmentShader: S.FS_TRAFFIC, uniforms: this.trafficU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      tr.frustumCulled = false; tr.renderOrder = 7; this.scene.add(tr);
      // Selene
      this.occ.selene = [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)];
      this.occ.selene[0].w = R * 0.98;
      const sm = new THREE.Mesh(planetGeo, mat(S.FS_ROCK, S.VS_PLANET, { uBase: { value: new THREE.Vector3(0.3, 0.28, 0.26) }, uCrater: { value: 4.0 }, uHeat: { value: 0 }, uBump: { value: 5.0 }, uIce: { value: 0.0 }, uOcc: { value: this.occ.selene } }));
      sm.scale.setScalar(AMOON.R); this.scene.add(sm); this.seleneMesh = sm;
    }
    // Ochre
    {
      const g = mkGroup('ochre'); const R = ORB.ochre.R; this.occ.ochre = arr4(2);
      const mesh = new THREE.Mesh(planetGeo, mat(S.FS_OCHRE, S.VS_PLANET, { uOcc: { value: this.occ.ochre } }));
      mesh.scale.setScalar(R); mesh.rotation.z = 0.2; g.add(mesh); this.ochreMesh = mesh;
      mkAtmo(R, R + 5.5, 1.5, [0.03, 0.026, 0.018], 0.05, 0.62, [1, 0.8, 0.55], 0.0, g);
    }
    // Caldera: the banded giant, rings, moons
    {
      const g = mkGroup('giant'); const R = ORB.giant.R;
      const tilt = new THREE.Group(); tilt.quaternion.copy(GQ); g.add(tilt);
      this.occ.giant = arr4(3); this.occ.ring = arr4(4);
      const gu = { uC0: { value: new THREE.Vector3(0.22, 0.12, 0.075) }, uC1: { value: new THREE.Vector3(0.62, 0.42, 0.25) }, uC2: { value: new THREE.Vector3(0.88, 0.75, 0.55) }, uC3: { value: new THREE.Vector3(0.95, 0.9, 0.8) },
        uRingN: { value: RING_N.clone() }, uBandF: { value: 31 }, uStorm: { value: 1 }, uContrast: { value: 1 }, uRingOn: { value: 1 }, uR: { value: R }, uSwirl: { value: 1 }, uOcc: { value: this.occ.giant } };
      const mesh = new THREE.Mesh(planetGeo, mat(S.FS_GIANT, S.VS_PLANET, gu)); mesh.scale.setScalar(R); tilt.add(mesh); this.giantMesh = mesh;
      const rg = new THREE.RingGeometry(1.34, 2.46, hi ? 384 : 192, 1); rg.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(rg, mat(S.FS_RING, S.VS_PLANET, { uRingN: { value: RING_N.clone() }, uR: { value: R }, uOcc: { value: this.occ.ring } }, { transparent: true, side: THREE.DoubleSide, depthWrite: true }));
      ring.scale.setScalar(R); ring.renderOrder = 2; tilt.add(ring);
      mkAtmo(R, R + 22, 5.5, [0.012, 0.016, 0.026], 0.012, 0.7, [1, 0.85, 0.65], 0.0, g);
      this.gMoons = GMOONS.map((m, i) => {
        const occ = arr4(4);
        const me = new THREE.Mesh(planetGeo, mat(S.FS_ROCK, S.VS_PLANET, { uBase: { value: new THREE.Vector3(...m.base) }, uCrater: { value: m.crater }, uHeat: { value: m.heat }, uBump: { value: 5.0 }, uIce: { value: m.ice }, uOcc: { value: occ } }));
        me.scale.setScalar(m.R); this.scene.add(me); return { mesh: me, occ };
      });
    }
    // Glacies: pale ice giant
    {
      const g = mkGroup('ice'); const R = ORB.ice.R; this.occ.ice = arr4(3);
      const gu = { uC0: { value: new THREE.Vector3(0.1, 0.3, 0.38) }, uC1: { value: new THREE.Vector3(0.2, 0.52, 0.6) }, uC2: { value: new THREE.Vector3(0.45, 0.72, 0.76) }, uC3: { value: new THREE.Vector3(0.72, 0.86, 0.88) },
        uRingN: { value: new THREE.Vector3(0, 1, 0) }, uBandF: { value: 15 }, uStorm: { value: 0 }, uContrast: { value: 0.35 }, uRingOn: { value: 0 }, uR: { value: R }, uSwirl: { value: 0.5 }, uOcc: { value: this.occ.ice } };
      const mesh = new THREE.Mesh(planetGeo, mat(S.FS_GIANT, S.VS_PLANET, gu)); mesh.scale.setScalar(R); mesh.rotation.z = 1.2; g.add(mesh); this.iceMesh = mesh;
      mkAtmo(R, R + 13, 3.0, [0.02, 0.065, 0.1], 0.01, 0.7, [0.8, 1, 1.1], 0.0, g);
    }

    // ── asteroid belt ──
    {
      const ico = new THREE.IcosahedronGeometry(1, 2);
      const pa = ico.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), l = Math.hypot(x, y, z), nx = x / l, ny = y / l, nz = z / l;
        const d = 1 + 0.2 * Math.sin(5.1 * nx + 1.3) * Math.sin(4.3 * ny + 2.1) * Math.sin(5.7 * nz + 0.7) + 0.1 * Math.sin(11 * nx + 3 * ny) * Math.cos(9 * nz - 2 * nx);
        pa.setXYZ(i, nx * d, ny * d, nz * d);
      }
      const N = hi ? 6500 : 2600, Nsw = Math.round(N * 0.12);
      const geo = new THREE.InstancedBufferGeometry(); geo.index = ico.index;
      geo.setAttribute('position', pa);
      const aOrb = new Float32Array(N * 4), aTum = new Float32Array(N * 4), aSeed = new Float32Array(N * 4);
      for (let i = 0; i < N; i++) {
        let a, ph, y, sz;
        if (i < N - Nsw) { a = 6900 + gauss() * 620; ph = rnd() * 6.2832; y = gauss() * 45; sz = 0.8 + Math.pow(rnd(), 5) * 7 + (rnd() < 0.006 ? 12 : 0); }
        else { a = 6900 + (rnd() - 0.5) * 500; ph = 1.9 + (rnd() - 0.5) * 0.09; y = (rnd() - 0.5) * 120; sz = 2.5 + Math.pow(rnd(), 2.5) * 14; }
        aOrb.set([a, ph, y, sz], i * 4);
        const ax = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
        aTum.set([ax.x, ax.y, ax.z, (rnd() - 0.5) * 0.5], i * 4);
        aSeed.set([0.7 + rnd() * 0.5, 0.6 + rnd() * 0.5, 0.7 + rnd() * 0.4, rnd()], i * 4);
      }
      geo.setAttribute('aOrb', new THREE.InstancedBufferAttribute(aOrb, 4));
      geo.setAttribute('aTum', new THREE.InstancedBufferAttribute(aTum, 4));
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 4));
      geo.instanceCount = N;
      const bm = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: S.VS_ROCK, fragmentShader: S.FS_ROCK_INST, uniforms: { ...U } });
      const belt = new THREE.Mesh(geo, bm); belt.frustumCulled = false; this.scene.add(belt); this.belt = belt;
    }

    // ── comet ──
    {
      const g = new THREE.Group(); this.scene.add(g); this.cometG = g;
      const nu = new THREE.Mesh(planetGeo, mat(S.FS_ROCK, S.VS_PLANET, { uBase: { value: new THREE.Vector3(0.05, 0.045, 0.04) }, uCrater: { value: 3 }, uHeat: { value: 0 }, uBump: { value: 3 }, uIce: { value: 0 }, uOcc: { value: arr4(4) } }));
      nu.scale.set(7, 5, 6); g.add(nu);
      this.comaMat = mat(S.FS_COMA, S.VS_BILL, { uSize: { value: 140 }, uCenter: { value: new THREE.Vector3() }, uAct: { value: 1 } }, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const coma = new THREE.Mesh(quad, this.comaMat); coma.frustumCulled = false; coma.renderOrder = 8; this.scene.add(coma); this.coma = coma;
      const NT = hi ? 9000 : 3500; const aT = new Float32Array(NT * 4), aR = new Float32Array(NT * 2);
      for (let i = 0; i < NT; i++) {
        const kind = i < NT * 0.4 ? 0 : 1;
        aT.set([Math.pow(rnd(), kind ? 0.8 : 0.9), gauss() * 0.5, gauss() * 0.5, kind], i * 4); aR.set([rnd(), rnd()], i * 2);
      }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NT * 3), 3));
      tg.setAttribute('aT', new THREE.BufferAttribute(aT, 4)); tg.setAttribute('aR', new THREE.BufferAttribute(aR, 2));
      this.tailU = { uComet: { value: new THREE.Vector3() }, uAway: { value: new THREE.Vector3(1, 0, 0) }, uSide: { value: new THREE.Vector3(0, 0, 1) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uLen: { value: 2000 }, uAct: { value: 1 }, uTime: U.uTime };
      const tails = new THREE.Points(tg, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: S.VS_TAIL, fragmentShader: S.FS_TAIL, uniforms: this.tailU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      tails.frustumCulled = false; tails.renderOrder = 8; this.scene.add(tails);
    }

    // ── orbit traces (very faint) ──
    for (const k in ORB) {
      const pts = [], o = ORB[k];
      for (let i = 0; i < 256; i++) { const oo = { ...o, ph: (i / 256) * Math.PI * 2 }; pts.push(kepler({ ...oo, a: o.a }, 0, new THREE.Vector3())); }
      const lg = new THREE.BufferGeometry().setFromPoints(pts);
      const ln = new THREE.LineLoop(lg, new THREE.LineBasicMaterial({ color: new THREE.Color(0.35, 0.5, 0.8).multiplyScalar(0.07), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      ln.frustumCulled = false; this.scene.add(ln);
    }

    // bodies for the interface
    this.bodies = Object.keys(ORB).map((k) => ({ name: k, label: ORB[k].label, gloss: ORB[k].gloss, position: () => this._p[k].clone(), radius: ORB[k].R }));
    this._place(0);
    this._buildPresets();
  }

  // ── placement of everything at time t ──
  _place(t) {
    const U = this.U; U.uTime.value = t;
    for (const k in ORB) { this.planetPos(k, t, this._p[k]); this._g[k].position.copy(this._p[k]); }
    const A = this._p.aurelia, G = this._p.giant;
    const spin = this.spinOf(t);
    this.aSurf.rotation.y = spin; this.spinU.value = spin; this.cloudAng.value = t * 0.006;
    this.stSpin.rotation.y = t * 0.012;
    this.tilt.updateMatrixWorld(true);
    this.ochreMesh.rotation.y = t * 0.02; this.cinderMesh.rotation.y = t * 0.01; this.iceMesh.rotation.y = t * 0.05;
    this.giantMesh.rotation.y = t * 0.08;
    this.sunG.rotation.y = t * 0.004;
    // moons
    const sel = this.auroraMoonPos(t, this._m.selene || (this._m.selene = new THREE.Vector3()));
    this.seleneMesh.position.copy(sel); this.seleneMesh.rotation.y = t * 0.02;
    this.occ.aurelia[0].set(sel.x, sel.y, sel.z, AMOON.R);
    this.occ.aurelia[1].set(0, 0, 0, 0);
    this.occ.selene[0].set(A.x, A.y, A.z, ORB.aurelia.R * 0.98);
    const gm = GMOONS.map((m, i) => this.giantMoonPos(i, t, this._m['g' + i] || (this._m['g' + i] = new THREE.Vector3())));
    this.gMoons.forEach((m, i) => {
      m.mesh.position.copy(gm[i]); m.mesh.rotation.y = t * 0.03;
      m.occ[0].set(G.x, G.y, G.z, ORB.giant.R * 0.99);
      let o = 1; for (let j = 0; j < 3; j++) if (j !== i) m.occ[o++].set(gm[j].x, gm[j].y, gm[j].z, GMOONS[j].R);
      m.occ[3].set(0, 0, 0, 0);
    });
    for (let i = 0; i < 3; i++) { this.occ.giant[i].set(gm[i].x, gm[i].y, gm[i].z, GMOONS[i].R); this.occ.ring[i].set(gm[i].x, gm[i].y, gm[i].z, GMOONS[i].R); }
    this.occ.ring[3].set(0, 0, 0, 0);
    // station / traffic follow the world
    this.trafficU.uCenter.value.copy(A);
    // comet
    const c = this.cometPos(t, this.comet);
    this.cometG.position.copy(c); this.tailU.uComet.value.copy(c); this.comaMat.uniforms.uCenter.value.copy(c);
    const away = c.clone().normalize(); const side = new THREE.Vector3().crossVectors(away, new THREE.Vector3(0, 1, 0)).normalize();
    this.tailU.uAway.value.copy(away); this.tailU.uSide.value.copy(side); this.tailU.uUp.value.crossVectors(side, away).normalize();
    const act = Math.min(1.3, Math.pow(2600 / Math.max(c.length(), 600), 1.4));
    this.tailU.uAct.value = act; this.comaMat.uniforms.uAct.value = act; this.tailU.uLen.value = 600 + 2400 * Math.min(1, act);
  }

  _buildPresets() {
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const Y = V(0, 1, 0);
    const P = [];
    const sunDirFrom = (p) => p.clone().negate().normalize();
    const pk = (name, tt, camFn, extra = {}) => {
      const o = camFn(tt);
      P.push({ name, t: tt, pos: o.pos.toArray(), target: o.target.toArray(), fov: o.fov ?? 50, ...extra, ...(o.extra || {}) });
    };
    // 1. day/night terminator of the living world, city lights, the sun's glint
    pk('terminator', 40, (t) => {
      const A = this.planetPos('aurelia', t), S = sunDirFrom(A), Pp = new THREE.Vector3().crossVectors(S, Y).normalize();
      const dir = S.clone().multiplyScalar(-0.2).addScaledVector(Pp, 0.97).addScaledVector(Y, 0.1).normalize();
      const pos = A.clone().addScaledVector(dir, 330);
      return { pos, target: A.clone().addScaledVector(Pp, -18).addScaledVector(Y, 6), fov: 42 };
    });
    // 2. the giant, backlit
    pk('giant_backlit', 60, (t) => {
      const G = this.planetPos('giant', t), S = sunDirFrom(G), Pp = new THREE.Vector3().crossVectors(S, RING_N).normalize();
      const dir = S.clone().multiplyScalar(-0.93).addScaledVector(Pp, 0.33).addScaledVector(RING_N, 0.16).normalize();
      const pos = G.clone().addScaledVector(dir, 2000);
      return { pos, target: G.clone().addScaledVector(Pp, 100).addScaledVector(RING_N, -20), fov: 46, extra: { exposure: 0.85 } };
    });
    // 3. rings lit by the sun, casting shadow on the planet
    pk('giant_rings', 130, (t) => {
      const G = this.planetPos('giant', t), S = sunDirFrom(G), Pp = new THREE.Vector3().crossVectors(S, RING_N).normalize();
      const dir = S.clone().multiplyScalar(0.25).addScaledVector(Pp, 0.93).addScaledVector(RING_N, 0.3).normalize();
      return { pos: G.clone().addScaledVector(dir, 1650), target: G.clone().addScaledVector(Pp, -40), fov: 44 };
    });
    // 4. a moon in front of the giant
    {
      const i = 1; const m = GMOONS[i];
      // time when the moon is ~55° from the sunward direction, on the lit hemisphere
      const t0 = (() => {
        let best = 0, bs = -9;
        for (let t = 0; t < 400; t += 0.5) {
          const G = this.planetPos('giant', t), M = this.giantMoonPos(i, t), S = sunDirFrom(G);
          const d = M.clone().sub(G).normalize();
          const sc = -Math.abs(d.dot(S) - 0.5);
          if (sc > bs) { bs = sc; best = t; }
        }
        return best;
      })();
      pk('moon_giant', t0, (t) => {
        const G = this.planetPos('giant', t), M = this.giantMoonPos(i, t);
        const out = M.clone().sub(G).normalize(); const side = new THREE.Vector3().crossVectors(out, RING_N).normalize();
        const pos = M.clone().addScaledVector(out, 190).addScaledVector(side, -60).addScaledVector(RING_N, 40);
        return { pos, target: G.clone().addScaledVector(side, 70), fov: 42 };
      });
    }
    // 5. the star, close
    pk('sun', 0, (t) => {
      const lat = 0.17, ang = 0.0;
      const pt = V(Math.cos(lat) * Math.cos(ang), Math.sin(lat), Math.cos(lat) * Math.sin(ang)).multiplyScalar(SUN_R * 1.12);
      const tan = V(0, 0.1, -1).normalize();
      return { pos: pt.clone().addScaledVector(tan, 520).addScaledVector(V(1, 0.1, 0), 150), target: pt.clone().addScaledVector(V(-1, 0, 0), 60), fov: 52, extra: { exposure: 0.45 } };
    });
    // 6. establishing: the inner system with the sun blazing
    pk('establishing', 120, (t) => {
      const A = this.planetPos('aurelia', t), S = sunDirFrom(A), Pp = new THREE.Vector3().crossVectors(S, Y).normalize();
      const pos = A.clone().addScaledVector(Pp, 650).addScaledVector(S, -150).addScaledVector(Y, 220);
      return { pos, target: A.clone().addScaledVector(S, 500), fov: 62, extra: { exposure: 0.8 } };
    });
    // 7. the belt with the sun beyond
    pk('belt', 0, () => {
      const th = 1.9, r = 6900;
      const c = V(r * Math.cos(th), 0, r * Math.sin(th));
      const radial = c.clone().normalize(), tan = V(-Math.sin(th), 0, Math.cos(th));
      const pos = c.clone().addScaledVector(radial, 60).addScaledVector(Y, 10);
      const f = tan.clone().multiplyScalar(Math.cos(0.62)).addScaledVector(radial, -Math.sin(0.62));
      return { pos, target: pos.clone().addScaledVector(f, 400).addScaledVector(Y, -8), fov: 58, extra: { exposure: 0.9 } };
    });
    // 8. low orbit: the ring station and traffic
    pk('station', 25, (t) => {
      const A = this.planetPos('aurelia', t), S = sunDirFrom(A);
      const ringN = V(0.2, 1, -0.14).normalize();
      const sp = this.stSpin ? 0 : 0;
      const u = new THREE.Vector3().crossVectors(ringN, S).normalize(); // in-plane, perpendicular to the sun
      const w = new THREE.Vector3().crossVectors(ringN, u).normalize();
      const RR = ORB.aurelia.R * 1.3;
      const base = u.clone().multiplyScalar(0.94).addScaledVector(w, 0.34).normalize();
      const ringPt = A.clone().addScaledVector(base, RR);
      const tang = new THREE.Vector3().crossVectors(ringN, base).normalize();
      const pos = ringPt.clone().addScaledVector(base, 55).addScaledVector(ringN, 18).addScaledVector(tang, -95);
      return { pos, target: A.clone().addScaledVector(tang, 20).addScaledVector(base, 40).addScaledVector(S, -40).addScaledVector(Y, -18), fov: 48 };
    });
    this.presets = P;
  }

  enter() {
    const t = this._t;
    const A = this.planetPos('aurelia', t), S = A.clone().negate().normalize(), Pp = new THREE.Vector3().crossVectors(S, new THREE.Vector3(0, 1, 0)).normalize();
    const dir = S.clone().multiplyScalar(0.4).addScaledVector(Pp, 0.9).addScaledVector(new THREE.Vector3(0, 1, 0), 0.14).normalize();
    const pos = A.clone().addScaledVector(dir, 560);
    return { position: pos, forward: A.clone().sub(pos).normalize() };
  }

  speedScale(pos) {
    let d = Math.max(0, pos.length() - SUN_R);
    for (const k in ORB) d = Math.min(d, Math.max(0, pos.distanceTo(this._p[k]) - ORB[k].R));
    d = Math.min(d, Math.max(0, pos.distanceTo(this._m.selene) - AMOON.R));
    for (let i = 0; i < 3; i++) d = Math.min(d, Math.max(0, pos.distanceTo(this._m['g' + i]) - GMOONS[i].R));
    return Math.min(1, Math.max(0.035, d / 800));
  }

  constrain(position) {
    const p = position.clone();
    const push = (c, r) => { const d = p.distanceTo(c); if (d < r) { const n = p.clone().sub(c); if (n.lengthSq() < 1e-6) n.set(0, 1, 0); p.copy(c).addScaledVector(n.normalize(), r); } };
    push(new THREE.Vector3(), SUN_R + 40);
    for (const k in ORB) push(this._p[k], ORB[k].R + 4);
    push(this._m.selene, AMOON.R + 3);
    for (let i = 0; i < 3; i++) push(this._m['g' + i], GMOONS[i].R + 3);
    return p;
  }

  setTime(t) { this._t = t; this._place(t); }

  update(dt, t, ctx) {
    this._t = t; this._place(t);
    const cam = ctx && ctx.camera ? ctx.camera.position : new THREE.Vector3(0, 0, 1e4);
    const vp = ctx && ctx.vessel && ctx.vessel.position ? ctx.vessel.position : cam;
    // key light: toward the sun from the vessel
    this.keyLight.dir.copy(vp).negate().normalize();
    this.keyLight.intensity = 2.6 * Math.pow(3400 / Math.max(vp.length(), 600), 0.55);
    // sky follows the camera
    this.sky.position.copy(cam);
    // sun glare quad scales with distance
    const dS = cam.length();
    const size = Math.max(SUN_R * 9, dS * 0.05);
    this.coronaMat.uniforms.uSize.value = size; this.coronaMat.uniforms.uSizeR.value = size / SUN_R;
    this.comaMat.uniforms.uSize.value = Math.max(110, cam.distanceTo(this.comet) * 0.02);
    // atmosphere shells: be correct from inside as well
    for (const m of this.atmos) {
      const c = m.parent.position; const inside = cam.distanceTo(c) < m.userData.top * 1.002;
      const mt = m.material; const want = inside ? THREE.BackSide : THREE.FrontSide;
      if (mt.side !== want) { mt.side = want; mt.depthTest = !inside; mt.needsUpdate = true; }
    }
  }

  post(t, ctx) {
    const cam = ctx && ctx.camera ? ctx.camera.position : new THREE.Vector3(0, 0, 3400);
    const d = cam.length();
    let exposure = 1.0;
    const pr = ctx && ctx.preset;
    if (pr && pr.exposure) exposure = pr.exposure;
    return { exposure, bloom: 0.1, streak: 0.07, streakThresh: 2.5, sat: 1.06, contrast: 1.05, vignette: 0.5, ca: 0.2 };
  }
}
