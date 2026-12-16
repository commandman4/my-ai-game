// @ts-nocheck
import assert from 'node:assert/strict';
globalThis.window = globalThis; globalThis.localStorage = { getItem(){return null}, setItem(){} };
globalThis.document = { getElementById(){return null} };
import * as THREE from 'three';
import { G, initPhysics, phys } from '../src/game/core';
import { fx } from '../src/game/fx';
import { buildCity, city } from '../src/game/city';
import { W, updatePieces, resetPieces } from '../src/game/pieces';
import { initDestruct, updateDestruct, updateThermal, resetDestruct } from '../src/game/destruct';
import { weapons } from '../src/game/weapons';
import { disasters } from '../src/game/disasters';
import { vehicles } from '../src/game/vehicles';
import { pvt } from '../src/game/vehicleTools';
import { peds } from '../src/game/peds';

(async () => {
  await initPhysics();
  G.scene = new THREE.Scene(); G.settings = {}; G.budget = 1800; G.time = 0; G.real = 0; G.timeScale = 1;
  G.cam = { setChase(){}, chase:{pos:new THREE.Vector3(),look:new THREE.Vector3(),fov:50}, yaw:0, pull(){} };
  G.focus = new THREE.Vector3(0, 0, 0);
  const cam = new THREE.PerspectiveCamera();
  fx.init(G.scene); fx.hooks.crater = city.crater;
  buildCity(G.scene); initDestruct(); weapons.init(G.scene); disasters.init(G.scene); vehicles.init(G.scene); vehicles.initTraffic(); peds.init(G.scene);
  console.log('vehicles', vehicles.list.length, 'peds', peds.list.length);
  const base = {
    bodies: phys.world.bodies.len(),
    colliders: phys.world.colliders.len(),
    scene: G.scene.children.length,
    c2p: phys.colliderToPiece.size,
    c2v: phys.colliderToVehicle.size,
  };

  const I = { keys: new Set<string>(), left: false, right: false, aim: new THREE.Vector3(-150, 0, -100) };
  const stepN = (secs: number, label: string) => {
    let worst = 0, sum = 0, n = 0, maxDyn = 0;
    for (let i = 0; i < secs * 60; i++) {
      const dt = 1 / 60; G.time += dt; G.real += dt;
      pvt.tick(dt, I); weapons.update(dt); disasters.update(dt); vehicles.update(dt); peds.update(dt);
      const s = performance.now(); phys.world.step(); const e = performance.now() - s;
      worst = Math.max(worst, e); sum += e; n++;
      updatePieces(dt); updateDestruct(); updateThermal(dt); fx.update(dt, cam, 800);
      maxDyn = Math.max(maxDyn, W.dynCount);
    }
    console.log(label.padEnd(12), 'step avg', (sum / n).toFixed(2), 'worst', worst.toFixed(1), 'dyn', W.dynCount, 'max', maxDyn, 'awake', W.awake, 'bodies', phys.world.bodies.len());
  };

  const failures: string[] = [];
  const hit = (x: number, z: number) => ({ point: new THREE.Vector3(x, 0, z), normal: new THREE.Vector3(0, 1, 0), piece: null, vehicle: null });
  const tryit = (name: string, fn: () => void, secs = 4) => {
    try {
      fn();
      stepN(secs, name);
    } catch (e: any) {
      const msg = `${name}: ${e?.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e}`;
      console.error('FAIL', msg);
      failures.push(msg);
    }
  };

  tryit('hammer', () => weapons.fire('hammer', { ...hit(30, -28), point: new THREE.Vector3(30, 1.5, -28) }, 1), 2);
  tryit('shaped', () => weapons.fire('shaped', { ...hit(69, -29), point: new THREE.Vector3(69, 1.5, -29) }, 1), 2);
  tryit('incendiary', () => weapons.fire('incendiary', { ...hit(48, -68), point: new THREE.Vector3(48, 1.5, -68) }, 1), 2);
  tryit('extinguisher', () => weapons.fire('extinguisher', { ...hit(48, -68), point: new THREE.Vector3(48, 1.5, -68) }, 1), 1);
  tryit('reverser', () => weapons.fire('reverser', hit(48, -68), 1), 1);
  tryit('crane', () => weapons.fire('crane', hit(-130, -80), 1), 3);
  tryit('tunneler', () => weapons.fire('tunneler', hit(-160, -90), 1), 3);
  tryit('levitator', () => weapons.fire('levitator', hit(-110, -70), 1), 5);
  tryit('tnt', () => { weapons.fire('tnt', hit(-150, -60), 1); weapons.fire('c4', hit(-140, -60), 1); weapons.detonateAll(); }, 3);
  tryit('mine', () => weapons.fire('mine', hit(-100, -50), 1), 2);
  tryit('rocket', () => weapons.fire('rocket', hit(-120, -120), 1), 4);
  tryit('missile', () => weapons.fire('missile', hit(-200, -200), 1), 4);
  tryit('meteor', () => weapons.fire('meteor', hit(-100, -200), 1), 6);
  tryit('emp', () => weapons.fire('emp', hit(-150, -100), 1), 1);
  tryit('blade', () => weapons.fire('blade', { ...hit(-210, -150), point: new THREE.Vector3(-210, 20, -150) }, 1), 4);
  tryit('tesla', () => weapons.fire('tesla', hit(-100, -100), 1), 2);
  tryit('blackhole', () => weapons.fire('blackhole', hit(60, 60), 1), 10);
  tryit('laser', () => { weapons.fire('laser', hit(200, 100), 1); }, 2); weapons.laserEnd();
  tryit('nuke', () => weapons.fire('nuke', hit(120, 150), 1), 8);
  tryit('quake', () => disasters.start('quake', hit(0, 0), 1), 10);
  tryit('tornado', () => disasters.start('tornado', hit(-200, 200), 1), 10);
  tryit('volcano', () => disasters.start('volcano', hit(150, -100), 1), 10);
  tryit('storm', () => disasters.start('storm', hit(-100, 100), 1), 8);
  tryit('tsunami', () => disasters.start('tsunami', hit(0, 0), 1), 20);
  for (const k of ['tank', 'car', 'heli', 'plane', 'saucer', 'gunship']) {
    tryit('veh-' + k, () => {
      const v = k === 'car' ? (vehicles.list.find((q) => q.kind === 'car' && q.state === 'active') || vehicles.spawn('car', -50, -50, {})) : vehicles.spawn(k, -50, -50, {});
      pvt.enter(v); I.left = true; I.keys.add('KeyW'); I.keys.add('Space'); I.right = true;
    }, 4);
    pvt.exit(true); I.keys.clear(); I.left = false; I.right = false;
  }

  stepN(3, 'after');
  const b0 = phys.world.bodies.len();
  pvt.exit(false, false); pvt.reset();
  vehicles.clearAll(); weapons.reset(); disasters.reset();
  resetPieces(); resetDestruct(); fx.reset(); city.resetGround();
  vehicles.initTraffic(); peds.reset();

  const after = {
    bodies: phys.world.bodies.len(),
    colliders: phys.world.colliders.len(),
    scene: G.scene.children.length,
    c2p: phys.colliderToPiece.size,
    c2v: phys.colliderToVehicle.size,
  };
  console.log('reset: bodies', b0, '->', after.bodies, 'colliders', after.colliders, 'dyn', W.dynCount, 'scene', after.scene);
  assert.equal(failures.length, 0, `Tool/disaster/vehicle failures:\n${failures.join('\n')}`);
  assert.equal(after.bodies, base.bodies, `body leak after reset (${after.bodies} vs ${base.bodies})`);
  assert.equal(after.colliders, base.colliders, `collider leak after reset (${after.colliders} vs ${base.colliders})`);
  assert.equal(after.scene, base.scene, `scene children leak after reset (${after.scene} vs ${base.scene})`);
  assert.equal(after.c2p, base.c2p, `colliderToPiece leak (${after.c2p} vs ${base.c2p})`);
  assert.equal(after.c2v, base.c2v, `colliderToVehicle leak (${after.c2v} vs ${base.c2v})`);
  assert.equal(W.dynCount, 0, 'dynCount should be 0 after reset');
  assert.equal(W.awake, 0, 'awake should be 0 after reset');

  stepN(2, 'post-reset');
  console.log('PASS sim2 (all weapons, disasters, vehicles + clean reset)');
  process.exit(0);
})().catch((err) => {
  console.error('FAIL sim2:', err);
  process.exit(1);
});
