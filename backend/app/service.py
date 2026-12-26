"""Creates analyses and runs the agent in the background."""
from __future__ import annotations

import logging
import re
import secrets
import shutil
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path

from .agent.loop import Agent
from .config import Settings
from .documents.pdf import parse_pdf, sha256
from .llm.base import LLM, LLMError
from .llm.gemini import GeminiLLM
from .llm.recording import ReplayLLM
from .samples import AS_OF, SCENARIOS, Scenario
from .schemas import Analysis, Document
from .store import Store

log = logging.getLogger("bidproof")
IST = timezone(timedelta(hours=5, minutes=30))  # tender deadlines are Indian dates, wherever the server runs


def safe_name(name: str) -> str:
    """Display name only. Files are stored under generated names, so this never reaches the file system."""
    name = re.sub(r"[\x00-\x1f<>]", "", (name or "").replace("\\", "/").rsplit("/", 1)[-1]).strip()
    return name[:120] or "document.pdf"


class Service:
    def __init__(self, settings: Settings, store: Store, llm_factory=None):
        self.settings, self.store = settings, store
        self._llm_factory = llm_factory or (lambda: GeminiLLM(settings))
        # Recorded runs have their own workers, so a slow live run never holds up a sample.
        self._pools = {"live": ThreadPoolExecutor(max_workers=2, thread_name_prefix="live"),
                       "recorded": ThreadPoolExecutor(max_workers=3, thread_name_prefix="recorded")}
        self._active: dict[str, Analysis] = {}
        self._lock = threading.Lock()

    # --- creating ---

    def _new(self, label: str, **fields) -> Analysis:
        fields.setdefault("as_of", datetime.now(IST).date())
        return Analysis(id=secrets.token_urlsafe(16), created_at=datetime.now(UTC).isoformat(), label=label, **fields)

    def create_from_uploads(self, tender: list[tuple[str, bytes]], vendor: list[tuple[str, bytes]]) -> Analysis:
        """Validates every file before anything is stored. Raises PdfError with the file named."""
        a = self._new("Uploaded tender")
        parsed: list[tuple[str, str, str, bytes, list]] = []
        for role, prefix, files in (("tender", "T", tender), ("vendor", "V", vendor)):
            for n, (name, data) in enumerate(files, 1):
                pages = parse_pdf(data, max_bytes=self.settings.max_file_mb * 1024 * 1024, max_pages=self.settings.max_pages_per_file)
                parsed.append((role, f"{prefix}{n}", safe_name(name), data, pages))
        folder = self.store.folder(a.id)
        for role, doc_id, name, data, pages in parsed:
            path = folder / f"{doc_id}.pdf"
            path.write_bytes(data)
            a.documents.append(Document(id=doc_id, role=role, filename=name, sha256=sha256(data), path=str(path), pages=pages))
        a.label = a.documents[0].filename
        self.store.save(a)
        return a

    def create_from_sample(self, scenario: Scenario, mode: str) -> Analysis:
        a = self._new(scenario.title, as_of=AS_OF, synthetic=True, mode=mode)
        folder = self.store.folder(a.id)
        count = {"tender": 0, "vendor": 0}
        for role, source in scenario.files(self.settings.samples_dir):
            count[role] += 1
            doc_id, data = f"{role[0].upper()}{count[role]}", source.read_bytes()
            path = folder / f"{doc_id}.pdf"
            shutil.copyfile(source, path)
            a.documents.append(Document(id=doc_id, role=role, filename=source.name, sha256=sha256(data), path=str(path),
                                        pages=parse_pdf(data, max_bytes=10**8, max_pages=500)))
        self.store.save(a)
        return a

    # --- running ---

    def start(self, a: Analysis, scenario: Scenario | None = None) -> None:
        with self._lock:
            self._active[a.id] = a
        self._pools[a.mode].submit(self._run, a, scenario)

    def _llm(self, a: Analysis, scenario: Scenario | None) -> LLM:
        if a.mode == "recorded" and scenario:
            replay = ReplayLLM(scenario.recording(self.settings.samples_dir), {d.id: d.sha256 for d in a.documents})
            a.recorded_on = replay.recorded_on
            return replay
        return self._llm_factory()

    def _run(self, a: Analysis, scenario: Scenario | None) -> None:
        try:
            pace = self.settings.replay_pace_s if a.mode == "recorded" else 0.0
            Agent(a, self._llm(a, scenario), max_turns=self.settings.max_agent_turns, on_change=self.store.save, pace_s=pace).run()
        except LLMError as exc:
            a.status, a.error = "failed", str(exc)
        except Exception:
            log.exception("analysis %s failed", a.id)
            a.status, a.error = "failed", "Something went wrong on the server. Please run the analysis again."
        finally:
            self.store.save(a)
            with self._lock:
                self._active.pop(a.id, None)

    def retry(self, a: Analysis) -> bool:
        """Starts a failed or partial live run again on the stored files."""
        with self._lock:
            if a.id in self._active or a.mode != "live" or a.status not in {"failed", "partial"}:
                return False
        fresh = Analysis(id=a.id, created_at=a.created_at, as_of=a.as_of, label=a.label, synthetic=a.synthetic, documents=[
            d.model_copy(update={"doc_type": None, "type_confirmed": False, "holder_name": ""}) for d in a.documents])
        self.store.save(fresh)
        self.start(fresh)
        return True

    def get(self, analysis_id: str) -> Analysis | None:
        return self.store.load(analysis_id)

    def delete(self, analysis_id: str) -> bool | None:
        """None while the run is still going, because its worker would write the record back."""
        with self._lock:
            if analysis_id in self._active:
                return None
        return self.store.delete(analysis_id)

    def scenarios(self) -> list[dict]:
        root = self.settings.samples_dir
        return [{"id": s.id, "title": s.title, "vendor": s.vendor, "story": s.story, "files": len(s.files(root)), "verdict": s.verdict,
                 "paths": [{"role": role, "path": p.relative_to(root).as_posix()} for role, p in s.files(root)],
                 "recorded": s.recording(root).is_file()} for s in SCENARIOS.values()]

    def sample_file(self, relative: str) -> Path | None:
        allowed = {p.relative_to(self.settings.samples_dir).as_posix(): p for s in SCENARIOS.values()
                   for _, p in s.files(self.settings.samples_dir)}
        return allowed.get(relative)

    def close(self) -> None:
        for pool in self._pools.values():
            pool.shutdown(wait=False, cancel_futures=True)
