"""Renders the two page excerpts on the home page from the synthetic sample files, with the positions of the marks.

Run from the repository root:  uv run --project backend python tools/make_illustration.py
"""
import io
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.documents.citations import find_quote  # noqa: E402
from app.documents.pdf import boxes_for_range, parse_pdf, render_page  # noqa: E402


def excerpt(source: str, page: int, marks: list[str], show: list[str], name: str, left: float, right: float, pad: float) -> None:
    """Crops a page to the lines from the first to the last text in `show`. Records where each quotation is in the crop."""
    path = ROOT / "samples" / source
    text = parse_pdf(path.read_bytes(), max_bytes=10**8, max_pages=99)[page - 1]
    image = Image.open(io.BytesIO(render_page(path, page, width_px=1700))).convert("RGB")
    w, h = image.size
    boxes = lambda q: boxes_for_range(path, page, *find_quote(text, q))  # noqa: E731
    lines = [b for q in show for b in boxes(q)]
    top, bottom = min(b.y for b in lines) - pad, max(b.y + b.h for b in lines) + pad
    crop = image.crop((int(left * w), int(top * h), int(right * w), int(bottom * h)))
    crop.save(ROOT / "frontend" / "public" / f"proof-{name}.webp", quality=88, method=6)
    out[name] = {"src": f"/proof-{name}.webp", "width": crop.width, "height": crop.height, "boxes": [
        {"x": round((b.x - left) / (right - left), 4), "y": round((b.y - top) / (bottom - top), 4),
         "w": round(b.w / (right - left), 4), "h": round(b.h / (bottom - top), 4)} for q in marks for b in boxes(q)]}


out: dict[str, dict] = {}
excerpt("tender/SAMPLE-Tender-LED-Street-Lights.pdf", 3, ["minimum average annual turnover of Rs. 50,00,000"],
        ["Financial capacity.", "shall be submitted in support."], "clause", 0.08, 0.93, 0.003)
excerpt("vendor-shakti-deep/04-CA-Turnover-Certificate.pdf", 2, ["Rs. 36,80,000", "Rs. 41,20,000", "Rs. 35,20,000"],
        ["Financial year", "Rs. 35,20,000"], "evidence", 0.16, 0.84, 0.0062)
(ROOT / "frontend" / "src" / "illustration.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")
