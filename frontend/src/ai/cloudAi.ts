/**
 * VoxTale Free Cloudflare Workers AI Client (Zero Downloads for Users).
 *
 * Calls our serverless Worker at https://api.voxtale-ai.workers.dev backed by
 * Cloudflare Workers AI free tier (10,000 Neurons/day, resets 00:00 UTC):
 *   - /rewrite -> @cf/meta/llama-3.2-3b-instruct (fallback: 1b)
 *   - /analyze -> @cf/meta/llama-3.2-3b-instruct (real author intent & emotion JSON)
 *   - /tts     -> @cf/myshell-ai/melotts (18.63 neurons/audio min — ~9 hrs/day FREE)
 */

import type { ContentFormatId, DetailLevelId, NarrationAtmosphereId } from '../types';

export const WORKERS_AI_BASE = 'https://api.voxtale-ai.workers.dev';

let cachedCloudAvailable: boolean | null = null;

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
      return { text: data.text.trim(), engine: data.engine || 'cf-ai:llama-3.2-3b' };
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
    if (data && typeof data.emotion === 'string') {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function synthesizeWithWorkersAiMelo(
  text: string,
  atmosphere = 'original'
): Promise<string | null> {
  try {
    const res = await fetch(`${WORKERS_AI_BASE}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: text.slice(0, 880),
        atmosphere,
      }),
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size < 200) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
