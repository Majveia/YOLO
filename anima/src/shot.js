// Deterministic screenshot mode, shared by the full app and per-realm builds.
import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { makeNoise3D } from './shared/noise.js';

export async function runShot(REALMS, qs) {
  const w = +qs.get('w') || 1280, h = +qs.get('h') || 720;
  const canvas = document.getElementById('c');
  document.body.classList.add('shot');
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  const engine = new Engine(canvas, { preserve: true, msaa: qs.has('msaa') ? +qs.get('msaa') : 4, scale: qs.has('scale') ? +qs.get('scale') : 1 });
  engine.resize(w, h, 1);
  const app = { renderer: engine.renderer, engine, noise3D: makeNoise3D(), quality: qs.get('q') || 'high', device: engine.device, shot: true };
  const id = qs.get('shot');
  const Cls = REALMS[id];
  if (!Cls) throw new Error('unknown realm ' + id);
  const realm = new Cls(app);
  const t0 = performance.now();
  await realm.init();
  console.log(`[shot] ${id} init ${(performance.now() - t0).toFixed(0)} ms`);
  const cam = new THREE.PerspectiveCamera(50, w / h, realm.near, realm.far);
  window.__presets = () => realm.presets.map((p) => p.name);
  window.__shot = async (name) => {
    const p = realm.presets.find((x) => x.name === name);
    if (!p) throw new Error('no preset ' + name);
    cam.fov = p.fov ?? 50; cam.near = p.near ?? realm.near; cam.far = p.far ?? realm.far; cam.aspect = w / h;
    cam.position.fromArray(p.pos); cam.up.fromArray(p.up ?? [0, 1, 0]);
    cam.lookAt(new THREE.Vector3().fromArray(p.target));
    if (p.roll) cam.rotateZ(p.roll);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    const t = p.t ?? 0;
    const ctx = { camera: cam, vessel: null, shot: true, preset: p, dt: 1 / 60 };
    if (realm.setTime) realm.setTime(t, ctx);
    const warm = p.warm ?? 2;
    for (let i = 0; i < warm; i++) realm.update(1 / 60, t - (warm - 1 - i) / 60, ctx);
    const r0 = performance.now();
    engine.render(realm.scene, cam, realm.post(t, ctx), t);
    engine.finish();
    return { name: p.name, ms: Math.round(performance.now() - r0) };
  };
  window.__ready = true;
}


export function failShot(e) {
  console.error(e);
  window.__failed = String((e && e.stack) || e);
}
