import { createStore, escapeHtml, renderGrid3x3, STATUS_LABELS } from './core/ui-core.js';
import { renderTasksView } from './departments/tasks-view.js';
import { renderSettingsView } from './settings/settings-view.js';

const viewRoot = document.getElementById('view-root');
const wsBadge = document.querySelector('[data-ws-status]');
const navButtons = [...document.querySelectorAll('[data-tab]')];

const DEFAULT_END_LAYOUT = {
  title: { row: 0, col: 1 },
  price: { row: 1, col: 1 },
  cta: { row: 2, col: 1 }
};

const DEFAULT_MUSIC = [
  { url: '/assets/music/track-1.wav', label: 'Utwór 1 — Spokojne tło (Free)' },
  { url: '/assets/music/track-2.wav', label: 'Utwór 2 — Dynamiczny bit (Free)' },
  { url: '/assets/music/track-3.wav', label: 'Utwór 3 — Lekki puls (Free)' }
];

let voicesCache = {
  pl_female: { label: 'Polski (kobieta, naturalny)' },
  pl_male: { label: 'Polski (mężczyzna, reklama)' },
  pl_fast: { label: 'Polski (dynamiczny)' },
  pl_piper: { label: 'Polski (Piper HD — lokalnie)' },
  en_clear: { label: 'English (neutral)' }
};

let statusBanner = '';
let studioGridSlot = 'title';
let reviewGridSlot = 'title';
let activeScrumDetailId = null;
const reviewDrafts = new Map();

