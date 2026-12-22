"""REST API routes for VoxTale."""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from backend import config
from backend.ai.content_transformer import estimate_duration_seconds
from backend.ai.model_manager import model_manager
from backend.database.db import get_conn
from backend.database.repository import (
    get_book,
    get_settings,
    get_stats,
    list_books,
    new_id,
    row_to_chapter,
    row_to_passage,
    set_settings,
    utc_now,
)
from backend.models.schemas import (
    BookmarkCreateRequest,
    BookUpdateRequest,
    CharacterUpdateRequest,
    GenerationConfig,
    HistoryRecordRequest,
    PassageUpdateRequest,
    ProfileCreateRequest,
    SettingsUpdateRequest,
)
from backend.pdf.extractor import extract_pdf, render_pdf_first_page_png
from backend.services.demo_service import get_demo_metadata, get_or_generate_demo_wav
from backend.services.pipeline import (
    generate_preview_clip,
    regenerate_single_chapter,
    request_cancel,
    start_book_generation,
)

router = APIRouter(prefix="/api")


def _safe_filename(name: str) -> str:
    base = Path(name or "document.pdf").name
    clean = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    if not clean.lower().endswith(".pdf"):
        clean = f"{clean or 'document'}.pdf"
    return clean[:120]


@router.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "service": "VoxTale API"}


@router.get("/system/capabilities")
def system_capabilities() -> dict[str, Any]:
    caps = model_manager.get_capabilities()
    caps["content_formats"] = list(config.CONTENT_FORMATS.values())
    caps["detail_levels"] = list(config.DETAIL_LEVELS.values())
    caps["narration_atmospheres"] = list(config.NARRATION_ATMOSPHERES.values())
    caps["max_upload_mb"] = config.MAX_UPLOAD_MB
    return caps


@router.get("/stats")
def dashboard_stats() -> dict[str, Any]:
    return get_stats()


# ---------- Landing Page Real Demo ----------

@router.get("/demo/samples")
def demo_samples() -> dict[str, Any]:
    return get_demo_metadata()


@router.get("/demo/audio/{style_id}")
def demo_audio(style_id: str):
    wav = get_or_generate_demo_wav(style_id)
    if not wav or not wav.exists():
        raise HTTPException(
            status_code=503,
            detail="Demo audio could not be generated because no local TTS engine is available.",
        )
    return FileResponse(str(wav), media_type="audio/wav", filename=f"voxtale_demo_{style_id}.wav")


# ---------- Books & Upload ----------

@router.get("/books")
def api_list_books(
    search: str = Query(default=""),
    status: str = Query(default="all"),
    content_format: str = Query(default="all"),
    atmosphere: str = Query(default="all"),
) -> dict[str, Any]:
    return {"books": list_books(search=search, status=status, content_format=content_format, atmosphere=atmosphere)}


