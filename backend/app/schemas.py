"""Data contracts shared by the agent, the rules engine, the API and the exports."""
from __future__ import annotations

from datetime import date
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field


class DocType(StrEnum):
    GST = "gst_certificate"
    PAN = "pan_card"
    UDYAM = "udyam_certificate"
    TURNOVER = "turnover_certificate"
    FINANCIALS = "financial_statement"
    WORK_ORDER = "work_order"
    ISO = "iso_certificate"
    ELECTRICAL_LICENCE = "electrical_contractor_licence"
    TRADE_LICENCE = "trade_licence"
    NON_BLACKLISTING = "non_blacklisting_declaration"
    EMD = "bid_security_proof"
    SOLVENCY = "bank_solvency_certificate"
    EPF = "epf_registration"
    ESI = "esi_registration"
    OEM = "manufacturer_authorisation"
    INCORPORATION = "incorporation_certificate"
    TEST_REPORT = "product_test_report"
    OTHER = "other"


DOC_LABELS: dict[DocType, str] = {
    DocType.GST: "GST registration certificate",
    DocType.PAN: "PAN card",
    DocType.UDYAM: "Udyam registration certificate",
    DocType.TURNOVER: "CA turnover certificate",
    DocType.FINANCIALS: "Audited financial statements",
    DocType.WORK_ORDER: "Work orders with completion proof",
    DocType.ISO: "ISO certificate",
    DocType.ELECTRICAL_LICENCE: "Electrical Contractor Licence",
    DocType.TRADE_LICENCE: "Trade licence",
    DocType.NON_BLACKLISTING: "Non-blacklisting declaration",
    DocType.EMD: "Bid security (EMD) proof",
    DocType.SOLVENCY: "Bank solvency certificate",
    DocType.EPF: "EPF registration",
    DocType.ESI: "ESI registration",
    DocType.OEM: "Manufacturer authorisation",
    DocType.INCORPORATION: "Incorporation or partnership document",
    DocType.TEST_REPORT: "Product test report",
    DocType.OTHER: "Supporting document",
}


class CheckKind(StrEnum):
    TURNOVER = "turnover"
    DOCUMENT = "document"
    EXPERIENCE = "experience"
    BID_SECURITY = "bid_security"
    QUALITATIVE = "qualitative"


class Status(StrEnum):
    SUPPORTED = "supported"
    NOT_MET = "not_met"
    MISSING = "missing_evidence"
    REVIEW = "needs_review"
    PENDING = "pending"


class Verdict(StrEnum):
    BID = "BID"
    DONT_BID = "DONT_BID"
    REVIEW = "NEEDS_HUMAN_REVIEW"


# --- citations -----------------------------------------------------------------------------------


class Box(BaseModel):
    """A highlight rectangle, as fractions of the page measured from its top-left corner."""

    x: float
    y: float
    w: float
    h: float


class Citation(BaseModel):
    document_id: str
    page: int
    quote: str
    verified: bool = False
    failure: str | None = None
    corrected_from_page: int | None = None
    expanded: bool = Field(default=False, description="The model skipped lines; the quote is the full page passage")
    boxes: list[Box] = Field(default_factory=list)


# --- what the model returns (untrusted until verified) -------------------------------------------


class RawExemption(BaseModel):
    document_id: str
    page: int
    quote: str = Field(description="Exact contiguous text of the exemption clause")
    qualifying_document: DocType = Field(description="Vendor document that proves the exemption applies")


class RawAmendment(BaseModel):
    document_id: str
    page: int
    quote: str = Field(description="Exact contiguous text of the ORIGINAL clause that was replaced")


