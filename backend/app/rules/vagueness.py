"""A fixed list of undefined qualifiers that make an eligibility clause impossible to judge on its own."""
from __future__ import annotations

import re

_TERMS = [
    r"similar nature", r"similar works?", r"similar (?:supply|supplies|orders?|items?)", r"adequate(?: number| experience)?",
    r"sufficient(?: experience| number)?", r"recent past", r"reputed(?: \w+)?", r"reasonable", r"substantial",
    r"satisfactory (?:experience|track record|performance)", r"relevant experience", r"good track record",
    r"as deemed fit", r"suitable experience", r"considerable",
]
_PATTERN = re.compile(r"\b(?:" + "|".join(_TERMS) + r")\b", re.I)


def vague_terms(text: str) -> list[str]:
    seen: dict[str, None] = {}
    for m in _PATTERN.finditer(re.sub(r"\s+", " ", text)):
        seen.setdefault(m.group(0).lower(), None)
    return list(seen)
