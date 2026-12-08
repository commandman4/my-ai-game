// CITY BREAK v6.5 — THE SHADER ATLAS
// Dedicated shader ledger, 11 closed simulation inputs (N1..N11), Three Laws validator,
// 512x512 RGBA8 Noise Atlas, 64x64 5 Hz Field Atlas (heat/smoke/wind/moisture),
// Half-res Structure Buffer + 9-tap bilateral upsample pipeline,
// 128-face Environment Cube helper, 2,000-slot Meso Damage Decal Pool, and F3-F10 Debug Views.
import * as THREE from 'three';
import { disposalLedger, CLOCK } from './v6';

import {
  SHARED_GLSL, BRDF_GLSL, HEAT_GLSL, FIELD_GLSL,
  CONC_GLSL, MASN_GLSL, STEL_GLSL, GLAS_GLSL, TMBR_GLSL,
  DUST_GLSL, EMBR_GLSL, DECA_GLSL, SKY_GLSL,
  POST_GRADE_GLSL, POST_BLOOM_UP_GLSL, POST_BLOOM_DOWN_GLSL, POST_UPSAMPLE_GLSL,
} from './glslLoader';

export const V65_VERSION = '6.5';
export const V65_CODENAME = 'THE SHADER ATLAS';

// ---- PART II: CLOSED 11-NUMBER SIMULATION CONTRACT ----
export const SIM_NUMBERS_V65 = [
  { id: 'N1',  name: 'condition',     range: '[0.0, 1.0]',   source: 'StructureBuffer.G / aStruct.g' },
  { id: 'N2',  name: 'temperatureC',  range: '[20, 1200]',   source: 'aHeatVar.x + 64x64 FieldAtlas.R' },
  { id: 'N3',  name: 'role',          range: '{0..4}',       source: 'StructureBuffer.R / aStruct.r' },
  { id: 'N4',  name: 'rootDepth',     range: '[0, 255]',     source: 'StructureBuffer.B / aStruct.b' },
  { id: 'N5',  name: 'damage',        range: '[0.0, 1.0]',   source: 'StructureBuffer.A / aStruct.a' },
  { id: 'N6',  name: 'massKg',        range: '[50, 200000]', source: 'computePieceMass -> dust & settle' },
  { id: 'N7',  name: 'velocityMS',    range: '[0, 80]',      source: 'Rapier linvel -> aSimAux.y / embers' },
  { id: 'N8',  name: 'exposure',      range: '[0.0, 1.0]',   source: 'height/sky + contact AO floor 0.35' },
  { id: 'N9',  name: 'wetness',       range: '[0.0, 1.0]',   source: 'uRain + 64x64 FieldAtlas.A' },
  { id: 'N10', name: 'settleTimeS',   range: '[0.0, 60.0]',  source: 'CLOCK.sim - p.t0 -> aSimAux.z' },
  { id: 'N11', name: 'timeOfDay01',   range: '[0.0, 1.0]',   source: 'LIGHTING_SETUPS -> sky/sun/envCube' },
] as const;

// ---- PART V: TWO-LOBE BRDF & PER-MATERIAL GRAZING TABLE ----
export const BRDF_GRAZING_TABLE = {
  CONCRETE: { roughness: 0.92, metalness: 0.0, grazing: 0.15 },
  MASONRY:  { roughness: 0.88, metalness: 0.0, grazing: 0.18 },
  STEEL:    { roughness: 0.35, metalness: 1.0, grazing: 0.90 },
  GLASS:    { roughness: 0.06, metalness: 0.0, grazing: 1.00 },
  TIMBER:   { roughness: 0.80, metalness: 0.0, grazing: 0.20 },
} as const;

export const CONTACT_AO_FLOOR = 0.35;

// ---- PART VI: 6-ENTRY LINEAR-SPACE BLACKBODY RAMP (20..1100 C) ----
export const BLACKBODY_RAMP_6 = [
  { tempC: 300,  stage: 2, hex: '#3a0d05', linearRgb: [0.042, 0.004, 0.001], srgb: [0.227, 0.051, 0.020], em: 0.04 },
  { tempC: 500,  stage: 2, hex: '#6b1003', linearRgb: [0.147, 0.005, 0.001], srgb: [0.420, 0.063, 0.012], em: 0.35 },
  { tempC: 650,  stage: 3, hex: '#94200a', linearRgb: [0.300, 0.014, 0.003], srgb: [0.580, 0.125, 0.039], em: 0.85 },
  { tempC: 800,  stage: 3, hex: '#f25c0c', linearRgb: [0.888, 0.107, 0.004], srgb: [0.949, 0.361, 0.047], em: 1.65 },
  { tempC: 950,  stage: 4, hex: '#ff8b1f', linearRgb: [1.000, 0.258, 0.014], srgb: [1.000, 0.545, 0.122], em: 2.40 },
  { tempC: 1100, stage: 4, hex: '#ffd08a', linearRgb: [1.000, 0.630, 0.254], srgb: [1.000, 0.816, 0.541], em: 3.10 },
] as const;

