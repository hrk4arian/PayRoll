import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Loader2, Printer, X } from 'lucide-react';
import { fetchStatutoryReport } from '../api/payrollApi';

function fmt2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function fmtDays(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function csvCell(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsv(filename, headers, rows) {
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function StatutoryReportModal({
  open,
  activeCompany = null,
  companies = [],
  onClose,
}) {
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'pf' | 'esic' | 'pt'
  const [selectedMonth, setSelectedMonth] = useState('');
  const [overrideCompanyId, setOverrideCompanyId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab('summary');
    setOverrideCompanyId(null);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const res = await fetchStatutoryReport({
          month_year: selectedMonth,
          company_id: overrideCompanyId || activeCompany?.id || null,
        });
        if (cancelled) return;
        setReport(res);
        if (!selectedMonth && res.month_year) {
          setSelectedMonth(res.month_year);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load statutory report.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, selectedMonth, overrideCompanyId, activeCompany?.id]);

  const resolvedCompany = useMemo(() => {
    if (overrideCompanyId) {
      const found = companies.find((c) => c.id === Number(overrideCompanyId));
      if (found) return found;
    }
    return report?.company || activeCompany || companies.find((c) => c.is_active) || companies[0] || null;
  }, [overrideCompanyId, companies, report?.company, activeCompany]);

  if (!open) return null;

  const monthSlug = (report?.month_year || selectedMonth || 'report').replace(/\s+/g, '');

  const handleExportCsv = () => {
    if (!report) return;
    if (activeTab === 'pf') {
      downloadCsv(
        `PF_Challan_${monthSlug}.csv`,
        ['Sr', 'UAN No', 'PF No', 'Employee Name', 'PF Wages', 'PF 12%', 'Employer 3.67%', 'Pension 8.33%'],
        report.pf_rows.map((r) => [
          r.sr,
          r.uanno,
          r.pfno,
          r.empname,
          fmt2(r.pf_wages),
          fmt2(r.pf_total),
          fmt2(r.pf_367),
          fmt2(r.pension_833),
        ])
      );
    } else if (activeTab === 'esic') {
      downloadCsv(
        `ESIC_Challan_${monthSlug}.csv`,
        ['Sr', 'ESIC No', 'Employee Name', 'P_Day', 'ESI Wages', 'Employee 0.75%'],
        report.esic_rows.map((r) => [
          r.sr,
          r.esino,
          r.empname,
          fmtDays(r.p_day),
          fmt2(r.esi_wages),
          fmt2(r.employee_share_075),
        ])
      );
    } else if (activeTab === 'pt') {
      downloadCsv(
        `PT_Statement_${monthSlug}.csv`,
        ['Sr', 'Employee Name', 'Gross', 'P.T.', 'Remarks'],
        report.pt_rows.map((r) => [
          r.sr,
          r.empname,
          fmt2(r.gross),
          fmt2(r.pt),
          r.remarks,
        ])
      );
    } else {
      downloadCsv(
        `Statutory_Summary_${monthSlug}.csv`,
        ['Statement', 'Metric', 'Value'],
        [
          ['Company', 'Name', resolvedCompany?.company_name || ''],
          ['Month', 'Period', report.month_year],
          ['PF', 'Employees With PF', report.pf_summary.employees_with_pf],
          ['PF', 'Total PF Wages', fmt2(report.pf_summary.total_pf_wages)],
          ['PF', 'Employee PF 12%', fmt2(report.pf_summary.total_pf_12)],
          ['PF', 'Employer 3.67%', fmt2(report.pf_summary.total_367)],
          ['PF', 'Pension 8.33%', fmt2(report.pf_summary.total_833)],
          ['PF', 'Total PF Challan', fmt2(report.pf_summary.total_challan)],
          ['ESIC', 'Employees Covered', report.esic_summary.employees_covered],
          ['ESIC', 'Total ESI Wages', fmt2(report.esic_summary.total_esi_wages)],
          ['ESIC', 'Employee 0.75%', fmt2(report.esic_summary.employee_075)],
          ['ESIC', 'Employer 3.25%', fmt2(report.esic_summary.employer_325)],
          ['ESIC', 'Total ESIC', fmt2(report.esic_summary.total_esic)],
          ['PT', 'Total Employees', report.pt_summary.total_employees],
          ['PT', 'Total Gross', fmt2(report.pt_summary.total_gross)],
          ['PT', 'Total P.T.', fmt2(report.pt_summary.total_pt)],
        ]
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Statutory Reports (PF / ESIC / P.T.)"
      className="stat-print-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .stat-print-overlay,
          .stat-print-area,
          .stat-print-area * {
            visibility: visible !important;
          }
          .stat-print-overlay {
            position: static !important;
            background: transparent !important;
            padding: 0 !important;
          }
          .stat-print-chrome {
            display: none !important;
          }
          .stat-print-area {
            overflow: visible !important;
            max-height: none !important;
            background: #fff !important;
            padding: 0 !important;
          }
        }
      `}</style>

      <div className="w-[95vw] max-w-6xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Top Modal Bar */}
        <div className="stat-print-chrome flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-slate-900 text-white">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
            <span className="text-sm font-semibold">Statutory Reports (PF / ESIC / P.T.)</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {report?.available_months?.length > 0 && (
              <select
                aria-label="Statutory Report Month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-white focus:outline-none"
              >
                {report.available_months.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}

            {companies.length > 1 && (
              <select
                aria-label="Statutory Report Company"
                value={resolvedCompany?.id || ''}
                onChange={(e) => setOverrideCompanyId(Number(e.target.value) || null)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-white focus:outline-none"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              disabled={!report || loading}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              disabled={!report || loading}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Report
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
              aria-label="Close statutory reports modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="stat-print-chrome px-5 pt-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap gap-1.5">
          {[
            { id: 'summary', label: 'Combined Summary' },
            { id: 'pf', label: `PF Challan Statement (${report?.pf_rows?.length ?? 0})` },
            { id: 'esic', label: `ESIC Challan Statement (${report?.esic_rows?.length ?? 0})` },
            { id: 'pt', label: `P.T. Statement (${report?.pt_rows?.length ?? 0})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg border border-b-0 transition cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-white text-indigo-700 border-slate-200'
                  : 'bg-transparent text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Printable Report Content */}
        <div className="stat-print-area flex-1 overflow-auto p-5 space-y-5 text-xs">
          {/* Active Company Header Banner */}
          <div className="rounded-lg border border-slate-300 bg-slate-50 p-4 text-center space-y-1">
            <h2 className="text-base font-bold uppercase text-slate-900">
              {resolvedCompany?.company_name || 'Company Name Not Configured'}
            </h2>
            {resolvedCompany?.address ? (
              <p className="text-xs text-slate-600">{resolvedCompany.address}</p>
            ) : null}
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-slate-700 pt-1">
              <span>
                P.F. Code: <strong>{resolvedCompany?.pf_no || '—'}</strong>
              </span>
              <span>
                E.S.I. Code: <strong>{resolvedCompany?.esi_no || '—'}</strong>
              </span>
              {resolvedCompany?.pan_no ? (
                <span>
                  PAN: <strong>{resolvedCompany.pan_no}</strong>
                </span>
              ) : null}
              <span>
                Month: <strong>{report?.month_year || selectedMonth || '—'}</strong>
              </span>
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              Computing statutory statements…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-rose-700">
              {error}
            </div>
          ) : !report ? null : (
            <>
              {activeTab === 'summary' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* PF Summary Card */}
                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <div className="bg-indigo-50 px-4 py-2.5 font-bold text-indigo-900 border-b border-indigo-100">
                      PF Challan Summary (EPF / EPS / EDLI)
                    </div>
                    <div className="p-4 space-y-1.5">
                      <div className="flex justify-between">
                        <span>Employees With PF</span>
                        <strong>{report.pf_summary.employees_with_pf}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Employees Without PF</span>
                        <strong>{report.pf_summary.employees_without_pf}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Salary Without PF</span>
                        <span className="tabular-nums">{fmt2(report.pf_summary.salary_without_pf)}</span>
                      </div>
                      <div className="flex justify-between pt-1.5 border-t border-slate-200">
                        <span>Total PF Wages</span>
                        <strong className="tabular-nums">{fmt2(report.pf_summary.total_pf_wages)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>A/c 1 Employee (12%)</span>
                        <span className="tabular-nums">{fmt2(report.pf_summary.ac_1_emp_12)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>A/c 1 Employer (3.67%)</span>
                        <span className="tabular-nums">{fmt2(report.pf_summary.ac_1_er_367)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>A/c 10 Pension (8.33%)</span>
                        <span className="tabular-nums">{fmt2(report.pf_summary.ac_10_pension_833)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>A/c 2 Admin (0.50%)</span>
                        <span className="tabular-nums">{fmt2(report.pf_summary.ac_2_admin_050)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>A/c 21 EDLI (0.50%)</span>
                        <span className="tabular-nums">{fmt2(report.pf_summary.ac_21_edli_050)}</span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-slate-300 font-bold text-indigo-900">
                        <span>Total PF Challan</span>
                        <span className="tabular-nums">{fmt2(report.pf_summary.total_challan)}</span>
                      </div>
                    </div>
                  </div>

                  {/* ESIC Summary Card */}
                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <div className="bg-emerald-50 px-4 py-2.5 font-bold text-emerald-900 border-b border-emerald-100">
                      ESIC Challan Summary
                    </div>
                    <div className="p-4 space-y-1.5">
                      <div className="flex justify-between">
                        <span>Employees Covered</span>
                        <strong>{report.esic_summary.employees_covered}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Total ESI Wages</span>
                        <strong className="tabular-nums">{fmt2(report.esic_summary.total_esi_wages)}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Employee Share (0.75%)</span>
                        <span className="tabular-nums">{fmt2(report.esic_summary.employee_075)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Employer Share (3.25%)</span>
                        <span className="tabular-nums">{fmt2(report.esic_summary.employer_325)}</span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-slate-300 font-bold text-emerald-900">
                        <span>Total ESIC Payable</span>
                        <span className="tabular-nums">{fmt2(report.esic_summary.total_esic)}</span>
                      </div>
                    </div>
                  </div>

                  {/* P.T. Summary Card */}
                  <div className="rounded-lg border border-slate-200 overflow-hidden">
                    <div className="bg-amber-50 px-4 py-2.5 font-bold text-amber-900 border-b border-amber-100">
                      Professional Tax (P.T.) Summary
                    </div>
                    <div className="p-4 space-y-1.5">
                      <div className="flex justify-between">
                        <span>Total Employees</span>
                        <strong>{report.pt_summary.total_employees}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>Total Gross Salary</span>
                        <strong className="tabular-nums">{fmt2(report.pt_summary.total_gross)}</strong>
                      </div>
                      <div className="pt-1.5 border-t border-slate-200 space-y-1">
                        {report.pt_summary.slabs.map((s) => (
                          <div key={s.slab} className="flex justify-between text-slate-600">
                            <span>
                              Slab Rs. {Number(s.slab)} ({s.count} emp)
                            </span>
                            <span className="tabular-nums">{fmt2(s.amount)}</span>
                          </div>
                        ))}
                      </div>
                      <div className="flex justify-between pt-2 border-t border-slate-300 font-bold text-amber-900">
                        <span>Total P.T. Payable</span>
                        <span className="tabular-nums">{fmt2(report.pt_summary.total_pt)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'pf' && (
                <div className="space-y-3">
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Sr.</th>
                          <th className="px-3 py-2 font-semibold">UAN No.</th>
                          <th className="px-3 py-2 font-semibold">PF No.</th>
                          <th className="px-3 py-2 font-semibold">Employee Name</th>
                          <th className="px-3 py-2 font-semibold text-right">PF Wages</th>
                          <th className="px-3 py-2 font-semibold text-right">PF 12%</th>
                          <th className="px-3 py-2 font-semibold text-right">ER 3.67%</th>
                          <th className="px-3 py-2 font-semibold text-right">Pension 8.33%</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.pf_rows.map((r) => (
                          <tr key={`${r.ldgno}-${r.sr}`}>
                            <td className="px-3 py-2 font-mono">{r.sr}</td>
                            <td className="px-3 py-2">{r.uanno || '—'}</td>
                            <td className="px-3 py-2">{r.pfno || '—'}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">{r.empname}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmt2(r.pf_wages)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmt2(r.pf_total)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmt2(r.pf_367)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmt2(r.pension_833)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                        <tr>
                          <td colSpan={4} className="px-3 py-2">
                            Totals ({report.pf_summary.employees_with_pf} with PF,{' '}
                            {report.pf_summary.employees_without_pf} without PF — Salary without PF:{' '}
                            {fmt2(report.pf_summary.salary_without_pf)})
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {fmt2(report.pf_summary.total_pf_wages)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {fmt2(report.pf_summary.total_pf_12)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {fmt2(report.pf_summary.total_367)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {fmt2(report.pf_summary.total_833)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'esic' && (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Sr.</th>
                        <th className="px-3 py-2 font-semibold">ESIC No.</th>
                        <th className="px-3 py-2 font-semibold">Employee Name</th>
                        <th className="px-3 py-2 font-semibold text-right">P_Day</th>
                        <th className="px-3 py-2 font-semibold text-right">ESI Wages</th>
                        <th className="px-3 py-2 font-semibold text-right">Employee 0.75%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.esic_rows.map((r) => (
                        <tr key={`${r.ldgno}-${r.sr}`}>
                          <td className="px-3 py-2 font-mono">{r.sr}</td>
                          <td className="px-3 py-2">{r.esino || '—'}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{r.empname}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtDays(r.p_day)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmt2(r.esi_wages)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {fmt2(r.employee_share_075)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                      <tr>
                        <td colSpan={4} className="px-3 py-2">
                          Totals (Employer 3.25%: {fmt2(report.esic_summary.employer_325)} • Total
                          ESIC: {fmt2(report.esic_summary.total_esic)})
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {fmt2(report.esic_summary.total_esi_wages)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {fmt2(report.esic_summary.employee_075)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {activeTab === 'pt' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5">
                    <span className="font-semibold text-slate-700">Slab Breakdown:</span>
                    {report.pt_summary.slabs.map((s) => (
                      <span key={s.slab} className="text-slate-700">
                        Rs. {Number(s.slab)} × {s.count} = <strong>{fmt2(s.amount)}</strong>
                      </span>
                    ))}
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Sr.</th>
                          <th className="px-3 py-2 font-semibold">Employee Name</th>
                          <th className="px-3 py-2 font-semibold text-right">Gross</th>
                          <th className="px-3 py-2 font-semibold text-right">P.T.</th>
                          <th className="px-3 py-2 font-semibold">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.pt_rows.map((r) => (
                          <tr key={`${r.ldgno}-${r.sr}`}>
                            <td className="px-3 py-2 font-mono">{r.sr}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">{r.empname}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmt2(r.gross)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{fmt2(r.pt)}</td>
                            <td className="px-3 py-2 text-slate-600">{r.remarks}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 border-t-2 border-slate-300 font-bold">
                        <tr>
                          <td colSpan={2} className="px-3 py-2">
                            Totals ({report.pt_summary.total_employees} Employees)
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {fmt2(report.pt_summary.total_gross)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {fmt2(report.pt_summary.total_pt)}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
