// @ts-nocheck
// Placed + delivered + exotic tools. Every tool takes the power multiplier (0.5x-2x) into radius and power.
import * as THREE from 'three';
import { G, rnd, rr, bus, phys, raycast, clamp } from './core';
import { QUERY_PROJECTILE } from './groups';
import { TOOL_BY_ID } from './config';
import { fx } from './fx';
import { audio } from './audio';
import { boom, blast, sliceAt, ignite, ignitePiece, extinguish, removePieceDirect, damagePiece, dynamicInRadius } from './destruct';
import { queryStanding, cullPiece, setRaw, release, takeSnapshot, restoreSnapshot, W } from './pieces';
import { addStat } from './stats';
import { ui } from './store';
import { vehicles } from './vehicles';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const matTnt = new THREE.MeshStandardMaterial({ color: 0xc8362b, roughness: 0.6 });
const matC4 = new THREE.MeshStandardMaterial({ color: 0xd8d2b8, roughness: 0.7 });
const matMine = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.5, metalness: 0.4 });
const matLed = new THREE.MeshBasicMaterial({ color: 0xff3030 });
const matBeam = new THREE.MeshBasicMaterial({ color: 0xff3a2a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
const matSteel = new THREE.MeshStandardMaterial({ color: 0xaab4c0, roughness: 0.3, metalness: 0.8 });
const matBlack = new THREE.MeshBasicMaterial({ color: 0x000000 });
const matMeteor = new THREE.MeshStandardMaterial({ color: 0x3a2a22, emissive: 0xff5a10, emissiveIntensity: 1.6, flatShading: true });
const matBhRing = new THREE.MeshBasicMaterial({ color: 0xff8a30, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
const matCrane = new THREE.MeshStandardMaterial({ color: 0xd9a21b, roughness: 0.45, metalness: 0.65 });
const matBall = new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.35, metalness: 0.85 });
const matLev = new THREE.MeshBasicMaterial({ color: 0x9b6bff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
const matTunnel = new THREE.MeshStandardMaterial({ color: 0xc87432, emissive: 0xff6218, emissiveIntensity: 0.18, roughness: 0.5 });
const matBladeRing = new THREE.MeshBasicMaterial({ color: 0xffe0a0, side: THREE.DoubleSide, transparent: true, opacity: 0.6 });
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 24);
const meteorGeo = new THREE.IcosahedronGeometry(1, 1);
const bhCoreGeo = new THREE.SphereGeometry(1, 20, 14);
const bhRingGeo = new THREE.RingGeometry(1.4, 3.2, 48);
const bladeRingGeo = new THREE.RingGeometry(0.2, 1, 24);
const _upY = new THREE.Vector3(0, 1, 0);
const _off = new THREE.Vector3();
const _cq = new THREE.Quaternion();
const _laserHit = new Set<any>();

export const weapons: any = {
  charges: [] as any[], projectiles: [] as any[], entities: [] as any[], laser: null as any, lastSnapT: -99,
  init(scene) { weapons.scene = scene; },
  count() { return weapons.charges.length; },
  saveSnap(force = false) {
    if (!force && G.time - weapons.lastSnapT < 1.5) return;
    weapons.lastSnapT = G.time;
    takeSnapshot();
    ui.set({ snapshots: W.snapshots.length });
  },
  fire(id: string, hit: any, p: number) {
    const t = TOOL_BY_ID[id];
    if (!t) return;
    const radius = t.radius * p, power = t.power * p;
    const pt = hit.point;
    // Save compact piece snapshot (3-deep ring buffer for Reverser tool, throttled >= 1.5s)
    if (id !== 'reverser' && id !== 'tnt' && id !== 'c4' && id !== 'mine') {
      weapons.saveSnap(false);
    }
    addStat('weapons'); bus.emit('weapon', { id, p, x: pt.x, z: pt.z });
    G.lastWeapon = id;
    const fn = weapons['fire_' + id];
    if (fn) fn(hit, radius, power, p);
  },
  // ---- placed ----
  placeCharge(kind, hit, radius, power) {
    const mat = kind === 'mine' ? matMine : kind === 'c4' ? matC4 : matTnt;
    const m = new THREE.Mesh(boxGeo, mat);
    const n = _off.copy(hit.normal);
    if (n.lengthSq() < 1e-6) n.set(0, 1, 0); else n.normalize();
    if (kind === 'tnt') m.scale.set(1.2, 1.4, 1.2); else if (kind === 'c4') m.scale.set(1.3, 0.5, 0.9); else m.scale.set(1.3, 0.25, 1.3);
    m.position.copy(hit.point).addScaledVector(n, m.scale.y * 0.5);
    m.quaternion.setFromUnitVectors(_upY, n);
    m.castShadow = true;
    const led = new THREE.Mesh(boxGeo, matLed); led.scale.set(0.2, 0.2, 0.2); led.position.set(0.25, 0.55, 0.2); m.add(led);
    weapons.scene.add(m);
    const pc = hit.piece || null;
    const ox = pc ? m.position.x - pc.cx : 0;
    const oy = pc ? m.position.y - pc.cy : 0;
    const oz = pc ? m.position.z - pc.cz : 0;
    weapons.charges.push({ kind, mesh: m, led, radius, power, t: 0, fuse: -1, x: m.position.x, y: m.position.y, z: m.position.z, piece: pc, ox, oy, oz });
    ui.set({ c4: weapons.charges.filter((c) => c.kind !== 'mine').length });
    audio.beep(520, 0.05);
  },
  fire_hammer(h) {
    let target = h.piece;
    if (!target) {
      let bd = 1e9;
      queryStanding(h.point.x, h.point.y, h.point.z, 3.5, (pc, d) => { if (d < bd) { bd = d; target = pc; } });
    }
    if (target && removePieceDirect(target, { cleanCut: false, src: 'hammer' })) {
      fx.dust(target.cx, target.cy, target.cz, 0xbcb6aa, 6, 2.2, 2.0, 1.0);
      audio.thump(0.32, 95);
    }
  },
  fire_shaped(h) {
    let target = h.piece;
    if (!target) {
      let bd = 1e9;
      queryStanding(h.point.x, h.point.y, h.point.z, 4.0, (pc, d) => { if (d < bd) { bd = d; target = pc; } });
    }
    if (target && removePieceDirect(target, { cleanCut: true, src: 'shaped' })) {
      fx.sparks(target.cx, target.cy, target.cz, 12, 10, 0xffe49a);
      fx.dust(target.cx, target.cy, target.cz, 0xc8c0b4, 8, 2.6, 2.8, 0.8);
      audio.explosion(0.35, 0);
    }
  },
  fire_incendiary(h) {
    let target = h.piece;
    if (!target) {
      let bd = 1e9;
      queryStanding(h.point.x, h.point.y, h.point.z, 5.0, (pc, d) => { if (d < bd) { bd = d; target = pc; } });
    }
    if (target) {
      const em = ignitePiece(target, 'incendiary', 95, 45);
      if (em) {
        fx.sparks(target.cx, target.cy, target.cz, 10, 6, 0xff9a2a);
        audio.whoosh(0.35, 850, 0.25);
      }
    } else {
      ignite(h.point.x, h.point.y, h.point.z, 'incendiary');
    }
  },
  fire_extinguisher(h, r) {
    extinguish(h.point.x, h.point.y, h.point.z, Math.max(8, r || 10), 240);
  },
  fire_tnt(h, r, p) { weapons.placeCharge('tnt', h, r, p); },
  fire_c4(h, r, p) { weapons.placeCharge('c4', h, r, p); },
  fire_mine(h, r, p) { weapons.placeCharge('mine', h, r, p); },
  detonateAll() {
    const list = weapons.charges.filter((c) => c.kind !== 'mine' && c.fuse < 0);
    if (list.length) {
      // Snapshot pre-blast world state so Reverser can undo placed C4/TNT demolitions
      weapons.saveSnap(true);
      list.forEach((c, i) => { c.fuse = i * 0.06; });
      audio.beep(300, 0.12);
    }
  },
  explodeCharge(c) {
    const i = weapons.charges.indexOf(c); if (i < 0) return;
    if (c.kind === 'mine') weapons.saveSnap(false);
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
  fire_nuke(h, r, _power, pw) {
    const t = h.point.clone();
    const e = { t: 0, pAcc: 0, x: t.x, y: t.y, z: t.z, r, p: pw, stage: 0, update(dt) { return weapons.nukeUpdate(e, dt); }, head: 0 };
    fx.screenFlash(1); fx.flash(t.x, t.y + 5, t.z, 400000, 0xfff4d0); fx.dome(t.x, t.y, t.z, r * 0.5, 0.9, 0xffffff);
    fx.shake(0.25); audio.duck(8, 1500);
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
    // mushroom cloud: stem climbs, cap blooms (dt-paced so high-Hz / slow-mo won't flood the ring buffer)
    const H = r * 1.5, tt = e.t;
    e.head = H * (1 - Math.exp(-tt / 3.2));
    e.pAcc += dt;
    if (tt < 12 && e.pAcc >= 1 / 30) {
      e.pAcc = Math.min(e.pAcc - 1 / 30, 1 / 30);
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
  fire_meteor(h, r, pwr, pw = 1) {
    const t = h.point;
    const dir = new THREE.Vector3(0.35, -1, 0.2).normalize();
    const start = t.clone().addScaledVector(dir, -320);
    const m = new THREE.Mesh(meteorGeo, matMeteor);
    m.scale.setScalar(3.5 + pw * 2); weapons.scene.add(m);
    audio.whoosh(3.2, 300, 0.6);
    weapons.projectiles.push({ kind: 'meteor', mesh: m, pos: start, dir, speed: 135, target: t.clone(), r, power: pwr, p: pw, src: 'meteor', trail: 'fire', pen: 0 });
    bus.emit('meteor', { x: t.x, z: t.z });
  },
  fire_laser(h, r, _pwr, pw = 1) { weapons.laser = { x: h.point.x, z: h.point.z, p: pw, r, acc: 0, started: G.time }; weapons.laserMesh(); },
  laserMesh() {
    if (weapons.laserObj) return;
    const m = new THREE.Mesh(cylGeo, matBeam); m.scale.set(0.8, 400, 0.8); m.frustumCulled = false; weapons.scene.add(m); weapons.laserObj = m;
  },
  laserMove(point) { if (weapons.laser) { weapons.laser.x = point.x; weapons.laser.z = point.z; } },
  laserEnd() { weapons.laser = null; if (weapons.laserObj) { weapons.scene.remove(weapons.laserObj); weapons.laserObj = null; } },
  // ---- exotic ----
  fire_blackhole(h, r, _pwr, pw = 1) {
    const t = h.point;
    const g = new THREE.Group();
    const core = new THREE.Mesh(bhCoreGeo, matBlack);
    const ring = new THREE.Mesh(bhRingGeo, matBhRing);
    ring.rotation.x = -1.2; g.add(core, ring); g.position.set(t.x, t.y + 14 * pw, t.z); weapons.scene.add(g);
    weapons.entities.push({ kind: 'bh', g, core, ring, x: t.x, y: t.y + 14 * pw, z: t.z, r, p: pw, t: 0, pAcc: 0, life: 8 });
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
  fire_blade(h, r, _pwr, pw = 1) {
    const t = h.point, f = G.focus || new THREE.Vector3();
    const side = Math.abs(t.x - f.x) > Math.abs(t.z - f.z) ? 'x' : 'z';
    const sgn = side === 'x' ? Math.sign(t.x - f.x) || 1 : Math.sign(t.z - f.z) || 1;
    const dir = side === 'x' ? new THREE.Vector3(sgn, 0, 0) : new THREE.Vector3(0, 0, sgn);
    const y = clamp(t.y, 1.5, 120);
    const start = t.clone().addScaledVector(dir, -50); start.y = y;
    const m = new THREE.Mesh(cylGeo, matSteel); m.scale.set(r * 0.55, 0.3, r * 0.55); m.castShadow = true; weapons.scene.add(m);
    const ring = new THREE.Mesh(bladeRingGeo, matBladeRing);
    // Relative to parent `m` (already scaled by r * 0.55 in X/Z) so world radius matches blade radius (~1.12x)
    ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(1.12); m.add(ring);
    audio.whoosh(4, 900, 0.4);
    weapons.entities.push({ kind: 'blade', mesh: m, pos: start, dir, t: 0, y, r: r * 0.55, life: 100 / 38, p: pw });
  },
  fire_tesla(h, r, _pwr, pw = 1) {
    // Rain / storm gameplay synergy (Section 8.3): wet air extends Tesla range, jump distance & chain hops!
    const wm = G.weatherMods || { teslaMul: 1, teslaRangeMul: 1 };
    const hops = Math.round((10 + Math.round(pw * 4)) * wm.teslaMul);
    const jump = (18 + pw * 6) * wm.teslaRangeMul;
    weapons.lightning(h.point.x, h.point.y, h.point.z, r * wm.teslaRangeMul, 'tesla', hops, jump, wm.teslaMul);
  },
  // ---- NEW v3.0 Tool 1: Wrecking Crane ----
  fire_crane(h, r, pwr, pw = 1) {
    const pt = h.point;
    const g = new THREE.Group();
    const f = G.focus || new THREE.Vector3();
    const yaw = Math.atan2(pt.x - f.x, pt.z - f.z);
    g.position.set(pt.x - Math.sin(yaw) * 14, 0, pt.z - Math.cos(yaw) * 14);
    g.rotation.y = yaw;
    const mastH = 34 * clamp(pw, 0.8, 1.4);
    const mast = new THREE.Mesh(boxGeo, matCrane); mast.scale.set(2.2, mastH, 2.2); mast.position.set(0, mastH * 0.5, 0); g.add(mast);
    const jib = new THREE.Mesh(boxGeo, matCrane); jib.scale.set(1.6, 1.6, 20); jib.position.set(0, mastH + 0.6, 8); g.add(jib);
    const pivot = new THREE.Group(); pivot.position.set(0, mastH, 14); g.add(pivot);
    const cableLen = Math.max(10, mastH - Math.max(4, pt.y));
    const cable = new THREE.Mesh(cylGeo, matSteel); cable.scale.set(0.18, cableLen, 0.18); cable.position.set(0, -cableLen * 0.5, 0); pivot.add(cable);
    const ballR = 2.6 * clamp(pw, 0.75, 1.45);
    const ball = new THREE.Mesh(bhCoreGeo, matBall); ball.scale.setScalar(ballR); ball.position.set(0, -cableLen, 0); pivot.add(ball);
    weapons.scene.add(g);
    audio.thump(0.5, 95);
    weapons.entities.push({
      kind: 'crane', g, pivot, ball, cableLen, ballR, r, pwr, p: pw,
      t: 0, life: 6.2, hitCd: 0, swings: 0,
    });
  },
  // ---- NEW v3.0 Tool 2: Subterranean Tunneler ----
  fire_tunneler(h, r, pwr, pw = 1) {
    const pt = h.point, f = G.focus || new THREE.Vector3();
    const dir = new THREE.Vector3(pt.x - f.x, 0, pt.z - f.z);
    if (dir.lengthSq() < 1) dir.set(0, 0, 1);
    dir.normalize();
    const m = new THREE.Mesh(cylGeo, matTunnel);
    m.scale.set(1.6, 4.5, 1.6);
    m.position.set(pt.x, 0.4, pt.z);
    m.quaternion.setFromUnitVectors(_upY, dir);
    weapons.scene.add(m);
    audio.whoosh(2.2, 110, 0.6);
    weapons.entities.push({
      kind: 'tunneler', mesh: m, pos: new THREE.Vector3(pt.x, 0.2, pt.z), dir,
      r, pwr, p: pw, t: 0, life: 4.2, speed: 28 * clamp(pw, 0.7, 1.4), stepAcc: 12, pops: 0,
    });
  },
  // ---- NEW v3.0 Tool 3: Anti-Gravity Levitator ----
  fire_levitator(h, r, _pwr, pw = 1) {
    const pt = h.point;
    const g = new THREE.Group();
    g.position.set(pt.x, 0.5, pt.z);
    const dome = new THREE.Mesh(bhCoreGeo, matLev); dome.scale.set(r, r * 0.65, r); g.add(dome);
    const ring = new THREE.Mesh(bhRingGeo, matLev); ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(r * 0.34); g.add(ring);
    weapons.scene.add(g);
    audio.whoosh(4.0, 420, 0.45);
    weapons.entities.push({
      kind: 'levitator', g, dome, ring, x: pt.x, y: pt.y, z: pt.z, r, p: pw, t: 0, life: 4.5, liftT: 0,
    });
  },
  // ---- NEW v3.0 Tool 4: Time Reverser (3-snapshot rewind) ----
  fire_reverser(h, r) {
    const pt = h.point;
    const res = restoreSnapshot();
    ui.set({ snapshots: res.remaining });
    fx.ring(pt.x, 0.5, pt.z, Math.max(55, r), 1.0, 0x64f0ff, 0.85);
    fx.flash(pt.x, 12, pt.z, 2600, 0x64f0ff);
    audio.ping(res.restored > 0 ? 880 : 220, 0.22);
    bus.emit('reverser', { restored: res.restored, remaining: res.remaining, x: pt.x, z: pt.z });
  },
  lightning(x, y, z, radius, src, hops = 8, jump = 18, dmgMul = 1) {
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
      damagePiece(pc, 70 * dmgMul, src, best.x, best.y, best.z, 0.4);
      blast(best.x, best.y, best.z, 3.5 * Math.min(1.5, dmgMul), 40 * dmgMul, { src, impulse: 0.4 });
      if (pc.electronic) { pc.emp = true; setRaw(pc, 0.06, 0.06, 0.07); }
      fx.sparks(best.x, best.y, best.z, 6, 10, 0xcfe0ff);
      ignite(best.x, best.y, best.z, src, 1);
    }
    ignite(x, y, z, src, 1);
    bus.emit('lightning', { x, z, n });
  },
  // ---- per-frame ----
  update(dt: number) {
    for (let i = weapons.charges.length - 1; i >= 0; i--) {
      const c = weapons.charges[i];
      c.t += dt;
      // Keep stuck charges attached to moving/falling pieces instead of floating in mid-air
      const pc = c.piece;
      if (pc) {
        if (pc.state === 0) {
          c.x = pc.cx + c.ox; c.y = pc.cy + c.oy; c.z = pc.cz + c.oz;
          c.mesh.position.set(c.x, c.y, c.z);
        } else if (pc.state === 1 && pc.body) {
          const bt = pc.body.translation(), bq = pc.body.rotation();
          _cq.set(bq.x, bq.y, bq.z, bq.w);
          _off.set(c.ox, c.oy, c.oz).applyQuaternion(_cq);
          c.x = bt.x + _off.x; c.y = bt.y + _off.y; c.z = bt.z + _off.z;
          c.mesh.position.set(c.x, c.y, c.z);
        } else if (pc.state === 2 && pc.comp?.body) {
          const bt = pc.comp.body.translation(), bq = pc.comp.body.rotation();
          _cq.set(bq.x, bq.y, bq.z, bq.w);
          _off.set(pc.lx + c.ox, pc.ly + c.oy, pc.lz + c.oz).applyQuaternion(_cq);
          c.x = bt.x + _off.x; c.y = bt.y + _off.y; c.z = bt.z + _off.z;
          c.mesh.position.set(c.x, c.y, c.z);
        } else if (pc.state === 3) {
          weapons.scene.remove(c.mesh);
          weapons.charges.splice(i, 1);
          ui.set({ c4: weapons.charges.filter((q) => q.kind !== 'mine').length });
          continue;
        }
      }
      c.led.visible = Math.floor(c.t * (c.fuse >= 0 ? 12 : 1.6)) % 2 === 0;
      if (c.fuse >= 0) { c.fuse -= dt; if (c.fuse <= 0) { weapons.explodeCharge(c); continue; } }
      if (c.kind === 'mine' && vehicles.anyNear(c.x, c.y, c.z, 3.2)) { c.fuse = 0; weapons.explodeCharge(c); }
      else if (c.kind === 'mine' && c.t > 0.5 && G.time - G.lastBlast.t < 0.2 && Math.hypot(G.lastBlast.x - c.x, G.lastBlast.y - c.y, G.lastBlast.z - c.z) < 14) { c.fuse = 0.08; }
    }
    // charges set off by nearby blasts: chain reactions
    // (handled in the 'blast' bus listener below)
    for (let i = weapons.projectiles.length - 1; i >= 0; i--) {
      const pr = weapons.projectiles[i];
      const step = pr.speed * dt;
      let dir = pr.dir;
      if (!dir) {
        dir = pr.target.clone().sub(pr.pos);
        const d = dir.length();
        if (d <= step || d < 1e-4) { weapons.impact(pr, pr.target); weapons.projectiles.splice(i, 1); continue; }
        dir.divideScalar(d);
        const hit = raycast(pr.pos, dir, step + 0.5, undefined, { filterGroups: QUERY_PROJECTILE });
        if (hit && hit.t < d) { weapons.impact(pr, hit.point); weapons.projectiles.splice(i, 1); continue; }
      }
      if (pr.kind === 'meteor') {
        const hit = raycast(pr.pos, dir, step + 4, undefined, { filterGroups: QUERY_PROJECTILE });
        if (hit && hit.piece && pr.pen < 3) {
          pr.pen++; boom(hit.point.x, hit.point.y, hit.point.z, pr.r * 0.5, (pr.power ?? pr.p * 480) * 0.7, { src: 'meteor', vertical: true, impulse: 0.8, quiet: pr.pen > 1 });
          pr.speed *= 0.8; fx.shake(0.3);
        } else if (pr.pos.y <= 1.5 || (hit && !hit.piece)) { weapons.impact(pr, hit ? hit.point : pr.pos); weapons.projectiles.splice(i, 1); continue; }
      }
      pr.pos.addScaledVector(dir, step);
      pr.mesh.position.copy(pr.pos);
      pr.mesh.quaternion.setFromUnitVectors(_upY, dir);
      if (pr.trail === 'smoke') { fx.smoke(pr.pos.x, pr.pos.y, pr.pos.z, 1, 1.4, 0.5, 1.6, 0.6); fx.fire(pr.pos.x, pr.pos.y, pr.pos.z, 1, 1.2, 0, 0.25); }
      else { fx.fire(pr.pos.x, pr.pos.y, pr.pos.z, 4, 5, 2, 1); fx.smoke(pr.pos.x, pr.pos.y, pr.pos.z, 2, 6, 3, 3, 0.3); }
    }
    for (let i = weapons.entities.length - 1; i >= 0; i--) {
      const e = weapons.entities[i];
      let keep = true;
      if (e.kind === 'bh') keep = weapons.updateBH(e, dt) !== false;
      else if (e.kind === 'blade') keep = weapons.updateBlade(e, dt) !== false;
      else if (e.kind === 'crane') keep = weapons.updateCrane(e, dt) !== false;
      else if (e.kind === 'tunneler') keep = weapons.updateTunneler(e, dt) !== false;
      else if (e.kind === 'levitator') keep = weapons.updateLevitator(e, dt) !== false;
      if (!keep) weapons.entities.splice(i, 1);
    }
    if (weapons.laser) weapons.updateLaser(dt);
  },
  impact(pr, pt) {
    weapons.scene.remove(pr.mesh);
    if (pr.kind === 'meteor') {
      boom(pt.x, Math.max(pt.y, 0.5), pt.z, pr.r, pr.power ?? 480 * pr.p, { src: 'meteor', vertical: true, fire: 0.9 });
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
    // swirl particles (dt-paced & scaled by fx.q())
    e.pAcc = (e.pAcc || 0) + dt;
    if (e.pAcc >= 1 / 60) {
      e.pAcc = Math.min(e.pAcc - 1 / 60, 1 / 30);
      const count = Math.ceil(4 * fx.q());
      for (let i = 0; i < count; i++) {
        const a = rnd() * 6.283, d = e.r * (0.2 + rnd() * 0.6);
        fx.glowP.spawn(e.x + Math.cos(a) * d, e.y + rr(-6, 6), e.z + Math.sin(a) * d, -Math.cos(a) * d * 1.2 - Math.sin(a) * d * 0.6, 0, -Math.sin(a) * d * 1.2 + Math.cos(a) * d * 0.6, 0.8, 1.6, 1, 0.5, 0.15, 0.7, -0.5, 0, 0);
      }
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
  updateCrane(e, dt) {
    e.t += dt;
    e.hitCd -= dt;
    // Heavy pendulum sweep through the facade
    const ang = Math.sin(e.t * 3.8) * 1.15;
    e.pivot.rotation.x = -ang;
    e.g.updateMatrixWorld(true);
    const wp = new THREE.Vector3();
    e.ball.getWorldPosition(wp);
    if (e.hitCd <= 0) {
      let smashed = false;
      queryStanding(wp.x, wp.y, wp.z, e.ballR + 4.5, (pc) => {
        if (damagePiece(pc, e.pwr * 1.15, 'crane', wp.x, wp.y, wp.z, 1.3)) smashed = true;
      });
      if (smashed) {
        e.hitCd = 0.22;
        blast(wp.x, wp.y, wp.z, e.r * 0.55, e.pwr * 0.75, { src: 'crane', impulse: 1.2 });
        fx.sparks(wp.x, wp.y, wp.z, 10, 18, 0xffd880);
        fx.dust(wp.x, wp.y, wp.z, 0xb8b0a0, 8, 5, 5, 2.5);
        fx.shakeRumble(0.45);
        audio.thump(0.7, 62);
      }
    }
    if (e.t >= e.life) { weapons.scene.remove(e.g); return false; }
  },
  updateTunneler(e, dt) {
    e.t += dt;
    const move = e.speed * dt;
    e.pos.addScaledVector(e.dir, move);
    e.stepAcc += move;
    e.mesh.position.set(e.pos.x, 0.35 + Math.sin(e.t * 28) * 0.2, e.pos.z);
    fx.dust(e.pos.x, 0.4, e.pos.z, 0x7b6a55, 2, 3, 2.5, 4, 1.4);
    fx.shakeRumble(0.5);
    if (e.stepAcc >= 16 && e.pops < 7) {
      e.stepAcc = 0; e.pops++;
      boom(e.pos.x, 1.2, e.pos.z, e.r * 0.72, e.pwr, { src: 'tunneler', vertical: true, up: 0.75, fire: 0.15 });
      if (fx.hooks.crater) fx.hooks.crater(e.pos.x, e.pos.z, e.r * 0.4, 1.8);
    }
    if (e.t >= e.life || e.pops >= 7) { weapons.scene.remove(e.mesh); return false; }
  },
  updateLevitator(e, dt) {
    e.t += dt; e.liftT += dt;
    const pulse = 1 + Math.sin(e.t * 5) * 0.06;
    e.dome.scale.set(e.r * pulse, e.r * 0.65 * pulse, e.r * pulse);
    e.ring.rotation.z += dt * 2.5;
    if (e.liftT > 0.16) {
      e.liftT = 0;
      fx.glowP.spawn(e.x + rr(-e.r * 0.7, e.r * 0.7), 1, e.z + rr(-e.r * 0.7, e.r * 0.7), 0, 14, 0, 1.4, 2.2, 0.65, 0.45, 1.0, 0.75, -0.3, 0.1, 0);
      // Detach loose / light / damaged ground pieces inside the anti-gravity field
      let count = 0;
      queryStanding(e.x, 8, e.z, e.r * 0.75, (pc) => {
        if (count >= 5 || pc.indestructible) return;
        const k = pc.b.kind;
        if (k === 'tree' || k === 'lamp' || k === 'tlight' || k === 'stall' || k === 'busstop' || k === 'container' || pc.dmg > 0.25 || pc.tough <= 45) {
          release(pc, rr(-1.5, 1.5), 11 + rnd() * 6, rr(-1.5, 1.5), rr(-2, 2), rr(-2, 2), rr(-2, 2));
          count++;
        }
      });
    }
    // Hoist all dynamic debris & non-player vehicles upward smoothly
    dynamicInRadius(e.x, 18, e.z, e.r, (body) => {
      const m = body.mass(), bt = body.translation();
      if (bt.y < 52) body.applyImpulse({ x: (e.x - bt.x) * m * 0.45 * dt, y: m * 31 * dt, z: (e.z - bt.z) * m * 0.45 * dt }, true);
    });
    for (const v of vehicles.list) {
      if (v.occupied || v.air || v.state === 'dead') continue;
      if (Math.hypot(v.pos.x - e.x, v.pos.z - e.z) < e.r * 0.85) {
        if (v.bodyType !== 'dyn') { v.disabled = true; vehicles.toDynamic(v); }
        const m = v.body.mass();
        if (v.pos.y < 38) v.body.applyImpulse({ x: 0, y: m * 29 * dt, z: 0 }, true);
      }
    }
    if (e.t >= e.life) {
      weapons.scene.remove(e.g);
      // Gravity slam impulse on release!
      dynamicInRadius(e.x, 26, e.z, e.r * 1.1, (body) => {
        body.applyImpulse({ x: 0, y: -body.mass() * 24, z: 0 }, true);
      });
      fx.ring(e.x, 0.5, e.z, e.r * 1.3, 0.8, 0xb896ff, 0.85);
      audio.thump(0.8, 48);
      fx.shakeExplosion(0.42);
      return false;
    }
  },
  updateLaser(dt) {
    const L = weapons.laser;
    weapons.laserObj.position.set(L.x, 200, L.z);
    const dur = G.time - L.started;
    fx.fire(L.x, 0.5, L.z, 3, 3, 6, 0.7); fx.smoke(L.x, 1, L.z, 1, 4, 5, 3, 0.2);
    fx.sparks(L.x, 1, L.z, 2, 14, 0xffd070);
    fx.rumbleAdd(0.15); fx.flash(L.x, 3, L.z, 2500, 0xff6040);
    const rad = 3.2 * L.p;
    _laserHit.clear();
    for (let y = 1; y < 90; y += 4.5) {
      queryStanding(L.x, y, L.z, rad + 1, (pc, d) => {
        if (d < rad && !_laserHit.has(pc)) {
          _laserHit.add(pc);
          damagePiece(pc, 360 * dt * (1 - d / (rad * 1.3)), 'laser', L.x, y, L.z, 0.1);
        }
      });
    }
    L.acc += dt;
    if (L.acc > 0.25) { L.acc = 0; if (rnd() < 0.2) fx.decal(L.x, L.z, 2.2); ignite(L.x, 1, L.z, 'laser'); }
    audio.rumbleHint(0.35);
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
    weapons.lastSnapT = -99;
    ui.set({ c4: 0, snapshots: 0 });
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
