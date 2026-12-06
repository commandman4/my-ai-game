// @ts-nocheck
// All sound is synthesised. No audio files.
import { G } from './core';

let ctx: AudioContext | null = null;
let master: GainNode, sfxBus: GainNode, comp: DynamicsCompressorNode, verb: ConvolverNode, verbSend: GainNode;
let noise: AudioBuffer;
let voices = 0;
const MAXV = 24;
let rumbleSrc: AudioBufferSourceNode, rumbleGain: GainNode, rumbleFilt: BiquadFilterNode;
let rumbleHintLvl = 0, rumbleHintT = 0;

function releaseVoice(node: AudioScheduledSourceNode, count = 1, fallbackMs = 1500) {
  let done = false;
  const dec = () => { if (done) return; done = true; voices = Math.max(0, voices - count); };
  node.onended = dec;
  setTimeout(dec, fallbackMs);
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
    comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.25;
    master = ctx.createGain(); master.gain.value = audio.volume * 0.8;
    sfxBus = ctx.createGain(); sfxBus.gain.value = 1;
    sfxBus.connect(comp); comp.connect(master); master.connect(ctx.destination);
    // shared noise buffer
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // shared reverb: decaying noise impulse
    verb = ctx.createConvolver();
    const len = ctx.sampleRate * 1.6;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    verb.buffer = ir;
    verbSend = ctx.createGain(); verbSend.gain.value = 0.35;
    verbSend.connect(verb); verb.connect(sfxBus);
    // the one collapse voice
    rumbleSrc = ctx.createBufferSource(); rumbleSrc.buffer = noise; rumbleSrc.loop = true;
    rumbleFilt = ctx.createBiquadFilter(); rumbleFilt.type = 'lowpass'; rumbleFilt.frequency.value = 220;
    rumbleGain = ctx.createGain(); rumbleGain.gain.value = 0;
    rumbleSrc.connect(rumbleFilt); rumbleFilt.connect(rumbleGain); rumbleGain.connect(sfxBus);
    rumbleSrc.start();
  },
  setVolume(v: number) {
    audio.volume = v;
    if (master) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(v * 0.8, ctx.currentTime, 0.05); }
  },
  rumbleHint(level = 0.3) {
    if (!ctx || !audio.enabled) return;
    rumbleHintLvl = Math.max(rumbleHintLvl, Math.min(1, level));
    const now = ctx.currentTime;
    if (now - rumbleHintT > 0.14 && voices < MAXV) {
      rumbleHintT = now;
      voices++;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = (130 + Math.random() * 30) * Math.max(0.3, G.timeScale);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = 1.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(0.14 * level, now + 0.02); g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      o.connect(f); f.connect(g); g.connect(sfxBus);
      o.start(now); o.stop(now + 0.17);
      releaseVoice(o, 1, 300);
    }
  },
  // collapse rumble driven by one number (moving piece count)
  setCollapse(n: number) {
    if (!ctx) return;
    const paused = !audio.enabled || G.timeScale <= 0.003;
    const lvl = paused ? 0 : Math.min(1, Math.max(n / 300, rumbleHintLvl));
    rumbleHintLvl *= 0.4;
    if (rumbleHintLvl < 0.01) rumbleHintLvl = 0;
    const t = ctx.currentTime;
    rumbleGain.gain.cancelScheduledValues(t);
    rumbleGain.gain.setTargetAtTime(lvl * 0.55, t, paused ? 0.06 : 0.12);
    rumbleFilt.frequency.setTargetAtTime(Math.max(40, (160 + lvl * 380) * Math.max(0.15, G.timeScale)), t, 0.2);
    rumbleSrc.playbackRate.setTargetAtTime(Math.max(0.2, G.timeScale), t, 0.1);
  },
  duck(db = 6, ms = 800) {
    if (!ctx) return;
    const t = ctx.currentTime, g = Math.pow(10, -db / 20);
    sfxBus.gain.cancelScheduledValues(t);
    sfxBus.gain.setValueAtTime(sfxBus.gain.value, t);
    sfxBus.gain.linearRampToValueAtTime(g, t + 0.05);
    sfxBus.gain.linearRampToValueAtTime(1, t + ms / 1000 + 0.2);
  },
  explosion(power = 1, delay = 0) {
    if (!ctx || !audio.enabled || voices > MAXV - 2) return;
    const t = ctx.currentTime + delay, r = Math.max(0.2, G.timeScale);
    const p = Math.min(2.5, power);
    voices += 2;
    const dur = 0.4 + p * 0.5;
    const src = ctx.createBufferSource(); src.buffer = noise; src.playbackRate.value = r;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(3000 + p * 4000, t); f.frequency.exponentialRampToValueAtTime(300, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.6 * p);
    src.connect(f); f.connect(g); g.connect(sfxBus); g.connect(verbSend);
    const stopDur = dur + 0.6 * p + 0.1;
    src.start(t, Math.random()); src.stop(t + stopDur);
    releaseVoice(src, 1, (delay + stopDur + 0.5) * 1000);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120 * r, t); o.frequency.exponentialRampToValueAtTime(Math.max(25, 40 * r), t + 0.4 + p * 0.3);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.9, t + 0.01); og.gain.exponentialRampToValueAtTime(0.001, t + 0.6 + p * 0.5);
    o.connect(og); og.connect(sfxBus);
    const oscDur = 0.7 + p * 0.5;
    o.start(t); o.stop(t + oscDur);
    releaseVoice(o, 1, (delay + oscDur + 0.5) * 1000);
    if (power > 6) audio.duck(6, 800);
  },
  shatter(n = 1) {
    if (!ctx || !audio.enabled || voices > MAXV - 2) return;
    const t = ctx.currentTime, r = Math.max(0.3, G.timeScale);
    voices++;
    const src = ctx.createBufferSource(); src.buffer = noise; src.playbackRate.value = r;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(f); f.connect(g); g.connect(sfxBus);
    src.start(t, Math.random()); src.stop(t + 0.4);
    releaseVoice(src, 1, 600);
    for (let i = 0; i < Math.min(4, n); i++) audio.ping(2200 + Math.random() * 3000, 0.06, i * 0.03);
  },
  ping(freq: number, vol = 0.08, delay = 0) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    voices++;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq * Math.max(0.4, G.timeScale);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.25);
    releaseVoice(o, 1, (delay + 0.4) * 1000);
  },
  thump(vol = 0.3, pitch = 70) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime;
    voices++;
    const o = ctx.createOscillator(); o.type = 'sine';
    const startF = Math.max(24, pitch * (0.8 + Math.random() * 0.5) * Math.max(0.4, G.timeScale));
    o.frequency.setValueAtTime(startF, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(16, Math.min(30, startF * 0.55)), t + 0.18);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.28);
    releaseVoice(o, 1, 450);
  },
  whoosh(dur = 1.2, freq = 600, vol = 0.4) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime; voices++;
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(freq * 0.5, t); f.frequency.linearRampToValueAtTime(freq * 1.5, t + dur * 0.5); f.frequency.linearRampToValueAtTime(freq * 0.6, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.5); g.gain.linearRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(sfxBus); src.start(t); src.stop(t + dur + 0.1);
    releaseVoice(src, 1, (dur + 0.4) * 1000);
  },
  gun(kind = 'mg') {
    if (!ctx || !audio.enabled || voices > MAXV - 2) return;
    const t = ctx.currentTime; voices++;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = kind === 'mg' ? 1800 : 700; f.Q.value = 0.8;
    const g = ctx.createGain(); const len = kind === 'mg' ? 0.06 : 0.22;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(kind === 'mg' ? 0.25 : 0.7, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f); f.connect(g); g.connect(sfxBus); src.start(t, Math.random()); src.stop(t + len + 0.05);
    releaseVoice(src, 1, 400);
  },
  zap() {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime; voices++;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(1800, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.25);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.25, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(sfxBus); g.connect(verbSend); o.start(t); o.stop(t + 0.35);
    releaseVoice(o, 1, 500);
  },
  beep(freq = 880, dur = 0.08) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    voices++;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + dur + 0.02);
    releaseVoice(o, 1, (dur + 0.15) * 1000);
  },
  slow(on: boolean) {
    if (!ctx) return;
    const t = ctx.currentTime;
    comp.threshold.setTargetAtTime(on ? -24 : -14, t, 0.1);
  },
};
