import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Loader2, Lock, Search, X } from 'lucide-react';
import {
  fetchDailyAttendanceDayDetail,
  saveDailyAttendanceDayDetail,
} from '../api/payrollApi';

const STATUS_OPTIONS = ['P', 'A', 'H', 'L', 'WO'];

function round2(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function fmtCompactRate(n) {
  return String(round2(n));
}

function fmtDmy(iso) {
  if (!iso) return '';
  const parts = String(iso).slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function fmtHeaderDate(iso) {
  if (!iso) return '';
  const parts = String(iso).slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]} / ${parts[1]} / ${parts[0]}`;
}

function sanitizeDecimal(raw) {
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
}

function normalizeCategory(salarytype) {
  const s = String(salarytype || 'FIXED').trim().toUpperCase();
  if (s === 'DAILY WAGES' || s === 'DAILY_WAGES') return 'daily_wages';
  if (s === 'SALARY') return 'salary';
  return 'fixed';
}

export default function DayEntryModal({
  open = false,
  attDate = '',
  dayNumber = 1,
  companyId = null,
  canModify = true,
  canViewRates = true,
  onSaved = null,
  onClose = null,
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [isWednesday, setIsWednesday] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [activeTab, setActiveTab] = useState('fixed');
  const [search, setSearch] = useState('');
  const [otOnly, setOtOnly] = useState(false);
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const [selectedContractUid, setSelectedContractUid] = useState('');
  const bulkMenuRef = useRef(null);

  useEffect(() => {
    if (!open || !attDate) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setBulkMenuOpen(false);
    setSearch('');
    setOtOnly(false);
    fetchDailyAttendanceDayDetail({ att_date: attDate, company_id: companyId })
      .then((res) => {
        if (cancelled) return;
        const emps = (res?.employees || []).map((emp) => ({
          ...emp,
          ot_input: emp.ot_hours ? String(round2(emp.ot_hours)) : '0',
          contract_items: (emp.contract_items || []).map((ci) => ({
            ...ci,
            qty_input: ci.quantity ? String(round2(ci.quantity)) : '0',
          })),
        }));
        setIsWednesday(Boolean(res?.is_wednesday));
        setEmployees(emps);
        const firstContract = emps.find((e) => e.contract_enabled);
        setSelectedContractUid(firstContract ? firstContract.uniqid : '');
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Failed to load day attendance.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, attDate, companyId]);

  useEffect(() => {
    if (!bulkMenuOpen) return;
    const onDown = (e) => {
      if (bulkMenuRef.current && !bulkMenuRef.current.contains(e.target)) {
        setBulkMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setBulkMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [bulkMenuOpen]);

  const isEmpResigned = (emp) => Boolean(emp?.resigndt && attDate && attDate >= String(emp.resigndt).slice(0, 10));

  const tabCounts = useMemo(() => {
    const c = { fixed: 0, salary: 0, daily_wages: 0, contract: 0 };
    for (const e of employees) {
      const cat = normalizeCategory(e.salarytype);
      c[cat] = (c[cat] || 0) + 1;
      if (e.contract_enabled) c.contract += 1;
    }
    return c;
  }, [employees]);

  const visibleEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (activeTab === 'contract') {
        if (!e.contract_enabled) return false;
      } else {
        if (normalizeCategory(e.salarytype) !== activeTab) {
          return false;
        }
        if (otOnly && (!e.overtime_enabled || (e.resigndt && attDate && attDate >= String(e.resigndt).slice(0, 10)))) {
          return false;
        }
      }
      if (!q) return true;
      return (
        (e.empname || '').toLowerCase().includes(q) ||
        (e.uniqid || '').toLowerCase().includes(q)
      );
    });
  }, [employees, activeTab, search, otOnly, attDate]);

  const selectedContractEmp = useMemo(() => {
    if (activeTab !== 'contract') return null;
    const found = visibleEmployees.find((e) => e.uniqid === selectedContractUid);
    return found || visibleEmployees[0] || null;
  }, [activeTab, visibleEmployees, selectedContractUid]);

  if (!open) return null;

  const updateEmp = (uniqid, updater) => {
    setEmployees((prev) =>
      prev.map((e) => (e.uniqid === uniqid ? updater(e) : e))
    );
  };

  const handleBulkStatus = (statusVal) => {
    if (!canModify) return;
    const targetIds = new Set(
      visibleEmployees.filter((e) => !isEmpResigned(e)).map((e) => e.uniqid)
    );
    setEmployees((prev) =>
      prev.map((e) => (targetIds.has(e.uniqid) ? { ...e, status: statusVal } : e))
    );
    setBulkMenuOpen(false);
  };

  const handleSave = async () => {
    if (!canModify || saving) return;
    setSaving(true);
    setError('');
    try {
      const entries = employees
        .filter((e) => !isEmpResigned(e))
        .map((e) => ({
          uniqid: e.uniqid,
          status: e.status || '',
          ot_hours: e.overtime_enabled ? round2(Number(e.ot_input || 0)) : 0,
          piece_items: e.contract_enabled
            ? (e.contract_items || []).map((ci) => ({
                job_rate_id: ci.job_rate_id,
                quantity: round2(Number(ci.qty_input || 0)),
              }))
            : null,
        }));
      await saveDailyAttendanceDayDetail({
        att_date: attDate,
        company_id: companyId,
        entries,
      });
      onSaved?.();
      onClose?.();
    } catch (err) {
      setError(err.message || 'Failed to save attendance changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit Attendance — Day ${dayNumber}`}
    >
      <div className="h-[calc(100vh-88px)] max-w-6xl w-[95vw] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        {/* Sticky Modal Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              Edit Attendance — Day {dayNumber} ({fmtHeaderDate(attDate)})
            </h3>
            {isWednesday && (
              <span className="inline-flex items-center rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                Wednesday (WO)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Day Attendance Modal"
            className="text-slate-400 hover:text-slate-600 cursor-pointer p-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sticky Tab Bar */}
        <div className="shrink-0 px-4 sm:px-5 py-2.5 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5">
            {[
              { id: 'fixed', label: `Fixed (${tabCounts.fixed})` },
              { id: 'salary', label: `Salary (${tabCounts.salary})` },
              { id: 'daily_wages', label: `Daily Wages (${tabCounts.daily_wages})` },
              { id: 'contract', label: `Contract (${tabCounts.contract})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setBulkMenuOpen(false);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                  activeTab === t.id
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search Day Modal Employees"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee name or EMP-..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {loading ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading day attendance…
            </div>
          ) : activeTab !== 'contract' ? (
            <div className="flex-1 overflow-auto modern-scroll">
              <table className="w-full border-collapse text-xs">
                <thead className="sticky top-0 z-20 bg-slate-100 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-semibold text-slate-700 w-32 whitespace-nowrap">
                      Employee Code
                    </th>
                    <th className="px-3 py-2.5 text-left font-semibold text-slate-700">
                      Employee Name
                    </th>
                    <th className="px-3 py-2.5 text-left font-semibold text-slate-700 w-52 relative">
                      <div ref={bulkMenuRef} className="relative inline-flex items-center gap-1.5">
                        <span>Attendance Status</span>
                        {canModify && (
                          <button
                            type="button"
                            onClick={() => setBulkMenuOpen((prev) => !prev)}
                            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                          >
                            Bulk Apply
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        )}
                        {bulkMenuOpen && (
                          <div
                            role="menu"
                            aria-label="Bulk Apply Attendance Status"
                            className="absolute left-0 top-full mt-1 z-40 w-36 rounded-lg border border-slate-200 bg-white shadow-xl py-1 text-xs font-semibold"
                          >
                            {STATUS_OPTIONS.map((st) => (
                              <button
                                key={st}
                                type="button"
                                role="menuitem"
                                onClick={() => handleBulkStatus(st)}
                                className="block w-full px-3 py-1.5 text-left text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 cursor-pointer"
                              >
                                Mark all {st}
                              </button>
                            ))}
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => handleBulkStatus('')}
                              className="block w-full px-3 py-1.5 text-left text-rose-600 hover:bg-rose-50 border-t border-slate-100 cursor-pointer"
                            >
                              Clear all
                            </button>
                          </div>
                        )}
                      </div>
                    </th>
                    <th className="px-3 py-2 text-right font-semibold text-slate-700 w-36 whitespace-nowrap">
                      <div className="inline-flex flex-col items-end gap-1">
                        <span>OT Hours</span>
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            aria-label="Filter OT only"
                            checked={otOnly}
                            onChange={(e) => setOtOnly(e.target.checked)}
                            className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                          />
                          <span>OT only</span>
                        </label>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {visibleEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        No employees in this category.
                      </td>
                    </tr>
                  ) : (
                    visibleEmployees.map((emp) => {
                      const resigned = isEmpResigned(emp);
                      const otAllowed = emp.overtime_enabled && !resigned && canModify;
                      return (
                        <tr
                          key={emp.uniqid}
                          className={resigned ? 'bg-slate-50/80 text-slate-400' : 'hover:bg-slate-50/60'}
                        >
                          <td className="px-3 py-2 font-mono font-semibold text-slate-700 whitespace-nowrap">
                            {emp.uniqid}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`font-semibold ${resigned ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                                {emp.empname}
                              </span>
                              {resigned && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                                  <Lock className="w-2.5 h-2.5" />
                                  Resigned ({fmtDmy(emp.resigndt)})
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              aria-label={`Status for ${emp.uniqid}`}
                              disabled={resigned || !canModify}
                              value={emp.status || ''}
                              onChange={(e) =>
                                updateEmp(emp.uniqid, (cur) => ({ ...cur, status: e.target.value }))
                              }
                              className="w-full max-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                            >
                              <option value="">— Select —</option>
                              {STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {emp.overtime_enabled ? (
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`OT Hours for ${emp.uniqid}`}
                                disabled={!otAllowed}
                                value={emp.ot_input}
                                onChange={(e) => {
                                  const nextVal = sanitizeDecimal(e.target.value);
                                  updateEmp(emp.uniqid, (cur) => ({ ...cur, ot_input: nextVal }));
                                }}
                                className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-xs font-semibold tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                              />
                            ) : (
                              <span
                                aria-label={`OT Hours N/A for ${emp.uniqid}`}
                                className="inline-block w-24 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-center text-[11px] font-medium text-slate-400 select-none"
                              >
                                N/A
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            /* Contract Tab: Master-Detail Split Pane */
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
              {/* Left Employee List */}
              <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 overflow-y-auto modern-scroll max-h-48 md:max-h-none bg-slate-50/50 divide-y divide-slate-100">
                {visibleEmployees.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No contract employees found.
                  </div>
                ) : (
                  visibleEmployees.map((emp) => {
                    const isSelected = selectedContractEmp?.uniqid === emp.uniqid;
                    const resigned = isEmpResigned(emp);
                    return (
                      <button
                        key={emp.uniqid}
                        type="button"
                        onClick={() => setSelectedContractUid(emp.uniqid)}
                        className={`w-full px-3.5 py-2.5 text-left transition cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-indigo-50 border-l-4 border-l-indigo-600'
                            : 'hover:bg-white border-l-4 border-l-transparent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-mono font-semibold text-indigo-700">
                            {emp.uniqid}
                          </div>
                          <div
                            className={`text-xs font-semibold truncate ${
                              resigned ? 'line-through text-slate-400' : 'text-slate-900'
                            }`}
                          >
                            {emp.empname}
                          </div>
                        </div>
                        {resigned ? (
                          <span className="shrink-0 rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            Resigned
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {(emp.contract_items || []).length} items
                          </span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {/* Right Selected Contract Employee Detail */}
              <div className="md:col-span-8 flex-1 min-h-0 overflow-y-auto modern-scroll p-3 sm:p-4 space-y-3 bg-white">
                {!selectedContractEmp ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Select a contract employee to enter attendance and item quantities.
                  </div>
                ) : (() => {
                  const emp = selectedContractEmp;
                  const resigned = isEmpResigned(emp);
                  const otAllowed = emp.overtime_enabled && !resigned && canModify;
                  return (
                    <>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900">
                            {emp.uniqid} — {emp.empname}
                          </div>
                          {resigned && (
                            <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                              <Lock className="w-2.5 h-2.5" />
                              Resigned ({fmtDmy(emp.resigndt)}) — Locked
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                            <span>Status:</span>
                            <select
                              aria-label={`Contract status for ${emp.uniqid}`}
                              disabled={resigned || !canModify}
                              value={emp.status || ''}
                              onChange={(e) =>
                                updateEmp(emp.uniqid, (cur) => ({ ...cur, status: e.target.value }))
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                            >
                              <option value="">— Select —</option>
                              {STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                            <span>OT Hours:</span>
                            {emp.overtime_enabled ? (
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Contract OT Hours for ${emp.uniqid}`}
                                disabled={!otAllowed}
                                value={emp.ot_input}
                                onChange={(e) => {
                                  const nextVal = sanitizeDecimal(e.target.value);
                                  updateEmp(emp.uniqid, (cur) => ({ ...cur, ot_input: nextVal }));
                                }}
                                className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                              />
                            ) : (
                              <span className="inline-block w-16 rounded-lg border border-slate-200 bg-slate-100 px-2 py-1 text-center text-[11px] font-medium text-slate-400">
                                N/A
                              </span>
                            )}
                          </label>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead className="bg-slate-100 border-b border-slate-200">
                            <tr>
                              <th className="px-3 py-2 text-left font-semibold text-slate-700 w-24">
                                Short
                              </th>
                              <th className="px-3 py-2 text-left font-semibold text-slate-700">
                                Item / Operation
                              </th>
                              <th className="px-3 py-2 text-right font-semibold text-slate-700 w-24 whitespace-nowrap">
                                Rate / Pc
                              </th>
                              <th className="px-3 py-2 text-right font-semibold text-slate-700 w-28 whitespace-nowrap">
                                Qty
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(emp.contract_items || []).length === 0 ? (
                              <tr>
                                <td
                                  colSpan={4}
                                  className="px-3 py-6 text-center text-slate-500"
                                >
                                  No contract items assigned to this employee.
                                </td>
                              </tr>
                            ) : (
                              (emp.contract_items || []).map((ci) => {
                                const hasDistinctOp =
                                  ci.operation_name && ci.operation_name !== ci.item_name;
                                const showRate =
                                  canViewRates &&
                                  ci.rate_per_piece !== null &&
                                  ci.rate_per_piece !== undefined;
                                return (
                                  <tr key={ci.job_rate_id} className="hover:bg-slate-50/70">
                                    <td className="px-3 py-1.5 font-mono text-[11px] text-indigo-700 whitespace-nowrap">
                                      {ci.short_name || '—'}
                                    </td>
                                    <td className="px-3 py-1.5 font-medium text-slate-900">
                                      {ci.item_name}
                                      {hasDistinctOp ? ` — ${ci.operation_name}` : ''}
                                    </td>
                                    <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">
                                      {showRate ? (
                                        <span className="text-slate-700 font-medium">
                                          {fmtCompactRate(ci.rate_per_piece)}
                                        </span>
                                      ) : (
                                        <span
                                          title="Admin only"
                                          aria-label="Rate hidden (Admin only)"
                                          className="inline-flex items-center justify-end gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500 select-none"
                                        >
                                          <Lock className="w-3 h-3 text-slate-400" />
                                          <span>••••</span>
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-1.5 text-right">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        aria-label={`Qty for ${ci.item_name}`}
                                        disabled={resigned || !canModify}
                                        value={ci.qty_input}
                                        onChange={(e) => {
                                          const nextQty = sanitizeDecimal(e.target.value);
                                          updateEmp(emp.uniqid, (cur) => ({
                                            ...cur,
                                            contract_items: (cur.contract_items || []).map((x) =>
                                              x.job_rate_id === ci.job_rate_id
                                                ? { ...x, qty_input: nextQty }
                                                : x
                                            ),
                                          }));
                                        }}
                                        className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                                      />
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Modal Footer */}
        <div className="shrink-0 px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-rose-700 font-medium">{error}</div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canModify || loading || saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
