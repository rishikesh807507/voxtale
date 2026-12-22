# VoxTale — AI-Powered Context-Aware Audiobook Generator

**[Live Demo → https://voxtale.pages.dev](https://voxtale.pages.dev)** *(Free · On-Device Client-Side AI · Unlimited Bandwidth)*  
Mirror (GitHub Pages): [https://rishikesh807507.github.io/voxtale/](https://rishikesh807507.github.io/voxtale/)

VoxTale converts PDF documents into expressive, human-like audiobooks **100% free** — understanding scene context, character identities, dialogue, emotions, pauses, and narration atmospheres.

Includes the **Narration Experience Studio**:
- **6 Content Formats**: Complete Edition, Concise Edition, Quick Summary, Simplified Edition, Study Edition, and Revision Edition (+ 5-level Detail slider).
- **9 Narration Atmospheres**: Original / Neutral, Cinematic Storytelling, Horror & Suspense, Fantasy & Adventure, Educational & Explainer, Calm & Relaxing, Documentary & Professional, Conversational, and Dramatic Dialogue.
- **Custom Combination Mode** + expandable Advanced Narration Controls + real audio previews before full generation.

## Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, Lucide React
- **Backend**: Python 3.11+, FastAPI, SQLite, PyMuPDF, optional Tesseract OCR
- **Local AI**:
  - Context & Content Transformation: Ollama (`qwen3:1.7b` recommended; auto-detects installed models such as `llama3.2:1b` / `gemma3:1b`)
  - Emotion Recognition: `j-hartmann/emotion-english-distilroberta-base` (optional via `transformers`; transparent rule-based fallback when not installed)
  - Speech Generation: OpenVoice V2 endpoint / Piper TTS / Windows local Speech (`System.Speech` multi-voice SSML with rate, pitch, volume, emphasis & pauses)
  - Sound Design: Procedural royalty-free WAV ambient beds (horror, fantasy, calm, cinematic)

Optimized for laptops with **8 GB system RAM and 4 GB VRAM GPUs** (lazy single-heavy-model loading).

## Installation

### 1. Backend
```powershell
python -m venv .venv
.\.venv\Scripts\pip install -r backend\requirements.txt
```

Optional enhanced local AI models:
```powershell
.\.venv\Scripts\pip install -r backend\requirements-ai-optional.txt
```

### 2. Frontend
```powershell
npm --prefix frontend install
npm --prefix frontend run build
```

### 3. Local AI Models (Optional)
```powershell
# Recommended LLM for context analysis & Narration Studio rewriting:
ollama pull qwen3:1.7b

# Or use already cached lightweight models (e.g. llama3.2:1b / gemma3:1b):
ollama serve
```

## Starting VoxTale

Start the FastAPI backend (serves both API and built frontend at `http://127.0.0.1:8000`):
```powershell
.\.venv\Scripts\python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

For frontend dev mode with hot reload (`http://localhost:5173`):
```powershell
npm --prefix frontend run dev
```

## Running Tests
```powershell
.\.venv\Scripts\python samples\create_sample_pdf.py
.\.venv\Scripts\python -m pytest backend\tests -v
```
