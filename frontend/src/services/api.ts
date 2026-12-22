import type {
  Book,
  Bookmark,
  Chapter,
  CharacterItem,
  DashboardStats,
  DemoData,
  GenerationConfig,
  HistoryItem,
  JobStatus,
  NarratorProfile,
  Passage,
  SystemCapabilities,
} from '../types';

const BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) detail = String(data.detail);
    } catch {
      // ignore JSON parse error
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string }>('/health'),
  capabilities: () => request<SystemCapabilities>('/system/capabilities'),
  stats: () => request<DashboardStats>('/stats'),
  demoSamples: () => request<DemoData>('/demo/samples'),

  listBooks: (params?: { search?: string; status?: string; content_format?: string; atmosphere?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status && params.status !== 'all') qs.set('status', params.status);
    if (params?.content_format && params.content_format !== 'all') qs.set('content_format', params.content_format);
    if (params?.atmosphere && params.atmosphere !== 'all') qs.set('atmosphere', params.atmosphere);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ books: Book[] }>(`/books${suffix}`);
  },

  uploadPdf: (file: File, onProgress?: (pct: number) => void) =>
    new Promise<{
      book: Book;
      warnings: string[];
      ocr_used: boolean;
      ocr_available: boolean;
      preview_excerpt: string;
    }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${BASE}/books/upload`);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && onProgress) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch {
            reject(new Error('Invalid server response.'));
          }
        } else {
          try {
            const err = JSON.parse(xhr.responseText);
            reject(new Error(err?.detail || `Upload failed (${xhr.status})`));
          } catch {
            reject(new Error(`Upload failed (${xhr.status})`));
          }
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading PDF.'));
      const form = new FormData();
      form.append('file', file);
      xhr.send(form);
    }),

  getBook: (id: string) => request<Book>(`/books/${id}`),
  updateBook: (id: string, body: { title?: string; author?: string }) =>
    request<Book>(`/books/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteBook: (id: string) => request<{ deleted: boolean }>(`/books/${id}`, { method: 'DELETE' }),

  previewAudio: (bookId: string, config: GenerationConfig) =>
    request<{
      audio_url: string;
      duration: number;
      preview_text: string;
      transform_engine: string;
      emotion_engine: string;
      tts_engine: string;
      detected_emotions: string[];
    }>(`/books/${bookId}/preview-audio`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    }),

  startGeneration: (bookId: string, config: GenerationConfig) =>
    request<{ job_id: string; book_id: string; status: string }>(`/books/${bookId}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    }),

  cancelGeneration: (bookId: string) =>
    request<{ cancelled: boolean }>(`/books/${bookId}/cancel`, { method: 'POST' }),

  latestJob: (bookId: string) => request<{ job: JobStatus | null }>(`/books/${bookId}/jobs/latest`),

  chapterPassages: (bookId: string, chapterId: string) =>
    request<{ chapter: Chapter; passages: Passage[] }>(`/books/${bookId}/chapters/${chapterId}/passages`),

  regenChapter: (bookId: string, chapterId: string) =>
    request<{ chapter_id: string; duration: number; total_duration: number; engine: string }>(
      `/books/${bookId}/chapters/${chapterId}/regenerate`,
      { method: 'POST' }
    ),

  updatePassage: (bookId: string, passageId: string, body: Partial<Passage>) =>
    request<Passage>(`/books/${bookId}/passages/${passageId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  regenPassage: (bookId: string, passageId: string) =>
    request<{ chapter_id: string; duration: number; total_duration: number }>(
      `/books/${bookId}/passages/${passageId}/regenerate`,
      { method: 'POST' }
    ),

  updateCharacter: (bookId: string, charId: string, body: Partial<CharacterItem>) =>
    request<CharacterItem>(`/books/${bookId}/characters/${charId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  listBookmarks: (bookId: string) => request<{ bookmarks: Bookmark[] }>(`/books/${bookId}/bookmarks`),
  createBookmark: (bookId: string, body: { chapter_id: string; position_seconds: number; label: string }) =>
    request<Bookmark>(`/books/${bookId}/bookmarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteBookmark: (bookId: string, bmId: string) =>
    request<{ deleted: boolean }>(`/books/${bookId}/bookmarks/${bmId}`, { method: 'DELETE' }),

  listHistory: () => request<{ history: HistoryItem[] }>('/history'),
  recordHistory: (body: {
    book_id: string;
    chapter_id: string;
    position_seconds: number;
    duration_seconds: number;
    completed?: boolean;
  }) =>
    request<{ id: string; saved: boolean }>('/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),

  listProfiles: () => request<{ profiles: NarratorProfile[] }>('/profiles'),
  createProfile: (body: { name: string; description: string; config: GenerationConfig }) =>
    request<NarratorProfile>('/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteProfile: (id: string) => request<{ deleted: boolean }>(`/profiles/${id}`, { method: 'DELETE' }),

  getSettings: () => request<{ settings: Record<string, unknown> }>('/settings'),
  updateSettings: (values: Record<string, unknown>) =>
    request<{ settings: Record<string, unknown> }>('/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values }),
    }),
};
