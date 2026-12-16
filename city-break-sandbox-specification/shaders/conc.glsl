// SERVES: N1 condition (cast concrete matte response, 250-300 C pink diagnostic shift, craze & spall pits; <=5 fetches)
// Ledger: conc | Max fetches: <= 5 | Target GPU budget: <= 1.1 ms

void cbEvalConcrete(
  vec3 triPos,
  vec3 worldPos,
  float condition,
  float tempC,
  float damage,
  float soot,
  float edgeWear,
  float breakMask,
  inout vec3 albedo,
  inout float roughness,
  inout float metalness
) {
  // Concrete is strictly matte (roughness floor 0.88, canonical 0.92, grazing 0.15)
  roughness = max(roughness, 0.88);
  metalness = 0.0;

  // Real forensic concrete diagnostic: ~250-300 C iron-oxide pink/salmon shift, >400 C calcination buff grey
  if (tempC > 160.0 && tempC < 380.0) {
    float pk = smoothstep(160.0, 275.0, tempC) * (1.0 - smoothstep(320.0, 380.0, tempC));
    albedo = mix(albedo, albedo * vec3(1.14, 0.86, 0.84), pk * 0.45);
  } else if (tempC >= 380.0) {
    float calc = smoothstep(380.0, 620.0, tempC);
    albedo = mix(albedo, vec3(0.62, 0.59, 0.56), calc * 0.35);
    roughness = mix(roughness, 0.97, calc);
  }

  // Spall pit & broken-face coarse aggregate reveal (>3 m macro break face + thermal spall)
  float spallMask = clamp(soot * 0.6 + breakMask * 0.85 + edgeWear * 0.35, 0.0, 1.0);
  albedo = mix(albedo, albedo * 1.12 + vec3(0.04, 0.038, 0.034), breakMask * 0.55);
  roughness = clamp(mix(roughness, 0.98, spallMask * 0.65 + (1.0 - condition) * 0.35), 0.88, 0.99);
}
