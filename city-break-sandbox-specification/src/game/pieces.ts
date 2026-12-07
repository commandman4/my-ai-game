// @ts-nocheck
// Pieces: instanced building material system w/ world-space triplanar PBR,
// 2-tier LOD0/LOD1 hysteresis streaming, lazy dynamic bodies, and 3-deep snapshot rewind.
import * as THREE from 'three';
import { G, phys, genRng, _v1, _q1, _m1, _s1, _c1, clamp } from './core';
import { CG_WORLD, CG_DEBRIS } from './groups';
import { MATERIALS, WORLD, SCALE_TABLE } from './config';
import { getTexturePack, MAT_LAYER, TILE_METRES } from './textures';
import { fx } from './fx';
import { addDamage } from './stats';
import { audio } from './audio';
import {
  STRUCT_CFG, ROLE_RGB, UNSUPPORTED_RGB, GHOST_RGB,
  tagBuildingRoles, buildContactGraph, floodFillBuilding, computeDiegeticRGB,
} from './structure';

export const W: any = {
  pieces: [], buildings: [], dynOrder: [], compounds: [], grid: new Map(),
  boxMesh: null, cylMesh: null, lodMesh: null,
  dirtyM: false, dirtyC: false, dirtyLod: false,
  puff: 0, awake: 0, dynCount: 0, activeStatic: 0, promotedCount: 0, frame: 0,
  stamp: 1, onFast: null, onBreak: null, resetting: false,
  streamCursor: 0, streamOps: 0, streamPromotes: 0, streamDemotes: 0,
  uniforms: { uRain: { value: 0 }, uTileScale: { value: 1 / TILE_METRES } },
  snapshots: [] as any[],
  maxSnapshots: 3,
  texPack: null as any,
  cutaway: false,
  ghostSet: new Set<any>(),
  lastReport: '',
  lastReportAt: -99,
};

export function addBuilding(o: any) {
  const b = {
    id: W.buildings.length, name: o.name || 'Building', district: o.district, kind: o.kind || 'building',
    L: o.L ?? 2, rigid: !!o.rigid, value: o.value || 0, landmark: !!o.landmark, pieces: [], standing: 0,
    destroyed: false, cx: o.cx || 0, cz: o.cz || 0, top: 0, srcs: new Set(), sliced: -99, lastX: 0, lastZ: 0,
    timers: 0, tip: o.tip ?? 1, dirty: false, fallen: 0, passFrac: 0, roadId: -1,
    lod: 1, // 0 = full destructible pieces + colliders, 1 = lightweight proxy box
    lodIdx: -1,
    minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity,
    avgR: 0.6, avgG: 0.6, avgB: 0.6,
    alwaysLod0: !!(o.landmark || o.kind === 'bridge' || o.alwaysLod0),
    bridgeId: o.bridgeId ?? -1,
    gen: 0,
    lastMode: 'NONE',
    lastReport: '',
    avgDegree: 0,
    graphEdges: 0,
    lastFillU: 0,
    lastFillR: [] as number[],
    rootLabels: {} as Record<number, string>,
    lastGraphRebuild: -99,
    ...(o.extra || {}),
  };
  W.buildings.push(b);
  return b;
}

export function addPiece(b: any, shape: number, cx, cy, cz, hx, hy, hz, matKey: string, color: number, o: any = {}) {
  const mat = MATERIALS[matKey];
  const vol = shape === 0 ? 8 * hx * hy * hz : Math.PI * hx * hx * 2 * hy;
  const col = new THREE.Color(color || mat.color);
  const j = 0.92 + genRng() * 0.16; col.multiplyScalar(j);
  const indestructible = !!(b.landmark || o.indestructible);
  const p: any = {
    id: W.pieces.length, li: b.pieces.length, b, floor: o.floor || 0, shape, cx, cy, cz, hx, hy, hz, mat: matKey,
    matLayer: MAT_LAYER[matKey] ?? 0,
    state: 0, demoted: false, dmg: 0, indestructible,
    tough: indestructible ? Infinity : (o.tough ?? mat.tough) * clamp(Math.cbrt(vol) / 2, 0.6, 2.2),
    mass: mat.density * vol, value: 0, body: null, collider: null, comp: null, lx: 0, ly: 0, lz: 0,
    r: col.r, g: col.g, bl: col.b, style: o.style || 0, kind: o.kind || '', electronic: !!o.electronic,
    flam: o.flam ?? (matKey === 'wood' || matKey === 'leaf' ? 1 : matKey === 'brick' ? 0.25 : 0),
    up: [], side: [], nb: [], needs: o.needs || null,
    root: o.root !== undefined ? !!o.root : (cy - hy < 0.3 && cy - hy > -0.35),
    role: o.role, cladding: !!o.cladding, rootTag: o.rootTag || '',
    isCantilever: !!o.isCantilever, isBrace: !!o.isBrace, isRowFacade: !!o.isRowFacade,
    cleanCut: false,
    cond: 1.0, temp: 20.0, spall: 0, timberMass: 1.0, moved: false,
    roots: [] as number[], rootGroup: 0, hops: 0x7fffffff, prevHops: 0x7fffffff,
    prevRootsKey: '', supported: false, loadAbove: 0,
    inst: 0, mesh: null, counted: false, t0: 0, prevSp: 0, hitCd: 0, synced: true,
    conductive: !!o.conductive || matKey === 'steel', lit: !!o.lit,
  };
  b.pieces.push(p); W.pieces.push(p);
  b.top = Math.max(b.top, cy + hy);
  b.minX = Math.min(b.minX, cx - hx); b.maxX = Math.max(b.maxX, cx + hx);
  b.minY = Math.min(b.minY, cy - hy); b.maxY = Math.max(b.maxY, cy + hy);
  b.minZ = Math.min(b.minZ, cz - hz); b.maxZ = Math.max(b.maxZ, cz + hz);
  return p;
}

const EPS = 0.09;
function buildAdjacency(b: any) {
  const P = b.pieces;
  for (let i = 0; i < P.length; i++) {
    const a = P[i];
    for (let j = i + 1; j < P.length; j++) {
      const c = P[j];
      const ovX = (a.hx + c.hx) - Math.abs(a.cx - c.cx);
      const ovZ = (a.hz + c.hz) - Math.abs(a.cz - c.cz);
      const ovY = (a.hy + c.hy) - Math.abs(a.cy - c.cy);
      if (ovX < -EPS || ovZ < -EPS || ovY < -EPS) continue;
      const horizBearing = ovX > 0.04 && ovZ > 0.04;
      if (c.cy - c.hy >= a.cy + a.hy - EPS) {
        if (horizBearing) a.up.push(j);
      } else if (a.cy - a.hy >= c.cy + c.hy - EPS) {
        if (horizBearing) c.up.push(i);
      } else {
        a.side.push(j); c.side.push(i);
      }
    }
  }
}

