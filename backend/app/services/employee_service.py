import calendar
import json
import re
import time
from datetime import date
from decimal import Decimal, ROUND_CEILING, ROUND_HALF_UP
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas import (
    AttachmentDeleteResponse,
    AttachmentItem,
    AttendanceDayMeta,
    AttendanceInitMonthRequest,
    AttendanceInitMonthResponse,
    AttendanceMatrixCell,
    AttendanceMatrixResponse,
    AttendanceMatrixRow,
    AttendanceMatrixSaveRequest,
    AttendanceMatrixSaveResponse,
    AttendanceSavedMonthsResponse,
    BulkQuickAddCreatedItem,
    BulkQuickAddPdfEmployeesRequest,
    BulkQuickAddPdfEmployeesResponse,
    CompanyProfileItem,
    CompanyProfileListResponse,
    CompanyProfilePayload,
    DailyAttendanceDayDetailResponse,
    DailyAttendanceDayDetailSaveRequest,
    DailyAttendanceDayDetailSaveResponse,
    DailyAttendanceEntryResponse,
    DailyAttendanceEntrySaveRequest,
    DayDetailContractItem,
    DayDetailEmployeeRow,
    DeleteResponse,
    DepartmentItem,
    EmployeeDetailResponse,
    EmployeeJobRateOverride,
    EmployeeJobRatesAssignRequest,
    EmployeeJobRatesAssignResponse,
    EmployeeListItem,
    EmployeeMetaResponse,
    EmployeeRecord,
    EsicStatementRow,
    EsicStatementSummary,
    ItemMasterItem,
    ItemMasterPayload,
    JobRateItem,
    JobRatePayload,
    LedgerBasicInfo,
    LedgerLookupItem,
    MapPdfEmployeeRequest,
    MapPdfEmployeeResponse,
    NextCodeResponse,
    PayrollSetupInfo,
    PfBankResponse,
    PfBankUpdateRequest,
    PfStatementRow,
    PfStatementSummary,
    PhotoStatusResponse,
    PieceWorkMonthlyGridItem,
    PieceWorkMonthlyGridResponse,
    PieceWorkMonthlyGridSaveRequest,
    PieceWorkMonthlyGridSaveResponse,
    PieceWorkRow,
    PtSlabBreakdownItem,
    PtStatementRow,
    PtStatementSummary,
    PushAttendanceToSalaryRequest,
    QuickAddPdfEmployeeRequest,
    SalaryImportExistingResponse,
    SalaryPdfImportRequest,
    SalaryPdfImportResponse,
    SalaryPdfParseResponse,
    SalaryPdfRow,
    SalarySheetCategorySubtotal,
    SalarySheetCommitRequest,
    SalarySheetCommitResponse,
    SalarySheetPreviewResponse,
    SalarySheetPreviewRow,
    SalarySlipItem,
    SalarySlipListResponse,
    SalaryTrnRow,
    StatutoryReportResponse,
    UpsertEmployeeRequest,
    round2,
)
from app.auth import ALL_MODULES, hash_password
from app.services.salary_pdf_parser import MONTH_MAP, parse_salary_register_pdf
from app.services.salary_sheet_parser import parse_raw_salary_sheet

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


