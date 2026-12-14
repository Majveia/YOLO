// ─────────────────────────────────────────────────────────────────────────────
//  genesis · cosmology on the CPU (runs once at init, typed arrays only)
//
//  A Gaussian random density field with a CDM power spectrum (BBKS transfer
//  function, n_s = 0.965), smoothed as in the truncated Zel'dovich
//  approximation, on a periodic N³ grid. From it, by FFT:
//     ψ   = −∇φ,   ∇²φ = δ          (displacement per unit growth factor)
//     ∂ψᵢ/∂qⱼ = −kᵢkⱼ δ̂/k²         (deformation tensor, 6 components)
//  Particles at jittered Lagrangian positions q move as x = q + D·ψ(q); their
//  stream density is ρ = 1/|det(I + D ∂ψ/∂q)|. The GPU animates D.
//  We also deposit the regular lattice (cloud-in-cell) at several D to bake
//  smooth Eulerian density snapshots (the diffuse glow) and find the nodes.
// ─────────────────────────────────────────────────────────────────────────────
import { makeFFT } from './fft.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) {
  let u = r(); if (u < 1e-12) u = 1e-12;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

// Bardeen, Bond, Kaiser & Szalay (1986); q = k / Γ with Γ = Ω_m h
function bbks(k, gamma) {
  const q = k / gamma;
  if (q < 1e-7) return 1;
  return (Math.log(1 + 2.34 * q) / (2.34 * q)) *
    Math.pow(1 + 3.89 * q + (16.1 * q) ** 2 + (5.46 * q) ** 3 + (6.71 * q) ** 4, -0.25);
}

// smallest eigenvalue of a symmetric 3×3 (closed form)
function eigMin(a11, a22, a33, a12, a13, a23) {
  const p1 = a12 * a12 + a13 * a13 + a23 * a23;
  const q = (a11 + a22 + a33) / 3;
  const p2 = (a11 - q) ** 2 + (a22 - q) ** 2 + (a33 - q) ** 2 + 2 * p1;
  const p = Math.sqrt(p2 / 6);
  if (p < 1e-12) return q;
  const b11 = (a11 - q) / p, b22 = (a22 - q) / p, b33 = (a33 - q) / p, b12 = a12 / p, b13 = a13 / p, b23 = a23 / p;
  const det = b11 * (b22 * b33 - b23 * b23) - b12 * (b12 * b33 - b23 * b13) + b13 * (b12 * b23 - b22 * b13);
  const r = Math.max(-1, Math.min(1, det / 2));
  const phi = Math.acos(r) / 3;
  return q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
}

// separable periodic gaussian blur of an N³ field (in place)
function blur3(f, N, sigma) {
  const R = Math.max(1, Math.ceil(sigma * 3));
  const w = new Float64Array(2 * R + 1);
  let ws = 0;
  for (let i = -R; i <= R; i++) { w[i + R] = Math.exp(-0.5 * (i / sigma) ** 2); ws += w[i + R]; }
  for (let i = 0; i < w.length; i++) w[i] /= ws;
  const line = new Float64Array(N), out = new Float64Array(N), N2 = N * N;
  for (let axis = 0; axis < 3; axis++) {
    const stride = axis === 0 ? 1 : axis === 1 ? N : N2;
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
      const base = axis === 0 ? (a * N + b) * N : axis === 1 ? a * N2 + b : a * N + b;
      for (let i = 0; i < N; i++) line[i] = f[base + i * stride];
      for (let i = 0; i < N; i++) {
        let s = 0;
        for (let j = -R; j <= R; j++) s += w[j + R] * line[(i + j + N) % N];
        out[i] = s;
      }
      for (let i = 0; i < N; i++) f[base + i * stride] = out[i];
    }
  }
}