const GRID_LIM = 220;
const cellKey = (ix: number, iz: number) => (ix + 256) * 1024 + (iz + 256);
function gridInsert(p: any) {
  const C = WORLD.cell;
  const x0 = Math.max(-GRID_LIM, Math.floor((p.cx - p.hx) / C)), x1 = Math.min(GRID_LIM, Math.floor((p.cx + p.hx) / C));
  const z0 = Math.max(-GRID_LIM, Math.floor((p.cz - p.hz) / C)), z1 = Math.min(GRID_LIM, Math.floor((p.cz + p.hz) / C));
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const k = cellKey(x, z);
    let a = W.grid.get(k); if (!a) { a = []; W.grid.set(k, a); }
    a.push(p);
  }
}

// Query standing pieces within r of a point (distance to AABB). Auto-promotes LOD1 buildings if touched.
export function queryStanding(x: number, y: number, z: number, r: number, cb: (p: any, d: number) => void) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || r < 0) return;
  const C = WORLD.cell, st = ++W.stamp;
  const x0 = Math.floor((x - r) / C), x1 = Math.floor((x + r) / C);
  const z0 = Math.floor((z - r) / C), z1 = Math.floor((z + r) / C);
  if (x1 < -GRID_LIM || x0 > GRID_LIM || z1 < -GRID_LIM || z0 > GRID_LIM) return;
  const cx0 = Math.max(-GRID_LIM, x0), cx1 = Math.min(GRID_LIM, x1);
  const cz0 = Math.max(-GRID_LIM, z0), cz1 = Math.min(GRID_LIM, z1);
  for (let ix = cx0; ix <= cx1; ix++) for (let iz = cz0; iz <= cz1; iz++) {
    const a = W.grid.get(cellKey(ix, iz)); if (!a) continue;
    for (let i = 0; i < a.length; i++) {
      const p = a[i];
      if (p.state !== 0 || p.stamp === st) continue;
      p.stamp = st;
      const dx = Math.max(Math.abs(x - p.cx) - p.hx, 0), dy = Math.max(Math.abs(y - p.cy) - p.hy, 0), dz = Math.max(Math.abs(z - p.cz) - p.hz, 0);
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d <= r) {
        if (p.b.lod === 1) promoteBuilding(p.b);
        cb(p, d);
      }
    }
  }
}

// World-space triplanar PBR shader (k = 6, skip axis weights < 0.05, Sobel normal + roughness + grime + windows)
function makeShaderPatch(pack: any) {
  return (shader: any) => {
    shader.uniforms.uAlbedoArr = { value: pack.albedoArray };
    shader.uniforms.uNormalArr = { value: pack.normalArray };
    shader.uniforms.uRoughArr  = { value: pack.roughArray };
    shader.uniforms.uTileScale = W.uniforms.uTileScale;
    shader.uniforms.uRain      = W.uniforms.uRain;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aStyle;
attribute float aMat;
attribute vec3 aRestPos;
varying vec3 vP;
varying vec3 vS;
varying vec3 vTriPos;
varying vec3 vTriNorm;
varying vec3 vMeta;
varying vec3 vRx;
varying vec3 vRy;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vP = position + 0.5;
#ifdef USE_INSTANCING
  vec3 c0 = instanceMatrix[0].xyz;
  vec3 c1 = instanceMatrix[1].xyz;
  vec3 c2 = instanceMatrix[2].xyz;
  vS = vec3(length(c0), length(c1), length(c2));
  vRx = vS.x > 1e-4 ? c0 / vS.x : vec3(1.0, 0.0, 0.0);
  vRy = vS.y > 1e-4 ? c1 / vS.y : vec3(0.0, 1.0, 0.0);
  vec4 cbWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
#else
  vS = vec3(1.0);
  vRx = vec3(1.0, 0.0, 0.0);
  vRy = vec3(0.0, 1.0, 0.0);
  vec4 cbWp = modelMatrix * vec4(transformed, 1.0);
#endif
vTriPos = position * vS + aRestPos;
vTriNorm = normal;
vMeta = vec3(aStyle, aMat, cbWp.y);`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2DArray uAlbedoArr;
uniform sampler2DArray uNormalArr;
uniform sampler2DArray uRoughArr;
uniform float uTileScale;
uniform float uRain;
varying vec3 vP;
varying vec3 vS;
varying vec3 vTriPos;
varying vec3 vTriNorm;
varying vec3 vMeta;
varying vec3 vRx;
varying vec3 vRy;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float cbWin = 0.0;
float cbRough = 0.82;
vec3 cbTriN = vec3(0.0);
{
  float layer = floor(vMeta.y + 0.5);
  vec3 tw = pow(max(abs(vTriNorm), vec3(0.0)), vec3(6.0));
  tw /= max(tw.x + tw.y + tw.z, 1e-4);
  vec3 tp = vTriPos * uTileScale;
  vec3 alb = vec3(0.0);
  float rgh = 0.0;
  vec3 nAccum = vec3(0.0);
  if (tw.x > 0.05) {
    vec2 uvx = tp.zy;
    alb += texture(uAlbedoArr, vec3(uvx, layer)).rgb * tw.x;
    rgh += texture(uRoughArr,  vec3(uvx, layer)).g * tw.x;
    vec3 tn = texture(uNormalArr, vec3(uvx, layer)).xyz * 2.0 - 1.0;
    float sx = vTriNorm.x >= 0.0 ? 1.0 : -1.0;
    nAccum += vec3(sx * tn.z, tn.y, tn.x) * tw.x;
  }
  if (tw.y > 0.05) {
    vec2 uvy = tp.xz;
    alb += texture(uAlbedoArr, vec3(uvy, layer)).rgb * tw.y;
    rgh += texture(uRoughArr,  vec3(uvy, layer)).g * tw.y;
    vec3 tn = texture(uNormalArr, vec3(uvy, layer)).xyz * 2.0 - 1.0;
    float sy = vTriNorm.y >= 0.0 ? 1.0 : -1.0;
    nAccum += vec3(tn.x, sy * tn.z, tn.y) * tw.y;
  }
  if (tw.z > 0.05) {
    vec2 uvz = tp.xy;
    alb += texture(uAlbedoArr, vec3(uvz, layer)).rgb * tw.z;
    rgh += texture(uRoughArr,  vec3(uvz, layer)).g * tw.z;
    vec3 tn = texture(uNormalArr, vec3(uvz, layer)).xyz * 2.0 - 1.0;
    float sz = vTriNorm.z >= 0.0 ? 1.0 : -1.0;
    nAccum += vec3(tn.x, tn.y, sz * tn.z) * tw.z;
  }
  cbRough = rgh;
  cbTriN = length(nAccum) > 1e-4 ? normalize(nAccum) : normalize(vTriNorm);
  diffuseColor.rgb *= mix(vec3(1.0), alb * 1.12, 0.85);

  float st = vMeta.x;
  float fv = vP.y;
  float ax = abs(vTriNorm.x), az = abs(vTriNorm.z);
  if (st > 0.5 && (ax > 0.5 || az > 0.5) && vS.y > 1.6) {
    float u = ax > 0.5 ? vP.z : vP.x;
    float su = ax > 0.5 ? vS.z : vS.x;
    float cols = max(1.0, floor(su / 1.7 + 0.5));
    float rows = max(1.0, floor(vS.y / 3.2 + 0.5));
    float fu = fract(u * cols);
    fv = fract(vP.y * rows);
    float lo = st > 1.5 ? 0.2 : 0.06;
    float mu = step(lo, fu) * step(fu, 1.0 - lo);
    float mv = step(st > 1.5 ? 0.3 : 0.09, fv) * step(fv, st > 1.5 ? 0.78 : 0.93);
    cbWin = mu * mv;
  }
  vec3 wc = st > 1.5 ? vec3(0.06, 0.09, 0.13) : vec3(0.24, 0.50, 0.68) * (0.72 + 0.48 * fv);
  diffuseColor.rgb = mix(diffuseColor.rgb, wc, cbWin * 0.86);

  // Vertical ground-level grime / weathering gradient (0..6 m)
  float grime = mix(0.76, 1.0, smoothstep(0.0, 6.0, vMeta.z));
  // Subtle height sky-bounce brightening on tall towers
  float skyLift = mix(1.0, 1.07, smoothstep(20.0, 120.0, vMeta.z));
  // Rain wetness darkening
  float wet = mix(1.0, 0.80, uRain * 0.7);
  diffuseColor.rgb *= grime * skyLift * wet;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(mix(cbRough, 0.14, cbWin) * mix(1.0, 0.42, uRain), 0.08, 0.98);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 rz = cross(vRx, vRy);
  vec3 wn = normalize(vRx * cbTriN.x + vRy * cbTriN.y + rz * cbTriN.z);
  vec3 vn = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
  normal = normalize(mix(normal, vn, (1.0 - cbWin * 0.85) * 0.65));
}`);
  };
}

