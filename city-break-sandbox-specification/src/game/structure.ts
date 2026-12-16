// v5.0 Structural Failure-Mode Engine, Upward Root-Identity Flood Fill, Thermal Strength Curves,
// Prediction Ghost, Cutaway Palette, Error Ring, and 200 ms Hesitation Clock.
// INVARIANT: THE MODE IS CHOSEN BY THE SUPPORT PATTERN, NEVER BY THE TOOL.

export const STRUCT_CFG = {
  CONTACT_TOL: 0.05,          // m (geometric AABB overlap tolerance; expanded only to exact piece join)
  GRAPH_EPS: 0.09,            // m (matches existing city piece placement seams)
  DT_CLAMP: 0.10,             // s (tab-return safety cap)
  THERMAL_TICK: 0.10,         // s (10 Hz fixed accumulator on raw dt)
  THERMAL_CATCHUP_MAX: 0.50,  // s (max 5 thermal catch-up ticks after tab switch)
  COOL_RATE: 8.0,             // C/s (600 C -> 20 C in 72.5 s)
  STAGE_SPALL_LO: 150,        // C
  STAGE_SPALL_HI: 300,        // C
  STAGE_WEAK_LO: 300,         // C
  STAGE_FAIL_LO: 500,         // C
  GLASS_SHOCK_C: 280,         // C (thermal shock shatter)
  MAX_AWAKE: 1200,            // constitutional awake cap (sleep oldest first)
  MAX_EMITTERS: 24,           // consume oldest emitter at cap
  MAX_PARTICLES: 6,
  MAX_DECALS: 2000,
  MAX_GEN: 3,                 // max cascade generations per building (enforced at classify time)
  ROOT_SET_CAP: 8,            // distinct root IDs retained per piece
  FILL_HZ_ACTIVE: 10,
  FILL_HZ_OTHER: 2,
  REBUILD_MIN_INTERVAL: 0.20, // s (lazy contact graph rebuild guard)
  TIME_HOLD: 0.20,            // s hesitation hold at collapse onset
  TIME_HOLD_SCALE: 0.85,      // hesitation time scale
  TIME_RAMP: 0.20,            // s linear return to 1.0
  PREDICT_GHOST_MS: 300,
  IMPACT_SOUND_CAP: 8,        // /s (drop above cap, never delay)
  MASS_VOICE_DIVISOR: 180,    // piece count for full mass-voice gain
  QUIET_AFTER: 0.80,          // s ambient drop after major settle
} as const;

export const MODE_TIMING = {
  PANCAKE:     { stagger0: 0.06, staggerStep: 0.02, staggerMax: 0.12, hDamp: 0.15, settle: 0.60 },
  LEAN_TO:     { holdS: 0.60, travelS: 0.90, stretch: 0.12 },
  V_FRAME:     { centreBias: 1.0, edgeBias: 0.22 },
  A_FRAME:     { holdS: 0.45 },
  CANTILEVER:  { waitS: 1.25, droopPow: 2.0 },
  ZIPPER:      { stationS: 0.04, stationMaxS: 0.06 },
  DOMINO:      { momentumTransfer: 0.62 },
  INSTABILITY: { lateralS: 0.35, kickSpeed: 4.2 },
  SECTION:     { immediate: true },
} as const;

export type FailureMode =
  | 'NONE'
  | 'PANCAKE'
  | 'LEAN_TO'
  | 'V_FRAME'
  | 'A_FRAME'
  | 'CANTILEVER'
  | 'ZIPPER'
  | 'DOMINO'
  | 'INSTABILITY'
  | 'SECTION';

export const ALL_MODES: FailureMode[] = [
  'PANCAKE', 'LEAN_TO', 'V_FRAME', 'A_FRAME', 'CANTILEVER',
  'ZIPPER', 'DOMINO', 'INSTABILITY', 'SECTION',
];

export const ROLE = {
  COLUMN: 0,
  BEARING_WALL: 1,
  SLAB: 2,
  CORE: 3,
  FRAME: 4,
} as const;

export const ROLE_NAME = ['COLUMN', 'BEARING_WALL', 'SLAB', 'CORE', 'FRAME'] as const;

// Distinct hue AND luminance so every role remains legible even in greyscale / colour-blind viewing
export const ROLE_RGB: [number, number, number][] = [
  [0.92, 0.24, 0.18], // 0 COLUMN       - vivid vermilion (mid-dark)
  [0.93, 0.68, 0.16], // 1 BEARING_WALL - amber gold (bright)
  [0.24, 0.44, 0.66], // 2 SLAB         - steel blue (dark-mid)
  [0.88, 0.97, 0.98], // 3 CORE         - pale cyan-white (very bright)
  [0.58, 0.34, 0.86], // 4 FRAME        - violet (mid)
];
export const UNSUPPORTED_RGB: [number, number, number] = [1.0, 0.18, 0.86];
export const GHOST_RGB: [number, number, number] = [1.0, 0.92, 0.22];

// ---- Always-on Error Ring (I-3): invisible until triggered, last 3 exceptions ----
export const ERRORS: string[] = [];
const _errSubs = new Set<() => void>();
let _ringInstalled = false;

export function fault(msg: any, where = '?') {
  const line = `${where}: ${String(msg && msg.message ? msg.message : msg)}`;
  ERRORS.push(line);
  if (ERRORS.length > 3) ERRORS.shift();
  _errSubs.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
}

export function onErrorRing(fn: () => void) {
  _errSubs.add(fn);
  return () => { _errSubs.delete(fn); };
}

