// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: genesis — the birth of everything (≈62 s, voiced)
//
//  0–12.1  a single point of warm light breathes in the dark
//  12.1    "broke": the point detonates (post flash); a self-similar turbulent
//          plasma streams outward (scale factor a ∝ t^½, radiation era)
//  13–31   it cools along the Planck locus, blue-white → gold → 3000 K amber;
//          photons random-walk (Thomson scattering) in an opaque fog
//  31.0    recombination: within 1.2 s the fog clears, photons free-stream and
//          the last-scattering sphere shows a Gaussian random field with the
//          CMB's ~1° acoustic scale; it recedes, redshifted, into a backdrop
//  35–44   the dark ages: tiny density ripples grow (δ ∝ D)
//  42–58   structure formation in the Zel'dovich approximation: x = q + D·ψ(q),
//          ρ = 1/|det(I + D ∂ψ/∂q)| — sheets, filaments, glowing caustics
//  51.2    "born": the first stars ignite, densest peaks first, rippling
//          outward along the web; 53+ galaxies settle at the nodes
//  59.5    a supernova; 62.0 the camera plunges into the home galaxy
//
//  Explore mode (enter() without setTime): the finished web, breathing, with a
//  portal into the home galaxy.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { blackbodyRGB } from '../../shared/glsl.js';
import { buildWeb, fineSnapshots, rng, gauss } from './cosmology.js';
import * as S from './shaders.js';

const L = 1000;                       // periodic box, world units (vessel ≈ 1)
const CUE = { point: 2.0, bang: 12.1, recomb: 31.0, born: 51.2, nova: 59.5, end: 62.0 };
const FINE_N = 128, FINE_SNAPS = [0.6, 0.75, 0.88, 1.0];   // fine gas-glow grid (high quality)

// fast float → half (non-negative values; flush tiny to 0, clamp to 65504)
const H_F = new Float32Array(1), H_U = new Uint32Array(H_F.buffer);
const half = (v) => { H_F[0] = v; const b = H_U[0], e = ((b >>> 23) & 0xff) - 112; return e <= 0 ? 0 : e >= 31 ? 0x7bff : (e << 10) | ((b >>> 13) & 0x3ff); };

// ── small curve toolkit (everything is a pure function of t) ────────────────
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const sstep = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const wrapD = (a) => a - L * Math.round(a / L);
// eased holds between keys (zero slope at each key): fades, grades, fov
function ease(keys) {
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 0; i < keys.length - 1; i++) {
      const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
      if (t <= t1) { const u = (t - t0) / (t1 - t0); return v0 + (v1 - v0) * u * u * (3 - 2 * u); }
    }
    return keys[keys.length - 1][1];
  };
}
// C¹ Hermite / Catmull-Rom through time keys [[t, a, b, c...]] (no stops at keys)
function spline(keys) {
  const n = keys.length, dim = keys[0].length - 1;
  const tan = keys.map((k, i) => {
    const p = keys[Math.max(0, i - 1)], q = keys[Math.min(n - 1, i + 1)];
    const dt = q[0] - p[0] || 1;
    const m = [];
    for (let d = 1; d <= dim; d++) m.push((q[d] - p[d]) / dt);
    return m;
  });
  return (t, out = new Array(dim)) => {
    if (t <= keys[0][0]) { for (let d = 0; d < dim; d++) out[d] = keys[0][d + 1]; return out; }
    if (t >= keys[n - 1][0]) { for (let d = 0; d < dim; d++) out[d] = keys[n - 1][d + 1]; return out; }
    let i = 0;
    while (i < n - 2 && t > keys[i + 1][0]) i++;
    const k0 = keys[i], k1 = keys[i + 1], h = k1[0] - k0[0], s = (t - k0[0]) / h;
    const s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    for (let d = 0; d < dim; d++) out[d] = h00 * k0[d + 1] + h10 * h * tan[i][d] + h01 * k1[d + 1] + h11 * h * tan[i + 1][d];
    return out;
  };
}
const spline1 = (keys) => { const f = spline(keys), o = [0]; return (t) => f(t, o)[0]; };
const logSpline = (keys) => { const f = spline1(keys.map(([t, v]) => [t, Math.log(v)])); return (t) => Math.exp(f(t)); };

