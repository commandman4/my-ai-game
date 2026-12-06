// @ts-nocheck
globalThis.window = globalThis; globalThis.localStorage = { getItem(){return null}, setItem(){} };
import * as THREE from 'three';
import { G, initPhysics, phys } from '../src/game/core';
import { fx } from '../src/game/fx';
import { buildCity } from '../src/game/city';
import { W, updatePieces } from '../src/game/pieces';
import { initDestruct, boom, blast, updateDestruct } from '../src/game/destruct';
import { audio } from '../src/game/audio';
(async () => {
  let t0 = performance.now();
  await initPhysics();
  G.scene = new THREE.Scene(); G.settings = {}; G.budget = 1800; G.time = 0;
  fx.init(G.scene);
  buildCity(G.scene); initDestruct();
  console.log('build ms', (performance.now()-t0).toFixed(0), 'pieces', W.pieces.length, 'buildings', W.buildings.length, 'colliders', phys.world.colliders.len?.() );
  const by = {}; for (const b of W.buildings) by[b.district] = (by[b.district]||0) + b.pieces.length;
  console.log(by);
  const towers = W.buildings.filter(b=>b.kind==='building'&&b.district==='downtown').sort((a,b)=>b.top-a.top);
  const T = towers[0];
  console.log('tower', T.name, T.pieces.length, 'top', T.top.toFixed(1), 'at', T.cx.toFixed(0), T.cz.toFixed(0));
  const run = (secs, label) => {
    let worst=0, sum=0, n=0, maxDyn=0;
    for (let i=0;i<secs*60;i++){ G.time += 1/60; G.real += 1/60;
      const s=performance.now(); phys.world.step(); const e=performance.now()-s; worst=Math.max(worst,e); sum+=e; n++;
      updatePieces(1/60); updateDestruct(); maxDyn=Math.max(maxDyn,W.dynCount); }
    console.log(label, 'avg step', (sum/n).toFixed(2), 'worst', worst.toFixed(2), 'dyn', W.dynCount, 'maxDyn', maxDyn, 'awake', W.awake, 'standing', T.standing+'/'+T.pieces.length, 'destroyed', T.destroyed);
  };
  const mode = process.argv[2] || 'base';
  if (mode==='base') boom(T.cx, 1, T.cz, 13, 95, {src:'test'});
  else if (mode==='roof') boom(T.cx, T.top-3, T.cz, 13, 95, {src:'test'});
  else if (mode==='nuke') boom(T.cx, T.top-3, T.cz, 95, 950, {src:'test'});
  for (let k=0;k<8;k++) run(1, 't+'+(k+1)+'s');
  run(10,'settle');
  // reset test
  const { resetPieces } = await import('../src/game/pieces');
  const bodies0 = phys.world.bodies.len();
  resetPieces();
  console.log('after reset bodies', phys.world.bodies.len(), 'colliders', phys.world.colliders.len(), 'dyn', W.dynCount, 'standing', T.standing);
  { let sum=0,w=0; for(let i=0;i<120;i++){const s=performance.now(); phys.world.step(); const e=performance.now()-s; sum+=e; w=Math.max(w,e);} console.log('idle step avg', (sum/120).toFixed(3), 'worst', w.toFixed(2)); }
  process.exit(0);
})();
