"""Readiness dossier (PDF) and compliance matrix (CSV), built only from the verified analysis."""
from __future__ import annotations

import csv
import io
from datetime import UTC, date, datetime
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import BaseDocTemplate, Frame, KeepTogether, PageTemplate, Paragraph, Spacer, Table, TableStyle

from ..rules.dates import format_day
from ..schemas import Analysis, Citation, Status, Verdict

DISCLAIMER = ("Decision support only. This is not legal advice or an official eligibility decision. The tender documents and the "
              "procuring authority prevail.")
STATUS = {Status.SUPPORTED: ("Supported", "#1B6B46"), Status.NOT_MET: ("Not met", "#B3261E"),
          Status.MISSING: ("Evidence missing", "#A34A00"), Status.REVIEW: ("Needs review", "#6A4BA3"),
          Status.PENDING: ("Not assessed", "#5B6470")}
VERDICT = {Verdict.BID: ("BID", "#1B6B46"), Verdict.DONT_BID: ("DON'T BID", "#B3261E"),
           Verdict.REVIEW: ("NEEDS HUMAN REVIEW", "#6A4BA3")}
BASIS = {"rule": "Rule check", "rule_and_ai": "Rule check, with AI judging relevance", "ai": "AI suggestion, not confirmed by a rule", "none": "-"}
INK, MUTED, LINE = colors.HexColor("#17202B"), colors.HexColor("#5B6470"), colors.HexColor("#CBD2DA")

_FONTS = Path(__file__).parent / "fonts"


def _fonts() -> tuple[str, str]:
    """The standard PDF fonts have no rupee sign, so a bundled open font is used."""
    try:
        if "Dossier" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("Dossier", str(_FONTS / "NotoSans-Regular.ttf")))
            pdfmetrics.registerFont(TTFont("Dossier-Bold", str(_FONTS / "NotoSans-Bold.ttf")))
        return "Dossier", "Dossier-Bold"
    except OSError:
        return "Helvetica", "Helvetica-Bold"


def _source(a: Analysis, c: Citation) -> str:
    doc = a.document(c.document_id)
    return f"{doc.filename if doc else c.document_id}, page {c.page}"


def to_csv(a: Analysis) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["Clause", "Requirement", "Mandatory", "Status", "Decided by", "Explanation", "Calculation", "Tender source",
                     "Tender text", "Evidence source", "Evidence text"])
    for r in a.requirements:
        f = a.finding(r.id)
        ev = [e for i in f.evidence_ids if (e := a.evidence_item(i))]
        writer.writerow([_cell(x) for x in (
            r.clause, r.title, "Yes" if r.mandatory else "No", STATUS[f.status][0], BASIS[f.basis], f.explanation, f.computation,
            _source(a, r.citation), " ".join(r.citation.quote.split()), " | ".join(_source(a, e.citation) for e in ev),
            " | ".join(" ".join(e.citation.quote.split()) for e in ev))])
    return b"\xef\xbb\xbf" + buffer.getvalue().encode("utf-8")


def _cell(value: str) -> str:
    """Stops text from an uploaded document being run as a spreadsheet formula."""
    return "'" + value if value[:1] in ("=", "+", "-", "@", "\t", "\r") else value


_SUBSTITUTES = {"\u2265": ">=", "\u2264": "<=", "\u2212": "-", "\u00a0": " ", "\u200b": ""}


def _drawable(value: str, font: str) -> str:
    """Characters the bundled font lacks would vanish from the page without a trace, so they are replaced visibly."""
    glyphs = getattr(pdfmetrics.getFont(font).face, "charToGlyph", range(32, 127))  # the built-in fallback font has no table
    return "".join(c if c in "\n\t" or ord(c) in glyphs else _SUBSTITUTES.get(c, "?") for c in value)


