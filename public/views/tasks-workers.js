import { escapeHtml } from '../core/ui-core.js';

const SCRUM_COLS = [
  { id: 'todo', label: 'Do zrobienia' },
  { id: 'in_progress', label: 'W toku' },
  { id: 'review', label: 'Weryfikacja' },
  { id: 'done', label: 'Gotowe' }
];

function getScrumTasks(state) {
  if (Array.isArray(state.db?.scrumTasks)) return state.db.scrumTasks;
  if (Array.isArray(state.drafts?.humanTasks)) return state.drafts.humanTasks;
  return [];
}

function getColorClass(color) {
  if (color === 'red') return 'scrum-card-red';
  if (color === 'yellow') return 'scrum-card-yellow';
  return 'scrum-card-green';
}

export function renderTasksView(container, state, api, handlers, mode = 'tasks') {
  if (mode === 'workers') {
    const workers = Array.isArray(state.db?.workers) ? state.db.workers : [];
    const logs = Array.isArray(state.db?.errorLogs) ? state.db.errorLogs : [];

    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <h2 style="margin:0;">Workery i kolejki</h2>
            <div class="muted small-meta">Aktywne procesy przetwarzania wideo, TTS i publikacji.</div>
          </div>
          <button type="button" class="btn btn-sm" data-refresh-workers>OdÅwieÅ¼</button>
        </div>
        <div class="ready-list">
          ${workers.length ? workers.map((w) => `
            <div class="task-row">
              <div>
                <strong>${escapeHtml(w.name || w.id || 'Worker')}</strong>
                <div class="muted small-meta">${escapeHtml(w.lastLog || 'Gotowy')}</div>
              </div>
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="badge">${Number(w.progress) || 0}%</span>
                <span class="status-pill status-${escapeHtml(w.status || 'working')}">${escapeHtml(w.status || 'working')}</span>
              </div>
            </div>
          `).join('') : '<div class="muted small-meta">Brak danych o workerach.</div>'}
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0;">Ostatnie bÅÄdy</h3>
        <div class="log-list">
          ${logs.length ? logs.slice(0, 15).map((l) => `
            <div class="scrum-note">
              <div style="white-space:pre-wrap;word-break:break-word;">${escapeHtml(l.message || String(l))}</div>
              <span class="muted small-meta">${escapeHtml((l.createdAt || '').slice(0, 16).replace('T', ' '))}</span>
            </div>
          `).join('') : '<div class="muted small-meta">Brak bÅÄdÃ³w.</div>'}
        </div>
      </div>
    `;

    container.querySelector('[data-refresh-workers]')?.addEventListener('click', () => handlers.refreshState?.());
    return;
  }

  const tasks = getScrumTasks(state);
  const q = String(state.searchQuery || '').trim().toLowerCase();
  const filtered = q
    ? tasks.filter((t) =>
        String(t.title || '').toLowerCase().includes(q) ||
        String(t.description || '').toLowerCase().includes(q)
      )
    : tasks;

  container.innerHTML = `
    <div class="card">
      <div class="tasks-head-actions">
        <div>
          <h2 style="margin:0;">Zadania Scrum</h2>
          <div class="muted small-meta">Razem: ${tasks.length}</div>
        </div>
      </div>

      <form class="form-row-2" data-add-task-form style="margin-top:6px;">
        <div>
          <label class="field-label">TytuÅ zadania</label>
          <input type="text" name="title" class="input" placeholder="Np. PrzygotowaÄ reels na piÄtek" required />
        </div>
        <div>
          <label class="field-label">Priorytet / kolor</label>
          <div style="display:flex;gap:8px;">
            <select name="color" class="input">
              <option value="green">Zielony (normalny)</option>
              <option value="yellow">Å»Ã³Åty (waÅ¼ne)</option>
              <option value="red">Czerwony (pilne)</option>
            </select>
            <button type="submit" class="btn btn-primary">Dodaj</button>
          </div>
        </div>
        <div style="grid-column:1 / -1;">
          <label class="field-label">Opis (opcjonalnie)</label>
          <input type="text" name="description" class="input" placeholder="KrÃ³tki kontekst lub link" />
        </div>
      </form>
    </div>

    <div class="scrum-grid">
      ${SCRUM_COLS.map((col) => {
        const items = filtered.filter((t) => (t.status || 'todo') === col.id);
        return `
          <div class="scrum-col">
            <div class="row-between">
              <strong>${escapeHtml(col.label)}</strong>
              <span class="badge">${items.length}</span>
            </div>
            <div class="scrum-col-body">
              ${items.length ? items.map((t) => `
                <article class="scrum-mini-card ${getColorClass(t.color)}" style="flex:none;">
                  <div class="scrum-mini-head">
                    <strong class="scrum-mini-title">${escapeHtml(t.title || 'Zadanie')}</strong>
                  </div>
                  ${t.description ? `<p class="muted small-meta scrum-mini-desc">${escapeHtml(t.description)}</p>` : ''}
                  <div class="scrum-mini-actions">
                    ${col.id !== 'done'
                      ? `<button type="button" class="btn btn-sm" data-move-task="${escapeHtml(t.id)}" data-to-status="done">Gotowe</button>`
                      : `<button type="button" class="btn btn-ghost btn-sm" data-move-task="${escapeHtml(t.id)}" data-to-status="todo">PrzywrÃ³Ä</button>`}
                    <button type="button" class="btn btn-ghost btn-sm" data-del-task="${escapeHtml(t.id)}">Ã</button>
                  </div>
                </article>
              `).join('') : '<div class="muted small-meta">Pusto</div>'}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  const saveTasks = async (nextTasks) => {
    if (typeof api.saveScrumTasks === 'function') {
      try {
        const updated = await api.saveScrumTasks(nextTasks);
        if (Array.isArray(updated)) {
          handlers.refreshState?.();
          return;
        }
      } catch {}
    }
    state.drafts.humanTasks = nextTasks;
    try {
      const raw = JSON.parse(localStorage.getItem('studiopro_pl_state_v3') || '{}');
      raw.humanTasks = nextTasks;
      localStorage.setItem('studiopro_pl_state_v3', JSON.stringify(raw));
    } catch {}
    handlers.rerender?.();
  };

  container.querySelector('[data-add-task-form]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const title = String(fd.get('title') || '').trim();
    if (!title) return;
    const newTask = {
      id: `task_${Date.now()}`,
      title,
      description: String(fd.get('description') || '').trim(),
      color: String(fd.get('color') || 'green'),
      status: 'todo',
      createdAt: new Date().toISOString()
    };
    const base = Array.isArray(state.db?.scrumTasks) && state.db.scrumTasks.length
      ? state.db.scrumTasks
      : (Array.isArray(state.drafts?.humanTasks) ? state.drafts.humanTasks : []);
    await saveTasks([newTask, ...base]);
  });

  container.querySelectorAll('[data-move-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.moveTask;
      const toStatus = btn.dataset.toStatus;
      const base = getScrumTasks(state);
      const next = base.map((t) => (t.id === id ? { ...t, status: toStatus } : t));
      await saveTasks(next);
    });
  });

  container.querySelectorAll('[data-del-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delTask;
      const base = getScrumTasks(state);
      const next = base.filter((t) => t.id !== id);
      await saveTasks(next);
    });
  });
}
