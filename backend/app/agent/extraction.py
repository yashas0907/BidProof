"""Turns raw model extractions into verified domain objects.

Nothing the model returns is trusted here. Quotes are checked against the page, amounts and dates are parsed by code from
text that is really on the page, and anything that cannot be confirmed is rejected or marked for review.
"""
from __future__ import annotations

import re
from datetime import date

from ..documents.citations import contains, verify_or_relocate
from ..llm.base import LLM
from ..rules.dates import financial_years_in, last_n_years, normalise_fy, number_in, parse_date
from ..rules.doctypes import MUST_MATCH, confirm_type
from ..rules.integrity import vendor_name
from ..rules.money import has_unit, page_unit, parse_inr
from ..rules.vagueness import vague_terms
from ..schemas import (
    Analysis,
    CheckKind,
    Citation,
    DocType,
    Document,
    Evidence,
    KeyDate,
    RawFact,
    RawRequirement,
    RawTender,
    RawVendorPack,
    Requirement,
)
from .prompts import TENDER_SYSTEM, VENDOR_SYSTEM, fenced_pages, type_hint

CHUNK_CHARS = 90_000
AMOUNT_ROW = re.compile(r"(?:rs\.?|inr|₹)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:lakhs?|lacs?|crores?))?|"
                        r"(?<![\d-])\d{1,3}(?:,\d{2,3})+(?:\.\d+)?", re.IGNORECASE)


def _chunks(documents: list[Document]) -> list[dict[str, list[int]]]:
    chunks: list[dict[str, list[int]]] = [{}]
    size = 0
    for d in documents:
        for p in d.pages:
            if size and size + len(p.text) > CHUNK_CHARS:
                chunks.append({})
                size = 0
            chunks[-1].setdefault(d.id, []).append(p.number)
            size += len(p.text)
    return chunks


# --- tender --------------------------------------------------------------------------------------


def extract_tender(a: Analysis, llm: LLM, documents: list[Document]) -> dict:
    raws = []
    for i, pages in enumerate(_chunks(documents)):
        used = [d for d in documents if d.id in pages]
        raws.append(llm.structured(
            key=f"tender:{'+'.join(used_d.id for used_d in used)}:{i}", system=TENDER_SYSTEM, schema=RawTender,
            prompt=f"Vendor document types: {type_hint()}\n\nTender documents:\n{fenced_pages(used, pages)}"))
    first = raws[0]
    text = " ".join(p.text for d in documents for p in d.pages)
    grounded = lambda s: s.strip() if s.strip() and contains(text, s) else ""  # noqa: E731
    a.tender_title, a.tender_number = grounded(first.title), grounded(first.tender_number)
    a.authority, a.estimated_value = grounded(first.authority), grounded(first.estimated_value_text)

    a.key_dates = []
    for raw in (k for r in raws for k in r.key_dates):
        citation = verify_or_relocate(a.documents, raw.document_id, raw.page, raw.quote)
        day = parse_date(raw.date_text) if contains(raw.quote, raw.date_text) else None
        if citation.verified and day:
            a.key_dates.append(KeyDate(kind=raw.kind, label=raw.label, day=day, citation=citation))
        else:
            a.rejected_citations.append(citation)
    due = a.key_date("bid_submission")

    a.requirements, seen = [], set()
    for raw in (q for r in raws for q in r.requirements):
        req = build_requirement(a, raw, due.day if due else None)
        mark = (req.citation.document_id, req.citation.page, req.citation.quote, req.title.lower())
        if mark not in seen:
            seen.add(mark)
            req.id = f"R{len(a.requirements) + 1}"
            a.requirements.append(req)
    return {"requirements": len(a.requirements),
            "unverified": sum(not r.citation.verified for r in a.requirements),
            "relocated": sum(r.citation.corrected_from_page is not None for r in a.requirements)}


