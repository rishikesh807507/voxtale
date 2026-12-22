/**
 * On-Device IndexedDB storage for VoxTale Client-Side Mode.
 *
 * Keeps PDF text, chapters, passages, bookmarks, listening history, narrator
 * profiles, installed model metadata, and preferences 100% inside the user's browser.
 */

import type {
  Book,
  Bookmark,
  Chapter,
  HistoryItem,
  NarratorProfile,
  Passage,
} from '../types';

const DB_NAME = 'voxtale_on_device_v1';
const DB_VERSION = 1;

export interface InstalledModelRecord {
  id: string;
  installedAt: string;
  sizeBytes: number;
  cacheName: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('chapters')) db.createObjectStore('chapters', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('passages')) db.createObjectStore('passages', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('bookmarks')) db.createObjectStore('bookmarks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('history')) db.createObjectStore('history', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('models')) db.createObjectStore('models', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function txGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function txGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function txPut<T>(storeName: string, val: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(val);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function txDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export const localStore = {
  // Books
  listBooks: async () => {
    const books = await txGetAll<Book>('books');
    return books.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },
  getBook: (id: string) => txGet<Book>('books', id),
  saveBook: (book: Book) => txPut('books', book),
  deleteBook: async (id: string) => {
    await txDelete('books', id);
    const chapters = await txGetAll<Chapter>('chapters');
    for (const c of chapters.filter((x) => x.book_id === id)) await txDelete('chapters', c.id);
    const passages = await txGetAll<Passage>('passages');
    for (const p of passages.filter((x) => x.book_id === id)) await txDelete('passages', p.id);
    const bms = await txGetAll<Bookmark>('bookmarks');
    for (const b of bms.filter((x) => x.book_id === id)) await txDelete('bookmarks', b.id);
  },

  // Chapters & Passages
  saveChapter: (ch: Chapter) => txPut('chapters', ch),
  listChapters: async (bookId: string) => {
    const all = await txGetAll<Chapter>('chapters');
    return all.filter((c) => c.book_id === bookId).sort((a, b) => a.chapter_index - b.chapter_index);
  },
  savePassage: (p: Passage) => txPut('passages', p),
  listPassages: async (chapterId: string) => {
    const all = await txGetAll<Passage>('passages');
    return all.filter((p) => p.chapter_id === chapterId).sort((a, b) => a.passage_index - b.passage_index);
  },

  // Bookmarks & History & Profiles
  listBookmarks: async (bookId: string) => {
    const all = await txGetAll<Bookmark>('bookmarks');
    return all.filter((b) => b.book_id === bookId);
  },
  saveBookmark: (bm: Bookmark) => txPut('bookmarks', bm),
  deleteBookmark: (id: string) => txDelete('bookmarks', id),
  listHistory: () => txGetAll<HistoryItem>('history'),
  saveHistory: (h: HistoryItem) => txPut('history', h),
  listProfiles: () => txGetAll<NarratorProfile>('profiles'),
  saveProfile: (p: NarratorProfile) => txPut('profiles', p),
  deleteProfile: (id: string) => txDelete('profiles', id),

  // On-device model registry
  listInstalledModels: () => txGetAll<InstalledModelRecord>('models'),
  saveInstalledModel: (rec: InstalledModelRecord) => txPut('models', rec),
  deleteInstalledModel: (id: string) => txDelete('models', id),

  // Settings
  getSetting: async <T,>(key: string, fallback: T): Promise<T> => {
    const row = await txGet<{ key: string; value: T }>('settings', key);
    return row ? row.value : fallback;
  },
  setSetting: async <T,>(key: string, value: T): Promise<void> => {
    await txPut('settings', { key, value });
  },

  // Clear cached model downloads from Cache API & IndexedDB registry
  clearAllModelCaches: async (): Promise<void> => {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      for (const n of names) {
        if (n.includes('voxtale') || n.includes('transformers') || n.includes('webllm') || n.includes('kokoro')) {
          await caches.delete(n);
        }
      }
    }
    const recs = await txGetAll<InstalledModelRecord>('models');
    for (const r of recs) await txDelete('models', r.id);
  },
};
