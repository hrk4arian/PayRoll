import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Save, Trash2, Wrench, X } from 'lucide-react';
import {
  createItem,
  createJobRate,
  deleteItem,
  deleteJobRate,
  fetchItems,
  updateItem,
  updateJobRate,
} from '../api/payrollApi';
import { toTitleCaseLabel } from '../utils/textFormat';
import {
  KEYBOARD_HIGHLIGHT_ROW_CLASS,
  useKeyboardListNavigation,
} from '../hooks/useKeyboardListNavigation';

export default function ItemJobRateView({ currentUser = null }) {
  const canModify = currentUser ? Boolean(currentUser.is_admin || currentUser.can_modify) : true;
  const canDelete = currentUser ? Boolean(currentUser.is_admin || currentUser.can_delete) : true;
  const canViewRates = currentUser ? Boolean(currentUser.is_admin || currentUser.can_view_rates) : true;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selectedItemId, setSelectedItemId] = useState(null);

  // Item create/edit state
  const [itemForm, setItemForm] = useState({ id: null, item_name: '', description: '' });
  const [savingItem, setSavingItem] = useState(false);

  // Job rate create/edit state
  const [rateForm, setRateForm] = useState({
    id: null,
    operation_name: '',
    short_name: '',
    rate_per_piece: '0.00',
  });
  const [savingRate, setSavingRate] = useState(false);

  const loadItems = useCallback(async (keepId = null) => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchItems();
      setItems(list);
      const targetId = keepId ?? selectedItemId;
      if (targetId && list.some((i) => i.id === targetId)) {
        setSelectedItemId(targetId);
      } else if (list.length > 0) {
        setSelectedItemId(list[0].id);
      } else {
        setSelectedItemId(null);
      }
    } catch (err) {
      setError(err.message || 'Failed to load items.');
    } finally {
      setLoading(false);
    }
  }, [selectedItemId]);

  useEffect(() => {
    loadItems();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedItem = items.find((i) => i.id === selectedItemId) || null;

  const itemListNav = useKeyboardListNavigation({
    itemsCount: items.length,
    onIndexChange: (idx) => {
      const it = items[idx];
      if (it) setSelectedItemId(it.id);
    },
  });

  const opListNav = useKeyboardListNavigation({
    itemsCount: (selectedItem?.operations || []).length,
  });

  const handleSaveItem = async (e) => {
    e.preventDefault();
    if (!itemForm.item_name.trim() || savingItem) return;
    setSavingItem(true);
    setError('');
    setSuccess('');
    try {
      let saved;
      const formattedItemName = toTitleCaseLabel(itemForm.item_name);
      if (itemForm.id) {
        saved = await updateItem(itemForm.id, {
          item_name: formattedItemName,
          description: itemForm.description.trim(),
          is_active: true,
        });
        setSuccess(`Updated item "${saved.item_name}".`);
      } else {
        saved = await createItem({
          item_name: formattedItemName,
          description: itemForm.description.trim(),
          is_active: true,
        });
        setSuccess(`Added item "${saved.item_name}".`);
      }
      setItemForm({ id: null, item_name: '', description: '' });
      await loadItems(saved.id);
    } catch (err) {
      setError(err.message || 'Failed to save item.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (item) => {
    setError('');
    setSuccess('');
    try {
      await deleteItem(item.id);
      setSuccess(`Deleted item "${item.item_name}".`);
      await loadItems();
    } catch (err) {
      setError(err.message || 'Failed to delete item.');
    }
  };

  const handleSaveRate = async (e) => {
    e.preventDefault();
    if (!selectedItem || !rateForm.operation_name.trim() || savingRate) return;
    setSavingRate(true);
    setError('');
    setSuccess('');
    try {
      const formattedOpName = toTitleCaseLabel(rateForm.operation_name);
      if (rateForm.id) {
        await updateJobRate(rateForm.id, {
          item_id: selectedItem.id,
          operation_name: formattedOpName,
          short_name: (rateForm.short_name || '').trim(),
          rate_per_piece: Number(rateForm.rate_per_piece) || 0,
          is_active: true,
        });
        setSuccess(`Updated operation "${formattedOpName}".`);
      } else {
        const created = await createJobRate({
          item_id: selectedItem.id,
          operation_name: formattedOpName,
          short_name: (rateForm.short_name || '').trim(),
          rate_per_piece: Number(rateForm.rate_per_piece) || 0,
          is_active: true,
        });
        setSuccess(`Added operation "${created.operation_name}".`);
      }
      setRateForm({ id: null, operation_name: '', short_name: '', rate_per_piece: '0.00' });
      await loadItems(selectedItem.id);
    } catch (err) {
      setError(err.message || 'Failed to save job rate.');
    } finally {
      setSavingRate(false);
    }
  };

  const handleDeleteRate = async (op) => {
    if (!selectedItem) return;
    setError('');
    setSuccess('');
    try {
      await deleteJobRate(op.id);
      setSuccess(`Removed operation "${op.operation_name}".`);
      await loadItems(selectedItem.id);
    } catch (err) {
      setError(err.message || 'Failed to delete operation.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Wrench className="w-5 h-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-bold text-slate-900">Item &amp; Job Rate Master</h2>
            <p className="text-xs text-slate-500">
              Define manufactured items (e.g., Camshaft) and per-piece operation rates (e.g., 4cyl Grinding, 3cyl Grinding)
            </p>
          </div>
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

      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-5 items-start">
        {/* Left: Item Master */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <form onSubmit={handleSaveItem} className="p-4 border-b border-slate-200 bg-slate-50 space-y-2.5 text-xs">
            <div className="font-semibold text-slate-800">
              {itemForm.id ? 'Edit Item' : 'Add New Item'}
            </div>
            <input
              type="text"
              required
              value={itemForm.item_name}
              onChange={(e) => setItemForm((p) => ({ ...p, item_name: e.target.value }))}
              placeholder="Item Name (e.g., Camshaft)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="text"
              value={itemForm.description}
              onChange={(e) => setItemForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Description (optional)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingItem}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
              >
                {savingItem ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                {itemForm.id ? 'Update Item' : 'Add Item'}
              </button>
              {itemForm.id && (
                <button
                  type="button"
                  onClick={() => setItemForm({ id: null, item_name: '', description: '' })}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div
            tabIndex={0}
            onKeyDown={itemListNav.handleContainerKeyDown}
            className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto modern-scroll focus:outline-none"
          >
            {loading && items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">Loading items…</div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No items defined yet. Add an item above.
              </div>
            ) : (
              items.map((item, idx) => {
                const isSel = item.id === selectedItemId;
                const isKeyActive = itemListNav.activeIndex === idx;
                return (
                  <div
                    key={item.id}
                    ref={itemListNav.registerRowRef(idx)}
                    onClick={() => {
                      itemListNav.setActiveIndex(idx);
                      setSelectedItemId(item.id);
                    }}
                    className={`px-4 py-3 flex items-center justify-between gap-2 cursor-pointer transition ${
                      isSel
                        ? 'bg-indigo-50 border-l-4 border-l-indigo-600'
                        : isKeyActive
                          ? KEYBOARD_HIGHLIGHT_ROW_CLASS
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {item.item_name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {item.operations?.length || 0} operation(s)
                        {item.description ? ` • ${item.description}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setItemForm({
                            id: item.id,
                            item_name: item.item_name,
                            description: item.description || '',
                          });
                        }}
                        className="p-1.5 rounded text-slate-500 hover:bg-slate-200 cursor-pointer"
                        title="Edit item"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteItem(item);
                        }}
                        className="p-1.5 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Operations & Piece Rates for Selected Item */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {!selectedItem ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Select or add an Item on the left to manage its Operations &amp; Piece Rates.
            </div>
          ) : (
            <>
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Operations &amp; Piece Rates — {selectedItem.item_name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Used in Daily Attendance Single / Item View to auto-fill Rate / Pc
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveRate} className="p-4 border-b border-slate-200 flex flex-wrap items-end gap-3 text-xs">
                <div className="flex-1 min-w-[200px]">
                  <label className="block font-medium text-slate-700 mb-1">
                    Operation Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={rateForm.operation_name}
                    onChange={(e) =>
                      setRateForm((p) => ({ ...p, operation_name: e.target.value }))
                    }
                    placeholder="e.g., 4cyl Grinding"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="w-36">
                  <label className="block font-medium text-slate-700 mb-1">
                    Short Name
                  </label>
                  <input
                    type="text"
                    aria-label="Short Name"
                    value={rateForm.short_name}
                    onChange={(e) =>
                      setRateForm((p) => ({ ...p, short_name: e.target.value }))
                    }
                    placeholder="e.g., 3cylgr"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="w-36">
                  <label className="block font-medium text-slate-700 mb-1">
                    Rate / Piece (Rs.) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={rateForm.rate_per_piece}
                    onChange={(e) =>
                      setRateForm((p) => ({ ...p, rate_per_piece: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-right tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingRate}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                >
                  {savingRate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  {rateForm.id ? 'Update Rate' : 'Add Operation'}
                </button>
                {rateForm.id && (
                  <button
                    type="button"
                    onClick={() =>
                      setRateForm({ id: null, operation_name: '', short_name: '', rate_per_piece: '0.00' })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </form>

              <div
                tabIndex={0}
                onKeyDown={opListNav.handleContainerKeyDown}
                className="overflow-x-auto max-h-[460px] overflow-y-auto modern-scroll focus:outline-none"
              >
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Operation Name</th>
                    <th className="px-4 py-2.5 font-semibold">Short Name</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Rate / Piece (Rs.)</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(selectedItem.operations || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                        No operations added for {selectedItem.item_name} yet.
                      </td>
                    </tr>
                  ) : (
                    selectedItem.operations.map((op, opIdx) => (
                      <tr
                        key={op.id}
                        ref={opListNav.registerRowRef(opIdx)}
                        onClick={() => opListNav.focusIndex(opIdx, false)}
                        className={`cursor-pointer transition-colors ${
                          opListNav.activeIndex === opIdx ? KEYBOARD_HIGHLIGHT_ROW_CLASS : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {op.operation_name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-indigo-700">
                          {op.short_name || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                          {canViewRates ? Number(op.rate_per_piece).toFixed(2) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canModify && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRateForm({
                                    id: op.id,
                                    operation_name: op.operation_name,
                                    short_name: op.short_name || '',
                                    rate_per_piece: Number(op.rate_per_piece).toFixed(2),
                                  })
                                }
                                className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                              >
                                Edit
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteRate(op)}
                                className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
