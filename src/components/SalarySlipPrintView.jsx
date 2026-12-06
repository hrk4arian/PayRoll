import { useEffect, useMemo, useState } from 'react';
import { Loader2, Printer, X } from 'lucide-react';
import { fetchSalarySlips } from '../api/payrollApi';
import { isoToDisplayDate } from './DateMaskInput';

function fmt2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function fmtDays(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function FormVSlipCard({ slip, company, compact = false }) {
  const extraDeductions = [];
  if (Number(slip.fine) > 0) extraDeductions.push({ label: 'Fine', value: slip.fine });
  if (Number(slip.damage) > 0) extraDeductions.push({ label: 'Damage', value: slip.damage });
  if (Number(slip.other_deduc) > 0) extraDeductions.push({ label: 'Other', value: slip.other_deduc });

  const incomeRows = [
    ['Basic+DA', slip.basic_da, 'Wasing', slip.wasing],
    ['HRA', slip.hra, 'O.T.', slip.ot],
    ['MEDI', slip.medi, '', null],
    ['CONVY', slip.convy, '', null],
    ['Education', slip.education, '', null],
    ['Ince.All', slip.ince_all, '', null],
  ];

  const deductionRows = [
    ['P. F.', slip.pf, 'Advan.', slip.advan],
    ['E. S. I. C', slip.esic, 'Loan', slip.loan],
    ['W. F.', slip.wf, extraDeductions[0]?.label || '', extraDeductions[0]?.value ?? null],
    ['P. T.', slip.pt, extraDeductions[1]?.label || '', extraDeductions[1]?.value ?? null],
    ['I. T.', slip.it, extraDeductions[2]?.label || '', extraDeductions[2]?.value ?? null],
    ['', null, '', null],
  ];

  const companyName = company?.company_name || 'Company Name Not Configured';
  const companyAddress = company?.address || '';
  const companyCategory = company?.category || slip.category || '';
  const companyPfNo = company?.pf_no || '';
  const companyEsiNo = company?.esi_no || '';
  const paymentDateStr = slip.payment_date ? isoToDisplayDate(slip.payment_date) : '';

  return (
    <div
      className={`form-v-slip bg-white text-black ${compact ? 'p-2.5 text-[10px]' : 'p-4 text-[11px]'}`}
      style={{
        border: '1px solid #000',
        breakInside: 'avoid',
        pageBreakInside: 'avoid',
        fontFamily: 'Arial, Helvetica, sans-serif',
      }}
    >
      {/* Company Header */}
      <div className="text-center pb-1.5" style={{ borderBottom: '1px solid #000' }}>
        <div className="font-bold uppercase tracking-wide text-[13px] leading-tight">
          {companyName}
        </div>
        {companyAddress ? (
          <div className="text-[10px] leading-snug mt-0.5">{companyAddress}</div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] mt-1 px-1">
          <span>
            Catagory : <strong>{companyCategory}</strong>
          </span>
          <span>
            P.F.NO : <strong>{companyPfNo}</strong>
          </span>
          <span>
            ESI NO : <strong>{companyEsiNo}</strong>
          </span>
        </div>
      </div>

      {/* Title Row */}
      <div
        className="flex items-center justify-between px-1.5 py-1"
        style={{ borderBottom: '1px solid #000' }}
      >
        <span className="font-semibold">Sr. {slip.sr_no}</span>
        <span className="font-bold text-[12px] uppercase tracking-wide">
          Salary / Wage - Slip
        </span>
        <span className="text-[10px] font-medium">(Form V [ See Rule 43 ])</span>
      </div>

      {/* Employee & Attendance Box */}
      <div className="px-1.5 py-1.5 space-y-1" style={{ borderBottom: '1px solid #000' }}>
        <div className="grid grid-cols-12 gap-1">
          <div className="col-span-6">
            Name : <strong>{slip.empname}</strong>
          </div>
          <div className="col-span-3">
            Month : <strong>{slip.month_year}</strong>
          </div>
          <div className="col-span-3 text-right">
            Date : <strong>{paymentDateStr}</strong>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-1">
          <div className="col-span-3">Desg. : {slip.desg}</div>
          <div className="col-span-3">PF No : {slip.pfno}</div>
          <div className="col-span-3">UAN : {slip.uanno}</div>
          <div className="col-span-3 text-right">ESI No : {slip.esino}</div>
        </div>

        <div className="grid grid-cols-12 gap-1">
          <div className="col-span-4">
            Act. Wage : <span className="tabular-nums">{fmt2(slip.act_wage)}</span>
          </div>
          <div className="col-span-4">
            Mini. Wage : <span className="tabular-nums">{fmt2(slip.min_wage)}</span>
          </div>
          <div className="col-span-4 text-right">
            Days :{' '}
            <span className="tabular-nums">
              {fmtDays(slip.pres_days)}/{fmtDays(slip.working_days)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-1">
          <div className="col-span-4">
            Pres.Days : <span className="tabular-nums">{fmtDays(slip.pres_days)}</span>
          </div>
          <div className="col-span-4">
            Abs. : <span className="tabular-nums">{fmtDays(slip.abs_days)}</span>
          </div>
          <div className="col-span-4 text-right">Code : {slip.uniqid}</div>
        </div>
      </div>

      {/* Income & Deduction 4-Column Grid */}
      <table className="w-full border-collapse" style={{ borderBottom: '1px solid #000' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #000' }}>
            <th
              colSpan={4}
              className="py-1 px-1.5 text-center font-bold uppercase"
              style={{ borderRight: '1px solid #000', width: '50%' }}
            >
              Income
            </th>
            <th colSpan={4} className="py-1 px-1.5 text-center font-bold uppercase" style={{ width: '50%' }}>
              Deduction
            </th>
          </tr>
        </thead>
        <tbody>
          {incomeRows.map((inc, idx) => {
            const ded = deductionRows[idx];
            return (
              <tr key={idx} style={{ borderBottom: '1px solid #e5e7eb' }}>
                <td className="px-1.5 py-0.5 font-medium">{inc[0]}</td>
                <td className="px-1.5 py-0.5 text-right tabular-nums" style={{ borderRight: '1px solid #000' }}>
                  {inc[1] !== null ? fmt2(inc[1]) : ''}
                </td>
                <td className="px-1.5 py-0.5 font-medium">{inc[2]}</td>
                <td className="px-1.5 py-0.5 text-right tabular-nums" style={{ borderRight: '1px solid #000' }}>
                  {inc[3] !== null ? fmt2(inc[3]) : ''}
                </td>

                <td className="px-1.5 py-0.5 font-medium">{ded[0]}</td>
                <td className="px-1.5 py-0.5 text-right tabular-nums" style={{ borderRight: '1px solid #000' }}>
                  {ded[1] !== null ? fmt2(ded[1]) : ''}
                </td>
                <td className="px-1.5 py-0.5 font-medium">{ded[2]}</td>
                <td className="px-1.5 py-0.5 text-right tabular-nums">
                  {ded[3] !== null ? fmt2(ded[3]) : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Summary & Footer Box */}
      <div
        className="grid grid-cols-3 gap-2 px-1.5 py-1.5 font-bold text-[11px]"
        style={{ borderBottom: '1px solid #000' }}
      >
        <div>
          Gross : <span className="tabular-nums">{fmt2(slip.gross)}</span>
        </div>
        <div className="text-center">
          Deduction : <span className="tabular-nums">{fmt2(slip.total_deduction)}</span>
        </div>
        <div className="text-right">
          Net Salary : <span className="tabular-nums">{fmt2(slip.net_salary)}</span>
        </div>
      </div>

      <div className="flex items-end justify-between px-1.5 pt-4 pb-1 text-[10px]">
        <span className="font-semibold">Employee Sign</span>
        <span className="text-center text-[9px] italic">
          This is system generated slip. Signature does not required.
        </span>
        <span className="font-semibold">Authorised Sign</span>
      </div>
    </div>
  );
}

export default function SalarySlipPrintView({
  open,
  initialMonth = '',
  ldgno = null,
  uniqid = '',
  activeCompany = null,
  companies = [],
  companyId = null,
  onClose,
}) {
  const [selectedMonth, setSelectedMonth] = useState(initialMonth || '');
  const [overrideCompanyId, setOverrideCompanyId] = useState(companyId ?? null);
  const [slipsPerPage, setSlipsPerPage] = useState(2); // 1 or 2 slips per A4 page
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [slips, setSlips] = useState([]);
  const [availableMonths, setAvailableMonths] = useState([]);
  const [serverCompany, setServerCompany] = useState(null);

  useEffect(() => {
    if (!open) return;
    setSelectedMonth(initialMonth || '');
    setOverrideCompanyId(companyId ?? null);
  }, [open, initialMonth, companyId]);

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
        const res = await fetchSalarySlips({
          month_year: selectedMonth,
          ldgno,
          uniqid,
          company_id: overrideCompanyId || activeCompany?.id || null,
        });
        if (cancelled) return;
        setSlips(res.slips || []);
        setAvailableMonths(res.available_months || []);
        setServerCompany(res.company || null);
        if (!selectedMonth && res.available_months?.length > 0 && ldgno === null && !uniqid) {
          setSelectedMonth(res.available_months[0]);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load salary slips.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, selectedMonth, ldgno, uniqid, overrideCompanyId, activeCompany?.id]);

  const resolvedCompany = useMemo(() => {
    if (overrideCompanyId) {
      const found = companies.find((c) => c.id === Number(overrideCompanyId));
      if (found) return found;
    }
    return serverCompany || activeCompany || companies.find((c) => c.is_active) || companies[0] || null;
  }, [overrideCompanyId, companies, serverCompany, activeCompany]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Form V Salary / Wage - Slip Print Preview"
      className="form-v-print-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          .form-v-print-overlay,
          .form-v-print-sheet,
          .form-v-print-sheet * {
            visibility: visible !important;
          }
          .form-v-print-overlay {
            position: static !important;
            background: transparent !important;
            padding: 0 !important;
          }
          .form-v-print-chrome {
            display: none !important;
          }
          .form-v-print-sheet {
            overflow: visible !important;
            max-height: none !important;
            padding: 0 !important;
            background: #fff !important;
          }
          .form-v-slip {
            margin-bottom: 14px !important;
          }
          .form-v-page-break-1 {
            page-break-after: always !important;
            break-after: page !important;
          }
          .form-v-page-break-2:nth-child(2n) {
            page-break-after: always !important;
            break-after: page !important;
          }
        }
      `}</style>

      <div className="w-[95vw] max-w-5xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Toolbar (hidden on print) */}
        <div className="form-v-print-chrome flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-slate-900 text-white">
          <div className="text-sm font-semibold">
            Form V Salary / Wage - Slip ({slips.length} {slips.length === 1 ? 'Slip' : 'Slips'})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {availableMonths.length > 0 && (
              <select
                aria-label="Slip Month Filter"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-white focus:outline-none"
              >
                <option value="">All Months</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}

            {companies.length > 1 && (
              <select
                aria-label="Slip Company Override"
                value={resolvedCompany?.id || ''}
                onChange={(e) => setOverrideCompanyId(Number(e.target.value) || null)}
                className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-white focus:outline-none"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Slips per Page"
              value={slipsPerPage}
              onChange={(e) => setSlipsPerPage(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-white focus:outline-none"
            >
              <option value={1}>1 Slip / Page</option>
              <option value={2}>2 Slips / A4 Page</option>
            </select>

            <button
              type="button"
              disabled={loading || slips.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
              aria-label="Close salary slip preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Slips Sheet */}
        <div className="form-v-print-sheet flex-1 overflow-auto bg-slate-100 p-4 sm:p-6 space-y-4">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-600">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              Loading Form V salary slips…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {error}
            </div>
          ) : slips.length === 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-xs text-slate-500">
              No salary transactions found for the selected filter.
            </div>
          ) : (
            slips.map((slip) => (
              <div
                key={`${slip.ldgno}-${slip.month_year}-${slip.sr_no}`}
                className={slipsPerPage === 1 ? 'form-v-page-break-1' : 'form-v-page-break-2'}
              >
                <FormVSlipCard
                  slip={slip}
                  company={resolvedCompany}
                  compact={slipsPerPage === 2}
                />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
