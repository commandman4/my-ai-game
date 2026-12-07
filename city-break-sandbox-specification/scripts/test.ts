// @ts-nocheck
// Regression tests covering city layout, destruction, weapons, disasters, vehicles, FX, feed, stats, camera & audio.
import assert from 'node:assert/strict';

const storage = new Map<string, string>();
let writes = 0;
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
  setItem: (k: string, v: string) => { storage.set(k, String(v)); writes++; },
  removeItem: (k: string) => { storage.delete(k); },
};
globalThis.document = { getElementById: () => null };

import * as THREE from 'three';
import { G, bus, initPhysics, phys } from '../src/game/core';
import { ui, persist, savePersist } from '../src/game/store';
import { addStat, addDamage, flushStats, resetSession, session } from '../src/game/stats';
import { audio } from '../src/game/audio';
import { GodCamera } from '../src/game/camera';
import { fx } from '../src/game/fx';
import { buildCity, city } from '../src/game/city';
import fs from 'node:fs';
import { W, queryStanding, updatePieces, resetPieces, release, streamBuildings, promoteAll, takeSnapshot, restoreSnapshot, setCutaway } from '../src/game/pieces';
import {
  initDestruct, updateDestruct, updateThermal, resetDestruct, damagePiece, dynamicInRadius, boom,
  removePieceDirect, ignitePiece, extinguish, getThermalStats, getThermalEmitters, collapse,
} from '../src/game/destruct';
import {
  STRUCT_CFG, ROLE, ALL_MODES, THERMAL_CURVES, strengthAt, thermalStage,
  floodFillBuilding, classifyFailure, predictRemoval, formatAfterReport, structureSummary,
  HESITATION, triggerHesitation, updateHesitation, resetHesitation,
  ERRORS, fault, clearErrorRing, guardedTick, resetGuardedSystems,
} from '../src/game/structure';
import { weapons } from '../src/game/weapons';
import { disasters } from '../src/game/disasters';
import { vehicles } from '../src/game/vehicles';
import { pvt } from '../src/game/vehicleTools';
import { peds } from '../src/game/peds';
import { feed, wireFeed } from '../src/game/feed';
import { WORLD, CAMERA, DISTRICTS, TOOL_BY_ID } from '../src/game/config';
import { runGeometryAudit } from '../src/game/audit';
import { packGroups, groupsMatch, GROUP, CG_WORLD, CG_VEHICLE, CG_PROJECTILE, CG_SENSOR, QUERY_PROJECTILE } from '../src/game/groups';
import { getTexturePack } from '../src/game/textures';
import { TOD_PRESETS, WEATHER_MODS, atmosphere } from '../src/game/atmosphere';
import { director, isInsideCameraFrustum } from '../src/game/ai';
import { CHALLENGES, challenges } from '../src/game/challenges';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

const cam = new THREE.PerspectiveCamera(50, 1, 1, 4500);
function fullReset() {
  pvt.exit(false, false); pvt.reset();
  vehicles.clearAll(); weapons.reset(); disasters.reset();
  resetPieces(); resetDestruct(); fx.reset(); city.resetGround();
  vehicles.initTraffic(); peds.reset(); feed.clear();
  resetSession();
  G.time = 0; G.real = 0; G.timeScale = 1;
}
function stepFrames(n: number, dt = 1 / 60) {
  const I = { keys: new Set<string>(), left: false, right: false, aim: new THREE.Vector3() };
  for (let i = 0; i < n; i++) {
    G.time += dt; G.real += dt;
    pvt.tick(dt, I); weapons.update(dt); disasters.update(dt); vehicles.update(dt); peds.update(dt);
    phys.world.step();
    updatePieces(dt); updateDestruct();
    fx.update(dt, cam, 800);
  }
}

