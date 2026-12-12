// ─────────────────────────────────────────────────────────────────────────────
//  EMPYREAN · the synthesizer
//  Pure JavaScript DSP. Every voice, bell, kick and breath is computed here,
//  sample by sample, in parallel Web Workers. No samples. No recordings.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const TS = 4096, TSM = TS - 1;
const SIN_T = new Float32Array(TS);
for (let i = 0; i < TS; i++) SIN_T[i] = Math.sin((TAU * i) / TS);

function makeTable(sr, harm, opts = {}) {
  const levels = [];
  let norm = 0;
  for (let L = 0; L < 11; L++) {
    const fTop = 27.5 * Math.pow(2, L + 1);
    const maxH = Math.min(TS / 2 - 1, Math.max(1, Math.floor((0.46 * sr) / fTop)));
    const tab = new Float32Array(TS + 1);
    for (let h = 1; h <= maxH; h++) {
      const a = harm(h);
      if (!a) continue;
      const off = opts.phase0 ? 0 : (h * h * 977 + h * 131) & TSM;
      for (let i = 0, idx = off; i < TS; i++, idx = (idx + h) & TSM) tab[i] += a * SIN_T[idx];
    }
    if (L === 0) {
      let e = 0;
      for (let i = 0; i < TS; i++) e += tab[i] * tab[i];
      norm = 1 / Math.sqrt(e / TS) / 2.2;
    }
    for (let i = 0; i < TS; i++) tab[i] *= norm;
    tab[TS] = tab[0];
    levels.push(tab);
  }
  return levels;
}
function lvl(f) { const l = Math.floor(Math.log2(Math.max(f, 1) / 27.5)); return l < 0 ? 0 : l > 10 ? 10 : l; }

let TABLES = null;
function getTables(sr) {
  if (TABLES) return TABLES;
  const arr = (a, tail) => h => (h <= a.length ? a[h - 1] : tail(h));
  TABLES = {
    choir: makeTable(sr, h => Math.pow(h, -1.08) * (h % 2 ? 1 : 0.86)),
    principal: makeTable(sr, arr([1, 0.52, 0.36, 0.25, 0.14, 0.12, 0.06, 0.07, 0.035, 0.04, 0.02, 0.025], h => 0.3 / (h * h))),
    flute: makeTable(sr, arr([1, 0.1, 0.05, 0.02], () => 0)),
    plenum: makeTable(sr, arr([1, 0.75, 0.55, 0.62, 0.22, 0.48, 0.1, 0.42, 0.12, 0.2, 0.05, 0.3, 0.03, 0.05, 0.03, 0.18], h => (h % 4 === 0 ? 0.6 : 0.25) / h)),
    pedal: makeTable(sr, arr([1, 0.62, 0.3, 0.18, 0.09, 0.06, 0.03], () => 0)),
    saw: makeTable(sr, h => 1 / h, { phase0: true }),
  };
  return TABLES;
}

// fast deterministic noise
function noiseGen(seed) {
  let s = (seed | 0) || 0x9e3779b9;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s | 0) * 4.656612873e-10; };
}

function trackAt(tr, t) {
  if (!tr || !tr.length) return 1;
  if (t <= tr[0][0]) return tr[0][1];
  for (let i = 1; i < tr.length; i++) {
    if (t < tr[i][0]) {
      const [a, va] = tr[i - 1], [b, vb] = tr[i];
      return va + ((vb - va) * (t - a)) / (b - a);
    }
  }
  return tr[tr.length - 1][1];
}
// keyframes [t, vowel, transition]: start moving at t, arrive at t + transition
function vowelAt(tr, t) {
  if (!tr.length) return 3;
  let k = -1;
  for (let i = 0; i < tr.length; i++) { if (tr[i][0] <= t) k = i; else break; }
  if (k < 0) return tr[0][1];
  if (k === 0) return tr[0][1];
  const [tk, vk, trk] = tr[k];
  const prev = tr[k - 1][1];
  const u = Math.min(1, (t - tk) / Math.max(trk || 0.06, 1e-3));
  const s = u * u * (3 - 2 * u);
  return prev + (vk - prev) * s;
}

// ── formant data (Csound tables; m = hum) ── order: m u o a e i
const FORMANTS = {
  S: [
    { f: [270, 1000, 2400, 3200, 4000], a: [0, -28, -40, -50, -60], b: [60, 100, 140, 160, 200] },
    { f: [325, 700, 2700, 3800, 4950], a: [0, -16, -35, -40, -60], b: [50, 60, 170, 180, 200] },
    { f: [450, 800, 2830, 3800, 4950], a: [0, -11, -22, -22, -50], b: [70, 80, 100, 130, 135] },
    { f: [800, 1150, 2900, 3900, 4950], a: [0, -6, -32, -20, -50], b: [80, 90, 120, 130, 140] },
    { f: [350, 2000, 2800, 3600, 4950], a: [0, -20, -15, -40, -56], b: [60, 100, 120, 150, 200] },
    { f: [270, 2140, 2950, 3900, 4950], a: [0, -12, -26, -26, -44], b: [60, 90, 100, 120, 120] },
  ],
  A: [
    { f: [270, 900, 2400, 3200, 4000], a: [0, -28, -40, -50, -60], b: [60, 100, 140, 160, 200] },
    { f: [325, 700, 2530, 3500, 4950], a: [0, -12, -30, -40, -64], b: [50, 60, 170, 180, 200] },
    { f: [450, 800, 2830, 3500, 4950], a: [0, -9, -16, -28, -55], b: [70, 80, 100, 130, 135] },
    { f: [800, 1150, 2800, 3500, 4950], a: [0, -4, -20, -36, -60], b: [80, 90, 120, 130, 140] },
    { f: [400, 1600, 2700, 3300, 4950], a: [0, -24, -30, -35, -60], b: [60, 80, 120, 150, 200] },
    { f: [350, 1700, 2700, 3700, 4950], a: [0, -20, -30, -36, -60], b: [50, 100, 120, 150, 200] },
  ],
  T: [
    { f: [250, 850, 2200, 2800, 3300], a: [0, -26, -36, -40, -50], b: [50, 90, 120, 130, 140] },
    { f: [350, 600, 2700, 2900, 3300], a: [0, -20, -17, -14, -26], b: [40, 60, 100, 120, 120] },
    { f: [400, 800, 2600, 2800, 3000], a: [0, -10, -12, -12, -26], b: [40, 80, 100, 120, 120] },
    { f: [650, 1080, 2650, 2900, 3250], a: [0, -6, -7, -8, -22], b: [80, 90, 120, 130, 140] },
    { f: [400, 1700, 2600, 3200, 3580], a: [0, -14, -12, -14, -20], b: [70, 80, 100, 120, 120] },
    { f: [290, 1870, 2800, 3250, 3540], a: [0, -15, -18, -20, -30], b: [40, 90, 100, 120, 120] },
  ],
  B: [
    { f: [240, 800, 2100, 2500, 2800], a: [0, -26, -38, -40, -50], b: [50, 90, 110, 120, 130] },
    { f: [350, 600, 2400, 2675, 2950], a: [0, -20, -32, -28, -36], b: [40, 80, 100, 120, 120] },
    { f: [400, 750, 2400, 2600, 2900], a: [0, -11, -21, -20, -40], b: [40, 80, 100, 120, 120] },
    { f: [600, 1040, 2250, 2450, 2750], a: [0, -7, -9, -9, -20], b: [60, 70, 110, 120, 130] },
    { f: [400, 1620, 2400, 2800, 3100], a: [0, -12, -9, -12, -18], b: [40, 80, 100, 120, 120] },
    { f: [250, 1750, 2600, 3050, 3340], a: [0, -30, -16, -22, -28], b: [60, 90, 100, 120, 120] },
  ],
};
FORMANTS.X = FORMANTS.A;