export function buildWeb(opts = {}) {
  const {
    N = 64,            // FFT grid
    L = 1000,          // box side in world units
    np = 80,           // particles per side (jittered lattice)
    seed = 1789,
    boxMpc = 240,      // physical box (h⁻¹ Mpc) for the spectrum shape
    ns = 0.965, gamma = 0.21,
    smoothCells = 1.5, // TZA gaussian truncation (grid cells)
    crossFrac = 0.42,  // fraction of mass that has shell-crossed at D = 1
    snaps = [0.18, 0.32, 0.46, 0.6, 0.72, 0.84, 0.93, 1.0],
  } = opts;
  const tm = { t0: now() };
  const N2 = N * N, N3 = N2 * N;
  const fft = makeFFT(N);
  const r = rng(seed);

  // ── 1. white noise → Fourier space → δ̂(k)
  const dre = new Float64Array(N3), dim = new Float64Array(N3);
  for (let i = 0; i < N3; i++) dre[i] = gauss(r);
  fft.fft3(dre, dim, false);
  const kf = (2 * Math.PI) / N;
  const kv = new Float64Array(N);
  for (let m = 0; m < N; m++) kv[m] = (m < N / 2 ? m : m - N) * kf;
  const cellMpc = boxMpc / N;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (z * N + y) * N + x;
    if (x === N / 2 || y === N / 2 || z === N / 2) { dre[i] = 0; dim[i] = 0; continue; }
    const k2 = kv[x] * kv[x] + kv[y] * kv[y] + kv[z] * kv[z];
    if (k2 === 0) { dre[i] = 0; dim[i] = 0; continue; }
    const kp = Math.sqrt(k2) / cellMpc;
    const T = bbks(kp, gamma);
    const amp = Math.sqrt(Math.pow(kp, ns) * T * T) * Math.exp(-0.5 * k2 * smoothCells * smoothCells);
    dre[i] *= amp; dim[i] *= amp;
  }
  tm.spectrum = now();

  // ── 2. derived fields, two real fields per complex inverse FFT
  // ψ_j = i k_j δ̂/k² ;  T_ij = ∂ψ_i/∂q_j = −k_i k_j δ̂/k²
  const comps = [
    { im: true, f: (a, b, c) => a },            // ψx
    { im: true, f: (a, b, c) => b },            // ψy
    { im: true, f: (a, b, c) => c },            // ψz
    { im: false, f: (a, b, c) => -a * a },      // Txx
    { im: false, f: (a, b, c) => -b * b },      // Tyy
    { im: false, f: (a, b, c) => -c * c },      // Tzz
    { im: false, f: (a, b, c) => -a * b },      // Txy
    { im: false, f: (a, b, c) => -a * c },      // Txz
    { im: false, f: (a, b, c) => -b * c },      // Tyz
    { im: false, f: (a, b, c, k2) => k2 },      // δ (·k²/k² = 1)
  ];
  const out = comps.map(() => new Float32Array(N3));
  const cre = new Float64Array(N3), cim = new Float64Array(N3);
  for (let p = 0; p < comps.length; p += 2) {
    const A = comps[p], B = comps[p + 1];
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (z * N + y) * N + x;
      const a = kv[x], b = kv[y], c = kv[z];
      const k2 = a * a + b * b + c * c;
      if (k2 === 0) { cre[i] = 0; cim[i] = 0; continue; }
      const ma = A.f(a, b, c, k2) / k2, mb = B.f(a, b, c, k2) / k2;
      // A-part: real mult ma (or i·ma); B-part multiplied by i
      let ar, ai, br, bi;
      if (A.im) { ar = -ma * dim[i]; ai = ma * dre[i]; } else { ar = ma * dre[i]; ai = ma * dim[i]; }
      if (B.im) { br = -mb * dim[i]; bi = mb * dre[i]; } else { br = mb * dre[i]; bi = mb * dim[i]; }
      cre[i] = ar - bi; cim[i] = ai + br;
    }
    fft.fft3(cre, cim, true);
    const oa = out[p], ob = out[p + 1];
    for (let i = 0; i < N3; i++) { oa[i] = cre[i]; ob[i] = cim[i]; }
  }
  const [psx, psy, psz, txx, tyy, tzz, txy, txz, tyz, del] = out;
  tm.fields = now();

  // normalise so that σ(δ_lin) = 1 at D = 1
  let s2 = 0;
  for (let i = 0; i < N3; i++) s2 += del[i] * del[i];
  const sig = Math.sqrt(s2 / N3) || 1;
  for (const f of out) for (let i = 0; i < N3; i++) f[i] /= sig;

  // ── 3. growth factor at which `crossFrac` of the mass has shell-crossed
  const lmin = new Float32Array(N3);
  for (let i = 0; i < N3; i++) lmin[i] = eigMin(txx[i], tyy[i], tzz[i], txy[i], txz[i], tyz[i]);
  const sorted = Float32Array.from(lmin).sort();
  const lq = sorted[Math.floor(crossFrac * (N3 - 1))];
  const Dfinal = -1 / Math.min(lq, -1e-3); // particles with λ_min < −1/D have crossed
  // D is exposed to shaders in units of Dfinal: x = q + (s·Dfinal)·ψ
  tm.eig = now();

  // ── 4. jittered particles with interpolated fields (world units)
  const cell = L / N;
  const count = np * np * np;
  const aQ = new Float32Array(count * 3), aPsi = new Float32Array(count * 3);
  const aDiag = new Float32Array(count * 3), aOff = new Float32Array(count * 3);
  const aRnd = new Float32Array(count * 2); // random, final density (filled later)
  const tri = (f, x0, y0, z0, x1, y1, z1, fx, fy, fz) => {
    const c00 = f[(z0 * N + y0) * N + x0] * (1 - fx) + f[(z0 * N + y0) * N + x1] * fx;
    const c10 = f[(z0 * N + y1) * N + x0] * (1 - fx) + f[(z0 * N + y1) * N + x1] * fx;
    const c01 = f[(z1 * N + y0) * N + x0] * (1 - fx) + f[(z1 * N + y0) * N + x1] * fx;
    const c11 = f[(z1 * N + y1) * N + x0] * (1 - fx) + f[(z1 * N + y1) * N + x1] * fx;
    return (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz;
  };
  const sc = N / np;
  let j = 0;
  for (let z = 0; z < np; z++) for (let y = 0; y < np; y++) for (let x = 0; x < np; x++, j++) {
    const qx = (x + 0.5 + (r() - 0.5) * 0.9) * sc, qy = (y + 0.5 + (r() - 0.5) * 0.9) * sc, qz = (z + 0.5 + (r() - 0.5) * 0.9) * sc;
    const gx = Math.floor(qx), gy = Math.floor(qy), gz = Math.floor(qz);
    const fx = qx - gx, fy = qy - gy, fz = qz - gz;
    const x0 = ((gx % N) + N) % N, y0 = ((gy % N) + N) % N, z0 = ((gz % N) + N) % N;
    const x1 = (x0 + 1) % N, y1 = (y0 + 1) % N, z1 = (z0 + 1) % N;
    const I = (f) => tri(f, x0, y0, z0, x1, y1, z1, fx, fy, fz);
    aQ[j * 3] = (qx / N) * L - L / 2; aQ[j * 3 + 1] = (qy / N) * L - L / 2; aQ[j * 3 + 2] = (qz / N) * L - L / 2;
    aPsi[j * 3] = I(psx) * cell * Dfinal; aPsi[j * 3 + 1] = I(psy) * cell * Dfinal; aPsi[j * 3 + 2] = I(psz) * cell * Dfinal;
    aDiag[j * 3] = I(txx) * Dfinal; aDiag[j * 3 + 1] = I(tyy) * Dfinal; aDiag[j * 3 + 2] = I(tzz) * Dfinal;
    aOff[j * 3] = I(txy) * Dfinal; aOff[j * 3 + 1] = I(txz) * Dfinal; aOff[j * 3 + 2] = I(tyz) * Dfinal;
    aRnd[j * 2] = r();
  }
  tm.particles = now();

  // ── 5. Eulerian density snapshots: CIC deposit of the regular lattice at s·Dfinal
  const snapGrids = [];
  const rho = new Float64Array(N3);
  for (const s of snaps) {
    rho.fill(0);
    const D = s * Dfinal;
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (z * N + y) * N + x;
      let ex = x + D * psx[i], ey = y + D * psy[i], ez = z + D * psz[i];
      const gx = Math.floor(ex), gy = Math.floor(ey), gz = Math.floor(ez);
      const fx = ex - gx, fy = ey - gy, fz = ez - gz;
      const x0 = ((gx % N) + N) % N, y0 = ((gy % N) + N) % N, z0 = ((gz % N) + N) % N;
      const x1 = (x0 + 1) % N, y1 = (y0 + 1) % N, z1 = (z0 + 1) % N;
      rho[(z0 * N + y0) * N + x0] += (1 - fx) * (1 - fy) * (1 - fz);
      rho[(z0 * N + y0) * N + x1] += fx * (1 - fy) * (1 - fz);
      rho[(z0 * N + y1) * N + x0] += (1 - fx) * fy * (1 - fz);
      rho[(z0 * N + y1) * N + x1] += fx * fy * (1 - fz);
      rho[(z1 * N + y0) * N + x0] += (1 - fx) * (1 - fy) * fz;
      rho[(z1 * N + y0) * N + x1] += fx * (1 - fy) * fz;
      rho[(z1 * N + y1) * N + x0] += (1 - fx) * fy * fz;
      rho[(z1 * N + y1) * N + x1] += fx * fy * fz;
    }
    blur3(rho, N, 0.85);
    snapGrids.push(Float32Array.from(rho));
  }
  tm.snaps = now();

  // ── 6. nodes: local maxima of the final snapshot
  const fin = snapGrids[snapGrids.length - 1];
  const nodes = [];
  const at = (x, y, z) => fin[((((z % N) + N) % N) * N + (((y % N) + N) % N)) * N + (((x % N) + N) % N)];
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = fin[(z * N + y) * N + x];
    if (v < 3.5) continue;
    let peak = true;
    for (let dz = -1; dz <= 1 && peak; dz++) for (let dy = -1; dy <= 1 && peak; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy || dz) && at(x + dx, y + dy, z + dz) > v) { peak = false; break; }
    }
    if (!peak) continue;
    let sx = 0, sy = 0, sz = 0, sw = 0, mass = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const w = at(x + dx, y + dy, z + dz);
      mass += w;
      const ww = Math.max(w - v * 0.5, 0);
      sx += dx * ww; sy += dy * ww; sz += dz * ww; sw += ww;
    }
    const gx = x + sx / sw, gy = y + sy / sw, gz = z + sz / sw;
    nodes.push({ pos: [(gx / N) * L - L / 2, (gy / N) * L - L / 2, (gz / N) * L - L / 2], rho: v, mass });
  }
  nodes.sort((a, b) => b.rho - a.rho);
  tm.nodes = now();

  // ── 7. per-particle final Eulerian density (for star ignition and galaxies)
  for (let p = 0; p < count; p++) {
    const ex = ((aQ[p * 3] + aPsi[p * 3] + L / 2) / L) * N;
    const ey = ((aQ[p * 3 + 1] + aPsi[p * 3 + 1] + L / 2) / L) * N;
    const ez = ((aQ[p * 3 + 2] + aPsi[p * 3 + 2] + L / 2) / L) * N;
    const gx = Math.floor(ex), gy = Math.floor(ey), gz = Math.floor(ez);
    const x0 = ((gx % N) + N) % N, y0 = ((gy % N) + N) % N, z0 = ((gz % N) + N) % N;
    aRnd[p * 2 + 1] = tri(fin, x0, y0, z0, (x0 + 1) % N, (y0 + 1) % N, (z0 + 1) % N, ex - gx, ey - gy, ez - gz);
  }
  tm.rho = now();

  return {
    N, L, np, count, cell, Dfinal, snaps,
    aQ, aPsi, aDiag, aOff, aRnd,
    snapGrids, nodes,
    delta: del, // δ_lin (σ = 1), Lagrangian grid
    timing: {
      spectrum: tm.spectrum - tm.t0, fields: tm.fields - tm.spectrum, eig: tm.eig - tm.fields,
      particles: tm.particles - tm.eig, snaps: tm.snaps - tm.particles, nodes: tm.nodes - tm.snaps, rho: tm.rho - tm.nodes,
      total: tm.rho - tm.t0,
    },
  };
}

