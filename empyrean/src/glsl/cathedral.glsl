// ── I–III · the cathedral: an infinite Gothic nave lit through stained glass ──
// uP0: x sun (0..1), y rose glow, z labyrinth neon, w kick light
// uP1: x candles, y haze density, z bell flash (reveal), w window colour shift
// uP2: x dawn tint (0 night blue → 1 gold), y floor gloss, z pulse arp, w beam strobe
// uP3: x point-light (the first light), y moonlight in the shafts, z heart, w reveal radius
const float W = 6.0;        // nave half width (pier centres)
const float BAY = 7.0;      // bay length
const float AW = 12.5;      // aisle outer wall
const float ZEND = -168.0;  // west front with the rose window
const float ZBEG = 30.0;
const float ZLAB = -112.0;  // labyrinth centre
const vec3  L = normalize(vec3(-0.50, -0.80, 0.30));  // sunlight direction of travel
const vec3  LR = normalize(vec3(0.0, -0.22, 1.0));    // rose light direction of travel
const vec3  ROSE_C = vec3(0.0, 21.0, ZEND);
const float ROSE_R = 8.6;

float sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float smin(float a, float b, float k) { float h = sat(0.5 + 0.5 * (b - a) / k); return mix(b, a, h) - k * h * (1.0 - h); }

// pointed (equilateral) arch opening: negative inside the opening
float archOpen(vec2 p, float a, float h0) {
  p.x = abs(p.x);
  if (p.y < h0) return max(p.x - a, -p.y);
  return length(p - vec2(-a, h0)) - 2.0 * a;
}
float bayIndex(float z) { return floor(z / BAY + 0.5); }

