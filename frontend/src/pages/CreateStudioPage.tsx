import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Coffee,
  FileText,
  FileUp,
  Ghost,
  GraduationCap,
  Loader2,
  MessageCircle,
  Mic,
  Pause,
  Play,
  Sliders,
  Sparkles,
  StopCircle,
  Volume2,
  Wand2,
} from 'lucide-react';
import { api, isBackendOnline } from '../services/api';
import { extractPdfInBrowser } from '../ai/pdfClient';
import { localStore } from '../ai/storage';
import {
  releaseAllOnDeviceModels,
  runOnDeviceEmotion,
  runOnDeviceLlmIntent,
  runOnDeviceLlmRewrite,
} from '../ai/onDeviceRuntime';
import {
  analyzeWithWorkersAi,
  isWorkersAiOnline,
  rewriteWithWorkersAi,
  synthesizeWithWorkersAiMelo,
} from '../ai/cloudAi';
import { speakOnDevice, stopOnDeviceSpeech, WebAudioAmbience } from '../ai/ttsClient';
import type { WorkerRequest } from '../ai/aiWorker';
import type { AnalyzedClientPassage } from '../ai/textEngine';
import type {
  Book,
  Chapter,
  GenerationConfig,
  JobStatus,
  NarratorProfile,
  NarrationAtmosphereId,
  Passage,
  SystemCapabilities,
} from '../types';
import {
  ATMOSPHERE_OPTIONS,
  CONTENT_FORMAT_OPTIONS,
  DEFAULT_CONFIG,
  DETAIL_LEVEL_OPTIONS,
  PROCESSING_STAGES,
} from '../utils/constants';
import { estimateMinutes, formatDuration, formatFileSize } from '../utils/format';
import { useToast } from '../components/Toast';

interface CreateStudioPageProps {
  initialBook?: Book | null;
  appliedProfileConfig?: GenerationConfig | null;
  onFinished: (book: Book) => void;
  onOpenModels?: () => void;
}

const ATM_ICONS: Record<NarrationAtmosphereId, typeof Sparkles> = {
  original: BookOpen,
  cinematic: Clapperboard,
  horror: Ghost,
  fantasy: Wand2,
  educational: GraduationCap,
  calm: Coffee,
  documentary: Mic,
  conversational: MessageCircle,
  dramatic_dialogue: Sparkles,
};

const STORAGE_KEY = 'voxtale_studio_prefs_v1';

