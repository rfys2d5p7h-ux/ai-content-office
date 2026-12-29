import { escapeHtml, formatWorkerLabel, getTasksQueue, STATUS_LABELS } from '../core/ui-core.js';

export function renderTasksView(container, store, actions = {}) {
  if (!container) return;
  const state = store.getState();
  const { db, drafts } = state;
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const { workerTasks, sessionTasks } = getTasksQueue(db);

  const filter = drafts.taskFilter || 'all';
  const query = String(drafts.searchQuery || '').trim().toLowerCase();

  const matches = (item) => {
    const statusOk = filter === 'all' || item.status === filter;
    const textOk =
      !query ||
      item.title.toLowerCase().includes(query) ||
      String(item.log || '').toLowerCase().includes(query);
    return statusOk && textOk;
  };

  const filteredWorkers = workerTasks.filter(matches);
  const filteredSessions = sessionTasks.filter(matches);

  const deptMap = Object.fromEntries(departments.map((d) => [d.id, d.name]));

  container.innerHTML = `
    <section class="panel tasks-dashboard">
      <div class="panel-head">
        <div>
          <h2>Zadania</h2>
          <p class="muted">Kolejka działów i aktywnych sesji (bez nazwisk)</p>
        </div>
        <div class="tasks-controls">
          <input
            type="search"
            class="input tasks-search"
            placeholder="Szukaj zadania lub działu..."
            value="${escapeHtml(drafts.searchQuery || '')}"
            data-task-search
          />
          <div class="segmented" role="tablist" aria-label="Filtr statusów zadań">
            ${[
              ['all', 'Wszystkie'],
              ['working', 'W toku'],
              ['pending_approval', 'Akceptacja'],
              ['error', 'Błędy']
            ]
              .map(
                ([key, label]) => `
                  <button
                    type="button"
                    class="seg-btn ${filter === key ? 'is-active' : ''}"
                    data-task-filter="${key}"
                  >${label}</button>
                `
              )
              .join('')}
          </div>
        </div>
      </div>

      <div class="tasks-grid">
        <div class="card">
          <div class="card-head">
            <h3>Stanowiska działów</h3>
            <span class="badge">${filteredWorkers.length}</span>
          </div>
          <ul class="task-list">
            ${
              filteredWorkers.length
                ? filteredWorkers
                    .map(
                      (t) => `
                        <li class="task-row" data-status="${escapeHtml(t.status)}">
                          <div class="task-main">
                            <strong>${escapeHtml(t.title)}</strong>
                            <span class="muted">${escapeHtml(t.log)}</span>
                          </div>
                          <div class="task-meta">
                            <span class="status-pill status-${escapeHtml(t.status)}">${escapeHtml(STATUS_LABELS[t.status] || t.status)}</span>
                            <div class="progress-bar"><span style="width:${Math.max(0, Math.min(100, t.progress))}%"></span></div>
                          </div>
                        </li>
                      `
                    )
                    .join('')
                : '<li class="muted">Brak zadań spełniających filtr.</li>'
            }
          </ul>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>Sesje w kolejce</h3>
            <span class="badge">${filteredSessions.length}</span>
          </div>
          <ul class="task-list">
            ${
              filteredSessions.length
                ? filteredSessions
                    .map(
                      (s) => `
                        <li class="task-row" data-status="${escapeHtml(s.status)}">
                          <div class="task-main">
                            <strong>${escapeHtml(s.title)}</strong>
                            <span class="muted">${escapeHtml(deptMap[s.departmentId] || 'Tworzenie treści')} • ${escapeHtml(s.log)}</span>
                          </div>
                          <div class="task-actions">
                            <button
                              type="button"
                              class="btn btn-sm"
                              data-open-session="${escapeHtml(s.sessionId)}"
                            >Otwórz</button>
                          </div>
                        </li>
                      `
                    )
                    .join('')
                : '<li class="muted">Wszystkie sesje są opublikowane lub odfiltrowane.</li>'
            }
          </ul>
        </div>
      </div>

      <div class="card task-custom-card">
        <h3>Szybkie zadanie własne</h3>
        <form class="task-custom-form" data-custom-task-form>
          <select name="workerId" class="input">
            ${(db.workers || [])
              .map(
                (w) =>
                  `<option value="${escapeHtml(w.id)}">${escapeHtml(formatWorkerLabel(w, departments))}</option>`
              )
              .join('')}
          </select>
          <input type="text" name="title" class="input" placeholder="Np. Audyt kampanii PL" required />
          <input type="text" name="note" class="input" placeholder="Uwagi (opcjonalnie)" />
          <button type="submit" class="btn btn-primary">Wyślij</button>
        </form>
      </div>
    </section>
  `;

  const searchInput = container.querySelector('[data-task-search]');
  searchInput?.addEventListener('input', (e) => {
    store.updateDrafts({ searchQuery: e.target.value });
  });

  container.querySelectorAll('[data-task-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.updateDrafts({ taskFilter: btn.dataset.taskFilter });
    });
  });

  container.querySelectorAll('[data-open-session]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setSession(btn.dataset.openSession);
      store.setTab('sessions');
      actions.onOpenSession?.(btn.dataset.openSession);
    });
  });

  const form = container.querySelector('[data-custom-task-form]');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      workerId: fd.get('workerId'),
      title: String(fd.get('title') || '').trim(),
      note: String(fd.get('note') || '').trim()
    };
    if (!payload.title) return;
    await actions.onCreateCustomTask?.(payload);
    form.reset();
  });
}
