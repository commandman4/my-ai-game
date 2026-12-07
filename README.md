# City Break — Port Meridian

A 3D browser city-destruction sandbox built with Three.js (`0.187`), Rapier3D (`@dimforge/rapier3d-compat`), React 19, Vite, and Tailwind CSS.

The application lives in **`city-break-sandbox-specification/`**.

**Play online (GitHub Pages):** https://commandman4.github.io/my-ai-game/ *(auto-deployed from `main` via `.github/workflows/pages.yml`)*

## Getting Started

```bash
cd city-break-sandbox-specification
npm ci
npm run dev
```

Build a standalone single-file bundle (`dist/index.html`):

```bash
npm run build
npm run preview
```

## Scripts (`city-break-sandbox-specification/`)

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server |
| `npm run build` | Production single-file build (`dist/index.html`) |
| `npm run preview` | Preview the built bundle |
| `npm run typecheck` | Run `tsc --noEmit` (note: most modules still carry `// @ts-nocheck`) |
| `npm test` | Run headless regression tests (`scripts/test.ts`) |
| `npm run sim -- base\|roof\|nuke` | Headless downtown tower collapse simulation + reset check |
| `npm run sim:all` | Exercise all weapons, disasters, and vehicles headless + leak check |
| `npm run sim:resets` | Run 100 consecutive destroy-and-reset cycles (pass a count arg to override) |

## Controls

- **Camera:** Left-drag to orbit · right-drag (or Shift+left-drag) to pan · scroll wheel to zoom toward cursor · `WASD` / `QE` / `RF` to move · `Space` focuses on cursor · double-click focuses with no tool armed.
- **Tools:** Click a tool on the right panel or press `1`–`9` (`1` Hammer, `2` Shaped Charge, `3` Incendiary, `4` Extinguisher, `5` TNT, `6` C4, `7` Rocket, `8` Missile, `9` Nuke), adjust the power slider (`0.5x`–`2.0x`), and click (or hold-drag for Orbital Laser) on the city. Press `Esc` to disarm / exit vehicle / pause.
- **Vehicles:** Click any active traffic vehicle with no tool armed to hijack it, or spawn one from the Vehicle category (`Tank`, `Car`, `Helicopter`, `Plane`, `Saucer`, `Gunship`). Press `X` or `Esc` to exit. Plane supports `Z` zoom and `T` thermal view; Gunship uses `1`–`3` for weapon stations.
- **Structural inspection & shortcuts:** Hold **`TAB`** for structural load-path cutaway (with hover collapse-prediction ghost) · `G` detonate placed TNT/C4 · `Z` toggle slow motion · `C` cinematic wide shot · `V` cycle time of day (Dawn / Noon / Dusk) · `U` cycle weather (Clear / Rain / Storm) · `Backspace` reset city.
- **Diagnostics:** `F1` performance line · `F2` structure/thermal HUD · `F3` debug overlay · `Shift+F3` 1.8 m scale reference cube · `F4` geometry audit overlay.

## v5.1 Highlights

- **3.24 km² Port Meridian** (8 districts, 7 destructible bridges, 17,089 pieces across 1,367 buildings, Proving Yard with 4 structural test archetypes).
- **Structural collapse engine:** 5 support roles, AABB contact graph + upward root-identity BFS, weapon-free 9-mode classifier (`PANCAKE`, `LEAN_TO`, `A_FRAME`, `V_FRAME`, `CANTILEVER`, `ZIPPER`, `DOMINO` with live rigid-compound impact transfer, `INSTABILITY`, `SECTION`), realistic `-9.81 m/s²` gravity.
- **100 ms raw-dt thermal engine:** 4-stage heating, concrete/masonry spalling, monotonic condition ratchet, 24 synced thermal/visual fire emitters (`extinguish` removes both thermal & visual flames with zero re-heating), and gap-free tsunami quenching.
- **16 seeded challenges:** 4 v5.0 Demolition Brief contracts (`1 THE TWO CHARGES`, `2 THE DIRECTION`, `3 THE PANCAKE`, `THE MATCH`) with settle-timing & anti-cheese validation, plus 12 district challenges (including exact shell/core checks on `Hollow The Spire`).
- **3-deep Reverser snapshots:** Full piece/thermal/structural rewind (`cond`, `temp`, `spall`, `timberMass`, `lastMode`, bridge `intact`, district counts, pending collapse cancellation, static tilt reset) plus automatic pre-blast snapshots for placed C4/TNT detonations, mines, and disasters.

## Documentation

See `city-break-sandbox-specification/` for v5.0/v5.1 docs (`SPEC.md`, `SESSION_REPORT.md`, `HONESTY.md`, `STATE.md`, `MODES.md`, `FIRE.md`, `CONTRACTS.md`, `BUDGET.md`, `CUTS.md`, `STRUCTURE_NOTES.md`, `EVIDENCE/`) and archived v3.0 snapshots (`DESIGN_NOTES.md`, `HONESTY_REPORT.md`, `MEASUREMENTS.md`, `RESEARCH.md`, `BASELINE.md`).
