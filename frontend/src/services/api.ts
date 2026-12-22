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
import { localStore } from '../ai/storage';
import { probeOptionalBackend } from '../ai/onDeviceRuntime';

const BASE = '/api';
let backendAvailableCache: boolean | null = null;

export async function isBackendOnline(force = false): Promise<boolean> {
  if (backendAvailableCache !== null && !force) return backendAvailableCache;
  backendAvailableCache = await probeOptionalBackend(900);
  return backendAvailableCache;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  const ctype = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    if (ctype.includes('application/json')) {
      try {
        const data = await res.json();
        if (data?.detail) detail = String(data.detail);
      } catch {
        // ignore JSON parse error
      }
    }
    throw new Error(detail);
  }
  if (!ctype.includes('application/json')) {
    throw new Error('Optional local backend is not connected (running in Standalone Browser Mode).');
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<{ status: string }>('/health'),
  capabilities: async (): Promise<SystemCapabilities> => {
    if (await isBackendOnline()) return request<SystemCapabilities>('/system/capabilities');
    throw new Error('Standalone Browser Mode — view on-device status in Model Manager.');
  },
  demoSamples: async (): Promise<DemoData> => {
    if (await isBackendOnline()) return request<DemoData>('/demo/samples');
    throw new Error('Standalone Browser Mode — using Web Speech demo.');
  },

  stats: async (): Promise<DashboardStats> => {
    if (await isBackendOnline()) {
      return request<DashboardStats>('/stats');
    }
    const books = await localStore.listBooks();
    return {
      total_books: books.length,
      ready_books: books.filter((b) => b.status === 'ready').length,
      processing_books: books.filter((b) => b.status === 'processing').length,
      total_duration_seconds: books.reduce((s, b) => s + (b.total_duration || 0), 0),
      total_chapters: books.reduce((s, b) => s + (b.chapter_count || 0), 0),
      total_words: books.reduce((s, b) => s + (b.word_count || 0), 0),
      active_jobs: [],
      recent_books: books.slice(0, 4),
    };
  },

  listBooks: async (params?: { search?: string; status?: string; content_format?: string; atmosphere?: string }) => {
    if (await isBackendOnline()) {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.status && params.status !== 'all') qs.set('status', params.status);
      if (params?.content_format && params.content_format !== 'all') qs.set('content_format', params.content_format);
      if (params?.atmosphere && params.atmosphere !== 'all') qs.set('atmosphere', params.atmosphere);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<{ books: Book[] }>(`/books${suffix}`);
    }
    let books = await localStore.listBooks();
    if (params?.search) {
      const q = params.search.toLowerCase();
      books = books.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.filename.toLowerCase().includes(q)
      );
    }
    if (params?.status && params.status !== 'all') books = books.filter((b) => b.status === params.status);
    if (params?.content_format && params.content_format !== 'all')
      books = books.filter((b) => b.content_format === params.content_format);
    return { books };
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
        if (ev.lengthComputable && onProgress) onProgress(Math.round((ev.loaded / ev.total) * 100));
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

  getBook: async (id: string): Promise<Book> => {
    if (await isBackendOnline()) return request<Book>(`/books/${id}`);
    const b = await localStore.getBook(id);
    if (!b) throw new Error('Audiobook not found in local browser storage.');
    const chapters = await localStore.listChapters(id);
    return { ...b, chapters, chapter_count: chapters.length };
  },

  updateBook: async (id: string, body: { title?: string; author?: string }): Promise<Book> => {
    if (await isBackendOnline()) {
      return request<Book>(`/books/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    const existing = await localStore.getBook(id);
    if (!existing) throw new Error('Book not found.');
    const updated = { ...existing, ...body, updated_at: new Date().toISOString() };
    await localStore.saveBook(updated);
    return updated;
  },

  deleteBook: async (id: string): Promise<{ deleted: boolean }> => {
    if (await isBackendOnline()) return request<{ deleted: boolean }>(`/books/${id}`, { method: 'DELETE' });
    await localStore.deleteBook(id);
    return { deleted: true };
  },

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

  chapterPassages: async (bookId: string, chapterId: string) => {
    if (await isBackendOnline()) {
      return request<{ chapter: Chapter; passages: Passage[] }>(
        `/books/${bookId}/chapters/${chapterId}/passages`
      );
    }
    const chapters = await localStore.listChapters(bookId);
    const ch = chapters.find((c) => c.id === chapterId);
    if (!ch) throw new Error('Chapter not found.');
    const passages = await localStore.listPassages(chapterId);
    return { chapter: ch, passages };
  },

  regenChapter: (bookId: string, chapterId: string) =>
    request<{ chapter_id: string; duration: number; total_duration: number; engine: string }>(
      `/books/${bookId}/chapters/${chapterId}/regenerate`,
      { method: 'POST' }
    ),

  updatePassage: async (bookId: string, passageId: string, body: Partial<Passage>) => {
    if (await isBackendOnline()) {
      return request<Passage>(`/books/${bookId}/passages/${passageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    const chapters = await localStore.listChapters(bookId);
    for (const c of chapters) {
      const ps = await localStore.listPassages(c.id);
      const found = ps.find((x) => x.id === passageId);
      if (found) {
        const up = { ...found, ...body };
        await localStore.savePassage(up);
        return up;
      }
    }
    throw new Error('Passage not found.');
  },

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

  listBookmarks: async (bookId: string) => {
    if (await isBackendOnline()) return request<{ bookmarks: Bookmark[] }>(`/books/${bookId}/bookmarks`);
    return { bookmarks: await localStore.listBookmarks(bookId) };
  },
  createBookmark: async (bookId: string, body: { chapter_id: string; position_seconds: number; label: string }) => {
    if (await isBackendOnline()) {
      return request<Bookmark>(`/books/${bookId}/bookmarks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    const bm: Bookmark = {
      id: `bm_${Date.now()}`,
      book_id: bookId,
      chapter_id: body.chapter_id,
      chapter_title: body.chapter_id,
      position_seconds: body.position_seconds,
      label: body.label,
      created_at: new Date().toISOString(),
    };
    await localStore.saveBookmark(bm);
    return bm;
  },
  deleteBookmark: async (bookId: string, bmId: string) => {
    if (await isBackendOnline()) {
      return request<{ deleted: boolean }>(`/books/${bookId}/bookmarks/${bmId}`, { method: 'DELETE' });
    }
    await localStore.deleteBookmark(bmId);
    return { deleted: true };
  },

  listHistory: async () => {
    if (await isBackendOnline()) return request<{ history: HistoryItem[] }>('/history');
    return { history: await localStore.listHistory() };
  },
  recordHistory: async (body: {
    book_id: string;
    chapter_id: string;
    position_seconds: number;
    duration_seconds: number;
    completed?: boolean;
  }) => {
    if (await isBackendOnline()) {
      return request<{ id: string; saved: boolean }>('/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    return { id: 'local', saved: true };
  },

  listProfiles: async () => {
    if (await isBackendOnline()) return request<{ profiles: NarratorProfile[] }>('/profiles');
    return { profiles: await localStore.listProfiles() };
  },
  createProfile: async (body: { name: string; description: string; config: GenerationConfig }) => {
    if (await isBackendOnline()) {
      return request<NarratorProfile>('/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    const p: NarratorProfile = {
      id: `prof_${Date.now()}`,
      name: body.name,
      description: body.description,
      config: body.config,
      created_at: new Date().toISOString(),
    };
    await localStore.saveProfile(p);
    return p;
  },
  deleteProfile: async (id: string) => {
    if (await isBackendOnline()) return request<{ deleted: boolean }>(`/profiles/${id}`, { method: 'DELETE' });
    await localStore.deleteProfile(id);
    return { deleted: true };
  },

  getSettings: async () => {
    if (await isBackendOnline()) return request<{ settings: Record<string, unknown> }>('/settings');
    return { settings: await localStore.getSetting<Record<string, unknown>>('settings', {}) };
  },
  updateSettings: async (values: Record<string, unknown>) => {
    if (await isBackendOnline()) {
      return request<{ settings: Record<string, unknown> }>('/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values }),
      });
    }
    await localStore.setSetting('settings', values);
    return { settings: values };
  },
};
