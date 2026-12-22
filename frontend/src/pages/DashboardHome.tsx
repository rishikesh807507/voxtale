import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Clock,
  FileUp,
  Headphones,
  Loader2,
  Play,
  Settings,
} from 'lucide-react';
import { api } from '../services/api';
import type { Book, DashboardStats } from '../types';
import { formatDate, formatTotalListening } from '../utils/format';

interface DashboardHomeProps {
  onCreate: () => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  onOpenBook: (book: Book) => void;
}

export function DashboardHome({
  onCreate,
  onOpenLibrary,
  onOpenSettings,
  onOpenBook,
}: DashboardHomeProps) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const s = await api.stats();
      setStats(s);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to reach VoxTale backend.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="space-y-8">
      {/* Welcome header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#6FA98E]">
            Narration Workspace
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white">
            Welcome to VoxTale
          </h1>
          <p className="mt-1 text-sm text-[#5C625E] dark:text-[#9FA7A2]">
            Upload a PDF, tailor the edition and atmosphere, and generate expressive audio locally.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] dark:bg-[#2A5946] dark:hover:bg-[#346C55] text-white text-sm font-medium shadow-soft transition-colors shrink-0"
        >
          <FileUp className="w-4 h-4" />
          Upload New PDF
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-[#E8C5C0] dark:border-[#552C28] bg-[#FDF4F2] dark:bg-[#2A1715] px-4 py-3 text-sm text-[#923228] dark:text-[#F2A39B]">
          {error}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        {[
          {
            label: 'Total Audiobooks',
            value: loading ? '—' : String(stats?.total_books ?? 0),
            icon: BookOpen,
          },
          {
            label: 'Total Listening Time',
            value: loading ? '—' : formatTotalListening(stats?.total_duration_seconds),
            icon: Clock,
          },
          {
            label: 'Ready to Listen',
            value: loading ? '—' : String(stats?.ready_books ?? 0),
            icon: Headphones,
          },
          {
            label: 'Active Processing',
            value: loading ? '—' : String(stats?.processing_books ?? 0),
            icon: Activity,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 sm:p-5 shadow-card"
            >
              <div className="flex items-center justify-between text-[#6B716D] dark:text-[#8F9792]">
                <span className="text-xs font-medium">{card.label}</span>
                <Icon className="w-4 h-4 text-[#163026] dark:text-[#6FA98E]" />
              </div>
              <p className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white tabular-nums">
                {card.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Active processing jobs */}
      {stats && stats.active_jobs.length > 0 && (
        <div className="rounded-2xl border border-[#CBE0D5] dark:border-[#2D4D3D] bg-[#F2F7F4] dark:bg-[#16221C] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#163026] dark:text-[#86D1A5] mb-3">
            <Loader2 className="w-4 h-4 animate-spin" />
            Processing in background
          </div>
          <div className="space-y-2.5">
            {stats.active_jobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-[#141815] rounded-xl px-4 py-3 border border-[#DCE6E0] dark:border-[#26342C]"
              >
                <div>
                  <p className="text-sm font-medium text-[#111312] dark:text-white">
                    {job.book_title || 'Audiobook'}
                  </p>
                  <p className="text-xs text-[#5C625E] dark:text-[#9FA7A2]">{job.message}</p>
                </div>
                <span className="text-xs font-medium text-[#163026] dark:text-[#86D1A5] whitespace-nowrap">
                  Stage {job.stage_index}/{job.total_stages}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Quick actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={onCreate}
          className="text-left rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 hover:border-[#163026]/40 hover:shadow-soft transition-all"
        >
          <FileUp className="w-5 h-5 text-[#163026] dark:text-[#6FA98E] mb-3" />
          <h3 className="text-sm font-semibold text-[#111312] dark:text-white">
            Open Narration Studio
          </h3>
          <p className="mt-1 text-xs text-[#6B716D] dark:text-[#959E98]">
            Choose a content format, atmosphere, and voice profile for a new PDF.
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenLibrary}
          className="text-left rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 hover:border-[#163026]/40 hover:shadow-soft transition-all"
        >
          <BookOpen className="w-5 h-5 text-[#163026] dark:text-[#6FA98E] mb-3" />
          <h3 className="text-sm font-semibold text-[#111312] dark:text-white">
            Browse My Library
          </h3>
          <p className="mt-1 text-xs text-[#6B716D] dark:text-[#959E98]">
            Resume listening, edit detected emotions, rename, or export audio.
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="text-left rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 hover:border-[#163026]/40 hover:shadow-soft transition-all"
        >
          <Settings className="w-5 h-5 text-[#163026] dark:text-[#6FA98E] mb-3" />
          <h3 className="text-sm font-semibold text-[#111312] dark:text-white">
            Local AI Models
          </h3>
          <p className="mt-1 text-xs text-[#6B716D] dark:text-[#959E98]">
            Inspect Ollama, emotion model, Piper/SAPI voices, OCR, and GPU status.
          </p>
        </button>
      </div>

      {/* Recent audiobooks */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-[#111312] dark:text-white">
            Recently Generated
          </h2>
          <button
            type="button"
            onClick={onOpenLibrary}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#163026] dark:text-[#6FA98E] hover:underline"
          >
            View all
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[1, 2].map((k) => (
              <div key={k} className="h-28 rounded-2xl bg-[#EFEFED] dark:bg-[#1A1F1C] animate-pulse" />
            ))}
          </div>
        ) : stats && stats.recent_books.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {stats.recent_books.map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => onOpenBook(book)}
                className="text-left flex items-center gap-4 rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 hover:shadow-soft hover:border-[#CFD2CC] dark:hover:border-[#343D37] transition-all"
              >
                <div
                  className="w-16 h-20 rounded-xl shrink-0 flex flex-col justify-between p-2.5 text-[10px] font-semibold"
                  style={{ backgroundColor: book.cover_bg, color: book.cover_fg }}
                >
                  <span className="uppercase tracking-wider opacity-70">PDF</span>
                  <span className="line-clamp-2 leading-tight">{book.title}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#111312] dark:text-white truncate">
                      {book.title}
                    </h3>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize shrink-0 ${
                        book.status === 'ready'
                          ? 'bg-[#E9F5EE] text-[#1D5C3A] dark:bg-[#193024] dark:text-[#86D1A5]'
                          : book.status === 'processing'
                          ? 'bg-[#FEF3E2] text-[#9A5B13] dark:bg-[#332614] dark:text-[#F4BE72]'
                          : 'bg-[#F0F1EE] text-[#4B524E] dark:bg-[#222824] dark:text-[#C5CBC7]'
                      }`}
                    >
                      {book.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B716D] dark:text-[#959E98] truncate mt-0.5">
                    {book.author || book.filename}
                  </p>
                  <div className="mt-3 flex items-center gap-3 text-[11px] text-[#7A807C] dark:text-[#8C948E]">
                    <span>{book.chapter_count ?? 0} ch</span>
                    <span>{formatDate(book.created_at)}</span>
                    {book.status === 'ready' && (
                      <span className="inline-flex items-center gap-1 text-[#163026] dark:text-[#6FA98E] font-medium ml-auto">
                        <Play className="w-3 h-3 fill-current" />
                        Listen
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[#D3D6D0] dark:border-[#2E3630] bg-white/60 dark:bg-[#151916]/60 p-10 text-center">
            <BookOpen className="w-8 h-8 mx-auto text-[#8A908C] mb-3" />
            <h3 className="text-base font-semibold text-[#111312] dark:text-white">
              Your library is empty
            </h3>
            <p className="text-sm text-[#6B716D] dark:text-[#959E98] mt-1 max-w-sm mx-auto">
              Upload your first PDF to experience context-aware, emotionally expressive local narration.
            </p>
            <button
              type="button"
              onClick={onCreate}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-sm font-medium transition-colors"
            >
              <FileUp className="w-4 h-4" />
              Create Your First Audiobook
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