class RawRequirement(BaseModel):
    title: str = Field(description="Short plain-language name, at most 8 words")
    clause: str = Field(description="Clause number as printed, for example 3.2 or 3.1(a). Empty if none")
    mandatory: bool
    check: CheckKind
    document_id: str
    page: int
    quote: str = Field(description="Exact contiguous text copied from the page, containing the full condition")
    required_documents: list[DocType] = Field(
        description="Vendor document types that would prove this. Any one is enough. Empty if unclear"
    )
    amount_text: str = Field(description="Threshold amount copied exactly from the quote, else empty")
    financial_years: list[str] = Field(description="Financial years named in the quote, for example 2023-24")
    years_count: int = Field(description="Number of years to average for turnover, else 0")
    min_count: int = Field(description="Minimum number of orders if the clause states a number, else 0")
    completed_after_text: str = Field(description="Earliest completion date copied exactly, else empty")
    must_be_valid_on_bid_date: bool = Field(description="True if the document must be valid or in force")
    exemption: RawExemption | None = None
    amends: RawAmendment | None = None


class RawKeyDate(BaseModel):
    kind: Literal["published", "query_deadline", "bid_submission", "bid_opening", "other"]
    label: str
    date_text: str = Field(description="Date copied exactly from the page")
    document_id: str
    page: int
    quote: str = Field(description="Exact contiguous text containing the label and the date")


class RawTender(BaseModel):
    title: str
    tender_number: str
    authority: str
    estimated_value_text: str
    key_dates: list[RawKeyDate]
    requirements: list[RawRequirement]


class RawFact(BaseModel):
    kind: Literal["identity", "annual_turnover", "work_order", "validity", "declaration", "other"]
    label: str = Field(description="Short plain-language label")
    page: int
    quote: str = Field(description="Exact contiguous text copied from the page that proves this fact")
    value_text: str = Field(description="Amount, number or date copied exactly from the page, else empty")
    financial_year: str = Field(description="For annual_turnover, for example 2023-24, else empty")
    completion_date_text: str = Field(description="For work_order, copied exactly, else empty")
    description: str = Field(description="For work_order, what was supplied, copied exactly, else empty")


class RawVendorDocument(BaseModel):
    document_id: str
    document_type: DocType
    holder_name: str = Field(description="Business the document is issued to, copied exactly, else empty")
    facts: list[RawFact]


class RawVendorPack(BaseModel):
    documents: list[RawVendorDocument]


# --- verified domain model -----------------------------------------------------------------------


class PageInfo(BaseModel):
    number: int
    text: str = Field(default="", repr=False)
    state: Literal["readable", "unreadable", "blank"] = "readable"
    width: float = 595
    height: float = 842


class Document(BaseModel):
    id: str
    role: Literal["tender", "vendor"]
    filename: str
    sha256: str
    path: str = Field(exclude=False, repr=False)
    pages: list[PageInfo]
    doc_type: DocType | None = None
    type_confirmed: bool = False
    holder_name: str = ""

    @property
    def unreadable_pages(self) -> list[int]:
        return [p.number for p in self.pages if p.state == "unreadable"]


class KeyDate(BaseModel):
    kind: str
    label: str
    day: date | None
    citation: Citation


class Requirement(BaseModel):
    id: str
    title: str
    clause: str
    mandatory: bool
    check: CheckKind
    citation: Citation
    required_documents: list[DocType] = []
    threshold_inr: int | None = None
    threshold_text: str = ""
    financial_years: list[str] = []
    years_count: int = 0
    min_count: int = 0
    completed_after: date | None = None
    must_be_valid: bool = False
    exemption: Citation | None = None
    exemption_document: DocType | None = None
    amends: Citation | None = None
    vague_terms: list[str] = []
    extraction_notes: list[str] = []


class Evidence(BaseModel):
    id: str
    document_id: str
    doc_type: DocType
    kind: str
    label: str
    citation: Citation
    value_text: str = ""
    amount_inr: int | None = None
    financial_year: str = ""
    day: date | None = Field(default=None, description="Completion date or validity date")
    description: str = ""
    notes: list[str] = []
    found_by: Literal["model", "rule"] = "model"


class Ambiguity(BaseModel):
    requirement_id: str
    phrases: list[str]
    explanation: str
    question: str
    resolved: bool = False
    definition: Citation | None = None


