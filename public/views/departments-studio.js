import {
  escapeHtml,
  getEffectiveStatus,
  getFeedUrl,
  getStatusLabel,
  getStoriesUrl,
  normalizeLayout,
  renderGrid3x3
} from '../core/ui-core.js';

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
}

function getDeptInvoices(state) {
  if (Array.isArray(state.db?.invoices)) return state.db.invoices;
  if (Array.isArray(state.drafts?.invoices)) return state.drafts.invoices;
  return [];
}

function renderAccountingPanel(state, api, handlers) {
  const invoices = getDeptInvoices(state);
  const report = state.db?.departmentReports?.accounting || null;
  const totals = report?.totals || invoices.reduce(
    (acc, inv) => {
      const gross = Number(inv.gross) || 0;
      const net = Number(inv.net) || 0;
      const vat = Number(inv.vat) || 0;
      acc.gross += gross;
      acc.net += net;
      acc.vat += vat;
      if (inv.status === 'needs_attention' || inv.nipValid === false) acc.warnings += 1;
      return acc;
    },
    { net: 0, vat: 0, gross: 0, warnings: 0 }
  );

  return `
    <section class="card">
      <div class="card-head">
        <div>
          <h3 style="margin:0;">Księgowość • OCR i VAT</h3>
          <div class="muted small-meta">Faktur: ${invoices.length} • Uwagi: ${totals.warnings}</div>
        </div>
        <div class="btn-row">
          <a class="btn btn-sm" href="${escapeHtml(api.getInvoicesExportUrl('csv'))}" target="_blank" rel="noopener">CSV</a>
          <a class="btn btn-sm" href="${escapeHtml(api.getInvoicesExportUrl('json'))}" target="_blank" rel="noopener">JSON</a>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card kpi-blue">
          <span class="small-meta">Netto</span>
          <strong class="kpi-value">${Number(totals.net || 0).toFixed(2)}</strong>
        </div>
        <div class="kpi-card kpi-amber">
          <span class="small-meta">VAT</span>
          <strong class="kpi-value">${Number(totals.vat || 0).toFixed(2)}</strong>
        </div>
        <div class="kpi-card kpi-green">
          <span class="small-meta">Brutto</span>
          <strong class="kpi-value">${Number(totals.gross || 0).toFixed(2)}</strong>
        </div>
      </div>

      <form data-ocr-form class="panel">
        <label class="field-label">Tekst OCR / faktura (NIP, numer, kwota brutto, stawka VAT)</label>
        <textarea name="ocrText" class="input" rows="3" placeholder="FV/2027/01 NIP 5260250995 BRUTTO 1230.00 PLN 23%"></textarea>
        <div class="form-row-2">
          <div>
            <label class="field-label">Kontrahent</label>
            <input type="text" name="vendor" class="input" placeholder="Np. Firma Sp. z o.o." />
          </div>
          <div>
            <label class="field-label">Stawka VAT (%)</label>
            <select name="vatRate" class="input">
              <option value="23">23%</option>
              <option value="8">8%</option>
              <option value="5">5%</option>
              <option value="0">0%</option>
            </select>
          </div>
        </div>
        <div class="btn-row">
          <button type="submit" class="btn btn-primary btn-sm">Rozpoznaj i dodaj</button>
        </div>
      </form>

      <div class="ready-list">
        ${invoices.length ? invoices.map((inv) => `
          <div class="task-row invoice-card ${inv.status === 'needs_attention' || inv.nipValid === false ? 'is-warning' : ''}">
            <div>
              <strong>${escapeHtml(inv.number || 'FV')} • ${escapeHtml(inv.vendor || 'Kontrahent')}</strong>
              <div class="muted small-meta">
                NIP: ${escapeHtml(inv.nip || '—')} ${inv.nipValid === false ? '(błędny)' : ''} • VAT ${escapeHtml(String(inv.vatRate ?? 23))}% • ${formatDate(inv.issueDate || inv.createdAt)}
              </div>
            </div>
            <div class="btn-row">
              <span class="badge">${Number(inv.gross || 0).toFixed(2)} PLN</span>
              <button type="button" class="btn btn-ghost btn-sm" data-del-invoice="${escapeHtml(inv.id)}">×</button>
            </div>
          </div>
        `).join('') : '<div class="muted small-meta">Brak faktur.</div>'}
      </div>
    </section>
  `;
}

