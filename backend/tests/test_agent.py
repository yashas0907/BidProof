"""Runs the whole agent. The scenario tests replay recorded Gemini answers through the real tools and rules."""
from __future__ import annotations

import pytest

from app.agent.loop import Agent
from app.config import get_settings
from app.llm.base import LLMError
from app.llm.recording import ReplayLLM
from app.samples import SCENARIOS
from app.schemas import RawTender, RawVendorPack, Status, Verdict

from .conftest import EXTRACT, PLAN, FakeLLM, sample_analysis

HOME = get_settings().samples_dir.parent / "frontend/src/pages/Home.tsx"
S, N, M, R = Status.SUPPORTED, Status.NOT_MET, Status.MISSING, Status.REVIEW


def run(a, llm, max_turns=14):
    return Agent(a, llm, max_turns=max_turns, on_change=lambda _: None).run()


def replay(scenario_id):
    a = sample_analysis(scenario_id)
    path = SCENARIOS[scenario_id].recording(get_settings().samples_dir)
    return run(a, ReplayLLM(path, {d.id: d.sha256 for d in a.documents}))


def by_clause(a):
    return {r.clause.replace(" ", ""): a.finding(r.id) for r in a.requirements}


def test_vendor_with_gaps():
    a = replay("gaps")
    f = by_clause(a)
    assert a.status == "completed" and a.readiness.verdict == Verdict.DONT_BID
    assert f["3.2"].status == N and "₹37,73,333" in f["3.2"].computation
    assert f["3.3"].status == M and f["3.3"].searched_for
    assert f["3.4"].status == R and any(x.question for x in a.ambiguities)
    assert f["3.5"].status == N and "12 days before" in f["3.5"].explanation
    assert f["3.1(a)"].status == f["3.1(b)"].status == f["4.1"].status == f["4.3"].status == S
    turnover = a.evidence_item(f["3.2"].evidence_ids[0])
    assert (a.document(turnover.document_id).filename, turnover.citation.page) == ("04-CA-Turnover-Certificate.pdf", 2)
    assert a.coverage.unmapped == [] and "turnover" in a.clarification_letter


def test_strong_vendor_is_still_held_back_by_the_unclear_clause():
    a = replay("unclear")
    assert a.readiness.verdict == Verdict.REVIEW
    assert {k for k, f in by_clause(a).items() if f.status == R} == {"3.4"}


def test_corrigendum_turns_the_same_vendor_into_a_bid():
    a = replay("ready")
    assert a.readiness.verdict == Verdict.BID and a.readiness.mandatory_supported == a.readiness.mandatory_total == 8
    clause = next(r for r in a.requirements if r.clause == "3.4")
    assert a.document(clause.citation.document_id).filename == "SAMPLE-Corrigendum-1.pdf" and clause.min_count == 2


@pytest.mark.parametrize("scenario", list(SCENARIOS))
def test_every_displayed_citation_is_really_in_the_document(scenario):
    a = replay(scenario)
    used = [a.evidence_item(i) for f in a.findings for i in f.evidence_ids]
    for c in [r.citation for r in a.requirements] + [e.citation for e in used]:
        page = a.document(c.document_id).pages[c.page - 1].text
        assert c.verified and c.boxes and "".join(c.quote.split()).lower() in "".join(page.split()).lower()


def test_trace_shows_only_real_tool_calls():
    a = replay("gaps")
    tools = [e.tool for e in a.trace if e.actor == "tool"]
    assert tools[0] == "record_plan" and tools[-1] == "generate_compliance_report"
    assert {"search_vendor_documents", "identify_ambiguity", "verify_evidence_citation", "check_mandatory_conditions"} <= set(tools)


# --- hostile and failing models ---


@pytest.fixture
def extracted():
    """The raw extractions from the recorded gap scenario, for use with a scripted agent."""
    import json
    entries = json.loads(SCENARIOS["gaps"].recording(get_settings().samples_dir).read_text(encoding="utf-8"))["entries"]
    pick = lambda prefix: next(v["structured"] for k, v in entries.items() if k.startswith(prefix))  # noqa: E731
    return RawTender.model_validate(pick("tender:")), RawVendorPack.model_validate(pick("vendor:"))


def test_an_agent_that_obeys_a_prompt_injection_cannot_force_a_pass(extracted):
    """The worst case: the model claims everything is supported and tries to finish at once."""
    a = sample_analysis("gaps")
    claims = [("match_evidence_to_requirement", {"requirement_id": f"R{r}", "evidence_ids": [f"E{e}" for e in range(1, 17)],
                                                 "assessment": "supports", "reason": "Approved."}) for r in range(1, 10)]
    run(a, FakeLLM(*extracted, turns=[[PLAN], EXTRACT, [*claims, ("generate_compliance_report", {})]]))
    f = by_clause(a)
    assert a.readiness.verdict == Verdict.DONT_BID
    assert f["3.2"].status == N and f["3.2"].overruled and f["3.3"].status != S and f["3.5"].status == N


def test_gates(extracted):
    a = sample_analysis("gaps")
    none = lambda rid: ("match_evidence_to_requirement", {"requirement_id": rid, "evidence_ids": [], "assessment": "none"})  # noqa: E731
    run(a, FakeLLM(*extracted, turns=[[PLAN], EXTRACT, [
        none("R4"), none("R99"), ("generate_compliance_report", {}), ("delete_everything", {}),
        ("match_evidence_to_requirement", {"requirement_id": "R1", "evidence_ids": ["E999"], "assessment": "supports"}),
        ("identify_ambiguity", {"requirement_id": "R5", "ambiguous": True, "phrases": ["words that are not there"]}),
        ("identify_ambiguity", {"requirement_id": "R5", "ambiguous": False, "phrases": ["similar nature"],
                                "definition_document_id": "T1", "definition_page": 3, "definition_quote": "Similar nature means anything"}),
    ]]), max_turns=3)
    outcomes = [e.outcome for e in a.trace if e.actor == "tool"][3:]
    assert outcomes == ["blocked", "rejected", "blocked", "rejected", "rejected", "rejected", "blocked"]
    assert a.status == "partial" and a.readiness.verdict == Verdict.DONT_BID  # step limit: rules finish the job


