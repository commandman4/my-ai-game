// @ts-nocheck
// Damage, explosions, structural integrity walk, floor-by-floor collapse with secondary beats, fire.
import * as THREE from 'three';
import { G, phys, rnd, rr, bus, clamp } from './core';
import { QUERY_DYNAMIC } from './groups';
import { MATERIALS, DISTRICTS } from './config';
import { W, queryStanding, release, makeCompound, setColor, setRaw } from './pieces';
import { fx } from './fx';
import { audio } from './audio';
import { addStat, unlock } from './stats';

const dirtyList: any[] = [];
const timers: any[] = [];
const districtTotals: Record<string, { total: number; down: number }> = {};

export function initDestruct() {
  for (const d of DISTRICTS) districtTotals[d.id] = { total: 0, down: 0 };
  for (const b of W.buildings) if (b.kind === 'building' && !b.landmark) districtTotals[b.district].total++;
  W.onFast = onFast;
  W.onBreak = onBreak;
  fx.hooks.burn = burn; fx.hooks.spread = spreadFire;
}
export function resetDestruct() {
  dirtyList.length = 0; timers.length = 0; quakeAcc = 0; _st.clear();
  for (const b of W.buildings) {
    b.beat2 = false; b.weaken = 0; b.dirtyQ = false; b.reported = false;
    if (b.kind === 'bridge') b.intact = true;
  }
  for (const k in districtTotals) districtTotals[k].down = 0;
}
export function getDistrictTotals() { return districtTotals; }

function onBreak(p: any) {
  const b = p.b;
  if (!b.dirtyQ) { b.dirtyQ = true; dirtyList.push(b); }
  if (b.kind === 'billboard' && !b.reported) { b.reported = true; addStat('billboards'); bus.emit('prop', { kind: 'billboard', x: p.cx, z: p.cz }); }
  if (b.kind === 'busstop' && !b.reported) { b.reported = true; addStat('busstops'); bus.emit('prop', { kind: 'busstop', x: p.cx, z: p.cz }); }
  if (b.kind === 'tree' && !b.reported) { b.reported = true; bus.emit('prop', { kind: 'tree', x: p.cx, z: p.cz }); }
}

export function damagePiece(p: any, e: number, src: string, cx: number, cy: number, cz: number, impulse = 1) {
  if (p.state !== 0 || p.tough === Infinity) return false;
  let f = e / p.tough;
  if (p.mat === 'steel') f = Math.min(f, 0.5); // steel bends before it breaks: needs two separate hits
  p.dmg += f;
  if (src) p.b.srcs.add(src);
  p.b.lastX = cx; p.b.lastZ = cz;
  if (p.dmg >= 1) {
    let dx = p.cx - cx, dy = p.cy - cy, dz = p.cz - cz;
    const len = Math.hypot(dx, dy, dz) || 1;
    const sp = clamp(e * 0.3 * impulse, 2.5, 46) / (1 + Math.sqrt(p.mass) * 0.07);
    dx /= len; dy /= len; dz /= len;
    release(p, dx * sp, dy * sp + sp * 0.3, dz * sp, (rnd() - 0.5) * sp * 0.6, (rnd() - 0.5) * sp * 0.6, (rnd() - 0.5) * sp * 0.6);
    return true;
  }
  if (f > 0.02) setColor(p);
  return false;
}

// Rapier shape query: only dynamic bodies are touched, never the whole world.
const _st = new Map<number, number>();
let stampB = 0;
function shockDynamic(x: number, y: number, z: number, radius: number, power: number, up: number, excludeBody?: any) {
  const R = phys.R;
  stampB++;
  const exclB = excludeBody && phys.world.bodies.contains(excludeBody.handle) ? excludeBody : undefined;
  phys.world.intersectionsWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(radius), (col: any) => {
    const body = col.parent();
    if (!body || !body.isDynamic()) return true;
    if (_st.get(body.handle) === stampB) return true;
    _st.set(body.handle, stampB);
    const t = body.translation();
    let dx = t.x - x, dy = t.y - y + up * 4, dz = t.z - z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const f = Math.pow(Math.max(0, 1 - d / radius), 1.15);
    const v = clamp(power * f * 0.28, 0, 52);
    if (v < 0.5) return true;
    const m = body.mass();
    const k = (m * v) / d;
    body.applyImpulse({ x: dx * k, y: dy * k + m * v * up, z: dz * k }, true);
    body.applyTorqueImpulse({ x: (rnd() - 0.5) * m * v * 0.4, y: (rnd() - 0.5) * m * v * 0.4, z: (rnd() - 0.5) * m * v * 0.4 }, true);
    return true;
  }, R.QueryFilterFlags.EXCLUDE_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DYNAMIC, undefined, exclB);
  if (_st.size > 4000) _st.clear();
}

