from __future__ import annotations

import csv
import io
import threading
import time
from dataclasses import replace
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app import service
from app.api import routes
from app.documents.pdf import parse_pdf
from app.export.dossier import to_csv, to_pdf
from app.llm.base import LLMError
from app.main import create_app
from app.samples import SCENARIOS
from app.store import Store

from .conftest import LIMITS, FakeLLM, make_pdf, sample_analysis

GOOD = make_pdf([["The bidder shall hold a valid GST registration certificate."]])


@pytest.fixture(autouse=True)
def reset_limits():
    routes._recent.clear()
    routes._everyone.clear()


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings)) as c:
        yield c


@pytest.fixture
def live(settings):
    app = create_app(replace(settings, gemini_api_key="k", live_runs_per_hour=2),
                     llm_factory=lambda: FakeLLM(turns=[LLMError("quota", "The daily free quota is used up.")]))
    with TestClient(app) as c:
        yield c


def files(tender=GOOD, vendor=GOOD, name="v.pdf"):
    return [("tender", ("t.pdf", tender, "application/pdf")), ("vendor", (name, vendor, "application/pdf"))]


def finish(client, analysis_id):
    for _ in range(200):
        body = client.get(f"/api/analyses/{analysis_id}").json()
        if body["status"] not in {"queued", "running"}:
            return body
        time.sleep(0.05)
    raise AssertionError("the run did not finish")


def test_health_and_samples_without_a_key(client):
    body = client.get("/api/health").json()
    assert body["live_available"] is False and "key" not in str(body).lower()
    assert [s["recorded"] for s in client.get("/api/samples").json()] == [True] * len(SCENARIOS)


def test_every_listed_sample_file_can_be_downloaded(client):
    for sample in client.get("/api/samples").json():
        assert len(sample["paths"]) == sample["files"] and {x["role"] for x in sample["paths"]} == {"tender", "vendor"}
        for x in sample["paths"]:
            r = client.get(f"/api/samples/files/{x['path']}")
            assert r.status_code == 200 and r.content.startswith(b"%PDF"), x["path"]


def test_full_journey_with_a_recorded_sample(client):
    started = client.post("/api/samples/run", json={"scenario": "gaps", "mode": "recorded"})
    a = finish(client, started.json()["id"])
    assert (a["status"], a["readiness"]["verdict"], a["mode"], a["synthetic"]) == ("completed", "DONT_BID", "recorded", True)
    assert a["recorded_on"] and a["actions"] and a["trace"]
    raw = str(a)
    assert "path" not in a["documents"][0] and "sha256" not in raw and "\\data\\" not in raw

    base = f"/api/analyses/{a['id']}"
    page = client.get(f"{base}/documents/V4/pages/2.png")
    assert page.headers["content-type"] == "image/png" and page.content[:4] == b"\x89PNG"
    assert client.get(f"{base}/documents/V4/pages/99.png").status_code == 404
    pdf = client.get(f"{base}/export.pdf")
    assert pdf.content[:5] == b"%PDF-"
    from app.documents.pdf import parse_pdf
    text = " ".join(" ".join(p.text for p in parse_pdf(pdf.content, **LIMITS)).split())
    assert "DON'T BID" in text and "₹37,73,333" in text and "SYNTHETIC SAMPLE DATA" in text and "not legal advice" in text
    rows = list(csv.DictReader(io.StringIO(client.get(f"{base}/export.csv").content.decode("utf-8-sig"))))
    assert len(rows) == len(a["requirements"]) and any(r["Status"] == "Not met" for r in rows)

    assert client.delete(base).status_code == 204
    assert client.get(base).status_code == client.delete(base).status_code == 404


@pytest.mark.parametrize(("vendor", "message"), [
    (b"", "empty"), (b"hello", "not a PDF"), (b"%PDF-1.4 broken", "damaged"), (make_pdf([["x"]], password="p"), "password"),
])
def test_bad_uploads_name_the_file_and_store_nothing(live, settings, vendor, message):
    r = live.post("/api/analyses", files=files(vendor=vendor, name="licence.pdf"))
    assert r.status_code == 422 and "licence.pdf" in r.json()["detail"] and message in r.json()["detail"]
    assert not any((settings.data_dir / "files").iterdir())


