from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, ConfigDict, PlainSerializer

TWO_PLACES = Decimal("0.01")


def round2(value: Any) -> Decimal:
    """Convert numeric input to Decimal and quantize to 2 decimal places using ROUND_HALF_UP."""
    if value is None or value == "":
        return Decimal("0.00")
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValueError("Invalid numeric value") from exc
    if not dec.is_finite():
        raise ValueError("Numeric value must be finite")
    return dec.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def _validate_decimal(value: Any) -> Decimal:
    return round2(value)


MoneyDecimal = Annotated[
    Decimal,
    BeforeValidator(_validate_decimal),
    PlainSerializer(lambda v: float(v), return_type=float, when_used="json"),
]


class NextCodeResponse(BaseModel):
    uniqid: str


class EmployeeJobRateOverride(BaseModel):
    job_rate_id: int
    rate_per_piece: MoneyDecimal | None = None
    sort_order: int = 0


class EmployeeListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ldgno: int
    uniqid: str
    acccode: int
    empname: str
    ldgname: str
    desig: str = ""
    city: str = ""
    salarytype: str = "FIXED"
    salaryamt: MoneyDecimal = Decimal("0.00")
    rate: MoneyDecimal = Decimal("0.00")
    daily_rate: MoneyDecimal = Decimal("0.00")
    grossrate: MoneyDecimal = Decimal("0.00")
    total_salary: MoneyDecimal = Decimal("0.00")
    paymode: str = "CASH"
    resigndt: date | None = None
    uanno: str | None = ""
    salaryname: str | None = ""
    has_photo: bool = False
    attachments_count: int = 0
    overtime_enabled: bool = False
    contract_enabled: bool = False
    allowed_job_rate_ids: list[int] = []


class LedgerLookupItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ldgno: int
    uniqid: str = ""
    acccode: int
    ldgname: str
    city: str = ""


class LedgerBasicInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ldgno: int
    acccode: int
    ldgname: str
    ldgmailadd: str = ""
    city: str = ""
    pin: str = ""
    ldgpanno: str = ""


class DepartmentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    srno: int
    deptname: str


class PayrollSetupInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    workdays: MoneyDecimal = Decimal("26.00")
    stdloanded: MoneyDecimal = Decimal("300.00")


class EmployeeMetaResponse(BaseModel):
    departments: list[DepartmentItem]
    categories: list[str]
    units: list[str]
    designations: list[str]
    educations: list[str]
    nominee_relations: list[str]
    setup: PayrollSetupInfo