def to_title_case_label(value: str | None) -> str:
    """Normalize whitespace and capitalize the first letter of each word."""
    cleaned = re.sub(r"\s+", " ", (value or "").strip())
    if not cleaned:
        return ""
    return re.sub(
        r"[A-Za-z]+",
        lambda m: m.group(0)[0].upper() + m.group(0)[1:].lower(),
        cleaned,
    )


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
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS salaryname VARCHAR(255) DEFAULT ''",
        "ALTER TABLE empmaster ALTER COLUMN salaryname TYPE VARCHAR(255)",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS daily_rate NUMERIC(12,2) NOT NULL DEFAULT 0.00",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS salarytype VARCHAR(32) NOT NULL DEFAULT 'FIXED'",
        "ALTER TABLE empmaster ALTER COLUMN salarytype TYPE VARCHAR(32)",
        """
        DO $$
        DECLARE
            v_ldgno BIGINT;
            v_next_num INTEGER;
            v_uniqid VARCHAR(40);
            v_pairs JSONB := '[
                {"names": ["govindbhai r. gondaliya", "govindbhai gondalia"], "rate": 725.00},
                {"names": ["mahmad khureshi"], "rate": 395.00},
                {"names": ["vinod khimjibhai odakiya", "vinod khimaji"], "rate": 400.00},
                {"names": ["vallabhabhai madhabhai gohel", "vallabhabhai gohel"], "rate": 750.00},
                {"names": ["rajesh vitthalrao ingole", "rajesh ingole"], "rate": 660.00},
                {"names": ["manishbhai amrutlal sakhol", "manishbhai shakhol"], "rate": 730.00},
                {"names": ["vanraj sukhabhai humbal", "vanraj"], "rate": 553.85},
                {"names": ["geetaben thuletia"], "rate": 415.00},
                {"names": ["geetaben girdharbhai solanki", "geetaben g. solanki"], "rate": 378.00},
                {"names": ["shirtaj hasambhai ambdani", "shirtaj aambdani"], "rate": 415.00},
                {"names": ["sarfaraj kherani"], "rate": 450.00},
                {"names": ["sachin thakarshibhai parghi", "sachin t.parghi"], "rate": 400.00},
                {"names": ["harshaben jayendrasinh mori", "mori harshaben jaydevsinh"], "rate": 421.00},
                {"names": ["lakshman singh sukul singh"], "rate": 415.00},
                {"names": ["nitinbhai h. panchhasara"], "rate": 725.00},
                {"names": ["narotambhai m. shrimali", "shrimali narotambhai m."], "rate": 825.00},
                {"names": ["vishal rudkiya"], "rate": 625.00},
                {"names": ["sonalal kumar"], "rate": 355.00},
                {"names": ["zakir h. ambaliya", "zakir h.ambaliya"], "rate": 390.00},
                {"names": ["parbatbhai m. solanki"], "rate": 460.00},
                {"names": ["sanoj yadav"], "rate": 400.00},
                {"names": ["jaydip virbhadra zala"], "rate": 420.00},
                {"names": ["ashvin sariya"], "rate": 470.00},
                {"names": ["surendrabhai vishwakarma"], "rate": 565.00},
                {"names": ["sobin mathura prasad sah", "sobin mathuraprasad shah"], "rate": 522.00},
                {"names": ["dhawalbhai meswaniya"], "rate": 1100.00},
                {"names": ["rekhaben"], "rate": 450.00},
                {"names": ["punit bipinbhai bhadaniya", "bhadaniya punit bipinbhai"], "rate": 1538.46},
                {"names": ["mitesh vinodray vyas", "mitesh vinodrai vyas"], "rate": 2692.31},
                {"names": ["chandreshbhai vallabhbhai poriya", "chandresh poriya"], "rate": 570.00},
                {"names": ["kamlesh madan chodhary"], "rate": 413.00},
                {"names": ["ashif masiya"], "rate": 450.00},
                {"names": ["dayalal nanjibhai vasani", "dayabhai vashani"], "rate": 360.00},
                {"names": ["jayendra j. sitapara", "jayendra sitapara"], "rate": 380.00},
                {"names": ["salimbhai alibhai chaniya", "salim alibhai"], "rate": 300.00},
                {"names": ["hareshbhai kadavala"], "rate": 375.00},
                {"names": ["rajeshkumar yadav", "rajesh helper yadav"], "rate": 285.00},
                {"names": ["ghanshyamsinh p. jadeja", "jadeja ghanshyamsinh p."], "rate": 465.00},
                {"names": ["jentibhai nakum"], "rate": 705.00},
                {"names": ["kishorbhai ramjibhai kothari", "kishorbhai securety"], "rate": 500.00},
                {"names": ["niteshbhai narshibhai dave", "nitesh dave"], "rate": 290.00},
                {"names": ["jitendra ramdularsinh yadav", "jitendra  yadav", "jitendra yadav"], "rate": 450.00},
                {"names": ["sunil kishorbhai makwana", "sunil makvana"], "rate": 455.00},
                {"names": ["dharmendra parmar"], "rate": 325.00},
                {"names": ["vipulbhai rambhai chavda", "vipul chavda"], "rate": 737.00}
            ]';
            v_item JSONB;
            v_rate NUMERIC(12,2);
            v_names TEXT[];
        BEGIN
            PERFORM setval(
                'empmaster_ldgno_seq',
                GREATEST(COALESCE((SELECT MAX(ldgno) FROM empmaster), 1000), 1000),
                true
            );
            IF NOT EXISTS (
                SELECT 1 FROM empmaster
                WHERE LOWER(TRIM(COALESCE(empname, ''))) = 'mahmad khureshi'
                   OR LOWER(TRIM(COALESCE(salaryname, ''))) = 'mahmad khureshi'
            ) THEN
                v_ldgno := nextval('empmaster_ldgno_seq');
                SELECT COALESCE(
                    MAX(
                        CASE
                            WHEN uniqid ~ '^EMP-[0-9]+$' THEN SUBSTRING(uniqid FROM 5)::INTEGER
                            ELSE 0
                        END
                    ),
                    0
                ) + 1
                INTO v_next_num
                FROM empmaster;
                v_uniqid := 'EMP-' || LPAD(v_next_num::TEXT, 4, '0');

                INSERT INTO empmaster (
                    ldgno, accode, uniqid, empname, salaryname, category,
                    salarytype, salaryamt, rate, daily_rate, grossrate,
                    pfno, esino, uanno, paymode
                ) VALUES (
                    v_ldgno, v_ldgno, v_uniqid, 'Mahmad Khureshi', 'Mahmad Khureshi', 'GENERAL',
                    'DAILY WAGES', 0.00, 395.00, 395.00, 0.00,
                    NULL, NULL, NULL, 'CASH'
                );
            END IF;

            IF EXISTS (
                SELECT 1 FROM empmaster
                WHERE UPPER(TRIM(COALESCE(salarytype, ''))) = 'DAILY WAGES'
                  AND COALESCE(daily_rate, 0) = 0
            ) THEN
                FOR v_item IN SELECT * FROM jsonb_array_elements(v_pairs)
                LOOP
                    v_rate := (v_item->>'rate')::NUMERIC(12,2);
                    SELECT ARRAY(SELECT jsonb_array_elements_text(v_item->'names')) INTO v_names;
                    UPDATE empmaster
                    SET daily_rate = v_rate,
                        rate = v_rate::DOUBLE PRECISION
                    WHERE UPPER(TRIM(COALESCE(salarytype, ''))) = 'DAILY WAGES'
                      AND (
                          LOWER(TRIM(COALESCE(empname, ''))) = ANY(v_names)
                          OR LOWER(TRIM(COALESCE(salaryname, ''))) = ANY(v_names)
                      );
                END LOOP;

                UPDATE empmaster
                SET daily_rate = ROUND(COALESCE(NULLIF(rate, 0.0), COALESCE(salaryamt, 0.0) / 26.0)::NUMERIC, 2)
                WHERE COALESCE(daily_rate, 0) = 0;
            END IF;
        END $$;
        """,
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM empmaster WHERE UPPER(TRIM(COALESCE(salarytype, ''))) = 'DAILY WAGES'
            ) THEN
                UPDATE empmaster
                SET salarytype = CASE
                    WHEN LOWER(TRIM(COALESCE(empname, ''))) IN (
                        'nikunj vyas',
                        'nikunj vinubhai vyas',
                        'vyas vandana r.',
                        'vandana r. vyas',
                        'dharmendra baijnath panday',
                        'dharmendra baijnath pandey',
                        'dipak vadgama',
                        'dipakbhai dayaljibhai vadgama',
                        'mithelesh kumar',
                        'mithilesh krishnbhagat mali',
                        'mehul amrutlal mehta'
                    )
                    OR LOWER(TRIM(COALESCE(salaryname, ''))) IN (
                        'nikunj vyas',
                        'nikunj vinubhai vyas',
                        'vyas vandana r.',
                        'vandana r. vyas',
                        'dharmendra baijnath panday',
                        'dharmendra baijnath pandey',
                        'dipak vadgama',
                        'dipakbhai dayaljibhai vadgama',
                        'mithelesh kumar',
                        'mithilesh krishnbhagat mali',
                        'mehul amrutlal mehta'
                    )
                    THEN 'FIXED'
                    ELSE 'DAILY WAGES'
                END;
            END IF;
        END $$;
        """,
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS photo_data BYTEA",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS photo_mime VARCHAR(64)",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS uanno VARCHAR(32) DEFAULT ''",
        "ALTER TABLE empmaster ALTER COLUMN pfno DROP NOT NULL",
        "ALTER TABLE empmaster ALTER COLUMN esino DROP NOT NULL",
        "ALTER TABLE empmaster ALTER COLUMN uanno DROP NOT NULL",
        "UPDATE empmaster SET uanno = LEFT(TRIM(uan), 32) WHERE COALESCE(TRIM(uanno), '') = '' AND COALESCE(TRIM(uan), '') <> ''",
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
        "ALTER TABLE empsalarytrn ADD COLUMN IF NOT EXISTS salarytype VARCHAR(32) DEFAULT ''",
        """
        UPDATE empsalarytrn s
        SET ince_all = 0.0,
            eincinst = 0.0
        FROM empmaster e
        WHERE e.ldgno = s.eldg
          AND (e.uniqid = 'EMP-0028' OR s.eldg = 1038)
          AND TRIM(s.emth) IN ('Oct - 2026', 'Oct-2026')
          AND (COALESCE(s.ince_all, 0.0) <> 0.0 OR COALESCE(s.eincinst, 0.0) <> 0.0)
        """,
        """
        UPDATE empsalarytrn
        SET ince_all = 0.0,
            eincinst = 0.0
        WHERE TRIM(emth) IN ('Oct - 2026', 'Oct-2026')
          AND ince_all > totalpay
          AND totalpay > 0
        """,
        "CREATE INDEX IF NOT EXISTS idx_empsalarytrn_eldg_emthyr_lookup ON empsalarytrn (eldg, emthyr)",
        """
        CREATE TABLE IF NOT EXISTS company_profile (
            id           SERIAL PRIMARY KEY,
            company_name VARCHAR(255) NOT NULL,
            address      TEXT DEFAULT '',
            category     VARCHAR(100) DEFAULT '',
            pf_no        VARCHAR(64) DEFAULT '',
            esi_no       VARCHAR(64) DEFAULT '',
            pan_no       VARCHAR(32) DEFAULT '',
            lin_no       VARCHAR(64) DEFAULT '',
            is_active    BOOLEAN NOT NULL DEFAULT FALSE,
            created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """,
        "ALTER TABLE company_profile ADD COLUMN IF NOT EXISTS address TEXT DEFAULT ''",
        "ALTER TABLE company_profile ADD COLUMN IF NOT EXISTS category VARCHAR(100) DEFAULT ''",
        "ALTER TABLE company_profile ADD COLUMN IF NOT EXISTS pf_no VARCHAR(64) DEFAULT ''",
        "ALTER TABLE company_profile ADD COLUMN IF NOT EXISTS esi_no VARCHAR(64) DEFAULT ''",
        "ALTER TABLE company_profile ADD COLUMN IF NOT EXISTS pan_no VARCHAR(32) DEFAULT ''",
        "ALTER TABLE company_profile ADD COLUMN IF NOT EXISTS lin_no VARCHAR(64) DEFAULT ''",
        "ALTER TABLE company_profile ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT FALSE",
        """
        CREATE TABLE IF NOT EXISTS item_master (
            id          SERIAL PRIMARY KEY,
            item_name   VARCHAR(150) NOT NULL UNIQUE,
            description TEXT DEFAULT '',
            is_active   BOOLEAN NOT NULL DEFAULT TRUE,
            created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS job_rate_master (
            id             SERIAL PRIMARY KEY,
            item_id        INTEGER NOT NULL REFERENCES item_master(id) ON DELETE CASCADE,
            operation_name VARCHAR(150) NOT NULL,
            rate_per_piece NUMERIC(12,2) NOT NULL DEFAULT 0.00,
            is_active      BOOLEAN NOT NULL DEFAULT TRUE,
            UNIQUE(item_id, operation_name)
        )
        """,
        """
        CREATE TABLE IF NOT EXISTS daily_attendance (
            id            SERIAL PRIMARY KEY,
            company_id    INTEGER,
            uniqid        VARCHAR(32) NOT NULL,
            att_date      DATE NOT NULL,
            month_year    VARCHAR(16) NOT NULL,
            status        VARCHAR(8) NOT NULL DEFAULT 'P',
            ot_hours      NUMERIC(8,2) NOT NULL DEFAULT 0.00,
            day_earning   NUMERIC(12,2) NOT NULL DEFAULT 0.00,
            ot_earning    NUMERIC(12,2) NOT NULL DEFAULT 0.00,
            piece_earning NUMERIC(12,2) NOT NULL DEFAULT 0.00,
            remarks       TEXT DEFAULT '',
            UNIQUE(uniqid, att_date)
        )
        """,
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS overtime_enabled BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE empmaster ADD COLUMN IF NOT EXISTS contract_enabled BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE job_rate_master ADD COLUMN IF NOT EXISTS short_name VARCHAR(64) DEFAULT ''",
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_job_rate_master_short_name_uniq
            ON job_rate_master (LOWER(TRIM(short_name)))
            WHERE COALESCE(TRIM(short_name), '') <> ''
        """,
        "ALTER TABLE daily_piece_work ADD COLUMN IF NOT EXISTS short_name VARCHAR(64) DEFAULT ''",
        """
        CREATE TABLE IF NOT EXISTS employee_job_rates (
            id          SERIAL PRIMARY KEY,
            uniqid      VARCHAR(32) NOT NULL,
            job_rate_id INTEGER NOT NULL REFERENCES job_rate_master(id) ON DELETE CASCADE,
            created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(uniqid, job_rate_id)
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_employee_job_rates_uniqid ON employee_job_rates (uniqid)",
        "ALTER TABLE employee_job_rates ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE employee_job_rates ADD COLUMN IF NOT EXISTS rate_per_piece NUMERIC(12,2)",
        """
        UPDATE employee_job_rates ejr
        SET rate_per_piece = jrm.rate_per_piece
        FROM job_rate_master jrm
        WHERE ejr.job_rate_id = jrm.id AND ejr.rate_per_piece IS NULL
        """,
        "CREATE INDEX IF NOT EXISTS idx_daily_attendance_month_uniqid ON daily_attendance (month_year, uniqid)",
        """
        CREATE TABLE IF NOT EXISTS daily_piece_work (
            id             SERIAL PRIMARY KEY,
            attendance_id  INTEGER REFERENCES daily_attendance(id) ON DELETE CASCADE,
            uniqid         VARCHAR(32) NOT NULL,
            work_date      DATE NOT NULL,
            month_year     VARCHAR(16) NOT NULL,
            item_id        INTEGER REFERENCES item_master(id) ON DELETE SET NULL,
            job_rate_id    INTEGER REFERENCES job_rate_master(id) ON DELETE SET NULL,
            item_name      VARCHAR(150) NOT NULL,
            operation_name VARCHAR(150) NOT NULL,
            rate_per_piece NUMERIC(12,2) NOT NULL,
            quantity       NUMERIC(12,2) NOT NULL,
            amount         NUMERIC(12,2) NOT NULL
        )
        """,
        "CREATE INDEX IF NOT EXISTS idx_daily_piece_work_uniqid_date ON daily_piece_work (uniqid, work_date)",
        """
        CREATE TABLE IF NOT EXISTS payroll_users (
            id              SERIAL PRIMARY KEY,
            username        VARCHAR(100) NOT NULL UNIQUE,
            full_name       VARCHAR(150) DEFAULT '',
            password_hash   TEXT NOT NULL,
            is_admin        BOOLEAN NOT NULL DEFAULT FALSE,
            is_active       BOOLEAN NOT NULL DEFAULT TRUE,
            can_view        BOOLEAN NOT NULL DEFAULT TRUE,
            can_modify      BOOLEAN NOT NULL DEFAULT FALSE,
            can_delete      BOOLEAN NOT NULL DEFAULT FALSE,
            can_view_salary BOOLEAN NOT NULL DEFAULT FALSE,
            can_view_rates  BOOLEAN NOT NULL DEFAULT FALSE,
            allowed_modules JSONB NOT NULL DEFAULT '["employee_details"]'::jsonb,
            created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """,
        """
        INSERT INTO company_profile (
            company_name, address, category, pf_no, esi_no, pan_no, lin_no, is_active
        )
        SELECT
            'J-CAM ENGG. CORPORATION',
            'Aji-2,road, Q. Plot No.245,rajkot. Rajkot.',
            'GENERAL',
            'GJ/19746',
            '37000024410000699',
            '',
            '',
            TRUE
        WHERE NOT EXISTS (SELECT 1 FROM company_profile)
        """,
    ]
    async with db.begin():
        for stmt in stmts:
            await db.execute(text(stmt))
        await db.execute(
            text(
                "SELECT setval('empmaster_ldgno_seq', GREATEST(COALESCE((SELECT MAX(ldgno) FROM empmaster), 0), 1000), true)"
            )
        )
        has_admin = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM payroll_users WHERE is_admin = TRUE)")
        )
        if not has_admin:
            await db.execute(
                text(
                    """
                    INSERT INTO payroll_users (
                        username, full_name, password_hash, is_admin, is_active,
                        can_view, can_modify, can_delete, can_view_salary, can_view_rates,
                        allowed_modules
                    ) VALUES (
                        'admin', 'Administrator', :password_hash, TRUE, TRUE,
                        TRUE, TRUE, TRUE, TRUE, TRUE,
                        CAST(:allowed_modules AS JSONB)
                    )
                    ON CONFLICT (username) DO NOTHING
                    """
                ),
                {
                    "password_hash": hash_password("admin"),
                    "allowed_modules": json.dumps(ALL_MODULES),
                },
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
            COALESCE(NULLIF(e.daily_rate, 0.0), e.rate, 0.0)::DOUBLE PRECISION AS rate,
            COALESCE(NULLIF(e.daily_rate, 0.0), e.rate, 0.0)::DOUBLE PRECISION AS daily_rate,
            COALESCE(e.grossrate, 0.0)::DOUBLE PRECISION AS grossrate,
            CASE
                WHEN UPPER(TRIM(COALESCE(e.salarytype, 'FIXED'))) = 'DAILY WAGES'
                    THEN (COALESCE(NULLIF(e.daily_rate, 0.0), e.rate, 0.0) + COALESCE(e.hra, 0.0) + COALESCE(e.ca, 0.0) + COALESCE(e.ea, 0.0))
                ELSE (COALESCE(e.salaryamt, 0.0) + COALESCE(e.hra, 0.0) + COALESCE(e.ca, 0.0) + COALESCE(e.ea, 0.0))
            END::DOUBLE PRECISION AS total_salary,
            COALESCE(e.paymode, 'CASH') AS paymode,
            e.resigndt,
            COALESCE(NULLIF(TRIM(e.uanno), ''), e.uan, '') AS uanno,
            COALESCE(e.salaryname, '') AS salaryname,
            (e.photo_data IS NOT NULL AND OCTET_LENGTH(e.photo_data) > 0) AS has_photo,
            (SELECT COUNT(*)::INTEGER FROM emp_attachments a WHERE a.ldgno = e.ldgno) AS attachments_count,
            COALESCE(e.overtime_enabled, FALSE) AS overtime_enabled,
            COALESCE(e.contract_enabled, FALSE) AS contract_enabled
        FROM empmaster e
        LEFT JOIN ledger l ON l.ldgno = e.ldgno
        WHERE (
            :search = ''
            OR LOWER(COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '')) LIKE :like_pattern
            OR LOWER(COALESCE(e.salaryname, '')) LIKE :like_pattern
            OR LOWER(COALESCE(e.uniqid, '')) LIKE :like_pattern
            OR LOWER(COALESCE(e.uanno, e.uan, '')) LIKE :like_pattern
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
            COALESCE(NULLIF(TRIM(e.uanno), ''), e.uan, '') AS uanno,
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
            (SELECT COUNT(*)::INTEGER FROM emp_attachments a WHERE a.ldgno = e.ldgno) AS attachments_count,
            COALESCE(e.overtime_enabled, FALSE) AS overtime_enabled,
            COALESCE(e.contract_enabled, FALSE) AS contract_enabled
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

    allowed_rows = (
        await db.execute(
            text(
                """
                SELECT ejr.job_rate_id,
                       ejr.sort_order,
                       COALESCE(ejr.rate_per_piece, jrm.rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece
                FROM employee_job_rates ejr
                JOIN job_rate_master jrm ON jrm.id = ejr.job_rate_id
                WHERE ejr.uniqid = :uid
                ORDER BY ejr.sort_order ASC, ejr.id ASC
                """
            ),
            {"uid": emp_row["uniqid"]},
        )
    ).mappings().all()
    allowed_ids = [int(r["job_rate_id"]) for r in allowed_rows]
    allowed_rates = [
        EmployeeJobRateOverride(
            job_rate_id=int(r["job_rate_id"]),
            rate_per_piece=round2(Decimal(str(r["rate_per_piece"] or 0))),
            sort_order=int(r["sort_order"] or 0),
        )
        for r in allowed_rows
    ]
    employee = EmployeeRecord.model_validate(
        {**dict(emp_row), "allowed_job_rate_ids": allowed_ids, "allowed_job_rates": allowed_rates}
    )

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
            COALESCE(t.etds, 0.0)::DOUBLE PRECISION AS etds,
            COALESCE(t.category, '') AS category,
            COALESCE(t.salarytype, '') AS salarytype,
            COALESCE(t.min_wage, 0.0)::DOUBLE PRECISION AS min_wage,
            COALESCE(t.act_basic, 0.0)::DOUBLE PRECISION AS act_basic,
            COALESCE(t.pf_wages, 0.0)::DOUBLE PRECISION AS pf_wages,
            COALESCE(t.esi_wages, 0.0)::DOUBLE PRECISION AS esi_wages,
            COALESCE(t.hra, 0.0)::DOUBLE PRECISION AS hra,
            COALESCE(t.medi, 0.0)::DOUBLE PRECISION AS medi,
            COALESCE(t.convy, 0.0)::DOUBLE PRECISION AS convy,
            COALESCE(t.education_all, 0.0)::DOUBLE PRECISION AS education_all,
            COALESCE(t.ince_all, 0.0)::DOUBLE PRECISION AS ince_all,
            COALESCE(t.wasing, 0.0)::DOUBLE PRECISION AS wasing,
            COALESCE(t.total_allow, 0.0)::DOUBLE PRECISION AS total_allow,
            COALESCE(t.wf, 0.0)::DOUBLE PRECISION AS wf,
            COALESCE(t.fine, 0.0)::DOUBLE PRECISION AS fine,
            COALESCE(t.damage, 0.0)::DOUBLE PRECISION AS damage,
            COALESCE(t.other_deduc, 0.0)::DOUBLE PRECISION AS other_deduc,
            COALESCE(t.total_deduc, 0.0)::DOUBLE PRECISION AS total_deduc,
            t.payment_date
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

    pfno = (payload.pfno or "").strip()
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
            effective_rate = payload.rate if payload.rate > 0 else payload.daily_rate
            if effective_rate <= 0:
                raise AppServiceError(
                    400,
                    "Rate must be greater than zero for Daily Wages.",
                    "rate",
                )
            salaryamt = Decimal("0.00")
            rate = round2(effective_rate)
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
                salarytype, salaryamt, rate, daily_rate, hra, hrarate, ca, carate, ea, earate, grossrate,
                tds_amt, perbonus, fuelallowance, loaninstpb, salarycd, salaryname, loaninst,
                paymode, bankaccno, bankaccopdt, ot, pfno, uanno, wagelimitforpf,
                esino, edlino, bloodgroup, form24code, fileno, dispeno, licno,
                licjoindt, unit, resigndt, notes, overtime_enabled, contract_enabled
            ) VALUES (
                :ldgno, :uniqid, :accode, :empname, :ldgmailadd, :city, :pin, :ldgpanno,
                :empgujname, :fathername, :joindate, :desig, :department, :empdept,
                :category, :birthdate, :age, :sex, :education, :nominee, :nomineerelation,
                :salarytype, :salaryamt, :rate, :daily_rate, :hra, :hrarate, :ca, :carate, :ea, :earate, :grossrate,
                :tds_amt, :perbonus, :fuelallowance, :loaninstpb, :salarycd, :salaryname, :loaninst,
                :paymode, :bankaccno, :bankaccopdt, :ot, :pfno, :uanno, :wagelimitforpf,
                :esino, :edlino, :bloodgroup, :form24code, :fileno, :dispeno, :licno,
                :licjoindt, :unit, :resigndt, :notes, :overtime_enabled, :contract_enabled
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
                daily_rate      = EXCLUDED.daily_rate,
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
                uanno           = EXCLUDED.uanno,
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
                notes           = EXCLUDED.notes,
                overtime_enabled = EXCLUDED.overtime_enabled,
                contract_enabled = EXCLUDED.contract_enabled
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
            "daily_rate": float(rate),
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
            "uanno": (payload.uanno or "").strip()[:32],
            "wagelimitforpf": float(wagelimitforpf),
            "esino": (payload.esino or "").strip(),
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
            "overtime_enabled": bool(payload.overtime_enabled),
            "contract_enabled": bool(payload.contract_enabled),
        }
        await db.execute(upsert_sql, params)

        await db.execute(
            text("DELETE FROM employee_job_rates WHERE uniqid = :uid"),
            {"uid": uniqid},
        )
        if payload.contract_enabled and (payload.allowed_job_rates or payload.allowed_job_rate_ids):
            rate_entries: list[tuple[int, float | None]] = []
            seen_jr: set[int] = set()
            if payload.allowed_job_rates is not None:
                for entry in payload.allowed_job_rates:
                    jrid = int(entry.job_rate_id)
                    if jrid > 0 and jrid not in seen_jr:
                        seen_jr.add(jrid)
                        r_val = float(round2(entry.rate_per_piece)) if entry.rate_per_piece is not None else None
                        rate_entries.append((jrid, r_val))
            else:
                for x in payload.allowed_job_rate_ids:
                    jrid = int(x)
                    if jrid > 0 and jrid not in seen_jr:
                        seen_jr.add(jrid)
                        rate_entries.append((jrid, None))
            for sort_idx, (jrid, rate_override) in enumerate(rate_entries):
                await db.execute(
                    text(
                        """
                        INSERT INTO employee_job_rates (uniqid, job_rate_id, sort_order, rate_per_piece)
                        SELECT :uid, id, :sort_order, COALESCE(CAST(:rate_override AS NUMERIC(12,2)), rate_per_piece)
                        FROM job_rate_master WHERE id = :jrid
                        ON CONFLICT (uniqid, job_rate_id) DO UPDATE SET
                            sort_order = EXCLUDED.sort_order,
                            rate_per_piece = EXCLUDED.rate_per_piece
                        """
                    ),
                    {"uid": uniqid, "jrid": jrid, "sort_order": sort_idx, "rate_override": rate_override},
                )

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


async def map_pdf_employee(
    db: AsyncSession,
    payload: MapPdfEmployeeRequest,
) -> MapPdfEmployeeResponse:
    """Persist PDF register salaryname and empty statutory IDs onto an existing empmaster row."""
    salaryname = (payload.salaryname or "").strip()[:255]
    pfno = (payload.pfno or "").strip()[:40]
    esino = (payload.esino or "").strip()[:40]
    uanno = (payload.uanno or "").strip()[:32]

    async with db.begin():
        exists = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE ldgno = :ldgno)"),
            {"ldgno": payload.ldgno},
        )
        if not exists:
            raise AppServiceError(404, f"Employee record {payload.ldgno} not found.")

        await db.execute(
            text(
                """
                UPDATE empmaster
                SET
                    salaryname = CASE WHEN :salaryname <> '' THEN :salaryname ELSE salaryname END,
                    pfno       = CASE WHEN COALESCE(TRIM(pfno), '') = '' AND :pfno <> '' THEN :pfno ELSE pfno END,
                    esino      = CASE WHEN COALESCE(TRIM(esino), '') = '' AND :esino <> '' THEN :esino ELSE esino END,
                    uanno      = CASE WHEN COALESCE(TRIM(uanno), '') = '' AND :uanno <> '' THEN :uanno ELSE uanno END
                WHERE ldgno = :ldgno
                """
            ),
            {
                "ldgno": payload.ldgno,
                "salaryname": salaryname,
                "pfno": pfno,
                "esino": esino,
                "uanno": uanno,
            },
        )

    detail = await fetch_employee_detail(db, payload.ldgno)
    return MapPdfEmployeeResponse(employee=detail.employee)


async def quick_add_employee_from_pdf(
    db: AsyncSession,
    payload: QuickAddPdfEmployeeRequest,
) -> EmployeeDetailResponse:
    """Quick-add an unmatched PDF salary register row directly into empmaster."""
    empname = payload.empname.strip()[:120]
    if not empname:
        raise AppServiceError(400, "Employee Name is required.", "empname")

    salaryname = (payload.salaryname or empname).strip()[:255]
    pfno = (payload.pfno or "").strip()[:40]
    esino = (payload.esino or "").strip()[:40]
    uanno = (payload.uanno or "").strip()[:32]
    salarytype = _normalize_salary_type(payload.salarytype)
    salaryamt = round2(payload.salaryamt)
    if salaryamt < 0:
        raise AppServiceError(400, "Salary cannot be negative.", "salaryamt")

    async with db.begin():
        workdays = await db.scalar(text("SELECT workdays FROM emppayrollsetup ORDER BY id LIMIT 1"))
        workdays_dec = round2(Decimal(str(workdays or 26)))
        if workdays_dec <= 0:
            workdays_dec = Decimal("26.00")

        if salarytype == "DAILY WAGES":
            rate = round2(payload.daily_rate if payload.daily_rate > 0 else (payload.rate if payload.rate > 0 else salaryamt))
            salaryamt_db = Decimal("0.00")
            grossrate = rate
        else:
            salaryamt_db = salaryamt
            rate = round2(salaryamt_db / workdays_dec)
            grossrate = rate

        wagelimitforpf = Decimal("15000.00") if _is_pf_set(pfno) else Decimal("0.00")

        new_ldgno = int(await db.scalar(text("SELECT nextval('empmaster_ldgno_seq')")))
        uniqid = await generate_next_uniqid(db)
        await db.execute(
            text(
                """
                INSERT INTO empmaster (
                    ldgno, uniqid, accode, empname, salaryname,
                    category, salarytype, salaryamt, rate, daily_rate, grossrate,
                    paymode, pfno, uanno, wagelimitforpf, esino, unit
                ) VALUES (
                    :ldgno, :uniqid, :accode, :empname, :salaryname,
                    :category, :salarytype, :salaryamt, :rate, :daily_rate, :grossrate,
                    'CASH', :pfno, :uanno, :wagelimitforpf, :esino, 'ALL'
                )
                """
            ),
            {
                "ldgno": new_ldgno,
                "uniqid": uniqid,
                "accode": new_ldgno,
                "empname": empname,
                "salaryname": salaryname,
                "category": payload.category.strip()[:80],
                "salarytype": salarytype,
                "salaryamt": float(salaryamt_db),
                "rate": float(rate),
                "daily_rate": float(rate),
                "grossrate": float(grossrate),
                "pfno": pfno,
                "uanno": uanno,
                "wagelimitforpf": float(wagelimitforpf),
                "esino": esino,
            },
        )

    return await fetch_employee_detail(db, new_ldgno)


async def bulk_quick_add_employees_from_pdf(
    db: AsyncSession,
    payload: BulkQuickAddPdfEmployeesRequest,
) -> BulkQuickAddPdfEmployeesResponse:
    """Batch-create multiple unmatched PDF rows in empmaster inside a single transaction."""
    if not payload.items:
        return BulkQuickAddPdfEmployeesResponse(created=[])

    created_pairs: list[tuple[int, int]] = []
    async with db.begin():
        workdays = await db.scalar(text("SELECT workdays FROM emppayrollsetup ORDER BY id LIMIT 1"))
        workdays_dec = round2(Decimal(str(workdays or 26)))
        if workdays_dec <= 0:
            workdays_dec = Decimal("26.00")

        for item in payload.items:
            empname = item.empname.strip()[:120]
            if not empname:
                raise AppServiceError(400, "Employee Name is required for all bulk-add rows.", "items")

            salaryname = (item.salaryname or empname).strip()[:255]
            pfno = (item.pfno or "").strip()[:40]
            esino = (item.esino or "").strip()[:40]
            uanno = (item.uanno or "").strip()[:32]
            salarytype = _normalize_salary_type(item.salarytype)
            salaryamt = round2(item.salaryamt)
            if salaryamt < 0:
                raise AppServiceError(400, f"Salary cannot be negative for {empname}.", "items")

            if salarytype == "DAILY WAGES":
                rate = round2(item.daily_rate if item.daily_rate > 0 else (item.rate if item.rate > 0 else salaryamt))
                salaryamt_db = Decimal("0.00")
                grossrate = rate
            else:
                salaryamt_db = salaryamt
                rate = round2(salaryamt_db / workdays_dec)
                grossrate = rate

            wagelimitforpf = Decimal("15000.00") if _is_pf_set(pfno) else Decimal("0.00")
            new_ldgno = int(await db.scalar(text("SELECT nextval('empmaster_ldgno_seq')")))
            uniqid = await generate_next_uniqid(db)

            await db.execute(
                text(
                    """
                    INSERT INTO empmaster (
                        ldgno, uniqid, accode, empname, salaryname,
                        category, salarytype, salaryamt, rate, daily_rate, grossrate,
                        paymode, pfno, uanno, wagelimitforpf, esino, unit
                    ) VALUES (
                        :ldgno, :uniqid, :accode, :empname, :salaryname,
                        :category, :salarytype, :salaryamt, :rate, :daily_rate, :grossrate,
                        'CASH', :pfno, :uanno, :wagelimitforpf, :esino, 'ALL'
                    )
                    """
                ),
                {
                    "ldgno": new_ldgno,
                    "uniqid": uniqid,
                    "accode": new_ldgno,
                    "empname": empname,
                    "salaryname": salaryname,
                    "category": item.category.strip()[:80],
                    "salarytype": salarytype,
                    "salaryamt": float(salaryamt_db),
                    "rate": float(rate),
                    "daily_rate": float(rate),
                    "grossrate": float(grossrate),
                    "pfno": pfno,
                    "uanno": uanno,
                    "wagelimitforpf": float(wagelimitforpf),
                    "esino": esino,
                },
            )
            created_pairs.append((item.row_index, new_ldgno))

    created_items: list[BulkQuickAddCreatedItem] = []
    for row_index, ldgno in created_pairs:
        detail = await fetch_employee_detail(db, ldgno)
        created_items.append(BulkQuickAddCreatedItem(row_index=row_index, employee=detail.employee))

    return BulkQuickAddPdfEmployeesResponse(created=created_items)


async def list_companies(db: AsyncSession) -> CompanyProfileListResponse:
    rows = (
        await db.execute(
            text(
                """
                SELECT
                    id,
                    company_name,
                    COALESCE(address, '') AS address,
                    COALESCE(category, '') AS category,
                    COALESCE(pf_no, '') AS pf_no,
                    COALESCE(esi_no, '') AS esi_no,
                    COALESCE(pan_no, '') AS pan_no,
                    COALESCE(lin_no, '') AS lin_no,
                    COALESCE(is_active, FALSE) AS is_active,
                    created_at,
                    updated_at
                FROM company_profile
                ORDER BY is_active DESC, id ASC
                """
            )
        )
    ).mappings().all()
    companies = [CompanyProfileItem.model_validate(r) for r in rows]
    active = next((c for c in companies if c.is_active), companies[0] if companies else None)
    return CompanyProfileListResponse(companies=companies, active_company=active)


async def create_company(
    db: AsyncSession,
    payload: CompanyProfilePayload,
) -> CompanyProfileItem:
    company_name = (payload.company_name or "").strip()[:255]
    if not company_name:
        raise AppServiceError(400, "Company Name is required.", "company_name")

    async with db.begin():
        existing_count = await db.scalar(text("SELECT COUNT(*)::INTEGER FROM company_profile"))
        make_active = bool(payload.is_active) or int(existing_count or 0) == 0
        if make_active:
            await db.execute(text("UPDATE company_profile SET is_active = FALSE"))

        row = (
            await db.execute(
                text(
                    """
                    INSERT INTO company_profile (
                        company_name, address, category, pf_no, esi_no, pan_no, lin_no, is_active
                    ) VALUES (
                        :company_name, :address, :category, :pf_no, :esi_no, :pan_no, :lin_no, :is_active
                    )
                    RETURNING
                        id, company_name, address, category, pf_no, esi_no, pan_no, lin_no,
                        is_active, created_at, updated_at
                    """
                ),
                {
                    "company_name": company_name,
                    "address": (payload.address or "").strip(),
                    "category": (payload.category or "").strip()[:100],
                    "pf_no": (payload.pf_no or "").strip()[:64],
                    "esi_no": (payload.esi_no or "").strip()[:64],
                    "pan_no": (payload.pan_no or "").strip().upper()[:32],
                    "lin_no": (payload.lin_no or "").strip()[:64],
                    "is_active": make_active,
                },
            )
        ).mappings().first()
    return CompanyProfileItem.model_validate(row)


async def update_company(
    db: AsyncSession,
    company_id: int,
    payload: CompanyProfilePayload,
) -> CompanyProfileItem:
    company_name = (payload.company_name or "").strip()[:255]
    if not company_name:
        raise AppServiceError(400, "Company Name is required.", "company_name")

    async with db.begin():
        exists = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM company_profile WHERE id = :id)"),
            {"id": company_id},
        )
        if not exists:
            raise AppServiceError(404, f"Company profile {company_id} not found.")

        if payload.is_active:
            await db.execute(
                text("UPDATE company_profile SET is_active = FALSE WHERE id <> :id"),
                {"id": company_id},
            )

        row = (
            await db.execute(
                text(
                    """
                    UPDATE company_profile
                    SET
                        company_name = :company_name,
                        address      = :address,
                        category     = :category,
                        pf_no        = :pf_no,
                        esi_no       = :esi_no,
                        pan_no       = :pan_no,
                        lin_no       = :lin_no,
                        is_active    = CASE WHEN :set_active THEN TRUE ELSE is_active END,
                        updated_at   = CURRENT_TIMESTAMP
                    WHERE id = :id
                    RETURNING
                        id, company_name, address, category, pf_no, esi_no, pan_no, lin_no,
                        is_active, created_at, updated_at
                    """
                ),
                {
                    "id": company_id,
                    "company_name": company_name,
                    "address": (payload.address or "").strip(),
                    "category": (payload.category or "").strip()[:100],
                    "pf_no": (payload.pf_no or "").strip()[:64],
                    "esi_no": (payload.esi_no or "").strip()[:64],
                    "pan_no": (payload.pan_no or "").strip().upper()[:32],
                    "lin_no": (payload.lin_no or "").strip()[:64],
                    "set_active": bool(payload.is_active),
                },
            )
        ).mappings().first()
    return CompanyProfileItem.model_validate(row)


async def activate_company(
    db: AsyncSession,
    company_id: int,
) -> CompanyProfileItem:
    async with db.begin():
        exists = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM company_profile WHERE id = :id)"),
            {"id": company_id},
        )
        if not exists:
            raise AppServiceError(404, f"Company profile {company_id} not found.")

        await db.execute(text("UPDATE company_profile SET is_active = FALSE"))
        row = (
            await db.execute(
                text(
                    """
                    UPDATE company_profile
                    SET is_active = TRUE, updated_at = CURRENT_TIMESTAMP
                    WHERE id = :id
                    RETURNING
                        id, company_name, address, category, pf_no, esi_no, pan_no, lin_no,
                        is_active, created_at, updated_at
                    """
                ),
                {"id": company_id},
            )
        ).mappings().first()
    return CompanyProfileItem.model_validate(row)


async def get_salary_slips(
    db: AsyncSession,
    month_year: str | None = None,
    uniqid: str | None = None,
    ldgno: int | None = None,
    company_id: int | None = None,
) -> SalarySlipListResponse:
    """Fetch Form V salary slip payloads with active/selected company header and Decimal rounding."""
    if company_id is not None:
        comp_row = (
            await db.execute(
                text(
                    """
                    SELECT
                        id, company_name, COALESCE(address, '') AS address,
                        COALESCE(category, '') AS category, COALESCE(pf_no, '') AS pf_no,
                        COALESCE(esi_no, '') AS esi_no, COALESCE(pan_no, '') AS pan_no,
                        COALESCE(lin_no, '') AS lin_no, COALESCE(is_active, FALSE) AS is_active,
                        created_at, updated_at
                    FROM company_profile
                    WHERE id = :company_id
                    """
                ),
                {"company_id": company_id},
            )
        ).mappings().first()
        if comp_row is None:
            raise AppServiceError(404, f"Company profile {company_id} not found.")
        company = CompanyProfileItem.model_validate(comp_row)
    else:
        comp_list = await list_companies(db)
        company = comp_list.active_company

    months_rows = (
        await db.execute(
            text(
                """
                SELECT DISTINCT TRIM(emth) AS emth, MAX(emthyr) AS sort_dt
                FROM empsalarytrn
                WHERE COALESCE(TRIM(emth), '') <> ''
                GROUP BY TRIM(emth)
                ORDER BY sort_dt DESC NULLS LAST, emth DESC
                """
            )
        )
    ).mappings().all()
    available_months = [str(r["emth"]) for r in months_rows]

    month_filter = (month_year or "").strip()
    uniqid_filter = (uniqid or "").strip()

    where_clauses = ["1=1"]
    params: dict[str, Any] = {}
    if month_filter:
        where_clauses.append(
            "(LOWER(TRIM(COALESCE(t.emth, ''))) = LOWER(:month_filter) OR TO_CHAR(t.emthyr, 'YYYY-MM') = :month_filter)"
        )
        params["month_filter"] = month_filter
    if uniqid_filter:
        where_clauses.append("LOWER(TRIM(COALESCE(e.uniqid, ''))) = LOWER(:uniqid_filter)")
        params["uniqid_filter"] = uniqid_filter
    if ldgno is not None:
        where_clauses.append("e.ldgno = :ldgno")
        params["ldgno"] = int(ldgno)

    sql = text(
        f"""
        SELECT
            t.srno,
            e.ldgno::BIGINT AS ldgno,
            COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
            COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
            COALESCE(e.desig, '') AS desg,
            COALESCE(NULLIF(TRIM(t.category), ''), e.category, '') AS category,
            COALESCE(e.pfno, '') AS pfno,
            COALESCE(NULLIF(TRIM(e.uanno), ''), e.uan, '') AS uanno,
            COALESCE(e.esino, '') AS esino,
            COALESCE(t.emth, '') AS month_year,
            t.emthyr,
            t.payment_date,
            COALESCE(NULLIF(t.act_basic, 0), e.salaryamt, 0.0)::DOUBLE PRECISION AS act_wage,
            COALESCE(t.min_wage, 0.0)::DOUBLE PRECISION AS min_wage,
            COALESCE(NULLIF(t.estdwrkdays, 0), 26.0)::DOUBLE PRECISION AS working_days,
            COALESCE(t.eworkdays, 0.0)::DOUBLE PRECISION AS pres_days,
            COALESCE(t.esalaryamt, 0.0)::DOUBLE PRECISION AS basic_da,
            COALESCE(t.hra, 0.0)::DOUBLE PRECISION AS hra,
            COALESCE(t.medi, 0.0)::DOUBLE PRECISION AS medi,
            COALESCE(t.convy, 0.0)::DOUBLE PRECISION AS convy,
            COALESCE(t.education_all, 0.0)::DOUBLE PRECISION AS education,
            COALESCE(t.ince_all, 0.0)::DOUBLE PRECISION AS ince_all,
            COALESCE(t.wasing, 0.0)::DOUBLE PRECISION AS wasing,
            COALESCE(t.eotamt, 0.0)::DOUBLE PRECISION AS ot,
            COALESCE(t.epf, 0.0)::DOUBLE PRECISION AS pf,
            COALESCE(t.eesi, 0.0)::DOUBLE PRECISION AS esic,
            COALESCE(t.wf, 0.0)::DOUBLE PRECISION AS wf,
            COALESCE(t.eptax, 0.0)::DOUBLE PRECISION AS pt,
            COALESCE(t.etds, 0.0)::DOUBLE PRECISION AS it,
            COALESCE(t.eadvance, 0.0)::DOUBLE PRECISION AS advan,
            COALESCE(t.eloaninst, 0.0)::DOUBLE PRECISION AS loan,
            COALESCE(t.fine, 0.0)::DOUBLE PRECISION AS fine,
            COALESCE(t.damage, 0.0)::DOUBLE PRECISION AS damage,
            COALESCE(t.other_deduc, 0.0)::DOUBLE PRECISION AS other_deduc,
            COALESCE(t.totalpay, 0.0)::DOUBLE PRECISION AS gross,
            COALESCE(t.total_deduc, 0.0)::DOUBLE PRECISION AS total_deduc,
            COALESCE(t.netsalary, 0.0)::DOUBLE PRECISION AS net_salary
        FROM empsalarytrn t
        JOIN empmaster e ON e.ldgno = t.eldg
        LEFT JOIN ledger l ON l.ldgno = e.ldgno
        WHERE {' AND '.join(where_clauses)}
        ORDER BY t.emthyr DESC NULLS LAST, e.ldgno ASC, t.srno ASC
        """
    )
    rows = (await db.execute(sql, params)).mappings().all()

    slips: list[SalarySlipItem] = []
    for idx, r in enumerate(rows, start=1):
        working_days = round2(Decimal(str(r["working_days"] or 0)))
        pres_days = round2(Decimal(str(r["pres_days"] or 0)))
        abs_days = round2(max(Decimal("0.00"), working_days - pres_days))

        pf = round2(Decimal(str(r["pf"] or 0)))
        esic = round2(Decimal(str(r["esic"] or 0)))
        wf = round2(Decimal(str(r["wf"] or 0)))
        pt = round2(Decimal(str(r["pt"] or 0)))
        it = round2(Decimal(str(r["it"] or 0)))
        advan = round2(Decimal(str(r["advan"] or 0)))
        loan = round2(Decimal(str(r["loan"] or 0)))
        fine = round2(Decimal(str(r["fine"] or 0)))
        damage = round2(Decimal(str(r["damage"] or 0)))
        other_deduc = round2(Decimal(str(r["other_deduc"] or 0)))

        raw_total_deduc = round2(Decimal(str(r["total_deduc"] or 0)))
        computed_deduc = round2(pf + esic + wf + pt + it + advan + loan + fine + damage + other_deduc)
        total_deduction = raw_total_deduc if raw_total_deduc > 0 else computed_deduc

        slips.append(
            SalarySlipItem(
                sr_no=idx,
                ldgno=int(r["ldgno"]),
                uniqid=str(r["uniqid"] or ""),
                empname=str(r["empname"] or ""),
                desg=str(r["desg"] or ""),
                category=str(r["category"] or ""),
                pfno=str(r["pfno"] or ""),
                uanno=str(r["uanno"] or ""),
                esino=str(r["esino"] or ""),
                month_year=str(r["month_year"] or ""),
                emthyr=r["emthyr"],
                payment_date=r["payment_date"],
                act_wage=round2(Decimal(str(r["act_wage"] or 0))),
                min_wage=round2(Decimal(str(r["min_wage"] or 0))),
                working_days=working_days,
                pres_days=pres_days,
                abs_days=abs_days,
                basic_da=round2(Decimal(str(r["basic_da"] or 0))),
                hra=round2(Decimal(str(r["hra"] or 0))),
                medi=round2(Decimal(str(r["medi"] or 0))),
                convy=round2(Decimal(str(r["convy"] or 0))),
                education=round2(Decimal(str(r["education"] or 0))),
                ince_all=round2(Decimal(str(r["ince_all"] or 0))),
                wasing=round2(Decimal(str(r["wasing"] or 0))),
                ot=round2(Decimal(str(r["ot"] or 0))),
                pf=pf,
                esic=esic,
                wf=wf,
                pt=pt,
                it=it,
                advan=advan,
                loan=loan,
                fine=fine,
                damage=damage,
                other_deduc=other_deduc,
                gross=round2(Decimal(str(r["gross"] or 0))),
                total_deduction=total_deduction,
                net_salary=round2(Decimal(str(r["net_salary"] or 0))),
            )
        )

    return SalarySlipListResponse(
        company=company,
        available_months=available_months,
        slips=slips,
    )


async def get_statutory_report(
    db: AsyncSession,
    month_year: str | None = None,
    company_id: int | None = None,
) -> StatutoryReportResponse:
    """Compute PF, ESIC, and P.T. statutory statements using Decimal (ROUND_HALF_UP)."""
    if company_id is not None:
        comp_row = (
            await db.execute(
                text(
                    """
                    SELECT
                        id, company_name, COALESCE(address, '') AS address,
                        COALESCE(category, '') AS category, COALESCE(pf_no, '') AS pf_no,
                        COALESCE(esi_no, '') AS esi_no, COALESCE(pan_no, '') AS pan_no,
                        COALESCE(lin_no, '') AS lin_no, COALESCE(is_active, FALSE) AS is_active,
                        created_at, updated_at
                    FROM company_profile
                    WHERE id = :company_id
                    """
                ),
                {"company_id": company_id},
            )
        ).mappings().first()
        if comp_row is None:
            raise AppServiceError(404, f"Company profile {company_id} not found.")
        company = CompanyProfileItem.model_validate(comp_row)
    else:
        comp_list = await list_companies(db)
        company = comp_list.active_company

    months_rows = (
        await db.execute(
            text(
                """
                SELECT DISTINCT TRIM(emth) AS emth, MAX(emthyr) AS sort_dt
                FROM empsalarytrn
                WHERE COALESCE(TRIM(emth), '') <> ''
                GROUP BY TRIM(emth)
                ORDER BY sort_dt DESC NULLS LAST, emth DESC
                """
            )
        )
    ).mappings().all()
    available_months = [str(r["emth"]) for r in months_rows]

    target_month = (month_year or "").strip()
    if not target_month and available_months:
        target_month = available_months[0]

    rows: list[Any] = []
    if target_month:
        sql = text(
            """
            SELECT
                t.srno,
                e.ldgno::BIGINT AS ldgno,
                COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                COALESCE(NULLIF(TRIM(e.empname), ''), NULLIF(TRIM(e.salaryname), ''), l.ldgname, '') AS empname,
                COALESCE(e.salaryname, '') AS salaryname,
                COALESCE(e.pfno, '') AS pfno,
                COALESCE(NULLIF(TRIM(e.uanno), ''), e.uan, '') AS uanno,
                COALESCE(e.esino, '') AS esino,
                COALESCE(t.eworkdays, 0.0)::DOUBLE PRECISION AS p_day,
                COALESCE(t.pf_wages, 0.0)::DOUBLE PRECISION AS pf_wages,
                COALESCE(t.esi_wages, 0.0)::DOUBLE PRECISION AS esi_wages,
                COALESCE(t.epf, 0.0)::DOUBLE PRECISION AS pf,
                COALESCE(t.eesi, 0.0)::DOUBLE PRECISION AS esic,
                COALESCE(t.eptax, 0.0)::DOUBLE PRECISION AS pt,
                COALESCE(t.totalpay, 0.0)::DOUBLE PRECISION AS gross
            FROM empsalarytrn t
            JOIN empmaster e ON e.ldgno = t.eldg
            LEFT JOIN ledger l ON l.ldgno = e.ldgno
            WHERE LOWER(TRIM(COALESCE(t.emth, ''))) = LOWER(:target_month)
               OR TO_CHAR(t.emthyr, 'YYYY-MM') = :target_month
            ORDER BY e.ldgno ASC, t.srno ASC
            """
        )
        rows = (await db.execute(sql, {"target_month": target_month})).mappings().all()

    pf_rows: list[PfStatementRow] = []
    esic_rows: list[EsicStatementRow] = []
    pt_rows: list[PtStatementRow] = []

    total_pf_wages = Decimal("0.00")
    total_pf_12 = Decimal("0.00")
    total_367 = Decimal("0.00")
    total_833 = Decimal("0.00")
    employees_without_pf = 0
    salary_without_pf = Decimal("0.00")

    total_esi_wages = Decimal("0.00")
    employee_075 = Decimal("0.00")

    total_gross = Decimal("0.00")
    total_pt = Decimal("0.00")
    slab_counts: dict[int, int] = {0: 0, 20: 0, 80: 0, 150: 0, 200: 0}
    slab_amounts: dict[int, Decimal] = {
        0: Decimal("0.00"),
        20: Decimal("0.00"),
        80: Decimal("0.00"),
        150: Decimal("0.00"),
        200: Decimal("0.00"),
    }

    for idx, r in enumerate(rows, start=1):
        gross = round2(Decimal(str(r["gross"] or 0)))
        pf_amt = round2(Decimal(str(r["pf"] or 0)))
        pf_wages = round2(Decimal(str(r["pf_wages"] or 0)))
        esi_amt = round2(Decimal(str(r["esic"] or 0)))
        esi_wages = round2(Decimal(str(r["esi_wages"] or 0)))
        p_day = round2(Decimal(str(r["p_day"] or 0)))
        pt_amt = round2(Decimal(str(r["pt"] or 0)))

        empname = str(r["empname"] or "")
        salaryname = str(r["salaryname"] or "")

        if pf_amt > 0:
            if pf_wages <= 0:
                pf_wages = round2(pf_amt / Decimal("0.12"))
            pf_367 = round2(pf_wages * Decimal("0.0367"))
            pension_833 = round2(pf_wages * Decimal("0.0833"))
            pf_rows.append(
                PfStatementRow(
                    sr=len(pf_rows) + 1,
                    ldgno=int(r["ldgno"]),
                    uniqid=str(r["uniqid"] or ""),
                    uanno=str(r["uanno"] or ""),
                    pfno=str(r["pfno"] or ""),
                    empname=empname,
                    salaryname=salaryname,
                    pf_wages=pf_wages,
                    pf_total=pf_amt,
                    pf_367=pf_367,
                    pension_833=pension_833,
                )
            )
            total_pf_wages = round2(total_pf_wages + pf_wages)
            total_pf_12 = round2(total_pf_12 + pf_amt)
            total_367 = round2(total_367 + pf_367)
            total_833 = round2(total_833 + pension_833)
        else:
            employees_without_pf += 1
            salary_without_pf = round2(salary_without_pf + gross)

        if esi_amt > 0:
            esic_rows.append(
                EsicStatementRow(
                    sr=len(esic_rows) + 1,
                    ldgno=int(r["ldgno"]),
                    uniqid=str(r["uniqid"] or ""),
                    esino=str(r["esino"] or ""),
                    empname=empname,
                    salaryname=salaryname,
                    p_day=p_day,
                    esi_wages=esi_wages,
                    employee_share_075=esi_amt,
                )
            )
            total_esi_wages = round2(total_esi_wages + esi_wages)
            employee_075 = round2(employee_075 + esi_amt)

        remarks = "PT Deducted" if pt_amt > 0 else "Exempt / Nil"
        pt_rows.append(
            PtStatementRow(
                sr=idx,
                ldgno=int(r["ldgno"]),
                uniqid=str(r["uniqid"] or ""),
                empname=empname,
                salaryname=salaryname,
                gross=gross,
                pt=pt_amt,
                remarks=remarks,
            )
        )
        total_gross = round2(total_gross + gross)
        total_pt = round2(total_pt + pt_amt)
        pt_int = int(pt_amt.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if pt_int in slab_counts:
            slab_counts[pt_int] += 1
            slab_amounts[pt_int] = round2(slab_amounts[pt_int] + pt_amt)

    ac_2_admin_050 = round2(total_pf_wages * Decimal("0.0050")) if total_pf_wages > 0 else Decimal("0.00")
    ac_21_edli_050 = round2(total_pf_wages * Decimal("0.0050")) if total_pf_wages > 0 else Decimal("0.00")
    total_challan = round2(
        total_pf_12 + total_367 + total_833 + ac_2_admin_050 + ac_21_edli_050
    )

    pf_summary = PfStatementSummary(
        total_pf_wages=total_pf_wages,
        total_pf_12=total_pf_12,
        total_367=total_367,
        total_833=total_833,
        employees_with_pf=len(pf_rows),
        employees_without_pf=employees_without_pf,
        salary_without_pf=salary_without_pf,
        ac_1_emp_12=total_pf_12,
        ac_1_er_367=total_367,
        ac_10_pension_833=total_833,
        ac_2_admin_050=ac_2_admin_050,
        ac_21_edli_050=ac_21_edli_050,
        total_challan=total_challan,
    )

    employer_325 = round2(total_esi_wages * Decimal("0.0325"))
    esic_summary = EsicStatementSummary(
        total_esi_wages=total_esi_wages,
        employee_075=employee_075,
        employer_325=employer_325,
        total_esic=round2(employee_075 + employer_325),
        employees_covered=len(esic_rows),
    )

    pt_summary = PtStatementSummary(
        total_employees=len(pt_rows),
        total_gross=total_gross,
        total_pt=total_pt,
        slabs=[
            PtSlabBreakdownItem(
                slab=Decimal(str(slab)),
                count=slab_counts[slab],
                amount=slab_amounts[slab],
            )
            for slab in (0, 20, 80, 150, 200)
        ],
    )

    return StatutoryReportResponse(
        company=company,
        month_year=target_month,
        available_months=available_months,
        pf_rows=pf_rows,
        pf_summary=pf_summary,
        esic_rows=esic_rows,
        esic_summary=esic_summary,
        pt_rows=pt_rows,
        pt_summary=pt_summary,
    )


def _parse_month_label_to_date(month_year: str) -> date:
    cleaned = (month_year or "").strip()
    m = re.search(r"([A-Za-z]+)\s*[-/ ]+\s*(\d{4})", cleaned)
    if m:
        mon = MONTH_MAP.get(m.group(1).strip().lower())
        yr = int(m.group(2))
        if mon:
            return date(yr, mon, 1)
    m2 = re.match(r"^(\d{4})-(\d{2})$", cleaned)
    if m2:
        return date(int(m2.group(1)), int(m2.group(2)), 1)
    today = date.today()
    return date(today.year, today.month, 1)


async def preview_salary_sheet(
    db: AsyncSession,
    file_name: str | None,
    data: bytes,
    month_year: str,
    payment_date: date | None = None,
    working_days: Decimal = Decimal("27.00"),
    company_id: int | None = None,
) -> SalarySheetPreviewResponse:
    """Read-only parse and preview of a raw .xlsx/.xls/.csv salary sheet (zero DB writes)."""
    if not data:
        raise AppServiceError(400, "Uploaded salary sheet file is empty.", "file")

    ext = Path(file_name or "").suffix.lower()
    if ext not in (".xlsx", ".xls", ".csv"):
        raise AppServiceError(415, "Unsupported file format. Please upload .xlsx, .xls, or .csv.", "file")

    if company_id is not None:
        comp_row = (
            await db.execute(
                text(
                    """
                    SELECT
                        id, company_name, COALESCE(address, '') AS address,
                        COALESCE(category, '') AS category, COALESCE(pf_no, '') AS pf_no,
                        COALESCE(esi_no, '') AS esi_no, COALESCE(pan_no, '') AS pan_no,
                        COALESCE(lin_no, '') AS lin_no, COALESCE(is_active, FALSE) AS is_active,
                        created_at, updated_at
                    FROM company_profile
                    WHERE id = :company_id
                    """
                ),
                {"company_id": company_id},
            )
        ).mappings().first()
        if comp_row is None:
            raise AppServiceError(404, f"Company profile {company_id} not found.")
        company = CompanyProfileItem.model_validate(comp_row)
    else:
        comp_list = await list_companies(db)
        company = comp_list.active_company

    try:
        parsed = parse_raw_salary_sheet(file_name or "salary.xlsx", data)
    except Exception as exc:
        raise AppServiceError(422, f"Failed to parse raw salary sheet: {exc}", "file") from exc

    if not parsed.rows:
        raise AppServiceError(422, "No employee rows found in the uploaded salary sheet.", "file")

    work_days_cap = round2(working_days)
    if work_days_cap <= 0:
        work_days_cap = Decimal("27.00")

    emp_rows = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno,
                    COALESCE(e.uniqid, '') AS uniqid,
                    COALESCE(NULLIF(BTRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.salaryname, '') AS salaryname,
                    COALESCE(e.category, '') AS category,
                    COALESCE(e.pfno, '') AS pfno,
                    COALESCE(e.esino, '') AS esino,
                    COALESCE(NULLIF(BTRIM(e.uanno), ''), e.uan, '') AS uanno,
                    COALESCE(e.salaryamt, 0.0)::DOUBLE PRECISION AS salaryamt,
                    COALESCE(e.wagelimitforpf, 0.0)::DOUBLE PRECISION AS wagelimitforpf,
                    COALESCE(e.hra, 0.0)::DOUBLE PRECISION AS std_hra
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                """
            )
        )
    ).mappings().all()

    by_salaryname: dict[str, list[dict[str, Any]]] = {}
    by_name: dict[str, list[dict[str, Any]]] = {}
    by_uniqid: dict[str, dict[str, Any]] = {}
    by_ldgno: dict[str, dict[str, Any]] = {}

    for r in emp_rows:
        item = dict(r)
        sn = _norm_emp_name(item["salaryname"])
        nm = _norm_emp_name(item["empname"])
        uid = (item["uniqid"] or "").strip().upper()
        if sn:
            by_salaryname.setdefault(sn, []).append(item)
        if nm:
            by_name.setdefault(nm, []).append(item)
        if uid:
            by_uniqid[uid] = item
        by_ldgno[str(item["ldgno"])] = item

    preview_rows: list[SalarySheetPreviewRow] = []
    matched_count = 0
    unmatched_count = 0
    cat_acc: dict[str, dict[str, Any]] = {}
    pt_slab_counts: dict[int, int] = {0: 0, 20: 0, 80: 0, 150: 0, 200: 0}
    pt_slab_amounts: dict[int, Decimal] = {
        0: Decimal("0.00"),
        20: Decimal("0.00"),
        80: Decimal("0.00"),
        150: Decimal("0.00"),
        200: Decimal("0.00"),
    }

    for idx, raw in enumerate(parsed.rows, start=1):
        name_key = _norm_emp_name(raw.employee_name)
        code_key = raw.sheet_code.strip().upper()
        matched: dict[str, Any] | None = None
        method = "unmatched"

        if name_key and len(by_salaryname.get(name_key, [])) == 1:
            matched = by_salaryname[name_key][0]
            method = "salaryname"
        elif name_key and len(by_name.get(name_key, [])) == 1:
            matched = by_name[name_key][0]
            method = "empname"
        elif code_key and code_key in by_uniqid:
            matched = by_uniqid[code_key]
            method = "uniqid"
        elif raw.sheet_code.strip() in by_ldgno:
            matched = by_ldgno[raw.sheet_code.strip()]
            method = "ldgno"

        if matched is not None:
            matched_count += 1
            match_status = "matched"
            include = (round2(row.gross) > 0) or (round2(row.p_day) > 0)
            pfno = (matched["pfno"] or "").strip()
            esino = (matched["esino"] or "").strip()
            uanno = (matched["uanno"] or "").strip()
            cat = (matched["category"] or "").strip().upper() or raw.default_category
            if cat not in ("GENERAL", "O.STAFF"):
                cat = raw.default_category
            emp_salaryamt = round2(Decimal(str(matched["salaryamt"] or 0)))
            wage_limit_pf = round2(Decimal(str(matched["wagelimitforpf"] or 0)))
        else:
            unmatched_count += 1
            match_status = "unmatched"
            include = False
            pfno = ""
            esino = ""
            uanno = ""
            cat = raw.default_category
            emp_salaryamt = Decimal("0.00")
            wage_limit_pf = Decimal("0.00")

        p_day = round2(min(raw.raw_days, work_days_cap)) if raw.raw_days > 0 else Decimal("0.00")
        gross = round2(raw.rounded_pay)
        ot_amt = round2(raw.ot_amount)

        if raw.source_sheet == "Sheet1":
            if emp_salaryamt > 0 and emp_salaryamt <= gross:
                basic_da = emp_salaryamt
            else:
                basic_da = gross
            hra = round2(max(Decimal("0.00"), gross - basic_da - ot_amt))
        else:
            basic_da = round2(min(gross, raw.salary_for_days)) if raw.salary_for_days > 0 else gross
            hra = round2(max(Decimal("0.00"), gross - basic_da - ot_amt))

        total_allow = round2(max(Decimal("0.00"), gross - basic_da))

        # PF: 12% of PF_Wages when pfno present (or sheet PF if > 0)
        if raw.pf > 0:
            pf_amt = round2(raw.pf)
            pf_wages = round2(pf_amt / Decimal("0.12"))
        elif _is_pf_set(pfno):
            cap = wage_limit_pf if wage_limit_pf > 0 else Decimal("15000.00")
            pf_wages = round2(min(basic_da, cap))
            pf_amt = round2(pf_wages * Decimal("0.12"))
        else:
            pf_wages = Decimal("0.00")
            pf_amt = Decimal("0.00")

        # ESIC: ceil(0.75% * ESI_Wages) when esino present (or sheet ESIC if > 0)
        if raw.esi > 0:
            esic_amt = round2(raw.esi)
            esi_wages = gross
        elif esino:
            esi_wages = gross
            esic_amt = round2(
                (esi_wages * Decimal("0.0075")).to_integral_value(rounding=ROUND_CEILING)
            )
        else:
            esi_wages = Decimal("0.00")
            esic_amt = Decimal("0.00")

        pt_amt = round2(raw.pt) if raw.pt > 0 else (Decimal("200.00") if gross > 0 else Decimal("0.00"))
        advan_amt = round2(raw.advance)
        loan_amt = round2(raw.loan)
        it_amt = round2(raw.tds)
        total_deduc = round2(pf_amt + esic_amt + pt_amt + it_amt + advan_amt + loan_amt)
        net_pay = round2(gross - total_deduc)

        preview_rows.append(
            SalarySheetPreviewRow(
                sr_no=idx,
                source_sheet=raw.source_sheet,
                sheet_code=raw.sheet_code,
                employee_name=raw.employee_name,
                category=cat,
                salary_type="FIXED" if raw.source_sheet == "Sheet1" else "DAILY WAGES",
                daily_rate=round2(raw.daily_rate),
                matched_ldgno=matched["ldgno"] if matched else None,
                matched_uniqid=matched["uniqid"] if matched else "",
                matched_empname=matched["empname"] if matched else "",
                match_method=method,
                match_status=match_status,
                include=include,
                pfno=pfno,
                esino=esino,
                uanno=uanno,
                min_wage=Decimal("0.00"),
                act_basic=basic_da,
                pf_wages=pf_wages,
                esi_wages=esi_wages,
                p_day=p_day,
                ot_hr=round2(raw.ot_hr),
                basic_da=basic_da,
                hra=hra,
                inc_amt=round2(raw.inc_amt),
                ot_amt=ot_amt,
                total_allow=total_allow,
                gross=gross,
                pf=pf_amt,
                esic=esic_amt,
                it=it_amt,
                advance=advan_amt,
                loan=loan_amt,
                pt=pt_amt,
                total_deduc=total_deduc,
                net_pay=net_pay,
            )
        )

        bucket = cat_acc.setdefault(
            cat,
            {
                "count": 0,
                "p_day": Decimal("0.00"),
                "basic_da": Decimal("0.00"),
                "gross": Decimal("0.00"),
                "pf": Decimal("0.00"),
                "esic": Decimal("0.00"),
                "pt": Decimal("0.00"),
                "total_deduc": Decimal("0.00"),
                "net_pay": Decimal("0.00"),
            },
        )
        bucket["count"] += 1
        bucket["p_day"] = round2(bucket["p_day"] + p_day)
        bucket["basic_da"] = round2(bucket["basic_da"] + basic_da)
        bucket["gross"] = round2(bucket["gross"] + gross)
        bucket["pf"] = round2(bucket["pf"] + pf_amt)
        bucket["esic"] = round2(bucket["esic"] + esic_amt)
        bucket["pt"] = round2(bucket["pt"] + pt_amt)
        bucket["total_deduc"] = round2(bucket["total_deduc"] + total_deduc)
        bucket["net_pay"] = round2(bucket["net_pay"] + net_pay)

        pt_int = int(pt_amt.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if pt_int in pt_slab_counts:
            pt_slab_counts[pt_int] += 1
            pt_slab_amounts[pt_int] = round2(pt_slab_amounts[pt_int] + pt_amt)

    category_subtotals = [
        SalarySheetCategorySubtotal(category=c, **vals) for c, vals in cat_acc.items()
    ]
    net_totals = SalarySheetCategorySubtotal(
        category="NET TOTAL",
        count=len(preview_rows),
        p_day=round2(sum((r.p_day for r in preview_rows), Decimal("0.00"))),
        basic_da=round2(sum((r.basic_da for r in preview_rows), Decimal("0.00"))),
        gross=round2(sum((r.gross for r in preview_rows), Decimal("0.00"))),
        pf=round2(sum((r.pf for r in preview_rows), Decimal("0.00"))),
        esic=round2(sum((r.esic for r in preview_rows), Decimal("0.00"))),
        pt=round2(sum((r.pt for r in preview_rows), Decimal("0.00"))),
        total_deduc=round2(sum((r.total_deduc for r in preview_rows), Decimal("0.00"))),
        net_pay=round2(sum((r.net_pay for r in preview_rows), Decimal("0.00"))),
    )

    emthyr = _parse_month_label_to_date(month_year)

    return SalarySheetPreviewResponse(
        company=company,
        file_name=Path(file_name or "salary.xlsx").name,
        month_year=month_year.strip(),
        emthyr=emthyr,
        payment_date=payment_date,
        working_days=work_days_cap,
        total_rows=len(preview_rows),
        matched_count=matched_count,
        unmatched_count=unmatched_count,
        category_subtotals=category_subtotals,
        net_totals=net_totals,
        pt_slabs=[
            PtSlabBreakdownItem(
                slab=Decimal(str(slab)),
                count=pt_slab_counts[slab],
                amount=pt_slab_amounts[slab],
            )
            for slab in (0, 20, 80, 150, 200)
        ],
        warnings=parsed.warnings,
        rows=preview_rows,
    )


async def commit_salary_sheet(
    db: AsyncSession,
    payload: SalarySheetCommitRequest,
) -> SalarySheetCommitResponse:
    """Atomically commit accepted Preview Grid rows into empsalarytrn inside a single transaction."""
    if not payload.month_year.strip():
        raise AppServiceError(400, "Month / Year is required to commit salary records.", "month_year")

    std_workdays = round2(payload.working_days)
    if std_workdays <= 0:
        std_workdays = Decimal("27.00")

    inserted_count = 0
    updated_count = 0
    skipped_count = 0
    imported_ldgno_list: list[int] = []

    async with db.begin():
        if payload.replace_existing:
            cleaned_label = payload.month_label.strip()
            await db.execute(
                text(
                    """
                    DELETE FROM empsalarytrn
                    WHERE emthyr = :emthyr
                       OR (:cleaned <> '' AND UPPER(REPLACE(TRIM(emth), ' ', '')) = UPPER(REPLACE(TRIM(:cleaned), ' ', '')))
                    """
                ),
                {"emthyr": payload.emthyr, "cleaned": cleaned_label},
            )

        emp_rows = (
            await db.execute(
                text(
                    "SELECT ldgno, COALESCE(paymode, 'CASH') AS paymode, COALESCE(salarytype, 'FIXED') AS salarytype FROM empmaster"
                )
            )
        ).mappings().all()
        emp_paymodes = {int(r["ldgno"]): str(r["paymode"] or "CASH") for r in emp_rows}
        emp_salarytypes = {int(r["ldgno"]): str(r["salarytype"] or "FIXED") for r in emp_rows}

        for row in payload.rows:
            if not row.include or not row.matched_ldgno or (round2(row.p_day) <= 0 and round2(row.gross) <= 0):
                skipped_count += 1
                continue

            ldgno = int(row.matched_ldgno)
            if ldgno not in emp_paymodes:
                raise AppServiceError(
                    400,
                    f"Matched employee ID {ldgno} for {row.employee_name} does not exist.",
                    "rows",
                )

            gross = round2(row.gross)
            total_deduc = round2(
                row.pf + row.esic + row.pt + row.it + row.advance + row.loan + row.wf + row.fine + row.damage + row.other_deduc
            )
            net_pay = round2(gross - total_deduc)
            erate = round2(row.act_basic / std_workdays)
            paymode = emp_paymodes[ldgno]
            master_stype = emp_salarytypes.get(ldgno) or getattr(row, "salary_type", "FIXED") or "FIXED"

            params = {
                "eldg": ldgno,
                "emth": payload.month_year.strip()[:20],
                "emthyr": payload.emthyr,
                "erate": float(erate),
                "eworkdays": float(round2(row.p_day)),
                "estdwrkdays": float(std_workdays),
                "esalaryamt": float(round2(row.basic_da)),
                "eothrs": float(round2(row.ot_hr)),
                "eotdays": 0.0,
                "eotamt": float(round2(row.ot_amt)),
                "totalpay": float(gross),
                "eptax": float(round2(row.pt)),
                "eesi": float(round2(row.esic)),
                "epf": float(round2(row.pf)),
                "pf": float(round2(row.pf)),
                "fpf": 0.0,
                "eadvance": float(round2(row.advance)),
                "eincinst": float(round2(row.inc_amt)),
                "eloaninst": float(round2(row.loan)),
                "epaytype": paymode,
                "netsalary": float(net_pay),
                "salarytopay": float(net_pay),
                "etds": float(round2(row.it)),
                "payment_date": payload.payment_date,
                "category": (row.category or "GENERAL")[:80],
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
                "total_deduc": float(total_deduc),
                "import_source": (payload.file_name or "salary_sheet")[:120],
                "salarytype": _normalize_salary_type(master_stype),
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
                            emth = :emth, erate = :erate, eworkdays = :eworkdays,
                            estdwrkdays = :estdwrkdays, esalaryamt = :esalaryamt, eothrs = :eothrs,
                            eotdays = :eotdays, eotamt = :eotamt, totalpay = :totalpay,
                            eptax = :eptax, eesi = :eesi, epf = :epf, pf = :pf, fpf = :fpf,
                            eadvance = :eadvance, eincinst = :eincinst, eloaninst = :eloaninst,
                            epaytype = :epaytype, netsalary = :netsalary, salarytopay = :salarytopay,
                            etds = :etds, payment_date = :payment_date, category = :category,
                            min_wage = :min_wage, act_basic = :act_basic, pf_wages = :pf_wages,
                            esi_wages = :esi_wages, hra = :hra, medi = :medi, convy = :convy,
                            education_all = :education_all, ince_all = :ince_all, wasing = :wasing,
                            total_allow = :total_allow, wf = :wf, fine = :fine, damage = :damage,
                            other_deduc = :other_deduc, total_deduc = :total_deduc,
                            import_source = :import_source, salarytype = :salarytype, imported_at = NOW()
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
                            wf, fine, damage, other_deduc, total_deduc, import_source, salarytype, imported_at
                        ) VALUES (
                            :eldg, :emth, :emthyr, :erate, :eworkdays, :estdwrkdays,
                            :esalaryamt, :eothrs, :eotdays, :eotamt, :totalpay,
                            :eptax, :eesi, :epf, :pf, :fpf, :eadvance, :eincinst, :eloaninst,
                            :epaytype, :netsalary, :salarytopay, :etds,
                            :payment_date, :category, :min_wage, :act_basic, :pf_wages, :esi_wages,
                            :hra, :medi, :convy, :education_all, :ince_all, :wasing, :total_allow,
                            :wf, :fine, :damage, :other_deduc, :total_deduc, :import_source, :salarytype, NOW()
                        )
                        """
                    ),
                    params,
                )
                inserted_count += 1

            imported_ldgno_list.append(ldgno)

            if row.match_method == "manual":
                await db.execute(
                    text(
                        """
                        UPDATE empmaster
                        SET salaryname = CASE
                            WHEN COALESCE(TRIM(salaryname), '') = '' THEN :salaryname
                            ELSE salaryname
                        END
                        WHERE ldgno = :ldgno
                        """
                    ),
                    {"ldgno": ldgno, "salaryname": row.employee_name.strip()[:255]},
                )

    return SalarySheetCommitResponse(
        month_year=payload.month_year.strip(),
        emthyr=payload.emthyr,
        inserted_count=inserted_count,
        updated_count=updated_count,
        skipped_count=skipped_count,
        imported_ldgno_list=imported_ldgno_list,
    )


# ---------------------------------------------------------------------------
# Item & Job Rate Master CRUD
# ---------------------------------------------------------------------------

async def list_items(db: AsyncSession, q: str | None = None) -> list[ItemMasterItem]:
    search = (q or "").strip().lower()
    like_pat = f"%{search}%"
    items = (
        await db.execute(
            text(
                """
                SELECT DISTINCT i.id, i.item_name, COALESCE(i.description, '') AS description,
                       COALESCE(i.is_active, TRUE) AS is_active, i.created_at
                FROM item_master i
                LEFT JOIN job_rate_master j ON j.item_id = i.id
                WHERE (
                    :search = ''
                    OR LOWER(i.item_name) LIKE :like_pat
                    OR LOWER(COALESCE(j.operation_name, '')) LIKE :like_pat
                    OR LOWER(COALESCE(j.short_name, '')) LIKE :like_pat
                )
                ORDER BY i.item_name ASC
                """
            ),
            {"search": search, "like_pat": like_pat},
        )
    ).mappings().all()
    rates = (
        await db.execute(
            text(
                """
                SELECT id, item_id, operation_name,
                       COALESCE(short_name, '') AS short_name,
                       COALESCE(rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece,
                       COALESCE(is_active, TRUE) AS is_active
                FROM job_rate_master
                ORDER BY item_id ASC, operation_name ASC
                """
            )
        )
    ).mappings().all()

    ops_by_item: dict[int, list[JobRateItem]] = {}
    for r in rates:
        jr = JobRateItem.model_validate(r)
        ops_by_item.setdefault(jr.item_id, []).append(jr)

    out: list[ItemMasterItem] = []
    for it in items:
        obj = ItemMasterItem.model_validate({**dict(it), "operations": ops_by_item.get(int(it["id"]), [])})
        out.append(obj)
    return out


async def create_item(db: AsyncSession, payload: ItemMasterPayload) -> ItemMasterItem:
    item_name = to_title_case_label(payload.item_name)[:150]
    if not item_name:
        raise AppServiceError(400, "Item Name is required.", "item_name")
    async with db.begin():
        dup = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM item_master WHERE LOWER(item_name) = LOWER(:n))"),
            {"n": item_name},
        )
        if dup:
            raise AppServiceError(409, f"Item '{item_name}' already exists.", "item_name")
        row = (
            await db.execute(
                text(
                    """
                    INSERT INTO item_master (item_name, description, is_active)
                    VALUES (:item_name, :description, :is_active)
                    RETURNING id, item_name, description, is_active, created_at
                    """
                ),
                {
                    "item_name": item_name,
                    "description": (payload.description or "").strip(),
                    "is_active": bool(payload.is_active),
                },
            )
        ).mappings().first()
    return ItemMasterItem.model_validate({**dict(row), "operations": []})


async def update_item(db: AsyncSession, item_id: int, payload: ItemMasterPayload) -> ItemMasterItem:
    item_name = to_title_case_label(payload.item_name)[:150]
    if not item_name:
        raise AppServiceError(400, "Item Name is required.", "item_name")
    async with db.begin():
        dup = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM item_master WHERE LOWER(item_name) = LOWER(:n) AND id <> :id)"),
            {"n": item_name, "id": item_id},
        )
        if dup:
            raise AppServiceError(409, f"Item '{item_name}' already exists.", "item_name")
        row = (
            await db.execute(
                text(
                    """
                    UPDATE item_master
                    SET item_name = :item_name, description = :description, is_active = :is_active
                    WHERE id = :id
                    RETURNING id, item_name, description, is_active, created_at
                    """
                ),
                {
                    "id": item_id,
                    "item_name": item_name,
                    "description": (payload.description or "").strip(),
                    "is_active": bool(payload.is_active),
                },
            )
        ).mappings().first()
        if row is None:
            raise AppServiceError(404, f"Item {item_id} not found.")
    all_items = await list_items(db)
    for it in all_items:
        if it.id == item_id:
            return it
    return ItemMasterItem.model_validate({**dict(row), "operations": []})


async def delete_item(db: AsyncSession, item_id: int) -> DeleteResponse:
    async with db.begin():
        deleted_id = await db.scalar(
            text("DELETE FROM item_master WHERE id = :id RETURNING id"),
            {"id": item_id},
        )
        if deleted_id is None:
            raise AppServiceError(404, f"Item {item_id} not found.")
    return DeleteResponse(deleted=True, ldgno=item_id)


async def list_job_rates(
    db: AsyncSession,
    item_id: int | None = None,
    q: str | None = None,
) -> list[JobRateItem]:
    search = (q or "").strip().lower()
    like_pat = f"%{search}%"
    rows = (
        await db.execute(
            text(
                """
                SELECT j.id, j.item_id, j.operation_name,
                       COALESCE(j.short_name, '') AS short_name,
                       COALESCE(j.rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece,
                       COALESCE(j.is_active, TRUE) AS is_active
                FROM job_rate_master j
                JOIN item_master i ON i.id = j.item_id
                WHERE (CAST(:item_id AS INTEGER) IS NULL OR j.item_id = CAST(:item_id AS INTEGER))
                  AND (
                      :search = ''
                      OR LOWER(COALESCE(j.short_name, '')) LIKE :like_pat
                      OR LOWER(j.operation_name) LIKE :like_pat
                      OR LOWER(i.item_name) LIKE :like_pat
                  )
                ORDER BY j.item_id ASC, j.operation_name ASC
                """
            ),
            {"item_id": item_id, "search": search, "like_pat": like_pat},
        )
    ).mappings().all()
    return [JobRateItem.model_validate(r) for r in rows]


async def create_job_rate(db: AsyncSession, payload: JobRatePayload) -> JobRateItem:
    op_name = to_title_case_label(payload.operation_name)[:150]
    short_name = (payload.short_name or "").strip()[:64]
    if not op_name:
        raise AppServiceError(400, "Operation Name is required.", "operation_name")
    rate = round2(payload.rate_per_piece)
    if rate < 0:
        raise AppServiceError(400, "Rate per piece cannot be negative.", "rate_per_piece")

    async with db.begin():
        item_exists = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM item_master WHERE id = :id)"),
            {"id": payload.item_id},
        )
        if not item_exists:
            raise AppServiceError(404, f"Item {payload.item_id} not found.", "item_id")

        existing_op = (
            await db.execute(
                text(
                    """
                    SELECT id, item_id, operation_name, COALESCE(short_name, '') AS short_name,
                           rate_per_piece::DOUBLE PRECISION AS rate_per_piece, is_active
                    FROM job_rate_master
                    WHERE item_id = :item_id AND LOWER(operation_name) = LOWER(:op)
                    LIMIT 1
                    """
                ),
                {"item_id": payload.item_id, "op": op_name},
            )
        ).mappings().first()

        final_op = op_name
        if existing_op is not None:
            if round2(existing_op["rate_per_piece"]) == rate:
                return JobRateItem.model_validate(existing_op)
            # Same operation_name with a different rate -> generate numbered name (e.g. Op 1, Op 2)
            idx = 1
            while True:
                candidate = f"{op_name} {idx}"[:150]
                cand_row = (
                    await db.execute(
                        text(
                            """
                            SELECT id, item_id, operation_name, COALESCE(short_name, '') AS short_name,
                                   rate_per_piece::DOUBLE PRECISION AS rate_per_piece, is_active
                            FROM job_rate_master
                            WHERE item_id = :item_id AND LOWER(operation_name) = LOWER(:op)
                            LIMIT 1
                            """
                        ),
                        {"item_id": payload.item_id, "op": candidate},
                    )
                ).mappings().first()
                if cand_row is None:
                    final_op = candidate
                    break
                if round2(cand_row["rate_per_piece"]) == rate:
                    return JobRateItem.model_validate(cand_row)
                idx += 1

        if short_name:
            dup_sn = await db.scalar(
                text("SELECT EXISTS(SELECT 1 FROM job_rate_master WHERE LOWER(TRIM(short_name)) = LOWER(:sn))"),
                {"sn": short_name},
            )
            if dup_sn:
                raise AppServiceError(409, f"Short Name '{short_name}' is already in use.", "short_name")
        row = (
            await db.execute(
                text(
                    """
                    INSERT INTO job_rate_master (item_id, operation_name, short_name, rate_per_piece, is_active)
                    VALUES (:item_id, :op, :sn, :rate, :is_active)
                    RETURNING id, item_id, operation_name, COALESCE(short_name, '') AS short_name,
                              rate_per_piece::DOUBLE PRECISION AS rate_per_piece, is_active
                    """
                ),
                {
                    "item_id": payload.item_id,
                    "op": final_op,
                    "sn": short_name,
                    "rate": float(rate),
                    "is_active": bool(payload.is_active),
                },
            )
        ).mappings().first()
    return JobRateItem.model_validate(row)


async def update_job_rate(db: AsyncSession, job_rate_id: int, payload: JobRatePayload) -> JobRateItem:
    op_name = to_title_case_label(payload.operation_name)[:150]
    short_name = (payload.short_name or "").strip()[:64]
    if not op_name:
        raise AppServiceError(400, "Operation Name is required.", "operation_name")
    rate = round2(payload.rate_per_piece)
    if rate < 0:
        raise AppServiceError(400, "Rate per piece cannot be negative.", "rate_per_piece")

    async with db.begin():
        if short_name:
            dup_sn = await db.scalar(
                text(
                    """
                    SELECT EXISTS(
                        SELECT 1 FROM job_rate_master
                        WHERE LOWER(TRIM(short_name)) = LOWER(:sn) AND id <> :id
                    )
                    """
                ),
                {"sn": short_name, "id": job_rate_id},
            )
            if dup_sn:
                raise AppServiceError(409, f"Short Name '{short_name}' is already in use.", "short_name")
        row = (
            await db.execute(
                text(
                    """
                    UPDATE job_rate_master
                    SET item_id = :item_id, operation_name = :op, short_name = :sn,
                        rate_per_piece = :rate, is_active = :is_active
                    WHERE id = :id
                    RETURNING id, item_id, operation_name, COALESCE(short_name, '') AS short_name,
                              rate_per_piece::DOUBLE PRECISION AS rate_per_piece, is_active
                    """
                ),
                {
                    "id": job_rate_id,
                    "item_id": payload.item_id,
                    "op": op_name,
                    "sn": short_name,
                    "rate": float(rate),
                    "is_active": bool(payload.is_active),
                },
            )
        ).mappings().first()
        if row is None:
            raise AppServiceError(404, f"Job rate {job_rate_id} not found.")
    return JobRateItem.model_validate(row)


async def delete_job_rate(db: AsyncSession, job_rate_id: int) -> DeleteResponse:
    async with db.begin():
        deleted_id = await db.scalar(
            text("DELETE FROM job_rate_master WHERE id = :id RETURNING id"),
            {"id": job_rate_id},
        )
        if deleted_id is None:
            raise AppServiceError(404, f"Job rate {job_rate_id} not found.")
    return DeleteResponse(deleted=True, ldgno=job_rate_id)


# ---------------------------------------------------------------------------
# Daily Attendance & Piece-Rate Work
# ---------------------------------------------------------------------------

def _normalize_att_status(value: str | None) -> str:
    s = (value or "").strip().upper()
    if s == "W":
        return "WO"
    if s in ("P", "A", "H", "L", "WO", ""):
        return s
    raise AppServiceError(400, f"Invalid attendance status '{value}'. Allowed: P, A, H, L, WO.", "status")


async def import_contract_rates_rows(
    db: AsyncSession,
    raw_rows: list[dict[str, Any]],
    sync_explicit_employees: bool = True,
) -> dict[str, Any]:
    """Import (emp_code, item_name, rate_per_piece) rows with Title Case, numbered duplicates, and explicit employee links."""
    normalized_rows: list[tuple[str, str, str, Decimal]] = []
    for r in raw_rows:
        emp_code = str(r.get("emp_code") or "").strip().upper()
        raw_item = str(r.get("item_name") or "").strip()
        if not raw_item:
            continue
        base_item = to_title_case_label(raw_item)[:140]
        if not base_item or base_item.lower() == "item name":
            continue
        raw_op = str(r.get("operation_name") or "").strip()
        base_op = to_title_case_label(raw_op)[:140] if raw_op else base_item
        try:
            rate = round2(Decimal(str(r.get("rate_per_piece") or "0").strip() or "0"))
        except Exception:
            rate = Decimal("0.00")
        normalized_rows.append((emp_code, base_item, base_op, rate))

    # Group distinct rates per (base_item.lower(), base_op.lower())
    distinct_rates: dict[tuple[str, str], list[Decimal]] = {}
    for _, b_item, b_op, rate in normalized_rows:
        k = (b_item.lower(), b_op.lower())
        lst = distinct_rates.setdefault(k, [])
        if rate not in lst:
            lst.append(rate)

    items_created = 0
    rates_created = 0
    rates_reused = 0
    links_created = 0
    links_removed = 0
    employees_enabled: set[str] = set()
    explicit_jr_by_emp: dict[str, set[int]] = {}

    async with db.begin():
        for emp_code, b_item, b_op, rate in normalized_rows:
            k = (b_item.lower(), b_op.lower())
            rate_list = distinct_rates[k]
            if len(rate_list) > 1:
                num_idx = rate_list.index(rate) + 1
                target_item_name = f"{b_item} {num_idx}"[:150]
                target_op_name = f"{b_op} {num_idx}"[:150]
            else:
                target_item_name = b_item[:150]
                target_op_name = b_op[:150]

            # Check if exact (item_name, operation_name, rate_per_piece) already exists
            exact_jr = (
                await db.execute(
                    text(
                        """
                        SELECT j.id AS jr_id, j.rate_per_piece::DOUBLE PRECISION AS rate_per_piece, i.id AS item_id
                        FROM job_rate_master j
                        JOIN item_master i ON i.id = j.item_id
                        WHERE LOWER(i.item_name) = LOWER(:iname)
                          AND LOWER(j.operation_name) = LOWER(:oname)
                        LIMIT 1
                        """
                    ),
                    {"iname": target_item_name, "oname": target_op_name},
                )
            ).mappings().first()

            if exact_jr is not None and round2(exact_jr["rate_per_piece"]) == rate:
                jr_id = int(exact_jr["jr_id"])
                rates_reused += 1
            else:
                # If target_item_name exists with a different rate, disambiguate with next free number
                if exact_jr is not None:
                    n = 1
                    while True:
                        cand_item = f"{b_item} {n}"[:150]
                        cand_op = f"{b_op} {n}"[:150]
                        cand_jr = (
                            await db.execute(
                                text(
                                    """
                                    SELECT j.id AS jr_id, j.rate_per_piece::DOUBLE PRECISION AS rate_per_piece
                                    FROM job_rate_master j
                                    JOIN item_master i ON i.id = j.item_id
                                    WHERE LOWER(i.item_name) = LOWER(:iname)
                                      AND LOWER(j.operation_name) = LOWER(:oname)
                                    LIMIT 1
                                    """
                                ),
                                {"iname": cand_item, "oname": cand_op},
                            )
                        ).mappings().first()
                        if cand_jr is None:
                            target_item_name = cand_item
                            target_op_name = cand_op
                            break
                        if round2(cand_jr["rate_per_piece"]) == rate:
                            target_item_name = cand_item
                            target_op_name = cand_op
                            jr_id = int(cand_jr["jr_id"])
                            rates_reused += 1
                            exact_jr = cand_jr
                            break
                        n += 1

                if exact_jr is None or round2(exact_jr["rate_per_piece"]) != rate:
                    item_id = await db.scalar(
                        text("SELECT id FROM item_master WHERE LOWER(item_name) = LOWER(:iname) LIMIT 1"),
                        {"iname": target_item_name},
                    )
                    if item_id is None:
                        item_id = await db.scalar(
                            text(
                                """
                                INSERT INTO item_master (item_name, description, is_active)
                                VALUES (:iname, '', TRUE)
                                RETURNING id
                                """
                            ),
                            {"iname": target_item_name},
                        )
                        items_created += 1

                    jr_id = await db.scalar(
                        text(
                            """
                            INSERT INTO job_rate_master (item_id, operation_name, short_name, rate_per_piece, is_active)
                            VALUES (:item_id, :oname, '', :rate, TRUE)
                            RETURNING id
                            """
                        ),
                        {"item_id": int(item_id), "oname": target_op_name, "rate": float(rate)},
                    )
                    rates_created += 1

            # Link to employee_job_rates & enable contract_enabled ONLY when Column A explicitly has an employee code
            if emp_code:
                emp_exists = await db.scalar(
                    text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE TRIM(uniqid) = :uid)"),
                    {"uid": emp_code},
                )
                if emp_exists:
                    explicit_jr_by_emp.setdefault(emp_code, set()).add(int(jr_id))
                    res = await db.execute(
                        text(
                            """
                            INSERT INTO employee_job_rates (uniqid, job_rate_id)
                            VALUES (:uid, :jr_id)
                            ON CONFLICT (uniqid, job_rate_id) DO NOTHING
                            """
                        ),
                        {"uid": emp_code, "jr_id": int(jr_id)},
                    )
                    links_created += int(res.rowcount or 0)
                    if emp_code not in employees_enabled:
                        await db.execute(
                            text("UPDATE empmaster SET contract_enabled = TRUE WHERE TRIM(uniqid) = :uid"),
                            {"uid": emp_code},
                        )
                        employees_enabled.add(emp_code)

        if sync_explicit_employees:
            for emp_code, keep_ids in explicit_jr_by_emp.items():
                del_res = await db.execute(
                    text(
                        """
                        DELETE FROM employee_job_rates
                        WHERE uniqid = :uid AND NOT (job_rate_id = ANY(:keep_ids))
                        """
                    ),
                    {"uid": emp_code, "keep_ids": sorted(keep_ids)},
                )
                links_removed += int(del_res.rowcount or 0)

    return {
        "total_rows": len(normalized_rows),
        "items_created": items_created,
        "rates_created": rates_created,
        "rates_reused": rates_reused,
        "links_created": links_created,
        "links_removed": links_removed,
        "employees_enabled": sorted(employees_enabled),
    }


async def assign_employee_job_rates(
    db: AsyncSession,
    uniqid: str,
    payload: EmployeeJobRatesAssignRequest,
) -> EmployeeJobRatesAssignResponse:
    uid = (uniqid or "").strip()
    emp = (
        await db.execute(
            text(
                """
                SELECT ldgno, COALESCE(contract_enabled, FALSE) AS contract_enabled
                FROM empmaster
                WHERE TRIM(COALESCE(uniqid, '')) = :uid
                LIMIT 1
                """
            ),
            {"uid": uid},
        )
    ).mappings().first()
    if emp is None:
        raise ServiceError(404, f"Employee '{uid}' not found.")

    rate_entries: list[tuple[int, float | None]] = []
    seen_jr: set[int] = set()
    if payload.job_rates is not None:
        for entry in payload.job_rates:
            jrid = int(entry.job_rate_id)
            if jrid > 0 and jrid not in seen_jr:
                seen_jr.add(jrid)
                r_val = float(round2(entry.rate_per_piece)) if entry.rate_per_piece is not None else None
                rate_entries.append((jrid, r_val))
    else:
        for i in (payload.job_rate_ids or []):
            jrid = int(i)
            if jrid > 0 and jrid not in seen_jr:
                seen_jr.add(jrid)
                rate_entries.append((jrid, None))

    await db.execute(text("DELETE FROM employee_job_rates WHERE uniqid = :uid"), {"uid": uid})
    for sort_idx, (jr_id, rate_override) in enumerate(rate_entries):
        await db.execute(
            text(
                """
                INSERT INTO employee_job_rates (uniqid, job_rate_id, sort_order, rate_per_piece)
                SELECT :uid, id, :sort_order, COALESCE(CAST(:rate_override AS NUMERIC(12,2)), rate_per_piece)
                FROM job_rate_master WHERE id = :jr_id
                ON CONFLICT (uniqid, job_rate_id) DO UPDATE SET
                    sort_order = EXCLUDED.sort_order,
                    rate_per_piece = EXCLUDED.rate_per_piece
                """
            ),
            {"uid": uid, "jr_id": jr_id, "sort_order": sort_idx, "rate_override": rate_override},
        )

    contract_enabled = bool(emp["contract_enabled"])
    if payload.enable_contract_if_assigned and len(rate_entries) > 0 and not contract_enabled:
        await db.execute(
            text("UPDATE empmaster SET contract_enabled = TRUE WHERE ldgno = :ldgno"),
            {"ldgno": int(emp["ldgno"])},
        )
        contract_enabled = True

    saved_rows = (
        await db.execute(
            text(
                """
                SELECT ejr.job_rate_id,
                       ejr.sort_order,
                       COALESCE(ejr.rate_per_piece, jrm.rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece
                FROM employee_job_rates ejr
                JOIN job_rate_master jrm ON jrm.id = ejr.job_rate_id
                WHERE ejr.uniqid = :uid
                ORDER BY ejr.sort_order ASC, ejr.id ASC
                """
            ),
            {"uid": uid},
        )
    ).mappings().all()
    saved_ids = [int(r["job_rate_id"]) for r in saved_rows]
    saved_rates = [
        EmployeeJobRateOverride(
            job_rate_id=int(r["job_rate_id"]),
            rate_per_piece=round2(Decimal(str(r["rate_per_piece"] or 0))),
            sort_order=int(r["sort_order"] or 0),
        )
        for r in saved_rows
    ]

    await db.commit()
    return EmployeeJobRatesAssignResponse(
        uniqid=uid,
        contract_enabled=contract_enabled,
        allowed_job_rate_ids=saved_ids,
        allowed_job_rates=saved_rates,
    )


def _month_bounds(month_year: str) -> tuple[int, int, int, str]:
    dt = _parse_month_label_to_date(month_year)
    yr, mon = dt.year, dt.month
    days_in_month = calendar.monthrange(yr, mon)[1]
    canonical = f"{calendar.month_abbr[mon]}-{yr}"
    return yr, mon, days_in_month, canonical


def _calc_day_and_ot_earning(status: str, rate: Decimal, ot_hours: Decimal) -> tuple[Decimal, Decimal]:
    if status == "P":
        day_earn = round2(rate)
    elif status == "H":
        day_earn = round2(rate * Decimal("0.5"))
    else:
        day_earn = Decimal("0.00")
    ot_earn = round2((rate / Decimal("8")) * ot_hours) if (rate > 0 and ot_hours > 0) else Decimal("0.00")
    return day_earn, ot_earn


async def get_attendance_matrix(
    db: AsyncSession,
    month_year: str,
    company_id: int | None = None,
    overtime_or_contract: bool = False,
    q: str | None = None,
) -> AttendanceMatrixResponse:
    yr, mon, days_in_month, canonical = _month_bounds(month_year)
    start_dt = date(yr, mon, 1)
    end_dt = date(yr, mon, days_in_month)
    search = (q or "").strip().lower()
    like_pat = f"%{search}%"

    day_headers: list[AttendanceDayMeta] = []
    wednesday_days: set[int] = set()
    for d in range(1, days_in_month + 1):
        cur = date(yr, mon, d)
        is_wed = cur.weekday() == 2
        if is_wed:
            wednesday_days.add(d)
        day_headers.append(
            AttendanceDayMeta(
                day=d,
                att_date=cur,
                weekday=calendar.day_abbr[cur.weekday()],
                is_wednesday=is_wed,
            )
        )

    emps = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno::BIGINT AS ldgno,
                    COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                    COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.salarytype, 'FIXED') AS salarytype,
                    COALESCE(e.overtime_enabled, FALSE) AS overtime_enabled,
                    COALESCE(e.contract_enabled, FALSE) AS contract_enabled,
                    e.resigndt,
                    CASE
                        WHEN UPPER(TRIM(COALESCE(e.salarytype, 'FIXED'))) = 'DAILY WAGES' THEN COALESCE(NULLIF(e.daily_rate, 0.0), e.rate, 0.0)
                        ELSE COALESCE(NULLIF(e.rate, 0.0), COALESCE(e.salaryamt, 0.0) / 26.0)
                    END::DOUBLE PRECISION AS rate
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                WHERE (e.resigndt IS NULL OR e.resigndt >= :start_dt)
                  AND (:ot_or_contract = FALSE OR COALESCE(e.overtime_enabled, FALSE) = TRUE OR COALESCE(e.contract_enabled, FALSE) = TRUE)
                  AND (
                      :search = ''
                      OR LOWER(COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '')) LIKE :like_pat
                      OR LOWER(COALESCE(e.uniqid, '')) LIKE :like_pat
                  )
                ORDER BY COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) ASC
                """
            ),
            {"start_dt": start_dt, "ot_or_contract": bool(overtime_or_contract), "search": search, "like_pat": like_pat},
        )
    ).mappings().all()

    jr_rows = (
        await db.execute(text("SELECT uniqid, job_rate_id FROM employee_job_rates ORDER BY sort_order ASC, id ASC"))
    ).mappings().all()
    jr_by_uid: dict[str, list[int]] = {}
    for jr in jr_rows:
        jr_by_uid.setdefault(str(jr["uniqid"]).strip(), []).append(int(jr["job_rate_id"]))

    att_rows = (
        await db.execute(
            text(
                """
                SELECT uniqid, att_date, status,
                       COALESCE(ot_hours, 0.00)::DOUBLE PRECISION AS ot_hours,
                       COALESCE(piece_earning, 0.00)::DOUBLE PRECISION AS piece_earning
                FROM daily_attendance
                WHERE att_date BETWEEN :start_dt AND :end_dt
                """
            ),
            {"start_dt": start_dt, "end_dt": end_dt},
        )
    ).mappings().all()

    saved_map: dict[tuple[str, int], dict[str, Any]] = {}
    ot_by_emp: dict[str, Decimal] = {}
    piece_by_emp: dict[str, Decimal] = {}

    for r in att_rows:
        uid = str(r["uniqid"]).strip()
        day_num = r["att_date"].day
        saved_map[(uid, day_num)] = dict(r)
        ot_by_emp[uid] = round2(ot_by_emp.get(uid, Decimal("0.00")) + Decimal(str(r["ot_hours"] or 0)))
        piece_by_emp[uid] = round2(piece_by_emp.get(uid, Decimal("0.00")) + Decimal(str(r["piece_earning"] or 0)))

    piece_qty_rows = (
        await db.execute(
            text(
                """
                SELECT uniqid, COALESCE(SUM(quantity), 0.0)::DOUBLE PRECISION AS total_pieces
                FROM daily_piece_work
                WHERE work_date BETWEEN :start_dt AND :end_dt
                GROUP BY uniqid
                """
            ),
            {"start_dt": start_dt, "end_dt": end_dt},
        )
    ).mappings().all()
    pieces_cnt_by_emp: dict[str, Decimal] = {
        str(r["uniqid"]).strip(): round2(Decimal(str(r["total_pieces"] or 0)))
        for r in piece_qty_rows
    }

    matrix_rows: list[AttendanceMatrixRow] = []
    for e in emps:
        uid = str(e["uniqid"]).strip()
        resign_dt = e["resigndt"]
        days_dict: dict[str, str] = {}
        p_cnt = a_cnt = h_cnt = l_cnt = wo_cnt = 0
        for d in range(1, days_in_month + 1):
            cur_dt = date(yr, mon, d)
            if resign_dt is not None and cur_dt >= resign_dt:
                days_dict[str(d)] = ""
                continue
            rec = saved_map.get((uid, d))
            if rec is not None:
                st = str(rec["status"] or "")
            else:
                st = "WO" if d in wednesday_days else ""
            days_dict[str(d)] = st
            if st == "P":
                p_cnt += 1
            elif st == "A":
                a_cnt += 1
            elif st == "H":
                h_cnt += 1
            elif st == "L":
                l_cnt += 1
            elif st == "WO":
                wo_cnt += 1

        matrix_rows.append(
            AttendanceMatrixRow(
                ldgno=int(e["ldgno"]),
                uniqid=uid,
                empname=str(e["empname"] or ""),
                salarytype=str(e["salarytype"] or "FIXED"),
                rate=round2(Decimal(str(e["rate"] or 0))),
                overtime_enabled=bool(e["overtime_enabled"]),
                contract_enabled=bool(e["contract_enabled"]),
                resigndt=resign_dt,
                allowed_job_rate_ids=jr_by_uid.get(uid, []),
                days=days_dict,
                p_count=p_cnt,
                a_count=a_cnt,
                h_count=h_cnt,
                l_count=l_cnt,
                wo_count=wo_cnt,
                total_ot_hours=ot_by_emp.get(uid, Decimal("0.00")),
                total_pieces=pieces_cnt_by_emp.get(uid, Decimal("0.00")),
                total_piece_earning=piece_by_emp.get(uid, Decimal("0.00")),
            )
        )

    return AttendanceMatrixResponse(
        month_year=canonical,
        year=yr,
        month=mon,
        days_in_month=days_in_month,
        has_saved_records=len(att_rows) > 0,
        day_headers=day_headers,
        employees=matrix_rows,
    )


async def get_saved_attendance_months(
    db: AsyncSession,
    company_id: int | None = None,
) -> AttendanceSavedMonthsResponse:
    if company_id is None:
        rows = (
            await db.execute(
                text(
                    """
                    SELECT DISTINCT TO_CHAR(att_date, 'YYYY-MM') AS ym
                    FROM daily_attendance
                    ORDER BY ym DESC
                    """
                )
            )
        ).mappings().all()
    else:
        rows = (
            await db.execute(
                text(
                    """
                    SELECT DISTINCT TO_CHAR(att_date, 'YYYY-MM') AS ym
                    FROM daily_attendance
                    WHERE company_id = :cid OR company_id IS NULL
                    ORDER BY ym DESC
                    """
                ),
                {"cid": int(company_id)},
            )
        ).mappings().all()
    months = [str(r["ym"]) for r in rows if r.get("ym")]
    return AttendanceSavedMonthsResponse(
        months=months,
        latest_month=months[0] if months else None,
    )


async def init_attendance_month(
    db: AsyncSession,
    payload: AttendanceInitMonthRequest,
) -> AttendanceInitMonthResponse:
    yr, mon, days_in_month, canonical = _month_bounds(payload.month_year)
    wed_dates = [
        date(yr, mon, d)
        for d in range(1, days_in_month + 1)
        if date(yr, mon, d).weekday() == 2
    ]
    emps = (
        await db.execute(
            text(
                """
                SELECT COALESCE(NULLIF(TRIM(uniqid), ''), 'EMP-' || LPAD(ldgno::TEXT, 4, '0')) AS uniqid
                FROM empmaster
                WHERE resigndt IS NULL
                ORDER BY ldgno ASC
                """
            )
        )
    ).mappings().all()

    saved_count = 0
    m_label = f"{calendar.month_abbr[mon]}-{yr}"
    for emp in emps:
        uid = str(emp["uniqid"]).strip()
        for dt in wed_dates:
            res = await db.execute(
                text(
                    """
                    INSERT INTO daily_attendance (
                        company_id, uniqid, att_date, month_year, status, ot_hours, day_earning, ot_earning
                    ) VALUES (
                        :company_id, :uniqid, :att_date, :month_year, 'WO', 0.00, 0.00, 0.00
                    )
                    ON CONFLICT (uniqid, att_date) DO NOTHING
                    """
                ),
                {
                    "company_id": payload.company_id,
                    "uniqid": uid,
                    "att_date": dt,
                    "month_year": m_label,
                },
            )
            saved_count += int(res.rowcount or 0)
    await db.commit()
    return AttendanceInitMonthResponse(month_year=canonical, saved_count=saved_count)


async def save_attendance_matrix(
    db: AsyncSession,
    payload: AttendanceMatrixSaveRequest,
) -> AttendanceMatrixSaveResponse:
    _, _, _, canonical = _month_bounds(payload.month_year)
    saved_count = 0

    async with db.begin():
        if payload.replace_existing:
            cleaned_label = payload.month_label.strip()
            await db.execute(
                text(
                    """
                    DELETE FROM empsalarytrn
                    WHERE emthyr = :emthyr
                       OR (:cleaned <> '' AND UPPER(REPLACE(TRIM(emth), ' ', '')) = UPPER(REPLACE(TRIM(:cleaned), ' ', '')))
                    """
                ),
                {"emthyr": payload.emthyr, "cleaned": cleaned_label},
            )

        emp_rows = (
            await db.execute(
                text(
                    """
                    SELECT
                        COALESCE(NULLIF(TRIM(uniqid), ''), 'EMP-' || LPAD(ldgno::TEXT, 4, '0')) AS uniqid,
                        CASE
                            WHEN UPPER(TRIM(COALESCE(salarytype, 'FIXED'))) = 'DAILY WAGES' THEN COALESCE(NULLIF(daily_rate, 0.0), rate, 0.0)
                            ELSE COALESCE(NULLIF(rate, 0.0), COALESCE(salaryamt, 0.0) / 26.0)
                        END::DOUBLE PRECISION AS rate
                    FROM empmaster
                    """
                )
            )
        ).mappings().all()
        rate_map = {str(r["uniqid"]).strip(): round2(Decimal(str(r["rate"] or 0))) for r in emp_rows}

        for cell in payload.cells:
            uid = cell.uniqid.strip()
            if not uid:
                continue
            status = _normalize_att_status(cell.status)
            rate = rate_map.get(uid, Decimal("0.00"))
            existing = (
                await db.execute(
                    text(
                        """
                        SELECT id,
                               COALESCE(ot_hours, 0.00)::DOUBLE PRECISION AS ot_hours,
                               COALESCE(piece_earning, 0.00)::DOUBLE PRECISION AS piece_earning
                        FROM daily_attendance
                        WHERE uniqid = :uid AND att_date = :att_date
                        """
                    ),
                    {"uid": uid, "att_date": cell.att_date},
                )
            ).mappings().first()

            if not status:
                has_work = bool(
                    existing and (
                        float(existing["ot_hours"] or 0) > 0
                        or float(existing["piece_earning"] or 0) > 0
                    )
                )
                is_wednesday = cell.att_date.weekday() == 2
                if is_wednesday or has_work:
                    ot_hrs = round2(Decimal(str(existing["ot_hours"] or 0))) if existing else Decimal("0.00")
                    _, ot_earn = _calc_day_and_ot_earning("", rate, ot_hrs)
                    m_label = f"{calendar.month_abbr[cell.att_date.month]}-{cell.att_date.year}"
                    await db.execute(
                        text(
                            """
                            INSERT INTO daily_attendance (
                                company_id, uniqid, att_date, month_year, status, ot_hours, day_earning, ot_earning
                            ) VALUES (
                                :company_id, :uniqid, :att_date, :month_year, '', :ot_hours, 0.00, :ot_earning
                            )
                            ON CONFLICT (uniqid, att_date) DO UPDATE SET
                                company_id  = COALESCE(EXCLUDED.company_id, daily_attendance.company_id),
                                month_year  = EXCLUDED.month_year,
                                status      = '',
                                day_earning = 0.00,
                                ot_earning  = EXCLUDED.ot_earning
                            """
                        ),
                        {
                            "company_id": payload.company_id,
                            "uniqid": uid,
                            "att_date": cell.att_date,
                            "month_year": m_label,
                            "ot_hours": float(ot_hrs),
                            "ot_earning": float(ot_earn),
                        },
                    )
                    saved_count += 1
                elif existing:
                    await db.execute(
                        text("DELETE FROM daily_attendance WHERE id = :id"),
                        {"id": existing["id"]},
                    )
                    saved_count += 1
                continue

            ot_hrs = round2(Decimal(str(existing["ot_hours"] or 0))) if existing else Decimal("0.00")
            day_earn, ot_earn = _calc_day_and_ot_earning(status, rate, ot_hrs)
            m_label = f"{calendar.month_abbr[cell.att_date.month]}-{cell.att_date.year}"

            await db.execute(
                text(
                    """
                    INSERT INTO daily_attendance (
                        company_id, uniqid, att_date, month_year, status, ot_hours, day_earning, ot_earning
                    ) VALUES (
                        :company_id, :uniqid, :att_date, :month_year, :status, :ot_hours, :day_earning, :ot_earning
                    )
                    ON CONFLICT (uniqid, att_date) DO UPDATE SET
                        company_id  = COALESCE(EXCLUDED.company_id, daily_attendance.company_id),
                        month_year  = EXCLUDED.month_year,
                        status      = EXCLUDED.status,
                        day_earning = EXCLUDED.day_earning,
                        ot_earning  = EXCLUDED.ot_earning
                    """
                ),
                {
                    "company_id": payload.company_id,
                    "uniqid": uid,
                    "att_date": cell.att_date,
                    "month_year": m_label,
                    "status": status,
                    "ot_hours": float(ot_hrs),
                    "day_earning": float(day_earn),
                    "ot_earning": float(ot_earn),
                },
            )
            saved_count += 1

    return AttendanceMatrixSaveResponse(saved_count=saved_count, month_year=canonical)


async def get_daily_attendance_entry(
    db: AsyncSession,
    uniqid: str,
    att_date: date,
) -> DailyAttendanceEntryResponse:
    uid = uniqid.strip()
    emp = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno::BIGINT AS ldgno,
                    COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                    COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.salarytype, 'FIXED') AS salarytype,
                    COALESCE(e.overtime_enabled, FALSE) AS overtime_enabled,
                    COALESCE(e.contract_enabled, FALSE) AS contract_enabled,
                    CASE
                        WHEN UPPER(TRIM(COALESCE(e.salarytype, 'FIXED'))) = 'DAILY WAGES' THEN COALESCE(NULLIF(e.daily_rate, 0.0), e.rate, 0.0)
                        ELSE COALESCE(NULLIF(e.rate, 0.0), COALESCE(e.salaryamt, 0.0) / 26.0)
                    END::DOUBLE PRECISION AS rate
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                WHERE UPPER(TRIM(COALESCE(e.uniqid, ''))) = UPPER(:uid)
                LIMIT 1
                """
            ),
            {"uid": uid},
        )
    ).mappings().first()
    if emp is None:
        raise AppServiceError(404, f"Employee '{uid}' not found.")

    rate = round2(Decimal(str(emp["rate"] or 0)))
    m_label = f"{calendar.month_abbr[att_date.month]}-{att_date.year}"

    att = (
        await db.execute(
            text(
                """
                SELECT id, status,
                       COALESCE(ot_hours, 0.00)::DOUBLE PRECISION AS ot_hours,
                       COALESCE(day_earning, 0.00)::DOUBLE PRECISION AS day_earning,
                       COALESCE(ot_earning, 0.00)::DOUBLE PRECISION AS ot_earning,
                       COALESCE(piece_earning, 0.00)::DOUBLE PRECISION AS piece_earning,
                       COALESCE(remarks, '') AS remarks
                FROM daily_attendance
                WHERE uniqid = :uid AND att_date = :att_date
                """
            ),
            {"uid": emp["uniqid"], "att_date": att_date},
        )
    ).mappings().first()

    pieces = (
        await db.execute(
            text(
                """
                SELECT id, item_id, job_rate_id, item_name, operation_name,
                       COALESCE(short_name, '') AS short_name,
                       rate_per_piece::DOUBLE PRECISION AS rate_per_piece,
                       quantity::DOUBLE PRECISION AS quantity,
                       amount::DOUBLE PRECISION AS amount
                FROM daily_piece_work
                WHERE uniqid = :uid AND work_date = :att_date
                ORDER BY id ASC
                """
            ),
            {"uid": emp["uniqid"], "att_date": att_date},
        )
    ).mappings().all()

    default_status = "WO" if att_date.weekday() == 2 else "P"
    if att is not None:
        status = str(att["status"] or default_status)
        ot_hours = round2(Decimal(str(att["ot_hours"] or 0)))
        day_earning = round2(Decimal(str(att["day_earning"] or 0)))
        ot_earning = round2(Decimal(str(att["ot_earning"] or 0)))
        piece_earning = round2(Decimal(str(att["piece_earning"] or 0)))
        remarks = str(att["remarks"] or "")
    else:
        status = default_status
        ot_hours = Decimal("0.00")
        day_earning, ot_earning = _calc_day_and_ot_earning(status, rate, ot_hours)
        piece_earning = Decimal("0.00")
        remarks = ""

    allowed_ids = list(
        (
            await db.scalars(
                text("SELECT job_rate_id FROM employee_job_rates WHERE uniqid = :uid ORDER BY sort_order ASC, id ASC"),
                {"uid": emp["uniqid"]},
            )
        ).all()
    )

    return DailyAttendanceEntryResponse(
        ldgno=int(emp["ldgno"]),
        uniqid=str(emp["uniqid"]),
        empname=str(emp["empname"] or ""),
        salarytype=str(emp["salarytype"] or "FIXED"),
        rate=rate,
        overtime_enabled=bool(emp["overtime_enabled"]),
        contract_enabled=bool(emp["contract_enabled"]),
        allowed_job_rate_ids=[int(x) for x in allowed_ids],
        att_date=att_date,
        month_year=m_label,
        status=status,
        ot_hours=ot_hours,
        day_earning=day_earning,
        ot_earning=ot_earning,
        piece_earning=piece_earning,
        remarks=remarks,
        piece_items=[PieceWorkRow.model_validate(p) for p in pieces],
    )


async def save_daily_attendance_entry(
    db: AsyncSession,
    payload: DailyAttendanceEntrySaveRequest,
) -> DailyAttendanceEntryResponse:
    uid = payload.uniqid.strip()
    status = _normalize_att_status(payload.status) or "P"
    ot_hours = round2(payload.ot_hours)
    if ot_hours < 0:
        raise AppServiceError(400, "OT hours cannot be negative.", "ot_hours")

    m_label = f"{calendar.month_abbr[payload.att_date.month]}-{payload.att_date.year}"

    async with db.begin():
        emp = (
            await db.execute(
                text(
                    """
                    SELECT
                        COALESCE(NULLIF(TRIM(uniqid), ''), 'EMP-' || LPAD(ldgno::TEXT, 4, '0')) AS uniqid,
                        COALESCE(overtime_enabled, FALSE) AS overtime_enabled,
                        COALESCE(contract_enabled, FALSE) AS contract_enabled,
                        CASE
                            WHEN UPPER(TRIM(COALESCE(salarytype, 'FIXED'))) = 'DAILY WAGES' THEN COALESCE(NULLIF(daily_rate, 0.0), rate, 0.0)
                            ELSE COALESCE(NULLIF(rate, 0.0), COALESCE(salaryamt, 0.0) / 26.0)
                        END::DOUBLE PRECISION AS rate
                    FROM empmaster
                    WHERE UPPER(TRIM(COALESCE(uniqid, ''))) = UPPER(:uid)
                    LIMIT 1
                    """
                ),
                {"uid": uid},
            )
        ).mappings().first()
        if emp is None:
            raise AppServiceError(404, f"Employee '{uid}' not found.")

        if ot_hours > 0 and not bool(emp["overtime_enabled"]):
            raise AppServiceError(
                400,
                "Overtime is disabled for this employee in Employee Details.",
                "ot_hours",
            )

        canonical_uid = str(emp["uniqid"])
        rate = round2(Decimal(str(emp["rate"] or 0)))
        day_earning, ot_earning = _calc_day_and_ot_earning(status, rate, ot_hours)

        computed_pieces: list[dict[str, Any]] = []
        piece_earning = Decimal("0.00")
        for row in payload.piece_items:
            qty = round2(row.quantity)
            rpp = round2(row.rate_per_piece)
            if qty <= 0 and not row.item_name.strip():
                continue
            if not bool(emp["contract_enabled"]):
                raise AppServiceError(
                    400,
                    "Contract / Piece-Rate is disabled for this employee in Employee Details.",
                    "piece_items",
                )
            if qty < 0 or rpp < 0:
                raise AppServiceError(400, "Piece rate and quantity cannot be negative.", "piece_items")
            amt = round2(rpp * qty)
            piece_earning = round2(piece_earning + amt)
            sn = (row.short_name or "").strip()[:64]
            if not sn and row.job_rate_id:
                sn = str(
                    await db.scalar(
                        text("SELECT COALESCE(short_name, '') FROM job_rate_master WHERE id = :id"),
                        {"id": row.job_rate_id},
                    )
                    or ""
                ).strip()[:64]
            computed_pieces.append(
                {
                    "item_id": row.item_id,
                    "job_rate_id": row.job_rate_id,
                    "item_name": row.item_name.strip()[:150] or "Item",
                    "operation_name": row.operation_name.strip()[:150] or "Operation",
                    "short_name": sn,
                    "rate_per_piece": float(rpp),
                    "quantity": float(qty),
                    "amount": float(amt),
                }
            )

        att_id = await db.scalar(
            text(
                """
                INSERT INTO daily_attendance (
                    company_id, uniqid, att_date, month_year, status, ot_hours,
                    day_earning, ot_earning, piece_earning, remarks
                ) VALUES (
                    :company_id, :uniqid, :att_date, :month_year, :status, :ot_hours,
                    :day_earning, :ot_earning, :piece_earning, :remarks
                )
                ON CONFLICT (uniqid, att_date) DO UPDATE SET
                    company_id    = COALESCE(EXCLUDED.company_id, daily_attendance.company_id),
                    month_year    = EXCLUDED.month_year,
                    status        = EXCLUDED.status,
                    ot_hours      = EXCLUDED.ot_hours,
                    day_earning   = EXCLUDED.day_earning,
                    ot_earning    = EXCLUDED.ot_earning,
                    piece_earning = EXCLUDED.piece_earning,
                    remarks       = EXCLUDED.remarks
                RETURNING id
                """
            ),
            {
                "company_id": payload.company_id,
                "uniqid": canonical_uid,
                "att_date": payload.att_date,
                "month_year": m_label,
                "status": status,
                "ot_hours": float(ot_hours),
                "day_earning": float(day_earning),
                "ot_earning": float(ot_earning),
                "piece_earning": float(piece_earning),
                "remarks": (payload.remarks or "").strip(),
            },
        )

        await db.execute(
            text("DELETE FROM daily_piece_work WHERE uniqid = :uid AND work_date = :att_date"),
            {"uid": canonical_uid, "att_date": payload.att_date},
        )

        for p in computed_pieces:
            await db.execute(
                text(
                    """
                    INSERT INTO daily_piece_work (
                        attendance_id, uniqid, work_date, month_year, item_id, job_rate_id,
                        item_name, operation_name, short_name, rate_per_piece, quantity, amount
                    ) VALUES (
                        :attendance_id, :uniqid, :work_date, :month_year, :item_id, :job_rate_id,
                        :item_name, :operation_name, :short_name, :rate_per_piece, :quantity, :amount
                    )
                    """
                ),
                {
                    "attendance_id": int(att_id),
                    "uniqid": canonical_uid,
                    "work_date": payload.att_date,
                    "month_year": m_label,
                    **p,
                },
            )

    return await get_daily_attendance_entry(db, canonical_uid, payload.att_date)


async def get_piece_work_monthly_grid(
    db: AsyncSession,
    uniqid: str,
    month_year: str,
) -> PieceWorkMonthlyGridResponse:
    uid = (uniqid or "").strip()
    yr, mon, days_in_month, canonical = _month_bounds(month_year)
    start_dt = date(yr, mon, 1)
    end_dt = date(yr, mon, days_in_month)

    emp = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno::BIGINT AS ldgno,
                    COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                    COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.salarytype, 'FIXED') AS salarytype,
                    COALESCE(e.overtime_enabled, FALSE) AS overtime_enabled,
                    COALESCE(e.contract_enabled, FALSE) AS contract_enabled
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                WHERE TRIM(COALESCE(e.uniqid, '')) = :uid
                   OR ('EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) = :uid
                LIMIT 1
                """
            ),
            {"uid": uid},
        )
    ).mappings().first()
    if emp is None:
        raise AppServiceError(404, f"Employee '{uid}' not found.", "uniqid")

    canonical_uid = str(emp["uniqid"]).strip()

    day_headers: list[AttendanceDayMeta] = []
    for d in range(1, days_in_month + 1):
        cur = date(yr, mon, d)
        day_headers.append(
            AttendanceDayMeta(
                day=d,
                att_date=cur,
                weekday=calendar.day_abbr[cur.weekday()],
                is_wednesday=(cur.weekday() == 2),
            )
        )

    assigned_rows = (
        await db.execute(
            text(
                """
                SELECT
                    j.id AS job_rate_id,
                    j.item_id,
                    i.item_name,
                    j.operation_name,
                    COALESCE(j.short_name, '') AS short_name,
                    COALESCE(ejr.rate_per_piece, j.rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece,
                    ejr.sort_order AS sort_order
                FROM employee_job_rates ejr
                JOIN job_rate_master j ON j.id = ejr.job_rate_id
                JOIN item_master i ON i.id = j.item_id
                WHERE ejr.uniqid = :uid
                ORDER BY ejr.sort_order ASC, ejr.id ASC
                """
            ),
            {"uid": canonical_uid},
        )
    ).mappings().all()

    allowed_ids = [int(r["job_rate_id"]) for r in assigned_rows]
    item_meta_map: dict[int, dict[str, Any]] = {}
    ordered_jr_ids: list[int] = []
    for r in assigned_rows:
        jid = int(r["job_rate_id"])
        item_meta_map[jid] = dict(r)
        ordered_jr_ids.append(jid)

    pw_rows = (
        await db.execute(
            text(
                """
                SELECT
                    p.work_date,
                    p.job_rate_id,
                    p.item_id,
                    p.item_name,
                    p.operation_name,
                    COALESCE(NULLIF(TRIM(p.short_name), ''), j.short_name, '') AS short_name,
                    COALESCE(j.rate_per_piece, p.rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece,
                    COALESCE(p.quantity, 0.00)::DOUBLE PRECISION AS quantity
                FROM daily_piece_work p
                LEFT JOIN job_rate_master j ON j.id = p.job_rate_id
                WHERE p.uniqid = :uid
                  AND p.work_date BETWEEN :start_dt AND :end_dt
                  AND p.job_rate_id IS NOT NULL
                ORDER BY p.work_date ASC, p.id ASC
                """
            ),
            {"uid": canonical_uid, "start_dt": start_dt, "end_dt": end_dt},
        )
    ).mappings().all()

    qty_map: dict[tuple[int, int], Decimal] = {}
    for pr in pw_rows:
        jid = int(pr["job_rate_id"])
        if jid not in item_meta_map:
            item_meta_map[jid] = {
                "job_rate_id": jid,
                "item_id": pr["item_id"],
                "item_name": str(pr["item_name"] or ""),
                "operation_name": str(pr["operation_name"] or ""),
                "short_name": str(pr["short_name"] or ""),
                "rate_per_piece": float(pr["rate_per_piece"] or 0),
                "sort_order": 1000000 + len(ordered_jr_ids),
            }
            ordered_jr_ids.append(jid)
        day_num = pr["work_date"].day
        qty_map[(jid, day_num)] = round2(
            qty_map.get((jid, day_num), Decimal("0.00")) + Decimal(str(pr["quantity"] or 0))
        )

    day_totals: dict[str, Decimal] = {str(d): Decimal("0.00") for d in range(1, days_in_month + 1)}
    grand_total = Decimal("0.00")
    grid_items: list[PieceWorkMonthlyGridItem] = []

    for jid in ordered_jr_ids:
        meta = item_meta_map[jid]
        days_dict: dict[str, Decimal] = {}
        row_total = Decimal("0.00")
        for d in range(1, days_in_month + 1):
            q = qty_map.get((jid, d), Decimal("0.00"))
            days_dict[str(d)] = q
            row_total = round2(row_total + q)
            day_totals[str(d)] = round2(day_totals[str(d)] + q)
        grand_total = round2(grand_total + row_total)
        grid_items.append(
            PieceWorkMonthlyGridItem(
                job_rate_id=jid,
                item_id=meta.get("item_id"),
                item_name=str(meta.get("item_name") or ""),
                operation_name=str(meta.get("operation_name") or ""),
                short_name=str(meta.get("short_name") or ""),
                rate_per_piece=round2(Decimal(str(meta.get("rate_per_piece") or 0))),
                sort_order=int(meta.get("sort_order") or 0),
                days=days_dict,
                total_qty=row_total,
            )
        )

    return PieceWorkMonthlyGridResponse(
        ldgno=int(emp["ldgno"]),
        uniqid=canonical_uid,
        empname=str(emp["empname"] or ""),
        salarytype=str(emp["salarytype"] or "FIXED"),
        overtime_enabled=bool(emp["overtime_enabled"]),
        contract_enabled=bool(emp["contract_enabled"]),
        allowed_job_rate_ids=allowed_ids,
        month_year=canonical,
        year=yr,
        month=mon,
        days_in_month=days_in_month,
        day_headers=day_headers,
        items=grid_items,
        day_totals=day_totals,
        grand_total_qty=grand_total,
    )


