// SERVES: N6 massKg & N3 role (role-tinted volumetric dust puffs, 300-600 ms peak, 64x64 field lighting; <=9 fetches EXCEPTION)
// Ledger: dust | Max fetches: <= 9 (DOCUMENTED EXCEPTION - Part X; Medium tier drops env & noise fetch -> <= 2 fetches)
// Target GPU budget: <= 1.9 ms | Point size clamped 1.5..40 px (medium) / 1.5..56 px (high)
// Law 3 enforced: uSimTime advances strictly by CLOCK.dt -> zero billow drift when paused.

varying vec4 vC;
varying vec3 vWp;
uniform sampler2D uHeatTex;
uniform sampler2D uFieldTex;
uniform sampler2D uNoiseTex;
uniform samplerCube uEnvCube;
uniform vec4 uHeatBounds;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uDustQuality;  // 0 = medium single-lobe fallback (<=2 fetches), 1 = high turbulent + env (<=5 fetches, <=9 cap)
uniform float uDebugView;    // F3-F10 debug routing

float cbDustHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float cbDustValueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(cbDustHash(i), cbDustHash(i + vec2(1.0, 0.0)), f.x),
    mix(cbDustHash(i + vec2(0.0, 1.0)), cbDustHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec2 p = gl_PointCoord - 0.5;
  float r = length(p);
  if (r > 0.5) discard;

  float fetches = 0.0;
  float puff = smoothstep(0.50, 0.14, r);

  // High tier: sample 512x512 Noise Atlas R+G channels (1 fetch) for turbulent billow silhouette
  if (uDustQuality > 0.5) {
    vec2 nuv = gl_PointCoord * 0.45 + vWp.xz * 0.018 + vec2(uTime * 0.025, -uTime * 0.018);
    vec4 nz = texture2D(uNoiseTex, nuv);
    fetches += 1.0;
    float turb = mix(nz.r, nz.g, 0.45);
    puff *= smoothstep(0.16, 0.86, puff + (turb - 0.5) * 0.44);
  }

  // Spherical normal for directional sun forward/back lobe + optional high-tier env cube ambient
  float nzZ = sqrt(max(0.0, 0.25 - dot(p, p))) * 2.0;
  vec3 sn = normalize(vec3(p.x * 2.0, -p.y * 2.0, nzZ));
  vec3 sunL = normalize(vec3(uSunDir.x, max(0.22, uSunDir.y), uSunDir.z));
  float wrap = clamp(dot(sn, sunL) * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = vC.rgb * mix(0.66, 1.14, wrap);

  if (uDustQuality > 0.5) {
    vec3 envAmb = textureCube(uEnvCube, sn).rgb;
    fetches += 1.0;
    col = mix(col, col * (0.75 + 0.45 * envAmb), 0.28);
  }

  float alpha = vC.a * puff;

  // Sample 64x64 Heat/Field textures (2 fetches max when inside active 640x640 m bounds -> max 4 fetches <= 9 cap)
  if (uHeatBounds.z > 1.0) {
    vec2 huv = (vWp.xz - uHeatBounds.xy) / uHeatBounds.zw;
    if (huv.x > 0.0 && huv.x < 1.0 && huv.y > 0.0 && huv.y < 1.0) {
      vec4 hf = texture2D(uHeatTex, huv);
      vec4 fld = texture2D(uFieldTex, huv);
      fetches += 2.0;
      float hFade = clamp(1.0 - vWp.y / 55.0, 0.0, 1.0);
      float hs = max(hf.a, fld.r) * hFade;
      // Non-emissive warm scatter (strictly <= 0.18 additive lift so dust never violates F9 emissive ownership)
      vec3 scatter = min(vec3(0.18), hf.rgb * 0.24 * hs);
      col = mix(col, col * 0.85 + hf.rgb * 0.85, clamp(hs * 0.58, 0.0, 0.68)) + scatter;
      // Thermal updraft thins alpha; moisture (fld.a) settles and darkens dust slightly
      alpha *= (1.0 - hs * 0.28) * (1.0 - fld.a * 0.18);
    }
  }

  int dv = int(floor(uDebugView + 0.5));
  if (dv == 6) {
    // F8 FETCH COUNT: green <= 4, amber <= 8, magenta/red > 9
    vec3 fc = fetches <= 4.5 ? vec3(0.15, 0.85, 0.28) : (fetches <= 9.0 ? vec3(0.95, 0.72, 0.12) : vec3(0.96, 0.14, 0.14));
    gl_FragColor = vec4(fc, max(0.35, alpha));
    return;
  }
  if (dv == 7) {
    // F9 EMISSIVE OWNERSHIP: dust is non-emissive (dim grey, never > 0.20)
    gl_FragColor = vec4(vec3(0.06), alpha * 0.35);
    return;
  }
  if (dv == 8) {
    // F10 OVERDRAW: each transparent fragment adds 1 quantized step
    gl_FragColor = vec4(0.14, 0.07, 0.02, 1.0);
    return;
  }

  gl_FragColor = vec4(col, alpha);
  if (gl_FragColor.a < 0.004) discard;
}
