// @ts-nocheck
// PORT MERIDIAN v3.0: 1800 x 1800 m (3.24 km², 9.0x baseline), 8 districts,
// navigable river w/ 7 destructible bridges, The Grand Spire (hollowable w/ indestructible core),
// footprint-cleared placement (0 overlaps), regular-UV PBR ground, and dynamic road graph.
import * as THREE from 'three';
import { DISTRICTS, WORLD, SCALE_TABLE } from './config';
import { G, genRng, clamp, bus } from './core';
import { finalize, W } from './pieces';
import { mesoDecals } from './shaderAtlas';
import { getTexturePack } from './textures';
import * as B from './buildings';

const { rg, pick } = B;
const ri = (a: number, b: number) => Math.floor(a + genRng() * (b - a + 1));

const CFG: any = {
  downtown:    { period: 100, road: 14 },
  harbour:     { period: 120, road: 14 },
  old:         { period: 75,  road: 10 },
  industrial:  { period: 150, road: 14 },
  residential: { period: 120, road: 12 },
  airport:     { period: 300, road: 16 },
  spire:       { period: 150, road: 16 },
  riverford:   { period: 120, road: 14 },
};

const WAT = WORLD.water;
const RIV = WORLD.river;
const inHarbour = (x: number, z: number) => x > WAT.x0 && z < WAT.z1;
const inRiver   = (x: number, z: number) => z > RIV.z0 && z < RIV.z1;
const inWater   = (x: number, z: number) => inHarbour(x, z) || inRiver(x, z);
const inBounds  = (x: number, z: number, pad = 2) => Math.abs(x) <= WORLD.bounds - pad && Math.abs(z) <= WORLD.bounds - pad;

// ---- 2D spatial footprint registry to guarantee ZERO inter-building overlaps (D3) ----
const FCELL = 24;
const footprints = new Map<string, number[][]>();
function clearFootprints() { footprints.clear(); }
function overlapsFootprint(x: number, z: number, hx: number, hz: number, pad = 0.25): boolean {
  const x0 = x - hx - pad, x1 = x + hx + pad, z0 = z - hz - pad, z1 = z + hz + pad;
  const gx0 = Math.floor(x0 / FCELL), gx1 = Math.floor(x1 / FCELL);
  const gz0 = Math.floor(z0 / FCELL), gz1 = Math.floor(z1 / FCELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const arr = footprints.get(gx + ',' + gz);
    if (!arr) continue;
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i];
      if (x0 < f[1] && x1 > f[0] && z0 < f[3] && z1 > f[2]) return true;
    }
  }
  return false;
}
function claimFootprint(x: number, z: number, hx: number, hz: number, pad = 0.25): boolean {
  if (overlapsFootprint(x, z, hx, hz, pad)) return false;
  const x0 = x - hx, x1 = x + hx, z0 = z - hz, z1 = z + hz;
  const box = [x0, x1, z0, z1];
  const gx0 = Math.floor(x0 / FCELL), gx1 = Math.floor(x1 / FCELL);
  const gz0 = Math.floor(z0 / FCELL), gz1 = Math.floor(z1 / FCELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const k = gx + ',' + gz;
    let arr = footprints.get(k);
    if (!arr) { arr = []; footprints.set(k, arr); }
    arr.push(box);
  }
  return true;
}
function recordBuildingFootprint(b: any) {
  if (!b || !Number.isFinite(b.minX)) return;
  const box = [b.minX, b.maxX, b.minZ, b.maxZ];
  const gx0 = Math.floor(box[0] / FCELL), gx1 = Math.floor(box[1] / FCELL);
  const gz0 = Math.floor(box[2] / FCELL), gz1 = Math.floor(box[3] / FCELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const k = gx + ',' + gz;
    let arr = footprints.get(k);
    if (!arr) { arr = []; footprints.set(k, arr); }
    arr.push(box);
  }
}

