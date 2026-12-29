import { createStore, escapeHtml, formatWorkerLabel, STATUS_LABELS } from './core/ui-core.js';
import { renderTasksView } from './departments/tasks-view.js';
import { renderSettingsView } from './settings/settings-view.js';

const viewRoot = document.getElementById('view-root');
const wsBadge = document.querySelector('[data-ws-status]');
const navButtons = [...document.querySelectorAll('[data-tab]')];

let voicesCache = {
  pl_female: { label: 'Polski (kobieta, naturalny)' },
  pl_male: { label: 'Polski (mężczyzna, reklama)' },
  pl_fast: { label: 'Polski (dynamiczny)' },
  pl_piper: { label: 'Polski (Piper HD — lokalnie)' },
  en_clear: { label: 'English (neutral)' }
};

const api = {
  async getState() {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('Nie udało się pobrać stanu');
    return res.json();
  },
  async getVoices() {
    const res = await fetch('/api/voices');
    if (res.ok) voicesCache = await res.json();
    return voicesCache;
  },
  async createCustomTask(payload) {
    const res = await fetch('/api/tasks/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Błąd wysyłania zadania');
    return res.json();
  },
  async connectIntegration(provider, payload) {
    const res = await fetch(`/api/integrations/${encodeURIComponent(provider)}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Błąd połączenia integracji');
    return res.json();
  },
  async disconnectIntegration(provider) {
    const res = await fetch(`/api/integrations/${encodeURIComponent(provider)}/disconnect`, {
      method: 'POST'
    });
    if (!res.ok) throw new Error('Błąd rozłączania integracji');
    return res.json();
  },
  async previewTts(payload) {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.url || null;
  },
  async submitSessionDecision(sessionId, payload) {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Błąd zapisu decyzji');
    return res.json();
  }
};

const actions = {
  voices: voicesCache,
  onCreateCustomTask: (payload) => api.createCustomTask(payload),
  onConnectIntegration: async (provider, payload) => {
    await api.connectIntegration(provider, payload);
    store.setDb(await api.getState());
  },
  onDisconnectIntegration: async (provider) => {
    await api.disconnectIntegration(provider);
    store.setDb(await api.getState());
  },
  onPreviewTts: (payload) => api.previewTts(payload),
  onOpenSession: (sessionId) => {
    store.setSession(sessionId);
    store.setTab('sessions');
  }
};

function renderDashboard(container, state) {
  const { db } = state;
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const workers = Array.isArray(db.workers) ? db.workers : [];
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const logs = Array.isArray(db.activityLogs) ? db.activityLogs : [];

  container.innerHTML = `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Pulpit biura</h2>
          <p class="muted">Działy: ${departments.length} · Stanowiska: ${workers.length} · Sesje: ${sessions.length}</p>
        </div>
      </div>
      <div class="tasks-grid">
        <div class="card">
          <h3>Działy</h3>
          <ul class="task-list">
            ${departments
              .map(
                (d) => `
                  <li class="task-row">
                    <div class="task-main">
                      <strong>${escapeHtml(d.name)}</strong>
                      <span class="muted">${escapeHtml(db.departmentReports?.[d.id]?.summary || 'Brak raportu')}</span>
                    </div>
                    <button type="button" class="btn btn-sm" data-dept="${escapeHtml(d.id)}">Otwórz</button>
                  </li>
                `
              )
              .join('')}
          </ul>
        </div>
        <div class="card">
          <h3>Ostatnia aktywność</h3>
          <ul class="log-list">
            ${
              logs.length
                ? logs
                    .slice(0, 12)
                    .map(
                      (l) => `
                        <li>
                          <strong>${escapeHtml(l.departmentName || 'System')}</strong>
                          <span class="muted">${escapeHtml(l.message)}</span>
                        </li>
                      `
                    )
                    .join('')
                : '<li class="muted">Brak zdarzeń.</li>'
            }
          </ul>
        </div>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-dept]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setDepartment(btn.dataset.dept);
      store.setTab('departments');
    });
  });
}

