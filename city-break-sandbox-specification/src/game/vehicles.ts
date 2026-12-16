// @ts-nocheck
// Vehicles: traffic (kinematic until hit), wrecks, the five player vehicles' bodies, damage stages.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G, phys, rnd, rr, bus, clamp, genRng } from './core';
import { CG_VEHICLE } from './groups';
import { fx } from './fx';
import { audio } from './audio';
import { boom } from './destruct';
import { addDamage, addStat, unlock } from './stats';
import { city } from './city';

const _vq = new THREE.Quaternion();
const _ve = new THREE.Euler(0, 0, 0, 'YXZ');
const pal = [0xc43b30, 0x2f6aa6, 0xe0b32a, 0xdadada, 0x3b3f46, 0x4f8f5a, 0xe07a2b, 0x8b5aa0];
const geoCache: Record<string, THREE.BufferGeometry> = {};
const matCache: Record<string, THREE.MeshStandardMaterial> = {};
const sharedUnitBox = new THREE.BoxGeometry(1, 1, 1);
const sharedBarrelCyl = new THREE.CylinderGeometry(0.14, 0.17, 4.2, 10);
const sharedSaucerDisc = new THREE.SphereGeometry(1, 24, 12);
const sharedSaucerDome = new THREE.SphereGeometry(1, 20, 12);
const sharedSaucerLamp = new THREE.SphereGeometry(0.2, 6, 6);
const sharedSightMat = new THREE.LineBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.8 });
const sharedSaucerDomeMat = new THREE.MeshStandardMaterial({ color: 0x7ee0ff, emissive: 0x2a9fc0, emissiveIntensity: 0.18, transparent: true, opacity: 0.8 });
const sharedSaucerLampMat = new THREE.MeshBasicMaterial({ color: 0xffd060 });

const getStdMat = (c: number, r = 0.6, m = 0.3) => {
  const k = `${c}_${r}_${m}`;
  return matCache[k] || (matCache[k] = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }));
};
const box = (w, h, l, y, z, col) => {
  const g = new THREE.BoxGeometry(w, h, l); g.translate(0, y, z);
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
};
export function vehGeo(kind: string, col: number) {
  const key = kind + col;
  if (geoCache[key]) return geoCache[key];
  const parts = kind === 'car'
    ? [box(2, 0.7, 4.4, -0.35, 0, col), box(1.7, 0.65, 2.3, 0.3, -0.2, 0x1d2a38), box(2.1, 0.5, 3.4, -0.65, 0, 0x15181c)]
    : kind === 'bus'
      ? [box(2.6, 2.6, 11, 0.2, 0, col), box(2.64, 0.8, 9.6, 0.55, 0, 0x1d2a38), box(2.7, 0.5, 9, -1, 0, 0x15181c)]
      : [box(2.5, 1.3, 7.4, -0.5, -0.6, col), box(2.4, 2.6, 6, 0.35, -0.8, 0xdadad4), box(2.4, 1.2, 1.6, 0.0, 3, 0x1d2a38), box(2.6, 0.5, 6, -1.4, 0, 0x15181c)];
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  geoCache[key] = g; return g;
}
const baseMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.2 });
const wreckMat = new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.9 });

const DEF: any = {
  car:    { hx: 1.05, hy: 0.9, hz: 2.2, hp: 100, dens: 0.6, value: 28000, air: false },
  bus:    { hx: 1.3, hy: 1.5, hz: 5.5, hp: 220, dens: 0.5, value: 190000, air: false },
  truck:  { hx: 1.3, hy: 1.4, hz: 3.8, hp: 170, dens: 0.6, value: 95000, air: false },
  tank:   { hx: 1.5, hy: 0.8, hz: 2.8, hp: 700, dens: 2.5, value: 4500000, air: false },
  heli:   { hx: 1.2, hy: 1.2, hz: 3.2, hp: 130, dens: 0.4, value: 12000000, air: true },
  plane:  { hx: 4, hy: 0.9, hz: 4.5, hp: 140, dens: 0.4, value: 35000000, air: true },
  saucer: { hx: 3.5, hy: 1.1, hz: 3.5, hp: 150, dens: 0.4, value: 60000000, air: true },
  gunship: { hx: 5, hy: 1.5, hz: 6, hp: 400, dens: 0.4, value: 90000000, air: true },
};

