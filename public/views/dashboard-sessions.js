import {
  escapeHtml,
  getEffectiveStatus,
  getStatusLabel,
  getStoriesUrl
} from '../core/ui-core.js';

function timeAgo(iso) {
  if (!iso) return 'teraz';
  const h = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 36e5));
  return `${h}h`;
}

export function renderDashboardView(container, state, handlers) {
  const { db } = state;
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const pending = sessions.filter((s) => ['pending_approval', 'processing', 'rework'].includes(getEffectiveStatus(s)));
  const deptMeta = [
    { id: 'content', label: 'Content', icon: '▶', cls: 'kpi-purple' },
    { id: 'marketing', label: 'Marketing', icon: '📢', cls: 'kpi-green' },
    { id: 'analytics', label: 'Analiza', icon: '📊', cls: 'kpi-blue' },
    { id: 'accounting', label: 'Księgowość', icon: '🧾', cls: 'kpi-amber' }
  ];

  container.innerHTML = `
    <div class="hero-row">
      <div>
        <h1>Cześć, Vlad!</h1>
        <p class="muted" style="margin:4px 0 0;">Oto, co dzieje się w Twojej firmie.</p>
      </div>
      <button type="button" class="btn btn-primary" data-quick-task>+ Dodaj zadanie</button>
    </div>

    <div class="kpi-grid">
      ${deptMeta.map((d) => {
        const count = d.id === 'marketing'
          ? sessions.filter((s) => ['approved_unpublished', 'published'].includes(getEffectiveStatus(s))).length
          : d.id === 'content'
            ? sessions.length
            : d.id === 'analytics'
              ? sessions.filter((s) => getEffectiveStatus(s) === 'published').length
              : (state.drafts.humanTasks || []).length;
        const toApprove = d.id === 'content'
          ? pending.length
          : d.id === 'marketing'
            ? sessions.filter((s) => getEffectiveStatus(s) === 'approved_unpublished').length
            : 0;
        return `
          <button type="button" class="kpi-card ${d.cls}" data-open-dept="${d.id}">
            <span class="kpi-icon">${d.icon}</span>
            <span class="small-meta">${d.label}</span>
            <strong class="kpi-value">${count}</strong>
            <span class="kpi-sub">${toApprove} do akceptacji</span>
          </button>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-head">
        <h3 style="margin:0;">Zadania do zatwierdzenia</h3>
        <button type="button" class="btn btn-ghost btn-sm" data-open-tab="sessions">Pokaż wszystkie →</button>
      </div>
      <div class="approval-list">
        ${pending.length ? pending.slice(0, 6).map((s) => `
          <div class="approval-row">
            <span class="approval-thumb">${s.mode === 'slideshow' ? '🖼' : '🎬'}</span>
            <div class="task-main">
              <strong>${escapeHtml(s.headline || s.title)}</strong>
              <span class="muted small-meta">${escapeHtml(getStatusLabel(getEffectiveStatus(s)))}</span>
            </div>
            <span class="badge">${s.departmentId === 'marketing' ? 'Marketing' : 'Content'}</span>
            <span class="muted small-meta">${timeAgo(s.createdAt)}</span>
            <button type="button" class="btn btn-sm" data-preview-session="${escapeHtml(s.id)}">Podgląd</button>
          </div>
        `).join('') : '<div class="muted small-meta">Brak zadań czekających na akceptację.</div>'}
      </div>
    </div>

    <div class="bottom-grid">
      <div class="card">
        <div class="card-head">
          <div>
            <div class="muted small-meta">Sprzedaż (ostatnie 30 dni)</div>
            <strong style="font-size:1.5rem;">48 230 zł</strong>
            <span class="ok-text small-meta">↑ +12.5%</span>
          </div>
        </div>
        <svg class="chart-svg" viewBox="0 0 420 130" preserveAspectRatio="none">
          <defs>
            <linearGradient id="areaG" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.55" />
              <stop offset="100%" stop-color="#7c3aed" stop-opacity="0.0" />
            </linearGradient>
          </defs>
          <path d="M0,105 C60,95 90,72 150,78 C210,84 250,42 310,48 C360,52 385,20 420,18 L420,130 L0,130 Z" fill="url(#areaG)" />
          <path d="M0,105 C60,95 90,72 150,78 C210,84 250,42 310,48 C360,52 385,20 420,18" fill="none" stroke="#8b5cf6" stroke-width="3" />
        </svg>
      </div>

      <div class="card">
        <h3 style="margin:0;">Szybkie akcje</h3>
        <div class="quick-actions">
          <button type="button" class="quick-btn" data-quick-task>✦ Nowe zadanie</button>
          <button type="button" class="quick-btn" data-open-dept="content">📁 Nowy projekt</button>
          <button type="button" class="quick-btn" data-open-dept="analytics">📊 Raport</button>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-open-dept]').forEach((b) => b.addEventListener('click', () => handlers.openDept(b.dataset.openDept)));
  container.querySelectorAll('[data-open-tab]').forEach((b) => b.addEventListener('click', () => handlers.openTab(b.dataset.openTab)));
  container.querySelectorAll('[data-quick-task]').forEach((b) => b.addEventListener('click', () => handlers.openTab('tasks')));
  container.querySelectorAll('[data-preview-session]').forEach((b) => {
    const s = sessions.find((x) => x.id === b.dataset.previewSession);
    b.addEventListener('click', () => s && handlers.openPreview(s));
  });
}

export function renderSessionsView(container, state, handlers) {
  const sessions = Array.isArray(state.db.sessions) ? state.db.sessions : [];
  container.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2 style="margin:0;">Sesje i akceptacje</h2>
        <span class="badge">${sessions.length}</span>
      </div>
      <div class="ready-list">
        ${sessions.length ? sessions.map((s) => {
          const st = getEffectiveStatus(s);
          const url = getStoriesUrl(s);
          return `
            <div class="ready-item">
              <div class="row-between">
                <div>
                  <strong>${escapeHtml(s.headline || s.title)}</strong>
                  <div class="muted small-meta">${escapeHtml(s.keywords || 'Brak słów kluczowych')}</div>
                </div>
                <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
              </div>
              <div class="btn-row">
                <button type="button" class="btn btn-primary btn-sm" data-preview-session="${escapeHtml(s.id)}">Podgląd w telefonie / Akceptacja</button>
                ${url ? `<a class="btn btn-sm" href="${escapeHtml(url)}" target="_blank">Otwórz wideo</a>` : ''}
              </div>
            </div>
          `;
        }).join('') : '<div class="muted small-meta">Brak sesji. Dodaj wideo lub pokaz slajdów w dziale Content.</div>'}
      </div>
    </div>
  `;

  container.querySelectorAll('[data-preview-session]').forEach((b) => {
    const s = sessions.find((x) => x.id === b.dataset.previewSession);
    b.addEventListener('click', () => s && handlers.openPreview(s));
  });
}