function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

// ── fine density snapshots for the web's gas glow: CIC of the jittered render
//    particles on an M³ grid at a few late growth stages (x = q + s·ψ), one
//    binomial blur (σ ≈ 1 cell), ρ/ρ̄ packed into RGBA half floats
export function fineSnapshots(W, M = 128, snaps = [0.6, 0.75, 0.88, 1.0]) {
  const { aQ, aPsi, count, L } = W;
  const M3 = M * M * M, sc = M / L, half = L / 2, M2 = M * M;
  const g = new Float32Array(M3), u32 = new Uint32Array(g.buffer);
  const out = new Uint16Array(M3 * 4);
  const norm = M3 / count;
  for (let k = 0; k < snaps.length; k++) {
    const s = snaps[k];
    g.fill(0);
    for (let p3 = 0; p3 < count * 3; p3 += 3) {
      const ex = (aQ[p3] + s * aPsi[p3] + half) * sc, ey = (aQ[p3 + 1] + s * aPsi[p3 + 1] + half) * sc, ez = (aQ[p3 + 2] + s * aPsi[p3 + 2] + half) * sc;
      const gx = Math.floor(ex), gy = Math.floor(ey), gz = Math.floor(ez);
      const fx = ex - gx, fy = ey - gy, fz = ez - gz;
      const x0 = ((gx % M) + M) % M, y0 = ((gy % M) + M) % M, z0 = ((gz % M) + M) % M;
      const x1 = x0 + 1 === M ? 0 : x0 + 1, y1 = (y0 + 1 === M ? 0 : y0 + 1) * M, z1 = (z0 + 1 === M ? 0 : z0 + 1) * M2;
      const yy0 = y0 * M, zz0 = z0 * M2;
      const gx0 = 1 - fx, gy0 = 1 - fy, gz0 = 1 - fz;
      g[zz0 + yy0 + x0] += gx0 * gy0 * gz0; g[zz0 + yy0 + x1] += fx * gy0 * gz0;
      g[zz0 + y1 + x0] += gx0 * fy * gz0; g[zz0 + y1 + x1] += fx * fy * gz0;
      g[z1 + yy0 + x0] += gx0 * gy0 * fz; g[z1 + yy0 + x1] += fx * gy0 * fz;
      g[z1 + y1 + x0] += gx0 * fy * fz; g[z1 + y1 + x1] += fx * fy * fz;
    }
    blurBinomial(g, M);
    for (let i = 0; i < M3; i++) {
      g[i] *= norm;
      const b = u32[i], e = ((b >>> 23) & 0xff) - 112;
      out[i * 4 + k] = e <= 0 ? 0 : e >= 31 ? 0x7bff : (e << 10) | ((b >>> 13) & 0x3ff);
    }
  }
  return out;
}

// periodic 5-tap binomial blur [1 4 6 4 1]/16 along each axis (σ = 1 cell)
function blurBinomial(f, M) {
  const line = new Float32Array(M + 4), M2 = M * M;
  for (let axis = 0; axis < 3; axis++) {
    const stride = axis === 0 ? 1 : axis === 1 ? M : M2;
    for (let a = 0; a < M; a++) for (let b = 0; b < M; b++) {
      const base = axis === 0 ? (a * M + b) * M : axis === 1 ? a * M2 + b : a * M + b;
      for (let i = 0; i < M; i++) line[i + 2] = f[base + i * stride];
      line[0] = line[M]; line[1] = line[M + 1]; line[M + 2] = line[2]; line[M + 3] = line[3];
      for (let i = 0; i < M; i++) f[base + i * stride] = (line[i] + line[i + 4] + 4 * (line[i + 1] + line[i + 3]) + 6 * line[i + 2]) * 0.0625;
    }
  }
}
