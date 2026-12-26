"""Record and replay model responses for the synthetic samples.

A recorded run replays only what the model said. Every tool, citation check and rule runs again for real, and the
interface labels the run as recorded. A recording is refused if the sample files have changed since it was made.
"""
from __future__ import annotations

import json
import threading
from collections.abc import Callable
from pathlib import Path

from .base import LLM, Exchange, LLMError, T, ToolCall, ToolSpec, Turn


class RecordingLLM(LLM):
    def __init__(self, inner: LLM):
        self._inner, self._lock = inner, threading.Lock()
        self.entries: dict[str, dict] = {}

    calls = property(lambda self: self._inner.calls)
    models_used = property(lambda self: self._inner.models_used)

    @property
    def on_notice(self):
        return self._inner.on_notice

    @on_notice.setter
    def on_notice(self, fn: Callable[[str], None] | None):
        self._inner.on_notice = fn

    def structured(self, *, key, system, prompt, schema):
        result = self._inner.structured(key=key, system=system, prompt=prompt, schema=schema)
        with self._lock:
            self.entries[key] = {"structured": result.model_dump(mode="json")}
        return result

    def next_turn(self, *, key, **kwargs):
        turn = self._inner.next_turn(key=key, **kwargs)
        with self._lock:
            self.entries[key] = {"model": turn.model, "text": turn.text,
                                 "calls": [{"name": c.name, "args": c.args} for c in turn.calls]}
        return turn

    def save(self, path: Path, *, recorded_on: str, documents: dict[str, str]) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"recorded_on": recorded_on, "models": self.models_used, "documents": documents,
                                    "entries": self.entries}, indent=1, ensure_ascii=False), encoding="utf-8")


class ReplayLLM(LLM):
    def __init__(self, path: Path, documents: dict[str, str]):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise LLMError("no_recording", "There is no recorded run for this sample.") from exc
        if data["documents"] != documents:
            raise LLMError("stale_recording", "The recorded run does not match the current sample files.")
        self._entries, self.recorded_on = data["entries"], data["recorded_on"]
        self.models_used, self.calls, self.on_notice = list(data["models"]), 0, None

    def _take(self, key: str) -> dict:
        if key not in self._entries:
            raise LLMError("stale_recording", "The recorded run does not cover this step.")
        self.calls += 1
        return self._entries[key]

    def structured(self, *, key: str, system: str, prompt: str, schema: type[T]) -> T:
        return schema.model_validate(self._take(key)["structured"])

    def next_turn(self, *, key: str, system: str, task: str, history: list[Exchange], tools: list[ToolSpec],
                  force: list[str] | None = None) -> Turn:
        entry = self._take(key)
        return Turn(calls=[ToolCall(c["name"], c["args"]) for c in entry["calls"]], text=entry["text"], model=entry["model"])