// ── stained glass: Gothic medallions, lead came and tracery ─────────────────
// 1 inside the volumetric pass: shafts carry the glass colours, not its lead lines (the haze blurs them)
float gSoft = 0.0;
vec3 glassPalette(float h) {
  // Chartres: cobalt ground, ruby, gold; a little emerald, violet and white glass
  if (h < 0.70) return mix(vec3(0.04, 0.12, 0.85), vec3(0.10, 0.28, 1.0), fract(h * 9.7));
  if (h < 0.82) return vec3(0.88, 0.06, 0.05);
  if (h < 0.92) return vec3(1.00, 0.62, 0.16);
  if (h < 0.95) return vec3(0.06, 0.42, 0.22);
  if (h < 0.98) return vec3(0.40, 0.10, 0.68);
  return vec3(0.95, 0.88, 0.75);
}
// local window coords: u across (−1..1), v up (0..1); returns rgb transmission (0 = lead)
vec3 glassPattern(vec2 uv, float seed) {
  vec2 g = uv * vec2(4.0, 13.0);
  vec2 id = floor(g), f = fract(g) - 0.5;
  // medallions stacked up the lancet, each a ring of ruby and gold on cobalt
  vec2 mc = vec2(uv.x * 1.15, fract(uv.y * 2.6) - 0.5);
  float med = length(mc);
  float h = hash12(id + seed * 13.1);
  vec3 c = glassPalette(h);
  float inMed = smoothstep(0.30, 0.28, med);
  c = mix(c, glassPalette(fract(h * 7.31 + 0.5)), inMed * 0.8);
  float ring = abs(med - 0.33);
  float rw = 1.0 + 3.0 * gSoft;
  c = mix(c, vec3(0.95, 0.08, 0.05), smoothstep(0.055 * rw, 0.045 - 0.04 * gSoft, ring));
  c = mix(c, vec3(1.0, 0.72, 0.22), smoothstep(0.018 * rw, 0.008 - 0.008 * gSoft, ring) * (1.0 - 0.5 * gSoft));
  // lead came: cell borders, medallion outline, border strip
  float lead = min(0.5 - max(abs(f.x), abs(f.y)), abs(ring - 0.055) * 4.0);
  lead = min(lead, abs(abs(uv.x) - 0.86) * 6.0);
  float m = mix(smoothstep(0.03, 0.09, lead), 0.8, gSoft);
  // old glass: uneven thickness, streaks and seeds
  c = mix(vec3(dot(c, vec3(0.3, 0.5, 0.2))), c, 0.82);
  float v = 0.22 + 0.78 * pow(hash12(id * 1.7 + seed), 1.5);
  if (gSoft < 0.5) v *= 0.8 + 0.4 * noise(vec3(uv * vec2(30.0, 60.0), seed));
  else v = mix(v, 0.55, 0.45);
  return c * v * m;
}
// clerestory window on the +x wall: returns transmission at a point on the plane x = W
vec3 clerestory(vec2 zy, float shift) {
  float k = floor(zy.x / BAY);
  float zl = zy.x - (k + 0.5) * BAY;
  float o = archOpen(vec2(zl, zy.y - 15.5), 2.15, 6.0);
  if (o > 0.0 || zy.x < ZEND + 2.0 || zy.x > ZBEG) return vec3(0.0);
  // tracery: two lancets and an oculus
  vec2 q = vec2(zl, zy.y - 15.5);
  float lan = min(archOpen(q - vec2(-1.05, 0.0), 0.9, 5.6), archOpen(q - vec2(1.05, 0.0), 0.9, 5.6));
  float ocu = length(q - vec2(0.0, 8.6)) - 0.95;
  float open = min(lan, ocu);
  float tr = smoothstep(0.12 * gSoft, -0.06 - 0.3 * gSoft, open);
  vec2 uv = vec2(zl / 2.15, (zy.y - 15.5) / 9.6);
  return glassPattern(uv, k + shift) * tr;
}
// aisle window on the outer +x wall
vec3 aisleWin(vec2 zy, float shift) {
  float k = floor(zy.x / BAY);
  float zl = zy.x - (k + 0.5) * BAY;
  vec2 q = vec2(zl, zy.y - 2.4);
  float o = archOpen(q, 1.7, 6.0);
  if (o > 0.0 || zy.x < ZEND + 2.0 || zy.x > ZBEG) return vec3(0.0);
  float lan = min(archOpen(q - vec2(-0.82, 0.0), 0.68, 5.7), archOpen(q - vec2(0.82, 0.0), 0.68, 5.7));
  float ocu = length(q - vec2(0.0, 8.2)) - 0.62;
  float tr = smoothstep(0.1 * gSoft, -0.05 - 0.25 * gSoft, min(lan, ocu));
  return glassPattern(vec2(zl / 1.7, q.y / 9.0) * vec2(1.0, 1.4), k * 3.7 + 11.0 + shift) * tr;
}
// the rose window: twelve-fold tracery, concentric rings of medallions
vec3 roseGlass(vec2 xy) {
  vec2 q = xy - ROSE_C.xy;
  float r = length(q) / ROSE_R;
  if (r > 1.0) return vec3(0.0);
  float a = atan(q.y, q.x);
  float sect = TAU / 12.0;
  float as = mod(a + sect * 0.5, sect) - sect * 0.5;
  vec2 pq = vec2(cos(as), sin(as)) * r;
  // tracery: spokes, petals, rings
  float spoke = abs(pq.y) - 0.012 * (1.0 + 2.0 * r);
  float petal = abs(length(pq - vec2(0.62, 0.0)) - 0.2);
  float ring1 = abs(r - 0.36), ring2 = abs(r - 0.86), ring3 = abs(r - 0.985);
  float lead = min(min(spoke, petal), min(min(ring1, ring2), ring3));
  float m = smoothstep(0.008, 0.025, lead);
  float hub = smoothstep(0.17, 0.15, r);
  vec3 c = vec3(0.15, 0.3, 1.0);
  c = mix(c, vec3(1.0, 0.12, 0.07), smoothstep(0.21, 0.19, abs(length(pq - vec2(0.62, 0.0)))));
  c = mix(c, vec3(1.0, 0.72, 0.25), smoothstep(0.1, 0.0, abs(r - 0.6)) * 0.8);
  c = mix(c, vec3(0.7, 0.2, 1.0), step(0.86, r) * step(0.5, hash11(floor(a / sect * 2.0) + 3.0)));
  c = mix(c, vec3(1.0, 0.9, 0.7) * 2.0, hub);
  float v = 0.65 + 0.5 * hash12(floor(pq * 18.0) + floor(a / sect));
  return c * v * m;
}

