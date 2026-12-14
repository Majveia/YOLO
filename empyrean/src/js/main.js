// ─────────────────────────────────────────────────────────────────────────────
//  EMPYREAN · the projectionist
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const qs = new URLSearchParams(location.search);
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = $('gl');
  const gate = $('gate'), enterBtn = $('enter'), label = $('enter-label'), ring = $('ring-fg');
  const S = buildScore();
  let res = null, player = null, glOK = false, started = false, ended = false;
  let scale = 1, maxScale = 1, ema = 16.7, refresh = 16.7, lastFrame = 0, down = 0, up = 0, ceiling = 1;

  // ── GL ──
  try { Engine.init(canvas); glOK = true; }
  catch (e) {
    console.error(e);
    $('err').textContent = 'This film needs WebGL2 with floating-point render targets. ' + (e.message || '').split('\n')[0];
    $('err').style.display = 'block';
  }
  function pixelBudget() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const px = innerWidth * innerHeight * dpr * dpr;
    return { dpr, px };
  }
  function initialScale() {
    const { px } = pixelBudget();
    const mobile = /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
    const budget = mobile ? 0.55e6 : 1.6e6;
    return Math.min(1, Math.sqrt(budget / px));
  }
  function resize() {
    if (!glOK) return;
    const { dpr } = pixelBudget();
    Engine.resize(innerWidth, innerHeight, dpr, scale);
    document.documentElement.style.setProperty('--bar', barPx() + 'px');
  }
  function barPx() {
    const ar = innerWidth / innerHeight;
    return ar > 1.3 ? Math.max(0, ((1 - ar / 2.39) / 2) * innerHeight) : 0;
  }
  scale = initialScale();
  window.addEventListener('resize', () => { resize(); });

  // ── overlays ──
  const ovIds = ['ch1', 'title', 'ch2', 'lux1', 'lux2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'amen', 'quote', 'end'];
  const ovEl = {}; const ovLast = {};
  ovIds.forEach(id => { ovEl[id] = $(id); ovLast[id] = -1; });
  const wordEl = $('word');
  let lastWord = '', lastWordI = -1;
  function applyOverlays(O, t, letter) {
    for (const id of ovIds) {
      const a = Math.round(O[id] * 1000) / 1000;
      if (a !== ovLast[id]) {
        ovLast[id] = a;
        const el = ovEl[id];
        el.style.opacity = a;
        el.style.visibility = a > 0 ? 'visible' : 'hidden';
        if (id === 'title') el.style.setProperty('--k', (1 - a).toFixed(3));
      }
    }
    const W = O.word;
    if (W.text !== lastWord || W.i !== lastWordI) {
      lastWord = W.text; lastWordI = W.i;
      wordEl.textContent = W.text;
      wordEl.dataset.i = W.i;
    }
    wordEl.style.opacity = W.a.toFixed(3);
    wordEl.style.setProperty('--s', (1 + (1 - W.a) * 0.06 + W.i * 0.07).toFixed(3));
    // the bars open at the drop: move bottom-anchored captions with them
    document.documentElement.style.setProperty('--bar', (letter * innerHeight).toFixed(1) + 'px');
  }

  // ── preview (before entering): a still from the first light ──
  function drawAt(t) {
    if (!glOK) return null;
    const F = Director.frame(t, innerWidth / innerHeight);
    Engine.render(F);
    return F;
  }

  // ── audio ──
  const dspSource = $('dsp').textContent;
  function setProgress(p) {
    const C = 2 * Math.PI * 46;
    ring.style.strokeDasharray = C.toFixed(1);
    ring.style.strokeDashoffset = (C * (1 - p)).toFixed(1);
    const phases = ['tuning the bells', 'teaching the choir to breathe', 'building the organ', 'tightening the drums', 'casting the hall'];
    label.textContent = p < 1 ? phases[Math.min(phases.length - 1, Math.floor(p * phases.length))] : 'enter';
  }
  async function compose() {
    setProgress(0);
    const t0 = performance.now();
    res = await AudioEngine.renderAll(S, setProgress, dspSource);
    Director.setup(S, res.env, { reducedMotion: reduced });
    player = new AudioEngine.Player(res, S.sr);
    console.log(`EMPYREAN · score rendered in ${((performance.now() - t0) / 1000).toFixed(1)} s`, JSON.stringify(res.ms, (k, v) => typeof v === 'number' ? Math.round(v) : v), `${navigator.hardwareConcurrency || '?'} threads`);
    enterBtn.disabled = false;
    enterBtn.classList.add('ready');
    setProgress(1);
    if (qs.has('autoplay')) begin();
  }
  Director.setup(S, null, { reducedMotion: reduced });

  // ── controls ──
  const ui = $('ui'), bar = $('scrub'), fill = $('scrub-fill'), btnPlay = $('b-play'), btnMute = $('b-mute'), btnFs = $('b-fs'), timeEl = $('time');
  let uiTimer = 0;
  function pokeUI() {
    if (!started) return;
    ui.classList.add('on'); document.body.classList.remove('nocursor');
    clearTimeout(uiTimer);
    uiTimer = setTimeout(() => { ui.classList.remove('on'); if (player && player.playing) document.body.classList.add('nocursor'); }, 2600);
  }
  function fmt(s) { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  async function goFullscreen() {
    const el = document.documentElement;
    try {
      if (!document.fullscreenElement && el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
      else if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen();
    } catch (e) { /* the frame may refuse fullscreen; the film plays on */ }
  }
  function togglePlay() {
    if (!player) return;
    if (ended) { restart(); return; }
    if (player.playing) { player.pause(); btnPlay.classList.remove('playing'); }
    else { player.play(); btnPlay.classList.add('playing'); }
    pokeUI();
  }
  function seek(t) {
    if (!player) return;
    ended = false; document.body.classList.remove('ended');
    player.seek(Math.max(0, Math.min(S.dur - 0.05, t)));
    pokeUI();
  }
  function restart() { ended = false; document.body.classList.remove('ended'); player.play(0); btnPlay.classList.add('playing'); }
  btnPlay.addEventListener('click', e => { e.stopPropagation(); togglePlay(); });
  btnMute.addEventListener('click', e => { e.stopPropagation(); if (!player) return; player.setMuted(!player.muted); btnMute.classList.toggle('muted', player.muted); pokeUI(); });
  btnFs.addEventListener('click', e => { e.stopPropagation(); goFullscreen(); pokeUI(); });
  $('again').addEventListener('click', e => { e.stopPropagation(); restart(); });
  let scrubbing = false;
  function scrubTo(ev) { const r = bar.getBoundingClientRect(); seek(((ev.clientX - r.left) / r.width) * S.dur); }
  bar.addEventListener('pointerdown', e => { e.stopPropagation(); scrubbing = true; bar.setPointerCapture(e.pointerId); scrubTo(e); });
  bar.addEventListener('pointermove', e => { if (scrubbing) scrubTo(e); });
  bar.addEventListener('pointerup', e => { scrubbing = false; try { bar.releasePointerCapture(e.pointerId); } catch (x) { /* ignore */ } });
  window.addEventListener('pointermove', pokeUI);
  window.addEventListener('pointerdown', e => { if (started && !ui.contains(e.target)) pokeUI(); });
  window.addEventListener('keydown', e => {
    if (!started) { if (e.key === 'Enter' && !enterBtn.disabled) begin(); return; }
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'k') { e.preventDefault(); togglePlay(); }
    else if (k === 'f') goFullscreen();
    else if (k === 'm') btnMute.click();
    else if (k === 'arrowright') seek(player.time() + 10);
    else if (k === 'arrowleft') seek(player.time() - 10);
    else if (k === 'home' || k === '0') seek(0);
    else if (k === 'h') document.body.classList.toggle('clean');
    pokeUI();
  });

  // ── begin ──
  function begin() {
    if (started || !player) return;
    started = true;
    if (!qs.has('nofs')) goFullscreen();
    gate.classList.add('gone');
    setTimeout(() => { gate.style.display = 'none'; }, 1800);
    const t = parseFloat(qs.get('t') || '0') || 0;
    player.play(t);
    btnPlay.classList.add('playing');
    document.body.classList.add('playing', 'nocursor');
    lastFrame = performance.now();
    requestAnimationFrame(loop);
  }
  enterBtn.addEventListener('click', e => { e.stopPropagation(); begin(); });

  // ── adaptive resolution ──
  function adapt(dt) {
    if (dt > 250) return;        // tab switch, not load
    refresh = Math.min(refresh * 1.002, dt < refresh ? dt : refresh);
    ema = ema * 0.92 + dt * 0.08;
    if (ema > refresh * 1.3 && scale > 0.32) {
      if (++down > 24) { ceiling = scale; scale = Math.max(0.32, scale * 0.84); down = 0; up = 0; resize(); }
    } else if (ema < refresh * 1.06 && scale < Math.min(maxScale, ceiling * 0.97)) {
      if (++up > 150) { scale = Math.min(maxScale, ceiling * 0.97, scale * 1.08); up = 0; resize(); }
    } else { down = Math.max(0, down - 1); }
    if (up === 0 && down === 0 && Math.random() < 0.0015) ceiling = Math.min(maxScale, ceiling * 1.05);
  }

  // ── the loop ──
  function loop(now) {
    const dt = now - lastFrame; lastFrame = now;
    adapt(dt);
    let t = player.time();
    if (t >= S.dur - 0.02 && player.playing) { player.pause(); ended = true; document.body.classList.add('ended'); btnPlay.classList.remove('playing'); document.body.classList.remove('nocursor'); t = S.dur - 0.02; }
    const F = Director.frame(t, innerWidth / innerHeight);
    F.post.sharpen = Math.min(0.45, Math.max(0, (1 - scale) * 0.7));
    if (glOK) Engine.render(F);
    applyOverlays(F.overlays, t, F.post.letter);
    fill.style.transform = `scaleX(${(t / S.dur).toFixed(4)})`;
    timeEl.textContent = `${fmt(t)} / ${fmt(S.dur)}`;
    requestAnimationFrame(loop);
  }

  // ── boot ──
  resize();
  if (glOK) { try { drawAt(0.0); } catch (e) { console.error(e); } }
  // test hooks: deterministic stills without sound
  window.__renderAt = (t, opts = {}) => {
    started = true; gate.style.display = 'none';
    if (opts.scale) { scale = opts.scale; resize(); }
    const F = Director.frame(t, innerWidth / innerHeight);
    F.post.sharpen = 0;
    Engine.render(F);
    applyOverlays(F.overlays, t, F.post.letter);
    Engine.finish();
    return { scene: F.scene, letter: F.post.letter };
  };
  window.__renderAudio = async () => { const t0 = performance.now(); const r = await AudioEngine.renderAll(S, () => {}, dspSource); return { ms: performance.now() - t0, peak: r.L.reduce((m, x) => Math.max(m, Math.abs(x)), 0) }; };
  if (qs.has('still')) { gate.style.display = 'none'; return; }
  // without WebGL2 the film cannot be shown: say so plainly and spare the device the composing
  if (!glOK) { enterBtn.style.display = 'none'; label.style.display = 'none'; const nt = gate.querySelector('.note'); if (nt) nt.style.display = 'none'; return; }
  compose().catch(e => { console.error(e); label.textContent = 'the sound could not be made: ' + e.message; });
})();
