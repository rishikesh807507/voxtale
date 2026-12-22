import { useEffect, useState } from 'react';
import { Clock, Play } from 'lucide-react';
import { api } from '../services/api';
import type { HistoryItem } from '../types';
import { formatDate, formatDuration } from '../utils/format';

interface HistoryPageProps {
  onResume: (bookId: string, chapterId: string, position: number) => void;
}

export function HistoryPage({ onResume }: HistoryPageProps) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .listHistory()
      .then((r) => setItems(r.history))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white">
          Listening History
        </h1>
        <p className="mt-1 text-sm text-[#5C625E] dark:text-[#9FA7A2]">
          Pick up right where you left off across your generated audiobooks.
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-20 rounded-2xl bg-[#EFEFED] dark:bg-[#1A1F1C] animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D3D6D0] dark:border-[#2E3630] bg-white/60 dark:bg-[#151916]/60 p-12 text-center">
          <Clock className="w-8 h-8 mx-auto text-[#8A908C] mb-3" />
          <p className="text-sm font-medium text-[#111312] dark:text-white">No listening history yet.</p>
          <p className="text-xs text-[#6B716D] mt-1">Play any audiobook and your progress will be saved automatically.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((h) => (
            <div
              key={h.id}
              className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 flex items-center gap-4 shadow-card"
            >
              <div
                className="w-12 h-14 rounded-lg shrink-0 flex items-end p-1.5 text-[8px] font-bold"
                style={{ backgroundColor: h.cover_bg, color: h.cover_fg }}
              >
                <span className="line-clamp-2 leading-tight">{h.book_title}</span>
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-semibold text-[#111312] dark:text-white truncate">
                  {h.book_title}
                </h3>
                <p className="text-xs text-[#6B716D] dark:text-[#959E98] truncate">
                  {h.chapter_title} · {formatDuration(h.position_seconds)} / {formatDuration(h.duration_seconds)} · {formatDate(h.played_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onResume(h.book_id, h.chapter_id, h.position_seconds)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-medium shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Resume
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
