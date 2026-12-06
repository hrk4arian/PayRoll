import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { isoToDisplayDate } from './DateMaskInput';
import {
  bulkQuickAddPdfEmployees,
  mapPdfEmployee,
  quickAddPdfEmployee,
} from '../api/payrollApi';

function fmt2(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

export default function SalaryPdfImportModal({
  open,
  parsedData,
  employees = [],
  activeCompany = null,
  importing = false,
  onEmployeeCreated,
  onEmployeeMapped,
  onConfirm,
  onClose,
}) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'matched' | 'unmatched'
  const [mappingRowIndex, setMappingRowIndex] = useState(null);
  const [actionError, setActionError] = useState('');

  // Single Quick-Add to Master modal state
  const [quickAddDraft, setQuickAddDraft] = useState(null);
  const [savingQuickAdd, setSavingQuickAdd] = useState(false);

  // Bulk Quick-Add to Master modal state
  const [bulkDraft, setBulkDraft] = useState(null);
  const [savingBulkAdd, setSavingBulkAdd] = useState(false);

  useEffect(() => {
    if (!open || !parsedData) {
      setRows([]);
      setFilter('all');
      setActionError('');
      setQuickAddDraft(null);
      setBulkDraft(null);
      return;
    }
    setRows(
      (parsedData.rows || []).map((r, idx) => ({
        ...r,
        _rowIndex: idx,
        bulkSelected: false,
      }))
    );
    setFilter('all');
    setActionError('');
    setQuickAddDraft(null);
    setBulkDraft(null);
  }, [open, parsedData]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !importing && !savingQuickAdd && !savingBulkAdd) {
        e.preventDefault();
        if (bulkDraft) {
          setBulkDraft(null);
        } else if (quickAddDraft) {
          setQuickAddDraft(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, importing, savingQuickAdd, savingBulkAdd, quickAddDraft, bulkDraft, onClose]);

  const counts = useMemo(() => {
    let matched = 0;
    let unmatched = 0;
    let selected = 0;
    let bulkSelected = 0;
    for (const r of rows) {
      if (r.match_status === 'matched' && r.matched_ldgno) {
        matched += 1;
        if (r.include) selected += 1;
      } else {
        unmatched += 1;
        if (r.bulkSelected) bulkSelected += 1;
      }
    }
    return { total: rows.length, matched, unmatched, selected, bulkSelected };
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

  const handleToggleRowCheckbox = (rowIndex) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r._rowIndex !== rowIndex) return r;
        const isMatched = Boolean(r.matched_ldgno);
        return isMatched
          ? { ...r, include: !r.include }
          : { ...r, bulkSelected: !r.bulkSelected };
      })
    );
  };

  const handleToggleSelectAllUnmatched = () => {
    const allSelected = counts.unmatched > 0 && counts.bulkSelected === counts.unmatched;
    setRows((prev) =>
      prev.map((r) => {
        const isMatched = Boolean(r.matched_ldgno);
        if (isMatched) return r;
        return { ...r, bulkSelected: !allSelected };
      })
    );
  };

  const handleAssignEmployee = async (rowIndex, ldgnoStr) => {
    setActionError('');
    const ldgno = ldgnoStr ? Number(ldgnoStr) : null;
    const emp = employees.find((e) => e.ldgno === ldgno) || null;
    const targetRow = rows.find((r) => r._rowIndex === rowIndex);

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
            bulkSelected: false,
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
          bulkSelected: false,
        };
      })
    );

    if (emp && targetRow) {
      setMappingRowIndex(rowIndex);
      try {
        const res = await mapPdfEmployee({
          ldgno: emp.ldgno,
          salaryname: targetRow.employee_name,
          pfno: targetRow.pf_no || '',
          esino: targetRow.esi_no || '',
          uanno: targetRow.uan_no || '',
        });
        if (onEmployeeMapped && res?.employee) {
          await onEmployeeMapped(res.employee);
        }
      } catch (err) {
        setActionError(err.message || 'Failed to save PDF mapping to employee master.');
      } finally {
        setMappingRowIndex(null);
      }
    }
  };

  const buildDraftFromRow = (row) => ({
    rowIndex: row._rowIndex,
    srNo: row.sr_no,
    empname: row.employee_name || '',
    salaryname: row.employee_name || '',
    pfno: row.pf_no || '',
    esino: row.esi_no || '',
    uanno: row.uan_no || '',
    salaryamt: Number(row.gross) > 0 ? fmt2(row.gross) : fmt2(row.act_basic),
    category: row.category || '',
  });

  const handleOpenQuickAdd = (row) => {
    setActionError('');
    setQuickAddDraft(buildDraftFromRow(row));
  };

  const handleSaveQuickAdd = async (e) => {
    e.preventDefault();
    if (!quickAddDraft || savingQuickAdd) return;
    if (!quickAddDraft.empname.trim()) {
      setActionError('Employee Name is required to add to master.');
      return;
    }

    setSavingQuickAdd(true);
    setActionError('');
    try {
      const res = await quickAddPdfEmployee({
        empname: quickAddDraft.empname.trim(),
        salaryname: quickAddDraft.salaryname.trim() || quickAddDraft.empname.trim(),
        pfno: quickAddDraft.pfno.trim(),
        esino: quickAddDraft.esino.trim(),
        uanno: quickAddDraft.uanno.trim(),
        salaryamt: Number(quickAddDraft.salaryamt) || 0,
        salarytype: 'FIXED',
        category: quickAddDraft.category || '',
      });
      const created = res?.employee;
      if (!created?.ldgno) {
        throw new Error('Failed to create employee record.');
      }

      if (onEmployeeCreated) {
        await onEmployeeCreated(created);
      }

      setRows((prev) =>
        prev.map((r) =>
          r._rowIndex === quickAddDraft.rowIndex
            ? {
                ...r,
                matched_ldgno: created.ldgno,
                matched_uniqid: created.uniqid || '',
                matched_empname: created.empname || '',
                match_method: 'salaryname',
                match_status: 'matched',
                include: true,
                bulkSelected: false,
              }
            : r
        )
      );
      setQuickAddDraft(null);
    } catch (err) {
      setActionError(err.message || 'Failed to add employee to master.');
    } finally {
      setSavingQuickAdd(false);
    }
  };

  const handleOpenBulkAdd = () => {
    setActionError('');
    const unmatchedRows = rows.filter((r) => !(r.match_status === 'matched' && r.matched_ldgno));
    const checkedUnmatched = unmatchedRows.filter((r) => r.bulkSelected);
    const targetRows = checkedUnmatched.length > 0 ? checkedUnmatched : unmatchedRows;
    if (targetRows.length === 0) return;
    setBulkDraft(targetRows.map(buildDraftFromRow));
  };

  const handleSaveBulkAdd = async (e) => {
    e.preventDefault();
    if (!bulkDraft || bulkDraft.length === 0 || savingBulkAdd) return;
    for (const item of bulkDraft) {
      if (!item.empname.trim()) {
        setActionError('Every employee row must have an Employee Name.');
        return;
      }
    }

    setSavingBulkAdd(true);
    setActionError('');
    try {
      const res = await bulkQuickAddPdfEmployees(
        bulkDraft.map((item) => ({
          row_index: item.rowIndex,
          empname: item.empname.trim(),
          salaryname: item.salaryname.trim() || item.empname.trim(),
          pfno: item.pfno.trim(),
          esino: item.esino.trim(),
          uanno: item.uanno.trim(),
          salaryamt: Number(item.salaryamt) || 0,
          salarytype: 'FIXED',
          category: item.category || '',
        }))
      );
      const createdMap = new Map();
      for (const entry of res?.created || []) {
        createdMap.set(entry.row_index, entry.employee);
      }

      if (onEmployeeCreated) {
        await onEmployeeCreated(res?.created?.[0]?.employee || null);
      }

      setRows((prev) =>
        prev.map((r) => {
          const created = createdMap.get(r._rowIndex);
          if (!created) return r;
          return {
            ...r,
            matched_ldgno: created.ldgno,
            matched_uniqid: created.uniqid || '',
            matched_empname: created.empname || '',
            match_method: 'salaryname',
            match_status: 'matched',
            include: true,
            bulkSelected: false,
          };
        })
      );
      setBulkDraft(null);
    } catch (err) {
      setActionError(err.message || 'Failed to bulk-add employees to master.');
    } finally {
      setSavingBulkAdd(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Salary Register PDF Import Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !importing && !savingQuickAdd && !savingBulkAdd) {
          onClose();
        }
      }}
    >
      <div className="relative w-[95vw] max-w-7xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">
                Salary Register PDF Preview — {parsedData.file_name}
              </h3>
              <p className="text-xs text-slate-300 truncate">
                {activeCompany?.company_name ? (
                  <>
                    Company: <strong>{activeCompany.company_name}</strong> •{' '}
                  </>
                ) : null}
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
            disabled={importing || savingQuickAdd || savingBulkAdd}
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer disabled:opacity-50"
            aria-label="Close salary PDF import modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary, Filter & Bulk Action Bar */}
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

            {counts.unmatched > 0 && (
              <>
                <span className="h-4 w-px bg-slate-300 mx-1 hidden sm:inline-block" />
                <button
                  type="button"
                  onClick={handleToggleSelectAllUnmatched}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 transition cursor-pointer whitespace-nowrap"
                >
                  {counts.bulkSelected === counts.unmatched
                    ? 'Clear Unmatched'
                    : 'Select All Unmatched'}
                </button>
                <button
                  type="button"
                  onClick={handleOpenBulkAdd}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 transition cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-3.5 h-3.5" />
                  {counts.bulkSelected > 0
                    ? `Add Checked Unmatched to Master (${counts.bulkSelected})`
                    : `Bulk Add Unmatched (${counts.unmatched})`}
                </button>
              </>
            )}
          </div>

          <div className="text-xs text-slate-600">
            Ready to import <strong className="text-slate-900">{counts.selected}</strong> matched
            employee row(s) into <code className="text-indigo-700 font-semibold">empsalarytrn</code>
          </div>
        </div>

        {actionError && (
          <div className="px-5 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-700 flex items-center justify-between">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError('')}
              className="text-rose-500 hover:text-rose-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Preview Table with Horizontal Scroll */}
        <div className="flex-1 overflow-auto overflow-x-auto modern-scroll">
          <table className="w-full min-w-[1120px] text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700">
              <tr>
                <th className="px-3 py-2.5 font-semibold w-12 text-center whitespace-nowrap">
                  Select
                </th>
                <th className="px-3 py-2.5 font-semibold w-12 whitespace-nowrap">Sr.</th>
                <th className="px-3 py-2.5 font-semibold min-w-[220px]">
                  PDF Employee / PF / ESIC / UAN
                </th>
                <th className="px-3 py-2.5 font-semibold min-w-[200px]">Matched Employee</th>
                <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">P_Day</th>
                <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Gross</th>
                <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">P. F.</th>
                <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">E.S.I.</th>
                <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">P. T</th>
                <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">Net Pay</th>
                <th className="px-3 py-2.5 font-semibold min-w-[210px] whitespace-nowrap">
                  Status / Action
                </th>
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
                  const isMapping = mappingRowIndex === row._rowIndex;
                  const checked = isMatched ? Boolean(row.include) : Boolean(row.bulkSelected);
                  return (
                    <tr
                      key={`${row._rowIndex}-${row.sr_no}-${row.employee_name}`}
                      className={
                        isMatched ? 'hover:bg-slate-50/80' : 'bg-amber-50/35 hover:bg-amber-50/60'
                      }
                    >
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleRowCheckbox(row._rowIndex)}
                          title={
                            isMatched
                              ? 'Include in salary import'
                              : 'Select unmatched row for Bulk Add to Master'
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">
                        {row.sr_no}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">{row.employee_name}</div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-2.5 gap-y-0.5 mt-0.5">
                          <span>PF: {row.pf_no || '—'}</span>
                          <span>ESIC: {row.esi_no || '—'}</span>
                          <span>UAN: {row.uan_no || '—'}</span>
                          {row.category ? (
                            <span className="text-slate-400">[{row.category}]</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <select
                            value={row.matched_ldgno || ''}
                            disabled={isMapping}
                            onChange={(e) => handleAssignEmployee(row._rowIndex, e.target.value)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                          >
                            <option value="">-- Unmatched (Skip) --</option>
                            {employees.map((emp) => (
                              <option key={emp.ldgno} value={emp.ldgno}>
                                {emp.uniqid} — {emp.empname}
                              </option>
                            ))}
                          </select>
                          {isMapping && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 shrink-0" />
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {fmt2(row.p_day)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium whitespace-nowrap">
                        {fmt2(row.gross)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {fmt2(row.pf)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {fmt2(row.esi)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {fmt2(row.pt)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {fmt2(row.net_pay)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {isMatched ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            Matched ({row.match_method})
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800 shrink-0">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Unmatched
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenQuickAdd(row)}
                              className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition cursor-pointer whitespace-nowrap shrink-0"
                            >
                              + Add to Master
                            </button>
                          </div>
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
              disabled={importing || savingQuickAdd || savingBulkAdd}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                importing ||
                savingQuickAdd ||
                savingBulkAdd ||
                counts.selected === 0 ||
                !parsedData.emthyr
              }
              onClick={() => onConfirm(rows)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              {importing ? 'Importing…' : `Confirm Import (${counts.selected})`}
            </button>
          </div>
        </div>

        {/* Single Quick-Add Unmatched Employee Modal */}
        {quickAddDraft && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Quick Add Employee to Master"
            className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/50 p-4"
          >
            <form
              onSubmit={handleSaveQuickAdd}
              className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-3 bg-slate-900 text-white">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-indigo-300" />
                  <h4 className="text-sm font-semibold">Add Employee to Master</h4>
                </div>
                <button
                  type="button"
                  disabled={savingQuickAdd}
                  onClick={() => setQuickAddDraft(null)}
                  className="rounded p-1 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Employee Name (empname) *
                  </label>
                  <input
                    type="text"
                    required
                    value={quickAddDraft.empname}
                    onChange={(e) =>
                      setQuickAddDraft((prev) => ({ ...prev, empname: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Salary Register Name (salaryname)
                  </label>
                  <input
                    type="text"
                    value={quickAddDraft.salaryname}
                    onChange={(e) =>
                      setQuickAddDraft((prev) => ({ ...prev, salaryname: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">PF No. (pfno)</label>
                    <input
                      type="text"
                      value={quickAddDraft.pfno}
                      onChange={(e) =>
                        setQuickAddDraft((prev) => ({ ...prev, pfno: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      UAN No. (uanno)
                    </label>
                    <input
                      type="text"
                      value={quickAddDraft.uanno}
                      onChange={(e) =>
                        setQuickAddDraft((prev) => ({ ...prev, uanno: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      ESIC No. (esino)
                    </label>
                    <input
                      type="text"
                      value={quickAddDraft.esino}
                      onChange={(e) =>
                        setQuickAddDraft((prev) => ({ ...prev, esino: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Salary (Rs.)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={quickAddDraft.salaryamt}
                      onChange={(e) =>
                        setQuickAddDraft((prev) => ({ ...prev, salaryamt: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 text-right tabular-nums focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingQuickAdd}
                  onClick={() => setQuickAddDraft(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingQuickAdd}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                >
                  {savingQuickAdd ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {savingQuickAdd ? 'Saving…' : 'Save to Master'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Bulk Quick-Add Review Modal */}
        {bulkDraft && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Bulk Add Employees to Master"
            className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/55 p-4"
          >
            <form
              onSubmit={handleSaveBulkAdd}
              className="w-full max-w-5xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="flex items-center justify-between px-4 py-3 bg-slate-900 text-white">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-indigo-300" />
                  <h4 className="text-sm font-semibold">
                    Bulk Add Unmatched Employees to Master ({bulkDraft.length})
                  </h4>
                </div>
                <button
                  type="button"
                  disabled={savingBulkAdd}
                  onClick={() => setBulkDraft(null)}
                  className="rounded p-1 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-auto overflow-x-auto modern-scroll">
                <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold w-12">Sr.</th>
                      <th className="px-3 py-2 font-semibold min-w-[200px]">
                        Employee Name (empname) *
                      </th>
                      <th className="px-3 py-2 font-semibold w-28">PF No.</th>
                      <th className="px-3 py-2 font-semibold w-32">ESIC No.</th>
                      <th className="px-3 py-2 font-semibold w-36">UAN No.</th>
                      <th className="px-3 py-2 font-semibold w-28 text-right">Salary (Rs.)</th>
                      <th className="px-3 py-2 font-semibold w-14 text-center">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bulkDraft.map((item, idx) => (
                      <tr key={item.rowIndex}>
                        <td className="px-3 py-2 font-mono text-slate-500">{item.srNo}</td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            required
                            value={item.empname}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBulkDraft((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, empname: val } : d))
                              );
                            }}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            value={item.pfno}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBulkDraft((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, pfno: val } : d))
                              );
                            }}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            value={item.esino}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBulkDraft((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, esino: val } : d))
                              );
                            }}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="text"
                            value={item.uanno}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBulkDraft((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, uanno: val } : d))
                              );
                            }}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={item.salaryamt}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBulkDraft((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, salaryamt: val } : d))
                              );
                            }}
                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs text-slate-900 text-right tabular-nums focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-center">
                          <button
                            type="button"
                            disabled={savingBulkAdd || bulkDraft.length <= 1}
                            onClick={() =>
                              setBulkDraft((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                            title="Remove from batch"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  Each employee gets an auto-generated <code>EMP-XXXX</code> code and saves its PDF
                  name to <code>salaryname</code>.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingBulkAdd}
                    onClick={() => setBulkDraft(null)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingBulkAdd || bulkDraft.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                  >
                    {savingBulkAdd ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    {savingBulkAdd
                      ? 'Saving All…'
                      : `Save All to Master (${bulkDraft.length})`}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