async def save_piece_work_monthly_grid(
    db: AsyncSession,
    payload: PieceWorkMonthlyGridSaveRequest,
) -> PieceWorkMonthlyGridSaveResponse:
    uid = (payload.uniqid or "").strip()
    _, _, _, canonical = _month_bounds(payload.month_year)

    async with db.begin():
        emp = (
            await db.execute(
                text(
                    """
                    SELECT
                        e.ldgno::BIGINT AS ldgno,
                        COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                        COALESCE(e.salarytype, 'FIXED') AS salarytype,
                        COALESCE(e.contract_enabled, FALSE) AS contract_enabled,
                        CASE
                            WHEN UPPER(TRIM(COALESCE(e.salarytype, 'FIXED'))) = 'DAILY WAGES' THEN COALESCE(NULLIF(e.daily_rate, 0.0), e.rate, 0.0)
                            ELSE COALESCE(NULLIF(e.rate, 0.0), COALESCE(e.salaryamt, 0.0) / 26.0)
                        END::DOUBLE PRECISION AS rate
                    FROM empmaster e
                    WHERE TRIM(COALESCE(e.uniqid, '')) = :uid
                       OR ('EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) = :uid
                    LIMIT 1
                    """
                ),
                {"uid": uid},
            )
        ).mappings().first()
        if emp is None:
            raise AppServiceError(404, f"Employee '{uid}' not found.", "uniqid")
        if not bool(emp["contract_enabled"]):
            raise AppServiceError(
                403,
                "Contract piece-rate work is disabled for this employee in Employee Details.",
                "contract_enabled",
            )

        canonical_uid = str(emp["uniqid"]).strip()
        emp_rate = round2(Decimal(str(emp["rate"] or 0)))

        jr_ids = sorted({int(c.job_rate_id) for c in payload.cells if int(c.job_rate_id) > 0})
        jr_map: dict[int, dict[str, Any]] = {}
        if jr_ids:
            jr_rows = (
                await db.execute(
                    text(
                        """
                        SELECT j.id AS job_rate_id, j.item_id, i.item_name, j.operation_name,
                               COALESCE(j.short_name, '') AS short_name,
                               COALESCE(ejr.rate_per_piece, j.rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece
                        FROM job_rate_master j
                        JOIN item_master i ON i.id = j.item_id
                        LEFT JOIN employee_job_rates ejr ON ejr.job_rate_id = j.id AND ejr.uniqid = :uid
                        WHERE j.id = ANY(:ids)
                        """
                    ),
                    {"ids": jr_ids, "uid": canonical_uid},
                )
            ).mappings().all()
            jr_map = {int(r["job_rate_id"]): dict(r) for r in jr_rows}

        affected_dates: set[date] = set()
        saved_count = 0

        for cell in payload.cells:
            jid = int(cell.job_rate_id)
            qty = round2(cell.quantity)
            if qty < 0:
                raise AppServiceError(400, "Piece quantity cannot be negative.", "quantity")
            affected_dates.add(cell.work_date)

            await db.execute(
                text(
                    """
                    DELETE FROM daily_piece_work
                    WHERE uniqid = :uid AND work_date = :dt AND job_rate_id = :jid
                    """
                ),
                {"uid": canonical_uid, "dt": cell.work_date, "jid": jid},
            )

            if qty > 0:
                meta = jr_map.get(jid)
                if meta is None:
                    raise AppServiceError(404, f"Job rate {jid} not found.", "job_rate_id")

                m_label = f"{calendar.month_abbr[cell.work_date.month]}-{cell.work_date.year}"
                default_st = "WO" if cell.work_date.weekday() == 2 else "P"
                day_earn, ot_earn = _calc_day_and_ot_earning(default_st, emp_rate, Decimal("0.00"))
                att_id = await db.scalar(
                    text(
                        """
                        SELECT id FROM daily_attendance
                        WHERE uniqid = :uid AND att_date = :dt
                        LIMIT 1
                        """
                    ),
                    {"uid": canonical_uid, "dt": cell.work_date},
                )
                if att_id is None:
                    att_id = await db.scalar(
                        text(
                            """
                            INSERT INTO daily_attendance (
                                company_id, uniqid, att_date, month_year, status, ot_hours,
                                day_earning, ot_earning, piece_earning, remarks
                            ) VALUES (
                                :company_id, :uniqid, :att_date, :month_year, :status, 0.00,
                                :day_earning, :ot_earning, 0.00, ''
                            )
                            RETURNING id
                            """
                        ),
                        {
                            "company_id": payload.company_id,
                            "uniqid": canonical_uid,
                            "att_date": cell.work_date,
                            "month_year": m_label,
                            "status": default_st,
                            "day_earning": float(day_earn),
                            "ot_earning": float(ot_earn),
                        },
                    )

                rate_pc = round2(Decimal(str(meta["rate_per_piece"] or 0)))
                amt = round2(qty * rate_pc)
                await db.execute(
                    text(
                        """
                        INSERT INTO daily_piece_work (
                            attendance_id, uniqid, work_date, month_year, item_id, job_rate_id,
                            item_name, operation_name, short_name, rate_per_piece, quantity, amount
                        ) VALUES (
                            :attendance_id, :uniqid, :work_date, :month_year, :item_id, :job_rate_id,
                            :item_name, :operation_name, :short_name, :rate_per_piece, :quantity, :amount
                        )
                        """
                    ),
                    {
                        "attendance_id": int(att_id),
                        "uniqid": canonical_uid,
                        "work_date": cell.work_date,
                        "month_year": m_label,
                        "item_id": meta["item_id"],
                        "job_rate_id": jid,
                        "item_name": meta["item_name"],
                        "operation_name": meta["operation_name"],
                        "short_name": meta["short_name"],
                        "rate_per_piece": float(rate_pc),
                        "quantity": float(qty),
                        "amount": float(amt),
                    },
                )
                saved_count += 1
            else:
                saved_count += 1

        for dt in affected_dates:
            dt_piece_sum = round2(
                Decimal(
                    str(
                        await db.scalar(
                            text(
                                """
                                SELECT COALESCE(SUM(amount), 0.00)::DOUBLE PRECISION
                                FROM daily_piece_work
                                WHERE uniqid = :uid AND work_date = :dt
                                """
                            ),
                            {"uid": canonical_uid, "dt": dt},
                        )
                        or 0
                    )
                )
            )
            await db.execute(
                text(
                    """
                    UPDATE daily_attendance
                    SET piece_earning = :pe
                    WHERE uniqid = :uid AND att_date = :dt
                    """
                ),
                {"pe": float(dt_piece_sum), "uid": canonical_uid, "dt": dt},
            )

    refreshed = await get_piece_work_monthly_grid(db, canonical_uid, canonical)
    return PieceWorkMonthlyGridSaveResponse(
        uniqid=canonical_uid,
        month_year=canonical,
        saved_count=saved_count,
        grand_total_qty=refreshed.grand_total_qty,
    )


