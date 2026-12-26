"""SQLite persistence. Uploaded PDFs live in one folder per analysis and are deleted together with it."""
from __future__ import annotations

import shutil
import sqlite3
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path

from .schemas import Analysis


class Store:
    def __init__(self, data_dir: Path):
        self.files = data_dir / "files"
        self.files.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = sqlite3.connect(data_dir / "bidproof.db", check_same_thread=False)
        with self._lock, self._db:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.execute("CREATE TABLE IF NOT EXISTS analyses (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, body TEXT NOT NULL)")

    def save(self, a: Analysis) -> None:
        with self._lock, self._db:
            self._db.execute("INSERT INTO analyses VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body",
                             (a.id, a.created_at, a.model_dump_json()))

    def load(self, analysis_id: str) -> Analysis | None:
        with self._lock:
            row = self._db.execute("SELECT body FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
        return Analysis.model_validate_json(row[0]) if row else None

    def folder(self, analysis_id: str) -> Path:
        path = self.files / analysis_id
        path.mkdir(parents=True, exist_ok=True)
        return path

    def delete(self, analysis_id: str) -> bool:
        with self._lock, self._db:
            found = self._db.execute("DELETE FROM analyses WHERE id = ?", (analysis_id,)).rowcount > 0
        if found:
            shutil.rmtree(self.files / analysis_id, ignore_errors=True)
        return found

    def purge_older_than(self, hours: int) -> int:
        limit = (datetime.now(UTC) - timedelta(hours=hours)).isoformat()
        with self._lock:
            ids = [r[0] for r in self._db.execute("SELECT id FROM analyses WHERE created_at < ?", (limit,))]
        return sum(self.delete(i) for i in ids)

    def fail_interrupted(self) -> None:
        """A run cannot survive a restart, so anything still marked as running is reported as failed."""
        with self._lock:
            ids = [r[0] for r in self._db.execute("SELECT id FROM analyses")]
        for i in ids:
            a = self.load(i)
            if a and a.status in {"queued", "running"}:
                a.status, a.error = "failed", "The server restarted during this analysis. Please run it again."
                self.save(a)

    def close(self) -> None:
        with self._lock:
            self._db.close()
