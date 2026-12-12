//@@ vs_particles
precision highp float;
precision highp sampler3D;
uniform vec2 uRes;
uniform float uTime, uT, uFov, uScale;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform int uMode;
uniform vec4 uQ0, uQ1, uAud;
uniform sampler2D uDepth;
uniform sampler3D uNoise;
out vec3 vCol;
out float vSoft;
#define TAU 6.28318530718
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec3 h31(float p) { vec3 p3 = fract(vec3(p) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xxy + p3.yzz) * p3.zyx); }
vec3 n3(vec3 p) { return texture(uNoise, p * (1.0 / 64.0)).rgb - 0.5; }
float archO(vec2 p, float a, float h0) { p.x = abs(p.x); if (p.y < h0) return max(p.x - a, -p.y); return length(p - vec2(-a, h0)) - 2.0 * a; }
vec3 glassPal(float h) {
  vec3 c = vec3(0.25, 0.4, 1.0);
  c = mix(c, vec3(1.0, 0.25, 0.15), step(0.55, h));
  c = mix(c, vec3(1.0, 0.72, 0.3), step(0.78, h));
  return c;
}
void main() {
  float id = float(gl_VertexID);
  vec3 pos = vec3(0.0), col = vec3(0.0);
  float size = 0.02, soft = 0.0;
  if (uMode == 0) {
    // ── cathedral: candles first, then dust ──
    const float W = 6.0, BAY = 7.0;
    float nc = 29.0 * 2.0 * 2.0 * 5.0 * 2.0;
    if (id < nc) {
      float k = mod(id, 2.0);              // 0 core, 1 halo
      float ci = floor(id / 2.0);
      float cand = mod(ci, 5.0), cl = floor(ci / 5.0);
      float side = mod(cl, 2.0) * 2.0 - 1.0, pair = mod(floor(cl / 2.0), 2.0), bay = floor(cl / 4.0) - 24.0;
      vec3 r = h31(ci * 1.37);
      pos = vec3(side * (W - 1.6) + (r.x - 0.5) * 0.7, 1.05 + r.y * 0.35, (bay + (pair < 0.5 ? -0.3 : 0.3)) * BAY + (r.z - 0.5) * 0.7);
      float fl = 0.8 + 0.2 * sin(uTime * (11.0 + r.x * 6.0) + ci) * sin(uTime * (5.0 + r.y * 3.0));
      pos.y += 0.03 * sin(uTime * 9.0 + ci);
      col = (k < 0.5 ? vec3(1.0, 0.82, 0.55) * 3.5 : vec3(1.0, 0.45, 0.12) * 0.35) * fl * uQ0.x;
      size = k < 0.5 ? 0.035 : 0.32;
      soft = k < 0.5 ? 0.0 : 0.15;
    } else {
      vec3 B = vec3(26.0, 26.0, 46.0);
      vec3 r = h31(id);
      vec3 p = r * B + vec3(0.0, 0.0, 0.0);
      p += n3(r * 64.0 + uTime * 0.02) * 6.0;
      p += vec3(0.05, -0.06, 0.03) * uTime;
      vec3 rel = mod(p - uCamPos + B * 0.5, B) - B * 0.5;
      pos = uCamPos + rel;
      pos.y = abs(pos.y);
      // inside a clerestory beam? trace toward the sun
      vec3 L = normalize(vec3(-0.50, -0.80, 0.30));
      float lit = 0.0; vec3 lc = vec3(1.0);
      if (pos.x < W) {
        float s = (W - pos.x) / -L.x;
        vec3 q = pos - L * s;
        float kb = floor(q.z / BAY);
        float zl = q.z - (kb + 0.5) * BAY;
        float o = archO(vec2(zl, q.y - 15.5), 2.15, 6.0);
        lit = smoothstep(0.1, -0.4, o);
        lc = mix(vec3(1.0, 0.9, 0.75), glassPal(h11(kb * 7.3 + floor(q.y * 1.3))), 0.45);
      }
      float tw = 0.6 + 0.4 * sin(uTime * (1.0 + r.x * 2.0) + id);
      col = lc * lit * lit * 2.2 * uQ0.z * tw * uQ0.y;
      size = 0.012 + 0.02 * r.y;
    }
  } else if (uMode == 1) {
    // ── tower: embers streaming past ──
    vec3 r = h31(id);
    float a = r.x * TAU, rad = 0.6 + 3.4 * sqrt(r.y);
    float span = 70.0;
    float y = r.z * span + uTime * (0.6 + r.x);
    y = uCamPos.y - 12.0 + mod(y - uCamPos.y + 12.0, span);
    pos = vec3(cos(a + uTime * 0.2) * rad, y, sin(a + uTime * 0.2) * rad);
    col = mix(vec3(1.0, 0.55, 0.2), vec3(1.0, 0.85, 0.6), r.y) * (0.6 + 0.4 * sin(uTime * 5.0 + id)) * uQ0.x * 1.6;
    size = 0.02 + 0.03 * r.x;
  } else if (uMode == 2) {
    // ── cosmos ↔ rose: the same souls, a galaxy that becomes a flower ──
    vec3 r = h31(id);
    float N = 42000.0;
    // galaxy disk around the point
    float rad = 2.2 + 18.0 * pow(r.x, 1.6);
    float om = 2.6 / pow(rad, 1.2);
    float a = r.y * TAU + uQ0.y * om * 6.0 + log(rad) * 2.4 * (r.z > 0.5 ? 1.0 : 0.0);
    vec3 disk = vec3(cos(a) * rad, (r.z - 0.5) * 0.25 * rad * 0.3 + sin(a * 3.0 + rad) * 0.1, sin(a) * rad);
    // rose: phyllotaxis cup, tiers like an amphitheatre
    float k = id;
    float rr = 14.0 * sqrt(k / N) + 0.25;
    float th = k * 2.39996323;
    float tier = floor(rr * 1.25);
    float yy = -6.0 + 0.12 * rr * rr + 0.06 * sin(th * 5.0);
    float tk = uQ1.y;                          // seconds since last kick
    yy += 0.35 * exp(-tk * 3.0) * sin(rr * 1.6 - tk * 14.0) * exp(-abs(rr - tk * 8.0) * 0.4);
    vec3 rosep = vec3(cos(th) * rr, yy + uQ1.z, sin(th) * rr);
    float m = smoothstep(0.0, 1.0, clamp(uQ1.x * 1.4 - r.x * 0.4, 0.0, 1.0));
    pos = mix(disk, rosep, m);
    vec3 cg = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.6), r.z);
    vec3 cr = mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.62, 0.6), smoothstep(5.0, 14.0, rr));
    float tw = 0.65 + 0.35 * sin(uTime * (1.5 + r.y * 3.0) + id * 0.37);
    col = mix(cg, cr, m) * tw * uQ0.x * (1.0 + uAud.x * 0.8) * mix(0.9, 1.25, m);
    size = mix(0.022 + 0.03 * pow(r.y, 4.0), 0.03, m);
  } else {
    // ── finale: gold dust in the light ──
    vec3 r = h31(id);
    vec3 p = (r - 0.5) * 22.0;
    p += n3(r * 64.0 + uTime * 0.015) * 4.0;
    pos = p;
    col = vec3(1.0, 0.8, 0.5) * (0.5 + 0.5 * sin(uTime * (0.7 + r.x) + id)) * uQ0.x * 0.6;
    size = 0.02 + 0.03 * r.y;
  }
  // project
  vec3 rel = pos - uCamPos;
  vec3 c = transpose(uCamRot) * rel;
  if (c.z > -0.08) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vCol = vec3(0.0); vSoft = 0.0; return; }
  float iz = -1.0 / c.z;
  vec2 ndc = c.xy * iz / uFov;
  ndc.x *= uRes.y / uRes.x;
  float dist = length(rel);
  vec2 suv = ndc * 0.5 + 0.5;
  float sd = texture(uDepth, clamp(suv, 0.0, 1.0)).r;
  float vis = step(dist, sd + 0.05);
  float px = size * uRes.y * 0.5 * iz / uFov;
  float pmin = 1.6;
  float e = 1.0;
  if (px < pmin) { e = (px * px) / (pmin * pmin); px = pmin; }
  px = min(px, 90.0 * uScale + 20.0);
  // larger points are fainter per pixel (energy spread)
  e /= max(1.0, px * px / 64.0) * 0.25 + 0.75;
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = px * vis;
  vCol = col * e;
  vSoft = soft;
}
//@@ fs_particles
precision highp float;
in vec3 vCol;
in float vSoft;
out vec4 o;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float a = exp(-r2 * 4.5);
  a = mix(a, exp(-r2 * 1.6) * 0.5, vSoft);
  o = vec4(vCol * a, 1.0);
}
