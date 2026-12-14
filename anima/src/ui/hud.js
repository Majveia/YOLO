// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the quiet interface
//  Tiny diamonds for gateways, tiny circles for worlds; their names appear only
//  when you look toward them. A place name when you arrive. Words for the voice.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const _v = new THREE.Vector3();

export class HUD {
  constructor() {
    this.root = $('hud'); this.marksEl = $('marks'); this.place = $('place'); this.hintEl = $('hint');
    this.reticle = $('reticle'); this.subsEl = $('subs'); this.titleEl = $('title');
    this.marks = []; this.placeTimer = 0; this.hintTimer = 0; this.onPick = null;
    this.target = null; this.lines = new Map(); this.revealAll = 0;
  }
  show(on) { this.root.classList.toggle('on', on); }
  bare(on) { this.root.classList.toggle('bare', on); }

  // ── place name ──
  setPlace(title, gloss, hold = 5) {
    this.place.querySelector('.t').textContent = title || '';
    this.place.querySelector('.g').textContent = gloss || '';
    this.place.classList.add('on'); this.placeTimer = hold;
  }
  hint(html, hold = 7) { this.hintEl.innerHTML = html; this.hintEl.classList.add('on'); this.hintTimer = hold; }
  clearHint() { this.hintTimer = 0; this.hintEl.classList.remove('on'); }

