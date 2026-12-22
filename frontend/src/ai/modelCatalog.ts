import type { HardwareReport, ProfileId } from './hardware';

export type ModelCategory = 'llm' | 'emotion' | 'tts';

export interface OnDeviceModel {
  id: string;
  name: string;
  category: ModelCategory;
  engine: 'webllm' | 'transformers' | 'kokoro' | 'browser_speech' | 'rule_based';
  sizeLabel: string;
  sizeBytesApprox: number;
  quantization: string;
  requiresWebGPU: boolean;
  minProfile: ProfileId;
  description: string;
  sourceRepo: string;
  builtIn?: boolean;
}

export interface AdaptiveProfileSpec {
  id: ProfileId;
  label: string;
  tagline: string;
  recommendedLlmId: string;
  recommendedEmotionId: string;
  recommendedTtsId: string;
  maxChapterChunkWords: number;
  workerConcurrency: number;
  notes: string;
}

export const ADAPTIVE_PROFILES: Record<ProfileId, AdaptiveProfileSpec> = {
  lite: {
    id: 'lite',
    label: 'Lite',
    tagline: 'Lowest memory · Works on phones & CPU-only devices',
    recommendedLlmId: 'extractive-builtin',
    recommendedEmotionId: 'lexicon-builtin',
    recommendedTtsId: 'browser-speech',
    maxChapterChunkWords: 1200,
    workerConcurrency: 1,
    notes: '0 MB required downloads. Uses Web Workers, PDF.js, rule-based emotion/context, and built-in browser speech.',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    tagline: 'Best mix of speed, quality & memory',
    recommendedLlmId: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    recommendedEmotionId: 'onnx-community/emotion-english-distilroberta-base-ONNX',
    recommendedTtsId: 'kokoro-82m-q8',
    maxChapterChunkWords: 1500,
    workerConcurrency: 1,
    notes: 'Uses quantized ONNX emotion detection + Kokoro-82M neural TTS (q8) and optional compact WebLLM.',
  },
  high: {
    id: 'high',
    label: 'High Quality',
    tagline: 'Full on-device intelligence (WebGPU desktop)',
    recommendedLlmId: 'Qwen3-1.7B-q4f16_1-MLC',
    recommendedEmotionId: 'onnx-community/emotion-english-distilroberta-base-ONNX',
    recommendedTtsId: 'kokoro-82m-fp16',
    maxChapterChunkWords: 1800,
    workerConcurrency: 1,
    notes: 'Runs quantized Qwen3 1.7B via WebLLM + ONNX DistilRoBERTa + high-precision Kokoro neural TTS on WebGPU.',
  },
};

