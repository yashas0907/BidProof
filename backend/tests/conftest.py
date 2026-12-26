from __future__ import annotations

import io
from dataclasses import replace
from datetime import date

import pytest
from PIL import Image
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

from app.config import Settings, get_settings
from app.documents.pdf import parse_pdf, sha256
from app.llm.base import LLMError, ToolCall, Turn
from app.samples import AS_OF, SCENARIOS
from app.schemas import Analysis, Document

LIMITS = dict(max_bytes=15 * 1024 * 1024, max_pages=200)


def make_pdf(pages: list[list[str] | None], password: str | None = None) -> bytes:
    """One entry per page: a list of text lines, or None for a page that is only an image, like a scan."""
    buffer = io.BytesIO()
    c = Canvas(buffer, pagesize=(595, 842), encrypt=StandardEncryption(password, canPrint=0) if password else None)
    for lines in pages:
        if lines is None:
            c.drawImage(ImageReader(Image.new("RGB", (200, 260), "gray")), 60, 300, 400, 500)
        else:
            for i, line in enumerate(lines):
                c.drawString(60, 780 - 18 * i, line)
        c.showPage()
    c.save()
    return buffer.getvalue()


def make_doc(tmp_path, doc_id: str, pages, **fields) -> Document:
    data = make_pdf(pages)
    path = tmp_path / f"{doc_id}.pdf"
    path.write_bytes(data)
    return Document(id=doc_id, role="tender" if doc_id[0] == "T" else "vendor", filename=f"{doc_id}.pdf", sha256=sha256(data),
                    path=str(path), pages=parse_pdf(data, **LIMITS), **fields)


def sample_analysis(scenario_id: str) -> Analysis:
    root, docs, count = get_settings().samples_dir, [], {"tender": 0, "vendor": 0}
    for role, path in SCENARIOS[scenario_id].files(root):
        count[role] += 1
        data = path.read_bytes()
        docs.append(Document(id=f"{role[0].upper()}{count[role]}", role=role, filename=path.name, sha256=sha256(data),
                             path=str(path), pages=parse_pdf(data, **LIMITS)))
    return Analysis(id="t", created_at="", as_of=AS_OF, label=scenario_id, documents=docs)


class FakeLLM:
    """Returns prepared extractions and a scripted list of agent turns. Raises any LLMError found in the script."""

    def __init__(self, tender=None, vendor=None, turns=()):
        self.tender, self.vendor, self.turns = tender, vendor, list(turns)
        self.calls, self.models_used, self.on_notice, self.seen = 0, ["fake"], None, []

    def structured(self, *, key, system, prompt, schema):
        self.calls += 1
        result = self.tender if schema.__name__ == "RawTender" else self.vendor
        if isinstance(result, LLMError):
            raise result
        return result

    def next_turn(self, *, key, system, task, history, tools, force=None):
        self.calls += 1
        self.seen = history
        step = self.turns.pop(0) if self.turns else [("check_mandatory_conditions", {})]
        if isinstance(step, LLMError):
            raise step
        return Turn(calls=[ToolCall(n, a) for n, a in step], model="fake")


PLAN = ("record_plan", {"understanding": "x", "steps": [{"goal": "read", "tool": "extract_tender_requirements"}]})
EXTRACT = [("extract_tender_requirements", {}), ("extract_vendor_evidence", {})]


@pytest.fixture
def settings(tmp_path) -> Settings:
    return replace(get_settings(), data_dir=tmp_path / "data", gemini_api_key="", replay_pace_s=0.0, frontend_dist=tmp_path / "none")


@pytest.fixture
def today() -> date:
    return AS_OF
