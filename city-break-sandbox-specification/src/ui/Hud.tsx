// @ts-nocheck
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ui } from '../game/store';
import { CATS, TOOLS, TOOL_BY_ID } from '../game/config';
import { game } from '../game/game';

export const useUI = () => useSyncExternalStore(ui.subscribe, ui.get);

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
  const s = useUI();
  const [hov, setHov] = useState<any>(null);
  const [open, setOpen] = useState(true);
  const tool = s.tool ? TOOL_BY_ID[s.tool] : null;
  return (
    <>
      <div className="fixed right-2 top-14 bottom-2 z-20 flex flex-col items-end gap-2 pointer-events-none">
        <button className="hud-btn pointer-events-auto" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide tools' : 'Tools'}</button>
        {open && (
          <div className="glass rounded-xl p-2 overflow-y-auto pointer-events-auto flex flex-col gap-2" style={{ maxHeight: '100%' }} role="toolbar" aria-label="Tool panel">
            {CATS.map((c) => (
              <div key={c.id}>
                <div className="text-[10px] uppercase tracking-widest text-slate-400 mb-1 px-1">{c.name}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {TOOLS.filter((t) => t.cat === c.id).map((t) => (
                    <button key={t.id} className={'tool-btn ' + (s.tool === t.id ? 'on' : '')} aria-label={t.name} aria-pressed={s.tool === t.id}
                      onMouseEnter={() => setHov(t)} onMouseLeave={() => setHov(null)} onFocus={() => setHov(t)} onBlur={() => setHov(null)}
                      onClick={() => game.selectTool(s.tool === t.id ? null : t.id)}>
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
        <div className="fixed right-[196px] top-20 z-30 glass rounded-lg p-3 w-64 pointer-events-none text-xs leading-snug">
          <div className="text-orange-300 font-bold text-sm mb-1">{hov.name}</div>
          <div className="mb-2">{hov.desc}</div>
          <div className="text-emerald-300">Best: {hov.best}</div>
          <div className="text-rose-300">Worst: {hov.worst}</div>
        </div>
      )}
      {tool && !s.vehicle && (
        <div className="fixed right-[196px] bottom-4 z-30 glass rounded-xl px-4 py-3 w-72">
          <div className="flex justify-between items-baseline">
            <span className="text-orange-300 font-bold">{tool.name}</span>
            <span className="text-lg font-bold">{s.power.toFixed(2)}x</span>
          </div>
          <label className="block text-[10px] uppercase tracking-widest text-slate-400 mt-1" htmlFor="power">Power</label>
          <input id="power" type="range" min="0.5" max="2" step="0.05" value={s.power} onChange={(e) => game.setPower(parseFloat(e.target.value))} className="w-full" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>0.5x</span><span>1.0x</span><span>2.0x</span></div>
          {(tool.id === 'laser') && <div className="text-[11px] text-slate-300 mt-1">Hold and drag across the city.</div>}
          {(tool.id === 'tnt' || tool.id === 'c4') && <div className="text-[11px] text-slate-300 mt-1">Press G (or DETONATE) to fire all charges.</div>}
        </div>
      )}
    </>
  );
}

export function TopBar() {
  const s = useUI();
  return (
    <div className="fixed left-2 right-2 top-2 z-20 flex items-start gap-2 pointer-events-none">
      <div className="glass rounded-xl px-4 py-2 pointer-events-none">
        <div className="text-[10px] uppercase tracking-widest text-slate-400">Estimated damage</div>
        <Money value={s.damage} className="text-3xl font-black text-orange-400 tabular-nums leading-none" />
        <div className="text-[11px] text-slate-300 mt-1 tabular-nums">This session <Money value={s.sessionDamage} /> · {s.stats.buildings} buildings · {s.stats.vehicles} vehicles</div>
      </div>
      <div className="flex gap-2 pointer-events-auto flex-wrap">
        <button className="hud-btn" onClick={() => game.reset()} title="Reset city (Backspace)">Reset</button>
        <button className={'hud-btn ' + (s.slowmo ? 'on' : '')} onClick={() => game.toggleSlow()} title="Slow motion (Z)">Slow-mo</button>
        <button className="hud-btn" onClick={() => { game.cam.cinematic(); game.sunGoal = 0.3; }} title="Cinematic wide view (C)">Wide</button>
        <button className="hud-btn" onClick={() => { game.sunGoal = game.sunGoal < 0.5 ? 0.82 : 0.3; }} title="Toggle low sun (V)">Sun</button>
        {s.c4 > 0 && <button className="hud-btn on" onClick={() => game.detonate()}>Detonate ({s.c4})</button>}
        <button className="hud-btn" onClick={() => game.setScreen('stats')}>Stats</button>
        <button className="hud-btn" onClick={() => game.setScreen('achievements')}>Awards</button>
        <button className="hud-btn" onClick={() => game.setScreen('pause')}>Menu</button>
      </div>
    </div>
  );
}

export function Feed() {
  const s = useUI();
  if (!s.settings.feed) return null;
  const posts = s.posts.slice(-9);
  return (
    <div className="fixed left-2 bottom-2 z-10 w-[min(420px,60vw)] flex flex-col gap-1 pointer-events-none" aria-live="off">
      <div className="text-[10px] uppercase tracking-widest text-slate-300 pl-2" style={{ textShadow: '0 1px 3px #000' }}>PortFeed · live</div>
      {posts.map((p, i) => (
        <div key={p.id} className={`feed-post ${p.reg} ${p.big ? 'big' : ''}`} style={{ opacity: 0.35 + 0.65 * ((i + 1) / posts.length) }}>{p.text}</div>
      ))}
    </div>
  );
}

export function Toasts() {
  const s = useUI();
  return (
    <div className="fixed top-24 left-1/2 -translate-x-1/2 z-30 flex flex-col gap-2 pointer-events-none">
      {s.toasts.map((t) => (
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
  const s = useUI();
  const v = s.vehicle;
  if (!v) return null;
  const stage = ['Stable', 'Smoking · handling reduced', 'ON FIRE · speed dropping', 'CRITICAL · eject!'][v.stage] || '';
  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 glass rounded-xl px-4 py-2 w-[min(640px,92vw)] text-center">
      <div className="flex items-center gap-3 justify-center">
        <span className="uppercase tracking-widest text-orange-300 font-bold">{v.kind}</span>
        <div className="w-40 h-2 bg-white/10 rounded overflow-hidden"><div className="h-full" style={{ width: `${v.hp * 100}%`, background: v.hp > 0.66 ? '#5ad17d' : v.hp > 0.33 ? '#e0b83a' : '#ff4a3d' }} /></div>
        <span className="text-xs">{stage}</span>
        {v.ammo && <span className="text-xs font-bold">{v.ammo}</span>}
        {v.thermal && <span className="text-xs text-amber-300">THERMAL</span>}
      </div>
      <div className="text-[11px] text-slate-300 mt-1">{v.hint}</div>
    </div>
  );
}

export function Debug() {
  const s = useUI();
  if (!s.showDebug) return null;
  const p = s.perf;
  return (
    <div className="fixed left-2 top-28 z-30 glass rounded-lg px-3 py-2 text-[11px] leading-tight tabular-nums pointer-events-none">
      <div>fps {p.fps.toFixed(0)} · {p.ms.toFixed(1)} ms · tier {p.tier}</div>
      <div>bodies {p.bodies} · awake {p.active} · phys {p.physMs.toFixed(2)} ms</div>
      <div>calls {p.calls} · tris {(p.tris / 1000).toFixed(0)}k · particles {p.particles}</div>
      <div>heap {p.mem.toFixed(0)} MB</div>
    </div>
  );
}