function writeLodMatrix(b: any, show: boolean) {
  if (!W.lodMesh || b.lodIdx < 0) return;
  if (!show || !Number.isFinite(b.minX)) {
    _m1.makeScale(0, 0, 0);
  } else {
    const sx = Math.max(0.2, b.maxX - b.minX);
    const sy = Math.max(0.2, b.maxY - b.minY);
    const sz = Math.max(0.2, b.maxZ - b.minZ);
    _v1.set((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5, (b.minZ + b.maxZ) * 0.5);
    _q1.identity();
    _s1.set(sx, sy, sz);
    _m1.compose(_v1, _q1, _s1);
  }
  W.lodMesh.setMatrixAt(b.lodIdx, _m1);
  W.dirtyLod = true;
}

export function promoteBuilding(b: any) {
  if (b.lod === 0) return false;
  b.lod = 0;
  for (const p of b.pieces) {
    if (p.state === 0) {
      p.demoted = false;
      if (!p.collider) makeStaticCollider(p);
      writeStatic(p);
    }
  }
  writeLodMatrix(b, false);
  W.promotedCount++;
  W.streamPromotes++;
  W.dirtyM = W.dirtyC = true;
  return true;
}

export function demoteBuilding(b: any, force = false) {
  if (b.lod === 1 || b.alwaysLod0 || b.fallen > 0 || b.destroyed) return false;
  if (!force && W.hasPendingActions && W.hasPendingActions(b)) return false;
  for (const p of b.pieces) {
    if (
      p.state !== 0 ||
      p.dmg > 0.01 ||
      (p.cond ?? 1) < 0.99 ||
      (p.temp ?? 20) > 20.5 ||
      (p.spall ?? 0) > 0 ||
      (p.timberMass ?? 1) < 0.99 ||
      p.emp ||
      p._offset
    ) return false;
  }
  b.lod = 1;
  for (const p of b.pieces) {
    p.demoted = true;
    if (p.collider) {
      phys.colliderToPiece.delete(p.collider.handle);
      phys.world.removeCollider(p.collider, false);
      p.collider = null;
      W.activeStatic--;
    }
    hidePiece(p);
  }
  writeLodMatrix(b, true);
  W.promotedCount--;
  W.streamDemotes++;
  W.dirtyM = true;
  return true;
}

/**
 * Hysteresis building streamer (LOD0 <-> LOD1) around (fx, fz).
 * Never regenerates geometry; strictly promotes/demotes pre-built building data.
 */
export function streamBuildings(
  fx_: number,
  fz_: number,
  maxOps = WORLD.stream.maxOpsPerFrame,
  promoteDist = WORLD.stream.promoteDist,
  demoteDist = WORLD.stream.demoteDist,
) {
  const B = W.buildings;
  const n = B.length;
  if (n === 0) return 0;
  const p2 = promoteDist * promoteDist;
  const d2 = demoteDist * demoteDist;
  let ops = 0;
  const fullPass = !Number.isFinite(maxOps) || maxOps >= n;
  const checkLimit = fullPass ? n : Math.min(n, Math.max(96, maxOps * 10));
  let idx = fullPass ? 0 : (W.streamCursor % n);
  for (let s = 0; s < checkLimit && ops < maxOps; s++) {
    const b = B[idx];
    idx = (idx + 1) % n;
    if (b.pieces.length === 0) continue;
    const dx = b.cx - fx_, dz = b.cz - fz_;
    const dist2 = dx * dx + dz * dz;
    if (b.lod === 1) {
      if (b.alwaysLod0 || dist2 <= p2) {
        if (promoteBuilding(b)) ops++;
      }
    } else if (!b.alwaysLod0 && b.fallen === 0 && !b.destroyed && dist2 >= d2) {
      if (demoteBuilding(b)) ops++;
    }
  }
  W.streamCursor = fullPass ? 0 : idx;
  W.streamOps = ops;
  if (W.dirtyLod && W.lodMesh) { W.lodMesh.instanceMatrix.needsUpdate = true; W.dirtyLod = false; }
  if (W.dirtyM && W.boxMesh) { W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true; W.dirtyM = false; }
  if (W.dirtyC && W.boxMesh) {
    if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
    if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
    W.dirtyC = false;
  }
  return ops;
}

export function promoteAll() {
  for (const b of W.buildings) if (b.lod === 1) promoteBuilding(b);
  if (W.dirtyLod && W.lodMesh) { W.lodMesh.instanceMatrix.needsUpdate = true; W.dirtyLod = false; }
  if (W.dirtyM && W.boxMesh) { W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true; W.dirtyM = false; }
  if (W.dirtyC && W.boxMesh) {
    if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
    if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
    W.dirtyC = false;
  }
}

export function finalize(initialFocusX = 0, initialFocusZ = 0) {
  const pack = getTexturePack();
  W.texPack = pack;
  const patch = makeShaderPatch(pack);
  const boxes = W.pieces.filter((p: any) => p.shape === 0);
  const cyls = W.pieces.filter((p: any) => p.shape === 1);
  const mk = (geo: THREE.BufferGeometry, n: number, list: any[], key: string) => {
    const count = Math.max(1, n);
    const style = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    const matA  = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
    const restP = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    geo.setAttribute('aStyle', style);
    geo.setAttribute('aMat', matA);
    geo.setAttribute('aRestPos', restP);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.06 });
    mat.onBeforeCompile = patch;
    mat.customProgramCacheKey = () => 'citybreak-triplanar-pbr-' + key;
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
    list.forEach((p, i) => {
      p.inst = i; p.mesh = m;
      style.setX(i, p.style);
      matA.setX(i, p.matLayer);
      restP.setXYZ(i, p.cx, p.cy, p.cz);
    });
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count = n;
    return m;
  };
  W.boxMesh = mk(new THREE.BoxGeometry(1, 1, 1), boxes.length, boxes, 'box');
  W.cylMesh = mk(new THREE.CylinderGeometry(0.5, 0.5, 1, 14), cyls.length, cyls, 'cyl');

  // LOD1 proxy InstancedMesh (1 draw call for every distant building across 3.24 km²)
  const lodCount = Math.max(1, W.buildings.length);
  const lodMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.05 });
  W.lodMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lodMat, lodCount);
  W.lodMesh.frustumCulled = false; W.lodMesh.castShadow = false; W.lodMesh.receiveShadow = true;
  W.lodMesh.count = W.buildings.length;

  G.scene.add(W.boxMesh, W.cylMesh, W.lodMesh);

  W.activeStatic = 0; W.promotedCount = 0; W.streamPromotes = 0; W.streamDemotes = 0;
  for (let bi = 0; bi < W.buildings.length; bi++) {
    const b = W.buildings[bi];
    b.lodIdx = bi;
    b.lod = 1;
    buildAdjacency(b);
    tagBuildingRoles(b);
    buildContactGraph(b);
    floodFillBuilding(b);
    b.standing = b.pieces.length;
    const v = b.value / Math.max(1, b.pieces.length);
    let ar = 0, ag = 0, ab = 0;
    for (const p of b.pieces) {
      p.value = v;
      p.demoted = true;
      ar += p.r; ag += p.g; ab += p.bl;
      _c1.setRGB(p.r, p.g, p.bl);
      p.mesh.setColorAt(p.inst, _c1);
      hidePiece(p);
      gridInsert(p);
    }
    const inv = 1 / Math.max(1, b.pieces.length);
    b.avgR = ar * inv; b.avgG = ag * inv; b.avgB = ab * inv;
    _c1.setRGB(b.avgR, b.avgG, b.avgB);
    W.lodMesh.setColorAt(bi, _c1);
    writeLodMatrix(b, true);
  }
  if (W.lodMesh.instanceColor) W.lodMesh.instanceColor.needsUpdate = true;

  // Promote initial window around focus (landmarks & bridges always stay LOD0)
  streamBuildings(initialFocusX, initialFocusZ, Infinity);

  W.boxMesh.geometry.attributes.aStyle.needsUpdate = true;
  W.cylMesh.geometry.attributes.aStyle.needsUpdate = true;
  W.boxMesh.geometry.attributes.aMat.needsUpdate = true;
  W.cylMesh.geometry.attributes.aMat.needsUpdate = true;
  W.boxMesh.geometry.attributes.aRestPos.needsUpdate = true;
  W.cylMesh.geometry.attributes.aRestPos.needsUpdate = true;
  W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true;
  W.lodMesh.instanceMatrix.needsUpdate = true;
  if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
  if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
  W.dirtyM = W.dirtyC = W.dirtyLod = false;
  W.snapshots.length = 0;
}

