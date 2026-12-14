// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · input → intent
//  Desktop:  the ship steers toward the cursor (a soft dead zone at the centre),
//            drag to look around, wheel to frame, W/Space/Shift soar, S slow,
//            A/D turn, arrows steer, Q/E roll.
//  Touch:    left thumb is a floating stick, right thumb drags the view, two tiny
//            buttons (soar / slow) sit under the right thumb, pinch to frame.
//  Gamepad:  left stick steers, right stick looks, triggers soar / slow, bumpers roll.
// ─────────────────────────────────────────────────────────────────────────────

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const curve = (v, dz, pow) => {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return Math.sign(v) * Math.pow((a - dz) / (1 - dz), pow);
};

export class Input {
  constructor({ surface, stick, knob, boostBtn, slowBtn, isUI }) {
    this.surface = surface;
    this.stickEl = stick; this.knobEl = knob;
    this.isUI = isUI || (() => false);
    this.enabled = false;           // steering is ignored until flight begins
    this.touchMode = false;
    this.keys = new Set();
    // cursor steering
    this.cursor = { x: 0, y: 0, inside: false, moved: 0 };
    this.cursorSteer = { x: 0, y: 0 };
    // look (accumulated offsets consumed by the rig)
    this.look = { dx: 0, dy: 0, active: false };
    this.zoom = 0;                  // accumulated log-zoom delta
    this.drag = null;               // mouse drag state
    // touch
    this.stick = null;              // { id, ox, oy, x, y }
    this.lookTouch = null;          // { id, x, y }
    this.pinch = null;
    this.touchBoost = 0; this.touchSlow = 0;
    this.lastInput = performance.now();
    this.listeners = [];
    this._bind(boostBtn, slowBtn);
  }

  _on(el, ev, fn, opt) { el.addEventListener(ev, fn, opt); this.listeners.push(() => el.removeEventListener(ev, fn, opt)); }

