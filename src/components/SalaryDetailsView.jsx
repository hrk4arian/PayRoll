import { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Loader2, Printer, Search, Upload, User } from 'lucide-react';
import { fetchSalarySlips } from '../api/payrollApi';
import {
  KEYBOARD_HIGHLIGHT_ROW_CLASS,
  useKeyboardListNavigation,
} from '../hooks/useKeyboardListNavigation';

function fmt2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function fmtDays(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export default function SalaryDetailsView({
  activeCompany = null,
  refreshKey = 0,
  parsingSalaryPdf = false,
  onUploadSalaryPdf,
  onImportSalarySheet,
  onPrintWageRegister,
  onPrintSlip,
  onPrintMonthlySlips,
  onOpenEmployee,
}) {
  const [selectedMonth, setSelectedMonth] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [slips, setSlips] = useState([]);
  const [availableMonths, setAvailableMonths] = useState([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const res = await fetchSalarySlips({
          month_year: selectedMonth,
          company_id: activeCompany?.id || null,
        });
        if (cancelled) return;
        setSlips(res.slips || []);
        setAvailableMonths(res.available_months || []);
        if (!selectedMonth && res.available_months?.length > 0) {
          setSelectedMonth(res.available_months[0]);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load monthly salary details.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedMonth, activeCompany?.id, refreshKey]);

  const filteredSlips = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return slips;
    return slips.filter(
      (s) =>
        (s.empname || '').toLowerCase().includes(q) ||
        (s.uniqid || '').toLowerCase().includes(q) ||
        (s.pfno || '').toLowerCase().includes(q)
    );
  }, [slips, search]);

  const totals = useMemo(() => {
    const acc = { p_day: 0, gross: 0, pf: 0, esic: 0, pt: 0, net_salary: 0 };
    for (const s of filteredSlips) {
      acc.p_day += Number(s.pres_days) || 0;
      acc.gross += Number(s.gross) || 0;
      acc.pf += Number(s.pf) || 0;
      acc.esic += Number(s.esic) || 0;
      acc.pt += Number(s.pt) || 0;
      acc.net_salary += Number(s.net_salary) || 0;
    }
    return acc;
  }, [filteredSlips]);

  const salaryNav = useKeyboardListNavigation({
    itemsCount: filteredSlips.length,
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white rounded-xl border border-slate-200 shadow-xs">
      {/* Header & Controls */}
      <div className="shrink-0 px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-200 bg-slate-50/80 rounded-t-xl flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Monthly Salary Details</h2>
          <p className="text-xs text-slate-500">
            {activeCompany?.company_name
              ? `${activeCompany.company_name} • `
              : ''}
            All employees for the selected payroll period
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter employee or code..."
              className="rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <select
            aria-label="Salary Details Month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
          >
            {availableMonths.length === 0 ? (
              <option value="">No Months Imported</option>
            ) : (
              availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))
            )}
          </select>

          <button
            type="button"
            onClick={onImportSalarySheet}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Import Salary Sheet (.xlsx/.csv)
          </button>

          <button
            type="button"
            disabled={parsingSalaryPdf}
            onClick={onUploadSalaryPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            {parsingSalaryPdf ? 'Parsing Salary PDF…' : 'Upload Salary PDF'}
          </button>

          <button
            type="button"
            disabled={filteredSlips.length === 0}
            onClick={() => onPrintWageRegister && onPrintWageRegister()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-45"
          >
            <Printer className="w-3.5 h-3.5 text-emerald-600" />
            Wage Register (Form-1/13)
          </button>

          <button
            type="button"
            disabled={filteredSlips.length === 0}
            onClick={() => onPrintMonthlySlips && onPrintMonthlySlips(selectedMonth)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-45"
          >
            <Printer className="w-3.5 h-3.5 text-indigo-600" />
            Print Monthly Slips
          </button>
        </div>
      </div>

      {/* Table */}
      {error && (
        <div className="shrink-0 px-5 py-3 bg-rose-50 border-b border-rose-200 text-xs text-rose-700">
          {error}
        </div>
      )}

      <div
        tabIndex={0}
        onKeyDown={salaryNav.handleContainerKeyDown}
        className="flex-1 min-h-0 overflow-auto modern-scroll focus:outline-none"
      >
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold w-10">Sr.</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold w-24">Code</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold min-w-[160px]">Employee Name</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">P_Day</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">Gross</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">P. F.</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">E.S.I.</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">P. T.</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right">Net Pay</th>
              <th className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 px-2.5 py-2.5 font-semibold text-right whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {loading ? (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                    Loading monthly salary register…
                  </span>
                </td>
              </tr>
            ) : filteredSlips.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                  No salary records found for this month. Click <strong>Upload Salary PDF</strong> to import a register.
                </td>
              </tr>
            ) : (
              filteredSlips.map((s, idx) => (
                <tr
                  key={`${s.ldgno}-${s.month_year}-${s.sr_no}`}
                  ref={salaryNav.registerRowRef(idx)}
                  onClick={() => salaryNav.focusIndex(idx, false)}
                  className={`cursor-pointer transition-colors ${
                    salaryNav.activeIndex === idx ? KEYBOARD_HIGHLIGHT_ROW_CLASS : 'hover:bg-slate-50/80'
                  }`}
                >
                  <td className="px-2.5 py-2 font-mono text-slate-500">{s.sr_no}</td>
                  <td className="px-2.5 py-2 font-semibold text-indigo-700 whitespace-nowrap">{s.uniqid}</td>
                  <td className="px-2.5 py-2 font-medium text-slate-900">{s.empname}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{fmtDays(s.pres_days)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{fmt2(s.gross)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{fmt2(s.pf)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{fmt2(s.esic)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums">{fmt2(s.pt)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums font-semibold text-slate-900">
                    {fmt2(s.net_salary)}
                  </td>
                  <td className="px-2.5 py-2 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPrintSlip && onPrintSlip(s)}
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" />
                        Form V Slip
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenEmployee && onOpenEmployee(s.ldgno)}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <User className="w-3 h-3" />
                        Employee
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {filteredSlips.length > 0 && (
            <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold text-slate-900">
              <tr>
                <td colSpan={3} className="px-2.5 py-2.5">
                  Totals ({filteredSlips.length} Employees)
                </td>
                <td className="px-2.5 py-2.5 text-right tabular-nums">{fmtDays(totals.p_day)}</td>
                <td className="px-2.5 py-2.5 text-right tabular-nums">{fmt2(totals.gross)}</td>
                <td className="px-2.5 py-2.5 text-right tabular-nums">{fmt2(totals.pf)}</td>
                <td className="px-2.5 py-2.5 text-right tabular-nums">{fmt2(totals.esic)}</td>
                <td className="px-2.5 py-2.5 text-right tabular-nums">{fmt2(totals.pt)}</td>
                <td className="px-2.5 py-2.5 text-right tabular-nums text-emerald-700">
                  {fmt2(totals.net_salary)}
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
