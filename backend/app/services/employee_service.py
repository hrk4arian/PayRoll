import re
import time
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas import (
    AttachmentDeleteResponse,
    AttachmentItem,
    DeleteResponse,
    DepartmentItem,
    EmployeeDetailResponse,
    EmployeeListItem,
    EmployeeMetaResponse,
    EmployeeRecord,
    LedgerBasicInfo,
    LedgerLookupItem,
    NextCodeResponse,
    PayrollSetupInfo,
    PfBankResponse,
    PfBankUpdateRequest,
    PhotoStatusResponse,
    SalaryPdfImportRequest,
    SalaryPdfImportResponse,
    SalaryPdfParseResponse,
    SalaryPdfRow,
    SalaryTrnRow,
    UpsertEmployeeRequest,
    round2,
)
from app.services.salary_pdf_parser import parse_salary_register_pdf

EMP_CODE_RE = re.compile(r"^EMP-(\d+)$", re.IGNORECASE)
MAX_PHOTO_BYTES = 2 * 1024 * 1024
ALLOWED_PHOTO_MIMES = {"image/jpeg", "image/png", "image/webp"}
MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024
ALLOWED_ATTACHMENT_MIMES = {"application/pdf", "image/jpeg", "image/png", "image/webp"}


class AppServiceError(Exception):
    def __init__(self, status_code: int, message: str, field: str | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.field = field


def _normalize_sex(value: str) -> str:
    return "F" if value.strip().upper().startswith("F") else "M"


def _normalize_paymode(value: str) -> str:
    return "BANK" if value.strip().upper() == "BANK" else "CASH"


def _normalize_salary_type(value: str) -> str:
    upper = value.strip().upper()
    if upper in ("FIXED", "MONTHLY", "DAILY WAGES"):
        return upper
    if upper == "SALARY":
        return "MONTHLY"
    raise AppServiceError(
        400,
        "Salary Type must be FIXED, MONTHLY, or DAILY WAGES.",
        "salarytype",
    )


def _calc_total_salary(
    salarytype: str,
    salaryamt: Decimal,
    rate: Decimal,
    hra: Decimal,
    ca: Decimal,
    ea: Decimal,
) -> Decimal:
    if salarytype.strip().upper() == "DAILY WAGES":
        return round2(rate + hra + ca + ea)
    return round2(salaryamt + hra + ca + ea)


def _is_pf_set(pfno: str) -> bool:
    cleaned = pfno.strip()
    if not cleaned or cleaned == "0":
        return False
    try:
        return Decimal(cleaned) > 0
    except Exception:
        return True


async def ensure_standalone_schema(db: AsyncSession) -> None:
    """Idempotently ensure standalone empmaster columns, sequence, and decoupled FKs."""
    stmts = [
        "ALTER TABLE empmaster DROP CONSTRAINT IF EXISTS empmaster_ldgno_fkey",
        "ALTER TABLE empmaster DROP CONSTRAINT IF EXISTS empmaster_empdept_fkey",
        "ALTER TABLE empmaster DROP CONSTRAINT IF EXISTS empmaster_salarycd_fkey",
        "ALTER TABLE empsalarytrn DROP CONSTRAINT IF EXISTS empsalarytrn_eldg_fkey",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS uniqid VARCHAR(40)",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS empname VARCHAR(120) NOT NULL DEFAULT ''",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS ldgmailadd TEXT DEFAULT ''",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS city VARCHAR(80) DEFAULT ''",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS pin VARCHAR(20) DEFAULT ''",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS ldgpanno VARCHAR(30) DEFAULT ''",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS salaryname VARCHAR(120) DEFAULT ''",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS photo_data BYTEA",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS photo_mime VARCHAR(64)",
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'empmaster_uniqid_key'
            ) THEN
                ALTER TABLE empmaster ADD CONSTRAINT empmaster_uniqid_key UNIQUE (uniqid);
            END IF;
        END $$;
        """,
        "CREATE SEQUENCE IF NOT EXISTS empmaster_ldgno_seq START WITH 1001",
        """
        CREATE TABLE IF NOT EXISTS emp_attachments (
            id          SERIAL PRIMARY KEY,
            ldgno       BIGINT NOT NULL REFERENCES empmaster(ldgno) ON DELETE CASCADE,
            uniqid      VARCHAR(32),
            doc_date    DATE NOT NULL,
            doc_type    VARCHAR(40),
            description TEXT NOT NULL,
            file_name   VARCHAR(255) NOT NULL,
            mime_type   VARCHAR(100) NOT NULL,
            file_size   INTEGER NOT NULL,
            file_data   BYTEA NOT NULL,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_emp_attachments_ldgno_date ON emp_attachments (ldgno, doc_date DESC, id DESC)",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS uan VARCHAR(40) DEFAULT ''",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS payment_date DATE",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS category VARCHAR(80) DEFAULT ''",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS min_wage DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS act_basic DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS pf_wages DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS esi_wages DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS hra DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS medi DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS convy DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS education_all DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS ince_all DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS wasing DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS total_allow DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS wf DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS fine DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS damage DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS other_deduc DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS total_deduc DOUBLE PRECISION NOT NULL DEFAULT 0.0",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS import_source VARCHAR(120) DEFAULT ''",
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ",
        "CREATE INDEX IF NOT EXISTS idx_empsalarytrn_eldg_emthyr_lookup ON empsalarytrn (eldg, emthyr)",
    ]
    async with db.begin():
        for stmt in stmts:
            await db.execute(text(stmt))
        await db.execute(
            text(
                "SELECT setval('empmaster_ldgno_seq', GREATEST(COALESCE((SELECT MAX(ldgno) FROM empmaster), 0), 1000), true)"
            )
        )


async def generate_next_uniqid(db: AsyncSession) -> str:
    """Generate unique EMP-0001 style code from existing empmaster records with timestamp fallback."""
    existing_codes = list(
        (await db.scalars(text("SELECT uniqid FROM empmaster WHERE uniqid IS NOT NULL"))).all()
    )
    max_seq = 0
    existing_set = set()
    for code in existing_codes:
        c = str(code).strip()
        if not c:
            continue
        existing_set.add(c.upper())
        m = EMP_CODE_RE.match(c)
        if m:
            num = int(m.group(1))
            if num > max_seq:
                max_seq = num

    candidate = f"EMP-{max_seq + 1:04d}"
    if candidate.upper() not in existing_set:
        exists = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE UPPER(uniqid) = UPPER(:uid))"),
            {"uid": candidate},
        )
        if not exists:
            return candidate

    # Timestamp fallback if collision occurs
    ts_candidate = f"EMP-{int(time.time() * 1000)}"
    return ts_candidate


async def get_next_employee_code(db: AsyncSession) -> NextCodeResponse:
    code = await generate_next_uniqid(db)
    return NextCodeResponse(uniqid=code)


async def check_health(db: AsyncSession) -> bool:
    val = await db.scalar(text("SELECT 1"))
    return val == 1


async def list_employees(db: AsyncSession, q: str | None = None) -> list[EmployeeListItem]:
    search = (q or "").strip().lower()
    like_pattern = f"%{search}%"
    sql = text(
        """
        SELECT
            e.ldgno::BIGINT AS ldgno,
            COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
            e.accode::BIGINT AS acccode,
            COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
            COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS ldgname,
            COALESCE(e.desig, '') AS desig,
            COALESCE(NULLIF(TRIM(e.city), ''), l.city, '') AS city,
            COALESCE(e.salarytype, 'FIXED') AS salarytype,
            COALESCE(e.salaryamt, 0.0)::DOUBLE PRECISION AS salaryamt,
            COALESCE(e.rate, 0.0)::DOUBLE PRECISION AS rate,
            COALESCE(e.grossrate, 0.0)::DOUBLE PRECISION AS grossrate,
            CASE
                WHEN UPPER(TRIM(COALESCE(e.salarytype, 'FIXED'))) = 'DAILY WAGES'
                    THEN (COALESCE(e.rate, 0.0) + COALESCE(e.hra, 0.0) + COALESCE(e.ca, 0.0) + COALESCE(e.ea, 0.0))
                ELSE (COALESCE(e.salaryamt, 0.0) + COALESCE(e.hra, 0.0) + COALESCE(e.ca, 0.0) + COALESCE(e.ea, 0.0))
            END::DOUBLE PRECISION AS total_salary,
            COALESCE(e.paymode, 'CASH') AS paymode,
            e.resigndt,
            (e.photo_data IS NOT NULL AND OCTET_LENGTH(e.photo_data) > 0) AS has_photo,
            (SELECT COUNT(*)::INTEGER FROM emp_attachments a WHERE a.ldgno = e.ldgno) AS attachments_count
        FROM empmaster e
        LEFT JOIN ledger l ON l.ldgno = e.ldgno
        WHERE (
            :search = ''
            OR LOWER(COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '')) LIKE :like_pattern
            OR LOWER(COALESCE(e.uniqid, '')) LIKE :like_pattern
            OR LOWER(COALESCE(e.desig, '')) LIKE :like_pattern
            OR LOWER(COALESCE(NULLIF(TRIM(e.city), ''), l.city, '')) LIKE :like_pattern
            OR CAST(e.accode AS TEXT) LIKE :like_pattern
        )
        ORDER BY COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) ASC
        """
    )
    rows = (await db.execute(sql, {"search": search, "like_pattern": like_pattern})).mappings().all()
    return [EmployeeListItem.model_validate(r) for r in rows]


