import { escapeHtml, renderGrid3x3 } from '../core/ui-core.js';

const DEFAULT_MUSIC = [
  { url: '/assets/music/track-1.wav', label: 'Utwór 1 — Spokojne tło (Free)' },
  { url: '/assets/music/track-2.wav', label: 'Utwór 2 — Dynamiczny bit (Free)' },
  { url: '/assets/music/track-3.wav', label: 'Utwór 3 — Lekki puls (Free)' }
];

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

  const musicOptions =
    db.sessions?.[0]?.musicOptions?.length ? db.sessions[0].musicOptions : DEFAULT_MUSIC;
  const layout = drafts.endSlideLayout || {
    title: { row: 0, col: 1 },
    price: { row: 1, col: 1 },
    cta: { row: 2, col: 1 }
  };

  const gridSlot = container.dataset.activeGridSlot || 'title';
  const gridWidget = renderGrid3x3(layout, (row, col) => {
    store.setEndLayoutCell(gridSlot, row, col);
  });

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
          ${['googleAds', 'meta']
            .map((provider) => {
              const info = integrations[provider] || {};
              const title = provider === 'googleAds' ? 'Google Ads' : 'Meta Ads';
              return `
                <form class="integration-form" data-integration-form="${provider}">
                  <div class="row-between">
                    <strong>${title}</strong>
                    <span class="status-pill ${info.connected ? 'status-published' : 'status-idle'}">
                      ${info.connected ? 'Połączono' : 'Rozłączono'}
                    </span>
                  </div>
                  <input
                    type="text"
                    name="accountId"
                    class="input"
                    placeholder="ID konta"
                    value="${escapeHtml(info.accountId || '')}"
                  />
                  <input
                    type="password"
                    name="apiKey"
                    class="input"
                    placeholder="Klucz API / token"
                  />
                  <div class="btn-row">
                    <button type="submit" class="btn btn-primary btn-sm">Zapisz</button>
                    ${
                      info.connected
                        ? `<button type="button" class="btn btn-ghost btn-sm" data-disconnect="${provider}">Rozłącz</button>`
                        : ''
                    }
                  </div>
                </form>
              `;
            })
            .join('')}
        </div>

        <div class="card">
          <h3>Lektor (TTS) i muzyka</h3>
          <label class="field-label" for="voiceSelect">Głos</label>
          <select id="voiceSelect" class="input" data-voice-select>
            ${Object.entries(voices)
              .map(
                ([key, cfg]) =>
                  `<option value="${escapeHtml(key)}" ${drafts.voicePreset === key ? 'selected' : ''}>${escapeHtml(cfg.label || key)}</option>`
              )
              .join('')}
          </select>
          <div class="btn-row">
            <button type="button" class="btn btn-sm" data-tts-preview>Podgląd głosu PL</button>
          </div>
          <audio controls class="audio-preview" data-tts-audio hidden></audio>

          <label class="field-label" for="musicSelect">Muzyka w tle (3 darmowe utwory)</label>
          <select id="musicSelect" class="input" data-music-select>
            ${musicOptions
              .map(
                (m) =>
                  `<option value="${escapeHtml(m.url)}" ${drafts.musicUrl === m.url ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="card">
          <h3>Slajd końcowy — siatka 3×3</h3>
          <p class="muted">Wybierz element i kliknij komórkę docelową</p>
          <div class="segmented" data-grid-slots>
            ${[
              ['title', 'Tytuł (T)'],
              ['price', 'Cena (C)'],
              ['cta', 'CTA']
            ]
              .map(
                ([slot, label]) => `
                  <button
                    type="button"
                    class="seg-btn ${gridSlot === slot ? 'is-active' : ''}"
                    data-slot="${slot}"
                  >${label}</button>
                `
              )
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
        <h3>Dziennik błędów</h3>
        <ul class="log-list">
          ${
            (db.errorLogs || []).length
              ? db.errorLogs
                  .slice(0, 15)
                  .map(
                    (e) => `
                      <li>
                        <strong>${escapeHtml(e.source || 'System')}</strong>
                        <span class="muted">${escapeHtml(e.message)}</span>
                      </li>
                    `
                  )
                  .join('')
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
    store.updateDrafts({ musicUrl: e.target.value });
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
}
