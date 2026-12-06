"""Raw Salary Sheet (.xlsx / .xls / .csv) parser for Sheet1, Sheet2, Sheet3."""

from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path

import openpyxl
import xlrd

TWO_PLACES = Decimal("0.01")


def d2(value: object) -> Decimal:
    if value is None or value == "":
        return Decimal("0.00")
    if isinstance(value, Decimal):
        return value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    if isinstance(value, bool):
        return Decimal("0.00")
    s = str(value).replace(",", "").strip()
    if not s or s.startswith("#"):
        return Decimal("0.00")
    try:
        return Decimal(s).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    except (InvalidOperation, ValueError):
        return Decimal("0.00")


@dataclass
class RawSheetRow:
    source_sheet: str
    sheet_code: str
    employee_name: str
    raw_days: Decimal = Decimal("0.00")
    ot_hr: Decimal = Decimal("0.00")
    daily_rate: Decimal = Decimal("0.00")
    salary_for_days: Decimal = Decimal("0.00")
    ot_amount: Decimal = Decimal("0.00")
    inc_amt: Decimal = Decimal("0.00")
    rounded_pay: Decimal = Decimal("0.00")
    advance: Decimal = Decimal("0.00")
    loan: Decimal = Decimal("0.00")
    pt: Decimal = Decimal("0.00")
    tds: Decimal = Decimal("0.00")
    esi: Decimal = Decimal("0.00")
    pf: Decimal = Decimal("0.00")
    default_category: str = "GENERAL"


@dataclass
class RawSheetParseResult:
    rows: list[RawSheetRow] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _is_stop_marker(val: object) -> bool:
    if val is None:
        return False
    s = str(val).strip().upper()
    return "GRAND TOTAL" in s or "J-CAM ENGINEERING CORPORATION" in s


def _parse_sheet1(rows_iter) -> list[RawSheetRow]:
    out: list[RawSheetRow] = []
    for r in rows_iter:
        if not r or len(r) < 3:
            continue
        c0 = str(r[0] or "").strip()
        c1 = str(r[1] or "").strip()
        if _is_stop_marker(c0) or _is_stop_marker(c1):
            break
        # Skip header rows
        if not c0 or c0.lower() in ("sr.", "no.") or c1.lower() in ("name of employee", ""):
            continue

        monthly_sal = d2(r[2] if len(r) > 2 else 0)
        raw_days = d2(r[3] if len(r) > 3 else 0)
        payable = d2(r[4] if len(r) > 4 else 0)
        inc_col = d2(r[6] if len(r) > 6 else 0)
        total_payable = d2(r[7] if len(r) > 7 else 0)
        withdrawl = d2(r[9] if len(r) > 9 else 0)
        loan = d2(r[10] if len(r) > 10 else 0)
        pt = d2(r[11] if len(r) > 11 else 0)
        tds = d2(r[12] if len(r) > 12 else 0)
        esi = d2(r[13] if len(r) > 13 else 0)
        pf = d2(r[14] if len(r) > 14 else 0)
        round_off = d2(r[16] if len(r) > 16 else 0)
        gross = round_off if round_off > 0 else (total_payable if total_payable > 0 else payable)
        if gross <= 0 and monthly_sal <= 0:
            continue
        out.append(
            RawSheetRow(
                source_sheet="Sheet1",
                sheet_code=c0,
                employee_name=re.sub(r"\s+", " ", c1),
                raw_days=raw_days,
                ot_hr=Decimal("0.00"),
                daily_rate=Decimal("0.00"),
                salary_for_days=gross,
                ot_amount=Decimal("0.00"),
                inc_amt=inc_col,
                rounded_pay=gross,
                advance=withdrawl,
                loan=loan,
                pt=pt,
                tds=tds,
                esi=esi,
                pf=pf,
                default_category="GENERAL",
            )
        )
    return out