export const city: any = {
  roads: [] as any[],
  bridges: [] as any[],
  graph: { nodes: [] as any[], edges: [] as any[], adj: new Map<number, any[]>() },
  ground: null,
  water: null,
  riverWater: null,
  refCube: null,
  N: 300,
  orig: null,
  tmp: new THREE.Color(),
  areaM2: WORLD.size * WORLD.size,
  inWater,
  inHarbour,
  inRiver,
  districtAt(x: number, z: number) {
    const cx = clamp(x, -WORLD.bounds, WORLD.bounds - 0.001);
    const cz = clamp(z, -WORLD.bounds, WORLD.bounds - 0.001);
    if (cz >= 300) return DISTRICTS[7]; // riverford
    if (cz < -300) {
      if (cx < -300) return DISTRICTS[5]; // airport
      if (cx < 300) return DISTRICTS[6];  // spire
      return DISTRICTS[1];                // harbour
    }
    if (cx < -300) return DISTRICTS[4]; // residential
    if (cz < 0) return cx < 300 ? DISTRICTS[0] : DISTRICTS[1]; // downtown | harbour
    return cx < 0 ? DISTRICTS[2] : DISTRICTS[3]; // old | industrial
  },
  groundY(x: number, z: number): number {
    if (inWater(x, z)) return WAT.floor;
    if (!city.ground) return 0;
    const g = city.ground.geometry, pos = g.attributes.position.array;
    const N = city.N, S = WORLD.size, step = S / N;
    const fx = clamp((x + S / 2) / step, 0, N - 0.0001);
    const fz = clamp((z + S / 2) / step, 0, N - 0.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const row = N + 1;
    const y00 = pos[(iz * row + ix) * 3 + 1];
    const y10 = pos[(iz * row + ix + 1) * 3 + 1];
    const y01 = pos[((iz + 1) * row + ix) * 3 + 1];
    const y11 = pos[((iz + 1) * row + ix + 1) * 3 + 1];
    // Avoid interpolating down into the sheer vertical quay wall on dry land right beside water
    if (Math.min(y00, y10, y01, y11) < -3.0 && !inWater(x, z)) return 0;
    return (y00 * (1 - tx) + y10 * tx) * (1 - tz) + (y01 * (1 - tx) + y11 * tx) * tz;
  },
  isBridgePassable(bridgeId: number): boolean {
    const b = city.bridges[bridgeId];
    return !b || (b.intact && B.isBridgeIntact(b));
  },
  onBridge(x: number, z: number): any {
    if (!inRiver(x, z)) return null;
    for (const b of city.bridges) {
      if (Math.abs(x - b.x) <= 7.8) return b;
    }
    return null;
  },
  findRoute(fromId: number, toId: number): number[] | null {
    const { nodes, adj } = city.graph;
    if (fromId === toId) return [fromId];
    if (!nodes[fromId] || !nodes[toId]) return null;
    const n = nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const visited = new Uint8Array(n);
    dist[fromId] = 0;
    for (let iter = 0; iter < n; iter++) {
      let u = -1, best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!visited[i] && dist[i] < best) { best = dist[i]; u = i; }
      }
      if (u === -1 || u === toId) break;
      visited[u] = 1;
      const list = adj.get(u);
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.bridgeId >= 0 && !city.isBridgePassable(e.bridgeId)) continue;
        const v = e.to;
        const nd = best + e.len;
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; }
      }
    }
    if (prev[toId] === -1) return null;
    const path: number[] = [];
    for (let cur = toId; cur !== -1; cur = prev[cur]) path.push(cur);
    path.reverse();
    return path;
  },
  nearestGraphNode(x: number, z: number): number {
    const nodes = city.graph.nodes;
    let best = 0, bd = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const dx = nodes[i].x - x, dz = nodes[i].z - z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  },
};

function groundColor(x: number, z: number, out: THREE.Color) {
  const n = 0.96 + 0.08 * (Math.sin(x * 0.25) * Math.sin(z * 0.31));
  if (inWater(x, z)) return out.set(0x465249).multiplyScalar(n);

  // Airport twin runways (east-west at z = -740 and z = -540)
  if (x >= -860 && x <= -340 && z >= -860 && z <= -340) {
    const rw1 = Math.abs(z + 740), rw2 = Math.abs(z + 540);
    if (rw1 < 22 || rw2 < 22) {
      out.set(0x23272c).multiplyScalar(n);
      const center = Math.min(rw1, rw2);
      if (center < 1.2 && Math.floor(x / 18) % 2 === 0) out.set(0xe4e6e0);
      if ((Math.abs(x + 840) < 12 || Math.abs(x + 360) < 12) && Math.floor(center / 3) % 2 === 0) out.set(0xd8dcd6);
      return out;
    }
    // Taxiway connector
    if (Math.abs(x + 600) < 10 && z > -740 && z < -420) return out.set(0x30343a).multiplyScalar(n);
  }

  // Grand Spire civic plaza ring
  if (Math.abs(x) < 95 && Math.abs(z + 600) < 95) {
    const dist = Math.hypot(x, z + 600);
    if (dist < 62) return out.set(dist < 30 ? 0xc2c7ce : 0xa5adb8).multiplyScalar(n);
  }

  // Riverfront stone embankment walks
  if ((z >= RIV.z0 - 12 && z <= RIV.z0) || (z >= RIV.z1 && z <= RIV.z1 + 12)) {
    for (const bx of WORLD.bridgesX) {
      if (Math.abs(x - bx) < 8) return out.set(0x2e3238).multiplyScalar(n);
    }
    return out.set(0x9b9e96).multiplyScalar(n);
  }

  // Bridge arterial approaches in Riverford
  if (z >= 300) {
    for (const bx of WORLD.bridgesX) {
      if (Math.abs(x - bx) < 7) {
        out.set(0x2d3238).multiplyScalar(n);
        if (Math.abs(x - bx) < 0.6 && Math.floor(z / 6) % 2 === 0) out.set(0x9a9986);
        return out;
      }
    }
  }

  const d = city.districtAt(x, z), cfg = CFG[d.id];
  const [x0, z0] = d.rect;
  const rx = ((x - x0) % cfg.period + cfg.period) % cfg.period;
  const rz = ((z - z0) % cfg.period + cfg.period) % cfg.period;
  const dx = Math.min(rx, cfg.period - rx), dz = Math.min(rz, cfg.period - rz);
  const dd = Math.min(dx, dz);
  if (dd < cfg.road / 2) {
    out.set(d.road).multiplyScalar(n);
    const mark = (dx < 0.7 || dz < 0.7) && ((Math.floor(x / 6) + Math.floor(z / 6)) % 2 === 0);
    if (mark && dd < 0.7 && !(dx < cfg.road / 2 && dz < cfg.road / 2 && dx > 0.7 && dz > 0.7)) out.set(0x949482);
    return out;
  }
  if (dd < cfg.road / 2 + 2.6) return out.set(d.plaza).multiplyScalar(n * 1.06);
  if (d.id === 'harbour' && z < WAT.z1 + 22 && x > WAT.x0 - 8) return out.set(0xaca796).multiplyScalar(n);
  return out.set(d.ground).multiplyScalar(n);
}

