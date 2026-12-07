import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Shield, Trash2, UserCog, X } from 'lucide-react';
import { createUser, deleteUser, fetchUsers, updateUser } from '../api/payrollApi';

const MODULE_OPTIONS = [
  { key: 'employee_details', label: 'Employee Details' },
  { key: 'salary_details', label: 'Salary Details' },
  { key: 'daily_attendance', label: 'Daily Attendance' },
  { key: 'item_job_rates', label: 'Item & Job Rates' },
  { key: 'monthly_slips', label: 'Monthly Slips (Form V)' },
  { key: 'statutory_reports', label: 'Statutory Reports (PF/ESIC/PT)' },
  { key: 'wage_register', label: 'Form-1 / Form-13 Register' },
  { key: 'company_profile', label: 'Company Profile Settings' },
];

function emptyDraft() {
  return {
    id: null,
    username: '',
    full_name: '',
    password: '',
    is_admin: false,
    is_active: true,
    can_view: true,
    can_modify: false,
    can_delete: false,
    can_view_salary: false,
    can_view_rates: false,
    allowed_modules: ['employee_details'],
  };
}

export default function UserManagementModal({ open, currentUser, onClose }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(() => emptyDraft());
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await fetchUsers();
      setUsers(list || []);
    } catch (err) {
      setError(err.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      load();
      setDraft(emptyDraft());
      setError('');
      setSuccess('');
    }
  }, [open, load]);

  if (!open) return null;

  const toggleModule = (modKey) => {
    setDraft((prev) => {
      const cur = prev.allowed_modules || [];
      return {
        ...prev,
        allowed_modules: cur.includes(modKey)
          ? cur.filter((m) => m !== modKey)
          : [...cur, modKey],
      };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!draft.username.trim() || saving) return;
    if (!draft.id && !draft.password.trim()) {
      setError('Password is required when creating a new user.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = {
        username: draft.username.trim(),
        full_name: draft.full_name.trim(),
        password: draft.password || undefined,
        is_admin: Boolean(draft.is_admin),
        is_active: Boolean(draft.is_active),
        can_view: Boolean(draft.can_view),
        can_modify: Boolean(draft.can_modify),
        can_delete: Boolean(draft.can_delete),
        can_view_salary: Boolean(draft.can_view_salary),
        can_view_rates: Boolean(draft.can_view_rates),
        allowed_modules: draft.allowed_modules,
      };
      if (draft.id) {
        await updateUser(draft.id, payload);
        setSuccess(`Updated user "${payload.username}".`);
      } else {
        await createUser({ ...payload, password: draft.password });
        setSuccess(`Created user "${payload.username}".`);
      }
      setDraft(emptyDraft());
      await load();
    } catch (err) {
      setError(err.message || 'Failed to save user.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (u) => {
    setError('');
    setSuccess('');
    try {
      await deleteUser(u.id);
      setSuccess(`Deleted user "${u.username}".`);
      if (draft.id === u.id) setDraft(emptyDraft());
      await load();
    } catch (err) {
      setError(err.message || 'Failed to delete user.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="User Management & Rights"
    >
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserCog className="w-5 h-5 text-indigo-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Admin User Management &amp; Rights</h3>
              <p className="text-[11px] text-slate-500">
                Manage user logins, dashboard modules, View/Modify/Delete rights, and Salary/Rate visibility
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          {/* Left: User Form */}
          <form onSubmit={handleSave} className="lg:col-span-5 space-y-3.5 rounded-xl border border-slate-200 p-4 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-slate-800">
                {draft.id ? `Edit User: ${draft.username}` : 'Add New User'}
              </h4>
              {draft.id && (
                <button
                  type="button"
                  onClick={() => setDraft(emptyDraft())}
                  className="text-[11px] font-semibold text-indigo-700 hover:underline cursor-pointer"
                >
                  + New User
                </button>
              )}
            </div>

            {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">{error}</div>}
            {success && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">{success}</div>}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Username *</label>
                <input
                  type="text"
                  aria-label="User Form Username"
                  required
                  value={draft.username}
                  onChange={(e) => setDraft((p) => ({ ...p, username: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  aria-label="User Form Full Name"
                  value={draft.full_name}
                  onChange={(e) => setDraft((p) => ({ ...p, full_name: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Password {draft.id ? '(leave blank to keep unchanged)' : '*'}
              </label>
              <input
                type="password"
                aria-label="User Form Password"
                value={draft.password}
                onChange={(e) => setDraft((p) => ({ ...p, password: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.is_active}
                  onChange={(e) => setDraft((p) => ({ ...p, is_active: e.target.checked }))}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                />
                Active
              </label>
              <label className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.is_admin}
                  onChange={(e) => setDraft((p) => ({ ...p, is_admin: e.target.checked }))}
                  className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                />
                Administrator
              </label>
            </div>

            <div className="border-t border-slate-200 pt-2.5 space-y-2">
              <div className="font-semibold text-slate-700">Action Rights</div>
              <div className="flex flex-wrap gap-4">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Can View"
                    checked={draft.is_admin || draft.can_view}
                    disabled={draft.is_admin}
                    onChange={(e) => setDraft((p) => ({ ...p, can_view: e.target.checked }))}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  View
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Can Modify"
                    checked={draft.is_admin || draft.can_modify}
                    disabled={draft.is_admin}
                    onChange={(e) => setDraft((p) => ({ ...p, can_modify: e.target.checked }))}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Modify
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Can Delete"
                    checked={draft.is_admin || draft.can_delete}
                    disabled={draft.is_admin}
                    onChange={(e) => setDraft((p) => ({ ...p, can_delete: e.target.checked }))}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Delete
                </label>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-2.5 space-y-2">
              <div className="font-semibold text-slate-700">Sensitive Field Visibility</div>
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Can View Salary"
                    checked={draft.is_admin || draft.can_view_salary}
                    disabled={draft.is_admin}
                    onChange={(e) => setDraft((p) => ({ ...p, can_view_salary: e.target.checked }))}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Can View Salary (Basic / Gross / Net Pay)
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    aria-label="Can View Rates"
                    checked={draft.is_admin || draft.can_view_rates}
                    disabled={draft.is_admin}
                    onChange={(e) => setDraft((p) => ({ ...p, can_view_rates: e.target.checked }))}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Can View Rates (Daily / OT / Piece Rates)
                </label>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-2.5 space-y-2">
              <div className="font-semibold text-slate-700">Allowed Dashboard Modules</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {MODULE_OPTIONS.map((m) => (
                  <label key={m.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.is_admin || (draft.allowed_modules || []).includes(m.key)}
                      disabled={draft.is_admin}
                      onChange={() => toggleModule(m.key)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    <span className="truncate">{m.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {draft.id ? 'Update User' : 'Create User'}
            </button>
          </form>

          {/* Right: Users Table */}
          <div className="lg:col-span-7 overflow-x-auto rounded-xl border border-slate-200">
            {loading ? (
              <div className="p-8 text-center text-slate-500">Loading users…</div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                  <tr>
                    <th className="px-3 py-2 font-semibold">User</th>
                    <th className="px-3 py-2 font-semibold">Rights</th>
                    <th className="px-3 py-2 font-semibold">Sensitive</th>
                    <th className="px-3 py-2 font-semibold">Modules</th>
                    <th className="px-3 py-2 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          {u.username}
                          {u.is_admin && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                              <Shield className="w-2.5 h-2.5" />
                              Admin
                            </span>
                          )}
                          {!u.is_active && (
                            <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                              Disabled
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">{u.full_name || '—'}</div>
                      </td>
                      <td className="px-3 py-2.5 text-[11px]">
                        {[
                          u.can_view ? 'View' : null,
                          u.can_modify ? 'Modify' : null,
                          u.can_delete ? 'Delete' : null,
                        ]
                          .filter(Boolean)
                          .join(', ') || 'None'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px]">
                        {[
                          u.can_view_salary ? 'Salary' : null,
                          u.can_view_rates ? 'Rates' : null,
                        ]
                          .filter(Boolean)
                          .join(', ') || 'Masked'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-slate-600">
                        {u.is_admin ? 'All (8)' : `${(u.allowed_modules || []).length} module(s)`}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setDraft({
                                id: u.id,
                                username: u.username,
                                full_name: u.full_name || '',
                                password: '',
                                is_admin: u.is_admin,
                                is_active: u.is_active,
                                can_view: u.can_view,
                                can_modify: u.can_modify,
                                can_delete: u.can_delete,
                                can_view_salary: u.can_view_salary,
                                can_view_rates: u.can_view_rates,
                                allowed_modules: u.allowed_modules || ['employee_details'],
                              })
                            }
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Edit
                          </button>
                          {u.id !== currentUser?.id && (
                            <button
                              type="button"
                              onClick={() => handleDelete(u)}
                              className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
