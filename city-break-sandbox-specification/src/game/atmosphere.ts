// @ts-nocheck
// Sky dome gradient, FogExp2 haze, procedural PMREM environment map,
// Time-of-Day presets (dawn / noon / dusk) & Weather (clear / rain / storm) w/ gameplay effects.
import * as THREE from 'three';
import { G, rnd, clamp } from './core';
import { W } from './pieces';
import { city } from './city';
import { CLOCK, disposalLedger } from './v6';
import { SKY_GLSL } from './glslLoader';
import { ENV_CUBE_FACE_SIZE, createHeadlessEnvCube } from './shaderAtlas';

// Backward-compatible 3 classic TOD presets (dawn / noon / dusk)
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
    bloomStrength: 0.36,
    contrast: 1.04,
    saturation: 0.96,
    overcastBase: 0.05,
    label: 'Dawn',
  },
  noon: {
    zenith: 0x3b7ec2,
    horizon: 0xc2def5,
    ground: 0x6a6c68,
    fog: 0xb7d4ec,
    fogDensity: 0.00036,
    sunColor: 0xfff3e0,
    sunIntensity: 3.15,
    sunElev: 0.92,
    sunAzim: 0.62,
    hemiSky: 0xc8e0ff,
    hemiGround: 0x6a6357,
    hemiIntensity: 1.0,
    exposure: 1.0,
    bloomStrength: 0.26,
    contrast: 1.06,
    saturation: 0.95,
    overcastBase: 0.0,
    label: 'Hard Sun 14:00',
  },
  dusk: {
    zenith: 0x17254a,
    horizon: 0xe66f4c,
    ground: 0x2d2830,
    fog: 0x8d6368,
    fogDensity: 0.00060,
    sunColor: 0xff8f56,
    sunIntensity: 2.35,
    sunElev: 0.17,
    sunAzim: -0.78,
    hemiSky: 0x9aa4cf,
    hemiGround: 0x332b2d,
    hemiIntensity: 0.72,
    exposure: 1.04,
    bloomStrength: 0.42,
    contrast: 1.08,
    saturation: 0.98,
    overcastBase: 0.04,
    label: 'Low Sun 18:30',
  },
};

// v6.0 Part X 10.3: Four signature lighting setups (default: overcast 09:00)
export const LIGHTING_SETUPS: Record<string, any> = {
  overcast: {
    zenith: 0x7b8ea0,
    horizon: 0xc1cbd4,
    ground: 0x5d6266,
    fog: 0xb5bfc8,
    fogDensity: 0.00044,
    sunColor: 0xe8edf2,
    sunIntensity: 1.75,
    sunElev: 0.62,
    sunAzim: 0.48,
    hemiSky: 0xb8c6d4,
    hemiGround: 0x5f615d,
    hemiIntensity: 1.28,
    exposure: 1.02,
    bloomStrength: 0.28,
    contrast: 1.05,
    saturation: 0.88,
    overcastBase: 0.58,
    label: 'Overcast 09:00',
  },
  noon: TOD_PRESETS.noon,
  dusk: TOD_PRESETS.dusk,
  night: {
    zenith: 0x060b18,
    horizon: 0x132038,
    ground: 0x0a0d12,
    fog: 0x0e1624,
    fogDensity: 0.00068,
    sunColor: 0x7fa4d6,
    sunIntensity: 0.48,
    sunElev: 0.54,
    sunAzim: -0.65,
    hemiSky: 0x26395c,
    hemiGround: 0x101318,
    hemiIntensity: 0.42,
    exposure: 1.12,
    bloomStrength: 0.54,
    contrast: 1.10,
    saturation: 0.92,
    overcastBase: 0.12,
    label: 'Night Fire-Lit',
  },
};

export function resolveLightingPreset(key: string) {
  return LIGHTING_SETUPS[key] || TOD_PRESETS[key] || LIGHTING_SETUPS.overcast;
}

export const WEATHER_MODS: Record<string, any> = {
  clear: { rain: 0.0, fogMul: 1.0, sunMul: 1.0, dustDragMul: 1.0, dustLifeMul: 1.0, fireSpreadMul: 1.0, teslaMul: 1.0, teslaRangeMul: 1.0, wind: 0.0 },
  rain:  { rain: 0.65, fogMul: 1.45, sunMul: 0.68, dustDragMul: 1.85, dustLifeMul: 0.62, fireSpreadMul: 0.4, teslaMul: 1.45, teslaRangeMul: 1.35, wind: 4.0 },
  storm: { rain: 1.0, fogMul: 1.9, sunMul: 0.46, dustDragMul: 2.4, dustLifeMul: 0.48, fireSpreadMul: 0.2, teslaMul: 1.85, teslaRangeMul: 1.65, wind: 11.0 },
};

