// @ts-nocheck
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { WORLD } from './config';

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
  on(t: string, f: (d: any) => void) { (handlers[t] ||= []).push(f); },
  emit(t: string, d?: any) { const h = handlers[t]; if (h) for (let i = 0; i < h.length; i++) h[i](d); },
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
  world.integrationParameters.numSolverIterations = 3;
  phys.world = world;
  const W = WORLD.water;
  const mk = (x0: number, z0: number, x1: number, z1: number, top: number) => {
    const desc = RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, 5, (z1 - z0) / 2)
      .setTranslation((x0 + x1) / 2, top - 5, (z0 + z1) / 2)
      .setFriction(0.9).setRestitution(0.1);
    phys.ground.push(world.createCollider(desc));
  };
  mk(-WORLD.bounds - 40, W.z1, WORLD.bounds + 40, WORLD.bounds + 40, 0); // main land
  mk(-WORLD.bounds - 40, -WORLD.bounds - 40, W.x0, W.z1, 0); // land west of the harbour water
  mk(W.x0, -WORLD.bounds - 40, WORLD.bounds + 40, W.z1, W.floor); // sea floor
  return world;
}

export function raycast(origin: THREE.Vector3, dir: THREE.Vector3, max = 2000, exclude?: any) {
  const ray = new RAPIER.Ray({ x: origin.x, y: origin.y, z: origin.z }, { x: dir.x, y: dir.y, z: dir.z });
  const hit = phys.world.castRayAndGetNormal(ray, max, true, undefined, undefined, exclude);
  if (!hit) return null;
  const t = hit.timeOfImpact;
  const h = hit.collider.handle;
  return {
    t,
    point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t),
    normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
    piece: phys.colliderToPiece.get(h) || null,
    vehicle: phys.colliderToVehicle.get(h) || null,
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
