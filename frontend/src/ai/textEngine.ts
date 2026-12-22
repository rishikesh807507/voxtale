/**
 * On-Device Context, Emotion & Narration Studio Text Engine.
 *
 * Implements all 6 Content Formats (Complete, Concise, Summary, Simplified,
 * Study, Revision) + Target Duration scaling covering 100% of every chapter.
 * Runs cleanly inside a Web Worker or main thread with zero server calls.
 */

import type { ContentFormatId, DetailLevelId, NarrationAtmosphereId } from '../types';

export interface AnalyzedClientPassage {
  index: number;
  speaker: string;
  is_dialogue: boolean;
  text: string;
  emotion: string;
  intensity: number;
  delivery: string;
  speed: string;
  pitch_shift: number;
  pause_before: number;
  emphasis: string[];
  context_note: string;
  emotion_engine: string;
}

const SIMPLE_MAP: Record<string, string> = {
  utilize: 'use',
  subsequently: 'then',
  consequently: 'so',
  nevertheless: 'still',
  furthermore: 'also',
  moreover: 'also',
  approximately: 'about',
  demonstrate: 'show',
  commence: 'begin',
  terminate: 'end',
  facilitate: 'help',
  comprehend: 'understand',
  methodology: 'method',
  paradigm: 'model',
  fundamental: 'basic',
  characteristics: 'traits',
  numerous: 'many',
  sufficient: 'enough',
};

const EMO_WORDS: Record<string, string[]> = {
  anger: ['furious', 'rage', 'angry', 'hate', 'betrayed', 'shouted', 'slammed', 'liar', 'snapped', 'stop it'],
  scared: ['afraid', 'terrified', 'horror', 'trembling', 'shadow', 'darkness', 'whispered', 'creaked', 'footsteps', 'silence', 'dread'],
  sad: ['tears', 'cried', 'sorrow', 'grief', 'lonely', 'empty', 'goodbye', 'lost', 'regret', 'sighed'],
  happy: ['smiled', 'laughed', 'warm', 'joy', 'happy', 'delighted', 'wonderful', 'peaceful', 'glad'],
  excited: ['excited', 'amazing', 'thrilled', 'victory', 'cheered', 'adventure', 'brilliant', 'extraordinary'],
  surprised: ['suddenly', 'gasped', 'shocked', 'impossible', 'astonished', 'vanished', 'stared', 'frozen'],
  sarcastic: ['obviously', 'mocked', 'scoffed', 'smirked', 'typical', 'yeah right'],
};

const FORMAT_BASE_RATIO: Record<ContentFormatId, number> = {
  complete: 1.0,
  concise: 0.62,
  summary: 0.3,
  simplified: 0.92,
  study: 0.85,
  revision: 0.42,
};

const DETAIL_MULT: Record<DetailLevelId, number> = {
  very_short: 0.55,
  short: 0.78,
  balanced: 1.0,
  detailed: 1.22,
  very_detailed: 1.45,
};

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3);
}

function selectKeySentences(text: string, ratio: number): string[] {
  const sents = splitSentences(text);
  if (sents.length <= 2) return sents;
  const freq = new Map<string, number>();
  for (const s of sents) {
    for (const w of s.toLowerCase().match(/[a-z]{4,}/g) || []) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  const keepN = Math.max(1, Math.min(sents.length, Math.round(sents.length * Math.max(0.08, Math.min(1, ratio)))));
  const scored = sents.map((s, idx) => {
    const words = s.toLowerCase().match(/[a-z]{4,}/g) || [];
    let score = words.reduce((a, w) => a + (freq.get(w) || 0), 0) / Math.max(1, Math.sqrt(words.length));
    if (idx === 0 || idx === sents.length - 1) score += 2.0;
    if (/\b(defined as|means|important|key|therefore|summary|because|result)\b/i.test(s)) score += 2.5;
    return { idx, score, s };
  });
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, keepN)
    .sort((a, b) => a.idx - b.idx)
    .map((x) => x.s);
}

