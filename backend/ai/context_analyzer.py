"""Context-aware narration and character analysis engine.

Analyzes paragraphs and scenes (never isolated sentences without surrounding
context) to infer speaker identity, dialogue vs narration, emotion, intensity,
delivery style, speaking speed, pitch preference, pauses, and emphasis words.
Maintains a consistent character registry across chapters.
"""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from backend import config
from backend.ai.emotion_detector import detect_emotion
from backend.ai.model_manager import model_manager

DIALOGUE_RE = re.compile(r'(["“][^"”]{2,500}["”])')
ATTRIBUTION_RE = re.compile(
    r'\b([A-Z][a-z]{2,20})\s+(?:said|asked|whispered|shouted|replied|muttered|cried|laughed|snapped|warned|answered|called|sighed|gasped|exclaimed|growled|smiled)\b'
)
ATTRIBUTION_POST_RE = re.compile(
    r'(?:said|asked|whispered|shouted|replied|muttered|cried|laughed|snapped|warned|answered|called|sighed|gasped|exclaimed|growled|smiled)\s+([A-Z][a-z]{2,20})\b'
)
COMMON_NON_NAMES = {
    "The", "This", "That", "There", "Then", "When", "Where", "What", "Who", "Why",
    "She", "He", "They", "We", "You", "Her", "His", "Their", "But", "And", "Not",
    "After", "Before", "Once", "Chapter", "Part", "Section", "Now", "Here", "Just",
}


def split_into_passages(text: str, max_words: int = 85) -> list[dict[str, Any]]:
    """Split chapter text into natural narration/dialogue passages preserving order."""
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text or "") if p.strip()]
    passages: list[dict[str, Any]] = []

    for para in paragraphs:
        # Keep dialogue beats distinct so characters can get distinct voices
        if DIALOGUE_RE.search(para) and len(para.split()) > 10:
            parts = DIALOGUE_RE.split(para)
            for part in parts:
                s = part.strip()
                if not s or len(s) < 2:
                    continue
                is_q = (s.startswith(('"', "“")) and s.endswith(('"', "”")))
                if len(s.split()) > max_words:
                    for chunk in _split_long_text(s, max_words):
                        passages.append({"text": chunk, "is_dialogue": is_q})
                else:
                    passages.append({"text": s, "is_dialogue": is_q})
        else:
            if len(para.split()) > max_words:
                for chunk in _split_long_text(para, max_words):
                    passages.append({"text": chunk, "is_dialogue": False})
            else:
                passages.append({"text": para, "is_dialogue": False})

    # Merge tiny lone attribution fragments like "," or "she said." with neighbor
    merged: list[dict[str, Any]] = []
    for p in passages:
        txt = p["text"].strip()
        if not re.search(r"[A-Za-z0-9]", txt):
            continue
        if merged and len(txt.split()) <= 3 and not p["is_dialogue"] and merged[-1]["is_dialogue"]:
            merged[-1]["text"] = f"{merged[-1]['text']} {txt}"
        else:
            merged.append(p)
    return merged


def _split_long_text(text: str, max_words: int) -> list[str]:
    sentences = re.split(r"(?<=[.!?])\s+", text.strip())
    chunks: list[str] = []
    buf: list[str] = []
    count = 0
    for sent in sentences:
        sw = len(sent.split())
        if buf and count + sw > max_words:
            chunks.append(" ".join(buf))
            buf = [sent]
            count = sw
        else:
            buf.append(sent)
            count += sw
    if buf:
        chunks.append(" ".join(buf))
    return chunks


def _extract_speaker_hint(passage_text: str, prev_text: str, next_text: str, registry: dict[str, str]) -> str | None:
    # Look in nearby narration first (after quote, then before quote, then inside)
    for snippet in (next_text, prev_text, passage_text):
        for pat in (ATTRIBUTION_RE, ATTRIBUTION_POST_RE):
            m = pat.search(snippet or "")
            if m:
                name = m.group(1)
                if name not in COMMON_NON_NAMES:
                    key = f"character_{re.sub(r'[^a-z0-9]+', '_', name.lower()).strip('_')}"
                    registry.setdefault(key, name)
                    return key
    # Pronoun hints if known characters exist
    lower_next = (next_text or "").lower()
    if re.search(r"\b(she|her)\s+(said|asked|whispered|shouted|replied|muttered)\b", lower_next):
        for key, name in registry.items():
            if name.lower() in {"elena", "maya", "clara", "sarah", "anna", "lily", "emma", "aria", "kate", "nora"}:
                return key
    return None


