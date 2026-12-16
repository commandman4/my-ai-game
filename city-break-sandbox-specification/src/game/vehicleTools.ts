// @ts-nocheck
// Player control of the five vehicles (+ hijacked cars): enter, drive/fly, fire, exit. Each has its own camera.
import * as THREE from 'three';
import { G, phys, rnd, rr, bus, raycast, clamp, lerp } from './core';
import { WORLD } from './config';
import { QUERY_PROJECTILE, QUERY_SIGHT, ensureMuzzleClear, canDetonate } from './groups';
import { vehicles } from './vehicles';
import { fx } from './fx';
import { audio } from './audio';
import { boom, blast, damagePiece, dynamicInRadius } from './destruct';
import { queryStanding, release } from './pieces';
import { PROJECTILE_GRAVITY, ballisticVelocity } from './v6';
import { addStat, unlock } from './stats';
import { persist } from './store';
import { ui } from './store';

const HINTS: any = {
  tank: 'W/S drive · A/D turn · mouse aims turret · click/Space main gun · F/right-click machine gun · X exit',
  car: 'W/S drive · A/D steer · X exit',
  bus: 'W/S drive · A/D steer · X exit', truck: 'W/S drive · A/D steer · X exit',
  heli: 'W/S fly · A/D yaw · R/F up/down · click/Space cannon · B/right-click missile · X exit',
  plane: 'W/S throttle · A/D bank · R/F pitch · click guns · B bomb · Z zoom · T thermal · X exit',
  saucer: 'WASD move · R/F height · hold Space tractor beam · hold B charge beam (auto-discharges at max) · X exit',
  gunship: '1 = 105 mm (1) · 2 = 40 mm (10) · 3 = 20 mm (100) · click to fire · X exit',
};
const _f = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const sharedBeamGeo = new THREE.CylinderGeometry(1.2, 9, 1, 20, 1, true);
const sharedBeamMat = new THREE.MeshBasicMaterial({ color: 0x8fe8ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });

