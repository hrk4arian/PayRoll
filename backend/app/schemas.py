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
    grossrate: MoneyDecimal = Decimal("0.00")
    total_salary: MoneyDecimal = Decimal("0.00")
    paymode: str = "CASH"
    resigndt: date | None = None
    has_photo: bool = False
    attachments_count: int = 0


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
    pfno: str = ""
    wagelimitforpf: MoneyDecimal = Decimal("0.00")
    esino: str = ""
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
    empbankcode: str = ""
    empbankname: str = ""
    empbankadd: str = ""
    has_photo: bool = False
    attachments_count: int = 0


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
    pfno: str = ""
    wagelimitforpf: MoneyDecimal = Decimal("0.00")
    esino: str = ""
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
    rows: list[SalaryPdfRow]


class SalaryPdfImportResponse(BaseModel):
    month_label: str
    emthyr: date
    inserted_count: int
    updated_count: int
    skipped_unmatched_count: int
    imported_ldgno_list: list[int]


class HealthResponse(BaseModel):
    status: str
    database: str
