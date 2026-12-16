// Responders (3 escalation stages, belief/last-known pos, retreat, toggleable combat, zero frustum spawns)
// + Pacing Director (spectacleLocked during huge collapses so spawns never steal frame budget).
import * as THREE from 'three';
import { G, bus, rnd, clamp } from './core';
import { city } from './city';
import { vehicles } from './vehicles';
import { W } from './pieces';
import { fx } from './fx';
import { audio } from './audio';

const _frustum = new THREE.Frustum();
const _projScreen = new THREE.Matrix4();
const _pt = new THREE.Vector3();
const _zeroFocus = new THREE.Vector3();

export function isInsideCameraFrustum(x: number, y: number, z: number, camera?: THREE.PerspectiveCamera): boolean {
  if (!camera) return false;
  camera.updateMatrixWorld();
  _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_projScreen);
  return _frustum.containsPoint(_pt.set(x, y, z));
}

export const director: any = {
  heat: 0,           // 0..100 escalation metric driven by recent blasts/collapses
  stage: 0,          // 0 calm | 1 police | 2 fire & SWAT | 3 military
  spectacleLocked: false,
  lastKnown: { x: 0, z: 0, t: -999, confidence: 0 },
  units: [] as any[],
  spawnCd: 0,
  maxUnits: 6,
  frustumSpawnBlocked: 0,

  init() {
    director.reset();
  },

  reset() {
    for (const u of [...director.units]) {
      if (u.v && vehicles.list.includes(u.v)) vehicles.remove(u.v, false);
    }
    director.units.length = 0;
    director.heat = 0;
    director.stage = 0;
    director.spectacleLocked = false;
    director.lastKnown = { x: 0, z: 0, t: -999, confidence: 0 };
    director.spawnCd = 4;
    director.frustumSpawnBlocked = 0;
  },

  noteEvent(x: number, z: number, weight: number) {
    director.heat = clamp(director.heat + weight, 0, 100);
    director.lastKnown.x = x;
    director.lastKnown.z = z;
    director.lastKnown.t = G.time;
    director.lastKnown.confidence = 1.0;
    director.recomputeStage();
  },

  recomputeStage() {
    const h = director.heat;
    director.stage = h >= 68 ? 3 : h >= 36 ? 2 : h >= 14 ? 1 : 0;
  },

  // Pick a road-graph spawn point strictly OUTSIDE the camera frustum & >= 180 m from focus
  pickOffscreenSpawn(camera?: THREE.PerspectiveCamera): any {
    const nodes = city.graph.nodes;
    if (!nodes.length) return null;
    const focus = G.focus || _zeroFocus;
    const lx = director.lastKnown.x, lz = director.lastKnown.z;
    let best: any = null, bestScore = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (city.inWater(n.x, n.z)) continue;
      const dFocus = Math.hypot(n.x - focus.x, n.z - focus.z);
      if (dFocus < 180) continue;
      if (camera && isInsideCameraFrustum(n.x, 2, n.z, camera)) {
        director.frustumSpawnBlocked++;
        continue;
      }
      const dTarget = Math.hypot(n.x - lx, n.z - lz);
      if (dTarget < 120) continue;
      if (dTarget < bestScore) { bestScore = dTarget; best = n; }
    }
    return best;
  },

  spawnResponder(stage: number, camera?: THREE.PerspectiveCamera) {
    const node = director.pickOffscreenSpawn(camera);
    if (!node) return null;
    const role = stage === 1 ? 'police' : stage === 2 ? 'swat' : 'military';
    const kind = role === 'military' ? 'truck' : role === 'swat' ? 'bus' : 'car';
    const color = role === 'police' ? 0x1e4d9a : role === 'swat' ? 0x262c34 : 0x4b5c3e;
    const v = vehicles.spawn(kind, node.x, node.z, { color, yaw: 0, district: city.districtAt(node.x, node.z).id });
    v.responder = role;
    v.base = role === 'police' ? 20 : role === 'swat' ? 15 : 13;
    v.speed = v.base;
    const targetNode = city.nearestGraphNode(director.lastKnown.x, director.lastKnown.z);
    const route = city.findRoute(node.id, targetNode);
    const unit = {
      v, role, stage,
      state: 'RESPOND', // RESPOND | HOLD | ENGAGE | RETREAT
      beliefX: director.lastKnown.x,
      beliefZ: director.lastKnown.z,
      route: route && route.length >= 2 ? route : null,
      routeIdx: 1,
      fireCd: 1.2 + rnd() * 0.8,
      holdT: 0,
    };
    director.units.push(unit);
    bus.emit('responder_spawn', { role, stage, x: node.x, z: node.z });
    return unit;
  },

  update(dt: number, camera?: THREE.PerspectiveCamera) {
    if (dt <= 0) return;
    // Cool down heat & belief confidence over time
    director.heat = Math.max(0, director.heat - dt * 1.4);
    director.lastKnown.confidence = Math.max(0, director.lastKnown.confidence - dt * 0.045);
    director.recomputeStage();

    // Spectacle lock: pause ambient responder spawns while huge structural collapse is actively simulating
    director.spectacleLocked = W.awake > 220 || W.dynCount > G.budget * 0.82;

    const enabled = G.settings?.responders !== false;
    const combatOn = !!G.settings?.combat;
    const targetCount = !enabled ? 0 : director.stage === 0 ? 0 : Math.min(director.maxUnits, director.stage * 2);

    director.spawnCd -= dt;
    if (!director.spectacleLocked && enabled && director.stage > 0 && director.units.length < targetCount && director.spawnCd <= 0) {
      const spawned = director.spawnResponder(director.stage, camera);
      director.spawnCd = spawned ? 5.5 : 2.5;
    }

    const nodes = city.graph.nodes;
    for (let i = director.units.length - 1; i >= 0; i--) {
      const u = director.units[i];
      const v = u.v;
      if (!v || !vehicles.list.includes(v) || v.state === 'dead' || v.occupied) {
        director.units.splice(i, 1);
        continue;
      }
      if (v.disabled) continue;

      // Retreat check when damaged (< 35% HP) or incident has fully cooled off
      if (v.hp / v.maxHp < 0.35 || (director.stage === 0 && director.lastKnown.confidence < 0.1)) {
        u.state = 'RETREAT';
      } else if (director.lastKnown.confidence > 0.4) {
        u.beliefX = director.lastKnown.x;
        u.beliefZ = director.lastKnown.z;
      }

      if (u.state === 'RETREAT') {
        const dx = v.pos.x - u.beliefX, dz = v.pos.z - u.beliefZ;
        const d = Math.hypot(dx, dz) || 1;
        const fx_ = dx / d, fz = dz / d;
        const nx = v.pos.x + fx_ * v.base * 1.15 * dt;
        const nz = v.pos.z + fz * v.base * 1.15 * dt;
        if (!city.inWater(nx, nz)) { v.pos.x = nx; v.pos.z = nz; }
        v.yaw = Math.atan2(fx_, fz);
        v.pos.y = v.def.hy + 0.05;
        if (v.bodyType === 'dyn') vehicles.makeBody(v, 'kin');
        vehicles.apply(v);
        if (d > 520 || Math.abs(v.pos.x) > 880 || Math.abs(v.pos.z) > 880) {
          vehicles.remove(v, false);
          director.units.splice(i, 1);
        }
        continue;
      }

      const distToBelief = Math.hypot(u.beliefX - v.pos.x, u.beliefZ - v.pos.z);
      const standOff = u.role === 'police' ? 52 : u.role === 'swat' ? 64 : 78;

      if (distToBelief <= standOff) {
        u.state = combatOn && vehicles.player ? 'ENGAGE' : 'HOLD';
        u.holdT += dt;
        // Flashing emergency roof spark pulse
        if (Math.floor((G.time + i) * 4) !== Math.floor((G.time - dt + i) * 4) && fx?.sparks) {
          fx.sparks(v.pos.x, v.pos.y + v.def.hy + 0.6, v.pos.z, 1, 1.5, u.role === 'police' ? 0x4488ff : 0xff5533);
        }
        if (u.state === 'ENGAGE' && vehicles.player && vehicles.player.state === 'active') {
          u.fireCd -= dt;
          if (u.fireCd <= 0) {
            u.fireCd = u.role === 'military' ? 1.4 : 2.1;
            const pv = vehicles.player;
            if (Math.hypot(pv.pos.x - v.pos.x, pv.pos.z - v.pos.z) < 180) {
              fx.bolt(new THREE.Vector3(v.pos.x, v.pos.y + 1.8, v.pos.z), pv.pos, 0xffcc66);
              audio.gun('mg');
              vehicles.hurt(pv, u.role === 'military' ? 6 : 3, 'responder');
            }
          }
        }
      } else {
        u.state = 'RESPOND';
        let tx = u.beliefX, tz = u.beliefZ;
        if (u.route && u.route[u.routeIdx] != null && nodes[u.route[u.routeIdx]]) {
          const nd = nodes[u.route[u.routeIdx]];
          tx = nd.x; tz = nd.z;
          if (Math.hypot(tx - v.pos.x, tz - v.pos.z) < 10) {
            u.routeIdx++;
            if (u.routeIdx >= u.route.length) u.route = null;
          }
        }
        const dx = tx - v.pos.x, dz = tz - v.pos.z, d = Math.hypot(dx, dz) || 1;
        const fx_ = dx / d, fz = dz / d;
        const nx = v.pos.x + fx_ * v.base * dt;
        const nz = v.pos.z + fz * v.base * dt;
        const onBr = city.onBridge(nx, nz);
        if (!city.inWater(nx, nz) || (onBr && city.isBridgePassable(onBr.bridgeId))) {
          v.pos.x = nx; v.pos.z = nz;
          v.pos.y = (onBr ? 1.2 : 0) + v.def.hy + 0.05;
        } else {
          // Bridge broken along responder route -> recompute
          const cur = city.nearestGraphNode(v.pos.x, v.pos.z);
          const goal = city.nearestGraphNode(u.beliefX, u.beliefZ);
          u.route = city.findRoute(cur, goal);
          u.routeIdx = 1;
        }
        v.yaw = Math.atan2(fx_, fz);
        if (v.bodyType === 'dyn') vehicles.makeBody(v, 'kin');
        vehicles.apply(v);
      }
    }
  },
};

bus.on('blast', (b) => {
  if (b.power >= 35) director.noteEvent(b.x, b.z, Math.min(18, b.power / 45));
});
bus.on('building_down', (e) => {
  if (e?.b) director.noteEvent(e.b.cx, e.b.cz, 12);
});
bus.on('bridge_down', (e) => {
  if (e?.b) director.noteEvent(e.b.cx, e.b.cz, 20);
  // Immediately trigger live reroute on all active traffic commuters whose path uses the broken bridge!
  for (const v of vehicles.list) {
    if (!v.traffic || !v.route || v.state !== 'active') continue;
    vehicles.rerouteVehicle(v, false);
  }
  for (const u of director.units) {
    if (!u.v || u.v.state !== 'active') continue;
    const cur = city.nearestGraphNode(u.v.pos.x, u.v.pos.z);
    const goal = city.nearestGraphNode(u.beliefX, u.beliefZ);
    u.route = city.findRoute(cur, goal);
    u.routeIdx = 1;
  }
});