def test_size_limit_and_path_traversal(settings):
    app = create_app(replace(settings, gemini_api_key="k", max_file_mb=0), llm_factory=lambda: FakeLLM())
    with TestClient(app) as c:
        assert c.post("/api/analyses", files=files()).status_code in {413, 422}
    with TestClient(create_app(settings)) as c:
        assert c.get("/api/samples/files/../../.env").status_code == 404
        assert c.get("/api/samples/files/%2e%2e/%2e%2e/.env").status_code == 404
        assert c.get("/api/samples/files/tender/SAMPLE-Corrigendum-1.pdf").status_code == 200


def test_odd_file_names_are_cleaned(live):
    r = live.post("/api/analyses", files=files(name="..\\..\\evil<script>.pdf"))
    assert finish(live, r.json()["id"])["documents"][1]["filename"] == "evilscript.pdf"


def test_validate_reports_unreadable_pages(client):
    r = client.post("/api/validate", files={"file": ("a.pdf", make_pdf([["Readable text on this page here"], None]))})
    body = r.json()
    assert (body["pages"], body["unreadable_pages"]) == (2, [2])
    assert body["preview"].startswith("data:image/webp;base64,") and len(body["preview"]) < 40_000


def test_failed_live_run_shows_the_error_and_no_results(live):
    a = finish(live, live.post("/api/analyses", files=files()).json()["id"])
    assert a["status"] == "failed" and "quota" in a["error"] and a["readiness"] is None and a["findings"] == []
    assert live.get(f"/api/analyses/{a['id']}/export.pdf").status_code == 409


def test_failed_run_can_be_retried_on_the_stored_files(live):
    a = finish(live, live.post("/api/analyses", files=files()).json()["id"])
    assert live.post(f"/api/analyses/{a['id']}/retry").status_code == 202
    again = finish(live, a["id"])
    assert again["status"] == "failed" and len(again["documents"]) == 2 and len(again["trace"]) == len(a["trace"])


def test_live_needs_a_key_and_is_rate_limited(client, live):
    r = client.post("/api/samples/run", json={"scenario": "gaps", "mode": "live"})
    assert r.status_code == 503 and "recorded" in r.json()["detail"]
    codes = [live.post("/api/samples/run", json={"scenario": "gaps", "mode": "live"}).status_code for _ in range(3)]
    assert codes == [202, 202, 429]


def test_unknown_ids_and_listing(client):
    assert client.get("/api/analyses/nope").status_code == 404
    assert client.get("/api/analyses").status_code in {404, 405}
    assert client.post("/api/samples/run", json={"scenario": "nope"}).status_code == 404


def test_csv_cannot_carry_a_formula():
    from app.agent.loop import Agent
    from app.config import get_settings
    from app.llm.recording import ReplayLLM
    a = sample_analysis("gaps")
    llm = ReplayLLM(SCENARIOS["gaps"].recording(get_settings().samples_dir), {d.id: d.sha256 for d in a.documents})
    Agent(a, llm, max_turns=14, on_change=lambda _: None).run()
    a.requirements[0].title = '=HYPERLINK("http://x")'
    assert "'=HYPERLINK" in to_csv(a).decode("utf-8-sig")


def test_visitors_behind_one_proxy_have_their_own_limit_and_share_a_daily_one(settings):
    app = create_app(replace(settings, gemini_api_key="k", live_runs_per_hour=1, live_runs_per_day=2),
                     llm_factory=lambda: FakeLLM(turns=[LLMError("quota", "x")]))
    with TestClient(app) as c:
        def run(ip):
            r = c.post("/api/samples/run", json={"scenario": "gaps", "mode": "live"},
                       headers={"cf-connecting-ip": ip, "x-forwarded-for": f"{ip}, 10.0.0.1"})
            return r.status_code, r.json().get("detail", "")
        assert run("1.1.1.1")[0] == 202
        assert run("1.1.1.1")[0] == 429 and "hourly" in run("1.1.1.1")[1]
        assert run("2.2.2.2")[0] == 202
        assert run("3.3.3.3")[0] == 429 and "today" in run("3.3.3.3")[1]
        assert c.post("/api/samples/run", json={"scenario": "gaps", "mode": "recorded"}).status_code == 202


