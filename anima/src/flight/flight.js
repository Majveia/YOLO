// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · flight
//  A heading-and-up flight model that never tumbles: the craft always glides
//  forward, turns carve with inertia and bank, and it rights itself gently
//  toward the realm's "up" unless you roll on purpose. Autopilot steers the
//  same controls, so its motion is indistinguishable from a good pilot's.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Flight {
  constructor() {
    this.pos = new THREE.Vector3();
    this.f = new THREE.Vector3(0, 0, -1);      // heading
    this.u = new THREE.Vector3(0, 1, 0);       // up (orthogonal to f)
    this.r = new THREE.Vector3(1, 0, 0);       // right
    this.vel = new THREE.Vector3();
    this.speed = 0;
    this.yawRate = 0; this.pitchRate = 0; this.rollRate = 0;
    this.bank = 0;                             // visual roll (radians)
    this.boost = 0; this.slow = 0;             // smoothed 0..1
    this.refUp = new THREE.Vector3(0, 1, 0);
    this.levelHold = 0;                        // seconds of no auto-level after a manual roll
    this.qBase = new THREE.Quaternion();       // heading + up, no visual bank
    this.q = new THREE.Quaternion();           // with bank (the ship's transform)
    this.autopilot = null;                     // { position: Vector3, radius, onArrive }
    this.speed01 = 1;
    this.scaleNow = 1;
  }

  spawn(position, forward, up) {
    this.pos.copy(position);
    this.f.copy(forward).normalize();
    const ref = up ? _v.copy(up) : _v.copy(this.refUp);
    this.u.copy(ref).addScaledVector(this.f, -ref.dot(this.f));
    if (this.u.lengthSq() < 1e-6) this.u.set(0, 0, 1).addScaledVector(this.f, -this.f.z);
    this.u.normalize();
    this.r.crossVectors(this.f, this.u).normalize();
    this.yawRate = this.pitchRate = this.rollRate = this.bank = 0;
    this.vel.set(0, 0, 0); this.speed = 0; this.boost = 0; this.slow = 0;
    this.autopilot = null;
    this._compose();
  }

  // rotate heading and up around an axis
  _rot(axis, angle) {
    if (!angle) return;
    _q.setFromAxisAngle(axis, angle);
    this.f.applyQuaternion(_q); this.u.applyQuaternion(_q);
  }

  _compose() {
    // orthonormalise
    this.f.normalize();
    this.u.addScaledVector(this.f, -this.u.dot(this.f)).normalize();
    this.r.crossVectors(this.f, this.u).normalize();
    // the ship's local axes: +X right, +Y up, −Z forward
    _w.copy(this.f).negate();
    _m.makeBasis(this.r, this.u, _w);
    this.qBase.setFromRotationMatrix(_m);
    _q.setFromAxisAngle(_v.set(0, 0, 1), this.bank);
    this.q.copy(this.qBase).multiply(_q);
  }

  // steer toward a world-space point; returns the steering intent
  _autosteer(I, tuning) {
    const ap = this.autopilot;
    _v.copy(ap.position).sub(this.pos);
    const dist = _v.length();
    _v.divideScalar(dist || 1);
    const x = _v.dot(this.r), y = _v.dot(this.u), z = _v.dot(this.f);
    const ax = Math.atan2(x, Math.max(z, -1)), ay = Math.atan2(y, Math.hypot(x, z));
    I.steerX = clamp(ax * 1.6, -1, 1);
    I.steerY = clamp(ay * 1.6, -1, 1);
    const aligned = z > 0.96;
    const far = dist > (ap.radius || 1) * 6 + tuning.cruise * 3;
    I.boost = aligned && far ? 1 : 0;
    I.slow = !far && z < 0.5 ? 0.6 : 0;
    return dist;
  }

  update(dt, I, tuning, realm) {
    if (dt <= 0) { this._compose(); return; }
    const scale = tuning.speedScale ? tuning.speedScale(this.pos) : 1;
    this.scaleNow = scale;

    // autopilot (any real steering cancels it)
    if (this.autopilot) {
      if (I.source !== 'none' && (Math.abs(I.steerX) > 0.25 || Math.abs(I.steerY) > 0.25)) this.autopilot = null;
      else {
        const dist = this._autosteer(I, tuning);
        if (dist < (this.autopilot.radius || 1) * 0.9) { const cb = this.autopilot.onArrive; this.autopilot = null; cb && cb(); }
      }
    }

    // throttle
    this.boost += (I.boost - this.boost) * ease(I.boost > this.boost ? 1.6 : 1.1, dt);
    this.slow += (I.slow - this.slow) * ease(2.4, dt);

    // turn rates (a little heavier at speed), carving with inertia
    const weight = 1 - 0.28 * this.boost;
    const maxYaw = 1.55 * weight, maxPitch = 1.2 * weight;
    this.yawRate += (-I.steerX * maxYaw - this.yawRate) * ease(5.5, dt);
    this.pitchRate += (I.steerY * maxPitch - this.pitchRate) * ease(5.5, dt);
    this.rollRate += (I.roll * 2.4 - this.rollRate) * ease(7, dt);
    this._rot(this.u, this.yawRate * dt);
    this.r.crossVectors(this.f, this.u).normalize();
    this._rot(this.r, this.pitchRate * dt);
    if (Math.abs(this.rollRate) > 1e-4) { this._rot(this.f, this.rollRate * dt); }
    if (Math.abs(I.roll) > 0.05) this.levelHold = 2.2; else this.levelHold = Math.max(0, this.levelHold - dt);

    // right itself toward the realm's up, unless flying along it or rolling
    if (this.levelHold <= 0) {
      _v.copy(this.refUp).addScaledVector(this.f, -this.refUp.dot(this.f));
      const l = _v.length();
      if (l > 0.18) {
        _v.divideScalar(l);
        const k = ease(0.9 * clamp((l - 0.18) / 0.4, 0, 1), dt);
        this.u.lerp(_v, k);
      }
    }

    // bank into turns (visual), plus a breath of sway at rest
    const bankTarget = clamp(this.yawRate * 0.62, -1.0, 1.0) + Math.sin(performance.now() * 0.00042) * 0.025;
    this.bank += (bankTarget - this.bank) * ease(3.2, dt);
    this._compose();

    // speed
    const boostMul = Math.max(1, tuning.boost / tuning.cruise);
    let target = tuning.cruise * (1 + (boostMul - 1) * this.boost) * (1 - 0.86 * this.slow) * scale;
    this.speed += (target - this.speed) * ease(this.speed < target ? (tuning.accel || 2.2) * (0.6 + this.boost) : 2.6, dt);
    // velocity carves behind the heading a little (drift), tighter when slow
    _v.copy(this.f).multiplyScalar(this.speed);
    this.vel.lerp(_v, ease(4.2 - 1.4 * this.boost, dt));
    this.pos.addScaledVector(this.vel, dt);
    if (realm && realm.constrain) {
      const c = realm.constrain(this.pos);
      if (c && c !== this.pos) this.pos.copy(c);
    }
    this.speed01 = clamp((1 - 0.86 * this.slow) + (boostMul > 1 ? this.boost : 0), 0, 2);
  }

  get state() {
    return {
      position: this.pos, quaternion: this.q, velocity: this.vel, forward: this.f, up: this.u,
      speed01: this.speed01, boost: this.boost, bank: clamp(this.bank, -1, 1), speed: this.speed,
    };
  }
}
