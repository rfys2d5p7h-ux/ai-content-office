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

let statusBanner = '';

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
  async createVideoSession(formData) {
    const res = await fetch('/api/sessions/video', { method: 'POST', body: formData });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Błąd tworzenia wideo');
    return data;
  },
  async createSlideshowSession(formData) {
    const res = await fetch('/api/sessions/slideshow', { method: 'POST', body: formData });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Błąd tworzenia pokazu slajdów');
    return data;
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
  },
  async saveMetrics(sessionId, payload) {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/metrics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Błąd zapisu statystyk');
    return res.json();
  }
};

function setBanner(text) {
  statusBanner = text || '';
  render(store.getState());
}

const actions = {
  voices: voicesCache,
  onCreateCustomTask: async (payload) => {
    await api.createCustomTask(payload);
    setBanner('Wysłano zadanie własne.');
  },
  onConnectIntegration: async (provider, payload) => {
    await api.connectIntegration(provider, payload);
    store.setDb(await api.getState());
    setBanner('Zapisano integrację.');
  },
  onDisconnectIntegration: async (provider) => {
    await api.disconnectIntegration(provider);
    store.setDb(await api.getState());
    setBanner('Rozłączono integrację.');
  },
  onPreviewTts: (payload) => api.previewTts(payload),
  onOpenSession: (sessionId) => {
    store.setSession(sessionId);
    store.setTab('sessions');
  }
};

function renderCreationForms(drafts, voices) {
  const voiceOptions = Object.entries(voices)
    .map(
      ([k, v]) =>
        `<option value="${escapeHtml(k)}" ${drafts.voicePreset === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`
    )
    .join('');

  return `
    <div class="tasks-grid creation-grid">
      <form class="card creator-form" data-video-form enctype="multipart/form-data">
        <h3>Nowe wideo (9:16 i 4:5)</h3>
        <label class="field-label">Plik wideo (MP4/MOV)</label>
        <input type="file" name="video" accept="video/*" class="input" required />
        <label class="field-label">Tytuł / nagłówek</label>
        <input type="text" name="title" class="input" placeholder="Np. Test produktu PL" />
        <label class="field-label">Słowa kluczowe (po przecinku)</label>
        <input type="text" name="keywords" class="input" placeholder="promocja, opinie, nowość" />
        <div class="form-row-2">
          <div>
            <label class="field-label">Cena</label>
            <input type="text" name="price" class="input" placeholder="199 zł" />
          </div>
          <div>
            <label class="field-label">Slajd końcowy (s)</label>
            <input type="number" name="endSlideSec" min="1" max="15" value="4" class="input" />
          </div>
        </div>
        <label class="field-label">Slajd końcowy (obraz)</label>
        <input type="file" name="endSlide" accept="image/*" class="input" />
        <label class="field-label">Tekst CTA na slajdzie końcowym</label>
        <input type="text" name="endSlideText" class="input" placeholder="Sprawdź w linku w bio" />
        <label class="field-label">Głos TTS</label>
        <select name="voicePreset" class="input">${voiceOptions}</select>
        <div class="checks-row">
          <label class="check-item"><input type="checkbox" name="subtitles" checked /> Napisy</label>
          <label class="check-item"><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
        </div>
        <button type="submit" class="btn btn-primary">Uruchom wideo</button>
      </form>

      <form class="card creator-form" data-slideshow-form enctype="multipart/form-data">
        <h3>Nowe wideo ze slajdów</h3>
        <label class="field-label">Zdjęcia (do 12 plików)</label>
        <input type="file" name="photos" accept="image/*" multiple class="input" required />
        <label class="field-label">Tytuł pokazu</label>
        <input type="text" name="title" class="input" placeholder="Np. TOP 5 zalet" />
        <label class="field-label">Słowa kluczowe</label>
        <input type="text" name="keywords" class="input" placeholder="poradnik, zestawienie, PL" />
        <div class="form-row-2">
          <div>
            <label class="field-label">Format</label>
            <select name="size" class="input">
              <option value="1080x1350">4:5 (1080×1350)</option>
              <option value="1080x1920">9:16 (1080×1920)</option>
            </select>
          </div>
          <div>
            <label class="field-label">Czas (s)</label>
            <input type="number" name="durationSec" min="4" max="60" value="12" class="input" />
          </div>
        </div>
        <label class="field-label">Głos TTS</label>
        <select name="voicePreset" class="input">${voiceOptions}</select>
        <label class="check-item"><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
        <button type="submit" class="btn btn-primary">Generuj pokaz slajdów</button>
      </form>
    </div>
  `;
}

