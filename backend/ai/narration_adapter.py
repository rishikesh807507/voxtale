"""Adapter converting context & emotion metadata into crisp, expressive TTS controls.

Prevents downward speed-stacking so narration always sounds lively, natural, and
human — while making every emotion and Narration Atmosphere clearly audible
across neural TTS (edge-tts) and local fallbacks (Piper, OpenVoice, SAPI).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from backend import config


SPEED_LABEL_TO_MULT = {
    "very_slow": 0.90,
    "slow": 0.95,
    "normal": 1.00,
    "fast": 1.09,
    "very_fast": 1.15,
}

# Expressive emotion deltas (rate delta, pitch semitones/Hz feel, volume %, pause sec)
EMOTION_MODIFIERS: dict[str, dict[str, float]] = {
    "neutral": {"rate": 0.0, "pitch": 0.0, "volume": 0.0, "pause": 0.0},
    "happy": {"rate": 0.07, "pitch": 2.0, "volume": 6.0, "pause": -0.04},
    "excited": {"rate": 0.14, "pitch": 3.5, "volume": 12.0, "pause": -0.05},
    "sad": {"rate": -0.08, "pitch": -2.5, "volume": -10.0, "pause": 0.16},
    "anger": {"rate": 0.13, "pitch": 1.2, "volume": 16.0, "pause": 0.05},
    "scared": {"rate": -0.04, "pitch": 1.8, "volume": -10.0, "pause": 0.20},
    "surprised": {"rate": 0.09, "pitch": 3.8, "volume": 10.0, "pause": 0.10},
    "sarcastic": {"rate": -0.05, "pitch": -1.8, "volume": 2.0, "pause": 0.10},
}

DELIVERY_MODIFIERS: dict[str, dict[str, float]] = {
    "whispered": {"rate": -0.06, "pitch": -2.0, "volume": -16.0, "pause": 0.18},
    "dramatic": {"rate": -0.03, "pitch": -1.2, "volume": 6.0, "pause": 0.16},
    "confrontational": {"rate": 0.10, "pitch": 0.8, "volume": 14.0, "pause": 0.04},
    "suspenseful": {"rate": -0.06, "pitch": -2.2, "volume": -6.0, "pause": 0.22},
    "informative": {"rate": 0.03, "pitch": 0.0, "volume": 3.0, "pause": 0.08},
    "calm": {"rate": -0.06, "pitch": -1.0, "volume": -6.0, "pause": 0.14},
    "conversational": {"rate": 0.04, "pitch": 0.5, "volume": 0.0, "pause": 0.0},
    "energetic": {"rate": 0.11, "pitch": 2.5, "volume": 10.0, "pause": -0.03},
}


@dataclass
class SynthesisParams:
    rate_multiplier: float  # 0.82 - 1.45
    sapi_rate: int          # -4 to +6
    pitch_semitones: int    # -6 to +6
    volume_pct: int         # 55 to 100
    edge_rate_str: str      # e.g. "+12%", "-6%"
    edge_pitch_str: str     # e.g. "+8Hz", "-10Hz"
    edge_volume_str: str    # e.g. "+10%", "-12%"
    pause_before_ms: int
    pause_after_ms: int
    emphasis_words: list[str]
    ambience_type: str      # none | cinematic | horror | fantasy | calm
    ambience_gain: float    # 0.0 - 0.14


def build_synthesis_params(
    passage: dict[str, Any],
    gen_config: dict[str, Any],
    character_pitch_offset: int = 0,
) -> SynthesisParams:
    atmosphere_id = gen_config.get("narration_atmosphere", "original")
    atm = config.NARRATION_ATMOSPHERES.get(atmosphere_id, config.NARRATION_ATMOSPHERES["original"])

    emotion = str(passage.get("emotion", "neutral")).lower()
    intensity = float(passage.get("intensity", 0.55))
    delivery = str(passage.get("delivery", "conversational")).lower()
    speed_label = str(passage.get("speed", "normal")).lower()

    use_emotion = bool(gen_config.get("emotion_detection", True))
    user_speed = float(gen_config.get("speaking_speed", 1.05))
    user_pitch = int(gen_config.get("pitch_preference", 0))
    user_emo_intensity = float(gen_config.get("emotional_intensity", 0.85))
    user_emphasis = float(gen_config.get("dramatic_emphasis", 0.7))
    pause_pref = gen_config.get("pause_frequency", "normal")

    # Educational & Documentary restrain emotional swing for clarity
    eff_weight = (atm["emotion_weight"] * user_emo_intensity * max(0.5, intensity)) if use_emotion else 0.0

    # Horror is scene-aware: only ramp up suspense heavily on tense scenes
    tense_scene = emotion in ("scared", "anger", "surprised", "sad") or delivery in (
        "whispered",
        "suspenseful",
        "dramatic",
        "confrontational",
    )
    if atmosphere_id == "horror" and not tense_scene:
        eff_weight *= 0.45

    emo_mod = EMOTION_MODIFIERS.get(emotion, EMOTION_MODIFIERS["neutral"])
    del_mod = DELIVERY_MODIFIERS.get(delivery, DELIVERY_MODIFIERS["conversational"])

    # Combine smoothly WITHOUT dragging down into slow molasses
    label_mult = SPEED_LABEL_TO_MULT.get(speed_label, 1.0)
    speed_mult = user_speed * atm["speed_mult"] * (1.0 + (label_mult - 1.0) * 0.55)
    speed_mult += (emo_mod["rate"] * eff_weight) + (del_mod["rate"] * eff_weight * 0.45)
    # Keep minimum snappy & human!
    speed_mult = max(0.84, min(1.42, speed_mult))

    edge_rate_pct = int(round((speed_mult - 1.0) * 100))
    edge_rate_pct = max(-16, min(42, edge_rate_pct))
    edge_rate_str = f"{edge_rate_pct:+d}%"

    sapi_rate = int(round((speed_mult - 1.0) * 10.0))
    sapi_rate = max(-3, min(6, sapi_rate))

    raw_pitch = (
        user_pitch
        + character_pitch_offset
        + int(passage.get("pitch_shift", 0)) * 0.65
        + atm["pitch_shift"] * (1.0 if (atmosphere_id != "horror" or tense_scene) else 0.35)
        + emo_mod["pitch"] * eff_weight
        + del_mod["pitch"] * eff_weight * 0.35
    )
    pitch_semitones = int(max(-6, min(6, round(raw_pitch))))
    # Neural edge-tts pitch uses Hz offsets — ~4Hz per semitone gives rich, natural shifts
    pitch_hz = int(max(-24, min(26, round(raw_pitch * 4.2))))
    edge_pitch_str = f"{pitch_hz:+d}Hz"

    vol_delta = (emo_mod["volume"] * eff_weight) + (del_mod["volume"] * eff_weight * 0.45)
    edge_vol_pct = int(max(-22, min(24, round(vol_delta))))
    edge_volume_str = f"{edge_vol_pct:+d}%"
    volume_pct = int(max(68, min(100, round(92 + vol_delta * 0.5))))

    # Natural, crisp pauses (not awkward dead air)
    pause_pref_mult = {"low": 0.65, "normal": 1.0, "high": 1.38}.get(pause_pref, 1.0)
    base_before = min(0.28, float(passage.get("pause_before", 0.18)))
    extra_pause = max(0.0, (emo_mod["pause"] + del_mod["pause"] * 0.4) * eff_weight)
    pause_before_s = (base_before + extra_pause) * atm["pause_mult"] * pause_pref_mult
    if passage.get("is_dialogue"):
        pause_before_s = max(pause_before_s, 0.14)
    pause_after_s = (0.18 + (0.08 if atmosphere_id == "educational" else 0.0)) * pause_pref_mult

    pause_before_ms = int(max(60, min(650, round(pause_before_s * 1000))))
    pause_after_ms = int(max(100, min(550, round(pause_after_s * 1000))))

    emphasis_words = list(passage.get("emphasis", [])) if user_emphasis >= 0.35 else []

    use_ambience = bool(gen_config.get("background_ambience", False))
    ambience_type = atm["ambience_type"] if use_ambience else "none"
    if use_ambience and ambience_type == "none":
        ambience_type = "calm"
    ambience_gain = 0.0
    if ambience_type != "none":
        if ambience_type == "horror":
            ambience_gain = 0.11 if tense_scene else 0.055
        elif ambience_type == "fantasy":
            ambience_gain = 0.075
        elif ambience_type == "calm":
            ambience_gain = 0.06
        elif ambience_type == "cinematic":
            ambience_gain = 0.055

    return SynthesisParams(
        rate_multiplier=round(speed_mult, 3),
        sapi_rate=sapi_rate,
        pitch_semitones=pitch_semitones,
        volume_pct=volume_pct,
        edge_rate_str=edge_rate_str,
        edge_pitch_str=edge_pitch_str,
        edge_volume_str=edge_volume_str,
        pause_before_ms=pause_before_ms,
        pause_after_ms=pause_after_ms,
        emphasis_words=emphasis_words,
        ambience_type=ambience_type,
        ambience_gain=ambience_gain,
    )
