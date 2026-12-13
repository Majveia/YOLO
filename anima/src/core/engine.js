// ─────────────────────────────────────────────────────────────────────────────
//  ANIMA MUNDI · engine: renderer, HDR target, adaptive resolution, post
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { Post, mergePost } from './post.js';
import { VS_FULL } from './post.glsl.js';
import { SKY } from '../shared/sky.js';

const FS_ACC = /* glsl */ `
precision highp float;
uniform sampler2D uCur, uPrev;
uniform float uW;
in vec2 vUv;
out vec4 o;
void main() { o = mix(texture(uPrev, vUv), texture(uCur, vUv), uW); }`;
// low-discrepancy sub-pixel offsets for progressive supersampling
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };

export function detectDevice() {
  const ua = navigator.userAgent || '';
  const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touch && Math.min(screen.width, screen.height) < 900);
  return { mobile, touch };
}

export class Engine {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.device = detectDevice();
    const gl2 = canvas.getContext('webgl2', {
      antialias: false, alpha: false, depth: true, stencil: false, premultipliedAlpha: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve,
    });
    if (!gl2) throw new Error('WebGL2 is not available on this device.');
    if (!gl2.getExtension('EXT_color_buffer_float') && !gl2.getExtension('EXT_color_buffer_half_float'))
      throw new Error('This device cannot render to floating-point targets.');
    this.renderer = new THREE.WebGLRenderer({ canvas, context: gl2, antialias: false });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    this.post = new Post(this.renderer);
    this.msaa = opts.msaa ?? (this.device.mobile ? 0 : 4);
    this.hdr = null;
    // adaptive resolution
    this.scale = 1; this.maxScale = 1; this.budget = opts.budget ?? (this.device.mobile ? 1.3e6 : 3.7e6);
    this.ema = 16.7; this.hot = 0; this.cool = 0; this.fixedScale = opts.scale ?? null;
    this.cssW = 1; this.cssH = 1; this.dpr = 1;
    // still mode: jittered frames averaged into a clean, supersampled image
    this.still = false; this.accN = 0; this.accMax = opts.accMax ?? 96; this.accA = null; this.accB = null; this.frame = 0;
    this.mAcc = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS_FULL, fragmentShader: FS_ACC,
      uniforms: { uCur: { value: null }, uPrev: { value: null }, uW: { value: 1 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
  }
  setStill(on) { this.still = !!on; this.accN = 0; }
  get stillDone() { return this.still && this.accN >= this.accMax; }
  get size() { return { w: this.canvas.width, h: this.canvas.height, hw: this.hdr ? this.hdr.width : 1, hh: this.hdr ? this.hdr.height : 1 }; }
  resize(cssW, cssH, dpr) {
    this.cssW = cssW; this.cssH = cssH;
    this.dpr = Math.min(dpr || 1, 3);
    const w = Math.max(1, Math.round(cssW * this.dpr)), h = Math.max(1, Math.round(cssH * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    if (this.fixedScale == null) {
      // start inside the pixel budget; on desktop the frame-time controller may climb to native
      // resolution (4K on a 4K panel) when the GPU has headroom, and remembers levels that ran hot
      const fit = Math.min(1, Math.sqrt(this.budget / (w * h)));
      this.maxScale = this.device.mobile ? fit : 1;
      this.ceil = this.maxScale;
      this.scale = Math.min(this.scale === 1 ? fit : this.scale, this.maxScale);
    } else this.scale = this.fixedScale;
    this._allocHdr();
  }
  _allocHdr() {
    const w = Math.max(1, Math.round(this.canvas.width * this.scale)), h = Math.max(1, Math.round(this.canvas.height * this.scale));
    if (this.hdr && this.hdr.width === w && this.hdr.height === h) return;
    if (this.hdr) this.hdr.dispose();
    this.hdr = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: false,
      samples: this.msaa, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    this.post.resize(w, h);
    if (this.accA) { this.accA.dispose(); this.accB.dispose(); this.accA = this.accB = null; }
    this.accN = 0;
  }
  // call once per frame with the real frame interval (ms); adjusts the render scale gently
  adapt(frameMs, refreshMs = 16.7) {
    if (this.fixedScale != null || this.still) return;
    this.ema += (frameMs - this.ema) * 0.08;
    if (this.ema > refreshMs * 1.22) { this.hot++; this.cool = 0; } else if (this.ema < refreshMs * 1.06) { this.cool++; this.hot = 0; } else { this.hot = 0; this.cool = 0; }
    const top = Math.min(this.maxScale, this.ceil ?? this.maxScale);
    if (this.hot > 40 && this.scale > 0.42) { this.ceil = Math.min(this.ceil ?? 1, this.scale * 0.97); this.scale = Math.max(0.42, this.scale * 0.88); this.hot = 0; this._allocHdr(); }
    else if (this.cool > 240 && this.scale < top - 0.004) { this.scale = Math.min(top, this.scale * 1.08); this.cool = 0; this._allocHdr(); }
    // the memory of a hot level fades over a minute or two, so a calmer scene can climb again
    if (this.ceil != null && this.ceil < this.maxScale) this.ceil = Math.min(this.maxScale, this.ceil + frameMs * 1e-6);
  }
  render(scene, camera, post, time) {
    const r = this.renderer;
    this.frame++;
    const P = mergePost(post);
    if (this.scale < 0.999 && !post?.sharpen) P.sharpen = Math.min(0.45, (1 - this.scale) * 0.7);
    let src = this.hdr.texture;
    if (this.still) {
      const w = this.hdr.width, h = this.hdr.height;
      if (!this.accA) {
        const mk = () => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
        this.accA = mk(); this.accB = mk(); this.accN = 0;
      }
      if (this.accN < this.accMax) {
        const n = this.accN;
        if (n > 0) camera.setViewOffset(w, h, halton(n, 2) - 0.5, halton(n, 3) - 0.5, w, h);
        SKY.seed = n;
        r.setRenderTarget(this.hdr);
        r.setClearColor(scene.userData.clear ?? 0x000000, 1);
        r.clear(true, true, false);
        r.render(scene, camera);
        if (n > 0) camera.clearViewOffset();
        const u = this.mAcc.uniforms;
        u.uCur.value = this.hdr.texture; u.uPrev.value = this.accA.texture; u.uW.value = 1 / (n + 1);
        this.post.quad.material = this.mAcc; r.setRenderTarget(this.accB); r.render(this.post.scene, this.post.cam);
        const t = this.accA; this.accA = this.accB; this.accB = t;
        this.accN++;
      }
      src = this.accA.texture;
      P.grain = 0;
    } else {
      SKY.seed = 0;
      r.setRenderTarget(this.hdr);
      r.setClearColor(scene.userData.clear ?? 0x000000, 1);
      r.clear(true, true, false);
      r.render(scene, camera);
    }
    this.post.render(src, P, time, this.canvas.width, this.canvas.height, this.hdr.width, this.hdr.height);
  }
  finish() { this.renderer.getContext().finish(); }
}
