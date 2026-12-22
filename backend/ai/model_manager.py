"""Hardware-aware local AI model manager & capability detection.

Exposes free neural voices (edge-tts) first for human, theme-distinct narration
with zero GPU VRAM cost, while keeping OpenVoice V2, Piper TTS, and Windows SAPI
available as offline/local fallbacks.
"""

from __future__ import annotations

import gc
import importlib.util
import platform
import shutil
import subprocess
import threading
from pathlib import Path
from typing import Any

import httpx

from backend import config
from backend.pdf.extractor import is_ocr_available


class LocalModelManager:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._emotion_pipeline: Any = None
        self._emotion_model_name: str = ""
        self._cached_sapi_voices: list[dict[str, str]] | None = None

    def release_heavy_models(self) -> None:
        with self._lock:
            if self._emotion_pipeline is not None:
                self._emotion_pipeline = None
                self._emotion_model_name = ""
                gc.collect()
                try:
                    import torch

                    if torch.cuda.is_available():
                        torch.cuda.empty_cache()
                except Exception:
                    pass

    def get_emotion_pipeline(self, model_name: str | None = None) -> Any:
        target = model_name or config.DEFAULT_EMOTION_MODEL
        with self._lock:
            if self._emotion_pipeline is not None and self._emotion_model_name == target:
                return self._emotion_pipeline
            if importlib.util.find_spec("transformers") is None:
                return None
            try:
                from transformers import pipeline

                device = -1
                try:
                    import torch

                    if torch.cuda.is_available():
                        free_mem, _ = torch.cuda.mem_get_info()
                        if free_mem > 700 * 1024 * 1024:
                            device = 0
                except Exception:
                    device = -1
                self._emotion_pipeline = pipeline(
                    "text-classification",
                    model=target,
                    top_k=None,
                    truncation=True,
                    device=device,
                )
                self._emotion_model_name = target
                return self._emotion_pipeline
            except Exception:
                return None

    def probe_ollama(self, base_url: str | None = None) -> dict[str, Any]:
        url = (base_url or config.OLLAMA_BASE_URL).rstrip("/")
        info: dict[str, Any] = {
            "available": False,
            "base_url": url,
            "installed_models": [],
            "binary_found": shutil.which("ollama") is not None
            or Path(r"C:\Users\rishi\AppData\Local\Programs\Ollama\ollama.exe").exists(),
            "recommended_model": config.DEFAULT_LLM_MODEL,
        }
        try:
            with httpx.Client(timeout=2.0) as client:
                resp = client.get(f"{url}/api/tags")
                if resp.status_code == 200:
                    data = resp.json()
                    models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
                    info["available"] = True
                    info["installed_models"] = models
        except Exception:
            pass
        if not info["installed_models"]:
            manifest_root = Path.home() / ".ollama" / "models" / "manifests" / "registry.ollama.ai" / "library"
            disk_models: list[str] = []
            if manifest_root.exists():
                for model_dir in manifest_root.iterdir():
                    if model_dir.is_dir():
                        for tag_file in model_dir.iterdir():
                            if tag_file.is_file():
                                disk_models.append(f"{model_dir.name}:{tag_file.name}")
            info["cached_on_disk"] = sorted(disk_models)
        return info

    def select_ollama_model(self, preferred: str | None = None) -> str | None:
        ollama = self.probe_ollama()
        if not ollama["available"]:
            return None
        installed: list[str] = ollama["installed_models"]
        if not installed:
            return None
        want = preferred or config.DEFAULT_LLM_MODEL
        if want in installed:
            return want
        for m in installed:
            if m.startswith(want.split(":")[0]):
                return m
        for candidate in ("qwen3:1.7b", "qwen2.5:1.5b", "llama3.2:1b", "gemma3:1b", "llama3.2", "mistral"):
            for m in installed:
                if m.startswith(candidate):
                    return m
        return installed[0]

    def probe_edge_tts(self) -> bool:
        return importlib.util.find_spec("edge_tts") is not None

    def list_sapi_voices(self, force_refresh: bool = False) -> list[dict[str, str]]:
        """Returns all available voices (free neural edge-tts voices first, then Windows SAPI)."""
        if self._cached_sapi_voices is not None and not force_refresh:
            return self._cached_sapi_voices

        voices: list[dict[str, str]] = []
        if self.probe_edge_tts():
            voices.extend([dict(v) for v in config.NEURAL_VOICES])

        if platform.system() == "Windows":
            cmd = (
                "Add-Type -AssemblyName System.Speech; "
                "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                "$s.GetInstalledVoices() | ForEach-Object { "
                "$v = $_.VoiceInfo; "
                "Write-Output ($v.Name + '|' + $v.Culture.Name + '|' + $v.Gender + '|' + $v.Age) }"
            )
            try:
                proc = subprocess.run(
                    ["powershell", "-NoProfile", "-Command", cmd],
                    capture_output=True,
                    text=True,
                    timeout=8,
                )
                if proc.returncode == 0:
                    for line in proc.stdout.splitlines():
                        parts = [p.strip() for p in line.split("|")]
                        if len(parts) >= 3 and parts[0]:
                            lang_label = "English" if parts[1].startswith("en") else parts[1]
                            voices.append(
                                {
                                    "id": parts[0],
                                    "name": parts[0].replace("Microsoft ", "").replace(" Desktop", "") + " (Offline SAPI)",
                                    "culture": parts[1],
                                    "language": lang_label,
                                    "gender": parts[2],
                                    "age": parts[3] if len(parts) > 3 else "Adult",
                                    "engine": "sapi",
                                }
                            )
            except Exception:
                pass
        self._cached_sapi_voices = voices
        return voices

    def probe_piper(self) -> dict[str, Any]:
        binary = shutil.which(config.PIPER_BIN)
        model_exists = bool(config.PIPER_MODEL_PATH and Path(config.PIPER_MODEL_PATH).exists())
        return {
            "available": bool(binary and model_exists),
            "binary_found": bool(binary),
            "model_configured": model_exists,
            "model_path": config.PIPER_MODEL_PATH,
        }

    def probe_openvoice(self) -> dict[str, Any]:
        has_endpoint = bool(config.OPENVOICE_ENDPOINT)
        reachable = False
        if has_endpoint:
            try:
                with httpx.Client(timeout=1.5) as client:
                    r = client.get(config.OPENVOICE_ENDPOINT.rstrip("/") + "/health")
                    reachable = r.status_code == 200
            except Exception:
                reachable = False
        return {
            "available": reachable,
            "endpoint_configured": has_endpoint,
            "endpoint": config.OPENVOICE_ENDPOINT,
        }

    def probe_gpu(self) -> dict[str, Any]:
        gpu = {"name": "CPU only", "vram_total_mb": 0, "vram_free_mb": 0, "cuda_available": False}
        if shutil.which("nvidia-smi"):
            try:
                proc = subprocess.run(
                    [
                        "nvidia-smi",
                        "--query-gpu=name,memory.total,memory.free",
                        "--format=csv,noheader,nounits",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=4,
                )
                if proc.returncode == 0 and proc.stdout.strip():
                    parts = [p.strip() for p in proc.stdout.splitlines()[0].split(",")]
                    gpu["name"] = parts[0]
                    gpu["vram_total_mb"] = int(float(parts[1])) if len(parts) > 1 else 0
                    gpu["vram_free_mb"] = int(float(parts[2])) if len(parts) > 2 else 0
                    gpu["cuda_available"] = True
            except Exception:
                pass
        return gpu

    def get_capabilities(self) -> dict[str, Any]:
        ollama = self.probe_ollama()
        piper = self.probe_piper()
        openvoice = self.probe_openvoice()
        edge_ok = self.probe_edge_tts()
        all_voices = self.list_sapi_voices()
        sapi_ok = any(v.get("engine") == "sapi" for v in all_voices)
        transformers_installed = importlib.util.find_spec("transformers") is not None
        ffmpeg_found = shutil.which("ffmpeg") is not None
        if not ffmpeg_found:
            try:
                import imageio_ffmpeg

                ffmpeg_found = bool(imageio_ffmpeg.get_ffmpeg_exe())
            except Exception:
                pass
        ocr_ok = is_ocr_available()

        active_tts = "none"
        if openvoice["available"]:
            active_tts = "openvoice"
        elif piper["available"]:
            active_tts = "piper"
        elif edge_ok:
            active_tts = "edge"
        elif sapi_ok:
            active_tts = "sapi"

        languages = sorted({v["language"] for v in all_voices}) or ["English"]
        return {
            "hardware": self.probe_gpu(),
            "single_model_mode": config.SINGLE_MODEL_MODE,
            "ollama": ollama,
            "active_llm_model": self.select_ollama_model(),
            "emotion_model": {
                "configured": config.DEFAULT_EMOTION_MODEL,
                "transformers_installed": transformers_installed,
                "active_engine": "distilroberta" if transformers_installed else "rule_based_fallback",
            },
            "tts": {
                "active_engine": active_tts,
                "configured_engine": config.DEFAULT_TTS_ENGINE,
                "edge_available": edge_ok,
                "sapi_available": sapi_ok,
                "piper": piper,
                "openvoice": openvoice,
                "voices": all_voices,
                "supported_languages": languages,
                "supports_ssml_prosody": active_tts in ("edge", "sapi"),
                "supports_emotion_control": active_tts in ("edge", "sapi", "openvoice"),
                "supports_ambience_mixing": True,
            },
            "ocr": {"tesseract_available": ocr_ok},
            "audio_tools": {"ffmpeg_available": ffmpeg_found, "output_format": "wav"},
        }


model_manager = LocalModelManager()
