// @ts-nocheck
// Pieces: the single instanced "building material" system. Standing pieces are static colliders (no body);
// bodies are created lazily when a piece first has to move. Settled debris sleeps and is culled at the budget.
import * as THREE from 'three';
import { G, phys, genRng, _v1, _q1, _m1, _s1, _c1, clamp } from './core';
import { MATERIALS, WORLD } from './config';
import { fx } from './fx';
import { addDamage } from './stats';
import { audio } from './audio';

export const W: any = {
  pieces: [], buildings: [], dynOrder: [], compounds: [], grid: new Map(),
  boxMesh: null, cylMesh: null, dirtyM: false, dirtyC: false, puff: 0, awake: 0, dynCount: 0, frame: 0,
  stamp: 1, onFast: null, onBreak: null, resetting: false,
};

export function addBuilding(o: any) {
  const b = {
    id: W.buildings.length, name: o.name || 'Building', district: o.district, kind: o.kind || 'building',
    L: o.L ?? 2, rigid: !!o.rigid, value: o.value || 0, landmark: !!o.landmark, pieces: [], standing: 0,
    destroyed: false, cx: o.cx || 0, cz: o.cz || 0, top: 0, srcs: new Set(), sliced: -99, lastX: 0, lastZ: 0,
    timers: 0, tip: o.tip ?? 1, dirty: false, fallen: 0, passFrac: 0, roadId: -1, ...o.extra,
  };
  W.buildings.push(b);
  return b;
}

export function addPiece(b: any, shape: number, cx, cy, cz, hx, hy, hz, matKey: string, color: number, o: any = {}) {
  const mat = MATERIALS[matKey];
  const vol = shape === 0 ? 8 * hx * hy * hz : Math.PI * hx * hx * 2 * hy;
  const col = new THREE.Color(color || mat.color);
  const j = 0.9 + genRng() * 0.2; col.multiplyScalar(j);
  const p: any = {
    id: W.pieces.length, li: b.pieces.length, b, floor: o.floor || 0, shape, cx, cy, cz, hx, hy, hz, mat: matKey, state: 0, dmg: 0,
    tough: b.landmark ? Infinity : (o.tough ?? mat.tough) * clamp(Math.cbrt(vol) / 2, 0.6, 2.2),
    mass: mat.density * vol, value: 0, body: null, collider: null, comp: null, lx: 0, ly: 0, lz: 0,
    r: col.r, g: col.g, bl: col.b, style: o.style || 0, kind: o.kind || '', electronic: !!o.electronic,
    flam: o.flam ?? (matKey === 'wood' || matKey === 'leaf' ? 1 : matKey === 'brick' ? 0.25 : 0),
    up: [], side: [], root: cy - hy < 0.3, inst: 0, mesh: null, counted: false, t0: 0, prevSp: 0, hitCd: 0, synced: true,
    conductive: !!o.conductive || matKey === 'steel', lit: !!o.lit,
  };
  b.pieces.push(p); W.pieces.push(p);
  b.top = Math.max(b.top, cy + hy);
  return p;
}

const EPS = 0.09;
function buildAdjacency(b: any) {
  const P = b.pieces;
  for (let i = 0; i < P.length; i++) {
    const a = P[i];
    for (let j = i + 1; j < P.length; j++) {
      const c = P[j];
      if (Math.abs(a.cx - c.cx) > a.hx + c.hx + EPS || Math.abs(a.cz - c.cz) > a.hz + c.hz + EPS || Math.abs(a.cy - c.cy) > a.hy + c.hy + EPS) continue;
      if (c.cy - c.hy >= a.cy + a.hy - EPS) a.up.push(j);
      else if (a.cy - a.hy >= c.cy + c.hy - EPS) c.up.push(i);
      else { a.side.push(j); c.side.push(i); }
    }
  }
}

const GRID_LIM = 180;
const cellKey = (ix: number, iz: number) => (ix + 200) * 512 + (iz + 200);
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

// query standing pieces within r of a point (distance to AABB). cb(piece, distance)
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
      if (d <= r) cb(p, d);
    }
  }
}