export function clearErrorRing() {
  ERRORS.length = 0;
  _errSubs.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
}

export function installErrorRing() {
  if (_ringInstalled || typeof window === 'undefined') return;
  _ringInstalled = true;
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('error', (e: any) => {
      fault(e?.message || 'error', e?.lineno ? `line ${e.lineno}` : 'window');
    });
    window.addEventListener('unhandledrejection', (e: any) => {
      fault(e?.reason || 'rejection', 'promise');
    });
  }
}

const _deadSys = new Set<string>();
export function guardedTick(name: string, fn: () => void) {
  if (_deadSys.has(name)) return;
  try {
    fn();
  } catch (e) {
    _deadSys.add(name);
    fault(e, `tick:${name}`);
  }
}
export function resetGuardedSystems() { _deadSys.clear(); }

// ---- v5.0 + v6.0 Generalised Collapse Hesitation Clock (raw clamped dt only, never nested) ----
// When massKg is omitted, uses the canonical 200 ms hold. When massKg is passed:
// below 6,000 kg earns nothing; above 6,000 kg scales linearly from 120 ms to 250 ms.
export const HESITATION = {
  scale: 1.0,
  holdT: 0,
  holdDur: STRUCT_CFG.TIME_HOLD as number,
  rampT: STRUCT_CFG.TIME_RAMP as number,
  active: false,
  triggers: 0,
  lastMassKg: 0,
};

export function triggerHesitation(massKg?: number) {
  // Never nest overlapping time scales (V6 6.7 rule 2)
  if (HESITATION.active) return false;
  let holdDur: number = STRUCT_CFG.TIME_HOLD;
  if (typeof massKg === 'number' && Number.isFinite(massKg)) {
    if (massKg < 6000) return false; // below threshold (cladding / single pane) earns zero hesitation
    const t = Math.max(0, Math.min(1, (massKg - 6000) / 80000));
    holdDur = 0.12 + 0.13 * t; // 120 ms .. 250 ms
    HESITATION.lastMassKg = massKg;
  } else {
    HESITATION.lastMassKg = 0;
  }
  HESITATION.active = true;
  HESITATION.scale = STRUCT_CFG.TIME_HOLD_SCALE;
  HESITATION.holdT = 0;
  HESITATION.holdDur = holdDur;
  HESITATION.rampT = -1;
  HESITATION.triggers++;
  return true;
}

export function updateHesitation(rawDt: number): number {
  if (!HESITATION.active) { HESITATION.scale = 1.0; return 1.0; }
  const dt = Math.max(0, Math.min(rawDt, STRUCT_CFG.DT_CLAMP));
  if (HESITATION.rampT < 0) {
    HESITATION.holdT += dt;
    HESITATION.scale = STRUCT_CFG.TIME_HOLD_SCALE;
    if (HESITATION.holdT >= HESITATION.holdDur) HESITATION.rampT = 0;
  } else if (HESITATION.rampT < STRUCT_CFG.TIME_RAMP) {
    HESITATION.rampT += dt;
    const a = Math.min(1, HESITATION.rampT / STRUCT_CFG.TIME_RAMP);
    HESITATION.scale = STRUCT_CFG.TIME_HOLD_SCALE + (1.0 - STRUCT_CFG.TIME_HOLD_SCALE) * a;
  } else {
    HESITATION.scale = 1.0;
    HESITATION.active = false;
  }
  return HESITATION.scale;
}

export function resetHesitation() {
  HESITATION.scale = 1.0;
  HESITATION.holdT = 0;
  HESITATION.holdDur = STRUCT_CFG.TIME_HOLD;
  HESITATION.rampT = STRUCT_CFG.TIME_RAMP;
  HESITATION.active = false;
  HESITATION.lastMassKg = 0;
}

// ---- Thermal Strength Curves (V5 5.1 - strictly monotone non-increasing) ----
export type StructMat = 'CONCRETE' | 'STEEL' | 'MASONRY' | 'TIMBER' | 'GLASS';

export const THERMAL_CURVES: Record<'CONCRETE' | 'STEEL' | 'MASONRY', [number, number][]> = {
  CONCRETE: [[20, 1.00], [300, 0.80], [500, 0.55], [600, 0.45], [700, 0.35], [800, 0.25]],
  STEEL:    [[20, 1.00], [400, 1.00], [500, 0.75], [600, 0.50], [700, 0.25], [800, 0.15]],
  MASONRY:  [[20, 1.00], [300, 0.90], [500, 0.65], [700, 0.35], [800, 0.20], [900, 0.10]],
};

export function toStructMat(matKey: string): StructMat {
  if (matKey === 'steel' || matKey === 'metal' || matKey === 'iron') return 'STEEL';
  if (matKey === 'brick' || matKey === 'masonry' || matKey === 'stone') return 'MASONRY';
  if (matKey === 'wood' || matKey === 'leaf' || matKey === 'timber') return 'TIMBER';
  if (matKey === 'glass') return 'GLASS';
  return 'CONCRETE';
}