def _parse_daily_ot_sheet(sheet_name: str, rows_iter, default_category: str) -> list[RawSheetRow]:
    out: list[RawSheetRow] = []
    seen_header = False
    for r in rows_iter:
        if not r or len(r) < 4:
            continue
        col3 = str(r[3] or "").strip()
        if not seen_header:
            if col3.lower() == "name":
                seen_header = True
            continue
        if any(_is_stop_marker(cell) for cell in r[:5]):
            break
        code = str(r[2] or "").strip()
        name = col3
        if not name or name.lower() in ("name", "salary regi.") or not code:
            continue
        if name.upper().startswith("SALARY REGI"):
            continue

        raw_days = d2(r[0])
        ot_hr = d2(r[1])
        roj_per_day = d2(r[4] if len(r) > 4 else 0)
        sal_for_days = d2(r[8] if len(r) > 8 else 0)
        ot_amt = d2(r[9] if len(r) > 9 else 0)
        inc_col = d2(r[12] if len(r) > 12 else 0)
        total_amt = d2(r[13] if len(r) > 13 else 0)
        loan_ded = d2(r[15] if len(r) > 15 else 0)
        pt = d2(r[16] if len(r) > 16 else 0)
        pf = d2(r[17] if len(r) > 17 else 0)
        esi = d2(r[18] if len(r) > 18 else 0)
        withdrawl = d2(r[19] if len(r) > 19 else 0)
        net_payable = d2(r[20] if len(r) > 20 else 0)
        rounded_to = d2(r[21] if len(r) > 21 else 0)

        gross = rounded_to if rounded_to > 0 else (net_payable if net_payable > 0 else total_amt)

        out.append(
            RawSheetRow(
                source_sheet=sheet_name,
                sheet_code=code,
                employee_name=re.sub(r"\s+", " ", name),
                raw_days=raw_days,
                ot_hr=ot_hr,
                daily_rate=roj_per_day,
                salary_for_days=sal_for_days,
                ot_amount=ot_amt,
                inc_amt=inc_col,
                rounded_pay=gross,
                advance=withdrawl,
                loan=loan_ded,
                pt=pt,
                tds=Decimal("0.00"),
                esi=esi,
                pf=pf,
                default_category=default_category,
            )
        )
    return out


def parse_raw_salary_sheet(file_name: str, data: bytes) -> RawSheetParseResult:
    ext = Path(file_name or "").suffix.lower()
    result = RawSheetParseResult()

    if ext == ".csv":
        text_data = data.decode("utf-8-sig", errors="replace")
        reader = csv.reader(io.StringIO(text_data))
        for idx, r in enumerate(reader, start=1):
            if len(r) < 3:
                continue
            name = str(r[1] or "").strip()
            amt = d2(r[2])
            if not name or amt <= 0:
                continue
            result.rows.append(
                RawSheetRow(
                    source_sheet="CSV",
                    sheet_code=str(r[0] or idx).strip(),
                    employee_name=re.sub(r"\s+", " ", name),
                    raw_days=Decimal("27.00") if amt >= Decimal("5000.00") else Decimal("26.00"),
                    rounded_pay=amt,
                    salary_for_days=amt,
                    default_category="GENERAL",
                )
            )
        return result

    if ext == ".xls":
        book = xlrd.open_workbook(file_contents=data)
        if "Sheet1" in book.sheet_names():
            sh = book.sheet_by_name("Sheet1")
            result.rows.extend(_parse_sheet1(sh.row_values(r) for r in range(sh.nrows)))
        if "Sheet2" in book.sheet_names():
            sh = book.sheet_by_name("Sheet2")
            result.rows.extend(
                _parse_daily_ot_sheet("Sheet2", (sh.row_values(r) for r in range(sh.nrows)), "GENERAL")
            )
        if "Sheet3" in book.sheet_names():
            sh = book.sheet_by_name("Sheet3")
            result.rows.extend(
                _parse_daily_ot_sheet("Sheet3", (sh.row_values(r) for r in range(sh.nrows)), "O.STAFF")
            )
        return result

    # Default: .xlsx
    wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    if "Sheet1" in wb.sheetnames:
        ws = wb["Sheet1"]
        result.rows.extend(_parse_sheet1(ws.iter_rows(values_only=True)))
    if "Sheet2" in wb.sheetnames:
        ws = wb["Sheet2"]
        result.rows.extend(_parse_daily_ot_sheet("Sheet2", ws.iter_rows(values_only=True), "GENERAL"))
    if "Sheet3" in wb.sheetnames:
        ws = wb["Sheet3"]
        result.rows.extend(_parse_daily_ot_sheet("Sheet3", ws.iter_rows(values_only=True), "O.STAFF"))
    wb.close()
    return result
