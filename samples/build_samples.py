"""Builds the synthetic BidProof sample pack (tender, corrigendum and two vendor packs).

Every organisation, person, number and document here is fictional. PANs use the
serial 0000, which is never issued, so no identifier can belong to a real business.

Run from the repository root:  uv run --project backend python samples/build_samples.py
"""
from __future__ import annotations

from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).parent
BANNER = "SYNTHETIC SAMPLE - created for a software demonstration - not a real tender, company or certificate"

BODY = ParagraphStyle("body", fontName="Times-Roman", fontSize=11, leading=16, spaceAfter=7)
CLAUSE = ParagraphStyle("clause", parent=BODY, leftIndent=30, firstLineIndent=-30)
H1 = ParagraphStyle("h1", fontName="Times-Bold", fontSize=15, leading=20, alignment=TA_CENTER, spaceAfter=6)
H2 = ParagraphStyle("h2", fontName="Times-Bold", fontSize=12, leading=17, spaceBefore=8, spaceAfter=6)
CENTER = ParagraphStyle("center", parent=BODY, alignment=TA_CENTER)
CELL = ParagraphStyle("cell", parent=BODY, spaceAfter=0, leading=14)


def _decorate(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(colors.HexColor("#9A3412"))
    canvas.setFont("Helvetica-Bold", 7.5)
    canvas.drawCentredString(A4[0] / 2, A4[1] - 11 * mm, BANNER)
    canvas.setFillColor(colors.HexColor("#444444"))
    canvas.setFont("Helvetica", 8)
    canvas.drawString(22 * mm, 10 * mm, doc.title or "")
    canvas.drawRightString(A4[0] - 22 * mm, 10 * mm, f"Page {doc.page}")
    canvas.restoreState()


def build(path: Path, title: str, story: list) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    doc = SimpleDocTemplate(
        str(path), pagesize=A4, title=title, author="BidProof synthetic sample generator",
        leftMargin=22 * mm, rightMargin=22 * mm, topMargin=20 * mm, bottomMargin=20 * mm, invariant=1,
    )
    doc.build(story, onFirstPage=_decorate, onLaterPages=_decorate)
    print("wrote", path.relative_to(ROOT))


def table(rows: list[list[str]], widths: list[float], header: bool = True) -> Table:
    t = Table([[Paragraph(str(c), CELL) for c in r] for r in rows], colWidths=[w * mm for w in widths])
    style = [("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#777777")), ("VALIGN", (0, 0), (-1, -1), "TOP"),
             ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]
    if header:
        style.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8E8E4")))
    t.setStyle(TableStyle(style))
    return t


def gstin(state: str, pan: str) -> str:
    chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    body = f"{state}{pan}1Z"
    total = 0
    for i, ch in enumerate(body):
        product = chars.index(ch) * (2 if i % 2 else 1)
        total += product // 36 + product % 36
    return body + chars[(36 - total % 36) % 36]


P, S = Paragraph, Spacer
AUTHORITY = "Kaveripura Municipal Lighting Board (Fictional)"
TENDER_NO = "SAMPLE/KMLB/2026-27/ELEC/041"


