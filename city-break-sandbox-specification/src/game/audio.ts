// @ts-nocheck
// All sound is synthesised. No audio files.
import { G } from './core';

let ctx: AudioContext | null = null;
let master: GainNode, sfxBus: GainNode, comp: DynamicsCompressorNode, verb: ConvolverNode, verbSend: GainNode;
let noise: AudioBuffer;
let voices = 0;
const MAXV = 24;
let rumbleSrc: AudioBufferSourceNode, rumbleGain: GainNode, rumbleFilt: BiquadFilterNode;
let massOsc: OscillatorNode, massFilt: BiquadFilterNode, massGain: GainNode;
let rumbleHintLvl = 0, rumbleHintT = 0;
let impactStamps: number[] = [];
const IMPACT_CAP = 8; // max 8 impact/spall events per second (V6 6.17; drop excess, never delay)
let wasMajorCollapse = false;

function allowImpact(now: number): boolean {
  while (impactStamps.length && now - impactStamps[0] > 1.0) impactStamps.shift();
  if (impactStamps.length >= IMPACT_CAP) return false;
  impactStamps.push(now);
  return true;
}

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
    // the one continuous collapse voice (noise rumble + low sawtooth mass voice, 5 anti-click laws)
    rumbleSrc = ctx.createBufferSource(); rumbleSrc.buffer = noise; rumbleSrc.loop = true;
    rumbleFilt = ctx.createBiquadFilter(); rumbleFilt.type = 'lowpass'; rumbleFilt.frequency.value = 220;
    rumbleGain = ctx.createGain(); rumbleGain.gain.value = 0.0001;
    rumbleSrc.connect(rumbleFilt); rumbleFilt.connect(rumbleGain); rumbleGain.connect(sfxBus);
    rumbleSrc.start();

    massOsc = ctx.createOscillator(); massOsc.type = 'sawtooth'; massOsc.frequency.value = 38;
    massFilt = ctx.createBiquadFilter(); massFilt.type = 'lowpass'; massFilt.frequency.value = 180;
    massGain = ctx.createGain(); massGain.gain.value = 0.0001;
    massOsc.connect(massFilt); massFilt.connect(massGain); massGain.connect(comp);
    massOsc.start();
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
      g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(Math.max(0.0002, 0.14 * level), now + 0.02); g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      o.connect(f); f.connect(g); g.connect(sfxBus);
      o.start(now); o.stop(now + 0.22);
      releaseVoice(o, 1, 350);
    }
  },
  // collapse rumble + continuous sawtooth mass voice driven by moving piece count (V6 6.8)
  setCollapse(n: number) {
    if (!ctx) return;
    const paused = !audio.enabled || G.timeScale <= 0.003;
    const norm = paused ? 0 : Math.min(1, n / 180);
    const lvl = paused ? 0 : Math.min(1, Math.max(n / 240, rumbleHintLvl));
    rumbleHintLvl *= 0.4;
    if (rumbleHintLvl < 0.01) rumbleHintLvl = 0;
    const t = ctx.currentTime;
    // Detect transition from major collapse (>24 pieces) to settled -> 800 ms quiet-after (V2 10.5)
    if (n >= 24) wasMajorCollapse = true;
    else if (wasMajorCollapse && n <= 2 && !paused) {
      wasMajorCollapse = false;
      audio.quietAfter(800);
    }
    rumbleGain.gain.cancelScheduledValues(t);
    rumbleGain.gain.setValueAtTime(Math.max(0.0001, rumbleGain.gain.value), t);
    rumbleGain.gain.setTargetAtTime(Math.max(0.0001, lvl * 0.52), t, paused ? 0.06 : 0.12);
    rumbleFilt.frequency.setTargetAtTime(Math.max(40, (160 + lvl * 380) * Math.max(0.15, G.timeScale)), t, 0.2);
    rumbleSrc.playbackRate.setTargetAtTime(Math.max(0.2, G.timeScale), t, 0.1);
    if (massGain && massOsc && massFilt) {
      massOsc.frequency.setTargetAtTime((38 + 26 * norm) * Math.max(0.35, G.timeScale), t, 0.12);
      massFilt.frequency.setTargetAtTime(180 + 900 * norm, t, 0.12);
      massGain.gain.cancelScheduledValues(t);
      massGain.gain.setValueAtTime(Math.max(0.0001, massGain.gain.value), t);
      massGain.gain.setTargetAtTime(0.0001 + norm * 0.28, t, paused ? 0.06 : 0.14);
    }
  },
  // Pre-collapse structural creak: ducks weapon bus -3 dB (V2 10.4)
  creak(dur = 0.55) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime;
    audio.duck(3, dur * 1000);
    voices++;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(62 + Math.random() * 18, t);
    o.frequency.exponentialRampToValueAtTime(36, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 240; f.Q.value = 3.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(comp);
    o.start(t); o.stop(t + dur + 0.06);
    releaseVoice(o, 1, (dur + 0.25) * 1000);
  },
  // 800 ms quiet-after breath when a major collapse settles (V2 10.5)
  quietAfter(ms = 800) {
    if (!ctx || !master) return;
    const t = ctx.currentTime;
    const base = Math.max(0.0001, audio.volume * 0.8);
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
    master.gain.exponentialRampToValueAtTime(Math.max(0.0001, base * 0.42), t + 0.08);
    master.gain.exponentialRampToValueAtTime(base, t + ms / 1000);
  },
  // v6.0 Part I 1.4 & 1.6 B4: Material-specific acoustic decay tail (rate-limited <= 8/s, 5 anti-click laws)
  // Concrete 0.4 s dull thud, masonry 0.3 s gritty knock, steel 1.8 s resonant ring, glass 0.2 s ping, timber 0.35 s knock
  impactTail(matKey: string, massKg = 2000) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime;
    if (!allowImpact(t)) return;
    const norm = Math.min(1, Math.sqrt(Math.max(100, massKg) / 14000));
    if (matKey === 'steel' || matKey === 'tank') {
      // 1.8 s metallic resonant ring (two inharmonic partials)
      const tail = 1.8;
      voices++;
      const f0 = (195 + Math.random() * 85) * (1.15 - norm * 0.35);
      const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.setValueAtTime(f0, t);
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(f0 * 2.41, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06 + norm * 0.12, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + tail);
      o1.connect(g); o2.connect(g); g.connect(comp);
      o1.start(t); o2.start(t); o1.stop(t + tail + 0.06); o2.stop(t + tail + 0.06);
      releaseVoice(o1, 1, (tail + 0.2) * 1000);
      return;
    }
    const tail = matKey === 'concrete' ? 0.40 : matKey === 'brick' ? 0.30 : matKey === 'wood' ? 0.35 : 0.20;
    const freq = matKey === 'concrete' ? 110 : matKey === 'brick' ? 280 : matKey === 'wood' ? 420 : 2800;
    const q = matKey === 'glass' ? 5.5 : 1.6;
    voices++;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const flt = ctx.createBiquadFilter(); flt.type = matKey === 'concrete' ? 'lowpass' : 'bandpass';
    flt.frequency.setValueAtTime(freq * (0.9 + Math.random() * 0.25), t);
    flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05 + norm * 0.14, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + tail);
    src.connect(flt); flt.connect(g); g.connect(comp);
    src.start(t); src.stop(t + tail + 0.06);
    releaseVoice(src, 1, (tail + 0.2) * 1000);
  },
  // Dry crisp thermal concrete spalling pop (rate-limited to 8/s)
  spallPop() {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime;
    if (!allowImpact(t)) return;
    voices++;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900 + Math.random() * 1400; f.Q.value = 2.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    src.connect(f); f.connect(g); g.connect(sfxBus);
    src.start(t, Math.random()); src.stop(t + 0.11);
    releaseVoice(src, 1, 250);
  },
  duck(db = 6, ms = 800) {
    if (!ctx) return;
    const t = ctx.currentTime, g = Math.max(0.0001, Math.pow(10, -db / 20));
    sfxBus.gain.cancelScheduledValues(t);
    sfxBus.gain.setValueAtTime(Math.max(0.0001, sfxBus.gain.value), t);
    sfxBus.gain.linearRampToValueAtTime(g, t + 0.04);
    sfxBus.gain.linearRampToValueAtTime(1, t + ms / 1000 + 0.18);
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
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.9, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.6 * p);
    src.connect(f); f.connect(g); g.connect(sfxBus); g.connect(verbSend);
    const stopDur = dur + 0.6 * p + 0.1;
    src.start(t, Math.random()); src.stop(t + stopDur);
    releaseVoice(src, 1, (delay + stopDur + 0.5) * 1000);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120 * r, t); o.frequency.exponentialRampToValueAtTime(Math.max(25, 40 * r), t + 0.4 + p * 0.3);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t); og.gain.linearRampToValueAtTime(0.9, t + 0.01); og.gain.exponentialRampToValueAtTime(0.001, t + 0.6 + p * 0.5);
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
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(f); f.connect(g); g.connect(sfxBus);
    src.start(t, Math.random()); src.stop(t + 0.41);
    releaseVoice(src, 1, 600);
    for (let i = 0; i < Math.min(4, n); i++) audio.ping(2200 + Math.random() * 3000, 0.06, i * 0.03);
  },
  ping(freq: number, vol = 0.08, delay = 0) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    voices++;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq * Math.max(0.4, G.timeScale);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + 0.002); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.26);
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
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + 0.28);
    releaseVoice(o, 1, 450);
  },
  whoosh(dur = 1.2, freq = 600, vol = 0.4) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime; voices++;
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(freq * 0.5, t); f.frequency.linearRampToValueAtTime(freq * 1.5, t + dur * 0.5); f.frequency.linearRampToValueAtTime(freq * 0.6, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + dur * 0.5); g.gain.linearRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(sfxBus); src.start(t); src.stop(t + dur + 0.1);
    releaseVoice(src, 1, (dur + 0.4) * 1000);
  },
  gun(kind = 'mg') {
    if (!ctx || !audio.enabled || voices > MAXV - 2) return;
    const t = ctx.currentTime; voices++;
    const src = ctx.createBufferSource(); src.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = kind === 'mg' ? 1800 : 700; f.Q.value = 0.8;
    const g = ctx.createGain(); const len = kind === 'mg' ? 0.06 : 0.22;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(kind === 'mg' ? 0.25 : 0.7, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f); f.connect(g); g.connect(sfxBus); src.start(t, Math.random()); src.stop(t + len + 0.06);
    releaseVoice(src, 1, 400);
  },
  zap() {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    const t = ctx.currentTime; voices++;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(1800, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.25);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.25, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g); g.connect(sfxBus); g.connect(verbSend); o.start(t); o.stop(t + 0.36);
    releaseVoice(o, 1, 500);
  },
  beep(freq = 880, dur = 0.08) {
    if (!ctx || !audio.enabled || voices >= MAXV) return;
    voices++;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + dur + 0.06);
    releaseVoice(o, 1, (dur + 0.2) * 1000);
  },
  slow(on: boolean) {
    if (!ctx) return;
    const t = ctx.currentTime;
    comp.threshold.setTargetAtTime(on ? -24 : -14, t, 0.1);
  },
  dispose() {
    if (!ctx) return;
    try { rumbleSrc?.stop(); } catch { /* ignore */ }
    try { massOsc?.stop(); } catch { /* ignore */ }
    try { ctx.close(); } catch { /* ignore */ }
    ctx = null;
    voices = 0;
    wasMajorCollapse = false;
    impactStamps = [];
  },
};