async def get_daily_attendance_day_detail(
    db: AsyncSession,
    att_date: date,
    company_id: int | None = None,
) -> DailyAttendanceDayDetailResponse:
    is_wed = att_date.weekday() == 2
    month_start = date(att_date.year, att_date.month, 1)

    emps = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno::BIGINT AS ldgno,
                    COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                    COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.salarytype, 'FIXED') AS salarytype,
                    COALESCE(e.overtime_enabled, FALSE) AS overtime_enabled,
                    COALESCE(e.contract_enabled, FALSE) AS contract_enabled,
                    e.resigndt
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                WHERE e.resigndt IS NULL OR e.resigndt >= :month_start
                ORDER BY COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) ASC
                """
            ),
            {"month_start": month_start},
        )
    ).mappings().all()

    att_rows = (
        await db.execute(
            text(
                """
                SELECT uniqid, status, COALESCE(ot_hours, 0.00)::DOUBLE PRECISION AS ot_hours
                FROM daily_attendance
                WHERE att_date = :att_date
                """
            ),
            {"att_date": att_date},
        )
    ).mappings().all()
    att_map = {str(r["uniqid"]).strip(): r for r in att_rows}

    ejr_rows = (
        await db.execute(
            text(
                """
                SELECT
                    ejr.uniqid,
                    j.id AS job_rate_id,
                    j.item_id,
                    i.item_name,
                    j.operation_name,
                    COALESCE(j.short_name, '') AS short_name,
                    COALESCE(ejr.rate_per_piece, j.rate_per_piece, 0.00)::DOUBLE PRECISION AS rate_per_piece,
                    ejr.sort_order
                FROM employee_job_rates ejr
                JOIN job_rate_master j ON j.id = ejr.job_rate_id
                JOIN item_master i ON i.id = j.item_id
                ORDER BY ejr.uniqid ASC, ejr.sort_order ASC, ejr.id ASC
                """
            )
        )
    ).mappings().all()
    ejr_by_uid: dict[str, list[dict[str, Any]]] = {}
    for jr in ejr_rows:
        ejr_by_uid.setdefault(str(jr["uniqid"]).strip(), []).append(dict(jr))

    pw_rows = (
        await db.execute(
            text(
                """
                SELECT uniqid, job_rate_id, COALESCE(SUM(quantity), 0.00)::DOUBLE PRECISION AS quantity
                FROM daily_piece_work
                WHERE work_date = :att_date AND job_rate_id IS NOT NULL
                GROUP BY uniqid, job_rate_id
                """
            ),
            {"att_date": att_date},
        )
    ).mappings().all()
    pw_map: dict[tuple[str, int], Decimal] = {
        (str(r["uniqid"]).strip(), int(r["job_rate_id"])): round2(Decimal(str(r["quantity"] or 0)))
        for r in pw_rows
    }

    result_emps: list[DayDetailEmployeeRow] = []
    for e in emps:
        uid = str(e["uniqid"]).strip()
        resign_dt = e["resigndt"]
        is_resigned = resign_dt is not None and att_date >= resign_dt
        att = att_map.get(uid)
        if is_resigned:
            st = ""
            ot = Decimal("0.00")
        elif att is not None:
            st = str(att["status"] or "")
            ot = round2(Decimal(str(att["ot_hours"] or 0)))
        else:
            st = "WO" if is_wed else ""
            ot = Decimal("0.00")

        contract_items: list[DayDetailContractItem] = []
        if bool(e["contract_enabled"]):
            for jr in ejr_by_uid.get(uid, []):
                jid = int(jr["job_rate_id"])
                contract_items.append(
                    DayDetailContractItem(
                        job_rate_id=jid,
                        item_id=jr.get("item_id"),
                        item_name=str(jr["item_name"] or ""),
                        operation_name=str(jr["operation_name"] or ""),
                        short_name=str(jr["short_name"] or ""),
                        rate_per_piece=round2(Decimal(str(jr["rate_per_piece"] or 0))),
                        sort_order=int(jr.get("sort_order") or 0),
                        quantity=pw_map.get((uid, jid), Decimal("0.00")),
                    )
                )

        result_emps.append(
            DayDetailEmployeeRow(
                ldgno=int(e["ldgno"]),
                uniqid=uid,
                empname=str(e["empname"] or ""),
                salarytype=str(e["salarytype"] or "FIXED"),
                overtime_enabled=bool(e["overtime_enabled"]),
                contract_enabled=bool(e["contract_enabled"]),
                resigndt=resign_dt,
                status=st,
                ot_hours=ot,
                contract_items=contract_items,
            )
        )

    return DailyAttendanceDayDetailResponse(
        att_date=att_date,
        is_wednesday=is_wed,
        employees=result_emps,
    )


async def save_daily_attendance_day_detail(
    db: AsyncSession,
    payload: DailyAttendanceDayDetailSaveRequest,
) -> DailyAttendanceDayDetailSaveResponse:
    att_date = payload.att_date
    m_label = f"{calendar.month_abbr[att_date.month]}-{att_date.year}"
    saved_count = 0

    async with db.begin():
        emp_rows = (
            await db.execute(
                text(
                    """
                    SELECT
                        COALESCE(NULLIF(TRIM(uniqid), ''), 'EMP-' || LPAD(ldgno::TEXT, 4, '0')) AS uniqid,
                        COALESCE(overtime_enabled, FALSE) AS overtime_enabled,
                        COALESCE(contract_enabled, FALSE) AS contract_enabled,
                        resigndt,
                        CASE
                            WHEN UPPER(TRIM(COALESCE(salarytype, 'FIXED'))) = 'DAILY WAGES' THEN COALESCE(NULLIF(daily_rate, 0.0), rate, 0.0)
                            ELSE COALESCE(NULLIF(rate, 0.0), COALESCE(salaryamt, 0.0) / 26.0)
                        END::DOUBLE PRECISION AS rate
                    FROM empmaster
                    """
                )
            )
        ).mappings().all()
        emp_map = {str(r["uniqid"]).strip().upper(): r for r in emp_rows}

        jr_rows = (
            await db.execute(
                text(
                    """
                    SELECT
                        j.id AS job_rate_id,
                        j.item_id,
                        i.item_name,
                        j.operation_name,
                        COALESCE(j.short_name, '') AS short_name,
                        COALESCE(j.rate_per_piece, 0.00)::DOUBLE PRECISION AS master_rate
                    FROM job_rate_master j
                    JOIN item_master i ON i.id = j.item_id
                    """
                )
            )
        ).mappings().all()
        jr_master_map = {int(r["job_rate_id"]): r for r in jr_rows}

        ejr_override_rows = (
            await db.execute(
                text(
                    """
                    SELECT uniqid, job_rate_id, rate_per_piece::DOUBLE PRECISION AS rate_per_piece
                    FROM employee_job_rates
                    WHERE rate_per_piece IS NOT NULL
                    """
                )
            )
        ).mappings().all()
        ejr_rate_map: dict[tuple[str, int], Decimal] = {
            (str(r["uniqid"]).strip().upper(), int(r["job_rate_id"])): round2(Decimal(str(r["rate_per_piece"])))
            for r in ejr_override_rows
        }

        for entry in payload.entries:
            uid_key = entry.uniqid.strip().upper()
            emp = emp_map.get(uid_key)
            if emp is None:
                continue
            resign_dt = emp["resigndt"]
            if resign_dt is not None and att_date >= resign_dt:
                continue

            canonical_uid = str(emp["uniqid"])
            rate = round2(Decimal(str(emp["rate"] or 0)))
            ot_enabled = bool(emp["overtime_enabled"])
            contract_enabled = bool(emp["contract_enabled"])
            status = _normalize_att_status(entry.status)
            ot_hours = round2(entry.ot_hours) if ot_enabled else Decimal("0.00")
            if ot_hours < 0:
                ot_hours = Decimal("0.00")

            piece_earning = Decimal("0.00")
            computed_pieces: list[dict[str, Any]] = []
            if entry.piece_items is not None and contract_enabled:
                for p in entry.piece_items:
                    qty = round2(p.quantity)
                    if qty <= 0:
                        continue
                    meta = jr_master_map.get(int(p.job_rate_id))
                    if not meta:
                        continue
                    rpp = ejr_rate_map.get(
                        (uid_key, int(p.job_rate_id)),
                        round2(Decimal(str(meta["master_rate"] or 0))),
                    )
                    amt = round2(rpp * qty)
                    piece_earning = round2(piece_earning + amt)
                    computed_pieces.append(
                        {
                            "item_id": meta["item_id"],
                            "job_rate_id": int(p.job_rate_id),
                            "item_name": str(meta["item_name"] or "")[:150] or "Item",
                            "operation_name": str(meta["operation_name"] or "")[:150] or "Operation",
                            "short_name": str(meta["short_name"] or "")[:64],
                            "rate_per_piece": float(rpp),
                            "quantity": float(qty),
                            "amount": float(amt),
                        }
                    )
            else:
                existing_pe = await db.scalar(
                    text(
                        """
                        SELECT COALESCE(SUM(amount), 0.00)::DOUBLE PRECISION
                        FROM daily_piece_work
                        WHERE uniqid = :uid AND work_date = :att_date
                        """
                    ),
                    {"uid": canonical_uid, "att_date": att_date},
                )
                piece_earning = round2(Decimal(str(existing_pe or 0)))

            if not status and ot_hours == 0 and piece_earning == 0:
                await db.execute(
                    text("DELETE FROM daily_piece_work WHERE uniqid = :uid AND work_date = :att_date"),
                    {"uid": canonical_uid, "att_date": att_date},
                )
                await db.execute(
                    text("DELETE FROM daily_attendance WHERE uniqid = :uid AND att_date = :att_date"),
                    {"uid": canonical_uid, "att_date": att_date},
                )
                saved_count += 1
                continue

            day_earning, ot_earning = _calc_day_and_ot_earning(status or "P", rate, ot_hours)
            att_id = await db.scalar(
                text(
                    """
                    INSERT INTO daily_attendance (
                        company_id, uniqid, att_date, month_year, status, ot_hours,
                        day_earning, ot_earning, piece_earning, remarks
                    ) VALUES (
                        :company_id, :uniqid, :att_date, :month_year, :status, :ot_hours,
                        :day_earning, :ot_earning, :piece_earning, ''
                    )
                    ON CONFLICT (uniqid, att_date) DO UPDATE SET
                        company_id    = COALESCE(EXCLUDED.company_id, daily_attendance.company_id),
                        month_year    = EXCLUDED.month_year,
                        status        = EXCLUDED.status,
                        ot_hours      = EXCLUDED.ot_hours,
                        day_earning   = EXCLUDED.day_earning,
                        ot_earning    = EXCLUDED.ot_earning,
                        piece_earning = EXCLUDED.piece_earning
                    RETURNING id
                    """
                ),
                {
                    "company_id": payload.company_id,
                    "uniqid": canonical_uid,
                    "att_date": att_date,
                    "month_year": m_label,
                    "status": status,
                    "ot_hours": float(ot_hours),
                    "day_earning": float(day_earning),
                    "ot_earning": float(ot_earning),
                    "piece_earning": float(piece_earning),
                },
            )

            if entry.piece_items is not None and contract_enabled:
                await db.execute(
                    text("DELETE FROM daily_piece_work WHERE uniqid = :uid AND work_date = :att_date"),
                    {"uid": canonical_uid, "att_date": att_date},
                )
                for cp in computed_pieces:
                    await db.execute(
                        text(
                            """
                            INSERT INTO daily_piece_work (
                                attendance_id, uniqid, work_date, month_year, item_id, job_rate_id,
                                item_name, operation_name, short_name, rate_per_piece, quantity, amount
                            ) VALUES (
                                :attendance_id, :uniqid, :work_date, :month_year, :item_id, :job_rate_id,
                                :item_name, :operation_name, :short_name, :rate_per_piece, :quantity, :amount
                            )
                            """
                        ),
                        {
                            "attendance_id": int(att_id),
                            "uniqid": canonical_uid,
                            "work_date": att_date,
                            "month_year": m_label,
                            **cp,
                        },
                    )
            saved_count += 1

    return DailyAttendanceDayDetailSaveResponse(att_date=att_date, saved_count=saved_count)


async def push_attendance_to_salary_preview(
    db: AsyncSession,
    payload: PushAttendanceToSalaryRequest,
) -> SalarySheetPreviewResponse:
    """Aggregate saved attendance, OT, and piece-rate work into the two-step Salary Preview (zero DB writes)."""
    yr, mon, days_in_month, _ = _month_bounds(payload.month_year)
    start_dt = date(yr, mon, 1)
    end_dt = date(yr, mon, days_in_month)
    display_month = f"{calendar.month_abbr[mon]} - {yr}"
    emthyr = start_dt

    work_days_cap = round2(payload.working_days)
    if work_days_cap <= 0:
        work_days_cap = Decimal("27.00")

    if payload.company_id is not None:
        comp_row = (
            await db.execute(
                text(
                    """
                    SELECT
                        id, company_name, COALESCE(address, '') AS address,
                        COALESCE(category, '') AS category, COALESCE(pf_no, '') AS pf_no,
                        COALESCE(esi_no, '') AS esi_no, COALESCE(pan_no, '') AS pan_no,
                        COALESCE(lin_no, '') AS lin_no, COALESCE(is_active, FALSE) AS is_active,
                        created_at, updated_at
                    FROM company_profile
                    WHERE id = :company_id
                    """
                ),
                {"company_id": payload.company_id},
            )
        ).mappings().first()
        company = CompanyProfileItem.model_validate(comp_row) if comp_row else None
    else:
        company = (await list_companies(db)).active_company

    emps = (
        await db.execute(
            text(
                """
                SELECT
                    e.ldgno::BIGINT AS ldgno,
                    COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) AS uniqid,
                    COALESCE(NULLIF(TRIM(e.empname), ''), l.ldgname, '') AS empname,
                    COALESCE(e.category, 'GENERAL') AS category,
                    COALESCE(e.salarytype, 'FIXED') AS salarytype,
                    COALESCE(e.salaryamt, 0.0)::DOUBLE PRECISION AS salaryamt,
                    COALESCE(e.rate, 0.0)::DOUBLE PRECISION AS rate,
                    COALESCE(e.pfno, '') AS pfno,
                    COALESCE(e.esino, '') AS esino,
                    COALESCE(NULLIF(BTRIM(e.uanno), ''), e.uan, '') AS uanno,
                    COALESCE(e.wagelimitforpf, 0.0)::DOUBLE PRECISION AS wagelimitforpf
                FROM empmaster e
                LEFT JOIN ledger l ON l.ldgno = e.ldgno
                WHERE e.resigndt IS NULL
                ORDER BY COALESCE(NULLIF(TRIM(e.uniqid), ''), 'EMP-' || LPAD(e.ldgno::TEXT, 4, '0')) ASC
                """
            )
        )
    ).mappings().all()

    agg_rows = (
        await db.execute(
            text(
                """
                SELECT
                    uniqid,
                    SUM(CASE WHEN status = 'P' THEN 1.0 WHEN status = 'H' THEN 0.5 ELSE 0.0 END)::DOUBLE PRECISION AS p_days,
                    SUM(COALESCE(ot_hours, 0.0))::DOUBLE PRECISION AS ot_hours,
                    SUM(COALESCE(day_earning, 0.0))::DOUBLE PRECISION AS day_earning,
                    SUM(COALESCE(ot_earning, 0.0))::DOUBLE PRECISION AS ot_earning,
                    SUM(COALESCE(piece_earning, 0.0))::DOUBLE PRECISION AS piece_earning
                FROM daily_attendance
                WHERE att_date BETWEEN :start_dt AND :end_dt
                GROUP BY uniqid
                """
            ),
            {"start_dt": start_dt, "end_dt": end_dt},
        )
    ).mappings().all()

    agg_map = {str(r["uniqid"]).strip(): dict(r) for r in agg_rows}

    preview_rows: list[SalarySheetPreviewRow] = []
    cat_acc: dict[str, dict[str, Any]] = {}
    pt_slab_counts: dict[int, int] = {0: 0, 20: 0, 80: 0, 150: 0, 200: 0}
    pt_slab_amounts: dict[int, Decimal] = {
        0: Decimal("0.00"),
        20: Decimal("0.00"),
        80: Decimal("0.00"),
        150: Decimal("0.00"),
        200: Decimal("0.00"),
    }

    for idx, e in enumerate(emps, start=1):
        uid = str(e["uniqid"]).strip()
        a = agg_map.get(uid)
        if not a:
            continue

        raw_p_day = round2(Decimal(str(a["p_days"] or 0)))
        p_day = round2(min(raw_p_day, work_days_cap))
        ot_hr = round2(Decimal(str(a["ot_hours"] or 0)))
        day_earn = round2(Decimal(str(a["day_earning"] or 0)))
        ot_earn = round2(Decimal(str(a["ot_earning"] or 0)))
        piece_earn = round2(Decimal(str(a["piece_earning"] or 0)))

        if p_day <= 0 and ot_earn <= 0 and piece_earn <= 0:
            continue

        stype = str(e["salarytype"] or "FIXED").upper()
        sal_amt = round2(Decimal(str(e["salaryamt"] or 0)))
        if stype != "DAILY WAGES" and sal_amt > 0:
            basic_da = round2((sal_amt / work_days_cap) * p_day)
        else:
            basic_da = day_earn

        gross = round2(basic_da + ot_earn + piece_earn)
        pfno = (e["pfno"] or "").strip()
        esino = (e["esino"] or "").strip()
        uanno = (e["uanno"] or "").strip()
        wage_limit_pf = round2(Decimal(str(e["wagelimitforpf"] or 0)))

        if _is_pf_set(pfno):
            cap = wage_limit_pf if wage_limit_pf > 0 else Decimal("15000.00")
            pf_wages = round2(min(basic_da, cap))
            pf_amt = round2(pf_wages * Decimal("0.12"))
        else:
            pf_wages = Decimal("0.00")
            pf_amt = Decimal("0.00")

        if esino:
            esi_wages = gross
            esic_amt = round2((esi_wages * Decimal("0.0075")).to_integral_value(rounding=ROUND_CEILING))
        else:
            esi_wages = Decimal("0.00")
            esic_amt = Decimal("0.00")

        pt_amt = Decimal("200.00") if gross >= Decimal("12000.00") else Decimal("0.00")
        total_deduc = round2(pf_amt + esic_amt + pt_amt)
        net_pay = round2(gross - total_deduc)

        cat = (e["category"] or "GENERAL").strip().upper()
        if cat not in ("GENERAL", "O.STAFF"):
            cat = "GENERAL"

        preview_rows.append(
            SalarySheetPreviewRow(
                sr_no=len(preview_rows) + 1,
                source_sheet="Attendance",
                sheet_code=uid,
                employee_name=str(e["empname"] or ""),
                category=cat,
                salary_type=str(e["salarytype"] or "FIXED"),
                daily_rate=rate,
                matched_ldgno=int(e["ldgno"]),
                matched_uniqid=uid,
                matched_empname=str(e["empname"] or ""),
                match_method="attendance",
                match_status="matched",
                include=True,
                pfno=pfno,
                esino=esino,
                uanno=uanno,
                act_basic=basic_da,
                pf_wages=pf_wages,
                esi_wages=esi_wages,
                p_day=p_day,
                ot_hr=ot_hr,
                basic_da=basic_da,
                ince_all=piece_earn,
                ot_amt=ot_earn,
                total_allow=round2(ot_earn + piece_earn),
                gross=gross,
                pf=pf_amt,
                esic=esic_amt,
                pt=pt_amt,
                total_deduc=total_deduc,
                net_pay=net_pay,
            )
        )

        bucket = cat_acc.setdefault(
            cat,
            {
                "count": 0,
                "p_day": Decimal("0.00"),
                "basic_da": Decimal("0.00"),
                "gross": Decimal("0.00"),
                "pf": Decimal("0.00"),
                "esic": Decimal("0.00"),
                "pt": Decimal("0.00"),
                "total_deduc": Decimal("0.00"),
                "net_pay": Decimal("0.00"),
            },
        )
        bucket["count"] += 1
        bucket["p_day"] = round2(bucket["p_day"] + p_day)
        bucket["basic_da"] = round2(bucket["basic_da"] + basic_da)
        bucket["gross"] = round2(bucket["gross"] + gross)
        bucket["pf"] = round2(bucket["pf"] + pf_amt)
        bucket["esic"] = round2(bucket["esic"] + esic_amt)
        bucket["pt"] = round2(bucket["pt"] + pt_amt)
        bucket["total_deduc"] = round2(bucket["total_deduc"] + total_deduc)
        bucket["net_pay"] = round2(bucket["net_pay"] + net_pay)

        pt_int = int(pt_amt.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if pt_int in pt_slab_counts:
            pt_slab_counts[pt_int] += 1
            pt_slab_amounts[pt_int] = round2(pt_slab_amounts[pt_int] + pt_amt)

    if not preview_rows:
        raise AppServiceError(
            404,
            f"No saved attendance entries (P/H/OT/Piece-work) found for {display_month}.",
            "month_year",
        )

    category_subtotals = [
        SalarySheetCategorySubtotal(category=c, **vals) for c, vals in cat_acc.items()
    ]
    net_totals = SalarySheetCategorySubtotal(
        category="NET TOTAL",
        count=len(preview_rows),
        p_day=round2(sum((r.p_day for r in preview_rows), Decimal("0.00"))),
        basic_da=round2(sum((r.basic_da for r in preview_rows), Decimal("0.00"))),
        gross=round2(sum((r.gross for r in preview_rows), Decimal("0.00"))),
        pf=round2(sum((r.pf for r in preview_rows), Decimal("0.00"))),
        esic=round2(sum((r.esic for r in preview_rows), Decimal("0.00"))),
        pt=round2(sum((r.pt for r in preview_rows), Decimal("0.00"))),
        total_deduc=round2(sum((r.total_deduc for r in preview_rows), Decimal("0.00"))),
        net_pay=round2(sum((r.net_pay for r in preview_rows), Decimal("0.00"))),
    )

    return SalarySheetPreviewResponse(
        company=company,
        file_name=f"Attendance_{display_month.replace(' ', '')}",
        month_year=display_month,
        emthyr=emthyr,
        payment_date=payload.payment_date,
        working_days=work_days_cap,
        total_rows=len(preview_rows),
        matched_count=len(preview_rows),
        unmatched_count=0,
        category_subtotals=category_subtotals,
        net_totals=net_totals,
        pt_slabs=[
            PtSlabBreakdownItem(
                slab=Decimal(str(slab)),
                count=pt_slab_counts[slab],
                amount=pt_slab_amounts[slab],
            )
            for slab in (0, 20, 80, 150, 200)
        ],
        warnings=[],
        rows=preview_rows,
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
        raise AppServiceError(400, "Photo exceeds the maximum allowed size of 2 MB.", "photo")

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
            "File contents do not match the declared image format.",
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
        updated = await db.scalar(
            text(
                """
                UPDATE empmaster
                SET photo_data = :data, photo_mime = :mime
                WHERE ldgno = :ldgno
                RETURNING ldgno
                """
            ),
            {"data": data, "mime": mime, "ldgno": ldgno},
        )
        if updated is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return PhotoStatusResponse(ldgno=ldgno, has_photo=True, photo_mime=mime, size_bytes=len(data))


async def get_employee_photo(db: AsyncSession, ldgno: int) -> tuple[bytes, str]:
    row = (
        await db.execute(
            text("SELECT photo_data, photo_mime FROM empmaster WHERE ldgno = :ldgno"),
            {"ldgno": ldgno},
        )
    ).mappings().first()
    if row is None or not row["photo_data"]:
        raise AppServiceError(404, f"No photo found for employee {ldgno}.")
    return bytes(row["photo_data"]), row["photo_mime"] or "image/jpeg"


async def delete_employee_photo(db: AsyncSession, ldgno: int) -> PhotoStatusResponse:
    async with db.begin():
        updated = await db.scalar(
            text(
                """
                UPDATE empmaster
                SET photo_data = NULL, photo_mime = NULL
                WHERE ldgno = :ldgno
                RETURNING ldgno
                """
            ),
            {"ldgno": ldgno},
        )
        if updated is None:
            raise AppServiceError(404, f"Employee record {ldgno} not found.")
    return PhotoStatusResponse(ldgno=ldgno, has_photo=False, photo_mime=None, size_bytes=0)


def _validate_attachment_payload(
    data: bytes,
    content_type: str | None,
    description: str,
) -> tuple[str, str]:
    cleaned_desc = (description or "").strip()
    if not cleaned_desc:
        raise AppServiceError(400, "Description is required for the document attachment.", "description")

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
    rows = (
        await db.execute(
            text(
                """
                SELECT
                    id, ldgno, uniqid, doc_date, doc_type, description,
                    file_name, mime_type, file_size, created_at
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
    safe_name = Path(file_name or "document").name[:255]
    cleaned_type = (doc_type or "").strip()[:40] or None

    async with db.begin():
        uniqid = await db.scalar(
            text("SELECT uniqid FROM empmaster WHERE ldgno = :ldgno"),
            {"ldgno": ldgno},
        )
        if uniqid is None:
            exists = await db.scalar(
                text("SELECT EXISTS(SELECT 1 FROM empmaster WHERE ldgno = :ldgno)"),
                {"ldgno": ldgno},
            )
            if not exists:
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
                    RETURNING
                        id, ldgno, uniqid, doc_date, doc_type, description,
                        file_name, mime_type, file_size, created_at
                    """
                ),
                {
                    "ldgno": ldgno,
                    "uniqid": uniqid,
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
            text("DELETE FROM emp_attachments WHERE id = :id AND ldgno = :ldgno RETURNING id"),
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
                    COALESCE(e.salaryname, '') AS salaryname,
                    COALESCE(e.pfno, '') AS pfno,
                    COALESCE(e.esino, '') AS esino,
                    COALESCE(NULLIF(BTRIM(e.uanno), ''), e.uan, '') AS uanno,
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
    by_uniqid: dict[str, dict[str, Any]] = {}
    by_ldgno: dict[str, dict[str, Any]] = {}
    by_salaryname: dict[str, list[dict[str, Any]]] = {}
    by_name: dict[str, list[dict[str, Any]]] = {}

    for r in rows:
        item = dict(r)
        pf = (item["pfno"] or "").strip().upper()
        uan = (item["uanno"] or "").strip()
        esi = (item["esino"] or "").strip()
        uid = (item["uniqid"] or "").strip().upper()
        ldg = str(item["ldgno"])
        sn = _norm_emp_name(item["salaryname"])
        nm = _norm_emp_name(item["empname"])
        if pf:
            by_pf[pf] = item
        if uan:
            by_uan[uan] = item
        if esi:
            by_esi[esi] = item
        if uid:
            by_uniqid[uid] = item
        by_ldgno[ldg] = item
        if sn:
            by_salaryname.setdefault(sn, []).append(item)
        if nm:
            by_name.setdefault(nm, []).append(item)

    return {
        "by_pf": by_pf,
        "by_uan": by_uan,
        "by_esi": by_esi,
        "by_uniqid": by_uniqid,
        "by_ldgno": by_ldgno,
        "by_salaryname": by_salaryname,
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
        raise AppServiceError(422, "No salary register rows were detected in the uploaded PDF.", "file")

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
        elif row.employee_name.strip().upper() in maps["by_uniqid"]:
            matched = maps["by_uniqid"][row.employee_name.strip().upper()]
            method = "uniqid"
        elif row.employee_name.strip() in maps["by_ldgno"]:
            matched = maps["by_ldgno"][row.employee_name.strip()]
            method = "ldgno"
        elif name_key and len(maps["by_salaryname"].get(name_key, [])) == 1:
            matched = maps["by_salaryname"][name_key][0]
            method = "salaryname"
        elif name_key and len(maps["by_name"].get(name_key, [])) == 1:
            matched = maps["by_name"][name_key][0]
            method = "name"

        if matched is not None:
            matched_count += 1
            match_status = "matched"
            include = (round2(row.gross) > 0) or (round2(row.p_day) > 0)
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
                inc_amt=row.inc_amt,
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


async def check_existing_salary_import(
    db: AsyncSession,
    month_year: str,
    company_id: int | None = None,
) -> SalaryImportExistingResponse:
    emthyr = _parse_month_label_to_date(month_year)
    cleaned = (month_year or "").strip()
    existing_count = int(
        await db.scalar(
            text(
                """
                SELECT COUNT(*)::INTEGER
                FROM empsalarytrn
                WHERE emthyr = :emthyr
                   OR (:cleaned <> '' AND UPPER(REPLACE(TRIM(emth), ' ', '')) = UPPER(REPLACE(TRIM(:cleaned), ' ', '')))
                """
            ),
            {"emthyr": emthyr, "cleaned": cleaned},
        )
        or 0
    )
    return SalaryImportExistingResponse(
        month_year=cleaned or f"{calendar.month_abbr[emthyr.month]} - {emthyr.year}",
        emthyr=emthyr,
        existing_count=existing_count,
        has_existing=existing_count > 0,
        company_id=company_id,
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
        if payload.replace_existing:
            cleaned_label = payload.month_label.strip()
            await db.execute(
                text(
                    """
                    DELETE FROM empsalarytrn
                    WHERE emthyr = :emthyr
                       OR (:cleaned <> '' AND UPPER(REPLACE(TRIM(emth), ' ', '')) = UPPER(REPLACE(TRIM(:cleaned), ' ', '')))
                    """
                ),
                {"emthyr": payload.emthyr, "cleaned": cleaned_label},
            )

        emp_rows = (
            await db.execute(
                text(
                    "SELECT ldgno, COALESCE(paymode, 'CASH') AS paymode, COALESCE(salarytype, 'FIXED') AS salarytype FROM empmaster"
                )
            )
        ).mappings().all()
        emp_paymodes = {int(r["ldgno"]): str(r["paymode"] or "CASH") for r in emp_rows}
        emp_salarytypes = {int(r["ldgno"]): str(r["salarytype"] or "FIXED") for r in emp_rows}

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
            master_stype = emp_salarytypes.get(ldgno) or getattr(row, "salary_type", "FIXED") or "FIXED"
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
                "eincinst": float(round2(row.inc_amt)),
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
                "salarytype": _normalize_salary_type(master_stype),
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
                            emth = :emth, erate = :erate, eworkdays = :eworkdays,
                            estdwrkdays = :estdwrkdays, esalaryamt = :esalaryamt, eothrs = :eothrs,
                            eotdays = :eotdays, eotamt = :eotamt, totalpay = :totalpay,
                            eptax = :eptax, eesi = :eesi, epf = :epf, pf = :pf, fpf = :fpf,
                            eadvance = :eadvance, eincinst = :eincinst, eloaninst = :eloaninst,
                            epaytype = :epaytype, netsalary = :netsalary, salarytopay = :salarytopay,
                            etds = :etds, payment_date = :payment_date, category = :category,
                            min_wage = :min_wage, act_basic = :act_basic, pf_wages = :pf_wages,
                            esi_wages = :esi_wages, hra = :hra, medi = :medi, convy = :convy,
                            education_all = :education_all, ince_all = :ince_all, wasing = :wasing,
                            total_allow = :total_allow, wf = :wf, fine = :fine, damage = :damage,
                            other_deduc = :other_deduc, total_deduc = :total_deduc,
                            import_source = :import_source, salarytype = :salarytype, imported_at = NOW()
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
                            wf, fine, damage, other_deduc, total_deduc, import_source, salarytype, imported_at
                        ) VALUES (
                            :eldg, :emth, :emthyr, :erate, :eworkdays, :estdwrkdays,
                            :esalaryamt, :eothrs, :eotdays, :eotamt, :totalpay,
                            :eptax, :eesi, :epf, :pf, :fpf, :eadvance, :eincinst, :eloaninst,
                            :epaytype, :netsalary, :salarytopay, :etds,
                            :payment_date, :category, :min_wage, :act_basic, :pf_wages, :esi_wages,
                            :hra, :medi, :convy, :education_all, :ince_all, :wasing, :total_allow,
                            :wf, :fine, :damage, :other_deduc, :total_deduc, :import_source, :salarytype, NOW()
                        )
                        """
                    ),
                    params,
                )
                inserted_count += 1

            imported_ldgno_list.append(ldgno)

            if row.match_method == "manual":
                await db.execute(
                    text(
                        """
                        UPDATE empmaster
                        SET
                            salaryname = CASE WHEN COALESCE(TRIM(salaryname), '') = '' THEN :salaryname ELSE salaryname END,
                            pfno = CASE WHEN COALESCE(TRIM(pfno), '') = '' THEN :pfno ELSE pfno END,
                            esino = CASE WHEN COALESCE(TRIM(esino), '') = '' THEN :esino ELSE esino END,
                            uanno = CASE WHEN COALESCE(TRIM(uanno), '') = '' THEN :uanno ELSE uanno END
                        WHERE ldgno = :ldgno
                        """
                    ),
                    {
                        "ldgno": ldgno,
                        "salaryname": row.employee_name.strip()[:255],
                        "pfno": row.pf_no.strip()[:40],
                        "esino": row.esi_no.strip()[:40],
                        "uanno": row.uan_no.strip()[:32],
                    },
                )

    return SalaryPdfImportResponse(
        month_label=payload.month_label,
        emthyr=payload.emthyr,
        inserted_count=inserted_count,
        updated_count=updated_count,
        skipped_unmatched_count=skipped_unmatched_count,
        imported_ldgno_list=imported_ldgno_list,
    )
