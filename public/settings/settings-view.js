import { DEFAULT_MUSIC, escapeHtml, renderGrid3x3 } from '../core/ui-core.js';

function collectAllErrorLogs(db = {}, drafts = {}) {
  const serverLogs = (Array.isArray(db.errorLogs) ? db.errorLogs : []).map((e, i) => ({
    id: e.id || `srv-${i}`,
    at: e.at || '',
    source: e.source || 'Serwer',
    message: e.message || 'Nieznany błąd',
    kind: 'Serwer'
  }));
  const clientLogs = (Array.isArray(drafts.clientErrorLogs) ? drafts.clientErrorLogs : []).map((e, i) => ({
    id: e.id || `cli-${i}`,
    at: e.at || '',
    source: e.source || 'Klient',
    message: e.message || 'Nieznany błąd',
    kind: 'Klient'
  }));
  const workerLogs = (Array.isArray(db.workers) ? db.workers : [])
    .filter((w) => w.status === 'error')
    .map((w) => ({
      id: `worker-err-${w.id}`,
      at: w.lastReport?.at || '',
      source: `Worker: ${w.name || w.id}`,
      message: w.lastLog || 'Błąd workera',
      kind: 'Worker'
    }));

  const seen = new Set();
  return [...serverLogs, ...clientLogs, ...workerLogs]
    .filter((item) => {
      const k = `${item.kind}|${item.source}|${item.message}|${item.at}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export function renderSettingsView(container, store, actions = {}) {
  if (!container) return;
  const state = store.getState();
  const { db, drafts } = state;
  const integrations = db.integrations || {};
  const voices = actions.voices || {
    pl_female: { label: 'Polski (kobieta, naturalny)' },
    pl_male: { label: 'Polski (mężczyzna, reklama)' },
    pl_fast: { label: 'Polski (dynamiczny)' },
    pl_piper: { label: 'Polski (Piper HD — lokalnie)' },
    en_clear: { label: 'English (neutral)' }
  };

  const musicOptions = db.sessions?.[0]?.musicOptions?.length ? db.sessions[0].musicOptions : DEFAULT_MUSIC;
  const currentMusicUrl = drafts.musicUrl || musicOptions[0]?.url || DEFAULT_MUSIC[0].url;
  const layout = drafts.endSlideLayout || {
    title: { row: 0, col: 1 },
    price: { row: 1, col: 1 },
    cta: { row: 2, col: 1 }
  };

  const gridSlot = container.dataset.activeGridSlot || 'title';
  const gridWidget = renderGrid3x3(layout, (row, col) => store.setEndLayoutCell(gridSlot, row, col));
  const allErrors = collectAllErrorLogs(db, drafts);

  container.innerHTML = `
    <section class="panel settings-studiopro">
      <div class="panel-head">
        <div>
          <h2>Ustawienia StudioPro</h2>
          <p class="muted">Integracje, głos PL, muzyka tła i siatka 3×3 slajdu końcowego</p>
        </div>
      </div>

      <div class="settings-grid">
        <div class="card">
          <h3>Integracje reklamowe</h3>
          ${['googleAds', 'meta'].map((provider) => {
            const info = integrations[provider] || {};
            const title = provider === 'googleAds' ? 'Google Ads' : 'Meta Ads';
            return `
              <form class="integration-form" data-integration-form="${provider}">
                <div class="row-between">
                  <strong>${title}</strong>
                  <span class="status-pill ${info.connected ? 'status-published' : 'status-idle'}">${info.connected ? 'Połączono' : 'Rozłączono'}</span>
                </div>
                <input type="text" name="accountId" class="input" placeholder="ID konta" value="${escapeHtml(info.accountId || '')}" />
                <input type="password" name="apiKey" class="input" placeholder="Klucz API / token" />
                <div class="btn-row">
                  <button type="submit" class="btn btn-primary btn-sm">Zapisz</button>
                  ${info.connected ? `<button type="button" class="btn btn-ghost btn-sm" data-disconnect="${provider}">Rozłącz</button>` : ''}
                </div>
              </form>
            `;
          }).join('')}
        </div>

        <div class="card">
          <h3>Lektor (TTS) i muzyka</h3>
          <label class="field-label" for="voiceSelect">Głos</label>
          <select id="voiceSelect" class="input" data-voice-select>
            ${Object.entries(voices).map(([key, cfg]) => `<option value="${escapeHtml(key)}" ${drafts.voicePreset === key ? 'selected' : ''}>${escapeHtml(cfg.label || key)}</option>`).join('')}
          </select>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" data-tts-preview>Podgląd głosu PL</button>
          </div>
          <audio controls class="audio-preview" data-tts-audio hidden></audio>

          <label class="field-label" for="musicSelect">Muzyka w tle (3 darmowe utwory)</label>
          <select id="musicSelect" class="input" data-music-select>
            ${musicOptions.map((m) => `<option value="${escapeHtml(m.url)}" ${currentMusicUrl === m.url ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
          </select>
          <audio controls class="audio-preview" data-music-audio src="${escapeHtml(currentMusicUrl)}"></audio>
        </div>

        <div class="card">
          <h3>Slajd końcowy — siatka 3×3</h3>
          <p class="muted">Wybierz element i kliknij komórkę docelową</p>
          <div class="segmented" data-grid-slots>
            ${[['title', 'Tytuł (T)'], ['price', 'Cena (C)'], ['cta', 'CTA']]
              .map(([slot, label]) => `<button type="button" class="seg-btn ${gridSlot === slot ? 'is-active' : ''}" data-slot="${slot}">${label}</button>`)
              .join('')}
          </div>
          <div data-grid-mount>${gridWidget.html}</div>
          <div class="muted small-meta">
            T: r${layout.title.row + 1}c${layout.title.col + 1} ·
            C: r${layout.price.row + 1}c${layout.price.col + 1} ·
            CTA: r${layout.cta.row + 1}c${layout.cta.col + 1}
          </div>
        </div>
      </div>

      <div class="card logs-card">
        <div class="row-between">
          <h3>Dziennik błędów (${allErrors.length})</h3>
          <button type="button" class="btn btn-ghost btn-sm" data-clear-client-errors>Wyczyść logi klienta</button>
        </div>
        <ul class="log-list">
          ${
            allErrors.length
              ? allErrors.slice(0, 80).map((e) => `
                  <li>
                    <span class="badge">${escapeHtml(e.kind)}</span>
                    <strong>${escapeHtml(e.source)}</strong>
                    <span class="muted">${escapeHtml(e.message)}</span>
                    ${e.at ? `<span class="muted small-meta">(${escapeHtml(e.at.slice(0, 19).replace('T', ' '))})</span>` : ''}
                  </li>
                `).join('')
              : '<li class="muted">Brak zarejestrowanych błędów.</li>'
          }
        </ul>
      </div>
    </section>
  `;

  const gridMount = container.querySelector('[data-grid-mount]');
  if (gridMount) gridWidget.bind(gridMount);

  container.querySelectorAll('[data-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.dataset.activeGridSlot = btn.dataset.slot;
      renderSettingsView(container, store, actions);
    });
  });

  container.querySelector('[data-voice-select]')?.addEventListener('change', (e) => {
    store.updateDrafts({ voicePreset: e.target.value });
  });

  container.querySelector('[data-music-select]')?.addEventListener('change', (e) => {
    const nextUrl = e.target.value;
    store.updateDrafts({ musicUrl: nextUrl });
    const audio = container.querySelector('[data-music-audio]');
    if (audio) {
      audio.src = nextUrl;
      audio.load();
    }
  });

  container.querySelector('[data-tts-preview]')?.addEventListener('click', async () => {
    const audio = container.querySelector('[data-tts-audio]');
    const url = await actions.onPreviewTts?.({
      text: 'Sprawdź ofertę specjalną i zapisz ten materiał.',
      voice: store.getState().drafts.voicePreset || 'pl_female'
    });
    if (url && audio) {
      audio.src = url;
      audio.hidden = false;
      audio.play?.().catch(() => {});
    }
  });

  container.querySelectorAll('[data-integration-form]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const provider = form.dataset.integrationForm;
      const fd = new FormData(form);
      await actions.onConnectIntegration?.(provider, {
        accountId: String(fd.get('accountId') || '').trim(),
        apiKey: String(fd.get('apiKey') || '').trim()
      });
    });
  });

  container.querySelectorAll('[data-disconnect]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await actions.onDisconnectIntegration?.(btn.dataset.disconnect);
    });
  });

  container.querySelector('[data-clear-client-errors]')?.addEventListener('click', () => {
    actions.onClearClientErrors?.();
  });
}
