"""Deterministic parsing and formatting of Indian rupee amounts."""
from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

_NUMBER = r"\d[\d,]*(?:\.\d+)?"
_UNIT = r"(crores?|cr|lakhs?|lacs?|lac|thousand)"
_AMOUNT = re.compile(rf"(?:(?:rs\.?|inr|₹|rupees)\s*)?({_NUMBER})\s*(?:/-)?\s*{_UNIT}?\b", re.I)
_SCALE = {"cr": 10_000_000, "la": 100_000, "th": 1_000}
_PAGE_UNIT = re.compile(r"(?:\bin|₹|rs\.?|amounts?)\s*(?:rs\.?\s*|₹\s*|rupees\s*)?(?:in\s+)?(lakhs?|lacs?|crores?)\b", re.I)


def parse_inr(text: str) -> int | None:
    """'Rs. 50,00,000', '₹50 lakh' and 'INR 0.5 crore' all give 5000000. Returns None if there is no amount."""
    match = _AMOUNT.search(text or "")
    if not match:
        return None
    try:
        value = Decimal(match.group(1).replace(",", ""))
    except InvalidOperation:
        return None
    unit = (match.group(2) or "").lower()
    return int(value * _SCALE[unit[:2]]) if unit else int(value)


def has_unit(text: str) -> bool:
    return bool(re.search(rf"\d\s*{_UNIT}\b", text or "", re.I))


def page_unit(page_text: str) -> str | None:
    """'lakh' or 'crore' when a page says its figures are expressed in that unit."""
    match = _PAGE_UNIT.search(page_text or "")
    return ("crore" if match.group(1).lower().startswith("cr") else "lakh") if match else None


def format_inr(amount: int) -> str:
    """Indian digit grouping: 5000000 -> ₹50,00,000."""
    sign, digits = ("-" if amount < 0 else ""), str(abs(int(amount)))
    if len(digits) > 3:
        head, tail = digits[:-3], digits[-3:]
        head = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", head)
        digits = f"{head},{tail}"
    return f"{sign}₹{digits}"
