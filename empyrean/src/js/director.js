// ─────────────────────────────────────────────────────────────────────────────
//  EMPYREAN · the director
//  Everything on screen is a function of one number: the audio clock.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const Director = (() => {
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const sm5 = t => t * t * t * (t * (t * 6 - 15) + 10);
  const v3 = (x, y, z) => [x, y, z];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mixv = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  // camera matrix (columns: right, up, back) from position, target, up hint and roll
  function lookAt(pos, tgt, up, roll) {
    const f = norm(sub(tgt, pos));
    let r = cross(f, up);
    if (Math.hypot(r[0], r[1], r[2]) < 1e-4) r = cross(f, [0, 0, -1]);
    r = norm(r);
    let u = cross(r, f);
    if (roll) {
      const c = Math.cos(roll), s = Math.sin(roll);
      const r2 = [r[0] * c + u[0] * s, r[1] * c + u[1] * s, r[2] * c + u[2] * s];
      u = [u[0] * c - r[0] * s, u[1] * c - r[1] * s, u[2] * c - r[2] * s];
      r = r2;
    }
    return [r[0], r[1], r[2], u[0], u[1], u[2], -f[0], -f[1], -f[2]];
  }
  // Catmull–Rom through keyframes {t, p:[..], ...}; values are flat arrays
  function spline(keys, t, field) {
    if (t <= keys[0].t) return keys[0][field].slice();
    const n = keys.length;
    if (t >= keys[n - 1].t) return keys[n - 1][field].slice();
    let i = 0;
    while (i < n - 2 && keys[i + 1].t <= t) i++;
    const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
    let u = (t - k1.t) / (k2.t - k1.t);
    if (k2.ease) u = k2.ease(u);
    const out = [];
    for (let j = 0; j < k1[field].length; j++) {
      const p0 = k0[field][j], p1 = k1[field][j], p2 = k2[field][j], p3 = k3[field][j];
      // centripetal-ish tension via scaled tangents (uniform Catmull–Rom, tangents scaled by interval ratio)
      const d1 = (k2.t - k1.t) / Math.max(1e-3, k2.t - k0.t), d2 = (k2.t - k1.t) / Math.max(1e-3, k3.t - k1.t);
      const m1 = (p2 - p0) * d1, m2 = (p3 - p1) * d2;
      const u2 = u * u, u3 = u2 * u;
      out.push((2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2);
    }
    return out;
  }
  // scalar keyframe track with smoothstep segments
  function track(keys, t) {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t < keys[i][0]) { const [a, va] = keys[i - 1], [b, vb] = keys[i]; return lerp(va, vb, ss(a, b, t)); }
    }
    return keys[keys.length - 1][1];
  }
  function lastIdx(arr, t, key) {
    let lo = 0, hi = arr.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; const v = key ? arr[m][key] : arr[m]; if (v <= t) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  // percussive envelope: 6 ms attack, exponential decay
  function env(times, t, tau, key, vkey) {
    const i = lastIdx(times, t, key);
    if (i < 0) return 0;
    let e = 0;
    for (let k = i; k >= Math.max(0, i - 3); k--) {
      const tk = key ? times[k][key] : times[k];
      const dt = t - tk;
      const v = vkey ? times[k][vkey] : 1;
      const a = dt < 0.006 ? dt / 0.006 : Math.exp(-(dt - 0.006) / tau);
      e = Math.max(e, a * v);
    }
    return e;
  }
  function since(times, t, key) { const i = lastIdx(times, t, key); return i < 0 ? 1e3 : t - (key ? times[i][key] : times[i]); }

  // ── state ──
  let S = null, A = null, reduced = false;
  let kicks, muffled, snares, claps, bells, hearts, words, rings, towerY;
  const TOWER_T0 = 112, TOWER_T1 = 144;

  function setup(score, analysis, opts = {}) {
    S = score; A = analysis; reduced = !!opts.reducedMotion;
    kicks = S.sync.kicks.slice().sort((a, b) => a - b);
    muffled = S.sync.muffled.slice().sort((a, b) => a - b);
    snares = S.sync.snares.slice().sort((a, b) => a - b);
    claps = S.sync.claps.slice().sort((a, b) => a - b);
    bells = S.sync.bells.slice().sort((a, b) => a.t - b.t);
    hearts = S.sync.hearts.slice().sort((a, b) => a.t - b.t);
    words = S.sync.words.slice().sort((a, b) => a.t - b.t);
    rings = S.sync.rings.slice().sort((a, b) => a - b);
    // tower: integrate the climbing speed so rings meet the camera exactly on the snare
    const dt = 1 / 240, n = Math.ceil((TOWER_T1 - TOWER_T0) / dt) + 2;
    towerY = new Float32Array(n);
    let y = 0;
    for (let i = 0; i < n; i++) {
      towerY[i] = y;
      const u = clamp((i * dt) / (TOWER_T1 - TOWER_T0));
      y += (6 + 46 * Math.pow(u, 2.3)) * dt;
    }
  }
  function towerYAt(t) {
    const x = (clamp(t, TOWER_T0, TOWER_T1 + 2) - TOWER_T0) * 240, i = Math.min(towerY.length - 2, Math.floor(x)), f = x - i;
    return lerp(towerY[i], towerY[i + 1], f);
  }
  function audioEnv(t) {
    if (!A) return [0, 0, 0];
    const f = Math.max(0, Math.min(A.rms.length - 1, Math.floor(t * A.fps)));
    return [A.rms[f], A.low[f], A.high[f]];
  }

  // ── camera rails ──
  const UP = [0, 1, 0];
  const CAT = [
    { t: 0, p: [0, 1.7, 22, 0, 7, -40, 0, 1, 0, 55] },
    { t: 16, p: [0, 1.75, 15, 0, 8, -40, 0, 1, 0, 55] },
    { t: 30, p: [0.4, 1.9, 5, 0, 9, -60, 0, 1, 0, 56] },
    { t: 40, p: [0.5, 2.0, -5, 0, 10.5, -80, 0, 1, 0, 58] },
    { t: 48, p: [0.8, 2.2, -13, 0, 11, -90, 0, 1, 0, 58] },
    { t: 56, p: [-1.8, 2.6, -25, 0.5, 9.5, -80, 0, 1, 0, 60] },
    { t: 64, p: [-3.2, 4.2, -37, 1.0, 13.5, -90, 0, 1, 0, 62] },
    { t: 72, p: [-2.0, 6.5, -52, 0.5, 9.0, -112, 0, 1, 0, 62] },
    { t: 80, p: [0.0, 7.5, -72, 0, 0.5, -112, 0, 1, 0, 60] },
    { t: 90, p: [2.6, 5.6, -95, 0, 0, -112, 0, 1, 0, 60] },
    { t: 98, p: [-2.6, 7.0, -100, 0, 0, -112, 0, 1, 0, 60] },
    { t: 104, p: [0.0, 12.5, -108, 0, 0, -112, 0, 1, 0, 62] },
    { t: 108.5, p: [0, 13.0, -111.9, 0, 0, -112, 0, 0, -1, 64] },
    { t: 112, p: [0, 5.0, -111.99, 0, 0, -112, 0, 0, -1, 84] },
  ];
  const COS = [
    { t: 145, p: [0, 0.4, 6.0, 0, 0, 0, 0, 1, 0, 50] },
    { t: 146, p: [0, 0.5, 5.2, 0, 0, 0, 0, 1, 0, 52] },
    { t: 149, p: [3.2, 2.6, 11.5, 0, 0, 0, 0, 1, 0, 58], ease: u => 1 - Math.pow(1 - u, 3) },
    { t: 156, p: [9.2, 3.8, 9.0, 0, 0, 0, 0, 1, 0, 58] },
    { t: 161.9, p: [12.2, 4.2, 1.0, 0, 0, 0, 0, 1, 0, 58] },
  ];
  const COS2 = [
    { t: 162, p: [-2.4, -1.2, 7.5, 0, 0.4, 0, 0, 1, 0, 64] },
    { t: 166, p: [-6.5, 0.6, 9.5, 0, 0, 0, 0, 1, 0, 60] },
    { t: 172, p: [-11.0, 4.5, 4.5, 0, 0, 0, 0, 1, 0, 58] },
    { t: 178, p: [-8.0, 12.0, 6.0, 0, -2, 0, 0, 1, 0, 58] },
  ];
  const ROSE = [
    { t: 178, p: [-8.0, 12.0, 6.0, 0, -2, 0, 0, 1, 0, 58] },
    { t: 186, p: [-3.0, 18.0, 15.0, 0, -4, 0, 0, 1, 0, 60] },
    { t: 194, p: [9.0, 15.0, 12.0, 0, -4, 0, 0, 1, 0, 60] },
    { t: 202, p: [6.0, 9.0, 4.0, 0, -3, 0, 0, 1, 0, 64] },
    { t: 207, p: [1.5, 3.5, 1.2, 0, -0.4, 0, 0, 1, 0, 70] },
    { t: 210, p: [0.15, 0.6, 0.15, 0, 0, 0, 0, 1, 0, 90], ease: u => u * u },
  ];
  const FIN = [
    { t: 210, p: [0, 0, 10.5, 0, 0, 0, 0, 1, 0, 55] },
    { t: 230, p: [0.6, 0.3, 8.0, 0, 0, 0, 0, 1, 0, 52] },
    { t: 240, p: [0.0, 0.0, 6.5, 0, 0, 0, 0, 1, 0, 48] },
    { t: 263, p: [0.0, 0.0, 6.0, 0, 0, 0, 0, 1, 0, 46] },
  ];
  function cam(keys, t, shake = 0) {
    const v = spline(keys, t, 'p');
    const pos = [v[0], v[1], v[2]], tgt = [v[3], v[4], v[5]];
    if (shake > 0 && !reduced) {
      const s = shake;
      pos[0] += s * (Math.sin(t * 37.1) * 0.6 + Math.sin(t * 23.7) * 0.4);
      pos[1] += s * (Math.sin(t * 31.3 + 1.0) * 0.6 + Math.sin(t * 19.1) * 0.4);
    }
    const up = norm([v[6], v[7], v[8]]);
    return { pos, rot: lookAt(pos, tgt, up, 0), fov: Math.tan((v[9] * Math.PI) / 360) };
  }

  // ── overlays (DOM) ──
  const OVERLAYS = [
    { id: 'ch1', t0: 3.0, t1: 9.5, fi: 2.0, fo: 2.0 },
    { id: 'title', t0: 40.0, t1: 47.2, fi: 0.04, fo: 2.4 },
    { id: 'ch2', t0: 48.6, t1: 54.5, fi: 1.6, fo: 1.6 },
    { id: 'lux1', t0: 50.0, t1: 62.5, fi: 2.2, fo: 2.4 },
    { id: 'lux2', t0: 64.4, t1: 77.5, fi: 2.2, fo: 2.4 },
    { id: 'ch3', t0: 82.0, t1: 88.0, fi: 1.4, fo: 1.6 },
    { id: 'ch4', t0: 113.0, t1: 118.5, fi: 0.6, fo: 1.4 },
    { id: 'ch5', t0: 150.0, t1: 156.0, fi: 0.6, fo: 1.6 },
    { id: 'ch6', t0: 182.0, t1: 188.0, fi: 1.0, fo: 1.6 },
    { id: 'ch7', t0: 214.0, t1: 220.0, fi: 1.6, fo: 2.0 },
    { id: 'amen', t0: 230.2, t1: 237.0, fi: 1.4, fo: 2.8 },
    { id: 'quote', t0: 239.0, t1: 253.5, fi: 3.0, fo: 2.6 },
    { id: 'end', t0: 256.0, t1: 1e9, fi: 2.6, fo: 0.1 },
  ];
  function overlays(t) {
    const out = {};
    for (const o of OVERLAYS) {
      let a = 0;
      if (t >= o.t0 && t < o.t1) a = Math.min(clamp((t - o.t0) / o.fi), clamp((o.t1 - t) / o.fo));
      out[o.id] = a * a * (3 - 2 * a);
    }
    // sung words flash with the choir chops (never faster than ~2 Hz)
    let word = '', wa = 0, wi = 0;
    const i = lastIdx(words, t, 't');
    if (i >= 0) {
      const w = words[i], dt = t - w.t;
      const len = w.w === 'SANCTUS' ? 0.95 : 1.45;
      if (dt < len) { word = w.w; wi = w.i; wa = dt < 0.03 ? dt / 0.03 : Math.pow(1 - (dt - 0.03) / (len - 0.03), 1.6); }
    }
    out.word = { text: word, a: wa, i: wi };
    return out;
  }

  // ── the frame ──
  function frame(t, aspect) {
    const [rms, low, high] = audioEnv(t);
    const kick = env(kicks, t, 0.16), snare = env(snares, t, 0.09), clap = env(claps, t, 0.12);
    const bell = env(bells, t, 1.6, 't', 'v'), heart = env(hearts, t, 0.22, 't', 'v');
    const muf = env(muffled, t, 0.2);
    const F = {
      time: t, local: t, scene: 'cathedral', cam: null,
      p0: [0, 0, 0, 0], p1: [0, 0, 0, 0], p2: [0, 0, 0, 0], p3: [0, 0, 0, 0],
      aud: [kick, snare, bell, heart], aud2: [rms, low, high, 0],
      rings: null, particles: null, seed: 0,
      post: {
        exposure: 1, bloom: 0.07, mist: 0.02, bloomSpread: 0.78, streak: 0.05, streakThresh: 1.4, ca: 0.25,
        grain: 0.032, vignette: 0.62, letter: 0, fade: 0, flash: 0,
        lift: [0, 0, 0], gain: [1, 1, 1], tint: [1, 1, 1], sat: 1.04, contrast: 1.03, smear: [0, 0],
      },
    };
    const P = F.post;
    const bar = aspect > 1.3 ? Math.max(0, (1 - aspect / 2.39) / 2) : 0;
    const flashCap = reduced ? 0.25 : 10;

    if (t < 112) {
      // ═══ I–III · the cathedral ═══
      F.scene = 'cathedral';
      const bellReveal = t < 40 ? env(bells, t, 2.4, 't', 'v') : 0;
      const tb = since(bells, t, 't');
      // dawn → day → night: as the pulse arrives the daylight fails and the beams breathe with the kick
      const night = ss(80, 92, t);
      const sun = ss(15, 38, t) * (1 + 0.25 * env([40], t, 1.8)) * (1 - 0.72 * night) * (1 + night * (0.9 * Math.max(muf, kick) - 0.1));
      // before dawn every bell sends a breath of moonlight through the glass: the nave appears, then sinks back
      const bv = (() => { const i = lastIdx(bells, t, 't'); return i < 0 ? 0 : bells[i].v; })();
      const moon = t < 30 ? (tb < 0.09 ? tb / 0.09 : Math.exp(-(tb - 0.09) / 1.7)) * bv * (1 - ss(14, 24, t)) : 0;
      const rose = ss(18, 39, t) * 0.75 + env([40], t, 2.5) * 1.4 + ss(41, 48, t) * 0.3;
      const lab = ss(80, 98, t) * 0.7 + ss(98, 106, t) * 0.5;
      F.p0 = [Math.max(sun, moon * 0.62), rose, lab, Math.max(muf, kick)];
      F.p1 = [ss(13, 24, t), 0.75 + 0.35 * ss(10, 40, t) - 0.35 * ss(84, 94, t), bellReveal * 0.5, 0];
      F.p2 = [ss(14, 40, t), 0.85, 0, (muf * 0.35 + kick * 0.5) * ss(80, 96, t) * (reduced ? 0.3 : 1)];
      F.p3 = [1 - ss(38.5, 40.3, t), moon, heart, tb * 34];
      F.cam = cam(CAT, t, 0.004 * muf * ss(80, 100, t));
      F.particles = { mode: 0, count: 2320 + 12000, q0: [ss(13, 24, t), 1.0, sun, kick], q1: [0, 0, 0, 0] };
      P.letter = bar;
      P.exposure = 1.0 + 0.25 * ss(40, 41, t) * (1 - ss(41, 46, t));
      P.flash = Math.min(flashCap, 0.55 * env([40], t, 0.45));
      P.fade = 1 - ss(0, 2.5, t);
      P.bloom = 0.075; P.mist = 0.025 + 0.02 * ss(30, 48, t);
      P.streak = 0.06 + 0.1 * ss(36, 40, t); P.streakThresh = 1.6;
      P.gain = [1.03, 1.0, 0.95];
      P.ca = 0.22 + 0.3 * muf * ss(80, 100, t);
      // the whip into the tower
      if (t > 111.0) { const u = ss(111.0, 112.0, t); P.smear = [0, 0.22 * u * u]; P.flash = Math.max(P.flash, 0.8 * u * u * u); }
    } else if (t < 144) {
      // ═══ IV · the endless tower ═══
      F.scene = 'tower';
      const u = (t - TOWER_T0) / (TOWER_T1 - TOWER_T0);
      const y = towerYAt(t);
      const spin = 0.35 * t + 2.2 * Math.pow(u, 2.4);
      const pos = [Math.sin(t * 0.7) * 0.35 * (1 - u), y, Math.cos(t * 0.53) * 0.35 * (1 - u)];
      const tgt = [Math.sin(t * 0.3) * 1.2 * (1 - u), y + 10, Math.cos(t * 0.37) * 1.2 * (1 - u)];
      const up = [Math.cos(spin), 0, Math.sin(spin)];
      const fov = lerp(74, 104, Math.pow(u, 1.8));
      F.cam = { pos, rot: lookAt(pos, tgt, up, 0), fov: Math.tan((fov * Math.PI) / 360) };
      // the nearest rings ahead of the camera
      const R = new Float32Array(24).fill(-1e4);
      let k = lastIdx(rings, t) + 1, c = 0;
      while (c < 24 && k < rings.length) { R[c++] = towerYAt(rings[k]); k++; }
      F.rings = R;
      F.p0 = [0.035 + 0.02 * u, 0.25 + 0.75 * u * u, 0.35 + 0.65 * u, 0.55 + u * 0.4 + t * 0.01];
      F.p1 = [0.5 + 0.5 * u, u, ss(143.2, 143.98, t), Math.max(kick, snare * 0.6)];
      F.particles = { mode: 1, count: 9000, q0: [0.6 + 0.8 * u, 0, 0, 0], q1: [0, 0, 0, 0] };
      P.letter = bar;
      P.bloom = 0.1 + 0.05 * u; P.mist = 0.03; P.streak = 0.18 + 0.2 * u; P.streakThresh = 1.2;
      P.ca = 0.3 + 0.9 * u * u + 0.4 * snare * u;
      P.gain = [1.0, 0.99, 1.02];
      if (t < 112.4) { const v = 1 - ss(112.0, 112.4, t); P.smear = [0, 0.22 * v]; P.flash = 0.8 * v * v; }
      P.exposure = 1.0 + 0.6 * ss(141, 143.9, t);
      P.flash = Math.min(flashCap, Math.max(P.flash, 0.06 * snare * u));
      if (t >= 143.98) P.fade = 1;
    } else if (t < 210) {
      // ═══ silence · V Primum Mobile · VI Rosa Candida ═══
      F.scene = 'cosmos';
      const drop = t >= 146;
      const point = t < 145 ? 0 : t < 146 ? Math.pow(ss(145.0, 146.0, t), 3) * 2.2 : 1.0 + 0.35 * kick;
      const rose = ss(178.0, 181.0, t);
      const word = (() => { const i = lastIdx(words, t, 't'); if (i < 0) return 0; const dt = t - words[i].t; return dt < 0 ? 0 : Math.exp(-dt / 0.35); })();
      const ringsE = drop ? (0.55 + 0.45 * ss(146, 150, t)) * (1 - 0.82 * rose) : 0;
      const lasers = drop ? (0.25 + 0.75 * kick) * (1 - ss(176, 181, t)) * (reduced ? 0.4 : 1) : 0;
      const tk = since(kicks, t);
      F.p0 = [ringsE * (1 + 0.6 * kick), lasers, rose, kick];
      F.p1 = [point, drop ? 0.55 + 0.25 * ss(178, 190, t) : 0, (t - 146) * 0.55, tk];
      F.p2 = [word, 0, t * 0.35 + 2.0 * Math.floor((t - 146) / 2), 1];
      F.p3 = [lerp(0.35, 1.1, ss(146, 160, t)) * (1 - 0.6 * rose), drop ? Math.min(9, 1 + Math.floor((t - 146) * 6)) : 0, clap, 0];
      F.cam = t < 162 ? cam(COS, t, 0.02 * kick) : t < 178 ? cam(COS2, t, 0.02 * kick) : cam(ROSE, t, 0.012 * kick);
      F.particles = drop ? { mode: 2, count: 42000, q0: [0.9 + 0.5 * ss(178, 186, t), (t - 146) * 0.6, 0, 0], q1: [rose, tk, -0.5 + 1.5 * ss(200, 210, t), 0] } : null;
      P.letter = drop ? bar * (1 - ss(146.0, 146.22, t)) : bar;
      P.fade = t < 145 ? 1 : 0;
      P.bloom = 0.11; P.mist = 0.04; P.streak = 0.28; P.streakThresh = 1.1;
      P.ca = 0.3 + 0.7 * kick;
      P.gain = [0.98, 1.0, 1.04];
      P.flash = Math.min(flashCap, 1.6 * env([146], t, 0.5) + 0.22 * env([162, 178], t, 0.45) + 0.06 * kick + 0.06 * word);
      P.exposure = 1.0 + 1.6 * ss(205, 209.95, t);
      if (t > 208.5) P.flash = Math.max(P.flash, 2.5 * Math.pow(ss(208.5, 210, t), 2));
    } else {
      // ═══ VII · Empyreum ═══
      F.scene = 'finale';
      F.local = t - 210;
      const conv = ss(213, 231, t), coll = ss(232.0, 238.4, t);
      const circles = ss(210.6, 214, t) * (1 - ss(237.6, 238.6, t));
      const heartP = env(hearts, t, 0.3, 't', 'v');
      const glint = env([252], t, 1.2);
      const point = t < 238 ? 0.45 : 0.32 + 0.25 * (1 - ss(238, 246, t)) + glint * 0.5;
      F.p0 = [circles * (1 + 0.15 * kick), conv, coll, 1.0 * (1 - ss(210, 222, t)) * 0.8 + 0.3 * (1 - ss(222, 240, t))];
      F.p1 = [point * (1 - ss(254.0, 258.0, t)), heartP * 1.8, 0, 0];
      F.cam = cam(FIN, t);
      F.particles = { mode: 3, count: 9000, q0: [0.7 * (1 - ss(236, 246, t)) + 0.2, 0, 0, 0], q1: [0, 0, 0, 0] };
      P.bloom = 0.15; P.mist = 0.05; P.streak = 0.22; P.streakThresh = 1.0;
      P.flash = Math.min(flashCap, 3.0 * env([210], t, 1.6));
      P.exposure = 1.0;
      P.gain = [1.03, 1.0, 0.97];
      P.ca = 0.25;
    }
    F.overlays = overlays(t);
    return F;
  }
  return { setup, frame, towerYAt };
})();