  _bind(boostBtn, slowBtn) {
    const s = this.surface;
    // keyboard
    this._on(window, 'keydown', (e) => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      this.keys.add(e.code); this.lastInput = performance.now();
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && this.enabled) e.preventDefault();
    });
    this._on(window, 'keyup', (e) => this.keys.delete(e.code));
    this._on(window, 'blur', () => { this.keys.clear(); this.cursor.inside = false; this.touchBoost = this.touchSlow = 0; });

    // mouse / pen
    this._on(s, 'pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      this.touchMode = false;
      this.cursor.x = e.clientX; this.cursor.y = e.clientY; this.cursor.inside = true;
      this.lastInput = performance.now();
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        this.drag.x = e.clientX; this.drag.y = e.clientY;
        this.drag.dist += Math.abs(dx) + Math.abs(dy);
        if (this.drag.dist > 5) {
          this.look.active = true;
          this.look.dx += dx * 0.0042; this.look.dy += dy * 0.0036;
        }
      }
    });
    this._on(s, 'pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button !== 0 && e.button !== 2) return;
      this.drag = { x: e.clientX, y: e.clientY, dist: 0 };
      s.setPointerCapture?.(e.pointerId);
    });
    const endDrag = (e) => {
      if (e.pointerType === 'touch') return;
      this.drag = null; this.look.active = false;
    };
    this._on(s, 'pointerup', endDrag);
    this._on(s, 'pointercancel', endDrag);
    this._on(s, 'pointerleave', (e) => { if (e.pointerType !== 'touch') this.cursor.inside = false; });
    this._on(s, 'contextmenu', (e) => e.preventDefault());
    this._on(s, 'wheel', (e) => {
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.zoom += clamp(d, -240, 240) * 0.0011;
    }, { passive: false });

    // touch
    this._on(s, 'touchstart', (e) => this._touch(e, 'start'), { passive: false });
    this._on(s, 'touchmove', (e) => this._touch(e, 'move'), { passive: false });
    this._on(s, 'touchend', (e) => this._touch(e, 'end'), { passive: false });
    this._on(s, 'touchcancel', (e) => this._touch(e, 'end'), { passive: false });

    const hold = (btn, key) => {
      if (!btn) return;
      const on = (e) => { e.preventDefault(); this[key] = 1; btn.classList.add('on'); this.lastInput = performance.now(); };
      const off = (e) => { e.preventDefault(); this[key] = 0; btn.classList.remove('on'); };
      this._on(btn, 'pointerdown', on);
      this._on(btn, 'pointerup', off);
      this._on(btn, 'pointercancel', off);
      this._on(btn, 'pointerleave', off);
      this._on(btn, 'contextmenu', (e) => e.preventDefault());
    };
    hold(boostBtn, 'touchBoost');
    hold(slowBtn, 'touchSlow');
  }

  _touch(e, phase) {
    this.touchMode = true;
    this.lastInput = performance.now();
    const W = innerWidth, H = innerHeight;
    if (phase === 'start') {
      for (const t of e.changedTouches) {
        if (this.isUI(t.target)) continue;
        e.preventDefault();
        if (t.clientX < W * 0.45 && !this.stick && this.enabled) {
          this.stick = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
          this._showStick(true);
        } else if (!this.lookTouch) {
          this.lookTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
          this.look.active = true;
        } else if (!this.pinch) {
          const a = this.lookTouch;
          this.pinch = { a: a.id, b: t.identifier, d: Math.hypot(t.clientX - a.x, t.clientY - a.y), bx: t.clientX, by: t.clientY };
        }
      }
    } else if (phase === 'move') {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (this.stick && t.identifier === this.stick.id) {
          this.stick.x = t.clientX; this.stick.y = t.clientY;
          // a floating stick: the origin follows a thumb that wanders too far
          const R = 58, dx = this.stick.x - this.stick.ox, dy = this.stick.y - this.stick.oy, d = Math.hypot(dx, dy);
          if (d > R * 1.6) { const k = (d - R * 1.6) / d; this.stick.ox += dx * k; this.stick.oy += dy * k; }
          this._showStick(true);
        } else if (this.lookTouch && t.identifier === this.lookTouch.id) {
          const dx = t.clientX - this.lookTouch.x, dy = t.clientY - this.lookTouch.y;
          this.lookTouch.x = t.clientX; this.lookTouch.y = t.clientY;
          if (!this.pinch) { this.look.dx += dx * 0.0062; this.look.dy += dy * 0.0052; }
        }
        if (this.pinch && (t.identifier === this.pinch.b)) { this.pinch.bx = t.clientX; this.pinch.by = t.clientY; }
      }
      if (this.pinch && this.lookTouch) {
        const d = Math.hypot(this.pinch.bx - this.lookTouch.x, this.pinch.by - this.lookTouch.y);
        if (d > 10 && this.pinch.d > 10) this.zoom += Math.log(this.pinch.d / d) * 1.4;
        this.pinch.d = d;
      }
    } else {
      for (const t of e.changedTouches) {
        if (this.stick && t.identifier === this.stick.id) { this.stick = null; this._showStick(false); }
        if (this.lookTouch && t.identifier === this.lookTouch.id) { this.lookTouch = null; this.look.active = false; this.pinch = null; }
        if (this.pinch && t.identifier === this.pinch.b) this.pinch = null;
      }
    }
  }

  _showStick(on) {
    if (!this.stickEl) return;
    if (!on) { this.stickEl.classList.remove('on'); this.knobEl.style.transform = 'translate(-50%, -50%)'; return; }
    const s = this.stick;
    this.stickEl.classList.add('on');
    this.stickEl.style.left = s.ox + 'px'; this.stickEl.style.top = s.oy + 'px';
    const R = 58, dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
    this.knobEl.style.transform = `translate(calc(-50% + ${dx * k}px), calc(-50% + ${dy * k}px))`;
  }

  // consume look/zoom deltas (the rig integrates them)
  takeLook() { const r = { dx: this.look.dx, dy: this.look.dy, active: this.look.active }; this.look.dx = 0; this.look.dy = 0; return r; }
  takeZoom() { const z = this.zoom; this.zoom = 0; return z; }

  // the steering intent for this frame
  poll(dt) {
    const k = this.keys;
    const I = { steerX: 0, steerY: 0, roll: 0, boost: 0, slow: 0, active: false, source: 'none', confirm: false, menu: false };
    // keyboard
    const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
    const kr = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    const kb = k.has('KeyW') || k.has('Space') || k.has('ShiftLeft') || k.has('ShiftRight');
    const ks = k.has('KeyS') || k.has('ControlLeft') || k.has('ControlRight');
    I.steerX += kx; I.steerY += ky; I.roll += kr; I.boost = kb ? 1 : 0; I.slow = ks ? 1 : 0;
    if (kx || ky || kr) I.source = 'keys';

    // cursor steering (desktop): offset from the centre, inside a round field
    if (!this.touchMode && this.cursor.inside && !this.look.active && this.enabled) {
      const W = innerWidth, H = innerHeight, R = Math.min(W, H) * 0.34;
      let x = (this.cursor.x - W / 2) / R, y = -(this.cursor.y - H / 2) / R;
      const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      const m = curve(Math.min(1, l), 0.07, 1.35), a = l > 1e-5 ? m / Math.min(1, l) : 0;
      this.cursorSteer.x = x * a; this.cursorSteer.y = y * a;
    } else {
      const f = Math.exp(-dt * 6);
      this.cursorSteer.x *= f; this.cursorSteer.y *= f;
    }
    if (!this.touchMode) { I.steerX += this.cursorSteer.x; I.steerY += this.cursorSteer.y; if (Math.hypot(this.cursorSteer.x, this.cursorSteer.y) > 0.02) I.source = I.source === 'none' ? 'mouse' : I.source; }

    // touch stick
    if (this.stick) {
      const R = 58;
      let x = (this.stick.x - this.stick.ox) / R, y = -(this.stick.y - this.stick.oy) / R;
      const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      const m = curve(Math.min(1, l), 0.1, 1.25), a = l > 1e-5 ? m / Math.min(1, l) : 0;
      I.steerX += x * a; I.steerY += y * a; I.source = 'touch';
    }
    I.boost = Math.max(I.boost, this.touchBoost); I.slow = Math.max(I.slow, this.touchSlow);

    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const ax = (i) => p.axes[i] || 0, bt = (i) => (p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0);
      const lx = curve(ax(0), 0.14, 1.4), ly = curve(-ax(1), 0.14, 1.4);
      const rx = curve(ax(2), 0.14, 1.6), ry = curve(ax(3), 0.14, 1.6);
      if (lx || ly) { I.steerX += lx; I.steerY += ly; I.source = 'pad'; }
      if (rx || ry) { this.look.dx += rx * dt * 2.6; this.look.dy += ry * dt * 2.0; this._padLook = true; }
      else if (this._padLook) { this._padLook = false; }
      I.boost = Math.max(I.boost, bt(7)); I.slow = Math.max(I.slow, bt(6));
      I.roll += bt(5) - bt(4);
      if (bt(0) > 0.5 && !this._padA) I.confirm = true;
      if (bt(9) > 0.5 && !this._padStart) I.menu = true;
      this._padA = bt(0) > 0.5; this._padStart = bt(9) > 0.5;
      if (lx || ly || rx || ry || bt(7) || bt(6)) this.lastInput = performance.now();
    }
    if (this._padLook) this.look.active = true;
    else if (!this.drag && !this.lookTouch) this.look.active = false;

    I.steerX = clamp(I.steerX, -1, 1); I.steerY = clamp(I.steerY, -1, 1); I.roll = clamp(I.roll, -1, 1);
    I.active = Math.abs(I.steerX) > 0.04 || Math.abs(I.steerY) > 0.04 || Math.abs(I.roll) > 0.04 || I.boost > 0 || I.slow > 0;
    if (!this.enabled) { I.steerX = I.steerY = I.roll = 0; I.boost = I.slow = 0; I.active = false; }
    return I;
  }

  dispose() { this.listeners.forEach((f) => f()); this.listeners = []; }
}
