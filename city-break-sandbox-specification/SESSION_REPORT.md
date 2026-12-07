SESSION_REPORT.md - CITY BREAK v5.0 INTEGRATED UPDATE
=======================================================

Date: 2026-12-07T05:44:44Z
Branch: arena/8fbbbf7f-my-ai-game (integrated inside city-break-sandbox-specification/)
Artefact: city-break-sandbox-specification/dist/index.html (5,400,778 B / 1,953.96 kB gz)

NOTE ON ORDER: Per v5.0 Host Protocol, Section 5 (WHAT IS NOT HERE) appears FIRST.

------------------------------------------------------------------------
5. WHAT IS NOT HERE (OPEN GATES, UNBUILT ITEMS & UNVERIFIED CLAIMS)
------------------------------------------------------------------------
- Gate G3 (silent proof clips / human naming >= 4 failure modes with sound off):
  OPEN. This sandbox contains no Chromium/Playwright/ffmpeg screen recorder.
  Numeric motion signatures are measured in EVIDENCE/M4.txt, not eye-tested.
- Gate G4 (fresh human reads 1-line contract briefs and passes >= 2):
  OPEN. Numeric validators are measured in EVIDENCE/M7.txt, not playtested.
- Real-browser WebGL2 rendering, F1 med60 fps on a GPU, Web Audio ear check
  (mass voice smoothness, -3 dB creak duck, 800 ms quiet-after), and hold-TAB
  cutaway visual legibility in greyscale: NOT OBSERVED in this sandbox.
- Volume 4 Mythic Layer (liquefaction, wind stripping, firestorm pump, fatigue,
  mass events, remaining 10 archive buildings): GATED & UNBUILT per P4 / Part XIII.
- Contracts 4, 5, 6, 7, 8, 9, 11, 12: UNBUILT (see CUTS.md). Mandatory 1-3 plus
  bonus 10 THE MATCH are built alongside the 12 retained v3.0 challenges.
- Pure no-bundler rewrite: OVERRIDDEN by human P1 decision "integrate_into_v3".

------------------------------------------------------------------------
1. SCOPE & P1 OVERRIDE
------------------------------------------------------------------------
Human resolved the P1 contradiction ("this is an update" -> integrate_into_v3).
Temporary city-break-v5/ folder was removed per P6 (one canonical artefact).
The existing 3.24 km^2 Port Meridian world (8 districts, 7 bridges, vehicles,
PBR textures, weather, 12 challenges) is preserved while its collapse, thermal,
audio, feel, contract, and diagnostic spine has been upgraded to v5.0.

------------------------------------------------------------------------
2. MILESTONE LADDER STATUS (M0 - M9)
------------------------------------------------------------------------
  M0  Docs & 3 instruments (F1, F2, error ring)    DONE  (EVIDENCE/M0.txt)
  M1  5 support roles summing to piececount        DONE  (17,089/17,089, 0 mismatch)
  M2  AABB contact graph + upward root-ID BFS      DONE  (Gate G1 PASS, EVIDENCE/C1.txt)
  M3  Ordered weapon-free 9-mode classifier        DONE  (0 tool refs, EVIDENCE/C2.txt)
  M4  9 distinct motion rules + MAX_GEN=3 cap      DONE  (Gate G2 PASS, EVIDENCE/M4.txt)
  M5  Silent visual proof clips (sound off)        OPEN  (Gate G3 needs human viewer)
  M6  100 ms raw-dt 4-stage thermal + spalling     DONE  (EVIDENCE/M6.txt)
  M7  Contracts 1, 2, 3 + bonus 10 THE MATCH       DONE* (Gate G4 needs human tester)
  M8  Feel, TAB cutaway, ghost, report, audio      DONE  (EVIDENCE/M8.txt)
  M9  Reports, HONESTY.md, 3-row BUDGET.md         DONE  (Gate G5 pending G3/G4)

  * Automated numeric validators passed; human comprehension check pending.