function buildGround(scene: THREE.Scene) {
  const N = city.N, S = WORLD.size, step = S / N;
  const count = (N + 1) * (N + 1);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const uv  = new Float32Array(count * 2);
  const c = new THREE.Color();
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const v = j * (N + 1) + i;
    const k = v * 3, x = -S / 2 + i * step, z = -S / 2 + j * step;
    const isWet = inHarbour(x, z) || inRiver(x, z);
    pos[k] = x; pos[k + 1] = isWet ? WAT.floor : 0; pos[k + 2] = z;
    uv[v * 2] = i / N; uv[v * 2 + 1] = j / N;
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
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();

  // Regular UV PBR maps on ground (not triplanar — Section 5.4) + v6.5 FieldAtlas wetness/heat & F3-F10 debug routing
  const pack = getTexturePack();
  const gMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: pack.groundAlbedo,
    normalMap: pack.groundNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: pack.groundRough,
    roughness: 0.92,
    metalness: 0.02,
  });
  gMat.onBeforeCompile = (shader: any) => {
    shader.uniforms.uFieldTex = W.uniforms.uFieldTex;
    shader.uniforms.uHeatBounds = W.uniforms.uHeatBounds;
    shader.uniforms.uDebugView = W.uniforms.uDebugView;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uFieldTex;
uniform vec4 uHeatBounds;
uniform float uDebugView;
varying vec3 vGroundWp;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float gFetches = 3.0;
float gHeat = 0.0;
float gWet = 0.0;
if (uHeatBounds.z > 1.0) {
  vec2 guv = (vGroundWp.xz - uHeatBounds.xy) / uHeatBounds.zw;
  if (guv.x > 0.0 && guv.x < 1.0 && guv.y > 0.0 && guv.y < 1.0) {
    vec4 gf = texture2D(uFieldTex, guv);
    gFetches += 1.0;
    gHeat = gf.r;
    gWet = gf.a;
    diffuseColor.rgb *= mix(1.0, 0.76, gWet * 0.75);
  }
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * mix(1.0, 0.48, gWet), 0.14, 0.98);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += min(vec3(0.18), vec3(1.0, 0.36, 0.06) * gHeat * 0.22);`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
if (uDebugView > 0.5) {
  int dv = int(floor(uDebugView + 0.5));
  if (dv == 1) gl_FragColor.rgb = vec3(0.12, 0.14, 0.16);
  else if (dv == 2) gl_FragColor.rgb = vec3(1.0);
  else if (dv == 3) gl_FragColor.rgb = vec3(0.08, 0.14, 0.38);
  else if (dv == 4) gl_FragColor.rgb = vec3(0.06, 0.05, 0.05);
  else if (dv == 5) gl_FragColor.rgb = diffuseColor.rgb;
  else if (dv == 6) gl_FragColor.rgb = gFetches <= 4.5 ? vec3(0.15, 0.85, 0.28) : vec3(0.95, 0.72, 0.12);
  else if (dv == 7) gl_FragColor.rgb = vec3(max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)) * 0.65 + 0.02);
  else if (dv == 8) gl_FragColor.rgb = vec3(0.08, 0.16, 0.34);
}`);
  };
  gMat.customProgramCacheKey = () => 'citybreak-v65-ground';
  const m = new THREE.Mesh(g, gMat);
  m.name = 'ground';
  m.userData.skipWinding = true; // open heightfield terrain
  m.receiveShadow = true;
  scene.add(m);
  city.ground = m;
  city.orig = { pos: pos.slice(), col: col.slice() };

  // Water material (shared by Harbour bay & Riverford channel)
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1a5f88, roughness: 0.16, metalness: 0.25, transparent: true, opacity: 0.88,
  });
  const wm = new THREE.Mesh(new THREE.PlaneGeometry(WAT.x1 - WAT.x0, WAT.z1 - WAT.z0, 1, 1), waterMat);
  wm.name = 'harbour_water';
  wm.rotation.x = -Math.PI / 2;
  wm.position.set((WAT.x0 + WAT.x1) / 2, WAT.level, (WAT.z0 + WAT.z1) / 2);
  wm.receiveShadow = true;
  scene.add(wm);
  city.water = wm;

  const rm = new THREE.Mesh(new THREE.PlaneGeometry(RIV.x1 - RIV.x0, RIV.z1 - RIV.z0, 1, 1), waterMat);
  rm.name = 'river_water';
  rm.rotation.x = -Math.PI / 2;
  rm.position.set((RIV.x0 + RIV.x1) / 2, RIV.level, (RIV.z0 + RIV.z1) / 2);
  rm.receiveShadow = true;
  scene.add(rm);
  city.riverWater = rm;

  // Toggleable 1.8 m human-scale reference cube at origin plaza (F3 — Section 4.1)
  const refGeo = new THREE.BoxGeometry(SCALE_TABLE.humanW, SCALE_TABLE.humanH, SCALE_TABLE.humanW);
  const refMat = new THREE.MeshStandardMaterial({ color: 0xff44cc, roughness: 0.4, metalness: 0.1 });
  const ref = new THREE.Mesh(refGeo, refMat);
  ref.name = 'human_scale_ref_1_8m';
  ref.position.set(12, SCALE_TABLE.humanH * 0.5, 12);
  ref.visible = false;
  ref.userData.isHumanRef = true;
  scene.add(ref);
  city.refCube = ref;
}

city.setWaterWetness = (rain: number) => {
  if (city.ground?.material) {
    city.ground.material.roughness = 0.92 - rain * 0.48;
  }
};

