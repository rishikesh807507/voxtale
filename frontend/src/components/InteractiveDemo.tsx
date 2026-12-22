import { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play, Volume2 } from 'lucide-react';
import { api } from '../services/api';
import { speakOnDevice, stopOnDeviceSpeech, WebAudioAmbience } from '../ai/ttsClient';
import type { DemoData, NarrationAtmosphereId } from '../types';
import { EMOTION_STYLES } from '../utils/constants';
import { formatDuration, speakerLabel } from '../utils/format';

const BAR_HEIGHTS = [
  24, 42, 30, 62, 48, 82, 54, 36, 70, 88, 52, 40, 64, 92, 58, 34,
  74, 46, 86, 62, 44, 78, 52, 32, 68, 84, 56, 38, 60, 76, 48, 30,
];

const STATIC_DEMO_DATA: DemoData = {
  title: 'The Lantern Keeper',
  author: 'VoxTale On-Device Sample',
  excerpt: [
    {
      speaker: 'narrator',
      text: 'Rain battered the lighthouse glass as Elena gripped the brass lantern.',
      emotion: 'scared',
      intensity: 0.78,
      delivery: 'suspenseful',
    },
    {
      speaker: 'character_elena',
      text: '"Did you hear that? Someone unlocked the cellar door!"',
      emotion: 'surprised',
      intensity: 0.9,
      delivery: 'whispered',
    },
    {
      speaker: 'character_marcus',
      text: '"You betrayed me, Elena! You promised that ledger was destroyed!"',
      emotion: 'anger',
      intensity: 0.92,
      delivery: 'confrontational',
    },
  ],
  styles: [
    { id: 'cinematic', label: 'Cinematic', description: 'Warm dramatic pacing with subtle Web Audio ambience.', background_ambience: true, audio_url: '', cached: false },
    { id: 'horror', label: 'Horror & Suspense', description: 'Tense cadence with dark atmospheric drone.', background_ambience: true, audio_url: '', cached: false },
    { id: 'fantasy', label: 'Fantasy & Adventure', description: 'Expressive storytelling with gentle ethereal pad.', background_ambience: true, audio_url: '', cached: false },
    { id: 'calm', label: 'Calm & Relaxing', description: 'Slower, soothing delivery over a soft breeze.', background_ambience: true, audio_url: '', cached: false },
    { id: 'educational', label: 'Educational', description: 'Crisp, clear articulation with zero background audio.', background_ambience: false, audio_url: '', cached: false },
  ],
};

