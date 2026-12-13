// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · realm: system — PLACEHOLDER (a star with planets).
//  The realm builder replaces this file (and may add more files in this folder).
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
import { Starfield } from '../../shared/starfield.js';

export default class SystemRealm extends Realm {
  static id = 'system';
  static title = 'The Star System';
  static gloss = 'worlds around a sun';
  async init() {
    this.stars = new Starfield({ count: 16000, seed: 351 });
    this.scene.add(this.stars);
    const g = new THREE.SphereGeometry(4, 64, 32);
    this.orb = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff0c0).multiplyScalar(6.0) }));
    this.scene.add(this.orb);
    this.portals = [];
    this.presets = [
      { name: 'establishing', pos: [0, 6, 40], target: [0, 0, 0], fov: 50, t: 0 },
    ];
  }
  enter() { return { position: new THREE.Vector3(0, 2, 30), forward: new THREE.Vector3(0, 0, -1) }; }
  update(dt, t) { this.orb.rotation.y = t * 0.1; }
  post(t) { return { bloom: 0.08, streak: 0.06 }; }
}
