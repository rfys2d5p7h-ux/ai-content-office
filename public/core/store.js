export function createApi(baseUrl = '') {
  const prefix = String(baseUrl || '').replace(/\/+$/, '');

  async function request(path, options = {}) {
    const url = `${prefix}${path}`;
    const res = await fetch(url, options);
    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson ? await res.json().catch(() => ({})) : await res.text().catch(() => '');

    if (!res.ok) {
      const msg =
        (data && typeof data === 'object' && (data.error || data.message)) ||
        (typeof data === 'string' && data.trim()) ||
        `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }

  return {
    getState() {
      return request('/api/state');
    },
    getVoices() {
      return request('/api/voices');
    },
    createVideoSession(formData) {
      return request('/api/sessions/video', {
        method: 'POST',
        body: formData
      });
    },
    createSlideshowSession(formData) {
      return request('/api/sessions/slideshow', {
        method: 'POST',
        body: formData
      });
    },
    submitSessionDecision(sessionId, payload) {
      return request(`/api/sessions/${encodeURIComponent(sessionId)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    },
    publishSessionNow(sessionId) {
      return request(`/api/sessions/${encodeURIComponent(sessionId)}/publish`, {
        method: 'POST'
      });
    },
    refreshAnalytics() {
      return request('/api/analytics/refresh', {
        method: 'POST'
      });
    },
    getScrumTasks() {
      return request('/api/scrum-tasks');
    },
    createScrumTask(payload) {
      return request('/api/scrum-tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    },
    patchScrumTask(id, patch) {
      return request(`/api/scrum-tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
    },
    deleteScrumTask(id) {
      return request(`/api/scrum-tasks/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
    },
    saveScrumTasks(tasks) {
      return request('/api/scrum-tasks', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tasks })
      });
    },
    getInvoices() {
      return request('/api/invoices');
    },
    createInvoice(payload) {
      return request('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    },
    uploadInvoice(formData) {
      return request('/api/invoices/upload', {
        method: 'POST',
        body: formData
      });
    },
    parseInvoiceOcr(payload) {
      return request('/api/invoices/ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    },
    deleteInvoice(id) {
      return request(`/api/invoices/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
    },
    getInvoicesExportUrl(format = 'csv') {
      const fmt = format === 'json' ? 'json' : 'csv';
      return `${prefix}/api/invoices/export?format=${encodeURIComponent(fmt)}`;
    },
    updateSettings(patch) {
      return request('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
    }
  };
}
