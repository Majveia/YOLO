// ── IV · Ascensio: the endless tower ─────────────────────────────────────────
// uP0: x twist, y light from above, z ring energy, w neon hue shift
// uP1: x wall glow, y speed (for streaks), z final whiteout, w kick
uniform float uRings[24];      // world y of the nearest rings (sorted, ahead of camera)
const float R = 4.6;

float octDist(vec2 p) { p = abs(p); return max(max(p.x, p.y), (p.x + p.y) * 0.70710678); }
float archOpenT(vec2 p, float a, float h0) {
  p.x = abs(p.x);
  if (p.y < h0) return max(p.x - a, -p.y);
  return length(p - vec2(-a, h0)) - 2.0 * a;
}
// faceted interior: returns distance (positive inside), face coords
float towerSDF(vec3 p, out vec3 info) {
  float tw = uP0.x * p.y;
  vec2 xz = rot(tw) * p.xz;
  float ang = atan(xz.y, xz.x);
  float sector = floor((ang + PI / 8.0) / (PI / 4.0));
  float a0 = sector * (PI / 4.0);
  vec2 lp = rot(-a0) * xz;              // lp.x = radial (apothem dir), lp.y = along the face
  float d = R - lp.x;
  // corner shafts (engaged columns at the octagon vertices)
  float fy = lp.y;
  float faceHalf = R * 0.41421356;      // half face width
  float cs = length(vec2(lp.x - R * 1.0 + 0.05, abs(fy) - faceHalf)) - 0.42;
  d = min(d, cs);
  // horizontal string courses every 6 units
  float yy = mod(p.y, 6.0) - 3.0;
  float sc = max(R - 0.22 - lp.x, abs(yy) - 0.16);
  d = min(d, sc);
  // lancet recess on every face
  float wy = mod(p.y + sector * 1.5, 6.0);
  float w = archOpenT(vec2(fy, wy - 0.6), faceHalf * 0.55, 3.2);
  d = max(d, -max(w, lp.x - R - 0.35));
  info = vec3(fy / faceHalf, wy, sector);
  return d;
}
float mapT(vec3 p) { vec3 i; return towerSDF(p, i); }
vec3 normT(vec3 p) {
  vec2 h = vec2(0.003, 0.0);
  return normalize(vec3(mapT(p + h.xyy) - mapT(p - h.xyy), mapT(p + h.yxy) - mapT(p - h.yxy), mapT(p + h.yyx) - mapT(p - h.yyx)));
}
vec3 ringCol(float y) {
  float k = 0.5 + 0.5 * sin(y * 0.045 + uP0.w * 2.0);
  return mix(vec3(1.0, 0.66, 0.30), vec3(0.50, 0.78, 1.0), k);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec3 ro = uCamPos, rd = camRay(frag);
  float t = 0.02; vec3 info;
  float tmax = 180.0;
  for (int i = 0; i < 120; i++) {
    float d = towerSDF(ro + rd * t, info);
    if (d < 0.001 * t || t > tmax) break;
    t += d * 0.8;
  }
  vec3 col = vec3(0.0);
  bool hit = t < tmax;
  vec3 heaven = vec3(1.0, 0.93, 0.82) * uP0.y;
  if (hit) {
    vec3 p = ro + rd * t;
    vec3 n = normT(p);
    vec3 alb = vec3(0.30, 0.29, 0.28) * (0.45 + 0.8 * fbm3(p * vec3(1.2, 0.4, 1.2)));
    vec3 lit = vec3(0.0);
    for (int k = 0; k < 24; k++) {
      float dy = p.y - uRings[k];
      lit += ringCol(uRings[k]) / (1.0 + dy * dy * 2.2);
    }
    lit *= uP0.z * 0.28;
    lit += heaven * (0.05 + 0.3 * max(n.y, 0.0)) * 0.7;
    // gold filaments in the lancet tracery
    float tr = 0.0;
    if (info.y > 0.4 && info.y < 5.6 && abs(info.x) < 0.6) {
      vec2 q = vec2(info.x, info.y);
      tr = smoothstep(0.035, 0.0, abs(fract(q.y * 1.5 + 0.25 * sin(q.x * 6.0)) - 0.5) - 0.0) * 0.5 + smoothstep(0.025, 0.0, abs(abs(q.x) - 0.45));
    }
    vec3 em = vec3(1.0, 0.68, 0.32) * tr * uP1.x * (0.25 + 0.5 * uP1.w);
    col = alb * lit + em;
    // darkness below, light above
    float fog = 1.0 - exp(-t * 0.022);
    col = mix(col, heaven * 0.3 * smoothstep(0.55, 1.0, rd.y), fog);
  } else {
    col = heaven * 2.6;
  }
  // rings: hairline cores, tight halos
  for (int k = 0; k < 24; k++) {
    float yk = uRings[k];
    float tt = (yk - ro.y) / rd.y;
    if (tt <= 0.0 || (hit && tt > t)) continue;
    vec3 q = ro + rd * tt;
    vec2 xz = rot(uP0.x * yk) * q.xz;
    float r = octDist(xz);
    float dr = r - (R - 0.55);
    float core = exp(-dr * dr * 2400.0);
    float halo = exp(-dr * dr * 40.0) * 0.07;
    float g = (core + halo) / max(abs(rd.y), 0.15);
    col += mix(ringCol(yk), vec3(1.0, 0.97, 0.92), core) * g * uP0.z * 1.5;
  }
  col += vec3(0.95, 0.96, 1.0) * uP1.z * 5.0;
  writeOut(col, hit ? t : 1e4);
}