export const vehicles: any = {
  list: [] as any[], player: null as any, scene: null as THREE.Scene, nid: 1, aliveBy: {} as Record<string, number>, totalBy: {} as Record<string, number>,
  init(scene) { vehicles.scene = scene; },
  def: DEF,

  makeMesh(kind, col) {
    const g = new THREE.Group();
    if (kind === 'car' || kind === 'bus' || kind === 'truck') {
      const m = new THREE.Mesh(vehGeo(kind, col), baseMat); m.castShadow = true; g.add(m); g.userData.body = m;
    } else {
      const M = getStdMat;
      const add = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
      const B = sharedUnitBox;
      const sc = (m, x, y, z) => { m.scale.set(x, y, z); return m; };
      if (kind === 'tank') {
        const olive = M(0x55633f, 0.8, 0.1), dk = M(0x2a2e26, 0.9, 0);
        sc(add(B, olive, 0, 0.15, 0), 2.4, 0.9, 5.2); sc(add(B, dk, -1.35, -0.2, 0), 0.6, 0.8, 5.6); sc(add(B, dk, 1.35, -0.2, 0), 0.6, 0.8, 5.6);
        const tur = new THREE.Group(); tur.position.y = 0.95; g.add(tur); g.userData.turret = tur;
        sc(add(B, olive, 0, 0.1, -0.2, tur), 1.9, 0.8, 2.4);
        const barrel = add(sharedBarrelCyl, dk, 0, 0.2, 2.6, tur); barrel.rotation.x = Math.PI / 2;
        g.userData.sight = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]), sharedSightMat);
        g.userData.sight.frustumCulled = false; g.userData.sight.visible = false; vehicles.scene.add(g.userData.sight);
      } else if (kind === 'heli') {
        const body = M(0x3e4a3a, 0.6, 0.3);
        sc(add(B, body, 0, 0, 0), 2, 2, 4.6); sc(add(B, body, 0, 0.3, -4), 0.5, 0.5, 4.2); sc(add(B, M(0x22303a, 0.2, 0.6), 0, 0.3, 1.6), 1.7, 1.1, 1.4);
        sc(add(B, M(0x222222), 0, 1.35, 0), 0.4, 0.5, 0.4);
        const rot = new THREE.Group(); rot.position.y = 1.7; g.add(rot); g.userData.rotor = rot;
        sc(add(B, M(0x191919), 0, 0, 0, rot), 9, 0.08, 0.35); sc(add(B, M(0x191919), 0, 0, 0, rot), 0.35, 0.08, 9);
        sc(add(B, body, 1.1, -1.1, 0.4), 0.2, 0.2, 3); sc(add(B, body, -1.1, -1.1, 0.4), 0.2, 0.2, 3);
      } else if (kind === 'plane') {
        const f = M(0xcfd5da, 0.4, 0.5), r = M(0xb83a2e, 0.5, 0.3);
        sc(add(B, f, 0, 0, 0), 1.3, 1.3, 9); sc(add(B, f, 0, -0.1, 0.5), 11, 0.18, 2.6); sc(add(B, r, 0, 0.9, -4), 0.2, 2, 1.8); sc(add(B, f, 0, 0.2, -4), 4, 0.15, 1.4);
        sc(add(B, M(0x22303a, 0.2, 0.6), 0, 0.7, 1.8), 0.9, 0.5, 1.8);
      } else if (kind === 'saucer') {
        const s = add(sharedSaucerDisc, M(0x9aa8b6, 0.25, 0.8), 0, 0, 0); s.scale.set(3.6, 0.9, 3.6);
        const d = add(sharedSaucerDome, sharedSaucerDomeMat, 0, 0.6, 0); d.scale.set(1.5, 1.2, 1.5);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; add(sharedSaucerLamp, sharedSaucerLampMat, Math.cos(a) * 3.2, -0.1, Math.sin(a) * 3.2); }
      } else if (kind === 'gunship') {
        const f = M(0x4a5058, 0.5, 0.5);
        sc(add(B, f, 0, 0, 0), 2.6, 2.2, 13); sc(add(B, f, 0, -0.2, 0), 17, 0.25, 3.2); sc(add(B, M(0xa83a2e), 0, 1.6, -5.5), 0.3, 2.4, 2.4); sc(add(B, f, 0, 0.3, -5.6), 6, 0.2, 1.8);
        sc(add(B, M(0x111111), -1.8, -1, 1), 0.6, 0.6, 3);
      }
    }
    vehicles.scene.add(g);
    return g;
  },

  spawn(kind: string, x: number, z: number, opt: any = {}) {
    const d = DEF[kind];
    const col = opt.color ?? pal[Math.floor(rnd() * pal.length)];
    const y = opt.y ?? (kind === 'heli' ? 28 : kind === 'plane' ? 80 : kind === 'saucer' ? 45 : kind === 'gunship' ? 140 : d.hy + 0.05);
    const v: any = {
      id: vehicles.nid++, kind, def: d, air: d.air, group: vehicles.makeMesh(kind, col), hp: d.hp, maxHp: d.hp, stage: 0, state: 'active', dyingT: 0,
      disabled: false, occupied: false, ai: opt.ai || null, pos: new THREE.Vector3(x, y, z), yaw: opt.yaw ?? rnd() * 6.28, speed: 0, vy: 0,
      road: opt.road ?? null, dir: 1, lane: 0, district: opt.district || (city.districtAt(x, z).id), body: null, collider: null, bodyType: 'none',
      traffic: !!opt.traffic, sliceHit: false, lastSrc: '', age: 0, tilt: 0, pitch: 0, roll: 0, ang: rnd() * 6.28, value: d.value, burnT: 0,
    };
    v.group.userData.v = v;
    vehicles.makeBody(v, v.air || opt.traffic ? 'kin' : 'dyn');
    vehicles.list.push(v);
    if (opt.traffic) { vehicles.aliveBy[v.district] = (vehicles.aliveBy[v.district] || 0) + 1; vehicles.totalBy[v.district] = vehicles.aliveBy[v.district]; }
    vehicles.apply(v);
    return v;
  },

  makeBody(v, type) {
    const R = phys.R, w = phys.world, d = v.def;
    if (v.body) { phys.colliderToVehicle.delete(v.collider.handle); w.removeRigidBody(v.body); }
    _ve.set(v.pitch || 0, v.yaw, v.roll || 0, 'YXZ');
    _vq.setFromEuler(_ve);
    let desc = type === 'kin' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic();
    desc.setTranslation(v.pos.x, v.pos.y, v.pos.z).setRotation({ x: _vq.x, y: _vq.y, z: _vq.z, w: _vq.w });
    if (type === 'dyn') { desc.setLinearDamping(0.15).setAngularDamping(1.4); if (v.kind === 'tank') desc.enabledRotations(false, true, false); }
    const body = w.createRigidBody(desc);
    const cd = R.ColliderDesc.cuboid(d.hx, d.hy, d.hz).setDensity(d.dens).setFriction(0.6).setRestitution(0.1).setCollisionGroups(CG_VEHICLE);
    v.collider = w.createCollider(cd, body); v.body = body; v.bodyType = type;
    phys.colliderToVehicle.set(v.collider.handle, v);
  },
  toDynamic(v) {
    if (v.bodyType === 'dyn') return;
    vehicles.makeBody(v, 'dyn');
  },
  apply(v) {
    v.group.position.copy(v.pos);
    v.group.rotation.set(v.pitch || 0, v.yaw, v.roll || 0, 'YXZ');
    if (v.bodyType === 'kin') v.body.setNextKinematicTranslation(v.pos);
    if (v.bodyType === 'kin') { const q = v.group.quaternion; v.body.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w }); }
  },
  markTrafficGone(v) {
    if (!v.traffic) return;
    v.traffic = false;
    vehicles.aliveBy[v.district] = Math.max(0, (vehicles.aliveBy[v.district] || 0) - 1);
    if (vehicles.aliveBy[v.district] <= 0 && vehicles.totalBy[v.district] > 0) unlock('cleartraffic');
  },
  remove(v, countTraffic = false) {
    if (countTraffic) vehicles.markTrafficGone(v);
    if (v.body) { phys.colliderToVehicle.delete(v.collider.handle); phys.world.removeRigidBody(v.body); v.body = null; v.collider = null; }
    vehicles.scene.remove(v.group);
    if (v.group.userData.sight) {
      vehicles.scene.remove(v.group.userData.sight);
      v.group.userData.sight.geometry.dispose();
      v.group.userData.sight = null;
    }
    const i = vehicles.list.indexOf(v); if (i >= 0) vehicles.list.splice(i, 1);
    if (vehicles.player === v) bus.emit('eject', v);
  },

  initTraffic() {
    const rg = genRng;
    const roads = city.roads;
    const make = (kind, n) => {
      for (let i = 0; i < n; i++) {
        let r = null, t = 0, dir = 1, lane = 0, x = 0, z = 0;
        for (let tries = 0; tries < 20; tries++) {
          const cand = roads[Math.floor(rg() * roads.length)];
          if (cand.b - cand.a <= 30) continue;
          const ct = cand.a + 15 + rg() * (cand.b - cand.a - 30);
          const cd = rg() < 0.5 ? 1 : -1, cl = cd * cand.w * 0.22;
          const cx = cand.axis === 'x' ? ct : cand.c + cl, cz = cand.axis === 'x' ? cand.c + cl : ct;
          if (!city.inWater(cx, cz)) { r = cand; t = ct; dir = cd; lane = cl; x = cx; z = cz; break; }
        }
        if (!r) continue;
        const v = vehicles.spawn(kind, x, z, { traffic: true, road: r, yaw: 0, district: r.district });
        v.dir = dir; v.lane = lane; v.t = t; v.speed = 9 + rg() * 6; v.base = v.speed;
        v.aiState = 'CRUISE'; v.fleeT = 0; v.route = null; v.routeIdx = 0; v.goalNode = -1; v.reroutes = 0;
        vehicles.driveTraffic(v, 0);
      }
    };
    make('car', 42); make('bus', 4); make('truck', 5);
    // Dedicated river-crossing graph commuters (cross the 7 Riverford bridges & reroute when destroyed!)
    const { northNodes, southNodes } = city.graph;
    if (northNodes?.length && southNodes?.length) {
      for (let bi = 0; bi < northNodes.length; bi++) {
        const na = northNodes[bi], sb = southNodes[(bi + 1) % southNodes.length];
        if (na < 0 || sb < 0) continue;
        const n0 = city.graph.nodes[na];
        const v = vehicles.spawn(bi % 3 === 0 ? 'truck' : 'car', n0.x + 3.2, n0.z, { traffic: true, yaw: 0, district: 'riverford' });
        v.base = 12 + (bi % 3) * 2; v.speed = v.base;
        v.aiState = 'CRUISE'; v.fleeT = 0; v.reroutes = 0;
        v.fromNode = na; v.goalNode = sb;
        v.route = city.findRoute(na, sb); v.routeIdx = 1;
        vehicles.apply(v);
      }
    }
    vehicles.spawn('heli', -120, -140, { ai: 'patrol', y: 55 });
    vehicles.spawn('heli', 0, -560, { ai: 'patrol', y: 95 });
  },
  // Recompute path for a graph vehicle (used on destination arrival & when a bridge breaks)
  rerouteVehicle(v: any, pickNewGoal = false) {
    const nodes = city.graph.nodes;
    if (!nodes.length) return false;
    const start = city.nearestGraphNode(v.pos.x, v.pos.z);
    if (pickNewGoal || v.goalNode < 0 || v.goalNode === start) {
      // Alternate north/south bank to keep steady bridge traffic
      const { northNodes, southNodes } = city.graph;
      const onNorth = v.pos.z < 410;
      const pool = (onNorth ? southNodes : northNodes).filter((id: number) => id >= 0);
      v.goalNode = pool.length ? pool[Math.floor(rnd() * pool.length)] : Math.floor(rnd() * nodes.length);
    }
    const path = city.findRoute(start, v.goalNode);
    if (!path || path.length < 2) {
      v.route = null;
      v.aiState = 'STOPPED';
      v.speed = 0;
      return false;
    }
    v.route = path;
    v.routeIdx = 1;
    v.reroutes = (v.reroutes || 0) + 1;
    if (v.aiState === 'STOPPED') v.aiState = 'CRUISE';
    return true;
  },
  // Compute 2-second time headway gap to nearest vehicle ahead in the same lane/direction (D6)
  headwayLimit(v: any, fx_: number, fz: number): { targetSpd: number; blocked: boolean } {
    const base = v.base || 10;
    const minStop = 6.0;
    const headwayDist = Math.max(minStop + 2, Math.abs(v.speed) * 2.0 + 3.5);
    let minD = Infinity;
    let leadSpd = base;
    for (let i = 0; i < vehicles.list.length; i++) {
      const q = vehicles.list[i];
      if (q === v || q.air) continue;
      const dx = q.pos.x - v.pos.x, dz = q.pos.z - v.pos.z;
      const along = dx * fx_ + dz * fz;
      if (along <= 0.5 || along > headwayDist) continue;
      const lat = Math.abs(-dx * fz + dz * fx_);
      if (lat > 3.2) continue;
      if (along < minD) { minD = along; leadSpd = q.state === 'dead' || q.disabled ? 0 : Math.abs(q.speed || 0); }
    }
    if (minD === Infinity) return { targetSpd: base, blocked: false };
    if (minD <= minStop) return { targetSpd: 0, blocked: true };
    const frac = clamp((minD - minStop) / Math.max(1, headwayDist - minStop), 0, 1);
    return { targetSpd: Math.min(base, leadSpd * 0.9 + base * frac * 0.5), blocked: true };
  },
  driveTraffic(v, dt) {
    const degr = v.stage >= 1 ? 0.55 : 1;
    // Check recent blast panic -> FLEE state
    if (G.lastBlast && G.time - G.lastBlast.t < 6 && G.lastBlast.power > 30) {
      const db = Math.hypot(v.pos.x - G.lastBlast.x, v.pos.z - G.lastBlast.z);
      if (db < 85) v.fleeT = Math.max(v.fleeT || 0, 4.5);
    }
    if (v.fleeT > 0) v.fleeT = Math.max(0, v.fleeT - dt);

    // Graph-routed commuter mode (uses road graph + 7 Riverford bridge edges)
    if (v.route && v.route.length >= 2) {
      const nodes = city.graph.nodes;
      const prevNode = nodes[v.route[Math.max(0, v.routeIdx - 1)]];
      const nextId = v.route[v.routeIdx];
      const nextNode = nodes[nextId];
      if (!nextNode) { vehicles.rerouteVehicle(v, true); return; }
      // Check if upcoming segment crosses a broken bridge -> instant live reroute!
      if (prevNode && ((prevNode.z < 370 && nextNode.z > 450) || (prevNode.z > 450 && nextNode.z < 370))) {
        const br = city.bridges.find((b: any) => Math.abs(b.x - prevNode.x) < 12);
        if (br && !city.isBridgePassable(br.bridgeId)) {
          if (!city.inRiver(v.pos.x, v.pos.z)) {
            vehicles.rerouteVehicle(v, false);
            return;
          }
        }
      }
      const dx = nextNode.x - v.pos.x, dz = nextNode.z - v.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 4.5) {
        v.routeIdx++;
        if (v.routeIdx >= v.route.length) {
          const oldStart = v.fromNode;
          v.fromNode = v.goalNode;
          v.goalNode = oldStart >= 0 ? oldStart : -1;
          vehicles.rerouteVehicle(v, true);
        }
        return;
      }
      const fx_ = dx / dist, fz = dz / dist;
      const hw = vehicles.headwayLimit(v, fx_, fz);
      let desired = (v.fleeT > 0 ? v.base * 1.55 : v.base) * degr;
      if (hw.blocked) {
        desired = Math.min(desired, hw.targetSpd);
        v.aiState = desired < 0.4 ? 'YIELD' : 'FOLLOW';
      } else {
        v.aiState = v.fleeT > 0 ? 'FLEE' : 'CRUISE';
      }
      v.speed += (desired - v.speed) * Math.min(1, dt * 4.5);
      v.pos.x += fx_ * v.speed * dt;
      v.pos.z += fz * v.speed * dt;
      v.yaw = Math.atan2(fx_, fz);
      const onBr = city.onBridge(v.pos.x, v.pos.z);
      v.pos.y = (onBr ? 1.2 : 0) + v.def.hy + 0.05;
      return;
    }

    // Stopped vehicle (e.g. all 7 bridges destroyed and trapped trying to cross)
    if (!v.road) {
      v.aiState = 'STOPPED';
      v.speed = 0;
      return;
    }

    // Standard district road patrol w/ 5-state machine & 2-second headway
    const r = v.road;
    const fx_ = r.axis === 'x' ? v.dir : 0;
    const fz  = r.axis === 'x' ? 0 : v.dir;
    if (v.fleeT > 0 && G.lastBlast) {
      const away = r.axis === 'x' ? (v.pos.x - G.lastBlast.x) : (v.pos.z - G.lastBlast.z);
      if (away * v.dir < -5) { v.dir = -v.dir; v.lane = -v.lane; }
    }
    const hw = vehicles.headwayLimit(v, r.axis === 'x' ? v.dir : 0, r.axis === 'x' ? 0 : v.dir);
    let desired = (v.fleeT > 0 ? (v.base || 10) * 1.5 : (v.base || 10)) * degr;
    if (hw.blocked) {
      desired = Math.min(desired, hw.targetSpd);
      v.aiState = desired < 0.4 ? 'YIELD' : 'FOLLOW';
    } else {
      v.aiState = v.fleeT > 0 ? 'FLEE' : 'CRUISE';
    }
    v.speed = dt > 0 ? v.speed + (desired - v.speed) * Math.min(1, dt * 4.5) : desired;
    v.t += v.dir * v.speed * dt;
    if (v.t > r.b - 12 || v.t < r.a + 12) { v.dir = -v.dir; v.lane = -v.lane; v.t = clamp(v.t, r.a + 12, r.b - 12); }
    if (r.axis === 'x') { v.pos.x = v.t; v.pos.z = r.c + v.lane; v.yaw = v.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
    else { v.pos.z = v.t; v.pos.x = r.c + v.lane; v.yaw = v.dir > 0 ? 0 : Math.PI; }
    v.pos.y = v.def.hy + 0.05;
    void fx_; void fz;
  },

  // ---- damage ----
  hurt(v, amount, src = '') {
    if (v.state === 'dead' || v.state === 'dying' || amount <= 0) return;
    v.hp -= amount; v.lastSrc = src || v.lastSrc;
    const f = v.hp / v.maxHp;
    v.stage = f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
    if (v.hp <= 0) { v.state = 'dying'; v.dyingT = v.occupied ? 2.2 : 1.4; v.stage = 3; if (v.occupied) audio.beep(1000, 0.4); }
  },
  destroy(v) {
    if (v.state === 'dead') return;
    v.state = 'dead';
    const p = v.pos;
    const big = v.def.hp > 300 ? 2.2 : v.air ? 1.6 : 1;
    boom(p.x, p.y, p.z, 7 * big, 55 * big, { src: 'vehicle', noMark: v.air, fire: 0.5 });
    addStat('vehicles');
    addDamage(v.value);
    vehicles.markTrafficGone(v);
    if (v.kind === 'heli' && (v.lastSrc === 'tank' || v.lastSrc === 'tank-mg')) unlock('tankheli');
    if (v.sliceHit && v.kind !== 'tank') unlock('secret_slice');
    bus.emit('vehicle_down', { v, src: v.lastSrc });
    if (v.group.userData.sight) v.group.userData.sight.visible = false;
    v.group.userData.body && (v.group.userData.body.material = wreckMat);
    v.group.traverse((o) => { if (o.isMesh && o !== v.group.userData.body) o.material = wreckMat; });
    if (v.occupied) bus.emit('eject', v);
    vehicles.toDynamic(v);
    v.body.applyImpulse({ x: rr(-1, 1) * 6 * v.body.mass(), y: 9 * v.body.mass(), z: rr(-1, 1) * 6 * v.body.mass() }, true);
    v.body.applyTorqueImpulse({ x: rr(-1, 1) * v.body.mass() * 3, y: 0, z: rr(-1, 1) * v.body.mass() * 3 }, true);
    v.disabled = true; v.wreckT = 0; v.air = false;
    const wrecks = vehicles.list.filter((q) => q.state === 'dead');
    if (wrecks.length > 24) vehicles.remove(wrecks[0]);
  },
  emp(x, z, r) {
    let n = 0;
    for (const v of vehicles.list) {
      if (v.state === 'dead' || Math.hypot(v.pos.x - x, v.pos.z - z) > r) continue;
      v.disabled = true; v.speed = 0; n++;
      if (v.air) { v.air = false; v.falling = true; vehicles.toDynamic(v); v.empFall = true; if (v.occupied) bus.emit('eject', v); }
      fx.sparks(v.pos.x, v.pos.y + 1, v.pos.z, 8, 8, 0x66ccff);
    }
    return n;
  },
  zap(v, src) { vehicles.hurt(v, v.def.hp * 0.45, src); v.disabled = true; v.speed = 0; fx.sparks(v.pos.x, v.pos.y + 1, v.pos.z, 10, 10, 0xcfe0ff); },
  nearest(x, z, r, used) {
    let best = null, bd = r;
    for (const v of vehicles.list) { if (used.has(v) || v.state === 'dead') continue; const d = Math.hypot(v.pos.x - x, v.pos.z - z); if (d < bd) { bd = d; best = v; } }
    return best;
  },
  anyNear(x, y, z, r) {
    for (const v of vehicles.list) {
      if (v.state === 'dead' || v.air) continue;
      if (Math.abs(v.pos.y - y) < v.def.hy + 3.5 && Math.hypot(v.pos.x - x, v.pos.z - z) < r) return true;
    }
    return false;
  },
  pullTo(x, y, z, R, dt, eat) {
    for (const v of [...vehicles.list]) {
      if (!vehicles.list.includes(v)) continue;
      if (v.state === 'dead' && !v.body) continue;
      const dx = x - v.pos.x, dy = y - v.pos.y, dz = z - v.pos.z, d = Math.hypot(dx, dy, dz);
      if (d > R) continue;
      if (d < eat) {
        if (v.state !== 'dead') { vehicles.hurt(v, 9999, 'blackhole'); if (v.state === 'dying') vehicles.destroy(v); }
        vehicles.remove(v, true);
        continue;
      }
      if (v.bodyType !== 'dyn') { if (v.occupied) continue; v.disabled = true; vehicles.toDynamic(v); v.air = false; }
      const m = v.body.mass(), f = m * (30 + 500 / (d + 6)) * dt;
      v.body.applyImpulse({ x: (dx / d) * f, y: (dy / d) * f + m * 17 * dt, z: (dz / d) * f }, true);
    }
  },
  laserHit(x, z, r, dt) { for (const v of vehicles.list) if (v.state !== 'dead' && Math.hypot(v.pos.x - x, v.pos.z - z) < r + 2) vehicles.hurt(v, 400 * dt, 'laser'); },
  clearAll() {
    for (const v of [...vehicles.list]) vehicles.remove(v, false);
    vehicles.aliveBy = {}; vehicles.totalBy = {}; vehicles.player = null;
  },
  update(dt) {
    for (let i = vehicles.list.length - 1; i >= 0; i--) {
      const v = vehicles.list[i];
      if (!v) continue;
      v.age += dt;
      if (v.traffic && v.state === 'active' && !v.disabled && v.bodyType === 'kin' && !v.occupied) { vehicles.driveTraffic(v, dt); vehicles.apply(v); }
      else if (v.ai === 'patrol' && v.state === 'active' && !v.disabled && !v.occupied && v.bodyType === 'kin') {
        v.ang += dt * 0.12; const cx = -150, cz = -150;
        const nx = cx + Math.cos(v.ang + v.id) * 110, nz = cz + Math.sin(v.ang + v.id) * 110;
        v.yaw = Math.atan2(nx - v.pos.x, nz - v.pos.z); v.pos.x = nx; v.pos.z = nz; v.roll = 0.15;
        vehicles.apply(v);
      }
      if (v.bodyType === 'dyn' && v.body) {
        if (!v.body.isSleeping() || v.occupied) {
          const t = v.body.translation(), q = v.body.rotation();
          v.pos.set(t.x, t.y, t.z); v.group.position.set(t.x, t.y, t.z); v.group.quaternion.set(q.x, q.y, q.z, q.w);
          if (t.y < -20) { vehicles.remove(v, true); continue; }
        }
      }
      if (v.group.userData.rotor && v.state !== 'dead') v.group.userData.rotor.rotation.y += dt * (v.falling ? 4 : 30);
      // visible damage stages
      if (v.state !== 'dead') {
        if (v.stage >= 1 && rnd() < 0.5) fx.smoke(v.pos.x, v.pos.y + 1.5, v.pos.z, 1, 2.2, 3.5, 2.5, 0.12);
        if (v.stage >= 2) fx.fire(v.pos.x, v.pos.y + 1, v.pos.z, 1, 1.6, 3, 0.7);
      } else {
        v.wreckT += dt;
        if (v.wreckT < 40) { if (rnd() < 0.15) fx.smoke(v.pos.x, v.pos.y + 1, v.pos.z, 1, 2.5, 3, 3, 0.1); }
      }
      if (v.state === 'dying') { v.dyingT -= dt; if (rnd() < 0.4) fx.fire(v.pos.x, v.pos.y + 1, v.pos.z, 2, 2, 4, 0.6); if (v.dyingT <= 0) vehicles.destroy(v); }
      if (v.falling && v.bodyType === 'dyn' && v.body && v.state === 'active') {
        const vel = v.body.linvel();
        if (v.pos.y < v.def.hy + 1.2 && vel.y > -1) { v.falling = false; vehicles.hurt(v, 9999, v.empFall ? 'emp' : 'crash'); }
      }
    }
  },
  bodyPos(v) { return v.pos; },
};