export function strengthAt(matKey: string, tempC: number): number {
  const sm = toStructMat(matKey);
  if (sm === 'GLASS') return tempC >= STRUCT_CFG.GLASS_SHOCK_C ? 0.0 : 1.0;
  if (sm === 'TIMBER') {
    // Fallback curve when timber mass isn't tracked separately
    if (tempC <= 150) return 1.0;
    if (tempC >= 500) return 0.15;
    return 1.0 - ((tempC - 150) / 350) * 0.85;
  }
  const curve = THERMAL_CURVES[sm];
  if (tempC <= curve[0][0]) return curve[0][1];
  const last = curve[curve.length - 1];
  if (tempC >= last[0]) return last[1];
  for (let i = 0; i < curve.length - 1; i++) {
    const [t0, s0] = curve[i], [t1, s1] = curve[i + 1];
    if (tempC >= t0 && tempC <= t1) {
      const u = (tempC - t0) / (t1 - t0);
      return s0 + (s1 - s0) * u;
    }
  }
  return last[1];
}

export function thermalStage(tempC: number): 0 | 1 | 2 | 3 | 4 {
  if (tempC <= 35) return 0;
  if (tempC < STRUCT_CFG.STAGE_SPALL_LO) return 1; // HEATING
  if (tempC < STRUCT_CFG.STAGE_WEAK_LO) return 2;  // SPALLING (150-300 C)
  if (tempC < STRUCT_CFG.STAGE_FAIL_LO) return 3;  // WEAKENING (300-500 C)
  return 4;                                         // FAILING (500+ C)
}

export const STAGE_NAME = ['AMBIENT', 'HEATING', 'SPALLING', 'WEAKENING', 'FAILING'] as const;

// Deterministic 5-role classification when a building generator did not pass an explicit role
export function inferRole(b: any, p: any): number {
  if (typeof p.role === 'number' && p.role >= 0 && p.role <= 4) return p.role;
  const sx = p.hx * 2, sy = p.hy * 2, sz = p.hz * 2;
  const horizMax = Math.max(sx, sz);
  const horizMin = Math.min(sx, sz);
  if (p.indestructible && b.isGrandSpire) return ROLE.CORE;
  if (p.kind === 'core' || p.kind === 'shaft') return ROLE.CORE;
  if (p.kind === 'bridge_deck' || p.kind === 'slab') return ROLE.SLAB;
  if (p.kind === 'beam' || p.kind === 'brace' || p.kind === 'truss' || p.kind === 'arch') return ROLE.FRAME;
  if (p.kind === 'pier' || p.kind === 'column' || p.kind === 'pillar' || p.kind === 'leg') return ROLE.COLUMN;
  // Thin horizontal plates are slabs
  if (sy <= 0.85 && horizMin >= 1.4 && horizMax >= sy * 2.2) return ROLE.SLAB;
  // Steel / bridge frame structures
  if ((b.kind === 'bridge' || p.mat === 'steel') && p.needs && p.needs.length > 0) return ROLE.FRAME;
  // Cylinders / slender vertical elements are columns
  if (p.shape === 1 && sy >= sx * 0.9) return ROLE.COLUMN;
  if (sy > horizMax * 1.35 && horizMax <= 2.4) return ROLE.COLUMN;
  // Interior central shafts in tall buildings are CORE
  const bw = Math.max(1, (b.maxX - b.minX) || 16);
  const bd = Math.max(1, (b.maxZ - b.minZ) || 16);
  if (sy >= 1.5 && b.top >= 18 && Math.abs(p.cx - b.cx) < bw * 0.22 && Math.abs(p.cz - b.cz) < bd * 0.22) {
    return ROLE.CORE;
  }
  // Thin vertical plane = BEARING_WALL
  if (sy >= 1.0 && horizMin <= 1.25 && horizMax >= horizMin * 1.6) return ROLE.BEARING_WALL;
  // Slender horizontal girder = FRAME
  if (horizMax >= horizMin * 2.5 && horizMax >= sy * 1.8) return ROLE.FRAME;
  return ROLE.BEARING_WALL;
}

export function tagBuildingRoles(b: any) {
  const P = b.pieces;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    p.role = inferRole(b, p);
    p.structMat = toStructMat(p.mat);
    if (p.cond === undefined) p.cond = 1.0;
    if (p.temp === undefined) p.temp = 20.0;
    if (p.spall === undefined) p.spall = 0;
    if (p.timberMass === undefined) p.timberMass = 1.0;
    if (p.moved === undefined) p.moved = false;
    if (!p.roots) p.roots = [];
    p.hops = 0x7fffffff;
    p.prevHops = 0x7fffffff;
    p.prevRootsKey = '';
    p.supported = false;
    p.loadAbove = 0;
    p.rootGroup = 0;
  }
  if (b.gen === undefined) b.gen = 0;
  if (b.lastMode === undefined) b.lastMode = 'NONE';
  if (b.lastReport === undefined) b.lastReport = '';
  assignRootGroups(b);
}

// Group foundation pieces by structural line (CORE / N / S / E / W / interior columns)
// so removing one bearing wall yields a single distinguishable surviving root ID (<= 8 cap).
export function assignRootGroups(b: any) {
  const P = b.pieces;
  const cx = b.cx, cz = b.cz;
  const hw = Math.max(1, (b.maxX - b.minX) * 0.5);
  const hd = Math.max(1, (b.maxZ - b.minZ) * 0.5);
  const used = new Map<string, number>();
  let nextId = 1;
  const getId = (label: string) => {
    let id = used.get(label);
    if (!id) {
      id = Math.min(STRUCT_CFG.ROOT_SET_CAP, nextId++);
      used.set(label, id);
    }
    return id;
  };
  b.rootLabels = {} as Record<number, string>;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    if (!p.root || p.cladding) { p.rootGroup = 0; continue; }
    // Explicit rootTag wins (used by signature archetypes for crisp N/S/E/W/CORE naming)
    let label = p.rootTag || '';
    if (!label) {
      const dx = p.cx - cx, dz = p.cz - cz;
      const nx = dx / hw, nz = dz / hd;
      if (p.role === ROLE.CORE || (Math.abs(nx) < 0.32 && Math.abs(nz) < 0.32)) {
        label = 'core';
      } else if (Math.abs(nz) >= Math.abs(nx)) {
        label = nz < 0 ? 'north' : 'south';
      } else {
        label = nx < 0 ? 'west' : 'east';
      }
    }
    const gid = getId(label);
    p.rootGroup = gid;
    if (!b.rootLabels[gid]) b.rootLabels[gid] = label;
  }
}

