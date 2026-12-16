// CITY BREAK v6.0 — THE WEIGHT AND THE LIGHT
// Strict-typed core mechanisms:
//   C-17  4-stage blackbody emissive ramp (only heat & sky > 0.2)
//   C-18  Explicit shadow budget + texel snap + collapse freeze config
//   C-19  Boot-time engine constant verification & version banner
//   C-20  Single canonical time source (CLOCK) — NO SECOND TIME SOURCE ALLOWED
//   C-21  Two-axis dominance blend texture fetch contract (<= 8 fetches/frag opaque)
//   C-22  Post chain contract with OutputPass strictly LAST
//   C-23  Layers (not visibility) for raycast/query exclusion
//   C-24  Disposal ledger tracking dynamic GPU resources
//   R1    Single-writer RGBA Structure Buffer (1 writer, all readers read same bytes)
//   R2    64x64 Heat Field DataTexture (updated every 200 ms on raw dt)
//   R3    Mass-driven Settle Camera (sqrt(mass), falling Hz, zeta = 0.85, 80-140 ms latency)
//   Part IX  600-frame measurement ring (median, p99, count > 33 ms — never mean alone)
import * as THREE from 'three';
import { ROLE } from './structure';

export const V6_VERSION = '6.6';
export const V6_CODENAME = 'THE PHYSICS FIX PASS';

// ---- C-20: SINGLE CANONICAL TIME SOURCE ----
// RULE: Do NOT instantiate a second clock (`new THREE.Clock()` or independent Date.now accumulators)
// inside gameplay, shaders, audio, thermal, or camera modules. Read `CLOCK.now`, `CLOCK.dt`, `CLOCK.raw`.
export const CLOCK = {
  now: 0,      // monotonic elapsed real seconds (clamped per frame)
  sim: 0,      // scaled simulation seconds (affected by slow-mo & hesitation)
  raw: 0,      // unscaled frame delta seconds (clamped <= 0.1 s for tab return)
  dt: 0,       // simulation delta seconds (= raw * scale)
  prev: 0,     // previous `now`
  scale: 1,    // effective simulation time scale (timeScale * hesitationScale)
  maxDt: 0.1,  // hard tab-return spike clamp (Part VI 6.6)
  advance(rawSeconds: number, effScale: number) {
    const safeRaw = Number.isFinite(rawSeconds) ? Math.max(0, Math.min(CLOCK.maxDt, rawSeconds)) : 0;
    const safeScale = Number.isFinite(effScale) ? Math.max(0, effScale) : 0;
    CLOCK.prev = CLOCK.now;
    CLOCK.raw = safeRaw;
    CLOCK.scale = safeScale;
    CLOCK.dt = safeRaw * safeScale;
    CLOCK.now += safeRaw;
    CLOCK.sim += CLOCK.dt;
    return CLOCK.dt;
  },
  reset() {
    CLOCK.now = 0;
    CLOCK.sim = 0;
    CLOCK.raw = 0;
    CLOCK.dt = 0;
    CLOCK.prev = 0;
    CLOCK.scale = 1;
  },
};

// ---- PART I: REAL DENSITY (kg/m^3) & MATERIAL RESPONSE ----
export interface MaterialResponseV6 {
  densityKg: number;      // kg / m^3
  restitution: number;    // bounciness (0..1)
  friction: number;       // Coulomb friction coefficient
  linearDamping: number;  // linear drag
  angularDamping: number; // rotational drag
  acousticTailS: number;  // acoustic resonance decay seconds (Part I 1.4 / B4)
  dustRgb: [number, number, number]; // linear-ish role/material dust tint
}

export const MATERIAL_RESPONSE: Record<string, MaterialResponseV6> = {
  concrete: { densityKg: 2400, restitution: 0.08, friction: 0.75, linearDamping: 0.12, angularDamping: 0.52, acousticTailS: 0.40, dustRgb: [0.72, 0.71, 0.69] },
  brick:    { densityKg: 1900, restitution: 0.10, friction: 0.70, linearDamping: 0.15, angularDamping: 0.56, acousticTailS: 0.30, dustRgb: [0.74, 0.60, 0.48] },
  steel:    { densityKg: 7850, restitution: 0.25, friction: 0.45, linearDamping: 0.06, angularDamping: 0.36, acousticTailS: 1.80, dustRgb: [0.55, 0.55, 0.58] },
  glass:    { densityKg: 2500, restitution: 0.35, friction: 0.20, linearDamping: 0.04, angularDamping: 0.25, acousticTailS: 0.20, dustRgb: [0.78, 0.84, 0.88] },
  wood:     { densityKg: 600,  restitution: 0.20, friction: 0.55, linearDamping: 0.10, angularDamping: 0.45, acousticTailS: 0.35, dustRgb: [0.64, 0.52, 0.38] },
  leaf:     { densityKg: 250,  restitution: 0.12, friction: 0.65, linearDamping: 0.28, angularDamping: 0.70, acousticTailS: 0.15, dustRgb: [0.46, 0.56, 0.36] },
  tank:     { densityKg: 1200, restitution: 0.20, friction: 0.48, linearDamping: 0.08, angularDamping: 0.40, acousticTailS: 1.40, dustRgb: [0.60, 0.60, 0.62] },
};