async def lookup_employees(
    db: AsyncSession,
    mode: str = "edit",
    q: str | None = None,
) -> list[LedgerLookupItem]:
    normalized_mode = mode.strip().lower()
    search = (q or "").strip().lower()
    like_pattern = f"%{search}%"

    if normalized_mode == "edit":
        sql = text(
            """
            SELECT
                e.ldgno::BIGINT AS ldgno,
                COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                e.accode::BIGINT AS acccode,
                COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS ldgname,
                COALESCE(NULLIF(TRIM(e.city), ''), l.city, '') AS city
            FROM empmaster e
            LEFT JOIN ledger l ON l.ldgno = e.ldgno
            WHERE (
                :search = ''
                OR LOWER(COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '')) LIKE :like_pattern
                OR LOWER(COALESCE(e.uniqid, '')) LIKE :like_pattern
                OR CAST(e.accode AS TEXT) LIKE :like_pattern
            )
            ORDER BY COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '')
            """
        )
    elif normalized_mode == "new":
        # Compatibility endpoint when querying unlinked ledgers if any exist
        sql = text(
            """
            SELECT
                l.ldgno::BIGINT AS ldgno,
                '' AS uniqid,
                COALESCE(l.acccode, 0)::BIGINT AS acccode,
                l.ldgname,
                COALESCE(l.city, '') AS city
            FROM ledger l
            LEFT JOIN empmaster e ON l.ldgno = e.ldgno
            WHERE e.ldgno IS NULL
              AND l.grpnature = 'L'
              AND (:search = '' OR LOWER(l.ldgname) LIKE :like_pattern OR CAST(l.acccode AS TEXT) LIKE :like_pattern)
            ORDER BY l.ldgname
            """
        )
    else:
        raise AppServiceError(
            400,
            "Query parameter 'mode' must be either 'edit' or 'new'.",
            "mode",
        )

    res = await db.execute(sql, {"search": search, "like_pattern": like_pattern})
    return [LedgerLookupItem.model_validate(row) for row in res.mappings().all()]


async def lookup_salary_codes(
    db: AsyncSession,
    q: str | None = None,
) -> list[LedgerLookupItem]:
    search = (q or "").strip().lower()
    like_pattern = f"%{search}%"

    sql = text(
        """
        SELECT
            ldgno::BIGINT AS ldgno,
            '' AS uniqid,
            COALESCE(acccode, 0)::BIGINT AS acccode,
            ldgname,
            COALESCE(city, '') AS city
        FROM ledger
        WHERE grpnature <> 'G'
          AND (:search = '' OR LOWER(ldgname) LIKE :like_pattern OR CAST(acccode AS TEXT) LIKE :like_pattern)
        ORDER BY ldgname
        """
    )
    res = await db.execute(sql, {"search": search, "like_pattern": like_pattern})
    return [LedgerLookupItem.model_validate(row) for row in res.mappings().all()]


async def get_ledger_basic(db: AsyncSession, ldgno: int) -> LedgerBasicInfo:
    sql = text(
        """
        SELECT
            ldgno::BIGINT AS ldgno,
            COALESCE(acccode, 0)::BIGINT AS acccode,
            ldgname,
            COALESCE(ldgmailadd, '') AS ldgmailadd,
            COALESCE(city, '') AS city,
            COALESCE(pin, '') AS pin,
            COALESCE(ldgpanno, '') AS ldgpanno
        FROM ledger
        WHERE ldgno = :ldgno
        """
    )
    row = (await db.execute(sql, {"ldgno": ldgno})).mappings().first()
    if row is None:
        raise AppServiceError(404, f"Ledger account {ldgno} not found.")
    return LedgerBasicInfo.model_validate(row)


async def get_employee_meta(db: AsyncSession) -> EmployeeMetaResponse:
    dept_rows = (
        await db.execute(text("SELECT srno, deptname FROM empdeptwise ORDER BY deptname"))
    ).mappings().all()
    departments = [DepartmentItem.model_validate(r) for r in dept_rows]

    categories = list(
        (await db.scalars(text("SELECT catname FROM empcategory ORDER BY catname"))).all()
    )
    units = list(
        (await db.scalars(text("SELECT unitname FROM pbwunit ORDER BY unitname"))).all()
    )
    if not units:
        units = ["ALL"]

    designations = list(
        (
            await db.scalars(
                text(
                    "SELECT DISTINCT TRIM(desig) FROM empmaster WHERE COALESCE(TRIM(desig), '') <> '' ORDER BY 1"
                )
            )
        ).all()
    )
    educations = list(
        (
            await db.scalars(
                text(
                    "SELECT DISTINCT TRIM(education) FROM empmaster WHERE COALESCE(TRIM(education), '') <> '' ORDER BY 1"
                )
            )
        ).all()
    )
    nominee_relations = list(
        (
            await db.scalars(
                text(
                    "SELECT DISTINCT TRIM(nomineerelation) FROM empmaster WHERE COALESCE(TRIM(nomineerelation), '') <> '' ORDER BY 1"
                )
            )
        ).all()
    )

    setup_row = (
        await db.execute(
            text(
                "SELECT COALESCE(workdays, 26.0)::DOUBLE PRECISION AS workdays, "
                "COALESCE(stdloanded, 0.0)::DOUBLE PRECISION AS stdloanded "
                "FROM emppayrollsetup ORDER BY id LIMIT 1"
            )
        )
    ).mappings().first()

    if setup_row is not None:
        setup = PayrollSetupInfo.model_validate(setup_row)
        if setup.workdays <= 0:
            setup.workdays = Decimal("26.00")
    else:
        setup = PayrollSetupInfo(workdays=Decimal("26.00"), stdloanded=Decimal("300.00"))

    return EmployeeMetaResponse(
        departments=departments,
        categories=categories,
        units=units,
        designations=designations,
        educations=educations,
        nominee_relations=nominee_relations,
        setup=setup,
    )


async def fetch_employee_detail(db: AsyncSession, ldgno: int) -> EmployeeDetailResponse:
    emp_sql = text(
        """
        SELECT
            e.ldgno::BIGINT AS ldgno,
            COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
            COALESCE(e.accode, l.acccode, 0)::BIGINT AS acccode,
            COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
            COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS ldgname,
            COALESCE(NULLIF(e.ldgmailadd, ''), l.ldgmailadd, '') AS ldgmailadd,
            COALESCE(NULLIF(e.city, ''), l.city, '') AS city,
            COALESCE(NULLIF(e.pin, ''), l.pin, '') AS pin,
            COALESCE(NULLIF(e.ldgpanno, ''), l.ldgpanno, '') AS ldgpanno,
            COALESCE(e.empgujname, '') AS empgujname,
            COALESCE(e.fathername, '') AS fathername,
            e.joindate,
            COALESCE(e.desig, '') AS desig,
            COALESCE(e.department, '') AS department,
            e.empdept,
            d.deptname,
            COALESCE(e.category, '') AS category,
            e.birthdate,
            COALESCE(e.age, 0) AS age,
            COALESCE(TRIM(e.sex), 'M') AS sex,
            COALESCE(e.education, '') AS education,
            COALESCE(e.nominee, '') AS nominee,
            COALESCE(e.nomineerelation, '') AS nomineerelation,
            COALESCE(e.salarytype, 'FIXED') AS salarytype,
            COALESCE(e.salaryamt, 0.0)::DOUBLE PRECISION AS salaryamt,
            COALESCE(e.rate, 0.0)::DOUBLE PRECISION AS rate,
            COALESCE(e.hra, 0.0)::DOUBLE PRECISION AS hra,
            COALESCE(e.hrarate, 0.0)::DOUBLE PRECISION AS hrarate,
            COALESCE(e.ca, 0.0)::DOUBLE PRECISION AS ca,
            COALESCE(e.carate, 0.0)::DOUBLE PRECISION AS carate,
            COALESCE(e.ea, 0.0)::DOUBLE PRECISION AS ea,
            COALESCE(e.earate, 0.0)::DOUBLE PRECISION AS earate,
            COALESCE(e.grossrate, 0.0)::DOUBLE PRECISION AS grossrate,
            COALESCE(e.tds_amt, 0.0)::DOUBLE PRECISION AS tds_amt,
            COALESCE(e.perbonus, 0.0)::DOUBLE PRECISION AS perbonus,
            COALESCE(e.fuelallowance, 0.0)::DOUBLE PRECISION AS fuelallowance,
            COALESCE(e.loaninstpb, 0.0)::DOUBLE PRECISION AS loaninstpb,
            e.salarycd::BIGINT AS salarycd,
            s.acccode::BIGINT AS salarycode,
            COALESCE(NULLIF(TRIM(e.salaryname), ''), s.ldgname, '') AS salaryname,
            COALESCE(e.loaninst, 0.0)::DOUBLE PRECISION AS loaninst,
            COALESCE(e.paymode, 'CASH') AS paymode,
            COALESCE(e.bankaccno, '') AS bankaccno,
            e.bankaccopdt,
            (COALESCE(e.ot, 0) <> 0) AS ot,
            COALESCE(e.pfno, '') AS pfno,
            COALESCE(e.wagelimitforpf, 0.0)::DOUBLE PRECISION AS wagelimitforpf,
            COALESCE(e.esino, '') AS esino,
            COALESCE(e.edlino, '') AS edlino,
            COALESCE(e.bloodgroup, '') AS bloodgroup,
            COALESCE(e.form24code, 0) AS form24code,
            COALESCE(e.fileno, '') AS fileno,
            COALESCE(e.dispeno, '') AS dispeno,
            COALESCE(e.licno, '') AS licno,
            e.licjoindt,
            COALESCE(e.unit, 'ALL') AS unit,
            e.resigndt,
            COALESCE(e.notes, '') AS notes,
            COALESCE(e.empbankcode, '') AS empbankcode,
            COALESCE(e.empbankname, '') AS empbankname,
            COALESCE(e.empbankadd, '') AS empbankadd,
            (e.photo_data IS NOT NULL AND OCTET_LENGTH(e.photo_data) > 0) AS has_photo,
            (SELECT COUNT(*)::INTEGER FROM emp_attachments a WHERE a.ldgno = e.ldgno) AS attachments_count
        FROM empmaster e
        LEFT JOIN ledger l ON l.ldgno = e.ldgno
        LEFT JOIN ledger s ON s.ldgno = e.salarycd
        LEFT JOIN empdeptwise d ON d.srno = e.empdept
        WHERE e.ldgno = :ldgno
        """
    )
    emp_row = (await db.execute(emp_sql, {"ldgno": ldgno})).mappings().first()
    if emp_row is None:
        raise AppServiceError(404, f"Employee record {ldgno} not found.")

    employee = EmployeeRecord.model_validate(emp_row)

    cl_loan_raw = await db.scalar(
        text("SELECT COALESCE(ABS(SUM(signed_amt)), 0) FROM voutran WHERE vouldgcd = :ldgno"),
        {"ldgno": ldgno},
    )
    cl_loan = round2(cl_loan_raw)

    raw_workdays = await db.scalar(
        text("SELECT COALESCE(workdays, 26.0)::DOUBLE PRECISION FROM emppayrollsetup ORDER BY id LIMIT 1")
    )
    workdays = round2(raw_workdays) if raw_workdays and Decimal(str(raw_workdays)) > 0 else Decimal("26.00")

    # All 28 columns of empsalarytrn ordered by emthyr
    history_sql = text(
        """
        SELECT
            COALESCE(t.emth, '') AS emth,
            COALESCE(t.erate, 0.0)::DOUBLE PRECISION AS erate,
            COALESCE(t.eworkdays, 0.0)::DOUBLE PRECISION AS eworkdays,
            CASE
                WHEN (COALESCE(t.estdwrkdays, 0.0) - COALESCE(t.eworkdays, 0.0)) <= 0 THEN 0.0
                ELSE (COALESCE(t.estdwrkdays, 0.0) - COALESCE(t.eworkdays, 0.0))
            END::DOUBLE PRECISION AS absent_days,
            COALESCE(t.esalaryamt, 0.0)::DOUBLE PRECISION AS esalaryamt,
            COALESCE(t.eothrs, 0.0)::DOUBLE PRECISION AS eothrs,
            COALESCE(t.eotdays, 0.0)::DOUBLE PRECISION AS eotdays,
            COALESCE(t.eotamt, 0.0)::DOUBLE PRECISION AS eotamt,
            COALESCE(t.totalpay, 0.0)::DOUBLE PRECISION AS totalpay,
            COALESCE(t.eptax, 0.0)::DOUBLE PRECISION AS eptax,
            COALESCE(t.eesi, 0.0)::DOUBLE PRECISION AS eesi,
            COALESCE(t.epf, 0.0)::DOUBLE PRECISION AS epf,
            COALESCE(t.pf, 0.0)::DOUBLE PRECISION AS pf,
            COALESCE(t.fpf, 0.0)::DOUBLE PRECISION AS fpf,
            COALESCE(t.eadvance, 0.0)::DOUBLE PRECISION AS eadvance,
            COALESCE(t.eincinst, 0.0)::DOUBLE PRECISION AS eincinst,
            COALESCE(t.eloaninst, 0.0)::DOUBLE PRECISION AS eloaninst,
            COALESCE(t.eloanamt, 0.0)::DOUBLE PRECISION AS eloanamt,
            COALESCE(t.enetloanamt, 0.0)::DOUBLE PRECISION AS enetloanamt,
            COALESCE(t.emedamt, 0.0)::DOUBLE PRECISION AS emedamt,
            COALESCE(t.etotmedamt, 0.0)::DOUBLE PRECISION AS etotmedamt,
            COALESCE(t.enetmedamt, 0.0)::DOUBLE PRECISION AS enetmedamt,
            COALESCE(t.estdwrkdays, 0.0)::DOUBLE PRECISION AS estdwrkdays,
            t.eldg::BIGINT AS eldg,
            COALESCE(t.epaytype, '') AS epaytype,
            COALESCE(t.netsalary, 0.0)::DOUBLE PRECISION AS netsalary,
            COALESCE(t.salarytopay, 0.0)::DOUBLE PRECISION AS salarytopay,
            COALESCE(t.etds, 0.0)::DOUBLE PRECISION AS etds
        FROM empsalarytrn t
        WHERE t.eldg = :ldgno
        ORDER BY t.emthyr ASC NULLS LAST, t.srno ASC
        """
    )
    history_rows = (await db.execute(history_sql, {"ldgno": ldgno})).mappings().all()
    salary_history = [SalaryTrnRow.model_validate(r) for r in history_rows]

    total_salary = _calc_total_salary(
        employee.salarytype,
        employee.salaryamt,
        employee.rate,
        employee.hra,
        employee.ca,
        employee.ea,
    )

    return EmployeeDetailResponse(
        employee=employee,
        cl_loan=cl_loan,
        total_salary=total_salary,
        workdays=workdays,
        salary_history=salary_history,
    )


