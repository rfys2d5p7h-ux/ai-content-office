import { createStore, escapeHtml, renderGrid3x3, STATUS_LABELS } from './core/ui-core.js';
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
let activeGridSlot = 'title';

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

function setBanner(text) {
  statusBanner = text || '';
  render(store.getState());
}

const actions = {
  voices: voicesCache,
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
  onPreviewTts: (payload) => api.previewTts(payload)
};

function renderContentStudio(drafts) {
  const voiceOptions = Object.entries(voicesCache)
    .map(
      ([k, v]) =>
        `<option value="${escapeHtml(k)}" ${drafts.voicePreset === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`
    )
    .join('');

  const gridWidget = renderGrid3x3(drafts.endSlideLayout, (row, col) => {
    store.setEndLayoutCell(activeGridSlot, row, col);
  });

  return {
    html: `
      <div class="studio-stack">
        <details class="card accordion">
          <summary class="accordion-head"><strong>Nowe wideo</strong><span class="muted">9:16 i 4:5</span></summary>
          <form class="creator-form" data-video-form enctype="multipart/form-data">
            <label class="field-label">Plik wideo</label>
            <input type="file" name="video" accept="video/*" class="input" required />
            <label class="field-label">Tytuł</label>
            <input type="text" name="title" class="input" placeholder="Np. Test produktu PL" />
            <label class="field-label">Słowa kluczowe</label>
            <input type="text" name="keywords" class="input" placeholder="promocja, opinie" />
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
            <label class="field-label">Tekst CTA</label>
            <input type="text" name="endSlideText" class="input" placeholder="Sprawdź w linku w bio" />

            <div class="grid-box">
              <div class="row-between">
                <span class="field-label">Siatka napisów (3×3)</span>
                <div class="segmented">
                  ${[
                    ['title', 'T'],
                    ['price', 'C'],
                    ['cta', 'CTA']
                  ]
                    .map(
                      ([slot, label]) =>
                        `<button type="button" class="seg-btn ${activeGridSlot === slot ? 'is-active' : ''}" data-studio-slot="${slot}">${label}</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div data-studio-grid>${gridWidget.html}</div>
            </div>

            <label class="field-label">Głos TTS</label>
            <select name="voicePreset" class="input">${voiceOptions}</select>
            <div class="checks-row">
              <label><input type="checkbox" name="subtitles" checked /> Napisy</label>
              <label><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
            </div>
            <button type="submit" class="btn btn-primary">Uruchom wideo</button>
          </form>
        </details>

        <details class="card accordion">
          <summary class="accordion-head"><strong>Wideo ze slajdów</strong><span class="muted">do 12 zdjęć</span></summary>
          <form class="creator-form" data-slideshow-form enctype="multipart/form-data">
            <label class="field-label">Zdjęcia</label>
            <input type="file" name="photos" accept="image/*" multiple class="input" required />
            <label class="field-label">Tytuł</label>
            <input type="text" name="title" class="input" placeholder="Np. TOP 5 zalet" />
            <div class="form-row-2">
              <div>
                <label class="field-label">Format</label>
                <select name="size" class="input">
                  <option value="1080x1350">4:5</option>
                  <option value="1080x1920">9:16</option>
                </select>
              </div>
              <div>
                <label class="field-label">Czas (s)</label>
                <input type="number" name="durationSec" min="4" max="60" value="12" class="input" />
              </div>
            </div>
            <label class="field-label">Głos TTS</label>
            <select name="voicePreset" class="input">${voiceOptions}</select>
            <label class="checks-row"><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
            <button type="submit" class="btn btn-primary">Generuj pokaz slajdów</button>
          </form>
        </details>
      </div>
    `,
    bind(root, state) {
      const gridMount = root.querySelector('[data-studio-grid]');
      if (gridMount) gridWidget.bind(gridMount);

      root.querySelectorAll('[data-studio-slot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeGridSlot = btn.dataset.studioSlot;
          render(store.getState());
        });
      });

      const videoForm = root.querySelector('[data-video-form]');
      videoForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(videoForm);
        fd.set('subtitles', String(Boolean(videoForm.querySelector('[name="subtitles"]')?.checked)));
        fd.set('voiceover', String(Boolean(videoForm.querySelector('[name="voiceover"]')?.checked)));
        fd.set('musicUrl', state.drafts.musicUrl || '/assets/music/track-1.wav');
        fd.set('endSlideLayout', JSON.stringify(state.drafts.endSlideLayout));
        try {
          setBanner('Wysyłanie wideo...');
          const session = await api.createVideoSession(fd);
          store.setSession(session.id);
          store.setTab('sessions');
          setBanner(`Uruchomiono: ${session.headline || session.title}`);
        } catch (err) {
          setBanner(`Błąd: ${err.message}`);
        }
      });

      const slideForm = root.querySelector('[data-slideshow-form]');
      slideForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(slideForm);
        const [w, h] = String(fd.get('size') || '1080x1350').split('x');
        fd.set('width', w || '1080');
        fd.set('height', h || '1350');
        fd.set('voiceover', String(Boolean(slideForm.querySelector('[name="voiceover"]')?.checked)));
        fd.set('musicUrl', state.drafts.musicUrl || '/assets/music/track-1.wav');
        try {
          setBanner('Generowanie pokazu...');
          const session = await api.createSlideshowSession(fd);
          store.setSession(session.id);
          store.setTab('sessions');
          setBanner(`Uruchomiono: ${session.headline || session.title}`);
        } catch (err) {
          setBanner(`Błąd: ${err.message}`);
        }
      });
    }
  };
}

function renderDashboard(container, state) {
  const { db } = state;
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const logs = Array.isArray(db.activityLogs) ? db.activityLogs : [];
  const kpiColors = ['kpi-purple', 'kpi-amber', 'kpi-blue', 'kpi-green'];

  container.innerHTML = `
    <section class="panel">
      <div class="kpi-grid">
        ${departments
          .map((d, i) => {
            const count = sessions.filter((s) => (s.departmentId || 'content') === d.id).length;
            return `
              <button type="button" class="kpi-card ${kpiColors[i % kpiColors.length]}" data-dept="${escapeHtml(d.id)}">
                <span class="kpi-title">${escapeHtml(d.name)}</span>
                <strong class="kpi-value">${count}</strong>
              </button>
            `;
          })
          .join('')}
      </div>

      <div class="card">
        <h3>Ostatnia aktywność</h3>
        <ul class="log-list">
          ${
            logs.length
              ? logs
                  .slice(0, 6)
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
  const studio = activeDeptId === 'content' ? renderContentStudio(state.drafts) : null;

  container.innerHTML = `
    <section class="panel">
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

      ${
        studio
          ? studio.html
          : `<div class="card"><p class="muted">${escapeHtml(db.departmentReports?.[activeDeptId]?.summary || 'Brak aktywnych zadań dla tego działu.')}</p></div>`
      }
    </section>
  `;

  container.querySelectorAll('[data-pick-dept]').forEach((btn) => {
    btn.addEventListener('click', () => store.setDepartment(btn.dataset.pickDept));
  });
  studio?.bind(container, state);
}

function renderSessions(container, state) {
  const { db, drafts, selectedSessionId } = state;
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const current = sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;
  const previewUrl = current?.variants?.shortsUrl || current?.videoUrl || '';

  container.innerHTML = `
    <section class="panel">
      <div class="card">
        <h3>Sesje</h3>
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
              : '<li class="muted">Brak sesji.</li>'
          }
        </ul>
      </div>

      ${
        current
          ? `
            <div class="card">
              <h3>Edycja sesji</h3>
              ${previewUrl ? `<video controls playsinline class="session-video" src="${escapeHtml(previewUrl)}"></video>` : ''}
              <form data-edit-session-form>
                <label class="field-label">Nagłówek</label>
                <input type="text" name="headline" class="input" value="${escapeHtml(current.headline || current.title || '')}" />
                <label class="field-label">Opis</label>
                <input type="text" name="caption" class="input" value="${escapeHtml(current.caption || '')}" />
                <div class="form-row-2">
                  <div>
                    <label class="field-label">Cena</label>
                    <input type="text" name="price" class="input" value="${escapeHtml(current.price || '')}" />
                  </div>
                  <div>
                    <label class="field-label">Slajd (s)</label>
                    <input type="number" name="endSlideSec" min="1" max="15" class="input" value="${Number(current.endSlideSec) || 4}" />
                  </div>
                </div>
                <label class="field-label">CTA</label>
                <input type="text" name="endSlideText" class="input" value="${escapeHtml(current.endSlideText || '')}" />
                <div class="btn-row">
                  <button type="button" class="btn btn-primary btn-sm" data-decision="approve">Akceptuj i kompiluj</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-decision="rework">Poprawka</button>
                </div>
              </form>
            </div>
          `
          : ''
      }
    </section>
  `;

  container.querySelectorAll('[data-select-session]').forEach((btn) => {
    btn.addEventListener('click', () => store.setSession(btn.dataset.selectSession));
  });

  if (current) {
    const form = container.querySelector('[data-edit-session-form]');
    container.querySelectorAll('[data-decision]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fd = form ? new FormData(form) : null;
        await api.submitSessionDecision(current.id, {
          decision: btn.dataset.decision,
          headline: fd ? String(fd.get('headline') || '') : current.headline,
          caption: fd ? String(fd.get('caption') || '') : current.caption,
          price: fd ? String(fd.get('price') || '') : current.price,
          endSlideSec: fd ? Number(fd.get('endSlideSec') || 4) : current.endSlideSec,
          endSlideText: fd ? String(fd.get('endSlideText') || '') : current.endSlideText,
          voicePreset: drafts.voicePreset,
          musicUrl: drafts.musicUrl,
          endSlideLayout: drafts.endSlideLayout
        });
        store.setDb(await api.getState());
        setBanner('Zapisano.');
      });
    });
  }
}

function render(state) {
  navButtons.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab));
  if (wsBadge) wsBadge.textContent = state.connected ? 'Na żywo' : 'Offline';

  const bannerHtml = statusBanner ? `<div class="status-banner">${escapeHtml(statusBanner)}</div>` : '';
  viewRoot.innerHTML = `${bannerHtml}<div id="view-slot"></div>`;
  const slot = document.getElementById('view-slot');

  switch (state.activeTab) {
    case 'tasks':
      renderTasksView(slot, store);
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
navButtons.forEach((btn) => btn.addEventListener('click', () => store.setTab(btn.dataset.tab)));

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
    } catch {}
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