// Exact Part I 1.2 canonical reference table (kg = volume_m3 * densityKg)
export const CANONICAL_MASSES_KG = {
  column300: 0.3 * 0.3 * 3.0 * MATERIAL_RESPONSE.concrete.densityKg,       // 648 kg
  column200: 0.2 * 0.2 * 3.0 * MATERIAL_RESPONSE.concrete.densityKg,       // 288 kg
  slab6x5:   6.0 * 5.0 * 0.20 * MATERIAL_RESPONSE.concrete.densityKg,      // 14,400 kg (22.2x col300)
  masonry2x1: 2.0 * 1.0 * 0.10 * MATERIAL_RESPONSE.brick.densityKg,        // 380 kg
  glassPane: 3.0 * 1.5 * 0.006 * MATERIAL_RESPONSE.glass.densityKg,        // 67.5 kg
  steelBeam: 4.0 * 0.3 * 0.3 * MATERIAL_RESPONSE.steel.densityKg,          // 2,826 kg
} as const;

// Effective structural cross-section fill factors inside clickable Rapier AABBs.
// Stylized columns (~1.6 m clickable pier) enclose real ~0.4-0.5 m reinforced shafts or hollow wide-flange steel I-beams;
// glass facade slabs (~0.5 m clickable pane) enclose thin 6-12 mm architectural glazing.
export function structuralFillFactor(p: { mat: string; role?: number; cladding?: boolean; shape?: number; hx: number; hy: number; hz: number }): number {
  const mat = p.mat || 'concrete';
  if (mat === 'glass') return 0.015;
  if (p.cladding) return 0.06;
  const role = p.role;
  if (role === ROLE.SLAB) return mat === 'wood' ? 0.55 : 1.0;
  if (role === ROLE.COLUMN) {
    // Wide-flange steel I-beam occupies ~2.2% of a 1.7m clickable column box; RC shaft ~8.2%
    if (mat === 'steel') return 0.022;
    if (mat === 'wood') return 0.16;
    return 0.082;
  }
  if (role === ROLE.BEARING_WALL) {
    if (mat === 'steel') return 0.08;
    return 0.32;
  }
  if (role === ROLE.CORE) return mat === 'steel' ? 0.12 : 0.38;
  if (role === ROLE.FRAME) return mat === 'steel' ? 0.09 : 0.28;
  // Unclassified / props / city mass blocks
  const aabbVol = p.shape === 1
    ? Math.PI * p.hx * p.hx * 2 * p.hy
    : 8 * p.hx * p.hy * p.hz;
  if (aabbVol > 120) return 0.18; // hollow interior city block
  return 0.6;
}

export function computePieceMass(p: any): { massKg: number; massTonnes: number; solverDensity: number; aabbVol: number; fill: number } {
  const mr = MATERIAL_RESPONSE[p.mat] || MATERIAL_RESPONSE.concrete;
  const aabbVol = Math.max(
    0.001,
    p.shape === 1
      ? Math.PI * p.hx * p.hx * 2 * p.hy
      : 8 * p.hx * p.hy * p.hz,
  );
  const fill = structuralFillFactor(p);
  const massKg = Math.max(20, aabbVol * fill * mr.densityKg);
  const massTonnes = massKg / 1000;
  // Rapier density in tonnes/m^3 so existing blast/vehicle impulses stay well-conditioned
  // while EVERY body-to-body mass ratio inside Rapier equals the exact kg ratio.
  const solverDensity = Math.max(0.02, massTonnes / aabbVol);
  return { massKg, massTonnes, solverDensity, aabbVol, fill };
}

export interface MassGateSample {
  building: string;
  slabKg: number;
  columnKg: number;
  ratio: number;
  wallKg: number | null;
  pass: boolean;
}

// Gate Q1: print & verify slab/column mass ratio >= 10:1 on proving buildings
export function evaluateMassGateQ1(buildings: any[]): { pass: boolean; minRatio: number; samples: MassGateSample[] } {
  const samples: MassGateSample[] = [];
  for (const b of buildings) {
    if (!b?.pieces?.length) continue;
    const slabs = b.pieces.filter((p: any) => p.role === ROLE.SLAB && p.mat === 'concrete');
    const cols = b.pieces.filter((p: any) => p.role === ROLE.COLUMN);
    if (!slabs.length || !cols.length) continue;
    const walls = b.pieces.filter((p: any) => p.role === ROLE.BEARING_WALL);
    const slabKg = slabs.reduce((a: number, p: any) => a + (p.massKg || p.mass * 1000), 0) / slabs.length;
    const colKg = cols.reduce((a: number, p: any) => a + (p.massKg || p.mass * 1000), 0) / cols.length;
    const wallKg = walls.length ? walls.reduce((a: number, p: any) => a + (p.massKg || p.mass * 1000), 0) / walls.length : null;
    const ratio = colKg > 0 ? slabKg / colKg : 0;
    samples.push({
      building: b.name || b.contractTag || `b#${b.id}`,
      slabKg: Math.round(slabKg),
      columnKg: Math.round(colKg),
      ratio: Number(ratio.toFixed(2)),
      wallKg: wallKg != null ? Math.round(wallKg) : null,
      pass: ratio >= 10,
    });
  }
  const minRatio = samples.length ? Math.min(...samples.map((s) => s.ratio)) : 0;
  return { pass: samples.length > 0 && minRatio >= 10, minRatio, samples };
}

