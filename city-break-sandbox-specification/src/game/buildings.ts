// @ts-nocheck
// Parametric building archetypes. All pieces are boxes/cylinders; everything is procedural.
import * as THREE from 'three';
import { MATERIALS, WORLD } from './config';
import { addBuilding, addPiece } from './pieces';
import { genRng } from './core';
import { ROLE } from './structure';

const ri = (a: number, b: number) => Math.floor(a + genRng() * (b - a + 1));
export const rg = (a: number, b: number) => a + genRng() * (b - a);
export const pick = <T,>(a: T[]): T => a[Math.floor(genRng() * a.length)];
const dark = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();

const NAMES_A = ['Halcyon', 'Meridian', 'Corvid', 'Larkspur', 'Ostrander', 'Brightwater', 'Tallis', 'Verity', 'Quillon', 'Harrow', 'Ashby', 'Dunmore', 'Calder', 'Fenwick', 'Marlow', 'Pellam'];
const NAMES_B = ['Tower', 'Exchange', 'House', 'Plaza', 'Court', 'Works', 'Hall', 'Arms', 'Building', 'Centre'];
export const bname = () => `${pick(NAMES_A)} ${pick(NAMES_B)}`;

const GLASS_TINTS = [0x6fa9c8, 0x7fb8b0, 0x8aa6d0, 0x9bb7c4, 0x6a93b8, 0x84c0d6];
const BRICK_TINTS = [0xb5603f, 0xa8553a, 0xc47a52, 0x9c5a46, 0xbf6a45];
const CONC_TINTS = [0xa9a59b, 0xb4b0a4, 0x9d9a94, 0xbdb7a8];

// ---- storeyed building: slabs + wall ring chunks per floor ----
export function makeBlock(o: any) {
  const { district, x, z, w, d, floors, mat } = o;
  const M = MATERIALS[mat];
  const fh = o.fh || WORLD.fixedFloorH, st = WORLD.slabT, t = o.wall || 0.6;
  const b = addBuilding({ name: o.name || bname(), district, kind: o.kind || 'building', L: o.L ?? M.L, rigid: o.rigid, value: floors * w * d * M.rate * (o.valueMul || 1), cx: x, cz: z, tip: o.tip });
  const chunk = o.chunk || M.chunk;
  const nx = Math.max(1, Math.round(w / chunk)), nz = Math.max(1, Math.round(d / chunk));
  const tint = o.color ?? (mat === 'glass' ? pick(GLASS_TINTS) : mat === 'brick' ? pick(BRICK_TINTS) : mat === 'concrete' ? pick(CONC_TINTS) : M.color);
  const slabCol = dark(tint, 0.78);
  const style = o.style ?? (mat === 'glass' ? 1 : mat === 'steel' ? 0 : 2);
  const sw = w / nx, sd = d / nz;
  const wh = fh - st;
  const m = Math.max(1, Math.round((d - 2 * t) / chunk)), cd = (d - 2 * t) / m;
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
      addPiece(b, 0, x - w / 2 + (i + 0.5) * sw, y0 + st / 2, z - d / 2 + (j + 0.5) * sd, sw / 2, st / 2, sd / 2, mat, slabCol, { floor: f });
    const yc = y0 + st + wh / 2;
    for (let i = 0; i < nx; i++) {
      const cx = x - w / 2 + (i + 0.5) * sw;
      addPiece(b, 0, cx, yc, z - d / 2 + t / 2, sw / 2, wh / 2, t / 2, mat, tint, { floor: f, style });
      addPiece(b, 0, cx, yc, z + d / 2 - t / 2, sw / 2, wh / 2, t / 2, mat, tint, { floor: f, style });
    }
    for (let j = 0; j < m; j++) {
      const cz = z - d / 2 + t + (j + 0.5) * cd;
      addPiece(b, 0, x - w / 2 + t / 2, yc, cz, t / 2, wh / 2, cd / 2, mat, tint, { floor: f, style });
      addPiece(b, 0, x + w / 2 - t / 2, yc, cz, t / 2, wh / 2, cd / 2, mat, tint, { floor: f, style });
    }
  }
  const y0 = floors * fh;
  const roofCol = o.roofColor ?? (mat === 'brick' ? pick([0x7a3b2b, 0x8c4a33, 0x6b3a30]) : dark(tint, 0.7));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++)
    addPiece(b, 0, x - w / 2 + (i + 0.5) * sw, y0 + st / 2, z - d / 2 + (j + 0.5) * sd, sw / 2, st / 2, sd / 2, mat, roofCol, { floor: floors });
  if (o.roof !== false) {
    if (mat === 'brick') addPiece(b, 0, x, y0 + st + 0.6, z, w / 2 - 0.8, 0.6, d / 4, mat, roofCol, { floor: floors });
    else if (w > 8) {
      addPiece(b, 0, x - w / 5, y0 + st + 0.6, z + d / 6, 1.2, 0.6, 1, 'steel', 0x8a929c, { floor: floors });
      if (floors > 6) addPiece(b, 0, x + w / 6, y0 + st + 4, z - d / 6, 0.2, 4, 0.2, 'steel', 0xc9ced4, { floor: floors, conductive: true });
    }
  }
  return b;
}

