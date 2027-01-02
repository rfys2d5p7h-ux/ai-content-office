import { escapeHtml } from '../core/ui-core.js';

function getDefaultVoice(state, voices) {
  const saved = state.db?.settings?.defaultVoice || {};
  const keys = Object.keys(voices || {});
  const voiceId = saved.voiceId || state.drafts?.voicePreset || keys[0] || 'pl_female';
  return {
    voiceId,
    provider: saved.provider || 'edge_tts',
    stability: Number(saved.stability ?? 0.65),
    similarityBoost: Number(saved.similarityBoost ?? 0.8),
    speed: Number(saved.speed ?? 1.0)
  };
}

function getIntegrations(state) {
  const saved = state.db?.settings?.integrations || {};
  const metaConnected = Boolean(saved.metaConnected);
  return {
    metaConnected,
    instagramConnected: Boolean(saved.instagramConnected ?? metaConnected),
    facebookConnected: Boolean(saved.facebookConnected ?? metaConnected),
    metaPageName: saved.metaPageName || '',
    metaAccountId: saved.metaAccountId || '',
    openaiConnected: Boolean(saved.openaiConnected),
    openaiModel: saved.openaiModel || 'gpt-4o-mini',
    elevenlabsConnected: Boolean(saved.elevenlabsConnected),
    webhookUrl: saved.webhookUrl || ''
  };
}

function getAccountingSettings(state) {
  const saved = state.db?.settings?.accounting || {};
  return {
    companyName: saved.companyName || '',
    nip: saved.nip || '',
    currency: saved.currency || 'PLN',
    vatRate: Number(saved.vatRate ?? 23),
    autoFlagInvoices: saved.autoFlagInvoices !== false
  };
}

function applySettingsToStore(store, state, nextSettings) {
  const mergedDb = {
    ...(state.db || {}),
    settings: nextSettings
  };
  if (typeof store.setDb === 'function') {
    store.setDb(mergedDb);
  }
}

