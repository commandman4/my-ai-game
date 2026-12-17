// @ts-nocheck
// Damage, explosions, v5.0 structural integrity walk (upward root-identity BFS + ordered
// 9-mode weapon-free classifier + 9 distinct motion rules), and 100 ms raw-dt thermal engine.
import { G, phys, rnd, rr, bus, clamp } from './core';
import { QUERY_DYNAMIC } from './groups';
import { MATERIALS, DISTRICTS } from './config';
import {
  W, queryStanding, release, makeCompound, setColor, setRaw, writeStaticOffset, promoteBuilding,
} from './pieces';
import {
  STRUCT_CFG, MODE_TIMING, ROLE, FailureMode,
  buildContactGraph, floodFillBuilding, classifyFailure, computeHingeLine,
  formatAfterReport, strengthAt, thermalStage, toStructMat, triggerHesitation,
} from './structure';
import { fx } from './fx';
import { mesoDecals } from './shaderAtlas';
import { audio } from './audio';
import { addStat, unlock } from './stats';

const dirtyList: any[] = [];
const timers: any[] = [];
const scheduledPieces = new Set<any>();
const districtTotals: Record<string, { total: number; down: number }> = {};

// ---- v5.0 Motion Action Queue (distinct kinematic holds, droops & timed waves) ----
type ModeAction =
  | { kind: 'release'; t: number; p: any; vx: number; vy: number; vz: number; wx: number; wy: number; wz: number; b: any; mode: FailureMode }
  | { kind: 'batch'; t: number; list: any[]; b: any; mode: FailureMode; vy: number; spread: number }
  | { kind: 'droop'; t0: number; dur: number; p: any; b: any; hx: number; hz: number; nx: number; nz: number; maxDroop: number; mode: FailureMode }
  | { kind: 'hinge_hold'; t0: number; dur: number; travel: number; list: any[]; b: any; hinge: any; mode: FailureMode }
  | { kind: 'buckle'; t0: number; dur: number; list: any[]; b: any; kx: number; kz: number; mode: FailureMode };

const modeActions: ModeAction[] = [];

// ---- v5.0 100 ms Raw-dt Thermal Engine (hard cap 24 emitters, consume oldest) ----
export interface FireEmitter {
  id: number;
  piece: any;
  x: number; y: number; z: number;
  powerC: number;   // C/s added to core piece
  life: number;     // remaining seconds (burnable fuel)
  src: string;
  chain: number;
  spallAcc: number;
  fxRef: any;
}
const thermalEmitters: FireEmitter[] = [];
const hotPieces = new Set<any>();
let nextEmitterId = 1;
let thermalAcc = 0;
let totalSpallChips = 0;
let totalThermalFailures = 0;

export function getThermalStats() {
  let maxTemp = 20;
  hotPieces.forEach((p: any) => { if (p.state === 0 && p.temp > maxTemp) maxTemp = p.temp; });
  return {
    emitters: thermalEmitters.length,
    hotPieces: hotPieces.size,
    maxTemp: Math.round(maxTemp),
    stage: thermalStage(maxTemp),
    spallChips: totalSpallChips,
    thermalFailures: totalThermalFailures,
  };
}

export function getThermalEmitters() { return thermalEmitters; }
export function getPendingActionCount() { return modeActions.length; }

export function hasPendingActionsFor(b: any): boolean {
  if (!b) return false;
  if (b.dirtyQ) return true;
  for (let i = 0; i < modeActions.length; i++) if (modeActions[i].b === b) return true;
  for (let i = 0; i < timers.length; i++) if (timers[i].b === b) return true;
  return false;
}

function removeEmitterAt(idx: number) {
  const em = thermalEmitters[idx];
  thermalEmitters.splice(idx, 1);
  if (em?.fxRef) fx.removeFire(em.fxRef);
  return em;
}

function removeEmitterForPiece(p: any) {
  for (let i = thermalEmitters.length - 1; i >= 0; i--) {
    if (thermalEmitters[i].piece === p) removeEmitterAt(i);
  }
}

export function syncAfterRestore(changedBuildings: Set<any>) {
  // Cancel deferred collapse actions, timers, and queued walks for any restored building
  if (changedBuildings && changedBuildings.size > 0) {
    for (let i = modeActions.length - 1; i >= 0; i--) {
      const a = modeActions[i];
      if (!changedBuildings.has(a.b)) continue;
      if ('p' in a && a.p) scheduledPieces.delete(a.p);
      if ('list' in a && a.list) for (const p of a.list) scheduledPieces.delete(p);
      modeActions.splice(i, 1);
    }
    for (let i = timers.length - 1; i >= 0; i--) {
      if (changedBuildings.has(timers[i].b)) timers.splice(i, 1);
    }
    for (let i = dirtyList.length - 1; i >= 0; i--) {
      if (changedBuildings.has(dirtyList[i])) dirtyList.splice(i, 1);
    }
    changedBuildings.forEach((b: any) => {
      b.dirtyQ = false;
      b.beat2 = false;
      b.weaken = 0;
      for (const p of b.pieces) {
        scheduledPieces.delete(p);
        if (p.state === 0 && (p.temp ?? 20) > 20.01) {
          hotPieces.add(p);
        } else {
          hotPieces.delete(p);
        }
        if (p.state !== 0 || (p.temp ?? 20) < 100) {
          removeEmitterForPiece(p);
        }
      }
    });
  }
  // Remove any dangling fx.fires attached to restored cool pieces
  for (let i = fx.fires.length - 1; i >= 0; i--) {
    const f = fx.fires[i];
    if (f.piece && changedBuildings?.has(f.piece.b) && (f.piece.temp ?? 20) < 100) {
      fx.fires.splice(i, 1);
    }
  }
  // Recompute district destruction counts so stats/flatten achievement stay exact after rewind
  for (const k in districtTotals) districtTotals[k].down = 0;
  for (const b of W.buildings) {
    if (b.kind === 'building' && !b.landmark && b.destroyed) {
      const d = districtTotals[b.district];
      if (d) d.down++;
    }
  }
}

export function initDestruct() {
  for (const d of DISTRICTS) districtTotals[d.id] = { total: 0, down: 0 };
  for (const b of W.buildings) if (b.kind === 'building' && !b.landmark) districtTotals[b.district].total++;
  W.onFast = onFast;
  W.onBreak = onBreak;
  W.onCompoundImpact = onCompoundImpact;
  W.hasPendingActions = hasPendingActionsFor;
  W.onRestore = syncAfterRestore;
  fx.hooks.burn = burn; fx.hooks.spread = spreadFire;
}

