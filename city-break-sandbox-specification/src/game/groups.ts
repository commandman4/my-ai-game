// @ts-nocheck
// Rapier 0.21.0 InteractionGroups bit layout (empirically verified against
// node_modules/@dimforge/rapier3d-compat/dist/geometry/interaction_groups.d.ts
// and runtime castRayAndGetNormal):
//   high 16 bits (bits 16..31) = membership (this collider's group bits)
//   low  16 bits (bits  0..15) = filter mask (which groups it interacts with)
//   interaction allowed iff ((a >>> 16) & (b & 0xffff)) !== 0 && ((b >>> 16) & (a & 0xffff)) !== 0
import * as THREE from 'three';

export const GROUP = {
  WORLD:      1 << 0,
  DEBRIS:     1 << 1,
  VEHICLE:    1 << 2,
  PROJECTILE: 1 << 3,
  PED:        1 << 4,
  SENSOR:     1 << 5,
} as const;

export function packGroups(membership: number, filter: number): number {
  return (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
}

export function groupsMatch(a: number, b: number): boolean {
  return (((a >>> 16) & (b & 0xffff)) !== 0) && (((b >>> 16) & (a & 0xffff)) !== 0);
}

// Collider interaction groups
export const CG_WORLD      = packGroups(GROUP.WORLD,      GROUP.WORLD | GROUP.DEBRIS | GROUP.VEHICLE | GROUP.PROJECTILE | GROUP.PED);
export const CG_DEBRIS     = packGroups(GROUP.DEBRIS,     GROUP.WORLD | GROUP.DEBRIS | GROUP.VEHICLE);
export const CG_VEHICLE    = packGroups(GROUP.VEHICLE,    GROUP.WORLD | GROUP.DEBRIS | GROUP.VEHICLE | GROUP.PROJECTILE | GROUP.PED | GROUP.SENSOR);
export const CG_PROJECTILE = packGroups(GROUP.PROJECTILE, GROUP.WORLD | GROUP.VEHICLE);
export const CG_PED        = packGroups(GROUP.PED,        GROUP.WORLD | GROUP.VEHICLE | GROUP.SENSOR);
export const CG_SENSOR     = packGroups(GROUP.SENSOR,     GROUP.VEHICLE | GROUP.PED);

// Query interaction group masks
export const QUERY_PROJECTILE = CG_PROJECTILE; // hits WORLD + VEHICLE; skips DEBRIS, PED, SENSOR
export const QUERY_AIM        = packGroups(GROUP.WORLD | GROUP.PROJECTILE, GROUP.WORLD | GROUP.DEBRIS | GROUP.VEHICLE);
export const QUERY_SIGHT      = packGroups(GROUP.PROJECTILE, GROUP.WORLD | GROUP.VEHICLE);
export const QUERY_DYNAMIC    = packGroups(GROUP.WORLD, GROUP.DEBRIS | GROUP.VEHICLE);

const _invQ = new THREE.Quaternion();
const _rel = new THREE.Vector3();
const _dirL = new THREE.Vector3();

/**
 * Verifies a muzzle spawn point is strictly outside the shooter's rotated hull AABB
 * with extra safety margin `pad` (metres). If inside (e.g., extreme bank/pitch or tight nose),
 * pushes the point outward along `pushDir` past the box + `pad`.
 */
export function ensureMuzzleClear(
  muzzle: THREE.Vector3,
  vehicle: { pos: THREE.Vector3; def: { hx: number; hy: number; hz: number }; group?: THREE.Object3D },
  pushDir: THREE.Vector3,
  pad = 0.65,
): { point: THREE.Vector3; insideBefore: boolean } {
  const { hx, hy, hz } = vehicle.def;
  _rel.subVectors(muzzle, vehicle.pos);
  if (vehicle.group) {
    _invQ.copy(vehicle.group.quaternion).invert();
    _rel.applyQuaternion(_invQ);
  }
  const ex = hx + pad, ey = hy + pad, ez = hz + pad;
  const inside = Math.abs(_rel.x) < ex && Math.abs(_rel.y) < ey && Math.abs(_rel.z) < ez;
  if (!inside) return { point: muzzle, insideBefore: false };

  // Push outward along pushDir (in vehicle local space) until strictly outside expanded AABB
  _dirL.copy(pushDir);
  if (_dirL.lengthSq() < 1e-6) _dirL.set(0, 0, 1);
  _dirL.normalize();
  if (vehicle.group) _dirL.applyQuaternion(_invQ);

  // Slab ray exit distance from _rel inside [-ex..ex, -ey..ey, -ez..ez]
  let tExit = Infinity;
  if (Math.abs(_dirL.x) > 1e-5) {
    const t = ((_dirL.x > 0 ? ex : -ex) - _rel.x) / _dirL.x;
    if (t >= 0) tExit = Math.min(tExit, t);
  }
  if (Math.abs(_dirL.y) > 1e-5) {
    const t = ((_dirL.y > 0 ? ey : -ey) - _rel.y) / _dirL.y;
    if (t >= 0) tExit = Math.min(tExit, t);
  }
  if (Math.abs(_dirL.z) > 1e-5) {
    const t = ((_dirL.z > 0 ? ez : -ez) - _rel.z) / _dirL.z;
    if (t >= 0) tExit = Math.min(tExit, t);
  }
  if (!Number.isFinite(tExit)) tExit = Math.max(ex, ey, ez) + 0.5;
  muzzle.addScaledVector(pushDir.clone().normalize(), tExit + 0.15);
  return { point: muzzle, insideBefore: true };
}

export function isPointInsideHull(
  pt: THREE.Vector3,
  vehicle: { pos: THREE.Vector3; def: { hx: number; hy: number; hz: number }; group?: THREE.Object3D },
  pad = 0,
): boolean {
  const { hx, hy, hz } = vehicle.def;
  _rel.subVectors(pt, vehicle.pos);
  if (vehicle.group) {
    _invQ.copy(vehicle.group.quaternion).invert();
    _rel.applyQuaternion(_invQ);
  }
  return Math.abs(_rel.x) <= hx + pad && Math.abs(_rel.y) <= hy + pad && Math.abs(_rel.z) <= hz + pad;
}

/**
 * Central projectile detonation gate (D1 invariant):
 *  - NEVER detonates on the owner vehicle (at any time).
 *  - NEVER detonates on a sensor collider.
 *  - NEVER detonates on detached dynamic debris.
 *  - NEVER detonates before both `armTime` (s) AND `minArmDistance` (m) have elapsed.
 */
export function canDetonate(
  proj: { ownerId?: number; age: number; armTime: number; dist: number; minArmDistance: number },
  hit: { vehicle?: any; piece?: any; isSensor?: boolean } | null,
): boolean {
  if (!hit) return proj.age >= proj.armTime && proj.dist >= proj.minArmDistance;
  if (hit.isSensor) return false;
  if (hit.vehicle && proj.ownerId != null && hit.vehicle.id === proj.ownerId) return false;
  if (hit.piece && hit.piece.state !== 0) return false;
  if (proj.age < proj.armTime || proj.dist < proj.minArmDistance) return false;
  return true;
}
