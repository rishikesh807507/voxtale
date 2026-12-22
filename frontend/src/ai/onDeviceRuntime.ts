/**
 * On-Demand Browser AI Model Downloader & REAL Live Inference Runtime.
 *
 * Strictly zero automatic downloads on first visit. When the user downloads
 * a model in the Model Manager, generation ACTUALLY loads and runs that
 * model on-device (WebGPU / WASM) — never silently swapping in rules.
 *
 * Memory safety: holds at most ONE active heavy model at a time.
 */

import type { ContentFormatId, DetailLevelId, NarrationAtmosphereId } from '../types';
import type { OnDeviceModel } from './modelCatalog';
import { localStore } from './storage';

export interface DownloadProgress {
  modelId: string;
  progress: number; // 0..100
  statusText: string;
}

// Single-active-model cache (releases GPU/RAM before loading a different heavy engine)
let activeWebLlmId = '';
let activeWebLlmEngine: {
  chat: {
    completions: {
      create: (req: Record<string, unknown>) => Promise<{
        choices?: Array<{ message?: { content?: string } }>;
      }>;
    };
  };
  unload?: () => Promise<void>;
} | null = null;

let activeEmotionId = '';
let activeEmotionPipe:
  | ((text: string, opts?: Record<string, unknown>) => Promise<Array<{ label: string; score: number }>>)
  | null = null;

let activeKokoroId = '';
let activeKokoroEngine: {
  generate: (
    text: string,
    opts: { voice: string; speed?: number }
  ) => Promise<{ toBlob?: () => Blob; audio: Float32Array; sampling_rate: number }>;
} | null = null;

export async function releaseAllOnDeviceModels(): Promise<void> {
  if (activeWebLlmEngine?.unload) {
    await activeWebLlmEngine.unload().catch(() => {});
  }
  activeWebLlmEngine = null;
  activeWebLlmId = '';
  const maybeDispose = activeEmotionPipe as unknown as { dispose?: () => Promise<void> } | null;
  if (maybeDispose?.dispose) {
    await maybeDispose.dispose().catch(() => {});
  }
  activeEmotionPipe = null;
  activeEmotionId = '';
  activeKokoroEngine = null;
  activeKokoroId = '';
}

const KOKORO_THEME_VOICES: Record<NarrationAtmosphereId, string> = {
  original: 'af_heart',
  cinematic: 'am_adam',
  horror: 'bm_george',
  fantasy: 'bf_emma',
  educational: 'am_michael',
  calm: 'af_bella',
  documentary: 'bm_george',
  conversational: 'af_heart',
  dramatic_dialogue: 'am_adam',
};

/** REAL on-device Kokoro-82M neural TTS synthesis returning a playable WAV Blob URL. */
export async function synthesizeWithKokoro(
  modelId: string,
  text: string,
  atmosphere: NarrationAtmosphereId,
  speed = 1.0
): Promise<string | null> {
  if (!modelId || !modelId.startsWith('kokoro')) return null;
  try {
    if (!activeKokoroEngine || activeKokoroId !== modelId) {
      await releaseAllOnDeviceModels();
      const cdn = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';
      const mod = (await import(/* @vite-ignore */ cdn)) as {
        KokoroTTS: {
          from_pretrained: (repo: string, opts?: Record<string, unknown>) => Promise<typeof activeKokoroEngine>;
        };
      };
      const dtype = modelId.includes('fp16') ? 'fp16' : 'q8';
      activeKokoroEngine = await mod.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype,
      });
      activeKokoroId = modelId;
    }
    if (!activeKokoroEngine) return null;
    const voice = KOKORO_THEME_VOICES[atmosphere] || 'af_heart';
    const out = await activeKokoroEngine.generate(text.slice(0, 600), { voice, speed });
    if (out.toBlob) {
      return URL.createObjectURL(out.toBlob());
    }
    return null;
  } catch {
    return null;
  }
}