// ---- PART I 1.5: SOLVER & SLEEP CONSTANTS ----
export const SOLVER_V6 = {
  gravity: -9.81,
  fixedStep: 1 / 60,        // default step (Rapier headless & test compatible)
  substepDt: 1 / 120,       // browser fine substep for active structural collapses (Part I 1.5)
  maxSubsteps: 4,
  itersStructural: 8,       // active collapse solver iterations
  itersSettle: 4,           // post-collapse / quiet solver iterations
  maxPenetrationM: 0.005,   // 5 mm normalizedAllowedLinearError
  sleepLinSpeed: 0.05,      // m/s (Part I 1.5)
  sleepAngSpeed: 0.02,      // rad/s (Part I 1.5)
  sleepDwellS: 0.6,         // seconds below threshold before sleep
  minAwakeAgeS: 1.8,        // allow visible secondary settle before forced sleep
  hesitationMinMassKg: 6000, // ~half concrete slab; below this earns zero hesitation (Part I 1.8)
  hesitationMinHoldS: 0.12, // 120 ms
  hesitationMaxHoldS: 0.25, // 250 ms
} as const;

// ---- Part I physics audit: unified projectile gravity (Appendix F: true Earth gravity) ----
// EVERY ballistic subsystem in the game (world, bombs, lava bombs, thrown pedestrians,
// tank shells) integrates under the same g. Guided/boosted flight (missiles) is the only
// zero-gravity case and is explicitly labelled as thrust-compensated guidance.
export const PROJECTILE_GRAVITY = 9.81;

/**
 * Ballistic launch velocity that carries a projectile from `from` to `to` under
 * constant gravity `g` with fixed launch speed `speed` (low-arc solution).
 * Returns null when the target is out of range at that speed.
 */
export function ballisticVelocity(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  speed: number,
  g: number = PROJECTILE_GRAVITY,
): { x: number; y: number; z: number } | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dy = to.y - from.y;
  const R = Math.hypot(dx, dz);
  const s2 = speed * speed;
  if (R < 1e-4) {
    // degenerate: fire straight up-ish toward the point
    return { x: 0, y: speed, z: 0 };
  }
  const disc = s2 * s2 - g * (g * R * R + 2 * dy * s2);
  if (disc < 0) return null; // out of range
  const tan = (s2 - Math.sqrt(disc)) / (g * R); // low-arc root
  const cos = 1 / Math.sqrt(1 + tan * tan);
  const sin = tan * cos;
  return {
    x: (dx / R) * speed * cos,
    y: speed * sin,
    z: (dz / R) * speed * cos,
  };
}

// ---- C-18: SHADOW BUDGET ----
export const SHADOW_BUDGET = {
  high:   { size: 2048, radiusM: 60, maxRadiusM: 340, minRadiusM: 45, freezeAwakeThreshold: 8, minCasterMassKg: 100, bias: -0.0004, normalBias: 0.45, nMips: 3, dustMaxPx: 56, dustMinPx: 1.5 },
  medium: { size: 1024, radiusM: 40, maxRadiusM: 220, minRadiusM: 36, freezeAwakeThreshold: 6, minCasterMassKg: 250, bias: -0.0005, normalBias: 0.55, nMips: 2, dustMaxPx: 40, dustMinPx: 1.5 },
  low:    { size: 1024, radiusM: 34, maxRadiusM: 160, minRadiusM: 30, freezeAwakeThreshold: 4, minCasterMassKg: 400, bias: -0.0006, normalBias: 0.60, nMips: 2, dustMaxPx: 32, dustMinPx: 1.5 },
  min:    { size: 512,  radiusM: 28, maxRadiusM: 120, minRadiusM: 26, freezeAwakeThreshold: 2, minCasterMassKg: 600, bias: -0.0008, normalBias: 0.65, nMips: 1, dustMaxPx: 24, dustMinPx: 1.5 },
} as const;

// Snap shadow focus point to texel multiples in light-aligned space (S-09 / Defect #14)
export function snapToShadowTexel(
  fx: number, fz: number, radiusM: number, mapSize: number,
): { x: number; z: number } {
  const worldPerTexel = (radiusM * 2) / Math.max(1, mapSize);
  return {
    x: Math.round(fx / worldPerTexel) * worldPerTexel,
    z: Math.round(fz / worldPerTexel) * worldPerTexel,
  };
}

// ---- C-22: POST-PROCESSING CHAIN CONTRACT ----
export const POST_CHAIN_ORDER = ['RenderPass', 'UnrealBloomPass', 'GradePass', 'OutputPass'] as const;

// ---- C-21: TEXTURE FETCH BUDGET ----
export const FETCH_BUDGET_OPAQUE = 8; // max texture() fetches per fragment in opaque material shader (2-axis dominance blend = 6 max)

// ---- C-19: BOOT-TIME ENGINE CONSTANT VERIFICATION ----
export interface EngineCheckResult {
  threeRevision: string;
  rapierVersion: string;
  aaPath: string;
  constants: Record<string, 'present' | 'MISSING'>;
  missing: string[];
  ok: boolean;
}

const REQUIRED_THREE_EXPORTS = [
  'PCFShadowMap',
  'PCFSoftShadowMap',
  'ACESFilmicToneMapping',
  'SRGBColorSpace',
  'HalfFloatType',
  'UnsignedByteType',
  'RGBAFormat',
  'DataTexture',
  'DataArrayTexture',
  'WebGLRenderTarget',
  'Timer',
  'PMREMGenerator',
] as const;