export function transformTextOnDevice(
  text: string,
  chapterTitle: string,
  contentFormat: ContentFormatId,
  detailLevel: DetailLevelId,
  ratioOverride?: number | null
): string {
  if (contentFormat === 'complete') return text.trim();
  const ratio =
    typeof ratioOverride === 'number'
      ? Math.max(0.06, Math.min(1, ratioOverride))
      : Math.max(0.18, Math.min(1, FORMAT_BASE_RATIO[contentFormat] * DETAIL_MULT[detailLevel]));

  if (contentFormat === 'concise') {
    return selectKeySentences(text, ratio).join('\n\n');
  }
  if (contentFormat === 'summary') {
    return `Summary of ${chapterTitle}.\n\n${selectKeySentences(text, ratio).join(' ')}`;
  }
  if (contentFormat === 'simplified') {
    let out = text;
    for (const [k, v] of Object.entries(SIMPLE_MAP)) {
      out = out.replace(new RegExp(`\\b${k}\\b`, 'gi'), v);
    }
    const sents = ratio < 0.85 ? selectKeySentences(out, ratio) : splitSentences(out);
    return `In simple terms:\n\n${sents.join(' ')}`;
  }
  if (contentFormat === 'study') {
    const picked = selectKeySentences(text, ratio);
    const recap = picked[picked.length - 1] || '';
    return `Study Guide: ${chapterTitle}.\n\n${picked.join('\n\n')}${recap ? `\n\nSection Recap: ${recap}` : ''}`;
  }
  if (contentFormat === 'revision') {
    const picked = selectKeySentences(text, ratio);
    return `Rapid Revision for ${chapterTitle}.\n\n${picked.map((s, i) => `Key point ${i + 1}: ${s}`).join('\n\n')}`;
  }
  return text.trim();
}

export function analyzePassagesOnDevice(
  text: string,
  atmosphere: NarrationAtmosphereId,
  emotionEngineLabel = 'on_device_rule_engine'
): AnalyzedClientPassage[] {
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 1);
  let prevEmo = 'neutral';
  const out: AnalyzedClientPassage[] = [];

  for (const para of paras) {
    const lower = para.toLowerCase();
    let bestEmo = 'neutral';
    let bestScore = 0.7;
    for (const [emo, words] of Object.entries(EMO_WORDS)) {
      let score = 0;
      for (const w of words) {
        if (lower.includes(w)) score += 1.2;
      }
      if (emo === prevEmo && score > 0) score += 0.25;
      if (score > bestScore) {
        bestScore = score;
        bestEmo = emo;
      }
    }
    if (para.includes('!') && bestEmo === 'neutral') {
      bestEmo = 'excited';
      bestScore = 1.1;
    }

    const isDialogue = /["“][^"”]{2,}["”]/.test(para);
    let delivery = atmosphere === 'educational' || atmosphere === 'documentary' ? 'informative' : 'conversational';
    if (lower.includes('whisper')) delivery = 'whispered';
    else if (bestEmo === 'anger') delivery = 'confrontational';
    else if (bestEmo === 'scared') delivery = 'suspenseful';
    else if (atmosphere === 'cinematic') delivery = 'dramatic';
    else if (atmosphere === 'calm') delivery = 'calm';

    prevEmo = bestEmo;
    out.push({
      index: out.length,
      speaker: isDialogue ? 'character_1' : 'narrator',
      is_dialogue: isDialogue,
      text: para,
      emotion: bestEmo,
      intensity: Math.min(0.95, Math.max(0.35, Number((0.4 + bestScore / 3.2).toFixed(2)))),
      delivery,
      speed: bestEmo === 'anger' || bestEmo === 'excited' ? 'fast' : bestEmo === 'sad' ? 'slow' : 'normal',
      pitch_shift: bestEmo === 'scared' || bestEmo === 'sad' ? -1 : bestEmo === 'excited' ? 1 : 0,
      pause_before: isDialogue ? 0.22 : 0.16,
      emphasis: [],
      context_note: `Analyzed on-device (${atmosphere})`,
      emotion_engine: emotionEngineLabel,
    });
  }
  return out;
}
