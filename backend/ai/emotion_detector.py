"""Emotion recognition module.

Uses `j-hartmann/emotion-english-distilroberta-base` locally when installed via
transformers. If unavailable, falls back transparently to a tuned lexicon +
scene-mood + punctuation + dialogue-cue classifier so narration actually feels
angry, tense, joyful, sad, surprised, or excited rather than defaulting to flat neutral.
"""

from __future__ import annotations

import re
from typing import Any

from backend.ai.model_manager import model_manager

SUPPORTED_EMOTIONS = (
    "neutral",
    "happy",
    "sad",
    "anger",
    "scared",
    "excited",
    "surprised",
    "sarcastic",
)

LABEL_MAP = {
    "joy": "happy",
    "happy": "happy",
    "sadness": "sad",
    "sad": "sad",
    "anger": "anger",
    "angry": "anger",
    "fear": "scared",
    "scared": "scared",
    "surprise": "surprised",
    "surprised": "surprised",
    "disgust": "sarcastic",
    "neutral": "neutral",
}

EMOTION_LEXICON: dict[str, dict[str, float]] = {
    "anger": {
        "furious": 1.5, "rage": 1.6, "angry": 1.4, "hate": 1.4, "betrayed": 1.6,
        "betray": 1.3, "shouted": 1.2, "screamed": 1.2, "yelled": 1.2, "snapped": 1.3,
        "glared": 1.1, "slam": 1.0, "slammed": 1.2, "slamming": 1.2, "liar": 1.5,
        "lies": 1.3, "enough": 0.9, "damn": 1.2, "ruined": 1.1, "fists": 1.0,
        "venom": 1.3, "snarled": 1.5, "barked": 1.1, "demand": 1.0, "accusation": 1.1,
        "never forgive": 1.7, "stop it": 1.3, "get out": 1.4, "how dare": 1.6,
        "promised": 0.6, "destroyed": 0.9, "violently": 1.1,
    },
    "scared": {
        "afraid": 1.4, "terrified": 1.7, "horror": 1.6, "trembled": 1.4, "trembling": 1.4,
        "shaking": 1.2, "shook": 1.1, "pale": 0.8, "shadow": 0.9, "shadows": 1.0,
        "darkness": 1.0, "dark": 0.6, "whispered": 1.1, "whisper": 1.0, "crept": 1.1,
        "creaked": 1.2, "footsteps": 1.1, "echoed": 0.7, "panic": 1.5, "scream": 1.2,
        "ghost": 1.2, "monster": 1.3, "dread": 1.5, "heavy": 0.5, "storm": 0.7,
        "battered": 0.8, "howled": 0.9, "heartbeat": 0.9, "silence": 0.7, "silent": 0.7,
        "locked": 0.7, "unlocked": 1.0, "behind me": 1.2, "cold sweat": 1.5,
        "shivered": 1.3, "eerie": 1.3, "nightmare": 1.3, "trapped": 1.3, "cellar": 0.8,
        "strangely": 0.7, "lantern": 0.4, "fear": 1.0,
    },
    "sad": {
        "tears": 1.5, "cried": 1.4, "weeping": 1.6, "sorrow": 1.6, "grief": 1.7,
        "lonely": 1.4, "alone": 0.7, "empty": 1.0, "goodbye": 1.2, "lost": 0.9,
        "regret": 1.3, "heartbreak": 1.6, "mourn": 1.6, "sigh": 0.9, "sighed": 1.0,
        "broken": 1.1, "never came back": 1.5, "missed": 1.0, "faded": 0.8, "hollow": 1.1,
        "winters": 0.4, "please listen": 0.8, "hiding": 0.6,
    },
    "happy": {
        "smiled": 1.3, "smile": 1.1, "laughed": 1.4, "laugh": 1.2, "warm": 0.9,
        "warmly": 1.0, "joy": 1.5, "happy": 1.4, "delighted": 1.5, "wonderful": 1.2,
        "sunlight": 0.9, "gentle": 0.6, "peaceful": 0.9, "loved": 1.3, "glad": 1.2,
        "grin": 1.1, "grinned": 1.2, "relief": 1.1, "blessed": 1.2, "bright": 0.6,
    },
    "excited": {
        "excited": 1.5, "amazing": 1.3, "finally": 0.9, "adventure": 1.2, "thrilled": 1.6,
        "victory": 1.4, "cheered": 1.5, "unbelievable": 1.2, "raced": 1.0, "soared": 1.3,
        "magic": 1.0, "magical": 1.0, "brilliant": 1.1, "let's go": 1.4, "we did it": 1.6,
        "extraordinary": 1.2, "powerful": 0.7, "achievements": 0.6, "transformed": 0.6,
    },
    "surprised": {
        "suddenly": 1.2, "gasped": 1.5, "shocked": 1.5, "impossible": 1.3, "wait what": 1.6,
        "stared": 0.9, "frozen": 1.0, "astonished": 1.6, "blinked": 0.8, "vanished": 1.2,
        "appeared": 0.8, "couldn't believe": 1.4, "no way": 1.3, "unexpected": 1.2,
        "did you hear": 1.1, "understood": 0.6, "never knew": 1.1, "existed": 0.6,
    },
    "sarcastic": {
        "oh great": 1.6, "yeah right": 1.7, "obviously": 1.0, "sure thing": 1.3, "genius": 1.1,
        "rolled her eyes": 1.6, "rolled his eyes": 1.6, "mocked": 1.4, "scoffed": 1.5,
        "smirked": 1.2, "how wonderful": 1.4, "brilliant idea": 1.2, "typical": 0.9,
    },
}


