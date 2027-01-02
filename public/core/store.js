const STORAGE_KEY = 'studiopro_pl_state_v3';

const DEFAULT_STATE = {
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
    endSlideLayout: {
      title: { row: 0, col: 1 },
      price: { row: 1, col: 1 },
      cta: { row: 2, col: 1 }
    },
    musicUrl: ''
  }
};

function loadDrafts() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      ...structuredClone(DEFAULT_STATE.drafts),
      ...(raw && typeof raw === 'object' ? raw : {})
    };
  } catch {
    return structuredClone(DEFAULT_STATE.drafts);
  }
}

function saveDrafts(drafts) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  } catch {}
}

export function createStore() {
  const state = {
    ...structuredClone(DEFAULT_STATE),
    drafts: loadDrafts()
  };

  return {
    getState() {
      return state;
    },
    setDb(db) {
      if (!db || typeof db !== 'object') return;
      state.db = {
        ...structuredClone(DEFAULT_STATE.db),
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
    setEndLayoutCell(slot, row, col) {
      state.drafts.endSlideLayout = {
        ...(state.drafts.endSlideLayout || {}),
        [slot]: { row, col }
      };
      saveDrafts(state.drafts);
    }
  };
}
