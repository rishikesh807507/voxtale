/**
 * Honest Browser Hardware & Capability Detection for VoxTale On-Device AI.
 *
 * Browsers intentionally obscure exact GPU VRAM and true free system RAM to
 * protect fingerprinting privacy. Every metric returned here is clearly labeled
 * as browser-reported or estimated — never fabricated.
 */

export type ProfileId = 'lite' | 'balanced' | 'high';

export interface HardwareReport {
  checkedAt: string;
  webgpuSupported: boolean;
  webgpuAdapterInfo: string;
  webgpuShaderF16: boolean;
  webgpuMaxBufferMb: number | null;
  wasmSupported: boolean;
  wasmSimdSupported: boolean;
  indexedDbSupported: boolean;
  cacheApiSupported: boolean;
  webAudioSupported: boolean;
  speechSynthesisSupported: boolean;
  speechSynthesisVoiceCount: number;
  cpuCores: number | null;
  deviceMemoryEstimateGb: number | null; // Browser-capped (often <= 8) or null in Firefox/Safari
  deviceMemoryNote: string;
  storageQuotaMb: number | null;
  storageUsageMb: number | null;
  isMobile: boolean;
  recommendedProfile: ProfileId;
  recommendationReason: string;
  warnings: string[];
}

function detectWasmSimd(): boolean {
  try {
    // Minimal WASM module containing a v128.const SIMD instruction
    const simdBytes = new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0,
      253, 15, 253, 98, 11,
    ]);
    return WebAssembly.validate(simdBytes);
  } catch {
    return false;
  }
}

export async function detectHardware(): Promise<HardwareReport> {
  const warnings: string[] = [];
  const nav = navigator as Navigator & {
    gpu?: {
      requestAdapter: (opts?: { powerPreference?: string }) => Promise<{
        features?: Set<string>;
        limits?: { maxBufferSize?: number };
        info?: { vendor?: string; architecture?: string; description?: string };
      } | null>;
    };
    deviceMemory?: number;
  };

  let webgpuSupported = false;
  let webgpuAdapterInfo = 'Unavailable in this browser';
  let webgpuShaderF16 = false;
  let webgpuMaxBufferMb: number | null = null;

  if (nav.gpu) {
    try {
      const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (adapter) {
        webgpuSupported = true;
        webgpuShaderF16 = Boolean(adapter.features?.has('shader-f16'));
        const maxBuf = adapter.limits?.maxBufferSize;
        if (typeof maxBuf === 'number' && maxBuf > 0) {
          webgpuMaxBufferMb = Math.round(maxBuf / (1024 * 1024));
        }
        const parts = [
          adapter.info?.vendor,
          adapter.info?.architecture,
          adapter.info?.description,
        ].filter(Boolean);
        webgpuAdapterInfo = parts.length
          ? parts.join(' · ')
          : 'WebGPU adapter active (exact GPU model & VRAM hidden by browser)';
      } else {
        warnings.push('WebGPU API exists, but no compatible GPU adapter was returned. Falling back to CPU/WASM.');
      }
    } catch {
      warnings.push('WebGPU initialization failed. Using CPU/WASM fallback.');
    }
  } else {
    warnings.push('WebGPU is not supported in this browser. Local LLM (WebLLM) requires Chrome/Edge with WebGPU; CPU/WASM and rule-based fallbacks remain available.');
  }

  const wasmSupported = typeof WebAssembly === 'object';
  const wasmSimdSupported = wasmSupported && detectWasmSimd();
  const indexedDbSupported = typeof indexedDB !== 'undefined';
  const cacheApiSupported = typeof caches !== 'undefined';
  const webAudioSupported =
    typeof AudioContext !== 'undefined' ||
    typeof (window as Window & { webkitAudioContext?: unknown }).webkitAudioContext !== 'undefined';
  const speechSynthesisSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const speechSynthesisVoiceCount = speechSynthesisSupported
    ? window.speechSynthesis.getVoices().length
    : 0;

  const cpuCores = typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null;
  const deviceMemoryEstimateGb =
    typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const deviceMemoryNote =
    deviceMemoryEstimateGb !== null
      ? `Browser reports ~${deviceMemoryEstimateGb} GB (browsers cap this value at 8 GB and hide exact free RAM).`
      : 'Not exposed by this browser (Safari/Firefox hide device memory).';

  let storageQuotaMb: number | null = null;
  let storageUsageMb: number | null = null;
  if (nav.storage?.estimate) {
    try {
      const est = await nav.storage.estimate();
      if (typeof est.quota === 'number') storageQuotaMb = Math.round(est.quota / (1024 * 1024));
      if (typeof est.usage === 'number') storageUsageMb = Math.round((est.usage / (1024 * 1024)) * 10) / 10;
    } catch {
      // ignore
    }
  }

  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (isMobile) {
    warnings.push('Mobile browser detected: large WebLLM models may exceed tab memory limits. Lite profile is recommended.');
  }

  // Adaptive recommendation using only honest browser-available signals
  let recommendedProfile: ProfileId = 'lite';
  let recommendationReason =
    'CPU/WASM-friendly profile selected for maximum stability without large GPU memory usage.';

  const hasEnoughMemoryHint = deviceMemoryEstimateGb === null || deviceMemoryEstimateGb >= 8;
  const hasModerateMemoryHint = deviceMemoryEstimateGb === null || deviceMemoryEstimateGb >= 4;

  if (!isMobile && webgpuSupported && hasEnoughMemoryHint && (cpuCores === null || cpuCores >= 6)) {
    recommendedProfile = 'high';
    recommendationReason =
      'Desktop browser with WebGPU acceleration detected. Supports quantized local LLM, ONNX emotion detection, and neural browser TTS.';
  } else if (!isMobile && (webgpuSupported || (wasmSimdSupported && hasModerateMemoryHint))) {
    recommendedProfile = 'balanced';
    recommendationReason =
      'Capable device detected. Balanced profile enables quantized ONNX emotion detection and neural TTS with lighter memory footprint.';
  }

  return {
    checkedAt: new Date().toISOString(),
    webgpuSupported,
    webgpuAdapterInfo,
    webgpuShaderF16,
    webgpuMaxBufferMb,
    wasmSupported,
    wasmSimdSupported,
    indexedDbSupported,
    cacheApiSupported,
    webAudioSupported,
    speechSynthesisSupported,
    speechSynthesisVoiceCount,
    cpuCores,
    deviceMemoryEstimateGb,
    deviceMemoryNote,
    storageQuotaMb,
    storageUsageMb,
    isMobile,
    recommendedProfile,
    recommendationReason,
    warnings,
  };
}