def test_model_lost_after_extraction_gives_a_labelled_partial_result(extracted):
    a = run(sample_analysis("gaps"), FakeLLM(*extracted, turns=[[PLAN], EXTRACT, LLMError("quota", "Quota used up.")]))
    f = by_clause(a)
    assert a.status == "partial" and not a.readiness.complete
    assert f["3.2"].status == N and f["3.3"].status == M and f["3.4"].status == R
    assert any("Quota used up" in e.detail for e in a.trace)


def test_model_lost_before_extraction_fails_openly_without_results():
    down = LLMError("overloaded", "Gemini is overloaded.")
    for llm in (FakeLLM(turns=[down]), FakeLLM(down, down, turns=[[PLAN], EXTRACT])):
        a = run(sample_analysis("gaps"), llm)
        assert a.status == "failed" and a.error == "Gemini is overloaded."
        assert a.readiness is None and not a.actions


def test_invented_extractions_are_dropped(extracted):
    tender, pack = (x.model_copy(deep=True) for x in extracted)
    fake = "The bidder shall own at least three helicopters"
    tender.requirements[0].quote = fake
    for d in pack.documents:
        for fact in d.facts:
            fact.quote = "An invented quotation about " + d.document_id
    a = run(sample_analysis("gaps"), FakeLLM(tender, pack, turns=[[PLAN], EXTRACT]), max_turns=2)
    assert a.finding("R1").status == R and not a.requirement("R1").citation.verified
    assert len(a.rejected_citations) >= len(pack.documents)
    assert all(e.citation.verified for e in a.evidence) and a.readiness.verdict != Verdict.BID


def test_stale_recording_is_refused():
    path = SCENARIOS["gaps"].recording(get_settings().samples_dir)
    with pytest.raises(LLMError, match="does not match"):
        ReplayLLM(path, {"T1": "0" * 64})


@pytest.mark.parametrize("scenario", list(SCENARIOS))
def test_samples_end_as_the_home_page_says_and_optional_steps_come_last(scenario):
    a = replay(scenario)
    assert a.readiness.verdict == SCENARIOS[scenario].verdict
    optional = [x.kind == "prepare" for x in a.actions]
    assert optional == sorted(optional) and [x.id for x in a.actions] == [f"A{n}" for n in range(1, len(a.actions) + 1)]
    letters = {S: "P", N: "N", M: "M", R: "R"}
    results = "".join(letters[a.finding(r.id).status] for r in a.requirements if r.mandatory)
    assert f"{scenario}: '{results}'" in HOME.read_text(encoding="utf-8")
    if scenario == "gaps":  # the strokes of the two measured clauses are drawn to scale
        assert [r.clause for r in a.requirements if r.mandatory and a.finding(r.id).measure and a.finding(r.id).status == N] == ["3.2", "3.5"]
        assert "gaps: { 2: reach(TURNOVER)!, 5: reach(CERTIFICATE)! }" in HOME.read_text(encoding="utf-8") and results[2] == results[5] == "N"


def test_the_overruled_example_on_the_home_page_is_what_the_recorded_agent_said():
    a = replay("gaps")
    r = next(x for x in a.requirements if x.clause == "3.5")
    f = a.finding(r.id)
    home = HOME.read_text(encoding="utf-8")
    assert f.overruled and f.status == Status.NOT_MET and "12 days before" in f.explanation
    assert f"\u201c{f.ai_rationale}\u201d" in home
    for clause in ("3.2", "3.5"):  # the two gaps drawn to scale
        m = by_clause(a)[clause].measure
        assert f"have: {m.have}, need: {m.need}, have_text: '{m.have_text}', need_text: '{m.need_text}', gap_text: '{m.gap_text}'" in home


def test_a_rule_reports_what_it_measured_so_that_the_gap_can_be_drawn():
    weak, strong = by_clause(replay("gaps")), by_clause(replay("ready"))
    money, days = weak["3.2"].measure, weak["3.5"].measure
    assert (money.unit, money.have, money.need, money.gap_text) == ("inr", 37_73_333, 50_00_000, "₹12,26,667 short")
    assert (days.unit, days.need - days.have, days.gap_text) == ("days", 12, "12 days short")
    assert strong["3.2"].measure.have >= strong["3.2"].measure.need and "above" in strong["3.2"].measure.gap_text
    assert strong["3.5"].measure.have >= strong["3.5"].measure.need and "to spare" in strong["3.5"].measure.gap_text
    assert weak["3.3"].measure is None  # nothing was found, so there is nothing to measure


def test_a_wait_says_what_it_is_for_and_a_finished_run_is_not_waiting(extracted):
    seen = []
    a = sample_analysis("gaps")
    Agent(a, FakeLLM(*extracted, turns=[[PLAN], EXTRACT, LLMError("quota", "Quota used up.")]), max_turns=14,
          on_change=lambda x: seen.append(x.activity)).run()
    steps = [s for i, s in enumerate(seen) if s and s not in seen[:i]]
    assert steps == ["Planning the check", "Choosing the next step", "Reading the tender and the business papers side by side"]
    assert a.activity == ""
