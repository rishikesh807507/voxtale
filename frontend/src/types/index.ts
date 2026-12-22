export type ContentFormatId =
  | 'complete'
  | 'concise'
  | 'summary'
  | 'simplified'
  | 'study'
  | 'revision';

export type DetailLevelId =
  | 'very_short'
  | 'short'
  | 'balanced'
  | 'detailed'
  | 'very_detailed';

export type NarrationAtmosphereId =
  | 'original'
  | 'cinematic'
  | 'horror'
  | 'fantasy'
  | 'educational'
  | 'calm'
  | 'documentary'
  | 'conversational'
  | 'dramatic_dialogue';

export interface GenerationConfig {
  content_format: ContentFormatId;
  detail_level: DetailLevelId;
  narration_atmosphere: NarrationAtmosphereId;
  emotion_detection: boolean;
  character_voice_mapping: boolean;
  background_ambience: boolean;
  sound_effects: boolean;
  speaking_speed: number;
  pitch_preference: number;
  emotional_intensity: number;
  pause_frequency: 'low' | 'normal' | 'high';
  dramatic_emphasis: number;
  narrator_voice: string;
  language: string;
  output_quality: 'compact' | 'standard' | 'high';
  target_duration_minutes?: number | null;
}

export interface VoiceInfo {
  id: string;
  name: string;
  culture: string;
  language: string;
  gender: string;
  age: string;
  engine: string;
}

export interface SystemCapabilities {
  hardware: {
    name: string;
    vram_total_mb: number;
    vram_free_mb: number;
    cuda_available: boolean;
  };
  single_model_mode: boolean;
  ollama: {
    available: boolean;
    base_url: string;
    installed_models: string[];
    cached_on_disk?: string[];
    binary_found: boolean;
    recommended_model: string;
  };
  active_llm_model: string | null;
  emotion_model: {
    configured: string;
    transformers_installed: boolean;
    active_engine: string;
  };
  tts: {
    active_engine: string;
    configured_engine: string;
    sapi_available: boolean;
    piper: { available: boolean; binary_found: boolean; model_configured: boolean; model_path: string };
    openvoice: { available: boolean; endpoint_configured: boolean; endpoint: string };
    voices: VoiceInfo[];
    supported_languages: string[];
    supports_ssml_prosody: boolean;
    supports_emotion_control: boolean;
    supports_ambience_mixing: boolean;
  };
  ocr: { tesseract_available: boolean };
  audio_tools: { ffmpeg_available: boolean; output_format: string };
  max_upload_mb: number;
}

export interface EmotionTimelinePoint {
  index: number;
  emotion: string;
  intensity: number;
  speaker: string;
  delivery: string;
}

export interface Chapter {
  id: string;
  book_id: string;
  chapter_index: number;
  title: string;
  raw_text: string;
  transformed_text: string;
  word_count: number;
  estimated_duration: number;
  audio_path: string;
  audio_duration: number;
  status: string;
  emotion_summary: {
    dominant?: string;
    counts?: Record<string, number>;
    timeline?: EmotionTimelinePoint[];
  };
  transform_engine: string;
}

export interface Passage {
  id: string;
  chapter_id: string;
  book_id: string;
  passage_index: number;
  speaker: string;
  is_dialogue: boolean;
  text: string;
  transformed_text: string;
  emotion: string;
  intensity: number;
  delivery: string;
  speed: string;
  pitch_shift: number;
  pause_before: number;
  emphasis: string[];
  context_note: string;
  emotion_engine: string;
  audio_path: string;
  start_time: number;
  end_time: number;
}

export interface CharacterItem {
  id: string;
  book_id: string;
  character_key: string;
  display_name: string;
  voice_id: string;
  pitch_offset: number;
  description: string;
  appearance_count: number;
}

export interface JobStatus {
  id: string;
  book_id: string;
  job_type: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  stage: string;
  stage_index: number;
  total_stages: number;
  message: string;
  error: string;
  cancel_requested: number;
  created_at: string;
  updated_at: string;
  book_title?: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  filename: string;
  file_size: number;
  page_count: number;
  word_count: number;
  cover_bg: string;
  cover_fg: string;
  status: 'uploaded' | 'queued' | 'processing' | 'ready' | 'failed' | 'cancelled';
  content_format: ContentFormatId;
  detail_level: DetailLevelId;
  narration_atmosphere: NarrationAtmosphereId;
  config: Partial<GenerationConfig>;
  metadata: { warnings?: string[]; [key: string]: unknown };
  engine_summary: Record<string, string>;
  total_duration: number;
  audio_path: string;
  ocr_used: boolean;
  error_message: string;
  created_at: string;
  updated_at: string;
  chapter_count?: number;
  ready_chapter_count?: number;
  progress_percent?: number;
  last_played?: {
    chapter_id: string;
    position_seconds: number;
    duration_seconds: number;
    completed: number;
    played_at: string;
  } | null;
  chapters?: Chapter[];
  characters?: CharacterItem[];
  latest_job?: JobStatus | null;
}

export interface Bookmark {
  id: string;
  book_id: string;
  chapter_id: string;
  chapter_title: string;
  position_seconds: number;
  label: string;
  created_at: string;
}

export interface HistoryItem {
  id: string;
  book_id: string;
  chapter_id: string;
  book_title: string;
  book_author: string;
  chapter_title: string;
  cover_bg: string;
  cover_fg: string;
  total_duration: number;
  position_seconds: number;
  duration_seconds: number;
  completed: number;
  played_at: string;
}

export interface NarratorProfile {
  id: string;
  name: string;
  description: string;
  config: GenerationConfig;
  created_at: string;
}

export interface DashboardStats {
  total_books: number;
  ready_books: number;
  processing_books: number;
  total_duration_seconds: number;
  total_chapters: number;
  total_words: number;
  active_jobs: JobStatus[];
  recent_books: Book[];
}

export interface DemoData {
  title: string;
  author: string;
  excerpt: Array<{
    speaker: string;
    text: string;
    emotion: string;
    intensity: number;
    delivery: string;
  }>;
  styles: Array<{
    id: string;
    label: string;
    description: string;
    background_ambience: boolean;
    audio_url: string;
    cached: boolean;
  }>;
}
