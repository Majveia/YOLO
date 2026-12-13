// ─────────────────────────────────────────────────────────────────────────────
//  genesis · a small in-place radix-2 complex FFT (1D lines of a periodic N³ grid)
//  Index convention for 3D arrays: i = (z * N + y) * N + x.
// ─────────────────────────────────────────────────────────────────────────────
export function makeFFT(n) {
  const levels = Math.round(Math.log2(n));
  if (1 << levels !== n) throw new Error('FFT size must be a power of two');
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b);
    rev[i] = r;
  }
  const cs = new Float64Array(n / 2), sn = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cs[i] = Math.cos((2 * Math.PI * i) / n); sn[i] = Math.sin((2 * Math.PI * i) / n); }
  const tr = new Float64Array(n), ti = new Float64Array(n);

  function fft1(re, im, inverse) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    const sg = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const wr = cs[k], wi = sg * sn[k];
          const a = i + j, b = a + half;
          const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
        }
      }
    }
  }

  // full 3D transform; inverse includes the 1/N³ normalisation
  function fft3(re, im, inverse) {
    const n2 = n * n;
    for (let axis = 0; axis < 3; axis++) {
      const stride = axis === 0 ? 1 : axis === 1 ? n : n2;
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          const base = axis === 0 ? (a * n + b) * n : axis === 1 ? a * n2 + b : a * n + b;
          for (let i = 0, p = base; i < n; i++, p += stride) { tr[i] = re[p]; ti[i] = im[p]; }
          fft1(tr, ti, inverse);
          for (let i = 0, p = base; i < n; i++, p += stride) { re[p] = tr[i]; im[p] = ti[i]; }
        }
      }
    }
    if (inverse) {
      const s = 1 / (n * n2);
      for (let i = 0; i < re.length; i++) { re[i] *= s; im[i] *= s; }
    }
  }
  return { fft1, fft3 };
}
