> **Historical snapshot (superseded by v5.0/v5.1):** See `BUDGET.md`, `STATE.md`, and `EVIDENCE/` for current v5.0/v5.1 measurements.

# MEASUREMENTS.md — Port Meridian v3.0 Quantitative Benchmarks

Captured `2026-12-06` on Node.js `v22.22.3` (`three@0.187.0`, `@dimforge/rapier3d-compat@0.21.0`, `vite@7.3.7`). All numbers below are measured directly from command output against the final tuned v3.0 build (`dist/index.html`).

## 1. Pre-v3.0 vs Post-v3.0 Summary

| Metric | Pre-v3.0 (`f73c80d`) | Post-v3.0 (Final) | Target | Status |
|---|---:|---:|---|---|
| Playable area | `0.36 km²` (`600×600 m`) | **`3.24 km²`** (`1800×1800 m`) | `>= 2.88 km²` (`>= 8×`) | **PASS (9.0×)** |
| Districts | 4 | **8** | 8 | **PASS** |
| Destructible river bridges | 0 | **7** | 7 | **PASS** |
| Road graph nodes / edges | — | **39 / 64** | Connected | **PASS** |
| Total pieces / buildings | `8,410 / 956` | **`16,718 / 1,246`** | Streamed world | **PASS** |
| Active colliders at `(0,0)` | `8,413` | **`8,376`** (`461` LOD0 bldgs) | Bounded via LOD | **PASS** |
| Geometry audit (G1–G7) | `63` (`54 badBases`, `9 overlaps`) | **`0` / `0`** (2 consecutive runs) | `0` twice | **PASS** |
| PBR texture memory (base / w/ mips) | `0 MB` | **`5.25 MB` / `7.00 MB`** | `<= 32 MB` | **PASS (22% cap)** |
| PBR texel density | — | **`64 texels/m`** (`256²` / `4 m` tile) | Uniform | **PASS** |
| Camera near / far plane | `1.0 / 4500 m` | **`0.6 / 4800 m`** | `near >= 0.5 m` | **PASS** |
| Pooled particle capacity | `2,600` | **`4,800`** (`3,000` dust + `1,800` glow) | `>= 4,000` | **PASS** |
| Traffic vehicles / pedestrians | `43 / 80` | **`60 / 160`** (`1.8 m` ped scale) | Rich crowd | **PASS** |
| Tools / seeded challenges | `18 / 0` | **`22 / 12`** | `+4 tools / 12` | **PASS** |
| `dist/index.html` raw / gzip | `5,280.44 kB` / `1,912.32 kB` | **`5,356.05 kB` / `1,938.44 kB`** | Single-file | **PASS (+1.4% gz)** |
| Automated unit/regression tests | `19 / 19` | **`29 / 29`** (`7.6 s`) | All pass | **PASS** |

## 2. Cold Startup & Streaming Timings (Headless Node)

| Operation | Measured (ms) | Notes |
|---|---:|---|
| `initPhysics()` (Rapier WASM load) | `52.4 ms` | One-time init |
| `getTexturePack()` (6 building PBR layers + asphalt) | `188.6 ms` | Seeded 3-octave `fbm` `Uint8Array` (cached singleton) |
| `buildCity()` + `initDestruct()` (post-cache) | `366.2 ms` | `< 400 ms` target (`16,718` pieces, `1,246` buildings) |
| Total cold init (`sim.ts` combined) | `561 ms` (`607.2 ms` split) | Includes WASM + textures + city + initial LOD0 promotion |
| `resetPieces()` alone | `11.3 ms` | In-place collider/matrix/snapshot reset |
| Streaming fly-across (`x: -750 → +750 m`, 121 frames, 1,319 ops) | `0.298 ms` avg / `6.351 ms` max | `maxOpsPerFrame = 12`, `promoteDist = 460`, `demoteDist = 620` |

## 3. District Piece Distribution (`16,718` total)

| District | Pieces | Notable Features |
|---|---:|---|
| `spire` | `3,729` | **The Grand Spire** (`142 m` w/ indestructible steel core & hollowable glass shell) |
| `downtown` | `3,430` | High-rise commercial towers, plazas, arterial avenues |
| `old` | `2,704` | Brick townhouses, market stalls, clock tower landmark |
| `harbour` | `2,341` | Deep bay (`x∈[320,900], z∈[-900,-440]`), cranes, containers, warehouses, cargo vessels |
| `residential` | `1,890` | Bayside Heights homes & mid-rise apartments |
| `riverford` | `1,303` | `80 m` navigable river (`z∈[370,450]`), **7 destructible bridges** |
| `industrial` | `1,026` | Warehouses, tanks, smokestacks, conductive steel yards |
| `airport` | `295` | Runway, ATC tower, hangars, radar, Terminal & Concourse B |