// ---- steel frame (columns + spanning beams that NEED both anchors) ----
export function makeFrame(o: any) {
  const { district, x, z, w, d, floors } = o;
  const fh = o.fh || 5, bh = 0.6;
  const b = addBuilding({ name: o.name || 'Steel Works', district, kind: 'building', L: 1, rigid: true, value: floors * w * d * 12000, cx: x, cz: z, tip: 1.2 });
  const nx = Math.max(1, Math.round(w / 8)), nz = Math.max(1, Math.round(d / 8));
  const sx = w / nx, sz = d / nz;
  const col = o.color ?? 0x7a8594;
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    const cols: any[][] = [];
    for (let i = 0; i <= nx; i++) { cols[i] = []; for (let j = 0; j <= nz; j++)
      cols[i][j] = addPiece(b, 0, x - w / 2 + i * sx, y0 + (fh - bh) / 2, z - d / 2 + j * sz, 0.5, (fh - bh) / 2, 0.5, 'steel', col, { floor: f }); }
    const yb = y0 + fh - bh / 2;
    for (let i = 0; i < nx; i++) for (let j = 0; j <= nz; j++) {
      const p = addPiece(b, 0, x - w / 2 + (i + 0.5) * sx, yb, z - d / 2 + j * sz, sx / 2, bh / 2, 0.35, 'steel', dark(col, 0.85), { floor: f });
      p.needs = [cols[i][j].li, cols[i + 1][j].li];
    }
    for (let i = 0; i <= nx; i++) for (let j = 0; j < nz; j++) {
      const p = addPiece(b, 0, x - w / 2 + i * sx, yb - 0.01, z - d / 2 + (j + 0.5) * sz, 0.35, bh / 2 - 0.01, sz / 2, 'steel', dark(col, 0.85), { floor: f });
      p.needs = [cols[i][j].li, cols[i][j + 1].li];
    }
    if (f % 2 === 1 || f === floors - 1) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const p = addPiece(b, 0, x - w / 2 + (i + 0.5) * sx, y0 + fh + 0.12, z - d / 2 + (j + 0.5) * sz, sx / 2 - 0.05, 0.12, sz / 2 - 0.05, 'steel', dark(col, 1.15), { floor: f });
      p.needs = [cols[i][j].li, cols[i + 1][j].li, cols[i][j + 1].li, cols[i + 1][j + 1].li];
    }
  }
  return b;
}

export function makeChimney(district, x, z, h = 40, r = 2.2) {
  const b = addBuilding({ name: 'Chimney Stack', district, kind: 'chimney', L: 0, rigid: true, value: 900000, cx: x, cz: z, tip: 2.6 });
  const n = Math.round(h / 6);
  for (let i = 0; i < n; i++) {
    const rr = r * (1 - i * 0.07);
    addPiece(b, 1, x, i * 6 + 3, z, rr, 3, rr, 'brick', i % 2 ? 0xb5603f : 0x9c4f35, { floor: i, tough: 90 });
  }
  addPiece(b, 1, x, n * 6 + 0.4, z, r * 0.55, 0.4, r * 0.55, 'steel', 0x333333, { floor: n });
  return b;
}

export function makeSilo(district, x, z, r = 4.5) {
  const b = addBuilding({ name: 'Grain Silo', district, kind: 'silo', L: 0, rigid: true, value: 700000, cx: x, cz: z, tip: 1.8 });
  const c = pick([0xd8dadc, 0xc7ccd0, 0xe6e2d6]);
  for (let i = 0; i < 3; i++) addPiece(b, 1, x, i * 6 + 3, z, r, 3, r, 'concrete', c, { floor: i, tough: 70 });
  addPiece(b, 1, x, 18.6, z, r * 0.6, 0.6, r * 0.6, 'steel', 0x8c949c, { floor: 3 });
  return b;
}

export function makeTank(district, x, z, r = 7, h = 8) {
  const b = addBuilding({ name: 'Storage Tank', district, kind: 'tank', L: 0, value: 1200000, cx: x, cz: z });
  addPiece(b, 1, x, h / 2, z, r, h / 2, r, 'tank', pick([0xd9d6cc, 0xc9d3d9, 0xd9b8a6]), { floor: 0 });
  return b;
}

export function makePipeRack(district, x, z, len, axis) {
  const b = addBuilding({ name: 'Pipe Rack', district, kind: 'pipes', L: 0, rigid: true, value: 500000, cx: x, cz: z, tip: 1 });
  const n = Math.round(len / 8);
  for (let i = 0; i <= n; i++) {
    const px = axis === 'x' ? x - len / 2 + (i * len) / n : x, pz = axis === 'x' ? z : z - len / 2 + (i * len) / n;
    addPiece(b, 0, px, 2.5, pz, 0.3, 2.5, 0.3, 'steel', 0x7a8594, { floor: 0 });
  }
  const seg = len / n;
  for (let i = 0; i < n; i++) {
    const px = axis === 'x' ? x - len / 2 + (i + 0.5) * seg : x, pz = axis === 'x' ? z : z - len / 2 + (i + 0.5) * seg;
    for (let k = 0; k < 2; k++) {
      const off = (k - 0.5) * 1.2;
      const p = addPiece(b, 0, px + (axis === 'x' ? 0 : off), 5.3, pz + (axis === 'x' ? off : 0), axis === 'x' ? seg / 2 + 0.3 : 0.35, 0.35, axis === 'x' ? 0.35 : seg / 2 + 0.3, 'steel', k ? 0xc4553a : 0x9aa4ae, { floor: 1 });
      p.needs = [i, i + 1];
    }
  }
  return b;
}

