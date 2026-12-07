MODES.md - M3 / M4 FAILURE-MODE CLASSIFIER & MOTION RULES
=========================================================

Date: 2026-12-07T05:44:44Z
Claim status: MEASURED for numeric classification & timing (EVIDENCE/C2.txt,
EVIDENCE/M4.txt); Gate G3 (silent human naming) PENDING browser inspection.

1. THESIS & WEAPON-FREE AUDIT (C2)
Thesis: "The failure mode is chosen by the support pattern, never by the weapon."
classifyFailure(b, U, L, R, hitPiece) in src/game/structure.ts takes only
support-graph sets (U, L, R) and geometric properties of the removed member.
Static grep check confirmed 0 occurrences of tool names ("weapon", "hammer",
"shaped", "tnt", "c4", "missile", "nuke") or building names inside the function.

Identical Twin Towers (74 pieces each, attacked with the same hammer tool):
  1. South perimeter columns removed         -> LEAN_TO
  2. All perimeter columns removed (core ok) -> A_FRAME
  3. All ground supports removed             -> PANCAKE
  4. East canopy prop removed                -> CANTILEVER

2. ORDERED CLASSIFIER & ASPECT-RATIO TIE-BREAK
Evaluated top-to-bottom (most specific geometry first):
  1. SECTION      cleanCut=true on isolated removal (U <= 2)
  2. CANTILEVER   thin elevated overhang (minY >= 2.2 m, heightSpan <= 4.5 m),
                  >= 50% flat/frame/cantilever, one-sided support
  3. ZIPPER       elongated 1D front (maj/min >= 2.8, maj >= 12 m) on bridge/frame
  4. LEAN_TO      !fullPlate, L > 0, isOnOneSide(U, L) (mean offset >= 1.2 m), !tall
  5. DOMINO       tall slender building (height / minBase >= 2.6 tie-break)
                  with eccentric notch or single-side surviving base
  6. V_FRAME      mid-span failed while opposite ends hold (endsHold && !oneSide)
  7. A_FRAME      outer perimeter failed while central core/interior holds (!oneSide)
  8. PANCAKE      full plate with no surviving boundary support (L=0 or R=0)
  9. ZIPPER       fallback for elongated linear failure front
 10. INSTABILITY  U=0, surviving frame hops increased with identical root IDs
 11. CANTILEVER   isolated elevated rootless fragment (<= 4 pcs, minY >= 2.2 m)
 12. PANCAKE      degenerate gravity default

3. DISTINCT MOTION RULES (src/game/destruct.ts)
- PANCAKE:     floor stagger 60-120 ms (+20 ms/floor), horiz vel x 0.15, flat slabs.
               Measured on Soft-Story Flats: avgHoriz=0.21 m, maxHoriz=1.48 m, centroid=0.01 m.
- LEAN_TO:     hinge LINE between U and L; 600 ms hold with 0 detachment + pre-collapse
               creak (-3 dB weapon duck), then 900 ms far-to-near wave.
               Measured on Harbour Annex: 0 detach at 0.42 s, shift dz=+6.44 m south at 2.0 s.
- V_FRAME:     downward bias scaled (1 - d/dmax) from 1.0 centre to 0.22 ends, inward tilt.
- A_FRAME:     perimeter drops outward immediately; central core/ridge held 450 ms, then
               released on a single frame.
- CANTILEVER:  1.25 s quadratic droop ((t/dur)^2) with 0 break, then root snap.
               Measured on Twin Tower A canopy & Pipe Rack: attached at 0.83 s, snapped by 1.50 s.
- ZIPPER:      linear travelling wave ordered by projection from notch, 40 ms/station.
- DOMINO:      rigid compound overturning about base edge; 0.62 momentum transfer factor.
- INSTABILITY: 0.35 s lateral bow deflection + 4.2 m/s sideways kick before vertical drop.
- SECTION:     immediate clean severance with minimal scatter.

4. CASCADE DEPTH CAP
Enforced at classify time: b.gen <= STRUCT_CFG.MAX_GEN (3). Verified across 6
sequential cuts on Twin Tower A (b.gen stayed 3; rootless remainder dropped
directly without queueing extra cascade beats).
