// @ts-nocheck
// Focused repro: THE DIRECTION contract scenario — how long until avgDrop >= 1.2?
import * as THREE from 'three';
const storage = new Map<string, string>();
globalThis.window = globalThis;
globalThis.localStorage = { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => { storage.set(k, String(v)); }, removeItem: (k) => { storage.delete(k); } };
globalThis.document = { getElementById: () => null };

import { G, bus, initPhysics, phys } from '../src/game/core';
import { ui, persist } from '../src/game/store';
import { audio } from '../src/game/audio';
import { GodCamera } from '../src/game/camera';
import { fx } from '../src/game/fx';
import { buildCity, city } from '../src/game/city';
import { W, updatePieces, resetPieces, release } from '../src/game/pieces';
import { initDestruct, updateDestruct, resetDestruct, removePieceDirect, hasPendingActionsFor } from '../src/game/destruct';
import { ROLE } from '../src/game/structure';
import { weapons } from '../src/game/weapons';
import { disasters } from '../src/game/disasters';
import { vehicles } from '../src/game/vehicles';
import { pvt } from '../src/game/vehicleTools';
import { peds } from '../src/game/peds';
import { challenges } from '../src/game/challenges';
import { measureDebrisSpread } from '../src/game/challenges';

const cam = new THREE.PerspectiveCamera(50, 1, 1, 4500);
function stepFrames(n, dt = 1 / 60) {
  const I = { keys: new Set(), left: false, right: false, aim: new THREE.Vector3() };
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
  G.quality = 1; G.budget = 1300; G.time = 0; G.real = 0; G.timeScale = 1;
  G.cam = new GodCamera(cam);
  G.focus = new THREE.Vector3();
  fx.init(G.scene);
  fx.hooks.crater = city.crater;
  buildCity(G.scene);
  initDestruct();
  weapons.init(G.scene); disasters.init(G.scene); vehicles.init(G.scene); vehicles.initTraffic();
  peds.init(G.scene);

  challenges.start('v5_c2_direction', 0);
  const annex = W.buildings.find((q) => q.contractTag === 'direction');
  for (const p of annex.pieces.filter((q) => q.floor === 0 && q.rootTag === 'south')) removePieceDirect(p, { src: 'shaped' });
  for (let f = 0; f <= 360; f += 60) {
    if (f > 0) stepFrames(60);
    challenges.update(0.1, 0);
    const m = measureDebrisSpread(annex);
    console.log(`frame ${String(f).padStart(3)}  fallen=${m.fallen}  avgDrop=${m.avgDrop.toFixed(3)}  centroid=${m.centroidDist.toFixed(2)}  pending=${hasPendingActionsFor(annex)}  status=${challenges.status}`);
  }
  process.exit(0);
})();
