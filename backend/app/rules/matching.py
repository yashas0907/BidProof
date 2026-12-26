"""Deterministic evaluation of one requirement against verified evidence.

The model proposes which evidence belongs to a requirement. This module decides the status. A model assessment can
make a result more cautious, but it can never turn a failed or unproven check into a pass.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..schemas import (
    DOC_LABELS,
    Analysis,
    CheckKind,
    DocType,
    Evidence,
    Finding,
    Measure,
    Requirement,
    Status,
)
from .dates import financial_years_in, format_day, last_financial_years
from .integrity import same_name
from .money import format_inr

EXPIRING = {DocType.ISO, DocType.ELECTRICAL_LICENCE, DocType.TRADE_LICENCE, DocType.SOLVENCY, DocType.OEM}


@dataclass
class Decision:
    finding: Finding
    rejected: str = ""  # a reason the proposal was refused, returned to the agent so it can correct itself
    notes: list[str] = field(default_factory=list)


def _labels(types: list[DocType]) -> str:
    return " or ".join(DOC_LABELS[t] for t in types) or "the required evidence"


def _finding(req: Requirement, status: Status, basis: str, why: str, used: list[Evidence], calc: str = "",
             measure: Measure | None = None) -> Finding:
    return Finding(requirement_id=req.id, status=status, basis=basis, explanation=why, computation=calc, measure=measure,
                   evidence_ids=[e.id for e in used])


def missing(a: Analysis, req: Requirement, searched: list[str]) -> Finding:
    """No evidence was found. An unreadable page means we cannot say that, so it goes to a person instead."""
    unreadable = [d for d in a.documents if d.role == "vendor" and d.unreadable_pages]
    what = _labels(req.required_documents)
    if present := documents_on_hand(a, req):
        f = _finding(req, Status.REVIEW, "rule", f"{', '.join(d.filename for d in present)} was uploaded, but nothing in "
                     "it could be verified against this clause. Check it by hand.", [])
    elif unreadable:
        pages = "; ".join(f"{d.filename} page {', '.join(map(str, d.unreadable_pages))}" for d in unreadable)
        f = _finding(req, Status.REVIEW, "rule", f"No readable page shows {what}, but some pages could not be read "
                     f"({pages}). Check them by hand before treating this as missing.", [])
    else:
        f = _finding(req, Status.MISSING, "rule", f"{what[0].upper()}{what[1:]} was not found in the uploaded "
                     "documents. It may exist but was not provided.", [])
    f.searched_for = searched
    return f


def documents_on_hand(a: Analysis, req: Requirement) -> list:
    """Uploaded documents of a type this clause accepts. While one exists, the evidence is not 'missing'."""
    wanted = set(req.required_documents) - {DocType.OTHER}
    if req.check == CheckKind.EXPERIENCE:
        wanted.add(DocType.WORK_ORDER)
    if req.check == CheckKind.TURNOVER:
        wanted |= {DocType.TURNOVER, DocType.FINANCIALS}
    return [d for d in a.documents if d.role == "vendor" and d.doc_type in wanted]


def evaluate(a: Analysis, req: Requirement, evidence: list[Evidence], ai_says: str) -> Decision:
    if not req.citation.verified:
        return Decision(_finding(req, Status.REVIEW, "rule", "The wording of this clause could not be verified "
                                 "against the tender, so no conclusion is drawn from it.", evidence))
    foreign = [e for e in evidence if (d := a.document(e.document_id)) and d.holder_name and a.vendor_name
               and not same_name(d.holder_name, a.vendor_name)]
    decision = {
        CheckKind.TURNOVER: _turnover, CheckKind.DOCUMENT: _document, CheckKind.EXPERIENCE: _experience,
        CheckKind.BID_SECURITY: _bid_security, CheckKind.QUALITATIVE: _qualitative,
    }[req.check](a, req, evidence, ai_says)
    f = decision.finding
    f.overruled = ai_says == "supports" and f.status in {Status.NOT_MET, Status.MISSING}
    if foreign and f.status == Status.SUPPORTED:
        f.status = Status.REVIEW
        f.explanation += (f" However, {a.document(foreign[0].document_id).filename} names a different business "
                          f"({a.document(foreign[0].document_id).holder_name}).")
    if f.status == Status.SUPPORTED and req.extraction_notes:
        f.status = Status.REVIEW
        f.explanation += " Part of the clause could not be read reliably: " + " ".join(req.extraction_notes)
    if f.status == Status.SUPPORTED and ai_says in {"contradicts", "unclear", "partial"}:
        f.status = Status.REVIEW
        f.explanation += " The rule passed, but the agent raised a doubt, so a person should confirm it."
    return decision


def _turnover(a: Analysis, req: Requirement, evidence: list[Evidence], ai_says: str) -> Decision:
    facts = [e for e in evidence if e.kind == "annual_turnover" and e.amount_inr is not None and e.financial_year]
    if not facts:
        return Decision(_finding(req, Status.REVIEW, "rule", "The matched evidence contains no year-wise turnover "
                                 "figure that could be verified.", evidence),
                        rejected="Match annual_turnover evidence items, which carry the yearly amounts.")
    if req.threshold_inr is None:
        return Decision(_finding(req, Status.REVIEW, "rule", "The turnover threshold could not be read reliably "
                                 "from the clause.", facts))
    if not req.financial_years and not req.years_count:
        return Decision(_finding(req, Status.REVIEW, "rule", "The clause does not clearly state which years the "
                                 "turnover must cover.", facts))
    due = a.key_date("bid_submission")
    count = len(req.financial_years) or req.years_count
    years = req.financial_years or last_financial_years(due.day if due else a.as_of, count)
    by_year: dict[str, Evidence] = {}
    for e in facts:
        other = by_year.setdefault(e.financial_year, e)
        if other.amount_inr != e.amount_inr:
            return Decision(_finding(req, Status.REVIEW, "rule", f"Two documents give different turnover for "
                                     f"{e.financial_year}: {format_inr(other.amount_inr)} and "
                                     f"{format_inr(e.amount_inr)}.", [other, e]))
    absent = [y for y in years if y not in by_year]
    if absent:
        available = [e.id for e in a.evidence if e.kind == "annual_turnover" and e.financial_year in absent]
        if available:
            return Decision(_finding(req, Status.PENDING, "none", "", facts), rejected="Turnover for "
                            f"{', '.join(absent)} exists in the pack. Match {', '.join(available)} as well.")
        mentioned = [y for y in absent if any(y in financial_years_in(p.text) for d in documents_on_hand(a, req)
                                              for p in d.pages)]
        if mentioned:
            return Decision(_finding(req, Status.REVIEW, "rule", f"The documents mention {', '.join(mentioned)}, but the "
                                     "turnover for that period could not be read reliably. Check the figure by hand.", facts))
        return Decision(_finding(req, Status.MISSING, "rule", f"Turnover for {', '.join(absent)} was not found in "
                                 "the uploaded documents, so the average cannot be calculated.", facts))
    used = [by_year[y] for y in years]
    total = sum(e.amount_inr for e in used)
    average, need = total / len(used), req.threshold_inr
    calc = (f"({' + '.join(format_inr(e.amount_inr) for e in used)}) ÷ {len(used)} = {format_inr(round(average))}")
    if any(e.notes for e in used):
        return Decision(_finding(req, Status.REVIEW, "rule", "The figures need a manual check: "
                                 + " ".join(sorted({n for e in used for n in e.notes})), used, calc))
    gap = need - average
    measure = Measure(unit="inr", have=round(average), need=need, have_text=f"{format_inr(round(average))} average",
                      need_text=f"{format_inr(need)} required",
                      gap_text=f"{format_inr(round(abs(gap)))} {'short' if gap > 0 else 'above the limit'}" if gap else "Exactly the limit")
    if average >= need:
        return Decision(_finding(req, Status.SUPPORTED, "rule", f"Average turnover of {format_inr(round(average))} "
                                 f"meets the required {format_inr(need)}.", used, f"{calc} ≥ {format_inr(need)}", measure))
    return Decision(_finding(req, Status.NOT_MET, "rule", f"Average turnover of {format_inr(round(average))} is "
                             f"{format_inr(round(gap))} ({gap / need:.0%}) below the required {format_inr(need)}.",
                             used, f"{calc} < {format_inr(need)}", measure))


def _document(a: Analysis, req: Requirement, evidence: list[Evidence], ai_says: str) -> Decision:
    if not req.required_documents or req.required_documents == [DocType.OTHER]:
        return _qualitative(a, req, evidence, ai_says)
    good = [e for e in evidence if e.doc_type in req.required_documents]
    if not good:
        got = sorted({DOC_LABELS[e.doc_type] for e in evidence})
        return Decision(_finding(req, Status.PENDING, "none", "", evidence),
                        rejected=f"This clause needs {_labels(req.required_documents)}. The proposed evidence is "
                        f"{', '.join(got) or 'empty'}, which does not satisfy it.")
    doc = a.document(good[0].document_id)
    if not doc or not doc.type_confirmed:
        return Decision(_finding(req, Status.REVIEW, "rule", f"{doc.filename if doc else 'The document'} does not "
                                 "contain the wording expected of this document type.", good))
    label = DOC_LABELS[good[0].doc_type]
    validity = next((e for e in a.evidence if e.document_id == doc.id and e.kind == "validity" and e.day), None)
    due = a.key_date("bid_submission")
    if validity and due:
        used = [*good, validity] if validity not in good else good
        calc = f"Valid until {format_day(validity.day)}; bids close {format_day(due.day)}"
        days = abs((due.day - validity.day).days)
        measure = Measure(unit="days", have=(validity.day - a.as_of).days, need=(due.day - a.as_of).days,
                          have_text=f"Valid until {format_day(validity.day)}", need_text=f"Bids close {format_day(due.day)}",
                          gap_text=f"{days} day{'s' * (days != 1)} {'short' if validity.day < due.day else 'to spare'}" if days else "Valid to the day")
        if validity.day < due.day:
            status = Status.NOT_MET if req.must_be_valid else Status.REVIEW
            return Decision(_finding(req, status, "rule", f"The {label} expires on {format_day(validity.day)}, "
                                     f"{days} day{'s' * (days != 1)} before bids close on {format_day(due.day)}.",
                                     used, calc, measure))
        return Decision(_finding(req, Status.SUPPORTED, "rule", f"The {label} was found and is valid past the bid "
                                 "closing date.", used, calc, measure))
    if req.must_be_valid and good[0].doc_type in EXPIRING:
        gap = "its expiry date was not found" if not validity else "the tender's closing date was not found"
        return Decision(_finding(req, Status.REVIEW, "rule", f"The {label} was found, but {gap}, so its validity "
                                 "could not be checked.", good))
    return Decision(_finding(req, Status.SUPPORTED, "rule", f"The {label} was found and its text confirms the "
                             "document type.", good))


def _experience(a: Analysis, req: Requirement, evidence: list[Evidence], ai_says: str) -> Decision:
    orders = [e for e in evidence if e.kind == "work_order"]
    if not orders:
        return Decision(_finding(req, Status.PENDING, "none", "", evidence),
                        rejected="Match work_order evidence items for an experience clause, or report none.")
    if not req.min_count:
        return Decision(_finding(req, Status.REVIEW, "rule", f"{len(orders)} completed order{'s' * (len(orders) != 1)} found, but the "
                                 "clause does not state how many, of what value or since when. Whether they are "
                                 "enough is a judgement for the tender authority.", orders))
    passed, failed = [], []
    for e in orders:
        problems = []
        if req.threshold_inr is not None and (e.amount_inr or 0) < req.threshold_inr:
            problems.append(f"value {format_inr(e.amount_inr) if e.amount_inr else 'unknown'}")
        if req.completed_after and (e.day is None or e.day < req.completed_after):
            problems.append(f"completed {format_day(e.day) if e.day else 'on an unknown date'}")
        (failed if problems else passed).append((e, problems))
    limits = [f"at least {format_inr(req.threshold_inr)}" if req.threshold_inr is not None else "",
              f"completed on or after {format_day(req.completed_after)}" if req.completed_after else ""]
    rule = " and ".join(x for x in limits if x) or "any value"
    calc = f"{len(passed)} of {len(orders)} orders qualify ({rule}); {req.min_count} needed"
    if len(passed) >= req.min_count:
        return Decision(_finding(req, Status.SUPPORTED, "rule_and_ai", f"{len(passed)} completed orders meet the "
                                 "stated value and date limits. The agent judged the supplies relevant to the clause.",
                                 [e for e, _ in passed], calc))
    unmatched = [e.id for e in a.evidence if e.kind == "work_order" and e not in orders]
    if unmatched:
        return Decision(_finding(req, Status.PENDING, "none", "", orders), rejected=f"Only {len(passed)} matched "
                        f"orders qualify. Also consider {', '.join(unmatched)} before concluding.")
    detail = "; ".join(f"{e.label}: {', '.join(p)}" for e, p in failed)
    return Decision(_finding(req, Status.MISSING, "rule", f"The uploaded orders prove {len(passed)} of the "
                             f"{req.min_count} required. {detail}. Other qualifying orders may exist.", orders, calc))


def _udyam_size(text: str) -> str | None:
    """Micro or small, only when the certificate says so. The ministry's own name contains all three words."""
    text = re.sub(r"micro,?\s+small,?\s*(?:and|&)\s*medium", " ", re.sub(r"\s+", " ", text))
    if m := re.search(r"type of enterprise\W{0,10}(micro|small|medium)", text):
        return m[1] if m[1] != "medium" else None
    sizes = set(re.findall(r"\b(micro|small|medium)\b", text))
    return sizes.pop() if len(sizes) == 1 and "medium" not in sizes else None


