"""Comprehensive pytest suite for VoxTale backend, AI engine, studio formats & audio."""

from __future__ import annotations

import os
import sys
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend import config
from backend.ai.content_transformer import transform_chapter_text
from backend.ai.context_analyzer import analyze_chapter_passages, summarize_emotions
from backend.ai.emotion_detector import detect_emotion
from backend.ai.narration_adapter import build_synthesis_params
from backend.audio.ambience import ensure_ambience_bed
from backend.audio.synthesizer import assemble_chapter_audio, pick_voice_for_speaker, synthesize_passage
from backend.database.db import init_db
from backend.pdf.extractor import extract_pdf
from samples.create_sample_pdf import build_sample_pdf


@pytest.fixture(scope="module")
def sample_pdf(tmp_path_factory) -> Path:
    d = tmp_path_factory.mktemp("pdfs")
    return build_sample_pdf(d / "the_lighthouse_secret.pdf")


@pytest.fixture()
def isolated_app(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(config, "UPLOADS_DIR", tmp_path / "uploads")
    monkeypatch.setattr(config, "AUDIO_DIR", tmp_path / "audio")
    monkeypatch.setattr(config, "AMBIENCE_DIR", tmp_path / "ambience")
    monkeypatch.setattr(config, "DEMO_DIR", tmp_path / "demo")
    monkeypatch.setattr(config, "DB_PATH", tmp_path / "test_voxtale.db")
    for p in (config.UPLOADS_DIR, config.AUDIO_DIR, config.AMBIENCE_DIR, config.DEMO_DIR):
        p.mkdir(parents=True, exist_ok=True)
    init_db(config.DB_PATH)
    from backend.main import app

    return TestClient(app)


def test_pdf_extraction_and_chapter_detection(sample_pdf: Path):
    doc = extract_pdf(sample_pdf)
    assert doc.title == "The Lighthouse Secret"
    assert doc.author == "VoxTale Demo Press"
    assert doc.page_count >= 1
    assert doc.word_count > 120
    assert len(doc.chapters) == 2
    assert "Storm at Blackwater Point" in doc.chapters[0].title
    assert "Coastal Beacon" in doc.chapters[1].title


def test_invalid_pdf_rejected(tmp_path: Path):
    bad = tmp_path / "corrupt.pdf"
    bad.write_bytes(b"not a real pdf document")
    with pytest.raises(ValueError):
        extract_pdf(bad)


def test_emotion_detection_categories():
    anger = detect_emotion('"You betrayed me! I am furious and I hate your lies!"')
    assert anger["emotion"] == "anger"
    assert anger["intensity"] >= 0.45

    scared = detect_emotion("She trembled in the darkness, terrified by the footsteps echoing behind her...")
    assert scared["emotion"] == "scared"

    happy = detect_emotion("She smiled warmly and laughed with pure joy in the peaceful sunlight.")
    assert happy["emotion"] == "happy"

    neutral = detect_emotion("The table stood beside the wooden chair in the hallway.")
    assert neutral["emotion"] == "neutral"


def test_context_analysis_and_character_continuity(sample_pdf: Path):
    doc = extract_pdf(sample_pdf)
    passages, registry, engines = analyze_chapter_passages(
        doc.chapters[0].text,
        atmosphere="horror",
        use_llm=False,
        emotion_detection=True,
    )
    assert len(passages) >= 4
    speakers = {p["speaker"] for p in passages}
    assert "narrator" in speakers
    assert len(registry) >= 1
    summary = summarize_emotions(passages)
    assert "dominant" in summary and len(summary["timeline"]) == len(passages)
    assert engines["emotion_engine"] in ("rule_based_fallback",) or engines["emotion_engine"].startswith("distilroberta")


def test_all_six_content_formats(sample_pdf: Path):
    doc = extract_pdf(sample_pdf)
    ch = doc.chapters[1]
    raw_words = len(ch.text.split())

    complete, eng = transform_chapter_text(ch.text, ch.title, content_format="complete", detail_level="balanced", use_llm=False)
    assert complete.strip() == ch.text.strip(), "Complete Edition must preserve original text verbatim"
    assert eng == "original_preserved"

    concise, _ = transform_chapter_text(ch.text, ch.title, content_format="concise", detail_level="balanced", use_llm=False)
    assert 0 < len(concise.split()) <= raw_words

    summary, _ = transform_chapter_text(ch.text, ch.title, content_format="summary", detail_level="short", use_llm=False)
    assert "Summary of" in summary
    assert len(summary.split()) < raw_words

    simplified, _ = transform_chapter_text(ch.text, ch.title, content_format="simplified", detail_level="balanced", use_llm=False)
    assert "In simple terms" in simplified
    assert "use" in simplified.lower()  # replaced 'utilize'

    study, _ = transform_chapter_text(ch.text, ch.title, content_format="study", detail_level="balanced", use_llm=False)
    assert "Study Guide" in study
    assert "Section Recap" in study

    revision, _ = transform_chapter_text(ch.text, ch.title, content_format="revision", detail_level="short", use_llm=False)
    assert "Rapid Revision" in revision
    assert "Key point 1" in revision


def test_narration_adapter_scene_aware():
    tense_passage = {"emotion": "scared", "intensity": 0.9, "delivery": "suspenseful", "speed": "slow", "pause_before": 0.3, "is_dialogue": True, "emphasis": ["silent"]}
    calm_passage = {"emotion": "neutral", "intensity": 0.3, "delivery": "conversational", "speed": "normal", "pause_before": 0.2, "is_dialogue": False, "emphasis": []}

    horror_cfg = {**config.DEFAULT_GENERATION_CONFIG, "narration_atmosphere": "horror", "background_ambience": True}
    edu_cfg = {**config.DEFAULT_GENERATION_CONFIG, "narration_atmosphere": "educational", "background_ambience": False}

    h_tense = build_synthesis_params(tense_passage, horror_cfg)
    h_calm = build_synthesis_params(calm_passage, horror_cfg)
    edu_tense = build_synthesis_params(tense_passage, edu_cfg)

    assert h_tense.ambience_type == "horror"
    assert h_tense.ambience_gain > h_calm.ambience_gain, "Horror should boost suspense only on tense scenes"
    assert edu_tense.ambience_type == "none"
    assert edu_tense.rate_multiplier > h_tense.rate_multiplier, "Educational should stay clearer/steadier than tense horror"


def test_procedural_ambience_generation(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "AMBIENCE_DIR", tmp_path / "amb")
    for kind in ("horror", "fantasy", "calm", "cinematic"):
        p = ensure_ambience_bed(kind, duration_sec=2.0)
        assert p is not None and p.exists()
        with wave.open(str(p), "rb") as wf:
            assert wf.getnchannels() == 1
            assert wf.getnframes() > 1000


def test_api_upload_crud_bookmarks_profiles_and_persistence(isolated_app: TestClient, sample_pdf: Path):
    # Health & capabilities
    assert isolated_app.get("/api/health").status_code == 200
    caps = isolated_app.get("/api/system/capabilities").json()
    assert len(caps["content_formats"]) == 6
    assert len(caps["narration_atmospheres"]) == 9

    # Reject non-PDF
    bad_up = isolated_app.post("/api/books/upload", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert bad_up.status_code == 400

    # Reject fake PDF header
    fake_pdf = isolated_app.post("/api/books/upload", files={"file": ("fake.pdf", b"notpdf", "application/pdf")})
    assert fake_pdf.status_code == 400

    # Upload real PDF
    res = isolated_app.post(
        "/api/books/upload",
        files={"file": ("the_lighthouse_secret.pdf", sample_pdf.read_bytes(), "application/pdf")},
    )
    assert res.status_code == 200
    book = res.json()["book"]
    bid = book["id"]
    ch_id = book["chapters"][0]["id"]
    assert book["title"] == "The Lighthouse Secret"
    assert book["chapter_count"] == 2

    # Rename
    patched = isolated_app.patch(f"/api/books/{bid}", json={"title": "Lighthouse Mystery"}).json()
    assert patched["title"] == "Lighthouse Mystery"

    # Search
    listed = isolated_app.get("/api/books?search=Lighthouse").json()["books"]
    assert len(listed) == 1

    # Bookmarks
    bm = isolated_app.post(
        f"/api/books/{bid}/bookmarks",
        json={"chapter_id": ch_id, "position_seconds": 12.5, "label": "Lantern scene"},
    ).json()
    assert bm["label"] == "Lantern scene"
    assert len(isolated_app.get(f"/api/books/{bid}/bookmarks").json()["bookmarks"]) == 1
    isolated_app.delete(f"/api/books/{bid}/bookmarks/{bm['id']}")

    # History
    isolated_app.post(
        "/api/history",
        json={"book_id": bid, "chapter_id": ch_id, "position_seconds": 25.0, "duration_seconds": 120.0},
    )
    assert len(isolated_app.get("/api/history").json()["history"]) == 1

    # Narrator Profile
    prof = isolated_app.post(
        "/api/profiles",
        json={
            "name": "Late Night Mystery",
            "description": "Slow suspenseful reading",
            "config": {**config.DEFAULT_GENERATION_CONFIG, "narration_atmosphere": "horror", "speaking_speed": 0.9},
        },
    ).json()
    assert prof["name"] == "Late Night Mystery"
    assert len(isolated_app.get("/api/profiles").json()["profiles"]) == 1

    # Persistence check: re-query stats directly on fresh client instance
    from backend.main import app
    client2 = TestClient(app)
    stats = client2.get("/api/stats").json()
    assert stats["total_books"] == 1

    # Delete
    assert client2.delete(f"/api/books/{bid}").status_code == 200
    assert client2.get(f"/api/books/{bid}").status_code == 404


def test_distinct_neural_voices_and_gender_casting():
    v_cin, _ = pick_voice_for_speaker("narrator", "", {}, [], atmosphere="cinematic")
    v_hor, _ = pick_voice_for_speaker("narrator", "", {}, [], atmosphere="horror")
    v_fan, _ = pick_voice_for_speaker("narrator", "", {}, [], atmosphere="fantasy")
    v_calm, _ = pick_voice_for_speaker("narrator", "", {}, [], atmosphere="calm")
    v_edu, _ = pick_voice_for_speaker("narrator", "", {}, [], atmosphere="educational")
    v_conv, _ = pick_voice_for_speaker("narrator", "", {}, [], atmosphere="conversational")

    assert len({v_cin, v_hor, v_fan, v_calm, v_edu, v_conv}) >= 5, "Themes must use distinct neural voices"

    elena_v, _ = pick_voice_for_speaker("character_elena", "", {}, [], atmosphere="cinematic")
    marcus_v, _ = pick_voice_for_speaker("character_marcus", "", {}, [], atmosphere="cinematic")
    assert elena_v != marcus_v
    assert elena_v != v_cin

    # Ensure speed never drags below 0.84 even on suspenseful horror
    h_params = build_synthesis_params(
        {"emotion": "scared", "intensity": 0.9, "delivery": "whispered", "speed": "slow", "pause_before": 0.3, "is_dialogue": True, "emphasis": []},
        {**config.DEFAULT_GENERATION_CONFIG, "narration_atmosphere": "horror", "speaking_speed": 1.0},
    )
    assert h_params.rate_multiplier >= 0.84
    assert h_params.edge_rate_str.endswith("%")
    assert h_params.edge_pitch_str.endswith("Hz")


def test_large_book_no_truncation_and_target_duration(tmp_path: Path):
    import fitz
    # Simulate a huge multi-page book (>40 pages of repeated + unique end marker)
    pdf_path = tmp_path / "big_book.pdf"
    doc = fitz.open()
    for p_num in range(1, 35):
        page = doc.new_page()
        body = (
            f"Chapter {p_num}: Section {p_num}\n\n"
            + ("This chapter explains important scientific principles in detail. " * 22)
        )
        if p_num == 34:
            body += " FINAL_PAGE_SENTINEL_440_OK."
        page.insert_textbox(fitz.Rect(50, 50, 540, 790), body, fontsize=11)
    doc.save(str(pdf_path))
    doc.close()

    extracted = extract_pdf(pdf_path)
    assert extracted.page_count == 34
    assert "FINAL_PAGE_SENTINEL_440_OK" in extracted.chapters[-1].text, "Must never drop the final page"

    # Verify target_duration ratio scaling works smoothly with zero truncation
    from backend.services.pipeline import _compute_ratio_override
    ratio = _compute_ratio_override(extracted.word_count, "summary", {"target_duration_minutes": 10, "speaking_speed": 1.05})
    assert ratio is not None and 0.06 <= ratio <= 1.0
    # Complete edition must NEVER apply compression ratio
    assert _compute_ratio_override(extracted.word_count, "complete", {"target_duration_minutes": 10}) is None

    # Verify long text (>12,000 chars) is never truncated by transform_chapter_text
    long_text = ("This sentence conveys core scientific meaning across pages. " * 320) + " TAIL_MARKER_END."
    assert len(long_text) > 18000
    out_full, _ = transform_chapter_text(long_text, "Long Ch", content_format="complete", use_llm=False)
    assert "TAIL_MARKER_END" in out_full
    out_concise, _ = transform_chapter_text(long_text, "Long Ch", content_format="concise", ratio_override=0.3, use_llm=False)
    assert len(out_concise) < len(long_text)


def test_real_sapi_synthesis_if_available(tmp_path: Path):
    if os.name != "nt":
        pytest.skip("Windows SAPI check only runs on Windows")
    out_wav = tmp_path / "test_speech.wav"
    params = build_synthesis_params(
        {"emotion": "scared", "intensity": 0.8, "delivery": "suspenseful", "speed": "slow", "pause_before": 0.2, "is_dialogue": False, "emphasis": ["silent"]},
        {**config.DEFAULT_GENERATION_CONFIG, "narration_atmosphere": "horror", "background_ambience": True},
    )
    ok, eng, dur = synthesize_passage("The old staircase creaked once, then fell completely silent.", out_wav, "", params)
    if not ok:
        pytest.skip("Windows SAPI unavailable inside restricted sandbox session")
    assert dur > 1.0
    ch_out = tmp_path / "chapter_mix.wav"
    mixed_dur, ts = assemble_chapter_audio([{"passage_id": "p1", "audio_path": str(out_wav), "params": params}], ch_out)
    assert ch_out.exists() and mixed_dur >= dur
    assert len(ts) == 1
