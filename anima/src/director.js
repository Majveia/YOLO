// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · the director
//  The intro's timeline. Genesis drives itself (setTime / cameraAt / post) until
//  the hand-off into light at 62 s; then the galaxy is revealed: a pull-back from
//  the blazing core to a three-quarter view, the eye opening on "eyes", and a
//  long descent through the disk to the waiting craft, where control is given.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

export const CUE = {
  start: 0.6, bang: 12.07, light: 31.0, born: 51.22,
  handoff: 62.0, visitor: 64.0, eyes: 70.54, home: 74.0,
  titleIn: 74.8, titleOut: 80.6, descend: 74.4, land: 83.0,
};

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const sm = (t) => t * t * t * (t * (t * 6 - 15) + 10);            // smootherstep
const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);

export function letterFor(aspect) { return aspect > 1.15 ? 0.12 * clamp01((aspect - 1.15) / 0.55) : 0; }

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion();
function slerpDir(out, a, b, t) {
  const d = THREE.MathUtils.clamp(a.dot(b), -1, 1), ang = Math.acos(d);
  if (ang < 1e-4) return out.copy(b);
  _c.crossVectors(a, b); if (_c.lengthSq() < 1e-10) _c.set(0, 1, 0); _c.normalize();
  _q.setFromAxisAngle(_c, ang * t);
  return out.copy(a).applyQuaternion(_q);
}

// The galaxy's establishing view: prefer the builder's own preset
export function establishing(galaxy) {
  const R = galaxy.radius || galaxy.R || 1200;
  const p = (galaxy.presets || []).find((x) => /establish|intro|eye|open|hero/i.test(x.name));
  if (p) return { pos: new THREE.Vector3().fromArray(p.pos), target: new THREE.Vector3().fromArray(p.target), fov: p.fov ?? 50, R };
  const d = 2.2 * R, e = THREE.MathUtils.degToRad(35);
  return { pos: new THREE.Vector3(0, d * Math.sin(e), d * Math.cos(e)), target: new THREE.Vector3(0, -R * 0.06, 0), fov: 50, R };
}

// t: intro seconds (≥ handoff). E: establishing(); chase: the rig's live pose {pos, target, up, fov}
export function revealCamera(t, E, chase, out) {
  const center = E.target;
  _a.copy(E.pos).sub(center); const dE = _a.length(); const dirE = _a.normalize().clone();
  const yAxis = _b.set(0, 1, 0);
  if (t < CUE.descend) {
    // A: out of the core (62 → 67.5), B: the slow drift while the eye opens (→ descend)
    const sA = clamp01((t - CUE.handoff) / 5.5), sB = clamp01((t - CUE.handoff - 5.5) / (CUE.descend - CUE.handoff - 5.5));
    const d0 = E.R * 0.03;
    const d = Math.exp(THREE.MathUtils.lerp(Math.log(d0), Math.log(dE), easeOutQuart(sA))) * (1 - 0.05 * sB);
    const az = 0.42 * Math.pow(1 - sA, 2) - 0.07 * sB;
    const elev = 0.1 * Math.pow(1 - sA, 3);
    _q.setFromAxisAngle(yAxis, az); const dir = dirE.clone().applyQuaternion(_q);
    dir.y += elev; dir.normalize();
    out.pos.copy(center).addScaledVector(dir, d);
    out.target.copy(center);
    out.up.set(0, 1, 0);
    out.fov = THREE.MathUtils.lerp(64, E.fov, easeOutQuart(sA));
    return out;
  }
  // C: the descent to the craft, distance shrinking exponentially, gaze handing over
  const s = clamp01((t - CUE.descend) / (CUE.land - CUE.descend)), u = sm(s);
  _q.setFromAxisAngle(yAxis, -0.07); const startPos = dirE.clone().applyQuaternion(_q).multiplyScalar(dE * 0.95).add(center);
  const P = chase.focus;                                         // the craft
  _a.copy(startPos).sub(P); const dS = _a.length(); _a.divideScalar(dS);
  _b.copy(chase.pos).sub(P); const dC = Math.max(1e-3, _b.length()); _b.divideScalar(dC);
  const dirNow = slerpDir(new THREE.Vector3(), _a, _b, sm(clamp01(s * 1.15 - 0.1)));
  const d = Math.exp(THREE.MathUtils.lerp(Math.log(dS), Math.log(dC), u));
  out.pos.copy(P).addScaledVector(dirNow, d);
  const w = ss(0.12, 0.92, s);
  out.target.copy(center).lerp(chase.target, w);
  out.up.set(0, 1, 0).lerp(chase.up, ss(0.5, 1, s)).normalize();
  out.fov = THREE.MathUtils.lerp(E.fov, chase.fov, ss(0.4, 1, s));
  return out;
}

// the galaxy core opening like an eye on "eyes", settling as the title arrives
export function coreFlare(t) {
  if (t < 68.8) return 0;
  const rise = ss(68.8, CUE.eyes, t), fall = 1 - ss(CUE.eyes + 0.4, CUE.eyes + 5.5, t);
  return rise * (0.25 + 1.15 * fall) * (1 - ss(78, 83, t));
}
