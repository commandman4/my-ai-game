CONTRACTS.md - M7 DEMOLITION BRIEF CONTRACTS
============================================

Date: 2026-12-07T05:44:44Z
Claim status: Numeric validators MEASURED (EVIDENCE/M7.txt); Gate G4 (fresh
human reads 1-line brief and plays without help) PENDING human browser session.

1. BUILT CONTRACTS (src/game/challenges.ts, Downtown Proving Yard x:[10,90] z:[-90,-10])

- 1 THE TWO CHARGES (v5_c1_two_charges, Soft-Story Flats @ 30, -28)
  Brief: "Bring down three storeys with two charges."
  Validator: chargesUsed <= 2, chargesUsed >= 1, fallen storeys >= 3,
             debris horizontal centroid shift <= 6.0 m.
  Measured: 2 charges -> status=won (storeys=5, centroid=0.02 m).
            3 charges negative -> blocked (status=running, failReason shown).

- 2 THE DIRECTION (v5_c2_direction, Harbour Annex @ 69, -20 vs Meridian School @ 69, -40)
  Brief: "Drop it away from the school."
  Validator: dot(fallVec, toSchool) < 0, schoolCollateral == 0, fallen >= 25%.
  Measured: south wall cut -> status=won (fallen=30/77, dz=+6.44 m south vs
            schoolZ=-20.0 m north, schoolHits=0).

- 3 THE PANCAKE (v5_c3_pancake, Soft-Story Flats @ 30, -28)
  Brief: "Make it fall straight down."
  Validator: mode == PANCAKE, storeys >= 4, avg horizontal travel <= 5.0 m,
             max horizontal travel <= 8.0 m (measured from each piece's rest x,z).
  Measured: status=won (mode=PANCAKE, storeys=5, avgHoriz=0.23 m, maxHoriz=1.37 m).

- 10 THE MATCH (v5_c10_the_match, Twin Tower A @ 29, -68 & Twin Tower B @ 66, -68)
  Brief: "Two different failures on two identical towers."
  Validator: modeA != modeB, both != NONE, distinct tools used <= 1.
  Measured: hammer only -> status=won (modeA=LEAN_TO, modeB=A_FRAME, tools=1).

2. RETAINED v3.0 DISTRICT CHALLENGES
All 12 seeded Port Meridian challenges (c01..c12) remain available in the same
modal (total 16 entries, all unique seeds).

3. DESIGNED IN v5.0 SPEC, UNBUILT THIS SESSION (see CUTS.md)
Contracts 4, 5, 6, 7, 8, 9, 11, and 12 were not built; spec marks 1-3 mandatory
(and 10 THE MATCH serves as the interactive twin-tower thesis proof).