def tender() -> None:
    s: list = [
        P(AUTHORITY, H1), P("NOTICE INVITING TENDER", H1), P(f"Tender No. {TENDER_NO}", CENTER),
        P("Supply of 600 LED Street Light Luminaires (90 W) with Fittings and Accessories", CENTER), S(1, 8),
        P("Sealed bids are invited from eligible bidders under the two-bid system (technical bid and financial bid). "
          "The estimated value of the tender is Rs. 75,00,000 (Rupees Seventy Five Lakh only).", BODY),
        P("SECTION 1 - SCHEDULE OF EVENTS", H2),
        table([["Event", "Date and time (IST)"], ["Date of publication of tender", "18 December 2026"],
               ["Last date for submission of pre-bid queries", "05 January 2027, 5:00 PM"],
               ["Last date and time for submission of bids", "22 January 2027, 3:00 PM"],
               ["Opening of technical bids", "25 January 2027, 11:00 AM"]], [95, 65]),
        S(1, 10),
        P("Bidders are advised to check for corrigenda before submitting their bids. Corrigenda form part of the "
          "tender document.", BODY),
        PageBreak(),
        P("SECTION 2 - SCOPE OF SUPPLY", H2),
        P("2.1&nbsp;&nbsp; The successful bidder shall supply 600 LED street light luminaires of 90 W rating, "
          "ingress protection IP66, together with mounting brackets, connectors and surge protection devices.", CLAUSE),
        P("2.2&nbsp;&nbsp; Material shall be delivered to the Central Stores of the Board, Kaveripura, during working "
          "hours. Freight, insurance and unloading shall be in the scope of the supplier.", CLAUSE),
        P("2.3&nbsp;&nbsp; The Board will inspect the first lot of 50 luminaires before clearing the remaining "
          "quantity for despatch.", CLAUSE),
        table([["Item", "Description", "Quantity"], ["1", "LED street light luminaire, 90 W, IP66", "600 Nos."],
               ["2", "Galvanised mounting bracket", "600 Nos."], ["3", "Surge protection device, 10 kV", "600 Nos."]],
              [20, 105, 35]),
        PageBreak(),
        P("SECTION 3 - ELIGIBILITY CRITERIA", H2),
        P("A bidder who does not satisfy any mandatory criterion below shall be treated as technically "
          "non-responsive. Documentary proof is required for every criterion.", BODY),
        P("3.1&nbsp;&nbsp; <b>Statutory registration.</b> (a) The bidder shall have a valid GST registration and shall "
          "submit a copy of the GST registration certificate. (b) The bidder shall submit a copy of the Permanent "
          "Account Number (PAN) card of the firm.", CLAUSE),
        P("3.2&nbsp;&nbsp; <b>Financial capacity.</b> The bidder shall have a minimum average annual turnover of "
          "Rs. 50,00,000 (Rupees Fifty Lakh only) during the last three financial years, namely 2023-24, 2024-25 and "
          "2025-26. A certificate from a practising Chartered Accountant shall be submitted in support.", CLAUSE),
        P("3.3&nbsp;&nbsp; <b>Electrical licence.</b> The bidder shall hold a valid Electrical Contractor Licence "
          "issued by the State Electrical Inspectorate. A copy of the licence shall be enclosed with the technical "
          "bid.", CLAUSE),
        P("3.4&nbsp;&nbsp; <b>Past experience.</b> The bidder shall have satisfactorily completed an adequate number of "
          "supply orders of similar nature in the recent past for government or reputed organisations.", CLAUSE),
        P("3.5&nbsp;&nbsp; <b>Quality certification.</b> The bidder shall hold a valid ISO 9001 certificate. The "
          "certificate must remain valid on the last date of submission of bids.", CLAUSE),
        PageBreak(),
        P("SECTION 4 - BID SECURITY AND DECLARATIONS", H2),
        P("4.1&nbsp;&nbsp; <b>Earnest Money Deposit.</b> Each bid shall be accompanied by an Earnest Money Deposit (EMD) "
          "of Rs. 1,50,000 in the form of a demand draft or bank guarantee.", CLAUSE),
        P("4.2&nbsp;&nbsp; Micro and Small Enterprises holding a valid Udyam Registration Certificate are exempted from "
          "payment of the Earnest Money Deposit, provided a copy of the certificate is enclosed.", CLAUSE),
        P("4.3&nbsp;&nbsp; <b>Declaration.</b> The bidder shall submit a signed declaration that it has not been "
          "blacklisted or debarred by any government department or public sector undertaking.", CLAUSE),
        P("4.4&nbsp;&nbsp; <b>Service support.</b> It is desirable, but not mandatory, that the bidder has a service "
          "centre within 100 km of Kaveripura.", CLAUSE),
        PageBreak(),
        P("SECTION 5 - CONDITIONS AFTER AWARD", H2),
        P("5.1&nbsp;&nbsp; The successful bidder shall complete delivery within 45 days of the purchase order.", CLAUSE),
        P("5.2&nbsp;&nbsp; The successful bidder shall furnish a performance security of 5% of the contract value "
          "within 14 days of award.", CLAUSE),
        P("5.3&nbsp;&nbsp; Luminaires shall carry a replacement warranty of 24 months from the date of acceptance.", CLAUSE),
        P("SECTION 6 - GENERAL", H2),
        P("6.1&nbsp;&nbsp; Queries shall be addressed in writing to the Superintending Engineer (Stores) before the "
          "last date for pre-bid queries. Replies will be issued as corrigenda.", CLAUSE),
        P("6.2&nbsp;&nbsp; The decision of the Board on the eligibility of a bidder is final.", CLAUSE),
    ]
    build(ROOT / "tender" / "SAMPLE-Tender-LED-Street-Lights.pdf", f"Tender {TENDER_NO}", s)


