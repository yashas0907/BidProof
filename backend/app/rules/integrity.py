"""Cross-document consistency checks. These read identifiers from page text directly, without the model."""
from __future__ import annotations

import re
from difflib import SequenceMatcher

from ..schemas import DocType, Document, IntegrityCheck

_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
_GSTIN = re.compile(r"\b(\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z])\b")
_PAN = re.compile(r"\b([A-Z]{5}\d{4}[A-Z])\b")


def gstin_checksum_ok(gstin: str) -> bool:
    total = 0
    for i, ch in enumerate(gstin[:14]):
        product = _CHARS.index(ch) * (2 if i % 2 else 1)
        total += product // 36 + product % 36
    return _CHARS[(36 - total % 36) % 36] == gstin[14]


def normalise_name(name: str) -> str:
    name = re.sub(r"\(.*?\)", " ", name.lower().replace("&", " and "))
    name = re.sub(r"\bm/s\b\.?", " ", name)
    name = re.sub(r"\b(private|pvt|limited|ltd|llp|co|company)\b\.?", " ", name)
    return " ".join(re.findall(r"[a-z0-9]+", name))


def same_name(a: str, b: str) -> bool:
    x, y = normalise_name(a), normalise_name(b)
    return bool(x and y) and (x == y or SequenceMatcher(None, x, y).ratio() >= 0.88)


def vendor_name(documents: list[Document]) -> str:
    """The holder name that most vendor documents agree on."""
    names = [d.holder_name for d in documents if d.role == "vendor" and d.holder_name]
    return max(names, key=lambda n: sum(same_name(n, m) for m in names), default="")


def run_integrity_checks(documents: list[Document]) -> list[IntegrityCheck]:
    vendor = [d for d in documents if d.role == "vendor"]
    checks: list[IntegrityCheck] = []
    name = vendor_name(documents)
    named = [d for d in vendor if d.holder_name]
    if named:
        odd = [d for d in named if not same_name(d.holder_name, name)]
        checks.append(IntegrityCheck(
            id="name", title="Business name is consistent", outcome="warn" if odd else "pass",
            detail=(f"{len(odd)} document(s) name a different business than {name}: "
                    + "; ".join(f"{d.filename} names {d.holder_name}" for d in odd)) if odd
            else f"All {len(named)} documents that name a business name {name}.",
            document_ids=[d.id for d in odd or named]))

    gstins = {(m, d.id) for d in vendor for p in d.pages for m in _GSTIN.findall(p.text)}
    pans = {(m, d.id) for d in vendor for p in d.pages for m in _PAN.findall(p.text)}
    # A client's GSTIN can appear on a work order, so only the GST certificate's own number is used.
    own = [(g, i) for g, i in gstins if any(d.id == i and d.doc_type == DocType.GST for d in vendor)]
    for g, doc_id in sorted(own)[:1]:
        ok = gstin_checksum_ok(g)
        checks.append(IntegrityCheck(
            id="gstin", title="GSTIN has a valid check digit", outcome="pass" if ok else "warn",
            detail=f"The last character of {g} {'matches' if ok else 'does not match'} the GSTIN checksum.",
            document_ids=[doc_id]))
        pan_docs = [(p, i) for p, i in pans if any(d.id == i and d.doc_type == DocType.PAN for d in vendor)]
        for p, pan_doc in sorted(pan_docs)[:1]:
            match = g[2:12] == p
            checks.append(IntegrityCheck(
                id="pan", title="GSTIN and PAN belong together", outcome="pass" if match else "fail",
                detail=f"The GSTIN contains PAN {g[2:12]}; the PAN card shows {p}.", document_ids=[doc_id, pan_doc]))
    unreadable = [d for d in documents if d.unreadable_pages]
    if unreadable:
        checks.append(IntegrityCheck(
            id="unreadable", title="Some pages could not be read", outcome="warn",
            detail="; ".join(f"{d.filename}: page {', '.join(map(str, d.unreadable_pages))}" for d in unreadable)
            + ". Nothing on these pages was considered, so nothing is assumed about them.",
            document_ids=[d.id for d in unreadable]))
    return checks
