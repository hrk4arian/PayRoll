import { useState } from 'react';

const COLUMNS = [
  { key: 'emth', label: 'Month', align: 'left', width: 'min-w-[82px]', format: 'text' },
  { key: 'erate', label: 'Rate', align: 'right', width: 'min-w-[80px]', format: 'dec2' },
  { key: 'eworkdays', label: 'Work Days', align: 'right', width: 'min-w-[84px]', format: 'dec' },
  { key: 'absent_days', label: 'Absent Days', align: 'right', width: 'min-w-[92px]', format: 'dec' },
  { key: 'esalaryamt', label: 'Salary', align: 'right', width: 'min-w-[90px]', format: 'dec2' },
  { key: 'eothrs', label: 'OT Hrs', align: 'right', width: 'min-w-[70px]', format: 'dec' },
  { key: 'eotdays', label: 'OT Days', align: 'right', width: 'min-w-[74px]', format: 'dec' },
  { key: 'eotamt', label: 'OT Amt', align: 'right', width: 'min-w-[84px]', format: 'dec2' },
  { key: 'totalpay', label: 'Total Pay', align: 'right', width: 'min-w-[92px]', format: 'dec2' },
  { key: 'eptax', label: 'P. Tax', align: 'right', width: 'min-w-[74px]', format: 'dec2' },
  { key: 'eesi', label: 'ESI', align: 'right', width: 'min-w-[74px]', format: 'dec2' },
  { key: 'epf', label: 'EPF', align: 'right', width: 'min-w-[76px]', format: 'dec2' },
  { key: 'pf', label: 'PF', align: 'right', width: 'min-w-[74px]', format: 'dec2' },
  { key: 'fpf', label: 'FPF', align: 'right', width: 'min-w-[74px]', format: 'dec2' },
  { key: 'eadvance', label: 'Advance', align: 'right', width: 'min-w-[82px]', format: 'dec2' },
  { key: 'eincinst', label: 'Inc. Amt', align: 'right', width: 'min-w-[82px]', format: 'dec2' },
  { key: 'eloaninst', label: 'Loan Inst.', align: 'right', width: 'min-w-[86px]', format: 'dec2' },
  { key: 'eloanamt', label: 'Loan Amt', align: 'right', width: 'min-w-[86px]', format: 'dec2' },
  { key: 'enetloanamt', label: 'Net Loan', align: 'right', width: 'min-w-[86px]', format: 'dec2' },
  { key: 'emedamt', label: 'Medical Amt', align: 'right', width: 'min-w-[96px]', format: 'dec2' },
  { key: 'etotmedamt', label: 'Tot. Med.', align: 'right', width: 'min-w-[84px]', format: 'dec2' },
  { key: 'enetmedamt', label: 'Net Med.', align: 'right', width: 'min-w-[84px]', format: 'dec2' },
  { key: 'estdwrkdays', label: 'Std Workdays', align: 'right', width: 'min-w-[98px]', format: 'dec' },
  { key: 'eldg', label: 'Emp ID', align: 'right', width: 'min-w-[76px]', format: 'int' },
  { key: 'epaytype', label: 'Pay Type', align: 'left', width: 'min-w-[82px]', format: 'text' },
  { key: 'netsalary', label: 'Net Salary', align: 'right', width: 'min-w-[92px]', format: 'dec2' },
  { key: 'salarytopay', label: 'To Pay', align: 'right', width: 'min-w-[92px]', format: 'dec2' },
  { key: 'etds', label: 'TDS Amt', align: 'right', width: 'min-w-[82px]', format: 'dec2' },
];

function formatCell(val, fmt) {
  if (val === null || val === undefined) return '';
  if (fmt === 'text') return String(val);
  const num = Number(val);
  if (!Number.isFinite(num)) return String(val);
  if (fmt === 'int') return String(Math.round(num));
  if (fmt === 'dec') return Number.isInteger(num) ? String(num) : num.toFixed(2);
  return num.toFixed(2);
}

export default function PayrollHistoryGrid({ rows = [], loading = false }) {
  const [selectedIdx, setSelectedIdx] = useState(0);

  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      <div className="overflow-auto max-h-[340px] modern-scroll">
        <table className="w-max min-w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200">
            <tr>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  className={`px-3 py-2 font-semibold text-slate-600 whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  } ${col.width}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-4 py-8 text-center text-slate-500">
                  Loading salary transaction history...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-4 py-8 text-center text-slate-500">
                  No monthly salary transactions recorded for this employee yet.
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => {
                const isSelected = idx === selectedIdx;
                return (
                  <tr
                    key={`${row.eldg}-${row.emth}-${idx}`}
                    onClick={() => setSelectedIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-indigo-50/90 text-indigo-950' : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    {COLUMNS.map((col) => (
                      <td
                        key={col.key}
                        className={`px-3 py-2 whitespace-nowrap ${
                          col.align === 'right' ? 'text-right tabular-nums' : 'text-left font-medium'
                        }`}
                      >
                        {formatCell(row[col.key], col.format)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
