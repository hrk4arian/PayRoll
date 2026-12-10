import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Lock,
  Search,
  X,
} from 'lucide-react';
import {
  fetchAttendanceMatrix,
  fetchSavedAttendanceMonths,
  pushAttendanceToSalaryPreview,
} from '../api/payrollApi';
import {
  KEYBOARD_HIGHLIGHT_ROW_CLASS,
  useKeyboardListNavigation,
} from '../hooks/useKeyboardListNavigation';
import DayEntryModal from './DayEntryModal';

function statusBadgeClass(st, isWed) {
  if (st === 'P') return 'bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold';
  if (st === 'A') return 'bg-rose-50 text-rose-800 border-rose-200 font-semibold';
  if (st === 'H') return 'bg-amber-50 text-amber-800 border-amber-200 font-semibold';
  if (st === 'L') return 'bg-sky-50 text-sky-800 border-sky-200 font-semibold';
  if (st === 'WO') return 'bg-slate-200 text-slate-700 border-slate-300 font-semibold';
  return isWed ? 'bg-slate-100 text-slate-500 border-slate-200' : 'bg-white text-slate-400 border-slate-200';
}

function round2(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function fmtPieces(val) {
  return String(round2(val));
}

function fmtDmy(iso) {
  if (!iso) return '';
  const parts = String(iso).slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

const MONTH_ABBRS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const FY_MONTHS = [
  { code: 'APR', month: 4 },
  { code: 'MAY', month: 5 },
  { code: 'JUN', month: 6 },
  { code: 'JUL', month: 7 },
  { code: 'AUG', month: 8 },
  { code: 'SEP', month: 9 },
  { code: 'OCT', month: 10 },
  { code: 'NOV', month: 11 },
  { code: 'DEC', month: 12 },
  { code: 'JAN', month: 1 },
  { code: 'FEB', month: 2 },
  { code: 'MAR', month: 3 },
];

function getFyStartYearFromYm(ym) {
  const [yStr, mStr] = String(ym || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return 2026;
  return m >= 4 ? y : y - 1;
}

function fyMonthToYm(fyStartYear, monthNum) {
  const y = monthNum >= 4 ? fyStartYear : fyStartYear + 1;
  return `${y}-${String(monthNum).padStart(2, '0')}`;
}

function ymToFyCode(ym) {
  const [, mStr] = String(ym || '').split('-');
  const m = Number(mStr);
  return FY_MONTHS.find((fm) => fm.month === m)?.code || 'DEC';
}

function ymToLabel(ym) {
  const [y, m] = String(ym || '').split('-');
  const idx = Number(m) - 1;
  if (!y || idx < 0 || idx > 11) return 'Dec-2026';
  return `${MONTH_ABBRS[idx]}-${y}`;
}

function labelToYm(label) {
  const m = String(label || '').trim().match(/^([A-Za-z]{3})[- ](\d{4})$/);
  if (!m) return null;
  const idx = MONTH_ABBRS.findIndex((a) => a.toLowerCase() === m[1].toLowerCase());
  if (idx === -1) return null;
  return `${m[2]}-${String(idx + 1).padStart(2, '0')}`;
}

export default function DailyAttendanceView({
  activeCompany = null,
  currentUser = null,
  onPushToSalaryPreview = null,
}) {
  const isAdmin = Boolean(currentUser?.is_admin);
  const canModify = Boolean(isAdmin || currentUser?.can_modify);
  const canViewRates = Boolean(isAdmin || currentUser?.can_view_rates);

  const [monthInput, setMonthInput] = useState('2026-12');
  const monthYear = useMemo(() => ymToLabel(monthInput), [monthInput]);
  const fyStartYear = useMemo(() => getFyStartYearFromYm(monthInput), [monthInput]);
  const selectedFyCode = useMemo(() => ymToFyCode(monthInput), [monthInput]);

  const [matrix, setMatrix] = useState(null);
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [pushingSalary, setPushingSalary] = useState(false);
  const [gridSearch, setGridSearch] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [dayModal, setDayModal] = useState(null); // null | { attDate, dayNumber }

  useEffect(() => {
    let cancelled = false;
    fetchSavedAttendanceMonths(activeCompany?.id || null)
      .then((res) => {
        if (cancelled) return;
        const latestYm = labelToYm(res?.latest_month);
        if (latestYm) {
          setMonthInput(latestYm);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeCompany?.id]);

  const loadMatrix = useCallback(async () => {
    setLoadingMatrix(true);
    setError('');
    try {
      const res = await fetchAttendanceMatrix({
        month_year: monthYear,
        company_id: activeCompany?.id || null,
      });
      setMatrix(res);
    } catch (err) {
      setError(err.message || 'Failed to load attendance overview.');
    } finally {
      setLoadingMatrix(false);
    }
  }, [monthYear, activeCompany?.id]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  const filteredEmployees = useMemo(() => {
    const emps = matrix?.employees || [];
    const q = gridSearch.trim().toLowerCase();
    if (!q) return emps;
    return emps.filter(
      (e) =>
        (e.empname || '').toLowerCase().includes(q) ||
        (e.uniqid || '').toLowerCase().includes(q)
    );
  }, [matrix, gridSearch]);

  const gridNav = useKeyboardListNavigation({
    itemCount: filteredEmployees.length,
    onEnter: () => {},
  });

  const handleSelectFyMonth = (nextYm) => {
    setMonthInput(nextYm);
    setError('');
    setSuccess('');
  };

  const handleOpenDayModal = (dh) => {
    if (!dh?.att_date) return;
    setDayModal({ attDate: String(dh.att_date).slice(0, 10), dayNumber: dh.day });
  };

  const handlePushToSalaryPreview = async () => {
    if (pushingSalary) return;
    setPushingSalary(true);
    setError('');
    setSuccess('');
    try {
      const preview = await pushAttendanceToSalaryPreview({
        month_year: monthYear,
        company_id: activeCompany?.id || null,
        working_days: 27,
      });
      setSuccess(
        `Generated Salary Preview for ${preview.display_month} (${preview.employee_count} employees).`
      );
      if (onPushToSalaryPreview) {
        onPushToSalaryPreview(preview);
      }
    } catch (err) {
      setError(err.message || 'Failed to push attendance to Salary Preview.');
    } finally {
      setPushingSalary(false);
    }
  };

  return (
    <div className="w-full max-w-none flex flex-col gap-3">
      {/* Pinned Top Attendance Header */}
      <div className="sticky top-0 z-30 w-full max-w-none bg-white rounded-xl border border-slate-200 px-3 sm:px-4 py-2.5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center shrink-0">
            <Calendar className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap">
              Daily Attendance
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* FY & Month Selector */}
          <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
            <button
              type="button"
              aria-label="Previous Financial Year"
              title="Previous Financial Year"
              onClick={() =>
                handleSelectFyMonth(
                  fyMonthToYm(
                    fyStartYear - 1,
                    FY_MONTHS.find((f) => f.code === selectedFyCode)?.month || 4
                  )
                )
              }
              className="px-1.5 py-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer border-r border-slate-200"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border-r border-slate-200 whitespace-nowrap">
              FY {fyStartYear}-{String(fyStartYear + 1).slice(-2)}
            </span>
            <select
              aria-label="Financial Year Month"
              value={selectedFyCode}
              onChange={(e) => {
                const fm = FY_MONTHS.find((f) => f.code === e.target.value);
                if (fm) handleSelectFyMonth(fyMonthToYm(fyStartYear, fm.month));
              }}
              className="bg-white px-2.5 py-1.5 font-bold text-slate-800 focus:outline-none cursor-pointer"
            >
              {FY_MONTHS.map((fm) => (
                <option key={fm.code} value={fm.code}>
                  {fm.code}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Next Financial Year"
              title="Next Financial Year"
              onClick={() =>
                handleSelectFyMonth(
                  fyMonthToYm(
                    fyStartYear + 1,
                    FY_MONTHS.find((f) => f.code === selectedFyCode)?.month || 4
                  )
                )
              }
              className="px-1.5 py-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer border-l border-slate-200"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={pushingSalary}
            onClick={handlePushToSalaryPreview}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 sm:px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {pushingSalary ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ArrowRightCircle className="w-3.5 h-3.5" />
            )}
            Push Month Attendance to Salary Preview
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {success && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 flex items-center justify-between">
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Read-Only All Employees Monthly Overview Grid */}
      <div className="flex-1 flex flex-col w-full max-w-none bg-white rounded-xl border border-slate-200 shadow-xs">
        <div className="sticky top-[56px] z-20 bg-slate-50 border-b border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex flex-col md:flex-row md:items-center md:justify-between gap-2 rounded-t-xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center rounded-md bg-slate-200/80 px-2.5 py-1 text-xs font-semibold text-slate-800 whitespace-nowrap">
              All Employees Attendance View (Read-Only)
            </span>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search Grid Employee"
                value={gridSearch}
                onChange={(e) => setGridSearch(e.target.value)}
                placeholder="Search employee name or EMP-..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-7 pr-6 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
              {gridSearch && (
                <button
                  type="button"
                  aria-label="Clear Grid Search"
                  onClick={() => setGridSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            {matrix && (
              <span className="text-[11px] text-slate-500 whitespace-nowrap">
                Showing {filteredEmployees.length} of {matrix.employees.length}
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500">
            Click any day column header (<strong>1..31</strong>) or active day cell to edit that day&apos;s attendance.
          </span>
        </div>

        <div
          tabIndex={0}
          onKeyDown={gridNav.handleContainerKeyDown}
          className="overflow-auto h-[calc(100vh-240px)] sm:h-[calc(100vh-205px)] min-h-[360px] modern-scroll focus:outline-none"
        >
          {loadingMatrix && !matrix ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Loading attendance overview…
            </div>
          ) : !matrix ? null : (
            <table className="w-full border-collapse text-[11px]">
              <thead className="bg-slate-100 border-b border-slate-200">
                <tr>
                  <th className="sticky top-0 left-0 z-30 bg-slate-100 px-2.5 py-2 text-left font-semibold text-slate-700 border-r border-slate-200 min-w-[215px] w-56">
                    Employee
                  </th>
                  {matrix.day_headers.map((dh) => (
                    <th
                      key={dh.day}
                      onClick={() => handleOpenDayModal(dh)}
                      title={`Click to edit attendance for Day ${dh.day} (${dh.weekday})`}
                      className={`sticky top-0 z-20 px-0.5 py-1 text-center border-r border-slate-200 cursor-pointer select-none min-w-[28px] hover:bg-indigo-100 transition ${
                        dh.is_wednesday
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <div className="font-bold leading-tight">{dh.day}</div>
                      <div className="text-[9px] font-medium leading-tight">{dh.weekday}</div>
                    </th>
                  ))}
                  <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-emerald-700 bg-emerald-50 whitespace-nowrap">
                    P
                  </th>
                  <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-rose-700 bg-rose-50 whitespace-nowrap">
                    A
                  </th>
                  <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-amber-700 bg-amber-50 whitespace-nowrap">
                    H
                  </th>
                  <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-sky-700 bg-sky-50 whitespace-nowrap">
                    L
                  </th>
                  <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-slate-700 bg-slate-100 whitespace-nowrap">
                    WO
                  </th>
                  <th className="sticky top-0 z-20 px-2 py-2 text-right font-semibold text-slate-700 bg-slate-100 whitespace-nowrap">
                    OT
                  </th>
                  <th className="sticky top-0 z-20 px-2 py-2 text-right font-semibold text-slate-700 bg-slate-100 whitespace-nowrap">
                    Pieces Done
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredEmployees.length === 0 ? (
                  <tr>
                    <td
                      colSpan={matrix.day_headers.length + 8}
                      className="px-4 py-8 text-center text-xs text-slate-500"
                    >
                      No employees match &ldquo;{gridSearch}&rdquo;.
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((emp, rIdx) => {
                    const isRowActive = gridNav.activeIndex === rIdx;
                    return (
                      <tr
                        key={emp.uniqid}
                        data-row-index={rIdx}
                        ref={gridNav.registerRowRef(rIdx)}
                        onClick={() => gridNav.focusIndex(rIdx, false)}
                        className={`transition-colors ${
                          isRowActive ? KEYBOARD_HIGHLIGHT_ROW_CLASS : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td
                          className={`sticky left-0 z-10 px-2.5 py-1.5 border-r border-slate-200 min-w-[215px] w-56 ${
                            isRowActive ? 'bg-blue-50' : 'bg-white'
                          }`}
                        >
                          <div className="font-semibold text-slate-900 truncate max-w-[205px]">
                            {emp.empname}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                            <span>{emp.uniqid}</span>
                            {emp.resigndt && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-rose-50 border border-rose-200 px-1 py-0 text-[9px] font-semibold text-rose-700">
                                <Lock className="w-2.5 h-2.5" />
                                Resigned {fmtDmy(emp.resigndt)}
                              </span>
                            )}
                          </div>
                        </td>
                        {matrix.day_headers.map((dh) => {
                          const cellDate = String(dh.att_date).slice(0, 10);
                          const resignDate = emp.resigndt ? String(emp.resigndt).slice(0, 10) : null;
                          const isResignedDay = Boolean(resignDate && cellDate >= resignDate);
                          const st = isResignedDay ? '' : emp.days[String(dh.day)] || '';
                          return (
                            <td
                              key={dh.day}
                              className={`p-0.5 text-center border-r border-slate-100 ${
                                isResignedDay
                                  ? 'bg-slate-200/70'
                                  : dh.is_wednesday
                                  ? 'bg-amber-50/50'
                                  : ''
                              }`}
                            >
                              {isResignedDay ? (
                                <span
                                  title={`Locked — Resigned on ${fmtDmy(emp.resigndt)}`}
                                  className="inline-flex items-center justify-center w-6 h-6 rounded border border-slate-300 bg-slate-200/80 text-[10px] text-slate-400 line-through select-none cursor-not-allowed"
                                >
                                  —
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    gridNav.focusIndex(rIdx, false);
                                    handleOpenDayModal(dh);
                                  }}
                                  title={`Day ${dh.day} (${dh.weekday}) — Click to edit`}
                                  className={`w-6 h-6 rounded border text-[10px] cursor-pointer transition hover:ring-1 hover:ring-indigo-400 ${statusBadgeClass(
                                    st,
                                    dh.is_wednesday
                                  )}`}
                                >
                                  {st || '·'}
                                </button>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-2 py-1 text-center font-semibold text-emerald-700">
                          {emp.p_count}
                        </td>
                        <td className="px-2 py-1 text-center font-semibold text-rose-700">
                          {emp.a_count}
                        </td>
                        <td className="px-2 py-1 text-center font-semibold text-amber-700">
                          {emp.h_count}
                        </td>
                        <td className="px-2 py-1 text-center font-semibold text-sky-700">
                          {emp.l_count}
                        </td>
                        <td className="px-2 py-1 text-center font-semibold text-slate-700">
                          {emp.wo_count}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums text-slate-700">
                          {Number(emp.total_ot_hours || 0).toFixed(2)}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums font-semibold text-indigo-700">
                          {fmtPieces(emp.total_pieces)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Single-Day Attendance & Contract Entry Modal */}
      <DayEntryModal
        open={Boolean(dayModal)}
        attDate={dayModal?.attDate || ''}
        dayNumber={dayModal?.dayNumber || 1}
        companyId={activeCompany?.id || null}
        canModify={canModify}
        canViewRates={canViewRates}
        onSaved={() => {
          loadMatrix();
          setSuccess(`Saved attendance for Day ${dayModal?.dayNumber || ''}.`);
        }}
        onClose={() => setDayModal(null)}
      />
    </div>
  );
}
