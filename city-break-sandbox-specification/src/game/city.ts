// @ts-nocheck
// PORT MERIDIAN: four structurally different districts, one deterministic generator.
import * as THREE from 'three';
import { DISTRICTS, WORLD } from './config';
import { G, genRng } from './core';
import { finalize, W } from './pieces';
import * as B from './buildings';

const { rg, pick } = B;
const ri = (a, b) => Math.floor(a + genRng() * (b - a + 1));

const CFG: any = {
  downtown:   { period: 100, road: 14 },
  harbour:    { period: 100, road: 14 },
  old:        { period: 75,  road: 10 },
  industrial: { period: 100, road: 14 },
};

export const city: any = {
  roads: [] as any[], ground: null, N: 300, orig: null, tmp: new THREE.Color(),
  districtAt(x: number, z: number) {
    const i = (x < 0 ? 0 : 1) + (z < 0 ? 0 : 2);
    return DISTRICTS[[0, 1, 2, 3][i]];
  },
};

const WAT = WORLD.water;
const inWater = (x: number, z: number) => x > WAT.x0 && z < WAT.z1;
const inBounds = (x: number, z: number, pad = 1) => Math.abs(x) <= WORLD.bounds - pad && Math.abs(z) <= WORLD.bounds - pad;
city.inWater = inWater;

function groundColor(x: number, z: number, out: THREE.Color) {
  const d = city.districtAt(x, z), cfg = CFG[d.id];
  const [x0, z0] = d.rect;
  const rx = ((x - x0) % cfg.period + cfg.period) % cfg.period, rz = ((z - z0) % cfg.period + cfg.period) % cfg.period;
  const dx = Math.min(rx, cfg.period - rx), dz = Math.min(rz, cfg.period - rz);
  const dd = Math.min(dx, dz);
  const n = 0.95 + 0.1 * (Math.sin(x * 0.7) * Math.sin(z * 0.9));
  if (inWater(x, z)) return out.set(0x5a5a48).multiplyScalar(n);
  if (dd < cfg.road / 2) {
    out.set(d.road).multiplyScalar(n);
    const mark = (dx < 0.35 || dz < 0.35) && ((Math.floor(x / 4) + Math.floor(z / 4)) % 2 === 0) && !(dx < cfg.road / 2 && dz < cfg.road / 2 && dx > 0.35 && dz > 0.35);
    if (mark && dd < 0.35) out.set(0x8a8a78);
    return out;
  }
  if (dd < cfg.road / 2 + 2.2) return out.set(d.plaza).multiplyScalar(n * 1.08);
  if (d.id === 'harbour' && z < -197) return out.set(0xaaa593).multiplyScalar(n);
  return out.set(d.ground).multiplyScalar(n);
}

function buildGround(scene: THREE.Scene) {
  const N = city.N, S = WORLD.size, step = S / N;
  const pos = new Float32Array((N + 1) * (N + 1) * 3), col = new Float32Array((N + 1) * (N + 1) * 3);
  const c = new THREE.Color();
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = (j * (N + 1) + i) * 3, x = -S / 2 + i * step, z = -S / 2 + j * step;
    pos[k] = x; pos[k + 1] = inWater(x - 0.01, z + 0.01) || (x > WAT.x0 && z <= WAT.z1 - 1.9) ? WAT.floor : 0; pos[k + 2] = z;
    groundColor(x + 0.01, z + 0.01, c);
    col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
  }
  const idx = new Uint32Array(N * N * 6);
  let t = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1;
    idx[t++] = a; idx[t++] = d; idx[t++] = b; idx[t++] = b; idx[t++] = d; idx[t++] = e;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
  m.receiveShadow = true;
  scene.add(m);
  city.ground = m; city.orig = { pos: pos.slice(), col: col.slice() };
  // water
  const w = WAT, wm = new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x1f6a9a, roughness: 0.25, metalness: 0.15, transparent: true, opacity: 0.88 }));
  wm.rotation.x = -Math.PI / 2; wm.position.set((w.x0 + w.x1) / 2, w.level, (w.z0 + w.z1) / 2);
  wm.receiveShadow = true; scene.add(wm); city.water = wm;
}

