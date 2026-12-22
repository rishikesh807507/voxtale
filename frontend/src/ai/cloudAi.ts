/**
 * VoxTale Free Cloudflare Workers AI Client (Zero Downloads for Users).
 *
 * Calls https://api.voxtale-ai.workers.dev backed by Cloudflare Workers AI:
 *   - /rewrite -> @cf/meta/llama-3.1-8b-instruct-fp8-fast (fallback: glm-4.7-flash)
 *   - /analyze -> @cf/meta/llama-3.1-8b-instruct-fp8-fast (intent & emotion JSON)
 *   - /tts     -> @cf/deepgram/aura-1 (real MP3 audio, distinct voice per theme)
 */

import type { ContentFormatId, DetailLevelId, NarrationAtmosphereId } from '../types';

export const WORKERS_AI_BASE = 'https://api.voxtale-ai.workers.dev';

let cachedCloudAvailable: boolean | null = null;
let ttsQuotaExhaustedUntil = 0;

export async function isWorkersAiOnline(force = false): Promise<boolean> {
  if (cachedCloudAvailable !== null && !force) return cachedCloudAvailable;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`${WORKERS_AI_BASE}/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) {
      cachedCloudAvailable = false;
      return false;
    }
    const data = (await res.json()) as { status?: string; service?: string };
    cachedCloudAvailable = data?.status === 'ok' && data?.service === 'VoxTale Workers AI';
    return cachedCloudAvailable;
  } catch {
    cachedCloudAvailable = false;
    return false;
  }
}

export async function rewriteWithWorkersAi(
  text: string,
  chapterTitle: string,
  contentFormat: ContentFormatId,
  detailLevel: DetailLevelId,
  language = 'English'
): Promise<{ text: string; engine: string } | null> {
  if (contentFormat === 'complete') return { text, engine: 'original_preserved' };
  try {
    const res = await fetch(`${WORKERS_AI_BASE}/rewrite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text.slice(0, 6200),
        chapter_title: chapterTitle,
        content_format: contentFormat,
        detail_level: detailLevel,
        language,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { text?: string; engine?: string };
    if (data?.text && data.text.trim().length > 10) {
      return { text: data.text.trim(), engine: data.engine || 'cf-ai:llama-3.1-8b-instruct-fp8-fast' };
    }
    return null;
  } catch {
    return null;
  }
}

export async function analyzeWithWorkersAi(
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
  engine: string;
} | null> {
  try {
    const res = await fetch(`${WORKERS_AI_BASE}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text.slice(0, 1700),
        prev_context: prevContext.slice(0, 280),
        atmosphere,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data && typeof data.emotion === 'string') return data;
    return null;
  } catch {
    return null;
  }
}

export async function synthesizeWorkersAiBlob(
  text: string,
  atmosphere = 'original'
): Promise<Blob | null> {
  if (Date.now() < ttsQuotaExhaustedUntil) return null;
  try {
    const res = await fetch(`${WORKERS_AI_BASE}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text.slice(0, 880),
        atmosphere,
      }),
    });
    if (res.status === 429) {
      // Avoid stalling every passage for 10 min once daily free quota is exhausted
      ttsQuotaExhaustedUntil = Date.now() + 10 * 60 * 1000;
      return null;
    }
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size < 200) return null;
    return blob;
  } catch {
    return null;
  }
}

export async function synthesizeWithWorkersAiMelo(
  text: string,
  atmosphere = 'original'
): Promise<string | null> {
  const blob = await synthesizeWorkersAiBlob(text, atmosphere);
  return blob ? URL.createObjectURL(blob) : null;
}

/**
 * Split long passage text into crisp <= 820 char chunks so Deepgram Aura-1
 * never truncates a single word of a chapter when building a real MP3 file.
 */
export function chunkForTts(text: string, maxChars = 820): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const sents = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
  const out: string[] = [];
  let buf = '';
  for (const s of sents) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if (buf && buf.length + 1 + trimmed.length > maxChars) {
      out.push(buf);
      buf = trimmed.slice(0, maxChars);
    } else {
      buf = buf ? `${buf} ${trimmed}` : trimmed;
    }
  }
  if (buf) out.push(buf);
  return out;
}

/**
 * Generate a REAL downloadable MP3 Blob for a list of passages using parallel
 * Workers AI Deepgram Aura-1 calls (4 concurrent streams — fast & reliable!).
 */
export async function generateMp3BlobCloud(
  passageTexts: string[],
  atmosphere: string,
  onProgress?: (done: number, total: number) => void
): Promise<Blob | null> {
  const chunks: string[] = [];
  for (const p of passageTexts) {
    chunks.push(...chunkForTts(p, 820));
  }
  if (!chunks.length) return null;

  const blobs: Array<Blob | null> = new Array(chunks.length).fill(null);
  let nextIdx = 0;
  let done = 0;
  const concurrency = Math.min(4, chunks.length);

  const worker = async () => {
    while (nextIdx < chunks.length) {
      const idx = nextIdx++;
      const b = await synthesizeWorkersAiBlob(chunks[idx], atmosphere);
      blobs[idx] = b;
      done++;
      onProgress?.(done, chunks.length);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const valid = blobs.filter((b): b is Blob => b !== null && b.size > 200);
  if (!valid.length) return null;
  return new Blob(valid, { type: 'audio/mpeg' });
}