@router.post("/books/upload")
async def upload_pdf(file: UploadFile = File(...)) -> dict[str, Any]:
    filename = _safe_filename(file.filename or "document.pdf")
    if Path(filename).suffix.lower() not in config.ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Only PDF files (.pdf) are supported.")

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if len(data) > config.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds the maximum allowed size of {config.MAX_UPLOAD_MB} MB.",
        )
    if not data.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Invalid PDF file header. Please upload a valid PDF document.")

    book_id = new_id("bk")
    book_upload_dir = config.UPLOADS_DIR / book_id
    book_upload_dir.mkdir(parents=True, exist_ok=True)
    saved_path = book_upload_dir / filename
    saved_path.write_bytes(data)

    try:
        extracted = extract_pdf(saved_path, fallback_title=Path(filename).stem.replace("_", " ").title())
    except ValueError as exc:
        shutil.rmtree(book_upload_dir, ignore_errors=True)
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        shutil.rmtree(book_upload_dir, ignore_errors=True)
        raise HTTPException(status_code=500, detail=f"PDF extraction failed: {exc}") from exc

    # Render optional first-page thumbnail
    thumb_path = book_upload_dir / "cover_thumb.png"
    render_pdf_first_page_png(saved_path, thumb_path, width=380)

    palette_idx = sum(ord(c) for c in book_id) % len(config.COVER_PALETTES)
    cover_bg, cover_fg = config.COVER_PALETTES[palette_idx]
    now = utc_now()

    with get_conn() as conn:
        conn.execute(
            "INSERT INTO books (id, title, author, filename, file_path, file_size, page_count, word_count, "
            "cover_bg, cover_fg, status, config_json, metadata_json, ocr_used, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploaded', ?, ?, ?, ?, ?)",
            (
                book_id,
                extracted.title,
                extracted.author,
                filename,
                str(saved_path),
                len(data),
                extracted.page_count,
                extracted.word_count,
                cover_bg,
                cover_fg,
                json.dumps(config.DEFAULT_GENERATION_CONFIG),
                json.dumps(extracted.metadata),
                1 if extracted.ocr_used else 0,
                now,
                now,
            ),
        )
        for ch in extracted.chapters:
            est = estimate_duration_seconds(ch.word_count, "complete", "balanced", 1.0)
            conn.execute(
                "INSERT INTO chapters (id, book_id, chapter_index, title, raw_text, transformed_text, word_count, "
                "estimated_duration, status, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
                (
                    new_id("ch"),
                    book_id,
                    ch.index,
                    ch.title,
                    ch.text,
                    ch.text,
                    ch.word_count,
                    est,
                    now,
                    now,
                ),
            )

    book = get_book(book_id)
    return {
        "book": book,
        "warnings": extracted.warnings,
        "ocr_used": extracted.ocr_used,
        "ocr_available": extracted.ocr_available,
        "preview_excerpt": extracted.full_text[:1200],
    }


@router.get("/books/{book_id}")
def api_get_book(book_id: str) -> dict[str, Any]:
    book = get_book(book_id)
    if not book:
        raise HTTPException(status_code=404, detail="Audiobook not found.")
    return book