// Physical part of an explosion
export function blast(x: number, y: number, z: number, radius: number, power: number, o: any = {}) {
  const src = o.src || 'blast';
  const imp = o.impulse ?? 1;
  let near: any = null, nearD = 1e9;
  queryStanding(x, y, z, radius, (p, d) => {
    if (d < nearD) { nearD = d; near = p; }
    let e = power * Math.pow(1 - d / radius, 1.3);
    if (o.vertical) { const dh = Math.hypot(p.cx - x, p.cz - z); e *= clamp(1.2 - dh / (radius * 0.6), 0.1, 1); }
    damagePiece(p, e, src, x, y, z, imp);
  });
  shockDynamic(x, y, z, radius * 1.05, power * imp, o.up ?? 0.25, o.excludeBody);
  bus.emit('blast', { x, y, z, radius, power, src, ownerId: o.ownerId, allowSelfDamage: !!o.allowSelfDamage });
  return near;
}

// Visual + audio part, scaled by power
export function boom(x: number, y: number, z: number, radius: number, power: number, o: any = {}) {
  const near = blast(x, y, z, radius, power, o);
  const dust = near ? MATERIALS[near.mat].dust : 0xb8b0a0;
  const big = radius > 30;
  fx.fireball(x, y, z, radius * 0.38, Math.min(70, 14 + radius * 1.6));
  fx.dust(x, y, z, dust, Math.min(40, 6 + radius * 0.7), radius * 0.5, radius * 0.45, radius * 0.1);
  fx.ring(x, Math.max(0, y > 3 ? 0 : y), z, radius * 1.1, 0.6 + radius * 0.01, 0xfff0d0, 0.6);
  fx.flash(x, y, z, 3 * Math.pow(radius * 0.9, 2));
  fx.sparks(x, y, z, 14, radius * 1.2);
  fx.shakeAt(x, y, z, power);
  if (!o.quiet) audio.explosion(Math.min(10, power / 90), 0);
  G.lastBlast = { x, y, z, power, t: G.time };
  if (y < 6 && !o.noMark) {
    if (radius < 20) fx.decal(x, z, radius * 0.4);
    if (fx.hooks.crater && radius >= 8) fx.hooks.crater(x, z, radius * (big ? 0.5 : 0.35), Math.min(3, radius * (big ? 0.04 : 0.1)));
  }
  if (o.fire && rnd() < o.fire) ignite(x + (rnd() - 0.5) * radius * 0.6, y, z + (rnd() - 0.5) * radius * 0.6, 'blast');
}

// ---- structural integrity walk ----
const INF = 1e9;
function supportLimit(b: any) { return Math.max(0, b.L - (b.weaken || 0)); }

// a piece with `needs` (e.g. a beam spanning two columns) is only supported while ALL its anchors are standing & active
function needsOK(P: any[], p: any, active: Uint8Array) {
  if (!p.needs) return true;
  for (let i = 0; i < p.needs.length; i++) {
    const idx = p.needs[i];
    if (P[idx].state !== 0 || !active[idx]) return false;
  }
  return true;
}

