"""The agent's tools. Each one does real work on the uploaded documents and returns a compact result.

The gates live here: the agent can propose, but it cannot report evidence as missing without searching, cannot use a
quotation that fails verification, and cannot finish while a mandatory clause is unresolved.
"""
from __future__ import annotations

from collections.abc import Callable
from typing import Any

from ..documents.citations import FAILURE_TEXT, attach_boxes, verify_citation
from ..documents.search import search
from ..llm.base import LLM, ToolSpec
from ..rules import matching
from ..rules.coverage import audit
from ..rules.integrity import run_integrity_checks
from ..schemas import DOC_LABELS, Ambiguity, Analysis, Finding, PlanStep, Requirement, Status
from .extraction import extract_tender, extract_vendor

_STR = {"type": "string"}
_IDS = {"type": "array", "items": _STR}
_REASON = {"type": "string", "description": "One short sentence for the business owner: why you are doing this now"}


def _spec(name: str, description: str, properties: dict, required: list[str] | None = None) -> ToolSpec:
    return ToolSpec(name, description, {"type": "object", "properties": properties,
                                       "required": required if required is not None else list(properties)})


WORK_TOOLS = [
    "extract_tender_requirements", "extract_vendor_evidence", "search_vendor_documents", "match_evidence_to_requirement",
    "verify_evidence_citation", "check_mandatory_conditions", "identify_ambiguity", "generate_compliance_report",
]
SPECS = [
    _spec("record_plan", "Record what you understood and the steps you intend to take. Call this first.", {
        "understanding": {"type": "string", "description": "One or two sentences on the goal and the files"},
        "steps": {"type": "array", "minItems": 5, "maxItems": 8, "description": "The whole run, from reading to the final report",
                  "items": {"type": "object", "properties": {
            "goal": _STR, "tool": {"type": "string", "enum": WORK_TOOLS}}, "required": ["goal", "tool"]}}}),
    _spec("extract_tender_requirements", "Read the tender files and return structured, citation-checked requirements.",
          {"document_ids": _IDS, "reason": _REASON}),
    _spec("extract_vendor_evidence", "Read vendor files and return structured, citation-checked evidence items.",
          {"document_ids": _IDS, "reason": _REASON}),
    _spec("search_vendor_documents", "Keyword search across every vendor page. Returns verbatim snippets with pages.",
          {"requirement_id": _STR, "query": _STR, "reason": _REASON}),
    _spec("match_evidence_to_requirement", "Propose which evidence belongs to a requirement. Rules then decide the status.", {
        "requirement_id": _STR, "evidence_ids": _IDS,
        "assessment": {"type": "string", "enum": ["supports", "partial", "contradicts", "unclear", "none"]},
        "reason": {"type": "string", "description": "One sentence: what the evidence shows about this clause"}}),
    _spec("verify_evidence_citation", "Check again that the quotations behind these evidence items are on their cited pages.",
          {"evidence_ids": _IDS, "reason": _REASON}),
    _spec("check_mandatory_conditions", "Run every deterministic check and list what is still outstanding.",
          {"reason": _REASON}),
    _spec("identify_ambiguity", "Flag a clause no bidder could apply consistently, or clear it by citing a definition.", {
        "requirement_id": _STR,
        "ambiguous": {"type": "boolean", "description": "False only if the tender defines the terms; then cite where"},
        "phrases": {**_IDS, "description": "The unclear words, copied exactly from the clause"},
        "explanation": {"type": "string", "description": "One sentence: why the clause cannot be applied as written"},
        "question": {"type": "string", "description": "Precise question for the tender authority"},
        "definition_document_id": _STR, "definition_page": {"type": "integer"}, "definition_quote": _STR},
        ["requirement_id", "ambiguous", "phrases", "explanation", "question"]),
    _spec("generate_compliance_report", "Finish the run. Refused while anything mandatory is unresolved.",
          {"reason": _REASON}),
]
PHASE = {
    "record_plan": "plan", "verify_evidence_citation": "verify", "check_mandatory_conditions": "verify",
    "generate_compliance_report": "report",
}
STATUS_TEXT = {Status.SUPPORTED: "Supported", Status.NOT_MET: "Not met", Status.MISSING: "Evidence missing",
               Status.REVIEW: "Needs review", Status.PENDING: "Not settled"}