function resolvePieceRGB(p: any): [number, number, number] {
  if (W.ghostSet.size > 0 && W.ghostSet.has(p)) return GHOST_RGB;
  if (W.cutaway && p.state === 0) {
    if (!p.cladding && (!p.roots || p.roots.length === 0)) return UNSUPPORTED_RGB;
    return ROLE_RGB[p.role] || ROLE_RGB[1];
  }
  return computeDiegeticRGB(p);
}

function writeStatic(p: any) {
  p._offset = false;
  _v1.set(p.cx, p.cy, p.cz); _q1.identity();
  _s1.set(p.hx * 2, p.hy * 2, p.shape ? p.hx * 2 : p.hz * 2);
  _m1.compose(_v1, _q1, _s1);
  p.mesh.setMatrixAt(p.inst, _m1);
  const rgb = resolvePieceRGB(p);
  _c1.setRGB(rgb[0], rgb[1], rgb[2]);
  p.mesh.setColorAt(p.inst, _c1);
}

function makeStaticCollider(p: any) {
  const R = phys.R;
  const d = p.shape === 0 ? R.ColliderDesc.cuboid(p.hx, p.hy, p.hz) : R.ColliderDesc.cylinder(p.hy, p.hx);
  d.setTranslation(p.cx, p.cy, p.cz).setFriction(0.8).setCollisionGroups(CG_WORLD);
  p.collider = phys.world.createCollider(d);
  phys.colliderToPiece.set(p.collider.handle, p);
  W.activeStatic++;
}

