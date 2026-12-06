// @ts-nocheck
// Geometry & physics deformity audit tool (Section 4.2 of v3.0 overhaul).
// Detects:
//   G2  non-unit scale parents that contain collider children
//   G1  degenerate mesh bounding boxes (< 1 cm on any axis)
//   G7a piece collider half-extent mismatch (> 5% vs piece visual size)
//   G3  geometry with > 15% inward-pointing normals
//   G6  standing root piece base > 5 cm from sampled ground height
//   G4  decals/overlays coplanar within 1 mm of ground (y=0)
//   G7b overlapping standing building/container pieces (> 5 cm overlap on all 3 axes)
import * as THREE from 'three';
import { phys } from './core';
import { W } from './pieces';

export interface AuditReport {
  nonUnitScaledParents: any[];
  degenerateMeshes: any[];
  colliderMismatches: any[];
  invertedNormals: any[];
  floatingOrSunkBases: any[];
  coplanarDecals: any[];
  overlappingPieces: any[];
  totalOffenders: number;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _fn = new THREE.Vector3();
const _cent = new THREE.Vector3();
const _box = new THREE.Box3();
const _markers: THREE.Mesh[] = [];
const _markerGeo = new THREE.BoxGeometry(1, 1, 1);
const _markerMat = new THREE.MeshBasicMaterial({ color: 0xff2222, wireframe: true, depthTest: false });

export function checkGeometryWinding(geo: THREE.BufferGeometry): { inwardFrac: number; total: number } {
  const pos = geo.attributes?.position;
  if (!pos || pos.count < 3) return { inwardFrac: 0, total: 0 };
  geo.computeBoundingBox();
  if (!geo.boundingBox) return { inwardFrac: 0, total: 0 };
  geo.boundingBox.getCenter(_cent);
  const idx = geo.index;
  const tris = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  if (tris === 0) return { inwardFrac: 0, total: 0 };
  // Skip flat open planes (height == 0 in one axis)
  const sz = geo.boundingBox.getSize(_e1);
  if (Math.min(sz.x, sz.y, sz.z) < 0.001) return { inwardFrac: 0, total: 0 };
  let inward = 0;
  for (let i = 0; i < tris; i++) {
    const a = idx ? idx.getX(i * 3) : i * 3;
    const b = idx ? idx.getX(i * 3 + 1) : i * 3 + 1;
    const c = idx ? idx.getX(i * 3 + 2) : i * 3 + 2;
    _vA.fromBufferAttribute(pos, a);
    _vB.fromBufferAttribute(pos, b);
    _vC.fromBufferAttribute(pos, c);
    _e1.subVectors(_vB, _vA);
    _e2.subVectors(_vC, _vA);
    _fn.crossVectors(_e1, _e2);
    if (_fn.lengthSq() < 1e-12) continue;
    _vA.add(_vB).add(_vC).multiplyScalar(1 / 3).sub(_cent);
    if (_fn.dot(_vA) < -1e-6) inward++;
  }
  return { inwardFrac: inward / tris, total: tris };
}

export function runGeometryAudit(
  scene: THREE.Scene,
  groundY: (x: number, z: number) => number = () => 0,
  options: { decals?: THREE.Object3D[]; checkOverlaps?: boolean } = {},
): AuditReport {
  const r: AuditReport = {
    nonUnitScaledParents: [],
    degenerateMeshes: [],
    colliderMismatches: [],
    invertedNormals: [],
    floatingOrSunkBases: [],
    coplanarDecals: [],
    overlappingPieces: [],
    totalOffenders: 0,
  };
  const checkedGeos = new Set<string>();

  if (scene) {
    scene.traverse((obj: any) => {
      if (obj.userData?.isAuditMarker || obj.userData?.isHumanRef) return;
      // G2: non-unit scale on parent that has a child referencing a collider
      const s = obj.scale;
      const nonUnit = s && (Math.abs(s.x - 1) > 1e-3 || Math.abs(s.y - 1) > 1e-3 || Math.abs(s.z - 1) > 1e-3);
      if (nonUnit && obj.children?.some((ch: any) => ch.userData?.hasCollider)) {
        r.nonUnitScaledParents.push({ name: obj.name || obj.type, pos: obj.position.clone(), scale: s.clone() });
      }
      if (obj.isMesh && obj.geometry && obj.visible && !obj.userData?.allowFlat && !obj.isInstancedMesh) {
        const g: THREE.BufferGeometry = obj.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        if (g.boundingBox) {
          const sz = g.boundingBox.getSize(_e1);
          const wx = sz.x * Math.abs(s.x), wy = sz.y * Math.abs(s.y), wz = sz.z * Math.abs(s.z);
          const isPlane = g.type === 'PlaneGeometry' || g.type === 'RingGeometry' || g.type === 'CircleGeometry';
          if (!isPlane && (wx < 0.01 || wy < 0.01 || wz < 0.01)) {
            r.degenerateMeshes.push({ name: obj.name || g.type, pos: obj.position.clone(), size: [wx, wy, wz] });
          }
          if (!isPlane && !checkedGeos.has(g.uuid) && !obj.userData?.skipWinding) {
            checkedGeos.add(g.uuid);
            const w = checkGeometryWinding(g);
            if (w.total > 0 && w.inwardFrac > 0.15) {
              r.invertedNormals.push({ name: obj.name || g.type, inwardFrac: w.inwardFrac, tris: w.total });
            }
          }
        }
      }
    });
  }

  // Piece audits (degenerate, collider match, ground base alignment)
  for (const p of W.pieces) {
    if (p.state === 3 || p.demoted) continue;
    if (p.hx < 0.005 || p.hy < 0.005 || p.hz < 0.005) {
      r.degenerateMeshes.push({ name: `${p.b?.name || 'piece'}#${p.id}`, pos: new THREE.Vector3(p.cx, p.cy, p.cz), size: [p.hx * 2, p.hy * 2, p.hz * 2] });
    }
    if (p.state === 0 && p.collider && phys.world?.colliders.contains(p.collider.handle)) {
      if (p.shape === 0) {
        const he = p.collider.halfExtents();
        if (he) {
          const dx = Math.abs(he.x - p.hx) / Math.max(0.05, p.hx);
          const dy = Math.abs(he.y - p.hy) / Math.max(0.05, p.hy);
          const dz = Math.abs(he.z - p.hz) / Math.max(0.05, p.hz);
          if (dx > 0.05 || dy > 0.05 || dz > 0.05) {
            r.colliderMismatches.push({ id: p.id, name: p.b?.name, expected: [p.hx, p.hy, p.hz], actual: [he.x, he.y, he.z] });
          }
        }
      } else if (p.shape === 1) {
        const hh = p.collider.halfHeight(), rad = p.collider.radius();
        if (Math.abs(hh - p.hy) / Math.max(0.05, p.hy) > 0.05 || Math.abs(rad - p.hx) / Math.max(0.05, p.hx) > 0.05) {
          r.colliderMismatches.push({ id: p.id, name: p.b?.name, expected: [p.hx, p.hy], actual: [rad, hh] });
        }
      }
    }
    // G6: root piece base alignment against groundY (skip water hulls/piers/bridges explicitly anchored into bed)
    if (p.state === 0 && p.root && !p.b?.ignoreBaseAudit) {
      const gy = groundY(p.cx, p.cz);
      const base = p.cy - p.hy;
      if (Math.abs(base - gy) > 0.05) {
        r.floatingOrSunkBases.push({ id: p.id, name: p.b?.name, kind: p.b?.kind, base, gy, delta: base - gy, pos: new THREE.Vector3(p.cx, base, p.cz) });
      }
    }
  }

  // G4: coplanar decals within 1 mm of ground
  for (const d of options.decals || []) {
    if (!d.visible) continue;
    const gy = groundY(d.position.x, d.position.z);
    if (Math.abs(d.position.y - gy) < 0.001) {
      r.coplanarDecals.push({ pos: d.position.clone(), y: d.position.y, gy });
    }
  }

  // G7b: inter-building overlapping standing pieces (using spatial bucketing by 20 m cells)
  if (options.checkOverlaps !== false) {
    const cell = 20;
    const map = new Map<string, any[]>();
    const active = W.pieces.filter((p) => p.state === 0 && !p.demoted && !p.b?.ignoreOverlapAudit);
    for (const p of active) {
      const x0 = Math.floor((p.cx - p.hx) / cell), x1 = Math.floor((p.cx + p.hx) / cell);
      const z0 = Math.floor((p.cz - p.hz) / cell), z1 = Math.floor((p.cz + p.hz) / cell);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const k = gx + ',' + gz;
        let arr = map.get(k);
        if (!arr) { arr = []; map.set(k, arr); }
        arr.push(p);
      }
    }
    const seenPair = new Set<string>();
    for (const arr of map.values()) {
      for (let i = 0; i < arr.length; i++) {
        const a = arr[i];
        for (let j = i + 1; j < arr.length; j++) {
          const b = arr[j];
          if (a.b === b.b) continue; // intra-building joints intentionally touch
          const ox = Math.min(a.cx + a.hx, b.cx + b.hx) - Math.max(a.cx - a.hx, b.cx - b.hx);
          if (ox <= 0.05) continue;
          const oy = Math.min(a.cy + a.hy, b.cy + b.hy) - Math.max(a.cy - a.hy, b.cy - b.hy);
          if (oy <= 0.05) continue;
          const oz = Math.min(a.cz + a.hz, b.cz + b.hz) - Math.max(a.cz - a.hz, b.cz - b.hz);
          if (oz <= 0.05) continue;
          const pk = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
          if (seenPair.has(pk)) continue;
          seenPair.add(pk);
          r.overlappingPieces.push({ a: a.b?.name, b: b.b?.name, aKind: a.b?.kind, bKind: b.b?.kind, pos: new THREE.Vector3((a.cx + b.cx) / 2, (a.cy + b.cy) / 2, (a.cz + b.cz) / 2), overlap: [ox, oy, oz] });
        }
      }
    }
  }