async def upsert_employee(
    db: AsyncSession,
    ldgno: int | None,
    payload: UpsertEmployeeRequest,
    is_create: bool = False,
) -> EmployeeDetailResponse:
    empname = (payload.empname or payload.ldgname or "").strip()
    if not empname:
        raise AppServiceError(400, "Employee Name is required.", "empname")

    salarytype = _normalize_salary_type(payload.salarytype)
    paymode = _normalize_paymode(payload.paymode)
    sex = _normalize_sex(payload.sex)

    # Non-negative monetary/rate checks
    if (
        payload.salaryamt < 0
        or payload.rate < 0
        or payload.hra < 0
        or payload.ca < 0
        or payload.ea < 0
        or payload.loaninst < 0
        or payload.tds_amt < 0
        or payload.perbonus < 0
        or payload.fuelallowance < 0
        or payload.loaninstpb < 0
        or payload.wagelimitforpf < 0
    ):
        raise AppServiceError(400, "Monetary and rate fields cannot be negative.", "salaryamt")

    # Derive age from birthdate when age <= 0, then enforce age > 0
    if payload.age > 0:
        age = payload.age
    elif payload.birthdate is not None:
        age = max(0, date.today().year - payload.birthdate.year)
    else:
        age = 0

    if age <= 0:
        raise AppServiceError(
            400,
            "Age must be greater than zero (or provide a valid Birth Date).",
            "age",
        )

    bankaccno = payload.bankaccno.strip()
    if paymode == "BANK":
        if not bankaccno or bankaccno == "0":
            raise AppServiceError(
                400,
                "Bank A/c. No. is required when Payment Mode is Bank.",
                "bankaccno",
            )
        bankaccopdt = payload.bankaccopdt
    else:
        bankaccopdt = None

    pfno = payload.pfno.strip()
    if _is_pf_set(pfno):
        if payload.wagelimitforpf <= 0:
            raise AppServiceError(
                400,
                "Salary Limit (for PF) cannot be zero when P.F. No. is specified.",
                "wagelimitforpf",
            )
        wagelimitforpf = round2(payload.wagelimitforpf)
    else:
        wagelimitforpf = Decimal("0.00")

    licjoindt = payload.licjoindt or payload.joindate

    async with db.begin():
        if is_create:
            # Auto-allocate standalone primary key ldgno when not provided
            if ldgno is not None and ldgno > 0:
                exists = await db.scalar(
                    text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE ldgno = :ldgno)"),
                    {"ldgno": ldgno},
                )
                if exists:
                    raise AppServiceError(409, f"Employee record {ldgno} already exists.")
                target_ldgno = ldgno
            else:
                target_ldgno = int(await db.scalar(text("SELECT nextval('empmaster_ldgno_seq')")))

            # Auto-generate or verify unique EMP-0001 uniqid
            candidate_uid = payload.uniqid.strip().upper()
            if candidate_uid:
                uid_taken = await db.scalar(
                    text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE UPPER(uniqid) = UPPER(:uid))"),
                    {"uid": candidate_uid},
                )
                uniqid = await generate_next_uniqid(db) if uid_taken else candidate_uid
            else:
                uniqid = await generate_next_uniqid(db)
        else:
            if ldgno is None or ldgno <= 0:
                raise AppServiceError(400, "Valid Employee ID (ldgno) is required.")
            existing_row = (
                await db.execute(
                    text("SELECT ldgno, COALESCE(uniqid, '') AS uniqid FROM empmaster WHERE ldgno = :ldgno"),
                    {"ldgno": ldgno},
                )
            ).mappings().first()
            if existing_row is None:
                raise AppServiceError(404, f"Employee record {ldgno} not found.")
            target_ldgno = ldgno
            # Keep existing uniqid strictly read-only on edit
            uniqid = existing_row["uniqid"].strip() or await generate_next_uniqid(db)

        accode = payload.accode if payload.accode > 0 else target_ldgno

        # Department & Category are optional (disabled in standalone UI); look up deptname only if empdept provided
        deptname = payload.department.strip()
        if payload.empdept is not None and payload.empdept > 0:
            found_dept = await db.scalar(
                text("SELECT deptname FROM empdeptwise WHERE srno = :empdept"),
                {"empdept": payload.empdept},
            )
            if found_dept:
                deptname = found_dept

        raw_workdays = await db.scalar(
            text("SELECT COALESCE(workdays, 26.0)::DOUBLE PRECISION FROM emppayrollsetup ORDER BY id LIMIT 1")
        )
        workdays = (
            round2(raw_workdays)
            if raw_workdays is not None and Decimal(str(raw_workdays)) > 0
            else Decimal("26.00")
        )

        # Recalculate 26-day rates with Decimal ROUND_HALF_UP
        if salarytype == "DAILY WAGES":
            if payload.rate <= 0:
                raise AppServiceError(
                    400,
                    "Rate must be greater than zero for Daily Wages.",
                    "rate",
                )
            salaryamt = Decimal("0.00")
            rate = round2(payload.rate)
            hra = round2(payload.hra)
            hrarate = hra
            ca = round2(payload.ca)
            carate = ca
            ea = round2(payload.ea)
            earate = ea
            grossrate = round2(rate + hra + ca + ea)
        else:
            if payload.salaryamt <= 0:
                raise AppServiceError(400, "Salary Rs. must be greater than zero.", "salaryamt")
            salaryamt = round2(payload.salaryamt)
            hra = round2(payload.hra)
            ca = round2(payload.ca)
            ea = round2(payload.ea)
            rate = round2(salaryamt / workdays)
            hrarate = round2(hra / workdays)
            carate = round2(ca / workdays)
            earate = round2(ea / workdays)
            grossrate = round2((salaryamt + hra + ca + ea) / workdays)

        ot_flag = 1 if payload.ot else 0
        unit = payload.unit.strip() or "ALL"
        salarycd = payload.salarycd if (payload.salarycd is not None and payload.salarycd > 0) else None

        upsert_sql = text(
            """
            INSERT INTO empmaster (
                ldgno, uniqid, accode, empname, ldgmailadd, city, pin, ldgpanno,
                empgujname, fathername, joindate, desig, department, empdept,
                category, birthdate, age, sex, education, nominee, nomineerelation,
                salarytype, salaryamt, rate, hra, hrarate, ca, carate, ea, earate, grossrate,
                tds_amt, perbonus, fuelallowance, loaninstpb, salarycd, salaryname, loaninst,
                paymode, bankaccno, bankaccopdt, ot, pfno, wagelimitforpf,
                esino, edlino, bloodgroup, form24code, fileno, dispeno, licno,
                licjoindt, unit, resigndt, notes
            ) VALUES (
                :ldgno, :uniqid, :accode, :empname, :ldgmailadd, :city, :pin, :ldgpanno,
                :empgujname, :fathername, :joindate, :desig, :department, :empdept,
                :category, :birthdate, :age, :sex, :education, :nominee, :nomineerelation,
                :salarytype, :salaryamt, :rate, :hra, :hrarate, :ca, :carate, :ea, :earate, :grossrate,
                :tds_amt, :perbonus, :fuelallowance, :loaninstpb, :salarycd, :salaryname, :loaninst,
                :paymode, :bankaccno, :bankaccopdt, :ot, :pfno, :wagelimitforpf,
                :esino, :edlino, :bloodgroup, :form24code, :fileno, :dispeno, :licno,
                :licjoindt, :unit, :resigndt, :notes
            )
            ON CONFLICT (ldgno) DO UPDATE SET
                accode          = EXCLUDED.accode,
                empname         = EXCLUDED.empname,
                ldgmailadd      = EXCLUDED.ldgmailadd,
                city            = EXCLUDED.city,
                pin             = EXCLUDED.pin,
                ldgpanno        = EXCLUDED.ldgpanno,
                empgujname      = EXCLUDED.empgujname,
                fathername      = EXCLUDED.fathername,
                joindate        = EXCLUDED.joindate,
                desig           = EXCLUDED.desig,
                department      = EXCLUDED.department,
                empdept         = EXCLUDED.empdept,
                category        = EXCLUDED.category,
                birthdate       = EXCLUDED.birthdate,
                age             = EXCLUDED.age,
                sex             = EXCLUDED.sex,
                education       = EXCLUDED.education,
                nominee         = EXCLUDED.nominee,
                nomineerelation = EXCLUDED.nomineerelation,
                salarytype      = EXCLUDED.salarytype,
                salaryamt       = EXCLUDED.salaryamt,
                rate            = EXCLUDED.rate,
                hra             = EXCLUDED.hra,
                hrarate         = EXCLUDED.hrarate,
                ca              = EXCLUDED.ca,
                carate          = EXCLUDED.carate,
                ea              = EXCLUDED.ea,
                earate          = EXCLUDED.earate,
                grossrate       = EXCLUDED.grossrate,
                tds_amt         = EXCLUDED.tds_amt,
                perbonus        = EXCLUDED.perbonus,
                fuelallowance   = EXCLUDED.fuelallowance,
                loaninstpb      = EXCLUDED.loaninstpb,
                salarycd        = EXCLUDED.salarycd,
                salaryname      = EXCLUDED.salaryname,
                loaninst        = EXCLUDED.loaninst,
                paymode         = EXCLUDED.paymode,
                bankaccno       = EXCLUDED.bankaccno,
                bankaccopdt     = EXCLUDED.bankaccopdt,
                ot              = EXCLUDED.ot,
                pfno            = EXCLUDED.pfno,
                wagelimitforpf  = EXCLUDED.wagelimitforpf,
                esino           = EXCLUDED.esino,
                edlino          = EXCLUDED.edlino,
                bloodgroup      = EXCLUDED.bloodgroup,
                form24code      = EXCLUDED.form24code,
                fileno          = EXCLUDED.fileno,
                dispeno         = EXCLUDED.dispeno,
                licno           = EXCLUDED.licno,
                licjoindt       = EXCLUDED.licjoindt,
                unit            = EXCLUDED.unit,
                resigndt        = EXCLUDED.resigndt,
                notes           = EXCLUDED.notes
            """
        )

        params: dict[str, Any] = {
            "ldgno": target_ldgno,
            "uniqid": uniqid,
            "accode": accode,
            "empname": empname,
            "ldgmailadd": payload.ldgmailadd.strip(),
            "city": payload.city.strip(),
            "pin": payload.pin.strip(),
            "ldgpanno": payload.ldgpanno.strip().upper(),
            "empgujname": payload.empgujname.strip(),
            "fathername": payload.fathername.strip(),
            "joindate": payload.joindate,
            "desig": payload.desig.strip(),
            "department": deptname,
            "empdept": payload.empdept,
            "category": payload.category.strip(),
            "birthdate": payload.birthdate,
            "age": age,
            "sex": sex,
            "education": payload.education.strip(),
            "nominee": payload.nominee.strip().upper(),
            "nomineerelation": payload.nomineerelation.strip().upper(),
            "salarytype": salarytype,
            "salaryamt": float(salaryamt),
            "rate": float(rate),
            "hra": float(hra),
            "hrarate": float(hrarate),
            "ca": float(ca),
            "carate": float(carate),
            "ea": float(ea),
            "earate": float(earate),
            "grossrate": float(grossrate),
            "tds_amt": float(round2(payload.tds_amt)),
            "perbonus": float(round2(payload.perbonus)),
            "fuelallowance": float(round2(payload.fuelallowance)),
            "loaninstpb": float(round2(payload.loaninstpb)),
            "salarycd": salarycd,
            "salaryname": payload.salaryname.strip(),
            "loaninst": float(round2(payload.loaninst)),
            "paymode": paymode,
            "bankaccno": bankaccno,
            "bankaccopdt": bankaccopdt,
            "ot": ot_flag,
            "pfno": pfno,
            "wagelimitforpf": float(wagelimitforpf),
            "esino": payload.esino.strip(),
            "edlino": payload.edlino.strip(),
            "bloodgroup": payload.bloodgroup.strip(),
            "form24code": payload.form24code,
            "fileno": payload.fileno.strip(),
            "dispeno": payload.dispeno.strip(),
            "licno": payload.licno.strip(),
            "licjoindt": licjoindt,
            "unit": unit,
            "resigndt": payload.resigndt,
            "notes": payload.notes.strip(),
        }
        await db.execute(upsert_sql, params)

    return await fetch_employee_detail(db, target_ldgno)


