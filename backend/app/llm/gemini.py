"""Gemini adapter: structured output, manual tool calling, timeouts and fallback between free-tier models."""
from __future__ import annotations

import json
import logging
import re
import threading
import time
from collections.abc import Callable

import httpx
from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from ..config import Settings
from .base import LLM, Exchange, LLMError, T, ToolCall, ToolSpec, Turn

try:  # recent google-genai releases use httpx2 underneath
    import httpx2

    _NETWORK_ERRORS = (httpx.TransportError, httpx2.TransportError, TimeoutError, ConnectionError)
except ImportError:
    _NETWORK_ERRORS = (httpx.TransportError, TimeoutError, ConnectionError)

log = logging.getLogger("bidproof.llm")
# Model name -> time until which it is skipped. Shared by all runs so one slow model is not retried by everybody.
_cooldown: dict[str, float] = {}
_cooldown_lock = threading.Lock()
BACKOFF_S = (4, 12)
OVERLOAD_PAUSE_S = 600
BLIP_PAUSE_S = 20  # a refusal within seconds usually clears quickly, unlike a model that hangs
TURN_TIMEOUT_S = 20  # agent turns are short, so a model that takes longer than this is stuck


class GeminiLLM(LLM):
    def __init__(self, settings: Settings, on_notice: Callable[[str], None] | None = None):
        if not settings.has_key:
            raise LLMError("no_key", "No Gemini API key is configured. Add GEMINI_API_KEY to the .env file, or open a "
                           "recorded sample run.")
        self._key = settings.gemini_api_key
        self._client = genai.Client(
            api_key=self._key, http_options=types.HttpOptions(timeout=settings.request_timeout_s * 1000))
        self._timeout_s = settings.request_timeout_s
        self._chain = [settings.gemini_model, *settings.gemini_fallback_models]
        self._lock = threading.Lock()
        self.on_notice = on_notice
        self.calls = 0
        self.models_used: list[str] = []

    # --- public interface ---

    def structured(self, *, key: str, system: str, prompt: str, schema: type[T]) -> T:
        config = types.GenerateContentConfig(
            system_instruction=system, response_mime_type="application/json",
            response_json_schema=schema.model_json_schema(),
            thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW))
        problem = ""
        for _ in range(2):
            contents = prompt if not problem else (
                f"{prompt}\n\nYour previous answer did not match the schema: {problem}\nReturn a corrected answer.")
            response, _model = self._send(lambda model, c=contents: self._client.models.generate_content(
                model=model, contents=c, config=config))
            try:
                return schema.model_validate_json(response.text or "")
            except ValidationError as exc:
                problem = "; ".join(f"{'.'.join(map(str, e['loc']))}: {e['msg']}" for e in exc.errors()[:4])
                log.warning("structured output for %s failed validation: %s", key, problem)
        raise LLMError("invalid_output", "The model returned an answer that did not match the required structure twice.")

    def next_turn(self, *, key: str, system: str, task: str, history: list[Exchange], tools: list[ToolSpec],
                  force: list[str] | None = None) -> Turn:
        config = types.GenerateContentConfig(
            system_instruction=system,
            tools=[types.Tool(function_declarations=[
                types.FunctionDeclaration(name=t.name, description=t.description, parameters_json_schema=t.parameters)
                for t in tools])],
            tool_config=types.ToolConfig(function_calling_config=types.FunctionCallingConfig(
                mode=types.FunctionCallingConfigMode.ANY, allowed_function_names=force)),
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
            thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW),
            http_options=types.HttpOptions(timeout=min(TURN_TIMEOUT_S, self._timeout_s) * 1000))
        response, model = self._send(lambda m: self._client.models.generate_content(
            model=m, contents=self._contents(m, task, history), config=config))
        candidate = (response.candidates or [None])[0]
        content = candidate.content if candidate else None
        parts = (content.parts if content else None) or []
        calls = [ToolCall(p.function_call.name, dict(p.function_call.args or {}), p.function_call.id)
                 for p in parts if p.function_call]
        text = " ".join(p.text for p in parts if p.text and not p.thought).strip()
        return Turn(calls=calls, text=text, model=model, raw=content)

    # --- internals ---

    @staticmethod
    def _contents(model: str, task: str, history: list[Exchange]) -> list[types.Content]:
        """Turns made by the same model are replayed exactly, including thought signatures. Signatures are not
        portable, so turns made by another model are restated as plain text."""
        out = [types.Content(role="user", parts=[types.Part(text=task)])]
        for ex in history:
            if ex.turn.raw is not None and ex.turn.model == model:
                out.append(ex.turn.raw)
                out.append(types.Content(role="user", parts=[
                    types.Part(function_response=types.FunctionResponse(id=c.id, name=c.name, response=r))
                    for c, r in zip(ex.turn.calls, ex.results, strict=True)]))
            else:
                lines = [f"{c.name}({json.dumps(c.args, ensure_ascii=False)}) returned "
                         f"{json.dumps(r, ensure_ascii=False)}" for c, r in zip(ex.turn.calls, ex.results, strict=True)]
                out.append(types.Content(role="user", parts=[types.Part(
                    text="Record of tool calls already made:\n" + "\n".join(lines))]))
        return out

    def _notice(self, message: str) -> None:
        log.info(message)
        if self.on_notice:
            self.on_notice(message)

    def _available(self) -> list[str]:
        now = time.monotonic()
        with _cooldown_lock:
            return [m for m in self._chain if _cooldown.get(m, 0) <= now]

    def _send(self, call):
        last = LLMError("overloaded", "Gemini is overloaded right now. Try again in a few minutes.")
        for attempt in range(len(BACKOFF_S) + 1):
            for model in self._available():
                started = time.monotonic()
                try:
                    response = call(model)
                except (errors.APIError, *_NETWORK_ERRORS) as exc:
                    last, pause = self._classify(exc, model)
                    took = time.monotonic() - started
                    if last.kind == "overloaded" and took < 5:
                        pause = BLIP_PAUSE_S
                    log.warning("%s failed after %.1fs: %s", model, took, last.kind)
                    if last.kind in {"auth", "bad_request"}:
                        raise last from None
                    with _cooldown_lock:
                        _cooldown[model] = time.monotonic() + pause
                    self._notice(str(last))
                    continue
                with self._lock:
                    self.calls += 1
                    if model not in self.models_used:
                        self.models_used.append(model)
                return response, model
            if attempt < len(BACKOFF_S):
                time.sleep(BACKOFF_S[attempt])
                if last.kind != "quota":
                    with _cooldown_lock:
                        for m in self._chain:
                            if _cooldown.get(m, 0) - time.monotonic() <= OVERLOAD_PAUSE_S:
                                _cooldown.pop(m, None)
        raise last

    def _classify(self, exc: Exception, model: str) -> tuple[LLMError, float]:
        if not isinstance(exc, errors.APIError):
            return LLMError("timeout", f"{model} did not answer in time."), OVERLOAD_PAUSE_S
        message = (exc.message or "").replace(self._key, "[key]")
        if exc.code == 429:
            daily = "perday" in str(exc.details).lower().replace("_", "").replace(" ", "")
            delay = re.search(r"retry in (\d+)", message, re.IGNORECASE)
            pause = 3600 if daily else min(int(delay[1]) + 1 if delay else 60, 120)
            return LLMError("quota", f"The {'daily' if daily else 'per-minute'} free quota for {model} is used up."), pause
        if exc.code in {500, 502, 503, 504}:
            return LLMError("overloaded", f"{model} is overloaded at Google's end."), OVERLOAD_PAUSE_S
        if exc.code in {401, 403} or "api key" in message.lower():
            return LLMError("auth", "Gemini rejected the API key. Check GEMINI_API_KEY in the .env file."), 0
        if exc.code == 404:
            return LLMError("unavailable", f"{model} is not available for this API key."), 3600
        log.error("Gemini %s for %s: %s", exc.code, model, message[:300])
        return LLMError("bad_request", f"Gemini refused the request ({exc.code})."), 0
