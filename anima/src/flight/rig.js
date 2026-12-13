// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the chase camera
//  Rigid in translation (no rubber band at speed), soft in rotation, so turns
//  swing the frame and show the craft carving its bank. Boost breathes the lens
//  wider and pulls back; drag to look around and it glides home when released.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

const _v = new THREE.Vector3(), _t = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Rig {
  constructor(camera) {
    this.cam = camera;
    this.q = new THREE.Quaternion();
    this.yaw = 0; this.pitch = 0;      // look offsets (radians)
    this.zoom = 1;                     // framing distance multiplier
    this.fovBase = 56;
    this.fov = 56;
    this.pull = 0;                     // smoothed boost pull-back
    this.lookHold = 0;
    this.shake = 0;
    this.target = new THREE.Vector3();
    this.fovExtra = 0;                 // added by warps
    this.bt = 0;                       // breath clock (stops when time stops)
  }

  snap(flight, tuning) {
    _q.setFromAxisAngle(_v.set(0, 0, 1), flight.bank * 0.3);
    this.q.copy(flight.qBase).multiply(_q);
    this.yaw = this.pitch = 0; this.pull = flight.boost; this.fov = this.fovBase;
    this.update(0, flight, tuning, { dx: 0, dy: 0, active: false }, 0);
  }

  update(dt, flight, tuning, look, zoomDelta, hold = false) {
    // look offsets: integrate while held, glide home after (unless composing a still)
    this.bt += dt;
    if (look.active) { this.yaw -= look.dx; this.pitch -= look.dy; this.lookHold = 0.35; }
    else {
      this.yaw -= look.dx; this.pitch -= look.dy;
      this.lookHold = Math.max(0, this.lookHold - dt);
      if (this.lookHold <= 0 && !hold) { const k = Math.exp(-dt * 1.9); this.yaw *= k; this.pitch *= k; }
    }
    this.yaw = ((this.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    this.pitch = clamp(this.pitch, -1.25, 1.25);
    if (zoomDelta) this.zoom = clamp(this.zoom * Math.exp(zoomDelta), 0.55, 4.0);

    // follow the craft's orientation with a little lag; keep only a third of its bank
    _q.setFromAxisAngle(_v.set(0, 0, 1), flight.bank * 0.3);
    _q2.copy(flight.qBase).multiply(_q);
    if (dt > 0) this.q.slerp(_q2, ease(4.6, dt)); else this.q.copy(_q2);

    this.pull += (flight.boost - this.pull) * ease(dt > 0 ? 2.2 : 60, dt || 1);
    const slow = flight.slow || 0;
    // portrait screens: step back and widen a little so the craft does not fill the frame
    const portrait = Math.max(0, 1 - this.cam.aspect);
    this.fovBase = 56 + 20 * portrait;
    const dist = tuning.camDist * this.zoom * (1 + 0.2 * this.pull - 0.08 * slow) * (1 + 0.7 * portrait);
    const height = tuning.camHeight * this.zoom * (1 + 0.05 * this.pull);

    // look rotation around the craft
    _e.set(this.pitch * 0.85, this.yaw, 0);
    _q.setFromEuler(_e);
    _q2.copy(this.q).multiply(_q);

    // a breath of drift so the frame is never dead still
    const t = this.bt;
    const bx = Math.sin(t * 0.37) * 0.012 + Math.sin(t * 0.83 + 1.3) * 0.006;
    const by = Math.sin(t * 0.29 + 2.1) * 0.01 + Math.sin(t * 0.71) * 0.005;

    _v.set(bx * dist, height + by * dist, dist).applyQuaternion(_q2);
    this.cam.position.copy(flight.pos).add(_v);
    _t.set(0, height * 0.32, -dist * 1.6).applyQuaternion(_q2);
    this.target.copy(flight.pos).add(_t);
    this.cam.up.set(0, 1, 0).applyQuaternion(_q2);
    this.cam.lookAt(this.target);

    // lens: wider at speed, a touch longer when slow
    const fovT = this.fovBase + 13 * this.pull - 4 * slow + this.fovExtra;
    this.fov += (fovT - this.fov) * (dt > 0 ? ease(this.fovExtra > 0.5 ? 9 : 3, dt) : 1);
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
    this.cam.updateMatrixWorld(true);
  }
}
