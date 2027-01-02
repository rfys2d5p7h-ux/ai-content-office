import { renderDashboardView, renderSessionsView } from './views/dashboard-sessions.js';
import { renderDepartmentsView } from './views/departments-studio.js';
import { renderTasksView } from './views/tasks-workers.js';
import { renderSettingsView } from './views/settings.js';
import { openPhonePreview } from './views/phone-preview.js';

// ============================================================================
// 1. API CLIENT (ранее: api.js)
// ============================================================================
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

// ============================================================================
// 2. STORE (ранее: store.js)
// ============================================================================
export const STORAGE_KEY = 'studiopro_pl_state_v3';

export const DEFAULT_STATE = {
  activeTab: 'dashboard',
  selectedDepartmentId: 'content',
  searchQuery: '',
  db: {
    departments: [],
    workers: [],
    integrations: {},
    activityLogs: [],
    errorLogs: [],
    sessions: [],
    scrumTasks: [],
    invoices: [],
    departmentReports: {}
  },
  drafts: {
    humanTasks: [],
    reviewDrafts: {},
    settingsDraft: {},
    studioPreview: {
      title: '',
      caption: '',
      voiceoverText: '',
      keywords: '',
      suggestedTags: [],
      endSlideText: '',
      endSlideSec: 4,
      publishAt: '',
      price: '',
      voicePreset: 'pl_female',
      musicUrl: '',
      subtitles: false,
      voiceover: false,
      musicEnabled: true,
      muteOriginalAudio: false,
      textColor: '#ffffff',
      textBgColor: '#111827'
    },
    endSlideLayout: {
      title: { row: 0, col: 1 },
      price: { row: 1, col: 1 },
      cta: { row: 2, col: 1 }
    },
    musicUrl: ''
  }
};

function cloneValue(value) {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function loadDrafts() {
  const defaults = cloneValue(DEFAULT_STATE.drafts);
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return defaults;

    return {
      ...defaults,
      ...raw,
      reviewDrafts: raw.reviewDrafts && typeof raw.reviewDrafts === 'object' ? raw.reviewDrafts : {},
      settingsDraft: raw.settingsDraft && typeof raw.settingsDraft === 'object' ? raw.settingsDraft : {},
      studioPreview: {
        ...defaults.studioPreview,
        ...(raw.studioPreview && typeof raw.studioPreview === 'object' ? raw.studioPreview : {})
      },
      endSlideLayout: {
        ...defaults.endSlideLayout,
        ...(raw.endSlideLayout && typeof raw.endSlideLayout === 'object' ? raw.endSlideLayout : {})
      }
    };
  } catch {
    return defaults;
  }
}

function saveDrafts(drafts) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  } catch {}
}

export function createStore() {
  const state = {
    ...cloneValue(DEFAULT_STATE),
    drafts: loadDrafts()
  };

  return {
    getState() {
      return state;
    },
    setDb(db) {
      if (!db || typeof db !== 'object') return;
      const baseDb = cloneValue(DEFAULT_STATE.db);
      state.db = {
        ...baseDb,
        ...db,
        scrumTasks: Array.isArray(db.scrumTasks) ? db.scrumTasks : [],
        invoices: Array.isArray(db.invoices) ? db.invoices : [],
        sessions: Array.isArray(db.sessions) ? db.sessions : []
      };
    },
    setTab(tab) {
      state.activeTab = tab || 'dashboard';
    },
    setDepartment(deptId) {
      state.selectedDepartmentId = deptId || 'content';
      state.activeTab = 'departments';
    },
    setSearch(q) {
      state.searchQuery = String(q || '');
    },
    setDraft(key, value) {
      if (!key) return;
      state.drafts[key] = value;
      saveDrafts(state.drafts);
    },
    setStudioDraft(patch) {
      if (!patch || typeof patch !== 'object') return;
      state.drafts.studioPreview = {
        ...(state.drafts.studioPreview || {}),
        ...patch
      };
      saveDrafts(state.drafts);
    },
    setReviewDraft(sessionId, patch) {
      if (!sessionId) return;
      const cur = state.drafts.reviewDrafts || {};
      state.drafts.reviewDrafts = {
        ...cur,
        [sessionId]: {
          ...(cur[sessionId] || {}),
          ...(patch && typeof patch === 'object' ? patch : {})
        }
      };
      saveDrafts(state.drafts);
    },
    setEndLayoutCell(slot, row, col) {
      const safeRow = Math.max(0, Math.min(2, Number(row) || 0));
      const safeCol = Math.max(0, Math.min(2, Number(col) || 0));
      state.drafts.endSlideLayout = {
        ...(state.drafts.endSlideLayout || {}),
        [slot]: { row: safeRow, col: safeCol }
      };
      saveDrafts(state.drafts);
    }
  };
}

// ============================================================================
// 3. HELPERS & CONSTANTS (ранее: helpers.js)
// ============================================================================
export const DEFAULT_MUSIC = [
  { label: 'Ambient Chill (PL)', url: '/assets/music/ambient-chill.mp3' },
  { label: 'Upbeat Promo', url: '/assets/music/upbeat-promo.mp3' },
  { label: 'Minimal Synth', url: '/assets/music/minimal-synth.mp3' }
];