export function resetDestruct() {
  dirtyList.length = 0;
  timers.length = 0;
  modeActions.length = 0;
  scheduledPieces.clear();
  while (thermalEmitters.length) removeEmitterAt(thermalEmitters.length - 1);
  hotPieces.clear();
  thermalAcc = 0;
  totalSpallChips = 0;
  totalThermalFailures = 0;
  quakeAcc = 0;
  _st.clear();
  for (const b of W.buildings) {
    b.beat2 = false; b.weaken = 0; b.dirtyQ = false; b.reported = false;
    b.lastHitPiece = null;
    b.gen = 0; b.lastMode = 'NONE'; b.lastReport = '';
    if (b.collapseLog) b.collapseLog.length = 0;
    if (b.kind === 'bridge') b.intact = true;
  }
  for (const k in districtTotals) districtTotals[k].down = 0;
}

export function getDistrictTotals() { return districtTotals; }

function onBreak(p: any) {
  const b = p.b;
  p.moved = true;
  scheduledPieces.delete(p);
  hotPieces.delete(p);
  removeEmitterForPiece(p);
  if (!b.dirtyQ) { b.dirtyQ = true; dirtyList.push(b); }
  if (b.kind === 'billboard' && !b.reported) { b.reported = true; addStat('billboards'); bus.emit('prop', { kind: 'billboard', x: p.cx, z: p.cz }); }
  if (b.kind === 'busstop' && !b.reported) { b.reported = true; addStat('busstops'); bus.emit('prop', { kind: 'busstop', x: p.cx, z: p.cz }); }
  if (b.kind === 'tree' && !b.reported) { b.reported = true; bus.emit('prop', { kind: 'tree', x: p.cx, z: p.cz }); }
}

function recordReport(b: any, report: string, mode: FailureMode) {
  if (!report) return;
  b.lastReport = report;
  W.lastReport = report;
  W.lastReportAt = G.real;
  bus.emit('after_report', { report, mode, b });
}

// Direct single-piece structural removal (Hammer / Shaped charge)
export function removePieceDirect(p: any, opts: { cleanCut?: boolean; src?: string } = {}) {
  if (!p || p.state !== 0 || p.indestructible) return false;
  const b = p.b;
  if (b.lod === 1) promoteBuilding(b);
  p.dmg = 1;
  p.cond = 0; // monotonic ratchet
  p.cleanCut = !!opts.cleanCut;
  b.lastX = p.cx; b.lastZ = p.cz;
  b.lastHitPiece = p;
  if (opts.src) b.srcs.add(opts.src);
  if (p.cladding) {
    // Cladding removal drops only the decorative panel - zero structural consequence
    release(p, rr(-0.8, 0.8), 0.6, rr(-0.8, 0.8), rr(-1, 1), rr(-1, 1), rr(-1, 1));
    recordReport(b, 'Cladding removed - no structural effect.', 'NONE');
    return true;
  }
  const kick = opts.cleanCut ? 0.6 : 1.4;
  release(p, rr(-kick, kick), 0.4, rr(-kick, kick), rr(-1, 1), rr(-1, 1), rr(-1, 1));
  return true;
}

export function damagePiece(p: any, e: number, src: string, cx: number, cy: number, cz: number, impulse = 1) {
  if (p.state !== 0 || p.indestructible || p.tough === Infinity) return false;
  // Weakened condition (thermal or prior cracks) directly reduces effective toughness
  const effTough = Math.max(0.15, p.tough * Math.max(0.25, p.cond ?? 1));
  let f = e / effTough;
  if (p.mat === 'steel') f = Math.min(f, 0.52); // steel yields before fracturing
  p.dmg += f;
  // Monotonic condition ratchet: damage never heals
  p.cond = Math.min(p.cond ?? 1, Math.max(0, 1 - p.dmg));
  if (src) p.b.srcs.add(src);
  p.b.lastX = cx; p.b.lastZ = cz;
  p.b.lastHitPiece = p;
  if (p.dmg >= 1 || p.cond <= 0.01) {
    let dx = p.cx - cx, dy = p.cy - cy, dz = p.cz - cz;
    const len = Math.hypot(dx, dy, dz) || 1;
    const sp = clamp(e * 0.3 * impulse, 2.5, 46) / (1 + Math.sqrt(p.mass) * 0.07);
    dx /= len; dy /= len; dz /= len;
    release(p, dx * sp, dy * sp + sp * 0.3, dz * sp, (rnd() - 0.5) * sp * 0.6, (rnd() - 0.5) * sp * 0.6, (rnd() - 0.5) * sp * 0.6);
    if (p.cladding) recordReport(p.b, 'Cladding removed - no structural effect.', 'NONE');
    return true;
  }
  if (f > 0.02) {
    setColor(p);
    if (!p.demoted && f > 0.14 && p.dmg < 0.99) {
      mesoDecals.spawnOnPiece(p, p.dmg > 0.52 ? 1 : 0);
    }
  }
  return false;
}

// Rapier shape query: only dynamic bodies are touched, never the whole world.
const _st = new Map<number, number>();
let stampB = 0;
function shockDynamic(x: number, y: number, z: number, radius: number, power: number, up: number, excludeBody?: any) {
  const R = phys.R;
  stampB++;
  const exclB = excludeBody && phys.world.bodies.contains(excludeBody.handle) ? excludeBody : undefined;
  phys.world.intersectionsWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(radius), (col: any) => {
    const body = col.parent();
    if (!body || !body.isDynamic()) return true;
    if (_st.get(body.handle) === stampB) return true;
    _st.set(body.handle, stampB);
    const t = body.translation();
    let dx = t.x - x, dy = t.y - y + up * 4, dz = t.z - z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const f = Math.pow(Math.max(0, 1 - d / radius), 1.15);
    const v = clamp(power * f * 0.28, 0, 52);
    if (v < 0.5) return true;
    const m = body.mass();
    const k = (m * v) / d;
    body.applyImpulse({ x: dx * k, y: dy * k + m * v * up, z: dz * k }, true);
    body.applyTorqueImpulse({ x: (rnd() - 0.5) * m * v * 0.4, y: (rnd() - 0.5) * m * v * 0.4, z: (rnd() - 0.5) * m * v * 0.4 }, true);
    return true;
  }, R.QueryFilterFlags.EXCLUDE_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DYNAMIC, undefined, exclB);
  if (_st.size > 4000) _st.clear();
}

// Physical part of an explosion (1-atm atmospheric realism: no fake shockwave ring)
export function blast(x: number, y: number, z: number, radius: number, power: number, o: any = {}) {
  const src = o.src || 'blast';
  const imp = o.impulse ?? 1;
  let near: any = null, nearD = 1e9;
  queryStanding(x, y, z, radius, (p, d) => {
    if (d < nearD) { nearD = d; near = p; }
    let e = power * Math.pow(1 - d / radius, 1.3);
    if (o.vertical) { const dh = Math.hypot(p.cx - x, p.cz - z); e *= clamp(1.2 - dh / (radius * 0.6), 0.1, 1); }
    damagePiece(p, e, src, x, y, z, imp);
  });
  shockDynamic(x, y, z, radius * 1.05, power * imp, o.up ?? 0.25, o.excludeBody);
  bus.emit('blast', { x, y, z, radius, power, src, ownerId: o.ownerId, allowSelfDamage: !!o.allowSelfDamage });
  return near;
}