// ── per-segment rendering context ───────────────────────────────────────────
const SEG_TAIL = 12.5;   // seconds rendered past a segment's end (releases, bells, delays)
const CR = 32;           // control rate block

function makeDuck(S, t0, len, sr) {
  const n = Math.ceil(len / CR) + 2;
  const amt = new Float32Array(n);
  for (const k of S.kicks) {
    const w = k.kind === 'muffled' ? 0.55 : 1.0;
    const st = (k.t - t0) * sr;
    if (st > len || st < -sr) continue;
    for (let i = Math.max(0, Math.floor(st / CR)); i < n; i++) {
      const dt = (i * CR - st) / sr;
      if (dt < 0) continue;
      const e = dt < 0.006 ? dt / 0.006 : Math.exp(-(dt - 0.006) / 0.105);
      if (e < 0.003) break;
      const v = e * w;
      if (v > amt[i]) amt[i] = v;
    }
  }
  return amt;
}

// add a mono buffer into the stereo bus with pan, ducking and reverb sends
function mixIn(C, src, at, n, gain, pan, hall, duck, plate) {
  const { L, R, H, P, len, duckAmt } = C;
  const a = (pan + 1) * Math.PI * 0.25;
  const gl = Math.cos(a) * gain, gr = Math.sin(a) * gain;
  const h = hall * gain, p = (plate || 0) * gain;
  const i0 = Math.max(0, -at), i1 = Math.min(n, len - at);
  for (let i = i0; i < i1; i++) {
    const j = at + i;
    const x = src[i];
    const d = duck ? 1 - duck * duckAmt[(j / CR) | 0] : 1;
    L[j] += x * gl * d; R[j] += x * gr * d;
    H[j] += x * h;
    if (p) P[j] += x * p;
  }
}

function envAt(n, tt) {
  // amplitude envelope of a note at time tt (s) since its start
  const d = n.d, atk = n.atk ?? 0.02, rel = n.rel ?? 0.2;
  if (tt < 0) return 0;
  let a;
  if (n.env === 'rev') {
    const u = Math.min(1, tt / d);
    a = u * u * u * u;
    if (tt > d) a = Math.max(0, 1 - (tt - d) / rel);
    return a * n.v;
  }
  const lv = n.v1 !== undefined ? n.v + (n.v1 - n.v) * Math.min(1, tt / d) : n.v;
  a = atk > 0 ? Math.min(1, tt / atk) : 1;
  a = a * a * (3 - 2 * a);
  if (tt > d) { const r = 1 - (tt - d) / rel; a *= r > 0 ? r * r : 0; }
  return a * lv;
}

// ── CHOIR ───────────────────────────────────────────────────────────────────
function pitchAt(n, tt) {
  if (!n.pitches) return n.m;
  const P = n.pitches, g = n.glide || 0.06;
  let k = 0;
  for (let i = 0; i < P.length; i++) if (P[i][0] <= tt) k = i;
  const cur = P[k][1];
  if (k === 0) return cur;
  const u = (tt - P[k][0]) / g;
  if (u >= 1) return cur;
  const s = u * u * (3 - 2 * u);
  return P[k - 1][1] + (cur - P[k - 1][1]) * s;
}
function articAt(n, tt) {
  if (!n.artic) return 1;
  let m = 1;
  for (const ta of n.artic) {
    const x = (tt - ta) / 0.045;
    if (x > -3 && x < 3) m = Math.min(m, 1 - 0.42 * Math.exp(-x * x));
  }
  return m;
}

// Expected gain of a formant bank for a harmonic source at pitch m (MIDI) and vowel v.
// Used to keep each sung note at a steady loudness whatever its vowel and register:
// without it, a harmonic landing on a formant peak jumps out by several dB.
const FG_CACHE = new Map();
const SEC_IDX = { S: 0, A: 1, T: 2, B: 3, X: 4 };
function formantGain(sec, v, m, sr) {
  const vq = Math.round(v * 20), mq = Math.round(m * 4);
  const key = SEC_IDX[sec] * 1e6 + vq * 1000 + mq;
  let g = FG_CACHE.get(key);
  if (g !== undefined) return g;
  const bank = FORMANTS[sec], vv = vq / 20, f0 = mtof(mq / 4);
  const lo = Math.max(0, Math.min(5, Math.floor(vv))), hi = Math.min(5, lo + 1), fr = Math.min(1, Math.max(0, vv - lo));
  const A = bank[lo], B = bank[hi];
  const P = [];
  for (let k = 0; k < 5; k++) {
    const f = Math.exp(Math.log(A.f[k]) * (1 - fr) + Math.log(B.f[k]) * fr);
    const db = A.a[k] * (1 - fr) + B.a[k] * fr;
    const bw = (A.b[k] * (1 - fr) + B.b[k] * fr) * 1.55;
    const w0 = (TAU * Math.min(f, sr * 0.45)) / sr;
    const alpha = Math.sin(w0) / (2 * (f / bw));
    const a0 = 1 + alpha;
    P.push([alpha / a0, (-2 * Math.cos(w0)) / a0, (1 - alpha) / a0, Math.pow(10, db / 20) * (k === 0 ? 1 : 1.25)]);
  }
  let num = 0, den = 0;
  const fmax = Math.min(6000, 0.45 * sr);
  for (let h = 1; h * f0 < fmax; h++) {
    const ah = Math.pow(h, -1.08) * (h % 2 ? 1 : 0.86);
    const w = (TAU * h * f0) / sr;
    const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    let re = 0, im = 0;
    for (const [b0, a1, a2, gg] of P) {
      const nr = b0 * (1 - c2), ni = b0 * s2;
      const dr = 1 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
      const dd = dr * dr + di * di;
      re += (gg * (nr * dr + ni * di)) / dd;
      im += (gg * (ni * dr - nr * di)) / dd;
    }
    num += ah * ah * (re * re + im * im);
    den += ah * ah;
  }
  g = Math.sqrt(num / Math.max(den, 1e-12));
  FG_CACHE.set(key, g);
  return g;
}
const FG_REF = { S: 69, A: 62, T: 57, B: 50, X: 62 };

