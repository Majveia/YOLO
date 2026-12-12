// ── VII · Empyreum: three circles of three colours, one magnitude ───────────
// uP0: x circles energy, y convergence (0 apart → 1 one ring), z collapse to point, w glow field
// uP1: x point intensity, y heart pulse, z fade, w gold dust
void ringF(int i, float conv, out vec3 n, out vec3 u, out vec3 v) {
  float fi = float(i);
  float a = fi * TAU / 3.0 + uT * 0.07;
  float tilt = (1.0 - conv) * 1.05;
  n = normalize(vec3(sin(tilt) * cos(a), cos(tilt), sin(tilt) * sin(a)));
  n = normalize(mix(n, vec3(0.0, 0.0, 1.0), 0.0));
  u = normalize(cross(n, vec3(0.0, 0.0, 1.0) + 1e-4));
  v = cross(n, u);
}
void main() {
  vec2 frag = gl_FragCoord.xy;
  vec3 ro = uCamPos, rd = camRay(frag);
  vec3 col = vec3(0.0);
  float conv = uP0.y, coll = uP0.z;
  // luminous field: gold behind, deep blue at the edges
  vec2 uv = (frag - 0.5 * uRes) / uRes.y;
  float rr = length(uv);
  col += mix(vec3(1.0, 0.82, 0.55), vec3(0.15, 0.2, 0.45), smoothstep(0.0, 0.9, rr)) * uP0.w * exp(-rr * 1.6) * 0.9;
  // the point
  vec3 w = -ro;
  float tc = max(dot(w, rd), 0.0);
  float dd = length(w - rd * tc);
  float I = uP1.x * (1.0 + 1.5 * uP1.y);
  col += vec3(1.0, 0.96, 0.9) * I * (0.0005 / (dd * dd + 0.00005));
  col += vec3(1.0, 0.8, 0.55) * I * exp(-dd * 3.0) * 0.6;
  // three circles
  float R = mix(3.2, 0.02, coll * coll);
  for (int i = 0; i < 3; i++) {
    vec3 n, u, v; ringF(i, conv, n, u, v);
    float dn = dot(rd, n);
    float tt = -dot(ro, n) / dn;
    if (tt <= 0.0) continue;
    vec3 q = ro + rd * tt;
    float r = length(q);
    float dr = r - R;
    float a = atan(dot(q, v), dot(q, u));
    float core = exp(-dr * dr * 2600.0);
    float body = exp(-dr * dr * 90.0);
    float halo = exp(-dr * dr * 4.0);
    vec3 c;
    if (i == 0) c = thinFilm(300.0 + 260.0 * (0.5 + 0.5 * sin(a * 2.0 + uT * 0.4)) + dr * 900.0);
    else if (i == 1) c = thinFilm(520.0 + 260.0 * (0.5 + 0.5 * sin(a * 2.0 - uT * 0.4 + 1.0)) - dr * 900.0);
    else c = fire(0.65 + 0.35 * fbm3(vec3(a * 3.0 - uT * 1.5, dr * 20.0, uT * 0.2)));
    float g = 1.0 / max(abs(dn), 0.1);
    col += (c * (body * 1.4 + halo * 0.08) + vec3(1.0) * core * 0.9) * g * uP0.x;
  }
  col *= 1.0 - uP1.z;
  writeOut(col, 1e4);
}