export function renderDepartmentsView(container, state, api, voices, handlers) {
  const deptId = state.selectedDepartmentId || 'content';
  const depts = Array.isArray(state.db?.departments) ? state.db.departments : [];
  const dept = depts.find((d) => d.id === deptId) || { id: deptId, name: deptId };
  const sessions = (Array.isArray(state.db?.sessions) ? state.db.sessions : [])
    .filter((s) => s.departmentId === deptId);
  const musicOptions = Array.isArray(state.db?.musicOptions) ? state.db.musicOptions : [];
  const voiceEntries = Object.entries(voices || {});
  const layout = normalizeLayout(state.drafts?.endSlideLayout);
  const grid = renderGrid3x3(layout, (row, col) => {
    handlers.setEndLayoutCell?.('title', row, col);
    handlers.rerender?.();
  });

  container.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2 style="margin:0;">${escapeHtml(dept.name)}</h2>
          <div class="muted small-meta">Dział • Sesje: ${sessions.length}</div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm" data-refresh-ana>Odśwież analitykę</button>
          <button type="button" class="btn btn-ghost btn-sm" data-go-tasks>Zadania Scrum</button>
        </div>
      </div>
    </section>

    ${deptId === 'accounting' ? renderAccountingPanel(state, api, handlers) : ''}

    ${deptId === 'content' ? `
      <div class="studio-layout">
        <div class="card">
          <h3 style="margin:0;">Studio wideo i pokazów slajdów</h3>
          <form data-video-form class="panel">
            <strong>Nowe wideo</strong>
            <input type="text" name="title" class="input" placeholder="Tytuł / nagłówek" />
            <input type="file" name="video" accept="video/*" class="input" required />
            <input type="file" name="endSlide" accept="image/*" class="input" />
            <div class="form-row-2">
              <input type="text" name="price" class="input" placeholder="Cena (np. 199 zł)" />
              <select name="voicePreset" class="input">
                ${voiceEntries.map(([k, v]) => `<option value="${escapeHtml(k)}">${escapeHtml(v?.label || k)}</option>`).join('')}
              </select>
            </div>
            <div class="checks-row">
              <label><input type="checkbox" name="subtitles" /> Napisy</label>
              <label><input type="checkbox" name="voiceover" /> Lektor</label>
              <label><input type="checkbox" name="musicEnabled" checked /> Muzyka</label>
            </div>
            <select name="musicUrl" class="input">
              ${musicOptions.map((m) => `<option value="${escapeHtml(m.url)}">${escapeHtml(m.label || m.url)}</option>`).join('')}
            </select>
            <button type="submit" class="btn btn-primary btn-sm">Uruchom wideo</button>
          </form>

          <form data-slideshow-form class="panel">
            <strong>Nowy pokaz slajdów</strong>
            <input type="text" name="title" class="input" placeholder="Tytuł pokazu" />
            <input type="file" name="photos" accept="image/*" multiple class="input" required />
            <button type="submit" class="btn btn-primary btn-sm">Uruchom pokaz</button>
          </form>
        </div>

        <div class="studio-preview-col card">
          <h3 style="margin:0;">Siatka planszy końcowej (3×3)</h3>
          <div class="muted small-meta">Kliknij komórkę, aby ustawić pozycję nagłówka (T).</div>
          ${grid.html}
        </div>
      </div>
    ` : ''}

    <section class="card">
      <h3 style="margin:0;">Sesje działu</h3>
      <div class="ready-list">
        ${sessions.length ? sessions.map((s) => {
          const st = getEffectiveStatus(s);
          const preview = getStoriesUrl(s) || getFeedUrl(s);
          return `
            <div class="approval-row">
              <div>
                <strong>${escapeHtml(s.headline || s.title || 'Sesja')}</strong>
                <div class="muted small-meta">${escapeHtml(s.mode || 'video')} • ${formatDate(s.createdAt)}</div>
              </div>
              <div class="btn-row">
                <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
                ${preview ? `<button type="button" class="btn btn-sm" data-open-preview="${escapeHtml(s.id)}">Podgląd</button>` : ''}
                ${st !== 'published' ? `<button type="button" class="btn btn-primary btn-sm" data-publish-session="${escapeHtml(s.id)}">Publikuj</button>` : ''}
              </div>
            </div>
          `;
        }).join('') : '<div class="muted small-meta">Brak sesji w tym dziale.</div>'}
      </div>
    </section>
  `;

  grid.bind(container);

  container.querySelector('[data-go-tasks]')?.addEventListener('click', () => handlers.openTab?.('tasks'));
  container.querySelector('[data-refresh-ana]')?.addEventListener('click', async () => {
    await handlers.refreshAnalytics?.();
  });

  container.querySelector('[data-video-form]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    fd.set('subtitles', String(Boolean(e.target.subtitles?.checked)));
    fd.set('voiceover', String(Boolean(e.target.voiceover?.checked)));
    fd.set('musicEnabled', String(Boolean(e.target.musicEnabled?.checked)));
    fd.set('endSlideLayout', JSON.stringify(state.drafts?.endSlideLayout || layout));
    await api.createVideoSession(fd);
    handlers.notify?.('Wysłano wideo do przetwarzania.');
    await handlers.refreshState?.();
  });

  container.querySelector('[data-slideshow-form]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    fd.set('endSlideLayout', JSON.stringify(state.drafts?.endSlideLayout || layout));
    await api.createSlideshowSession(fd);
    handlers.notify?.('Wysłano pokaz slajdów do przetwarzania.');
    await handlers.refreshState?.();
  });

  container.querySelectorAll('[data-open-preview]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = sessions.find((x) => x.id === btn.dataset.openPreview);
      if (s) handlers.openPreview?.(s);
    });
  });

  container.querySelectorAll('[data-publish-session]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await handlers.publishSession?.(btn.dataset.publishSession);
    });
  });

  container.querySelector('[data-ocr-form]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      ocrText: String(fd.get('ocrText') || '').trim(),
      vendor: String(fd.get('vendor') || '').trim(),
      vatRate: Number(fd.get('vatRate') || 23)
    };
    if (!payload.ocrText && !payload.vendor) return;
    if (typeof api.parseInvoiceOcr === 'function') {
      await api.parseInvoiceOcr(payload);
      handlers.notify?.('Dodano fakturę po OCR.');
      await handlers.refreshState?.();
    }
  });

  container.querySelectorAll('[data-del-invoice]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm('Usunąć tę fakturę?')) return;
      if (typeof api.deleteInvoice === 'function') {
        await api.deleteInvoice(btn.dataset.delInvoice);
        handlers.notify?.('Usunięto fakturę.');
        await handlers.refreshState?.();
      }
    });
  });
}