export function makeCrane(district, x, z) {
  const b = addBuilding({ name: 'Quay Crane', district, kind: 'crane', L: 0, rigid: true, value: 2400000, cx: x, cz: z, tip: 2.2 });
  for (let i = 0; i < 5; i++) addPiece(b, 0, x, i * 6 + 3, z, 1.6, 3, 1.6, 'steel', 0xd9a21b, { floor: i, tough: 160, conductive: true });
  addPiece(b, 0, x, 31, z, 2.2, 1.2, 2.2, 'steel', 0x4a5360, { floor: 5 });
  addPiece(b, 0, x, 32.2, z - 16, 1, 0.8, 18, 'steel', 0xd9a21b, { floor: 6 }); // jib over the water
  addPiece(b, 0, x, 32.2, z + 7, 1.2, 0.9, 5, 'steel', 0xd9a21b, { floor: 6 });
  addPiece(b, 0, x, 30.6, z + 10, 2.2, 1.5, 2.2, 'concrete', 0x555a60, { floor: 6, tough: 100 });
  return b;
}

export function makeShip(district, x, z, len = 56) {
  const b = addBuilding({ name: 'Cargo Vessel', district, kind: 'ship', L: 0, rigid: true, value: 8000000, cx: x, cz: z, tip: 0.6, extra: { ignoreBaseAudit: true } });
  const seg = len / 4;
  for (let i = 0; i < 4; i++) addPiece(b, 0, x - len / 2 + (i + 0.5) * seg, 0.5, z, seg / 2, 3, 6, 'steel', i === 3 ? 0x24303c : 0x7a2f2a, { floor: 0, tough: 140, root: true });
  addPiece(b, 0, x - len / 2 + 3 * seg, 5.5, z, seg / 2 - 1, 2, 5, 'steel', 0xe8e4da, { floor: 1 });
  addPiece(b, 0, x - len / 2 + 3 * seg, 9.2, z, seg / 2 - 2, 1.7, 4, 'steel', 0xf3f0e8, { floor: 2 });
  addPiece(b, 1, x - len / 2 + 3.4 * seg, 13.4, z, 1.4, 1.8, 1.4, 'steel', 0xc4553a, { floor: 3 });
  for (let i = 0; i < 6; i++) addPiece(b, 0, x - len / 2 + 2 + (i % 3) * 8, 4.6 + Math.floor(i / 3) * 2.5, z + (i % 2 ? 2.6 : -2.6), 3.5, 1.2, 2.2, 'steel', pick([0xc4553a, 0x2f6aa6, 0xd9a21b, 0x4f8f5a]), { floor: 1, tough: 50 });
  return b;
}

export function makeContainers(district, x, z, nx, nz, rot) {
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const h = ri(1, 3), cx = x + i * 3.2, cz = z + j * (rot ? 7 : 13);
    const b = addBuilding({ name: 'Container Stack', district, kind: 'container', L: 0, value: 40000 * h, cx, cz });
    for (let k = 0; k < h; k++) addPiece(b, 0, cx, 1.35 + k * 2.7, cz, 1.4, 1.35, rot ? 3.4 : 6, 'steel', pick([0xc4553a, 0x2f6aa6, 0xd9a21b, 0x4f8f5a, 0x8b5aa0, 0xd9d9d0]), { floor: k, tough: 40 });
  }
}

export function makePier(district, x, z0, len) {
  const b = addBuilding({ name: 'Pier', district, kind: 'pier', L: 1, value: 300000, cx: x, cz: z0 - len / 2 });
  const n = Math.round(len / 6);
  for (let i = 0; i < n; i++) {
    const pz = z0 - (i + 0.5) * 6;
    // Seabed pilings anchored flush at y = -4.0 m up to deck bottom y = -0.45 m
    addPiece(b, 1, x - 2.3, -2.225, pz, 0.35, 1.775, 0.35, 'wood', 0x4f3b26, { floor: 0, tough: 45, root: true });
    addPiece(b, 1, x + 2.3, -2.225, pz, 0.35, 1.775, 0.35, 'wood', 0x4f3b26, { floor: 0, tough: 45, root: true });
    addPiece(b, 0, x, -0.2, pz, 3, 0.25, 3, 'wood', 0x7b5a35, { floor: 1, tough: 30, root: false });
  }
}

