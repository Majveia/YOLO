// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the score
//  The intro is written against the narration (times are intro seconds; the
//  words they meet are noted). Then each realm has a living bed: a slow chord
//  cycle, sparse notes, and now and then a singing phrase that bends upward.
//  Tonal centre: D (home). The eye opens in E. Home again in D.
// ─────────────────────────────────────────────────────────────────────────────

const ARP = {
  bm11: ['B4', 'D5', 'F#5', 'A5', 'E5', 'F#5', 'D5', 'A4'],
  g9: ['G4', 'B4', 'D5', 'F#5', 'A5', 'F#5', 'D5', 'B4'],
  d9: ['D5', 'F#5', 'A5', 'E5', 'D6', 'A5', 'F#5', 'E5'],
  a6: ['E5', 'A5', 'B5', 'D6', 'E6', 'D6', 'B5', 'A5'],
  g711: ['F#5', 'B5', 'C#6', 'D6', 'F#6', 'D6', 'C#6', 'B5'],
};

// plasma: two band-passed noises sweeping like convection
function turbulence(S, t0, t1, gain) {
  if (S._past(t0)) return;
  const ctx = S.ctx, out = ctx.createGain();
  out.gain.setValueAtTime(0.0001, t0); out.gain.exponentialRampToValueAtTime(gain, t0 + 0.4);
  out.gain.setValueAtTime(gain, t1 - 2.5); out.gain.exponentialRampToValueAtTime(0.0001, t1);
  out.connect(S.introBus);
  [[0.17, 900, -0.5], [0.11, 2200, 0.5]].forEach(([rate, f, pan]) => {
    const n = ctx.createBufferSource(); n.buffer = S.noise; n.loop = true; n.loopStart = Math.random() * 2;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 1.6;
    const l = ctx.createOscillator(); l.frequency.value = rate; const lg = ctx.createGain(); lg.gain.value = f * 0.6;
    l.connect(lg); lg.connect(bp.frequency);
    bp.frequency.setValueAtTime(f, t0); bp.frequency.exponentialRampToValueAtTime(f * 0.35, t1);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    n.connect(bp); bp.connect(p); p.connect(out);
    n.start(t0); l.start(t0); S._end(n, t1 + 0.1); S._end(l, t1 + 0.1);
  });
}

