import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  Save,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  fetchAttendanceMatrix,
  fetchDailyAttendanceEntry,
  fetchItems,
  pushAttendanceToSalaryPreview,
  saveAttendanceMatrix,
  saveDailyAttendanceEntry,
} from '../api/payrollApi';

const STATUS_CYCLE = ['', 'P', 'A', 'H', 'L', 'WO'];

function nextStatus(cur) {
  const idx = STATUS_CYCLE.indexOf(cur || '');
  if (idx === -1) return 'P';
  return STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
}

function recountDays(days) {
  let p = 0, a = 0, h = 0, l = 0, wo = 0;
  Object.values(days).forEach((s) => {
    if (s === 'P') p += 1;
    else if (s === 'A') a += 1;
    else if (s === 'H') h += 1;
    else if (s === 'L') l += 1;
    else if (s === 'WO') wo += 1;
  });
  return { p_count: p, a_count: a, h_count: h, l_count: l, wo_count: wo };
}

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

const MONTH_ABBRS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getCurrentMonthInput() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getTodayDateInput() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function monthInputToLabel(ym) {
  const [yStr, mStr] = String(ym || '').split('-');
  const y = Number(yStr);
  const mIdx = Number(mStr) - 1;
  if (!Number.isFinite(y) || !Number.isFinite(mIdx) || mIdx < 0 || mIdx > 11) {
    return 'Dec-2026';
  }
  return `${MONTH_ABBRS[mIdx]}-${y}`;
}

