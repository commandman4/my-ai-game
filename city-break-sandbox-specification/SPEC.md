SPEC.md - CITY BREAK v5.0 (INTEGRATED WITH PORT MERIDIAN v3.0)
==============================================================

P1 HUMAN OVERRIDE (RECORDED 2026-12-07)
Human explicitly selected "integrate_into_v3": retain the 3.24 km^2 single-file
Three.js + Rapier3D Port Meridian bundle (dist/index.html, zero runtime external
requests, GitHub Pages deploy), 8 districts, 7 bridges, vehicles, PBR textures,
and weather, while upgrading the structural, thermal, audio, feel, contract,
and diagnostic spine to Master Edition v5.0.

THESIS
The failure mode is chosen by the support pattern, never by the weapon.

FIVE SUPPORT ROLES
0  COLUMN        vertical point load carrier
1  BEARING_WALL  vertical distributed load carrier
2  SLAB          horizontal floor/roof plate
3  CORE          vertical + lateral-stability shaft
4  FRAME         connected beam/truss/bracing assembly

FAILURE MODES (9 IN CLASSIFIER; ALL 9 DISPATCHED WITH DISTINCT MOTION RULES)
- PANCAKE      floor-by-floor 60-120 ms stagger, horizontal velocity x 0.15, flat stack
- LEAN_TO      hinge LINE, 600 ms hold with zero detachment, 900 ms far-to-near wave
- V_FRAME      mid-span removed, ends hold; downward impulse scaled (1 - d/dmax)
- A_FRAME      edges drop inward, centre held 450 ms, single-frame release
- CANTILEVER   1.25 s quadratic droop (no break), then root sever
- ZIPPER       travelling linear wave at 40 ms per station
- DOMINO       rigid rotation about base edge, 0.62 momentum transfer on contact
- INSTABILITY  lateral buckling kick first (0.35 s), then vertical drop
- SECTION      immediate clean severance

CONTROLS (KEYS)
- F1 / Sh+F1   perf line (median fps 60, p99, >33ms, awake, emitters, heap) / full debug overlay
- F2           structure HUD (5 role counts, unsupported, pieces per root, mode, temp)
- F3 / Sh+F3   STRUCTURE debug view / 1.8 m human-scale reference cube
- F4 / Sh+F4   CONDITION debug view / geometry audit wireframe markers (G1-G7)
- F5..F10      ROOT DEPTH (F5), DAMAGE (F6), ALBEDO FLAT (F7), FETCH COUNT (F8), EMISSIVE OWNERSHIP (F9; Sh+F9 debug panel), OVERDRAW (F10)
- TAB (hold)   structural cutaway (instant colour swap by role + unsupported + ghost)
- V / U / Z    cycle time-of-day / cycle weather / slow-mo toggle
- G / Backspace detonate placed charges / reset city
- Left click   use armed tool (or hijack vehicle if none armed)
- Drag / Wheel orbit & zoom (right-drag pan, WASD/QE/RF move)

TOOLS ADDED BY v5.0
- hammer       removes one structural piece (cladding -> no structural effect)
- shaped       shaped cutting charge (clean geometric severance)
- incendiary   ignites structural piece into 100 ms thermal clock
- extinguisher removes heat (-220 C) & quenches fire; restores ZERO condition

SYSTEMS OUT OF SCOPE / GATED
- Volume 4 Mythic Layer (ground liquefaction, hurricane stripping, firestorm pump,
  fatigue, overpressure rings, remaining 10 archive buildings) - GATED per Part XIII
- Floating damage numbers & per-building health bars (condition via colour/shape/sound)
- Contracts 5-9, 11-12 (designed in v5.0, unbuilt; 1, 2, 3 + 10 built alongside v3.0 challenges)

PERFORMANCE CONSTITUTION
- Awake rigid bodies <= 1200 (sleep oldest first above cap)
- Fire emitters      <= 24 (consume oldest on cap)
- Cascade depth      <= 3 generations per building (enforced at classify time)
- Raw dt clamp       <= 0.10 s
- Thermal tick        0.10 s fixed accumulator on RAW dt (clamp 0.50 s), cool 8.0 C/s
- Active flood fill   upward BFS keeping distinct root IDs (cap 8), moved pieces skipped
