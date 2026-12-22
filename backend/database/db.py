"""SQLite database connection and schema initialization for VoxTale."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from backend import config

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT DEFAULT '',
    filename TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    page_count INTEGER DEFAULT 0,
    word_count INTEGER DEFAULT 0,
    cover_bg TEXT DEFAULT '#163026',
    cover_fg TEXT DEFAULT '#E9F0EC',
    status TEXT NOT NULL DEFAULT 'uploaded',
    content_format TEXT DEFAULT 'complete',
    detail_level TEXT DEFAULT 'balanced',
    narration_atmosphere TEXT DEFAULT 'original',
    config_json TEXT DEFAULT '{}',
    metadata_json TEXT DEFAULT '{}',
    engine_summary_json TEXT DEFAULT '{}',
    total_duration REAL DEFAULT 0.0,
    audio_path TEXT DEFAULT '',
    ocr_used INTEGER DEFAULT 0,
    error_message TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    chapter_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    raw_text TEXT NOT NULL,
    transformed_text TEXT DEFAULT '',
    word_count INTEGER DEFAULT 0,
    estimated_duration REAL DEFAULT 0.0,
    audio_path TEXT DEFAULT '',
    audio_duration REAL DEFAULT 0.0,
    status TEXT NOT NULL DEFAULT 'pending',
    emotion_summary_json TEXT DEFAULT '{}',
    transform_engine TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS passages (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL,
    book_id TEXT NOT NULL,
    passage_index INTEGER NOT NULL,
    speaker TEXT NOT NULL DEFAULT 'narrator',
    is_dialogue INTEGER DEFAULT 0,
    text TEXT NOT NULL,
    transformed_text TEXT DEFAULT '',
    emotion TEXT NOT NULL DEFAULT 'neutral',
    intensity REAL DEFAULT 0.5,
    delivery TEXT DEFAULT 'conversational',
    speed TEXT DEFAULT 'normal',
    pitch_shift INTEGER DEFAULT 0,
    pause_before REAL DEFAULT 0.25,
    emphasis_json TEXT DEFAULT '[]',
    context_note TEXT DEFAULT '',
    emotion_engine TEXT DEFAULT '',
    audio_path TEXT DEFAULT '',
    start_time REAL DEFAULT 0.0,
    end_time REAL DEFAULT 0.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS characters (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    character_key TEXT NOT NULL,
    display_name TEXT NOT NULL,
    voice_id TEXT DEFAULT '',
    pitch_offset INTEGER DEFAULT 0,
    description TEXT DEFAULT '',
    appearance_count INTEGER DEFAULT 0,
    UNIQUE(book_id, character_key),
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    chapter_id TEXT NOT NULL,
    position_seconds REAL NOT NULL,
    label TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
    FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS listening_history (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    chapter_id TEXT NOT NULL,
    position_seconds REAL NOT NULL DEFAULT 0.0,
    duration_seconds REAL NOT NULL DEFAULT 0.0,
    completed INTEGER DEFAULT 0,
    played_at TEXT NOT NULL,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE,
    FOREIGN KEY (chapter_id) REFERENCES chapters(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS narrator_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    config_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    job_type TEXT NOT NULL DEFAULT 'generate_book',
    target_id TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'queued',
    stage TEXT NOT NULL DEFAULT 'queued',
    stage_index INTEGER DEFAULT 0,
    total_stages INTEGER DEFAULT 7,
    message TEXT DEFAULT '',
    error TEXT DEFAULT '',
    cancel_requested INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chapters_book ON chapters(book_id, chapter_index);
CREATE INDEX IF NOT EXISTS idx_passages_chapter ON passages(chapter_id, passage_index);
CREATE INDEX IF NOT EXISTS idx_passages_book ON passages(book_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_book ON bookmarks(book_id);
CREATE INDEX IF NOT EXISTS idx_history_book ON listening_history(book_id, played_at);
CREATE INDEX IF NOT EXISTS idx_jobs_book ON jobs(book_id, created_at);
"""


def get_db_path() -> Path:
    return Path(config.DB_PATH)


def init_db(db_path: Path | None = None) -> None:
    path = db_path or get_db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30.0)
    try:
        conn.executescript(SCHEMA_SQL)
        conn.commit()
    finally:
        conn.close()


@contextmanager
def get_conn(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    path = db_path or get_db_path()
    conn = sqlite3.connect(str(path), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
