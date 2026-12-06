// @ts-nocheck
import { persist, savePersist, ui } from './store';
import { bus } from './core';

export const session = { damage: 0, buildings: 0, vehicles: 0, weapons: 0 };
let uiDirty = false;
let playTimeSinceSave = 0;
let lastDisplayedPlaySec = Math.floor(persist.stats.playTime || 0);

export function resetSession() {
  session.damage = 0;
  session.buildings = 0;
  session.vehicles = 0;
  session.weapons = 0;
  ui.set({ sessionDamage: 0, sessionBuildings: 0, sessionVehicles: 0 });
}

export function addStat(k: string, n = 1) {
  if (n === 0) return;
  persist.stats[k] = (persist.stats[k] || 0) + n;
  if (k === 'buildings' || k === 'vehicles' || k === 'weapons') session[k] += n;
  uiDirty = true;
  checkNumeric();
}
export function addDamage(v: number) {
  if (!v) return;
  persist.stats.damage += v;
  session.damage += v;
  uiDirty = true;
}
export function flushStats(dt: number, playing = true) {
  if (playing) {
    persist.stats.playTime += dt;
    playTimeSinceSave += dt;
  }
  const sec = Math.floor(persist.stats.playTime);
  const timeChanged = playing && sec !== lastDisplayedPlaySec && ui.get().screen === 'stats';
  if (uiDirty || timeChanged) {
    lastDisplayedPlaySec = sec;
    ui.set({
      stats: { ...persist.stats },
      damage: persist.stats.damage,
      sessionDamage: session.damage,
      sessionBuildings: session.buildings,
      sessionVehicles: session.vehicles,
    });
    const shouldSave = uiDirty;
    uiDirty = false;
    if (shouldSave) {
      playTimeSinceSave = 0;
      savePersist();
    }
  } else if (playTimeSinceSave >= 5) {
    playTimeSinceSave = 0;
    savePersist();
  }
  checkNumeric();
}

// ---- achievements (20) ----
export const ACHIEVEMENTS = [
  { id: 'first', name: 'Fuse Lit', line: 'The first of many.', test: (s) => s.weapons >= 1 },
  { id: 'w100', name: 'Regular Customer', line: 'A hundred tools used.', test: (s) => s.weapons >= 100 },
  { id: 'w1000', name: 'Demolition Contract', line: 'A thousand. Someone is signing the invoices.', test: (s) => s.weapons >= 1000 },
  { id: 'v10', name: 'Fender Bender', line: 'Ten vehicles destroyed.', test: (s) => s.vehicles >= 10 },
  { id: 'v100', name: 'Traffic Control', line: 'One hundred vehicles destroyed.', test: (s) => s.vehicles >= 100 },
  { id: 'v1000', name: 'Scrapyard Baron', line: 'One thousand vehicles destroyed.', test: (s) => s.vehicles >= 1000 },
  { id: 'd10', name: 'Insurance Claim', line: '$10 million of damage.', test: (s) => s.damage >= 1e7 },
  { id: 'd100', name: 'Reconstruction Fund', line: '$100 million of damage.', test: (s) => s.damage >= 1e8 },
  { id: 'd1000', name: 'Billion Dollar Weather', line: '$1 billion of damage.', test: (s) => s.damage >= 1e9 },
  { id: 'tankheli', name: 'Ground Support', line: 'Brought a helicopter down with the tank.' },
  { id: 'saucer', name: 'Close Encounter', line: 'Hit a building with the saucer.' },
  { id: 'hijack', name: 'Borrowed', line: 'Hijacked a vehicle.', test: (s) => s.hijacked >= 1 },
  { id: 'hijack100', name: 'Grand Theft Everything', line: 'Hijacked one hundred vehicles.', test: (s) => s.hijacked >= 100 },
  { id: 'billboard', name: 'Ad Break', line: 'Destroyed a billboard.', test: (s) => s.billboards >= 1 },
  { id: 'busstop', name: 'Service Suspended', line: 'Destroyed a bus stop.', test: (s) => s.busstops >= 1 },
  { id: 'cleartraffic', name: 'Empty Roads', line: 'Cleared all traffic from one district.' },
  { id: 'flatten', name: 'Level Ground', line: 'Flattened an entire district.' },
  { id: 'quakeonly', name: 'Act of Nature', line: 'Collapsed a building using only earthquakes.' },
  { id: 'secret_chain', name: 'Chain Lightning', line: 'Three fires, one storm.', secret: true },
  { id: 'secret_slice', name: 'Clean Cut', line: 'A sliced tower landed on a vehicle.', secret: true },
];

export function unlock(id: string) {
  if (persist.achievements[id]) return;
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a) return;
  persist.achievements[id] = Date.now();
  ui.set({ achievements: { ...persist.achievements } });
  const t = { id: Date.now() + Math.random(), name: a.name, line: a.line };
  ui.set({ toasts: [...ui.get().toasts, t].slice(-3) });
  setTimeout(() => ui.set({ toasts: ui.get().toasts.filter((x) => x.id !== t.id) }), 4500);
  savePersist(true);
  bus.emit('achievement', a);
}

function checkNumeric() {
  for (const a of ACHIEVEMENTS) if (a.test && !persist.achievements[a.id] && a.test(persist.stats)) unlock(a.id);
}

bus.on('bridge_down', () => addStat('bridges'));
