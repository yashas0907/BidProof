"""Runtime settings. Secrets are read here and are never logged or returned by the API."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(REPO_ROOT / ".env")

# Only models Google lists with a free tier. The chain is used when the primary model is overloaded.
DEFAULT_FALLBACKS = "gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite"


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, "") or default)
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    gemini_api_key: str = field(repr=False, default="")
    gemini_model: str = "gemini-3.8-flash"
    gemini_fallback_models: tuple[str, ...] = ()
    request_timeout_s: int = 45
    data_dir: Path = REPO_ROOT / "data"
    samples_dir: Path = REPO_ROOT / "samples"
    frontend_dist: Path = REPO_ROOT / "frontend" / "dist"
    max_file_mb: int = 15
    max_files: int = 20
    max_pages_per_file: int = 200
    max_agent_turns: int = 14
    live_runs_per_hour: int = 6
    live_runs_per_day: int = 40
    retention_hours: int = 24
    replay_pace_s: float = 0.3

    @property
    def has_key(self) -> bool:
        return bool(self.gemini_api_key)


@lru_cache
def get_settings() -> Settings:
    primary = (os.getenv("GEMINI_MODEL") or "gemini-3.8-flash").strip()
    fallbacks = [m.strip() for m in os.getenv("GEMINI_FALLBACK_MODELS", DEFAULT_FALLBACKS).split(",")]
    return Settings(
        gemini_api_key=(os.getenv("GEMINI_API_KEY") or "").strip(),
        gemini_model=primary,
        gemini_fallback_models=tuple(m for m in fallbacks if m and m != primary),
        request_timeout_s=_int("GEMINI_TIMEOUT_SECONDS", 45),
        data_dir=Path(os.getenv("BIDPROOF_DATA_DIR") or REPO_ROOT / "data"),
        max_file_mb=_int("MAX_FILE_MB", 15),
        max_files=_int("MAX_FILES", 20),
        live_runs_per_hour=_int("LIVE_RUNS_PER_HOUR", 6),
        live_runs_per_day=_int("LIVE_RUNS_PER_DAY", 40),
        retention_hours=_int("RETENTION_HOURS", 24),
    )