export function setColor(p: any) {
  const rgb = resolvePieceRGB(p);
  _c1.setRGB(rgb[0], rgb[1], rgb[2]);
  p.mesh.setColorAt(p.inst, _c1); W.dirtyC = true;
}
export function setRaw(p: any, r: number, g: number, b: number) { _c1.setRGB(r, g, b); p.mesh.setColorAt(p.inst, _c1); W.dirtyC = true; }

// Instant structural cutaway toggle (hold TAB): pure instanceColor swap, zero material cloning.
export function setCutaway(on: boolean) {
  if (W.cutaway === on) return;
  W.cutaway = on;
  for (let i = 0; i < W.buildings.length; i++) {
    const b = W.buildings[i];
    if (b.lod !== 0) continue;
    for (let j = 0; j < b.pieces.length; j++) {
      const p = b.pieces[j];
      if (p.state === 0 && !p.demoted) setColor(p);
    }
  }
}

export function setGhostPieces(list: any[]) {
  const prev = W.ghostSet;
  const next = new Set<any>(list);
  W.ghostSet = next;
  prev.forEach((p: any) => { if (!next.has(p) && p.state === 0 && !p.demoted) setColor(p); });
  next.forEach((p: any) => { if (!prev.has(p) && p.state === 0 && !p.demoted) setColor(p); });
}

const _pos = new THREE.Vector3(), _qq = new THREE.Quaternion(), _sc = new THREE.Vector3(), _eu = new THREE.Euler();

export function writeStaticOffset(p: any, dy = 0, rx = 0, rz = 0, dx = 0, dz = 0) {
  p._offset = true;
  _pos.set(p.cx + dx, p.cy + dy, p.cz + dz);
  _eu.set(rx, 0, rz);
  _qq.setFromEuler(_eu);
  _sc.set(p.hx * 2, p.hy * 2, p.shape ? p.hx * 2 : p.hz * 2);
  _m1.compose(_pos, _qq, _sc);
  p.mesh.setMatrixAt(p.inst, _m1); W.dirtyM = true;
}

function writeMatrix(p: any, x, y, z, qx, qy, qz, qw) {
  _pos.set(x, y, z); _qq.set(qx, qy, qz, qw);
  _sc.set(p.hx * 2, p.hy * 2, p.shape ? p.hx * 2 : p.hz * 2);
  _m1.compose(_pos, _qq, _sc);
  p.mesh.setMatrixAt(p.inst, _m1); W.dirtyM = true;
}
export function hidePiece(p: any) {
  _m1.makeScale(0, 0, 0); p.mesh.setMatrixAt(p.inst, _m1); W.dirtyM = true;
}

export function puff(p: any, n = 4, size = 3) {
  if (W.puff <= 0) return;
  W.puff--;
  const m = MATERIALS[p.mat];
  fx.dust(p.cx, p.cy, p.cz, m.dust, n, size, 3, 2);
}

const SHRINK = SCALE_TABLE.dynamicClearance;

// STATIC -> DYNAMIC (individual body)
export function release(p: any, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0, quiet = false) {
  if (p.state !== 0 || p.indestructible) return;
  if (p.b.lod === 1) promoteBuilding(p.b);
  const R = phys.R, w = phys.world;
  if (p.collider) {
    phys.colliderToPiece.delete(p.collider.handle);
    w.removeCollider(p.collider, false);
    W.activeStatic--;
  }
  const mat = MATERIALS[p.mat];
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.cx, p.cy, p.cz).setLinvel(vx, vy, vz).setAngvel({ x: wx, y: wy, z: wz }).setLinearDamping(0.04).setAngularDamping(0.5));
  const dx = Math.max(0.03, p.hx - SHRINK), dy = Math.max(0.03, p.hy - SHRINK), dz = Math.max(0.03, p.hz - SHRINK);
  const d = p.shape === 0 ? R.ColliderDesc.cuboid(dx, dy, dz) : R.ColliderDesc.cylinder(dy, dx);
  d.setDensity(mat.density).setFriction(0.75).setRestitution(mat.restitution).setCollisionGroups(CG_DEBRIS);
  p.collider = w.createCollider(d, body);
  phys.colliderToPiece.set(p.collider.handle, p);
  p.body = body; p.state = 1; p.moved = true; p.roots.length = 0; p.supported = false; p.demoted = false; p.t0 = G.time; p.synced = false; p.prevSp = 0;
  W.dynOrder.push(p); W.dynCount++;
  afterLeave(p, quiet);
}

function afterLeave(p: any, quiet: boolean) {
  const b = p.b;
  b.standing--; b.fallen++; b.dirty = true;
  if (!p.counted) { p.counted = true; addDamage(p.value); }
  if (!quiet) puff(p, 3, 3);
  if (W.onBreak) W.onBreak(p);
}

// STATIC cluster -> one rigid compound body (steel frames, chimneys, cranes)
export function makeCompound(list: any[], vx = 0, vy = 0, vz = 0, tipX = 0, tipZ = 0) {
  const valid = list.filter((p) => p.state === 0 && !p.indestructible);
  if (valid.length === 0) return null;
  if (valid[0].b.lod === 1) promoteBuilding(valid[0].b);
  const R = phys.R, w = phys.world;
  let cx = 0, cy = 0, cz = 0, top = -1e9;
  for (const p of valid) { cx += p.cx; cy += p.cy; cz += p.cz; top = Math.max(top, p.cy + p.hy); }
  cx /= valid.length; cy /= valid.length; cz /= valid.length;
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(cx, cy, cz).setLinvel(vx, vy, vz).setLinearDamping(0.02).setAngularDamping(0.3));
  const comp = { body, pieces: valid, t0: G.time, prevSp: 0, synced: false, mass: 0 };
  for (const p of valid) {
    if (p.collider) {
      phys.colliderToPiece.delete(p.collider.handle);
      w.removeCollider(p.collider, false);
      W.activeStatic--;
    }
    const mat = MATERIALS[p.mat];
    const dx = Math.max(0.03, p.hx - SHRINK), dy = Math.max(0.03, p.hy - SHRINK), dz = Math.max(0.03, p.hz - SHRINK);
    const d = p.shape === 0 ? R.ColliderDesc.cuboid(dx, dy, dz) : R.ColliderDesc.cylinder(dy, dx);
    d.setTranslation(p.cx - cx, p.cy - cy, p.cz - cz).setDensity(mat.density).setFriction(0.7).setRestitution(0.05).setCollisionGroups(CG_DEBRIS);
    p.collider = w.createCollider(d, body);
    phys.colliderToPiece.set(p.collider.handle, p);
    p.state = 2; p.moved = true; p.roots.length = 0; p.supported = false; p.demoted = false; p.comp = comp; p.lx = p.cx - cx; p.ly = p.cy - cy; p.lz = p.cz - cz; p.t0 = G.time;
    afterLeave(p, true);
    W.dynCount++;
    comp.mass += p.mass;
  }
  W.compounds.push(comp);
  if (tipX || tipZ) {
    const m = body.mass();
    body.applyImpulseAtPoint({ x: tipX * m, y: 0, z: tipZ * m }, { x: cx, y: top, z: cz }, true);
  }
  fx.dust(cx, cy, cz, MATERIALS[valid[0].mat].dust, 10, 6, 5, 3);
  return comp;
}

