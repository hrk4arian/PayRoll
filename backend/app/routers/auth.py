"""Authentication and Administrator User Management routes."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    ALL_MODULES,
    create_access_token,
    get_current_user,
    hash_password,
    require_admin,
    row_to_user_out,
    verify_password,
)
from app.database import get_db
from app.schemas import (
    ChangeCredentialsRequest,
    DeleteResponse,
    LoginRequest,
    LoginResponse,
    PayrollUserCreateRequest,
    PayrollUserOut,
    PayrollUserUpdateRequest,
)

router = APIRouter()


def _sanitize_modules(mods: list[str] | None, is_admin: bool) -> list[str]:
    if is_admin:
        return list(ALL_MODULES)
    valid = [m for m in (mods or []) if m in ALL_MODULES]
    return valid or ["employee_details"]


@router.post("/auth/login", response_model=LoginResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)) -> LoginResponse:
    uname = (payload.username or "").strip()
    if not uname or not payload.password:
        raise HTTPException(status_code=400, detail="Username and password are required.")

    row = (
        await db.execute(
            text(
                """
                SELECT id, username, full_name, password_hash, is_admin, is_active,
                       can_view, can_modify, can_delete,
                       can_view_salary, can_view_rates, allowed_modules,
                       created_at, updated_at
                FROM payroll_users
                WHERE LOWER(username) = LOWER(:uname)
                LIMIT 1
                """
            ),
            {"uname": uname},
        )
    ).mappings().first()

    if row is None or not verify_password(payload.password, str(row["password_hash"])):
        raise HTTPException(status_code=401, detail="Invalid username or password.")
    if not bool(row["is_active"]):
        raise HTTPException(status_code=403, detail="This user account is disabled.")

    user = row_to_user_out(row)
    token = create_access_token(user.id, user.username)
    return LoginResponse(token=token, user=user)


@router.get("/auth/me", response_model=PayrollUserOut)
async def get_me(user: PayrollUserOut = Depends(get_current_user)) -> PayrollUserOut:
    return user


@router.post("/auth/change-credentials", response_model=LoginResponse)
async def change_credentials(
    payload: ChangeCredentialsRequest,
    user: PayrollUserOut = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    row = (
        await db.execute(
            text("SELECT id, username, password_hash FROM payroll_users WHERE id = :id"),
            {"id": user.id},
        )
    ).mappings().first()
    if row is None or not verify_password(payload.current_password, str(row["password_hash"])):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")

    next_username = (payload.new_username or "").strip()[:100] or str(row["username"])
    next_hash = (
        hash_password(payload.new_password)
        if (payload.new_password and payload.new_password.strip())
        else str(row["password_hash"])
    )
    if next_username.lower() != str(row["username"]).lower():
        if not user.is_admin:
            raise HTTPException(status_code=403, detail="Only administrators can change usernames.")
        dup = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM payroll_users WHERE LOWER(username) = LOWER(:u) AND id <> :id)"),
            {"u": next_username, "id": user.id},
        )
        if dup:
            raise HTTPException(status_code=409, detail=f"Username '{next_username}' is already taken.")

    updated = (
        await db.execute(
            text(
                """
                UPDATE payroll_users
                SET username = :username, password_hash = :password_hash, updated_at = NOW()
                WHERE id = :id
                RETURNING id, username, full_name, is_admin, is_active,
                          can_view, can_modify, can_delete,
                          can_view_salary, can_view_rates, allowed_modules,
                          created_at, updated_at
                """
            ),
            {"id": user.id, "username": next_username, "password_hash": next_hash},
        )
    ).mappings().first()
    await db.commit()

    out_user = row_to_user_out(updated)
    token = create_access_token(out_user.id, out_user.username)
    return LoginResponse(token=token, user=out_user)


@router.get("/users", response_model=list[PayrollUserOut])
async def list_users(
    _admin: PayrollUserOut = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[PayrollUserOut]:
    rows = (
        await db.execute(
            text(
                """
                SELECT id, username, full_name, is_admin, is_active,
                       can_view, can_modify, can_delete,
                       can_view_salary, can_view_rates, allowed_modules,
                       created_at, updated_at
                FROM payroll_users
                ORDER BY is_admin DESC, id ASC
                """
            )
        )
    ).mappings().all()
    return [row_to_user_out(r) for r in rows]


@router.post("/users", response_model=PayrollUserOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: PayrollUserCreateRequest,
    _admin: PayrollUserOut = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> PayrollUserOut:
    uname = (payload.username or "").strip()[:100]
    if not uname:
        raise HTTPException(status_code=400, detail="Username is required.")
    if not payload.password or not payload.password.strip():
        raise HTTPException(status_code=400, detail="Password is required.")

    mods = _sanitize_modules(payload.allowed_modules, payload.is_admin)
    dup = await db.scalar(
        text("SELECT EXISTS(SELECT 1 FROM payroll_users WHERE LOWER(username) = LOWER(:u))"),
        {"u": uname},
    )
    if dup:
        raise HTTPException(status_code=409, detail=f"Username '{uname}' already exists.")
    row = (
        await db.execute(
            text(
                """
                INSERT INTO payroll_users (
                    username, full_name, password_hash, is_admin, is_active,
                    can_view, can_modify, can_delete, can_view_salary, can_view_rates,
                    allowed_modules
                ) VALUES (
                    :username, :full_name, :password_hash, :is_admin, :is_active,
                    :can_view, :can_modify, :can_delete, :can_view_salary, :can_view_rates,
                    CAST(:allowed_modules AS JSONB)
                )
                RETURNING id, username, full_name, is_admin, is_active,
                          can_view, can_modify, can_delete,
                          can_view_salary, can_view_rates, allowed_modules,
                          created_at, updated_at
                """
            ),
            {
                "username": uname,
                "full_name": (payload.full_name or "").strip()[:150],
                "password_hash": hash_password(payload.password),
                "is_admin": bool(payload.is_admin),
                "is_active": bool(payload.is_active),
                "can_view": True if payload.is_admin else bool(payload.can_view),
                "can_modify": True if payload.is_admin else bool(payload.can_modify),
                "can_delete": True if payload.is_admin else bool(payload.can_delete),
                "can_view_salary": True if payload.is_admin else bool(payload.can_view_salary),
                "can_view_rates": True if payload.is_admin else bool(payload.can_view_rates),
                "allowed_modules": json.dumps(mods),
            },
        )
    ).mappings().first()
    await db.commit()
    return row_to_user_out(row)


@router.put("/users/{user_id}", response_model=PayrollUserOut)
async def update_user(
    user_id: int,
    payload: PayrollUserUpdateRequest,
    _admin: PayrollUserOut = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> PayrollUserOut:
    existing = (
        await db.execute(
            text("SELECT id, username, password_hash FROM payroll_users WHERE id = :id"),
            {"id": user_id},
        )
    ).mappings().first()
    if existing is None:
        raise HTTPException(status_code=404, detail=f"User {user_id} not found.")

    next_uname = (payload.username or "").strip()[:100] or str(existing["username"])
    if next_uname.lower() != str(existing["username"]).lower():
        dup = await db.scalar(
            text("SELECT EXISTS(SELECT 1 FROM payroll_users WHERE LOWER(username) = LOWER(:u) AND id <> :id)"),
            {"u": next_uname, "id": user_id},
        )
        if dup:
            raise HTTPException(status_code=409, detail=f"Username '{next_uname}' already exists.")

    next_hash = (
        hash_password(payload.password)
        if (payload.password and payload.password.strip())
        else str(existing["password_hash"])
    )
    mods = _sanitize_modules(payload.allowed_modules, payload.is_admin)

    row = (
        await db.execute(
            text(
                """
                UPDATE payroll_users SET
                    username        = :username,
                    full_name       = :full_name,
                    password_hash   = :password_hash,
                    is_admin        = :is_admin,
                    is_active       = :is_active,
                    can_view        = :can_view,
                    can_modify      = :can_modify,
                    can_delete      = :can_delete,
                    can_view_salary = :can_view_salary,
                    can_view_rates  = :can_view_rates,
                    allowed_modules = CAST(:allowed_modules AS JSONB),
                    updated_at      = NOW()
                WHERE id = :id
                RETURNING id, username, full_name, is_admin, is_active,
                          can_view, can_modify, can_delete,
                          can_view_salary, can_view_rates, allowed_modules,
                          created_at, updated_at
                """
            ),
            {
                "id": user_id,
                "username": next_uname,
                "full_name": (payload.full_name or "").strip()[:150],
                "password_hash": next_hash,
                "is_admin": bool(payload.is_admin),
                "is_active": bool(payload.is_active),
                "can_view": True if payload.is_admin else bool(payload.can_view),
                "can_modify": True if payload.is_admin else bool(payload.can_modify),
                "can_delete": True if payload.is_admin else bool(payload.can_delete),
                "can_view_salary": True if payload.is_admin else bool(payload.can_view_salary),
                "can_view_rates": True if payload.is_admin else bool(payload.can_view_rates),
                "allowed_modules": json.dumps(mods),
            },
        )
    ).mappings().first()
    await db.commit()
    return row_to_user_out(row)


@router.delete("/users/{user_id}", response_model=DeleteResponse)
async def delete_user(
    user_id: int,
    admin: PayrollUserOut = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> DeleteResponse:
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own logged-in administrator account.")
    target = (
        await db.execute(text("SELECT id, is_admin FROM payroll_users WHERE id = :id"), {"id": user_id})
    ).mappings().first()
    if target is None:
        raise HTTPException(status_code=404, detail=f"User {user_id} not found.")
    if bool(target["is_admin"]):
        admin_cnt = int(
            await db.scalar(text("SELECT COUNT(*)::INTEGER FROM payroll_users WHERE is_admin = TRUE")) or 0
        )
        if admin_cnt <= 1:
            raise HTTPException(status_code=400, detail="Cannot delete the last administrator account.")
    await db.execute(text("DELETE FROM payroll_users WHERE id = :id"), {"id": user_id})
    await db.commit()
    return DeleteResponse(deleted=True, ldgno=user_id)