// Visual + audio part: lifts outward ground dust plume (Appendix F: no fake shockwave ring)
export function boom(x: number, y: number, z: number, radius: number, power: number, o: any = {}) {
  const near = blast(x, y, z, radius, power, o);
  const dust = near ? MATERIALS[near.mat].dust : 0xb8b0a0;
  const big = radius > 30;
  fx.fireball(x, y, z, radius * 0.38, Math.min(70, 14 + radius * 1.6));
  fx.dust(x, y, z, dust, Math.min(44, 8 + radius * 0.75), radius * 0.52, radius * 0.48, radius * 0.12);
  // Ground-hugging dust skirt raised by the real blast displacement
  fx.dust(x, Math.max(0.4, Math.min(y, 2.0)), z, dust, Math.min(26, 6 + radius * 0.45), radius * 0.42, radius * 0.85, 0.25);
  fx.flash(x, y, z, 3 * Math.pow(radius * 0.9, 2));
  fx.sparks(x, y, z, 14, radius * 1.2);
  // v6.7 feel: camera shake scales with blast size (mass proxy = radius/22)
  fx.shakeAt(x, y, z, power, clamp(radius / 22, 0.5, 2));
  if (!o.quiet) audio.explosion(clamp((power / 130) * (0.75 + radius / 90), 0.25, 10), 0);
  G.lastBlast = { x, y, z, power, t: G.time };
  if (y < 6 && !o.noMark) {
    if (radius < 20) fx.decal(x, z, radius * 0.4);
    if (fx.hooks.crater && radius >= 8) fx.hooks.crater(x, z, radius * (big ? 0.5 : 0.35), Math.min(3, radius * (big ? 0.04 : 0.1)));
  }
  if (o.fire && rnd() < o.fire) ignite(x + (rnd() - 0.5) * radius * 0.6, y, z + (rnd() - 0.5) * radius * 0.6, 'blast');
}

