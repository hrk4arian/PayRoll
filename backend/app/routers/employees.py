from datetime import date

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas import (
    AttachmentDeleteResponse,
    AttachmentItem,
    DeleteResponse,
    EmployeeDetailResponse,
    EmployeeListItem,
    EmployeeMetaResponse,
    HealthResponse,
    LedgerBasicInfo,
    LedgerLookupItem,
    NextCodeResponse,
    PfBankResponse,
    PfBankUpdateRequest,
    PhotoStatusResponse,
    SalaryPdfImportRequest,
    SalaryPdfImportResponse,
    SalaryPdfParseResponse,
    UpsertEmployeeRequest,
)
from app.services import employee_service

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
async def health_check(db: AsyncSession = Depends(get_db)) -> HealthResponse:
    ok = await employee_service.check_health(db)
    return HealthResponse(status="ok" if ok else "degraded", database="accounts_db")


@router.get("/employees", response_model=list[EmployeeListItem])
async def list_employees(
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[EmployeeListItem]:
    return await employee_service.list_employees(db, q=q)


@router.get("/employees/next-code", response_model=NextCodeResponse)
async def get_next_employee_code(
    db: AsyncSession = Depends(get_db),
) -> NextCodeResponse:
    return await employee_service.get_next_employee_code(db)


@router.get("/employees/lookup", response_model=list[LedgerLookupItem])
async def lookup_employees(
    mode: str = Query(default="edit"),
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[LedgerLookupItem]:
    return await employee_service.lookup_employees(db, mode=mode, q=q)


@router.get("/employees/meta", response_model=EmployeeMetaResponse)
async def get_employee_meta(db: AsyncSession = Depends(get_db)) -> EmployeeMetaResponse:
    return await employee_service.get_employee_meta(db)


@router.get("/ledgers/salary-codes", response_model=list[LedgerLookupItem])
async def lookup_salary_codes(
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[LedgerLookupItem]:
    return await employee_service.lookup_salary_codes(db, q=q)


@router.get("/ledgers/{ldgno}", response_model=LedgerBasicInfo)
async def get_ledger_basic(
    ldgno: int,
    db: AsyncSession = Depends(get_db),
) -> LedgerBasicInfo:
    return await employee_service.get_ledger_basic(db, ldgno)


@router.post(
    "/employees",
    response_model=EmployeeDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_employee(
    payload: UpsertEmployeeRequest,
    db: AsyncSession = Depends(get_db),
) -> EmployeeDetailResponse:
    return await employee_service.upsert_employee(db, payload.ldgno, payload, is_create=True)


@router.get("/employees/{ldgno}", response_model=EmployeeDetailResponse)
async def get_employee_detail(
    ldgno: int,
    db: AsyncSession = Depends(get_db),
) -> EmployeeDetailResponse:
    return await employee_service.fetch_employee_detail(db, ldgno)


@router.put("/employees/{ldgno}", response_model=EmployeeDetailResponse)
async def update_employee(
    ldgno: int,
    payload: UpsertEmployeeRequest,
    db: AsyncSession = Depends(get_db),
) -> EmployeeDetailResponse:
    return await employee_service.upsert_employee(db, ldgno, payload, is_create=False)


@router.delete("/employees/{ldgno}", response_model=DeleteResponse)
async def delete_employee(
    ldgno: int,
    db: AsyncSession = Depends(get_db),
) -> DeleteResponse:
    return await employee_service.delete_employee(db, ldgno)


@router.get("/employees/{ldgno}/pf-bank", response_model=PfBankResponse)
async def get_pf_bank(
    ldgno: int,
    db: AsyncSession = Depends(get_db),
) -> PfBankResponse:
    return await employee_service.get_pf_bank(db, ldgno)


@router.put("/employees/{ldgno}/pf-bank", response_model=PfBankResponse)
async def update_pf_bank(
    ldgno: int,
    payload: PfBankUpdateRequest,
    db: AsyncSession = Depends(get_db),
) -> PfBankResponse:
    return await employee_service.update_pf_bank(db, ldgno, payload)


async def _handle_photo_upload(
    ldgno: int,
    file: UploadFile,
    db: AsyncSession,
) -> PhotoStatusResponse:
    data = await file.read(employee_service.MAX_PHOTO_BYTES + 1)
    return await employee_service.upload_employee_photo(db, ldgno, data, file.content_type)


@router.post("/employees/{ldgno}/photo", response_model=PhotoStatusResponse)
async def upload_employee_photo_post(
    ldgno: int,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> PhotoStatusResponse:
    return await _handle_photo_upload(ldgno, file, db)


@router.put("/employees/{ldgno}/photo", response_model=PhotoStatusResponse)
async def upload_employee_photo_put(
    ldgno: int,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> PhotoStatusResponse:
    return await _handle_photo_upload(ldgno, file, db)


@router.get("/employees/{ldgno}/photo")
async def get_employee_photo(
    ldgno: int,
    db: AsyncSession = Depends(get_db),
) -> Response:
    data, mime = await employee_service.get_employee_photo(db, ldgno)
    return Response(
        content=data,
        media_type=mime,
        headers={
            "Cache-Control": "no-store, max-age=0",
            "Content-Disposition": f'inline; filename="emp-{ldgno}-photo"',
        },
    )


@router.delete("/employees/{ldgno}/photo", response_model=PhotoStatusResponse)
async def delete_employee_photo(
    ldgno: int,
    db: AsyncSession = Depends(get_db),
) -> PhotoStatusResponse:
    return await employee_service.delete_employee_photo(db, ldgno)


@router.get("/employees/{ldgno}/attachments", response_model=list[AttachmentItem])
async def list_attachments(
    ldgno: int,
    db: AsyncSession = Depends(get_db),
) -> list[AttachmentItem]:
    return await employee_service.list_attachments(db, ldgno)


@router.post(
    "/employees/{ldgno}/attachments",
    response_model=AttachmentItem,
    status_code=status.HTTP_201_CREATED,
)
async def upload_attachment(
    ldgno: int,
    doc_date: date = Form(...),
    description: str = Form(...),
    doc_type: str | None = Form(default=None),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> AttachmentItem:
    data = await file.read()
    return await employee_service.create_attachment(
        db,
        ldgno=ldgno,
        file_name=file.filename,
        content_type=file.content_type,
        data=data,
        doc_date=doc_date,
        description=description,
        doc_type=doc_type,
    )


@router.get("/employees/{ldgno}/attachments/{attachment_id}/download")
async def download_attachment(
    ldgno: int,
    attachment_id: int,
    download: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
) -> Response:
    data, mime, file_name = await employee_service.download_attachment(db, ldgno, attachment_id)
    disposition = "attachment" if download else "inline"
    safe_name = file_name.replace('"', "")
    return Response(
        content=data,
        media_type=mime,
        headers={
            "Content-Disposition": f'{disposition}; filename="{safe_name}"',
            "Access-Control-Expose-Headers": "Content-Disposition",
            "Cache-Control": "no-store, max-age=0",
        },
    )


@router.delete(
    "/employees/{ldgno}/attachments/{attachment_id}",
    response_model=AttachmentDeleteResponse,
)
async def delete_attachment(
    ldgno: int,
    attachment_id: int,
    db: AsyncSession = Depends(get_db),
) -> AttachmentDeleteResponse:
    return await employee_service.delete_attachment(db, ldgno, attachment_id)


@router.post("/salary/parse-pdf", response_model=SalaryPdfParseResponse)
async def parse_salary_pdf_endpoint(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> SalaryPdfParseResponse:
    data = await file.read()
    return await employee_service.parse_salary_pdf(
        db,
        file_name=file.filename,
        content_type=file.content_type,
        data=data,
    )


@router.post("/salary/import-pdf", response_model=SalaryPdfImportResponse)
async def import_salary_pdf_endpoint(
    payload: SalaryPdfImportRequest,
    db: AsyncSession = Depends(get_db),
) -> SalaryPdfImportResponse:
    return await employee_service.import_salary_pdf_rows(db, payload)
