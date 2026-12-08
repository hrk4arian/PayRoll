import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  assignEmployeeJobRates,
  createItem,
  createJobRate,
  fetchAttendanceMatrix,
  fetchDailyAttendanceEntry,
  fetchItems,
  fetchPieceWorkMonthlyGrid,
  fetchSavedAttendanceMonths,
  initAttendanceMonth,
  pushAttendanceToSalaryPreview,
  saveAttendanceMatrix,
  saveDailyAttendanceEntry,
  savePieceWorkMonthlyGrid,
} from '../api/payrollApi';
import { toTitleCaseLabel } from '../utils/textFormat';
import {
  KEYBOARD_HIGHLIGHT_ROW_CLASS,
  useKeyboardListNavigation,
} from '../hooks/useKeyboardListNavigation';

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

const FY_MONTHS = [
  { code: 'APR', month: 4 },
  { code: 'MAY', month: 5 },
  { code: 'JUN', month: 6 },
  { code: 'JUL', month: 7 },
  { code: 'AUG', month: 8 },
  { code: 'SEP', month: 9 },
  { code: 'OCT', month: 10 },
  { code: 'NOV', month: 11 },
  { code: 'DEC', month: 12 },
  { code: 'JAN', month: 1 },
  { code: 'FEB', month: 2 },
  { code: 'MAR', month: 3 },
];

function getFyStartYearFromYm(ym) {
  const [yStr, mStr] = String(ym || '').split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return 2026;
  return m >= 4 ? y : y - 1;
}

function fyMonthToYm(fyStartYear, monthNum) {
  const y = monthNum >= 4 ? fyStartYear : fyStartYear + 1;
  return `${y}-${String(monthNum).padStart(2, '0')}`;
}

function ymToFyCode(ym) {
  const [, mStr] = String(ym || '').split('-');
  const m = Number(mStr);
  return FY_MONTHS.find((fm) => fm.month === m)?.code || 'DEC';
}

function fmtCompactRate(n) {
  return String(round2(n));
}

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