// ============================================================================
// v5.0 STRUCTURAL COLLAPSE DISPATCHER (M2 + M3 + M4)
// Upward root-identity BFS -> pure weapon-free classifier -> 9 motion rules
// ============================================================================
export function collapse(b: any, opts: { immediate?: boolean } = {}) {
  b.dirtyQ = false;
  if (b.standing <= 0) { checkDestroyed(b); return 0; }

  // Lazy geometric contact graph rebuild (Rule 1: AABB only, min interval 0.20 s)
  if (G.time - (b.lastGraphRebuild ?? -99) >= STRUCT_CFG.REBUILD_MIN_INTERVAL) {
    buildContactGraph(b);
    b.lastGraphRebuild = G.time;
  }

  // Upward BFS preserving DISTINCT root IDs (cap 8), skipping all moved debris (Rule 2)
  const { U: rawU, L, R } = floodFillBuilding(b);
  // Exclude pieces already held inside an active kinematic pre-release rule (e.g. LEAN_TO / CANTILEVER)
  const U = rawU.filter((p: any) => !scheduledPieces.has(p));

  const hit = b.lastHitPiece || null;
  const { mode, instabPieces } = classifyFailure(b, U, L, R, hit);

  if (mode === 'NONE' || (U.length === 0 && (!instabPieces || instabPieces.length === 0))) {
    b.weaken = 0;
    checkDestroyed(b);
    return 0;
  }

  // Constitutional cascade generation cap (V6 6.17: MAX_GEN = 3 enforced at classify time)
  const targetList = mode === 'INSTABILITY' && U.length === 0 ? (instabPieces || []) : U;
  if ((b.gen || 0) >= STRUCT_CFG.MAX_GEN) {
    // At generation cap, drop already-rootless floating geometry directly without further cascade beats
    let dropped = 0;
    for (const p of U) {
      if (p.state === 0) { release(p, 0, -2.5, 0, 0, 0, 0, true); dropped++; }
    }
    checkDestroyed(b);
    return dropped;
  }
  b.gen = (b.gen || 0) + 1;
  b.lastMode = mode;

  // Store one-line factual after-report (< 60 chars, generated once per failure)
  const report = formatAfterReport(mode, hit);
  if (b.kind === 'building' || b.kind === 'bridge') recordReport(b, report, mode);

  // Measure cluster centroid, storey span & hinge geometry for motion + contract validation
  const hinge = computeHingeLine(targetList, L, b);
  const floors = new Set<number>();
  let minF = 1e9, maxF = -1e9;
  for (const p of targetList) {
    floors.add(p.floor);
    if (p.floor < minF) minF = p.floor;
    if (p.floor > maxF) maxF = p.floor;
  }
  if (!b.collapseLog) b.collapseLog = [];
  b.collapseLog.push({
    t: G.time,
    mode,
    gen: b.gen,
    count: targetList.length,
    storeys: floors.size,
    ux: hinge.ux,
    uz: hinge.uz,
    dirX: hinge.nx,
    dirZ: hinge.nz,
    report,
  });

  // v6.0 Part I 1.8: Generalised mass-driven hesitation (below 6,000 kg earns zero; 120..250 ms raw dt, non-nesting)
  let clusterMassKg = 0;
  for (let i = 0; i < targetList.length; i++) clusterMassKg += (targetList[i].massKg || (targetList[i].mass || 1) * 1000);
  if (b.gen === 1 && targetList.length >= 4 && !opts.immediate) triggerHesitation(clusterMassKg);
  if (clusterMassKg >= 4000 && !opts.immediate) {
    fx.settleImpact(hinge.ux || b.cx, b.minY || 0, hinge.uz || b.cz, clusterMassKg * 0.45);
  }

  let dispatched = 0;
  const now = G.time;

  if (opts.immediate) {
    for (const p of targetList) { release(p, 0, -2.5, 0, 0, 0, 0); dispatched++; }
  } else if (mode === 'PANCAKE') {
    // Floor-by-floor downward wave: 60..120 ms stagger (+20 ms/floor), horizontal x 0.15, flat slabs
    const mt = MODE_TIMING.PANCAKE;
    let delay = 0;
    for (let f = minF; f <= maxF; f++) {
      const row = targetList.filter((p: any) => p.floor === f);
      if (!row.length) continue;
      for (const p of row) {
        const vx = rr(-0.4, 0.4) * mt.hDamp;
        const vz = rr(-0.4, 0.4) * mt.hDamp;
        const isSlab = p.role === ROLE.SLAB;
        const spin = isSlab ? 0.04 : 0.35;
        if (delay <= 0.001) {
          release(p, vx, -2.2, vz, rr(-spin, spin), 0, rr(-spin, spin));
        } else {
          scheduledPieces.add(p);
          modeActions.push({
            kind: 'release', t: now + delay, p, b, mode,
            vx, vy: -2.4 - (f - minF) * 0.25, vz,
            wx: rr(-spin, spin), wy: 0, wz: rr(-spin, spin),
          });
        }
        dispatched++;
      }
      const step = Math.min(mt.staggerMax, mt.stagger0 + (f - minF) * mt.staggerStep);
      delay += step;
    }
  } else if (mode === 'LEAN_TO') {
    // Hinge LINE between U and L: HOLD 600 ms (zero detachment!), then 900 ms far-to-near wave
    const mt = MODE_TIMING.LEAN_TO;
    audio.creak(mt.holdS);
    for (const p of targetList) scheduledPieces.add(p);
    modeActions.push({
      kind: 'hinge_hold', t0: now, dur: mt.holdS, travel: mt.travelS,
      list: targetList.slice(), b, hinge, mode,
    });
    dispatched = targetList.length;
  } else if (mode === 'V_FRAME') {
    // Mid-span drops fastest: downward bias scaled (1 - d/dmax) from 1.0 centre -> 0.22 edge
    const mt = MODE_TIMING.V_FRAME;
    const cx = hit ? hit.cx : hinge.ux;
    const cz = hit ? hit.cz : hinge.uz;
    let dmax = 1;
    for (const p of targetList) dmax = Math.max(dmax, Math.hypot(p.cx - cx, p.cz - cz));
    for (const p of targetList) {
      const d = Math.hypot(p.cx - cx, p.cz - cz);
      const frac = clamp(1 - d / dmax, 0, 1);
      const bias = mt.edgeBias + (mt.centreBias - mt.edgeBias) * frac;
      const toCx = (cx - p.cx) / Math.max(1, d);
      const toCz = (cz - p.cz) / Math.max(1, d);
      const delay = (1 - frac) * 0.24;
      const vx = toCx * (1.2 + (1 - frac) * 1.4);
      const vz = toCz * (1.2 + (1 - frac) * 1.4);
      const vy = -1.2 - 5.2 * bias;
      // Tilt inward toward the mid-span notch
      const wx = toCz * 0.9, wz = -toCx * 0.9;
      if (delay < 0.02) release(p, vx, vy, vz, wx, 0, wz);
      else {
        scheduledPieces.add(p);
        modeActions.push({ kind: 'release', t: now + delay, p, b, mode, vx, vy, vz, wx, wy: 0, wz });
      }
      dispatched++;
    }
  } else if (mode === 'A_FRAME') {
    // Edges fall outward first; central ridge/core held 450 ms, then single-frame simultaneous release
    const mt = MODE_TIMING.A_FRAME;
    audio.creak(mt.holdS);
    const hw = Math.max(1, (b.maxX - b.minX) * 0.5);
    const hd = Math.max(1, (b.maxZ - b.minZ) * 0.5);
    const centre: any[] = [];
    for (const p of targetList) {
      const rx = Math.abs(p.cx - b.cx) / hw;
      const rz = Math.abs(p.cz - b.cz) / hd;
      if (rx < 0.42 && rz < 0.42) {
        scheduledPieces.add(p);
        centre.push(p);
      } else {
        const ox = p.cx - b.cx, oz = p.cz - b.cz, ol = Math.hypot(ox, oz) || 1;
        release(p, (ox / ol) * 2.1, -2.0, (oz / ol) * 2.1, -(oz / ol) * 0.8, 0, (ox / ol) * 0.8);
      }
      dispatched++;
    }
    if (centre.length) {
      modeActions.push({ kind: 'batch', t: now + mt.holdS, list: centre, b, mode, vy: -3.2, spread: 0.4 });
    }
  } else if (mode === 'CANTILEVER') {
    // Quadratic droop over 1.25 s with ZERO break, then root snap
    const mt = MODE_TIMING.CANTILEVER;
    audio.creak(Math.min(0.9, mt.waitS * 0.7));
    for (const p of targetList) {
      scheduledPieces.add(p);
      const dist = Math.max(0.5, (p.cx - hinge.hx) * hinge.nx + (p.cz - hinge.hz) * hinge.nz);
      modeActions.push({
        kind: 'droop', t0: now, dur: mt.waitS, p, b, mode,
        hx: hinge.hx, hz: hinge.hz, nx: hinge.nx, nz: hinge.nz,
        maxDroop: clamp(dist * 0.14, 0.25, 1.4),
      });
      dispatched++;
    }
  } else if (mode === 'ZIPPER') {
    // Travelling linear wave at 40 ms per station along major span axis
    const mt = MODE_TIMING.ZIPPER;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const p of targetList) {
      if (p.cx < minX) minX = p.cx; if (p.cx > maxX) maxX = p.cx;
      if (p.cz < minZ) minZ = p.cz; if (p.cz > maxZ) maxZ = p.cz;
    }
    const useX = (maxX - minX) >= (maxZ - minZ);
    const ox = hit ? hit.cx : b.lastX;
    const oz = hit ? hit.cz : b.lastZ;
    const sorted = targetList.slice().sort((a: any, c: any) => {
      const da = useX ? Math.abs(a.cx - ox) : Math.abs(a.cz - oz);
      const dc = useX ? Math.abs(c.cx - ox) : Math.abs(c.cz - oz);
      return da - dc;
    });
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      const delay = i * mt.stationS;
      if (delay < 0.005) release(p, rr(-0.4, 0.4), -2.4, rr(-0.4, 0.4), rr(-0.6, 0.6), 0, rr(-0.6, 0.6));
      else {
        scheduledPieces.add(p);
        modeActions.push({
          kind: 'release', t: now + delay, p, b, mode,
          vx: rr(-0.4, 0.4), vy: -2.6, vz: rr(-0.4, 0.4),
          wx: rr(-0.6, 0.6), wy: 0, wz: rr(-0.6, 0.6),
        });
      }
      dispatched++;
    }
  } else if (mode === 'DOMINO') {
    // Slender tall rigid rotation about base edge toward notched side (0.62 impact transfer)
    audio.creak(0.45);
    const fallX = (hit ? hit.cx - b.cx : b.lastX - b.cx) || hinge.nx;
    const fallZ = (hit ? hit.cz - b.cz : b.lastZ - b.cz) || hinge.nz;
    const fl = Math.hypot(fallX, fallZ) || 1;
    const tx = (fallX / fl) * 3.8 * (b.tip ?? 1);
    const tz = (fallZ / fl) * 3.8 * (b.tip ?? 1);
    if (targetList.length === 1) {
      release(targetList[0], tx * 0.5, -1.0, tz * 0.5, tz * 0.3, 0, -tx * 0.3);
    } else {
      const comp = makeCompound(targetList, 0, -0.35, 0, tx, tz);
      if (comp) comp.dominoTransfer = MODE_TIMING.DOMINO.momentumTransfer;
    }
    dispatched = targetList.length;
  } else if (mode === 'INSTABILITY') {
    // Lateral buckling kick FIRST (0.35 s sideways) before vertical drop
    const mt = MODE_TIMING.INSTABILITY;
    audio.creak(mt.lateralS);
    const ox = hit ? (b.cx - hit.cx) : 1;
    const oz = hit ? (b.cz - hit.cz) : 0;
    const ol = Math.hypot(ox, oz) || 1;
    for (const p of targetList) scheduledPieces.add(p);
    modeActions.push({
      kind: 'buckle', t0: now, dur: mt.lateralS, list: targetList.slice(), b, mode,
      kx: (ox / ol) * mt.kickSpeed, kz: (oz / ol) * mt.kickSpeed,
    });
    dispatched = targetList.length;
  } else {
    // SECTION: immediate clean severance
    for (const p of targetList) {
      release(p, rr(-0.6, 0.6), -1.8, rr(-0.6, 0.6), rr(-0.4, 0.4), 0, rr(-0.4, 0.4));
      dispatched++;
    }
  }

  // Dust, low-frequency mass shake (2-4 Hz handled in fx), rumble, and bus event
  if (dispatched > 0) {
    const m = MATERIALS[targetList[0].mat];
    fx.dust(b.cx, 1.5, b.cz, m.dust, Math.min(30, 4 + dispatched * 0.4), 6 + Math.sqrt(dispatched) * 1.5, 5, 3);
    fx.shakeAt(b.cx, 5, b.cz, dispatched * 4);
    fx.rumbleAdd(Math.min(0.9, dispatched / 220));
    if (m.snd === 'shatter') audio.shatter(dispatched);
    else audio.thump(clamp(dispatched / 80, 0.2, 0.7), m.snd === 'clang' ? 90 : 50);
    bus.emit('collapse_mode', { b, mode, count: dispatched, gen: b.gen, storeys: floors.size, hinge, report, hit });
  }
  checkDestroyed(b);
  return dispatched;
}

