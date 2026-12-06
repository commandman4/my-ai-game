// @ts-nocheck
// Headless-safe seeded procedural PBR texture generator (Section 5 of v3.0 overhaul).
// Pure Uint8Array -> THREE.DataTexture / THREE.DataArrayTexture (zero external URLs, zero DOM canvas).
// Total GPU footprint: 4.50 MB base (6.00 MB w/ mipmaps), strictly <= 32 MB budget.
import * as THREE from 'three';

export const TEX_SIZE = 256;
export const TILE_METRES = 4.0;
export const TEXELS_PER_METRE = TEX_SIZE / TILE_METRES; // 64 texels/m everywhere
export const MAX_TEX_BYTES = 32 * 1024 * 1024;

export const MAT_LAYER: Record<string, number> = {
  concrete: 0,
  brick:    1,
  glass:    2,
  steel:    3,
  wood:     4,
  leaf:     5,
  tank:     3,
};
export const LAYER_NAMES = ['concrete', 'brick', 'glass', 'steel', 'wood', 'leaf'] as const;

// Deterministic periodic hash in [0, 1)
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Seamless periodic value noise
function pNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq, y = v * freq;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, freq, seed);
  const b = hash2(ix + 1, iy, freq, seed);
  const c = hash2(ix, iy + 1, freq, seed);
  const d = hash2(ix + 1, iy + 1, freq, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function fbm(u: number, v: number, baseFreq: number, seed: number, octaves = 3): number {
  let sum = 0, amp = 0.5, norm = 0, f = baseFreq;
  const n = Math.min(octaves, 3);
  for (let o = 0; o < n; o++) {
    sum += pNoise(u, v, f, seed + o * 97) * amp;
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const toByte = (x: number) => Math.round(clamp01(x) * 255);

// Derive seamless tangent-space normal map from scalar heightfield using Sobel operator
export function heightToNormal(height: Float32Array, size: number, strength: number, out: Uint8Array, byteOffset = 0) {
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l  = at(x - 1, y),                        r  = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);
      let nx = -dx * strength, ny = -dy * strength, nz = 1.0;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv; ny *= inv; nz *= inv;
      const o = byteOffset + (y * size + x) * 4;
      out[o]     = toByte(nx * 0.5 + 0.5);
      out[o + 1] = toByte(ny * 0.5 + 0.5);
      out[o + 2] = toByte(nz * 0.5 + 0.5);
      out[o + 3] = 255;
    }
  }
}

