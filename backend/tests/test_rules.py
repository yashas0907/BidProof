from __future__ import annotations

from datetime import date

import pytest

from app.rules import matching
from app.rules.coverage import audit
from app.rules.dates import last_financial_years, last_n_years, normalise_fy, number_in, parse_date
from app.rules.integrity import gstin_checksum_ok, run_integrity_checks, same_name
from app.rules.money import format_inr, page_unit, parse_inr
from app.rules.readiness import decide
from app.rules.vagueness import vague_terms
from app.schemas import (
    Analysis, CheckKind, Citation, DocType, Evidence, Finding, KeyDate, Requirement, Status, Verdict,
)

from .conftest import make_doc


@pytest.mark.parametrize(("text", "value"), [
    ("Rs. 50,00,000", 5_000_000), ("₹50 lakh", 5_000_000), ("INR 0.5 crore", 5_000_000), ("Rs 5000000/-", 5_000_000),
    ("Rs. 1.25 Cr", 12_500_000), ("50 Lacs", 5_000_000), ("no amount", None), ("", None),
])
def test_parse_inr(text, value):
    assert parse_inr(text) == value


def test_format_and_page_units():
    assert [format_inr(n) for n in (5_000_000, 999, 100_000, 12_345_678)] == ["₹50,00,000", "₹999", "₹1,00,000", "₹1,23,45,678"]
    assert page_unit("Turnover (Rs. in Lakhs)") == "lakh" and page_unit("Annual turnover") is None


@pytest.mark.parametrize(("text", "value"), [
    ("22 January 2027, 3:00 PM", date(2027, 1, 22)), ("22/01/2027", date(2027, 1, 22)), ("22.01.2027", date(2027, 1, 22)),
    ("January 22, 2027", date(2027, 1, 22)), ("22nd Jan, 2027", date(2027, 1, 22)), ("2027-01-22", date(2027, 1, 22)),
    ("05/06/2027", date(2027, 6, 5)), ("31 February 2027", None), ("soon", None),
])
def test_parse_date(text, value):
    assert parse_date(text) == value


def test_financial_years():
    assert normalise_fy("FY 2023-2024") == "2023-24" and normalise_fy("2023-26") is None
    assert last_financial_years(date(2027, 1, 22), 3) == ["2025-26", "2024-25", "2023-24"]
    assert last_n_years("during the last seven (7) years") == 7 and number_in("at least two orders", 2)
    assert not number_in("Rs. 10,00,000 on 01 April 2023", 10)


def test_vague_terms():
    assert vague_terms("an adequate number of orders of similar nature in the recent past") == ["adequate number", "similar nature", "recent past"]
    assert vague_terms("at least 2 supply orders each of value not less than Rs. 10,00,000") == []


# --- matching ---


@pytest.fixture
def a(tmp_path, today):
    docs = [
        make_doc(tmp_path, "T1", [["The bidder shall hold a valid Electrical Contractor Licence."]]),
        make_doc(tmp_path, "V1", [["Turnover certificate 2023-24 2024-25 2025-26 for Acme Lights"]], doc_type=DocType.TURNOVER,
                 type_confirmed=True, holder_name="Acme Lights"),
        make_doc(tmp_path, "V2", [["Trade licence to carry on business, Acme Lights"]], doc_type=DocType.TRADE_LICENCE,
                 type_confirmed=True, holder_name="Acme Lights"),
        make_doc(tmp_path, "V3", [["ISO 9001 certificate issued to Acme Lights here"]], doc_type=DocType.ISO, type_confirmed=True,
                 holder_name="Acme Lights"),
    ]
    due = KeyDate(kind="bid_submission", label="", day=date(2027, 1, 22), citation=cite("T1"))
    return Analysis(id="a", created_at="", as_of=today, label="", documents=docs, key_dates=[due], vendor_name="Acme Lights")


def cite(doc="V1", quote="some verified quotation", ok=True):
    return Citation(document_id=doc, page=1, quote=quote, verified=ok)


def req(check=CheckKind.DOCUMENT, **kw):
    return Requirement(**{"id": "R1", "title": "Test", "clause": "1", "mandatory": True, "check": check, "citation": cite("T1"), **kw})


def turnover(a, *amounts, years=("2023-24", "2024-25", "2025-26"), **kw):
    items = [Evidence(id=f"E{i}", document_id="V1", doc_type=DocType.TURNOVER, kind="annual_turnover", label=y, citation=cite(),
                      amount_inr=n, financial_year=y, **kw) for i, (n, y) in enumerate(zip(amounts, years, strict=False), 1)]
    a.evidence = items
    return items


NEED = dict(check=CheckKind.TURNOVER, threshold_inr=5_000_000, years_count=3, required_documents=[DocType.TURNOVER])


def test_turnover_below_threshold_fails_whatever_the_model_says(a):
    for claim in ("supports", "partial", "unclear"):
        f = matching.evaluate(a, req(**NEED), turnover(a, 3_680_000, 4_120_000, 3_520_000), claim).finding
        assert f.status == Status.NOT_MET and "₹37,73,333" in f.computation and "₹12,26,667" in f.explanation
        assert f.overruled is (claim == "supports")