(async () => {
  await initPhysics();
  G.scene = new THREE.Scene();
  G.settings = { ...ui.get().settings };
  G.quality = 1;
  G.budget = 1300;
  G.time = 0; G.real = 0; G.timeScale = 1;
  G.cam = new GodCamera(cam);
  G.focus = new THREE.Vector3();

  fx.init(G.scene);
  fx.hooks.crater = city.crater;
  buildCity(G.scene);
  initDestruct();
  weapons.init(G.scene);
  disasters.init(G.scene);
  vehicles.init(G.scene);
  vehicles.initTraffic();
  peds.init(G.scene);
  wireFeed((x, z) => city.districtAt(x, z).name);

  console.log('Running City Break regression suite...');

  await test('Harbour Z-roads never extend into water', () => {
    for (const r of city.roads) {
      assert.ok(r.b > r.a, `road inverted: ${JSON.stringify(r)}`);
      for (let t = r.a; t <= r.b; t += 4) {
        const x = r.axis === 'x' ? t : r.c;
        const z = r.axis === 'x' ? r.c : t;
        assert.equal(city.inWater(x, z, 0), false, `road point (${x}, ${z}) inside harbour water`);
      }
    }
  });

  await test('Traffic vehicles and pedestrians never spawn in water', () => {
    assert.ok(vehicles.list.length > 0, 'expected traffic vehicles');
    for (const v of vehicles.list) {
      if (!v.air) assert.equal(city.inWater(v.pos.x, v.pos.z, 0), false, `vehicle ${v.kind} in water at (${v.pos.x}, ${v.pos.z})`);
    }
    assert.ok(peds.list.length > 0, 'expected pedestrians');
    for (const p of peds.list) {
      assert.equal(city.inWater(p.x, p.z, 0), false, `ped in water at (${p.x}, ${p.z})`);
    }
  });

  await test('Harbour shipping containers do not overlap each other', () => {
    const pcs = W.pieces.filter((p) => p.b.kind === 'container');
    assert.ok(pcs.length > 0, 'expected harbour containers');
    for (let i = 0; i < pcs.length; i++) {
      const a = pcs[i];
      for (let j = i + 1; j < pcs.length; j++) {
        const b = pcs[j];
        const ox = Math.min(a.cx + a.hx, b.cx + b.hx) - Math.max(a.cx - a.hx, b.cx - b.hx);
        const oy = Math.min(a.cy + a.hy, b.cy + b.hy) - Math.max(a.cy - a.hy, b.cy - b.hy);
        const oz = Math.min(a.cz + a.hz, b.cz + b.hz) - Math.max(a.cz - a.hz, b.cz - b.hz);
        assert.ok(!(ox > 0.05 && oy > 0.05 && oz > 0.05), `containers ${i} and ${j} overlap (${ox.toFixed(2)}, ${oy.toFixed(2)}, ${oz.toFixed(2)})`);
      }
    }
  });

  await test('Old Quarter clock tower landmark does not overlap houses or stalls', () => {
    const clock = W.buildings.find((b) => b.name === 'Saint Odile Clock Tower');
    assert.ok(clock, 'expected Saint Odile Clock Tower landmark');
    assert.equal(Math.round(clock.cx * 2) / 2, -187.5);
    assert.equal(Math.round(clock.cz * 2) / 2, 112.5);
    const others = W.pieces.filter((p) => p.b !== clock && p.b.district === 'old' && (p.b.kind === 'building' || p.b.kind === 'stall'));
    for (const a of clock.pieces) {
      for (const b of others) {
        const ox = Math.min(a.cx + a.hx, b.cx + b.hx) - Math.max(a.cx - a.hx, b.cx - b.hx);
        const oy = Math.min(a.cy + a.hy, b.cy + b.hy) - Math.max(a.cy - a.hy, b.cy - b.hy);
        const oz = Math.min(a.cz + a.hz, b.cz + b.hz) - Math.max(a.cz - a.hz, b.cz - b.hz);
        assert.ok(!(ox > 0.05 && oy > 0.05 && oz > 0.05), `clock tower overlaps ${b.b.kind} "${b.b.name}"`);
      }
    }
  });

  await test('city.crater() skips water/quay/river and keeps finite normals on land', () => {
    const pos = city.ground.geometry.attributes.position.array;
    const before = Float32Array.from(pos);
    city.crater(600, -680, 20, 4); // deep in harbour bay water (x in [320,900], z in [-900,-440])
    assert.deepEqual(pos, before, 'crater inside harbour water should not deform ground');
    city.crater(0, 410, 18, 4); // inside Riverford river channel (z in [370,450])
    assert.deepEqual(pos, before, 'crater inside Riverford river should not deform ground');
    city.crater(-150, -150, 14, 3); // downtown land
    let changed = 0;
    for (let i = 1; i < pos.length; i += 3) if (pos[i] !== before[i]) changed++;
    assert.ok(changed > 0, 'crater on land should deform ground vertices');
    const nrm = city.ground.geometry.attributes.normal.array;
    for (let i = 0; i < nrm.length; i++) assert.ok(Number.isFinite(nrm[i]), `non-finite normal at index ${i}`);
    city.resetGround();
  });

  await test('pieces triplanar PBR shader patch guards USE_INSTANCING and spatial grid clamps extreme/NaN queries', () => {
    const mat = W.boxMesh.material;
    assert.equal(typeof mat.customProgramCacheKey, 'function');
    assert.ok(mat.customProgramCacheKey().length > 0);
    const shader: any = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <begin_vertex>\n',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n',
    };
    mat.onBeforeCompile(shader);
    assert.ok(shader.vertexShader.includes('#ifdef USE_INSTANCING'), 'vertex patch must guard USE_INSTANCING');
    assert.ok(shader.fragmentShader.includes('varying vec3 vMeta;'), 'fragment patch must declare vMeta varying');
    assert.ok(shader.fragmentShader.includes('sampler2DArray uAlbedoArr'), 'fragment patch must sample procedural PBR DataArrayTexture');
    assert.ok(shader.fragmentShader.includes('viewMatrix'), 'triplanar normal patch must transform world-space normals to view space');
    let hits = 0;
    queryStanding(1e9, 0, -1e9, 20, () => hits++);
    queryStanding(NaN, 0, 0, 20, () => hits++);
    queryStanding(0, 0, 0, NaN, () => hits++);
    assert.equal(hits, 0);
  });

  await test('vehicles damage adds to total, anyNear respects altitude, tank-mg unlocks tankheli, pullTo removes wrecks', () => {
    fullReset();
    const d0 = persist.stats.damage;
    const car = vehicles.spawn('car', -40, 40, {});
    assert.ok(car.value > 0, `expected positive car.value, got ${car.value}`);
    vehicles.destroy(car);
    assert.ok(persist.stats.damage >= d0 + car.value, 'destroying a vehicle must add its value to damage');

    const heli = vehicles.spawn('heli', 20, 20, { y: 40 });
    assert.equal(vehicles.anyNear(20, 0, 20, 5), false, 'ground mine must ignore airborne helicopter');
    const streetCar = vehicles.spawn('car', 50, 50, {});
    assert.equal(vehicles.anyNear(50, 30, 50, 5), false, 'rooftop mine must ignore car far below');
    assert.equal(vehicles.anyNear(50, 0.2, 50, 5), true, 'street mine must detect nearby active car');
    vehicles.destroy(streetCar);
    assert.equal(vehicles.anyNear(50, 0.2, 50, 5), false, 'mine must ignore dead car wreck');

    delete persist.achievements.tankheli;
    vehicles.hurt(heli, heli.maxHp + 10, 'tank-mg');
    vehicles.destroy(heli);
    assert.ok(persist.achievements.tankheli, 'destroying a heli with tank-mg must unlock tankheli');

    // pullTo removes multiple dead/active vehicles cleanly inside eat radius without skipping siblings
    const v1 = vehicles.spawn('car', 100, 100, {});
    const v2 = vehicles.spawn('car', 101, 100, {});
    vehicles.destroy(v1, 't');
    vehicles.pullTo(100, 1, 100, 20, 1 / 60, 8);
    assert.ok(!vehicles.list.includes(v1), 'dead wreck inside eat radius must be removed');
    assert.ok(!vehicles.list.includes(v2), 'active vehicle inside eat radius must be destroyed & removed');
  });

  await test('cleartraffic unlocks via destroy and hijack mix', () => {
    fullReset();
    delete persist.achievements.cleartraffic;
    const dtCars = vehicles.list.filter((v) => v.traffic && v.district === 'downtown');
    assert.ok(dtCars.length >= 2, 'expected >=2 downtown road traffic vehicles');
    // hijack the first, destroy the rest
    pvt.enter(dtCars[0]);
    pvt.exit(false, false);
    for (let i = 1; i < dtCars.length; i++) vehicles.destroy(dtCars[i]);
    assert.ok(persist.achievements.cleartraffic, 'clearing downtown traffic via hijack + destroy must unlock cleartraffic');
  });

  await test('vehicleTools tractor updates bodyType to kin and releaseHeld restores dyn without disposing shared beam', () => {
    fullReset();
    const saucer = vehicles.spawn('saucer', 0, 0, { y: 20 });
    const car = vehicles.spawn('car', 0, 0, {});
    pvt.enter(saucer);
    pvt.tractor(saucer, 1 / 60);
    assert.ok(car.held, 'car underneath saucer should be held');
    assert.equal(car.bodyType, 'kin', 'held car must have bodyType="kin"');
    const beamGeo = pvt.beam?.geometry;
    assert.ok(beamGeo, 'expected tractor beam mesh');
    pvt.releaseHeld();
    assert.equal(car.held, false);
    assert.equal(car.bodyType, 'dyn', 'released car must return to bodyType="dyn"');
    assert.equal(pvt.beam, null);
    // re-entering tractor must reuse the same shared geometry cleanly
    pvt.tractor(saucer, 1 / 60);
    assert.equal(pvt.beam.geometry, beamGeo, 'tractor beam should reuse shared geometry');
    pvt.exit(false, false);
  });

  await test('weapons: blade ring scale, lightning src forwarding, C4 follows falling piece, laser deduplicates vertical hits', () => {
    fullReset();
    weapons.fire('blade', { point: new THREE.Vector3(-150, 20, -150), normal: new THREE.Vector3(0, 1, 0) }, 1);
    const blade = weapons.entities.find((e) => e.kind === 'blade');
    assert.ok(blade, 'expected blade entity');
    const ring = blade.mesh.children[0];
    assert.ok(ring.scale.x < 2, `blade ring local scale should be ~1.12, got ${ring.scale.x}`);

    // laser deduplicates a tall piece across overlapping y samples
    const sample = W.pieces.find((p) => p.state === 0 && p.b.kind === 'building' && p.tough > 40 && p.hy >= 1.5);
    assert.ok(sample, 'expected standing building piece');
    const dmg0 = sample.dmg;
    weapons.fire('laser', { point: new THREE.Vector3(sample.cx, 0, sample.cz), normal: new THREE.Vector3(0, 1, 0) }, 1);
    weapons.updateLaser(0.05);
    weapons.laserEnd();
    const dealt = sample.dmg - dmg0;
    assert.ok(dealt > 0 && dealt <= 360 * 0.05 + 0.01, `expected single vertical sample hit (<=18), got ${dealt}`);

    // C4 tracks moving piece
    // C4 tracks moving piece (pick a top-of-building piece so it launches cleanly into open air)
    const brick = W.pieces.find((p) => p.state === 0 && p.b.kind === 'building' && p.up.length === 0 && p.cy > 6);
    assert.ok(brick);
    weapons.fire('c4', { point: new THREE.Vector3(brick.cx, brick.cy + brick.hy, brick.cz), normal: new THREE.Vector3(0, 1, 0), piece: brick }, 1);
    const charge = weapons.charges[weapons.charges.length - 1];
    const yBefore = charge.y;
    release(brick, 0, 22, 0, 0, 0, 0);
    stepFrames(20);
    const bt = brick.body.translation();
    assert.ok(Math.abs(charge.y - yBefore) > 1.5, `C4 should move with launched piece (${yBefore.toFixed(2)} -> ${charge.y.toFixed(2)}, body y=${bt.y.toFixed(2)})`);
    assert.ok(Math.hypot(charge.x - bt.x, charge.y - bt.y, charge.z - bt.z) < Math.hypot(brick.hx, brick.hy, brick.hz) + 2, 'C4 should stay attached to piece body');

    // lightning forwards custom src ('tesla') into ignite fires
    fx.clearFires();
    const wood = W.pieces.find((p) => p.state === 0 && p.mat === 'wood');
    if (wood) {
      weapons.lightning(wood.cx, wood.cy, wood.cz, 20, 'tesla', 3, 12);
      for (const f of fx.fires) assert.equal(f.src, 'tesla', `expected fire src="tesla", got ${f.src}`);
    }
  });

  await test('disasters: tornado scales with m, volcano keeps active until bombs land and removes cone collider on reset', () => {
    fullReset();
    const baseCols = phys.world.colliders.len();
    disasters.start('volcano', { point: new THREE.Vector3(120, 0, -100) }, 1);
    assert.equal(phys.world.colliders.len(), baseCols + 1, 'volcano should add a fixed cone collider');
    const v = disasters.list[0];
    v.t = v.life - 0.05;
    v.bombs.push({ p: new THREE.Vector3(120, 60, -100), v: new THREE.Vector3(0, 10, 0), pAcc: 0 });
    disasters.update(0.1);
    assert.equal(disasters.list.length, 1, 'volcano must remain active while ejected bombs are still airborne');
    v.bombs.length = 0;
    disasters.update(0.1);
    assert.equal(disasters.list.length, 0, 'volcano should finish once life elapsed and bombs landed');
    disasters.reset();
    assert.equal(phys.world.colliders.len(), baseCols, 'disasters.reset() must remove volcano cone collider');

    // tornado damage scales with multiplier m
    const p1 = W.pieces.find((p) => p.state === 0 && p.b.kind === 'building' && p.cy > 4 && p.cy < 14 && p.tough >= 80);
    assert.ok(p1);
    const dA0 = p1.dmg;
    disasters.u_tornado({ x: p1.cx, z: p1.cz, a: 0, spin: 0, m: 1, pAcc: 0 }, 0.02);
    const hit1 = p1.dmg - dA0;
    p1.dmg = dA0;
    disasters.u_tornado({ x: p1.cx, z: p1.cz, a: 0, spin: 0, m: 2, pAcc: 0 }, 0.02);
    const hit2 = p1.dmg - dA0;
    assert.ok(hit2 > hit1 * 1.5, `tornado 2x should deal clearly more damage than 1x (${hit2.toFixed(2)} vs ${hit1.toFixed(2)})`);
  });

  await test('fx: cbSafe keeps neutral grey neutral, separates green->blue and red->yellow, skips paused upload, fire follows piece', () => {
    fullReset();
    G.settings.cbSafe = true;
    const hsl = { h: 0, s: 0, l: 0 };
    fx.palette(0x888888).getHSL(hsl);
    assert.ok(hsl.s < 0.08, `grey should remain neutral under cbSafe, got s=${hsl.s}`);
    fx.palette(0x30c040).getHSL(hsl);
    assert.ok(Math.abs(hsl.h - 0.58) < 0.03, `green should map to blue (0.58), got ${hsl.h}`);
    fx.palette(0xd03020).getHSL(hsl);
    assert.ok(Math.abs(hsl.h - 0.13) < 0.03, `red should map to yellow (0.13), got ${hsl.h}`);
    G.settings.cbSafe = false;

    // Paused update skips buffer upload
    const attr = fx.dustP.points.geometry.attributes.position;
    const vBefore = attr.version;
    fx.update(0, cam, 800);
    assert.equal(attr.version, vBefore, 'fx.update(0) must not mark particle buffers dirty');

    // Fire tracks dynamic piece (pick an unobstructed top piece)
    const pc = W.pieces.find((p) => p.state === 0 && p.b.kind === 'building' && p.up.length === 0 && p.cy > 10);
    assert.ok(pc);
    const f = fx.addFire(pc.cx, pc.cy, pc.cz, pc, 'fire');
    assert.ok(f);
    const fy0 = f.y;
    release(pc, 0, 22, 0, 0, 0, 0);
    stepFrames(20);
    assert.ok(Math.abs(f.y - fy0) > 1.5, `fire should move with dynamic piece (${fy0.toFixed(2)} -> ${f.y.toFixed(2)})`);
  });

  await test('feed: maps flattened district id to name, rate-limits summaries, guards duplicate wireFeed', () => {
    fullReset();
    ui.set({ settings: { ...ui.get().settings, feed: true } });
    wireFeed((x, z) => city.districtAt(x, z).name); // second call must be a no-op
    bus.emit('flattened', { district: 'old' });
    feed.update(1);
    const posts = ui.get().posts;
    assert.equal(posts.length, 1, 'duplicate wireFeed should not emit duplicate posts');
    assert.ok(posts[0].text.includes('Old Quarter'), `expected "Old Quarter" in "${posts[0].text}"`);

    feed.clear();
    // Drain tokens with 3 bursts, verify 4th rapid burst is rate-limited
    for (let b = 0; b < 5; b++) {
      for (let i = 0; i < 8; i++) feed.push('blast', { district: 'Downtown', mag: 3 });
      feed.update(0.016);
    }
    assert.ok(ui.get().posts.length <= 3, `expected <=3 summary posts in 80ms burst, got ${ui.get().posts.length}`);
  });

  await test('stats & store: playTime gated on playing, addStat(k, 0) ignored, resetSession zeroes session counters, trailing save throttle', async () => {
    const pt0 = persist.stats.playTime;
    flushStats(2.0, false);
    assert.equal(persist.stats.playTime, pt0, 'paused flushStats must not advance playTime');
    flushStats(1.5, true);
    assert.ok(Math.abs(persist.stats.playTime - (pt0 + 1.5)) < 1e-6, 'playing flushStats must advance playTime');

    const w0 = persist.stats.weapons;
    addStat('weapons', 0);
    assert.equal(persist.stats.weapons, w0, 'addStat with 0 must be a no-op');

    addStat('buildings', 2);
    addDamage(5000);
    assert.ok(session.buildings >= 2 && session.damage >= 5000);
    resetSession();
    assert.equal(session.buildings, 0);
    assert.equal(session.vehicles, 0);
    assert.equal(session.damage, 0);
    assert.equal(ui.get().sessionBuildings, 0);

    const beforeWrites = writes;
    for (let i = 0; i < 5; i++) savePersist(false);
    await new Promise((r) => setTimeout(r, 700));
    assert.equal(writes, beforeWrites + 1, 'trailing throttle should coalesce rapid saves into one write');
  });

  await test('destruct: burn does not mutate G.frame and dynamicInRadius passes (body, col)', () => {
    fullReset();
    const f0 = G.frame;
    const w = W.pieces.find((p) => p.state === 0 && p.mat === 'wood');
    if (w) {
      fx.hooks.burn(w, 0.5);
      assert.equal(G.frame, f0, 'burn() must not mutate G.frame');
    }
    const pc = W.pieces.find((p) => p.state === 0 && p.b.kind === 'building' && p.cy > 4);
    release(pc, 0, 0, 0, 0, 0, 0);
    phys.world.step();
    let sawCol = false;
    dynamicInRadius(pc.cx, pc.cy, pc.cz, 10, (body, col) => {
      assert.ok(body && col && typeof col.handle === 'number');
      sawCol = true;
    });
    assert.ok(sawCol, 'dynamicInRadius must invoke callback with (body, col)');
  });

  await test('destruct: steel frame collapses via fixed-point needsOK when a leg breaks', () => {
    fullReset();
    const frame = W.buildings.find((b) => b.pieces.some((p) => p.needs && p.needs.length > 0));
    assert.ok(frame, 'expected a building with needs anchors');
    const anchor = frame.pieces.find((p) => p.root && frame.pieces.some((q) => q.needs?.includes(p.li)));
    assert.ok(anchor, 'expected a root anchor piece referenced by needs');
    // Steel takes two hits (damage capped at ~0.5 per hit)
    damagePiece(anchor, anchor.tough * 2, 'test', anchor.cx, anchor.cy, anchor.cz, 0.2);
    damagePiece(anchor, anchor.tough * 2, 'test', anchor.cx, anchor.cy, anchor.cz, 0.2);
    // Pipe Rack classifies as CANTILEVER (1.25 s quadratic droop hold with zero break, then root snap)
    stepFrames(30);
    assert.equal(frame.lastMode, 'CANTILEVER', 'overhanging steel pipe rack should classify as CANTILEVER');
    assert.equal(frame.standing, frame.pieces.length - 1, 'CANTILEVER holds with zero detachment during 1.25 s droop');
    stepFrames(60);
    assert.ok(frame.standing < frame.pieces.length - 1, 'breaking an anchor leg should drop dependent pieces after droop');
  });

  await test('resetPieces clears emp, lowT, prevSp, _split, awake, and building tracking', () => {
    fullReset();
    const elec = W.pieces.find((p) => p.electronic);
    assert.ok(elec, 'expected an electronic piece');
    elec.emp = true;
    elec.lowT = 5;
    elec.prevSp = 99;
    elec._split = true;
    W.awake = 42;
    resetPieces();
    assert.equal(elec.emp, false);
    assert.equal(elec.lowT, 0);
    assert.equal(elec.prevSp, 0);
    assert.equal(elec._split, undefined);
    assert.equal(W.awake, 0);
  });

  await test('vehicleTools shell ignores excluded shooter collider', () => {
    fullReset();
    const tank = vehicles.spawn('tank', -60, -60, {});
    const hp0 = tank.hp;
    const pos = tank.pos.clone();
    const dir = new THREE.Vector3(1, 0, 0);
    pvt.shell(pos, dir, 40, 'tank', 4, 40, 'tank', 0, tank.collider);
    pvt.tick(1 / 60, { keys: new Set(), left: false, right: false, aim: new THREE.Vector3() });
    assert.equal(tank.hp, hp0, 'tank shell spawned with exclude=tank.collider must not self-detonate immediately');
    pvt.reset();
  });

  await test('audio & camera sanity: rumbleHint exists, orbit clamps velocity across tiny dt', () => {
    assert.equal(typeof audio.rumbleHint, 'function');
    audio.rumbleHint(0.5);
    audio.setCollapse(0);
    const gc = new GodCamera(cam);
    gc.orbit(5000, 0);
    gc.orbit(5000, 0);
    assert.ok(Math.abs(gc.yawVel) <= 6, `orbit yawVel must clamp to [-6, 6], got ${gc.yawVel}`);
    gc.update(0.016);
    assert.ok(Number.isFinite(cam.position.x) && Number.isFinite(cam.position.y) && Number.isFinite(cam.position.z));
  });

  // ---- v3.0 D1–D6 + B8 Regression Tests ----
  await test('D1: Rapier 0.21.0 bit layout & 5 armed vehicles fire 10 s (600 ticks) with 0 self-damage', () => {
    assert.equal(packGroups(0x0001, 0x0002), 0x00010002, 'membership must occupy high 16 bits');
    assert.equal(groupsMatch(QUERY_PROJECTILE, CG_WORLD), true, 'projectile query must match CG_WORLD');
    assert.equal(groupsMatch(QUERY_PROJECTILE, CG_VEHICLE), true, 'projectile query must match CG_VEHICLE');
    assert.equal(groupsMatch(QUERY_PROJECTILE, CG_SENSOR), false, 'projectile query must exclude CG_SENSOR');
    assert.equal(groupsMatch(CG_PROJECTILE, CG_PROJECTILE), false, 'projectiles must not collide with each other');
    assert.notEqual(GROUP.PROJECTILE, GROUP.VEHICLE);
    for (const kind of ['plane', 'heli', 'saucer', 'tank', 'gunship']) {
      fullReset();
      const y = kind === 'gunship' ? 140 : kind === 'plane' ? 95 : kind === 'saucer' ? 50 : kind === 'heli' ? 40 : undefined;
      const v = vehicles.spawn(kind, 0, -520, { yaw: 0, ...(y !== undefined ? { y } : {}) });
      phys.world.step();
      const hp0 = v.hp;
      pvt.enter(v);
      const aim = new THREE.Vector3(v.pos.x, Math.max(2, v.pos.y - 2), v.pos.z + 180);
      for (let i = 0; i < 600; i++) {
        G.time += 1 / 60;
        aim.set(v.pos.x + Math.sin(v.yaw) * 180, Math.max(2, v.pos.y - (kind === 'gunship' ? 120 : 1)), v.pos.z + Math.cos(v.yaw) * 180);
        pvt.tick(1 / 60, { keys: new Set(), left: true, right: true, aim });
        phys.world.step();
        updatePieces(1 / 60);
        updateDestruct();
      }
      assert.equal(v.hp, hp0, `${kind} took self-damage firing both weapons for 10s (${hp0} -> ${v.hp})`);
      pvt.exit(false, false);
      pvt.reset();
    }
  });

  await test('D1 negative: heli missile armed in flight damages wall 18 m ahead without hurting shooter', () => {
    fullReset();
    streamBuildings(0, -150, Infinity);
    const b = W.buildings.find((x) => x.kind === 'building' && x.district === 'downtown' && !x.contractTag && x.top >= 18 && x.pieces.length > 20);
    assert.ok(b, 'expected downtown building');
    const standing0 = b.standing;
    const heli = vehicles.spawn('heli', b.cx, b.cz - 34, { y: 12, yaw: 0 });
    phys.world.step();
    const hp0 = heli.hp;
    pvt.enter(heli);
    const dir = new THREE.Vector3(0, 0, 1);
    const p0 = heli.pos.clone().addScaledVector(dir, 5);
    pvt.shell(p0, dir, 90, 'missile', 11, 220, 'heli-msl', 0, heli.collider, { ownerBody: heli.body, armTime: 0.025, minArmDistance: 2.5 });
    for (let i = 0; i < 60; i++) {
      G.time += 1 / 60;
      pvt.tick(1 / 60, { keys: new Set(), left: false, right: false, aim: new THREE.Vector3(b.cx, 12, b.cz) });
      phys.world.step();
      updatePieces(1 / 60);
      updateDestruct();
    }
    assert.ok(b.standing < standing0, `expected heli missile to damage ${b.name} (${standing0} -> ${b.standing})`);
    assert.equal(heli.hp, hp0, 'heli should take 0 self-damage hitting wall ahead');
    pvt.exit(false, false);
    pvt.reset();
  });

  await test('D2: 9x world (3.24 km^2), 8 districts, 7 destructible bridges, LOD streaming hysteresis', () => {
    fullReset();
    assert.equal(WORLD.size, 1800);
    assert.equal((WORLD.size * WORLD.size) / 1e6, 3.24);
    assert.equal(DISTRICTS.length, 8);
    assert.equal(city.bridges.length, 7);
    assert.ok(city.graph.nodes.length >= 30 && city.graph.edges.length >= 50);
    assert.ok(WORLD.stream.promoteDist < WORLD.stream.demoteDist, 'hysteresis requires promoteDist < demoteDist');
    streamBuildings(0, 0, Infinity);
    const nearPromoted = W.promotedCount;
    assert.ok(nearPromoted > 50 && nearPromoted < W.buildings.length, 'streaming must promote subset at origin');
    const farB = W.buildings.find((b) => b.kind === 'building' && !b.alwaysLod0 && Math.hypot(b.cx, b.cz) > 760);
    assert.ok(farB && farB.lod === 1, 'far non-landmark building outside demoteDist must start demoted (LOD1)');
    streamBuildings(farB.cx, farB.cz, Infinity);
    assert.equal(farB.lod, 0, 'streaming around far building must promote it to LOD0');
    streamBuildings(0, 0, Infinity);
    assert.equal(farB.lod, 1, 'streaming back to origin outside demoteDist must demote far building to LOD1');
  });

  await test('D3: full-world headless geometry audit G1-G7 reports 0 offenders across all buildings & pieces', () => {
    fullReset();
    promoteAll();
    const rep = runGeometryAudit(G.scene, (x, z) => city.groundY(x, z), { decals: fx.decals });
    assert.equal(rep.totalOffenders, 0, `expected 0 geometry offenders, got ${rep.totalOffenders}: ${JSON.stringify(rep.counts)}`);
  });

  await test('D4: procedural PBR texture atlas <= 32 MB, 64 texels/m, triplanar shader active', () => {
    const pbr = getTexturePack();
    assert.equal(pbr.texelsPerMetre, 64);
    const totalMBWithMips = pbr.totalBytesWithMips / 1048576;
    assert.ok(totalMBWithMips <= 32, `texture memory ${totalMBWithMips.toFixed(2)} MB exceeds 32 MB cap`);
    assert.ok(pbr.totalBytesBase > 0 && pbr.albedoArray.image.depth >= 6);
    assert.ok(W.uniforms && W.uniforms.uTileScale.value === 1 / 4);
  });

  await test('D5: atmosphere TOD/weather gameplay mods, 4800 particle pool, 3 distinct shake curves, near >= 0.5', () => {
    assert.ok(CAMERA.near >= 0.5, `camera near plane ${CAMERA.near} must be >= 0.5 m`);
    assert.deepEqual(Object.keys(TOD_PRESETS).sort(), ['dawn', 'dusk', 'noon']);
    assert.ok(WEATHER_MODS.rain.teslaMul > 1 && WEATHER_MODS.storm.teslaMul > WEATHER_MODS.rain.teslaMul);
    assert.ok(WEATHER_MODS.rain.dustDragMul > 1 && WEATHER_MODS.rain.fireSpreadMul < 1);
    assert.ok(fx.poolCapacity() >= 4800, `expected >= 4800 pooled particles, got ${fx.poolCapacity()}`);
    const rc = fx.sampleShakeCurve('recoil', 0.2);
    const ex = fx.sampleShakeCurve('explosion', 0.2);
    const rm = fx.sampleShakeCurve('rumble', 0.2);
    assert.ok(rc !== ex && ex !== rm && rc !== rm, 'shake curves must be distinct');
    atmosphere.apply('dusk', 'storm', G.scene);
    assert.equal(G.weatherMods.teslaMul, WEATHER_MODS.storm.teslaMul);
    atmosphere.apply('noon', 'clear', G.scene);
  });

  await test('D6: director escalates off-screen only (0 frustum spawns), locks on spectacle, bridges reroute traffic', () => {
    fullReset();
    director.init(); director.reset();
    G.settings = { ...G.settings, responders: true, combat: false };
    const testCam = new THREE.PerspectiveCamera(50, 16 / 9, 0.6, 4800);
    testCam.position.set(0, 160, 240);
    testCam.lookAt(0, 0, 0);
    testCam.updateMatrixWorld(true);
    testCam.updateProjectionMatrix();
    G.focus = new THREE.Vector3(0, 0, 0);
    assert.equal(isInsideCameraFrustum(0, 2, 0, testCam), true);
    assert.equal(isInsideCameraFrustum(0, 2, 480, testCam), false);
    director.heat = 75;
    director.update(0.1, testCam);
    assert.equal(director.stage, 3, 'high heat must escalate responder stage to 3');
    const prevUnits = new Set(director.units);
    for (let i = 0; i < 40; i++) {
      director.update(0.3, testCam);
      for (const u of director.units) {
        if (!prevUnits.has(u)) {
          prevUnits.add(u);
          assert.equal(isInsideCameraFrustum(u.v.pos.x, u.v.pos.y, u.v.pos.z, testCam), false, 'responder spawned inside active camera frustum');
        }
      }
    }
    assert.ok(prevUnits.size >= 1, 'expected at least one responder to actually spawn off-screen');
    // Bridge breakdown triggers live reroute via road graph
    const nNorth = city.graph.nodes.filter((n) => n.x === 0 && n.z < 370).sort((a, b) => b.z - a.z)[0];
    const nSouth = city.graph.nodes.filter((n) => n.x === 0 && n.z > 450).sort((a, b) => a.z - b.z)[0];
    assert.ok(nNorth && nSouth, 'expected road graph nodes flanking centre bridge');
    const r0 = city.findRoute(nNorth.id, nSouth.id);
    assert.ok(r0 && r0.length === 2, 'direct crossing over intact centre bridge expected');
    city.bridges[3].intact = false;
    const r1 = city.findRoute(nNorth.id, nSouth.id);
    assert.ok(r1 && r1.length > 2, 'detour route via intact neighbour bridge expected after centre bridge collapses');
    city.bridges[3].intact = true;
    director.reset();
  });

  await test('B8: The Grand Spire indestructible core stays standing while shell hollows', () => {
    fullReset();
    const spire = W.buildings.find((b) => b.isGrandSpire);
    assert.ok(spire, 'expected The Grand Spire landmark');
    assert.ok(spire.top >= 135, `expected Grand Spire >= 135 m, got ${spire.top}`);
    streamBuildings(spire.cx, spire.cz, Infinity);
    const core = spire.pieces.filter((p) => p.indestructible);
    assert.ok(core.length >= 8, 'Grand Spire must have indestructible core segments');
    damagePiece(core[0], 999999, 'nuke', core[0].cx, core[0].cy, core[0].cz, 5);
    assert.equal(core[0].state, 0, 'indestructible Spire core must never break');
  });

  await test('B8: 4 new tools (crane, tunneler, levitator, reverser 3-snapshot rewind) work & reset cleanly', () => {
    fullReset();
    for (const id of ['crane', 'tunneler', 'levitator', 'reverser']) assert.ok(TOOL_BY_ID[id], `missing tool ${id}`);
    const tgt = W.buildings.find((b) => b.kind === 'building' && b.district === 'downtown' && b.pieces.length > 12);
    assert.ok(tgt, 'expected downtown building for reverser test');
    streamBuildings(tgt.cx, tgt.cz, Infinity);
    const hit = { point: new THREE.Vector3(tgt.cx, 2, tgt.cz), normal: new THREE.Vector3(0, 1, 0) };
    const snapCount0 = takeSnapshot();
    assert.equal(snapCount0, 1);
    const standingBefore = W.pieces.filter((p) => p.state === 0).length;
    boom(tgt.cx, 4, tgt.cz, 28, 420, { src: 'test' });
    phys.world.step(); updatePieces(1 / 60); updateDestruct();
    const standingAfter = W.pieces.filter((p) => p.state === 0).length;
    assert.ok(standingAfter < standingBefore, 'boom must break pieces before reverser test');
    const rev = restoreSnapshot();
    assert.ok(rev.restored > 0, 'reverser snapshot must restore fallen pieces');
    assert.equal(W.pieces.filter((p) => p.state === 0).length, standingBefore, 'reverser must restore exact standing piece count');
    // Ring buffer caps at 3 snapshots
    takeSnapshot(); takeSnapshot(); takeSnapshot(); takeSnapshot();
    assert.equal(W.snapshots.length, 3, 'reverser snapshot ring buffer must cap at 3');
    // Fire crane, tunneler, levitator and tick briefly without throwing
    weapons.fire('crane', hit, 1);
    weapons.fire('tunneler', hit, 1);
    weapons.fire('levitator', hit, 1);
    assert.equal(weapons.entities.length, 3);
    for (let i = 0; i < 30; i++) { G.time += 1 / 60; weapons.update(1 / 60); phys.world.step(); updatePieces(1 / 60); }
    weapons.reset();
    assert.equal(weapons.entities.length, 0);
  });

  await test('B8: 16 seeded challenges (4 v5.0 contracts + 12 district) evaluate win state', () => {
    fullReset();
    assert.equal(CHALLENGES.length, 16);
    assert.equal(CHALLENGES.filter((c) => c.isContract).length, 4);
    const seeds = new Set(CHALLENGES.map((c) => c.seed));
    assert.equal(seeds.size, 16, 'each challenge must have a unique deterministic seed');
    const def = challenges.start('c03_cut_river', 0);
    assert.ok(def);
    assert.equal(challenges.status, 'running');
    city.bridges[0].intact = false;
    city.bridges[1].intact = false;
    city.bridges[2].intact = false;
    challenges.update(1, 0);
    assert.equal(challenges.status, 'won', 'breaking 3 bridges must win c03_cut_river');
    city.bridges[0].intact = true;
    city.bridges[1].intact = true;
    city.bridges[2].intact = true;
    challenges.stop();
  });

  // ---- v5.0 Milestone & Gate Regression Tests (M1-M8) ----
  await test('v5 M1: 5 support roles cover every piece across all buildings & 0 proving unsupported', () => {
    fullReset();
    const globalCounts = [0, 0, 0, 0, 0];
    for (const b of W.buildings) {
      const sum = structureSummary(b);
      const totalRoles = sum.counts.reduce((a, c) => a + c, 0);
      assert.equal(totalRoles, b.pieces.length, `${b.name} role counts must sum to piececount`);
      for (let i = 0; i < 5; i++) globalCounts[i] += sum.counts[i];
    }
    for (let i = 0; i < 5; i++) assert.ok(globalCounts[i] > 0, `expected non-zero pieces for role ${i}`);
    for (const tag of ['two_charges', 'direction', 'match_a', 'match_b']) {
      const b = W.buildings.find((q) => q.contractTag === tag);
      assert.ok(b, `missing proving building ${tag}`);
      assert.equal(b.pieces.filter((p) => !p.cladding && p.roots.length === 0).length, 0, `${b.name} must start 100% supported`);
    }
  });

  await test('v5 M2/G1: upward BFS preserves distinct root IDs & moved debris never supports', () => {
    fullReset();
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    assert.ok(annex);
    const midSlab = annex.pieces.find((p) => p.floor === 0 && p.role === ROLE.SLAB && Math.abs(p.cz - annex.cz) < 0.5);
    assert.ok(midSlab, 'expected mid-span slab on Harbour Annex');
    assert.equal(midSlab.roots.length, 2, `mid slab must preserve BOTH root IDs (north + south), got ${midSlab.roots}`);
    const northId = annex.pieces.find((p) => p.root && p.rootTag === 'north').rootGroup;
    const southWalls = annex.pieces.filter((p) => p.floor === 0 && p.root && p.rootTag === 'south');
    // Rule 2: setting moved=true revokes support immediately without deleting collider
    for (const sw of southWalls) sw.moved = true;
    const res = floodFillBuilding(annex);
    assert.deepEqual(midSlab.roots, [northId], 'after south wall moves, mid slab must hold ONLY north root ID');
    assert.ok(res.U.length >= 15, `expected south bay unsupported (>=15 pcs), got ${res.U.length}`);
    assert.deepEqual(res.R, [northId], 'adjacent boundary R must contain only north root ID');
  });

  await test('v5 M3/C2: classifier is strictly weapon-free & same tool produces distinct modes on twins', () => {
    const src = fs.readFileSync(new URL('../src/game/structure.ts', import.meta.url), 'utf8');
    const start = src.indexOf('export function classifyFailure(');
    const end = src.indexOf('// ---- One-Line Diegetic After-Report');
    assert.ok(start > 0 && end > start, 'classifyFailure block must be found');
    const body = src.slice(start, end).toLowerCase();
    for (const forbidden of ['weapon', 'hammer', 'shaped', 'tnt', 'c4', 'missile', 'nuke', 'harbour annex', 'twin tower']) {
      assert.equal(body.includes(forbidden), false, `classifyFailure must not reference "${forbidden}"`);
    }
    // Identical Twin Tower A & Twin Tower B attacked with the SAME tool ('hammer')
    fullReset();
    const twinA = W.buildings.find((q) => q.contractTag === 'match_a');
    const twinB = W.buildings.find((q) => q.contractTag === 'match_b');
    // Twin A: remove south ground columns -> LEAN_TO
    for (const p of twinA.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) {
      removePieceDirect(p, { src: 'hammer' });
    }
    collapse(twinA);
    // Twin B: remove ALL perimeter ground columns (keeping core!) -> A_FRAME
    for (const p of twinB.pieces.filter((q) => q.floor === 0 && q.root && q.role === ROLE.COLUMN)) {
      removePieceDirect(p, { src: 'hammer' });
    }
    collapse(twinB);
    assert.equal(twinA.lastMode, 'LEAN_TO', `Twin A expected LEAN_TO, got ${twinA.lastMode}`);
    assert.equal(twinB.lastMode, 'A_FRAME', `Twin B expected A_FRAME, got ${twinB.lastMode}`);
    assert.notEqual(twinA.lastMode, twinB.lastMode, 'identical towers must fail differently from support pattern alone');
  });

  await test('v5 M4/G2: distinct modes & motion holds (PANCAKE, LEAN_TO, A_FRAME, CANTILEVER, V_FRAME, ZIPPER, DOMINO, INSTABILITY, SECTION)', () => {
    // 1. PANCAKE on Soft-Story Flats (remove all 4 ground columns)
    fullReset();
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    for (const p of flats.pieces.filter((q) => q.floor === 0 && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'c4' });
    collapse(flats);
    assert.equal(flats.lastMode, 'PANCAKE');
    const atZero = flats.standing;
    stepFrames(40);
    assert.ok(flats.standing < atZero, 'PANCAKE must stagger upper floors downward over time');

    // 2. LEAN_TO hold 600 ms zero detachment on Harbour Annex
    fullReset();
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    for (const p of annex.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) removePieceDirect(p, { src: 'shaped' });
    collapse(annex);
    assert.equal(annex.lastMode, 'LEAN_TO');
    const afterCut = annex.standing;
    stepFrames(25); // 0.42 s < 0.60 s hold
    assert.equal(annex.standing, afterCut, 'LEAN_TO must hold with ZERO detachment for 600 ms');
    stepFrames(70); // past 0.60 s hold + wave
    assert.ok(annex.standing < afterCut - 10, 'LEAN_TO must release after 600 ms hold');

    // 3. CANTILEVER canopy on Twin Tower A (1.25 s droop hold then snap)
    fullReset();
    const twinA = W.buildings.find((q) => q.contractTag === 'match_a');
    const prop = twinA.pieces.find((q) => q.rootTag === 'east_prop');
    removePieceDirect(prop, { src: 'hammer' });
    collapse(twinA);
    assert.equal(twinA.lastMode, 'CANTILEVER');
    const canopy = twinA.pieces.find((q) => q.isCantilever);
    stepFrames(50); // 0.83 s < 1.25 s
    assert.equal(canopy.state, 0, 'CANTILEVER canopy must remain attached while drooping');
    stepFrames(40); // 1.50 s > 1.25 s
    assert.equal(canopy.state, 1, 'CANTILEVER canopy must snap after 1.25 s');

    // 4. Synthetic support-pattern checks for V_FRAME, ZIPPER, DOMINO, INSTABILITY, SECTION
    const mkP = (cx, cy, cz, role, opts = {}) => ({
      cx, cy, cz, hx: 1.5, hy: 0.5, hz: 1.5, state: 0, moved: false, role, floor: Math.floor(cy / 3),
      roots: [], root: false, hops: 1, prevHops: 1, prevRootsKey: '1', supported: true, ...opts,
    });
    const bV = { cx: 0, cz: 0, minX: -12, maxX: 12, minZ: -6, maxZ: 6, minY: 0, top: 6, kind: 'building', pieces: [] };
    const uV = [mkP(0, 3, 0, ROLE.SLAB)];
    const lV = [mkP(-8, 3, 0, ROLE.SLAB, { roots: [1] }), mkP(8, 3, 0, ROLE.SLAB, { roots: [2] })];
    assert.equal(classifyFailure(bV, uV, lV, [1, 2], mkP(0, 3, 0, ROLE.SLAB)).mode, 'V_FRAME');

    const bZ = { cx: 0, cz: 0, minX: -30, maxX: 30, minZ: -4, maxZ: 4, minY: 0, top: 6, kind: 'bridge', pieces: [] };
    const uZ = [-18, -6, 6, 18].map((x) => mkP(x, 3, 0, ROLE.SLAB, { hx: 5 }));
    assert.equal(classifyFailure(bZ, uZ, [], [], uZ[0]).mode, 'ZIPPER');

    const bD = { cx: 0, cz: 0, minX: -4, maxX: 4, minZ: -4, maxZ: 4, minY: 0, top: 36, kind: 'building', pieces: [mkP(-3, 1, 0, ROLE.COLUMN, { root: true, rootGroup: 1 })] };
    const uD = [mkP(1, 10, 0, ROLE.BEARING_WALL, { hx: 4, hy: 12, hz: 4 })];
    assert.equal(classifyFailure(bD, uD, [mkP(-3, 1, 0, ROLE.COLUMN, { roots: [1] })], [1], mkP(3, 1, 0, ROLE.COLUMN, { floor: 0 })).mode, 'DOMINO');

    const braced = mkP(0, 6, 0, ROLE.FRAME, { roots: [1], prevRootsKey: '1', prevHops: 2, hops: 5 });
    const bI = { cx: 0, cz: 0, minX: -8, maxX: 8, minZ: -8, maxZ: 8, minY: 0, top: 12, kind: 'building', pieces: [braced] };
    assert.equal(classifyFailure(bI, [], [], [], mkP(0, 3, 0, ROLE.FRAME, { isBrace: true })).mode, 'INSTABILITY');

    assert.equal(classifyFailure(bV, [uV[0]], lV, [1, 2], mkP(0, 3, 0, ROLE.COLUMN, { cleanCut: true })).mode, 'SECTION');
  });

  await test('v5 cascade depth cap: b.gen never exceeds MAX_GEN (3)', () => {
    fullReset();
    const twinA = W.buildings.find((q) => q.contractTag === 'match_a');
    for (const tag of ['east_prop', 'south', 'west', 'east', 'north', 'core']) {
      for (const p of twinA.pieces.filter((q) => q.floor === 0 && q.rootTag === tag && q.state === 0)) {
        removePieceDirect(p, { src: 'hammer' });
      }
      collapse(twinA, { immediate: true });
    }
    assert.ok(twinA.gen <= STRUCT_CFG.MAX_GEN, `gen ${twinA.gen} exceeded cap ${STRUCT_CFG.MAX_GEN}`);
    assert.equal(twinA.gen, STRUCT_CFG.MAX_GEN);
  });

  await test('v5 M6: thermal 100 ms raw-dt engine, 4 stages, spalling, ratchet, cooling, extinguisher & 24 cap', () => {
    // 1. Monotone non-increasing curves
    for (const mat of ['CONCRETE', 'STEEL', 'MASONRY'] as const) {
      const pts = THERMAL_CURVES[mat];
      for (let i = 1; i < pts.length; i++) {
        assert.ok(pts[i][1] <= pts[i - 1][1], `${mat} curve must be monotone non-increasing`);
      }
    }
    fullReset();
    // 2. Underwater rejection
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    const col = flats.pieces.find((q) => q.floor === 0 && q.role === ROLE.COLUMN);
    assert.equal(ignitePiece({ ...col, cy: 0.05 }, 'incendiary'), null, 'no fire underwater');

    // 3. Tab-return clamp: 10 s rawDt executes max 5 thermal ticks (0.50 s)
    assert.equal(updateThermal(10.0), 5, 'thermal catch-up must clamp to 0.50 s (5 ticks)');

    // 4. Heat concrete column through all 4 stages & verify spalling + monotonic cond ratchet
    ignitePiece(col, 'incendiary', 100, 30);
    const seenStages = new Set<number>();
    for (let i = 0; i < 42; i++) { updateThermal(0.1); seenStages.add(thermalStage(col.temp)); }
    assert.ok(seenStages.has(1) && seenStages.has(2) && seenStages.has(3), `expected stages 1-3, got ${[...seenStages]}`);
    assert.ok(getThermalStats().spallChips > 0, 'concrete must emit spalling chips in stage 2');
    const condBeforeExt = col.cond;
    const spallBeforeExt = col.spall;
    const tempBeforeExt = col.temp;
    assert.ok(condBeforeExt < 0.75, `expected weakened cond < 0.75, got ${condBeforeExt}`);

    // 5. Extinguisher removes heat & emitter, restores ZERO condition or spalling
    const ext = extinguish(col.cx, col.cy, col.cz, 12, 220);
    assert.equal(ext.quenched, 1);
    assert.ok(col.temp < tempBeforeExt - 150, 'extinguisher must lower temperature');
    assert.equal(col.cond, condBeforeExt, 'extinguisher must restore ZERO condition');
    assert.equal(col.spall, spallBeforeExt, 'extinguisher must restore ZERO spalling');

    // 6. Unheated cooling at 8.0 C/s while condition remains locked
    const tCool0 = col.temp;
    for (let i = 0; i < 10; i++) updateThermal(0.1); // 1.0 s -> -8.0 C
    assert.ok(Math.abs((tCool0 - col.temp) - 8.0) < 0.05, `expected 8.0 C/s cooling, dropped ${tCool0 - col.temp}`);
    assert.equal(col.cond, condBeforeExt, 'cooling must NEVER heal condition');

    // 7. Re-ignite all the way to stage 4 thermal failure
    ignitePiece(col, 'incendiary', 160, 30);
    for (let i = 0; i < 60 && col.state === 0; i++) updateThermal(0.1);
    assert.equal(col.state, 1, 'stage 4 concrete must structurally fail and release');

    // 8. 24-emitter hard cap consumes OLDEST emitter
    fullReset();
    const candidates = flats.pieces.filter((q) => q.state === 0 && q.cy >= 0.5).slice(0, 30);
    const ids: number[] = [];
    for (const pc of candidates) { const em = ignitePiece(pc, 'incendiary', 10, 30); ids.push(em.id); }
    const live = getThermalEmitters();
    assert.equal(live.length, 24, 'emitter pool must hard-cap at 24');
    assert.equal(live[0].id, ids[6], 'oldest 6 emitters must be consumed on overflow');
  });

  await test('v5 M7: contracts 1 (Two Charges), 2 (Direction), 3 (Pancake) & 10 (The Match) validate accurately', () => {
    // Contract 1: THE TWO CHARGES (passes w/ 2 charges, fails w/ 3)
    fullReset();
    challenges.start('v5_c1_two_charges', 0);
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    bus.emit('weapon', { id: 'c4' }); bus.emit('weapon', { id: 'c4' });
    for (const p of flats.pieces.filter((q) => q.floor === 0 && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'c4' });
    stepFrames(90);
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'won', '2 charges dropping 5 storeys straight down must win THE TWO CHARGES');
    // Verify 3 charges fails
    challenges.start('v5_c1_two_charges', 0);
    bus.emit('weapon', { id: 'c4' }); bus.emit('weapon', { id: 'c4' }); bus.emit('weapon', { id: 'c4' });
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'running', '3 charges must NOT satisfy <=2 charge budget');
    challenges.stop();

    // Contract 2: THE DIRECTION (drop Harbour Annex south, away from Meridian School)
    fullReset();
    challenges.start('v5_c2_direction', 0);
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    for (const p of annex.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) removePieceDirect(p, { src: 'shaped' });
    stepFrames(120);
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'won', 'dropping Harbour Annex south away from school must win THE DIRECTION');
    challenges.stop();

    // Contract 3: THE PANCAKE
    fullReset();
    challenges.start('v5_c3_pancake', 0);
    const fl3 = W.buildings.find((q) => q.contractTag === 'two_charges');
    for (const p of fl3.pieces.filter((q) => q.floor === 0 && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'c4' });
    stepFrames(90);
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'won', 'straight-down 5-storey PANCAKE must win THE PANCAKE');
    challenges.stop();

    // Contract 10: THE MATCH (identical Twin Towers, 1 tool, 2 distinct modes)
    fullReset();
    challenges.start('v5_c10_the_match', 0);
    bus.emit('weapon', { id: 'hammer' });
    const tA = W.buildings.find((q) => q.contractTag === 'match_a');
    const tB = W.buildings.find((q) => q.contractTag === 'match_b');
    for (const p of tA.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) removePieceDirect(p, { src: 'hammer' });
    collapse(tA);
    for (const p of tB.pieces.filter((q) => q.floor === 0 && q.root && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'hammer' });
    collapse(tB);
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'won', 'distinct modes on Twin Towers with same tool must win THE MATCH');
    challenges.stop();
  });

  await test('v5 M8: prediction ghost is lossless, cladding removal is no-op, after-reports <= 60 chars', () => {
    fullReset();
    const twinA = W.buildings.find((q) => q.contractTag === 'match_a');
    const prop = twinA.pieces.find((q) => q.rootTag === 'east_prop');
    const rootsBefore = twinA.pieces.map((p) => p.roots.join(','));
    const pred = predictRemoval(twinA, prop);
    assert.equal(pred.mode, 'CANTILEVER');
    assert.equal(pred.wouldFall.length, 1);
    assert.equal(prop.state, 0);
    assert.equal(prop.moved, false);
    assert.deepEqual(twinA.pieces.map((p) => p.roots.join(',')), rootsBefore, 'predictRemoval must restore exact roots');

    // Cladding no-op check
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    const clad = annex.pieces.find((q) => q.cladding);
    const nBefore = annex.standing;
    removePieceDirect(clad, { src: 'hammer' });
    collapse(annex);
    assert.equal(annex.standing, nBefore - 1, 'removing cladding must not drop any structural piece');
    assert.equal(W.lastReport, 'Cladding removed - no structural effect.');

    // All 9 mode after-reports <= 60 chars, factual, no exclamation marks
    for (const m of ALL_MODES) {
      const line = formatAfterReport(m, { role: ROLE.BEARING_WALL, floor: 2 });
      assert.ok(line.length <= 60, `report too long (${line.length}): ${line}`);
      assert.equal(line.includes('!'), false, `report must not exclaim: ${line}`);
    }
  });

  await test('v5 M8: cutaway restores exact RGB, hesitation is non-nesting, error ring caps at 3', () => {
    fullReset();
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    const pc = annex.pieces[0];
    const c0 = new THREE.Color(), c1 = new THREE.Color(), c2 = new THREE.Color();
    pc.mesh.getColorAt(pc.inst, c0);
    setCutaway(true);
    pc.mesh.getColorAt(pc.inst, c1);
    assert.ok(Math.abs(c0.r - c1.r) + Math.abs(c0.g - c1.g) + Math.abs(c0.b - c1.b) > 0.05, 'cutaway must swap piece colour');
    setCutaway(false);
    pc.mesh.getColorAt(pc.inst, c2);
    assert.ok(Math.abs(c0.r - c2.r) < 1e-5 && Math.abs(c0.g - c2.g) < 1e-5 && Math.abs(c0.b - c2.b) < 1e-5, 'cutaway release must restore exact RGB');

    // Non-nesting 200 ms hesitation clock
    resetHesitation();
    assert.equal(triggerHesitation(), true);
    assert.equal(triggerHesitation(), false, 'hesitation must never nest overlapping time scales');
    assert.equal(updateHesitation(0.10), 0.85);
    assert.equal(updateHesitation(0.10), 0.85);
    const mid = updateHesitation(0.10);
    assert.ok(mid > 0.90 && mid < 0.95, `expected linear ramp midpoint ~0.925, got ${mid}`);
    assert.equal(updateHesitation(0.10), 1.0);
    updateHesitation(0.01);
    assert.equal(HESITATION.active, false);

    // Error ring + guardedTick
    clearErrorRing();
    fault('e1', 'a'); fault('e2', 'b'); fault('e3', 'c'); fault('e4', 'd');
    assert.equal(ERRORS.length, 3);
    assert.ok(ERRORS[0].includes('e2') && ERRORS[2].includes('e4'));
    resetGuardedSystems();
    let calls = 0;
    guardedTick('bad_sys', () => { calls++; throw new Error('boom'); });
    guardedTick('bad_sys', () => { calls++; });
    assert.equal(calls, 1, 'guardedTick must isolate throwing subsystem after first fault');
    clearErrorRing();
    resetGuardedSystems();
  });

  await test('v5 M8: audio enforces anti-click laws & exposes mass voice, creak, quietAfter, spallPop', () => {
    const src = fs.readFileSync(new URL('../src/game/audio.ts', import.meta.url), 'utf8');
    assert.equal(/exponentialRampToValueAtTime\s*\(\s*0\s*,/.test(src), false, 'never exponentialRamp to 0');
    assert.equal(typeof audio.creak, 'function');
    assert.equal(typeof audio.quietAfter, 'function');
    assert.equal(typeof audio.spallPop, 'function');
    assert.ok(src.includes('massOsc') && src.includes('38 + 26 * norm'));
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
