// @ts-nocheck
// 12 seeded demolition challenges spanning all 8 districts, bridges, The Grand Spire, weather & tools.
import { G, bus } from './core';
import { city } from './city';
import { W } from './pieces';
import { ui } from './store';

export interface ChallengeDef {
  id: string;
  seed: number;
  title: string;
  district: string;
  desc: string;
  focus: [number, number];
  dist: number;
  timeLimit: number; // seconds
  tod: 'dawn' | 'noon' | 'dusk';
  weather: 'clear' | 'rain' | 'storm';
  goalLabel: string;
  toolHint?: string;
  isContract?: boolean;
  check: (st: any) => { progress: number; target: number; done: boolean; failReason?: string };
}

// Compute live fallen debris centroid & max horizontal spread relative to building footprint centre
export function measureDebrisSpread(b: any) {
  if (!b) return { fallen: 0, storeys: 0, centroidDist: 0, avgHoriz: 0, maxHoriz: 0, dx: 0, dz: 0 };
  const floors = new Set<number>();
  let n = 0, sx = 0, sz = 0, sumD = 0, maxD = 0;
  for (const p of b.pieces) {
    if (p.state === 0) continue;
    floors.add(p.floor);
    let px = p.cx, pz = p.cz;
    if (p.state === 1 && p.body) { const t = p.body.translation(); px = t.x; pz = t.z; }
    else if (p.state === 2 && p.comp?.body) { const t = p.comp.body.translation(); px = t.x + p.lx; pz = t.z + p.lz; }
    // Horizontal travel from piece's OWN rest footprint (straight-down pancake measure)
    const travel = Math.hypot(px - p.cx, pz - p.cz);
    sx += px; sz += pz; sumD += travel; if (travel > maxD) maxD = travel;
    n++;
  }
  if (n === 0) return { fallen: 0, storeys: 0, centroidDist: 0, avgHoriz: 0, maxHoriz: 0, dx: 0, dz: 0 };
  const mx = sx / n - b.cx, mz = sz / n - b.cz;
  return {
    fallen: n,
    storeys: floors.size,
    centroidDist: Math.hypot(mx, mz),
    avgHoriz: sumD / n,
    maxHoriz: maxD,
    dx: mx,
    dz: mz,
  };
}

