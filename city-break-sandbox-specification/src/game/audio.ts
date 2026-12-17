// @ts-nocheck
// v6.7 EXTERNAL AUDIO OVERHAUL — all event sound comes from REAL SOUND ASSETS.
// Source: sfx-kit (https://github.com/wyzowl/sfx-kit), CC0-1.0 — 45 sounds imported
// by scripts/import_sfx.py (see audio/CREDIT-sfx-kit.md). This engine is a sample
// playback mixer: buffer sources + gain/pan/rate, layered per event. No oscillator
// or noise synthesis for events. (The reverb impulse and sidechain ducking remain
// bus glue, not event sound.)
import { G } from './core';
import { SFX_DATA, SFX_META } from './sfxData';

let ctx: AudioContext | null = null;
let master: GainNode, sfxBus: GainNode, comp: DynamicsCompressorNode, verb: ConvolverNode, verbSend: GainNode;
let buffers: Record<string, AudioBuffer> = {};
let loadPromise: Promise<void> | null = null;
let voices = 0;
const MAXV = 24;
let impactStamps: number[] = [];
const IMPACT_CAP = 8; // max 8 impact/spall events per second (V6 6.17; drop excess, never delay)
let globalRate = 1;
let bedSrc: AudioBufferSourceNode | null = null;
let bedGain: GainNode | null = null;
let bedFilt: BiquadFilterNode | null = null;
let bedKey = '';

function allowImpact(now: number): boolean {
  while (impactStamps.length && now - impactStamps[0] > 1.0) impactStamps.shift();
  if (impactStamps.length >= IMPACT_CAP) return false;
  impactStamps.push(now);
  return true;
}

function releaseVoice(node: AudioScheduledSourceNode, count = 1, fallbackMs = 4000) {
  let done = false;
  const dec = () => { if (done) return; done = true; voices = Math.max(0, voices - count); };
  node.onended = dec;
  setTimeout(dec, fallbackMs);
}

function clamp(v: number, a: number, b: number) { return v < a ? a : v > b ? b : v; }
function rr(a: number, b: number) { return a + Math.random() * (b - a); }

function decodeAll(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    if (!ctx) return;
    const jobs = Object.entries(SFX_DATA).map(async ([key, url]) => {
      try {
        const res = await fetch(url);
        const ab = await res.arrayBuffer();
        const buf = await ctx.decodeAudioData(ab);
        (buf as any)._sfxKey = key;
        buffers[key] = buf;
      } catch { /* one bad key must not kill the engine */ }
    });
    await Promise.all(jobs);
    console.info('[audio] samples ready:', Object.keys(buffers).length, '/', Object.keys(SFX_DATA).length);
  })();
  return loadPromise;
}

interface PlayOpts { gain?: number; rate?: number; pan?: number; delay?: number; verb?: number; loop?: boolean; }

function play(key: string, o: PlayOpts = {}): AudioBufferSourceNode | null {
  if (!ctx || !audio.enabled || !buffers[key]) return null;
  if (!o.loop && voices >= MAXV) return null;
  const src = ctx.createBufferSource();
  src.buffer = buffers[key];
  src.playbackRate.value = clamp((o.rate ?? 1) * globalRate, 0.25, 4);
  const g = ctx.createGain();
  // anti-click law (v5 M8, kept under the sample engine): never hard-start a voice
  const target = (o.gain ?? 1) * (audio.volume / 0.7);
  g.gain.setValueAtTime(0.0001, ctx.currentTime);
  g.gain.linearRampToValueAtTime(target, ctx.currentTime + 0.008);
  src.connect(g);
  let tail: AudioNode = g;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(o.pan ?? 0, -1, 1);
    g.connect(p); tail = p;
  }
  tail.connect(sfxBus);
  if ((o.verb ?? 0) > 0 && verbSend) {
    const s = ctx.createGain(); s.gain.value = o.verb!;
    tail.connect(s); s.connect(verbSend);
  }
  const now = ctx.currentTime + (o.delay ?? 0);
  if (o.loop) {
    src.loop = true;
    src.start(now);
  } else {
    src.start(now);
    voices++;
    const durMs = ((buffers[key].duration * 1000) / Math.max(0.25, src.playbackRate.value)) + 800;
    releaseVoice(src, 1, durMs);
  }
  return src;
}

function ensureBed(key: string, rate = 1) {
  if (!ctx || !audio.enabled) return;
  if (bedSrc && bedKey === key) return;
  if (bedSrc) { try { bedSrc.stop(); } catch { /* already stopped */ } bedSrc = null; }
  if (!buffers[key]) return;
  bedSrc = ctx.createBufferSource();
  bedSrc.buffer = buffers[key];
  bedSrc.loop = true;
  bedSrc.playbackRate.value = clamp(rate * globalRate, 0.25, 4);
  bedFilt = ctx.createBiquadFilter();
  bedFilt.type = 'lowpass'; bedFilt.frequency.value = 320;
  bedGain = ctx.createGain(); bedGain.gain.value = 0.0001;
  bedSrc.connect(bedFilt); bedFilt.connect(bedGain); bedGain.connect(sfxBus);
  bedSrc.start();
  bedKey = key;
}

