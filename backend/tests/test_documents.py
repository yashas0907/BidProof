from __future__ import annotations

import pytest

from app.documents.citations import attach_boxes, contains, verify_citation, verify_or_relocate
from app.documents.pdf import PdfError, parse_pdf
from app.documents.search import search

from .conftest import LIMITS, make_doc, make_pdf

CLAUSE = "The bidder shall have a minimum average annual turnover of Rs. 50,00,000"


# --- file validation ---


@pytest.mark.parametrize(("data", "message"), [
    (b"", "empty"),
    (b"MZ\x90\x00 this is a program", "not a PDF"),
    (b"<html>%PDF</html>", "not a PDF"),
    (b"%PDF-1.7\ngarbage that is not a document", "damaged"),
])
def test_bad_files_are_refused_with_a_clear_message(data, message):
    with pytest.raises(PdfError, match=message):
        parse_pdf(data, **LIMITS)


def test_truncated_pdf_does_not_crash():
    data = make_pdf([[CLAUSE]])
    try:
        assert parse_pdf(data[: len(data) // 3], **LIMITS)
    except PdfError:
        pass


def test_encrypted_pdf_is_refused():
    with pytest.raises(PdfError, match="password"):
        parse_pdf(make_pdf([["secret"]], password="x1"), **LIMITS)


def test_size_and_page_limits():
    data = make_pdf([[CLAUSE]] * 4)
    with pytest.raises(PdfError, match="larger"):
        parse_pdf(data, max_bytes=100, max_pages=10)
    with pytest.raises(PdfError, match="4 pages"):
        parse_pdf(data, max_bytes=10**7, max_pages=3)


def test_scanned_blank_and_readable_pages_are_told_apart():
    pages = parse_pdf(make_pdf([[CLAUSE], None, []]), **LIMITS)
    assert [p.state for p in pages] == ["readable", "unreadable", "blank"]


# --- citations ---


@pytest.fixture
def doc(tmp_path):
    return make_doc(tmp_path, "T1", [["Cover page of the tender document"], [CLAUSE, "during the last three financial years."], None])


def test_exact_quote_passes_across_line_breaks_and_gets_boxes(doc):
    c = verify_citation([doc], "T1", 2, "turnover of Rs. 50,00,000 during the last three")
    assert c.verified
    attach_boxes([doc], c)
    assert len(c.boxes) == 2 and all(0 <= b.x < 1 and 0 < b.w <= 1 for b in c.boxes)


@pytest.mark.parametrize(("page", "quote", "failure"), [
    (2, "The bidder shall have a turnover of at least fifty lakh rupees", "quote_not_found"),
    (2, "minimum average annual turnover of Rs. 40,00,000", "quote_not_found"),
    (2, "The bidder shall have ... Rs. 50,00,000", "quote_not_found"),
    (1, CLAUSE, "wrong_page"),
    (9, CLAUSE, "page_out_of_range"),
    (0, CLAUSE, "page_out_of_range"),
    (3, CLAUSE, "page_unreadable"),
    (2, "Rs.", "quote_too_short"),
])
def test_fabricated_quotes_and_bad_pages_are_rejected(doc, page, quote, failure):
    c = verify_citation([doc], "T1", page, quote)
    assert not c.verified and c.failure == failure


def test_unknown_document_is_rejected(doc):
    assert verify_citation([doc], "V9", 1, CLAUSE).failure == "unknown_document"


def test_wrong_page_is_corrected_only_for_verbatim_text_and_is_marked(doc):
    moved = verify_or_relocate([doc], "T1", 1, CLAUSE)
    assert moved.verified and moved.page == 2 and moved.corrected_from_page == 1
    assert not verify_or_relocate([doc], "T1", 1, "An invented clause about turnover").verified


def test_skipped_table_rows_are_filled_in_but_an_invented_row_fails(tmp_path):
    d = make_doc(tmp_path, "V1", [["Order number A/77", "Client Devanur Town", "Order value Rs. 8,40,000", "Completed 14 March 2025"]])
    c = verify_or_relocate([d], "V1", 1, "Order number A/77\nOrder value Rs. 8,40,000")
    assert c.verified and c.expanded and "Devanur" in c.quote
    assert not verify_or_relocate([d], "V1", 1, "Order number A/77\nOrder value Rs. 98,40,000").verified


def test_contains_does_not_cut_numbers_short():
    text = "2023-24 Rs. 36,80,000\r\n2024-25 Rs. 41,20,000"
    assert contains(text, "36,80,000") and contains(text, "Rs. 41,20,000")
    assert not contains(text, "6,80,000") and not contains(text, "41,20,00")


def test_search_finds_the_page_and_normalises_licence_spelling(tmp_path):
    docs = [make_doc(tmp_path, "V1", [["Trade licence issued to the shop"]]), make_doc(tmp_path, "V2", [["Turnover figures for the year"]])]
    assert search(docs, "trade license")[0]["document_id"] == "V1"
    assert search(docs, "helicopter") == []