## 4. Physics Simulation (`npm run sim` & `npm run sim:all`)

- **`npm run sim` (`Halcyon Works`, 136 pieces, top `50.1 m` at `(-270, -170)`)**:
  - `t+1s` avg `5.74 ms` (worst `98.86 ms` initial WASM JIT / broad-phase warmup on first burst), `standing 0/136`, `destroyed: true`
  - `t+2s..t+8s` avg **`1.82–2.65 ms`**, worst `2.13–5.76 ms`
  - `settle` avg **`2.23 ms`** (`dyn 169`, `awake 112`)
  - Post-reset exact parity: `bodies 0`, `colliders 8376`, `dyn 0`, `standing 136`
  - Idle physics step: **`1.108 ms`** avg (worst `3.34 ms`)
- **`npm run sim:all` (60 vehicles, 160 peds, sequential full arsenal + all disasters + all vehicles)**:
  - Weapons (`tnt`, `mine`, `rocket`, `missile`, `meteor`, `emp`, `blade`, `tesla`, `blackhole`, `laser`, `nuke`): `0.92–2.48 ms` avg step
  - Disasters (`quake` `12.05 ms` peak w/ `1,935` max dyn, `tornado` `10.44 ms`, `volcano` `7.54 ms`, `storm` `5.59 ms`, `tsunami` `8.42 ms`)
  - Vehicles (`tank` `11.38 ms`, `car` `8.29 ms`, `heli` `7.24 ms`, `plane` `6.56 ms`, `saucer` `5.31 ms`, `gunship` `4.96 ms`)
  - Clean reset: `bodies 1265 -> 60`, `colliders 8436`, `dyn 0`, `scene 136`, post-reset avg **`2.31 ms`**

## 5. 100-Iteration Reset Stress Test (`npm run sim:resets`)

| Checkpoint | `bodies` | `colliders` | `scene` | `c2p` | `c2v` | `dyn` | `awake` | Heap (MB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Baseline | 60 | 8,436 | 136 | 8,371 | 60 | 0 | 0 | `64.9` |
| Reset 25 | 60 | 8,436 | 136 | 8,371 | 60 | 0 | 0 | `96.2` |
| Reset 50 | 60 | 8,436 | 136 | 8,371 | 60 | 0 | 0 | `112.5` |
| Reset 75 | 60 | 8,436 | 136 | 8,371 | 60 | 0 | 0 | `81.8` |
| Reset 100 | 60 | 8,436 | 136 | 8,371 | 60 | 0 | 0 | `88.3` |
| Final | **60** | **8,436** | **136** | **8,371** | **60** | **0** | **0** | **`82.3`** |

- Result: **100 / 100 exact parity**, zero body/collider/scene/map leaks; full reset (including traffic respawn, ground vertex reset, ped reset, debris cleanup) avg **`555.1 ms`**, max **`823.6 ms`**.

## 6. Geometry Audit (2 Consecutive Full-World Runs)

```text
[v3-final-1] nonUnitParents=0 degenerate=0 colliderMismatch=0 invertedNormals=0 badBases=0 coplanarDecals=0 overlaps=0 total=0
[v3-final-2] nonUnitParents=0 degenerate=0 colliderMismatch=0 invertedNormals=0 badBases=0 coplanarDecals=0 overlaps=0 total=0
```

## 7. Adaptive Quality Tier Hysteresis

Tiers: `['high', 'med', 'low', 'min']` (`promoteDist/demoteDist`: `460/620`, `390/550`, `320/480`, `260/420`).
- `25 ms` for `1.5 s` (short spike `< 2 s`): tier stays `0` (`high`)
- `25 ms` for `+1.0 s` (sustained `> 2 s`): drops to tier `1` (`med`)
- `16 ms` for `15 s` (`14–20 ms` deadband): stays `1` (`med`)
- `10 ms` for `5 s` (short recovery `< 10 s`): stays `1` (`med`)
- `10 ms` for `+6 s` (sustained `> 10 s`): steps back to `0` (`high`)
- Total transitions in 60 s window: **`2`** (strictly `<= 3/min` oscillation cap).
