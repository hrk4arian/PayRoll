"""Form-1 / Form-13 Salary Register PDF Parser using pdfplumber."""

from __future__ import annotations

import io
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

import pdfplumber

TWO_PLACES = Decimal("0.01")

MONTH_MAP = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}


def q2(value: Decimal | str | int | float | None) -> Decimal:
    if value is None or value == "":
        return Decimal("0.00")
    try:
        if isinstance(value, Decimal):
            if not value.is_finite():
                return Decimal("0.00")
            return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        cleaned = str(value).replace(",", "").strip()
        if not cleaned or cleaned.lower() in ("nan", "inf", "-inf", "none", "null", "-"):
            return Decimal("0.00")
        dec = Decimal(cleaned)
        if not dec.is_finite():
            return Decimal("0.00")
        return dec.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return Decimal("0.00")


def _parse_month_year(text: str) -> tuple[str, date | None]:
    m = re.search(r"Month\s*:\s*([A-Za-z]+)\s*-\s*(\d{4})", text, re.IGNORECASE)
    if not m:
        return "", None
    mon_str = m.group(1).strip()
    yr = int(m.group(2))
    mon_num = MONTH_MAP.get(mon_str.lower())
    label = f"{mon_str.title()} - {yr}"
    if not mon_num:
        return label, None
    return label, date(yr, mon_num, 1)


def _parse_payment_date(text: str) -> date | None:
    m = re.search(r"Date\s+of\s+Payment\s*:?\s*(\d{2}/\d{2}/\d{4})", text, re.IGNORECASE)
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1), "%d/%m/%Y").date()
    except ValueError:
        return None


def _parse_working_days(text: str) -> Decimal:
    m = re.search(r"Day'?s\s+of\s+Working\s*:?\s*([0-9]+(?:\.[0-9]+)?)", text, re.IGNORECASE)
    if not m:
        return Decimal("26.00")
    return q2(m.group(1))


def _parse_category(text: str) -> str:
    m = re.search(r"Cat[ae]gory\s*:?\s*([A-Za-z0-9_.\-/ ]+?)(?:\n|$)", text, re.IGNORECASE)
    if not m:
        return ""
    return m.group(1).strip()


def _column_bucket(x0: float) -> str:
    if x0 < 48:
        return "sr"
    if x0 < 165:
        return "identity"
    if x0 < 225:
        return "wages"
    if x0 < 263:
        return "days_ot"
    if x0 < 322:
        return "basic_da"
    if x0 < 375:
        return "allowances"
    if x0 < 430:
        return "wasing_ot"
    if x0 < 486:
        return "tot_allow_gross"
    if x0 < 530:
        return "deduc_left"
    if x0 < 570:
        return "pt_wf"
    if x0 < 622:
        return "deduc_right"
    if x0 < 690:
        return "net_pay"
    return "signature"


def _subrow_index(dt: float) -> int:
    if dt < -4.0 or dt >= 68.0:
        return -1
    if dt < 8.0:
        return 0
    if dt < 24.0:
        return 1
    if dt < 39.0:
        return 2
    if dt < 53.0:
        return 3
    return 4


@dataclass
class ParsedSalaryRow:
    sr_no: int
    employee_name: str
    category: str = ""
    pf_no: str = ""
    esi_no: str = ""
    uan_no: str = ""
    min_wage: Decimal = Decimal("0.00")
    act_basic: Decimal = Decimal("0.00")
    pf_wages: Decimal = Decimal("0.00")
    esi_wages: Decimal = Decimal("0.00")
    p_day: Decimal = Decimal("0.00")
    ot_hr: Decimal = Decimal("0.00")
    basic_da: Decimal = Decimal("0.00")
    hra: Decimal = Decimal("0.00")
    medi: Decimal = Decimal("0.00")
    convy: Decimal = Decimal("0.00")
    education: Decimal = Decimal("0.00")
    ince_all: Decimal = Decimal("0.00")
    inc_amt: Decimal = Decimal("0.00")
    wasing: Decimal = Decimal("0.00")
    ot_amt: Decimal = Decimal("0.00")
    total_allow: Decimal = Decimal("0.00")
    gross: Decimal = Decimal("0.00")
    pf: Decimal = Decimal("0.00")
    esi: Decimal = Decimal("0.00")
    it: Decimal = Decimal("0.00")
    advance: Decimal = Decimal("0.00")
    loan: Decimal = Decimal("0.00")
    pt: Decimal = Decimal("0.00")
    wf: Decimal = Decimal("0.00")
    fine: Decimal = Decimal("0.00")
    damage: Decimal = Decimal("0.00")
    other_deduc: Decimal = Decimal("0.00")
    total_deduc: Decimal = Decimal("0.00")
    net_pay: Decimal = Decimal("0.00")


