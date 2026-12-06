// @ts-nocheck
// A crowd, not a target: pedestrians walk, flee from blasts and get knocked around. Neutral tone, no gore.
import * as THREE from 'three';
import { bus, rnd, rr, genRng } from './core';
import { city } from './city';
import { addStat } from './stats';

const N = 110;
const geo = new THREE.BoxGeometry(1, 1, 1);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();

export const peds: any = {
  list: [] as any[], mesh: null as THREE.InstancedMesh,
  init(scene: THREE.Scene) {
    peds.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), N);
    peds.mesh.frustumCulled = false; peds.mesh.castShadow = true;
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      c.setHSL(genRng(), 0.5, 0.5); peds.mesh.setColorAt(i, c);
    }
    scene.add(peds.mesh);
    peds.spawn();
  },
  spawn() {
    peds.list.length = 0;
    const roads = city.roads.filter((r) => r.district !== 'industrial');
    for (let i = 0; i < N; i++) {
      const r = roads[Math.floor(genRng() * roads.length)];
      const t = r.a + 12 + genRng() * (r.b - r.a - 24), side = genRng() < 0.5 ? -1 : 1;
      peds.list.push({ road: r, t, side, dir: genRng() < 0.5 ? 1 : -1, x: 0, y: 0.85, z: 0, vx: 0, vy: 0, vz: 0, state: 'walk', timer: 0, rot: 0, tumble: 0, seen: false, spd: 1 + genRng() * 0.6 });
      peds.place(peds.list[i]);
    }
  },
  place(p) {
    const r = p.road, off = r.w / 2 + 1 * p.side;
    if (r.axis === 'x') { p.x = p.t; p.z = r.c + off; } else { p.z = p.t; p.x = r.c + off; }
  },
  update(dt: number) {
    for (let i = 0; i < peds.list.length; i++) {
      const p = peds.list[i];
      if (p.state === 'walk' || p.state === 'flee') {
        const sp = p.state === 'flee' ? 6 : p.spd;
        p.t += p.dir * sp * dt;
        if (p.t > p.road.b - 10 || p.t < p.road.a + 10) { p.dir = -p.dir; p.t = Math.max(p.road.a + 10, Math.min(p.road.b - 10, p.t)); }
        peds.place(p);
        if (p.state === 'flee') { p.timer -= dt; if (p.timer <= 0) p.state = 'walk'; }
        p.rot = (p.road.axis === 'x' ? (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (p.dir > 0 ? 0 : Math.PI));
        p.tumble = 0;
      } else if (p.state === 'flung') {
        p.vy -= 17 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.tumble += dt * 9;
        if (p.y <= 0.3) { p.y = 0.3; p.state = 'down'; p.timer = 3; p.tumble = Math.PI / 2; }
      } else if (p.state === 'down') {
        p.timer -= dt; if (p.timer <= 0) { p.state = 'flee'; p.timer = 4; p.y = 0.85; p.t = p.road.axis === 'x' ? p.x : p.z; p.tumble = 0; }
      }
      const lying = p.state === 'flung' || p.state === 'down';
      _p.set(p.x, p.y, p.z); _e.set(lying ? p.tumble : 0, p.rot, 0, 'YXZ'); _q.setFromEuler(_e);
      _s.set(0.5, 1.7, 0.5);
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
    if (d > b.radius * 1.6 + 25) continue;
    if (d < b.radius * 0.8 && p.state !== 'flung') {
      const f = Math.min(14, b.power * (1 - d / (b.radius * 0.8)) * 0.1 + 3);
      p.state = 'flung'; p.vx = (dx / (d + 0.1)) * f; p.vz = (dz / (d + 0.1)) * f; p.vy = f * 0.6 + 3; p.y = Math.max(p.y, 1);
      addStat('peds'); any = true;
    } else if (p.state === 'walk') {
      p.state = 'flee'; p.timer = 4 + rnd() * 2;
      const away = p.road.axis === 'x' ? dx : dz; p.dir = away >= 0 ? 1 : -1;
      if (!p.seen) { p.seen = true; addStat('peds', 0); }
    }
  }
  if (any && rnd() < 0.5) bus.emit('peds', { x: b.x, z: b.z });
  void rr;
});