def corrigendum() -> None:
    s = [
        P(AUTHORITY, H1), P("CORRIGENDUM No. 1", H1), P(f"Tender No. {TENDER_NO}", CENTER),
        P("Date of issue: 24 December 2026", CENTER), S(1, 10),
        P("In response to pre-bid queries, the following amendment is made to the tender document.", BODY),
        P("Clause 3.4 (Past experience) is deleted and replaced by the following:", BODY),
        P("3.4&nbsp;&nbsp; The bidder shall have completed at least 2 supply orders of LED lighting or electrical "
          "fittings, each of value not less than Rs. 10,00,000, on or after 01 April 2023. Copies of the work orders "
          "with proof of completion shall be submitted.", CLAUSE),
        P("All other terms and conditions of the tender, including the last date for submission of bids, remain "
          "unchanged.", BODY),
        S(1, 30), P("Sd/- Superintending Engineer (Stores)", BODY), P(AUTHORITY, BODY),
    ]
    build(ROOT / "tender" / "SAMPLE-Corrigendum-1.pdf", "Corrigendum No. 1", s)


def vendor(folder: str, v: dict) -> None:
    out, name, pan = ROOT / folder, v["name"], v["pan"]
    gst = gstin("29", pan)
    kv = lambda rows: table(rows, [60, 100], header=False)  # noqa: E731

    build(out / "01-GST-Registration.pdf", "GST registration (sample)", [
        P("Form GST REG-06 (Sample)", H1), P("Goods and Services Tax - Registration Certificate", H1), S(1, 8),
        kv([["Registration Number (GSTIN)", gst], ["Legal Name", name], ["Trade Name", name],
            ["Constitution of Business", "Partnership"], ["Address", v["address"]],
            ["Date of Liability", "01 July 2019"], ["Type of Registration", "Regular"], ["Status", "Active"]]),
    ])
    build(out / "02-PAN-Card.pdf", "PAN card (sample)", [
        P("INCOME TAX DEPARTMENT (SAMPLE)", H1), P("Permanent Account Number Card", H1), S(1, 8),
        kv([["Permanent Account Number", pan], ["Name", name], ["Date of Incorporation / Formation", "14 May 2019"]]),
    ])
    build(out / "03-Udyam-Registration.pdf", "Udyam registration (sample)", [
        P("UDYAM REGISTRATION CERTIFICATE (SAMPLE)", H1), S(1, 8),
        kv([["Udyam Registration Number", v["udyam"]], ["Name of Enterprise", name],
            ["Type of Enterprise", v["msme"]], ["Major Activity", "Manufacturing and Trading"],
            ["Date of Udyam Registration", "11 August 2020"]]),
    ])
    build(out / "04-CA-Turnover-Certificate.pdf", "Turnover certificate (sample)", [
        P("R. Iyer &amp; Associates (Fictional), Chartered Accountants", H1), P("TURNOVER CERTIFICATE", H1), S(1, 6),
        P(f"This is to certify that we have examined the books of account of {name}, {v['address']}, PAN {pan}.", BODY),
        P("This certificate is issued at the request of the firm for submission with tender documents. The "
          "year-wise turnover is given in the annexure on the next page.", BODY),
        S(1, 24), P("Sd/- R. Iyer, Partner. Date: 10 December 2026", BODY), PageBreak(),
        P("ANNEXURE - ANNUAL TURNOVER", H2), P(f"Name of firm: {name}", BODY),
        table([["Financial year", "Annual turnover"], *[[fy, f"Rs. {amt}"] for fy, amt in v["turnover"]]], [70, 70]),
        S(1, 8), P("Figures are taken from audited financial statements and exclude GST.", BODY),
    ])
    story: list = []
    for i, o in enumerate(v["orders"]):
        if i:
            story.append(PageBreak())
        story += [
            P("SUPPLY ORDER AND COMPLETION CERTIFICATE", H1), S(1, 6),
            kv([["Issued by", o["client"]], ["Supplier", name], ["Order number", o["no"]], ["Order date", o["date"]],
                ["Description of supply", o["desc"]], ["Order value", f"Rs. {o['value']}"],
                ["Date of completion", o["done"]]]),
            S(1, 8), P(f"Certified that the above order was completed satisfactorily on {o['done']}.", BODY),
        ]
    build(out / "05-Work-Orders.pdf", "Work orders (sample)", story)
    build(out / "06-ISO-9001-Certificate.pdf", "ISO 9001 certificate (sample)", [
        P("Meridian Quality Registrars (Fictional)", H1), P("CERTIFICATE OF REGISTRATION - ISO 9001:2015", H1), S(1, 8),
        P(f"The quality management system of {name} has been assessed and found to conform to ISO 9001:2015.", BODY),
        kv([["Certificate number", v["iso_no"]], ["Scope", "Supply of lighting products and electrical fittings"],
            ["Date of issue", v["iso_from"]], ["Valid until", v["iso_to"]]]),
    ])
    build(out / "07-Trade-Licence.pdf", "Trade licence (sample)", [
        P("Kaveripura Town Council (Fictional)", H1), P("TRADE LICENCE", H1), S(1, 8),
        P("Licence to carry on the trade of retail and wholesale of electrical goods at the premises below.", BODY),
        kv([["Licence number", "KTC/TL/SAMPLE/118"], ["Issued to", name], ["Premises", v["address"]],
            ["Valid until", "31 March 2027"]]),
        S(1, 6), P("This licence does not authorise the holder to carry out electrical installation work.", BODY),
    ])
    build(out / "08-Non-Blacklisting-Declaration.pdf", "Declaration (sample)", [
        P("SELF DECLARATION", H1), S(1, 8),
        P(f"We, {name}, hereby declare that our firm has not been blacklisted or debarred by any government "
          "department or public sector undertaking as on the date of this declaration.", BODY),
        S(1, 24), P(f"Signed: {v['signatory']}, Managing Partner", BODY), P("Date: 20 December 2026", BODY),
    ])
    if v.get("licence"):
        build(out / "09-Electrical-Contractor-Licence.pdf", "Electrical contractor licence (sample)", [
            P("State Electrical Inspectorate (Fictional)", H1), P("ELECTRICAL CONTRACTOR LICENCE", H1), S(1, 8),
            kv([["Licence number", "SEI/ECL/SAMPLE/0427"], ["Licensee", name], ["Class", "Class I"],
                ["Date of issue", "01 June 2024"], ["Valid until", "31 May 2029"]]),
        ])


