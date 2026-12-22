/**
 * 100% Client-Side PDF Extraction powered by PDF.js (pdfjs-dist).
 *
 * Documents never leave the user's device. Handles 440+ page PDFs cleanly
 * page-by-page with live progress reporting and cancellation support.
 */

import * as pdfjsLib from 'pdfjs-dist';
// Vite resolves the worker asset locally with zero external CDN dependency
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ClientExtractedChapter {
  index: number;
  title: string;
  text: string;
  wordCount: number;
}

export interface ClientExtractedPdf {
  title: string;
  author: string;
  pageCount: number;
  wordCount: number;
  fullText: string;
  chapters: ClientExtractedChapter[];
}

const HEADING_RE =
  /^(chapter|part|book|section|module|unit|act)\s+(\d+|[ivxlcdm]+)\b[:.\-–—\s]*(.*)$/i;
const SPECIAL_HEADING_RE =
  /^(prologue|epilogue|introduction|preface|foreword|conclusion|afterword|summary|appendix)\b[:.\-–—\s]*$/i;

export async function extractPdfInBrowser(
  file: File,
  options?: {
    maxWordsPerChapter?: number;
    onProgress?: (page: number, total: number) => void;
    signal?: AbortSignal;
  }
): Promise<ClientExtractedPdf> {
  const buf = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
  const pdf = await loadingTask.promise;

  const meta = await pdf.getMetadata().catch(() => null);
  const info = (meta?.info || {}) as Record<string, string | undefined>;
  const pageCount = pdf.numPages;

  const lines: string[] = [];
  for (let p = 1; p <= pageCount; p++) {
    if (options?.signal?.aborted) {
      throw new DOMException('PDF extraction cancelled', 'AbortError');
    }
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    let currentLine = '';
    for (const item of tc.items as Array<{ str?: string; hasEOL?: boolean }>) {
      if (item.str) currentLine += item.str;
      if (item.hasEOL) {
        const trimmed = currentLine.trim();
        if (trimmed && !/^\d{1,4}$/.test(trimmed)) lines.push(trimmed);
        currentLine = '';
      } else if (item.str && !item.str.endsWith(' ')) {
        currentLine += ' ';
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    lines.push(''); // page break
    options?.onProgress?.(p, pageCount);
  }

  const maxWords = options?.maxWordsPerChapter || 1600;
  const chapters: ClientExtractedChapter[] = [];
  let curTitle = '';
  let curBuf: string[] = [];
  let curWords = 0;

  const flushChapter = (titleFallback: string) => {
    const text = curBuf.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const wc = text ? text.split(/\s+/).length : 0;
    if (wc < 10) return;
    chapters.push({
      index: chapters.length,
      title: (curTitle || titleFallback).slice(0, 120),
      text,
      wordCount: wc,
    });
    curBuf = [];
    curWords = 0;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      curBuf.push('');
      continue;
    }
    const isHeading =
      line.length <= 95 && (HEADING_RE.test(line) || SPECIAL_HEADING_RE.test(line));
    if (isHeading && curWords >= 40) {
      flushChapter(`Chapter ${chapters.length + 1}`);
      curTitle = line;
      continue;
    }
    if (isHeading && !curTitle) {
      curTitle = line;
      continue;
    }
    curBuf.push(line);
    curWords += line.split(/\s+/).length;
    if (curWords >= maxWords) {
      const partLabel = curTitle ? `${curTitle} — Part` : `Section`;
      flushChapter(`${partLabel} ${chapters.length + 1}`);
      curTitle = '';
    }
  }
  flushChapter(`Chapter ${chapters.length + 1}`);

  const fullText = chapters.map((c) => c.text).join('\n\n');
  const wordCount = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  const title =
    info.Title?.trim() ||
    file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim() ||
    'Untitled Document';
  const author = info.Author?.trim() || '';

  if (wordCount === 0) {
    throw new Error(
      'No selectable text found in this PDF. Scanned image-only PDFs require OCR (available via optional desktop runtime).'
    );
  }

  return { title, author, pageCount, wordCount, fullText, chapters };
}
