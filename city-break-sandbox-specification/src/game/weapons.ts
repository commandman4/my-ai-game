// @ts-nocheck
// Placed + delivered + exotic tools. Every tool takes the power multiplier (0.5x-2x) into radius and power.
import * as THREE from 'three';
import { G, rnd, rr, bus, phys, raycast, clamp } from './core';
import { TOOL_BY_ID } from './config';
import { fx } from './fx';
import { audio } from './audio';
import { boom, blast, sliceAt, ignite, damagePiece, dynamicInRadius } from './destruct';
import { queryStanding, W, cullPiece, setRaw } from './pieces';
import { addStat, unlock } from './stats';
import { ui } from './store';
import { city } from './city';
import { vehicles } from './vehicles';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const matTnt = new THREE.MeshStandardMaterial({ color: 0xc8362b, roughness: 0.6 });
const matC4 = new THREE.MeshStandardMaterial({ color: 0xd8d2b8, roughness: 0.7 });
const matMine = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.5, metalness: 0.4 });
const matLed = new THREE.MeshBasicMaterial({ color: 0xff3030 });
const matBeam = new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
const matSteel = new THREE.MeshStandardMaterial({ color: 0xaab4c0, roughness: 0.3, metalness: 0.8 });
const matBlack = new THREE.MeshBasicMaterial({ color: 0x000000 });
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 24);