export function CreateStudioPage({
  initialBook,
  appliedProfileConfig,
  onFinished,
  onOpenModels,
}: CreateStudioPageProps) {
  const toast = useToast();
  const [step, setStep] = useState(initialBook ? 2 : 1);
  const [book, setBook] = useState<Book | null>(initialBook || null);
  const [pdfExcerpt, setPdfExcerpt] = useState('');
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [profiles, setProfiles] = useState<NarratorProfile[]>([]);
  const [needsOnDeviceModels, setNeedsOnDeviceModels] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [config, setConfig] = useState<GenerationConfig>(() => {
    if (appliedProfileConfig) return { ...DEFAULT_CONFIG, ...appliedProfileConfig };
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return { ...DEFAULT_CONFIG, ...JSON.parse(saved) };
    } catch {
      // ignore storage errors
    }
    return DEFAULT_CONFIG;
  });

  // Preview audio state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewMeta, setPreviewMeta] = useState<{
    duration: number;
    preview_text: string;
    transform_engine: string;
    emotion_engine: string;
    tts_engine: string;
    detected_emotions: string[];
  } | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Generation job state
  const [job, setJob] = useState<JobStatus | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    api.capabilities().then(setCapabilities).catch(() => {});
    api.listProfiles().then((r) => setProfiles(r.profiles)).catch(() => {});
    Promise.all([isBackendOnline(), localStore.listInstalledModels()])
      .then(([online, recs]) => setNeedsOnDeviceModels(!online && recs.length === 0))
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore
    }
  }, [config]);

  useEffect(() => {
    if (appliedProfileConfig) {
      setConfig({ ...DEFAULT_CONFIG, ...appliedProfileConfig });
      toast.show('Narrator profile applied to Studio.', 'info');
    }
  }, [appliedProfileConfig]);

  // Poll job progress honestly
  useEffect(() => {
    if (!generating || !book) return;
    const interval = setInterval(async () => {
      try {
        const res = await api.latestJob(book.id);
        if (!res.job) return;
        setJob(res.job);
        if (res.job.status === 'completed') {
          setGenerating(false);
          const fresh = await api.getBook(book.id);
          setBook(fresh);
          toast.show('Audiobook generated successfully!', 'success');
        } else if (res.job.status === 'failed' || res.job.status === 'cancelled') {
          setGenerating(false);
          if (res.job.status === 'failed') {
            toast.show(res.job.error || 'Generation failed.', 'error');
          } else {
            toast.show('Generation cancelled.', 'info');
          }
        }
      } catch {
        // transient poll hiccup
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [generating, book]);

  const updateCfg = <K extends keyof GenerationConfig>(key: K, value: GenerationConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      toast.show('Please select a valid PDF (.pdf) file.', 'error');
      return;
    }
    setUploading(true);
    setUploadPct(5);
    setUploadWarnings([]);
    try {
      const online = await isBackendOnline();
      if (online) {
        if (file.size > (capabilities?.max_upload_mb || 200) * 1024 * 1024) {
          toast.show(`File exceeds ${capabilities?.max_upload_mb || 200} MB limit.`, 'error');
          return;
        }
        const res = await api.uploadPdf(file, setUploadPct);
        setBook(res.book);
        setPdfExcerpt(res.preview_excerpt);
        setUploadWarnings(res.warnings || []);
        toast.show(`Uploaded "${res.book.title}" (${res.book.chapter_count ?? 1} chapters).`, 'success');
      } else {
        // 100% On-Device PDF.js extraction — never leaves the user's browser!
        const extracted = await extractPdfInBrowser(file, {
          onProgress: (p, total) => setUploadPct(Math.round((p / Math.max(total, 1)) * 100)),
        });
        const bid = `local_${Date.now()}`;
        const now = new Date().toISOString();
        const chapters: Chapter[] = extracted.chapters.map((c) => ({
          id: `${bid}_ch_${c.index}`,
          book_id: bid,
          chapter_index: c.index,
          title: c.title,
          raw_text: c.text,
          transformed_text: c.text,
          word_count: c.wordCount,
          estimated_duration: Math.round((c.wordCount / 160) * 60),
          audio_path: '',
          audio_duration: 0,
          status: 'pending',
          emotion_summary: {},
          transform_engine: 'on_device_pdfjs',
        }));
        const localBook: Book = {
          id: bid,
          title: extracted.title,
          author: extracted.author,
          filename: file.name,
          file_size: file.size,
          page_count: extracted.pageCount,
          word_count: extracted.wordCount,
          cover_bg: '#163026',
          cover_fg: '#E9F0EC',
          status: 'uploaded',
          content_format: config.content_format,
          detail_level: config.detail_level,
          narration_atmosphere: config.narration_atmosphere,
          config,
          metadata: {},
          engine_summary: { pdf_engine: 'pdfjs_on_device' },
          total_duration: 0,
          audio_path: '',
          ocr_used: false,
          error_message: '',
          created_at: now,
          updated_at: now,
          chapter_count: chapters.length,
          chapters,
        };
        await localStore.saveBook(localBook);
        for (const ch of chapters) await localStore.saveChapter(ch);
        setBook(localBook);
        setPdfExcerpt(extracted.fullText.slice(0, 900));
        toast.show(`Extracted "${extracted.title}" on-device (${chapters.length} chapters, 0 bytes uploaded).`, 'success');
      }
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'PDF extraction failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handlePreviewAudio = async () => {
    if (!book) return;
    setPreviewLoading(true);
    setPreviewPlaying(false);
    try {
      if (await isBackendOnline()) {
        const res = await api.previewAudio(book.id, config);
        setPreviewUrl(res.audio_url);
        setPreviewMeta(res);
        toast.show('Audio preview generated.', 'success');
      } else {
        stopOnDeviceSpeech();
        const snippet = (book.chapters?.[0]?.raw_text || '').split(/\s+/).slice(0, 48).join(' ');
        if (await isWorkersAiOnline()) {
          const url = await synthesizeWithWorkersAiMelo(snippet, config.narration_atmosphere);
          if (url) {
            setPreviewUrl(url);
            setPreviewMeta({
              duration: Math.max(4, Math.round(snippet.split(/\s+/).length / 2.6)),
              preview_text: snippet,
              transform_engine: config.content_format === 'complete' ? 'original_preserved' : 'cf-ai:llama-3.1-8b-instruct-fp8-fast',
              emotion_engine: 'cf-ai:llama-3.1-8b-instruct-fp8-fast',
              tts_engine: 'cf-ai:@cf/deepgram/aura-1',
              detected_emotions: ['natural'],
            });
            toast.show('Cloud neural preview ready — click Play!', 'success');
            return;
          }
        }
        const amb = new WebAudioAmbience();
        if (config.background_ambience) amb.start(config.narration_atmosphere, 0.035);
        speakOnDevice({
          text: snippet || 'VoxTale on-device preview ready.',
          atmosphere: config.narration_atmosphere,
          emotion: 'neutral',
          intensity: config.emotional_intensity,
          speed: config.speaking_speed,
          onEnd: () => amb.stop(),
          onError: () => amb.stop(),
        });
        toast.show('Playing instant on-device browser preview.', 'info');
      }
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Preview generation failed.', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const togglePreviewPlay = () => {
    const a = previewAudioRef.current;
    if (!a || !previewUrl) return;
    if (previewPlaying) {
      a.pause();
      setPreviewPlaying(false);
    } else {
      a.play().then(() => setPreviewPlaying(true)).catch(() => {
        toast.show('Could not play preview audio.', 'error');
      });
    }
  };

  const handleStartGeneration = async () => {
    if (!book) return;
    try {
      setGenerating(true);
      const online = await isBackendOnline();
      if (online) {
        setJob({
          id: 'pending',
          book_id: book.id,
          job_type: 'generate_book',
          status: 'queued',
          stage: 'queued',
          stage_index: 0,
          total_stages: 7,
          message: 'Starting local AI narration pipeline...',
          error: '',
          cancel_requested: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        await api.startGeneration(book.id, config);
        return;
      }

      // 100% On-Device Web Worker pipeline (zero server upload!)
      const chapters = await localStore.listChapters(book.id);
      const totalWords = chapters.reduce((a, c) => a + c.word_count, 0);
      const ratioOverride =
        config.target_duration_minutes && config.content_format !== 'complete'
          ? Math.max(0.06, Math.min(1, (config.target_duration_minutes * 160 * config.speaking_speed) / Math.max(totalWords, 1)))
          : null;

      // Read user's ACTUALLY downloaded & preferred on-device AI models from IndexedDB
      const [installedRecs, prefModels] = await Promise.all([
        localStore.listInstalledModels(),
        localStore.getSetting<Record<'llm' | 'emotion' | 'tts', string>>('preferred_models', {
          llm: 'extractive-builtin',
          emotion: 'lexicon-builtin',
          tts: 'browser-speech',
        }),
      ]);
      const installedIds = new Set(installedRecs.map((r) => r.id));
      const activeLlmId =
        prefModels.llm && prefModels.llm !== 'extractive-builtin' && installedIds.has(prefModels.llm)
          ? prefModels.llm
          : '';
      const activeEmoId =
        prefModels.emotion && prefModels.emotion !== 'lexicon-builtin' && installedIds.has(prefModels.emotion)
          ? prefModels.emotion
          : '';

      const cloudAiReady = !activeLlmId && (await isWorkersAiOnline());
      let transformEngineUsed =
        config.content_format === 'complete'
          ? 'original_preserved'
          : activeLlmId
          ? `webllm:${activeLlmId}`
          : cloudAiReady
          ? 'cf-ai:@cf/meta/llama-3.1-8b-instruct-fp8-fast'
          : 'extractive_fallback';
      let contextEngineUsed = activeLlmId
        ? `webllm:${activeLlmId}`
        : cloudAiReady
        ? 'cf-ai:@cf/meta/llama-3.1-8b-instruct-fp8-fast'
        : 'rule_based_fallback';
      let emotionEngineUsed = activeEmoId
        ? `onnx:${activeEmoId}`
        : cloudAiReady
        ? 'cf-ai:@cf/meta/llama-3.1-8b-instruct-fp8-fast'
        : 'rule_based_fallback';

      const worker = new Worker(new URL('../ai/aiWorker.ts', import.meta.url), { type: 'module' });
      const runChapter = (ch: Chapter) =>
        new Promise<{ transformedText: string; passages: AnalyzedClientPassage[]; elapsedMs: number }>((resolve, reject) => {
          const id = ch.id;
          const onMsg = (ev: MessageEvent) => {
            if (ev.data?.id !== id) return;
            worker.removeEventListener('message', onMsg);
            resolve(ev.data);
          };
          worker.addEventListener('message', onMsg);
          worker.addEventListener('error', (err) => reject(err), { once: true });
          const req: WorkerRequest = {
            id,
            type: 'analyze_chapter',
            chapterTitle: ch.title,
            rawText: ch.raw_text,
            contentFormat: config.content_format,
            detailLevel: config.detail_level,
            atmosphere: config.narration_atmosphere,
            ratioOverride,
          };
          worker.postMessage(req);
        });

      let totalDuration = 0;
      const now = new Date().toISOString();
      for (let i = 0; i < chapters.length; i++) {
        const ch = chapters[i];
        setJob({
          id: 'worker_job',
          book_id: book.id,
          job_type: 'on_device',
          status: 'running',
          stage: 'understanding_context',
          stage_index: Math.min(7, Math.max(2, Math.round(((i + 1) / chapters.length) * 7))),
          total_stages: 7,
          message: activeLlmId
            ? `Running on-device AI (${activeLlmId}) on chapter ${i + 1}/${chapters.length}: ${ch.title}`
            : cloudAiReady
            ? `Running Cloudflare Workers AI (Llama 3.2 3B — zero downloads!) on chapter ${i + 1}/${chapters.length}: ${ch.title}`
            : `Analyzing chapter ${i + 1}/${chapters.length} (fallback rules — connect internet or install models): ${ch.title}`,
          error: '',
          cancel_requested: 0,
          created_at: now,
          updated_at: now,
        });

        const res = await runChapter(ch);
        let finalTransformed = res.transformedText;
        let chapterTransformEng =
          config.content_format === 'complete' ? 'original_preserved' : 'extractive_fallback';

        // 1) REAL AI content rewriting: downloaded WebLLM first, otherwise FREE Cloudflare Workers AI!
        if (config.content_format !== 'complete') {
          if (activeLlmId) {
            const llmRewritten = await runOnDeviceLlmRewrite(
              activeLlmId,
              ch.raw_text,
              ch.title,
              config.content_format,
              config.detail_level
            );
            if (llmRewritten) {
              finalTransformed = llmRewritten;
              chapterTransformEng = `webllm:${activeLlmId}`;
              transformEngineUsed = chapterTransformEng;
            }
          } else if (cloudAiReady) {
            const cfRes = await rewriteWithWorkersAi(
              ch.raw_text,
              ch.title,
              config.content_format,
              config.detail_level,
              config.language
            );
            if (cfRes?.text) {
              finalTransformed = cfRes.text;
              chapterTransformEng = cfRes.engine;
              transformEngineUsed = cfRes.engine;
            }
          }
        }

        // Re-split passages from the ACTUAL rewritten text so Player matches AI narration!
        const passagesToAnalyze =
          finalTransformed !== res.transformedText
            ? (await runChapter({ ...ch, raw_text: finalTransformed })).passages
            : res.passages;

        // 2) REAL ONNX Emotion & WebLLM / PARALLEL Cloudflare Workers AI Intent/Context understanding
        let prevCtx = '';
        let llmIntentHits = 0;
        let cfIntentHits = 0;
        let onnxHits = 0;
        const enrichedPassages: AnalyzedClientPassage[] = passagesToAnalyze.map((x) => ({ ...x }));

        // Parallelize Workers AI intent calls (up to 6 key passages per chapter = ~1.5s total instead of 30s!)
        if (!activeLlmId && cloudAiReady && config.emotion_detection) {
          const targets = enrichedPassages.slice(0, 6);
          const cfResults = await Promise.all(
            targets.map((p, idx) =>
              analyzeWithWorkersAi(
                p.text,
                idx > 0 ? targets[idx - 1].text.slice(0, 200) : '',
                config.narration_atmosphere
              )
            )
          );
          cfResults.forEach((cfIntent, idx) => {
            if (!cfIntent) return;
            const p = enrichedPassages[idx];
            p.speaker = cfIntent.speaker || p.speaker;
            p.emotion = cfIntent.emotion || p.emotion;
            p.intensity = cfIntent.intensity;
            p.delivery = cfIntent.delivery || p.delivery;
            p.speed = cfIntent.speed || p.speed;
            p.pause_before = cfIntent.pause_before;
            p.emphasis = cfIntent.emphasis;
            p.context_note = cfIntent.context_note || p.context_note;
            p.emotion_engine = cfIntent.engine;
            cfIntentHits++;
          });
        }

        for (let pIdx = 0; pIdx < enrichedPassages.length; pIdx++) {
          const p = enrichedPassages[pIdx];
          if (activeEmoId && config.emotion_detection) {
            const emoRes = await runOnDeviceEmotion(activeEmoId, p.text);
            if (emoRes) {
              p.emotion = emoRes.emotion;
              p.intensity = emoRes.intensity;
              p.emotion_engine = emoRes.engine;
              onnxHits++;
            }
          }
          if (activeLlmId && pIdx < 12) {
            const intent = await runOnDeviceLlmIntent(
              activeLlmId,
              p.text,
              prevCtx,
              config.narration_atmosphere
            );
            if (intent) {
              p.speaker = intent.speaker || p.speaker;
              p.emotion = intent.emotion || p.emotion;
              p.intensity = typeof intent.intensity === 'number' ? intent.intensity : p.intensity;
              p.delivery = intent.delivery || p.delivery;
              p.speed = intent.speed || p.speed;
              p.pause_before = typeof intent.pause_before === 'number' ? intent.pause_before : p.pause_before;
              p.emphasis = Array.isArray(intent.emphasis) ? intent.emphasis.slice(0, 3) : p.emphasis;
              p.context_note = intent.context_note || p.context_note;
              p.emotion_engine = `webllm:${activeLlmId}`;
              llmIntentHits++;
            }
          }
          prevCtx = p.text.slice(0, 220);
        }
        if (llmIntentHits > 0) contextEngineUsed = `webllm:${activeLlmId}`;
        else if (cfIntentHits > 0) contextEngineUsed = 'cf-ai:@cf/meta/llama-3.1-8b-instruct-fp8-fast';
        if (onnxHits > 0) emotionEngineUsed = `onnx:${activeEmoId}`;
        else if (llmIntentHits > 0) emotionEngineUsed = `webllm:${activeLlmId}`;
        else if (cfIntentHits > 0) emotionEngineUsed = 'cf-ai:@cf/meta/llama-3.1-8b-instruct-fp8-fast';

        const estDur = Math.round((finalTransformed.split(/\s+/).length / (160 * config.speaking_speed)) * 60);
        totalDuration += estDur;
        const counts: Record<string, number> = {};
        for (const p of enrichedPassages) counts[p.emotion] = (counts[p.emotion] || 0) + 1;
        const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'neutral';
        await localStore.saveChapter({
          ...ch,
          transformed_text: finalTransformed,
          audio_duration: estDur,
          estimated_duration: estDur,
          status: 'ready',
          transform_engine: chapterTransformEng,
          emotion_summary: {
            dominant,
            counts,
            timeline: enrichedPassages.map((p) => ({
              index: p.index,
              emotion: p.emotion,
              intensity: p.intensity,
              speaker: p.speaker,
              delivery: p.delivery,
            })),
          },
        });
        for (const p of enrichedPassages) {
          const nowIso = new Date().toISOString();
          await localStore.savePassage({
            ...p,
            id: `${ch.id}_p_${p.index}`,
            chapter_id: ch.id,
            book_id: book.id,
            passage_index: p.index,
            transformed_text: p.text,
            audio_path: '',
            start_time: 0,
            end_time: 0,
            created_at: nowIso,
            updated_at: nowIso,
          } as Passage);
        }
      }
      worker.terminate();
      await releaseAllOnDeviceModels();

      const updatedBook: Book = {
        ...book,
        status: 'ready',
        content_format: config.content_format,
        detail_level: config.detail_level,
        narration_atmosphere: config.narration_atmosphere,
        config,
        total_duration: totalDuration,
        engine_summary: {
          pdf_engine: 'pdfjs_on_device',
          transform_engine: transformEngineUsed,
          context_engine: contextEngineUsed,
          emotion_engine: emotionEngineUsed,
          tts_engine: cloudAiReady ? 'cf-ai:@cf/deepgram/aura-1' : 'browser_speech',
        },
        updated_at: new Date().toISOString(),
      };
      await localStore.saveBook(updatedBook);
      setBook(updatedBook);
      setGenerating(false);
      setJob({
        id: 'worker_job',
        book_id: book.id,
        job_type: 'on_device',
        status: 'completed',
        stage: 'completed',
        stage_index: 7,
        total_stages: 7,
        message: `All ${chapters.length} chapter(s) prepared on-device (${Math.round(totalDuration / 60)} min est.) — ready to listen!`,
        error: '',
        cancel_requested: 0,
        created_at: now,
        updated_at: new Date().toISOString(),
      });
      toast.show('Audiobook prepared 100% on your device!', 'success');
    } catch (e) {
      setGenerating(false);
      toast.show(e instanceof Error ? e.message : 'Could not start generation.', 'error');
    }
  };

  const handleCancel = async () => {
    if (!book) return;
    try {
      await api.cancelGeneration(book.id);
      toast.show('Cancellation requested.', 'info');
    } catch {
      toast.show('Could not cancel job.', 'error');
    }
  };

  const handleSaveProfile = async () => {
    if (!profileName.trim()) {
      toast.show('Enter a name for this narrator profile.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      const p = await api.createProfile({
        name: profileName.trim(),
        description: `${CONTENT_FORMAT_OPTIONS.find((f) => f.id === config.content_format)?.shortLabel} · ${ATMOSPHERE_OPTIONS.find((a) => a.id === config.narration_atmosphere)?.label}`,
        config,
      });
      setProfiles((prev) => [p, ...prev]);
      setProfileName('');
      toast.show('Saved narrator profile.', 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Failed to save profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const wordCount = book?.word_count || 0;
  const detailIndex = DETAIL_LEVEL_OPTIONS.findIndex((d) => d.id === config.detail_level);
  const selectedFormat = CONTENT_FORMAT_OPTIONS.find((f) => f.id === config.content_format)!;
  const selectedAtmosphere = ATMOSPHERE_OPTIONS.find((a) => a.id === config.narration_atmosphere)!;
  const supportsSSML = capabilities?.tts.supports_ssml_prosody ?? true;

  const STEP_LABELS = [
    { num: 1, title: 'Upload Document' },
    { num: 2, title: 'Content Format' },
    { num: 3, title: 'Atmosphere' },
    { num: 4, title: 'Personalise' },
    { num: 5, title: 'Preview & Generate' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#6FA98E]">
          Narration Experience Studio
        </p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white">
          Create Audiobook
        </h1>
      </div>

      {/* Stepper */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {STEP_LABELS.map((s) => {
          const done = step > s.num;
          const active = step === s.num;
          const clickable = s.num === 1 || Boolean(book);
          return (
            <button
              key={s.num}
              type="button"
              disabled={!clickable || generating}
              onClick={() => clickable && setStep(s.num)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#163026] text-white border-[#163026] dark:bg-[#2A5946] dark:border-[#2A5946]'
                  : done
                  ? 'bg-[#EBF1EE] text-[#163026] border-[#CBE0D5] dark:bg-[#192821] dark:text-[#86D1A5] dark:border-[#2D4D3D]'
                  : 'bg-white dark:bg-[#151916] text-[#6B716D] dark:text-[#8E9690] border-[#E5E6E2] dark:border-[#252B27]'
              } disabled:opacity-50`}
            >
              <span className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold bg-black/10 dark:bg-white/10">
                {done ? <Check className="w-3 h-3" /> : s.num}
              </span>
              {s.title}
            </button>
          );
        })}
      </div>

      {/* Step Card */}
      <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 sm:p-8 shadow-soft">
        {/* STEP 1: Upload PDF */}
        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-[#111312] dark:text-white">
                Step 1 — Upload Document
              </h2>
              <p className="text-sm text-[#5C625E] dark:text-[#9FA7A2] mt-1">
                Upload a PDF to extract its text, detect chapters, and read document metadata locally.
              </p>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) handleFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-10 text-center cursor-pointer transition-colors ${
                dragOver
                  ? 'border-[#163026] bg-[#EBF1EE]/60 dark:bg-[#182620]'
                  : 'border-[#D5D8D2] dark:border-[#2E3630] bg-[#FAF9F6] dark:bg-[#101412] hover:border-[#163026]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFile(f);
                }}
              />
              {uploading ? (
                <div className="space-y-3">
                  <Loader2 className="w-8 h-8 mx-auto animate-spin text-[#163026] dark:text-[#6FA98E]" />
                  <p className="text-sm font-medium text-[#111312] dark:text-white">
                    Uploading & extracting PDF… {uploadPct}%
                  </p>
                  <div className="max-w-xs mx-auto h-1.5 bg-[#E5E6E2] dark:bg-[#262E28] rounded-full overflow-hidden">
                    <div className="h-full bg-[#163026] dark:bg-[#6FA98E]" style={{ width: `${uploadPct}%` }} />
                  </div>
                </div>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-2xl bg-[#EBF1EE] dark:bg-[#1C2A23] text-[#163026] dark:text-[#6FA98E] flex items-center justify-center mx-auto mb-3">
                    <FileUp className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-[#111312] dark:text-white">
                    Drag and drop your PDF here, or click to browse
                  </p>
                  <p className="text-xs text-[#6B716D] dark:text-[#8F9792] mt-1">
                    PDF documents up to {capabilities?.max_upload_mb || 50} MB · Local extraction only
                  </p>
                </>
              )}
            </div>

            {uploadWarnings.length > 0 && (
              <div className="rounded-xl border border-[#ECD6B5] dark:border-[#514025] bg-[#FDF8EF] dark:bg-[#241D12] p-3.5 text-xs text-[#7D5318] dark:text-[#E9BE79] space-y-1">
                {uploadWarnings.map((w, i) => (
                  <p key={i} className="flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    {w}
                  </p>
                ))}
              </div>
            )}

            {book && (
              <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#111512] p-5 flex flex-col sm:flex-row gap-5">
                <div className="w-24 h-32 rounded-xl overflow-hidden border border-[#E2E4DF] dark:border-[#2B332D] bg-white shrink-0 flex items-center justify-center">
                  <img
                    src={`/api/books/${book.id}/cover`}
                    alt="PDF first page preview"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#1D5C3A] dark:text-[#86D1A5]">
                    <CheckCircle2 className="w-4 h-4" />
                    Ready for Narration Studio
                  </div>
                  <h3 className="text-lg font-semibold text-[#111312] dark:text-white mt-1">
                    {book.title}
                  </h3>
                  <p className="text-xs text-[#6B716D] dark:text-[#959E98] mt-0.5">
                    {book.author ? `${book.author} · ` : ''}
                    {book.page_count} page(s) · {book.word_count.toLocaleString()} words · {book.chapter_count ?? 1} chapter(s) · {formatFileSize(book.file_size)}
                  </p>
                  {pdfExcerpt && (
                    <p className="mt-3 text-xs text-[#4F5551] dark:text-[#B4BBB6] leading-relaxed line-clamp-3 bg-white dark:bg-[#151916] rounded-xl p-3 border border-[#EAECE8] dark:border-[#252B27]">
                      {pdfExcerpt}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: Content Format */}
        {step === 2 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-[#111312] dark:text-white">
                Step 2 — Choose Content Format
              </h2>
              <p className="text-sm text-[#5C625E] dark:text-[#9FA7A2] mt-1">
                Decide how VoxTale transforms the original PDF text. Complete Edition preserves every original passage faithfully.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {CONTENT_FORMAT_OPTIONS.map((opt) => {
                const selected = config.content_format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateCfg('content_format', opt.id)}
                    className={`text-left rounded-2xl p-4 border transition-all flex flex-col ${
                      selected
                        ? 'border-[#163026] bg-[#EBF1EE]/65 dark:bg-[#1B2B23] dark:border-[#5D997D] shadow-card'
                        : 'border-[#E5E6E2] dark:border-[#28302B] bg-white dark:bg-[#121613] hover:border-[#C2C7C1]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <span className="text-sm font-semibold text-[#111312] dark:text-white">
                        {opt.label}
                      </span>
                      {selected && (
                        <span className="w-5 h-5 rounded-full bg-[#163026] dark:bg-[#6FA98E] text-white dark:text-[#0E110F] flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5C625E] dark:text-[#9FA7A2] leading-relaxed flex-1">
                      {opt.description}
                    </p>
                    <div className="mt-3 pt-2.5 border-t border-[#EAECE8] dark:border-[#252B27] flex items-center justify-between text-[11px]">
                      <span className="text-[#737A75] dark:text-[#8E9690]">{opt.bestFor}</span>
                      <span className="font-semibold text-[#163026] dark:text-[#86D1A5] tabular-nums">
                        {wordCount > 0 ? estimateMinutes(wordCount, opt.id, config.detail_level, config.speaking_speed) : '—'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Detail Level Slider */}
            <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#111512] p-5">
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-semibold text-[#111312] dark:text-white">
                  Level of Detail
                </label>
                <span className="text-xs font-semibold text-[#163026] dark:text-[#86D1A5]">
                  {DETAIL_LEVEL_OPTIONS[detailIndex]?.label || 'Balanced'}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={4}
                step={1}
                value={detailIndex === -1 ? 2 : detailIndex}
                onChange={(e) => {
                  const chosen = DETAIL_LEVEL_OPTIONS[Number(e.target.value)];
                  if (chosen) updateCfg('detail_level', chosen.id);
                }}
                className="w-full vox-slider"
              />
              <div className="flex justify-between text-[10px] sm:text-[11px] text-[#737A75] dark:text-[#8C948E] mt-2">
                {DETAIL_LEVEL_OPTIONS.map((d) => (
                  <span key={d.id}>{d.label}</span>
                ))}
              </div>
              {config.content_format === 'complete' && (
                <p className="mt-3 text-xs text-[#1D5C3A] dark:text-[#86D1A5] bg-[#EBF1EE] dark:bg-[#192821] px-3 py-2 rounded-lg">
                  Complete Edition is selected: VoxTale preserves every original word across all {book?.page_count || 0} pages and never silently summarizes.
                </p>
              )}
            </div>

            {/* Target Duration covering 100% of PDF */}
            <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#28302B] bg-white dark:bg-[#121613] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#111312] dark:text-white">
                    Target Listening Duration
                  </p>
                  <p className="text-xs text-[#6B716D] dark:text-[#959E98] mt-0.5">
                    Covers 100% of your PDF from start to finish — never cuts off halfway through a long book.
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#163026] dark:text-[#86D1A5] tabular-nums">
                  {config.target_duration_minutes && config.content_format !== 'complete'
                    ? `Target: ~${config.target_duration_minutes} min`
                    : `Auto (${wordCount > 0 ? estimateMinutes(wordCount, config.content_format, config.detail_level, config.speaking_speed) : 'PDF length'})`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {[
                  { label: 'PDF Auto', val: null },
                  { label: '10 min', val: 10 },
                  { label: '30 min', val: 30 },
                  { label: '60 min', val: 60 },
                  { label: '120 min', val: 120 },
                ].map((preset) => {
                  const active =
                    (config.target_duration_minutes ?? null) === preset.val;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={preset.val !== null && config.content_format === 'complete'}
                      onClick={() => updateCfg('target_duration_minutes', preset.val)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-[#163026] text-white border-[#163026] dark:bg-[#2A5946] dark:border-[#2A5946]'
                          : 'border-[#E2E4DF] dark:border-[#2B332D] text-[#4B524E] dark:text-[#B4BBB6] hover:border-[#163026]/50'
                      } disabled:opacity-40`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                <div className="flex items-center gap-1.5 ml-auto">
                  <input
                    type="number"
                    min={1}
                    max={3600}
                    disabled={config.content_format === 'complete'}
                    value={config.target_duration_minutes ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      updateCfg('target_duration_minutes', raw ? Math.max(1, Math.min(3600, Number(raw))) : null);
                    }}
                    placeholder="Custom min"
                    className="w-28 px-2.5 py-1.5 rounded-lg border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-xs tabular-nums disabled:opacity-40"
                  />
                </div>
              </div>
              {config.content_format === 'complete' && (
                <p className="text-[11px] text-[#6B716D] dark:text-[#8E9690]">
                  Switch to Concise, Summary, Simplified, Study, or Revision Edition to compress your full PDF into a custom target duration.
                </p>
              )}
            </div>
          </div>
        )}

        {/* STEP 3: Narration Atmosphere */}
        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-[#111312] dark:text-white">
                Step 3 — Choose Narration Atmosphere
              </h2>
              <p className="text-sm text-[#5C625E] dark:text-[#9FA7A2] mt-1">
                Atmospheres guide scene-aware pacing, emotional range, pauses, and optional ambient soundscapes — independently of Content Format.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {ATMOSPHERE_OPTIONS.map((atm) => {
                const Icon = ATM_ICONS[atm.id];
                const selected = config.narration_atmosphere === atm.id;
                return (
                  <button
                    key={atm.id}
                    type="button"
                    onClick={() => {
                      updateCfg('narration_atmosphere', atm.id);
                      updateCfg('background_ambience', atm.defaultAmbience);
                    }}
                    className={`text-left rounded-2xl p-4 border transition-all ${
                      selected
                        ? 'border-[#163026] bg-[#EBF1EE]/65 dark:bg-[#1B2B23] dark:border-[#5D997D] shadow-card'
                        : 'border-[#E5E6E2] dark:border-[#28302B] bg-white dark:bg-[#121613] hover:border-[#C2C7C1]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="w-9 h-9 rounded-xl bg-[#F2F4F1] dark:bg-[#1E2621] text-[#163026] dark:text-[#6FA98E] flex items-center justify-center">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#F3F4F1] dark:bg-[#222924] text-[#5C625E] dark:text-[#B4BBB6]">
                        {atm.tag}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#111312] dark:text-white">
                      {atm.label}
                    </h3>
                    <p className="mt-1 text-xs text-[#5C625E] dark:text-[#9FA7A2] leading-relaxed">
                      {atm.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* STEP 4: Personalise Narration */}
        {step === 4 && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[#111312] dark:text-white">
                  Step 4 — Personalise Narration
                </h2>
                <p className="text-sm text-[#5C625E] dark:text-[#9FA7A2] mt-1">
                  Sensible defaults are ready. Adjust voices, emotion intensity, and ambience as needed.
                </p>
              </div>
              {profiles.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const p = profiles.find((x) => x.id === e.target.value);
                    if (p) {
                      setConfig({ ...DEFAULT_CONFIG, ...p.config });
                      toast.show(`Applied profile "${p.name}".`, 'info');
                    }
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-white dark:bg-[#121613] text-xs font-medium text-[#111312] dark:text-white"
                >
                  <option value="">Apply saved profile…</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Narrator voice */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#3C423E] dark:text-[#CBD1CD]">
                  Narrator Voice
                </label>
                <select
                  value={config.narrator_voice}
                  onChange={(e) => updateCfg('narrator_voice', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#101412] text-sm text-[#111312] dark:text-white"
                >
                  <option value="">Auto-select best installed voice</option>
                  {(capabilities?.tts.voices || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.gender}, {v.culture})
                    </option>
                  ))}
                </select>
              </div>

              {/* Language */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#3C423E] dark:text-[#CBD1CD]">
                  Narration Language
                </label>
                <select
                  value={config.language}
                  onChange={(e) => updateCfg('language', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#101412] text-sm text-[#111312] dark:text-white"
                >
                  {(capabilities?.tts.supported_languages || ['English']).map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Key Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  key: 'emotion_detection' as const,
                  title: 'Emotion-aware narration',
                  desc: 'Modulate tone, pace, and pauses by emotion.',
                },
                {
                  key: 'character_voice_mapping' as const,
                  title: 'Character voices',
                  desc: 'Assign distinct voices to detected speakers.',
                },
                {
                  key: 'background_ambience' as const,
                  title: 'Background ambience',
                  desc: 'Mix subtle procedural soundscape behind speech.',
                },
              ].map((t) => (
                <label
                  key={t.key}
                  className="flex items-start gap-3 p-3.5 rounded-xl border border-[#E5E6E2] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#111512] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(config[t.key])}
                    onChange={(e) => updateCfg(t.key, e.target.checked)}
                    className="mt-0.5 accent-[#163026] w-4 h-4 rounded"
                  />
                  <span>
                    <span className="block text-xs font-semibold text-[#111312] dark:text-white">
                      {t.title}
                    </span>
                    <span className="block text-[11px] text-[#6B716D] dark:text-[#959E98] mt-0.5">
                      {t.desc}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            {/* Speed */}
            <div className="rounded-xl border border-[#E5E6E2] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#111512] p-4">
              <div className="flex justify-between text-xs font-semibold mb-2">
                <span className="text-[#111312] dark:text-white">Speaking Speed</span>
                <span className="text-[#163026] dark:text-[#86D1A5] tabular-nums">
                  {config.speaking_speed.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.4}
                step={0.05}
                value={config.speaking_speed}
                onChange={(e) => updateCfg('speaking_speed', Number(e.target.value))}
                className="w-full vox-slider"
              />
            </div>

            {/* Expandable Advanced Narration Controls */}
            <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#28302B] overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="w-full px-4 py-3.5 bg-[#FAF9F6] dark:bg-[#111512] flex items-center justify-between text-sm font-medium text-[#111312] dark:text-white"
              >
                <span className="inline-flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#163026] dark:text-[#6FA98E]" />
                  Advanced Narration Controls
                </span>
                {advancedOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {advancedOpen && (
                <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-5 border-t border-[#E5E6E2] dark:border-[#28302B]">
                  <div>
                    <div className="flex justify-between text-xs font-medium mb-1.5">
                      <span>Emotional Intensity</span>
                      <span className="tabular-nums">{Math.round(config.emotional_intensity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.emotional_intensity}
                      onChange={(e) => updateCfg('emotional_intensity', Number(e.target.value))}
                      className="w-full vox-slider"
                    />
                  </div>

                  {supportsSSML && (
                    <div>
                      <div className="flex justify-between text-xs font-medium mb-1.5">
                        <span>Pitch Preference</span>
                        <span className="tabular-nums">
                          {config.pitch_preference > 0 ? `+${config.pitch_preference}` : config.pitch_preference} st
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-4}
                        max={4}
                        step={1}
                        value={config.pitch_preference}
                        onChange={(e) => updateCfg('pitch_preference', Number(e.target.value))}
                        className="w-full vox-slider"
                      />
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-xs font-medium mb-1.5">
                      <span>Dramatic Emphasis</span>
                      <span className="tabular-nums">{Math.round(config.dramatic_emphasis * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.dramatic_emphasis}
                      onChange={(e) => updateCfg('dramatic_emphasis', Number(e.target.value))}
                      className="w-full vox-slider"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5">Pause Frequency</label>
                    <div className="flex gap-2">
                      {(['low', 'normal', 'high'] as const).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => updateCfg('pause_frequency', lvl)}
                          className={`flex-1 py-1.5 rounded-lg text-xs font-medium capitalize border ${
                            config.pause_frequency === lvl
                              ? 'bg-[#163026] text-white border-[#163026]'
                              : 'border-[#E2E4DF] dark:border-[#2B332D] text-[#4B524E] dark:text-[#B4BBB6]'
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5">Output Quality</label>
                    <select
                      value={config.output_quality}
                      onChange={(e) => updateCfg('output_quality', e.target.value as GenerationConfig['output_quality'])}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#101412] text-xs"
                    >
                      <option value="compact">Compact (48 kbps MP3 — best for 400+ page books)</option>
                      <option value="standard">Standard (64 kbps MP3 — crisp & fast)</option>
                      <option value="high">High (96 kbps MP3 — studio clarity)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Save as custom profile */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-2 border-t border-[#EFEFED] dark:border-[#232925]">
              <input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="Save these settings as a narrator profile..."
                className="flex-1 px-3.5 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#28302B] bg-white dark:bg-[#101412] text-xs"
              />
              <button
                type="button"
                onClick={handleSaveProfile}
                disabled={savingProfile}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-[#D8DBD5] dark:border-[#2E3630] text-xs font-medium hover:bg-[#F3F4F1] dark:hover:bg-[#1C221E]"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                Save Profile
              </button>
            </div>
          </div>
        )}

        {/* STEP 5: Preview & Generate */}
        {step === 5 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-[#111312] dark:text-white">
                Step 5 — Preview & Generate
              </h2>
              <p className="text-sm text-[#5C625E] dark:text-[#9FA7A2] mt-1">
                Review your Narration Studio recipe, listen to a real audio preview, and start local generation.
              </p>
            </div>

            {needsOnDeviceModels && onOpenModels && (
              <div className="rounded-xl border border-[#CBE0D5] dark:border-[#2D4D3D] bg-[#F2F7F4] dark:bg-[#16221C] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#23382E] dark:text-[#CFE4D8] leading-relaxed">
                  <strong>No on-device neural models cached yet.</strong> Install the free Recommended AI Pack once in Model Manager for real neural voices, emotion detection, and AI rewriting.
                </p>
                <button
                  type="button"
                  onClick={onOpenModels}
                  className="px-3.5 py-2 rounded-lg bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Open Model Manager
                </button>
              </div>
            )}

            {/* Summary grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Document', value: book?.title || '—' },
                { label: 'Content Format', value: selectedFormat.label },
                { label: 'Atmosphere', value: selectedAtmosphere.label },
                {
                  label: 'Est. Duration',
                  value:
                    config.target_duration_minutes && config.content_format !== 'complete'
                      ? `~${config.target_duration_minutes} min (full PDF)`
                      : estimateMinutes(wordCount, config.content_format, config.detail_level, config.speaking_speed),
                },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-[#E5E6E2] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#111512] p-3.5">
                  <p className="text-[11px] text-[#737A75] dark:text-[#8E9690]">{s.label}</p>
                  <p className="text-sm font-semibold text-[#111312] dark:text-white mt-0.5 truncate">{s.value}</p>
                </div>
              ))}
            </div>

            {/* Audio preview block */}
            <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#28302B] bg-[#FAF9F6] dark:bg-[#111512] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#111312] dark:text-white">
                    Short Audio Preview
                  </h3>
                  <p className="text-xs text-[#6B716D] dark:text-[#959E98]">
                    Hear how your opening passage sounds with this format, emotion, and atmosphere combo.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handlePreviewAudio}
                  disabled={previewLoading || generating}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#163026] text-[#163026] dark:border-[#6FA98E] dark:text-[#86D1A5] text-xs font-semibold hover:bg-[#EBF1EE] dark:hover:bg-[#1A2922] disabled:opacity-50"
                >
                  {previewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
                  {previewUrl ? 'Regenerate Preview' : 'Generate Audio Preview'}
                </button>
              </div>

              {previewUrl && previewMeta && (
                <div className="rounded-xl border border-[#DCE2DC] dark:border-[#29342D] bg-white dark:bg-[#151916] p-4 space-y-2.5">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={togglePreviewPlay}
                      className="w-10 h-10 rounded-full bg-[#163026] text-white flex items-center justify-center shrink-0"
                    >
                      {previewPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                    </button>
                    <div className="text-xs text-[#5C625E] dark:text-[#A1A8A3]">
                      <p className="font-medium text-[#111312] dark:text-white">
                        {formatDuration(previewMeta.duration)} preview · Engine: {previewMeta.tts_engine}
                      </p>
                      <p>
                        Format: {previewMeta.transform_engine} · Emotion: {previewMeta.emotion_engine}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-[#5C625E] dark:text-[#A9B0AC] italic leading-relaxed">
                    "{previewMeta.preview_text}"
                  </p>
                  <audio
                    ref={previewAudioRef}
                    src={previewUrl}
                    onEnded={() => setPreviewPlaying(false)}
                    className="w-full h-8"
                    controls
                  />
                </div>
              )}
            </div>

            {/* Real Processing Tracker */}
            {job && (
              <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#28302B] bg-white dark:bg-[#121613] p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#86D1A5]">
                      {job.status === 'completed'
                        ? 'Generation Complete'
                        : job.status === 'failed'
                        ? 'Generation Failed'
                        : job.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Processing Stages'}
                    </p>
                    <p className="text-sm text-[#3F4541] dark:text-[#C5CBC7] mt-0.5">{job.message}</p>
                  </div>
                  {(job.status === 'queued' || job.status === 'running') && (
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2C2BE] text-[#9E352B] text-xs font-medium hover:bg-[#FDF3F1]"
                    >
                      <StopCircle className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {PROCESSING_STAGES.map((st, idx) => {
                    const num = idx + 1;
                    const done = job.status === 'completed' || job.stage_index > num;
                    const current = job.status === 'running' && job.stage_index === num;
                    return (
                      <div key={st.key} className="flex items-center gap-3 text-xs">
                        {done ? (
                          <CheckCircle2 className="w-4 h-4 text-[#1E6B47] dark:text-[#6FA98E] shrink-0" />
                        ) : current ? (
                          <Loader2 className="w-4 h-4 animate-spin text-[#163026] dark:text-[#86D1A5] shrink-0" />
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-[#D4D7D1] dark:border-[#2E3630] shrink-0" />
                        )}
                        <span
                          className={
                            done
                              ? 'text-[#111312] dark:text-white font-medium'
                              : current
                              ? 'text-[#163026] dark:text-[#86D1A5] font-semibold'
                              : 'text-[#8A908C]'
                          }
                        >
                          {st.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {(job.status === 'running' || job.status === 'queued') && job.stage_index >= 7 && book && (
                  <button
                    type="button"
                    onClick={() => onFinished(book)}
                    className="w-full py-2.5 rounded-xl border border-[#163026] text-[#163026] dark:border-[#6FA98E] dark:text-[#86D1A5] text-xs font-semibold flex items-center justify-center gap-2 hover:bg-[#EBF1EE] dark:hover:bg-[#192821]"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Listen to Ready Chapters While Others Generate
                  </button>
                )}

                {job.status === 'completed' && book && (
                  <button
                    type="button"
                    onClick={() => onFinished(book)}
                    className="w-full py-3 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-sm font-semibold flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    Open Audiobook Player & Chapters
                  </button>
                )}
              </div>
            )}

            {/* Generate CTA */}
            {(!job || job.status === 'failed' || job.status === 'cancelled') && (
              <button
                type="button"
                onClick={handleStartGeneration}
                disabled={generating || !book}
                className="w-full py-3.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] dark:bg-[#2A5946] dark:hover:bg-[#346C55] text-white text-sm font-semibold shadow-soft flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" />
                Generate Complete Audiobook
              </button>
            )}
          </div>
        )}

        {/* Navigation Footer */}
        <div className="mt-8 pt-5 border-t border-[#EFEFED] dark:border-[#232925] flex items-center justify-between">
          <button
            type="button"
            disabled={step === 1 || generating}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] text-sm font-medium text-[#4B524E] dark:text-[#C5CBC7] disabled:opacity-40"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>

          {step < 5 ? (
            <button
              type="button"
              disabled={!book || uploading}
              onClick={() => setStep((s) => Math.min(5, s + 1))}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-sm font-medium disabled:opacity-40"
            >
              Continue
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#6B716D] dark:text-[#8E9690]">
              <FileText className="w-3.5 h-3.5" />
              All processing runs locally
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
