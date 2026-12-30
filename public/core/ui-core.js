const STORAGE_KEY = 'studiopro_pl_state_v3';

export const DEFAULT_MUSIC = [
  { url: '/assets/music/track-1.wav', label: 'Utwór 1 — Spokojne tło (Free)' },
  { url: '/assets/music/track-2.wav', label: 'Utwór 2 — Dynamiczny bit (Free)' },
  { url: '/assets/music/track-3.wav', label: 'Utwór 3 — Lekki puls (Free)' }
];

const DEFAULT_END_LAYOUT = {
  title: { row: 0, col: 1 },
  price: { row: 1, col: 1 },
  cta: { row: 2, col: 1 }
};

export const STATUS_LABELS = {
  idle: 'Gotowe',
  working: 'W toku',
  processing: 'Przetwarzanie',
  pending_approval: 'Do akceptacji',
  compiling: 'Kompilacja',
  approved_unpublished: 'Zatwierdzone (Marketing)',
  rework: 'Poprawka',
  published: 'Opublikowano',
  error: 'Błąd'
};

export function normalizeLayout(layout) {
  const clamp = (cell, fallback) => ({
    row: Math.max(0, Math.min(2, Number(cell?.row ?? fallback.row) || 0)),
    col: Math.max(0, Math.min(2, Number(cell?.col ?? fallback.col) || 0))
  });
  return {
    title: clamp(layout?.title, DEFAULT_END_LAYOUT.title),
    price: clamp(layout?.price, DEFAULT_END_LAYOUT.price),
    cta: clamp(layout?.cta, DEFAULT_END_LAYOUT.cta)
  };
}

export function getEffectiveStatus(session) {
  if (!session) return 'idle';
  if (session.status === 'published' || session.publishedAt) return 'published';
  if (session.status === 'approved_unpublished') return 'approved_unpublished';
  if (session.approvedForPublish && session.status !== 'rework' && session.status !== 'compiling') {
    return 'approved_unpublished';
  }
  return session.status || 'pending_approval';
}

export function getStatusLabel(status) {
  return STATUS_LABELS[status] || status || 'Gotowe';
}

export function hasRenderedVariants(session) {
  const shorts = session?.variants?.shortsUrl;
  const reels = session?.variants?.reelsUrl;
  const orig = session?.videoUrl;
  return Boolean((shorts && shorts !== orig) || (reels && reels !== orig) || session?.slideshow?.mp4Url);
}

export function getStoriesUrl(session) {
  return session?.variants?.shortsUrl || session?.slideshow?.mp4Url || session?.videoUrl || '';
}

export function getFeedUrl(session) {
  return session?.variants?.reelsUrl || session?.slideshow?.mp4Url || session?.videoUrl || '';
}

export function buildTags(session, saved = {}) {
  const raw = [
    ...(Array.isArray(saved.tags) ? saved.tags : []),
    ...(Array.isArray(session?.suggestedTags) ? session.suggestedTags : []),
    ...String(saved.keywords ?? session?.keywords ?? '').split(',')
  ];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const clean = String(item || '').replace(/^#+/, '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderGrid3x3(layout = DEFAULT_END_LAYOUT, onSelect) {
  const norm = normalizeLayout(layout);
  const slots = [
    { key: 'title', label: 'T' },
    { key: 'price', label: 'C' },
    { key: 'cta', label: 'CTA' }
  ];
  const cells = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const active = slots.filter((s) => norm[s.key].row === row && norm[s.key].col === col);
      cells.push(
        `<button type="button" class="grid-3x3-cell" data-row="${row}" data-col="${col}" ${active.length ? 'data-active="1"' : ''}>${active.map((s) => s.label).join('/') || '·'}</button>`
      );
    }
  }
  const html = `<div class="grid-3x3">${cells.join('')}</div>`;
  if (typeof onSelect === 'function') {
    return {
      html,
      bind(container) {
        container.querySelectorAll('.grid-3x3-cell').forEach((btn) => {
          btn.addEventListener('click', () => onSelect(Number(btn.dataset.row), Number(btn.dataset.col)));
        });
      }
    };
  }
  return html;
}

