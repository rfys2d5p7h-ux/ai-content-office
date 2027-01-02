import {
  escapeHtml,
  getEffectiveStatus,
  getStatusLabel,
  getStoriesUrl
} from '../core/ui-core.js';

let dashboardScrumTab = 'todo';

function formatTodayPl() {
  try {
    return new Intl.DateTimeFormat('pl-PL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString('pl-PL');
  }
}

function getScrumColorClass(color) {
  if (color === 'red') return 'scrum-card-red';
  if (color === 'yellow') return 'scrum-card-yellow';
  return 'scrum-card-green';
}

function getScrumItems(state) {
  const serverTasks = Array.isArray(state.db?.scrumTasks) ? state.db.scrumTasks : null;
  if (serverTasks) return serverTasks;
  return Array.isArray(state.drafts?.humanTasks) ? state.drafts.humanTasks : [];
}

function isTaskDone(task) {
  return task?.status === 'done' || task?.status === 'gotowe';
}

export function renderDashboardView(container, state, handlers) {
  const { db } = state;
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const invoices = Array.isArray(db.invoices) ? db.invoices : [];
  const pending = sessions.filter((s) => ['pending_approval', 'processing', 'rework'].includes(getEffectiveStatus(s)));

  const scrumItems = getScrumItems(state);
  const newTasks = scrumItems.filter((t) => !isTaskDone(t));
  const doneTasks = scrumItems.filter((t) => isTaskDone(t));
  const visibleTasks = dashboardScrumTab === 'done' ? doneTasks : newTasks;

  const deptMeta = [
    { id: 'content', label: 'Content', icon: 'â¶', cls: 'kpi-purple' },
    { id: 'marketing', label: 'Marketing', icon: 'ð¢', cls: 'kpi-green' },
    { id: 'analytics', label: 'Analiza', icon: 'ð', cls: 'kpi-blue' },
    { id: 'accounting', label: 'KsiÄgowoÅÄ', icon: 'ð§¾', cls: 'kpi-amber' }
  ];

  container.innerHTML = `
    <div class="hero-row">
      <div>
        <div class="hero-title-row">
          <h1 style="margin:0;">CzeÅÄ, Vlad!</h1>
          <span class="badge hero-date">${escapeHtml(formatTodayPl())}</span>
        </div>
        <p class="muted" style="margin:4px 0 0;">Oto, co dzieje siÄ w Twojej firmie.</p>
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
              : invoices.length;
        const toApprove = d.id === 'content'
          ? pending.length
          : d.id === 'marketing'
            ? sessions.filter((s) => getEffectiveStatus(s) === 'approved_unpublished').length
            : d.id === 'accounting'
              ? invoices.filter((inv) => inv.status === 'needs_attention').length
              : 0;
        const subLabel = d.id === 'accounting' ? 'wymaga uwagi' : 'do akceptacji';
        return `
          <button type="button" class="kpi-card ${d.cls}" data-open-dept="${d.id}">
            <span class="kpi-icon">${d.icon}</span>
            <span class="small-meta">${d.label}</span>
            <strong class="kpi-value">${count}</strong>
            <span class="kpi-sub">${toApprove} ${subLabel}</span>
          </button>
        `;
      }).join('')}
    </div>

    <div class="card scrum-dashboard-card">
      <div class="card-head">
        <div class="row-inline" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h3 style="margin:0;">Zadania Scrum</h3>
          <button type="button" class="btn btn-primary btn-sm" data-quick-task>Dodaj</button>
        </div>
        <div class="segmented" role="tablist" aria-label="Status zadaÅ Scrum">
          <button
            type="button"
            class="seg-btn ${dashboardScrumTab === 'todo' ? 'is-active' : ''}"
            data-scrum-tab="todo"
            role="tab"
            aria-selected="${dashboardScrumTab === 'todo'}"
          >
            Nowe (${newTasks.length})
          </button>
          <button
            type="button"
            class="seg-btn ${dashboardScrumTab === 'done' ? 'is-active' : ''}"
            data-scrum-tab="done"
            role="tab"
            aria-selected="${dashboardScrumTab === 'done'}"
          >
            Gotowe (${doneTasks.length})
          </button>
        </div>
      </div>

      <div class="scrum-hscroll">
        ${visibleTasks.length ? visibleTasks.map((t) => {
          const isContent = t.kind === 'content' && t.sessionId;
          const colorCls = getScrumColorClass(t.color);
          return `
            <article class="scrum-mini-card ${colorCls}" data-scrum-card="${escapeHtml(t.id)}">
              <div class="scrum-mini-head">
                <strong class="scrum-mini-title">${escapeHtml(t.title || t.headline || 'Zadanie')}</strong>
                ${isContent ? '<span class="badge">Content</span>' : ''}
              </div>
              ${t.description ? `<p class="muted small-meta scrum-mini-desc">${escapeHtml(t.description)}</p>` : ''}
              <div class="scrum-mini-actions">
                ${isContent
                  ? `<button type="button" class="btn btn-sm" data-open-scrum-session="${escapeHtml(t.sessionId)}">PodglÄd</button>`
                  : `<button type="button" class="btn btn-sm" data-open-tab="tasks">OtwÃ³rz</button>`}
              </div>
            </article>
          `;
        }).join('') : `<div class="muted small-meta">${dashboardScrumTab === 'done' ? 'Brak gotowych zadaÅ.' : 'Brak nowych zadaÅ.'}</div>`}
      </div>
    </div>

    <div class="bottom-grid">
      <div class="card">
        <div class="card-head">
          <div>
            <div class="muted small-meta">SprzedaÅ¼ (ostatnie 30 dni)</div>
            <strong style="font-size:1.5rem;">0 zÅ</strong>
          </div>
        </div>
        <svg class="chart-svg" viewBox="0 0 420 130" preserveAspectRatio="none">
          <line x1="0" y1="110" x2="420" y2="110" stroke="rgba(255,255,255,0.2)" stroke-width="2" />
        </svg>
      </div>

      <div class="card">
        <h3 style="margin:0;">Szybkie akcje</h3>
        <div class="quick-actions">
          <button type="button" class="quick-btn" data-quick-task>â¦ Nowe zadanie</button>
          <button type="button" class="quick-btn" data-open-dept="content">ð Nowy projekt</button>
          <button type="button" class="quick-btn" data-open-dept="analytics">ð Raport</button>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-open-dept]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.openDept(b.dataset.openDept);
    });
  });

  container.querySelectorAll('[data-open-tab]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.openTab(b.dataset.openTab);
    });
  });

  container.querySelectorAll('[data-quick-task]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.openTab('tasks');
    });
  });

  container.querySelectorAll('[data-scrum-tab]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      dashboardScrumTab = b.dataset.scrumTab === 'done' ? 'done' : 'todo';
      renderDashboardView(container, state, handlers);
    });
  });

  container.querySelectorAll('[data-open-scrum-session]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const s = sessions.find((x) => x.id === b.dataset.openScrumSession);
      if (s) handlers.openPreview(s);
    });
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
                  <div class="muted small-meta">${escapeHtml(s.keywords || 'Brak sÅÃ³w kluczowych')}</div>
                </div>
                <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
              </div>
              <div class="btn-row">
                <button type="button" class="btn btn-primary btn-sm" data-preview-session="${escapeHtml(s.id)}">PodglÄd w telefonie / Akceptacja</button>
                ${url ? `<a class="btn btn-sm" href="${escapeHtml(url)}" target="_blank">OtwÃ³rz wideo</a>` : ''}
              </div>
            </div>
          `;
        }).join('') : '<div class="muted small-meta">Brak sesji. Dodaj wideo lub pokaz slajdÃ³w w dziale Content.</div>'}
      </div>
    </div>
  `;

  container.querySelectorAll('[data-preview-session]').forEach((b) => {
    const s = sessions.find((x) => x.id === b.dataset.previewSession);
    b.addEventListener('click', () => s && handlers.openPreview(s));
  });
}