function shiftMonthInput(ym, delta) {
  const [yStr, mStr] = String(ym || '').split('-');
  const y = Number(yStr);
  const mIdx = Number(mStr) - 1;
  const d = new Date(Number.isFinite(y) ? y : 2026, (Number.isFinite(mIdx) ? mIdx : 11) + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function fmt2(n) {
  return round2(n).toFixed(2);
}

export default function DailyAttendanceView({
  activeCompany = null,
  onPushToSalaryPreview,
}) {
  const [subView, setSubView] = useState('matrix'); // 'matrix' | 'single'
  const [monthInput, setMonthInput] = useState(() => getCurrentMonthInput());
  const monthYear = useMemo(() => monthInputToLabel(monthInput), [monthInput]);
  const [matrix, setMatrix] = useState(null);
  const [dirtyCells, setDirtyCells] = useState({}); // key `${uniqid}::${att_date}` -> { uniqid, att_date, status }
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [savingMatrix, setSavingMatrix] = useState(false);
  const [pushingSalary, setPushingSalary] = useState(false);
  const [clearDayNum, setClearDayNum] = useState('1');

  // Single / Item View state
  const [items, setItems] = useState([]);
  const [singleUniqid, setSingleUniqid] = useState('');
  const [singleDate, setSingleDate] = useState(() => getTodayDateInput());
  const [singleEntry, setSingleEntry] = useState(null);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleMonthInputChange = (nextYm) => {
    if (!/^\d{4}-\d{2}$/.test(nextYm)) return;
    setMonthInput(nextYm);
    setClearDayNum('1');
    setSingleDate((prev) => (prev && prev.startsWith(nextYm) ? prev : `${nextYm}-01`));
  };

  const singleDateBounds = useMemo(() => {
    const [yStr, mStr] = monthInput.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const days = matrix?.days_in_month || (Number.isFinite(y) && Number.isFinite(m) ? new Date(y, m, 0).getDate() : 31);
    return {
      min: `${monthInput}-01`,
      max: `${monthInput}-${String(days).padStart(2, '0')}`,
    };
  }, [monthInput, matrix?.days_in_month]);

  const loadMatrix = useCallback(async () => {
    setLoadingMatrix(true);
    setError('');
    try {
      const res = await fetchAttendanceMatrix({
        month_year: monthYear,
        company_id: activeCompany?.id || null,
      });
      setMatrix(res);
      setDirtyCells({});
      if (!singleUniqid && res.employees?.length > 0) {
        setSingleUniqid(res.employees[0].uniqid);
      }
    } catch (err) {
      setError(err.message || 'Failed to load attendance matrix.');
    } finally {
      setLoadingMatrix(false);
    }
  }, [monthYear, activeCompany?.id, singleUniqid]);

  useEffect(() => {
    loadMatrix();
    fetchItems().then(setItems).catch(() => {});
  }, [monthYear, activeCompany?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadSingleEntry = useCallback(async (uid, dt) => {
    if (!uid || !dt) return;
    setLoadingEntry(true);
    setError('');
    try {
      const res = await fetchDailyAttendanceEntry({ uniqid: uid, att_date: dt });
      setSingleEntry({
        ...res,
        ot_hours: String(res.ot_hours ?? 0),
        piece_items: (res.piece_items || []).map((p, idx) => ({
          ...p,
          _k: `${Date.now()}-${idx}`,
        })),
      });
    } catch (err) {
      setError(err.message || 'Failed to load employee attendance entry.');
    } finally {
      setLoadingEntry(false);
    }
  }, []);

  useEffect(() => {
    if (subView === 'single' && singleUniqid && singleDate) {
      loadSingleEntry(singleUniqid, singleDate);
    }
  }, [subView, singleUniqid, singleDate, loadSingleEntry]);

  const updateCellStatus = (uniqid, dayMeta, newStatus) => {
    setMatrix((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        employees: prev.employees.map((emp) => {
          if (emp.uniqid !== uniqid) return emp;
          const nextDays = { ...emp.days, [String(dayMeta.day)]: newStatus };
          return {
            ...emp,
            days: nextDays,
            ...recountDays(nextDays),
          };
        }),
      };
    });
    setDirtyCells((prev) => ({
      ...prev,
      [`${uniqid}::${dayMeta.att_date}`]: {
        uniqid,
        att_date: dayMeta.att_date,
        status: newStatus,
      },
    }));
  };

  const handleSetColumnStatus = (dayMeta, targetStatus) => {
    if (!matrix) return;
    const updates = {};
    setMatrix((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        employees: prev.employees.map((emp) => {
          const nextDays = { ...emp.days, [String(dayMeta.day)]: targetStatus };
          updates[`${emp.uniqid}::${dayMeta.att_date}`] = {
            uniqid: emp.uniqid,
            att_date: dayMeta.att_date,
            status: targetStatus,
          };
          return { ...emp, days: nextDays, ...recountDays(nextDays) };
        }),
      };
    });
    setDirtyCells((prev) => ({ ...prev, ...updates }));
  };

  const handleToggleColumn = (dayMeta) => {
    if (!matrix || matrix.employees.length === 0) return;
    const allPresent = matrix.employees.every(
      (emp) => (emp.days[String(dayMeta.day)] || '') === 'P'
    );
    handleSetColumnStatus(dayMeta, allPresent ? '' : 'P');
  };

  const handleClearSelectedDay = () => {
    if (!matrix) return;
    const dayMeta = matrix.day_headers.find((d) => String(d.day) === String(clearDayNum));
    if (!dayMeta) return;
    handleSetColumnStatus(dayMeta, '');
    setSuccess(`Cleared Day ${dayMeta.day} (${dayMeta.weekday}) to blank. Click Save Grid to persist.`);
  };

  const handleClearAllDays = () => {
    if (!matrix) return;
    const updates = {};
    setMatrix((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        employees: prev.employees.map((emp) => {
          const nextDays = { ...emp.days };
          for (const d of prev.day_headers) {
            nextDays[String(d.day)] = '';
            updates[`${emp.uniqid}::${d.att_date}`] = {
              uniqid: emp.uniqid,
              att_date: d.att_date,
              status: '',
            };
          }
          return { ...emp, days: nextDays, ...recountDays(nextDays) };
        }),
      };
    });
    setDirtyCells((prev) => ({ ...prev, ...updates }));
    setSuccess('Cleared all days to blank. Click Save Grid to persist.');
  };

  const handleMarkWednesdaysWO = () => {
    if (!matrix) return;
    const wedDays = matrix.day_headers.filter((d) => d.is_wednesday);
    const updates = {};
    setMatrix((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        employees: prev.employees.map((emp) => {
          const nextDays = { ...emp.days };
          for (const d of wedDays) {
            nextDays[String(d.day)] = 'WO';
            updates[`${emp.uniqid}::${d.att_date}`] = {
              uniqid: emp.uniqid,
              att_date: d.att_date,
              status: 'WO',
            };
          }
          return { ...emp, days: nextDays, ...recountDays(nextDays) };
        }),
      };
    });
    setDirtyCells((prev) => ({ ...prev, ...updates }));
    setSuccess('Marked all Wednesdays as WO (Weekly Holiday). Click Save Grid to persist.');
  };

  const handleSaveMatrix = async () => {
    if (!matrix || savingMatrix) return;
    const cells = Object.values(dirtyCells);
    if (cells.length === 0) {
      // Save any pre-marked Wednesday WO cells if user clicks Save Grid immediately
      const wedDays = matrix.day_headers.filter((d) => d.is_wednesday);
      for (const emp of matrix.employees) {
        for (const d of wedDays) {
          if (emp.days[String(d.day)] === 'WO') {
            cells.push({ uniqid: emp.uniqid, att_date: d.att_date, status: 'WO' });
          }
        }
      }
    }
    if (cells.length === 0) return;

    setSavingMatrix(true);
    setError('');
    setSuccess('');
    try {
      const res = await saveAttendanceMatrix({
        month_year: matrix.month_year,
        company_id: activeCompany?.id || null,
        cells,
      });
      setDirtyCells({});
      await loadMatrix();
      setSuccess(`Saved ${res.saved_count} attendance cell(s) for ${res.month_year}.`);
    } catch (err) {
      setError(err.message || 'Failed to save attendance grid.');
    } finally {
      setSavingMatrix(false);
    }
  };

  const handlePushToSalaryPreview = async () => {
    if (pushingSalary) return;
    setPushingSalary(true);
    setError('');
    try {
      const preview = await pushAttendanceToSalaryPreview({
        month_year: monthYear,
        working_days: 27,
        company_id: activeCompany?.id || null,
      });
      if (onPushToSalaryPreview) {
        onPushToSalaryPreview(preview);
      }
    } catch (err) {
      setError(err.message || 'Failed to push attendance to salary preview.');
    } finally {
      setPushingSalary(false);
    }
  };

  const singleComputed = useMemo(() => {
    if (!singleEntry) return { dayEarn: 0, otEarn: 0, pieceEarn: 0, totalEarn: 0 };
    const rate = Number(singleEntry.rate) || 0;
    const otHrs = Number(singleEntry.ot_hours) || 0;
    const dayEarn =
      singleEntry.status === 'P'
        ? round2(rate)
        : singleEntry.status === 'H'
          ? round2(rate * 0.5)
          : 0;
    const otEarn = rate > 0 && otHrs > 0 ? round2((rate / 8) * otHrs) : 0;
    const pieceEarn = round2(
      (singleEntry.piece_items || []).reduce(
        (acc, r) => acc + round2((Number(r.rate_per_piece) || 0) * (Number(r.quantity) || 0)),
        0
      )
    );
    return {
      dayEarn,
      otEarn,
      pieceEarn,
      totalEarn: round2(dayEarn + otEarn + pieceEarn),
    };
  }, [singleEntry]);

  const handleSaveSingleEntry = async (e) => {
    e.preventDefault();
    if (!singleEntry || savingEntry) return;
    setSavingEntry(true);
    setError('');
    setSuccess('');
    try {
      const saved = await saveDailyAttendanceEntry({
        company_id: activeCompany?.id || null,
        uniqid: singleEntry.uniqid,
        att_date: singleDate,
        status: singleEntry.status,
        ot_hours: Number(singleEntry.ot_hours) || 0,
        remarks: singleEntry.remarks || '',
        piece_items: (singleEntry.piece_items || []).map((p) => ({
          item_id: p.item_id ? Number(p.item_id) : null,
          job_rate_id: p.job_rate_id ? Number(p.job_rate_id) : null,
          item_name: p.item_name || 'Item',
          operation_name: p.operation_name || 'Operation',
          rate_per_piece: Number(p.rate_per_piece) || 0,
          quantity: Number(p.quantity) || 0,
          amount: round2((Number(p.rate_per_piece) || 0) * (Number(p.quantity) || 0)),
        })),
      });
      setSingleEntry({
        ...saved,
        ot_hours: String(saved.ot_hours ?? 0),
        piece_items: (saved.piece_items || []).map((p, idx) => ({
          ...p,
          _k: `${Date.now()}-${idx}`,
        })),
      });
      await loadMatrix();
      setSuccess(`Saved attendance & piece-rate entry for ${saved.empname} (${saved.att_date}).`);
    } catch (err) {
      setError(err.message || 'Failed to save attendance entry.');
    } finally {
      setSavingEntry(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Calendar className="w-5 h-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Daily Attendance &amp; Piece-Rate Entry
            </h2>
            <p className="text-xs text-slate-500">
              {activeCompany?.company_name ? `${activeCompany.company_name} • ` : ''}
              Wednesdays auto-marked as Weekly Holiday (WO)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setSubView('matrix')}
              className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition ${
                subView === 'matrix'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Grid View (1–31)
            </button>
            <button
              type="button"
              onClick={() => setSubView('single')}
              className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition ${
                subView === 'single'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single / Item View
            </button>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
            <button
              type="button"
              aria-label="Previous Month"
              title="Previous Month"
              onClick={() => handleMonthInputChange(shiftMonthInput(monthInput, -1))}
              className="px-2 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer border-r border-slate-200"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="month"
              aria-label="Attendance Month"
              value={monthInput}
              onChange={(e) => e.target.value && handleMonthInputChange(e.target.value)}
              className="bg-transparent px-2 py-1 font-semibold text-slate-800 focus:outline-none cursor-pointer"
            />
            <span className="px-2 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 border-l border-slate-200">
              {monthYear}
            </span>
            <button
              type="button"
              aria-label="Next Month"
              title="Next Month"
              onClick={() => handleMonthInputChange(shiftMonthInput(monthInput, 1))}
              className="px-2 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer border-l border-slate-200"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {subView === 'matrix' && (
            <>
              <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
                <select
                  aria-label="Clear Day Column Select"
                  value={clearDayNum}
                  onChange={(e) => setClearDayNum(e.target.value)}
                  className="bg-transparent px-2 py-1.5 text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
                >
                  {(matrix?.day_headers || []).map((dh) => (
                    <option key={dh.day} value={String(dh.day)}>
                      Day {dh.day} ({dh.weekday})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleClearSelectedDay}
                  className="border-l border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                >
                  Clear Day Column
                </button>
              </div>
              <button
                type="button"
                onClick={handleClearAllDays}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                Clear All Days
              </button>
              <button
                type="button"
                onClick={handleMarkWednesdaysWO}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                Mark Wednesdays Holiday (WO)
              </button>
              <button
                type="button"
                disabled={savingMatrix}
                onClick={handleSaveMatrix}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
              >
                {savingMatrix ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Grid {Object.keys(dirtyCells).length > 0 ? `(${Object.keys(dirtyCells).length})` : ''}
              </button>
              <button
                type="button"
                disabled={pushingSalary}
                onClick={handlePushToSalaryPreview}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
              >
                {pushingSalary ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowRightCircle className="w-3.5 h-3.5" />
                )}
                Push Month Attendance to Salary Preview
              </button>
            </>
          )}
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

      {/* VIEW 1: MONTHLY MATRIX GRID (1-31) */}
      {subView === 'matrix' && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>
              Tip: Click any day header (<strong>1, 2, 3…</strong>) to fill with <strong>P</strong> (click again or{' '}
              <strong>×</strong> to clear). Click any cell to cycle <strong>"" → P → A → H → L → WO → ""</strong> (or press
              P/A/H/L/W, Delete/Backspace to clear).
            </span>
            <span>Click an employee name to open Single / Item View.</span>
          </div>
          <div className="overflow-auto max-h-[68vh] modern-scroll">
            {loadingMatrix && !matrix ? (
              <div className="p-10 text-center text-xs text-slate-500">Loading attendance matrix…</div>
            ) : !matrix ? null : (
              <table className="w-max min-w-full border-collapse text-[11px]">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200">
                  <tr>
                    <th className="sticky left-0 z-20 bg-slate-100 px-3 py-2 text-left font-semibold text-slate-700 border-r border-slate-200 min-w-[185px]">
                      Employee
                    </th>
                    {matrix.day_headers.map((dh) => {
                      const allP =
                        matrix.employees.length > 0 &&
                        matrix.employees.every((emp) => (emp.days[String(dh.day)] || '') === 'P');
                      return (
                        <th
                          key={dh.day}
                          onClick={() => handleToggleColumn(dh)}
                          title={
                            allP
                              ? `Click to clear Day ${dh.day} (${dh.weekday})`
                              : `Click to mark all Present (P) on ${dh.day} (${dh.weekday})`
                          }
                          className={`group relative px-1 py-1 text-center border-r border-slate-200 cursor-pointer select-none min-w-[32px] hover:bg-indigo-100 transition ${
                            dh.is_wednesday ? 'bg-amber-100/80 text-amber-900' : 'text-slate-700'
                          }`}
                        >
                          <button
                            type="button"
                            aria-label={`Clear day ${dh.day}`}
                            title={`Clear Day ${dh.day}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSetColumnStatus(dh, '');
                            }}
                            className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full text-[9px] leading-none flex items-center justify-center text-slate-400 hover:bg-rose-100 hover:text-rose-700 opacity-70 group-hover:opacity-100 cursor-pointer"
                          >
                            ×
                          </button>
                          <div className="font-bold leading-tight pr-1">{dh.day}</div>
                          <div className="text-[9px] font-medium leading-tight">{dh.weekday}</div>
                        </th>
                      );
                    })}
                    <th className="px-2 py-2 text-center font-bold text-emerald-700 bg-emerald-50/60">P</th>
                    <th className="px-2 py-2 text-center font-bold text-rose-700 bg-rose-50/60">A</th>
                    <th className="px-2 py-2 text-center font-bold text-amber-700 bg-amber-50/60">H</th>
                    <th className="px-2 py-2 text-center font-bold text-sky-700 bg-sky-50/60">L</th>
                    <th className="px-2 py-2 text-center font-bold text-slate-700 bg-slate-100">WO</th>
                    <th className="px-2 py-2 text-right font-semibold text-slate-700">OT</th>
                    <th className="px-2 py-2 text-right font-semibold text-slate-700">Piece Rs.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {matrix.employees.map((emp) => (
                    <tr key={emp.uniqid} className="hover:bg-slate-50/70">
                      <td className="sticky left-0 z-10 bg-white px-3 py-1.5 border-r border-slate-200">
                        <button
                          type="button"
                          onClick={() => {
                            setSingleUniqid(emp.uniqid);
                            setSubView('single');
                          }}
                          className="text-left hover:text-indigo-700 cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900 truncate max-w-[170px]">
                            {emp.empname}
                          </div>
                          <div className="text-[10px] text-slate-500">{emp.uniqid}</div>
                        </button>
                      </td>
                      {matrix.day_headers.map((dh) => {
                        const st = emp.days[String(dh.day)] || '';
                        return (
                          <td
                            key={dh.day}
                            className={`p-0.5 text-center border-r border-slate-100 ${
                              dh.is_wednesday ? 'bg-amber-50/50' : ''
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => updateCellStatus(emp.uniqid, dh, nextStatus(st))}
                              onKeyDown={(e) => {
                                const k = e.key.toUpperCase();
                                if (k === 'P' || k === 'A' || k === 'H' || k === 'L') {
                                  e.preventDefault();
                                  updateCellStatus(emp.uniqid, dh, k);
                                } else if (k === 'W') {
                                  e.preventDefault();
                                  updateCellStatus(emp.uniqid, dh, 'WO');
                                } else if (e.key === 'Delete' || e.key === 'Backspace') {
                                  e.preventDefault();
                                  updateCellStatus(emp.uniqid, dh, '');
                                }
                              }}
                              className={`w-7 h-6 rounded border text-[10px] cursor-pointer transition ${statusBadgeClass(
                                st,
                                dh.is_wednesday
                              )}`}
                            >
                              {st || '·'}
                            </button>
                          </td>
                        );
                      })}
                      <td className="px-2 py-1.5 text-center font-bold text-emerald-700">{emp.p_count}</td>
                      <td className="px-2 py-1.5 text-center font-bold text-rose-700">{emp.a_count}</td>
                      <td className="px-2 py-1.5 text-center font-bold text-amber-700">{emp.h_count}</td>
                      <td className="px-2 py-1.5 text-center font-bold text-sky-700">{emp.l_count}</td>
                      <td className="px-2 py-1.5 text-center font-bold text-slate-700">{emp.wo_count}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{fmt2(emp.total_ot_hours)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-medium">
                        {fmt2(emp.total_piece_earning)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: SINGLE EMPLOYEE / ITEM PIECE-RATE ENTRY */}
      {subView === 'single' && (
        <form
          onSubmit={handleSaveSingleEntry}
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-5 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Employee</label>
              <select
                aria-label="Single Entry Employee"
                value={singleUniqid}
                onChange={(e) => setSingleUniqid(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              >
                {(matrix?.employees || []).map((emp) => (
                  <option key={emp.uniqid} value={emp.uniqid}>
                    {emp.uniqid} — {emp.empname}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Attendance Date</label>
              <input
                type="date"
                aria-label="Attendance Date"
                value={singleDate}
                min={singleDateBounds.min}
                max={singleDateBounds.max}
                onChange={(e) => setSingleDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Attendance Status</label>
              <select
                aria-label="Attendance Status"
                value={singleEntry?.status || 'P'}
                onChange={(e) =>
                  setSingleEntry((p) => (p ? { ...p, status: e.target.value } : p))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              >
                <option value="P">P — Present</option>
                <option value="A">A — Absent</option>
                <option value="H">H — Half Day</option>
                <option value="L">L — Leave</option>
                <option value="WO">WO — Weekly Holiday</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">OT Hours</label>
              <input
                type="number"
                step="0.5"
                min="0"
                aria-label="OT Hours"
                value={singleEntry?.ot_hours ?? '0'}
                onChange={(e) =>
                  setSingleEntry((p) => (p ? { ...p, ot_hours: e.target.value } : p))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-right tabular-nums text-slate-900"
              />
            </div>
          </div>

          {/* Earning Summary Strip */}
          {loadingEntry ? (
            <div className="py-6 text-center text-slate-500">Loading entry…</div>
          ) : singleEntry ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3">
                <div>
                  <span className="text-slate-500">Day Rate:</span>{' '}
                  <strong className="tabular-nums">{fmt2(singleEntry.rate)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Day Earning:</span>{' '}
                  <strong className="tabular-nums">{fmt2(singleComputed.dayEarn)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">OT Earning:</span>{' '}
                  <strong className="tabular-nums">{fmt2(singleComputed.otEarn)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Piece-Work Earning:</span>{' '}
                  <strong className="tabular-nums text-indigo-700">
                    {fmt2(singleComputed.pieceEarn)}
                  </strong>
                </div>
              </div>

              {/* Multi-Row Piece-Rate Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-800">
                    Piece-Rate / Item Production Work
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setSingleEntry((p) => ({
                        ...p,
                        piece_items: [
                          ...(p.piece_items || []),
                          {
                            _k: `${Date.now()}-${Math.random()}`,
                            item_id: items[0]?.id || null,
                            job_rate_id: items[0]?.operations?.[0]?.id || null,
                            item_name: items[0]?.item_name || '',
                            operation_name: items[0]?.operations?.[0]?.operation_name || '',
                            rate_per_piece: items[0]?.operations?.[0]?.rate_per_piece ?? 0,
                            quantity: 0,
                            amount: 0,
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    + Add Item Row
                  </button>
                </div>

                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                      <tr>
                        <th className="px-3 py-2 font-semibold min-w-[170px]">Item</th>
                        <th className="px-3 py-2 font-semibold min-w-[180px]">Operation</th>
                        <th className="px-3 py-2 font-semibold text-right w-28">Rate / Pc</th>
                        <th className="px-3 py-2 font-semibold text-right w-28">Nos / Qty</th>
                        <th className="px-3 py-2 font-semibold text-right w-28">Amount</th>
                        <th className="px-3 py-2 font-semibold w-14 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(singleEntry.piece_items || []).length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                            No piece-rate items recorded for this date. Click{' '}
                            <strong>+ Add Item Row</strong> to record item quantities.
                          </td>
                        </tr>
                      ) : (
                        singleEntry.piece_items.map((row, idx) => {
                          const selectedItemObj =
                            items.find((it) => it.id === Number(row.item_id)) || null;
                          const ops = selectedItemObj?.operations || [];
                          const rowAmt = round2(
                            (Number(row.rate_per_piece) || 0) * (Number(row.quantity) || 0)
                          );
                          return (
                            <tr key={row._k || idx}>
                              <td className="px-3 py-2">
                                <select
                                  value={row.item_id || ''}
                                  onChange={(e) => {
                                    const nextItem = items.find(
                                      (it) => it.id === Number(e.target.value)
                                    );
                                    const firstOp = nextItem?.operations?.[0] || null;
                                    setSingleEntry((p) => ({
                                      ...p,
                                      piece_items: p.piece_items.map((itemRow, i) =>
                                        i === idx
                                          ? {
                                              ...itemRow,
                                              item_id: nextItem?.id || null,
                                              item_name: nextItem?.item_name || '',
                                              job_rate_id: firstOp?.id || null,
                                              operation_name: firstOp?.operation_name || '',
                                              rate_per_piece: firstOp?.rate_per_piece ?? 0,
                                            }
                                          : itemRow
                                      ),
                                    }));
                                  }}
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                >
                                  <option value="">-- Select Item --</option>
                                  {items.map((it) => (
                                    <option key={it.id} value={it.id}>
                                      {it.item_name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                <select
                                  value={row.job_rate_id || ''}
                                  onChange={(e) => {
                                    const op = ops.find((o) => o.id === Number(e.target.value));
                                    setSingleEntry((p) => ({
                                      ...p,
                                      piece_items: p.piece_items.map((itemRow, i) =>
                                        i === idx
                                          ? {
                                              ...itemRow,
                                              job_rate_id: op?.id || null,
                                              operation_name: op?.operation_name || '',
                                              rate_per_piece: op?.rate_per_piece ?? itemRow.rate_per_piece,
                                            }
                                          : itemRow
                                      ),
                                    }));
                                  }}
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                >
                                  <option value="">-- Select Operation --</option>
                                  {ops.map((op) => (
                                    <option key={op.id} value={op.id}>
                                      {op.operation_name} (Rs. {Number(op.rate_per_piece).toFixed(2)})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={row.rate_per_piece}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSingleEntry((p) => ({
                                      ...p,
                                      piece_items: p.piece_items.map((itemRow, i) =>
                                        i === idx ? { ...itemRow, rate_per_piece: val } : itemRow
                                      ),
                                    }));
                                  }}
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
                                />
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={row.quantity}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSingleEntry((p) => ({
                                      ...p,
                                      piece_items: p.piece_items.map((itemRow, i) =>
                                        i === idx ? { ...itemRow, quantity: val } : itemRow
                                      ),
                                    }));
                                  }}
                                  className="w-full rounded border border-slate-300 px-2 py-1 text-right tabular-nums"
                                />
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">
                                {fmt2(rowAmt)}
                              </td>
                              <td className="px-3 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSingleEntry((p) => ({
                                      ...p,
                                      piece_items: p.piece_items.filter((_, i) => i !== idx),
                                    }))
                                  }
                                  className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <div className="text-xs font-semibold text-slate-700">
                  Total Day Earning:{' '}
                  <strong className="text-sm text-emerald-700 tabular-nums">
                    Rs. {fmt2(singleComputed.totalEarn)}
                  </strong>
                </div>
                <button
                  type="submit"
                  disabled={savingEntry}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                >
                  {savingEntry ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                  {savingEntry ? 'Saving…' : 'Save Entry'}
                </button>
              </div>
            </>
          ) : null}
        </form>
      )}
    </div>
  );
}