class Measure(BaseModel):
    """What a rule compared, as numbers, so that the interface can draw the gap to scale."""
    unit: Literal["inr", "days"] = Field(description="Days are counted from the day the check is judged as of")
    have: int
    need: int
    have_text: str
    need_text: str
    gap_text: str


class Finding(BaseModel):
    requirement_id: str
    status: Status = Status.PENDING
    basis: Literal["rule", "rule_and_ai", "ai", "none"] = "none"
    explanation: str = ""
    computation: str = ""
    measure: Measure | None = None
    evidence_ids: list[str] = []
    ai_rationale: str = ""
    overruled: bool = Field(default=False, description="The agent proposed a pass and the rules refused it")
    searched_for: list[str] = []


class IntegrityCheck(BaseModel):
    id: str
    title: str
    outcome: Literal["pass", "warn", "fail"]
    detail: str
    document_ids: list[str] = []


class ActionItem(BaseModel):
    id: str
    kind: Literal["blocker", "obtain", "clarify", "review", "prepare"]
    title: str
    detail: str
    requirement_id: str | None = None
    due: date | None = None
    due_label: str = ""


class Readiness(BaseModel):
    verdict: Verdict
    headline: str
    reasons: list[str]
    mandatory_total: int
    mandatory_supported: int
    counts: dict[str, int]
    complete: bool = True


class TraceEvent(BaseModel):
    seq: int
    at: str
    phase: Literal["understand", "plan", "execute", "verify", "report"]
    actor: Literal["agent", "tool", "verifier", "system"]
    tool: str | None = None
    title: str
    detail: str = ""
    reason: str = Field(default="", description="The agent's own stated reason, verbatim from the tool call")
    outcome: Literal["ok", "rejected", "blocked", "error", "info"] = "ok"
    duration_ms: int | None = None
    requirement_ids: list[str] = []
    status: Status | None = Field(default=None, description="The clause status this step produced")
    overruled: bool = False


class PlanStep(BaseModel):
    goal: str
    tool: str


class Coverage(BaseModel):
    """Sentences that put a duty on bidders, and whether each one is part of an extracted requirement."""

    total: int = 0
    unmapped: list[Citation] = []


class Analysis(BaseModel):
    id: str
    created_at: str
    as_of: date
    label: str
    mode: Literal["live", "recorded"] = "live"
    recorded_on: str | None = None
    synthetic: bool = False
    status: Literal["queued", "running", "completed", "partial", "failed"] = "queued"
    error: str | None = None
    activity: str = Field(default="", description="What the run is doing at this moment, while it waits for a result")
    models_used: list[str] = []
    model_calls: int = 0
    documents: list[Document] = []
    tender_title: str = ""
    tender_number: str = ""
    authority: str = ""
    estimated_value: str = ""
    vendor_name: str = ""
    key_dates: list[KeyDate] = []
    requirements: list[Requirement] = []
    evidence: list[Evidence] = []
    rejected_citations: list[Citation] = []
    ambiguities: list[Ambiguity] = []
    coverage: Coverage = Coverage()
    findings: list[Finding] = []
    integrity: list[IntegrityCheck] = []
    plan: list[PlanStep] = []
    trace: list[TraceEvent] = []
    readiness: Readiness | None = None
    actions: list[ActionItem] = []
    clarification_letter: str = ""

    def document(self, doc_id: str) -> Document | None:
        return next((d for d in self.documents if d.id == doc_id), None)

    def requirement(self, rid: str) -> Requirement | None:
        return next((r for r in self.requirements if r.id == rid), None)

    def finding(self, rid: str) -> Finding | None:
        return next((f for f in self.findings if f.requirement_id == rid), None)

    def evidence_item(self, eid: str) -> Evidence | None:
        return next((e for e in self.evidence if e.id == eid), None)

    def key_date(self, kind: str) -> KeyDate | None:
        return next((k for k in self.key_dates if k.kind == kind and k.day and k.citation.verified), None)
