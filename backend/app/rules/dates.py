"""Deterministic date and financial-year parsing. Numeric dates are read day-first, as in India."""
from __future__ import annotations

import re
from datetime import date

_MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
_DMY_WORD = re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]*(?:of\s+)?([a-z]{3,9})\.?,?[\s\-/.]*(\d{4})\b", re.I)
_MDY_WORD = re.compile(r"\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b", re.I)
_ISO = re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b")
_DMY_NUM = re.compile(r"\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b")
_FY = re.compile(r"\b(20\d{2})\s*[-/–]\s*(20)?(\d{2})\b")


def _make(y: str, m: int | None, d: str) -> date | None:
    try:
        return date(int(y), m, int(d)) if m else None
    except ValueError:
        return None


def parse_date(text: str) -> date | None:
    text = text or ""
    if m := _DMY_WORD.search(text):
        if found := _make(m[3], _MONTHS.get(m[2][:3].lower()), m[1]):
            return found
    if m := _MDY_WORD.search(text):
        if found := _make(m[3], _MONTHS.get(m[1][:3].lower()), m[2]):
            return found
    if m := _ISO.search(text):
        return _make(m[1], int(m[2]), m[3])
    if m := _DMY_NUM.search(text):
        return _make(m[3], int(m[2]), m[1])
    return None


def normalise_fy(text: str) -> str | None:
    """'2023-2024', '2023/24' and 'FY 2023-24' all give '2023-24'. Rejects spans that are not one year."""
    m = _FY.search(text or "")
    if not m or (int(m[1]) + 1) % 100 != int(m[3]):
        return None
    return f"{m[1]}-{m[3]}"


def financial_years_in(text: str) -> list[str]:
    found = (normalise_fy(m.group(0)) for m in _FY.finditer(text or ""))
    return list(dict.fromkeys(y for y in found if y))


_WORDS = {w: i + 1 for i, w in enumerate("one two three four five six seven eight nine ten".split())}
_LAST_YEARS = re.compile(r"\b(?:last|past|previous|preceding)\s+(\d{1,2}|[a-z]+)\s*(?:\(\s*\w+\s*\)\s*)?(?:financial\s+)?years?\b", re.I)


def number_in(text: str, number: int) -> bool:
    """Whether a small whole number is stated in the text, as digits or as a word."""
    found = {int(d) for d in re.findall(r"(?<![\d,.])\d{1,2}(?![\d,.]*\d)", text)}
    found |= {_WORDS[w] for w in re.findall(r"[a-z]+", text.lower()) if w in _WORDS}
    return number in found


def last_n_years(text: str) -> int | None:
    """N in 'during the last N years', or None."""
    m = _LAST_YEARS.search(re.sub(r"\s+", " ", text or ""))
    if not m:
        return None
    return int(m[1]) if m[1].isdigit() else _WORDS.get(m[1].lower())


def last_financial_years(as_of: date, count: int) -> list[str]:
    """The most recent completed April-March years before a date, newest first."""
    end = as_of.year if as_of.month >= 4 else as_of.year - 1
    return [f"{end - i - 1}-{(end - i) % 100:02d}" for i in range(count)]


def format_day(day: date) -> str:
    return f"{day.day} {day:%b %Y}"