// Crater: lower vertices, raise a rim, darken. Skips harbour & river + quay margins.
city.crater = (x: number, z: number, r: number, depth: number) => {
  const g = city.ground.geometry, pos = g.attributes.position.array, col = g.attributes.color.array;
  const norm = g.attributes.normal.array;
  const N = city.N, S = WORLD.size, step = S / N, R = r * 1.5, row = N + 1;
  const i0 = Math.max(0, Math.floor((x - R + S / 2) / step)), i1 = Math.min(N, Math.ceil((x + R + S / 2) / step));
  const j0 = Math.max(0, Math.floor((z - R + S / 2) / step)), j1 = Math.min(N, Math.ceil((z + R + S / 2) / step));
  let touched = false;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const k = (j * row + i) * 3, vx = pos[k], vz = pos[k + 2];
    if (inHarbour(vx, vz) || (vx > WAT.x0 - 8 && vz < WAT.z1 + 8)) continue;
    if (vz > RIV.z0 - 10 && vz < RIV.z1 + 10) continue;
    const d = Math.hypot(vx - x, vz - z);
    if (d > R) continue;
    if (d < r) {
      const f = 1 - d / r;
      pos[k + 1] = Math.max(-5, Math.min(pos[k + 1], -depth * f * f));
      const dk = 0.25 + 0.75 * (1 - f * 0.75);
      col[k] *= dk; col[k + 1] *= dk; col[k + 2] *= dk;
    } else {
      const f = Math.sin(((d - r) / (R - r)) * Math.PI);
      pos[k + 1] += depth * 0.16 * f;
    }
    touched = true;
  }
  if (!touched) return;
  const ni0 = Math.max(1, i0 - 1), ni1 = Math.min(N - 1, i1 + 1);
  const nj0 = Math.max(1, j0 - 1), nj1 = Math.min(N - 1, j1 + 1);
  for (let j = nj0; j <= nj1; j++) for (let i = ni0; i <= ni1; i++) {
    const k = (j * row + i) * 3;
    const dx = pos[k + 4] - pos[k - 2];
    const dz = pos[k + row * 3 + 1] - pos[k - row * 3 + 1];
    let nx = -dx, ny = 2 * step, nz = -dz;
    const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    norm[k] = nx * inv; norm[k + 1] = ny * inv; norm[k + 2] = nz * inv;
  }
  g.attributes.position.needsUpdate = true;
  g.attributes.color.needsUpdate = true;
  g.attributes.normal.needsUpdate = true;
};

city.resetGround = () => {
  const g = city.ground.geometry;
  g.attributes.position.array.set(city.orig.pos);
  g.attributes.color.array.set(city.orig.col);
  g.computeVertexNormals();
  g.attributes.position.needsUpdate = true;
  g.attributes.color.needsUpdate = true;
};

function pushRoad(axis: 'x' | 'z', pos: number, a: number, b: number, district: string, width: number, bridgeId = -1) {
  if (b - a < 24) return;
  city.roads.push({ axis, c: pos, pos, a, b, district, w: width, width, bridgeId });
}

function roadsFor(d: any) {
  const cfg = CFG[d.id], [x0, z0, x1, z1] = d.rect;
  for (let z = z0 + cfg.period; z < z1; z += cfg.period) {
    if (d.id === 'airport' && (Math.abs(z + 740) < 40 || Math.abs(z + 540) < 40)) continue;
    if (z >= RIV.z0 - 8 && z <= RIV.z1 + 8) continue;
    let ra = x0 + 12, rb = x1 - 12;
    if (d.id === 'harbour' && z <= WAT.z1 + 8) continue;
    pushRoad('x', z, ra, rb, d.id, cfg.road);
  }
  for (let x = x0 + cfg.period; x < x1; x += cfg.period) {
    if (d.id === 'airport') continue;
    if (d.id === 'riverford') {
      pushRoad('z', x, z0 + 8, RIV.z0 - 12, d.id, cfg.road);
      pushRoad('z', x, RIV.z1 + 12, z1 - 12, d.id, cfg.road);
      continue;
    }
    let ra = z0 + 12, rb = z1 - 12;
    if (d.id === 'harbour' && x >= WAT.x0 - 8) ra = Math.max(ra, WAT.z1 + 16);
    pushRoad('z', x, ra, rb, d.id, cfg.road);
  }
}

// Build connected arterial road graph including all 7 Riverford bridge edges!
function buildRoadGraph() {
  const nodes: any[] = [];
  const edges: any[] = [];
  const adj = new Map<number, any[]>();
  const addNode = (x: number, z: number, tag = '') => {
    const id = nodes.length;
    nodes.push({ id, x, z, tag });
    adj.set(id, []);
    return id;
  };
  const addEdge = (a: number, b: number, bridgeId = -1) => {
    const na = nodes[a], nb = nodes[b];
    const len = Math.hypot(nb.x - na.x, nb.z - na.z);
    const e1 = { from: a, to: b, len, bridgeId };
    const e2 = { from: b, to: a, len, bridgeId };
    edges.push({ a, b, len, bridgeId });
    adj.get(a).push(e1);
    adj.get(b).push(e2);
  };

  const xs = WORLD.bridgesX; // [-720, -480, -240, 0, 240, 480, 720]
  // 4 horizontal arterial bands: far north (-240), mid-city (120), north riverbank (348), south riverbank (472), far south (720)
  const zs = [-240, 120, 348, 472, 720];
  const gridIds: number[][] = [];
  for (let r = 0; r < zs.length; r++) {
    gridIds[r] = [];
    for (let c = 0; c < xs.length; c++) {
      const x = xs[c], z = zs[r];
      if (inHarbour(x, z)) { gridIds[r][c] = -1; continue; }
      const tag = r === 2 ? `north_b${c}` : r === 3 ? `south_b${c}` : 'arterial';
      gridIds[r][c] = addNode(x, z, tag);
    }
  }
  for (let r = 0; r < zs.length; r++) {
    for (let c = 0; c < xs.length; c++) {
      const id = gridIds[r][c];
      if (id < 0) continue;
      if (c + 1 < xs.length && gridIds[r][c + 1] >= 0) addEdge(id, gridIds[r][c + 1], -1);
      if (r + 1 < zs.length && gridIds[r + 1][c] >= 0) {
        const isBridge = (r === 2); // 348 -> 472 crosses the river via bridge c!
        addEdge(id, gridIds[r + 1][c], isBridge ? c : -1);
      }
    }
  }
  // Extra northern Spire loop nodes
  const spW = addNode(-240, -450, 'spire'), spE = addNode(240, -450, 'spire');
  const spNW = addNode(-240, -760, 'spire'), spNE = addNode(240, -760, 'spire');
  addEdge(gridIds[0][2], spW); addEdge(gridIds[0][4], spE);
  addEdge(spW, spE); addEdge(spW, spNW); addEdge(spE, spNE); addEdge(spNW, spNE);

  city.graph = { nodes, edges, adj, northNodes: gridIds[2], southNodes: gridIds[3] };
}