function stepModeActions() {
  const now = G.time;
  for (let i = modeActions.length - 1; i >= 0; i--) {
    const a = modeActions[i];
    if (a.kind === 'release') {
      if (now < a.t) continue;
      modeActions.splice(i, 1);
      scheduledPieces.delete(a.p);
      if (a.p.state === 0) {
        release(a.p, a.vx, a.vy, a.vz, a.wx, a.wy, a.wz);
        checkDestroyed(a.b);
      }
    } else if (a.kind === 'batch') {
      if (now < a.t) continue;
      modeActions.splice(i, 1);
      for (const p of a.list) {
        scheduledPieces.delete(p);
        if (p.state === 0) {
          release(p, rr(-a.spread, a.spread), a.vy, rr(-a.spread, a.spread), rr(-0.3, 0.3), 0, rr(-0.3, 0.3));
        }
      }
      checkDestroyed(a.b);
    } else if (a.kind === 'droop') {
      const u = clamp((now - a.t0) / a.dur, 0, 1);
      if (a.p.state !== 0) { scheduledPieces.delete(a.p); modeActions.splice(i, 1); continue; }
      const q = Math.pow(u, MODE_TIMING.CANTILEVER.droopPow); // quadratic droop with ZERO detachment during waitS
      if (u < 1) {
        if (!a.p.demoted) {
          const dy = -a.maxDroop * q;
          const tilt = q * 0.22;
          writeStaticOffset(a.p, dy, a.nz * tilt, -a.nx * tilt);
        }
        continue;
      }
      // Root snap at end of 1.25 s droop
      modeActions.splice(i, 1);
      scheduledPieces.delete(a.p);
      release(a.p, a.nx * 1.4, -3.2, a.nz * 1.4, a.nz * 1.2, 0, -a.nx * 1.2);
      audio.thump(0.35, 68);
      checkDestroyed(a.b);
    } else if (a.kind === 'hinge_hold') {
      const u = clamp((now - a.t0) / a.dur, 0, 1);
      const h = a.hinge;
      if (u < 1) {
        // Subtle rigid lean about hinge LINE during 600 ms hold - ZERO detachment!
        const ang = u * u * 0.11;
        for (const p of a.list) {
          if (p.state !== 0 || p.demoted) continue;
          const lever = Math.max(0, (p.cx - h.hx) * h.nx + (p.cz - h.hz) * h.nz);
          const height = Math.max(0, p.cy - h.hy);
          const dx = h.nx * (height * Math.sin(ang));
          const dz = h.nz * (height * Math.sin(ang));
          const dy = -lever * Math.sin(ang);
          writeStaticOffset(p, dy, h.nz * ang, -h.nx * ang, dx, dz);
        }
        continue;
      }
      // Hold finished -> spawn 900 ms wave releasing FAR from hinge first, hinge edge last
      modeActions.splice(i, 1);
      let maxD = 1;
      for (const p of a.list) {
        const d = Math.abs((p.cx - h.hx) * h.nx + (p.cz - h.hz) * h.nz);
        if (d > maxD) maxD = d;
      }
      for (const p of a.list) {
        if (p.state !== 0) { scheduledPieces.delete(p); continue; }
        const d = Math.abs((p.cx - h.hx) * h.nx + (p.cz - h.hz) * h.nz);
        const fracFar = clamp(d / maxD, 0, 1);
        const delay = (1 - fracFar) * a.travel;
        const speed = 2.4 + fracFar * 3.2;
        const vx = h.nx * speed, vz = h.nz * speed;
        const wx = h.nz * 0.85, wz = -h.nx * 0.85;
        if (delay < 0.015) {
          scheduledPieces.delete(p);
          release(p, vx, -2.0, vz, wx, 0, wz);
        } else {
          modeActions.push({ kind: 'release', t: now + delay, p, b: a.b, mode: a.mode, vx, vy: -2.0 - fracFar * 1.4, vz, wx, wy: 0, wz });
        }
      }
      checkDestroyed(a.b);
    } else if (a.kind === 'buckle') {
      const u = clamp((now - a.t0) / a.dur, 0, 1);
      if (u < 1) {
        // Lateral bow deflection before dropping
        const bow = Math.sin(u * Math.PI * 0.5) * 0.55;
        for (const p of a.list) {
          if (p.state !== 0 || p.demoted) continue;
          writeStaticOffset(p, 0, 0, 0, (a.kx / 4.2) * bow, (a.kz / 4.2) * bow);
        }
        continue;
      }
      modeActions.splice(i, 1);
      for (const p of a.list) {
        scheduledPieces.delete(p);
        if (p.state === 0) {
          release(p, a.kx, -0.8, a.kz, rr(-1.4, 1.4), 0, rr(-1.4, 1.4));
        }
      }
      checkDestroyed(a.b);
    }
  }
}