def test_a_recorded_sample_finishes_while_live_runs_are_stuck(settings):
    release = threading.Event()

    class Stuck(FakeLLM):
        def turn(self, *args, **kwargs):
            release.wait(20)
            raise LLMError("quota", "x")

    app = create_app(replace(settings, gemini_api_key="k", live_runs_per_hour=9), llm_factory=lambda: Stuck(turns=[]))
    with TestClient(app) as c:
        try:
            for _ in range(3):
                c.post("/api/samples/run", json={"scenario": "gaps", "mode": "live"})
            recorded = c.post("/api/samples/run", json={"scenario": "gaps", "mode": "recorded"}).json()["id"]
            assert finish(c, recorded)["status"] == "completed"
        finally:
            release.set()


def test_page_is_revalidated_and_assets_are_cached(settings, tmp_path):
    (tmp_path / "dist" / "assets").mkdir(parents=True)
    (tmp_path / "dist" / "index.html").write_text("<title>BidProof</title>")
    (tmp_path / "dist" / "assets" / "a-1.js").write_text("1")
    with TestClient(create_app(replace(settings, frontend_dist=tmp_path / "dist"))) as c:
        assert c.get("/").headers["cache-control"] == "no-cache" and c.head("/").status_code == 200
        assert "immutable" in c.get("/assets/a-1.js").headers["cache-control"]
        assert c.get("/api/nothing").status_code == 404


def test_today_is_the_indian_date(settings, monkeypatch):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 12, 26, 20, 0, tzinfo=UTC).astimezone(tz)  # already 27 December in India

    monkeypatch.setattr(service, "datetime", Clock)
    assert service.Service(settings, Store(settings.data_dir), lambda: None)._new("x").as_of.isoformat() == "2026-12-27"


def test_only_sample_pages_are_kept_in_memory(client, live):
    routes._sample_pages.clear()
    uploaded = live.post("/api/analyses", files=files()).json()["id"]
    finish(live, uploaded)
    assert live.get(f"/api/analyses/{uploaded}/documents/T1/pages/1.png").status_code == 200
    assert not routes._sample_pages
    sample = client.post("/api/samples/run", json={"scenario": "gaps", "mode": "recorded"}).json()["id"]
    finish(client, sample)
    first = client.get(f"/api/analyses/{sample}/documents/T1/pages/3.png").content
    assert list(routes._sample_pages.values()) == [first]
    assert client.get(f"/api/analyses/{sample}/documents/T1/pages/3.png").content == first
    assert client.get(f"/api/analyses/{sample}/documents/T1/pages/99.png").status_code == 404
    small = client.get(f"/api/analyses/{sample}/documents/T1/pages/3.png?small=true").content
    assert small[:4] == b"\x89PNG" and len(small) < len(first) / 3 and len(routes._sample_pages) == 2


def test_pdf_never_drops_characters_the_font_cannot_draw(client):
    sample = client.post("/api/samples/run", json={"scenario": "ready", "mode": "recorded"}).json()["id"]
    finish(client, sample)
    a = client.app.state.service.get(sample)
    a.requirements[0].title = "\u0c95\u0ca8\u0ccd\u0ca8\u0ca1 GST"  # Kannada, which the bundled font does not cover
    pages = parse_pdf(to_pdf(a), max_bytes=10**7, max_pages=20)
    text = " ".join(" ".join(p.text for p in pages).split())
    assert "\u20b982,66,667 >= \u20b950,00,000" in text
    assert "????? GST" in text


def test_the_dossier_marks_a_quotation_only_if_it_was_verified(client):
    sample = client.post("/api/samples/run", json={"scenario": "gaps", "mode": "recorded"}).json()["id"]
    finish(client, sample)
    a = client.app.state.service.get(sample)
    read = lambda: " ".join(" ".join(p.text for p in parse_pdf(to_pdf(a), max_bytes=10**7, max_pages=20)).split())
    text = read()
    assert "The rule overruled Gemini" in text and "12 days short" in text and "not found word for word" not in text
    a.requirements[0].citation.verified = False
    assert read().count("not found word for word") == 1