// ── geometry ────────────────────────────────────────────────────────────────
float pierSDF(vec3 p, out float isShaft) {
  // clustered pier at x = ±W, every bay; the attached shafts rise to the vault
  float k = clamp(bayIndex(p.z), floor(ZEND / BAY) + 1.0, floor(ZBEG / BAY));
  vec3 q = vec3(abs(p.x) - W, p.y, p.z - k * BAY);
  vec2 c = q.xz;
  float core = length(c) - 0.95;
  // eight attached shafts: only the nearest one matters
  float sec = TAU / 8.0;
  float aC = (floor(atan(c.y, c.x) / sec) + 0.5) * sec;
  float sh = length(c - 0.98 * vec2(cos(aC), sin(aC))) - 0.27;
  float d = min(core, sh);
  d = max(d, q.y - 11.0);             // the arcade capital height
  // capital & base
  float cap = sdBox(q - vec3(0.0, 11.1, 0.0), vec3(1.45, 0.32, 1.45)) - 0.05;
  float base = sdBox(q - vec3(0.0, 0.35, 0.0), vec3(1.4, 0.35, 1.4)) - 0.05;
  float plinth = length(c) - 1.35; plinth = max(plinth, q.y - 1.05);
  d = min(d, min(cap, min(base, plinth)));
  // vaulting shaft on the nave side continues to the springing
  float vs = length(c - vec2(-0.98, 0.0)) - 0.3;
  vs = max(vs, q.y - 22.5);
  isShaft = step(vs, d);
  d = min(d, vs);
  return d;
}
float naveSDF(vec3 p, out float mat) {
  float shaft;
  float dp = pierSDF(p, shaft);
  float ax = abs(p.x);
  // arcade wall above arches (between nave and aisles), with triforium & clerestory recess
  float zl = p.z - (floor(p.z / BAY) + 0.5) * BAY;
  float wall = abs(ax - W) - 0.55;
  float arch = archOpen(vec2(zl, p.y), BAY * 0.5 - 1.2, 9.6);
  wall = max(wall, -arch);
  // triforium: a row of small openings (dark gallery)
  float tri = archOpen(vec2(mod(zl + 0.58, 1.166) - 0.583, p.y - 16.0), 0.36, 1.4);
  tri = max(tri, -(p.y - 16.0));
  wall = max(wall, -max(tri, abs(ax - W) - 0.25));
  // clerestory recess: the glass sits at the outer face
  float cl = archOpen(vec2(zl, p.y - 15.5), 2.15, 6.0);
  wall = max(wall, -max(cl, -(ax - W + 0.1)));
  // string course (horizontal moulding)
  float sc = max(abs(p.y - 14.9) - 0.18, abs(ax - W + 0.62) - 0.14);
  wall = min(wall, sc);
  // outer aisle wall with windows (glass at the inner face for simplicity)
  float outer = AW - ax;
  // aisle vault (simple pointed barrel across the aisle)
  float ac = (ax - (W + AW) * 0.5);
  float avault = 6.6 * 1.6 - length(vec2(abs(ac) + 6.6 * 0.6, p.y - 11.0));
  avault = p.y > 11.0 ? avault : 1e9;
  float aisle = min(outer, avault);
  aisle = ax > W ? aisle : 1e9;
  // nave vault: pointed barrel R = 12 springing at y = 22.5
  float vault = 12.0 - length(vec2(ax + 6.0, p.y - 22.5));
  vault = p.y > 22.5 ? vault : 1e9;
  vault = ax < W + 0.6 ? vault : 1e9;
  // transverse ribs
  float rz = p.z - bayIndex(p.z) * BAY;
  float rib = max(abs(rz) - 0.28, -(vault - 0.32));
  rib = max(rib, -(p.y - 22.4));
  rib = ax < W ? rib : 1e9;
  // diagonal ribs: two crossing arcs per bay, approximated in plan
  float dz = p.z - (floor(p.z / BAY) + 0.5) * BAY;
  float diag = abs(abs(dz) * (W / (BAY * 0.5)) - ax) * 0.55 - 0.18;
  diag = max(diag, -(vault - 0.26));
  diag = max(diag, -(p.y - 23.0));
  float ridge = max(max(abs(p.x) - 0.25, -(vault - 0.25)), -(p.y - 22.4));
  float ribs = min(rib, min(diag, ridge));
  // floor & west wall & east wall
  float fl = p.y;
  float west = p.z - ZEND;
  float east = ZBEG - p.z;
  float d = min(dp, wall);
  mat = dp < wall ? 1.0 : 2.0;
  if (aisle < d) { d = aisle; mat = 3.0; }
  if (vault < d) { d = vault; mat = 4.0; }
  if (ribs < d) { d = ribs; mat = 5.0; }
  if (fl < d) { d = fl; mat = 6.0; }
  if (west < d) { d = west; mat = 7.0; }
  if (east < d) { d = east; mat = 8.0; }
  return d;
}
float mapD(vec3 p) { float m; return naveSDF(p, m); }
vec3 calcNormal(vec3 p, float e) {
  vec2 h = vec2(e, 0.0);
  return normalize(vec3(mapD(p + h.xyy) - mapD(p - h.xyy), mapD(p + h.yxy) - mapD(p - h.yxy), mapD(p + h.yyx) - mapD(p - h.yyx)));
}
float calcAO(vec3 p, vec3 n) {
  float o = 0.0, s = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = 0.15 + 0.55 * float(i);
    o += (h - mapD(p + n * h)) * s; s *= 0.62;
  }
  return sat(1.0 - 0.22 * o);
}

