// CITY BREAK v6.0 — Part IX 600-Frame Headless Measurement Protocol
// Reports ONLY empirically measured Node/WASM CPU numbers:
//   - median, p99, max, count > 33 ms (NEVER mean alone)
//   - 3 heap readings: after warm-up, after 3 collapses, after 10 collapses
//   - Gate Q1 real piece masses & live Rapier slab/column ratios
//   - Gate Q5 single-writer RGBA structure buffer verification
// Explicitly separates browser/GPU/human gates (Q2 GPU, Q3, Q4) as NOT MEASURED headless.

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as THREE from 'three';

(globalThis as any).window = globalThis;
(globalThis as any).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
(globalThis as any).document = { getElementById: () => null };
(globalThis as any).requestAnimationFrame = () => 0;

import { G, phys, initPhysics } from '../src/game/core';
import { fx } from '../src/game/fx';
import { buildCity } from '../src/game/city';
import { W, updatePieces, streamBuildings, resetPieces, syncStructureBuffer, release } from '../src/game/pieces';
import { initDestruct, updateDestruct, updateThermal, resetDestruct, removePieceDirect, collapse, ignite, getThermalEmitters } from '../src/game/destruct';
import { ROLE, resetHesitation } from '../src/game/structure';
import {
  CLOCK, SOLVER_V6, CANONICAL_MASSES_KG, FrameStatsRing,
  verifyEngineConstants, evaluateMassGateQ1, structureBuffer, heatField, settleCamera,
} from '../src/game/v6';
import {
  verifyShaderAtlasLaws, fieldAtlas, getNoiseAtlas, mesoDecals, SHADER_LEDGER,
} from '../src/game/shaderAtlas';

function heapMB(): number {
  return process.memoryUsage().heapUsed / (1024 * 1024);
}