// ── the timeline ────────────────────────────────────────────────────────────
const K = {
  temp: logSpline([[12.1, 40000], [13.3, 22000], [15.9, 9500], [18, 3900], [21, 4300], [24, 4000], [28, 3400], [31, 3000], [33, 2900]]),
  pgain: logSpline([[12.1, 2.8], [12.35, 1.8], [13.5, 0.95], [16, 0.62], [18, 0.4], [21, 0.36], [24, 0.34], [28, 0.3], [31, 0.28], [32.2, 0.26]]),
  freq: ease([[12.1, 0.33], [14.5, 0.6], [18, 0.85], [22, 0.95]]),
  kappa: ease([[12.1, 0.03], [14, 0.12], [16, 0.3], [19, 0.4], [21, 0.45], [30.7, 0.5], [31.0, 0.3], [31.5, 0.05], [32.2, 0.0]]),
  ridge: ease([[12.1, 0.9], [14, 0.6], [16.5, 0.2], [20, 0.1]]),
  core: logSpline([[12.1, 14], [12.35, 8], [13, 4], [14, 2.2], [16, 0.9], [18, 0.25], [20, 0.03], [22, 0.002]]),
  depthFade: ease([[13, 0.0], [15, 0.15], [19, 0.15], [21.5, 0.07]]),
  farGlow: ease([[30.9, 1], [31.6, 0]]),
  plasma: ease([[32.0, 1], [32.6, 0]]),
  rush: ease([[12.6, 0], [13.6, 1], [19.5, 1], [21.5, 0]]),
  cmb: ease([[31.0, 0], [31.5, 0.28], [32.2, 0.46], [33.5, 0.4], [35.5, 0.11], [38, 0.01], [44, 0.0025], [50, 0.0012], [62, 0.001]]),
  cmbSmooth: ease([[34, 0], [37.5, 1]]),
  cmbRed: ease([[33.5, 0], [37, 0.7], [44, 0.85]]),
  s: spline1([[35.5, 0.0], [38, 0.04], [40, 0.09], [42, 0.18], [44, 0.32], [46, 0.48], [48, 0.62], [50, 0.75], [52, 0.86], [54, 0.94], [56, 0.985], [58, 1.0], [62, 1.0]]),
  rip: ease([[36, 0], [38.5, 1], [44, 1], [47.5, 0]]),
  ripGain: ease([[36, 0], [39, 1.2], [42, 1.9], [44, 2.4]]),
  focus: ease([[46, 0], [52, 0.3], [58, 0.7], [62, 0.7]]),
  webG: ease([[42, 0], [47, 1]]),
  part: ease([[37, 0], [39, 0.2], [41, 0.3], [44, 0.4], [48, 0.8], [52, 1.0]]),
  photon: ease([[20, 0], [22, 1], [31.1, 1], [31.9, 0]]),
  // post
  exposure: ease([[0, 1.0], [12.0, 1.0], [12.1, 0.72], [13, 0.76], [16, 0.78], [21, 0.95], [30, 1.05], [33, 1.0], [36, 1.25], [44, 1.3], [48, 1.15], [56, 1.0], [58.5, 0.95], [60, 1.0], [61.5, 1.1], [62, 1.9]]),
  bloom: ease([[0, 0.13], [11.9, 0.15], [12.1, 0.32], [13, 0.22], [16, 0.16], [22, 0.12], [31, 0.1], [36, 0.08], [48, 0.1], [58, 0.11], [61.5, 0.15], [62, 0.3]]),
  mist: ease([[0, 0], [12.05, 0], [12.1, 0.2], [14, 0.1], [20, 0.05], [31, 0.03], [36, 0.0], [46, 0.012], [61, 0.03], [62, 0.25]]),
  streak: ease([[0, 0.1], [11.9, 0.12], [12.1, 0.35], [13, 0.12], [16, 0.05], [30, 0.04], [36, 0.03], [50.5, 0.04], [51.5, 0.08], [55, 0.05], [59.2, 0.05], [59.7, 0.14], [61, 0.07], [62, 0.18]]),
  ca: ease([[0, 0.2], [12.05, 0.2], [12.1, 0.9], [14, 0.4], [20, 0.25]]),
  vignette: ease([[0, 0.75], [12.0, 0.75], [12.15, 0.25], [18, 0.45], [31, 0.5], [36, 0.62], [50, 0.55], [62, 0.35]]),
  sat: ease([[0, 1.0], [12.1, 0.85], [13.6, 1.0], [16, 1.3], [19.5, 1.3], [21, 1.15], [30, 1.12], [32, 0.95], [36, 1.0], [48, 1.06]]),
};

// camera, in a frame anchored on the home node H: p = H + u·a + r·b + v·c
const CAM_POS = spline([
  [0, 561, 0, 0], [12.1, 558.6, 0, 0], [16, 558.0, 0.4, 0.2], [21, 556.5, 1.0, 0.5], [26, 553, 1.8, 1.0], [31, 549, 2.6, 1.5],
  [35.5, 543, 4, 2.5], [40, 524, 10, 6], [44, 486, 22, 13], [48, 424, 36, 21], [50, 390, 41, 24], [52, 355, 43, 25],
  [54, 318, 41, 23], [56, 276, 34, 18], [58, 214, 22, 11], [59.5, 150, 12, 6], [60.5, 100, 5.5, 3], [61, 70, 3, 1.6],
  [61.5, 38, 1.2, 0.7], [62, 4.5, 0, 0], [63, -20, 0, 0],
]);
const CAM_TGT = spline([
  [0, 548, 0, 0], [12.1, 548, 0, 0], [24, 530, -1, 0.5], [31, 400, -4, 3], [36, 200, -10, 4], [44, 0, -40, -6],
  [50, 0, -28, -4], [52, 0, -22, -3], [56, 0, -8, 0], [58, 0, -2, 0], [60, 0, 0, 0], [63, 0, 0, 0],
]);
const CAM_FOV = ease([[0, 30], [11.9, 27], [12.1, 27], [12.35, 72], [15, 70], [20, 62], [30.6, 56], [32.4, 42], [35, 46], [38, 56], [44, 56], [52, 54], [58, 50], [60.5, 52], [61.5, 58], [62, 70]]);
const CAM_ROLL = ease([[0, 0], [40, 0], [46, 0.05], [52, 0.08], [56, 0.04], [60, 0], [62, 0]]);

const PRESET_TIMES = [['point', 2.5], ['bang', 12.3], ['rush', 18], ['fire', 24], ['firstlight', 32], ['darkages', 40],
  ['web', 50], ['firststars', 52], ['galaxies', 58], ['dive', 61.5]];

const tri = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
};
const additive = { transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending };

export default class GenesisRealm extends Realm {
  static id = 'genesis';
  static title = 'Genesis';
  static gloss = 'the first light';

  constructor(app) {
    super(app);
    this.mode = 'explore';
    this.t = 0;
    this.webGain = 0.09;
    this.near = 0.05; this.far = 6000;
    this._v = new THREE.Vector3(); this._f = new THREE.Vector3(); this._w = new THREE.Vector3();
    this.camI = new THREE.PerspectiveCamera(50, 16 / 9, this.near, this.far);
  }

