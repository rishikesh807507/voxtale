import { CONTENT_FORMAT_OPTIONS, DETAIL_LEVEL_OPTIONS } from './constants';
import type { ContentFormatId, DetailLevelId } from '../types';

export function formatDuration(seconds: number | undefined | null): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}h ${mins}m`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatTotalListening(seconds: number | undefined | null): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  if (s < 60) return `${s}s`;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins} min`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function estimateMinutes(
  wordCount: number,
  formatId: ContentFormatId,
  detailId: DetailLevelId,
  speed = 1.0
): string {
  const fmt = CONTENT_FORMAT_OPTIONS.find((f) => f.id === formatId);
  const det = DETAIL_LEVEL_OPTIONS.find((d) => d.id === detailId);
  const ratio = Math.max(0.18, Math.min(1.0, (fmt?.ratio ?? 1.0) * (det?.multiplier ?? 1.0)));
  const effWords = Math.max(10, wordCount * ratio);
  const secs = (effWords / (155 * Math.max(0.7, speed))) * 60;
  if (secs < 60) return `~${Math.max(1, Math.round(secs))}s`;
  const mins = Math.round(secs / 60);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `~${h}h ${m}m`;
  }
  return `~${mins} min`;
}

export function speakerLabel(speaker: string): string {
  if (!speaker || speaker === 'narrator') return 'Narrator';
  return speaker
    .replace(/^character_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
