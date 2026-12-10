import { useEffect, useMemo, useState } from 'react';
import { GripVertical, Loader2, RefreshCw, Search, Wrench, X } from 'lucide-react';
import { assignEmployeeJobRates } from '../api/payrollApi';

function fmtCompactRate(val) {
  const num = Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  return Number.isFinite(num) ? String(num) : '0';
}

export default function ContractItemsModal({
  open = false,
  employeeName = '',
  uniqid = '',
  itemsCatalog = [],
  initialSelectedIds = [],
  initialSelectedRates = [],
  canModify = true,
  canViewRates = true,
  isAddMode = false,
  onRefreshRates = null,
  onSaved = null,
  onClose = null,
}) {
  const [draftIds, setDraftIds] = useState([]);
  const [draftRates, setDraftRates] = useState({});
  const [search, setSearch] = useState('');
  const [dragRateId, setDragRateId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const allOps = useMemo(
    () =>
      (itemsCatalog || []).flatMap((it) =>
        (it.operations || []).map((op) => ({
          ...op,
          item_name: it.item_name,
        }))
      ),
    [itemsCatalog]
  );

  useEffect(() => {
    if (!open) return;
    setDraftIds(Array.isArray(initialSelectedIds) ? [...initialSelectedIds] : []);
    const nextRates = {};
    for (const op of allOps) {
      nextRates[op.id] = fmtCompactRate(op.rate_per_piece);
    }
    for (const r of initialSelectedRates || []) {
      if (r && r.job_rate_id != null && r.rate_per_piece != null) {
        nextRates[r.job_rate_id] = fmtCompactRate(r.rate_per_piece);
      }
    }
    setDraftRates(nextRates);
    setSearch('');
    setDragRateId(null);
    setError('');
  }, [open, initialSelectedIds, initialSelectedRates, allOps]);

  const opById = useMemo(() => new Map(allOps.map((op) => [op.id, op])), [allOps]);

  const matchesSearch = (op) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (op.item_name || '').toLowerCase().includes(q) ||
      (op.operation_name || '').toLowerCase().includes(q) ||
      (op.short_name || '').toLowerCase().includes(q) ||
      fmtCompactRate(op.rate_per_piece).includes(q)
    );
  };

  const selectedSet = useMemo(() => new Set(draftIds), [draftIds]);
  const selectedOps = useMemo(
    () => draftIds.map((id) => opById.get(id)).filter((op) => op && matchesSearch(op)),
    [draftIds, opById, search] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const unselectedOps = useMemo(
    () => allOps.filter((op) => !selectedSet.has(op.id) && matchesSearch(op)),
    [allOps, selectedSet, search] // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!open) return null;

  const toggleRate = (opId, checked) => {
    if (!canModify) return;
    setDraftIds((prev) =>
      checked ? (prev.includes(opId) ? prev : [...prev, opId]) : prev.filter((id) => id !== opId)
    );
  };

  const handleDropReorder = (targetId) => {
    if (!canModify || !dragRateId || dragRateId === targetId) return;
    setDraftIds((prev) => {
      const next = [...prev];
      const fromIdx = next.indexOf(dragRateId);
      const toIdx = next.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setDragRateId(null);
  };

  const handleRateChange = (opId, raw) => {
    if (!canModify) return;
    const cleaned = String(raw || '').replace(/[^0-9.]/g, '');
    const parts = cleaned.split('.');
    const normalized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : cleaned;
    setDraftRates((prev) => ({ ...prev, [opId]: normalized }));
  };

  const handleDone = async () => {
    if (!canModify || saving) return;
    const jobRatesPayload = draftIds.map((id) => {
      const raw = draftRates[id];
      const op = opById.get(id);
      const parsed = raw !== undefined && raw !== '' ? Number(raw) : Number(op?.rate_per_piece ?? 0);
      const rounded = Number.isFinite(parsed) ? Math.round((parsed + Number.EPSILON) * 100) / 100 : 0;
      return { job_rate_id: id, rate_per_piece: rounded };
    });
    if (isAddMode || !uniqid) {
      onSaved?.(draftIds, draftIds.length > 0, jobRatesPayload);
      onClose?.();
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await assignEmployeeJobRates(uniqid, {
        job_rate_ids: draftIds,
        job_rates: jobRatesPayload,
        enable_contract_if_assigned: true,
      });
      onSaved?.(
        res.allowed_job_rate_ids || draftIds,
        Boolean(res.contract_enabled),
        res.allowed_job_rates || jobRatesPayload
      );
      onClose?.();
    } catch (err) {
      setError(err.message || 'Failed to save contract items.');
    } finally {
      setSaving(false);
    }
  };

  const renderLabel = (op) => {
    const hasDistinctOp = op.operation_name && op.operation_name !== op.item_name;
    return (
      <span className="leading-tight min-w-0 flex-1">
        <span className="font-semibold text-slate-900">{op.item_name}</span>
        {hasDistinctOp ? (
          <span className="text-slate-600"> — {op.operation_name}</span>
        ) : null}
        {op.short_name ? (
          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700">
            {op.short_name}
          </span>
        ) : null}
      </span>
    );
  };

  const renderRateInput = (op) => {
    if (!canViewRates) return null;
    const val = draftRates[op.id] ?? fmtCompactRate(op.rate_per_piece);
    return (
      <div
        className="flex items-center gap-1.5 shrink-0"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <span className="text-[11px] font-medium text-slate-500">Rate</span>
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Rate for ${op.item_name}`}
          disabled={!canModify}
          readOnly={!canModify}
          value={val}
          onChange={(e) => handleRateChange(op.id, e.target.value)}
          className="w-20 sm:w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-right text-xs font-semibold tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
        />
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Contract Items — ${employeeName || uniqid}`}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        {/* Sticky Header & Search */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Wrench className="w-4 h-4 text-indigo-600 shrink-0" />
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Contract Items — {employeeName || uniqid || 'New Employee'}
              </h3>
              <span className="inline-flex items-center rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 whitespace-nowrap">
                {draftIds.length} selected
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Contract Items Modal"
              className="text-slate-400 hover:text-slate-600 cursor-pointer p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Search Contract Items"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by item, operation, short name, or rate..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            {onRefreshRates && (
              <button
                type="button"
                onClick={onRefreshRates}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh Rates
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Single-Column Body */}
        <div className="flex-1 max-h-[65vh] overflow-y-auto modern-scroll p-4 sm:p-5 space-y-4 text-xs">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          {allOps.length === 0 ? (
            <div className="py-8 text-center text-slate-500">
              No items/job rates defined yet. Create them in Item &amp; Job Rates.
            </div>
          ) : (
            <>
              {/* Assigned / Selected Group (Top) */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800 flex items-center justify-between">
                  <span>
                    Assigned / Selected ({selectedOps.length})
                    {canModify ? ' — Drag to reorder' : ''}
                  </span>
                </div>
                {selectedOps.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-center text-slate-500">
                    No selected items match. Check items below to assign them.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2">
                    {selectedOps.map((op) => (
                      <div
                        key={op.id}
                        draggable={canModify}
                        onDragStart={() => setDragRateId(op.id)}
                        onDragOver={(e) => {
                          if (canModify && dragRateId && dragRateId !== op.id) {
                            e.preventDefault();
                          }
                        }}
                        onDrop={() => handleDropReorder(op.id)}
                        onDragEnd={() => setDragRateId(null)}
                        className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 bg-white transition ${
                          dragRateId === op.id
                            ? 'border-indigo-500 opacity-60 ring-2 ring-indigo-300'
                            : 'border-indigo-400 text-slate-900'
                        } ${canModify ? 'cursor-grab active:cursor-grabbing' : 'opacity-75'}`}
                      >
                        {canModify && (
                          <GripVertical
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <input
                          type="checkbox"
                          disabled={!canModify}
                          checked
                          onChange={(e) => toggleRate(op.id, e.target.checked)}
                          className={`w-4 h-4 rounded border-slate-300 text-indigo-600 shrink-0 ${
                            canModify ? 'cursor-pointer' : 'cursor-not-allowed'
                          }`}
                        />
                        {renderLabel(op)}
                        {renderRateInput(op)}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Available / Unassigned Group (Bottom) */}
              {unselectedOps.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-200">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Available / Unassigned ({unselectedOps.length})
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {unselectedOps.map((op) => (
                      <div
                        key={op.id}
                        className={`flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-slate-700 hover:border-slate-300 ${
                          canModify ? '' : 'opacity-65'
                        }`}
                      >
                        <label
                          className={`flex items-center gap-2.5 min-w-0 flex-1 ${
                            canModify ? 'cursor-pointer' : 'cursor-not-allowed'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canModify}
                            checked={false}
                            onChange={(e) => toggleRate(op.id, e.target.checked)}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 shrink-0"
                          />
                          {renderLabel(op)}
                        </label>
                        {renderRateInput(op)}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          {!canModify ? (
            <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
              View only — click Edit on employee to modify
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">
              {isAddMode
                ? 'Applied to new employee form on Done.'
                : 'Clicking Done saves order & assignments to PostgreSQL.'}
            </span>
          )}
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {canModify ? 'Cancel' : 'Close'}
            </button>
            {canModify && (
              <button
                type="button"
                disabled={saving}
                onClick={handleDone}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {saving ? 'Saving…' : 'Done'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
