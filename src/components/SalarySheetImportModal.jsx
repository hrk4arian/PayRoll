import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Printer,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  commitSalarySheet,
  mapPdfEmployee,
  previewSalarySheet,
  quickAddPdfEmployee,
} from '../api/payrollApi';

function round2(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

function fmt2(n) {
  return round2(n).toFixed(2);
}

function recalcRow(row) {
  const basic_da = round2(row.basic_da);
  const hra = round2(row.hra);
  const medi = round2(row.medi);
  const convy = round2(row.convy);
  const education = round2(row.education);
  const ince_all = round2(row.ince_all);
  const wasing = round2(row.wasing);
  const ot_amt = round2(row.ot_amt);
  const gross = round2(basic_da + hra + medi + convy + education + ince_all + wasing + ot_amt);

  const pf = round2(row.pf);
  const esic = round2(row.esic);
  const pt = round2(row.pt);
  const it = round2(row.it);
  const advance = round2(row.advance);
  const loan = round2(row.loan);
  const wf = round2(row.wf);
  const fine = round2(row.fine);
  const damage = round2(row.damage);
  const other_deduc = round2(row.other_deduc);
  const total_deduc = round2(
    pf + esic + pt + it + advance + loan + wf + fine + damage + other_deduc
  );
  const net_pay = round2(gross - total_deduc);
  return {
    ...row,
    gross,
    total_allow: round2(gross - basic_da),
    total_deduc,
    net_pay,
  };
}

export default function SalarySheetImportModal({
  open,
  activeCompany = null,
  employees = [],
  initialPreview = null,
  onEmployeeCreated,
  onEmployeeMapped,
  onCommitted,
  onOpenWageRegister,
  onClose,
}) {
  const fileRef = useRef(null);
  const [monthYear, setMonthYear] = useState('Oct - 2026');
  const [paymentDate, setPaymentDate] = useState('2026-11-07');
  const [workingDays, setWorkingDays] = useState('27.00');
  const [selectedFile, setSelectedFile] = useState(null);

  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState('');
  const [previewMeta, setPreviewMeta] = useState(null);
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'matched' | 'unmatched' | 'GENERAL' | 'O.STAFF'

  // Quick-Add modal for unmatched row
  const [quickAddDraft, setQuickAddDraft] = useState(null);
  const [savingQuickAdd, setSavingQuickAdd] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (initialPreview) {
      setPreviewMeta(initialPreview);
      setRows((initialPreview.rows || []).map((r, idx) => ({ ...r, _rowIndex: idx })));
      if (initialPreview.month_year) setMonthYear(initialPreview.month_year);
      if (initialPreview.payment_date) setPaymentDate(initialPreview.payment_date);
      if (initialPreview.working_days) setWorkingDays(String(initialPreview.working_days));
      setFilter('all');
    }
  }, [open, initialPreview]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !parsing && !committing && !savingQuickAdd) {
        e.preventDefault();
        if (quickAddDraft) setQuickAddDraft(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, parsing, committing, savingQuickAdd, quickAddDraft, onClose]);

  const handleRunPreview = async (fileToParse) => {
    const targetFile = fileToParse || selectedFile;
    if (!targetFile) {
      setError('Please choose a .xlsx, .xls, or .csv raw salary sheet.');
      return;
    }
    setParsing(true);
    setError('');
    try {
      const res = await previewSalarySheet({
        file: targetFile,
        month_year: monthYear,
        payment_date: paymentDate,
        working_days: workingDays,
        company_id: activeCompany?.id || null,
      });
      setPreviewMeta(res);
      setRows((res.rows || []).map((r, idx) => ({ ...r, _rowIndex: idx })));
      setFilter('all');
    } catch (err) {
      setError(err.message || 'Failed to parse raw salary sheet.');
    } finally {
      setParsing(false);
    }
  };

  const handleNumericEdit = (rowIndex, field, rawVal) => {
    const val = rawVal === '' ? 0 : Number(rawVal);
    if (!Number.isFinite(val) || val < 0) return;
    setRows((prev) =>
      prev.map((r) => (r._rowIndex === rowIndex ? recalcRow({ ...r, [field]: val }) : r))
    );
  };

  const handleToggleInclude = (rowIndex) => {
    setRows((prev) =>
      prev.map((r) => (r._rowIndex === rowIndex ? { ...r, include: !r.include } : r))
    );
  };

  const handleAssignEmployee = async (rowIndex, ldgnoStr) => {
    const ldgno = ldgnoStr ? Number(ldgnoStr) : null;
    const emp = employees.find((e) => e.ldgno === ldgno) || null;
    const target = rows.find((r) => r._rowIndex === rowIndex);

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

    if (emp && target) {
      try {
        const res = await mapPdfEmployee({
          ldgno: emp.ldgno,
          salaryname: target.employee_name,
          pfno: target.pfno || '',
          esino: target.esino || '',
          uanno: target.uanno || '',
        });
        if (onEmployeeMapped && res?.employee) {
          await onEmployeeMapped(res.employee);
        }
      } catch (err) {
        setError(err.message || 'Failed to save mapping.');
      }
    }
  };

  const handleSaveQuickAdd = async (e) => {
    e.preventDefault();
    if (!quickAddDraft || savingQuickAdd) return;
    setSavingQuickAdd(true);
    setError('');
    try {
      const res = await quickAddPdfEmployee({
        empname: quickAddDraft.empname.trim(),
        salaryname: quickAddDraft.salaryname.trim() || quickAddDraft.empname.trim(),
        pfno: quickAddDraft.pfno.trim(),
        esino: quickAddDraft.esino.trim(),
        uanno: quickAddDraft.uanno.trim(),
        salaryamt: Number(quickAddDraft.salaryamt) || 0,
        rate: Number(quickAddDraft.daily_rate) || 0,
        daily_rate: Number(quickAddDraft.daily_rate) || 0,
        salarytype: quickAddDraft.salarytype || 'DAILY WAGES',
        category: quickAddDraft.category || 'GENERAL',
      });
      const created = res?.employee;
      if (!created?.ldgno) throw new Error('Failed to create employee.');
      if (onEmployeeCreated) await onEmployeeCreated(created);
      setRows((prev) =>
        prev.map((r) =>
          r._rowIndex === quickAddDraft.rowIndex
            ? {
                ...r,
                matched_ldgno: created.ldgno,
                matched_uniqid: created.uniqid || '',
                matched_empname: created.empname || '',
                pfno: created.pfno || '',
                esino: created.esino || '',
                uanno: created.uanno || '',
                match_method: 'salaryname',
                match_status: 'matched',
                include: true,
              }
            : r
        )
      );
      setQuickAddDraft(null);
    } catch (err) {
      setError(err.message || 'Failed to add employee to master.');
    } finally {
      setSavingQuickAdd(false);
    }
  };

  const summary = useMemo(() => {
    let matched = 0;
    let unmatched = 0;
    let included = 0;
    const catMap = {};
    const ptSlabs = { 0: 0, 20: 0, 80: 0, 150: 0, 200: 0 };
    const net = {
      count: 0,
      p_day: 0,
      basic_da: 0,
      hra: 0,
      gross: 0,
      pf: 0,
      esic: 0,
      pt: 0,
      total_deduc: 0,
      net_pay: 0,
    };

    for (const r of rows) {
      if (r.matched_ldgno) {
        matched += 1;
        if (r.include) included += 1;
      } else {
        unmatched += 1;
      }
      const cat = r.category || 'GENERAL';
      if (!catMap[cat]) {
        catMap[cat] = {
          category: cat,
          count: 0,
          p_day: 0,
          basic_da: 0,
          hra: 0,
          gross: 0,
          pf: 0,
          esic: 0,
          pt: 0,
          total_deduc: 0,
          net_pay: 0,
        };
      }
      const b = catMap[cat];
      b.count += 1;
      b.p_day = round2(b.p_day + Number(r.p_day || 0));
      b.basic_da = round2(b.basic_da + Number(r.basic_da || 0));
      b.hra = round2(b.hra + Number(r.hra || 0));
      b.gross = round2(b.gross + Number(r.gross || 0));
      b.pf = round2(b.pf + Number(r.pf || 0));
      b.esic = round2(b.esic + Number(r.esic || 0));
      b.pt = round2(b.pt + Number(r.pt || 0));
      b.total_deduc = round2(b.total_deduc + Number(r.total_deduc || 0));
      b.net_pay = round2(b.net_pay + Number(r.net_pay || 0));

      net.count += 1;
      net.p_day = round2(net.p_day + Number(r.p_day || 0));
      net.basic_da = round2(net.basic_da + Number(r.basic_da || 0));
      net.hra = round2(net.hra + Number(r.hra || 0));
      net.gross = round2(net.gross + Number(r.gross || 0));
      net.pf = round2(net.pf + Number(r.pf || 0));
      net.esic = round2(net.esic + Number(r.esic || 0));
      net.pt = round2(net.pt + Number(r.pt || 0));
      net.total_deduc = round2(net.total_deduc + Number(r.total_deduc || 0));
      net.net_pay = round2(net.net_pay + Number(r.net_pay || 0));

      const ptInt = Math.round(Number(r.pt || 0));
      if (ptInt in ptSlabs) ptSlabs[ptInt] += 1;
    }

    return {
      total: rows.length,
      matched,
      unmatched,
      included,
      categories: Object.values(catMap),
      net,
      ptSlabs,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (filter === 'matched') return rows.filter((r) => Boolean(r.matched_ldgno));
    if (filter === 'unmatched') return rows.filter((r) => !r.matched_ldgno);
    if (filter === 'GENERAL' || filter === 'O.STAFF') {
      return rows.filter((r) => (r.category || 'GENERAL') === filter);
    }
    return rows;
  }, [rows, filter]);

  const handleAcceptAndSave = async () => {
    if (!previewMeta || committing || summary.included === 0) return;
    setCommitting(true);
    setError('');
    try {
      const res = await commitSalarySheet({
        file_name: previewMeta.file_name,
        month_year: previewMeta.month_year,
        emthyr: previewMeta.emthyr,
        payment_date: previewMeta.payment_date,
        working_days: previewMeta.working_days,
        company_id: activeCompany?.id || null,
        rows,
      });
      if (onCommitted) await onCommitted(res);
      setPreviewMeta(null);
      setRows([]);
      setSelectedFile(null);
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to commit salary sheet records.');
    } finally {
      setCommitting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Raw Salary Sheet Importer & Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !parsing && !committing && !savingQuickAdd) {
          onClose();
        }
      }}
    >
      <div className="relative w-[96vw] max-w-7xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[93vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold">
                Raw Salary Sheet Importer &amp; Editable Preview Grid
              </h3>
              <p className="text-xs text-slate-300">
                {activeCompany?.company_name ? `${activeCompany.company_name} • ` : ''}
                Read-only preview — zero database writes until you click Accept &amp; Save Records
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={parsing || committing}
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="Close raw salary sheet importer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Upload / Parameters Bar */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Month / Year</label>
            <input
              type="text"
              value={monthYear}
              onChange={(e) => setMonthYear(e.target.value)}
              placeholder="Oct - 2026"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 w-32 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Date of Payment</label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Working Days</label>
            <input
              type="number"
              step="0.01"
              value={workingDays}
              onChange={(e) => setWorkingDays(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 w-24 text-right tabular-nums focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (fileRef.current) fileRef.current.value = '';
              if (!f) return;
              setSelectedFile(f);
              handleRunPreview(f);
            }}
            className="hidden"
          />

          <button
            type="button"
            disabled={parsing || committing}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
          >
            {parsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            {parsing ? 'Parsing Sheet…' : selectedFile ? `Re-Parse: ${selectedFile.name}` : 'Choose .xlsx / .xls / .csv'}
          </button>

          {rows.length > 0 && onOpenWageRegister && (
            <button
              type="button"
              onClick={() => onOpenWageRegister(previewMeta, rows)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-indigo-600" />
              Print Form-1/13 Register
            </button>
          )}
        </div>

        {error && (
          <div className="px-5 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-700 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Filter Bar */}
        {rows.length > 0 && (
          <div className="px-5 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `All (${summary.total})` },
                { id: 'matched', label: `Matched (${summary.matched})` },
                { id: 'unmatched', label: `Unmatched (${summary.unmatched})` },
                ...summary.categories.map((c) => ({
                  id: c.category,
                  label: `${c.category} (${c.count})`,
                })),
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilter(pill.id)}
                  className={`rounded-full px-3 py-1 font-semibold border cursor-pointer transition ${
                    filter === pill.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <span className="text-slate-600">
              Preview only — <strong>{summary.included}</strong> row(s) selected to save
            </span>
          </div>
        )}

        {/* Editable Preview Grid */}
        <div className="flex-1 overflow-auto overflow-x-auto modern-scroll">
          {rows.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-500">
              Choose a raw salary sheet (<code>.xlsx</code>, <code>.xls</code>, or{' '}
              <code>.csv</code>) above to parse and review rows before saving to{' '}
              <code>empsalarytrn</code>.
            </div>
          ) : (
            <table className="w-full min-w-[1250px] text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 text-slate-700">
                <tr>
                  <th className="px-2.5 py-2 font-semibold text-center">Save</th>
                  <th className="px-2.5 py-2 font-semibold">Sr.</th>
                  <th className="px-2.5 py-2 font-semibold">Cat.</th>
                  <th className="px-2.5 py-2 font-semibold min-w-[180px]">Sheet Employee</th>
                  <th className="px-2.5 py-2 font-semibold min-w-[190px]">Matched Employee</th>
                  <th className="px-2 py-2 font-semibold text-right">P_Day</th>
                  <th className="px-2 py-2 font-semibold text-right">Basic+DA</th>
                  <th className="px-2 py-2 font-semibold text-right">HRA</th>
                  <th className="px-2 py-2 font-semibold text-right">OT Amt</th>
                  <th className="px-2 py-2 font-semibold text-right">Gross</th>
                  <th className="px-2 py-2 font-semibold text-right">PF</th>
                  <th className="px-2 py-2 font-semibold text-right">ESIC</th>
                  <th className="px-2 py-2 font-semibold text-right">PT</th>
                  <th className="px-2 py-2 font-semibold text-right">Adv</th>
                  <th className="px-2 py-2 font-semibold text-right">Loan</th>
                  <th className="px-2 py-2 font-semibold text-right">Tot. Ded</th>
                  <th className="px-2 py-2 font-semibold text-right">Net Pay</th>
                  <th className="px-2.5 py-2 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredRows.map((row) => {
                  const isMatched = Boolean(row.matched_ldgno);
                  return (
                    <tr
                      key={row._rowIndex}
                      className={isMatched ? 'hover:bg-slate-50/80' : 'bg-amber-50/35'}
                    >
                      <td className="px-2.5 py-1.5 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(row.include && isMatched)}
                          disabled={!isMatched}
                          onChange={() => handleToggleInclude(row._rowIndex)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-500">{row.sr_no}</td>
                      <td className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-600">
                        {row.category}
                      </td>
                      <td className="px-2.5 py-1.5">
                        <div className="font-semibold text-slate-900">{row.employee_name}</div>
                        <div className="text-[10px] text-slate-500">
                          {row.source_sheet} • {row.sheet_code}
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5">
                        <select
                          value={row.matched_ldgno || ''}
                          onChange={(e) => handleAssignEmployee(row._rowIndex, e.target.value)}
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          <option value="">-- Unmatched --</option>
                          {employees.map((emp) => (
                            <option key={emp.ldgno} value={emp.ldgno}>
                              {emp.uniqid} — {emp.empname}
                            </option>
                          ))}
                        </select>
                      </td>
                      {[
                        'p_day',
                        'basic_da',
                        'hra',
                        'ot_amt',
                      ].map((field) => (
                        <td key={field} className="px-1.5 py-1.5 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={row[field]}
                            onChange={(e) =>
                              handleNumericEdit(row._rowIndex, field, e.target.value)
                            }
                            className="w-20 rounded border border-slate-200 px-1.5 py-0.5 text-right tabular-nums focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-right tabular-nums font-semibold">
                        {fmt2(row.gross)}
                      </td>
                      {['pf', 'esic', 'pt', 'advance', 'loan'].map((field) => (
                        <td key={field} className="px-1.5 py-1.5 text-right">
                          <input
                            type="number"
                            step="0.01"
                            value={row[field]}
                            onChange={(e) =>
                              handleNumericEdit(row._rowIndex, field, e.target.value)
                            }
                            className="w-16 rounded border border-slate-200 px-1.5 py-0.5 text-right tabular-nums focus:border-indigo-500 focus:outline-none"
                          />
                        </td>
                      ))}
                      <td className="px-2 py-1.5 text-right tabular-nums text-rose-700 font-medium">
                        {fmt2(row.total_deduc)}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-bold text-slate-900">
                        {fmt2(row.net_pay)}
                      </td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        {isMatched ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3 h-3" />
                            {row.match_method}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setQuickAddDraft({
                                rowIndex: row._rowIndex,
                                empname: row.employee_name,
                                salaryname: row.employee_name,
                                pfno: '',
                                esino: '',
                                uanno: '',
                                salaryamt: fmt2(row.gross),
                                daily_rate: fmt2(row.daily_rate),
                                salarytype:
                                  row.salary_type ||
                                  (row.source_sheet === 'Sheet1' ? 'FIXED' : 'DAILY WAGES'),
                                category: row.category || 'GENERAL',
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer whitespace-nowrap"
                          >
                            <UserPlus className="w-3 h-3" />+ Add to Master
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Category Subtotals, Net Total, PT Details & Commit Bar */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 space-y-2 text-xs">
          {rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-700">
              <div className="flex flex-wrap items-center gap-4">
                {summary.categories.map((c) => (
                  <span key={c.category} className="rounded bg-white border border-slate-200 px-2 py-1">
                    <strong>{c.category}</strong> ({c.count}): Gross{' '}
                    <strong className="tabular-nums">{fmt2(c.gross)}</strong> • Net{' '}
                    <strong className="tabular-nums text-emerald-700">{fmt2(c.net_pay)}</strong>
                  </span>
                ))}
                <span className="rounded bg-slate-900 text-white px-2.5 py-1">
                  <strong>Net Total</strong> ({summary.net.count}): Gross{' '}
                  <strong className="tabular-nums">{fmt2(summary.net.gross)}</strong> • Ded{' '}
                  <strong className="tabular-nums">{fmt2(summary.net.total_deduc)}</strong> • Net{' '}
                  <strong className="tabular-nums text-emerald-300">{fmt2(summary.net.net_pay)}</strong>
                </span>
              </div>
              <div className="text-slate-600">
                PT Details:{' '}
                {[0, 20, 80, 150, 200]
                  .map((s) => `${s}×${summary.ptSlabs[s]}=${s * summary.ptSlabs[s]}`)
                  .join(' | ')}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={parsing || committing}
              onClick={() => {
                setPreviewMeta(null);
                setRows([]);
                onClose();
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={parsing || committing || summary.included === 0}
              onClick={handleAcceptAndSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {committing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              {committing ? 'Saving…' : `Accept & Save Records (${summary.included})`}
            </button>
          </div>
        </div>

        {/* Inline Quick-Add Modal for Unmatched Row */}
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
                <span className="text-sm font-semibold">Add Employee to Master</span>
                <button
                  type="button"
                  onClick={() => setQuickAddDraft(null)}
                  className="rounded p-1 text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Employee Name *</label>
                  <input
                    type="text"
                    required
                    value={quickAddDraft.empname}
                    onChange={(e) =>
                      setQuickAddDraft((p) => ({ ...p, empname: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">PF No. (Optional)</label>
                    <input
                      type="text"
                      value={quickAddDraft.pfno}
                      onChange={(e) =>
                        setQuickAddDraft((p) => ({ ...p, pfno: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">ESIC No. (Optional)</label>
                    <input
                      type="text"
                      value={quickAddDraft.esino}
                      onChange={(e) =>
                        setQuickAddDraft((p) => ({ ...p, esino: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">UAN No. (Optional)</label>
                    <input
                      type="text"
                      value={quickAddDraft.uanno}
                      onChange={(e) =>
                        setQuickAddDraft((p) => ({ ...p, uanno: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Salary Type</label>
                    <select
                      aria-label="Quick Add Salary Type"
                      value={quickAddDraft.salarytype || 'DAILY WAGES'}
                      onChange={(e) =>
                        setQuickAddDraft((p) => ({ ...p, salarytype: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
                    >
                      <option value="FIXED">FIXED</option>
                      <option value="DAILY WAGES">DAILY WAGES</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Daily Rate (Roj / Day)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={quickAddDraft.daily_rate ?? '0.00'}
                      onChange={(e) =>
                        setQuickAddDraft((p) => ({ ...p, daily_rate: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-right"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Salary (Rs.)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={quickAddDraft.salaryamt}
                      onChange={(e) =>
                        setQuickAddDraft((p) => ({ ...p, salaryamt: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-right"
                    />
                  </div>
                </div>
              </div>
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setQuickAddDraft(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingQuickAdd}
                  className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                >
                  {savingQuickAdd ? 'Saving…' : 'Save to Master'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