// explosions damage and launch vehicles
bus.on('blast', (b) => {
  for (const v of vehicles.list) {
    if (v.state === 'dead') continue;
    if (b.ownerId != null && v.id === b.ownerId && !b.allowSelfDamage) continue;
    const dx = v.pos.x - b.x, dy = v.pos.y - b.y, dz = v.pos.z - b.z, d = Math.hypot(dx, dy, dz);
    if (d > b.radius * 1.1) continue;
    const f = Math.pow(Math.max(0, 1 - d / (b.radius * 1.1)), 1.1);
    let dmg = b.power * f * 0.9;
    if (v.kind === 'tank' && !['nuke', 'blackhole', 'meteor'].includes(b.src)) dmg *= 0.12;
    if (v.occupied && b.src === v.ownSrc) dmg *= 0.2; // own weapons barely hurt you
    vehicles.hurt(v, dmg, b.src);
    if (v.state !== 'dead' && f > 0.12 && !v.air && v.kind !== 'tank' && !v.occupied) {
      vehicles.toDynamic(v); v.disabled = true;
      const m = v.body.mass(), k = clamp(b.power * f * 0.07, 3, 26);
      const l = d || 1;
      v.body.applyImpulse({ x: (dx / l) * m * k, y: (dy / l) * m * k * 0.5 + m * k * 0.7, z: (dz / l) * m * k }, true);
      v.body.applyTorqueImpulse({ x: rr(-1, 1) * m * k * 0.4, y: rr(-1, 1) * m * k * 0.3, z: rr(-1, 1) * m * k * 0.4 }, true);
    }
  }
});
bus.on('debris', (e) => {
  for (const v of vehicles.list) {
    if (v.state === 'dead') continue;
    if (Math.abs(v.pos.x - e.x) < 3.2 + v.def.hz * 0.6 && Math.abs(v.pos.z - e.z) < 3.2 + v.def.hz * 0.6 && Math.abs(v.pos.y - e.y) < 3.5) {
      if (e.p.b.sliced > 0 && G.time - e.p.b.sliced < 25) v.sliceHit = true;
      const dmg = (e.e * 3 + 10) * (v.kind === 'tank' ? 0.12 : 1);
      vehicles.hurt(v, dmg, 'debris');
    }
  }
});