export function verifyEngineConstants(rapierVersion = 'unknown', aaPath = 'MSAA-probe'): EngineCheckResult {
  const constants: Record<string, 'present' | 'MISSING'> = {};
  const missing: string[] = [];
  const ns = THREE as unknown as Record<string, unknown>;
  for (const name of REQUIRED_THREE_EXPORTS) {
    const ok = ns[name] !== undefined && ns[name] !== null;
    constants[name] = ok ? 'present' : 'MISSING';
    if (!ok) missing.push(name);
  }
  return {
    threeRevision: String(THREE.REVISION || 'unknown'),
    rapierVersion: String(rapierVersion),
    aaPath,
    constants,
    missing,
    ok: missing.length === 0,
  };
}

export function formatBootBanner(check: EngineCheckResult, q1?: { pass: boolean; minRatio: number; samples: MassGateSample[] }): string {
  const statusList = Object.entries(check.constants)
    .map(([k, v]) => `${k}:${v}`)
    .join(' ');
  const q1Line = q1
    ? ` | Q1:${q1.pass ? 'PASS' : 'FAIL'} minRatio=${q1.minRatio.toFixed(1)}x (${q1.samples.slice(0, 3).map((s) => `${s.building}=${s.slabKg}/${s.columnKg}kg[${s.ratio}x]`).join(', ')})`
    : '';
  return `[citybreak v${V6_VERSION} "${V6_CODENAME}"] Three r${check.threeRevision} | Rapier ${check.rapierVersion} | AA=${check.aaPath} | constants(${check.ok ? 'ALL PRESENT' : 'MISSING:' + check.missing.join(',')}): ${statusList}${q1Line}`;
}

// ---- C-23: LAYERS (NOT VISIBILITY) FOR QUERY EXCLUSION ----
export const LAYER_VISIBLE = 0;
export const LAYER_HIDDEN = 1;

export function setQueryHidden(obj: THREE.Object3D | null | undefined, hidden: boolean) {
  if (!obj) return;
  if (hidden) {
    obj.layers.set(LAYER_HIDDEN);
    obj.visible = false;
  } else {
    obj.layers.set(LAYER_VISIBLE);
    obj.visible = true;
  }
}

// ---- C-24: DISPOSAL LEDGER ----
interface Disposable {
  dispose: () => void;
}

class DisposalLedger {
  private live = new Map<Disposable, string>();
  created = 0;
  freed = 0;

  track<T extends Disposable>(res: T, label = 'resource'): T {
    if (res && typeof res.dispose === 'function' && !this.live.has(res)) {
      this.live.set(res, label);
      this.created++;
    }
    return res;
  }

  release(res: Disposable | null | undefined) {
    if (!res || typeof res.dispose !== 'function') return;
    try { res.dispose(); } catch { /* ignore in headless */ }
    if (this.live.delete(res)) this.freed++;
  }

  disposeObject(root: THREE.Object3D | null | undefined) {
    if (!root) return;
    root.traverse((o: any) => {
      if (o.geometry) this.release(o.geometry);
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m: any) => this.release(m));
        else this.release(o.material);
      }
    });
  }

  disposeAll() {
    for (const res of Array.from(this.live.keys())) {
      this.release(res);
    }
  }

  stats() {
    return { live: this.live.size, created: this.created, freed: this.freed };
  }

  resetStats() {
    this.disposeAll();
    this.created = 0;
    this.freed = 0;
  }
}

export const disposalLedger = new DisposalLedger();

// ---- C-17: 4-STAGE BLACKBODY EMISSIVE RAMP ----
// Exact Part III 3.3 ramp (only fire & sky may emit above 0.2)
export const MAX_NON_FIRE_EMISSIVE = 0.2;

export const BLACKBODY_STOPS = [
  { tempC: 150,  stage: 1, hex: '#3a0d05', r: 0.227, g: 0.051, b: 0.020, em: 0.00 }, // scorching / dark
  { tempC: 350,  stage: 2, hex: '#520f04', r: 0.322, g: 0.059, b: 0.016, em: 0.14 }, // stage 2 edge tint
  { tempC: 500,  stage: 2, hex: '#6b1003', r: 0.420, g: 0.063, b: 0.012, em: 0.35 },
  { tempC: 600,  stage: 3, hex: '#94200a', r: 0.580, g: 0.125, b: 0.039, em: 0.72 },
  { tempC: 700,  stage: 3, hex: '#c33a06', r: 0.765, g: 0.227, b: 0.024, em: 1.15 },
  { tempC: 800,  stage: 3, hex: '#f25c0c', r: 0.949, g: 0.361, b: 0.047, em: 1.65 },
  { tempC: 900,  stage: 4, hex: '#ff8b1f', r: 1.000, g: 0.545, b: 0.122, em: 2.25 },
  { tempC: 1100, stage: 4, hex: '#ffd08a', r: 1.000, g: 0.816, b: 0.541, em: 3.10 },
] as const;

