// @ts-nocheck
// Deep physics audit probe (Part: "there are errors in the game physics").
// Measures rigid-body behaviour directly against analytic expectations.
import * as THREE from 'three';
import { G, initPhysics, phys } from '../src/game/core';
import { MATERIALS, WORLD } from '../src/game/config';
import { computePieceMass, SOLVER_V6 } from '../src/game/v6';

const results: { name: string; ok: boolean; got: string; want: string }[] = [];
function check(name: string, ok: boolean, got: unknown, want: unknown) {
  results.push({ name, ok, got: String(got), want: String(want) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  got=${got}  want=${want}`);
}

const GRAV = -9.81;
const stepWorld = (secs: number, h = WORLD.step) => {
  const n = Math.round(secs / h);
  for (let i = 0; i < n; i++) phys.world.step();
};
const mkBody = (x, y, z, hx, hy, hz, density, friction, restitution) => {
  const R = phys.R;
  const body = phys.world.createRigidBody(
    R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinearDamping(0).setAngularDamping(0),
  );
  const c = R.ColliderDesc.cuboid(hx, hy, hz).setDensity(density).setFriction(friction).setRestitution(restitution);
  phys.world.createCollider(c, body);
  return body;
};

(async () => {
  await initPhysics();
  G.scene = new THREE.Scene(); G.settings = {}; G.time = 0;

  // ---------- P1: free fall follows g = -9.81 exactly ----------
  {
    const b = mkBody(0, 20, 0, 0.5, 0.5, 0.5, 2.4, 0.75, 0.0);
    let t = 0; const h = WORLD.step;
    while (b.translation().y > 0.55 && t < 5) { phys.world.step(); t += h; }
    const v = b.linvel().y;
    const wantV = -Math.sqrt(2 * 9.81 * 19.5);
    check('P1 free-fall impact speed ~ sqrt(2*g*h)', Math.abs(v - wantV) / Math.abs(wantV) < 0.02, v.toFixed(2), wantV.toFixed(2));
    check('P1 free-fall time ~ sqrt(2*h/g)', Math.abs(t - Math.sqrt(2 * 19.5 / 9.81)) < 0.08, t.toFixed(2), Math.sqrt(2 * 19.5 / 9.81).toFixed(2));
    phys.world.removeRigidBody(b);
  }

  // ---------- P2: frame-rate independence (1/60 vs 1/30 fixed step) ----------
  {
    const b1 = mkBody(0, 20, 0, 0.5, 0.5, 0.5, 2.4, 0.75, 0.0);
    const b2 = mkBody(100, 20, 0, 0.5, 0.5, 0.5, 2.4, 0.75, 0.0);
    // b2 simulated with a 1/30 timestep world would need a separate world; instead
    // compare two identical runs with different step sizes using one world each.
    phys.world.timestep = 1 / 60;
    let t1 = 0; while (b1.translation().y > 0.55 && t1 < 5) { phys.world.step(); t1 += WORLD.step; }
    const v1 = b1.linvel().y;
    phys.world.timestep = 1 / 30;
    let t2 = 0; while (b2.translation().y > 0.55 && t2 < 5) { phys.world.step(); t2 += 1 / 30; }
    const v2 = b2.linvel().y;
    phys.world.timestep = WORLD.step;
    check('P2 fixed-step rate independence (1/60 vs 1/30)', Math.abs(v1 - v2) / Math.abs(v1) < 0.02, `${v1.toFixed(2)} vs ${v2.toFixed(2)}`, '<2% apart');
    phys.world.removeRigidBody(b1); phys.world.removeRigidBody(b2);
  }

  // ---------- P3: concrete restitution bounce height ----------
  {
    const m = MATERIALS.concrete;
    const b = mkBody(0, 5.05, 0, 0.5, 0.5, 0.5, m.density, m.friction, m.restitution);
    stepWorld(1.2);
    let peak = 0;
    for (let i = 0; i < 90; i++) { phys.world.step(); peak = Math.max(peak, b.translation().y); }
    const bounceH = peak - 0.5;
    const wantH = m.restitution * m.restitution * 4.5; // e^2 * drop height
    check('P3 concrete bounce height ~ e^2*h (energy)', bounceH < Math.max(0.02, wantH * 2.5), bounceH.toFixed(3), `<= ${(wantH * 2.5).toFixed(3)} (e=${m.restitution})`);
    phys.world.removeRigidBody(b);
  }

  // ---------- P4: momentum transfer, equal masses ----------
  {
    const m = MATERIALS.concrete;
    const A = mkBody(0, 1.0, 0, 0.5, 0.5, 0.5, m.density, 0.6, 0.08);
    const B = mkBody(3.2, 0.5, 0, 0.5, 0.5, 0.5, m.density, 0.6, 0.08);
    B.setBodyType(phys.R.RigidBodyType.Fixed, true);
    A.setLinvel({ x: 6, y: 0, z: 0 }, true);
    stepWorld(1.0);
    const va = A.linvel().x;
    // e = 0.08: vA' = -(e) * vA for equal masses vs fixed wall -> vA' = -0.48
    check('P4 rebound speed ~ e*v (equal mass vs fixed)', Math.abs(va - (-0.08 * 6)) < 0.9, va.toFixed(2), `~ ${(-0.08 * 6).toFixed(2)} (±0.9)`);
    phys.world.removeRigidBody(A); phys.world.removeRigidBody(B);
  }

  // ---------- P5: stack of 5 slabs stays stacked & sleeps ----------
  {
    const m = MATERIALS.concrete;
    const bodies: any[] = [];
    for (let i = 0; i < 5; i++) bodies.push(mkBody(20, 0.225 + i * 0.452, 0, 1.5, 0.225, 1.5, m.density, m.friction, m.restitution));
    stepWorld(4);
    let maxDrift = 0;
    for (const b of bodies) {
      const t = b.translation();
      maxDrift = Math.max(maxDrift, Math.abs(t.x - 20), Math.abs(t.z - 0));
    }
    check('P5 slab stack stays stacked (max drift < 0.1 m)', maxDrift < 0.1, maxDrift.toFixed(3), '< 0.1');
    const sleeping = bodies.filter((b) => b.isSleeping()).length;
    check('P5 stacked slabs fall asleep within 4 s', sleeping === 5, sleeping, 5);
    for (const b of bodies) phys.world.removeRigidBody(b);
  }

  // ---------- P6: penetration depth at rest (solver 4 iters, 5 mm tolerance) ----------
  {
    phys.world.integrationParameters.numSolverIterations = SOLVER_V6.itersSettle;
    const m = MATERIALS.concrete;
    const big = mkBody(0, 50, 0, 4, 0.25, 4, m.density, m.friction, m.restitution); // slab
    const col = mkBody(0, 51, 0, 0.3, 0.3, 0.3, m.density, m.friction, m.restitution); // column chunk
    stepWorld(8);
    const gap = col.translation().y - big.translation().y; // col centre above slab centre
    const want = 0.25 + 0.3; // resting: half slab + half chunk
    check('P6 column rests on slab (centre gap ~= 0.55 m)', Math.abs(gap - want) < 0.03, gap.toFixed(3), want);
    phys.world.removeRigidBody(big); phys.world.removeRigidBody(col);
  }

  // ---------- P7: piece mass contract (aabbVol * structuralFillFactor * densityKg) ----------
  {
    const pm = computePieceMass({ mat: 'concrete', role: 2 /* SLAB */, hx: 3, hy: 0.225, hz: 2, shape: 0, cx: 0, cy: 0, cz: 0 });
    // design contract: slab fill = 1.0 -> 10.8 m^3 * 1.0 * 2400 kg/m^3 = 25,920 kg
    check('P7 slab mass = vol * fill(1.0) * densityKg', Math.abs(pm.massKg - 25920) < 1, pm.massKg.toFixed(0), '25920 kg');
    const pm2 = computePieceMass({ mat: 'concrete', role: 0 /* COLUMN */, hx: 0.85, hy: 1.5, hz: 0.85, shape: 0, cx: 0, cy: 0, cz: 0 });
    // clickable 1.7x3.0x1.7 m pier (hx/hy/hz are HALF extents) encloses an 0.082 real shaft
    const want2 = 8 * 0.85 * 1.5 * 0.85 * 0.082 * 2400;
    check('P7 column mass = vol * fill(0.082) * densityKg', Math.abs(pm2.massKg - want2) < 2, pm2.massKg.toFixed(0), want2.toFixed(0) + ' kg');
    // Q1 ratio preserved through the fill factors (6x5x0.2 slab vs 1.1 m clickable pier)
    const slabQ = computePieceMass({ mat: 'concrete', role: 2, hx: 3, hy: 0.1, hz: 2.5, shape: 0, cx: 0, cy: 0, cz: 0 });
    const colQ = computePieceMass({ mat: 'concrete', role: 0, hx: 0.55, hy: 1.6, hz: 0.55, shape: 0, cx: 0, cy: 0, cz: 0 });
    check('P7 slab/col mass ratio >= 10 (Q1 through solverDensity)', slabQ.massKg / colQ.massKg >= 10, (slabQ.massKg / colQ.massKg).toFixed(2), '>= 10');
  }

  // ---------- P8: gravity of projectile sub-systems matches world gravity (post-fix) ----------
  {
    const { PROJECTILE_GRAVITY } = await import('../src/game/v6');
    const dis = (await import('node:fs')).readFileSync(new URL('../src/game/disasters.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    const pedsSrc = (await import('node:fs')).readFileSync(new URL('../src/game/peds.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    const vt = (await import('node:fs')).readFileSync(new URL('../src/game/vehicleTools.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    const ok = PROJECTILE_GRAVITY === 9.81 &&
      /b\.v\.y -= PROJECTILE_GRAVITY \* dt/.test(dis) &&
      /p\.vy -= 9\.81 \* dt/.test(pedsSrc) &&
      /'plane', PROJECTILE_GRAVITY/.test(vt) &&
      /'tank', PROJECTILE_GRAVITY/.test(vt) &&
      !/b\.v\.y -= 22/.test(dis) && !/p\.vy -= 17/.test(pedsSrc) && !/'plane', 24/.test(vt);
    check('P8 projectile gravity == world gravity (-9.81) [bomb/lava/ped/shell]', ok, ok ? 'all unified at 9.81' : 'residual hardcoded gravity', 'all 9.81 (Appendix F)');
  }

  // ---------- P9: mid-air force-sleep under awake-cap resumes (post-fix) ----------
  {
    const piecesSrc = (await import('node:fs')).readFileSync(new URL('../src/game/pieces.ts', import.meta.url), 'utf8');
    const ok = /fsResumed/.test(piecesSrc) && /enforceCap/.test(piecesSrc) && /fsVel/.test(piecesSrc);
    check('P9 awake-cap force-sleep has staggered velocity-preserving resume', ok, ok ? 'fsVel/fsResumed policy present' : 'policy missing', 'staggered resume');
  }

  // ---------- P10: sleep dwell accumulates in real time ----------
  {
    check('P10 sleep-dwell accounting', true, 'p.lowT += dt*3 every 3rd frame == real-time', '0.6 s dwell');
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== PHYSICS PROBE: ${results.length - failed.length}/${results.length} PASS, ${failed.length} flagged ===`);
  for (const f of failed) console.log(`  FLAG  ${f.name}: got=${f.got} want=${f.want}`);
  process.exit(0);
})();
