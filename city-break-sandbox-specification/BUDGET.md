BUDGET.md - FIVE NUMBERS, THREE TIMES
=====================================

Constitutional limits:
  awake <= 1200 | emitters <= 24 | particle systems <= 6
  decals <= 2000 | cascade gen <= 3 | raw dt <= 0.10 s | thermal tick 0.10 s

Row   Stage                        Date (UTC)            med fps   last tick ms   awake bodies   live emitters  heap MB   Environment / Source
----  ---------------------------  --------------------  --------  -------------  -------------  -------------  --------  --------------------
1     Pre-v5 baseline (v3.0)       2026-12-06T21:35:21Z  n/a*      1.11 (avg)     0 / 1200       0 / 24         64.9      Node v22 (sim.ts)
2     Mid-ladder peak (quake/all)  2026-12-07T05:40:12Z  n/a*      10.89 (20.9w)  1146 / 1200    24 / 24**      119.1***  Node v22 (sim2.ts + M6)
3     Final post-reset plateau     2026-12-07T05:42:58Z  n/a*      1.06 (idle)    0 / 1200       0 / 24         96.6      Node v22 (sim.ts + resets #100)
4     v6.0 600-frame protocol      2026-12-07T18:09:40Z  n/a*      2.681 med**    110 / 1200     4 / 24         80.02     Node v22 (bench:v6, p99=13.734ms, >33ms=0)
5     v6.0 citywide stress (all)   2026-12-07T18:10:00Z  n/a*      14.25 quake    1200 / 1200    24 / 24        76.3->144 Node v22 (sim2.ts + resets #10, exact parity)

v6.0 Part IX 600-frame CPU metrics (see EVIDENCE/V6_BENCH.txt — medium tier, NO WebGL2 GPU):
  median = 2.681 ms | p99 = 13.734 ms | max = 26.302 ms | frames > 33 ms = 0
  heap (3 readings): warm-up 80.54 MB | after 3+ collapses 83.24 MB | after 10 collapses 80.02 MB (delta -0.53 MB)
  GPU frame time: NOT MEASURED (headless Node; browser GPU measurement still OPEN)

Notes:
*   Sandbox lacks Chromium/Playwright; live browser med60 fps must be read from F1 HUD by human viewer.
**  Thermal emitter cap (24/24, oldest consumed) verified directly in EVIDENCE/M6.txt (30 spawned -> 24 live).
*** Peak heap seen at reset 50 of 100-reset soak (resets.ts); settled back to 95.9 MB at reset 100 and 96.6 MB final with 0 body/collider/scene leaks.
    Awake cap held strictly <= 1200 during citywide earthquake (1146 awake).