export function blackbodyRGB(tempC: number, timeS = 0): [number, number, number, number] {
  if (tempC < 160) return [0, 0, 0, 0];
  let lo: (typeof BLACKBODY_STOPS)[number] = BLACKBODY_STOPS[0];
  let hi: (typeof BLACKBODY_STOPS)[number] = BLACKBODY_STOPS[BLACKBODY_STOPS.length - 1];
  for (let i = 0; i < BLACKBODY_STOPS.length - 1; i++) {
    if (tempC >= BLACKBODY_STOPS[i].tempC && tempC <= BLACKBODY_STOPS[i + 1].tempC) {
      lo = BLACKBODY_STOPS[i];
      hi = BLACKBODY_STOPS[i + 1];
      break;
    }
  }
  const span = Math.max(1, hi.tempC - lo.tempC);
  const f = Math.max(0, Math.min(1, (tempC - lo.tempC) / span));
  const pulse = tempC >= 820 ? 1.0 + 0.12 * Math.sin(timeS * 0.7 * Math.PI * 2) : 1.0; // 0.7 Hz Stage-4 pulse
  const em = (lo.em + (hi.em - lo.em) * f) * pulse;
  return [
    lo.r + (hi.r - lo.r) * f,
    lo.g + (hi.g - lo.g) * f,
    lo.b + (hi.b - lo.b) * f,
    em,
  ];
}

// ---- R1: SINGLE-WRITER RGBA STRUCTURE BUFFER (GATE Q5) ----
// Packed once per frame from solver piece array:
//   R = role / 5.0          (0:COL, 0.2:WALL, 0.4:SLAB, 0.6:CORE, 0.8:FRAME)
//   G = condition           (0.0 .. 1.0)
//   B = min(hops, 255)/255  (root depth; 1.0 = unsupported / disconnected)
//   A = clamp(dmg, 0, 1)    (damage state)
export const ROLE_DUST_RGB: Record<number, [number, number, number]> = {
  [ROLE.COLUMN]:       [0.72, 0.71, 0.69], // concrete/structural neutral grey
  [ROLE.BEARING_WALL]: [0.74, 0.60, 0.48], // warm masonry terracotta dust
  [ROLE.SLAB]:         [0.70, 0.69, 0.67], // heavy dense floor concrete dust
  [ROLE.CORE]:         [0.64, 0.65, 0.67], // reinforced core slate dust
  [ROLE.FRAME]:        [0.55, 0.55, 0.58], // dark steel frame dust
};

export interface StructurePixel {
  role: number;        // 0..4
  cond: number;        // 0..1
  hops: number;        // 0..255 (255 = unsupported)
  damage: number;      // 0..1
  unsupported: boolean;
  r: number; g: number; b: number; a: number;
}

export class StructureBuffer {
  data: Float32Array = new Float32Array(0);
  count = 0;
  writeGen = 0;

  allocate(pieceCount: number) {
    this.count = Math.max(0, pieceCount);
    this.data = new Float32Array(this.count * 4);
    this.writeGen = 0;
  }

