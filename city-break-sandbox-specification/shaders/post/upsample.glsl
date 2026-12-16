// SERVES: N1..N4 half-res RGBA8 Structure Buffer 9-tap depth-aware bilateral upsample (Part III / Appendix A)
// Preserves crisp silhouette & structural piece boundaries across 1/2-res -> full-res upsample without haloing.

uniform sampler2D tStructHalf;
uniform sampler2D tDepthHalf;
uniform sampler2D tDepthFull;
uniform vec2 uHalfTexel;
varying vec2 vUv;

void main() {
  float centerDepth = texture2D(tDepthFull, vUv).r;
  vec4 accum = vec4(0.0);
  float wSum = 0.0;

  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 off = vec2(float(dx), float(dy)) * uHalfTexel;
      vec2 suv = clamp(vUv + off, vec2(0.001), vec2(0.999));
      vec4 s = texture2D(tStructHalf, suv);
      float d = texture2D(tDepthHalf, suv).r;
      float spatialW = (dx == 0 && dy == 0) ? 4.0 : ((dx == 0 || dy == 0) ? 2.0 : 1.0);
      float depthDiff = abs(d - centerDepth);
      float depthW = exp(-depthDiff * 180.0);
      float w = spatialW * depthW;
      accum += s * w;
      wSum += w;
    }
  }
  gl_FragColor = wSum > 1e-5 ? (accum / wSum) : texture2D(tStructHalf, vUv);
}