const api = {
  async getState() {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('Nie udało się pobrać stanu');
    return res.json();
  },
  async getVoices() {
    const res = await fetch('/api/voices');
    if (res.ok) voicesCache = await res.json();
    return voicesCache;
  },
  async createVideoSession(formData) {
    const res = await fetch('/api/sessions/video', { method: 'POST', body: formData });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Błąd tworzenia wideo');
    return data;
  },
  async createSlideshowSession(formData) {
    const res = await fetch('/api/sessions/slideshow', { method: 'POST', body: formData });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Błąd tworzenia pokazu slajdów');
    return data;
  },
  async connectIntegration(provider, payload) {
    const res = await fetch(`/api/integrations/${encodeURIComponent(provider)}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Błąd połączenia integracji');
    return res.json();
  },
  async disconnectIntegration(provider) {
    const res = await fetch(`/api/integrations/${encodeURIComponent(provider)}/disconnect`, {
      method: 'POST'
    });
    if (!res.ok) throw new Error('Błąd rozłączania integracji');
    return res.json();
  },
  async previewTts(payload) {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.url || null;
  },
  async submitSessionDecision(sessionId, payload) {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('Błąd zapisu decyzji');
    return res.json();
  }
};

function setBanner(text) {
  statusBanner = text || '';
  render(store.getState());
}

function normalizeLayout(raw) {
  return {
    title: {
      row: Math.max(0, Math.min(2, Number(raw?.title?.row ?? DEFAULT_END_LAYOUT.title.row))),
      col: Math.max(0, Math.min(2, Number(raw?.title?.col ?? DEFAULT_END_LAYOUT.title.col)))
    },
    price: {
      row: Math.max(0, Math.min(2, Number(raw?.price?.row ?? DEFAULT_END_LAYOUT.price.row))),
      col: Math.max(0, Math.min(2, Number(raw?.price?.col ?? DEFAULT_END_LAYOUT.price.col)))
    },
    cta: {
      row: Math.max(0, Math.min(2, Number(raw?.cta?.row ?? DEFAULT_END_LAYOUT.cta.row))),
      col: Math.max(0, Math.min(2, Number(raw?.cta?.col ?? DEFAULT_END_LAYOUT.cta.col)))
    }
  };
}

function getEffectiveStatus(session) {
  if (session?.publishedAt || session?.status === 'published') return 'published';
  if (session?.approvedForPublish || session?.status === 'approved_unpublished') {
    return 'approved_unpublished';
  }
  return session?.status || 'processing';
}

function getStatusLabel(status) {
  if (status === 'approved_unpublished') return 'zaakceptowane, nie opublikowane';
  return STATUS_LABELS[status] || status;
}

function buildTags(session, draft) {
  if (Array.isArray(draft?.tags) && draft.tags.length) return draft.tags;
  const rawList = [
    ...(Array.isArray(session?.suggestedTags) ? session.suggestedTags : []),
    ...String(draft?.keywords ?? session?.keywords ?? '')
      .split(',')
      .map((s) => s.trim())
  ];
  const cleaned = [];
  const seen = new Set();
  for (const item of rawList) {
    const t = String(item || '').replace(/^#+/, '').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(t);
    if (cleaned.length >= 16) break;
  }
  if (!cleaned.length) {
    const base = String(session?.headline || session?.title || 'oferta').trim();
    return [base, `${base} PL`, 'polecane', 'nowość', 'okazja'];
  }
  return cleaned;
}

function generateCaptionVariant(headline, keywords, price, cta, seed = 0) {
  const title = String(headline || 'Nowy materiał').trim();
  const kwList = String(keywords || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const kwLine = kwList.length ? kwList.slice(0, 4).join(', ') : 'sprawdzony wybór';
  const pricePart = price ? ` Cena: ${price}.` : '';
  const ctaPart = cta ? ` ${cta}` : ' Zapisz na później!';

  const variants = [
    `${title} — ${kwLine}.${pricePart}${ctaPart}`,
    `Krótki przegląd: ${title}. Kluczowe hasła: ${kwLine}.${pricePart}${ctaPart}`,
    `Warto zobaczyć: ${title} (${kwLine}).${pricePart}${ctaPart}`,
    `${title} w praktyce — ${kwLine}.${pricePart} Napisz w komentarzu, co myślisz!`
  ];
  return variants[Math.abs(Number(seed) || 0) % variants.length];
}

function getReviewDraft(session, storeDrafts) {
  const existing = reviewDrafts.get(session.id);
  if (existing) return existing;

  const initial = {
    headline: session.headline || session.title || '',
    keywords: session.keywords || '',
    price: session.price || '',
    endSlideSec: Number(session.endSlideSec) || 4,
    endSlideText: session.endSlideText || '',
    endSlideLayout: normalizeLayout(session.endSlideLayout || storeDrafts.endSlideLayout),
    voicePreset: session.voicePreset || storeDrafts.voicePreset || 'pl_female',
    musicUrl: session.musicUrl || storeDrafts.musicUrl || DEFAULT_MUSIC[0].url,
    caption: session.caption || '',
    captionSeed: 0,
    tags: buildTags(session, null)
  };
  if (!initial.caption) {
    initial.caption = generateCaptionVariant(
      initial.headline,
      initial.keywords,
      initial.price,
      initial.endSlideText,
      0
    );
  }
  reviewDrafts.set(session.id, initial);
  return initial;
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    setBanner('Skopiowano do schowka.');
  } catch {
    setBanner('Nie udało się skopiować automatycznie.');
  }
}

function getStoriesUrl(session) {
  return session?.variants?.shortsUrl || session?.variants?.storiesUrl || session?.videoUrl || '';
}

function getFeedUrl(session) {
  return session?.variants?.reelsUrl || session?.variants?.feedUrl || session?.videoUrl || '';
}

function renderScrumBoard(sessions, storeDrafts) {
  const columns = [
    { key: 'review', title: 'Do sprawdzenia', match: (st) => ['processing', 'pending_approval', 'compiling', 'rework'].includes(st) },
    { key: 'approved', title: 'zaakceptowane, nie opublikowane', match: (st) => st === 'approved_unpublished' },
    { key: 'published', title: 'Opublikowane', match: (st) => st === 'published' }
  ];

  const detailSession = sessions.find((s) => s.id === activeScrumDetailId) || null;
  const detailTags = detailSession ? buildTags(detailSession, reviewDrafts.get(detailSession.id)) : [];

  return `
    <div class="card scrum-card">
      <div class="card-head">
        <h3>Tablica Scrum treści</h3>
        <span class="badge">${sessions.length}</span>
      </div>
      <div class="scrum-grid">
        ${columns
          .map((col) => {
            const items = sessions.filter((s) => col.match(getEffectiveStatus(s)));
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
                          .map((s) => {
                            const st = getEffectiveStatus(s);
                            return `
                              <div class="scrum-note">
                                <div class="task-main">
                                  <strong>${escapeHtml(s.headline || s.title || s.id)}</strong>
                                  <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
                                  ${s.price ? `<span class="muted small-meta">Cena: ${escapeHtml(s.price)}</span>` : ''}
                                </div>
                                <div class="scrum-note-actions">
                                  <button type="button" class="btn btn-sm" data-scrum-details="${escapeHtml(s.id)}">Szczegóły</button>
                                  ${
                                    st === 'approved_unpublished'
                                      ? `<button type="button" class="btn btn-primary btn-sm" data-publish-session="${escapeHtml(s.id)}">Opublikuj</button>`
                                      : `<button type="button" class="btn btn-sm" data-open-review="${escapeHtml(s.id)}">Sprawdź</button>`
                                  }
                                </div>
                              </div>
                            `;
                          })
                          .join('')
                      : '<div class="muted small-meta">Brak kart</div>'
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </div>

      ${
        detailSession
          ? `
            <div class="scrum-detail-box">
              <div class="row-between">
                <strong>Szczegóły: ${escapeHtml(detailSession.headline || detailSession.title)}</strong>
                <button type="button" class="btn btn-ghost btn-sm" data-close-scrum-details>Zamknij</button>
              </div>
              <p class="muted small-meta">${escapeHtml(detailSession.caption || 'Brak opisu')}</p>
              <p class="small-meta"><strong>Słowa kluczowe:</strong> ${escapeHtml(detailSession.keywords || '—')} · <strong>Cena:</strong> ${escapeHtml(detailSession.price || '—')}</p>
              <p class="small-meta"><strong>Tagi:</strong> ${escapeHtml(detailTags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' ') || '—')}</p>
              <div class="form-row-2">
                <div>
                  <span class="field-label">Relacja / Stories (9:16)</span>
                  ${getStoriesUrl(detailSession) ? `<video controls playsinline class="session-video" src="${escapeHtml(getStoriesUrl(detailSession))}"></video>` : '<span class="muted small-meta">Brak</span>'}
                </div>
                <div>
                  <span class="field-label">Aktualności / Feed (4:5)</span>
                  ${getFeedUrl(detailSession) ? `<video controls playsinline class="session-video" src="${escapeHtml(getFeedUrl(detailSession))}"></video>` : '<span class="muted small-meta">Brak</span>'}
                </div>
              </div>
            </div>
          `
          : ''
      }
    </div>
  `;
}

function bindScrumActions(root, state) {
  root.querySelectorAll('[data-scrum-details]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeScrumDetailId = btn.dataset.scrumDetails;
      render(state);
    });
  });

  root.querySelector('[data-close-scrum-details]')?.addEventListener('click', () => {
    activeScrumDetailId = null;
    render(state);
  });

  root.querySelectorAll('[data-open-review]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setSession(btn.dataset.openReview);
      store.setTab('sessions');
    });
  });

  root.querySelectorAll('[data-publish-session]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.publishSession;
      const session = (state.db.sessions || []).find((s) => s.id === id);
      const draft = session ? getReviewDraft(session, state.drafts) : null;
      await api.submitSessionDecision(id, {
        decision: 'publish',
        headline: draft?.headline || session?.headline || '',
        caption: draft?.caption || session?.caption || '',
        keywords: draft?.keywords || session?.keywords || '',
        price: draft?.price || session?.price || '',
        endSlideSec: draft?.endSlideSec || session?.endSlideSec || 4,
        endSlideText: draft?.endSlideText || session?.endSlideText || '',
        endSlideLayout: normalizeLayout(draft?.endSlideLayout || session?.endSlideLayout),
        voicePreset: draft?.voicePreset || state.drafts.voicePreset,
        musicUrl: draft?.musicUrl || state.drafts.musicUrl
      });
      store.setDb(await api.getState());
      setBanner('Opublikowano materiał.');
    });
  });
}

function renderGotoweTresci(sessions) {
  const ready = sessions.filter((s) =>
    ['approved_unpublished', 'published', 'pending_approval'].includes(getEffectiveStatus(s))
  );

  return `
    <div class="card">
      <div class="card-head">
        <h3>Gotowe treści</h3>
        <span class="badge">${ready.length}</span>
      </div>
      ${
        ready.length
          ? `
            <div class="ready-list">
              ${ready
                .map((s) => {
                  const st = getEffectiveStatus(s);
                  const url = getStoriesUrl(s) || getFeedUrl(s);
                  const tags = buildTags(s, reviewDrafts.get(s.id));
                  return `
                    <div class="ready-item">
                      ${url ? `<video controls playsinline class="session-video" src="${escapeHtml(url)}"></video>` : ''}
                      <div class="row-between">
                        <strong>${escapeHtml(s.headline || s.title || s.id)}</strong>
                        <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
                      </div>
                      <p class="muted small-meta">${escapeHtml(s.caption || 'Brak opisu')}</p>
                      <p class="small-meta"><strong>Tagi:</strong> ${escapeHtml(tags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' '))}</p>
                      <div class="btn-row">
                        <button type="button" class="btn btn-sm" data-open-review="${escapeHtml(s.id)}">Edytuj / Sprawdź</button>
                        <button type="button" class="btn btn-sm" data-go-marketing="${escapeHtml(s.id)}">W marketingu</button>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : '<p class="muted small-meta">Brak gotowych materiałów. Utwórz wideo lub pokaz slajdów powyżej.</p>'
      }
    </div>
  `;
}

function renderContentStudio(drafts) {
  const voiceOptions = Object.entries(voicesCache)
    .map(
      ([k, v]) =>
        `<option value="${escapeHtml(k)}" ${drafts.voicePreset === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`
    )
    .join('');

  const layout = normalizeLayout(drafts.endSlideLayout);
  const gridWidget = renderGrid3x3(layout, (row, col) => {
    store.setEndLayoutCell(studioGridSlot, row, col);
  });

  return {
    html: `
      <div class="studio-stack">
        <details class="card accordion">
          <summary class="accordion-head"><strong>Nowe wideo</strong><span class="muted">9:16 i 4:5</span></summary>
          <form class="creator-form" data-video-form enctype="multipart/form-data">
            <label class="field-label">Wideo (MP4/MOV)</label>
            <input type="file" name="video" accept="video/*" class="input" required />
            <label class="field-label">Tytuł</label>
            <input type="text" name="title" class="input" placeholder="Np. Test produktu PL" />
            <label class="field-label">Słowa kluczowe</label>
            <input type="text" name="keywords" class="input" placeholder="promocja, opinie, nowość" />
            <div class="form-row-2">
              <div>
                <label class="field-label">Cena</label>
                <input type="text" name="price" class="input" placeholder="199 zł" />
              </div>
              <div>
                <label class="field-label">CTA</label>
                <input type="text" name="endSlideText" class="input" placeholder="Sprawdź w linku w bio" />
              </div>
            </div>
            <div class="form-row-2">
              <div>
                <label class="field-label">Slajd końcowy (obraz)</label>
                <input type="file" name="endSlide" accept="image/*" class="input" />
              </div>
              <div>
                <label class="field-label">Czas slajdu (s)</label>
                <input type="number" name="endSlideSec" min="1" max="15" value="4" class="input" />
              </div>
            </div>

            <div class="grid-box">
              <div class="row-between">
                <span class="field-label">Siatka napisów na slajdzie końcowym (3×3)</span>
                <div class="segmented">
                  ${[
                    ['title', 'T'],
                    ['price', 'C'],
                    ['cta', 'CTA']
                  ]
                    .map(
                      ([slot, label]) =>
                        `<button type="button" class="seg-btn ${studioGridSlot === slot ? 'is-active' : ''}" data-studio-slot="${slot}">${label}</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div data-studio-grid>${gridWidget.html}</div>
            </div>

            <label class="field-label">Głos lektora</label>
            <select name="voicePreset" class="input">${voiceOptions}</select>
            <div class="checks-row">
              <label><input type="checkbox" name="subtitles" checked /> Napisy</label>
              <label><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
            </div>
            <button type="submit" class="btn btn-primary">Uruchom wideo</button>
          </form>
        </details>

        <details class="card accordion">
          <summary class="accordion-head"><strong>Wideo ze slajdów</strong><span class="muted">zdjęcia + końcowy</span></summary>
          <form class="creator-form" data-slideshow-form enctype="multipart/form-data">
            <label class="field-label">Zdjęcia (do 12 plików)</label>
            <input type="file" name="photos" accept="image/*" multiple class="input" required />
            <label class="field-label">Tytuł</label>
            <input type="text" name="title" class="input" placeholder="Np. TOP 5 zalet" />
            <label class="field-label">Słowa kluczowe</label>
            <input type="text" name="keywords" class="input" placeholder="poradnik, zestawienie, PL" />
            <div class="form-row-2">
              <div>
                <label class="field-label">Cena</label>
                <input type="text" name="price" class="input" placeholder="149 zł" />
              </div>
              <div>
                <label class="field-label">CTA</label>
                <input type="text" name="endSlideText" class="input" placeholder="Zapisz na później" />
              </div>
            </div>
            <div class="form-row-2">
              <div>
                <label class="field-label">Format</label>
                <select name="size" class="input">
                  <option value="1080x1350">4:5</option>
                  <option value="1080x1920">9:16</option>
                </select>
              </div>
              <div>
                <label class="field-label">Czas (s)</label>
                <input type="number" name="durationSec" min="4" max="60" value="12" class="input" />
              </div>
            </div>

            <div class="grid-box">
              <div class="row-between">
                <span class="field-label">Siatka napisów (3×3)</span>
                <div class="segmented">
                  ${[
                    ['title', 'T'],
                    ['price', 'C'],
                    ['cta', 'CTA']
                  ]
                    .map(
                      ([slot, label]) =>
                        `<button type="button" class="seg-btn ${studioGridSlot === slot ? 'is-active' : ''}" data-studio-slot="${slot}">${label}</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div data-studio-grid>${gridWidget.html}</div>
            </div>

            <label class="field-label">Głos lektora</label>
            <select name="voicePreset" class="input">${voiceOptions}</select>
            <label class="checks-row"><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
            <button type="submit" class="btn btn-primary">Generuj pokaz slajdów</button>
          </form>
        </details>
      </div>
    `,
    bind(root, state) {
      root.querySelectorAll('[data-studio-grid]').forEach((mount) => gridWidget.bind(mount));

      root.querySelectorAll('[data-studio-slot]').forEach((btn) => {
        btn.addEventListener('click', () => {
          studioGridSlot = btn.dataset.studioSlot;
          render(store.getState());
        });
      });

      const videoForm = root.querySelector('[data-video-form]');
      videoForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(videoForm);
        fd.set('subtitles', String(Boolean(videoForm.querySelector('[name="subtitles"]')?.checked)));
        fd.set('voiceover', String(Boolean(videoForm.querySelector('[name="voiceover"]')?.checked)));
        fd.set('musicUrl', state.drafts.musicUrl || DEFAULT_MUSIC[0].url);
        fd.set('endSlideLayout', JSON.stringify(normalizeLayout(state.drafts.endSlideLayout)));
        try {
          setBanner('Wysyłanie wideo...');
          const session = await api.createVideoSession(fd);
          store.setSession(session.id);
          store.setTab('sessions');
          setBanner(`Uruchomiono: ${session.headline || session.title}`);
        } catch (err) {
          setBanner(`Błąd: ${err.message}`);
        }
      });

      const slideForm = root.querySelector('[data-slideshow-form]');
      slideForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(slideForm);
        const [w, h] = String(fd.get('size') || '1080x1350').split('x');
        fd.set('width', w || '1080');
        fd.set('height', h || '1350');
        fd.set('voiceover', String(Boolean(slideForm.querySelector('[name="voiceover"]')?.checked)));
        fd.set('musicUrl', state.drafts.musicUrl || DEFAULT_MUSIC[0].url);
        fd.set('endSlideLayout', JSON.stringify(normalizeLayout(state.drafts.endSlideLayout)));
        try {
          setBanner('Generowanie pokazu...');
          const session = await api.createSlideshowSession(fd);
          store.setSession(session.id);
          store.setTab('sessions');
          setBanner(`Uruchomiono: ${session.headline || session.title}`);
        } catch (err) {
          setBanner(`Błąd: ${err.message}`);
        }
      });
    }
  };
}

function renderMarketingDepartment(state) {
  const sessions = Array.isArray(state.db.sessions) ? state.db.sessions : [];
  const approved = sessions.filter((s) =>
    ['approved_unpublished', 'published'].includes(getEffectiveStatus(s))
  );

  if (!approved.length) {
    return `<div class="card"><p class="muted">Brak zatwierdzonych postów w dziale Marketing. Najpierw zaakceptuj materiał w zakładce Sesje.</p></div>`;
  }

  return `
    <div class="ready-list">
      ${approved
        .map((s) => {
          const st = getEffectiveStatus(s);
          const draft = reviewDrafts.get(s.id);
          const tags = buildTags(s, draft);
          const hashtags = tags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' ');
          const storiesUrl = getStoriesUrl(s);
          const feedUrl = getFeedUrl(s);

          return `
            <div class="card">
              <div class="row-between">
                <strong>${escapeHtml(s.headline || s.title || s.id)}</strong>
                <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
              </div>
              <p class="small-meta"><strong>Opis:</strong> ${escapeHtml(draft?.caption || s.caption || '—')}</p>
              <p class="small-meta"><strong>Słowa kluczowe:</strong> ${escapeHtml(draft?.keywords || s.keywords || '—')}</p>
              <div class="tags-wrap">
                ${tags.map((t) => `<span class="tag-chip">#${escapeHtml(t.replace(/\s+/g, ''))}</span>`).join('')}
              </div>
              <div class="btn-row">
                <button type="button" class="btn btn-sm" data-copy-text="${escapeHtml(hashtags)}">Kopiuj tagi</button>
                ${st === 'approved_unpublished' ? `<button type="button" class="btn btn-primary btn-sm" data-publish-session="${escapeHtml(s.id)}">Opublikuj</button>` : ''}
              </div>
              <div class="form-row-2">
                <div>
                  <span class="field-label">Relacja Instagram (9:16)</span>
                  ${storiesUrl ? `<video controls playsinline class="session-video" src="${escapeHtml(storiesUrl)}"></video>` : '<span class="muted small-meta">Brak wideo</span>'}
                </div>
                <div>
                  <span class="field-label">Aktualności / Feed (4:5)</span>
                  ${feedUrl ? `<video controls playsinline class="session-video" src="${escapeHtml(feedUrl)}"></video>` : '<span class="muted small-meta">Brak wideo</span>'}
                </div>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderDashboard(container, state) {
  const { db } = state;
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const logs = Array.isArray(db.activityLogs) ? db.activityLogs : [];
  const kpiColors = ['kpi-purple', 'kpi-amber', 'kpi-blue', 'kpi-green'];

  container.innerHTML = `
    <section class="panel">
      <div class="kpi-grid">
        ${departments
          .map((d, i) => {
            const count =
              d.id === 'marketing'
                ? sessions.filter((s) => ['approved_unpublished', 'published'].includes(getEffectiveStatus(s))).length
                : sessions.filter((s) => (s.departmentId || 'content') === d.id).length;
            return `
              <button type="button" class="kpi-card ${kpiColors[i % kpiColors.length]}" data-dept="${escapeHtml(d.id)}">
                <span class="kpi-title">${escapeHtml(d.name)}</span>
                <strong class="kpi-value">${count}</strong>
              </button>
            `;
          })
          .join('')}
      </div>

      ${renderScrumBoard(sessions, state.drafts)}

      <div class="card">
        <h3>Ostatnia aktywność</h3>
        <ul class="log-list">
          ${
            logs.length
              ? logs
                  .slice(0, 6)
                  .map(
                    (l) => `
                      <li>
                        <strong>${escapeHtml(l.departmentName || 'System')}</strong>
                        <span class="muted">${escapeHtml(l.message)}</span>
                      </li>
                    `
                  )
                  .join('')
              : '<li class="muted">Brak zdarzeń.</li>'
          }
        </ul>
      </div>
    </section>
  `;

  bindScrumActions(container, state);
  container.querySelectorAll('[data-dept]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setDepartment(btn.dataset.dept);
      store.setTab('departments');
    });
  });
}

function renderDepartments(container, state) {
  const { db, selectedDepartmentId } = state;
  const departments = Array.isArray(db.departments) ? db.departments : [];
  const activeDeptId = selectedDepartmentId || departments[0]?.id || 'content';
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];

  let bodyHtml = '';
  let studio = null;

  if (activeDeptId === 'content') {
    studio = renderContentStudio(state.drafts);
    bodyHtml = `${studio.html}${renderGotoweTresci(sessions)}`;
  } else if (activeDeptId === 'marketing') {
    bodyHtml = renderMarketingDepartment(state);
  } else {
    bodyHtml = `<div class="card"><p class="muted">${escapeHtml(db.departmentReports?.[activeDeptId]?.summary || 'Brak aktywnych zadań dla tego działu.')}</p></div>`;
  }

  container.innerHTML = `
    <section class="panel">
      <div class="segmented segmented-scroll">
        ${departments
          .map(
            (d) => `
              <button type="button" class="seg-btn ${d.id === activeDeptId ? 'is-active' : ''}" data-pick-dept="${escapeHtml(d.id)}">
                ${escapeHtml(d.name)}
              </button>
            `
          )
          .join('')}
      </div>
      ${bodyHtml}
    </section>
  `;

  container.querySelectorAll('[data-pick-dept]').forEach((btn) => {
    btn.addEventListener('click', () => store.setDepartment(btn.dataset.pickDept));
  });
  studio?.bind(container, state);
  bindScrumActions(container, state);

  container.querySelectorAll('[data-open-review]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setSession(btn.dataset.openReview);
      store.setTab('sessions');
    });
  });
  container.querySelectorAll('[data-go-marketing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setSession(btn.dataset.goMarketing);
      store.setDepartment('marketing');
      store.setTab('departments');
    });
  });
  container.querySelectorAll('[data-copy-text]').forEach((btn) => {
    btn.addEventListener('click', () => copyToClipboard(btn.dataset.copyText));
  });
}

