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
