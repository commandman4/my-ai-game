> **Historical snapshot (superseded by v5.0/v5.1):** Current world counts (`17,089` pieces, `1,367` buildings, `-9.81 m/s²` gravity) live in `STATE.md`, `BUDGET.md`, and `SESSION_REPORT.md`.

# BASELINE.md — Pre-v3.0 Overhaul Snapshot

Captured `2026-12-06T20:58:30Z` on branch `arena/8fbbbf7f-my-ai-game` at commit `f73c80d` (merged to `main` at `596b0ad`).

## Versions
- Node.js: `v22.22.3`
- Three.js: `three@0.187.0` (`THREE.REVISION = 187`, WebGL2 / `#version 300 es`, `DataArrayTexture`, `PMREMGenerator`, `FogExp2` verified present)
- Rapier: `@dimforge/rapier3d-compat@0.21.0` (`R.version() = "0.21.0"`)
  - **Empirical InteractionGroups check (`interaction_groups.d.ts` + runtime `castRayAndGetNormal`):** high 16 bits = membership (`groups << 16`), low 16 bits = filter mask (`mask & 0xffff`), mutual test `((a >>> 16) & b) !== 0 && ((b >>> 16) & a) !== 0`.
  - `QueryFilterFlags.EXCLUDE_SENSORS = 8`.
  - `castRayAndGetNormal` length 8 (`ray, maxToi, solid, filterFlags, filterGroups, excludeCollider, excludeRigidBody, filterPredicate`).
  - `intersectionsWithShape` length 9 (`shapePos, shapeRot, shape, callback, filterFlags, filterGroups, excludeCollider, excludeRigidBody, filterPredicate`).
- Legacy Three.js patterns (`PCFSoftShadowMap`, `new THREE.Clock`, `CubeUVReflectionMapping`): **0 matches**.

## Bundle & Test Baseline
- `npm run typecheck`: PASS (`tsc --noEmit`)
- `npm run build`: PASS in 3.27 s — `dist/index.html` **5,280.44 kB** (`1,912.32 kB` gzip, 63 modules)
- `npm test`: PASS — **19 / 19** (`scripts/test.ts`)
- `npm run sim -- base`: Halcyon Court `0/232` standing, idle avg **1.156 ms**
- `npm run sim -- roof`: Halcyon Court `61/232` standing, idle avg **1.143 ms**
- `npm run sim -- nuke`: Halcyon Court `0/232` standing, idle avg **0.910 ms**
- `npm run sim:all`: reset `bodies 1062 -> 43`, `colliders 8456`, `dyn 0`, `scene 116`, post-reset avg **1.60 ms**
- `npm run sim:resets`: **100 / 100** parity (`bodies 43`, `colliders 8456`, `scene 116`, `c2p 8410`, `c2v 43`, `dyn 0`, `awake 0`), heap `48.5 -> 75.8 MB`, reset avg **300.7 ms**, max **456.1 ms**

## World & Defect Baseline
| Metric | Baseline (v0.1.0) | v3.0 Target |
|---|---|---|
| Playable area | `600 × 600 m` (**0.36 km²**) | `>= 8x` (`1800 × 1800 m` = **3.24 km²**, 9.0x) |
| Districts | 4 (`downtown`, `old`, `harbour`, `industrial`) | 8 (`downtown`, `old`, `harbour`, `industrial`, `residential`, `airport`, `riverford`, `spire`) |
| Landmarks | 4 | 8+ (incl. The Spire w/ indestructible core, 7 destructible bridges over river) |
| Pieces / Buildings / Colliders | 8,410 pieces / 956 buildings / 8,413 colliders | Streamed LOD0+LOD1 from data with hysteresis |
| `collisionGroups` usage in `src/` | **0 sites** | All colliders & queries classified (`WORLD`/`DEBRIS`/`VEHICLE`/`PROJECTILE`/`PED`/`SENSOR`) |
| Raycast / shape-cast filters | `core.ts:75` omits `filterFlags`/`filterGroups`/`excludeRigidBody`; `destruct.ts:61,340` omits all filters | Filtered with `EXCLUDE_SENSORS`, group mask, `excludeRigidBody` |
| Geometry audit (`src/game/audit.ts`) | **63 offenders** (54 `badBases` incl. Bus Stop floating +0.25 m; 9 `overlaps` incl. Cargo Vessel vs Pier `[6,0.5,2]`, Port Light vs Tree, Tree vs Traffic Light, Tree vs Tree) | **0 offenders** twice in a row |
| Procedural PBR textures | Flat vertex/instance colour only (`0` bytes texture data, `0` normal/roughness maps) | Seeded albedo + height-derived normal + roughness `DataTexture` sets (<= 32 MB), triplanar on buildings/debris |
| Shadow map & post chain | Basic setup | `PCFShadowMap` 2048, PMREM env, sky dome, `FogExp2`, ACES + `SRGBColorSpace`, post ending in `OutputPass` |
| Camera shake | Single shake | 3 distinct curves (`recoil`, `explosion`, `rumble`) + dynamic FOV |
| AI | Simple loop traffic & wander peds | Road graph w/ bridge rerouting, 2 s headway, crowd flee from last blast, 3-stage responders + belief + Director |
| Extra content | Base tools | 4 new tools (`crane`, `tunneler`, `levitator`, `reverser`), TOD (`dawn`/`noon`/`dusk`), weather (`clear`/`rain`/`storm`), 12 seeded challenges |

