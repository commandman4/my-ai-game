// SERVES: N2 temperatureC & N11 timeOfDay01 -> 9-tap tent filter bloom upsample & mip composite (2 mips medium / 3 mips high - Appendix A)
// Bound directly onto UnrealBloomPass.compositeMaterial.

varying vec2 vUv;
uniform sampler2D blurTexture1;
uniform sampler2D blurTexture2;
uniform sampler2D blurTexture3;
uniform sampler2D blurTexture4;
uniform sampler2D blurTexture5;
uniform float bloomStrength;
uniform float bloomRadius;
uniform float bloomFactors[NUM_MIPS];
uniform vec3 bloomTintColors[NUM_MIPS];
uniform vec2 uBaseTexel;

float lerpBloomFactor(const in float factor) {
  float mirrorFactor = 1.2 - factor;
  return mix(factor, mirrorFactor, bloomRadius);
}

vec3 cbTent9(sampler2D tex, vec2 uv, vec2 d) {
  vec3 s = vec3(0.0);
  s += texture2D(tex, uv + vec2(-d.x, -d.y)).rgb * 1.0;
  s += texture2D(tex, uv + vec2( 0.0, -d.y)).rgb * 2.0;
  s += texture2D(tex, uv + vec2( d.x, -d.y)).rgb * 1.0;
  s += texture2D(tex, uv + vec2(-d.x,  0.0)).rgb * 2.0;
  s += texture2D(tex, uv).rgb                    * 4.0;
  s += texture2D(tex, uv + vec2( d.x,  0.0)).rgb * 2.0;
  s += texture2D(tex, uv + vec2(-d.x,  d.y)).rgb * 1.0;
  s += texture2D(tex, uv + vec2( 0.0,  d.y)).rgb * 2.0;
  s += texture2D(tex, uv + vec2( d.x,  d.y)).rgb * 1.0;
  return s * (1.0 / 16.0);
}

void main() {
  vec2 d0 = uBaseTexel * (0.75 + bloomRadius);
  vec3 bloom = vec3(0.0);
  if (bloomFactors[0] > 0.001) bloom += lerpBloomFactor(bloomFactors[0]) * bloomTintColors[0] * cbTent9(blurTexture1, vUv, d0);
  if (bloomFactors[1] > 0.001) bloom += lerpBloomFactor(bloomFactors[1]) * bloomTintColors[1] * cbTent9(blurTexture2, vUv, d0 * 2.0);
  if (bloomFactors[2] > 0.001) bloom += lerpBloomFactor(bloomFactors[2]) * bloomTintColors[2] * cbTent9(blurTexture3, vUv, d0 * 4.0);
  if (bloomFactors[3] > 0.001) bloom += lerpBloomFactor(bloomFactors[3]) * bloomTintColors[3] * texture2D(blurTexture4, vUv).rgb;
  if (bloomFactors[4] > 0.001) bloom += lerpBloomFactor(bloomFactors[4]) * bloomTintColors[4] * texture2D(blurTexture5, vUv).rgb;
  bloom *= 3.0 * bloomStrength;
  float bloomAlpha = max(bloom.r, max(bloom.g, bloom.b));
  gl_FragColor = vec4(bloom, bloomAlpha);
}
