import { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, RefreshCw, Save, XCircle } from 'lucide-react';
import { api } from '../services/api';
import type { SystemCapabilities } from '../types';
import { useToast } from '../components/Toast';

export function SettingsPage() {
  const toast = useToast();
  const [caps, setCaps] = useState<SystemCapabilities | null>(null);
  const [loading, setLoading] = useState(true);
  const [llmModel, setLlmModel] = useState('qwen3:1.7b');
  const [emotionModel, setEmotionModel] = useState('j-hartmann/emotion-english-distilroberta-base');
  const [ttsEngine, setTtsEngine] = useState('auto');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const s = await api.getSettings();
      if (typeof s.settings.llm_model === 'string') setLlmModel(s.settings.llm_model);
      if (typeof s.settings.emotion_model === 'string') setEmotionModel(s.settings.emotion_model);
      if (typeof s.settings.tts_engine === 'string') setTtsEngine(s.settings.tts_engine);
      const c = await api.capabilities().catch(() => null);
      setCaps(c);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Could not load settings.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await api.updateSettings({
        llm_model: llmModel,
        emotion_model: emotionModel,
        tts_engine: ttsEngine,
      });
      toast.show('Model settings saved.', 'success');
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const StatusBadge = ({ ok, label }: { ok: boolean; label: string }) => (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
        ok
          ? 'bg-[#E9F5EE] text-[#1D5C3A] dark:bg-[#193024] dark:text-[#86D1A5]'
          : 'bg-[#F3F4F1] text-[#6B716D] dark:bg-[#222824] dark:text-[#9FA7A2]'
      }`}
    >
      {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
      {label}
    </span>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white">
            Settings & Local Models
          </h1>
          <p className="mt-1 text-sm text-[#5C625E] dark:text-[#9FA7A2]">
            Inspect detected hardware, local AI engines, and configure model preferences without touching code.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-white dark:bg-[#151916] text-xs font-medium"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* Hardware & Engine Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 space-y-3 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111312] dark:text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#163026] dark:text-[#6FA98E]" />
              Hardware & Memory Mode
            </h2>
            <StatusBadge ok={Boolean(caps?.hardware.cuda_available)} label={caps?.hardware.cuda_available ? 'CUDA GPU' : 'CPU Mode'} />
          </div>
          <p className="text-xs text-[#5C625E] dark:text-[#A1A8A3]">
            GPU: <strong>{caps ? caps.hardware.name : 'Standalone Browser Mode — open Model Manager for browser hardware'}</strong>
            {caps?.hardware.vram_total_mb ? ` (${caps.hardware.vram_total_mb} MiB VRAM)` : ''}
          </p>
          <p className="text-xs text-[#6B716D] dark:text-[#8E9690]">
            Single-heavy-model mode is {caps?.single_model_mode ? 'enabled' : 'disabled'} to stay safe on 8 GB RAM / 4 GB VRAM laptops.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 space-y-3 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111312] dark:text-white">Ollama Context LLM</h2>
            <StatusBadge ok={Boolean(caps?.ollama.available)} label={caps?.ollama.available ? 'Connected' : 'Offline / Fallback'} />
          </div>
          <p className="text-xs text-[#5C625E] dark:text-[#A1A8A3]">
            Active model: <strong>{caps?.active_llm_model || 'extractive / rule-based fallback'}</strong>
          </p>
          {caps?.ollama.installed_models?.length ? (
            <p className="text-xs text-[#6B716D]">Installed: {caps.ollama.installed_models.join(', ')}</p>
          ) : caps?.ollama.cached_on_disk?.length ? (
            <p className="text-xs text-[#6B716D]">
              Cached on disk (start `ollama serve` to enable): {caps.ollama.cached_on_disk.join(', ')}
            </p>
          ) : (
            <p className="text-xs text-[#6B716D]">Run <code>ollama pull qwen3:1.7b</code> to enable LLM rewriting.</p>
          )}
        </div>

        <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 space-y-2.5 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111312] dark:text-white">Emotion Recognition</h2>
            <StatusBadge
              ok={Boolean(caps?.emotion_model.transformers_installed)}
              label={caps?.emotion_model.transformers_installed ? 'DistilRoBERTa Ready' : 'Lexicon Fallback'}
            />
          </div>
          <p className="text-xs text-[#5C625E] dark:text-[#A1A8A3]">
            Configured: <code>{caps?.emotion_model.configured}</code>
          </p>
          <p className="text-xs text-[#6B716D]">
            Active engine: <strong>{caps?.emotion_model.active_engine}</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 space-y-2.5 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#111312] dark:text-white">Local Speech & OCR</h2>
            <StatusBadge
              ok={Boolean(caps?.tts.active_engine && caps.tts.active_engine !== 'none')}
              label={`TTS: ${caps?.tts.active_engine || 'detecting'}`}
            />
          </div>
          <p className="text-xs text-[#5C625E] dark:text-[#A1A8A3]">
            Voices: {(caps?.tts.voices || []).length} installed ({(caps?.tts.voices || []).slice(0, 4).map((v) => v.name.split(' — ')[0]).join(', ')}
            {(caps?.tts.voices || []).length > 4 ? ', …' : ''})
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <StatusBadge ok={Boolean(caps?.tts.piper.available)} label="Piper TTS" />
            <StatusBadge ok={Boolean(caps?.tts.openvoice.available)} label="OpenVoice V2" />
            <StatusBadge ok={Boolean(caps?.ocr.tesseract_available)} label="Tesseract OCR" />
            <StatusBadge ok={Boolean(caps?.audio_tools.ffmpeg_available)} label="FFmpeg" />
          </div>
        </div>
      </div>

      {/* Configurable Preferences */}
      <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 sm:p-6 shadow-card space-y-4">
        <h2 className="text-base font-semibold text-[#111312] dark:text-white">Model Configuration</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1.5">Preferred Ollama Model</label>
            <input
              value={llmModel}
              onChange={(e) => setLlmModel(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5">Emotion Classifier Model</label>
            <input
              value={emotionModel}
              onChange={(e) => setEmotionModel(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5">Preferred TTS Engine</label>
            <select
              value={ttsEngine}
              onChange={(e) => setTtsEngine(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#E2E4DF] dark:border-[#2B332D] bg-[#FAF9F6] dark:bg-[#101412] text-sm"
            >
              <option value="auto">Auto (OpenVoice → Piper → Free Neural Voices → SAPI)</option>
              <option value="edge">Free Neural Voices (edge-tts — Recommended)</option>
              <option value="piper">Piper TTS (Offline Local)</option>
              <option value="openvoice">OpenVoice V2 (Local Server)</option>
              <option value="sapi">Windows Offline SAPI (Basic fallback)</option>
            </select>
          </div>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-sm font-medium"
        >
          <Save className="w-4 h-4" />
          Save Configuration
        </button>
      </div>
    </div>
  );
}
