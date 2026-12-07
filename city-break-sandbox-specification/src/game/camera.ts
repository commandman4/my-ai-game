// @ts-nocheck
import * as THREE from 'three';
import { CAMERA, WORLD } from './config';
import { G, clamp, lerp } from './core';
import { fx } from './fx';
import { settleCamera } from './v6';

const LIM = WORLD.bounds + 30;
const _tmpPt = new THREE.Vector3();
const _dpos = new THREE.Vector3();

export class GodCamera {
  camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3(-60, 0, -60); goalTarget = new THREE.Vector3(-60, 0, -60);
  dist = 420; goalDist = 420; yaw = 0.75; goalYaw = 0.75; pitch = 0.78; goalPitch = 0.78;
  yawVel = 0; pitchVel = 0; lastOrbitT = 0; mode = 'god'; trans = 0; allowYaw = false;
  chase = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 55 };
  curPos = new THREE.Vector3(); curLook = new THREE.Vector3(); fov = 50;
  shake = new THREE.Vector3(); dragging = false;
  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    this.curPos.copy(camera.position);
    G.cam = this; G.focus = this.target;
  }
  setChase(on: boolean, exitPos?: THREE.Vector3) {
    this.mode = on ? 'chase' : 'god'; this.trans = 1.2;
    this.allowYaw = false;
    if (on) { this.curPos.copy(this.camera.position); }
    else if (exitPos) { this.goalTarget.set(exitPos.x, 0, exitPos.z); this.target.copy(this.goalTarget); this.goalDist = Math.min(this.goalDist, 90); this.dist = Math.max(this.dist, 40); this.goalPitch = Math.max(this.goalPitch, 0.5); }
  }
  orbit(dx: number, dy: number) {
    const now = performance.now();
    const dt = this.lastOrbitT ? clamp((now - this.lastOrbitT) / 1000, 1 / 240, 0.05) : 1 / 60;
    this.lastOrbitT = now;
    const stepYaw = -dx * 0.0055;
    this.goalYaw += stepYaw;
    this.goalPitch = clamp(this.goalPitch + dy * 0.0042, CAMERA.pitchMin, CAMERA.pitchMax);
    const instantVel = clamp((stepYaw / dt) * 0.6, -6, 6);
    this.yawVel = lerp(this.yawVel, instantVel, 0.45);
    this.pitchVel = 0;
  }
  pan(dx: number, dy: number) {
    const s = this.dist * 0.0017;
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw), fx_ = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.goalTarget.x += -rx * dx * s + fx_ * dy * s; this.goalTarget.z += -rz * dx * s + fz * dy * s;
  }
  zoomAt(delta: number, point?: THREE.Vector3) {
    const ratio = Math.exp(delta * 0.0013);
    const nd = clamp(this.goalDist * ratio, CAMERA.minDist, CAMERA.maxDist);
    if (point) {
      _tmpPt.set(clamp(point.x, -LIM, LIM), 0, clamp(point.z, -LIM, LIM));
      this.goalTarget.lerp(_tmpPt, clamp(1 - nd / this.goalDist, -0.5, 0.6));
    }
    this.goalDist = nd;
  }
  focus(p: THREE.Vector3, dist?: number) { this.goalTarget.set(p.x, 0, p.z); if (dist) this.goalDist = clamp(dist, CAMERA.minDist, CAMERA.maxDist); }
  pull(x: number, z: number, s: number) { this.goalTarget.x += (x - this.goalTarget.x) * s; this.goalTarget.z += (z - this.goalTarget.z) * s; }
  cinematic() { this.mode = 'god'; this.goalTarget.set(0, 0, -20); this.goalDist = 640; this.goalPitch = 0.42; this.goalYaw = 0.72; }
  keys(dt: number, keys: Set<string>) {
    const sp = this.dist * CAMERA.keyPan * dt;
    let fwd = 0, side = 0;
    if (this.mode === 'god') {
      if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) side -= 1; if (keys.has('KeyD') || keys.has('ArrowRight')) side += 1;
      if (fwd || side) {
        this.goalTarget.x += (-Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * side) * sp;
        this.goalTarget.z += (-Math.cos(this.yaw) * fwd - Math.sin(this.yaw) * side) * sp;
      }
      if (keys.has('KeyR')) this.goalDist = clamp(this.goalDist * (1 - dt * 1.4), CAMERA.minDist, CAMERA.maxDist);
      if (keys.has('KeyF')) this.goalDist = clamp(this.goalDist * (1 + dt * 1.4), CAMERA.minDist, CAMERA.maxDist);
    }
    if (this.mode === 'god' || this.allowYaw) {
      if (keys.has('KeyQ')) this.goalYaw += CAMERA.keyRot * dt; if (keys.has('KeyE')) this.goalYaw -= CAMERA.keyRot * dt;
    }
  }
  update(dt: number) {
    const d = CAMERA;
    // inertia decays, not free momentum
    if (!this.dragging) { this.lastOrbitT = 0; this.goalYaw += this.yawVel * dt; this.yawVel *= Math.pow(d.inertia, dt * 60); }
    this.goalTarget.x = clamp(this.goalTarget.x, -LIM, LIM); this.goalTarget.z = clamp(this.goalTarget.z, -LIM, LIM);
    const k = 1 - Math.exp(-d.damp * dt), ko = 1 - Math.exp(-d.orbitDamp * dt);
    this.target.lerp(this.goalTarget, k);
    this.dist = lerp(this.dist, this.goalDist, k);
    this.yaw = lerp(this.yaw, this.goalYaw, ko); this.pitch = lerp(this.pitch, this.goalPitch, ko);
    let dpos: THREE.Vector3, dlook: THREE.Vector3, dfov: number;
    this.trans = Math.max(0, this.trans - dt);
    if (this.mode === 'god') {
      const t = clamp((Math.log(this.dist) - Math.log(d.minDist)) / (Math.log(d.maxDist) - Math.log(d.minDist)), 0, 1);
      dfov = lerp(d.fovNear, d.fovFar, t);
      const cp = Math.cos(this.pitch);
      dpos = _dpos.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, Math.max(2, Math.sin(this.pitch) * this.dist), this.target.z + Math.cos(this.yaw) * cp * this.dist);
      dlook = this.target;
    } else { dpos = this.chase.pos; dlook = this.chase.look; dfov = this.chase.fov; }
    const kk = this.mode === 'god' && this.trans <= 0 ? 1 : 1 - Math.exp(-(this.mode === 'god' ? 3.5 : 5) * dt);
    // Dynamic FOV punch from big blasts & high-speed chase movement (Section 6.5)
    const speedBoost = this.mode === 'chase' && G.playerSpeed ? clamp((G.playerSpeed - 25) * 0.14, 0, 12) : 0;
    const blastFov = (G.settings?.reducedMotion ? 0 : fx.trauma * fx.trauma * 4.5);
    const targetFov = clamp(dfov + speedBoost + blastFov, 18, 84);
    this.curPos.lerp(dpos, kk); this.curLook.lerp(dlook, kk); this.fov = lerp(this.fov, targetFov, 1 - Math.exp(-6 * dt));
    fx.shakeOffset(this.shake);
    // R3: Mass-driven settle camera spring (raw dt, sqrt(mass), 2.0-5.5 Hz, zeta=0.85, 80-140 ms latency)
    const sScale = (G.settings?.shake ?? 1) * (G.settings?.reducedMotion ? 0.2 : 1);
    const settle = settleCamera.step(dt, sScale);
    this.shake.add(settle);
    const c = this.camera;
    c.position.copy(this.curPos).add(this.shake);
    c.lookAt(this.curLook.x + this.shake.x * 0.3, this.curLook.y + this.shake.y * 0.45, this.curLook.z + this.shake.z * 0.3);
    if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
    G.focus = this.mode === 'god' ? this.target : this.curLook;
    G.camDist = this.mode === 'god' ? this.dist : 40;
  }
}