function renderChoir(S, C) {
  const { sr, t0, t1, len } = C;
  const T = getTables(sr);
  const secPan = { S: -0.38, A: 0.38, T: -0.16, B: 0.16, X: 0 };
  const secGain = { S: 0.95, A: 0.95, T: 1.0, B: 1.05, X: 0.8 };
  for (const sec of ['S', 'A', 'T', 'B', 'X']) {
    const notes = S.choir.filter(n => n.sec === sec && n.t >= t0 && n.t < t1);
    const shep = sec === 'X' ? S.fx.filter(f => f.type === 'shepard' && f.t >= t0 && f.t < t1) : [];
    if (!notes.length && !shep.length) continue;
    let lo = len, hi = 0;
    for (const n of notes) {
      const at = Math.round((n.t - t0) * sr), total = Math.round((n.d + (n.rel ?? 0.9)) * sr);
      lo = Math.min(lo, Math.max(0, at)); hi = Math.max(hi, Math.min(len, at + total));
    }
    for (const f of shep) {
      const at = Math.round((f.t - t0) * sr), total = Math.round(f.d * sr);
      lo = Math.min(lo, Math.max(0, at)); hi = Math.max(hi, Math.min(len, at + total + sr));
    }
    if (hi <= lo) continue;
    hi = Math.min(len, hi + Math.round(0.06 * sr));
    const W = hi - lo;
    const src = new Float32Array(W);
    // duck per-note → store an amplitude pre-multiplied duck in the source (approximation: duck the source)
    for (const n of notes) {
      const rnd = mulberry(Math.floor(n.t * 1000) * 31 + n.m * 7 + sec.charCodeAt(0));
      const at = Math.round((n.t - t0) * sr);
      const total = Math.round((n.d + (n.rel ?? 0.9)) * sr);
      const nv = n.voices || 3;
      const nz = noiseGen(Math.floor(rnd() * 1e9));
      // loudness compensation across vowel & register (partial, so vowels keep their colour)
      const CS = 512, nc = Math.ceil(total / CS) + 2, comp = new Float32Array(nc);
      const gRef = formantGain(sec, 3, FG_REF[sec], sr);
      for (let c = 0; c < nc; c++) {
        const tt = (c * CS) / sr;
        const gN = formantGain(sec, vowelAt(S.vowels[sec], n.t + tt), pitchAt(n, tt), sr);
        comp[c] = Math.min(2.6, Math.max(0.3, Math.pow(gRef / Math.max(gN, 1e-6), 0.72)));
      }
      const compAt = i => { const x = i / CS, q = x | 0, f = x - q; return comp[q] + (comp[Math.min(nc - 1, q + 1)] - comp[q]) * f; };
      for (let v = 0; v < nv; v++) {
        const det = (v - (nv - 1) / 2) * 7.5 + (rnd() - 0.5) * 5;
        const vibRate = 4.8 + rnd() * 1.2;
        const vibDepth = (n.vib ?? 1) * (13 + rnd() * 9);
        const vibDelay = 0.18 + rnd() * 0.3;
        const vibPh = rnd() * TAU, drA = rnd() * TAU, drR = 0.11 + rnd() * 0.25;
        const shA = rnd() * TAU, shR = 0.4 + rnd() * 0.9;
        let ph = rnd();
        const tab = T.choir[lvl(mtof(n.m))];
        const vg = 1 / Math.sqrt(nv);
        for (let i = 0; i < total; i += CR) {
          const j0 = at + i - lo;
          const blk = Math.min(CR, total - i);
          if (j0 + blk <= 0) continue;
          if (j0 >= W) break;
          const tt = i / sr;
          let cents = det + 6 * Math.sin(drA + TAU * drR * tt);
          cents += vibDepth * Math.min(1, Math.max(0, (tt - vibDelay) / 0.45)) * Math.sin(vibPh + TAU * vibRate * tt);
          if (n.scoop) cents -= 55 * Math.exp(-tt / 0.03);
          const m = pitchAt(n, tt) + cents / 100;
          const inc = mtof(m) / sr;
          const tt1 = (i + blk) / sr;
          const shim = 1 + 0.07 * Math.sin(shA + TAU * shR * tt);
          let a0 = envAt(n, tt) * articAt(n, tt) * shim * vg * compAt(i);
          let a1 = envAt(n, tt1) * articAt(n, tt1) * shim * vg * compAt(i + blk);
          const dA = (a1 - a0) / blk;
          let a = a0;
          for (let k = 0; k < blk; k++) {
            const j = j0 + k;
            ph += inc; ph -= ph | 0;
            if (j >= 0 && j < W) {
              const x = ph * TS, q = x | 0, fr = x - q, t0v = tab[q];
              src[j] += (t0v + (tab[q + 1] - t0v) * fr + nz() * 0.09) * a;
            }
            a += dA;
          }
        }
      }
    }
    // Shepard–Risset glissando: an endlessly rising choir (section X)
    for (const f of shep) {
      const at = Math.round((f.t - t0) * sr), total = Math.round(f.d * sr);
      const NC = 7, OCT = 7, fmin = 55;
      const phs = new Float64Array(NC);
      let pos = 0;
      for (let i = 0; i < total; i += CR) {
        const tt = i / sr, u = tt / f.d;
        const rate = 0.085 * Math.pow(4.2, u);       // octaves per second, accelerating
        pos += (rate * CR) / sr;
        const env = Math.min(1, tt / 3) * (0.35 + 0.65 * u * u) * f.v * (tt > f.d - 0.02 ? 0 : 1);
        for (let c = 0; c < NC; c++) {
          let x = ((pos + c / NC) % 1);
          const fr = fmin * Math.pow(2, x * OCT);
          const lg = Math.log2(fr / 440);
          const amp = Math.exp(-(lg * lg) / (2 * 1.15 * 1.15)) * env;
          const tab = T.choir[lvl(fr)];
          const inc = fr / sr;
          let ph = phs[c];
          const blk = Math.min(CR, total - i);
          for (let k = 0; k < blk; k++) {
            const j = at + i + k - lo;
            ph += inc; ph -= ph | 0;
            if (j >= 0 && j < W) { const xx = ph * TS, q = xx | 0, frr = xx - q; src[j] += (tab[q] + (tab[q + 1] - tab[q]) * frr) * amp; }
          }
          phs[c] = ph;
        }
      }
    }
    // formant bank
    const out = new Float32Array(W);
    formantPass(src, out, FORMANTS[sec], S.vowels[sec], t0 + lo / sr, sr, 0, W);
    // ducking for the drop: use the max duck depth of notes active (approximate per section)
    const duckDepth = notes.reduce((m, n) => Math.max(m, n.duck || 0), 0);
    const g = secGain[sec] * 1.6;
    // stereo spread: main + slightly delayed opposite copy
    const p = secPan[sec];
    const dl = Math.round(0.011 * sr);
    mixIn(C, out, lo, W, g * 0.82, p, 0.62, duckDepth, 0);
    mixIn(C, out, lo + dl, W, g * 0.28, -p * 0.7, 0.1, duckDepth, 0);
  }
}

