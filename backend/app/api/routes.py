"""HTTP API. Analyses are reachable only through their unguessable ID; there is no endpoint that lists them."""
from __future__ import annotations

import base64
import threading
import time
from collections import defaultdict, deque
from typing import Annotated, Literal

from fastapi import APIRouter, File, HTTPException, Request, Response, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from ..documents.pdf import PdfError, parse_pdf, render_page
from ..export.dossier import to_csv, to_pdf
from ..samples import SCENARIOS
from ..schemas import Analysis
from ..service import Service, safe_name

router = APIRouter(prefix="/api")
_recent: dict[str, deque[float]] = defaultdict(deque)
_everyone: deque[float] = deque()
_limit_lock = threading.Lock()
# Rendered pages of the few sample files. Pages of uploaded documents are never kept, so deleting a check removes them.
_sample_pages: dict[tuple[str, int, bool], bytes] = {}
SMALL = 260  # pixels across, for the page previews


def _service(request: Request) -> Service:
    return request.app.state.service


def public_view(a: Analysis) -> dict:
    """Everything the interface needs. Server paths, hashes and raw page text stay on the server."""
    body = a.model_dump(mode="json", exclude={"documents": {"__all__": {"path", "sha256", "pages"}}})
    for view, doc in zip(body["documents"], a.documents, strict=True):
        view["pages"] = [{"number": p.number, "state": p.state, "width": p.width, "height": p.height} for p in doc.pages]
    return body


def _load(request: Request, analysis_id: str) -> Analysis:
    a = _service(request).get(analysis_id)
    if a is None:
        raise HTTPException(404, "This analysis does not exist or has been deleted.")
    return a


def _client(request: Request) -> str:
    """The visitor's address. Hosts such as Render sit behind Cloudflare, which sets CF-Connecting-IP itself. The last
    X-Forwarded-For entry there is a shared proxy, so it is only a fallback. Headers can be forged when the server is
    reached directly, which is why a limit for all visitors together also applies."""
    forwarded = request.headers.get("x-forwarded-for", "").rsplit(",", 1)[-1].strip()
    return request.headers.get("cf-connecting-ip", "").strip() or forwarded or (request.client.host if request.client else "unknown")


def _limit_live_runs(request: Request) -> None:
    service = _service(request)
    if not service.settings.has_key:
        raise HTTPException(503, "Live analysis needs a Gemini API key on the server. You can still open a recorded sample run.")
    now, client = time.monotonic(), _client(request)
    with _limit_lock:
        runs = _recent[client]
        for times, window in ((runs, 3600), (_everyone, 86400)):
            while times and now - times[0] > window:
                times.popleft()
        if len(runs) >= service.settings.live_runs_per_hour:
            raise HTTPException(429, "You have reached the hourly limit for live runs. Recorded sample runs are not limited.")
        if len(_everyone) >= service.settings.live_runs_per_day:
            raise HTTPException(429, "This server has used its live runs for today. Recorded sample runs are not limited.")
        runs.append(now)
        _everyone.append(now)


@router.get("/health")
def health(request: Request) -> dict:
    s = _service(request).settings
    return {"ok": True, "live_available": s.has_key, "model": s.gemini_model, "fallback_models": list(s.gemini_fallback_models),
            "limits": {"max_file_mb": s.max_file_mb, "max_files": s.max_files, "max_pages": s.max_pages_per_file},
            "retention_hours": s.retention_hours}


@router.get("/samples")
def samples(request: Request) -> list[dict]:
    return _service(request).scenarios()


@router.get("/samples/files/{path:path}")
def sample_file(request: Request, path: str) -> FileResponse:
    found = _service(request).sample_file(path)
    if not found:
        raise HTTPException(404, "There is no such sample file.")
    return FileResponse(found, media_type="application/pdf", filename=found.name)


class SampleRequest(BaseModel):
    scenario: str
    mode: Literal["live", "recorded"] = "recorded"


@router.post("/samples/run", status_code=202)
def run_sample(request: Request, body: SampleRequest) -> dict:
    service = _service(request)
    scenario = SCENARIOS.get(body.scenario)
    if scenario is None:
        raise HTTPException(404, "There is no such sample.")
    if body.mode == "live":
        _limit_live_runs(request)
    a = service.create_from_sample(scenario, body.mode)
    service.start(a, scenario)
    return {"id": a.id}


