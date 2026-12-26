"""Citation verification: a quotation counts only if it is really on the page it cites.

The comparison ignores whitespace, letter case and typographic variants of quotes and dashes, and nothing else.
A paraphrase, an ellipsis or a changed digit fails.
"""
from __future__ import annotations

import unicodedata

from ..schemas import Citation, Document, PageInfo
from .pdf import PdfError, boxes_for_range

MIN_QUOTE_CHARS = 6
_FOLD = {ord(a): b for a, b in {
    "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "‑": "-", "‐": "-", "−": "-", "\ufffe": "-",
    "\u00ad": "", "\u200b": "", "\ufeff": "",
}.items()}


def fold(text: str) -> tuple[str, list[int]]:
    """Normalised text without whitespace, plus the original index of every kept character."""
    out: list[str] = []
    index: list[int] = []
    for i, ch in enumerate(text):
        for c in unicodedata.normalize("NFKC", ch).translate(_FOLD).casefold():
            if not c.isspace():
                out.append(c)
                index.append(i)
    return "".join(out), index


def find_quote(page: PageInfo, quote: str) -> tuple[int, int] | None:
    needle, _ = fold(quote)
    if len(needle) < MIN_QUOTE_CHARS:
        return None
    haystack, index = fold(page.text)
    at = haystack.find(needle)
    return (index[at], index[at + len(needle) - 1] + 1) if at >= 0 else None


def contains(text: str, fragment: str) -> bool:
    """Whether a short fragment (an amount, a date) occurs in the text and is not cut out of a longer number."""
    needle, (hay, index) = fold(fragment)[0], fold(text)
    if not needle:
        return False
    at = hay.find(needle)
    while at >= 0:
        # Neighbours come from the original text: "36,80,000" at the end of a line is not part of the next line's number.
        first, last = index[at], index[at + len(needle) - 1]
        before, after = text[first - 1 : first], text[last + 1 : last + 2]
        cut_left = needle[0].isdigit() and (before.isdigit() or before == ",")
        cut_right = needle[-1].isdigit() and after.isdigit()
        if not cut_left and not cut_right:
            return True
        at = hay.find(needle, at + 1)
    return False


def verify_citation(documents: list[Document], document_id: str, page: int, quote: str) -> Citation:
    """Checks document, page and quotation. Never repairs: a wrong page is reported as a failure."""
    result = Citation(document_id=document_id, page=page, quote=quote.strip())
    doc = next((d for d in documents if d.id == document_id), None)
    if doc is None:
        result.failure = "unknown_document"
    elif not 1 <= page <= len(doc.pages):
        result.failure = "page_out_of_range"
    elif len(fold(quote)[0]) < MIN_QUOTE_CHARS:
        result.failure = "quote_too_short"
    elif doc.pages[page - 1].state != "readable":
        result.failure = "page_unreadable"
    elif find_quote(doc.pages[page - 1], quote):
        result.verified = True
    else:
        result.failure = "wrong_page" if pages_with_quote(doc, quote) else "quote_not_found"
    return result


def pages_with_quote(doc: Document, quote: str) -> list[int]:
    return [p.number for p in doc.pages if p.state == "readable" and find_quote(p, quote)]


def _expand_skipped_lines(page: PageInfo, quote: str, limit: int = 700) -> str | None:
    """If every line of a quote is on the page, in order and close together, returns the real passage between them.

    Models often drop table rows they find irrelevant. The result is always text copied from the page itself. A single
    invented line makes this fail."""
    parts = [fold(line)[0] for line in quote.splitlines() if fold(line)[0]]
    if len(parts) < 2 or any(len(p) < MIN_QUOTE_CHARS for p in parts):
        return None
    haystack, index = fold(page.text)
    start = cursor = haystack.find(parts[0])
    for part in parts:
        at = haystack.find(part, cursor)
        if at < 0:
            return None
        cursor = at + len(part)
    first, last = index[start], index[cursor - 1] + 1
    return page.text[first:last] if last - first <= limit else None


def verify_or_relocate(documents: list[Document], document_id: str, page: int, quote: str) -> Citation:
    """Like verify_citation, with two marked repairs that only ever produce text that is really in the document:
    a verbatim quote found on exactly one other page is moved there, and skipped lines are filled back in."""
    result = verify_citation(documents, document_id, page, quote)
    if result.failure == "quote_not_found":
        source = next(d for d in documents if d.id == document_id).pages[page - 1]
        if passage := _expand_skipped_lines(source, quote):
            result = verify_citation(documents, document_id, page, passage)
            result.expanded = result.verified
    if result.verified or result.failure not in {"wrong_page", "page_out_of_range"}:
        return result
    doc = next(d for d in documents if d.id == document_id)
    found = pages_with_quote(doc, quote)
    if len(found) == 1:
        moved = verify_citation(documents, document_id, found[0], quote)
        moved.corrected_from_page = page
        return moved
    return result


def attach_boxes(documents: list[Document], citation: Citation) -> None:
    if not citation.verified or citation.boxes:
        return
    doc = next((d for d in documents if d.id == citation.document_id), None)
    span = find_quote(doc.pages[citation.page - 1], citation.quote) if doc else None
    if span:
        try:
            citation.boxes = boxes_for_range(doc.path, citation.page, *span)
        except (PdfError, OSError):
            citation.boxes = []


FAILURE_TEXT = {
    "unknown_document": "the cited document does not exist",
    "page_out_of_range": "the cited page does not exist",
    "quote_too_short": "the quotation is too short to verify",
    "page_unreadable": "the cited page has no readable text",
    "wrong_page": "the quotation is not on the cited page",
    "quote_not_found": "the quotation does not appear in the document",
}
