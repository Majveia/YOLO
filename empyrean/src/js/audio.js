// ─────────────────────────────────────────────────────────────────────────────
//  EMPYREAN · audio orchestration (main thread)
//  workers synthesize → a cathedral convolution → mastering → playback
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const AudioEngine = (() => {
  // A synthetic impulse response: flat at onset, darkening as it decays.
  function makeIR(sr, dur, rtLow, rtMid, rtHigh, pre, seed, er) {
    const n = Math.floor(dur * sr);
    const out = [new Float32Array(n), new Float32Array(n)];
    const aL = 1 - Math.exp((-TAU * 260) / sr), aM = 1 - Math.exp((-TAU * 2600) / sr);
    let energy = 0;
    for (let c = 0; c < 2; c++) {
      const nz = noiseGen(seed + c * 7919);
      const o = out[c];
      let l1 = 0, l2 = 0;
      const pi = Math.floor(pre * sr);
      for (let i = pi; i < n; i++) {
        const t = (i - pi) / sr;
        const x = nz() * 2.2;
        l1 += (x - l1) * aL; l2 += (x - l2) * aM;
        const low = l1, mid = l2 - l1, high = x - l2;
        const v = low * Math.exp((-6.91 * t) / rtLow) + mid * Math.exp((-6.91 * t) / rtMid) + high * Math.exp((-6.91 * t) / rtHigh);
        const onset = Math.min(1, t / 0.07);
        const fadeEnd = Math.min(1, (n - i) / (0.3 * sr));
        o[i] = v * onset * onset * fadeEnd;
      }
      if (er) {
        const rnd = mulberry(seed * 3 + c);
        for (let k = 0; k < er; k++) {
          const t = 0.011 + rnd() * 0.085;
          const idx = Math.floor((pre * 0.4 + t) * sr);
          if (idx < n) o[idx] += (rnd() < 0.5 ? -1 : 1) * (5.5 - 4 * (t / 0.1)) * (0.6 + rnd() * 0.4);
        }
      }
      for (let i = 0; i < n; i++) energy += o[i] * o[i];
    }
    const g = 1 / Math.sqrt(energy / 2);
    for (const o of out) for (let i = 0; i < n; i++) o[i] *= g;
    return out;
  }

  function segments(S) {
    const segs = [];
    for (let t = 0; t < S.dur; t += 16) segs.push({ t0: t, t1: Math.min(S.dur, t + 16) });
    // heaviest segments first for better load balancing
    return segs.map((s, id) => Object.assign(s, { id }));
  }

  async function synthesize(S, L, R, H, onProgress, dspSource) {
    const segs = segments(S);
    const total = L.length;
    let done = 0;
    const accept = r => {
      const n = Math.min(r.len, total - r.start);
      const a = r.L, b = r.R;
      for (let i = 0; i < n; i++) { L[r.start + i] += a[i]; R[r.start + i] += b[i]; }
      const hs = r.start >> 1, hn = Math.min(r.H.length, H.length - hs);
      const h = r.H;
      for (let i = 0; i < hn; i++) H[hs + i] += h[i];
      done++;
      onProgress(done / segs.length);
    };
    let workers = [];
    const nw = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    try {
      if (!dspSource) throw new Error('no source');
      const url = URL.createObjectURL(new Blob([dspSource], { type: 'text/javascript' }));
      for (let i = 0; i < nw; i++) workers.push(new Worker(url));
    } catch (e) { workers = []; }
    if (workers.length) {
      try {
        await new Promise((resolve, reject) => {
          const queue = segs.slice().sort((a, b) => (b.t0 > 140 && b.t0 < 215 ? 1 : 0) - (a.t0 > 140 && a.t0 < 215 ? 1 : 0));
          let outstanding = 0;
          const feed = w => {
            const s = queue.shift();
            if (!s) { if (outstanding === 0) resolve(); return; }
            outstanding++;
            w.postMessage({ t0: s.t0, t1: s.t1, id: s.id });
          };
          for (const w of workers) {
            w.onmessage = e => { outstanding--; accept(e.data); feed(w); if (!queue.length && outstanding === 0) resolve(); };
            w.onerror = err => reject(err);
            feed(w);
          }
        });
        workers.forEach(w => w.terminate());
        return;
      } catch (e) {
        workers.forEach(w => w.terminate());
        // fall through to the main thread, starting over
        L.fill(0); R.fill(0); H.fill(0); done = 0;
      }
    }
    for (const s of segs) {
      await new Promise(r => setTimeout(r, 0));
      accept(renderSegment(S, s.t0, s.t1));
    }
  }

  async function reverb(S, L, R, H) {
    const hsr = S.sr / 2;
    const [irL, irR] = makeIR(hsr, 7.8, 8.2, 6.4, 2.6, 0.032, 2027, 14);
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const len = H.length;
    const ctx = new OAC(2, len, hsr);
    const hb = ctx.createBuffer(1, len, hsr);
    hb.getChannelData(0).set(H);
    const ir = ctx.createBuffer(2, irL.length, hsr);
    ir.getChannelData(0).set(irL); ir.getChannelData(1).set(irR);
    const src = ctx.createBufferSource(); src.buffer = hb;
    const conv = ctx.createConvolver(); conv.normalize = false; conv.buffer = ir;
    const gain = ctx.createGain();
    const tr = S.tracks.hall;
    gain.gain.setValueAtTime(tr[0][1], 0);
    for (const [t, v] of tr) gain.gain.linearRampToValueAtTime(v, t);
    src.connect(conv); conv.connect(gain); gain.connect(ctx.destination);
    src.start(0);
    const wet = await ctx.startRendering();
    const wl = wet.getChannelData(0), wr = wet.getChannelData(1);
    const n = L.length;
    const WG = 0.55;
    for (let i = 0; i < n; i++) {
      const x = i * 0.5, q = x | 0, f = x - q;
      if (q + 1 >= wl.length) break;
      L[i] += (wl[q] + (wl[q + 1] - wl[q]) * f) * WG;
      R[i] += (wr[q] + (wr[q + 1] - wr[q]) * f) * WG;
    }
  }

  function master(S, L, R) {
    const sr = S.sr, n = L.length;
    // the silence before the drop is absolute
    const gt = S.tracks.gate;
    const g0 = Math.floor(gt[0][0] * sr), g1 = Math.ceil(gt[gt.length - 1][0] * sr);
    for (let i = g0; i < g1 && i < n; i++) { const g = trackAt(gt, i / sr); L[i] *= g; R[i] *= g; }
    // sub-sonic cleanup
    const a = Math.exp((-TAU * 22) / sr);
    for (const X of [L, R]) { let y = 0, x1 = 0; for (let i = 0; i < n; i++) { const x = X[i]; y = a * (y + x - x1); x1 = x; X[i] = y; } }
    // look-ahead peak limiter
    const PRE = 1.0, CEIL = 0.89, BS = 64, nb = Math.ceil(n / BS);
    const need = new Float32Array(nb + 1).fill(1);
    for (let b = 0; b < nb; b++) {
      let pk = 0;
      const e = Math.min(n, (b + 1) * BS);
      for (let i = b * BS; i < e; i++) { const v = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (v > pk) pk = v; }
      pk *= PRE;
      need[b] = pk > CEIL ? CEIL / pk : 1;
    }
    const gains = new Float32Array(nb + 1);
    const rel = 1 - Math.exp(-BS / (0.16 * sr));
    let g = 1;
    for (let b = 0; b < nb; b++) {
      const tgt = Math.min(need[b], need[b + 1]);
      if (tgt < g) g = tgt; else g += (tgt - g) * rel;
      gains[b] = g;
    }
    let prev = gains[0];
    for (let b = 0; b < nb; b++) {
      const cur = gains[b];
      const e = Math.min(n, (b + 1) * BS);
      for (let i = b * BS, k = 0; i < e; i++, k++) {
        const gg = (prev + (cur - prev) * (k / BS)) * PRE;
        let l = L[i] * gg, r = R[i] * gg;
        if (l > 0.98) l = 0.98; else if (l < -0.98) l = -0.98;
        if (r > 0.98) r = 0.98; else if (r < -0.98) r = -0.98;
        L[i] = l; R[i] = r;
      }
      prev = cur;
    }
  }

  // loudness envelopes the visuals breathe with (60 frames per second)
  function analyze(S, L, R) {
    const sr = S.sr, hop = Math.round(sr / 60), nf = Math.floor(L.length / hop);
    const rms = new Float32Array(nf), low = new Float32Array(nf), high = new Float32Array(nf);
    const aL = 1 - Math.exp((-TAU * 140) / sr), aH = 1 - Math.exp((-TAU * 3000) / sr);
    let lp = 0, lp2 = 0;
    for (let f = 0; f < nf; f++) {
      let s = 0, sl = 0, sh = 0;
      for (let i = f * hop, e = i + hop; i < e; i++) {
        const x = (L[i] + R[i]) * 0.5;
        lp += (x - lp) * aL; lp2 += (x - lp2) * aH;
        s += x * x; sl += lp * lp; const h = x - lp2; sh += h * h;
      }
      rms[f] = Math.sqrt(s / hop); low[f] = Math.sqrt(sl / hop); high[f] = Math.sqrt(sh / hop);
    }
    return { rms, low, high, fps: 60 };
  }

  async function renderAll(S, onProgress, dspSource) {
    const sr = S.sr, total = Math.ceil(S.dur * sr);
    let buffer = null, L, R;
    try {
      buffer = new AudioBuffer({ length: total, numberOfChannels: 2, sampleRate: sr });
      L = buffer.getChannelData(0); R = buffer.getChannelData(1);
    } catch (e) { L = new Float32Array(total); R = new Float32Array(total); }
    const H = new Float32Array(Math.ceil(total / 2) + 8);
    const t0 = performance.now();
    await synthesize(S, L, R, H, p => onProgress(p * 0.86), dspSource);
    const t1 = performance.now();
    onProgress(0.88);
    await new Promise(r => setTimeout(r, 0));
    await reverb(S, L, R, H);
    const t2 = performance.now();
    onProgress(0.96);
    await new Promise(r => setTimeout(r, 0));
    master(S, L, R);
    const env = analyze(S, L, R);
    onProgress(1);
    const ms = { synth: t1 - t0, hall: t2 - t1, master: performance.now() - t2 };
    return { buffer, L, R, env, ms };
  }

  class Player {
    constructor(res, sr) { this.res = res; this.sr = sr; this.ctx = null; this.src = null; this.offset = 0; this.playing = false; this.muted = false; }
    ensure() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      try { this.ctx = new AC({ sampleRate: this.sr, latencyHint: 'interactive' }); } catch (e) { this.ctx = new AC(); }
      this.gain = this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
      if (!this.res.buffer) {
        const b = this.ctx.createBuffer(2, this.res.L.length, this.sr);
        b.getChannelData(0).set(this.res.L); b.getChannelData(1).set(this.res.R);
        this.res.buffer = b;
      }
    }
    play(at) {
      this.ensure();
      if (at === undefined) at = this.offset;
      at = Math.max(0, Math.min(at, this.res.buffer.duration - 0.01));
      if (this.ctx.state !== 'running') this.ctx.resume();
      this.stopSrc();
      const s = this.ctx.createBufferSource();
      s.buffer = this.res.buffer;
      s.connect(this.gain);
      s.start(0, at);
      this.src = s;
      this.startCtx = this.ctx.currentTime - at;
      this.playing = true;
    }
    stopSrc() { if (this.src) { try { this.src.stop(); } catch (e) { /* already stopped */ } this.src.disconnect(); this.src = null; } }
    pause() { if (!this.playing) return; this.offset = this.time(); this.stopSrc(); this.playing = false; }
    seek(t) { if (this.playing) this.play(t); else this.offset = Math.max(0, t); }
    setMuted(m) { this.muted = m; if (this.gain) this.gain.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.03); }
    time() {
      if (!this.playing) return this.offset;
      const lat = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0) * 0.5;
      return Math.max(0, this.ctx.currentTime - this.startCtx - lat);
    }
  }

  return { makeIR, renderAll, master, analyze, Player, segments };
})();