def detect_emotion(text: str, previous_emotion: str = "neutral", model_name: str | None = None) -> dict[str, Any]:
    cleaned = (text or "").strip()
    if not cleaned:
        return {"emotion": "neutral", "intensity": 0.25, "scores": {"neutral": 1.0}, "engine": "empty"}

    pipe = model_manager.get_emotion_pipeline(model_name)
    if pipe is not None:
        try:
            raw_scores = pipe(cleaned[:512])
            items = raw_scores[0] if raw_scores and isinstance(raw_scores[0], list) else raw_scores
            mapped: dict[str, float] = {}
            for item in items:
                lbl = LABEL_MAP.get(str(item.get("label", "")).lower(), "neutral")
                score = float(item.get("score", 0.0))
                mapped[lbl] = max(mapped.get(lbl, 0.0), score)
            best_label = max(mapped, key=mapped.get)
            best_score = float(mapped[best_label])
            if best_label == "happy" and ("!" in cleaned or best_score > 0.85):
                if re.search(r"\b(thrilled|excited|victory|adventure|amazing|finally|cheered)\b", cleaned, re.I):
                    best_label = "excited"
            return {
                "emotion": best_label,
                "intensity": round(min(1.0, max(0.25, best_score)), 2),
                "scores": {k: round(v, 3) for k, v in mapped.items()},
                "engine": f"distilroberta:{model_name or 'emotion-english'}",
            }
        except Exception:
            pass

    return _rule_based_emotion(cleaned, previous_emotion)


def _rule_based_emotion(text: str, previous_emotion: str = "neutral") -> dict[str, Any]:
    lower = text.lower()
    scores: dict[str, float] = {e: 0.0 for e in SUPPORTED_EMOTIONS}
    scores["neutral"] = 0.72

    for emotion, weights in EMOTION_LEXICON.items():
        for phrase, weight in weights.items():
            if " " in phrase:
                if phrase in lower:
                    scores[emotion] += weight
            else:
                matches = re.findall(rf"\b{re.escape(phrase)}\b", lower)
                if matches:
                    scores[emotion] += weight * min(2.0, 0.95 + 0.3 * len(matches))

    # Punctuation & stylistic cues
    exclamations = text.count("!")
    questions = text.count("?")
    ellipses = text.count("...") + text.count("…")
    if exclamations:
        for e in ("anger", "excited", "surprised"):
            if scores[e] > 0:
                scores[e] += 0.45 * min(exclamations, 3)
        if all(scores[k] == 0 for k in ("anger", "scared", "sad", "sarcastic", "surprised")):
            scores["excited"] += 0.65
    if questions and ("?!" in text or "!?" in text):
        scores["surprised"] += 0.85
    elif questions and ("hear" in lower or "what" in lower or "who" in lower) and scores["scared"] > 0:
        scores["scared"] += 0.35
    if ellipses and scores["scared"] > 0:
        scores["scared"] += 0.4
    if ellipses and scores["sad"] > 0:
        scores["sad"] += 0.3

    # Subtle emotional inertia from previous scene context
    if previous_emotion in scores and previous_emotion != "neutral" and scores[previous_emotion] > 0.2:
        scores[previous_emotion] += 0.25

    total = sum(scores.values()) or 1.0
    norm = {k: round(v / total, 3) for k, v in scores.items() if v > 0}
    best = max(scores, key=scores.get)
    raw_best = scores[best]
    if best == "neutral":
        intensity = 0.36
    else:
        intensity = min(0.98, max(0.45, 0.42 + (raw_best / 2.8)))

    return {
        "emotion": best,
        "intensity": round(intensity, 2),
        "scores": norm,
        "engine": "rule_based_fallback",
    }
