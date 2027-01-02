import {
  buildTags,
  escapeHtml,
  getEffectiveStatus,
  getFeedUrl,
  getStatusLabel,
  getStoriesUrl,
  normalizeLayout,
  renderGrid3x3
} from '../app.js';

let activeVideoObjectUrl = null;
let pendingVideoFile = null;
let pendingEndSlideFile = null;
let pendingPhotoFiles = [];
let activeLayoutSlot = 'title';

function setLiveVideoPreviewUrl(videoEl, file) {
  if (activeVideoObjectUrl) {
    URL.revokeObjectURL(activeVideoObjectUrl);
    activeVideoObjectUrl = null;
  }
  if (!videoEl) return;
  if (!file) {
    videoEl.removeAttribute('src');
    videoEl.classList.add('hidden');
    return;
  }
  activeVideoObjectUrl = URL.createObjectURL(file);
  videoEl.src = activeVideoObjectUrl;
  videoEl.classList.remove('hidden');
  videoEl.load();
  videoEl.play?.().catch(() => {});
}

function layoutToCss(pos) {
  const row = Math.max(0, Math.min(2, Number(pos?.row ?? 1)));
  const col = Math.max(0, Math.min(2, Number(pos?.col ?? 1)));

  const left = col === 0 ? '10px' : col === 2 ? 'auto' : '50%';
  const right = col === 2 ? '10px' : 'auto';
  const top = row === 0 ? '14px' : row === 2 ? 'auto' : '50%';
  const bottom = row === 2 ? '18px' : 'auto';

  const tx = col === 1 ? '-50%' : '0';
  const ty = row === 1 ? '-50%' : '0';

  return `position:absolute;z-index:2;left:${left};right:${right};top:${top};bottom:${bottom};transform:translate(${tx},${ty});max-width:calc(100% - 20px);`;
}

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

function estimateSearchVolume(title = '') {
  const clean = String(title).trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).filter(Boolean).length;
  const base = Math.max(120, clean.length * 45);
  return Math.round(base / Math.max(1, words * 0.7));
}