// Pure geometric AABB overlap check (Rule 1: NEVER ask physics engine for structural contacts)
export function aabbTouch(a: any, b: any, tol: number): boolean {
  return Math.abs(a.cx - b.cx) <= a.hx + b.hx + tol &&
         Math.abs(a.cy - b.cy) <= a.hy + b.hy + tol &&
         Math.abs(a.cz - b.cz) <= a.hz + b.hz + tol;
}

export function buildContactGraph(b: any, tol = STRUCT_CFG.GRAPH_EPS): number {
  const P = b.pieces, n = P.length;
  for (let i = 0; i < n; i++) {
    const p = P[i];
    if (!p.nb) p.nb = []; else p.nb.length = 0;
  }
  let edges = 0;
  for (let i = 0; i < n; i++) {
    const a = P[i];
    if (a.state !== 0 || a.moved) continue;
    for (let j = i + 1; j < n; j++) {
      const c = P[j];
      if (c.state !== 0 || c.moved) continue;
      if (!aabbTouch(a, c, tol)) continue;
      a.nb.push(j);
      c.nb.push(i);
      edges++;
    }
  }
  b.avgDegree = n > 0 ? +(2 * edges / n).toFixed(2) : 0;
  b.graphEdges = edges;
  return b.avgDegree;
}

function needsOK(_P: any[], p: any, active: Uint8Array): boolean {
  const req = p.needs;
  if (!req) return true;
  for (let k = 0; k < req.length; k++) if (!active[req[k]]) return false;
  return true;
}

const INF = 0x7fffffff;

// Upward BFS Flood Fill keeping DISTINCT root identities (capped at ROOT_SET_CAP = 8).
// Rule 2 enforced: moved pieces contribute ZERO load paths.
export function floodFillBuilding(b: any, spanLimitOverride?: number) {
  const P = b.pieces, n = P.length;
  const L = Math.max(0, spanLimitOverride !== undefined ? spanLimitOverride : (b.L ?? 1) - (b.weaken || 0));
  const active = new Uint8Array(n);
  const lateral = new Float32Array(n);
  let hasNeeds = false;

  for (let i = 0; i < n; i++) {
    const p = P[i];
    p.prevHops = p.hops;
    p.prevRootsKey = p.roots.length ? p.roots.join(',') : '';
    if (p.state === 0 && !p.moved) active[i] = 1;
    if (p.needs) hasNeeds = true;
  }

  for (let pass = 0; pass < 8; pass++) {
    const queue: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = P[i];
      p.roots.length = 0;
      p.hops = INF;
      p.supported = false;
      p.loadAbove = 0;
      lateral[i] = 1e9;
      if (active[i] && p.root && needsOK(P, p, active)) {
        if (p.cladding) {
          // Cladding attaches decoratively only; zero structural root ID, never propagates load
          p.supported = true;
          p.hops = 0;
        } else {
          const rid = p.rootGroup || (i + 1);
          p.roots.push(rid);
          p.hops = 0;
          p.supported = true;
          lateral[i] = 0;
          queue.push(i);
        }
      }
    }

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const c = P[cur];
      const latC = lateral[cur];

      // 1. Direct UPWARD bearing transfers (cost +0 lateral, +1 hop)
      const upList = c.up;
      for (let k = 0; k < upList.length; k++) {
        const j = upList[k];
        if (!active[j]) continue;
        const nb = P[j];
        if (nb.moved || nb.state !== 0) continue; // Rule 2
        if (!needsOK(P, nb, active)) continue;
        let gained = false;
        for (let r = 0; r < c.roots.length; r++) {
          const rid = c.roots[r];
          if (nb.roots.length < STRUCT_CFG.ROOT_SET_CAP && nb.roots.indexOf(rid) < 0) {
            nb.roots.push(rid);
            gained = true;
          }
        }
        if (c.hops + 1 < nb.hops) { nb.hops = c.hops + 1; gained = true; }
        if (latC < lateral[j]) { lateral[j] = latC; gained = true; }
        if (gained) {
          nb.supported = true;
          queue.push(j);
        }
      }

      // 2. Same-storey lateral span transfer (capped by building span limit L)
      const nextLat = latC + 1;
      if (nextLat <= L) {
        const sideList = c.side;
        for (let k = 0; k < sideList.length; k++) {
          const j = sideList[k];
          if (!active[j]) continue;
          const nb = P[j];
          if (nb.moved || nb.state !== 0) continue; // Rule 2
          if (c.cladding) continue;                 // Cladding cannot support structure
          if (!needsOK(P, nb, active)) continue;
          let gained = false;
          for (let r = 0; r < c.roots.length; r++) {
            const rid = c.roots[r];
            if (nb.roots.length < STRUCT_CFG.ROOT_SET_CAP && nb.roots.indexOf(rid) < 0) {
              nb.roots.push(rid);
              gained = true;
            }
          }
          if (c.hops + 1 < nb.hops) { nb.hops = c.hops + 1; gained = true; }
          if (nextLat < lateral[j]) { lateral[j] = nextLat; gained = true; }
          if (gained) {
            nb.supported = true;
            queue.push(j);
          }
        }
      }
    }

    if (!hasNeeds) break;
    let dropped = false;
    for (let i = 0; i < n; i++) {
      if (active[i] && (!P[i].supported || lateral[i] > L)) { active[i] = 0; dropped = true; }
    }
    if (!dropped) break;
  }

  // Sort each root list for deterministic key comparison
  const U: any[] = [];
  const inU = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = P[i];
    if (p.roots.length > 1) p.roots.sort((a: number, c: number) => a - c);
    if (p.state === 0 && !p.moved && !p.indestructible && !p.cladding && p.roots.length === 0) {
      U.push(p);
      inU[i] = 1;
    }
  }

  // L = still-supported standing structural pieces adjacent to U; R = distinct root IDs reached by L
  const Lset: any[] = [];
  const seenL = new Uint8Array(n);
  const Rset = new Set<number>();
  for (let i = 0; i < U.length; i++) {
    const u = U[i];
    const checkAdj = (j: number) => {
      if (seenL[j] || inU[j]) return;
      const o = P[j];
      if (o.state === 0 && !o.moved && !o.cladding && o.roots.length > 0) {
        seenL[j] = 1;
        Lset.push(o);
        for (let r = 0; r < o.roots.length; r++) Rset.add(o.roots[r]);
      }
    };
    const nb = u.nb && u.nb.length ? u.nb : null;
    if (nb) { for (let k = 0; k < nb.length; k++) checkAdj(nb[k]); }
    else {
      for (let k = 0; k < u.side.length; k++) checkAdj(u.side[k]);
      for (let k = 0; k < u.up.length; k++) checkAdj(u.up[k]);
    }
  }

  // Track simple load-above count for diegetic stress creak
  for (let i = 0; i < n; i++) {
    const p = P[i];
    if (p.state !== 0 || !p.supported) continue;
    for (let k = 0; k < p.up.length; k++) {
      if (P[p.up[k]].state === 0) p.loadAbove++;
    }
  }

  const R = Array.from(Rset).sort((a, c) => a - c);
  b.lastFillU = U.length;
  b.lastFillR = R;
  return { U, L: Lset, R };
}

