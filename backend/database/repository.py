"""Database repository helpers for VoxTale entities."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from backend.database.db import get_conn


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id(prefix: str = "") -> str:
    token = uuid.uuid4().hex[:12]
    return f"{prefix}_{token}" if prefix else token


def _loads(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def row_to_book(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["config"] = _loads(d.pop("config_json", "{}"), {})
    d["metadata"] = _loads(d.pop("metadata_json", "{}"), {})
    d["engine_summary"] = _loads(d.pop("engine_summary_json", "{}"), {})
    d["ocr_used"] = bool(d.get("ocr_used", 0))
    return d


def row_to_chapter(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["emotion_summary"] = _loads(d.pop("emotion_summary_json", "{}"), {})
    return d


def row_to_passage(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["emphasis"] = _loads(d.pop("emphasis_json", "[]"), [])
    d["is_dialogue"] = bool(d.get("is_dialogue", 0))
    return d


def list_books(search: str = "", status: str = "", content_format: str = "", atmosphere: str = "") -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if search:
        clauses.append("(title LIKE ? OR author LIKE ? OR filename LIKE ?)")
        like = f"%{search}%"
        params.extend([like, like, like])
    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if content_format and content_format != "all":
        clauses.append("content_format = ?")
        params.append(content_format)
    if atmosphere and atmosphere != "all":
        clauses.append("narration_atmosphere = ?")
        params.append(atmosphere)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    sql = f"SELECT * FROM books {where} ORDER BY updated_at DESC"
    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
        books = []
        for r in rows:
            b = row_to_book(r)
            counts = conn.execute(
                "SELECT COUNT(*) as cnt, SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) as ready_cnt FROM chapters WHERE book_id = ?",
                (b["id"],),
            ).fetchone()
            b["chapter_count"] = int(counts["cnt"] or 0)
            b["ready_chapter_count"] = int(counts["ready_cnt"] or 0)
            hist = conn.execute(
                "SELECT chapter_id, position_seconds, duration_seconds, completed, played_at "
                "FROM listening_history WHERE book_id = ? ORDER BY played_at DESC LIMIT 1",
                (b["id"],),
            ).fetchone()
            if hist:
                b["last_played"] = dict(hist)
                b["progress_percent"] = (
                    min(100.0, round((hist["position_seconds"] / max(b["total_duration"] or hist["duration_seconds"] or 1.0, 1.0)) * 100, 1))
                    if b["total_duration"] > 0
                    else 0.0
                )
            else:
                b["last_played"] = None
                b["progress_percent"] = 0.0
            books.append(b)
        return books


def get_book(book_id: str) -> dict[str, Any] | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM books WHERE id = ?", (book_id,)).fetchone()
        if not row:
            return None
        b = row_to_book(row)
        chapters = conn.execute(
            "SELECT * FROM chapters WHERE book_id = ? ORDER BY chapter_index ASC", (book_id,)
        ).fetchall()
        b["chapters"] = [row_to_chapter(c) for c in chapters]
        b["chapter_count"] = len(b["chapters"])
        b["ready_chapter_count"] = sum(1 for c in b["chapters"] if c["status"] == "ready")
        chars = conn.execute(
            "SELECT * FROM characters WHERE book_id = ? ORDER BY appearance_count DESC", (book_id,)
        ).fetchall()
        b["characters"] = [dict(c) for c in chars]
        job = conn.execute(
            "SELECT * FROM jobs WHERE book_id = ? ORDER BY created_at DESC LIMIT 1", (book_id,)
        ).fetchone()
        b["latest_job"] = dict(job) if job else None
        return b


def get_settings() -> dict[str, Any]:
    with get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
        return {r["key"]: _loads(r["value"], r["value"]) for r in rows}


def set_settings(values: dict[str, Any]) -> dict[str, Any]:
    with get_conn() as conn:
        for k, v in values.items():
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (k, json.dumps(v)),
            )
    return get_settings()


def get_stats() -> dict[str, Any]:
    with get_conn() as conn:
        total_books = conn.execute("SELECT COUNT(*) FROM books").fetchone()[0]
        ready_books = conn.execute("SELECT COUNT(*) FROM books WHERE status = 'ready'").fetchone()[0]
        processing_books = conn.execute(
            "SELECT COUNT(*) FROM books WHERE status IN ('queued', 'processing')"
        ).fetchone()[0]
        total_duration = conn.execute("SELECT COALESCE(SUM(total_duration), 0) FROM books").fetchone()[0]
        total_chapters = conn.execute("SELECT COUNT(*) FROM chapters").fetchone()[0]
        total_words = conn.execute("SELECT COALESCE(SUM(word_count), 0) FROM books").fetchone()[0]
        active_jobs = [
            dict(r)
            for r in conn.execute(
                "SELECT j.*, b.title as book_title FROM jobs j "
                "JOIN books b ON j.book_id = b.id "
                "WHERE j.status IN ('queued', 'running') ORDER BY j.updated_at DESC"
            ).fetchall()
        ]
        recent_books = list_books()[:4]
        return {
            "total_books": int(total_books),
            "ready_books": int(ready_books),
            "processing_books": int(processing_books),
            "total_duration_seconds": float(total_duration),
            "total_chapters": int(total_chapters),
            "total_words": int(total_words),
            "active_jobs": active_jobs,
            "recent_books": recent_books,
        }