function renderScrumBoard(sessions = []) {
  const columns = [
    { key: 'processing', title: 'Do zrobienia / W toku', statuses: ['processing', 'rework'] },
    { key: 'review', title: 'Do akceptacji', statuses: ['pending_approval', 'compiling'] },
    { key: 'done', title: 'Opublikowane', statuses: ['published'] }
  ];

  return `
    <div class="card scrum-card">
      <div class="card-head">
        <h3>Scrum-tablica sesji</h3>
        <span class="badge">${sessions.length}</span>
      </div>
      <div class="scrum-grid">
        ${columns
          .map((col) => {
            const items = sessions.filter((s) => col.statuses.includes(s.status));
            return `
              <div class="scrum-col">
                <div class="scrum-col-head">
                  <strong>${col.title}</strong>
                  <span class="badge">${items.length}</span>
                </div>
                <div class="scrum-col-body">
                  ${
                    items.length
                      ? items
                          .map(
                            (s) => `
                              <div class="scrum-item" data-scrum-session="${escapeHtml(s.id)}">
                                <strong>${escapeHtml(s.headline || s.title || s.id)}</strong>
                                <span class="status-pill status-${escapeHtml(s.status)}">${escapeHtml(STATUS_LABELS[s.status] || s.status)}</span>
                              </div>
                            `
                          )
                          .join('')
                      : '<div class="muted small-meta">Brak kart</div>'
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function bindCreationForms(root) {
  const videoForm = root.querySelector('[data-video-form]');
  videoForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(videoForm);
    fd.set('subtitles', String(Boolean(videoForm.querySelector('[name="subtitles"]')?.checked)));
    fd.set('voiceover', String(Boolean(videoForm.querySelector('[name="voiceover"]')?.checked)));
    try {
      setBanner('Wysyłanie wideo do przetwarzania...');
      const session = await api.createVideoSession(fd);
      store.setSession(session.id);
      store.setTab('sessions');
      setBanner(`Uruchomiono wideo: ${session.headline || session.title}`);
    } catch (err) {
      setBanner(`Błąd: ${err.message}`);
    }
  });

  const slideForm = root.querySelector('[data-slideshow-form]');
  slideForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(slideForm);
    const size = String(fd.get('size') || '1080x1350');
    const [w, h] = size.split('x');
    fd.set('width', w || '1080');
    fd.set('height', h || '1350');
    fd.set('voiceover', String(Boolean(slideForm.querySelector('[name="voiceover"]')?.checked)));
    try {
      setBanner('Generowanie pokazu slajdów...');
      const session = await api.createSlideshowSession(fd);
      store.setSession(session.id);
      store.setTab('sessions');
      setBanner(`Uruchomiono pokaz slajdów: ${session.headline || session.title}`);
    } catch (err) {
      setBanner(`Błąd: ${err.message}`);
    }
  });

  root.querySelectorAll('[data-scrum-session]').forEach((card) => {
    card.addEventListener('click', () => {
      store.setSession(card.dataset.scrumSession);
      store.setTab('sessions');
    });
  });
}

