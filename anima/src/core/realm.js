// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · Realm: one place in the universe (a scale, a scene, a mood)
//  See ARCHITECTURE.md for the contract every realm implements.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

export class Realm {
  static id = 'realm';
  static title = 'Realm';        // shown small, in Cinzel capitals
  static gloss = '';             // shown small, in Cormorant italic
  constructor(app) {
    this.app = app;              // { renderer, noise3D, quality: 'high'|'low', device, bus }
    this.scene = new THREE.Scene();
    this.scene.userData.clear = 0x000000;
    this.portals = [];           // [{ id, to, position: Vector3, radius, label, gloss }]
    this.presets = [];           // screenshot presets, see ARCHITECTURE.md
    this.near = 0.05; this.far = 2e4;
    // flight tuning in this realm's units (per second)
    this.flight = { cruise: 6, boost: 60, accel: 2.2, camDist: 3.2, camHeight: 0.9, scale: 1 };
    this.keyLight = { dir: new THREE.Vector3(0.4, 0.6, 0.7).normalize(), color: new THREE.Color(1, 0.95, 0.88), intensity: 2.0 };
  }
  async init() {}
  // called when the player arrives; return where the vessel appears
  enter(from) { return { position: new THREE.Vector3(0, 0, 10), forward: new THREE.Vector3(0, 0, -1) }; }
  exit() {}
  // dt, t in seconds; ctx = { camera, vessel: { position, velocity, forward, speed01 }, intro }
  update(dt, t, ctx) {}
  // partial post params (see POST_DEFAULTS in core/post.js)
  post(t, ctx) { return {}; }
  // optional: a scene used to build the vessel's reflection map (defaults to this.scene)
  get envScene() { return null; }
  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    });
  }
}