function formantPass(src, out, bank, vt, t0, sr, i0, i1) {
  const st = new Float64Array(20);
  const b0 = new Float64Array(5), a1 = new Float64Array(5), a2 = new Float64Array(5), g = new Float64Array(5);
  let lastV = -9;
  const BW = 1.55;
  for (let i = i0; i < i1; i += 64) {
    const v = vowelAt(vt, t0 + i / sr);
    if (Math.abs(v - lastV) > 0.004) {
      lastV = v;
      const lo = Math.max(0, Math.min(5, Math.floor(v))), hi = Math.min(5, lo + 1), fr = Math.min(1, Math.max(0, v - lo));
      const A = bank[lo], B = bank[hi];
      for (let k = 0; k < 5; k++) {
        const f = Math.exp(Math.log(A.f[k]) * (1 - fr) + Math.log(B.f[k]) * fr);
        const db = A.a[k] * (1 - fr) + B.a[k] * fr;
        const bw = (A.b[k] * (1 - fr) + B.b[k] * fr) * BW;
        const w0 = (TAU * Math.min(f, sr * 0.45)) / sr;
        const alpha = Math.sin(w0) / (2 * (f / bw));
        const a0 = 1 + alpha;
        b0[k] = alpha / a0; a1[k] = (-2 * Math.cos(w0)) / a0; a2[k] = (1 - alpha) / a0;
        g[k] = Math.pow(10, db / 20) * (k === 0 ? 1.0 : 1.25);
      }
    }
    const end = Math.min(i + 64, i1);
    for (let j = i; j < end; j++) {
      const x = src[j];
      let y = 0;
      for (let k = 0, o = 0; k < 5; k++, o += 4) {
        const yk = b0[k] * (x - st[o + 1]) - a1[k] * st[o + 2] - a2[k] * st[o + 3];
        st[o + 1] = st[o]; st[o] = x;
        st[o + 3] = st[o + 2]; st[o + 2] = yk;
        y += g[k] * yk;
      }
      out[j] += y;
    }
  }
}

function renderConsonants(S, C) {
  const { sr, t0, t1 } = C;
  for (const c of S.cons) {
    if (c.t < t0 || c.t >= t1) continue;
    const nz = noiseGen(Math.floor(c.t * 977) + 3);
    const dur = c.type === 's' ? 0.1 : c.type === 'h' ? 0.09 : 0.02;
    const n = Math.round(dur * sr);
    const buf = new Float32Array(n);
    const fc = c.type === 's' ? 6200 : c.type === 't' ? 3800 : c.type === 'k' ? 2300 : 1300;
    const Q = c.type === 's' ? 0.8 : c.type === 'h' ? 0.6 : 1.1;
    const w0 = (TAU * fc) / sr, alpha = Math.sin(w0) / (2 * Q), a0 = 1 + alpha;
    const b0 = alpha / a0, a1 = (-2 * Math.cos(w0)) / a0, a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / sr;
      let e;
      if (c.type === 's') e = Math.min(1, tt / 0.018) * Math.min(1, (dur - tt) / 0.045);
      else if (c.type === 'h') e = Math.sin((Math.PI * tt) / dur);
      else e = Math.exp(-tt / 0.004);
      const x = nz();
      const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      buf[i] = y * e;
    }
    const at = Math.round((c.t - t0) * sr);
    mixIn(C, buf, at, n, c.v * 0.55, -0.15, 0.4, 0, 0);
    mixIn(C, buf, at + 37, n, c.v * 0.45, 0.25, 0.1, 0, 0);
  }
}

// ── ORGAN ───────────────────────────────────────────────────────────────────
function renderOrganNote(n, C, buf, T) {
  const { sr } = C;
  const f = mtof(n.m);
  const tabs = T[n.stop] || T.principal;
  const tab = tabs[lvl(f)];
  const rel = n.rel ?? 0.18;
  const total = Math.round((n.d + rel) * sr);
  const nn = { d: n.d, atk: n.atk ?? 0.045, rel, v: n.v, v1: n.v1 };
  const voices = n.stop === 'pedal' ? [0] : [-1.7, 1.9];
  for (let vi = 0; vi < voices.length; vi++) {
    const inc0 = (f * Math.pow(2, voices[vi] / 1200)) / sr;
    let ph = (vi * 0.37 + (n.m % 7) * 0.13) % 1;
    for (let i = 0; i < total; i += CR) {
      const blk = Math.min(CR, total - i);
      const a0 = envAt(nn, i / sr) / voices.length, a1 = envAt(nn, (i + blk) / sr) / voices.length;
      const dA = (a1 - a0) / blk;
      let a = a0;
      for (let k = 0; k < blk; k++) {
        ph += inc0; ph -= ph | 0;
        const x = ph * TS, q = x | 0, fr = x - q;
        buf[i + k] += (tab[q] + (tab[q + 1] - tab[q]) * fr) * a;
        a += dA;
      }
    }
  }
  // chiff: a breath of wind at the mouth of the pipe
  if (n.stop !== 'pedal' && n.stop !== 'flute') {
    const nz = noiseGen(n.m * 131 + Math.floor(n.t * 100));
    const fc = Math.min(6500, f * 4), w0 = (TAU * fc) / sr, alpha = Math.sin(w0) / 3, a0 = 1 + alpha;
    const b0 = alpha / a0, a1 = (-2 * Math.cos(w0)) / a0, a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    const cn = Math.min(total, Math.round(0.05 * sr));
    for (let i = 0; i < cn; i++) {
      const x = nz();
      const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      buf[i] += y * 0.18 * n.v * Math.exp(-i / (0.012 * sr));
    }
  }
  return total;
}
function renderOrgan(S, C) {
  const { sr, t0, t1 } = C;
  const T = getTables(sr);
  for (const n of S.organ) {
    if (n.t < t0 || n.t >= t1) continue;
    const total = Math.round((n.d + (n.rel ?? 0.18)) * sr);
    const buf = new Float32Array(total);
    renderOrganNote(n, C, buf, T);
    const pan = ((n.m % 2) ? -1 : 1) * (0.2 + 0.35 * Math.min(1, Math.abs(n.m - 50) / 24));
    const g = n.stop === 'pedal' ? 0.46 : n.stop === 'plenum' ? 0.22 : 0.32;
    mixIn(C, buf, Math.round((n.t - t0) * sr), total, g, pan, 0.75, n.duck || 0, 0);
  }
  // arpeggio (organ kind)
  for (const n of S.arp) {
    if (n.kind !== 'organ' || n.t < t0 || n.t >= t1) continue;
    const nn = { t: n.t, d: n.d, m: n.m, v: n.v, stop: 'flute', atk: 0.006, rel: 0.06 };
    const total = Math.round((n.d + 0.06) * sr);
    const buf = new Float32Array(total);
    renderOrganNote(nn, C, buf, T);
    const nn2 = { t: n.t, d: n.d, m: n.m + 12, v: n.v * 0.35, stop: 'principal', atk: 0.006, rel: 0.06 };
    renderOrganNote(nn2, C, buf, T);
    const pan = Math.sin(n.m * 1.7) * 0.5;
    mixIn(C, buf, Math.round((n.t - t0) * sr), total, 0.42, pan, 0.65, 0.2, 0);
  }
}

