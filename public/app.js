import { createApi } from './core/api.js';
import { createStore } from './core/store.js';
import { DEFAULT_MUSIC, escapeHtml, renderStatusBanner } from './core/ui-core.js';
import { renderDashboardView, renderSessionsView } from './views/dashboard-sessions.js';
import { renderDepartmentsView } from './views/departments-studio.js';
import { renderTasksView } from './views/tasks-workers.js';
import { renderSettingsView } from './views/settings.js';
import { openPhonePreview } from './views/phone-preview.js';

const api = createApi();
const store = createStore();
const tabs = [
  ['dashboard', 'Pulpit'],
  ['departments', 'Działy'],
  ['sessions', 'Sesje'],
  ['tasks', 'Zadania'],
  ['workers', 'Workery'],
  ['settings', 'Ustawienia']
];
const deptNames = [
  ['content', 'Content'],
  ['marketing', 'Marketing'],
  ['analytics', 'Analiza'],
  ['accounting', 'Księgowość']
];
let voices = {};
let bannerText = '';
let sidebarOpen = false;
let ws;
let wsReconnectTimer = null;

function setBanner(msg) {
  bannerText = msg || '';
  const el = document.querySelector('[data-banner]');
  if (el) el.innerHTML = renderStatusBanner(bannerText);
  if (bannerText) {
    setTimeout(() => {
      bannerText = '';
      if (el) el.innerHTML = '';
    }, 3500);
  }
}

function setSidebarOpen(open) {
  sidebarOpen = Boolean(open);
  document.querySelector('[data-sidebar]')?.classList.toggle('is-open', sidebarOpen);
  document.querySelector('[data-sidebar-backdrop]')?.classList.toggle('is-open', sidebarOpen);
}

async function refreshState() {
  const db = await api.getState();
  store.setDb(db);
  render();
}

function makeHandlers() {
  return {
    openTab(tab) {
      store.setTab(tab);
      setSidebarOpen(false);
      render();
    },
    openDept(deptId) {
      store.setDepartment(deptId);
      setSidebarOpen(false);
      render();
    },
    openPreview(session) {
      openPhonePreview(session, store, api, voices, (msg) => {
        if (msg) setBanner(msg);
        render();
      });
    },
    async publishSession(id) {
      await api.publishSessionNow(id);
      setBanner('Opublikowano w Meta API.');
      await refreshState();
    },
    async refreshAnalytics() {
      await api.refreshAnalytics();
      setBanner('Odświeżono statystyki.');
      await refreshState();
    },
    rerender: render,
    notify: setBanner,
    refreshState,
    setEndLayoutCell(slot, row, col) {
      if (typeof store.setEndLayoutCell === 'function') {
        store.setEndLayoutCell(slot, row, col);
      } else {
        const cur = store.getState().drafts.endSlideLayout || {};
        cur[slot] = { row, col };
        store.getState().drafts.endSlideLayout = cur;
        try {
          const raw = JSON.parse(localStorage.getItem('studiopro_pl_state_v3') || '{}');
          raw.endSlideLayout = cur;
          localStorage.setItem('studiopro_pl_state_v3', JSON.stringify(raw));
        } catch {}
      }
    }
  };
}

function renderNav() {
  const state = store.getState();
  const nav = document.querySelector('[data-nav]');
  if (!nav) return;

  nav.innerHTML = tabs.map(([id, label]) => `
    <button type="button" class="nav-btn ${state.activeTab === id ? 'is-active' : ''}" data-nav-tab="${id}">
      <span>${label}</span>
    </button>
    ${id === 'departments' ? `
      <div style="display:grid;gap:3px;padding-left:14px;">
        ${deptNames.map(([did, dlabel]) => `
          <button type="button" class="nav-btn ${state.activeTab === 'departments' && state.selectedDepartmentId === did ? 'is-active' : ''}" data-nav-dept="${did}" style="font-size:0.86rem;padding:6px 10px;">
            <span>${dlabel}</span>
          </button>
        `).join('')}
      </div>
    ` : ''}
  `).join('');

  nav.querySelectorAll('[data-nav-tab]').forEach((b) => b.addEventListener('click', () => makeHandlers().openTab(b.dataset.navTab)));
  nav.querySelectorAll('[data-nav-dept]').forEach((b) => b.addEventListener('click', () => makeHandlers().openDept(b.dataset.navDept)));
}

