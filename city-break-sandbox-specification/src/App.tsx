// @ts-nocheck
import { useEffect, useRef } from 'react';
import { game } from './game/game';
import { Panel, TopBar, Feed, Toasts, VehicleHud, Debug, useUI } from './ui/Hud';
import { Screens } from './ui/Screens';

export default function App() {
  const ref = useRef<HTMLCanvasElement>(null);
  const booted = useRef(false);
  const s = useUI();
  useEffect(() => {
    if (booted.current || !ref.current) return;
    booted.current = true;
    game.init(ref.current).catch((e) => console.error('[boot]', e));
  }, []);
  const playing = s.screen !== 'title';
  return (
    <div className={s.settings.reducedMotion ? 'reduce' : ''}>
      <canvas id="game" ref={ref} />
      <div id="flash" className="fixed inset-0 z-[15] bg-white pointer-events-none" style={{ opacity: 0 }} />
      <div id="cursor-label" className="fixed left-0 top-0 z-30 pointer-events-none text-xs font-bold px-2 py-1 rounded bg-black/70 text-orange-300" style={{ display: 'none' }} />
      {s.ready && playing && (
        <>
          <TopBar />
          <Panel />
          <VehicleHud />
        </>
      )}
      {s.ready && <Feed />}
      <Toasts />
      <Debug />
      {!s.ready && s.screen === 'title' && null}
      <Screens />
      {!s.ready && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#0b0f14]">
          <div className="text-center">
            <div className="text-4xl font-black tracking-tight text-white">CITY BREAK</div>
            <div className="text-slate-400 mt-2 text-sm animate-pulse">{s.loadMsg}</div>
          </div>
        </div>
      )}
    </div>
  );
}
