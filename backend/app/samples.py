"""The bundled synthetic scenarios. Each has a fixed analysis date so results do not drift after the sample deadline."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path

from .schemas import Verdict

TENDER = "tender/SAMPLE-Tender-LED-Street-Lights.pdf"
CORRIGENDUM = "tender/SAMPLE-Corrigendum-1.pdf"
AS_OF = date(2026, 12, 26)


@dataclass(frozen=True)
class Scenario:
    id: str
    title: str
    vendor: str
    story: str
    tender_files: tuple[str, ...]
    vendor_dir: str
    verdict: Verdict  # shown on the home page; a test checks that the recorded run really ends here

    def files(self, root: Path) -> list[tuple[str, Path]]:
        return [("tender", root / f) for f in self.tender_files] + [
            ("vendor", p) for p in sorted((root / self.vendor_dir).glob("*.pdf"))]

    def recording(self, root: Path) -> Path:
        return root / "recordings" / f"{self.id}.json"


SCENARIOS = {s.id: s for s in (
    Scenario("gaps", "Vendor with gaps", "Shakti Deep Electricals (Fictional)",
             "Low turnover, no electrical licence and an ISO certificate that runs out too early.", (TENDER,), "vendor-shakti-deep",
             Verdict.DONT_BID),
    Scenario("unclear", "Strong vendor, unclear clause", "Nilgiri Lumen Works (Fictional)",
             "Every document is in order, but one mandatory clause cannot be judged as written.", (TENDER,), "vendor-nilgiri-lumen",
             Verdict.REVIEW),
    Scenario("ready", "Strong vendor, with corrigendum", "Nilgiri Lumen Works (Fictional)",
             "The same vendor after the authority's corrigendum gives the unclear clause real numbers.",
             (TENDER, CORRIGENDUM), "vendor-nilgiri-lumen", Verdict.BID),
)}