function safePlace(x: number, z: number, hx: number, hz: number, fn: () => any) {
  if (!inBounds(x, z, Math.max(hx, hz) + 4)) return null;
  if (inWater(x - hx, z - hz) || inWater(x + hx, z + hz) || inWater(x - hx, z + hz) || inWater(x + hx, z - hz)) return null;
  if (!claimFootprint(x, z, hx, hz, 0.35)) return null;
  return fn();
}

function lotLoop(d: any, subs: number, margin: number, fn: any) {
  const cfg = CFG[d.id], [x0, z0, x1, z1] = d.rect, P = cfg.period, rw = cfg.road / 2 + 2.8;
  const nx = Math.round((x1 - x0) / P), nz = Math.round((z1 - z0) / P);
  for (let bi = 0; bi < nx; bi++) for (let bj = 0; bj < nz; bj++) {
    const bx0 = x0 + bi * P + rw, bx1 = x0 + (bi + 1) * P - rw;
    const bz0 = z0 + bj * P + rw, bz1 = z0 + (bj + 1) * P - rw;
    if (bx1 <= bx0 + 4 || bz1 <= bz0 + 4) continue;
    const lw = (bx1 - bx0) / subs, lh = (bz1 - bz0) / subs;
    for (let li = 0; li < subs; li++) for (let lj = 0; lj < subs; lj++) {
      const cx = bx0 + (li + 0.5) * lw, cz = bz0 + (lj + 0.5) * lh;
      const w = lw - margin * 2, h = lh - margin * 2;
      if (w < 6 || h < 6) continue;
      if (inHarbour(cx, cz) || (cx > WAT.x0 - w / 2 - 4 && cz < WAT.z1 + h / 2 + 12)) continue;
      if (cz + h / 2 > RIV.z0 - 14 && cz - h / 2 < RIV.z1 + 14) continue;
      fn(cx, cz, w, h, bi, bj, li, lj);
    }
  }
}

function furniture(d: any) {
  const cfg = CFG[d.id], [x0, z0, x1, z1] = d.rect, P = cfg.period, off = cfg.road / 2 + 1.4;
  const stepL = d.id === 'old' ? 50 : 72;
  for (let z = z0 + P; z < z1; z += P) {
    if (z >= RIV.z0 - 16 && z <= RIV.z1 + 16) continue;
    for (let x = x0 + 26; x < x1 - 26; x += stepL) {
      if (d.id === 'airport' && x < -340) continue;
      if ((Math.abs((x - x0) % P)) < cfg.road + 4) continue;
      const lz = z + off;
      safePlace(x, lz, 1.2, 1.0, () => B.makeLamp(d.id, x, lz));
      if (genRng() < 0.14) safePlace(x + 12, lz + 0.6, 2.2, 1.4, () => B.makeBusStop(d.id, x + 12, lz + 0.6, false));
      if (genRng() < 0.28 && d.id !== 'industrial' && d.id !== 'airport') {
        safePlace(x + 22, lz + 2.2, 2.2, 2.2, () => B.makeTree(d.id, x + 22, lz + 2.2, rg(0.85, 1.15)));
      }
    }
  }
  for (let x = x0 + P; x < x1; x += P) for (let z = z0 + P; z < z1; z += P) {
    if (d.id === 'airport') continue;
    if (z >= RIV.z0 - 18 && z <= RIV.z1 + 18) continue;
    if (genRng() < 0.45) safePlace(x + off, z + off, 0.8, 0.8, () => B.makeTrafficLight(d.id, x + off, z + off));
    if (genRng() < 0.14 && (d.id === 'downtown' || d.id === 'industrial' || d.id === 'spire')) {
      safePlace(x - off - 3, z - off - 5, 4.8, 1.4, () => B.makeBillboard(d.id, x - off - 3, z - off - 5, false));
    }
  }
}