export function renderSettingsView(container, state, api, store, voices, handlers) {
  const dv = getDefaultVoice(state, voices);
  const integ = getIntegrations(state);
  const acc = getAccountingSettings(state);
  const voiceEntries = Object.entries(voices || {});
  const metaBadge = (integ.instagramConnected || integ.facebookConnected || integ.metaConnected)
    ? 'Meta OK'
    : 'Brak API';

  container.innerHTML = `
    <div class="card">
      <div class="card-head">
        <div>
          <h2 style="margin:0;">Ustawienia</h2>
          <div class="muted small-meta">Głos domyślny, integracje API oraz konfiguracja księgowości.</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-reset-drafts>Wyczyść lokalne szkice</button>
      </div>
    </div>

    <details class="settings-accordion" open>
      <summary>
        <span>Głos domyślny (TTS / Lektor)</span>
        <span class="badge">${escapeHtml(dv.voiceId)}</span>
      </summary>
      <div class="settings-accordion-body">
        <form data-voice-settings-form class="card" style="background:var(--surface-2);">
          <div class="form-row-2">
            <div>
              <label class="field-label">Głos</label>
              <select name="voiceId" class="input">
                ${voiceEntries.length
                  ? voiceEntries.map(([k, v]) => `<option value="${escapeHtml(k)}" ${dv.voiceId === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`).join('')
                  : `<option value="${escapeHtml(dv.voiceId)}" selected>${escapeHtml(dv.voiceId)}</option>`}
              </select>
            </div>
            <div>
              <label class="field-label">Silnik / Provider</label>
              <select name="provider" class="input">
                <option value="edge_tts" ${dv.provider === 'edge_tts' ? 'selected' : ''}>Edge TTS</option>
                <option value="elevenlabs" ${dv.provider === 'elevenlabs' ? 'selected' : ''}>ElevenLabs</option>
                <option value="openai_tts" ${dv.provider === 'openai_tts' ? 'selected' : ''}>OpenAI TTS</option>
              </select>
            </div>
          </div>

          <div class="form-row-2">
            <div>
              <label class="field-label">Tempo mowy: <span data-speed-val>${dv.speed.toFixed(2)}</span>x</label>
              <input type="range" name="speed" min="0.7" max="1.4" step="0.05" value="${dv.speed}" style="width:100%;" />
            </div>
            <div>
              <label class="field-label">Stabilność: <span data-stab-val>${dv.stability.toFixed(2)}</span></label>
              <input type="range" name="stability" min="0" max="1" step="0.05" value="${dv.stability}" style="width:100%;" />
            </div>
          </div>

          <div>
            <label class="field-label">Podobieństwo (similarity): <span data-sim-val>${dv.similarityBoost.toFixed(2)}</span></label>
            <input type="range" name="similarityBoost" min="0" max="1" step="0.05" value="${dv.similarityBoost}" style="width:100%;" />
          </div>

          <div class="btn-row">
            <button type="submit" class="btn btn-primary btn-sm">Zapisz głos domyślny</button>
          </div>
        </form>
      </div>
    </details>

    <details class="settings-accordion">
      <summary>
        <span>Integracje (Meta, Instagram, Facebook, OpenAI, ElevenLabs, Webhook)</span>
        <span class="badge">${metaBadge}</span>
      </summary>
      <div class="settings-accordion-body">
        <form data-integrations-form class="card" style="background:var(--surface-2);">
          <div class="form-row-2">
            <div>
              <label class="field-label">Nazwa strony Meta / FB</label>
              <input type="text" name="metaPageName" class="input" value="${escapeHtml(integ.metaPageName)}" placeholder="Np. StudioPro PL" />
            </div>
            <div>
              <label class="field-label">ID konta reklamowego / IG</label>
              <input type="text" name="metaAccountId" class="input" value="${escapeHtml(integ.metaAccountId)}" placeholder="act_123456789" />
            </div>
          </div>

          <div class="form-row-2">
            <div>
              <label class="field-label">Model OpenAI</label>
              <input type="text" name="openaiModel" class="input" value="${escapeHtml(integ.openaiModel)}" placeholder="gpt-4o-mini" />
            </div>
            <div>
              <label class="field-label">Webhook URL</label>
              <input type="url" name="webhookUrl" class="input" value="${escapeHtml(integ.webhookUrl)}" placeholder="https://..." />
            </div>
          </div>

          <div class="checks-row">
            <label><input type="checkbox" name="instagramConnected" ${integ.instagramConnected ? 'checked' : ''} /> Instagram API aktywne</label>
            <label><input type="checkbox" name="facebookConnected" ${integ.facebookConnected ? 'checked' : ''} /> Facebook API aktywne</label>
            <label><input type="checkbox" name="metaConnected" ${integ.metaConnected ? 'checked' : ''} /> Meta API (ogólne)</label>
            <label><input type="checkbox" name="openaiConnected" ${integ.openaiConnected ? 'checked' : ''} /> OpenAI aktywne</label>
            <label><input type="checkbox" name="elevenlabsConnected" ${integ.elevenlabsConnected ? 'checked' : ''} /> ElevenLabs aktywne</label>
          </div>

          <div class="btn-row">
            <button type="submit" class="btn btn-primary btn-sm">Zapisz integracje</button>
          </div>
        </form>
      </div>
    </details>

    <details class="settings-accordion">
      <summary>
        <span>Księgowość i faktury</span>
        <span class="badge">${escapeHtml(acc.currency)} · VAT ${escapeHtml(String(acc.vatRate))}%</span>
      </summary>
      <div class="settings-accordion-body">
        <form data-accounting-form class="card" style="background:var(--surface-2);">
          <div class="form-row-2">
            <div>
              <label class="field-label">Nazwa firmy</label>
              <input type="text" name="companyName" class="input" value="${escapeHtml(acc.companyName)}" placeholder="StudioPro Sp. z o.o." />
            </div>
            <div>
              <label class="field-label">NIP</label>
              <input type="text" name="nip" class="input" value="${escapeHtml(acc.nip)}" placeholder="1234567890" />
            </div>
          </div>

          <div class="form-row-2">
            <div>
              <label class="field-label">Waluta</label>
              <select name="currency" class="input">
                <option value="PLN" ${acc.currency === 'PLN' ? 'selected' : ''}>PLN</option>
                <option value="EUR" ${acc.currency === 'EUR' ? 'selected' : ''}>EUR</option>
                <option value="USD" ${acc.currency === 'USD' ? 'selected' : ''}>USD</option>
              </select>
            </div>
            <div>
              <label class="field-label">Stawka VAT (%)</label>
              <input type="number" name="vatRate" min="0" max="100" class="input" value="${escapeHtml(String(acc.vatRate))}" />
            </div>
          </div>

          <div class="checks-row">
            <label><input type="checkbox" name="autoFlagInvoices" ${acc.autoFlagInvoices ? 'checked' : ''} /> Oznaczaj faktury wymagające uwagi</label>
          </div>

          <div class="btn-row">
            <button type="submit" class="btn btn-primary btn-sm">Zapisz ustawienia księgowości</button>
          </div>
        </form>
      </div>
    </details>
  `;

  const voiceForm = container.querySelector('[data-voice-settings-form]');
  if (voiceForm) {
    const bindRange = (name, sel) => {
      const inp = voiceForm.querySelector(`[name="${name}"]`);
      const out = voiceForm.querySelector(sel);
      inp?.addEventListener('input', () => {
        if (out) out.textContent = Number(inp.value).toFixed(2);
      });
    };
    bindRange('speed', '[data-speed-val]');
    bindRange('stability', '[data-stab-val]');
    bindRange('similarityBoost', '[data-sim-val]');

    voiceForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(voiceForm);
      const defaultVoice = {
        voiceId: String(fd.get('voiceId') || 'pl_female'),
        provider: String(fd.get('provider') || 'edge_tts'),
        speed: Number(fd.get('speed') ?? 1.0),
        stability: Number(fd.get('stability') ?? 0.65),
        similarityBoost: Number(fd.get('similarityBoost') ?? 0.8)
      };
      store.setDraft('voicePreset', defaultVoice.voiceId);
      const nextSettings = { ...(state.db?.settings || {}), defaultVoice };
      try {
        if (typeof api.updateSettings === 'function') {
          const updated = await api.updateSettings({ defaultVoice });
          if (updated && typeof updated === 'object') {
            applySettingsToStore(store, state, updated.settings || { ...nextSettings, ...updated });
          }
        } else {
          applySettingsToStore(store, state, nextSettings);
        }
        handlers.notify?.('Zapisano głos domyślny.');
      } catch (err) {
        handlers.notify?.(`Błąd zapisu głosu: ${err.message || 'spróbuj ponownie'}`);
      }
      handlers.rerender?.();
    });
  }

  const integForm = container.querySelector('[data-integrations-form]');
  integForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(integForm);
    const instagramConnected = Boolean(integForm.querySelector('[name="instagramConnected"]')?.checked);
    const facebookConnected = Boolean(integForm.querySelector('[name="facebookConnected"]')?.checked);
    const metaConnected = Boolean(integForm.querySelector('[name="metaConnected"]')?.checked) || (instagramConnected && facebookConnected);

    const integrations = {
      metaPageName: String(fd.get('metaPageName') || '').trim(),
      metaAccountId: String(fd.get('metaAccountId') || '').trim(),
      openaiModel: String(fd.get('openaiModel') || 'gpt-4o-mini').trim(),
      webhookUrl: String(fd.get('webhookUrl') || '').trim(),
      instagramConnected,
      facebookConnected,
      metaConnected,
      openaiConnected: Boolean(integForm.querySelector('[name="openaiConnected"]')?.checked),
      elevenlabsConnected: Boolean(integForm.querySelector('[name="elevenlabsConnected"]')?.checked)
    };
    const nextSettings = { ...(state.db?.settings || {}), integrations };
    try {
      if (typeof api.updateSettings === 'function') {
        const updated = await api.updateSettings({ integrations });
        if (updated && typeof updated === 'object') {
          applySettingsToStore(store, state, updated.settings || { ...nextSettings, ...updated });
        }
      } else {
        applySettingsToStore(store, state, nextSettings);
      }
      handlers.notify?.('Zapisano integracje.');
    } catch (err) {
      handlers.notify?.(`Błąd zapisu integracji: ${err.message || 'spróbuj ponownie'}`);
    }
    handlers.rerender?.();
  });

  const accForm = container.querySelector('[data-accounting-form]');
  accForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(accForm);
    const accounting = {
      companyName: String(fd.get('companyName') || '').trim(),
      nip: String(fd.get('nip') || '').trim(),
      currency: String(fd.get('currency') || 'PLN'),
      vatRate: Number(fd.get('vatRate') ?? 23),
      autoFlagInvoices: Boolean(accForm.querySelector('[name="autoFlagInvoices"]')?.checked)
    };
    const nextSettings = { ...(state.db?.settings || {}), accounting };
    try {
      if (typeof api.updateSettings === 'function') {
        const updated = await api.updateSettings({ accounting });
        if (updated && typeof updated === 'object') {
          applySettingsToStore(store, state, updated.settings || { ...nextSettings, ...updated });
        }
      } else {
        applySettingsToStore(store, state, nextSettings);
      }
      handlers.notify?.('Zapisano ustawienia księgowości.');
    } catch (err) {
      handlers.notify?.(`Błąd zapisu księgowości: ${err.message || 'spróbuj ponownie'}`);
    }
    handlers.rerender?.();
  });

  container.querySelector('[data-reset-drafts]')?.addEventListener('click', () => {
    try {
      localStorage.removeItem('studiopro_pl_state_v3');
    } catch {}
    store.setDraft('voicePreset', 'pl_female');
    store.setDraft('reviewDrafts', {});
    store.setDraft('humanTasks', []);
    handlers.notify?.('Wyczyszczono lokalne szkice.');
    handlers.rerender?.();
  });
}