// Compute hinge LINE between unsupported cluster U and surviving adjacent boundary L
export function computeHingeLine(U: any[], L: any[], b: any) {
  let ux = 0, uy = 0, uz = 0, um = 0;
  for (const p of U) { const m = p.mass || 1; ux += p.cx * m; uy += p.cy * m; uz += p.cz * m; um += m; }
  if (um > 0) { ux /= um; uy /= um; uz /= um; }

  let lx = b.cx, ly = b.minY, lz = b.cz;
  let dirX = 1, dirZ = 0;
  if (L.length > 0) {
    let sx = 0, sy = 0, sz = 0;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const p of L) {
      sx += p.cx; sy += p.cy; sz += p.cz;
      if (p.cx < minX) minX = p.cx; if (p.cx > maxX) maxX = p.cx;
      if (p.cz < minZ) minZ = p.cz; if (p.cz > maxZ) maxZ = p.cz;
    }
    lx = sx / L.length; ly = sy / L.length; lz = sz / L.length;
    const spanX = maxX - minX, spanZ = maxZ - minZ;
    if (spanX >= spanZ) { dirX = 1; dirZ = 0; } else { dirX = 0; dirZ = 1; }
  }
  // Outward normal pointing from hinge line toward unsupported centroid U
  let nx = ux - lx, nz = uz - lz;
  // Project orthogonal to hinge line direction
  const dot = nx * dirX + nz * dirZ;
  nx -= dot * dirX; nz -= dot * dirZ;
  const nl = Math.hypot(nx, nz);
  if (nl > 1e-4) { nx /= nl; nz /= nl; }
  else { nx = -dirZ; nz = dirX; }
  // Ensure consistent fallback axis using line perpendicular to (nx, nz)
  dirX = -nz; dirZ = nx;
  return {
    hx: lx, hy: ly, hz: lz,
    dirX, dirZ,
    nx, nz,
    ux, uy, uz,
    lever: Math.max(1, nl),
    mass: um,
  };
}

// Check if surviving adjacent pieces L lie predominantly off-centre on ONE side of U's centroid
function isOnOneSide(U: any[], L: any[]): boolean {
  if (L.length === 0 || U.length === 0) return false;
  let ux = 0, uz = 0;
  for (const p of U) { ux += p.cx; uz += p.cz; }
  ux /= U.length; uz /= U.length;
  let sx = 0, sz = 0;
  for (const p of L) { sx += p.cx - ux; sz += p.cz - uz; }
  const meanLen = Math.hypot(sx / L.length, sz / L.length);
  if (meanLen < 1.2) return false; // L surrounds or sits right at U's centre (e.g. central CORE -> A_FRAME)
  const len = Math.hypot(sx, sz);
  const ax = sx / len, az = sz / len;
  let sameSide = 0;
  for (const p of L) {
    if ((p.cx - ux) * ax + (p.cz - uz) * az >= -0.5) sameSide++;
  }
  return sameSide / L.length >= 0.85;
}

