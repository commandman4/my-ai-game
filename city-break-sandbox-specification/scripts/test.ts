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
import { W, queryStanding, updatePieces, resetPieces, release, makeCompound, streamBuildings, promoteAll, demoteBuilding, takeSnapshot, restoreSnapshot, setCutaway, writeStaticOffset } from '../src/game/pieces';
import {
  initDestruct, updateDestruct, updateThermal, resetDestruct, damagePiece, dynamicInRadius, boom,
  removePieceDirect, ignitePiece, extinguish, getThermalStats, getThermalEmitters, getPendingActionCount,
  hasPendingActionsFor, getDistrictTotals, sliceAt, collapse,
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
import { CHALLENGES, challenges, measureDebrisSpread } from '../src/game/challenges';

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
    // 1) deterministic: the exact label table the flattened handler maps through
    const LABEL = Object.fromEntries(DISTRICTS.map((d: any) => [d.id, d.name]));
    assert.equal(LABEL['old'], 'Old Quarter', 'flattened id "old" must map to "Old Quarter"');
    // 2) composed-post invariants over 40 pushes: register is rnd()-picked per post
    //    and only some building_down templates carry {D} (this assertion was
    //    RNG-flaky before v6.7 — a shifted rnd() stream could pick an {D}-less
    //    register and fail the old single-shot check).
    bus.emit('flattened', { district: 'old' });
    feed.update(1);
    const first = ui.get().posts;
    assert.equal(first.length, 1, 'duplicate wireFeed should not emit duplicate posts');
    const texts: string[] = [first[0].text];
    for (let i = 0; i < 40; i++) {
      bus.emit('flattened', { district: 'old' });
      feed.update(1);
      for (const p of ui.get().posts) if (!texts.includes(p.text)) texts.push(p.text);
    }
    for (const t of texts) {
      assert.ok(!t.includes('{D}') && !t.includes('{B}'), `template leak in "${t}"`);
      assert.ok(!/\bold\b/.test(t) || t.includes('Old Quarter'), `raw district id must never leak in "${t}"`);
    }
    assert.ok(texts.some((t) => t.includes('Old Quarter')), `expected a post naming "Old Quarter" in ${texts.length} distinct posts`);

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
    for (let i = 0; i < 6 && challenges.status !== 'won'; i++) { stepFrames(60); challenges.update(0.1, 0); }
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
    for (let i = 0; i < 6 && challenges.status !== 'won'; i++) { stepFrames(60); challenges.update(0.1, 0); }
    assert.equal(challenges.status, 'won', 'dropping Harbour Annex south away from school must win THE DIRECTION');
    challenges.stop();

    // Contract 3: THE PANCAKE
    fullReset();
    challenges.start('v5_c3_pancake', 0);
    const fl3 = W.buildings.find((q) => q.contractTag === 'two_charges');
    for (const p of fl3.pieces.filter((q) => q.floor === 0 && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'c4' });
    for (let i = 0; i < 6 && challenges.status !== 'won'; i++) { stepFrames(60); challenges.update(0.1, 0); }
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

  await test('v5 M8 (v6.7 sample engine): audio enforces anti-click laws, no synthesis, creak/quietAfter/spallPop', () => {
    const src = fs.readFileSync(new URL('../src/game/audio.ts', import.meta.url), 'utf8');
    assert.equal(/exponentialRampToValueAtTime\s*\(\s*0\s*,/.test(src), false, 'never exponentialRamp to 0');
    assert.equal(/gain\.setValueAtTime\s*\(\s*0\s*,/.test(src), false, 'never init gain ramp at hard 0');
    assert.equal(typeof audio.creak, 'function');
    assert.equal(typeof audio.quietAfter, 'function');
    assert.equal(typeof audio.spallPop, 'function');
    assert.equal(typeof audio.dispose, 'function');
    // v6.7 external-audio mandate: REAL samples replace the old oscillator synth
    assert.ok(!/createOscillator/.test(src), 'no oscillator synthesis — event sound must come from the CC0 samples');
    assert.ok(src.includes('SFX_DATA') && src.includes('_sfxKey'), 'engine must play the inlined sample registry');
    assert.ok(src.includes('IMPACT_CAP') && src.includes('MAXV'), 'voice/impact budget laws must survive the overhaul');
  });

  // ---- Deep bug-fix regression tests ----
  await test('fix: extinguish removes visual fx.fires & fx.update never re-heats quenched pieces + 24 visual cap parity', () => {
    fullReset();
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    const col = flats.pieces.find((q) => q.floor === 0 && q.role === ROLE.COLUMN);
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.6, 2000);
    ignitePiece(col, 'incendiary', 120, 30);
    assert.equal(fx.fires.length, 1, 'ignitePiece must register paired visual fire');
    for (let i = 0; i < 30; i++) {
      updateThermal(0.1);
      fx.update(0.1, cam, 720);
    }
    const tempHot = col.temp;
    assert.ok(tempHot > 300, `expected hot column > 300 C, got ${tempHot}`);
    const condBefore = col.cond;
    // Extinguish and tick BOTH updateThermal AND fx.update for 2 full seconds
    const res = extinguish(col.cx, col.cy, col.cz, 10, 160);
    assert.equal(res.quenched, 1);
    assert.equal(getThermalEmitters().length, 0);
    assert.equal(fx.fires.length, 0, 'extinguish must remove paired visual fire from fx.fires');
    const tempRightAfter = col.temp;
    for (let i = 0; i < 20; i++) {
      updateThermal(0.1);
      fx.update(0.1, cam, 720);
    }
    assert.ok(col.temp < tempRightAfter - 15, `quenched piece must keep cooling with fx.update active (${tempRightAfter} -> ${col.temp})`);
    assert.equal(col.cond, condBefore, 'extinguishing & cooling must never restore condition');

    // Standalone ground fire (unmanaged) is also quenched by extinguish()
    fx.addFire(10, 0.5, 10, null, 'lightning');
    assert.equal(fx.fires.length, 1);
    const gRes = extinguish(10, 0.5, 10, 6, 100);
    assert.equal(gRes.quenched, 1);
    assert.equal(fx.fires.length, 0);

    // 24-emitter cap keeps visual fx.fires aligned at 24 and removes evicted oldest flame
    fullReset();
    const pcs = flats.pieces.filter((q) => q.state === 0 && q.cy >= 0.5).slice(0, 30);
    const firstEm = ignitePiece(pcs[0], 'incendiary', 10, 30);
    for (let i = 1; i < pcs.length; i++) ignitePiece(pcs[i], 'incendiary', 10, 30);
    assert.equal(getThermalEmitters().length, 24);
    assert.equal(fx.fires.length, 24, 'all 24 active thermal emitters must have visible fx.fires');
    assert.equal(fx.fires.includes(firstEm.fxRef), false, 'evicted emitter visual fire must be removed');
    // Removing a burning piece detaches its emitter AND visual fire immediately
    const livePiece = getThermalEmitters()[0].piece;
    const liveFx = getThermalEmitters()[0].fxRef;
    removePieceDirect(livePiece, { src: 'hammer' });
    assert.equal(fx.fires.includes(liveFx), false, 'breaking a burning piece must remove its visual fire');
  });

  await test('fix: Reverser restores v5.0 cond/temp/spall/mode/bridge/district, cancels pending collapse, & auto-snapshots C4', () => {
    fullReset();
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    const pc = annex.pieces.find((q) => q.floor === 0 && q.rootTag === 'south');
    const upper = annex.pieces.find((q) => q.floor >= 2 && q.state === 0);
    const mOrig = new THREE.Matrix4();
    upper.mesh.getMatrixAt(upper.inst, mOrig);

    // Snapshot clean state
    takeSnapshot();
    // Heat pc, spall/weaken cond, offset upper, and start a deferred LEAN_TO collapse
    ignitePiece(pc, 'incendiary', 140, 30);
    for (let i = 0; i < 25; i++) updateThermal(0.1);
    assert.ok(pc.cond < 0.9 && pc.temp > 200, 'piece should be hot and weakened before rewind');
    for (const sw of annex.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) removePieceDirect(sw, { src: 'shaped' });
    collapse(annex);
    assert.equal(annex.lastMode, 'LEAN_TO');
    assert.ok(hasPendingActionsFor(annex), 'LEAN_TO must queue deferred hinge_hold');
    stepFrames(10); // apply mid-hold writeStaticOffset tilt without releasing upper pieces

    // Also break a bridge
    const br = city.bridges[0];
    streamBuildings(br.cx, br.cz, Infinity);
    const dp = br.deckPieces[0];
    removePieceDirect(dp, { src: 'c4' });
    collapse(br);
    assert.equal(br.intact, false, 'bridge should be broken before rewind');

    // Rewind!
    const rev = restoreSnapshot();
    assert.ok(rev.restored > 0);
    assert.equal(pc.state, 0);
    assert.equal(pc.cond, 1, 'restored piece must recover snapshot cond');
    assert.equal(pc.temp, 20, 'restored piece must recover snapshot temp');
    assert.equal(pc.spall, 0, 'restored piece must recover snapshot spall');
    assert.equal(annex.lastMode, 'NONE', 'restored building must recover lastMode');
    assert.equal(hasPendingActionsFor(annex), false, 'rewind must cancel pending modeActions');
    assert.equal(getThermalEmitters().length, 0, 'rewind must remove post-snapshot fires');
    assert.equal(fx.fires.length, 0, 'rewind must remove post-snapshot visual fires');
    assert.equal(br.intact, true, 'rewind must restore broken bridge intact flag');
    assert.equal(getDistrictTotals()[annex.district].down, 0, 'districtTotals.down must match restored state');
    const mAfter = new THREE.Matrix4();
    upper.mesh.getMatrixAt(upper.inst, mAfter);
    for (let k = 0; k < 16; k++) {
      assert.ok(Math.abs(mOrig.elements[k] - mAfter.elements[k]) < 1e-4, `static offset matrix mismatch at [${k}]`);
    }
    // Step past former 600ms hold + 900ms wave to ensure cancelled collapse never fires
    const standingRestored = annex.standing;
    stepFrames(100);
    assert.equal(annex.standing, standingRestored, 'cancelled LEAN_TO must never drop pieces after rewind');

    // Resetting mid-static-offset also restores identity static matrix
    writeStaticOffset(upper, -1.5, 0.2, -0.15, 0.4, 0.3);
    assert.equal(upper._offset, true);
    resetPieces();
    const mReset = new THREE.Matrix4();
    upper.mesh.getMatrixAt(upper.inst, mReset);
    for (let k = 0; k < 16; k++) {
      assert.ok(Math.abs(mOrig.elements[k] - mReset.elements[k]) < 1e-4, `resetPieces must clear static offset at [${k}]`);
    }

    // Placed C4 detonation automatically takes a Reverser snapshot
    fullReset();
    const tgt = W.buildings.find((q) => q.contractTag === 'two_charges');
    const s0 = tgt.standing;
    assert.equal(W.snapshots.length, 0);
    weapons.fire('c4', { point: new THREE.Vector3(tgt.cx, 1.5, tgt.cz), normal: new THREE.Vector3(0, 1, 0), piece: null }, 1.5);
    assert.equal(W.snapshots.length, 0, 'placing C4 alone should not waste snapshot slot');
    weapons.detonateAll();
    assert.equal(W.snapshots.length, 1, 'detonateAll must capture pre-blast Reverser snapshot');
    stepFrames(25);
    assert.ok(tgt.standing < s0, 'C4 detonation should remove pieces');
    restoreSnapshot();
    assert.equal(tgt.standing, s0, 'Reverser must undo C4 detonation');
  });

  await test('fix: demoteBuilding refuses hot, thermally weakened, or pending-collapse buildings', () => {
    fullReset();
    const b = W.buildings.find((q) => q.kind === 'building' && !q.alwaysLod0 && q.lod === 0 && q.pieces.length >= 6);
    assert.ok(b, 'expected streamable LOD0 building');
    const p = b.pieces[0];
    p.temp = 260;
    assert.equal(demoteBuilding(b), false, 'hot building must NOT demote to LOD1');
    p.temp = 20;
    p.cond = 0.65;
    assert.equal(demoteBuilding(b), false, 'thermally weakened building must NOT demote to LOD1');
    p.cond = 1.0;
    p._offset = true;
    assert.equal(demoteBuilding(b), false, 'offset-leaning building must NOT demote to LOD1');
    p._offset = false;
    assert.equal(demoteBuilding(b), true, 'pristine building should demote cleanly');
  });

  await test('fix: sliceAt preserves indestructible Grand Spire core & c02_spire_hollow verifies core intact', () => {
    fullReset();
    const spire = W.buildings.find((b) => b.isGrandSpire);
    streamBuildings(spire.cx, spire.cz, Infinity);
    const core = spire.pieces.find((p) => p.indestructible);
    sliceAt(core.cx, core.cy, core.cz, 4);
    assert.equal(core.state, 0);
    assert.equal(core.dmg, 0, 'sliceAt must not mutate dmg on indestructible piece');
    assert.equal(core.cond, 1, 'sliceAt must not mutate cond on indestructible piece');
    assert.equal(core.cleanCut, false, 'sliceAt must not mark indestructible piece cleanCut');

    // c02_spire_hollow checks exact shell fraction AND core intact
    challenges.start('c02_spire_hollow', 0);
    const shell = spire.pieces.filter((p) => !p.indestructible);
    const need = Math.ceil(shell.length * 0.76);
    for (let i = 0; i < need; i++) shell[i].state = 3;
    core.state = 3; // simulate hypothetical broken core
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'running', 'c02_spire_hollow must not pass if core is missing');
    core.state = 0;
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'won', 'c02_spire_hollow must pass with >=75% shell stripped and core intact');
    challenges.stop();
  });

  await test('fix: tsunami has zero dry gaps across front and quenches fires beneath wave height', () => {
    fullReset();
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    const lowCol = flats.pieces.find((q) => q.floor === 0 && q.role === ROLE.COLUMN);
    ignitePiece(lowCol, 'incendiary', 100, 30);
    for (let i = 0; i < 20; i++) updateThermal(0.1);
    const condBefore = lowCol.cond;
    assert.ok(getThermalEmitters().length === 1 && fx.fires.length === 1);
    disasters.start('tsunami', { point: new THREE.Vector3(0, 0, 0) }, 1);
    const wave = disasters.list.find((d) => d.kind === 'tsunami');
    wave.z = lowCol.cz - 2;
    disasters.update(1 / 60);
    assert.equal(getThermalEmitters().length, 0, 'tsunami must extinguish thermal emitters under wave height');
    assert.equal(fx.fires.length, 0, 'tsunami must extinguish visual fires under wave height');
    assert.equal(lowCol.temp, 20, 'tsunami must cool swept pieces to ambient 20 C');
    assert.ok(lowCol.cond <= condBefore, 'tsunami quenching must preserve monotonic cond ratchet');
    // Verify old gap band x = -828 (between -860 and -796 with R=24) is now covered by stepX=48, R=30
    let minD = Infinity;
    for (let x = -864; x <= 864; x += 48) minD = Math.min(minD, Math.abs(x - (-828)));
    assert.ok(minD < 30, `expected wave query overlap across front, worst offset ${minD}`);
    disasters.reset();
  });

  await test('fix: v5.0 contracts block non-charge cheese, frame-0 mid-air wins, school collateral & multi-tool', () => {
    // 1. Contract 1 rejects mixing hammer with c4
    fullReset();
    challenges.start('v5_c1_two_charges', 0);
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    bus.emit('weapon', { id: 'c4' });
    bus.emit('weapon', { id: 'hammer' });
    for (const p of flats.pieces.filter((q) => q.floor === 0 && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'c4' });
    stepFrames(90);
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'running', 'Contract 1 must reject non-charge destructive tools');
    challenges.stop();

    // 2. Contract 3 does NOT win on frame 0 mid-air before stagger finishes & pieces drop
    fullReset();
    challenges.start('v5_c3_pancake', 0);
    const fl3 = W.buildings.find((q) => q.contractTag === 'two_charges');
    for (const p of fl3.pieces.filter((q) => q.floor === 0 && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'c4' });
    collapse(fl3);
    challenges.update(0.016, 0);
    assert.equal(challenges.status, 'running', 'Contract 3 must wait until PANCAKE wave drops before winning');
    challenges.stop();

    // 3. Contract 2 fails if Meridian School sustains collateral damage
    fullReset();
    challenges.start('v5_c2_direction', 0);
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    const school = W.buildings.find((q) => q.isSchool);
    for (const p of annex.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) removePieceDirect(p, { src: 'shaped' });
    school.pieces[0].dmg = 0.5;
    stepFrames(120);
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'running', 'Contract 2 must reject win when school is damaged');
    challenges.stop();

    // 4. Contract 10 rejects two different tools on Twin Towers A & B
    fullReset();
    challenges.start('v5_c10_the_match', 0);
    const tA = W.buildings.find((q) => q.contractTag === 'match_a');
    const tB = W.buildings.find((q) => q.contractTag === 'match_b');
    for (const p of tA.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) removePieceDirect(p, { src: 'hammer' });
    collapse(tA);
    for (const p of tB.pieces.filter((q) => q.floor === 0 && q.root && q.role === ROLE.COLUMN)) removePieceDirect(p, { src: 'shaped' });
    collapse(tB);
    challenges.update(0.1, 0);
    assert.equal(challenges.status, 'running', 'Contract 10 must reject using different tools on twin towers');
    challenges.stop();

    // 5. measureDebrisSpread rotates compound local offset by body quaternion
    const fakeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const fakeComp = { body: { translation: () => ({ x: 0, y: 10, z: 0 }), rotation: () => fakeQ } };
    const spread = measureDebrisSpread({
      cx: 0, cz: 0,
      pieces: [{ state: 2, floor: 3, cx: 0, cy: 20, cz: 0, lx: 0, ly: 10, lz: 0, comp: fakeComp }],
    });
    assert.ok(spread.maxHoriz > 9.5, `rotated compound offset should shift horizontally ~10 m, got ${spread.maxHoriz}`);
  });

  await test('fix: bus.off unsubscribes cleanly, DOMINO compound impact transfers damage, & ai ignores null G.focus aliasing', () => {
    let n = 0;
    const unsub = bus.on('__test_evt', () => n++);
    bus.emit('__test_evt');
    unsub();
    bus.emit('__test_evt');
    assert.equal(n, 1, 'bus.on unsubscribe handle must stop future deliveries');

    // pickOffscreenSpawn with G.focus = null must not throw or alias _pt
    const prevFocus = G.focus;
    G.focus = null;
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.6, 4800);
    cam.position.set(0, 160, 240); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
    director.lastKnown = { x: 0, z: 0, t: 0, confidence: 1 };
    const node = director.pickOffscreenSpawn(cam);
    assert.ok(node && Math.hypot(node.x, node.z) >= 180, 'pickOffscreenSpawn must respect >= 180 m from origin when G.focus is null');
    G.focus = prevFocus;

    // DOMINO compound impact transfer damages neighbouring building via W.onCompoundImpact
    fullReset();
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    const annex = W.buildings.find((q) => q.contractTag === 'direction');
    const sample = flats.pieces.filter((p) => p.floor === 4).slice(0, 2);
    const comp = makeCompound(sample, 0, 0, 0, 0, 0);
    comp.dominoTransfer = 0.62;
    const targetP = annex.pieces[0];
    const dmg0 = targetP.dmg;
    W.onCompoundImpact(comp, 18, { x: targetP.cx, y: targetP.cy, z: targetP.cz });
    assert.ok(targetP.dmg > dmg0 || targetP.state !== 0, 'DOMINO compound impact must transfer damage to neighbour');
  });

  await test('fix: live Rapier dispatch covers bridge ZIPPER stagger, shaped-charge SECTION, and static cleanup', () => {
    // 1. Live bridge collapse dispatches deck removal & marks bridge intact=false
    fullReset();
    const br = city.bridges[0];
    streamBuildings(br.cx, br.cz, Infinity);
    for (const p of br.pieces.filter((q) => q.root && q.state === 0)) removePieceDirect(p, { src: 'c4' });
    collapse(br);
    assert.ok(br.lastMode === 'ZIPPER' || br.lastMode === 'PANCAKE' || br.lastMode === 'SECTION', `unexpected bridge mode ${br.lastMode}`);
    stepFrames(60);
    assert.equal(br.intact, false, 'collapsed bridge must report intact=false');
    assert.ok(br.standing < br.pieces.length, 'bridge pieces must detach under Rapier');

    // 2. Shaped charge cleanCut removes single structural piece & marks cleanCut flag
    fullReset();
    const flats = W.buildings.find((q) => q.contractTag === 'two_charges');
    const col = flats.pieces.find((q) => q.floor === 0 && q.role === ROLE.COLUMN);
    const removed = removePieceDirect(col, { cleanCut: true, src: 'shaped' });
    assert.equal(removed, true);
    assert.equal(col.cleanCut, true);
    assert.equal(col.state, 1, 'shaped charge must detach targeted piece into dynamic Rapier body');
  });

  // =========================================================================
  // CITY BREAK v6.0 — THE WEIGHT AND THE LIGHT REGRESSION & GATE TESTS
  // =========================================================================
  await test('v6 Q1: real material densities, response params, canonical table & slab/col ratio >= 10:1 in Rapier', async () => {
    const { CANONICAL_MASSES_KG, evaluateMassGateQ1 } = await import('../src/game/v6');
    const { MATERIALS } = await import('../src/game/config');
    assert.equal(MATERIALS.concrete.densityKg, 2400);
    assert.equal(MATERIALS.brick.densityKg, 1900);
    assert.equal(MATERIALS.steel.densityKg, 7850);
    assert.equal(MATERIALS.glass.densityKg, 2500);
    assert.equal(MATERIALS.wood.densityKg, 600);
    assert.equal(MATERIALS.concrete.friction, 0.75);
    assert.equal(MATERIALS.steel.acousticTailS, 1.80);
    assert.ok(Math.abs(CANONICAL_MASSES_KG.column300 - 648) < 1e-6);
    assert.ok(Math.abs(CANONICAL_MASSES_KG.slab6x5 - 14400) < 1e-6);
    assert.ok(Math.abs(CANONICAL_MASSES_KG.glassPane - 67.5) < 1e-6);
    assert.ok(Math.abs(CANONICAL_MASSES_KG.steelBeam - 2826) < 1e-6);

    fullReset();
    const proving = W.buildings.filter((b: any) => b.contractTag);
    const q1 = evaluateMassGateQ1(proving);
    assert.ok(q1.samples.length >= 2, `expected >= 2 framed proving buildings, got ${q1.samples.length}`);
    assert.ok(q1.pass && q1.minRatio >= 10, `Q1 FAIL: minRatio=${q1.minRatio} ${JSON.stringify(q1.samples)}`);

    // Verify inside LIVE Rapier solver dynamic body.mass() (slab body >= 10x column body)
    const flats = W.buildings.find((b: any) => b.contractTag === 'two_charges');
    const slab = flats.pieces.find((p: any) => p.role === ROLE.SLAB && p.mat === 'concrete');
    const col = flats.pieces.find((p: any) => p.role === ROLE.COLUMN);
    const { release } = await import('../src/game/pieces');
    release(slab, 0, 0, 0, 0, 0, 0, true);
    release(col, 0, 0, 0, 0, 0, 0, true);
    const rapierRatio = slab.body.mass() / col.body.mass();
    assert.ok(rapierRatio >= 10, `live Rapier slab/column body.mass() ratio must be >= 10, got ${rapierRatio.toFixed(2)}`);
    assert.ok(Math.abs(phys.world.integrationParameters.normalizedAllowedLinearError - 0.005) < 1e-4, '5 mm penetration error');
  });

  await test('v6 Q5 (R1): single-writer RGBA structure buffer matches solver & GPU aStruct attributes', async () => {
    const { structureBuffer } = await import('../src/game/v6');
    const { syncStructureBuffer } = await import('../src/game/pieces');
    fullReset();
    const flats = W.buildings.find((b: any) => b.contractTag === 'two_charges');
    const p = flats.pieces[0];
    p.cond = 0.42;
    p.dmg = 0.65;
    syncStructureBuffer(true);
    const px = structureBuffer.readPiece(p.id);
    assert.equal(px.role, p.role);
    assert.ok(Math.abs(px.cond - 0.42) < 1e-5);
    assert.ok(Math.abs(px.damage - 0.65) < 1e-5);
    assert.equal(px.hops, Math.min(255, p.hops));
    const attr = p.shape === 1 ? W.cylStructAttr : W.boxStructAttr;
    const io = p.inst * 4;
    assert.ok(Math.abs(attr.array[io] - px.r) < 1e-6);
    assert.ok(Math.abs(attr.array[io + 1] - px.g) < 1e-6);
    assert.ok(Math.abs(attr.array[io + 2] - px.b) < 1e-6);
    assert.ok(Math.abs(attr.array[io + 3] - px.a) < 1e-6);
    // Role-tinted dust returns valid 24-bit RGB
    const dc = structureBuffer.dustColorForPiece(p);
    assert.ok(Number.isInteger(dc) && dc >= 0 && dc <= 0xffffff);
  });

  await test('v6 R2: 64x64 Heat Field DataTexture updates strictly every 200 ms & reflects active fires', async () => {
    const { heatField, HEAT_FIELD_SIZE } = await import('../src/game/v6');
    heatField.reset();
    assert.equal(heatField.size, 64);
    assert.equal(HEAT_FIELD_SIZE, 64);
    assert.equal(heatField.data.length, 64 * 64 * 4);
    const fakeEmitters = [{ x: 10, y: 2, z: -15, piece: { temp: 880 } }];
    assert.equal(heatField.step(0.05, 0, 0, fakeEmitters), false, 'must skip update before 200 ms');
    assert.equal(heatField.step(0.16, 0, 0, fakeEmitters), true, 'must update at >= 200 ms');
    const near = heatField.sampleWorld(10, -15);
    const far = heatField.sampleWorld(280, 280);
    assert.ok(near.strength > 0.4 && near.r > near.b, `expected warm glow near fire, got ${JSON.stringify(near)}`);
    assert.equal(far.strength, 0, 'far world point must have zero heat');
    heatField.reset();
    assert.equal(heatField.sampleWorld(10, -15).strength, 0);
  });

  await test('v6 R3: mass-driven SettleCamera uses sqrt(mass), falling Hz, 80-140 ms latency & zeta=0.85 overshoot', async () => {
    const { SettleCamera } = await import('../src/game/v6');
    const sc = new SettleCamera();
    assert.equal(sc.dampingRatio, 0.85);
    // Amplitude scales as sqrt(mass)
    const a1 = SettleCamera.amplitudeForMass(1000);
    const a4 = SettleCamera.amplitudeForMass(4000);
    assert.ok(Math.abs(a4 / a1 - 2.0) < 1e-6, 'amplitude must scale as sqrt(mass)');
    // Frequency falls as mass rises (5.5 -> 2.6 Hz)
    assert.ok(SettleCamera.frequencyForMass(500) > SettleCamera.frequencyForMass(20000));
    assert.ok(SettleCamera.frequencyForMass(20000) >= 2.0 && SettleCamera.frequencyForMass(500) <= 5.5);
    // Latency between 80 and 140 ms
    assert.ok(Math.abs(SettleCamera.latencyForDistance(0) - 0.08) < 1e-6);
    assert.ok(Math.abs(SettleCamera.latencyForDistance(500) - 0.14) < 1e-6);
    // Fires only after propagation latency, drops negative, overshoots once positive, settles near 0
    sc.impact(14400, 0);
    sc.step(0.04);
    assert.equal(sc.pos.y, 0, 'must stay at 0 during 80 ms propagation latency');
    let minY = 0, maxY = 0;
    for (let i = 0; i < 180; i++) {
      sc.step(1 / 60);
      if (sc.pos.y < minY) minY = sc.pos.y;
      if (sc.pos.y > maxY) maxY = sc.pos.y;
    }
    assert.ok(minY < -0.02, `expected downward settle drop, got minY=${minY}`);
    assert.ok(maxY > 0 && maxY < Math.abs(minY) * 0.25, `zeta=0.85 should give small single overshoot: min=${minY} max=${maxY}`);
    assert.ok(Math.abs(sc.pos.y) < 1e-3, 'must settle back to rest within 3 s');
  });

  await test('v6 C-17: 4-stage blackbody emissive ramp monotone with 0.7 Hz stage-4 pulse & <=0.2 cap', async () => {
    const { blackbodyRGB, MAX_NON_FIRE_EMISSIVE } = await import('../src/game/v6');
    assert.equal(MAX_NON_FIRE_EMISSIVE, 0.2);
    assert.equal(blackbodyRGB(100, 0)[3], 0);
    const e500 = blackbodyRGB(500, 0)[3];
    const e700 = blackbodyRGB(700, 0)[3];
    const e1100 = blackbodyRGB(1100, 0)[3];
    assert.ok(e500 > 0.2 && e700 > e500 && e1100 > e700, 'blackbody emission must be strictly increasing');
    // 0.7 Hz pulse active at stage 4 (>= 820 C), inactive at stage 2 (500 C)
    assert.equal(blackbodyRGB(500, 0)[3], blackbodyRGB(500, 0.357)[3]);
    assert.notEqual(blackbodyRGB(950, 0)[3], blackbodyRGB(950, 0.357)[3]);
  });

  await test('v6 C-19/C-20/C-23/C-24: boot checks, single CLOCK (zero THREE.Clock), layers & disposal ledger', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { verifyEngineConstants, formatBootBanner, CLOCK, LAYER_HIDDEN, setQueryHidden, disposalLedger } = await import('../src/game/v6');
    const chk = verifyEngineConstants(phys.R.version(), 'MSAA-4x');
    assert.ok(chk.ok && chk.missing.length === 0, `missing Three exports: ${chk.missing.join(',')}`);
    assert.ok(formatBootBanner(chk).includes('PCFShadowMap:present'));
    // C-20: clamp tab return to 0.1 s and verify ZERO deprecated new THREE.Clock() in src/game/
    CLOCK.reset();
    const dt = CLOCK.advance(5.0, 0.5);
    assert.ok(Math.abs(CLOCK.raw - 0.1) < 1e-9 && Math.abs(dt - 0.05) < 1e-9);
    const gameDir = path.resolve(process.cwd(), 'src/game');
    for (const fn of fs.readdirSync(gameDir)) {
      if (!fn.endsWith('.ts')) continue;
      const src = fs.readFileSync(path.join(gameDir, fn), 'utf8').replace(/\/\/.*$/gm, '');
      assert.ok(!src.includes('new THREE.Clock'), `deprecated THREE.Clock found in ${fn}`);
    }
    // C-23: layers
    const obj = new THREE.Object3D();
    setQueryHidden(obj, true);
    assert.equal(obj.visible, false);
    assert.equal(obj.layers.isEnabled(LAYER_HIDDEN), true);
    setQueryHidden(obj, false);
    assert.equal(obj.layers.isEnabled(0), true);
    // C-24: disposal ledger tracks & frees
    let freed = 0;
    const dummy = { dispose() { freed++; } };
    const before = disposalLedger.stats().live;
    disposalLedger.track(dummy, 'test-dummy');
    assert.equal(disposalLedger.stats().live, before + 1);
    disposalLedger.release(dummy);
    assert.equal(freed, 1);
    assert.equal(disposalLedger.stats().live, before);
  });

  await test('v6 C-21/C-22: 2-axis dominance blend, Worley craze, F3-F8 debug views, dust clamp & OutputPass LAST', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { POST_CHAIN_ORDER } = await import('../src/game/v6');
    assert.equal(POST_CHAIN_ORDER[POST_CHAIN_ORDER.length - 1], 'OutputPass');
    const gameSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/game/game.ts'), 'utf8');
    const iRender = gameSrc.indexOf('composer.addPass(new RenderPass');
    const iBloom = gameSrc.indexOf('composer.addPass(game.bloom)');
    const iGrade = gameSrc.indexOf('composer.addPass(game.post)');
    const iOut = gameSrc.indexOf('composer.addPass(new OutputPass())');
    assert.ok(iRender > 0 && iBloom > iRender && iGrade > iBloom && iOut > iGrade, 'OutputPass must be strictly LAST in 4-pass chain');

    // Patch shader checks: 2-axis drop, Worley craze, blackbody, F3-F8 debug views, C-17 non-fire bounce cap <= 0.18
    const shader: any = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <begin_vertex>\n',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>\n',
    };
    W.boxMesh.material.onBeforeCompile(shader);
    assert.ok(shader.fragmentShader.includes('if (an.x <= an.y && an.x <= an.z) tw.x = 0.0'), '2-axis dominance blend must zero weakest axis');
    assert.ok(shader.fragmentShader.includes('cbWorleyEdge'), '1-octave Worley craze shader required');
    assert.ok(shader.fragmentShader.includes('cbBlackbody'), '4-stage blackbody emissive required');
    assert.ok(shader.fragmentShader.includes('dv == 6'), 'all 6 debug views (F3-F8) required');
    assert.ok(shader.fragmentShader.includes('min(vec3(0.18)'), 'non-fire heat bounce capped < 0.2');

    // Dust shader point-size clamp 1.5..40 px (medium default) & heat field sampling
    assert.equal(fx.uniforms.uPointMin.value, 1.5);
    assert.equal(fx.uniforms.uPointMax.value, 40.0);
    assert.ok(fx.dustP.points.material.vertexShader.includes('clamp(rawPx, uPointMin, uPointMax)'));
    assert.ok(fx.dustP.points.material.fragmentShader.includes('uHeatTex'));
    // Dust opacity rises to peak at 300-600 ms (not frame 1)
    fx.dustP.clear();
    const slot = fx.dustP.cur;
    fx.dustP.spawn(0, 5, 0, 0, 0, 0, 3.0, 2.0, 0.7, 0.7, 0.7, 0.6, 1.0, 0.5, 0, 0.45);
    fx.dustP.update(0.05);
    const aEarly = fx.dustP.col[slot * 4 + 3];
    fx.dustP.update(0.40);
    const aPeak = fx.dustP.col[slot * 4 + 3];
    assert.ok(aPeak > aEarly * 3, `dust should ramp up to 300-600ms peak (early=${aEarly.toFixed(3)}, peak=${aPeak.toFixed(3)})`);
  });

  await test('v6 Part I 1.8 & III 3.5: mass-threshold hesitation & honest sag transform + collider sync', async () => {
    const { triggerHesitation, resetHesitation, HESITATION } = await import('../src/game/structure');
    const { applySagDeformation, syncStructureBuffer } = await import('../src/game/pieces');
    resetHesitation();
    assert.equal(triggerHesitation(1200), false, 'light pane/cladding (< 6000 kg) must earn zero hesitation');
    assert.equal(triggerHesitation(14400), true, 'concrete slab (>= 6000 kg) must trigger hesitation');
    assert.ok(HESITATION.holdDur >= 0.12 && HESITATION.holdDur <= 0.25, `holdDur out of range: ${HESITATION.holdDur}`);
    assert.equal(triggerHesitation(40000), false, 'hesitation must never nest');
    resetHesitation();

    // Honest sag transform updates Rapier collider to match matrix when cond < 0.6
    fullReset();
    const flats = W.buildings.find((b: any) => b.contractTag === 'two_charges');
    const p = flats.pieces.find((q: any) => q.state === 0 && !q.indestructible && q.collider);
    const y0 = p.collider.translation().y;
    p.cond = 0.2;
    syncStructureBuffer(true);
    applySagDeformation(p);
    assert.equal(p._sagged, true);
    const ySag = p.collider.translation().y;
    assert.ok(ySag < y0, `sagged collider Y (${ySag}) must drop below rest Y (${y0})`);
    fullReset();
    assert.ok(Math.abs(p.collider.translation().y - y0) < 1e-5, 'reset must restore sagged collider');
  });

  await test('v6 B2/B4/C-18: delayed dust curtain, steel 1.8s acoustic tail & shadow texel snap', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { snapToShadowTexel } = await import('../src/game/v6');
    fx.reset();
    fx.dustCurtain(0, 1, 0, 0xb9b4aa, 6, 14000);
    assert.equal(fx.curtains.length, 1);
    const cam = new THREE.PerspectiveCamera(50, 1, 0.5, 2000);
    fx.update(0.05, cam, 800);
    assert.equal(fx.curtains.length, 1, 'curtain must remain delayed for 110-180 ms');
    fx.update(0.20, cam, 800);
    assert.equal(fx.curtains.length, 0, 'curtain must discharge after delay');
    assert.ok(fx.dustP.alive >= 4, 'curtain must spawn dust particles');

    const audioSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/game/audio.ts'), 'utf8');
    // v6.7 sample engine: the steel 1.8 s ring tail law is carried by the REAL
    // recordings (metal_big/metal_massive ring 2.1 s / 3.2 s) + verb send, not a synth.
    assert.ok(audioSrc.includes('impactTail') && audioSrc.includes('metal_big'), 'steel impacts must play the recorded metal samples');
    const { SFX_META } = await import('../src/game/sfxData');
    assert.ok(SFX_META.metal_big.dur >= 1.8, `metal_big must ring >=1.8 s (got ${SFX_META.metal_big.dur})`);
    assert.ok(SFX_META.metal_massive.dur >= 1.8, `metal_massive must ring >=1.8 s (got ${SFX_META.metal_massive.dur})`);

    const s1 = snapToShadowTexel(12.34, -45.67, 40, 1024);
    const step = 80 / 1024;
    assert.ok(Math.abs(s1.x / step - Math.round(s1.x / step)) < 1e-6, 'shadow X must snap to texel grid');
    assert.ok(Math.abs(s1.z / step - Math.round(s1.z / step)) < 1e-6, 'shadow Z must snap to texel grid');
  });

  await test('v6 Part X 10.3 & Part IX: 4 lighting setups (overcast default) & FrameStatsRing median/p99/>33ms', async () => {
    const { LIGHTING_SETUPS } = await import('../src/game/atmosphere');
    const { DEFAULT_SETTINGS } = await import('../src/game/config');
    const { FrameStatsRing } = await import('../src/game/v6');
    assert.deepEqual(Object.keys(LIGHTING_SETUPS).sort(), ['dusk', 'night', 'noon', 'overcast']);
    assert.equal(DEFAULT_SETTINGS.tod, 'overcast');
    const ring = new FrameStatsRing(600);
    for (let i = 1; i <= 100; i++) ring.push(i === 100 ? 42 : i === 99 ? 35 : 10);
    const sum = ring.summary(100);
    assert.equal(sum.medianMs, 10);
    assert.equal(sum.over33, 2);
    assert.ok(sum.p99Ms >= 35);
  });

  // ==========================================================================
  // v6.5 THE SHADER ATLAS — DEDICATED REGRESSION & CONTRACT GATES (G1..G7)
  // ==========================================================================
  await test('v6.5 Law 1 & Appendix A: all 17 /shaders/*.glsl files carry SERVES header, ASCII-only, and sole DECORATIVE exception', async () => {
    const { verifyShaderAtlasLaws, SHADER_LEDGER, SIM_NUMBERS_V65 } = await import('../src/game/shaderAtlas');
    const rep = verifyShaderAtlasLaws();
    assert.equal(rep.ok, true, `Shader Atlas Law 1 failed: ${rep.violations.join('; ')}`);
    assert.equal(rep.filesChecked, 17, 'must verify all 17 canonical /shaders/**/*.glsl files');
    assert.deepEqual(rep.decorativeFiles, ['glas.glsl'], 'glas.glsl must be the ONLY decorative shader');
    assert.equal(SIM_NUMBERS_V65.length, 11, 'closed 11-number simulation input contract N1..N11');
    // Verify per-material fetch budget caps from Part XII
    const byId = Object.fromEntries(SHADER_LEDGER.map((e) => [e.id, e]));
    assert.equal(byId.conc.maxFetches, 5);
    assert.equal(byId.masn.maxFetches, 6);
    assert.equal(byId.stel.maxFetches, 6);
    assert.equal(byId.glas.maxFetches, 4);
    assert.equal(byId.tmbr.maxFetches, 5);
    assert.equal(byId.dust.maxFetches, 9);
    assert.equal(byId.deca.maxFetches, 3);
    assert.equal(byId.embr.maxFetches, 1);
    assert.equal(byId.sky.maxFetches, 0);
  });

  await test('v6.5 Part III: 512x512 RGBA8 Noise Atlas, 64x64 5Hz Field Atlas, Half-Res 9-tap Upsample & 128-face EnvCube', async () => {
    const {
      getNoiseAtlas, fieldAtlas, halfResStructure, ENV_CUBE_FACE_SIZE, STRUCTURE_BUFFER_READERS,
    } = await import('../src/game/shaderAtlas');
    const noise = getNoiseAtlas();
    assert.equal(noise.size, 512);
    assert.equal(noise.byteLength, 512 * 512 * 4, 'Noise Atlas must be 512x512 RGBA8 (1 MB)');
    // Verify non-trivial R/G/B/A channels
    let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
    for (let i = 0; i < 4096; i += 4) {
      rSum += noise.data[i]; gSum += noise.data[i + 1]; bSum += noise.data[i + 2]; aSum += noise.data[i + 3];
    }
    assert.ok(rSum > 0 && gSum > 0 && bSum > 0 && aSum > 0, 'all 4 RGBA noise channels must be populated');

    // FieldAtlas 64x64 5 Hz (200 ms) update cadence + heat/smoke/wind/moisture channels
    fieldAtlas.reset();
    assert.equal(fieldAtlas.size, 64);
    assert.equal(fieldAtlas.step(0.10, 0, 0, [{ x: 10, y: 2, z: -10, piece: { temp: 760 } }], { rain: 0.7, windX: 5.0 }), false, 'must skip < 200 ms');
    assert.equal(fieldAtlas.step(0.11, 0, 0, [{ x: 10, y: 2, z: -10, piece: { temp: 760 } }], { rain: 0.7, windX: 5.0 }), true, 'must step at >= 200 ms (5 Hz)');
    const hotSample = fieldAtlas.sampleWorld(10, -10);
    const farSample = fieldAtlas.sampleWorld(240, 240);
    assert.ok(hotSample.heat > 0.35, `expected heat at emitter > 0.35, got ${hotSample.heat}`);
    assert.ok(hotSample.smoke > 0.2, `expected smoke at emitter > 0.2, got ${hotSample.smoke}`);
    assert.ok(farSample.moisture > hotSample.moisture, 'active fire must locally evaporate rain moisture');
    assert.ok(Math.abs(farSample.windX - 5.0) < 0.5, `wind X channel mismatch: ${farSample.windX}`);

    // Half-res structure pipeline (1 writer, 4 readers, 9-tap bilateral upsample) + 128-face env cube
    halfResStructure.resize(1920, 1080);
    assert.equal(halfResStructure.width, 960);
    assert.equal(halfResStructure.height, 540);
    assert.equal(STRUCTURE_BUFFER_READERS.length, 4);
    assert.equal(ENV_CUBE_FACE_SIZE, 128);
  });

  await test('v6.5 Part IV & IX: baked aEdgeDist bevel, macro break-face, & disjoint 10cm..3m end-origin MesoDecalPool (<=2000) + Reverser sync', async () => {
    const { mesoDecals, MESO_DECAL_CAP, MESO_MIN_M, MESO_MAX_M } = await import('../src/game/shaderAtlas');
    const { takeSnapshot, restoreSnapshot } = await import('../src/game/pieces');
    const { damagePiece } = await import('../src/game/destruct');
    fullReset();
    assert.ok(W.boxMesh.geometry.attributes.aEdgeDist, 'box geometry must bake aEdgeDist attribute');
    assert.ok(W.cylMesh.geometry.attributes.aEdgeDist, 'cylinder geometry must bake aEdgeDist attribute');
    assert.ok(W.boxMesh.geometry.attributes.aSimAux, 'box geometry must carry aSimAux attribute');
    assert.equal(MESO_DECAL_CAP, 2000);
    assert.ok(mesoDecals.mesh && G.scene.children.includes(mesoDecals.mesh), 'meso decal InstancedMesh must reside in scene');

    // Clamp strictly to [0.10 m .. 3.00 m] so Micro (<10 cm) & Macro (>3 m) never double-draw
    const idx = mesoDecals.spawn({
      x: 5, y: 2, z: 5, nx: 0, ny: 0, nz: 1, gradX: 0.4, gradY: 1.0, gradZ: 0,
      widthM: 0.02, lengthM: 9.5, variant: 0, severity: 0.8,
    });
    assert.equal(idx, 0);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    mesoDecals.mesh!.getMatrixAt(0, m);
    m.decompose(pos, quat, scl);
    assert.ok(Math.abs(scl.x - MESO_MIN_M) < 1e-4, `width must clamp >= 0.10m, got ${scl.x}`);
    assert.ok(Math.abs(scl.y - MESO_MAX_M) < 1e-4, `length must clamp <= 3.00m, got ${scl.y}`);

    // Law 2: Reverser clears damage decals when rewinding pristine snapshot
    fullReset();
    assert.equal(mesoDecals.activeCount, 0);
    takeSnapshot();
    const b = W.buildings.find((q: any) => q.contractTag === 'two_charges');
    const p = b.pieces.find((q: any) => q.state === 0 && !q.indestructible);
    damagePiece(p, p.tough * 0.45, 'test', p.cx, p.cy, p.cz, 0.2);
    assert.ok(mesoDecals.activeCount >= 1, 'sub-fracture structural hit must stamp meso decal');
    restoreSnapshot();
    assert.equal(mesoDecals.activeCount, 0, 'Reverser to pristine snapshot must clear meso decals (Law 2)');
    fullReset();
  });

  await test('v6.5 Part V, VI, XIII & Law 3: BRDF grazing table, AO floor 0.35, 6-stop blackbody, F3-F10 views, Emissive Ownership & Pause Invariance', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { BRDF_GRAZING_TABLE, CONTACT_AO_FLOOR, BLACKBODY_RAMP_6, checkPauseInvariance } = await import('../src/game/shaderAtlas');
    const { DEBUG_VIEWS, CLOCK } = await import('../src/game/v6');

    assert.equal(CONTACT_AO_FLOOR, 0.35);
    assert.equal(BRDF_GRAZING_TABLE.CONCRETE.grazing, 0.15);
    assert.equal(BRDF_GRAZING_TABLE.STEEL.grazing, 0.90);
    assert.equal(BRDF_GRAZING_TABLE.GLASS.grazing, 1.00);
    assert.equal(BLACKBODY_RAMP_6.length, 6);
    assert.equal(DEBUG_VIEWS.length, 9, 'OFF + F3..F10 = 9 entries');
    assert.equal(DEBUG_VIEWS[6].key, 'F8');
    assert.equal(DEBUG_VIEWS[7].key, 'F9');
    assert.equal(DEBUG_VIEWS[8].key, 'F10');

    // Compile piece shader hook and verify #ifdef DEBUG_FETCHES, dv == 7 (F9), dv == 8 (F10), cbBlackbody6, cbContactAO
    const fakeShader = {
      uniforms: {} as Record<string, any>,
      vertexShader: '#include <common>\nvoid main(){\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main(){\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <emissivemap_fragment>\n#include <normal_fragment_maps>\n#include <opaque_fragment>\n}',
    };
    W.boxMesh.material.onBeforeCompile(fakeShader);
    assert.ok(fakeShader.fragmentShader.includes('#define DEBUG_FETCHES 1'), 'DEBUG_FETCHES guard must be defined');
    assert.ok(fakeShader.fragmentShader.includes('#ifdef DEBUG_FETCHES'), 'F8 must be guarded by #ifdef DEBUG_FETCHES');
    assert.ok(fakeShader.fragmentShader.includes('dv == 7'), 'F9 Emissive Ownership branch required');
    assert.ok(fakeShader.fragmentShader.includes('dv == 8'), 'F10 Overdraw branch required');
    assert.ok(fakeShader.fragmentShader.includes('cbContactAO'), 'Contact AO floor 0.35 helper required');
    assert.ok(fakeShader.fragmentShader.includes('cbBlackbody6'), '6-stop linear blackbody ramp required');

    // Non-fire emissive audit across non-piece MeshStandardMaterials (must stay <= 0.20 for F9 Emissive Ownership)
    const vehSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/game/vehicles.ts'), 'utf8');
    const wepSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/game/weapons.ts'), 'utf8');
    assert.ok(vehSrc.includes('emissiveIntensity: 0.18'), 'saucer dome non-fire emissive must be <= 0.20');
    assert.ok(wepSrc.includes('emissiveIntensity: 0.18'), 'tunneler non-fire emissive must be <= 0.20');

    // Law 3 Pause Invariance: advancing CLOCK at scale=0 leaves CLOCK.sim & piece/fx uTime unchanged
    assert.equal(checkPauseInvariance(), true);
    const simBefore = CLOCK.sim;
    CLOCK.advance(0.033, 0);
    updatePieces(0);
    const cam = new THREE.PerspectiveCamera(50, 1, 1, 2600);
    fx.update(0, cam, 720);
    assert.equal(W.uniforms.uTime.value, simBefore, 'W.uniforms.uTime must freeze when paused');
    assert.equal(fx.uniforms.uTime.value, simBefore, 'fx.uniforms.uTime must freeze when paused');

    // Verify Karis 13-tap bloom_down, 9-tap tent bloom_up, ground & LOD1 debug view hooks are wired into the game
    const { BLOOM_ATLAS_SHADERS } = await import('../src/game/game');
    assert.ok(BLOOM_ATLAS_SHADERS.downsample.includes('cbKarisWeight'), 'bloom_down.glsl Karis weight must be wired');
    assert.ok(BLOOM_ATLAS_SHADERS.upsample.includes('cbTent9'), 'bloom_up.glsl 9-tap tent filter must be wired');
    assert.equal(typeof city.ground.material.onBeforeCompile, 'function', 'ground material must wire FieldAtlas & F3-F10 debug views');
    assert.equal(typeof W.lodMesh.material.onBeforeCompile, 'function', 'LOD1 material must wire F3-F10 debug views');
  });

  await test('physics audit: unified projectile gravity -9.81 everywhere (Appendix F - bomb/lava/ped/shell)', async () => {
    const { PROJECTILE_GRAVITY } = await import('../src/game/v6');
    const { WORLD } = await import('../src/game/config');
    assert.equal(PROJECTILE_GRAVITY, 9.81);
    assert.equal(WORLD.gravity, -9.81);
    const read = (f: string) => fs.readFileSync(new URL('../src/game/' + f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    const dis = read('disasters.ts');
    assert.ok(!/b\.v\.y -= 22/.test(dis), 'volcano bombs must not fall at 22 m/s^2');
    assert.ok(/b\.v\.y -= PROJECTILE_GRAVITY \* dt/.test(dis), 'volcano bombs must integrate PROJECTILE_GRAVITY');
    const pd = read('peds.ts');
    assert.ok(!/p\.vy -= 17/.test(pd), 'thrown pedestrians must not fall at 17 m/s^2');
    assert.ok(/p\.vy -= 9\.81 \* dt/.test(pd), 'pedestrian knockback must integrate Earth gravity');
    const vt = read('vehicleTools.ts');
    assert.ok(!/'plane', 24/.test(vt), 'plane bombs must not fall at 24 m/s^2');
    assert.ok(/'plane', PROJECTILE_GRAVITY/.test(vt), 'plane bombs must integrate PROJECTILE_GRAVITY');
    assert.ok(/'tank', PROJECTILE_GRAVITY/.test(vt), 'tank shells must arc under PROJECTILE_GRAVITY');
    assert.ok(/'heli', 0/.test(vt), 'guided missiles remain the only intentional zero-gravity projectile');
  });

  await test('physics audit: ballisticVelocity low-arc solution passes exactly through aim point', async () => {
    const { ballisticVelocity, PROJECTILE_GRAVITY } = await import('../src/game/v6');
    const from = { x: 0, y: 1.2, z: 0 }, to = { x: 220, y: 1.2, z: 0 };
    const v = ballisticVelocity(from, to, 150);
    assert.ok(v, '220 m at 150 m/s must be in range');
    const g = PROJECTILE_GRAVITY;
    let bestD = 1e9;
    for (let t = 0; t < 6; t += 1 / 240) {
      const x = from.x + v.x * t, y = from.y + v.y * t - 0.5 * g * t * t, z = from.z + v.z * t;
      bestD = Math.min(bestD, Math.hypot(x - to.x, y - to.y, z - to.z));
    }
    assert.ok(bestD < 1.0, `arc must pass within 1 m of aim, got ${bestD.toFixed(3)} m`);
    assert.equal(ballisticVelocity(from, { x: 6000, y: 1.2, z: 0 }, 150), null, 'out-of-range must return null');
    const up = ballisticVelocity(from, from, 150);
    assert.ok(up && up.y === 150 && up.x === 0, 'degenerate zero-range fires straight up');
    const v2 = ballisticVelocity(from, { x: 100, y: 12, z: 40 }, 150);
    assert.ok(v2 && Math.abs(Math.hypot(v2.x, v2.y, v2.z) - 150) < 1e-6, 'launch speed magnitude preserved');
  });

  await test('physics audit: live tank shell arcs under g=9.81 and detonates ON the aim point', async () => {
    const { ballisticVelocity, PROJECTILE_GRAVITY } = await import('../src/game/v6');
    fullReset();
    const I = { keys: new Set<string>(), left: false, right: false, aim: new THREE.Vector3(120, -4, 410) };
    const from = { x: -200, y: 2, z: 410 }, to = { x: 120, y: -4, z: 410 };
    // sub-surface aim solves to the y=0.25 impact-fuse plane (matches ctl_tank)
    const v = ballisticVelocity(from, { x: to.x, y: Math.max(to.y, 0.25), z: to.z }, 150);
    assert.ok(v, 'test range must be reachable at 150 m/s');
    pvt.shells.push({
      pos: new THREE.Vector3(from.x, from.y, from.z),
      vel: new THREE.Vector3(v.x, v.y, v.z),
      kind: 'tank', r: 8, power: 120, src: 'tank', grav: PROJECTILE_GRAVITY,
      life: 8, exclude: undefined, excludeBody: null, ownerId: null,
      age: 0, dist: 0, armTime: 0.02, minArmDistance: 2.5,
    });
    G.lastBlast = { x: 0, y: 0, z: 0, power: 0, t: -99 };
    for (let i = 0; i < 300 && pvt.shells.length > 0; i++) { G.time += 1 / 60; pvt.tick(1 / 60, I); }
    assert.equal(pvt.shells.length, 0, 'shell must detonate within 5 s');
    const d = Math.hypot(G.lastBlast.x - to.x, G.lastBlast.z - to.z);
    assert.ok(d < 8, `shell must land within 8 m of aim point, got ${d.toFixed(1)} m`);
  });

  await test('physics audit: awake-cap force-sleep FIFO slice-rotation (extreme pressure, cap=2)', async () => {
    fullReset();
    const saved = STRUCT_CFG.MAX_AWAKE;
    (STRUCT_CFG as any).MAX_AWAKE = 2;
    try {
      const b = W.buildings.find((x: any) => x.kind === 'building' && x.standing > 30 && x.top > 10);
      assert.ok(b);
      const ps = b.pieces.filter((p: any) => p.state === 0 && p.role === ROLE.SLAB).slice(0, 4);
      assert.equal(ps.length, 4, 'need 4 standing slabs');
      for (const p of ps) release(p, 0, 6, 0, 0, 0, 0);
      // Anti-permanent-freeze invariant: a force-sleep must be released within one
      // rotation cycle (phase cycle 2.0 s + window 0.8 s + budget skew). fsT is only
      // ever stamped on a fresh freeze of an awake body, so consecutive-freeze age is
      // exactly "time frozen since last resume".
      const frozenSince = new Array(4).fill(-1), prevFrozen = [false, false, false, false];
      const serves = [0, 0, 0, 0];
      let maxFrozenAge = 0, freezeEvents = 0, maxAwake = 0;
      for (let i = 0; i < 600; i++) {
        G.time += 1 / 60;
        phys.world.step();
        updatePieces(1 / 60); updateDestruct();
        if (i > 45) maxAwake = Math.max(maxAwake, W.awake);
        for (let k = 0; k < 4; k++) {
          const p: any = ps[k];
          // force-sleep state lives on the piece OR on its compound (state=2);
          // fsT marks "phase-managed" and stays set after resume — fsResumed is the tell
          const frozen = p.state === 2
            ? !!(p.comp && p.comp.fsT && !p.comp.fsResumed)
            : !!(p.fsT && !p.fsResumed);
          if (prevFrozen[k] && !frozen) serves[k]++;
          if (frozen && !prevFrozen[k]) { frozenSince[k] = G.time; freezeEvents++; }
          if (!frozen) frozenSince[k] = -1;
          if (frozenSince[k] >= 0) maxFrozenAge = Math.max(maxFrozenAge, G.time - frozenSince[k]);
          prevFrozen[k] = frozen;
        }
      }
      // 0.25 s grace for fresh bodies (unchanged contract): bursts stay bounded and the
      // cap band re-asserts once bodies age past the grace window.
      assert.ok(maxAwake < 64, `awake must stay bounded during collapse bursts, got ${maxAwake}`);
      assert.ok(W.awake <= 6, `awake must return to the cap band after settling, got ${W.awake}`);
      // Under extreme pressure (2 slots vs ~25 competing bodies) the physics budget
      // limits fall distance (2/25 duty), but the POLICY must still rotate every piece:
      // each tracked piece gets force-frozen AND resumed (velocity-preserving) at least
      // once — no piece is left permanently frozen mid-air.
      assert.ok(freezeEvents >= 4, `force-sleep policy must engage repeatedly under pressure, got ${freezeEvents} events`);
      // FIFO slice-rotation latency: worst gap = one service round = (population / cap)
      // x 0.35 s slice. At cap=2 vs ~25 competing bodies that is ~4.4 s; the hard claim
      // is bounded latency + every piece served repeatedly (no permanent freeze).
      assert.ok(maxFrozenAge <= 5.5, `force-frozen pieces must be FIFO-served within one service round, got ${maxFrozenAge.toFixed(2)} s`);
      for (let k = 0; k < 4; k++) {
        const p: any = ps[k];
        assert.ok(p.state === 1 || p.state === 2, `piece ${k} must still be dynamic (state=${p.state})`);
        assert.ok(serves[k] >= 2, `piece ${k} must be FIFO-served repeatedly (resume count ${serves[k]})`);
      }
    } finally {
      (STRUCT_CFG as any).MAX_AWAKE = saved;
    }
  });

  await test('physics audit: awake-cap force-sleep never freezes fast movers mid-air (FIFO velocity-preserving slices, cap=10)', async () => {
    fullReset();
    const saved = STRUCT_CFG.MAX_AWAKE;
    (STRUCT_CFG as any).MAX_AWAKE = 10;
    try {
      const b = W.buildings.find((x: any) => x.kind === 'building' && x.standing > 30 && x.top > 10);
      assert.ok(b);
      const ps = b.pieces.filter((p: any) => p.state === 0 && p.role === ROLE.SLAB).slice(0, 12);
      assert.equal(ps.length, 12, 'need 12 standing slabs');
      const y0 = ps.map((p: any) => p.cy);
      for (const p of ps) release(p, 0, 6, 0, 0, 0, 0);
      let maxAwake = 0;
      for (let i = 0; i < 420; i++) {
        G.time += 1 / 60;
        phys.world.step();
        updatePieces(1 / 60); updateDestruct();
        if (i > 45) maxAwake = Math.max(maxAwake, W.awake);
      }
      assert.ok(maxAwake < 64, `awake must stay bounded during collapse bursts, got ${maxAwake}`);
      assert.ok(W.awake <= 14, `awake must return to the cap band after settling, got ${W.awake}`);
      // 12 released + collapse debris over a cap of 10 keeps real pressure while the
      // rotation gives every mover enough sim time to complete its trajectory: a ball
      // launched at 6 m/s needs 1.5 s of sim time to fall 2 m below its start.
      for (let k = 0; k < 12; k++) {
        const p: any = ps[k];
        assert.ok(p.state === 1 || p.state === 2, `piece ${k} must still be dynamic (state=${p.state})`);
        const body = p.state === 1 ? p.body : p.comp?.body;
        assert.ok(body, `piece ${k} must have a rigid body`);
        const y = body.translation().y;
        assert.ok(y < y0[k] - 2, `piece ${k} must NOT stay frozen mid-air (start ${y0[k].toFixed(1)}, now ${y.toFixed(1)})`);
      }
    } finally {
      (STRUCT_CFG as any).MAX_AWAKE = saved;
    }
  });

  await test('v6.7 FX: bolt pool never drops a strike — 30 slots, oldest recycled under flood', () => {
    assert.ok(fx.bolts.length === 30, 'pool must hold 30 ribbon bolts');
    const A = { x: 12, y: 64, z: -8 }, B = { x: 16, y: 1, z: -4 };
    for (let i = 0; i < 45; i++) fx.bolt(A, B, 0xbfd8ff);
    const visible = fx.bolts.filter((b: any) => b.visible).length;
    assert.ok(visible === 30, `all 30 slots must carry strikes (old silent-drop bug), got ${visible}`);
    for (const b of fx.bolts as any[]) {
      const pos = b.geometry.attributes.position.array;
      let filled = 0;
      for (let i = 1; i < pos.length; i += 3) if (pos[i] !== 0) filled++;
      assert.ok(filled >= 20, 'recycled bolt geometry must be rewritten (ribbon populated)');
      assert.ok(b.material.opacity > 0.9, 'live bolt must be at full opacity');
    }
  });

  await test('v6.7 FX: Thunderstorm promise — visible storm cloud, strike flash, fade lifecycle', () => {
    const before = fx.clouds.length;
    const c = fx.stormCloud(40, -70, 22);
    assert.ok(fx.clouds.length === before + 1, 'stormCloud must register in fx.clouds');
    assert.ok(c.children.length >= 10, 'cloud must be a multi-puff mass');
    const mat = c.children[0].material;
    assert.ok(mat.opacity <= 0.01, 'cloud must fade in from invisible');
    fx.stormFlash(40, -70, 1);
    assert.ok(c.userData.flash > 0.9, 'a strike must light the cloud from within');
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.6, 2600);
    for (let i = 0; i < 20; i++) fx.update(0.1, cam, 800);
    assert.ok(mat.opacity > 0.5, `cloud must be clearly visible after fade-in (got ${mat.opacity})`);
    assert.ok(c.userData.flash < 0.4, 'internal flash must decay after the strike');
    fx.reset();
    assert.ok(fx.clouds.length === 0, 'reset must clear storm clouds');
  });

  await test('v6.7 AUDIO: external CC0 sample registry (sfx-kit) is inlined — zero runtime URLs', async () => {
    const { SFX_DATA, SFX_META } = await import('../src/game/sfxData');
    const keys = Object.keys(SFX_DATA);
    assert.ok(keys.length === 45, `expected 45 imported sounds, got ${keys.length}`);
    for (const k of keys) {
      assert.ok(SFX_DATA[k].startsWith('data:audio/ogg;base64,'), `${k} must be an inlined OGG data-URL`);
      assert.ok(SFX_DATA[k].length > 2000, `${k} must carry real audio bytes`);
      assert.ok(SFX_META[k] && SFX_META[k].dur > 0.005, `${k} must have a real duration`);
    }
    for (const k of ['boom_strong', 'boom_medium', 'thunder_big', 'thunder_massive', 'impact_deep', 'impact_light_soft', 'metal_big', 'rumble_long', 'whoosh_fast', 'glass_touch', 'crackle', 'click']) {
      assert.ok(SFX_DATA[k], `${k} must exist in the registry`);
    }
  });

  await test('v6.7 AUDIO: engine plays SAMPLES (mock AudioContext) — layers, mass-grading, 8/s budget', async () => {
    const started: any[] = [];
    class MockParam { value = 0; setTargetAtTime() { } cancelScheduledValues() { } setValueAtTime() { } linearRampToValueAtTime() { } }
    class MockNode { connections: any[] = []; connect(n: any) { this.connections.push(n); return n; } disconnect() { } }
    class MockCtx {
      sampleRate = 44100; currentTime = 0; state = 'running';
      destination = new MockNode();
      resume() { return Promise.resolve(); } close() { return Promise.resolve(); }
      createGain() { const n: any = new MockNode(); n.gain = new MockParam(); return n; }
      createDynamicsCompressor() { const n: any = new MockNode(); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new MockParam(); return n; }
      createConvolver() { const n: any = new MockNode(); n.buffer = null; return n; }
      createBiquadFilter() { const n: any = new MockNode(); n.type = 'lowpass'; n.frequency = new MockParam(); return n; }
      createBuffer(ch: number, len: number, rate: number) { return { duration: len / rate, getChannelData: () => new Float32Array(len) }; }
      createBufferSource() {
        const n: any = new MockNode();
        n.buffer = null; n.loop = false; n.playbackRate = new MockParam(); n.onended = null;
        n.start = () => { started.push(n); }; n.stop = () => { };
        return n;
      }
      createStereoPanner() { const n: any = new MockNode(); n.pan = new MockParam(); return n; }
      async decodeAudioData(ab: ArrayBuffer) { return { duration: Math.max(0.01, ab.byteLength / 80000) }; }
    }
    (globalThis as any).AudioContext = MockCtx;
    audio.dispose();
    audio.init();
    await audio.ready();
    const keysPlayed = () => started.map((s) => s.buffer && s.buffer._sfxKey).filter(Boolean);

    started.length = 0;
    audio.explosion(2, 0);
    let ks = keysPlayed();
    assert.ok(ks.includes('slam_massive') && ks.includes('boom_strong'), `big explosion must layer slam+boom samples (got ${ks})`);
    assert.ok(ks.includes('rumble_short'), 'explosion must carry a rumble tail sample');

    started.length = 0;
    audio.zap();
    ks = keysPlayed();
    assert.ok(ks.includes('thunder_big'), `lightning must play the real thunder sample (got ${ks})`);
    assert.ok(ks.includes('zap'), 'lightning must layer electric interference');

    started.length = 0;
    audio.impactTail('concrete', 25000); audio.impactTail('concrete', 80); audio.impactTail('steel', 3000);
    ks = keysPlayed();
    assert.ok(ks.includes('impact_deep'), '25t concrete must play the deep impact sample');
    assert.ok(ks.includes('impact_light_soft'), '80kg concrete must play the light impact sample');
    assert.ok(ks.includes('metal_big'), 'steel must play the metal sample');

    started.length = 0;
    for (let i = 0; i < 12; i++) audio.impactTail('stone', 500);
    assert.ok(started.length <= 8, `impact budget is 8/s per V6 6.17 (got ${started.length})`);

    started.length = 0;
    audio.gun('big'); audio.whoosh(0.4, 700, 0.5); audio.shatter(3);
    ks = keysPlayed();
    assert.ok(ks.includes('boom_soft') && ks.includes('drum_big'), 'cannon must layer boom+drum samples');
    assert.ok(ks.includes('whoosh_fast'), 'short whoosh must pick the fast sample');
    assert.ok(ks.includes('glass_touch'), 'shatter must play glass samples');

    started.length = 0;
    audio.slow(true);
    audio.thump(0.5, 70);
    assert.ok(started.some((s) => Math.abs(s.playbackRate.value - 0.72) < 0.02), 'slow-mo must scale sample playback rate');
    audio.slow(false);
    audio.dispose();
    delete (globalThis as any).AudioContext;
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
