"""The final verdict and action plan. Pure functions of verified findings; no model is involved."""
from __future__ import annotations

from collections import Counter

from ..schemas import DOC_LABELS, ActionItem, Analysis, CheckKind, DocType, Readiness, Status, Verdict
from .dates import format_day


def _names(items: list[str], limit: int = 3) -> str:
    shown = items[:limit]
    rest = len(items) - len(shown)
    return ", ".join(shown) + (f" and {rest} more" if rest else "")


def decide(a: Analysis, *, complete: bool = True) -> Readiness:
    mandatory = [r for r in a.requirements if r.mandatory]
    status = {f.requirement_id: f.status for f in a.findings}
    group = lambda s: [r.title for r in mandatory if status.get(r.id, Status.PENDING) == s]  # noqa: E731
    failed, absent = group(Status.NOT_MET), group(Status.MISSING)
    review = group(Status.REVIEW) + group(Status.PENDING)
    due = a.key_date("bid_submission")
    unread_tender = [d for d in a.documents if d.role == "tender" and d.unreadable_pages]
    failed_checks = [c for c in a.integrity if c.outcome == "fail"]

    reasons: list[str] = []
    if due and due.day < a.as_of:
        reasons.append(f"The bid closing date, {format_day(due.day)}, has passed.")
    if failed:
        reasons.append(f"Mandatory criteria not met: {_names(failed)}.")
    blocked = bool(reasons)
    if absent:
        reasons.append(f"Mandatory evidence not found in the upload: {_names(absent)}.")
    if review:
        reasons.append(f"Mandatory clauses a person must judge: {_names(review)}.")
    if unread_tender:
        reasons.append("Some tender pages could not be read, so requirements may be missing from this list.")
    if a.coverage.unmapped:
        n = len(a.coverage.unmapped)
        reasons.append(f"{n} sentence{'s' * (n != 1)} about bidder duties could not be linked to a requirement.")
    if failed_checks:
        reasons.append(f"Identity check failed: {_names([c.title for c in failed_checks])}.")
    if not due:
        reasons.append("The bid closing date could not be verified, so document validity needs a manual check.")
    if not mandatory:
        reasons.append("No mandatory requirement was found. Check that the right tender was uploaded.")
    if not complete:
        reasons.append("The analysis did not finish, so unassessed clauses are listed for review.")

    if blocked:
        verdict, headline = Verdict.DONT_BID, "Not ready to bid on the current evidence"
    elif reasons:
        verdict, headline = Verdict.REVIEW, "A person needs to settle some points before you bid"
    else:
        verdict, headline = Verdict.BID, "Potentially ready: every mandatory requirement has verified evidence"
        reasons.append(f"All {len(mandatory)} mandatory requirements are supported by verified evidence.")
    return Readiness(
        verdict=verdict, headline=headline, reasons=reasons, mandatory_total=len(mandatory),
        mandatory_supported=len(group(Status.SUPPORTED)), complete=complete,
        counts=dict(Counter(str(status.get(r.id, Status.PENDING)) for r in a.requirements)))


def action_plan(a: Analysis) -> list[ActionItem]:
    due, query = a.key_date("bid_submission"), a.key_date("query_deadline")
    query_open = query if query and query.day >= a.as_of else None
    items: list[ActionItem] = []

    def add(kind, title, detail, rid=None, when=None, label=""):
        items.append(ActionItem(id=f"A{len(items) + 1}", kind=kind, title=title, detail=detail, requirement_id=rid,
                                due=when.day if when else None, due_label=label if when else ""))

    questions = {x.requirement_id: x for x in a.ambiguities if not x.resolved}
    ordered = sorted(a.requirements, key=lambda r: not r.mandatory)
    for r in ordered:
        f = a.finding(r.id)
        if not f or f.status != Status.NOT_MET:
            continue
        if r.check == CheckKind.TURNOVER:
            add("blocker" if r.mandatory else "review", f"Resolve the turnover shortfall ({r.clause or r.title})",
                f"{f.explanation} More paperwork cannot fix this. Ask the authority whether this tender allows any "
                "relaxation, and do not spend on bid preparation until it replies.", r.id, query_open,
                "pre-bid query deadline")
        else:
            add("blocker" if r.mandatory else "review", f"Fix: {r.title}", f"{f.explanation} Renew or replace the "
                "document, then run this check again.", r.id, due, "bid closing date")
    for r in ordered:
        f = a.finding(r.id)
        if f and f.status == Status.MISSING:
            what = " or ".join(DOC_LABELS[t] for t in r.required_documents if t != DocType.OTHER) or r.title
            if r.mandatory:
                add("obtain", f"Obtain: {what}", f"{f.explanation} Clause {r.clause or r.id} makes it mandatory.",
                    r.id, due, "bid closing date")
            else:
                add("prepare", f"Optional: {r.title}", "The tender calls this desirable, not mandatory. Add proof if "
                    "you have it.", r.id, due, "bid closing date")
    for r in ordered:
        f = a.finding(r.id)
        if r.id in questions:
            add("clarify", f"Ask the authority about clause {r.clause or r.title}", questions[r.id].question, r.id,
                query_open, "pre-bid query deadline")
        elif f and not r.mandatory and f.status == Status.REVIEW:
            add("prepare", f"Optional: {r.title}", f"The tender calls this desirable, not mandatory. {f.explanation}", r.id, due,
                "bid closing date")
        elif f and r.mandatory and f.status in {Status.REVIEW, Status.PENDING}:
            add("review", f"Check by hand: {r.title}", f.explanation or "This clause was not assessed.", r.id, due,
                "bid closing date")
    for c in a.coverage.unmapped[:5]:
        add("review", f"Read page {c.page} of the tender by hand", f"This sentence was not linked to a requirement: "
            f"\u201c{c.quote[:220]}\u201d")
    for c in a.integrity:
        if c.outcome != "pass":
            add("review", c.title, c.detail)
    if a.readiness and a.readiness.verdict == Verdict.BID:
        add("prepare", "Assemble the technical bid", "Attach the cited documents in clause order. Check the authority's "
            "website for new corrigenda first.", None, due, "bid closing date")
    items.sort(key=lambda x: x.kind == "prepare")  # optional steps never come before required ones
    return [x.model_copy(update={"id": f"A{n}"}) for n, x in enumerate(items, 1)]


def clarification_letter(a: Analysis) -> str:
    """A draft for the vendor to review and send. Uses only verified clauses and the recorded questions."""
    points: list[str] = []
    for x in a.ambiguities:
        r = a.requirement(x.requirement_id)
        if r and not x.resolved:
            points.append(f"Clause {r.clause or r.title} (page {r.citation.page}): {x.question}")
    for r in a.requirements:
        f = a.finding(r.id)
        if f and r.mandatory and f.status == Status.NOT_MET and r.check == CheckKind.TURNOVER:
            points.append(f"Clause {r.clause or r.title} (page {r.citation.page}): Please confirm whether any relaxation "
                          "of the turnover criterion is available to micro and small enterprises under this tender.")
    if not points:
        return ""
    numbered = "\n\n".join(f"{i}. {p}" for i, p in enumerate(points, 1))
    return (f"To: {a.authority or 'The Tender Inviting Authority'}\n"
            f"Subject: Pre-bid clarification - Tender {a.tender_number or a.tender_title}\n\n"
            "Sir/Madam,\n\nWe are reviewing the above tender and request clarification on the following:\n\n"
            f"{numbered}\n\nWe request a written reply or corrigendum before the bid closing date.\n\n"
            f"Yours faithfully,\n{a.vendor_name or '[Your business name]'}")
