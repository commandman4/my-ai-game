// @ts-nocheck
import * as THREE from 'three';
import { G, rnd, clamp, _c1 } from './core';
import { heatField, settleCamera, CLOCK, disposalLedger } from './v6';
import { DUST_GLSL, EMBR_GLSL } from './glslLoader';
import { fieldAtlas, getNoiseAtlas } from './shaderAtlas';

const _hsl = { h: 0, s: 0, l: 0 };
const _fo = new THREE.Vector3();
const _fq = new THREE.Quaternion();

// v6.5 Shader Atlas (/shaders/dust.glsl + /shaders/embr.glsl):
// Volumetric dust sprite shader (sole documented <=9 fetch exception, soft-depth fade, 64x64 field & heat tinting,
// 1.5..40 px medium / 1.5..56 px high point clamp) + velocity-streaked blackbody embers (<=1 fetch).
const DUST_VERT = `// SERVES: N6 massKg & N10 settleTimeS (dust vertex sprite size clamp)
attribute float aSize;
attribute vec4 aCol;
varying vec4 vC;
varying vec3 vWp;
varying float vViewZ;
uniform float uScale;
uniform float uPointMin;
uniform float uPointMax;
void main(){
  vC = aCol;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWp = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vViewZ = -mv.z;
  if (aSize <= 0.0001 || aCol.a <= 0.002) {
    gl_PointSize = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float rawPx = aSize * uScale / max(0.5, -mv.z);
  gl_PointSize = clamp(rawPx, uPointMin, uPointMax);
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FRAG = DUST_GLSL;

const GLOW_VERT = `// SERVES: N2 temperatureC & N7 velocityMS (velocity-projected blackbody ember sprite)
attribute float aSize;
attribute vec4 aCol;
attribute vec3 aVel;
varying vec4 vC;
varying vec2 vVelDir;
varying float vSpeed;
uniform float uScale;
void main(){
  vC = aCol;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  if (aSize <= 0.0001 || aCol.a <= 0.002) {
    gl_PointSize = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vVelDir = vec2(0.0, 1.0);
    vSpeed = 0.0;
    return;
  }
  vec3 vView = (viewMatrix * vec4(aVel, 0.0)).xyz;
  vSpeed = length(aVel);
  vec2 vd = vec2(vView.x, -vView.y);
  float vl = length(vd);
  vVelDir = vl > 1e-3 ? vd / vl : vec2(0.0, 1.0);
  gl_PointSize = clamp(aSize * uScale / max(0.5, -mv.z), 1.5, 96.0);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAG = EMBR_GLSL;

class Particles {
  max: number; points: THREE.Points; pos: Float32Array; col: Float32Array; size: Float32Array;
  vel: Float32Array; life: Float32Array; maxLife: Float32Array; grow: Float32Array; drag: Float32Array; grav: Float32Array;
  a0: Float32Array; s0: Float32Array; peakSec: Float32Array; cur = 0; alive = 0; isDust: boolean;
  constructor(max: number, additive: boolean, uniforms: any) {
    this.max = max;
    this.isDust = !additive;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.grow = new Float32Array(max); this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    this.a0 = new Float32Array(max); this.s0 = new Float32Array(max); this.peakSec = new Float32Array(max);
    const g = disposalLedger.track(new THREE.BufferGeometry(), additive ? 'fx-glow-geo' : 'fx-dust-geo');
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aVel', new THREE.BufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage));
    const m = disposalLedger.track(new THREE.ShaderMaterial({
      vertexShader: additive ? GLOW_VERT : DUST_VERT,
      fragmentShader: additive ? GLOW_FRAG : DUST_FRAG,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }), additive ? 'fx-glow-mat' : 'fx-dust-mat');
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }
  spawn(x, y, z, vx, vy, vz, life, size, r, g, b, a, grow = 0, drag = 0.5, grav = 0, peakS?: number) {
    const i = this.cur; this.cur = (this.cur + 1) % this.max;
    const i3 = i * 3, i4 = i * 4;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = life; this.maxLife[i] = life; this.s0[i] = size; this.grow[i] = grow; this.drag[i] = drag; this.grav[i] = grav;
    // v6.0 Part I 1.6 B2 & Part X 10.5: dust peaks 300-600 ms after release (not frame 1!)
    this.peakSec[i] = peakS != null ? peakS : (this.isDust ? Math.min(life * 0.42, 0.30 + (i % 7) * 0.045) : life * 0.10);
    this.col[i4] = r; this.col[i4 + 1] = g; this.col[i4 + 2] = b; this.a0[i] = a;
    this.col[i4 + 3] = this.isDust ? a * 0.08 : a;
    this.size[i] = size;
  }
  update(dt: number) {
    if (dt <= 0) return;
    let n = 0;
    const { pos, vel, life, maxLife, size, s0, grow, drag, grav, col, a0, peakSec } = this;
    for (let i = 0; i < this.max; i++) {
      const l = life[i];
      if (l <= 0) { if (size[i] !== 0) { size[i] = 0; col[i * 4 + 3] = 0; } continue; }
      n++;
      life[i] = l - dt;
      const k = 1 - Math.min(1, drag[i] * dt), i3 = i * 3;
      vel[i3] *= k; vel[i3 + 1] = vel[i3 + 1] * k + grav[i] * dt; vel[i3 + 2] *= k;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      if (pos[i3 + 1] < 0.05 && grav[i] !== 0) { pos[i3 + 1] = 0.05; vel[i3 + 1] *= -0.15; }
      const elapsed = maxLife[i] - Math.max(0, life[i]);
      const age = Math.min(1, elapsed / Math.max(0.01, maxLife[i]));
      size[i] = s0[i] * (1 + grow[i] * age);
      const pk = Math.max(0.02, peakSec[i]);
      const env = elapsed < pk
        ? (elapsed / pk) * (elapsed / pk * (3 - 2 * (elapsed / pk)))
        : Math.max(0, 1 - (elapsed - pk) / Math.max(0.05, maxLife[i] - pk));
      col[i * 4 + 3] = a0[i] * env;
    }
    this.alive = n;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aCol.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    if (g.attributes.aVel) g.attributes.aVel.needsUpdate = true;
  }
  clear() {
    this.life.fill(0); this.size.fill(0); this.vel.fill(0); this.alive = 0;
    for (let i = 3; i < this.col.length; i += 4) this.col[i] = 0;
    const g = this.points.geometry;
    g.attributes.aCol.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
    if (g.attributes.aVel) g.attributes.aVel.needsUpdate = true;
  }
}

export const fx: any = {
  hooks: { burn: null, spread: null, crater: null },
  trauma: 0, recoil: 0, rumble: 0, t: 0,
  fires: [] as any[],
  aftermath: [] as any[],
  effects: [] as any[],
  curtains: [] as any[], // B2: delayed outward air-displacement dust curtains (110-180 ms)
  dustCapScale: 1.0,     // Part IV 4.4 runtime single-item degrade lever
  init(scene: THREE.Scene) {
    fx.scene = scene;
    const noiseTex = getNoiseAtlas().texture;
    fx.uniforms = {
      uScale: { value: 800 },
      uPointMin: { value: 1.5 },
      uPointMax: { value: 40.0 }, // M4: 40 px medium default, 56 px high
      uHeatTex: { value: heatField.texture },
      uHeatBounds: { value: heatField.bounds },
      uFieldTex: { value: fieldAtlas.texture },
      uNoiseTex: { value: noiseTex },
      uDepthTex: { value: null },
      uHasDepth: { value: 0.0 },
      uNearFar: { value: new THREE.Vector2(1.0, 2600.0) },
      uInvRes: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      uExposureScale: { value: 1.0 },
      uDebugView: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uTime: { value: 0 },
      uDustQuality: { value: 0.0 }, // 0 = medium fallback, 1 = high
    };
    // 4,800 pooled GPU particles (3,000 dust/smoke/rain + 1,800 additive fire/sparks)
    fx.dustP = new Particles(3000, false, fx.uniforms);
    fx.glowP = new Particles(1800, true, fx.uniforms);
    scene.add(fx.dustP.points, fx.glowP.points);
    // pooled explosion light (the only extra light)
    fx.light = new THREE.PointLight(0xffa860, 0, 400, 2);
    fx.lightI = 0; fx.lightColor = new THREE.Color(0xffa860);
    scene.add(fx.light);
    // rings
    const rg = new THREE.RingGeometry(0.92, 1, 64); rg.rotateX(-Math.PI / 2);
    fx.rings = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.visible = false; m.userData = { life: 0, max: 1, r: 1 }; m.renderOrder = 4; scene.add(m); fx.rings.push(m);
    }
    const sg = new THREE.SphereGeometry(1, 28, 18);
    fx.domes = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false; m.userData = { life: 0, max: 1, r: 1 }; m.renderOrder = 4; scene.add(m); fx.domes.push(m);
    }
    // bolts — crossed-ribbon pairs (visible from any angle), 30-slot pool.
    // v6.7: never drop a strike: when the pool is full the OLDEST bolt is recycled.
    fx.bolts = [];
    for (let i = 0; i < 30; i++) {
      const N = 14;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(N * 2 * 2 * 3); // 2 strips x N points x 2 sides
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const idx: number[] = [];
      for (let s = 0; s < 2; s++) {
        const base = s * N * 2;
        for (let k = 0; k < N - 1; k++) {
          const a = base + k * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      geo.setIndex(idx);
      const l = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xbfd8ff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      }));
      l.visible = false; l.frustumCulled = false; l.userData = { life: 0 }; l.renderOrder = 5;
      scene.add(l); fx.bolts.push(l);
    }
    // storm clouds (the Thunderstorm tool's promised cloud — v6.7)
    fx.clouds = [];
    // scorch decals
    const dg = new THREE.CircleGeometry(1, 20); dg.rotateX(-Math.PI / 2);
    fx.decals = []; fx.decalI = 0;
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.visible = false; m.position.y = 0.06; scene.add(m); fx.decals.push(m);
    }
  },
  q() { return (G.settings?.particles ?? 1) * (G.quality ?? 1); },
  palette(c: number) {
    _c1.set(c);
    if (G.settings?.cbSafe) { // no-red/no-green option: keep neutral grey grey; map green->blue and warm->yellow
      _c1.getHSL(_hsl);
      if (_hsl.s > 0.08) {
        if (_hsl.h >= 0.20 && _hsl.h <= 0.48) _c1.setHSL(0.58, Math.max(0.45, _hsl.s), Math.max(0.35, _hsl.l));
        else if (_hsl.h < 0.20 || _hsl.h > 0.85) _c1.setHSL(0.13, Math.max(0.55, _hsl.s), Math.max(0.35, _hsl.l));
      }
    }
    return _c1;
  },
  dust(x, y, z, color, n = 8, size = 4, spread = 4, up = 1.5, life = 2.5) {
    n = Math.ceil(n * fx.q()); if (n < 1) return;
    const wm = G.weatherMods || { dustDragMul: 1, dustLifeMul: 1 };
    const c = fx.palette(color);
    const drag = 0.9 * wm.dustDragMul;
    const lMul = wm.dustLifeMul;
    const windX = (wm.wind || 1.2) * 0.45; // Part X 10.5 Rule 3: downwind drift, never symmetrical
    const windZ = (wm.wind || 1.2) * 0.22;
    const capped = Math.max(1, Math.round(n * (fx.dustCapScale ?? 1)));
    for (let i = 0; i < capped; i++) {
      const a = rnd() * 6.283, s = rnd() * spread;
      const lf = life * lMul * (0.7 + rnd() * 0.75);
      fx.dustP.spawn(x + (rnd() - 0.5) * size * 0.4, y + rnd() * size * 0.3, z + (rnd() - 0.5) * size * 0.4,
        Math.cos(a) * s + windX * (0.4 + rnd() * 0.6), rnd() * up + 0.3, Math.sin(a) * s + windZ * (0.4 + rnd() * 0.6),
        lf, size * (0.6 + rnd() * 0.8),
        c.r * (0.85 + rnd() * 0.3), c.g * (0.85 + rnd() * 0.3), c.b * (0.85 + rnd() * 0.3),
        0.55, 1.6, drag, wm.dustDragMul > 1.2 ? -2.2 : -0.35, 0.32 + rnd() * 0.26);
    }
  },
  // v6.0 Part I 1.6 B2 & B3: Delayed outward air-displacement dust curtain (110-180 ms) + ground surface answer
  dustCurtain(x: number, y: number, z: number, color: number, radius = 6, massKg = 10000) {
    if (fx.curtains.length >= 24) fx.curtains.shift();
    fx.curtains.push({
      x, y: Math.max(0.25, y), z, color, radius: clamp(radius, 3, 28),
      massKg, delay: 0.11 + rnd() * 0.07, // 110..180 ms after impact
    });
  },
  surfaceAnswer(x: number, z: number, radius = 5) {
    fx.decal(x, z, clamp(radius * 0.9, 2.2, 22));
    fx.ring(x, 0.22, z, clamp(radius * 1.4, 3, 28), 0xc9c3b8, 0.45, 0.22);
  },
  smoke(x, y, z, n = 3, size = 3, rise = 5, life = 4, dark = 0.25) {
    n = Math.ceil(n * fx.q()); if (n < 1) return;
    const cb = G.settings?.cbSafe;
    for (let i = 0; i < n; i++) {
      const g = dark + rnd() * 0.1;
      fx.dustP.spawn(x + (rnd() - 0.5) * size, y, z + (rnd() - 0.5) * size, (rnd() - 0.5) * 2, rise * (0.6 + rnd() * 0.6), (rnd() - 0.5) * 2,
        life * (0.7 + rnd() * 0.6), size * (0.7 + rnd() * 0.6), g, cb ? g + 0.05 : g, cb ? g + 0.1 : g, 0.5, 2.2, 0.4, 0);
    }
  },
  fire(x, y, z, n = 3, size = 2, rise = 4, life = 1) {
    n = Math.ceil(n * fx.q()); if (n < 1) return;
    const cb = G.settings?.cbSafe;
    for (let i = 0; i < n; i++) {
      const t = rnd();
      fx.glowP.spawn(x + (rnd() - 0.5) * size, y + rnd() * size * 0.3, z + (rnd() - 0.5) * size, (rnd() - 0.5) * size, rise * (0.5 + rnd()), (rnd() - 0.5) * size,
        life * (0.5 + rnd() * 0.7), size * (0.6 + rnd() * 0.7), 1, cb ? 0.85 : 0.35 + t * 0.4, cb ? 0.2 : 0.05 + t * 0.1, 0.9, -0.3, 0.5, 0);
    }
  },
  fireball(x, y, z, r, n = 40) {
    n = Math.ceil(n * fx.q()); if (n < 1) return;
    const cb = G.settings?.cbSafe;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283, e = (rnd() - 0.2) * 1.5, s = r * (0.6 + rnd() * 1.6);
      const t = rnd();
      fx.glowP.spawn(x, y + 0.5, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + r * 0.5, Math.sin(a) * Math.cos(e) * s, 0.5 + rnd() * 0.8, r * (0.35 + rnd() * 0.4),
        1, cb ? 0.82 + t * 0.14 : 0.55 + t * 0.35, cb ? 0.18 + t * 0.22 : 0.1 + t * 0.2, 1, 0.8, 2.2, 0);
    }
    fx.smoke(x, y + 1, z, Math.ceil(n * 0.4), r * 0.7, r * 0.4, 4 + r * 0.1, 0.18);
  },
  sparks(x, y, z, n = 10, speed = 15, color = 0xffd070) {
    n = Math.ceil(n * fx.q());
    _c1.set(color);
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283, e = rnd() * 1.4, s = speed * (0.3 + rnd());
      fx.glowP.spawn(x, y, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + 4, Math.sin(a) * Math.cos(e) * s, 0.4 + rnd() * 0.8, 0.35, _c1.r, _c1.g, _c1.b, 1, -0.4, 0.2, -18);
    }
  },
  ring(x, y, z, r, dur = 0.8, color = 0xffffff, opacity = 0.7) {
    const m = fx.rings.find((q) => !q.visible); if (!m) return;
    m.visible = true; m.position.set(x, y + 0.3, z); m.material.color.set(color);
    m.userData = { life: dur, max: dur, r, op: opacity }; m.scale.setScalar(1);
  },
  dome(x, y, z, r, dur = 1.2, color = 0xfff0c0) {
    const m = fx.domes.find((q) => !q.visible); if (!m) return;
    m.visible = true; m.position.set(x, y, z); m.material.color.set(color);
    m.userData = { life: dur, max: dur, r }; m.scale.setScalar(1);
  },
  flash(x, y, z, intensity, color = 0xffa860) {
    if (intensity > fx.lightI * 0.7) {
      fx.light.position.set(x, y + 4, z); fx.lightI = intensity; fx.lightColor.set(color);
    }
  },
  screenFlash(a: number) { G.flash = Math.max(G.flash || 0, a); },
  // 3 distinct camera shake curves (Section 6.5): recoil, explosion, rumble
  shakeRecoil(amount: number) {
    const rm = G.settings?.reducedMotion ? 0.25 : 1;
    fx.recoil = Math.min(1, fx.recoil + amount * rm);
  },
  shakeExplosion(amount: number) {
    const rm = G.settings?.reducedMotion ? 0.25 : 1;
    fx.trauma = Math.min(1, fx.trauma + amount * rm);
  },
  shakeRumble(amount: number) {
    const rm = G.settings?.reducedMotion ? 0.25 : 1;
    fx.rumble = Math.min(1, Math.max(fx.rumble, amount * rm));
  },
  shake(amount: number) { fx.shakeExplosion(amount); },
  shakeAt(x, y, z, power, mass = 1, massKg?: number) {
    const f = G.focus; if (!f) return;
    const d = Math.hypot(x - f.x, y - f.y, z - f.z);
    const a = clamp(power / 600, 0, 1.2) * Math.min(1, 260 / (d + 40)) * mass;
    fx.shakeExplosion(a);
    // R3: Queue mass-driven settle camera spring (80-140 ms latency, sqrt(mass), zeta = 0.85)
    const kg = massKg != null ? massKg : Math.max(0, power * 45 * mass);
    if (kg >= 400) settleCamera.impact(kg, d, x - f.x, z - f.z);
  },
  settleImpact(x: number, y: number, z: number, massKg: number) {
    const f = G.focus;
    const d = f ? Math.hypot(x - f.x, y - f.y, z - f.z) : 40;
    settleCamera.impact(massKg, d, f ? x - f.x : 0, f ? z - f.z : 0);
  },
  rumbleAdd(v: number) { fx.shakeRumble(v); },
  addAftermath(x: number, z: number, r = 8) {
    if (fx.aftermath.some((a) => Math.hypot(a.x - x, a.z - z) < 10)) return;
    if (fx.aftermath.length >= 24) fx.aftermath.shift();
    fx.aftermath.push({ x, z, r, t: 0, life: 60 + rnd() * 20, acc: 0 });
  },
  decal(x, z, r) {
    const m = fx.decals[fx.decalI++ % fx.decals.length];
    m.visible = true; m.position.x = x; m.position.z = z; m.scale.setScalar(r); m.rotation.y = rnd() * 6;
  },
  clearDecals() { fx.decals.forEach((d) => (d.visible = false)); },
  bolt(a, b, color = 0xbfd8ff) {
    // recycle the oldest live bolt rather than dropping the strike (pool discipline)
    let l = fx.bolts.find((q) => q.userData.life <= 0);
    if (!l) {
      l = fx.bolts.reduce((acc, q) => (q.userData.life < acc.userData.life ? q : acc), fx.bolts[0]);
    }
    const N = 14;
    const pos = l.geometry.attributes.position.array;
    // jagged centre line
    const pts: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1), j = i === 0 || i === N - 1 ? 0 : 1.35;
      pts.push({
        x: a.x + (b.x - a.x) * t + (rnd() - 0.5) * j,
        y: a.y + (b.y - a.y) * t + (rnd() - 0.5) * j,
        z: a.z + (b.z - a.z) * t + (rnd() - 0.5) * j,
      });
    }
    // two crossed ribbon strips around the centre line (billboard-ish from any view)
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const up = Math.abs(dy / dl) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    let px = up.y * dz - up.z * dy, py = up.z * dx - up.x * dz, pz = up.x * dy - up.y * dx;
    const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
    const qx = (dy * pz - dz * py) / dl, qy = (dz * px - dx * pz) / dl, qz = (dx * py - dy * px) / dl;
    for (let s = 0; s < 2; s++) {
      const nx = s === 0 ? px : qx, ny = s === 0 ? py : qy, nz = s === 0 ? pz : qz;
      for (let i = 0; i < N; i++) {
        const t = i / (N - 1);
        const w = 0.85 * (1 - 0.55 * t) + 0.12; // tapers toward the strike point
        const o = (s * N * 2 + i * 2) * 3;
        pos[o] = pts[i].x + nx * w; pos[o + 1] = pts[i].y + ny * w; pos[o + 2] = pts[i].z + nz * w;
        pos[o + 3] = pts[i].x - nx * w; pos[o + 4] = pts[i].y - ny * w; pos[o + 5] = pts[i].z - nz * w;
      }
    }
    l.geometry.attributes.position.needsUpdate = true; l.material.color.set(color);
    l.visible = true; l.userData.life = 0.22; l.material.opacity = 1;
  },
  // v6.7: the Thunderstorm tool's promised visible cloud — a dark, slowly-churning
  // cumulus mass that hangs over the storm and lights from within on each strike.
  stormCloud(x: number, z: number, life = 22) {
    const grp = new THREE.Group();
    const geo = fx._cloudGeo || (fx._cloudGeo = new THREE.SphereGeometry(1, 12, 9));
    const mat = new THREE.MeshStandardMaterial({
      color: 0x272b34, roughness: 1, metalness: 0, emissive: 0x0b0d14,
      transparent: true, opacity: 0, depthWrite: true,
    });
    const puffs = 13;
    for (let i = 0; i < puffs; i++) {
      const m = new THREE.Mesh(geo, mat);
      const ang = rnd() * 6.283, rad = (i === 0 ? 0 : 8 + rnd() * 15);
      m.position.set(Math.cos(ang) * rad, (rnd() - 0.5) * 6.5, Math.sin(ang) * rad * 0.8);
      const s = 9 + rnd() * 11 + (i === 0 ? 8 : 0);
      m.scale.set(s * (1.25 + rnd() * 0.5), s * 0.55, s * (1.1 + rnd() * 0.5));
      m.castShadow = false; m.receiveShadow = false;
      grp.add(m);
    }
    grp.position.set(x, 98 + rnd() * 14, z);
    grp.renderOrder = 2;
    grp.userData = {
      t: 0, life, flash: 0, dying: false, dieT: 0,
      wx: (rnd() - 0.5) * 1.6, wz: (rnd() - 0.5) * 1.6,
    };
    fx.scene.add(grp);
    fx.clouds.push(grp);
    // auto-fade when the storm ends
    const die = () => {
      if (!grp.userData.dying) { grp.userData.dying = true; grp.userData.dieT = grp.userData.t; }
    };
    setTimeout(die, Math.max(1, life) * 1000);
    return grp;
  },
  stormFlash(x: number, z: number, s = 1) {
    let best: any = null, bd = 1e9;
    for (const c of fx.clouds) {
      const d = Math.hypot(c.position.x - x, c.position.z - z);
      if (d < bd) { bd = d; best = c; }
    }
    if (best && bd < 120) best.userData.flash = Math.min(1, Math.max(best.userData.flash, s));
    fx.screenFlash(0.16 * s);
  },
  addFire(x, y, z, piece = null, src = 'fire', opts: { managed?: boolean; life?: number } = {}) {
    const dedupXZ = opts.managed ? 0.6 : 2.0;
    const dedupY = opts.managed ? 1.0 : 3.5;
    const dup = fx.fires.find((f) =>
      (piece && f.piece === piece) ||
      (!opts.managed && Math.hypot(f.x - x, f.z - z) < dedupXZ && Math.abs(f.y - y) < dedupY)
    );
    if (dup) {
      if (opts.managed) {
        dup.managed = true;
        dup.t = 0;
        if (opts.life != null) dup.life = Math.max(dup.life, opts.life);
      }
      return dup;
    }
    if (fx.fires.length >= 24) {
      // Prefer evicting an unmanaged fire first so thermal-emitter visuals stay visible
      const idx = fx.fires.findIndex((f) => !f.managed);
      fx.fires.splice(idx >= 0 ? idx : 0, 1);
    }
    const ox = piece ? x - piece.cx : 0;
    const oy = piece ? y - piece.cy : 0;
    const oz = piece ? z - piece.cz : 0;
    const life = opts.life != null ? opts.life : 22 + rnd() * 10;
    const f = { x, y, z, piece, ox, oy, oz, t: 0, life, spread: 1 + rnd(), src, acc: 0, managed: !!opts.managed };
    fx.fires.push(f);
    return f;
  },
  removeFire(ref: any) {
    if (!ref) return false;
    const i = fx.fires.indexOf(ref);
    if (i < 0) return false;
    fx.fires.splice(i, 1);
    return true;
  },
  removeFiresInRadius(x: number, y: number, z: number, radius: number) {
    let removed = 0;
    for (let i = fx.fires.length - 1; i >= 0; i--) {
      const f = fx.fires[i];
      if (Math.hypot(f.x - x, f.y - y, f.z - z) <= radius) {
        fx.fires.splice(i, 1);
        removed++;
      }
    }
    return removed;
  },
  removeFiresInWave(z: number, halfDepth: number, maxY: number) {
    let removed = 0;
    for (let i = fx.fires.length - 1; i >= 0; i--) {
      const f = fx.fires[i];
      if (Math.abs(f.z - z) <= halfDepth && f.y <= maxY) {
        fx.fires.splice(i, 1);
        removed++;
      }
    }
    return removed;
  },
  clearFires() { fx.fires.length = 0; },
  add(effect: any) { fx.effects.push(effect); },
  reset() {
    fx.fires.length = 0; fx.aftermath.length = 0; fx.effects.length = 0; fx.curtains.length = 0;
    fx.trauma = 0; fx.recoil = 0; fx.rumble = 0; fx.lightI = 0;
    settleCamera.reset();
    fx.dustP.clear(); fx.glowP.clear();
    fx.rings.forEach((r) => (r.visible = false)); fx.domes.forEach((r) => (r.visible = false));
    fx.bolts.forEach((b) => { b.visible = false; b.userData.life = 0; });
    fx.clouds.forEach((c) => fx.scene.remove(c)); fx.clouds.length = 0;
    fx.clearDecals();
  },
  update(dt: number, camera: THREE.PerspectiveCamera, height: number) {
    fx.uniforms.uScale.value = (height * 0.5) / Math.tan((camera.fov * Math.PI) / 360);
    // Law 3: simulation time stands still when paused!
    fx.uniforms.uTime.value = CLOCK.sim;
    fx.uniforms.uNearFar.value.set(camera.near || 1.0, camera.far || 2600.0);
    if (dt <= 0) return;
    fx.t += dt;
    // B2: Release delayed air-displacement dust curtains (110-180 ms after heavy impact)
    for (let i = fx.curtains.length - 1; i >= 0; i--) {
      const ct = fx.curtains[i];
      ct.delay -= dt;
      if (ct.delay <= 0) {
        fx.curtains.splice(i, 1);
        const wm = G.weatherMods || { wind: 0, dustDragMul: 1, dustLifeMul: 1 };
        const windX = (wm.wind || 1.5) * 0.6;
        const windZ = (wm.wind || 1.5) * 0.3;
        const count = Math.max(4, Math.min(20, Math.round((6 + Math.sqrt(ct.massKg / 1000) * 1.4) * fx.q() * (fx.dustCapScale ?? 1))));
        const c = fx.palette(ct.color);
        for (let k = 0; k < count; k++) {
          const ang = (k / count) * 6.283 + (rnd() - 0.5) * 0.35;
          const out = (3.5 + rnd() * 4.5) * clamp(ct.radius / 6, 0.7, 2.2);
          // Asymmetric downwind push: never a perfect radial donut
          const vx = Math.cos(ang) * out + windX * (0.6 + rnd() * 0.7);
          const vz = Math.sin(ang) * out + windZ * (0.6 + rnd() * 0.7);
          const life = (2.8 + rnd() * 2.2) * wm.dustLifeMul;
          fx.dustP.spawn(
            ct.x + Math.cos(ang) * ct.radius * 0.4, ct.y + rnd() * 0.8, ct.z + Math.sin(ang) * ct.radius * 0.4,
            vx, 0.8 + rnd() * 2.1, vz,
            life, 2.4 + rnd() * 2.8,
            c.r * (0.86 + rnd() * 0.24), c.g * (0.86 + rnd() * 0.24), c.b * (0.86 + rnd() * 0.24),
            0.62, 2.2, 1.15 * wm.dustDragMul, -0.55,
            0.35 + rnd() * 0.25, // peak opacity at 350-600 ms
          );
        }
      }
    }
    fx.dustP.update(dt); fx.glowP.update(dt);
    // light
    fx.lightI *= Math.exp(-dt * 5);
    fx.light.intensity = fx.lightI < 5 ? 0 : fx.lightI; fx.light.color.copy(fx.lightColor);
    for (const m of fx.rings) if (m.visible) {
      const u = m.userData; u.life -= dt; if (u.life <= 0) { m.visible = false; continue; }
      const k = 1 - u.life / u.max;
      m.scale.setScalar(Math.max(0.5, u.r * (1 - Math.pow(1 - k, 2.5))));
      m.material.opacity = u.op * (1 - k);
    }
    for (const m of fx.domes) if (m.visible) {
      const u = m.userData; u.life -= dt; if (u.life <= 0) { m.visible = false; continue; }
      const k = 1 - u.life / u.max;
      m.scale.setScalar(Math.max(0.5, u.r * (1 - Math.pow(1 - k, 3))));
      m.material.opacity = 0.7 * (1 - k) * (1 - k);
    }
    for (const b of fx.bolts) if (b.visible) {
      b.userData.life -= dt; b.material.opacity = Math.max(0, b.userData.life / 0.22);
      if (b.userData.life <= 0) b.visible = false;
    }
    for (let i = fx.clouds.length - 1; i >= 0; i--) {
      const c = fx.clouds[i]; const u = c.userData;
      u.t += dt;
      const fadeIn = Math.min(1, u.t / 1.8);
      const fadeOut = u.dying ? Math.max(0, 1 - (u.t - u.dieT) / 2.5) : 1;
      const op = 0.94 * fadeIn * fadeOut;
      c.children.forEach((m: any) => { m.material.opacity = op; });
      if (u.flash > 0.001) {
        u.flash = Math.max(0, u.flash - dt * 3.2);
        const em = 0.10 + u.flash * 1.35;
        c.children.forEach((m: any) => m.material.emissive.setScalar(em));
        c.scale.setScalar(1 + u.flash * 0.045);
      }
      c.position.x += (u.wx || 0) * dt; c.position.z += (u.wz || 0) * dt;
      c.rotation.y += dt * 0.018;
      if (u.dying && u.t - u.dieT > 2.6) { fx.scene.remove(c); fx.clouds.splice(i, 1); }
    }
    // persistent fires (cap 24, matching STRUCT_CFG.MAX_EMITTERS) — follow moving pieces
    const fireInterval = fx.fires.length > 8 ? 0.06 * (fx.fires.length / 8) : 0.06;
    for (let i = fx.fires.length - 1; i >= 0; i--) {
      const f = fx.fires[i];
      f.t += dt; f.acc += dt;
      const pc = f.piece;
      if (pc) {
        if (pc.state === 0) {
          f.x = pc.cx + f.ox; f.y = Math.max(0.2, pc.cy + f.oy); f.z = pc.cz + f.oz;
        } else if (pc.state === 1 && pc.body) {
          const bt = pc.body.translation(), bq = pc.body.rotation();
          _fq.set(bq.x, bq.y, bq.z, bq.w);
          _fo.set(f.ox, f.oy, f.oz).applyQuaternion(_fq);
          f.x = bt.x + _fo.x; f.y = Math.max(0.2, bt.y + _fo.y); f.z = bt.z + _fo.z;
        } else if (pc.state === 2 && pc.comp?.body) {
          const bt = pc.comp.body.translation(), bq = pc.comp.body.rotation();
          _fq.set(bq.x, bq.y, bq.z, bq.w);
          _fo.set(pc.lx + f.ox, pc.ly + f.oy, pc.lz + f.oz).applyQuaternion(_fq);
          f.x = bt.x + _fo.x; f.y = Math.max(0.2, bt.y + _fo.y); f.z = bt.z + _fo.z;
        } else if (pc.state === 3) {
          f.life = Math.min(f.life, f.t + 2);
        }
      }
      if (f.t > f.life) { fx.fires.splice(i, 1); continue; }
      if (f.acc > fireInterval) {
        f.acc = 0;
        fx.fire(f.x, f.y, f.z, 2, 2.4, 4.5, 1.1);
        if (rnd() < 0.5) fx.smoke(f.x, f.y + 2, f.z, 1, 3.5, 6, 5, 0.18);
      }
      // Emitter-managed fires are heated strictly by the 100 ms raw-dt thermal clock (never double/re-heated here)
      if (!f.managed && fx.hooks.burn && pc && pc.state !== 3) fx.hooks.burn(pc, dt);
      f.spread -= dt * (G.weatherMods?.fireSpreadMul ?? 1);
      if (f.spread <= 0) {
        f.spread = 1.5 + rnd() * 2;
        if (fx.hooks.spread) fx.hooks.spread(f);
      }
    }
    // persistent aftermath smoke & ember plumes over collapsed ruins
    const rainQuench = 1 + (G.weatherMods?.rain ?? 0) * 1.8;
    for (let i = fx.aftermath.length - 1; i >= 0; i--) {
      const a = fx.aftermath[i];
      a.t += dt * rainQuench; a.acc += dt;
      if (a.t > a.life) { fx.aftermath.splice(i, 1); continue; }
      if (a.acc > 0.35) {
        a.acc = 0;
        const fade = 1 - a.t / a.life;
        if (rnd() < 0.7 * fade) {
          fx.smoke(a.x + (rnd() - 0.5) * a.r, 0.8, a.z + (rnd() - 0.5) * a.r, 1, 3.2 + fade * 2.5, 4.2, 5.5, 0.22);
        }
        if (fade > 0.35 && (G.weatherMods?.rain ?? 0) < 0.5 && rnd() < 0.35) {
          fx.fire(a.x + (rnd() - 0.5) * a.r * 0.7, 0.6, a.z + (rnd() - 0.5) * a.r * 0.7, 1, 1.5, 3.0, 0.75);
        }
      }
    }
    for (let i = fx.effects.length - 1; i >= 0; i--) if (fx.effects[i].update(dt) === false) fx.effects.splice(i, 1);
    // 3 distinct shake envelope decays: recoil (fast snap), explosion (medium punch), rumble (slow seismic)
    fx.recoil *= Math.exp(-dt * 14.0);
    if (fx.recoil < 0.001) fx.recoil = 0;
    fx.trauma = Math.max(0, fx.trauma - dt * 1.55);
    fx.rumble = Math.max(0, fx.rumble - dt * 0.48);
    if (G.flash > 0.002) G.flash = Math.max(0, G.flash - dt * 1.6);
  },
  // Pure helper evaluating each of the 3 distinct shake curves (recoil / explosion / rumble)
  sampleShakeCurve(kind: 'recoil' | 'explosion' | 'rumble', amp: number, t: number, out = new THREE.Vector3()) {
    if (kind === 'recoil') {
      // High-frequency crisp upward weapon kick
      return out.set(Math.sin(t * 53.0) * amp * 0.35, amp * 0.95 * Math.cos(t * 28.0), Math.sin(t * 41.0 + 0.7) * amp * 0.25);
    }
    if (kind === 'explosion') {
      // Squared broadband shockwave impulse
      const e = amp * amp * 1.7;
      return out.set(
        (Math.sin(t * 29.3) * 0.6 + Math.cos(t * 47.1) * 0.4) * e,
        (Math.cos(t * 23.7) * 0.6 + Math.sin(t * 41.9) * 0.4) * e,
        (Math.sin(t * 31.1 + 1.4) * 0.6 + Math.cos(t * 51.3) * 0.4) * e,
      );
    }
    // Low-frequency rolling seismic collapse rumble
    return out.set(
      Math.sin(t * 6.7) * amp * 0.62,
      Math.sin(t * 4.9 + 1.1) * amp * 0.48,
      Math.cos(t * 5.8 + 2.3) * amp * 0.54,
    );
  },
  shakeOffset(out: THREE.Vector3) {
    const s = (G.settings?.shake ?? 1) * (G.settings?.reducedMotion ? 0.2 : 1);
    const t = fx.t;
    const rec = fx.recoil * s;
    const exp = fx.trauma * fx.trauma * 1.7 * s;
    const rmb = fx.rumble * s;
    out.set(
      Math.sin(t * 53.0) * rec * 0.35 + (Math.sin(t * 29.3) * 0.6 + Math.cos(t * 47.1) * 0.4) * exp + Math.sin(t * 6.7) * rmb * 0.62,
      rec * 0.95 * Math.cos(t * 28.0) + (Math.cos(t * 23.7) * 0.6 + Math.sin(t * 41.9) * 0.4) * exp + Math.sin(t * 4.9 + 1.1) * rmb * 0.48,
      Math.sin(t * 41.0 + 0.7) * rec * 0.25 + (Math.sin(t * 31.1 + 1.4) * 0.6 + Math.cos(t * 51.3) * 0.4) * exp + Math.cos(t * 5.8 + 2.3) * rmb * 0.54,
    );
    return out;
  },
  poolCapacity() { return fx.dustP.max + fx.glowP.max; },
  count() { return fx.dustP.alive + fx.glowP.alive; },
};
