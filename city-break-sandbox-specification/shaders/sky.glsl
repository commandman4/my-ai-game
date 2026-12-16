// SERVES: N11 timeOfDay01 (3-colour sky dome gradient with 2.2-power zenith curve & locked sun lobe - Part IX)
// Ledger: sky | Max fetches: 0 | Authorized > 0.20 sky radiance in F9 Emissive Ownership view.

uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uOvercast;
uniform float uDebugView;
varying vec3 vDir;

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  // v6.5 3-colour sky dome: 2.2-power horizon-to-zenith falloff keeps horizon luminous & zenith deep
  float zCurve = pow(clamp(1.0 - max(h, 0.0), 0.0, 1.0), 2.2);
  vec3 upper = mix(uZenith, uHorizon, zCurve);
  vec3 lower = mix(uHorizon, uGround, pow(clamp(-h, 0.0, 1.0), 0.48));
  vec3 sky = h >= 0.0 ? upper : lower;

  // Locked sun Mie halo + crisp solar disc (suppressed under overcast/storm)
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  float glow = pow(sd, 12.0) * 0.26 + pow(sd, 180.0) * 1.05;
  sky += uSunCol * glow * (1.0 - uOvercast * 0.78);

  // Overcast desaturation wash driven by weather & preset
  float lum = dot(sky, vec3(0.2126, 0.7152, 0.0722));
  sky = mix(sky, vec3(lum * 0.68, lum * 0.72, lum * 0.78), uOvercast * 0.62);

  int dv = int(floor(uDebugView + 0.5));
  if (dv == 6) {
    // F8 FETCH COUNT: 0 fetches -> dark green sky reference
    gl_FragColor = vec4(0.06, 0.28, 0.10, 1.0);
    return;
  }
  if (dv == 7) {
    // F9 EMISSIVE OWNERSHIP: sky is authorized > 0.20 radiance (cool cyan confirmation)
    float skyLum = dot(sky, vec3(0.2126, 0.7152, 0.0722));
    gl_FragColor = vec4(vec3(0.08, 0.32, 0.48) * clamp(skyLum, 0.2, 1.5), 1.0);
    return;
  }
  if (dv == 8) {
    // F10 OVERDRAW: 1 background draw
    gl_FragColor = vec4(0.05, 0.05, 0.08, 1.0);
    return;
  }
  gl_FragColor = vec4(sky, 1.0);
}