// ---- street furniture ----
export function makeLamp(district, x, z) {
  const b = addBuilding({ name: 'Street Lamp', district, kind: 'lamp', L: 0, value: 1800, cx: x, cz: z });
  addPiece(b, 0, x, 3.5, z, 0.14, 3.5, 0.14, 'steel', 0x555b63, { tough: 22, conductive: true });
  addPiece(b, 0, x + 0.6, 7.1, z, 0.9, 0.12, 0.25, 'steel', 0xf6e6a8, { tough: 12, electronic: true, lit: true });
}
export function makeTrafficLight(district, x, z) {
  const b = addBuilding({ name: 'Traffic Light', district, kind: 'tlight', L: 0, value: 6000, cx: x, cz: z });
  addPiece(b, 0, x, 2.6, z, 0.12, 2.6, 0.12, 'steel', 0x333b44, { tough: 22, conductive: true });
  addPiece(b, 0, x, 5.5, z, 0.3, 0.7, 0.3, 'steel', 0x57c26b, { tough: 12, electronic: true, lit: true });
}
export function makeTree(district, x, z, s = 1) {
  const b = addBuilding({ name: 'Tree', district, kind: 'tree', L: 0, value: 900, cx: x, cz: z });
  addPiece(b, 0, x, 1.4 * s, z, 0.3 * s, 1.4 * s, 0.3 * s, 'wood', 0x6b4a2b);
  addPiece(b, 0, x, 3.9 * s, z, 1.7 * s, 1.3 * s, 1.7 * s, 'leaf', pick([0x3f8a3c, 0x4e9a42, 0x2f7a3a]), { tough: 6 });
  if (genRng() < 0.5) addPiece(b, 0, x, 5.8 * s, z, 1.1 * s, 0.7 * s, 1.1 * s, 'leaf', 0x58a845, { tough: 6 });
}
export function makeBillboard(district, x, z, rot) {
  const b = addBuilding({ name: 'Billboard', district, kind: 'billboard', L: 0, value: 120000, cx: x, cz: z });
  const hx = rot ? 0.25 : 4.5, hz = rot ? 4.5 : 0.25;
  const ox = rot ? 0 : 3, oz = rot ? 3 : 0;
  addPiece(b, 0, x - ox, 4.5, z - oz, 0.25, 4.5, 0.25, 'steel', 0x444a52, { tough: 30 });
  addPiece(b, 0, x + ox, 4.5, z + oz, 0.25, 4.5, 0.25, 'steel', 0x444a52, { tough: 30 });
  addPiece(b, 0, x, 10, z, hx, 2.2, hz, 'steel', pick([0xf2c230, 0xe8604c, 0x4fb3d9, 0xf08ab0, 0x6fd08c]), { tough: 25, electronic: true, lit: true });
}
export function makeBusStop(district, x, z, rot) {
  const b = addBuilding({ name: 'Bus Stop', district, kind: 'busstop', L: 0, value: 25000, cx: x, cz: z });
  const sx = rot ? 0 : 1.5, sz = rot ? 1.5 : 0;
  addPiece(b, 0, x - sx, 1.3, z - sz, 0.1, 1.3, 0.1, 'steel', 0x3a6fa0, { tough: 15, root: true });
  addPiece(b, 0, x + sx, 1.3, z + sz, 0.1, 1.3, 0.1, 'steel', 0x3a6fa0, { tough: 15, root: true });
  addPiece(b, 0, x, 2.7, z, rot ? 1 : 1.9, 0.12, rot ? 1.9 : 1, 'steel', 0x3a6fa0, { tough: 15, root: false });
  // Bench base flush at y = 0.00 m (eliminates +0.25 m floating root defect caught by audit.ts)
  addPiece(b, 0, x, 0.28, z, rot ? 0.3 : 1.15, 0.28, rot ? 1.15 : 0.3, 'wood', 0x8a6b45, { tough: 8, root: true });
}
export function makeStall(district, x, z) {
  const b = addBuilding({ name: 'Market Stall', district, kind: 'stall', L: 0, value: 3000, cx: x, cz: z });
  addPiece(b, 0, x - 1.2, 1.1, z, 0.1, 1.1, 0.1, 'wood', 0x7b5a35, { tough: 6 });
  addPiece(b, 0, x + 1.2, 1.1, z, 0.1, 1.1, 0.1, 'wood', 0x7b5a35, { tough: 6 });
  addPiece(b, 0, x, 2.35, z, 1.6, 0.12, 1.2, 'wood', pick([0xd9503f, 0xe8b03a, 0x4f8fc4, 0xf0f0e0]), { tough: 6, flam: 1 });
}

// ---- landmarks: indestructible, few big pieces, a distinct silhouette each ----
function lm(district, name, x, z) { return addBuilding({ name, district, kind: 'landmark', landmark: true, L: 9, value: 0, cx: x, cz: z }); }
export function landmarkSpire(x, z) {
  const b = lm('downtown', 'Meridian Spire', x, z);
  addPiece(b, 0, x, 6, z, 15, 6, 15, 'concrete', 0xb9b3a6, { style: 2 });
  addPiece(b, 0, x, 30, z, 10, 18, 10, 'glass', 0x7fb2cf, { style: 1 });
  addPiece(b, 0, x, 58, z, 7, 10, 7, 'glass', 0x93c2da, { style: 1 });
  addPiece(b, 0, x, 76, z, 4, 8, 4, 'glass', 0xa8d0e4, { style: 1 });
  addPiece(b, 1, x, 98, z, 0.7, 14, 0.7, 'steel', 0xdfe4e8);
}
export function landmarkLighthouse(x, z) {
  const b = lm('harbour', 'Port Light', x, z);
  addPiece(b, 1, x, 6, z, 6, 6, 6, 'concrete', 0xe8e3d6);
  addPiece(b, 1, x, 22, z, 4.2, 10, 4.2, 'concrete', 0xc4553a);
  addPiece(b, 1, x, 36, z, 3.4, 4, 3.4, 'concrete', 0xe8e3d6);
  addPiece(b, 1, x, 41.5, z, 2.6, 1.6, 2.6, 'glass', 0xffe9a0);
  addPiece(b, 1, x, 44.2, z, 3.8, 1, 3.8, 'steel', 0x333b44);
}
export function landmarkClock(x, z) {
  const b = lm('old', 'Saint Odile Clock Tower', x, z);
  addPiece(b, 0, x, 10, z, 14, 10, 10, 'brick', 0xc9a98a, { style: 2 });
  addPiece(b, 0, x, 32, z, 5, 12, 5, 'brick', 0xb8946e, { style: 2 });
  addPiece(b, 0, x, 47, z, 6.2, 3, 6.2, 'concrete', 0xe8e0cc);
  addPiece(b, 1, x, 56, z, 0.0 + 4, 6, 4, 'steel', 0x4f8f7a);
  addPiece(b, 1, x - 11, 24, z, 3.4, 4, 3.4, 'steel', 0x4f8f7a);
}
export function landmarkCooling(x, z) {
  const b = lm('industrial', 'Reactor Cooling Tower', x, z);
  addPiece(b, 1, x, 8, z, 16, 8, 16, 'concrete', 0xc6c2b8);
  addPiece(b, 1, x, 24, z, 12.5, 8, 12.5, 'concrete', 0xd2cec4);
  addPiece(b, 1, x, 40, z, 10.5, 8, 10.5, 'concrete', 0xc6c2b8);
  addPiece(b, 1, x, 55, z, 12, 7, 12, 'concrete', 0xd9d5cb);
}

