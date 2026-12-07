"""CLI importer for contract_data.csv or itemwiserate.ods into item_master, job_rate_master, and employee_job_rates."""

from __future__ import annotations

import argparse
import asyncio
import csv
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any

from app.database import AsyncSessionLocal
from app.services import employee_service


def _read_ods_rows(path: Path) -> list[dict[str, Any]]:
    with zipfile.ZipFile(path, "r") as zf:
        xml_data = zf.read("content.xml")
    root = ET.fromstring(xml_data)
    ns = {
        "table": "urn:oasis:names:tc:opendocument:xmlns:table:1.0",
        "text": "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
    }
    sheet = root.findall(".//table:table", ns)[0]
    out: list[dict[str, Any]] = []
    for r in sheet.findall(".//table:table-row", ns):
        vals: list[str] = []
        for c in r.findall("table:table-cell", ns):
            rep = int(c.attrib.get("{urn:oasis:names:tc:opendocument:xmlns:table:1.0}number-columns-repeated", "1"))
            txt = "".join(t.text or "" for t in c.findall(".//text:p", ns))
            if rep > 10:
                continue
            vals.extend([txt] * rep)
        if not any(v.strip() for v in vals):
            continue
        emp_col = vals[0].strip() if len(vals) > 0 else ""
        item_col = vals[1].strip() if len(vals) > 1 else ""
        rate_col = vals[2].strip() if len(vals) > 2 else "0"
        if item_col.lower() == "item name":
            continue
        out.append({"emp_code": emp_col, "item_name": item_col, "rate_per_piece": rate_col})
    return out


def _read_csv_rows(path: Path) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        for row in reader:
            if not any(c.strip() for c in row):
                continue
            emp_col = row[0].strip() if len(row) > 0 else ""
            item_col = row[1].strip() if len(row) > 1 else ""
            rate_col = row[2].strip() if len(row) > 2 else "0"
            if item_col.lower() in {"item name", "item_name"}:
                continue
            out.append({"emp_code": emp_col, "item_name": item_col, "rate_per_piece": rate_col})
    return out


async def main() -> None:
    parser = argparse.ArgumentParser(description="Import contract item/job rates into accounts_db.")
    parser.add_argument(
        "--file",
        default="/app/Documents/itemwiserate.ods",
        help="Path to contract_data.csv or itemwiserate.ods",
    )
    args = parser.parse_args()
    src = Path(args.file)
    if not src.exists():
        raise FileNotFoundError(f"Source file not found: {src}")

    raw_rows = _read_ods_rows(src) if src.suffix.lower() == ".ods" else _read_csv_rows(src)
    async with AsyncSessionLocal() as db:
        await employee_service.ensure_standalone_schema(db)
        summary = await employee_service.import_contract_rates_rows(db, raw_rows)
    print("Import Summary:", summary)


if __name__ == "__main__":
    asyncio.run(main())
