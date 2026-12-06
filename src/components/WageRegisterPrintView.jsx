import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import { fetchSalarySlips } from '../api/payrollApi';
import { isoToDisplayDate } from './DateMaskInput';

function fmt2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function fmtDays(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
}

export default function WageRegisterPrintView({
  open,
  activeCompany = null,
  companies = [],
  previewOverride = null, // optional { meta, rows } from Preview Grid
  onClose,
}) {
  const [selectedMonth, setSelectedMonth] = useState('');
  const [loading, setLoading] = useState(false);
  const [slips, setSlips] = useState([]);
  const [availableMonths, setAvailableMonths] = useState([]);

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
    if (!open || previewOverride) return;
    let cancelled = false;
    setLoading(true);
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
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, selectedMonth, activeCompany?.id, previewOverride]);

  const resolvedCompany =
    activeCompany || companies.find((c) => c.is_active) || companies[0] || null;

  const registerRows = useMemo(() => {
    if (previewOverride?.rows) {
      return previewOverride.rows.map((r, i) => ({
        sr: i + 1,
        empname: r.matched_empname || r.employee_name,
        category: r.category || 'GENERAL',
        pfno: r.pfno || '',
        esino: r.esino || '',
        uanno: r.uanno || '',
        p_day: r.p_day,
        basic_da: r.basic_da,
        hra: r.hra,
        ot: r.ot_amt,
        gross: r.gross,
        pf: r.pf,
        esic: r.esic,
        pt: r.pt,
        advance: r.advance,
        loan: r.loan,
        total_deduc: r.total_deduc,
        net_pay: r.net_pay,
      }));
    }
    return slips.map((s) => ({
      sr: s.sr_no,
      empname: s.empname,
      category: s.category || 'GENERAL',
      pfno: s.pfno || '',
      esino: s.esino || '',
      uanno: s.uanno || '',
      p_day: s.pres_days,
      basic_da: s.basic_da,
      hra: s.hra,
      ot: s.ot,
      gross: s.gross,
      pf: s.pf,
      esic: s.esic,
      pt: s.pt,
      advance: s.advan,
      loan: s.loan,
      total_deduc: s.total_deduction,
      net_pay: s.net_salary,
    }));
  }, [previewOverride, slips]);

  const totals = useMemo(() => {
    const acc = { p_day: 0, basic_da: 0, hra: 0, ot: 0, gross: 0, pf: 0, esic: 0, pt: 0, total_deduc: 0, net_pay: 0 };
    for (const r of registerRows) {
      acc.p_day += Number(r.p_day) || 0;
      acc.basic_da += Number(r.basic_da) || 0;
      acc.hra += Number(r.hra) || 0;
      acc.ot += Number(r.ot) || 0;
      acc.gross += Number(r.gross) || 0;
      acc.pf += Number(r.pf) || 0;
      acc.esic += Number(r.esic) || 0;
      acc.pt += Number(r.pt) || 0;
      acc.total_deduc += Number(r.total_deduc) || 0;
      acc.net_pay += Number(r.net_pay) || 0;
    }
    return acc;
  }, [registerRows]);

  if (!open) return null;

  const monthLabel = previewOverride?.meta?.month_year || selectedMonth || '—';
  const payDate = previewOverride?.meta?.payment_date
    ? isoToDisplayDate(previewOverride.meta.payment_date)
    : slips[0]?.payment_date
      ? isoToDisplayDate(slips[0].payment_date)
      : '';
  const workDays = previewOverride?.meta?.working_days || slips[0]?.working_days || '27.00';

  const handleExportCsv = () => {
    const headers = [
      'Sr',
      'Category',
      'Employee Name',
      'PF No',
      'ESI No',
      'UAN',
      'P_Day',
      'Basic+DA',
      'HRA',
      'OT',
      'Gross',
      'PF',
      'ESIC',
      'PT',
      'Total Deduc',
      'Net Pay',
    ];
    const lines = [
      headers.join(','),
      ...registerRows.map((r) =>
        [
          r.sr,
          r.category,
          `"${String(r.empname || '').replace(/"/g, '""')}"`,
          r.pfno,
          r.esino,
          r.uanno,
          fmtDays(r.p_day),
          fmt2(r.basic_da),
          fmt2(r.hra),
          fmt2(r.ot),
          fmt2(r.gross),
          fmt2(r.pf),
          fmt2(r.esic),
          fmt2(r.pt),
          fmt2(r.total_deduc),
          fmt2(r.net_pay),
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Wage_Register_Form1_${monthLabel.replace(/\s+/g, '')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Form-1 / Form-13 Wage Register"
      className="wage-reg-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .wage-reg-overlay, .wage-reg-sheet, .wage-reg-sheet * { visibility: visible !important; }
          .wage-reg-overlay { position: static !important; background: transparent !important; padding: 0 !important; }
          .wage-reg-chrome { display: none !important; }
          .wage-reg-sheet { overflow: visible !important; max-height: none !important; padding: 0 !important; }
        }
      `}</style>
      <div className="w-[96vw] max-w-7xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[93vh]">
        <div className="wage-reg-chrome flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-slate-900 text-white">
          <div className="text-sm font-semibold">
            Form-1 / Form-13 — Register of Wages, Overtime and Deductions ({registerRows.length} Rows)
          </div>
          <div className="flex items-center gap-2">
            {!previewOverride && availableMonths.length > 0 && (
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-white"
              >
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Register
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 cursor-pointer"
              aria-label="Close wage register"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="wage-reg-sheet flex-1 overflow-auto p-5 space-y-3 text-xs text-black">
          <div className="border border-black p-3 space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="font-bold">Form-1 / Form-13</span>
              <span>Register of Wages, Overtime and Deductions (See Rule-17 &amp; 42 / Rules-29 &amp; 38)</span>
            </div>
            <div className="flex flex-wrap justify-between items-baseline gap-2">
              <div>
                <div className="text-sm font-bold uppercase">{resolvedCompany?.company_name}</div>
                <div className="text-[11px]">{resolvedCompany?.address}</div>
              </div>
              <div className="text-[11px] text-right">
                <div>
                  PF NO. <strong>{resolvedCompany?.pf_no}</strong> • ESI NO.{' '}
                  <strong>{resolvedCompany?.esi_no}</strong>
                </div>
                <div>
                  Month : <strong>{monthLabel}</strong> • Date of Payment :{' '}
                  <strong>{payDate || '—'}</strong> • Day&apos;s of Working :{' '}
                  <strong>{fmtDays(workDays)}</strong>
                </div>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading wage register…
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-[11px]">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="border border-black px-2 py-1.5">Sr.</th>
                    <th className="border border-black px-2 py-1.5 text-left">Employee Name / PF / ESI / UAN</th>
                    <th className="border border-black px-2 py-1.5 text-right">P_Day</th>
                    <th className="border border-black px-2 py-1.5 text-right">Basic+DA</th>
                    <th className="border border-black px-2 py-1.5 text-right">HRA</th>
                    <th className="border border-black px-2 py-1.5 text-right">O.T</th>
                    <th className="border border-black px-2 py-1.5 text-right">Gross</th>
                    <th className="border border-black px-2 py-1.5 text-right">P. F.</th>
                    <th className="border border-black px-2 py-1.5 text-right">E.S.I.</th>
                    <th className="border border-black px-2 py-1.5 text-right">P. T</th>
                    <th className="border border-black px-2 py-1.5 text-right">Total Deduc.</th>
                    <th className="border border-black px-2 py-1.5 text-right">Net Pay</th>
                  </tr>
                </thead>
                <tbody>
                  {registerRows.map((r) => (
                    <tr key={r.sr}>
                      <td className="border border-black px-2 py-1 text-center">{r.sr}</td>
                      <td className="border border-black px-2 py-1">
                        <div className="font-semibold">{r.empname}</div>
                        <div className="text-[10px] text-slate-700">
                          PF: {r.pfno || '—'} | ESI: {r.esino || '—'} | UAN: {r.uanno || '—'}
                        </div>
                      </td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmtDays(r.p_day)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmt2(r.basic_da)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmt2(r.hra)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmt2(r.ot)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">{fmt2(r.gross)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmt2(r.pf)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmt2(r.esic)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmt2(r.pt)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">{fmt2(r.total_deduc)}</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums font-bold">{fmt2(r.net_pay)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold">
                  <tr>
                    <td colSpan={2} className="border border-black px-2 py-1.5">
                      Net Total ({registerRows.length} Employees)
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmtDays(totals.p_day)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.basic_da)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.hra)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.ot)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.gross)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.pf)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.esic)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.pt)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.total_deduc)}</td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">{fmt2(totals.net_pay)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