@dataclass
class ParsedSalaryRegister:
    month_label: str = ""
    emthyr: date | None = None
    payment_date: date | None = None
    working_days: Decimal = Decimal("26.00")
    categories: list[str] = field(default_factory=list)
    rows: list[ParsedSalaryRow] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _extract_identity_fields(id_words: list[dict]) -> tuple[str, str, str, str]:
    """Group identity-column words by visual line and separate wrapped name from PF/ESI/UAN."""
    if not id_words:
        return "", "", "", ""
    sorted_words = sorted(id_words, key=lambda w: (w["top"], w["x0"]))
    lines: list[list[dict]] = []
    for w in sorted_words:
        if not lines or abs(w["top"] - lines[-1][0]["top"]) > 5.0:
            lines.append([w])
        else:
            lines[-1].append(w)

    name_parts: list[str] = []
    pf_no = ""
    esi_no = ""
    uan_no = ""

    for line_words in lines:
        line_words.sort(key=lambda w: w["x0"])
        line_text = " ".join(w["text"] for w in line_words).strip()
        upper = line_text.upper()
        if upper.startswith("PF_NO") or upper.startswith("PF NO"):
            pf_no = re.sub(r"^PF[_\s]*NO\.?\s*:?\s*", "", line_text, flags=re.IGNORECASE).strip()
        elif upper.startswith("ESI_NO") or upper.startswith("ESI NO"):
            esi_no = re.sub(r"^ESI[_\s]*NO\.?\s*:?\s*", "", line_text, flags=re.IGNORECASE).strip()
        elif upper.startswith("UAN"):
            uan_no = re.sub(r"^UAN\s*NO\.?\s*:?\s*", "", line_text, flags=re.IGNORECASE).strip()
        elif not pf_no and not esi_no and not uan_no:
            name_parts.append(line_text)

    employee_name = " ".join(part for part in name_parts if part).strip()
    employee_name = re.sub(r"\s+", " ", employee_name)
    return employee_name, pf_no, esi_no, uan_no