// crater: lower vertices, raise a rim, darken. Only updates normals inside the affected patch.
city.crater = (x: number, z: number, r: number, depth: number) => {
  const g = city.ground.geometry, pos = g.attributes.position.array, col = g.attributes.color.array;
  const norm = g.attributes.normal.array;
  const N = city.N, S = WORLD.size, step = S / N, R = r * 1.5, row = N + 1;
  const i0 = Math.max(0, Math.floor((x - R + S / 2) / step)), i1 = Math.min(N, Math.ceil((x + R + S / 2) / step));
  const j0 = Math.max(0, Math.floor((z - R + S / 2) / step)), j1 = Math.min(N, Math.ceil((z + R + S / 2) / step));
  let touched = false;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = (j * row + i) * 3, px = pos[k], pz = pos[k + 2];
    if (inWater(px, pz) || (px > WAT.x0 && pz <= WAT.z1 - 1.9)) continue;
    const d = Math.hypot(px - x, pz - z);
    if (d > R) continue;
    touched = true;
    const t = d / r;
    const dy = t < 1 ? -depth * (1 - t * t) : depth * 0.22 * (1 - (t - 1) / 0.5);
    pos[k + 1] = Math.max(-depth * 1.2, pos[k + 1] + dy * (t < 1 ? 0.8 : 1));
    const s = t < 1.1 ? 0.35 : 0.7 + 0.3 * Math.min(1, (t - 1.1) / 0.4);
    col[k] *= s; col[k + 1] *= s; col[k + 2] *= s;
  }
  if (!touched) return;
  const ni0 = Math.max(0, i0 - 1), ni1 = Math.min(N, i1 + 1);
  const nj0 = Math.max(0, j0 - 1), nj1 = Math.min(N, j1 + 1);
  const twoStep = step * 2;
  for (let j = nj0; j <= nj1; j++) for (let i = ni0; i <= ni1; i++) {
    const il = Math.max(0, i - 1), ir = Math.min(N, i + 1);
    const jd = Math.max(0, j - 1), ju = Math.min(N, j + 1);
    const hl = pos[(j * row + il) * 3 + 1], hr = pos[(j * row + ir) * 3 + 1];
    const hd = pos[(jd * row + i) * 3 + 1], hu = pos[(ju * row + i) * 3 + 1];
    const nx = hl - hr, ny = twoStep, nz = hd - hu;
    const inv = 1 / Math.hypot(nx, ny, nz);
    const k = (j * row + i) * 3;
    norm[k] = nx * inv; norm[k + 1] = ny * inv; norm[k + 2] = nz * inv;
  }
  g.attributes.position.needsUpdate = true;
  g.attributes.color.needsUpdate = true;
  g.attributes.normal.needsUpdate = true;
};
city.resetGround = () => {
  const g = city.ground.geometry;
  g.attributes.position.array.set(city.orig.pos); g.attributes.color.array.set(city.orig.col);
  g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.computeVertexNormals();
};

function roadsFor(d: any) {
  const cfg = CFG[d.id], [x0, z0, x1, z1] = d.rect;
  const n = Math.round((x1 - x0) / cfg.period);
  for (let k = 0; k < n; k++) {
    const zc = z0 + k * cfg.period, xc = x0 + k * cfg.period;
    if (!(d.id === 'harbour' && zc < -200)) city.roads.push({ axis: 'x', c: zc, a: x0, b: x1, w: cfg.road, district: d.id, id: city.roads.length });
    const za = d.id === 'harbour' && xc >= WAT.x0 ? -200 : z0;
    city.roads.push({ axis: 'z', c: xc, a: za, b: z1, w: cfg.road, district: d.id, id: city.roads.length });
  }
}

