from __future__ import annotations

from dataclasses import replace
from types import SimpleNamespace

import httpx
import pytest
from google.genai import errors
from pydantic import BaseModel

from app.config import Settings
from app.llm import gemini
from app.llm.base import LLMError

KEY = "test-key-not-real"


class Answer(BaseModel):
    ok: bool


class Client:
    """Stands in for the Gemini client. `script` maps a model name to an answer or an exception."""

    def __init__(self, script):
        self.script, self.asked = script, []
        self.models = self

    def generate_content(self, *, model, contents, config):
        self.asked.append(model)
        step = self.script[model]
        if isinstance(step, list):
            step = step.pop(0)
        if isinstance(step, Exception):
            raise step
        return SimpleNamespace(text=step)


def api_error(code, message="problem", status="X"):
    return errors.APIError(code, {"error": {"code": code, "message": message, "status": status}})


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.setattr(gemini, "_cooldown", {})
    monkeypatch.setattr(gemini.time, "sleep", lambda _: None)


def make(script):
    llm = gemini.GeminiLLM(replace(Settings(), gemini_api_key=KEY, gemini_model="a", gemini_fallback_models=("b",)))
    llm._client = Client(script)
    llm.notices = []
    llm.on_notice = llm.notices.append
    return llm


def ask(llm):
    return llm.structured(key="k", system="s", prompt="p", schema=Answer)


@pytest.mark.parametrize("failure", [api_error(503), api_error(504), api_error(429), httpx.ReadTimeout("slow"), httpx.ConnectError("down")])
def test_falls_back_and_says_so_then_avoids_the_failing_model(failure):
    llm = make({"a": failure, "b": '{"ok": true}'})
    assert ask(llm).ok and llm.models_used == ["b"] and len(llm.notices) == 1
    ask(llm)
    assert llm._client.asked == ["a", "b", "b"]


def test_quota_on_every_model_ends_with_a_clear_error():
    llm = make({m: api_error(429, "Quota exceeded, retry in 30s") for m in "ab"})
    with pytest.raises(LLMError, match="quota") as e:
        ask(llm)
    assert e.value.kind == "quota"


def test_bad_key_stops_at_once_and_is_never_shown():
    llm = make({"a": api_error(400, f"API key not valid: {KEY}")})
    with pytest.raises(LLMError) as e:
        ask(llm)
    assert e.value.kind == "auth" and KEY not in str(e.value) and llm._client.asked == ["a"]


def test_invalid_structured_output_is_retried_once_then_refused():
    assert ask(make({"a": ['{"ok": "maybe"}', '{"ok": false}']})).ok is False
    with pytest.raises(LLMError, match="structure"):
        ask(make({"a": ["not json", "still not json"]}))


def test_missing_key_and_hidden_key():
    with pytest.raises(LLMError, match="No Gemini API key"):
        gemini.GeminiLLM(Settings())
    assert KEY not in repr(replace(Settings(), gemini_api_key=KEY))


def test_a_quick_refusal_benches_a_model_for_less_time_than_a_hang(monkeypatch):
    clock = {"now": 1000.0}
    monkeypatch.setattr(gemini.time, "monotonic", lambda: clock["now"])
    error = gemini.errors.ServerError(503, {"error": {"message": "overloaded"}})

    def call(model, seconds):
        clock["now"] += seconds
        raise error

    for seconds, pause in ((1, gemini.BLIP_PAUSE_S), (20, gemini.OVERLOAD_PAUSE_S)):
        monkeypatch.setattr(gemini, "_cooldown", {})
        monkeypatch.setattr(gemini, "BACKOFF_S", ())
        llm = gemini.GeminiLLM.__new__(gemini.GeminiLLM)
        llm._chain, llm._key, llm.on_notice = ["m"], "k", None
        with pytest.raises(LLMError):
            llm._send(lambda m, s=seconds: call(m, s))
        assert gemini._cooldown["m"] - clock["now"] == pause