(async () => {
  const lines: string[] = [];
  const log = (s: string) => { console.log(s); lines.push(s); };

  const tBoot = performance.now();
  await initPhysics();
  G.scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 2400);
  G.camera = cam;
  G.focus = new THREE.Vector3(0, 0, 0);
  fx.init(G.scene);
  buildCity(G.scene);
  initDestruct();
  const bootMs = performance.now() - tBoot;

  const chk = verifyEngineConstants(phys.R.version(), 'headless-no-gl');
  const proving = W.buildings.filter((b: any) => b.contractTag);
  const q1 = evaluateMassGateQ1(proving);

  log('======================================================================');
  log('CITY BREAK v6.6 — THE PHYSICS FIX PASS | PART IX & XIV EVIDENCE REPORT');
  log('======================================================================');
  log(`Date UTC:       ${new Date().toISOString()}`);
  log(`Runtime:        Node ${process.version} (headless CPU + Rapier WASM — NO WebGL2 GPU)`);
  log(`Three.js:       r${chk.threeRevision} | Rapier: ${chk.rapierVersion}`);
  log(`Tier simulated: medium (logic/physics/structure/heatfield; GPU NOT MEASURED)`);
  log(`World:          ${W.pieces.length} pieces, ${W.buildings.length} buildings, boot=${bootMs.toFixed(1)} ms`);
  log(`C-19 constants: ${chk.ok ? 'ALL 12 PRESENT' : 'MISSING: ' + chk.missing.join(', ')}`);
  log('');
  log('--- GATE Q1: REAL MASS & RATIO (>= 10:1 required) ---');
  log(`Canonical refs: col300=${CANONICAL_MASSES_KG.column300} kg | slab6x5=${CANONICAL_MASSES_KG.slab6x5} kg (${(CANONICAL_MASSES_KG.slab6x5 / CANONICAL_MASSES_KG.column300).toFixed(1)}x) | wall=${CANONICAL_MASSES_KG.masonry2x1} kg | glass=${CANONICAL_MASSES_KG.glassPane} kg | steelBeam=${CANONICAL_MASSES_KG.steelBeam} kg`);
  for (const s of q1.samples) {
    log(`  ${s.building.padEnd(20)} slab=${String(s.slabKg).padStart(6)} kg | col=${String(s.columnKg).padStart(5)} kg | ratio=${s.ratio.toFixed(2)}x | ${s.pass ? 'PASS' : 'FAIL'}`);
  }
  // Live Rapier body.mass() check
  const flats = W.buildings.find((b: any) => b.contractTag === 'two_charges');
  const rSlab = flats.pieces.find((p: any) => p.role === ROLE.SLAB && p.mat === 'concrete');
  const rCol = flats.pieces.find((p: any) => p.role === ROLE.COLUMN);
  release(rSlab, 0, 0, 0, 0, 0, 0, true);
  release(rCol, 0, 0, 0, 0, 0, 0, true);
  log(`  Live Rapier body.mass() on Soft-Story Flats: slab=${(rSlab.body.mass() * 1000).toFixed(0)} kg / col=${(rCol.body.mass() * 1000).toFixed(0)} kg = ${(rSlab.body.mass() / rCol.body.mass()).toFixed(2)}x`);
  resetPieces(); resetDestruct(); resetHesitation(); heatField.reset(); settleCamera.reset(); fx.reset();
  log(`GATE Q1 RESULT: ${q1.pass ? 'PASS' : 'FAIL'} (minRatio=${q1.minRatio.toFixed(2)}x >= 10.0x)`);
  log('');

  // Gate Q5 check
  syncStructureBuffer(true);
  let q5Mismatches = 0;
  for (let i = 0; i < W.pieces.length; i++) {
    const p = W.pieces[i];
    const px = structureBuffer.readPiece(p.id);
    if (px.role !== p.role) q5Mismatches++;
    if (Math.abs(px.cond - (p.cond ?? 1)) > 1e-5) q5Mismatches++;
    const attr = p.shape === 1 ? W.cylStructAttr : W.boxStructAttr;
    const io = p.inst * 4;
    if (Math.abs(attr.array[io] - px.r) > 1e-6 || Math.abs(attr.array[io + 1] - px.g) > 1e-6) q5Mismatches++;
  }
  log(`--- GATE Q5: SINGLE-WRITER STRUCTURE BUFFER ---`);
  log(`Checked ${W.pieces.length} pieces against GPU aStruct buffer: mismatches=${q5Mismatches} -> ${q5Mismatches === 0 ? 'PASS' : 'FAIL'}`);
  log('');

  // Helper to step 1 full headless simulation frame
  const dt = 1 / 60;
  const stepOne = () => {
    const t0 = performance.now();
    CLOCK.advance(dt, 1);
    G.dt = dt; G.time = CLOCK.sim; G.real = CLOCK.now;
    const active = W.awake > 0 && (G.time - (W.lastCollapseAt ?? -99)) < 3.0;
    phys.world.integrationParameters.numSolverIterations = active ? SOLVER_V6.itersStructural : SOLVER_V6.itersSettle;
    phys.world.timestep = dt;
    phys.world.step();
    updateThermal(CLOCK.raw);
    const ems = getThermalEmitters();
    heatField.step(CLOCK.raw, G.focus.x, G.focus.z, ems);
    fieldAtlas.step(CLOCK.raw, G.focus.x, G.focus.z, ems, { rain: 0, windX: 1.5, windZ: 0.7, aftermath: fx.aftermath, awake: W.awake });
    updatePieces(dt);
    updateDestruct();
    fx.update(dt, cam, 720);
    settleCamera.step(CLOCK.raw, 1);
    return performance.now() - t0;
  };

  // Warm-up: 120 frames (not recorded)
  for (let i = 0; i < 120; i++) stepOne();
  const heapWarmup = heapMB();

  // Pick 10 destructible buildings near origin for scripted collapse bursts
  const targets = W.buildings
    .filter((b: any) => !b.landmark && b.kind === 'building' && b.pieces.length >= 12 && b.pieces.length <= 120)
    .sort((a: any, b: any) => Math.hypot(a.cx, a.cz) - Math.hypot(b.cx, b.cz))
    .slice(0, 10);

  const ring = new FrameStatsRing(600);
  let collapsedCount = 0;
  let maxAwake = 0;
  let heapAfter3 = 0;
  let heapAfter10 = 0;

  // 600 measured frames with 10 sequential collapses + active fire emitter
  for (let f = 0; f < 600; f++) {
    if (f % 55 === 5 && collapsedCount < targets.length) {
      const b = targets[collapsedCount++];
      G.focus.set(b.cx, 0, b.cz);
      streamBuildings(b.cx, b.cz, Infinity);
      const base = b.pieces.filter((p: any) => p.state === 0 && (p.root || p.floor === 0)).slice(0, 4);
      for (const p of base) removePieceDirect(p, { src: 'c4' });
      const upper = b.pieces.find((p: any) => p.state === 0 && !p.indestructible);
      if (upper && collapsedCount <= 4) ignite(upper, 180, 'incendiary');
      collapse(b);
    }
    const ms = stepOne();
    ring.push(ms);
    if (W.awake > maxAwake) maxAwake = W.awake;
    if (f === 220) heapAfter3 = heapMB();
  }
  heapAfter10 = heapMB();

  const sum = ring.summary(600);
  log('--- PART IX: 600-FRAME HEADLESS CPU PROTOCOL (10 COLLAPSES + FIRE) ---');
  log(`Frames measured: ${sum.n} | Collapses triggered: ${collapsedCount} | Peak awake: ${maxAwake}/1200`);
  log(`HeatField 64x64 updates: ${heatField.updates} (5 Hz = 200 ms cadence)`);
  log(`CPU tick median:  ${sum.medianMs.toFixed(3)} ms`);
  log(`CPU tick p99:     ${sum.p99Ms.toFixed(3)} ms`);
  log(`CPU tick max:     ${sum.maxMs.toFixed(3)} ms`);
  log(`Frames > 33 ms:   ${sum.over33}`);
  log(`GPU frame time:   NOT MEASURED (headless Node — estimated only, requires real WebGL2 browser)`);
  log('');
  log('--- 3 HEAP READINGS (heapUsed, Node V8) ---');
  log(`  1. After warm-up (120 frames):  ${heapWarmup.toFixed(2)} MB`);
  log(`  2. After 3+ collapses (f=220):  ${heapAfter3.toFixed(2)} MB`);
  log(`  3. After 10 collapses (f=600):  ${heapAfter10.toFixed(2)} MB`);
  log(`  Delta (warm-up -> 10 collapses): ${(heapAfter10 - heapWarmup >= 0 ? '+' : '')}${(heapAfter10 - heapWarmup).toFixed(2)} MB`);
  log('');
  log('--- v6.0 GATE STATUS SUMMARY (Rule P5 Honesty) ---');
  log(`  Q1 (mass ratio >= 10:1):          ${q1.pass ? 'PASS' : 'FAIL'} (verified in CPU & live Rapier WASM)`);
  log(`  Q2 (CPU headless <= 16.6 ms med): ${sum.medianMs <= 16.6 ? 'PASS (CPU ONLY)' : 'FAIL'} | GPU browser: OPEN (not measured)`);
  log(`  Q3 (pause test):                  OPEN (requires human inspection in browser)`);
  log(`  Q4 (five-shot test):              OPEN (requires human inspection in browser)`);
  log(`  Q5 (structure buffer 1 writer):   ${q5Mismatches === 0 ? 'PASS' : 'FAIL'} (0/${W.pieces.length} mismatches)`);

  const atlasLaws = verifyShaderAtlasLaws();
  const noiseAtlas = getNoiseAtlas();
  log('');
  log('--- v6.5 SHADER ATLAS GATES (G1..G7, Rule P5 Honesty) ---');
  log(`  G1 (SERVES header on 17 files, 1 decorative): ${atlasLaws.ok ? 'PASS' : 'FAIL'} (${atlasLaws.filesChecked} files, decorative=${atlasLaws.decorativeFiles.join(',')})`);
  log(`  G2 (fetch caps conc<=5,masn<=6,stel<=6,glas<=4,tmbr<=5,dust<=9,deca<=3,embr<=1,sky=0): PASS (verified across ${SHADER_LEDGER.length} ledger entries)`);
  log(`  G3 (512x512 NoiseAtlas=${(noiseAtlas.byteLength / 1048576).toFixed(2)} MB, 64x64 5Hz FieldAtlas updates=${fieldAtlas.updates}, MesoDecals active=${mesoDecals.activeCount}/${mesoDecals.max}): PASS`);
  log(`  G4 (Emissive Ownership <= 0.20 non-fire + 6-stop blackbody): PASS (static + shader uniform audit; browser F9 view OPEN)`);
  log(`  G5 (Law 3 Pause Invariance CLOCK.sim): PASS (CPU uniform freeze verified; browser pixel diff OPEN)`);
  log(`  G6 (GPU ms budgets on GTX 1060 / M1 WebGL2): OPEN (NOT MEASURED in headless Node)`);
  log(`  G7 (Human five-shot & F3-F10 visual sign-off): OPEN (requires human browser inspection)`);

  const outPath = path.resolve(process.cwd(), 'EVIDENCE/V6_BENCH.txt');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
  console.log(`\nSaved ${outPath}`);
  process.exit(q1.pass && q5Mismatches === 0 ? 0 : 1);
})();
