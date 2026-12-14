// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · post chain (HDR → bloom → streak → composite)
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { VS_FULL, FS_DOWN, FS_UP, FS_STREAK, FS_COMP } from './post.glsl.js';

// Every realm returns a partial of this from post(t); the app merges it with transitions.
export const POST_DEFAULTS = Object.freeze({
  exposure: 1.0,      // linear exposure before ACES
  bloom: 0.06,        // energy-conserving mix toward the bloom pyramid (no threshold)
  bloomSpread: 0.82,  // how much each coarser level feeds the finer one (wider glow → higher)
  mist: 0.0,          // additive bloom on top (haze / glow)
  streak: 0.05,       // anamorphic horizontal streak amount
  streakThresh: 1.2,  // only HDR above this streaks
  streakTint: [0.55, 0.75, 1.25],
  ca: 0.25,           // radial chromatic aberration
  grain: 0.03,        // film grain (kept out of pure black)
  vignette: 0.5,
  tint: [1, 1, 1],
  lift: [0, 0, 0],
  gain: [1, 1, 1],
  sat: 1.0,
  contrast: 1.0,
  letter: 0.0,        // letterbox bar height as a fraction of the screen height (0.12 ≈ 2.39:1 on 16:9)
  fade: 0.0,          // 1 = black
  flash: 0.0,         // multiplicative + additive white flash
  flashTint: [1.0, 0.92, 0.8],
  smear: [0, 0],      // directional motion smear in uv units
  warp: 0.0,          // radial zoom blur (hyperspace)
  warpCenter: [0.5, 0.5],
  sharpen: 0.0,       // set by the engine when upscaling
});

export function mergePost(...parts) {
  const P = { ...POST_DEFAULTS };
  for (const p of parts) if (p) for (const k in p) if (p[k] !== undefined) P[k] = p[k];
  return P;
}

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    const mk = (fs, uniforms) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VS_FULL, fragmentShader: fs, uniforms,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    });
    this.mDown = mk(FS_DOWN, { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.mUp = mk(FS_UP, { uSrc: { value: null }, uCur: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.8 } });
    this.mStreak = mk(FS_STREAK, { uSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uStep: { value: 1 }, uThresh: { value: 0 } });
    const U = (v) => ({ value: v });
    this.mComp = mk(FS_COMP, {
      uHdr: U(null), uBloom: U(null), uStreak: U(null),
      uRes: U(new THREE.Vector2()), uHdrTexel: U(new THREE.Vector2()),
      uTime: U(0), uExposure: U(1), uBloomAmt: U(0), uMist: U(0), uStreakAmt: U(0), uCA: U(0), uGrain: U(0),
      uVignette: U(0), uLetter: U(0), uFade: U(0), uFlash: U(0),
      uLift: U(new THREE.Vector3()), uGain: U(new THREE.Vector3(1, 1, 1)), uTint: U(new THREE.Vector3(1, 1, 1)),
      uStreakTint: U(new THREE.Vector3(0.55, 0.75, 1.25)), uFlashTint: U(new THREE.Vector3(1, 0.92, 0.8)),
      uSat: U(1), uContrast: U(1), uSharp: U(0), uWarp: U(0),
      uSmear: U(new THREE.Vector2()), uWarpCenter: U(new THREE.Vector2(0.5, 0.5)),
    });
    this.mips = []; this.ups = []; this.sA = null; this.sB = null;
    this.w = 0; this.h = 0;
  }
  _rt(w, h) {
    return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
      wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
  }
  resize(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of [...this.mips, ...this.ups, this.sA, this.sB]) t && t.dispose();
    this.mips = []; this.ups = [];
    let cw = w, ch = h;
    for (let i = 0; i < 7; i++) {
      cw = Math.max(1, cw >> 1); ch = Math.max(1, ch >> 1);
      this.mips.push(this._rt(cw, ch));
      if (Math.min(cw, ch) <= 4) break;
    }
    for (let i = 0; i < this.mips.length - 1; i++) this.ups.push(this._rt(this.mips[i].width, this.mips[i].height));
    const s = this.mips[Math.min(1, this.mips.length - 1)];
    this.sA = this._rt(s.width, s.height);
    this.sB = this._rt(s.width, s.height);
  }
  _pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.scene, this.cam);
  }
  // hdr: the scene texture; P: merged post params; outW/outH: drawing-buffer size
  render(hdr, P, time, outW, outH, hdrW, hdrH) {
    // bloom pyramid
    let src = hdr, sw = hdrW, sh = hdrH;
    for (let i = 0; i < this.mips.length; i++) {
      const m = this.mDown.uniforms;
      m.uSrc.value = src; m.uTexel.value.set(1 / sw, 1 / sh); m.uFirst.value = i === 0 ? 1 : 0;
      this._pass(this.mDown, this.mips[i]);
      src = this.mips[i].texture; sw = this.mips[i].width; sh = this.mips[i].height;
    }
    let acc = this.mips[this.mips.length - 1];
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const m = this.mUp.uniforms;
      m.uSrc.value = acc.texture; m.uCur.value = this.mips[i].texture;
      m.uTexel.value.set(1 / acc.width, 1 / acc.height); m.uMix.value = P.bloomSpread;
      this._pass(this.mUp, this.ups[i]);
      acc = this.ups[i];
    }
    const bloomTex = (this.ups[0] || this.mips[0]).texture;
    // anamorphic streak from the quarter-res level
    let streakTex = this.sA.texture;
    if (P.streak > 0.0005) {
      const base = this.mips[Math.min(1, this.mips.length - 1)];
      const m = this.mStreak.uniforms;
      m.uTexel.value.set(1 / base.width, 1 / base.height);
      m.uSrc.value = base.texture; m.uStep.value = 1; m.uThresh.value = P.streakThresh; this._pass(this.mStreak, this.sA);
      m.uSrc.value = this.sA.texture; m.uStep.value = 4; m.uThresh.value = 0; this._pass(this.mStreak, this.sB);
      m.uSrc.value = this.sB.texture; m.uStep.value = 14; this._pass(this.mStreak, this.sA);
      streakTex = this.sA.texture;
    }
    // composite
    const u = this.mComp.uniforms;
    u.uHdr.value = hdr; u.uBloom.value = bloomTex; u.uStreak.value = streakTex;
    u.uRes.value.set(outW, outH); u.uHdrTexel.value.set(1 / hdrW, 1 / hdrH);
    u.uTime.value = time; u.uExposure.value = P.exposure; u.uBloomAmt.value = P.bloom; u.uMist.value = P.mist;
    u.uStreakAmt.value = P.streak; u.uCA.value = P.ca; u.uGrain.value = P.grain; u.uVignette.value = P.vignette;
    u.uLetter.value = P.letter; u.uFade.value = P.fade; u.uFlash.value = P.flash;
    u.uLift.value.copy(v3(P.lift)); u.uGain.value.copy(v3(P.gain)); u.uTint.value.copy(v3(P.tint));
    u.uStreakTint.value.copy(v3(P.streakTint)); u.uFlashTint.value.copy(v3(P.flashTint));
    u.uSat.value = P.sat; u.uContrast.value = P.contrast; u.uSharp.value = P.sharpen; u.uWarp.value = P.warp;
    u.uSmear.value.set(P.smear[0], P.smear[1]); u.uWarpCenter.value.set(P.warpCenter[0], P.warpCenter[1]);
    this._pass(this.mComp, null);
  }
}