export const weapons: any = {
  charges: [] as any[], projectiles: [] as any[], entities: [] as any[], laser: null as any,
  init(scene) { weapons.scene = scene; },
  count() { return weapons.charges.length; },
  fire(id: string, hit: any, p: number) {
    const t = TOOL_BY_ID[id];
    const radius = t.radius * p, power = t.power * p;
    const pt = hit.point;
    addStat('weapons'); bus.emit('weapon', { id, p, x: pt.x, z: pt.z });
    G.lastWeapon = id;
    const fn = weapons['fire_' + id];
    if (fn) fn(hit, radius, power, p);
  },
  // ---- placed ----
  placeCharge(kind, hit, radius, power) {
    const mat = kind === 'mine' ? matMine : kind === 'c4' ? matC4 : matTnt;
    const m = new THREE.Mesh(boxGeo, mat);
    const n = hit.normal.clone();
    if (kind === 'tnt') m.scale.set(1.2, 1.4, 1.2); else if (kind === 'c4') m.scale.set(1.3, 0.5, 0.9); else m.scale.set(1.3, 0.25, 1.3);
    m.position.copy(hit.point).addScaledVector(n, m.scale.y * 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    m.castShadow = true;
    const led = new THREE.Mesh(boxGeo, matLed); led.scale.set(0.2, 0.2, 0.2); led.position.set(0.25, 0.55, 0.2); m.add(led);
    weapons.scene.add(m);
    weapons.charges.push({ kind, mesh: m, led, radius, power, t: 0, fuse: -1, x: m.position.x, y: m.position.y, z: m.position.z, piece: hit.piece });
    ui.set({ c4: weapons.charges.filter((c) => c.kind !== 'mine').length });
    audio.beep(520, 0.05);
  },
  fire_tnt(h, r, p) { weapons.placeCharge('tnt', h, r, p); },
  fire_c4(h, r, p) { weapons.placeCharge('c4', h, r, p); },
  fire_mine(h, r, p) { weapons.placeCharge('mine', h, r, p); },
  detonateAll() {
    const list = weapons.charges.filter((c) => c.kind !== 'mine' && c.fuse < 0);
    list.forEach((c, i) => { c.fuse = i * 0.06; });
    if (list.length) { addStat('weapons', 0); audio.beep(300, 0.12); }
  },
  explodeCharge(c) {
    const i = weapons.charges.indexOf(c); if (i < 0) return;
    weapons.charges.splice(i, 1);
    weapons.scene.remove(c.mesh);
    ui.set({ c4: weapons.charges.filter((q) => q.kind !== 'mine').length });
    if (c.kind === 'mine') boom(c.x, c.y, c.z, c.radius, c.power, { src: 'mine', up: 0.9, vertical: true, impulse: 1.4, fire: 0.2 });
    else boom(c.x, c.y, c.z, c.radius, c.power, { src: c.kind, fire: 0.25 });
  },
  // ---- delivered ----
  fire_rocket(h, r, p) {
    const t = h.point, f = G.focus || new THREE.Vector3();
    const dir = new THREE.Vector3(t.x - f.x, 0, t.z - f.z); if (dir.lengthSq() < 1) dir.set(1, 0, 0.3); dir.normalize();
    const start = new THREE.Vector3(t.x - dir.x * 70, Math.max(35, t.y + 30), t.z - dir.z * 70);
    const m = new THREE.Mesh(cylGeo, matSteel); m.scale.set(0.35, 2.2, 0.35); weapons.scene.add(m);
    audio.whoosh(1.3, 900, 0.3);
    weapons.projectiles.push({ kind: 'rocket', mesh: m, pos: start, target: t.clone(), speed: 85, r, power: p, src: 'rocket', trail: 'smoke' });
  },
  fire_missile(h, r, p) {
    const t = h.point;
    const m = new THREE.Mesh(cylGeo, matSteel); m.scale.set(0.5, 3.2, 0.5); weapons.scene.add(m);
    audio.whoosh(1.5, 500, 0.45);
    weapons.projectiles.push({ kind: 'missile', mesh: m, pos: new THREE.Vector3(t.x, t.y + 260, t.z), target: t.clone(), speed: 170, r, power: p, src: 'missile', trail: 'smoke' });
  },
  fire_nuke(h, r, power, pw) {
    const t = h.point.clone();
    const e = { t: 0, x: t.x, y: t.y, z: t.z, r, p: pw, stage: 0, update(dt) { return weapons.nukeUpdate(e, dt); }, head: 0 };
    fx.screenFlash(1); fx.flash(t.x, t.y + 5, t.z, 400000, 0xfff4d0); fx.dome(t.x, t.y, t.z, r * 0.5, 0.9, 0xffffff);
    fx.shake(0.25); audio.duck(8, 1500);
    G.nuke = true;
    fx.add(e);
    bus.emit('nuke', { x: t.x, z: t.z });
    // stage 1: the light has already arrived; weak early heat wave (steel survives, glass does not)
    blast(t.x, t.y, t.z, r * 0.55, 950 * pw * 0.45, { src: 'nuke', impulse: 0.8, up: 0.15 });
  },
  nukeUpdate(e, dt) {
    e.t += dt;
    const { x, y, z, r } = e;
    if (e.stage === 0 && e.t > 0.9) {
      e.stage = 1;
      const pw = e.p;
      blast(x, y, z, r, 950 * pw, { src: 'nuke', impulse: 1, up: 0.2 });
      fx.ring(x, 0, z, r * 1.5, 2.4, 0xfff0d0, 0.8); fx.ring(x, 0, z, r * 1.1, 1.8, 0xffa860, 0.7);
      fx.dome(x, y + 2, z, r * 0.55, 1.6, 0xffc070);
      fx.shake(1); fx.rumbleAdd(1); audio.explosion(10 * Math.min(2, e.p)); audio.thump(0.8, 40);
      if (fx.hooks.crater) fx.hooks.crater(x, z, r * 0.3, 4);
      fx.screenFlash(0.6);
      G.lastBlast = { x, y, z, power: 950 * pw, t: G.time };
    }
    // mushroom cloud: stem climbs, cap blooms
    const H = r * 1.5, tt = e.t;
    e.head = H * (1 - Math.exp(-tt / 3.2));
    if (tt < 12) {
      const n = Math.ceil(10 * fx.q());
      for (let i = 0; i < n; i++) {
        const hh = rnd() * e.head, a = rnd() * 6.283, w = r * (0.05 + 0.04 * rnd()) * (1 + (1 - hh / H) * 1.2);
        fx.dustP.spawn(x + Math.cos(a) * w, hh, z + Math.sin(a) * w, Math.cos(a) * 2, 6, Math.sin(a) * 2, 4, r * 0.14, 0.45, 0.4, 0.38, 0.55, 1.4, 0.4, 0);
        if (hh < e.head * 0.5 && tt < 5) fx.glowP.spawn(x + Math.cos(a) * w, hh, z + Math.sin(a) * w, 0, 3, 0, 1.2, r * 0.12, 1, 0.5, 0.15, 0.9, 0.5, 0.5, 0);
      }
      const capR = r * 0.55 * (1 - Math.exp(-tt / 2.5));
      for (let i = 0; i < n * 2; i++) {
        const a = rnd() * 6.283, ring = capR * (0.7 + rnd() * 0.5), vy = rr(-1, 3);
        fx.dustP.spawn(x + Math.cos(a) * ring * 0.9, e.head + rr(-r * 0.05, r * 0.12), z + Math.sin(a) * ring * 0.9, Math.cos(a) * 3, vy, Math.sin(a) * 3, 4, r * 0.22, 0.5, 0.42, 0.4, 0.5, 1.2, 0.5, 0);
        if (tt < 6) fx.glowP.spawn(x + Math.cos(a) * ring * 0.6, e.head, z + Math.sin(a) * ring * 0.6, 0, 2, 0, 1.3, r * 0.2, 1, 0.45 + rnd() * 0.2, 0.1, 0.8, 0.4, 0.5, 0);
      }
    }
    if (tt < 5) fx.rumbleAdd(0.6);
    return tt < 12;
  },
  fire_meteor(h, r, pwr) {
    const t = h.point; const p = pwr / 480;
    const dir = new THREE.Vector3(0.35, -1, 0.2).normalize();
    const start = t.clone().addScaledVector(dir, -320);
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x3a2a22, emissive: 0xff5a10, emissiveIntensity: 1.6, flatShading: true }));
    m.scale.setScalar(3.5 + p * 2); weapons.scene.add(m);
    audio.whoosh(3.2, 300, 0.6);
    weapons.projectiles.push({ kind: 'meteor', mesh: m, pos: start, dir, speed: 135, target: t.clone(), r, p, src: 'meteor', trail: 'fire', pen: 0 });
    bus.emit('meteor', { x: t.x, z: t.z });
  },
  fire_laser(h, r, pwr) { const p = pwr / 40; weapons.laser = { x: h.point.x, z: h.point.z, p, r, acc: 0, started: G.time }; weapons.laserMesh(); },
  laserMesh() {
    if (weapons.laserObj) return;
    const m = new THREE.Mesh(cylGeo, matBeam); m.scale.set(0.8, 400, 0.8); m.frustumCulled = false; weapons.scene.add(m); weapons.laserObj = m;
  },
  laserMove(point) { if (weapons.laser) { weapons.laser.x = point.x; weapons.laser.z = point.z; } },
  laserEnd() { weapons.laser = null; if (weapons.laserObj) { weapons.scene.remove(weapons.laserObj); weapons.laserObj = null; } },
  // ---- exotic ----
  fire_blackhole(h, r, p) {
    const t = h.point;
    const g = new THREE.Group();
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), matBlack);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 3.2, 48), new THREE.MeshBasicMaterial({ color: 0xff8a30, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = -1.2; g.add(core, ring); g.position.set(t.x, t.y + 14 * p, t.z); weapons.scene.add(g);
    weapons.entities.push({ kind: 'bh', g, core, ring, x: t.x, y: t.y + 14 * p, z: t.z, r, p, t: 0, life: 8 });
    audio.whoosh(8, 120, 0.5);
  },
  fire_emp(h, r) {
    const t = h.point;
    fx.ring(t.x, 1, t.z, r, 1.2, 0x66ccff, 0.9); fx.dome(t.x, t.y, t.z, r * 0.8, 0.8, 0x66bbff);
    fx.screenFlash(0.25); audio.zap(); audio.explosion(0.4);
    let n = 0;
    queryStanding(t.x, t.y, t.z, r, (pc) => { if (pc.electronic && !pc.emp) { pc.emp = true; setRaw(pc, 0.06, 0.06, 0.07); n++; } });
    const v = vehicles.emp(t.x, t.z, r);
    bus.emit('emp', { n, v, x: t.x, z: t.z });
  },
  fire_blade(h, r, p) {
    const t = h.point, f = G.focus || new THREE.Vector3();
    const side = Math.abs(t.x - f.x) > Math.abs(t.z - f.z) ? 'x' : 'z';
    const sgn = side === 'x' ? Math.sign(t.x - f.x) || 1 : Math.sign(t.z - f.z) || 1;
    const dir = side === 'x' ? new THREE.Vector3(sgn, 0, 0) : new THREE.Vector3(0, 0, sgn);
    const y = clamp(t.y, 1.5, 120);
    const start = t.clone().addScaledVector(dir, -50); start.y = y;
    const m = new THREE.Mesh(cylGeo, matSteel); m.scale.set(r * 0.55, 0.3, r * 0.55); m.castShadow = true; weapons.scene.add(m);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 1, 24), new THREE.MeshBasicMaterial({ color: 0xffe0a0, side: THREE.DoubleSide, transparent: true, opacity: 0.6 }));
    ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(r * 0.6); m.add(ring);
    audio.whoosh(4, 900, 0.4);
    weapons.entities.push({ kind: 'blade', mesh: m, pos: start, dir, t: 0, y, r: r * 0.55, life: 100 / 38, p });
  },
  fire_tesla(h, r, pwr) {
    const p = pwr / 60;
    weapons.lightning(h.point.x, h.point.y, h.point.z, r, 'tesla', 10 + Math.round(p * 4), 18 + p * 6);
  },
  lightning(x, y, z, radius, src, hops = 8, jump = 18) {
    // chain between conductive things, starting at the strike point
    const nodes: any[] = [];
    queryStanding(x, y, z, radius, (pc) => { if (pc.conductive || pc.mat === 'steel' || pc.electronic) nodes.push({ x: pc.cx, y: pc.cy + pc.hy, z: pc.cz, pc }); });
    const cur = { x, y: Math.max(y, 0.5), z };
    fx.bolt({ x: x + rr(-10, 10), y: 120, z: z + rr(-10, 10) }, cur, 0xe0ecff);
    fx.flash(x, 6, z, 8000, 0xbfd0ff); audio.zap(); fx.shakeAt(x, 0, z, 120);
    const used = new Set<any>();
    let n = 0;
    for (let i = 0; i < hops; i++) {
      let best: any = null, bd = jump;
      for (const c of nodes) { if (used.has(c)) continue; const d = Math.hypot(c.x - cur.x, c.y - cur.y, c.z - cur.z); if (d < bd) { bd = d; best = c; } }
      const veh = vehicles.nearest(cur.x, cur.z, jump * 0.8, used);
      if (veh && (!best || Math.hypot(veh.pos.x - cur.x, veh.pos.z - cur.z) < bd)) {
        used.add(veh);
        fx.bolt(cur, { x: veh.pos.x, y: veh.pos.y + 1, z: veh.pos.z }, 0xcfe0ff);
        vehicles.zap(veh, src);
        cur.x = veh.pos.x; cur.y = veh.pos.y + 1; cur.z = veh.pos.z; n++;
        continue;
      }
      if (!best) break;
      used.add(best);
      fx.bolt(cur, best, 0xcfe0ff);
      cur.x = best.x; cur.y = best.y; cur.z = best.z; n++;
      const pc = best.pc;
      damagePiece(pc, 70, src, best.x, best.y, best.z, 0.4);
      blast(best.x, best.y, best.z, 3.5, 40, { src, impulse: 0.4 });
      if (pc.electronic) { pc.emp = true; setRaw(pc, 0.06, 0.06, 0.07); }
      fx.sparks(best.x, best.y, best.z, 6, 10, 0xcfe0ff);
      ignite(best.x, best.y, best.z, 'lightning', 1);
    }
    ignite(x, y, z, 'lightning', 1);
    bus.emit('lightning', { x, z, n });
  },
  // ---- per-frame ----
  update(dt: number) {
    for (let i = weapons.charges.length - 1; i >= 0; i--) {
      const c = weapons.charges[i];
      c.t += dt;
      c.led.visible = Math.floor(c.t * (c.fuse >= 0 ? 12 : 1.6)) % 2 === 0;
      if (c.fuse >= 0) { c.fuse -= dt; if (c.fuse <= 0) { weapons.explodeCharge(c); continue; } }
      if (c.kind === 'mine' && vehicles.anyNear(c.x, c.z, 3.2)) { c.fuse = 0; weapons.explodeCharge(c); }
      else if (c.kind === 'mine' && c.t > 0.5 && G.time - G.lastBlast.t < 0.2 && Math.hypot(G.lastBlast.x - c.x, G.lastBlast.z - c.z) < 14) { c.fuse = 0.08; }
    }
    // charges set off by nearby blasts: chain reactions
    // (handled in the 'blast' bus listener below)
    for (let i = weapons.projectiles.length - 1; i >= 0; i--) {
      const pr = weapons.projectiles[i];
      const step = pr.speed * dt;
      let dir = pr.dir;
      if (!dir) { dir = pr.target.clone().sub(pr.pos); const d = dir.length(); dir.normalize(); if (d <= step) { weapons.impact(pr, pr.target); weapons.projectiles.splice(i, 1); continue; } }
      if (pr.kind === 'meteor') {
        const hit = raycast(pr.pos, dir, step + 4);
        if (hit && hit.piece && pr.pen < 3) {
          pr.pen++; boom(hit.point.x, hit.point.y, hit.point.z, pr.r * 0.5, pr.p * 480 * 0.7, { src: 'meteor', vertical: true, impulse: 0.8, quiet: pr.pen > 1 });
          pr.speed *= 0.8; fx.shake(0.3);
        } else if (pr.pos.y <= 1.5 || (hit && !hit.piece)) { weapons.impact(pr, hit ? hit.point : pr.pos); weapons.projectiles.splice(i, 1); continue; }
      }
      pr.pos.addScaledVector(dir, step);
      pr.mesh.position.copy(pr.pos);
      pr.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate().multiplyScalar(-1));
      if (pr.trail === 'smoke') { fx.smoke(pr.pos.x, pr.pos.y, pr.pos.z, 1, 1.4, 0.5, 1.6, 0.6); fx.fire(pr.pos.x, pr.pos.y, pr.pos.z, 1, 1.2, 0, 0.25); }
      else { fx.fire(pr.pos.x, pr.pos.y, pr.pos.z, 4, 5, 2, 1); fx.smoke(pr.pos.x, pr.pos.y, pr.pos.z, 2, 6, 3, 3, 0.3); }
    }
    for (let i = weapons.entities.length - 1; i >= 0; i--) {
      const e = weapons.entities[i];
      if (e.kind === 'bh' ? weapons.updateBH(e, dt) === false : weapons.updateBlade(e, dt) === false) weapons.entities.splice(i, 1);
    }
    if (weapons.laser) weapons.updateLaser(dt);
  },
  impact(pr, pt) {
    weapons.scene.remove(pr.mesh);
    if (pr.kind === 'meteor') {
      boom(pt.x, Math.max(pt.y, 0.5), pt.z, pr.r, 480 * pr.p, { src: 'meteor', vertical: true, fire: 0.9 });
      fx.ring(pt.x, 0, pt.z, pr.r * 2.2, 1.6, 0xffc080, 0.8);
      if (fx.hooks.crater) fx.hooks.crater(pt.x, pt.z, pr.r * 0.55, 3.5);
      fx.shake(0.8); fx.rumbleAdd(0.8);
    } else boom(pt.x, pt.y, pt.z, pr.r, pr.power, { src: pr.src, fire: 0.35 });
  },
  updateBH(e, dt) {
    e.t += dt;
    const k = Math.min(1, e.t / 1.2) * (e.t > e.life - 0.5 ? Math.max(0, (e.life - e.t) / 0.5) : 1);
    e.core.scale.setScalar(Math.max(0.1, 4 * e.p * k + 1)); e.ring.scale.setScalar(Math.max(0.1, 3 * e.p * k + 1));
    e.ring.rotation.z += dt * 3;
    // swirl particles
    for (let i = 0; i < 4; i++) {
      const a = rnd() * 6.283, d = e.r * (0.2 + rnd() * 0.6);
      fx.glowP.spawn(e.x + Math.cos(a) * d, e.y + rr(-6, 6), e.z + Math.sin(a) * d, -Math.cos(a) * d * 1.2 - Math.sin(a) * d * 0.6, 0, -Math.sin(a) * d * 1.2 + Math.cos(a) * d * 0.6, 0.8, 1.6, 1, 0.5, 0.15, 0.7, -0.5, 0, 0);
    }
    fx.rumbleAdd(0.4);
    // standing pieces are torn off by increasing tidal force; the near ones go whole
    queryStanding(e.x, e.y, e.z, e.r, (pc, d) => {
      const f = Math.pow(1 - d / e.r, 1.5);
      damagePiece(pc, 420 * f * dt * 3 * (e.p > 1 ? e.p : 1), 'blackhole', e.x, e.y, e.z, 0.05);
    });
    const eat = 5 + 3 * e.p;
    dynamicInRadius(e.x, e.y, e.z, e.r, (body, col) => {
      const t = body.translation();
      const dx = e.x - t.x, dy = e.y - t.y, dz = e.z - t.z, d = Math.hypot(dx, dy, dz) || 1;
      const pc = phys.colliderToPiece.get(col.handle);
      if (d < eat) { if (pc && pc.state !== 0) { cullPiece(pc); } return; }
      const m = body.mass(), f = m * (30 + 400 / (d + 6)) * dt;
      body.applyImpulse({ x: (dx / d) * f + (dz / d) * f * 0.3, y: (dy / d) * f + m * 17 * dt, z: (dz / d) * f - (dx / d) * f * 0.3 }, true);
    });
    vehicles.pullTo(e.x, e.y, e.z, e.r, dt, eat);
    if (G.cam && G.focus) { const d = Math.hypot(G.focus.x - e.x, G.focus.z - e.z); if (d < e.r * 3) G.cam.pull(e.x, e.z, 0.5 * dt * (1 - d / (e.r * 3))); }
    if (e.t >= e.life) {
      weapons.scene.remove(e.g);
      boom(e.x, Math.max(e.y - 10, 1), e.z, e.r * 0.5, 320 * e.p, { src: 'blackhole', quiet: false, impulse: 1.5, noMark: true });
      fx.ring(e.x, 0, e.z, e.r * 1.6, 1.4, 0x9a6bff, 0.8); fx.screenFlash(0.35);
      return false;
    }
  },
  updateBlade(e, dt) {
    e.t += dt;
    e.pos.addScaledVector(e.dir, 38 * dt);
    e.mesh.position.copy(e.pos); e.mesh.rotation.y += dt * 40;
    sliceAt(e.pos.x, e.y, e.pos.z, e.r);
    if (rnd() < 0.5) fx.sparks(e.pos.x, e.y, e.pos.z, 2, 8, 0xffe0a0);
    fx.rumbleAdd(0.2);
    if (e.t > e.life) { weapons.scene.remove(e.mesh); return false; }
  },
  updateLaser(dt) {
    const L = weapons.laser;
    weapons.laserObj.position.set(L.x, 200, L.z);
    const dur = G.time - L.started;
    fx.fire(L.x, 0.5, L.z, 3, 3, 6, 0.7); fx.smoke(L.x, 1, L.z, 1, 4, 5, 3, 0.2);
    fx.sparks(L.x, 1, L.z, 2, 14, 0xffd070);
    fx.rumbleAdd(0.15); fx.flash(L.x, 3, L.z, 2500, 0xff6040);
    const rad = 3.2 * L.p;
    for (let y = 1; y < 90; y += 4.5) {
      queryStanding(L.x, y, L.z, rad + 1, (pc, d) => { if (d < rad) damagePiece(pc, 360 * dt * (1 - d / (rad * 1.3)), 'laser', L.x, y, L.z, 0.1); });
    }
    L.acc += dt;
    if (L.acc > 0.25) { L.acc = 0; if (fx.hooks.crater && rnd() < 0.2) fx.decal(L.x, L.z, 2.2); ignite(L.x, 1, L.z, 'laser'); }
    audio.rumbleHint?.(0.3);
    vehicles.laserHit(L.x, L.z, rad + 1, dt);
    if (dur > 25) weapons.laserEnd();
  },
  reset() {
    for (const c of weapons.charges) weapons.scene.remove(c.mesh);
    weapons.charges.length = 0;
    for (const p of weapons.projectiles) weapons.scene.remove(p.mesh);
    weapons.projectiles.length = 0;
    for (const e of weapons.entities) { weapons.scene.remove(e.g || e.mesh); }
    weapons.entities.length = 0;
    weapons.laserEnd();
    ui.set({ c4: 0 });
  },
};

// charges detonate when a nearby explosion touches them
bus.on('blast', (b) => {
  for (const c of weapons.charges) {
    if (c.fuse >= 0 || b.src === 'c4' && c.kind === 'c4') continue;
    const d = Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z);
    if (d < b.radius * 0.8 && c.kind !== 'mine') c.fuse = 0.08 + d * 0.01;
  }
});
export { unlock, city, W };
