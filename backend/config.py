"""Configuration management for VoxTale.

All AI inference is local and free. Speech synthesis prioritizes free neural
voices via edge-tts (zero API keys, zero GPU VRAM required) with local offline
OpenVoice V2 / Piper TTS / Windows SAPI fallbacks.
"""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

DATA_DIR = Path(os.getenv("VOXTALE_DATA_DIR", str(BASE_DIR / "data")))
UPLOADS_DIR = DATA_DIR / "uploads"
AUDIO_DIR = DATA_DIR / "audio"
AMBIENCE_DIR = DATA_DIR / "ambience"
DEMO_DIR = DATA_DIR / "demo"
SAMPLES_DIR = BASE_DIR / "samples"
DB_PATH = Path(os.getenv("VOXTALE_DB_PATH", str(DATA_DIR / "voxtale.db")))

for _d in (DATA_DIR, UPLOADS_DIR, AUDIO_DIR, AMBIENCE_DIR, DEMO_DIR, SAMPLES_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# Limits & safety (sized for large 400+ page books)
MAX_UPLOAD_MB = int(os.getenv("VOXTALE_MAX_UPLOAD_MB", "200"))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
ALLOWED_EXTENSIONS = {".pdf"}

# Concurrency & resilience for long-form audiobooks
TTS_CONCURRENCY = int(os.getenv("VOXTALE_TTS_CONCURRENCY", "6"))
TTS_MAX_RETRIES = int(os.getenv("VOXTALE_TTS_MAX_RETRIES", "3"))
MAX_WORDS_PER_CHAPTER_PART = int(os.getenv("VOXTALE_MAX_WORDS_PER_CHAPTER", "1800"))
MAX_PASSAGE_MERGE_WORDS = int(os.getenv("VOXTALE_MAX_PASSAGE_MERGE_WORDS", "210"))

# Local AI defaults (configurable)
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
DEFAULT_LLM_MODEL = os.getenv("VOXTALE_LLM_MODEL", "qwen3:1.7b")
DEFAULT_EMOTION_MODEL = os.getenv(
    "VOXTALE_EMOTION_MODEL", "j-hartmann/emotion-english-distilroberta-base"
)
# auto prefers: openvoice -> piper -> edge (free neural!) -> sapi (offline desktop fallback)
DEFAULT_TTS_ENGINE = os.getenv("VOXTALE_TTS_ENGINE", "auto")
PIPER_BIN = os.getenv("PIPER_BIN", "piper")
PIPER_MODEL_PATH = os.getenv("PIPER_MODEL_PATH", "")
OPENVOICE_ENDPOINT = os.getenv("OPENVOICE_ENDPOINT", "")
TESSERACT_CMD = os.getenv("TESSERACT_CMD", "")

# Hardware safety: load at most one heavy ML model at a time (8 GB RAM / 4 GB VRAM friendly)
SINGLE_MODEL_MODE = os.getenv("VOXTALE_SINGLE_MODEL_MODE", "true").lower() in (
    "1",
    "true",
    "yes",
)

# Audio synthesis defaults
SAMPLE_RATE = 24000
DEFAULT_LANGUAGE = "English"
WORDS_PER_MINUTE_BASE = 165

# Curated free Microsoft Neural voices (verified live via edge-tts)
NEURAL_VOICES = [
    {"id": "en-US-AndrewMultilingualNeural", "name": "Andrew — Cinematic Storyteller", "culture": "en-US", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-US-AvaMultilingualNeural", "name": "Ava — Warm & Expressive", "culture": "en-US", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-US-RogerNeural", "name": "Roger — Deep Suspense Baritone", "culture": "en-US", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-GB-OliverNeural", "name": "Oliver — British Epic & Documentary", "culture": "en-GB", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-GB-HollieNeural", "name": "Hollie — British Fantasy", "culture": "en-GB", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-US-GuyNeural", "name": "Guy — Clear Educational Explainer", "culture": "en-US", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-US-EmmaMultilingualNeural", "name": "Emma — Calm & Soothing", "culture": "en-US", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-US-BrianMultilingualNeural", "name": "Brian — Conversational Host", "culture": "en-US", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-US-ChristopherNeural", "name": "Christopher — Dramatic & Authoritative", "culture": "en-US", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-US-AriaNeural", "name": "Aria — Expressive Dialogue Lead", "culture": "en-US", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-US-JennyNeural", "name": "Jenny — Natural Friendly", "culture": "en-US", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-US-EricNeural", "name": "Eric — Tense Character", "culture": "en-US", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-US-MichelleNeural", "name": "Michelle — Soft Dramatic", "culture": "en-US", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-AU-WilliamMultilingualNeural", "name": "William — Warm Australian", "culture": "en-AU", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-AU-NatashaNeural", "name": "Natasha — Gentle Australian", "culture": "en-AU", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-IE-ConnorNeural", "name": "Connor — Irish Folkloric", "culture": "en-IE", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
    {"id": "en-IE-EmilyNeural", "name": "Emily — Irish Storyteller", "culture": "en-IE", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-IN-NeerjaExpressiveNeural", "name": "Neerja — Expressive Indian English", "culture": "en-IN", "language": "English", "gender": "Female", "age": "Adult", "engine": "edge"},
    {"id": "en-IN-PrabhatNeural", "name": "Prabhat — Clear Indian English", "culture": "en-IN", "language": "English", "gender": "Male", "age": "Adult", "engine": "edge"},
]

# Distinct neural voice casting per Narration Atmosphere so every theme sounds unique!
THEME_VOICE_CASTS = {
    "original": {
        "narrator": "en-US-AndrewNeural",
        "female_cast": ["en-US-AvaNeural", "en-US-JennyNeural"],
        "male_cast": ["en-US-GuyNeural", "en-US-ChristopherNeural"],
    },
    "cinematic": {
        "narrator": "en-US-AndrewMultilingualNeural",
        "female_cast": ["en-US-AvaMultilingualNeural", "en-US-AriaNeural"],
        "male_cast": ["en-US-ChristopherNeural", "en-US-EricNeural"],
    },
    "horror": {
        "narrator": "en-US-RogerNeural",
        "female_cast": ["en-US-AriaNeural", "en-US-MichelleNeural"],
        "male_cast": ["en-US-EricNeural", "en-US-ChristopherNeural"],
    },
    "fantasy": {
        "narrator": "en-GB-OliverNeural",
        "female_cast": ["en-GB-HollieNeural", "en-IE-EmilyNeural"],
        "male_cast": ["en-IE-ConnorNeural", "en-AU-WilliamMultilingualNeural"],
    },
    "educational": {
        "narrator": "en-US-GuyNeural",
        "female_cast": ["en-US-JennyNeural", "en-US-EmmaNeural"],
        "male_cast": ["en-US-SteffanNeural", "en-US-AndrewNeural"],
    },
    "calm": {
        "narrator": "en-US-EmmaMultilingualNeural",
        "female_cast": ["en-AU-NatashaNeural", "en-US-MichelleNeural"],
        "male_cast": ["en-AU-WilliamMultilingualNeural", "en-US-AndrewMultilingualNeural"],
    },
    "documentary": {
        "narrator": "en-GB-OliverNeural",
        "female_cast": ["en-US-AvaNeural", "en-GB-HollieNeural"],
        "male_cast": ["en-US-ChristopherNeural", "en-US-SteffanNeural"],
    },
    "conversational": {
        "narrator": "en-US-BrianMultilingualNeural",
        "female_cast": ["en-US-JennyNeural", "en-IN-NeerjaExpressiveNeural"],
        "male_cast": ["en-US-AndrewNeural", "en-IN-PrabhatNeural"],
    },
    "dramatic_dialogue": {
        "narrator": "en-US-ChristopherNeural",
        "female_cast": ["en-US-AriaNeural", "en-GB-HollieNeural", "en-US-AvaMultilingualNeural"],
        "male_cast": ["en-US-EricNeural", "en-US-RogerNeural", "en-GB-OliverNeural"],
    },
}

# Allowed Narration Experience Studio options
CONTENT_FORMATS = {
    "complete": {
        "id": "complete",
        "label": "Complete Edition",
        "description": "Preserve all important original content, dialogue, examples, and descriptions faithfully.",
        "word_ratio": 1.0,
    },
    "concise": {
        "id": "concise",
        "label": "Concise Edition",
        "description": "Remove repetition and filler while keeping essential explanations and central meaning.",
        "word_ratio": 0.62,
    },
    "summary": {
        "id": "summary",
        "label": "Quick Summary",
        "description": "Distil main ideas, conclusions, and key takeaways for rapid listening.",
        "word_ratio": 0.30,
    },
    "simplified": {
        "id": "simplified",
        "label": "Simplified Edition",
        "description": "Rewrite complex passages into clear, beginner-friendly language and explain difficult terms.",
        "word_ratio": 0.92,
    },
    "study": {
        "id": "study",
        "label": "Study Edition",
        "description": "Organise into topics, highlight definitions and concepts, and add short section recaps.",
        "word_ratio": 0.85,
    },
    "revision": {
        "id": "revision",
        "label": "Revision Edition",
        "description": "Focus strictly on essential concepts, definitions, formulas, and quick-review takeaways.",
        "word_ratio": 0.42,
    },
}

DETAIL_LEVELS = {
    "very_short": {"id": "very_short", "label": "Very Short", "multiplier": 0.55},
    "short": {"id": "short", "label": "Short", "multiplier": 0.78},
    "balanced": {"id": "balanced", "label": "Balanced", "multiplier": 1.0},
    "detailed": {"id": "detailed", "label": "Detailed", "multiplier": 1.22},
    "very_detailed": {"id": "very_detailed", "label": "Very Detailed", "multiplier": 1.45},
}

# Natural, lively speed multipliers (no more dragging molasses!)
NARRATION_ATMOSPHERES = {
    "original": {
        "id": "original",
        "label": "Original / Neutral",
        "description": "Balanced, crisp narration with Andrew neural voice and zero background audio.",
        "speed_mult": 1.05,
        "pitch_shift": 0,
        "emotion_weight": 0.65,
        "pause_mult": 0.9,
        "ambience_default": False,
        "ambience_type": "none",
        "emphasis_strength": 0.45,
    },
    "cinematic": {
        "id": "cinematic",
        "label": "Cinematic Storytelling",
        "description": "Rich storytelling (Andrew Multilingual) with expressive arcs and warm atmospheric bed.",
        "speed_mult": 1.04,
        "pitch_shift": -1,
        "emotion_weight": 0.95,
        "pause_mult": 1.05,
        "ambience_default": True,
        "ambience_type": "cinematic",
        "emphasis_strength": 0.8,
    },
    "horror": {
        "id": "horror",
        "label": "Horror & Suspense",
        "description": "Deep, tense narrator (Roger) over eerie wind — intensifies only during frightening beats.",
        "speed_mult": 0.96,
        "pitch_shift": -3,
        "emotion_weight": 1.0,
        "pause_mult": 1.22,
        "ambience_default": True,
        "ambience_type": "horror",
        "emphasis_strength": 0.9,
    },
    "fantasy": {
        "id": "fantasy",
        "label": "Fantasy & Adventure",
        "description": "British epic storyteller (Oliver) with lively character cast and ethereal shimmer.",
        "speed_mult": 1.05,
        "pitch_shift": 0,
        "emotion_weight": 0.95,
        "pause_mult": 1.0,
        "ambience_default": True,
        "ambience_type": "fantasy",
        "emphasis_strength": 0.85,
    },
    "educational": {
        "id": "educational",
        "label": "Educational & Explainer",
        "description": "Crisp, engaging explainer (Guy) focused on clarity with clean, distraction-free audio.",
        "speed_mult": 1.09,
        "pitch_shift": 0,
        "emotion_weight": 0.35,
        "pause_mult": 0.92,
        "ambience_default": False,
        "ambience_type": "none",
        "emphasis_strength": 0.65,
    },
    "calm": {
        "id": "calm",
        "label": "Calm & Relaxing",
        "description": "Gentle, soothing bedtime delivery (Emma) over a soft, restful breeze.",
        "speed_mult": 0.94,
        "pitch_shift": -1,
        "emotion_weight": 0.45,
        "pause_mult": 1.15,
        "ambience_default": True,
        "ambience_type": "calm",
        "emphasis_strength": 0.3,
    },
    "documentary": {
        "id": "documentary",
        "label": "Documentary & Professional",
        "description": "Authoritative British narrator (Oliver) crafted for biographies, research, and non-fiction.",
        "speed_mult": 1.06,
        "pitch_shift": -1,
        "emotion_weight": 0.32,
        "pause_mult": 0.95,
        "ambience_default": False,
        "ambience_type": "none",
        "emphasis_strength": 0.55,
    },
    "conversational": {
        "id": "conversational",
        "label": "Conversational",
        "description": "Friendly, upbeat podcast delivery (Brian) ideal for relaxed everyday listening.",
        "speed_mult": 1.11,
        "pitch_shift": 1,
        "emotion_weight": 0.72,
        "pause_mult": 0.85,
        "ambience_default": False,
        "ambience_type": "none",
        "emphasis_strength": 0.55,
    },
    "dramatic_dialogue": {
        "id": "dramatic_dialogue",
        "label": "Dramatic Dialogue",
        "description": "Dynamic cast (Christopher, Aria, Eric, Hollie) with strong emotional separation.",
        "speed_mult": 1.07,
        "pitch_shift": 0,
        "emotion_weight": 1.0,
        "pause_mult": 1.0,
        "ambience_default": False,
        "ambience_type": "cinematic",
        "emphasis_strength": 0.95,
    },
}

DEFAULT_GENERATION_CONFIG = {
    "content_format": "complete",
    "detail_level": "balanced",
    "narration_atmosphere": "cinematic",
    "emotion_detection": True,
    "character_voice_mapping": True,
    "background_ambience": False,
    "sound_effects": False,
    "speaking_speed": 1.05,
    "pitch_preference": 0,
    "emotional_intensity": 0.85,
    "pause_frequency": "normal",  # low | normal | high
    "dramatic_emphasis": 0.7,
    "narrator_voice": "",
    "language": "English",
    "output_quality": "standard",  # compact | standard | high
    "target_duration_minutes": None,  # Optional custom duration covering 100% of PDF evenly
}

COVER_PALETTES = [
    ("#163026", "#E9F0EC"),
    ("#1F2937", "#ECEFF3"),
    ("#2C241E", "#F5EFEA"),
    ("#1E2D36", "#EBF1F4"),
    ("#2F2633", "#F3EFF5"),
    ("#263024", "#EEF3EC"),
]