// ---- PART XII & APPENDIX A: CANONICAL SHADER SOURCES & LEDGER ----
export const SHADER_SOURCES: Record<string, string> = {
  'shared.glsl':          SHARED_GLSL,
  'brdf.glsl':            BRDF_GLSL,
  'heat.glsl':            HEAT_GLSL,
  'field.glsl':           FIELD_GLSL,
  'conc.glsl':            CONC_GLSL,
  'masn.glsl':            MASN_GLSL,
  'stel.glsl':            STEL_GLSL,
  'glas.glsl':            GLAS_GLSL,
  'tmbr.glsl':            TMBR_GLSL,
  'dust.glsl':            DUST_GLSL,
  'embr.glsl':            EMBR_GLSL,
  'deca.glsl':            DECA_GLSL,
  'sky.glsl':             SKY_GLSL,
  'post/grade.glsl':      POST_GRADE_GLSL,
  'post/bloom_up.glsl':   POST_BLOOM_UP_GLSL,
  'post/bloom_down.glsl': POST_BLOOM_DOWN_GLSL,
  'post/upsample.glsl':   POST_UPSAMPLE_GLSL,
};

export interface ShaderLedgerEntry {
  id: string;
  file: string;
  serves: string;
  maxFetches: number;
  budgetMs: number;
  decorativeException?: boolean;
  fetchException?: boolean;
}

export const SHADER_LEDGER: readonly ShaderLedgerEntry[] = [
  { id: 'conc', file: 'conc.glsl', serves: 'N1 condition',        maxFetches: 5, budgetMs: 1.1 },
  { id: 'masn', file: 'masn.glsl', serves: 'N1 condition',        maxFetches: 6, budgetMs: 1.3 },
  { id: 'stel', file: 'stel.glsl', serves: 'N2 temperatureC',     maxFetches: 6, budgetMs: 1.4 },
  { id: 'glas', file: 'glas.glsl', serves: 'DECORATIVE: rain on window', maxFetches: 4, budgetMs: 0.7, decorativeException: true },
  { id: 'tmbr', file: 'tmbr.glsl', serves: 'N1 condition',        maxFetches: 5, budgetMs: 1.0 },
  { id: 'dust', file: 'dust.glsl', serves: 'N6 massKg',           maxFetches: 9, budgetMs: 1.9, fetchException: true },
  { id: 'deca', file: 'deca.glsl', serves: 'N4 rootDepth',        maxFetches: 3, budgetMs: 0.8 },
  { id: 'embr', file: 'embr.glsl', serves: 'N2 temperatureC',     maxFetches: 1, budgetMs: 0.3 },
  { id: 'sky',  file: 'sky.glsl',  serves: 'N11 timeOfDay01',     maxFetches: 0, budgetMs: 0.2 },
] as const;

// Verify Law 1 across every file in /shaders: Line 1 MUST start with `// SERVES:` or `// DECORATIVE: rain on window`
// and AT MOST ONE file across the entire atlas may carry `// DECORATIVE:`.
export function verifyShaderAtlasLaws(): {
  ok: boolean;
  filesChecked: number;
  decorativeFiles: string[];
  violations: string[];
} {
  const violations: string[] = [];
  const decorativeFiles: string[] = [];
  const entries = Object.entries(SHADER_SOURCES);
  for (const [name, src] of entries) {
    const line1 = (src.split(/\r?\n/)[0] || '').trim();
    if (line1.startsWith('// DECORATIVE:')) {
      decorativeFiles.push(name);
      if (!line1.startsWith('// DECORATIVE: rain on window')) {
        violations.push(`${name}: unauthorized decorative header "${line1}"`);
      }
    } else if (!line1.startsWith('// SERVES:')) {
      violations.push(`${name}: Line 1 must begin with "// SERVES:" (got "${line1}")`);
    }
    if (/[^\x00-\x7F]/.test(src)) {
      violations.push(`${name}: contains non-ASCII character (ASCII-only spec rule)`);
    }
  }
  if (decorativeFiles.length > 1) {
    violations.push(`More than 1 decorative shader found: ${decorativeFiles.join(', ')}`);
  }
  return {
    ok: violations.length === 0 && entries.length === 17 && decorativeFiles.length === 1,
    filesChecked: entries.length,
    decorativeFiles,
    violations,
  };
}