// ── light transport through the windows (analytic) ─────────────────────────
// sunlight arriving at point p, coloured by whichever window it came through
vec3 sunAt(vec3 p, float shift) {
  vec3 col = vec3(0.0);
  if (p.x < W - 0.3 && abs(p.x) < AW) {
    // clerestory: straight path from the +x clerestory window
    float s = (W - p.x) / -L.x;
    vec3 q = p - L * s;
    col += clerestory(q.zy, shift) * 1.0;
    // aisle window: through the +x arcade, then the outer wall
    if (p.x > -W + 0.5) {
      float s1 = (W - p.x) / -L.x;
      vec3 q1 = p - L * s1;
      float zl = q1.z - (floor(q1.z / BAY) + 0.5) * BAY;
      float ao = archOpen(vec2(zl, q1.y), BAY * 0.5 - 1.2, 9.6);
      if (ao < -0.05) {
        float s2 = (AW - p.x) / -L.x;
        vec3 q2 = p - L * s2;
        col += aisleWin(q2.zy, shift) * 0.8 * smoothstep(0.0, -0.3, ao);
      }
    }
  } else if (p.x > W + 0.5 && p.x < AW) {
    float s2 = (AW - p.x) / -L.x;
    vec3 q2 = p - L * s2;
    col += aisleWin(q2.zy, shift) * 0.8;
  }
  return col;
}
vec3 roseAt(vec3 p) {
  if (p.z < ZEND) return vec3(0.0);
  float s = (p.z - ZEND) / LR.z;
  vec3 q = p - LR * s;
  return roseGlass(q.xy);
}
// Henyey–Greenstein
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