function fillLayer(
  kind: string,
  size: number,
  seed: number,
  albOut: Uint8Array,
  nrmOut: Uint8Array,
  rghOut: Uint8Array,
  layerIdx: number,
) {
  const stride = size * size * 4;
  const off = layerIdx * stride;
  const height = new Float32Array(size * size);
  let nrmStrength = 2.0;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const o = off + idx * 4;
      let ar = 1, ag = 1, ab = 1, h = 0.5, rgh = 0.85;

      if (kind === 'concrete') {
        // Cast architectural concrete w/ formwork panel seams & tie holes
        const n = fbm(u, v, 8, seed, 4);
        const fine = pNoise(u, v, 64, seed + 19);
        const px = (u * 2) % 1, py = (v * 4) % 1;
        const seam = (px < 0.02 || px > 0.98 || py < 0.025 || py > 0.975) ? 1 : 0;
        const dx = Math.abs(px - 0.5), dy = Math.abs(py - 0.5);
        const tie = (dx < 0.022 && dy < 0.04) ? 1 : 0;
        const tone = 0.84 + (n - 0.5) * 0.24 + (fine - 0.5) * 0.08 - seam * 0.16 - tie * 0.2;
        ar = tone * 1.01; ag = tone; ab = tone * 0.97;
        h = 0.55 + (n - 0.5) * 0.35 + (fine - 0.5) * 0.12 - seam * 0.32 - tie * 0.25;
        rgh = 0.78 + (1 - n) * 0.18 + seam * 0.08;
        nrmStrength = 1.9;
      } else if (kind === 'brick') {
        // Running-bond masonry courses w/ recessed lime mortar
        const rows = 16, cols = 8;
        const ry = Math.floor(v * rows);
        const fy = v * rows - ry;
        const shift = (ry & 1) ? 0.5 : 0;
        const rx = Math.floor(u * cols + shift);
        const fx = (u * cols + shift) - rx;
        const mortar = (fy < 0.11 || fx < 0.055) ? 1 : 0;
        const idv = hash2(rx, ry, cols, seed + 301);
        const grain = fbm(u, v, 16, seed + 41, 3);
        if (mortar) {
          ar = 0.74; ag = 0.72; ab = 0.67;
          h = 0.18 + grain * 0.08;
          rgh = 0.94;
        } else {
          const bv = 0.82 + (idv - 0.5) * 0.26 + (grain - 0.5) * 0.14;
          ar = bv * 1.08; ag = bv * 0.94; ab = bv * 0.88;
          const bevel = Math.min(1, Math.min((fy - 0.11) * 8, (1 - fy) * 8, (fx - 0.055) * 10, (1 - fx) * 10));
          h = 0.52 + bevel * 0.32 + (grain - 0.5) * 0.14;
          rgh = 0.76 + (1 - grain) * 0.18;
        }
        nrmStrength = 2.6;
      } else if (kind === 'glass') {
        // Curtain-wall architectural glass w/ crisp anodized aluminium mullions
        const cols = 4, rows = 2;
        const fx = (u * cols) % 1, fy = (v * rows) % 1;
        const frame = (fx < 0.055 || fx > 0.945 || fy < 0.06 || fy > 0.94) ? 1 : 0;
        const spandrel = fy < 0.2 ? 1 : 0;
        const subtle = pNoise(u, v, 8, seed + 77);
        if (frame) {
          ar = 0.42; ag = 0.46; ab = 0.52;
          h = 0.85; rgh = 0.38;
        } else if (spandrel) {
          ar = 0.62; ag = 0.68; ab = 0.75;
          h = 0.62; rgh = 0.34;
        } else {
          const refl = 0.88 + 0.12 * fy + (subtle - 0.5) * 0.08;
          ar = refl * 0.94; ag = refl; ab = refl * 1.05;
          h = 0.35 + (subtle - 0.5) * 0.03;
          rgh = 0.14 + subtle * 0.08;
        }
        nrmStrength = 1.6;
      } else if (kind === 'steel') {
        // Brushed / corrugated industrial steel cladding w/ panel rivets
        const rib = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 16);
        const py = (v * 2) % 1;
        const seam = py < 0.025 || py > 0.975 ? 1 : 0;
        const brush = pNoise(u * 0.25, v * 4, 32, seed + 131);
        const grime = fbm(u, v, 6, seed + 173, 3);
        const tone = 0.78 + rib * 0.14 + (brush - 0.5) * 0.08 - seam * 0.22 - (1 - grime) * 0.08;
        ar = tone; ag = tone * 1.01; ab = tone * 1.03;
        h = 0.35 + rib * 0.45 - seam * 0.25 + (brush - 0.5) * 0.05;
        rgh = 0.36 + (1 - rib) * 0.18 + (1 - grime) * 0.16;
        nrmStrength = 2.2;
      } else if (kind === 'wood') {
        // Timber planks w/ stretched longitudinal grain
        const planks = 6;
        const py = Math.floor(v * planks);
        const fy = v * planks - py;
        const gap = fy < 0.04 ? 1 : 0;
        const grain = fbm(u * 0.5, v * 4 + py * 0.37, 8, seed + 211, 4);
        const ring = 0.5 + 0.5 * Math.sin((grain * 8 + fy * 3) * Math.PI);
        const tone = gap ? 0.42 : 0.78 + ring * 0.16 + (hash2(py, 1, planks, seed) - 0.5) * 0.14;
        ar = tone * 1.04; ag = tone * 0.99; ab = tone * 0.91;
        h = gap ? 0.15 : 0.55 + ring * 0.22 + (grain - 0.5) * 0.12;
        rgh = gap ? 0.95 : 0.72 + (1 - ring) * 0.16;
        nrmStrength = 2.0;
      } else if (kind === 'leaf') {
        // Dappled canopy cluster texture
        const c1 = fbm(u, v, 12, seed + 257, 4);
        const c2 = pNoise(u, v, 32, seed + 293);
        const tone = 0.72 + c1 * 0.32 + (c2 - 0.5) * 0.16;
        ar = tone * 0.96; ag = tone * 1.04; ab = tone * 0.92;
        h = c1 * 0.7 + c2 * 0.3;
        rgh = 0.8 + (1 - c1) * 0.15;
        nrmStrength = 2.4;
      } else {
        // Ground asphalt / pavement micro-aggregate (neutral white-centred multiplier over vertex colours)
        const macro = fbm(u, v, 6, seed + 409, 3);
        const agg = pNoise(u, v, 64, seed + 443);
        const crack = Math.abs(fbm(u, v, 4, seed + 487, 3) - 0.5) < 0.012 ? 0.12 : 0;
        const tone = 0.88 + (macro - 0.5) * 0.16 + (agg - 0.5) * 0.14 - crack;
        ar = tone; ag = tone; ab = tone;
        h = 0.5 + (macro - 0.5) * 0.25 + (agg - 0.5) * 0.35 - crack * 2;
        rgh = 0.82 + (1 - agg) * 0.14;
        nrmStrength = 1.6;
      }

      albOut[o]     = toByte(ar);
      albOut[o + 1] = toByte(ag);
      albOut[o + 2] = toByte(ab);
      albOut[o + 3] = 255;

      const rb = toByte(rgh);
      rghOut[o]     = rb;
      rghOut[o + 1] = rb;
      rghOut[o + 2] = rb;
      rghOut[o + 3] = 255;

      height[idx] = clamp01(h);
    }
  }
  heightToNormal(height, size, nrmStrength, nrmOut, off);
}

