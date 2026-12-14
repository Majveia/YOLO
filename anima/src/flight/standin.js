// A stand-in craft, used only until the real vessel module exists (src/vessel/).
// Same API: group, world, update(dt, s), setEnvironment(env, key), setScale, dispose.
import * as THREE from 'three';

export class Vessel {
  constructor(app) {
    this.group = new THREE.Group(); this.world = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1, 24, 1), new THREE.MeshStandardMaterial({ color: 0x15110e, metalness: 0.9, roughness: 0.3 }));
    hull.rotation.x = -Math.PI / 2; this.group.add(hull);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.02, 0.28), new THREE.MeshStandardMaterial({ color: 0xc9a465, metalness: 1, roughness: 0.25, emissive: 0x2a1a08 }));
    wing.position.z = 0.15; this.group.add(wing);
    this.core = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3, 1.8) }));
    this.core.position.z = 0.3; this.group.add(this.core);
    this.key = new THREE.DirectionalLight(0xfff2e0, 2.5); this.group.add(this.key); this.group.add(this.key.target);
    this.fill = new THREE.AmbientLight(0x404858, 0.6); this.group.add(this.fill);
  }
  update(dt, s) {
    this.group.position.copy(s.position); this.group.quaternion.copy(s.quaternion);
    const k = 3 + 4 * (s.boost || 0) + Math.sin((s.time || 0) * 2.4) * 0.6;
    this.core.material.color.setRGB(k, k * 0.75, k * 0.45);
  }
  setEnvironment(env, key) { if (key) { this.key.position.copy(key.dir).multiplyScalar(5); this.key.color.copy(key.color); this.key.intensity = key.intensity; } }
  setScale(k) { this.group.scale.setScalar(k); }
  dispose() {}
}
