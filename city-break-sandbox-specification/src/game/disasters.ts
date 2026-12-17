// @ts-nocheck
// Natural disasters: sustained behaviours that you invoke but cannot aim.
import * as THREE from 'three';
import { rnd, rr, bus, clamp, phys } from './core';
import { PROJECTILE_GRAVITY } from './v6';
import { CG_WORLD } from './groups';
import { fx } from './fx';
import { audio } from './audio';
import { boom, damagePiece, quakeTick, ignite, quenchWave, dynamicInRadius } from './destruct';
import { queryStanding, cullPiece } from './pieces';
import { addStat } from './stats';
import { vehicles } from './vehicles';
import { weapons } from './weapons';

const _seenPiece = new Set<any>();
const _seenBody = new Set<number>();

const list: any[] = [];
export const disasters: any = {
  list,
  keep: [] as any[],
  init(scene) { disasters.scene = scene; },
  active() { return list.length; },
  start(id: string, hit: any, mult: number) {
    if (weapons.saveSnap) weapons.saveSnap(false);
    addStat('weapons'); bus.emit('weapon', { id, p: mult, x: hit.point.x, z: hit.point.z });
    const fn = disasters['start_' + id];
    if (fn) fn(hit.point, mult);
  },
  start_quake(pt, m) {
    list.push({ kind: 'quake', t: 0, life: 9, m, x: pt.x, z: pt.z });
    audio.whoosh(9, 70, 0.7); bus.emit('quake', {});
  },
  start_tornado(pt, m) {
    list.push({ kind: 'tornado', t: 0, life: 28, m, x: pt.x, z: pt.z, a: rnd() * 6.28, spin: 0, pAcc: 0 });
    audio.whoosh(8, 260, 0.5); bus.emit('tornado', { x: pt.x, z: pt.z });
  },
  start_volcano(pt, m) {
    const rad = 26 * m, h = 22 * m;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 18), new THREE.MeshStandardMaterial({ color: 0x3e342e, roughness: 1, flatShading: true }));
    cone.position.set(pt.x, 10 * m, pt.z); cone.receiveShadow = true; cone.castShadow = true; disasters.scene.add(cone);
    let col = null;
    if (phys.world && phys.R?.ColliderDesc?.cone) {
      col = phys.world.createCollider(
        phys.R.ColliderDesc.cone(h * 0.5, rad).setTranslation(pt.x, 10 * m, pt.z).setFriction(0.9).setCollisionGroups(CG_WORLD)
      );
    }
    boom(pt.x, 1, pt.z, 18 * m, 260 * m, { src: 'volcano', noMark: true, vertical: true });
    list.push({ kind: 'volcano', t: 0, life: 22, m, x: pt.x, z: pt.z, cone, col, bombs: [], acc: 0, pAcc: 0 });
    audio.explosion(2); bus.emit('volcano', { x: pt.x, z: pt.z });
  },
  start_storm(pt, m) {
    // v6.7: the promised visible storm cloud now hangs over the storm and drifts with it
    const cloud = fx.stormCloud(pt.x, pt.z, 26);
    list.push({ kind: 'storm', t: 0, life: 22, m, x: pt.x, z: pt.z, acc: 0, pAcc: 0, a: rnd() * 6.28, cloud });
    audio.whoosh(6, 200, 0.4); bus.emit('storm', { x: pt.x, z: pt.z });
  },
  start_tsunami(pt, m) {
    const wave = new THREE.Mesh(new THREE.BoxGeometry(1900, 1, 20), new THREE.MeshStandardMaterial({ color: 0x2f86b8, transparent: true, opacity: 0.8, roughness: 0.2 }));
    wave.position.set(0, 0, -930); disasters.scene.add(wave);
    list.push({ kind: 'tsunami', t: 0, life: 36, m, z: -930, wave, pAcc: 0 });
    audio.whoosh(12, 90, 0.8); bus.emit('tsunami', {});
  },
  update(dt: number) {
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      d.t += dt;
      const r = disasters['u_' + d.kind](d, dt);
      if (r === false || (r !== true && d.t > d.life)) { disasters.end(d); list.splice(i, 1); }
    }
  },
  end(d) {
    if (d.cone) {
      /* the volcano cone stays until reset */
      d.cone.userData.keep = true;
      disasters.keep.push({ mesh: d.cone, col: d.col || null });
    }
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
    d.a += rr(-1, 1) * dt * 0.8; d.x += Math.cos(d.a) * 14 * dt; d.z += Math.sin(d.a) * 14 * dt;
    d.x = clamp(d.x, -860, 860); d.z = clamp(d.z, -860, 860);
    d.spin += dt * 6;
    const R = 18 * d.m;
    // visible funnel (dt-paced & scaled by fx.q())
    d.pAcc += dt;
    if (d.pAcc >= 1 / 45) {
      d.pAcc = Math.min(d.pAcc - 1 / 45, 1 / 30);
      const count = Math.ceil(12 * fx.q());
      for (let i = 0; i < count; i++) {
        const h = rnd() * 70, rad = 3 + h * 0.28 * d.m, a = d.spin + rnd() * 6.283;
        fx.dustP.spawn(d.x + Math.cos(a) * rad, h, d.z + Math.sin(a) * rad, -Math.sin(a) * 14, 3, Math.cos(a) * 14, 1.2, 5 + h * 0.08, 0.5, 0.48, 0.45, 0.4, 0.5, 0.3, 0);
      }
    }
    fx.rumbleAdd(0.5);
    // progressive stripping up the funnel column (deduped across height bands)
    _seenPiece.clear();
    for (let y = 8; y <= 56; y += 16) {
      const bandR = R + (y - 8) * 0.2 * d.m;
      queryStanding(d.x, y, d.z, bandR, (p, dist) => {
        if (_seenPiece.has(p)) return;
        _seenPiece.add(p);
        const fall = Math.max(0, 1 - dist / bandR);
        damagePiece(p, (130 * fall + 10) * dt * (p.mass < 25 ? 2 : 1) * d.m, 'tornado', d.x, y * 0.4, d.z, 0.1);
      });
    }
    _seenBody.clear();
    for (let y = 12; y <= 48; y += 24) {
      dynamicInRadius(d.x, y, d.z, R * 1.8, (body) => {
        if (_seenBody.has(body.handle)) return;
        _seenBody.add(body.handle);
        const t = body.translation(), m = body.mass();
        const dx = t.x - d.x, dz = t.z - d.z, dist = Math.hypot(dx, dz) + 0.1;
        const f = m * dt;
        body.applyImpulse({ x: (-dx / dist * 10 - dz / dist * 26) * f, y: (22 + clamp(30 - t.y, 0, 30) * 0.6) * f, z: (-dz / dist * 10 + dx / dist * 26) * f }, true);
      });
    }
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
    const erupting = d.t < d.life;
    const top = 20 * d.m;
    if (erupting) {
      d.acc += dt;
      d.pAcc += dt;
      if (d.pAcc >= 1 / 30) {
        d.pAcc = Math.min(d.pAcc - 1 / 30, 1 / 30);
        fx.fire(d.x, top, d.z, 3, 8, 22, 1.6); fx.smoke(d.x, top, d.z, 2, 14, 18, 7, 0.12);
      }
      fx.rumbleAdd(0.45); fx.flash(d.x, top + 4, d.z, 4000, 0xff6a20);
      if (d.acc > 0.28) {
        d.acc = 0;
        // Physics audit (Appendix F): lava bombs arc under true Earth gravity. Launch
        // speeds scaled by 1/sqrt(2.24) so trajectory shapes/ranges match the original
        // design envelope while g = 9.81 (was 22 m/s^2 with full-speed launches).
        const a = rnd() * 6.283, sp = rr(12, 35) * Math.sqrt(d.m);
        d.bombs.push({ p: new THREE.Vector3(d.x, top, d.z), v: new THREE.Vector3(Math.cos(a) * sp, rr(27, 47), Math.sin(a) * sp), pAcc: 0 });
        audio.thump(0.3, 60);
      }
    }
    for (let i = d.bombs.length - 1; i >= 0; i--) {
      const b = d.bombs[i];
      b.v.y -= PROJECTILE_GRAVITY * dt; b.p.addScaledVector(b.v, dt);
      b.pAcc += dt;
      if (b.pAcc >= 1 / 30) {
        b.pAcc = Math.min(b.pAcc - 1 / 30, 1 / 30);
        if (fx.q() > 0) fx.glowP.spawn(b.p.x, b.p.y, b.p.z, 0, 0, 0, 0.5, 2.5, 1, 0.45, 0.1, 0.9, -0.5, 0.5, 0);
        fx.smoke(b.p.x, b.p.y, b.p.z, 1, 2, 0.5, 1.5, 0.15);
      }
      if (b.p.y <= 1 || (b.v.y < 0 && queryHit(b.p))) {
        boom(b.p.x, Math.max(1, b.p.y), b.p.z, 7 * d.m, 70 * d.m, { src: 'volcano', fire: 0.9, quiet: i % 3 !== 0, noMark: true });
        ignite(b.p.x, Math.max(1, b.p.y), b.p.z, 'volcano');
        d.bombs.splice(i, 1);
      }
    }
    // stay active until all ejected lava bombs have landed
    return erupting || d.bombs.length > 0;
  },
  u_storm(d, dt) {
    d.a += dt * 0.3; d.x += Math.cos(d.a) * 10 * dt; d.z += Math.sin(d.a) * 10 * dt;
    d.x = clamp(d.x, -850, 850); d.z = clamp(d.z, -850, 850);
    if (d.cloud && d.cloud.userData && !d.cloud.userData.dying) {
      d.cloud.position.x += (d.x - d.cloud.position.x) * Math.min(1, dt * 1.4);
      d.cloud.position.z += (d.z - d.cloud.position.z) * Math.min(1, dt * 1.4);
    }
    const R = 80 * d.m;
    d.pAcc += dt;
    if (d.pAcc >= 1 / 30) {
      d.pAcc = Math.min(d.pAcc - 1 / 30, 1 / 30);
      const count = Math.ceil(10 * fx.q());
      for (let i = 0; i < count; i++) fx.dustP.spawn(d.x + rr(-R, R) * 0.9, 130 + rr(-6, 6), d.z + rr(-R, R) * 0.9, rr(-2, 2), 0, rr(-2, 2), 2.5, 34, 0.22, 0.23, 0.27, 0.5, 0.2, 0.1, 0);
    }
    d.acc -= dt;
    if (d.acc <= 0) {
      d.acc = rr(0.45, 1.1);
      // choose a conductive target under the cloud across the full building height range
      let best = null, bs = -1;
      for (let k = 0; k < 8; k++) {
        const x = d.x + rr(-R, R), z = d.z + rr(-R, R);
        for (let y = 12; y <= 96; y += 28) {
          queryStanding(x, y, z, 18, (p) => {
            const s = p.cy + p.hy + (p.conductive ? 25 : 0) + rnd() * 10;
            if (s > bs) { bs = s; best = p; }
          });
        }
      }
      if (best) weapons.lightning(best.cx, best.cy + best.hy, best.cz, 28, 'lightning', 5, 16);
      else weapons.lightning(d.x + rr(-R, R), 0.5, d.z + rr(-R, R), 14, 'lightning', 2, 10);
      // light the cloud from within as the bolt fires
      fx.stormFlash(d.x, d.z, 1);
    }
  },
  u_tsunami(d, dt) {
    d.z += 52 * dt;
    const waveH = 12 * d.m;
    d.wave.position.z = d.z; d.wave.scale.y = waveH; d.wave.position.y = waveH * 0.5 - 2;
    d.wave.material.opacity = 0.75;
    d.pAcc += dt;
    if (d.pAcc >= 1 / 45) {
      d.pAcc = Math.min(d.pAcc - 1 / 45, 1 / 30);
      const count = Math.ceil(10 * fx.q());
      for (let i = 0; i < count; i++) fx.dustP.spawn(rr(-860, 860), waveH, d.z + rr(-6, 6), 0, 2, 14, 2, 9, 0.9, 0.95, 1, 0.5, 1, 0.5, 0);
    }
    fx.rumbleAdd(0.5);
    const R = 30, stepX = 48, maxY = 14 * d.m;
    // Quench active thermal & visual fires swept under the wave wall
    quenchWave(d.z, 16, maxY);
    _seenPiece.clear();
    _seenBody.clear();
    for (let x = -864; x <= 864; x += stepX) {
      queryStanding(x, Math.min(8, maxY * 0.4), d.z, R, (p) => {
        if (_seenPiece.has(p) || p.cy - p.hy > maxY) return;
        _seenPiece.add(p);
        damagePiece(p, (p.mass < 30 ? 260 : 90) * d.m * dt, 'tsunami', x, 0, d.z - 40, 0.15);
      });
      dynamicInRadius(x, Math.min(8, maxY * 0.4), d.z, R, (body, col) => {
        if (_seenBody.has(body.handle)) return;
        _seenBody.add(body.handle);
        const m = body.mass(), t = body.translation();
        if (t.y > maxY) return;
        body.applyImpulse({ x: 0, y: m * 6 * dt, z: m * 55 * dt }, true);
        if (t.z > 920) { const pc = phys.colliderToPiece.get(col.handle); if (pc) cullPiece(pc); }
      });
    }
    for (const v of vehicles.list) if (v.state !== 'dead' && !v.air && Math.abs(v.pos.z - d.z) < 14) {
      if (v.bodyType !== 'dyn' && !v.occupied) { v.disabled = true; vehicles.toDynamic(v); }
      if (v.body && v.bodyType === 'dyn') v.body.applyImpulse({ x: 0, y: v.body.mass() * 8 * dt, z: v.body.mass() * 60 * dt }, true);
      vehicles.hurt(v, 25 * dt, 'tsunami');
    }
    if (d.z > 930) return false;
  },
  reset() {
    for (const d of list) disasters.end(d);
    list.length = 0;
    for (const k of disasters.keep) {
      disasters.scene.remove(k.mesh);
      k.mesh.geometry.dispose();
      k.mesh.material.dispose();
      if (k.col && phys.world && phys.world.colliders.contains(k.col.handle)) {
        phys.world.removeCollider(k.col, true);
      }
    }
    disasters.keep.length = 0;
  },
};
function queryHit(p) { let h = false; queryStanding(p.x, p.y, p.z, 1.2, () => { h = true; }); return h; }