def build_requirement(a: Analysis, raw: RawRequirement, due: date | None) -> Requirement:
    citation = verify_or_relocate(a.documents, raw.document_id, raw.page, raw.quote)
    quote, notes = raw.quote, []
    threshold = None
    if raw.amount_text:
        if contains(quote, raw.amount_text) and (threshold := parse_inr(raw.amount_text)) is not None:
            pass
        else:
            notes.append("The threshold amount is not in the quoted clause.")
    years = [y for t in raw.financial_years if (y := normalise_fy(t)) and y in financial_years_in(quote)]
    years_count = raw.years_count if raw.years_count and number_in(quote, raw.years_count) else 0
    if raw.check == CheckKind.TURNOVER and not years and not years_count and not re.search(r"\baverage\b", quote, re.IGNORECASE):
        years_count = 1
    min_count = raw.min_count if raw.min_count and number_in(quote, raw.min_count) else 0
    if raw.min_count and not min_count:
        notes.append("The number of orders is not in the quoted clause.")
    after = None
    if raw.completed_after_text:
        after = parse_date(raw.completed_after_text) if contains(quote, raw.completed_after_text) else None
    if raw.check == CheckKind.EXPERIENCE and after is None:
        span = last_n_years(quote)
        if span and due:
            after = date(due.year - span, due.month, min(due.day, 28))
        elif raw.completed_after_text or span:
            notes.append("The period for past orders could not be worked out.")
    exemption = verify_or_relocate(a.documents, raw.exemption.document_id, raw.exemption.page, raw.exemption.quote) \
        if raw.exemption else None
    if exemption and not exemption.verified:
        a.rejected_citations.append(exemption)
    amends = verify_or_relocate(a.documents, raw.amends.document_id, raw.amends.page, raw.amends.quote) if raw.amends else None
    return Requirement(
        id="", title=raw.title.strip()[:90], clause=raw.clause.strip()[:20], mandatory=raw.mandatory, check=raw.check,
        citation=citation, required_documents=list(dict.fromkeys(raw.required_documents)), threshold_inr=threshold,
        threshold_text=raw.amount_text if threshold is not None else "", financial_years=years, years_count=years_count,
        min_count=min_count, completed_after=after, must_be_valid=raw.must_be_valid_on_bid_date,
        exemption=exemption if exemption and exemption.verified else None,
        exemption_document=raw.exemption.qualifying_document if exemption and exemption.verified else None,
        amends=amends if amends and amends.verified else None,
        vague_terms=vague_terms(quote) if raw.check in {CheckKind.EXPERIENCE, CheckKind.QUALITATIVE} else [],
        extraction_notes=notes)


# --- vendor --------------------------------------------------------------------------------------


def extract_vendor(a: Analysis, llm: LLM, documents: list[Document]) -> dict:
    before = len(a.rejected_citations)
    for i, pages in enumerate(_chunks(documents)):
        used = [d for d in documents if d.id in pages]
        pack = llm.structured(
            key=f"vendor:{'+'.join(d.id for d in used)}:{i}", system=VENDOR_SYSTEM, schema=RawVendorPack,
            prompt=f"Document types: {type_hint()}\n\nVendor documents:\n{fenced_pages(used, pages)}")
        for raw in pack.documents:
            if doc := next((d for d in used if d.id == raw.document_id), None):
                _absorb_document(a, doc, raw)
    failed = {c.document_id for c in a.rejected_citations[before:]}
    if failed:  # one chance to correct quotations that are not in the document
        _repair(a, llm, [d for d in documents if d.id in failed], before)
    added = sum(_read_turnover_rows(a, d) for d in documents)
    a.evidence.sort(key=lambda e: (int(e.document_id[1:]), e.citation.page))
    for n, e in enumerate(a.evidence, 1):
        e.id = f"E{n}"
    a.vendor_name = vendor_name(a.documents)
    return {"evidence": len(a.evidence), "rejected": len(a.rejected_citations) - before, "added_by_rule": added,
            "unconfirmed_types": [d.filename for d in documents if not d.type_confirmed]}


def _repair(a: Analysis, llm: LLM, documents: list[Document], before: int) -> None:
    wrong = "\n".join(f"- {c.document_id} page {c.page}: {c.quote[:300]!r}" for c in a.rejected_citations[before:])
    pack = llm.structured(
        key="vendor-repair", system=VENDOR_SYSTEM, schema=RawVendorPack,
        prompt=f"Document types: {type_hint()}\n\nThese quotations from your last answer do not exist word for word:\n"
               f"{wrong}\n\nExtract these documents again. Copy unbroken passages.\n{fenced_pages(documents)}")
    for raw in pack.documents:
        if doc := next((d for d in documents if d.id == raw.document_id), None):
            _absorb_document(a, doc, raw)


