"""Narration Experience Studio — Content Format Transformation Engine.

Transforms extracted chapter text according to the user's selected Content Format
and Detail Level slider:
  - complete:   Preserves original content faithfully (NEVER silently summarizes).
  - concise:    Removes repetition/filler while retaining essential meaning.
  - summary:    Genuinely shorter overview of main ideas and conclusions.
  - simplified: Beginner-friendly rewrite explaining complex vocabulary.
  - study:      Structured topics, definitions, key concepts, and section recaps.
  - revision:   High-yield definitions, formulas, facts, and rapid takeaways.

Uses local Ollama LLM (e.g. qwen3:1.7b / llama3.2:1b / gemma3:1b) when running,
with a genuinely distinct extractive & structural fallback when Ollama is offline.
"""

from __future__ import annotations

import re
from typing import Any

import httpx

from backend import config
from backend.ai.model_manager import model_manager


COMPLEX_REPLACEMENTS: dict[str, str] = {
    "utilize": "use",
    "utilization": "use",
    "subsequently": "then",
    "consequently": "so",
    "nevertheless": "still",
    "furthermore": "also",
    "moreover": "also",
    "approximately": "about",
    "demonstrate": "show",
    "demonstrates": "shows",
    "commence": "begin",
    "terminate": "end",
    "facilitate": "help",
    "comprehend": "understand",
    "methodology": "method",
    "paradigm": "model",
    "ameliorate": "improve",
    "ubiquitous": "everywhere",
    "phenomenon": "event",
    "fundamental": "basic",
    "implementation": "setup",
    "characteristics": "traits",
    "individuals": "people",
    "assistance": "help",
    "sufficient": "enough",
    "additional": "extra",
    "numerous": "many",
    "possess": "have",
    "endeavor": "try",
    "acquire": "get",
}


def _target_ratio(content_format: str, detail_level: str) -> float:
    fmt = config.CONTENT_FORMATS.get(content_format, config.CONTENT_FORMATS["complete"])
    det = config.DETAIL_LEVELS.get(detail_level, config.DETAIL_LEVELS["balanced"])
    ratio = fmt["word_ratio"] * det["multiplier"]
    return max(0.18, min(1.0, ratio))


def _split_sentences(text: str) -> list[str]:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return []
    sents = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9\"“])", cleaned)
    return [s.strip() for s in sents if len(s.strip()) > 3]


def _score_sentence(sent: str, idx: int, total: int, word_freq: dict[str, int]) -> float:
    words = re.findall(r"[A-Za-z0-9]+", sent.lower())
    if not words:
        return 0.0
    score = 0.0
    # Prefer informative sentences with keywords
    for w in words:
        if len(w) > 3:
            score += word_freq.get(w, 0) * 0.25
    score /= max(len(words) ** 0.5, 1.0)
    # Position boost: opening & closing sentences matter
    if idx == 0 or idx == total - 1:
        score += 1.4
    elif idx < 3:
        score += 0.6
    # Definition / key takeaway / numeric cue boost
    if re.search(r"\b(is defined as|refers to|means that|therefore|in summary|key|important|formula|law|principle|because|result|conclude)\b", sent, re.I):
        score += 1.6
    if re.search(r"\d+%|\d+\.\d+|=", sent):
        score += 0.8
    # Penalize overly short filler
    if len(words) < 6:
        score -= 0.8
    return score


def _extractive_select(text: str, ratio: float, min_sents: int = 2) -> list[str]:
    sents = _split_sentences(text)
    if len(sents) <= min_sents:
        return sents
    freq: dict[str, int] = {}
    stop = {"that", "this", "with", "from", "have", "were", "they", "their", "about", "there", "which", "when", "what", "been", "into", "more", "also", "then"}
    for s in sents:
        for w in re.findall(r"[A-Za-z]{4,}", s.lower()):
            if w not in stop:
                freq[w] = freq.get(w, 0) + 1
    keep_n = max(min_sents, min(len(sents), int(round(len(sents) * ratio))))
    scored = [(i, _score_sentence(s, i, len(sents), freq), s) for i, s in enumerate(sents)]
    top_indices = sorted(i for i, _, _ in sorted(scored, key=lambda x: x[1], reverse=True)[:keep_n])
    return [sents[i] for i in top_indices]


