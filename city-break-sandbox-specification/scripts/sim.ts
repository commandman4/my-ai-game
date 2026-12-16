// @ts-nocheck
import assert from 'node:assert/strict';
globalThis.window = globalThis; globalThis.localStorage = { getItem(){return null}, setItem(){} };
import * as THREE from 'three';
import { G, initPhysics, phys } from '../src/game/core';
import { fx } from '../src/game/fx';
import { buildCity } from '../src/game/city';
import { W, updatePieces, resetPieces } from '../src/game/pieces';
import { initDestruct, boom, updateDestruct, resetDestruct } from '../src/game/destruct';

(async () => {
  const t0 = performance.now();
  await initPhysics();
  G.scene = new THREE.Scene(); G.settings = {}; G.budget = 1800; G.time = 0; G.real = 0;
  fx.init(G.scene);
  buildCity(G.scene); initDestruct();
  const baseBodies = phys.world.bodies.len();
  const baseCols = phys.world.colliders.len();
  console.log('build ms', (performance.now() - t0).toFixed(0), 'pieces', W.pieces.length, 'buildings', W.buildings.length, 'colliders', baseCols);
  assert.ok(W.pieces.length > 10000, 'expected >10000 generated pieces in 3.24 km^2 world');
  assert.ok(W.buildings.length > 500, 'expected >500 generated buildings');
  assert.ok(baseCols >= W.activeStatic && W.activeStatic > 0, 'expected streamed static colliders for promoted LOD0 buildings plus ground');

  const by: Record<string, number> = {};
  for (const b of W.buildings) by[b.district] = (by[b.district] || 0) + b.pieces.length;
  console.log(by);
  for (const d of ['downtown', 'spire', 'harbour', 'old', 'industrial', 'residential', 'airport', 'riverford']) {
    assert.ok((by[d] || 0) > 100, `district ${d} missing pieces`);
  }

  const towers = W.buildings.filter((b) => b.kind === 'building' && b.district === 'downtown').sort((a, b) => b.top - a.top);
  const T = towers[0];
  assert.ok(T, 'expected at least one downtown tower');
  console.log('tower', T.name, T.pieces.length, 'top', T.top.toFixed(1), 'at', T.cx.toFixed(0), T.cz.toFixed(0));

  const run = (secs: number, label: string) => {
    let worst = 0, sum = 0, n = 0, maxDyn = 0;
    for (let i = 0; i < secs * 60; i++) {
      G.time += 1 / 60; G.real += 1 / 60;
      const s = performance.now(); phys.world.step(); const e = performance.now() - s;
      worst = Math.max(worst, e); sum += e; n++;
      updatePieces(1 / 60); updateDestruct();
      maxDyn = Math.max(maxDyn, W.dynCount);
    }
    console.log(label, 'avg step', (sum / n).toFixed(2), 'worst', worst.toFixed(2), 'dyn', W.dynCount, 'maxDyn', maxDyn, 'awake', W.awake, 'standing', T.standing + '/' + T.pieces.length, 'destroyed', T.destroyed);
  };

  const mode = process.argv[2] || 'base';
  if (mode === 'base') boom(T.cx, 1, T.cz, 13, 95, { src: 'test' });
  else if (mode === 'roof') boom(T.cx, T.top - 3, T.cz, 13, 95, { src: 'test' });
  else if (mode === 'nuke') boom(T.cx, T.top - 3, T.cz, 95, 950, { src: 'test' });
  else throw new Error(`Unknown mode: ${mode}`);

  for (let k = 0; k < 8; k++) run(1, 't+' + (k + 1) + 's');
  run(10, 'settle');
  assert.ok(T.standing < T.pieces.length, `mode=${mode}: expected tower to lose pieces`);
  if (mode === 'nuke') assert.ok(T.destroyed, 'nuke should destroy target tower');

  resetPieces();
  resetDestruct();
  console.log('after reset bodies', phys.world.bodies.len(), 'colliders', phys.world.colliders.len(), 'dyn', W.dynCount, 'standing', T.standing);
  assert.equal(phys.world.bodies.len(), baseBodies, 'bodies did not return to baseline after reset');
  assert.equal(phys.world.colliders.len(), baseCols, 'colliders did not return to baseline after reset');
  assert.equal(W.dynCount, 0, 'dynCount should be 0 after reset');
  assert.equal(W.awake, 0, 'awake should be 0 after reset');
  assert.equal(T.standing, T.pieces.length, 'tower pieces not fully restored after reset');
  assert.equal(T.destroyed, false, 'tower destroyed flag not cleared after reset');

  let sum = 0, w = 0;
  for (let i = 0; i < 120; i++) {
    const s = performance.now(); phys.world.step(); const e = performance.now() - s;
    sum += e; w = Math.max(w, e);
  }
  console.log('idle step avg', (sum / 120).toFixed(3), 'worst', w.toFixed(2));
  console.log(`PASS sim (${mode})`);
  process.exit(0);
})().catch((err) => {
  console.error('FAIL sim:', err);
  process.exit(1);
});
