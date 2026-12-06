# DESIGN NOTES - CITY BREAK / PORT MERIDIAN

## Decisions where the spec was silent or conflicted with the environment
- **Stack:** the build environment fixes React + Vite + TypeScript + Tailwind, and `npm run build` must produce a single `dist/index.html`. The spec asked for "no framework, no bundler, no TypeScript". The *game* is framework-free (`src/game/*`, plain modules, `// @ts-nocheck`), React only renders the HUD/panels/screens (`src/ui/*`, `src/App.tsx`). three@0.187.0 and @dimforge/rapier3d-compat@0.21.0 are installed from npm and bundled (WASM inlined) instead of vendored files.
- **File layout:** the 28-file layout was not followed one-to-one. Merged/renamed: `pieces.ts` (instancing, adjacency, bodies, compounds, cull), `destruct.ts` (damage, blast, structural walk, fire), `buildings.ts`, `city.ts`, `vehicles.ts` + `vehicleTools.ts`, `weapons.ts`, `disasters.ts`, `feed.ts`, `stats.ts` (also holds the 20 achievements), `game.ts` (boot, loop, input, postfx, adaptive quality), `audio.ts` (also sfx). Extra files: `core.ts` (PRNG, bus, shared state, Rapier bootstrap), `camera.ts`, `peds.ts`.
- **One InstancedMesh for all building pieces** (+ one for cylinders) instead of "one merged mesh per building plus hidden pieces". Every piece is an instance; standing pieces have a static collider and no body. This gives 2 draw calls for ~8,200 pieces and makes "swap intact for pieces" free.
- **Windows** are drawn by an `onBeforeCompile` patch on the instanced material (per-piece window grid from instance scale, guarded by `#ifdef USE_INSTANCING`, with `customProgramCacheKey`), no textures.
- **Seeds:** city generation `genRng(20261201)` (including piece color jitter); gameplay `rnd(777)`. Both mulberry32 in `core.ts`.
- Input scheme: Space recentres on the cursor (as spec); **G** detonates TNT/C4; **Z** slow-mo (or plane zoom when piloting the plane); **C** cinematic wide shot; **V** toggles low sun; **Backspace** instant reset; digits 1-9 arm the first nine tools; **F3** debug overlay. Global shortcuts (`G`, `Z`, `V`, `Backspace`, `F3`) also work while piloting vehicles.
- Slow motion scales the simulated step (`world.timestep = (1/60) * timeScale`), the loop still runs and renders at full rate. Audio pitch follows `G.timeScale`.

## Destruction model (as built)
Piece = box/cylinder with material, toughness, mass, value. Building = list of pieces + adjacency (`up` = piece above rests on me, `side` = lateral contact). Support walk (`collapse()` in destruct.ts): bucketed 0-1 BFS from ground-touching pieces iterated to a fixed point with `needsOK`; going up is free, going sideways costs 1 and is capped by the material limit `L` (glass 2, concrete 2, brick 3, steel 6; per-building override). Pieces with `needs` (steel beams, pipe-rack runs) are only supported while all their anchors stand and remain supported - this is what makes a steel frame fail when one leg goes.
- Non-rigid buildings fall **floor by floor**: the lowest unsupported storeys are released first, further storeys on following beats (0.16-0.34 s), and a **secondary pass** (0.2-0.6 s later) lowers the lateral limit by one, so marginal sections that survived the first beat follow. 
- Rigid buildings (steel frames, chimneys, silos, cranes, ships) convert the unsupported cluster into ONE compound rigid body that topples, then splits into pieces when it lands (impact detected as a speed drop) or after 5 s.
- Falling pieces damage what they hit (throttled speed check, no contact events), so collapses chain. Impact dust/thumps use the same check.
- Steel damage per hit is capped at 0.5 of its toughness: it takes two separate hits (so a nuke's early heat wave bends, its pressure wave breaks).
- Persistence: damage and broken pieces stay until reset, so a half-destroyed building behaves differently later.

## Material table (config.ts MATERIALS)
| material | toughness | density | lateral limit L | chunk (m) | dust | notes |
|---|---|---|---|---|---|---|
| glass | 26 | 0.8 | 2 | 3.0 (towers use 6) | pale blue | fragile, shatter sound, tall = long collapse |
| concrete | 85 | 2.4 | 2 | 5.2 | grey | heavy, thumps |
| brick | 45 | 1.8 | 3 | 3.4 | terracotta | crumbles, leaning partial structures |
| steel | 150 (max 0.5 per hit) | 3.5 | 6 (frames: 1 + `needs`) | 4.0 | steel grey | rigid compound collapse |
| wood / leaf | 8 / 6 | 0.7 / 0.25 | - | - | tan / green | flammable (fire spreads) |
| tank | 45 | 0.5 | - | - | white | light, launches |

## Districts (what makes them different structurally)
- **Downtown** (NW): tall glass towers 8-15 floors, concrete mid-rises, plazas; landmark Meridian Spire (indestructible). Fragile, tall, long collapses.
- **Harbour** (NE): steel/concrete warehouses with wide roof slabs, container stacks, 3 quay cranes (rigid, topple), 2 ships, piers, real water with a sunken sea-floor collider (debris sinks), lighthouse landmark.
- **Old Quarter** (SW): dense small brick/concrete houses, narrow roads (75 m grid), market stalls, trees; flammable; clock tower landmark.
- **Industrial** (SE): steel frames (leg removal takes the frame), silos, chimneys (topple as one body), storage tanks (light, fly), pipe racks, factory halls; cooling tower landmark.

## Answer matrix (best / worst) - also shown in the tool tooltips
| tool | best against | worst against |
|---|---|---|
| TNT | a small target, precisely | an entire block |
| C4 | a planned multi-point hit | a moving target |
| Mine | traffic, chokepoints | structures |
| Rocket | single elevated target | crowds of debris |
| Missile | one specific building | area denial |
| Nuke | everything | subtlety, and the frame rate |
| Meteor | a single tower, vertically | wide districts |
| Orbital laser | cutting a line, sweeping | a solid steel frame |
| Black hole | removing a building whole | making debris |
| EMP | vehicles, electronics | buildings, entirely |
| Blade | one floor of a tower | anything on the ground |
| Tesla | clusters, wet streets | isolated targets |
| Earthquake | tall buildings, wide area | low masonry |
| Tornado | light structures, debris | reinforced steel frames |
| Volcano | long duration, fire spread | instant demolition |
| Thunderstorm | tall conductive things | low targets |
| Tsunami | coastal blocks, debris cull | inland targets |
| Tank | ground targets | air |
| Helicopter | chasing targets | precision |
| Gunship | sustained fire | being mobile |
| Plane | long strafing runs | tight spaces |
| Saucer | mischief | patience |

## Power slider
Every tool has 0.5x-2.0x, persisted per tool in localStorage. It multiplies radius and power together (and so impulse and number of pieces broken). Vehicle weapons read the slider of their vehicle id (`persist.power[kind]`) but the slider is only shown while a tool is armed, so it is set before spawning the vehicle.
