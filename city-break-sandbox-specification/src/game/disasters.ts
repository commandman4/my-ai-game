// @ts-nocheck
// Natural disasters: sustained behaviours that you invoke but cannot aim.
import * as THREE from 'three';
import { G, rnd, rr, bus, clamp, phys } from './core';
import { fx } from './fx';
import { audio } from './audio';
import { boom, damagePiece, quakeTick, ignite, dynamicInRadius, blast } from './destruct';
import { queryStanding, W, cullPiece } from './pieces';
import { addStat } from './stats';
import { vehicles } from './vehicles';
import { weapons } from './weapons';
import { city } from './city';
import { TOOL_BY_ID } from './config';

const list: any[] = [];
export const disasters: any = {
  list,
  init(scene) { disasters.scene = scene; },
  active() { return list.length; },
  start(id: string, hit: any, mult: number) {
    addStat('weapons'); bus.emit('weapon', { id, p: mult, x: hit.point.x, z: hit.point.z });
    const fn = disasters['start_' + id];
    if (fn) fn(hit.point, mult);
  },
  start_quake(pt, m) {
    list.push({ kind: 'quake', t: 0, life: 9, m, x: pt.x, z: pt.z });
    audio.whoosh(9, 70, 0.7); bus.emit('quake', {});
  },
  start_tornado(pt, m) {
    const g = new THREE.Group();
    list.push({ kind: 'tornado', t: 0, life: 28, m, x: pt.x, z: pt.z, a: rnd() * 6.28, g, spin: 0 });
    audio.whoosh(8, 260, 0.5); bus.emit('tornado', { x: pt.x, z: pt.z });
  },
  start_volcano(pt, m) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(26 * m, 22 * m, 18), new THREE.MeshStandardMaterial({ color: 0x3e342e, roughness: 1, flatShading: true }));
    cone.position.set(pt.x, 10 * m, pt.z); cone.receiveShadow = true; cone.castShadow = true; disasters.scene.add(cone);
    boom(pt.x, 1, pt.z, 18 * m, 260 * m, { src: 'volcano', noMark: true, vertical: true });
    list.push({ kind: 'volcano', t: 0, life: 22, m, x: pt.x, z: pt.z, cone, bombs: [], acc: 0 });
    audio.explosion(2); bus.emit('volcano', { x: pt.x, z: pt.z });
  },
  start_storm(pt, m) {
    list.push({ kind: 'storm', t: 0, life: 22, m, x: pt.x, z: pt.z, acc: 0, a: rnd() * 6.28 });
    audio.whoosh(6, 200, 0.4); bus.emit('storm', { x: pt.x, z: pt.z });
  },
  start_tsunami(pt, m) {
    const wave = new THREE.Mesh(new THREE.BoxGeometry(700, 1, 16), new THREE.MeshStandardMaterial({ color: 0x2f86b8, transparent: true, opacity: 0.8, roughness: 0.2 }));
    wave.position.set(0, 0, -330); disasters.scene.add(wave);
    list.push({ kind: 'tsunami', t: 0, life: 24, m, z: -330, wave });
    audio.whoosh(12, 90, 0.8); bus.emit('tsunami', {});
  },
  update(dt: number) {
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      d.t += dt;
      const r = disasters['u_' + d.kind](d, dt);
      if (r === false || d.t > d.life) { disasters.end(d); list.splice(i, 1); }
    }
  },
  end(d) {
    if (d.cone) { /* the volcano cone stays until reset */ d.cone.userData.keep = true; disasters.keep = (disasters.keep || []).concat(d.cone); }
    if (d.wave) { disasters.scene.remove(d.wave); d.wave.geometry.dispose(); d.wave.material.dispose(); }
  },
  u_quake(d, dt) {
    const k = Math.min(1, d.t / 1.2) * (d.t > d.life - 2 ? Math.max(0, (d.life - d.t) / 2) : 1);
    quakeTick(dt, 55 * d.m * k);
    fx.rumbleAdd(0.9 * k); fx.shake(0.012 * k * d.m);
    // wake the debris a bit: shake every moving vehicle
    if (Math.floor(d.t * 8) !== Math.floor((d.t - dt) * 8)) {
      for (const v of vehicles.list) if (v.state !== 'dead' && !v.air) { vehicles.hurt(v, 1.5 * d.m, 'quake'); if (rnd() < 0.2) { v.disabled = true; v.speed = 0; } }
      fx.dust(rr(-250, 250), 0.5, rr(-250, 250), 0xb0a890, 3, 5, 4, 2, 2);
    }
  },
  u_tornado(d, dt) {
    d.a += rr(-1, 1) * dt * 0.8; d.x += Math.cos(d.a) * 10 * dt; d.z += Math.sin(d.a) * 10 * dt;
    d.x = clamp(d.x, -290, 290); d.z = clamp(d.z, -290, 290);
    d.spin += dt * 6;
    const R = 18 * d.m;
    // visible funnel
    for (let i = 0; i < 12; i++) {
      const h = rnd() * 70, rad = 3 + h * 0.28 * d.m, a = d.spin + rnd() * 6.283;
      fx.dustP.spawn(d.x + Math.cos(a) * rad, h, d.z + Math.sin(a) * rad, -Math.sin(a) * 14, 3, Math.cos(a) * 14, 1.2, 5 + h * 0.08, 0.5, 0.48, 0.45, 0.4, 0.5, 0.3, 0);
    }
    fx.rumbleAdd(0.5);
    // progressive stripping of whatever it touches
    queryStanding(d.x, 8, d.z, R, (p, dist) => {
      damagePiece(p, (130 * (1 - dist / R) + 10) * dt * (p.mass < 25 ? 2 : 1) / d.m * d.m, 'tornado', d.x, 0, d.z, 0.1);
    });
    dynamicInRadius(d.x, 15, d.z, R * 1.8, (body) => {
      const t = body.translation(), m = body.mass();
      const dx = t.x - d.x, dz = t.z - d.z, dist = Math.hypot(dx, dz) + 0.1;
      const f = m * dt;
      body.applyImpulse({ x: (-dx / dist * 10 - dz / dist * 26) * f, y: (22 + clamp(30 - t.y, 0, 30) * 0.6) * f, z: (-dz / dist * 10 + dx / dist * 26) * f }, true);
    });
    for (const v of vehicles.list) {
      if (v.state === 'dead' || v.air || v.occupied) continue;
      const dist = Math.hypot(v.pos.x - d.x, v.pos.z - d.z);
      if (dist < R) {
        if (v.bodyType !== 'dyn') { v.disabled = true; vehicles.toDynamic(v); }
        const m = v.body.mass();
        v.body.applyImpulse({ x: (-(v.pos.z - d.z) / (dist + 1)) * m * 22 * dt, y: m * 28 * dt, z: ((v.pos.x - d.x) / (dist + 1)) * m * 22 * dt }, true);
      }
    }
  },
  u_volcano(d, dt) {
    d.acc += dt;
    const top = 20 * d.m;
    fx.fire(d.x, top, d.z, 3, 8, 22, 1.6); fx.smoke(d.x, top, d.z, 2, 14, 18, 7, 0.12);
    fx.rumbleAdd(0.45); fx.flash(d.x, top + 4, d.z, 4000, 0xff6a20);
    if (d.acc > 0.28) {
      d.acc = 0;
      const a = rnd() * 6.283, sp = rr(18, 52) * Math.sqrt(d.m);
      d.bombs.push({ p: new THREE.Vector3(d.x, top, d.z), v: new THREE.Vector3(Math.cos(a) * sp, rr(40, 70), Math.sin(a) * sp) });
      audio.thump(0.3, 60);
    }
    for (let i = d.bombs.length - 1; i >= 0; i--) {
      const b = d.bombs[i];
      b.v.y -= 22 * dt; b.p.addScaledVector(b.v, dt);
      fx.glowP.spawn(b.p.x, b.p.y, b.p.z, 0, 0, 0, 0.5, 2.5, 1, 0.45, 0.1, 0.9, -0.5, 0.5, 0);
      fx.smoke(b.p.x, b.p.y, b.p.z, 1, 2, 0.5, 1.5, 0.15);
      if (b.p.y <= 1 || (b.v.y < 0 && queryHit(b.p))) {
        boom(b.p.x, Math.max(1, b.p.y), b.p.z, 7 * d.m, 70 * d.m, { src: 'volcano', fire: 0.9, quiet: i % 3 !== 0, noMark: true });
        ignite(b.p.x, Math.max(1, b.p.y), b.p.z, 'volcano');
        d.bombs.splice(i, 1);
      }
    }
  },
  u_storm(d, dt) {
    d.a += dt * 0.3; d.x += Math.cos(d.a) * 6 * dt; d.z += Math.sin(d.a) * 6 * dt;
    d.x = clamp(d.x, -280, 280); d.z = clamp(d.z, -280, 280);
    const R = 80 * d.m;
    for (let i = 0; i < 10; i++) fx.dustP.spawn(d.x + rr(-R, R) * 0.9, 130 + rr(-6, 6), d.z + rr(-R, R) * 0.9, rr(-2, 2), 0, rr(-2, 2), 2.5, 34, 0.22, 0.23, 0.27, 0.5, 0.2, 0.1, 0);
    d.acc -= dt;
    if (d.acc <= 0) {
      d.acc = rr(0.45, 1.1);
      // choose a conductive target under the cloud: tall steel/props first
      let best = null, bs = -1;
      for (let k = 0; k < 6; k++) {
        const x = d.x + rr(-R, R), z = d.z + rr(-R, R);
        queryStanding(x, 20, z, 12, (p) => { const s = p.cy + (p.conductive ? 25 : 0) + rnd() * 10; if (s > bs) { bs = s; best = p; } });
      }
      if (best) weapons.lightning(best.cx, best.cy + best.hy, best.cz, 28, 'lightning', 5, 16);
      else weapons.lightning(d.x + rr(-R, R), 0.5, d.z + rr(-R, R), 14, 'lightning', 2, 10);
    }
  },
  u_tsunami(d, dt) {
    d.z += 30 * dt;
    d.wave.position.z = d.z; d.wave.scale.y = 12 * d.m; d.wave.position.y = 6 * d.m - 2;
    d.wave.material.opacity = 0.75;
    for (let i = 0; i < 6; i++) fx.dustP.spawn(rr(-300, 300), 12 * d.m, d.z + rr(-6, 6), 0, 2, 12, 2, 7, 0.9, 0.95, 1, 0.5, 1, 0.5, 0);
    fx.rumbleAdd(0.5);
    const R = 20;
    for (let x = -290; x <= 290; x += 36) {
      queryStanding(x, 3, d.z, R, (p) => { damagePiece(p, (p.mass < 30 ? 260 : 90) * d.m * dt, 'tsunami', x, 0, d.z - 40, 0.15); });
      dynamicInRadius(x, 3, d.z, R, (body, col) => {
        const m = body.mass(), t = body.translation();
        if (t.y > 14) return;
        body.applyImpulse({ x: 0, y: m * 6 * dt, z: m * 55 * dt }, true);
        if (t.z > 320) { const pc = phys.colliderToPiece.get(col.handle); if (pc) cullPiece(pc); }
      });
    }
    for (const v of vehicles.list) if (v.state !== 'dead' && !v.air && Math.abs(v.pos.z - d.z) < 14) {
      if (v.bodyType !== 'dyn' && !v.occupied) { v.disabled = true; vehicles.toDynamic(v); }
      if (v.body && v.bodyType === 'dyn') v.body.applyImpulse({ x: 0, y: v.body.mass() * 8 * dt, z: v.body.mass() * 60 * dt }, true);
      vehicles.hurt(v, 25 * dt, 'tsunami');
    }
    if (d.z > 330) return false;
  },
  reset() {
    for (const d of list) disasters.end(d);
    list.length = 0;
    for (const c of disasters.keep || []) { disasters.scene.remove(c); c.geometry.dispose(); c.material.dispose(); }
    disasters.keep = [];
  },
};
function queryHit(p) { let h = false; queryStanding(p.x, p.y, p.z, 1.2, () => { h = true; }); return h; }
export { TOOL_BY_ID, W, blast, city };