// ---- NEW v3.0: The Spire (142 m hollowable flagship tower w/ indestructible core) ----
export function makeGrandSpire(x: number, z: number) {
  const b = addBuilding({
    name: 'The Grand Spire', district: 'spire', kind: 'building', L: 2, value: 48000000, cx: x, cz: z, alwaysLod0: true,
    extra: { isGrandSpire: true, corePieces: 0, shellPieces: 0 },
  });
  const fh = 5.2;
  // Indestructible central reinforced steel/concrete core (24 tiers -> 124.8 m + mast to 142 m)
  for (let f = 0; f < 24; f++) {
    const cy = f * fh + fh * 0.5;
    addPiece(b, 0, x, cy, z, 4.2, fh * 0.5, 4.2, 'steel', f % 4 === 0 ? 0x454e5a : 0x5c6674, {
      floor: f, indestructible: true, root: f === 0, conductive: true,
    });
    b.corePieces++;
  }
  addPiece(b, 1, x, 133.4, z, 0.9, 8.6, 0.9, 'steel', 0xe2e7ec, { floor: 24, indestructible: true, root: false, conductive: true });
  b.corePieces++;

  // Fully destructible tiered glass/concrete outer shell wrapping the core (leaves core skeleton when hollowed!)
  for (let f = 0; f < 20; f++) {
    const cy = f * fh + fh * 0.5;
    const rad = f < 6 ? 17 : f < 13 ? 13 : 9.5;
    const thick = 2.0;
    const mat = f % 5 === 0 ? 'concrete' : 'glass';
    const col = mat === 'concrete' ? 0xc8c4ba : (f < 6 ? 0x6ea6c9 : f < 13 ? 0x82b8d6 : 0x9acae3);
    const style = mat === 'glass' ? 1 : 2;
    const span = rad - thick;
    // Four perimeter curtain walls (strictly outside core 4.2 m & non-overlapping)
    addPiece(b, 0, x, cy, z - rad + thick * 0.5, rad, fh * 0.5, thick * 0.5, mat, col, { floor: f, style, tough: mat === 'glass' ? 28 : 65, root: f === 0 });
    addPiece(b, 0, x, cy, z + rad - thick * 0.5, rad, fh * 0.5, thick * 0.5, mat, col, { floor: f, style, tough: mat === 'glass' ? 28 : 65, root: f === 0 });
    addPiece(b, 0, x - rad + thick * 0.5, cy, z, thick * 0.5, fh * 0.5, span, mat, col, { floor: f, style, tough: mat === 'glass' ? 28 : 65, root: f === 0 });
    addPiece(b, 0, x + rad - thick * 0.5, cy, z, thick * 0.5, fh * 0.5, span, mat, col, { floor: f, style, tough: mat === 'glass' ? 28 : 65, root: f === 0 });
    b.shellPieces += 4;
  }
  return b;
}

// ---- NEW v3.0: Destructible Riverford Bridges (7 crossings linked to road graph) ----
const BRIDGE_NAMES = [
  'Westgate Truss Bridge', 'Alder Crossing', 'Old Mill Span',
  'Meridian Central Bridge', 'Foundry Viaduct', 'Eastlock Suspension', 'Harbourmouth Span',
];
export function makeBridge(district: string, x: number, z0: number, z1: number, bridgeId: number, styleKind = 0) {
  const cz = (z0 + z1) * 0.5;
  const len = z1 - z0; // 80 m river channel
  const name = BRIDGE_NAMES[bridgeId] || `Bridge #${bridgeId + 1}`;
  const b = addBuilding({
    name, district, kind: 'bridge', L: 1, value: 6500000, cx: x, cz, alwaysLod0: true, bridgeId,
    extra: { deckPieces: [] as any[], pierPieces: [] as any[], x, z0, z1, intact: true },
  });
  const segs = 5;
  const segL = len / segs; // 16 m each
  const hw = 7.6;          // 15.2 m wide (4 lanes)
  const deckY = 0.6;
  const deckHy = 0.6;
  // Riverbed piers anchored flush at y = -4.0 m up to y = 0.0 m (strictly under deck bottom)
  for (let i = 1; i < segs; i++) {
    const pz = z0 + i * segL;
    for (const sx of [-5.2, 5.2]) {
      const pier = addPiece(b, 0, x + sx, -2.0, pz, 1.3, 2.0, 1.4, 'concrete', 0x9b988f, { floor: 0, tough: 85, root: true });
      b.pierPieces.push(pier);
    }
  }
  // Segmented destructible roadway deck + parapets
  for (let i = 0; i < segs; i++) {
    const pz = z0 + (i + 0.5) * segL;
    const deck = addPiece(b, 0, x, deckY, pz, hw, deckHy, segL * 0.5 - 0.04, 'concrete', 0x4b5058, {
      floor: 1, tough: 68, root: i === 0 || i === segs - 1 ? false : false,
    });
    // End decks rest on bank abutments; interior decks depend on adjacent piers
    if (i > 0 && i < segs - 1) deck.needs = [(i - 1) * 2, (i - 1) * 2 + 1, i * 2, i * 2 + 1];
    b.deckPieces.push(deck);
    // Steel side railings
    addPiece(b, 0, x - hw + 0.35, deckY + deckHy + 0.55, pz, 0.3, 0.55, segL * 0.5 - 0.1, 'steel', styleKind === 1 ? 0xb54b3a : 0x5c6773, { floor: 2, tough: 40, root: false });
    addPiece(b, 0, x + hw - 0.35, deckY + deckHy + 0.55, pz, 0.3, 0.55, segL * 0.5 - 0.1, 'steel', styleKind === 1 ? 0xb54b3a : 0x5c6773, { floor: 2, tough: 40, root: false });
  }
  // Signature towers / arches on central suspension & truss spans
  if (styleKind === 1 || styleKind === 2) {
    const towerH = styleKind === 1 ? 18 : 11;
    const col = styleKind === 1 ? 0xc44b38 : 0x4b6b8a;
    for (const tz of [z0 + segL, z1 - segL]) {
      for (const sx of [-hw + 0.45, hw - 0.45]) {
        addPiece(b, 0, x + sx, deckY + deckHy + towerH * 0.5, tz, 0.7, towerH * 0.5, 0.7, 'steel', col, { floor: 2, tough: 95, root: false, conductive: true });
      }
      addPiece(b, 0, x, deckY + deckHy + towerH + 0.6, tz, hw, 0.6, 0.7, 'steel', col, { floor: 3, tough: 70, root: false, conductive: true });
    }
  }
  // Bank abutment piers anchored at y = -4.0 right inside water edge so end decks have structural support
  for (const az of [z0 + 1.4, z1 - 1.4]) {
    addPiece(b, 0, x, -2.0, az, hw - 0.5, 2.0, 1.3, 'concrete', 0x8c8a82, { floor: 0, tough: 110, root: true });
  }
  return b;
}

