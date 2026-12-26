"""Application entry point. Serves the API and, when it has been built, the web interface."""
from __future__ import annotations

import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .api.routes import router
from .config import Settings, get_settings
from .service import Service
from .store import Store

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
for noisy in ("httpx", "httpx2", "google_genai", "google_genai.models"):
    logging.getLogger(noisy).setLevel(logging.WARNING)

CSP = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
       "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")


def create_app(settings: Settings | None = None, llm_factory=None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        store = Store(settings.data_dir)
        store.fail_interrupted()
        app.state.service = Service(settings, store, llm_factory)

        async def purge():
            while True:
                await asyncio.to_thread(store.purge_older_than, settings.retention_hours)
                await asyncio.sleep(900)

        task = asyncio.create_task(purge())
        yield
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
        app.state.service.close()
        store.close()

    app = FastAPI(title="BidProof API", version="0.1.0", lifespan=lifespan, docs_url="/api/docs", openapi_url="/api/openapi.json",
                  redoc_url=None, description="Evidence-grounded tender readiness. Decision support, not an eligibility decision.")
    app.include_router(router)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        ceiling = settings.max_files * settings.max_file_mb * 1024 * 1024
        if int(request.headers.get("content-length") or 0) > ceiling:
            return JSONResponse({"detail": "This upload is too large."}, status_code=413)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        path = request.url.path
        if not path.startswith("/api/"):
            # File names under /assets change with their content. The page itself must be fresh after a new release.
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if path.startswith("/assets/") else "no-cache"
        if not path.startswith("/api/docs"):
            response.headers["Content-Security-Policy"] = CSP
        return response

    dist = settings.frontend_dist
    if (dist / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
        def spa(path: str):
            if path.startswith("api/"):
                return JSONResponse({"detail": "Not found."}, status_code=404)
            file = (dist / path).resolve()
            inside = file.is_relative_to(dist.resolve())
            return FileResponse(file if path and inside and file.is_file() else dist / "index.html")

    return app


app = create_app()
