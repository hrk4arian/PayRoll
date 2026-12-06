import { useEffect, useState } from 'react';
import { Building2, CheckCircle2, Loader2, Plus, X } from 'lucide-react';
import { activateCompany, createCompany, updateCompany } from '../api/payrollApi';

const EMPTY_DRAFT = {
  company_name: '',
  address: '',
  category: '',
  pf_no: '',
  esi_no: '',
  pan_no: '',
  lin_no: '',
  is_active: true,
};

export default function CompanyProfileModal({
  open,
  companies = [],
  activeCompany = null,
  onChanged,
  onClose,
}) {
  const [selectedId, setSelectedId] = useState(null); // null => New Company
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    const target = activeCompany || companies[0] || null;
    if (target) {
      setSelectedId(target.id);
      setDraft({
        company_name: target.company_name || '',
        address: target.address || '',
        category: target.category || '',
        pf_no: target.pf_no || '',
        esi_no: target.esi_no || '',
        pan_no: target.pan_no || '',
        lin_no: target.lin_no || '',
        is_active: Boolean(target.is_active),
      });
    } else {
      setSelectedId(null);
      setDraft(EMPTY_DRAFT);
    }
  }, [open, activeCompany, companies]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const handleSelectCompany = (comp) => {
    setError('');
    setSelectedId(comp.id);
    setDraft({
      company_name: comp.company_name || '',
      address: comp.address || '',
      category: comp.category || '',
      pf_no: comp.pf_no || '',
      esi_no: comp.esi_no || '',
      pan_no: comp.pan_no || '',
      lin_no: comp.lin_no || '',
      is_active: Boolean(comp.is_active),
    });
  };

  const handleNewCompany = () => {
    setError('');
    setSelectedId(null);
    setDraft({ ...EMPTY_DRAFT, is_active: true });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!draft.company_name.trim()) {
      setError('Company Name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        company_name: draft.company_name.trim(),
        address: draft.address.trim(),
        category: draft.category.trim(),
        pf_no: draft.pf_no.trim(),
        esi_no: draft.esi_no.trim(),
        pan_no: draft.pan_no.trim().toUpperCase(),
        lin_no: draft.lin_no.trim(),
        is_active: Boolean(draft.is_active),
      };
      if (selectedId === null) {
        await createCompany(payload);
      } else {
        await updateCompany(selectedId, payload);
      }
      if (onChanged) await onChanged();
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save company profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (companyId) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await activateCompany(companyId);
      if (onChanged) await onChanged();
    } catch (err) {
      setError(err.message || 'Failed to activate company.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Company Profile Manager"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5">
            <Building2 className="w-5 h-5 text-indigo-300" />
            <div>
              <h3 className="text-sm font-semibold">Company Profile &amp; Active Employer</h3>
              <p className="text-xs text-slate-300">
                Active company details appear automatically on Salary Slips &amp; Reports
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="Close company profile modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] flex-1 overflow-auto">
          {/* Left: Company List */}
          <div className="border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Saved Companies
              </span>
              <button
                type="button"
                onClick={handleNewCompany}
                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                New
              </button>
            </div>

            <div className="space-y-1.5">
              {companies.map((c) => {
                const isSelected = selectedId === c.id;
                return (
                  <div
                    key={c.id}
                    onClick={() => handleSelectCompany(c)}
                    className={`rounded-lg border p-2.5 text-xs cursor-pointer transition ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/70'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="font-semibold text-slate-900 truncate">{c.company_name}</div>
                    <div className="mt-1 flex items-center justify-between gap-1">
                      {c.is_active ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleActivate(c.id);
                          }}
                          className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          Set Active
                        </button>
                      )}
                      {c.pf_no ? (
                        <span className="text-[10px] text-slate-500 truncate">{c.pf_no}</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Create / Edit Form */}
          <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-800">
                {selectedId === null ? 'Create New Company Profile' : 'Edit Company Profile'}
              </h4>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                {error}
              </div>
            )}

            <div>
              <label className="block font-medium text-slate-700 mb-1">Company Name *</label>
              <input
                type="text"
                required
                value={draft.company_name}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, company_name: e.target.value }))
                }
                placeholder="e.g. J-CAM ENGG. CORPORATION"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">Address</label>
              <textarea
                rows={2}
                value={draft.address}
                onChange={(e) => setDraft((prev) => ({ ...prev, address: e.target.value }))}
                placeholder="Factory / Registered Office Address"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Category</label>
                <input
                  type="text"
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, category: e.target.value }))
                  }
                  placeholder="e.g. GENERAL"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">PF No.</label>
                <input
                  type="text"
                  value={draft.pf_no}
                  onChange={(e) => setDraft((prev) => ({ ...prev, pf_no: e.target.value }))}
                  placeholder="e.g. GJ/19746"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">ESI No.</label>
                <input
                  type="text"
                  value={draft.esi_no}
                  onChange={(e) => setDraft((prev) => ({ ...prev, esi_no: e.target.value }))}
                  placeholder="e.g. 37000024410000699"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">PAN No.</label>
                <input
                  type="text"
                  value={draft.pan_no}
                  onChange={(e) => setDraft((prev) => ({ ...prev, pan_no: e.target.value }))}
                  placeholder="e.g. AABCJ1234K"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 uppercase focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">LIN No.</label>
                <input
                  type="text"
                  value={draft.lin_no}
                  onChange={(e) => setDraft((prev) => ({ ...prev, lin_no: e.target.value }))}
                  placeholder="Labour Identification Number"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={draft.is_active}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, is_active: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Set as Active Company for Reports &amp; Salary Slips
            </label>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                {selectedId === null ? 'Create Company' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