export function collapse(b: any) {
  b.dirtyQ = false;
  const P = b.pieces, n = P.length;
  const L = supportLimit(b);
  const c = new Float32Array(n);
  const active = new Uint8Array(n);
  let hasNeeds = false;
  for (let i = 0; i < n; i++) {
    if (P[i].state === 0) active[i] = 1;
    if (P[i].needs) hasNeeds = true;
  }
  // True 0-1 BFS via cost-bucket rings (repeated only when a `needs` anchor becomes unsupported)
  const cap = Math.max(2, Math.ceil(L) + 2);
  const buckets: number[][] = Array.from({ length: cap }, () => []);
  for (let pass = 0; pass < 8; pass++) {
    c.fill(INF);
    for (let k = 0; k < cap; k++) buckets[k].length = 0;
    for (let i = 0; i < n; i++) {
      if (active[i] && P[i].root && needsOK(P, P[i], active)) { c[i] = 0; buckets[0].push(i); }
    }
    for (let cost = 0; cost <= L; cost++) {
      const q = buckets[cost];
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        if (c[i] !== cost) continue;
        const p = P[i];
        for (const j of p.up) {
          if (active[j] && c[j] > cost && needsOK(P, P[j], active)) { c[j] = cost; q.push(j); }
        }
        const next = cost + 1;
        if (next <= L) {
          const nq = buckets[next];
          for (const j of p.side) {
            if (active[j] && c[j] > next && needsOK(P, P[j], active)) { c[j] = next; nq.push(j); }
          }
        }
      }
    }
    if (!hasNeeds) break;
    let dropped = false;
    for (let i = 0; i < n; i++) {
      if (active[i] && c[i] > L) { active[i] = 0; dropped = true; }
    }
    if (!dropped) break;
  }
  const U: any[] = [];
  for (let i = 0; i < n; i++) if (P[i].state === 0 && !P[i].indestructible && c[i] > L) U.push(P[i]);
  if (!U.length) { b.weaken = 0; checkDestroyed(b); return 0; }
  let released = 0;
  const dirX = b.cx - b.lastX, dirZ = b.cz - b.lastZ, dl = Math.hypot(dirX, dirZ) || 1;
  if (b.rigid) {
    // steel / towers / cranes: the whole unsupported cluster falls as one rigid body
    const parent = new Map<any, any>();
    const find = (a: any): any => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
    for (const p of U) parent.set(p, p);
    for (const p of U) for (const j of [...p.up, ...p.side]) { const o = P[j]; if (parent.has(o)) parent.set(find(p), find(o)); }
    const groups = new Map<any, any[]>();
    for (const p of U) { const r = find(p); (groups.get(r) || groups.set(r, []).get(r)).push(p); }
    for (const g of groups.values()) {
      if (g.length === 1) release(g[0], rr(-1, 1), -1, rr(-1, 1));
      else makeCompound(g, 0, -0.5, 0, (dirX / dl) * 3.2 * b.tip, (dirZ / dl) * 3.2 * b.tip);
      released += g.length;
    }
  } else {
    // floor by floor: release the lowest unsupported storeys now, the rest on following beats
    let minF = 1e9, maxF = -1e9;
    for (const p of U) { minF = Math.min(minF, p.floor); maxF = Math.max(maxF, p.floor); }
    const span = maxF - minF + 1;
    const step = Math.max(1, Math.ceil(span / 5));
    for (const p of U) {
      if (p.floor >= minF + step) continue;
      const k = rr(0.5, 2.2);
      release(p, (dirX / dl) * k + rr(-1.2, 1.2), -2 - rr(0, 2), (dirZ / dl) * k + rr(-1.2, 1.2), rr(-1, 1), rr(-1, 1), rr(-1, 1));
      released++;
    }
    if (released < U.length) {
      b.weaken = (b.weaken || 0) + (span > 3 ? 0.5 : 0);
      timers.push({ t: G.time + rr(0.16, 0.34), b });
    }
  }
  if (released > 0) {
    const m = MATERIALS[U[0].mat], bf = b.pieces.length;
    fx.dust(b.cx, 1.5, b.cz, m.dust, Math.min(30, 4 + released * 0.4), 6 + Math.sqrt(released) * 1.5, 5, 3);
    fx.shakeAt(b.cx, 5, b.cz, released * 4);
    fx.rumbleAdd(Math.min(0.9, released / 250));
    if (m.snd === 'shatter') audio.shatter(released); else audio.thump(clamp(released / 80, 0.2, 0.7), m.snd === 'clang' ? 90 : 50);
    // secondary pass: this is the second beat that reads as the building deciding to die
    if (released / bf > 0.1 && !b.beat2) {
      b.beat2 = true;
      timers.push({ t: G.time + rr(0.2, 0.6), b, weakenBoost: 1 });
    }
  }
  checkDestroyed(b);
  return released;
}

