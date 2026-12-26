"""Keyword search over extracted pages (BM25). Returns verbatim snippets with their page references."""
from __future__ import annotations

import math
import re
from collections import Counter

from ..schemas import Document

_STOP = set("a an and any are as at be by for from has have in is it its of on or shall that the this to with".split())
_TOKEN = re.compile(r"[a-z0-9]+")


def tokens(text: str) -> list[str]:
    out = []
    for t in _TOKEN.findall(text.lower().replace("license", "licence")):
        if t in _STOP:
            continue
        out.append(t[:-1] if len(t) > 4 and t.endswith("s") and not t.endswith("ss") else t)
    return out


def search(documents: list[Document], query: str, *, limit: int = 4) -> list[dict]:
    terms = set(tokens(query))
    pages = [(d, p, Counter(tokens(p.text))) for d in documents for p in d.pages if p.state == "readable"]
    if not terms or not pages:
        return []
    average = sum(sum(c.values()) for *_, c in pages) / len(pages) or 1
    hits = []
    for doc, page, counts in pages:
        length, score = sum(counts.values()), 0.0
        for t in terms:
            if tf := counts[t]:
                df = sum(1 for *_, c in pages if c[t])
                idf = math.log(1 + (len(pages) - df + 0.5) / (df + 0.5))
                score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * length / average))
        if score > 0:
            hits.append((score, doc, page))
    hits.sort(key=lambda h: (-h[0], h[1].id, h[2].number))
    return [
        {"document_id": d.id, "filename": d.filename, "page": p.number, "score": round(s, 2),
         "snippet": _snippet(p.text, terms)}
        for s, d, p in hits[:limit]
    ]


def _snippet(text: str, terms: set[str], width: int = 3) -> str:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return ""
    best = max(range(len(lines)), key=lambda i: (len(terms & set(tokens(lines[i]))), -i))
    return "\n".join(lines[max(0, best - 1) : best - 1 + width if best else width])[:400]