export function scoreIntro(S, t0, from = 0) {
  const I = { bus: S.introBus };
  const T = (x) => t0 + x;
  const live = (start, end) => end > from;           // skip what has already passed
  const st = (x) => T(Math.max(x, from));

  // 0–12 · before the first morning: a held breath of fifths and two beating glass tones
  if (live(0, 11.95)) {
    S.pad(['D1', 'A1', 'D2'], st(0), T(11.4), { ...I, type: 'sine', gain: 0.07, attack: from > 0 ? 1.5 : 4, release: 0.5, cutoff: 900, lfo: 0, sub: false });
    S.glass('A5', st(0.8), 11 - Math.max(0, from - 0.8), { ...I, gain: 0.011, beat: 0.42, pan: -0.35, rise: 0.5 });
    S.glass('E6', st(2.4), 9.3 - Math.max(0, from - 2.4), { ...I, gain: 0.008, beat: 0.31, pan: 0.4, rise: 0.5 });
    S.glass('D6', st(5.6), 6.2, { ...I, gain: 0.006, beat: 0.25, pan: 0.05 });
  }
  // the inhale, cut dead an instant before "broke"
  S.riser(T(9.5), T(11.98), { ...I, gain: 0.08, from: 160, to: 6500, toneFrom: 110, toneTo: 1320, cut: 0.02 });

  // 12.07 · "broke": the first sound
  S.boom(T(12.07), { ...I, gain: 0.95, wash: 7 });
  S.swell(T(12.0), T(12.12), { ...I, gain: 0.05, tail: 5.5, hp: 2400 });
  S.pad(['D2', 'A2', 'D3', 'F#3', 'A3', 'D4', 'F#4', 'A4', 'D5', 'F#5', 'A5'], T(12.07), T(20.2),
    { ...I, gain: 0.09, attack: 0.05, release: 5.5, cutoff: 9500, cutoffTo: 1200, cutoffAt: T(12.8), cutoffDur: 9, q: 0.4, spread: 0.85, sub: true, detune: 12, lfo: 0 });
  S.choir(['D4', 'F#4', 'A4', 'D5'], T(12.7), T(19.4), { ...I, gain: 0.04, attack: 2.4, release: 4, vowel: 'a' });
  turbulence(S, T(12.2), T(21.5), 0.06);

  // 21–28 · "trapped in fire": a muffled B minor, a slow heartbeat
  S.pad(['B1', 'F#2', 'B2', 'D3', 'F#3', 'C#4'], T(20.0), T(27.6), { ...I, gain: 0.06, attack: 2.5, release: 2.2, cutoff: 620, q: 0.8, sub: true, lfo: 0.09 });
  [21.6, 23.2, 24.8, 26.4].forEach((x, i) => S.drum(T(x), { ...I, note: 'B1', gain: 0.07 + i * 0.01, decay: 1.6 }));

  // 28–31 · "then the fire cooled…": G, opening
  S.pad(['G1', 'D2', 'G2', 'B2', 'D3', 'A3'], T(27.5), T(31.1), { ...I, gain: 0.055, attack: 1.2, release: 0.9, cutoff: 760, cutoffTo: 2400, cutoffAt: T(29.4), cutoffDur: 1.6 });
  S.riser(T(29.3), T(30.95), { ...I, gain: 0.05, from: 400, to: 5200, tone: false, cut: 0.5 });

  // 31.0 · "walked free": first light — the filter throws open on D lydian, the choir enters, light cascades
  S.pad(['D2', 'A2', 'E3', 'F#3', 'C#4', 'G#4', 'A4', 'E5'], T(30.85), T(35.8),
    { ...I, gain: 0.078, attack: 0.3, release: 5, cutoff: 900, cutoffTo: 11500, cutoffAt: T(30.85), cutoffDur: 1.5, sub: true, spread: 0.85, detune: 9, lfo: 0 });
  S.choir(['A3', 'D4', 'F#4', 'A4', 'C#5'], T(31.0), T(35.6), { ...I, gain: 0.052, attack: 1.1, release: 4.5, vowel: 'a' });
  ['A5', 'C#6', 'E6', 'F#6', 'G#6', 'A6', 'C#7', 'E7'].forEach((n, i) => S.bell(n, T(31.0 + i * 0.105), { ...I, gain: 0.02, decay: 4.5, pan: (i / 7) * 1.4 - 0.7, pitch: 1 }));
  ['E7', 'C#7', 'A6', 'F#6', 'E6', 'C#6', 'A5'].forEach((n, i) => S.bell(n, T(32.1 + i * 0.37 + (i % 2) * 0.08), { ...I, gain: 0.012, decay: 5, pan: 0.6 - (i / 6) * 1.2, pitch: 1 }));
  S.glass('E6', T(31.2), 7, { ...I, gain: 0.011 }); S.glass('A6', T(31.7), 6, { ...I, gain: 0.007, pan: 0.3 });

  // 34–44 · the dark ages: an open fifth, a far choir, a few distant bells ("patient as a prayer")
  S.pad(['D2', 'A2'], T(35.2), T(44.4), { ...I, type: 'triangle', gain: 0.045, attack: 4, release: 4, cutoff: 560, lfo: 0.05 });
  S.choir(['D3', 'A3'], T(38.0), T(44.0), { ...I, gain: 0.02, vowel: 'u', attack: 3, release: 3 });
  [[36.6, 'A5'], [39.1, 'E5'], [41.3, 'F#5'], [43.5, 'D6']].forEach(([x, n], i) => S.bell(n, T(x), { ...I, gain: 0.011, decay: 6.5, pan: [-0.5, 0.45, -0.2, 0.3][i], pitch: 1 }));

  // 42–62 · the web: a progression rises; glass plucks quicken; stars ignite on "born" (51.2)
  const prog = [
    [42.0, 46.3, ['B1', 'F#2', 'A2', 'D3', 'E3', 'A3'], 1400, 'bm11'],
    [46.0, 50.3, ['G1', 'D2', 'F#2', 'A2', 'B2', 'F#3'], 1700, 'g9'],
    [50.0, 54.3, ['D2', 'A2', 'E3', 'F#3', 'A3', 'D4'], 2500, 'd9'],
    [54.0, 58.3, ['A1', 'E2', 'B2', 'D3', 'F#3', 'A3'], 2900, 'a6'],
    [58.0, 62.0, ['G1', 'D2', 'F#2', 'B2', 'C#3', 'F#3'], 3200, 'g711'],
  ];
  prog.forEach(([a, b, ch, cut, arp], k) => {
    S.pad(ch, T(a), T(b), { ...I, gain: 0.05 + k * 0.006, attack: k === 0 ? 3 : 1.6, release: k === 4 ? 0.3 : 2.5, cutoff: cut, cutoffTo: k === 4 ? 7000 : undefined, cutoffAt: T(a), cutoffDur: b - a, sub: true });
    // arpeggio: eighths, then sixteenths once the stars are born
    const notes = ARP[arp];
    let x = Math.max(a, 43.0), i = 0;
    while (x < b - 0.05 && x < 61.95) {
      const sixteenth = x >= 51.2;
      S.pluck(notes[i % notes.length], T(x), { bus: S.introBus, gain: (0.016 + 0.03 * Math.min(1, (x - 43) / 18)) * (sixteenth && i % 2 ? 0.6 : 1), pan: ((i * 0.37) % 1) * 1.2 - 0.6 });
      x += sixteenth ? 0.215 : 0.43; i++;
    }
  });
  ['D6', 'F#6', 'A6', 'E6', 'A5'].forEach((n, i) => S.bell(n, T(51.22 + i * 0.06), { ...I, gain: 0.022, decay: 5, pan: (i - 2) * 0.35, pitch: 1 }));
  S.glass('A6', T(51.3), 6.5, { ...I, gain: 0.009 });
  S.choir(['F#3', 'A3', 'D4', 'F#4'], T(51.2), T(58.0), { ...I, gain: 0.04, vowel: 'a', attack: 2.2, release: 3 });
  [[55.0, 0.09], [57.0, 0.12], [59.0, 0.15], [60.5, 0.17], [61.3, 0.19], [61.7, 0.2]].forEach(([x, g]) => S.drum(T(x), { ...I, note: 'D2', gain: g, decay: 2.4 }));
  // 59.5 · a supernova: gold bells and a bright breath
  ['A5', 'D6', 'F#6', 'A6'].forEach((n, i) => S.bell(n, T(59.5 + i * 0.05), { ...I, gain: 0.02, decay: 4, pan: (i - 1.5) * 0.4, ratio: 2.76, pitch: 1 }));
  S.swell(T(59.2), T(59.55), { ...I, gain: 0.035, tail: 2.5 });
  S.riser(T(60.5), T(62.0), { ...I, gain: 0.1, from: 300, to: 8500, toneFrom: 220, toneTo: 1760, cut: 0.05 });
  S.swell(T(60.8), T(62.02), { ...I, gain: 0.07, tail: 6 });

  // 62.0 · into the light: the whole choir in D
  S.boom(T(62.0), { ...I, gain: 0.55, wash: 5 });
  S.pad(['D2', 'A2', 'D3', 'F#3', 'A3', 'D4', 'E4', 'F#4', 'A4', 'D5', 'F#5', 'A5'], T(62.0), T(66.8),
    { ...I, gain: 0.088, attack: 0.07, release: 4, cutoff: 7500, cutoffTo: 2200, cutoffAt: T(62.6), cutoffDur: 4, sub: true, spread: 0.85, detune: 10, lfo: 0 });
  S.choir(['A3', 'D4', 'F#4', 'A4', 'D5'], T(62.05), T(66.8), { ...I, gain: 0.055, attack: 0.9, release: 4, vowel: 'a' });
  ['D6', 'A6', 'F#6', 'D7'].forEach((n, i) => S.bell(n, T(62.05 + i * 0.1), { ...I, gain: 0.02, decay: 5, pan: (i - 1.5) * 0.45, pitch: 1 }));

  // 64 · "You are not a visitor here." · 66.6 a lift through B minor toward the eye
  S.pad(['B1', 'F#2', 'B2', 'D3', 'F#3', 'A3', 'C#4'], T(66.5), T(70.35), { ...I, gain: 0.052, attack: 1.6, release: 0.8, cutoff: 1400, cutoffTo: 3400, cutoffAt: T(68), cutoffDur: 2.3, sub: true });
  S.riser(T(68.6), T(70.45), { ...I, gain: 0.06, from: 400, to: 7000, toneFrom: 330, toneTo: 1320, cut: 0.3 });
  S.swell(T(69.6), T(70.5), { ...I, gain: 0.05, tail: 4 });

  // 70.5 · "opening its eyes": E major blooms; a singing line bends up into the light
  S.boom(T(70.48), { ...I, gain: 0.3, wash: 3 });
  S.pad(['E2', 'B2', 'E3', 'G#3', 'B3', 'E4', 'F#4', 'G#4', 'B4', 'E5'], T(70.3), T(74.4),
    { ...I, gain: 0.086, attack: 0.3, release: 2.6, cutoff: 1500, cutoffTo: 9000, cutoffAt: T(70.3), cutoffDur: 1.2, sub: true, spread: 0.85, lfo: 0 });
  S.choir(['B3', 'E4', 'G#4', 'B4', 'E5'], T(70.35), T(74.3), { ...I, gain: 0.06, attack: 0.8, release: 3, vowel: 'a' });
  ['E6', 'B6', 'G#6', 'E7'].forEach((n, i) => S.bell(n, T(70.55 + i * 0.1), { ...I, gain: 0.018, decay: 4.5, pan: (i - 1.5) * 0.45, pitch: 1 }));
  S.lead([['B4', 0, 0.42], ['D5', 0.42, 0.34], ['E5', 0.76, 2.7, 'F#5', 0.5], ['E5', 3.5, 0.5], ['B4', 4.0, 1.2]], T(70.62), { ...I, gain: 0.05, pitch: 1, pan: 0.15 });

  // 74 · "Welcome home.": D again, warm and long, a bell on "home"
  S.pad(['D2', 'A2', 'D3', 'F#3', 'A3', 'D4', 'E4', 'F#4', 'A4'], T(74.0), T(82), { ...I, gain: 0.066, attack: 1.4, release: 6, cutoff: 3000, cutoffTo: 1500, cutoffAt: T(76), cutoffDur: 6, sub: true });
  S.choir(['F#3', 'A3', 'D4', 'F#4'], T(74.2), T(81), { ...I, gain: 0.044, vowel: 'o', attack: 2, release: 5 });
  S.bell('D5', T(74.46), { ...I, gain: 0.026, decay: 7, pitch: 1 });
  S.bell('A5', T(74.95), { ...I, gain: 0.014, decay: 6, pan: 0.35, pitch: 1 });
  S.bell('F#5', T(75.7), { ...I, gain: 0.012, decay: 6, pan: -0.35, pitch: 1 });
  S.glass('A5', T(75.0), 7, { ...I, gain: 0.01 }); S.glass('D6', T(76.0), 6, { ...I, gain: 0.007, pan: 0.3 });
}