function parseTagsInput(raw) {
  return String(raw || '')
    .split(/[,\n#]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function getMetaConnectionStatus(state, targets) {
  const dbInteg = state.db?.integrations || {};
  const settingsInteg = state.db?.settings?.integrations || {};
  const meta = dbInteg.meta || {};

  const igConnected = Boolean(
    settingsInteg.instagramConnected ??
      settingsInteg.instagramToken ??
      dbInteg.instagram?.connected ??
      meta.instagramConnected ??
      meta.connected ??
      settingsInteg.metaConnected
  );
  const fbConnected = Boolean(
    settingsInteg.facebookConnected ??
      settingsInteg.facebookToken ??
      dbInteg.facebook?.connected ??
      meta.facebookConnected ??
      meta.connected ??
      settingsInteg.metaConnected
  );

  const missing = [];
  if (targets.includes('instagram') && !igConnected) missing.push('Instagram API');
  if (targets.includes('facebook') && !fbConnected) missing.push('Facebook API');
  return { ok: missing.length === 0, missing, igConnected, fbConnected };
}

function getMarketingSessions(state) {
  const all = Array.isArray(state.db?.sessions) ? state.db.sessions : [];
  const doneSessionIds = new Set(
    (Array.isArray(state.db?.scrumTasks) ? state.db.scrumTasks : [])
      .filter((t) => t.status === 'done' && t.sessionId)
      .map((t) => t.sessionId)
  );

  return all.filter((s) => {
    const st = getEffectiveStatus(s);
    return (
      s.departmentId === 'marketing' ||
      Boolean(s.readyForMarketing) ||
      doneSessionIds.has(s.id) ||
      st === 'approved_unpublished' ||
      st === 'published'
    );
  });
}

function renderAccountingPanel(state, api) {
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

      <form data-invoice-upload-form class="panel">
        <label class="field-label">Automatyczny OCR faktury (PDF / JPG / PNG)</label>
        <div class="btn-row">
          <input type="file" name="invoiceFile" accept=".pdf,image/*" class="input" />
          <button type="submit" class="btn btn-sm">Wgraj i rozpoznaj</button>
        </div>
      </form>

      <form data-ocr-form class="panel">
        <label class="field-label">Tekst OCR / paragon (ręczne wpisanie tylko dla paragonów)</label>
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

function renderMarketingPanel(state) {
  const readySessions = getMarketingSessions(state);
  const scheduled = Array.isArray(state.db?.scheduledPublications)
    ? state.db.scheduledPublications
    : [];
  const statusCheck = getMetaConnectionStatus(state, ['instagram', 'facebook']);

  return `
    <section class="card">
      <div class="card-head">
        <div>
          <h3 style="margin:0;">Marketing • Publikacje (Instagram / Facebook)</h3>
          <div class="muted small-meta">
            Gotowe materiały: ${readySessions.length} • Zaplanowane: ${scheduled.length}
          </div>
        </div>
        <div class="btn-row">
          <span class="badge">${statusCheck.igConnected ? 'IG API OK' : 'Brak IG API'}</span>
          <span class="badge">${statusCheck.fbConnected ? 'FB API OK' : 'Brak FB API'}</span>
        </div>
      </div>

      <div class="alert-error hidden" data-marketing-error style="margin-bottom:12px;"></div>

      <form data-marketing-schedule-form class="panel">
        <div class="form-row-2">
          <div>
            <label class="field-label">Materiał z «Gotowe»</label>
            <select name="sessionId" class="input" required>
              ${readySessions.length
                ? readySessions.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.headline || s.title || s.id)}</option>`).join('')
                : '<option value="">Brak materiałów gotowych do publikacji</option>'}
            </select>
          </div>
          <div>
            <label class="field-label">Kanał publikacji</label>
            <select name="channel" class="input">
              <option value="both">Instagram + Facebook</option>
              <option value="instagram">Tylko Instagram</option>
              <option value="facebook">Tylko Facebook</option>
            </select>
          </div>
        </div>

        <div class="form-row-2">
          <div>
            <label class="field-label">Data i godzina publikacji</label>
            <input type="datetime-local" name="publishAt" class="input" required />
          </div>
          <div style="display:flex;align-items:flex-end;">
            <button type="submit" class="btn btn-primary btn-sm" ${!readySessions.length ? 'disabled' : ''}>
              Zaplanuj publikację
            </button>
          </div>
        </div>
      </form>

      <div class="ready-list">
        ${scheduled.length ? scheduled.map((job) => `
          <div class="approval-row">
            <div>
              <strong>${escapeHtml(job.title || job.sessionId)}</strong>
              <div class="muted small-meta">
                Kanały: ${escapeHtml((job.channels || []).join(' + '))} • Termin: ${formatDate(job.publishAt)}
              </div>
            </div>
            <span class="badge">${escapeHtml(job.status || 'scheduled')}</span>
          </div>
        `).join('') : '<div class="muted small-meta">Brak zaplanowanych publikacji.</div>'}
      </div>
    </section>
  `;
}

export function renderDepartmentsView(container, state, api, voices, handlers) {
  const deptId = state.selectedDepartmentId || 'content';
  const depts = Array.isArray(state.db?.departments) ? state.db.departments : [];
  const dept = depts.find((d) => d.id === deptId) || { id: deptId, name: deptId };
  const isAccounting = deptId === 'accounting';
  const isMarketing = deptId === 'marketing';

  const sessions = isMarketing
    ? getMarketingSessions(state)
    : (Array.isArray(state.db?.sessions) ? state.db.sessions : []).filter((s) => s.departmentId === deptId);

  const musicOptions = Array.isArray(state.db?.musicOptions) ? state.db.musicOptions : [];
  const voiceEntries = Object.entries(voices || {});
  const layout = normalizeLayout(state.drafts?.endSlideLayout);

  const initialDraft = state.drafts?.studioPreview || {
    title: '',
    caption: '',
    voiceoverText: '',
    keywords: '',
    suggestedTags: [],
    endSlideText: '',
    endSlideSec: 4,
    publishAt: '',
    price: '',
    voicePreset: 'pl_female',
    musicUrl: '',
    subtitles: false,
    voiceover: false,
    musicEnabled: true,
    muteOriginalAudio: false,
    textColor: '#ffffff',
    textBgColor: '#111827'
  };
  const initialTags = Array.isArray(initialDraft.suggestedTags) && initialDraft.suggestedTags.length
    ? initialDraft.suggestedTags
    : (typeof buildTags === 'function' ? buildTags({ title: initialDraft.title }, initialDraft) : []);
  const initialVolume = estimateSearchVolume(initialDraft.title || initialDraft.keywords);

  const videoFormRef = () => container.querySelector('[data-video-form]');

  const syncFormToDraft = () => {
    const form = videoFormRef();
    if (!form) return;
    const rawTags = String(form.querySelector('[name="suggestedTags"]')?.value || '');
    const patch = {
      title: String(form.querySelector('[name="title"]')?.value || ''),
      caption: String(form.querySelector('[name="caption"]')?.value || ''),
      voiceoverText: String(form.querySelector('[name="voiceoverText"]')?.value || ''),
      keywords: String(form.querySelector('[name="keywords"]')?.value || ''),
      suggestedTags: parseTagsInput(rawTags),
      price: String(form.querySelector('[name="price"]')?.value || ''),
      voicePreset: String(form.querySelector('[name="voicePreset"]')?.value || 'pl_female'),
      endSlideText: String(form.querySelector('[name="endSlideText"]')?.value || ''),
      endSlideSec: Number(form.querySelector('[name="endSlideSec"]')?.value || 4),
      publishAt: String(form.querySelector('[name="publishAt"]')?.value || ''),
      textColor: String(form.querySelector('[name="textColor"]')?.value || '#ffffff'),
      textBgColor: String(form.querySelector('[name="textBgColor"]')?.value || '#111827'),
      subtitles: Boolean(form.querySelector('[name="subtitles"]')?.checked),
      voiceover: Boolean(form.querySelector('[name="voiceover"]')?.checked),
      musicEnabled: Boolean(form.querySelector('[name="musicEnabled"]')?.checked),
      muteOriginalAudio: Boolean(form.querySelector('[name="muteOriginalAudio"]')?.checked),
      musicUrl: String(form.querySelector('[name="musicUrl"]')?.value || '')
    };
    state.drafts = state.drafts || {};
    state.drafts.studioPreview = { ...(state.drafts.studioPreview || {}), ...patch };
    handlers.setStudioDraft?.(patch);
  };

  const applyLayoutCell = (row, col) => {
    syncFormToDraft();
    state.drafts = state.drafts || {};
    state.drafts.endSlideLayout = {
      ...layout,
      [activeLayoutSlot]: { row, col }
    };
    handlers.setEndLayoutCell?.(activeLayoutSlot, row, col);
    handlers.rerender?.();
  };

  const grid = renderGrid3x3(layout, applyLayoutCell);
  const activePos = layout[activeLayoutSlot] || { row: 0, col: 1 };

  container.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div>
          <h2 style="margin:0;">${escapeHtml(dept.name)}</h2>
          <div class="muted small-meta">Dział • Sesje: ${sessions.length}</div>
        </div>
        ${!isAccounting ? `
          <div class="btn-row">
            <button type="button" class="btn btn-sm" data-refresh-ana>Odśwież analitykę</button>
            <button type="button" class="btn btn-ghost btn-sm" data-go-tasks>Zadania Scrum</button>
          </div>
        ` : ''}
      </div>
    </section>

    ${isAccounting ? renderAccountingPanel(state, api) : ''}
    ${isMarketing ? renderMarketingPanel(state) : ''}

    ${deptId === 'content' ? `
      <div class="studio-layout">
        <div class="card">
          <h3 style="margin:0;">Studio wideo i pokazów slajdów</h3>
          <form data-video-form class="panel" novalidate>
            <strong>Nowe wideo</strong>
            <input type="text" name="title" class="input" placeholder="Tytuł / nagłówek" value="${escapeHtml(initialDraft.title)}" />
            <input type="file" name="video" accept="video/*,.mov,.mp4,.m4v" class="input" />
            <div class="small-meta ${pendingVideoFile ? '' : 'hidden'}" data-video-file-label style="color:#16a34a;font-weight:600;">
              ${pendingVideoFile ? `Zachowano plik do wysyłki: ${escapeHtml(pendingVideoFile.name)} (${Math.max(1, Math.round(pendingVideoFile.size / 1024))} KB)` : ''}
            </div>
            <input type="file" name="endSlide" accept="image/*,.heic,.heif" class="input" />
            ${pendingEndSlideFile ? `<div class="muted small-meta">Plansza końcowa: ${escapeHtml(pendingEndSlideFile.name)}</div>` : ''}

            <label class="field-label">Opis posta (caption)</label>
            <textarea name="caption" class="input" rows="2" placeholder="Opis do publikacji...">${escapeHtml(initialDraft.caption || '')}</textarea>

            <label class="field-label">Tekst lektora (TTS)</label>
            <textarea name="voiceoverText" class="input" rows="2" placeholder="Co ma przeczytać lektor...">${escapeHtml(initialDraft.voiceoverText || '')}</textarea>

            <div class="form-row-2">
              <div>
                <label class="field-label">Słowa kluczowe</label>
                <input type="text" name="keywords" class="input" placeholder="np. promocja, nowość" value="${escapeHtml(initialDraft.keywords || '')}" />
              </div>
              <div>
                <label class="field-label">Tagi (oddzielone przecinkiem)</label>
                <input type="text" name="suggestedTags" class="input" placeholder="#reels, #promo" value="${escapeHtml(initialTags.join(', '))}" />
              </div>
            </div>

            <div class="form-row-2">
              <input type="text" name="price" class="input" placeholder="Cena (np. 199 zł)" value="${escapeHtml(initialDraft.price)}" />
              <select name="voicePreset" class="input">
                ${voiceEntries.map(([k, v]) => `<option value="${escapeHtml(k)}" ${initialDraft.voicePreset === k ? 'selected' : ''}>${escapeHtml(v?.label || k)}</option>`).join('')}
              </select>
            </div>

            <div class="form-row-2">
              <div>
                <label class="field-label">Tekst na planszy końcowej (CTA)</label>
                <input type="text" name="endSlideText" class="input" placeholder="CTA / wezwanie do działania" value="${escapeHtml(initialDraft.endSlideText || '')}" />
              </div>
              <div>
                <label class="field-label">Czas planszy (s)</label>
                <input type="number" name="endSlideSec" min="1" max="15" class="input" value="${escapeHtml(String(initialDraft.endSlideSec || 4))}" />
              </div>
            </div>

            <div>
              <label class="field-label">Planowana publikacja (opcjonalnie)</label>
              <input type="datetime-local" name="publishAt" class="input" value="${escapeHtml(initialDraft.publishAt || '')}" />
            </div>

            <div class="form-row-2">
              <label class="field-label">Kolor tekstu
                <input type="color" name="textColor" class="input" value="${escapeHtml(initialDraft.textColor)}" />
              </label>
              <label class="field-label">Tło tekstu
                <input type="color" name="textBgColor" class="input" value="${escapeHtml(initialDraft.textBgColor)}" />
              </label>
            </div>
            <div class="checks-row">
              <label><input type="checkbox" name="subtitles" ${initialDraft.subtitles ? 'checked' : ''} /> Napisy</label>
              <label><input type="checkbox" name="voiceover" ${initialDraft.voiceover ? 'checked' : ''} /> Lektor</label>
              <label><input type="checkbox" name="musicEnabled" ${initialDraft.musicEnabled !== false ? 'checked' : ''} /> Muzyka</label>
              <label><input type="checkbox" name="muteOriginalAudio" ${initialDraft.muteOriginalAudio ? 'checked' : ''} /> Wycisz oryginał</label>
            </div>
            <select name="musicUrl" class="input">
              ${musicOptions.map((m) => `<option value="${escapeHtml(m.url)}" ${initialDraft.musicUrl === m.url ? 'selected' : ''}>${escapeHtml(m.label || m.url)}</option>`).join('')}
            </select>
            <button type="submit" class="btn btn-primary btn-sm" data-video-submit>Uruchom wideo</button>
          </form>

          <form data-slideshow-form class="panel" novalidate>
            <strong>Nowy pokaz slajdów</strong>
            <input type="text" name="title" class="input" placeholder="Tytuł pokazu" />
            <input type="file" name="photos" accept="image/*,.heic,.heif" multiple class="input" />
            <div class="small-meta ${pendingPhotoFiles.length ? '' : 'hidden'}" data-photos-label style="color:#16a34a;font-weight:600;">
              ${pendingPhotoFiles.length ? `Wybrano zdjęć: ${pendingPhotoFiles.length}` : ''}
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Uruchom pokaz</button>
          </form>
        </div>

        <div class="studio-preview-col card">
          <h3 style="margin:0;">Podgląd telefonu (na żywo)</h3>
          <div class="phone-frame" style="margin:8px auto;">
            <div style="display:flex;justify-content:space-between;padding:6px 12px;font-size:11px;color:#d6d3eb;">
              <span>9:41</span><span><strong>Reels / IG</strong></span><span>5G</span>
            </div>
            <div class="phone-screen" data-studio-phone-screen style="position:relative;aspect-ratio:9/16;background:#090d16;overflow:hidden;padding:12px;">
              <video
                data-studio-video-preview
                class="hidden"
                autoplay
                muted
                loop
                playsinline
                controls
                style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;"
              ></video>
              <div data-studio-live-box style="${layoutToCss(layout.title)}padding:8px 10px;border-radius:8px;background:${escapeHtml(initialDraft.textBgColor)};color:${escapeHtml(initialDraft.textColor)};font-weight:700;font-size:12px;text-align:center;">
                ${escapeHtml(initialDraft.title || 'T — Nagłówek')}
              </div>
              <div data-studio-price-badge style="${layoutToCss(layout.price)}padding:5px 9px;border-radius:6px;background:rgba(250,204,21,0.92);color:#111827;font-size:11px;font-weight:800;${initialDraft.price ? '' : 'opacity:0.65;'}">
                ${escapeHtml(initialDraft.price ? `C: ${initialDraft.price}` : 'C — Cena')}
              </div>
              <div data-studio-cta-badge style="${layoutToCss(layout.cta)}padding:5px 9px;border-radius:6px;background:rgba(17,24,39,0.88);color:#fff;font-size:11px;font-weight:700;${initialDraft.endSlideText ? '' : 'opacity:0.65;'}">
                ${escapeHtml(initialDraft.endSlideText || 'CTA')}
              </div>
            </div>
            <div class="phone-caption-box">
              <div class="small-meta" data-studio-caption style="margin-bottom:4px;">${escapeHtml(initialDraft.caption || '')}</div>
              <div class="muted small-meta" data-studio-volume>Szacowany wolumen: ${initialVolume} / mies.</div>
              <div class="tags-wrap" data-studio-tags>
                ${initialTags.map((t) => `<span class="tag-chip">#${escapeHtml(String(t).replace(/^#+/, '').replace(/\s+/g, ''))}</span>`).join('')}
              </div>
            </div>
          </div>

          <h4 style="margin:8px 0 0;">Siatka planszy końcowej (3×3)</h4>
          <div class="btn-row" data-layout-slot-bar style="margin:6px 0;">
            <button type="button" class="btn btn-sm ${activeLayoutSlot === 'title' ? 'btn-primary' : 'btn-ghost'}" data-layout-slot="title">T — Tytuł</button>
            <button type="button" class="btn btn-sm ${activeLayoutSlot === 'price' ? 'btn-primary' : 'btn-ghost'}" data-layout-slot="price">C — Cena</button>
            <button type="button" class="btn btn-sm ${activeLayoutSlot === 'cta' ? 'btn-primary' : 'btn-ghost'}" data-layout-slot="cta">CTA</button>
          </div>
          <div class="muted small-meta">
            Przesuwasz: <strong>${escapeHtml(activeLayoutSlot.toUpperCase())}</strong> (${activePos.row + 1}, ${activePos.col + 1}) • T=(${layout.title.row + 1},${layout.title.col + 1}) C=(${layout.price.row + 1},${layout.price.col + 1}) CTA=(${layout.cta.row + 1},${layout.cta.col + 1})
          </div>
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

  container.querySelectorAll('[data-layout-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLayoutSlot = btn.dataset.layoutSlot || 'title';
      syncFormToDraft();
      handlers.rerender?.();
    });
  });

  const videoForm = videoFormRef();
  const videoSubmitBtn = videoForm?.querySelector('[data-video-submit]');
  const videoInput = videoForm?.querySelector('[name="video"]');
  const endSlideInput = videoForm?.querySelector('[name="endSlide"]');
  const videoPreview = container.querySelector('[data-studio-video-preview]');
  const videoFileLabel = container.querySelector('[data-video-file-label]');

  if (pendingVideoFile && videoPreview) {
    setLiveVideoPreviewUrl(videoPreview, pendingVideoFile);
  }

  const updateLivePreview = () => {
    if (!videoForm) return;
    const title = String(videoForm.querySelector('[name="title"]')?.value || '');
    const caption = String(videoForm.querySelector('[name="caption"]')?.value || '');
    const keywords = String(videoForm.querySelector('[name="keywords"]')?.value || '');
    const tagsRaw = String(videoForm.querySelector('[name="suggestedTags"]')?.value || '');
    const price = String(videoForm.querySelector('[name="price"]')?.value || '');
    const cta = String(videoForm.querySelector('[name="endSlideText"]')?.value || '');
    const textColor = String(videoForm.querySelector('[name="textColor"]')?.value || '#ffffff');
    const textBgColor = String(videoForm.querySelector('[name="textBgColor"]')?.value || '#111827');

    const box = container.querySelector('[data-studio-live-box]');
    if (box) {
      box.style.color = textColor;
      box.style.backgroundColor = textBgColor;
      box.textContent = title || 'T — Nagłówek';
    }

    const priceEl = container.querySelector('[data-studio-price-badge]');
    if (priceEl) {
      priceEl.textContent = price ? `C: ${price}` : 'C — Cena';
      priceEl.style.opacity = price ? '1' : '0.65';
    }

    const ctaEl = container.querySelector('[data-studio-cta-badge]');
    if (ctaEl) {
      ctaEl.textContent = cta || 'CTA';
      ctaEl.style.opacity = cta ? '1' : '0.65';
    }

    const capEl = container.querySelector('[data-studio-caption]');
    if (capEl) capEl.textContent = caption;

    const volEl = container.querySelector('[data-studio-volume]');
    if (volEl) {
      volEl.textContent = `Szacowany wolumen: ${estimateSearchVolume(title || keywords)} / mies.`;
    }

    const tagsEl = container.querySelector('[data-studio-tags]');
    if (tagsEl) {
      const manualTags = parseTagsInput(tagsRaw);
      const tags = manualTags.length
        ? manualTags
        : (typeof buildTags === 'function' ? buildTags({ title, keywords }, { headline: title }) : []);
      tagsEl.innerHTML = tags
        .map((t) => `<span class="tag-chip">#${escapeHtml(String(t).replace(/^#+/, '').replace(/\s+/g, ''))}</span>`)
        .join('');
    }
  };

  videoInput?.addEventListener('change', () => {
    const file = videoInput.files?.[0] || null;
    pendingVideoFile = file;
    setLiveVideoPreviewUrl(videoPreview, file);
    if (videoFileLabel) {
      videoFileLabel.textContent = file
        ? `Zachowano plik do wysyłki: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`
        : '';
      videoFileLabel.classList.toggle('hidden', !file);
    }
    if (file && videoForm) {
      const titleInput = videoForm.querySelector('[name="title"]');
      if (titleInput && !titleInput.value.trim()) {
        titleInput.value = file.name.replace(/\.[^.]+$/, '');
        updateLivePreview();
      }
    }
    syncFormToDraft();
  });

  endSlideInput?.addEventListener('change', () => {
    pendingEndSlideFile = endSlideInput.files?.[0] || null;
    syncFormToDraft();
  });

  const slideshowForm = container.querySelector('[data-slideshow-form]');
  const photosInput = slideshowForm?.querySelector('[name="photos"]');
  const photosLabel = container.querySelector('[data-photos-label]');

  photosInput?.addEventListener('change', () => {
    const list = Array.from(photosInput.files || []).filter((f) => f && f.size > 0);
    if (list.length) pendingPhotoFiles = list;
    if (photosLabel) {
      photosLabel.textContent = pendingPhotoFiles.length ? `Wybrano zdjęć: ${pendingPhotoFiles.length}` : '';
      photosLabel.classList.toggle('hidden', !pendingPhotoFiles.length);
    }
  });

  videoForm?.querySelectorAll('input, textarea, select').forEach((input) => {
    if (input.type === 'file') return;
    const evt = input.type === 'checkbox' || input.tagName === 'SELECT' ? 'change' : 'input';
    input.addEventListener(evt, () => {
      updateLivePreview();
      syncFormToDraft();
    });
  });

  const mktForm = container.querySelector('[data-marketing-schedule-form]');
  const mktErr = container.querySelector('[data-marketing-error]');
  const showMarketingError = (msg, showSettingsLink = false) => {
    if (!mktErr) return;
    mktErr.innerHTML = `
      <span>${escapeHtml(msg)}</span>
      ${showSettingsLink ? ' <button type="button" class="btn btn-sm" data-open-settings-err style="margin-left:8px;">Ustawienia</button>' : ''}
    `;
    mktErr.classList.remove('hidden');
    mktErr.querySelector('[data-open-settings-err]')?.addEventListener('click', () => {
      handlers.openTab?.('settings');
    });
  };
  mktForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(mktForm);
    const sessionId = String(fd.get('sessionId') || '').trim();
    const channel = String(fd.get('channel') || 'both');
    const publishAt = String(fd.get('publishAt') || '').trim();
    const targets = channel === 'both' ? ['instagram', 'facebook'] : [channel];

    const check = getMetaConnectionStatus(state, targets);
    if (!check.ok) {
      const msg = `Błąd: brak połączenia API dla: ${check.missing.join(', ')}. Skonfiguruj integracje w Ustawieniach.`;
      showMarketingError(msg, true);
      handlers.notify?.(msg);
      return;
    }

    try {
      const res = await fetch('/api/marketing/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, channels: targets, publishAt })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'Błąd planowania publikacji.';
        showMarketingError(msg, true);
        handlers.notify?.(msg);
        return;
      }
      if (mktErr) mktErr.classList.add('hidden');
      handlers.notify?.('Zaplanowano publikację w Marketingu.');
      await handlers.refreshState?.();
    } catch (err) {
      const msg = err?.message || 'Błąd sieci podczas planowania publikacji.';
      showMarketingError(msg, true);
      handlers.notify?.(msg);
    }
  });

  container.querySelector('[data-go-tasks]')?.addEventListener('click', () => handlers.openTab?.('tasks'));
  container.querySelector('[data-refresh-ana]')?.addEventListener('click', async () => {
    syncFormToDraft();
    await handlers.refreshAnalytics?.();
  });

  videoForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    handlers.setSubmitting?.(true);
    if (videoSubmitBtn) videoSubmitBtn.disabled = true;
    handlers.notify?.('Wysyłanie wideo...');

    try {
      const fd = new FormData(e.target);
      const inputFile = videoInput?.files?.[0] || null;
      const fileToSend = pendingVideoFile || inputFile || null;

      if (!fileToSend || fileToSend.size === 0) {
        handlers.notify?.('Błąd: wybierz plik wideo jeszcze raz (iPhone).');
        return;
      }

      fd.delete('video');
      fd.append('video', fileToSend, fileToSend.name || 'video.mp4');

      const slideToSend = pendingEndSlideFile || endSlideInput?.files?.[0] || null;
      if (slideToSend && slideToSend.size > 0) {
        fd.delete('endSlide');
        fd.append('endSlide', slideToSend, slideToSend.name || 'end-slide.png');
      }

      const parsedTags = parseTagsInput(fd.get('suggestedTags'));
      fd.set('suggestedTags', JSON.stringify(parsedTags));
      fd.set('subtitles', String(Boolean(e.target.subtitles?.checked)));
      fd.set('voiceover', String(Boolean(e.target.voiceover?.checked)));
      fd.set('musicEnabled', String(Boolean(e.target.musicEnabled?.checked)));
      fd.set('muteOriginalAudio', String(Boolean(e.target.muteOriginalAudio?.checked)));
      fd.set('endSlideLayout', JSON.stringify(state.drafts?.endSlideLayout || layout));

      await api.createVideoSession(fd);

      pendingVideoFile = null;
      pendingEndSlideFile = null;
      setLiveVideoPreviewUrl(videoPreview, null);
      handlers.setStudioDraft?.({
        title: '',
        caption: '',
        voiceoverText: '',
        keywords: '',
        suggestedTags: [],
        endSlideText: '',
        publishAt: '',
        price: ''
      });
      if (state.drafts?.studioPreview) {
        Object.assign(state.drafts.studioPreview, {
          title: '',
          caption: '',
          voiceoverText: '',
          keywords: '',
          suggestedTags: [],
          endSlideText: '',
          publishAt: '',
          price: ''
        });
      }

      handlers.notify?.('Wysłano wideo do przetwarzania.');
      await handlers.refreshState?.();
    } catch (err) {
      console.error(err);
      handlers.notify?.(`Błąd: ${err?.message || 'Nie udało się wysłać wideo'}`);
    } finally {
      if (videoSubmitBtn) videoSubmitBtn.disabled = false;
      handlers.setSubmitting?.(false);
    }
  });

  slideshowForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    handlers.setSubmitting?.(true);
    handlers.notify?.('Wysyłanie pokazu slajdów...');
    try {
      const fd = new FormData(e.target);
      const inputPhotos = Array.from(photosInput?.files || []).filter((f) => f && f.size > 0);
      const photos = inputPhotos.length ? inputPhotos : pendingPhotoFiles;
      if (!photos.length) {
        handlers.notify?.('Dodaj zdjęcia przed uruchomieniem pokazu.');
        return;
      }
      fd.delete('photos');
      photos.forEach((f, i) => fd.append('photos', f, f.name || `photo-${i + 1}.jpg`));
      fd.set('endSlideLayout', JSON.stringify(state.drafts?.endSlideLayout || layout));
      await api.createSlideshowSession(fd);
      pendingPhotoFiles = [];
      handlers.notify?.('Wysłano pokaz slajdów do przetwarzania.');
      await handlers.refreshState?.();
    } catch (err) {
      console.error(err);
      handlers.notify?.(`Błąd: ${err?.message || 'Nie udało się wysłać pokazu'}`);
    } finally {
      handlers.setSubmitting?.(false);
    }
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

  container.querySelector('[data-invoice-upload-form]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fileInput = e.target.querySelector('[name="invoiceFile"]');
    const file = fileInput?.files?.[0];
    if (!file) return;
    if (typeof api.uploadInvoice === 'function') {
      const fd = new FormData();
      fd.append('invoice', file);
      await api.uploadInvoice(fd);
      handlers.notify?.('Wysłano fakturę do OCR.');
      await handlers.refreshState?.();
    }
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
