"""Provider-neutral model interface. The agent only ever sees these types."""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol, TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)


class LLMError(RuntimeError):
    """A model failure with a message that is safe to show. `kind` drives what the user can do next."""

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind


@dataclass
class ToolSpec:
    name: str
    description: str
    parameters: dict


@dataclass
class ToolCall:
    name: str
    args: dict
    id: str | None = None


@dataclass
class Turn:
    calls: list[ToolCall]
    text: str = ""
    model: str = ""
    raw: Any = field(default=None, repr=False)


@dataclass
class Exchange:
    """One agent turn and the results its tool calls produced."""

    turn: Turn
    results: list[dict]


class LLM(Protocol):
    calls: int
    models_used: list[str]
    on_notice: Callable[[str], None] | None

    def structured(self, *, key: str, system: str, prompt: str, schema: type[T]) -> T: ...

    def next_turn(self, *, key: str, system: str, task: str, history: list[Exchange], tools: list[ToolSpec],
                  force: list[str] | None = None) -> Turn: ...
