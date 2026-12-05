import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  X,
} from 'lucide-react';
import { isoToDisplayDate } from './DateMaskInput';

function fmt2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

export default function SalaryPdfImportModal({
  open,
  parsedData,
  employees = [],
  importing = false,
  onConfirm,
  onClose,
}) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'matched' | 'unmatched'

  useEffect(() => {
    if (!open || !parsedData) {
      setRows([]);
      setFilter('all');
      return;
    }
    setRows((parsedData.rows || []).map((r, idx) => ({ ...r, _rowIndex: idx })));
    setFilter('all');
  }, [open, parsedData]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !importing) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, importing, onClose]);

  const counts = useMemo(() => {
    let matched = 0;
    let unmatched = 0;
    let selected = 0;
    for (const r of rows) {
      if (r.match_status === 'matched' && r.matched_ldgno) {
        matched += 1;
      } else {
        unmatched += 1;
      }
      if (r.include && r.matched_ldgno) {
        selected += 1;
      }
    }
    return { total: rows.length, matched, unmatched, selected };
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (filter === 'matched') {
      return rows.filter((r) => r.match_status === 'matched' && r.matched_ldgno);
    }
    if (filter === 'unmatched') {
      return rows.filter((r) => !(r.match_status === 'matched' && r.matched_ldgno));
    }
    return rows;
  }, [rows, filter]);

  const totals = useMemo(() => {
    const acc = { p_day: 0, gross: 0, pf: 0, esi: 0, pt: 0, net_pay: 0 };
    for (const r of rows) {
      acc.p_day += Number(r.p_day) || 0;
      acc.gross += Number(r.gross) || 0;
      acc.pf += Number(r.pf) || 0;
      acc.esi += Number(r.esi) || 0;
      acc.pt += Number(r.pt) || 0;
      acc.net_pay += Number(r.net_pay) || 0;
    }
    return acc;
  }, [rows]);

  if (!open || !parsedData) return null;

  const handleToggleInclude = (rowIndex) => {
    setRows((prev) =>
      prev.map((r) => (r._rowIndex === rowIndex ? { ...r, include: !r.include } : r))
    );
  };

  const handleAssignEmployee = (rowIndex, ldgnoStr) => {
    const ldgno = ldgnoStr ? Number(ldgnoStr) : null;
    const emp = employees.find((e) => e.ldgno === ldgno) || null;
    setRows((prev) =>
      prev.map((r) => {
        if (r._rowIndex !== rowIndex) return r;
        if (!emp) {
          return {
            ...r,
            matched_ldgno: null,
            matched_uniqid: '',
            matched_empname: '',
            match_method: 'unmatched',
            match_status: 'unmatched',
            include: false,
          };
        }
        return {
          ...r,
          matched_ldgno: emp.ldgno,
          matched_uniqid: emp.uniqid || '',
          matched_empname: emp.empname || '',
          match_method: 'manual',
          match_status: 'matched',
          include: true,
        };
      })
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Salary Register PDF Import Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !importing) onClose();
      }}
    >
      <div className="w-full max-w-6xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">
                Salary Register PDF Preview — {parsedData.file_name}
              </h3>
              <p className="text-xs text-slate-300 truncate">
                Month: <strong>{parsedData.month_label}</strong>
                {parsedData.payment_date
                  ? ` • Date of Payment: ${isoToDisplayDate(parsedData.payment_date)}`
                  : ''}
                {` • Day's of Working: ${fmt2(parsedData.working_days)}`}
                {parsedData.categories?.length
                  ? ` • Categories: ${parsedData.categories.join(', ')}`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer disabled:opacity-50"
            aria-label="Close salary PDF import modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary & Filter Bar */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`rounded-full px-3 py-1 text-xs font-semibold border cursor-pointer transition ${
                filter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
            >
              All ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setFilter('matched')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold border cursor-pointer transition ${
                filter === 'matched'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Matched ({counts.matched})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unmatched')}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold border cursor-pointer transition ${
                filter === 'unmatched'
                  ? 'bg-amber-700 text-white border-amber-700'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Unmatched ({counts.unmatched})
            </button>
          </div>

          <div className="text-xs text-slate-600">
            Ready to import <strong className="text-slate-900">{counts.selected}</strong> matched
            employee row(s) into <code className="text-indigo-700 font-semibold">empsalarytrn</code>
          </div>
        </div>

        {/* Preview Table */}
        <div className="flex-1 overflow-auto modern-scroll">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700">
              <tr>
                <th className="px-3 py-2.5 font-semibold w-10 text-center">Import</th>
                <th className="px-3 py-2.5 font-semibold w-12">Sr.</th>
                <th className="px-3 py-2.5 font-semibold min-w-[200px]">PDF Employee / PF / UAN</th>
                <th className="px-3 py-2.5 font-semibold min-w-[220px]">Matched Employee</th>
                <th className="px-3 py-2.5 font-semibold text-right">P_Day</th>
                <th className="px-3 py-2.5 font-semibold text-right">Gross</th>
                <th className="px-3 py-2.5 font-semibold text-right">P. F.</th>
                <th className="px-3 py-2.5 font-semibold text-right">E.S.I.</th>
                <th className="px-3 py-2.5 font-semibold text-right">P. T</th>
                <th className="px-3 py-2.5 font-semibold text-right">Net Pay</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-slate-500">
                    No rows match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isMatched = Boolean(row.matched_ldgno);
                  return (
                    <tr
                      key={`${row._rowIndex}-${row.sr_no}-${row.employee_name}`}
                      className={isMatched ? 'hover:bg-slate-50/80' : 'bg-amber-50/35 hover:bg-amber-50/60'}
                    >
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(row.include && isMatched)}
                          disabled={!isMatched}
                          onChange={() => handleToggleInclude(row._rowIndex)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-40"
                        />
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-500">{row.sr_no}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">{row.employee_name}</div>
                        <div className="text-[11px] text-slate-500 space-x-2">
                          {row.pf_no ? <span>PF: {row.pf_no}</span> : null}
                          {row.uan_no ? <span>UAN: {row.uan_no}</span> : null}
                          {row.category ? <span>[{row.category}]</span> : null}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={row.matched_ldgno || ''}
                          onChange={(e) => handleAssignEmployee(row._rowIndex, e.target.value)}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
                        >
                          <option value="">-- Unmatched (Skip) --</option>
                          {employees.map((emp) => (
                            <option key={emp.ldgno} value={emp.ldgno}>
                              {emp.uniqid} — {emp.empname}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt2(row.p_day)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">
                        {fmt2(row.gross)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt2(row.pf)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt2(row.esi)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{fmt2(row.pt)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">
                        {fmt2(row.net_pay)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {isMatched ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3 h-3" />
                            Matched ({row.match_method})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <AlertTriangle className="w-3 h-3" />
                            Unmatched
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

        {/* Footer Totals & Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <span>
              Total P_Day: <strong className="tabular-nums">{fmt2(totals.p_day)}</strong>
            </span>
            <span>
              Gross: <strong className="tabular-nums">{fmt2(totals.gross)}</strong>
            </span>
            <span>
              PF: <strong className="tabular-nums">{fmt2(totals.pf)}</strong>
            </span>
            <span>
              ESI: <strong className="tabular-nums">{fmt2(totals.esi)}</strong>
            </span>
            <span>
              PT: <strong className="tabular-nums">{fmt2(totals.pt)}</strong>
            </span>
            <span>
              Net Pay:{' '}
              <strong className="tabular-nums text-emerald-700">{fmt2(totals.net_pay)}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || counts.selected === 0 || !parsedData.emthyr}
              onClick={() => onConfirm(rows)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              {importing ? 'Importing…' : `Confirm Import (${counts.selected})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