function coversFullPlate(b: any, U: any[]): boolean {
  const bw = Math.max(1, b.maxX - b.minX);
  const bd = Math.max(1, b.maxZ - b.minZ);
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of U) {
    if (p.cx - p.hx < minX) minX = p.cx - p.hx;
    if (p.cx + p.hx > maxX) maxX = p.cx + p.hx;
    if (p.cz - p.hz < minZ) minZ = p.cz - p.hz;
    if (p.cz + p.hz > maxZ) maxZ = p.cz + p.hz;
  }
  return (maxX - minX) >= bw * 0.78 && (maxZ - minZ) >= bd * 0.78;
}

function isMidSpanPiece(b: any, p: any): boolean {
  if (!p) return false;
  const hw = Math.max(1, (b.maxX - b.minX) * 0.5);
  const hd = Math.max(1, (b.maxZ - b.minZ) * 0.5);
  const rx = Math.abs(p.cx - b.cx) / hw;
  const rz = Math.abs(p.cz - b.cz) / hd;
  return (rx < 0.45 && rz < 0.45) || ((p.role === ROLE.SLAB || p.role === ROLE.FRAME) && (rx < 0.42 || rz < 0.42));
}

function endsHoldAround(U: any[], L: any[]): boolean {
  if (L.length < 2 || U.length === 0 || isOnOneSide(U, L)) return false;
  let ux = 0, uz = 0;
  for (const p of U) { ux += p.cx; uz += p.cz; }
  ux /= U.length; uz /= U.length;
  let hasNegX = false, hasPosX = false, hasNegZ = false, hasPosZ = false;
  for (const p of L) {
    const dx = p.cx - ux, dz = p.cz - uz;
    if (dx < -1.0) hasNegX = true;
    if (dx > 1.0) hasPosX = true;
    if (dz < -1.0) hasNegZ = true;
    if (dz > 1.0) hasPosZ = true;
  }
  return (hasNegX && hasPosX) || (hasNegZ && hasPosZ);
}

function centreStillHolds(b: any, L: any[]): boolean {
  const hw = Math.max(1, (b.maxX - b.minX) * 0.5);
  const hd = Math.max(1, (b.maxZ - b.minZ) * 0.5);
  for (const p of L) {
    if (p.role === ROLE.CORE) return true;
    if (Math.abs(p.cx - b.cx) < hw * 0.36 && Math.abs(p.cz - b.cz) < hd * 0.36 && p.state === 0) return true;
  }
  return false;
}

function isOverhangingCantilever(U: any[], L: any[]): boolean {
  if (U.length === 0 || L.length === 0) return false;
  let minY = 1e9, maxY = -1e9;
  for (const p of U) {
    if (p.cy - p.hy < minY) minY = p.cy - p.hy;
    if (p.cy + p.hy > maxY) maxY = p.cy + p.hy;
  }
  const heightSpan = maxY - minY;
  // Must be a single thin elevated overhang (>= 2.2 m clear air under, <= 4.5 m vertical depth)
  if (minY < 2.2 || heightSpan > 4.5) return false;
  const horizFlats = U.filter((p) => p.role === ROLE.SLAB || p.role === ROLE.FRAME || p.isCantilever).length;
  return (horizFlats / U.length >= 0.5) && isOnOneSide(U, L);
}

function failureFrontIsLine(U: any[]): boolean {
  if (U.length < 3) return false;
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of U) {
    if (p.cx - p.hx < minX) minX = p.cx - p.hx;
    if (p.cx + p.hx > maxX) maxX = p.cx + p.hx;
    if (p.cz - p.hz < minZ) minZ = p.cz - p.hz;
    if (p.cz + p.hz > maxZ) maxZ = p.cz + p.hz;
    if (p.cy - p.hy < minY) minY = p.cy - p.hy;
    if (p.cy + p.hy > maxY) maxY = p.cy + p.hy;
  }
  const sx = maxX - minX, sz = maxZ - minZ, sy = maxY - minY;
  const maj = Math.max(sx, sz), min = Math.max(0.5, Math.min(sx, sz));
  return maj / min >= 2.8 && maj >= 12 && sy <= maj * 0.7;
}

function findBracingInstability(b: any): any[] {
  const out: any[] = [];
  for (const p of b.pieces) {
    if (p.state !== 0 || p.moved || !p.supported) continue;
    if (p.prevHops === INF || p.prevHops === p.hops) continue;
    const curKey = p.roots.join(',');
    if (p.prevRootsKey && curKey === p.prevRootsKey && p.hops > p.prevHops) {
      if (p.role === ROLE.FRAME || p.role === ROLE.COLUMN) out.push(p);
    }
  }
  return out;
}

function isTallSlender(b: any): boolean {
  const bw = Math.max(1, b.maxX - b.minX);
  const bd = Math.max(1, b.maxZ - b.minZ);
  const baseMin = Math.min(bw, bd);
  const h = Math.max(1, b.top - b.minY);
  // Documented aspect-ratio tie-break (V0 2.7): slender building height / minBase >= 2.6 favours DOMINO overturning
  return h / baseMin >= 2.6;
}

