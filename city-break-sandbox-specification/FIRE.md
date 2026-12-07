FIRE.md - M6 FIRE, HEAT & TIME (100 MS RAW-DT ENGINE)
=====================================================

Date: 2026-12-07T05:44:44Z
Claim status: MEASURED (headless Node v22.22.3; EVIDENCE/M6.txt)

1. CLOCK & CATCH-UP INVARIANT
updateThermal(rawDt) in src/game/destruct.ts runs on a fixed 0.10 s (10 Hz)
accumulator fed strictly by RAW clamped dt (never slow-mo / hesitation scaled
dt). On tab return, catch-up is clamped to THERMAL_CATCHUP_MAX = 0.50 s
(measured: updateThermal(10.0) runs exactly 5 ticks).

2. STRENGTH CURVES (STRICTLY MONOTONE NON-INCREASING)
- CONCRETE: (20,1.00) (300,0.80) (500,0.55) (600,0.45) (700,0.35) (800,0.25)
- STEEL:    (20,1.00) (400,1.00) (500,0.75) (600,0.50) (700,0.25) (800,0.15)
- MASONRY:  (20,1.00) (300,0.90) (500,0.65) (700,0.35) (800,0.20) (900,0.10)
- TIMBER:   pyrolysis mass loss above 220 C; fails <= 40% mass.
- GLASS:    thermal shock shatter at 280 C.

3. FOUR THERMAL STAGES & MEASURED CONCRETE COLUMN TRACE
- Stage 1 HEATING   (35-150 C):  subtle darkening
- Stage 2 SPALLING  (150-300 C): surface chip emission (4-12 Hz), rate-limited
                                 spallPop() audio (<= 8/s), pink concrete tint
                                 at 250-300 C (measured r=0.51 vs 0.42 baseline)
- Stage 3 WEAKENING (300-500 C): pale grey-purple concrete / dull-red steel glow;
                                 condition ratchet drops with strength curve
- Stage 4 FAILING   (500+ C):    cond <= 0.25 releases piece as dynamic debris
                                 (moved=true) and triggers collapse(b)

Measured column trace (incendiary, 100 C/s):
  t=0.5 s:  70.0 C  stage 1  cond=0.964  spall=0.00  rgb=(0.44,0.42,0.36)
  t=1.5 s: 170.0 C  stage 2  cond=0.893  spall=0.06  rgb=(0.42,0.40,0.35)
  t=2.5 s: 270.0 C  stage 2  cond=0.821  spall=0.36  rgb=(0.51,0.39,0.35)
  t=3.5 s: 370.0 C  stage 3  cond=0.713  spall=0.96  rgb=(0.41,0.39,0.34)
  t=4.0 s: 420.0 C  stage 3  cond=0.650  spall=1.26  rgb=(0.43,0.40,0.37)
  Total spalling chips emitted in run: 84
  Re-ignited to stage 4 failure: released (state=1) at +3.9 s (816.0 C)

4. MONOTONIC CONDITION RATCHET, COOLING & EXTINGUISHER
- Every thermal and mechanical tick enforces p.cond = Math.min(p.cond, k).
- Extinguisher cools target zone (-220 C) and quenches emitters:
    Measured: temp 420.0 C -> 200.0 C | cond 0.650 -> 0.650 | spall 1.26 -> 1.26
- Unheated hot pieces cool at COOL_RATE = 8.0 C/s toward 20 C (measured delta:
  8.00 C/s over 1.0 s) while condition remains locked.
- Emitter pool cap: MAX_EMITTERS = 24; spawning 30 leaves 24 live and consumes
  the 6 oldest emitters.
- Underwater rejection: pieces with y < 0.15 m cannot be ignited.