const shaderPatch = (shader: any) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
attribute float aStyle; varying vec3 vP; varying vec3 vS; varying float vSt; varying vec3 vNn;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vP = position + 0.5;
#ifdef USE_INSTANCING
vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#else
vS = vec3(1.0);
#endif
vSt = aStyle; vNn = normal;`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vP; varying vec3 vS; varying float vSt; varying vec3 vNn;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
{
  float win = 0.0;
  float fv = vP.y;
  float ax = abs(vNn.x), az = abs(vNn.z);
  if (vSt > 0.5 && (ax > 0.5 || az > 0.5) && vS.y > 1.6) {
    float u = ax > 0.5 ? vP.z : vP.x;
    float su = ax > 0.5 ? vS.z : vS.x;
    float cols = max(1.0, floor(su / 1.7 + 0.5));
    float rows = max(1.0, floor(vS.y / 3.2 + 0.5));
    float fu = fract(u * cols);
    fv = fract(vP.y * rows);
    float lo = vSt > 1.5 ? 0.2 : 0.05;
    float mu = step(lo, fu) * step(fu, 1.0 - lo);
    float mv = step(vSt > 1.5 ? 0.3 : 0.08, fv) * step(fv, vSt > 1.5 ? 0.78 : 0.94);
    win = mu * mv;
  }
  vec3 wc = vSt > 1.5 ? vec3(0.05, 0.07, 0.1) : vec3(0.24, 0.5, 0.66) * (0.7 + 0.5 * fv);
  diffuseColor.rgb = mix(diffuseColor.rgb, wc, win * 0.88);
}`);
};

export function finalize() {
  const boxes = W.pieces.filter((p: any) => p.shape === 0), cyls = W.pieces.filter((p: any) => p.shape === 1);
  const mk = (geo: THREE.BufferGeometry, n: number, list: any[]) => {
    const style = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, n)), 1);
    geo.setAttribute('aStyle', style);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.05, flatShading: true });
    mat.onBeforeCompile = shaderPatch;
    mat.customProgramCacheKey = () => 'citybreak-piece-windows';
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
    m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
    list.forEach((p, i) => { p.inst = i; p.mesh = m; style.setX(i, p.style); });
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count = n;
    return m;
  };
  W.boxMesh = mk(new THREE.BoxGeometry(1, 1, 1), boxes.length, boxes);
  W.cylMesh = mk(new THREE.CylinderGeometry(0.5, 0.5, 1, 14), cyls.length, cyls);
  G.scene.add(W.boxMesh, W.cylMesh);
  for (const b of W.buildings) {
    buildAdjacency(b);
    b.standing = b.pieces.length;
    const v = b.value / Math.max(1, b.pieces.length);
    for (const p of b.pieces) { p.value = v; }
  }
  for (const p of W.pieces) {
    writeStatic(p);
    makeStaticCollider(p);
    gridInsert(p);
  }
  W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true;
  if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
  if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
  W.boxMesh.geometry.attributes.aStyle.needsUpdate = true;
  W.cylMesh.geometry.attributes.aStyle.needsUpdate = true;
}

function writeStatic(p: any) {
  _v1.set(p.cx, p.cy, p.cz); _q1.identity();
  _s1.set(p.hx * 2, p.hy * 2, p.shape ? p.hx * 2 : p.hz * 2);
  _m1.compose(_v1, _q1, _s1);
  p.mesh.setMatrixAt(p.inst, _m1);
  _c1.setRGB(p.r, p.g, p.bl);
  p.mesh.setColorAt(p.inst, _c1);
}

function makeStaticCollider(p: any) {
  const R = phys.R;
  const d = p.shape === 0 ? R.ColliderDesc.cuboid(p.hx, p.hy, p.hz) : R.ColliderDesc.cylinder(p.hy, p.hx);
  d.setTranslation(p.cx, p.cy, p.cz).setFriction(0.8);
  p.collider = phys.world.createCollider(d);
  phys.colliderToPiece.set(p.collider.handle, p);
}