function genDowntown(d: any) {
  claimFootprint(-150, -150, 18, 18, 2);
  recordBuildingFootprint(B.landmarkSpire(-150, -150));

  // v5.0 Structural Proving Yard inside open central block (bi=3, bj=2 -> x:[10,90], z:[-90,-10])
  claimFootprint(50, -50, 39, 39, 0.5);
  recordBuildingFootprint(B.makeSoftStoryApartment(d.id, 30, -28, 5, 'Soft-Story Flats', { contractTag: 'two_charges' }));
  recordBuildingFootprint(B.makeSchoolBuilding(d.id, 69, -40, 'Meridian School'));
  recordBuildingFootprint(B.makeBrickLoadBearing(d.id, 69, -20, 5, 'Harbour Annex', { contractTag: 'direction' }));
  recordBuildingFootprint(B.makeCoredTower(d.id, 29, -68, 6, 'Twin Tower A', { contractTag: 'match_a' }));
  recordBuildingFootprint(B.makeCoredTower(d.id, 66, -68, 6, 'Twin Tower B', { contractTag: 'match_b' }));

  lotLoop(d, 2, 5, (cx, cz, w, h, bi, bj) => {
    if (bi === 3 && bj === 2) return;
    if (bi === 1 && bj === 1) {
      safePlace(cx, cz, 2.4, 2.4, () => B.makeTree(d.id, cx, cz, 1.1));
      return;
    }
    const r = genRng();
    if (r < 0.46) {
      const glass = genRng() < 0.72;
      const s = Math.min(w - 2, rg(13, 19));
      const sd = Math.min(h - 2, s * rg(0.82, 1));
      safePlace(cx, cz, s / 2, sd / 2, () =>
        B.makeBlock({ district: d.id, x: cx, z: cz, w: s, d: sd, floors: glass ? ri(7, 13) : ri(5, 10), mat: glass ? 'glass' : 'concrete', chunk: 9.0 })
      );
    } else if (r < 0.66) {
      const s = Math.min(w - 2, rg(18, 25)), sd = Math.min(h - 2, rg(16, 23));
      safePlace(cx, cz, s / 2, sd / 2, () =>
        B.makeBlock({ district: d.id, x: cx, z: cz, w: s, d: sd, floors: ri(3, 5), mat: 'concrete', chunk: 9.5 })
      );
    } else if (r < 0.86) {
      safePlace(cx - 5, cz - 4, 2.4, 2.4, () => B.makeTree(d.id, cx - 5, cz - 4, rg(0.9, 1.2)));
      safePlace(cx + 5, cz + 4, 2.4, 2.4, () => B.makeTree(d.id, cx + 5, cz + 4, rg(0.9, 1.2)));
    }
  });
}

function genSpire(d: any) {
  // Iconic 142 m hollowable flagship skyscraper w/ indestructible central steel core
  claimFootprint(0, -600, 32, 32, 4);
  recordBuildingFootprint(B.makeGrandSpire(0, -600));
  lotLoop(d, 2, 7, (cx, cz, w, h) => {
    if (Math.hypot(cx, cz + 600) < 105) {
      if (Math.hypot(cx, cz + 600) > 58) safePlace(cx, cz, 2.6, 2.6, () => B.makeTree(d.id, cx, cz, 1.2));
      return;
    }
    const r = genRng();
    if (r < 0.45) {
      const s = Math.min(w - 4, rg(18, 26)), sd = Math.min(h - 4, rg(16, 24));
      safePlace(cx, cz, s / 2, sd / 2, () =>
        B.makeBlock({ district: d.id, x: cx, z: cz, w: s, d: sd, floors: ri(6, 11), mat: genRng() < 0.78 ? 'glass' : 'concrete', chunk: 11.5, name: 'Spire Plaza Tower' })
      );
    } else if (r < 0.72) {
      const s = Math.min(w - 4, rg(22, 30)), sd = Math.min(h - 4, rg(18, 26));
      safePlace(cx, cz, s / 2, sd / 2, () =>
        B.makeBlock({ district: d.id, x: cx, z: cz, w: s, d: sd, floors: ri(3, 5), mat: 'concrete', chunk: 12.0, name: 'Civic Pavilion' })
      );
    } else {
      safePlace(cx, cz, 2.5, 2.5, () => B.makeTree(d.id, cx, cz, rg(0.95, 1.25)));
    }
  });
}

function genAirport(d: any) {
  // ATC tower, radar dome, 4 hangars & aviation fuel farm south of twin runways
  safePlace(-600, -405, 12, 12, () => B.makeControlTower(d.id, -600, -405));
  safePlace(-440, -410, 9, 9, () => B.makeRadarDome(d.id, -440, -410));
  for (const hx of [-790, -710, -505, -395]) {
    safePlace(hx, -370, 24, 17, () => B.makeHangar(d.id, hx, -370, 44, 30, 12));
  }
  // North maintenance apron & terminal building + concourse cargo blocks
  safePlace(-600, -830, 48, 16, () =>
    B.makeBlock({ district: d.id, x: -600, z: -830, w: 92, d: 28, floors: 2, fh: 5.5, mat: 'glass', chunk: 8.5, L: 3, style: 1, name: 'Meridian Terminal' })
  );
  safePlace(-770, -830, 24, 17, () => B.makeHangar(d.id, -770, -830, 42, 28, 11));
  safePlace(-600, -640, 32, 11, () =>
    B.makeBlock({ district: d.id, x: -600, z: -640, w: 60, d: 18, floors: 2, fh: 4.5, mat: 'concrete', chunk: 8.0, L: 3, style: 2, name: 'Concourse B' })
  );
  for (let i = 0; i < 4; i++) {
    const tx = -440 + i * 24;
    safePlace(tx, -830, 8, 8, () => B.makeTank(d.id, tx, -830, 7, 8));
  }
}