def test_turnover_exactly_at_threshold_passes_and_one_rupee_less_fails(a):
    assert matching.evaluate(a, req(**NEED), turnover(a, 5_000_000, 5_000_000, 5_000_000), "supports").finding.status == Status.SUPPORTED
    assert matching.evaluate(a, req(**NEED), turnover(a, 5_000_000, 5_000_000, 4_999_997), "supports").finding.status == Status.NOT_MET


def test_turnover_year_left_out_by_the_agent_is_sent_back(a):
    items = turnover(a, 6_000_000, 6_000_000, 6_000_000)
    d = matching.evaluate(a, req(**NEED), items[:2], "supports")
    assert "E3" in d.rejected and d.finding.status == Status.PENDING


def test_turnover_year_on_the_page_but_unread_is_review_not_missing(a):
    items = turnover(a, 6_000_000, 6_000_000)
    f = matching.evaluate(a, req(**NEED), items, "supports").finding
    assert f.status == Status.REVIEW and "2025-26" in f.explanation


def test_turnover_conflict_scaling_and_unclear_period_need_review(a):
    items = turnover(a, 6_000_000, 6_000_000, 6_000_000)
    clash = items[0].model_copy(update={"id": "E9", "amount_inr": 1})
    assert matching.evaluate(a, req(**NEED), [*items, clash], "supports").finding.status == Status.REVIEW
    assert matching.evaluate(a, req(**{**NEED, "years_count": 0}), items, "supports").finding.status == Status.REVIEW
    scaled = turnover(a, 6_000_000, 6_000_000, 6_000_000, notes=["scaled"])
    assert matching.evaluate(a, req(**NEED), scaled, "supports").finding.status == Status.REVIEW


def test_trade_licence_never_satisfies_an_electrical_licence_clause(a):
    e = Evidence(id="E1", document_id="V2", doc_type=DocType.TRADE_LICENCE, kind="identity", label="", citation=cite("V2"))
    d = matching.evaluate(a, req(required_documents=[DocType.ELECTRICAL_LICENCE], must_be_valid=True), [e], "supports")
    assert d.rejected and d.finding.status == Status.PENDING


def iso(a, until: date | None):
    a.evidence = [Evidence(id="E1", document_id="V3", doc_type=DocType.ISO, kind="identity", label="", citation=cite("V3"))]
    if until:
        a.evidence.append(Evidence(id="E2", document_id="V3", doc_type=DocType.ISO, kind="validity", label="", citation=cite("V3"), day=until))
    return a.evidence[:1]


@pytest.mark.parametrize(("until", "status"), [
    (date(2027, 1, 10), Status.NOT_MET), (date(2027, 1, 21), Status.NOT_MET), (date(2027, 1, 22), Status.SUPPORTED),
    (date(2028, 1, 1), Status.SUPPORTED), (None, Status.REVIEW),
])
def test_certificate_validity_is_checked_against_the_closing_date(a, until, status):
    r = req(required_documents=[DocType.ISO], must_be_valid=True)
    assert matching.evaluate(a, r, iso(a, until), "supports").finding.status == status


def test_document_of_another_business_is_not_accepted(a):
    a.document("V3").holder_name = "Zenith Traders"
    f = matching.evaluate(a, req(required_documents=[DocType.ISO]), iso(a, date(2028, 1, 1)), "supports").finding
    assert f.status == Status.REVIEW and "Zenith" in f.explanation


def test_unverified_clause_or_agent_doubt_or_unread_threshold_blocks_a_pass(a):
    items = iso(a, date(2028, 1, 1))
    r = req(required_documents=[DocType.ISO])
    assert matching.evaluate(a, r, items, "supports").finding.status == Status.SUPPORTED
    assert matching.evaluate(a, r, items, "unclear").finding.status == Status.REVIEW
    assert matching.evaluate(a, r.model_copy(update={"citation": cite("T1", ok=False)}), items, "supports").finding.status == Status.REVIEW
    assert matching.evaluate(a, r.model_copy(update={"extraction_notes": ["x"]}), items, "supports").finding.status == Status.REVIEW


def orders(a, *specs):
    a.evidence = [Evidence(id=f"E{i}", document_id="V1", doc_type=DocType.WORK_ORDER, kind="work_order", label=f"O{i}", citation=cite(),
                           amount_inr=n, day=d) for i, (n, d) in enumerate(specs, 1)]
    return a.evidence


def test_experience_counts_only_orders_inside_the_limits(a):
    r = req(CheckKind.EXPERIENCE, min_count=2, threshold_inr=1_000_000, completed_after=date(2023, 4, 1))
    good, small, old = (1_460_000, date(2024, 1, 1)), (840_000, date(2024, 1, 1)), (2_000_000, date(2022, 1, 1))
    assert matching.evaluate(a, r, orders(a, good, good), "supports").finding.status == Status.SUPPORTED
    f = matching.evaluate(a, r, orders(a, good, small, old), "supports").finding
    assert f.status == Status.MISSING and "1 of 3" in f.computation
    assert matching.evaluate(a, req(CheckKind.EXPERIENCE), orders(a, good, good), "supports").finding.status == Status.REVIEW


