# DESIGN_NOTES.md — Port Meridian v3.0 Architecture

## Overview
**CITY BREAK: Port Meridian v3.0** is a browser-based, single-file-bundle 3D destruction sandbox built with Three.js `0.187.0` (WebGL2), Rapier3D `0.21.0` (`@dimforge/rapier3d-compat`), React `19.2.6`, and Vite `7.3.7` (`vite-plugin-singlefile`).

All gameplay state lives in decoupled TypeScript modules under `src/game/` so the entire physics, world-generation, AI, weapons, and geometry-audit stack executes natively in headless Node (`scripts/test.ts`, `sim.ts`, `sim2.ts`, `resets.ts`). React (`src/ui/Hud.tsx`, `src/ui/Screens.tsx`) subscribes to a lightweight `useSyncExternalStore` store (`src/game/store.ts`).

## Core Subsystems (v3.0 Overhaul)

### D1 — Collision Filtering & Self-Damage Elimination (`src/game/groups.ts`, `vehicleTools.ts`, `destruct.ts`)
- Six distinct collision groups (`WORLD`, `DEBRIS`, `VEHICLE`, `PROJECTILE`, `PED`, `SENSOR`) packed with Rapier 0.21.0's high-16 membership / low-16 filter convention (`packGroups`).
- Raycasts & shape queries pass `QueryFilterFlags.EXCLUDE_SENSORS`, group masks (`QUERY_PROJECTILE`, `QUERY_AIM`, `QUERY_SIGHT`, `QUERY_DYNAMIC`), `excludeCollider`, and `excludeRigidBody`.
- Muzzle clearance (`ensureMuzzleClear`), armed-in-flight thresholds (`armTime`, `minArmDistance`, `canDetonate`), downward bomb release impulse on planes, removal of saucer self-kill overcharge, and `ownerId`/`excludeBody` blast exclusions ensure zero vehicle self-damage under sustained fire.

### D2 — 9× World, 8 Districts, River & Bridges, LOD Streaming (`config.ts`, `city.ts`, `buildings.ts`, `pieces.ts`)
- World spans **`1800 × 1800 m` (`3.24 km²`)**, 9× the pre-v3.0 `600 × 600 m` footprint.
- **8 districts:** `downtown`, `spire`, `harbour` (bay `x∈[320,900], z∈[-900,-440]`), `old`, `industrial`, `residential` (Bayside Heights), `airport` (runway, ATC tower, hangars, radar, Terminal & Concourse B), and `riverford` (`80 m` river `z∈[370,450]`).
- **7 destructible bridges** at `x = -720..720` (step `240 m`) wired directly into a `39`-node, `64`-edge arterial road graph with Dijkstra routing (`city.findRoute`).
- **The Grand Spire** (`142 m` at `(0, -600)`): outer curtain-wall shell destructible piece-by-piece around an indestructible central steel core; emits `spire_hollowed` once the outer shell collapses.
- **LOD0 ↔ LOD1 streaming** (`streamBuildings`) around camera focus with hysteresis (`460 m` promote / `620 m` demote, scaled across `high`/`med`/`low`/`min` quality tiers).

### D3 — Automated Geometry Audit (`src/game/audit.ts`)
- Checks seven classes of defects: **G1** non-unit parent scales, **G2** degenerate boxes/zero-area geometry, **G3** piece/collider mismatches, **G4** inverted triangle winding, **G5** floating/sunk bases, **G6** coplanar decal z-fighting, **G7** static piece overlaps.
- Accessible both headless (enforced as 0-offender assertion in `npm test`) and in-game via **`F4`** (red wireframe highlight markers) alongside a **`Shift+F3`** `1.8 m` human-scale reference cube.

### D4 — Procedural PBR & Triplanar Shader (`src/game/textures.ts`, `pieces.ts`)
- Deterministic seeded `Uint8Array` albedo, Sobel height-derived normal, and roughness maps packed into WebGL2 `DataArrayTexture` (`6` building layers) + ground asphalt `DataTexture` (`64 texels/m`, `5.25 MB` base / `7.00 MB` w/ mipmaps).
- `onBeforeCompile` triplanar projection anchored to each piece's rest pose (`aRestPos`) blends window facades, vertical ground grime (`0–6 m`), tall-tower sky lift, rain wetness darkening/roughness drop (`uRain`), and view-space normal perturbations.

### D5 — Atmosphere, Weather Synergy, FX & Camera (`atmosphere.ts`, `fx.ts`, `camera.ts`)
- Gradient sky dome shader, `FogExp2`, procedural `PMREMGenerator` environment lighting, 2048×2048 `PCFShadowMap` tracking focus, `OutputPass` post-processing chain.
- **Time of day** (`dawn`, `noon`, `dusk`, shortcut `V`) and **Weather** (`clear`, `rain`, `storm`, shortcut `U`). Weather modifies gameplay: rain/storm boost **Tesla** damage & hops (`1.45×` / `1.85×`) and range (`1.35×` / `1.65×`), settle dust faster (`1.85×` / `2.4×` drag), dampen fire spread (`0.4×` / `0.2×`), spawn rain streak particles, and trigger ambient storm lightning.
- **4,800 pooled particles** (`3,000` dust + `1,800` glow), persistent aftermath smoke/ember plumes (cap 24, rain-quenched), **3 distinct camera shake curves** (`recoil`, `explosion`, `rumble`), and dynamic FOV scaled by chase vehicle speed & blast trauma (`near = 0.6 m`, `far = 4800 m`).

### D6 — Traffic FSM, Crowd AI & Pacing Director (`vehicles.ts`, `peds.ts`, `ai.ts`)
- **Traffic (`60` vehicles):** 5-state FSM (`CRUISE`, `FOLLOW`, `YIELD`, `FLEE`, `STOPPED`), 2 s headway spacing, river-crossing graph commuters that immediately reroute via Dijkstra when `bridge_down` fires.
- **Pedestrians (`160` peds, `1.8 m` scale):** 4-state FSM (`WANDER`, `STARTLE`, `FLEE`, `DOWN`) fleeing away from nearby explosions.
- **AI Director (`director`):** 3 escalation stages (`heat >= 14 / 36 / 68`), belief/last-known incident position, retreat below `35%` HP, **strictly off-screen spawns** verified against `THREE.Frustum` (`isInsideCameraFrustum`, `>= 180 m` from focus), `spectacleLocked` spawn freeze during massive collapses (`awake > 220` or `dynCount > 82%` budget), and opt-in `settings.combat` (off by default).

### B8 — Extra Tools, Rewind Snapshots & Challenges (`weapons.ts`, `challenges.ts`, `Hud.tsx`, `Screens.tsx`)
- **4 new tools:** `crane` (swinging steel wrecking-ball pendulum), `tunneler` (subterranean charge firing 7 sequential sinkhole craters), `levitator` (anti-gravity dome hoisting debris/vehicles for 4.5 s before slamming them down), and `reverser` (restores standing piece state from a **3-deep snapshot ring buffer** auto-captured before destructive activations).
- **12 seeded challenges** spanning all 8 districts, bridges, The Grand Spire, storm Tesla chains, airport raid, cranes, levitator, traffic gridlock, and metro damage goals, plus district fast-travel in the Pause menu.
