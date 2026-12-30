import { escapeHtml } from '../core/ui-core.js';

const COLUMNS = [
  { id: 'todo', title: 'Do zrobienia' },
  { id: 'doing', title: 'W toku' },
  { id: 'done', title: 'Gotowe' }
];

let showAddForm = false;

function renderBoardHtml(tasks, query) {
  const filtered = query
    ? tasks.filter(
        (t) =>
          String(t.title || '').toLowerCase().includes(query) ||
          String(t.assignee || '').toLowerCase().includes(query)
      )
    : tasks;

  return `
    <div class="scrum-grid">
      ${COLUMNS.map((col) => {
        const items = filtered.filter((t) => t.status === col.id);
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
                        (t) => `
                          <div class="scrum-note">
                            <div class="task-main">
                              <strong>${escapeHtml(t.title)}</strong>
                              ${t.assignee ? `<span class="muted small-meta">${escapeHtml(t.assignee)}</span>` : ''}
                            </div>
                            <div class="scrum-note-actions">
                              ${col.id !== 'todo' ? `<button type="button" class="btn btn-sm" data-move="${escapeHtml(t.id)}" data-status="todo">←</button>` : ''}
                              ${col.id !== 'doing' ? `<button type="button" class="btn btn-sm" data-move="${escapeHtml(t.id)}" data-status="doing">W toku</button>` : ''}
                              ${col.id !== 'done' ? `<button type="button" class="btn btn-sm btn-primary" data-move="${escapeHtml(t.id)}" data-status="done">✓</button>` : ''}
                              <button type="button" class="btn btn-ghost btn-sm" data-del="${escapeHtml(t.id)}">✕</button>
                            </div>
                          </div>
                        `
                      )
                      .join('')
                  : '<div class="muted small-meta">Brak zadań</div>'
              }
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderTasksView(container, store) {
  if (!container) return;
  const state = store.getState();
  const tasks = Array.isArray(state.drafts.humanTasks) ? state.drafts.humanTasks : [];
  const query = String(state.drafts.searchQuery || '').trim().toLowerCase();

  container.innerHTML = `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Zadania Scrum (notatki)</h2>
          <p class="muted">Sprawy dla ludzi — niezależne od działów AI</p>
        </div>
        <div class="tasks-head-actions">
          <input
            type="search"
            class="input tasks-search"
            placeholder="Szukaj notatki lub osoby..."
            value="${escapeHtml(state.drafts.searchQuery || '')}"
            data-human-search
          />
          <button type="button" class="btn btn-primary" data-toggle-human-form>
            ${showAddForm ? 'Zamknij' : '+ Dodaj zadanie'}
          </button>
        </div>
      </div>

      ${
        showAddForm
          ? `
            <form class="card human-task-form" data-human-form>
              <div class="human-form-row">
                <input type="text" name="title" class="input" placeholder="Np. Przygotować raport do banku" required />
                <input type="text" name="assignee" class="input" placeholder="Kto (opcjonalnie)" />
                <button type="submit" class="btn btn-primary">Zapisz</button>
              </div>
            </form>
          `
          : ''
      }

      <div data-scrum-board>${renderBoardHtml(tasks, query)}</div>
    </section>
  `;

  const bindBoardEvents = () => {
    container.querySelectorAll('[data-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.moveHumanTask(btn.dataset.move, btn.dataset.status);
      });
    });
    container.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.removeHumanTask(btn.dataset.del);
      });
    });
  };

  bindBoardEvents();

  container.querySelector('[data-toggle-human-form]')?.addEventListener('click', () => {
    showAddForm = !showAddForm;
    renderTasksView(container, store);
  });

  container.querySelector('[data-human-search]')?.addEventListener('input', (e) => {
    const val = e.target.value;
    store.updateDrafts({ searchQuery: val });
    const board = container.querySelector('[data-scrum-board]');
    if (board) {
      const latestTasks = Array.isArray(store.getState().drafts.humanTasks) ? store.getState().drafts.humanTasks : [];
      board.innerHTML = renderBoardHtml(latestTasks, val.trim().toLowerCase());
      bindBoardEvents();
    }
  });

  container.querySelector('[data-human-form]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    store.addHumanTask(fd.get('title'), fd.get('assignee'));
    showAddForm = false;
    renderTasksView(container, store);
  });
}
