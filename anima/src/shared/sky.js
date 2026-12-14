// ─────────────────────────────────────────────────────────────────────────────
//  FullscreenSky: a background pass for ray-marched / ray-traced realms.
//  Your fragment shader receives:  in vec3 vDir (unnormalised world ray),
//  uniforms uCamPos, uTime, uResolution, uNoise (+ your own), and writes `out vec4 oColor`.
//  It renders first (renderOrder -1000), writes no depth, so meshes draw on top.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';

const VS = /* glsl */ `
uniform mat4 uCamWorld, uInvProj;
out vec3 vDir;
void main() {
  vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
  v /= v.w;
  vDir = (uCamWorld * vec4(v.xyz, 0.0)).xyz;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

// still mode: frame index of the progressive supersampler (0 in normal play).
// Add it to your dither seed, e.g. ign(gl_FragCoord.xy + uAccSeed * 5.588), so noise averages away.
export const SKY = { seed: 0 };

export class FullscreenSky extends THREE.Mesh {
  constructor({ fragmentShader, uniforms = {}, noise = null, transparent = false, blending = THREE.NoBlending }) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VS,
      fragmentShader: 'precision highp float;\nprecision highp sampler3D;\nin vec3 vDir;\nuniform float uAccSeed;\nlayout(location = 0) out vec4 oColor;\n' + fragmentShader,
      uniforms: {
        uCamWorld: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() }, uTime: { value: 0 }, uResolution: { value: new THREE.Vector2(1, 1) },
        uNoise: { value: noise }, uAccSeed: { value: 0 }, ...uniforms,
      },
      depthWrite: false, depthTest: false, transparent, blending,
    });
    super(g, mat);
    this.frustumCulled = false;
    this.renderOrder = -1000;
  }
  onBeforeRender(renderer, scene, camera) {
    const u = this.material.uniforms;
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uAccSeed.value = SKY.seed;
    u.uInvProj.value.copy(camera.projectionMatrixInverse);
    u.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    const t = renderer.getRenderTarget();
    if (t) u.uResolution.value.set(t.width, t.height);
  }
}