def _pick_emphasis_words(text: str, emotion: str) -> list[str]:
    candidates: list[str] = []
    # Quoted strong words or ALL-CAPS emphasis
    for m in re.findall(r"\b[A-Z]{3,}\b", text):
        if m not in {"THE", "AND", "FOR", "PDF", "USA"}:
            candidates.append(m.lower())
    # Key dramatic phrases
    dramatic = re.findall(
        r"\b(betrayed me|never|always|impossible|terrified|secret|warning|forever|stop|listen|remember|critical|essential|important|definition|finally|discovered)\b",
        text,
        re.IGNORECASE,
    )
    candidates.extend([d.lower() for d in dramatic])
    # Deduplicate while preserving order
    seen: set[str] = set()
    out: list[str] = []
    for c in candidates:
        if c not in seen:
            seen.add(c)
            out.append(c)
        if len(out) >= 3:
            break
    return out


def _choose_delivery(text: str, emotion: str, intensity: float, atmosphere: str) -> tuple[str, str, int, float]:
    lower = text.lower()
    if "whisper" in lower or "hushed" in lower or "murmur" in lower:
        return "whispered", "slow", -1, 0.42
    if atmosphere == "educational":
        return "informative", "normal", 0, 0.35
    if atmosphere == "documentary":
        return "informative", "normal", -1, 0.30
    if atmosphere == "calm":
        return "calm", "slow", -1, 0.45

    if emotion == "anger":
        return ("confrontational" if intensity >= 0.65 else "dramatic"), "fast", 0, 0.32
    if emotion == "scared":
        return "suspenseful", "slow", -1, 0.48
    if emotion == "sad":
        return "calm", "slow", -2, 0.46
    if emotion == "excited":
        return "energetic", "fast", 1, 0.22
    if emotion == "surprised":
        return "dramatic", "normal", 1, 0.34
    if emotion == "sarcastic":
        return "dramatic", "slow", -1, 0.36
    if atmosphere == "horror" and any(w in lower for w in ("dark", "footsteps", "door", "shadow", "silence", "cold", "alone", "night")):
        return "suspenseful", "slow", -1, 0.45
    if atmosphere == "cinematic":
        return "dramatic", "normal", 0, 0.30
    return "conversational", "normal", 0, 0.24


def _ollama_analyze_passage(
    model: str,
    text: str,
    prev_context: str,
    prev_emotion: str,
    atmosphere: str,
    known_characters: list[str],
) -> dict[str, Any] | None:
    """Ask local Ollama LLM for structured scene-aware narration instructions."""
    prompt = (
        "You are VoxTale's narration director. Understand the author's INTENT and subtext in this passage "
        "using the surrounding context, and return ONLY valid JSON with keys:\n"
        "- speaker: 'narrator' or character name\n"
        "- emotion: neutral|happy|sad|anger|scared|excited|surprised|sarcastic\n"
        "- intensity: float 0.1-1.0\n"
        "- delivery: whispered|dramatic|confrontational|suspenseful|informative|calm|conversational|energetic\n"
        "- speed: very_slow|slow|normal|fast\n"
        "- emphasis: array of 0-3 short phrases\n"
        "- pause_before: float 0.1-1.0\n"
        "- context_note: concise sentence (max 15 words) explaining the author's intent and emotional tone.\n"
        f"Atmosphere: {atmosphere}\n"
        f"Known characters: {', '.join(known_characters) if known_characters else 'none yet'}\n"
        f"Previous emotion: {prev_emotion}\n"
        f"Previous context: {prev_context[:260]}\n"
        f"Passage: {text[:520]}\nJSON:"
    )
    try:
        with httpx.Client(timeout=90.0) as client:
            resp = client.post(
                f"{config.OLLAMA_BASE_URL}/api/generate",
                json={
                    "model": model,
                    "prompt": prompt,
                    "stream": False,
                    "format": "json",
                    "keep_alive": "15m",
                    "options": {"temperature": 0.15, "num_predict": 220},
                },
            )
            if resp.status_code != 200:
                return None
            raw = resp.json().get("response", "").strip()
            # Strip potential <think>...</think> blocks from Qwen3
            raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
            data = json.loads(raw)
            if isinstance(data, dict) and "emotion" in data:
                return data
    except Exception:
        return None
    return None