function furniture(d: any) {
  const cfg = CFG[d.id], [x0, z0, x1, z1] = d.rect, n = Math.round((x1 - x0) / cfg.period);
  const off = cfg.road / 2 + 1.2;
  const lampStep = d.id === 'industrial' ? 60 : 36;
  for (const r of city.roads) {
    if (r.district !== d.id) continue;
    for (let t = r.a + 18 + (r.id % 3) * 7; t < r.b - 10; t += lampStep) {
      for (const side of [-1, 1]) {
        const x = r.axis === 'x' ? t : r.c + side * off, z = r.axis === 'x' ? r.c + side * off : t;
        if (inWater(x, z) || !inBounds(x, z, 1.5)) continue;
        if (side > 0 || d.id === 'downtown') B.makeLamp(d.id, x, z);
        else if (d.id !== 'industrial' && genRng() < 0.7) B.makeTree(d.id, x, z, rg(0.8, 1.2));
      }
    }
  }
  // traffic lights + bus stops + billboards at intersections
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = x0 + i * cfg.period, z = z0 + j * cfg.period;
    if (inWater(x, z) || (d.id === 'harbour' && z < -200)) continue;
    if (inBounds(x + off + 1.5, z - off - 1.5, 1.5) && !inWater(x + off + 1.5, z - off - 1.5)) B.makeTrafficLight(d.id, x + off + 1.5, z - off - 1.5);
    if (inBounds(x - off - 1.5, z + off + 1.5, 1.5) && !inWater(x - off - 1.5, z + off + 1.5)) B.makeTrafficLight(d.id, x - off - 1.5, z + off + 1.5);
    const bsx = x + cfg.period * 0.5, bsz = z + off + 0.6;
    if (genRng() < 0.6 && inBounds(bsx, bsz, 2) && !inWater(bsx, bsz)) B.makeBusStop(d.id, bsx, bsz, false);
    const bbx = x + cfg.period * 0.3, bbz = z - off - 4;
    if (d.id !== 'old' && genRng() < 0.5 && inBounds(bbx, bbz, 5) && !inWater(bbx, bbz)) B.makeBillboard(d.id, bbx, bbz, false);
  }
}

function lotLoop(d: any, lots: number, setback: number, fn: (cx, cz, w, h, bi, bj, li, lj) => void) {
  const cfg = CFG[d.id], [x0, z0, x1, z1] = d.rect, n = Math.round((x1 - x0) / cfg.period);
  const Bk = cfg.period - cfg.road, ls = Bk / lots;
  for (let bi = 0; bi < n; bi++) for (let bj = 0; bj < n; bj++) {
    const bx = x0 + bi * cfg.period + cfg.road / 2, bz = z0 + bj * cfg.period + cfg.road / 2;
    for (let li = 0; li < lots; li++) for (let lj = 0; lj < lots; lj++) {
      const cx = bx + (li + 0.5) * ls, cz = bz + (lj + 0.5) * ls;
      if (inWater(cx, cz) || (d.id === 'harbour' && cz < -205)) continue;
      fn(cx, cz, ls - setback * 2, ls - setback * 2, bi, bj, li, lj);
    }
  }
}

function genDowntown(d: any) {
  B.landmarkSpire(-150, -150);
  lotLoop(d, 2, 4.5, (cx, cz, w, h, bi, bj) => {
    if (bi === 1 && bj === 1) { for (let k = 0; k < 3; k++) B.makeTree(d.id, cx + rg(-8, 8), cz + rg(-8, 8)); return; }
    const r = genRng();
    if (r < 0.36) {
      const glass = genRng() < 0.7;
      const s = rg(12, 18);
      B.makeBlock({ district: d.id, x: cx + rg(-2, 2), z: cz + rg(-2, 2), w: s, d: s * rg(0.8, 1), floors: glass ? ri(8, 15) : ri(6, 11), mat: glass ? 'glass' : 'concrete', chunk: glass ? 6 : 6 });
    } else if (r < 0.52) {
      B.makeBlock({ district: d.id, x: cx, z: cz, w: rg(20, 28), d: rg(18, 26), floors: ri(3, 5), mat: 'concrete', chunk: 7.5 });
    } else if (r < 0.75) {
      for (let k = 0; k < 4; k++) B.makeTree(d.id, cx + rg(-w / 2, w / 2), cz + rg(-h / 2, h / 2), rg(0.9, 1.3));
    }
  });
}

