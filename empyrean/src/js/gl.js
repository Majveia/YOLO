// ─────────────────────────────────────────────────────────────────────────────
//  EMPYREAN · the light engine
//  WebGL2 · HDR scene targets · energy-conserving bloom · anamorphic streak
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const Engine = (() => {
  let gl, canvas, progs = {}, vao, noiseTex;
  let W = 0, H = 0, scale = 1;
  let T = {};          // textures / framebuffers
  const SHADER_SRC = window.SHADERS;

  function compile(type, src, name) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      const lines = src.split('\n');
      const m = /ERROR: \d+:(\d+)/.exec(log || '');
      const ctx = m ? lines.slice(Math.max(0, m[1] - 3), +m[1] + 2).join('\n') : '';
      throw new Error(`shader ${name}: ${log}\n${ctx}`);
    }
    return s;
  }
  function program(name, vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc, name + '.vs'));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc, name + '.fs'));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`link ${name}: ${gl.getProgramInfoLog(p)}`);
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      const nm = info.name.replace(/\[0\]$/, '');
      u[nm] = { loc: gl.getUniformLocation(p, info.name), type: info.type, size: info.size };
    }
    return { p, u, name };
  }
  function set(P, name, v) {
    const e = P.u[name];
    if (!e) return;
    const l = e.loc;
    switch (e.type) {
      case gl.FLOAT: e.size > 1 ? gl.uniform1fv(l, v) : gl.uniform1f(l, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(l, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(l, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(l, v); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(l, false, v); break;
      case gl.INT: case gl.SAMPLER_2D: case gl.SAMPLER_3D: gl.uniform1i(l, v); break;
      default: break;
    }
  }
  function tex(w, h, fmt) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    const F = {
      rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
      r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
      rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    }[fmt];
    gl.texImage2D(gl.TEXTURE_2D, 0, F[0], w, h, 0, F[1], F[2], null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { t, w, h };
  }
  function fbo(texs) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    texs.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x.t, 0));
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete ' + st);
    return { f, w: texs[0].w, h: texs[0].h, n: texs.length };
  }
  function makeNoise() {
    // smooth tileable 64³ value noise, four independent channels
    const N = 64, n3 = N * N * N;
    const ch = [];
    let seed = 1234567;
    const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 100000) / 100000; };
    for (let c = 0; c < 4; c++) {
      let a = new Float32Array(n3);
      for (let i = 0; i < n3; i++) a[i] = rnd();
      // two separable [1 2 1] blurs with wrap → smooth lattice, then renormalise
      for (let pass = 0; pass < 2; pass++) {
        for (let axis = 0; axis < 3; axis++) {
          const b = new Float32Array(n3);
          const st = axis === 0 ? 1 : axis === 1 ? N : N * N;
          for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
            const i = x + y * N + z * N * N;
            const co = axis === 0 ? x : axis === 1 ? y : z;
            const im = i + (co === 0 ? (N - 1) * st : -st), ip = i + (co === N - 1 ? -(N - 1) * st : st);
            b[i] = 0.25 * a[im] + 0.5 * a[i] + 0.25 * a[ip];
          }
          a = b;
        }
      }
      let lo = 1, hi = 0;
      for (let i = 0; i < n3; i++) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); }
      // stretch contrast so the field spans the range (keeps fbm lively)
      for (let i = 0; i < n3; i++) a[i] = (a[i] - lo) / (hi - lo);
      ch.push(a);
    }
    const data = new Uint8Array(n3 * 4);
    for (let i = 0; i < n3; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(ch[c][i] * 255);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, N, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    return t;
  }

  function init(cv) {
    canvas = cv;
    gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available on this device.');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This GPU cannot render to floating-point targets.');
    gl.getExtension('OES_texture_float_linear');
    vao = gl.createVertexArray();
    const S = SHADER_SRC;
    const head = '#version 300 es\n';
    const vs = head + S.vs_full;
    const sceneFS = s => head + S.common + '\n' + s;
    progs.down = program('down', vs, head + S.fs_down);
    progs.up = program('up', vs, head + S.fs_up);
    progs.streak = program('streak', vs, head + S.fs_streak);
    progs.comp = program('comp', vs, head + S.fs_comp);
    progs.cathedral = program('cathedral', vs, sceneFS(S.cathedral));
    if (S.tower) progs.tower = program('tower', vs, sceneFS(S.tower));
    if (S.cosmos) progs.cosmos = program('cosmos', vs, sceneFS(S.cosmos));
    if (S.finale) progs.finale = program('finale', vs, sceneFS(S.finale));
    if (S.vs_particles) progs.particles = program('particles', head + S.vs_particles, head + S.fs_particles);
    noiseTex = makeNoise();
    return gl;
  }
  function release() {
    for (const k in T) {
      const x = T[k];
      if (!x) continue;
      if (Array.isArray(x)) x.forEach(y => { if (y.t) gl.deleteTexture(y.t); if (y.f) gl.deleteFramebuffer(y.f); });
      else { if (x.t) gl.deleteTexture(x.t); if (x.f) gl.deleteFramebuffer(x.f); }
    }
    T = {};
  }
  function resize(cssW, cssH, dpr, renderScale) {
    const w = Math.max(16, Math.round(cssW * dpr)), h = Math.max(16, Math.round(cssH * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const rw = Math.max(16, Math.round(w * renderScale)), rh = Math.max(16, Math.round(h * renderScale));
    if (rw === W && rh === H) return;
    release();
    W = rw; H = rh; scale = renderScale;
    T.hdr = tex(W, H, 'rgba16f');
    T.depth = tex(W, H, 'r16f');
    T.scene = fbo([T.hdr, T.depth]);
    T.partF = fbo([T.hdr]);
    T.mips = []; T.mipF = []; T.upT = []; T.upF = [];
    let mw = W, mh = H;
    for (let i = 0; i < 7; i++) {
      mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1);
      const m = tex(mw, mh, 'rgba16f'); T.mips.push(m); T.mipF.push(fbo([m]));
      const u = tex(mw, mh, 'rgba16f'); T.upT.push(u); T.upF.push(fbo([u]));
    }
    const sw = Math.max(1, W >> 2), sh = Math.max(1, H >> 3);
    T.s0 = tex(sw, sh, 'rgba16f'); T.s0F = fbo([T.s0]);
    T.s1 = tex(sw, sh, 'rgba16f'); T.s1F = fbo([T.s1]);
  }
  function bindTex(unit, t, target = gl.TEXTURE_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, t); }
  function pass(P, target, setup) {
    gl.useProgram(P.p);
    if (target) { gl.bindFramebuffer(gl.FRAMEBUFFER, target.f); gl.viewport(0, 0, target.w, target.h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); }
    setup && setup(P);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // one frame: F holds the director's state
  function render(F) {
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    const P = progs[F.scene] || progs.cathedral;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    pass(P, T.scene, P => {
      set(P, 'uRes', [W, H]); set(P, 'uTime', F.time); set(P, 'uT', F.local);
      set(P, 'uCamPos', F.cam.pos); set(P, 'uCamRot', F.cam.rot); set(P, 'uFov', F.cam.fov);
      set(P, 'uP0', F.p0); set(P, 'uP1', F.p1); set(P, 'uP2', F.p2); set(P, 'uP3', F.p3);
      set(P, 'uAud', F.aud); set(P, 'uAud2', F.aud2); set(P, 'uSeed', F.seed || 0);
      if (F.rings) set(P, 'uRings', F.rings);
      bindTex(0, noiseTex, gl.TEXTURE_3D); set(P, 'uNoise', 0);
    });
    // particles (additive, depth-tested against the scene's depth)
    if (progs.particles && F.particles && F.particles.count > 0) {
      const Q = progs.particles;
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.partF.f);
      gl.viewport(0, 0, W, H);
      gl.useProgram(Q.p);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      set(Q, 'uRes', [W, H]); set(Q, 'uTime', F.time); set(Q, 'uT', F.local);
      set(Q, 'uCamPos', F.cam.pos); set(Q, 'uCamRot', F.cam.rot); set(Q, 'uFov', F.cam.fov);
      set(Q, 'uMode', F.particles.mode); set(Q, 'uQ0', F.particles.q0); set(Q, 'uQ1', F.particles.q1);
      set(Q, 'uAud', F.aud); set(Q, 'uScale', H / 1080);
      bindTex(0, T.depth.t); set(Q, 'uDepth', 0);
      bindTex(1, noiseTex, gl.TEXTURE_3D); set(Q, 'uNoise', 1);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.POINTS, 0, F.particles.count);
      gl.disable(gl.BLEND);
    }
    // bloom: downsample chain
    let src = T.hdr;
    for (let i = 0; i < T.mips.length; i++) {
      pass(progs.down, T.mipF[i], Q => { bindTex(0, src.t); set(Q, 'uSrc', 0); set(Q, 'uTexel', [1 / src.w, 1 / src.h]); set(Q, 'uFirst', i === 0 ? 1 : 0); });
      src = T.mips[i];
    }
    // upsample & accumulate
    const n = T.mips.length;
    let acc = T.mips[n - 1];
    for (let i = n - 2; i >= 0; i--) {
      const target = T.upF[i];
      const coarse = acc;
      pass(progs.up, target, Q => {
        bindTex(0, coarse.t); set(Q, 'uSrc', 0);
        bindTex(1, T.mips[i].t); set(Q, 'uCur', 1);
        set(Q, 'uTexel', [1 / coarse.w, 1 / coarse.h]); set(Q, 'uMix', F.post.bloomSpread);
      });
      acc = T.upT[i];
    }
    // anamorphic streak from mip 1
    pass(progs.streak, T.s0F, Q => { bindTex(0, T.mips[1].t); set(Q, 'uSrc', 0); set(Q, 'uTexel', [1 / T.s0.w, 1 / T.s0.h]); set(Q, 'uStep', 1.0); set(Q, 'uThresh', F.post.streakThresh); });
    pass(progs.streak, T.s1F, Q => { bindTex(0, T.s0.t); set(Q, 'uSrc', 0); set(Q, 'uTexel', [1 / T.s0.w, 1 / T.s0.h]); set(Q, 'uStep', 4.0); set(Q, 'uThresh', 0); });
    pass(progs.streak, T.s0F, Q => { bindTex(0, T.s1.t); set(Q, 'uSrc', 0); set(Q, 'uTexel', [1 / T.s0.w, 1 / T.s0.h]); set(Q, 'uStep', 14.0); set(Q, 'uThresh', 0); });
    // composite to screen
    const po = F.post;
    pass(progs.comp, null, Q => {
      bindTex(0, T.hdr.t); set(Q, 'uHdr', 0);
      bindTex(1, acc.t); set(Q, 'uBloom', 1);
      bindTex(2, T.s0.t); set(Q, 'uStreak', 2);
      set(Q, 'uRes', [canvas.width, canvas.height]); set(Q, 'uTime', F.time);
      set(Q, 'uExposure', po.exposure); set(Q, 'uBloomAmt', po.bloom); set(Q, 'uMist', po.mist);
      set(Q, 'uStreakAmt', po.streak); set(Q, 'uCA', po.ca); set(Q, 'uGrain', po.grain);
      set(Q, 'uVignette', po.vignette); set(Q, 'uLetter', po.letter); set(Q, 'uFade', po.fade); set(Q, 'uFlash', po.flash);
      set(Q, 'uLift', po.lift); set(Q, 'uGain', po.gain); set(Q, 'uTint', po.tint);
      set(Q, 'uSat', po.sat); set(Q, 'uContrast', po.contrast); set(Q, 'uSmear', po.smear);
      set(Q, 'uHdrTexel', [1 / W, 1 / H]); set(Q, 'uSharp', po.sharpen || 0);
    });
  }
  function finish() { gl.finish(); }
  return { init, resize, render, finish, get size() { return [W, H]; }, get gl() { return gl; } };
})();