class Outcome(dict):
    """A tool result for the model, plus the summary shown in the trace."""

    def __init__(self, data: dict, *, title: str, detail: str = "", outcome: str = "ok", rids: list[str] | None = None,
                 done: bool = False, status: Status | None = None, overruled: bool = False):
        super().__init__(data)
        self.status, self.overruled = status, overruled
        self.title, self.detail, self.outcome, self.rids, self.done = title, detail, outcome, rids or [], done


class Toolbox:
    def __init__(self, a: Analysis, llm: LLM):
        self.a, self.llm = a, llm
        self.searches: dict[str, list[str]] = {}
        self.verified_ids: set[str] = set()
        self.tender_read = self.vendor_read = False
        self.checks_run = False

    def run(self, name: str, args: dict[str, Any]) -> Outcome:
        handler: Callable[..., Outcome] | None = getattr(self, f"_t_{name}", None)
        if handler is None:
            return self._refuse(f"There is no tool called {name}.")
        return handler(args)

    @staticmethod
    def _refuse(message: str, *, title: str = "", rids: list[str] | None = None, outcome: str = "rejected") -> Outcome:
        return Outcome({"error": message}, title=title or "Call refused", detail=message, outcome=outcome, rids=rids)

    def _requirement(self, args: dict) -> Requirement | None:
        return self.a.requirement(str(args.get("requirement_id", "")).strip())

    def _unknown_requirement(self, args: dict) -> Outcome:
        known = ", ".join(r.id for r in self.a.requirements) or "none yet; extract the tender first"
        return self._refuse(f"Unknown requirement {args.get('requirement_id')!r}. Known: {known}.")

    # --- plan and extraction ---

    def _t_record_plan(self, args: dict) -> Outcome:
        steps = [PlanStep(goal=str(s.get("goal", ""))[:200], tool=s["tool"]) for s in args.get("steps") or []
                 if isinstance(s, dict) and s.get("tool") in WORK_TOOLS]
        if not steps:
            return self._refuse("A plan needs at least one step that uses a known tool.")
        self.a.plan = steps
        return Outcome({"recorded": len(steps)}, title=f"Planned {len(steps)} steps",
                       detail=str(args.get("understanding", ""))[:400])

    def _t_extract_tender_requirements(self, args: dict) -> Outcome:
        if self.tender_read:
            return self._refuse("The tender has already been read. Use the requirements you have.")
        docs = [d for d in self.a.documents if d.role == "tender"]  # always all: a skipped corrigendum changes the rules
        stats = extract_tender(self.a, self.llm, docs)
        self.a.findings = [Finding(requirement_id=r.id) for r in self.a.requirements]
        self.a.coverage = audit(self.a.documents, self.a.requirements)
        self.tender_read = True
        for r in self.a.requirements:
            for c in (r.citation, r.exemption, r.amends):
                if c:
                    attach_boxes(self.a.documents, c)
        for k in self.a.key_dates:
            attach_boxes(self.a.documents, k.citation)
        mandatory = sum(r.mandatory for r in self.a.requirements)
        detail = f"{mandatory} mandatory, {stats['requirements'] - mandatory} desirable. "
        detail += f"{stats['requirements'] - stats['unverified']} of {stats['requirements']} quotations found on the cited page."
        if stats["relocated"]:
            detail += f" {stats['relocated']} page number(s) corrected by the verifier."
        data = {"key_dates": [{"kind": k.kind, "date": k.day.isoformat()} for k in self.a.key_dates],
                "requirements": [self._req_view(r) for r in self.a.requirements],
                "sentences_not_linked_to_a_requirement": [f"page {c.page}: {c.quote[:200]}" for c in self.a.coverage.unmapped]}
        return Outcome(data, title=f"Extracted {stats['requirements']} requirements", detail=detail)

    @staticmethod
    def _req_view(r: Requirement) -> dict:
        view = {"id": r.id, "clause": r.clause, "title": r.title, "mandatory": r.mandatory, "check": r.check.value,
                "text": r.citation.quote, "needs_one_of": [t.value for t in r.required_documents]}
        if r.vague_terms:
            view["undefined_terms_to_resolve"] = r.vague_terms
        if r.exemption_document:
            view["exempt_if_vendor_has"] = r.exemption_document.value
        if r.amends:
            view["note"] = "This wording comes from a corrigendum and replaces the original clause."
        return view

    def _t_extract_vendor_evidence(self, args: dict) -> Outcome:
        if self.vendor_read:
            return self._refuse("The vendor documents have already been read. Use the evidence you have, or search.")
        docs = [d for d in self.a.documents if d.role == "vendor"]
        stats = extract_vendor(self.a, self.llm, docs)
        self.vendor_read = True
        self.a.integrity = run_integrity_checks(self.a.documents)
        detail = f"From {len(docs)} documents issued to {self.a.vendor_name or 'an unnamed business'}."
        if stats["rejected"]:
            detail += f" {stats['rejected']} quotation(s) rejected because they are not in the document."
        if stats["added_by_rule"]:
            detail += f" {stats['added_by_rule']} turnover figure(s) the model skipped were read by rule."
        data = {"vendor_name": self.a.vendor_name, "evidence": [
            {k: v for k, v in {
                "id": e.id, "document_id": e.document_id, "type": e.doc_type.value, "kind": e.kind, "label": e.label,
                "value": e.value_text, "financial_year": e.financial_year, "date": e.day.isoformat() if e.day else "",
                "description": e.description}.items() if v} for e in self.a.evidence],
            "documents_without_evidence": [d.filename for d in docs if not any(e.document_id == d.id for e in self.a.evidence)],
            "unreadable_pages": [f"{d.id} page {p}" for d in docs for p in d.unreadable_pages]}
        return Outcome(data, title=f"Extracted {stats['evidence']} evidence items", detail=detail)

    # --- working on one requirement ---

    def _t_search_vendor_documents(self, args: dict) -> Outcome:
        if not (req := self._requirement(args)):
            return self._unknown_requirement(args)
        query = str(args.get("query", "")).strip()[:120]
        if not query:
            return self._refuse("The search query is empty.", rids=[req.id])
        docs = [d for d in self.a.documents if d.role == "vendor"]
        hits = search(docs, query)
        self.searches.setdefault(req.id, []).append(query)
        by_doc = {(e.document_id, e.citation.page): e for e in reversed(self.a.evidence)}
        data = {"hits": [{"document_id": h["document_id"], "page": h["page"], "text": h["snippet"],
                          "document_type": t.value if (t := self.a.document(h["document_id"]).doc_type) else "unknown",
                          "evidence_id": e.id if (e := by_doc.get((h["document_id"], h["page"]))) else None} for h in hits],
                "pages_searched": sum(p.state == "readable" for d in docs for p in d.pages),
                "unreadable_pages": sum(len(d.unreadable_pages) for d in docs)}
        names = list(dict.fromkeys(h["filename"] for h in hits))
        detail = f"Closest pages: {', '.join(names[:3])}." if names else "No page contains these words."
        return Outcome(data, title=f"Searched for “{query}”", detail=detail, rids=[req.id])

    def _t_match_evidence_to_requirement(self, args: dict) -> Outcome:
        if not (req := self._requirement(args)):
            return self._unknown_requirement(args)
        name = req.title
        ids = list(dict.fromkeys(str(i).strip() for i in args.get("evidence_ids") or []))
        unknown = [i for i in ids if not self.a.evidence_item(i)]
        if unknown:
            return self._refuse(f"Evidence {', '.join(unknown)} does not exist.", title=f"Refused a match for {name}", rids=[req.id])
        items = [self.a.evidence_item(i) for i in ids]
        assessment = args.get("assessment", "unclear")
        if not self.vendor_read:
            return self._refuse("Extract the vendor evidence before matching.", rids=[req.id])
        if assessment == "none" or not items:
            if not self.searches.get(req.id):
                return self._refuse(f"Search the vendor documents for {req.id} before reporting that nothing was found.",
                                    title=f"Refused “not found” for {name}", rids=[req.id], outcome="blocked")
            held = {d.id for d in matching.documents_on_hand(self.a, req)}
            usable = [e.id for e in self.a.evidence if e.document_id in held]
            if usable:
                return self._refuse(f"The vendor did upload this kind of document. Assess {', '.join(usable)} instead.",
                                    title=f"Refused “not found” for {name}", rids=[req.id])
            finding = matching.missing(self.a, req, self.searches[req.id])
        else:
            decision = matching.evaluate(self.a, req, items, assessment)
            if decision.rejected:
                return self._refuse(decision.rejected, title=f"Refused a match for {name}", rids=[req.id])
            finding = decision.finding
        finding.ai_rationale = str(args.get("reason", ""))[:400]
        finding.searched_for = self.searches.get(req.id, [])
        self._store(finding)
        detail = finding.explanation + (f" {finding.computation}." if finding.computation else "")
        return Outcome({"requirement_id": req.id, "status": finding.status.value, "decided_by": finding.basis,
                        "explanation": finding.explanation, "computation": finding.computation,
                        **({"note": "The rules overruled your assessment."} if finding.overruled else {})},
                       title=f"{name}: {STATUS_TEXT[finding.status]}", detail=detail, rids=[req.id], status=finding.status,
                       overruled=finding.overruled)

    def _store(self, finding: Finding) -> None:
        if any(x.requirement_id == finding.requirement_id and not x.resolved for x in self.a.ambiguities):
            _hold_for_review(finding)
        self.a.findings = [finding if f.requirement_id == finding.requirement_id else f for f in self.a.findings]

    def _t_identify_ambiguity(self, args: dict) -> Outcome:
        if not (req := self._requirement(args)):
            return self._unknown_requirement(args)
        clause = " ".join(req.citation.quote.lower().split())
        phrases = [p for p in dict.fromkeys(str(p).strip() for p in args.get("phrases") or [])
                   if p and " ".join(p.lower().split()) in clause]
        if not phrases:
            return self._refuse("None of those phrases appear in the clause. Copy them exactly.",
                                title=f"Refused an ambiguity flag on {req.title}", rids=[req.id])
        self.a.ambiguities = [x for x in self.a.ambiguities if x.requirement_id != req.id]
        entry = Ambiguity(requirement_id=req.id, phrases=phrases, explanation=str(args.get("explanation", ""))[:400],
                          question=str(args.get("question", ""))[:500])
        if args.get("ambiguous") is False:
            cite = verify_citation(self.a.documents, str(args.get("definition_document_id") or ""),
                                   int(args.get("definition_page") or 0), str(args.get("definition_quote") or ""))
            doc = self.a.document(cite.document_id)
            if not cite.verified or not doc or doc.role != "tender":
                return self._refuse("To clear a clause, quote the exact definition from a tender document.",
                                    title=f"Refused to clear {req.title}", rids=[req.id], outcome="blocked")
            attach_boxes(self.a.documents, cite)
            entry.resolved, entry.definition = True, cite
            self.a.ambiguities.append(entry)
            return Outcome({"resolved": True}, title=f"Clause clarified: {req.title}", detail=f"Defined on page {cite.page}.",
                           rids=[req.id])
        self.a.ambiguities.append(entry)
        if (f := self.a.finding(req.id)) and f.status != Status.PENDING:
            _hold_for_review(f)
        quoted = ", ".join(f"“{p}”" for p in phrases)
        return Outcome({"flagged": True}, title=f"Unclear clause: {req.title}", detail=f"{quoted}. {entry.explanation}",
                       rids=[req.id], status=Status.REVIEW)

    # --- verification and finish ---

    def _t_verify_evidence_citation(self, args: dict) -> Outcome:
        ids = list(dict.fromkeys(str(i).strip() for i in args.get("evidence_ids") or []))
        items = [e for i in ids if (e := self.a.evidence_item(i))]
        if not items:
            return self._refuse("Give the IDs of existing evidence items.")
        results = [self._verify(e.id) for e in items]
        bad = [r for r in results if not r["verified"]]
        title = f"Verified {len(results) - len(bad)} of {len(results)} quotations"
        detail = "Each quotation was found word for word on its cited page." if not bad else "; ".join(
            f"{r['evidence_id']}: {r['problem']}" for r in bad)
        return Outcome({"results": results}, title=title, detail=detail, outcome="rejected" if bad else "ok")

    def _verify(self, evidence_id: str) -> dict:
        e = self.a.evidence_item(evidence_id)
        again = verify_citation(self.a.documents, e.document_id, e.citation.page, e.citation.quote)
        if again.verified:
            attach_boxes(self.a.documents, e.citation)
            self.verified_ids.add(evidence_id)
            return {"evidence_id": evidence_id, "verified": True}
        e.citation.verified, e.citation.failure = False, again.failure
        return {"evidence_id": evidence_id, "verified": False, "problem": FAILURE_TEXT[again.failure]}

    def outstanding(self) -> list[str]:
        todo = []
        if not self.tender_read:
            return ["The tender has not been read. Call extract_tender_requirements."]
        if not self.vendor_read:
            return ["The vendor documents have not been read. Call extract_vendor_evidence."]
        flagged = {x.requirement_id for x in self.a.ambiguities}
        for r in self.a.requirements:
            f = self.a.finding(r.id)
            if f.status == Status.PENDING:
                todo.append(f"{r.id} ({r.title}) has no result. Match evidence, or search and report none.")
            if r.mandatory and r.vague_terms and r.id not in flagged:
                todo.append(f"{r.id} uses undefined terms: {', '.join(r.vague_terms)}. Call identify_ambiguity.")
        used = {i for f in self.a.findings for i in f.evidence_ids}
        if unchecked := sorted(used - self.verified_ids, key=lambda i: int(i[1:])):
            todo.append(f"Verify the citations of {', '.join(unchecked)}.")
        return todo

    def _t_check_mandatory_conditions(self, args: dict) -> Outcome:
        todo = self.outstanding()
        self.checks_run = True
        by_status = {STATUS_TEXT[s]: [r.id for r in self.a.requirements if r.mandatory and self.a.finding(r.id).status == s]
                     for s in Status}
        data = {"mandatory": {k: v for k, v in by_status.items() if v}, "outstanding": todo,
                "integrity": [{"check": c.title, "outcome": c.outcome} for c in self.a.integrity]}
        counts = ", ".join(f"{len(v)} {k.lower()}" for k, v in by_status.items() if v) or "nothing assessed yet"
        if todo:
            return Outcome(data, title="1 item is still open" if len(todo) == 1 else f"{len(todo)} items are still open",
                           detail=" ".join(todo)[:600], outcome="blocked")
        return Outcome(data, title="All mandatory clauses are accounted for", detail=f"Mandatory: {counts}.")

    def _t_generate_compliance_report(self, args: dict) -> Outcome:
        if todo := self.outstanding():
            return Outcome({"error": "Not finished.", "outstanding": todo}, title="Report refused: work is unfinished",
                           detail=" ".join(todo)[:600], outcome="blocked")
        if not self.checks_run:
            return Outcome({"error": "Call check_mandatory_conditions first."},
                           title="Report refused: final checks not run", outcome="blocked",
                           detail="The deterministic checks must run at least once.")
        return Outcome({"finished": True}, title="Compliance report ready",
                       detail=f"{len(self.a.requirements)} requirements, {len(self.verified_ids)} verified quotations.", done=True)

    # --- used when the model becomes unavailable part-way ---

    def finish_without_agent(self) -> int:
        """Applies the rules to anything unsettled, using document types to pick evidence. Returns how many were settled."""
        settled = 0
        for r in self.a.requirements:
            if self.a.finding(r.id).status == Status.PENDING:
                kind = {"turnover": "annual_turnover", "experience": "work_order"}.get(r.check.value)
                wanted = {*r.required_documents, *([r.exemption_document] if r.exemption_document else [])}
                items = [e for e in self.a.evidence if (e.kind == kind if kind else e.doc_type in wanted)]
                decision = matching.evaluate(self.a, r, items, "supports") if items and r.check.value != "qualitative" else None
                if decision and not decision.rejected:
                    finding = decision.finding
                else:
                    query = " ".join(DOC_LABELS[t] for t in r.required_documents) or r.title
                    search([d for d in self.a.documents if d.role == "vendor"], query)
                    finding = matching.missing(self.a, r, [query])
                    if r.check.value == "qualitative":
                        finding.status = Status.REVIEW
                        finding.explanation = "The agent stopped before assessing this clause, so a person should check it."
                self._store(finding)
                settled += 1
            if r.mandatory and r.vague_terms and not any(x.requirement_id == r.id for x in self.a.ambiguities):
                terms = ", ".join(f"“{t}”" for t in r.vague_terms)
                self.a.ambiguities.append(Ambiguity(
                    requirement_id=r.id, phrases=r.vague_terms, explanation=f"The tender does not define {terms}.",
                    question=f"Please define {terms}, including any minimum number, value and period that applies."))
                _hold_for_review(self.a.finding(r.id))
        for i in {i for f in self.a.findings for i in f.evidence_ids} - self.verified_ids:
            self._verify(i)
        return settled


def _hold_for_review(f: Finding) -> None:
    """An unclear clause cannot be passed or called missing. A failure proven by rules stays a failure."""
    if f.status in {Status.SUPPORTED, Status.MISSING}:
        f.explanation = "The clause is unclear, so this needs a person to judge. " + f.explanation
        f.status = Status.REVIEW