export function setColor(p: any) {
  const k = 1 - clamp(p.dmg, 0, 1) * 0.55;
  _c1.setRGB(p.r * k, p.g * k, p.bl * k);
  p.mesh.setColorAt(p.inst, _c1); W.dirtyC = true;
}
export function setRaw(p: any, r: number, g: number, b: number) { _c1.setRGB(r, g, b); p.mesh.setColorAt(p.inst, _c1); W.dirtyC = true; }

const _pos = new THREE.Vector3(), _qq = new THREE.Quaternion(), _sc = new THREE.Vector3();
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

// STATIC -> DYNAMIC (individual body)
export function release(p: any, vx = 0, vy = 0, vz = 0, wx = 0, wy = 0, wz = 0, quiet = false) {
  if (p.state !== 0) return;
  const R = phys.R, w = phys.world;
  phys.colliderToPiece.delete(p.collider.handle);
  w.removeCollider(p.collider, false);
  const mat = MATERIALS[p.mat];
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.cx, p.cy, p.cz).setLinvel(vx, vy, vz).setAngvel({ x: wx, y: wy, z: wz }).setLinearDamping(0.04).setAngularDamping(0.5));
  const d = p.shape === 0 ? R.ColliderDesc.cuboid(p.hx, p.hy, p.hz) : R.ColliderDesc.cylinder(p.hy, p.hx);
  d.setDensity(mat.density).setFriction(0.75).setRestitution(mat.restitution);
  p.collider = w.createCollider(d, body);
  phys.colliderToPiece.set(p.collider.handle, p);
  p.body = body; p.state = 1; p.t0 = G.time; p.synced = false; p.prevSp = 0;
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
  const R = phys.R, w = phys.world;
  let cx = 0, cy = 0, cz = 0, top = -1e9;
  for (const p of list) { cx += p.cx; cy += p.cy; cz += p.cz; top = Math.max(top, p.cy + p.hy); }
  cx /= list.length; cy /= list.length; cz /= list.length;
  const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(cx, cy, cz).setLinvel(vx, vy, vz).setLinearDamping(0.02).setAngularDamping(0.3));
  const comp = { body, pieces: list, t0: G.time, prevSp: 0, synced: false, mass: 0 };
  for (const p of list) {
    phys.colliderToPiece.delete(p.collider.handle);
    w.removeCollider(p.collider, false);
    const mat = MATERIALS[p.mat];
    const d = p.shape === 0 ? R.ColliderDesc.cuboid(p.hx, p.hy, p.hz) : R.ColliderDesc.cylinder(p.hy, p.hx);
    d.setTranslation(p.cx - cx, p.cy - cy, p.cz - cz).setDensity(mat.density).setFriction(0.7).setRestitution(0.05);
    p.collider = w.createCollider(d, body);
    phys.colliderToPiece.set(p.collider.handle, p);
    p.state = 2; p.comp = comp; p.lx = p.cx - cx; p.ly = p.cy - cy; p.lz = p.cz - cz; p.t0 = G.time;
    afterLeave(p, true);
    W.dynCount++;
    comp.mass += p.mass;
  }
  W.compounds.push(comp);
  if (tipX || tipZ) {
    const m = body.mass();
    body.applyImpulseAtPoint({ x: tipX * m, y: 0, z: tipZ * m }, { x: cx, y: top, z: cz }, true);
  }
  fx.dust(cx, cy, cz, MATERIALS[list[0].mat].dust, 10, 6, 5, 3);
  return comp;
}