// ---- PART III: 512x512 RGBA8 BOOT-GENERATED NOISE ATLAS ----
// R = seamless multi-octave value noise (surface grain / smoke turbulence)
// G = cellular Worley F1 distance (spall pits / aggregate)
// B = cellular ridge F2 - F1 (craze & shear crack spine)
// A = smooth directional gradient ramp (rain / soot falloff)
export const NOISE_ATLAS_SIZE = 512;

function nHash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function nValNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq, y = v * freq;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = nHash2(ix, iy, freq, seed);
  const b = nHash2(ix + 1, iy, freq, seed);
  const c = nHash2(ix, iy + 1, freq, seed);
  const d = nHash2(ix + 1, iy + 1, freq, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

let _cachedNoiseAtlas: { texture: THREE.DataTexture; data: Uint8Array; size: number; byteLength: number } | null = null;

export function getNoiseAtlas(size = NOISE_ATLAS_SIZE, seed = 6502026) {
  if (_cachedNoiseAtlas && _cachedNoiseAtlas.size === size) return _cachedNoiseAtlas;
  const data = new Uint8Array(size * size * 4);
  const cells = 16;
  // Precompute periodic cell feature points for fast O(1) 512x512 Worley generation
  const featX = new Float32Array(cells * cells);
  const featY = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      featX[cy * cells + cx] = nHash2(cx, cy, cells, seed + 17);
      featY[cy * cells + cx] = nHash2(cx, cy, cells, seed + 53);
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const cy0 = Math.floor(v * cells);
    const fy = v * cells - cy0;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cx0 = Math.floor(u * cells);
      const fx = u * cells - cx0;

      // R: 2-octave periodic value noise
      const v1 = nValNoise(u, v, 12, seed + 101);
      const v2 = nValNoise(u, v, 32, seed + 211);
      const rVal = v1 * 0.68 + v2 * 0.32;

      // G (Worley F1) & B (Cellular Ridge F2 - F1)
      let d1 = 8.0, d2 = 8.0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = (cy0 + dy + cells) % cells;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = (cx0 + dx + cells) % cells;
          const idx = ny * cells + nx;
          const rx = dx + featX[idx] - fx;
          const ry = dy + featY[idx] - fy;
          const d = rx * rx + ry * ry;
          if (d < d1) { d2 = d1; d1 = d; }
          else if (d < d2) { d2 = d; }
        }
      }
      const f1 = Math.min(1, Math.sqrt(d1));
      const ridge = Math.min(1, Math.max(0, Math.sqrt(d2) - f1) * 1.45);
      // A: smooth vertical + radial ramp
      const grad = Math.min(1, Math.max(0, 0.5 + 0.5 * Math.sin(u * Math.PI * 2) * (1 - Math.abs(v * 2 - 1))));

      const o = (y * size + x) * 4;
      data[o]     = Math.round(rVal * 255);
      data[o + 1] = Math.round((1 - f1) * 255);
      data[o + 2] = Math.round(ridge * 255);
      data[o + 3] = Math.round(grad * 255);
    }
  }

  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  disposalLedger.track(texture, 'v65-noise-atlas-512');
  _cachedNoiseAtlas = { texture, data, size, byteLength: data.byteLength };
  return _cachedNoiseAtlas;
}

// ---- PART III: 64x64 RGBA8 FIELD ATLAS (5 Hz = 200 ms raw dt) ----
// Packs 4 physical simulation fields into a single 64x64 RGBA8 texture:
//   R = thermal heat [0..1]
//   G = smoke / dust optical density [0..1]
//   B = signed normalized wind X ((vx / 28) * 0.5 + 0.5)
//   A = local moisture / wetness [0..1]
export const FIELD_ATLAS_SIZE = 64;
export const FIELD_ATLAS_INTERVAL_S = 0.2; // 5 Hz

