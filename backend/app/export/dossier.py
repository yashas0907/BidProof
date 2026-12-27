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
from reportlab.platypus import BaseDocTemplate, Flowable, Frame, KeepTogether, PageTemplate, Paragraph, Spacer, Table, TableStyle

from ..rules.dates import format_day
from ..schemas import Analysis, Citation, Measure, Status, Verdict

DISCLAIMER = ("Decision support only. This is not legal advice or an official eligibility decision. The tender documents and the "
              "procuring authority prevail.")
# The same colours as the app: baize green for the frame, yellow only for verified quotations, and one colour for each result.
STATUS = {Status.SUPPORTED: ("Supported", "#12653D"), Status.NOT_MET: ("Not met", "#B3231C"),
          Status.MISSING: ("Evidence missing", "#8A4500"), Status.REVIEW: ("Needs review", "#7A2A6C"),
          Status.PENDING: ("Not assessed", "#55514A")}
VERDICT = {Verdict.BID: ("BID", "#12653D"), Verdict.DONT_BID: ("DON'T BID", "#B3231C"),
           Verdict.REVIEW: ("NEEDS HUMAN REVIEW", "#7A2A6C")}
BASIS = {"rule": "Rule check", "rule_and_ai": "Rule check, with AI judging relevance", "ai": "AI suggestion, not confirmed by a rule", "none": "-"}
INK, MUTED, LINE = colors.HexColor("#1A1916"), colors.HexColor("#55514A"), colors.HexColor("#D3D0C5")
DESK, MARK = colors.HexColor("#173A2D"), colors.HexColor("#FFE433")
WIDTH = 174 * mm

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


def _hatch(canvas, x: float, y: float, w: float, h: float, color) -> None:
    """Missing proof, drawn as slanted lines in the colour of the result."""
    if w <= 0:
        return
    canvas.saveState()
    area = canvas.beginPath()
    area.rect(x, y, w, h)
    canvas.clipPath(area, stroke=0)
    canvas.setStrokeColor(color)
    canvas.setLineWidth(1)
    at = x - h
    while at < x + w:
        canvas.line(at, y, at + h, y + h)
        at += 4
    canvas.restoreState()


def _stroke(canvas, x: float, y: float, w: float, h: float, status: Status, m: Measure | None) -> float:
    """One clause as one stroke: yellow as far as the documents prove it, hatched where proof is missing. Returns where the yellow ends."""
    share = 1.0 if status == Status.SUPPORTED else max(0.0, min(1.0, m.have / max(m.need, 1))) if m and status == Status.NOT_MET else 0.0
    canvas.setFillColor(MARK)
    canvas.rect(x, y, w * share, h, stroke=0, fill=1)
    _hatch(canvas, x + w * share, y, w * (1 - share), h, colors.HexColor(STATUS[status][1]))
    return x + w * share


class _Tally(Flowable):
    """The strokes of all mandatory clauses with their numbers, in tender order."""

    def __init__(self, clauses: list[tuple[str, Status, Measure | None]], font: str):
        super().__init__()
        self.clauses, self.font, self.width, self.height = clauses, font, WIDTH, 24

    def draw(self):
        gap = 4 if len(self.clauses) < 40 else 1
        w = min(20 * mm, (WIDTH - gap * (len(self.clauses) - 1)) / max(1, len(self.clauses)))
        for i, (number, status, m) in enumerate(self.clauses):
            _stroke(self.canv, i * (w + gap), 11, w, 13, status, m)
            if w > 24:  # with many clauses the strokes stay, and the numbers go
                self.canv.setFont(self.font, 7.5)
                self.canv.setFillColor(MUTED)
                self.canv.drawString(i * (w + gap), 2, _drawable(number, self.font)[:9])


class _Gap(Flowable):
    """The stroke of one measured clause, drawn large and to scale. Its right end is the requirement."""

    def __init__(self, status: Status, m: Measure, fonts: tuple[str, str]):
        super().__init__()
        self.status, self.m, self.fonts, self.width, self.height = status, m, fonts, WIDTH, 36

    def draw(self):
        c, m, (regular, bold) = self.canv, self.m, self.fonts
        short = m.have < m.need
        end = _stroke(c, 0, 16, WIDTH, 18, self.status, m)
        have, need, gap = (_drawable(x, bold) for x in (m.have_text, m.need_text, m.gap_text))
        c.setFillColor(INK)
        c.setFont(bold, 9)
        inside = c.stringWidth(have, bold, 9) + 12 < end
        c.drawRightString(end - 6, 22, have) if inside else c.drawString(0, 4, have)
        c.setFont(regular, 8.5)
        if short:
            c.drawRightString(WIDTH, 4, need)
            right = WIDTH - c.stringWidth(need, regular, 8.5) - 10
        else:
            limit = max(0.3, m.need / max(m.have, 1)) * WIDTH
            c.rect(limit - 1, 16, 2, 18, stroke=0, fill=1)
            c.drawRightString(max(limit, c.stringWidth(need, regular, 8.5)), 4, need)
            right = WIDTH
        c.setFont(bold, 10)
        c.setFillColor(colors.HexColor(STATUS[self.status][1]))
        c.drawRightString(right, 4, gap)


