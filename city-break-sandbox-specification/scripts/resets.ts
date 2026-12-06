// @ts-nocheck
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
(async () => {
  await initPhysics();
  G.scene = new THREE.Scene(); G.settings = {}; G.budget = 1300; G.time = 0; G.timeScale=1;
  G.cam = { setChase(){}, chase:{pos:new THREE.Vector3(),look:new THREE.Vector3(),fov:50}, yaw:0, pull(){} }; G.focus = new THREE.Vector3();
  fx.init(G.scene); fx.hooks.crater = city.crater;
  buildCity(G.scene); initDestruct(); weapons.init(G.scene); disasters.init(G.scene); vehicles.init(G.scene); vehicles.initTraffic(); peds.init(G.scene);
  const snap = () => ({ bodies: phys.world.bodies.len(), colliders: phys.world.colliders.len(), scene: G.scene.children.length, heap: +(process.memoryUsage().heapUsed/1048576).toFixed(1), c2p: phys.colliderToPiece.size, c2v: phys.colliderToVehicle.size });
  const step = (n)=>{ for(let i=0;i<n;i++){ G.time+=1/60; weapons.update(1/60); disasters.update(1/60); vehicles.update(1/60); phys.world.step(); updatePieces(1/60); updateDestruct(); fx.update(1/60,new THREE.PerspectiveCamera(),800);} };
  const reset = () => { pvt.exit(false,false); pvt.reset(); vehicles.clearAll(); weapons.reset(); disasters.reset(); resetPieces(); resetDestruct(); fx.reset(); city.resetGround(); vehicles.initTraffic(); peds.reset(); };
  reset(); const base = snap(); console.log('baseline', JSON.stringify(base));
  let tmax=0, tsum=0;
  for (let i=0;i<100;i++) {
    boom(-150,3,-150,40,500,{src:'t'}); boom(-250,1,-250,13,95,{src:'t'}); disasters.start('quake',{point:new THREE.Vector3()},1); weapons.fire('tnt',{point:new THREE.Vector3(-100,0,-100),normal:new THREE.Vector3(0,1,0)},1);
    vehicles.spawn('tank',-60,-60,{}); weapons.fire('blade',{point:new THREE.Vector3(-210,20,-150),normal:new THREE.Vector3(0,1,0)},1);
    step(90);
    const t0=performance.now(); reset(); const t=performance.now()-t0; tmax=Math.max(tmax,t); tsum+=t;
    if (i%25===24) console.log('reset', i+1, JSON.stringify(snap()));
  }
  step(60);
  console.log('final   ', JSON.stringify(snap()), 'reset ms avg', (tsum/100).toFixed(1), 'max', tmax.toFixed(1));
  console.log('geometries leaked? scene children', G.scene.children.length);
  process.exit(0);
})();