VENDOR_GAPS = dict(
    name="Shakti Deep Electricals (Fictional)", pan="ZZZFS0000A", udyam="UDYAM-KR-00-0000001", msme="Micro",
    address="14 Sample Market Road, Kaveripura", signatory="A. Sample",
    turnover=[("2023-24", "36,80,000"), ("2024-25", "41,20,000"), ("2025-26", "35,20,000")],
    orders=[
        dict(client="Devanur Town Municipality (Fictional)", no="DTM/SO/2024/77", date="06 January 2025",
             desc="Supply of 120 LED street lights", value="8,40,000", done="14 March 2025"),
        dict(client="Hillside Residents Cooperative (Fictional)", no="HRC/PO/312", date="02 September 2025",
             desc="Supply of wiring accessories and switchgear", value="6,10,000", done="11 November 2025"),
    ],
    iso_no="MQR/9001/SAMPLE/2203", iso_from="11 January 2024", iso_to="10 January 2027",
)
VENDOR_READY = dict(
    name="Nilgiri Lumen Works (Fictional)", pan="ZZZFN0000B", udyam="UDYAM-KR-00-0000002", msme="Small",
    address="7 Demo Industrial Estate, Kaveripura", signatory="B. Sample",
    turnover=[("2023-24", "74,50,000"), ("2024-25", "82,10,000"), ("2025-26", "91,40,000")],
    orders=[
        dict(client="Devanur Town Municipality (Fictional)", no="DTM/SO/2023/41", date="10 July 2023",
             desc="Supply of 250 LED street lights", value="14,60,000", done="28 September 2023"),
        dict(client="Lakeside Port Trust (Fictional)", no="LPT/PO/1180", date="05 February 2024",
             desc="Supply of LED flood lights and electrical fittings", value="18,20,000", done="30 April 2024"),
        dict(client="Hillside Residents Cooperative (Fictional)", no="HRC/PO/355", date="12 May 2025",
             desc="Supply of LED street lights with brackets", value="11,25,000", done="21 July 2025"),
    ],
    iso_no="MQR/9001/SAMPLE/3310", iso_from="15 March 2025", iso_to="14 March 2028", licence=True,
)

if __name__ == "__main__":
    tender()
    corrigendum()
    vendor("vendor-shakti-deep", VENDOR_GAPS)
    vendor("vendor-nilgiri-lumen", VENDOR_READY)
