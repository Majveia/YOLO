// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the experience
//  gate → intro (voice, genesis, the galaxy revealed) → flight ⇄ warp between realms
//  ?realm=<id>  start flying there (no intro)   ?t=<s>  start the intro at s
//  ?auto        begin without a click (for tests)
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { mergePost } from './core/post.js';
import { makeNoise3D } from './shared/noise.js';
import { REALMS, REALM_ORDER } from './realms/index.js';
import { Input } from './flight/input.js';
import { Flight } from './flight/flight.js';
import { Rig } from './flight/rig.js';
import { Dust } from './flight/dust.js';
import { HUD } from './ui/hud.js';
import { Sound } from './audio/audio.js';
import { NARRATION } from './audio/narration.js';
import { CUE, ss, letterFor, establishing, revealCamera, coreFlare } from './director.js';
import { Vessel } from 'anima:vessel';

const $ = (id) => document.getElementById(id);
const Y = new THREE.Vector3(0, 1, 0);

export async function startExperience(qs) {
  const canvas = $('c');
  const engine = new Engine(canvas, {});
  const device = engine.device;
  document.body.classList.toggle('touch', !!device.touch);
  const app = { renderer: engine.renderer, engine, noise3D: makeNoise3D(), quality: qs.get('q') || (device.mobile ? 'low' : 'high'), device, shot: false };
  const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.05, 2e4);
  const fit = () => {
    engine.resize(innerWidth, innerHeight, devicePixelRatio || 1);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    document.documentElement.style.setProperty('--letter', (letterFor(camera.aspect) * innerHeight).toFixed(1) + 'px');
  };
  fit(); addEventListener('resize', fit);

  const sound = new Sound();
  const hud = new HUD();
  const input = new Input({
    surface: canvas, stick: $('stick'), knob: $('knob'), boostBtn: $('bBoost'), slowBtn: $('bSlow'),
    isUI: (el) => !!(el && el.closest && el.closest('#menu, #menuBtn, .mk .hit, #skip, #bBoost, #bSlow, #gate')),
  });
  const flight = new Flight();
  const rig = new Rig(camera);
  const dust = new Dust(app.quality === 'low' ? 450 : 900);
  const pmrem = new THREE.PMREMGenerator(engine.renderer);
  const envCache = new Map();

  // ── realms: built once, kept warm ──
  const cache = new Map();
  const getRealm = (id) => {
    if (!cache.has(id)) {
      const R = REALMS[id];
      if (!R) return Promise.reject(new Error('no realm ' + id));
      const r = new R(app);
      cache.set(id, Promise.resolve(r.init()).then(async () => {
        try { camera.near = r.near; camera.far = r.far; camera.updateProjectionMatrix(); if (engine.renderer.compileAsync) await engine.renderer.compileAsync(r.scene, camera); } catch (e) { /* compile lazily */ }
        return r;
      }));
    }
    return cache.get(id);
  };

  const S = {
    mode: 'gate', realm: null, id: null, clock: 0, introStart: 0, perfIntro: 0, warp: null, stillOn: false,
    menu: false, armed: new Set(), lastPortalCheck: 0, flownFor: 0, hinted: false, introRealm: null, words: true,
    chase: { pos: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(), fov: 56, focus: new THREE.Vector3() },
    cine: { pos: new THREE.Vector3(), target: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), fov: 50 },
    est: null,
  };

  // ── the craft ──
  const vessel = new Vessel(app);

  function realmTitle(id) { const R = REALMS[id]; return { title: R.title, gloss: R.gloss }; }
  function markersFor(r) {
    const items = [];
    for (const p of r.portals || []) {
      const T = REALMS[p.to] ? realmTitle(p.to) : { title: p.label };
      items.push({ kind: 'portal', label: p.label || T.title, gloss: p.gloss || T.gloss, position: p.position, radius: p.radius, portal: p });
    }
    for (const b of r.bodies || []) {
      const pos = typeof b.position === 'function' ? b.position : (() => b.position);
      items.push({ kind: 'body', label: b.label || b.name, gloss: b.gloss || '', position: pos, radius: b.radius, body: b });
    }
    return items;
  }
  function envFor(r, id, at) {
    if (envCache.has(id)) return envCache.get(id);
    let tex = null;
    try {
      vessel.group.visible = false; dust.visible = false; vessel.world.visible = false;
      const rt = pmrem.fromScene(r.envScene || r.scene, 0, Math.max(0.05, r.near), r.far, { size: app.quality === 'low' ? 64 : 128, position: at });
      tex = rt.texture;
    } catch (e) { console.warn('[env]', e); }
    vessel.group.visible = true; vessel.world.visible = true;
    envCache.set(id, tex);
    return tex;
  }
  function attach(r, id) {
    if (S.realm) { S.realm.scene.remove(vessel.group, vessel.world, dust); if (S.realm !== r && S.realm.exit) S.realm.exit(); }
    S.realm = r; S.id = id;
    vessel.group.visible = vessel.world.visible = true; dust.visible = true;
    camera.near = r.near; camera.far = r.far; camera.updateProjectionMatrix();
    r.scene.add(vessel.group, vessel.world, dust);
    flight.refUp.copy(r.up || Y);
  }
  function arrive(r, id, from) {
    attach(r, id);
    const sp = r.enter(from) || {};
    flight.spawn(sp.position || new THREE.Vector3(0, 0, 10), sp.forward || new THREE.Vector3(0, 0, -1), sp.up);
    if (vessel.resetTrails) vessel.resetTrails();
    flight.speed = r.flight.cruise * 0.6;
    rig.snap(flight, r.flight);
    const env = envFor(r, id, flight.pos);
    try { vessel.setEnvironment(env, r.keyLight); } catch (e) { console.warn(e); }
    settle(r, id);
  }
  // markers and gateways for wherever the craft now is
  function settle(r, id) {
    hud.setMarks(markersFor(r));
    S.armed = new Set((r.portals || []).filter((p) => flight.pos.distanceTo(p.position) > p.radius * 1.4));
    document.querySelectorAll('#mRealms button').forEach((b) => b.classList.toggle('here', b.dataset.realm === id));
  }

  // ── gate: build the first realms while the title breathes ──
  const gate = $('gate'), enter = $('enter'), bar = gate.querySelector('.bar b');
  let progress = 0; const bump = (k) => { progress += k; bar.style.width = Math.min(100, progress) + '%'; };
  const soundP = sound.init('assets/voice/take_a.mp3').then(() => bump(25)).catch((e) => { console.warn(e); bump(25); });
  const firstIds = qs.get('realm') && REALMS[qs.get('realm')] ? [qs.get('realm')] : ['genesis', 'galaxy'];
  await Promise.all([soundP, ...firstIds.map((id) => getRealm(id).then(() => bump(75 / firstIds.length)))]);
  gate.classList.remove('loading'); enter.disabled = false;
  if (!qs.has('auto')) enter.focus({ preventScroll: true });

  // warm the rest quietly, one at a time, when the browser is idle
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1200));
  const warmQueue = REALM_ORDER.filter((id) => REALMS[id] && !firstIds.includes(id));
  const warmNext = () => { const id = warmQueue.shift(); if (!id) return; idle(() => getRealm(id).catch((e) => console.warn(e)).finally(() => setTimeout(warmNext, 2500)), { timeout: 8000 }); };

  // ── menu ──
  const menu = $('menu');
  const mRealms = $('mRealms');
  for (const id of REALM_ORDER) {
    if (!REALMS[id] || id === 'vessel') continue;
    const T = realmTitle(id), b = document.createElement('button');
    b.type = 'button'; b.dataset.realm = id; b.innerHTML = `${T.title} <em>${T.gloss}</em>`;
    b.addEventListener('click', () => { sound.tick_ui(); closeMenu(); travel(id); });
    mRealms.appendChild(b);
  }
  $('mKeys').innerHTML = device.touch
    ? '<b>left thumb</b>steer<br><b>right thumb</b>look around · pinch to frame<br><b>▲</b>soar &nbsp; <b>—</b>slow<br><b>tap ◇</b>travel there'
    : '<b>cursor</b>steer toward it<br><b>space</b>soar &nbsp; <b>S</b>slow &nbsp; <b>Q E</b>roll<br><b>drag</b>look around · <b>wheel</b>frame<br><b>click ◇</b>travel &nbsp; <b>F</b>still &nbsp; <b>H</b>hide &nbsp; <b>M</b>mute';
  const openMenu = () => { S.menu = true; menu.hidden = false; input.enabled = false; sound.tick_ui(); };
  const closeMenu = () => { S.menu = false; menu.hidden = true; input.enabled = S.mode === 'flight'; };
  $('menuBtn').addEventListener('click', (e) => { e.stopPropagation(); S.menu ? closeMenu() : openMenu(); });
  $('mClose').addEventListener('click', closeMenu);
  menu.addEventListener('pointerdown', (e) => { if (e.target === menu) closeMenu(); });
  $('mStill').addEventListener('click', () => { closeMenu(); setStill(!S.stillOn); });
  $('mReplay').addEventListener('click', () => { closeMenu(); beginIntro(CUE.start); });
  const mSound = $('mSound'), mWords = $('mWords'), mFull = $('mFull');
  mSound.addEventListener('click', () => { sound.setMuted(!sound.muted); mSound.querySelector('em').textContent = sound.muted ? 'off' : 'on'; });
  mWords.addEventListener('click', () => { S.words = !S.words; document.body.classList.toggle('nowords', !S.words); mWords.querySelector('em').textContent = S.words ? 'on' : 'off'; });
  if (!document.fullscreenEnabled) mFull.style.display = 'none';
  mFull.addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); });

  // ── keys ──
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (S.mode === 'gate' && (e.code === 'Enter' || e.code === 'Space') && !enter.disabled) { e.preventDefault(); begin(); return; }
    if (e.code === 'Escape') { if (S.mode === 'intro') skipIntro(); else if (S.menu) closeMenu(); else if (S.stillOn) setStill(false); else if (S.mode === 'flight') openMenu(); return; }
    if (S.mode !== 'flight' && S.mode !== 'warp') return;
    if (e.code === 'KeyF') setStill(!S.stillOn);
    if (e.code === 'KeyH') hud.bare(!hud.root.classList.contains('bare'));
    if (e.code === 'KeyM') { sound.setMuted(!sound.muted); mSound.querySelector('em').textContent = sound.muted ? 'off' : 'on'; }
  });
  $('skip').addEventListener('click', () => skipIntro());

  // ── still: stop time and let the image converge ──
  const stillEl = $('still');
  function setStill(on) {
    if (on && S.mode !== 'flight') return;
    S.stillOn = on; engine.setStill(on); stillEl.hidden = !on; stillEl.classList.remove('done');
    stillEl.querySelector('em').textContent = 'the light is settling';
    hud.bare(on); input.enabled = !on && !S.menu && S.mode === 'flight';
  }

  // ── travel ──
  function travel(id, portalPos) {
    if (S.mode !== 'flight' || id === S.id) return;
    if (S.stillOn) setStill(false);
    let center = [0.5, 0.5];
    if (portalPos) { const v = portalPos.clone().project(camera); if (v.z < 1) center = [v.x * 0.5 + 0.5, v.y * 0.5 + 0.5]; }
    S.mode = 'warp'; input.enabled = false; flight.autopilot = null; hud.setTarget(null);
    S.warp = { to: id, from: S.id, t: 0, phase: 'out', center, realm: null };
    sound.warp(1.25); hud.clearHint();
    getRealm(id).then((r) => { if (S.warp && S.warp.to === id) S.warp.realm = r; }).catch((e) => { console.error(e); S.warp.failed = true; });
  }
  hud.onPick = (it) => {
    if (S.mode !== 'flight') return;
    sound.tick_ui();
    if (it.kind === 'portal') {
      flight.autopilot = { position: it.portal.position.clone(), radius: it.portal.radius, onArrive: () => travel(it.portal.to, it.portal.position) };
    } else {
      const b = it.body;
      const tgt = () => { const p = typeof b.position === 'function' ? b.position() : b.position; const d = flight.pos.clone().sub(p).normalize(); return p.clone().addScaledVector(d, (b.radius || 1) * 2.6); };
      flight.autopilot = { position: tgt(), radius: (b.radius || 1) * 0.8, onArrive: () => hud.setTarget(null), update: tgt };
    }
    hud.setTarget(it);
  };

  // ── intro ──
  function beginIntro(from) {
    sound.bedOff(1.5); sound.stopIntro(0.3);
    if (S.stillOn) setStill(false);
    S.mode = 'intro'; input.enabled = false; hud.show(false); hud.clearSubs(); hud.title(false);
    document.body.classList.remove('flying');
    S.est = null; S.descendReady = false;
    getRealm('genesis').then((g) => { attach(g, 'genesis'); S.introRealm = g; vessel.group.visible = vessel.world.visible = false; dust.visible = false; });
    const clock = sound.running ? sound.startIntro(from) : null;
    S.perfIntro = performance.now() / 1000 - from;
    S.audioIntro = !!clock;
    $('skip').hidden = false;
  }
  function introTime() {
    if (S.audioIntro && sound.intro && sound.running) return sound.introTime();
    return performance.now() / 1000 - S.perfIntro;
  }
  function begin() {
    if (S.mode !== 'gate') return;
    enter.disabled = true;
    sound.resume().catch(() => {}).finally(() => {
      gate.classList.add('gone');
      const t0 = qs.has('t') ? +qs.get('t') : CUE.start;
      if (qs.get('realm') && REALMS[qs.get('realm')]) startFlight(qs.get('realm'));
      else beginIntro(t0);
      warmNext();
    });
  }
  enter.addEventListener('click', begin);
  if (qs.has('auto')) setTimeout(begin, 50);

  function skipIntro() {
    if (S.mode !== 'intro') return;
    sound.stopIntro(0.6);
    startFlight('galaxy', true);
  }
  async function startFlight(id, fromIntro) {
    S.mode = 'loading';
    const r = await getRealm(id);
    if (fromIntro && S.id === id && S.est && S.est !== 'pending') settle(r, id);   // the craft is already here
    else arrive(r, id, fromIntro ? 'genesis' : null);
    S.mode = 'flight'; input.enabled = !S.menu;
    $('skip').hidden = true; hud.title(false); hud.clearSubs();
    hud.show(true); document.body.classList.add('flying'); document.body.classList.remove('lb');
    const T = realmTitle(id); hud.setPlace(T.title, T.gloss, 6);
    sound.setBed(id, { fadeIn: fromIntro ? 3 : 5 });
    if (r.setCoreFlare) r.setCoreFlare(0);
    if (!S.hinted) {
      S.hinted = true;
      setTimeout(() => hud.hint(device.touch
        ? 'left thumb steers · right thumb looks · hold <b>▲</b> to soar · tap a ◇ to travel'
        : 'steer with the cursor · hold <b>space</b> to soar · drag to look · click a ◇ to travel', 9), 1800);
    }
  }

  // ── the frame ──
  let last = performance.now(), refresh = 16.7, frames = 0, acc = 0;
  const post = {};
  const ctxFor = (extra) => ({ camera, vessel: flight.state, dt: 0, ...extra });
  const vesselState = () => ({ ...flight.state, quaternion: flight.qBase, bank: -flight.bank / 0.62, time: S.clock });

  function frameIntro(dt) {
    const t = introTime();
    const genesis = S.introRealm;
    if (!genesis) return null;
    hud.subs(t, NARRATION);
    const letter = letterFor(camera.aspect) * (1 - ss(80.5, 83, t));
    document.body.classList.toggle('lb', letter > 0.02);
    if (t < CUE.handoff) {
      const ctx = ctxFor({ dt, intro: true });
      if (genesis.setTime) genesis.setTime(t, ctx);
      const c = genesis.cameraAt ? genesis.cameraAt(t) : null;
      if (c) {
        camera.position.copy(c.position); camera.up.copy(c.up || Y); camera.lookAt(c.target);
        if (c.fov && camera.fov !== c.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
      } else {
        const p = genesis.presets[0]; camera.position.fromArray(p.pos); camera.lookAt(new THREE.Vector3().fromArray(p.target));
      }
      camera.updateMatrixWorld(true);
      genesis.update(dt, t, ctx);
      return { realm: genesis, post: mergePost(genesis.post(t, ctx), { letter }) };
    }
    // the galaxy, revealed
    const G = cache.has('galaxy') ? S.galaxyNow : null;
    if (!S.est) {
      S.est = 'pending';
      getRealm('galaxy').then((g) => {
        S.galaxyNow = g; attach(g, 'galaxy');
        const sp = g.enter('genesis') || {};
        flight.spawn(sp.position || new THREE.Vector3(0, 0, 10), sp.forward || new THREE.Vector3(0, 0, -1), sp.up);
        if (vessel.resetTrails) vessel.resetTrails();
        flight.speed = 0;
        rig.snap(flight, g.flight);
        try { vessel.setEnvironment(envFor(g, 'galaxy', flight.pos), g.keyLight); } catch (e) { console.warn(e); }
        S.est = establishing(g);
      });
    }
    if (!G || S.est === 'pending') return { realm: genesis, post: mergePost(genesis.post(CUE.handoff - 0.01, ctxFor({})), { flash: 1, letter }) };
    // the craft idles, then begins to glide as the camera arrives
    const glide = ss(CUE.descend + 3, CUE.land, t);
    flight.update(dt, { steerX: 0, steerY: 0, roll: 0, boost: 0, slow: 1 - glide, source: 'none' }, G.flight, G);
    vessel.update(dt, vesselState());
    rig.update(dt, flight, G.flight, { dx: 0, dy: 0, active: false }, 0);
    S.chase.pos.copy(camera.position); S.chase.target.copy(rig.target); S.chase.up.copy(camera.up); S.chase.fov = camera.fov; S.chase.focus.copy(flight.pos);
    revealCamera(t, S.est, S.chase, S.cine);
    camera.position.copy(S.cine.pos); camera.up.copy(S.cine.up); camera.lookAt(S.cine.target);
    if (Math.abs(camera.fov - S.cine.fov) > 0.01) { camera.fov = S.cine.fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld(true);
    if (G.setCoreFlare) G.setCoreFlare(coreFlare(t));
    const ctx = ctxFor({ dt, intro: true });
    G.update(dt, S.clock, ctx);
    dust.update(camera.position, flight.vel, S.clock, { box: G.dustBox || 60, amount: 0 });
    hud.title(t >= CUE.titleIn && t < CUE.titleOut);
    if (t > 76 && !S.bedStarted) { S.bedStarted = true; sound.setBed('galaxy', { fadeIn: 6 }); }
    if (t >= CUE.land) { S.bedStarted = false; startFlight('galaxy', true); }
    const flash = t < CUE.handoff + 2 ? Math.pow(1 - clamp01((t - CUE.handoff) / 1.8), 2) : 0;
    return { realm: G, post: mergePost(G.post(S.clock, ctx), { letter, flash: Math.max(flash, 0) }) };
  }

  function frameFlight(dt) {
    const r = S.realm;
    const frozen = S.stillOn;
    const I = input.poll(dt);
    if (I.menu) S.menu ? closeMenu() : openMenu();
    if (I.confirm) { const f = hud.marks.find((m) => m.el.classList.contains('focus')); if (f) hud.onPick(f.it); }
    if (!frozen) {
      if (flight.autopilot && flight.autopilot.update) flight.autopilot.position.copy(flight.autopilot.update());
      if (S.mode === 'warp' && S.warp.phase === 'out') { I.boost = 1; I.steerX *= 0.2; I.steerY *= 0.2; }
      flight.update(dt, I, r.flight, r);
      vessel.update(dt, vesselState());
    }
    const look = input.takeLook(), zoom = input.takeZoom();
    if (frozen) {
      // compose the still: looking around restarts the settling
      const moving = look.active || Math.abs(look.dx) + Math.abs(look.dy) > 1e-7 || Math.abs(zoom) > 1e-7;
      rig.update(moving ? Math.max(dt, 1 / 60) : 0, flight, r.flight, look, zoom, true);
      if (moving) { engine.accN = 0; stillEl.classList.remove('done'); stillEl.querySelector('em').textContent = 'the light is settling'; }
    } else rig.update(dt, flight, r.flight, look, zoom);
    // warp lens
    let W = null;
    if (S.mode === 'warp') W = stepWarp(dt);
    const ctx = ctxFor({ dt: frozen ? 0 : dt });
    if (!frozen) r.update(dt, S.clock, ctx);
    const sp = r.flight.speedScale ? r.flight.speedScale(flight.pos) : 1;
    const rel = flight.speed / Math.max(1e-3, r.flight.cruise * sp);
    dust.update(camera.position, flight.vel, S.clock, { box: (r.dustBox || 60), tint: r.dustTint || null, amount: frozen ? 0 : (r.dustAmount ?? 0.3) * ss(0.25, 1.4, rel) });
    // portals
    if (S.mode === 'flight' && !frozen) {
      for (const p of r.portals || []) {
        const d = flight.pos.distanceTo(p.position);
        if (!S.armed.has(p)) { if (d > p.radius * 1.4) S.armed.add(p); continue; }
        if (d < p.radius) { travel(p.to, p.position); break; }
      }
      if (I.active) { S.flownFor += dt; if (S.flownFor > 6) hud.clearHint(); }
    }
    hud.update(dt, camera, { cursor: input.cursor, touch: input.touchMode, flying: S.mode === 'flight' && !S.menu });
    const red = r.redshift ? r.redshift(flight.pos) : 1;
    sound.setFlight({ speed01: flight.speed01, boost: flight.boost, active: !frozen, redshift: red });
    sound.tick(flight);
    if (S.stillOn && engine.stillDone && !stillEl.classList.contains('done')) { stillEl.classList.add('done'); stillEl.querySelector('em').textContent = 'the light has settled'; }
    return { realm: r, post: mergePost(r.post(S.clock, ctx), W) };
  }

  function stepWarp(dt) {
    const w = S.warp;
    w.t += dt;
    if (w.phase === 'out') {
      const k = clamp01(w.t / 1.3), k2 = k * k;
      rig.fovExtra = 34 * k2;
      if (k >= 1 && (w.realm || w.failed)) {
        if (w.failed) { S.mode = 'flight'; input.enabled = true; rig.fovExtra = 0; return null; }
        // through
        arrive(w.realm, w.to, w.from);
        sound.arrive(); sound.setBed(w.to, { fadeIn: 3 });
        const T = realmTitle(w.to); hud.setPlace(T.title, T.gloss, 6);
        flight.speed = w.realm.flight.boost * 0.7; flight.boost = 1;
        w.phase = 'in'; w.t = 0;
        return { flash: 1, warp: 0.6, exposure: 2.2 };
      }
      return { warp: 0.9 * k2, warpCenter: w.center, flash: ss(0.62, 1, k), exposure: 1 + 1.6 * k2, streak: 0.05 + 0.25 * k2 };
    }
    const k = clamp01(w.t / 1.7), e = (1 - k) * (1 - k);
    rig.fovExtra = 22 * e;
    if (k >= 1) { S.mode = 'flight'; S.warp = null; rig.fovExtra = 0; input.enabled = !S.menu && !S.stillOn; return null; }
    return { flash: e, warp: 0.6 * e, exposure: 1 + 1.2 * e };
  }

  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  function loop(now) {
    requestAnimationFrame(loop);
    const dtReal = Math.min(0.25, (now - last) / 1000); last = now;
    const dt = Math.min(1 / 20, dtReal);
    if (dtReal < 0.1) { frames++; acc += dtReal; if (frames === 90) { refresh = Math.max(6.9, Math.min(33.4, (acc / frames) * 1000)); } }
    S.clock += S.stillOn ? 0 : dt;
    let F = null;
    if (S.mode === 'intro') F = frameIntro(dt);
    else if (S.mode === 'flight' || S.mode === 'warp') F = frameFlight(dt);
    if (F && F.realm) {
      engine.render(F.realm.scene, camera, F.post, S.clock);
      engine.adapt(dtReal * 1000, refresh);
    }
  }
  requestAnimationFrame(loop);

  // pause with the page
  document.addEventListener('visibilitychange', () => {
    if (!sound.ctx) return;
    if (document.hidden) sound.ctx.suspend().catch(() => {});
    else if (S.mode !== 'gate') sound.ctx.resume().catch(() => {});
  });

  // test hooks
  window.__anima = { S, flight, camera, engine, sound, hud, input, travel: (id) => travel(id), skip: skipIntro };
}