def to_pdf(a: Analysis) -> bytes:
    regular, bold = _fonts()
    text = lambda name, **kw: ParagraphStyle(name, **{"fontName": regular, "fontSize": 9, "leading": 13, "textColor": INK, **kw})  # noqa: E731
    body, small = text("body"), text("small", fontSize=7.8, leading=11, textColor=MUTED)
    h2 = text("h2", fontName=bold, fontSize=14, leading=19, spaceBefore=14, spaceAfter=5)
    strong = text("strong", fontName=bold)
    clean = lambda s: escape(_drawable(str(s), regular))  # noqa: E731
    p = lambda s, style=body: Paragraph(clean(s).replace("\n", "<br/>"), style)  # noqa: E731


    def quote(c: Citation) -> str:
        """Yellow is a promise that the words were found on that page, so any other quotation goes without it."""
        words, source = clean(" ".join(c.quote.split())), f"<font color='#55514A'>{clean(_source(a, c))}</font>"
        return f"<font backColor='#FFE433'>{words}</font> {source}" if c.verified else f"“{words}” {source}, not found word for word"


    def footer(canvas, doc):
        canvas.saveState()
        if doc.page == 1:
            top = A4[1] - 22 * mm
            canvas.setFillColor(DESK)
            canvas.rect(0, top, A4[0], 22 * mm, stroke=0, fill=1)
            canvas.setFont(bold, 15)
            canvas.setFillColor(colors.white)
            canvas.drawString(18 * mm, top + 8.5 * mm, "Bid")
            x = 18 * mm + canvas.stringWidth("Bid", bold, 15) + 1.5
            canvas.setFillColor(MARK)
            canvas.rect(x, top + 6.7 * mm, canvas.stringWidth("Proof", bold, 15) + 6, 7.2 * mm, stroke=0, fill=1)
            canvas.setFillColor(INK)
            canvas.drawString(x + 3, top + 8.5 * mm, "Proof")
            canvas.setFont(regular, 9)
            canvas.setFillColor(colors.white)
            canvas.drawRightString(A4[0] - 18 * mm, top + 8.7 * mm, "Bid readiness dossier")
        canvas.setFont(regular, 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(18 * mm, 10 * mm, DISCLAIMER[:150])
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
        if a.synthetic:
            canvas.setFillColor(colors.HexColor("#8A4500"))
            canvas.drawString(18 * mm, A4[1] - (28 if doc.page == 1 else 11) * mm, "SYNTHETIC SAMPLE DATA. Not a real tender or business.")
        canvas.restoreState()

    name, color = VERDICT[a.readiness.verdict]
    due = a.key_date("bid_submission")
    story = [
        Spacer(1, 19 * mm), Paragraph(name, text("verdict", fontName=bold, fontSize=34, leading=40, textColor=colors.HexColor(color))),
        p(a.readiness.headline + (f". Bids close {format_day(due.day)}." if due else "."), text("headline", fontSize=11.5, leading=17)), Spacer(1, 7),
        _Tally([(r.clause or r.id, a.finding(r.id).status, a.finding(r.id).measure) for r in a.requirements if r.mandatory], regular), Spacer(1, 4),
        p(f"{a.readiness.mandatory_supported} of {a.readiness.mandatory_total} mandatory requirements have verified support.", strong),
        *[p(f"• {r}") for r in a.readiness.reasons], Spacer(1, 8),
        p(a.tender_title or "Tender", strong), p(", ".join(x for x in (a.tender_number, a.authority) if x), small),
        p(f"Prepared for {a.vendor_name or 'the vendor'} on {format_day(a.as_of)}"
          + (f". Recorded sample run from {format_day(date.fromisoformat(a.recorded_on))}" if a.mode == "recorded" else ""), small),
    ]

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
        if f.computation and not (f.measure and f.measure.unit == "days"):  # two dates need no calculation, the stroke shows them
            lines.append([p(f"Calculation: {f.computation}"), ""])
        if f.measure:
            lines.append([_Gap(f.status, f.measure, (regular, bold)), ""])
        if f.overruled:
            lines.append([Paragraph(f"The rule overruled Gemini, which had said: <strike>“{clean(f.ai_rationale)}”</strike>", text(f"o{r.id}", textColor=colors.HexColor("#B3231C"))), ""])
        lines.append([Paragraph(f"The tender asks: {quote(r.citation)}", body), ""])
        for e in (a.evidence_item(i) for i in f.evidence_ids):
            lines.append([Paragraph(f"The evidence shows: {quote(e.citation)}", body), ""])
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
