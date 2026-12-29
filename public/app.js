import { createStore, escapeHtml } from './core/ui-core.js';
import { renderTasksView } from './departments/tasks-view.js';
import { renderSettingsView } from './settings/settings-view.js';
import { renderDashboardView, renderSessionsView } from './views/dashboard-sessions.js';
import { renderDepartmentsView } from './views/departments-studio.js';
import { openPhonePreview } from './views/phone-preview.js';

const viewRoot = document.getElementById('view-root');
const wsBadge = document.querySelector('[data-ws-status]');
const sidebar = document.querySelector('[data-sidebar]');
const backdrop = document.querySelector('[data-sidebar-backdrop]');

let voicesCache = {
  pl_female: { label: 'Polski (kobieta, naturalny)' },
  pl_male: { label: 'Polski (mężczyzna, reklama)' },
  pl_fast: { label: 'Polski (dynamiczny)' },
  pl_piper: { label: 'Polski (Piper HD — lokalnie)' },
  en_clear: { label: 'English (neutral)' }
};
let statusBanner = '';
let store;

function setSidebarOpen(open) {
  sidebar?.classList.toggle('is-open', Boolean(open));
  backdrop?.classList.toggle('is-open', Boolean(open));
}

async function requestJson(source, url, options) {
  try {
    const r = await fetch(url, options);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = data.error || `HTTP ${r.status}`;
      store?.pushClientError(source, msg, url);
      throw new Error(msg);
    }
    return data;
  } catch (e) {
    store?.pushClientError(source, e.message || 'Błąd sieci', url);
    throw e;
  }
}

const api = {
  getState: () => requestJson('API:state', '/api/state'),
  async getVoices() {
    try {
      const r = await fetch('/api/voices');
      if (r.ok) voicesCache = await r.json();
    } catch (e) {
      store?.pushClientError('API:voices', e.message);
    }
    return voicesCache;
  },
  createVideoSession: (fd) => requestJson('API:video', '/api/sessions/video', { method: 'POST', body: fd }),
  createSlideshowSession: (fd) => requestJson('API:slideshow', '/api/sessions/slideshow', { method: 'POST', body: fd }),
  submitSessionDecision: (id, payload) =>
    requestJson('API:decision', `/api/sessions/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  async refreshAnalytics() {
    try {
      const r = await fetch('/api/analytics/refresh', { method: 'POST' });
      if (!r.ok) {
        store?.pushClientError('API:analytics', `HTTP ${r.status}`);
        return null;
      }
      return r.json();
    } catch (e) {
      store?.pushClientError('API:analytics', e.message);
      return null;
    }
  },
  connectIntegration: (provider, payload) =>
    requestJson(`API:${provider}`, `/api/integrations/${encodeURIComponent(provider)}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  disconnectIntegration: (provider) =>
    requestJson(`API:${provider}`, `/api/integrations/${encodeURIComponent(provider)}/disconnect`, { method: 'POST' }),
  async previewTts(payload) {
    try {
      const r = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        store?.pushClientError('API:tts', d.error || `HTTP ${r.status}`);
        return null;
      }
      return d?.url || null;
    } catch (e) {
      store?.pushClientError('API:tts', e.message);
      return null;
    }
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
  },
  onClearClientErrors: () => {
    store.clearClientErrors();
    notify('Wyczyszczono lokalne logi błędów.');
  }
};

async function openDept(deptId) {
  store.setDepartment(deptId);
  store.setTab('departments');
  setSidebarOpen(false);
  if (deptId === 'analytics') {
    const res = await api.refreshAnalytics();
    if (res?.sessions) store.setDb(await api.getState());
  }
}

const handlers = {
  openDept,
  openTab: (tab) => { store.setTab(tab); setSidebarOpen(false); },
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

  viewRoot.innerHTML = `${statusBanner ? `<div class="status-banner">${escapeHtml(statusBanner)}</div>` : ''}<div id="view-slot"></div>`;
  const slot = document.getElementById('view-slot');

  if (state.activeTab === 'tasks') renderTasksView(slot, store);
  else if (state.activeTab === 'departments') renderDepartmentsView(slot, state, api, voicesCache, handlers);
  else if (state.activeTab === 'sessions') renderSessionsView(slot, state, handlers);
  else if (state.activeTab === 'settings') renderSettingsView(slot, store, settingsActions);
  else renderDashboardView(slot, state, handlers);
}

store = createStore(render);

window.addEventListener('error', (e) => {
  store.pushClientError('Browser:error', e.message || 'Błąd skryptu', e.filename ? `${e.filename}:${e.lineno}` : '');
});
window.addEventListener('unhandledrejection', (e) => {
  const reason = e.reason;
  store.pushClientError('Browser:promise', reason?.message || String(reason || 'Promise rejected'), reason?.stack || '');
});

document.querySelector('[data-menu-toggle]')?.addEventListener('click', () => {
  setSidebarOpen(!sidebar?.classList.contains('is-open'));
});
backdrop?.addEventListener('click', () => setSidebarOpen(false));

document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
  store.setTab(b.dataset.tab);
  setSidebarOpen(false);
}));
document.querySelectorAll('[data-dept-nav]').forEach((b) => b.addEventListener('click', () => openDept(b.dataset.deptNav)));
document.querySelector('[data-global-search]')?.addEventListener('input', (e) => {
  store.updateDrafts({ searchQuery: e.target.value });
  if (store.getState().activeTab !== 'tasks') store.setTab('tasks');
});

function connectWebSocket() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`);
  ws.addEventListener('open', () => store.setConnected(true));
  ws.addEventListener('close', () => {
    store.setConnected(false);
    store.pushClientError('WebSocket', 'Rozłączono z serwerem — ponawiam połączenie');
    setTimeout(connectWebSocket, 2500);
  });
  ws.addEventListener('message', (e) => {
    try {
      const msg = JSON.parse(e.data);
      if (msg?.type === 'state' && msg.data) store.setDb(msg.data);
    } catch (err) {
      store.pushClientError('WebSocket:parse', err.message);
    }
  });
}

(async function bootstrap() {
  setSidebarOpen(false);
  render(store.getState());
  try {
    const [dbState] = await Promise.all([api.getState(), api.getVoices()]);
    store.setDb(dbState);
  } catch {}
  connectWebSocket();
})();
