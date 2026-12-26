"""The bounded agent loop: understand, plan, choose tools, act, verify, report."""
from __future__ import annotations

import json
import logging
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

from ..llm.base import LLM, Exchange, LLMError
from ..rules.readiness import action_plan, clarification_letter, decide
from ..schemas import Analysis, TraceEvent, Verdict
from .prompts import AGENT_SYSTEM, agent_task
from .tools import PHASE, SPECS, Outcome, Toolbox

log = logging.getLogger("bidproof.agent")
MAX_CALLS_PER_TURN = 30
READING = {"extract_tender_requirements": "Reading the tender and listing its clauses",
           "extract_vendor_evidence": "Reading the business papers for evidence"}
VERDICT_TEXT = {Verdict.BID: 'BID', Verdict.DONT_BID: "DON'T BID", Verdict.REVIEW: 'NEEDS HUMAN REVIEW'}


class Agent:
    def __init__(self, a: Analysis, llm: LLM, *, max_turns: int, on_change: Callable[[Analysis], None],
                 pace_s: float = 0.0):
        self.pace_s = pace_s  # recorded runs finish instantly, so they are slowed enough to be followed
        self.a, self.llm, self.max_turns, self.on_change = a, llm, max_turns, on_change
        self.box = Toolbox(a, llm)
        llm.on_notice = lambda m: self._emit(phase=self._phase, actor="system", title="Switched model", detail=m, outcome="info")
        self._phase = "understand"

    def _doing(self, activity: str) -> None:
        """Says what a wait is for. Only calls to the model take long enough to need it."""
        self.a.activity = activity
        self.on_change(self.a)

    def _emit(self, **fields) -> None:
        self._phase = fields.get("phase", self._phase)
        self.a.trace.append(TraceEvent(seq=len(self.a.trace) + 1, at=datetime.now(UTC).isoformat(timespec="milliseconds"), **fields))
        self.a.models_used, self.a.model_calls = list(self.llm.models_used), self.llm.calls
        self.on_change(self.a)
        if self.pace_s:
            corrected = fields.get("overruled") or fields.get("outcome") in {"rejected", "blocked"}
            time.sleep(self.pace_s * (4 if corrected else 1))  # long enough to read the steps that matter most

    def run(self) -> Analysis:
        self.a.status = "running"
        self._understand()
        try:
            finished = self._loop()
        except LLMError as exc:
            self._stopped(exc)
        else:
            if finished:
                self._conclude(complete=True)
            else:
                self._emit(phase="verify", actor="system", title="Step limit reached", outcome="info",
                           detail="The agent did not finish within its limit. Rules will settle what is left.")
                self._conclude(complete=False)
        return self.a

    def _understand(self) -> None:
        docs = self.a.documents
        pages = sum(len(d.pages) for d in docs)
        unreadable = sum(len(d.unreadable_pages) for d in docs)
        self._emit(phase="understand", actor="system", title=f"Read {len(docs)} files, {pages} pages",
                   detail=f"{unreadable} page(s) have no readable text and will not be treated as evidence of anything."
                   if unreadable else "Every page has readable text.", outcome="info" if unreadable else "ok")

    def _loop(self) -> bool:
        history: list[Exchange] = []
        task = agent_task(self.a.documents, self.a.as_of)
        for n in range(1, self.max_turns + 1):
            planned = bool(self.a.plan)
            self._doing("Choosing the next step" if planned else "Planning the check")
            turn = self.llm.next_turn(
                key=f"turn:{n}", system=AGENT_SYSTEM, task=task, history=history,
                tools=[t for t in SPECS if t.name != "record_plan"] if planned else SPECS,
                force=None if planned else ["record_plan"])
            if not turn.calls:
                self._emit(phase=self._phase, actor="system", title="The model chose no tool", outcome="info", detail="Asking again.")
                continue
            results = self._execute(turn.calls)
            history.append(Exchange(turn, [dict(r) for r in results]))
            if any(r.done for r in results):
                return True
        return False

    def _execute(self, calls) -> list[Outcome]:
        """Runs calls in order. The two extractions are independent, so they run side by side when requested together."""
        slow = {"extract_tender_requirements", "extract_vendor_evidence"}
        early = {}
        names = [c.name for c in calls]
        with ThreadPoolExecutor(2) as pool:
            if slow <= set(names):
                self._doing("Reading the tender and the business papers side by side")
                for name in slow:
                    call = calls[names.index(name)]
                    early[id(call)] = pool.submit(self._timed, call)
            results: list[Outcome] = []
            done: dict[str, Outcome] = {}
            for i, call in enumerate(calls):
                mark = json.dumps([call.name, {k: v for k, v in call.args.items() if k != "reason"}], sort_keys=True, default=str)
                if call.name == "record_plan":
                    mark = call.name
                if mark in done or i >= MAX_CALLS_PER_TURN:  # models sometimes repeat a call within one turn
                    results.append(Outcome({"skipped": "Duplicate call, or too many calls in one turn."}, title="Skipped"))
                    continue
                if call.name in READING and id(call) not in early:
                    self._doing(READING[call.name])
                outcome, ms = early[id(call)].result() if id(call) in early else self._timed(call)
                self._emit(phase=PHASE.get(call.name, "execute"), actor="tool", tool=call.name, title=outcome.title,
                           detail=outcome.detail, reason=str(call.args.get("reason", ""))[:400], outcome=outcome.outcome,
                           duration_ms=ms if self.a.mode == "live" else None, requirement_ids=outcome.rids,
                           status=outcome.status, overruled=outcome.overruled)
                results.append(outcome)
                done[mark] = outcome
        return results

    def _timed(self, call) -> tuple[Outcome, int]:
        start = time.perf_counter()
        try:
            outcome = self.box.run(call.name, call.args)
        except LLMError:
            raise
        except Exception:  # a tool bug must not kill the run or leak internals to the model
            log.exception("tool %s failed", call.name)
            outcome = Outcome({"error": "This tool failed on that input. Try different arguments."}, title="Tool error",
                              detail=f"{call.name} could not handle its input.", outcome="error")
        return outcome, round((time.perf_counter() - start) * 1000)

    def _stopped(self, exc: LLMError) -> None:
        if not (self.box.tender_read and self.box.vendor_read):
            self._emit(phase=self._phase, actor="system", title="Analysis stopped", detail=str(exc), outcome="error")
            self.a.status, self.a.error = "failed", str(exc)
            self.on_change(self.a)
            return
        self._emit(phase="verify", actor="system", title="The model became unavailable", outcome="error",
                   detail=f"{exc} Both document sets were already read, so rules will settle the remaining clauses.")
        self._conclude(complete=False)

    def _conclude(self, *, complete: bool) -> None:
        if not complete:
            if not (self.box.tender_read and self.box.vendor_read):
                self.a.status, self.a.error = "failed", "The agent did not read both document sets. Please run it again."
                self.on_change(self.a)
                return
            settled = self.box.finish_without_agent()
            self._emit(phase="verify", actor="system", title=f"Rules settled {settled} remaining clause(s)",
                       detail="Evidence was picked by document type. These results did not have the agent's judgement.", outcome="info")
        self.a.readiness = decide(self.a, complete=complete)
        self.a.actions = action_plan(self.a)
        self.a.clarification_letter = clarification_letter(self.a)
        self.a.status, self.a.activity = "completed" if complete else "partial", ""
        self._emit(phase="report", actor="verifier", title=f"Verdict: {VERDICT_TEXT[self.a.readiness.verdict]}",
                   detail=" ".join(self.a.readiness.reasons))
