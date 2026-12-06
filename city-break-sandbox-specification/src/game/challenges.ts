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
  check: (st: any) => { progress: number; target: number; done: boolean };
}

export const CHALLENGES: ChallengeDef[] = [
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
  st: { downBy: {} as Record<string, number>, arcs: 0, vehicles: 0, damage: 0, levs: 0 },
  startDamage: 0,
  completed: new Set<string>(),

  start(id: string, curDamage = 0) {
    const def = CHALLENGES.find((c) => c.id === id);
    if (!def) return null;
    challenges.active = def;
    challenges.status = 'running';
    challenges.elapsed = 0;
    challenges.startDamage = curDamage;
    challenges.st = { downBy: {}, arcs: 0, vehicles: 0, damage: 0, levs: 0 };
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
});
void G;
