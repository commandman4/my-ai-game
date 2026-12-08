// SERVES: N2 temperatureC (rolled structural steel anisotropic mill-scale, temper blueing 280-400 C & yield; <=6 fetches)
// Ledger: stel | Max fetches: <= 6 | Target GPU budget: <= 1.4 ms

void cbEvalSteel(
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
  // Structural steel: metallic lobe (metalness 0.88..1.0, canonical roughness 0.35, grazing 0.90)
  metalness = mix(0.88, 1.0, clamp(edgeWear + breakMask, 0.0, 1.0));
  float streak = 0.92 + 0.12 * sin(triPos.y * 28.0 + triPos.x * 6.0);
  roughness = clamp(roughness * streak * 0.72, 0.24, 0.58);

  // Real metallurgical oxide temper tint (260-380 C straw -> violet -> steel-blue mill scale) before 500 C weaken
  if (tempC > 240.0 && tempC < 480.0) {
    float bt = smoothstep(240.0, 340.0, tempC) * (1.0 - smoothstep(390.0, 480.0, tempC));
    albedo = mix(albedo, vec3(0.28, 0.34, 0.52), bt * 0.55);
    roughness = clamp(roughness + bt * 0.14, 0.24, 0.72);
  } else if (tempC >= 480.0) {
    // Heavy mill-scale oxidation dulls specular as steel loses stiffness (N1 drops)
    float ox = smoothstep(480.0, 750.0, tempC);
    roughness = mix(roughness, 0.76, ox);
    metalness = mix(metalness, 0.55, ox);
  }

  // Fresh bright shear lip on clean-cut / broken faces
  albedo = mix(albedo, vec3(0.76, 0.79, 0.83), (edgeWear * 0.35 + breakMask * 0.55) * condition);
}
