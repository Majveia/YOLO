// ── V–VI · Primum Mobile & Rosa Candida ─────────────────────────────────────
// uP0: x rings energy, y lasers, z rose (0..1), w kick flash
// uP1: x point intensity, y nebula, z spin phase, w ripple (time since kick)
// uP2: x word flash, y chord hue, z laser phase, w star speed
// uP3: x armillary tilt, y ring count visible, z clap, w rose rise

// starfield: three layers of hashed cells on the sphere of directions
vec3 stars(vec3 d) {
  vec3 c = vec3(0.0);
  for (int l = 0; l < 3; l++) {
    float sc = 90.0 + float(l) * 110.0;
    vec3 p = d * sc;
    vec3 id = floor(p), f = fract(p) - 0.5;
    vec3 h = hash33(id + float(l) * 31.7);
    vec3 off = (h - 0.5) * 0.7;
    float dd = length(f - off);
    float mag = pow(h.x, 9.0) * 3.0 + pow(h.y, 30.0) * 30.0;
    float tw = 0.75 + 0.25 * sin(uTime * (2.0 + h.z * 5.0) + h.x * 40.0);
    vec3 tint = mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.6), h.z);
    c += tint * mag * tw * exp(-dd * dd * (900.0 + float(l) * 600.0));
  }
  return c;
}
vec3 nebula(vec3 d) {
  vec3 q = d * 2.2 + vec3(0.0, 0.0, uTime * 0.004);
  float n1 = fbm(q * 1.0 + 3.0);
  float n2 = fbm(q * 2.3 + vec3(n1 * 1.5));
  float band = exp(-pow(dot(d, normalize(vec3(0.3, 1.0, 0.2))) * 3.2, 2.0));
  vec3 c = vec3(0.0);
  c += vec3(0.16, 0.04, 0.34) * pow(n2, 5.0) * 4.0;
  c += vec3(0.01, 0.14, 0.36) * pow(n1, 6.0) * 6.0;
  c += vec3(1.0, 0.55, 0.25) * pow(n2 * n1, 3.0) * 4.0 * band;
  c += vec3(0.5, 0.6, 1.0) * band * 0.06 * n1;
  return c;
}
// ring basis: normal rotates with time; closer rings spin faster (Paradiso XXVIII)
void ringFrame(int i, out vec3 n, out vec3 u, out vec3 v) {
  float fi = float(i);
  float sp = uP1.z * (1.0 + (8.0 - fi) * 0.35);
  float tilt = uP3.x * (0.25 + 0.75 * hash11(fi * 3.1)) * 1.4;
  float az = fi * 2.399 + sp * 0.12;
  n = normalize(vec3(sin(tilt) * cos(az), cos(tilt), sin(tilt) * sin(az)));
  u = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  v = cross(n, u);
  float ph = sp;
  vec3 u2 = u * cos(ph) + v * sin(ph);
  v = cross(n, u2); u = u2;
}
vec3 ringCol(int i) {
  float fi = float(i) / 8.0;
  return mix(vec3(1.0, 0.82, 0.45), vec3(1.0, 0.35, 0.12), fi * 0.8) * (1.0 + 0.3 * (1.0 - fi));
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec3 ro = uCamPos, rd = camRay(frag);
  vec3 col = vec3(0.0);
  float rose = uP0.z;
  // deep space
  col += stars(rd) * (0.8 + 0.4 * uP2.w);
  col += nebula(rd) * uP1.y * 0.22;
  // the Point: one light, sharp beyond seeing
  vec3 w = -ro;
  float tc = max(dot(w, rd), 0.0);
  float dd = length(w - rd * tc);
  float I = uP1.x;
  col += vec3(1.0, 0.97, 0.92) * I * (0.00045 / (dd * dd + 0.00004));
  col += vec3(1.0, 0.75, 0.45) * I * exp(-dd * 2.2) * 0.9;
  col += vec3(0.6, 0.7, 1.0) * I * exp(-dd * 0.9) * 0.03;
  // nine circles of fire
  int nr = int(uP3.y + 0.5);
  for (int i = 0; i < 9; i++) {
    if (i >= nr) break;
    vec3 n, u, v; ringFrame(i, n, u, v);
    float dn = dot(rd, n);
    float tt = -dot(ro, n) / dn;
    if (tt <= 0.0) continue;
    vec3 q = ro + rd * tt;
    float r = length(q);
    float R = 1.35 + float(i) * 0.72 + float(i * i) * 0.035;
    float dr = r - R;
    float a = atan(dot(q, v), dot(q, u));
    float wdt = 0.022 + 0.006 * float(i);
    float core = exp(-dr * dr / (wdt * wdt * 0.15));
    float body = exp(-dr * dr / (wdt * wdt * 2.5));
    // engraved ticks — precise like a clock
    float nt = 12.0 * float(1 + (i % 3)) * 5.0;
    float tick = smoothstep(0.92, 1.0, cos(a * nt)) * exp(-pow((dr - wdt * 2.2) / (wdt * 0.5), 2.0));
    float big = smoothstep(0.985, 1.0, cos(a * 12.0)) * exp(-pow((dr - wdt * 2.6) / (wdt * 0.9), 2.0));
    // fire: turbulent flow along the ring
    float fl = fbm3(vec3(a * R * 1.6 - uTime * (2.0 + float(8 - i) * 0.6), dr * 9.0, float(i) * 7.0 + uTime * 0.3));
    float fire = body * (0.25 + 1.6 * fl * fl);
    float gl = 1.0 / max(abs(dn), 0.14);
    vec3 c = ringCol(i);
    float e = uP0.x * (1.0 + uP0.w * 1.5);
    col += (c * fire * 0.6 + vec3(1.0, 0.95, 0.85) * (core * 0.9 + tick * 0.32 + big * 0.9)) * gl * e * 0.42;
  }
  // lasers from the point: club light in a cathedral of stars
  if (uP0.y > 0.0) {
    for (int j = 0; j < 12; j++) {
      float fj = float(j);
      float az = fj * (TAU / 12.0) + uP2.z * (j % 2 == 0 ? 1.0 : -1.0);
      float el = sin(uP2.z * 0.7 + fj * 1.3) * 0.55;
      vec3 b = normalize(vec3(cos(az) * cos(el), sin(el), sin(az) * cos(el)));
      // closest approach between view ray and the beam (half line from origin)
      vec3 w0 = ro;
      float a1 = dot(rd, rd), b1 = dot(rd, b), c1 = dot(b, b), d1 = dot(rd, w0), e1 = dot(b, w0);
      float den = a1 * c1 - b1 * b1;
      float sc = (b1 * e1 - c1 * d1) / max(den, 1e-5);
      float tcb = (a1 * e1 - b1 * d1) / max(den, 1e-5);
      if (sc < 0.0) continue;
      tcb = max(tcb, 0.0);
      vec3 pa = ro + rd * sc, pb = b * tcb;
      float dl = length(pa - pb);
      float fade = exp(-tcb * 0.04);
      vec3 lc = mix(vec3(0.2, 1.0, 0.55), vec3(0.3, 0.6, 1.0), step(4.0, mod(fj, 6.0)));
      lc = mix(lc, vec3(1.0, 0.25, 0.7), step(5.0, mod(fj, 6.0)));
      col += lc * (exp(-dl * dl * 600.0) * 1.5 + exp(-dl * dl * 15.0) * 0.06) * uP0.y * fade;
    }
  }
  // the white rose: a cup of light beneath the point (soft body; particles add the souls)
  if (rose > 0.0) {
    // paraboloid y = -6 + 0.12 r^2, intersect
    float A = 0.12 * (rd.x * rd.x + rd.z * rd.z);
    float B = 0.24 * (ro.x * rd.x + ro.z * rd.z) - rd.y;
    float C = 0.12 * (ro.x * ro.x + ro.z * ro.z) - ro.y - 6.0;
    float disc = B * B - 4.0 * A * C;
    if (disc > 0.0 && A > 1e-5) {
      float sq = sqrt(disc);
      for (int s = 0; s < 2; s++) {
        float tt = (-B + (s == 0 ? -sq : sq)) / (2.0 * A);
        if (tt <= 0.0) continue;
        vec3 q = ro + rd * tt;
        float r = length(q.xz);
        if (r > 15.0) continue;
        float ang = atan(q.z, q.x);
        // tiers & petals
        float tier = abs(fract(r * 1.25) - 0.5);
        float aa = fwidth(r * 1.25);
        tier = mix(tier, 0.25, sat(aa * 1.5));
        float petals = 0.5 + 0.5 * cos(ang * (8.0 + floor(r * 1.25) * 3.0) + r * 2.0);
        float ripple = exp(-uP1.w * 2.5) * exp(-pow(r - uP1.w * 9.0, 2.0) * 0.6);
        float glow = (0.35 + 0.65 * petals) * smoothstep(0.5, 0.2, tier) * exp(-r * 0.12) + ripple * 2.0;
        vec3 rc = mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.6, 0.55), smoothstep(4.0, 14.0, r));
        col += rc * glow * rose * 0.06 / (1.0 + 0.6 * float(s));
      }
    }
  }
  col += vec3(1.0, 0.9, 0.8) * uP2.x * 0.05;
  writeOut(col, 1e4);
}
