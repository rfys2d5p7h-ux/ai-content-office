import { createStore, escapeHtml } from './core/ui-core.js';
import { renderTasksView } from './departments/tasks-view.js';
import { renderSettingsView } from './settings/settings-view.js';
import { renderDashboardView, renderSessionsView } from './views/dashboard-sessions.js';
import { renderDepartmentsView } from './views/departments-studio.js';
import { openPhonePreview } from './views/phone-preview.js';

const viewRoot = document.getElementById('view-root');
const wsBadge = document.querySelector('[data-ws-status]');
const notifBadge = document.querySelector('[data-notif-count]');
let voicesCache = {
  pl_female: { label: 'Polski (kobieta, naturalny)' },
  pl_male: { label: 'Polski (mężczyzna, reklama)' },
  pl_fast: { label: 'Polski (dynamiczny)' },
  pl_piper: { label: 'Polski (Piper HD — lokalnie)' },
  en_clear: { label: 'English (neutral)' }
};
let statusBanner = '';

const api = {
  async getState() {
    const r = await fetch('/api/state');
    if (!r.ok) throw new Error('Błąd pobierania stanu');
    return r.json();
  },
  async getVoices() {
    const r = await fetch('/api/voices');
    if (r.ok) voicesCache = await r.json();
    return voicesCache;
  },
  async createVideoSession(fd) {
    const r = await fetch('/api/sessions/video', { method: 'POST', body: fd });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Błąd wideo');
    return data;
  },
  async createSlideshowSession(fd) {
    const r = await fetch('/api/sessions/slideshow', { method: 'POST', body: fd });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Błąd pokazu slajdów');
    return data;
  },
  async submitSessionDecision(id, payload) {
    const r = await fetch(`/api/sessions/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) throw new Error('Błąd zapisu decyzji');
    return r.json();
  },
  async refreshAnalytics() {
    const r = await fetch('/api/analytics/refresh', { method: 'POST' });
    if (r.ok) return r.json();
    return null;
  },
  async connectIntegration(provider, payload) {
    const r = await fetch(`/api/integrations/${encodeURIComponent(provider)}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) throw new Error('Błąd połączenia');
    return r.json();
  },
  async disconnectIntegration(provider) {
    const r = await fetch(`/api/integrations/${encodeURIComponent(provider)}/disconnect`, { method: 'POST' });
    if (!r.ok) throw new Error('Błąd rozłączenia');
    return r.json();
  },
  async previewTts(payload) {
    const r = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!r.ok) return null;
    const d = await r.json();
    return d?.url || null;
  }
};

function notify(msg) {
  statusBanner = msg || '';
  render(store.getState());
}

const settingsActions = {
  get voices() { return voicesCache; },
  onPreviewTts: (payload) => api.previewTts(payload),
  onConnectIntegration: async (provider, payload) => {
    await api.connectIntegration(provider, payload);
    store.setDb(await api.getState());
    notify('Zapisano integrację.');
  },
  onDisconnectIntegration: async (provider) => {
    await api.disconnectIntegration(provider);
    store.setDb(await api.getState());
    notify('Rozłączono integrację.');
  }
};

async function openDept(deptId) {
  store.setDepartment(deptId);
  store.setTab('departments');
  if (deptId === 'analytics') {
    const res = await api.refreshAnalytics();
    if (res?.sessions) store.setDb(await api.getState());
  }
}

const handlers = {
  openDept,
  openTab: (tab) => store.setTab(tab),
  notify,
  rerender: () => render(store.getState()),
  openPreview: (session) => openPhonePreview(session, store, api, voicesCache, notify),
  publishSession: async (id) => {
    await api.submitSessionDecision(id, { decision: 'publish' });
    store.setDb(await api.getState());
    notify('Opublikowano materiał.');
  },
  refreshAnalytics: async () => {
    await api.refreshAnalytics();
    store.setDb(await api.getState());
    notify('Odświeżono metryki Meta API.');
  }
};

function render(state) {
  document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === state.activeTab));
  document.querySelectorAll('[data-dept-nav]').forEach((b) => {
    b.classList.toggle('is-active', state.activeTab === 'departments' && b.dataset.deptNav === state.selectedDepartmentId);
  });
  if (wsBadge) wsBadge.textContent = state.connected ? 'Na żywo' : 'Offline';
  if (notifBadge) notifBadge.textContent = String((state.db.errorLogs || []).length + (state.db.sessions || []).filter((s) => s.status === 'pending_approval').length);

  viewRoot.innerHTML = `${statusBanner ? `<div class="status-banner">${escapeHtml(statusBanner)}</div>` : ''}<div id="view-slot"></div>`;
  const slot = document.getElementById('view-slot');

  if (state.activeTab === 'tasks') renderTasksView(slot, store);
  else if (state.activeTab === 'departments') renderDepartmentsView(slot, state, api, voicesCache, handlers);
  else if (state.activeTab === 'sessions') renderSessionsView(slot, state, handlers);
  else if (state.activeTab === 'settings') renderSettingsView(slot, store, settingsActions);
  else renderDashboardView(slot, state, handlers);
}

const store = createStore(render);

document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => store.setTab(b.dataset.tab)));
document.querySelectorAll('[data-dept-nav]').forEach((b) => b.addEventListener('click', () => openDept(b.dataset.deptNav)));
document.querySelector('[data-global-search]')?.addEventListener('input', (e) => {
  store.updateDrafts({ searchQuery: e.target.value });
  if (store.getState().activeTab !== 'tasks') store.setTab('tasks');
});
document.querySelector('[data-reset-local]')?.addEventListener('click', () => {
  localStorage.removeItem('studiopro_pl_state_v3');
  location.reload();
});
document.querySelectorAll('[data-open-notifications]').forEach((b) => b.addEventListener('click', () => store.setTab('settings')));

function connectWebSocket() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`);
  ws.addEventListener('open', () => store.setConnected(true));
  ws.addEventListener('close', () => { store.setConnected(false); setTimeout(connectWebSocket, 2500); });
  ws.addEventListener('message', (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg?.type === 'state' && msg.data) store.setDb(msg.data);
    } catch {}
  });
}

(async function bootstrap() {
  render(store.getState());
  try {
    const [dbState] = await Promise.all([api.getState(), api.getVoices()]);
    store.setDb(dbState);
  } catch {}
  connectWebSocket();
})();
