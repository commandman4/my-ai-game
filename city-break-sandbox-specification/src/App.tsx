// @ts-nocheck
import { useEffect, useRef } from 'react';
import { game } from './game/game';
import { ui } from './game/store';
import { Panel, TopBar, Feed, Toasts, VehicleHud, Debug, useUI } from './ui/Hud';
import { Screens } from './ui/Screens';

export default function App() {
  const ref = useRef<HTMLCanvasElement>(null);
  const booted = useRef(false);
  const ready = useUI((s) => s.ready);
  const screen = useUI((s) => s.screen);
  const loadMsg = useUI((s) => s.loadMsg);
  const bootError = useUI((s) => s.bootError);
  const reducedMotion = useUI((s) => s.settings.reducedMotion);
  useEffect(() => {
    if (booted.current || !ref.current) return;
    booted.current = true;
    game.init(ref.current).catch((e) => {
      console.error('[boot]', e);
      ui.set({ bootError: e?.message || String(e) || 'Failed to start game.' });
    });
  }, []);
  const playing = screen !== 'title';
  return (
    <div className={reducedMotion ? 'reduce' : ''}>
      <canvas id="game" ref={ref} />
      <div id="flash" className="fixed inset-0 z-[15] bg-white pointer-events-none" style={{ opacity: 0 }} />
      <div id="cursor-label" className="fixed left-0 top-0 z-30 pointer-events-none text-xs font-bold px-2 py-1 rounded bg-black/70 text-orange-300" style={{ display: 'none' }} />
      {ready && playing && (
        <>
          <TopBar />
          <Panel />
          <VehicleHud />
        </>
      )}
      {ready && <Feed />}
      <Toasts />
      <Debug />
      {ready && <Screens />}
      {!ready && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#0b0f14] p-4">
          <div className="text-center max-w-md">
            <div className="text-4xl font-black tracking-tight text-white">CITY BREAK</div>
            {bootError ? (
              <div className="mt-4 glass rounded-xl p-4 border-rose-400/50 text-left">
                <div className="text-xs uppercase tracking-widest text-rose-300 font-bold">Startup error</div>
                <p className="text-sm text-slate-200 mt-1 break-words">{bootError}</p>
                <p className="text-xs text-slate-400 mt-2">WebGL2 and WebAssembly are required to run Port Meridian.</p>
                <button className="hud-btn on mt-3" onClick={() => window.location.reload()}>Reload</button>
              </div>
            ) : (
              <div className="text-slate-400 mt-2 text-sm animate-pulse">{loadMsg}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
