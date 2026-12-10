import logging
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import enforce_payroll_rbac
from app.database import get_db
from app.schemas import (
    AttachmentDeleteResponse,
    AttachmentItem,
    AttendanceInitMonthRequest,
    AttendanceInitMonthResponse,
    AttendanceMatrixResponse,
    AttendanceMatrixSaveRequest,
    AttendanceMatrixSaveResponse,
    AttendanceSavedMonthsResponse,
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
    DeleteResponse,
    EmployeeDetailResponse,
    EmployeeJobRatesAssignRequest,
    EmployeeJobRatesAssignResponse,
    EmployeeListItem,
    EmployeeMetaResponse,
    HealthResponse,
    ItemMasterItem,
    ItemMasterPayload,
    JobRateItem,
    JobRatePayload,
    LedgerBasicInfo,
    LedgerLookupItem,
    MapPdfEmployeeRequest,
    MapPdfEmployeeResponse,
    NextCodeResponse,
    PfBankResponse,
    PfBankUpdateRequest,
    PhotoStatusResponse,
    PieceWorkMonthlyGridResponse,
    PieceWorkMonthlyGridSaveRequest,
    PieceWorkMonthlyGridSaveResponse,
    PushAttendanceToSalaryRequest,
    QuickAddPdfEmployeeRequest,
    SalaryImportExistingResponse,
    SalaryPdfImportRequest,
    SalaryPdfImportResponse,
    SalaryPdfParseResponse,
    SalarySheetCommitRequest,
    SalarySheetCommitResponse,
    SalarySheetPreviewResponse,
    SalarySlipListResponse,
    StatutoryReportResponse,
    UpsertEmployeeRequest,
)
from app.services import employee_service

router = APIRouter(dependencies=[Depends(enforce_payroll_rbac)])
logger = logging.getLogger(__name__)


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


@router.get("/salary-import/check-existing", response_model=SalaryImportExistingResponse)
async def check_existing_salary_import_endpoint(
    month_year: str = Query(..., min_length=1),
    company_id: int | None = Query(None),
    db: AsyncSession = Depends(get_db),
) -> SalaryImportExistingResponse:
    return await employee_service.check_existing_salary_import(
        db, month_year=month_year, company_id=company_id
    )


@router.post("/salary/parse-pdf", response_model=SalaryPdfParseResponse)
async def parse_salary_pdf_endpoint(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
) -> SalaryPdfParseResponse:
    try:
        data = await file.read()
        return await employee_service.parse_salary_pdf(
            db,
            file_name=file.filename,
            content_type=file.content_type,
            data=data,
        )
    except employee_service.AppServiceError:
        raise
    except Exception as exc:
        logger.exception("Unexpected error parsing salary PDF %s", file.filename)
        return JSONResponse(
            status_code=500,
            content={"error": f"Failed to parse salary PDF: {exc}"},
        )


@router.post("/salary/import-pdf", response_model=SalaryPdfImportResponse)
async def import_salary_pdf_endpoint(
    payload: SalaryPdfImportRequest,
    db: AsyncSession = Depends(get_db),
) -> SalaryPdfImportResponse:
    try:
        return await employee_service.import_salary_pdf_rows(db, payload)
    except employee_service.AppServiceError:
        raise
    except Exception as exc:
        logger.exception("Unexpected error importing salary PDF %s", payload.file_name)
        return JSONResponse(
            status_code=500,
            content={"error": f"Failed to import salary PDF: {exc}"},
        )


@router.post("/salary/map-employee", response_model=MapPdfEmployeeResponse)
async def map_pdf_employee_endpoint(
    payload: MapPdfEmployeeRequest,
    db: AsyncSession = Depends(get_db),
) -> MapPdfEmployeeResponse:
    return await employee_service.map_pdf_employee(db, payload)


