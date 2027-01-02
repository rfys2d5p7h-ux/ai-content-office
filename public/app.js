import { createApi } from './core/api.js';
import { createStore } from './core/store.js';
import { DEFAULT_MUSIC, renderStatusBanner } from './core/ui-core.js';
import { renderDashboardView, renderSessionsView } from './views/dashboard-sessions.js';
import { renderDepartmentsView } from './views/departments-studio.js';
import { renderTasksView } from './views/tasks-workers.js';
import { renderSettingsView } from './views/settings.js';
import { openPhonePreview } from './views/phone-preview.js';

const api = createApi();
const store = createStore();
let voices = {};
let bannerText = '';
let sidebarOpen = false;
let ws;
let wsReconnectTimer = null;
let pendingWsRender = false;
let isSubmittingForm = false;

function ensureBannerEl() {
  const root = document.getElementById('view-root');
  if (!root) return null;
  let el = root.parentElement?.querySelector('[data-banner]');
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-banner', '');
    root.parentElement?.insertBefore(el, root);
  }
  return el;
}

function setBanner(msg) {
  bannerText = msg || '';
  const el = ensureBannerEl();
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
  const backdrop = document.querySelector('[data-sidebar-backdrop]');
  if (backdrop) {
    backdrop.classList.toggle('hidden', !sidebarOpen);
    backdrop.classList.toggle('is-open', sidebarOpen);
  }
}

function isUserEditing() {
  if (isSubmittingForm) return true;
  const active = document.activeElement;
  const modalOpen = Boolean(document.querySelector('[data-modal]:not(.hidden)'));
  if (modalOpen) return true;
  if (!active) return false;
  if (active.matches('[data-global-search]')) return false;
  return Boolean(active.closest('input, textarea, select, [contenteditable="true"]'));
}

function persistLocalDraft(patch) {
  try {
    const raw = JSON.parse(localStorage.getItem('studiopro_pl_state_v3') || '{}');
    raw.studioPreview = { ...(raw.studioPreview || {}), ...patch };
    localStorage.setItem('studiopro_pl_state_v3', JSON.stringify(raw));
  } catch {}
}

async function refreshState() {
  const db = await api.getState();
  store.setDb(db);
  pendingWsRender = false;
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
      isSubmittingForm = true;
      try {
        await api.publishSessionNow(id);
        setBanner('Opublikowano w Meta API.');
        await refreshState();
      } finally {
        isSubmittingForm = false;
      }
    },
    async refreshAnalytics() {
      isSubmittingForm = true;
      try {
        await api.refreshAnalytics();
        setBanner('Odświeżono statystyki.');
        await refreshState();
      } finally {
        isSubmittingForm = false;
      }
    },
    setStudioDraft(patch) {
      if (!patch || typeof patch !== 'object') return;
      if (typeof store.setStudioDraft === 'function') {
        store.setStudioDraft(patch);
      } else {
        const st = store.getState();
        st.drafts = st.drafts || {};
        st.drafts.studioPreview = { ...(st.drafts.studioPreview || {}), ...patch };
        persistLocalDraft(patch);
      }
    },
    setSubmitting(val) {
      isSubmittingForm = Boolean(val);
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

function syncNavActive() {
  const state = store.getState();
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', state.activeTab === btn.dataset.tab);
  });
  document.querySelectorAll('[data-dept-nav]').forEach((btn) => {
    btn.classList.toggle(
      'is-active',
      state.activeTab === 'departments' && state.selectedDepartmentId === btn.dataset.deptNav
    );
  });
}

function render() {
  const state = store.getState();
  const main = document.getElementById('view-root') || document.querySelector('[data-main]');
  const wsDot = document.querySelector('[data-ws-status]');
  if (!main) return;
  if (wsDot) wsDot.textContent = ws?.readyState === 1 ? 'Online' : 'Offline';

  syncNavActive();
  const handlers = makeHandlers();
  if (state.activeTab === 'dashboard') renderDashboardView(main, state, handlers);
  else if (state.activeTab === 'departments') renderDepartmentsView(main, state, api, voices, handlers);
  else if (state.activeTab === 'sessions') renderSessionsView(main, state, handlers);
  else if (state.activeTab === 'tasks' || state.activeTab === 'workers') {
    renderTasksView(main, state, api, handlers, state.activeTab);
  } else if (state.activeTab === 'settings') {
    renderSettingsView(main, state, api, store, voices, handlers);
  }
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
        const payload = msg.data ?? msg.payload;
        if (msg.type === 'state' && payload) {
          store.setDb(payload);
          if (isUserEditing()) {
            pendingWsRender = true;
            return;
          }
          pendingWsRender = false;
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

  const handlers = makeHandlers();
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.openTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-dept-nav]').forEach((btn) => {
    btn.addEventListener('click', () => handlers.openDept(btn.dataset.deptNav));
  });

  document.querySelector('[data-menu-toggle]')?.addEventListener('click', () => setSidebarOpen(!sidebarOpen));
  document.querySelector('[data-sidebar-backdrop]')?.addEventListener('click', () => setSidebarOpen(false));
  const modal = document.querySelector('[data-modal]');
  modal?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      e.currentTarget.classList.add('hidden');
      if (pendingWsRender) {
        pendingWsRender = false;
        render();
      }
    }
  });

  document.addEventListener('focusout', () => {
    if (!pendingWsRender) return;
    setTimeout(() => {
      if (!isUserEditing() && pendingWsRender) {
        pendingWsRender = false;
        render();
      }
    }, 120);
  });

  const searchInput = document.querySelector('[data-global-search]');
  searchInput?.addEventListener('input', (e) => {
    if (typeof store.setSearch === 'function') {
      store.setSearch(e.target.value);
    } else {
      store.getState().searchQuery = e.target.value;
    }
    render();
  });

  const [stateRes, voiceRes] = await Promise.allSettled([api.getState(), api.getVoices()]);
  if (stateRes.status === 'fulfilled') store.setDb(stateRes.value);
  if (voiceRes.status === 'fulfilled') {
    const v = voiceRes.value;
    voices = v?.voices && typeof v.voices === 'object' ? v.voices : (v || {});
  } else {
    voices = { pl_female: { label: 'PL Kobieta' }, pl_male: { label: 'PL Mężczyzna' } };
  }

  const musicOpts = store.getState().db.musicOptions || DEFAULT_MUSIC;
  if (!store.getState().drafts.musicUrl && musicOpts[0]) store.getState().drafts.musicUrl = musicOpts[0].url;

  render();
  connectWs();
}

init();