function render() {
  const state = store.getState();
  const main = document.querySelector('[data-main]');
  const wsDot = document.querySelector('[data-ws-status]');
  if (!main) return;
  if (wsDot) wsDot.textContent = ws?.readyState === 1 ? 'Online' : 'Offline';

  renderNav();
  const handlers = makeHandlers();
  if (state.activeTab === 'dashboard') renderDashboardView(main, state, handlers);
  else if (state.activeTab === 'departments') renderDepartmentsView(main, state, api, voices, handlers);
  else if (state.activeTab === 'sessions') renderSessionsView(main, state, handlers);
  else if (state.activeTab === 'tasks' || state.activeTab === 'workers') renderTasksView(main, state, api, handlers, state.activeTab);
  else if (state.activeTab === 'settings') renderSettingsView(main, state, api, store, voices, handlers);
}

function connectWs() {
  if (wsReconnectTimer) {
    clearTimeout(wsReconnectTimer);
    wsReconnectTimer = null;
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  try {
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.onopen = () => {
      const wsDot = document.querySelector('[data-ws-status]');
      if (wsDot) wsDot.textContent = 'Online';
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'state' && msg.payload) {
          store.setDb(msg.payload);
          render();
        }
      } catch {}
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      const wsDot = document.querySelector('[data-ws-status]');
      if (wsDot) wsDot.textContent = 'Offline';
      wsReconnectTimer = setTimeout(connectWs, 3000);
    };
  } catch {
    wsReconnectTimer = setTimeout(connectWs, 3000);
  }
}

async function init() {
  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
    <div class="app-shell">
      <div class="sidebar-backdrop" data-sidebar-backdrop></div>
      <aside class="sidebar" data-sidebar>
        <div class="brand"><div class="brand-mark">SP</div><strong>StudioPro</strong></div>
        <div class="nav-list" data-nav></div>
      </aside>
      <div class="main-col">
        <header class="topbar">
          <button type="button" class="btn btn-sm menu-toggle" data-menu-toggle>☰</button>
          <input type="search" class="search-input" placeholder="Szukaj zadań, projektów, klientów..." data-global-search />
          <div class="topbar-actions">
            <span class="badge" data-ws-status>Łączenie...</span>
            <button type="button" class="btn btn-sm" data-btn-refresh>Odśwież</button>
          </div>
        </header>
        <div class="content-wrap">
          <div data-banner></div>
          <main data-main></main>
        </div>
      </div>
    </div>
    <div class="modal hidden" data-modal>
      <div class="modal-box" data-modal-box></div>
    </div>
  `;

  document.querySelector('[data-menu-toggle]')?.addEventListener('click', () => setSidebarOpen(!sidebarOpen));
  document.querySelector('[data-sidebar-backdrop]')?.addEventListener('click', () => setSidebarOpen(false));
  document.querySelector('[data-btn-refresh]')?.addEventListener('click', refreshState);
  document.querySelector('[data-modal]')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) e.currentTarget.classList.add('hidden');
  });

  const [stateRes, voiceRes] = await Promise.allSettled([api.getState(), api.getVoices()]);
  if (stateRes.status === 'fulfilled') store.setDb(stateRes.value);
  if (voiceRes.status === 'fulfilled') voices = voiceRes.value.voices || {};
  else voices = { pl_female: { label: 'PL Kobieta' }, pl_male: { label: 'PL Mężczyzna' } };

  const musicOpts = store.getState().db.musicOptions || DEFAULT_MUSIC;
  if (!store.getState().drafts.musicUrl && musicOpts[0]) store.getState().drafts.musicUrl = musicOpts[0].url;

  render();
  connectWs();
}

init();
