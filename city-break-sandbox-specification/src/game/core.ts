// @ts-nocheck
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { WORLD } from './config';
import { CG_WORLD, QUERY_AIM } from './groups';

// ---- seeded PRNG (mulberry32). gameplay + generator both use it; seed documented in DESIGN_NOTES ----
export function makeRng(seed: number) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return f;
}
export const genRng = makeRng(20261201); // city generation
export const rnd = makeRng(777); // gameplay randomness (deterministic start)
export const rr = (a: number, b: number) => a + (b - a) * rnd();

// ---- tiny event bus ----
const handlers: Record<string, ((d: any) => void)[]> = {};
export const bus = {
  on(t: string, f: (d: any) => void) {
    (handlers[t] ||= []).push(f);
    return () => bus.off(t, f);
  },
  off(t: string, f: (d: any) => void) {
    const h = handlers[t];
    if (!h) return;
    const i = h.indexOf(f);
    if (i >= 0) h.splice(i, 1);
  },
  emit(t: string, d?: any) {
    const h = handlers[t];
    if (!h) return;
    // Snapshot length safely in case a handler unsubscribes during dispatch
    const snap = h.slice();
    for (let i = 0; i < snap.length; i++) snap[i](d);
  },
};

// ---- shared mutable game context ----
export const G: any = {
  scene: null as THREE.Scene,
  camera: null as THREE.PerspectiveCamera,
  renderer: null,
  time: 0, // simulated time (scaled)
  real: 0,
  dt: 0,
  timeScale: 1,
  settings: null,
  budget: 1800,
  quality: 1,
  slow: false,
  lastBlast: { x: 0, y: 0, z: 0, power: 0, t: -99 },
};

// ---- physics ----
export const phys: any = {
  R: RAPIER,
  world: null as RAPIER.World,
  colliderToPiece: new Map<number, any>(),
  colliderToVehicle: new Map<number, any>(),
  ground: [] as any[],
};

export async function initPhysics() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: WORLD.gravity, z: 0 });
  world.timestep = WORLD.step;
  // v6.0 Part I 1.5: 4 solver iterations for settle (boosted to 8 during active collapse), 5 mm max penetration
  world.integrationParameters.numSolverIterations = 4;
  world.integrationParameters.normalizedAllowedLinearError = 0.005;
  phys.world = world;
  const W = WORLD.water, RV = WORLD.river, B = WORLD.bounds + 80;
  const mk = (x0: number, z0: number, x1: number, z1: number, top: number) => {
    const desc = RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, 5, (z1 - z0) / 2)
      .setTranslation((x0 + x1) / 2, top - 5, (z0 + z1) / 2)
      .setFriction(0.9).setRestitution(0.1)
      .setCollisionGroups(CG_WORLD);
    phys.ground.push(world.createCollider(desc));
  };
  // 5 non-overlapping ground slabs matching harbour bay + full-width Riverford channel
  mk(-B, -B, W.x0, RV.z0, 0);          // west/north-center mainland (north of river, west of harbour bay)
  mk(W.x0, W.z1, B, RV.z0, 0);         // east mainland strip (south of harbour bay, north of river)
  mk(W.x0, -B, B, W.z1, W.floor);      // harbour sea floor
  mk(-B, RV.z0, B, RV.z1, RV.floor);   // Riverford riverbed
  mk(-B, RV.z1, B, B, 0);              // Riverford south bank
  return world;
}

export function raycast(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  max = 2000,
  exclude?: any,
  opts: { filterFlags?: number; filterGroups?: number; excludeRigidBody?: any } = {},
) {
  const ray = new RAPIER.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
  const flags = opts.filterFlags ?? RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  const groups = opts.filterGroups ?? QUERY_AIM;
  const exclCol = exclude && phys.world.colliders.contains(exclude.handle) ? exclude : undefined;
  const exclBody = opts.excludeRigidBody && phys.world.bodies.contains(opts.excludeRigidBody.handle) ? opts.excludeRigidBody : undefined;
  const hit = phys.world.castRayAndGetNormal(ray, max, true, flags, groups, exclCol, exclBody);
  if (!hit) return null;
  const t = hit.timeOfImpact;
  const h = hit.collider.handle;
  return {
    t,
    point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t),
    normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
    piece: phys.colliderToPiece.get(h) || null,
    vehicle: phys.colliderToVehicle.get(h) || null,
    collider: hit.collider,
    isSensor: hit.collider.isSensor(),
  };
}

// scratch objects (never allocate in per-frame loops)
export const _v1 = new THREE.Vector3();
export const _v2 = new THREE.Vector3();
export const _v3 = new THREE.Vector3();
export const _q1 = new THREE.Quaternion();
export const _m1 = new THREE.Matrix4();
export const _s1 = new THREE.Vector3();
export const _c1 = new THREE.Color();
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
