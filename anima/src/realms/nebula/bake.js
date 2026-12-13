// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · nebula · bake: CPU bake of the nursery into one RGBA8 3D texture.
//    R  dust density D (opaque pillars, globules, molecular cloud)
//    G  ionised-gas density (haze, curtains, evaporation halos, photoevaporative streams) / GMAX
//    B  transmission of the cluster's light to this voxel (the shadow / light-shaft field)
//    A  ionisation-front rim emissivity (thin bright skin on dust facing the cluster)
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { rng, BOX, CLOUDS, PILLARS, GLOBULES, CAV_R } from './layout.js';

export const DIM = [144, 104, 136];
export const GMAX = 2.5;
export const BOX_MIN = [BOX.c[0] - BOX.h[0], BOX.c[1] - BOX.h[1], BOX.c[2] - BOX.h[2]];
export const BOX_SIZE = [BOX.h[0] * 2, BOX.h[1] * 2, BOX.h[2] * 2];

const TN = 32;
const tab = (() => { const r = rng(1234), a = new Float32Array(TN * TN * TN); for (let i = 0; i < a.length; i++) a[i] = r(); return a; })();
function vn(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const x0 = xi & 31, x1 = (xi + 1) & 31, y0 = (yi & 31) * TN, y1 = ((yi + 1) & 31) * TN, z0 = (zi & 31) * TN * TN, z1 = ((zi + 1) & 31) * TN * TN;
  const a = tab[x0 + y0 + z0], b = tab[x1 + y0 + z0], c = tab[x0 + y1 + z0], d = tab[x1 + y1 + z0];
  const e = tab[x0 + y0 + z1], f = tab[x1 + y0 + z1], g = tab[x0 + y1 + z1], h = tab[x1 + y1 + z1];
  const l0 = a + (b - a) * fx, l1 = c + (d - c) * fx, l2 = e + (f - e) * fx, l3 = g + (h - g) * fx;
  const m0 = l0 + (l1 - l0) * fy, m1 = l2 + (l3 - l2) * fy;
  return m0 + (m1 - m0) * fz;
}
function fb(x, y, z, inv, oct) {
  let a = 0.5, s = 0, n = 0; x *= inv; y *= inv; z *= inv;
  for (let i = 0; i < oct; i++) { s += a * vn(x, y, z); n += a; x = x * 2.03 + 1.7; y = y * 2.03 + 9.2; z = z * 2.03 + 3.1; a *= 0.5; }
  return s / n;
}
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

