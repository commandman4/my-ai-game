// SERVES: N4 rootDepth & N5 damage (meso-scale 10 cm..3 m pooled decals: max 2,000, end-origin rotated along root-depth gradient)
// Ledger: deca | Max fetches: <= 3 (uses 1 fetch from 512x512 Noise Atlas) | Target GPU budget: <= 0.8 ms
// Variants (vVariant):
//   0 = structural shear crack (end-origin grown along root-depth gradient)
//   1 = concrete/masonry spall scar
//   2 = thermal soot / blast scorch plume

varying vec2 vUv;
varying vec4 vDecalMeta; // x: variant (0,1,2), y: severity (N5), z: condition loss (1-N1), w: opacity
uniform sampler2D uNoiseTex;
uniform float uDebugView;

void main() {
  vec4 nz = texture2D(uNoiseTex, vUv * 1.35 + vec2(vDecalMeta.x * 0.31, vDecalMeta.y * 0.17));
  int variant = int(floor(vDecalMeta.x + 0.5));
  float sev = clamp(vDecalMeta.y, 0.05, 1.0);

  // End-origin coordinate: u=0.5 centre spine, v=0..1 grows from stressed joint end (v=0) toward tip (v=1)
  float reach = clamp(sev * 1.08, 0.15, 1.0);
  float along = smoothstep(reach, max(0.02, reach - 0.28), vUv.y) * smoothstep(0.0, 0.06, vUv.y);
  float mask = 0.0;
  vec3 col = vec3(0.05);

  if (variant == 0) {
    // Variant 0: Branched meso structural crack (10 cm .. 3 m)
    float jag = (nz.b - 0.5) * 0.18 * (0.4 + 0.6 * vUv.y);
    float dist = abs((vUv.x - 0.5) + jag);
    float halfW = mix(0.045, 0.008, vUv.y) * (0.55 + 0.65 * sev);
    mask = (1.0 - smoothstep(halfW * 0.35, halfW, dist)) * along;
    col = vec3(0.05, 0.048, 0.046);
  } else if (variant == 1) {
    // Variant 1: Exposed aggregate spall patch
    vec2 q = (vUv - 0.5) * 2.0;
    float radial = 1.0 - dot(q, q);
    mask = smoothstep(0.12, 0.58, radial + (nz.g - 0.5) * 0.45) * sev;
    col = mix(vec3(0.42, 0.40, 0.37), vec3(0.62, 0.59, 0.54), nz.r);
  } else {
    // Variant 2: Upward soot / scorch fan from joint or blast seat
    vec2 q = vec2((vUv.x - 0.5) * (2.4 - vUv.y * 0.9), (vUv.y - 0.42) * 1.85);
    float plume = 1.0 - length(q);
    mask = smoothstep(0.05, 0.62, plume + (nz.r - 0.5) * 0.38) * sev;
    col = vec3(0.035, 0.033, 0.032);
  }

  float alpha = clamp(mask * vDecalMeta.w, 0.0, 0.88);
  if (alpha < 0.008) discard;

  int dv = int(floor(uDebugView + 0.5));
  if (dv == 4) {
    // F6 DAMAGE: highlight meso damage decals in bright crimson
    gl_FragColor = vec4(0.95, 0.12, 0.10, max(0.45, alpha));
    return;
  }
  if (dv == 6) {
    // F8 FETCH COUNT: 1 texture fetch <= 3 cap -> green
    gl_FragColor = vec4(0.15, 0.85, 0.28, max(0.45, alpha));
    return;
  }
  if (dv == 7) {
    // F9 EMISSIVE OWNERSHIP: strictly 0 emission
    gl_FragColor = vec4(vec3(0.03), alpha * 0.4);
    return;
  }
  if (dv == 8) {
    gl_FragColor = vec4(0.14, 0.07, 0.02, 1.0);
    return;
  }
  gl_FragColor = vec4(col, alpha);
}
