/**
 * On-Demand Browser AI Model Downloader & Runtime Status Helper.
 *
 * Strictly zero automatic downloads on first visit. Downloads are triggered
 * only by explicit user action inside the Model Manager and cached in the
 * browser's Cache API / IndexedDB.
 */

import type { OnDeviceModel } from './modelCatalog';
import { localStore } from './storage';

export interface DownloadProgress {
  modelId: string;
  progress: number; // 0..100
  statusText: string;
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

  // Dynamic ESM imports keep initial GitHub Pages bundle tiny and free of unused ML libs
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
    // Release instance immediately after caching weights to avoid keeping multiple models in RAM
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
    // Release GPU buffers after caching so we never hold multiple large models at once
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

export async function removeCachedModel(modelId: string): Promise<void> {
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
    // CRITICAL: SPA hosts (Cloudflare Pages / Netlify) serve index.html with 200 OK for unknown paths.
    // Only treat the backend as online when it actually returns VoxTale's JSON health payload.
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('application/json')) return false;
    const data = (await res.json()) as { status?: string; service?: string };
    return data?.status === 'ok' && data?.service === 'VoxTale API';
  } catch {
    return false;
  }
}
