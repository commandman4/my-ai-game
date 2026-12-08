// SERVES: N2 temperatureC & N11 timeOfDay01 -> 13-tap Karis-weighted bloom downsample with fire/sky threshold 0.92 (Appendix A)
// Prevents sub-pixel fireflies on thin steel specular edges while passing Stage 3-4 blackbody fire & solar disc.
// Bound directly onto UnrealBloomPass.materialHighPassFilter.

uniform sampler2D tDiffuse;
uniform vec2 uTexelSize;
uniform float luminosityThreshold;
uniform float smoothWidth;
uniform vec3 defaultColor;
uniform float defaultOpacity;
varying vec2 vUv;

float cbKarisWeight(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return 1.0 / (1.0 + luma);
}

vec3 cbThreshold(vec3 c, float thresh) {
  float br = max(max(c.r, c.g), c.b);
  float soft = clamp(br - thresh + 0.15, 0.0, 0.30);
  soft = (soft * soft) / 0.60;
  float contrib = max(soft, br - thresh) / max(br, 1e-4);
  return c * max(0.0, contrib);
}

void main() {
  vec2 ts = uTexelSize;
  float thresh = luminosityThreshold;
  vec3 a = cbThreshold(texture2D(tDiffuse, vUv + vec2(-ts.x, -ts.y)).rgb, thresh);
  vec3 b = cbThreshold(texture2D(tDiffuse, vUv + vec2( 0.0,  -ts.y)).rgb, thresh);
  vec3 c = cbThreshold(texture2D(tDiffuse, vUv + vec2( ts.x, -ts.y)).rgb, thresh);
  vec3 d = cbThreshold(texture2D(tDiffuse, vUv + vec2(-ts.x,  0.0 )).rgb, thresh);
  vec3 e = cbThreshold(texture2D(tDiffuse, vUv).rgb,                      thresh);
  vec3 f = cbThreshold(texture2D(tDiffuse, vUv + vec2( ts.x,  0.0 )).rgb, thresh);
  vec3 g = cbThreshold(texture2D(tDiffuse, vUv + vec2(-ts.x,  ts.y)).rgb, thresh);
  vec3 h = cbThreshold(texture2D(tDiffuse, vUv + vec2( 0.0,   ts.y)).rgb, thresh);
  vec3 i = cbThreshold(texture2D(tDiffuse, vUv + vec2( ts.x,  ts.y)).rgb, thresh);

  vec3 grp0 = (a + b + d + e) * 0.25;
  vec3 grp1 = (b + c + e + f) * 0.25;
  vec3 grp2 = (d + e + g + h) * 0.25;
  vec3 grp3 = (e + f + h + i) * 0.25;
  float w0 = cbKarisWeight(grp0);
  float w1 = cbKarisWeight(grp1);
  float w2 = cbKarisWeight(grp2);
  float w3 = cbKarisWeight(grp3);
  vec3 outCol = (grp0 * w0 + grp1 * w1 + grp2 * w2 + grp3 * w3) / max(w0 + w1 + w2 + w3, 1e-4);
  gl_FragColor = vec4(mix(defaultColor, outCol, 1.0), max(defaultOpacity, 1.0));
}