  async init() {
    const hi = this.app.quality !== 'low';
    this.hi = hi;
    this.web = buildWeb({ N: 64, L, np: hi ? 96 : 60 });
    if (hi) this.web.fine = fineSnapshots(this.web, FINE_N, FINE_SNAPS);
    this.partScale = Math.min(4, 884736 / this.web.count);
    this._choosePath();
    this.U = { uS: { value: 1 }, uL: { value: L }, uWrapC: { value: new THREE.Vector3() },
      uFocus: { value: 0 }, uFocusP: { value: this.H.clone() }, uFocusR: { value: 220 } };
    this._buildSky(hi);
    this._buildWebPoints();
    this._buildStars();
    this._buildGalaxies(hi);
    this._buildHero();
    this._buildPhotons(hi);
    this._buildGlints();
    this._bakeCMB(hi);
    this._chooseNova();
    this._buildPresets();
    const Hn = this.H.clone();
    this.portals = [{ id: 'home', to: 'galaxy', position: Hn, radius: 16, label: 'The Galaxy', gloss: 'home' }];
    this.flight = {
      cruise: 22, boost: 200, accel: 2.2, camDist: 3.2, camHeight: 0.9, scale: 1,
      speedScale: (p) => {
        const d = Math.hypot(wrapD(p.x - this.H.x), wrapD(p.y - this.H.y), wrapD(p.z - this.H.z));
        return 0.25 + 0.75 * sstep(24, 170, d);
      },
    };
    this.keyLight = { dir: this.u.clone().negate(), color: new THREE.Color(1.0, 0.9, 0.76), intensity: 1.6 };
  }

  // ── pick the home node and an approach direction with a rich view ─────────
  _choosePath() {
    const nodes = this.web.nodes;
    const H = new THREE.Vector3().fromArray(nodes[0].pos);
    const r = rng(4242);
    const dir = new THREE.Vector3(), rel = new THREE.Vector3();
    let best = null, bestScore = -1e9;
    for (let c = 0; c < 320; c++) {
      const z = r() * 2 - 1, ph = r() * Math.PI * 2, sq = Math.sqrt(1 - z * z);
      dir.set(sq * Math.cos(ph), z * 0.55, sq * Math.sin(ph)).normalize();
      const V = H.clone().addScaledVector(dir, 390);
      let score = 0;
      for (let i = 1; i < nodes.length; i++) {
        const n = nodes[i];
        rel.set(wrapD(n.pos[0] - V.x), wrapD(n.pos[1] - V.y), wrapD(n.pos[2] - V.z));
        const d = rel.length();
        const along = -rel.dot(dir);
        const cos = along / d;
        if (d > 110 && d < 700 && cos > Math.cos(0.5)) score += Math.sqrt(n.rho) * (1.2 - Math.abs(cos - 0.95));
        const nearH = Math.hypot(wrapD(n.pos[0] - H.x), wrapD(n.pos[1] - H.y), wrapD(n.pos[2] - H.z));
        if (along > -40 && along < 560 && nearH > 70) {
          const perp = Math.sqrt(Math.max(d * d - along * along, 0));
          if (perp < 45) score -= 8;
        }
      }
      if (score > bestScore) { bestScore = score; best = dir.clone(); }
    }
    this.H = H;
    this.u = best;
    const f = best.clone().negate();
    this.r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    this.v = new THREE.Vector3().crossVectors(this.r, f).normalize();
    this.P0 = this.local(548, 0, 0);
    this.heroN = this.u.clone().multiplyScalar(0.8).addScaledVector(this.v, 0.6).normalize();
  }
  local(a, b, c, out = new THREE.Vector3()) {
    return out.copy(this.H).addScaledVector(this.u, a).addScaledVector(this.r, b).addScaledVector(this.v, c);
  }

  // ── the director's camera ─────────────────────────────────────────────────
  cameraAt(t) {
    const p = CAM_POS(t), q = CAM_TGT(t);
    const position = this.local(p[0], p[1], p[2]);
    const target = this.local(q[0], q[1], q[2]);
    const fwd = target.clone().sub(position).normalize();
    const roll = CAM_ROLL(t);
    const up = this.v.clone().multiplyScalar(Math.cos(roll)).addScaledVector(new THREE.Vector3().crossVectors(fwd, this.v), Math.sin(roll)).normalize();
    return { position, target, up, fov: CAM_FOV(t) };
  }

  setTime(t, ctx) {
    if (ctx && ctx.preset && ctx.preset.explore) { this.mode = 'explore'; return; }
    this.mode = 'intro';
    this.t = t;
  }

  enter() {
    this.mode = 'explore';
    const position = this.local(300, 38, 16);
    const forward = this.local(0, -10, 0).sub(position).normalize();
    return { position, forward };
  }