def _simplify_sentence(sent: str) -> str:
    out = sent
    for complex_w, simple_w in COMPLEX_REPLACEMENTS.items():
        out = re.sub(rf"\b{complex_w}\b", simple_w, out, flags=re.IGNORECASE)
    # Break very long semicolon clauses into simpler sentences
    out = re.sub(r";\s+", ". ", out)
    # Trim parenthetical jargon gracefully
    out = re.sub(r"\s*\([^)]{45,}\)", "", out)
    if len(out.split()) > 30 and ", which " in out:
        out = out.replace(", which ", ". This ", 1)
    return out.strip()


def _fallback_transform(
    text: str,
    chapter_title: str,
    content_format: str,
    detail_level: str,
    ratio_override: float | None = None,
) -> str:
    ratio = (
        max(0.06, min(1.0, float(ratio_override)))
        if ratio_override is not None
        else _target_ratio(content_format, detail_level)
    )

    if content_format == "complete":
        return text.strip()

    if content_format == "concise":
        selected = _extractive_select(text, min(0.92, max(0.06, ratio)), min_sents=1)
        return "\n\n".join(selected)

    if content_format == "summary":
        selected = _extractive_select(text, min(0.65, max(0.06, ratio)), min_sents=1)
        intro = f"Summary of {chapter_title}."
        body = " ".join(selected)
        return f"{intro}\n\n{body}"

    if content_format == "simplified":
        paragraphs = [p.strip() for p in re.split(r"\n{2,}", text.strip()) if p.strip()]
        out_paras: list[str] = []
        for p in paragraphs:
            sents = _split_sentences(p)
            simple_sents = [_simplify_sentence(s) for s in sents]
            if (ratio_override is not None and ratio_override < 0.85) or detail_level in ("very_short", "short"):
                keep = max(1, int(round(len(simple_sents) * ratio)))
                simple_sents = simple_sents[:keep]
            out_paras.append(" ".join(simple_sents))
        return "In simple terms:\n\n" + "\n\n".join(out_paras)

    if content_format == "study":
        selected = _extractive_select(text, min(0.95, max(0.08, ratio)), min_sents=1)
        defs = [s for s in selected if re.search(r"\b(is|are|refers to|means|defined as|consists of)\b", s, re.I)]
        core = [s for s in selected if s not in defs]
        parts = [f"Study Guide: {chapter_title}."]
        if core:
            parts.append("Key Concepts:\n\n" + "\n\n".join(core))
        if defs:
            parts.append("Important Definitions and Explanations:\n\n" + "\n\n".join(defs[:4]))
        recap_source = selected[-1] if selected else ""
        if recap_source:
            parts.append(f"Section Recap: {recap_source}")
        return "\n\n".join(parts)

    if content_format == "revision":
        selected = _extractive_select(text, min(0.70, max(0.06, ratio)), min_sents=1)
        max_pts = max(2, min(12, len(selected)))
        bullets = [f"Key point {i + 1}: {s}" for i, s in enumerate(selected[:max_pts])]
        return f"Rapid Revision for {chapter_title}.\n\n" + "\n\n".join(bullets)

    return text.strip()


def _strip_llm_preamble(text: str) -> str:
    """Remove chatty lead-ins small LLMs add so the audiobook reads pure narration."""
    out = re.sub(r"<think>.*?</think>", "", text or "", flags=re.DOTALL).strip()
    out = re.sub(r"[#*_`]+", "", out).strip()
    # Drop opening lead-in line like "Here is a rewritten version...:" or "Okay, here are...:"
    lines = out.splitlines()
    if lines and re.match(
        r"^(?:sure|okay|ok|certainly|here(?:'s| is| are)|below is|the following)[^.\n]{0,110}:$",
        lines[0].strip(),
        flags=re.IGNORECASE,
    ):
        out = "\n".join(lines[1:]).strip()
    # Strip stray outer quotes if whole output is wrapped in quotes
    if len(out) > 20 and out[0] in ('"', "“") and out[-1] in ('"', "”"):
        out = out[1:-1].strip()
    return out.strip()