## Aircraft / Vehicle D1 Audit Findings
- Zero `collisionGroups` / `solverGroups` anywhere in `src/`.
- `ctl_plane`: bombs spawned at `v.pos.y - v.def.hy - 1.2` with velocity `_f * v.spd * 0.6` and **no downward velocity**, **no `armTimeMs`**, **no `minArmDistance`**, **no `ownerId` blast exclusion**, allowing rising debris or climbing fuselage intersections to self-detonate.
- `ctl_saucer`: charged beam cast from `v.pos` (inside hull), overcharge at 3 s called `vehicles.hurt(v, 9999, 'self')` (self-kill during sustained fire), beam `boom()` did not exclude shooter vehicle.
- `ctl_tank` & `ctl_heli`: aiming past fuselage let shells/MG blasts hit near or inside own hull; `raycast()` only passed `excludeCollider`, not `excludeRigidBody`, `filterFlags`, or `filterGroups`.
- `destruct.ts:61,340`: `intersectionsWithShape` passed zero filter args.

## Post-v3.0 Comparison Delta (`2026-12-06T21:35:21Z`)
| Metric | Pre-v3.0 Baseline | Post-v3.0 Final | Delta / Outcome |
|---|---|---|---|
| Playable area | `600 × 600 m` (**0.36 km²**) | `1800 × 1800 m` (**3.24 km²**) | **9.0×** |
| Districts | 4 | 8 | **2.0×** |
| Destructible river bridges | 0 | 7 (`x = -720..720`, step `240 m`) | +7 w/ Dijkstra rerouting |
| Pieces / Buildings | 8,410 / 956 | **16,718 / 1,246** | **1.99× pieces / 1.30× bldgs** |
| Active colliders at `(0,0)` | 8,413 | **8,376** (461 LOD0 promoted) | **−37 colliders** despite 9× world |
| Geometry audit (`audit.ts`) | **63 offenders** | **0 offenders** (`v3-final-1` & `v3-final-2`) | **−100%** (2 consecutive clean runs) |
| PBR textures | 0 bytes | **5.25 MB** base / **7.00 MB** w/ mips (`64 texels/m`) | 22% of 32 MB cap |
| Vehicle self-damage (5 armed, 10 s) | Vulnerable | **0 self-damage** (600 ticks × 5 vehicles) | D1 resolved + negative wall test |
| Particle pool capacity | 2,600 | **4,800** (`3,000` dust + `1,800` glow) | +85% pooled |
| Tools / Challenges | 18 / 0 | **22 / 12 seeded challenges** | +4 tools (`crane`, `tunneler`, `levitator`, `reverser`) |
| Single-file bundle (`dist/index.html`) | `5,280.44 kB` (`1,912.32 kB` gz) | `5,356.05 kB` (`1,938.44 kB` gz) | `+75.61 kB` raw / `+26.12 kB` gz |
| `npm test` suite | **19 / 19** | **29 / 29** | +10 v3.0 regression tests |
| `sim:resets` (100 iterations) | **100 / 100** (`c2p=8410, c2v=43`) | **100 / 100** (`c2p=8371, c2v=60`) | Exact parity, heap `64.9 -> 82.3 MB` |