export class FieldAtlas {
  readonly size = FIELD_ATLAS_SIZE;
  readonly data = new Uint8Array(FIELD_ATLAS_SIZE * FIELD_ATLAS_SIZE * 4);
  readonly texture: THREE.DataTexture;
  readonly bounds = new THREE.Vector4(-320, -320, 640, 640);
  readonly windVec = new THREE.Vector2(1.2, 0.6);
  private acc = 0;
  updates = 0;
  maxHeat = 0;
  maxSmoke = 0;

  constructor() {
    this.texture = new THREE.DataTexture(this.data, this.size, this.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.needsUpdate = true;
    disposalLedger.track(this.texture, 'v65-field-atlas-64');
    this.reset();
  }

  reset() {
    const d = this.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 0;       // heat
      d[i + 1] = 0;   // smoke
      d[i + 2] = 128; // neutral 0 wind X
      d[i + 3] = 0;   // dry moisture
    }
    this.acc = 0;
    this.maxHeat = 0;
    this.maxSmoke = 0;
    this.windVec.set(1.2, 0.6);
    this.texture.needsUpdate = true;
  }

  step(
    rawDt: number,
    focusX: number,
    focusZ: number,
    emitters: ReadonlyArray<{ x: number; y: number; z: number; powerC?: number; piece?: any }>,
    opts: { rain?: number; windX?: number; windZ?: number; aftermath?: ReadonlyArray<{ x: number; z: number; r?: number }>; awake?: number; force?: boolean } = {},
  ): boolean {
    this.acc += Math.max(0, rawDt);
    if (!opts.force && this.acc < FIELD_ATLAS_INTERVAL_S) return false;
    this.acc = 0;

    const span = 640;
    const minX = focusX - span * 0.5;
    const minZ = focusZ - span * 0.5;
    this.bounds.set(minX, minZ, span, span);

    const rain = Math.max(0, Math.min(1, opts.rain ?? 0));
    const wx = Math.max(-14, Math.min(14, opts.windX ?? 1.2));
    const wz = Math.max(-14, Math.min(14, opts.windZ ?? 0.6));
    this.windVec.set(wx, wz);

    const windByte = Math.max(0, Math.min(255, Math.round(((wx / 14) * 0.5 + 0.5) * 255)));
    const baseMoistByte = Math.max(0, Math.min(255, Math.round(rain * 255)));

    const d = this.data;
    const N = this.size;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 0;
      d[i + 1] = Math.round(d[i + 1] * 0.72); // lingering smoke advects/decays smoothly
      d[i + 2] = windByte;
      d[i + 3] = baseMoistByte;
    }

    let maxH = 0;
    let maxS = 0;

    // Stamp thermal emitters (heat + smoke + local dry-out of moisture)
    for (let e = 0; e < emitters.length; e++) {
      const em = emitters[e];
      const tempC = Math.max(380, em.piece?.temp ?? 680);
      const strength = Math.max(0.25, Math.min(1.0, (tempC - 160) / 840));
      const radiusM = 30 + strength * 36;
      const gx0 = Math.max(0, Math.floor(((em.x - radiusM - minX) / span) * N));
      const gx1 = Math.min(N - 1, Math.ceil(((em.x + radiusM - minX) / span) * N));
      const gz0 = Math.max(0, Math.floor(((em.z - radiusM - minZ) / span) * N));
      const gz1 = Math.min(N - 1, Math.ceil(((em.z + radiusM - minZ) / span) * N));
      const invR2 = 1 / (radiusM * radiusM);

      for (let gz = gz0; gz <= gz1; gz++) {
        const wzCell = minZ + ((gz + 0.5) / N) * span;
        const dz = wzCell - em.z;
        for (let gx = gx0; gx <= gx1; gx++) {
          const wxCell = minX + ((gx + 0.5) / N) * span;
          const dx = wxCell - em.x;
          const d2 = dx * dx + dz * dz;
          if (d2 >= radiusM * radiusM) continue;
          const fall = 1 - Math.sqrt(d2 * invR2);
          const w = fall * fall * strength;
          const idx = (gz * N + gx) * 4;
          const hVal = Math.min(255, d[idx] + Math.round(w * 255));
          const sVal = Math.min(255, d[idx + 1] + Math.round(fall * strength * 165));
          d[idx] = hVal;
          d[idx + 1] = sVal;
          // Active fire evaporates local surface wetness
          d[idx + 3] = Math.max(0, d[idx + 3] - Math.round(w * 220));
          if (hVal / 255 > maxH) maxH = hVal / 255;
          if (sVal / 255 > maxS) maxS = sVal / 255;
        }
      }
    }

