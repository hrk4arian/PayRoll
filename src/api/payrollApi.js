const API_BASE = '/api/payroll';
const AUTH_TOKEN_KEY = 'payroll_auth_token';

export function getAuthToken() {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token) {
  try {
    if (token) window.localStorage.setItem(AUTH_TOKEN_KEY, token);
    else window.localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken() {
  setAuthToken('');
}

async function requestJson(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const token = getAuthToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (res.status === 401 && !url.includes('/auth/login')) {
    clearAuthToken();
    window.dispatchEvent(new CustomEvent('payroll-unauthorized'));
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.field = data?.field || null;
    throw err;
  }

  return data;
}

export async function loginUser({ username, password }) {
  const res = await requestJson(`${API_BASE}/auth/login`, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  if (res?.token) setAuthToken(res.token);
  return res;
}

export function fetchCurrentUser() {
  return requestJson(`${API_BASE}/auth/me`);
}

export async function changeCredentials({ current_password, new_username, new_password }) {
  const res = await requestJson(`${API_BASE}/auth/change-credentials`, {
    method: 'POST',
    body: JSON.stringify({ current_password, new_username, new_password }),
  });
  if (res?.token) setAuthToken(res.token);
  return res;
}

export function fetchUsers() {
  return requestJson(`${API_BASE}/users`);
}

export function createUser(payload) {
  return requestJson(`${API_BASE}/users`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateUser(userId, payload) {
  return requestJson(`${API_BASE}/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteUser(userId) {
  return requestJson(`${API_BASE}/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function fetchEmployeeMeta() {
  return requestJson(`${API_BASE}/employees/meta`);
}

export function fetchEmployees(query = '') {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  const qs = params.toString();
  return requestJson(`${API_BASE}/employees${qs ? `?${qs}` : ''}`);
}

export function fetchNextEmployeeCode() {
  return requestJson(`${API_BASE}/employees/next-code`);
}

export function fetchEmployeeDetail(ldgno) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}`);
}

export function createEmployee(payload) {
  return requestJson(`${API_BASE}/employees`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateEmployee(ldgno, payload) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteEmployee(ldgno) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}`, {
    method: 'DELETE',
  });
}

export function fetchPfBank(ldgno) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}/pf-bank`);
}

export function updatePfBank(ldgno, payload) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}/pf-bank`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function uploadEmployeePhoto(ldgno, file) {
  const formData = new FormData();
  formData.append('file', file);
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}/photo`, {
    method: 'POST',
    body: formData,
  });
}

export function deleteEmployeePhoto(ldgno) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}/photo`, {
    method: 'DELETE',
  });
}

export function getEmployeePhotoUrl(ldgno, cacheKey) {
  const base = `${API_BASE}/employees/${encodeURIComponent(ldgno)}/photo`;
  const params = new URLSearchParams();
  if (cacheKey) params.set('v', String(cacheKey));
  const token = getAuthToken();
  if (token) params.set('token', token);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function fetchEmployeeAttachments(ldgno) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}/attachments`);
}

export function uploadEmployeeAttachment(ldgno, { file, doc_date, description, doc_type }) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('doc_date', doc_date);
  formData.append('description', description);
  if (doc_type) formData.append('doc_type', doc_type);
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(ldgno)}/attachments`, {
    method: 'POST',
    body: formData,
  });
}

export function deleteEmployeeAttachment(ldgno, attachmentId) {
  return requestJson(
    `${API_BASE}/employees/${encodeURIComponent(ldgno)}/attachments/${encodeURIComponent(attachmentId)}`,
    { method: 'DELETE' }
  );
}

export function isValidEmployeeId(value) {
  if (value === null || value === undefined || value === '') return false;
  const num = Number(value);
  return Number.isInteger(num) && num > 0;
}

export function getEmployeeAttachmentUrl(ldgno, attachmentId, download = false) {
  if (!isValidEmployeeId(ldgno) || !isValidEmployeeId(attachmentId)) {
    return null;
  }
  const token = getAuthToken();
  const params = new URLSearchParams();
  if (download) params.set('download', 'true');
  if (token) params.set('token', token);
  const qs = params.toString();
  const base = `${API_BASE}/employees/${encodeURIComponent(Number(ldgno))}/attachments/${encodeURIComponent(Number(attachmentId))}/download`;
  return qs ? `${base}?${qs}` : base;
}

export function checkExistingSalaryImport({ month_year, company_id = null }) {
  const qs = new URLSearchParams({ month_year: month_year || '' });
  if (company_id) qs.set('company_id', String(company_id));
  return requestJson(`${API_BASE}/salary-import/check-existing?${qs.toString()}`);
}

export function parseSalaryPdf(file) {
  const formData = new FormData();
  formData.append('file', file);
  return requestJson(`${API_BASE}/salary/parse-pdf`, {
    method: 'POST',
    body: formData,
  });
}