function renderDashboard(container, state) {
  const { db } = state;
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const logs = Array.isArray(db.activityLogs) ? db.activityLogs : [];

  const kpiColors = ['kpi-purple', 'kpi-amber', 'kpi-blue', 'kpi-green'];

  container.innerHTML = `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Cześć! StudioPro PL</h2>
          <p class="muted">Panel działów, kolejka akceptacji i szybka produkcja</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-jump-create>+ Nowy materiał</button>
      </div>

      <div class="kpi-grid">
        ${departments
          .map((d, i) => {
            const count = sessions.filter((s) => (s.departmentId || 'content') === d.id).length;
            const pending = sessions.filter(
              (s) => (s.departmentId || 'content') === d.id && s.status === 'pending_approval'
            ).length;
            return `
              <button type="button" class="kpi-card ${kpiColors[i % kpiColors.length]}" data-dept="${escapeHtml(d.id)}">
                <span class="kpi-title">${escapeHtml(d.name)}</span>
                <strong class="kpi-value">${count}</strong>
                <span class="kpi-sub">${pending} do akceptacji</span>
              </button>
            `;
          })
          .join('')}
      </div>

      ${renderScrumBoard(sessions)}

      <div class="tasks-grid">
        <div class="card">
          <h3>Ostatnia aktywność</h3>
          <ul class="log-list">
            ${
              logs.length
                ? logs
                    .slice(0, 10)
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
        <div class="card">
          <h3>Szybkie tworzenie</h3>
          ${renderCreationForms(state.drafts, voicesCache)}
        </div>
      </div>
    </section>
  `;

  bindCreationForms(container);
  container.querySelector('[data-jump-create]')?.addEventListener('click', () => {
    store.setDepartment('content');
    store.setTab('departments');
  });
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
        <div class="segmented segmented-scroll">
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

      ${activeDeptId === 'content' ? renderCreationForms(state.drafts, voicesCache) : ''}

      <div class="card">
        <h3>Stanowiska działu</h3>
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

  bindCreationForms(container);
  container.querySelectorAll('[data-pick-dept]').forEach((btn) => {
    btn.addEventListener('click', () => store.setDepartment(btn.dataset.pickDept));
  });
}

