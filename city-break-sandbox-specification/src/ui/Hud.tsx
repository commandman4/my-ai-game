// @ts-nocheck
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ui } from '../game/store';
import { CATS, TOOLS, TOOL_BY_ID } from '../game/config';
import { DEBUG_VIEWS } from '../game/v6';
import { game } from '../game/game';

export function useUI<T = any>(selector?: (s: any) => T): T {
  return useSyncExternalStore(ui.subscribe, () => (selector ? selector(ui.get()) : ui.get()));
}

export function money(n: number) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(n);
}

export function Money({ value, className = '' }: any) {
  const [v, setV] = useState(value);
  const ref = useRef(value);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const d = value - ref.current;
      ref.current += Math.abs(d) < 1000 ? d : d * 0.12;
      setV(ref.current);
      if (Math.abs(value - ref.current) > 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={className}>{money(v)}</span>;
}

export const Icon = ({ d, size = 22 }: any) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

export function Panel() {
  const toolId = useUI((s) => s.tool);
  const power = useUI((s) => s.power);
  const hasVehicle = useUI((s) => !!s.vehicle);
  const [hov, setHov] = useState<any>(null);
  const [open, setOpen] = useState(true);
  const tool = toolId ? TOOL_BY_ID[toolId] : null;
  const sideOffset = open ? 'right-2 sm:right-[168px]' : 'right-2';
  return (
    <>
      <div className="fixed right-2 top-16 sm:top-14 bottom-2 z-20 flex flex-col items-end gap-2 pointer-events-none">
        <button className="hud-btn pointer-events-auto" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide tools' : 'Tools'}</button>
        {open && (
          <div className="glass rounded-xl p-2 overflow-y-auto pointer-events-auto flex flex-col gap-2" style={{ maxHeight: '100%' }} role="toolbar" aria-label="Tool panel">
            {CATS.map((c) => (
              <div key={c.id}>
                <div className="text-[10px] uppercase tracking-widest text-slate-400 mb-1 px-1">{c.name}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {TOOLS.filter((t) => t.cat === c.id).map((t) => (
                    <button key={t.id} className={'tool-btn ' + (toolId === t.id ? 'on' : '')} aria-label={t.name} aria-pressed={toolId === t.id}
                      onMouseEnter={() => setHov(t)} onMouseLeave={() => setHov(null)} onFocus={() => setHov(t)} onBlur={() => setHov(null)}
                      onClick={() => game.selectTool(toolId === t.id ? null : t.id)}>
                      <Icon d={t.icon} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {hov && (
        <div className="hidden sm:block fixed right-[168px] top-20 z-30 glass rounded-lg p-3 w-64 max-w-[calc(100vw-184px)] pointer-events-none text-xs leading-snug">
          <div className="text-orange-300 font-bold text-sm mb-1">{hov.name}</div>
          <div className="mb-2">{hov.desc}</div>
          <div className="text-emerald-300">Best: {hov.best}</div>
          <div className="text-rose-300">Worst: {hov.worst}</div>
        </div>
      )}
      {tool && !hasVehicle && (
        <div className={`fixed ${sideOffset} bottom-3 z-30 glass rounded-xl px-4 py-3 w-[min(18rem,calc(100vw-1rem))] sm:max-w-[calc(100vw-184px)]`}>
          <div className="flex justify-between items-baseline">
            <span className="text-orange-300 font-bold">{tool.name}</span>
            <span className="text-lg font-bold">{power.toFixed(2)}x</span>
          </div>
          <label className="block text-[10px] uppercase tracking-widest text-slate-400 mt-1" htmlFor="power">Power</label>
          <input id="power" type="range" min="0.5" max="2" step="0.05" value={power} onChange={(e) => game.setPower(parseFloat(e.target.value))} className="w-full" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>0.5x</span><span>1.0x</span><span>2.0x</span></div>
          {tool.id === 'laser' && <div className="text-[11px] text-slate-300 mt-1">Hold and drag across the city.</div>}
          {(tool.id === 'tnt' || tool.id === 'c4') && <div className="text-[11px] text-slate-300 mt-1">Press G (or DETONATE) to fire all charges.</div>}
          {tool.id === 'reverser' && <div className="text-[11px] text-cyan-300 mt-1">Click anywhere to rewind the last destructive action (up to 3 snapshots).</div>}
          {tool.id === 'tesla' && <div className="text-[11px] text-sky-300 mt-1">Tip: Switch weather to Rain or Storm (U) to supercharge chain range & arcs!</div>}
        </div>
      )}
    </>
  );
}

export function TopBar() {
  const damage = useUI((s) => s.damage);
  const sessionDamage = useUI((s) => s.sessionDamage);
  const sessionBuildings = useUI((s) => s.sessionBuildings);
  const sessionVehicles = useUI((s) => s.sessionVehicles);
  const slowmo = useUI((s) => s.slowmo);
  const c4 = useUI((s) => s.c4);
  const tod = useUI((s) => s.settings.tod || 'overcast');
  const weather = useUI((s) => s.settings.weather || 'clear');
  const bridges = useUI((s) => s.bridgesIntact ?? 7);
  const respStage = useUI((s) => s.responderStage || 0);
  const snapshots = useUI((s) => s.snapshots || 0);
  const debugView = useUI((s) => s.debugView || 0);
  const ch = useUI((s) => s.challenge);
  const todLabel = tod === 'overcast' ? 'Overcast' : tod === 'noon' ? 'Hard Sun' : tod === 'dusk' ? 'Low Sun' : tod === 'night' ? 'Night' : 'Dawn';
  const wxLabel = weather === 'storm' ? 'Storm' : weather === 'rain' ? 'Rain' : 'Clear';
  const dvLabel = debugView > 0 ? `${DEBUG_VIEWS[debugView]?.key} ${DEBUG_VIEWS[debugView]?.name}` : 'Atlas';
  const cycleAtlasView = () => {
    const next = (debugView + 1) % DEBUG_VIEWS.length;
    if (next === 0) game.setDebugView(debugView);
    else game.setDebugView(next);
  };
  return (
    <>
      <div className="fixed left-2 right-2 top-2 z-20 flex items-start gap-2 pointer-events-none flex-wrap">
        <div className="glass rounded-xl px-3 sm:px-4 py-2 pointer-events-none">
          <div className="text-[10px] uppercase tracking-widest text-slate-400">Estimated damage · 3.24 km² · v6.5</div>
          <Money value={damage} className="text-2xl sm:text-3xl font-black text-orange-400 tabular-nums leading-none" />
          <div className="text-[11px] text-slate-300 mt-1 tabular-nums">
            Session <Money value={sessionDamage} /> · {sessionBuildings} bldgs · {sessionVehicles} veh · {bridges}/7 bridges
            {respStage > 0 && <span className="text-amber-300 ml-1.5">· Alert {respStage}</span>}
          </div>
        </div>
        <div className="flex gap-1.5 sm:gap-2 pointer-events-auto flex-wrap">
          <button className="hud-btn" onClick={() => game.reset()} title="Reset city (Backspace)">Reset</button>
          <button className={'hud-btn ' + (slowmo ? 'on' : '')} onClick={() => game.toggleSlow()} title="Slow motion (Z)">Slow-mo</button>
          <button className="hud-btn" onClick={() => game.cycleTod()} title="Cycle Overcast / Hard Sun / Low Sun / Night (V)">{todLabel}</button>
          <button className={'hud-btn ' + (weather !== 'clear' ? 'on' : '')} onClick={() => game.cycleWeather()} title="Cycle Clear / Rain / Storm (U) — Rain boosts Tesla!">{wxLabel}</button>
          <button className={'hud-btn ' + (debugView > 0 ? 'on' : '')} onClick={cycleAtlasView} title="Cycle Shader Atlas Debug Views F3–F10">{dvLabel}</button>
          {c4 > 0 && <button className="hud-btn on" onClick={() => game.detonate()}>Detonate ({c4})</button>}
          {snapshots > 0 && <button className="hud-btn" onClick={() => game.selectTool('reverser')} title="Rewind last destruction snapshot">Undo ({snapshots})</button>}
          <button className={'hud-btn ' + (ch ? 'on' : '')} onClick={() => game.setScreen('challenges')}>Challenges</button>
          <button className="hud-btn" onClick={() => game.setScreen('stats')}>Stats</button>
          <button className="hud-btn" onClick={() => game.setScreen('achievements')}>Awards</button>
          <button className="hud-btn" onClick={() => game.setScreen('pause')}>Menu</button>
        </div>
      </div>
      {ch && (
        <div className="fixed top-[84px] left-1/2 -translate-x-1/2 z-20 glass rounded-xl px-4 py-2 min-w-[260px] max-w-[92vw] text-center pointer-events-auto">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-bold text-orange-300 uppercase tracking-wider">{ch.title}</span>
            <span className="tabular-nums font-bold">
              {ch.status === 'won' ? 'COMPLETE!' : ch.status === 'lost' ? 'TIME UP' : `${Math.ceil(ch.left)}s`}
            </span>
          </div>
          <div className="text-[11px] text-slate-300 mt-0.5">{ch.progress}/{ch.target} ({ch.goalLabel})</div>
          {ch.failReason && <div className="text-[11px] text-rose-300 mt-0.5">{ch.failReason}</div>}
          <div className="w-full h-1.5 bg-white/10 rounded overflow-hidden mt-1">
            <div className="h-full bg-orange-400 transition-all" style={{ width: `${Math.min(100, (ch.progress / Math.max(1, ch.target)) * 100)}%` }} />
          </div>
          <div className="flex gap-2 justify-center mt-1.5">
            {ch.status !== 'running' && <button className="hud-btn on text-[11px] py-0.5 px-2" onClick={() => game.startChallenge(ch.id)}>Retry</button>}
            <button className="hud-btn text-[11px] py-0.5 px-2" onClick={() => game.stopChallenge()}>Exit</button>
          </div>
        </div>
      )}
    </>
  );
}

export function Feed() {
  const showFeed = useUI((s) => s.settings.feed);
  const allPosts = useUI((s) => s.posts);
  if (!showFeed) return null;
  const posts = allPosts.slice(-9);
  return (
    <div className="fixed left-2 bottom-2 z-10 w-[min(420px,56vw)] flex flex-col gap-1 pointer-events-none" aria-live="off">
      <div className="text-[10px] uppercase tracking-widest text-slate-300 pl-2" style={{ textShadow: '0 1px 3px #000' }}>PortFeed · live</div>
      {posts.map((p, i) => (
        <div key={p.id} className={`feed-post ${p.reg} ${p.big ? 'big' : ''}`} style={{ opacity: 0.35 + 0.65 * ((i + 1) / posts.length) }}>{p.text}</div>
      ))}
    </div>
  );
}

export function Toasts() {
  const toasts = useUI((s) => s.toasts);
  if (!toasts.length) return null;
  return (
    <div className="fixed top-24 left-1/2 -translate-x-1/2 z-30 flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className="toast glass rounded-xl px-5 py-3 border-orange-400/50">
          <div className="text-[10px] uppercase tracking-widest text-orange-300">Achievement unlocked</div>
          <div className="font-bold">{t.name}</div>
          <div className="text-xs text-slate-300">{t.line}</div>
        </div>
      ))}
    </div>
  );
}

export function VehicleHud() {
  const v = useUI((s) => s.vehicle);
  if (!v) return null;
  const stage = ['Stable', 'Smoking · handling reduced', 'ON FIRE · speed dropping', 'CRITICAL · eject!'][v.stage] || '';
  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 glass rounded-xl px-3 sm:px-4 py-2 w-[min(560px,calc(100vw-1rem))] sm:max-w-[calc(100vw-350px)] text-center">
      <div className="flex items-center gap-2 sm:gap-3 justify-center flex-wrap">
        <span className="uppercase tracking-widest text-orange-300 font-bold">{v.kind}</span>
        <div className="w-32 sm:w-40 h-2 bg-white/10 rounded overflow-hidden"><div className="h-full" style={{ width: `${v.hp * 100}%`, background: v.hp > 0.66 ? '#5ad17d' : v.hp > 0.33 ? '#e0b83a' : '#ff4a3d' }} /></div>
        <span className="text-xs">{stage}</span>
        {v.ammo && <span className="text-xs font-bold">{v.ammo}</span>}
        {v.thermal && <span className="text-xs text-amber-300">THERMAL</span>}
      </div>
      <div className="text-[11px] text-slate-300 mt-1">{v.hint}</div>
    </div>
  );
}

export function Debug() {
  const showDebug = useUI((s) => s.showDebug);
  const showPerf = useUI((s) => s.showPerf);
  const showStruct = useUI((s) => s.showStruct);
  const debugView = useUI((s) => s.debugView || 0);
  const cutaway = useUI((s) => s.cutaway);
  const afterReport = useUI((s) => s.afterReport);
  const structInfo = useUI((s) => s.structInfo);
  const errors = useUI((s) => s.errors || []);
  const p = useUI((s) => s.perf);
  const resp = useUI((s) => s.responderStage || 0);
  const locked = useUI((s) => !!s.spectacleLocked);
  const auditOn = useUI((s) => !!s.auditOn);
  const offenders = useUI((s) => s.auditOffenders || 0);
  const dvInfo = debugView > 0 ? DEBUG_VIEWS[debugView] : null;
  return (
    <>
      {showPerf && (
        <div className="fixed left-2 top-[84px] z-30 bg-black/80 text-emerald-300 font-mono text-[11px] px-2.5 py-1 rounded border border-white/15 tabular-nums pointer-events-none">
          med {(p.ms ?? 16).toFixed(1)} ms ({(p.medFps ?? p.fps).toFixed(0)} fps) | p99 {(p.p99Ms ?? p.ms ?? 16).toFixed(1)} ms | &gt;33ms:{p.over33 ?? 0} | awake {p.active}/1200 | fire {p.emitters ?? 0}/24 | heap {p.mem.toFixed(0)} MB
        </div>
      )}
      {dvInfo && (
        <div className="fixed top-[50px] left-1/2 -translate-x-1/2 z-30 bg-black/85 border border-amber-400/50 rounded-lg px-3 py-1 text-[10px] font-mono tracking-wider flex items-center gap-1.5 flex-wrap justify-center pointer-events-auto max-w-[96vw]">
          <span className="text-amber-300 font-bold mr-1">{dvInfo.key} {dvInfo.name}</span>
          <span className="text-slate-300 hidden md:inline mr-1">{dvInfo.desc}</span>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((id) => (
            <button
              key={id}
              className={`px-1.5 py-0.5 rounded border text-[9px] ${debugView === id ? 'border-amber-400 bg-amber-400/20 text-amber-200 font-bold' : 'border-white/15 text-slate-300 hover:text-white'}`}
              onClick={() => game.setDebugView(id)}
              title={`${DEBUG_VIEWS[id].key} ${DEBUG_VIEWS[id].name}`}
            >
              F{id + 2}
            </button>
          ))}
          <button className="text-slate-400 hover:text-white ml-1" onClick={() => game.setDebugView(debugView)} aria-label="Close debug view">[×]</button>
        </div>
      )}
      {showStruct && structInfo && (
        <div className="fixed left-2 top-[116px] z-30 bg-black/82 text-slate-100 font-mono text-[11px] leading-snug px-3 py-2 rounded-lg border border-cyan-400/35 max-w-[340px] tabular-nums pointer-events-none">
          <div className="text-cyan-300 font-bold">{structInfo.name} ({structInfo.standing}/{structInfo.total})</div>
          <div>COL {structInfo.counts[0]} · WALL {structInfo.counts[1]} · SLAB {structInfo.counts[2]} · CORE {structInfo.counts[3]} · FRM {structInfo.counts[4]}</div>
          <div>unsup {structInfo.unsupported} · deg {structInfo.avgDegree} · gen {structInfo.gen}/3 · mode {structInfo.lastMode}</div>
          <div>temp {structInfo.maxTemp} C ({structInfo.fireStage}) · min cond {structInfo.minCond}</div>
          <div className="text-slate-300 truncate">
            roots: {Object.entries(structInfo.byRoot || {}).map(([k, v]) => `${k}:${v}`).join(' ') || 'none'}
          </div>
        </div>
      )}
      {showDebug && (
        <div className="fixed left-2 top-[224px] z-30 glass rounded-lg px-3 py-2 text-[11px] leading-tight tabular-nums pointer-events-none">
          <div>med {(p.ms ?? 16).toFixed(1)} ms · p99 {(p.p99Ms ?? p.ms ?? 16).toFixed(1)} ms · &gt;33ms:{p.over33 ?? 0} · tier {p.tier}</div>
          <div>bodies {p.bodies} · awake {p.active} · phys {(p.lastTickMs ?? p.physMs).toFixed(2)} ms · shadow {p.shadowSize ?? 1024}{p.shadowFrozen ? ' (FROZEN)' : ''}</div>
          <div>lod0 {p.lod0 ?? 0}/{p.lodTotal ?? 0} · calls {p.calls} · tris {(p.tris / 1000).toFixed(0)}k · gpuRes {p.liveRes ?? 0}</div>
          <div>particles {p.particles} · fire {p.emitters ?? 0}/24 · alert {resp}{locked ? ' (LOCKED)' : ''} · heap {p.mem.toFixed(0)} MB</div>
          {auditOn && <div className="text-cyan-300">Shift+F4 audit: {offenders} offenders</div>}
        </div>
      )}
      {cutaway && (
        <div className="fixed top-[84px] left-1/2 -translate-x-1/2 z-30 bg-black/82 border border-white/20 rounded-lg px-3 py-1 text-[10px] font-mono tracking-wider flex items-center gap-2.5 flex-wrap pointer-events-none">
          <span className="text-white font-bold">CUTAWAY (TAB)</span>
          <span style={{ color: '#eb3d2e' }}>COLUMN</span>
          <span style={{ color: '#edad29' }}>BEARING WALL</span>
          <span style={{ color: '#5c93c9' }}>SLAB</span>
          <span style={{ color: '#e0f7fa' }}>CORE</span>
          <span style={{ color: '#a875eb' }}>FRAME</span>
          <span style={{ color: '#ff2edb' }}>UNSUPPORTED</span>
          <span style={{ color: '#ffeb38' }}>WOULD FALL</span>
        </div>
      )}
      {afterReport && (
        <div className="fixed bottom-14 left-1/2 -translate-x-1/2 z-20 bg-black/80 text-slate-100 font-mono text-xs px-3.5 py-1.5 rounded-lg border border-white/15 pointer-events-none max-w-[92vw] truncate">
          {afterReport}
        </div>
      )}
      {errors.length > 0 && (
        <div className="fixed left-2 bottom-2 z-50 bg-rose-950/92 text-rose-100 font-mono text-[11px] px-3 py-2 rounded-lg border border-rose-400/60 max-w-[420px] pointer-events-none">
          <div className="font-bold text-rose-300">RUNTIME FAULT RING ({errors.length}/3)</div>
          {errors.map((e: string, i: number) => <div key={i} className="truncate">{e}</div>)}
        </div>
      )}
    </>
  );
}
