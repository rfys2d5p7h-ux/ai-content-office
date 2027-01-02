import { escapeHtml } from '../core/ui-core.js';

const SCRUM_COLS = [
  { id: 'todo', label: 'Nowe' },
  { id: 'in_progress', label: 'W toku' },
  { id: 'review', label: 'Akceptacja' },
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

function openTaskModal(task, onSave, onDelete) {
  const modal = document.querySelector('[data-modal]');
  const box = document.querySelector('[data-modal-box]');
  if (!modal || !box) return;

  const isNew = !task?.id;
  const history = Array.isArray(task?.history) ? task.history : [];

  box.innerHTML = `
    <div class="card-head">
      <h3 style="margin:0;">${isNew ? 'Nowe zadanie Scrum' : 'Szczegóły zadania'}</h3>
      <button type="button" class="btn btn-ghost btn-sm" data-close-modal>×</button>
    </div>
    <form data-task-form class="card" style="background:var(--surface-2);margin-top:10px;">
      <div>
        <label class="field-label">Nazwa zadania</label>
        <input type="text" name="title" class="input" required value="${escapeHtml(task?.title || '')}" placeholder="Np. Przygotować reels na piątek" />
      </div>
      <div>
        <label class="field-label">Opis</label>
        <textarea name="description" class="input" rows="3" placeholder="Kontekst, wymagania, linki...">${escapeHtml(task?.description || '')}</textarea>
      </div>
      <div class="form-row-2">
        <div>
          <label class="field-label">Kolor</label>
          <select name="color" class="input">
            <option value="green" ${(task?.color || 'green') === 'green' ? 'selected' : ''}>🟢 Zielony</option>
            <option value="yellow" ${task?.color === 'yellow' ? 'selected' : ''}>🟡 Żółty</option>
            <option value="red" ${task?.color === 'red' ? 'selected' : ''}>🔴 Czerwony</option>
          </select>
        </div>
        <div>
          <label class="field-label">Status</label>
          <select name="status" class="input">
            <option value="todo" ${(task?.status || 'todo') === 'todo' ? 'selected' : ''}>Nowe</option>
            <option value="in_progress" ${task?.status === 'in_progress' ? 'selected' : ''}>W toku</option>
            <option value="review" ${task?.status === 'review' ? 'selected' : ''}>Akceptacja</option>
            <option value="done" ${task?.status === 'done' ? 'selected' : ''}>Gotowe</option>
          </select>
        </div>
      </div>
      ${task?.kind === 'content_approval' ? `
        <div class="scrum-note">
          <div><strong>Powiązany materiał Content:</strong> ${escapeHtml(task.sessionId || '')}</div>
          ${task.previewUrl ? `<div class="small-meta"><a href="${escapeHtml(task.previewUrl)}" target="_blank" rel="noopener">Podgląd wideo</a></div>` : ''}
        </div>
      ` : ''}
      <div class="btn-row">
        <button type="submit" class="btn btn-primary btn-sm">${isNew ? 'Utwórz' : 'Zapisz zmiany'}</button>
        ${!isNew ? '<button type="button" class="btn btn-ghost btn-sm" data-modal-delete>Usuń</button>' : ''}
      </div>
    </form>
    ${history.length ? `
      <div class="card" style="background:var(--surface-2);margin-top:10px;">
        <strong>Historia zmian</strong>
        <div class="log-list">
          ${history.slice(0, 10).map((h) => `
            <div class="scrum-note">
              <span>${escapeHtml(h.action || 'zmiana')}</span>
              <span class="muted small-meta">${escapeHtml((h.at || '').slice(0, 16).replace('T', ' '))}</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;

  modal.classList.remove('hidden');
  const close = () => modal.classList.add('hidden');
  box.querySelector('[data-close-modal]')?.addEventListener('click', close);

  box.querySelector('[data-task-form]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await onSave({
      id: task?.id,
      kind: task?.kind || 'manual',
      sessionId: task?.sessionId || null,
      title: String(fd.get('title') || '').trim(),
      description: String(fd.get('description') || '').trim(),
      color: String(fd.get('color') || 'green'),
      status: String(fd.get('status') || 'todo')
    });
    close();
  });

  box.querySelector('[data-modal-delete]')?.addEventListener('click', async () => {
    if (!task?.id) return;
    if (!window.confirm('Na pewno usunąć to zadanie?')) return;
    await onDelete(task.id);
    close();
  });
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
          <button type="button" class="btn btn-sm" data-refresh-workers>Odśwież</button>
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
        <h3 style="margin:0;">Ostatnie błędy</h3>
        <div class="log-list">
          ${logs.length ? logs.slice(0, 15).map((l) => `
            <div class="scrum-note">
              <div style="white-space:pre-wrap;word-break:break-word;">${escapeHtml(l.message || String(l))}</div>
              <span class="muted small-meta">${escapeHtml((l.createdAt || '').slice(0, 16).replace('T', ' '))}</span>
            </div>
          `).join('') : '<div class="muted small-meta">Brak błędów.</div>'}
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
      <div class="card-head">
        <div>
          <h2 style="margin:0;">Zadania Scrum</h2>
          <div class="muted small-meta">Razem: ${tasks.length}</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-open-add-task>+ Dodaj</button>
      </div>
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
                    <span class="badge">${t.kind === 'content_approval' ? 'Content' : 'Zadanie'}</span>
                  </div>
                  ${t.description ? `<p class="muted small-meta scrum-mini-desc">${escapeHtml(t.description)}</p>` : ''}
                  <div class="scrum-mini-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-edit-task="${escapeHtml(t.id)}">Edytuj</button>
                    ${col.id !== 'done'
                      ? `<button type="button" class="btn btn-sm" data-move-task="${escapeHtml(t.id)}" data-to-status="done">Gotowe</button>`
                      : `<button type="button" class="btn btn-ghost btn-sm" data-move-task="${escapeHtml(t.id)}" data-to-status="todo">Nowe</button>`}
                    <button type="button" class="btn btn-ghost btn-sm" data-del-task="${escapeHtml(t.id)}">×</button>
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
        const res = await api.saveScrumTasks(nextTasks);
        if (Array.isArray(res?.tasks)) {
          handlers.refreshState?.();
          return;
        }
      } catch (err) {
        handlers.notify?.(`Błąd zapisu Scrum: ${err.message || 'spróbuj ponownie'}`);
      }
    }
    state.drafts.humanTasks = nextTasks;
    try {
      const raw = JSON.parse(localStorage.getItem('studiopro_pl_state_v3') || '{}');
      raw.humanTasks = nextTasks;
      localStorage.setItem('studiopro_pl_state_v3', JSON.stringify(raw));
    } catch {}
    handlers.rerender?.();
  };

  container.querySelector('[data-open-add-task]')?.addEventListener('click', () => {
    openTaskModal(null, async (payload) => {
      if (typeof api.createScrumTask === 'function') {
        try {
          await api.createScrumTask(payload);
          handlers.notify?.('Utworzono zadanie Scrum.');
          await handlers.refreshState?.();
          return;
        } catch (err) {
          handlers.notify?.(`Błąd tworzenia zadania: ${err.message || 'spróbuj ponownie'}`);
        }
      }
      const newTask = {
        ...payload,
        id: `task_${Date.now()}`,
        createdAt: new Date().toISOString(),
        history: [{ at: new Date().toISOString(), action: 'created' }]
      };
      await saveTasks([newTask, ...getScrumTasks(state)]);
    });
  });

  container.querySelectorAll('[data-edit-task]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const task = getScrumTasks(state).find((t) => t.id === btn.dataset.editTask);
      if (!task) return;
      openTaskModal(
        task,
        async (payload) => {
          if (typeof api.patchScrumTask === 'function') {
            try {
              await api.patchScrumTask(task.id, payload);
              handlers.notify?.('Zapisano zmiany zadania.');
              await handlers.refreshState?.();
              return;
            } catch (err) {
              handlers.notify?.(`Błąd edycji zadania: ${err.message || 'spróbuj ponownie'}`);
            }
          }
          const next = getScrumTasks(state).map((t) => (t.id === task.id ? { ...t, ...payload } : t));
          await saveTasks(next);
        },
        async (id) => {
          if (typeof api.deleteScrumTask === 'function') {
            try {
              await api.deleteScrumTask(id);
              handlers.notify?.('Usunięto zadanie.');
              await handlers.refreshState?.();
              return;
            } catch (err) {
              handlers.notify?.(`Błąd usuwania: ${err.message || 'spróbuj ponownie'}`);
            }
          }
          await saveTasks(getScrumTasks(state).filter((t) => t.id !== id));
        }
      );
    });
  });

  container.querySelectorAll('[data-move-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.moveTask;
      const toStatus = btn.dataset.toStatus;
      if (typeof api.patchScrumTask === 'function') {
        try {
          await api.patchScrumTask(id, { status: toStatus });
          await handlers.refreshState?.();
          return;
        } catch {}
      }
      const next = getScrumTasks(state).map((t) => (t.id === id ? { ...t, status: toStatus } : t));
      await saveTasks(next);
    });
  });

  container.querySelectorAll('[data-del-task]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm('Na pewno usunąć to zadanie?')) return;
      const id = btn.dataset.delTask;
      if (typeof api.deleteScrumTask === 'function') {
        try {
          await api.deleteScrumTask(id);
          handlers.notify?.('Usunięto zadanie.');
          await handlers.refreshState?.();
          return;
        } catch (err) {
          handlers.notify?.(`Błąd usuwania: ${err.message || 'spróbuj ponownie'}`);
        }
      }
      await saveTasks(getScrumTasks(state).filter((t) => t.id !== id));
    });
  });
}