@router.post(
    "/salary/quick-add-employee",
    response_model=EmployeeDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def quick_add_employee_endpoint(
    payload: QuickAddPdfEmployeeRequest,
    db: AsyncSession = Depends(get_db),
) -> EmployeeDetailResponse:
    return await employee_service.quick_add_employee_from_pdf(db, payload)


@router.post(
    "/salary/bulk-quick-add-employees",
    response_model=BulkQuickAddPdfEmployeesResponse,
    status_code=status.HTTP_201_CREATED,
)
async def bulk_quick_add_employees_endpoint(
    payload: BulkQuickAddPdfEmployeesRequest,
    db: AsyncSession = Depends(get_db),
) -> BulkQuickAddPdfEmployeesResponse:
    return await employee_service.bulk_quick_add_employees_from_pdf(db, payload)


@router.get("/companies", response_model=CompanyProfileListResponse)
async def list_companies_endpoint(
    db: AsyncSession = Depends(get_db),
) -> CompanyProfileListResponse:
    return await employee_service.list_companies(db)


@router.post(
    "/companies",
    response_model=CompanyProfileItem,
    status_code=status.HTTP_201_CREATED,
)
async def create_company_endpoint(
    payload: CompanyProfilePayload,
    db: AsyncSession = Depends(get_db),
) -> CompanyProfileItem:
    return await employee_service.create_company(db, payload)


@router.put("/companies/{company_id}", response_model=CompanyProfileItem)
async def update_company_endpoint(
    company_id: int,
    payload: CompanyProfilePayload,
    db: AsyncSession = Depends(get_db),
) -> CompanyProfileItem:
    return await employee_service.update_company(db, company_id, payload)


@router.post("/companies/{company_id}/activate", response_model=CompanyProfileItem)
async def activate_company_endpoint(
    company_id: int,
    db: AsyncSession = Depends(get_db),
) -> CompanyProfileItem:
    return await employee_service.activate_company(db, company_id)


@router.get("/salary-slips", response_model=SalarySlipListResponse)
async def list_salary_slips_endpoint(
    month_year: str | None = Query(default=None),
    uniqid: str | None = Query(default=None),
    ldgno: int | None = Query(default=None),
    company_id: int | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> SalarySlipListResponse:
    return await employee_service.get_salary_slips(
        db,
        month_year=month_year,
        uniqid=uniqid,
        ldgno=ldgno,
        company_id=company_id,
    )


@router.get("/reports/statutory", response_model=StatutoryReportResponse)
async def get_statutory_report_endpoint(
    month_year: str | None = Query(default=None),
    company_id: int | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> StatutoryReportResponse:
    return await employee_service.get_statutory_report(
        db,
        month_year=month_year,
        company_id=company_id,
    )


@router.post("/salary-sheet/preview", response_model=SalarySheetPreviewResponse)
async def preview_salary_sheet_endpoint(
    file: UploadFile = File(...),
    month_year: str = Form("Oct - 2026"),
    payment_date: date | None = Form(default=None),
    working_days: Decimal = Form(default=Decimal("27.00")),
    company_id: int | None = Form(default=None),
    db: AsyncSession = Depends(get_db),
) -> SalarySheetPreviewResponse:
    data = await file.read()
    return await employee_service.preview_salary_sheet(
        db,
        file_name=file.filename,
        data=data,
        month_year=month_year,
        payment_date=payment_date,
        working_days=working_days,
        company_id=company_id,
    )


@router.post("/salary-sheet/commit", response_model=SalarySheetCommitResponse)
async def commit_salary_sheet_endpoint(
    payload: SalarySheetCommitRequest,
    db: AsyncSession = Depends(get_db),
) -> SalarySheetCommitResponse:
    return await employee_service.commit_salary_sheet(db, payload)


# ---------------------------------------------------------------------------
# Item & Job Rate Master Endpoints
# ---------------------------------------------------------------------------

@router.get("/items", response_model=list[ItemMasterItem])
async def list_items_endpoint(
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[ItemMasterItem]:
    return await employee_service.list_items(db, q=q)


@router.post("/items", response_model=ItemMasterItem, status_code=status.HTTP_201_CREATED)
async def create_item_endpoint(
    payload: ItemMasterPayload,
    db: AsyncSession = Depends(get_db),
) -> ItemMasterItem:
    return await employee_service.create_item(db, payload)


@router.put("/items/{item_id}", response_model=ItemMasterItem)
async def update_item_endpoint(
    item_id: int,
    payload: ItemMasterPayload,
    db: AsyncSession = Depends(get_db),
) -> ItemMasterItem:
    return await employee_service.update_item(db, item_id, payload)


@router.delete("/items/{item_id}", response_model=DeleteResponse)
async def delete_item_endpoint(
    item_id: int,
    db: AsyncSession = Depends(get_db),
) -> DeleteResponse:
    return await employee_service.delete_item(db, item_id)


@router.get("/job-rates", response_model=list[JobRateItem])
async def list_job_rates_endpoint(
    item_id: int | None = Query(default=None),
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[JobRateItem]:
    return await employee_service.list_job_rates(db, item_id=item_id, q=q)


@router.post("/job-rates", response_model=JobRateItem, status_code=status.HTTP_201_CREATED)
async def create_job_rate_endpoint(
    payload: JobRatePayload,
    db: AsyncSession = Depends(get_db),
) -> JobRateItem:
    return await employee_service.create_job_rate(db, payload)


@router.put("/job-rates/{job_rate_id}", response_model=JobRateItem)
async def update_job_rate_endpoint(
    job_rate_id: int,
    payload: JobRatePayload,
    db: AsyncSession = Depends(get_db),
) -> JobRateItem:
    return await employee_service.update_job_rate(db, job_rate_id, payload)


@router.delete("/job-rates/{job_rate_id}", response_model=DeleteResponse)
async def delete_job_rate_endpoint(
    job_rate_id: int,
    db: AsyncSession = Depends(get_db),
) -> DeleteResponse:
    return await employee_service.delete_job_rate(db, job_rate_id)


@router.put("/employees/{uniqid}/job-rates", response_model=EmployeeJobRatesAssignResponse)
async def assign_employee_job_rates_endpoint(
    uniqid: str,
    payload: EmployeeJobRatesAssignRequest,
    db: AsyncSession = Depends(get_db),
) -> EmployeeJobRatesAssignResponse:
    return await employee_service.assign_employee_job_rates(db, uniqid, payload)


# ---------------------------------------------------------------------------
# Daily Attendance & Piece-Rate Work Endpoints
# ---------------------------------------------------------------------------

@router.get("/attendance/saved-months", response_model=AttendanceSavedMonthsResponse)
async def get_saved_attendance_months_endpoint(
    company_id: int | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> AttendanceSavedMonthsResponse:
    return await employee_service.get_saved_attendance_months(db, company_id=company_id)


@router.post("/attendance/init-month", response_model=AttendanceInitMonthResponse)
async def init_attendance_month_endpoint(
    payload: AttendanceInitMonthRequest,
    db: AsyncSession = Depends(get_db),
) -> AttendanceInitMonthResponse:
    return await employee_service.init_attendance_month(db, payload)


@router.get("/attendance/matrix", response_model=AttendanceMatrixResponse)
async def get_attendance_matrix_endpoint(
    month_year: str = Query("Oct-2026"),
    company_id: int | None = Query(default=None),
    overtime_or_contract: bool = Query(default=False),
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> AttendanceMatrixResponse:
    return await employee_service.get_attendance_matrix(
        db,
        month_year=month_year,
        company_id=company_id,
        overtime_or_contract=overtime_or_contract,
        q=q,
    )


@router.post("/attendance/matrix", response_model=AttendanceMatrixSaveResponse)
async def save_attendance_matrix_endpoint(
    payload: AttendanceMatrixSaveRequest,
    db: AsyncSession = Depends(get_db),
) -> AttendanceMatrixSaveResponse:
    return await employee_service.save_attendance_matrix(db, payload)


@router.get("/attendance/entry", response_model=DailyAttendanceEntryResponse)
async def get_daily_attendance_entry_endpoint(
    uniqid: str = Query(...),
    att_date: date = Query(...),
    db: AsyncSession = Depends(get_db),
) -> DailyAttendanceEntryResponse:
    return await employee_service.get_daily_attendance_entry(db, uniqid=uniqid, att_date=att_date)


@router.post("/attendance/entry", response_model=DailyAttendanceEntryResponse)
async def save_daily_attendance_entry_endpoint(
    payload: DailyAttendanceEntrySaveRequest,
    db: AsyncSession = Depends(get_db),
) -> DailyAttendanceEntryResponse:
    return await employee_service.save_daily_attendance_entry(db, payload)


@router.get("/attendance/day-detail", response_model=DailyAttendanceDayDetailResponse)
async def get_daily_attendance_day_detail_endpoint(
    att_date: date = Query(...),
    company_id: int | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> DailyAttendanceDayDetailResponse:
    return await employee_service.get_daily_attendance_day_detail(db, att_date=att_date, company_id=company_id)


@router.post("/attendance/day-detail", response_model=DailyAttendanceDayDetailSaveResponse)
async def save_daily_attendance_day_detail_endpoint(
    payload: DailyAttendanceDayDetailSaveRequest,
    db: AsyncSession = Depends(get_db),
) -> DailyAttendanceDayDetailSaveResponse:
    return await employee_service.save_daily_attendance_day_detail(db, payload)


@router.get("/piece-work/monthly-grid", response_model=PieceWorkMonthlyGridResponse)
async def get_piece_work_monthly_grid_endpoint(
    uniqid: str = Query(...),
    month_year: str = Query("Dec-2026"),
    db: AsyncSession = Depends(get_db),
) -> PieceWorkMonthlyGridResponse:
    return await employee_service.get_piece_work_monthly_grid(
        db,
        uniqid=uniqid,
        month_year=month_year,
    )


@router.post("/piece-work/monthly-grid", response_model=PieceWorkMonthlyGridSaveResponse)
async def save_piece_work_monthly_grid_endpoint(
    payload: PieceWorkMonthlyGridSaveRequest,
    db: AsyncSession = Depends(get_db),
) -> PieceWorkMonthlyGridSaveResponse:
    return await employee_service.save_piece_work_monthly_grid(db, payload)


@router.post("/attendance/push-to-salary-preview", response_model=SalarySheetPreviewResponse)
async def push_attendance_to_salary_preview_endpoint(
    payload: PushAttendanceToSalaryRequest,
    db: AsyncSession = Depends(get_db),
) -> SalarySheetPreviewResponse:
    return await employee_service.push_attendance_to_salary_preview(db, payload)