function checkDestroyed(b: any) {
  if (b.kind === 'bridge' && b.intact) {
    let deckUp = 0;
    for (const dp of b.deckPieces || []) if (dp.state === 0) deckUp++;
    if (b.deckPieces?.length && deckUp < b.deckPieces.length) {
      b.intact = false;
      b.destroyed = true;
      addStat('bridges');
      bus.emit('bridge_down', { b, bridgeId: b.bridgeId });
    }
    return;
  }
  if (b.destroyed || b.kind !== 'building' || b.landmark) return;
  const threshold = b.isGrandSpire ? (b.corePieces || 0) + (b.shellPieces || 0) * 0.22 : b.pieces.length * 0.22;
  if (b.standing <= threshold) {
    b.destroyed = true;
    addStat('buildings');
    const d = districtTotals[b.district];
    if (d) d.down++;
    bus.emit('building_down', { b, only: b.srcs });
    if (b.isGrandSpire) bus.emit('spire_hollowed', { b });
    if (b.srcs.size === 1 && b.srcs.has('quake')) unlock('quakeonly');
    if (d && d.total > 0 && d.down / d.total >= 0.9) { unlock('flatten'); bus.emit('flattened', { district: b.district }); }
    // Persistent aftermath ember smoke over ruins (capped cleanly inside fx)
    if (fx.addAftermath) fx.addAftermath(b.cx, b.cz, Math.min(18, Math.max(5, (b.maxX - b.minX) * 0.4)));
  }
}

export function updateDestruct() {
  for (let i = timers.length - 1; i >= 0; i--) {
    const t = timers[i];
    if (G.time < t.t) continue;
    timers.splice(i, 1);
    if (t.weakenBoost) {
      t.b.weaken = (t.b.weaken || 0) + t.weakenBoost;
      collapse(t.b);
      t.b.beat2 = false;
    } else {
      collapse(t.b);
    }
  }
  // buildings damaged this frame
  const list = dirtyList.splice(0, dirtyList.length);
  for (const b of list) collapse(b);
}

// ---- falling debris damages what it lands on; impacts make dust and thumps ----
let thumpT = 0;
function onFast(p: any, sp: number, t: any) {
  const prev = p.prevSp;
  if (prev > 9 && sp < prev * 0.5 && p.mass > 1.5) {
    const m = MATERIALS[p.mat];
    if (W.puff > 0) { W.puff--; fx.dust(t.x, Math.max(t.y - p.hy, 0.3), t.z, m.dust, 3 + Math.min(5, p.mass / 6), 3, 3, 1.5); }
    if (G.real - thumpT > 0.07) { thumpT = G.real; audio.thump(clamp(p.mass / 60, 0.08, 0.5), 45 + rnd() * 30); }
    if (p.mass > 15) fx.shakeAt(t.x, t.y, t.z, p.mass * sp * 0.6, 0.6);
  }
  if (sp > 7 && p.mass > 3 && G.time - p.hitCd > 0.15) {
    const rad = Math.max(p.hx, p.hy, p.hz) + 0.35;
    const e = 0.5 * p.mass * sp * sp * 0.012;
    const debrisSrc = p.b.srcs.size === 1 && p.b.srcs.has('quake') ? 'quake' : 'debris';
    let hit = false;
    queryStanding(t.x, t.y, t.z, rad, (q) => { if (q.b !== p.b || G.time - p.t0 > 0.4) { damagePiece(q, e, debrisSrc, t.x, t.y, t.z, 0.35); hit = true; } });
    if (hit) p.hitCd = G.time;
    bus.emit('debris', { p, x: t.x, y: t.y, z: t.z, sp, e });
  }
}

