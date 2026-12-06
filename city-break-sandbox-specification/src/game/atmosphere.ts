// @ts-nocheck
// Sky dome gradient, FogExp2 haze, procedural PMREM environment map,
// Time-of-Day presets (dawn / noon / dusk) & Weather (clear / rain / storm) w/ gameplay effects.
import * as THREE from 'three';
import { G, rnd, clamp } from './core';
import { W } from './pieces';
import { city } from './city';

export const TOD_PRESETS: Record<string, any> = {
  dawn: {
    zenith: 0x2d4a7a,
    horizon: 0xf0a672,
    ground: 0x4b423c,
    fog: 0xd9a888,
    fogDensity: 0.00056,
    sunColor: 0xffc082,
    sunIntensity: 2.7,
    sunElev: 0.24,
    sunAzim: 0.42,
    hemiSky: 0xffcfaa,
    hemiGround: 0x4e423a,
    hemiIntensity: 0.85,
    exposure: 1.02,
    bloomStrength: 0.38,
  },
  noon: {
    zenith: 0x3b7ec2,
    horizon: 0xc2def5,
    ground: 0x6a6c68,
    fog: 0xb7d4ec,
    fogDensity: 0.00038,
    sunColor: 0xfff3e0,
    sunIntensity: 3.2,
    sunElev: 0.92,
    sunAzim: 0.62,
    hemiSky: 0xc8e0ff,
    hemiGround: 0x6a6357,
    hemiIntensity: 1.05,
    exposure: 1.0,
    bloomStrength: 0.28,
  },
  dusk: {
    zenith: 0x17254a,
    horizon: 0xe66f4c,
    ground: 0x2d2830,
    fog: 0x8d6368,
    fogDensity: 0.00062,
    sunColor: 0xff8f56,
    sunIntensity: 2.35,
    sunElev: 0.17,
    sunAzim: -0.78,
    hemiSky: 0x9aa4cf,
    hemiGround: 0x332b2d,
    hemiIntensity: 0.72,
    exposure: 1.06,
    bloomStrength: 0.44,
  },
};