export function isBridgeIntact(b: any): boolean {
  if (!b || b.kind !== 'bridge' || !b.deckPieces?.length) return true;
  let up = 0;
  for (const p of b.deckPieces) if (p.state === 0) up++;
  return up === b.deckPieces.length;
}

// ---- NEW v3.0: Airport, Residential & Riverford builders ----
export function makeHangar(district: string, x: number, z: number, w = 44, d = 30, h = 12) {
  const b = addBuilding({ name: 'Aircraft Hangar', district, kind: 'building', L: 2, value: 3800000, cx: x, cz: z });
  const t = 1.0;
  addPiece(b, 0, x - w / 2 + t / 2, h / 2, z, t / 2, h / 2, d / 2, 'steel', 0x8f9aa6, { floor: 0, tough: 85, root: true });
  addPiece(b, 0, x + w / 2 - t / 2, h / 2, z, t / 2, h / 2, d / 2, 'steel', 0x8f9aa6, { floor: 0, tough: 85, root: true });
  addPiece(b, 0, x, h / 2, z - d / 2 + t / 2, w / 2 - t, h / 2, t / 2, 'steel', 0x7b8794, { floor: 0, tough: 85, root: true });
  // Segmented barrel roof
  const segs = 4, sw = w / segs;
  for (let i = 0; i < segs; i++) {
    addPiece(b, 0, x - w / 2 + (i + 0.5) * sw, h + 0.8, z, sw / 2 - 0.02, 0.8, d / 2, 'steel', 0xb6bec6, { floor: 1, tough: 55, root: false });
  }
  return b;
}

export function makeControlTower(district: string, x: number, z: number) {
  const b = addBuilding({ name: 'ATC Control Tower', district, kind: 'building', L: 2, value: 5200000, cx: x, cz: z });
  for (let f = 0; f < 6; f++) {
    addPiece(b, 0, x, f * 5 + 2.5, z, 3.8, 2.5, 3.8, 'concrete', 0xd4d0c5, { floor: f, style: 2, tough: 95, root: f === 0 });
  }
  addPiece(b, 1, x, 33.5, z, 8.2, 3.5, 8.2, 'glass', 0x5fa2c8, { floor: 6, style: 1, tough: 40, root: false });
  addPiece(b, 1, x, 38.0, z, 9.0, 1.0, 9.0, 'steel', 0x3b4450, { floor: 7, tough: 70, root: false, conductive: true });
  addPiece(b, 1, x, 43.0, z, 0.45, 4.0, 0.45, 'steel', 0xd9483b, { floor: 8, tough: 35, root: false, conductive: true });
  return b;
}

export function makeRadarDome(district: string, x: number, z: number) {
  const b = addBuilding({ name: 'Radar Station', district, kind: 'building', L: 1, value: 1800000, cx: x, cz: z });
  addPiece(b, 1, x, 5, z, 4.5, 5, 4.5, 'concrete', 0xbcb8ae, { floor: 0, tough: 80, root: true });
  addPiece(b, 1, x, 13.5, z, 6.2, 3.5, 6.2, 'glass', 0xeae8e1, { floor: 1, tough: 32, electronic: true, root: false });
  return b;
}

export function makeVilla(district: string, x: number, z: number, w = 11, d = 9) {
  const b = addBuilding({ name: 'Residence', district, kind: 'building', L: 2, value: 420000, cx: x, cz: z });
  const wallCol = pick([0xe4d9c8, 0xd9cbb8, 0xd4b9a3, 0xc8d2cf, 0xe8e2d5]);
  const roofCol = pick([0xa64d3b, 0x5c4b42, 0x4b5d6c, 0x8f553c]);
  const floors = ri(1, 2);
  const fh = 3.2;
  for (let f = 0; f < floors; f++) {
    addPiece(b, 0, x, f * fh + fh * 0.5, z, w * 0.5, fh * 0.5, d * 0.5, 'brick', wallCol, { floor: f, style: 2, tough: 38, root: f === 0 });
  }
  addPiece(b, 0, x, floors * fh + 0.9, z, w * 0.54, 0.9, d * 0.54, 'wood', roofCol, { floor: floors, tough: 22, root: false });
  return b;
}