// ── BELLS ───────────────────────────────────────────────────────────────────
const BELL_P = [ // ratio to prime, amplitude, T60 (s) for a great bell
  [0.5, 0.5, 12], [1.0, 0.42, 9], [1.183, 0.42, 7], [1.506, 0.2, 5], [2.0, 0.9, 4.6],
  [2.514, 0.26, 3.1], [2.662, 0.2, 2.6], [3.011, 0.26, 2.2], [4.166, 0.13, 1.6], [5.433, 0.09, 1.1], [6.796, 0.06, 0.75], [8.215, 0.04, 0.5],
];
function renderBells(S, C) {
  const { sr, t0, t1 } = C;
  for (const b of S.bells) {
    if (b.t < t0 || b.t >= t1) continue;
    const fP = mtof(b.m);
    const size = b.size;
    const durS = Math.min(SEG_TAIL - 0.5, 12 * Math.sqrt(size) + 0.5);
    const n = Math.round(durS * sr);
    const buf = new Float32Array(n);
    const rnd = mulberry(Math.floor(b.t * 100) + b.m);
    for (const [r, amp, t60] of BELL_P) {
      const f = fP * r;
      if (f > sr * 0.45) continue;
      const dec = Math.exp(-6.91 / (t60 * Math.pow(size, 0.6) * sr));
      const split = r <= 1.0 ? [-0.35, 0.35] : [0];
      for (const sp of split) {
        const w = (TAU * (f + sp * (1 + rnd()))) / sr;
        const c = Math.cos(w), s = Math.sin(w);
        let re = Math.cos(rnd() * TAU), im = Math.sin(rnd() * TAU);
        let g = amp / split.length;
        for (let i = 0; i < n; i++) {
          const nr = re * c - im * s; im = re * s + im * c; re = nr;
          buf[i] += im * g;
          g *= dec;
          if (g < 1e-5) break;
        }
      }
    }
    // strike
    const nz = noiseGen(b.m * 17 + 5);
    let lp = 0;
    for (let i = 0; i < Math.round(0.03 * sr); i++) { lp += (nz() - lp) * 0.35; buf[i] += lp * 0.5 * Math.exp(-i / (0.004 * sr)); }
    // gentle onset to avoid a click
    for (let i = 0; i < 40; i++) buf[i] *= i / 40;
    const pan = size >= 0.7 ? -0.22 : 0.3;
    mixIn(C, buf, Math.round((b.t - t0) * sr), n, b.v * 0.25, pan, 0.7, 0, 0);
  }
}

// ── DRUMS (one-shots synthesized once per worker) ───────────────────────────
let DRUMS = null;
function onePoleLP(buf, fc, sr) { const a = 1 - Math.exp((-TAU * fc) / sr); let y = 0; for (let i = 0; i < buf.length; i++) { y += (buf[i] - y) * a; buf[i] = y; } }
function onePoleHP(buf, fc, sr) { const a = Math.exp((-TAU * fc) / sr); let y = 0, x1 = 0; for (let i = 0; i < buf.length; i++) { const x = buf[i]; y = a * (y + x - x1); x1 = x; buf[i] = y; } }
function biquadBP(buf, fc, Q, sr) {
  const w0 = (TAU * fc) / sr, alpha = Math.sin(w0) / (2 * Q), a0 = 1 + alpha;
  const b0 = alpha / a0, a1 = (-2 * Math.cos(w0)) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < buf.length; i++) { const x = buf[i]; const y = b0 * (x - x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; buf[i] = y; }
}
function getDrums(sr) {
  if (DRUMS) return DRUMS;
  const kick = (dur, f0, f1, fall, tau, drive, click) => {
    const n = Math.round(dur * sr), b = new Float32Array(n), nz = noiseGen(7);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const f = f1 + (f0 - f1) * Math.exp(-t / fall);
      ph += f / sr;
      const env = Math.min(1, t / 0.0015) * Math.exp(-t / tau);
      let s = Math.sin(TAU * ph) * env;
      s += nz() * click * Math.exp(-t / 0.0018);
      b[i] = Math.tanh(s * drive) / Math.tanh(drive);
    }
    return b;
  };
  const metal = (dur, tau, hp) => {
    const n = Math.round(dur * sr), b = new Float32Array(n);
    const fr = [205.3, 304.4, 369.6, 522.7, 540, 800].map(f => f * 1.9);
    const ph = new Float64Array(6);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < 6; k++) { ph[k] += fr[k] / sr; s += (ph[k] % 1) < 0.5 ? 1 : -1; }
      b[i] = s / 6;
    }
    biquadBP(b, 9800, 0.9, sr); onePoleHP(b, hp, sr); onePoleHP(b, hp, sr);
    const nz = noiseGen(99);
    for (let i = 0; i < n; i++) { const t = i / sr; b[i] = (b[i] * 2.2 + nz() * 0.18) * Math.exp(-t / tau) * Math.min(1, t / 0.0008); }
    return b;
  };
  const snare = () => {
    const n = Math.round(0.32 * sr), b = new Float32Array(n), nz = noiseGen(31), tone = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / sr; ph += (175 + 60 * Math.exp(-t / 0.02)) / sr; tone[i] = Math.sin(TAU * ph) * Math.exp(-t / 0.055) * 0.8; b[i] = nz(); }
    biquadBP(b, 2400, 0.55, sr); onePoleHP(b, 600, sr);
    for (let i = 0; i < n; i++) { const t = i / sr; b[i] = b[i] * 1.6 * Math.exp(-t / 0.075) + tone[i]; }
    return b;
  };
  const clap = () => {
    const n = Math.round(0.4 * sr), b = new Float32Array(n), nz = noiseGen(53);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let e = 0;
      for (const o of [0, 0.0105, 0.0215, 0.031]) if (t >= o) e += Math.exp(-(t - o) / 0.0045) * (o === 0.031 ? 0 : 1);
      if (t >= 0.031) e += Math.exp(-(t - 0.031) / 0.085) * 0.9;
      b[i] = nz() * e;
    }
    biquadBP(b, 1350, 1.1, sr); onePoleHP(b, 500, sr);
    for (let i = 0; i < n; i++) b[i] *= 2.4;
    return b;
  };
  const crash = () => {
    const n = Math.round(4.5 * sr), b = new Float32Array(n), nz = noiseGen(77);
    const m = metal(4.5, 1.4, 3000);
    for (let i = 0; i < n; i++) b[i] = nz();
    onePoleHP(b, 3200, sr); onePoleHP(b, 1800, sr);
    for (let i = 0; i < n; i++) { const t = i / sr; b[i] = (b[i] * Math.exp(-t / 0.75) * 0.9 + m[i] * 0.6) * Math.min(1, t / 0.002); }
    return b;
  };
  const heart = () => {
    const n = Math.round(0.6 * sr), b = new Float32Array(n);
    let ph = 0, ph2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      ph += (44 + 28 * Math.exp(-t / 0.03)) / sr;
      let s = Math.sin(TAU * ph) * Math.min(1, t / 0.004) * Math.exp(-t / 0.075);
      const t2 = t - 0.27;
      if (t2 > 0) { ph2 += (40 + 22 * Math.exp(-t2 / 0.025)) / sr; s += 0.62 * Math.sin(TAU * ph2) * Math.min(1, t2 / 0.004) * Math.exp(-t2 / 0.06); }
      b[i] = Math.tanh(s * 1.6);
    }
    onePoleLP(b, 180, sr);
    return b;
  };
  DRUMS = {
    k808: kick(0.95, 168, 47, 0.042, 0.34, 2.2, 0.35),
    kClub: kick(0.5, 150, 50, 0.035, 0.16, 1.8, 0.4),
    kMuff: kick(0.6, 140, 48, 0.04, 0.2, 1.4, 0.15),
    hatC: metal(0.12, 0.028, 6500),
    hatO: metal(0.6, 0.16, 6000),
    snare: snare(), clap: clap(), crash: crash(), heart: heart(),
  };
  return DRUMS;
}