export const CHALLENGES: ChallengeDef[] = [
  // ---- v5.0 Mandatory Demolition Brief Contracts (1, 2, 3) + Proof Contract (THE MATCH) ----
  {
    id: 'v5_c1_two_charges', seed: 5001, title: '1 THE TWO CHARGES', district: 'downtown', isContract: true,
    desc: 'Bring down three storeys with two charges.',
    focus: [30, -28], dist: 64, timeLimit: 120, tod: 'noon', weather: 'clear', goalLabel: '3+ storeys, <=2 charges',
    toolHint: 'c4',
    check: (st) => {
      const b = W.buildings.find((q: any) => q.contractTag === 'two_charges');
      const m = measureDebrisSpread(b);
      const used = st.chargesUsed || 0;
      const withinCap = used <= 2;
      const done = withinCap && used >= 1 && m.storeys >= 3 && m.centroidDist <= 6.0;
      return {
        progress: m.storeys,
        target: 3,
        done,
        failReason: !withinCap ? `Charge budget exceeded (${used}/2)` : undefined,
      };
    },
  },
  {
    id: 'v5_c2_direction', seed: 5002, title: '2 THE DIRECTION', district: 'downtown', isContract: true,
    desc: 'Drop it away from the school.',
    focus: [69, -29], dist: 72, timeLimit: 120, tod: 'noon', weather: 'clear', goalLabel: 'Fall away, 0 school hits',
    toolHint: 'shaped',
    check: () => {
      const b = W.buildings.find((q: any) => q.contractTag === 'direction');
      const school = W.buildings.find((q: any) => q.isSchool);
      if (!b || !school) return { progress: 0, target: 100, done: false };
      const schoolHits = school.pieces.filter((p: any) => p.state !== 0 || p.dmg > 0.05).length;
      const m = measureDebrisSpread(b);
      const frac = m.fallen / Math.max(1, b.pieces.length);
      const toSx = school.cx - b.cx, toSz = school.cz - b.cz;
      // Prefer logged hinge direction if pieces just detached, fallback to debris centroid shift
      const log = b.collapseLog && b.collapseLog.length ? b.collapseLog[0] : null;
      const fx = m.centroidDist > 0.4 ? m.dx : (log ? log.dirX : 0);
      const fz = m.centroidDist > 0.4 ? m.dz : (log ? log.dirZ : 0);
      const dot = fx * toSx + fz * toSz;
      const away = dot < 0 && (Math.hypot(fx, fz) > 0.1);
      const pct = Math.min(100, Math.round((frac / 0.25) * 100));
      return {
        progress: schoolHits > 0 ? 0 : pct,
        target: 100,
        done: schoolHits === 0 && frac >= 0.25 && away,
        failReason: schoolHits > 0 ? `School collateral (${schoolHits} pieces)` : undefined,
      };
    },
  },
  {
    id: 'v5_c3_pancake', seed: 5003, title: '3 THE PANCAKE', district: 'downtown', isContract: true,
    desc: 'Make it fall straight down.',
    focus: [30, -28], dist: 64, timeLimit: 120, tod: 'noon', weather: 'clear', goalLabel: 'PANCAKE, 4+ storeys',
    toolHint: 'c4',
    check: () => {
      const b = W.buildings.find((q: any) => q.contractTag === 'two_charges');
      if (!b) return { progress: 0, target: 4, done: false };
      const m = measureDebrisSpread(b);
      const isPancake = b.lastMode === 'PANCAKE' || (b.collapseLog || []).some((e: any) => e.mode === 'PANCAKE');
      const tight = m.avgHoriz <= 5.0 && m.maxHoriz <= 8.0;
      return {
        progress: m.storeys,
        target: 4,
        done: isPancake && m.storeys >= 4 && tight,
      };
    },
  },
  {
    id: 'v5_c10_the_match', seed: 5010, title: 'THE MATCH', district: 'downtown', isContract: true,
    desc: 'Two different failures on two identical towers.',
    focus: [48, -68], dist: 88, timeLimit: 180, tod: 'noon', weather: 'clear', goalLabel: '2 distinct modes, 1 tool',
    toolHint: 'hammer',
    check: (st) => {
      const a = W.buildings.find((q: any) => q.contractTag === 'match_a');
      const b = W.buildings.find((q: any) => q.contractTag === 'match_b');
      if (!a || !b) return { progress: 0, target: 2, done: false };
      const mA = a.lastMode && a.lastMode !== 'NONE' ? a.lastMode : '';
      const mB = b.lastMode && b.lastMode !== 'NONE' ? b.lastMode : '';
      const tools = st.toolsUsed ? st.toolsUsed.size : 0;
      const sameTool = tools <= 1;
      const distinct = !!(mA && mB && mA !== mB);
      const prog = (mA ? 1 : 0) + (mB && mB !== mA ? 1 : 0);
      return {
        progress: prog,
        target: 2,
        done: distinct && sameTool,
        failReason: !sameTool ? 'Used more than one tool' : undefined,
      };
    },
  },
  // ---- v3.0 Port Meridian District Challenges ----
  {
    id: 'c01_downtown_topple', seed: 1001, title: 'Financial Collapse', district: 'downtown',
    desc: 'Bring down 4 Downtown buildings before the clock runs out.',
    focus: [0, -150], dist: 280, timeLimit: 75, tod: 'noon', weather: 'clear', goalLabel: '4 buildings',
    toolHint: 'c4',
    check: (st) => ({ progress: st.downBy.downtown || 0, target: 4, done: (st.downBy.downtown || 0) >= 4 }),
  },
  {
    id: 'c02_spire_hollow', seed: 1002, title: 'Hollow The Spire', district: 'spire',
    desc: 'Strip away 75%+ of The Grand Spire’s outer glass shell while its core remains standing.',
    focus: [0, -600], dist: 290, timeLimit: 110, tod: 'dusk', weather: 'clear', goalLabel: 'Spire hollowed',
    toolHint: 'blade',
    check: (st) => {
      const sp = W.buildings.find((b: any) => b.isGrandSpire);
      if (!sp) return { progress: 0, target: 100, done: false };
      const shellFallen = Math.max(0, sp.fallen);
      const pct = Math.min(100, Math.round((shellFallen / Math.max(1, sp.shellPieces * 0.78)) * 100));
      void st;
      return { progress: pct, target: 100, done: !!sp.destroyed };
    },
  },
  {
    id: 'c03_cut_river', seed: 1003, title: 'Cut the Crossing', district: 'riverford',
    desc: 'Drop 3 of the 7 Riverford bridges to force citywide traffic rerouting.',
    focus: [0, 410], dist: 480, timeLimit: 90, tod: 'dawn', weather: 'clear', goalLabel: '3 bridges',
    toolHint: 'tunneler',
    check: () => {
      const broken = city.bridges.filter((b: any) => !b.intact).length;
      return { progress: broken, target: 3, done: broken >= 3 };
    },
  },
  {
    id: 'c04_all_bridges', seed: 1004, title: 'Total Isolation', district: 'riverford',
    desc: 'Sever all 7 Riverford bridges across the 1.8 km channel.',
    focus: [0, 410], dist: 820, timeLimit: 150, tod: 'dusk', weather: 'rain', goalLabel: '7 bridges',
    toolHint: 'plane',
    check: () => {
      const broken = city.bridges.filter((b: any) => !b.intact).length;
      return { progress: broken, target: 7, done: broken >= 7 };
    },
  },
  {
    id: 'c05_storm_tesla', seed: 1005, title: 'High Voltage', district: 'industrial',
    desc: 'Exploit supercharged storm conductivity: strike 15 chained targets with Tesla.',
    focus: [320, 150], dist: 340, timeLimit: 70, tod: 'dusk', weather: 'storm', goalLabel: '15 arcs',
    toolHint: 'tesla',
    check: (st) => ({ progress: st.arcs, target: 15, done: st.arcs >= 15 }),
  },
  {
    id: 'c06_port_sweep', seed: 1006, title: 'Harbour Clearance', district: 'harbour',
    desc: 'Inflict $18M in port damage across cranes, warehouses, containers, and cargo vessels.',
    focus: [560, -320], dist: 420, timeLimit: 90, tod: 'dawn', weather: 'clear', goalLabel: '$18M damage',
    toolHint: 'heli',
    check: (st) => ({ progress: Math.round(st.damage / 1e6), target: 18, done: st.damage >= 18_000_000 }),
  },
  {
    id: 'c07_airport_raid', seed: 1007, title: 'Ground Stop', district: 'airport',
    desc: 'Demolish 4 Airport structures including hangars, radar, or the ATC tower.',
    focus: [-600, -560], dist: 420, timeLimit: 80, tod: 'noon', weather: 'clear', goalLabel: '4 structures',
    toolHint: 'missile',
    check: (st) => ({ progress: st.downBy.airport || 0, target: 4, done: (st.downBy.airport || 0) >= 4 }),
  },
  {
    id: 'c08_old_quarter', seed: 1008, title: 'Wrecking Ball', district: 'old',
    desc: 'Smash 6 Old Quarter brick houses using Wrecking Cranes and precision tools.',
    focus: [-150, 150], dist: 240, timeLimit: 85, tod: 'noon', weather: 'clear', goalLabel: '6 houses',
    toolHint: 'crane',
    check: (st) => ({ progress: st.downBy.old || 0, target: 6, done: (st.downBy.old || 0) >= 6 }),
  },
  {
    id: 'c09_bayside_quake', seed: 1009, title: 'Seismic Test', district: 'residential',
    desc: 'Bring down 8 Bayside Heights residences and apartments.',
    focus: [-600, 0], dist: 380, timeLimit: 95, tod: 'dawn', weather: 'rain', goalLabel: '8 buildings',
    toolHint: 'quake',
    check: (st) => ({ progress: st.downBy.residential || 0, target: 8, done: (st.downBy.residential || 0) >= 8 }),
  },
  {
    id: 'c10_rubble_rain', seed: 1010, title: 'Zero-G Salvage', district: 'downtown',
    desc: 'Trigger 3 Levitator slams and rack up $12M in city damage.',
    focus: [-80, -140], dist: 260, timeLimit: 80, tod: 'dusk', weather: 'clear', goalLabel: '$12M + 3 lifts',
    toolHint: 'levitator',
    check: (st) => ({ progress: st.levs >= 3 ? Math.round(st.damage / 1e6) : st.levs, target: st.levs >= 3 ? 12 : 3, done: st.levs >= 3 && st.damage >= 12_000_000 }),
  },
  {
    id: 'c11_traffic_jam', seed: 1011, title: 'Gridlock', district: 'downtown',
    desc: 'Disable or destroy 10 vehicles across Port Meridian.',
    focus: [0, 0], dist: 380, timeLimit: 90, tod: 'noon', weather: 'clear', goalLabel: '10 vehicles',
    toolHint: 'tank',
    check: (st) => ({ progress: st.vehicles, target: 10, done: st.vehicles >= 10 }),
  },
  {
    id: 'c12_fifty_million', seed: 1012, title: 'Metro Wipeout', district: 'spire',
    desc: 'Cause $50M in total destruction anywhere across the 3.24 km² map in 2 minutes.',
    focus: [0, -250], dist: 620, timeLimit: 120, tod: 'dusk', weather: 'storm', goalLabel: '$50M damage',
    toolHint: 'nuke',
    check: (st) => ({ progress: Math.round(st.damage / 1e6), target: 50, done: st.damage >= 50_000_000 }),
  },
];

