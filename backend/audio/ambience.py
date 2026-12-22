"""Procedural royalty-free ambient soundscape generator for VoxTale.

Creates clean, subtle WAV ambient beds locally using only Python's standard
library so there are zero licensing issues and zero external asset downloads.
"""

from __future__ import annotations

import array
import math
import random
import wave
from pathlib import Path

from backend import config


def _clamp16(val: float) -> int:
    return max(-32767, min(32767, int(val * 32767.0)))


def ensure_ambience_bed(ambience_type: str, sample_rate: int = config.SAMPLE_RATE, duration_sec: float = 16.0) -> Path | None:
    if ambience_type in ("none", "", None):
        return None
    out_path = config.AMBIENCE_DIR / f"{ambience_type}_{sample_rate}.wav"
    if out_path.exists() and out_path.stat().st_size > 1000:
        return out_path

    n_samples = int(sample_rate * duration_sec)
    samples = array.array("h")
    rng = random.Random(42)
    # One-pole lowpass state for wind / soft noise
    lp1 = 0.0
    lp2 = 0.0

    for i in range(n_samples):
        t = i / sample_rate
        # Seamless loop fade near edges
        loop_env = 1.0
        if t < 0.8:
            loop_env = t / 0.8
        elif t > duration_sec - 0.8:
            loop_env = (duration_sec - t) / 0.8

        val = 0.0
        if ambience_type == "horror":
            # Dark distant wind + subtle eerie low fifth drone
            white = rng.uniform(-1.0, 1.0)
            lp1 = 0.992 * lp1 + 0.008 * white
            lp2 = 0.996 * lp2 + 0.004 * lp1
            wind_swell = 0.5 + 0.5 * math.sin(2 * math.pi * t / duration_sec * 2.0)
            drone = (
                0.28 * math.sin(2 * math.pi * 55.0 * t)
                + 0.16 * math.sin(2 * math.pi * 82.4 * t + 0.4 * math.sin(2 * math.pi * 0.25 * t))
                + 0.08 * math.sin(2 * math.pi * 116.5 * t)
            )
            val = (lp2 * 4.5 * (0.45 + 0.55 * wind_swell) + drone * 0.55) * 0.55

        elif ambience_type == "fantasy":
            # Warm ethereal shimmer chord (D major add9 pad)
            swell = 0.65 + 0.35 * math.sin(2 * math.pi * t / duration_sec)
            val = (
                0.24 * math.sin(2 * math.pi * 146.83 * t)
                + 0.18 * math.sin(2 * math.pi * 220.0 * t)
                + 0.14 * math.sin(2 * math.pi * 293.66 * t + 0.3 * math.sin(2 * math.pi * 0.3 * t))
                + 0.10 * math.sin(2 * math.pi * 329.63 * t)
                + 0.08 * math.sin(2 * math.pi * 369.99 * t)
            ) * swell * 0.42

        elif ambience_type == "calm":
            # Gentle warm pink-ish breeze + quiet soft root hum
            white = rng.uniform(-1.0, 1.0)
            lp1 = 0.985 * lp1 + 0.015 * white
            lp2 = 0.992 * lp2 + 0.008 * lp1
            breath = 0.72 + 0.28 * math.sin(2 * math.pi * t / duration_sec * 2.0)
            pad = 0.14 * math.sin(2 * math.pi * 130.81 * t) + 0.08 * math.sin(2 * math.pi * 196.0 * t)
            val = (lp2 * 2.8 + pad) * breath * 0.48

        elif ambience_type == "cinematic":
            # Subtle warm atmospheric bed (A minor / C warmth)
            swell = 0.6 + 0.4 * math.sin(2 * math.pi * t / duration_sec)
            val = (
                0.24 * math.sin(2 * math.pi * 110.0 * t)
                + 0.18 * math.sin(2 * math.pi * 164.81 * t)
                + 0.12 * math.sin(2 * math.pi * 220.0 * t + 0.2 * math.sin(2 * math.pi * 0.2 * t))
            ) * swell * 0.40

        samples.append(_clamp16(val * loop_env))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(samples.tobytes())
    return out_path