function renderSessions(container, state) {
  const { db, drafts, selectedSessionId } = state;
  const sessions = Array.isArray(db.sessions) ? db.sessions : [];
  const current = sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;
  const previewUrl = current ? getStoriesUrl(current) || getFeedUrl(current) : '';
  const draft = current ? getReviewDraft(current, drafts) : null;
  const musicOptions = current?.musicOptions?.length ? current.musicOptions : DEFAULT_MUSIC;

  const reviewGridWidget = draft
    ? renderGrid3x3(draft.endSlideLayout, (row, col) => {
        draft.endSlideLayout[reviewGridSlot] = { row, col };
        store.setEndLayoutCell(reviewGridSlot, row, col);
        render(store.getState());
      })
    : null;

  const hashtagText = draft ? draft.tags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' ') : '';
  const currentStatus = current ? getEffectiveStatus(current) : 'processing';

  container.innerHTML = `
    <section class="panel">
      ${renderScrumBoard(sessions, drafts)}

      <div class="card">
        <h3>Sesje do sprawdzenia</h3>
        <ul class="task-list">
          ${
            sessions.length
              ? sessions
                  .map((s) => {
                    const st = getEffectiveStatus(s);
                    return `
                      <li class="task-row ${current && s.id === current.id ? 'is-selected' : ''}">
                        <div class="task-main">
                          <strong>${escapeHtml(s.headline || s.title || s.id)}</strong>
                          <span class="muted">${escapeHtml(getStatusLabel(st))}</span>
                        </div>
                        <button type="button" class="btn btn-sm" data-select-session="${escapeHtml(s.id)}">Otwórz</button>
                      </li>
                    `;
                  })
                  .join('')
              : '<li class="muted">Brak sesji.</li>'
          }
        </ul>
      </div>

      ${
        current && draft
          ? `
            <div class="card">
              <div class="row-between">
                <h3>Sprawdzenie i zatwierdzenie</h3>
                <span class="status-pill status-${escapeHtml(currentStatus)}">${escapeHtml(getStatusLabel(currentStatus))}</span>
              </div>

              ${previewUrl ? `<video controls playsinline class="session-video" src="${escapeHtml(previewUrl)}"></video>` : ''}

              <form class="creator-form" data-review-form>
                <label class="field-label">Nagłówek</label>
                <input type="text" name="headline" class="input" value="${escapeHtml(draft.headline)}" />

                <label class="field-label">Słowa kluczowe</label>
                <input type="text" name="keywords" class="input" value="${escapeHtml(draft.keywords)}" />

                <div class="form-row-2">
                  <div>
                    <label class="field-label">Cena (na slajd końcowy)</label>
                    <input type="text" name="price" class="input" value="${escapeHtml(draft.price)}" />
                  </div>
                  <div>
                    <label class="field-label">CTA</label>
                    <input type="text" name="endSlideText" class="input" value="${escapeHtml(draft.endSlideText)}" />
                  </div>
                </div>

                <div class="form-row-2">
                  <div>
                    <label class="field-label">Głos lektora</label>
                    <select name="voicePreset" class="input">
                      ${Object.entries(voicesCache)
                        .map(
                          ([k, v]) =>
                            `<option value="${escapeHtml(k)}" ${draft.voicePreset === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div>
                    <label class="field-label">Muzyka</label>
                    <select name="musicUrl" class="input">
                      ${musicOptions
                        .map(
                          (m) =>
                            `<option value="${escapeHtml(m.url)}" ${draft.musicUrl === m.url ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                </div>

                <div class="grid-box">
                  <div class="row-between">
                    <span class="field-label">Układ ostatniego slajdu (3×3)</span>
                    <div class="segmented">
                      ${[
                        ['title', 'T'],
                        ['price', 'C'],
                        ['cta', 'CTA']
                      ]
                        .map(
                          ([slot, label]) =>
                            `<button type="button" class="seg-btn ${reviewGridSlot === slot ? 'is-active' : ''}" data-review-slot="${slot}">${label}</button>`
                        )
                        .join('')}
                    </div>
                  </div>
                  <div data-review-grid>${reviewGridWidget.html}</div>
                </div>

                <div class="grid-box">
                  <div class="row-between">
                    <span class="field-label">Opis posta (z kluczowymi słowami)</span>
                    <button type="button" class="btn btn-sm" data-rewrite-caption>Przerób opis</button>
                  </div>
                  <textarea name="caption" rows="3" class="input" data-caption-input>${escapeHtml(draft.caption)}</textarea>
                </div>

                <div class="grid-box">
                  <div class="row-between">
                    <span class="field-label">Tagi do skopiowania</span>
                    <button type="button" class="btn btn-sm" data-copy-tags>Kopiuj tagi</button>
                  </div>
                  <div class="tags-wrap">
                    ${draft.tags
                      .map(
                        (t) =>
                          `<button type="button" class="tag-chip" data-insert-tag="${escapeHtml(t)}">#${escapeHtml(t.replace(/\s+/g, ''))}</button>`
                      )
                      .join('')}
                  </div>
                  <input type="text" class="input small-meta" readonly value="${escapeHtml(hashtagText)}" />
                </div>

                <div class="btn-row">
                  <button type="button" class="btn btn-primary btn-sm" data-decision="approve">Zatwierdź (nie opublikowane)</button>
                  ${currentStatus === 'approved_unpublished' ? `<button type="button" class="btn btn-primary btn-sm" data-publish-session="${escapeHtml(current.id)}">Opublikuj</button>` : ''}
                  <button type="button" class="btn btn-ghost btn-sm" data-decision="rework">Poprawka</button>
                </div>
              </form>
            </div>
          `
          : ''
      }
    </section>
  `;

  bindScrumActions(container, state);
  container.querySelectorAll('[data-select-session]').forEach((btn) => {
    btn.addEventListener('click', () => store.setSession(btn.dataset.selectSession));
  });

  if (current && draft) {
    const form = container.querySelector('[data-review-form]');
    const gridMount = container.querySelector('[data-review-grid]');
    if (gridMount && reviewGridWidget) reviewGridWidget.bind(gridMount);

    const syncFormToDraft = () => {
      if (!form) return;
      const fd = new FormData(form);
      draft.headline = String(fd.get('headline') || '');
      draft.keywords = String(fd.get('keywords') || '');
      draft.price = String(fd.get('price') || '');
      draft.endSlideText = String(fd.get('endSlideText') || '');
      draft.voicePreset = String(fd.get('voicePreset') || draft.voicePreset);
      draft.musicUrl = String(fd.get('musicUrl') || draft.musicUrl);
      draft.caption = String(fd.get('caption') || '');
    };

    form?.addEventListener('change', syncFormToDraft);

    container.querySelectorAll('[data-review-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        syncFormToDraft();
        reviewGridSlot = btn.dataset.reviewSlot;
        render(store.getState());
      });
    });

    container.querySelector('[data-rewrite-caption]')?.addEventListener('click', () => {
      syncFormToDraft();
      draft.captionSeed += 1;
      draft.caption = generateCaptionVariant(
        draft.headline,
        draft.keywords,
        draft.price,
        draft.endSlideText,
        draft.captionSeed
      );
      const ta = container.querySelector('[data-caption-input]');
      if (ta) ta.value = draft.caption;
    });

    container.querySelectorAll('[data-insert-tag]').forEach((chip) => {
      chip.addEventListener('click', () => {
        syncFormToDraft();
        const tag = `#${chip.dataset.insertTag.replace(/\s+/g, '')}`;
        draft.caption = draft.caption.includes(tag) ? draft.caption : `${draft.caption} ${tag}`.trim();
        const ta = container.querySelector('[data-caption-input]');
        if (ta) ta.value = draft.caption;
      });
    });

    container.querySelector('[data-copy-tags]')?.addEventListener('click', () => {
      copyToClipboard(hashtagText);
    });

    container.querySelectorAll('[data-decision]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        syncFormToDraft();
        const suggestedTags = buildTags(current, draft);
        const decision = btn.dataset.decision;
        await api.submitSessionDecision(current.id, {
          decision,
          headline: draft.headline,
          keywords: draft.keywords,
          suggestedTags,
          caption: draft.caption,
          price: draft.price,
          endSlideSec: draft.endSlideSec,
          endSlideText: draft.endSlideText,
          endSlideLayout: normalizeLayout(draft.endSlideLayout),
          voicePreset: draft.voicePreset,
          musicUrl: draft.musicUrl
        });
        store.updateDrafts({
          voicePreset: draft.voicePreset,
          musicUrl: draft.musicUrl,
          endSlideLayout: normalizeLayout(draft.endSlideLayout)
        });
        store.setDb(await api.getState());
        setBanner(
          decision === 'approve'
            ? 'Zapisano: zaakceptowane, nie opublikowane.'
            : 'Odesłano do poprawy.'
        );
      });
    });
  }
}

