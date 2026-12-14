# ANIMA MUNDI · builder's brief

*Anima mundi*, "the soul of the world". It's a playable, voiced, real-time universe in Three.js r187, made as the companion to EMPYREAN (`../empyrean`, a real-time film).

The player sees a ~60 s cinematic genesis (big bang, first light, cosmic web, first stars) narrated by a voice. Then they take a small luminous vessel and fly it in third person through realms of the universe:
- a living galaxy;
- a ray-traced black hole;
- a stellar nursery;
- a star system with a living world.

The bar is **AAA on a 4K QD-OLED**:
- true blacks;
- luminous, tasteful highlights;
- crisp detail at every scale;
- no banding, no swimming noise, nothing that looks like a tech demo.

Physics should be real wherever it shows: orbits, lensing, blackbody colour, Doppler beaming, structure formation.

Every frame you make will be judged **blind, side by side, against frames of EMPYREAN** (`qa/reference/*.png`) by a harsh critic. Your work has to look better.

## House style

- **Light comes from inside things.** Deep blacks, with highlights that glow through the HDR bloom and streak pipeline. Hold restraint, then let a few moments blaze.
- **Palette.**
  - Ivory, gold and amber for warmth.
  - Cobalt and ice blue for cold.
  - Rose and Hα crimson, and [OIII] teal, for nebular colour.
  - Physically derived star colours from `blackbody()`.
  - Avoid neon RGB primaries and rainbow gradients unless they are physically motivated.
- **Cosmic in scale, intimate in detail.** Every wide shot needs a hierarchy: one clear focal subject, a secondary layer and fine texture. Fill the frame with depth: near, mid and far layers, with parallax.
- **Motion.** Everything breathes, slowly; nothing is static. Visuals must be a deterministic function of time `t` (seeded randomness only), so screenshots reproduce.
- **No external assets.** Everything is procedural: no textures, models or fonts from the network, and no npm packages beyond `three`.

## Ownership (important: several builders work at once)

- You own **only** your folder: `src/realms/<id>/`. The vessel builder owns `src/vessel/` and `src/realms/vessel/`.
- Do not edit anything else: `src/core`, `src/shared`, `src/main.js`, `src/app.js`, `src/shot.js`, `tools/`, `package.json`, other realms. Other builders and the integrator are editing those right now.
- If you need a shared helper changed, copy it into your folder, or ask for the change in your final report.
- Never run `node tools/build.mjs` without `--realm`: the full build belongs to the integrator.
- Don't commit or push; the integrator does.

## Build, render, look

```bash
cd /home/user/YOLO/anima
node tools/build.mjs --realm <id>               # isolated bundle → dist-<id>/ (only your realm inside)
node tools/shot.cjs <id> all --tag r1           # every preset → qa/shots/<id>/r1_<preset>.png (1280×720)
node tools/shot.cjs <id> hero,close --tag r1b   # some presets
python3 tools/sheet.py /tmp/sheet.png 3 qa/shots/<id>/r1_*.png   # contact sheet
```

- Rendering is headless Chromium on SwiftShader (a CPU rasteriser), so timings are ~50–200× slower than a real GPU and only relative.
- A preset that takes over ~25 s at 1280×720 is too heavy for real hardware as well; reduce it.
- **Look at every frame you render** with the Read tool (it shows PNGs). Then compare against the EMPYREAN references in `qa/reference/`. Be honest about which is better, and why.

## The realm contract (`src/core/realm.js`)

```js
import * as THREE from 'three';
import { Realm } from '../../core/realm.js';
export default class GalaxyRealm extends Realm {
  static id = 'galaxy'; static title = 'The Galaxy'; static gloss = 'a river of suns';
  async init() { /* build geometry, materials; may await */ }
  enter(from) { return { position: new THREE.Vector3(...), forward: new THREE.Vector3(...) }; } // vessel spawn
  update(dt, t, ctx) { /* animate; ctx.camera is the active PerspectiveCamera */ }
  post(t, ctx) { return { exposure: 1.1, bloom: 0.07, streak: 0.05, sat: 1.05, /* … */ }; }
}
```

- `this.app` holds:
  - `renderer`;
  - `noise3D`: a 64³ tileable RGBA `Data3DTexture`, which you pass as `uNoise`;
  - `quality`: `'high'` or `'low'`. On `'low'` (phones), cut particle counts and steps by 2–4×;
  - `device`: `{ mobile, touch }`;
  - `shot`: true when rendering screenshots.