function fmtPieces(n) {
  const num = round2(n);
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

export default function DailyAttendanceView({
  activeCompany = null,
  currentUser = null,
  onPushToSalaryPreview,
}) {
  const canModify = currentUser ? Boolean(currentUser.is_admin || currentUser.can_modify) : true;
  const canViewRates = currentUser ? Boolean(currentUser.is_admin || currentUser.can_view_rates) : true;
  const [subView, setSubView] = useState('matrix'); // 'matrix' | 'ot_contract' | 'single'
  const [gridSubTab, setGridSubTab] = useState('fixed'); // 'fixed' | 'salary' | 'daily_wages'
  const [previousAttendanceTab, setPreviousAttendanceTab] = useState('grid'); // 'grid' | 'ot_contract'
  const [monthInput, setMonthInput] = useState(() => getCurrentMonthInput());
  const [initialMonthResolved, setInitialMonthResolved] = useState(false);
  const [pendingCreateMonth, setPendingCreateMonth] = useState(null); // { ym, code, label }
  const [creatingMonth, setCreatingMonth] = useState(false);
  const fyStartYear = useMemo(() => getFyStartYearFromYm(monthInput), [monthInput]);
  const selectedFyCode = useMemo(() => ymToFyCode(monthInput), [monthInput]);
  const monthYear = useMemo(() => monthInputToLabel(monthInput), [monthInput]);
  const [matrix, setMatrix] = useState(null);
  const [dirtyCells, setDirtyCells] = useState({}); // key `${uniqid}::${att_date}` -> { uniqid, att_date, status }
  const [loadingMatrix, setLoadingMatrix] = useState(false);
  const [savingMatrix, setSavingMatrix] = useState(false);
  const [pushingSalary, setPushingSalary] = useState(false);
  const [gridSearch, setGridSearch] = useState('');

  // Single / Item View state
  const [items, setItems] = useState([]);
  const [singleUniqid, setSingleUniqid] = useState('');
  const [singleDate, setSingleDate] = useState(() => getTodayDateInput());
  const [singleEntry, setSingleEntry] = useState(null);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);

  // Overtime & Contract tab + Short-Name lookup + Inline Quick Item/Rate Modal
  const [otSearch, setOtSearch] = useState('');
  const [showAllRates, setShowAllRates] = useState(false);
  const [quickItemModalOpen, setQuickItemModalOpen] = useState(false);
  const [quickItemForm, setQuickItemForm] = useState({
    item_name: '',
    operation_name: '',
    short_name: '',
    rate_per_piece: '0.00',
  });
  const [savingQuickItem, setSavingQuickItem] = useState(false);
  const [assignRateSearch, setAssignRateSearch] = useState('');
  const [selectedAssignRateIds, setSelectedAssignRateIds] = useState([]);
  const [savingAssignedRates, setSavingAssignedRates] = useState(false);
  const [alsoAssignToEmployee, setAlsoAssignToEmployee] = useState(true);
  const [activePieceRowIdx, setActivePieceRowIdx] = useState(null);

  // Quantity-only 1-31 Monthly Piece-Rate Matrix state
  const [pieceGrid, setPieceGrid] = useState(null);
  const [loadingPieceGrid, setLoadingPieceGrid] = useState(false);
  const [savingPieceGrid, setSavingPieceGrid] = useState(false);
  const [dirtyPieceCells, setDirtyPieceCells] = useState({});
  const pieceInputRefs = useRef({});
  const pieceRowRefs = useRef({});
  const [activePieceGridRow, setActivePieceGridRow] = useState(-1);

  // Keyboard highlight & scroll refs for Attendance Grid View
  const gridCellRefs = useRef({});
  const [activeGridDayIdx, setActiveGridDayIdx] = useState(-1);
  const [openDayMenu, setOpenDayMenu] = useState(null);

  useEffect(() => {
    if (openDayMenu === null) return;
    const close = () => setOpenDayMenu(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [openDayMenu]);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const flatJobRates = useMemo(() => {
    const out = [];
    for (const it of items) {
      for (const op of it.operations || []) {
        out.push({
          ...op,
          item_id: it.id,
          item_name: it.item_name,
        });
      }
    }
    return out;
  }, [items]);

  const availableItemsForSingle = useMemo(() => {
    const allowedSet = new Set(singleEntry?.allowed_job_rate_ids || []);
    const shouldFilter =
      Boolean(singleEntry?.contract_enabled) && allowedSet.size > 0 && !showAllRates;
    if (!shouldFilter) return items;
    return items
      .map((it) => ({
        ...it,
        operations: (it.operations || []).filter((op) => allowedSet.has(op.id)),
      }))
      .filter((it) => it.operations.length > 0);
  }, [items, singleEntry?.contract_enabled, singleEntry?.allowed_job_rate_ids, showAllRates]);

  const availableRatesForSingle = useMemo(() => {
    const allowedSet = new Set(singleEntry?.allowed_job_rate_ids || []);
    const shouldFilter =
      Boolean(singleEntry?.contract_enabled) && allowedSet.size > 0 && !showAllRates;
    if (!shouldFilter) return flatJobRates;
    return flatJobRates.filter((r) => allowedSet.has(r.id));
  }, [flatJobRates, singleEntry?.contract_enabled, singleEntry?.allowed_job_rate_ids, showAllRates]);

  const otContractEmployees = useMemo(() => {
    const list = (matrix?.employees || []).filter(
      (e) => e.overtime_enabled || e.contract_enabled
    );
    const q = otSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        (e.empname || '').toLowerCase().includes(q) ||
        (e.uniqid || '').toLowerCase().includes(q)
    );
  }, [matrix?.employees, otSearch]);

  const gridTabCounts = useMemo(() => {
    const counts = { fixed: 0, salary: 0, daily_wages: 0 };
    for (const e of matrix?.employees || []) {
      const st = String(e.salarytype || 'FIXED').trim().toUpperCase();
      if (st === 'DAILY WAGES') counts.daily_wages += 1;
      else if (st === 'SALARY' || st === 'MONTHLY') counts.salary += 1;
      else counts.fixed += 1;
    }
    return counts;
  }, [matrix?.employees]);

  const filteredGridEmployees = useMemo(() => {
    const list = (matrix?.employees || []).filter((e) => {
      const st = String(e.salarytype || 'FIXED').trim().toUpperCase();
      if (gridSubTab === 'daily_wages') return st === 'DAILY WAGES';
      if (gridSubTab === 'salary') return st === 'SALARY' || st === 'MONTHLY';
      return st !== 'DAILY WAGES' && st !== 'SALARY' && st !== 'MONTHLY';
    });
    const q = gridSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (e) =>
        (e.empname || '').toLowerCase().includes(q) ||
        (e.uniqid || '').toLowerCase().includes(q)
    );
  }, [matrix?.employees, gridSubTab, gridSearch]);

  const gridNav = useKeyboardListNavigation({
    itemsCount: filteredGridEmployees.length,
  });

  const otNav = useKeyboardListNavigation({
    itemsCount: otContractEmployees.length,
  });

  const openManageRatesModal = useCallback(
    (rowIdx = null) => {
      setActivePieceRowIdx(rowIdx);
      setSelectedAssignRateIds(
        Array.isArray(singleEntry?.allowed_job_rate_ids) ? [...singleEntry.allowed_job_rate_ids] : []
      );
      setAssignRateSearch('');
      setAlsoAssignToEmployee(true);
      setQuickItemModalOpen(true);
    },
    [singleEntry?.allowed_job_rate_ids]
  );

  const filteredModalJobRates = useMemo(() => {
    const active = flatJobRates.filter((r) => r.is_active !== false);
    const q = assignRateSearch.trim().toLowerCase();
    if (!q) return active;
    return active.filter(
      (r) =>
        (r.short_name || '').toLowerCase().includes(q) ||
        (r.item_name || '').toLowerCase().includes(q) ||
        (r.operation_name || '').toLowerCase().includes(q)
    );
  }, [flatJobRates, assignRateSearch]);

  const handleSaveAssignedRates = async () => {
    if (!singleEntry?.uniqid || savingAssignedRates) return;
    setSavingAssignedRates(true);
    setError('');
    setSuccess('');
    try {
      const res = await assignEmployeeJobRates(singleEntry.uniqid, {
        job_rate_ids: selectedAssignRateIds,
        enable_contract_if_assigned: true,
      });
      setSingleEntry((p) =>
        p
          ? {
              ...p,
              contract_enabled: res.contract_enabled,
              allowed_job_rate_ids: res.allowed_job_rate_ids,
            }
          : p
      );
      await loadMatrix();
      if (singleUniqid && monthYear) {
        await loadPieceGrid(singleUniqid, monthYear);
      }
      setQuickItemModalOpen(false);
      setSuccess(
        `Assigned ${res.allowed_job_rate_ids.length} job rate(s) to ${singleEntry.empname} (${singleEntry.uniqid}).`
      );
    } catch (err) {
      setError(err.message || 'Failed to assign job rates to employee.');
    } finally {
      setSavingAssignedRates(false);
    }
  };

  const handleSaveQuickItem = async (e) => {
    e.preventDefault();
    const itemName = toTitleCaseLabel(quickItemForm.item_name);
    const opName = toTitleCaseLabel(quickItemForm.operation_name);
    if (!itemName || !opName || savingQuickItem) return;
    setSavingQuickItem(true);
    setError('');
    setSuccess('');
    try {
      let targetItem = items.find(
        (it) => it.item_name.trim().toLowerCase() === itemName.toLowerCase()
      );
      if (!targetItem) {
        targetItem = await createItem({ item_name: itemName, description: '', is_active: true });
      }
      const createdRate = await createJobRate({
        item_id: targetItem.id,
        operation_name: opName,
        short_name: (quickItemForm.short_name || '').trim(),
        rate_per_piece: Number(quickItemForm.rate_per_piece) || 0,
        is_active: true,
      });
      const updatedItems = await fetchItems();
      setItems(updatedItems);

      let assignedResult = null;
      if (singleEntry?.uniqid && alsoAssignToEmployee) {
        const nextIds = Array.from(
          new Set([...(singleEntry.allowed_job_rate_ids || []), createdRate.id])
        );
        assignedResult = await assignEmployeeJobRates(singleEntry.uniqid, {
          job_rate_ids: nextIds,
          enable_contract_if_assigned: true,
        });
      }

      if (singleEntry) {
        setSingleEntry((p) => {
          if (!p) return p;
          const nextPieceItems =
            activePieceRowIdx !== null && p.piece_items?.[activePieceRowIdx]
              ? p.piece_items.map((itemRow, i) =>
                  i === activePieceRowIdx
                    ? {
                        ...itemRow,
                        short_name: createdRate.short_name || '',
                        item_id: targetItem.id,
                        item_name: targetItem.item_name,
                        job_rate_id: createdRate.id,
                        operation_name: createdRate.operation_name,
                        rate_per_piece: createdRate.rate_per_piece,
                      }
                    : itemRow
                )
              : p.piece_items;
          return {
            ...p,
            ...(assignedResult
              ? {
                  contract_enabled: assignedResult.contract_enabled,
                  allowed_job_rate_ids: assignedResult.allowed_job_rate_ids,
                }
              : {}),
            piece_items: nextPieceItems,
          };
        });
      }

      if (assignedResult) {
        await loadMatrix();
      }
      if (singleUniqid && monthYear) {
        await loadPieceGrid(singleUniqid, monthYear);
      }

      setQuickItemModalOpen(false);
      setActivePieceRowIdx(null);
      setQuickItemForm({ item_name: '', operation_name: '', short_name: '', rate_per_piece: '0.00' });
      setSuccess(
        `Added ${targetItem.item_name} — ${createdRate.operation_name}${
          createdRate.short_name ? ` (${createdRate.short_name})` : ''
        } at Rs. ${Number(createdRate.rate_per_piece).toFixed(2)}${
          assignedResult ? ` & assigned to ${singleEntry.empname}` : ''
        }.`
      );
    } catch (err) {
      setError(err.message || 'Failed to create item/job rate.');
    } finally {
      setSavingQuickItem(false);
    }
  };

  const handleSelectFyMonth = async (nextYm) => {
    if (!/^\d{4}-\d{2}$/.test(nextYm) || nextYm === monthInput) return;
    setError('');
    setSuccess('');
    setLoadingMatrix(true);
    try {
      const nextLabel = monthInputToLabel(nextYm);
      const res = await fetchAttendanceMatrix({
        month_year: nextLabel,
        company_id: activeCompany?.id || null,
      });
      if (!res.has_saved_records) {
        setPendingCreateMonth({
          ym: nextYm,
          code: ymToFyCode(nextYm),
          label: nextLabel,
        });
        return;
      }
      setMonthInput(nextYm);
      setSingleDate((prev) => (prev && prev.startsWith(nextYm) ? prev : `${nextYm}-01`));
      setMatrix(res);
      setDirtyCells({});
      if (!singleUniqid && res.employees?.length > 0) {
        setSingleUniqid(res.employees[0].uniqid);
      }
    } catch (err) {
      setError(err.message || 'Failed to check attendance for selected month.');
    } finally {
      setLoadingMatrix(false);
    }
  };

  const handleConfirmCreateMonth = async () => {
    if (!pendingCreateMonth || creatingMonth) return;
    setCreatingMonth(true);
    setError('');
    try {
      const { ym, code, label } = pendingCreateMonth;
      await initAttendanceMonth({
        month_year: label,
        company_id: activeCompany?.id || null,
      });
      const res = await fetchAttendanceMatrix({
        month_year: label,
        company_id: activeCompany?.id || null,
      });
      setPendingCreateMonth(null);
      setMonthInput(ym);
      setSingleDate(`${ym}-01`);
      setMatrix(res);
      setDirtyCells({});
      if (!singleUniqid && res.employees?.length > 0) {
        setSingleUniqid(res.employees[0].uniqid);
      }
      setSuccess(`Created initial attendance for ${code} (${label}) with Wednesday WO holidays.`);
    } catch (err) {
      setError(err.message || 'Failed to create attendance for selected month.');
    } finally {
      setCreatingMonth(false);
    }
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
    let cancelled = false;
    setInitialMonthResolved(false);
    (async () => {
      const curYm = getCurrentMonthInput();
      let chosen = curYm;
      try {
        const res = await fetchSavedAttendanceMonths(activeCompany?.id || null);
        const savedList = res?.months || [];
        if (savedList.includes(curYm)) {
          chosen = curYm;
        } else if (res?.latest_month) {
          chosen = res.latest_month;
        }
      } catch {
        chosen = curYm;
      }
      if (!cancelled) {
        setMonthInput(chosen);
        setSingleDate((prev) => (prev && prev.startsWith(chosen) ? prev : `${chosen}-01`));
        setInitialMonthResolved(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeCompany?.id]);

  useEffect(() => {
    if (!initialMonthResolved) return;
    loadMatrix();
    fetchItems().then(setItems).catch(() => {});
  }, [initialMonthResolved, monthYear, activeCompany?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const loadPieceGrid = useCallback(async (uid, mYear) => {
    if (!uid || !mYear) return;
    setLoadingPieceGrid(true);
    try {
      const res = await fetchPieceWorkMonthlyGrid({ uniqid: uid, month_year: mYear });
      setPieceGrid(res);
      setDirtyPieceCells({});
    } catch (err) {
      setError(err.message || 'Failed to load monthly piece-rate matrix.');
    } finally {
      setLoadingPieceGrid(false);
    }
  }, []);

  useEffect(() => {
    if (subView === 'single' && singleUniqid && singleDate) {
      loadSingleEntry(singleUniqid, singleDate);
    }
  }, [subView, singleUniqid, singleDate, loadSingleEntry]);

  useEffect(() => {
    if (subView === 'single' && singleUniqid && monthYear) {
      loadPieceGrid(singleUniqid, monthYear);
    }
  }, [subView, singleUniqid, monthYear, loadPieceGrid]);

  const updatePieceGridCell = (jobRateId, dayMeta, rawVal) => {
    const sanitized = String(rawVal ?? '').replace(/[^0-9.]/g, '');
    const parts = sanitized.split('.');
    const normalizedStr = parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('')}` : sanitized;
    const qty = normalizedStr === '' ? 0 : Math.max(0, round2(Number(normalizedStr) || 0));
    setPieceGrid((prev) => {
      if (!prev) return prev;
      const nextItems = prev.items.map((it) => {
        if (it.job_rate_id !== jobRateId) return it;
        const nextDays = { ...it.days, [String(dayMeta.day)]: qty };
        const rowTotal = round2(
          Object.values(nextDays).reduce((acc, v) => acc + (Number(v) || 0), 0)
        );
        return { ...it, days: nextDays, total_qty: rowTotal };
      });
      const nextDayTotals = {};
      let nextGrand = 0;
      for (const dh of prev.day_headers) {
        const dKey = String(dh.day);
        const colSum = round2(
          nextItems.reduce((acc, it) => acc + (Number(it.days?.[dKey]) || 0), 0)
        );
        nextDayTotals[dKey] = colSum;
        nextGrand = round2(nextGrand + colSum);
      }
      return {
        ...prev,
        items: nextItems,
        day_totals: nextDayTotals,
        grand_total_qty: nextGrand,
      };
    });
    setDirtyPieceCells((prev) => ({
      ...prev,
      [`${jobRateId}::${dayMeta.att_date}`]: {
        job_rate_id: jobRateId,
        work_date: dayMeta.att_date,
        quantity: qty,
      },
    }));
  };

  const handleSavePieceGrid = async () => {
    const cells = Object.values(dirtyPieceCells);
    if (!singleUniqid || cells.length === 0 || savingPieceGrid) return;
    setSavingPieceGrid(true);
    setError('');
    setSuccess('');
    try {
      const res = await savePieceWorkMonthlyGrid({
        uniqid: singleUniqid,
        month_year: monthYear,
        company_id: activeCompany?.id || null,
        cells,
      });
      await Promise.all([
        loadPieceGrid(singleUniqid, monthYear),
        loadMatrix(),
        singleDate ? loadSingleEntry(singleUniqid, singleDate) : Promise.resolve(),
      ]);
      setSuccess(
        `Saved monthly piece-rate quantities for ${singleEntry?.empname || singleUniqid} (${res.month_year}). Total Qty: ${fmtPieces(res.grand_total_qty)}`
      );
    } catch (err) {
      setError(err.message || 'Failed to save monthly piece-rate grid.');
    } finally {
      setSavingPieceGrid(false);
    }
  };

  const handlePieceCellKeyDown = (e, rowIdx, dayIdx, totalRows, totalDays) => {
    let nextR = rowIdx;
    let nextD = dayIdx;
    if (e.key === 'ArrowRight') nextD = Math.min(totalDays - 1, dayIdx + 1);
    else if (e.key === 'ArrowLeft') nextD = Math.max(0, dayIdx - 1);
    else if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      nextR = Math.min(totalRows - 1, rowIdx + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      nextR = Math.max(0, rowIdx - 1);
    } else {
      return;
    }
    const rowEl = pieceRowRefs.current[nextR];
    if (rowEl) {
      rowEl.scrollIntoView?.({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
    }
    const target = pieceInputRefs.current[`${nextR}::${nextD}`];
    if (target) {
      setActivePieceGridRow(nextR);
      target.scrollIntoView?.({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
      target.focus();
      target.select?.();
    }
  };

  const handlePieceContainerKeyDown = (e) => {
    const totalRows = pieceGrid?.items?.length || 0;
    if (totalRows <= 0) return;
    if ((e.target?.tagName || '').toLowerCase() === 'input') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const nextR =
        e.key === 'ArrowDown'
          ? activePieceGridRow < 0
            ? 0
            : Math.min(totalRows - 1, activePieceGridRow + 1)
          : Math.max(0, activePieceGridRow <= 0 ? 0 : activePieceGridRow - 1);
      setActivePieceGridRow(nextR);
      pieceRowRefs.current[nextR]?.scrollIntoView?.({
        behavior: 'auto',
        block: 'nearest',
        inline: 'nearest',
      });
    }
  };

  const handleGridCellArrowKey = (e, rowIdx, dayIdx, totalRows, totalDays) => {
    let nextR = rowIdx;
    let nextD = dayIdx;
    if (e.key === 'ArrowRight') nextD = Math.min(totalDays - 1, dayIdx + 1);
    else if (e.key === 'ArrowLeft') nextD = Math.max(0, dayIdx - 1);
    else if (e.key === 'ArrowDown') nextR = Math.min(totalRows - 1, rowIdx + 1);
    else if (e.key === 'ArrowUp') nextR = Math.max(0, rowIdx - 1);
    else return false;
    e.preventDefault();
    gridNav.focusIndex(nextR, false);
    setActiveGridDayIdx(nextD);
    const target = gridCellRefs.current[`${nextR}::${nextD}`];
    if (target) {
      target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      target.focus();
    }
    return true;
  };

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

  const canEditOt = canModify && Boolean(singleEntry?.overtime_enabled);
  const canEditContract = canModify && Boolean(singleEntry?.contract_enabled);
  const isEntryReadOnly = Boolean(singleEntry) && (!canModify || (!canEditOt && !canEditContract));

  const handleSaveSingleEntry = async (e) => {
    e.preventDefault();
    if (!singleEntry || savingEntry || isEntryReadOnly) return;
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
          short_name: p.short_name || '',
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
    <div className="flex flex-col space-y-2.5 min-h-[calc(100vh-115px)]">
      {/* Top Sticky Toolbar (Pinned Across All Sub-Views) */}
      <div className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs rounded-xl border border-slate-200 px-3 sm:px-5 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Calendar className="w-5 h-5 text-indigo-600 shrink-0" />
          <h2 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap">
            Daily Attendance
          </h2>
          {subView === 'single' && (
            <button
              type="button"
              onClick={() =>
                setSubView(previousAttendanceTab === 'ot_contract' ? 'ot_contract' : 'matrix')
              }
              className="ml-2 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {previousAttendanceTab === 'ot_contract'
                ? 'Back to Overtime & Contract'
                : 'Back to Grid View'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
            <button
              type="button"
              aria-label="Previous Financial Year"
              title="Previous Financial Year"
              onClick={() => handleSelectFyMonth(fyMonthToYm(fyStartYear - 1, FY_MONTHS.find((f) => f.code === selectedFyCode)?.month || 4))}
              className="px-1.5 py-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer border-r border-slate-200"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 py-1 text-[11px] font-semibold text-slate-600 bg-slate-50 border-r border-slate-200 whitespace-nowrap">
              FY {fyStartYear}–{String(fyStartYear + 1).slice(-2)}
            </span>
            <select
              aria-label="Financial Year Month"
              value={selectedFyCode}
              onChange={(e) => {
                const fm = FY_MONTHS.find((f) => f.code === e.target.value);
                if (fm) handleSelectFyMonth(fyMonthToYm(fyStartYear, fm.month));
              }}
              className="bg-white px-2.5 py-1.5 font-bold text-slate-800 focus:outline-none cursor-pointer"
            >
              {FY_MONTHS.map((fm) => (
                <option key={fm.code} value={fm.code}>
                  {fm.code}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Next Financial Year"
              title="Next Financial Year"
              onClick={() => handleSelectFyMonth(fyMonthToYm(fyStartYear + 1, FY_MONTHS.find((f) => f.code === selectedFyCode)?.month || 4))}
              className="px-1.5 py-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer border-l border-slate-200"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {subView === 'matrix' && (
            <>
              <button
                type="button"
                disabled={savingMatrix || !canModify}
                onClick={handleSaveMatrix}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 sm:px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {savingMatrix ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Grid {Object.keys(dirtyCells).length > 0 ? `(${Object.keys(dirtyCells).length})` : ''}
              </button>
              <button
                type="button"
                disabled={pushingSalary}
                onClick={handlePushToSalaryPreview}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 sm:px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50 whitespace-nowrap"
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
        <div className="flex-1 flex flex-col w-full max-w-none bg-white rounded-xl border border-slate-200 shadow-xs">
          <div className="sticky top-[56px] z-20 bg-slate-50 border-b border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex flex-col md:flex-row md:items-center md:justify-between gap-2 rounded-t-xl">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                {[
                  { id: 'fixed', label: `Fixed (${gridTabCounts.fixed})` },
                  { id: 'salary', label: `Salary (${gridTabCounts.salary})` },
                  { id: 'daily_wages', label: `Daily Wages (${gridTabCounts.daily_wages})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setGridSubTab(t.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap ${
                      gridSubTab === t.id
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSubView('ot_contract')}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap text-slate-600 hover:text-slate-900"
                >
                  Overtime &amp; Contract
                </button>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search Grid Employee"
                  value={gridSearch}
                  onChange={(e) => setGridSearch(e.target.value)}
                  placeholder="Search employee name or EMP-..."
                  className="w-full rounded-lg border border-slate-300 bg-white pl-7 pr-6 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
                {gridSearch && (
                  <button
                    type="button"
                    aria-label="Clear Grid Search"
                    onClick={() => setGridSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              {matrix && (
                <span className="text-[11px] text-slate-500 whitespace-nowrap">
                  Showing {filteredGridEmployees.length} of {matrix.employees.length}
                </span>
              )}
            </div>
            <span className="text-[11px] text-slate-500">
              Tip: Click any day header (<strong>1, 2, 3…</strong>) to set <strong>P/A/H/L/WO</strong>. Click cell to cycle{' '}
              <strong>"" → P → A → H → L → WO</strong>.
            </span>
          </div>
          <div
            tabIndex={0}
            onKeyDown={gridNav.handleContainerKeyDown}
            className="overflow-auto h-[calc(100vh-250px)] sm:h-[calc(100vh-215px)] min-h-[360px] modern-scroll focus:outline-none"
          >
            {loadingMatrix && !matrix ? (
              <div className="p-10 text-center text-xs text-slate-500">Loading attendance matrix…</div>
            ) : !matrix ? null : (
              <table className="w-full border-collapse text-[11px]">
                <thead className="bg-slate-100 border-b border-slate-200">
                  <tr>
                    <th className="sticky top-0 left-0 z-30 bg-slate-100 px-2.5 py-2 text-left font-semibold text-slate-700 border-r border-slate-200 min-w-[215px] w-56">
                      Employee
                    </th>
                    {matrix.day_headers.map((dh) => {
                      const isMenuOpen = openDayMenu === dh.day;
                      return (
                        <th
                          key={dh.day}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenDayMenu((prev) => (prev === dh.day ? null : dh.day));
                          }}
                          title={`Click to set status for Day ${dh.day} (${dh.weekday})`}
                          className={`sticky top-0 z-20 group relative px-0.5 py-1 text-center border-r border-slate-200 cursor-pointer select-none min-w-[26px] hover:bg-indigo-100 transition ${
                            dh.is_wednesday ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          <div className="font-bold leading-tight">{dh.day}</div>
                          <div className="text-[9px] font-medium leading-tight">{dh.weekday}</div>
                          {isMenuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              role="menu"
                              aria-label={`Set Day ${dh.day} Status`}
                              className="absolute left-1/2 -translate-x-1/2 top-full mt-0.5 z-50 w-20 rounded-lg border border-slate-200 bg-white shadow-lg py-1 text-[11px] font-semibold"
                            >
                              {['P', 'A', 'H', 'L', 'WO'].map((stCode) => (
                                <button
                                  key={stCode}
                                  type="button"
                                  onClick={() => {
                                    handleSetColumnStatus(dh, stCode);
                                    setOpenDayMenu(null);
                                  }}
                                  className="block w-full px-2.5 py-1 text-left text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 cursor-pointer"
                                >
                                  {stCode}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => {
                                  handleSetColumnStatus(dh, '');
                                  setOpenDayMenu(null);
                                }}
                                className="block w-full px-2.5 py-1 text-left text-rose-600 hover:bg-rose-50 border-t border-slate-100 cursor-pointer"
                              >
                                Clear
                              </button>
                            </div>
                          )}
                        </th>
                      );
                    })}
                    <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-emerald-700 bg-emerald-50 whitespace-nowrap">P</th>
                    <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-rose-700 bg-rose-50 whitespace-nowrap">A</th>
                    <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-amber-700 bg-amber-50 whitespace-nowrap">H</th>
                    <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-sky-700 bg-sky-50 whitespace-nowrap">L</th>
                    <th className="sticky top-0 z-20 px-2 py-2 text-center font-bold text-slate-700 bg-slate-100 whitespace-nowrap">WO</th>
                    <th className="sticky top-0 z-20 px-2 py-2 text-right font-semibold text-slate-700 bg-slate-100 whitespace-nowrap">OT</th>
                    <th className="sticky top-0 z-20 px-2 py-2 text-right font-semibold text-slate-700 bg-slate-100 whitespace-nowrap">Pieces Done</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredGridEmployees.length === 0 ? (
                    <tr>
                      <td
                        colSpan={matrix.day_headers.length + 8}
                        className="px-4 py-8 text-center text-xs text-slate-500"
                      >
                        No employees match &ldquo;{gridSearch}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredGridEmployees.map((emp, rIdx) => {
                      const isRowActive = gridNav.activeIndex === rIdx;
                      return (
                    <tr
                      key={emp.uniqid}
                      data-row-index={rIdx}
                      ref={gridNav.registerRowRef(rIdx)}
                      onClick={() => gridNav.focusIndex(rIdx, false)}
                      className={`transition-colors ${
                        isRowActive ? KEYBOARD_HIGHLIGHT_ROW_CLASS : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td
                        className={`sticky left-0 z-10 px-2.5 py-1.5 border-r border-slate-200 min-w-[215px] w-56 ${
                          isRowActive ? 'bg-blue-50' : 'bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          title={`${emp.empname} (${emp.uniqid})`}
                          onClick={(e) => {
                            e.stopPropagation();
                            gridNav.focusIndex(rIdx, false);
                          }}
                          className="text-left cursor-pointer w-full"
                        >
                          <div className="font-semibold text-slate-900 truncate max-w-[205px]">
                            {emp.empname}
                          </div>
                          <div className="text-[10px] text-slate-500">{emp.uniqid}</div>
                        </button>
                      </td>
                      {matrix.day_headers.map((dh, dIdx) => {
                        const st = emp.days[String(dh.day)] || '';
                        const isCellActive = isRowActive && activeGridDayIdx === dIdx;
                        return (
                          <td
                            key={dh.day}
                            className={`p-0.5 text-center border-r border-slate-100 ${
                              dh.is_wednesday ? 'bg-amber-50/50' : ''
                            }`}
                          >
                            <button
                              ref={(el) => {
                                gridCellRefs.current[`${rIdx}::${dIdx}`] = el;
                              }}
                              type="button"
                              onFocus={() => {
                                gridNav.setActiveIndex(rIdx);
                                setActiveGridDayIdx(dIdx);
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                gridNav.setActiveIndex(rIdx);
                                setActiveGridDayIdx(dIdx);
                                updateCellStatus(emp.uniqid, dh, nextStatus(st));
                              }}
                                onKeyDown={(e) => {
                                if (
                                  handleGridCellArrowKey(
                                    e,
                                    rIdx,
                                    dIdx,
                                    filteredGridEmployees.length,
                                    matrix.day_headers.length
                                  )
                                ) {
                                  return;
                                }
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
                              className={`w-[24px] h-6 rounded border text-[10px] cursor-pointer transition ${statusBadgeClass(
                                st,
                                dh.is_wednesday
                              )} ${isCellActive ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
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
                      <td className="px-2 py-1.5 text-right tabular-nums font-medium text-indigo-700">
                        {fmtPieces(emp.total_pieces)}
                      </td>
                    </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* VIEW 1B: OVERTIME & CONTRACT FILTERED TAB */}
      {subView === 'ot_contract' && (
        <div className="flex-1 flex flex-col bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-3 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                {[
                  { id: 'fixed', label: `Fixed (${gridTabCounts.fixed})` },
                  { id: 'salary', label: `Salary (${gridTabCounts.salary})` },
                  { id: 'daily_wages', label: `Daily Wages (${gridTabCounts.daily_wages})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setGridSubTab(t.id);
                      setSubView('matrix');
                    }}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap text-slate-600 hover:text-slate-900"
                  >
                    {t.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSubView('ot_contract')}
                  className="px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition whitespace-nowrap bg-white text-indigo-700 shadow-xs"
                >
                  Overtime &amp; Contract
                </button>
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search Overtime & Contract Employee"
                  value={otSearch}
                  onChange={(e) => setOtSearch(e.target.value)}
                  placeholder="Search by employee name or EMP-..."
                  className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <span className="text-xs text-slate-500 whitespace-nowrap">
                Showing {otContractEmployees.length} OT / Contract employee(s)
              </span>
            </div>
            {canModify && (
              <button
                type="button"
                onClick={() => setQuickItemModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                + Add Item / Job Rate
              </button>
            )}
          </div>
          <div
            tabIndex={0}
            onKeyDown={otNav.handleContainerKeyDown}
            className="overflow-x-auto max-h-[68vh] overflow-y-auto modern-scroll focus:outline-none"
          >
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Code</th>
                  <th className="px-4 py-2.5 font-semibold">Employee</th>
                  <th className="px-4 py-2.5 font-semibold">Flags</th>
                  <th className="px-4 py-2.5 font-semibold text-center">Assigned Rates</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Month OT Hrs</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Month Pieces Done</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {otContractEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No employees have Enable Overtime or Enable Contract checked (or none match your search).
                    </td>
                  </tr>
                ) : (
                  otContractEmployees.map((emp, idx) => {
                    const isOtActive = otNav.activeIndex === idx;
                    return (
                    <tr
                      key={emp.uniqid}
                      ref={otNav.registerRowRef(idx)}
                      onClick={() => otNav.focusIndex(idx, false)}
                      className={`cursor-pointer transition-colors ${
                        isOtActive ? KEYBOARD_HIGHLIGHT_ROW_CLASS : 'hover:bg-indigo-50/50'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-mono text-slate-600">{emp.uniqid}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{emp.empname}</td>
                      <td className="px-4 py-2.5">
                        <div className="inline-flex items-center gap-1.5">
                          {emp.overtime_enabled && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              Overtime
                            </span>
                          )}
                          {emp.contract_enabled && (
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-800">
                              Contract
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-center tabular-nums">
                        {emp.contract_enabled ? (emp.allowed_job_rate_ids || []).length : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">
                        {fmt2(emp.total_ot_hours)}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium text-indigo-700">
                        {fmtPieces(emp.total_pieces)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPreviousAttendanceTab('ot_contract');
                            setSingleUniqid(emp.uniqid);
                            setShowAllRates(false);
                            setSubView('single');
                          }}
                          className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                        >
                          Open OT / Piece Entry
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
      )}

      {/* VIEW 2: SINGLE EMPLOYEE / ITEM PIECE-RATE ENTRY */}
      {subView === 'single' && (
        <form
          onSubmit={handleSaveSingleEntry}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target?.tagName === 'INPUT') {
              e.preventDefault();
            }
          }}
          className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-4 text-xs"
        >
          {isEntryReadOnly && (
            <div className="rounded-lg bg-slate-100 border border-slate-300 px-3 py-1.5 text-[11px] font-semibold text-slate-700 inline-block">
              Overtime &amp; Contract are disabled in Employee Details — Read-Only
            </div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[200px]">
              <label className="block font-medium text-slate-700 mb-1">Employee</label>
              <select
                aria-label="Single Entry Employee"
                value={singleUniqid}
                onChange={(e) => setSingleUniqid(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              >
                {(matrix?.employees || [])
                  .filter((emp) => emp.overtime_enabled || emp.contract_enabled)
                  .map((emp) => (
                    <option key={emp.uniqid} value={emp.uniqid}>
                      {emp.uniqid} — {emp.empname}
                    </option>
                  ))}
              </select>
            </div>
            <div className="w-40">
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
            <div className="w-44">
              <label className="block font-medium text-slate-700 mb-1">Attendance Status</label>
              <select
                aria-label="Attendance Status"
                disabled={isEntryReadOnly}
                value={singleEntry?.status || 'P'}
                onChange={(e) =>
                  setSingleEntry((p) => (p ? { ...p, status: e.target.value } : p))
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
              >
                <option value="P">P — Present</option>
                <option value="A">A — Absent</option>
                <option value="H">H — Half Day</option>
                <option value="L">L — Leave</option>
                <option value="WO">WO — Weekly Holiday</option>
              </select>
            </div>
            <div className="w-24 sm:w-28">
              <label className="block font-medium text-slate-700 mb-1">
                OT Hrs {!canEditOt && singleEntry ? '(Off)' : ''}
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                aria-label="OT Hours"
                disabled={!canEditOt}
                value={singleEntry?.ot_hours ?? '0'}
                onChange={(e) =>
                  setSingleEntry((p) => (p ? { ...p, ot_hours: e.target.value } : p))
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm text-right tabular-nums text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
              />
            </div>
            <button
              type="submit"
              disabled={savingEntry || isEntryReadOnly}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {savingEntry ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5 text-indigo-600" />}
              {savingEntry ? 'Saving…' : 'Save Day Status / OT'}
            </button>
          </div>

          {loadingEntry ? (
            <div className="py-6 text-center text-slate-500">Loading entry…</div>
          ) : singleEntry ? (
            <>

              {/* Quantity-Only (Qty) 1-31 Monthly Piece-Rate Matrix Grid */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800">
                      Monthly Piece-Rate Matrix (Qty) — {monthYear}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Quantity-only grid for assigned items across Days 1–{pieceGrid?.days_in_month || 31}. Use Tab / Arrow / Enter keys to move between cells.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canModify && singleEntry && (
                      <button
                        type="button"
                        onClick={() => openManageRatesModal(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-indigo-600" />
                        + Add / Assign Item
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!canEditContract || savingPieceGrid || Object.keys(dirtyPieceCells).length === 0}
                      onClick={handleSavePieceGrid}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {savingPieceGrid ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      Save Monthly Piece-Rate Grid{' '}
                      {Object.keys(dirtyPieceCells).length > 0 ? `(${Object.keys(dirtyPieceCells).length})` : ''}
                    </button>
                  </div>
                </div>

                <div
                  tabIndex={0}
                  onKeyDown={handlePieceContainerKeyDown}
                  className="overflow-x-auto overflow-y-auto max-h-[65vh] rounded-lg border border-slate-200 modern-scroll focus:outline-none"
                >
                  {loadingPieceGrid && !pieceGrid ? (
                    <div className="p-8 text-center text-xs text-slate-500">
                      Loading monthly piece-rate matrix…
                    </div>
                  ) : !pieceGrid || pieceGrid.items.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                      <p>
                        No items assigned in <strong>Allowed Items &amp; Job Rates</strong> for{' '}
                        <strong>{singleEntry.empname}</strong>.
                      </p>
                      {canModify && (
                        <button
                          type="button"
                          onClick={() => openManageRatesModal(null)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          + Add / Assign Item
                        </button>
                      )}
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-[11px]">
                      <thead className="sticky top-0 z-20 bg-slate-100 border-b border-slate-200 text-slate-700">
                        <tr>
                          <th className="sticky left-0 z-30 bg-slate-100 px-2 sm:px-3 py-2 text-left font-semibold border-r border-slate-200 min-w-[135px] sm:min-w-[230px] w-36 sm:w-60">
                            Item / Operation
                          </th>
                          {pieceGrid.day_headers.map((dh) => (
                            <th
                              key={dh.day}
                              className={`px-1 py-1.5 text-center border-r border-slate-200 min-w-[48px] ${
                                dh.is_wednesday ? 'bg-amber-100/80 text-amber-900' : ''
                              }`}
                            >
                              <div className="font-bold leading-tight">{dh.day}</div>
                              <div className="text-[9px] font-medium leading-tight">{dh.weekday}</div>
                            </th>
                          ))}
                          <th className="sticky right-0 z-30 bg-indigo-50 px-2 sm:px-3 py-2 text-right font-bold text-indigo-800 border-l border-slate-200 min-w-[64px] sm:min-w-[88px] whitespace-nowrap">
                            Total Qty
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {pieceGrid.items.map((itemRow, rIdx) => {
                          const isPieceRowActive = activePieceGridRow === rIdx;
                          return (
                          <tr
                            key={itemRow.job_rate_id}
                            data-row-index={rIdx}
                            ref={(el) => {
                              if (el) pieceRowRefs.current[rIdx] = el;
                              else delete pieceRowRefs.current[rIdx];
                            }}
                            onClick={() => setActivePieceGridRow(rIdx)}
                            className={`transition-colors ${
                              isPieceRowActive
                                ? 'bg-blue-50/90 ring-2 ring-inset ring-blue-500'
                                : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td
                              className={`sticky left-0 z-10 px-2 sm:px-3 py-1.5 border-r border-slate-200 min-w-[135px] sm:min-w-[230px] w-36 sm:w-60 ${
                                isPieceRowActive
                                  ? 'bg-blue-50 border-l-4 border-l-blue-600'
                                  : 'bg-white border-l-4 border-l-transparent'
                              }`}
                            >
                              <div className="flex items-center gap-1.5">
                                {itemRow.short_name ? (
                                  <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 shrink-0">
                                    {itemRow.short_name}
                                  </span>
                                ) : null}
                                <span
                                  className="font-semibold text-slate-900 truncate max-w-[125px] sm:max-w-[200px]"
                                  title={`${itemRow.item_name}${
                                    canViewRates ? ` (${fmtCompactRate(itemRow.rate_per_piece)})` : ''
                                  }${
                                    itemRow.operation_name && itemRow.operation_name !== itemRow.item_name
                                      ? ` — ${itemRow.operation_name}`
                                      : ''
                                  }`}
                                >
                                  {itemRow.item_name}
                                  {canViewRates ? ` (${fmtCompactRate(itemRow.rate_per_piece)})` : ''}
                                </span>
                              </div>
                              {itemRow.operation_name && itemRow.operation_name !== itemRow.item_name && (
                                <div className="text-[10px] text-slate-500 truncate max-w-[125px] sm:max-w-[215px]">
                                  {itemRow.operation_name}
                                </div>
                              )}
                            </td>
                            {pieceGrid.day_headers.map((dh, dIdx) => {
                              const qVal = Number(itemRow.days?.[String(dh.day)] || 0);
                              return (
                                <td
                                  key={dh.day}
                                  className={`p-0.5 text-center border-r border-slate-100 ${
                                    dh.is_wednesday ? 'bg-amber-50/40' : ''
                                  }`}
                                >
                                  <input
                                    ref={(el) => {
                                      pieceInputRefs.current[`${rIdx}::${dIdx}`] = el;
                                    }}
                                    type="text"
                                    inputMode="decimal"
                                    disabled={!canEditContract}
                                    aria-label={`${itemRow.item_name} Day ${dh.day} Qty`}
                                    value={qVal > 0 ? String(qVal) : ''}
                                    placeholder="0"
                                    onFocus={() => setActivePieceGridRow(rIdx)}
                                    onChange={(e) =>
                                      updatePieceGridCell(itemRow.job_rate_id, dh, e.target.value)
                                    }
                                    onKeyDown={(e) =>
                                      handlePieceCellKeyDown(
                                        e,
                                        rIdx,
                                        dIdx,
                                        pieceGrid.items.length,
                                        pieceGrid.day_headers.length
                                      )
                                    }
                                    className="w-11 rounded border border-slate-200 px-1 py-1 text-center text-[11px] tabular-nums text-slate-900 placeholder:text-slate-300 focus:border-indigo-500 focus:bg-indigo-50/30 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                                  />
                                </td>
                              );
                            })}
                            <td className="sticky right-0 z-10 bg-indigo-50/80 px-2 sm:px-3 py-1.5 text-right font-bold tabular-nums text-indigo-900 border-l border-slate-200 whitespace-nowrap">
                              {fmtPieces(itemRow.total_qty)}
                            </td>
                          </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="sticky bottom-0 z-20 bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-800">
                        <tr>
                          <td className="sticky left-0 z-30 bg-slate-100 px-2 sm:px-3 py-2 border-r border-slate-200 whitespace-nowrap">
                            Daily Qty Subtotal
                          </td>
                          {pieceGrid.day_headers.map((dh) => {
                            const colTot = Number(pieceGrid.day_totals?.[String(dh.day)] || 0);
                            return (
                              <td
                                key={dh.day}
                                className={`px-1 py-2 text-center tabular-nums border-r border-slate-200 ${
                                  dh.is_wednesday ? 'bg-amber-100/70' : ''
                                }`}
                              >
                                {colTot > 0 ? fmtPieces(colTot) : '0'}
                              </td>
                            );
                          })}
                          <td className="sticky right-0 z-30 bg-indigo-100 px-2 sm:px-3 py-2 text-right tabular-nums text-indigo-950 border-l border-slate-200 whitespace-nowrap">
                            {fmtPieces(pieceGrid.grand_total_qty)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </form>
      )}

      {/* Create Missing Month Attendance Confirmation Modal */}
      {pendingCreateMonth && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Create Attendance for ${pendingCreateMonth.code}`}
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-indigo-950">
                Create Attendance for {pendingCreateMonth.code}
              </h3>
              <button
                type="button"
                disabled={creatingMonth}
                onClick={() => setPendingCreateMonth(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2">
              <p>
                No saved attendance records exist yet for{' '}
                <strong>
                  {pendingCreateMonth.code} ({pendingCreateMonth.label})
                </strong>
                .
              </p>
              <p className="text-slate-500">
                Do you want to create and save initial attendance records (including Wednesday{' '}
                <strong>WO</strong> holidays) for this month?
              </p>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={creatingMonth}
                onClick={() => setPendingCreateMonth(null)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingMonth}
                onClick={handleConfirmCreateMonth}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
              >
                {creatingMonth && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Create &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Two-Part Modal: Assign Existing Job Rates + Create New Item & Job Rate */}
      {quickItemModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Manage & Add Item & Job Rates"
        >
          <div className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  Manage &amp; Add Item &amp; Job Rates
                </h3>
                {subView === 'single' && singleEntry && (
                  <p className="text-[11px] text-slate-500 truncate">
                    Employee: <strong className="text-slate-800">{singleEntry.empname}</strong> ({singleEntry.uniqid})
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickItemModalOpen(false);
                  setActivePieceRowIdx(null);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 sm:p-5 space-y-5 text-xs">
              {/* SECTION A: Assign Existing Job Rates to Employee */}
              {subView === 'single' && singleEntry && (
                <section className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900">
                        Section A — Assign Existing Job Rates to {singleEntry.empname}
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Checked rates are saved to <code>employee_job_rates</code> and auto-enable Contract work.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedAssignRateIds(
                            flatJobRates.filter((r) => r.is_active !== false).map((r) => r.id)
                          )
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedAssignRateIds([])}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={assignRateSearch}
                      onChange={(e) => setAssignRateSearch(e.target.value)}
                      placeholder="Search by short name, item, or operation..."
                      className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
                    {filteredModalJobRates.length === 0 ? (
                      <div className="px-3 py-4 text-center text-slate-500">
                        No matching active job rates found. Create one below.
                      </div>
                    ) : (
                      filteredModalJobRates.map((r) => {
                        const checked = selectedAssignRateIds.includes(r.id);
                        return (
                          <label
                            key={r.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-indigo-50/40 cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedAssignRateIds((prev) =>
                                      prev.includes(r.id) ? prev : [...prev, r.id]
                                    );
                                  } else {
                                    setSelectedAssignRateIds((prev) =>
                                      prev.filter((id) => id !== r.id)
                                    );
                                  }
                                }}
                                className="w-4 h-4 rounded border-slate-300 text-indigo-600 shrink-0"
                              />
                              <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 shrink-0">
                                {r.short_name || '—'}
                              </span>
                              <span className="truncate text-slate-800">
                                <strong>{r.item_name}</strong> — {r.operation_name}
                              </span>
                            </div>
                            <span className="shrink-0 font-semibold tabular-nums text-slate-700">
                              {canViewRates ? `Rs. ${Number(r.rate_per_piece).toFixed(2)}` : '—'}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500">
                      {selectedAssignRateIds.length} rate(s) selected
                    </span>
                    <button
                      type="button"
                      disabled={savingAssignedRates}
                      onClick={handleSaveAssignedRates}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                    >
                      {savingAssignedRates && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Save Assigned Rates
                    </button>
                  </div>
                </section>
              )}

              {/* SECTION B: Create New Item & Job Rate */}
              <form
                onSubmit={handleSaveQuickItem}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5"
              >
                <div>
                  <h4 className="text-xs font-bold text-slate-900">
                    Section B — Create New Item &amp; Job Rate
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Pick an existing item or enter a new item name, operation, short name, and rate.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Select Existing Item (Optional)
                    </label>
                    <select
                      value={
                        items.find(
                          (it) =>
                            it.item_name.trim().toLowerCase() ===
                            quickItemForm.item_name.trim().toLowerCase()
                        )?.id || ''
                      }
                      onChange={(e) => {
                        const found = items.find((it) => it.id === Number(e.target.value));
                        setQuickItemForm((p) => ({
                          ...p,
                          item_name: found ? found.item_name : '',
                        }));
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="">-- Create New Item --</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.item_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Item Name *</label>
                    <input
                      type="text"
                      required
                      value={quickItemForm.item_name}
                      onChange={(e) =>
                        setQuickItemForm((p) => ({ ...p, item_name: e.target.value }))
                      }
                      placeholder="e.g. Camshaft"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">Operation Name *</label>
                  <input
                    type="text"
                    required
                    value={quickItemForm.operation_name}
                    onChange={(e) =>
                      setQuickItemForm((p) => ({ ...p, operation_name: e.target.value }))
                    }
                    placeholder="e.g. 3 Cyl - Grinding"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Short Name</label>
                    <input
                      type="text"
                      value={quickItemForm.short_name}
                      onChange={(e) =>
                        setQuickItemForm((p) => ({ ...p, short_name: e.target.value }))
                      }
                      placeholder="e.g. 3cylgr"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Rate / Piece (Rs.) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={quickItemForm.rate_per_piece}
                      onChange={(e) =>
                        setQuickItemForm((p) => ({ ...p, rate_per_piece: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-right"
                    />
                  </div>
                </div>

                {subView === 'single' && singleEntry && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={alsoAssignToEmployee}
                      onChange={(e) => setAlsoAssignToEmployee(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-indigo-600"
                    />
                    Also assign to <strong>{singleEntry.empname}</strong>
                  </label>
                )}

                <div className="pt-2 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuickItemModalOpen(false);
                      setActivePieceRowIdx(null);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 font-semibold text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingQuickItem}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                  >
                    {savingQuickItem && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {savingQuickItem ? 'Saving…' : 'Create & Apply Rate'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
