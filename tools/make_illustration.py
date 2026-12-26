"""Renders the page excerpts on the home page from the synthetic sample files, with the positions of the marks.

Run from the repository root:  uv run --project backend python tools/make_illustration.py
"""
import io
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.documents.citations import find_quote  # noqa: E402
from app.documents.pdf import boxes_for_range, parse_pdf, render_page  # noqa: E402


def excerpt(source: str, page: int, marks: list[str], show: list[str], name: str, pad: float = 0.005, until: str = "") -> None:
    """Crops a page to the lines from the first to the last text in `show`, and to what is printed there. Records the marks.

    With `until`, the excerpt ends shortly after that text, so that a wide and half-empty table can be shown larger.
    """
    path = ROOT / "samples" / source
    text = parse_pdf(path.read_bytes(), max_bytes=10**8, max_pages=99)[page - 1]
    image = Image.open(io.BytesIO(render_page(path, page, width_px=2000))).convert("RGB")
    w, h = image.size
    boxes = lambda q: boxes_for_range(path, page, *find_quote(text, q))  # noqa: E731
    lines = [b for q in show for b in boxes(q)]
    top, bottom = min(b.y for b in lines) - pad, max(b.y + b.h for b in lines) + pad
    printed = ImageChops.invert(image.crop((0, int(top * h), w, int(bottom * h))).convert("L")).point(lambda v: 255 * (v > 60)).getbbox()
    left, right = printed[0] / w - 0.012, printed[2] / w + 0.012
    if until:
        right = max(b.x + b.w for b in boxes(until)) + 0.075
    crop = image.crop((int(left * w), int(top * h), int(right * w), int(bottom * h)))
    crop.save(ROOT / "frontend" / "public" / f"proof-{name}.webp", quality=86, method=6)
    print(name, crop.size, "about", round((right - left) * 595), "points wide")
    out[name] = {"src": f"/proof-{name}.webp", "width": crop.width, "height": crop.height, "boxes": [
        {"x": round((b.x - left) / (right - left), 4), "y": round((b.y - top) / (bottom - top), 4),
         "w": round(b.w / (right - left), 4), "h": round(b.h / (bottom - top), 4)} for q in marks for b in boxes(q)]}


out: dict[str, dict] = {}
TENDER = "tender/SAMPLE-Tender-LED-Street-Lights.pdf"
excerpt(TENDER, 3, ["minimum average annual turnover of Rs. 50,00,000"], ["Financial capacity.", "shall be enclosed with the technical bid."], "clause")
excerpt("vendor-shakti-deep/04-CA-Turnover-Certificate.pdf", 2, ["2023-24 Rs. 36,80,000", "2024-25 Rs. 41,20,000", "2025-26 Rs. 35,20,000"],
        ["Financial year", "Rs. 35,20,000"], "evidence", 0.0062, "Rs. 35,20,000")
excerpt("vendor-shakti-deep/06-ISO-9001-Certificate.pdf", 1, ["Valid until 10 January 2027"], ["Date of issue", "Valid until 10 January 2027"],
        "certificate", 0.0062, "Valid until 10 January 2027")
excerpt(TENDER, 1, ["Last date and time for submission of bids 22 January 2027, 3:00 PM"],
        ["Last date for submission of pre-bid queries", "Last date and time for submission of bids"], "closing", 0.0062, "22 January 2027, 3:00 PM")
(ROOT / "frontend" / "src" / "illustration.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")
