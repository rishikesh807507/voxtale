import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  BookmarkPlus,
  Download,
  Edit3,
  Loader2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { speakOnDevice, stopOnDeviceSpeech, WebAudioAmbience } from '../ai/ttsClient';
import { synthesizeWithKokoro } from '../ai/onDeviceRuntime';
import {
  chunkForTts,
  generateMp3BlobCloud,
  isWorkersAiOnline,
  synthesizeWorkersAiBlob,
} from '../ai/cloudAi';
import { localStore } from '../ai/storage';
import type { Book, Bookmark, Chapter, CharacterItem, Passage, SystemCapabilities } from '../types';
import { ATMOSPHERE_OPTIONS, CONTENT_FORMAT_OPTIONS, EMOTION_STYLES } from '../utils/constants';
import { formatDuration, speakerLabel } from '../utils/format';
import { useToast } from '../components/Toast';

interface PlayerPageProps {
  bookId: string;
  initialChapterId?: string;
  initialPosition?: number;
  onBack: () => void;
  onReconfigure: (book: Book) => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const SLEEP_OPTIONS = [0, 5, 15, 30, 45, 60];

export function PlayerPage({
  bookId,
  initialChapterId,
  initialPosition = 0,
  onBack,
  onReconfigure,
}: PlayerPageProps) {
  const toast = useToast();
  const [book, setBook] = useState<Book | null>(null);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [chapterIdx, setChapterIdx] = useState(0);
  const [passages, setPassages] = useState<Passage[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'sync' | 'compare' | 'characters' | 'bookmarks'>('sync');

  // Audio player state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [sleepMinutes, setSleepMinutes] = useState(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0);
  const [audioVersion, setAudioVersion] = useState(1);
  const pendingSeekRef = useRef<number | null>(initialPosition > 0 ? initialPosition : null);

  // Actions state
  const [regenLoading, setRegenLoading] = useState<string | null>(null);
  const [bmLabel, setBmLabel] = useState('');
  const [editingPassage, setEditingPassage] = useState<Passage | null>(null);
  const [editForm, setEditForm] = useState({ emotion: 'neutral', intensity: 0.6, delivery: 'conversational', speaker: 'narrator', transformed_text: '' });
  const lastSavedRef = useRef(0);

  const loadBook = async () => {
    try {
      const [b, caps, bms] = await Promise.all([
        api.getBook(bookId),
        api.capabilities().catch(() => null),
        api.listBookmarks(bookId).catch(() => ({ bookmarks: [] })),
      ]);
      setBook(b);
      if (caps) setCapabilities(caps);
      setBookmarks(bms.bookmarks);

      const chapters = b.chapters || [];
      if (initialChapterId) {
        const idx = chapters.findIndex((c) => c.id === initialChapterId);
        if (idx >= 0) setChapterIdx(idx);
      } else if (b.last_played?.chapter_id) {
        const idx = chapters.findIndex((c) => c.id === b.last_played?.chapter_id);
        if (idx >= 0 && initialPosition === 0) {
          setChapterIdx(idx);
          pendingSeekRef.current = b.last_played.position_seconds || null;
        }
      }
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Failed to load audiobook.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBook();
  }, [bookId]);

  const activeChapter: Chapter | null = useMemo(() => {
    return book?.chapters?.[chapterIdx] || null;
  }, [book, chapterIdx]);

  useEffect(() => {
    if (!activeChapter) return;
    api
      .chapterPassages(bookId, activeChapter.id)
      .then((res) => setPassages(res.passages))
      .catch(() => setPassages([]));
  }, [bookId, activeChapter?.id, audioVersion]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
    if (cloudAudioElRef.current) {
      cloudAudioElRef.current.playbackRate = speed;
    }
  }, [speed, activeChapter?.id]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = muted ? 0 : volume;
    }
    if (cloudAudioElRef.current) {
      cloudAudioElRef.current.volume = muted ? 0 : volume;
    }
  }, [volume, muted]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepMinutes <= 0) {
      setSleepRemainingSec(0);
      return;
    }
    setSleepRemainingSec(sleepMinutes * 60);
    const iv = setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev <= 1) {
          audioRef.current?.pause();
          stopAllOnDevice();
          setPlaying(false);
          setSleepMinutes(0);
          toast.show('Sleep timer paused playback.', 'info');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [sleepMinutes]);

  // Active passage highlight using real start_time/end_time timestamps
  const activePassageIdx = useMemo(() => {
    if (!passages.length) return -1;
    const exact = passages.findIndex((p) => currentTime >= p.start_time && currentTime <= p.end_time + 0.15);
    if (exact >= 0) return exact;
    return -1;
  }, [passages, currentTime]);

  const persistProgress = (pos: number, dur: number, completed = false) => {
    if (!activeChapter) return;
    api
      .recordHistory({
        book_id: bookId,
        chapter_id: activeChapter.id,
        position_seconds: pos,
        duration_seconds: dur,
        completed,
      })
      .catch(() => {});
  };

  const isOnDeviceBook =
    book?.engine_summary?.tts_engine === 'browser_speech' ||
    Boolean(book?.engine_summary?.tts_engine?.startsWith('cf-ai:'));
  const ambienceRef = useRef<WebAudioAmbience | null>(null);
  const cloudAudioElRef = useRef<HTMLAudioElement | null>(null);
  const cloudAudioCacheRef = useRef<Map<string, string>>(new Map());
  const cloudPrefetchRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const playbackSessionRef = useRef(0);
  const [onDeviceActiveIdx, setOnDeviceActiveIdx] = useState(-1);
  const [bufferingAudio, setBufferingAudio] = useState(false);
  const [downloadingMp3, setDownloadingMp3] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState('');

  const stopAllOnDevice = () => {
    playbackSessionRef.current += 1;
    stopOnDeviceSpeech();
    if (cloudAudioElRef.current) {
      cloudAudioElRef.current.onended = null;
      cloudAudioElRef.current.onerror = null;
      cloudAudioElRef.current.pause();
      cloudAudioElRef.current = null;
    }
    ambienceRef.current?.stop();
    setBufferingAudio(false);
  };

  useEffect(() => {
    ambienceRef.current = new WebAudioAmbience();
    return () => {
      stopAllOnDevice();
      cloudAudioCacheRef.current.forEach((url) => URL.revokeObjectURL(url));
      cloudAudioCacheRef.current.clear();
      cloudPrefetchRef.current.clear();
    };
  }, []);

  const getCloudPassageUrl = (p: Passage, atmosphere: string): Promise<string | null> => {
    const cacheKey = `${p.id}:${atmosphere}`;
    const cached = cloudAudioCacheRef.current.get(cacheKey);
    if (cached) return Promise.resolve(cached);
    const inflight = cloudPrefetchRef.current.get(cacheKey);
    if (inflight) return inflight;

    const text = p.transformed_text || p.text;
    const chunks = chunkForTts(text, 820);
    if (!chunks.length) return Promise.resolve(null);

    const promise = (async () => {
      try {
        let blob: Blob | null = null;
        if (chunks.length === 1) {
          blob = await synthesizeWorkersAiBlob(chunks[0], atmosphere);
        } else {
          blob = await generateMp3BlobCloud([text], atmosphere);
        }
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        cloudAudioCacheRef.current.set(cacheKey, url);
        return url;
      } catch {
        return null;
      } finally {
        cloudPrefetchRef.current.delete(cacheKey);
      }
    })();

    cloudPrefetchRef.current.set(cacheKey, promise);
    return promise;
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const sanitizeFileName = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'voxtale_audio';

  const handleDownloadChapterMp3 = async (ch: Chapter) => {
    if (!book) return;
    setDownloadingMp3(ch.id);
    setDownloadProgress('Preparing...');
    try {
      const res = await api.chapterPassages(book.id, ch.id);
      const texts = (res.passages || []).map((p) => p.transformed_text || p.text).filter(Boolean);
      if (!texts.length && (ch.transformed_text || ch.raw_text)) {
        texts.push(ch.transformed_text || ch.raw_text);
      }
      const mp3 = await generateMp3BlobCloud(
        texts,
        book.narration_atmosphere,
        (done, total) => setDownloadProgress(`${done}/${total}`)
      );
      if (!mp3) {
        toast.show(
          'Could not generate cloud MP3 (daily free Workers AI quota may be reached). Install Kokoro-82M in Model Manager or run the local backend for unlimited MP3s.',
          'error'
        );
        return;
      }
      triggerBlobDownload(mp3, `${sanitizeFileName(book.title)}_${sanitizeFileName(ch.title)}.mp3`);
      toast.show(`Downloaded ${ch.title} MP3 (${(mp3.size / 1024).toFixed(0)} KB).`, 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'MP3 download failed.', 'error');
    } finally {
      setDownloadingMp3(null);
      setDownloadProgress('');
    }
  };

  const handleDownloadBookMp3 = async () => {
    if (!book || !book.chapters?.length) return;
    setDownloadingMp3('full_book');
    setDownloadProgress('Preparing...');
    try {
      const texts: string[] = [];
      for (const ch of book.chapters) {
        const res = await api.chapterPassages(book.id, ch.id);
        const chTexts = (res.passages || []).map((p) => p.transformed_text || p.text).filter(Boolean);
        if (chTexts.length) texts.push(...chTexts);
        else if (ch.transformed_text || ch.raw_text) texts.push(ch.transformed_text || ch.raw_text);
      }
      const mp3 = await generateMp3BlobCloud(
        texts,
        book.narration_atmosphere,
        (done, total) => setDownloadProgress(`${done}/${total}`)
      );
      if (!mp3) {
        toast.show(
          'Could not generate cloud MP3 (daily free Workers AI quota may be reached). Download individual chapters or run the local backend for long books.',
          'error'
        );
        return;
      }
      triggerBlobDownload(mp3, `${sanitizeFileName(book.title)}_audiobook.mp3`);
      toast.show(`Downloaded full audiobook MP3 (${(mp3.size / 1024).toFixed(0)} KB).`, 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'MP3 download failed.', 'error');
    } finally {
      setDownloadingMp3(null);
      setDownloadProgress('');
    }
  };

  const playOnDeviceFrom = async (startIdx = 0) => {
    if (!book || !passages.length) return;
    stopAllOnDevice();
    const session = playbackSessionRef.current;

    if (book.config?.background_ambience) {
      ambienceRef.current?.start(book.narration_atmosphere, 0.035);
    }
    setPlaying(true);

    // Check if user downloaded Kokoro-82M neural TTS in Model Manager!
    const [installedRecs, prefModels, cloudOnline] = await Promise.all([
      localStore.listInstalledModels(),
      localStore.getSetting<Record<'llm' | 'emotion' | 'tts', string>>('preferred_models', {
        llm: 'extractive-builtin',
        emotion: 'lexicon-builtin',
        tts: 'browser-speech',
      }),
      isWorkersAiOnline(),
    ]);
    if (session !== playbackSessionRef.current) return;

    const installedIds = new Set(installedRecs.map((r) => r.id));
    const kokoroId =
      prefModels.tts && prefModels.tts.startsWith('kokoro') && installedIds.has(prefModels.tts)
        ? prefModels.tts
        : '';

    let idx = Math.max(0, startIdx);
    const next = async () => {
      if (session !== playbackSessionRef.current) return;
      if (idx >= passages.length) {
        setPlaying(false);
        setBufferingAudio(false);
        setOnDeviceActiveIdx(-1);
        ambienceRef.current?.stop();
        return;
      }
      const curIdx = idx;
      const p = passages[curIdx];
      setOnDeviceActiveIdx(curIdx);
      idx++;
      const text = p.transformed_text || p.text;

      // Try real Kokoro-82M neural voice if downloaded, otherwise FREE Cloudflare Workers AI Deepgram Aura-1!
      if (kokoroId) {
        setBufferingAudio(true);
        const blobUrl = await synthesizeWithKokoro(
          kokoroId,
          text,
          book.narration_atmosphere,
          speed * (book.config?.speaking_speed || 1)
        );
        if (session !== playbackSessionRef.current) return;
        setBufferingAudio(false);
        if (blobUrl) {
          const el = new Audio(blobUrl);
          cloudAudioElRef.current = el;
          el.volume = muted ? 0 : volume;
          el.playbackRate = speed;
          el.onended = () => {
            if (cloudAudioElRef.current === el) cloudAudioElRef.current = null;
            URL.revokeObjectURL(blobUrl);
            next();
          };
          el.onerror = () => {
            if (cloudAudioElRef.current === el) cloudAudioElRef.current = null;
            URL.revokeObjectURL(blobUrl);
            next();
          };
          el.play().catch(() => next());
          return;
        }
      } else if (cloudOnline) {
        const cacheKey = `${p.id}:${book.narration_atmosphere}`;
        if (!cloudAudioCacheRef.current.has(cacheKey)) setBufferingAudio(true);
        const auraUrl = await getCloudPassageUrl(p, book.narration_atmosphere);
        if (session !== playbackSessionRef.current) return;
        setBufferingAudio(false);

        if (auraUrl) {
          // Prefetch the next passage immediately so playback has zero gaps!
          if (curIdx + 1 < passages.length) {
            void getCloudPassageUrl(passages[curIdx + 1], book.narration_atmosphere);
          }
          const el = new Audio(auraUrl);
          cloudAudioElRef.current = el;
          el.volume = muted ? 0 : volume;
          el.playbackRate = speed;
          el.onended = () => {
            if (cloudAudioElRef.current === el) cloudAudioElRef.current = null;
            next();
          };
          el.onerror = () => {
            if (cloudAudioElRef.current === el) cloudAudioElRef.current = null;
            next();
          };
          el.play().catch(() => {
            if (session === playbackSessionRef.current) next();
          });
          return;
        }
      }

      if (session !== playbackSessionRef.current) return;
      setBufferingAudio(false);
      speakOnDevice({
        text,
        atmosphere: book.narration_atmosphere,
        emotion: p.emotion,
        intensity: p.intensity,
        speed: speed * (book.config?.speaking_speed || 1),
        pitchOffset: p.pitch_shift,
        volume: muted ? 0 : volume,
        onEnd: next,
        onError: () => {
          if (session !== playbackSessionRef.current) return;
          setPlaying(false);
          ambienceRef.current?.stop();
        },
      });
    };
    next();
  };

  const togglePlay = () => {
    if (isOnDeviceBook) {
      if (playing) {
        stopAllOnDevice();
        setPlaying(false);
      } else {
        playOnDeviceFrom(onDeviceActiveIdx >= 0 ? onDeviceActiveIdx : 0);
      }
      return;
    }
    const a = audioRef.current;
    if (!a || !activeChapter || activeChapter.status !== 'ready') return;
    if (playing) {
      a.pause();
      setPlaying(false);
      persistProgress(a.currentTime, a.duration || activeChapter.audio_duration);
    } else {
      a.play()
        .then(() => setPlaying(true))
        .catch(() => toast.show('Could not start audio playback.', 'error'));
    }
  };

  const seekTo = (sec: number) => {
    const a = audioRef.current;
    if (!a) return;
    const clamped = Math.max(0, Math.min(duration || activeChapter?.audio_duration || sec, sec));
    a.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const goChapter = (nextIdx: number) => {
    if (!book?.chapters) return;
    if (nextIdx < 0 || nextIdx >= book.chapters.length) return;
    stopAllOnDevice();
    setOnDeviceActiveIdx(-1);
    setChapterIdx(nextIdx);
    setCurrentTime(0);
    setPlaying(false);
    pendingSeekRef.current = 0;
  };

  const handleAddBookmark = async () => {
    if (!activeChapter) return;
    try {
      const bm = await api.createBookmark(bookId, {
        chapter_id: activeChapter.id,
        position_seconds: currentTime,
        label: bmLabel.trim() || `${activeChapter.title} @ ${formatDuration(currentTime)}`,
      });
      setBookmarks((prev) => [bm, ...prev]);
      setBmLabel('');
      toast.show('Bookmark saved.', 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Failed to save bookmark.', 'error');
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    try {
      await api.deleteBookmark(bookId, id);
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    } catch {
      toast.show('Could not delete bookmark.', 'error');
    }
  };

  const handleRegenChapter = async (chId: string) => {
    if (isOnDeviceBook) {
      if (activeChapter?.id === chId) {
        for (const p of passages) {
          const k = `${p.id}:${book?.narration_atmosphere || 'original'}`;
          const oldUrl = cloudAudioCacheRef.current.get(k);
          if (oldUrl) {
            URL.revokeObjectURL(oldUrl);
            cloudAudioCacheRef.current.delete(k);
          }
        }
      }
      toast.show('Cleared cached audio for this chapter — click Play or Download MP3 to re-generate.', 'info');
      return;
    }
    setRegenLoading(chId);
    try {
      await api.regenChapter(bookId, chId);
      setAudioVersion((v) => v + 1);
      const fresh = await api.getBook(bookId);
      setBook(fresh);
      toast.show('Chapter audio regenerated.', 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Regeneration failed.', 'error');
    } finally {
      setRegenLoading(null);
    }
  };

  const openPassageEditor = (p: Passage) => {
    setEditingPassage(p);
    setEditForm({
      emotion: p.emotion,
      intensity: p.intensity,
      delivery: p.delivery,
      speaker: p.speaker,
      transformed_text: p.transformed_text || p.text,
    });
  };

  const saveAndRegenPassage = async () => {
    if (!editingPassage) return;
    setRegenLoading(editingPassage.id);
    try {
      await api.updatePassage(bookId, editingPassage.id, {
        emotion: editForm.emotion,
        intensity: Number(editForm.intensity),
        delivery: editForm.delivery,
        speaker: editForm.speaker,
        transformed_text: editForm.transformed_text,
      });
      await api.regenPassage(bookId, editingPassage.id);
      setEditingPassage(null);
      setAudioVersion((v) => v + 1);
      const fresh = await api.getBook(bookId);
      setBook(fresh);
      toast.show('Passage updated and chapter audio regenerated.', 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Failed to update passage.', 'error');
    } finally {
      setRegenLoading(null);
    }
  };

  const updateCharacterVoice = async (char: CharacterItem, voiceId: string, pitchOffset: number) => {
    try {
      await api.updateCharacter(bookId, char.id, { voice_id: voiceId, pitch_offset: pitchOffset });
      const fresh = await api.getBook(bookId);
      setBook(fresh);
      toast.show(`Updated voice for ${char.display_name}. Regenerate a chapter to hear changes.`, 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Update failed.', 'error');
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        seekTo(currentTime - 15);
      } else if (e.code === 'ArrowRight') {
        seekTo(currentTime + 15);
      } else if (e.key.toLowerCase() === 'm') {
        setMuted((v) => !v);
      } else if (e.key.toLowerCase() === 'n') {
        goChapter(chapterIdx + 1);
      } else if (e.key.toLowerCase() === 'p') {
        goChapter(chapterIdx - 1);
      } else if (e.key.toLowerCase() === 'b') {
        handleAddBookmark();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing, currentTime, chapterIdx, activeChapter]);

  if (loading) {
    return <div className="h-64 rounded-2xl bg-[#EFEFED] dark:bg-[#1A1F1C] animate-pulse" />;
  }

  if (!book) {
    return (
      <div className="text-center py-16">
        <p className="text-sm text-[#5C625E]">Audiobook not found.</p>
        <button type="button" onClick={onBack} className="mt-4 text-sm text-[#163026] underline">
          Back to library
        </button>
      </div>
    );
  }

  const chapters = book.chapters || [];
  const audioSrc =
    !isOnDeviceBook && activeChapter?.status === 'ready'
      ? `/api/books/${book.id}/chapters/${activeChapter.id}/audio?v=${audioVersion}`
      : '';
  const canPlay = isOnDeviceBook ? passages.length > 0 : Boolean(audioSrc);
  const fmtLabel = CONTENT_FORMAT_OPTIONS.find((f) => f.id === book.content_format)?.label || book.content_format;
  const atmLabel = ATMOSPHERE_OPTIONS.find((a) => a.id === book.narration_atmosphere)?.label || book.narration_atmosphere;
  const timeline = activeChapter?.emotion_summary?.timeline || [];

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4B524E] dark:text-[#B4BBB6] hover:text-[#111312] dark:hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Library
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onReconfigure(book)}
            className="px-3.5 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-white dark:bg-[#151916] text-xs font-medium text-[#111312] dark:text-white hover:bg-[#F3F4F1] dark:hover:bg-[#1C221E]"
          >
            Reconfigure in Studio
          </button>
          {book.status === 'ready' && isOnDeviceBook && (
            <button
              type="button"
              onClick={handleDownloadBookMp3}
              disabled={downloadingMp3 !== null}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-medium disabled:opacity-60"
            >
              {downloadingMp3 === 'full_book' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Building MP3 {downloadProgress}
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  Download Full Book MP3
                </>
              )}
            </button>
          )}
          {book.status === 'ready' && !isOnDeviceBook && (
            <a
              href={`/api/books/${book.id}/download`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" />
              Download Full Book
            </a>
          )}
        </div>
      </div>

      {/* Transparent AI Engine Status Bar */}
      {book.engine_summary && Object.keys(book.engine_summary).length > 0 && (
        <div className="rounded-xl border border-[#E5E6E2] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#111512] px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#4F5551] dark:text-[#B4BBB6]">
          <span className="font-semibold text-[#111312] dark:text-white">Active AI Engines:</span>
          <span>Rewrite: <strong>{book.engine_summary.transform_engine || '—'}</strong></span>
          <span>Intent/Context: <strong>{book.engine_summary.context_engine || '—'}</strong></span>
          <span>Emotion: <strong>{book.engine_summary.emotion_engine || '—'}</strong></span>
          <span>Voice: <strong>{book.engine_summary.tts_engine || '—'}</strong></span>
        </div>
      )}

      {/* Main Player Card */}
      <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 sm:p-7 shadow-soft">
        <div className="flex flex-col sm:flex-row gap-5">
          <div
            className="w-24 h-32 sm:w-28 sm:h-36 rounded-xl shrink-0 flex flex-col justify-between p-3"
            style={{ backgroundColor: book.cover_bg, color: book.cover_fg }}
          >
            <span className="text-[10px] font-semibold uppercase tracking-wider opacity-75">VoxTale</span>
            <span className="text-xs font-semibold leading-snug line-clamp-4">{book.title}</span>
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#EBF1EE] text-[#163026] dark:bg-[#192A22] dark:text-[#86D1A5]">
                {fmtLabel}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#F3F4F1] text-[#4B524E] dark:bg-[#222824] dark:text-[#C5CBC7]">
                {atmLabel}
              </span>
              {book.engine_summary?.tts_engine && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium border border-[#E5E6E2] dark:border-[#2B332D] text-[#6B716D] dark:text-[#959E98]">
                  Voice: {book.engine_summary.tts_engine}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111312] dark:text-white truncate">
              {book.title}
            </h1>
            <p className="text-sm text-[#6B716D] dark:text-[#959E98] mt-0.5">
              {book.author || 'Unknown author'} · Chapter {chapterIdx + 1} of {chapters.length}:{' '}
              <span className="text-[#111312] dark:text-[#E2E6E3] font-medium">
                {activeChapter?.title || '—'}
              </span>
            </p>

            {/* Seek bar */}
            <div className="mt-5">
              <input
                type="range"
                min={0}
                max={Math.max(duration || activeChapter?.audio_duration || 1, 1)}
                step={0.1}
                value={currentTime}
                onChange={(e) => seekTo(Number(e.target.value))}
                disabled={!audioSrc}
                className="w-full vox-slider"
                aria-label="Seek audio position"
              />
              <div className="flex justify-between text-[11px] font-medium text-[#6B716D] dark:text-[#8F9792] mt-1 tabular-nums">
                <span>{formatDuration(currentTime)}</span>
                <span>{formatDuration(duration || activeChapter?.audio_duration)}</span>
              </div>
            </div>

            {/* Playback controls */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => goChapter(chapterIdx - 1)}
                  disabled={chapterIdx <= 0}
                  className="p-2 rounded-lg text-[#4B524E] dark:text-[#B4BBB6] hover:bg-[#F3F4F1] dark:hover:bg-[#1E2420] disabled:opacity-35"
                  aria-label="Previous chapter"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(currentTime - 15)}
                  disabled={!audioSrc}
                  className="p-2 rounded-lg text-[#4B524E] dark:text-[#B4BBB6] hover:bg-[#F3F4F1] dark:hover:bg-[#1E2420] disabled:opacity-35"
                  aria-label="Rewind 15 seconds"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  disabled={!canPlay}
                  className="w-12 h-12 rounded-full bg-[#163026] hover:bg-[#1F4234] dark:bg-[#2A5946] text-white flex items-center justify-center shadow-soft disabled:opacity-40"
                  aria-label={bufferingAudio ? 'Generating audio' : playing ? 'Pause' : 'Play'}
                >
                  {bufferingAudio ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : playing ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(currentTime + 15)}
                  disabled={!audioSrc}
                  className="p-2 rounded-lg text-[#4B524E] dark:text-[#B4BBB6] hover:bg-[#F3F4F1] dark:hover:bg-[#1E2420] disabled:opacity-35"
                  aria-label="Forward 15 seconds"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => goChapter(chapterIdx + 1)}
                  disabled={chapterIdx >= chapters.length - 1}
                  className="p-2 rounded-lg text-[#4B524E] dark:text-[#B4BBB6] hover:bg-[#F3F4F1] dark:hover:bg-[#1E2420] disabled:opacity-35"
                  aria-label="Next chapter"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Speed */}
                <select
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs font-semibold tabular-nums"
                  aria-label="Playback speed"
                >
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {s}x
                    </option>
                  ))}
                </select>

                {/* Sleep timer */}
                <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs">
                  <Moon className="w-3.5 h-3.5 text-[#6B716D]" />
                  <select
                    value={sleepMinutes}
                    onChange={(e) => setSleepMinutes(Number(e.target.value))}
                    className="bg-transparent text-xs focus:outline-none"
                    aria-label="Sleep timer"
                  >
                    {SLEEP_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m === 0 ? 'Sleep off' : `${m}m`}
                      </option>
                    ))}
                  </select>
                  {sleepRemainingSec > 0 && (
                    <span className="text-[10px] font-semibold text-[#163026] dark:text-[#86D1A5] tabular-nums">
                      ({formatDuration(sleepRemainingSec)})
                    </span>
                  )}
                </div>

                {/* Volume */}
                <div className="hidden sm:flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMuted((v) => !v)}
                    className="p-1.5 text-[#4B524E] dark:text-[#B4BBB6]"
                    aria-label="Toggle mute"
                  >
                    {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      setMuted(false);
                      setVolume(Number(e.target.value));
                    }}
                    className="w-16 vox-slider"
                    aria-label="Volume"
                  />
                </div>

                {/* Quick bookmark */}
                <button
                  type="button"
                  onClick={handleAddBookmark}
                  disabled={!activeChapter}
                  className="p-2 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] text-[#4B524E] dark:text-[#B4BBB6] hover:text-[#163026] dark:hover:text-white"
                  title="Bookmark current position (B)"
                  aria-label="Add bookmark"
                >
                  <BookmarkPlus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <p className="mt-3 text-[11px] text-[#8A908C] hidden sm:block">
              Shortcuts: Space Play/Pause · ←/→ ±15s · N/P Chapter · M Mute · B Bookmark
            </p>
          </div>
        </div>

        {/* Emotion Timeline */}
        {timeline.length > 0 && (
          <div className="mt-6 pt-5 border-t border-[#EFEFED] dark:border-[#232925]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#111312] dark:text-white">
                Chapter Emotion Timeline
              </span>
              <span className="text-[11px] text-[#737A75] dark:text-[#8E9690] capitalize">
                Dominant: {activeChapter?.emotion_summary?.dominant || 'neutral'}
              </span>
            </div>
            <div className="flex items-end gap-1 h-12">
              {timeline.map((pt, i) => {
                const st = EMOTION_STYLES[pt.emotion] || EMOTION_STYLES.neutral;
                const isCur = i === activePassageIdx;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      const psg = passages[i];
                      if (psg && psg.start_time >= 0) seekTo(psg.start_time);
                    }}
                    title={`${st.label} (${Math.round(pt.intensity * 100)}%) — ${speakerLabel(pt.speaker)}`}
                    className={`flex-1 rounded-t-sm transition-all ${isCur ? 'ring-2 ring-[#163026] dark:ring-white' : 'opacity-80 hover:opacity-100'}`}
                    style={{
                      height: `${Math.max(22, Math.round(pt.intensity * 100))}%`,
                      backgroundColor: st.bar,
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        <audio
          ref={audioRef}
          src={audioSrc || undefined}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration || 0;
            setDuration(d);
            e.currentTarget.playbackRate = speed;
            if (pendingSeekRef.current !== null && pendingSeekRef.current < d) {
              e.currentTarget.currentTime = pendingSeekRef.current;
              setCurrentTime(pendingSeekRef.current);
              pendingSeekRef.current = null;
            }
          }}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            setCurrentTime(t);
            if (Math.abs(t - lastSavedRef.current) > 5) {
              lastSavedRef.current = t;
              persistProgress(t, e.currentTarget.duration || 0);
            }
          }}
          onEnded={() => {
            setPlaying(false);
            persistProgress(duration, duration, true);
            if (chapterIdx < chapters.length - 1) {
              goChapter(chapterIdx + 1);
            }
          }}
        />
      </div>

      {/* Bottom Split: Chapters + Studio Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Chapter List */}
        <div className="lg:col-span-4 rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 shadow-card h-fit">
          <h2 className="text-sm font-semibold text-[#111312] dark:text-white px-2 mb-3">
            Chapters ({chapters.length})
          </h2>
          <div className="space-y-1.5 max-h-[480px] overflow-y-auto pr-1">
            {chapters.map((ch, i) => {
              const active = i === chapterIdx;
              return (
                <div
                  key={ch.id}
                  className={`rounded-xl p-3 border transition-colors ${
                    active
                      ? 'bg-[#EBF1EE]/80 dark:bg-[#1B2B23] border-[#C9DBD1] dark:border-[#2F4F3F]'
                      : 'border-transparent hover:bg-[#F5F6F3] dark:hover:bg-[#1C221E]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => goChapter(i)}
                    className="w-full text-left"
                  >
                    <p className="text-xs font-semibold text-[#111312] dark:text-white line-clamp-1">
                      {i + 1}. {ch.title}
                    </p>
                    <p className="text-[11px] text-[#6B716D] dark:text-[#959E98] mt-0.5 tabular-nums">
                      {ch.status === 'ready' ? formatDuration(ch.audio_duration) : ch.status} · {ch.word_count} words
                    </p>
                  </button>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRegenChapter(ch.id)}
                      disabled={regenLoading === ch.id}
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-[#163026] dark:text-[#86D1A5] hover:underline"
                    >
                      {regenLoading === ch.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                      Regenerate
                    </button>
                    {ch.status === 'ready' && isOnDeviceBook && (
                      <button
                        type="button"
                        onClick={() => handleDownloadChapterMp3(ch)}
                        disabled={downloadingMp3 !== null}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#5C625E] dark:text-[#A9B0AC] hover:underline ml-auto disabled:opacity-50"
                      >
                        {downloadingMp3 === ch.id ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            {downloadProgress || 'MP3...'}
                          </>
                        ) : (
                          <>
                            <Download className="w-3 h-3" />
                            Download MP3
                          </>
                        )}
                      </button>
                    )}
                    {ch.status === 'ready' && !isOnDeviceBook && (
                      <a
                        href={`/api/books/${book.id}/chapters/${ch.id}/audio?download=true`}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#5C625E] dark:text-[#A9B0AC] hover:underline ml-auto"
                      >
                        <Download className="w-3 h-3" />
                        Download
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Inspector Tabs */}
        <div className="lg:col-span-8 rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 sm:p-5 shadow-card">
          <div className="flex flex-wrap gap-2 pb-4 mb-4 border-b border-[#EFEFED] dark:border-[#232925]">
            {[
              { id: 'sync' as const, label: 'Synchronized Transcript' },
              { id: 'compare' as const, label: 'Original vs Edition' },
              { id: 'characters' as const, label: `Characters (${book.characters?.length || 0})` },
              { id: 'bookmarks' as const, label: `Bookmarks (${bookmarks.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  viewMode === tab.id
                    ? 'bg-[#163026] text-white dark:bg-[#2A5946]'
                    : 'bg-[#F3F4F1] dark:bg-[#1E2420] text-[#4B524E] dark:text-[#B4BBB6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewMode === 'sync' && (
            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {passages.length === 0 ? (
                <p className="text-sm text-[#6B716D] py-6 text-center">
                  No analyzed passages yet for this chapter.
                </p>
              ) : (
                passages.map((p, idx) => {
                  const isActive = isOnDeviceBook ? idx === onDeviceActiveIdx : idx === activePassageIdx;
                  const emo = EMOTION_STYLES[p.emotion] || EMOTION_STYLES.neutral;
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        if (isOnDeviceBook) playOnDeviceFrom(idx);
                        else if (p.start_time >= 0 && audioSrc) seekTo(p.start_time);
                      }}
                      className={`rounded-xl p-3.5 border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#EBF1EE]/80 dark:bg-[#1B2B23] border-[#BDD3C7] dark:border-[#345946]'
                          : 'border-[#EFEFED] dark:border-[#232925] hover:border-[#D4D7D1]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-[#111312] dark:text-white">
                            {speakerLabel(p.speaker)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${emo.bg} ${emo.text}`}>
                            {emo.label} · {Math.round(p.intensity * 100)}%
                          </span>
                          <span className="text-[10px] text-[#7A807C] capitalize">{p.delivery}</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPassageEditor(p);
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-[#5C625E] hover:text-[#163026] dark:text-[#9FA7A2]"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                      </div>
                      <p className="text-sm text-[#2A2F2C] dark:text-[#E2E6E3] leading-relaxed">
                        {p.transformed_text || p.text}
                      </p>
                      {p.context_note && (
                        <p className="mt-1.5 text-[11px] text-[#6B716D] dark:text-[#8E9690] italic">
                          Intent: {p.context_note}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {viewMode === 'compare' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#E5E6E2] dark:border-[#252B27] bg-[#FAF9F6] dark:bg-[#111512] p-4 max-h-[460px] overflow-y-auto">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#6B716D] mb-2">
                  Original PDF Text
                </p>
                <p className="text-xs leading-relaxed text-[#3F4541] dark:text-[#C5CBC7] whitespace-pre-wrap">
                  {activeChapter?.raw_text}
                </p>
              </div>
              <div className="rounded-xl border border-[#CBE0D5] dark:border-[#2D4D3D] bg-[#F4F8F6] dark:bg-[#16221C] p-4 max-h-[460px] overflow-y-auto">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#86D1A5] mb-2">
                  {fmtLabel} Narration ({activeChapter?.transform_engine || 'original'})
                </p>
                <p className="text-xs leading-relaxed text-[#1F2924] dark:text-[#DCE8E1] whitespace-pre-wrap">
                  {activeChapter?.transformed_text || activeChapter?.raw_text}
                </p>
              </div>
            </div>
          )}

          {viewMode === 'characters' && (
            <div className="space-y-3">
              {(book.characters || []).length === 0 ? (
                <p className="text-sm text-[#6B716D] py-6 text-center">No characters detected yet.</p>
              ) : (
                (book.characters || []).map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl border border-[#E5E6E2] dark:border-[#28302B] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-[#EBF1EE] dark:bg-[#1B2B23] text-[#163026] dark:text-[#6FA98E] flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-[#111312] dark:text-white">
                          {c.display_name}
                        </p>
                        <p className="text-xs text-[#6B716D] dark:text-[#959E98]">
                          {c.appearance_count} passage(s) · {c.description}
                        </p>
                      </div>
                    </div>
                    <select
                      value={c.voice_id}
                      onChange={(e) => updateCharacterVoice(c, e.target.value, c.pitch_offset)}
                      className="px-3 py-2 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs"
                    >
                      {(capabilities?.tts.voices || []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} ({v.gender})
                        </option>
                      ))}
                    </select>
                  </div>
                ))
              )}
            </div>
          )}

          {viewMode === 'bookmarks' && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <input
                  value={bmLabel}
                  onChange={(e) => setBmLabel(e.target.value)}
                  placeholder="Optional note for this spot..."
                  className="flex-1 px-3 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddBookmark}
                  className="px-4 py-2 rounded-xl bg-[#163026] text-white text-xs font-medium"
                >
                  Save at {formatDuration(currentTime)}
                </button>
              </div>
              {bookmarks.length === 0 ? (
                <p className="text-sm text-[#6B716D] py-6 text-center">No bookmarks saved yet.</p>
              ) : (
                <div className="space-y-2">
                  {bookmarks.map((bm) => (
                    <div
                      key={bm.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E6E2] dark:border-[#28302B] px-3.5 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const idx = chapters.findIndex((c) => c.id === bm.chapter_id);
                          if (idx >= 0) {
                            setChapterIdx(idx);
                            pendingSeekRef.current = bm.position_seconds;
                            setTimeout(() => seekTo(bm.position_seconds), 150);
                          }
                        }}
                        className="flex items-center gap-2.5 text-left"
                      >
                        <BookmarkIcon className="w-4 h-4 text-[#163026] dark:text-[#6FA98E]" />
                        <div>
                          <p className="text-xs font-semibold text-[#111312] dark:text-white">{bm.label}</p>
                          <p className="text-[11px] text-[#6B716D] tabular-nums">
                            {bm.chapter_title} · {formatDuration(bm.position_seconds)}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBookmark(bm.id)}
                        className="p-1.5 text-[#8A908C] hover:text-[#B9382C]"
                        aria-label="Delete bookmark"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Passage Editor Modal */}
      {editingPassage && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          onClick={() => setEditingPassage(null)}
        >
          <div
            className="max-w-lg w-full rounded-2xl border border-[#E5E6E2] dark:border-[#2B332D] bg-white dark:bg-[#151916] p-6 shadow-soft space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#111312] dark:text-white">
                Edit Passage Narration
              </h3>
              <button type="button" onClick={() => setEditingPassage(null)} className="text-[#8A908C]">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1">Emotion</label>
                <select
                  value={editForm.emotion}
                  onChange={(e) => setEditForm((f) => ({ ...f, emotion: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs"
                >
                  {Object.keys(EMOTION_STYLES).map((k) => (
                    <option key={k} value={k}>
                      {EMOTION_STYLES[k].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Delivery</label>
                <select
                  value={editForm.delivery}
                  onChange={(e) => setEditForm((f) => ({ ...f, delivery: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs"
                >
                  {['conversational', 'dramatic', 'whispered', 'confrontational', 'suspenseful', 'informative', 'calm', 'energetic'].map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-[11px] font-medium mb-1">
                <span>Emotion Intensity</span>
                <span>{Math.round(editForm.intensity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={editForm.intensity}
                onChange={(e) => setEditForm((f) => ({ ...f, intensity: Number(e.target.value) }))}
                className="w-full vox-slider"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium mb-1">Text</label>
              <textarea
                rows={4}
                value={editForm.transformed_text}
                onChange={(e) => setEditForm((f) => ({ ...f, transformed_text: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs leading-relaxed"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPassage(null)}
                className="px-4 py-2 rounded-xl border border-[#E2E4DF] text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveAndRegenPassage}
                disabled={regenLoading === editingPassage.id}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#163026] text-white text-xs font-medium"
              >
                {regenLoading === editingPassage.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save & Regenerate Audio
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