  // The SOLE authorized writer from solver state -> RGBA channels (+ GPU InstancedBufferAttributes)
  packFromSolver(pieces: any[], boxStructAttr?: THREE.InstancedBufferAttribute | null, cylStructAttr?: THREE.InstancedBufferAttribute | null, boxHeatAttr?: THREE.InstancedBufferAttribute | null, cylHeatAttr?: THREE.InstancedBufferAttribute | null, ghostSet?: Set<any>) {
    if (this.count !== pieces.length) this.allocate(pieces.length);
    const buf = this.data;
    const bArr = boxStructAttr?.array as Float32Array | undefined;
    const cArr = cylStructAttr?.array as Float32Array | undefined;
    const bhArr = boxHeatAttr?.array as Float32Array | undefined;
    const chArr = cylHeatAttr?.array as Float32Array | undefined;

    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const role = typeof p.role === 'number' ? Math.max(0, Math.min(4, p.role)) : ROLE.SLAB;
      const cond = Math.max(0, Math.min(1, p.cond ?? 1));
      const unsup = p.state === 0 && !p.supported;
      const hopsClamped = unsup || !Number.isFinite(p.hops) || p.hops >= 255 ? 255 : Math.max(0, Math.round(p.hops));
      const dmg = Math.max(0, Math.min(1, p.dmg ?? 0));

      const r = role / 5;
      const g = cond;
      const b = hopsClamped / 255;
      const a = dmg;

      const o = i * 4;
      buf[o] = r;
      buf[o + 1] = g;
      buf[o + 2] = b;
      buf[o + 3] = a;

      const sArr = p.shape === 1 ? cArr : bArr;
      if (sArr && p.inst >= 0) {
        const io = p.inst * 4;
        sArr[io] = r; sArr[io + 1] = g; sArr[io + 2] = b; sArr[io + 3] = a;
      }

      const hArr = p.shape === 1 ? chArr : bhArr;
      if (hArr && p.inst >= 0) {
        const io = p.inst * 4;
        const temp = Math.max(20, p.temp ?? 20);
        // x: tempC, y: contact AO hardening (0..1 from neighbor/root degree), z: soot/spall, w: flags (1=unsup, 2=ghost)
        const deg = (p.nb?.length || 0) + (p.root ? 3 : 0);
        const contactAO = Math.min(1, deg / 8);
        const soot = Math.max(0, Math.min(1, (p.spall || 0) + (temp > 150 ? Math.min(0.65, (temp - 150) / 450) : 0)));
        const flag = ghostSet && ghostSet.has(p) ? 2.0 : unsup ? 1.0 : 0.0;
        hArr[io] = temp;
        hArr[io + 1] = contactAO;
        hArr[io + 2] = soot;
        hArr[io + 3] = flag;
      }
    }
    if (boxStructAttr) boxStructAttr.needsUpdate = true;
    if (cylStructAttr) cylStructAttr.needsUpdate = true;
    if (boxHeatAttr) boxHeatAttr.needsUpdate = true;
    if (cylHeatAttr) cylHeatAttr.needsUpdate = true;
    this.writeGen++;
  }

  // Single piece incremental sync when color/damage changes mid-frame (keeps writer singular)
  packSingle(p: any, boxStructAttr?: THREE.InstancedBufferAttribute | null, cylStructAttr?: THREE.InstancedBufferAttribute | null, boxHeatAttr?: THREE.InstancedBufferAttribute | null, cylHeatAttr?: THREE.InstancedBufferAttribute | null, ghostSet?: Set<any>) {
    if (!p || p.id < 0 || p.id >= this.count) return;
    const role = typeof p.role === 'number' ? Math.max(0, Math.min(4, p.role)) : ROLE.SLAB;
    const cond = Math.max(0, Math.min(1, p.cond ?? 1));
    const unsup = p.state === 0 && !p.supported;
    const hopsClamped = unsup || !Number.isFinite(p.hops) || p.hops >= 255 ? 255 : Math.max(0, Math.round(p.hops));
    const dmg = Math.max(0, Math.min(1, p.dmg ?? 0));
    const r = role / 5, g = cond, b = hopsClamped / 255, a = dmg;
    const o = p.id * 4;
    this.data[o] = r; this.data[o + 1] = g; this.data[o + 2] = b; this.data[o + 3] = a;
    const sAttr = p.shape === 1 ? cylStructAttr : boxStructAttr;
    if (sAttr && p.inst >= 0) {
      sAttr.setXYZW(p.inst, r, g, b, a);
      sAttr.needsUpdate = true;
    }
    const hAttr = p.shape === 1 ? cylHeatAttr : boxHeatAttr;
    if (hAttr && p.inst >= 0) {
      const temp = Math.max(20, p.temp ?? 20);
      const deg = (p.nb?.length || 0) + (p.root ? 3 : 0);
      const contactAO = Math.min(1, deg / 8);
      const soot = Math.max(0, Math.min(1, (p.spall || 0) + (temp > 150 ? Math.min(0.65, (temp - 150) / 450) : 0)));
      const flag = ghostSet && ghostSet.has(p) ? 2.0 : unsup ? 1.0 : 0.0;
      hAttr.setXYZW(p.inst, temp, contactAO, soot, flag);
      hAttr.needsUpdate = true;
    }
  }

  // Canonical reader used by cutaway, after-report, dust role colour, sag deformation, and Gate Q5 verification
  readPiece(pieceId: number): StructurePixel {
    if (pieceId < 0 || pieceId >= this.count) {
      return { role: ROLE.SLAB, cond: 1, hops: 0, damage: 0, unsupported: false, r: 0.4, g: 1, b: 0, a: 0 };
    }
    const o = pieceId * 4;
    const r = this.data[o], g = this.data[o + 1], b = this.data[o + 2], a = this.data[o + 3];
    const role = Math.round(r * 5);
    const hops = Math.round(b * 255);
    return { role, cond: g, hops, damage: a, unsupported: hops >= 255, r, g, b, a };
  }

  dustColorForPiece(p: any): number {
    const px = this.readPiece(p.id);
    const mr = MATERIAL_RESPONSE[p.mat];
    const rc = ROLE_DUST_RGB[px.role] || ROLE_DUST_RGB[ROLE.SLAB];
    // Blend 55% role-byte colour + 45% material tint (concrete grey, masonry warm ochre, steel dark slate)
    const cr = mr ? rc[0] * 0.55 + mr.dustRgb[0] * 0.45 : rc[0];
    const cg = mr ? rc[1] * 0.55 + mr.dustRgb[1] * 0.45 : rc[1];
    const cb = mr ? rc[2] * 0.55 + mr.dustRgb[2] * 0.45 : rc[2];
    // Darken slightly by soot/damage from structure buffer A channel
    const darken = 1.0 - px.damage * 0.22;
    const R = Math.max(0, Math.min(255, Math.round(cr * darken * 255)));
    const G = Math.max(0, Math.min(255, Math.round(cg * darken * 255)));
    const B = Math.max(0, Math.min(255, Math.round(cb * darken * 255)));
    return (R << 16) | (G << 8) | B;
  }
}

export const structureBuffer = new StructureBuffer();

// ---- R2: 64x64 HEAT FIELD TEXTURE (updated every 200 ms on raw dt) ----
export const HEAT_FIELD_SIZE = 64;
export const HEAT_FIELD_INTERVAL_S = 0.2; // 5 Hz update (200 ms)

export class HeatField {
  readonly size = HEAT_FIELD_SIZE;
  readonly data = new Uint8Array(HEAT_FIELD_SIZE * HEAT_FIELD_SIZE * 4);
  readonly texture: THREE.DataTexture;
  readonly bounds = new THREE.Vector4(-320, -320, 640, 640); // minX, minZ, spanX, spanZ
  private acc = 0;
  updates = 0;
  maxStrength = 0;

