// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the vessel · procedural forms
//  One design language, the vesica (the almond, the mandorla, the seed):
//    hull    a lofted vesica with an ogival (gothic) section and crisp chines
//    canopy  a marquise-cut gem (a vesica of crystal) holding a seed of light
//    wings   crescent fan-vaults of thin-film glass, cusped like tracery,
//            after the gliding seed of Alsomitra macrocarpa
//    engine  a gold collar and floating halo around a rose-window ion grid
//  Units: ≈1 nose to tail. Forward −Z, up +Y, origin at the centre of mass.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

// monotone cubic through [x, y] knots (Fritsch–Carlson): smooth, never overshoots
export function monotone(k) {
  const n = k.length, x = k.map((p) => p[0]), y = k.map((p) => p[1]);
  const d = new Float64Array(n - 1), m = new Float64Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (v) => {
    if (v <= x[0]) return y[0];
    if (v >= x[n - 1]) return y[n - 1];
    let i = 0; while (v > x[i + 1]) i++;
    const h = x[i + 1] - x[i], t = (v - x[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ── hull ────────────────────────────────────────────────────────────────────
export const HULL = { zNose: -0.44, zTail: 0.352 };
const HW = monotone([[0, 0], [0.03, 0.013], [0.08, 0.03], [0.16, 0.052], [0.28, 0.074], [0.42, 0.089], [0.56, 0.096], [0.7, 0.094], [0.82, 0.086], [0.92, 0.074], [1, 0.063]]);
const HT = monotone([[0, 0], [0.03, 0.009], [0.08, 0.02], [0.16, 0.035], [0.28, 0.051], [0.42, 0.063], [0.56, 0.07], [0.7, 0.071], [0.84, 0.067], [1, 0.062]]);
const HB = monotone([[0, 0], [0.03, 0.007], [0.08, 0.015], [0.16, 0.025], [0.28, 0.036], [0.42, 0.045], [0.56, 0.051], [0.7, 0.055], [0.84, 0.057], [1, 0.059]]);

export const hullS = (z) => (z - HULL.zNose) / (HULL.zTail - HULL.zNose);
export function hullSection(s) {
  return {
    z: HULL.zNose + (HULL.zTail - HULL.zNose) * s,
    w: HW(s), ht: HT(s), hb: HB(s),
    yc: -0.008 * (1 - s) * (1 - s),          // the nose droops a breath
    nt: 1.66 + 0.34 * smooth(0.7, 1, s),     // ogival top: a soft ridge that rounds off at the stern
    nb: 2.1,
  };
}
// superellipse section by angle: the spine (φ = π/2) and chines (φ = 0, π) get tight, light-catching curvature
export function hullPoint(s, phi, o) {
  const H = hullSection(s);
  const c = Math.cos(phi), sn = Math.sin(phi), top = sn >= 0;
  const e = 2 / (top ? H.nt : H.nb);
  o.x = H.w * Math.sign(c) * Math.pow(Math.abs(c), e);
  o.y = H.yc + (top ? H.ht : H.hb) * Math.sign(sn) * Math.pow(Math.abs(sn), e);
  o.z = H.z;
  return o;
}
export function hullTopY(z, x) {
  const H = hullSection(clamp01(hullS(z)));
  const t = Math.min(1, Math.abs(x) / Math.max(H.w, 1e-5));
  return H.yc + H.ht * Math.pow(Math.max(0, 1 - Math.pow(t, H.nt)), 1 / H.nt);
}

export function buildHull(hi = true) {
  const NS = hi ? 180 : 90, NA = hi ? 144 : 72;
  const nv = (NS + 1) * (NA + 1);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), pat = new Float32Array(nv * 3);
  const P = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3();
  const T1 = new THREE.Vector3(), T2 = new THREE.Vector3(), N = new THREE.Vector3();
  const ring = new Float64Array((NA + 1) * 3), arc = new Float64Array(NA + 1);
  const m = NA / 2;
  for (let i = 0; i <= NS; i++) {
    const u = i / NS;
    const s = 0.5 - 0.5 * Math.cos(Math.PI * u);    // dense at nose and stern
    const sn = Math.min(1, Math.max(s, 0.004));
    for (let j = 0; j <= NA; j++) {
      hullPoint(s, -Math.PI / 2 + (2 * Math.PI * j) / NA, P);
      ring[j * 3] = P.x; ring[j * 3 + 1] = P.y; ring[j * 3 + 2] = P.z;
    }
    const dj = (a, b) => Math.hypot(ring[a * 3] - ring[b * 3], ring[a * 3 + 1] - ring[b * 3 + 1]);
    arc[m] = 0;
    for (let j = m - 1; j >= 0; j--) arc[j] = arc[j + 1] + dj(j, j + 1);
    for (let j = m + 1; j <= NA; j++) arc[j] = arc[j - 1] + dj(j, j - 1);
    const chine = arc[NA / 4], half = arc[0];
    for (let j = 0; j <= NA; j++) {
      const k = i * (NA + 1) + j, phi = -Math.PI / 2 + (2 * Math.PI * j) / NA;
      pos[k * 3] = ring[j * 3]; pos[k * 3 + 1] = ring[j * 3 + 1]; pos[k * 3 + 2] = ring[j * 3 + 2];
      pat[k * 3] = j <= m ? arc[j] : -arc[j]; pat[k * 3 + 1] = chine; pat[k * 3 + 2] = half;
      hullPoint(Math.min(1, sn + 0.002), phi, A); hullPoint(Math.max(0, sn - 0.002), phi, B);
      hullPoint(sn, phi + 0.004, C); hullPoint(sn, phi - 0.004, D);
      T1.subVectors(A, B); T2.subVectors(C, D);
      N.crossVectors(T2, T1);
      if (N.lengthSq() < 1e-14) N.set(0, 0, -1);
      N.normalize();
      nor[k * 3] = N.x; nor[k * 3 + 1] = N.y; nor[k * 3 + 2] = N.z;
    }
  }
  const idx = new Uint32Array(NS * NA * 6);
  let o = 0;
  for (let i = 0; i < NS; i++) for (let j = 0; j < NA; j++) {
    const a = i * (NA + 1) + j, b = a + 1, c = a + NA + 1, d = c + 1;
    idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aHull', new THREE.BufferAttribute(pat, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// ── engine: gold collar (lathe), rose grid, floating halo ─────────────────────
export const ENGINE = { zGrid: 0.412, rGrid: 0.0645, zExit: 0.438, rHalo: 0.104, zHalo: 0.424 };
export function buildCollar(hi = true) {
  const prof = [[0.0565, 0.352], [0.06, 0.362], [0.0655, 0.378], [0.07, 0.396], [0.0728, 0.412], [0.074, 0.423], [0.0738, 0.43],
    [0.0722, 0.4355], [0.0695, 0.4385], [0.066, 0.4392], [0.0627, 0.4375], [0.0605, 0.4335], [0.059, 0.426], [0.058, 0.414], [0.0572, 0.4]];
  const pts = prof.map(([r, z]) => new THREE.Vector2(r * 1.1, z));
  const g = new THREE.LatheGeometry(pts, hi ? 96 : 48);
  g.rotateX(Math.PI / 2);     // lathe axis Y → Z (y ↦ z)
  return g;
}
export function buildHalo(hi = true) {
  const g = new THREE.TorusGeometry(ENGINE.rHalo, 0.0028, hi ? 12 : 8, hi ? 160 : 80);
  g.translate(0, 0, ENGINE.zHalo);
  const parts = [g];
  for (let k = 0; k < 4; k++) {   // four fine struts hold the halo off the collar
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const s = new THREE.CylinderGeometry(0.0013, 0.0013, ENGINE.rHalo - 0.0795, 6, 1);
    s.rotateZ(-Math.PI / 2); s.translate((ENGINE.rHalo + 0.0795) / 2, 0, 0);
    s.rotateZ(a); s.translate(0, 0, ENGINE.zHalo);
    parts.push(s);
  }
  return mergeSimple(parts);
}

// ── wings: crescent fan-vaults of glass ──────────────────────────────────────
export const WING = { xRoot: 0.05, span: 0.5, zLe0: -0.075, sweep: 0.36, sweepPow: 1.5, chord0: 0.31, y0: -0.004, dihedral: 0.105, curl: 0.055, camber: 0.011 };
export const HUB = [0.055, -0.066];                       // the springing point of the fan
export const CUSPS = [0.14, 0.29, 0.44, 0.59, 0.73, 0.86];
export const RINGS = [0.16, 0.3, 0.43];
export const wingX = (e) => WING.xRoot + WING.span * e;
export const zLe = (e) => WING.zLe0 + WING.sweep * Math.pow(Math.max(e, 0), WING.sweepPow);
const chordB = (e) => WING.chord0 * Math.pow(Math.max(0, 1 - Math.pow(e, 1.9)), 0.55) * (1 - 0.2 * e);
const zTeB = (e) => zLe(e) + chordB(e);
function sag(e) {   // gothic cusping: the trailing edge scallops forward between the rib ends
  const c = [0, ...CUSPS];
  for (let k = 0; k < c.length - 1; k++) if (e >= c[k] && e <= c[k + 1]) {
    const f = (e - c[k]) / (c[k + 1] - c[k]);
    const len = Math.hypot((c[k + 1] - c[k]) * WING.span, zTeB(c[k + 1]) - zTeB(c[k]));
    return 0.13 * len * Math.sin(Math.PI * f);
  }
  return 0;
}
export const zTe = (e) => zTeB(e) - sag(e);
export function wingY(e, xi) {
  return WING.y0 + (wingX(e) - WING.xRoot) * Math.tan(WING.dihedral) + WING.curl * Math.pow(smooth(0.62, 1, e), 2)
    + WING.camber * 4 * xi * (1 - xi) * (1 - 0.6 * e);
}
export const WING_PIVOT = new THREE.Vector3(WING.xRoot, WING.y0, WING.zLe0);
export const WING_TIP = new THREE.Vector3(wingX(1), wingY(1, 0), zLe(1));
// rib ends (planform x, z) and their angles about the hub, for the vein shader
export const RIB_ENDS = CUSPS.map((e) => [wingX(e), zTeB(e)]);

export function buildWing(side, hi = true) {
  const NE = hi ? 96 : 48, NX = hi ? 18 : 10;
  const nv = (NE + 1) * (NX + 1);
  const pos = new Float32Array(nv * 3), aw = new Float32Array(nv * 4);
  for (let i = 0; i <= NE; i++) {
    const u = i / NE, e = 1 - Math.pow(1 - u, 1.25);   // finer toward the tip
    const x = wingX(e), z0 = zLe(e), z1 = Math.max(zTe(e), z0);
    for (let j = 0; j <= NX; j++) {
      const xi = j / NX, k = i * (NX + 1) + j, z = z0 + xi * (z1 - z0);
      pos[k * 3] = side * x - side * WING_PIVOT.x;
      pos[k * 3 + 1] = wingY(e, xi) - WING_PIVOT.y;
      pos[k * 3 + 2] = z - WING_PIVOT.z;
      aw[k * 4] = x; aw[k * 4 + 1] = z; aw[k * 4 + 2] = xi; aw[k * 4 + 3] = z1 - z0;
    }
  }
  const idx = new Uint32Array(NE * NX * 6);
  let o = 0;
  for (let i = 0; i < NE; i++) for (let j = 0; j < NX; j++) {
    const a = i * (NX + 1) + j, b = a + 1, c = a + NX + 1, d = c + 1;
    if (side > 0) { idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c; }
    else { idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aWing', new THREE.BufferAttribute(aw, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

// a swept tube along a centreline with an elliptical (bevelled) section
function sweepTube(center, radius, n, seg, up = new THREE.Vector3(0, 1, 0), closed = false) {
  const nv = (n + 1) * (seg + 1);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3);
  const C = new THREE.Vector3(), Ca = new THREE.Vector3(), Cb = new THREE.Vector3(), T = new THREE.Vector3(), U = new THREE.Vector3(), S = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    center(t, C);
    center(closed ? (t + 1e-3) % 1 : Math.min(1, t + 1e-3), Ca); center(closed ? (t - 1e-3 + 1) % 1 : Math.max(0, t - 1e-3), Cb);
    T.subVectors(Ca, Cb).normalize();
    U.copy(up).addScaledVector(T, -up.dot(T)).normalize();
    S.crossVectors(T, U).normalize();
    const [rv, rh] = radius(t);
    for (let j = 0; j <= seg; j++) {
      const th = (j / seg) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th), k = i * (seg + 1) + j;
      pos[k * 3] = C.x + U.x * rv * sn + S.x * rh * cs;
      pos[k * 3 + 1] = C.y + U.y * rv * sn + S.y * rh * cs;
      pos[k * 3 + 2] = C.z + U.z * rv * sn + S.z * rh * cs;
      const nx = U.x * sn / rv + S.x * cs / rh, ny = U.y * sn / rv + S.y * cs / rh, nz = U.z * sn / rv + S.z * cs / rh;
      const l = Math.hypot(nx, ny, nz) || 1;
      nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
    }
  }
  const idx = new Uint32Array(n * seg * 6);
  let o = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + 1, c = a + seg + 1, d = c + 1;
    idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}

// the gold leading-edge spar, from inside the hull to the lamp at the tip
export function buildSpar(side, hi = true) {
  const center = (t, o) => {
    const e = -0.14 + 1.14 * t;
    if (e < 0) o.set(wingX(e), WING.y0 + 0.0004, WING.zLe0 - 0.0016);
    else o.set(wingX(e), wingY(e, 0) + 0.0004, zLe(e) - 0.0016);
    o.x *= side; o.sub(new THREE.Vector3(side * WING_PIVOT.x, WING_PIVOT.y, WING_PIVOT.z));
    return o;
  };
  const radius = (t) => { const e = -0.14 + 1.14 * t, r = 0.0074 - 0.0044 * smooth(0.15, 1, e); return [r * 0.72, r * 1.25]; };
  return sweepTube(center, radius, hi ? 120 : 60, hi ? 14 : 8);
}

// ── canopy: a marquise-cut gem seated on the spine ───────────────────────────
export const GEM = { zc: -0.14, L: 0.25, W: 0.074 };
const gR = ((GEM.L / 2) ** 2 + (GEM.W / 2) ** 2) / GEM.W, gCx = gR - GEM.W / 2, gTh = Math.asin(GEM.L / 2 / gR);
export function girdle(p, o = new THREE.Vector3()) {   // p ∈ [0,1): a vesica outline
  p = ((p % 1) + 1) % 1;
  let x, th;
  if (p < 0.5) { th = -gTh + 2 * gTh * (p / 0.5); x = -gCx + gR * Math.cos(th); }
  else { th = gTh - 2 * gTh * ((p - 0.5) / 0.5); x = gCx - gR * Math.cos(th); }
  return o.set(x, 0, GEM.zc + gR * Math.sin(th));
}
export const CORE = new THREE.Vector3(0, hullTopY(GEM.zc, 0) + 0.013, GEM.zc);

export function buildGem() {
  const M = 28, pts = [];
  const ring = (p, sx, sz, lift) => {
    const v = girdle(p); v.x *= sx; v.z = GEM.zc + (v.z - GEM.zc) * sz;
    v.y = hullTopY(v.z, sx === 1 ? v.x : 0) + lift; return v;
  };
  const G = [], R2 = [], TB = [];
  for (let i = 0; i < M; i++) {
    G.push(ring(i / M, 1, 1, 0.0012));
    R2.push(ring((i + 0.5) / M, 0.74, 0.8, 0.026));
    TB.push(ring(i / M, 0.42, 0.55, 0.0385));
  }
  const ctr = new THREE.Vector3(0, hullTopY(GEM.zc, 0) + 0.0385, GEM.zc);
  const mid = new THREE.Vector3(0, hullTopY(GEM.zc, 0), GEM.zc);
  const tri = (a, b, c) => {   // wind every facet outward
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const out = new THREE.Vector3().addVectors(a, b).add(c).multiplyScalar(1 / 3).sub(mid);
    if (n.dot(out) < 0) pts.push(a, c, b); else pts.push(a, b, c);
  };
  for (let i = 0; i < M; i++) {
    const i1 = (i + 1) % M;
    tri(G[i], G[i1], R2[i]);
    tri(R2[i], G[i1], R2[i1]);
    tri(R2[i], TB[i1], TB[i]);
    tri(R2[i], R2[i1], TB[i1]);
    tri(ctr, TB[i], TB[i1]);
  }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  g.computeVertexNormals();
  return g;
}
export function buildBezel() {
  const center = (t, o) => { girdle(t, o); o.y = hullTopY(o.z, o.x) + 0.0012; return o; };
  return sweepTube(center, () => [0.0026, 0.0032], 160, 8, new THREE.Vector3(0, 1, 0), true);
}

// merge non-indexed/indexed geometries that share position + normal only
export function mergeSimple(list) {
  let nv = 0, ni = 0;
  const gs = list.map((g) => (g.index ? g : g));
  for (const g of gs) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const g of gs) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo;
    else for (let i = 0; i < g.attributes.position.count; i++) idx[io++] = i + vo;
    vo += g.attributes.position.count;
    g.dispose();
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  m.setIndex(new THREE.BufferAttribute(idx, 1));
  return m;
}