export const MODEL_CATALOG: OnDeviceModel[] = [
  // Built-in zero-download fallbacks
  {
    id: 'extractive-builtin',
    name: 'VoxTale Extractive & Context Engine',
    category: 'llm',
    engine: 'rule_based',
    sizeLabel: '0 MB (Built-in)',
    sizeBytesApprox: 0,
    quantization: 'Rule-based',
    requiresWebGPU: false,
    minProfile: 'lite',
    description: 'Instant zero-download support for all 6 Content Formats, speaker attribution, and Target Duration scaling.',
    sourceRepo: 'local/builtin',
    builtIn: true,
  },
  {
    id: 'lexicon-builtin',
    name: 'VoxTale Context Emotion Classifier',
    category: 'emotion',
    engine: 'rule_based',
    sizeLabel: '0 MB (Built-in)',
    sizeBytesApprox: 0,
    quantization: 'Lexicon + Inertia',
    requiresWebGPU: false,
    minProfile: 'lite',
    description: 'Fast zero-download scene-aware emotion detection running inside a Web Worker.',
    sourceRepo: 'local/builtin',
    builtIn: true,
  },
  {
    id: 'browser-speech',
    name: 'Device Native Speech Synthesis',
    category: 'tts',
    engine: 'browser_speech',
    sizeLabel: '0 MB (Built-in)',
    sizeBytesApprox: 0,
    quantization: 'OS Native',
    requiresWebGPU: false,
    minProfile: 'lite',
    description: 'Instant offline playback using voices already built into Windows, macOS, Android, or iOS.',
    sourceRepo: 'browser/speechSynthesis',
    builtIn: true,
  },
  // On-demand downloadable Emotion ONNX model (verified public HuggingFace conversion)
  {
    id: 'onnx-community/emotion-english-distilroberta-base-ONNX',
    name: 'DistilRoBERTa Emotion (ONNX)',
    category: 'emotion',
    engine: 'transformers',
    sizeLabel: '~85 MB',
    sizeBytesApprox: 85 * 1024 * 1024,
    quantization: 'q8 ONNX',
    requiresWebGPU: false,
    minProfile: 'balanced',
    description: 'Official ONNX conversion of j-hartmann/emotion-english-distilroberta-base (WebGPU or WASM CPU).',
    sourceRepo: 'onnx-community/emotion-english-distilroberta-base-ONNX',
  },
  // On-demand downloadable Neural TTS models
  {
    id: 'kokoro-82m-q8',
    name: 'Kokoro-82M Neural TTS (q8)',
    category: 'tts',
    engine: 'kokoro',
    sizeLabel: '~86 MB',
    sizeBytesApprox: 86 * 1024 * 1024,
    quantization: 'q8 ONNX',
    requiresWebGPU: false,
    minProfile: 'balanced',
    description: 'Human-sounding open-source neural voice synthesis running locally in your browser (WebGPU or WASM).',
    sourceRepo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
  },
  {
    id: 'kokoro-82m-fp16',
    name: 'Kokoro-82M Neural TTS (fp16)',
    category: 'tts',
    engine: 'kokoro',
    sizeLabel: '~165 MB',
    sizeBytesApprox: 165 * 1024 * 1024,
    quantization: 'fp16 ONNX',
    requiresWebGPU: true,
    minProfile: 'high',
    description: 'Higher-precision neural voice synthesis optimized for desktop WebGPU adapters.',
    sourceRepo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
  },
  // On-demand downloadable WebLLM models
  {
    id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    name: 'Qwen 2.5 0.5B Instruct (WebLLM)',
    category: 'llm',
    engine: 'webllm',
    sizeLabel: '~380 MB',
    sizeBytesApprox: 380 * 1024 * 1024,
    quantization: 'q4f16',
    requiresWebGPU: true,
    minProfile: 'balanced',
    description: 'Lightweight quantized LLM for on-device summaries, simplification, and dialogue context.',
    sourceRepo: 'mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
  },
  {
    id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    name: 'Llama 3.2 1B Instruct (WebLLM)',
    category: 'llm',
    engine: 'webllm',
    sizeLabel: '~710 MB',
    sizeBytesApprox: 710 * 1024 * 1024,
    quantization: 'q4f16',
    requiresWebGPU: true,
    minProfile: 'balanced',
    description: 'Balanced on-device instruction model for study guides, recaps, and nuanced narration cues.',
    sourceRepo: 'mlc-ai/Llama-3.2-1B-Instruct-q4f16_1-MLC',
  },
  {
    id: 'Qwen3-1.7B-q4f16_1-MLC',
    name: 'Qwen 3 1.7B (WebLLM)',
    category: 'llm',
    engine: 'webllm',
    sizeLabel: '~1.1 GB',
    sizeBytesApprox: 1100 * 1024 * 1024,
    quantization: 'q4f16',
    requiresWebGPU: true,
    minProfile: 'high',
    description: 'Highest-quality browser LLM for deep context analysis and all 6 Narration Studio formats.',
    sourceRepo: 'mlc-ai/Qwen3-1.7B-q4f16_1-MLC',
  },
];

export function checkModelCompatibility(
  model: OnDeviceModel,
  hw: HardwareReport | null
): { compatible: boolean; reason: string } {
  if (model.builtIn) {
    return { compatible: true, reason: 'Always available offline (0 MB)' };
  }
  if (!hw) {
    return { compatible: true, reason: 'Checking device capabilities…' };
  }
  if (model.requiresWebGPU && !hw.webgpuSupported) {
    return {
      compatible: false,
      reason: 'Requires WebGPU (use Chrome/Edge desktop, or pick a built-in / WASM model)',
    };
  }
  if (model.engine === 'webllm' && hw.isMobile) {
    return {
      compatible: false,
      reason: 'Not recommended on mobile browsers due to tab memory limits',
    };
  }
  if (!hw.wasmSupported && model.engine !== 'browser_speech') {
    return { compatible: false, reason: 'WebAssembly is required for this model' };
  }
  if (hw.storageQuotaMb !== null) {
    const needMb = model.sizeBytesApprox / (1024 * 1024);
    const freeMb = hw.storageQuotaMb - (hw.storageUsageMb || 0);
    if (freeMb < needMb * 1.2) {
      return {
        compatible: false,
        reason: `Insufficient browser storage (~${Math.round(freeMb)} MB free, needs ~${Math.round(needMb)} MB)`,
      };
    }
  }
  return {
    compatible: true,
    reason: model.requiresWebGPU
      ? 'Compatible via WebGPU acceleration'
      : hw.webgpuSupported
      ? 'Compatible via WebGPU (with WASM CPU fallback)'
      : 'Compatible via CPU / WebAssembly',
  };
}