function genHarbour(d: any) {
  // Port Light lighthouse positioned cleanly on quay corner, strictly outside any tree radius
  claimFootprint(840, -418, 10, 10, 4);
  recordBuildingFootprint(B.landmarkLighthouse(840, -418));
  lotLoop(d, 1, 7, (cx, cz) => {
    const r = genRng();
    if (r < 0.55) {
      for (let k = 0; k < 2; k++) {
        const wz = cz + (k - 0.5) * 38;
        const ww = rg(50, 68);
        safePlace(cx, wz, ww / 2, 8.5, () =>
          B.makeBlock({ district: d.id, x: cx, z: wz, w: ww, d: 16, floors: ri(1, 2), fh: 6, mat: pick(['steel', 'concrete']), chunk: 10, L: 4, color: pick([0x6f8ca6, 0x8a9aa6, 0x9aa7a0, 0xa68a6f]), style: 0, name: 'Warehouse' })
        );
      }
    } else {
      // Non-overlapping container terminal stacks (hx=1.4, hz=6 -> step 3.2 x 13)
      if (claimFootprint(cx, cz, 30, 32, 1)) {
        B.makeContainers(d.id, cx - 24, cz - 24, 12, 2, false);
        B.makeContainers(d.id, cx - 24, cz + 12, 12, 2, false);
      }
    }
  });
  // Quay cranes flush on quay land (z = -430, strictly south of water line z = -440)
  for (const x of [390, 510, 630, 750]) {
    safePlace(x, -424, 4, 12, () => B.makeCrane('harbour', x, -424));
  }
  // Piers anchored strictly inside harbour bay (z0 = -442 -> -490)
  for (const x of [370, 490, 610, 730, 840]) {
    claimFootprint(x, -466, 4, 24, 1);
    B.makePier('harbour', x, -442, 48);
  }
  // Cargo vessels positioned cleanly in deep water BETWEEN piers (zero ship-pier overlap!)
  for (const [sx, sz, slen] of [[430, -540, 56], [550, -580, 64], [670, -535, 52], [785, -620, 60], [490, -720, 64], [710, -760, 56]]) {
    claimFootprint(sx, sz, slen / 2 + 2, 8, 2);
    B.makeShip('harbour', sx, sz, slen);
  }
}

function genOld(d: any) {
  claimFootprint(-187.5, 112.5, 16, 12, 4);
  recordBuildingFootprint(B.landmarkClock(-187.5, 112.5));
  lotLoop(d, 3, 2.0, (cx, cz, w, h, bi, bj, li, lj) => {
    if (bi === 1 && bj === 1 && li === 1 && lj === 1) return;
    if (bi === 1 && bj === 1) {
      if (genRng() < 0.55) safePlace(cx, cz, 2.0, 1.6, () => B.makeStall(d.id, cx, cz));
      return;
    }
    if (genRng() < 0.42) {
      if (genRng() < 0.4) safePlace(cx, cz, 2.2, 2.2, () => B.makeTree(d.id, cx, cz));
      return;
    }
    const brick = genRng() < 0.82;
    const bw = Math.max(7, Math.min(w - 1, rg(9, 13)));
    const bd = Math.max(7, Math.min(h - 1, rg(9, 13)));
    safePlace(cx, cz, bw / 2, bd / 2, () =>
      B.makeBlock({ district: d.id, x: cx, z: cz, w: bw, d: bd, floors: ri(2, 3), mat: brick ? 'brick' : 'concrete', chunk: 6.2, wall: 0.7, name: 'Old Quarter House' })
    );
  });
}

function genIndustrial(d: any) {
  claimFootprint(225, 225, 19, 19, 4);
  recordBuildingFootprint(B.landmarkCooling(225, 225));
  claimFootprint(675, 225, 19, 19, 4);
  recordBuildingFootprint(B.landmarkCooling(675, 225));
  lotLoop(d, 1, 8, (cx, cz, w, h, bi, bj) => {
    if ((bi === 1 || bi === 4) && bj === 1) {
      safePlace(cx - 32, cz - 32, 6, 6, () => B.makeChimney(d.id, cx - 32, cz - 32, 36));
      return;
    }
    const r = genRng();
    if (r < 0.3) {
      safePlace(cx - 14, cz - 10, 18, 14, () => B.makeFrame({ district: d.id, x: cx - 14, z: cz - 10, w: 32, d: 24, floors: 3 }));
      safePlace(cx + 30, cz + 24, 9, 9, () => B.makeTank(d.id, cx + 30, cz + 24, 7, 9));
      safePlace(cx + 30, cz - 14, 8, 8, () => B.makeTank(d.id, cx + 30, cz - 14, 6, 7));
      safePlace(cx - 38, cz + 30, 6, 6, () => B.makeChimney(d.id, cx - 38, cz + 30, 30 + ri(0, 2) * 6));
    } else if (r < 0.56) {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const sx = cx - 22 + i * 16, sz = cz - 24 + j * 16;
        safePlace(sx, sz, 6.5, 6.5, () => B.makeSilo(d.id, sx, sz, 5.5));
      }
      safePlace(cx, cz + 26, 26, 3, () => B.makePipeRack(d.id, cx, cz + 26, 48, 'x'));
      safePlace(cx + 36, cz - 22, 9, 9, () => B.makeTank(d.id, cx + 36, cz - 22, 7.5, 8));
    } else {
      safePlace(cx, cz - 12, 24, 14, () =>
        B.makeBlock({ district: d.id, x: cx, z: cz - 12, w: 46, d: 26, floors: 2, fh: 6, mat: 'steel', chunk: 10, L: 3, color: 0x8b8f87, style: 0, name: 'Factory Hall' })
      );
      safePlace(cx + 36, cz + 22, 6, 6, () => B.makeChimney(d.id, cx + 36, cz + 22, 42));
      safePlace(cx - 12, cz + 24, 18, 3, () => B.makePipeRack(d.id, cx - 12, cz + 24, 32, 'x'));
    }
  });
}