def _bid_security(a: Analysis, req: Requirement, evidence: list[Evidence], ai_says: str) -> Decision:
    if req.exemption and req.exemption.verified and req.exemption_document:
        proof = [e for e in evidence if e.doc_type == req.exemption_document]
        if proof:
            doc = a.document(proof[0].document_id)
            text = " ".join(p.text for p in doc.pages).lower()
            if not doc.type_confirmed:
                return Decision(_finding(req, Status.REVIEW, "rule", f"{doc.filename} could not be confirmed as the "
                                         "document this exemption needs.", proof))
            clause = req.exemption.quote.lower()
            if req.exemption_document == DocType.UDYAM and "small" in clause and "medium" not in clause:
                size = _udyam_size(text)
                if not size:
                    return Decision(_finding(req, Status.REVIEW, "rule", "The exemption covers micro and small "
                                             "enterprises, and the certificate does not clearly show that size.", proof))
                return Decision(_finding(req, Status.SUPPORTED, "rule", "No deposit appears to be needed: the tender "
                                         f"exempts micro and small enterprises, and the {DOC_LABELS[DocType.UDYAM]} "
                                         f"shows a {size} enterprise.", proof,
                                         f"Exemption on page {req.exemption.page} applies to: {size} enterprise"))
            return Decision(_finding(req, Status.SUPPORTED, "rule", "The tender's exemption applies based on the "
                                     f"{DOC_LABELS[req.exemption_document]}.", proof))
    proof = [e for e in evidence if e.doc_type == DocType.EMD]
    if proof:
        paid = next((e for e in proof if e.amount_inr), None)
        if req.threshold_inr is not None and paid and paid.amount_inr < req.threshold_inr:
            return Decision(_finding(req, Status.NOT_MET, "rule", f"The bid security is "
                                     f"{format_inr(paid.amount_inr)}, below the required "
                                     f"{format_inr(req.threshold_inr)}.", proof))
        if req.threshold_inr is not None and not paid:
            return Decision(_finding(req, Status.REVIEW, "rule", "Bid security proof was found, but its amount could "
                                     "not be read.", proof))
        return Decision(_finding(req, Status.SUPPORTED, "rule", "Bid security for the required amount was found.", proof))
    needed = _labels([DocType.EMD, *([req.exemption_document] if req.exemption_document else [])])
    return Decision(_finding(req, Status.PENDING, "none", "", evidence), rejected=f"This clause needs {needed}.")


def _qualitative(a: Analysis, req: Requirement, evidence: list[Evidence], ai_says: str) -> Decision:
    """AI judgement alone never marks a clause as supported. It can only point a person to the right passage."""
    if ai_says == "supports" and evidence:
        return Decision(_finding(req, Status.REVIEW, "ai", "The agent thinks the quoted evidence supports this clause, but "
                                 "no fixed rule can confirm it. Read both passages and decide.", evidence))
    return Decision(_finding(req, Status.REVIEW, "ai", "This clause needs interpretation, and the evidence does not "
                             "settle it.", evidence))
