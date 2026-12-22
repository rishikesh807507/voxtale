import type {
  ContentFormatId,
  DetailLevelId,
  GenerationConfig,
  NarrationAtmosphereId,
} from '../types';

export interface FormatOption {
  id: ContentFormatId;
  label: string;
  shortLabel: string;
  description: string;
  bestFor: string;
  ratio: number;
  preservesOriginal?: boolean;
}

export const CONTENT_FORMAT_OPTIONS: FormatOption[] = [
  {
    id: 'complete',
    label: 'Complete Edition',
    shortLabel: 'Complete',
    description:
      'Preserve all important original content, dialogue, examples, and descriptions faithfully without silent shortening.',
    bestFor: 'Novels & textbooks',
    ratio: 1.0,
    preservesOriginal: true,
  },
  {
    id: 'concise',
    label: 'Concise Edition',
    shortLabel: 'Concise',
    description:
      'Remove repetition and filler while keeping essential explanations, key arguments, and central meaning.',
    bestFor: 'Busy reading',
    ratio: 0.62,
  },
  {
    id: 'summary',
    label: 'Quick Summary',
    shortLabel: 'Summary',
    description:
      'Distil the document into main ideas, conclusions, and high-level takeaways for rapid listening.',
    bestFor: 'Fast overviews',
    ratio: 0.3,
  },
  {
    id: 'simplified',
    label: 'Simplified Edition',
    shortLabel: 'Simplified',
    description:
      'Rewrite complex passages into clear, beginner-friendly language and explain difficult terms accurately.',
    bestFor: 'New subjects',
    ratio: 0.92,
  },
  {
    id: 'study',
    label: 'Study Edition',
    shortLabel: 'Study',
    description:
      'Organise content into topics, highlight definitions and concepts, and include short recaps after sections.',
    bestFor: 'Exam preparation',
    ratio: 0.85,
  },
  {
    id: 'revision',
    label: 'Revision Edition',
    shortLabel: 'Revision',
    description:
      'Focus strictly on essential concepts, definitions, formulas, and quick-review takeaways.',
    bestFor: 'Last-minute review',
    ratio: 0.42,
  },
];

export const DETAIL_LEVEL_OPTIONS: Array<{
  id: DetailLevelId;
  label: string;
  multiplier: number;
}> = [
  { id: 'very_short', label: 'Very Short', multiplier: 0.55 },
  { id: 'short', label: 'Short', multiplier: 0.78 },
  { id: 'balanced', label: 'Balanced', multiplier: 1.0 },
  { id: 'detailed', label: 'Detailed', multiplier: 1.22 },
  { id: 'very_detailed', label: 'Very Detailed', multiplier: 1.45 },
];

export interface AtmosphereOption {
  id: NarrationAtmosphereId;
  label: string;
  description: string;
  tag: string;
  defaultAmbience: boolean;
}

export const ATMOSPHERE_OPTIONS: AtmosphereOption[] = [
  {
    id: 'original',
    label: 'Original / Neutral',
    description: 'Clean, crisp narration (Andrew Neural) with natural pacing and zero background audio.',
    tag: 'Andrew Neural',
    defaultAmbience: false,
  },
  {
    id: 'cinematic',
    label: 'Cinematic Storytelling',
    description: 'Rich storytelling (Andrew Multilingual + Ava + Christopher) over subtle warm ambience.',
    tag: 'Andrew Multi',
    defaultAmbience: true,
  },
  {
    id: 'horror',
    label: 'Horror & Suspense',
    description: 'Deep, moody narrator (Roger) over eerie wind — intensifies only during tense scenes.',
    tag: 'Roger Deep',
    defaultAmbience: true,
  },
  {
    id: 'fantasy',
    label: 'Fantasy & Adventure',
    description: 'British epic storyteller (Oliver) with Hollie & Connor Irish/UK cast and shimmer.',
    tag: 'Oliver UK',
    defaultAmbience: true,
  },
  {
    id: 'educational',
    label: 'Educational & Explainer',
    description: 'Crisp, lively explainer (Guy) focused on clarity with clean, distraction-free audio.',
    tag: 'Guy Explainer',
    defaultAmbience: false,
  },
  {
    id: 'calm',
    label: 'Calm & Relaxing',
    description: 'Gentle, soothing delivery (Emma Multilingual) over a soft, restful breeze.',
    tag: 'Emma Soft',
    defaultAmbience: true,
  },
  {
    id: 'documentary',
    label: 'Documentary & Professional',
    description: 'Authoritative British narrator (Oliver) crafted for biographies, research, and non-fiction.',
    tag: 'Oliver Doc',
    defaultAmbience: false,
  },
  {
    id: 'conversational',
    label: 'Conversational',
    description: 'Friendly, upbeat podcast delivery (Brian Multilingual) for relaxed everyday listening.',
    tag: 'Brian Host',
    defaultAmbience: false,
  },
  {
    id: 'dramatic_dialogue',
    label: 'Dramatic Dialogue',
    description: 'Dynamic cast (Christopher, Aria, Eric, Hollie) with strong emotional voice separation.',
    tag: 'Multi-cast',
    defaultAmbience: false,
  },
];

