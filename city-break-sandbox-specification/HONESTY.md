HONESTY.md - CLAIM TAXONOMY & UNVERIFIED ITEMS
==============================================

Updated: 2026-12-07T18:10:00Z (v6.0 — The Weight and the Light)

0. v6.0 MEASURED CLAIMS & OPEN GATES (Rule P5 — see EVIDENCE/V6_BENCH.txt)
- TypeScript typecheck (tsc --noEmit): 0 errors (11/30 strict TS/TSX files incl. v6.ts).
- Production bundle (vite build): dist/index.html = 5,660.99 kB (2,029.84 kB gzip), 71 modules.
- Regression suite (npm test): 57/57 PASS (47 v3.0/v5.0/v5.1 + 10 v6.0 gate/mechanism tests).
- Gate Q1 (mass ratio >= 10:1): PASS — Soft-Story Flats 34,560 / 1,385 kg = 24.94x
  (live Rapier body.mass() = 31,894 / 1,319 kg = 24.17x), Twin Tower A/B 49.80x.
  Before v6.0 this ratio was 2.0x on Soft-Story Flats and 0.6x (inverted) on Twin Tower A.
- Gate Q5 (R1 single-writer RGBA structure buffer): PASS — 0 / 17,089 mismatches vs GPU aStruct.
- Part IX 600-frame headless CPU protocol (10 collapses + fire, Node v22.22.3):
  median = 2.681 ms | p99 = 13.734 ms | max = 26.302 ms | frames > 33 ms = 0.
  3 heap readings (heapUsed): warm-up 80.54 MB | 3+ collapses 83.24 MB | 10 collapses 80.02 MB (-0.53 MB).
- sim / sim:all / sim:resets -- 10: ALL PASS; exact entity parity on reset
  (bodies=60, colliders=8669, scene=136, c2p=8604, c2v=60, dyn=0, awake=0).
- C-19 boot constant check: Three r187 / Rapier 0.21.0 — all 12 required exports PRESENT.
- EXPLICITLY OPEN (NOT MEASURED — no Chromium/Playwright/GPU driver in sandbox):
  * Gate Q2 GPU / real browser frame time (medium & high tiers at 1280x720 / 1920x1080)
  * Gate Q3 pause test (human aesthetic/readability judgement on paused mid-collapse frame)
  * Gate Q4 five-shot test (human judgement across Overcast, Hard Sun, Low Sun, Night, Cutaway)
  * Live WebGL2 GLSL shader compilation of the patched onBeforeCompile + Dust + Grade shaders
  * Live Web Audio ear check (incl. 1.8 s steel impactTail ring)
  * Prior v5.0 human gates G3, G4, G5.

--- Prior v5.0 snapshot (retained for provenance) ---
Date: 2026-12-07T05:44:44Z

1. MEASURED CLAIMS (backed by named tool output in EVIDENCE/ or test logs)
- TypeScript typecheck (tsc --noEmit): 0 errors.
- Single-file production bundle (vite build): dist/index.html = 5,400,778 bytes
  (1,953.96 kB gzip), 70 modules, 0 external <script/link/img> runtime URLs.
- Geometry audit G1-G7 (runGeometryAudit): 0 offenders on initial LOD0 window
  AND 0 offenders with all 1,367 buildings promoted (17,089 pieces).
- Regression suite (npm test): 39/39 PASS (29 v3.0 + 10 v5.0 Milestone tests).
- Role totals (M1): COLUMN=985, BEARING_WALL=8863, SLAB=5623, CORE=166,
  FRAME=1452; sum = 17,089 (0 mismatches).
- Gate G1 (EVIDENCE/C1.txt): Harbour Annex mid-slab roots [1, 2] -> [1] after
  south wall marked moved=true; U=27, L=15, R=[1].
- Gate C2 (EVIDENCE/C2.txt): 0 forbidden tool/building words in classifyFailure;
  same tool (hammer) on identical Twin Towers produced 4 live modes
  (LEAN_TO, A_FRAME, PANCAKE, CANTILEVER).
- Gate G2 numeric signatures (EVIDENCE/M4.txt): PANCAKE avgHoriz=0.21 m,
  LEAN_TO 0 detach at 0.42 s (600 ms hold) and dz=+6.44 m at 2.0 s,
  CANTILEVER attached at 0.83 s and snapped by 1.50 s, cascade cap b.gen=3.
- Thermal engine (EVIDENCE/M6.txt): 100 ms raw-dt accumulator, 5-tick (0.50 s)
  tab-return clamp, 4 stages, 84 spalling chips, pink concrete tint at 270 C,
  extinguisher 0 condition restore, 8.00 C/s cooling, stage-4 release at 816 C,
  24-emitter cap evicting oldest 6 of 30 spawned.
- Contracts (EVIDENCE/M7.txt): numeric validators pass for 1, 2, 3, and 10,
  and 3-charge negative case is blocked for Contract 1.
- Soak & resets (sim, sim:all, sim:resets): awake peak 1146 <= 1200 under
  citywide quake; 100/100 resets with exact parity (bodies=60, colliders=8669,
  scene=136, c2p=8604, c2v=60, dyn=0, awake=0, final heap 96.6 MB).

2. OBSERVED CLAIMS (human browser session required - NONE CLAIMED HERE)
- No Chromium, Firefox, or Playwright binary exists in this sandbox.
- Therefore NO visual rendering, WebGL2 shader compilation on a real GPU,
  browser med60 fps, Web Audio ear check, or pointer/TAB interaction has been
  observed inside a real browser window in this turn.

3. REAL BUGS FOUND AND FIXED DURING THIS RUN
- Cladding initially entered boundary L / root set R ([1, 3, 4] instead of [1]);
  fixed in structure.ts so cladding never holds structural root IDs or joins L.
- Zero-area diagonal corner kissing put all 5 floor slabs into core.up[];
  fixed in pieces.ts buildAdjacency() by requiring > 0.04 m bearing overlap.
- isOnOneSide() returned true when 12 core pieces sat at (0,0) plus 1 canopy
  at (+11.3, 0); fixed by requiring mean offset >= 1.2 m from U centroid.
- isOverhangingCantilever() used OR instead of AND on heightSpan <= 4.5 m,
  tagging a 5-storey wall stack as CANTILEVER; fixed to require heightSpan <= 4.5 m.
- isTallSlender() checked partial bay U width instead of building aspect ratio,
  tagging a peeled side bay as DOMINO; fixed to check building h/minBase >= 2.6.
- measureDebrisSpread() measured distance from building centre instead of piece
  rest footprint, penalizing stationary corner columns on Contract 3; fixed.
- Three print bugs in the first EVIDENCE capture (leaving east_prop on case 3,
  reading flats.standing and fCol.state after reset()) were caught on readback
  and regenerated cleanly.

4. ASSERTED / OPEN ITEMS (worth zero until verified by human in browser)
- Gate G3 (silent visual naming of >= 4 modes with sound off): OPEN.
- Gate G4 (fresh player passes >= 2 contracts without help): OPEN.
- Web Audio anti-click ear test (zero pops, -3 dB creak duck, 800 ms quiet-after): OPEN.
- Real-GPU browser frame rate (F1 med60 fps >= 45 fps during collapse): OPEN.
- Volume 4 Mythic Layer remains GATED and UNBUILT until G3 and G4 pass.
