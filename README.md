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
- **Tools:** Click a tool on the right panel (or press `1`–`9`), adjust the power slider (`0.5x`–`2.0x`), and click (or hold-drag for Orbital Laser) on the city. Press `Esc` to disarm / exit vehicle / pause.
- **Vehicles:** Click any active traffic vehicle with no tool armed to hijack it, or spawn one from the Vehicle category. Press `X` or `Esc` to exit. Plane supports `Z` zoom and `T` thermal view; Gunship uses `1`–`3` for weapon stations.
- **Global shortcuts:** `G` detonate placed TNT/C4 · `Z` toggle slow motion · `C` cinematic wide shot · `V` toggle low sun · `Backspace` reset city · `F3` debug overlay.

## Documentation

See `city-break-sandbox-specification/` for `DESIGN_NOTES.md`, `HONESTY_REPORT.md`, `MEASUREMENTS.md`, and `RESEARCH.md`.
