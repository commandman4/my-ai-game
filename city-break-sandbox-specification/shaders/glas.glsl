// DECORATIVE: rain on window (SOLE permitted decorative shader in City Break v6.5 - Part I Law 1 & Part VIII)
// Also serves N9 wetness & N8 sky/env reflection on architectural curtain-wall glazing (<=4 fetches, 0.7 ms budget).
// Law 3 enforced: uSimTime advances by CLOCK.dt, so paused frame (CLOCK.dt == 0) freezes every droplet in place.

float cbWindowRainStreak(vec2 paneUv, float rainWetness, float simTimeSec) {
  if (rainWetness <= 0.02) return 0.0;
  vec2 cellUv = vec2(paneUv.x * 14.0, paneUv.y * 3.5 + simTimeSec * (0.85 + 0.65 * rainWetness));
  vec2 id = floor(cellUv);
  vec2 gv = fract(cellUv) - 0.5;
  float rnd = fract(sin(dot(id, vec2(41.3, 289.1))) * 43758.5453);
  if (rnd < 1.0 - rainWetness * 0.65) return 0.0;
  float xOff = (rnd - 0.5) * 0.45;
  float drop = smoothstep(0.16, 0.03, length(vec2(gv.x - xOff, gv.y * 0.55)));
  float trail = smoothstep(0.08, 0.01, abs(gv.x - xOff)) * smoothstep(-0.45, 0.35, gv.y) * 0.45;
  return clamp((drop + trail) * rainWetness, 0.0, 1.0);
}

void cbEvalGlass(
  vec2 paneUv,
  float styleId,
  float condition,
  float damage,
  float rainWetness,
  float simTimeSec,
  inout vec3 albedo,
  inout float roughness,
  inout float metalness
) {
  metalness = 0.05;
  vec3 tint = styleId > 1.5
    ? vec3(0.06, 0.09, 0.13)
    : vec3(0.22, 0.47, 0.65) * (0.74 + 0.44 * paneUv.y);
  float streak = cbWindowRainStreak(paneUv, rainWetness, simTimeSec);
  albedo = mix(tint, tint * 1.24 + vec3(0.04, 0.06, 0.08), streak * 0.55);
  // Crisp mirror-like 0.06 roughness when intact; spiderweb frosting as N5 damage approaches thermal/blast shatter
  float frost = clamp(damage * 0.75 + (1.0 - condition) * 0.5, 0.0, 1.0);
  roughness = clamp(mix(0.06, 0.52, frost) - streak * 0.03, 0.04, 0.65);
}