export function splitCompound(comp: any) {
  const w = phys.world, R = phys.R;
  if (!comp.body) return;
  const t = comp.body.translation(), q = comp.body.rotation(), lv = comp.body.linvel(), av = comp.body.angvel();
  _qq.set(q.x, q.y, q.z, q.w);
  const live = comp.pieces.filter((p: any) => p.state === 2 && p.comp === comp);
  for (const p of live) {
    phys.colliderToPiece.delete(p.collider.handle);
    _v1.set(p.lx, p.ly, p.lz).applyQuaternion(_qq);
    const vx = lv.x + av.y * _v1.z - av.z * _v1.y, vy = lv.y + av.z * _v1.x - av.x * _v1.z, vz = lv.z + av.x * _v1.y - av.y * _v1.x;
    p._split = [t.x + _v1.x, t.y + _v1.y, t.z + _v1.z, vx, vy, vz];
  }
  w.removeRigidBody(comp.body);
  comp.body = null;
  for (const p of live) {
    const s = p._split; delete p._split; const mat = MATERIALS[p.mat];
    const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(s[0], s[1], s[2]).setRotation(q).setLinvel(s[3], s[4], s[5]).setAngvel(av).setLinearDamping(0.04).setAngularDamping(0.5));
    const dx = Math.max(0.03, p.hx - SHRINK), dy = Math.max(0.03, p.hy - SHRINK), dz = Math.max(0.03, p.hz - SHRINK);
    const d = p.shape === 0 ? R.ColliderDesc.cuboid(dx, dy, dz) : R.ColliderDesc.cylinder(dy, dx);
    d.setDensity(mat.density).setFriction(0.75).setRestitution(mat.restitution).setCollisionGroups(CG_DEBRIS);
    p.collider = w.createCollider(d, body);
    phys.colliderToPiece.set(p.collider.handle, p);
    p.body = body; p.state = 1; p.comp = null; p.synced = false; p.t0 = G.time; p.prevSp = 0;
    W.dynOrder.push(p);
  }
  fx.dust(t.x, t.y, t.z, MATERIALS[live[0]?.mat || 'steel'].dust, 14, 8, 6, 3);
  fx.shakeAt(t.x, t.y, t.z, 120);
  audio.thump(0.5, 55);
  const i = W.compounds.indexOf(comp); if (i >= 0) W.compounds.splice(i, 1);
}

export function cullPiece(p: any, puffOn = false) {
  if (p.state === 1 && p.body) {
    phys.colliderToPiece.delete(p.collider.handle);
    phys.world.removeRigidBody(p.body); p.body = null; p.collider = null;
  } else if (p.state === 2 && p.comp) {
    phys.colliderToPiece.delete(p.collider.handle);
    phys.world.removeCollider(p.collider, false); p.collider = null;
    const c = p.comp; p.comp = null;
    if (!c.pieces.some((q: any) => q.state === 2 && q.comp === c)) {
      if (c.body) phys.world.removeRigidBody(c.body);
      c.body = null; const i = W.compounds.indexOf(c); if (i >= 0) W.compounds.splice(i, 1);
    }
  } else return;
  if (puffOn) puff(p, 2, 2);
  p.state = 3; W.dynCount--;
  hidePiece(p);
}

function cullToBudget() {
  const cap = Math.min(G.budget, WORLD.debrisCap);
  if (W.dynCount <= cap) return;
  const order = W.dynOrder;
  let i = 0, over = W.dynCount - cap + 40;
  for (; i < order.length && over > 0; i++) {
    const p = order[i];
    if (p.state !== 1) continue;
    if (p.body.isSleeping() || G.time - p.t0 > 12) { cullPiece(p, true); over--; }
  }
  if (over > 40) {
    for (let k = 0; k < order.length && over > 40; k++) { const p = order[k]; if (p.state === 1) { cullPiece(p, true); over--; } }
  }
  if (over > 0) for (const c of [...W.compounds]) {
    if (over <= 0) break;
    if (c.body && c.body.isSleeping()) for (const p of c.pieces) { if (p.state === 2) { cullPiece(p); over--; } }
  }
  W.dynOrder = order.filter((p: any) => p.state === 1 || p.state === 2);
}

// ---- Reverser tool: 3-deep compact piece & building structural/thermal snapshots ----
export function takeSnapshot() {
  const n = W.pieces.length;
  const standing = new Uint8Array(n);
  const emp = new Uint8Array(n);
  const dmg = new Float32Array(n);
  const cond = new Float32Array(n);
  const temp = new Float32Array(n);
  const spall = new Float32Array(n);
  const timberMass = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = W.pieces[i];
    standing[i] = p.state === 0 ? 1 : 0;
    emp[i] = p.emp ? 1 : 0;
    dmg[i] = p.dmg || 0;
    cond[i] = p.cond ?? 1;
    temp[i] = p.temp ?? 20;
    spall[i] = p.spall || 0;
    timberMass[i] = p.timberMass ?? 1;
  }
  const bn = W.buildings.length;
  const bState = new Array(bn);
  for (let j = 0; j < bn; j++) {
    const b = W.buildings[j];
    bState[j] = {
      destroyed: !!b.destroyed,
      intact: b.kind === 'bridge' ? !!b.intact : undefined,
      lastMode: b.lastMode || 'NONE',
      lastReport: b.lastReport || '',
      collapseLog: b.collapseLog ? b.collapseLog.map((e: any) => ({ ...e })) : [],
      srcs: b.srcs ? Array.from(b.srcs) : [],
      gen: b.gen || 0,
      reported: !!b.reported,
    };
  }
  W.snapshots.push({ t: G.time, standing, emp, dmg, cond, temp, spall, timberMass, bState });
  if (W.snapshots.length > W.maxSnapshots) W.snapshots.shift();
  return W.snapshots.length;
}