    // Stamp collapse aftermath dust/smoke plumes into G channel
    const aft = opts.aftermath || [];
    for (let i = 0; i < aft.length; i++) {
      const a = aft[i];
      const rad = Math.max(12, (a.r || 8) * 2.4);
      const gx0 = Math.max(0, Math.floor(((a.x - rad - minX) / span) * N));
      const gx1 = Math.min(N - 1, Math.ceil(((a.x + rad - minX) / span) * N));
      const gz0 = Math.max(0, Math.floor(((a.z - rad - minZ) / span) * N));
      const gz1 = Math.min(N - 1, Math.ceil(((a.z + rad - minZ) / span) * N));
      for (let gz = gz0; gz <= gz1; gz++) {
        const wzCell = minZ + ((gz + 0.5) / N) * span;
        for (let gx = gx0; gx <= gx1; gx++) {
          const wxCell = minX + ((gx + 0.5) / N) * span;
          const dist = Math.hypot(wxCell - a.x, wzCell - a.z);
          if (dist >= rad) continue;
          const w = 1 - dist / rad;
          const idx = (gz * N + gx) * 4;
          d[idx + 1] = Math.min(255, d[idx + 1] + Math.round(w * 150));
          if (d[idx + 1] / 255 > maxS) maxS = d[idx + 1] / 255;
        }
      }
    }

    this.maxHeat = maxH;
    this.maxSmoke = maxS;
    this.updates++;
    this.texture.needsUpdate = true;
    return true;
  }

  sampleWorld(wx: number, wz: number) {
    const u = (wx - this.bounds.x) / this.bounds.z;
    const v = (wz - this.bounds.y) / this.bounds.w;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) {
      return { heat: 0, smoke: 0, windX: this.windVec.x, moisture: 0 };
    }
    const gx = Math.min(this.size - 1, Math.max(0, Math.floor(u * this.size)));
    const gz = Math.min(this.size - 1, Math.max(0, Math.floor(v * this.size)));
    const idx = (gz * this.size + gx) * 4;
    return {
      heat: this.data[idx] / 255,
      smoke: this.data[idx + 1] / 255,
      windX: ((this.data[idx + 2] / 255) * 2 - 1) * 14,
      moisture: this.data[idx + 3] / 255,
    };
  }
}

export const fieldAtlas = new FieldAtlas();

// ---- PART III: 128-FACE FALLBACK CUBE TEXTURE (Headless-safe + WebGLCubeRenderTarget 128) ----
export const ENV_CUBE_FACE_SIZE = 128;

export function createHeadlessEnvCube(): THREE.CubeTexture {
  const sz = 4;
  const faces: THREE.DataTexture[] = [];
  for (let f = 0; f < 6; f++) {
    const buf = new Uint8Array(sz * sz * 4);
    // +Y sky zenith, -Y ground, sides horizon
    const rgb = f === 2 ? [145, 168, 192] : f === 3 ? [86, 90, 94] : [178, 188, 198];
    for (let i = 0; i < buf.length; i += 4) {
      buf[i] = rgb[0]; buf[i + 1] = rgb[1]; buf[i + 2] = rgb[2]; buf[i + 3] = 255;
    }
    const dt = new THREE.DataTexture(buf, sz, sz, THREE.RGBAFormat, THREE.UnsignedByteType);
    dt.needsUpdate = true;
    faces.push(dt);
  }
  const cube = new THREE.CubeTexture(faces as any);
  cube.needsUpdate = true;
  disposalLedger.track(cube, 'v65-fallback-env-cube');
  return cube;
}

// ---- PART III: HALF-RES RGBA8 STRUCTURE BUFFER TARGET + 9-TAP BILATERAL UPSAMPLE ----
// 1 Writer (StructurePass) -> 4 Authorized Readers (conc/masn/stel/tmbr, deca, dust, F3-F6 debug).
export const STRUCTURE_BUFFER_READERS = ['material_atlas', 'meso_decals', 'role_dust', 'debug_views'] as const;

export class HalfResStructurePipeline {
  readonly writer = 'StructureBuffer.packFromSolver';
  readonly readers = STRUCTURE_BUFFER_READERS;
  halfRT: THREE.WebGLRenderTarget | null = null;
  upsampleMat: THREE.ShaderMaterial;
  width = 640;
  height = 360;

