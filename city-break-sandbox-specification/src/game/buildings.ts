// @ts-nocheck
// Parametric building archetypes. All pieces are boxes/cylinders; everything is procedural.
import * as THREE from 'three';
import { MATERIALS, WORLD } from './config';
import { addBuilding, addPiece } from './pieces';
import { genRng } from './core';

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
  const b = addBuilding({ name: 'Cargo Vessel', district, kind: 'ship', L: 0, rigid: true, value: 8000000, cx: x, cz: z, tip: 0.6 });
  const seg = len / 4;
  for (let i = 0; i < 4; i++) addPiece(b, 0, x - len / 2 + (i + 0.5) * seg, 0.5, z, seg / 2, 3, 6, 'steel', i === 3 ? 0x24303c : 0x7a2f2a, { floor: 0, tough: 140 });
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
  for (let i = 0; i < n; i++) addPiece(b, 0, x, -0.2, z0 - (i + 0.5) * 6, 3, 0.25, 3, 'wood', 0x7b5a35, { floor: 0, tough: 30 });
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
  addPiece(b, 0, x - sx, 1.3, z - sz, 0.1, 1.3, 0.1, 'steel', 0x3a6fa0, { tough: 15 });
  addPiece(b, 0, x + sx, 1.3, z + sz, 0.1, 1.3, 0.1, 'steel', 0x3a6fa0, { tough: 15 });
  addPiece(b, 0, x, 2.7, z, rot ? 1 : 1.9, 0.12, rot ? 1.9 : 1, 'steel', 0x3a6fa0, { tough: 15 });
  addPiece(b, 0, x, 0.45, z, rot ? 0.3 : 1.2, 0.2, rot ? 1.2 : 0.3, 'wood', 0x8a6b45, { tough: 8 });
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