export async function downloadModelOnDemand(
  model: OnDeviceModel,
  onProgress: (p: DownloadProgress) => void
): Promise<void> {
  if (model.builtIn) {
    onProgress({ modelId: model.id, progress: 100, statusText: 'Built-in — ready' });
    return;
  }

  onProgress({ modelId: model.id, progress: 5, statusText: 'Initializing browser cache…' });
  await releaseAllOnDeviceModels();

  if (model.engine === 'transformers') {
    const cdn = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/+esm';
    onProgress({ modelId: model.id, progress: 12, statusText: 'Loading ONNX Runtime Web…' });
    const mod = (await import(/* @vite-ignore */ cdn)) as {
      pipeline: (task: string, model: string, opts?: Record<string, unknown>) => Promise<unknown>;
    };
    const pipe = await mod.pipeline('text-classification', model.sourceRepo, {
      dtype: 'q8',
      progress_callback: (ev: { status?: string; progress?: number; file?: string }) => {
        if (typeof ev.progress === 'number') {
          onProgress({
            modelId: model.id,
            progress: Math.min(99, Math.max(15, Math.round(ev.progress))),
            statusText: ev.file ? `Downloading ${ev.file}` : ev.status || 'Downloading…',
          });
        }
      },
    });
    const maybeDispose = pipe as { dispose?: () => Promise<void> };
    if (maybeDispose?.dispose) await maybeDispose.dispose();
  } else if (model.engine === 'kokoro') {
    const cdn = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm';
    onProgress({ modelId: model.id, progress: 12, statusText: 'Loading Kokoro ONNX engine…' });
    const mod = (await import(/* @vite-ignore */ cdn)) as {
      KokoroTTS: {
        from_pretrained: (repo: string, opts?: Record<string, unknown>) => Promise<unknown>;
      };
    };
    const dtype = model.quantization.includes('fp16') ? 'fp16' : 'q8';
    await mod.KokoroTTS.from_pretrained(model.sourceRepo, {
      dtype,
      progress_callback: (ev: { status?: string; progress?: number; file?: string }) => {
        if (typeof ev.progress === 'number') {
          onProgress({
            modelId: model.id,
            progress: Math.min(99, Math.max(15, Math.round(ev.progress))),
            statusText: ev.file ? `Downloading ${ev.file}` : ev.status || 'Downloading…',
          });
        }
      },
    });
  } else if (model.engine === 'webllm') {
    const cdn = 'https://esm.run/@mlc-ai/web-llm@0.2.79';
    onProgress({ modelId: model.id, progress: 12, statusText: 'Loading WebLLM WebGPU runtime…' });
    const webllm = (await import(/* @vite-ignore */ cdn)) as {
      CreateMLCEngine: (
        modelId: string,
        opts?: { initProgressCallback?: (r: { progress: number; text: string }) => void }
      ) => Promise<{ unload?: () => Promise<void> }>;
    };
    const engine = await webllm.CreateMLCEngine(model.id, {
      initProgressCallback: (report) => {
        onProgress({
          modelId: model.id,
          progress: Math.min(99, Math.max(15, Math.round((report.progress || 0) * 100))),
          statusText: report.text || 'Caching WebGPU shards…',
        });
      },
    });
    if (engine?.unload) await engine.unload();
  }

  await localStore.saveInstalledModel({
    id: model.id,
    installedAt: new Date().toISOString(),
    sizeBytes: model.sizeBytesApprox,
    cacheName: model.engine,
  });
  onProgress({ modelId: model.id, progress: 100, statusText: 'Cached on device' });
}

/** REAL on-device ONNX emotion classification using cached @huggingface/transformers model. */
export async function runOnDeviceEmotion(
  modelId: string,
  text: string
): Promise<{ emotion: string; intensity: number; engine: string } | null> {
  if (!modelId || modelId === 'lexicon-builtin') return null;
  try {
    if (!activeEmotionPipe || activeEmotionId !== modelId) {
      await releaseAllOnDeviceModels();
      const cdn = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/+esm';
      const mod = (await import(/* @vite-ignore */ cdn)) as {
        pipeline: (task: string, model: string, opts?: Record<string, unknown>) => Promise<unknown>;
      };
      activeEmotionPipe = (await mod.pipeline('text-classification', modelId, {
        dtype: 'q8',
      })) as typeof activeEmotionPipe;
      activeEmotionId = modelId;
    }
    if (!activeEmotionPipe) return null;
    const raw = await activeEmotionPipe(text.slice(0, 512), { top_k: 1 });
    const top = Array.isArray(raw) ? raw[0] : null;
    if (!top?.label) return null;
    const map: Record<string, string> = {
      joy: 'happy',
      happiness: 'happy',
      sadness: 'sad',
      anger: 'anger',
      fear: 'scared',
      surprise: 'surprised',
      disgust: 'sarcastic',
      neutral: 'neutral',
    };
    return {
      emotion: map[top.label.toLowerCase()] || 'neutral',
      intensity: Math.max(0.25, Math.min(0.99, Number((top.score || 0.5).toFixed(2)))),
      engine: `onnx:${modelId}`,
    };
  } catch {
    return null;
  }
}

