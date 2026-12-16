// @ts-nocheck
import { ui } from '../game/store';
import { game } from '../game/game';
import { ACHIEVEMENTS } from '../game/stats';
import { DISTRICTS } from '../game/config';
import { CHALLENGES, challenges } from '../game/challenges';
import { useUI, Money } from './Hud';

const Frame = ({ title, children, onClose, wide = false }: any) => (
  <div
    className="fixed inset-0 z-40 grid place-items-center bg-black/55 backdrop-blur-sm p-3"
    role="dialog"
    aria-modal="true"
    aria-label={title}
    onClick={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}
  >
    <div className={`glass rounded-2xl p-5 max-h-[92vh] overflow-y-auto w-full ${wide ? 'max-w-3xl' : 'max-w-md'}`}>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xl font-black tracking-wide text-orange-300 uppercase">{title}</h2>
        {onClose && <button className="hud-btn" onClick={onClose}>Close</button>}
      </div>
      {children}
    </div>
  </div>
);

const Row = ({ label, children }: any) => (
  <label className="flex items-center justify-between gap-3 py-1.5 text-sm">
    <span>{label}</span>{children}
  </label>
);

export function Screens() {
  const screen = useUI((s) => s.screen);
  const ready = useUI((s) => s.ready);
  const loadMsg = useUI((s) => s.loadMsg);
  const damage = useUI((s) => s.damage);
  const st = useUI((s) => s.settings);
  const stats = useUI((s) => s.stats);
  const achievements = useUI((s) => s.achievements);
  const showDebug = useUI((s) => s.showDebug);
  const set = (p: any) => game.setSettings(p);
  const close = () => game.closeScreen();
  if (screen === 'none') return null;
  if (screen === 'title')
    return (
      <div className="fixed inset-0 z-40 flex flex-col items-center justify-between py-10 px-4 bg-gradient-to-b from-black/60 via-transparent to-black/70">
        <div className="text-center">
          <div className="text-[11px] uppercase tracking-[0.5em] text-slate-300">Destruction sandbox</div>
          <h1 className="text-6xl sm:text-8xl font-black tracking-tight text-white" style={{ textShadow: '0 4px 30px rgba(255,120,50,.6)' }}>CITY BREAK</h1>
          <div className="text-slate-200 mt-1 tracking-widest">PORT MERIDIAN · v6.5 · 3.24 KM²</div>
          <div className="text-[10px] uppercase tracking-[0.35em] text-amber-300/90 mt-0.5">The Physics Fix Pass</div>
        </div>
        <div className="glass rounded-2xl p-5 text-center max-w-md w-full">
          <div className="text-[10px] uppercase tracking-widest text-slate-400">Lifetime damage</div>
          <Money value={damage} className="text-4xl font-black text-orange-400 tabular-nums" />
          <div className="text-xs text-slate-300 mt-3 leading-relaxed">
            Drag to orbit · wheel zooms toward the cursor · right-drag pans · WASD/QE/RF move<br />
            Real structural mass · 9 failure modes · 6-stop blackbody fire · hold TAB cutaway<br />
            F1 perf · F2 structure · F3–F10 shader atlas views · Sh+F9 stats · V lighting · U weather · Z slow-mo
          </div>
          <div className="flex gap-2 justify-center mt-4 flex-wrap">
            <button className="hud-btn on text-base" disabled={!ready} onClick={() => game.start()}>{ready ? 'Play' : loadMsg}</button>
            <button className="hud-btn" disabled={!ready} onClick={() => game.setScreen('challenges')}>Challenges</button>
            <button className="hud-btn" onClick={() => game.setScreen('settings')}>Settings</button>
            <button className="hud-btn" onClick={() => game.setScreen('achievements')}>Awards</button>
          </div>
        </div>
      </div>
    );
  if (screen === 'pause')
    return (
      <Frame title="Paused" onClose={close}>
        <div className="grid gap-2">
          <button className="hud-btn on" onClick={close}>Resume</button>
          <button className="hud-btn" onClick={() => game.setScreen('challenges')}>Contracts &amp; Challenges ({CHALLENGES.length})</button>
          <button className="hud-btn" onClick={() => { game.reset(); close(); }}>Reset city</button>
          <button className="hud-btn" onClick={() => game.setScreen('settings')}>Settings</button>
          <button className="hud-btn" onClick={() => game.setScreen('stats')}>Statistics</button>
          <button className="hud-btn" onClick={() => game.setScreen('achievements')}>Achievements</button>
          <button className="hud-btn" onClick={() => game.setScreen('title')}>Title screen</button>
        </div>
        <div className="mt-4 pt-3 border-t border-white/10">
          <div className="text-[10px] uppercase tracking-widest text-slate-400 mb-2">Fast-travel districts</div>
          <div className="grid grid-cols-2 gap-1.5">
            <button className="hud-btn on text-xs py-1 col-span-2" onClick={() => { game.jumpToDistrict('proving'); close(); }}>Proving Yard (Twin Towers &amp; Contracts)</button>
            {DISTRICTS.map((d) => (
              <button key={d.id} className="hud-btn text-xs py-1" onClick={() => { game.jumpToDistrict(d.id); close(); }}>{d.name}</button>
            ))}
          </div>
        </div>
      </Frame>
    );
  if (screen === 'challenges')
    return (
      <Frame title={`Demolition Contracts & Challenges ${challenges.completed.size}/${CHALLENGES.length}`} onClose={close} wide>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {CHALLENGES.map((c) => {
            const done = challenges.completed.has(c.id);
            return (
              <div key={c.id} className={`rounded-xl p-3 border text-xs flex flex-col justify-between gap-2 ${done ? 'border-emerald-400/70 bg-emerald-500/15' : c.isContract ? 'border-cyan-400/45 bg-cyan-500/10' : 'border-white/10 bg-white/5'}`}>
                <div>
                  <div className="flex justify-between items-center gap-1">
                    <span className={`font-bold text-sm ${c.isContract ? 'text-cyan-300' : 'text-orange-300'}`}>{c.title}</span>
                    {done ? <span className="text-emerald-300 font-bold">DONE</span> : c.isContract && <span className="text-[10px] text-cyan-200 uppercase">Brief</span>}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 mt-0.5">{c.district} · {c.tod} · {c.weather} · {c.timeLimit}s</div>
                  <div className="text-slate-200 mt-1.5 leading-snug">{c.desc}</div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-amber-300 font-semibold">{c.goalLabel}</span>
                  <button className="hud-btn on text-[11px] py-1 px-2.5" onClick={() => game.startChallenge(c.id)}>Launch</button>
                </div>
              </div>
            );
          })}
        </div>
      </Frame>
    );
  if (screen === 'settings')
    return (
      <Frame title="Settings" onClose={close}>
        <Row label={`Volume ${Math.round(st.volume * 100)}%`}><input type="range" min="0" max="1" step="0.05" value={st.volume} onChange={(e) => set({ volume: +e.target.value })} /></Row>
        <Row label={`Camera shake ${st.shake.toFixed(1)}x`}><input type="range" min="0" max="2" step="0.1" value={st.shake} onChange={(e) => set({ shake: +e.target.value })} /></Row>
        <Row label={`Particle density ${Math.round(st.particles * 100)}%`}><input type="range" min="0.2" max="1" step="0.05" value={st.particles} onChange={(e) => set({ particles: +e.target.value })} /></Row>
        <Row label={`Feed text size ${st.feedSize}px`}><input type="range" min="10" max="22" step="1" value={st.feedSize} onChange={(e) => set({ feedSize: +e.target.value })} /></Row>
        <Row label="Quality tier">
          <select className="bg-slate-800 rounded px-2 py-1" value={st.quality} onChange={(e) => set({ quality: e.target.value })}>
            {['auto', 'high', 'med', 'low', 'min'].map((q) => <option key={q} value={q}>{q}</option>)}
          </select>
        </Row>
        <Row label="Time of day (V)">
          <select className="bg-slate-800 rounded px-2 py-1" value={st.tod || 'noon'} onChange={(e) => set({ tod: e.target.value })}>
            {['overcast', 'noon', 'dusk', 'night', 'dawn'].map((q) => <option key={q} value={q}>{q === 'overcast' ? 'Overcast 09:00' : q === 'noon' ? 'Hard Sun 14:00' : q === 'dusk' ? 'Low Sun 18:30' : q === 'night' ? 'Night Fire-Lit' : 'Dawn'}</option>)}
          </select>
        </Row>
        <Row label="Weather (U)">
          <select className="bg-slate-800 rounded px-2 py-1" value={st.weather || 'clear'} onChange={(e) => set({ weather: e.target.value })}>
            {['clear', 'rain', 'storm'].map((q) => <option key={q} value={q}>{q}</option>)}
          </select>
        </Row>
        {[['shadows', 'Shadows'], ['bloom', 'Bloom'], ['vignette', 'Vignette and grain'], ['feed', 'Social feed'], ['responders', 'Emergency responders'], ['combat', 'Responder combat (opt-in)'], ['reducedMotion', 'Reduced motion'], ['cbSafe', 'Colour-blind safe dust (no red/green)']].map(([k, l]) => (
          <Row key={k} label={l}><input type="checkbox" className="w-5 h-5 accent-orange-500" checked={!!st[k]} onChange={(e) => set({ [k]: e.target.checked })} /></Row>
        ))}
        <div className="mt-3 flex gap-2 flex-wrap">
          <button className="hud-btn" onClick={() => ui.set({ showPerf: !ui.get().showPerf })}>Perf line (F1)</button>
          <button className="hud-btn" onClick={() => ui.set({ showStruct: !ui.get().showStruct })}>Structure HUD (F2)</button>
          <button className="hud-btn" onClick={() => ui.set({ showDebug: !showDebug })}>Debug (Shift+F9)</button>
          <button className="hud-btn" onClick={() => game.toggleRefCube()}>1.8m cube (Shift+F3)</button>
          <button className="hud-btn" onClick={() => game.toggleAudit()}>Geo audit (Shift+F4)</button>
          <button className="hud-btn" onClick={() => game.setScreen('reset')}>Wipe progress…</button>
        </div>
        <div className="mt-2 flex gap-1.5 flex-wrap items-center text-[11px]">
          <span className="text-slate-400 mr-1">Shader Atlas Views:</span>
          {[1, 2, 3, 4, 5, 6, 7, 8].map((id) => (
            <button key={id} className="hud-btn !px-2 !py-0.5 text-[10px]" onClick={() => game.setDebugView(id)}>
              F{id + 2}
            </button>
          ))}
        </div>
      </Frame>
    );
  if (screen === 'reset')
    return (
      <Frame title="Wipe everything?" onClose={close}>
        <p className="text-sm mb-3">This erases statistics, achievements, power settings and preferences. The city reset button does not do this.</p>
        <button className="hud-btn on" onClick={() => game.wipeAll()}>Yes, wipe all progress</button>
      </Frame>
    );
  if (screen === 'stats') {
    const t = stats, mins = Math.floor(t.playTime / 60);
    const rows = [['Play time', `${mins} min ${Math.floor(t.playTime % 60)} s`], ['Buildings destroyed', t.buildings], ['Bridges collapsed', t.bridges || 0], ['Vehicles destroyed', t.vehicles], ['Vehicles hijacked', t.hijacked], ['Tools used', t.weapons], ['Pedestrians affected', t.peds], ['Billboards destroyed', t.billboards], ['Bus stops destroyed', t.busstops], ['City resets', t.resets]];
    return (
      <Frame title="Statistics" onClose={close}>
        <div className="mb-3 text-center"><div className="text-[10px] uppercase tracking-widest text-slate-400">Estimated monetary damage</div><Money value={t.damage} className="text-4xl font-black text-orange-400" /></div>
        {rows.map(([a, b]) => <div key={a} className="flex justify-between py-1 border-b border-white/10 text-sm"><span>{a}</span><span className="tabular-nums">{b}</span></div>)}
      </Frame>
    );
  }
  if (screen === 'achievements')
    return (
      <Frame title={`Achievements ${Object.keys(achievements).length}/${ACHIEVEMENTS.length}`} onClose={close} wide>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {ACHIEVEMENTS.map((a) => {
            const got = !!achievements[a.id], hidden = a.secret && !got;
            return (
              <div key={a.id} className={`rounded-lg p-2 border text-xs min-h-[84px] ${got ? 'border-orange-400/70 bg-orange-500/15' : 'border-white/10 bg-white/5 opacity-70'}`}>
                <div className="font-bold">{hidden ? '???' : a.name}</div>
                <div className="text-slate-300 mt-1">{hidden ? 'Secret. Revealed when earned.' : a.line}</div>
                {got && <div className="text-orange-300 mt-1">Unlocked</div>}
              </div>
            );
          })}
        </div>
      </Frame>
    );
  return null;
}
