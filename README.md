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
| `npm run bench:v6` | Run v6.0 Part IX 600-frame headless CPU protocol, Q1 mass gate, Q5 check & 3 heap readings |

## Controls

- **Camera:** Left-drag to orbit · right-drag (or Shift+left-drag) to pan · scroll wheel to zoom toward cursor · `WASD` / `QE` / `RF` to move · `Space` focuses on cursor · double-click focuses with no tool armed.
- **Tools:** Click a tool on the right panel or press `1`–`9` (`1` Hammer, `2` Shaped Charge, `3` Incendiary, `4` Extinguisher, `5` TNT, `6` C4, `7` Rocket, `8` Missile, `9` Nuke), adjust the power slider (`0.5x`–`2.0x`), and click (or hold-drag for Orbital Laser) on the city. Press `Esc` to disarm / exit vehicle / pause.
- **Vehicles:** Click any active traffic vehicle with no tool armed to hijack it, or spawn one from the Vehicle category (`Tank`, `Car`, `Helicopter`, `Plane`, `Saucer`, `Gunship`). Press `X` or `Esc` to exit. Plane supports `Z` zoom and `T` thermal view; Gunship uses `1`–`3` for weapon stations.
- **Structural inspection & shortcuts:** Hold **`TAB`** for structural load-path cutaway (with hover collapse-prediction ghost) · `G` detonate placed TNT/C4 · `Z` toggle slow motion · `C` cinematic wide shot · `V` cycle lighting setup (Overcast 09:00 / Hard Sun 14:00 / Low Sun 18:30 / Night Fire-Lit) · `U` cycle weather (Clear / Rain / Storm) · `Backspace` reset city.
- **Diagnostics & v6.0 Shader Debug Views:** `F1` performance line (`med / p99 / >33 ms`) · `F2` structure/thermal HUD · `F3` Structure roles (`Shift+F3` 1.8 m reference cube) · `F4` Condition (`Shift+F4` G1–G7 geometry audit) · `F5` Root depth · `F6` Damage · `F7` Albedo flat · `F8` Texture fetch heat map · `F9` / `Shift+F1` full stats panel.

## v6.1 Highlights — *The Physics Fix Pass*

- **Unified projectile gravity (`9.81 m/s²`, Appendix F):** every thrown mass now falls at real-world g — tank shells (were `35`), plane bombs (were `25`), volcano/lava bombs (were `14.7`, launch speeds rescaled), pedestrian knockback (was `20`). Helicopter missiles keep their lift term (`0`) and say so where they differ. Closed-form `ballisticVelocity` low-arc solver (`tan θ = (v² − √disc) / (gR)`) with range/launch-speed assertions (`62/62` regression tests).
- **Sub-surface aim fix (gameplay):** shells aimed at water/seabed/craters used to detonate at the `y = 0.2` impact fuse ~55 m short of the aim point. `ctl_tank` now solves ballistics to `aimPt = (aim.x, max(aim.y, 0.25), aim.z)` so every reachable shot lands ON the aim.
- **Awake-cap force-sleep FIFO slice-rotation:** under the constitutional `MAX_AWAKE = 1200` cap, force-slept movers no longer hang frozen mid-air. Each frozen body queues for protected run-slices (`≥ 0.35 s` of continuous motion) with exact velocity memory (`fsVel/fsAng`), FIFO service by last-service time (no first-come starvation), and slot hand-over once a slice ends — worst-case service latency `(population / cap) × slice`, hard cap holds exactly, and settled bodies sleep permanently as physics would (a ballistic apex is slow, not resting). Verified at `cap=2` (extreme pressure) and `cap=10` (12 launched slabs all complete their arcs) in `scripts/test.ts`.
- **Measurement hardening:** settle-dependent challenge contracts (`M7` 1–3) evaluate continuously like the game instead of at one fixed sample frame (robust to any gameplay PRNG-stream shift; root-caused via isolated `scripts/c2_repro.ts`). Physics probe `14/14`; Part IX bench gates Q1/Q2/Q5 PASS; sims parity exact (`bodies 60 / colliders 8669` through `10` reset cycles).
- **Built on v6.0:** Preserves *The Weight and the Light* (true masses, Q1 `24.94×`, single-writer structure buffer `0/17,089`, heat field, 4-pass post chain) and v5.1's 3.24 km² city, 16 challenges, 3-deep Reverser.