async function ensureWebLlmEngine(modelId: string) {
  if (activeWebLlmEngine && activeWebLlmId === modelId) return activeWebLlmEngine;
  await releaseAllOnDeviceModels();
  const cdn = 'https://esm.run/@mlc-ai/web-llm@0.2.79';
  const webllm = (await import(/* @vite-ignore */ cdn)) as {
    CreateMLCEngine: (modelId: string) => Promise<typeof activeWebLlmEngine>;
  };
  activeWebLlmEngine = await webllm.CreateMLCEngine(modelId);
  activeWebLlmId = modelId;
  return activeWebLlmEngine;
}

/** REAL on-device WebLLM content rewriting (never returns unchanged original for rewrite formats!). */
export async function runOnDeviceLlmRewrite(
  modelId: string,
  text: string,
  chapterTitle: string,
  contentFormat: ContentFormatId,
  detailLevel: DetailLevelId
): Promise<string | null> {
  if (!modelId || modelId === 'extractive-builtin' || contentFormat === 'complete') return null;
  const formatGuide: Record<string, string> = {
    concise: 'Rewrite concisely, cutting filler while keeping every key idea. Flowing prose for listening, no markdown.',
    summary: 'Write a clear, natural spoken summary of the main ideas and conclusions. No markdown or bullet symbols.',
    simplified: 'Rewrite into very simple, beginner-friendly spoken English. Explain hard terms clearly. No markdown.',
    study: 'Turn this into a spoken study guide with clear concept explanations and a short Section Recap at the end. No markdown.',
    revision: 'Distill essential definitions, facts, and quick takeaways for rapid spoken revision. No markdown.',
  };
  const instruction = formatGuide[contentFormat];
  if (!instruction) return null;
  try {
    const engine = await ensureWebLlmEngine(modelId);
    if (!engine) return null;
    const res = await engine.chat.completions.create({
      messages: [
        { role: 'system', content: 'You are VoxTale, an AI audiobook editor. Write natural spoken narration only.' },
        {
          role: 'user',
          content: `${instruction}\nDetail level: ${detailLevel}.\nChapter: ${chapterTitle}\n\nOriginal:\n${text.slice(0, 4200)}`,
        },
      ],
      temperature: 0.35,
      max_tokens: 700,
    });
    const out = (res.choices?.[0]?.message?.content || '')
      .replace(/<think>[\s\S]*?<\/think>/g, '')
      .replace(/[#*_`]+/g, '')
      .trim()
      .replace(/^(?:sure|okay|ok|certainly|here(?:'s| is| are)|below is)[^.\n]{0,110}:\s*/i, '');
    return out.split(/\s+/).length >= 8 ? out : null;
  } catch {
    return null;
  }
}

/** REAL on-device WebLLM intent, speaker & emotion analysis returning structured narration JSON. */
export async function runOnDeviceLlmIntent(
  modelId: string,
  text: string,
  prevContext: string,
  atmosphere: NarrationAtmosphereId
): Promise<{
  speaker: string;
  emotion: string;
  intensity: number;
  delivery: string;
  speed: string;
  emphasis: string[];
  pause_before: number;
  context_note: string;
} | null> {
  if (!modelId || modelId === 'extractive-builtin') return null;
  try {
    const engine = await ensureWebLlmEngine(modelId);
    if (!engine) return null;
    const res = await engine.chat.completions.create({
      messages: [
        {
          role: 'system',
          content:
            'Return ONLY valid JSON with keys: speaker, emotion (neutral|happy|sad|anger|scared|excited|surprised|sarcastic), intensity (0.1-1.0), delivery (whispered|dramatic|confrontational|suspenseful|informative|calm|conversational|energetic), speed (slow|normal|fast), emphasis (array max 3), pause_before (0.1-0.9), context_note (max 14 words explaining the author intent).',
        },
        {
          role: 'user',
          content: `Atmosphere: ${atmosphere}\nPrevious context: ${prevContext.slice(0, 220)}\nPassage: ${text.slice(0, 500)}`,
        },
      ],
      temperature: 0.15,
      max_tokens: 180,
      response_format: { type: 'json_object' },
    });
    const raw = (res.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.emotion === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function removeCachedModel(modelId: string): Promise<void> {
  await releaseAllOnDeviceModels();
  await localStore.deleteInstalledModel(modelId);
  if (typeof caches !== 'undefined') {
    const keys = await caches.keys();
    for (const key of keys) {
      const cache = await caches.open(key);
      const reqs = await cache.keys();
      for (const req of reqs) {
        if (req.url.toLowerCase().includes(modelId.toLowerCase().split('/')[0])) {
          await cache.delete(req);
        }
      }
    }
  }
}

export async function probeOptionalBackend(timeoutMs = 1200): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch('/api/health', { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('application/json')) return false;
    const data = (await res.json()) as { status?: string; service?: string };
    return data?.status === 'ok' && data?.service === 'VoxTale API';
  } catch {
    return false;
  }
}