function renderDrums(S, C) {
  const { sr, t0, t1 } = C;
  const D = getDrums(sr);
  const at = t => Math.round((t - t0) * sr);
  for (const k of S.kicks) {
    if (k.t < t0 || k.t >= t1) continue;
    if (k.kind === 'muffled') {
      const b = D.kMuff.slice();
      const fc = trackAt(S.tracks.kickLP, k.t);
      onePoleLP(b, fc, sr); onePoleLP(b, fc * 1.3, sr);
      const near = Math.min(1, (fc - 130) / 2400);
      mixIn(C, b, at(k.t), b.length, k.v * (0.3 + 0.42 * near), 0, 0.5 - 0.3 * near, 0, 0);
    } else {
      const b = k.kind === '808' ? D.k808 : D.kClub;
      mixIn(C, b, at(k.t), b.length, k.v * (k.kind === '808' ? 0.47 : 0.46), 0, 0.03, 0, 0);
    }
  }
  for (const s of S.snares) {
    if (s.t < t0 || s.t >= t1) continue;
    let b = D.snare;
    if (s.p > 0) {
      // pitch the snare up as the roll climbs (resample)
      const r = 1 + 0.9 * s.p * s.p;
      const n = Math.floor(b.length / r), o = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = i * r, q = x | 0, f = x - q; o[i] = b[q] + ((b[q + 1] || 0) - b[q]) * f; }
      b = o;
    }
    mixIn(C, b, at(s.t), b.length, s.v * 0.36, (s.p * 37) % 0.4 - 0.2, 0.12, 0, 0.35);
  }
  for (const c of S.claps) {
    if (c.t < t0 || c.t >= t1) continue;
    mixIn(C, D.clap, at(c.t), D.clap.length, c.v * 0.3, 0.05, 0.12, 0, 0.45);
  }
  let alt = 0;
  for (const h of S.hats) {
    if (h.t < t0 || h.t >= t1 || h.v <= 0) continue;
    const b = h.open ? D.hatO : D.hatC;
    mixIn(C, b, at(h.t), b.length, h.v * 0.26, (alt++ % 2 ? 0.18 : -0.12), 0.05, 0, 0.12);
  }
  for (const h of S.heart) {
    if (h.t < t0 || h.t >= t1) continue;
    mixIn(C, D.heart, at(h.t), D.heart.length, h.v * 0.3, 0, 0.22, 0, 0);
  }
}

// ── BASS ────────────────────────────────────────────────────────────────────
function renderBass(S, C) {
  const { sr, t0, t1 } = C;
  const T = getTables(sr);
  for (const n of S.bass) {
    if (n.t < t0 || n.t >= t1) continue;
    const f = mtof(n.m);
    const rel = n.rel ?? 0.06;
    const total = Math.round((n.d + rel) * sr);
    const buf = new Float32Array(total);
    const nn = { d: n.d, atk: n.mid ? 0.004 : 0.008, rel, v: n.v };
    if (n.mid) {
      const tab = T.saw[lvl(f)];
      let ph = 0;
      for (let i = 0; i < total; i++) { ph += f / sr; ph -= ph | 0; const x = ph * TS, q = x | 0; buf[i] = (tab[q] + (tab[q + 1] - tab[q]) * (x - q)) * envAt(nn, i / sr); }
      onePoleLP(buf, 520, sr); onePoleLP(buf, 700, sr);
      mixIn(C, buf, Math.round((n.t - t0) * sr), total, 0.9, 0, 0.02, 0, 0);
    } else {
      let ph = 0;
      for (let i = 0; i < total; i++) {
        ph += f / sr;
        const s = Math.sin(TAU * ph) + 0.18 * Math.sin(2 * TAU * ph) + 0.06 * Math.sin(3 * TAU * ph);
        buf[i] = Math.tanh(s * 1.25) * envAt(nn, i / sr);
      }
      mixIn(C, buf, Math.round((n.t - t0) * sr), total, 0.5, 0, 0.0, n.duck || 0, 0);
    }
  }
}

