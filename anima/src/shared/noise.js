// A 64³ tileable RGBA noise volume (4 independent channels of smooth value noise),
// shared by every realm as `uNoise`. Built once on the CPU (~60 ms).
import * as THREE from 'three';

export function makeNoise3D(N = 64, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const data = new Uint8Array(N * N * N * 4);
  for (let c = 0; c < 4; c++) {
    // lattice of random values at period N/8 (8 cells), smoothly interpolated → features ~ N/8 texels
    const L = 8, lat = new Float32Array(L * L * L);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    const at = (x, y, z) => lat[((z % L + L) % L) * L * L + ((y % L + L) % L) * L + ((x % L + L) % L)];
    const sm = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    // two octaves baked in: L cells and 2L cells for a richer single tap
    const lat2 = new Float32Array(8 * L * L * L); for (let i = 0; i < lat2.length; i++) lat2[i] = rnd();
    const L2 = 2 * L;
    const at2 = (x, y, z) => lat2[((z % L2 + L2) % L2) * L2 * L2 + ((y % L2 + L2) % L2) * L2 + ((x % L2 + L2) % L2)];
    const sample = (fx, fy, fz, A, P) => {
      const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
      const tx = sm(fx - x0), ty = sm(fy - y0), tz = sm(fz - z0);
      let v = 0;
      for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
        v += w * A(x0 + dx, y0 + dy, z0 + dz);
      }
      return v;
    };
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const f = L / N, f2 = L2 / N;
      const v = 0.72 * sample(x * f, y * f, z * f, at) + 0.28 * sample(x * f2, y * f2, z * f2, at2);
      data[((z * N + y) * N + x) * 4 + c] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1; tex.needsUpdate = true;
  return tex;
}
