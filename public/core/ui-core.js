const STORAGE_KEY = 'studiopro_pl_state_v1';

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
  rework: 'Poprawka',
  published: 'Opublikowano',
  error: 'Błąd'
};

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
      musicUrl: '/assets/music/track-1.wav',
      searchQuery: '',
      taskFilter: 'all'
    }
  };
}

export function loadPersistedDrafts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function persistDrafts(drafts) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // Ignore Safari private-mode storage errors
  }
}

export function formatWorkerLabel(worker, departments = []) {
  const deptName =
    departments.find((d) => d.id === worker?.departmentId)?.name || 'Dział';
  const raw = String(worker?.name || '').trim();
  const rolePart = raw.includes('•')
    ? raw.split('•').slice(1).join('•').trim()
    : raw.replace(/^[A-Za-zÀ-ž]+\s*\(([^)]+)\)/, '$1').trim();
  return rolePart ? `${deptName} • ${rolePart}` : deptName;
}

export function getTasksQueue(db = {}) {
  const workers = Array.isArray(db.workers) ? db.workers : [];
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];

  const workerTasks = workers.map((w) => ({
    id: `worker-${w.id}`,
    kind: 'worker',
    departmentId: w.departmentId,
    title: formatWorkerLabel(w, departments),
    status: w.status || 'idle',
    progress: Number(w.progress) || 0,
    log: w.lastLog || 'Gotowe'
  }));

  const sessionTasks = sessions
    .filter((s) => s.status !== 'published')
    .map((s) => ({
      id: `session-${s.id}`,
      kind: 'session',
      sessionId: s.id,
      departmentId: s.departmentId || 'content',
      title: s.headline || s.title || 'Sesja',
      status: s.status || 'processing',
      progress: s.status === 'pending_approval' ? 80 : s.status === 'compiling' ? 90 : 35,
      log: STATUS_LABELS[s.status] || s.status
    }));

  return { workerTasks, sessionTasks };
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
  const slots = [
    { key: 'title', label: 'T', title: 'Tytuł' },
    { key: 'price', label: 'C', title: 'Cena' },
    { key: 'cta', label: 'CTA', title: 'Wezwanie do działania' }
  ];

  const cells = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      const activeSlots = slots.filter(
        (s) => layout?.[s.key]?.row === row && layout?.[s.key]?.col === col
      );
      const activeAttr = activeSlots.length ? 'data-active="1"' : '';
      const badges = activeSlots
        .map((s) => `<span class="grid-chip" title="${s.title}">${s.label}</span>`)
        .join('');
      cells.push(
        `<button type="button" class="grid-3x3-cell" data-row="${row}" data-col="${col}" ${activeAttr}>${badges || '·'}</button>`
      );
    }
  }

  const html = `<div class="grid-3x3" role="group" aria-label="Siatka 3x3 slajdu końcowego">${cells.join('')}</div>`;
  if (typeof onSelect === 'function') {
    return { html, bind(container) {
      container.querySelectorAll('.grid-3x3-cell').forEach((btn) => {
        btn.addEventListener('click', () => {
          onSelect(Number(btn.dataset.row), Number(btn.dataset.col));
        });
      });
    }};
  }
  return html;
}

export function createStore(onChange) {
  const persisted = loadPersistedDrafts();
  const state = createInitialState();
  state.drafts = {
    ...state.drafts,
    ...persisted,
    endSlideLayout: {
      ...DEFAULT_END_LAYOUT,
      ...(persisted.endSlideLayout || {})
    }
  };

  const listeners = new Set(onChange ? [onChange] : []);

  function notify() {
    persistDrafts(state.drafts);
    listeners.forEach((fn) => fn(state));
  }

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    setTab(activeTab) {
      state.activeTab = activeTab;
      notify();
    },
    setDepartment(departmentId) {
      state.selectedDepartmentId = departmentId;
      notify();
    },
    setSession(sessionId) {
      state.selectedSessionId = sessionId;
      notify();
    },
    setConnected(connected) {
      state.connected = Boolean(connected);
      notify();
    },
    setDb(nextDb) {
      if (!nextDb || typeof nextDb !== 'object') return;
      state.db = {
        ...state.db,
        ...nextDb,
        integrations: {
          ...state.db.integrations,
          ...(nextDb.integrations || {})
        }
      };
      notify();
    },
    updateDrafts(patch) {
      state.drafts = {
        ...state.drafts,
        ...(patch || {})
      };
      notify();
    },
    setEndLayoutCell(slot, row, col) {
      if (!DEFAULT_END_LAYOUT[slot]) return;
      state.drafts.endSlideLayout = {
        ...state.drafts.endSlideLayout,
        [slot]: {
          row: Math.max(0, Math.min(2, Number(row) || 0)),
          col: Math.max(0, Math.min(2, Number(col) || 0))
        }
      };
      notify();
    }
  };
}
