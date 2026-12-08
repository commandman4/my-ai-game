// SERVES: N8 exposure & N9 wetness via two-lobe energy-conserving BRDF + damped grazing Fresnel (Part V)
// Material grazing response table:
//   CONCRETE: rough 0.92, metal 0.0, grazing 0.15
//   MASONRY:  rough 0.88, metal 0.0, grazing 0.18
//   STEEL:    rough 0.35, metal 1.0, grazing 0.90
//   GLASS:    rough 0.06, metal 0.0, grazing 1.00
//   TIMBER:   rough 0.80, metal 0.0, grazing 0.20

struct CbBrdfParams {
  float roughness;
  float metalness;
  float grazingLimit;
};

CbBrdfParams cbMaterialBrdf(float matId) {
  int m = int(floor(matId + 0.5));
  if (m == 0) return CbBrdfParams(0.92, 0.0, 0.15); // CONCRETE
  if (m == 1) return CbBrdfParams(0.88, 0.0, 0.18); // MASONRY
  if (m == 2) return CbBrdfParams(0.06, 0.0, 1.00); // GLASS
  if (m == 3) return CbBrdfParams(0.35, 1.0, 0.90); // STEEL
  if (m == 4) return CbBrdfParams(0.80, 0.0, 0.20); // TIMBER
  return CbBrdfParams(0.84, 0.0, 0.16);             // LEAF / fallback
}

// Damped Schlick Fresnel respecting per-material grazing ceiling so matte concrete never goes mirror-rim
vec3 cbDampedFresnel(vec3 f0, float grazingLimit, float roughness, float NoV) {
  float f = pow(clamp(1.0 - NoV, 0.0, 1.0), 5.0);
  float maxF = clamp(grazingLimit * (1.0 - roughness * 0.55), 0.04, 1.0);
  return mix(f0, vec3(maxF), f);
}

// Contact ambient occlusion with strict floor 0.35 (Part V: never crushes interior joints to pure black)
float cbContactAO(float rawContact, float edgeProx01) {
  float ao = 1.0 - smoothstep(0.34, 0.50, edgeProx01) * (0.45 * clamp(rawContact, 0.0, 1.0));
  return clamp(ao, 0.35, 1.0);
}

// Two-lobe energy-conserving direct sun + firelight helper (Lambertian diffuse + GGX specular)
vec3 cbDirectTwoLobe(vec3 N, vec3 V, vec3 L, vec3 lightRgb, vec3 albedo, float roughness, float metalness, float grazingLimit) {
  float NoL = max(dot(N, L), 0.0);
  if (NoL <= 0.0) return vec3(0.0);
  float NoV = max(dot(N, V), 1e-4);
  vec3 H = normalize(V + L);
  float NoH = max(dot(N, H), 0.0);
  float VoH = max(dot(V, H), 0.0);

  vec3 f0 = mix(vec3(0.04), albedo, metalness);
  vec3 F = cbDampedFresnel(f0, grazingLimit, roughness, VoH);

  float a = max(0.045, roughness * roughness);
  float a2 = a * a;
  float denom = NoH * NoH * (a2 - 1.0) + 1.0;
  float D = a2 / max(3.14159265 * denom * denom, 1e-5);

  float k = (roughness + 1.0);
  k = (k * k) * 0.125;
  float Gv = NoV / (NoV * (1.0 - k) + k);
  float Gl = NoL / (NoL * (1.0 - k) + k);
  vec3 spec = (D * Gv * Gl * F) / max(4.0 * NoV * NoL, 1e-4);

  vec3 kD = (vec3(1.0) - F) * (1.0 - metalness);
  vec3 diff = kD * albedo * 0.318309886;
  return (diff + spec) * lightRgb * NoL;
}
