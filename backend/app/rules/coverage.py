"""Finds tender sentences that put a duty on bidders, so that a clause the model skipped is not lost silently."""
from __future__ import annotations

import re

from ..documents.citations import fold
from ..schemas import Citation, Coverage, Document, Requirement

_DUTY = re.compile(r"\b(?:bidders?|tenderers?|applicants?)\b[^.]{0,60}?\b(?:shall|must|should|(?:is|are) required to)\b", re.IGNORECASE)
_AFTER_AWARD = re.compile(r"\b(?:successful|selected|winning) (?:bidder|tenderer)|after (?:the )?award", re.IGNORECASE)
_NOT_A_CONDITION = re.compile(r"shall be treated|may be rejected|shall be rejected|are advised", re.IGNORECASE)
_SPLIT = re.compile(r"(?<=[a-z)][.;])\s+(?=[(A-Z0-9])|\s+(?=\([a-z]\)\s)|\n\s*\n")
WINDOW = 28


def bidder_duties(document: Document) -> list[Citation]:
    found = []
    for page in document.pages:
        for sentence in _SPLIT.split(page.text):
            flat = " ".join(sentence.split())
            if _DUTY.search(flat) and not _AFTER_AWARD.search(flat) and not _NOT_A_CONDITION.search(flat):
                found.append(Citation(document_id=document.id, page=page.number, quote=flat[:600], verified=True))
    return found


def _overlaps(sentence: str, quote: str) -> bool:
    s, q = fold(sentence)[0], fold(quote)[0]
    if q in s or s in q:
        return True
    return any(s[i : i + WINDOW] in q for i in range(0, max(1, len(s) - WINDOW), 7))


def audit(documents: list[Document], requirements: list[Requirement]) -> Coverage:
    quotes = [c for r in requirements for c in (r.citation, r.amends, r.exemption) if c]
    duties = [c for d in documents if d.role == "tender" for c in bidder_duties(d)]
    unmapped = [c for c in duties if not any(q.document_id == c.document_id and _overlaps(c.quote, q.quote) for q in quotes)]
    return Coverage(total=len(duties), unmapped=unmapped)
