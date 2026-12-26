"""Confirms a claimed document type against words that must appear in the document itself."""
from __future__ import annotations

import re

from ..schemas import DocType, Document

MUST_MATCH: dict[DocType, str] = {
    DocType.GST: r"\bgst\b|goods and services tax",
    DocType.PAN: r"permanent account number",
    DocType.UDYAM: r"udyam",
    DocType.TURNOVER: r"turnover",
    DocType.FINANCIALS: r"balance sheet|profit (?:and|&) loss|financial statement",
    DocType.WORK_ORDER: r"(?:work|supply|purchase) order|completion certificate|contract agreement",
    DocType.ISO: r"\biso\s*\d{4,5}",
    DocType.ELECTRICAL_LICENCE: r"electrical (?:contractor|installation|supervisor)\W+(?:\w+\W+){0,2}licen[cs]e",
    DocType.TRADE_LICENCE: r"trade licen[cs]e|licen[cs]e to carry on",
    DocType.NON_BLACKLISTING: r"blacklist|debarred",
    DocType.EMD: r"earnest money|bid security|bank guarantee|demand draft",
    DocType.SOLVENCY: r"solven",
    DocType.EPF: r"provident fund|\bepfo?\b",
    DocType.ESI: r"state insurance|\besic?\b",
    DocType.OEM: r"authori[sz]ation|authori[sz]ed (?:dealer|distributor)",
    DocType.INCORPORATION: r"incorporation|partnership deed|memorandum of association",
    DocType.TEST_REPORT: r"test report|test certificate",
}


def confirm_type(document: Document, claimed: DocType) -> bool:
    pattern = MUST_MATCH.get(claimed)
    if pattern is None:
        return False
    text = re.sub(r"\s+", " ", " ".join(p.text for p in document.pages))
    return bool(re.search(pattern, text, re.I))