function renderDepartments(container, state) {
  const { db, selectedDepartmentId } = state;
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const activeDeptId = selectedDepartmentId || departments[0]?.id || 'content';
  const workers = (db.workers || []).filter((w) => w.departmentId === activeDeptId);

  container.innerHTML = `
    <section class="panel">
      <div class="panel-head">
        <h2>Działy i stanowiska</h2>
        <div class="segmented">
          ${departments
            .map(
              (d) => `
                <button type="button" class="seg-btn ${d.id === activeDeptId ? 'is-active' : ''}" data-pick-dept="${escapeHtml(d.id)}">
                  ${escapeHtml(d.name)}
                </button>
              `
            )
            .join('')}
        </div>
      </div>
      <div class="card">
        <ul class="task-list">
          ${workers
            .map(
              (w) => `
                <li class="task-row">
                  <div class="task-main">
                    <strong>${escapeHtml(formatWorkerLabel(w, departments))}</strong>
                    <span class="muted">${escapeHtml(w.lastLog || 'Gotowe')}</span>
                  </div>
                  <span class="status-pill status-${escapeHtml(w.status)}">${escapeHtml(STATUS_LABELS[w.status] || w.status)}</span>
                </li>
              `
            )
            .join('')}
        </ul>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-pick-dept]').forEach((btn) => {
    btn.addEventListener('click', () => store.setDepartment(btn.dataset.pickDept));
  });
}

function renderSessions(container, state) {
  const { db, drafts, selectedSessionId } = state;
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const current = sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;

  container.innerHTML = `
    <section class="panel">
      <div class="panel-head">
        <h2>Sesje i akceptacje</h2>
      </div>
      <div class="tasks-grid">
        <div class="card">
          <h3>Lista sesji</h3>
          <ul class="task-list">
            ${
              sessions.length
                ? sessions
                    .map(
                      (s) => `
                        <li class="task-row">
                          <div class="task-main">
                            <strong>${escapeHtml(s.headline || s.title || s.id)}</strong>
                            <span class="muted">${escapeHtml(STATUS_LABELS[s.status] || s.status)}</span>
                          </div>
                          <button type="button" class="btn btn-sm" data-select-session="${escapeHtml(s.id)}">Wybierz</button>
                        </li>
                      `
                    )
                    .join('')
                : '<li class="muted">Brak sesji.</li>'
            }
          </ul>
        </div>
        <div class="card">
          <h3>Szczegóły sesji</h3>
          ${
            current
              ? `
                <p><strong>${escapeHtml(current.headline || current.title)}</strong></p>
                <p class="muted">${escapeHtml(current.caption || '')}</p>
                <div class="btn-row">
                  <button type="button" class="btn btn-primary btn-sm" data-decision="approve">Akceptuj i publikuj</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-decision="rework">Poprawka</button>
                </div>
              `
              : '<p class="muted">Wybierz sesję po lewej.</p>'
          }
        </div>
      </div>
    </section>
  `;

  container.querySelectorAll('[data-select-session]').forEach((btn) => {
    btn.addEventListener('click', () => store.setSession(btn.dataset.selectSession));
  });

  if (current) {
    container.querySelectorAll('[data-decision]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api.submitSessionDecision(current.id, {
          decision: btn.dataset.decision,
          voicePreset: drafts.voicePreset,
          musicUrl: drafts.musicUrl,
          endSlideLayout: drafts.endSlideLayout
        });
        store.setDb(await api.getState());
      });
    });
  }
}

function render(state) {
  navButtons.forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab);
  });

  if (wsBadge) {
    wsBadge.textContent = state.connected ? 'Na żywo' : 'Offline';
  }

  switch (state.activeTab) {
    case 'tasks':
      renderTasksView(viewRoot, store, actions);
      break;
    case 'departments':
      renderDepartments(viewRoot, state);
      break;
    case 'sessions':
      renderSessions(viewRoot, state);
      break;
    case 'settings':
      actions.voices = voicesCache;
      renderSettingsView(viewRoot, store, actions);
      break;
    default:
      renderDashboard(viewRoot, state);
      break;
  }
}

const store = createStore(render);

navButtons.forEach((btn) => {
  btn.addEventListener('click', () => store.setTab(btn.dataset.tab));
});

function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}`);

  ws.addEventListener('open', () => store.setConnected(true));
  ws.addEventListener('close', () => {
    store.setConnected(false);
    setTimeout(connectWebSocket, 2500);
  });
  ws.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg?.type === 'state' && msg.data) store.setDb(msg.data);
    } catch {
      // Ignore malformed frame
    }
  });
}

(async function bootstrap() {
  render(store.getState());
  try {
    const [dbState] = await Promise.all([api.getState(), api.getVoices()]);
    store.setDb(dbState);
  } catch {
    render(store.getState());
  }
  connectWebSocket();
})();