function genResidential(d: any) {
  lotLoop(d, 2, 5, (cx, cz, w, h, bi, bj) => {
    // Central Bayside Park block
    if (bi === 2 && bj === 2) {
      for (const [ox, oz] of [[-12, -10], [12, -10], [0, 0], [-12, 12], [12, 12]]) {
        safePlace(cx + ox, cz + oz, 2.8, 2.8, () => B.makeTree(d.id, cx + ox, cz + oz, rg(1.0, 1.35)));
      }
      return;
    }
    const r = genRng();
    if (r < 0.56) {
      // Pair of suburban villas w/ yard trees
      const vw = rg(10, 13), vd = rg(8.5, 11);
      safePlace(cx - 10, cz - 8, vw / 2 + 1, vd / 2 + 1, () => B.makeVilla(d.id, cx - 10, cz - 8, vw, vd));
      safePlace(cx + 10, cz + 8, vw / 2 + 1, vd / 2 + 1, () => B.makeVilla(d.id, cx + 10, cz + 8, vw, vd));
      safePlace(cx + 10, cz - 9, 2.4, 2.4, () => B.makeTree(d.id, cx + 10, cz - 9, rg(0.9, 1.2)));
    } else if (r < 0.82) {
      const aw = Math.min(w - 3, rg(18, 24)), ad = Math.min(h - 3, rg(12, 16));
      safePlace(cx, cz, aw / 2, ad / 2, () =>
        B.makeBlock({ district: d.id, x: cx, z: cz, w: aw, d: ad, floors: ri(3, 5), mat: pick(['brick', 'concrete']), chunk: 8.5, name: 'Bayside Apartments' })
      );
    } else {
      safePlace(cx, cz, 2.8, 2.8, () => B.makeTree(d.id, cx, cz, rg(1.0, 1.3)));
    }
  });
}

function genRiverford(d: any) {
  // 7 iconic destructible bridges spanning the 80 m river channel (z = 370 .. 450)
  city.bridges.length = 0;
  WORLD.bridgesX.forEach((bx, idx) => {
    const styleKind = idx === 3 ? 1 : (idx === 1 || idx === 5 ? 2 : 0);
    claimFootprint(bx, (RIV.z0 + RIV.z1) * 0.5, 9, (RIV.z1 - RIV.z0) * 0.5 + 4, 1);
    const br = B.makeBridge('riverford', bx, RIV.z0, RIV.z1, idx, styleKind);
    city.bridges.push(br);
  });

  // Riverford south-bank substation
  safePlace(360, 620, 28, 16, () => B.makePowerStation(d.id, 360, 620));

  lotLoop(d, 1, 8, (cx, cz, w, h) => {
    // Keep bridge arterial approaches open
    for (const bx of WORLD.bridgesX) {
      if (Math.abs(cx - bx) < 34) return;
    }
    const r = genRng();
    if (cz < RIV.z0) {
      // North embankment strip (z = 300..370)
      if (r < 0.45) safePlace(cx, cz, 2.6, 2.6, () => B.makeTree(d.id, cx, cz, rg(0.95, 1.25)));
      else if (r < 0.78) safePlace(cx, cz, 8, 6, () => B.makeVilla(d.id, cx, cz, 12, 9));
      return;
    }
    if (r < 0.34) {
      const bw = Math.min(w - 4, rg(22, 32)), bd = Math.min(h - 4, rg(18, 26));
      safePlace(cx, cz, bw / 2, bd / 2, () =>
        B.makeBlock({ district: d.id, x: cx, z: cz, w: bw, d: bd, floors: ri(4, 8), mat: pick(['concrete', 'glass']), chunk: 10.5, name: 'Southbank Tower' })
      );
    } else if (r < 0.72) {
      safePlace(cx - 18, cz - 14, 8, 7, () => B.makeVilla(d.id, cx - 18, cz - 14, 12, 10));
      safePlace(cx + 18, cz - 14, 8, 7, () => B.makeVilla(d.id, cx + 18, cz - 14, 12, 10));
      safePlace(cx, cz + 16, 11, 8, () => B.makeVilla(d.id, cx, cz + 16, 15, 11));
      safePlace(cx - 22, cz + 16, 2.6, 2.6, () => B.makeTree(d.id, cx - 22, cz + 16, rg(0.95, 1.25)));
    } else if (r < 0.9) {
      safePlace(cx - 12, cz, 2.8, 2.8, () => B.makeTree(d.id, cx - 12, cz, rg(1.0, 1.3)));
      safePlace(cx + 12, cz, 2.8, 2.8, () => B.makeTree(d.id, cx + 12, cz, rg(1.0, 1.3)));
    }
  });
}

export function buildCity(scene: THREE.Scene) {
  clearFootprints();
  city.roads.length = 0;
  city.bridges.length = 0;
  buildGround(scene);
  for (const d of DISTRICTS) roadsFor(d);
  const gens: any = {
    downtown: genDowntown,
    harbour: genHarbour,
    old: genOld,
    industrial: genIndustrial,
    residential: genResidential,
    airport: genAirport,
    spire: genSpire,
    riverford: genRiverford,
  };
  for (const d of DISTRICTS) {
    gens[d.id](d);
    furniture(d);
  }
  buildRoadGraph();
  finalize(0, 0);
  mesoDecals.init(scene, W.uniforms.uDebugView);
  void bus;
  return W;
}
