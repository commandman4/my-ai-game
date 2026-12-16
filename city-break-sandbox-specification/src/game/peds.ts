// @ts-nocheck
// Crowd AI (Section 7.2): 4 explicit states (WANDER / STARTLE / FLEE / DOWN), 1.8 m human scale.
// Pedestrians walk sidewalks, startle briefly on nearby blasts, then flee directly away from last blast.
// Neutral arcade tone, zero gore.
import * as THREE from 'three';
import { bus, rnd, clamp, genRng, G } from './core';
import { SCALE_TABLE, WORLD } from './config';
import { city } from './city';
import { addStat } from './stats';

const N = 160;
const H = SCALE_TABLE.humanH; // 1.8 m
const W_PED = SCALE_TABLE.humanW; // 0.55 m
const geo = new THREE.BoxGeometry(1, 1, 1);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();

export const peds: any = {
  list: [] as any[], mesh: null as THREE.InstancedMesh,
  init(scene: THREE.Scene) {
    peds.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), N);
    peds.mesh.frustumCulled = false; peds.mesh.castShadow = true;
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      c.setHSL(genRng(), 0.48, 0.52); peds.mesh.setColorAt(i, c);
    }
    scene.add(peds.mesh);
    peds.spawn();
  },
  spawn() {
    peds.list.length = 0;
    const roads = city.roads.filter((r) => r.district !== 'industrial' && r.district !== 'airport' && r.b - r.a > 26);
    if (!roads.length) return;
    for (let i = 0; i < N; i++) {
      let r = roads[0], t = r.a + 12, side = 1, x = 0, z = 0;
      for (let tries = 0; tries < 25; tries++) {
        r = roads[Math.floor(genRng() * roads.length)];
        t = r.a + 12 + genRng() * (r.b - r.a - 24);
        side = genRng() < 0.5 ? -1 : 1;
        const off = (r.w / 2 + 1.2) * side;
        x = r.axis === 'x' ? t : r.c + off;
        z = r.axis === 'x' ? r.c + off : t;
        if (!city.inWater(x, z)) break;
      }
      peds.list.push({
        road: r, t, side, dir: genRng() < 0.5 ? 1 : -1,
        x, y: H * 0.5, z, vx: 0, vy: 0, vz: 0,
        fleeX: 0, fleeZ: 0,
        state: 'WANDER', // WANDER | STARTLE | FLEE | DOWN (plus internal airborne flag)
        airborne: false,
        timer: 0, rot: r.axis === 'x' ? Math.PI / 2 : 0, tumble: 0, blend: 0, spd: 1.2 + genRng() * 0.65,
      });
    }
    peds.sync();
  },
  sync() {
    if (!peds.mesh) return;
    for (let i = 0; i < peds.list.length; i++) {
      const p = peds.list[i];
      const lying = p.state === 'DOWN';
      _p.set(p.x, p.y, p.z); _e.set(lying ? p.tumble : 0, p.rot, 0, 'YXZ'); _q.setFromEuler(_e);
      _s.set(W_PED, H, W_PED);
      _m.compose(_p, _q, _s);
      peds.mesh.setMatrixAt(i, _m);
    }
    peds.mesh.instanceMatrix.needsUpdate = true;
  },
  sidewalkPos(p, out) {
    const r = p.road, off = (r.w / 2 + 1.2) * p.side;
    if (r.axis === 'x') { out.x = p.t; out.z = r.c + off; } else { out.z = p.t; out.x = r.c + off; }
  },
  update(dt: number) {
    if (dt <= 0) return;
    const lim = WORLD.bounds - 8;
    for (let i = 0; i < peds.list.length; i++) {
      const p = peds.list[i];
      if (p.state === 'WANDER') {
        p.t += p.dir * p.spd * dt;
        const lo = p.road.a + 10, hi = p.road.b - 10;
        if (p.t > hi || p.t < lo) { p.dir = -p.dir; p.t = clamp(p.t, lo, hi); }
        peds.sidewalkPos(p, _p);
        if (p.blend > 0) {
          p.blend = Math.max(0, p.blend - dt * 1.1);
          const k = Math.min(1, dt * 3.5);
          const nx = p.x + (_p.x - p.x) * k, nz = p.z + (_p.z - p.z) * k;
          if (!city.inWater(nx, nz)) { p.rot = Math.atan2(nx - p.x, nz - p.z); p.x = nx; p.z = nz; }
        } else {
          p.x = _p.x; p.z = _p.z;
          p.rot = p.road.axis === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (p.dir > 0 ? 0 : Math.PI);
        }
        p.y = H * 0.5; p.tumble = 0;
      } else if (p.state === 'STARTLE') {
        // Brief human reaction freeze facing the blast before bolting
        p.timer -= dt;
        if (p.timer <= 0) {
          p.state = 'FLEE';
          p.timer = 4.5 + rnd() * 2.5;
        }
      } else if (p.state === 'FLEE') {
        // Run directly away from last blast, steering away from harbour/river water
        const sp = 6.2;
        const nx = clamp(p.x + p.fleeX * sp * dt, -lim, lim);
        const nz = clamp(p.z + p.fleeZ * sp * dt, -lim, lim);
        if (!city.inWater(nx, nz)) {
          p.x = nx; p.z = nz;
        } else if (!city.inWater(nx, p.z)) {
          p.x = nx; p.fleeZ = -p.fleeZ;
        } else if (!city.inWater(p.x, nz)) {
          p.z = nz; p.fleeX = -p.fleeX;
        } else {
          p.fleeX = -p.fleeX; p.fleeZ = -p.fleeZ;
        }
        p.rot = Math.atan2(p.fleeX, p.fleeZ);
        p.y = H * 0.5 + Math.abs(Math.sin(G.time * 14 + i)) * 0.14;
        p.timer -= dt;
        if (p.timer <= 0) {
          p.state = 'WANDER';
          p.y = H * 0.5;
          const lo = p.road.a + 10, hi = p.road.b - 10;
          p.t = clamp(p.road.axis === 'x' ? p.x : p.z, lo, hi);
          p.blend = 1;
        }
      } else if (p.state === 'DOWN') {
        if (p.airborne) {
          // Physics audit (Appendix F): thrown pedestrians fall under true Earth gravity
          p.vy -= 9.81 * dt; p.x = clamp(p.x + p.vx * dt, -lim, lim); p.y += p.vy * dt; p.z = clamp(p.z + p.vz * dt, -lim, lim);
          p.tumble += dt * 9;
          if (p.y <= 0.3) { p.y = 0.3; p.airborne = false; p.timer = 3.0; p.tumble = Math.PI / 2; }
        } else {
          p.timer -= dt;
          if (p.timer <= 0) {
            p.state = 'FLEE'; p.timer = 4.0; p.y = H * 0.5; p.tumble = 0;
            const bx = G.lastBlast?.x ?? 0, bz = G.lastBlast?.z ?? 0;
            const dx = p.x - bx, dz = p.z - bz, d = Math.hypot(dx, dz) || 1;
            p.fleeX = dx / d; p.fleeZ = dz / d;
          }
        }
      }
      const lying = p.state === 'DOWN';
      _p.set(p.x, p.y, p.z); _e.set(lying ? p.tumble : 0, p.rot, 0, 'YXZ'); _q.setFromEuler(_e);
      _s.set(W_PED, H, W_PED);
      _m.compose(_p, _q, _s);
      peds.mesh.setMatrixAt(i, _m);
    }
    peds.mesh.instanceMatrix.needsUpdate = true;
  },
  reset() { peds.spawn(); },
};