async def delete_employee(db: AsyncSession, ldgno: int) -> DeleteResponse:
    async with db.begin():
        result = await db.execute(
            text("DELETE FROM empmaster WHERE ldgno = :ldgno"),
            {"ldgno": ldgno},
        )
        if result.rowcount == 0:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return DeleteResponse(deleted=True, ldgno=ldgno)


async def get_pf_bank(db: AsyncSession, ldgno: int) -> PfBankResponse:
    sql = text(
        """
        SELECT
            e.ldgno::BIGINT AS ldgno,
            CASE
                WHEN COALESCE(TRIM(e.empbankcode), '') = '' THEN COALESCE(e.bankaccno, '')
                ELSE e.empbankcode
            END AS empbankcode,
            COALESCE(e.empbankname, '') AS empbankname,
            CASE
                WHEN COALESCE(TRIM(e.empbankcode), '') = '' AND COALESCE(TRIM(e.empbankadd), '') = '' THEN
                    COALESCE(
                        (
                            SELECT bl.ldgmailadd
                            FROM emppayrollsetup s
                            INNER JOIN ledger bl ON bl.ldgno = s.cmpbankcd
                            ORDER BY s.id
                            LIMIT 1
                        ),
                        ''
                    )
                ELSE COALESCE(e.empbankadd, '')
            END AS empbankadd
        FROM empmaster e
        WHERE e.ldgno = :ldgno
        """
    )
    row = (await db.execute(sql, {"ldgno": ldgno})).mappings().first()
    if row is None:
        raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return PfBankResponse.model_validate(row)


def _validate_photo_payload(data: bytes, content_type: str | None) -> str:
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime == "image/jpg":
        mime = "image/jpeg"
    if mime not in ALLOWED_PHOTO_MIMES:
        raise AppServiceError(
            415,
            "Unsupported image type. Allowed formats: JPEG, PNG, WebP.",
            "photo",
        )
    if not data:
        raise AppServiceError(400, "Uploaded photo file is empty.", "photo")
    if len(data) > MAX_PHOTO_BYTES:
        raise AppServiceError(
            400,
            "Photo exceeds the maximum allowed size of 2 MB.",
            "photo",
        )

    is_jpeg = data.startswith(b"\xff\xd8\xff")
    is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if (
        (mime == "image/jpeg" and not is_jpeg)
        or (mime == "image/png" and not is_png)
        or (mime == "image/webp" and not is_webp)
    ):
        raise AppServiceError(
            415,
            "File contents do not match the declared image format (JPEG, PNG, or WebP).",
            "photo",
        )
    return mime


async def upload_employee_photo(
    db: AsyncSession,
    ldgno: int,
    data: bytes,
    content_type: str | None,
) -> PhotoStatusResponse:
    mime = _validate_photo_payload(data, content_type)
    async with db.begin():
        row = (
            await db.execute(
                text(
                    """
                    UPDATE empmaster
                    SET photo_data = :photo_data,
                        photo_mime = :photo_mime
                    WHERE ldgno = :ldgno
                    RETURNING ldgno::BIGINT AS ldgno
                    """
                ),
                {"photo_data": data, "photo_mime": mime, "ldgno": ldgno},
            )
        ).mappings().first()
        if row is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return PhotoStatusResponse(
        ldgno=ldgno,
        has_photo=True,
        photo_mime=mime,
        size_bytes=len(data),
    )


async def get_employee_photo(db: AsyncSession, ldgno: int) -> tuple[bytes, str]:
    row = (
        await db.execute(
            text(
                """
                SELECT photo_data, photo_mime
                FROM empmaster
                WHERE ldgno = :ldgno
                """
            ),
            {"ldgno": ldgno},
        )
    ).mappings().first()
    if row is None:
        raise AppServiceError(404, f"Employee record {ldgno} not found.")
    photo_data = row["photo_data"]
    if not photo_data:
        raise AppServiceError(404, f"Employee {ldgno} does not have a stored photo.")
    return bytes(photo_data), (row["photo_mime"] or "image/jpeg")