@router.post("/validate")
async def validate(request: Request, file: Annotated[UploadFile, File()]) -> dict:
    """Checks one file as soon as it is chosen, so problems show up before the run. Returns a small picture of its first
    page, so that people see which paper they added. Nothing is stored."""
    s = _service(request).settings
    data = await file.read(s.max_file_mb * 1024 * 1024 + 1)
    try:
        pages = await run_in_threadpool(parse_pdf, data, max_bytes=s.max_file_mb * 1024 * 1024, max_pages=s.max_pages_per_file)
    except PdfError as exc:
        raise HTTPException(422, str(exc)) from exc
    try:
        first = await run_in_threadpool(render_page, data, 1, width_px=SMALL, kind="WEBP")
        preview = f"data:image/webp;base64,{base64.b64encode(first).decode()}"
    except (PdfError, OSError, ValueError):
        preview = ""  # the picture is a convenience, and the file itself has passed
    return {"pages": len(pages), "unreadable_pages": [p.number for p in pages if p.state == "unreadable"], "preview": preview}


@router.post("/analyses", status_code=202)
async def create(request: Request, tender: Annotated[list[UploadFile], File()], vendor: Annotated[list[UploadFile], File()]) -> dict:
    service, s = _service(request), _service(request).settings
    if len(tender) + len(vendor) > s.max_files:
        raise HTTPException(422, f"Upload at most {s.max_files} files at a time.")
    limit = s.max_file_mb * 1024 * 1024

    async def read(files: list[UploadFile]) -> list[tuple[str, bytes]]:
        out = []
        for f in files:
            data = await f.read(limit + 1)
            try:
                await run_in_threadpool(parse_pdf, data, max_bytes=limit, max_pages=s.max_pages_per_file)
            except PdfError as exc:
                raise HTTPException(422, f"{safe_name(f.filename or '')}: {exc}") from exc
            out.append((f.filename or "document.pdf", data))
        return out

    tender_files, vendor_files = await read(tender), await read(vendor)
    _limit_live_runs(request)
    a = await run_in_threadpool(service.create_from_uploads, tender_files, vendor_files)
    service.start(a)
    return {"id": a.id}


@router.get("/analyses/{analysis_id}")
def read_analysis(request: Request, analysis_id: str) -> dict:
    return public_view(_load(request, analysis_id))


@router.post("/analyses/{analysis_id}/retry", status_code=202)
def retry_analysis(request: Request, analysis_id: str) -> dict:
    a = _load(request, analysis_id)
    if a.mode != "live" or a.status not in {"failed", "partial"}:
        raise HTTPException(409, "Only a live run that did not finish can be run again.")
    _limit_live_runs(request)
    if not _service(request).retry(a):
        raise HTTPException(409, "This analysis is already running.")
    return {"id": a.id}


@router.delete("/analyses/{analysis_id}", status_code=204)
def delete_analysis(request: Request, analysis_id: str) -> Response:
    result = _service(request).delete(analysis_id)
    if result is None:
        raise HTTPException(409, "This analysis is still running. Delete it when it has finished.")
    if not result:
        raise HTTPException(404, "This analysis does not exist or has been deleted.")
    return Response(status_code=204)


@router.get("/analyses/{analysis_id}/documents/{document_id}/pages/{page}.png")
def page_image(request: Request, analysis_id: str, document_id: str, page: int, small: bool = False) -> Response:
    a = _load(request, analysis_id)
    doc = a.document(document_id)
    if doc is None:
        raise HTTPException(404, "That document does not exist.")
    image = _sample_pages.get((doc.sha256, page, small)) if a.synthetic else None
    if image is None:
        try:
            image = render_page(doc.path, page, **({"width_px": SMALL} if small else {}))
        except (PdfError, OSError) as exc:
            raise HTTPException(404, "That page could not be shown.") from exc
        if a.synthetic:
            _sample_pages[doc.sha256, page, small] = image
    return Response(image, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


@router.get("/analyses/{analysis_id}/export.{kind}")
def export(request: Request, analysis_id: str, kind: Literal["pdf", "csv"]) -> Response:
    a = _load(request, analysis_id)
    if a.readiness is None:
        raise HTTPException(409, "The dossier is available when the analysis has finished.")
    data, media = (to_pdf(a), "application/pdf") if kind == "pdf" else (to_csv(a), "text/csv; charset=utf-8")
    name = "bidproof-readiness-dossier.pdf" if kind == "pdf" else "bidproof-compliance-matrix.csv"
    return Response(data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}"'})
