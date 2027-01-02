import { escapeHtml } from '../core/ui-core.js';

function maskKey(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function playVoiceSample(presetKey, sampleText, audioEl, statusEl) {
  const text = String(sampleText || 'Cześć! To próbka głosu lektora w StudioPro.').trim();
  const setStatus = (msg) => {
    if (statusEl) {
      statusEl.textContent = msg;
      statusEl.classList.remove('hidden');
    }
  };

  const fallbackSpeech = (reason) => {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'pl-PL';
        utter.rate = presetKey.includes('fast') ? 1.12 : 1.0;
        utter.onend = () => setStatus('Odtworzono próbkę (przeglądarka).');
        utter.onerror = () => setStatus('Brak dostępnego syntezatora głosu w przeglądarce.');
        window.speechSynthesis.speak(utter);
        setStatus(reason ? `${reason} — użyto głosu przeglądarki.` : 'Odtwarzanie (przeglądarka)...');
        return;
      } catch {
        // ignore
      }
    }
    setStatus('Błąd: brak /api/voices/preview i brak wsparcia speechSynthesis.');
  };

  if (!audioEl) {
    fallbackSpeech('');
    return;
  }

  const url = `/api/voices/preview?preset=${encodeURIComponent(presetKey)}&text=${encodeURIComponent(text)}`;
  audioEl.onerror = null;

  fetch(url)
    .then(async (res) => {
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('audio')) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      if (!blob.size) throw new Error('Empty audio');
      const blobUrl = URL.createObjectURL(blob);
      audioEl.src = blobUrl;
      audioEl.classList.remove('hidden');
      audioEl.onended = () => URL.revokeObjectURL(blobUrl);
      await audioEl.play();
      setStatus('Odtwarzanie próbki z serwera...');
    })
    .catch(() => {
      audioEl.removeAttribute('src');
      audioEl.classList.add('hidden');
      fallbackSpeech('Brak audio z API');
    });
}