export function restoreSnapshot(cx?: number, cz?: number, radius?: number): { restored: number; remaining: number } {
  if (W.snapshots.length === 0) return { restored: 0, remaining: 0 };
  const snap = W.snapshots.pop();
  const w = phys.world;
  const r2 = radius != null ? radius * radius : Infinity;
  const changed = new Set<any>();
  let restored = 0;
  for (let i = 0; i < W.pieces.length; i++) {
    const p = W.pieces[i];
    if (cx != null && cz != null && r2 < Infinity) {
      const dx = p.cx - cx, dz = p.cz - cz;
      if (dx * dx + dz * dz > r2) continue;
    }
    const wantStand = snap.standing[i] === 1;
    const sDmg = snap.dmg[i];
    const sCond = snap.cond[i];
    const sTemp = snap.temp[i];
    const sSpall = snap.spall[i];
    const sTimber = snap.timberMass[i];
    const sEmp = snap.emp[i] === 1;
    if (wantStand && p.state !== 0) {
      if (p.state === 1 && p.body) {
        phys.colliderToPiece.delete(p.collider.handle);
        w.removeRigidBody(p.body); W.dynCount--;
      } else if (p.state === 2 && p.comp) {
        phys.colliderToPiece.delete(p.collider.handle);
        if (p.collider) w.removeCollider(p.collider, false);
        const c = p.comp; p.comp = null; W.dynCount--;
        if (!c.pieces.some((q: any) => q.state === 2 && q.comp === c)) {
          if (c.body) w.removeRigidBody(c.body);
          c.body = null; const ci = W.compounds.indexOf(c); if (ci >= 0) W.compounds.splice(ci, 1);
        }
      }
      p.body = null; p.comp = null; p.collider = null;
      p.state = 0; p.dmg = sDmg; p.cond = sCond; p.temp = sTemp; p.spall = sSpall; p.timberMass = sTimber; p.emp = sEmp;
      p._spallT = 0; p.moved = false; p.cleanCut = false; p.counted = false; p.lowT = 0; p.prevSp = 0; p.hitCd = 0;
      if (p.b.lod === 0) { p.demoted = false; makeStaticCollider(p); writeStatic(p); }
      else { p.demoted = true; hidePiece(p); }
      changed.add(p.b);
      restored++;
    } else if (wantStand && p.state === 0) {
      const diff =
        p._offset ||
        p.moved ||
        p.cleanCut ||
        p.emp !== sEmp ||
        Math.abs((p.dmg || 0) - sDmg) > 0.001 ||
        Math.abs((p.cond ?? 1) - sCond) > 0.001 ||
        Math.abs((p.temp ?? 20) - sTemp) > 0.05 ||
        Math.abs((p.spall || 0) - sSpall) > 0.001 ||
        Math.abs((p.timberMass ?? 1) - sTimber) > 0.001;
      if (diff) {
        p.dmg = sDmg; p.cond = sCond; p.temp = sTemp; p.spall = sSpall; p.timberMass = sTimber; p.emp = sEmp;
        p._spallT = 0; p.moved = false; p.cleanCut = false;
        if (!p.demoted) writeStatic(p);
        changed.add(p.b);
        restored++;
      }
    }
  }
  W.dynOrder = W.dynOrder.filter((p: any) => p.state === 1 || p.state === 2);
  // Also include buildings that have active pending collapse actions or metadata drift
  for (let j = 0; j < W.buildings.length; j++) {
    const b = W.buildings[j];
    const bs = snap.bState?.[j];
    const pending = W.hasPendingActions && W.hasPendingActions(b);
    if (!changed.has(b) && !pending && (!bs || (b.lastMode === bs.lastMode && b.gen === bs.gen && !!b.destroyed === bs.destroyed))) {
      continue;
    }
    changed.add(b);
    let st = 0;
    for (const p of b.pieces) if (p.state === 0) st++;
    b.standing = st;
    b.fallen = b.pieces.length - st;
    b.dirty = false;
    b.lastHitPiece = null;
    if (bs) {
      b.lastMode = bs.lastMode;
      b.lastReport = bs.lastReport;
      if (b.collapseLog) {
        b.collapseLog.length = 0;
        for (const e of bs.collapseLog) b.collapseLog.push({ ...e });
      }
      b.srcs.clear();
      for (const s of bs.srcs) b.srcs.add(s);
      b.gen = bs.gen;
      b.reported = bs.reported;
    } else {
      b.gen = 0;
      b.lastMode = 'NONE';
    }
    if (b.kind === 'bridge') {
      const deckUp = (b.deckPieces || []).filter((dp: any) => dp.state === 0).length;
      b.intact = b.deckPieces?.length ? deckUp === b.deckPieces.length : (bs?.intact ?? true);
      b.destroyed = !b.intact;
    } else if (b.kind === 'building' && !b.landmark) {
      const threshold = b.isGrandSpire ? (b.corePieces || 0) + (b.shellPieces || 0) * 0.22 : b.pieces.length * 0.22;
      b.destroyed = st <= threshold && b.pieces.length > 0;
    } else {
      b.destroyed = st === 0 && b.pieces.length > 0;
    }
    buildContactGraph(b);
    floodFillBuilding(b);
  }
  if (W.onRestore) W.onRestore(changed);
  if (changed.size > 0) {
    W.dirtyM = W.dirtyC = true;
    W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true;
    if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
    if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
    W.dirtyM = W.dirtyC = false;
  }
  return { restored, remaining: W.snapshots.length };
}