function checkDestroyed(b: any) {
  if (b.kind === 'bridge' && b.intact) {
    let deckUp = 0;
    for (const dp of b.deckPieces || []) if (dp.state === 0) deckUp++;
    if (b.deckPieces?.length && deckUp < b.deckPieces.length) {
      b.intact = false;
      b.destroyed = true;
      addStat('bridges');
      bus.emit('bridge_down', { b, bridgeId: b.bridgeId });
    }
    return;
  }
  if (b.destroyed || b.kind !== 'building' || b.landmark) return;
  const threshold = b.isGrandSpire ? (b.corePieces || 0) + (b.shellPieces || 0) * 0.22 : b.pieces.length * 0.22;
  if (b.standing <= threshold) {
    b.destroyed = true;
    addStat('buildings');
    const d = districtTotals[b.district];
    if (d) d.down++;
    bus.emit('building_down', { b, only: b.srcs });
    if (b.isGrandSpire) bus.emit('spire_hollowed', { b });
    if (b.srcs.size === 1 && b.srcs.has('quake')) unlock('quakeonly');
    if (d && d.total > 0 && d.down / d.total >= 0.9) { unlock('flatten'); bus.emit('flattened', { district: b.district }); }
    if (fx.addAftermath) fx.addAftermath(b.cx, b.cz, Math.min(18, Math.max(5, (b.maxX - b.minX) * 0.4)));
  }
}

export function updateDestruct() {
  for (let i = timers.length - 1; i >= 0; i--) {
    const t = timers[i];
    if (G.time < t.t) continue;
    timers.splice(i, 1);
    if (t.weakenBoost) {
      t.b.weaken = (t.b.weaken || 0) + t.weakenBoost;
      collapse(t.b);
      t.b.beat2 = false;
    } else {
      collapse(t.b);
    }
  }
  stepModeActions();
  const list = dirtyList.splice(0, dirtyList.length);
  for (const b of list) collapse(b);
}

// ---- falling debris damages what it lands on; DOMINO applies 0.62 transfer boost ----
let thumpT = 0;
let curtainT = 0;
function onFast(p: any, sp: number, t: any) {
  const prev = p.prevSp;
  const massKg = p.massKg || (p.mass || 0) * 1000;
  if (prev > 8 && sp < prev * 0.5 && massKg > 450) {
    const m = MATERIALS[p.mat];
    const footY = Math.max(t.y - p.hy, 0.25);
    if (W.puff > 0) {
      W.puff--;
      fx.dust(t.x, footY, t.z, m.dust, 3 + Math.min(5, Math.round(massKg / 5000)), 3, 3, 1.8);
    }
    // B2 delayed air-displacement dust curtain (110-180 ms) & B3 surface answer on heavy landings
    if (massKg >= 3500 && footY < 4.5 && G.real - curtainT > 0.22) {
      curtainT = G.real;
      const rad = Math.max(p.hx, p.hz) * 1.9;
      fx.dustCurtain(t.x, footY, t.z, m.dust, rad, massKg);
      fx.surfaceAnswer(t.x, t.z, rad);
    }
    if (G.real - thumpT > 0.07) {
      thumpT = G.real;
      audio.thump(clamp(massKg / 45000, 0.08, 0.52), 42 + rnd() * 28);
      if (audio.impactTail) audio.impactTail(p.mat, massKg);
    }
    // R3: Mass-driven settle camera impulse (80-140 ms latency, sqrt(mass))
    if (massKg >= 2000) fx.settleImpact(t.x, t.y, t.z, massKg);
    if (massKg > 12000) fx.shakeAt(t.x, t.y, t.z, (massKg / 1000) * sp * 0.45, 0.45, massKg);
  }
  if (sp > 7 && massKg > 1200 && G.time - p.hitCd > 0.15) {
    const rad = Math.max(p.hx, p.hy, p.hz) + 0.35;
    const transfer = p.b.lastMode === 'DOMINO' ? MODE_TIMING.DOMINO.momentumTransfer * 2.2 : 1.0;
    const e = 0.5 * p.mass * sp * sp * 0.012 * transfer;
    const debrisSrc = p.b.srcs.size === 1 && p.b.srcs.has('quake') ? 'quake' : 'debris';
    let hit = false;
    queryStanding(t.x, t.y, t.z, rad, (q) => {
      if (q.b !== p.b || G.time - p.t0 > 0.4) {
        damagePiece(q, e, debrisSrc, t.x, t.y, t.z, 0.35);
        hit = true;
      }
    });
    if (hit) p.hitCd = G.time;
    bus.emit('debris', { p, x: t.x, y: t.y, z: t.z, sp, e });
  }
}

// Rigid compound impact transfer (activates comp.dominoTransfer = 0.62 when a DOMINO tower strikes a neighbour)
function onCompoundImpact(comp: any, sp: number, t: any) {
  if (!comp || !comp.pieces?.length || sp < 4) return;
  const srcB = comp.pieces[0].b;
  const transfer = comp.dominoTransfer ? comp.dominoTransfer : (srcB?.lastMode === 'DOMINO' ? MODE_TIMING.DOMINO.momentumTransfer : 0.28);
  const rad = clamp(4 + Math.cbrt(Math.max(1, comp.mass)) * 1.15, 5, 22);
  const baseE = 0.5 * comp.mass * sp * sp * 0.008 * transfer;
  if (baseE < 5) return;
  const debrisSrc = srcB?.srcs?.size === 1 && srcB.srcs.has('quake') ? 'quake' : 'debris';
  queryStanding(t.x, t.y, t.z, rad, (q, d) => {
    if (q.b === srcB) return;
    const fall = Math.max(0.15, 1 - d / rad);
    damagePiece(q, baseE * fall, debrisSrc, t.x, t.y, t.z, 0.55);
  });
}

