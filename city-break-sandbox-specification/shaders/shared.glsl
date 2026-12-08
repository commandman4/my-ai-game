// SERVES: N1..N11 closed 11-number simulation input bindings & triplanar helpers (Part II / Appendix A)
// Law 1: Every shader serves simulation numbers only.
// Law 2: The picture never invents structure, cracks, or glow.
// Law 3: Every shader survives a paused frame (CLOCK.dt == 0 -> zero uv/state drift).

#define CB_ROLE_COLUMN       0
#define CB_ROLE_BEARING_WALL 1
#define CB_ROLE_SLAB         2
#define CB_ROLE_CORE         3
#define CB_ROLE_FRAME        4

#define CB_MAT_CONCRETE      0
#define CB_MAT_MASONRY       1
#define CB_MAT_GLASS         2
#define CB_MAT_STEEL         3
#define CB_MAT_TIMBER        4
#define CB_MAT_LEAF          5

// Analytical 1-octave Worley cell edge distance (0 texture fetches!) for micro craze cracks (<10 cm, Part IV)
vec2 cbHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

float cbWorleyEdge(vec2 uv) {
  vec2 n = floor(uv);
  vec2 f = fract(uv);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = cbHash2(n + g);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; }
      else if (d < d2) { d2 = d; }
    }
  }
  return sqrt(d2) - sqrt(d1);
}

// Analytical 2-axis dominance-blend weights (C-21 / Part III: drops weakest normal axis -> max 2 planes)
vec3 cbTwoAxisWeights(vec3 vTriNorm) {
  vec3 an = abs(vTriNorm);
  vec3 tw = pow(max(an, vec3(0.0)), vec3(6.0));
  if (an.x <= an.y && an.x <= an.z) tw.x = 0.0;
  else if (an.y <= an.x && an.y <= an.z) tw.y = 0.0;
  else tw.z = 0.0;
  return tw / max(tw.x + tw.y + tw.z, 1e-4);
}

// Dominant plane UV selector (1 plane = minimal fetches on strict-budget shaders)
vec2 cbDominantUV(vec3 pos, vec3 nrm) {
  vec3 an = abs(nrm);
  if (an.x >= an.y && an.x >= an.z) return pos.zy;
  if (an.y >= an.x && an.y >= an.z) return pos.xz;
  return pos.xy;
}

// Baked 2 cm silhouette edge bevel mask from edgeDist (N5/N8: 0 m at edge -> 1 at >= 0.02 m)
float cbEdgeBevelWear(float edgeDistM, float damage, float exposure) {
  float rim = 1.0 - smoothstep(0.0, 0.025, edgeDistM);
  return rim * clamp(0.28 + 0.52 * damage + 0.20 * exposure, 0.0, 1.0);
}

// Break-face mask (> 3 m macro scale, Part IV: fresh raw interior aggregate vs weathered skin)
float cbBreakFaceMask(vec3 localPos01, float isBrokenFlag, float damage) {
  float endCap = step(0.46, max(max(abs(localPos01.x - 0.5), abs(localPos01.y - 0.5)), abs(localPos01.z - 0.5)));
  return clamp(isBrokenFlag * mix(0.45, 1.0, endCap) * smoothstep(0.08, 0.55, damage + isBrokenFlag * 0.5), 0.0, 1.0);
}

// Role debug palette (F3 Structure view - distinct hue AND luminance)
vec3 cbRoleColor(float rChan) {
  int r = int(floor(rChan * 5.0 + 0.5));
  if (r == CB_ROLE_COLUMN)       return vec3(0.92, 0.24, 0.18);
  if (r == CB_ROLE_BEARING_WALL) return vec3(0.93, 0.68, 0.16);
  if (r == CB_ROLE_SLAB)         return vec3(0.36, 0.58, 0.79);
  if (r == CB_ROLE_CORE)         return vec3(0.88, 0.97, 0.98);
  return vec3(0.66, 0.46, 0.92);
}

// Root-depth rainbow ramp (F5 Root Depth view, N4)
vec3 cbRainbow(float t) {
  vec3 c = clamp(abs(mod(t * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return mix(vec3(0.10, 0.18, 0.48), c, 0.85);
}