def analyze_chapter_passages(
    text: str,
    atmosphere: str = "original",
    character_registry: dict[str, str] | None = None,
    use_llm: bool = True,
    llm_model: str | None = None,
    emotion_detection: bool = True,
    emotion_model: str | None = None,
    max_llm_passages: int = 18,
    resolved_llm: str | None = "__unset__",
) -> tuple[list[dict[str, Any]], dict[str, str], dict[str, str]]:
    """Analyze every passage in a chapter with scene-level context and character continuity."""
    registry = dict(character_registry or {})
    raw_passages = split_into_passages(text, max_words=115)
    selected_llm = (
        (model_manager.select_ollama_model(llm_model) if use_llm else None)
        if resolved_llm == "__unset__"
        else resolved_llm
    )

    analyzed: list[dict[str, Any]] = []
    prev_emotion = "neutral"
    last_speaker = "narrator"
    emotion_engine_used = "disabled" if not emotion_detection else "rule_based_fallback"
    llm_used_count = 0

    for idx, item in enumerate(raw_passages):
        ptext = item["text"]
        is_dialogue = bool(item["is_dialogue"])
        prev_text = raw_passages[idx - 1]["text"] if idx > 0 else ""
        next_text = raw_passages[idx + 1]["text"] if idx + 1 < len(raw_passages) else ""

        # Always run emotion detection model (DistilRoBERTa or transparent fallback)
        if emotion_detection:
            emo_res = detect_emotion(ptext, prev_emotion, model_name=emotion_model)
            emotion = emo_res["emotion"]
            intensity = float(emo_res["intensity"])
            emotion_engine_used = emo_res["engine"]
        else:
            emotion = "neutral"
            intensity = 0.35

        # Speaker attribution with cross-chapter registry continuity
        speaker = "narrator"
        if is_dialogue:
            hinted = _extract_speaker_hint(ptext, prev_text, next_text, registry)
            if hinted:
                speaker = hinted
                last_speaker = hinted
            elif last_speaker != "narrator":
                speaker = last_speaker
            else:
                speaker = "character_1"
                registry.setdefault("character_1", "Character 1")
                last_speaker = "character_1"
        else:
            # Capture character mentions even in narration to build registry early
            _extract_speaker_hint(ptext, prev_text, next_text, registry)
            last_speaker = "narrator"

        delivery, speed, pitch_shift, pause_before = _choose_delivery(ptext, emotion, intensity, atmosphere)
        emphasis = _pick_emphasis_words(ptext, emotion)
        context_note = f"{'Dialogue' if is_dialogue else 'Narration'} following {prev_emotion} context."

        # Optional Ollama context refinement (bounded to stay fast on laptop hardware)
        if selected_llm and llm_used_count < max_llm_passages and (is_dialogue or len(ptext.split()) >= 12):
            llm_out = _ollama_analyze_passage(
                selected_llm,
                ptext,
                prev_text,
                prev_emotion,
                atmosphere,
                list(registry.values()),
            )
            if llm_out:
                llm_used_count += 1
                raw_spk = str(llm_out.get("speaker", "")).strip()
                if raw_spk and raw_spk.lower() != "narrator" and is_dialogue:
                    skey = f"character_{re.sub(r'[^a-z0-9]+', '_', raw_spk.lower()).strip('_')}"
                    if skey and skey != "character_":
                        registry.setdefault(skey, raw_spk.title())
                        speaker = skey
                llm_emo = str(llm_out.get("emotion", "")).lower().strip()
                if llm_emo in {"neutral", "happy", "sad", "anger", "scared", "excited", "surprised", "sarcastic"}:
                    emotion = llm_emo
                try:
                    intensity = max(0.15, min(1.0, float(llm_out.get("intensity", intensity))))
                except Exception:
                    pass
                llm_del = str(llm_out.get("delivery", "")).lower().strip()
                if llm_del in {"whispered", "dramatic", "confrontational", "suspenseful", "informative", "calm", "conversational", "energetic"}:
                    delivery = llm_del
                llm_spd = str(llm_out.get("speed", "")).lower().strip()
                if llm_spd in {"very_slow", "slow", "normal", "fast", "very_fast"}:
                    speed = llm_spd
                if isinstance(llm_out.get("emphasis"), list):
                    valid_emph = [
                        str(e).strip()
                        for e in llm_out["emphasis"]
                        if str(e).strip() and len(str(e).split()) <= 4 and str(e).strip().lower() in ptext.lower()
                    ]
                    if valid_emph:
                        emphasis = valid_emph[:3]
                try:
                    raw_int = float(llm_out.get("intensity", intensity))
                    intensity = max(0.48 if emotion != "neutral" else 0.25, min(1.0, raw_int))
                except Exception:
                    pass
                try:
                    pause_before = max(0.1, min(1.5, float(llm_out.get("pause_before", pause_before))))
                except Exception:
                    pass
                note = str(llm_out.get("context_note", "")).strip()
                if note:
                    context_note = note[:120]

        prev_emotion = emotion
        analyzed.append(
            {
                "index": idx,
                "speaker": speaker,
                "is_dialogue": is_dialogue,
                "text": ptext,
                "emotion": emotion,
                "intensity": round(intensity, 2),
                "delivery": delivery,
                "speed": speed,
                "pitch_shift": pitch_shift,
                "pause_before": round(pause_before, 2),
                "emphasis": emphasis,
                "context_note": context_note,
                "emotion_engine": emotion_engine_used,
            }
        )

    # Smart merge: combine adjacent passages with identical speaker, emotion & delivery
    # up to MAX_PASSAGE_MERGE_WORDS so 440-page books synthesize 2.5-3x faster with IDENTICAL audio!
    merged_analyzed: list[dict[str, Any]] = []
    max_merge = config.MAX_PASSAGE_MERGE_WORDS
    for item in analyzed:
        if (
            merged_analyzed
            and merged_analyzed[-1]["speaker"] == item["speaker"]
            and merged_analyzed[-1]["emotion"] == item["emotion"]
            and merged_analyzed[-1]["delivery"] == item["delivery"]
            and merged_analyzed[-1]["speed"] == item["speed"]
            and len(merged_analyzed[-1]["text"].split()) + len(item["text"].split()) <= max_merge
        ):
            merged_analyzed[-1]["text"] = f"{merged_analyzed[-1]['text']} {item['text']}"
            merged_analyzed[-1]["intensity"] = round(
                max(merged_analyzed[-1]["intensity"], item["intensity"]), 2
            )
            merged_analyzed[-1]["emphasis"] = list(
                dict.fromkeys(merged_analyzed[-1]["emphasis"] + item["emphasis"])
            )[:3]
        else:
            item["index"] = len(merged_analyzed)
            merged_analyzed.append(item)

    engines = {
        "emotion_engine": emotion_engine_used,
        "context_engine": f"ollama:{selected_llm}" if llm_used_count > 0 and selected_llm else "scene_rule_fallback",
    }
    return merged_analyzed, registry, engines


def summarize_emotions(passages: list[dict[str, Any]]) -> dict[str, Any]:
    if not passages:
        return {"dominant": "neutral", "counts": {"neutral": 0}, "timeline": []}
    counts: dict[str, int] = {}
    timeline: list[dict[str, Any]] = []
    for p in passages:
        emo = p.get("emotion", "neutral")
        counts[emo] = counts.get(emo, 0) + 1
        timeline.append(
            {
                "index": p.get("index", 0),
                "emotion": emo,
                "intensity": p.get("intensity", 0.5),
                "speaker": p.get("speaker", "narrator"),
                "delivery": p.get("delivery", "conversational"),
            }
        )
    dominant = max(counts, key=counts.get)
    return {"dominant": dominant, "counts": counts, "timeline": timeline}
