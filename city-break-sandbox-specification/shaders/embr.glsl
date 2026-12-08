// SERVES: N2 temperatureC & N7 velocityMS (incandescent sparks, spall embers & fire plumes; <=1 fetch, 0.3 ms budget)
// Ledger: embr | Max fetches: <= 1 (0 fetches analytic radial blackbody) | Target GPU budget: <= 0.3 ms
// Authorized > 0.20 thermal emitter in F9 Emissive Ownership view.

varying vec4 vC;
uniform float uDebugView;

void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p);
  if (d > 0.5) discard;
  float core = smoothstep(0.50, 0.06, d);
  float hot = smoothstep(0.24, 0.0, d);
  vec3 rad = vC.rgb * (1.0 + hot * 0.85);
  float alpha = vC.a * core;
  if (alpha < 0.004) discard;

  int dv = int(floor(uDebugView + 0.5));
  if (dv == 6) {
    // F8 FETCH COUNT: 0 fetches -> green
    gl_FragColor = vec4(0.12, 0.86, 0.26, max(0.35, alpha));
    return;
  }
  if (dv == 7) {
    // F9 EMISSIVE OWNERSHIP: authorized thermal blackbody emitter (warm gold-amber confirmation)
    gl_FragColor = vec4(1.0, 0.55, 0.08, alpha);
    return;
  }
  if (dv == 8) {
    // F10 OVERDRAW: additive overdraw counter contribution
    gl_FragColor = vec4(0.14, 0.07, 0.02, 1.0);
    return;
  }
  gl_FragColor = vec4(rad, alpha);
}
