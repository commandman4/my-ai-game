// @ts-nocheck
globalThis.window = globalThis; globalThis.localStorage = { getItem(){return null}, setItem(){} };
import * as THREE from 'three';
import { G, initPhysics, phys } from '../src/game/core';
import { fx } from '../src/game/fx';
import { buildCity } from '../src/game/city';
const time = (label)=>{ let sum=0,w=0; for(let i=0;i<180;i++){const s=performance.now(); phys.world.step(); const e=performance.now()-s; if(i>=30){sum+=e; w=Math.max(w,e);}} console.log(label,'avg',(sum/150).toFixed(3),'worst',w.toFixed(2)); };
(async()=>{
  await initPhysics(); G.scene=new THREE.Scene(); G.settings={}; fx.init(G.scene);
  time('empty world');
  buildCity(G.scene);
  time('city static');
  const R = phys.R;
  // test: one dynamic body asleep
  const b = phys.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,30,0)); phys.world.createCollider(R.ColliderDesc.cuboid(1,1,1), b);
  time('city + 1 body');
  process.exit(0);
})();