- `this.scene`: add everything here. `scene.userData.clear` is the clear colour, black by default.
- `this.near` / `this.far`: the camera planes for your units.
- `this.flight`:
  - `{ cruise, boost, accel, camDist, camHeight }` in your units per second;
  - the vessel is about 1 unit long;
  - you may add `speedScale(position) → multiplier`, so that flight is gentle near objects and fast across emptiness.
- `this.keyLight = { dir, color, intensity }`: the dominant light, used to light the vessel.
- `this.portals = [{ id, to, position, radius, label, gloss }]`: destinations shown as tiny markers. Flying into one (or tapping it) travels to realm `to`. Realm ids are `genesis`, `galaxy`, `blackhole`, `nebula` and `system`.
- `this.presets`: screenshot cameras, as
  `{ name, pos: [x,y,z], target: [x,y,z], up?: [0,1,0], fov?: 50, roll?: 0, t?: seconds, warm?: 2, near?, far? }`.
  - Provide **6–8 presets** covering the establishing shot, hero shots, close detail and an inside view.
  - They are your portfolio for the critic. Compose them like a cinematographer: rule of thirds, leading lines, foreground framing.
- Optional `setTime(t, ctx)`: when present it is called before `update` in shots and in the intro (genesis uses it).

The engine renders `realm.scene` into an **RGBA16F HDR target** (MSAA 4× on desktop), then applies the post chain (`src/core/post.js`, `POST_DEFAULTS`):
1. 13-tap Karis-weighted bloom pyramid, without a threshold;
2. anamorphic streak;
3. radial chromatic aberration;
4. ACES tonemap;
5. grade: lift, gain, saturation, contrast;
6. vignette;
7. grain kept out of pure black;
8. letterbox.

Output values are linear HDR radiance. A good exposure puts mid-tones around 0.1–0.5, with highlights at 2–50 so that they bloom. `post(t)` returns only the keys you change.

### Shared helpers (`src/shared/`)

- `glsl.js`: GLSL ES 3.0 chunks to concatenate into your shader sources.
  - `HASH`: `hash11/12/13/22/33`, `ign`.
  - `NOISE`: needs `uniform sampler3D uNoise`; gives `noise`, `noise4`, `fbm`, `fbm3`, `ridged`.
  - `BLACKBODY`: `blackbody(T)` gives linear sRGB with max = 1. It is accurate (Planckian locus, Kim et al.).
  - `COMMON`: `PI`, `TAU`, `sat`, `luma`, `rot`, `thinFilm`.
  - `blackbodyRGB(T)`: the same colour, computed in JS.
- `sky.js`: `FullscreenSky({ fragmentShader, uniforms, noise })` is a background pass for ray-marched or ray-traced realms. Your fragment code gets `in vec3 vDir` (world ray, unnormalised), `uCamPos`, `uTime`, `uResolution` and `uNoise`, and writes `oColor`. It draws first and writes no depth, so meshes and points draw over it.
- `starfield.js`: `Starfield({ count, seed, band, bandNormal, brightness, radius })` gives stars at infinity with blackbody colours and a crisp PSF.
- Use `ShaderMaterial` with `glslVersion: THREE.GLSL3` for custom shaders. Write `layout(location = 0) out vec4 oColor;` in fragments; Three.js adds the `#version` line.
- Use additive blending for emissive particles.
- Keep `depthWrite` false on transparent things.

## Performance budget (a real GPU, not SwiftShader)

- Target 60 fps at 2560×1440 on a mid-range desktop GPU, and 30+ fps on a recent phone with `quality: 'low'`.
- The engine scales resolution adaptively, but don't lean on that.
- Particles: up to ~400k points on high. Animate them in the vertex shader (time uniform), never per-frame on the CPU.
- Full-screen ray marches: early-out hard, bound the volume, and keep under ~96–128 steps. Bake expensive fields into textures at init where you can.
- `init()` should finish in under ~2 s on a laptop CPU; use typed arrays.

## Your final report (your last message)

1. What you built, and the physics or art direction behind it (short).
2. The presets, and the shot files of your final round. Name the best 3.
3. Your honest blind verdict against EMPYREAN, and what would make it better still.
4. Your realm's coordinate conventions, scale and portal positions, plus any hooks you expose for the director (the intro, transitions).
5. Requests for shared code (if any).