export function makePowerStation(district: string, x: number, z: number) {
  const b = addBuilding({ name: 'Riverford Substation', district, kind: 'building', L: 2, value: 9400000, cx: x, cz: z });
  addPiece(b, 0, x - 14, 6, z, 14, 6, 12, 'concrete', 0x9b9f9c, { floor: 0, style: 2, tough: 110, root: true });
  addPiece(b, 0, x + 14, 5, z, 10, 5, 10, 'steel', 0x626b75, { floor: 0, tough: 120, root: true, conductive: true });
  addPiece(b, 1, x - 18, 20, z - 6, 3.2, 8, 3.2, 'steel', 0xc4553a, { floor: 1, tough: 90, root: false, conductive: true });
  addPiece(b, 1, x - 10, 20, z - 6, 3.2, 8, 3.2, 'steel', 0xdedbd2, { floor: 1, tough: 90, root: false, conductive: true });
  return b;
}

// ============================================================================
// v5.0 SIGNATURE STRUCTURAL PROVING ARCHETYPES (explicit 5 roles + rootTags,
// flush 0.00 m seams -> 0 geometry audit offenders)
// ============================================================================

export function makeBrickLoadBearing(district: string, x: number, z: number, floors = 5, name = 'Harbour Annex', extra: any = {}) {
  const b = addBuilding({ name, district, kind: 'building', L: 1, value: floors * 950000, cx: x, cz: z, alwaysLod0: true, extra: { archetype: 'brick_bearing', ...extra } });
  const wallH = 2.75, slabT = 0.45, fh = wallH + slabT;
  const wallCol = 0xb5603f, slabCol = 0xa9a59b;
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    const wy = y0 + wallH * 0.5;
    const sy = y0 + wallH + slabT * 0.5;
    for (let sx = -1; sx <= 1; sx++) {
      const px = x + sx * 6.0;
      addPiece(b, 0, px, wy, z - 5.5, 3.0, wallH * 0.5, 0.5, 'brick', wallCol, {
        floor: f, style: 2, tough: 44, root: f === 0, role: ROLE.BEARING_WALL, rootTag: 'north',
      });
      addPiece(b, 0, px, wy, z + 5.5, 3.0, wallH * 0.5, 0.5, 'brick', wallCol, {
        floor: f, style: 2, tough: 44, root: f === 0, role: ROLE.BEARING_WALL, rootTag: 'south',
      });
      for (let sz = -1; sz <= 1; sz++) {
        addPiece(b, 0, px, sy, z + sz * 4.0, 3.0, slabT * 0.5, 2.0, 'concrete', slabCol, {
          floor: f, style: 0, tough: 60, root: false, role: ROLE.SLAB,
        });
      }
    }
  }
  // Two non-structural decorative exterior cladding strips (removing prints zero-effect report)
  addPiece(b, 0, x - 9.25, wallH * 0.5, z, 0.25, wallH * 0.5, 2.0, 'brick', 0xc98a6b, {
    floor: 0, tough: 24, root: true, cladding: true, role: ROLE.BEARING_WALL, rootTag: 'clad_w',
  });
  addPiece(b, 0, x + 9.25, wallH * 0.5, z, 0.25, wallH * 0.5, 2.0, 'brick', 0xc98a6b, {
    floor: 0, tough: 24, root: true, cladding: true, role: ROLE.BEARING_WALL, rootTag: 'clad_e',
  });
  return b;
}

export function makeSoftStoryApartment(district: string, x: number, z: number, floors = 5, name = 'Soft-Story Flats', extra: any = {}) {
  const b = addBuilding({ name, district, kind: 'building', L: 1, value: floors * 1100000, cx: x, cz: z, alwaysLod0: true, extra: { archetype: 'soft_story', ...extra } });
  const wallH = 2.75, slabT = 0.45, fh = wallH + slabT;
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    const wy = y0 + wallH * 0.5;
    const sy = y0 + wallH + slabT * 0.5;
    if (f === 0) {
      // Open soft-story ground floor: 4 slender concrete columns
      const cols: [number, number, string][] = [
        [-6.0, -4.4, 'north'], [6.0, -4.4, 'north'],
        [-6.0,  4.4, 'south'], [6.0,  4.4, 'south'],
      ];
      for (const [dx, dz, tag] of cols) {
        addPiece(b, 0, x + dx, wy, z + dz, 0.8, wallH * 0.5, 0.8, 'concrete', 0xb8b3a8, {
          floor: 0, tough: 52, root: true, role: ROLE.COLUMN, rootTag: tag, kind: 'column',
        });
      }
      // Two non-structural facade cladding panels
      addPiece(b, 0, x - 8.25, wy, z, 0.25, wallH * 0.5, 2.2, 'glass', 0x7fb3cc, {
        floor: 0, tough: 18, root: true, cladding: true, role: ROLE.BEARING_WALL, rootTag: 'clad_w',
      });
      addPiece(b, 0, x + 8.25, wy, z, 0.25, wallH * 0.5, 2.2, 'glass', 0x7fb3cc, {
        floor: 0, tough: 18, root: true, cladding: true, role: ROLE.BEARING_WALL, rootTag: 'clad_e',
      });
    } else {
      // Stiff upper residential walls
      for (const sx of [-4.0, 4.0]) {
        addPiece(b, 0, x + sx, wy, z - 5.4, 4.0, wallH * 0.5, 0.6, 'concrete', 0xc9c3b6, {
          floor: f, style: 2, tough: 70, root: false, role: ROLE.BEARING_WALL,
        });
        addPiece(b, 0, x + sx, wy, z + 5.4, 4.0, wallH * 0.5, 0.6, 'concrete', 0xc9c3b6, {
          floor: f, style: 2, tough: 70, root: false, role: ROLE.BEARING_WALL,
        });
      }
    }
    // 2 x 3 flush floor slabs (zero overlap, 0.00 m seams)
    for (const sx of [-4.0, 4.0]) {
      for (const sz of [-4.0, 0.0, 4.0]) {
        addPiece(b, 0, x + sx, sy, z + sz, 4.0, slabT * 0.5, 2.0, 'concrete', 0x9b978e, {
          floor: f, style: 0, tough: 68, root: false, role: ROLE.SLAB,
        });
      }
    }
  }
  return b;
}

