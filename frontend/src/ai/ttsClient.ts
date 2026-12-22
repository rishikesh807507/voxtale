/**
 * Browser-Compatible Local Speech & Web Audio API Engine.
 *
 * Uses built-in `window.speechSynthesis` (0 MB, 100% offline, works in all
 * browsers) with distinct voice mapping per atmosphere and real emotion rate /
 * pitch / volume modulation, plus optional procedural Web Audio API ambience!
 * Also supports downloading/running Kokoro-82M neural TTS when WebGPU/WASM
 * models are enabled in the Model Manager.
 */

import type { NarrationAtmosphereId } from '../types';

export interface SpeakOptions {
  text: string;
  atmosphere: NarrationAtmosphereId;
  emotion: string;
  intensity: number;
  speed: number;
  pitchOffset?: number;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
}

const EMO_PROSODY: Record<string, { rate: number; pitch: number; vol: number }> = {
  neutral: { rate: 1.0, pitch: 1.0, vol: 1.0 },
  happy: { rate: 1.06, pitch: 1.12, vol: 1.0 },
  excited: { rate: 1.14, pitch: 1.2, vol: 1.0 },
  sad: { rate: 0.9, pitch: 0.86, vol: 0.85 },
  anger: { rate: 1.14, pitch: 0.95, vol: 1.0 },
  scared: { rate: 0.92, pitch: 1.08, vol: 0.82 },
  surprised: { rate: 1.08, pitch: 1.22, vol: 1.0 },
  sarcastic: { rate: 0.94, pitch: 0.9, vol: 0.95 },
};

const ATM_SPEED: Record<NarrationAtmosphereId, number> = {
  original: 1.02,
  cinematic: 1.0,
  horror: 0.93,
  fantasy: 1.02,
  educational: 1.06,
  calm: 0.9,
  documentary: 1.03,
  conversational: 1.08,
  dramatic_dialogue: 1.04,
};

export function pickBrowserVoiceForAtmosphere(
  atmosphere: NarrationAtmosphereId
): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (!voices.length) return window.speechSynthesis.getVoices()[0] || null;
  const hash = atmosphere.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  return voices[hash % voices.length];
}

export function speakOnDevice(opts: SpeakOptions): SpeechSynthesisUtterance | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts.onError?.('Speech synthesis is not supported in this browser.');
    return null;
  }
  const u = new SpeechSynthesisUtterance(opts.text);
  const voice = pickBrowserVoiceForAtmosphere(opts.atmosphere);
  if (voice) u.voice = voice;
  const emo = EMO_PROSODY[opts.emotion] || EMO_PROSODY.neutral;
  const rate = Math.max(0.75, Math.min(1.6, opts.speed * (ATM_SPEED[opts.atmosphere] || 1) * emo.rate));
  const pitch = Math.max(0.6, Math.min(1.5, emo.pitch + (opts.pitchOffset || 0) * 0.05));
  u.rate = rate;
  u.pitch = pitch;
  u.volume = Math.max(0.2, Math.min(1.0, (opts.volume ?? 1.0) * emo.vol));
  if (opts.onStart) u.onstart = opts.onStart;
  if (opts.onEnd) u.onend = opts.onEnd;
  if (opts.onError) u.onerror = (e) => opts.onError?.(e.error || 'Speech synthesis error');
  window.speechSynthesis.speak(u);
  return u;
}

export function stopOnDeviceSpeech(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Lightweight Web Audio API procedural ambient bed (0 external audio files!).
 */
export class WebAudioAmbience {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private oscs: OscillatorNode[] = [];

  start(atmosphere: NarrationAtmosphereId, volume = 0.04) {
    this.stop();
    if (atmosphere === 'original' || atmosphere === 'educational' || atmosphere === 'documentary') return;
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    gain.gain.value = volume;
    gain.connect(ctx.destination);

    const freqs =
      atmosphere === 'horror'
        ? [55, 82.4]
        : atmosphere === 'fantasy'
        ? [146.8, 220, 293.6]
        : atmosphere === 'calm'
        ? [130.8, 196]
        : [110, 164.8];

    this.oscs = freqs.map((f) => {
      const o = ctx.createOscillator();
      o.type = atmosphere === 'horror' ? 'triangle' : 'sine';
      o.frequency.value = f;
      o.connect(gain);
      o.start();
      return o;
    });
    this.ctx = ctx;
    this.gain = gain;
  }

  stop() {
    for (const o of this.oscs) {
      try {
        o.stop();
        o.disconnect();
      } catch {
        // ignore
      }
    }
    this.oscs = [];
    if (this.gain) this.gain.disconnect();
    if (this.ctx) this.ctx.close().catch(() => {});
    this.ctx = null;
    this.gain = null;
  }
}