export interface TexturePack {
  albedoArray: THREE.DataArrayTexture;
  normalArray: THREE.DataArrayTexture;
  roughArray: THREE.DataArrayTexture;
  groundAlbedo: THREE.DataTexture;
  groundNormal: THREE.DataTexture;
  groundRough: THREE.DataTexture;
  totalBytesBase: number;
  totalBytesWithMips: number;
  texelsPerMetre: number;
  dispose: () => void;
}

let cachedPack: TexturePack | null = null;

function cfgArrayTex(tex: THREE.DataArrayTexture, srgb: boolean) {
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function cfg2DTex(tex: THREE.DataTexture, srgb: boolean, repeat = 1) {
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getTexturePack(size = TEX_SIZE, seed = 20261206): TexturePack {
  if (cachedPack && size === TEX_SIZE) return cachedPack;
  const layers = LAYER_NAMES.length;
  const layerBytes = size * size * 4;
  const albData = new Uint8Array(layerBytes * layers);
  const nrmData = new Uint8Array(layerBytes * layers);
  const rghData = new Uint8Array(layerBytes * layers);

  for (let i = 0; i < layers; i++) {
    fillLayer(LAYER_NAMES[i], size, seed + i * 1009, albData, nrmData, rghData, i);
  }

  const gAlb = new Uint8Array(layerBytes);
  const gNrm = new Uint8Array(layerBytes);
  const gRgh = new Uint8Array(layerBytes);
  fillLayer('asphalt', size, seed + 9001, gAlb, gNrm, gRgh, 0);

  const albedoArray = cfgArrayTex(new THREE.DataArrayTexture(albData, size, size, layers), true);
  const normalArray = cfgArrayTex(new THREE.DataArrayTexture(nrmData, size, size, layers), false);
  const roughArray  = cfgArrayTex(new THREE.DataArrayTexture(rghData, size, size, layers), false);

  // Ground spans 1800 m; regular UV repeat = 1800 / TILE_METRES (450 -> 64 texels/m)
  const gRep = 1800 / TILE_METRES;
  const groundAlbedo = cfg2DTex(new THREE.DataTexture(gAlb, size, size), true, gRep);
  const groundNormal = cfg2DTex(new THREE.DataTexture(gNrm, size, size), false, gRep);
  const groundRough  = cfg2DTex(new THREE.DataTexture(gRgh, size, size), false, gRep);

  const totalBytesBase = albData.byteLength + nrmData.byteLength + rghData.byteLength + gAlb.byteLength + gNrm.byteLength + gRgh.byteLength;
  const totalBytesWithMips = Math.round(totalBytesBase * 1.334);

  const pack: TexturePack = {
    albedoArray, normalArray, roughArray,
    groundAlbedo, groundNormal, groundRough,
    totalBytesBase, totalBytesWithMips,
    texelsPerMetre: size / TILE_METRES,
    dispose() {
      albedoArray.dispose(); normalArray.dispose(); roughArray.dispose();
      groundAlbedo.dispose(); groundNormal.dispose(); groundRough.dispose();
      if (cachedPack === pack) cachedPack = null;
    },
  };
  if (size === TEX_SIZE) cachedPack = pack;
  return pack;
}