  constructor() {
    this.texture = new THREE.DataTexture(this.data, this.size, this.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    disposalLedger.track(this.texture, 'heatField64');
  }

  reset() {
    this.data.fill(0);
    this.acc = 0;
    this.maxStrength = 0;
    this.texture.needsUpdate = true;
  }

  step(rawDt: number, focusX: number, focusZ: number, emitters: ReadonlyArray<{ x: number; y: number; z: number; powerC?: number; piece?: any }>, force = false): boolean {
    this.acc += Math.max(0, rawDt);
    if (!force && this.acc < HEAT_FIELD_INTERVAL_S) return false;
    this.acc = 0;

    const span = 640; // covers 640x640 m active area (10 m / texel + bilinear)
    const minX = focusX - span * 0.5;
    const minZ = focusZ - span * 0.5;
    this.bounds.set(minX, minZ, span, span);

    const d = this.data;
    d.fill(0);
    const N = this.size;
    let maxS = 0;

    for (let e = 0; e < emitters.length; e++) {
      const em = emitters[e];
      const tempC = Math.max(380, em.piece?.temp ?? 680);
      const strength = Math.max(0.25, Math.min(1.0, (tempC - 160) / 840));
      const [br, bg, bb] = blackbodyRGB(tempC, CLOCK.now);
      const radiusM = 32 + strength * 36;
      const gx0 = Math.max(0, Math.floor(((em.x - radiusM - minX) / span) * N));
      const gx1 = Math.min(N - 1, Math.ceil(((em.x + radiusM - minX) / span) * N));
      const gz0 = Math.max(0, Math.floor(((em.z - radiusM - minZ) / span) * N));
      const gz1 = Math.min(N - 1, Math.ceil(((em.z + radiusM - minZ) / span) * N));
      const invR2 = 1 / (radiusM * radiusM);

      for (let gz = gz0; gz <= gz1; gz++) {
        const wz = minZ + ((gz + 0.5) / N) * span;
        const dz = wz - em.z;
        for (let gx = gx0; gx <= gx1; gx++) {
          const wx = minX + ((gx + 0.5) / N) * span;
          const dx = wx - em.x;
          const d2 = dx * dx + dz * dz;
          if (d2 >= radiusM * radiusM) continue;
          const fall = 1 - Math.sqrt(d2 * invR2);
          const w = fall * fall * strength;
          if (w <= 0.002) continue;
          const idx = (gz * N + gx) * 4;
          d[idx]     = Math.min(255, d[idx]     + Math.round(br * w * 255));
          d[idx + 1] = Math.min(255, d[idx + 1] + Math.round(bg * w * 255));
          d[idx + 2] = Math.min(255, d[idx + 2] + Math.round(bb * w * 255));
          d[idx + 3] = Math.min(255, d[idx + 3] + Math.round(w * 255));
          const s = d[idx + 3] / 255;
          if (s > maxS) maxS = s;
        }
      }
    }

    this.maxStrength = maxS;
    this.updates++;
    this.texture.needsUpdate = true;
    return true;
  }

  sampleWorld(wx: number, wz: number): { r: number; g: number; b: number; strength: number } {
    const u = (wx - this.bounds.x) / this.bounds.z;
    const v = (wz - this.bounds.y) / this.bounds.w;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return { r: 0, g: 0, b: 0, strength: 0 };
    const gx = Math.min(this.size - 1, Math.max(0, Math.floor(u * this.size)));
    const gz = Math.min(this.size - 1, Math.max(0, Math.floor(v * this.size)));
    const idx = (gz * this.size + gx) * 4;
    return {
      r: this.data[idx] / 255,
      g: this.data[idx + 1] / 255,
      b: this.data[idx + 2] / 255,
      strength: this.data[idx + 3] / 255,
    };
  }
}

export const heatField = new HeatField();

// ---- R3: MASS-DRIVEN SETTLE CAMERA (Part I 1.7 & Part VI 6.5) ----
// Amplitude scales sub-linearly as sqrt(mass): 0.012 * sqrt(massKg / 1000)
// Frequency falls as mass rises: 5.5 - 2.9 * min(1, massKg / 20000) -> 2.6..5.5 Hz
// Damping ratio zeta = 0.85 (slightly under-damped: one ~15% overshoot, then settle!)
// Propagation latency: 80..140 ms queued on raw dt!
interface PendingImpulse {
  delayS: number;
  massKg: number;
  dirX: number;
  dirZ: number;
}

export class SettleCamera {
  readonly dampingRatio = 0.85;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  private omega = 2 * Math.PI * 3.8; // current natural angular frequency
  private queue: PendingImpulse[] = [];

  static amplitudeForMass(massKg: number): number {
    return Math.min(0.65, 0.012 * Math.sqrt(Math.max(0, massKg) / 1000));
  }

  static frequencyForMass(massKg: number): number {
    // 5.5 Hz for light drop, falling to 2.6 Hz for heavy slab / multi-tonne collapse
    return Math.max(2.0, 5.5 - 2.9 * Math.min(1, Math.max(0, massKg) / 20000));
  }

  static latencyForDistance(distM: number): number {
    // 80 ms near -> 140 ms far (Part I 1.7)
    return 0.08 + 0.06 * Math.min(1, Math.max(0, distM) / 240);
  }

  impact(massKg: number, distM = 40, dirX = 0, dirZ = 0) {
    if (!Number.isFinite(massKg) || massKg < 400) return;
    // Distance attenuation so distant collapses across the 3.24 km^2 map don't rattle close views
    const atten = 1 / (1 + Math.max(0, distM) / 140);
    const effMass = massKg * atten * atten;
    if (effMass < 250) return;
    if (this.queue.length >= 16) this.queue.shift();
    this.queue.push({
      delayS: SettleCamera.latencyForDistance(distM),
      massKg: effMass,
      dirX,
      dirZ,
    });
  }