def to_pdf(a: Analysis) -> bytes:
    regular, bold = _fonts()
    text = lambda name, **kw: ParagraphStyle(name, **{"fontName": regular, "fontSize": 9, "leading": 13, "textColor": INK, **kw})  # noqa: E731
    body, small = text("body"), text("small", fontSize=7.8, leading=11, textColor=MUTED)
    h1 = text("h1", fontName=bold, fontSize=18, leading=24)
    h2 = text("h2", fontName=bold, fontSize=12, leading=17, spaceBefore=12, spaceAfter=5)
    strong = text("strong", fontName=bold)
    clean = lambda s: escape(_drawable(str(s), regular))  # noqa: E731
    p = lambda s, style=body: Paragraph(clean(s).replace("\n", "<br/>"), style)  # noqa: E731

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont(regular, 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(18 * mm, 10 * mm, DISCLAIMER[:150])
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
        if a.synthetic:
            canvas.setFillColor(colors.HexColor("#A34A00"))
            canvas.drawString(18 * mm, A4[1] - 11 * mm, "SYNTHETIC SAMPLE DATA. Not a real tender or business.")
        canvas.restoreState()

    name, color = VERDICT[a.readiness.verdict]
    due = a.key_date("bid_submission")
    story = [
        p("Bid readiness dossier", h1), p(a.tender_title or "Tender", strong),
        p(" | ".join(x for x in (a.tender_number, a.authority, f"Bids close {format_day(due.day)}" if due else "") if x), small),
        p(f"Prepared for {a.vendor_name or 'the vendor'} on {format_day(a.as_of)}"
          + (f". Recorded sample run from {format_day(date.fromisoformat(a.recorded_on))}" if a.mode == "recorded" else ""), small), Spacer(1, 10),
    ]
    banner = Table([[Paragraph(name, text("v", fontName=bold, fontSize=15, leading=20, textColor=colors.white)),
                     Paragraph(clean(a.readiness.headline), text("vh", textColor=colors.white, fontSize=10, leading=14))]],
                   colWidths=[62 * mm, 112 * mm])
    banner.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor(color)), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                                ("LEFTPADDING", (0, 0), (-1, -1), 10), ("TOPPADDING", (0, 0), (-1, -1), 9), ("BOTTOMPADDING", (0, 0), (-1, -1), 11)]))
    story += [banner, Spacer(1, 6), *[p(f"• {r}") for r in a.readiness.reasons],
              p(f"{a.readiness.mandatory_supported} of {a.readiness.mandatory_total} mandatory requirements have verified support.", small)]

    if a.actions:
        rows = [[p("Next step", strong), p("Detail", strong), p("By", strong)]]
        rows += [[p(x.title), p(x.detail), p(f"{format_day(x.due)}\n{x.due_label}" if x.due else "-")] for x in a.actions]
        story += [p("Action plan", h2), _grid(rows, [48, 96, 30])]

    story.append(p("Compliance matrix", h2))
    for r in a.requirements:
        f = a.finding(r.id)
        label, tone = STATUS[f.status]
        lines = [[Paragraph(f"{clean(r.clause)} {clean(r.title)}" + ("" if r.mandatory else " (desirable)"), strong),
                  Paragraph(label, text(f"s{r.id}", fontName=bold, textColor=colors.HexColor(tone), alignment=2))],
                 [p(f.explanation), ""]]
        if f.computation:
            lines.append([p(f"Calculation: {f.computation}"), ""])
        lines.append([p(f"Tender: “{' '.join(r.citation.quote.split())}” ({_source(a, r.citation)})", small), ""])
        for e in (a.evidence_item(i) for i in f.evidence_ids):
            lines.append([p(f"Evidence: “{' '.join(e.citation.quote.split())}” ({_source(a, e.citation)})", small), ""])
        lines.append([p(f"Decided by: {BASIS[f.basis]}", small), ""])
        t = Table(lines, colWidths=[136 * mm, 38 * mm])
        t.setStyle(TableStyle([*[("SPAN", (0, i), (1, i)) for i in range(1, len(lines))], ("LINEBELOW", (0, -1), (-1, -1), 0.5, LINE),
                               ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, -1), (-1, -1), 7)]))
        story.append(KeepTogether(t))

    if a.integrity:
        rows = [[p("Check", strong), p("Result", strong), p("Detail", strong)]]
        rows += [[p(c.title), p({"pass": "Pass", "warn": "Check", "fail": "Fail"}[c.outcome]), p(c.detail)] for c in a.integrity]
        story += [p("Document consistency", h2), _grid(rows, [52, 18, 104])]
    if a.clarification_letter:
        story += [p("Draft clarification letter", h2), p(a.clarification_letter)]
    story += [p("How this was produced", h2),
              p(f"The agent made {len([t for t in a.trace if t.actor == 'tool'])} tool calls using {', '.join(a.models_used) or 'no model'}. "
                "Quotations were checked word for word against the cited page. Amounts, dates and the verdict were computed by fixed "
                f"rules. Exported {datetime.now(UTC):%d %b %Y %H:%M} UTC.", small), p(DISCLAIMER, small)]
    buffer = io.BytesIO()
    frame = Frame(18 * mm, 17 * mm, A4[0] - 36 * mm, A4[1] - 34 * mm, leftPadding=0, rightPadding=0)
    doc = BaseDocTemplate(buffer, pagesize=A4, title="Bid readiness dossier", author="BidProof")
    doc.addPageTemplates(PageTemplate("page", frame, onPage=footer))
    doc.build(story)
    return buffer.getvalue()


def _grid(rows, widths) -> Table:
    t = Table(rows, colWidths=[w * mm for w in widths], repeatRows=1)
    t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.5, LINE), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                           ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    return t
