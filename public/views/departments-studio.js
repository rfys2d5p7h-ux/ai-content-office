import {
  DEFAULT_MUSIC,
  escapeHtml,
  getEffectiveStatus,
  getStatusLabel,
  normalizeLayout,
  renderGrid3x3
} from '../core/ui-core.js';

let createExpanded = false;
let descriptionExpanded = false;
let studioMode = 'video';
let studioTitle = '';
let studioCaption = '';
let studioKeywords = '';
let studioPrice = '';
let studioCta = '';
let studioTags = [];
let studioExtraTags = [];
let studioTagVolumes = {};
let studioGridSlot = 'title';
let studioRatio = '9:16';
let studioSlideTexts = '';
let studioMediaUrls = [];

let studioTextColor = '#ffffff';
let studioBgHex = '#000000';
let studioBgOpacity = 0.74;

let studioVideoFile = null;
let studioEndSlideFile = null;
let studioPhotoFiles = [];

let studioMuteOriginalAudio = false;
let studioVideoMusicEnabled = true;
let studioVideoMusicUrl = '';

let studioSlideVoiceover = true;
let studioSlideMusicEnabled = true;
let studioSlideMusicUrl = '';

function hexToRgba(hex, opacity) {
  const clean = String(hex || '#000000').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  const a = Math.max(0, Math.min(1, Number(opacity)));
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

function posStyle(cell) {
  const r = Number(cell?.row ?? 1);
  const c = Number(cell?.col ?? 1);
  const top = r === 0 ? '8%' : r === 1 ? '44%' : '76%';
  const left = c === 0 ? '6%' : c === 1 ? '50%' : '94%';
  const tx = c === 0 ? '0%' : c === 1 ? '-50%' : '-100%';
  return `top:${top};left:${left};transform:translateX(${tx});`;
}

function revokeMediaUrls() {
  studioMediaUrls.forEach((u) => {
    try { URL.revokeObjectURL(u); } catch {}
  });
  studioMediaUrls = [];
}

function clearStoredFiles() {
  revokeMediaUrls();
  studioVideoFile = null;
  studioEndSlideFile = null;
  studioPhotoFiles = [];
}

function parseKeywordsList() {
  return [...new Set(
    String(studioKeywords || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  )];
}

function setKeywordsList(list) {
  const unique = [...new Set(list.map((s) => String(s || '').trim()).filter(Boolean))];
  studioKeywords = unique.join(', ');
}

function formatVolume(vol) {
  const n = Number(vol);
  if (!n) return '';
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function renderPhoneOverlay(layout) {
  const slides = studioSlideTexts.split(',').map((s) => s.trim()).filter(Boolean);
  const titleText = studioTitle || 'NagÅÃ³wek';
  const slideHint = studioMode === 'slideshow' && slides.length ? ` Â· ${slides[0]}` : '';
  const bg = hexToRgba(studioBgHex, studioBgOpacity);

  return `
    <div style="position:absolute;max-width:86%;padding:4px 8px;border-radius:6px;background:${bg};color:${escapeHtml(studioTextColor)};font-weight:700;font-size:12px;pointer-events:none;${posStyle(layout.title)}" data-pv-title>${escapeHtml(titleText + slideHint)}</div>
    <div style="position:absolute;max-width:86%;padding:3px 8px;border-radius:6px;background:${bg};color:${escapeHtml(studioTextColor)};font-weight:700;font-size:11px;pointer-events:none;${posStyle(layout.price)};${studioPrice ? '' : 'display:none;'}" data-pv-price>${escapeHtml(studioPrice)}</div>
    <div style="position:absolute;max-width:86%;padding:3px 8px;border-radius:6px;background:${bg};color:${escapeHtml(studioTextColor)};font-weight:700;font-size:11px;pointer-events:none;${posStyle(layout.cta)};${studioCta ? '' : 'display:none;'}" data-pv-cta>${escapeHtml(studioCta)}</div>
  `;
}

function renderHistoryList(sessions, emptyText) {
  if (!sessions.length) {
    return `<div class="muted small-meta">${escapeHtml(emptyText)}</div>`;
  }

  return `
    <div class="ready-list">
      ${sessions.map((s) => {
        const st = getEffectiveStatus(s);
        const isSlideshow = s.mode === 'slideshow';
        const createdAt = s.createdAt ? s.createdAt.slice(0, 16).replace('T', ' ') : 'â';
        const canPublish = st === 'approved_unpublished';

        return `
          <div class="ready-item" style="cursor:pointer;" data-open-history-preview="${escapeHtml(s.id)}">
            <div class="row-between" style="gap:10px;width:100%;">
              <div style="min-width:0;flex:1 1 200px;">
                <strong>${isSlideshow ? 'ð¼ï¸' : 'ð¬'} ${escapeHtml(s.headline || s.title || 'Bez tytuÅu')}</strong>
                <div class="muted small-meta">
                  ${escapeHtml(s.keywords || 'Brak sÅÃ³w kluczowych')}
                  ${s.price ? ` Â· <strong>${escapeHtml(s.price)}</strong>` : ''}
                  Â· ${escapeHtml(createdAt)}
                </div>
              </div>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
                <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
                ${canPublish ? `<button type="button" class="btn btn-primary btn-sm" data-publish-session="${escapeHtml(s.id)}">Opublikuj</button>` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderDepartmentsView(container, state, api, voices, handlers) {
  const deptId = state.selectedDepartmentId || 'content';
  const sessions = Array.isArray(state.db.sessions) ? state.db.sessions : [];
  const defaultVoice = state.drafts.voicePreset || state.db?.settings?.defaultVoice?.voiceId || 'pl_female';
  const voiceOpts = Object.entries(voices)
    .map(([k, v]) => `<option value="${escapeHtml(k)}" ${defaultVoice === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`)
    .join('');

  const musicList = Array.isArray(state.db.musicOptions) && state.db.musicOptions.length
    ? state.db.musicOptions
    : DEFAULT_MUSIC;
  const activeVideoMusicUrl = studioVideoMusicUrl || state.drafts.musicUrl || musicList[0]?.url || '';
  const activeSlideMusicUrl = studioSlideMusicUrl || state.drafts.musicUrl || musicList[0]?.url || '';

  const buildMusicOpts = (selectedUrl) => musicList
    .map((m) => `<option value="${escapeHtml(m.url)}" ${selectedUrl === m.url ? 'selected' : ''}>${escapeHtml(m.label || m.url)}</option>`)
    .join('');

  if (deptId === 'content') {
    const layout = normalizeLayout(state.drafts.endSlideLayout);
    const gridWidget = renderGrid3x3(layout, (row, col) => {
      if (typeof handlers.setEndLayoutCell === 'function') {
        handlers.setEndLayoutCell(studioGridSlot, row, col);
      } else {
        storeFallbackSetCell(state, row, col);
      }
      handlers.rerender();
    });
    const isFeed = studioRatio === '4:5';
    const mediaHtml = studioMediaUrls.length
      ? (studioMode === 'video'
          ? `<video src="${escapeHtml(studioMediaUrls[0])}" muted playsinline controls style="width:100%;height:100%;object-fit:contain;object-position:center;background:#000;"></video>`
          : `<img src="${escapeHtml(studioMediaUrls[0])}" alt="" style="width:100%;height:100%;object-fit:contain;object-position:center;background:#000;" />`)
      : '';

    const pendingCount = sessions.filter((s) =>
      ['pending_approval', 'processing', 'rework', 'compiling'].includes(getEffectiveStatus(s))
    ).length;

    const kwList = parseKeywordsList();
    const quickAddKw = [...new Set([...studioExtraTags, ...studioTags])].filter((t) => !kwList.includes(t)).slice(0, 8);

    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <h2 style="margin:0;">Content â historia materiaÅÃ³w</h2>
            <div class="muted small-meta">Razem: ${sessions.length} Â· Do akceptacji: ${pendingCount}</div>
          </div>
          <button type="button" class="btn btn-primary" data-toggle-create>
            ${createExpanded ? 'ZwiÅ tworzenie treÅci' : '+ UtwÃ³rz treÅÄ'}
          </button>
        </div>

        ${createExpanded ? `
          <div class="studio-layout">
            <div class="card" style="background:var(--surface-2);">
              <div class="card">
                <h3 style="margin:0;">1. WspÃ³lne dane</h3>
                <label class="field-label">Nazwa / nagÅÃ³wek</label>
                <div style="display:flex;gap:8px;">
                  <input type="text" class="input" data-common-title value="${escapeHtml(studioTitle)}" placeholder="Np. Nowa kolekcja butÃ³w PL" />
                  <button type="button" class="btn btn-sm" data-kw-fetch>Pobierz tagi</button>
                </div>

                <div class="form-row-2">
                  <div>
                    <label class="field-label">SÅowa kluczowe (kliknij Ã aby usunÄÄ)</label>
                    <input type="text" class="input" data-common-kw value="${escapeHtml(studioKeywords)}" placeholder="promocja, opinie, nowoÅÄ" />
                    <div class="tags-wrap" style="margin-top:6px;">
                      ${kwList.map((k) => `<button type="button" class="tag-chip" data-rm-kw="${escapeHtml(k)}">${escapeHtml(k)} Ã</button>`).join('') || '<span class="muted small-meta">Brak sÅÃ³w kluczowych</span>'}
                    </div>
                    ${quickAddKw.length ? `
                      <div class="tags-wrap" style="margin-top:6px;">
                        ${quickAddKw.map((k) => `<button type="button" class="tag-chip" data-add-kw="${escapeHtml(k)}">+ ${escapeHtml(k)}</button>`).join('')}
                      </div>
                    ` : ''}
                  </div>
                  <div>
                    <label class="field-label">Cena (opcjonalnie)</label>
                    <input type="text" class="input" data-common-price value="${escapeHtml(studioPrice)}" placeholder="199 zÅ" />
                  </div>
                </div>

                <label class="field-label">CTA na slajdzie koÅcowym (opcjonalnie)</label>
                <input type="text" class="input" data-common-cta value="${escapeHtml(studioCta)}" placeholder="SprawdÅº w linku w bio" />

                <div class="row-between" style="margin-top:4px;">
                  <span class="field-label" style="margin:0;">Opis (opcjonalnie)</span>
                  <button type="button" class="btn btn-ghost btn-sm" data-toggle-desc>${descriptionExpanded ? 'ZwiÅ opis' : 'RozwiÅ opis'}</button>
                </div>
                ${descriptionExpanded ? `
                  <textarea rows="3" class="input" data-common-caption placeholder="Opis posta do publikacji...">${escapeHtml(studioCaption)}</textarea>
                ` : ''}

                <div class="field-label">Aktualne tagi (z liczbÄ wyszukiwaÅ)</div>
                <div class="tags-wrap" data-studio-tags>
                  ${studioTags.map((t) => {
                    const vol = formatVolume(studioTagVolumes[t]);
                    return `<button type="button" class="tag-chip" data-rm-studio-tag="${escapeHtml(t)}">#${escapeHtml(t.replace(/\s+/g, ''))}${vol ? ` Â· ${vol}` : ''} Ã</button>`;
                  }).join('') || '<span class="muted small-meta">Brak wybranych tagÃ³w</span>'}
                </div>
                ${studioExtraTags.length ? `
                  <div class="field-label">Dodatkowe tagi</div>
                  <div class="tags-wrap">
                    ${studioExtraTags.map((t) => {
                      const vol = formatVolume(studioTagVolumes[t]);
                      return `<button type="button" class="tag-chip" data-add-studio-tag="${escapeHtml(t)}">+ #${escapeHtml(t.replace(/\s+/g, ''))}${vol ? ` Â· ${vol}` : ''}</button>`;
                    }).join('')}
                  </div>
                ` : ''}
              </div>

              <div class="card">
                <div class="row-between">
                  <h3 style="margin:0;">2. Wybierz ÅºrÃ³dÅo</h3>
                  <div class="segmented">
                    <button type="button" class="seg-btn ${studioMode === 'video' ? 'is-active' : ''}" data-mode="video">Wideo</button>
                    <button type="button" class="seg-btn ${studioMode === 'slideshow' ? 'is-active' : ''}" data-mode="slideshow">Pokaz slajdÃ³w</button>
                  </div>
                </div>

                ${studioMode === 'video' ? `
                  <form class="card" style="background:var(--surface-2);" data-video-form enctype="multipart/form-data">
                    <div class="form-row-2">
                      <div>
                        <label class="field-label">Plik wideo</label>
                        <label class="btn btn-sm" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;width:fit-content;">
                          <span>${studioVideoFile ? `â ${escapeHtml(studioVideoFile.name)}` : 'Wybierz plik wideo'}</span>
                          <input type="file" name="video" accept="video/*" data-video-file style="display:none;" />
                        </label>
                      </div>
                      <div>
                        <label class="field-label">Slajd koÅcowy (opcjonalnie)</label>
                        <label class="btn btn-sm" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;width:fit-content;">
                          <span>${studioEndSlideFile ? `â ${escapeHtml(studioEndSlideFile.name)}` : 'Wybierz obraz'}</span>
                          <input type="file" name="endSlide" accept="image/*" data-end-slide-file style="display:none;" />
                        </label>
                      </div>
                    </div>
                    <div class="form-row-2">
                      <div><label class="field-label">GÅos lektora</label><select name="voicePreset" class="input">${voiceOpts}</select></div>
                      <div><label class="field-label">Czas slajdu koÅcowego (s)</label><input type="number" name="endSlideSec" min="1" max="15" value="4" class="input" /></div>
                    </div>
                    <div class="checks-row">
                      <label><input type="checkbox" name="subtitles" checked /> Napisy</label>
                      <label><input type="checkbox" name="voiceover" checked /> Lektor PL</label>
                      <label><input type="checkbox" name="muteOriginalAudio" ${studioMuteOriginalAudio ? 'checked' : ''} /> UsuÅ oryginalny dÅºwiÄk wideo</label>
                      <label><input type="checkbox" name="musicEnabled" data-video-music-toggle ${studioVideoMusicEnabled ? 'checked' : ''} /> Muzyka w tle</label>
                    </div>
                    ${studioVideoMusicEnabled ? `
                      <div>
                        <label class="field-label">UtwÃ³r muzyczny z biblioteki</label>
                        <select name="musicUrl" class="input" data-video-music>${buildMusicOpts(activeVideoMusicUrl)}</select>
                      </div>
                    ` : ''}
                    <button type="submit" class="btn btn-primary">Uruchom wideo</button>
                  </form>
                ` : `
                  <form class="card" style="background:var(--surface-2);" data-slideshow-form enctype="multipart/form-data">
                    <label class="field-label">Teksty na slajdach (oddzielone przecinkiem)</label>
                    <input type="text" name="slideTextsJson" class="input" data-slide-texts value="${escapeHtml(studioSlideTexts)}" placeholder="Slajd 1, Slajd 2, Slajd 3" />
                    <div class="form-row-2">
                      <div>
                        <label class="field-label">Format</label>
                        <select name="size" class="input">
                          <option value="1080x1350">4:5 (Feed)</option>
                          <option value="1080x1920">9:16 (Stories)</option>
                        </select>
                      </div>
                      <div>
                        <label class="field-label">ZdjÄcia</label>
                        <label class="btn btn-sm" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;width:fit-content;">
                          <span>${studioPhotoFiles.length ? `â Wybrano: ${studioPhotoFiles.length} szt.` : 'Wybierz zdjÄcia'}</span>
                          <input type="file" name="photos" accept="image/*" multiple data-photos-file style="display:none;" />
                        </label>
                      </div>
                    </div>
                    <div class="form-row-2">
                      <div>
                        <label class="field-label">GÅos lektora</label>
                        <select name="voicePreset" class="input">${voiceOpts}</select>
                      </div>
                      <div>
                        <label class="field-label">Muzyka w tle</label>
                        <div class="checks-row" style="margin-top:4px;">
                          <label><input type="checkbox" name="musicEnabled" data-slide-music-toggle ${studioSlideMusicEnabled ? 'checked' : ''} /> WÅÄcz muzykÄ</label>
                        </div>
                      </div>
                    </div>
                    ${studioSlideMusicEnabled ? `
                      <div>
                        <label class="field-label">UtwÃ³r muzyczny z biblioteki</label>
                        <select name="musicUrl" class="input" data-slide-music>${buildMusicOpts(activeSlideMusicUrl)}</select>
                      </div>
                    ` : ''}
                    <div class="checks-row">
                      <label><input type="checkbox" name="voiceover" ${studioSlideVoiceover ? 'checked' : ''} /> Czytanie napisÃ³w (lektor)</label>
                    </div>
                    <button type="submit" class="btn btn-primary">Generuj pokaz slajdÃ³w</button>
                  </form>
                `}
              </div>
            </div>

            <div class="card studio-preview-col" style="background:var(--surface-2);">
              <div class="row-between">
                <strong>PodglÄd na Å¼ywo</strong>
                <div class="segmented">
                  <button type="button" class="seg-btn ${!isFeed ? 'is-active' : ''}" data-ratio="9:16">9:16</button>
                  <button type="button" class="seg-btn ${isFeed ? 'is-active' : ''}" data-ratio="4:5">4:5</button>
                </div>
              </div>

              <div style="display:flex;justify-content:center;">
                <div class="phone-frame">
                  <div style="display:flex;justify-content:space-between;padding:6px 14px;font-size:11px;color:#d6d3eb;">
                    <span>9:41</span><span><strong>Instagram</strong></span><span>5G</span>
                  </div>
                  <div class="phone-screen-studio" style="position:relative;aspect-ratio:${isFeed ? '4/5' : '9/16'};background:#000;overflow:hidden;">
                    ${mediaHtml}
                    ${renderPhoneOverlay(layout)}
                  </div>
                  <div class="phone-caption-box">
                    <div data-pv-caption style="white-space:pre-wrap;word-break:break-word;"><strong>Opis posta:</strong> ${escapeHtml(studioCaption || studioTitle || 'Opis posta')}</div>
                    <div class="muted" data-pv-tags>${escapeHtml(studioTags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' '))}</div>
                  </div>
                </div>
              </div>

              <div class="card">
                <div class="row-between">
                  <strong>Pozycja tekstu (3Ã3)</strong>
                  <div class="segmented">
                    ${[['title', 'T'], ['price', 'C'], ['cta', 'CTA']].map(([k, l]) => `<button type="button" class="seg-btn ${studioGridSlot === k ? 'is-active' : ''}" data-grid-slot="${k}">${l}</button>`).join('')}
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
                  <div data-studio-grid>${gridWidget.html}</div>
                  <div class="muted small-meta" style="display:grid;gap:2px;">
                    <span>T: r${layout.title.row + 1}c${layout.title.col + 1}</span>
                    <span>C: r${layout.price.row + 1}c${layout.price.col + 1}</span>
                    <span>CTA: r${layout.cta.row + 1}c${layout.cta.col + 1}</span>
                  </div>
                </div>

                <div class="form-row-2" style="margin-top:4px;">
                  <div>
                    <label class="field-label">Kolor tekstu</label>
                    <input type="color" class="input" style="padding:3px;height:36px;" data-text-color value="${escapeHtml(studioTextColor)}" />
                  </div>
                  <div>
                    <label class="field-label">Kolor tÅa</label>
                    <input type="color" class="input" style="padding:3px;height:36px;" data-bg-color value="${escapeHtml(studioBgHex)}" />
                  </div>
                </div>
                <div>
                  <label class="field-label">PrzezroczystoÅÄ tÅa: ${Math.round(studioBgOpacity * 100)}%</label>
                  <input type="range" min="0" max="1" step="0.02" value="${studioBgOpacity}" data-bg-opacity style="width:100%;" />
                </div>
              </div>
            </div>
          </div>
        ` : ''}

        ${renderHistoryList(sessions, 'Brak wideo i pokazÃ³w slajdÃ³w w historii. Kliknij â+ UtwÃ³rz treÅÄâ, aby dodaÄ pierwszy materiaÅ.')}
      </div>
    `;

    container.querySelector('[data-toggle-create]')?.addEventListener('click', () => {
      createExpanded = !createExpanded;
      if (!createExpanded) clearStoredFiles();
      handlers.rerender();
    });

    container.querySelectorAll('[data-open-history-preview]').forEach((card) => {
      const s = sessions.find((x) => x.id === card.dataset.openHistoryPreview);
      card.addEventListener('click', () => s && handlers.openPreview(s));
    });

    container.querySelectorAll('[data-publish-session]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        handlers.publishSession(b.dataset.publishSession);
      });
    });

    if (!createExpanded) return;

    const gm = container.querySelector('[data-studio-grid]');
    if (gm) gridWidget.bind(gm);

    const syncLivePreview = () => {
      const pvTitle = container.querySelector('[data-pv-title]');
      const pvPrice = container.querySelector('[data-pv-price]');
      const pvCta = container.querySelector('[data-pv-cta]');
      const pvCaption = container.querySelector('[data-pv-caption]');
      const pvTags = container.querySelector('[data-pv-tags]');
      const slides = studioSlideTexts.split(',').map((s) => s.trim()).filter(Boolean);
      const slideHint = studioMode === 'slideshow' && slides.length ? ` Â· ${slides[0]}` : '';
      const bg = hexToRgba(studioBgHex, studioBgOpacity);

      [pvTitle, pvPrice, pvCta].forEach((el) => {
        if (!el) return;
        el.style.color = studioTextColor;
        el.style.background = bg;
      });
      if (pvTitle) pvTitle.textContent = (studioTitle || 'NagÅÃ³wek') + slideHint;
      if (pvCaption) pvCaption.innerHTML = `<strong>Opis posta:</strong> ${escapeHtml(studioCaption || studioTitle || 'Opis posta')}`;
      if (pvPrice) {
        pvPrice.textContent = studioPrice;
        pvPrice.style.display = studioPrice ? '' : 'none';
      }
      if (pvCta) {
        pvCta.textContent = studioCta;
        pvCta.style.display = studioCta ? '' : 'none';
      }
      if (pvTags) {
        pvTags.textContent = studioTags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' ');
      }
    };

    container.querySelector('[data-toggle-desc]')?.addEventListener('click', () => {
      descriptionExpanded = !descriptionExpanded;
      handlers.rerender();
    });

    container.querySelector('[data-text-color]')?.addEventListener('input', (e) => {
      studioTextColor = e.target.value;
      syncLivePreview();
    });
    container.querySelector('[data-bg-color]')?.addEventListener('input', (e) => {
      studioBgHex = e.target.value;
      syncLivePreview();
    });
    container.querySelector('[data-bg-opacity]')?.addEventListener('input', (e) => {
      studioBgOpacity = Number(e.target.value);
      syncLivePreview();
    });

    container.querySelectorAll('[data-grid-slot]').forEach((b) => b.addEventListener('click', () => {
      studioGridSlot = b.dataset.gridSlot;
      handlers.rerender();
    }));
    container.querySelectorAll('[data-ratio]').forEach((b) => b.addEventListener('click', () => {
      studioRatio = b.dataset.ratio;
      handlers.rerender();
    }));
    container.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      studioMode = b.dataset.mode;
      clearStoredFiles();
      handlers.rerender();
    }));

    container.querySelector('[data-common-title]')?.addEventListener('input', (e) => {
      studioTitle = e.target.value;
      syncLivePreview();
    });
    container.querySelector('[data-common-caption]')?.addEventListener('input', (e) => {
      studioCaption = e.target.value;
      syncLivePreview();
    });
    container.querySelector('[data-common-kw]')?.addEventListener('input', (e) => {
      studioKeywords = e.target.value;
    });
    container.querySelector('[data-common-price]')?.addEventListener('input', (e) => {
      studioPrice = e.target.value;
      syncLivePreview();
    });
    container.querySelector('[data-common-cta]')?.addEventListener('input', (e) => {
      studioCta = e.target.value;
      syncLivePreview();
    });
    container.querySelector('[data-slide-texts]')?.addEventListener('input', (e) => {
      studioSlideTexts = e.target.value;
      syncLivePreview();
    });

    container.querySelectorAll('[data-rm-kw]').forEach((b) => b.addEventListener('click', () => {
      setKeywordsList(parseKeywordsList().filter((k) => k !== b.dataset.rmKw));
      handlers.rerender();
    }));
    container.querySelectorAll('[data-add-kw]').forEach((b) => b.addEventListener('click', () => {
      setKeywordsList([...parseKeywordsList(), b.dataset.addKw]);
      handlers.rerender();
    }));

    container.querySelector('[data-video-music-toggle]')?.addEventListener('change', (e) => {
      studioVideoMusicEnabled = Boolean(e.target.checked);
      handlers.rerender();
    });
    container.querySelector('[data-video-music]')?.addEventListener('change', (e) => {
      studioVideoMusicUrl = e.target.value;
    });
    container.querySelector('[data-video-form] [name="muteOriginalAudio"]')?.addEventListener('change', (e) => {
      studioMuteOriginalAudio = Boolean(e.target.checked);
    });

    container.querySelector('[data-slide-music-toggle]')?.addEventListener('change', (e) => {
      studioSlideMusicEnabled = Boolean(e.target.checked);
      handlers.rerender();
    });
    container.querySelector('[data-slide-music]')?.addEventListener('change', (e) => {
      studioSlideMusicUrl = e.target.value;
    });
    container.querySelector('[data-slideshow-form] [name="voiceover"]')?.addEventListener('change', (e) => {
      studioSlideVoiceover = Boolean(e.target.checked);
    });

    container.querySelector('[data-video-file]')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) {
        revokeMediaUrls();
        studioVideoFile = f;
        studioMediaUrls = [URL.createObjectURL(f)];
      }
      handlers.rerender();
    });

    container.querySelector('[data-end-slide-file]')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) studioEndSlideFile = f;
      handlers.rerender();
    });

    container.querySelector('[data-photos-file]')?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length) {
        revokeMediaUrls();
        studioPhotoFiles = files;
        studioMediaUrls = files.map((f) => URL.createObjectURL(f));
      }
      handlers.rerender();
    });

    const loadKeywords = async () => {
      const q = String(studioTitle || '').trim();
      if (!q) return;
      const res = await fetch(`/api/keywords/suggest?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .catch(() => ({ primary: [], extra: [], volumes: {} }));
      studioTagVolumes = { ...studioTagVolumes, ...(res.volumes || {}) };
      if (!studioKeywords.trim()) {
        studioKeywords = (res.primary || []).join(', ');
      }
      studioTags = [...(res.primary || [])];
      studioExtraTags = (res.extra || []).slice(0, 10);
      handlers.rerender();
    };
    container.querySelector('[data-kw-fetch]')?.addEventListener('click', loadKeywords);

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
      const videoFile = studioVideoFile || e.target.querySelector('[name="video"]')?.files?.[0];
      if (!videoFile) {
        handlers.notify('Wybierz plik wideo przed uruchomieniem.');
        return;
      }

      const fd = new FormData();
      fd.append('video', videoFile);
      const endSlide = studioEndSlideFile || e.target.querySelector('[name="endSlide"]')?.files?.[0];
      if (endSlide) fd.append('endSlide', endSlide);

      const musicEnabled = Boolean(e.target.querySelector('[name="musicEnabled"]')?.checked);
      const muteOrig = Boolean(e.target.querySelector('[name="muteOriginalAudio"]')?.checked);
      const chosenMusic = e.target.querySelector('[name="musicUrl"]')?.value || studioVideoMusicUrl || state.drafts.musicUrl || DEFAULT_MUSIC[0].url;

      fd.set('title', studioTitle || videoFile.name || 'Wideo');
      fd.set('caption', studioCaption);
      fd.set('keywords', studioKeywords);
      fd.set('price', studioPrice);
      fd.set('endSlideText', studioCta);
      fd.set('textColor', studioTextColor);
      fd.set('textBgColor', hexToRgba(studioBgHex, studioBgOpacity));
      fd.set('voicePreset', e.target.querySelector('[name="voicePreset"]')?.value || state.drafts.voicePreset || 'pl_female');
      fd.set('endSlideSec', e.target.querySelector('[name="endSlideSec"]')?.value || '4');
      fd.set('subtitles', String(Boolean(e.target.querySelector('[name="subtitles"]')?.checked)));
      fd.set('voiceover', String(Boolean(e.target.querySelector('[name="voiceover"]')?.checked)));
      fd.set('muteOriginalAudio', String(muteOrig));
      fd.set('musicEnabled', String(musicEnabled));
      fd.set('suggestedTags', JSON.stringify(studioTags));
      fd.set('musicUrl', musicEnabled ? chosenMusic : '');
      fd.set('endSlideLayout', JSON.stringify(normalizeLayout(state.drafts.endSlideLayout)));

      const s = await api.createVideoSession(fd);
      clearStoredFiles();
      createExpanded = false;
      handlers.notify(`Uruchomiono: ${s.headline || s.title}`);
      handlers.openTab('departments');
    });

    container.querySelector('[data-slideshow-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const photos = studioPhotoFiles.length
        ? studioPhotoFiles
        : Array.from(e.target.querySelector('[name="photos"]')?.files || []);
      if (!photos.length) {
        handlers.notify('Wybierz zdjÄcia do pokazu slajdÃ³w.');
        return;
      }

      const fd = new FormData();
      photos.forEach((f) => fd.append('photos', f));

      const [w, h] = String(e.target.querySelector('[name="size"]')?.value || '1080x1350').split('x');
      const voiceoverChecked = Boolean(e.target.querySelector('[name="voiceover"]')?.checked);
      const musicEnabled = Boolean(e.target.querySelector('[name="musicEnabled"]')?.checked);
      const chosenMusic = e.target.querySelector('[name="musicUrl"]')?.value || studioSlideMusicUrl || state.drafts.musicUrl || DEFAULT_MUSIC[0].url;

      fd.set('title', studioTitle || 'Pokaz slajdÃ³w');
      fd.set('caption', studioCaption);
      fd.set('keywords', studioKeywords);
      fd.set('price', studioPrice);
      fd.set('endSlideText', studioCta);
      fd.set('textColor', studioTextColor);
      fd.set('textBgColor', hexToRgba(studioBgHex, studioBgOpacity));
      fd.set('width', w);
      fd.set('height', h);
      fd.set('voicePreset', e.target.querySelector('[name="voicePreset"]')?.value || state.drafts.voicePreset || 'pl_female');
      fd.set('voiceover', String(voiceoverChecked));
      fd.set('musicEnabled', String(musicEnabled));
      fd.set('musicUrl', musicEnabled ? chosenMusic : '');
      fd.set('endSlideLayout', JSON.stringify(normalizeLayout(state.drafts.endSlideLayout)));

      const rawTexts = String(e.target.querySelector('[name="slideTextsJson"]')?.value ?? studioSlideTexts ?? '');
      const texts = rawTexts.split(',').map((s) => s.trim()).filter(Boolean);
      fd.set('slideTexts', JSON.stringify(texts));
      fd.set('suggestedTags', JSON.stringify(studioTags));

      const s = await api.createSlideshowSession(fd);
      clearStoredFiles();
      createExpanded = false;
      handlers.notify(`Uruchomiono pokaz: ${s.headline || s.title}`);
      handlers.openTab('departments');
    });
    return;
  }

  if (deptId === 'marketing') {
    const approved = sessions.filter((s) => ['approved_unpublished', 'published'].includes(getEffectiveStatus(s)));
    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2 style="margin:0;">Marketing â zaakceptowane wideo</h2>
          <span class="badge">${approved.length}</span>
        </div>
        <div class="ready-list">
          ${approved.length ? approved.map((s) => {
            const st = getEffectiveStatus(s);
            const scheduleText = s.publishAt ? `Publikacja: ${escapeHtml(s.publishAt.replace('T', ' '))}` : 'Bez opÃ³Åºnienia';
            return `
              <div class="ready-item" style="cursor:pointer;" data-open-marketing-preview="${escapeHtml(s.id)}">
                <div class="row-between" style="gap:10px;width:100%;">
                  <div style="min-width:0;flex:1 1 200px;">
                    <strong>${escapeHtml(s.headline || s.title)}</strong>
                    <div class="muted small-meta">${scheduleText}</div>
                  </div>
                  <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
                    <span class="status-pill status-${escapeHtml(st)}">${escapeHtml(getStatusLabel(st))}</span>
                    ${st === 'approved_unpublished' ? `<button type="button" class="btn btn-primary btn-sm" data-publish-session="${escapeHtml(s.id)}">Opublikuj teraz</button>` : ''}
                  </div>
                </div>
              </div>
            `;
          }).join('') : '<div class="muted small-meta">Brak zatwierdzonych materiaÅÃ³w.</div>'}
        </div>
      </div>
    `;
    container.querySelectorAll('[data-open-marketing-preview]').forEach((card) => {
      const s = sessions.find((x) => x.id === card.dataset.openMarketingPreview);
      card.addEventListener('click', () => s && handlers.openPreview(s));
    });
    container.querySelectorAll('[data-publish-session]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        handlers.publishSession(b.dataset.publishSession);
      });
    });
    return;
  }

  if (deptId === 'analytics') {
    const published = sessions.filter((s) => getEffectiveStatus(s) === 'published');
    container.innerHTML = `
      <div class="card">
        <div class="card-head">
          <h2 style="margin:0;">Analiza â metryki Meta API</h2>
          <button type="button" class="btn btn-sm" data-refresh-meta>OdÅwieÅ¼ teraz</button>
        </div>
        <div class="ready-list">
          ${published.length ? published.map((s) => `
            <div class="task-row">
              <div class="task-main">
                <strong>${escapeHtml(s.headline || s.title)}</strong>
                <span class="muted small-meta">Opublikowano: ${escapeHtml((s.publishedAt || '').slice(0, 16).replace('T', ' ') || 'â')}</span>
              </div>
              <div style="display:flex;gap:12px;">
                <span class="badge">ðï¸ ${Number(s.metrics?.views) || 0}</span>
                <span class="badge">â¤ï¸ ${Number(s.metrics?.likes) || 0}</span>
              </div>
            </div>
          `).join('') : '<div class="muted small-meta">Brak opublikowanych wideo. Metryki pojawiÄ siÄ po publikacji w Meta.</div>'}
        </div>
      </div>
    `;
    container.querySelector('[data-refresh-meta]')?.addEventListener('click', handlers.refreshAnalytics);
    return;
  }

  container.innerHTML = `
    <div class="card">
      <h2 style="margin:0;">KsiÄgowoÅÄ</h2>
      <p class="muted">${escapeHtml(state.db.departmentReports?.accounting?.summary || 'Brak aktywnych raportÃ³w ksiÄgowych.')}</p>
    </div>
  `;
}

function storeFallbackSetCell(state, row, col) {
  const norm = normalizeLayout(state.drafts.endSlideLayout);
  norm[studioGridSlot] = { row, col };
  state.drafts.endSlideLayout = norm;
  try {
    const raw = JSON.parse(localStorage.getItem('studiopro_pl_state_v3') || '{}');
    raw.endSlideLayout = norm;
    localStorage.setItem('studiopro_pl_state_v3', JSON.stringify(raw));
  } catch {}
}