export function renderSettingsView(container, state, api, store, voices, handlers) {
  const settings = state.db?.settings || {};
  const integ = settings.integrations || state.db?.integrations || {};
  const draft = state.drafts?.settingsDraft || {};

  const igToken = draft.instagramToken ?? integ.instagramToken ?? '';
  const fbToken = draft.facebookToken ?? integ.facebookToken ?? '';
  const openaiKey = draft.openaiApiKey ?? integ.openaiApiKey ?? '';
  const elevenKey = draft.elevenLabsApiKey ?? integ.elevenLabsApiKey ?? '';
  const defaultVoice = draft.defaultVoicePreset ?? settings.defaultVoicePreset ?? 'pl_female';
  const sampleText = draft.voiceSampleText ?? 'Dzień dobry! Sprawdź naszą nową ofertę promocyjną.';

  const igConnected = Boolean(igToken || integ.instagramConnected || integ.meta?.connected);
  const fbConnected = Boolean(fbToken || integ.facebookConnected || integ.meta?.connected);
  const openaiConnected = Boolean(openaiKey || integ.openaiConnected);
  const elevenConnected = Boolean(elevenKey || integ.elevenLabsConnected);

  const voiceEntries = Object.entries(voices || {
    pl_female: { label: 'PL Kobieta' },
    pl_male: { label: 'PL Mężczyzna' }
  });

  container.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2 style="margin:0;">Ustawienia</h2>
          <div class="muted small-meta">Status połączeń API (bez ręcznych przełączników) oraz domyślny głos lektora</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-back-content>Wróć do Content</button>
      </div>
    </section>

    <section class="card">
      <h3 style="margin:0 0 8px;">Głos domyślny lektora (TTS)</h3>
      <form data-voice-settings-form class="panel">
        <div class="form-row-2">
          <div>
            <label class="field-label">Domyślny głos</label>
            <select name="defaultVoicePreset" class="input">
              ${voiceEntries.map(([k, v]) => `
                <option value="${escapeHtml(k)}" ${defaultVoice === k ? 'selected' : ''}>
                  ${escapeHtml(v?.label || k)}
                </option>
              `).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Tekst próbki</label>
            <input type="text" name="voiceSampleText" class="input" value="${escapeHtml(sampleText)}" />
          </div>
        </div>

        <div class="btn-row" style="margin-top:8px;">
          <button type="button" class="btn btn-sm" data-preview-voice>Odsłuchaj głos przed zapisem</button>
          <button type="submit" class="btn btn-primary btn-sm">Zapisz głos domyślny</button>
        </div>
        <div class="muted small-meta hidden" data-voice-status style="margin-top:6px;"></div>
        <audio data-voice-audio controls class="hidden" style="width:100%;margin-top:6px;"></audio>
      </form>
    </section>

    <section class="card">
      <h3 style="margin:0 0 8px;">Integracje i klucze API</h3>
      <form data-integrations-form class="panel">
        <div class="approval-row" style="flex-direction:column;align-items:stretch;gap:6px;">
          <div class="card-head">
            <strong>Instagram Graph API</strong>
            <span class="badge ${igConnected ? 'badge-ok' : 'badge-warn'}">${igConnected ? 'Połączono' : 'Brak połączenia'}</span>
          </div>
          <input type="password" name="instagramToken" class="input" placeholder="Wklej token Instagram API (${maskKey(igToken) || 'EAA...'})" value="${escapeHtml(igToken)}" />
          <div class="muted small-meta">
            Gdzie znaleźć klucz: Meta for Developers → Twoja aplikacja → Instagram → API setup with Instagram login → wygeneruj Access Token.
          </div>
        </div>

        <div class="approval-row" style="flex-direction:column;align-items:stretch;gap:6px;">
          <div class="card-head">
            <strong>Facebook Graph API</strong>
            <span class="badge ${fbConnected ? 'badge-ok' : 'badge-warn'}">${fbConnected ? 'Połączono' : 'Brak połączenia'}</span>
          </div>
          <input type="password" name="facebookToken" class="input" placeholder="Wklej Page Access Token Facebook (${maskKey(fbToken) || 'EAA...'})" value="${escapeHtml(fbToken)}" />
          <div class="muted small-meta">
            Gdzie znaleźć klucz: Meta for Developers → Graph API Explorer → wybierz stronę → wygeneruj Page Access Token.
          </div>
        </div>

        <div class="approval-row" style="flex-direction:column;align-items:stretch;gap:6px;">
          <div class="card-head">
            <strong>OpenAI API</strong>
            <span class="badge ${openaiConnected ? 'badge-ok' : 'badge-warn'}">${openaiConnected ? 'Połączono' : 'Brak połączenia'}</span>
          </div>
          <input type="password" name="openaiApiKey" class="input" placeholder="sk-proj-..." value="${escapeHtml(openaiKey)}" />
          <div class="muted small-meta">
            Gdzie znaleźć klucz: platform.openai.com → API keys → Create new secret key.
          </div>
        </div>

        <div class="approval-row" style="flex-direction:column;align-items:stretch;gap:6px;">
          <div class="card-head">
            <strong>ElevenLabs API</strong>
            <span class="badge ${elevenConnected ? 'badge-ok' : 'badge-warn'}">${elevenConnected ? 'Połączono' : 'Brak połączenia'}</span>
          </div>
          <input type="password" name="elevenLabsApiKey" class="input" placeholder="xi-..." value="${escapeHtml(elevenKey)}" />
          <div class="muted small-meta">
            Gdzie znaleźć klucz: elevenlabs.io → Profile / Developers → API Keys → Create API Key.
          </div>
        </div>

        <div class="btn-row" style="margin-top:10px;">
          <button type="submit" class="btn btn-primary btn-sm">Zapisz klucze i połącz</button>
        </div>
      </form>
    </section>
  `;

  container.querySelector('[data-back-content]')?.addEventListener('click', () => {
    handlers.openDept?.('content');
  });

  const voiceForm = container.querySelector('[data-voice-settings-form]');
  const audioEl = container.querySelector('[data-voice-audio]');
  const statusEl = container.querySelector('[data-voice-status]');

  container.querySelector('[data-preview-voice]')?.addEventListener('click', () => {
    const preset = String(voiceForm?.querySelector('[name="defaultVoicePreset"]')?.value || 'pl_female');
    const txt = String(voiceForm?.querySelector('[name="voiceSampleText"]')?.value || '');
    playVoiceSample(preset, txt, audioEl, statusEl);
  });

  voiceForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const preset = String(voiceForm.querySelector('[name="defaultVoicePreset"]')?.value || 'pl_female');
    const sample = String(voiceForm.querySelector('[name="voiceSampleText"]')?.value || '');
    store.setDraft?.('settingsDraft', { ...draft, defaultVoicePreset: preset, voiceSampleText: sample });

    if (typeof api.saveSettings === 'function') {
      await api.saveSettings({ defaultVoicePreset: preset });
    } else {
      await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultVoicePreset: preset })
      }).catch(() => {});
    }
    handlers.notify?.('Zapisano domyślny głos lektora.');
    await handlers.refreshState?.();
  });

  const integForm = container.querySelector('[data-integrations-form]');
  integForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(integForm);
    const payload = {
      instagramToken: String(fd.get('instagramToken') || '').trim(),
      facebookToken: String(fd.get('facebookToken') || '').trim(),
      openaiApiKey: String(fd.get('openaiApiKey') || '').trim(),
      elevenLabsApiKey: String(fd.get('elevenLabsApiKey') || '').trim(),
      instagramConnected: Boolean(String(fd.get('instagramToken') || '').trim()),
      facebookConnected: Boolean(String(fd.get('facebookToken') || '').trim()),
      openaiConnected: Boolean(String(fd.get('openaiApiKey') || '').trim()),
      elevenLabsConnected: Boolean(String(fd.get('elevenLabsApiKey') || '').trim())
    };

    store.setDraft?.('settingsDraft', { ...draft, ...payload });

    if (typeof api.saveIntegrations === 'function') {
      await api.saveIntegrations(payload);
    } else {
      await fetch('/api/settings/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => {});
    }
    handlers.notify?.('Zapisano klucze integracji.');
    await handlers.refreshState?.();
  });
}
