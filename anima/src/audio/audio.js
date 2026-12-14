// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · sound
//  Everything here is synthesised live with Web Audio, except the narrator.
//  · a cathedral reverb whose impulse response is grown from noise at start-up
//  · instruments: pads (detuned saws through moving filters), a formant choir,
//    FM bells, Karplus–Strong glass plucks, a singing lead with bends, a boom
//  · the intro score, written against the narration to the word
//  · living beds for each realm, a wind that follows your speed, and warps
//  · near the black hole the whole score slows and deepens with gravitational
//    redshift (the same factor that dims and reddens the light)
// ─────────────────────────────────────────────────────────────────────────────
import { NARRATION } from './narration.js';
import { scoreIntro, BEDS } from './score.js';

// music sits ~10 dB up from the instruments' nominal levels; the narrator ducks it under each line
const INTRO_GAIN = 3.3, BED_GAIN = 3.0;
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function midi(n) {
  if (typeof n === 'number') return n;
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(n);
  if (!m) throw new Error('bad note ' + n);
  return 12 * (+m[3] + 1) + NAMES[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
export const hz = (n) => 440 * Math.pow(2, (midi(n) - 69) / 12);

export class Sound {
  constructor() {
    this.ctx = null; this.ok = false; this.muted = false;
    this.voiceBuf = null; this.voiceErr = null;
    this.intro = null; this.bed = null; this.redshift = 1;
    this.live = new Set();         // sustained oscillators that follow the redshift
  }

  async init(voiceUrl, opts = {}) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC && !opts.ctx) return;
    const ctx = this.ctx = opts.ctx || new AC({ latencyHint: 'interactive' });
    const sr = ctx.sampleRate;
    // buses
    this.master = ctx.createGain(); this.master.gain.value = 0.92;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = 0.003; lim.release.value = 0.22;
    this.master.connect(lim); lim.connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(5.2, sr);
    this.revOut = ctx.createGain(); this.revOut.gain.value = 0.9;
    this.reverb.connect(this.revOut); this.revOut.connect(this.master);
    const bus = (send, to = this.master) => { const g = ctx.createGain(); g.connect(to); const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(this.reverb); g.send = s; return g; };
    this.duck = ctx.createGain(); this.duck.connect(this.master);
    this.music = bus(0.0, this.duck);
    this.introBus = bus(0.62, this.duck); this.introBus.gain.value = 0;
    this.bedBus = bus(0.55, this.duck); this.bedBus.gain.value = 0;
    this.sfx = bus(0.45, this.master); this.sfx.gain.value = 0.8;
    // narrator: clean, close and warm, with a little cathedral around it
    this.voice = ctx.createGain(); this.voice.gain.value = 1.05;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 72; hp.Q.value = 0.6;
    const pres = ctx.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 3200; pres.Q.value = 0.9; pres.gain.value = 1.6;
    const warm = ctx.createBiquadFilter(); warm.type = 'lowshelf'; warm.frequency.value = 180; warm.gain.value = 1.2;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -24; comp.ratio.value = 3; comp.attack.value = 0.008; comp.release.value = 0.2; comp.knee.value = 8;
    this.voiceIn = hp; hp.connect(warm); warm.connect(pres); pres.connect(comp); comp.connect(this.voice);
    this.voice.connect(this.master);
    const vs = ctx.createGain(); vs.gain.value = 0.17; this.voice.connect(vs); vs.connect(this.reverb);
    // shared sources
    this.noise = this._noise(4, sr);
    this.plucks = new Map();
    // flight: wind and hum, always running, silent until flying
    this._flightNodes();
    this.ok = true;
    // narrator (fetch while the gate is up)
    if (voiceUrl) {
      try {
        const r = await fetch(voiceUrl);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const ab = await r.arrayBuffer();
        this.voiceBuf = await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); });
      } catch (e) { this.voiceErr = e; console.warn('[sound] narrator unavailable:', e.message || e); }
    }
  }

  resume() { if (this.ctx && this.ctx.state !== 'running') return this.ctx.resume(); return Promise.resolve(); }
  get running() { return !!this.ctx && this.ctx.state === 'running'; }
  now() { return this.ctx ? this.ctx.currentTime : performance.now() / 1000; }
  setMuted(m) {
    this.muted = m; if (!this.ctx) return;
    const t = this.ctx.currentTime; this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(m ? 0 : 0.92, t, 0.08);
  }

  // ── impulse response: stereo noise, exponential decay, darker as it ages ──
  _impulse(seconds, sr) {
    const n = Math.floor(seconds * sr), buf = this.ctx.createBuffer(2, n, sr);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0, lp2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const env = Math.exp(-t * 6.9 / seconds) * (t < 0.012 ? t / 0.012 : 1);
        const k = 0.86 * Math.exp(-t * 0.55) + 0.04;         // air absorption: the tail darkens
        lp += (rnd() - lp) * k; lp2 += (lp - lp2) * (k * 0.9 + 0.08);
        // sparse early reflections
        const er = (i % 1931 === 0 && t < 0.09) ? rnd() * 1.6 : 0;
        d[i] = (lp2 * 1.6 + er) * env;
      }
    }
    return buf;
  }
  _noise(seconds, sr) {
    const n = Math.floor(seconds * sr), buf = this.ctx.createBuffer(2, n, sr);
    let seed = 777;
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; d[i] = seed / 0x3fffffff - 1; } }
    return buf;
  }
  // Karplus–Strong glass pluck, rendered once per pitch
  _pluck(m) {
    if (this.plucks.has(m)) return this.plucks.get(m);
    const sr = this.ctx.sampleRate, f = 440 * Math.pow(2, (m - 69) / 12), n = Math.floor(sr * 2.6);
    const buf = this.ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    const P = Math.max(2, Math.round(sr / f)), ring = new Float32Array(P);
    let s = m * 7919;
    for (let i = 0; i < P; i++) { s = (s * 16807) % 2147483647; ring[i] = (s / 2147483647) * 2 - 1; }
    let idx = 0, prev = 0;
    const damp = 0.4985 + Math.min(0.0012, f / 2e6);
    for (let i = 0; i < n; i++) {
      const cur = ring[idx];
      const nxt = (cur + ring[(idx + 1) % P]) * damp;
      ring[idx] = nxt; idx = (idx + 1) % P;
      // a touch of the pure partial for glassiness
      const sine = Math.sin(2 * Math.PI * f * i / sr) * Math.exp(-i / sr * 1.4) * 0.35;
      d[i] = (cur * 0.8 + sine) * (i < 40 ? i / 40 : 1);
      prev = cur;
    }
    this.plucks.set(m, buf);
    return buf;
  }

  // ── instruments ───────────────────────────────────────────────────────────
  _past(t) { return !(t >= this.ctx.currentTime - 0.02); }
  _nil() { return { env: null, oscs: [], filters: [], cutoff() {}, stop() {} }; }
  _end(node, t) { node.onended = () => { try { node.disconnect(); } catch (e) {} this.live.delete(node); }; node.stop(t); }
  _osc(type, f, t0, follow) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o._base = 0;
    if (follow) { this.live.add(o); if (this.redshift !== 1) o.detune.value = 1200 * Math.log2(this.redshift); }
    o.start(t0); return o;
  }
  // per-voice detune (chorus) that survives redshift changes
  _det(o, cents) { o._base += cents; o.detune.value = o._base + (this.live.has(o) ? 1200 * Math.log2(this.redshift) : 0); }

  // detuned saw pad through two moving low-pass filters, spread in stereo
  pad(notes, t0, t1, o = {}) {
    if (this._past(t0)) { if (this._past(t1)) return this._nil(); t0 = this.ctx.currentTime + 0.02; }
    const ctx = this.ctx, bus = o.bus || this.bedBus;
    const gain = o.gain ?? 0.05, attack = o.attack ?? 2.2, release = o.release ?? 3.5;
    const env = ctx.createGain(); env.gain.value = 0; env.connect(bus);
    const filters = [], oscs = [];
    for (let side = 0; side < 2; side++) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.cutoff ?? 1600; f.Q.value = o.q ?? 0.6;
      const p = ctx.createStereoPanner(); p.pan.value = (side ? 1 : -1) * (o.spread ?? 0.55);
      f.connect(p); p.connect(env); filters.push(f);
    }
    const n = notes.length, per = gain / Math.sqrt(n);
    notes.forEach((nm, i) => {
      const fr = hz(nm) * (o.pitch || 1);
      for (let k = 0; k < 2; k++) {
        const os = this._osc(o.type || 'sawtooth', fr, t0, true);
        this._det(os, (k ? 1 : -1) * (o.detune ?? 7) + (i * 1.7 % 3));
        const g = ctx.createGain(); g.gain.value = per * 0.5;
        os.connect(g); g.connect(filters[(i + k) % 2]);
        oscs.push(os); this._end(os, t1 + release + 0.2);
      }
    });
    if (o.sub) {
      const os = this._osc('sine', hz(notes[0]) * (o.pitch || 1) * 0.5, t0, true), g = ctx.createGain();
      g.gain.value = gain * 0.55; os.connect(g); g.connect(env); oscs.push(os); this._end(os, t1 + release + 0.2);
    }
    if (o.lfo !== 0) {
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = o.lfo ?? 0.07; lg.gain.value = (o.cutoff ?? 1600) * 0.28;
      l.connect(lg); filters.forEach((f) => lg.connect(f.frequency)); l.start(t0); this._end(l, t1 + release + 0.2);
    }
    const peak = gain;
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + attack);
    env.gain.setValueAtTime(peak, Math.max(t0 + attack, t1));
    env.gain.setTargetAtTime(0, Math.max(t0 + attack, t1), release / 4);
    if (o.cutoffTo) filters.forEach((f) => { f.frequency.setValueAtTime(o.cutoff ?? 1600, o.cutoffAt ?? t0); f.frequency.exponentialRampToValueAtTime(o.cutoffTo, (o.cutoffAt ?? t0) + (o.cutoffDur ?? (t1 - t0))); });
    return {
      env, filters, oscs,
      cutoff: (v, t, dur = 1) => filters.forEach((f) => { f.frequency.cancelScheduledValues(t); f.frequency.setTargetAtTime(v, t, dur / 3); }),
      stop: (t, r = release) => { env.gain.cancelScheduledValues(t); env.gain.setTargetAtTime(0, t, r / 4); oscs.forEach((x) => { try { x.stop(t + r + 0.3); } catch (e) {} }); },
    };
  }

  // formant choir: "aah" / "ooh" / "eeh"
  choir(notes, t0, t1, o = {}) {
    if (this._past(t0)) { if (this._past(t1)) return this._nil(); t0 = this.ctx.currentTime + 0.02; }
    const ctx = this.ctx, bus = o.bus || this.bedBus;
    const V = { a: [[800, 1], [1150, 0.5], [2900, 0.12]], o: [[450, 1], [800, 0.45], [2830, 0.06]], u: [[325, 1], [700, 0.25], [2530, 0.04]], e: [[400, 1], [1700, 0.3], [2600, 0.12]] }[o.vowel || 'a'];
    const gain = o.gain ?? 0.05, attack = o.attack ?? 2.5, release = o.release ?? 4;
    const env = ctx.createGain(); env.gain.value = 0; env.connect(bus);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.1; const lg = ctx.createGain(); lg.gain.value = 9; lfo.connect(lg); lfo.start(t0); this._end(lfo, t1 + release + 0.3);
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.23; const lg2 = ctx.createGain(); lg2.gain.value = 6; lfo2.connect(lg2); lfo2.start(t0); this._end(lfo2, t1 + release + 0.3);
    const oscs = [];
    const per = gain / Math.sqrt(notes.length);
    notes.forEach((nm, i) => {
      const p = ctx.createStereoPanner(); p.pan.value = ((i / Math.max(1, notes.length - 1)) * 2 - 1) * (o.spread ?? 0.6);
      const ng = ctx.createGain(); ng.gain.value = per; ng.connect(p); p.connect(env);
      const fr = hz(nm) * (o.pitch || 1);
      for (let k = 0; k < 2; k++) {
        const os = this._osc('sawtooth', fr, t0, true);
        this._det(os, (k ? 5 : -6) + i);
        lg.connect(os.detune); lg2.connect(os.detune);
        for (const [ff, a] of V) {
          const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = ff; bp.Q.value = ff / 90;
          const g = ctx.createGain(); g.gain.value = a * 0.9;
          os.connect(bp); bp.connect(g); g.connect(ng);
        }
        oscs.push(os); this._end(os, t1 + release + 0.3);
      }
    });
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(gain * 2.2, t0 + attack);
    env.gain.setValueAtTime(gain * 2.2, Math.max(t0 + attack, t1));
    env.gain.setTargetAtTime(0, Math.max(t0 + attack, t1), release / 4);
    return { env, oscs, stop: (t, r = release) => { env.gain.cancelScheduledValues(t); env.gain.setTargetAtTime(0, t, r / 4); oscs.forEach((x) => { try { x.stop(t + r + 0.3); } catch (e) {} }); } };
  }

  // FM bell (inharmonic, glassy); ratio 3.5 rings like struck crystal
  bell(note, t, o = {}) {
    if (this._past(t)) return;
    const ctx = this.ctx, bus = o.bus || this.bedBus, f = hz(note) * (o.pitch || this.redshift);
    const gain = o.gain ?? 0.04, decay = o.decay ?? 4.5;
    const car = this._osc('sine', f, t), mod = this._osc('sine', f * (o.ratio ?? 3.5), t), mg = ctx.createGain();
    mg.gain.setValueAtTime(f * (o.index ?? 2.0), t); mg.gain.exponentialRampToValueAtTime(f * 0.01, t + decay * 0.45);
    mod.connect(mg); mg.connect(car.frequency);
    const amp = ctx.createGain(); amp.gain.setValueAtTime(0.0001, t); amp.gain.exponentialRampToValueAtTime(gain, t + 0.005); amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    const p = ctx.createStereoPanner(); p.pan.value = o.pan ?? 0;
    car.connect(amp); amp.connect(p); p.connect(bus);
    const hi = this._osc('sine', f * 2.76, t), hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, t); hg.gain.exponentialRampToValueAtTime(gain * 0.3, t + 0.003); hg.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.3);
    hi.connect(hg); hg.connect(p);
    [car, mod, hi].forEach((x) => this._end(x, t + decay + 0.1));
  }

  pluck(note, t, o = {}) {
    if (this._past(t)) return;
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = this._pluck(midi(note)); src.playbackRate.value = o.pitch || this.redshift;
    const g = ctx.createGain(); g.gain.value = o.gain ?? 0.05;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.cutoff ?? 5200;
    const p = ctx.createStereoPanner(); p.pan.value = o.pan ?? 0;
    src.connect(lp); lp.connect(g); g.connect(p); p.connect(o.bus || this.bedBus);
    src.start(t); src.onended = () => { try { src.disconnect(); } catch (e) {} };
  }

  // a high pure tone that swells and fades, slightly beating against its twin
  glass(note, t0, dur, o = {}) {
    if (this._past(t0)) return;
    const ctx = this.ctx, bus = o.bus || this.bedBus, f = hz(note) * (o.pitch || 1);
    const env = ctx.createGain(); env.gain.value = 0;
    const p = ctx.createStereoPanner(); p.pan.value = o.pan ?? 0; env.connect(p); p.connect(bus);
    [0, o.beat ?? 0.35].forEach((d, i) => { const os = this._osc('sine', f + d, t0, true); const g = ctx.createGain(); g.gain.value = 0.5; os.connect(g); g.connect(env); this._end(os, t0 + dur + 0.2); });
    const g = o.gain ?? 0.02;
    env.gain.setValueAtTime(0.0001, t0); env.gain.linearRampToValueAtTime(g, t0 + dur * (o.rise ?? 0.4)); env.gain.linearRampToValueAtTime(0.0001, t0 + dur);
  }

  // the singing lead: a saw through a soft clipper and a vocal filter, with bends and vibrato
  lead(phrase, t0, o = {}) {
    if (this._past(t0)) return;
    // phrase: [[note, start, dur, bendTo?, bendAt?], ...] (start relative to t0)
    const ctx = this.ctx, bus = o.bus || this.bedBus;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 2.6) / Math.tanh(2.6); }
    shaper.curve = curve; shaper.oversample = '2x';
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = o.cutoff ?? 2600; bp.Q.value = 1.1;
    const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 1100; body.gain.value = 4; body.Q.value = 1.2;
    const env = ctx.createGain(); env.gain.value = 0;
    const p = ctx.createStereoPanner(); p.pan.value = o.pan ?? 0.12;
    const out = ctx.createGain(); out.gain.value = o.gain ?? 0.05;
    shaper.connect(bp); bp.connect(body); body.connect(env); env.connect(p); p.connect(out); out.connect(bus);
    const first = phrase[0], last = phrase[phrase.length - 1], tEnd = t0 + last[1] + last[2];
    const os = this._osc('sawtooth', hz(first[0]) * (o.pitch || this.redshift), t0 + first[1], false);
    const os2 = this._osc('square', hz(first[0]) * (o.pitch || this.redshift) * 0.5, t0 + first[1], false);
    const g2 = ctx.createGain(); g2.gain.value = 0.25; os2.connect(g2); g2.connect(shaper);
    const pre = ctx.createGain(); pre.gain.value = 0.9; os.connect(pre); pre.connect(shaper);
    const vib = ctx.createOscillator(); vib.frequency.value = 5.6; const vg = ctx.createGain(); vg.gain.value = 0;
    vib.connect(vg); vg.connect(os.detune); vg.connect(os2.detune); vib.start(t0);
    const k = o.pitch || this.redshift;
    for (const [nm, s, d, bendTo, bendAt] of phrase) {
      const ts = t0 + s, f = hz(nm) * k;
      os.frequency.setTargetAtTime(f, ts, 0.018); os2.frequency.setTargetAtTime(f * 0.5, ts, 0.018);
      env.gain.setTargetAtTime(1, ts, 0.012);
      vg.gain.setTargetAtTime(0, ts, 0.02);
      if (bendTo) {
        const tb = ts + (bendAt ?? d * 0.25), fb = hz(bendTo) * k;
        os.frequency.setTargetAtTime(fb, tb, 0.09); os2.frequency.setTargetAtTime(fb * 0.5, tb, 0.09);
      }
      vg.gain.setTargetAtTime(d > 0.6 ? 22 : 6, ts + Math.min(0.35, d * 0.4), 0.25);
      env.gain.setTargetAtTime(0.75, ts + d * 0.6, d * 0.3);
    }
    env.gain.setTargetAtTime(0, tEnd, o.release ?? 0.6);
    [os, os2, vib].forEach((x) => this._end(x, tEnd + 3));
  }

  // the first sound: a sub drop, a crack, and a wash of broadband fire
  boom(t, o = {}) {
    if (this._past(t)) return;
    const ctx = this.ctx, bus = o.bus || this.introBus, g0 = o.gain ?? 0.9;
    const sub = this._osc('sine', 92, t), sg = ctx.createGain();
    sub.frequency.setValueAtTime(92, t); sub.frequency.exponentialRampToValueAtTime(23, t + 3.4);
    sg.gain.setValueAtTime(0.0001, t); sg.gain.exponentialRampToValueAtTime(g0 * 0.75, t + 0.012); sg.gain.exponentialRampToValueAtTime(0.0001, t + 5.5);
    sub.connect(sg); sg.connect(this.master); this._end(sub, t + 5.6);
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(7000, t); lp.frequency.exponentialRampToValueAtTime(90, t + (o.wash ?? 6));
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(g0 * 0.16, t + 0.02); ng.gain.exponentialRampToValueAtTime(0.0001, t + (o.wash ?? 6) + 1);
    n.connect(lp); lp.connect(ng); ng.connect(bus); n.start(t); this._end(n, t + (o.wash ?? 6) + 1.2);
    const c = ctx.createBufferSource(); c.buffer = this.noise;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const cg = ctx.createGain(); cg.gain.setValueAtTime(g0 * 0.13, t); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    c.connect(hp); hp.connect(cg); cg.connect(bus); c.start(t); this._end(c, t + 0.2);
  }

  // rising breath: band-passed noise and a glissando, cut dead at the end
  riser(t0, t1, o = {}) {
    if (this._past(t0)) return;
    const ctx = this.ctx, bus = o.bus || this.introBus, g0 = o.gain ?? 0.1;
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(o.from ?? 260, t0); bp.frequency.exponentialRampToValueAtTime(o.to ?? 7000, t1);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(g0, t1 - 0.02);
    g.gain.setValueAtTime(g0, t1 - 0.02); g.gain.linearRampToValueAtTime(0.0001, t1 + (o.cut ?? 0.03));
    n.connect(bp); bp.connect(g); g.connect(bus); n.start(t0); this._end(n, t1 + 0.4);
    if (o.tone !== false) {
      const os = this._osc('sine', 180, t0), og = ctx.createGain();
      os.frequency.setValueAtTime(o.toneFrom ?? 180, t0); os.frequency.exponentialRampToValueAtTime(o.toneTo ?? 1440, t1);
      og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(g0 * 0.25, t1 - 0.02); og.gain.linearRampToValueAtTime(0.0001, t1 + (o.cut ?? 0.03));
      os.connect(og); og.connect(bus); this._end(os, t1 + 0.4);
    }
  }

  // cymbal-like swell (noise, high-passed), peaking at t1
  swell(t0, t1, o = {}) {
    if (this._past(t0)) return;
    const ctx = this.ctx, bus = o.bus || this.introBus, g0 = o.gain ?? 0.06;
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = o.hp ?? 3500;
    const pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 8000; pk.gain.value = 5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(g0, t1); g.gain.exponentialRampToValueAtTime(0.0001, t1 + (o.tail ?? 4));
    n.connect(hp); hp.connect(pk); pk.connect(g); g.connect(bus); n.start(t0); this._end(n, t1 + (o.tail ?? 4) + 0.2);
  }

  // a soft low drum (timpani-ish): pitched sine with a skin of noise
  drum(t, o = {}) {
    if (this._past(t)) return;
    const ctx = this.ctx, bus = o.bus || this.introBus, f = hz(o.note || 'D2');
    const os = this._osc('sine', f * 1.5, t), g = ctx.createGain();
    os.frequency.setValueAtTime(f * 1.5, t); os.frequency.exponentialRampToValueAtTime(f, t + 0.12);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.gain ?? 0.2, t + (o.attack ?? 0.01)); g.gain.exponentialRampToValueAtTime(0.0001, t + (o.decay ?? 2.2));
    os.connect(g); g.connect(bus); this._end(os, t + (o.decay ?? 2.2) + 0.1);
    const n = ctx.createBufferSource(); n.buffer = this.noise; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const ng = ctx.createGain(); ng.gain.setValueAtTime((o.gain ?? 0.2) * 0.4, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    n.connect(lp); lp.connect(ng); ng.connect(bus); n.start(t); this._end(n, t + 0.4);
  }

  // ── flight sound: wind that follows speed, a quiet hum, boost breath ──────
  _flightNodes() {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 500; this.windF.Q.value = 0.55;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    n.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.duck); n.start();
    const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 55;
    const hum2 = ctx.createOscillator(); hum2.type = 'triangle'; hum2.frequency.value = 110.4;
    this.humG = ctx.createGain(); this.humG.gain.value = 0;
    const hl = ctx.createBiquadFilter(); hl.type = 'lowpass'; hl.frequency.value = 380;
    hum.connect(hl); hum2.connect(hl); hl.connect(this.humG); this.humG.connect(this.duck);
    hum.start(); hum2.start(); this.hum = [hum, hum2];
    this._boostPrev = 0;
  }
  setFlight({ speed01 = 0, boost = 0, active = false, redshift = 1 }) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const a = active ? 1 : 0;
    this.windG.gain.setTargetAtTime(a * (0.018 + 0.05 * Math.min(2, speed01) * (0.4 + boost)), t, 0.25);
    this.windF.frequency.setTargetAtTime(350 + 900 * speed01 + 1800 * boost, t, 0.3);
    this.humG.gain.setTargetAtTime(a * (0.012 + 0.012 * boost), t, 0.3);
    this.hum[0].frequency.setTargetAtTime(55 * (1 + 0.12 * boost) * redshift, t, 0.4);
    this.hum[1].frequency.setTargetAtTime(110.4 * (1 + 0.12 * boost) * redshift, t, 0.4);
    if (boost > 0.6 && this._boostPrev <= 0.6) this.riser(t, t + 0.9, { bus: this.sfx, gain: 0.035, from: 400, to: 3000, tone: false, cut: 0.6 });
    this._boostPrev = boost;
    this.setRedshift(redshift);
  }
  // gravitational redshift: every sustained voice slides down together
  setRedshift(g) {
    if (Math.abs(g - this.redshift) < 0.002) return;
    this.redshift = g;
    const t = this.ctx.currentTime, c = 1200 * Math.log2(g);
    for (const o of this.live) { try { o.detune.setTargetAtTime((o._base || 0) + c, t, 0.4); } catch (e) {} }
  }

  // ── narration ─────────────────────────────────────────────────────────────
  _speak(line, when, offsetIn = 0) {
    if (!this.voiceBuf) return null;
    const src = this.ctx.createBufferSource(); src.buffer = this.voiceBuf;
    const g = this.ctx.createGain(); g.gain.value = 1;
    src.connect(g); g.connect(this.voiceIn);
    const dur = line.fileEnd - line.fileStart - offsetIn;
    if (dur <= 0.05) return null;
    src.start(when, line.fileStart + offsetIn, dur + 0.05);
    // a soft release so no tail is cut
    g.gain.setValueAtTime(1, when + Math.max(0, dur - 0.12)); g.gain.linearRampToValueAtTime(0, when + dur + 0.04);
    return src;
  }

  // ── the intro: narration + score, from intro time `from`; returns the clock ─
  startIntro(from = 0) {
    if (!this.ok) return null;
    const ctx = this.ctx, now = ctx.currentTime + 0.06;
    const t0 = now - from;                                // ctx time of intro t = 0
    const nodes = [];
    for (const L of NARRATION) {
      const end = L.cue + (L.fileEnd - L.fileStart);
      if (end <= from) continue;
      const start = Math.max(L.cue, from);
      const s = this._speak(L, t0 + start, start - L.cue);
      if (s) nodes.push(s);
      // duck the music under the voice
      this.duck.gain.setTargetAtTime(0.42, t0 + start - 0.2, 0.12);
      this.duck.gain.setTargetAtTime(1.0, t0 + end + 0.3, 0.5);
    }
    this.introBus.gain.cancelScheduledValues(now);
    this.introBus.gain.setValueAtTime(0.0001, now);
    this.introBus.gain.linearRampToValueAtTime(INTRO_GAIN, now + 0.5);
    scoreIntro(this, t0, from);
    this.intro = { t0, nodes };
    return { t0 };
  }
  stopIntro(fade = 0.8) {
    if (!this.intro) return;
    const t = this.ctx.currentTime;
    this.intro.nodes.forEach((s) => { try { s.stop(t + 0.05); } catch (e) {} });
    this.introBus.gain.cancelScheduledValues(t);
    this.introBus.gain.setTargetAtTime(0, t, fade / 4);
    this.duck.gain.cancelScheduledValues(t); this.duck.gain.setTargetAtTime(1, t, 0.2);
    this.intro = null;
  }
  introTime() { return this.intro ? this.ctx.currentTime - this.intro.t0 : null; }

  // ── realm beds ────────────────────────────────────────────────────────────
  setBed(id, { fadeIn = 4 } = {}) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    if (this.bed && this.bed.id === id) return;
    if (this.bed) this.bed.voices.forEach((v) => v.stop && v.stop(t, 3));
    const def = BEDS[id] || BEDS.galaxy;
    this.bed = { id, def, next: t + 0.2, chord: 0, nextNote: t + 1.5, nextLead: t + 25 + Math.random() * 20, voices: [] };
    this.bedBus.gain.cancelScheduledValues(t);
    this.bedBus.gain.setTargetAtTime(BED_GAIN, t, fadeIn / 3);
  }
  bedOff(fade = 2) { if (!this.ok) return; const t = this.ctx.currentTime; this.bedBus.gain.setTargetAtTime(0, t, fade / 3); }
  // call every frame: schedules the bed a little ahead of the clock
  tick(flight) {
    if (!this.ok || !this.bed || !this.running) return;
    const t = this.ctx.currentTime, B = this.bed, D = B.def;
    const speed = flight ? flight.speed01 : 1;
    if (t + 0.4 >= B.next) {
      const ch = D.chords[B.chord % D.chords.length];
      const start = Math.max(B.next, t + 0.05), dur = D.bar;
      B.voices = B.voices.filter((v) => v.until > t);
      if (D.pad) B.voices.push({ ...this.pad(ch, start, start + dur, D.pad), until: start + dur + 6 });
      if (D.choir) B.voices.push({ ...this.choir(D.choirNotes ? D.choirNotes[B.chord % D.choirNotes.length] : ch.slice(-3), start + 0.5, start + dur, D.choir), until: start + dur + 6 });
      if (D.drone && B.chord % D.chords.length === 0) B.voices.push({ ...this.pad(D.drone, start, start + dur * D.chords.length, { gain: 0.03, attack: 6, release: 8, cutoff: 500, type: 'triangle', lfo: 0.03 }), until: start + dur * D.chords.length + 9 });
      B.chord++; B.next = start + dur;
    }
    // sparse notes: plucks, bells, glass
    if (t + 0.3 >= B.nextNote && D.notes) {
      const pick = D.notes[Math.floor(Math.random() * D.notes.length)];
      const when = Math.max(B.nextNote, t + 0.02), pan = (Math.random() * 2 - 1) * 0.7;
      const kind = D.noteKind || 'pluck';
      if (kind === 'pluck') this.pluck(pick, when, { gain: 0.035 + 0.02 * Math.random(), pan });
      else if (kind === 'bell') this.bell(pick, when, { gain: 0.016 + 0.012 * Math.random(), pan, decay: 5 });
      else this.glass(pick, when, 3 + Math.random() * 3, { gain: 0.012, pan });
      if (D.echo && Math.random() < 0.5) this.pluck(pick, when + D.echo, { gain: 0.015, pan: -pan });
      const base = D.noteEvery || 1.6;
      B.nextNote = when + base * (0.5 + Math.random()) / Math.max(0.6, Math.min(1.6, speed));
    }
    // a rare soaring phrase
    if (D.leads && t + 0.3 >= B.nextLead) {
      const ph = D.leads[Math.floor(Math.random() * D.leads.length)];
      this.lead(ph, Math.max(B.nextLead, t + 0.05), { gain: 0.032, pan: (Math.random() - 0.5) * 0.5 });
      B.nextLead = t + 50 + Math.random() * 40;
    }
  }

  // ── travel ────────────────────────────────────────────────────────────────
  warp(dur = 1.2) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.riser(t, t + dur, { bus: this.sfx, gain: 0.09, from: 200, to: 6000, toneFrom: 110, toneTo: 880, cut: 0.25 });
    this.swell(t + 0.2, t + dur, { bus: this.sfx, gain: 0.05, tail: 2.5 });
  }
  arrive() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.boom(t, { bus: this.sfx, gain: 0.32, wash: 3 });
    ['D5', 'A5', 'E6', 'F#6'].forEach((n, i) => this.bell(n, t + 0.05 + i * 0.09, { bus: this.sfx, gain: 0.02, decay: 5, pan: (i - 1.5) * 0.4 }));
  }
  chime(i = 0) {
    if (!this.ok || !this.running) return;
    const t = this.ctx.currentTime, n = ['A5', 'D6', 'E6', 'F#6', 'B5'][i % 5];
    this.bell(n, t, { bus: this.sfx, gain: 0.012, decay: 3.5, pan: 0.3 });
  }
  tick_ui() {
    if (!this.ok || !this.running) return;
    const t = this.ctx.currentTime, o = this._osc('sine', 2400, t), g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.012, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(g); g.connect(this.master); this._end(o, t + 0.1);
  }
}