export function makeCoredTower(district: string, x: number, z: number, floors = 6, name = 'Twin Tower', extra: any = {}) {
  const b = addBuilding({ name, district, kind: 'building', L: 0, value: floors * 1800000, cx: x, cz: z, alwaysLod0: true, extra: { archetype: 'cored_tower', ...extra } });
  const wallH = 2.75, slabT = 0.45, fh = wallH + slabT;
  for (let f = 0; f < floors; f++) {
    const y0 = f * fh;
    const wy = y0 + wallH * 0.5;
    const sy = y0 + wallH + slabT * 0.5;
    // Central stability core shaft
    addPiece(b, 0, x, wy, z, 2.0, wallH * 0.5, 2.0, 'concrete', 0x8f969e, {
      floor: f, tough: 96, root: f === 0, role: ROLE.CORE, rootTag: 'core', kind: 'core',
    });
    // 6 perimeter structural columns (north pair, south pair, west mid, east mid)
    const cols: [number, number, string][] = [
      [-6.0, -5.5, 'north'], [6.0, -5.5, 'north'],
      [-6.0,  5.5, 'south'], [6.0,  5.5, 'south'],
      [-5.5,  0.0, 'west'],  [5.5,  0.0, 'east'],
    ];
    for (const [dx, dz, tag] of cols) {
      addPiece(b, 0, x + dx, wy, z + dz, 0.85, wallH * 0.5, 0.85, 'steel', 0x626b75, {
        floor: f, tough: 72, root: f === 0, role: ROLE.COLUMN, rootTag: tag, kind: 'column', conductive: true,
      });
    }
    // 5 exact non-overlapping floor slab regions partitioning [-9, 9] x [-9, 9]
    addPiece(b, 0, x, sy, z, 2.0, slabT * 0.5, 2.0, 'concrete', 0xb6bec6, { floor: f, tough: 80, root: false, role: ROLE.SLAB });
    addPiece(b, 0, x, sy, z - 5.5, 9.0, slabT * 0.5, 3.5, 'concrete', 0xadb5bd, { floor: f, tough: 66, root: false, role: ROLE.SLAB });
    addPiece(b, 0, x, sy, z + 5.5, 9.0, slabT * 0.5, 3.5, 'concrete', 0xadb5bd, { floor: f, tough: 66, root: false, role: ROLE.SLAB });
    addPiece(b, 0, x - 5.5, sy, z, 3.5, slabT * 0.5, 2.0, 'concrete', 0xadb5bd, { floor: f, tough: 66, root: false, role: ROLE.SLAB });
    addPiece(b, 0, x + 5.5, sy, z, 3.5, slabT * 0.5, 2.0, 'concrete', 0xadb5bd, { floor: f, tough: 66, root: false, role: ROLE.SLAB });
  }
  // Elevated east cantilever overhang canopy on floor 1 (knock out prop column -> CANTILEVER 1.25 s droop!)
  const canopyBottom = fh + wallH; // 5.95 m
  addPiece(b, 0, x + 12.2, canopyBottom * 0.5, z, 0.35, canopyBottom * 0.5, 0.35, 'steel', 0x4c545e, {
    floor: 0, tough: 38, root: true, role: ROLE.FRAME, rootTag: 'east_prop', kind: 'column',
  });
  addPiece(b, 0, x + 11.25, canopyBottom + slabT * 0.5, z, 2.25, slabT * 0.5, 2.0, 'concrete', 0xd6d1c4, {
    floor: 1, tough: 54, root: false, role: ROLE.SLAB, isCantilever: true,
  });
  return b;
}

export function makeSchoolBuilding(district: string, x: number, z: number, name = 'Meridian School') {
  const b = addBuilding({ name, district, kind: 'building', L: 2, value: 3200000, cx: x, cz: z, alwaysLod0: true, extra: { isSchool: true, archetype: 'school' } });
  const fh = 3.2;
  for (let f = 0; f < 2; f++) {
    addPiece(b, 0, x - 5, f * fh + fh * 0.5, z, 5.0, fh * 0.5, 5.0, 'brick', 0xc97b55, {
      floor: f, style: 2, tough: 58, root: f === 0, role: ROLE.BEARING_WALL, rootTag: 'west',
    });
    addPiece(b, 0, x + 5, f * fh + fh * 0.5, z, 5.0, fh * 0.5, 5.0, 'brick', 0xc97b55, {
      floor: f, style: 2, tough: 58, root: f === 0, role: ROLE.BEARING_WALL, rootTag: 'east',
    });
  }
  addPiece(b, 0, x, 2 * fh + 0.35, z, 10.0, 0.35, 5.0, 'concrete', 0xe2dcd0, {
    floor: 2, tough: 50, root: false, role: ROLE.SLAB,
  });
  return b;
}
