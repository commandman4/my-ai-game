// @ts-nocheck
globalThis.window = globalThis; globalThis.localStorage = { getItem(){return null}, setItem(){} };
globalThis.document = { getElementById(){return null} };
import * as THREE from 'three';
import { G, initPhysics, phys, raycast } from '../src/game/core';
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
  G.scene = new THREE.Scene(); G.settings = {}; G.budget = 1800; G.time = 0; G.timeScale=1;
  G.cam = { setChase(){}, chase:{pos:new THREE.Vector3(),look:new THREE.Vector3(),fov:50}, yaw:0, pull(){} };
  G.focus = new THREE.Vector3(0,0,0);
  fx.init(G.scene); fx.hooks.crater = city.crater;
  buildCity(G.scene); initDestruct(); weapons.init(G.scene); disasters.init(G.scene); vehicles.init(G.scene); vehicles.initTraffic(); peds.init(G.scene);
  console.log('vehicles', vehicles.list.length, 'peds', peds.list.length);
  const I = { keys: new Set(), left:false, right:false, aim: new THREE.Vector3(-150,0,-100) };
  const stepN = (secs, label) => {
    let worst=0,sum=0,n=0,maxDyn=0;
    for (let i=0;i<secs*60;i++){ const dt=1/60; G.time+=dt; G.real+=dt;
      pvt.tick(dt, I); weapons.update(dt); disasters.update(dt); vehicles.update(dt); peds.update(dt);
      const s=performance.now(); phys.world.step(); const e=performance.now()-s; worst=Math.max(worst,e); sum+=e; n++;
      updatePieces(dt); updateDestruct(); fx.update(dt, new THREE.PerspectiveCamera(), 800); maxDyn=Math.max(maxDyn,W.dynCount); }
    console.log(label.padEnd(12), 'step avg', (sum/n).toFixed(2), 'worst', worst.toFixed(1), 'dyn', W.dynCount, 'max', maxDyn, 'awake', W.awake, 'bodies', phys.world.bodies.len());
  };
  const hit = (x,z)=>({ point:new THREE.Vector3(x,0,z), normal:new THREE.Vector3(0,1,0), piece:null, vehicle:null });
  const tryit = (name, fn, secs=4) => { try { fn(); stepN(secs, name); } catch(e) { console.log('FAIL', name, e.stack.split('\n').slice(0,4).join(' | ')); } };
  tryit('tnt', ()=>{ weapons.fire('tnt', hit(-150,-60), 1); weapons.fire('c4', hit(-140,-60), 1); weapons.detonateAll(); },3);
  tryit('mine', ()=>weapons.fire('mine', hit(-100,-50),1),2);
  tryit('rocket', ()=>weapons.fire('rocket', hit(-120,-120),1),4);
  tryit('missile', ()=>weapons.fire('missile', hit(-200,-200),1),4);
  tryit('meteor', ()=>weapons.fire('meteor', hit(-100,-200),1),6);
  tryit('emp', ()=>weapons.fire('emp', hit(-150,-100),1),1);
  tryit('blade', ()=>weapons.fire('blade', {...hit(-210,-150), point:new THREE.Vector3(-210,20,-150)},1),4);
  tryit('tesla', ()=>weapons.fire('tesla', hit(-100,-100),1),2);
  tryit('blackhole', ()=>weapons.fire('blackhole', hit(60,60),1),10);
  tryit('laser', ()=>{ weapons.fire('laser', hit(200,100),1); },2); weapons.laserEnd();
  tryit('nuke', ()=>weapons.fire('nuke', hit(120,150),1),8);
  tryit('quake', ()=>disasters.start('quake', hit(0,0),1),10);
  tryit('tornado', ()=>disasters.start('tornado', hit(-200,200),1),10);
  tryit('volcano', ()=>disasters.start('volcano', hit(150,-100),1),10);
  tryit('storm', ()=>disasters.start('storm', hit(-100,100),1),8);
  tryit('tsunami', ()=>disasters.start('tsunami', hit(0,0),1),20);
  for (const k of ['tank','car','heli','plane','saucer','gunship']) {
    tryit('veh-'+k, ()=>{ const v = k==='car'? vehicles.list.find(q=>q.kind==='car'&&q.state==='active') : vehicles.spawn(k, -50, -50, {}); pvt.enter(v); I.left=true; I.keys.add('KeyW'); I.keys.add('Space'); I.right=true; },4);
    pvt.exit(true); I.keys.clear(); I.left=false; I.right=false;
  }
  stepN(3,'after');
  const b0 = phys.world.bodies.len();
  pvt.exit(false,false); pvt.reset(); vehicles.clearAll(); weapons.reset(); disasters.reset(); resetPieces(); resetDestruct(); fx.reset(); city.resetGround(); vehicles.initTraffic(); peds.reset();
  console.log('reset: bodies', b0, '->', phys.world.bodies.len(), 'colliders', phys.world.colliders.len(), 'dyn', W.dynCount);
  stepN(2,'post-reset');
  process.exit(0);
})();
