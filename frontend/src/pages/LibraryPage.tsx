import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Pencil,
  Play,
  PlusCircle,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { Book } from '../types';
import { ATMOSPHERE_OPTIONS, CONTENT_FORMAT_OPTIONS } from '../utils/constants';
import { formatDate, formatDuration } from '../utils/format';
import { useToast } from '../components/Toast';

interface LibraryPageProps {
  onCreate: () => void;
  onOpenBook: (book: Book) => void;
}

export function LibraryPage({ onCreate, onOpenBook }: LibraryPageProps) {
  const toast = useToast();
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const load = async () => {
    try {
      const res = await api.listBooks({
        search: search.trim(),
        status: statusFilter,
        content_format: formatFilter,
      });
      setBooks(res.books);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Failed to load library.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 150);
    return () => clearTimeout(t);
  }, [search, statusFilter, formatFilter]);

  const startRename = (b: Book) => {
    setEditingId(b.id);
    setEditTitle(b.title);
  };

  const commitRename = async (id: string) => {
    if (!editTitle.trim()) return;
    try {
      await api.updateBook(id, { title: editTitle.trim() });
      setEditingId(null);
      toast.show('Audiobook renamed.', 'success');
      load();
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Rename failed.', 'error');
    }
  };

  const handleDelete = async (b: Book) => {
    if (!window.confirm(`Delete "${b.title}" and its generated audio files?`)) return;
    try {
      await api.deleteBook(b.id);
      toast.show('Audiobook deleted.', 'success');
      load();
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Delete failed.', 'error');
    }
  };

  const formatLabel = (id: string) =>
    CONTENT_FORMAT_OPTIONS.find((f) => f.id === id)?.shortLabel || id;
  const atmosphereLabel = (id: string) =>
    ATMOSPHERE_OPTIONS.find((a) => a.id === id)?.label || id;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white">
            My Library
          </h1>
          <p className="mt-1 text-sm text-[#5C625E] dark:text-[#9FA7A2]">
            {books.length} {books.length === 1 ? 'document' : 'documents'} stored locally on this machine.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-sm font-medium transition-colors"
        >
          <PlusCircle className="w-4 h-4" />
          New Audiobook
        </button>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8A908C]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, author, or filename..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-white dark:bg-[#151916] text-sm text-[#111312] dark:text-white placeholder:text-[#959C97] focus:outline-none focus:ring-2 focus:ring-[#163026]/20"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-white dark:bg-[#151916] text-sm text-[#111312] dark:text-white"
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          <option value="ready">Ready</option>
          <option value="processing">Processing</option>
          <option value="uploaded">Uploaded</option>
          <option value="failed">Failed</option>
        </select>
        <select
          value={formatFilter}
          onChange={(e) => setFormatFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-white dark:bg-[#151916] text-sm text-[#111312] dark:text-white"
          aria-label="Filter by format"
        >
          <option value="all">All editions</option>
          {CONTENT_FORMAT_OPTIONS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      {/* Book Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-36 rounded-2xl bg-[#EFEFED] dark:bg-[#1A1F1C] animate-pulse" />
          ))}
        </div>
      ) : books.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D3D6D0] dark:border-[#2E3630] bg-white/60 dark:bg-[#151916]/60 p-12 text-center">
          <p className="text-sm font-medium text-[#111312] dark:text-white">No audiobooks match your search.</p>
          <p className="text-xs text-[#6B716D] dark:text-[#959E98] mt-1">
            Try clearing your filters or upload a new PDF document.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {books.map((b) => (
            <div
              key={b.id}
              className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 sm:p-5 shadow-card hover:shadow-soft transition-all flex gap-4"
            >
              {/* Cover thumbnail */}
              <button
                type="button"
                onClick={() => onOpenBook(b)}
                className="w-20 h-28 rounded-xl shrink-0 overflow-hidden relative flex flex-col justify-between p-2.5 text-left"
                style={{ backgroundColor: b.cover_bg, color: b.cover_fg }}
              >
                <span className="text-[9px] font-semibold uppercase tracking-wider opacity-70">
                  {formatLabel(b.content_format)}
                </span>
                <span className="text-[11px] font-semibold leading-tight line-clamp-3">
                  {b.title}
                </span>
              </button>

              {/* Details */}
              <div className="flex-1 min-w-0 flex flex-col">
                <div className="flex items-start justify-between gap-2">
                  {editingId === b.id ? (
                    <div className="flex items-center gap-1.5 flex-1">
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && commitRename(b.id)}
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-[#163026] text-sm bg-white dark:bg-[#101412] text-[#111312] dark:text-white"
                        autoFocus
                      />
                      <button type="button" onClick={() => commitRename(b.id)} className="p-1 text-[#163026] dark:text-[#6FA98E]" aria-label="Save title">
                        <Check className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => setEditingId(null)} className="p-1 text-[#8A908C]" aria-label="Cancel rename">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <h3
                      className="text-[15px] font-semibold text-[#111312] dark:text-white truncate cursor-pointer hover:text-[#163026] dark:hover:text-[#6FA98E]"
                      onClick={() => onOpenBook(b)}
                    >
                      {b.title}
                    </h3>
                  )}

                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize shrink-0 ${
                      b.status === 'ready'
                        ? 'bg-[#E9F5EE] text-[#1D5C3A] dark:bg-[#193024] dark:text-[#86D1A5]'
                        : b.status === 'failed'
                        ? 'bg-[#FBEAEA] text-[#8F2828] dark:bg-[#351B1B] dark:text-[#F29A9A]'
                        : 'bg-[#F0F1EE] text-[#4B524E] dark:bg-[#222824] dark:text-[#C5CBC7]'
                    }`}
                  >
                    {b.status}
                  </span>
                </div>

                <p className="text-xs text-[#6B716D] dark:text-[#959E98] truncate mt-0.5">
                  {b.author || 'Unknown author'} · {b.chapter_count ?? 0} chapter(s) · {formatDate(b.created_at)}
                </p>

                <div className="flex flex-wrap gap-1.5 mt-2">
                  <span className="px-2 py-0.5 rounded-md bg-[#F4F5F2] dark:bg-[#202622] text-[10px] font-medium text-[#4B524E] dark:text-[#B4BBB6]">
                    {atmosphereLabel(b.narration_atmosphere)}
                  </span>
                  {b.total_duration > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-[#F4F5F2] dark:bg-[#202622] text-[10px] font-medium text-[#4B524E] dark:text-[#B4BBB6] tabular-nums">
                      {formatDuration(b.total_duration)}
                    </span>
                  )}
                </div>

                {/* Progress bar */}
                {b.status === 'ready' && (
                  <div className="mt-3">
                    <div className="h-1.5 rounded-full bg-[#ECEEE9] dark:bg-[#232925] overflow-hidden">
                      <div
                        className="h-full bg-[#163026] dark:bg-[#6FA98E] rounded-full"
                        style={{ width: `${Math.min(100, b.progress_percent || 0)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="mt-auto pt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenBook(b)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-medium transition-colors"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    {b.status === 'ready' ? 'Play' : 'Configure'}
                  </button>
                  {b.status === 'ready' && (
                    <a
                      href={`/api/books/${b.id}/download`}
                      className="p-1.5 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] text-[#4B524E] dark:text-[#B4BBB6] hover:text-[#111312] dark:hover:text-white"
                      title="Download complete audiobook"
                      aria-label="Download complete audiobook"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => startRename(b)}
                    className="p-1.5 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] text-[#4B524E] dark:text-[#B4BBB6] hover:text-[#111312] dark:hover:text-white"
                    title="Rename"
                    aria-label="Rename audiobook"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(b)}
                    className="p-1.5 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] text-[#8A4A43] dark:text-[#E59891] hover:bg-[#FDF2F0] dark:hover:bg-[#2F1B19] ml-auto"
                    title="Delete"
                    aria-label="Delete audiobook"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