// ============================================================================
// ORDERED STRUCTURAL CLASSIFIER (V2 3.4 / V6 6.5)
// Takes ONLY support-graph results (U, L, R) and geometric attributes of the
// removed piece. NEVER inspects tool/armoury IDs or building names.
// ============================================================================
export function classifyFailure(
  b: any,
  U: any[],
  L: any[],
  R: number[],
  hitPiece?: any
): { mode: FailureMode; instabPieces?: any[] } {
  if (U.length === 0) {
    // Rule 9: bracing removed - hops increased while root identities stayed unchanged
    const lost = findBracingInstability(b);
    if (lost.length > 0 && hitPiece && (hitPiece.role === ROLE.FRAME || hitPiece.isBrace)) {
      return { mode: 'INSTABILITY', instabPieces: lost };
    }
    if (hitPiece && hitPiece.cleanCut) {
      return { mode: 'SECTION' };
    }
    return { mode: 'NONE' };
  }

  const fullPlate = coversFullPlate(b, U);
  const oneSide = isOnOneSide(U, L);
  const endsHold = endsHoldAround(U, L);
  const midSpan = isMidSpanPiece(b, hitPiece);
  const centreHolds = centreStillHolds(b, L);
  const cantilever = isOverhangingCantilever(U, L);
  const lineFront = failureFrontIsLine(U);
  const tall = isTallSlender(b);

  // Check if remaining standing ground supports exist strictly on one side (even if U touches empty plate below)
  const survRoots = new Set<number>();
  const survGround: any[] = [];
  for (const p of b.pieces) {
    if (p.state === 0 && !p.moved && p.root && p.rootGroup) {
      survRoots.add(p.rootGroup);
      survGround.push(p);
    }
  }
  const singleGroundSide = survRoots.size === 1 && isOnOneSide(U, survGround);

  // Order is the algorithm (most specific rule first):
  // 1. Clean single-member severance
  if (hitPiece && hitPiece.cleanCut && U.length <= 2) return { mode: 'SECTION' };
  // 2. Cantilever: elevated horizontal overhang hanging off one surviving edge
  if (cantilever && !fullPlate) return { mode: 'CANTILEVER' };
  // 3. Zipper: elongated 1D line of connected elements (bridge deck, row facade, truss chain)
  if (lineFront && (b.kind === 'bridge' || (hitPiece && (hitPiece.role === ROLE.FRAME || hitPiece.isRowFacade)))) {
    return { mode: 'ZIPPER' };
  }
  // Check DOMINO only when full height overturns; check A_FRAME before PANCAKE
  // 4. Lean-to: unsupported set adjacent to surviving boundary strictly on ONE side (hinge line)
  if (!fullPlate && L.length > 0 && oneSide && !tall) {
    return { mode: 'LEAN_TO' };
  }
  if (singleGroundSide && !tall && U.length >= 2) return { mode: 'LEAN_TO' };
  // 5. Domino: slender tall structure with eccentric notch overturning about base edge (aspect-ratio tie-break)
  if (tall && (oneSide || singleGroundSide || (L.length > 0 && hitPiece && hitPiece.floor <= 1))) {
    return { mode: 'DOMINO' };
  }
  // 6. V-Frame: mid-span failed while opposite ends remain supported
  if (midSpan && endsHold && !fullPlate) return { mode: 'V_FRAME' };
  // 7. A-Frame: outer perimeter failed while central core / interior wall still holds
  if (centreHolds && L.length > 0 && !oneSide) return { mode: 'A_FRAME' };
  // 8. Pancake: full plate with no surviving boundary support
  if (fullPlate && (L.length === 0 || R.length === 0)) return { mode: 'PANCAKE' };
  // 9. Zipper fallback for any elongated linear failure front
  if (lineFront) return { mode: 'ZIPPER' };
  // 10. Instability: hops shifted without root loss among surviving frame
  const lost = findBracingInstability(b);
  if (lost.length > 0 && hitPiece && hitPiece.role === ROLE.FRAME) return { mode: 'INSTABILITY', instabPieces: lost };
  // 11. Single isolated element rootless at elevation
  if (L.length === 0 && !fullPlate && U.length <= 4 && U[0].cy - U[0].hy >= 2.2) return { mode: 'CANTILEVER' };
  // 12. Degenerate gravity default
  return { mode: 'PANCAKE' };
}

// ---- One-Line Diegetic After-Report (V6 6.12: <= 60 chars, never congratulates/scores) ----
const MODE_LABEL: Record<FailureMode, string> = {
  NONE:        'No collapse',
  PANCAKE:     'Pancake collapse',
  LEAN_TO:     'Lean-to collapse',
  V_FRAME:     'V-frame collapse',
  A_FRAME:     'A-frame collapse',
  CANTILEVER:  'Cantilever failure',
  ZIPPER:      'Zipper failure',
  DOMINO:      'Domino failure',
  INSTABILITY: 'Instability failure',
  SECTION:     'Section failure',
};

export function formatAfterReport(mode: FailureMode, hitPiece: any): string {
  if (!hitPiece) return `${MODE_LABEL[mode]}.`;
  if (hitPiece.cladding && mode === 'NONE') return 'Cladding removed - no structural effect.';
  const roleWord = (ROLE_NAME[hitPiece.role] || 'member').toLowerCase().replace('_', ' ');
  const fl = typeof hitPiece.floor === 'number' ? hitPiece.floor : 0;
  const line = `${MODE_LABEL[mode]} - ${roleWord} removed at floor ${fl}.`;
  return line.length <= 60 ? line : `${MODE_LABEL[mode]} - ${roleWord} at F${fl}.`;
}

