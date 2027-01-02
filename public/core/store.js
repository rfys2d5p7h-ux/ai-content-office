import { DEFAULT_MUSIC, normalizeLayout } from './ui-core.js';

const STORAGE_KEY = 'studiopro_pl_state_v3';

function loadDrafts() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      voicePreset: raw.voicePreset || 'pl_female',
      musicUrl: raw.musicUrl || DEFAULT_MUSIC[0].url,
      endSlideLayout: normalizeLayout(raw.endSlideLayout),
      reviewDrafts: raw.reviewDrafts && typeof raw.reviewDrafts === 'object' ? raw.reviewDrafts : {},
      humanTasks: Array.isArray(raw.humanTasks) ? raw.humanTasks : []
    };
  } catch {
    return {
      voicePreset: 'pl_female',
      musicUrl: DEFAULT_MUSIC[0].url,
      endSlideLayout: normalizeLayout(null),
      reviewDrafts: {},
      humanTasks: []
    };
  }
}

export function createStore() {
  const state = {
    activeTab: 'dashboard',
    selectedDepartmentId: 'content',
    searchQuery: '',
    db: {
      sessions: [],
      scrumTasks: [],
      invoices: [],
      workers: [],
      errorLogs: [],
      musicOptions: DEFAULT_MUSIC,
      settings: {},
      departmentReports: {}
    },
    drafts: loadDrafts()
  };

  const persistDrafts = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        voicePreset: state.drafts.voicePreset,
        musicUrl: state.drafts.musicUrl,
        endSlideLayout: state.drafts.endSlideLayout,
        reviewDrafts: state.drafts.reviewDrafts,
        humanTasks: state.drafts.humanTasks
      }));
    } catch {}
  };

  return {
    getState: () => state,
    setTab(tab) {
      state.activeTab = tab;
    },
    setDepartment(deptId) {
      state.activeTab = 'departments';
      state.selectedDepartmentId = deptId;
    },
    setSearch(q) {
      state.searchQuery = String(q || '');
    },
    setDb(db) {
      if (!db || typeof db !== 'object') return;
      state.db = { ...state.db, ...db };
      const serverVoice = db.settings?.defaultVoice?.voiceId;
      if (serverVoice && !state.drafts.voicePreset) {
        state.drafts.voicePreset = serverVoice;
      }
    },
    setDraft(patch) {
      state.drafts = { ...state.drafts, ...patch };
      persistDrafts();
    },
    setEndLayoutCell(slot, row, col) {
      const next = normalizeLayout({
        ...state.drafts.endSlideLayout,
        [slot]: { row, col }
      });
      state.drafts.endSlideLayout = next;
      persistDrafts();
    },
    setReviewDraft(sessionId, patch, skipPersist = false) {
      if (!sessionId) return;
      const cur = state.drafts.reviewDrafts[sessionId] || {};
      state.drafts.reviewDrafts[sessionId] = { ...cur, ...patch };
      if (!skipPersist) persistDrafts();
    },
    clearReviewDraft(sessionId) {
      if (!sessionId) return;
      delete state.drafts.reviewDrafts[sessionId];
      persistDrafts();
    },
    setHumanTasks(tasks) {
      state.drafts.humanTasks = Array.isArray(tasks) ? tasks : [];
      persistDrafts();
    }
  };
}