async def delete_employee_photo(db: AsyncSession, ldgno: int) -> PhotoStatusResponse:
    async with db.begin():
        row = (
            await db.execute(
                text(
                    """
                    UPDATE empmaster
                    SET photo_data = NULL,
                        photo_mime = NULL
                    WHERE ldgno = :ldgno
                    RETURNING ldgno::BIGINT AS ldgno
                    """
                ),
                {"ldgno": ldgno},
            )
        ).mappings().first()
        if row is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return PhotoStatusResponse(
        ldgno=ldgno,
        has_photo=False,
        photo_mime=None,
        size_bytes=0,
    )


def _validate_attachment_payload(
    data: bytes,
    content_type: str | None,
    description: str,
) -> tuple[str, str]:
    cleaned_desc = description.strip()
    if not cleaned_desc:
        raise AppServiceError(
            400,
            "Description is required for the document attachment.",
            "description",
        )

    mime = (content_type or "").split(";")[0].strip().lower()
    if mime == "image/jpg":
        mime = "image/jpeg"
    if mime not in ALLOWED_ATTACHMENT_MIMES:
        raise AppServiceError(
            415,
            "Unsupported file type. Allowed formats: PDF, JPEG, PNG, WebP.",
            "file",
        )
    if not data:
        raise AppServiceError(400, "Uploaded document file is empty.", "file")

    is_pdf = data.startswith(b"%PDF-")
    is_jpeg = data.startswith(b"\xff\xd8\xff")
    is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"

    if (
        (mime == "application/pdf" and not is_pdf)
        or (mime == "image/jpeg" and not is_jpeg)
        or (mime == "image/png" and not is_png)
        or (mime == "image/webp" and not is_webp)
    ):
        raise AppServiceError(
            415,
            "File contents do not match the declared format (PDF, JPEG, PNG, or WebP).",
            "file",
        )
    return mime, cleaned_desc


async def list_attachments(db: AsyncSession, ldgno: int) -> list[AttachmentItem]:
    exists = await db.scalar(
        text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE ldgno = :ldgno)"),
        {"ldgno": ldgno},
    )
    if not exists:
        raise AppServiceError(404, f"Employee record {ldgno} not found.")

    rows = (
        await db.execute(
            text(
                """
                SELECT
                    id,
                    ldgno::BIGINT AS ldgno,
                    uniqid,
                    doc_date,
                    doc_type,
                    description,
                    file_name,
                    mime_type,
                    file_size,
                    created_at
                FROM emp_attachments
                WHERE ldgno = :ldgno
                ORDER BY doc_date DESC, id DESC
                """
            ),
            {"ldgno": ldgno},
        )
    ).mappings().all()
    return [AttachmentItem.model_validate(r) for r in rows]


async def create_attachment(
    db: AsyncSession,
    ldgno: int,
    file_name: str | None,
    content_type: str | None,
    data: bytes,
    doc_date: date,
    description: str,
    doc_type: str | None = None,
) -> AttachmentItem:
    mime, cleaned_desc = _validate_attachment_payload(data, content_type, description)
    safe_name = Path(file_name or "document").name.strip() or "document"
    safe_name = safe_name[:255]
    cleaned_type = (doc_type or "").strip()[:40] or None

    async with db.begin():
        emp_row = (
            await db.execute(
                text(
                    "SELECT COALESCE(NULLIF(TRIM(uniqid), ''), 'EMP-' || LPAD(ldgno::TEXT, 4, '0')) AS uniqid "
                    "FROM empmaster WHERE ldgno = :ldgno"
                ),
                {"ldgno": ldgno},
            )
        ).mappings().first()
        if emp_row is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")

        row = (
            await db.execute(
                text(
                    """
                    INSERT INTO emp_attachments (
                        ldgno, uniqid, doc_date, doc_type, description,
                        file_name, mime_type, file_size, file_data
                    ) VALUES (
                        :ldgno, :uniqid, :doc_date, :doc_type, :description,
                        :file_name, :mime_type, :file_size, :file_data
                    )
                    RETURNING id, ldgno::BIGINT AS ldgno, uniqid, doc_date, doc_type,
                              description, file_name, mime_type, file_size, created_at
                    """
                ),
                {
                    "ldgno": ldgno,
                    "uniqid": emp_row["uniqid"],
                    "doc_date": doc_date,
                    "doc_type": cleaned_type,
                    "description": cleaned_desc,
                    "file_name": safe_name,
                    "mime_type": mime,
                    "file_size": len(data),
                    "file_data": data,
                },
            )
        ).mappings().first()

    return AttachmentItem.model_validate(row)


async def download_attachment(
    db: AsyncSession,
    ldgno: int,
    attachment_id: int,
) -> tuple[bytes, str, str]:
    row = (
        await db.execute(
            text(
                """
                SELECT file_data, mime_type, file_name
                FROM emp_attachments
                WHERE id = :id AND ldgno = :ldgno
                """
            ),
            {"id": attachment_id, "ldgno": ldgno},
        )
    ).mappings().first()
    if row is None:
        raise AppServiceError(404, f"Attachment {attachment_id} not found for employee {ldgno}.")
    return bytes(row["file_data"]), row["mime_type"], row["file_name"]


async def delete_attachment(
    db: AsyncSession,
    ldgno: int,
    attachment_id: int,
) -> AttachmentDeleteResponse:
    async with db.begin():
        deleted_id = await db.scalar(
            text(
                "DELETE FROM emp_attachments WHERE id = :id AND ldgno = :ldgno RETURNING id"
            ),
            {"id": attachment_id, "ldgno": ldgno},
        )
        if deleted_id is None:
            raise AppServiceError(404, f"Attachment {attachment_id} not found for employee {ldgno}.")
        cnt = await db.scalar(
            text("SELECT COUNT(*)::INTEGER FROM emp_attachments WHERE ldgno = :ldgno"),
            {"ldgno": ldgno},
        )
    return AttachmentDeleteResponse(
        deleted=True,
        id=attachment_id,
        ldgno=ldgno,
        attachments_count=int(cnt or 0),
    )


def _norm_emp_name(value: str | None) -> str:
    cleaned = re.sub(r"[.,]+", " ", (value or "").lower())
    return re.sub(r"\s+", " ", cleaned).strip()