// ---- fire ----
let burnTick = 0;
function burn(p: any, dt: number) {
  if (p.state !== 0) return;
  p.dmg += dt * 0.04 * (p.flam || 0.2);
  if (p.dmg >= 1) { release(p, rr(-1, 1), 1, rr(-1, 1)); }
  else if (++burnTick % 10 === 0) setColor(p);
}
export function ignite(x: number, y: number, z: number, src = 'fire', chain = 1) {
  let best: any = null, bd = 1e9;
  queryStanding(x, y, z, 5, (p, d) => { if (p.flam > 0 && d < bd) { bd = d; best = p; } });
  if (!best) { if (src === 'lightning' || src === 'volcano') { const f = fx.addFire(x, Math.max(0.2, y), z, null, src); if (f) f.chain = chain; return f; } return null; }
  const f = fx.addFire(best.cx, best.cy, best.cz, best, src);
  if (f) { f.chain = chain; bus.emit('fire', { x: best.cx, z: best.cz, src }); }
  return f;
}
function spreadFire(f: any) {
  const cand: any[] = [];
  queryStanding(f.x, f.y, f.z, 9, (p) => { if (p.flam > 0 && p !== f.piece) cand.push(p); });
  if (!cand.length || rnd() > 0.7) return;
  const p = cand[Math.floor(rnd() * cand.length)];
  const nf = fx.addFire(p.cx, p.cy, p.cz, p, f.src);
  if (nf) {
    nf.chain = (f.chain || 1) + 1;
    if (f.src === 'lightning' && nf.chain >= 3) unlock('secret_chain');
  }
}

// ---- tools that attack specific structure ----
export function sliceAt(x: number, y: number, z: number, radius: number) {
  let n = 0;
  queryStanding(x, y, z, radius, (p) => {
    if (Math.abs(p.cy - y) > p.hy + 0.7) return;
    p.b.sliced = G.time; p.b.lastX = x; p.b.lastZ = z;
    p.dmg = 1; p.b.srcs.add('blade');
    release(p, rr(-1.5, 1.5), rr(1, 3), rr(-1.5, 1.5), rr(-2, 2), rr(-2, 2), rr(-2, 2));
    n++;
  });
  if (n) { fx.sparks(x, y, z, 6, 16, 0xffe0a0); audio.ping(2600, 0.05); fx.dust(x, y, z, 0xb0b0b0, 3, 3, 3, 1); }
  return n;
}

let quakeAcc = 0;
export function quakeTick(dt: number, mag: number) {
  quakeAcc += dt;
  if (quakeAcc < 0.12) return;
  quakeAcc = 0;
  for (const b of W.buildings) {
    if (b.landmark || b.standing <= 0) continue;
    const P = b.pieces, tries = b.kind === 'building' ? 4 : 1;
    for (let k = 0; k < tries; k++) {
      const p = P[Math.floor(rnd() * P.length)];
      if (p.state !== 0) continue;
      const h = p.cy;
      damagePiece(p, mag * (0.1 + h * 0.017) * rr(0.4, 1.2), 'quake', b.cx, 0, b.cz, 0.12);
    }
    b.lastX = b.cx + rr(-1, 1); b.lastZ = b.cz + rr(-1, 1);
  }
}

export function dynamicInRadius(x: number, y: number, z: number, radius: number, cb: (body: any, col: any) => void, excludeBody?: any) {
  const R = phys.R; stampB++;
  const exclB = excludeBody && phys.world.bodies.contains(excludeBody.handle) ? excludeBody : undefined;
  phys.world.intersectionsWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(radius), (col: any) => {
    const body = col.parent();
    if (!body || !body.isDynamic() || _st.get(body.handle) === stampB) return true;
    _st.set(body.handle, stampB); cb(body, col); return true;
  }, R.QueryFilterFlags.EXCLUDE_FIXED | R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DYNAMIC, undefined, exclB);
  if (_st.size > 4000) _st.clear();
}
export { setRaw };
