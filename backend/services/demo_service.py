"""Real neural audio demo generator for VoxTale's landing page preview.

Each narration atmosphere uses a DIFFERENT professional neural voice actor,
real emotional prosody shifts (whispered tension, anger, surprise, calm),
and matching procedural ambience so switching themes sounds unmistakably distinct.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from backend import config
from backend.ai.model_manager import model_manager
from backend.ai.narration_adapter import build_synthesis_params
from backend.audio.synthesizer import assemble_chapter_audio, pick_voice_for_speaker, synthesize_passage

DEMO_EXCERPT = [
    {
        "speaker": "narrator",
        "text": "Rain battered the lighthouse glass as Elena gripped the brass lantern.",
        "emotion": "scared",
        "intensity": 0.78,
        "delivery": "suspenseful",
        "speed": "normal",
        "pause_before": 0.14,
        "emphasis": ["lantern"],
    },
    {
        "speaker": "character_elena",
        "text": '"Did you hear that? Someone unlocked the cellar door!"',
        "emotion": "surprised",
        "intensity": 0.90,
        "delivery": "whispered",
        "speed": "fast",
        "pause_before": 0.18,
        "emphasis": ["unlocked"],
    },
    {
        "speaker": "character_marcus",
        "text": '"You betrayed me, Elena! You promised that ledger was destroyed!"',
        "emotion": "anger",
        "intensity": 0.92,
        "delivery": "confrontational",
        "speed": "fast",
        "pause_before": 0.20,
        "emphasis": ["betrayed"],
    },
]

DEMO_STYLES: list[dict[str, Any]] = [
    {
        "id": "cinematic",
        "label": "Cinematic",
        "description": "Andrew Multilingual + Ava + Christopher — warm dramatic storytelling.",
        "background_ambience": True,
    },
    {
        "id": "horror",
        "label": "Horror & Suspense",
        "description": "Roger (deep baritone) + Aria + Eric — tense cadence over eerie wind.",
        "background_ambience": True,
    },
    {
        "id": "fantasy",
        "label": "Fantasy & Adventure",
        "description": "Oliver (British epic) + Hollie + Connor — immersive storybook world.",
        "background_ambience": True,
    },
    {
        "id": "calm",
        "label": "Calm & Relaxing",
        "description": "Emma Multilingual + Natasha + William — soothing bedtime delivery.",
        "background_ambience": True,
    },
    {
        "id": "educational",
        "label": "Educational",
        "description": "Guy (clear explainer) + Jenny + Steffan — crisp, distraction-free audio.",
        "background_ambience": False,
    },
]


def get_or_generate_demo_wav(style_id: str, force: bool = False) -> Path | None:
    valid = {s["id"]: s for s in DEMO_STYLES}
    style = valid.get(style_id)
    if not style:
        return None
    out_wav = config.DEMO_DIR / f"demo_{style_id}.wav"
    if not force and out_wav.exists() and out_wav.stat().st_size > 2000:
        return out_wav

    voices = model_manager.list_sapi_voices()
    gen_config = {
        **config.DEFAULT_GENERATION_CONFIG,
        "narration_atmosphere": style_id,
        "background_ambience": style["background_ambience"],
        "emotion_detection": True,
        "character_voice_mapping": True,
        "emotional_intensity": 0.92,
    }
    tmp_dir = config.DEMO_DIR / "tmp" / style_id
    tmp_dir.mkdir(parents=True, exist_ok=True)

    items: list[dict[str, Any]] = []
    for idx, p in enumerate(DEMO_EXCERPT):
        voice_name, poff = pick_voice_for_speaker(
            p["speaker"], "", {}, voices, atmosphere=style_id
        )
        params = build_synthesis_params(p, gen_config, character_pitch_offset=poff)
        part = tmp_dir / f"v2_p_{idx}.wav"
        ok, _, _ = synthesize_passage(p["text"], part, voice_name, params, preferred_engine="auto")
        if ok:
            items.append({"passage_id": str(idx), "audio_path": str(part), "params": params})

    if not items:
        return None
    assemble_chapter_audio(items, out_wav, output_quality="high")
    return out_wav if out_wav.exists() else None


def get_demo_metadata() -> dict[str, Any]:
    styles_out = []
    for s in DEMO_STYLES:
        p = config.DEMO_DIR / f"demo_{s['id']}.wav"
        v = int(p.stat().st_mtime) if p.exists() else 1
        styles_out.append(
            {
                **s,
                "audio_url": f"/api/demo/audio/{s['id']}?v={v}",
                "cached": p.exists() and p.stat().st_size > 2000,
            }
        )
    return {
        "title": "The Lantern Keeper",
        "author": "VoxTale Sample Story",
        "excerpt": DEMO_EXCERPT,
        "styles": styles_out,
    }