async def _load_employee_match_maps(db: AsyncSession) -> dict[str, Any]:
    rows = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno,
                    COALESCE(e.uniqid, '') AS uniqid,
                    COALESCE(NULLIF(BTRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.pfno, '') AS pfno,
                    COALESCE(e.esino, '') AS esino,
                    COALESCE(e.uan, '') AS uan,
                    COALESCE(e.paymode, 'CASH') AS paymode
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                """
            )
        )
    ).mappings().all()

    by_pf: dict[str, dict[str, Any]] = {}
    by_uan: dict[str, dict[str, Any]] = {}
    by_esi: dict[str, dict[str, Any]] = {}
    by_name: dict[str, list[dict[str, Any]]] = {}

    for r in rows:
        item = dict(r)
        pf = item["pfno"].strip().upper()
        uan = item["uan"].strip()
        esi = item["esino"].strip()
        nm = _norm_emp_name(item["empname"])
        if pf:
            by_pf[pf] = item
        if uan:
            by_uan[uan] = item
        if esi:
            by_esi[esi] = item
        if nm:
            by_name.setdefault(nm, []).append(item)

    return {
        "by_pf": by_pf,
        "by_uan": by_uan,
        "by_esi": by_esi,
        "by_name": by_name,
    }


async def parse_salary_pdf(
    db: AsyncSession,
    file_name: str | None,
    content_type: str | None,
    data: bytes,
) -> SalaryPdfParseResponse:
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime and mime not in ("application/pdf", "application/octet-stream"):
        raise AppServiceError(415, "Please upload a valid PDF salary register.", "file")
    if not data or not data.startswith(b"%PDF-"):
        raise AppServiceError(400, "Uploaded file is not a valid PDF document.", "file")

    try:
        parsed = parse_salary_register_pdf(data)
    except Exception as exc:
        raise AppServiceError(422, f"Failed to parse salary PDF: {exc}", "file") from exc

    if not parsed.rows:
        raise AppServiceError(
            422,
            "No salary register rows were detected in the uploaded PDF.",
            "file",
        )

    maps = await _load_employee_match_maps(db)
    out_rows: list[SalaryPdfRow] = []
    matched_count = 0
    unmatched_count = 0

    for row in parsed.rows:
        matched: dict[str, Any] | None = None
        method = "unmatched"

        pf_key = row.pf_no.strip().upper()
        uan_key = row.uan_no.strip()
        esi_key = row.esi_no.strip()
        name_key = _norm_emp_name(row.employee_name)

        if pf_key and pf_key in maps["by_pf"]:
            matched = maps["by_pf"][pf_key]
            method = "pf_no"
        elif uan_key and uan_key in maps["by_uan"]:
            matched = maps["by_uan"][uan_key]
            method = "uan"
        elif esi_key and esi_key in maps["by_esi"]:
            matched = maps["by_esi"][esi_key]
            method = "esi_no"
        elif name_key and len(maps["by_name"].get(name_key, [])) == 1:
            matched = maps["by_name"][name_key][0]
            method = "name"

        if matched is not None:
            matched_count += 1
            match_status = "matched"
            include = True
        else:
            unmatched_count += 1
            match_status = "unmatched"
            include = False

        out_rows.append(
            SalaryPdfRow(
                sr_no=row.sr_no,
                employee_name=row.employee_name,
                category=row.category,
                pf_no=row.pf_no,
                esi_no=row.esi_no,
                uan_no=row.uan_no,
                min_wage=row.min_wage,
                act_basic=row.act_basic,
                pf_wages=row.pf_wages,
                esi_wages=row.esi_wages,
                p_day=row.p_day,
                ot_hr=row.ot_hr,
                basic_da=row.basic_da,
                hra=row.hra,
                medi=row.medi,
                convy=row.convy,
                education=row.education,
                ince_all=row.ince_all,
                wasing=row.wasing,
                ot_amt=row.ot_amt,
                total_allow=row.total_allow,
                gross=row.gross,
                pf=row.pf,
                esi=row.esi,
                it=row.it,
                advance=row.advance,
                loan=row.loan,
                pt=row.pt,
                wf=row.wf,
                fine=row.fine,
                damage=row.damage,
                other_deduc=row.other_deduc,
                total_deduc=row.total_deduc,
                net_pay=row.net_pay,
                matched_ldgno=matched["ldgno"] if matched else None,
                matched_uniqid=matched["uniqid"] if matched else "",
                matched_empname=matched["empname"] if matched else "",
                match_method=method,
                match_status=match_status,
                include=include,
            )
        )

    totals = {
        "p_day": round2(sum((r.p_day for r in out_rows), Decimal("0.00"))),
        "basic_da": round2(sum((r.basic_da for r in out_rows), Decimal("0.00"))),
        "gross": round2(sum((r.gross for r in out_rows), Decimal("0.00"))),
        "pf": round2(sum((r.pf for r in out_rows), Decimal("0.00"))),
        "esi": round2(sum((r.esi for r in out_rows), Decimal("0.00"))),
        "pt": round2(sum((r.pt for r in out_rows), Decimal("0.00"))),
        "total_deduc": round2(sum((r.total_deduc for r in out_rows), Decimal("0.00"))),
        "net_pay": round2(sum((r.net_pay for r in out_rows), Decimal("0.00"))),
    }

    return SalaryPdfParseResponse(
        file_name=Path(file_name or "salary.pdf").name,
        month_label=parsed.month_label or "Unknown Period",
        emthyr=parsed.emthyr,
        payment_date=parsed.payment_date,
        working_days=parsed.working_days,
        categories=parsed.categories,
        total_rows=len(out_rows),
        matched_count=matched_count,
        unmatched_count=unmatched_count,
        totals=totals,
        warnings=parsed.warnings,
        rows=out_rows,
    )


async def import_salary_pdf_rows(
    db: AsyncSession,
    payload: SalaryPdfImportRequest,
) -> SalaryPdfImportResponse:
    if not payload.month_label.strip():
        raise AppServiceError(400, "Salary month label is required.", "month_label")

    inserted_count = 0
    updated_count = 0
    skipped_unmatched_count = 0
    imported_ldgno_list: list[int] = []

    std_workdays = round2(payload.working_days)
    if std_workdays <= 0:
        std_workdays = Decimal("26.00")

    async with db.begin():
        emp_rows = (
            await db.execute(
                text("SELECT ldgno, COALESCE(paymode, 'CASH') AS paymode FROM empmaster")
            )
        ).mappings().all()
        emp_paymodes = {int(r["ldgno"]): str(r["paymode"] or "CASH") for r in emp_rows}

        for row in payload.rows:
            if not row.include or not row.matched_ldgno:
                skipped_unmatched_count += 1
                continue

            ldgno = int(row.matched_ldgno)
            if ldgno not in emp_paymodes:
                raise AppServiceError(
                    400,
                    f"Matched employee ID {ldgno} for {row.employee_name} does not exist.",
                    "rows",
                )

            erate = round2(row.act_basic / std_workdays)
            paymode = emp_paymodes[ldgno]
            params = {
                "eldg": ldgno,
                "emth": payload.month_label.strip()[:20],
                "emthyr": payload.emthyr,
                "erate": float(erate),
                "eworkdays": float(round2(row.p_day)),
                "estdwrkdays": float(std_workdays),
                "esalaryamt": float(round2(row.basic_da)),
                "eothrs": float(round2(row.ot_hr)),
                "eotdays": 0.0,
                "eotamt": float(round2(row.ot_amt)),
                "totalpay": float(round2(row.gross)),
                "eptax": float(round2(row.pt)),
                "eesi": float(round2(row.esi)),
                "epf": float(round2(row.pf)),
                "pf": float(round2(row.pf)),
                "fpf": 0.0,
                "eadvance": float(round2(row.advance)),
                "eincinst": float(round2(row.ince_all)),
                "eloaninst": float(round2(row.loan)),
                "epaytype": paymode,
                "netsalary": float(round2(row.net_pay)),
                "salarytopay": float(round2(row.net_pay)),
                "etds": float(round2(row.it)),
                "payment_date": payload.payment_date,
                "category": row.category[:80],
                "min_wage": float(round2(row.min_wage)),
                "act_basic": float(round2(row.act_basic)),
                "pf_wages": float(round2(row.pf_wages)),
                "esi_wages": float(round2(row.esi_wages)),
                "hra": float(round2(row.hra)),
                "medi": float(round2(row.medi)),
                "convy": float(round2(row.convy)),
                "education_all": float(round2(row.education)),
                "ince_all": float(round2(row.ince_all)),
                "wasing": float(round2(row.wasing)),
                "total_allow": float(round2(row.total_allow)),
                "wf": float(round2(row.wf)),
                "fine": float(round2(row.fine)),
                "damage": float(round2(row.damage)),
                "other_deduc": float(round2(row.other_deduc)),
                "total_deduc": float(round2(row.total_deduc)),
                "import_source": (payload.file_name or "salary.pdf")[:120],
            }

            existing_srno = await db.scalar(
                text(
                    """
                    SELECT srno FROM empsalarytrn
                    WHERE eldg = :eldg AND emthyr = :emthyr
                    ORDER BY srno DESC
                    LIMIT 1
                    """
                ),
                {"eldg": ldgno, "emthyr": payload.emthyr},
            )

            if existing_srno is not None:
                params["srno"] = int(existing_srno)
                await db.execute(
                    text(
                        """
                        UPDATE empsalarytrn SET
                            emth = :emth,
                            erate = :erate,
                            eworkdays = :eworkdays,
                            estdwrkdays = :estdwrkdays,
                            esalaryamt = :esalaryamt,
                            eothrs = :eothrs,
                            eotdays = :eotdays,
                            eotamt = :eotamt,
                            totalpay = :totalpay,
                            eptax = :eptax,
                            eesi = :eesi,
                            epf = :epf,
                            pf = :pf,
                            fpf = :fpf,
                            eadvance = :eadvance,
                            eincinst = :eincinst,
                            eloaninst = :eloaninst,
                            epaytype = :epaytype,
                            netsalary = :netsalary,
                            salarytopay = :salarytopay,
                            etds = :etds,
                            payment_date = :payment_date,
                            category = :category,
                            min_wage = :min_wage,
                            act_basic = :act_basic,
                            pf_wages = :pf_wages,
                            esi_wages = :esi_wages,
                            hra = :hra,
                            medi = :medi,
                            convy = :convy,
                            education_all = :education_all,
                            ince_all = :ince_all,
                            wasing = :wasing,
                            total_allow = :total_allow,
                            wf = :wf,
                            fine = :fine,
                            damage = :damage,
                            other_deduc = :other_deduc,
                            total_deduc = :total_deduc,
                            import_source = :import_source,
                            imported_at = NOW()
                        WHERE srno = :srno
                        """
                    ),
                    params,
                )
                updated_count += 1
            else:
                await db.execute(
                    text(
                        """
                        INSERT INTO empsalarytrn (
                            eldg, emth, emthyr, erate, eworkdays, estdwrkdays,
                            esalaryamt, eothrs, eotdays, eotamt, totalpay,
                            eptax, eesi, epf, pf, fpf, eadvance, eincinst, eloaninst,
                            epaytype, netsalary, salarytopay, etds,
                            payment_date, category, min_wage, act_basic, pf_wages, esi_wages,
                            hra, medi, convy, education_all, ince_all, wasing, total_allow,
                            wf, fine, damage, other_deduc, total_deduc, import_source, imported_at
                        ) VALUES (
                            :eldg, :emth, :emthyr, :erate, :eworkdays, :estdwrkdays,
                            :esalaryamt, :eothrs, :eotdays, :eotamt, :totalpay,
                            :eptax, :eesi, :epf, :pf, :fpf, :eadvance, :eincinst, :eloaninst,
                            :epaytype, :netsalary, :salarytopay, :etds,
                            :payment_date, :category, :min_wage, :act_basic, :pf_wages, :esi_wages,
                            :hra, :medi, :convy, :education_all, :ince_all, :wasing, :total_allow,
                            :wf, :fine, :damage, :other_deduc, :total_deduc, :import_source, NOW()
                        )
                        """
                    ),
                    params,
                )
                inserted_count += 1

            imported_ldgno_list.append(ldgno)

    return SalaryPdfImportResponse(
        month_label=payload.month_label,
        emthyr=payload.emthyr,
        inserted_count=inserted_count,
        updated_count=updated_count,
        skipped_unmatched_count=skipped_unmatched_count,
        imported_ldgno_list=imported_ldgno_list,
    )


async def update_pf_bank(
    db: AsyncSession,
    ldgno: int,
    payload: PfBankUpdateRequest,
) -> PfBankResponse:
    empbankcode = payload.empbankcode.strip()
    empbankname = payload.empbankname.strip()
    empbankadd = payload.empbankadd.strip()

    if len(empbankcode) > 60:
        raise AppServiceError(400, "Bank A/c. No. must be at most 60 characters.", "empbankcode")
    if len(empbankname) > 120:
        raise AppServiceError(400, "Name of Bank must be at most 120 characters.", "empbankname")

    async with db.begin():
        row = (
            await db.execute(
                text(
                    """
                    UPDATE empmaster
                    SET empbankcode = :empbankcode,
                        empbankname = :empbankname,
                        empbankadd  = :empbankadd
                    WHERE ldgno = :ldgno
                    RETURNING ldgno::BIGINT AS ldgno, empbankcode, empbankname, empbankadd
                    """
                ),
                {
                    "empbankcode": empbankcode,
                    "empbankname": empbankname,
                    "empbankadd": empbankadd,
                    "ldgno": ldgno,
                },
            )
        ).mappings().first()
        if row is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")

    return PfBankResponse.model_validate(row)


def _validate_photo_payload(data: bytes, content_type: str | None) -> str:
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime == "image/jpg":
        mime = "image/jpeg"
    if mime not in ALLOWED_PHOTO_MIMES:
        raise AppServiceError(
            415,
            "Unsupported image type. Allowed formats: JPEG, PNG, WebP.",
            "photo",
        )
    if not data:
        raise AppServiceError(400, "Uploaded photo file is empty.", "photo")
    if len(data) > MAX_PHOTO_BYTES:
        raise AppServiceError(
            400,
            "Photo exceeds the maximum allowed size of 2 MB.",
            "photo",
        )

    is_jpeg = data.startswith(b"\xff\xd8\xff")
    is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if (
        (mime == "image/jpeg" and not is_jpeg)
        or (mime == "image/png" and not is_png)
        or (mime == "image/webp" and not is_webp)
    ):
        raise AppServiceError(
            415,
            "File contents do not match the declared image format (JPEG, PNG, or WebP).",
            "photo",
        )
    return mime


async def upload_employee_photo(
    db: AsyncSession,
    ldgno: int,
    data: bytes,
    content_type: str | None,
) -> PhotoStatusResponse:
    mime = _validate_photo_payload(data, content_type)
    async with db.begin():
        row = (
            await db.execute(
                text(
                    """
                    UPDATE empmaster
                    SET photo_data = :photo_data,
                        photo_mime = :photo_mime
                    WHERE ldgno = :ldgno
                    RETURNING ldgno::BIGINT AS ldgno
                    """
                ),
                {"photo_data": data, "photo_mime": mime, "ldgno": ldgno},
            )
        ).mappings().first()
        if row is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return PhotoStatusResponse(
        ldgno=ldgno,
        has_photo=True,
        photo_mime=mime,
        size_bytes=len(data),
    )


async def get_employee_photo(db: AsyncSession, ldgno: int) -> tuple[bytes, str]:
    row = (
        await db.execute(
            text(
                """
                SELECT photo_data, photo_mime
                FROM empmaster
                WHERE ldgno = :ldgno
                """
            ),
            {"ldgno": ldgno},
        )
    ).mappings().first()
    if row is None:
        raise AppServiceError(404, f"Employee record {ldgno} not found.")
    photo_data = row["photo_data"]
    if not photo_data:
        raise AppServiceError(404, f"Employee {ldgno} does not have a stored photo.")
    return bytes(photo_data), (row["photo_mime"] or "image/jpeg")


async def delete_employee_photo(db: AsyncSession, ldgno: int) -> PhotoStatusResponse:
    async with db.begin():
        row = (
            await db.execute(
                text(
                    """
                    UPDATE empmaster
                    SET photo_data = NULL,
                        photo_mime = NULL
                    WHERE ldgno = :ldgno
                    RETURNING ldgno::BIGINT AS ldgno
                    """
                ),
                {"ldgno": ldgno},
            )
        ).mappings().first()
        if row is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return PhotoStatusResponse(
        ldgno=ldgno,
        has_photo=False,
        photo_mime=None,
        size_bytes=0,
    )


def _validate_attachment_payload(
    data: bytes,
    content_type: str | None,
    description: str,
) -> tuple[str, str]:
    cleaned_desc = description.strip()
    if not cleaned_desc:
        raise AppServiceError(
            400,
            "Description is required for the document attachment.",
            "description",
        )

    mime = (content_type or "").split(";")[0].strip().lower()
    if mime == "image/jpg":
        mime = "image/jpeg"
    if mime not in ALLOWED_ATTACHMENT_MIMES:
        raise AppServiceError(
            415,
            "Unsupported file type. Allowed formats: PDF, JPEG, PNG, WebP.",
            "file",
        )
    if not data:
        raise AppServiceError(400, "Uploaded document file is empty.", "file")

    is_pdf = data.startswith(b"%PDF-")
    is_jpeg = data.startswith(b"\xff\xd8\xff")
    is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"

    if (
        (mime == "application/pdf" and not is_pdf)
        or (mime == "image/jpeg" and not is_jpeg)
        or (mime == "image/png" and not is_png)
        or (mime == "image/webp" and not is_webp)
    ):
        raise AppServiceError(
            415,
            "File contents do not match the declared format (PDF, JPEG, PNG, or WebP).",
            "file",
        )
    return mime, cleaned_desc


async def list_attachments(db: AsyncSession, ldgno: int) -> list[AttachmentItem]:
    exists = await db.scalar(
        text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE ldgno = :ldgno)"),
        {"ldgno": ldgno},
    )
    if not exists:
        raise AppServiceError(404, f"Employee record {ldgno} not found.")

    rows = (
        await db.execute(
            text(
                """
                SELECT
                    id,
                    ldgno::BIGINT AS ldgno,
                    uniqid,
                    doc_date,
                    doc_type,
                    description,
                    file_name,
                    mime_type,
                    file_size,
                    created_at
                FROM emp_attachments
                WHERE ldgno = :ldgno
                ORDER BY doc_date DESC, id DESC
                """
            ),
            {"ldgno": ldgno},
        )
    ).mappings().all()
    return [AttachmentItem.model_validate(r) for r in rows]


async def create_attachment(
    db: AsyncSession,
    ldgno: int,
    file_name: str | None,
    content_type: str | None,
    data: bytes,
    doc_date: date,
    description: str,
    doc_type: str | None = None,
) -> AttachmentItem:
    mime, cleaned_desc = _validate_attachment_payload(data, content_type, description)
    safe_name = Path(file_name or "document").name.strip() or "document"
    safe_name = safe_name[:255]
    cleaned_type = (doc_type or "").strip()[:40] or None

    async with db.begin():
        emp_row = (
            await db.execute(
                text(
                    "SELECT COALESCE(NULLIF(TRIM(uniqid), ''), 'EMP-' || LPAD(ldgno::TEXT, 4, '0')) AS uniqid "
                    "FROM empmaster WHERE ldgno = :ldgno"
                ),
                {"ldgno": ldgno},
            )
        ).mappings().first()
        if emp_row is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")

        row = (
            await db.execute(
                text(
                    """
                    INSERT INTO emp_attachments (
                        ldgno, uniqid, doc_date, doc_type, description,
                        file_name, mime_type, file_size, file_data
                    ) VALUES (
                        :ldgno, :uniqid, :doc_date, :doc_type, :description,
                        :file_name, :mime_type, :file_size, :file_data
                    )
                    RETURNING id, ldgno::BIGINT AS ldgno, uniqid, doc_date, doc_type,
                              description, file_name, mime_type, file_size, created_at
                    """
                ),
                {
                    "ldgno": ldgno,
                    "uniqid": emp_row["uniqid"],
                    "doc_date": doc_date,
                    "doc_type": cleaned_type,
                    "description": cleaned_desc,
                    "file_name": safe_name,
                    "mime_type": mime,
                    "file_size": len(data),
                    "file_data": data,
                },
            )
        ).mappings().first()

    return AttachmentItem.model_validate(row)


async def download_attachment(
    db: AsyncSession,
    ldgno: int,
    attachment_id: int,
) -> tuple[bytes, str, str]:
    row = (
        await db.execute(
            text(
                """
                SELECT file_data, mime_type, file_name
                FROM emp_attachments
                WHERE id = :id AND ldgno = :ldgno
                """
            ),
            {"id": attachment_id, "ldgno": ldgno},
        )
    ).mappings().first()
    if row is None:
        raise AppServiceError(404, f"Attachment {attachment_id} not found for employee {ldgno}.")
    return bytes(row["file_data"]), row["mime_type"], row["file_name"]


async def delete_attachment(
    db: AsyncSession,
    ldgno: int,
    attachment_id: int,
) -> AttachmentDeleteResponse:
    async with db.begin():
        deleted_id = await db.scalar(
            text(
                "DELETE FROM emp_attachments WHERE id = :id AND ldgno = :ldgno RETURNING id"
            ),
            {"id": attachment_id, "ldgno": ldgno},
        )
        if deleted_id is None:
            raise AppServiceError(404, f"Attachment {attachment_id} not found for employee {ldgno}.")
        cnt = await db.scalar(
            text("SELECT COUNT(*)::INTEGER FROM emp_attachments WHERE ldgno = :ldgno"),
            {"ldgno": ldgno},
        )
    return AttachmentDeleteResponse(
        deleted=True,
        id=attachment_id,
        ldgno=ldgno,
        attachments_count=int(cnt or 0),
    )


def _norm_emp_name(value: str | None) -> str:
    cleaned = re.sub(r"[.,]+", " ", (value or "").lower())
    return re.sub(r"\s+", " ", cleaned).strip()


async def _load_employee_match_maps(db: AsyncSession) -> dict[str, Any]:
    rows = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno,
                    COALESCE(e.uniqid, '') AS uniqid,
                    COALESCE(NULLIF(BTRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.pfno, '') AS pfno,
                    COALESCE(e.esino, '') AS esino,
                    COALESCE(e.uan, '') AS uan,
                    COALESCE(e.paymode, 'CASH') AS paymode
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                """
            )
        )
    ).mappings().all()

    by_pf: dict[str, dict[str, Any]] = {}
    by_uan: dict[str, dict[str, Any]] = {}
    by_esi: dict[str, dict[str, Any]] = {}
    by_name: dict[str, list[dict[str, Any]]] = {}

    for r in rows:
        item = dict(r)
        pf = item["pfno"].strip().upper()
        uan = item["uan"].strip()
        esi = item["esino"].strip()
        nm = _norm_emp_name(item["empname"])
        if pf:
            by_pf[pf] = item
        if uan:
            by_uan[uan] = item
        if esi:
            by_esi[esi] = item
        if nm:
            by_name.setdefault(nm, []).append(item)

    return {
        "by_pf": by_pf,
        "by_uan": by_uan,
        "by_esi": by_esi,
        "by_name": by_name,
    }


