/**
 * Dedicated Web Worker for off-main-thread text transformation & emotion analysis.
 * Keeps VoxTale's UI 100% smooth & responsive even when analyzing 440-page PDFs.
 */

import { analyzePassagesOnDevice, transformTextOnDevice } from './textEngine';
import type { ContentFormatId, DetailLevelId, NarrationAtmosphereId } from '../types';

export interface WorkerRequest {
  id: string;
  type: 'analyze_chapter';
  chapterTitle: string;
  rawText: string;
  contentFormat: ContentFormatId;
  detailLevel: DetailLevelId;
  atmosphere: NarrationAtmosphereId;
  ratioOverride?: number | null;
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === 'analyze_chapter') {
    const t0 = performance.now();
    const transformedText = transformTextOnDevice(
      msg.rawText,
      msg.chapterTitle,
      msg.contentFormat,
      msg.detailLevel,
      msg.ratioOverride
    );
    const passages = analyzePassagesOnDevice(transformedText, msg.atmosphere);
    const elapsedMs = Math.round(performance.now() - t0);
    self.postMessage({
      id: msg.id,
      ok: true,
      transformedText,
      passages,
      elapsedMs,
    });
  }
};