// ── SUPERSAW pads, lead, pluck arpeggio, delay ──────────────────────────────
function svfLP(L, R, i0, i1, cutAt, res, sr) {
  // Chamberlin state-variable low-pass (stereo), cutoff evaluated at control rate
  let l1 = 0, b1 = 0, l2 = 0, b2 = 0;
  const q = 1 - res;
  for (let i = i0; i < i1; i += CR) {
    const fc = Math.min(cutAt(i), sr * 0.2);
    const f = 2 * Math.sin((Math.PI * fc) / (sr * 2));
    const end = Math.min(i1, i + CR);
    for (let j = i; j < end; j++) {
      for (let pass = 0; pass < 2; pass++) { // 2x oversampled
        l1 += f * b1; const h1 = L[j] - l1 - q * b1; b1 += f * h1;
        l2 += f * b2; const h2 = R[j] - l2 - q * b2; b2 += f * h2;
      }
      L[j] = l1; R[j] = l2;
    }
  }
}
function pingPong(L, R, i0, i1, sr, time, fb, wet) {
  const d = Math.round(time * sr), n = i1 - i0;
  const bl = new Float32Array(n), br = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (L[i0 + i] + R[i0 + i]) * 0.5;
    bl[i] = x + (i >= d ? br[i - d] * fb : 0);
    br[i] = i >= d ? bl[i - d] : 0;
  }
  for (let i = d; i < n; i++) { L[i0 + i] += bl[i - d] * wet; R[i0 + i] += br[i - d] * wet; }
}
function renderSynths(S, C) {
  const { sr, t0, t1, len } = C;
  const T = getTables(sr);
  const span = (list, tail) => {
    let lo = len, hi = 0;
    for (const n of list) {
      const at = Math.round((n.t - t0) * sr), total = Math.round(((n.d || 0) + tail(n)) * sr);
      lo = Math.min(lo, Math.max(0, at)); hi = Math.max(hi, Math.min(len, at + total));
    }
    return [lo, hi];
  };
  // pads + rise saw
  const pads = S.saw.filter(n => n.t >= t0 && n.t < t1);
  const rs = S.fx.filter(f => f.type === 'risesaw' && f.t >= t0 && f.t < t1);
  if (pads.length || rs.length) {
    let [lo, hi] = span(pads.concat(rs), n => (n.type ? 0 : (n.rel ?? 0.15)));
    hi = Math.min(len, hi + Math.round(0.03 * sr));
    const W = hi - lo;
    const BL = new Float32Array(W), BR = new Float32Array(W);
    const det = [-0.2, -0.12, -0.055, 0, 0.05, 0.115, 0.19];
    for (const n of pads) {
      const at = Math.round((n.t - t0) * sr) - lo, rel = n.rel ?? 0.15, total = Math.round((n.d + rel) * sr);
      const rnd = mulberry(n.m * 13 + Math.floor(n.t * 10));
      for (let v = 0; v < 7; v++) {
        const f = mtof(n.m + det[v]);
        const tab = T.saw[lvl(f)];
        const pan = ((v - 3) / 3) * 0.85;
        const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
        let ph = rnd();
        const inc = f / sr;
        for (let i = 0; i < total; i += CR) {
          const blk = Math.min(CR, total - i);
          const a = envAt(n, i / sr) * (v === 3 ? 0.55 : 0.32);
          for (let k = 0; k < blk; k++) {
            const j = at + i + k;
            ph += inc; ph -= ph | 0;
            if (j >= 0 && j < W) {
              const x = ph * TS, q = x | 0, sm = (tab[q] + (tab[q + 1] - tab[q]) * (x - q)) * a;
              const d = n.duck ? 1 - n.duck * C.duckAmt[((j + lo) / CR) | 0] : 1;
              BL[j] += sm * gl * d; BR[j] += sm * gr * d;
            }
          }
        }
      }
    }
    for (const f of rs) {
      const at = Math.round((f.t - t0) * sr) - lo, total = Math.round(f.d * sr);
      let ph = 0;
      for (let i = 0; i < total; i++) {
        const u = i / total, m = f.m0 + (f.m1 - f.m0) * u * u;
        const fr = mtof(m), tab = T.saw[lvl(fr)];
        ph += fr / sr; ph -= ph | 0;
        const x = ph * TS, q = x | 0, sm = (tab[q] + (tab[q + 1] - tab[q]) * (x - q)) * f.v * u * (u < 0.995 ? 1 : 0);
        const j = at + i;
        if (j >= 0 && j < W) { BL[j] += sm; BR[j] += sm; }
      }
    }
    svfLP(BL, BR, 0, W, i => trackAt(S.tracks.sawCut, t0 + (i + lo) / sr), 0.35, sr);
    mixIn(C, BL, lo, W, 0.36, -0.55, 0.2, 0, 0);
    mixIn(C, BR, lo, W, 0.36, 0.55, 0.2, 0, 0);
  }
  // lead (supersaw, narrower) + ping-pong delay
  const leads = S.lead.filter(n => n.t >= t0 && n.t < t1);
  if (leads.length) {
    let [lo, hi] = span(leads, () => 0.12);
    hi = Math.min(len, hi + Math.round(3 * sr));
    const W = hi - lo;
    const BL = new Float32Array(W), BR = new Float32Array(W);
    const det = [-0.1, -0.04, 0, 0.045, 0.11];
    for (const n of leads) {
      const nn = Object.assign({ atk: 0.012, rel: 0.12 }, n);
      const at = Math.round((n.t - t0) * sr) - lo, total = Math.round((n.d + nn.rel) * sr);
      for (let v = 0; v < 5; v++) {
        const f = mtof(n.m + det[v]), tab = T.saw[lvl(f)];
        const pan = ((v - 2) / 2) * 0.5, gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
        let ph = (v * 0.21) % 1;
        for (let i = 0; i < total; i++) {
          const j = at + i; ph += f / sr; ph -= ph | 0;
          if (j < 0 || j >= W) continue;
          const x = ph * TS, q = x | 0, sm = (tab[q] + (tab[q + 1] - tab[q]) * (x - q)) * envAt(nn, i / sr) * 0.3;
          const d = 1 - 0.35 * C.duckAmt[((j + lo) / CR) | 0];
          BL[j] += sm * gl * d; BR[j] += sm * gr * d;
        }
      }
    }
    svfLP(BL, BR, 0, W, () => 4200, 0.2, sr);
    pingPong(BL, BR, 0, W, sr, 0.375, 0.38, 0.32);
    mixIn(C, BL, lo, W, 0.5, -0.5, 0.3, 0, 0);
    mixIn(C, BR, lo, W, 0.5, 0.5, 0.3, 0, 0);
  }
  // pluck arpeggio
  const plucks = S.arp.filter(n => n.kind === 'pluck' && n.t >= t0 && n.t < t1);
  if (plucks.length) {
    let [lo, hi] = span(plucks, () => 0.12);
    hi = Math.min(len, hi + Math.round(3 * sr));
    const W = hi - lo;
    const BL = new Float32Array(W), BR = new Float32Array(W);
    for (const n of plucks) {
      const at = Math.round((n.t - t0) * sr) - lo, total = Math.round((n.d + 0.12) * sr);
      const f = mtof(n.m), tab = T.saw[lvl(f)], tab2 = T.saw[lvl(f * 1.005)];
      let ph = 0, ph2 = 0.5, lp1 = 0, bp1 = 0;
      const pan = Math.sin(n.m * 2.3) * 0.6, gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
      for (let i = 0; i < total; i++) {
        const tt = i / sr;
        ph += f / sr; ph -= ph | 0; ph2 += (f * 1.005) / sr; ph2 -= ph2 | 0;
        const x = ph * TS, q = x | 0, x2 = ph2 * TS, q2 = x2 | 0;
        const sm = (tab[q] + (tab[q + 1] - tab[q]) * (x - q)) + (tab2[q2] + (tab2[q2 + 1] - tab2[q2]) * (x2 - q2));
        const fc = 380 + 5200 * Math.exp(-tt / 0.06);
        const ff = 2 * Math.sin((Math.PI * fc) / sr);
        lp1 += ff * bp1; const hp = sm - lp1 - 0.5 * bp1; bp1 += ff * hp;
        const e = Math.min(1, tt / 0.002) * (tt < n.d ? 1 : Math.max(0, 1 - (tt - n.d) / 0.12)) * n.v * 0.5;
        const j = at + i;
        if (j >= 0 && j < W) { const d = 1 - 0.4 * C.duckAmt[((j + lo) / CR) | 0]; BL[j] += lp1 * e * gl * d; BR[j] += lp1 * e * gr * d; }
      }
    }
    pingPong(BL, BR, 0, W, sr, 0.375, 0.42, 0.38);
    mixIn(C, BL, lo, W, 0.55, -0.6, 0.22, 0, 0);
    mixIn(C, BR, lo, W, 0.55, 0.6, 0.22, 0, 0);
  }
}