async def parse_salary_pdf(
    db: AsyncSession,
    file_name: str | None,
    content_type: str | None,
    data: bytes,
) -> SalaryPdfParseResponse:
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime and mime not in ("application/pdf", "application/octet-stream"):
        raise AppServiceError(415, "Please upload a valid PDF salary register.", "file")
    if not data or not data.startswith(b"%PDF-"):
        raise AppServiceError(400, "Uploaded file is not a valid PDF document.", "file")

    try:
        parsed = parse_salary_register_pdf(data)
    except Exception as exc:
        raise AppServiceError(422, f"Failed to parse salary PDF: {exc}", "file") from exc

    if not parsed.rows:
        raise AppServiceError(
            422,
            "No salary register rows were detected in the uploaded PDF.",
            "file",
        )

    maps = await _load_employee_match_maps(db)
    out_rows: list[SalaryPdfRow] = []
    matched_count = 0
    unmatched_count = 0

    for row in parsed.rows:
        matched: dict[str, Any] | None = None
        method = "unmatched"

        pf_key = row.pf_no.strip().upper()
        uan_key = row.uan_no.strip()
        esi_key = row.esi_no.strip()
        name_key = _norm_emp_name(row.employee_name)

        if pf_key and pf_key in maps["by_pf"]:
            matched = maps["by_pf"][pf_key]
            method = "pf_no"
        elif uan_key and uan_key in maps["by_uan"]:
            matched = maps["by_uan"][uan_key]
            method = "uan"
        elif esi_key and esi_key in maps["by_esi"]:
            matched = maps["by_esi"][esi_key]
            method = "esi_no"
        elif name_key and len(maps["by_name"].get(name_key, [])) == 1:
            matched = maps["by_name"][name_key][0]
            method = "name"

        if matched is not None:
            matched_count += 1
            match_status = "matched"
            include = True
        else:
            unmatched_count += 1
            match_status = "unmatched"
            include = False

        out_rows.append(
            SalaryPdfRow(
                sr_no=row.sr_no,
                employee_name=row.employee_name,
                category=row.category,
                pf_no=row.pf_no,
                esi_no=row.esi_no,
                uan_no=row.uan_no,
                min_wage=row.min_wage,
                act_basic=row.act_basic,
                pf_wages=row.pf_wages,
                esi_wages=row.esi_wages,
                p_day=row.p_day,
                ot_hr=row.ot_hr,
                basic_da=row.basic_da,
                hra=row.hra,
                medi=row.medi,
                convy=row.convy,
                education=row.education,
                ince_all=row.ince_all,
                wasing=row.wasing,
                ot_amt=row.ot_amt,
                total_allow=row.total_allow,
                gross=row.gross,
                pf=row.pf,
                esi=row.esi,
                it=row.it,
                advance=row.advance,
                loan=row.loan,
                pt=row.pt,
                wf=row.wf,
                fine=row.fine,
                damage=row.damage,
                other_deduc=row.other_deduc,
                total_deduc=row.total_deduc,
                net_pay=row.net_pay,
                matched_ldgno=matched["ldgno"] if matched else None,
                matched_uniqid=matched["uniqid"] if matched else "",
                matched_empname=matched["empname"] if matched else "",
                match_method=method,
                match_status=match_status,
                include=include,
            )
        )

    totals = {
        "p_day": round2(sum((r.p_day for r in out_rows), Decimal("0.00"))),
        "basic_da": round2(sum((r.basic_da for r in out_rows), Decimal("0.00"))),
        "gross": round2(sum((r.gross for r in out_rows), Decimal("0.00"))),
        "pf": round2(sum((r.pf for r in out_rows), Decimal("0.00"))),
        "esi": round2(sum((r.esi for r in out_rows), Decimal("0.00"))),
        "pt": round2(sum((r.pt for r in out_rows), Decimal("0.00"))),
        "total_deduc": round2(sum((r.total_deduc for r in out_rows), Decimal("0.00"))),
        "net_pay": round2(sum((r.net_pay for r in out_rows), Decimal("0.00"))),
    }

    return SalaryPdfParseResponse(
        file_name=Path(file_name or "salary.pdf").name,
        month_label=parsed.month_label or "Unknown Period",
        emthyr=parsed.emthyr,
        payment_date=parsed.payment_date,
        working_days=parsed.working_days,
        categories=parsed.categories,
        total_rows=len(out_rows),
        matched_count=matched_count,
        unmatched_count=unmatched_count,
        totals=totals,
        warnings=parsed.warnings,
        rows=out_rows,
    )