  step(rawDt: number, scale = 1): THREE.Vector3 {
    const dt = Math.max(0, Math.min(0.05, rawDt));
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      q.delayS -= dt;
      if (q.delayS <= 0) {
        this.queue.splice(i, 1);
        const amp = SettleCamera.amplitudeForMass(q.massKg) * scale;
        const hz = SettleCamera.frequencyForMass(q.massKg);
        const w = 2 * Math.PI * hz;
        // Blend downward toward lower frequency when heavy slab lands
        this.omega = Math.min(this.omega, w) * 0.7 + w * 0.3;
        // Velocity impulse giving peak displacement ~ amp for zeta = 0.85 (downward drop!)
        const kick = amp * w * 2.15;
        this.vel.y -= kick;
        const len = Math.hypot(q.dirX, q.dirZ);
        if (len > 1e-4) {
          this.vel.x += (q.dirX / len) * kick * 0.22;
          this.vel.z += (q.dirZ / len) * kick * 0.22;
        }
      }
    }
    if (dt > 0) {
      // Sub-stepped damped harmonic oscillator (x'' + 2*zeta*w*x' + w^2*x = 0)
      const sub = 2;
      const h = dt / sub;
      const k = this.omega * this.omega;
      const c = 2 * this.dampingRatio * this.omega;
      for (let s = 0; s < sub; s++) {
        const ax = -k * this.pos.x - c * this.vel.x;
        const ay = -k * this.pos.y - c * this.vel.y;
        const az = -k * this.pos.z - c * this.vel.z;
        this.vel.x += ax * h; this.vel.y += ay * h; this.vel.z += az * h;
        this.pos.x += this.vel.x * h; this.pos.y += this.vel.y * h; this.pos.z += this.vel.z * h;
      }
      // Recover omega gently when settled
      if (this.pos.lengthSq() < 1e-7 && this.vel.lengthSq() < 1e-7) {
        this.pos.set(0, 0, 0);
        this.vel.set(0, 0, 0);
        this.omega = 2 * Math.PI * 4.2;
      }
    }
    return this.pos;
  }

  pendingCount() {
    return this.queue.length;
  }

  reset() {
    this.pos.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.queue.length = 0;
    this.omega = 2 * Math.PI * 4.2;
  }
}

export const settleCamera = new SettleCamera();

// ---- PART III 3.10: SIX SHADER DEBUG VIEWS (F3 - F8) ----
export const DEBUG_VIEWS = [
  { id: 0, key: 'OFF', name: 'OFF', desc: 'Standard physically-based lit view' },
  { id: 1, key: 'F3',  name: 'STRUCTURE', desc: 'R role colours + 2 Hz flash on unsupported pieces' },
  { id: 2, key: 'F4',  name: 'CONDITION', desc: 'G channel structural condition (white=1.0, black=0.0)' },
  { id: 3, key: 'F5',  name: 'ROOT DEPTH', desc: 'B channel hop count to ground (rainbow gradient)' },
  { id: 4, key: 'F6',  name: 'DAMAGE', desc: 'A channel micro + meso + macro damage intensity' },
  { id: 5, key: 'F7',  name: 'ALBEDO FLAT', desc: 'Unlit diffuse albedo only (value & contrast audit)' },
  { id: 6, key: 'F8',  name: 'FETCH COUNT', desc: '#ifdef DEBUG_FETCHES budget heat map (green<=4, amber<=6, red>cap)' },
  { id: 7, key: 'F9',  name: 'EMISSIVE OWNERSHIP', desc: 'Highlights emission >0.20 (amber=fire, cyan=sky, MAGENTA=illegal)' },
  { id: 8, key: 'F10', name: 'OVERDRAW', desc: 'Fragment overdraw heat map (cool blue=1x -> hot white>=6x)' },
] as const;

// ---- PART IX: 600-FRAME MEASUREMENT RING (median, p99, count > 33 ms) ----
export interface FrameSummary {
  n: number;
  medianMs: number;
  p99Ms: number;
  maxMs: number;
  over33: number;
  medianFps: number;
}

export class FrameStatsRing {
  readonly capacity: number;
  private samples: Float64Array;
  private idx = 0;
  private filled = 0;

  constructor(capacity = 600) {
    this.capacity = capacity;
    this.samples = new Float64Array(capacity);
  }

  push(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.samples[this.idx] = ms;
    this.idx = (this.idx + 1) % this.capacity;
    if (this.filled < this.capacity) this.filled++;
  }

  summary(windowSize = this.capacity): FrameSummary {
    const n = Math.min(this.filled, Math.max(1, windowSize));
    if (this.filled === 0) return { n: 0, medianMs: 0, p99Ms: 0, maxMs: 0, over33: 0, medianFps: 0 };
    const arr = new Float64Array(n);
    let over33 = 0;
    for (let i = 0; i < n; i++) {
      const k = (this.idx - 1 - i + this.capacity) % this.capacity;
      const v = this.samples[k];
      arr[i] = v;
      if (v > 33) over33++;
    }
    arr.sort();
    const mid = n >> 1;
    const medianMs = n % 2 === 1 ? arr[mid] : 0.5 * (arr[mid - 1] + arr[mid]);
    const p99Idx = Math.min(n - 1, Math.floor(n * 0.99));
    const p99Ms = arr[p99Idx];
    const maxMs = arr[n - 1];
    return {
      n,
      medianMs,
      p99Ms,
      maxMs,
      over33,
      medianFps: medianMs > 0.01 ? 1000 / medianMs : 0,
    };
  }

  reset() {
    this.idx = 0;
    this.filled = 0;
    this.samples.fill(0);
  }
}