export const WEATHER_MODS: Record<string, any> = {
  clear: { rain: 0.0, fogMul: 1.0, sunMul: 1.0, dustDragMul: 1.0, dustLifeMul: 1.0, fireSpreadMul: 1.0, teslaMul: 1.0, teslaRangeMul: 1.0, wind: 0.0 },
  rain:  { rain: 0.65, fogMul: 1.45, sunMul: 0.68, dustDragMul: 1.85, dustLifeMul: 0.62, fireSpreadMul: 0.4, teslaMul: 1.45, teslaRangeMul: 1.35, wind: 4.0 },
  storm: { rain: 1.0, fogMul: 1.9, sunMul: 0.46, dustDragMul: 2.4, dustLifeMul: 0.48, fireSpreadMul: 0.2, teslaMul: 1.85, teslaRangeMul: 1.65, wind: 11.0 },
};

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uOvercast;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 sky = h >= 0.0
    ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.52))
    : mix(uHorizon, uGround, pow(clamp(-h, 0.0, 1.0), 0.45));
  // Soft atmospheric Mie glow around sun
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  float glow = pow(sd, 12.0) * 0.28 + pow(sd, 180.0) * 1.1;
  sky += uSunCol * glow * (1.0 - uOvercast * 0.78);
  // Subtle overcast wash for rain/storm
  float lum = dot(sky, vec3(0.299, 0.587, 0.114));
  sky = mix(sky, vec3(lum * 0.68, lum * 0.72, lum * 0.78), uOvercast * 0.62);
  gl_FragColor = vec4(sky, 1.0);
}`;

const _cZ = new THREE.Color(), _cH = new THREE.Color(), _cG = new THREE.Color(), _cF = new THREE.Color();

export const atmosphere: any = {
  dome: null as THREE.Mesh | null,
  uniforms: null as any,
  envRT: null as THREE.WebGLRenderTarget | null,
  tod: 'noon',
  weather: 'clear',
  rainLevel: 0,
  lightningCd: 9,
  sunDir: new THREE.Vector3(0.45, 0.78, 0.42).normalize(),

  getMods() {
    return WEATHER_MODS[atmosphere.weather] || WEATHER_MODS.clear;
  },

  init(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    const p = TOD_PRESETS.noon;
    atmosphere.uniforms = {
      uZenith: { value: new THREE.Color(p.zenith) },
      uHorizon: { value: new THREE.Color(p.horizon) },
      uGround: { value: new THREE.Color(p.ground) },
      uSunDir: { value: atmosphere.sunDir.clone() },
      uSunCol: { value: new THREE.Color(p.sunColor) },
      uOvercast: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: atmosphere.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2600, 24, 16), mat);
    dome.name = 'sky_dome';
    dome.frustumCulled = false;
    dome.userData.skipWinding = true;
    dome.renderOrder = -10;
    scene.add(dome);
    atmosphere.dome = dome;

    scene.fog = new THREE.FogExp2(p.fog, p.fogDensity);
    scene.background = new THREE.Color(p.fog);

    if (renderer) {
      atmosphere.rebuildEnv(scene, renderer, p);
    }
    G.weatherMods = atmosphere.getMods();
  },

  rebuildEnv(scene: THREE.Scene, renderer: THREE.WebGLRenderer, preset: any) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const sMat = new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          uZenith: { value: new THREE.Color(preset.zenith) },
          uHorizon: { value: new THREE.Color(preset.horizon) },
          uGround: { value: new THREE.Color(preset.ground) },
          uSunDir: { value: atmosphere.sunDir.clone() },
          uSunCol: { value: new THREE.Color(preset.sunColor) },
          uOvercast: { value: atmosphere.getMods().rain * 0.8 },
        },
        side: THREE.BackSide,
        depthWrite: false,
      });
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(40, 16, 12), sMat));
      const rt = pmrem.fromScene(envScene, 0.04);
      if (atmosphere.envRT) atmosphere.envRT.dispose();
      atmosphere.envRT = rt;
      scene.environment = rt.texture;
      sMat.dispose();
      pmrem.dispose();
    } catch {
      // Safe fallback in headless or restricted contexts
    }
  },

  apply(tod: string, weather: string, scene: THREE.Scene, sun?: THREE.DirectionalLight, hemi?: THREE.HemisphereLight, renderer?: THREE.WebGLRenderer, bloom?: any) {
    const validTod = TOD_PRESETS[tod] ? tod : 'noon';
    const validW = WEATHER_MODS[weather] ? weather : 'clear';
    const changed = validTod !== atmosphere.tod || validW !== atmosphere.weather;
    atmosphere.tod = validTod;
    atmosphere.weather = validW;
    const p = TOD_PRESETS[validTod];
    const wm = WEATHER_MODS[validW];
    atmosphere.rainLevel = wm.rain;
    G.weatherMods = wm;
    W.uniforms.uRain.value = wm.rain;
    if (city.setWaterWetness) city.setWaterWetness(wm.rain);

    const elev = p.sunElev, az = p.sunAzim;
    atmosphere.sunDir.set(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az)).normalize();

    if (atmosphere.uniforms) {
      atmosphere.uniforms.uZenith.value.set(p.zenith);
      atmosphere.uniforms.uHorizon.value.set(p.horizon);
      atmosphere.uniforms.uGround.value.set(p.ground);
      atmosphere.uniforms.uSunDir.value.copy(atmosphere.sunDir);
      atmosphere.uniforms.uSunCol.value.set(p.sunColor);
      atmosphere.uniforms.uOvercast.value = wm.rain * 0.85;
    }
    _cF.set(p.fog);
    if (wm.rain > 0) _cF.lerp(_cZ.set(0x52606e), wm.rain * 0.55);
    if (scene?.fog && 'density' in scene.fog) {
      scene.fog.color.copy(_cF);
      scene.fog.density = p.fogDensity * wm.fogMul;
    }
    if (scene?.background?.isColor) scene.background.copy(_cF);
    if (sun) {
      sun.color.set(p.sunColor);
      sun.intensity = p.sunIntensity * wm.sunMul;
    }
    if (hemi) {
      hemi.color.set(p.hemiSky);
      hemi.groundColor.set(p.hemiGround);
      hemi.intensity = p.hemiIntensity * (1 - wm.rain * 0.25);
    }
    if (renderer) renderer.toneMappingExposure = p.exposure;
    if (bloom) bloom.strength = p.bloomStrength;
    if (changed && renderer && scene) atmosphere.rebuildEnv(scene, renderer, p);
    void _cH; void _cG;
  },

  update(dt: number, focus: THREE.Vector3, fx: any, onStormBolt?: (x: number, z: number) => void) {
    if (atmosphere.dome && focus) {
      atmosphere.dome.position.set(focus.x, 0, focus.z);
    }
    const wm = atmosphere.getMods();
    if (wm.rain > 0.05 && fx?.dustP && focus && dt > 0) {
      const count = Math.ceil((wm.rain > 0.8 ? 22 : 12) * clamp(fx.q(), 0.2, 1));
      const rSpan = 95;
      for (let i = 0; i < count; i++) {
        const rx = focus.x + (rnd() - 0.5) * rSpan * 2;
        const rz = focus.z + (rnd() - 0.5) * rSpan * 2;
        const ry = 35 + rnd() * 55;
        fx.dustP.spawn(rx, ry, rz, -wm.wind * 0.8, -58, wm.wind * 0.3, 0.9, 0.55, 0.76, 0.84, 0.94, 0.32, 0, 0.05, -20);
      }
    }
    if (atmosphere.weather === 'storm' && dt > 0) {
      atmosphere.lightningCd -= dt;
      if (atmosphere.lightningCd <= 0) {
        atmosphere.lightningCd = 5.5 + rnd() * 8;
        if (fx) fx.screenFlash(0.18);
        if (onStormBolt && focus) {
          onStormBolt(focus.x + (rnd() - 0.5) * 260, focus.z + (rnd() - 0.5) * 260);
        }
      }
    }
  },

  dispose() {
    if (atmosphere.envRT) { atmosphere.envRT.dispose(); atmosphere.envRT = null; }
    if (atmosphere.dome) {
      atmosphere.dome.geometry?.dispose();
      atmosphere.dome.material?.dispose();
      atmosphere.dome = null;
    }
  },
};
