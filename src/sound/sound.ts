// Subtle synthesized sound effects (Web Audio; no audio files, works offline).
// Timbres are soft bells / wood taps in a pentatonic register — calm, not arcade-like.
// The AudioContext is created lazily and resumed on the first user gesture (browser autoplay policy).

export type Sfx = 'correct' | 'incorrect' | 'close' | 'select' | 'tap' | 'complete' | 'levelUp' | 'reveal';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let reverbSend: GainNode | null = null;
let enabled = true;
let volume = 0.6;
const lastPlayed = new Map<Sfx, number>();
const MIN_GAP: Partial<Record<Sfx, number>> = { tap: 70, select: 90, reveal: 300 };
let lastAny = 0;

export function configureSound(on: boolean, vol: number) {
  enabled = on;
  volume = vol;
  if (master) master.gain.value = 0.32 * volume;
}

function ensure(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.32 * volume;
    // gentle compressor so overlapping sounds never spike
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    // small synthetic room (feedback delay) for a soft tail
    reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.22;
    const d1 = ctx.createDelay(0.5), fb = ctx.createGain(), lp = ctx.createBiquadFilter();
    d1.delayTime.value = 0.11;
    fb.gain.value = 0.38;
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    reverbSend.connect(d1).connect(lp).connect(fb).connect(d1);
    lp.connect(master);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Call from any user gesture to unlock audio. */
export function unlockAudio() {
  if (enabled) ensure();
}
if (typeof window !== 'undefined') {
  const once = () => {
    unlockAudio();
    if (ctx) {
      window.removeEventListener('pointerdown', once);
      window.removeEventListener('keydown', once);
    }
  };
  window.addEventListener('pointerdown', once);
  window.addEventListener('keydown', once);
}

/** A soft bell: fundamental + inharmonic partial, exponential decay. */
function bell(freq: number, at: number, dur = 1.2, gain = 0.5, bright = 1) {
  const c = ctx!;
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(gain, at + 0.008);
  out.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  out.connect(master!);
  out.connect(reverbSend!);
  const partials: [number, number][] = [
    [1, 1],
    [2.76, 0.28 * bright],
    [5.4, 0.08 * bright],
  ];
  for (const [ratio, amp] of partials) {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = freq * ratio;
    g.gain.setValueAtTime(amp, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur / (ratio > 1 ? ratio * 0.6 : 1));
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + dur + 0.05);
  }
}

/** A muted wooden tap (filtered noise burst + low sine). */
function tap(at: number, freq = 900, gain = 0.25) {
  const c = ctx!;
  const len = Math.floor(c.sampleRate * 0.04);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 3.5;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(master!);
  src.start(at);
}

function soft(freq: number, at: number, dur: number, gain: number, type: OscillatorType = 'triangle', glideTo?: number) {
  const c = ctx!;
  const o = c.createOscillator();
  const g = c.createGain();
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1200;
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(lp).connect(g).connect(master!);
  o.start(at);
  o.stop(at + dur + 0.05);
}

// D major pentatonic-ish register (calm, consonant)
const N = { D5: 587.3, E5: 659.3, Fs5: 740, A5: 880, B5: 987.8, D6: 1174.7, E6: 1318.5, A4: 440, D4: 293.7, B3: 246.9 };

export function play(s: Sfx) {
  const c = ensure();
  if (!c || !master) return;
  const now = performance.now();
  if (now - (lastPlayed.get(s) ?? 0) < (MIN_GAP[s] ?? 160)) return; // no machine-gun repeats
  if (now - lastAny < 30) return;
  lastPlayed.set(s, now);
  lastAny = now;
  const t = c.currentTime + 0.01;
  switch (s) {
    case 'correct':
      bell(N.A5, t, 1.1, 0.42);
      bell(N.D6, t + 0.09, 1.4, 0.36);
      break;
    case 'incorrect':
      soft(N.D4, t, 0.38, 0.32, 'triangle', N.B3);
      tap(t, 300, 0.12);
      break;
    case 'close':
      bell(N.E5, t, 0.7, 0.32, 0.6);
      bell(N.E5 * 1.02, t + 0.12, 0.6, 0.18, 0.4);
      break;
    case 'select':
      bell(N.B5, t, 0.45, 0.16, 0.5);
      break;
    case 'tap':
      tap(t, 1500, 0.1);
      break;
    case 'reveal':
      bell(N.Fs5, t, 0.8, 0.14, 0.5);
      break;
    case 'levelUp':
      [N.D5, N.Fs5, N.A5, N.D6].forEach((f, i) => bell(f, t + i * 0.07, 1.0, 0.22, 0.7));
      break;
    case 'complete':
      [N.D5, N.E5, N.Fs5, N.A5, N.B5, N.D6, N.E6].forEach((f, i) => bell(f, t + i * 0.085, 1.6, 0.2, 0.7));
      break;
  }
}