@router.patch("/books/{book_id}")
def api_update_book(book_id: str, payload: BookUpdateRequest) -> dict[str, Any]:
    existing = get_book(book_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Audiobook not found.")
    title = payload.title.strip() if payload.title is not None else existing["title"]
    author = payload.author.strip() if payload.author is not None else existing["author"]
    with get_conn() as conn:
        conn.execute(
            "UPDATE books SET title = ?, author = ?, updated_at = ? WHERE id = ?",
            (title, author, utc_now(), book_id),
        )
    return get_book(book_id)  # type: ignore[return-value]


@router.delete("/books/{book_id}")
def api_delete_book(book_id: str) -> dict[str, Any]:
    existing = get_book(book_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Audiobook not found.")
    request_cancel(book_id)
    with get_conn() as conn:
        conn.execute("DELETE FROM books WHERE id = ?", (book_id,))
    shutil.rmtree(config.UPLOADS_DIR / book_id, ignore_errors=True)
    shutil.rmtree(config.AUDIO_DIR / book_id, ignore_errors=True)
    return {"deleted": True, "id": book_id}


@router.get("/books/{book_id}/cover")
def api_book_cover(book_id: str):
    thumb = config.UPLOADS_DIR / book_id / "cover_thumb.png"
    if not thumb.exists():
        raise HTTPException(status_code=404, detail="Cover preview not found.")
    return FileResponse(str(thumb), media_type="image/png")


@router.get("/books/{book_id}/pdf")
def api_book_pdf(book_id: str):
    book = get_book(book_id)
    if not book:
        raise HTTPException(status_code=404, detail="Book not found.")
    p = Path(book["file_path"])
    if not p.exists():
        raise HTTPException(status_code=404, detail="PDF file missing on disk.")
    return FileResponse(str(p), media_type="application/pdf", filename=book["filename"])


# ---------- Generation, Preview & Cancellation ----------

@router.post("/books/{book_id}/preview-audio")
def api_preview_audio(book_id: str, payload: GenerationConfig) -> dict[str, Any]:
    try:
        return generate_preview_clip(book_id, payload.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/books/{book_id}/preview-audio-file")
def api_preview_audio_file(book_id: str):
    p = config.AUDIO_DIR / book_id / "previews" / "latest_preview.wav"
    if not p.exists():
        raise HTTPException(status_code=404, detail="Preview audio not generated yet.")
    return FileResponse(str(p), media_type="audio/wav", filename="voxtale_preview.wav")


@router.post("/books/{book_id}/generate")
def api_generate_book(book_id: str, payload: GenerationConfig) -> dict[str, Any]:
    book = get_book(book_id)
    if not book:
        raise HTTPException(status_code=404, detail="Audiobook not found.")
    try:
        job_id = start_book_generation(book_id, payload.model_dump())
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"job_id": job_id, "book_id": book_id, "status": "queued"}


@router.post("/books/{book_id}/cancel")
def api_cancel_book(book_id: str) -> dict[str, Any]:
    cancelled = request_cancel(book_id)
    return {"cancelled": cancelled, "book_id": book_id}


@router.get("/books/{book_id}/jobs/latest")
def api_latest_job(book_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM jobs WHERE book_id = ? ORDER BY created_at DESC LIMIT 1",
            (book_id,),
        ).fetchone()
    if not row:
        return {"job": None}
    return {"job": dict(row)}


# ---------- Chapters, Passages & Audio Streaming ----------

@router.get("/books/{book_id}/chapters/{chapter_id}/passages")
def api_chapter_passages(book_id: str, chapter_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        ch = conn.execute(
            "SELECT * FROM chapters WHERE id = ? AND book_id = ?", (chapter_id, book_id)
        ).fetchone()
        if not ch:
            raise HTTPException(status_code=404, detail="Chapter not found.")
        rows = conn.execute(
            "SELECT * FROM passages WHERE chapter_id = ? ORDER BY passage_index ASC", (chapter_id,)
        ).fetchall()
    return {"chapter": row_to_chapter(ch), "passages": [row_to_passage(r) for r in rows]}


@router.post("/books/{book_id}/chapters/{chapter_id}/regenerate")
def api_regen_chapter(book_id: str, chapter_id: str) -> dict[str, Any]:
    try:
        return regenerate_single_chapter(book_id, chapter_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.patch("/books/{book_id}/passages/{passage_id}")
def api_update_passage(book_id: str, passage_id: str, payload: PassageUpdateRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM passages WHERE id = ? AND book_id = ?", (passage_id, book_id)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Passage not found.")
        current = row_to_passage(row)
        updates = payload.model_dump(exclude_unset=True)
        speaker = updates.get("speaker", current["speaker"])
        text = updates.get("text", current["text"])
        ttext = updates.get("transformed_text", current["transformed_text"] or text)
        emotion = updates.get("emotion", current["emotion"])
        intensity = updates.get("intensity", current["intensity"])
        delivery = updates.get("delivery", current["delivery"])
        speed = updates.get("speed", current["speed"])
        pitch_shift = updates.get("pitch_shift", current["pitch_shift"])
        pause_before = updates.get("pause_before", current["pause_before"])
        emphasis = updates.get("emphasis", current["emphasis"])
        conn.execute(
            "UPDATE passages SET speaker = ?, text = ?, transformed_text = ?, emotion = ?, intensity = ?, "
            "delivery = ?, speed = ?, pitch_shift = ?, pause_before = ?, emphasis_json = ?, updated_at = ? WHERE id = ?",
            (speaker, text, ttext, emotion, intensity, delivery, speed, pitch_shift, pause_before, json.dumps(emphasis), utc_now(), passage_id),
        )
        updated = conn.execute("SELECT * FROM passages WHERE id = ?", (passage_id,)).fetchone()
    return row_to_passage(updated)


@router.post("/books/{book_id}/passages/{passage_id}/regenerate")
def api_regen_passage(book_id: str, passage_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT chapter_id FROM passages WHERE id = ? AND book_id = ?", (passage_id, book_id)
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Passage not found.")
    # Rebuild chapter seamlessly with exact updated timestamps
    return regenerate_single_chapter(book_id, row["chapter_id"])


@router.get("/books/{book_id}/chapters/{chapter_id}/audio")
def api_chapter_audio(book_id: str, chapter_id: str, download: bool = Query(default=False)):
    with get_conn() as conn:
        ch = conn.execute(
            "SELECT title, audio_path FROM chapters WHERE id = ? AND book_id = ?", (chapter_id, book_id)
        ).fetchone()
    if not ch or not ch["audio_path"]:
        raise HTTPException(status_code=404, detail="Chapter audio not generated yet.")
    p = Path(ch["audio_path"])
    if not p.exists():
        raise HTTPException(status_code=404, detail="Chapter audio file missing.")
    ext = p.suffix.lower() or ".wav"
    media_type = "audio/mpeg" if ext == ".mp3" else "audio/wav"
    safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", ch["title"]).strip("_") or "chapter"
    headers = {"Content-Disposition": f'attachment; filename="{safe_name}{ext}"'} if download else {}
    return FileResponse(str(p), media_type=media_type, headers=headers)


@router.get("/books/{book_id}/download")
def api_download_book(book_id: str):
    book = get_book(book_id)
    if not book:
        raise HTTPException(status_code=404, detail="Audiobook not found.")
    p = Path(book["audio_path"]) if book.get("audio_path") else None
    if not p or not p.exists():
        raise HTTPException(status_code=404, detail="Complete audiobook audio is not available yet.")
    ext = p.suffix.lower() or ".wav"
    media_type = "audio/mpeg" if ext == ".mp3" else "audio/wav"
    safe_title = re.sub(r"[^A-Za-z0-9._-]+", "_", book["title"]).strip("_") or "voxtale_audiobook"
    return FileResponse(
        str(p),
        media_type=media_type,
        filename=f"{safe_title}{ext}",
        headers={"Content-Disposition": f'attachment; filename="{safe_title}{ext}"'},
    )


# ---------- Characters ----------

@router.get("/books/{book_id}/characters")
def api_list_characters(book_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM characters WHERE book_id = ? ORDER BY appearance_count DESC", (book_id,)
        ).fetchall()
    return {"characters": [dict(r) for r in rows]}


@router.patch("/books/{book_id}/characters/{char_id}")
def api_update_character(book_id: str, char_id: str, payload: CharacterUpdateRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute(
            "SELECT * FROM characters WHERE id = ? AND book_id = ?", (char_id, book_id)
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Character not found.")
        cur = dict(row)
        updates = payload.model_dump(exclude_unset=True)
        conn.execute(
            "UPDATE characters SET display_name = ?, voice_id = ?, pitch_offset = ?, description = ? WHERE id = ?",
            (
                updates.get("display_name", cur["display_name"]),
                updates.get("voice_id", cur["voice_id"]),
                updates.get("pitch_offset", cur["pitch_offset"]),
                updates.get("description", cur["description"]),
                char_id,
            ),
        )
        updated = conn.execute("SELECT * FROM characters WHERE id = ?", (char_id,)).fetchone()
    return dict(updated)


# ---------- Bookmarks & Listening History ----------

@router.get("/books/{book_id}/bookmarks")
def api_list_bookmarks(book_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT bm.*, ch.title as chapter_title FROM bookmarks bm "
            "JOIN chapters ch ON bm.chapter_id = ch.id "
            "WHERE bm.book_id = ? ORDER BY bm.created_at DESC",
            (book_id,),
        ).fetchall()
    return {"bookmarks": [dict(r) for r in rows]}


@router.post("/books/{book_id}/bookmarks")
def api_create_bookmark(book_id: str, payload: BookmarkCreateRequest) -> dict[str, Any]:
    bm_id = new_id("bm")
    now = utc_now()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO bookmarks (id, book_id, chapter_id, position_seconds, label, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (bm_id, book_id, payload.chapter_id, payload.position_seconds, payload.label or "Saved spot", now),
        )
        row = conn.execute(
            "SELECT bm.*, ch.title as chapter_title FROM bookmarks bm "
            "JOIN chapters ch ON bm.chapter_id = ch.id WHERE bm.id = ?",
            (bm_id,),
        ).fetchone()
    return dict(row)


@router.delete("/books/{book_id}/bookmarks/{bookmark_id}")
def api_delete_bookmark(book_id: str, bookmark_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        conn.execute("DELETE FROM bookmarks WHERE id = ? AND book_id = ?", (bookmark_id, book_id))
    return {"deleted": True}


@router.get("/history")
def api_list_history() -> dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT h.*, b.title as book_title, b.author as book_author, b.cover_bg, b.cover_fg, "
            "b.total_duration, ch.title as chapter_title "
            "FROM listening_history h "
            "JOIN books b ON h.book_id = b.id "
            "JOIN chapters ch ON h.chapter_id = ch.id "
            "ORDER BY h.played_at DESC LIMIT 40"
        ).fetchall()
    return {"history": [dict(r) for r in rows]}


@router.post("/history")
def api_record_history(payload: HistoryRecordRequest) -> dict[str, Any]:
    now = utc_now()
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT id FROM listening_history WHERE book_id = ? ORDER BY played_at DESC LIMIT 1",
            (payload.book_id,),
        ).fetchone()
        if existing:
            conn.execute(
                "UPDATE listening_history SET chapter_id = ?, position_seconds = ?, duration_seconds = ?, "
                "completed = ?, played_at = ? WHERE id = ?",
                (
                    payload.chapter_id,
                    payload.position_seconds,
                    payload.duration_seconds,
                    1 if payload.completed else 0,
                    now,
                    existing["id"],
                ),
            )
            hid = existing["id"]
        else:
            hid = new_id("hist")
            conn.execute(
                "INSERT INTO listening_history (id, book_id, chapter_id, position_seconds, duration_seconds, completed, played_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    hid,
                    payload.book_id,
                    payload.chapter_id,
                    payload.position_seconds,
                    payload.duration_seconds,
                    1 if payload.completed else 0,
                    now,
                ),
            )
    return {"id": hid, "saved": True}


# ---------- Custom Narrator Profiles ----------

@router.get("/profiles")
def api_list_profiles() -> dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM narrator_profiles ORDER BY updated_at DESC").fetchall()
    out = []
    for r in rows:
        d = dict(r)
        try:
            d["config"] = json.loads(d.pop("config_json", "{}"))
        except Exception:
            d["config"] = {}
        out.append(d)
    return {"profiles": out}


@router.post("/profiles")
def api_create_profile(payload: ProfileCreateRequest) -> dict[str, Any]:
    pid = new_id("prof")
    now = utc_now()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO narrator_profiles (id, name, description, config_json, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (pid, payload.name.strip(), payload.description.strip(), json.dumps(payload.config.model_dump()), now, now),
        )
    return {"id": pid, "name": payload.name.strip(), "description": payload.description.strip(), "config": payload.config.model_dump(), "created_at": now}


@router.delete("/profiles/{profile_id}")
def api_delete_profile(profile_id: str) -> dict[str, Any]:
    with get_conn() as conn:
        conn.execute("DELETE FROM narrator_profiles WHERE id = ?", (profile_id,))
    return {"deleted": True}


# ---------- Settings ----------

@router.get("/settings")
def api_get_settings() -> dict[str, Any]:
    return {"settings": get_settings()}


@router.patch("/settings")
def api_update_settings(payload: SettingsUpdateRequest) -> dict[str, Any]:
    return {"settings": set_settings(payload.values)}