class EmployeeRecord(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ldgno: int
    uniqid: str = ""
    acccode: int = 0
    empname: str = ""
    ldgname: str = ""
    ldgmailadd: str = ""
    city: str = ""
    pin: str = ""
    ldgpanno: str = ""
    empgujname: str = ""
    fathername: str = ""
    joindate: date | None = None
    desig: str = ""
    department: str = ""
    empdept: int | None = None
    deptname: str | None = None
    category: str = ""
    birthdate: date | None = None
    age: int = 0
    sex: str = "M"
    education: str = ""
    nominee: str = ""
    nomineerelation: str = ""
    salarytype: str = "FIXED"
    salaryamt: MoneyDecimal = Decimal("0.00")
    rate: MoneyDecimal = Decimal("0.00")
    daily_rate: MoneyDecimal = Decimal("0.00")
    hra: MoneyDecimal = Decimal("0.00")
    hrarate: MoneyDecimal = Decimal("0.00")
    ca: MoneyDecimal = Decimal("0.00")
    carate: MoneyDecimal = Decimal("0.00")
    ea: MoneyDecimal = Decimal("0.00")
    earate: MoneyDecimal = Decimal("0.00")
    grossrate: MoneyDecimal = Decimal("0.00")
    tds_amt: MoneyDecimal = Decimal("0.00")
    perbonus: MoneyDecimal = Decimal("0.00")
    fuelallowance: MoneyDecimal = Decimal("0.00")
    loaninstpb: MoneyDecimal = Decimal("0.00")
    salarycd: int | None = None
    salarycode: int | None = None
    salaryname: str | None = None
    loaninst: MoneyDecimal = Decimal("0.00")
    paymode: str = "CASH"
    bankaccno: str = ""
    bankaccopdt: date | None = None
    ot: bool = False
    pfno: str | None = ""
    uanno: str | None = ""
    wagelimitforpf: MoneyDecimal = Decimal("0.00")
    esino: str | None = ""
    edlino: str = ""
    bloodgroup: str = ""
    form24code: int = 0
    fileno: str = ""
    dispeno: str = ""
    licno: str = ""
    licjoindt: date | None = None
    unit: str = "ALL"
    resigndt: date | None = None
    notes: str = ""
    overtime_enabled: bool = False
    contract_enabled: bool = False
    allowed_job_rate_ids: list[int] = []
    allowed_job_rates: list[EmployeeJobRateOverride] = []
    empbankcode: str = ""
    empbankname: str = ""
    empbankadd: str = ""
    has_photo: bool = False
    attachments_count: int = 0
    overtime_enabled: bool = False
    contract_enabled: bool = False
    allowed_job_rate_ids: list[int] = []
    allowed_job_rates: list[EmployeeJobRateOverride] = []


class SalaryTrnRow(BaseModel):
    """All 28 columns of empsalarytrn matching EmpFrmLdg.frm grid."""

    model_config = ConfigDict(from_attributes=True)

    emth: str
    erate: MoneyDecimal
    eworkdays: MoneyDecimal
    absent_days: MoneyDecimal
    esalaryamt: MoneyDecimal
    eothrs: MoneyDecimal
    eotdays: MoneyDecimal
    eotamt: MoneyDecimal
    totalpay: MoneyDecimal
    eptax: MoneyDecimal
    eesi: MoneyDecimal
    epf: MoneyDecimal
    pf: MoneyDecimal
    fpf: MoneyDecimal
    eadvance: MoneyDecimal
    eincinst: MoneyDecimal
    eloaninst: MoneyDecimal
    eloanamt: MoneyDecimal
    enetloanamt: MoneyDecimal
    emedamt: MoneyDecimal
    etotmedamt: MoneyDecimal
    enetmedamt: MoneyDecimal
    estdwrkdays: MoneyDecimal
    eldg: int
    epaytype: str
    netsalary: MoneyDecimal
    salarytopay: MoneyDecimal
    etds: MoneyDecimal
    category: str = ""
    salarytype: str = ""
    min_wage: MoneyDecimal = Decimal("0.00")
    act_basic: MoneyDecimal = Decimal("0.00")
    pf_wages: MoneyDecimal = Decimal("0.00")
    esi_wages: MoneyDecimal = Decimal("0.00")
    hra: MoneyDecimal = Decimal("0.00")
    medi: MoneyDecimal = Decimal("0.00")
    convy: MoneyDecimal = Decimal("0.00")
    education_all: MoneyDecimal = Decimal("0.00")
    ince_all: MoneyDecimal = Decimal("0.00")
    wasing: MoneyDecimal = Decimal("0.00")
    total_allow: MoneyDecimal = Decimal("0.00")
    wf: MoneyDecimal = Decimal("0.00")
    fine: MoneyDecimal = Decimal("0.00")
    damage: MoneyDecimal = Decimal("0.00")
    other_deduc: MoneyDecimal = Decimal("0.00")
    total_deduc: MoneyDecimal = Decimal("0.00")
    payment_date: date | None = None


class EmployeeDetailResponse(BaseModel):
    employee: EmployeeRecord
    cl_loan: MoneyDecimal
    total_salary: MoneyDecimal
    workdays: MoneyDecimal
    salary_history: list[SalaryTrnRow]


class UpsertEmployeeRequest(BaseModel):
    ldgno: int | None = None
    uniqid: str = ""
    accode: int = 0
    empname: str = ""
    ldgname: str = ""
    empgujname: str = ""
    fathername: str = ""
    ldgmailadd: str = ""
    city: str = ""
    pin: str = ""
    ldgpanno: str = ""
    joindate: date | None = None
    desig: str = ""
    department: str = ""
    empdept: int | None = None
    category: str = ""
    birthdate: date | None = None
    age: int = 0
    sex: str = "M"
    education: str = ""
    nominee: str = ""
    nomineerelation: str = ""
    salarytype: str = "FIXED"
    salaryamt: MoneyDecimal = Decimal("0.00")
    rate: MoneyDecimal = Decimal("0.00")
    daily_rate: MoneyDecimal = Decimal("0.00")
    hra: MoneyDecimal = Decimal("0.00")
    hrarate: MoneyDecimal = Decimal("0.00")
    ca: MoneyDecimal = Decimal("0.00")
    carate: MoneyDecimal = Decimal("0.00")
    ea: MoneyDecimal = Decimal("0.00")
    earate: MoneyDecimal = Decimal("0.00")
    tds_amt: MoneyDecimal = Decimal("0.00")
    perbonus: MoneyDecimal = Decimal("0.00")
    fuelallowance: MoneyDecimal = Decimal("0.00")
    loaninstpb: MoneyDecimal = Decimal("0.00")
    salarycd: int | None = None
    salaryname: str = ""
    loaninst: MoneyDecimal = Decimal("0.00")
    paymode: str = "CASH"
    bankaccno: str = ""
    bankaccopdt: date | None = None
    ot: bool = False
    pfno: str | None = ""
    uanno: str | None = ""
    wagelimitforpf: MoneyDecimal = Decimal("0.00")
    esino: str | None = ""
    edlino: str = ""
    bloodgroup: str = ""
    form24code: int = 0
    fileno: str = ""
    dispeno: str = ""
    licno: str = ""
    licjoindt: date | None = None
    unit: str = "ALL"
    resigndt: date | None = None
    notes: str = ""
    overtime_enabled: bool = False
    contract_enabled: bool = False
    allowed_job_rate_ids: list[int] = []
    allowed_job_rates: list[EmployeeJobRateOverride] = []


class DeleteResponse(BaseModel):
    deleted: bool
    ldgno: int


class PfBankResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ldgno: int
    empbankcode: str = ""
    empbankname: str = ""
    empbankadd: str = ""


class PfBankUpdateRequest(BaseModel):
    empbankcode: str = ""
    empbankname: str = ""
    empbankadd: str = ""


class PhotoStatusResponse(BaseModel):
    ldgno: int
    has_photo: bool
    photo_mime: str | None = None
    size_bytes: int = 0


class AttachmentItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    ldgno: int
    uniqid: str | None = None
    doc_date: date
    doc_type: str | None = None
    description: str
    file_name: str
    mime_type: str
    file_size: int
    created_at: datetime


class AttachmentDeleteResponse(BaseModel):
    deleted: bool
    id: int
    ldgno: int
    attachments_count: int


class SalaryPdfRow(BaseModel):
    sr_no: int
    employee_name: str
    category: str = ""
    pf_no: str = ""
    esi_no: str = ""
    uan_no: str = ""
    min_wage: MoneyDecimal = Decimal("0.00")
    act_basic: MoneyDecimal = Decimal("0.00")
    pf_wages: MoneyDecimal = Decimal("0.00")
    esi_wages: MoneyDecimal = Decimal("0.00")
    p_day: MoneyDecimal = Decimal("0.00")
    ot_hr: MoneyDecimal = Decimal("0.00")
    basic_da: MoneyDecimal = Decimal("0.00")
    hra: MoneyDecimal = Decimal("0.00")
    medi: MoneyDecimal = Decimal("0.00")
    convy: MoneyDecimal = Decimal("0.00")
    education: MoneyDecimal = Decimal("0.00")
    ince_all: MoneyDecimal = Decimal("0.00")
    inc_amt: MoneyDecimal = Decimal("0.00")
    wasing: MoneyDecimal = Decimal("0.00")
    ot_amt: MoneyDecimal = Decimal("0.00")
    total_allow: MoneyDecimal = Decimal("0.00")
    gross: MoneyDecimal = Decimal("0.00")
    pf: MoneyDecimal = Decimal("0.00")
    esi: MoneyDecimal = Decimal("0.00")
    it: MoneyDecimal = Decimal("0.00")
    advance: MoneyDecimal = Decimal("0.00")
    loan: MoneyDecimal = Decimal("0.00")
    pt: MoneyDecimal = Decimal("0.00")
    wf: MoneyDecimal = Decimal("0.00")
    fine: MoneyDecimal = Decimal("0.00")
    damage: MoneyDecimal = Decimal("0.00")
    other_deduc: MoneyDecimal = Decimal("0.00")
    total_deduc: MoneyDecimal = Decimal("0.00")
    net_pay: MoneyDecimal = Decimal("0.00")
    matched_ldgno: int | None = None
    matched_uniqid: str = ""
    matched_empname: str = ""
    match_method: str = "unmatched"
    match_status: str = "unmatched"
    include: bool = True


class SalaryPdfParseResponse(BaseModel):
    file_name: str
    month_label: str
    emthyr: date | None = None
    payment_date: date | None = None
    working_days: MoneyDecimal
    categories: list[str]
    total_rows: int
    matched_count: int
    unmatched_count: int
    totals: dict[str, MoneyDecimal]
    warnings: list[str]
    rows: list[SalaryPdfRow]


class SalaryPdfImportRequest(BaseModel):
    file_name: str = ""
    month_label: str
    emthyr: date
    payment_date: date | None = None
    working_days: MoneyDecimal = Decimal("26.00")
    replace_existing: bool = False
    rows: list[SalaryPdfRow]


class SalaryImportExistingResponse(BaseModel):
    month_year: str
    emthyr: date
    existing_count: int
    has_existing: bool
    company_id: int | None = None


class SalaryPdfImportResponse(BaseModel):
    month_label: str
    emthyr: date
    inserted_count: int
    updated_count: int
    skipped_unmatched_count: int
    imported_ldgno_list: list[int]


class MapPdfEmployeeRequest(BaseModel):
    ldgno: int
    salaryname: str | None = ""
    pfno: str | None = ""
    esino: str | None = ""
    uanno: str | None = ""


class MapPdfEmployeeResponse(BaseModel):
    employee: EmployeeRecord


class QuickAddPdfEmployeeRequest(BaseModel):
    empname: str
    salaryname: str | None = ""
    pfno: str | None = ""
    esino: str | None = ""
    uanno: str | None = ""
    salaryamt: MoneyDecimal = Decimal("0.00")
    rate: MoneyDecimal = Decimal("0.00")
    daily_rate: MoneyDecimal = Decimal("0.00")
    salarytype: str = "FIXED"
    category: str = ""


class BulkQuickAddItem(QuickAddPdfEmployeeRequest):
    row_index: int


class BulkQuickAddPdfEmployeesRequest(BaseModel):
    items: list[BulkQuickAddItem]


class BulkQuickAddCreatedItem(BaseModel):
    row_index: int
    employee: EmployeeRecord


class BulkQuickAddPdfEmployeesResponse(BaseModel):
    created: list[BulkQuickAddCreatedItem]


class CompanyProfileItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    company_name: str
    address: str = ""
    category: str = ""
    pf_no: str = ""
    esi_no: str = ""
    pan_no: str = ""
    lin_no: str = ""
    is_active: bool = False
    created_at: datetime | None = None
    updated_at: datetime | None = None


class CompanyProfileListResponse(BaseModel):
    companies: list[CompanyProfileItem]
    active_company: CompanyProfileItem | None = None


class CompanyProfilePayload(BaseModel):
    company_name: str
    address: str | None = ""
    category: str | None = ""
    pf_no: str | None = ""
    esi_no: str | None = ""
    pan_no: str | None = ""
    lin_no: str | None = ""
    is_active: bool = False


class SalarySlipItem(BaseModel):
    sr_no: int
    ldgno: int
    uniqid: str = ""
    empname: str
    desg: str = ""
    category: str = ""
    pfno: str = ""
    uanno: str = ""
    esino: str = ""
    month_year: str
    emthyr: date | None = None
    payment_date: date | None = None
    act_wage: MoneyDecimal = Decimal("0.00")
    min_wage: MoneyDecimal = Decimal("0.00")
    working_days: MoneyDecimal = Decimal("0.00")
    pres_days: MoneyDecimal = Decimal("0.00")
    abs_days: MoneyDecimal = Decimal("0.00")
    basic_da: MoneyDecimal = Decimal("0.00")
    hra: MoneyDecimal = Decimal("0.00")
    medi: MoneyDecimal = Decimal("0.00")
    convy: MoneyDecimal = Decimal("0.00")
    education: MoneyDecimal = Decimal("0.00")
    ince_all: MoneyDecimal = Decimal("0.00")
    inc_amt: MoneyDecimal = Decimal("0.00")
    wasing: MoneyDecimal = Decimal("0.00")
    ot: MoneyDecimal = Decimal("0.00")
    pf: MoneyDecimal = Decimal("0.00")
    esic: MoneyDecimal = Decimal("0.00")
    wf: MoneyDecimal = Decimal("0.00")
    pt: MoneyDecimal = Decimal("0.00")
    it: MoneyDecimal = Decimal("0.00")
    advan: MoneyDecimal = Decimal("0.00")
    loan: MoneyDecimal = Decimal("0.00")
    fine: MoneyDecimal = Decimal("0.00")
    damage: MoneyDecimal = Decimal("0.00")
    other_deduc: MoneyDecimal = Decimal("0.00")
    gross: MoneyDecimal = Decimal("0.00")
    total_deduction: MoneyDecimal = Decimal("0.00")
    net_salary: MoneyDecimal = Decimal("0.00")


class SalarySlipListResponse(BaseModel):
    company: CompanyProfileItem | None = None
    available_months: list[str]
    slips: list[SalarySlipItem]


class PfStatementRow(BaseModel):
    sr: int
    ldgno: int
    uniqid: str = ""
    uanno: str = ""
    pfno: str = ""
    empname: str
    salaryname: str = ""
    pf_wages: MoneyDecimal = Decimal("0.00")
    pf_total: MoneyDecimal = Decimal("0.00")
    pf_367: MoneyDecimal = Decimal("0.00")
    pension_833: MoneyDecimal = Decimal("0.00")


class PfStatementSummary(BaseModel):
    total_pf_wages: MoneyDecimal = Decimal("0.00")
    total_pf_12: MoneyDecimal = Decimal("0.00")
    total_367: MoneyDecimal = Decimal("0.00")
    total_833: MoneyDecimal = Decimal("0.00")
    employees_with_pf: int = 0
    employees_without_pf: int = 0
    salary_without_pf: MoneyDecimal = Decimal("0.00")
    ac_1_emp_12: MoneyDecimal = Decimal("0.00")
    ac_1_er_367: MoneyDecimal = Decimal("0.00")
    ac_10_pension_833: MoneyDecimal = Decimal("0.00")
    ac_2_admin_050: MoneyDecimal = Decimal("0.00")
    ac_21_edli_050: MoneyDecimal = Decimal("0.00")
    total_challan: MoneyDecimal = Decimal("0.00")


class EsicStatementRow(BaseModel):
    sr: int
    ldgno: int
    uniqid: str = ""
    esino: str = ""
    empname: str
    salaryname: str = ""
    p_day: MoneyDecimal = Decimal("0.00")
    esi_wages: MoneyDecimal = Decimal("0.00")
    employee_share_075: MoneyDecimal = Decimal("0.00")


class EsicStatementSummary(BaseModel):
    total_esi_wages: MoneyDecimal = Decimal("0.00")
    employee_075: MoneyDecimal = Decimal("0.00")
    employer_325: MoneyDecimal = Decimal("0.00")
    total_esic: MoneyDecimal = Decimal("0.00")
    employees_covered: int = 0


class PtStatementRow(BaseModel):
    sr: int
    ldgno: int
    uniqid: str = ""
    empname: str
    salaryname: str = ""
    gross: MoneyDecimal = Decimal("0.00")
    pt: MoneyDecimal = Decimal("0.00")
    remarks: str = ""


class PtSlabBreakdownItem(BaseModel):
    slab: MoneyDecimal = Decimal("0.00")
    count: int = 0
    amount: MoneyDecimal = Decimal("0.00")


class PtStatementSummary(BaseModel):
    total_employees: int = 0
    total_gross: MoneyDecimal = Decimal("0.00")
    total_pt: MoneyDecimal = Decimal("0.00")
    slabs: list[PtSlabBreakdownItem]


class StatutoryReportResponse(BaseModel):
    company: CompanyProfileItem | None = None
    month_year: str
    available_months: list[str]
    pf_rows: list[PfStatementRow]
    pf_summary: PfStatementSummary
    esic_rows: list[EsicStatementRow]
    esic_summary: EsicStatementSummary
    pt_rows: list[PtStatementRow]
    pt_summary: PtStatementSummary


class SalarySheetPreviewRow(BaseModel):
    sr_no: int
    source_sheet: str
    sheet_code: str = ""
    employee_name: str
    category: str = "GENERAL"
    salary_type: str = "DAILY WAGES"
    daily_rate: MoneyDecimal = Decimal("0.00")
    matched_ldgno: int | None = None
    matched_uniqid: str = ""
    matched_empname: str = ""
    match_method: str = "unmatched"
    match_status: str = "unmatched"
    include: bool = True
    pfno: str = ""
    esino: str = ""
    uanno: str = ""
    min_wage: MoneyDecimal = Decimal("0.00")
    act_basic: MoneyDecimal = Decimal("0.00")
    pf_wages: MoneyDecimal = Decimal("0.00")
    esi_wages: MoneyDecimal = Decimal("0.00")
    p_day: MoneyDecimal = Decimal("0.00")
    ot_hr: MoneyDecimal = Decimal("0.00")
    basic_da: MoneyDecimal = Decimal("0.00")
    hra: MoneyDecimal = Decimal("0.00")
    medi: MoneyDecimal = Decimal("0.00")
    convy: MoneyDecimal = Decimal("0.00")
    education: MoneyDecimal = Decimal("0.00")
    ince_all: MoneyDecimal = Decimal("0.00")
    inc_amt: MoneyDecimal = Decimal("0.00")
    wasing: MoneyDecimal = Decimal("0.00")
    ot_amt: MoneyDecimal = Decimal("0.00")
    total_allow: MoneyDecimal = Decimal("0.00")
    gross: MoneyDecimal = Decimal("0.00")
    pf: MoneyDecimal = Decimal("0.00")
    esic: MoneyDecimal = Decimal("0.00")
    it: MoneyDecimal = Decimal("0.00")
    advance: MoneyDecimal = Decimal("0.00")
    loan: MoneyDecimal = Decimal("0.00")
    pt: MoneyDecimal = Decimal("0.00")
    wf: MoneyDecimal = Decimal("0.00")
    fine: MoneyDecimal = Decimal("0.00")
    damage: MoneyDecimal = Decimal("0.00")
    other_deduc: MoneyDecimal = Decimal("0.00")
    total_deduc: MoneyDecimal = Decimal("0.00")
    net_pay: MoneyDecimal = Decimal("0.00")


class SalarySheetCategorySubtotal(BaseModel):
    category: str
    count: int
    p_day: MoneyDecimal = Decimal("0.00")
    basic_da: MoneyDecimal = Decimal("0.00")
    gross: MoneyDecimal = Decimal("0.00")
    pf: MoneyDecimal = Decimal("0.00")
    esic: MoneyDecimal = Decimal("0.00")
    pt: MoneyDecimal = Decimal("0.00")
    total_deduc: MoneyDecimal = Decimal("0.00")
    net_pay: MoneyDecimal = Decimal("0.00")


class SalarySheetPreviewResponse(BaseModel):
    company: CompanyProfileItem | None = None
    file_name: str
    month_year: str
    emthyr: date
    payment_date: date | None = None
    working_days: MoneyDecimal = Decimal("27.00")
    total_rows: int
    matched_count: int
    unmatched_count: int
    category_subtotals: list[SalarySheetCategorySubtotal]
    net_totals: SalarySheetCategorySubtotal
    pt_slabs: list[PtSlabBreakdownItem]
    warnings: list[str]
    rows: list[SalarySheetPreviewRow]


class SalarySheetCommitRequest(BaseModel):
    file_name: str = ""
    month_year: str
    emthyr: date
    payment_date: date | None = None
    working_days: MoneyDecimal = Decimal("27.00")
    company_id: int | None = None
    rows: list[SalarySheetPreviewRow]


class SalarySheetCommitResponse(BaseModel):
    month_year: str
    emthyr: date
    inserted_count: int
    updated_count: int
    skipped_count: int
    imported_ldgno_list: list[int]


class JobRateItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    item_id: int
    operation_name: str
    short_name: str = ""
    rate_per_piece: MoneyDecimal = Decimal("0.00")
    is_active: bool = True


class JobRatePayload(BaseModel):
    item_id: int
    operation_name: str
    short_name: str | None = ""
    rate_per_piece: MoneyDecimal = Decimal("0.00")
    is_active: bool = True


class EmployeeJobRatesAssignRequest(BaseModel):
    job_rate_ids: list[int] = []
    job_rates: list[EmployeeJobRateOverride] = []
    enable_contract_if_assigned: bool = True


class EmployeeJobRatesAssignResponse(BaseModel):
    uniqid: str
    contract_enabled: bool
    allowed_job_rate_ids: list[int]
    allowed_job_rates: list[EmployeeJobRateOverride] = []


class ItemMasterItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    item_name: str
    description: str = ""
    is_active: bool = True
    created_at: datetime | None = None
    operations: list[JobRateItem] = []


class ItemMasterPayload(BaseModel):
    item_name: str
    description: str | None = ""
    is_active: bool = True


class AttendanceDayMeta(BaseModel):
    day: int
    att_date: date
    weekday: str
    is_wednesday: bool = False


class AttendanceMatrixRow(BaseModel):
    ldgno: int
    uniqid: str
    empname: str
    salarytype: str = "FIXED"
    rate: MoneyDecimal = Decimal("0.00")
    overtime_enabled: bool = False
    contract_enabled: bool = False
    resigndt: date | None = None
    allowed_job_rate_ids: list[int] = []
    days: dict[str, str]
    p_count: int = 0
    a_count: int = 0
    h_count: int = 0
    l_count: int = 0
    wo_count: int = 0
    total_ot_hours: MoneyDecimal = Decimal("0.00")
    total_pieces: MoneyDecimal = Decimal("0.00")
    total_piece_earning: MoneyDecimal = Decimal("0.00")


class AttendanceMatrixResponse(BaseModel):
    month_year: str
    year: int
    month: int
    days_in_month: int
    has_saved_records: bool = False
    day_headers: list[AttendanceDayMeta]
    employees: list[AttendanceMatrixRow]


class AttendanceSavedMonthsResponse(BaseModel):
    months: list[str]
    latest_month: str | None = None


class AttendanceInitMonthRequest(BaseModel):
    month_year: str
    company_id: int | None = None


class AttendanceInitMonthResponse(BaseModel):
    month_year: str
    saved_count: int


class DayDetailContractItem(BaseModel):
    job_rate_id: int
    item_id: int | None = None
    item_name: str
    operation_name: str
    short_name: str = ""
    rate_per_piece: MoneyDecimal = Decimal("0.00")
    sort_order: int = 0
    quantity: MoneyDecimal = Decimal("0.00")


class DayDetailEmployeeRow(BaseModel):
    ldgno: int
    uniqid: str
    empname: str
    salarytype: str = "FIXED"
    overtime_enabled: bool = False
    contract_enabled: bool = False
    resigndt: date | None = None
    status: str = ""
    ot_hours: MoneyDecimal = Decimal("0.00")
    contract_items: list[DayDetailContractItem] = []


class DailyAttendanceDayDetailResponse(BaseModel):
    att_date: date
    is_wednesday: bool = False
    employees: list[DayDetailEmployeeRow]


class DayDetailPieceSaveItem(BaseModel):
    job_rate_id: int
    quantity: MoneyDecimal = Decimal("0.00")


class DayDetailEmployeeSaveItem(BaseModel):
    uniqid: str
    status: str = ""
    ot_hours: MoneyDecimal = Decimal("0.00")
    piece_items: list[DayDetailPieceSaveItem] | None = None


class DailyAttendanceDayDetailSaveRequest(BaseModel):
    att_date: date
    company_id: int | None = None
    entries: list[DayDetailEmployeeSaveItem]


class DailyAttendanceDayDetailSaveResponse(BaseModel):
    att_date: date
    saved_count: int


class AttendanceMatrixCell(BaseModel):
    uniqid: str
    att_date: date
    status: str = ""


class AttendanceMatrixSaveRequest(BaseModel):
    month_year: str
    company_id: int | None = None
    cells: list[AttendanceMatrixCell]


class AttendanceMatrixSaveResponse(BaseModel):
    saved_count: int
    month_year: str


class PieceWorkRow(BaseModel):
    id: int | None = None
    item_id: int | None = None
    job_rate_id: int | None = None
    item_name: str
    operation_name: str
    short_name: str = ""
    rate_per_piece: MoneyDecimal = Decimal("0.00")
    quantity: MoneyDecimal = Decimal("0.00")
    amount: MoneyDecimal = Decimal("0.00")


class DailyAttendanceEntryResponse(BaseModel):
    ldgno: int
    uniqid: str
    empname: str
    salarytype: str = "FIXED"
    rate: MoneyDecimal = Decimal("0.00")
    overtime_enabled: bool = False
    contract_enabled: bool = False
    allowed_job_rate_ids: list[int] = []
    att_date: date
    month_year: str
    status: str = "P"
    ot_hours: MoneyDecimal = Decimal("0.00")
    day_earning: MoneyDecimal = Decimal("0.00")
    ot_earning: MoneyDecimal = Decimal("0.00")
    piece_earning: MoneyDecimal = Decimal("0.00")
    remarks: str = ""
    piece_items: list[PieceWorkRow] = []


class DailyAttendanceEntrySaveRequest(BaseModel):
    company_id: int | None = None
    uniqid: str
    att_date: date
    status: str = "P"
    ot_hours: MoneyDecimal = Decimal("0.00")
    remarks: str | None = ""
    piece_items: list[PieceWorkRow] = []


class PieceWorkMonthlyGridItem(BaseModel):
    job_rate_id: int
    item_id: int | None = None
    item_name: str
    operation_name: str
    short_name: str = ""
    rate_per_piece: MoneyDecimal = Decimal("0.00")
    sort_order: int = 0
    days: dict[str, MoneyDecimal] = {}
    total_qty: MoneyDecimal = Decimal("0.00")


class PieceWorkMonthlyGridResponse(BaseModel):
    ldgno: int
    uniqid: str
    empname: str
    salarytype: str = "FIXED"
    overtime_enabled: bool = False
    contract_enabled: bool = False
    allowed_job_rate_ids: list[int] = []
    month_year: str
    year: int
    month: int
    days_in_month: int
    day_headers: list[AttendanceDayMeta]
    items: list[PieceWorkMonthlyGridItem]
    day_totals: dict[str, MoneyDecimal] = {}
    grand_total_qty: MoneyDecimal = Decimal("0.00")


class PieceWorkMonthlyGridCell(BaseModel):
    job_rate_id: int
    work_date: date
    quantity: MoneyDecimal = Decimal("0.00")


class PieceWorkMonthlyGridSaveRequest(BaseModel):
    uniqid: str
    month_year: str
    company_id: int | None = None
    cells: list[PieceWorkMonthlyGridCell]


class PieceWorkMonthlyGridSaveResponse(BaseModel):
    uniqid: str
    month_year: str
    saved_count: int
    grand_total_qty: MoneyDecimal = Decimal("0.00")


class PushAttendanceToSalaryRequest(BaseModel):
    month_year: str
    payment_date: date | None = None
    working_days: MoneyDecimal = Decimal("27.00")
    company_id: int | None = None


class HealthResponse(BaseModel):
    status: str
    database: str


class PayrollUserOut(BaseModel):
    id: int
    username: str
    full_name: str = ""
    is_admin: bool = False
    is_active: bool = True
    can_view: bool = True
    can_modify: bool = False
    can_delete: bool = False
    can_view_salary: bool = False
    can_view_rates: bool = False
    allowed_modules: list[str] = []
    created_at: datetime | None = None
    updated_at: datetime | None = None


class LoginRequest(BaseModel):
    username: str
    password: str


class LoginResponse(BaseModel):
    token: str
    user: PayrollUserOut


class ChangeCredentialsRequest(BaseModel):
    current_password: str
    new_username: str | None = None
    new_password: str | None = None


class PayrollUserCreateRequest(BaseModel):
    username: str
    password: str
    full_name: str = ""
    is_admin: bool = False
    is_active: bool = True
    can_view: bool = True
    can_modify: bool = False
    can_delete: bool = False
    can_view_salary: bool = False
    can_view_rates: bool = False
    allowed_modules: list[str] = ["employee_details"]


class PayrollUserUpdateRequest(BaseModel):
    username: str | None = None
    password: str | None = None
    full_name: str = ""
    is_admin: bool = False
    is_active: bool = True
    can_view: bool = True
    can_modify: bool = False
    can_delete: bool = False
    can_view_salary: bool = False
    can_view_rates: bool = False
    allowed_modules: list[str] = ["employee_details"]
