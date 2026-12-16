// SERVES: N2 temperatureC (20..1200 C) -> 6-entry linear-space blackbody ramp & exposure gate (Part VI / C-17)
// Emissive ownership law: ONLY thermal blackbody (N2 >= 300 C) and sky may emit > 0.20 linear radiance.
// Non-fire bounce is clamped strictly <= 0.18.

#define CB_EMISSIVE_CEILING_NON_FIRE 0.18

// 6-entry linear-space blackbody ramp across 4 thermal stages (20 C ambient -> 1100+ C white-orange)
// Stops:
//   [0]  300 C  (#3a0d05 -> linear 0.042, 0.004, 0.001, em 0.04)  stage 2 onset
//   [1]  500 C  (#6b1003 -> linear 0.147, 0.005, 0.001, em 0.35)  stage 2 -> 3
//   [2]  650 C  (#94200a -> linear 0.300, 0.014, 0.003, em 0.85)  stage 3 dull cherry
//   [3]  800 C  (#f25c0c -> linear 0.888, 0.107, 0.004, em 1.65)  stage 3 -> 4 bright orange
//   [4]  950 C  (#ff8b1f -> linear 1.000, 0.258, 0.014, em 2.40)  stage 4 yellow-orange
//   [5] 1100 C  (#ffd08a -> linear 1.000, 0.630, 0.254, em 3.10)  stage 4 incandescent
vec3 cbBlackbody6(float tempC, float simTimeSec, float exposureScale) {
  if (tempC < 300.0) return vec3(0.0);
  vec3 c0 = vec3(0.227, 0.051, 0.020);
  vec3 c1 = vec3(0.420, 0.063, 0.012);
  vec3 c2 = vec3(0.580, 0.125, 0.039);
  vec3 c3 = vec3(0.949, 0.361, 0.047);
  vec3 c4 = vec3(1.000, 0.545, 0.122);
  vec3 c5 = vec3(1.000, 0.816, 0.541);

  vec3 col = c0;
  float em = 0.0;
  if (tempC < 500.0) {
    float k = smoothstep(300.0, 500.0, tempC);
    col = mix(c0, c1, k);
    em = mix(0.04, 0.35, k);
  } else if (tempC < 650.0) {
    float k = (tempC - 500.0) / 150.0;
    col = mix(c1, c2, k);
    em = mix(0.35, 0.85, k);
  } else if (tempC < 800.0) {
    float k = (tempC - 650.0) / 150.0;
    col = mix(c2, c3, k);
    em = mix(0.85, 1.65, k);
  } else if (tempC < 950.0) {
    float k = (tempC - 800.0) / 150.0;
    col = mix(c3, c4, k);
    em = mix(1.65, 2.40, k);
  } else {
    float k = clamp((tempC - 950.0) / 150.0, 0.0, 1.0);
    col = mix(c4, c5, k);
    em = mix(2.40, 3.10, k);
  }
  // 0.7 Hz Stage-4 pulsation (>= 820 C) driven by simulation time so paused frame freezes cleanly (Law 3)
  float pulse = tempC >= 820.0 ? (1.0 + 0.12 * sin(simTimeSec * 4.3982297)) : 1.0;
  float expGate = clamp(exposureScale, 0.65, 1.35);
  return col * (em * pulse * expGate);
}

// Backward-compatible 2-arg entry point
vec3 cbBlackbody(float tempC, float simTimeSec) {
  return cbBlackbody6(tempC, simTimeSec, 1.0);
}