  r.totalOffenders =
    r.nonUnitScaledParents.length +
    r.degenerateMeshes.length +
    r.colliderMismatches.length +
    r.invertedNormals.length +
    r.floatingOrSunkBases.length +
    r.coplanarDecals.length +
    r.overlappingPieces.length;
  return r;
}

export function clearAuditMarkers(scene: THREE.Scene) {
  for (const m of _markers) scene.remove(m);
  _markers.length = 0;
}

export function highlightAuditOffenders(scene: THREE.Scene, report: AuditReport, max = 60) {
  clearAuditMarkers(scene);
  const pts = [
    ...report.nonUnitScaledParents,
    ...report.degenerateMeshes,
    ...report.floatingOrSunkBases,
    ...report.coplanarDecals,
    ...report.overlappingPieces,
  ];
  for (let i = 0; i < Math.min(max, pts.length); i++) {
    const it = pts[i];
    if (!it.pos) continue;
    const m = new THREE.Mesh(_markerGeo, _markerMat);
    m.position.copy(it.pos);
    m.scale.set(4, 4, 4);
    m.renderOrder = 20;
    m.userData.isAuditMarker = true;
    scene.add(m);
    _markers.push(m);
  }
  void _box;
}

export function printAuditReport(report: AuditReport, tag = 'audit') {
  console.info(
    `[${tag}] nonUnitParents=${report.nonUnitScaledParents.length} degenerate=${report.degenerateMeshes.length} colliderMismatch=${report.colliderMismatches.length} invertedNormals=${report.invertedNormals.length} badBases=${report.floatingOrSunkBases.length} coplanarDecals=${report.coplanarDecals.length} overlaps=${report.overlappingPieces.length} total=${report.totalOffenders}`
  );
}
