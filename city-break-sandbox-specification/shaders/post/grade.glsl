// SERVES: N11 timeOfDay01 & N2 temperatureC -> 5-parameter linear grade + thermal shimmer + 8-bit triangular dither (Part XI / C-22)
// Pass order contract: RenderPass -> UnrealBloomPass -> GradePass -> OutputPass (STRICTLY LAST).
// Law 3 enforced: uTime advances by CLOCK.dt so paused frame freezes shimmer & grain cleanly.

uniform sampler2D tDiffuse;
uniform float uExposure;
uniform float uContrast;
uniform float uSaturation;
uniform float uVig;
uniform float uGrain;
uniform float uShimmer;
uniform float uTime;
uniform float uThermal;
varying vec2 vUv;

float cbGradeHash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = vUv;
  // High-tier vertical heat refraction driven by 64x64 Field Atlas max heat
  if (uShimmer > 0.001) {
    float band = smoothstep(0.0, 0.35, uv.y) * (1.0 - smoothstep(0.45, 0.9, uv.y));
    uv.x += sin(uv.y * 52.0 - uTime * 7.5) * uShimmer * band * 0.0014;
  }
  vec4 c = texture2D(tDiffuse, clamp(uv, 0.001, 0.999));
  if (uThermal > 0.001) {
    float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    l = clamp(pow(l, 0.6) * 0.9 + max(0.0, max(c.r - c.b, 0.0)) * 0.9, 0.0, 1.5);
    vec3 t = vec3(0.0);
    t = mix(vec3(0.02, 0.0, 0.12), vec3(0.45, 0.0, 0.55), smoothstep(0.0, 0.25, l));
    t = mix(t, vec3(0.95, 0.25, 0.05), smoothstep(0.25, 0.6, l));
    t = mix(t, vec3(1.0, 0.9, 0.25), smoothstep(0.6, 0.9, l));
    t = mix(t, vec3(1.0), smoothstep(0.9, 1.4, l));
    c.rgb = mix(c.rgb, t, uThermal);
  } else {
    // 5-parameter filmic grade around 18% middle grey in linear space (before OutputPass ACES + sRGB)
    c.rgb *= uExposure;
    c.rgb = max(vec3(0.0), (c.rgb - 0.18) * uContrast + 0.18);
    float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    c.rgb = mix(vec3(lum), c.rgb, uSaturation);
  }
  vec2 q = vUv - 0.5;
  float v = 1.0 - dot(q, q) * 0.65 * uVig;
  c.rgb *= clamp(v, 0.35, 1.0);
  // Dust-scaled subtle film grain + 8-bit anti-banding triangular PDF dither
  float n1 = cbGradeHash(gl_FragCoord.xy + uTime * 17.3);
  float n2 = cbGradeHash(gl_FragCoord.xy * 1.13 - uTime * 13.7);
  float tri = n1 - n2;
  c.rgb += tri * (uGrain * uVig * 0.55 + (1.0 / 255.0));
  gl_FragColor = vec4(max(vec3(0.0), c.rgb), c.a);
}