async def import_salary_pdf_rows(
    db: AsyncSession,
    payload: SalaryPdfImportRequest,
) -> SalaryPdfImportResponse:
    if not payload.month_label.strip():
        raise AppServiceError(400, "Salary month label is required.", "month_label")

    inserted_count = 0
    updated_count = 0
    skipped_unmatched_count = 0
    imported_ldgno_list: list[int] = []

    std_workdays = round2(payload.working_days)
    if std_workdays <= 0:
        std_workdays = Decimal("26.00")

    async with db.begin():
        emp_rows = (
            await db.execute(
                text("SELECT ldgno, COALESCE(paymode, 'CASH') AS paymode FROM empmaster")
            )
        ).mappings().all()
        emp_paymodes = {int(r["ldgno"]): str(r["paymode"] or "CASH") for r in emp_rows}

        for row in payload.rows:
            if not row.include or not row.matched_ldgno:
                skipped_unmatched_count += 1
                continue

            ldgno = int(row.matched_ldgno)
            if ldgno not in emp_paymodes:
                raise AppServiceError(
                    400,
                    f"Matched employee ID {ldgno} for {row.employee_name} does not exist.",
                    "rows",
                )

            erate = round2(row.act_basic / std_workdays)
            paymode = emp_paymodes[ldgno]
            params = {
                "eldg": ldgno,
                "emth": payload.month_label.strip()[:20],
                "emthyr": payload.emthyr,
                "erate": float(erate),
                "eworkdays": float(round2(row.p_day)),
                "estdwrkdays": float(std_workdays),
                "esalaryamt": float(round2(row.basic_da)),
                "eothrs": float(round2(row.ot_hr)),
                "eotdays": 0.0,
                "eotamt": float(round2(row.ot_amt)),
                "totalpay": float(round2(row.gross)),
                "eptax": float(round2(row.pt)),
                "eesi": float(round2(row.esi)),
                "epf": float(round2(row.pf)),
                "pf": float(round2(row.pf)),
                "fpf": 0.0,
                "eadvance": float(round2(row.advance)),
                "eincinst": float(round2(row.ince_all)),
                "eloaninst": float(round2(row.loan)),
                "epaytype": paymode,
                "netsalary": float(round2(row.net_pay)),
                "salarytopay": float(round2(row.net_pay)),
                "etds": float(round2(row.it)),
                "payment_date": payload.payment_date,
                "category": row.category[:80],
                "min_wage": float(round2(row.min_wage)),
                "act_basic": float(round2(row.act_basic)),
                "pf_wages": float(round2(row.pf_wages)),
                "esi_wages": float(round2(row.esi_wages)),
                "hra": float(round2(row.hra)),
                "medi": float(round2(row.medi)),
                "convy": float(round2(row.convy)),
                "education_all": float(round2(row.education)),
                "ince_all": float(round2(row.ince_all)),
                "wasing": float(round2(row.wasing)),
                "total_allow": float(round2(row.total_allow)),
                "wf": float(round2(row.wf)),
                "fine": float(round2(row.fine)),
                "damage": float(round2(row.damage)),
                "other_deduc": float(round2(row.other_deduc)),
                "total_deduc": float(round2(row.total_deduc)),
                "import_source": (payload.file_name or "salary.pdf")[:120],
            }

            existing_srno = await db.scalar(
                text(
                    """
                    SELECT srno FROM empsalarytrn
                    WHERE eldg = :eldg AND emthyr = :emthyr
                    ORDER BY srno DESC
                    LIMIT 1
                    """
                ),
                {"eldg": ldgno, "emthyr": payload.emthyr},
            )

            if existing_srno is not None:
                params["srno"] = int(existing_srno)
                await db.execute(
                    text(
                        """
                        UPDATE empsalarytrn SET
                            emth = :emth,
                            erate = :erate,
                            eworkdays = :eworkdays,
                            estdwrkdays = :estdwrkdays,
                            esalaryamt = :esalaryamt,
                            eothrs = :eothrs,
                            eotdays = :eotdays,
                            eotamt = :eotamt,
                            totalpay = :totalpay,
                            eptax = :eptax,
                            eesi = :eesi,
                            epf = :epf,
                            pf = :pf,
                            fpf = :fpf,
                            eadvance = :eadvance,
                            eincinst = :eincinst,
                            eloaninst = :eloaninst,
                            epaytype = :epaytype,
                            netsalary = :netsalary,
                            salarytopay = :salarytopay,
                            etds = :etds,
                            payment_date = :payment_date,
                            category = :category,
                            min_wage = :min_wage,
                            act_basic = :act_basic,
                            pf_wages = :pf_wages,
                            esi_wages = :esi_wages,
                            hra = :hra,
                            medi = :medi,
                            convy = :convy,
                            education_all = :education_all,
                            ince_all = :ince_all,
                            wasing = :wasing,
                            total_allow = :total_allow,
                            wf = :wf,
                            fine = :fine,
                            damage = :damage,
                            other_deduc = :other_deduc,
                            total_deduc = :total_deduc,
                            import_source = :import_source,
                            imported_at = NOW()
                        WHERE srno = :srno
                        """
                    ),
                    params,
                )
                updated_count += 1
            else:
                await db.execute(
                    text(
                        """
                        INSERT INTO empsalarytrn (
                            eldg, emth, emthyr, erate, eworkdays, estdwrkdays,
                            esalaryamt, eothrs, eotdays, eotamt, totalpay,
                            eptax, eesi, epf, pf, fpf, eadvance, eincinst, eloaninst,
                            epaytype, netsalary, salarytopay, etds,
                            payment_date, category, min_wage, act_basic, pf_wages, esi_wages,
                            hra, medi, convy, education_all, ince_all, wasing, total_allow,
                            wf, fine, damage, other_deduc, total_deduc, import_source, imported_at
                        ) VALUES (
                            :eldg, :emth, :emthyr, :erate, :eworkdays, :estdwrkdays,
                            :esalaryamt, :eothrs, :eotdays, :eotamt, :totalpay,
                            :eptax, :eesi, :epf, :pf, :fpf, :eadvance, :eincinst, :eloaninst,
                            :epaytype, :netsalary, :salarytopay, :etds,
                            :payment_date, :category, :min_wage, :act_basic, :pf_wages, :esi_wages,
                            :hra, :medi, :convy, :education_all, :ince_all, :wasing, :total_allow,
                            :wf, :fine, :damage, :other_deduc, :total_deduc, :import_source, NOW()
                        )
                        """
                    ),
                    params,
                )
                inserted_count += 1

            imported_ldgno_list.append(ldgno)

    return SalaryPdfImportResponse(
        month_label=payload.month_label,
        emthyr=payload.emthyr,
        inserted_count=inserted_count,
        updated_count=updated_count,
        skipped_unmatched_count=skipped_unmatched_count,
        imported_ldgno_list=imported_ldgno_list,
    )