export function createInitialState() {
  return {
    activeTab: 'dashboard',
    selectedDepartmentId: 'content',
    selectedSessionId: null,
    connected: false,
    db: {
      departments: [],
      workers: [],
      integrations: {
        googleAds: { connected: false, accountId: '', updatedAt: null },
        meta: { connected: false, accountId: '', updatedAt: null }
      },
      activityLogs: [],
      errorLogs: [],
      sessions: [],
      departmentReports: {}
    },
    drafts: {
      endSlideLayout: structuredClone(DEFAULT_END_LAYOUT),
      voicePreset: 'pl_female',
      musicUrl: DEFAULT_MUSIC[0].url,
      searchQuery: '',
      taskFilter: 'all',
      reviewDrafts: {},
      clientErrorLogs: [],
      humanTasks: [
        { id: 'ht-1', title: 'Przygotować raport do banku', assignee: '', status: 'todo' },
        { id: 'ht-2', title: 'Sprawdzić faktury u księgowej', assignee: '', status: 'doing' }
      ]
    }
  };
}

function loadPersistedDrafts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

function persistDrafts(drafts) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  } catch {}
}

export function createStore(onChange) {
  const persisted = loadPersistedDrafts();
  const state = createInitialState();
  state.drafts = {
    ...state.drafts,
    ...persisted,
    endSlideLayout: normalizeLayout(persisted.endSlideLayout),
    reviewDrafts: persisted.reviewDrafts && typeof persisted.reviewDrafts === 'object' ? persisted.reviewDrafts : {},
    clientErrorLogs: Array.isArray(persisted.clientErrorLogs) ? persisted.clientErrorLogs : [],
    humanTasks: Array.isArray(persisted.humanTasks) ? persisted.humanTasks : state.drafts.humanTasks
  };
  const listeners = new Set(onChange ? [onChange] : []);
  let persistTimer = null;

  function notify(skipPersist = false) {
    if (skipPersist) {
      clearTimeout(persistTimer);
      persistTimer = setTimeout(() => persistDrafts(state.drafts), 250);
    } else {
      persistDrafts(state.drafts);
    }
    listeners.forEach((fn) => fn(state));
  }

  return {
    getState: () => state,
    setTab(tab) { state.activeTab = tab; notify(); },
    setDepartment(id) { state.selectedDepartmentId = id; notify(); },
    setConnected(c) { state.connected = Boolean(c); notify(true); },
    setDb(nextDb) {
      if (!nextDb || typeof nextDb !== 'object') return;
      state.db = { ...state.db, ...nextDb, integrations: { ...state.db.integrations, ...(nextDb.integrations || {}) } };
      notify(true);
    },
    updateDrafts(patch) { state.drafts = { ...state.drafts, ...(patch || {}) }; notify(); },
    setEndLayoutCell(slot, row, col) {
      if (!DEFAULT_END_LAYOUT[slot]) return;
      state.drafts.endSlideLayout = normalizeLayout({ ...state.drafts.endSlideLayout, [slot]: { row, col } });
      notify();
    },
    setReviewDraft(sessionId, patch, silent = false) {
      const prev = state.drafts.reviewDrafts[sessionId] || {};
      state.drafts.reviewDrafts[sessionId] = { ...prev, ...(patch || {}) };
      if (silent) {
        clearTimeout(persistTimer);
        persistTimer = setTimeout(() => persistDrafts(state.drafts), 250);
      } else {
        notify();
      }
    },
    pushClientError(source, message, details = '') {
      const entry = {
        id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: new Date().toISOString(),
        source: String(source || 'UI'),
        message: String(message || 'Nieznany błąd'),
        details: String(details || '').slice(0, 1500)
      };
      state.drafts.clientErrorLogs = [entry, ...(state.drafts.clientErrorLogs || [])].slice(0, 120);
      notify(true);
    },
    clearClientErrors() {
      state.drafts.clientErrorLogs = [];
      notify();
    },
    addHumanTask(title, assignee = '') {
      const clean = String(title || '').trim();
      if (!clean) return;
      state.drafts.humanTasks = [{ id: `ht-${Date.now()}`, title: clean, assignee: String(assignee || '').trim(), status: 'todo' }, ...(state.drafts.humanTasks || [])];
      notify();
    },
    moveHumanTask(id, status) {
      if (!['todo', 'doing', 'done'].includes(status)) return;
      state.drafts.humanTasks = (state.drafts.humanTasks || []).map((t) => (t.id === id ? { ...t, status } : t));
      notify();
    },
    removeHumanTask(id) {
      state.drafts.humanTasks = (state.drafts.humanTasks || []).filter((t) => t.id !== id);
      notify();
    }
  };
}