def _read_turnover_rows(a: Analysis, doc: Document) -> int:
    """Reads 'year ... amount' rows from a confirmed turnover certificate without the model, so that a year the model
    skipped is not reported as missing."""
    if doc.doc_type != DocType.TURNOVER or not doc.type_confirmed:
        return 0
    known = {e.financial_year for e in a.evidence if e.document_id == doc.id and e.kind == "annual_turnover"}
    added = 0
    for page in doc.pages:
        for line in (ln.strip() for ln in page.text.splitlines()):
            years = financial_years_in(line)
            amounts = AMOUNT_ROW.findall(line)
            if len(years) != 1 or len(amounts) != 1 or years[0] in known:
                continue
            fact = RawFact(kind="annual_turnover", label=f"Turnover {years[0]}", page=page.number, quote=line,
                           value_text=amounts[0].strip(), financial_year=years[0], completion_date_text="", description="")
            citation = verify_or_relocate(a.documents, doc.id, page.number, line)
            if citation.verified and (item := build_evidence(doc, fact, citation)):
                item.found_by = "rule"
                a.evidence.append(item)
                known.add(years[0])
                added += 1
    return added


def _absorb_document(a: Analysis, doc: Document, raw) -> None:
    text = " ".join(p.text for p in doc.pages)
    doc.doc_type = raw.document_type
    doc.type_confirmed = confirm_type(doc, raw.document_type)
    if raw.holder_name and contains(text, raw.holder_name):
        doc.holder_name = raw.holder_name.strip()
    a.evidence = [e for e in a.evidence if e.document_id != doc.id]
    for fact in raw.facts:
        citation = verify_or_relocate(a.documents, doc.id, fact.page, fact.quote)
        if not citation.verified:
            a.rejected_citations.append(citation)
            continue
        if item := build_evidence(doc, fact, citation):
            a.evidence.append(item)
    if not any(e.document_id == doc.id for e in a.evidence) and (title := _title_line(doc)):
        a.evidence.append(Evidence(id="", document_id=doc.id, doc_type=doc.doc_type, kind="identity",
                                   label="Document title", citation=title))


def build_evidence(doc: Document, fact, citation: Citation) -> Evidence | None:
    page = doc.pages[citation.page - 1].text
    value = fact.value_text.strip() if fact.value_text and contains(page, fact.value_text) else ""
    item = Evidence(id="", document_id=doc.id, doc_type=doc.doc_type, kind=fact.kind, label=fact.label.strip()[:120],
                    citation=citation, value_text=value)
    if fact.kind == "annual_turnover":
        amount = parse_inr(value) if contains(fact.quote, value) else None
        year = normalise_fy(fact.financial_year)
        if amount is None or not year or year not in financial_years_in(page):
            return None
        if year not in financial_years_in(fact.quote):
            item.notes.append("A turnover figure and its year are not on the same line of the source.")
        if not has_unit(value) and (unit := page_unit(page)):
            amount *= 100_000 if unit == "lakh" else 10_000_000
            item.notes.append(f"The page states figures in {unit}, so the amount was scaled.")
        item.amount_inr, item.financial_year = amount, year
    elif fact.kind == "work_order":
        item.amount_inr = parse_inr(value)
        if fact.completion_date_text and contains(page, fact.completion_date_text):
            item.day = parse_date(fact.completion_date_text)
        if fact.description and contains(page, fact.description):
            item.description = fact.description.strip()
    elif fact.kind == "validity":
        item.day = parse_date(value)
        if item.day is None:
            return None
    elif doc.doc_type == DocType.EMD:
        item.amount_inr = parse_inr(value)
    return item


def _title_line(doc: Document) -> Citation | None:
    pattern = MUST_MATCH.get(doc.doc_type)
    for page in doc.pages:
        for line in page.text.splitlines():
            if pattern and re.search(pattern, line, re.IGNORECASE):
                return Citation(document_id=doc.id, page=page.number, quote=line.strip(), verified=True)
    return None
