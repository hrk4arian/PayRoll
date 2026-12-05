const API_BASE = '/api/payroll';

async function requestJson(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const res = await fetch(url, {
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers || {}),
    },
    ...options,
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

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.field = data?.field || null;
    throw err;
  }

  return data;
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
  return cacheKey ? `${base}?v=${encodeURIComponent(cacheKey)}` : base;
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
  const base = `${API_BASE}/employees/${encodeURIComponent(Number(ldgno))}/attachments/${encodeURIComponent(Number(attachmentId))}/download`;
  return download ? `${base}?download=true` : base;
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
