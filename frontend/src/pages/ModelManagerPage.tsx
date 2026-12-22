import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { detectHardware, type HardwareReport, type ProfileId } from '../ai/hardware';
import {
  ADAPTIVE_PROFILES,
  checkModelCompatibility,
  MODEL_CATALOG,
  type ModelCategory,
  type OnDeviceModel,
} from '../ai/modelCatalog';
import {
  downloadModelOnDemand,
  probeOptionalBackend,
  removeCachedModel,
  type DownloadProgress,
} from '../ai/onDeviceRuntime';
import { localStore, type InstalledModelRecord } from '../ai/storage';
import { useToast } from '../components/Toast';

export function ModelManagerPage() {
  const toast = useToast();
  const [hw, setHw] = useState<HardwareReport | null>(null);
  const [detecting, setDetecting] = useState(true);
  const [profile, setProfile] = useState<ProfileId>('lite');
  const [installed, setInstalled] = useState<Record<string, InstalledModelRecord>>({});
  const [preferred, setPreferred] = useState<Record<ModelCategory, string>>({
    llm: 'extractive-builtin',
    emotion: 'lexicon-builtin',
    tts: 'browser-speech',
  });
  const [downloading, setDownloading] = useState<Record<string, DownloadProgress>>({});
  const [backendOnline, setBackendOnline] = useState<boolean>(false);

  const loadAll = async () => {
    setDetecting(true);
    try {
      const [report, recs, savedProfile, savedPref, bOk] = await Promise.all([
        detectHardware(),
        localStore.listInstalledModels(),
        localStore.getSetting<ProfileId | null>('adaptive_profile', null),
        localStore.getSetting<Record<ModelCategory, string> | null>('preferred_models', null),
        probeOptionalBackend(),
      ]);
      setHw(report);
      setBackendOnline(bOk);
      const map: Record<string, InstalledModelRecord> = {};
      for (const r of recs) map[r.id] = r;
      setInstalled(map);

      const chosenProfile = savedProfile || report.recommendedProfile;
      setProfile(chosenProfile);
      if (savedPref) {
        setPreferred(savedPref);
      } else {
        const spec = ADAPTIVE_PROFILES[chosenProfile];
        setPreferred({
          llm: spec.recommendedLlmId,
          emotion: spec.recommendedEmotionId,
          tts: spec.recommendedTtsId,
        });
      }
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const selectProfile = async (id: ProfileId) => {
    setProfile(id);
    await localStore.setSetting('adaptive_profile', id);
    toast.show(`Switched adaptive profile to ${ADAPTIVE_PROFILES[id].label}.`, 'success');
  };

  const setPreferredModel = async (m: OnDeviceModel) => {
    // Always read latest saved map from IndexedDB to avoid stale-state overwrites during pack installs
    const latest = await localStore.getSetting<Record<ModelCategory, string>>('preferred_models', {
      llm: 'extractive-builtin',
      emotion: 'lexicon-builtin',
      tts: 'browser-speech',
    });
    const next = { ...latest, [m.category]: m.id };
    setPreferred(next);
    await localStore.setSetting('preferred_models', next);
    toast.show(`Preferred ${m.category.toUpperCase()} model set to ${m.name}.`, 'success');
  };

  const handleDownload = async (m: OnDeviceModel) => {
    try {
      setDownloading((prev) => ({
        ...prev,
        [m.id]: { modelId: m.id, progress: 2, statusText: 'Starting…' },
      }));
      await downloadModelOnDemand(m, (p) => {
        setDownloading((prev) => ({ ...prev, [m.id]: p }));
      });
      const recs = await localStore.listInstalledModels();
      const map: Record<string, InstalledModelRecord> = {};
      for (const r of recs) map[r.id] = r;
      setInstalled(map);
      // Automatically activate the newly downloaded model as preferred!
      await setPreferredModel(m);
    } catch (e) {
      toast.show(
        e instanceof Error ? e.message : `Could not download ${m.name}. Check browser compatibility or network.`,
        'error'
      );
    } finally {
      setDownloading((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
    }
  };

  const handleRemove = async (m: OnDeviceModel) => {
    await removeCachedModel(m.id);
    setInstalled((prev) => {
      const next = { ...prev };
      delete next[m.id];
      return next;
    });
    if (preferred[m.category] === m.id) {
      const fallback = MODEL_CATALOG.find((x) => x.category === m.category && x.builtIn);
      if (fallback) await setPreferredModel(fallback);
    }
    toast.show(`Removed cached model ${m.name}.`, 'info');
  };

  const handleClearAll = async () => {
    if (!window.confirm('Clear all downloaded on-device AI model caches from this browser?')) return;
    await localStore.clearAllModelCaches();
    setInstalled({});
    const defaults = {
      llm: 'extractive-builtin',
      emotion: 'lexicon-builtin',
      tts: 'browser-speech',
    };
    setPreferred(defaults);
    await localStore.setSetting('preferred_models', defaults);
    toast.show('All cached model data cleared.', 'success');
    loadAll();
  };

  const installPack = async (includeLlm: boolean) => {
    const ids = includeLlm
      ? [
          'kokoro-82m-q8',
          'onnx-community/emotion-english-distilroberta-base-ONNX',
          'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
        ]
      : ['kokoro-82m-q8', 'onnx-community/emotion-english-distilroberta-base-ONNX'];
    for (const id of ids) {
      if (installed[id]) continue;
      const model = MODEL_CATALOG.find((m) => m.id === id);
      if (!model) continue;
      const compat = checkModelCompatibility(model, hw);
      if (!compat.compatible) {
        toast.show(`Skipped ${model.name}: ${compat.reason}`, 'info');
        continue;
      }
      await handleDownload(model);
    }
  };

  const packInstalled =
    Boolean(installed['kokoro-82m-q8']) &&
    Boolean(installed['onnx-community/emotion-english-distilroberta-base-ONNX']);
  const fullPackInstalled =
    packInstalled && Boolean(installed['Qwen2.5-0.5B-Instruct-q4f16_1-MLC']);
  const isDownloadingAny = Object.keys(downloading).length > 0;

  const categories: Array<{ id: ModelCategory; title: string; subtitle: string }> = [
    { id: 'tts', title: 'Speech Synthesis Models', subtitle: 'On-device voices that synthesize narration inside your browser.' },
    { id: 'emotion', title: 'Emotion Classification Models', subtitle: 'Detect anger, fear, joy, sadness, surprise, and tone.' },
    { id: 'llm', title: 'Local LLM (WebLLM)', subtitle: 'Optional WebGPU-accelerated context understanding and rewriting.' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#6FA98E]">
            Client-Side On-Device AI
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white">
            Model Manager
          </h1>
          <p className="mt-1 text-sm text-[#5C625E] dark:text-[#9FA7A2]">
            Download models only when you want them. Zero automatic downloads on first visit.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-white dark:bg-[#151916] text-xs font-medium"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${detecting ? 'animate-spin' : ''}`} />
            Re-check Device
          </button>
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5CBC7] dark:border-[#4F2D29] text-[#9E352B] dark:text-[#F29A9A] text-xs font-medium hover:bg-[#FDF3F1] dark:hover:bg-[#2A1715]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Cache
          </button>
        </div>
      </div>

      {/* One-Click Recommended AI Pack */}
      <div className="rounded-2xl border border-[#CBE0D5] dark:border-[#2D4D3D] bg-[#F2F7F4] dark:bg-[#16221C] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#163026] dark:text-[#86D1A5]">
            One-Click Setup · Cached Forever
          </p>
          <h2 className="text-base font-semibold text-[#111312] dark:text-white">
            {packInstalled ? 'Recommended Neural Pack Installed' : 'Install Recommended AI Pack (~171 MB)'}
          </h2>
          <p className="text-xs text-[#3E5348] dark:text-[#BBD3C6] leading-relaxed">
            Installs <strong>Kokoro-82M Neural TTS</strong> (~86 MB) and <strong>DistilRoBERTa Emotion</strong> (~85 MB) in one click. Add <strong>Qwen 2.5 0.5B WebLLM</strong> on WebGPU desktops for real AI rewriting and author-intent analysis.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            disabled={packInstalled || isDownloadingAny}
            onClick={() => installPack(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-semibold disabled:opacity-50"
          >
            {isDownloadingAny ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            {packInstalled ? 'Installed' : 'Install Neural Pack'}
          </button>
          {hw?.webgpuSupported && !hw.isMobile && (
            <button
              type="button"
              disabled={fullPackInstalled || isDownloadingAny}
              onClick={() => installPack(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#163026] text-[#163026] dark:border-[#6FA98E] dark:text-[#86D1A5] text-xs font-semibold hover:bg-white/60 dark:hover:bg-[#1B2B23] disabled:opacity-50"
            >
              {fullPackInstalled ? 'Full Pack Ready' : 'Full AI Pack (+LLM)'}
            </button>
          )}
        </div>
      </div>

      {/* Hardware Detection Summary */}
      <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#111312] dark:text-white flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[#163026] dark:text-[#6FA98E]" />
            Detected Browser Capabilities (Estimated)
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              backendOnline
                ? 'bg-[#E9F5EE] text-[#1D5C3A] dark:bg-[#193024] dark:text-[#86D1A5]'
                : 'bg-[#F0F1EE] text-[#4B524E] dark:bg-[#222824] dark:text-[#C5CBC7]'
            }`}
          >
            {backendOnline ? 'Optional Desktop Backend Connected' : 'Standalone Browser Mode ($0 Cloud)'}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl bg-[#FAF9F6] dark:bg-[#111512] p-3 border border-[#EAECE8] dark:border-[#252B27]">
            <p className="text-[#6B716D] dark:text-[#8E9690]">WebGPU</p>
            <p className="font-semibold text-[#111312] dark:text-white mt-0.5">
              {hw ? (hw.webgpuSupported ? 'Available' : 'Unavailable (CPU)') : 'Checking…'}
            </p>
            <p className="text-[10px] text-[#7A807C] mt-0.5 truncate">{hw?.webgpuAdapterInfo}</p>
          </div>
          <div className="rounded-xl bg-[#FAF9F6] dark:bg-[#111512] p-3 border border-[#EAECE8] dark:border-[#252B27]">
            <p className="text-[#6B716D] dark:text-[#8E9690]">WebAssembly</p>
            <p className="font-semibold text-[#111312] dark:text-white mt-0.5">
              {hw ? (hw.wasmSimdSupported ? 'WASM + SIMD' : hw.wasmSupported ? 'WASM Basic' : 'No') : 'Checking…'}
            </p>
            <p className="text-[10px] text-[#7A807C] mt-0.5">
              {hw?.cpuCores ? `${hw.cpuCores} logical cores` : 'Cores hidden'}
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF9F6] dark:bg-[#111512] p-3 border border-[#EAECE8] dark:border-[#252B27]">
            <p className="text-[#6B716D] dark:text-[#8E9690]">Device Memory</p>
            <p className="font-semibold text-[#111312] dark:text-white mt-0.5">
              {hw?.deviceMemoryEstimateGb ? `~${hw.deviceMemoryEstimateGb} GB (capped)` : 'Hidden by browser'}
            </p>
            <p className="text-[10px] text-[#7A807C] mt-0.5">
              {hw?.isMobile ? 'Mobile browser' : 'Desktop browser'}
            </p>
          </div>
          <div className="rounded-xl bg-[#FAF9F6] dark:bg-[#111512] p-3 border border-[#EAECE8] dark:border-[#252B27]">
            <p className="text-[#6B716D] dark:text-[#8E9690] flex items-center gap-1">
              <HardDrive className="w-3 h-3" /> Browser Storage
            </p>
            <p className="font-semibold text-[#111312] dark:text-white mt-0.5 tabular-nums">
              {hw?.storageQuotaMb ? `${hw.storageUsageMb ?? 0} / ${hw.storageQuotaMb} MB` : 'Available'}
            </p>
            <p className="text-[10px] text-[#7A807C] mt-0.5">IndexedDB + Cache API</p>
          </div>
        </div>

        {hw?.warnings && hw.warnings.length > 0 && (
          <div className="space-y-1 text-xs text-[#7D5318] dark:text-[#E9BE79] bg-[#FDF8EF] dark:bg-[#241D12] border border-[#ECD6B5] dark:border-[#514025] rounded-xl p-3">
            {hw.warnings.map((w, i) => (
              <p key={i}>• {w}</p>
            ))}
          </div>
        )}
      </div>

      {/* Adaptive Processing Profiles */}
      <div className="space-y-3">
        <h2 className="text-base font-semibold text-[#111312] dark:text-white">
          Adaptive Processing Profile
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {(['lite', 'balanced', 'high'] as ProfileId[]).map((pid) => {
            const spec = ADAPTIVE_PROFILES[pid];
            const active = profile === pid;
            const isRec = hw?.recommendedProfile === pid;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => selectProfile(pid)}
                className={`text-left rounded-2xl p-4 border transition-all ${
                  active
                    ? 'border-[#163026] bg-[#EBF1EE]/65 dark:bg-[#1B2B23] dark:border-[#5D997D]'
                    : 'border-[#E5E6E2] dark:border-[#28302B] bg-white dark:bg-[#151916] hover:border-[#C2C7C1]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-[#111312] dark:text-white">
                    {spec.label}
                  </span>
                  {isRec && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#163026] text-white dark:bg-[#6FA98E] dark:text-[#0E110F]">
                      Recommended
                    </span>
                  )}
                </div>
                <p className="text-xs font-medium text-[#3F4541] dark:text-[#C5CBC7]">{spec.tagline}</p>
                <p className="text-[11px] text-[#6B716D] dark:text-[#959E98] mt-1.5 leading-relaxed">
                  {spec.notes}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Model Catalog */}
      <div className="space-y-6">
        {categories.map((cat) => {
          const models = MODEL_CATALOG.filter((m) => m.category === cat.id);
          return (
            <div key={cat.id} className="space-y-3">
              <div>
                <h2 className="text-base font-semibold text-[#111312] dark:text-white">{cat.title}</h2>
                <p className="text-xs text-[#6B716D] dark:text-[#959E98]">{cat.subtitle}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {models.map((m) => {
                  const compat = checkModelCompatibility(m, hw);
                  const isCached = Boolean(m.builtIn || installed[m.id]);
                  const isPref = preferred[m.category] === m.id;
                  const dl = downloading[m.id];

                  return (
                    <div
                      key={m.id}
                      className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-4 shadow-card flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-[#111312] dark:text-white">
                            {m.name}
                          </h3>
                          <p className="text-[11px] text-[#6B716D] dark:text-[#8E9690] mt-0.5">
                            {m.sizeLabel} · {m.quantization}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                            compat.compatible
                              ? 'bg-[#E9F5EE] text-[#1D5C3A] dark:bg-[#193024] dark:text-[#86D1A5]'
                              : 'bg-[#FBEAEA] text-[#8F2828] dark:bg-[#351B1B] dark:text-[#F29A9A]'
                          }`}
                        >
                          {compat.compatible ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          {compat.compatible ? 'Compatible' : 'Limited'}
                        </span>
                      </div>

                      <p className="text-xs text-[#5C625E] dark:text-[#9FA7A2] leading-relaxed">
                        {m.description}
                      </p>
                      <p className="text-[11px] text-[#737A75] dark:text-[#8C948E]">{compat.reason}</p>

                      {dl && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] font-medium text-[#163026] dark:text-[#86D1A5]">
                            <span className="truncate">{dl.statusText}</span>
                            <span className="tabular-nums">{dl.progress}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#ECEEE9] dark:bg-[#232925] overflow-hidden">
                            <div
                              className="h-full bg-[#163026] dark:bg-[#6FA98E] transition-all"
                              style={{ width: `${dl.progress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
                        {!isCached ? (
                          <button
                            type="button"
                            disabled={!compat.compatible || Boolean(dl)}
                            onClick={() => handleDownload(m)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-medium disabled:opacity-40"
                          >
                            {dl ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            Download ({m.sizeLabel})
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setPreferredModel(m)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                                isPref
                                  ? 'bg-[#163026] text-white border-[#163026] dark:bg-[#2A5946]'
                                  : 'border-[#E2E4DF] dark:border-[#2B332D] text-[#3F4541] dark:text-[#C5CBC7]'
                              }`}
                            >
                              {isPref ? 'Active Preferred' : 'Set Preferred'}
                            </button>
                            {!m.builtIn && (
                              <button
                                type="button"
                                onClick={() => handleRemove(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5CBC7] text-[#9E352B] text-xs hover:bg-[#FDF3F1] ml-auto"
                              >
                                <Trash2 className="w-3 h-3" />
                                Remove
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Privacy Guarantee */}
      <div className="rounded-2xl border border-[#CBE0D5] dark:border-[#2D4D3D] bg-[#F2F7F4] dark:bg-[#16221C] p-5 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#163026] dark:text-[#86D1A5] shrink-0 mt-0.5" />
        <div className="text-xs text-[#23382E] dark:text-[#CFE4D8] space-y-1 leading-relaxed">
          <p className="font-semibold">Privacy & On-Device Storage Guarantee</p>
          <p>
            In Standalone Browser Mode, your PDFs, extracted text, chapters, bookmarks, listening history, and cached AI models stay <strong>strictly inside your browser</strong> (IndexedDB & Cache API). No document content or audio is ever uploaded to any cloud server.
          </p>
          <p>
            Model weights are fetched once directly from Hugging Face / MLC CDN only when you click Download. If you run the optional native desktop backend on <code>127.0.0.1:8000</code>, VoxTale can also use local Ollama and parallel synthesis for ultra-fast 440-page books.
          </p>
        </div>
      </div>
    </div>
  );
}
