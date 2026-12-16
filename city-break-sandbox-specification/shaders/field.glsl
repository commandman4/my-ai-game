// SERVES: N2/N9 64x64 5 Hz Field Atlas (heat, smoke, 2-channel wind, moisture) + 512x512 Noise Atlas (Part III)
// Field Atlas RGBA8 layout (updated every 200 ms on raw dt):
//   R = normalized thermal heat intensity [0..1]
//   G = lingering smoke / dust optical density [0..1]
//   B = packed wind X / moisture carrier (decoded with uFieldWind)
//   A = local moisture / wetness [0..1] (rain quench + tsunami wash)
// Legacy HeatField RGBA8 compatibility is preserved via uHeatTex (warmth RGB + strength A).

struct CbFieldSample {
  float heat;
  float smoke;
  vec2  wind;
  float moisture;
};

CbFieldSample cbSampleFieldAtlas(sampler2D fieldTex, vec4 bounds, vec2 windBase, vec3 worldPos, inout float fetchCount) {
  CbFieldSample s;
  s.heat = 0.0;
  s.smoke = 0.0;
  s.wind = windBase;
  s.moisture = 0.0;
  if (bounds.z > 1.0) {
    vec2 fuv = (worldPos.xz - bounds.xy) / bounds.zw;
    if (fuv.x > 0.0 && fuv.x < 1.0 && fuv.y > 0.0 && fuv.y < 1.0) {
      vec4 raw = texture2D(fieldTex, fuv);
      fetchCount += 1.0;
      float hAtten = clamp(1.0 - worldPos.y / 52.0, 0.0, 1.0);
      s.heat = raw.r * hAtten;
      s.smoke = raw.g * hAtten;
      float wx = (raw.b * 2.0 - 1.0) * 14.0;
      s.wind = mix(windBase, vec2(wx, windBase.y), 0.5);
      s.moisture = raw.a;
    }
  }
  return s;
}

// Non-fire indirect warm bounce from 64x64 heat/field texture - strictly capped <= 0.18 (Part VI / C-17)
vec3 cbIndirectFireBounce(vec4 heatSample, float worldY) {
  float hFade = clamp(1.0 - worldY / 42.0, 0.0, 1.0);
  return min(vec3(0.18), heatSample.rgb * heatSample.a * 0.22 * hFade);
}