let cullTimer = 0;
export function updatePieces(dt: number) {
  W.frame++; W.puff = 14;
  let awake = 0;
  const order = W.dynOrder, f = W.frame, tnow = G.time;
  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    if (p.state !== 1) continue;
    const body = p.body;
    if (body.isSleeping()) {
      if (!p.synced) { p.synced = true; syncBody(p, body); }
      continue;
    }
    awake++;
    p.synced = false;
    const t = body.translation(), q = body.rotation();
    if (t.y < -30) { cullPiece(p); continue; }
    writeMatrix(p, t.x, t.y, t.z, q.x, q.y, q.z, q.w);
    if ((f + p.id) % 3 === 0) {
      const v = body.linvel(); const sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      if (W.onFast && tnow - p.t0 > 0.05) W.onFast(p, sp, t, v);
      p.prevSp = sp;
      if (sp < 0.9 && tnow - p.t0 > 0.8) { p.lowT = (p.lowT || 0) + Math.min(0.2, dt * 3); if (p.lowT > 0.6) { body.sleep(); p.lowT = 0; } } else p.lowT = 0;
    }
  }
  for (let i = 0; i < W.compounds.length; i++) {
    const c = W.compounds[i];
    if (!c.body) continue;
    const asleep = c.body.isSleeping();
    if (asleep && c.synced) continue;
    c.synced = asleep;
    if (!asleep) awake += c.pieces.length;
    const t = c.body.translation(), q = c.body.rotation();
    if (t.y < -30) {
      for (const p of [...c.pieces]) if (p.state === 2 && p.comp === c) cullPiece(p);
      i--;
      continue;
    }
    _qq.set(q.x, q.y, q.z, q.w);
    for (const p of c.pieces) {
      if (p.state !== 2 || p.comp !== c) continue;
      _v1.set(p.lx, p.ly, p.lz).applyQuaternion(_qq);
      writeMatrix(p, t.x + _v1.x, t.y + _v1.y, t.z + _v1.z, q.x, q.y, q.z, q.w);
    }
    if (!asleep && (f + i) % 3 === 0) {
      const v = c.body.linvel(); const sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      const age = tnow - c.t0;
      const impacted = age > 0.35 && c.prevSp > 9 && sp < c.prevSp * 0.45;
      if (impacted && W.onCompoundImpact) W.onCompoundImpact(c, c.prevSp, t);
      if (impacted || age > 5) { splitCompound(c); i--; continue; }
      c.prevSp = Math.max(sp, c.prevSp * 0.9);
    }
  }
  // Constitutional awake-body cap (<= 1200): sleep oldest dynamic pieces first, never delete
  if (awake > STRUCT_CFG.MAX_AWAKE) {
    let excess = awake - STRUCT_CFG.MAX_AWAKE;
    for (let i = 0; i < order.length && excess > 0; i++) {
      const p = order[i];
      if (p.state === 1 && p.body && !p.body.isSleeping() && tnow - p.t0 > 0.25) {
        p.body.sleep();
        excess--;
        awake--;
      }
    }
    for (let i = 0; i < W.compounds.length && excess > 0; i++) {
      const c = W.compounds[i];
      if (c.body && !c.body.isSleeping() && tnow - c.t0 > 0.5) {
        c.body.sleep();
        excess -= c.pieces.length;
        awake = Math.max(0, awake - c.pieces.length);
      }
    }
  }
  W.awake = awake;
  cullTimer += dt;
  if (cullTimer > 0.5) { cullTimer = 0; cullToBudget(); }
  if (W.dirtyLod && W.lodMesh) { W.lodMesh.instanceMatrix.needsUpdate = true; W.dirtyLod = false; }
  if (W.dirtyM) { W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true; W.dirtyM = false; }
  if (W.dirtyC) {
    if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
    if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
    W.dirtyC = false;
  }
  return awake;
}

function syncBody(p: any, body: any) {
  const t = body.translation(), q = body.rotation();
  writeMatrix(p, t.x, t.y, t.z, q.x, q.y, q.z, q.w);
}

// Reset: restore every piece from stored state + reset LOD window to (0, 0) (zero regeneration, exact parity)
export function resetPieces(focusX = 0, focusZ = 0) {
  const w = phys.world;
  for (const c of W.compounds) if (c.body) { w.removeRigidBody(c.body); c.body = null; }
  W.compounds.length = 0;
  W.cutaway = false;
  W.ghostSet.clear();
  W.lastReport = '';
  W.lastReportAt = -99;
  for (const p of W.pieces) {
    if (p._split) delete p._split;
    if (p.state === 1 && p.body) { phys.colliderToPiece.delete(p.collider.handle); w.removeRigidBody(p.body); }
    else if (p.state === 2 && p.collider) { phys.colliderToPiece.delete(p.collider.handle); }
    else if (p.state === 0) {
      const dirtyLook = p.dmg > 0 || p.emp || p.cond < 1 || p.temp > 20.5 || p.spall > 0 || (p.timberMass ?? 1) < 1 || p.moved || p._offset;
      p.dmg = 0; p.emp = false; p.cond = 1.0; p.temp = 20.0; p.spall = 0; p._spallT = 0; p.timberMass = 1.0; p.moved = false; p.cleanCut = false; p._offset = false;
      if (dirtyLook && !p.demoted) writeStatic(p);
      p.counted = false; p.hitCd = 0; p.lowT = 0; p.prevSp = 0;
      continue;
    }
    p.body = null; p.comp = null; p.collider = null;
    p.state = 0; p.dmg = 0; p.emp = false; p.cond = 1.0; p.temp = 20.0; p.spall = 0; p._spallT = 0; p.timberMass = 1.0; p.moved = false; p.cleanCut = false; p._offset = false;
    p.counted = false; p.hitCd = 0; p.lowT = 0; p.prevSp = 0;
    if (p.b.lod === 0) {
      p.demoted = false;
      makeStaticCollider(p);
      writeStatic(p);
    } else {
      p.demoted = true;
      hidePiece(p);
    }
  }
  W.dynOrder.length = 0; W.dynCount = 0; W.awake = 0; cullTimer = 0; W.snapshots.length = 0;
  for (const b of W.buildings) {
    const hadChange = b.fallen > 0 || b.gen > 0 || b.lastMode !== 'NONE' || b.dirty;
    b.standing = b.pieces.length; b.destroyed = false; b.fallen = 0; b.dirty = false;
    b.srcs.clear(); b.sliced = -99; b.timers = 0; b.passFrac = 0; b.lastX = b.cx; b.lastZ = b.cz;
    b.gen = 0; b.lastMode = 'NONE'; b.lastReport = ''; b.lastGraphRebuild = -99;
    if (hadChange) { buildContactGraph(b); floodFillBuilding(b); }
  }
  // Deterministically align LOD0/LOD1 with initial focus window for exact collider parity across resets
  const p2 = WORLD.stream.promoteDist * WORLD.stream.promoteDist;
  for (const b of W.buildings) {
    const dx = b.cx - focusX, dz = b.cz - focusZ;
    const wantLod0 = b.alwaysLod0 || (dx * dx + dz * dz <= p2);
    if (wantLod0 && b.lod === 1) promoteBuilding(b);
    else if (!wantLod0 && b.lod === 0) demoteBuilding(b, true);
  }
  W.streamCursor = 0;
  W.dirtyM = W.dirtyC = W.dirtyLod = true;
  W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true;
  W.lodMesh.instanceMatrix.needsUpdate = true;
  if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
  if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
  W.dirtyM = W.dirtyC = W.dirtyLod = false;
}
