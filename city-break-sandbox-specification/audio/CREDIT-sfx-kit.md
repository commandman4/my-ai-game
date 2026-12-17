# External Sound Library Credit — sfx-kit (v6.7 external-audio overhaul)

All sample-based sound effects in `audio/*.ogg` and the generated `src/game/sfxData.ts`
are imported from **sfx-kit** — https://github.com/wyzowl/sfx-kit — licensed
**CC0 1.0 Universal** (public domain dedication; attribution not required, given here
gratefully anyway).

- 45 sounds selected from the 320-sound library (booms, cinematic hits, thunder,
  mass-graded impacts, rumbles, whooshes, foley, UI, tones).
- Converted by `scripts/import_sfx.py`: mono, 44.1 kHz, OGG/Vorbis, peak-normalized
  to -1 dBFS. The runtime plays these REAL SOUND ASSETS via Web Audio buffer sources
  (sample playback + mixing) — no oscillator/noise synthesis for events anymore.