export const audio = {
  enabled: true,
  volume: 0.7,

  init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    } catch { return; }
    console.info('[audio] context state:', ctx.state);
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 5;
    comp.attack.value = 0.004; comp.release.value = 0.18;
    master = ctx.createGain(); master.gain.value = audio.volume * 0.9;
    sfxBus = ctx.createGain(); sfxBus.gain.value = 1;
    // bus glue (not event sound): synthesized impulse for the convolution tail
    verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6) * 0.5;
    }
    verb.buffer = ir;
    verbSend = ctx.createGain(); verbSend.gain.value = 1;
    sfxBus.connect(comp); verbSend.connect(verb); verb.connect(comp); comp.connect(master); master.connect(ctx.destination);
    if (ctx.state === 'suspended') ctx.resume();
    decodeAll();
  },

  ready(): Promise<void> {
    return decodeAll();
  },

  setVolume(v: number) {
    audio.volume = v;
    if (master && ctx) master.gain.value = v * 0.9;
  },

  // ---- continuous beds (sample loops, not synth drones) ----
  rumbleHint(level = 0.3) {
    if (!ctx || !audio.enabled) return;
    ensureBed('rumble_long', 0.82);
    if (bedGain) bedGain.gain.setTargetAtTime(clamp(level * 0.5, 0, 0.55), ctx.currentTime, 0.35);
  },
  setCollapse(n: number) {
    if (!ctx || !audio.enabled) return;
    ensureBed('rumble_long', 0.72);
    if (bedGain) bedGain.gain.setTargetAtTime(clamp(0.06 + n * 0.85, 0, 1), ctx.currentTime, 0.25);
    if (bedFilt) bedFilt.frequency.setTargetAtTime(180 + n * 420, ctx.currentTime, 0.3);
  },
  quietAfter(ms = 800) {
    if (!ctx || !bedGain) return;
    bedGain.gain.setTargetAtTime(0.0001, ctx.currentTime + ms / 1000, 0.3);
  },

  // ---- impacts (mass-graded real recordings) ----
  impactTail(matKey = 'stone', massKg = 2000) {
    if (!ctx || !audio.enabled) return;
    const now = ctx.currentTime;
    if (!allowImpact(now)) return;
    const massClass = massKg < 120 ? 'impact_light_soft' : massKg < 800 ? 'impact_medium' : massKg < 8000 ? 'impact_heavy' : 'impact_deep';
    const drop = clamp(Math.log10(massKg / 200 + 1) * 0.10, 0, 0.24);
    const rate = (1 + rr(-0.07, 0.07)) * (1 - drop);
    const gain = clamp(0.32 + Math.log10(massKg + 10) * 0.11, 0.3, 1.0);
    const mat = String(matKey || '').toLowerCase();
    if (mat === 'steel' || mat === 'metal') {
      play(massKg > 8000 ? 'metal_massive' : 'metal_big', { gain: gain * 0.85, rate: rate * 0.92, verb: 0.22, pan: rr(-0.25, 0.25) });
    } else if (mat === 'glass') {
      play('glass_touch', { gain: gain * 0.8, rate: rate * 1.25, pan: rr(-0.3, 0.3) });
      play('impact_light_soft', { gain: gain * 0.5, rate });
    } else if (mat === 'wood') {
      play('wood_touch', { gain: gain * 0.75, rate: rate * 1.1, pan: rr(-0.3, 0.3) });
      play('impact_medium_firm', { gain: gain * 0.7, rate });
    } else {
      play(massClass, { gain, rate, verb: 0.12, pan: rr(-0.25, 0.25) });
    }
    if (massKg > 4000) play('rumble_short', { gain: gain * 0.4, rate: 0.78, delay: 0.04 });
  },
  spallPop() {
    if (!ctx || !audio.enabled) return;
    play('crackle', { gain: 0.5, rate: rr(1.1, 1.6), pan: rr(-0.5, 0.5) });
    if (Math.random() < 0.35) play('pop_in', { gain: 0.35, rate: rr(1.2, 1.7), pan: rr(-0.5, 0.5) });
  },

  duck(db = 6, ms = 800) {
    if (!ctx || !sfxBus) return;
    const g = sfxBus.gain;
    const dip = Math.pow(10, -db / 20);
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(dip, now + 0.03);
    g.linearRampToValueAtTime(1, now + ms / 1000);
  },

  // ---- big events (layered real samples) ----
  explosion(power = 1, delay = 0) {
    if (!ctx || !audio.enabled) return;
    const p = clamp(power, 0.15, 4);
    const gain = clamp(0.5 + p * 0.38, 0, 1.15);
    const rate = (1.02 - Math.min(0.22, p * 0.05)) * rr(0.985, 1.015);
    if (p >= 1.6) {
      play('slam_massive', { gain: gain * 0.95, rate: rate * 0.96, verb: 0.3, delay });
      play('boom_strong', { gain, rate, verb: 0.22, delay });
    } else if (p >= 1.0) {
      play('boom_strong', { gain, rate, verb: 0.22, delay });
    } else if (p >= 0.5) {
      play('boom_medium', { gain: gain * 1.05, rate: rate * 1.03, verb: 0.18, delay });
    } else {
      play('boom_soft', { gain: gain * 1.1, rate: rate * 1.08, delay });
    }
    play('rumble_short', { gain: clamp(p * 0.34, 0, 0.5), rate: 0.76, delay: delay + 0.05 });
    audio.duck(clamp(p * 3, 2, 9), 700 + p * 260);
  },

  shatter(n = 1) {
    if (!ctx || !audio.enabled) return;
    play('glass_slide', { gain: 0.6, rate: rr(0.92, 1.05) });
    const k = clamp(Math.round(n), 1, 6);
    for (let i = 0; i < k; i++) {
      play('glass_touch', { gain: rr(0.35, 0.6), rate: rr(1.05, 1.75), delay: i * rr(0.03, 0.07), pan: rr(-0.6, 0.6) });
    }
  },

  ping(freq: number, vol = 0.08, delay = 0) {
    if (!ctx || !audio.enabled) return;
    play('ding', { gain: clamp(vol * 3.2, 0, 0.8), rate: clamp(freq / 880, 0.4, 2.2), delay, verb: 0.15 });
  },

  thump(vol = 0.3, pitch = 70) {
    if (!ctx || !audio.enabled) return;
    const rate = clamp(pitch / 70, 0.5, 1.8);
    play('impact_heavy_firm', { gain: clamp(vol * 1.8, 0, 1), rate: rate * rr(0.97, 1.03) });
    if (pitch < 95) play('rumble_short', { gain: clamp(vol * 0.9, 0, 0.55), rate: 0.72 });
  },

  whoosh(dur = 1.2, freq = 600, vol = 0.4) {
    if (!ctx || !audio.enabled) return;
    const key = dur <= 0.6 ? 'whoosh_fast' : dur <= 1.5 ? 'whoosh_med' : 'whoosh_slow';
    play(key, { gain: clamp(vol * 1.6, 0, 1), rate: clamp(freq / 600, 0.45, 2.4), verb: 0.08, pan: rr(-0.3, 0.3) });
  },

  gun(kind = 'mg') {
    if (!ctx || !audio.enabled) return;
    const k = String(kind).toLowerCase();
    if (k === 'mg') {
      play('impact_medium', { gain: 0.5, rate: 1.5 * rr(0.96, 1.06) });
      play('click', { gain: 0.32, rate: 1.15 });
    } else if (k === 'big' || k === 'cannon' || k === 'tank') {
      play('boom_soft', { gain: 0.85, rate: 0.94, verb: 0.18 });
      play('impact_heavy', { gain: 0.75, rate: 0.9 });
      play('drum_big', { gain: 0.5, rate: 0.88 });
    } else if (k === 'shotgun') {
      play('impact_heavy', { gain: 0.7, rate: 1.18 });
      play('crackle', { gain: 0.45, rate: 1.4 });
    } else {
      play('impact_medium', { gain: 0.55, rate: 1.25 * rr(0.96, 1.06) });
      play('pop_out', { gain: 0.3, rate: 1.2 });
    }
  },

  zap() {
    if (!ctx || !audio.enabled) return;
    // lightning strike: real thunder + electric interference + sparkle
    play('thunder_big', { gain: 0.85, rate: rr(1.0, 1.08), verb: 0.32 });
    play('zap', { gain: 0.42, rate: rr(1.25, 1.6) });
    play('spark', { gain: 0.3, rate: rr(1.15, 1.5) });
    audio.duck(5, 500);
  },

  beep(freq = 880, dur = 0.08) {
    if (!ctx || !audio.enabled) return;
    if (dur <= 0.06) play('click', { gain: 0.4, rate: clamp(freq / 880, 0.5, 2.2) });
    else play('ding', { gain: 0.32, rate: clamp(freq / 880, 0.45, 2.2), verb: 0.1 });
  },

  creak(dur = 0.55) {
    if (!ctx || !audio.enabled) return;
    play('metal_big', { gain: 0.22, rate: 0.4 + clamp(dur, 0.2, 1.2) * 0.12, verb: 0.12, pan: rr(-0.4, 0.4) });
    play('ding_low', { gain: 0.08, rate: 0.5, delay: 0.12 });
  },

  slow(on: boolean) {
    globalRate = on ? 0.72 : 1;
    if (bedSrc) bedSrc.playbackRate.value = clamp(bedSrc.playbackRate.value, 0.25, 4);
  },

  dispose() {
    if (bedSrc) { try { bedSrc.stop(); } catch { /* already stopped */ } bedSrc = null; bedKey = ''; }
    if (ctx) { try { ctx.close(); } catch { /* already closed */ } }
    ctx = null;
  },
};
