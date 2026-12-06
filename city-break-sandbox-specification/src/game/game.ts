// @ts-nocheck
// Boot, loop, input wiring. Everything else lives in its own module.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { G, phys, initPhysics, raycast, clamp, lerp, bus } from './core';
import { WORLD, TOOL_BY_ID, QUALITY_TIERS } from './config';
import { ui, persist, savePersist, wipe } from './store';
import { fx } from './fx';
import { audio } from './audio';
import { buildCity, city } from './city';
import { W, updatePieces, resetPieces } from './pieces';
import { initDestruct, updateDestruct, resetDestruct } from './destruct';
import { weapons } from './weapons';
import { disasters } from './disasters';
import { vehicles } from './vehicles';
import { pvt } from './vehicleTools';
import { peds } from './peds';
import { GodCamera } from './camera';
import { feed, wireFeed } from './feed';
import { flushStats, addStat, resetSession, unlock } from './stats';

const _ray = new THREE.Raycaster();
const _sky = new THREE.Color();
const _warmSky = new THREE.Color(0xe8a574);
const _zero = new THREE.Vector3();
const PostShader = {
  uniforms: { tDiffuse: { value: null }, uThermal: { value: 0 }, uVig: { value: 1 }, uTime: { value: 0 }, uGrain: { value: 0.035 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uThermal; uniform float uVig; uniform float uTime; uniform float uGrain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      if (uThermal > 0.001) {
        float l = dot(c.rgb, vec3(0.299,0.587,0.114));
        l = clamp(pow(l, 0.6) * 0.9 + max(0.0, max(c.r - c.b, 0.0)) * 0.9, 0.0, 1.5);
        vec3 t = vec3(0.0);
        t = mix(vec3(0.02,0.0,0.12), vec3(0.45,0.0,0.55), smoothstep(0.0,0.25,l));
        t = mix(t, vec3(0.95,0.25,0.05), smoothstep(0.25,0.6,l));
        t = mix(t, vec3(1.0,0.9,0.25), smoothstep(0.6,0.9,l));
        t = mix(t, vec3(1.0), smoothstep(0.9,1.4,l));
        c.rgb = mix(c.rgb, t, uThermal);
      }
      vec2 q = vUv - 0.5; float v = 1.0 - dot(q,q) * 0.9 * uVig;
      c.rgb *= v;
      c.rgb += (h(vUv * 800.0 + uTime) - 0.5) * uGrain * uVig;
      gl_FragColor = c;
    }`,
};

export const game: any = {
  I: { keys: new Set<string>(), left: false, right: false, aim: new THREE.Vector3(), aimHit: null },
  pick: null as any, ndc: new THREE.Vector2(), mx: 0, my: 0, hasPointer: false,
  pointers: new Map(), down: null as any, pinch: null as any, laserActive: false, ac: null as AbortController | null,
  rt: null as THREE.WebGLRenderTarget | null, _prevShadows: undefined as boolean | undefined,
  perfAcc: 0, frames: [] as number[], tierIdx: 0, tierChanges: [] as number[], lowT: 0, highT: 0, started: false, lastClick: 0,
  physMs: 0, statsT: 0, audioT: 0, thermalV: 0, sunElev: 0.82, sunGoal: 0.82, reticle: null as THREE.Mesh,
  timeScaleGoal: 1,

  async init(canvas: HTMLCanvasElement) {
    try {
      G.settings = ui.get().settings;
      ui.set({ bootError: '', loadMsg: 'Starting physics…' });
      await initPhysics();
      ui.set({ loadMsg: 'Building Port Meridian…' });
      await new Promise((r) => setTimeout(r, 30));
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
      G.renderer = renderer; renderer.info.autoReset = false;
      const ac = new AbortController();
      game.ac = ac;
      const sig = { signal: ac.signal };
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); console.warn('[gl] context lost'); }, sig);
      canvas.addEventListener('webglcontextrestored', () => console.info('[gl] context restored'), sig);
      const scene = new THREE.Scene(); G.scene = scene;
      scene.background = new THREE.Color(0x9fc4e4); scene.fog = new THREE.Fog(0x9fc4e4, 400, 1800);
      const camera = new THREE.PerspectiveCamera(50, 1, 1, 4500); G.camera = camera;
      game.cam = new GodCamera(camera);
      const sun = new THREE.DirectionalLight(0xfff0dc, 3.1); sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5; sun.shadow.radius = 2.5;
      scene.add(sun, sun.target); game.sun = sun;
      game.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6b6358, 1.0); scene.add(game.hemi);
      fx.init(scene);
      fx.hooks.crater = city.crater;
      buildCity(scene);
      initDestruct();
      weapons.init(scene); disasters.init(scene); vehicles.init(scene);
      vehicles.initTraffic(); peds.init(scene);
      wireFeed((x, z) => city.districtAt(x, z).name);
      // reticle
      const rg = new THREE.RingGeometry(0.97, 1, 64); rg.rotateX(-Math.PI / 2);
      game.reticle = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthTest: false }));
      game.reticle.renderOrder = 10; game.reticle.visible = false; scene.add(game.reticle);
      // post chain: probe HalfFloat + MSAA support with safe fallback
      const gl = renderer.getContext();
      const isWebGL2 = renderer.capabilities.isWebGL2;
      const samples = isWebGL2 ? Math.min(4, renderer.capabilities.maxSamples || 0) : 0;
      const canHalfFloat = isWebGL2 && (!!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'));
      let rt: THREE.WebGLRenderTarget;
      try {
        rt = new THREE.WebGLRenderTarget(4, 4, { type: canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType, samples });
      } catch {
        rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, samples: 0 });
      }
      game.rt = rt;
      const composer = new EffectComposer(renderer, rt);
      composer.addPass(new RenderPass(scene, camera));
      game.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.92);
      composer.addPass(game.bloom);
      game.post = new ShaderPass(PostShader); composer.addPass(game.post);
      composer.addPass(new OutputPass());
      game.composer = composer;
      game.applySettings();
      game.resize();
      window.addEventListener('resize', game.resize, sig);
      game.bindInput(canvas, ac.signal);
      G.timer = new THREE.Timer(); G.timer.connect(document);
      renderer.setAnimationLoop(game.frame);
      ui.set({ ready: true });
      window.__citybreak = game;
      console.info('[citybreak] pieces', W.pieces.length, 'buildings', W.buildings.length);
    } catch (err: any) {
      const msg = err?.message || String(err) || 'Could not initialize WebGL / physics.';
      ui.set({ bootError: msg, ready: false });
      throw err;
    }
  },

  dispose() {
    if (game.ac) { game.ac.abort(); game.ac = null; }
    if (G.renderer) G.renderer.setAnimationLoop(null);
    if (G.timer && G.timer.disconnect) G.timer.disconnect();
    game.laserActive = false;
    try {
      pvt.exit(false, false); pvt.reset();
      weapons.reset(); disasters.reset(); vehicles.clearAll(); fx.reset();
    } catch { /* ignore during teardown */ }
    if (game.reticle) { game.reticle.geometry?.dispose(); game.reticle.material?.dispose(); game.reticle = null; }
    if (game.composer && game.composer.dispose) { game.composer.dispose(); game.composer = null; }
    if (game.rt) { game.rt.dispose(); game.rt = null; }
    if (G.renderer) { G.renderer.dispose(); G.renderer = null; }
    if (typeof window !== 'undefined' && window.__citybreak === game) delete window.__citybreak;
  },

  resize() {
    const r = G.renderer; if (!r) return;
    const w = window.innerWidth, h = window.innerHeight;
    const tier = QUALITY_TIERS[game.tierIdx];
    const pr = Math.min(window.devicePixelRatio || 1, tier.pixelRatio);
    r.setPixelRatio(pr); r.setSize(w, h, false);
    game.composer.setPixelRatio(pr); game.composer.setSize(w, h);
    G.camera.aspect = w / Math.max(1, h); G.camera.updateProjectionMatrix();
    G.pixH = h * pr;
  },
  applySettings() {
    const s = ui.get().settings; G.settings = s;
    audio.setVolume(s.volume);
    if (s.quality !== 'auto') { game.tierIdx = { high: 0, med: 1, low: 2, min: 3 }[s.quality] ?? 0; }
    const tier = QUALITY_TIERS[game.tierIdx];
    G.quality = tier.particles; G.budget = tier.debris;
    if (G.renderer) {
      G.renderer.shadowMap.enabled = s.shadows;
      if (game._prevShadows !== undefined && game._prevShadows !== s.shadows && G.scene) {
        G.scene.traverse((obj: any) => {
          const mat = obj.material;
          if (!mat) return;
          if (Array.isArray(mat)) mat.forEach((m) => { if (m) m.needsUpdate = true; });
          else mat.needsUpdate = true;
        });
        G.renderer.shadowMap.needsUpdate = true;
      }
      game._prevShadows = s.shadows;
    }
    if (game.sun) game.sun.castShadow = s.shadows;
    if (game.bloom) game.bloom.enabled = s.bloom && tier.bloom;
    if (game.post) game.post.uniforms.uVig.value = s.vignette ? 1 : 0;
    game.resize();
    document.documentElement.style.setProperty('--feed-size', s.feedSize + 'px');
  },
  setSettings(p: any) {
    Object.assign(persist.settings, p); ui.set({ settings: { ...persist.settings } }); savePersist(true); game.applySettings();
  },

  // ---------- tools ----------
  selectTool(id: string | null) {
    if (pvt.v) return;
    weapons.laserEnd(); game.laserActive = false;
    const p = id ? persist.power[id] || 1 : 1;
    ui.set({ tool: id, power: p });
  },
  setPower(v: number) {
    const id = ui.get().tool; if (!id) return;
    persist.power[id] = v; ui.set({ power: v }); savePersist();
  },
  toggleSlow() { const on = !ui.get().slowmo; ui.set({ slowmo: on }); game.timeScaleGoal = on ? 0.15 : 1; audio.slow(on); },
  detonate() { weapons.detonateAll(); },
  reset() {
    const t0 = performance.now();
    game.laserActive = false; game.acc = 0;
    game.I.left = false; game.I.right = false;
    pvt.exit(false, false); pvt.reset();
    vehicles.clearAll(); weapons.reset(); disasters.reset();
    resetPieces(); resetDestruct(); fx.reset(); city.resetGround();
    vehicles.initTraffic(); peds.reset(); feed.clear();
    resetSession();
    ui.set({ vehicle: null, c4: 0 });
    G.thermal = false; G.flash = 0;
    addStat('resets');
    game.cam.setChase(false);
    game.lastResetMs = performance.now() - t0;
    console.info('[reset] ms', game.lastResetMs.toFixed(1), 'bodies', phys.world.bodies.len(), 'colliders', phys.world.colliders.len());
  },
  start() { audio.init(); ui.set({ screen: 'none', prevScreen: 'none' }); },
  setScreen(s: string) {
    const cur = ui.get().screen;
    if (s === 'none') { ui.set({ screen: 'none', prevScreen: 'none' }); return; }
    if (s === 'title') { weapons.laserEnd(); game.laserActive = false; ui.set({ screen: 'title', prevScreen: 'title' }); return; }
    if (s === 'reset') { ui.set({ screen: 'reset' }); return; }
    const back = cur === 'title' || cur === 'pause' || cur === 'none' ? cur : ui.get().prevScreen || 'none';
    weapons.laserEnd(); game.laserActive = false;
    ui.set({ screen: s, prevScreen: back });
    audio.init();
  },
  closeScreen() {
    const { screen, prevScreen } = ui.get();
    if (screen === 'reset') ui.set({ screen: 'settings' });
    else if (screen === 'pause') ui.set({ screen: 'none', prevScreen: 'none' });
    else if (screen !== 'title' && screen !== 'none') ui.set({ screen: prevScreen || 'none' });
  },
  wipeAll() {
    const ret = ui.get().prevScreen === 'title' ? 'title' : 'none';
    wipe();
    resetSession();
    ui.set({ stats: { ...persist.stats }, achievements: {}, toasts: [], damage: 0, tool: null, power: 1, settings: { ...persist.settings }, screen: ret, prevScreen: ret });
    game.applySettings();
  },

  useTool(hit: any) {
    const id = ui.get().tool;
    if (!id || !hit) return;
    const t = TOOL_BY_ID[id], mult = persist.power[id] || 1;
    if (t.cat === 'vehicle') {
      const sx = clamp(hit.point.x, -320, 320), sz = clamp(hit.point.z, -320, 320);
      const minAir = id === 'heli' ? 28 : id === 'saucer' ? 45 : id === 'plane' ? 80 : id === 'gunship' ? 140 : 0;
      const opt: any = { yaw: Math.atan2(game.cam.target.x - sx, game.cam.target.z - sz) + Math.PI };
      if (minAir > 0) opt.y = Math.max(minAir, hit.point.y + 18);
      else if (hit.point.y > 0.2) opt.y = hit.point.y + (id === 'tank' ? 1.3 : id === 'car' ? 0.85 : 1.65);
      const v = vehicles.spawn(id, sx, sz, opt);
      addStat('weapons'); bus.emit('weapon', { id, p: mult, x: sx, z: sz });
      pvt.enter(v); ui.set({ tool: null });
    } else if (t.cat === 'disaster') disasters.start(id, hit, mult);
    else if (id !== 'laser') weapons.fire(id, hit, mult);
  },

  // ---------- input ----------
  updatePick() {
    const c = G.camera;
    const ray = _ray; ray.setFromCamera(game.ndc, c);
    const o = ray.ray.origin, d = ray.ray.direction;
    let hit = raycast(o, d, 3000, pvt.v ? pvt.v.collider : undefined);
    if (!hit && d.y < -0.001) {
      const t = -o.y / d.y;
      if (t > 0) {
        const lim = WORLD.bounds + 40;
        const px = clamp(o.x + d.x * t, -lim, lim);
        const pz = clamp(o.z + d.z * t, -lim, lim);
        hit = { t: Math.hypot(px - o.x, -o.y, pz - o.z), point: new THREE.Vector3(px, 0, pz), normal: new THREE.Vector3(0, 1, 0), piece: null, vehicle: null };
      }
    }
    game.pick = hit;
    if (hit) game.I.aim.copy(hit.point);
  },
  bindInput(canvas, signal?: AbortSignal) {
    const I = game.I;
    const sig = signal ? { signal } : undefined;
    const setNdc = (e) => {
      game.ndc.set((e.clientX / Math.max(1, window.innerWidth)) * 2 - 1, -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1);
      game.mx = e.clientX; game.my = e.clientY; game.hasPointer = true;
    };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), sig);
    canvas.addEventListener('pointerdown', (e) => {
      if (ui.get().screen !== 'none') return;
      audio.init(); canvas.setPointerCapture(e.pointerId); setNdc(e);
      game.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (game.pointers.size === 2) {
        const [a, b] = [...game.pointers.values()];
        game.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; game.down = null; return;
      }
      game.updatePick();
      game.down = { x: e.clientX, y: e.clientY, t: performance.now(), btn: e.button, moved: false };
      if (e.button === 0) I.left = true; if (e.button === 2) I.right = true;
      if (e.button === 0 && ui.get().tool === 'laser' && !pvt.v && game.pick) { weapons.fire('laser', game.pick, persist.power.laser || 1); game.laserActive = true; }
      game.cam.dragging = true;
    }, sig);
    canvas.addEventListener('pointermove', (e) => {
      setNdc(e);
      const p = game.pointers.get(e.pointerId);
      if (game.pinch && game.pointers.size === 2 && p) {
        p.x = e.clientX; p.y = e.clientY;
        const [a, b] = [...game.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        if (!pvt.v) { game.cam.zoomAt((game.pinch.d - d) * 2.2, game.pick?.point); game.cam.pan(cx - game.pinch.cx, cy - game.pinch.cy); }
        game.pinch = { d, cx, cy }; return;
      }
      if (!game.down || !p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (Math.hypot(e.clientX - game.down.x, e.clientY - game.down.y) > 6) game.down.moved = true;
      if (!game.down.moved) return;
      if (pvt.v) { if (game.down.btn === 0 && pvt.v.kind === 'saucer') game.cam.orbit(dx, 0); return; }
      if (game.laserActive) return;
      if (game.down.btn === 2 || game.down.btn === 1 || (game.down.btn === 0 && game.I.keys.has('ShiftLeft'))) game.cam.pan(dx, dy);
      else game.cam.orbit(dx, dy);
    }, sig);
    const up = (e) => {
      game.pointers.delete(e.pointerId);
      if (game.pointers.size < 2) game.pinch = null;
      const d = game.down;
      if (e.button === 0) { I.left = false; if (game.laserActive) { weapons.laserEnd(); game.laserActive = false; } }
      if (e.button === 2) I.right = false;
      game.cam.dragging = false;
      if (d && !d.moved && d.btn === 0 && performance.now() - d.t < 500 && ui.get().screen === 'none') {
        setNdc(e); game.updatePick();
        game.click(game.pick);
      }
      game.down = null;
    };
    canvas.addEventListener('pointerup', up, sig);
    canvas.addEventListener('pointercancel', up, sig);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (ui.get().screen !== 'none') return; if (pvt.v) { if (pvt.v.kind === 'plane') pvt.zoom = e.deltaY < 0; return; } setNdc(e); game.updatePick(); game.cam.zoomAt(e.deltaY, game.pick?.point); }, { passive: false, signal });
    canvas.addEventListener('dblclick', () => { if (!pvt.v && game.pick && !ui.get().tool) game.cam.focus(game.pick.point, 60); }, sig);
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      const k = e.code, scr = ui.get().screen;
      if (k === 'Escape') {
        if (scr === 'none') { if (pvt.v) pvt.exit(true); else if (ui.get().tool) game.selectTool(null); else game.setScreen('pause'); }
        else if (scr !== 'title') game.closeScreen();
        return;
      }
      if (scr !== 'none') return;
      if (k === 'Space' && tag === 'BUTTON') return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'F3', 'Backspace'].includes(k)) e.preventDefault();
      I.keys.add(k);
      if (e.repeat) return;
      if (pvt.v && pvt.key(k)) return;
      if (k === 'KeyG') { game.detonate(); return; }
      if (k === 'KeyZ') { game.toggleSlow(); return; }
      if (k === 'KeyV') { game.sunGoal = game.sunGoal < 0.5 ? 0.82 : 0.3; return; }
      if (k === 'F3') { ui.set({ showDebug: !ui.get().showDebug }); return; }
      if (k === 'Backspace') { game.reset(); return; }
      if (pvt.v) return;
      if (k === 'Space') { if (game.pick) game.cam.focus(game.pick.point); }
      else if (k === 'KeyC') { game.cam.cinematic(); game.sunGoal = 0.3; }
      else if (k.startsWith('Digit')) { const n = +k.slice(5) - 1; const list = ['tnt', 'c4', 'mine', 'rocket', 'missile', 'nuke', 'meteor', 'laser', 'blackhole']; if (list[n]) game.selectTool(list[n]); }
    }, sig);
    window.addEventListener('keyup', (e) => { I.keys.delete(e.code); }, sig);
    window.addEventListener('blur', () => { I.keys.clear(); I.left = I.right = false; if (game.laserActive) { weapons.laserEnd(); game.laserActive = false; } }, sig);
  },
  click(hit) {
    if (!hit) return;
    audio.init();
    if (pvt.v) return;
    const tool = ui.get().tool;
    if (!tool) {
      if (hit.vehicle && hit.vehicle.state === 'active') pvt.enter(hit.vehicle);
      return;
    }
    game.useTool(hit);
  },

  // ---------- frame ----------
  frame() {
    const timer = G.timer; timer.update();
    const rawDt = Math.min(Math.max(timer.getDelta(), 0), WORLD.maxDt);
    const t0 = performance.now();
    const scr = ui.get().screen;
    game.timeScaleGoal = scr === 'none' || scr === 'title' ? (ui.get().slowmo ? 0.15 : 1) : 0;
    G.timeScale += (game.timeScaleGoal - G.timeScale) * (1 - Math.exp(-rawDt / 0.07));
    if (Math.abs(G.timeScale - game.timeScaleGoal) < 0.003) G.timeScale = game.timeScaleGoal;
    const dt = rawDt * G.timeScale;
    G.dt = dt; G.real += rawDt;
    const I = game.I, cam = game.cam;
    if (scr === 'title') cam.goalYaw += rawDt * 0.06;
    if (scr === 'none') cam.keys(rawDt, I.keys);
    game.updatePick();
    // laser follows cursor while held
    if (game.laserActive && game.pick) weapons.laserMove(game.pick.point);
    if (dt > 0) {
      G.time += dt;
      pvt.tick(dt, I);
      weapons.update(dt); disasters.update(dt);
      vehicles.update(dt); peds.update(dt);
      // physics: fixed rate, scaled sim step
      game.acc = (game.acc || 0) + rawDt;
      const h = WORLD.step;
      let steps = 0;
      const p0 = performance.now();
      while (game.acc >= h && steps < 3) { game.acc -= h; phys.world.timestep = h * Math.max(0.05, G.timeScale); phys.world.step(); steps++; }
      if (steps === 3) game.acc = 0;
      if (steps > 0) game.physMs = lerp(game.physMs, (performance.now() - p0) / steps, 0.1);
      updatePieces(dt); updateDestruct();
      fx.update(dt, G.camera, G.pixH || window.innerHeight);
    } else fx.update(0, G.camera, G.pixH || window.innerHeight);
    feed.update(rawDt);
    cam.update(rawDt);
    game.updateLook(rawDt);
    // reticle
    const tool = ui.get().tool, t = tool && TOOL_BY_ID[tool];
    const rt = game.reticle;
    if (t && game.pick && !pvt.v && scr === 'none' && t.cat !== 'vehicle' && t.radius < 150) {
      rt.visible = true; rt.position.set(game.pick.point.x, game.pick.point.y + 0.4, game.pick.point.z);
      rt.scale.setScalar(Math.max(1, t.radius * (persist.power[tool] || 1)));
    } else rt.visible = false;
    const lab = document.getElementById('cursor-label');
    if (lab) {
      if (t && scr === 'none' && !pvt.v && game.hasPointer) { lab.style.display = 'block'; lab.style.transform = `translate(${game.mx + 16}px, ${game.my + 14}px)`; lab.textContent = `${t.name}  ${(persist.power[tool] || 1).toFixed(2)}x`; }
      else lab.style.display = 'none';
    }
    const fl = document.getElementById('flash'); if (fl) fl.style.opacity = String(Math.min(1, G.flash || 0));
    // thermal crossfade (300 ms)
    game.thermalV = clamp(game.thermalV + ((G.thermal ? 1 : 0) - game.thermalV) * (1 - Math.exp(-rawDt / 0.1)), 0, 1);
    game.post.uniforms.uThermal.value = game.thermalV; game.post.uniforms.uTime.value = G.real % 100;
    game.post.uniforms.uGrain.value = ui.get().settings.reducedMotion ? 0 : 0.035;
    // audio
    game.audioT -= rawDt;
    if (game.audioT <= 0) { game.audioT = 0.1; audio.setCollapse(dt > 0 ? W.awake : 0); }
    // stats flush 2 Hz (playTime ticks only while actively playing)
    game.statsT -= rawDt;
    if (game.statsT <= 0) { game.statsT = 0.5; flushStats(0.5, scr === 'none'); }
    G.renderer.info.reset();
    game.composer.render(rawDt);
    const ms = performance.now() - t0;
    game.perf(rawDt, ms);
  },
  updateLook(dt) {
    const sun = game.sun;
    game.sunElev = lerp(game.sunElev, game.sunGoal, 1 - Math.exp(-dt * 1.5));
    const e = game.sunElev, az = 0.9;
    const f = G.focus || _zero;
    const S = clamp((G.camDist || 300) * 0.95, 60, 460);
    sun.position.set(f.x + Math.cos(az) * Math.cos(e) * 600, Math.sin(e) * 600, f.z + Math.sin(az) * Math.cos(e) * 600);
    sun.target.position.set(f.x, 0, f.z);
    const kSun = clamp((e - 0.2) / 0.6, 0, 1);
    sun.intensity = lerp(1.6, 3.1, kSun);
    sun.color.setHSL(lerp(0.07, 0.1, kSun), 0.7, 0.9);
    const sc = sun.shadow.camera;
    if (Math.abs(sc.right - S) > S * 0.06) { sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.near = 10; sc.far = 1400; sc.updateProjectionMatrix(); }
    _sky.setHSL(0.58, 0.45, lerp(0.5, 0.68, kSun));
    if (e < 0.5) _sky.lerp(_warmSky, (0.5 - e) * 1.4);
    G.scene.background.copy(_sky); G.scene.fog.color.copy(_sky);
    const dist = G.camDist || 300;
    G.scene.fog.near = dist * 0.8 + 100; G.scene.fog.far = dist * 3.6 + 1200;
    game.hemi.intensity = lerp(0.55, 1.0, kSun);
  },
  // adaptive quality with hysteresis + frame metrics
  perf(rawDt, ms) {
    game.frames.push(rawDt * 1000); if (game.frames.length > 300) game.frames.shift();
    game.perfAcc += rawDt;
    const fr = game.frames, n = Math.min(60, fr.length);
    let s = 0; for (let i = fr.length - n; i < fr.length; i++) s += fr[i];
    const avg = n > 0 ? s / n : 0;
    if (ui.get().settings.quality === 'auto' && ui.get().screen === 'none' && avg > 0.01) {
      if (avg > 20) { game.lowT += rawDt; game.highT = 0; } else if (avg < 14) { game.highT += rawDt; game.lowT = 0; } else { game.lowT = 0; game.highT = 0; }
      const now = performance.now();
      game.tierChanges = game.tierChanges.filter((t) => now - t < 60000);
      if (game.tierChanges.length < 3) {
        if (game.lowT > 2 && game.tierIdx < 3) { game.tierIdx++; game.lowT = 0; game.tierChanges.push(now); console.info('[quality] step down ->', QUALITY_TIERS[game.tierIdx].name, 'avg', avg.toFixed(1)); game.applySettings(); }
        else if (game.highT > 10 && game.tierIdx > 0) { game.tierIdx--; game.highT = 0; game.tierChanges.push(now); console.info('[quality] step up ->', QUALITY_TIERS[game.tierIdx].name); game.applySettings(); }
      }
    }
    if (game.perfAcc > 0.5) {
      game.perfAcc = 0;
      let sorted = 0; for (const v of fr) sorted += v;
      const mean300 = fr.length > 0 ? sorted / fr.length : 0;
      const info = G.renderer.info;
      const fps = avg > 0.01 ? 1000 / avg : 0;
      game.metrics = { fps, ms: avg, ms300: mean300, frameWork: ms, calls: info.render.calls, tris: info.render.triangles, geos: info.memory.geometries, tex: info.memory.textures, bodies: phys.world.bodies.len(), colliders: phys.world.colliders.len(), awake: W.awake, dyn: W.dynCount, physMs: game.physMs, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0, particles: fx.count(), tier: QUALITY_TIERS[game.tierIdx].name };
      if (ui.get().showDebug) { const m = game.metrics; ui.set({ perf: { fps: m.fps, ms: m.ms, bodies: m.bodies, active: m.awake, calls: m.calls, tris: m.tris, tier: m.tier, physMs: m.physMs, mem: m.heap, particles: m.particles } }); }
    }
  },
};

export { unlock, resetPieces };
