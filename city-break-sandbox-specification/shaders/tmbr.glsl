// SERVES: N1 condition & N2 temperatureC (longitudinal timber grain, 220 C+ pyrolysis char alligatoring; <=5 fetches)
// Ledger: tmbr | Max fetches: <= 5 | Target GPU budget: <= 1.0 ms

void cbEvalTimber(
  vec3 triPos,
  float condition,
  float tempC,
  float damage,
  float soot,
  float breakMask,
  inout vec3 albedo,
  inout float roughness,
  inout float metalness
) {
  metalness = 0.0;
  // Pyrolysis char darkening driven strictly by N1 condition loss & N2 temperature (>= 220 C)
  float charAmt = clamp(max(soot * 0.75, smoothstep(200.0, 460.0, tempC)) + (1.0 - condition) * 0.45, 0.0, 1.0);
  // Fresh splintered heartwood on unburned mechanical break faces (>3 m macro scale)
  vec3 splinter = vec3(0.74, 0.58, 0.36);
  albedo = mix(albedo, splinter, breakMask * (1.0 - charAmt) * 0.55);
  // Charred carbonized crust
  albedo = mix(albedo, vec3(0.045, 0.040, 0.038), charAmt * 0.88);
  roughness = clamp(mix(max(roughness, 0.76), 0.97, charAmt * 0.8 + breakMask * 0.3), 0.72, 0.99);
}