------------------------------------------------------------------------
3. KEY FILES ADDED / UPDATED
------------------------------------------------------------------------
- src/game/structure.ts   New v5.0 structural/thermal/feel/instrument module
- src/game/pieces.ts      5 roles, moved=true Rule 2, bearing-patch up[], cutaway,
                          ghostSet, MAX_AWAKE=1200 sleep-oldest, full reset parity
- src/game/destruct.ts    Upward BFS collapse dispatcher, 9 motion rules,
                          100 ms raw-dt thermal clock, 24-emitter cap, extinguish,
                          removePieceDirect, dust skirt replacing boom ring
- src/game/buildings.ts   4 proving archetypes (Soft-Story Flats, Harbour Annex,
                          Cored Twin Towers A/B w/ canopy, Meridian School)
- src/game/city.ts        Proving Yard inside Downtown block (3,2) w/ 0 overlaps
- src/game/config.ts      Gravity set to -9.81 m/s^2; added hammer, shaped,
                          incendiary, extinguisher tools
- src/game/weapons.ts     Handlers for hammer, shaped, incendiary, extinguisher
- src/game/audio.ts       Continuous sawtooth mass voice, creak (-3 dB duck),
                          800 ms quiet-after, rate-limited spallPop, anti-click laws
- src/game/challenges.ts  Contracts 1, 2, 3 + 10 THE MATCH w/ exact validators
- src/game/game.ts        F1/F2/TAB bindings, aim-change predictRemoval ghost,
                          raw-dt thermal call, non-nesting hesitation, guardedTick
- src/game/store.ts       UI fields for F1/F2/cutaway/afterReport/error ring
- src/ui/Hud.tsx          F1 perf line, F2 structure HUD, TAB legend, 1-line
                          after-report strip, invisible-until-fired error ring
- src/ui/Screens.tsx      v5.0 title, Contracts badge, Proving Yard fast-travel
- scripts/test.ts         39 regression tests (29 v3.0 + 10 v5.0)

------------------------------------------------------------------------
4. VERIFICATION SUMMARY (MEASURED)
------------------------------------------------------------------------
- npm run typecheck: 0 errors
- npm run build:     5,400.78 kB (1,953.96 kB gz), 70 modules, 3.45 s, 0 external URLs
- npm test:          39/39 PASS (9.86 s)
- npm run sim:       PASS (17,089 pcs, 1,367 bldgs, idle avg 1.057 ms)
- npm run sim:all:   PASS (quake peak awake 1,146 <= 1,200; clean reset)
- npm run sim:resets: PASS 100/100 (bodies 60, colliders 8,669, scene 136, heap 96.6 MB)
- Dual geometry audit: 0 initial / 0 full-world promoteAll offenders

------------------------------------------------------------------------
6. HUMAN BROWSER ACCEPTANCE CHECKLIST (TO CLOSE G3, G4, G5)
------------------------------------------------------------------------
1. Open the live preview (:4173) -> Menu -> Fast-travel "Proving Yard".
2. Press F1 (perf line) and F2 (structure HUD); hold TAB to inspect cutaway.
3. Mute sound and verify visually:
   - Soft-Story Flats: remove all 4 ground columns -> PANCAKE straight down.
   - Harbour Annex: remove south ground wall -> 600 ms hold then LEAN_TO south.
   - Twin Tower A: remove east canopy prop -> 1.25 s droop then CANTILEVER snap.
   - Twin Tower B: remove 6 perimeter columns (keep core) -> A_FRAME around core.
4. Unmute: verify continuous low mass voice, creak ducking, zero clicks,
   and 800 ms quiet-after breath when rubble settles.
5. Open Challenges -> run Contracts 1, 2, 3, and THE MATCH from their 1-line briefs.
6. Ignite a column with Incendiary -> watch spalling chips & pink tint (~270 C),
   cool with Extinguisher -> confirm F2 min cond does NOT recover.
