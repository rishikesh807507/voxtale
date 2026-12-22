"""PDF extraction, OCR fallback, metadata parsing, and smart chapter detection."""

from __future__ import annotations

import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import fitz  # PyMuPDF

from backend import config


CHAPTER_PATTERNS = [
    re.compile(r"^\s*(chapter|ch\.?)\s+(\d+|[ivxlcdm]+)\b[:.\-–—\s]*(.*)$", re.IGNORECASE),
    re.compile(r"^\s*(part|book|section|module|unit|act)\s+(\d+|[ivxlcdm]+)\b[:.\-–—\s]*(.*)$", re.IGNORECASE),
    re.compile(r"^\s*(prologue|epilogue|introduction|preface|foreword|conclusion|afterword|summary|appendix)\b[:.\-–—\s]*(.*)$", re.IGNORECASE),
    re.compile(r"^\s*(\d{1,2})[.)]\s+([A-Z][A-Za-z0-9 ,:\-–—'’]{3,70})$"),
]


@dataclass
class ExtractedChapter:
    index: int
    title: str
    text: str
    page_start: int = 1
    page_end: int = 1
    word_count: int = 0


@dataclass
class ExtractedDocument:
    title: str
    author: str
    page_count: int
    full_text: str
    chapters: list[ExtractedChapter] = field(default_factory=list)
    word_count: int = 0
    ocr_used: bool = False
    ocr_available: bool = False
    warnings: list[str] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)


