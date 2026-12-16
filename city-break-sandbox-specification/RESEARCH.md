# RESEARCH.md — Verified API Contracts & Engineering Decisions (v3.0)

All findings below were verified directly against installed packages in `city-break-sandbox-specification/node_modules/` and runtime headless execution on Node.js `v22.22.3`.

## 1. `@dimforge/rapier3d-compat@0.21.0` InteractionGroups Bit Layout

- **Checked file:** `node_modules/@dimforge/rapier3d-compat/dist/geometry/interaction_groups.d.ts` + runtime `castRayAndGetNormal` probe.
- **Finding (critical):** Rapier 0.21.0 encodes **membership in the HIGH 16 bits (`bits 16..31`)** and **filter mask in the LOW 16 bits (`bits 0..15`)**:
  ```ts
  packGroups(membership, filter) = (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0
  ```
  Two masks interact iff `((a >>> 16) & (b & 0xffff)) !== 0 && ((b >>> 16) & (a & 0xffff)) !== 0`. Reversing the halves silently breaks all filtering.
- **Query APIs verified:**
  - `QueryFilterFlags.EXCLUDE_SENSORS = 8`
  - `world.castRayAndGetNormal` accepts **8 arguments** `(ray, maxToi, solid, filterFlags, filterGroups, excludeCollider, excludeRigidBody, filterPredicate)`
  - `world.intersectionsWithShape` accepts **9 arguments** `(shapePos, shapeRot, shape, callback, filterFlags, filterGroups, excludeCollider, excludeRigidBody, filterPredicate)`
- **Broad-phase caveat:** Newly inserted static/kinematic/dynamic colliders are not hit by scene queries until after `world.step()` updates the query pipeline. Tests and spawn verification account for this explicitly.

## 2. `three@0.187.0` WebGL2 Shader Contracts

- **Checked file:** `node_modules/three/build/three.module.js` (`THREE.REVISION = 187`, WebGL2 / `#version 300 es`).
- **`sampler2DArray` precision qualifier:** Confirmed declared automatically by Three.js WebGL2 program header at line `6280`: `precision ${parameters.precision} sampler2DArray;` — safe to use `uniform sampler2DArray uAlbedoArr;` inside `onBeforeCompile` fragment shaders without triggering GLSL ES 3.00 missing-precision compile errors.
- **Built-in `viewMatrix`:** Confirmed declared in both vertex (line `6538`) and fragment (line `6706`) shaders.
- **Normal space in `<normal_fragment_maps>`:** Three.js `MeshStandardMaterial` expects `normal` in **view space** at `#include <normal_fragment_maps>`. World-space triplanar normal perturbations (`wn`) are therefore transformed with `normalize((viewMatrix * vec4(wn, 0.0)).xyz)` before blending with `normal`.
- **Instancing guard:** Vertex patches guard `instanceMatrix` usage under `#ifdef USE_INSTANCING` and supply unique `customProgramCacheKey()` strings (`citybreak-triplanar-pbr-box`, `citybreak-triplanar-pbr-cyl`) so un-instanced materials never collide in Three.js's shader cache.
- **Post-processing chain:** Ends with `OutputPass` (`RenderPass` → `UnrealBloomPass` → `ShaderPass(PostShader)` → `OutputPass`) using ACES filmic tone mapping and `SRGBColorSpace` output. Zero deprecated patterns (`PCFSoftShadowMap`, `new THREE.Clock`, `CubeUVReflectionMapping`).

## 3. Headless-Safe Procedural PBR Texture Synthesis

- **Problem:** `HTMLCanvasElement` / `OffscreenCanvas` are unavailable in headless Node simulation and regression scripts (`sim.ts`, `test.ts`, `audit.ts`).
- **Decision:** Synthesize all textures into deterministic seeded `Uint8Array` buffers backing `THREE.DataArrayTexture` (6 building layers: concrete, brick, glass/curtainwall, steel, wood/roof, foliage) and `THREE.DataTexture` (ground asphalt).
- **Performance tuning:** Capping `fbm()` to 3 octaves cut procedural synthesis time to **`188.6 ms`** while keeping `256×256` RGBA layers over `4 m` world tiles (**`64 texels/m`**) at **`5.25 MB` base / `7.00 MB` with mipmaps** (22% of the `32 MB` ceiling).
- **Triplanar rest-position UVs:** Passing `aRestPos` per piece instance keeps textures anchored to each fractured debris chunk as it rotates and tumbles (no texture swimming).

## 4. LOD0 / LOD1 Streaming Hysteresis

- **Problem:** Scaling from `600×600 m` (`8,410` pieces) to `1800×1800 m` (`16,718` pieces) would double Rapier's static broad-phase if every building kept live colliders simultaneously.
- **Decision:** Dual-representation buildings (`lod = 0` promoted with individual instanced pieces + Rapier static colliders; `lod = 1` demoted to a single `InstancedMesh` bounding proxy without static colliders) with a `160 m` hysteresis band (`promoteDist = 460 m`, `demoteDist = 620 m`, scaled per quality tier) and `maxOpsPerFrame = 12`.
- **Result:** Active colliders at `(0,0)` dropped from `8,413` (pre-v3.0) to **`8,376`** despite **9× area** and **2× pieces**; a full `1,500 m` camera fly-across averages **`0.298 ms/frame`**. Landmarks tagged `alwaysLod0` and damaged buildings (`fallen > 0`) never pop back to `lod = 1`.