export const challenges: any = {
  active: null as ChallengeDef | null,
  status: 'idle' as 'idle' | 'running' | 'won' | 'lost',
  elapsed: 0,
  st: { downBy: {} as Record<string, number>, arcs: 0, vehicles: 0, damage: 0, levs: 0, chargesUsed: 0, toolsUsed: new Set<string>() },
  startDamage: 0,
  completed: new Set<string>(),

  start(id: string, curDamage = 0) {
    const def = CHALLENGES.find((c) => c.id === id);
    if (!def) return null;
    challenges.active = def;
    challenges.status = 'running';
    challenges.elapsed = 0;
    challenges.startDamage = curDamage;
    challenges.st = { downBy: {}, arcs: 0, vehicles: 0, damage: 0, levs: 0, chargesUsed: 0, toolsUsed: new Set<string>() };
    challenges.pushUI();
    return def;
  },
  stop() {
    challenges.active = null;
    challenges.status = 'idle';
    challenges.elapsed = 0;
    ui.set({ challenge: null });
  },
  update(dt: number, totalDamage = 0) {
    const def = challenges.active;
    if (!def || challenges.status !== 'running') return;
    challenges.elapsed += dt;
    challenges.st.damage = Math.max(0, totalDamage - challenges.startDamage);
    const res = def.check(challenges.st);
    if (res.done) {
      challenges.status = 'won';
      challenges.completed.add(def.id);
      bus.emit('challenge_won', { def, elapsed: challenges.elapsed });
    } else if (challenges.elapsed >= def.timeLimit) {
      challenges.status = 'lost';
      bus.emit('challenge_lost', { def });
    }
    challenges.pushUI(res);
  },
  pushUI(res?: any) {
    const def = challenges.active;
    if (!def) { ui.set({ challenge: null }); return; }
    const r = res || def.check(challenges.st);
    ui.set({
      challenge: {
        id: def.id,
        title: def.title,
        desc: def.desc,
        isContract: !!def.isContract,
        failReason: r.failReason || '',
        status: challenges.status,
        left: Math.max(0, def.timeLimit - challenges.elapsed),
        progress: r.progress,
        target: r.target,
        goalLabel: def.goalLabel,
        completedCount: challenges.completed.size,
      },
    });
  },
};

bus.on('building_down', (e) => {
  if (challenges.status !== 'running' || !e?.b) return;
  const d = e.b.district;
  challenges.st.downBy[d] = (challenges.st.downBy[d] || 0) + 1;
});
bus.on('lightning', (e) => {
  if (challenges.status !== 'running') return;
  challenges.st.arcs += e?.n || 1;
});
bus.on('vehicle_down', () => {
  if (challenges.status !== 'running') return;
  challenges.st.vehicles++;
});
bus.on('weapon', (e) => {
  if (challenges.status !== 'running') return;
  if (e?.id === 'levitator') challenges.st.levs++;
  if (e?.id === 'tnt' || e?.id === 'c4' || e?.id === 'shaped') challenges.st.chargesUsed = (challenges.st.chargesUsed || 0) + 1;
  if (e?.id && e.id !== 'reverser') challenges.st.toolsUsed?.add(e.id);
});
void G;
