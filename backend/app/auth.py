"""Authentication, session tokens, password hashing, and RBAC enforcement."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import AsyncSessionLocal
from app.schemas import PayrollUserOut

ALL_MODULES: list[str] = [
    "employee_details",
    "salary_details",
    "daily_attendance",
    "item_job_rates",
    "monthly_slips",
    "statutory_reports",
    "wage_register",
    "company_profile",
]

AUTH_SECRET = os.getenv("PAYROLL_AUTH_SECRET", "payroll-erp-local-secret-key-2026")
TOKEN_TTL_SECONDS = 7 * 24 * 3600

SALARY_REDACT_KEYS: set[str] = {
    "salaryamt",
    "hra",
    "ca",
    "ea",
    "total_salary",
    "tds_amt",
    "perbonus",
    "fuelallowance",
    "loaninstpb",
    "loaninst",
    "esalaryamt",
    "eotamt",
    "totalpay",
    "eptax",
    "eesi",
    "epf",
    "pf",
    "fpf",
    "eadvance",
    "eincinst",
    "eloaninst",
    "eloanamt",
    "enetloanamt",
    "emedamt",
    "etotmedamt",
    "enetmedamt",
    "netsalary",
    "salarytopay",
    "etds",
    "min_wage",
    "act_basic",
    "pf_wages",
    "esi_wages",
    "medi",
    "convy",
    "education",
    "education_all",
    "ince_all",
    "wasing",
    "total_allow",
    "wf",
    "fine",
    "damage",
    "other_deduc",
    "total_deduc",
    "basic_da",
    "ot_amt",
    "gross",
    "esi",
    "pt",
    "advance",
    "loan",
    "it",
    "net_pay",
    "total_deduction",
    "net_salary",
    "cl_loan",
    "day_earning",
    "ot_earning",
    "piece_earning",
    "total_piece_earning",
    "total_pf_wages",
    "total_pf_12",
    "total_367",
    "total_833",
    "salary_without_pf",
    "ac_1_emp_12",
    "ac_1_er_367",
    "ac_10_pension_833",
    "ac_2_admin_050",
    "ac_21_edli_050",
    "total_challan",
    "total_esi_wages",
    "employee_075",
    "employer_325",
    "total_esic",
    "total_gross",
    "total_pt",
    "pf_total",
    "pf_367",
    "pension_833",
    "employee_share_075",
}

RATE_REDACT_KEYS: set[str] = {
    "rate",
    "daily_rate",
    "hrarate",
    "carate",
    "earate",
    "grossrate",
    "erate",
    "rate_per_piece",
    "master_rate",
    "effective_rate",
    "amount",
    "day_earning",
    "ot_earning",
    "piece_earning",
    "total_piece_earning",
}


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    iterations = 200_000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2_sha256${iterations}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        parts = stored_hash.split("$")
        if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
            return False
        iterations = int(parts[1])
        salt = bytes.fromhex(parts[2])
        expected = bytes.fromhex(parts[3])
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(txt: str) -> bytes:
    pad = "=" * ((4 - len(txt) % 4) % 4)
    return base64.urlsafe_b64decode(txt + pad)


def create_access_token(user_id: int, username: str) -> str:
    now = int(time.time())
    payload = {"uid": user_id, "username": username, "iat": now, "exp": now + TOKEN_TTL_SECONDS}
    body = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(AUTH_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        body, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(AUTH_SECRET.encode("utf-8"), body.encode("ascii"), hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_decode(sig_b64), expected_sig):
            raise ValueError("Invalid token signature")
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            raise ValueError("Token expired")
        return payload
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token.",
        ) from exc


def row_to_user_out(row: Any) -> PayrollUserOut:
    mods = row["allowed_modules"]
    if isinstance(mods, str):
        try:
            mods = json.loads(mods)
        except Exception:
            mods = []
    if not isinstance(mods, list):
        mods = []
    return PayrollUserOut(
        id=int(row["id"]),
        username=str(row["username"]),
        full_name=str(row["full_name"] or ""),
        is_admin=bool(row["is_admin"]),
        is_active=bool(row["is_active"]),
        can_view=bool(row["can_view"]),
        can_modify=bool(row["can_modify"]),
        can_delete=bool(row["can_delete"]),
        can_view_salary=bool(row["can_view_salary"]),
        can_view_rates=bool(row["can_view_rates"]),
        allowed_modules=[str(m) for m in mods],
        created_at=row.get("created_at"),
        updated_at=row.get("updated_at"),
    )


async def get_current_user(
    request: Request,
) -> PayrollUserOut:
    auth_header = request.headers.get("Authorization") or ""
    token = ""
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
    elif request.query_params.get("token"):
        token = request.query_params.get("token", "").strip()

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in.",
        )

    payload = decode_access_token(token)
    uid = int(payload.get("uid", 0))
    async with AsyncSessionLocal() as auth_db:
        row = (
            await auth_db.execute(
                text(
                    """
                    SELECT id, username, full_name, is_admin, is_active,
                           can_view, can_modify, can_delete,
                           can_view_salary, can_view_rates, allowed_modules,
                           created_at, updated_at
                    FROM payroll_users
                    WHERE id = :uid
                    """
                ),
                {"uid": uid},
            )
        ).mappings().first()

    if row is None or not bool(row["is_active"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or no longer exists.",
        )

    user = row_to_user_out(row)
    request.state.payroll_user = user
    return user


def _required_module_for_path(path: str, method: str) -> str | None:
    if path.startswith("/api/payroll/items") or path.startswith("/api/payroll/job-rates"):
        if method == "GET":
            return None  # needed by attendance/employee dropdowns
        return "item_job_rates"
    if path.startswith("/api/payroll/attendance/push-to-salary-preview"):
        return "daily_attendance"
    if path.startswith("/api/payroll/attendance") or path.startswith("/api/payroll/piece-work"):
        return "daily_attendance"
    if path.startswith("/api/payroll/salary-slips"):
        return "monthly_slips"
    if path.startswith("/api/payroll/reports/statutory"):
        return "statutory_reports"
    if path.startswith("/api/payroll/salary-sheet"):
        return "wage_register"
    if path.startswith("/api/payroll/companies"):
        if method == "GET":
            return None  # header company switcher
        return "company_profile"
    if path.startswith("/api/payroll/salary") or path.startswith("/api/payroll/salary-import"):
        return "salary_details"
    if path.startswith("/api/payroll/employees") or path.startswith("/api/payroll/ledger"):
        return None  # employee_details or shared lookup
    return None


async def enforce_payroll_rbac(
    request: Request,
    user: PayrollUserOut = Depends(get_current_user),
) -> PayrollUserOut:
    if request.url.path == "/api/payroll/health":
        return user

    method = request.method.upper()
    if not user.is_admin:
        if method == "GET" and not user.can_view:
            raise HTTPException(status_code=403, detail="View permission is disabled for this user.")
        if method in ("POST", "PUT", "PATCH") and not user.can_modify:
            raise HTTPException(status_code=403, detail="Modify permission is disabled for this user.")
        if method == "DELETE" and not user.can_delete:
            raise HTTPException(status_code=403, detail="Delete permission is disabled for this user.")

        req_mod = _required_module_for_path(request.url.path, method)
        if req_mod and req_mod not in user.allowed_modules:
            raise HTTPException(
                status_code=403,
                detail=f"Access to module '{req_mod}' is not enabled for this user.",
            )

    return user


async def require_admin(user: PayrollUserOut = Depends(get_current_user)) -> PayrollUserOut:
    if not user.is_admin:
        raise HTTPException(status_code=403, detail="Administrator privileges required.")
    return user


def redact_payload(obj: Any, redact_keys: set[str]) -> Any:
    if isinstance(obj, list):
        return [redact_payload(item, redact_keys) for item in obj]
    if isinstance(obj, dict):
        out: dict[str, Any] = {}
        for k, v in obj.items():
            if k in redact_keys and isinstance(v, (int, float)):
                out[k] = 0.0
            else:
                out[k] = redact_payload(v, redact_keys)
        return out
    return obj