export function importSalaryPdf(payload) {
  return requestJson(`${API_BASE}/salary/import-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function mapPdfEmployee(payload) {
  return requestJson(`${API_BASE}/salary/map-employee`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function quickAddPdfEmployee(payload) {
  return requestJson(`${API_BASE}/salary/quick-add-employee`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function bulkQuickAddPdfEmployees(items) {
  return requestJson(`${API_BASE}/salary/bulk-quick-add-employees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
}

export function fetchCompanies() {
  return requestJson(`${API_BASE}/companies`);
}

export function createCompany(payload) {
  return requestJson(`${API_BASE}/companies`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateCompany(companyId, payload) {
  return requestJson(`${API_BASE}/companies/${encodeURIComponent(companyId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function activateCompany(companyId) {
  return requestJson(`${API_BASE}/companies/${encodeURIComponent(companyId)}/activate`, {
    method: 'POST',
  });
}

export function fetchSalarySlips({ month_year = '', uniqid = '', ldgno = null, company_id = null } = {}) {
  const params = new URLSearchParams();
  if (month_year) params.set('month_year', month_year);
  if (uniqid) params.set('uniqid', uniqid);
  if (ldgno !== null && ldgno !== undefined && ldgno !== '') params.set('ldgno', String(ldgno));
  if (company_id !== null && company_id !== undefined && company_id !== '') {
    params.set('company_id', String(company_id));
  }
  const qs = params.toString();
  return requestJson(`${API_BASE}/salary-slips${qs ? `?${qs}` : ''}`);
}

export function fetchStatutoryReport({ month_year = '', company_id = null } = {}) {
  const params = new URLSearchParams();
  if (month_year) params.set('month_year', month_year);
  if (company_id !== null && company_id !== undefined && company_id !== '') {
    params.set('company_id', String(company_id));
  }
  const qs = params.toString();
  return requestJson(`${API_BASE}/reports/statutory${qs ? `?${qs}` : ''}`);
}

export function previewSalarySheet({
  file,
  month_year = 'Oct - 2026',
  payment_date = '',
  working_days = '27.00',
  company_id = null,
}) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('month_year', month_year);
  if (payment_date) formData.append('payment_date', payment_date);
  formData.append('working_days', String(working_days || '27.00'));
  if (company_id !== null && company_id !== undefined && company_id !== '') {
    formData.append('company_id', String(company_id));
  }
  return requestJson(`${API_BASE}/salary-sheet/preview`, {
    method: 'POST',
    body: formData,
  });
}

export function commitSalarySheet(payload) {
  return requestJson(`${API_BASE}/salary-sheet/commit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchItems(q = '') {
  const params = new URLSearchParams();
  if (q && q.trim()) params.set('q', q.trim());
  const qs = params.toString();
  return requestJson(`${API_BASE}/items${qs ? `?${qs}` : ''}`);
}

export function fetchJobRates({ item_id = null, q = '' } = {}) {
  const params = new URLSearchParams();
  if (item_id !== null && item_id !== undefined && item_id !== '') params.set('item_id', String(item_id));
  if (q && q.trim()) params.set('q', q.trim());
  const qs = params.toString();
  return requestJson(`${API_BASE}/job-rates${qs ? `?${qs}` : ''}`);
}

export function createItem(payload) {
  return requestJson(`${API_BASE}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateItem(itemId, payload) {
  return requestJson(`${API_BASE}/items/${encodeURIComponent(itemId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteItem(itemId) {
  return requestJson(`${API_BASE}/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
  });
}

export function createJobRate(payload) {
  return requestJson(`${API_BASE}/job-rates`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function updateJobRate(jobRateId, payload) {
  return requestJson(`${API_BASE}/job-rates/${encodeURIComponent(jobRateId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function deleteJobRate(jobRateId) {
  return requestJson(`${API_BASE}/job-rates/${encodeURIComponent(jobRateId)}`, {
    method: 'DELETE',
  });
}

export function assignEmployeeJobRates(uniqid, payload) {
  return requestJson(`${API_BASE}/employees/${encodeURIComponent(uniqid)}/job-rates`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchSavedAttendanceMonths(companyId = null) {
  const params = new URLSearchParams();
  if (companyId !== null && companyId !== undefined && companyId !== '') {
    params.set('company_id', String(companyId));
  }
  const qs = params.toString();
  return requestJson(`${API_BASE}/attendance/saved-months${qs ? `?${qs}` : ''}`);
}

export function initAttendanceMonth(payload) {
  return requestJson(`${API_BASE}/attendance/init-month`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchAttendanceMatrix({
  month_year = 'Oct-2026',
  company_id = null,
  overtime_or_contract = false,
  q = '',
} = {}) {
  const params = new URLSearchParams();
  if (month_year) params.set('month_year', month_year);
  if (company_id !== null && company_id !== undefined && company_id !== '') {
    params.set('company_id', String(company_id));
  }
  if (overtime_or_contract) {
    params.set('overtime_or_contract', 'true');
  }
  if (q && q.trim()) {
    params.set('q', q.trim());
  }
  return requestJson(`${API_BASE}/attendance/matrix?${params.toString()}`);
}

export function saveAttendanceMatrix(payload) {
  return requestJson(`${API_BASE}/attendance/matrix`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchDailyAttendanceEntry({ uniqid, att_date }) {
  const params = new URLSearchParams({ uniqid, att_date });
  return requestJson(`${API_BASE}/attendance/entry?${params.toString()}`);
}

export function saveDailyAttendanceEntry(payload) {
  return requestJson(`${API_BASE}/attendance/entry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchPieceWorkMonthlyGrid({ uniqid, month_year }) {
  const params = new URLSearchParams({ uniqid, month_year });
  return requestJson(`${API_BASE}/piece-work/monthly-grid?${params.toString()}`);
}

export function savePieceWorkMonthlyGrid(payload) {
  return requestJson(`${API_BASE}/piece-work/monthly-grid`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function pushAttendanceToSalaryPreview(payload) {
  return requestJson(`${API_BASE}/attendance/push-to-salary-preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchDailyAttendanceDayDetail({ att_date, company_id = null }) {
  const params = new URLSearchParams({ att_date });
  if (company_id !== null && company_id !== undefined && company_id !== '') {
    params.set('company_id', String(company_id));
  }
  return requestJson(`${API_BASE}/attendance/day-detail?${params.toString()}`);
}

export function saveDailyAttendanceDayDetail(payload) {
  return requestJson(`${API_BASE}/attendance/day-detail`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
