import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal, engine, get_db
from app.routers import employees
from app.schemas import HealthResponse
from app.services import employee_service
from app.services.employee_service import AppServiceError

logger = logging.getLogger("payroll_employee_backend")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    async with AsyncSessionLocal() as db:
        await employee_service.ensure_standalone_schema(db)
    yield
    await engine.dispose()


app = FastAPI(
    title="Payroll Employee Details API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.exception_handler(AppServiceError)
async def app_service_error_handler(_request: Request, exc: AppServiceError) -> JSONResponse:
    body: dict[str, str] = {"error": exc.message}
    if exc.field is not None:
        body["field"] = exc.field
    return JSONResponse(status_code=exc.status_code, content=body)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    first_err = exc.errors()[0] if exc.errors() else {}
    loc = first_err.get("loc", ())
    field_name = str(loc[-1]) if loc else None
    if field_name == "body":
        field_name = None
    msg = first_err.get("msg", "Invalid request payload.")
    body: dict[str, str] = {"error": msg}
    if field_name:
        body["field"] = field_name
    return JSONResponse(status_code=400, content=body)


@app.exception_handler(HTTPException)
async def http_error_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": str(exc.detail)},
    )


@app.exception_handler(SQLAlchemyError)
async def sqlalchemy_error_handler(_request: Request, exc: SQLAlchemyError) -> JSONResponse:
    logger.exception("Database operation failed: %s", exc)
    return JSONResponse(
        status_code=500,
        content={"error": "A database error occurred while processing the request."},
    )


@app.get("/health", response_model=HealthResponse)
async def root_health(db: AsyncSession = Depends(get_db)) -> HealthResponse:
    ok = await employee_service.check_health(db)
    return HealthResponse(status="ok" if ok else "degraded", database="accounts_db")


app.include_router(employees.router, prefix="/api/payroll", tags=["employees"])