@pytest.mark.parametrize(("text", "status"), [
    ("Udyam registration. Type of Enterprise Micro", Status.SUPPORTED),
    ("Ministry of Micro, Small and Medium Enterprises. Udyam. Type of Enterprise Medium", Status.REVIEW),
    ("Ministry of Micro, Small & Medium Enterprises. Udyam registration certificate", Status.REVIEW),
])
def test_bid_security_exemption_depends_on_enterprise_size(a, tmp_path, text, status):
    a.documents.append(make_doc(tmp_path, "V4", [[text]], doc_type=DocType.UDYAM, type_confirmed=True))
    e = Evidence(id="E1", document_id="V4", doc_type=DocType.UDYAM, kind="identity", label="", citation=cite("V4"))
    r = req(CheckKind.BID_SECURITY, exemption=cite("T1", "Micro and Small Enterprises are exempted"), exemption_document=DocType.UDYAM)
    assert matching.evaluate(a, r, [e], "supports").finding.status == status


def test_ai_judgement_alone_never_marks_a_clause_as_supported(a):
    e = Evidence(id="E1", document_id="V1", doc_type=DocType.GST, kind="identity", label="", citation=cite())
    f = matching.evaluate(a, req(CheckKind.QUALITATIVE), [e], "supports").finding
    assert f.status == Status.REVIEW and f.basis == "ai"


def test_unreadable_page_never_proves_that_a_document_is_missing(a, tmp_path):
    r = req(required_documents=[DocType.ELECTRICAL_LICENCE])
    assert matching.missing(a, r, ["licence"]).status == Status.MISSING
    a.documents.append(make_doc(tmp_path, "V5", [["A readable first page with enough text"], None]))
    f = matching.missing(a, r, ["licence"])
    assert f.status == Status.REVIEW and "V5.pdf page 2" in f.explanation


# --- readiness, coverage, integrity ---


def verdict(a, *statuses, mandatory=True):
    a.requirements = [req().model_copy(update={"id": f"R{i}", "title": f"Q{i}", "mandatory": mandatory}) for i, _ in enumerate(statuses)]
    a.findings = [Finding(requirement_id=f"R{i}", status=s) for i, s in enumerate(statuses)]
    return decide(a).verdict


def test_verdict_rules(a):
    S, N, M, R, P = Status.SUPPORTED, Status.NOT_MET, Status.MISSING, Status.REVIEW, Status.PENDING
    assert verdict(a, S, S) == Verdict.BID
    assert verdict(a, S, N) == verdict(a, N, R, M) == Verdict.DONT_BID
    assert verdict(a, S, M) == verdict(a, S, R) == verdict(a, S, P) == Verdict.REVIEW
    assert verdict(a, N, mandatory=False) == Verdict.REVIEW  # nothing mandatory was found, which is itself suspicious
    assert decide(a, complete=False).verdict != Verdict.BID


def test_bid_is_impossible_with_unread_tender_pages_or_a_passed_deadline(a, tmp_path):
    assert verdict(a, Status.SUPPORTED) == Verdict.BID
    a.documents.append(make_doc(tmp_path, "T2", [["Some readable tender text goes here"], None]))
    assert verdict(a, Status.SUPPORTED) == Verdict.REVIEW
    a.as_of = date(2027, 2, 1)
    assert verdict(a, Status.SUPPORTED) == Verdict.DONT_BID


def test_coverage_reports_a_clause_the_model_skipped(tmp_path):
    kept, skipped = "The bidder shall hold a valid GST registration.", "The bidder must submit a bank solvency certificate."
    d = make_doc(tmp_path, "T1", [[kept, skipped, "The successful bidder shall deliver in 45 days."]])
    c = audit([d], [req(citation=cite("T1", kept))])
    assert c.total == 2 and [u.quote for u in c.unmapped] == [skipped]


def test_identity_checks(tmp_path):
    assert gstin_checksum_ok("27AAPFU0939F1ZV") and not gstin_checksum_ok("27AAPFU0939F1ZW")
    assert same_name("M/s Acme Lights Pvt. Ltd.", "ACME LIGHTS PRIVATE LIMITED") and not same_name("Acme Lights", "Zenith Traders")
    docs = [make_doc(tmp_path, "V1", [["GST registration number 27AAPFU0939F1ZV Acme"]], doc_type=DocType.GST, holder_name="Acme"),
            make_doc(tmp_path, "V2", [["Permanent Account Number ZZZFS0000A for Acme"]], doc_type=DocType.PAN, holder_name="Acme")]
    assert {c.id: c.outcome for c in run_integrity_checks(docs)} == {"name": "pass", "gstin": "pass", "pan": "fail"}