export const pvt: any = {
  v: null, shells: [] as any[], cd: 0, cd2: 0, beepCd: 0, charge: 0, beam: null, zoom: false, thermal: false, held: [] as any[], uiT: 0,
  mult(kind) { return persist.power[kind] || 1; },
  enter(v: any) {
    if (pvt.v) pvt.exit(false);
    if (v.state !== 'active' || v.hp <= 0) return false;
    pvt.v = v; vehicles.player = v; v.occupied = true; v.ownSrc = v.kind === 'tank' ? 'tank' : v.kind;
    if (v.traffic) { vehicles.markTrafficGone(v); addStat('hijacked'); bus.emit('hijack', { v }); }
    v.disabled = false; v.speed = 0; v.turretYaw = v.yaw; pvt.cd = 0.3; pvt.beepCd = 0;
    if (!v.air && v.kind !== 'gunship') { vehicles.toDynamic(v); v.body.setEnabledRotations(false, true, false, true); v.body.setAngularDamping(5); }
    if (v.kind === 'gunship') { v.station = 0; v.ammo = [1, 10, 100]; v.reload = [0, 0, 0]; v.pos.y = Math.max(v.pos.y, 140); vehicles.apply(v); }
    if (v.air) { v.vel = new THREE.Vector3(); if (v.kind === 'plane') v.spd = 55; }
    pvt.zoom = false; pvt.thermal = false; G.thermal = false;
    if (G.cam) G.cam.setChase(true);
    pvt.pushUI(true);
    return true;
  },
  exit(toGod = true, removeIt = true) {
    const v = pvt.v; if (!v) return;
    pvt.v = null; vehicles.player = null; v.occupied = false;
    pvt.endBeam(); pvt.releaseHeld();
    if (v.group?.userData?.sight) v.group.userData.sight.visible = false;
    if (v.body && v.bodyType === 'dyn' && !v.air) { v.body.setEnabledRotations(true, true, true, true); v.body.setAngularDamping(1.4); }
    if (v.state === 'active' && (v.kind === 'heli' || v.kind === 'plane' || v.kind === 'saucer') && v.air) { v.air = false; v.falling = true; vehicles.toDynamic(v); }
    else if (v.kind === 'gunship' && removeIt && v.state === 'active') { fx.dust(v.pos.x, v.pos.y, v.pos.z, 0xaaaaaa, 6, 8, 5, 2); vehicles.remove(v); }
    G.thermal = false; pvt.zoom = false;
    if (toGod && G.cam) G.cam.setChase(false, v.pos);
    ui.set({ vehicle: null });
  },
  pushUI() {
    const v = pvt.v; if (!v) return;
    const ammo = v.kind === 'gunship' ? `${['105 mm', '40 mm', '20 mm'][v.station]}  ${v.ammo[v.station]}` : v.kind === 'plane' ? `speed ${Math.round(v.spd || 0)}` : '';
    ui.set({ vehicle: { kind: v.kind, hp: Math.max(0, v.hp / v.maxHp), stage: v.stage, ammo, hint: HINTS[v.kind] || '', thermal: pvt.thermal } });
  },
  shell(pos, dir, speed, kind, r, power, src, grav = 0, exclude?: any, opt: any = {}) {
    const owner = opt.owner || null;
    const d = dir.clone();
    if (d.lengthSq() > 1e-6) d.normalize();
    const vel = opt.vel ? opt.vel.clone() : d.multiplyScalar(speed);
    const armTime = opt.armTime ?? (kind === 'bomb' ? 0.12 : kind === 'tank' ? 0.02 : 0.025);
    const minArmDistance = opt.minArmDistance ?? (kind === 'bomb' ? 3.0 : 2.5);
    const sPos = pos.clone();
    if (owner) ensureMuzzleClear(sPos, owner, opt.pushDir || vel, kind === 'bomb' ? 1.1 : 0.75);
    pvt.shells.push({
      pos: sPos,
      vel,
      kind,
      r,
      power,
      src,
      grav,
      life: opt.life ?? 8,
      exclude,
      excludeBody: owner?.body || opt.excludeBody || null,
      ownerId: owner?.id ?? opt.ownerId ?? null,
      age: 0,
      dist: 0,
      armTime,
      minArmDistance,
    });
  },
  tick(dt: number, I: any) {
    // projectiles first (they outlive the vehicle)
    for (let i = pvt.shells.length - 1; i >= 0; i--) {
      const s = pvt.shells[i];
      s.life -= dt;
      s.age += dt;
      s.vel.y -= s.grav * dt;
      const step = s.vel.length() * dt;
      if (step > 1e-5) {
        _f.copy(s.vel).multiplyScalar(1 / Math.max(1e-6, s.vel.length()));
        const excl = s.exclude && phys.world.colliders.contains(s.exclude.handle) ? s.exclude : undefined;
        const exclBody = s.excludeBody && phys.world.bodies.contains(s.excludeBody.handle) ? s.excludeBody : undefined;
        const hit = raycast(s.pos, _f, step + 0.25, excl, { filterGroups: QUERY_PROJECTILE, excludeRigidBody: exclBody });
        const hitDist = hit ? s.dist + hit.t : s.dist + step;
        const probe = hit ? { ...s, dist: hitDist } : s;
        if (hit && canDetonate(probe, hit)) {
          boom(hit.point.x, hit.point.y, hit.point.z, s.r, s.power, { src: s.src, fire: 0.2, ownerId: s.ownerId, excludeBody: exclBody });
          pvt.shells.splice(i, 1);
          continue;
        }
      }
      fx.smoke(s.pos.x, s.pos.y, s.pos.z, 1, 1, 0.3, 1, 0.5);
      s.pos.addScaledVector(s.vel, dt);
      s.dist += step;
      if (s.life <= 0 || (s.pos.y < 0.2 && canDetonate(s, null))) {
        boom(s.pos.x, Math.max(0.1, s.pos.y), s.pos.z, s.r, s.power, { src: s.src, fire: 0.2, ownerId: s.ownerId, excludeBody: s.excludeBody });
        pvt.shells.splice(i, 1);
        continue;
      }
    }
    const v = pvt.v; if (!v) return;
    if (v.state === 'dead') { pvt.exit(true, false); return; }
    pvt.cd -= dt; pvt.cd2 -= dt; pvt.beepCd -= dt;
    const fn = pvt['ctl_' + (v.air || v.kind === 'gunship' ? v.kind : (v.kind === 'tank' ? 'tank' : 'ground'))];
    if (fn && !v.disabled) fn(v, dt, I);
    if (v.kind !== 'gunship') {
      const lim = WORLD.bounds + 30;
      let clamped = false;
      if (Math.abs(v.pos.x) > lim) { v.pos.x = Math.sign(v.pos.x) * lim; clamped = true; }
      if (Math.abs(v.pos.z) > lim) { v.pos.z = Math.sign(v.pos.z) * lim; clamped = true; }
      if (clamped && v.body && v.bodyType === 'dyn') {
        v.body.setTranslation({ x: v.pos.x, y: v.pos.y, z: v.pos.z }, true);
        const lv = v.body.linvel();
        v.body.setLinvel({ x: Math.abs(v.pos.x) >= lim ? 0 : lv.x, y: lv.y, z: Math.abs(v.pos.z) >= lim ? 0 : lv.z }, true);
        v.group.position.copy(v.pos);
      }
    }
    pvt.uiT -= dt; if (pvt.uiT <= 0) { pvt.uiT = 0.1; pvt.pushUI(); }
  },
  K(I, ...codes) { for (const c of codes) if (I.keys.has(c)) return true; return false; },
  // ---- ground: tank, car, bus, truck ----
  ctl_ground(v, dt, I) { pvt.driveGround(v, dt, I, v.kind === 'bus' ? 15 : v.kind === 'truck' ? 18 : 26, v.kind === 'bus' ? 0.9 : 1.5); pvt.chaseGround(v, v.yaw, 14, 7); },
  ctl_tank(v, dt, I) {
    pvt.driveGround(v, dt, I, 11, 1.0);
    const aim = I.aim;
    const goal = Math.atan2(aim.x - v.pos.x, aim.z - v.pos.z);
    let d = goal - v.turretYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    v.turretYaw += clamp(d, -dt * 2.2, dt * 2.2);
    const tur = v.group.userData.turret; tur.rotation.y = v.turretYaw - v.yaw;
    // muzzle + laser sight (strictly outside hull AABB, filtered against own body + debris + sensors)
    _f.set(Math.sin(v.turretYaw), 0, Math.cos(v.turretYaw));
    _a.set(v.pos.x, v.pos.y + 1.15, v.pos.z).addScaledVector(_f, Math.max(4.6, v.def.hz + 1.4));
    ensureMuzzleClear(_a, v, _f, 0.75);
    const dirTo = _b.set(aim.x - _a.x, aim.y - _a.y, aim.z - _a.z);
    if (dirTo.lengthSq() < 1) dirTo.copy(_f); else dirTo.normalize();
    // Prevent firing backwards across own turret while slewing
    if (dirTo.x * _f.x + dirTo.z * _f.z < 0.25) { dirTo.set(_f.x, clamp(dirTo.y, -0.35, 0.55), _f.z).normalize(); }
    const sight = v.group.userData.sight; sight.visible = true;
    const sh = raycast(_a, dirTo, 400, v.collider, { filterGroups: QUERY_SIGHT, excludeRigidBody: v.body });
    const end = sh ? sh.point : _a.clone().addScaledVector(dirTo, 60);
    const pos = sight.geometry.attributes.position; pos.setXYZ(0, _a.x, _a.y, _a.z); pos.setXYZ(1, end.x, end.y, end.z); pos.needsUpdate = true;
    const m = pvt.mult('tank');
    if ((I.left || I.keys.has('Space')) && pvt.cd <= 0) {
      pvt.cd = 1.4;
      // Physics audit (Appendix F): true Earth gravity + ballistic aim solve — the shell
      // arcs under g = 9.81 and lands ON the aim point (low-arc gunnery solution).
      // Sub-surface aims (water/seabed/craters below the y=0.2 impact fuse) solve to the
      // fuse plane above them, so the splash lands at the right horizontal position.
      const aimPt = { x: aim.x, y: Math.max(aim.y, 0.25), z: aim.z };
      const bvel = ballisticVelocity(_a, aimPt, 150);
      const fwdOk = bvel && (bvel.x * _f.x + bvel.z * _f.z) > 0.25 * 150;
      if (bvel && fwdOk) {
        pvt.shell(_a, dirTo, 150, 'tank', 8 * m, 120 * m, 'tank', PROJECTILE_GRAVITY, v.collider, { owner: v, pushDir: _f, vel: new THREE.Vector3(bvel.x, bvel.y, bvel.z) });
      } else {
        // out of range or backwards-slewing clamp: fire along the clamped line under gravity
        pvt.shell(_a, dirTo, 150, 'tank', 8 * m, 120 * m, 'tank', PROJECTILE_GRAVITY, v.collider, { owner: v, pushDir: _f });
      }
      audio.gun('big'); fx.shakeRecoil ? fx.shakeRecoil(0.14) : fx.shake(0.12);
      fx.fire(_a.x, _a.y, _a.z, 6, 2, 4, 0.4); fx.smoke(_a.x, _a.y, _a.z, 4, 2.5, 2, 2, 0.4);
    }
    if ((I.right || pvt.K(I, 'KeyF')) && pvt.cd2 <= 0) {
      pvt.cd2 = 0.07; audio.gun('mg');
      const t = sh ? sh.point : end; const sp = 1.2;
      if (!sh || sh.t >= 2.0) {
        blast(t.x + rr(-sp, sp), t.y, t.z + rr(-sp, sp), 2.4 * m, 15 * m, { src: 'tank-mg', impulse: 0.3, ownerId: v.id, excludeBody: v.body });
      }
      fx.sparks(t.x, t.y, t.z, 3, 10, 0xffe0a0); fx.dust(t.x, t.y, t.z, 0xb0a890, 1, 1.4, 2, 1, 0.8);
    }
    pvt.chaseGround(v, v.turretYaw, 17, 8.5);
  },
  driveGround(v, dt, I, maxSp, turn) {
    const th = (pvt.K(I, 'KeyW', 'ArrowUp') ? 1 : 0) - (pvt.K(I, 'KeyS', 'ArrowDown') ? 1 : 0);
    const st = (pvt.K(I, 'KeyA', 'ArrowLeft') ? 1 : 0) - (pvt.K(I, 'KeyD', 'ArrowRight') ? 1 : 0);
    const degr = v.stage >= 2 ? 0.55 : v.stage >= 1 ? 0.8 : 1;
    v.speed = lerp(v.speed, th * maxSp * degr, 1 - Math.exp(-dt * (th ? 1.6 : 3)));
    v.yaw += st * turn * dt * clamp(Math.abs(v.speed) / 4 + (v.kind === 'tank' ? 0.8 : 0.2), 0, 1.3) * (v.speed < -0.5 ? -1 : 1);
    const vel = v.body.linvel();
    v.body.setLinvel({ x: Math.sin(v.yaw) * v.speed, y: Math.min(vel.y, 0) > -30 ? vel.y : -30, z: Math.cos(v.yaw) * v.speed }, true);
    v.body.setRotation({ x: 0, y: Math.sin(v.yaw / 2), z: 0, w: Math.cos(v.yaw / 2) }, true);
    const t = v.body.translation(); v.pos.set(t.x, t.y, t.z);
    v.group.position.copy(v.pos); v.group.rotation.set(0, v.yaw, 0);
    // crush / ram
    const sp = Math.abs(v.speed);
    if (sp > 1.2) {
      for (const q of vehicles.list) {
        if (q === v || q.state === 'dead' || q.air) continue;
        if (Math.abs(q.pos.x - v.pos.x) < 3.4 && Math.abs(q.pos.z - v.pos.z) < 3.4 && Math.abs(q.pos.y - v.pos.y) < 2.5) {
          if (v.kind === 'tank') { vehicles.hurt(q, 9999, 'crush'); fx.sparks(q.pos.x, q.pos.y, q.pos.z, 6, 8); q.group.scale.y = 0.45; }
          else if (sp > 8) { vehicles.hurt(q, sp * 4, 'ram'); vehicles.hurt(v, sp * 0.7, 'ram'); }
        }
      }
      const fx_ = v.pos.x + Math.sin(v.yaw) * Math.sign(v.speed) * (v.def.hz + 0.8), fz = v.pos.z + Math.cos(v.yaw) * Math.sign(v.speed) * (v.def.hz + 0.8);
      const e = v.kind === 'tank' ? sp * 2.6 : sp > 13 ? (sp - 9) * 3 : 0;
      if (e > 0) queryStanding(fx_, v.pos.y + 0.6, fz, 2.2, (p) => { damagePiece(p, e, v.kind, v.pos.x, v.pos.y, v.pos.z, 0.2); if (v.kind !== 'tank' && p.tough > 20) vehicles.hurt(v, 0.8, 'ram'); });
    }
  },
  chaseGround(v, yaw, dist, h) {
    const c = G.cam; if (!c) return;
    _f.set(Math.sin(yaw), 0, Math.cos(yaw));
    c.chase.pos.set(v.pos.x - _f.x * dist, v.pos.y + h, v.pos.z - _f.z * dist);
    c.chase.look.set(v.pos.x + _f.x * 8, v.pos.y + 1.5, v.pos.z + _f.z * 8);
    c.chase.fov = 55;
  },
  // ---- air ----
  flyCommon(v, dt, I, accel, maxSp, yawRate) {
    const th = (pvt.K(I, 'KeyW', 'ArrowUp') ? 1 : 0) - (pvt.K(I, 'KeyS', 'ArrowDown') ? 1 : 0);
    const st = (pvt.K(I, 'KeyA', 'ArrowLeft') ? 1 : 0) - (pvt.K(I, 'KeyD', 'ArrowRight') ? 1 : 0);
    const ud = (pvt.K(I, 'KeyR', 'ShiftLeft') ? 1 : 0) - (pvt.K(I, 'KeyF', 'ControlLeft') ? 1 : 0);
    return { th, st, ud };
  },
  airCollide(v, r, dmg) {
    let hit = false;
    queryStanding(v.pos.x, v.pos.y, v.pos.z, r, (p) => { hit = true; damagePiece(p, dmg, v.kind, v.pos.x, v.pos.y, v.pos.z, 0.3); });
    if (hit) { vehicles.hurt(v, dmg * 0.25, 'collision'); fx.sparks(v.pos.x, v.pos.y, v.pos.z, 6, 10); if (v.kind === 'saucer') unlock('saucer'); audio.thump(0.3, 80); fx.shake(0.15); }
    return hit;
  },
  ctl_heli(v, dt, I) {
    const { th, st, ud } = pvt.flyCommon(v, dt, I);
    const deg = v.stage >= 2 ? 0.6 : 1;
    v.yaw += st * 1.7 * dt;
    _f.set(Math.sin(v.yaw), 0, Math.cos(yawFix(v)));
    const tgt = _a.set(_f.x * th * 30 * deg, ud * 15, _f.z * th * 30 * deg);
    v.vel.lerp(tgt, 1 - Math.exp(-dt * 1.6));
    v.pos.addScaledVector(v.vel, dt);
    v.pos.y = clamp(v.pos.y, 2.6, 260);
    v.pitch = lerp(v.pitch, th * 0.25, 0.08); v.roll = lerp(v.roll, -st * 0.3, 0.08);
    pvt.airCollide(v, 3, 60);
    vehicles.apply(v);
    // weapons (strictly outside helicopter hull AABB + filtered query + arming delay)
    const aim = I.aim, m = pvt.mult('heli');
    _b.set(v.pos.x + _f.x * (v.def.hz + 1.2), v.pos.y - 0.9, v.pos.z + _f.z * (v.def.hz + 1.2));
    ensureMuzzleClear(_b, v, _f, 0.8);
    _a.set(aim.x - _b.x, aim.y - _b.y, aim.z - _b.z);
    if (_a.lengthSq() < 1) _a.set(_f.x, -0.15, _f.z);
    _a.normalize();
    if (_a.x * _f.x + _a.z * _f.z < 0.1) _a.set(_f.x, clamp(_a.y, -0.7, 0.35), _f.z).normalize();
    if ((I.left || I.keys.has('Space')) && pvt.cd2 <= 0) {
      pvt.cd2 = 0.08; audio.gun('mg');
      const h = raycast(_b, _a, 500, v.collider, { filterGroups: QUERY_PROJECTILE, excludeRigidBody: v.body });
      if (h && h.t >= 2.0 && (!h.vehicle || h.vehicle.id !== v.id)) {
        blast(h.point.x, h.point.y, h.point.z, 2.6 * m, 26 * m, { src: 'heli', impulse: 0.4, ownerId: v.id, excludeBody: v.body });
        fx.sparks(h.point.x, h.point.y, h.point.z, 3, 12); fx.dust(h.point.x, h.point.y, h.point.z, 0xb0a890, 1, 1.5, 2, 1, 0.8);
      }
      fx.sparks(_b.x, _b.y, _b.z, 1, 6);
    }
    if ((I.right || pvt.K(I, 'KeyB')) && pvt.cd <= 0) {
      pvt.cd = 0.75;
      // Guided missile: thrust-compensated flight (the ONLY intentional zero-gravity projectile)
      pvt.shell(_b, _a, 95, 'missile', 9 * m, 100 * m, 'heli', 0, v.collider, { owner: v, pushDir: _f, armTime: 0.025, minArmDistance: 2.5 });
      audio.whoosh(0.9, 800, 0.25);
      if (fx.shakeRecoil) fx.shakeRecoil(0.06);
    }
    const c = G.cam;
    c.chase.pos.set(v.pos.x - _f.x * 22, v.pos.y + 9, v.pos.z - _f.z * 22); c.chase.look.set(v.pos.x + _f.x * 10, v.pos.y - 2, v.pos.z + _f.z * 10); c.chase.fov = 58;
  },
  ctl_plane(v, dt, I) {
    const { th, st, ud } = pvt.flyCommon(v, dt, I);
    const deg = v.stage >= 2 ? 0.7 : 1;
    v.spd = clamp(v.spd + th * 28 * dt, 34, 105 * deg);
    // negative roll around +Z dips the left (+X) wing into a left (+yaw) turn
    v.roll = lerp(v.roll, -st * 0.9, 1 - Math.exp(-dt * 3));
    v.yaw += -v.roll * 0.9 * dt * (60 / Math.max(40, v.spd));
    v.pitch = lerp(v.pitch, -ud * 0.5, 1 - Math.exp(-dt * 2.5));
    // pitch is positive nose-down in three: ud=+1 (R) climbs => negative x rotation
    _f.set(Math.sin(v.yaw) * Math.cos(v.pitch), -Math.sin(v.pitch), Math.cos(v.yaw) * Math.cos(v.pitch));
    v.pos.addScaledVector(_f, v.spd * dt);
    if (v.pos.y > 300) v.pos.y = 300;
    if (v.pos.y < 1.8) { vehicles.hurt(v, 9999, 'crash'); v.dyingT = 0.05; v.pos.y = 2; }
    pvt.airCollide(v, 4.2, 120);
    vehicles.apply(v);
    const m = pvt.mult('plane');
    _b.copy(v.pos).addScaledVector(_f, v.def.hz + 1.5);
    ensureMuzzleClear(_b, v, _f, 0.85);
    if ((I.left || I.keys.has('Space')) && pvt.cd2 <= 0) {
      pvt.cd2 = 0.05; audio.gun('mg');
      _a.copy(_f); _a.x += rr(-0.01, 0.01); _a.y += rr(-0.01, 0.01); _a.normalize();
      const h = raycast(_b, _a, 650, v.collider, { filterGroups: QUERY_PROJECTILE, excludeRigidBody: v.body });
      if (h && h.t >= 2.0 && (!h.vehicle || h.vehicle.id !== v.id)) {
        blast(h.point.x, h.point.y, h.point.z, 2.8 * m, 24 * m, { src: 'plane', impulse: 0.4, ownerId: v.id, excludeBody: v.body });
        fx.sparks(h.point.x, h.point.y, h.point.z, 3, 12);
      }
    }
    if ((I.right || pvt.K(I, 'KeyB')) && pvt.cd <= 0) {
      pvt.cd = 0.55;
      // Release cleanly below belly with full aircraft velocity + downward ejection impulse (D1)
      const down = new THREE.Vector3(0, -1, 0).applyQuaternion(v.group.quaternion);
      if (down.y > -0.25) down.set(0, -1, 0);
      _a.copy(v.pos).addScaledVector(down, v.def.hy + 1.6);
      ensureMuzzleClear(_a, v, down, 1.1);
      const bombVel = _f.clone().multiplyScalar(v.spd).addScaledVector(down, 7.5);
      if (bombVel.y > -4) bombVel.y = Math.min(bombVel.y, -4) - 2.5;
      // Physics audit (Appendix F): bombs fall under true Earth gravity, not 2.45x g
      pvt.shell(_a, _f, v.spd, 'bomb', 20 * m, 160 * m, 'plane', PROJECTILE_GRAVITY, v.collider, {
        owner: v, vel: bombVel, pushDir: down, armTime: 0.12, minArmDistance: 3.0, life: 12,
      });
      audio.whoosh(1.4, 400, 0.25);
    }
    const c = G.cam;
    c.chase.pos.set(v.pos.x - _f.x * 26, v.pos.y + 7 - _f.y * 26, v.pos.z - _f.z * 26); c.chase.look.set(v.pos.x + _f.x * 12, v.pos.y + _f.y * 12, v.pos.z + _f.z * 12);
    c.chase.fov = pvt.zoom ? 22 : 62;
  },
  ctl_saucer(v, dt, I) {
    const th = (pvt.K(I, 'KeyW', 'ArrowUp') ? 1 : 0) - (pvt.K(I, 'KeyS', 'ArrowDown') ? 1 : 0);
    const st = (pvt.K(I, 'KeyD', 'ArrowRight') ? 1 : 0) - (pvt.K(I, 'KeyA', 'ArrowLeft') ? 1 : 0);
    const ud = (pvt.K(I, 'KeyR', 'ShiftLeft') ? 1 : 0) - (pvt.K(I, 'KeyF', 'ControlLeft') ? 1 : 0);
    const cy = G.cam.yaw;
    // camera looks along (-sin yaw, -cos yaw); _a = forward x up = (+cos yaw, 0, -sin yaw) is screen-right
    _f.set(-Math.sin(cy), 0, -Math.cos(cy)); _a.set(-_f.z, 0, _f.x);
    const tgt = _b.set(0, ud * 16, 0).addScaledVector(_f, th * 34).addScaledVector(_a, st * 34);
    v.vel.lerp(tgt, 1 - Math.exp(-dt * 2.2));
    v.pos.addScaledVector(v.vel, dt); v.pos.y = clamp(v.pos.y, 6, 200);
    v.yaw += dt * 1.2; v.roll = lerp(v.roll, st * 0.25, 0.1); v.pitch = lerp(v.pitch, th * 0.2, 0.1);
    pvt.airCollide(v, 4.4, 50);
    vehicles.apply(v);
    const m = pvt.mult('saucer');
    // tractor beam
    const tractor = I.keys.has('Space') || I.left;
    if (tractor) pvt.tractor(v, dt, true); else pvt.releaseHeld();
    // charged beam (fires strictly from beneath saucer hull, auto-discharges at max charge safely)
    const fireSaucerBeam = (c: number) => {
      const origin = new THREE.Vector3(v.pos.x, v.pos.y - v.def.hy - 1.2, v.pos.z);
      ensureMuzzleClear(origin, v, new THREE.Vector3(0, -1, 0), 0.8);
      const h = raycast(origin, new THREE.Vector3(0, -1, 0), 400, v.collider, { filterGroups: QUERY_PROJECTILE, excludeRigidBody: v.body });
      const p = h ? h.point : new THREE.Vector3(v.pos.x, 0, v.pos.z);
      fx.bolt(origin, p, 0x7fe8ff); fx.bolt(origin, p, 0xffffff);
      boom(p.x, p.y, p.z, (5 + c * 6) * m, (60 + c * 95) * m, { src: 'saucer', fire: 0.3, ownerId: v.id, excludeBody: v.body });
    };
    if (I.right || pvt.K(I, 'KeyB')) {
      pvt.charge += dt;
      fx.glowP.spawn(v.pos.x + rr(-1, 1), v.pos.y - 1.5, v.pos.z + rr(-1, 1), 0, -2, 0, 0.5, 1 + pvt.charge * 1.2, 0.5, 1, 1, 0.9, 0.2, 1, 0);
      fx.flash(v.pos.x, v.pos.y - 3, v.pos.z, 400 * pvt.charge, 0x66ddff);
      if (pvt.beepCd <= 0) { pvt.beepCd = 0.12; audio.beep(300 + pvt.charge * 300, 0.06); }
      if (pvt.charge >= 2.8) { const c = pvt.charge; pvt.charge = 0; fx.screenFlash(0.25); fireSaucerBeam(c); }
    } else if (pvt.charge > 0) {
      const c = pvt.charge; pvt.charge = 0;
      if (c > 0.15) fireSaucerBeam(c);
    }
    const cam = G.cam;
    cam.chase.pos.set(v.pos.x - _f.x * 34, v.pos.y + 26, v.pos.z - _f.z * 34); cam.chase.look.set(v.pos.x, v.pos.y - 6, v.pos.z); cam.chase.fov = 55;
    cam.allowYaw = true;
  },
  tractor(v, dt) {
    const R = 11;
    if (!pvt.beam) {
      pvt.beam = new THREE.Mesh(sharedBeamGeo, sharedBeamMat);
      pvt.beam.frustumCulled = false; G.scene.add(pvt.beam);
    }
    const hh = v.pos.y; pvt.beam.scale.set(1, hh, 1); pvt.beam.position.set(v.pos.x, hh / 2, v.pos.z);
    fx.dust(v.pos.x, 0.5, v.pos.z, 0xbfe8ff, 1, 3, 3, 4, 1.2);
    for (const q of vehicles.list) {
      if (q === v || q.state === 'dead' || q.air) continue;
      const d = Math.hypot(q.pos.x - v.pos.x, q.pos.z - v.pos.z);
      if (d < R && q.pos.y < v.pos.y && (q.held || d < R * 0.7)) {
        if (!q.held) {
          q.held = true; q.disabled = true; pvt.held.push(q);
          if (q.bodyType !== 'kin') { q.body.setBodyType(phys.R.RigidBodyType.KinematicPositionBased, true); q.bodyType = 'kin'; }
        }
        q.pos.x = lerp(q.pos.x, v.pos.x, dt * 2); q.pos.z = lerp(q.pos.z, v.pos.z, dt * 2); q.pos.y = Math.min(q.pos.y + 14 * dt, v.pos.y - 4);
        q.yaw += dt * 1.5;
        q.group.position.copy(q.pos); q.group.rotation.set(0, q.yaw, 0);
        q.body.setNextKinematicTranslation(q.pos);
        const qq = q.group.quaternion; q.body.setNextKinematicRotation({ x: qq.x, y: qq.y, z: qq.z, w: qq.w });
      }
    }
    queryStanding(v.pos.x, 2, v.pos.z, R * 0.8, (p) => {
      const k = p.b.kind;
      if (k === 'tree' || k === 'lamp' || k === 'tlight' || k === 'stall' || k === 'billboard' || k === 'busstop' || k === 'container') release(p, 0, 7, 0, rr(-1, 1), rr(-1, 1), rr(-1, 1));
    });
    dynamicInRadius(v.pos.x, Math.max(0, v.pos.y - 14), v.pos.z, 15, (body) => {
      const t = body.translation(), m = body.mass();
      if (t.y > v.pos.y - 2) return;
      body.applyImpulse({ x: (v.pos.x - t.x) * m * dt * 2, y: m * (17 + 9) * dt, z: (v.pos.z - t.z) * m * dt * 2 }, true);
    }, v.body);
    if (pvt.beepCd <= 0) { pvt.beepCd = 0.18; audio.beep(120, 0.05); }
  },
  releaseHeld() {
    if (pvt.beam) { G.scene.remove(pvt.beam); pvt.beam = null; }
    for (const q of pvt.held) { if (!q.held) continue; q.held = false; if (q.body) { q.body.setBodyType(phys.R.RigidBodyType.Dynamic, true); q.bodyType = 'dyn'; q.disabled = true; q.falling = false; } }
    pvt.held.length = 0;
  },
  endBeam() { pvt.charge = 0; },
  ctl_gunship(v, dt, I) {
    if (I.keys.has('Digit1')) v.station = 0; if (I.keys.has('Digit2')) v.station = 1; if (I.keys.has('Digit3')) v.station = 2;
    const cap = [1, 10, 100], rel = [7, 1.2, 0.12];
    for (let i = 0; i < 3; i++) { if (v.ammo[i] < cap[i]) { v.reload[i] += dt; if (v.reload[i] >= rel[i]) { v.reload[i] = 0; v.ammo[i]++; } } }
    v.pos.y = 150; v.group.position.copy(v.pos); v.group.rotation.set(0, v.yaw + dt * 0.0, 0.0);
    const st = v.station, m = pvt.mult('gunship'), aim = I.aim;
    if (I.left && v.ammo[st] > 0 && pvt.cd <= 0 && aim.distanceTo(v.pos) > 15) {
      v.ammo[st]--;
      if (st === 0) { pvt.cd = 1; audio.gun('big'); fx.shakeRecoil ? fx.shakeRecoil(0.22) : fx.shake(0.2); boom(aim.x, aim.y, aim.z, 14 * m, 170 * m, { src: 'gunship', fire: 0.35, ownerId: v.id, excludeBody: v.body }); }
      else if (st === 1) { pvt.cd = 0.45; audio.gun('big'); boom(aim.x + rr(-1, 1), aim.y, aim.z + rr(-1, 1), 6 * m, 62 * m, { src: 'gunship', fire: 0.15, ownerId: v.id, excludeBody: v.body }); }
      else { pvt.cd = 0.07; audio.gun('mg'); const s = 2.5; blast(aim.x + rr(-s, s), aim.y, aim.z + rr(-s, s), 2.6 * m, 20 * m, { src: 'gunship', impulse: 0.4, ownerId: v.id, excludeBody: v.body }); fx.sparks(aim.x, aim.y + 0.3, aim.z, 3, 12); fx.dust(aim.x + rr(-s, s), aim.y, aim.z + rr(-s, s), 0xb0a890, 1, 1.5, 2, 1, 0.8); }
    }
    const c = G.cam;
    c.chase.pos.set(v.pos.x, 200, v.pos.z + 78); c.chase.look.set(v.pos.x, 0, v.pos.z + 4); c.chase.fov = 52;
  },
  key(code: string) {
    const v = pvt.v; if (!v) return false;
    if (code === 'KeyX') { pvt.exit(true); return true; }
    if (code === 'KeyZ' && v.kind === 'plane') { pvt.zoom = !pvt.zoom; return true; }
    if (code === 'KeyT' && v.kind === 'plane') { pvt.thermal = !pvt.thermal; G.thermal = pvt.thermal; pvt.pushUI(); return true; }
    return false;
  },
  reset() {
    pvt.shells.length = 0;
    pvt.releaseHeld();
    pvt.v = null; pvt.charge = 0; pvt.beepCd = 0;
  },
};
function yawFix(v) { return v.yaw; }
bus.on('eject', (v) => { if (pvt.v === v) pvt.exit(true, false); });
export { unlock };