def parse_salary_register_pdf(pdf_bytes: bytes) -> ParsedSalaryRegister:
    """Parse a Form-1 / Form-13 Wage Register PDF into structured monthly rows."""
    result = ParsedSalaryRegister()
    seen_categories: set[str] = set()

    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        for page_idx, page in enumerate(pdf.pages):
            page_text = page.extract_text() or ""
            if not result.month_label:
                m_label, emthyr = _parse_month_year(page_text)
                if m_label:
                    result.month_label = m_label
                    result.emthyr = emthyr
            if not result.payment_date:
                result.payment_date = _parse_payment_date(page_text)
            if page_idx == 0:
                result.working_days = _parse_working_days(page_text)

            page_category = _parse_category(page_text)
            if page_category and page_category not in seen_categories:
                seen_categories.add(page_category)
                result.categories.append(page_category)

            words = page.extract_words(keep_blank_chars=False, x_tolerance=2, y_tolerance=2)
            if not words:
                continue

            # Find the table header boundary ("Deduc." or "ESI_Wages" or "Sr.")
            header_bottom = 0.0
            for w in words:
                if w["text"] in ("ESI_Wages", "Ince.All", "Deduc.", "Loan") and w["top"] < 180:
                    if w["bottom"] > header_bottom:
                        header_bottom = w["bottom"]
            if header_bottom == 0.0:
                for w in words:
                    if w["text"] == "Sr." and w["x0"] < 60:
                        header_bottom = w["bottom"] + 45.0
                        break

            # Locate summary stop line ("Category Total", "Net Total", "PT Details")
            stop_top = page.height
            for w in words:
                if w["top"] <= header_bottom:
                    continue
                if w["text"] in ("Category", "Net") and w["x0"] < 120:
                    # Check if "Total" is on the same horizontal line
                    same_line = [
                        nw["text"]
                        for nw in words
                        if abs(nw["top"] - w["top"]) < 5.0 and nw["x0"] > w["x0"] and nw["x0"] < 180
                    ]
                    if "Total" in same_line:
                        stop_top = min(stop_top, w["top"] - 22.0)
                elif w["text"] == "PT" and 140 <= w["x0"] <= 220:
                    same_line = [
                        nw["text"]
                        for nw in words
                        if abs(nw["top"] - w["top"]) < 5.0 and nw["x0"] > w["x0"] and nw["x0"] < 260
                    ]
                    if "Details" in same_line:
                        stop_top = min(stop_top, w["top"] - 22.0)

            # Identify each employee start by numeric Sr. token in the first column
            sr_anchors: list[tuple[int, float]] = []
            for w in words:
                if header_bottom < w["top"] < stop_top and w["x0"] < 48 and w["text"].isdigit():
                    sr_anchors.append((int(w["text"]), w["top"]))
            sr_anchors.sort(key=lambda item: item[1])

            if not sr_anchors:
                continue

            for idx, (sr_no, block_top) in enumerate(sr_anchors):
                block_end = sr_anchors[idx + 1][1] - 2.0 if idx + 1 < len(sr_anchors) else stop_top
                block_words = [
                    w for w in words if (block_top - 3.0) <= w["top"] < block_end
                ]
                id_words = [w for w in block_words if 48 <= w["x0"] < 165]
                emp_name, pf_no, esi_no, uan_no = _extract_identity_fields(id_words)
                if not emp_name:
                    result.warnings.append(f"Page {page_idx + 1} Sr. {sr_no}: Missing employee name.")
                    continue

                row = ParsedSalaryRow(
                    sr_no=sr_no,
                    employee_name=emp_name,
                    category=page_category,
                    pf_no=pf_no,
                    esi_no=esi_no,
                    uan_no=uan_no,
                )

                grid: dict[tuple[str, int], str] = {}
                for w in block_words:
                    bucket = _column_bucket(w["x0"])
                    if bucket in ("sr", "identity", "signature"):
                        continue
                    sub = _subrow_index(w["top"] - block_top)
                    if sub < 0:
                        continue
                    if (bucket, sub) not in grid:
                        grid[(bucket, sub)] = w["text"]

                row.min_wage = q2(grid.get(("wages", 0)))
                row.act_basic = q2(grid.get(("wages", 1)))
                row.pf_wages = q2(grid.get(("wages", 3)))
                row.esi_wages = q2(grid.get(("wages", 4)))

                row.p_day = q2(grid.get(("days_ot", 0)))
                row.ot_hr = q2(grid.get(("days_ot", 1)))

                row.basic_da = q2(grid.get(("basic_da", 0)))

                row.hra = q2(grid.get(("allowances", 0)))
                row.medi = q2(grid.get(("allowances", 1)))
                row.convy = q2(grid.get(("allowances", 2)))
                row.education = q2(grid.get(("allowances", 3)))
                row.ince_all = q2(grid.get(("allowances", 4)))

                row.wasing = q2(grid.get(("wasing_ot", 0)))
                row.ot_amt = q2(grid.get(("wasing_ot", 1)))

                row.total_allow = q2(grid.get(("tot_allow_gross", 0)))
                row.gross = q2(grid.get(("tot_allow_gross", 2)))

                row.pf = q2(grid.get(("deduc_left", 0)))
                row.esi = q2(grid.get(("deduc_left", 1)))
                row.it = q2(grid.get(("deduc_left", 2)))
                row.advance = q2(grid.get(("deduc_left", 3)))
                row.loan = q2(grid.get(("deduc_left", 4)))

                row.pt = q2(grid.get(("pt_wf", 0)))
                row.wf = q2(grid.get(("pt_wf", 1)))

                row.fine = q2(grid.get(("deduc_right", 0)))
                row.damage = q2(grid.get(("deduc_right", 1)))
                row.other_deduc = q2(grid.get(("deduc_right", 2)))
                row.total_deduc = q2(grid.get(("deduc_right", 4)))

                row.net_pay = q2(grid.get(("net_pay", 0)))

                result.rows.append(row)

    return result