// ============================================================================
// v5.0 FIRE, HEAT & TIME (M6)
// Fixed 100 ms accumulator driven by RAW dt (tab-return clamped to 0.50 s)
// ============================================================================
function stepOneThermalTick(h: number) {
  const heatedThisTick = new Set<any>();

  // 1. Apply active emitters (heat source + conduction to touching AABB neighbours + convection up)
  for (let i = thermalEmitters.length - 1; i >= 0; i--) {
    const em = thermalEmitters[i];
    em.life -= h;
    if (em.y < 0.15 || em.life <= 0) {
      removeEmitterAt(i);
      continue;
    }
    const p = em.piece;
    if (!p || p.state !== 0) {
      removeEmitterAt(i);
      continue;
    }
    p.temp = Math.min(950, (p.temp || 20) + em.powerC * h);
    heatedThisTick.add(p);
    hotPieces.add(p);

    // Conduction to touching static neighbours + stronger upward convection
    const P = p.b.pieces;
    const up = p.up;
    for (let k = 0; k < up.length; k++) {
      const nb = P[up[k]];
      if (nb.state !== 0 || nb.moved) continue;
      if (p.temp > nb.temp) {
        nb.temp = Math.min(900, nb.temp + (p.temp - nb.temp) * 0.08 * h * 4);
        heatedThisTick.add(nb);
        hotPieces.add(nb);
      }
    }
    const side = p.side;
    for (let k = 0; k < side.length; k++) {
      const nb = P[side[k]];
      if (nb.state !== 0 || nb.moved) continue;
      if (p.temp > nb.temp) {
        nb.temp = Math.min(900, nb.temp + (p.temp - nb.temp) * 0.04 * h * 4);
        heatedThisTick.add(nb);
        hotPieces.add(nb);
      }
    }
  }

  // 2. Evaluate cooling (8.0 C/s), 4 thermal stages, spalling chips, monotonic cond ratchet, & failure
  const failed: any[] = [];
  hotPieces.forEach((p: any) => {
    if (p.state !== 0) { hotPieces.delete(p); return; }
    if (!heatedThisTick.has(p)) {
      p.temp = Math.max(20, (p.temp || 20) - STRUCT_CFG.COOL_RATE * h);
      if (p.temp <= 20.01) {
        p.temp = 20;
        hotPieces.delete(p);
        if (!p.demoted) setColor(p);
        return;
      }
    }

    const sm = p.structMat || toStructMat(p.mat);
    const stg = thermalStage(p.temp);

    // Indestructible pieces (landmarks / Grand Spire core) resist thermal degradation & spalling
    if (p.indestructible) {
      if (!p.demoted && stg >= 2) setColor(p);
      return;
    }

    // Stage 2: SPALLING (150-300 C, concrete/masonry surface chips at 4-12 Hz)
    if (stg >= 2 && (sm === 'CONCRETE' || sm === 'MASONRY')) {
      p._spallT = (p._spallT || 0) + h;
      const rateHz = stg === 2 ? 4 + ((p.temp - 150) / 150) * 8 : 10;
      const period = 1 / rateHz;
      if (p._spallT >= period) {
        p._spallT = 0;
        p.spall = Math.min(4, (p.spall || 0) + 0.06);
        totalSpallChips++;
        if (W.puff > 0 && !p.demoted) {
          W.puff--;
          fx.sparks(p.cx + rr(-p.hx, p.hx), p.cy + rr(-p.hy, p.hy), p.cz + rr(-p.hz, p.hz), 2, 7, 0xd8cfc4);
        }
        audio.spallPop();
      }
    }

    // Timber mass pyrolysis loss
    if (sm === 'TIMBER' && p.temp >= 220) {
      p.timberMass = Math.max(0, (p.timberMass ?? 1) - h * (0.018 + (p.temp - 220) * 0.00012));
    }

    // Monotonic strength -> condition ratchet: cond = Math.min(cond, k) - NEVER heals!
    const k = sm === 'TIMBER' ? Math.max(0, p.timberMass ?? 1) : strengthAt(p.mat, p.temp);
    const prevCond = p.cond ?? 1;
    p.cond = Math.min(prevCond, k);
    if (!p.demoted && (Math.abs(p.cond - prevCond) > 0.005 || stg >= 2)) {
      setColor(p);
      if (stg >= 3 && prevCond > 0.72 && p.cond <= 0.72) mesoDecals.spawnOnPiece(p, 2);
    }

    // Stage 4: FAILING thresholds (GLASS thermal shock 280 C, TIMBER <40% mass, structural cond <= 0.25)
    const shouldFail =
      !p.indestructible && (
        (sm === 'GLASS' && p.temp >= STRUCT_CFG.GLASS_SHOCK_C) ||
        (sm === 'TIMBER' && (p.timberMass ?? 1) <= 0.40) ||
        (p.cond <= 0.25 && p.temp >= STRUCT_CFG.STAGE_FAIL_LO)
      );
    if (shouldFail) failed.push(p);
  });

  for (const p of failed) {
    if (p.state !== 0) continue;
    totalThermalFailures++;
    p.dmg = 1;
    p.b.lastX = p.cx; p.b.lastZ = p.cz;
    p.b.lastHitPiece = p;
    p.b.srcs.add('fire');
    release(p, rr(-0.8, 0.8), 0.3, rr(-0.8, 0.8), rr(-0.6, 0.6), 0, rr(-0.6, 0.6));
    bus.emit('thermal_fail', { p, b: p.b, temp: p.temp });
  }
}

export function updateThermal(rawDt: number) {
  if (rawDt <= 0) return 0;
  // Clamp accumulated catch-up to 0.50 s on tab return (max 5 thermal ticks)
  thermalAcc = Math.min(thermalAcc + Math.min(rawDt, STRUCT_CFG.THERMAL_CATCHUP_MAX), STRUCT_CFG.THERMAL_CATCHUP_MAX);
  let ticks = 0;
  while (thermalAcc >= STRUCT_CFG.THERMAL_TICK) {
    thermalAcc -= STRUCT_CFG.THERMAL_TICK;
    stepOneThermalTick(STRUCT_CFG.THERMAL_TICK);
    ticks++;
  }
  return ticks;
}

// Ignite a specific structural piece directly (used by incendiary tool & tests)
export function ignitePiece(p: any, src = 'incendiary', powerC = 85, life = 35, chain = 1): FireEmitter | null {
  if (!p || p.state !== 0 || p.cy < 0.15) return null; // Appendix F: no fire underwater
  if (p.b && p.b.lod === 1) promoteBuilding(p.b);
  // Refresh existing emitter on same piece if present
  const existing = thermalEmitters.find((e) => e.piece === p);
  if (existing) {
    existing.life = Math.max(existing.life, life);
    existing.powerC = Math.max(existing.powerC, powerC);
    if (!existing.fxRef || !fx.fires.includes(existing.fxRef)) {
      existing.fxRef = fx.addFire(p.cx, p.cy, p.cz, p, src, { managed: true, life: existing.life });
      if (existing.fxRef) existing.fxRef.chain = existing.chain;
    } else {
      existing.fxRef.t = 0;
      existing.fxRef.life = Math.max(existing.fxRef.life, existing.life);
    }
    return existing;
  }
  // Constitutional 24-emitter cap: consume the OLDEST emitter (and its visual flame) when spawning #25
  if (thermalEmitters.length >= STRUCT_CFG.MAX_EMITTERS) {
    removeEmitterAt(0);
  }
  const fxRef = fx.addFire(p.cx, p.cy, p.cz, p, src, { managed: true, life });
  if (fxRef) fxRef.chain = chain;
  const em: FireEmitter = {
    id: nextEmitterId++,
    piece: p,
    x: p.cx, y: p.cy, z: p.cz,
    powerC,
    life,
    src,
    chain,
    spallAcc: 0,
    fxRef,
  };
  thermalEmitters.push(em);
  hotPieces.add(p);
  bus.emit('fire', { x: p.cx, z: p.cz, src, piece: p });
  return em;
}

