> **Historical snapshot (superseded by v5.0/v5.1):** See `HONESTY.md` and `SESSION_REPORT.md` for current verification scope and open gates.

# HONESTY_REPORT.md — Verification Scope, Caveats & Known Limits (v3.0)

This report strictly separates what was **empirically executed and verified** from what **could not be executed** in the headless sandbox environment.

## 1. Verified in Sandbox (Executed, Exit Code 0)
- **Type checking:** `npm run typecheck` (`tsc --noEmit`) — **PASS** (note: most `src/game/*.ts` files preserve the repository's existing `// @ts-nocheck` header, so strict static type checking applies primarily to non-suppressed config/entry files; runtime contract tests back up `src/game/`).
- **Production build:** `npm run build` (`vite build` + `vite-plugin-singlefile`) — **PASS** (`69` modules, `dist/index.html` = `5,356.05 kB`, gzip `1,938.44 kB`).
- **Regression suite (`npm test`):** **29 / 29 PASS** (`7.6 s`), covering:
  - City layout (water clearance, container non-overlap, clock tower clearance, harbour & river crater guards).
  - Shader patch contract checks (`USE_INSTANCING`, `sampler2DArray uAlbedoArr`, `viewMatrix` view-space normal conversion, `uTileScale = 0.25`).
  - **D1:** Rapier `0.21.0` bit layout (`packGroups`), 5 armed vehicles (`plane`, `heli`, `saucer`, `tank`, `gunship`) firing both weapons for 600 ticks (10 s) each with **0 self-damage**, plus negative wall-hit test verifying armed heli missiles damage buildings ahead without injuring the shooter.
  - **D2:** `3.24 km²` (`9×`) footprint, 8 districts, 7 bridges, road graph, LOD0/LOD1 promotion & demotion hysteresis.
  - **D3:** Full-world `promoteAll()` headless geometry audit (`runGeometryAudit`, G1–G7) = **0 offenders**.
  - **D4:** Procedural PBR atlas `64 texels/m`, `5.25 MB` base / `7.00 MB` w/ mipmaps (`<= 32 MB`).
  - **D5:** TOD presets, rain/storm Tesla & dust/fire gameplay modifiers, `4,800` pooled particles, 3 distinct shake curves, `CAMERA.near >= 0.5`.
  - **D6:** Off-screen responder spawns verified against `THREE.Frustum` (`0` frustum spawns, `>= 1` spawned), stage 3 escalation, Dijkstra bridge rerouting on collapse.
  - **B8:** Grand Spire indestructible core, all 4 new tools (`crane`, `tunneler`, `levitator`, `reverser` 3-snapshot rewind), all 12 seeded challenges & win condition.
- **Physics & soak harnesses:**
  - `npm run sim`: **PASS** (cold build `561 ms`, idle avg `1.108 ms`, tower collapse steady-state `1.82–2.65 ms`, exact reset parity).
  - `npm run sim:all`: **PASS** (60 vehicles, 160 peds, all weapons, disasters & vehicles exercised, exact reset parity).
  - `npm run sim:resets`: **PASS 100 / 100** exact parity (`bodies=60`, `colliders=8436`, `scene=136`, `c2p=8371`, `c2v=60`, `dyn=0`, `awake=0`; heap `64.9 → 82.3 MB` after peak `112.5 MB` prior to GC).
- **Double full-world geometry audit:** `v3-final-1` = `0` offenders, `v3-final-2` = `0` offenders (down from `63`).
- **Live HTTP preview server:** Verified `HTTP/1.1 200 OK` gzip-compressed serving of the rebuilt `dist/index.html` on `0.0.0.0:4173`.

## 2. NOT Executed in Sandbox (Requires Real Browser / GPU)
No Chromium, Firefox, or Playwright binary is installed in this sandbox environment. Therefore, the following are **unverified by runtime screenshot or GPU execution** and should be spot-checked in the live preview:
- **WebGL2 GLSL compilation on actual GPU drivers** (specifically the triplanar `sampler2DArray` shader in `pieces.ts` and the gradient sky dome shader in `atmosphere.ts`). Shader syntax, hook names, `viewMatrix` availability, and Three.js's built-in `precision <p> sampler2DArray;` header (line 6280 of `three.module.js`) were inspected manually against `three@0.187.0` source, not compiled by ANGLE/Mesa.
- **Visual appearance & frame rate on real GPUs** (bloom balance across `dawn`/`noon`/`dusk`, rain streak visibility, fog density `FogExp2`, shadow bias/acne, triplanar texture aesthetic, window reflections, HUD layout on narrow mobile screens).
- **Web Audio API synthesis** (procedural SFX, slow-mo pitch scaling, collapse rumble).
- **Real pointer, wheel, touch pinch-zoom, and keyboard UX** (`F3`, `Shift+F3`, `F4`, `V`, `U`, `G`, `Z`, `Backspace`, vehicle chase controls).

## 3. Known Performance / Behaviour Caveats
- **Full reset time (`sim:resets`):** While `resetPieces()` itself takes **`11.3 ms`**, a full catastrophic reset in `scripts/resets.ts` (tearing down & respawning 60 vehicles, 160 peds, ground crater buffers, disasters, and hundreds of active dynamic debris bodies) averages **`555.1 ms`** (max `823.6 ms`) in Node. Interactive single resets with less active debris are faster, though users may feel a brief ~0.3–0.5 s hitch after wiping an entire district.
- **First-step WASM / broad-phase spike:** `sim.ts` logs `worst 98.86 ms` during `t+1s` and `sim2.ts` logs `worst 87.2 ms` on the first `tnt` step due to initial WASM JIT / Rapier broad-phase allocation; subsequent ticks settle to `1.1–2.6 ms` idle/single-tower and `5–12 ms` under stacked map-wide disasters (`quake` peaked at `1,935` simultaneous dynamic bodies).
- **Streaming sweep peak:** Flying `1,500 m` across the map averages **`0.298 ms/frame`**, with a single `6.351 ms` peak when crossing into the dense Downtown/Spire border.
- **No automated test checks `// @ts-nocheck` removal:** Preserving existing `// @ts-nocheck` avoids an unrelated repo-wide type-annotation rewrite; newly introduced logic is covered by runtime assertions in `scripts/test.ts`.