def _ollama_transform(
    model: str,
    text: str,
    chapter_title: str,
    content_format: str,
    detail_level: str,
    language: str,
) -> str | None:
    detail_desc = {
        "very_short": "Keep it extremely brief (about 25-35% of original length).",
        "short": "Keep it short and focused (about 45-55% of original length).",
        "balanced": "Use a balanced length covering all central ideas clearly.",
        "detailed": "Be thorough and preserve rich explanations and examples.",
        "very_detailed": "Be comprehensive and preserve nuanced details and context.",
    }.get(detail_level, "Use a balanced length.")

    format_prompts = {
        "concise": (
            f"Rewrite the passage below into a Concise Edition for audio narration in {language}. "
            "Remove repetition and filler while retaining all essential explanations and core meaning. "
            f"{detail_desc}"
        ),
        "summary": (
            f"Write a genuinely SHORT Quick Summary of the passage below for audio narration in {language}. "
            "Use strictly 3 to 5 crisp sentences covering ONLY the main ideas and conclusions. Much shorter than the original. No markdown symbols. "
            f"{detail_desc}"
        ),
        "simplified": (
            f"Rewrite the passage below as a Simplified Edition in {language}. "
            "Use clear, beginner-friendly language, break up long sentences, and briefly explain difficult terms without distorting facts. "
            f"{detail_desc}"
        ),
        "study": (
            f"Transform the passage below into a spoken Study Edition in {language}. "
            "Organise into clear topics, explain important concepts and definitions, and finish with a short Section Recap. "
            "Write natural spoken paragraphs without markdown symbols. "
            f"{detail_desc}"
        ),
        "revision": (
            f"Transform the passage below into a spoken Revision Edition in {language}. "
            "Prioritise essential concepts, definitions, formulas, and high-yield facts with quick takeaways. "
            "Use clean spoken phrasing without markdown symbols. "
            f"{detail_desc}"
        ),
    }
    instruction = format_prompts.get(content_format)
    if not instruction:
        return None

    # Keep prompt within laptop-friendly context window
    source = text[:4500]
    prompt = (
        f"{instruction}\n"
        "IMPORTANT: Output ONLY the final spoken narration text. Do NOT say 'Here is' or 'Sure' or add any preamble or commentary.\n\n"
        f"Chapter: {chapter_title}\n\nSource text:\n{source}\n\nSpoken narration:"
    )
    try:
        with httpx.Client(timeout=120.0) as client:
            resp = client.post(
                f"{config.OLLAMA_BASE_URL}/api/generate",
                json={
                    "model": model,
                    "prompt": prompt,
                    "stream": False,
                    "keep_alive": "15m",
                    "options": {"temperature": 0.3, "num_predict": 900},
                },
            )
            if resp.status_code != 200:
                return None
            out = _strip_llm_preamble(resp.json().get("response", ""))
            if len(out.split()) >= 12:
                return out
    except Exception:
        return None
    return None


def transform_chapter_text(
    text: str,
    chapter_title: str,
    content_format: str = "complete",
    detail_level: str = "balanced",
    language: str = "English",
    use_llm: bool = True,
    llm_model: str | None = None,
    ratio_override: float | None = None,
    resolved_llm: str | None = "__unset__",
) -> tuple[str, str]:
    """Return (transformed_text, engine_label).

    Guarantees Complete Edition never summarizes or drops original content,
    and processes EVERY chunk of long chapters with ZERO truncation.
    """
    if content_format == "complete":
        return text.strip(), "original_preserved"

    if use_llm:
        selected = (
            model_manager.select_ollama_model(llm_model)
            if resolved_llm == "__unset__"
            else resolved_llm
        )
        if selected:
            # Process ALL chunks of the chapter — NEVER truncate at 12,000 chars!
            if len(text) <= 4500:
                out = _ollama_transform(selected, text, chapter_title, content_format, detail_level, language)
                if out:
                    return out, f"ollama:{selected}"
            else:
                chunks = [text[i : i + 4000] for i in range(0, len(text), 4000)]
                results: list[str] = []
                for c in chunks:
                    if not c.strip():
                        continue
                    out = _ollama_transform(selected, c, chapter_title, content_format, detail_level, language)
                    if out:
                        results.append(out)
                    else:
                        results.append(_fallback_transform(c, chapter_title, content_format, detail_level, ratio_override))
                if results:
                    return "\n\n".join(results), f"ollama:{selected}"

    return _fallback_transform(text, chapter_title, content_format, detail_level, ratio_override), "extractive_fallback"


def estimate_duration_seconds(word_count: int, content_format: str = "complete", detail_level: str = "balanced", speed: float = 1.0) -> float:
    ratio = _target_ratio(content_format, detail_level)
    effective_words = max(10, int(word_count * ratio))
    wpm = config.WORDS_PER_MINUTE_BASE * max(0.7, min(1.5, speed))
    return round((effective_words / wpm) * 60.0, 1)