export const DEFAULT_CONFIG: GenerationConfig = {
  content_format: 'complete',
  detail_level: 'balanced',
  narration_atmosphere: 'cinematic',
  emotion_detection: true,
  character_voice_mapping: true,
  background_ambience: false,
  sound_effects: false,
  speaking_speed: 1.05,
  pitch_preference: 0,
  emotional_intensity: 0.85,
  pause_frequency: 'normal',
  dramatic_emphasis: 0.7,
  narrator_voice: '',
  language: 'English',
  output_quality: 'standard',
  target_duration_minutes: null,
};

export const EMOTION_STYLES: Record<string, { bg: string; text: string; bar: string; label: string }> = {
  neutral: {
    bg: 'bg-[#F0F1EE] dark:bg-[#222824]',
    text: 'text-[#4B524E] dark:text-[#C5CBC7]',
    bar: '#8A908C',
    label: 'Neutral',
  },
  happy: {
    bg: 'bg-[#E9F5EE] dark:bg-[#193024]',
    text: 'text-[#1D5C3A] dark:text-[#86D1A5]',
    bar: '#2F855A',
    label: 'Happy',
  },
  excited: {
    bg: 'bg-[#FEF3E2] dark:bg-[#332614]',
    text: 'text-[#9A5B13] dark:text-[#F4BE72]',
    bar: '#D97706',
    label: 'Excited',
  },
  sad: {
    bg: 'bg-[#EAF0F7] dark:bg-[#182433]',
    text: 'text-[#284E7A] dark:text-[#8BB7EA]',
    bar: '#3B6EA5',
    label: 'Sad',
  },
  anger: {
    bg: 'bg-[#FBEAEA] dark:bg-[#351B1B]',
    text: 'text-[#8F2828] dark:text-[#F29A9A]',
    bar: '#C53030',
    label: 'Angry',
  },
  scared: {
    bg: 'bg-[#F1ECF8] dark:bg-[#251E33]',
    text: 'text-[#553A7E] dark:text-[#C4AEEB]',
    bar: '#6B46C1',
    label: 'Tense / Scared',
  },
  surprised: {
    bg: 'bg-[#E6F4F5] dark:bg-[#172E30]',
    text: 'text-[#1C646B] dark:text-[#80CFD6]',
    bar: '#0E7490',
    label: 'Surprised',
  },
  sarcastic: {
    bg: 'bg-[#F7EFE6] dark:bg-[#2E231A]',
    text: 'text-[#7A4B22] dark:text-[#E5B88E]',
    bar: '#A16207',
    label: 'Sarcastic',
  },
};

export const PROCESSING_STAGES = [
  { key: 'extracting_text', label: 'Extracting document text' },
  { key: 'identifying_chapters', label: 'Identifying chapters' },
  { key: 'understanding_context', label: 'Understanding context' },
  { key: 'identifying_characters', label: 'Identifying characters' },
  { key: 'predicting_emotions', label: 'Predicting emotions' },
  { key: 'preparing_instructions', label: 'Preparing narration instructions' },
  { key: 'generating_audio', label: 'Generating audio' },
];
