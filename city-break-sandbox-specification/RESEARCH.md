# RESEARCH

Claims below are the ones that influenced code. "VERIFIED IN CODE" = I ran it in Node (scripts/*.ts) or the build; nothing here was verified in a real browser.

| CLAIM | SOURCE | REVISION | VERIFIED IN CODE |
|---|---|---|---|
| three.js has `THREE.Timer` (core export) | node_modules/three/build/three.core.js (`class Timer`) | three@0.187.0 (installed) | build OK; used in game.ts with `timer.connect(document)` and `timer.update()` with NO argument |
| EffectComposer/RenderPass/UnrealBloomPass/ShaderPass/OutputPass import from `three/addons/postprocessing/*` | node_modules/three/examples/jsm/postprocessing | 0.187.0 | build OK (module resolution); not rendered |
| `@dimforge/rapier3d-compat` inlines WASM, `await RAPIER.init()` first | package contents (dist/rapier.mjs) | 0.21.0 | scripts/sim.ts runs it in Node |
| Rapier `castRayAndGetNormal`, `intersectionsWithShape(..., QueryFilterFlags.EXCLUDE_FIXED)`, `setEnabledRotations`, `body.sleep()`, `world.timestep` setter | dist/pipeline/world.d.ts, dist/dynamics/rigid_body.d.ts | 0.21.0 | exercised in scripts/sim2.ts (every weapon/disaster/vehicle ran without exceptions) |
| Static colliders cost per step even when everything sleeps (~0.15 ms per 1,000 in this sandbox) | measured: scripts/idle2.ts | 0.21.0 | 100 colliders 0.08 ms, 3,000 0.49 ms, 10,000 1.53 ms |
| Sleeping bodies are cheap | rapier docs (cited in spec) | - | partly: settled scene step time falls to the static-collider floor (~1.4 ms here) |
| PCFSoftShadowMap removed in r186 | spec section 3.1.1 | r186 | I used PCFShadowMap; not independently re-checked against release notes |
| Negative-delta trap with connected Timer | spec section 3.1.1 | r186/r187 | followed the documented pattern; delta also clamped to [0, 0.1] |
| City Smash 2 feature list, reviews | spec section 2.5 URLs | - | NOT re-fetched in this session; I relied on the spec text. No web research was done. |
