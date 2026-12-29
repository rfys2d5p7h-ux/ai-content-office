import {
  DEFAULT_MUSIC,
  escapeHtml,
  getEffectiveStatus,
  getFeedUrl,
  getStatusLabel,
  getStoriesUrl,
  normalizeLayout
} from '../core/ui-core.js';

let studioTags = [];
let studioExtraTags = [];
let studioKeywords = '';

export function renderDepartmentsView(container, state, api, voices, handlers) {
  const deptId = state.selectedDepartmentId || 'content';
  const sessions = Array.isArray(state.db.sessions) ? state.db.sessions : [];
  const voiceOpts = Object.entries(voices)
    .map(([k, v]) => `<option value="${escapeHtml(k)}" ${state.drafts.voicePreset === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`)
    .join('');

  if (deptId === 'content') {
    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2 style="margin:0;">Content (Tworzenie treści)</h2>
          <span class="badge">${sessions.length}</span>
        </div>

        <form class="card" style="background:var(--surface-2);" data-video-form enctype="multipart/form-data">
          <h3 style="margin:0;">Nowe wideo (9:16 i 4:5)</h3>
          <label class="field-label">Nagłówek (po wpisaniu pobierze słowa kluczowe i tagi)</label>
          <div style="display:flex;gap:8px;">
            <input type="text" name="title" class="input" data-kw-title placeholder="Np. Nowa kolekcja butów PL" required />
            <button type="button" class="btn btn-sm" data-kw-fetch>Pobierz tagi</button>
          </div>
          <label class="field-label">Słowa kluczowe</label>
          <input type="text" name="keywords" class="input" data-kw-input value="${escapeHtml(studioKeywords)}" placeholder="promocja, opinie, nowość" />

          <div class="field-label">Wybrane tagi (kliknij × aby usunąć)</div>
          <div class="tags-wrap" data-tags-selected>
            ${studioTags.map((t) => `<button type="button" class="tag-chip" data-rm-studio-tag="${escapeHtml(t)}">#${escapeHtml(t.replace(/\s+/g, ''))} ×</button>`).join('') || '<span class="muted small-meta">Brak wybranych tagów</span>'}
          </div>
          ${studioExtraTags.length ? `
            <div class="field-label">10 dodatkowych tagów (kliknij aby dodać)</div>
            <div class="tags-wrap">
              ${studioExtraTags.map((t) => `<button type="button" class="tag-chip" data-add-studio-tag="${escapeHtml(t)}">+ #${escapeHtml(t.replace(/\s+/g, ''))}</button>`).join('')}
            </div>
          ` : ''}

          <div class="form-row-2">
            <div><label class="field-label">Cena</label><input type="text" name="price" class="input" placeholder="199 zł" /></div>
            <div><label class="field-label">CTA</label><input type="text" name="endSlideText" class="input" placeholder="Sprawdź w linku w bio" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="field-label">Plik wideo</label><input type="file" name="video" accept="video/*" class="input" required /></div>
            <div><label class="field-label">Slajd końcowy (opcjonalnie)</label><input type="file" name="endSlide" accept="image/*" class="input" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="field-label">Głos lektora</label><select name="voicePreset" class="input">${voiceOpts}</select></div>
            <div><label class="field-label">Czas slajdu końcowego (s)</label><input type="number" name="endSlideSec" min="1" max="15" value="4" class="input" /></div>
          </div>
          <div class="checks-row">
            <label><input type="checkbox" name="subtitles" checked /> Napisy</label>
            <label><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
          </div>
          <button type="submit" class="btn btn-primary">Uruchom wideo</button>
        </form>

        <form class="card" style="background:var(--surface-2);" data-slideshow-form enctype="multipart/form-data">
          <h3 style="margin:0;">Pokaz slajdów (MP4 + GIF)</h3>
          <input type="text" name="title" class="input" placeholder="Tytuł pokazu slajdów" required />
          <input type="text" name="slideTextsJson" class="input" placeholder="Teksty na slajdach (oddzielone przecinkiem)" />
          <div class="form-row-2">
            <select name="size" class="input"><option value="1080x1350">4:5 (Feed)</option><option value="1080x1920">9:16 (Stories)</option></select>
            <input type="file" name="photos" accept="image/*" multiple class="input" required />
          </div>
          <button type="submit" class="btn btn-primary">Generuj pokaz slajdów</button>
        </form>
      </div>
    `;

    const kwTitle = container.querySelector('[data-kw-title]');
    const loadKeywords = async () => {
      const q = String(kwTitle?.value || '').trim();
      if (!q) return;
      const res = await fetch(`/api/keywords/suggest?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => ({ primary: [], extra: [] }));
      studioKeywords = (res.primary || []).join(', ');
      studioTags = [...(res.primary || [])];
      studioExtraTags = (res.extra || []).slice(0, 10);
      handlers.rerender();
    };
    container.querySelector('[data-kw-fetch]')?.addEventListener('click', loadKeywords);
    kwTitle?.addEventListener('blur', () => { if (!studioTags.length && kwTitle.value.trim()) loadKeywords(); });

    container.querySelectorAll('[data-rm-studio-tag]').forEach((b) => b.addEventListener('click', () => {
      const t = b.dataset.rmStudioTag;
      studioTags = studioTags.filter((x) => x !== t);
      if (!studioExtraTags.includes(t) && studioExtraTags.length < 10) studioExtraTags.push(t);
      handlers.rerender();
    }));
    container.querySelectorAll('[data-add-studio-tag]').forEach((b) => b.addEventListener('click', () => {
      const t = b.dataset.addStudioTag;
      studioExtraTags = studioExtraTags.filter((x) => x !== t);
      if (!studioTags.includes(t)) studioTags.push(t);
      handlers.rerender();
    }));

    container.querySelector('[data-video-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      fd.set('subtitles', String(Boolean(e.target.querySelector('[name="subtitles"]')?.checked)));
      fd.set('voiceover', String(Boolean(e.target.querySelector('[name="voiceover"]')?.checked)));
      fd.set('suggestedTags', JSON.stringify(studioTags));
      fd.set('musicUrl', state.drafts.musicUrl || DEFAULT_MUSIC[0].url);
      fd.set('endSlideLayout', JSON.stringify(normalizeLayout(state.drafts.endSlideLayout)));
      const s = await api.createVideoSession(fd);
      handlers.notify(`Uruchomiono: ${s.headline || s.title}`);
      handlers.openTab('sessions');
    });

    container.querySelector('[data-slideshow-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const [w, h] = String(fd.get('size') || '1080x1350').split('x');
      fd.set('width', w);
      fd.set('height', h);
      const texts = String(fd.get('slideTextsJson') || '').split(',').map((s) => s.trim()).filter(Boolean);
      fd.set('slideTexts', JSON.stringify(texts));
      fd.set('suggestedTags', JSON.stringify(studioTags));
      const s = await api.createSlideshowSession(fd);
      handlers.notify(`Uruchomiono pokaz: ${s.headline || s.title}`);
      handlers.openTab('sessions');
    });
    return;
  }

  if (deptId === 'marketing') {
    const approved = sessions.filter((s) => ['approved_unpublished', 'published'].includes(getEffectiveStatus(s)));
    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2 style="margin:0;">Marketing — zaakceptowane wideo</h2>
          <span class="badge">${approved.length}</span>
        </div>
        <div class="ready-list">
          ${approved.length ? approved.map((s) => {
            const st = getEffectiveStatus(s);
            const scheduleText = s.publishAt ? `Publikacja: ${escapeHtml(s.publishAt.replace('T', ' '))}` : 'Bez opóźnienia';
            return `
              <div class="ready-item">
                <div class="row-between">
                  <div>
                    <strong>${escapeHtml(s.headline || s.title)}</strong>
                    <div class="muted small-meta">${escapeHtml(getStatusLabel(st))}</div>
                  </div>
                  <div style="text-align:right;">
                    <span class="badge">${scheduleText}</span>
                  </div>
                </div>
                <div class="form-row-2">
                  <div><span class="field-label">Stories (9:16)</span>${getStoriesUrl(s) ? `<video controls playsinline class="session-video" src="${escapeHtml(getStoriesUrl(s))}"></video>` : ''}</div>
                  <div><span class="field-label">Feed (4:5)</span>${getFeedUrl(s) ? `<video controls playsinline class="session-video" src="${escapeHtml(getFeedUrl(s))}"></video>` : ''}</div>
                </div>
                <div class="btn-row">
                  <button type="button" class="btn btn-sm" data-preview-session="${escapeHtml(s.id)}">Podgląd w telefonie</button>
                  ${st === 'approved_unpublished' ? `<button type="button" class="btn btn-primary btn-sm" data-publish-session="${escapeHtml(s.id)}">Opublikuj teraz</button>` : ''}
                </div>
              </div>
            `;
          }).join('') : '<div class="muted small-meta">Brak zatwierdzonych materiałów.</div>'}
        </div>
      </div>
    `;
    container.querySelectorAll('[data-preview-session]').forEach((b) => {
      const s = sessions.find((x) => x.id === b.dataset.previewSession);
      b.addEventListener('click', () => s && handlers.openPreview(s));
    });
    container.querySelectorAll('[data-publish-session]').forEach((b) => b.addEventListener('click', () => handlers.publishSession(b.dataset.publishSession)));
    return;
  }

  if (deptId === 'analytics') {
    const published = sessions.filter((s) => getEffectiveStatus(s) === 'published');
    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2 style="margin:0;">Analiza — metryki Meta API</h2>
          <button type="button" class="btn btn-sm" data-refresh-meta>Odśwież teraz</button>
        </div>
        <div class="ready-list">
          ${published.length ? published.map((s) => `
            <div class="task-row">
              <div class="task-main">
                <strong>${escapeHtml(s.headline || s.title)}</strong>
                <span class="muted small-meta">Opublikowano: ${escapeHtml((s.publishedAt || '').slice(0, 16).replace('T', ' ') || '—')}</span>
              </div>
              <div style="display:flex;gap:12px;">
                <span class="badge">👁 ${Number(s.metrics?.views) || 0}</span>
                <span class="badge">❤️ ${Number(s.metrics?.likes) || 0}</span>
              </div>
            </div>
          `).join('') : '<div class="muted small-meta">Brak opublikowanych wideo. Metryki pojawią się po publikacji w Meta.</div>'}
        </div>
      </div>
    `;
    container.querySelector('[data-refresh-meta]')?.addEventListener('click', handlers.refreshAnalytics);
    return;
  }

  container.innerHTML = `
    <div class="card">
      <h2 style="margin:0;">Księgowość</h2>
      <p class="muted">${escapeHtml(state.db.departmentReports?.accounting?.summary || 'Brak aktywnych raportów księgowych.')}</p>
    </div>
  `;
}