bus.on('blast', (b) => {
  let any = false;
  for (const p of peds.list) {
    const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz, p.y - b.y);
    if (d > b.radius * 2.0 + 40) continue;
    if (d < b.radius * 0.8 && !(p.state === 'DOWN' && p.airborne)) {
      const f = Math.min(14, b.power * (1 - d / (b.radius * 0.8)) * 0.1 + 3);
      p.state = 'DOWN'; p.airborne = true;
      p.vx = (dx / (d + 0.1)) * f; p.vz = (dz / (d + 0.1)) * f; p.vy = f * 0.6 + 3; p.y = Math.max(p.y, 1);
      addStat('peds'); any = true;
    } else if (p.state !== 'DOWN') {
      const inv = 1 / Math.max(0.1, Math.hypot(dx, dz));
      p.fleeX = dx * inv; p.fleeZ = dz * inv;
      if (p.state === 'WANDER') {
        p.state = 'STARTLE';
        p.timer = 0.2 + rnd() * 0.25;
        p.rot = Math.atan2(-p.fleeX, -p.fleeZ);
      } else {
        p.state = 'FLEE';
        p.timer = 5.0 + rnd() * 2.0;
      }
    }
  }
  if (any && rnd() < 0.5) bus.emit('peds', { x: b.x, z: b.z });
});