function render(state) {
  navButtons.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab));
  if (wsBadge) wsBadge.textContent = state.connected ? 'Na żywo' : 'Offline';

  const bannerHtml = statusBanner ? `<div class="status-banner">${escapeHtml(statusBanner)}</div>` : '';
  viewRoot.innerHTML = `${bannerHtml}<div id="view-slot"></div>`;
  const slot = document.getElementById('view-slot');

  switch (state.activeTab) {
    case 'tasks':
      renderTasksView(slot, store);
      break;
    case 'departments':
      renderDepartments(slot, state);
      break;
    case 'sessions':
      renderSessions(slot, state);
      break;
    case 'settings':
      actions.voices = voicesCache;
      renderSettingsView(slot, store, actions);
      break;
    default:
      renderDashboard(slot, state);
      break;
  }
}

const store = createStore(render);
navButtons.forEach((btn) => btn.addEventListener('click', () => store.setTab(btn.dataset.tab)));

function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${location.host}`);
  ws.addEventListener('open', () => store.setConnected(true));
  ws.addEventListener('close', () => {
    store.setConnected(false);
    setTimeout(connectWebSocket, 2500);
  });
  ws.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg?.type === 'state' && msg.data) store.setDb(msg.data);
    } catch {}
  });
}

(async function bootstrap() {
  render(store.getState());
  try {
    const [dbState] = await Promise.all([api.getState(), api.getVoices()]);
    store.setDb(dbState);
  } catch {
    render(store.getState());
  }
  connectWebSocket();
})();
