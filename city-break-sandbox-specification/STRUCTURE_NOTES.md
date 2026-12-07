STRUCTURE_NOTES.md - M2 / GATE G1 CONTACT GRAPH & UPWARD BFS
==============================================================

Date: 2026-12-07T05:44:44Z
Claim status: MEASURED (headless Node v22.22.3 + Rapier3D 0.21.0; EVIDENCE/C1.txt)

1. FIVE SUPPORT ROLES (M1)
Every standing piece across all 1,367 buildings (17,089 pieces) receives an
explicit integer role in [0..4] (tagBuildingRoles in src/game/structure.ts):
  0  COLUMN        985 pieces
  1  BEARING_WALL  8,863 pieces
  2  SLAB          5,623 pieces
  3  CORE          166 pieces
  4  FRAME         1,452 pieces
  SUM              17,089 pieces (0 mismatches vs W.pieces.length)

2. GEOMETRIC CONTACT GRAPH (RULE 1)
buildContactGraph(b, tol=0.09 m) builds undirected neighbour lists strictly
from static piece AABBs. Rapier physics contacts are never queried for
structural connectivity. Lazy rebuilds are debounced to >= 0.20 s.

In buildAdjacency(b) (src/game/pieces.ts), vertical bearing transfers (up[])
require positive horizontal overlap (ovX > 0.04 m and ovZ > 0.04 m). A real
bug found during M3 testing showed zero-area diagonal edge kissing let a
central core column falsely feed adjacent perimeter slabs; adding the bearing
patch requirement fixed false support citywide with 0 audit offenders.

3. PROVING YARD AVERAGE CONTACT DEGREES
- Soft-Story Flats (52 pcs):  avgDegree = 5.27, 0 unsupported on load
- Harbour Annex (77 pcs):     avgDegree = 6.55 (252 edges), 0 unsupported on load
- Twin Tower A (74 pcs):      avgDegree = 4.68, 0 unsupported on load
- Twin Tower B (74 pcs):      avgDegree = 4.68, 0 unsupported on load
- Meridian School (5 pcs):    0 unsupported on load

4. UPWARD BFS WITH ROOT IDENTITY (GATE G1)
floodFillBuilding(b) walks UPWARD from grounded, unmoved foundations (up[]
cost 0 lateral, side[] capped at building span limit L). Each piece retains
an ordered list of distinct rootGroup IDs (ROOT_SET_CAP = 8), never collapsed
to a boolean or scalar count. Decorative cladding (cladding=true) attaches to
itself only and never transmits load or enters surviving boundary L / roots R.

Moved-debris invariant (Rule 2): release() and makeCompound() set p.moved=true
immediately; floodFillBuilding() and buildContactGraph() skip all moved pieces.
Verified in EVIDENCE/C1.txt on Harbour Annex:
  - Mid-span floor-0 slab roots before south cut: [1, 2] (north + south)
  - After marking 3 south wall segments moved=true: [1] (north only)
  - Unsupported U = 27 | Boundary L = 15 | Boundary roots R = [1]
