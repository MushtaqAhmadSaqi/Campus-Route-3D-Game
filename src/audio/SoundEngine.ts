import { useGameStore } from '../stores/useGameStore';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (useGameStore.getState().soundMuted) return null;

  try {
    if (!audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  frequency: number,
  durationSec: number,
  options: {
    type?: OscillatorType;
    gain?: number;
    delaySec?: number;
    endFrequency?: number;
  } = {}
) {
  const {
    type = 'triangle',
    gain = 0.08,
    delaySec = 0,
    endFrequency,
  } = options;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);
  if (endFrequency !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFrequency), now + durationSec);
  }
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + 0.015);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playCountdownBeep(isGo: boolean) {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (isGo) {
    playTone(ctx, 880, 0.28, { type: 'triangle', gain: 0.1 });
    playTone(ctx, 1320, 0.34, { type: 'sine', gain: 0.08 });
  } else {
    playTone(ctx, 520, 0.14, { type: 'sine', gain: 0.08 });
  }
}

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

export function playCheckpointChime(index: number) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const f = PENTATONIC[Math.abs(index) % PENTATONIC.length];
  playTone(ctx, f, 0.16, { type: 'triangle', gain: 0.08 });
  playTone(ctx, f * 1.25, 0.24, { type: 'sine', gain: 0.06, delaySec: 0.06 });
}

export function playFanfare() {
  const ctx = getAudioContext();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => {
    playTone(ctx, n, i === notes.length - 1 ? 0.55 : 0.18, {
      type: 'triangle',
      gain: 0.09,
      delaySec: i * 0.11,
    });
  });
}

export function playTagSound() {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 620, 0.18, {
    type: 'square',
    gain: 0.06,
    endFrequency: 930,
  });
}

export function playJoinChime() {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 440, 0.14, { type: 'sine', gain: 0.05 });
  playTone(ctx, 660, 0.2, { type: 'sine', gain: 0.05, delaySec: 0.07 });
}

export function playProximityPing(closeness01: number) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const clamped = Math.max(0, Math.min(1, closeness01));
  const freq = 560 + clamped * 440;
  playTone(ctx, freq, 0.1, {
    type: 'sine',
    gain: 0.025 + clamped * 0.035,
  });
}

export function playCollectChime(count: number) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const base = PENTATONIC[Math.abs(count) % PENTATONIC.length];
  playTone(ctx, base, 0.14, { type: 'triangle', gain: 0.09 });
  playTone(ctx, base * 1.5, 0.22, { type: 'sine', gain: 0.07, delaySec: 0.06 });
  playTone(ctx, base * 2, 0.28, { type: 'sine', gain: 0.05, delaySec: 0.12 });
}
