// ─────────────────────────────────────────────────────────────────────────────
//  EMPYREAN · the score
//  120 BPM · one beat = 0.5 s · one bar = 2 s
//  D Dorian → D minor → D major (tierce de Picardie)
//  A compressed Mass: Lux aeterna (chant) → Sanctus → Hosanna → Amen
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const TAU = Math.PI * 2;
const NOTE_BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function N(name) {
  if (typeof name === 'number') return name;
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  return 12 * (parseInt(m[3], 10) + 1) + NOTE_BASE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}
function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// vowel indices for the formant banks
const V = { m: 0, u: 1, o: 2, a: 3, e: 4, i: 5 };

const SCORE_SECTIONS = {
  void: 0, nave: 40, pulse: 80, ascent: 112, silence: 144, drop1: 146, drop2: 178, amen: 210, end: 256,
};

function buildScore() {
  const S = {
    sr: 44100, dur: 263,
    choir: [], cons: [], organ: [], bells: [], glass: [],
    kicks: [], snares: [], claps: [], hats: [], heart: [],
    bass: [], saw: [], lead: [], arp: [], fx: [],
    vowels: { S: [], A: [], T: [], B: [], X: [] },
    tracks: {}, sync: {},
  };
  const bt = (bar, beat = 0) => bar * 2 + beat * 0.5;

  const ch = (sec, t, d, note, v, o = {}) => {
    S.choir.push(Object.assign({ sec, t, d, m: N(note), v, atk: 0.35, rel: 0.9, vib: 1 }, o));
  };
  const og = (t, d, note, v, stop = 'principal', o = {}) => {
    S.organ.push(Object.assign({ t, d, m: N(note), v, stop }, o));
  };
  const vow = (secs, t, v, tr = 0.06) => { for (const s of secs) S.vowels[s].push([t, v, tr]); };
  const bell = (t, note, v, size = 1) => S.bells.push({ t, m: N(note), v, size });

  // initial vowels
  vow(['B', 'T'], 0, V.u); vow(['A', 'S'], 0, V.o); vow(['X'], 0, V.a);

  // ═══ I · LUX IN TENEBRIS ─ void & dawn (0 – 40) ═══════════════════════════
  S.fx.push({ type: 'room', t: 0, d: 44, v: 1 });
  for (let t = 1.5; t < 37; t += 1.0) {
    const grow = Math.min(1, (t - 1.5) / 10);
    const fade = t > 26 ? Math.max(0.15, (37 - t) / 11) : 1;
    S.heart.push({ t, v: (0.35 + 0.65 * grow) * fade });
  }
  [4, 12, 20, 28].forEach((t, i) => bell(t, 'D3', 0.5 + 0.08 * i, 1));
  og(8, 33, 'D1', 0.0, 'pedal', { v1: 0.5, atk: 3 });
  og(8, 33, 'D2', 0.0, 'pedal', { v1: 0.32, atk: 3 });
  ch('B', 16, 24.6, 'D3', 0.0, { v1: 0.5, atk: 3, rel: 0.5, vib: 0.6 });
  ch('T', 16, 24.6, 'A3', 0.0, { v1: 0.45, atk: 3, rel: 0.5, vib: 0.6 });
  ch('A', 24, 16.6, 'D4', 0.0, { v1: 0.4, atk: 2, rel: 0.5, vib: 0.7 });
  ch('A', 32, 8.6, 'F4', 0.0, { v1: 0.36, atk: 1.5, rel: 0.5 });
  ch('S', 32, 4.3, 'A4', 0.0, { v1: 0.3, atk: 1.5, rel: 0.6 });
  ch('S', 36, 4.6, 'D5', 0.12, { v1: 0.5, atk: 0.8, rel: 0.5 });
  vow(['B', 'T'], 24, V.u); vow(['B', 'T'], 31, V.o, 6); vow(['B', 'T'], 38.5, V.a, 1.4);
  vow(['A', 'S'], 30, V.o, 3); vow(['A', 'S'], 38.5, V.a, 1.4);
  S.glass.push({ t: 20, d: 21, m: N('D6'), v: 0.07 });
  S.glass.push({ t: 26, d: 15, m: N('A6'), v: 0.045 });
  S.fx.push({ type: 'reverse', t: 37.2, d: 2.8, v: 0.4 });

  // ═══ title · Dm(add9) with an E–F cluster ═════════════════════════════════
  ['D2', 'D3', 'A3', 'D4', 'E4', 'F4', 'A4', 'D5'].forEach(n => og(40, 8.2, n, 0.66, 'plenum', { v1: 0.3 }));
  og(40, 8.2, 'D1', 0.8, 'pedal', { v1: 0.45 });
  ch('B', 40, 8, 'D3', 0.8, { v1: 0.35, atk: 0.2 });
  ch('B', 40, 8, 'A2', 0.55, { v1: 0.25, atk: 0.2 });
  ch('T', 40, 8, 'A3', 0.75, { v1: 0.3, atk: 0.2 });
  ch('A', 40, 8, 'E4', 0.55, { v1: 0.25, atk: 0.25 });
  ch('A', 40, 8, 'F4', 0.6, { v1: 0.28, atk: 0.25 });
  ch('S', 40, 8, 'A4', 0.55, { v1: 0.26, atk: 0.25 });
  ch('S', 40, 8, 'D5', 0.75, { v1: 0.32, atk: 0.25 });
  vow(['B', 'T', 'A', 'S'], 40, V.a);
  bell(40, 'D3', 0.95, 1); bell(40.03, 'A3', 0.55, 0.75);
  S.fx.push({ type: 'boom', t: 40, v: 0.9 });
  S.fx.push({ type: 'crash', t: 40, v: 0.28 });

  // ═══ II · NAVIS ─ "Lux aeterna luceat eis, Domine, cum sanctis tuis in aeternum" ══
  const chant = [
    ['D4', 2, 'u'], ['F4', 1, 'e'], ['G4', 1, 'e'],
    ['A4', 4, 'a'],
    ['A4', 1, 'u'], ['G4', 1, 'e'], ['A4', 1, 'a'], ['C5', 1, null],
    ['B4', 2, 'e'], ['A4', 2, 'i'],
    ['G4', 2, 'o'], ['A4', 1, 'i'], ['B4', 1, null],
    ['D5', 2, 'e'], ['C5', 1, null], ['B4', 1, null],
    ['A4', 4, null],
    ['A4', 1, 'u'], ['G4', 1, null], ['F4', 1, 'a'], ['E4', 1, null],
    ['F4', 2, 'i'], ['A4', 2, null],
    ['C5', 3, 'u'], ['A4', 1, null],
    ['G4', 2, 'i'], ['E4', 1, null], ['G4', 1, null],
    ['C5', 4, null],
    ['B4', 2, 'i'], ['D5', 2, 'e'],
    ['C5', 1, 'e'], ['B4', 1, null], ['A4', 1, null], ['G4', 1, null],
    ['D5', 2, 'u'], ['C5', 1, null], ['B4', 1, null],
    ['A4', 4, null],
  ];
  // phrase helper: legato voice following a list of [note, beats, vowel]
  const phrase = (sec, t0, notes, transpose, v, o = {}) => {
    const pitches = []; const artic = []; let tt = 0;
    for (const [n, beats, syl] of notes) {
      pitches.push([tt, N(n) + transpose]);
      if (syl) artic.push(tt);
      tt += beats * 0.5;
    }
    S.choir.push(Object.assign({ sec, t: t0, d: tt, m: pitches[0][1], pitches, artic, v, atk: 0.12, rel: 1.4, vib: 0.8, glide: 0.07 }, o));
    return tt;
  };
  const chantVowels = (secs, t0, notes) => {
    let tt = 0;
    for (const [, beats, syl] of notes) { if (syl) vow(secs, t0 + tt, V[syl]); tt += beats * 0.5; }
  };
  phrase('T', 48, chant, -12, 0.62);
  phrase('B', 48, chant, -12, 0.5);
  phrase('B', 48, chant, -24, 0.16, { vib: 0.4 });
  chantVowels(['T', 'B'], 48, chant);
  // altos join for the second phrase at written pitch
  phrase('A', 64, chant.slice(21), 0, 0.36, { atk: 0.4 });
  chantVowels(['A'], 64, chant.slice(21));
  vow(['A'], 47.9, V.u);
  // alto pad before they join the chant
  [['F4', 48], ['E4', 52], ['D4', 56], ['F4', 60]].forEach(([n, t]) => ch('A', t, 4.1, n, 0.17, { atk: 0.9, rel: 0.8, vib: 0.5 }));
  // soprano descant (one legato line)
  const descant = [['E5', 8], ['D5', 8], ['F5', 8], ['A5', 8], ['G5', 8], ['D5', 4], ['G5', 4], ['E5', 8]];
  phrase('S', 52, descant.map(([n, b]) => [n, b, null]), 0, 0.34, { atk: 1.6, rel: 1.6, vib: 1.1, glide: 0.18 });
  vow(['S'], 47.9, V.a); vow(['S'], 70, V.o, 2); vow(['S'], 76, V.a, 1.5);
  // organ (soft foundation) & pedal
  const naveChords = [
    [48, 'D2', ['D3', 'F3', 'A3']], [52, 'C2', ['C3', 'E3', 'G3']], [56, 'G1', ['B2', 'D3', 'G3']],
    [60, 'D2', ['D3', 'F3', 'A3']], [64, 'F1', ['C3', 'F3', 'A3']], [68, 'C2', ['C3', 'E3', 'G3']],
    [72, 'G1', ['B2', 'D3', 'G3']],
  ];
  for (const [t, ped, notes] of naveChords) {
    og(t, 4.02, ped, 0.34, 'pedal');
    notes.forEach(n => og(t, 4.02, n, 0.3, 'principal'));
  }
  og(76, 4.0, 'A1', 0.36, 'pedal');
  ['A2', 'D3', 'E3'].forEach(n => og(76, 2.02, n, 0.3, 'principal'));
  ['A2', 'C#3', 'E3'].forEach(n => og(78, 2.0, n, 0.32, 'principal'));
  bell(64, 'D3', 0.32, 1);
  for (let i = 0; i < 4; i++) S.heart.push({ t: 76 + i, v: 0.25 + 0.15 * i });

  // ═══ III · PULSUS ─ the club, heard through stone (80 – 112) ══════════════
  const prog = ['Dm', 'Bb', 'F', 'C'];
  const arpChords = {
    Dm: ['D4', 'F4', 'A4', 'D5', 'F5', 'A5'], Bb: ['D4', 'F4', 'Bb4', 'D5', 'F5', 'Bb5'],
    F: ['C4', 'F4', 'A4', 'C5', 'F5', 'A5'], C: ['C4', 'E4', 'G4', 'C5', 'E5', 'G5'],
    Gm: ['D4', 'G4', 'Bb4', 'D5', 'G5', 'Bb5'], A: ['C#4', 'E4', 'A4', 'C#5', 'E5', 'A5'],
  };
  const pat = [0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 4, 3, 2, 1];
  for (let k = 0; k < 64; k++) S.kicks.push({ t: 80 + k * 0.5, v: 0.75 + 0.25 * (k / 64), kind: 'muffled' });
  S.tracks.kickLP = [[80, 130], [96, 300], [104, 650], [110, 1500], [112, 2500]];
  for (let bar = 44; bar < 56; bar++) {
    const chord = arpChords[prog[bar % 4]];
    for (let s = 0; s < 16; s++) {
      const t = bt(bar) + s * 0.125;
      const v = (0.16 + 0.3 * ((bar - 44) / 12)) * (s % 4 === 0 ? 1.0 : 0.78);
      S.arp.push({ t, d: 0.1, m: N(chord[pat[s]]), v, kind: 'organ' });
    }
  }
  const padChords = {
    Dm: { B: 'D3', T: 'A3', A: 'F4' }, Bb: { B: 'Bb2', T: 'F3', A: 'D4' },
    F: { B: 'C3', T: 'A3', A: 'F4' }, C: { B: 'C3', T: 'G3', A: 'E4' },
  };
  const roots = { Dm: 'D2', Bb: 'Bb1', F: 'F1', C: 'C2', Gm: 'G1', A: 'A1' };
  for (let bar = 40; bar < 56; bar++) {
    const c = prog[bar % 4];
    for (const sec of ['B', 'T', 'A']) ch(sec, bt(bar), 2.04, padChords[c][sec], 0.16 + 0.12 * ((bar - 40) / 16), { atk: 0.5, rel: 0.5, vib: 0.6 });
    og(bt(bar), 2.0, roots[c], 0.36, 'pedal');
  }
  vow(['B', 'T', 'A'], 80, V.u, 0.5); vow(['B', 'T', 'A'], 96, V.o, 4); vow(['B', 'T', 'A'], 107, V.a, 3);
  const bassRoot = { Dm: 'D2', Bb: 'Bb1', F: 'F2', C: 'C2', Gm: 'G1', A: 'A1' };
  for (let bar = 48; bar < 56; bar++) S.bass.push({ t: bt(bar), d: 2.0, m: N(bassRoot[prog[bar % 4]]), v: 0.42, duck: 0.35 });
  for (let bar = 48; bar < 56; bar++) {
    const g = 0.5 + 0.5 * (bar - 48) / 8;
    for (let s = 0; s < 16; s++) S.hats.push({ t: bt(bar) + s * 0.125, v: (s % 2 ? 0.2 : 0.1) * g, open: false });
  }
  for (let bar = 52; bar < 56; bar++) for (let b = 0; b < 4; b++) S.hats.push({ t: bt(bar, b) + 0.25, v: 0.22, open: true });
  bell(80, 'D3', 0.55, 1); bell(96, 'A3', 0.42, 0.8);
  S.fx.push({ type: 'riser', t: 104, d: 8, v: 0.3 });
  for (let i = 0; i < 8; i++) S.snares.push({ t: 111 + i * 0.125, v: 0.22 + 0.08 * i, p: 0.1 });
  S.fx.push({ type: 'whoosh', t: 110.8, d: 1.2, v: 0.5 });

  // ═══ IV · ASCENSIO ─ the endless tower (112 – 144) ════════════════════════
  for (let k = 0; k < 48; k++) S.kicks.push({ t: 112 + k * 0.5, v: 0.62 + 0.38 * (k / 48), kind: 'club' });
  for (let bar = 56; bar < 68; bar++) for (const b of [1, 3]) S.claps.push({ t: bt(bar, b), v: 0.4 + 0.25 * ((bar - 56) / 12) });
  const subdiv = bar => (bar < 60 ? 1 : bar < 64 ? 2 : bar < 68 ? 4 : bar < 71 ? 8 : 16);
  S.sync.rings = [];
  for (let bar = 56; bar < 72; bar++) {
    const n = subdiv(bar);
    for (let b = 0; b < 4; b++) for (let s = 0; s < n; s++) {
      const t = bt(bar, b) + (s * 0.5) / n;
      const p = (t - 112) / 32;
      S.snares.push({ t, v: (0.16 + 0.62 * p * p) * (n >= 8 ? 0.8 : 1), p });
      S.sync.rings.push(t);
    }
  }
  const asc = [
    [112, 8, { S: 'G4', A: 'D4', T: 'Bb3', B: 'G2' }, ['G3', 'Bb3', 'D4', 'G4'], 'G1', 'Gm'],
    [120, 8, { S: 'Bb4', A: 'F4', T: 'D4', B: 'Bb2' }, ['F3', 'Bb3', 'D4', 'F4'], 'Bb1', 'Bb'],
    [128, 8, { S: 'C5', A: 'G4', T: 'E4', B: 'C3' }, ['G3', 'C4', 'E4', 'G4'], 'C2', 'C'],
    [136, 4, { S: 'D5', A: 'A4', T: 'E4', B: 'A2' }, ['A3', 'D4', 'E4', 'A4'], 'A1', 'A'],
    [140, 3.97, { S: 'C#5', A: 'A4', T: 'E4', B: 'A2' }, ['A3', 'C#4', 'E4', 'A4'], 'A1', 'A'],
  ];
  for (const [t, d, cv, saw, ped, name] of asc) {
    const last = t === 140;
    const p = (t - 112) / 32;
    for (const sec of ['S', 'A', 'T', 'B']) ch(sec, t, d, cv[sec], 0.32 + 0.4 * p, { v1: 0.36 + 0.45 * (p + d / 32), atk: 0.3, rel: last ? 0.03 : 0.4 });
    for (const n of saw) S.saw.push({ t, d, m: N(n), v: 0.24 + 0.12 * p, atk: 0.05, rel: last ? 0.03 : 0.25 });
    og(t, d, ped, 0.5, 'pedal', { rel: last ? 0.03 : 0.15 });
    saw.forEach(n => og(t, d, n, 0.32 + 0.25 * p, 'plenum', { rel: last ? 0.03 : 0.15 }));
    S.bass.push({ t, d, m: N(bassRoot[name]), v: 0.4 + 0.14 * p, duck: 0.6, rel: last ? 0.03 : 0.1 });
  }
  vow(['S', 'A', 'T', 'B'], 112, V.a);
  for (let bar = 56; bar < 68; bar++) {
    const chord = arpChords[bar < 60 ? 'Gm' : bar < 64 ? 'Bb' : 'C'];
    const pa = (bar - 56) / 12, ga = 0.55 + 0.45 * pa;
    for (let s = 0; s < 16; s++) S.arp.push({ t: bt(bar) + s * 0.125, d: 0.1, m: N(chord[pat[s]]) + (bar >= 64 ? 12 : 0), v: (0.26 + 0.16 * pa) * (s % 4 === 0 ? 1 : 0.75), kind: 'organ' });
    for (let s = 0; s < 16; s++) S.hats.push({ t: bt(bar) + s * 0.125, v: [0.26, 0.1, 0.18, 0.1][s % 4] * ga, open: false });
    for (let b = 0; b < 4; b++) S.hats.push({ t: bt(bar, b) + 0.25, v: 0.26 * ga, open: true });
  }
  S.tracks.sawCut = [[0, 1200], [112, 320], [128, 1300], [138, 3800], [143.9, 9000], [146, 6200], [178, 7600], [210, 5000], [222, 1500]];
  S.fx.push({ type: 'shepard', t: 112, d: 32, v: 0.16 });
  S.fx.push({ type: 'riser', t: 128, d: 16, v: 0.44 });
  S.fx.push({ type: 'risesaw', t: 136, d: 8, m0: N('A3'), m1: N('A5'), v: 0.16 });
  bell(112, 'D3', 0.7, 1); bell(128, 'A3', 0.5, 0.8);

  // ═══ silence · the choir breathes in (144 – 146) ══════════════════════════
  S.tracks.gate = [[143.985, 1], [144.0, 0], [144.52, 0], [144.53, 1]];
  S.tracks.hall = [[0, 1], [143.99, 1], [144.0, 0], [144.5, 0], [144.9, 1]];
  S.fx.push({ type: 'breath', t: 144.55, d: 0.95, v: 0.55 });
  S.fx.push({ type: 'reverse', t: 145.0, d: 1.0, v: 0.55 });
  ['D4', 'F4', 'A4', 'D5', 'A3'].forEach(n => S.choir.push({ sec: 'X', t: 145.0, d: 1.0, m: N(n), v: 0.42, atk: 0.0, rel: 0.012, vib: 0.3, env: 'rev' }));

  // ═══ V · PRIMUM MOBILE ─ the drop (146 – 178) ═════════════════════════════
  // ═══ VI · ROSA CANDIDA ─ (178 – 210) ═══════════════════════════════════════
  const choirV = {
    Dm: { S: 'D5', A: 'A4', T: 'F4', B: 'D3' }, Bb: { S: 'D5', A: 'Bb4', T: 'F4', B: 'Bb2' },
    F: { S: 'C5', A: 'A4', T: 'F4', B: 'F2' }, C: { S: 'C5', A: 'G4', T: 'E4', B: 'C3' },
    Gm: { S: 'D5', A: 'Bb4', T: 'G4', B: 'G2' }, A: { S: 'C#5', A: 'A4', T: 'E4', B: 'A2' },
  };
  const sawV = {
    Dm: ['D3', 'A3', 'D4', 'F4', 'A4'], Bb: ['Bb2', 'F3', 'Bb3', 'D4', 'F4'],
    F: ['F2', 'C3', 'F3', 'A3', 'C4'], C: ['C3', 'G3', 'C4', 'E4', 'G4'],
    Gm: ['G2', 'D3', 'G3', 'Bb3', 'D4'], A: ['A2', 'E3', 'A3', 'C#4', 'E4'],
  };
  const drop1 = ['Dm', 'Dm', 'Bb', 'Bb', 'F', 'F', 'C', 'C'];
  const drop2 = ['Dm', 'Dm', 'Bb', 'Bb', 'F', 'F', 'C', 'C', 'Dm', 'Dm', 'Bb', 'Bb', 'Gm', 'Gm', 'A', 'A'];
  const chordAtBar = bar => (bar < 89 ? drop1[(bar - 73) % 8] : drop2[bar - 89]);
  S.sync.chords = [];
  // drums
  for (let bar = 73; bar < 105; bar++) {
    for (let b = 0; b < 4; b++) {
      const t = bt(bar, b);
      if (!(bar === 104 && b >= 2)) S.kicks.push({ t, v: 1.0, kind: '808' });
    }
    for (const b of [1, 3]) S.claps.push({ t: bt(bar, b), v: 0.72 });
    for (let s = 0; s < 16; s++) {
      const t = bt(bar) + s * 0.125;
      if (s % 4 === 2) S.hats.push({ t, v: 0.36, open: true });
      else S.hats.push({ t, v: [0.3, 0.12, 0, 0.18][s % 4], open: false });
    }
  }
  for (let i = 0; i < 8; i++) S.snares.push({ t: 177 + i * 0.125, v: 0.25 + 0.07 * i, p: 0.6 });
  for (let i = 0; i < 16; i++) S.snares.push({ t: 208 + i * 0.125, v: 0.25 + 0.05 * i, p: 0.6 + i * 0.02 });
  S.fx.push({ type: 'riser', t: 202, d: 8, v: 0.45 });
  S.fx.push({ type: 'reverse', t: 208.5, d: 1.5, v: 0.5 });
  // harmony, 2 bars per chord
  for (let bar = 73; bar < 105; bar += 2) {
    const c = chordAtBar(bar); const t = bt(bar); const d = 4.0;
    S.sync.chords.push({ t, c });
    const chopBar = bar === 73 || bar === 81;
    const hosBar = bar === 89 || bar === 97;
    const inDrop2 = bar >= 89;
    for (const sec of ['S', 'A', 'T', 'B']) {
      if (chopBar && bar === 73) continue; // the triple Sanctus owns bars 73–74
      if (chopBar) continue;
      if (inDrop2 && sec === 'S') continue; // sopranos sing the melody
      const tt = hosBar ? t + 3.0 : t; const dd = hosBar ? 1.02 : 4.02;
      ch(sec, tt, dd, choirV[c][sec], 0.48, { atk: hosBar ? 0.25 : 0.12, rel: 0.5, duck: 0.35, vib: 0.7 });
    }
    for (const n of sawV[c]) S.saw.push({ t, d: 4.0, m: N(n), v: 0.3, atk: 0.01, rel: 0.12, duck: 0.62 });
    sawV[c].slice(1).forEach(n => og(t, 4.0, n, 0.3, 'plenum', { duck: 0.3 }));
    og(t, 4.0, roots[c], 0.42, 'pedal', { duck: 0.3 });
    S.bass.push({ t, d: 4.0, m: N(bassRoot[c]), v: 0.78, duck: 0.72 });
    if (bar % 4 === 1) bell(t, bar % 8 === 1 ? 'D3' : 'A3', bar % 8 === 1 ? 0.75 : 0.45, bar % 8 === 1 ? 1 : 0.8);
  }
  // mid-bass bounce (offbeat 8ths) for small speakers
  for (let bar = 73; bar < 105; bar++) {
    const c = chordAtBar(bar);
    for (let b = 0; b < 4; b++) {
      if (bar === 104 && b >= 2) continue;
      S.bass.push({ t: bt(bar, b) + 0.25, d: 0.2, m: N(bassRoot[c]) + 12, v: 0.22, duck: 0, mid: true });
    }
  }
  // SANCTUS chops (all four sections, chord voicing), bars 73 & 81
  S.sync.words = [];
  const chopSyl = (t, word, chord, len) => {
    const cv = choirV[chord];
    for (const sec of ['S', 'A', 'T', 'B']) {
      S.choir.push({ sec, t, d: len, m: N(cv[sec]), v: sec === 'S' ? 0.72 : 0.62, atk: 0.012, rel: 0.09, vib: 0.15, chop: word, scoop: true, voices: 4 });
      if (sec === 'S') S.choir.push({ sec: 'S', t, d: len, m: N(cv.S) - 12, v: 0.3, atk: 0.012, rel: 0.09, vib: 0.1, chop: word, scoop: true });
    }
    if (word === 'sanc') {
      S.cons.push({ t: t - 0.035, type: 's', v: 0.55 });
      S.cons.push({ t: t + 0.27, type: 'k', v: 0.4 });
      vow(['S', 'A', 'T', 'B'], t, V.a); vow(['S', 'A', 'T', 'B'], t + 0.22, V.a); vow(['S', 'A', 'T', 'B'], t + 0.26, V.m);
    } else if (word === 'tus') {
      S.cons.push({ t: t - 0.01, type: 't', v: 0.45 });
      S.cons.push({ t: t + len - 0.04, type: 's', v: 0.5 });
      vow(['S', 'A', 'T', 'B'], t - 0.005, V.u);
    } else if (word === 'ho') {
      S.cons.push({ t: t - 0.03, type: 'h', v: 0.4 });
      vow(['A', 'T', 'B'], t - 0.01, V.o);
    } else if (word === 'san') {
      S.cons.push({ t: t - 0.035, type: 's', v: 0.5 });
      vow(['A', 'T', 'B'], t, V.a); vow(['A', 'T', 'B'], t + len - 0.06, V.m);
    } else if (word === 'na') {
      vow(['A', 'T', 'B'], t - 0.02, V.m); vow(['A', 'T', 'B'], t + 0.03, V.a);
    }
  };
  for (const b0 of [73, 81]) {
    const t = bt(b0);
    const c = chordAtBar(b0);
    chopSyl(t, 'sanc', c, 0.31); chopSyl(t + 0.375, 'tus', c, 0.5);
    chopSyl(t + 1.0, 'sanc', c, 0.31); chopSyl(t + 1.375, 'tus', c, 0.5);
    chopSyl(t + 2.0, 'sanc', c, 0.31); chopSyl(t + 2.375, 'tus', c, 1.45);
    S.sync.words.push({ t, w: 'SANCTUS', i: 0 }, { t: t + 1.0, w: 'SANCTUS', i: 1 }, { t: t + 2.0, w: 'SANCTUS', i: 2 });
    // sustained chord resumes on beat 4 of the second bar
    for (const sec of ['S', 'A', 'T', 'B']) ch(sec, t + 3.5, 0.52, choirV[c][sec], 0.42, { atk: 0.06, rel: 0.3, duck: 0.35, vib: 0.5 });
    vow(['S', 'A', 'T', 'B'], t + 3.45, V.a);
  }
  // HOSANNA chops (A T B), bars 89 & 97 — sopranos carry the melody above
  const hosChop = (t, c) => {
    const cv = choirV[c];
    const syl = [['ho', 0, 0.22], ['san', 0.25, 0.34], ['na', 0.625, 0.8]];
    for (const [w, o, len] of syl) {
      for (const sec of ['A', 'T', 'B']) S.choir.push({ sec, t: t + o, d: len, m: N(cv[sec]), v: 0.62, atk: 0.015, rel: 0.12, vib: 0.2, chop: w, scoop: true, voices: 4 });
      chopSyl(t + o, w, c, len);
      S.choir.splice(S.choir.length - 5, 5); // chopSyl adds notes for S,A,T,B (+S octave) — keep only consonants & vowels
    }
  };
  for (const b0 of [89, 97]) {
    const t = bt(b0); const c = chordAtBar(b0);
    hosChop(t, c); hosChop(t + 1.5, c);
    vow(['A', 'T', 'B'], t + 2.95, V.a);
    S.sync.words.push({ t, w: 'HOSANNA', i: 0 }, { t: t + 1.5, w: 'HOSANNA', i: 1 });
  }
  // anthem melody (sopranos + supersaw lead an octave below + bells)
  const mel = [
    ['A4', 2], ['D5', 2], ['E5', 2], ['F5', 2],
    ['F5', 4], ['E5', 2], ['D5', 2],
    ['C5', 4], ['A4', 2], ['C5', 2],
    ['E5', 4], ['D5', 2], ['C5', 2],
    ['D5', 4], ['A5', 4],
    ['G5', 2], ['F5', 2], ['F5', 2], ['D5', 2],
    ['Bb5', 4], ['A5', 2], ['G5', 2],
    ['A5', 4], ['E5', 2], ['C#5', 2],
  ];
  {
    const pitches = []; const artic = []; let tt = 0;
    for (const [n, beats] of mel) {
      pitches.push([tt, N(n)]); artic.push(tt);
      S.lead.push({ t: 178 + tt, d: beats * 0.5 - 0.02, m: N(n) - 12, v: 0.3 });
      if (tt % 2 === 0) S.bells.push({ t: 178 + tt, m: N(n) + 12, v: 0.13, size: 0.28 });
      tt += beats * 0.5;
    }
    S.choir.push({ sec: 'S', t: 178, d: tt, m: pitches[0][1], pitches, artic, v: 0.62, atk: 0.06, rel: 0.25, vib: 1.1, glide: 0.05, duck: 0.2, voices: 4 });
    S.choir.push({ sec: 'S', t: 178, d: tt, m: pitches[0][1], pitches: pitches.map(([a, b]) => [a, b - 12]), artic, v: 0.2, atk: 0.06, rel: 0.25, vib: 0.8, glide: 0.05, duck: 0.2 });
    vow(['S'], 177.9, V.a);
  }
  // pluck arpeggio 16ths (second half of drop 1, all of drop 2)
  for (let bar = 81; bar < 105; bar++) {
    if (bar === 104) continue;
    const chord = arpChords[chordAtBar(bar)];
    for (let s = 0; s < 16; s++) S.arp.push({ t: bt(bar) + s * 0.125, d: 0.11, m: N(chord[pat[s]]) + 12, v: (bar < 89 ? 0.2 : 0.28) * (s % 4 === 0 ? 1 : 0.7), kind: 'pluck' });
  }
  // impacts
  S.fx.push({ type: 'boom', t: 146, v: 1.0 }); S.fx.push({ type: 'crash', t: 146, v: 0.6 });
  S.fx.push({ type: 'crash', t: 162, v: 0.4 }); S.fx.push({ type: 'boom', t: 178, v: 0.8 });
  S.fx.push({ type: 'crash', t: 178, v: 0.55 }); S.fx.push({ type: 'crash', t: 194, v: 0.4 });
  bell(146.02, 'A3', 0.6, 0.8);

  // ═══ VII · EMPYREUM ─ D major, the Amen (210 – 263) ═══════════════════════
  S.kicks.push({ t: 210, v: 1.0, kind: '808' });
  S.fx.push({ type: 'crash', t: 210, v: 0.6 }); S.fx.push({ type: 'boom', t: 210, v: 0.8 });
  bell(210, 'D3', 1.0, 1); bell(210.03, 'A3', 0.65, 0.8);
  [['D5', 210.12], ['F#5', 210.37], ['A5', 210.62], ['D6', 210.87], ['F#6', 211.12]].forEach(([n, t], i) => bell(t, n, 0.24 - i * 0.03, 0.35));
  ch('B', 210, 16, 'D3', 0.85, { v1: 0.42, atk: 0.06, rel: 1.5 });
  ch('B', 210, 16, 'A2', 0.55, { v1: 0.3, atk: 0.06, rel: 1.5 });
  ch('T', 210, 16, 'F#3', 0.6, { v1: 0.32, atk: 0.06, rel: 1.5 });
  ch('T', 210, 8, 'A3', 0.8, { v1: 0.55, atk: 0.06, rel: 0.3 });
  ch('T', 218, 2.05, 'B3', 0.55, { atk: 0.3, rel: 0.3 });
  ch('T', 220, 6, 'A3', 0.52, { v1: 0.4, atk: 0.3, rel: 1.5 });
  ch('A', 210, 16, 'D4', 0.6, { v1: 0.35, atk: 0.06, rel: 1.5 });
  ch('A', 210, 8, 'F#4', 0.8, { v1: 0.55, atk: 0.06, rel: 0.3 });
  ch('A', 218, 2.05, 'G4', 0.55, { atk: 0.3, rel: 0.3 });
  ch('A', 220, 6, 'F#4', 0.52, { v1: 0.38, atk: 0.3, rel: 1.5 });
  ch('S', 210, 16, 'D5', 0.95, { v1: 0.45, atk: 0.04, rel: 1.5 });
  ch('S', 210, 16, 'A4', 0.6, { v1: 0.3, atk: 0.06, rel: 1.5 });
  vow(['S', 'A', 'T', 'B'], 210, V.a); vow(['S', 'A', 'T', 'B'], 216, V.a); vow(['S', 'A', 'T', 'B'], 224, V.o, 2.5);
  ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4', 'F#4', 'A4', 'D5'].forEach(n => og(210, 16, n, 0.5, 'plenum', { v1: 0.13 }));
  og(210, 16, 'D1', 0.75, 'pedal', { v1: 0.3 });
  ['D3', 'A3', 'D4', 'F#4', 'A4'].forEach(n => S.saw.push({ t: 210, d: 5, m: N(n), v: 0.36, atk: 0.004, rel: 4 }));
  S.bass.push({ t: 210, d: 3, m: N('D2'), v: 0.62, rel: 2.5, duck: 0 });
  // A —
  ch('B', 226, 4.1, 'G2', 0.5, { atk: 0.8, rel: 0.4 }); ch('B', 226, 4.1, 'D3', 0.42, { atk: 0.8, rel: 0.4 });
  ch('T', 226, 4.1, 'B3', 0.45, { atk: 0.8, rel: 0.4 }); ch('T', 226, 4.1, 'D4', 0.3, { atk: 0.8, rel: 0.4 });
  ch('A', 226, 4.1, 'G4', 0.45, { atk: 0.8, rel: 0.4 });
  ch('S', 226, 4.1, 'B4', 0.5, { atk: 0.8, rel: 0.4 }); ch('S', 226, 4.1, 'D5', 0.4, { atk: 0.8, rel: 0.4 });
  ['G2', 'D3', 'G3', 'B3', 'D4'].forEach(n => og(226, 4.05, n, 0.22, 'principal'));
  og(226, 4.05, 'G1', 0.3, 'pedal');
  // — MEN
  ch('B', 230, 8, 'D3', 0.5, { v1: 0.0, atk: 0.4, rel: 3 }); ch('B', 230, 8, 'A2', 0.35, { v1: 0.0, atk: 0.4, rel: 3 });
  ch('T', 230, 8, 'A3', 0.45, { v1: 0.0, atk: 0.4, rel: 3 }); ch('T', 230, 8, 'F#3', 0.3, { v1: 0.0, atk: 0.4, rel: 3 });
  ch('A', 230, 8, 'F#4', 0.45, { v1: 0.0, atk: 0.4, rel: 3 }); ch('A', 230, 8, 'D4', 0.3, { v1: 0.0, atk: 0.4, rel: 3 });
  ch('S', 230, 8, 'D5', 0.5, { v1: 0.0, atk: 0.4, rel: 3 }); ch('S', 230, 8, 'A4', 0.36, { v1: 0.0, atk: 0.4, rel: 3 });
  vow(['S', 'A', 'T', 'B'], 226, V.a, 0.8); vow(['S', 'A', 'T', 'B'], 230.1, V.e, 0.35);
  vow(['S', 'A', 'T', 'B'], 233, V.e); vow(['S', 'A', 'T', 'B'], 234, V.m, 2.5);
  ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'].forEach(n => og(230, 8, n, 0.22, 'principal', { v1: 0.0 }));
  og(230, 8, 'D1', 0.3, 'pedal', { v1: 0.0 });
  // the human return
  S.heart.push({ t: 248, v: 0.42 }, { t: 249.05, v: 0.32 }, { t: 250.15, v: 0.22 });
  bell(252, 'D6', 0.3, 0.32);
  S.fx.push({ type: 'room', t: 238, d: 25, v: 0.8 });

  // ── visual sync lists ──
  S.sync.kicks = S.kicks.filter(k => k.kind !== 'muffled').map(k => k.t);
  S.sync.muffled = S.kicks.filter(k => k.kind === 'muffled').map(k => k.t);
  S.sync.claps = S.claps.map(c => c.t);
  S.sync.snares = S.snares.map(s => s.t);
  S.sync.bells = S.bells.filter(b => b.size >= 0.7).map(b => ({ t: b.t, v: b.v }));
  S.sync.hearts = S.heart.map(h => ({ t: h.t, v: h.v }));
  for (const k in S.vowels) S.vowels[k].sort((a, b) => a[0] - b[0]);
  return S;
}