  // ── builders ──────────────────────────────────────────────────────────────
  _buildSky(hi) {
    const W = this.web, N = W.N;
    // density snapshots → two RGBA half-float 3D textures (periodic)
    const mk = (k0) => {
      const data = new Uint16Array(N * N * N * 4);
      for (let i = 0; i < N * N * N; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = half(W.snapGrids[k0 + c][i]);
      const tx = new THREE.Data3DTexture(data, N, N, N);
      tx.format = THREE.RGBAFormat; tx.type = THREE.HalfFloatType;
      tx.minFilter = tx.magFilter = THREE.LinearFilter;
      tx.wrapS = tx.wrapT = tx.wrapR = THREE.RepeatWrapping;
      tx.unpackAlignment = 1; tx.needsUpdate = true;
      return tx;
    };
    this.snapA = mk(0); this.snapB = mk(4);
    if (W.fine) {
      const tx = new THREE.Data3DTexture(W.fine, FINE_N, FINE_N, FINE_N);
      tx.format = THREE.RGBAFormat; tx.type = THREE.HalfFloatType;
      tx.minFilter = tx.magFilter = THREE.LinearFilter;
      tx.wrapS = tx.wrapT = tx.wrapR = THREE.RepeatWrapping;
      tx.unpackAlignment = 1; tx.needsUpdate = true;
      this.fineTex = tx;
      W.fine = null;
    }
    const U = (v) => ({ value: v });
    this.skyMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.SKY_VS, fragmentShader: S.SKY_FS,
      uniforms: {
        uCamWorld: U(new THREE.Matrix4()), uInvProj: U(new THREE.Matrix4()), uCamPos: U(new THREE.Vector3()), uT: U(0),
        uNoise: U(this.app.noise3D),
        uPlasma: U(0), uSig: U(0), uFreq: U(0.33), uKappa: U(0.1), uPGain: U(1), uTemp: U(6000), uRidge: U(0.5), uFar: U(20),
        uCore: U(0), uFireR: U(1e6), uFarGlow: U(1), uDepthFade: U(0), uRush: U(0), uE: U(new THREE.Vector3()),
        uCMB: U(null), uCMBGain: U(0), uCMBRed: U(0),
        uSnapA: U(this.snapA), uSnapB: U(this.snapB), uW0: U(new THREE.Vector4()), uW1: U(new THREE.Vector4()),
        uBias: U(0), uSAmp: U(1), uRip: U(0), uRipGain: U(0), uWebG: U(0), uWebGain: U(0.06), uVolFar: U(360), uCMBSmooth: U(0),
        uL: U(L), uGridN: U(N), uBreath: U(0),
        uFine: U(this.fineTex || null), uWF: U(new THREE.Vector4()), uFineMix: U(0), uFineN: U(FINE_N),
      },
      depthTest: false, depthWrite: false,
    });
    const m = new THREE.Mesh(tri(), this.skyMat);
    m.frustumCulled = false;
    this.skyScene = new THREE.Scene();
    this.skyScene.add(m);
    this.skyScale = hi ? 0.5 : 0.4;
    this.skyRT = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.FULL_VS, fragmentShader: S.COMPOSITE_FS,
      uniforms: { tSky: U(this.skyRT.texture), uTexel: U(new THREE.Vector2(1 / 4, 1 / 4)) },
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.comp = new THREE.Mesh(tri(), this.compMat);
    this.comp.frustumCulled = false;
    this.comp.renderOrder = -1000;
    this.scene.add(this.comp);
  }

  _buildWebPoints() {
    const W = this.web, su = this.skyMat.uniforms;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(W.aQ, 3));
    g.setAttribute('aPsi', new THREE.BufferAttribute(W.aPsi, 3));
    g.setAttribute('aDiag', new THREE.BufferAttribute(W.aDiag, 3));
    g.setAttribute('aOff', new THREE.BufferAttribute(W.aOff, 3));
    g.setAttribute('aRnd', new THREE.BufferAttribute(W.aRnd, 2));
    const U = (v) => ({ value: v });
    this.webMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.WEB_VS, fragmentShader: S.WEB_FS,
      uniforms: {
        ...this.U, uSnapA: su.uSnapA, uSnapB: su.uSnapB, uW0: su.uW0, uW1: su.uW1, uBias: su.uBias, uGridN: su.uGridN,
        uPx: U(600), uGain: U(1), uNearFade: U(22), uFar: U(330), uT: U(0), uBreath: U(0), uZ0: U(150), uAmp: U(1), uSigPx: U(0.45), uPS: U(3),
      },
      ...additive,
    });
    this.webPts = new THREE.Points(g, this.webMat);
    this.webPts.frustumCulled = false;
    this.scene.add(this.webPts);
  }

  _buildStars() {
    const W = this.web, r = rng(5151);
    const keep = Math.min(1, 130000 / W.count);
    const q = [], psi = [], ign = [];
    for (let p = 0; p < W.count; p++) {
      const rho = W.aRnd[p * 2 + 1];
      let tI = -1;
      if (rho > 12.5) tI = CUE.born + 2.2 * Math.pow(1 - sstep(12.5, 30, rho), 1.3) + 0.25 * r();
      else if (rho > 6 && r() < 0.25) tI = CUE.born + 1.8 + 2.6 * (1 - sstep(6, 12.5, rho)) + 0.6 * r();
      if (tI < 0 || r() > keep) continue;
      q.push(W.aQ[p * 3], W.aQ[p * 3 + 1], W.aQ[p * 3 + 2]);
      psi.push(W.aPsi[p * 3], W.aPsi[p * 3 + 1], W.aPsi[p * 3 + 2]);
      ign.push(tI, r());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q), 3));
    g.setAttribute('aPsi', new THREE.BufferAttribute(new Float32Array(psi), 3));
    g.setAttribute('aIgn', new THREE.BufferAttribute(new Float32Array(ign), 2));
    const U = (v) => ({ value: v });
    this.starMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.STAR_VS, fragmentShader: S.STAR_FS,
      uniforms: { ...this.U, uPx: U(600), uGain: U(1), uNearFade: U(12), uFar: U(480), uT: U(0), uSteady: U(0) },
      ...additive,
    });
    this.stars = new THREE.Points(g, this.starMat);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  _buildGalaxies(hi) {
    const W = this.web, r = rng(777);
    const n = hi ? 1500 : 700;
    // galaxies are biased tracers of the final density
    const cdf = new Float64Array(W.count);
    let acc = 0;
    for (let p = 0; p < W.count; p++) { acc += Math.pow(Math.max(W.aRnd[p * 2 + 1] - 2.5, 0), 1.25); cdf[p] = acc; }
    const pick = () => {
      const x = r() * acc;
      let lo = 0, hi2 = W.count - 1;
      while (lo < hi2) { const mid = (lo + hi2) >> 1; if (cdf[mid] < x) lo = mid + 1; else hi2 = mid; }
      return lo;
    };
    const iQ = new Float32Array(n * 3), iPsi = new Float32Array(n * 3), iNorm = new Float32Array(n * 3);
    const iP = new Float32Array(n * 4), iC = new Float32Array(n * 4);
    this.gal = [];
    for (let i = 0; i < n; i++) {
      const p = pick();
      const rho = W.aRnd[p * 2 + 1];
      for (let k = 0; k < 3; k++) { iQ[i * 3 + k] = W.aQ[p * 3 + k] + gauss(r) * 1.4; iPsi[i * 3 + k] = W.aPsi[p * 3 + k]; }
      const nz = r() * 2 - 1, nph = r() * Math.PI * 2, nr = Math.sqrt(1 - nz * nz);
      iNorm.set([nr * Math.cos(nph), nz, nr * Math.sin(nph)], i * 3);
      const ell = r() < 0.12 + 0.62 * sstep(7, 20, rho);
      let size = ell ? 1.5 + 2.4 * r() : 2.0 + 2.8 * r();
      if (ell && rho > 20 && r() < 0.3) size *= 1.7;
      const tForm = 53.0 + 2.6 * (1 - sstep(3, 25, rho)) + 1.1 * r();
      iP.set([size, ell ? 1 : 0, r(), tForm], i * 4);
      iC.set([0.2 + 0.25 * r(), 0.55 + 0.45 * r(), r() * Math.PI * 2, r()], i * 4);
      this.gal.push({ i, ell, size, q: [iQ[i * 3], iQ[i * 3 + 1], iQ[i * 3 + 2]], psi: [iPsi[i * 3], iPsi[i * 3 + 1], iPsi[i * 3 + 2]], n: [iNorm[i * 3], iNorm[i * 3 + 1], iNorm[i * 3 + 2]] });
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iQ', new THREE.InstancedBufferAttribute(iQ, 3));
    g.setAttribute('iPsi', new THREE.InstancedBufferAttribute(iPsi, 3));
    g.setAttribute('iNorm', new THREE.InstancedBufferAttribute(iNorm, 3));
    g.setAttribute('iP', new THREE.InstancedBufferAttribute(iP, 4));
    g.setAttribute('iC', new THREE.InstancedBufferAttribute(iC, 4));
    g.instanceCount = n;
    const U = (v) => ({ value: v });
    this.galMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.GAL_VS, fragmentShader: S.GAL_FS,
      uniforms: { ...this.U, uPx: U(600), uGain: U(1), uNearFade: U(10), uFar: U(520), uT: U(0), uFormBase: U(0) },
      ...additive, side: THREE.DoubleSide,
    });
    this.gals = new THREE.Mesh(g, this.galMat);
    this.gals.frustumCulled = false;
    this.scene.add(this.gals);
  }

  _buildHero() {
    const U = (v) => ({ value: v });
    this.heroMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.HERO_VS, fragmentShader: S.HERO_FS,
      uniforms: { uNoise: U(this.app.noise3D), uT: U(0), uI: U(1), uForm: U(1) },
      ...additive, side: THREE.DoubleSide,
    });
    this.hero = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.heroMat);
    this.hero.scale.setScalar(16);
    this.hero.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.heroN);
    this.hero.frustumCulled = false;
    this.scene.add(this.hero);
  }

  _buildPhotons(hi) {
    const r = rng(9090);
    const n = hi ? 120 : 80;
    const C = this.cameraAt(26).position;
    const A = [], B = [], seg = [], cor = [], ph = [], idx = [];
    let vtx = 0;
    const push = (a, b, s0, s1, rec) => {
      for (let e = 0; e < 2; e++) for (let sd = -1; sd <= 1; sd += 2) {
        A.push(a.x, a.y, a.z); B.push(b.x, b.y, b.z); seg.push(s0, s1); cor.push(sd, e); ph.push(rec[0], rec[1], rec[2], rec[3]);
      }
      idx.push(vtx, vtx + 1, vtx + 2, vtx + 2, vtx + 1, vtx + 3);
      vtx += 4;
    };
    const v = 2.8;
    const d = new THREE.Vector3(), p = new THREE.Vector3(), nx = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      do { p.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); } while (p.lengthSq() > 1);
      p.multiplyScalar(9).add(C);
      const t0 = 19 + 2 * r(), tF = CUE.recomb + 0.5 * r();
      const sScat = v * (tF - t0);
      let s = 0;
      const rec = [t0, tF, sScat, r()];
      while (s < sScat) {
        const z = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - z * z);
        d.set(q * Math.cos(a), z, q * Math.sin(a));
        const len = Math.min(-Math.log(1 - r() * 0.999) * 1.0 + 0.08, sScat - s);
        nx.copy(p).addScaledVector(d, len);
        push(p, nx, s, s + len, rec);
        p.copy(nx); s += len;
      }
      // decoupled: free streaming along the last direction
      nx.copy(p).addScaledVector(d, 600);
      push(p, nx, s, s + 600, rec);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A), 3));
    g.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(B), 3));
    g.setAttribute('aSeg', new THREE.BufferAttribute(new Float32Array(seg), 2));
    g.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array(cor), 2));
    g.setAttribute('aPh', new THREE.BufferAttribute(new Float32Array(ph), 4));
    g.setIndex(idx);
    const U = (v2) => ({ value: v2 });
    this.photonMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.PHOTON_VS, fragmentShader: S.PHOTON_FS,
      uniforms: {
        uT: U(0), uV: U(v), uVF: U(45), uTrail: U(1.8), uTrailF: U(26), uKap: U(0.3), uHalfW: U(8.5), uRes: U(new THREE.Vector2(1280, 720)),
        uCoreW: U(0.95), uGlowW: U(3.0), uCol: U(new THREE.Vector3(1, 0.8, 0.6)),
      },
      ...additive, side: THREE.DoubleSide,
    });
    this.photons = new THREE.Mesh(g, this.photonMat);
    this.photons.frustumCulled = false;
    this.scene.add(this.photons);
  }

  _glint() {
    const U = (v) => ({ value: v });
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.GLINT_VS, fragmentShader: S.GLINT_FS,
      uniforms: {
        uCenter: U(new THREE.Vector3()), uSizePx: U(300), uRes: U(new THREE.Vector2(1280, 720)),
        uCore: U(0), uCoreR: U(0.75), uHalo: U(0), uHaloR: U(8), uRing: U(0), uSpike: U(0),
        uColCore: U(new THREE.Vector3(1, 1, 1)), uColHalo: U(new THREE.Vector3(1, 0.8, 0.6)), uColSpike: U(new THREE.Vector3(1, 0.85, 0.7)),
      },
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    m.frustumCulled = false;
    m.renderOrder = 10;
    m.onBeforeRender = (renderer) => {
      const rt = renderer.getRenderTarget();
      if (rt) mat.uniforms.uRes.value.set(rt.width, rt.height);
      else renderer.getDrawingBufferSize(mat.uniforms.uRes.value);
    };
    this.scene.add(m);
    return m;
  }

  _buildGlints() {
    this.point = this._glint();
    this.nova = this._glint();
    this.heroGlow = this._glint();
    this.heroGlow.renderOrder = 5;
  }

  _bakeCMB(hi) {
    const n = hi ? 256 : 128, nG = hi ? 150 : 76, size = hi ? 512 : 256;
    const r = rng(3001);
    const data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      let l;
      if (i < nG) l = 4 * Math.pow(110 / 4, Math.pow(r(), 1.3));                // large-scale anisotropy, soft
      else {
        const u = r();
        if (u < 0.8) l = 225 * Math.exp(0.2 * gauss(r));                      // first acoustic peak (~1°)
        else if (u < 0.94) l = 540 * Math.exp(0.12 * gauss(r));               // second
        else l = 810 * Math.exp(0.10 * gauss(r));                             // third, then Silk damping
      }
      const z = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - z * z);
      data.set([l * q * Math.cos(a), l * z, l * q * Math.sin(a), r() * Math.PI * 2], i * 4);
    }
    const waves = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat, THREE.FloatType);
    waves.minFilter = waves.magFilter = THREE.NearestFilter;
    waves.needsUpdate = true;
    const rt = new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: S.CMB_VS, fragmentShader: S.CMB_FS,
      uniforms: { uWaves: { value: waves }, uN: { value: n }, uNG: { value: nG } }, side: THREE.BackSide, depthTest: false, depthWrite: false,
    });
    const scene = new THREE.Scene();
    const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
    scene.add(box);
    const cc = new THREE.CubeCamera(0.1, 10, rt);
    cc.update(this.app.renderer, scene);
    box.geometry.dispose(); mat.dispose(); waves.dispose();
    this.cmbRT = rt;
    this.skyMat.uniforms.uCMB.value = rt.texture;
  }

  // a spiral near the camera's path, in view at t = 59.5, hosts the supernova
  _chooseNova() {
    const c = this.cameraAt(CUE.nova);
    const f = c.target.clone().sub(c.position).normalize();
    let best = null, bestS = 1e9;
    const x = new THREE.Vector3();
    for (const g of this.gal) {
      if (g.ell) continue;
      x.set(g.q[0] + g.psi[0], g.q[1] + g.psi[1], g.q[2] + g.psi[2]);
      x.set(c.position.x + wrapD(x.x - c.position.x), c.position.y + wrapD(x.y - c.position.y), c.position.z + wrapD(x.z - c.position.z));
      const rel = x.clone().sub(c.position);
      const d = rel.length(), ang = Math.acos(Math.min(1, rel.dot(f) / d));
      if (x.distanceTo(this.H) < 30) continue;
      const sc = Math.abs(d - 65) / 30 + Math.abs(ang - 0.2) / 0.08;
      if (d > 30 && d < 130 && ang > 0.09 && ang < 0.36 && sc < bestS) { bestS = sc; best = { g, x: x.clone() }; }
    }
    const n = new THREE.Vector3();
    if (best) {
      n.fromArray(best.g.n).normalize();
      const e1 = new THREE.Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
      this.novaPos = best.x.clone().addScaledVector(e1, best.g.size * 0.42);
    } else {
      const e1 = new THREE.Vector3().crossVectors(this.heroN, new THREE.Vector3(0, 1, 0)).normalize();
      this.novaPos = this.H.clone().addScaledVector(e1, 16 * 0.55);
    }
  }

  _buildPresets() {
    this.presets = PRESET_TIMES.map(([name, t]) => {
      const c = this.cameraAt(t);
      return { name, t, pos: c.position.toArray(), target: c.target.toArray(), up: c.up.toArray(), fov: c.fov, warm: 2 };
    });
    // explore mode: the finished web, and a galaxy cluster up close
    const ev = this.local(300, 38, 16), et = this.local(0, -10, 0);
    this.presets.push({ name: 'explore_web', explore: true, t: 100, pos: ev.toArray(), target: et.toArray(), fov: 55 });
    const n1 = this.web.nodes[1];
    const N1 = new THREE.Vector3().fromArray(n1.pos);
    const d1 = new THREE.Vector3(0.35, 0.28, 0.89).normalize();
    const cp = N1.clone().addScaledVector(d1, 150);
    this.presets.push({ name: 'explore_cluster', explore: true, t: 140, pos: cp.toArray(), target: N1.toArray(), fov: 50 });
  }

  // ── per frame ─────────────────────────────────────────────────────────────
  _hdrSize() {
    const e = this.app.engine;
    if (e && e.hdr) return { w: e.hdr.width, h: e.hdr.height };
    const v = this.app.renderer.getDrawingBufferSize(new THREE.Vector2());
    return { w: v.x, h: v.y };
  }

  _introCam(ctx) {
    const c = this.cameraAt(this.t), cam = this.camI;
    cam.position.copy(c.position); cam.up.copy(c.up); cam.lookAt(c.target);
    cam.fov = c.fov; cam.aspect = ctx && ctx.camera ? ctx.camera.aspect : 16 / 9;
    cam.near = this.near; cam.far = this.far;
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    return cam;
  }

  _snapWeights(s) {
    const sn = this.web.snaps, w = [0, 0, 0, 0, 0, 0, 0, 0];
    let bias = 0;
    if (s <= sn[0]) { const f = s / sn[0]; w[0] = f; bias = 1 - f; }
    else if (s >= sn[7]) w[7] = 1;
    else for (let k = 0; k < 7; k++) if (s <= sn[k + 1]) { const f = (s - sn[k]) / (sn[k + 1] - sn[k]); w[k] = 1 - f; w[k + 1] = f; break; }
    const u = this.skyMat.uniforms;
    u.uW0.value.set(w[0], w[1], w[2], w[3]); u.uW1.value.set(w[4], w[5], w[6], w[7]); u.uBias.value = bias;
    u.uSAmp.value = Math.max(s / sn[0], 0.02);
    const fs = FINE_SNAPS, fw = [0, 0, 0, 0];
    let fm = 0;
    if (this.fineTex && s >= fs[0]) {
      fm = sstep(fs[0], fs[0] + 0.08, s);
      if (s >= fs[3]) fw[3] = 1;
      else for (let k = 0; k < 3; k++) if (s <= fs[k + 1]) { const f = (s - fs[k]) / (fs[k + 1] - fs[k]); fw[k] = 1 - f; fw[k + 1] = f; break; }
    }
    u.uWF.value.set(fw[0], fw[1], fw[2], fw[3]); u.uFineMix.value = fm;
  }

  update(dt, t, ctx) {
    const intro = this.mode === 'intro';
    const T = intro ? this.t : t;
    const cam = intro ? this._introCam(ctx) : ctx.camera;
    if (!intro) { cam.updateMatrixWorld(); }
    const camPos = this._v.setFromMatrixPosition(cam.matrixWorld);
    const fwd = cam.getWorldDirection(this._f);
    const { w: hw, h: hh } = this._hdrSize();
    const uPx = (hh * 0.5) / Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5);
    const near = (p, out) => out.set(camPos.x + wrapD(p.x - camPos.x), camPos.y + wrapD(p.y - camPos.y), camPos.z + wrapD(p.z - camPos.z));

    // growth, wrap centre ahead of the camera
    const s = intro ? Math.min(1, Math.max(0, K.s(T))) : 1;
    this.U.uS.value = s;
    this.U.uWrapC.value.copy(camPos).addScaledVector(fwd, 0.22 * L);

    // web particles, stars, galaxies
    const part = intro ? K.part(T) : 1;
    const breath = intro ? 0 : 1;
    const wm = this.webMat.uniforms;
    const kres = hh / 720;
    wm.uPx.value = uPx; wm.uT.value = T; wm.uBreath.value = breath;
    wm.uGain.value = this.webGain * this.partScale * part * kres * kres * (intro ? 1 - 0.85 * sstep(59.8, 61.6, T) : 1);
    wm.uSigPx.value = Math.max(0.5 * hh / 1080, 0.45); wm.uPS.value = Math.ceil(wm.uSigPx.value * 6);
    wm.uAmp.value = Math.min(4, Math.max(1, 0.32 / Math.max(s, 1e-3)));
    this.U.uFocus.value = intro ? K.focus(T) : 0.25;
    this.webPts.visible = part > 0.001;
    const sm = this.starMat.uniforms;
    sm.uPx.value = uPx; sm.uT.value = T; sm.uSteady.value = intro ? 0 : 1; sm.uGain.value = 1.1;
    this.stars.visible = !intro || T > CUE.born - 0.1;
    const gm = this.galMat.uniforms;
    gm.uPx.value = uPx; gm.uT.value = T; gm.uGain.value = 1.05 * (intro ? 1 - 0.5 * sstep(60, 61.6, T) : 1); gm.uFormBase.value = intro ? 0 : 1000;
    this.gals.visible = !intro || T > 52.9;

    // the home galaxy
    const form = intro ? sstep(53.0, 56.0, T) : 1;
    near(this.H, this.hero.position);
    const hm = this.heroMat.uniforms;
    hm.uT.value = T; hm.uForm.value = form; hm.uI.value = (intro ? sstep(44, 50, T) * (0.35 + 0.65 * form) : 1) * 1.25;
    this.hero.visible = hm.uI.value > 0.001;
    const hd = Math.max(camPos.distanceTo(this.hero.position), 0.5);
    const hg = this.heroGlow.material.uniforms;
    hg.uCenter.value.copy(this.hero.position);
    const glowR = 3.2 * uPx / hd;
    hg.uHaloR.value = Math.max(glowR, 1.5); hg.uSizePx.value = Math.min(Math.max(glowR * 7, 24), 6000);
    const endGlow = intro ? sstep(60.8, 62.0, T) : 0;
    hg.uHalo.value = hm.uI.value * (0.3 + 4 * endGlow * endGlow);
    hg.uColHalo.value.set(1.0, 0.82, 0.58); hg.uColCore.value.set(1, 0.95, 0.85);
    hg.uCore.value = 0; hg.uRing.value = 0; hg.uSpike.value = 0;
    this.heroGlow.visible = this.hero.visible;
    if (!intro) this.portals[0].position.copy(this.hero.position);

    // the supernova
    const nv = this.nova.material.uniforms;
    const nt = T - CUE.nova;
    const lc = intro ? sstep(-0.18, 0.12, nt) * (nt < 0.12 ? 1 : 0.22 + 0.78 * Math.exp(-(nt - 0.12) / 0.9)) : 0;
    this.nova.visible = lc > 0.001;
    near(this.novaPos, nv.uCenter.value);
    nv.uCore.value = 700 * lc; nv.uCoreR.value = 0.8; nv.uHalo.value = 3.0 * lc; nv.uHaloR.value = 9; nv.uRing.value = 0.9 * lc;
    nv.uSpike.value = 2.2 * lc; nv.uSizePx.value = 420;
    nv.uColCore.value.set(1, 0.97, 0.9); nv.uColHalo.value.set(1.0, 0.8, 0.5); nv.uColSpike.value.set(1.0, 0.88, 0.7);

    // the primordial point
    const pt = this.point.material.uniforms;
    if (intro && T >= CUE.point && T < CUE.bang + 0.02) {
      const fade = sstep(CUE.point, CUE.point + 1.4, T);
      const br = 0.86 + 0.14 * Math.sin(((T - CUE.point) / 4.4) * Math.PI * 2 - 1.2);
      const inhale = 1 - 0.35 * sstep(11.2, 11.85, T);
      const burst = Math.pow(sstep(11.85, CUE.bang, T), 3);
      pt.uCenter.value.copy(this.P0);
      pt.uCore.value = 520 * fade * br * inhale * (1 + 60 * burst);
      pt.uCoreR.value = 0.72 * (1 + 3 * burst);
      pt.uHalo.value = 1.25 * fade * br * inhale * (1 + 30 * burst);
      pt.uHaloR.value = 6.5 * (0.92 + 0.16 * br) * inhale * (1 + 8 * burst);
      pt.uRing.value = 0.35 * fade * br * inhale;
      pt.uSpike.value = 0.9 * fade * br * inhale * (1 + 20 * burst);
      pt.uSizePx.value = 360 * (1 + 2 * burst);
      pt.uColCore.value.set(1.0, 0.97, 0.92); pt.uColHalo.value.set(1.0, 0.76, 0.5); pt.uColSpike.value.set(1.0, 0.84, 0.66);
      this.point.visible = true;
    } else this.point.visible = false;

    // photons
    const phv = intro ? K.photon(T) : 0;
    this.photons.visible = phv > 0.001;
    const pm = this.photonMat.uniforms;
    pm.uT.value = T; pm.uKap.value = K.kappa(T) * 0.45;
    const bb = blackbodyRGB(Math.max(K.temp(T), 3000));
    pm.uCol.value.set(bb[0], bb[1], bb[2]).multiplyScalar(1.6 * phv);
    const kph = Math.max(hh / 720, 0.75);
    pm.uRes.value.set(hw, hh); pm.uCoreW.value = 1.5 * kph; pm.uGlowW.value = 5.0 * kph; pm.uHalfW.value = 14.0 * kph;

    // the sky pass
    const u = this.skyMat.uniforms;
    u.uT.value = T;
    const plasmaOn = intro && T >= CUE.bang && T < 32.7;
    u.uPlasma.value = plasmaOn ? K.plasma(T) : 0;
    if (plasmaOn) {
      const dt0 = T - CUE.bang;
      u.uSig.value = 0.85 * Math.log2(1 + dt0 / 0.03);
      u.uTemp.value = K.temp(T); u.uPGain.value = K.pgain(T);
      const kap = Math.max(K.kappa(T), 0); u.uKappa.value = kap;
      u.uFar.value = Math.min(60, Math.max(8, 5 / Math.max(kap, 1e-3)));
      u.uRidge.value = K.ridge(T); u.uFreq.value = K.freq(T); u.uDepthFade.value = K.depthFade(T); u.uCore.value = T < 22 ? K.core(T) : 0;
      u.uFireR.value = dt0 < 0.25 ? 13.25 * Math.pow(dt0 / 0.18, 0.7) : 1e6;
      u.uFarGlow.value = K.farGlow(T);
      u.uRush.value = K.rush(T);
      u.uE.value.copy(this.P0);
    }
    u.uCMBGain.value = intro ? K.cmb(T) : 0.001;
    u.uCMBRed.value = intro ? K.cmbRed(T) : 0.85;
    u.uCMBSmooth.value = intro ? K.cmbSmooth(T) : 1;
    this._snapWeights(s);
    u.uRip.value = intro ? K.rip(T) : 0;
    u.uRipGain.value = K.ripGain(T);
    u.uWebG.value = intro ? K.webG(T) * (1 - 0.8 * sstep(59.8, 61.6, T)) : 1;
    u.uBreath.value = breath;
    const skyOn = u.uPlasma.value > 0.001 || u.uCMBGain.value > 0 || u.uRip.value > 0.001 || u.uWebG.value > 0.001;
    this.comp.visible = skyOn;
    if (skyOn) this._renderSky(cam);
  }

  _renderSky(cam) {
    const r = this.app.renderer;
    const { w: hw, h: hh } = this._hdrSize();
    const w = Math.max(1, Math.round(hw * this.skyScale)), h = Math.max(1, Math.round(hh * this.skyScale));
    if (this.skyRT.width !== w || this.skyRT.height !== h) this.skyRT.setSize(w, h);
    const u = this.skyMat.uniforms;
    u.uCamWorld.value.copy(cam.matrixWorld);
    u.uInvProj.value.copy(cam.projectionMatrixInverse);
    u.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.skyRT);
    r.render(this.skyScene, cam);
    r.setRenderTarget(prev);
    this.compMat.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  post(t, ctx) {
    const shotLetter = ctx && ctx.shot ? { letter: 0.12 } : {};
    if (this.mode !== 'intro') {
      return { exposure: 0.92, bloom: 0.1, bloomSpread: 0.84, mist: 0.012, streak: 0.05, vignette: 0.55, grain: 0.025, sat: 1.06, contrast: 1.04, ca: 0.2 };
    }
    const T = this.t;
    let flash = 0;
    if (T >= 11.95 && T < CUE.bang) flash = Math.pow((T - 11.95) / 0.15, 2);
    else if (T >= CUE.bang) flash = Math.exp(-(T - CUE.bang) / 0.12);
    const endF = Math.pow(sstep(61.3, 62.0, T), 2);
    flash += 0.75 * endF;
    const warp = (T >= CUE.bang && T < 21 ? 0.9 * Math.exp(-(T - CUE.bang) / 1.6) * sstep(CUE.bang, CUE.bang + 0.04, T) : 0) + 0.22 * sstep(60.6, 62, T)
      + 0.08 * sstep(12.4, 13.6, T) * (1 - sstep(17.5, 21, T));   // the rush streams outward
    return {
      exposure: K.exposure(T), bloom: K.bloom(T), bloomSpread: T < 12.05 ? 0.88 : 0.82, mist: K.mist(T),
      streak: K.streak(T), streakTint: T < 12.05 ? [1.15, 0.92, 0.7] : [0.55, 0.75, 1.25],
      ca: K.ca(T), vignette: K.vignette(T), grain: 0.028, sat: K.sat(T), contrast: 1.04,
      flash, flashTint: T < 40 ? [1.0, 0.97, 1.0] : [1.0, 0.9, 0.75],
      warp, warpCenter: [0.5, 0.5],
      ...shotLetter,
    };
  }

  dispose() {
    super.dispose();
    for (const x of [this.skyRT, this.cmbRT, this.snapA, this.snapB, this.fineTex]) x && x.dispose();
    this.skyScene && this.skyScene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  }
}