export const STATUS_LABELS = {
  draft: 'Szkic',
  working: 'W trakcie',
  processing: 'Przetwarzanie',
  compiling: 'Kompilacja',
  pending_approval: 'Do akceptacji',
  approved_unpublished: 'Zatwierdzone',
  published: 'Opublikowane',
  rework: 'Do poprawy',
  error: 'Błąd',
  needs_attention: 'Wymaga uwagi'
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderStatusBanner(message) {
  const text = String(message ?? '').trim();
  if (!text) return '';
  return `<div class="status-banner" role="status">${escapeHtml(text)}</div>`;
}

export function getEffectiveStatus(session) {
  if (!session || typeof session !== 'object') return 'draft';
  return session.status || session.effectiveStatus || 'draft';
}

export function getStatusLabel(status) {
  return STATUS_LABELS[status] || status || 'Nieznany';
}

export function getStoriesUrl(session) {
  return (
    session?.variants?.stories?.url ||
    session?.storiesUrl ||
    session?.videoUrl ||
    session?.outputUrl ||
    ''
  );
}

export function getFeedUrl(session) {
  return (
    session?.variants?.feed?.url ||
    session?.feedUrl ||
    session?.videoUrl ||
    session?.outputUrl ||
    ''
  );
}

export function hasRenderedVariants(session) {
  return Boolean(session?.variants?.stories?.url || session?.variants?.feed?.url);
}

export function normalizeLayout(layout) {
  const fallback = {
    title: { row: 0, col: 1 },
    price: { row: 1, col: 1 },
    cta: { row: 2, col: 1 }
  };
  if (!layout || typeof layout !== 'object') return fallback;

  const normCell = (cell, def) => {
    const row = Math.max(0, Math.min(2, Number(cell?.row ?? def.row)));
    const col = Math.max(0, Math.min(2, Number(cell?.col ?? def.col)));
    return {
      row: Number.isFinite(row) ? row : def.row,
      col: Number.isFinite(col) ? col : def.col
    };
  };

  return {
    title: normCell(layout.title, fallback.title),
    price: normCell(layout.price, fallback.price),
    cta: normCell(layout.cta, fallback.cta)
  };
}

export function extractTitleTags(title = '') {
  const stopwords = new Set([
    'i', 'w', 'na', 'z', 'do', 'od', 'dla', 'oraz', 'lub', 'czy', 'jak',
    'ten', 'ta', 'to', 'te', 'jest', 'są', 'po', 'przy', 'ze', 'we'
  ]);
  const tokens = String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s#-]+/gu, ' ')
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, '').trim())
    .filter((t) => t.length >= 2 && !stopwords.has(t));

  const phrase = tokens.slice(0, 3).join('');
  const combined = [...tokens, phrase].filter(Boolean);
  return [...new Set(combined)].slice(0, 12);
}

export function buildTags(session, savedDraft = {}) {
  const raw = Array.isArray(savedDraft?.tags)
    ? savedDraft.tags
    : Array.isArray(session?.suggestedTags)
      ? session.suggestedTags
      : String(savedDraft?.keywords || session?.keywords || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  const normalized = [...new Set(raw.map((t) => String(t).trim()).filter(Boolean))];
  if (normalized.length) return normalized.slice(0, 12);

  const fallbackTitle = savedDraft?.headline ?? session?.headline ?? session?.title ?? '';
  return extractTitleTags(fallbackTitle);
}

export function estimateSearchVolume(title = '') {
  const clean = String(title || '').trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).filter(Boolean).length;
  const base = Math.max(120, clean.length * 45);
  return Math.round(base / Math.max(1, words * 0.7));
}

export function renderGrid3x3(layout, onSelect) {
  const norm = normalizeLayout(layout);
  const cells = [];

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const marks = [];
      if (norm.title.row === r && norm.title.col === c) marks.push('T');
      if (norm.price.row === r && norm.price.col === c) marks.push('C');
      if (norm.cta.row === r && norm.cta.col === c) marks.push('CTA');
      const active = marks.length > 0 ? '1' : '0';
      const label = marks.length ? marks.join('/') : `${r + 1},${c + 1}`;
      cells.push(
        `<button type="button" class="grid-3x3-cell" data-row="${r}" data-col="${c}" data-active="${active}">${escapeHtml(label)}</button>`
      );
    }
  }

  return {
    html: `<div class="grid-3x3">${cells.join('')}</div>`,
    bind(root) {
      root.querySelectorAll('.grid-3x3-cell').forEach((btn) => {
        btn.addEventListener('click', () => {
          const row = Number(btn.dataset.row);
          const col = Number(btn.dataset.col);
          onSelect?.(row, col);
        });
      });
    }
  };
}

// ============================================================================
// 4. CORE FACTORY (удобный запуск всего ядра разом)
// ============================================================================
export function createCore({ baseUrl = '' } = {}) {
  return {
    api: createApi(baseUrl),
    store: createStore(),
    storageKey: STORAGE_KEY,
    defaultState: DEFAULT_STATE,
    defaultMusic: DEFAULT_MUSIC,
    statusLabels: STATUS_LABELS
  };
}

// ============================================================================
// 5. APP ENTRYPOINT (ранее: app.js)
// ============================================================================
const core = createCore();
const { api, store } = core;

let voices = {};
let bannerText = '';
let bannerTimer = null;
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
  if (bannerTimer) {
    clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  const el = ensureBannerEl();
  if (el) el.innerHTML = renderStatusBanner(bannerText);
  if (bannerText) {
    bannerTimer = setTimeout(() => {
      bannerText = '';
      if (el) el.innerHTML = '';
    }, 7000);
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
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    raw.studioPreview = { ...(raw.studioPreview || {}), ...patch };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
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
      } catch (e) {
        console.error(e);
        setBanner(`Błąd: ${e?.message || 'Nie udało się opublikować.'}`);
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
      } catch (e) {
        console.error(e);
        setBanner(`Błąd: ${e?.message || 'Nie udało się odświeżyć statystyk.'}`);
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
          const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
          raw.endSlideLayout = cur;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(raw));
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
