STATE.md - CURRENT CANONICAL PROJECT STATE
==========================================

Updated: 2026-12-08T14:40:00Z
Version: v6.5.0 — The Shader Atlas
Branch: arena/f7d1c775-my-ai-game
Deliverable: city-break-sandbox-specification/dist/index.html
P1 Decision: integrate_into_v3 (retained 3.24 km^2 world + v5.0 structural spine + v6.0 mass/light + v6.5 Shader Atlas)

LADDER POSITION
- Completed (MEASURED in headless Node): v5.0 M0-M9, v6.0 Q1/Q5/Part IX CPU, v6.5 G1-G5 (static/CPU/WASM) + 17-file `/shaders/` atlas
- Open (requires real WebGL2 GPU browser + human viewer): v6.5 G6 (GPU ms budgets), G7 / v6.0 Q2-GPU / Q3 / Q4 / F3-F10 visual sign-off
- Gated / Out of Scope: Volume 4 Mythic Layer (P4)

WORLD & BUNDLE NUMBERS
- Buildings: 1,367 (incl. 5 Proving Yard structures inside Downtown block 3,2)
- Pieces:    17,089 (roles: COL=985 WALL=8863 SLAB=5623 CORE=166 FRM=1452)
- Shaders:   17 canonical `/shaders/**/*.glsl` files (`16` `// SERVES:`, `1` `// DECORATIVE: rain on window`)
- Atlases:   `512x512` RGBA8 Noise Atlas (`1.00 MB`) + `64x64` 5 Hz Field Atlas + `2,000` Meso Decal Pool (`10 cm..3 m`) + `128`-face EnvCube
- Colliders: 8,609 initial static (8,669 w/ 60 traffic vehicles), scene children = 137
- Gravity:   -9.81 m/s^2
- Bundle:    5,705.69 kB raw / 2,044.83 kB gzip (90 modules, 0 external URLs)
- Tests:     61/61 PASS | sim:all PASS | sim:resets 10/10 PASS | bench:v6 CPU median 2.36 ms (p99 15.18 ms)
- Audit:     0 / 0 offenders (initial window & full promoteAll)
- Constitutional caps: awake peak <= 1200 | emitters <= 24 | cascade gen <= 3 | meso decals <= 2000

NEXT ACTION
Open live WebGL2 preview to verify F3-F10 Shader Atlas debug views (`F8` Fetch Count, `F9` Emissive Ownership zero-magenta, `F10` Overdraw) and run human visual gates Q3/Q4/G7.