  // ── markers ──
  setMarks(items) {
    this.marksEl.textContent = ''; this.marks = []; this.target = null;
    for (const it of items) {
      const el = document.createElement('div');
      el.className = 'mk ' + (it.kind || 'portal');
      el.innerHTML = '<span class="d"></span><span class="chev"></span><span class="lab"><span class="t"></span><span class="g"></span></span><span class="hit"></span>';
      el.querySelector('.lab .t').textContent = it.label || '';
      el.querySelector('.lab .g').textContent = it.gloss || '';
      const hit = el.querySelector('.hit');
      hit.title = it.label || '';
      hit.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.onPick && this.onPick(it); });
      hit.addEventListener('pointerenter', () => el.classList.add('hover'));
      hit.addEventListener('pointerleave', () => el.classList.remove('hover'));
      this.marksEl.appendChild(el);
      this.marks.push({ it, el, x: -1e4, y: -1e4, chev: el.querySelector('.chev') });
    }
    this.revealAll = 4.5;
  }
  setTarget(it) { this.target = it; for (const m of this.marks) m.el.classList.toggle('target', m.it === it); }

  update(dt, camera, opts = {}) {
    if (this.placeTimer > 0) { this.placeTimer -= dt; if (this.placeTimer <= 0) this.place.classList.remove('on'); }
    if (this.hintTimer > 0) { this.hintTimer -= dt; if (this.hintTimer <= 0) this.hintEl.classList.remove('on'); }
    if (this.revealAll > 0) this.revealAll -= dt;
    const W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2;
    const inset = 30, ax = cx - inset, ay = cy - inset - 6;
    camera.updateMatrixWorld();
    for (const m of this.marks) {
      const p = typeof m.it.position === 'function' ? m.it.position() : m.it.position;
      _v.copy(p).applyMatrix4(camera.matrixWorldInverse);
      const behind = _v.z > -1e-6;
      let x, y, edge = false, focus = false;
      if (!behind) {
        const vz = -_v.z;
        _v.applyMatrix4(camera.projectionMatrix);
        x = cx + _v.x * cx; y = cy - _v.y * cy;
        if (x < inset || x > W - inset || y < inset + 6 || y > H - inset - 6) edge = true;
        // look toward it and its name appears
        const ang = Math.hypot(x - cx, y - cy) / Math.min(W, H);
        focus = !edge && (ang < 0.16 || this.revealAll > 0);
        if (m.it.radius && vz < m.it.radius * 1.2) { m.el.style.opacity = '0'; } else m.el.style.opacity = '';
      }
      if (behind || edge) {
        // pin to the frame edge, pointing the way to turn
        let dx = behind ? _v.x : (x - cx), dy = behind ? -_v.y : (y - cy);
        if (behind && Math.abs(dx) + Math.abs(dy) < 1e-6) dx = 1;
        const k = Math.min(ax / Math.max(1e-6, Math.abs(dx)), ay / Math.max(1e-6, Math.abs(dy)));
        x = cx + dx * k; y = cy + dy * k; edge = true;
        m.chev.style.transform = `rotate(${Math.atan2(dy, dx) + Math.PI / 4}rad)`;
        m.el.style.opacity = '';
      }
      // ease the motion a little so markers glide
      if (m.x < -9e3) { m.x = x; m.y = y; } else { const k = edge ? 0.25 : 1; m.x += (x - m.x) * k; m.y += (y - m.y) * k; }
      m.el.style.transform = `translate3d(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px, 0)`;
      m.el.classList.toggle('edge', edge);
      m.el.classList.toggle('focus', focus);
      m.edge = edge; m.focus = focus;
    }
    // names never sit on top of one another: the chosen, the hovered, then whatever is nearest the gaze
    // keeps its words; a name that would collide with one already placed waits its turn
    const pri = (m) => (m.it === this.target ? -2e6 : m.el.classList.contains('hover') ? -1e6 : 0) + Math.hypot(m.x - cx, m.y - cy);
    const shown = this.marks.filter((m) => !m.edge && m.el.style.opacity !== '0' && (m.focus || m.it === this.target || m.el.classList.contains('hover')));
    shown.sort((a, b) => pri(a) - pri(b));
    const placed = [];
    for (const m of this.marks) m.muted = false;
    for (const m of shown) {
      if (!m.lw) { const l = m.el.querySelector('.lab'); m.lw = (l && l.offsetWidth) || 140; m.lh = (l && l.offsetHeight) || 34; }
      const r = [m.x - m.lw / 2 - 8, m.y + 8, m.x + m.lw / 2 + 8, m.y + 17 + m.lh];
      if (placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) { m.muted = true; continue; }
      placed.push(r);
    }
    for (const m of this.marks) m.el.classList.toggle('muted', m.muted);
    // reticle: where the cursor steers
    if (opts.cursor && opts.cursor.inside && !opts.touch && opts.flying) {
      this.reticle.classList.add('on');
      this.reticle.style.transform = `translate3d(${opts.cursor.x}px, ${opts.cursor.y}px, 0)`;
    } else this.reticle.classList.remove('on');
  }

  // ── the voice, word by word ──
  showLine(L, idx) {
    let el = this.lines.get(idx);
    if (!el) {
      el = document.createElement('span'); el.className = 'ln';
      L.words.forEach((w, i) => { const s = document.createElement('span'); s.className = 'w'; s.textContent = w[0]; el.appendChild(s); if (i < L.words.length - 1) el.appendChild(document.createTextNode(' ')); });
      this.subsEl.textContent = ''; this.subsEl.appendChild(el); this.lines.clear(); this.lines.set(idx, el);
      requestAnimationFrame(() => el.classList.add('on'));
    }
    return el;
  }
  subs(t, NARRATION) {
    let active = -1;
    for (let i = 0; i < NARRATION.length; i++) {
      const L = NARRATION[i], end = L.cue + (L.fileEnd - L.fileStart);
      if (t >= L.cue - 0.25 && t < end + 1.1) active = i;
    }
    if (active < 0) { for (const el of this.lines.values()) el.classList.remove('on'); return; }
    const L = NARRATION[active], el = this.showLine(L, active), local = t - L.cue;
    el.classList.toggle('on', t < L.cue + (L.fileEnd - L.fileStart) + 0.9);
    const ws = el.querySelectorAll('.w');
    L.words.forEach((w, i) => ws[i] && ws[i].classList.toggle('lit', local >= w[1] - 0.06));
  }
  clearSubs() { this.subsEl.textContent = ''; this.lines.clear(); }
  title(on) { this.titleEl.classList.toggle('on', on); }
}
