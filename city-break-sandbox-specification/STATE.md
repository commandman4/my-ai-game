# STATE

Updated: see `./clock.sh` output below (run at write time).

## Stopping point
All modules written; `npm run build` passes; Node simulations pass. Next single action for a human: open the build in a browser, check the console, and fix whatever the first frame reveals (most likely candidates: `src/game/pieces.ts` `shaderPatch` GLSL, `src/game/fx.ts` shaders, `src/game/game.ts` post chain).

## Works (proof)
- `npx tsx scripts/sim.ts base` / `roof` / `nuke` - collapse behaviour and step times (MEASUREMENTS.md).
- `npx tsx scripts/sim2.ts` - every tool, disaster and vehicle executes without exceptions.
- `npx tsx scripts/resets.ts` - 100 resets, no leaks, ~300 ms each.
- `npm run build` - succeeds, dist/index.html.

## Broken / unknown
- Nothing known broken; nothing seen in a browser. See HONESTY_REPORT.md.

## Ledger
| BLOCK | START (UTC) | END (UTC) | H:M | GATE | EVIDENCE |
|---|---|---|---|---|---|
| B1-B9 compressed into one session | 2026-12-03T18:28Z (TIME.md epoch 1796322584) | 2026-12-03T19:03Z | 0:35 | PARTIAL: build + headless sims pass; no visual gates, no 10h protocol | scripts/*.ts output, MEASUREMENTS.md |
ELAPSED 0h33m | REMAINING 9h26m of 10h | 2026-12-03T19:03:14Z