export function splitCompound(comp: any) {
  const w = phys.world, R = phys.R;
  if (!comp.body) return;
  const t = comp.body.translation(), q = comp.body.rotation(), lv = comp.body.linvel(), av = comp.body.angvel();
  const qq = new THREE.Quaternion(q.x, q.y, q.z, q.w), v = new THREE.Vector3();
  const live = comp.pieces.filter((p: any) => p.state === 2 && p.comp === comp);
  for (const p of live) {
    phys.colliderToPiece.delete(p.collider.handle);
    v.set(p.lx, p.ly, p.lz).applyQuaternion(qq);
    const vx = lv.x + av.y * v.z - av.z * v.y, vy = lv.y + av.z * v.x - av.x * v.z, vz = lv.z + av.x * v.y - av.y * v.x;
    p._split = [t.x + v.x, t.y + v.y, t.z + v.z, vx, vy, vz];
  }
  w.removeRigidBody(comp.body);
  comp.body = null;
  for (const p of live) {
    const s = p._split; delete p._split; const mat = MATERIALS[p.mat];
    const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(s[0], s[1], s[2]).setRotation(q).setLinvel(s[3], s[4], s[5]).setAngvel(av).setLinearDamping(0.04).setAngularDamping(0.5));
    const d = p.shape === 0 ? R.ColliderDesc.cuboid(p.hx, p.hy, p.hz) : R.ColliderDesc.cylinder(p.hy, p.hx);
    d.setDensity(mat.density).setFriction(0.75).setRestitution(mat.restitution);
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
  if (over > 40) { // way over budget in a huge collapse: the oldest awake pieces become a dust puff
    for (let k = 0; k < order.length && over > 40; k++) { const p = order[k]; if (p.state === 1) { cullPiece(p, true); over--; } }
  }
  if (over > 0) for (const c of [...W.compounds]) { // still over budget: settled compounds go
    if (over <= 0) break;
    if (c.body && c.body.isSleeping()) for (const p of c.pieces) { if (p.state === 2) { cullPiece(p); over--; } }
  }
  W.dynOrder = order.filter((p: any) => p.state === 1 || p.state === 2);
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
      // settle early: slow for ~0.6 s of simulated time -> force sleep (frame-rate independent)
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
    _qq.set(q.x, q.y, q.z, q.w);
    for (const p of c.pieces) {
      if (p.state !== 2 || p.comp !== c) continue;
      _v1.set(p.lx, p.ly, p.lz).applyQuaternion(_qq);
      writeMatrix(p, t.x + _v1.x, t.y + _v1.y, t.z + _v1.z, q.x, q.y, q.z, q.w);
    }
    if (!asleep && (f + i) % 3 === 0) {
      const v = c.body.linvel(); const sp = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      const age = tnow - c.t0;
      if ((age > 0.35 && c.prevSp > 9 && sp < c.prevSp * 0.45) || age > 5) { splitCompound(c); i--; continue; }
      c.prevSp = Math.max(sp, c.prevSp * 0.9);
    }
  }
  W.awake = awake;
  cullTimer += dt;
  if (cullTimer > 0.5) { cullTimer = 0; cullToBudget(); }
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

// Reset: restore every piece from stored state (no regeneration)
export function resetPieces() {
  const w = phys.world;
  for (const c of W.compounds) if (c.body) { w.removeRigidBody(c.body); c.body = null; }
  W.compounds.length = 0;
  for (const p of W.pieces) {
    if (p._split) delete p._split;
    if (p.state === 0) {
      if (p.dmg > 0 || p.emp) { p.dmg = 0; p.emp = false; writeStatic(p); }
      p.counted = false; p.hitCd = 0; p.lowT = 0; p.prevSp = 0;
      continue;
    }
    if (p.state === 1 && p.body) { phys.colliderToPiece.delete(p.collider.handle); w.removeRigidBody(p.body); }
    else if (p.state === 2 && p.collider) { phys.colliderToPiece.delete(p.collider.handle); }
    p.body = null; p.comp = null; p.collider = null;
    p.state = 0; p.dmg = 0; p.emp = false; p.counted = false; p.hitCd = 0; p.lowT = 0; p.prevSp = 0;
    makeStaticCollider(p);
    writeStatic(p);
  }
  W.dynOrder.length = 0; W.dynCount = 0; W.awake = 0; cullTimer = 0;
  for (const b of W.buildings) { b.standing = b.pieces.length; b.destroyed = false; b.fallen = 0; b.dirty = false; b.srcs.clear(); b.sliced = -99; b.timers = 0; b.passFrac = 0; b.lastX = b.cx; b.lastZ = b.cz; }
  W.dirtyM = W.dirtyC = true;
  W.boxMesh.instanceMatrix.needsUpdate = true; W.cylMesh.instanceMatrix.needsUpdate = true;
  if (W.boxMesh.instanceColor) W.boxMesh.instanceColor.needsUpdate = true;
  if (W.cylMesh.instanceColor) W.cylMesh.instanceColor.needsUpdate = true;
}