export function InteractiveDemo() {
  const [demo, setDemo] = useState<DemoData | null>(null);
  const [useBrowserTts, setUseBrowserTts] = useState(false);
  const [styleId, setStyleId] = useState('cinematic');
  const [playing, setPlaying] = useState(false);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ambienceRef = useRef<WebAudioAmbience | null>(null);
  const lineTimerRef = useRef<number | null>(null);

  useEffect(() => {
    ambienceRef.current = new WebAudioAmbience();
    api
      .demoSamples()
      .then((d) => {
        setDemo(d);
        setUseBrowserTts(false);
      })
      .catch(() => {
        setDemo(STATIC_DEMO_DATA);
        setUseBrowserTts(true);
      });
    return () => {
      stopOnDeviceSpeech();
      ambienceRef.current?.stop();
      if (lineTimerRef.current) window.clearInterval(lineTimerRef.current);
    };
  }, []);

  const activeStyle = useMemo(
    () => demo?.styles.find((s) => s.id === styleId) || demo?.styles[0] || null,
    [demo, styleId]
  );

  // Highlight excerpt line proportionally to playback progress
  const activeLineIdx = useMemo(() => {
    if (!demo || duration <= 0) return 0;
    const ratio = currentTime / duration;
    return Math.min(demo.excerpt.length - 1, Math.floor(ratio * demo.excerpt.length));
  }, [demo, currentTime, duration]);

  const activeLine = demo?.excerpt[activeLineIdx];
  const emoStyle = EMOTION_STYLES[activeLine?.emotion || 'scared'] || EMOTION_STYLES.neutral;

  const stopAndSwitch = (nextStyleId: string) => {
    stopOnDeviceSpeech();
    ambienceRef.current?.stop();
    if (lineTimerRef.current) {
      window.clearInterval(lineTimerRef.current);
      lineTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setAudioError('');
    setStyleId(nextStyleId);
  };

  const playBrowserSequence = () => {
    if (!demo) return;
    stopOnDeviceSpeech();
    if (activeStyle?.background_ambience) {
      ambienceRef.current?.start(styleId as NarrationAtmosphereId, 0.035);
    }
    setPlaying(true);
    setDuration(15);
    setCurrentTime(0);
    const startMs = Date.now();
    lineTimerRef.current = window.setInterval(() => {
      setCurrentTime(Math.min(15, (Date.now() - startMs) / 1000));
    }, 200);

    let idx = 0;
    const speakNext = () => {
      if (idx >= demo.excerpt.length) {
        setPlaying(false);
        ambienceRef.current?.stop();
        if (lineTimerRef.current) window.clearInterval(lineTimerRef.current);
        setCurrentTime(0);
        return;
      }
      const line = demo.excerpt[idx++];
      speakOnDevice({
        text: line.text,
        atmosphere: styleId as NarrationAtmosphereId,
        emotion: line.emotion,
        intensity: line.intensity,
        speed: 1.02,
        onEnd: speakNext,
        onError: () => {
          setPlaying(false);
          ambienceRef.current?.stop();
          if (lineTimerRef.current) window.clearInterval(lineTimerRef.current);
        },
      });
    };
    speakNext();
  };

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!activeStyle) return;
    setAudioError('');
    if (playing) {
      stopOnDeviceSpeech();
      ambienceRef.current?.stop();
      if (lineTimerRef.current) window.clearInterval(lineTimerRef.current);
      audio?.pause();
      setPlaying(false);
      return;
    }
    if (useBrowserTts || !activeStyle.audio_url) {
      playBrowserSequence();
      return;
    }
    if (!audio) return;
    try {
      setLoadingAudio(true);
      if (audio.src !== new URL(activeStyle.audio_url, window.location.origin).href) {
        audio.src = activeStyle.audio_url;
      }
      await audio.play();
      setPlaying(true);
    } catch {
      setUseBrowserTts(true);
      playBrowserSequence();
    } finally {
      setLoadingAudio(false);
    }
  };

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <section id="demo" className="pb-16 sm:pb-24 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto">
        <div className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] shadow-soft overflow-hidden">
          {/* Header strip */}
          <div className="px-4 sm:px-6 py-4 border-b border-[#EFEFED] dark:border-[#232925] flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6D736F] dark:text-[#8F9792]">
                Live Narration Preview
              </p>
              <h2 className="text-base font-semibold text-[#111312] dark:text-white">
                {demo?.title || 'The Lantern Keeper'}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${emoStyle.bg} ${emoStyle.text}`}>
                {emoStyle.label}
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#F3F4F2] dark:bg-[#222824] text-[#3E4440] dark:text-[#C5CBC7]">
                {speakerLabel(activeLine?.speaker || 'narrator')}
              </span>
            </div>
          </div>

          {/* Story Excerpt */}
          <div className="px-4 sm:px-6 py-5 space-y-3">
            {(demo?.excerpt || [
              {
                speaker: 'narrator',
                text: 'Rain tapped against the lighthouse glass as Elena gripped the brass lantern.',
                emotion: 'scared',
                intensity: 0.72,
                delivery: 'suspenseful',
              },
              {
                speaker: 'character_elena',
                text: '"Did you hear that? Someone unlocked the cellar door."',
                emotion: 'surprised',
                intensity: 0.85,
                delivery: 'whispered',
              },
              {
                speaker: 'character_marcus',
                text: '"You betrayed me, Elena! You promised that ledger was destroyed!"',
                emotion: 'anger',
                intensity: 0.92,
                delivery: 'confrontational',
              },
            ]).map((line, i) => {
              const isCurrent = i === activeLineIdx && (playing || currentTime > 0);
              return (
                <p
                  key={i}
                  className={`text-sm sm:text-[15px] leading-relaxed rounded-xl px-3.5 py-2.5 transition-colors border ${
                    isCurrent
                      ? 'bg-[#EBF1EE]/80 dark:bg-[#1C2C24] border-[#C9DBD1] dark:border-[#2F4F3F] text-[#111312] dark:text-white font-medium'
                      : 'border-transparent text-[#545A56] dark:text-[#9CA39E]'
                  }`}
                >
                  {line.text}
                </p>
              );
            })}
          </div>

          {/* Waveform + Controls */}
          <div className="px-4 sm:px-6 py-4 bg-[#FAF9F6] dark:bg-[#111512] border-t border-[#EFEFED] dark:border-[#232925]">
            <div className="flex items-center gap-3.5 sm:gap-4">
              <button
                type="button"
                onClick={togglePlay}
                disabled={loadingAudio || !activeStyle}
                className="w-11 h-11 rounded-full bg-[#163026] hover:bg-[#1F4234] dark:bg-[#2A5946] dark:hover:bg-[#346C55] text-white flex items-center justify-center shrink-0 transition-colors disabled:opacity-60"
                aria-label={playing ? 'Pause demo audio' : 'Play demo audio'}
              >
                {loadingAudio ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : playing ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-[3px] h-10" aria-hidden="true">
                  {BAR_HEIGHTS.map((h, i) => {
                    const barPct = ((i + 1) / BAR_HEIGHTS.length) * 100;
                    const active = barPct <= progress;
                    return (
                      <div
                        key={i}
                        className={`flex-1 rounded-full transition-all duration-150 ${
                          active
                            ? 'bg-[#163026] dark:bg-[#6FA98E]'
                            : 'bg-[#D6D8D3] dark:bg-[#2A312C]'
                        }`}
                        style={{
                          height: `${playing && active ? Math.min(100, h + 10) : h * 0.85}%`,
                        }}
                      />
                    );
                  })}
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#6B716D] dark:text-[#8E9690] mt-1 font-medium tabular-nums">
                  <span>{formatDuration(currentTime)}</span>
                  <span className="inline-flex items-center gap-1">
                    <Volume2 className="w-3 h-3" />
                    Neural multi-voice audio
                  </span>
                  <span>{duration > 0 ? formatDuration(duration) : '--:--'}</span>
                </div>
              </div>
            </div>

            {audioError && (
              <p className="mt-3 text-xs text-[#A33B2E] dark:text-[#F29A9A]">{audioError}</p>
            )}

            {/* Narration Style Selector */}
            <div className="mt-4 pt-4 border-t border-[#E8E9E5] dark:border-[#232925]">
              <p className="text-[11px] font-medium text-[#6B716D] dark:text-[#8E9690] mb-2">
                Switch narration atmosphere (plays a distinct synthesized sample):
              </p>
              <div className="flex flex-wrap gap-2">
                {(demo?.styles || []).map((st) => {
                  const selected = st.id === styleId;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => stopAndSwitch(st.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        selected
                          ? 'bg-[#163026] text-white border-[#163026] dark:bg-[#2A5946] dark:border-[#2A5946]'
                          : 'bg-white dark:bg-[#191E1B] text-[#3F4541] dark:text-[#C5CBC7] border-[#E2E4DF] dark:border-[#2B332D] hover:border-[#163026]/50'
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
              {activeStyle && (
                <p className="mt-2 text-xs text-[#6B716D] dark:text-[#8E9690]">
                  {activeStyle.description}
                </p>
              )}
            </div>
          </div>

          <audio
            ref={audioRef}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
            onEnded={() => {
              setPlaying(false);
              setCurrentTime(0);
            }}
            onError={() => {
              setPlaying(false);
              setLoadingAudio(false);
              setAudioError('Unable to stream demo audio right now.');
            }}
          />
        </div>
      </div>
    </section>
  );
}
