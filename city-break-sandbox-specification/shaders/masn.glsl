// SERVES: N1 condition (running-bond masonry course variation, recessed lime mortar & step-crack roughness; <=6 fetches)
// Ledger: masn | Max fetches: <= 6 | Target GPU budget: <= 1.3 ms

void cbEvalMasonry(
  vec3 triPos,
  float condition,
  float tempC,
  float damage,
  float edgeWear,
  float breakMask,
  inout vec3 albedo,
  inout float roughness,
  inout float metalness
) {
  metalness = 0.0;
  // Deterministic firing-kiln course variation (0 extra fetches)
  float course = floor(triPos.y * 5.0);
  float cvar = 0.94 + 0.12 * fract(sin(course * 91.7) * 4375.5);
  albedo *= cvar;

  // Exposed lime mortar dust whitening on broken faces & chipped 2 cm silhouette edges
  float mortarDust = clamp(breakMask * 0.65 + edgeWear * 0.45 + damage * 0.20, 0.0, 1.0);
  albedo = mix(albedo, vec3(0.73, 0.70, 0.65), mortarDust * 0.32);

  // Vitrification darkening above 450 C
  if (tempC > 450.0) {
    float vit = smoothstep(450.0, 850.0, tempC);
    albedo *= mix(1.0, 0.58, vit);
  }
  roughness = clamp(mix(max(roughness, 0.82), 0.96, (1.0 - condition) * 0.5 + mortarDust * 0.4), 0.78, 0.98);
}
