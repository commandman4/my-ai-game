// @ts-nocheck
import assert from 'node:assert/strict';
globalThis.window = globalThis; globalThis.localStorage = { getItem(){return null}, setItem(){} };
globalThis.document = { getElementById(){return null} };
import * as THREE from 'three';
import { G, initPhysics, phys } from '../src/game/core';
import { fx } from '../src/game/fx';
import { buildCity, city } from '../src/game/city';
import { W, updatePieces, resetPieces } from '../src/game/pieces';
import { initDestruct, updateDestruct, resetDestruct, boom } from '../src/game/destruct';
import { weapons } from '../src/game/weapons';
import { disasters } from '../src/game/disasters';
import { vehicles } from '../src/game/vehicles';
import { pvt } from '../src/game/vehicleTools';
import { peds } from '../src/game/peds';

const ITERS = Math.max(1, Number(process.argv[2] || 100));

(async () => {
  await initPhysics();
  G.scene = new THREE.Scene(); G.settings = {}; G.budget = 1300; G.time = 0; G.timeScale = 1;
  G.cam = { setChase(){}, chase:{pos:new THREE.Vector3(),look:new THREE.Vector3(),fov:50}, yaw:0, pull(){} }; G.focus = new THREE.Vector3();
  const cam = new THREE.PerspectiveCamera();
  fx.init(G.scene); fx.hooks.crater = city.crater;
  buildCity(G.scene); initDestruct(); weapons.init(G.scene); disasters.init(G.scene); vehicles.init(G.scene); vehicles.initTraffic(); peds.init(G.scene);

  const snap = () => ({
    bodies: phys.world.bodies.len(),
    colliders: phys.world.colliders.len(),
    scene: G.scene.children.length,
    heap: +(process.memoryUsage().heapUsed / 1048576).toFixed(1),
    c2p: phys.colliderToPiece.size,
    c2v: phys.colliderToVehicle.size,
    dyn: W.dynCount,
    awake: W.awake,
  });
  const step = (n: number) => {
    for (let i = 0; i < n; i++) {
      G.time += 1 / 60;
      weapons.update(1 / 60); disasters.update(1 / 60); vehicles.update(1 / 60);
      phys.world.step();
      updatePieces(1 / 60); updateDestruct();
      fx.update(1 / 60, cam, 800);
    }
  };
  const reset = () => {
    pvt.exit(false, false); pvt.reset();
    vehicles.clearAll(); weapons.reset(); disasters.reset();
    resetPieces(); resetDestruct(); fx.reset(); city.resetGround();
    vehicles.initTraffic(); peds.reset();
  };

  reset();
  const base = snap();
  console.log('baseline', JSON.stringify(base));
  assert.equal(base.dyn, 0, 'baseline dynCount should be 0');
  assert.equal(base.awake, 0, 'baseline awake should be 0');

  let tmax = 0, tsum = 0;
  for (let i = 0; i < ITERS; i++) {
    boom(-150, 3, -150, 40, 500, { src: 't' });
    boom(-250, 1, -250, 13, 95, { src: 't' });
    disasters.start('quake', { point: new THREE.Vector3() }, 1);
    if (i % 10 === 0) disasters.start('volcano', { point: new THREE.Vector3(120, 0, -100) }, 1);
    weapons.fire('tnt', { point: new THREE.Vector3(-100, 0, -100), normal: new THREE.Vector3(0, 1, 0) }, 1);
    vehicles.spawn('tank', -60, -60, {});
    weapons.fire('blade', { point: new THREE.Vector3(-210, 20, -150), normal: new THREE.Vector3(0, 1, 0) }, 1);
    step(90);
    const t0 = performance.now();
    reset();
    const t = performance.now() - t0;
    tmax = Math.max(tmax, t); tsum += t;
    const cur = snap();
    assert.equal(cur.bodies, base.bodies, `reset ${i + 1}: body count leaked (${cur.bodies} vs ${base.bodies})`);
    assert.equal(cur.colliders, base.colliders, `reset ${i + 1}: collider count leaked (${cur.colliders} vs ${base.colliders})`);
    assert.equal(cur.scene, base.scene, `reset ${i + 1}: scene children leaked (${cur.scene} vs ${base.scene})`);
    assert.equal(cur.c2p, base.c2p, `reset ${i + 1}: colliderToPiece leaked (${cur.c2p} vs ${base.c2p})`);
    assert.equal(cur.c2v, base.c2v, `reset ${i + 1}: colliderToVehicle leaked (${cur.c2v} vs ${base.c2v})`);
    assert.equal(cur.dyn, 0, `reset ${i + 1}: dynCount not zero`);
    assert.equal(cur.awake, 0, `reset ${i + 1}: awake not zero`);
    if (i % 25 === 24) console.log('reset', i + 1, JSON.stringify(cur));
  }

  step(60);
  const fin = snap();
  console.log('final   ', JSON.stringify(fin), 'reset ms avg', (tsum / ITERS).toFixed(1), 'max', tmax.toFixed(1));
  assert.equal(fin.bodies, base.bodies, 'post-idle bodies mismatch');
  assert.equal(fin.colliders, base.colliders, 'post-idle colliders mismatch');
  assert.equal(fin.scene, base.scene, 'post-idle scene children mismatch');
  console.log(`PASS resets (${ITERS} iterations)`);
  process.exit(0);
})().catch((err) => {
  console.error('FAIL resets:', err);
  process.exit(1);
});