// ---- Non-mutating Prediction Ghost (run on aim change, NEVER every frame) ----
export function predictRemoval(b: any, targetPiece: any): { wouldFall: any[]; mode: FailureMode } {
  if (!b || !targetPiece || targetPiece.state !== 0 || targetPiece.indestructible) {
    return { wouldFall: [], mode: 'NONE' };
  }
  const P = b.pieces, n = P.length;
  // Snapshot flat structural state
  const snapRoots: number[][] = new Array(n);
  const snapHops = new Int32Array(n);
  const snapPrevHops = new Int32Array(n);
  const snapPrevKey: string[] = new Array(n);
  const snapSup = new Uint8Array(n);
  const snapLoad = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const p = P[i];
    snapRoots[i] = p.roots.slice();
    snapHops[i] = p.hops;
    snapPrevHops[i] = p.prevHops;
    snapPrevKey[i] = p.prevRootsKey;
    snapSup[i] = p.supported ? 1 : 0;
    snapLoad[i] = p.loadAbove;
  }
  const prevState = targetPiece.state;
  const prevMoved = targetPiece.moved;
  const prevFillU = b.lastFillU;
  const prevFillR = b.lastFillR;

  targetPiece.state = 99; // transient simulated removal
  targetPiece.moved = true;
  const { U, L, R } = floodFillBuilding(b);
  const { mode } = classifyFailure(b, U, L, R, targetPiece);
  const wouldFall = U.slice();

  // Lossless restore
  targetPiece.state = prevState;
  targetPiece.moved = prevMoved;
  b.lastFillU = prevFillU;
  b.lastFillR = prevFillR;
  for (let i = 0; i < n; i++) {
    const p = P[i];
    p.roots = snapRoots[i];
    p.hops = snapHops[i];
    p.prevHops = snapPrevHops[i];
    p.prevRootsKey = snapPrevKey[i];
    p.supported = snapSup[i] === 1;
    p.loadAbove = snapLoad[i];
  }
  return { wouldFall, mode };
}

// ---- Diegetic 3-Channel Colour Tint (colour-only condition + concrete pink thermal shift) ----
export function computeDiegeticRGB(p: any): [number, number, number] {
  let r = p.r, g = p.g, bl = p.bl;
  // Permanent condition / damage darkening (soot & cracks)
  const loss = Math.max(p.dmg || 0, 1 - (p.cond ?? 1));
  const dk = 1 - Math.min(1, Math.max(0, loss)) * 0.58;
  r *= dk; g *= dk; bl *= dk;

  const t = p.temp || 20;
  if (t > 120) {
    const sm = p.structMat || toStructMat(p.mat);
    if (sm === 'CONCRETE' || sm === 'MASONRY') {
      if (t < 350) {
        // Real concrete colour diagnostic: ~250-300 C pink / reddish tint (V0 1.5)
        const u = Math.min(1, Math.max(0, (t - 180) / 140));
        r = r * (1 - u * 0.35) + 0.86 * (u * 0.35);
        g = g * (1 - u * 0.35) + 0.44 * (u * 0.35);
        bl = bl * (1 - u * 0.35) + 0.42 * (u * 0.35);
      } else {
        // ~500-600 C pale grey to purple-brown
        const u = Math.min(1, Math.max(0, (t - 350) / 220));
        r = r * (1 - u * 0.45) + 0.56 * (u * 0.45);
        g = g * (1 - u * 0.45) + 0.48 * (u * 0.45);
        bl = bl * (1 - u * 0.45) + 0.52 * (u * 0.45);
      }
    } else if (sm === 'STEEL' && t >= 350) {
      // Steel dull red -> bright orange glow
      const u = Math.min(1, Math.max(0, (t - 350) / 400));
      r = Math.min(1, r + u * 0.78);
      g = Math.min(1, g * (1 - u * 0.3) + u * 0.25);
      bl = bl * (1 - u * 0.75);
    }
  }
  // Spalled concrete pales slightly in patches
  if ((p.spall || 0) > 0.4) {
    const s = Math.min(0.28, (p.spall - 0.4) * 0.12);
    r = r + (0.78 - r) * s;
    g = g + (0.76 - g) * s;
    bl = bl + (0.73 - bl) * s;
  }
  return [Math.max(0, Math.min(1, r)), Math.max(0, Math.min(1, g)), Math.max(0, Math.min(1, bl))];
}

// ---- Structure HUD Readout (F2 instrument) ----
export function structureSummary(b: any) {
  if (!b) return null;
  const counts = [0, 0, 0, 0, 0];
  const byRoot: Record<string, number> = {};
  let standing = 0, unsupported = 0, maxTemp = 20, minCond = 1;
  const labels = b.rootLabels || {};
  for (let i = 0; i < b.pieces.length; i++) {
    const p = b.pieces[i];
    if (p.role >= 0 && p.role <= 4) counts[p.role]++;
    if (p.state === 0) {
      standing++;
      if (!p.cladding && (!p.roots || p.roots.length === 0)) unsupported++;
      else {
        for (let r = 0; r < p.roots.length; r++) {
          const id = p.roots[r];
          const key = labels[id] ? `#${id}(${labels[id]})` : `#${id}`;
          byRoot[key] = (byRoot[key] || 0) + 1;
        }
      }
      if ((p.temp || 20) > maxTemp) maxTemp = p.temp;
      if ((p.cond ?? 1) < minCond) minCond = p.cond;
    }
  }
  const stg = thermalStage(maxTemp);
  return {
    name: b.name || 'Building',
    district: b.district || '',
    total: b.pieces.length,
    standing,
    counts,
    unsupported,
    byRoot,
    avgDegree: b.avgDegree || 0,
    lastMode: b.lastMode || 'NONE',
    gen: b.gen || 0,
    maxTemp: Math.round(maxTemp),
    fireStage: STAGE_NAME[stg],
    minCond: +minCond.toFixed(2),
  };
}
