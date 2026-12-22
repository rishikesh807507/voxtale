"""Pydantic request/response schemas for VoxTale API."""

from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


ContentFormat = Literal["complete", "concise", "summary", "simplified", "study", "revision"]
DetailLevel = Literal["very_short", "short", "balanced", "detailed", "very_detailed"]
NarrationAtmosphere = Literal[
    "original",
    "cinematic",
    "horror",
    "fantasy",
    "educational",
    "calm",
    "documentary",
    "conversational",
    "dramatic_dialogue",
]
PauseFrequency = Literal["low", "normal", "high"]
OutputQuality = Literal["compact", "standard", "high"]


class GenerationConfig(BaseModel):
    content_format: ContentFormat = "complete"
    detail_level: DetailLevel = "balanced"
    narration_atmosphere: NarrationAtmosphere = "cinematic"
    emotion_detection: bool = True
    character_voice_mapping: bool = True
    background_ambience: bool = False
    sound_effects: bool = False
    speaking_speed: float = Field(default=1.0, ge=0.7, le=1.5)
    pitch_preference: int = Field(default=0, ge=-6, le=6)
    emotional_intensity: float = Field(default=0.75, ge=0.0, le=1.0)
    pause_frequency: PauseFrequency = "normal"
    dramatic_emphasis: float = Field(default=0.6, ge=0.0, le=1.0)
    narrator_voice: str = ""
    language: str = "English"
    output_quality: OutputQuality = "standard"
    target_duration_minutes: Optional[int] = Field(default=None, ge=1, le=3600)


class BookUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=240)
    author: Optional[str] = Field(default=None, max_length=200)


class CharacterUpdateRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    voice_id: Optional[str] = None
    pitch_offset: Optional[int] = Field(default=None, ge=-6, le=6)
    description: Optional[str] = Field(default=None, max_length=400)


class PassageUpdateRequest(BaseModel):
    speaker: Optional[str] = Field(default=None, min_length=1, max_length=80)
    text: Optional[str] = None
    transformed_text: Optional[str] = None
    emotion: Optional[str] = None
    intensity: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    delivery: Optional[str] = None
    speed: Optional[str] = None
    pitch_shift: Optional[int] = Field(default=None, ge=-6, le=6)
    pause_before: Optional[float] = Field(default=None, ge=0.0, le=4.0)
    emphasis: Optional[list[str]] = None


class BookmarkCreateRequest(BaseModel):
    chapter_id: str
    position_seconds: float = Field(ge=0.0)
    label: str = Field(default="", max_length=160)


class HistoryRecordRequest(BaseModel):
    book_id: str
    chapter_id: str
    position_seconds: float = Field(default=0.0, ge=0.0)
    duration_seconds: float = Field(default=0.0, ge=0.0)
    completed: bool = False


class ProfileCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=300)
    config: GenerationConfig


class SettingsUpdateRequest(BaseModel):
    values: dict[str, Any]