const SKY_VERT = `// SERVES: N11 timeOfDay01 (analytic sky dome vertex)
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = SKY_GLSL;

const _cZ = new THREE.Color(), _cH = new THREE.Color(), _cG = new THREE.Color(), _cF = new THREE.Color();

export const atmosphere: any = {
  dome: null as THREE.Mesh | null,
  uniforms: null as any,
  envRT: null as THREE.WebGLRenderTarget | null,
  envCubeRT: null as THREE.WebGLCubeRenderTarget | null,
  envFaceSize: ENV_CUBE_FACE_SIZE,
  tod: 'overcast',
  weather: 'clear',
  rainLevel: 0,
  lightningCd: 9,
  sunDir: new THREE.Vector3(0.45, 0.78, 0.42).normalize(),
  envRefreshes: 0,
  _lastEnvRefreshS: -99,
  _lastEnvDistrict: '',
  _lastEnvFireNear: false,
  _lastEnvSunDir: new THREE.Vector3(0.45, 0.78, 0.42).normalize(),
  _envRefreshTimestamps: [] as number[],

  getMods() {
    return WEATHER_MODS[atmosphere.weather] || WEATHER_MODS.clear;
  },

  init(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    const p = resolveLightingPreset(atmosphere.tod);
    atmosphere.uniforms = {
      uZenith: { value: new THREE.Color(p.zenith) },
      uHorizon: { value: new THREE.Color(p.horizon) },
      uGround: { value: new THREE.Color(p.ground) },
      uSunDir: { value: atmosphere.sunDir.clone() },
      uSunCol: { value: new THREE.Color(p.sunColor) },
      uOvercast: { value: p.overcastBase || 0 },
      uDebugView: W.uniforms.uDebugView,
    };
    const mat = disposalLedger.track(new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: atmosphere.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }), 'sky-dome-mat');
    const geo = disposalLedger.track(new THREE.SphereGeometry(2600, 24, 16), 'sky-dome-geo');
    const dome = new THREE.Mesh(geo, mat);
    dome.name = 'sky_dome';
    dome.frustumCulled = false;
    dome.userData.skipWinding = true;
    dome.renderOrder = -10;
    scene.add(dome);
    atmosphere.dome = dome;

    scene.fog = new THREE.FogExp2(p.fog, p.fogDensity);
    scene.background = new THREE.Color(p.fog);

    if (renderer) {
      atmosphere.rebuildEnv(scene, renderer, p, null, false, true);
    } else if (!scene.environment) {
      scene.environment = createHeadlessEnvCube();
    }
    G.weatherMods = atmosphere.getMods();
  },

  // Part III 3.6 & v6.5 Part III: 128-face environment cube + PMREM (<= 4 refreshes / min)
  // Includes sky gradient, sun, 4 nearest tall building silhouettes, and nearby fire glow (< 200 m).
  rebuildEnv(
    scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    preset: any,
    focus?: THREE.Vector3 | null,
    fireNear = false,
    force = false,
  ) {
    const now = CLOCK.now;
    atmosphere._envRefreshTimestamps = atmosphere._envRefreshTimestamps.filter((t: number) => now - t < 60);
    if (!force && (atmosphere._envRefreshTimestamps.length >= 4 || now - atmosphere._lastEnvRefreshS < 15)) {
      return false;
    }
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const sGeo = new THREE.SphereGeometry(40, 16, 12);
      const sMat = new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: {
          uZenith: { value: new THREE.Color(preset.zenith) },
          uHorizon: { value: new THREE.Color(preset.horizon) },
          uGround: { value: new THREE.Color(preset.ground) },
          uSunDir: { value: atmosphere.sunDir.clone() },
          uSunCol: { value: new THREE.Color(preset.sunColor) },
          uOvercast: { value: clamp((preset.overcastBase || 0) + atmosphere.getMods().rain * 0.75, 0, 1) },
          uDebugView: { value: 0 },
        },
        side: THREE.BackSide,
        depthWrite: false,
      });
      envScene.add(new THREE.Mesh(sGeo, sMat));
      const tmpGeos: THREE.BufferGeometry[] = [sGeo];
      const tmpMats: THREE.Material[] = [sMat];

      // Add up to 4 nearest tall standing buildings as silhouette boxes for honest horizon bounce
      if (focus && W.buildings && W.buildings.length > 0) {
        const nearest: { b: any; d2: number }[] = [];
        for (let i = 0; i < W.buildings.length; i++) {
          const b = W.buildings[i];
          if (b.destroyed || b.kind !== 'building' || (b.top || 0) < 18) continue;
          const dx = b.cx - focus.x, dz = b.cz - focus.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < 25 || d2 > 280 * 280) continue;
          if (nearest.length < 4) { nearest.push({ b, d2 }); nearest.sort((a, c) => a.d2 - c.d2); }
          else if (d2 < nearest[3].d2) { nearest[3] = { b, d2 }; nearest.sort((a, c) => a.d2 - c.d2); }
        }
        const bMat = new THREE.MeshBasicMaterial({ color: preset.ground });
        tmpMats.push(bMat);
        for (const it of nearest) {
          const b = it.b;
          const sx = Math.max(1.5, Math.min(8, (b.maxX - b.minX) * 0.14));
          const sy = Math.max(2.5, Math.min(18, b.top * 0.18));
          const sz = Math.max(1.5, Math.min(8, (b.maxZ - b.minZ) * 0.14));
          const bg = new THREE.BoxGeometry(sx, sy, sz);
          tmpGeos.push(bg);
          const bm = new THREE.Mesh(bg, bMat);
          const ang = Math.atan2(b.cz - focus.z, b.cx - focus.x);
          bm.position.set(Math.cos(ang) * 24, sy * 0.5 - 3, Math.sin(ang) * 24);
          envScene.add(bm);
        }
      }
      // Subtle warm fire glow hemisphere patch when fire is burning within 200 m
      if (fireNear) {
        const fg = new THREE.SphereGeometry(5, 10, 8);
        const fm = new THREE.MeshBasicMaterial({ color: 0xf25c0c });
        tmpGeos.push(fg); tmpMats.push(fm);
        const mesh = new THREE.Mesh(fg, fm);
        mesh.position.set(0, -10, 14);
        envScene.add(mesh);
      }

      // Render 128x128 6-face environment cube (v6.5 Part III: 128-face envCube) then prefilter via PMREM
      if (!atmosphere.envCubeRT) {
        atmosphere.envCubeRT = disposalLedger.track(
          new THREE.WebGLCubeRenderTarget(ENV_CUBE_FACE_SIZE, {
            format: THREE.RGBAFormat,
            generateMipmaps: true,
            minFilter: THREE.LinearMipmapLinearFilter,
          }),
          'v65-env-cube-128',
        );
      }
      const cubeCam = new THREE.CubeCamera(0.5, 120, atmosphere.envCubeRT);
      cubeCam.update(renderer, envScene);
      const rt = pmrem.fromCubemap(atmosphere.envCubeRT.texture);
      if (atmosphere.envRT) disposalLedger.release(atmosphere.envRT);
      atmosphere.envRT = disposalLedger.track(rt, 'env-pmrem-rt');
      scene.environment = rt.texture;
      tmpGeos.forEach((g) => g.dispose());
      tmpMats.forEach((m) => m.dispose());
      pmrem.dispose();
      atmosphere._lastEnvRefreshS = now;
      atmosphere._lastEnvSunDir.copy(atmosphere.sunDir);
      atmosphere._lastEnvFireNear = fireNear;
      atmosphere._envRefreshTimestamps.push(now);
      atmosphere.envRefreshes++;
      return true;
    } catch {
      return false;
    }
  },

  // Evaluates the 3 Part III 3.6 refresh triggers (sun > 2 deg, fire < 200 m toggle, district change)
  maybeRefreshEnv(scene: THREE.Scene, renderer: THREE.WebGLRenderer | null | undefined, focus: THREE.Vector3 | null | undefined, emitters: ReadonlyArray<{ x: number; z: number }>) {
    if (!renderer || !scene || !focus) return false;
    const distName = city.districtAt ? city.districtAt(focus.x, focus.z).id : '';
    let fireNear = false;
    for (let i = 0; i < emitters.length; i++) {
      const dx = emitters[i].x - focus.x, dz = emitters[i].z - focus.z;
      if (dx * dx + dz * dz <= 200 * 200) { fireNear = true; break; }
    }
    const sunDot = clamp(atmosphere.sunDir.dot(atmosphere._lastEnvSunDir), -1, 1);
    const sunMovedDeg = Math.acos(sunDot) * (180 / Math.PI);
    const triggered = sunMovedDeg > 2.0 || fireNear !== atmosphere._lastEnvFireNear || (distName && distName !== atmosphere._lastEnvDistrict);
    if (!triggered) return false;
    const p = resolveLightingPreset(atmosphere.tod);
    const ok = atmosphere.rebuildEnv(scene, renderer, p, focus, fireNear, false);
    if (ok) atmosphere._lastEnvDistrict = distName;
    return ok;
  },

  apply(tod: string, weather: string, scene: THREE.Scene, sun?: THREE.DirectionalLight, hemi?: THREE.HemisphereLight, renderer?: THREE.WebGLRenderer, bloom?: any) {
    const validTod = (LIGHTING_SETUPS[tod] || TOD_PRESETS[tod]) ? tod : 'overcast';
    const validW = WEATHER_MODS[weather] ? weather : 'clear';
    const changed = validTod !== atmosphere.tod || validW !== atmosphere.weather;
    atmosphere.tod = validTod;
    atmosphere.weather = validW;
    const p = resolveLightingPreset(validTod);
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
      atmosphere.uniforms.uOvercast.value = clamp((p.overcastBase || 0) + wm.rain * 0.78, 0, 1);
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
    W.uniforms.uExposureScale.value = 1 / Math.max(0.5, p.exposure || 1);
    if (bloom) bloom.strength = p.bloomStrength;
    if (changed && renderer && scene) atmosphere.rebuildEnv(scene, renderer, p, G.focus, false, true);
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
    if (atmosphere.envRT) { disposalLedger.release(atmosphere.envRT); atmosphere.envRT = null; }
    if (atmosphere.envCubeRT) { disposalLedger.release(atmosphere.envCubeRT); atmosphere.envCubeRT = null; }
    if (atmosphere.dome) {
      disposalLedger.release(atmosphere.dome.geometry);
      disposalLedger.release(atmosphere.dome.material);
      atmosphere.dome = null;
    }
  },
};