// ── the labyrinth (Chartres-like, 11 circuits) inlaid in the floor ─────────
float labyrinth(vec2 xz, out float glowLine) {
  vec2 q = xz - vec2(0.0, ZLAB);
  float r = length(q), a = atan(q.x, -q.y);
  float R0 = 1.15, R1 = 5.6;
  glowLine = 0.0;
  if (r > R1 + 0.6) return 0.0;
  float u = (r - R0) / (R1 - R0) * 11.0;
  float ringD = abs(fract(u) - 0.5);                // distance to circuit centre (0) vs wall (0.5)
  float wall = (0.5 - ringD) * (R1 - R0) / 11.0;    // metric distance to nearest wall
  float circuit = floor(u);
  // turns: radial walls in four quadrants, varying with circuit
  float qd = mod(a + PI, PI * 0.5) - PI * 0.25;
  float turn = abs(qd) * r - 0.06;
  float hasTurn = step(0.5, hash11(circuit * 7.0 + floor((a + PI) / (PI * 0.5))));
  float lines = (u > 0.0 && u < 11.0) ? wall : 1e3;
  lines = min(lines, mix(1e3, abs(turn), hasTurn * step(0.0, u) * step(u, 11.0)));
  // outer lunations
  float lun = abs(fract((a + PI) / TAU * 112.0) - 0.5) * r * TAU / 112.0;
  lines = min(lines, max(abs(r - R1 - 0.22) - 0.18, -lun + 0.04));
  // central six-petal rose
  float pa = mod(a, TAU / 6.0) - TAU / 12.0;
  vec2 pp = vec2(cos(pa), sin(pa)) * r;
  float pet = abs(length(pp - vec2(0.62, 0.0)) - 0.42);
  lines = min(lines, r < R0 ? pet : 1e3);
  lines = min(lines, abs(r - R0));
  glowLine = exp(-lines * lines * 900.0);
  return smoothstep(0.035, 0.012, lines);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec3 ro = uCamPos, rd = camRay(frag);
  float jit = ign(frag + fract(uTime * 7.31) * 57.0);
  float sunI = uP0.x, roseI = uP0.y, labI = uP0.z, kickL = uP0.w;
  float candles = uP1.x, haze = uP1.y, reveal = uP1.z, shift = uP1.w;
  float dawn = uP2.x, gloss = uP2.y, arp = uP2.z, strobe = uP2.w;
  vec3 sunCol = mix(vec3(0.55, 0.62, 1.0), vec3(1.0, 0.86, 0.66), dawn) * 9.5 * sunI;
  vec3 roseCol = vec3(1.0, 0.9, 0.85) * 3.2 * roseI;

  // ── march ──
  float t = 0.05, d = 0.0, mat = 0.0;
  float tmax = 260.0;
  for (int i = 0; i < 128; i++) {
    vec3 p = ro + rd * t;
    d = naveSDF(p, mat);
    if (d < 0.0015 * t || t > tmax) break;
    t += d * 0.92;
  }
  bool hit = t < tmax;
  vec3 p = ro + rd * t;
  vec3 col = vec3(0.0);
  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 alb = vec3(0.5);
  if (hit) {
    n = calcNormal(p, 0.0025 * max(1.0, t * 0.15));
    float ao = calcAO(p, n);
    // stone albedo with masonry courses and grime
    float course = smoothstep(0.03, 0.0, abs(fract(p.y / 0.62) - 0.5) - 0.47);
    float grime = fbm3(p * vec3(0.7, 0.35, 0.7));
    alb = vec3(0.52, 0.49, 0.46) * (0.6 + 0.55 * grime) * (1.0 - 0.35 * course);
    vec3 em = vec3(0.0);
    // emissive glass
    if (mat == 2.0 && p.x > 0.0 && abs(p.x - W - 0.45) < 0.2) {
      vec3 g = clerestory(p.zy, shift);
      em += g * sunCol * 0.32 + g * vec3(0.05, 0.08, 0.2) * (1.0 - sunI);
    }
    if (mat == 3.0 && abs(abs(p.x) - AW) < 0.05) {
      vec3 g = aisleWin(p.zy, shift);
      em += g * (p.x > 0.0 ? sunCol * 0.3 : sunCol * 0.06 + vec3(0.02, 0.03, 0.08));
    }
    if (mat == 7.0) {
      vec3 g = roseGlass(p.xy);
      em += g * roseCol * 1.6;
      // great west portal glow below the rose
      float portal = archOpen(vec2(p.x, p.y), 3.2, 6.0);
      em += vec3(1.0, 0.85, 0.6) * smoothstep(0.1, -0.4, portal) * roseI * 1.2;
    }
    // direct sun through the glass
    vec3 sun = sunAt(p + n * 0.05, shift) * sunCol * max(dot(n, -L), 0.0);
    // rose light (backlight)
    vec3 rose = roseAt(p + n * 0.05) * roseCol * max(dot(n, -LR), 0.0) * 0.35;
    // candles at the pier bases (nearest bay only)
    vec3 cand = vec3(0.0);
    {
      float k = bayIndex(p.z);
      for (int s = -1; s <= 1; s += 2) {
        for (int j = 0; j < 2; j++) {
          vec3 cp = vec3(float(s) * (W - 1.6), 1.15, (k + (j == 0 ? -0.3 : 0.3)) * BAY);
          vec3 dl = cp - p; float dd = dot(dl, dl);
          float fl = 0.85 + 0.15 * sin(uTime * 13.0 + k * 3.1 + float(j) * 1.7) * sin(uTime * 7.3 + float(s));
          cand += vec3(1.0, 0.5, 0.16) * max(dot(n, dl * inversesqrt(dd)), 0.0) / (0.3 + dd * dd * 0.35) * fl;
        }
      }
      cand *= candles * 0.9;
    }
    // ambient: cold skylight & warm bounce
    vec3 amb = mix(vec3(0.004, 0.006, 0.012), vec3(0.020, 0.024, 0.040), dawn) * (0.55 + 0.45 * n.y) * ao;
    amb += vec3(0.30, 0.42, 0.85) * sunI * 0.022 * ao * (0.35 + 0.65 * max(n.x, 0.0)) * smoothstep(-2.0, 18.0, p.y);
    amb += vec3(1.0, 0.75, 0.5) * sunI * 0.012 * ao * max(-n.y * 0.0 + n.y, 0.0) * 0.0 + vec3(0.9, 0.6, 0.4) * sunI * 0.010 * ao * max(-n.y, 0.0);
    amb += vec3(0.6, 0.5, 0.45) * sunI * 0.006 * ao;
    amb += roseCol * 0.006 * ao * max(n.z, 0.0);
    col = alb * (sun + rose + cand + amb) + em;
    // floor: polished stone reflecting the windows, and the labyrinth
    if (mat == 6.0) {
      float gl;
      float lab = labyrinth(p.xz, gl);
      col *= 1.0 - 0.5 * lab;
      vec3 neon = mix(vec3(0.15, 0.55, 1.0), vec3(1.0, 0.35, 0.9), 0.5 + 0.5 * sin(atan(p.x, p.z - ZLAB) * 2.0 + uTime));
      float pulse = 0.35 + 0.65 * kickL;
      vec3 goldL = vec3(1.0, 0.72, 0.38);
      col += mix(goldL, neon, 0.35 + 0.4 * kickL) * gl * labI * pulse * 2.2;
      col += goldL * lab * labI * 0.12;
      // reflection: analytic windows and rose seen in the floor
      vec3 rr = reflect(rd, normalize(n + 0.05 * (noise4(p * 3.0).xyz - 0.5)));
      float fres = 0.04 + 0.96 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
      vec3 refl = vec3(0.0);
      if (rr.x > 0.0) {
        float s = (W + 0.45 - p.x) / rr.x; vec3 q = p + rr * s;
        if (q.y > 15.5) refl += clerestory(q.zy, shift) * sunCol * 0.32;
      }
      if (rr.z < 0.0) {
        float s = (ZEND - p.z) / rr.z; vec3 q = p + rr * s;
        refl += roseGlass(q.xy) * roseCol * 1.6;
      }
      col += refl * fres * gloss * exp(-t * 0.012);
    }
  } else {
    col = vec3(0.0);
  }

  // ── volumetric light: dust & incense in the shafts ──
  float tv = min(t, 95.0);
  const int NV = 64;
  float dt = tv / float(NV);
  vec3 scat = vec3(0.0);
  float trans = 1.0;
  float phS = hg(dot(rd, L), 0.38) * 4.0 * PI;
  float phR = hg(dot(rd, LR), 0.7) * 4.0 * PI;
  gSoft = 1.0;
  for (int i = 0; i < NV; i++) {
    float ti = (float(i) + jit) * dt;
    vec3 q = ro + rd * ti;
    float nz = fbm3(q * 0.11 + vec3(0.0, -uTime * 0.05, uTime * 0.02));
    float dens = haze * (0.1 + 1.9 * nz * nz);
    dens *= exp(-max(q.y, 0.0) * 0.035);
    vec3 sl = sunAt(q, shift);
    sl = mix(vec3(luma(sl)) * vec3(1.0, 0.9, 0.74), sl, 0.32);
    vec3 li = sl * sunCol * phS * (1.0 + strobe * 2.0 + uP3.y * 3.0);
    li += roseAt(q) * roseCol * phR * 0.9;
    scat += li * dens * trans * dt;
    trans *= exp(-dens * dt * 0.12);
  }
  gSoft = 0.0;
  col = col * trans + scat * 0.062;

  // the first light: a point that breathes before anything exists
  if (uP3.x > 0.0) {
    vec3 pc = vec3(0.0, 9.0, ro.z - 60.0);
    vec3 w = pc - ro;
    float tc = max(dot(w, rd), 0.0);
    float dd = length(w - rd * tc);
    float I = uP3.x * (1.0 + 0.7 * uP3.z);
    col += vec3(1.0, 0.95, 0.88) * I * (0.22 / (dd * dd + 0.012));
    col += vec3(1.0, 0.78, 0.55) * I * exp(-dd * 1.4) * 0.35;
  }
  // bell reveal: a sphere of light expanding from the point illuminates the stone
  if (reveal > 0.0 && hit) {
    vec3 pc = vec3(0.0, 9.0, ro.z - 60.0);
    vec3 lv = pc - p; float rr = length(lv);
    float shell = exp(-pow((rr - uP3.w) / 7.0, 2.0));
    float nl = max(dot(n, lv / rr), 0.0);
    col += vec3(0.75, 0.82, 1.0) * reveal * (shell * 1.2 + 90.0 / (20.0 + rr * rr * 0.03)) * nl * 0.32 * calcAO(p, n) * alb;
  }
  writeOut(col, hit ? t : 1e4);
}