// singing phrases for the beds: pentatonic, each with one long bend that sings
const LEAD_D = [
  [['F#5', 0, 0.35], ['A5', 0.35, 0.35], ['B5', 0.7, 1.9, 'C#6', 0.3], ['A5', 2.7, 0.4], ['F#5', 3.1, 1.7]],
  [['D5', 0, 0.3], ['E5', 0.3, 0.3], ['F#5', 0.6, 0.3], ['A5', 0.9, 2.2, 'B5', 0.35], ['F#5', 3.2, 0.35], ['E5', 3.55, 1.8, 'F#5', 0.7]],
  [['B4', 0, 0.5, 'C#5', 0.15], ['D5', 0.6, 0.4], ['E5', 1.0, 2.4, 'F#5', 0.45], ['D5', 3.6, 1.5]],
];
const LEAD_E = LEAD_D.map((ph) => ph.map(([n, s, d, b, a]) => [tr(n, 2), s, d, b && tr(b, 2), a]));
function tr(n, k) {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const m = /^([A-G]#?)(\d)$/.exec(n); let i = names.indexOf(m[1]) + k, o = +m[2];
  while (i >= 12) { i -= 12; o++; }
  return names[i] + o;
}

export const BEDS = {
  galaxy: {
    bar: 9,
    chords: [['D2', 'A2', 'E3', 'F#3', 'A3', 'C#4'], ['B1', 'F#2', 'A2', 'D3', 'E3', 'A3'], ['G1', 'D2', 'A2', 'B2', 'F#3', 'C#4'], ['E2', 'B2', 'D3', 'F#3', 'G3', 'B3'], ['A1', 'E2', 'B2', 'D3', 'E3', 'A3']],
    pad: { gain: 0.042, attack: 3.2, release: 5, cutoff: 1500, q: 0.5, sub: true, spread: 0.7 },
    notes: ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6', 'E6', 'F#6', 'A6'], noteKind: 'pluck', noteEvery: 1.8, echo: 0.43,
    leads: LEAD_D,
  },
  blackhole: {
    bar: 14,
    chords: [['A1', 'E2', 'A2', 'B2', 'E3'], ['F1', 'C2', 'A2', 'E3', 'G3'], ['D1', 'A1', 'D2', 'E2', 'A2'], ['E1', 'B1', 'E2', 'G2', 'D3']],
    pad: { gain: 0.05, attack: 6, release: 8, cutoff: 520, q: 0.9, sub: true, lfo: 0.05 },
    drone: ['A1', 'E2'],
    notes: ['A4', 'E5', 'B5', 'C6', 'E6'], noteKind: 'bell', noteEvery: 4.4,
  },
  nebula: {
    bar: 11,
    chords: [['F#2', 'C#3', 'E3', 'A3', 'B3'], ['D2', 'A2', 'C#3', 'F#3', 'A3'], ['A1', 'E2', 'B2', 'C#3', 'E3'], ['E2', 'B2', 'D3', 'F#3', 'G#3']],
    pad: { gain: 0.034, attack: 4, release: 6, cutoff: 1300, sub: true },
    choir: { gain: 0.036, vowel: 'a', attack: 4, release: 6 },
    choirNotes: [['A3', 'C#4', 'E4'], ['F#3', 'A3', 'C#4'], ['E3', 'A3', 'C#4'], ['D3', 'F#3', 'B3']],
    notes: ['C#6', 'E6', 'F#6', 'A6', 'B6'], noteKind: 'glass', noteEvery: 3.0,
  },
  system: {
    bar: 8,
    chords: [['E2', 'B2', 'D#3', 'F#3', 'G#3', 'B3'], ['C#2', 'G#2', 'B2', 'E3', 'G#3'], ['A1', 'E2', 'B2', 'C#3', 'G#3'], ['B1', 'F#2', 'C#3', 'E3', 'A3']],
    pad: { gain: 0.04, attack: 2.5, release: 4, cutoff: 1700, sub: true, type: 'triangle' },
    notes: ['E5', 'F#5', 'G#5', 'B5', 'C#6', 'E6', 'G#6'], noteKind: 'pluck', noteEvery: 1.2, echo: 0.375,
    leads: LEAD_E,
  },
  genesis: {
    bar: 12,
    chords: [['D2', 'A2', 'E3', 'A3'], ['C2', 'G2', 'D3', 'G3'], ['A1', 'E2', 'B2', 'E3'], ['A#1', 'F2', 'C3', 'F3']],
    pad: { gain: 0.04, attack: 5, release: 7, cutoff: 1100, sub: true },
    choir: { gain: 0.024, vowel: 'u', attack: 5, release: 6 },
    choirNotes: [['D3', 'A3'], ['C3', 'G3'], ['A2', 'E3'], ['F3', 'C4']],
    notes: ['D6', 'A6', 'E6', 'A5'], noteKind: 'glass', noteEvery: 3.5,
  },
};
