"""PDF validation, page text extraction and rendering, built on PDFium.

PDFium is used instead of PyMuPDF because its licence is permissive (Apache-2.0/BSD-3), while still giving
per-character positions, which is what lets the UI highlight an exact quotation on the source page.
PDFium is not thread-safe, so every call goes through one lock.
"""
from __future__ import annotations

import hashlib
import io
import threading
from pathlib import Path

import pypdfium2 as pdfium
import pypdfium2.raw as raw

from ..schemas import Box, PageInfo

_LOCK = threading.RLock()
MIN_READABLE_CHARS = 25


class PdfError(ValueError):
    """A problem with an uploaded file, worded so it can be shown to the user."""


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _open(source: bytes | str | Path) -> pdfium.PdfDocument:
    try:
        return pdfium.PdfDocument(source if isinstance(source, bytes) else str(source))
    except pdfium.PdfiumError as exc:
        if "password" in str(exc).lower():
            raise PdfError("This PDF is password-protected. Remove the password and upload it again.") from exc
        raise PdfError("This file could not be opened as a PDF. It may be damaged.") from exc


def _page_text(page: pdfium.PdfPage) -> str:
    """Text in which string index == PDFium character index, so quotes can be mapped back to boxes."""
    tp = page.get_textpage()
    try:
        out = []
        for i in range(tp.count_chars()):
            code = raw.FPDFText_GetUnicode(tp, i)
            out.append(chr(code) if 0 < code <= 0x10FFFF and not 0xD800 <= code <= 0xDFFF else " ")
        return "".join(out)
    finally:
        tp.close()


def parse_pdf(data: bytes, *, max_bytes: int, max_pages: int) -> list[PageInfo]:
    """Validates an uploaded file by content (not by extension) and extracts its text page by page."""
    if not data:
        raise PdfError("This file is empty.")
    if len(data) > max_bytes:
        raise PdfError(f"This file is larger than the {max_bytes // (1024 * 1024)} MB limit.")
    if b"%PDF-" not in data[:1024]:
        raise PdfError("This is not a PDF file. Export the document as PDF and upload it again.")
    with _LOCK:
        doc = _open(data)
        try:
            count = len(doc)
            if count == 0:
                raise PdfError("This PDF has no pages.")
            if count > max_pages:
                raise PdfError(f"This PDF has {count} pages. The limit is {max_pages}.")
            pages = []
            for i in range(count):
                try:
                    page = doc[i]
                    text = _page_text(page)
                    has_objects = raw.FPDFPage_CountObjects(page) > 0
                    width, height = page.get_size()
                    page.close()
                except pdfium.PdfiumError:
                    pages.append(PageInfo(number=i + 1, state="unreadable"))
                    continue
                visible = sum(not c.isspace() for c in text)
                state = "readable" if visible >= MIN_READABLE_CHARS else "unreadable" if has_objects else "blank"
                pages.append(PageInfo(number=i + 1, text=text, state=state, width=width, height=height))
            return pages
        finally:
            doc.close()


def render_page(source: str | Path | bytes, page_number: int, *, width_px: int = 1400, kind: str = "PNG") -> bytes:
    with _LOCK:
        doc = _open(source)
        try:
            if not 1 <= page_number <= len(doc):
                raise PdfError("That page does not exist.")
            page = doc[page_number - 1]
            image = page.render(scale=min(width_px / max(page.get_width(), 1), 4)).to_pil()
        finally:
            doc.close()
    buffer = io.BytesIO()
    image.convert("RGB").save(buffer, kind)  # optimize=True takes three times the CPU for 1% less data
    return buffer.getvalue()


def boxes_for_range(path: str | Path, page_number: int, start: int, end: int) -> list[Box]:
    """Highlight rectangles, one per text line, for characters [start, end) of a page."""
    with _LOCK:
        doc = _open(path)
        try:
            page = doc[page_number - 1]
            if page.get_rotation():
                return []
            left0, bottom0, right0, top0 = page.get_cropbox()
            pw, ph = right0 - left0, top0 - bottom0
            tp = page.get_textpage()
            lines: list[list[float]] = []
            for i in range(start, min(end, tp.count_chars())):
                left, bottom, right, top = tp.get_charbox(i, loose=True)
                if right - left <= 0 or top - bottom <= 0:
                    continue
                mid = (top + bottom) / 2
                if lines and lines[-1][1] <= mid <= lines[-1][3] and left >= lines[-1][0] - 1:
                    cur = lines[-1]
                    cur[1], cur[2], cur[3] = min(cur[1], bottom), max(cur[2], right), max(cur[3], top)
                else:
                    lines.append([left, bottom, right, top])
            tp.close()
        finally:
            doc.close()
    pad = 0.8
    return [
        Box(x=max(0, (l - left0 - pad) / pw), y=max(0, (top0 - t - pad) / ph),
            w=min(1, (r - l + 2 * pad) / pw), h=min(1, (t - b + 2 * pad) / ph))
        for l, b, r, t in lines
    ]