  constructor() {
    this.upsampleMat = disposalLedger.track(new THREE.ShaderMaterial({
      uniforms: {
        tStructHalf: { value: null },
        tDepthHalf:  { value: null },
        tDepthFull:  { value: null },
        uHalfTexel:  { value: new THREE.Vector2(1 / 640, 1 / 360) },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: POST_UPSAMPLE_GLSL,
      depthTest: false,
      depthWrite: false,
    }), 'v65-struct-upsample-mat');
  }

  resize(fullWidth: number, fullHeight: number) {
    const hw = Math.max(1, Math.floor(fullWidth * 0.5));
    const hh = Math.max(1, Math.floor(fullHeight * 0.5));
    this.width = hw;
    this.height = hh;
    this.upsampleMat.uniforms.uHalfTexel.value.set(1 / hw, 1 / hh);
    if (this.halfRT) {
      this.halfRT.setSize(hw, hh);
    }
  }

  ensureTarget(): THREE.WebGLRenderTarget {
    if (!this.halfRT) {
      this.halfRT = disposalLedger.track(new THREE.WebGLRenderTarget(this.width, this.height, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        depthBuffer: true,
      }), 'v65-struct-half-rt');
    }
    return this.halfRT;
  }

  dispose() {
    if (this.halfRT) {
      disposalLedger.release(this.halfRT);
      this.halfRT = null;
    }
  }
}

export const halfResStructure = new HalfResStructurePipeline();

// ---- PART IV: BAKED SILHOUETTE EDGE DISTANCE ATTRIBUTE (2 cm bevel wear, 0 runtime fetches) ----
export function bakeEdgeDistAttribute(geo: THREE.BufferGeometry, isCylinder = false): THREE.BufferAttribute {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const count = pos.count;
  const arr = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (isCylinder) {
      const capDist = 0.5 - Math.abs(y);
      arr[i] = Math.max(0, capDist);
    } else {
      const nx = nrm ? Math.abs(nrm.getX(i)) : 0;
      const ny = nrm ? Math.abs(nrm.getY(i)) : 0;
      const nz = nrm ? Math.abs(nrm.getZ(i)) : 1;
      const dx = 0.5 - Math.abs(x);
      const dy = 0.5 - Math.abs(y);
      const dz = 0.5 - Math.abs(z);
      if (nx > 0.5) arr[i] = Math.min(dy, dz);
      else if (ny > 0.5) arr[i] = Math.min(dx, dz);
      else if (nz > 0.5) arr[i] = Math.min(dx, dy);
      else arr[i] = Math.min(dx, dy, dz);
    }
  }
  const attr = new THREE.BufferAttribute(arr, 1);
  geo.setAttribute('aEdgeDist', attr);
  return attr;
}

// ---- PART IV & IX: DISJOINT MESO-SCALE DAMAGE DECAL POOL (10 cm .. 3 m, max 2,000, end-origin) ----
// Strictly disjoint from Micro (<10 cm fragment craze) and Macro (>3 m broken geometry).
export const MESO_DECAL_CAP = 2000;
export const MESO_MIN_M = 0.10;
export const MESO_MAX_M = 3.00;