## v6.0 Highlights — *The Weight and the Light*

- **Real mass & gravity (Gate Q1):** True densities (`concrete 2400`, `brick 1900`, `steel 7850`, `glass 2500`, `wood 600 kg/m³`) × effective structural cross-sections so slabs outweigh columns by **>= 10:1** (`24.94×` on Soft-Story Flats, `24.17×` live Rapier `body.mass()`), per-material friction/restitution/damping, adaptive solver iterations (`8` structural / `4` settle), `5 mm` penetration tolerance, strict secondary-settle sleep (`< 0.05 m/s` & `< 0.02 rad/s` for `0.6 s`), and mass-threshold hesitation (`< 6,000 kg` ignored; `120–250 ms` on sim `dt` only).
- **Mass-driven settle camera (`R3`) & impact aftermath (`B1–B4`):** Critically damped spring (`ζ = 0.85`, `sqrt(mass)` amplitude, `2.6–5.5 Hz` falling frequency, `80–140 ms` distance-scaled latency), delayed outward air-displacement dust curtains (`110–180 ms`, downwind-biased, peak opacity `300–600 ms`), ground surface answer decals/rings, and material acoustic decay tails (including `1.8 s` metallic steel ring).
- **Single-writer Structure Buffer (`R1` / Gate Q5) & Shaders:** One authorized solver-to-RGBA writer (`R=role/5`, `G=cond`, `B=hops/255`, `A=dmg`) feeding cutaway, `F3–F8` debug views, role-tinted dust, and honest transform-based sag (`cond < 0.6`, updating both instance matrix and Rapier static collider). Two-axis dominance-blend triplanar (`<= 7` fetches/frag, cap `8`), 1-octave analytic Worley craze cracks, joint contact-hardening AO, and 4-stage blackbody emissive fire ramp (`#3a0d05` → `#ffd08a`, `0.7 Hz` stage-4 pulse, non-fire emission `< 0.2`).
- **64×64 Heat Field (`R2`), 4-Pass Post Chain & Shadow Budget:** `64×64` RGBA `DataTexture` updated every `200 ms` on raw `dt` lighting the clamped dust shader (`1.5–40 px` medium / `1.5–56 px` high) and high-tier subtle thermal shimmer. Ordered 4-pass post chain (`RenderPass → UnrealBloomPass → GradePass → OutputPass` strictly LAST), anti-banding dither, texel-snapped collapse-frozen shadow map (`1024 px` medium / `2048 px` high), 4 lighting setups (`Overcast 09:00` default) with trigger-refreshed environment map (`<= 4/min`), boot-time Three.js constant verification, single `CLOCK` time source, layer query exclusion, disposal ledger, and single-item runtime auto-degrade.
- **Built on v5.1:** Preserves all 3.24 km² / 8 districts / 7 bridges / 17,089 pieces, 9 weapon-free failure modes, 100 ms raw-dt thermal engine, 16 challenges (4 contracts + 12 district), and 3-deep Reverser snapshots (`57/57` regression tests passed at release; `62/62` from v6.1).

## Documentation

See `city-break-sandbox-specification/` for v5.0/v6.0 docs (`EVIDENCE/V6_BENCH.txt`, `SPEC.md`, `SESSION_REPORT.md`, `HONESTY.md`, `STATE.md`, `MODES.md`, `FIRE.md`, `CONTRACTS.md`, `BUDGET.md`, `CUTS.md`, `STRUCTURE_NOTES.md`, `EVIDENCE/`) and archived v3.0 snapshots (`DESIGN_NOTES.md`, `HONESTY_REPORT.md`, `MEASUREMENTS.md`, `RESEARCH.md`, `BASELINE.md`).