// ── FX, glass, room tone ────────────────────────────────────────────────────
function renderFx(S, C) {
  const { sr, t0, t1 } = C;
  const D = getDrums(sr);
  for (const f of S.fx) {
    if (f.t < t0 || f.t >= t1) continue;
    const at = Math.round((f.t - t0) * sr);
    if (f.type === 'room') {
      const n = Math.round(f.d * sr);
      for (const side of [-1, 1]) {
        const b = new Float32Array(n), nz = noiseGen(side > 0 ? 11 : 12);
        let br = 0;
        for (let i = 0; i < n; i++) { br = br * 0.997 + nz() * 0.05; b[i] = br; }
        onePoleLP(b, 700, sr);
        for (let i = 0; i < n; i++) { const t = i / sr; b[i] *= Math.min(1, t / 3) * Math.min(1, (f.d - t) / 3); }
        mixIn(C, b, at, n, 0.028 * f.v, side * 0.8, 0.15, 0, 0);
      }
    } else if (f.type === 'riser' || f.type === 'whoosh') {
      const n = Math.round(f.d * sr);
      for (const side of [-1, 1]) {
        const b = new Float32Array(n), nz = noiseGen(side > 0 ? 21 : 22 + at);
        let l = 0, bp = 0;
        for (let i = 0; i < n; i++) {
          const u = i / n;
          const fc = f.type === 'riser' ? 300 * Math.pow(30, u) : 6000 * Math.pow(0.05, u);
          const ff = 2 * Math.sin(Math.PI * Math.min(fc, sr * 0.2) / sr);
          const x = nz();
          l += ff * bp; const hp = x - l - 0.35 * bp; bp += ff * hp;
          const e = f.type === 'riser' ? u * u * (u < 0.998 ? 1 : 0) : Math.sin(Math.PI * u) ** 2;
          b[i] = bp * e;
        }
        mixIn(C, b, at, n, 0.36 * f.v, side * 0.6, 0.35, 0, 0);
      }
    } else if (f.type === 'reverse') {
      const n = Math.round(f.d * sr), src = D.crash, b = new Float32Array(n);
      for (let i = 0; i < n; i++) b[i] = src[n - 1 - i] * Math.pow(i / n, 1.5);
      mixIn(C, b, at, n, f.v * 0.7, -0.2, 0.25, 0, 0);
      mixIn(C, b, at + 23, n, f.v * 0.6, 0.3, 0.1, 0, 0);
    } else if (f.type === 'crash') {
      mixIn(C, D.crash, at, D.crash.length, f.v * 0.5, 0.1, 0.25, 0, 0.2);
    } else if (f.type === 'boom') {
      const n = Math.round(3.2 * sr), b = new Float32Array(n), nz = noiseGen(at + 5);
      let ph = 0, lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        ph += (27 + 48 * Math.exp(-t / 0.45)) / sr;
        lp += (nz() - lp) * 0.02;
        b[i] = Math.tanh((Math.sin(TAU * ph) * Math.exp(-t / 1.1) + lp * 2 * Math.exp(-t / 0.15)) * 1.5) * Math.min(1, t / 0.003);
      }
      mixIn(C, b, at, n, f.v * 0.42, 0, 0.12, 0, 0);
    } else if (f.type === 'breath') {
      const n = Math.round(f.d * sr);
      for (const side of [-1, 1]) {
        const b = new Float32Array(n), nz = noiseGen(side > 0 ? 41 : 42);
        for (let i = 0; i < n; i++) b[i] = nz();
        const b2 = b.slice();
        biquadBP(b, 1450, 0.9, sr); biquadBP(b2, 3100, 1.4, sr);
        for (let i = 0; i < n; i++) {
          const u = i / n;
          const e = Math.pow(Math.min(1, u / 0.82), 2.2) * (u > 0.82 ? Math.max(0, 1 - (u - 0.82) / 0.18) : 1);
          b[i] = (b[i] * 0.9 + b2[i] * 0.5) * e;
        }
        mixIn(C, b, at, n, f.v * 0.55, side * 0.5, 0.3, 0, 0);
      }
    }
  }
  for (const g of S.glass) {
    if (g.t < t0 || g.t >= t1) continue;
    const at = Math.round((g.t - t0) * sr), n = Math.round((g.d + 2) * sr), f = mtof(g.m);
    for (const side of [-1, 1]) {
      const b = new Float32Array(n);
      let ph = side * 0.25;
      const fr = f * (1 + side * 0.0012);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        ph += fr / sr;
        const e = Math.min(1, t / 4) * (t > g.d ? Math.max(0, 1 - (t - g.d) / 2) : 1) * (0.7 + 0.3 * Math.sin(TAU * 0.23 * t + side));
        b[i] = (Math.sin(TAU * ph) + 0.12 * Math.sin(TAU * 2 * ph)) * e * g.v;
      }
      mixIn(C, b, at, n, 0.7, side * 0.7, 0.8, 0, 0);
    }
  }
}

// ── one segment of the film's soundtrack ────────────────────────────────────
function segEnd(S, t0, t1) {
  let e = t1 + 4;
  const upd = (t, d) => { if (t >= t0 && t < t1 && t + d > e) e = t + d; };
  for (const n of S.choir) upd(n.t, n.d + (n.rel ?? 0.9) + 0.3);
  for (const n of S.organ) upd(n.t, n.d + (n.rel ?? 0.18) + 0.1);
  for (const n of S.saw) upd(n.t, n.d + (n.rel ?? 0.15) + 0.1);
  for (const n of S.lead) upd(n.t, n.d + 3.5);
  for (const n of S.bass) upd(n.t, n.d + (n.rel ?? 0.06) + 0.1);
  for (const n of S.arp) upd(n.t, n.d + 3.5);
  for (const b of S.bells) upd(b.t, Math.min(SEG_TAIL - 0.5, 12 * Math.sqrt(b.size) + 0.5) + 0.1);
  for (const g of S.glass) upd(g.t, g.d + 2.1);
  for (const f of S.fx) upd(f.t, (f.type === 'crash' ? 4.6 : f.type === 'boom' ? 3.3 : f.d || 1) + 1.2);
  return Math.min(e, S.dur + 0.5);
}

function renderSegment(S, t0, t1) {
  const sr = S.sr;
  const len = Math.ceil((segEnd(S, t0, t1) - t0) * sr);
  const C = {
    sr, t0, t1, len,
    L: new Float32Array(len), R: new Float32Array(len), H: new Float32Array(len), P: new Float32Array(len),
  };
  C.duckAmt = makeDuck(S, t0, len, sr);
  const on = k => !S.only || S.only.includes(k);
  if (on('choir')) renderChoir(S, C);
  if (on('choir')) renderConsonants(S, C);
  if (on('organ')) renderOrgan(S, C);
  if (on('bells')) renderBells(S, C);
  if (on('drums')) renderDrums(S, C);
  if (on('bass')) renderBass(S, C);
  if (on('synths')) renderSynths(S, C);
  if (on('fx')) renderFx(S, C);
  // plate reverb for the drums: a small Schroeder network, computed in place
  plateReverb(C.P, C.L, C.R, sr);
  // hall send decimated to half rate for the convolution stage
  const hn = Math.ceil(len / 2), Hh = new Float32Array(hn);
  const H = C.H;
  for (let i = 0; i < hn; i++) { const j = 2 * i; Hh[i] = 0.25 * (H[j - 1] || 0) + 0.5 * H[j] + 0.25 * (H[j + 1] || 0); }
  return { L: C.L, R: C.R, H: Hh, start: Math.round(t0 * sr), len };
}

function plateReverb(P, L, R, sr) {
  let any = false;
  for (let i = 0; i < P.length; i += 512) if (P[i] !== 0) { any = true; break; }
  if (!any) { for (let i = 0; i < P.length; i++) if (P[i] !== 0) { any = true; break; } }
  if (!any) return;
  const sc = sr / 44100;
  const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map(d => Math.round(d * sc * 1.1));
  const aps = [556, 441, 341, 225].map(d => Math.round(d * sc));
  const fb = 0.8, damp = 0.25;
  const run = (spread, out) => {
    const cb = combs.map(d => ({ b: new Float32Array(d + spread), i: 0, f: 0 }));
    const ab = aps.map(d => ({ b: new Float32Array(d + spread), i: 0 }));
    for (let n = 0; n < P.length; n++) {
      const x = P[n] * 0.12;
      let y = 0;
      for (const c of cb) {
        const o = c.b[c.i];
        c.f = o * (1 - damp) + c.f * damp;
        c.b[c.i] = x + c.f * fb;
        if (++c.i >= c.b.length) c.i = 0;
        y += o;
      }
      for (const a of ab) {
        const o = a.b[a.i];
        const v = y + o * 0.5;
        a.b[a.i] = v;
        if (++a.i >= a.b.length) a.i = 0;
        y = o - v * 0.5;
      }
      out[n] += y;
    }
  };
  run(0, L); run(23, R);
}

if (typeof self !== 'undefined' && typeof window === 'undefined') {
  let SC = null;
  self.onmessage = e => {
    const { t0, t1, id } = e.data;
    if (!SC) SC = buildScore();
    const r = renderSegment(SC, t0, t1);
    self.postMessage({ id, L: r.L, R: r.R, H: r.H, start: r.start, len: r.len }, [r.L.buffer, r.R.buffer, r.H.buffer]);
  };
}
