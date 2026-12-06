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
import { W, queryStanding, updatePieces, resetPieces, release } from '../src/game/pieces';
import { initDestruct, updateDestruct, resetDestruct, damagePiece, dynamicInRadius } from '../src/game/destruct';
import { weapons } from '../src/game/weapons';
import { disasters } from '../src/game/disasters';
import { vehicles } from '../src/game/vehicles';
import { pvt } from '../src/game/vehicleTools';
import { peds } from '../src/game/peds';
import { feed, wireFeed } from '../src/game/feed';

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

  await test('city.crater() skips water/quay and keeps finite normals on land', () => {
    const pos = city.ground.geometry.attributes.position.array;
    const before = Float32Array.from(pos);
    city.crater(160, -260, 20, 4); // deep in harbour water
    assert.deepEqual(pos, before, 'crater inside harbour water should not deform ground');
    city.crater(-150, -150, 14, 3); // downtown land
    let changed = 0;
    for (let i = 1; i < pos.length; i += 3) if (pos[i] !== before[i]) changed++;
    assert.ok(changed > 0, 'crater on land should deform ground vertices');
    const nrm = city.ground.geometry.attributes.normal.array;
    for (let i = 0; i < nrm.length; i++) assert.ok(Number.isFinite(nrm[i]), `non-finite normal at index ${i}`);
    city.resetGround();
  });

  await test('pieces shader patch guards USE_INSTANCING and spatial grid clamps extreme/NaN queries', () => {
    const mat = W.boxMesh.material;
    assert.equal(typeof mat.customProgramCacheKey, 'function');
    assert.ok(mat.customProgramCacheKey().length > 0);
    const shader = {
      vertexShader: '#include <common>\n#include <begin_vertex>\n',
      fragmentShader: '#include <common>\n#include <color_fragment>\n',
    };
    mat.onBeforeCompile(shader);
    assert.ok(shader.vertexShader.includes('#ifdef USE_INSTANCING'), 'vertex patch must guard USE_INSTANCING');
    assert.ok(shader.fragmentShader.includes('varying float vSt;'), 'fragment patch must declare vSt varying');
    assert.ok(shader.fragmentShader.includes('float rows ='), 'fragment patch must compute multi-storey window rows');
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
    // Steel takes two hits (damage capped at 0.5 per hit)
    damagePiece(anchor, anchor.tough * 2, 'test', anchor.cx, anchor.cy, anchor.cz, 0.2);
    damagePiece(anchor, anchor.tough * 2, 'test', anchor.cx, anchor.cy, anchor.cz, 0.2);
    stepFrames(30);
    assert.ok(frame.standing < frame.pieces.length - 1, 'breaking an anchor leg should drop dependent pieces');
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

  console.log(`\nALL ${passed} TESTS PASSED`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