function genHarbour(d: any) {
  B.landmarkLighthouse(282, -207);
  lotLoop(d, 1, 6, (cx, cz) => {
    const r = genRng();
    if (r < 0.5) {
      // two long warehouses with wide roofs
      for (let k = 0; k < 2; k++) {
        const wz = cz + (k - 0.5) * 36;
        B.makeBlock({ district: d.id, x: cx, z: wz, w: rg(48, 62), d: 16, floors: ri(1, 2), fh: 6, mat: pick(['steel', 'concrete']), chunk: 8, L: 4, color: pick([0x6f8ca6, 0x8a9aa6, 0x9aa7a0, 0xa68a6f]), style: 0, name: 'Warehouse' });
      }
    } else {
      // 12 m containers (hz=6) spaced 13 m apart with a 6 m aisle between the two blocks
      B.makeContainers(d.id, cx - 28, cz - 28, 18, 3, false);
      B.makeContainers(d.id, cx - 28, cz + 16, 18, 2, false);
    }
  });
  for (const x of [60, 150, 240]) B.makeCrane('harbour', x, -211);
  B.makeShip('harbour', 105, -250, 56);
  B.makeShip('harbour', 215, -246, 48);
  for (const x of [40, 130, 185, 270]) B.makePier('harbour', x, -216, 30);
}

function genOld(d: any) {
  // Centered in the reserved Old Quarter market square (block bi=1, bj=1, lot li=1, lj=1)
  B.landmarkClock(-187.5, 112.5);
  lotLoop(d, 3, 1.6, (cx, cz, w, h, bi, bj, li, lj) => {
    if (bi === 1 && bj === 1 && li === 1 && lj === 1) return; // market square
    if (bi === 1 && bj === 1) {
      if (genRng() < 0.6) B.makeStall(d.id, cx + rg(-2, 2), cz + rg(-2, 2));
      return; // leave room around the 28x20 m clock tower footprint
    }
    if (genRng() < 0.42) { if (genRng() < 0.4) B.makeTree(d.id, cx, cz); return; }
    const brick = genRng() < 0.8;
    B.makeBlock({ district: d.id, x: cx + rg(-0.8, 0.8), z: cz + rg(-0.8, 0.8), w: Math.max(7, Math.min(w, rg(9, 13))), d: Math.max(7, Math.min(h, rg(9, 13))), floors: ri(2, 3), mat: brick ? 'brick' : 'concrete', chunk: 5.2, wall: 0.7, name: 'Old Quarter House' });
  });
}

function genIndustrial(d: any) {
  B.landmarkCooling(250, 250);
  lotLoop(d, 1, 6, (cx, cz, w, h, bi, bj) => {
    if (bi === 2 && bj === 2) { B.makeChimney(d.id, cx - 26, cz - 26, 36); return; }
    const r = genRng();
    if (r < 0.28) {
      B.makeFrame({ district: d.id, x: cx - 10, z: cz - 6, w: 32, d: 24, floors: 3 });
      B.makeTank(d.id, cx + 26, cz + 22, 7, 9); B.makeTank(d.id, cx + 26, cz - 12, 6, 7);
      B.makeChimney(d.id, cx - 34, cz + 28, 30 + ri(0, 3) * 6);
    } else if (r < 0.52) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) B.makeSilo(d.id, cx - 18 + i * 14, cz - 24 + j * 14, 5.5);
      B.makePipeRack(d.id, cx, cz + 22, 48, 'x');
      B.makeTank(d.id, cx + 30, cz - 22, 7.5, 8);
    } else if (r < 0.78) {
      B.makeBlock({ district: d.id, x: cx, z: cz - 10, w: 44, d: 26, floors: 2, fh: 6, mat: 'steel', chunk: 8, L: 3, color: 0x8b8f87, style: 0, name: 'Factory Hall' });
      B.makeChimney(d.id, cx + 34, cz + 20, 42); B.makeChimney(d.id, cx + 26, cz + 24, 30);
      B.makePipeRack(d.id, cx - 10, cz + 24, 30, 'x');
    } else {
      B.makeFrame({ district: d.id, x: cx, z: cz, w: 24, d: 16, floors: 4, fh: 5.5 });
      B.makePipeRack(d.id, cx + 30, cz, 40, 'z');
      B.makeTank(d.id, cx - 30, cz + 20, 7, 8); B.makeTank(d.id, cx - 30, cz - 10, 7, 8);
    }
  });
}

export function buildCity(scene: THREE.Scene) {
  buildGround(scene);
  for (const d of DISTRICTS) roadsFor(d);
  const gens: any = { downtown: genDowntown, harbour: genHarbour, old: genOld, industrial: genIndustrial };
  for (const d of DISTRICTS) { gens[d.id](d); furniture(d); }
  finalize();
  return W;
}
