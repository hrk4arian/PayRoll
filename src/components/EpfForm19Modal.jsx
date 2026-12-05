import { useEffect, useRef, useState } from 'react';
import { Landmark, X } from 'lucide-react';

export default function EpfForm19Modal({
  open,
  employeeLabel,
  initialData,
  saving,
  onSave,
  onClose,
}) {
  const [empbankcode, setEmpbankcode] = useState('');
  const [empbankname, setEmpbankname] = useState('');
  const [empbankadd, setEmpbankadd] = useState('');

  const codeRef = useRef(null);

  useEffect(() => {
    if (open) {
      setEmpbankcode(initialData?.empbankcode ?? '');
      setEmpbankname(initialData?.empbankname ?? '');
      setEmpbankadd(initialData?.empbankadd ?? '');
      setTimeout(() => {
        codeRef.current?.focus();
      }, 20);
    }
  }, [open, initialData]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !saving) {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-slate-900 text-white">
          <div className="flex items-center gap-2.5">
            <Landmark className="w-4 h-4 text-indigo-300" />
            <div>
              <h3 className="text-sm font-semibold">EPF Form No. 19 — Bank Remittance Details</h3>
              {employeeLabel ? (
                <p className="text-xs text-slate-300">{employeeLabel}</p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-md p-1 text-slate-300 hover:bg-slate-800 hover:text-white transition"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave({ empbankcode, empbankname, empbankadd });
          }}
          className="p-5 space-y-4"
        >
          <div>
            <label htmlFor="pf-bank-code" className="block text-xs font-medium text-slate-700 mb-1">
              Bank Account / IFSC Code
            </label>
            <input
              ref={codeRef}
              id="pf-bank-code"
              type="text"
              maxLength={60}
              value={empbankcode}
              onChange={(e) => setEmpbankcode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              placeholder="e.g. SBIN0001234 / 30112233445"
            />
          </div>

          <div>
            <label htmlFor="pf-bank-name" className="block text-xs font-medium text-slate-700 mb-1">
              Name of Bank
            </label>
            <input
              id="pf-bank-name"
              type="text"
              maxLength={120}
              value={empbankname}
              onChange={(e) => setEmpbankname(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              placeholder="e.g. State Bank of India"
            />
          </div>

          <div>
            <label htmlFor="pf-bank-add" className="block text-xs font-medium text-slate-700 mb-1">
              Bank Branch Address
            </label>
            <textarea
              id="pf-bank-add"
              rows={3}
              value={empbankadd}
              onChange={(e) => setEmpbankadd(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 resize-none"
              placeholder="Branch address for PF remittance"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Bank Details'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