def _find_tesseract() -> str | None:
    if config.TESSERACT_CMD and Path(config.TESSERACT_CMD).exists():
        return config.TESSERACT_CMD
    found = shutil.which("tesseract")
    if found:
        return found
    for candidate in (
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def is_ocr_available() -> bool:
    if _find_tesseract() is None:
        return False
    try:
        import pytesseract  # noqa: F401
        from PIL import Image  # noqa: F401
        return True
    except Exception:
        return False


def _clean_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u00a0", " ").replace("\u200b", "")
    # Rejoin hyphenated line breaks
    text = re.sub(r"([A-Za-z])-\n([a-z])", r"\1\2", text)
    # Collapse excessive blank lines
    text = re.sub(r"\n{3,}", "\n\n", text)
    # Remove isolated page numbers
    lines = []
    for line in text.split("\n"):
        stripped = line.strip()
        if re.fullmatch(r"\d{1,4}", stripped):
            continue
        if re.fullmatch(r"page\s+\d+(\s+of\s+\d+)?", stripped, re.IGNORECASE):
            continue
        lines.append(line.rstrip())
    return "\n".join(lines).strip()


def _looks_like_heading(line: str, font_size: float = 0.0, median_font_size: float = 11.0) -> str | None:
    clean = line.strip()
    if not clean or len(clean) > 100 or len(clean) < 3:
        return None
    for pat in CHAPTER_PATTERNS:
        m = pat.match(clean)
        if m:
            # Exclude sentences ending with a period unless very short
            if clean.endswith(".") and len(clean.split()) > 10:
                continue
            return clean
    if (
        font_size > median_font_size * 1.32
        and len(clean.split()) <= 12
        and not clean.endswith((".", ",", ";", ":"))
        and re.search(r"[A-Za-z]", clean)
    ):
        return clean
    return None


def _ocr_page(page: fitz.Page) -> str:
    tesseract_path = _find_tesseract()
    if not tesseract_path:
        return ""
    import pytesseract
    from PIL import Image
    import io

    pytesseract.pytesseract.tesseract_cmd = tesseract_path
    pix = page.get_pixmap(dpi=200)
    img = Image.open(io.BytesIO(pix.tobytes("png")))
    return pytesseract.image_to_string(img) or ""


def split_into_chapters(page_lines: list[tuple[int, str, float]], fallback_title: str) -> list[ExtractedChapter]:
    font_sizes = [fs for _, txt, fs in page_lines if fs > 0 and len(txt.strip()) > 10]
    median_fs = sorted(font_sizes)[len(font_sizes) // 2] if font_sizes else 11.0

    sections: list[tuple[str, int, int, list[str]]] = []
    cur_title = ""
    cur_start = 1
    cur_end = 1
    cur_lines: list[str] = []

    for page_num, raw_line, fs in page_lines:
        line = raw_line.strip()
        if not line:
            if cur_lines and cur_lines[-1] != "":
                cur_lines.append("")
            continue
        heading = _looks_like_heading(line, fs, median_fs)
        if heading:
            # Avoid duplicating very tiny opening headers with no body
            body_words = len(" ".join(cur_lines).split())
            if cur_lines and body_words >= 15:
                sections.append((cur_title or fallback_title or "Chapter 1", cur_start, cur_end, cur_lines))
                cur_lines = []
                cur_title = heading
                cur_start = page_num
            elif not cur_title:
                cur_title = heading
                cur_start = page_num
            else:
                # Replace heading if no body yet
                cur_title = heading
            cur_end = page_num
            continue
        if not cur_lines and not cur_title:
            cur_start = page_num
        cur_end = page_num
        cur_lines.append(line)

    if cur_lines:
        sections.append((cur_title or "Chapter 1", cur_start, cur_end, cur_lines))

    # Merge empty/tiny trailing sections into previous
    merged: list[tuple[str, int, int, list[str]]] = []
    for title, p_start, p_end, lines in sections:
        text = _normalize_paragraphs(lines)
        if not text:
            continue
        if merged and len(text.split()) < 18:
            prev_t, prev_s, _, prev_lines = merged[-1]
            merged[-1] = (prev_t, prev_s, p_end, prev_lines + ["", title] + lines)
        else:
            merged.append((title, p_start, p_end, lines))

    if not merged:
        return []

    # Ensure NO chapter is an unmanageably huge blob (440-page PDFs stay fast & streamable)
    chapters: list[ExtractedChapter] = []
    max_words = config.MAX_WORDS_PER_CHAPTER_PART
    chap_idx = 0

    for title, p_start, p_end, lines in merged:
        full = _normalize_paragraphs(lines)
        words = full.split()
        if len(words) > max_words:
            paragraphs = [p.strip() for p in full.split("\n\n") if p.strip()]
            chunk: list[str] = []
            chunk_words = 0
            part_idx = 1
            for p in paragraphs:
                pw = len(p.split())
                if chunk and chunk_words + pw > int(max_words * 0.85):
                    ctext = "\n\n".join(chunk)
                    chapters.append(
                        ExtractedChapter(
                            index=chap_idx,
                            title=f"{title.strip()[:100]} — Part {part_idx}",
                            text=ctext,
                            page_start=p_start,
                            page_end=p_end,
                            word_count=len(ctext.split()),
                        )
                    )
                    chap_idx += 1
                    chunk = []
                    chunk_words = 0
                    part_idx += 1
                chunk.append(p)
                chunk_words += pw
            if chunk:
                ctext = "\n\n".join(chunk)
                chapters.append(
                    ExtractedChapter(
                        index=chap_idx,
                        title=f"{title.strip()[:100]} — Part {part_idx}" if part_idx > 1 else title.strip()[:120],
                        text=ctext,
                        page_start=p_start,
                        page_end=p_end,
                        word_count=len(ctext.split()),
                    )
                )
                chap_idx += 1
        else:
            chapters.append(
                ExtractedChapter(
                    index=chap_idx,
                    title=title.strip()[:120],
                    text=full,
                    page_start=p_start,
                    page_end=p_end,
                    word_count=len(words),
                )
            )
            chap_idx += 1
    return chapters


def _normalize_paragraphs(lines: list[str]) -> str:
    paragraphs: list[str] = []
    buf: list[str] = []
    for line in lines:
        s = line.strip()
        if not s:
            if buf:
                paragraphs.append(_join_wrapped_lines(buf))
                buf = []
            continue
        buf.append(s)
    if buf:
        paragraphs.append(_join_wrapped_lines(buf))
    return _clean_text("\n\n".join(paragraphs))


def _join_wrapped_lines(lines: list[str]) -> str:
    out = lines[0]
    for nxt in lines[1:]:
        if out.endswith("-"):
            out = out[:-1] + nxt
        elif out.endswith((".", "!", "?", ":", "”", '"')) and len(out) < 65:
            out = f"{out}\n{nxt}"
        else:
            out = f"{out} {nxt}"
    return out


def extract_pdf(file_path: str | Path, fallback_title: str = "") -> ExtractedDocument:
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"PDF file not found: {path}")

    try:
        doc = fitz.open(str(path))
    except Exception as exc:
        raise ValueError(f"Invalid or corrupted PDF file: {exc}") from exc

    if doc.is_encrypted:
        doc.close()
        raise ValueError("This PDF is password-protected. Please unlock it before uploading.")

    warnings: list[str] = []
    ocr_avail = is_ocr_available()
    ocr_used = False
    meta = doc.metadata or {}
    page_count = doc.page_count

    if page_count == 0:
        doc.close()
        raise ValueError("The uploaded PDF has no pages.")

    page_lines: list[tuple[int, str, float]] = []
    raw_pages: list[str] = []

    for i in range(page_count):
        page = doc[i]
        page_num = i + 1
        d = page.get_text("dict")
        lines_on_page: list[tuple[str, float]] = []
        for block in d.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                spans = line.get("spans", [])
                if not spans:
                    continue
                txt = "".join(s.get("text", "") for s in spans).strip()
                if not txt:
                    continue
                max_fs = max((float(s.get("size", 11.0)) for s in spans), default=11.0)
                lines_on_page.append((txt, max_fs))
            if lines_on_page:
                lines_on_page.append(("", 0.0))

        page_text = "\n".join(t for t, _ in lines_on_page).strip()
        if len(page_text) < 25:
            if ocr_avail:
                try:
                    ocr_text = _ocr_page(page).strip()
                    if ocr_text:
                        ocr_used = True
                        lines_on_page = [(ln.strip(), 11.0) for ln in ocr_text.splitlines()]
                        page_text = ocr_text
                except Exception as exc:
                    warnings.append(f"OCR failed on page {page_num}: {exc}")
            elif page_count <= 50:
                warnings.append(
                    f"Page {page_num} contains little or no selectable text. Install Tesseract OCR to extract scanned pages."
                )

        if page_text:
            raw_pages.append(page_text)
        for txt, fs in lines_on_page:
            page_lines.append((page_num, txt, fs))

    doc.close()

    full_text = _clean_text("\n\n".join(raw_pages))
    if not full_text:
        if not ocr_avail:
            raise ValueError(
                "No readable text was found in this PDF. It appears to be scanned/image-only and Tesseract OCR is not installed."
            )
        raise ValueError("No readable text could be extracted from this PDF, even after OCR.")

    title = (meta.get("title") or "").strip()
    if not title or title.lower() in {"untitled", "microsoft word", "document"}:
        # Try first meaningful short line
        for _, line, _ in page_lines[:15]:
            s = line.strip()
            if 4 <= len(s) <= 85 and not re.fullmatch(r"\d+", s):
                title = s
                break
    if not title:
        title = fallback_title or path.stem.replace("_", " ").replace("-", " ").title()

    author = (meta.get("author") or "").strip()
    chapters = split_into_chapters(page_lines, title)
    if not chapters:
        chapters = [
            ExtractedChapter(
                index=0,
                title=title,
                text=full_text,
                page_start=1,
                page_end=page_count,
                word_count=len(full_text.split()),
            )
        ]

    # Deduplicate warning spam
    unique_warnings = list(dict.fromkeys(warnings))[:4]
    word_count = sum(c.word_count for c in chapters) or len(full_text.split())

    return ExtractedDocument(
        title=title[:220],
        author=author[:180],
        page_count=page_count,
        full_text=full_text,
        chapters=chapters,
        word_count=word_count,
        ocr_used=ocr_used,
        ocr_available=ocr_avail,
        warnings=unique_warnings,
        metadata={
            "subject": (meta.get("subject") or "").strip(),
            "keywords": (meta.get("keywords") or "").strip(),
            "creator": (meta.get("creator") or "").strip(),
            "producer": (meta.get("producer") or "").strip(),
            "warnings": unique_warnings,
        },
    )


def render_pdf_first_page_png(file_path: str | Path, output_path: str | Path, width: int = 420) -> bool:
    try:
        doc = fitz.open(str(file_path))
        if doc.page_count == 0:
            doc.close()
            return False
        page = doc[0]
        zoom = width / max(page.rect.width, 1.0)
        mat = fitz.Matrix(zoom, zoom)
        pix = page.get_pixmap(matrix=mat, alpha=False)
        Path(output_path).parent.mkdir(parents=True, exist_ok=True)
        pix.save(str(output_path))
        doc.close()
        return True
    except Exception:
        return False