export function bake() {
  const [NX, NY, NZ] = DIM, N = NX * NY * NZ;
  const D = new Float32Array(N), S = new Float32Array(N);
  const data = new Uint8Array(N * 4);
  const P = PILLARS.map((p) => {
    const a = p.tip, b = p.base, ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2; const len = Math.sqrt(l2);
    const dir = [-a[0], -a[1], -a[2]]; const dl = Math.hypot(...dir); dir[0] /= dl; dir[1] /= dl; dir[2] /= dl;
    return { a, ab, l2, rh: p.rh, rb: p.rb, ph: p.ph, dir, len };
  });
  const cl = CLOUDS;
  const vx = BOX_SIZE[0] / NX, vy = BOX_SIZE[1] / NY, vz = BOX_SIZE[2] / NZ;
  const hazeA = new Float32Array(N); // low-frequency gas (before dust gating)
  for (let k = 0; k < NZ; k++) {
    const z = BOX_MIN[2] + (k + 0.5) * vz;
    for (let j = 0; j < NY; j++) {
      const y = BOX_MIN[1] + (j + 0.5) * vy;
      for (let i = 0; i < NX; i++) {
        const x = BOX_MIN[0] + (i + 0.5) * vx, idx = i + NX * (j + NY * k);
        const r = Math.sqrt(x * x + y * y + z * z);
        // molecular cloud carved by the cavity
        let sc = 1e9;
        for (let c = 0; c < 2; c++) {
          const C = cl[c], ex = (x - C.c[0]) / C.r[0], ey = (y - C.c[1]) / C.r[1], ez = (z - C.c[2]) / C.r[2];
          const k0 = Math.sqrt(ex * ex + ey * ey + ez * ez);
          const k1 = Math.sqrt((ex / C.r[0]) ** 2 + (ey / C.r[1]) ** 2 + (ez / C.r[2]) ** 2) + 1e-9;
          sc = Math.min(sc, k0 * (k0 - 1) / k1);
        }
        const wob = (fb(x, y, z, 1 / 230, 3) - 0.5) * 190 + (fb(x + 70, y, z, 1 / 70, 2) - 0.5) * 34;
        let s = Math.max(sc + wob, CAV_R * 0.92 + wob * 0.6 - r);
        // pillars
        for (let q = 0; q < P.length; q++) {
          const p = P[q];
          const px = x - p.a[0], py = y - p.a[1], pz = z - p.a[2];
          let t = (px * p.ab[0] + py * p.ab[1] + pz * p.ab[2]) / p.l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const dx = px - p.ab[0] * t, dy = py - p.ab[1] * t, dz = pz - p.ab[2] * t;
          const rad = (p.rh + (p.rb - p.rh) * Math.pow(t, 0.8)) * (1 + 0.16 * Math.sin(p.ph + t * 9)) * (0.42 + 0.58 * sstep(0, 0.2, t)) * (t < 0.3 ? 1.12 : 1);
          let d = Math.sqrt(dx * dx + dy * dy + dz * dz) - rad;
          if (d < 90) d += (fb(x, y, z, 1 / 64, 2) - 0.5) * 22;
          s = smin(s, d, 14);
        }
        for (let q = 0; q < GLOBULES.length; q++) {
          const g = GLOBULES[q];
          const d = Math.hypot(x - g.c[0], y - g.c[1], z - g.c[2]) - g.r * 1.5 + 6;
          s = smin(s, d, 8);
        }
        S[idx] = s;
        D[idx] = 1 - sstep(-9, 9, s);
        // gas: curtains in the cavity
        const wx = x + 80 * (vn(x / 150, y / 150, z / 150) - 0.5), wy = y + 80 * (vn(y / 150 + 5, z / 150, x / 150) - 0.5);
        const cn = fb(wx, wy, z, 1 / 140, 3);
        const curt = Math.pow(1 - Math.abs(2 * cn - 1), 3);
        const env = Math.exp(-((r / (CAV_R * 1.25)) ** 2));
        hazeA[idx] = env * (0.16 + 1.15 * curt) + 0.05 * Math.exp(-((r / 900) ** 2));
      }
    }
  }
  // gas + rim + streams
  const G = new Float32Array(N), R = new Float32Array(N);
  for (let k = 0; k < NZ; k++) {
    const z = BOX_MIN[2] + (k + 0.5) * vz;
    for (let j = 0; j < NY; j++) {
      const y = BOX_MIN[1] + (j + 0.5) * vy;
      for (let i = 0; i < NX; i++) {
        const x = BOX_MIN[0] + (i + 0.5) * vx, idx = i + NX * (j + NY * k);
        const s = S[idx], r = Math.sqrt(x * x + y * y + z * z);
        const env2 = Math.exp(-((r / 700) ** 2));
        let g = hazeA[idx] + 0.95 * Math.exp(-Math.max(s, 0) / 26) * 0.6 * env2;
        for (let q = 0; q < P.length; q++) {
          const p = P[q];
          const px = x - p.a[0], py = y - p.a[1], pz = z - p.a[2];
          const t = px * p.dir[0] + py * p.dir[1] + pz * p.dir[2];
          if (t < -10 || t > 130) continue;
          const ex = px - p.dir[0] * t, ey = py - p.dir[1] * t, ez = pz - p.dir[2] * t;
          const pe = Math.sqrt(ex * ex + ey * ey + ez * ez), w = p.rh * 0.8 + Math.max(t, 0) * 0.16;
          g += 1.3 * Math.exp(-((pe / w) ** 2)) * Math.pow(Math.max(0, 1 - Math.max(t, 0) / 130), 1.4);
        }
        G[idx] = g * (1 - D[idx]);
        const u = (s - 5) / 11;
        R[idx] = Math.exp(-u * u) * env2 * (s > -18 ? 1 : 0);
      }
    }
  }
  // transmission of the cluster's light (soft: a few offset sources, 3 axis blur after)
  const B = new Float32Array(N);
  const SIG = 0.085;
  for (let k = 0; k < NZ; k++) {
    const z = BOX_MIN[2] + (k + 0.5) * vz;
    for (let j = 0; j < NY; j++) {
      const y = BOX_MIN[1] + (j + 0.5) * vy;
      for (let i = 0; i < NX; i++) {
        const x = BOX_MIN[0] + (i + 0.5) * vx, idx = i + NX * (j + NY * k);
        const r = Math.sqrt(x * x + y * y + z * z);
        if (r < 8) { B[idx] = 1; continue; }
        const st = Math.min(26, Math.max(9, r / 26));
        const n = Math.min(60, Math.floor(r / st));
        const ux = -x / r * st, uy = -y / r * st, uz = -z / r * st;
        let tau = 0, px = x, py = y, pz = z;
        const jit = ((i * 7 + j * 13 + k * 29) % 8) / 8; px += ux * jit; py += uy * jit; pz += uz * jit;
        for (let m = 0; m < n && tau < 7; m++) {
          px += ux; py += uy; pz += uz;
          const ii = Math.floor((px - BOX_MIN[0]) / vx), jj = Math.floor((py - BOX_MIN[1]) / vy), kk = Math.floor((pz - BOX_MIN[2]) / vz);
          if (ii < 0 || jj < 0 || kk < 0 || ii >= NX || jj >= NY || kk >= NZ) continue;
          tau += D[ii + NX * (jj + NY * kk)] * SIG * st;
        }
        B[idx] = Math.exp(-tau);
      }
    }
  }
  const T = new Float32Array(N);
  const blur = (src, dst, sx, sy, sz) => {
    for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const id = i + NX * (j + NY * k);
      const a = (i > 0 || sx === 0) ? id - sx - sy * NX - sz * NX * NY : id;
      const ia = (i - sx >= 0 && j - sy >= 0 && k - sz >= 0) ? id - sx - NX * sy - NX * NY * sz : id;
      const ib = (i + sx < NX && j + sy < NY && k + sz < NZ) ? id + sx + NX * sy + NX * NY * sz : id;
      dst[id] = 0.25 * src[ia] + 0.5 * src[id] + 0.25 * src[ib];
    }
  };
  blur(B, T, 1, 0, 0); blur(T, B, 0, 1, 0); blur(B, T, 0, 0, 1);
  for (let n = 0; n < N; n++) {
    data[n * 4] = Math.round((Math.max(-60, Math.min(60, S[n])) / 120 + 0.5) * 255);
    data[n * 4 + 1] = Math.round(Math.min(1, G[n] / GMAX) * 255);
    data[n * 4 + 2] = Math.round(T[n] * 255);
    data[n * 4 + 3] = 0;
  }
  const tex = new THREE.Data3DTexture(data, NX, NY, NZ);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false; tex.unpackAlignment = 1; tex.needsUpdate = true;
  return tex;
}
