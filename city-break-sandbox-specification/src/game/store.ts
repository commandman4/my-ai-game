import { DEFAULT_SETTINGS, TOOLS } from './config';

// ---- tiny observable store (React reads it with useSyncExternalStore) ----
export function createStore<T extends object>(init: T) {
  let state = init;
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(p: Partial<T>) {
      state = { ...state, ...p };
      subs.forEach((f) => f());
    },
    subscribe(f: () => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

const KEY = 'citybreak.save.v1';

export interface Persist {
  settings: typeof DEFAULT_SETTINGS;
  stats: Record<string, number>;
  achievements: Record<string, number>;
  power: Record<string, number>;
}

function fresh(): Persist {
  return {
    settings: { ...DEFAULT_SETTINGS },
    stats: { playTime: 0, buildings: 0, bridges: 0, vehicles: 0, hijacked: 0, weapons: 0, peds: 0, damage: 0, billboards: 0, busstops: 0, resets: 0 },
    achievements: {},
    power: Object.fromEntries(TOOLS.map((t) => [t.id, 1])),
  };
}

export function load(): Persist {
  const f = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return f;
    const j = JSON.parse(raw);
    return {
      settings: { ...f.settings, ...(j.settings || {}) },
      stats: { ...f.stats, ...(j.stats || {}) },
      achievements: { ...(j.achievements || {}) },
      power: { ...f.power, ...(j.power || {}) },
    };
  } catch {
    return f;
  }
}

export const persist: Persist = load();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveDirty = false;

function flushPersistNow() {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  saveDirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(persist)); } catch { /* ignore */ }
}

// Trailing throttle: avoids debounce starvation when stats tick faster than the save interval.
export function savePersist(now = false) {
  saveDirty = true;
  if (now) return flushPersistNow();
  if (saveTimer !== null) return;
  saveTimer = setTimeout(flushPersistNow, 600);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && saveDirty) flushPersistNow();
  });
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => {
    if (saveDirty) flushPersistNow();
  });
}

export function wipe() {
  Object.assign(persist, fresh());
  savePersist(true);
}

// ---- UI state ----
export interface Post { id: number; text: string; reg: string; big: boolean; t: number }
export interface Toast { id: number; name: string; line: string }

export const ui = createStore({
  screen: 'title' as string, // title | none | pause | settings | achievements | stats | reset
  prevScreen: 'title' as string,
  tool: null as string | null,
  power: 1,
  damage: persist.stats.damage,
  sessionDamage: 0,
  sessionBuildings: 0,
  sessionVehicles: 0,
  stats: { ...persist.stats },
  posts: [] as Post[],
  toasts: [] as Toast[],
  settings: { ...persist.settings },
  achievements: { ...persist.achievements },
  slowmo: false,
  c4: 0,
  snapshots: 0,
  responderStage: 0,
  spectacleLocked: false,
  auditOn: false,
  auditOffenders: 0,
  refCubeOn: false,
  bridgesIntact: 7,
  challenge: null as any,
  vehicle: null as null | { kind: string; hp: number; stage: number; ammo: string; hint: string; thermal: boolean },
  perf: { fps: 60, medFps: 60, ms: 16, p99Ms: 16, over33: 0, lastTickMs: 0, bodies: 0, active: 0, emitters: 0, calls: 0, tris: 0, tier: 'med', physMs: 0, mem: 0, particles: 0, lod0: 0, lodTotal: 0, shadowSize: 1024, shadowFrozen: false, liveRes: 0 },
  showPerf: false,
  showStruct: false,
  showDebug: false,
  debugView: 0, // 0=OFF, 1=F3 Structure, 2=F4 Condition, 3=F5 RootDepth, 4=F6 Damage, 5=F7 AlbedoFlat, 6=F8 FetchCount
  cutaway: false,
  structInfo: null as any,
  afterReport: '' as string,
  errors: [] as string[],
  ready: false,
  loadMsg: 'Loading physics…',
  bootError: '',
});