// Extinguisher tool: removes heat & quenches active fires (thermal + visual); restores ZERO condition (V2 5.4 / V5 5.1)
export function extinguish(x: number, y: number, z: number, radius = 10, coolDropC = 240) {
  let quenched = 0, cooled = 0;
  for (let i = thermalEmitters.length - 1; i >= 0; i--) {
    const em = thermalEmitters[i];
    if (Math.hypot(em.x - x, em.y - y, em.z - z) <= radius) {
      removeEmitterAt(i);
      quenched++;
    }
  }
  // Also quench any standalone/unmanaged visual fires (e.g. lightning/volcano ground flames)
  quenched += fx.removeFiresInRadius(x, y, z, radius);
  hotPieces.forEach((p: any) => {
    if (Math.hypot(p.cx - x, p.cy - y, p.cz - z) <= radius) {
      p.temp = Math.max(20, (p.temp || 20) - coolDropC);
      // INVARIANT: p.cond and p.spall are NEVER raised by extinguishing!
      if (p.temp <= 20.01) { p.temp = 20; hotPieces.delete(p); }
      if (!p.demoted) setColor(p);
      cooled++;
    }
  });
  fx.dust(x, y + 0.5, z, 0xe4eef4, 12, 4.5, 4.5, 2.6);
  audio.whoosh(0.45, 1400, 0.22);
  return { quenched, cooled };
}

// Silent wave quench (used by tsunami wall passing across z); preserves monotonic cond ratchet
export function quenchWave(z: number, halfDepth: number, maxY: number) {
  let quenched = 0, cooled = 0;
  for (let i = thermalEmitters.length - 1; i >= 0; i--) {
    const em = thermalEmitters[i];
    if (Math.abs(em.z - z) <= halfDepth && em.y <= maxY) {
      removeEmitterAt(i);
      quenched++;
    }
  }
  quenched += fx.removeFiresInWave(z, halfDepth, maxY);
  hotPieces.forEach((p: any) => {
    if (Math.abs(p.cz - z) <= halfDepth && p.cy - p.hy <= maxY) {
      p.temp = 20;
      hotPieces.delete(p);
      if (!p.demoted) setColor(p);
      cooled++;
    }
  });
  return { quenched, cooled };
}

// Legacy fx.hooks callback for unmanaged visual fires only (managed emitters are ticked by stepOneThermalTick)
function burn(p: any, dt: number) {
  if (!p || p.state !== 0 || p.cy < 0.15 || p.indestructible) return;
  if (!thermalEmitters.some((e) => e.piece === p)) {
    p.temp = Math.min(850, (p.temp || 20) + dt * 45);
    hotPieces.add(p);
  }
}

export function ignite(x: number, y: number, z: number, src = 'fire', chain = 1) {
  if (y < 0.15) return null; // no fire underwater
  let best: any = null, bd = 1e9;
  const allowAny = src === 'incendiary' || src === 'fire_test';
  queryStanding(x, y, z, 6, (p, d) => {
    if ((allowAny || p.flam > 0) && d < bd) { bd = d; best = p; }
  });
  if (!best) {
    if (src === 'lightning' || src === 'volcano') {
      const f = fx.addFire(x, Math.max(0.2, y), z, null, src);
      if (f) f.chain = chain;
      return f;
    }
    return null;
  }
  return ignitePiece(best, src, src === 'incendiary' ? 95 : 65, 35, chain);
}

function spreadFire(f: any) {
  const cand: any[] = [];
  queryStanding(f.x, f.y, f.z, 9, (p) => { if (p.flam > 0 && p !== f.piece && p.cy >= 0.15) cand.push(p); });
  if (!cand.length || rnd() > 0.7) return;
  const p = cand[Math.floor(rnd() * cand.length)];
  const em = ignitePiece(p, f.src || 'fire', 65, 30, (f.chain || 1) + 1);
  if (em && f.src === 'lightning' && em.chain >= 3) unlock('secret_chain');
}

// ---- tools that attack specific structure ----
export function sliceAt(x: number, y: number, z: number, radius: number) {
  let n = 0;
  queryStanding(x, y, z, radius, (p) => {
    if (p.indestructible || p.tough === Infinity) return;
    if (Math.abs(p.cy - y) > p.hy + 0.7) return;
    p.b.sliced = G.time; p.b.lastX = x; p.b.lastZ = z;
    p.b.lastHitPiece = p;
    p.dmg = 1; p.cond = 0; p.cleanCut = true;
    p.b.srcs.add('blade');
    release(p, rr(-1.5, 1.5), rr(1, 3), rr(-1.5, 1.5), rr(-2, 2), rr(-2, 2), rr(-2, 2));
    n++;
  });
  if (n) { fx.sparks(x, y, z, 6, 16, 0xffe0a0); audio.ping(2600, 0.05); fx.dust(x, y, z, 0xb0b0b0, 3, 3, 3, 1); }
  return n;
}

let quakeAcc = 0;
export function quakeTick(dt: number, mag: number) {
  quakeAcc += dt;
  if (quakeAcc < 0.12) return;
  quakeAcc = 0;
  for (const b of W.buildings) {
    if (b.landmark || b.standing <= 0) continue;
    const P = b.pieces, tries = b.kind === 'building' ? 4 : 1;
    for (let k = 0; k < tries; k++) {
      const p = P[Math.floor(rnd() * P.length)];
      if (p.state !== 0) continue;
      const h = p.cy;
      damagePiece(p, mag * (0.1 + h * 0.017) * rr(0.4, 1.2), 'quake', b.cx, 0, b.cz, 0.12);
    }
    b.lastX = b.cx + rr(-1, 1); b.lastZ = b.cz + rr(-1, 1);
  }
}

export function dynamicInRadius(x: number, y: number, z: number, radius: number, cb: (body: any, col: any) => void, excludeBody?: any) {
  const R = phys.R; stampB++;
  const exclB = excludeBody && phys.world.bodies.contains(excludeBody.handle) ? excludeBody : undefined;
  phys.world.intersectionsWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(radius), (col: any) => {
    const body = col.parent();
    if (!body || !body.isDynamic() || _st.get(body.handle) === stampB) return true;
    _st.set(body.handle, stampB); cb(body, col); return true;
  }, R.QueryFilterFlags.EXCLUDE_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DYNAMIC, undefined, exclB);
  if (_st.size > 4000) _st.clear();
}
export { setRaw };