function renderSessions(container, state) {
  const { db, drafts, selectedSessionId } = state;
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const current = sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;
  const previewUrl = current?.variants?.shortsUrl || current?.videoUrl || current?.previewUrl || '';
  const musicOptions = current?.musicOptions?.length
    ? current.musicOptions
    : [
        { url: '/assets/music/track-1.wav', label: 'Utwór 1 — Spokojne tło (Free)' },
        { url: '/assets/music/track-2.wav', label: 'Utwór 2 — Dynamiczny bit (Free)' },
        { url: '/assets/music/track-3.wav', label: 'Utwór 3 — Lekki puls (Free)' }
      ];

  container.innerHTML = `
    <section class="panel">
      <div class="panel-head">
        <h2>Sesje, edycja wideo i akceptacje</h2>
      </div>

      ${renderScrumBoard(sessions)}

      <div class="tasks-grid">
        <div class="card">
          <h3>Lista sesji</h3>
          <ul class="task-list">
            ${
              sessions.length
                ? sessions
                    .map(
                      (s) => `
                        <li class="task-row ${current && s.id === current.id ? 'is-selected' : ''}">
                          <div class="task-main">
                            <strong>${escapeHtml(s.headline || s.title || s.id)}</strong>
                            <span class="muted">${escapeHtml(STATUS_LABELS[s.status] || s.status)}</span>
                          </div>
                          <button type="button" class="btn btn-sm" data-select-session="${escapeHtml(s.id)}">Otwórz</button>
                        </li>
                      `
                    )
                    .join('')
                : '<li class="muted">Brak sesji. Dodaj wideo lub pokaz slajdów w dziale Tworzenie treści.</li>'
            }
          </ul>
        </div>

        <div class="card">
          <h3>Edycja i akceptacja</h3>
          ${
            current
              ? `
                ${previewUrl ? `<video controls playsinline class="session-video" src="${escapeHtml(previewUrl)}"></video>` : ''}
                <form class="edit-session-form" data-edit-session-form>
                  <label class="field-label">Nagłówek</label>
                  <input type="text" name="headline" class="input" value="${escapeHtml(current.headline || current.title || '')}" />
                  <label class="field-label">Opis / napisy</label>
                  <textarea name="caption" rows="2" class="input">${escapeHtml(current.caption || '')}</textarea>
                  <div class="form-row-2">
                    <div>
                      <label class="field-label">Cena</label>
                      <input type="text" name="price" class="input" value="${escapeHtml(current.price || '')}" />
                    </div>
                    <div>
                      <label class="field-label">Slajd końcowy (s)</label>
                      <input type="number" name="endSlideSec" min="1" max="15" class="input" value="${Number(current.endSlideSec) || 4}" />
                    </div>
                  </div>
                  <label class="field-label">CTA na slajdzie końcowym</label>
                  <input type="text" name="endSlideText" class="input" value="${escapeHtml(current.endSlideText || '')}" />
                  <div class="form-row-2">
                    <div>
                      <label class="field-label">Głos TTS</label>
                      <select name="voicePreset" class="input">
                        ${Object.entries(voicesCache)
                          .map(
                            ([k, v]) =>
                              `<option value="${escapeHtml(k)}" ${(current.voicePreset || drafts.voicePreset) === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`
                          )
                          .join('')}
                      </select>
                    </div>
                    <div>
                      <label class="field-label">Muzyka</label>
                      <select name="musicUrl" class="input">
                        ${musicOptions
                          .map(
                            (m) =>
                              `<option value="${escapeHtml(m.url)}" ${(current.musicUrl || drafts.musicUrl) === m.url ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                          )
                          .join('')}
                      </select>
                    </div>
                  </div>
                  <div class="btn-row">
                    <button type="button" class="btn btn-primary btn-sm" data-decision="approve">Akceptuj i kompiluj</button>
                    <button type="button" class="btn btn-ghost btn-sm" data-decision="rework">Poprawka</button>
                  </div>
                </form>
                <form class="metrics-form" data-metrics-form>
                  <div class="form-row-2">
                    <input type="number" name="views" class="input" placeholder="Wyświetlenia" value="${Number(current.metrics?.views) || 0}" />
                    <input type="number" name="likes" class="input" placeholder="Polubienia" value="${Number(current.metrics?.likes) || 0}" />
                  </div>
                  <button type="submit" class="btn btn-sm">Zapisz metryki</button>
                </form>
              `
              : '<p class="muted">Wybierz sesję po lewej.</p>'
          }
        </div>
      </div>
    </section>
  `;

  bindCreationForms(container);
  container.querySelectorAll('[data-select-session]').forEach((btn) => {
    btn.addEventListener('click', () => store.setSession(btn.dataset.selectSession));
  });

  if (current) {
    const editForm = container.querySelector('[data-edit-session-form]');
    container.querySelectorAll('[data-decision]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fd = editForm ? new FormData(editForm) : null;
        await api.submitSessionDecision(current.id, {
          decision: btn.dataset.decision,
          headline: fd ? String(fd.get('headline') || '') : current.headline,
          caption: fd ? String(fd.get('caption') || '') : current.caption,
          price: fd ? String(fd.get('price') || '') : current.price,
          endSlideSec: fd ? Number(fd.get('endSlideSec') || 4) : current.endSlideSec,
          endSlideText: fd ? String(fd.get('endSlideText') || '') : current.endSlideText,
          voicePreset: fd ? String(fd.get('voicePreset') || drafts.voicePreset) : drafts.voicePreset,
          musicUrl: fd ? String(fd.get('musicUrl') || drafts.musicUrl) : drafts.musicUrl,
          endSlideLayout: drafts.endSlideLayout
        });
        store.setDb(await api.getState());
        setBanner(btn.dataset.decision === 'approve' ? 'Wysłano do kompilacji.' : 'Odesłano do poprawy.');
      });
    });

    container.querySelector('[data-metrics-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await api.saveMetrics(current.id, {
        views: Number(fd.get('views')) || 0,
        likes: Number(fd.get('likes')) || 0
      });
      store.setDb(await api.getState());
      setBanner('Zapisano metryki.');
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

  const bannerHtml = statusBanner
    ? `<div class="status-banner" role="status">${escapeHtml(statusBanner)}</div>`
    : '';

  viewRoot.innerHTML = `${bannerHtml}<div id="view-slot"></div>`;
  const slot = document.getElementById('view-slot');

  switch (state.activeTab) {
    case 'tasks':
      renderTasksView(slot, store, actions);
      break;
    case 'departments':
      renderDepartments(slot, state);
      break;
    case 'sessions':
      renderSessions(slot, state);
      break;
    case 'settings':
      actions.voices = voicesCache;
      renderSettingsView(slot, store, actions);
      break;
    default:
      renderDashboard(slot, state);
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