const DECAL_VERT = `// SERVES: N4 rootDepth & N5 damage (end-origin instanced meso decal quad)
attribute vec4 aDecalMeta;
varying vec2 vUv;
varying vec4 vDecalMeta;
void main() {
  vUv = uv;
  vDecalMeta = aDecalMeta;
  vec4 wp = instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export class MesoDecalPool {
  readonly max = MESO_DECAL_CAP;
  mesh: THREE.InstancedMesh | null = null;
  metaAttr: THREE.InstancedBufferAttribute | null = null;
  cursor = 0;
  activeCount = 0;
  private _m = new THREE.Matrix4();
  private _p = new THREE.Vector3();
  private _q = new THREE.Quaternion();
  private _s = new THREE.Vector3();
  private _up = new THREE.Vector3(0, 0, 1);
  private _n = new THREE.Vector3();
  private _t = new THREE.Vector3();
  private _b = new THREE.Vector3();
  private _rotM = new THREE.Matrix4();

  init(scene: THREE.Scene, uDebugView: { value: number }) {
    const geo = new THREE.PlaneGeometry(1, 1);
    // Shift quad so local Y runs [0 .. 1] from stressed joint origin (v=0) toward crack tip (v=1)!
    geo.translate(0, 0.5, 0);
    const metaArr = new Float32Array(this.max * 4);
    const metaAttr = new THREE.InstancedBufferAttribute(metaArr, 4);
    metaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aDecalMeta', metaAttr);
    disposalLedger.track(geo, 'v65-meso-decal-geo');

    const noiseTex = getNoiseAtlas().texture;
    const mat = disposalLedger.track(new THREE.ShaderMaterial({
      uniforms: {
        uNoiseTex: { value: noiseTex },
        uDebugView,
      },
      vertexShader: DECAL_VERT,
      fragmentShader: DECA_GLSL,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide,
    }), 'v65-meso-decal-mat');

    const mesh = new THREE.InstancedMesh(geo, mat, this.max);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.userData.allowFlat = true;
    mesh.userData.skipWinding = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.max; i++) mesh.setMatrixAt(i, zero);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceMatrix.needsUpdate = true;

    this.mesh = mesh;
    this.metaAttr = metaAttr;
    this.cursor = 0;
    this.activeCount = 0;
    scene.add(mesh);
    return mesh;
  }

  // Spawn an end-origin meso decal (clamped strictly to 10 cm .. 3 m) oriented along root-depth gradient
  spawn(opts: {
    x: number; y: number; z: number;
    nx: number; ny: number; nz: number;
    gradX?: number; gradY?: number; gradZ?: number;
    widthM: number; lengthM: number;
    variant: 0 | 1 | 2;
    severity: number;
    condLoss?: number;
    opacity?: number;
  }): number {
    if (!this.mesh || !this.metaAttr) return -1;
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    if (this.activeCount < this.max) this.activeCount++;

    const w = Math.max(MESO_MIN_M, Math.min(MESO_MAX_M, opts.widthM));
    const len = Math.max(MESO_MIN_M, Math.min(MESO_MAX_M, opts.lengthM));

    this._n.set(opts.nx, opts.ny, opts.nz);
    if (this._n.lengthSq() < 1e-6) this._n.set(0, 1, 0); else this._n.normalize();

    // Tangent Y = projection of root-depth gradient onto face plane (end-origin crack propagation direction)
    this._b.set(opts.gradX ?? 0, opts.gradY ?? 1, opts.gradZ ?? 0);
    this._b.addScaledVector(this._n, -this._b.dot(this._n));
    if (this._b.lengthSq() < 1e-5) {
      this._b.set(Math.abs(this._n.y) > 0.9 ? 1 : 0, Math.abs(this._n.y) > 0.9 ? 0 : 1, 0);
      this._b.addScaledVector(this._n, -this._b.dot(this._n));
    }
    this._b.normalize();
    this._t.crossVectors(this._b, this._n).normalize();

    this._rotM.makeBasis(this._t, this._b, this._n);
    this._q.setFromRotationMatrix(this._rotM);
    // Offset 6 mm off surface along normal so G4 coplanar audit (>1 mm) is always clean
    this._p.set(opts.x + this._n.x * 0.006, Math.max(0.012, opts.y + this._n.y * 0.006), opts.z + this._n.z * 0.006);
    this._s.set(w, len, 1);
    this._m.compose(this._p, this._q, this._s);

    this.mesh.setMatrixAt(idx, this._m);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.metaAttr.setXYZW(
      idx,
      opts.variant,
      Math.max(0.05, Math.min(1, opts.severity)),
      Math.max(0, Math.min(1, opts.condLoss ?? opts.severity)),
      Math.max(0.1, Math.min(0.9, opts.opacity ?? 0.78)),
    );
    this.metaAttr.needsUpdate = true;
    void this._up;
    return idx;
  }

  // Helper: spawn directly from a stressed/damaged structural piece along its root-depth neighbor gradient
  spawnOnPiece(p: any, variant: 0 | 1 | 2 = 0) {
    if (!p || !this.mesh) return -1;
    const sev = Math.max(1 - (p.cond ?? 1), p.dmg ?? 0);
    if (sev < 0.08) return -1;
    // Compute root-depth gradient from piece neighbors (points from lower hops -> higher hops)
    let gx = 0, gy = 1, gz = 0;
    const P = p.b?.pieces;
    if (P && p.nb && p.nb.length) {
      const myHops = Math.min(32, p.hops ?? 0);
      for (let k = 0; k < p.nb.length; k++) {
        const nb = P[p.nb[k]];
        if (!nb) continue;
        const dh = Math.min(32, nb.hops ?? 16) - myHops;
        gx += (nb.cx - p.cx) * (dh + 0.25);
        gy += (nb.cy - p.cy) * (dh + 0.25);
        gz += (nb.cz - p.cz) * (dh + 0.25);
      }
    }
    // Choose outward face normal on dominant visible side of piece
    const nx = p.hx >= p.hz ? 0 : (p.cx >= (p.b?.cx ?? 0) ? 1 : -1);
    const nz = p.hx >= p.hz ? (p.cz >= (p.b?.cz ?? 0) ? 1 : -1) : 0;
    const ny = (p.role === 2 && variant !== 0) ? 1 : 0;
    const fx = p.cx + nx * p.hx;
    const fy = Math.max(0.15, p.cy - p.hy * 0.65 + ny * p.hy);
    const fz = p.cz + nz * p.hz;
    const span = Math.max(p.hy * 1.6, Math.max(p.hx, p.hz));
    const len = Math.max(MESO_MIN_M, Math.min(MESO_MAX_M, span * (0.35 + 0.65 * sev)));
    const wid = Math.max(MESO_MIN_M, Math.min(MESO_MAX_M * 0.5, len * (variant === 0 ? 0.28 : 0.65)));
    return this.spawn({
      x: fx, y: fy, z: fz,
      nx: ny ? 0 : nx, ny, nz: ny ? 0 : nz,
      gradX: gx, gradY: gy, gradZ: gz,
      widthM: wid, lengthM: len,
      variant,
      severity: sev,
      condLoss: 1 - (p.cond ?? 1),
    });
  }

  reset() {
    if (!this.mesh || !this.metaAttr) { this.cursor = 0; this.activeCount = 0; return; }
    this._m.makeScale(0, 0, 0);
    const lim = Math.min(this.max, this.activeCount > 0 ? this.max : 0);
    for (let i = 0; i < lim; i++) {
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    (this.metaAttr.array as Float32Array).fill(0);
    this.metaAttr.needsUpdate = true;
    this.cursor = 0;
    this.activeCount = 0;
  }
}

export const mesoDecals = new MesoDecalPool();

// ---- PART XIII: EIGHT SHADER DEBUG VIEWS (F3 - F10) ----
export const DEBUG_VIEWS_V65 = [
  { id: 0, key: 'OFF', name: 'OFF',                desc: 'Standard physically-based lit view' },
  { id: 1, key: 'F3',  name: 'STRUCTURE',          desc: 'R role colours + 2 Hz flash on unsupported pieces' },
  { id: 2, key: 'F4',  name: 'CONDITION',          desc: 'G channel structural condition (white=1.0, black=0.0)' },
  { id: 3, key: 'F5',  name: 'ROOT DEPTH',         desc: 'B channel hop count to ground (rainbow gradient)' },
  { id: 4, key: 'F6',  name: 'DAMAGE',             desc: 'A channel micro + meso + macro damage intensity' },
  { id: 5, key: 'F7',  name: 'ALBEDO FLAT',        desc: 'Unlit diffuse albedo only (value & contrast audit)' },
  { id: 6, key: 'F8',  name: 'FETCH COUNT',        desc: '#ifdef DEBUG_FETCHES budget heat map (green<=4, amber<=6, red>cap)' },
  { id: 7, key: 'F9',  name: 'EMISSIVE OWNERSHIP', desc: 'Highlights emission >0.20 (amber=fire, cyan=sky, MAGENTA=illegal)' },
  { id: 8, key: 'F10', name: 'OVERDRAW',           desc: 'Additive fragment overdraw heat map (cool blue=1x -> hot white>=6x)' },
] as const;

// Helper assembling the unified instanced piece material patch from canonical /shaders/*.glsl modules
export function buildPieceAtlasFragmentPrelude(): string {
  return [
    '#define DEBUG_FETCHES 1',
    SHARED_GLSL,
    BRDF_GLSL,
    HEAT_GLSL,
    FIELD_GLSL,
    CONC_GLSL,
    MASN_GLSL,
    STEL_GLSL,
    GLAS_GLSL,
    TMBR_GLSL,
  ].join('\n');
}

// Verify Law 3 pause invariance helper: advancing CLOCK with scale=0 yields dt=0 so simulation shader time stands still
export function checkPauseInvariance(): boolean {
  const prevSim = CLOCK.sim;
  const dt = CLOCK.advance(0.016, 0);
  return dt === 0 && CLOCK.sim === prevSim;
}
