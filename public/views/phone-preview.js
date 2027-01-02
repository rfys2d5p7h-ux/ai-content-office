import {
  DEFAULT_MUSIC,
  buildTags,
  escapeHtml,
  getEffectiveStatus,
  getFeedUrl,
  getStatusLabel,
  getStoriesUrl,
  hasRenderedVariants,
  normalizeLayout,
  renderGrid3x3
} from '../core/ui-core.js';

let activeSlide = 0;
let showEditPanel = false;
let activeGridSlot = 'title';

function posStyle(cell) {
  const r = Number(cell?.row ?? 1);
  const c = Number(cell?.col ?? 1);
  const top = r === 0 ? '8%' : r === 1 ? '44%' : '76%';
  const left = c === 0 ? '6%' : c === 1 ? '50%' : '94%';
  const tx = c === 0 ? '0%' : c === 1 ? '-50%' : '-100%';
  return `top:${top};left:${left};transform:translateX(${tx});`;
}

export function openPhonePreview(session, store, api, voices = {}, onUpdated) {
  const modal = document.querySelector('[data-modal]');
  const box = document.querySelector('[data-modal-box]');
  if (!modal || !box || !session) return;

  activeSlide = 0;
  showEditPanel = true;
  activeGridSlot = 'title';
  let submitting = false;

  const getCurrentSession = () => {
    const list = store.getState().db?.sessions || [];
    return list.find((s) => s.id === session.id) || session;
  };

  const getDraft = (cur) => {
    const saved = store.getState().drafts.reviewDrafts?.[cur.id] || {};
    return {
      headline: saved.headline ?? cur.headline ?? cur.title ?? '',
      keywords: saved.keywords ?? cur.keywords ?? '',
      price: saved.price ?? cur.price ?? '',
      endSlideText: saved.endSlideText ?? cur.endSlideText ?? 'Sprawdź teraz!',
      textColor: saved.textColor ?? cur.textColor ?? '#ffffff',
      textBgColor: saved.textBgColor ?? cur.textBgColor ?? 'rgba(0,0,0,0.62)',
      voicePreset: saved.voicePreset ?? cur.voicePreset ?? 'pl_female',
      musicEnabled: saved.musicEnabled ?? cur.musicEnabled ?? true,
      muteOriginalAudio: saved.muteOriginalAudio ?? cur.muteOriginalAudio ?? false,
      musicUrl: saved.musicUrl ?? cur.musicUrl ?? DEFAULT_MUSIC[0].url,
      caption: saved.caption ?? cur.caption ?? '',
      publishAt: saved.publishAt ?? cur.publishAt ?? '',
      endSlideSec: Number(saved.endSlideSec ?? cur.endSlideSec ?? 4),
      endSlideLayout: normalizeLayout(saved.endSlideLayout ?? cur.endSlideLayout),
      tags: Array.isArray(saved.tags) ? saved.tags : buildTags(cur, saved)
    };
  };

  const close = () => {
    modal.classList.add('hidden');
    box.innerHTML = '';
  };

  const paint = () => {
    const cur = getCurrentSession();
    const d = getDraft(cur);
    const status = getEffectiveStatus(cur);
    const isBusy = status === 'compiling' || status === 'processing';
    const rendered = hasRenderedVariants(cur);
    const isFeed = activeSlide === 1;
    const formatLabel = isFeed ? '720×900 (4:5) — W feedzie / Facebook' : '720×1280 (9:16) — Historia / Reels';
    const videoUrl = isFeed ? getFeedUrl(cur) : getStoriesUrl(cur);
    const musicOptions = cur.musicOptions?.length ? cur.musicOptions : DEFAULT_MUSIC;

    const videoWorker = (store.getState().db?.workers || []).find((w) => w.id === 'w-video');
    const lastError = (store.getState().db?.errorLogs || [])[0];

    const gridWidget = renderGrid3x3(d.endSlideLayout, (row, col) => {
      const nextLayout = normalizeLayout({ ...d.endSlideLayout, [activeGridSlot]: { row, col } });
      store.setReviewDraft(cur.id, { endSlideLayout: nextLayout });
      paint();
    });

    box.innerHTML = `
      <div class="row-between">
        <div>
          <strong>${escapeHtml(formatLabel)}</strong>
          <div class="muted small-meta">
            Status: <span class="status-pill status-${escapeHtml(status)}">${escapeHtml(getStatusLabel(status))}</span>
            · ${rendered ? 'Wariant wyrenderowany' : 'Oryginał / podgląd roboczy'}
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-close-modal>✕</button>
      </div>

      ${isBusy ? `
        <div class="card" style="background:var(--surface-2);border-left:3px solid var(--accent,#7c3aed);">
          <strong>Trwa kompilacja wideo...</strong>
          <div class="muted small-meta">Worker: ${escapeHtml(videoWorker?.lastLog || 'Przetwarzanie')} (${Number(videoWorker?.progress) || 0}%)</div>
        </div>
      ` : ''}

      ${status === 'rework' && lastError ? `
        <div class="card" style="background:var(--surface-2);border-left:3px solid #ef4444;">
          <strong>Ostatni błąd renderu</strong>
          <div class="muted small-meta" style="white-space:pre-wrap;word-break:break-word;">${escapeHtml(lastError.message)}</div>
        </div>
      ` : ''}

      <div style="display:flex;justify-content:center;align-items:center;gap:10px;">
        <button type="button" class="btn btn-sm" data-slide-prev>←</button>
        <div class="phone-frame" data-phone-swipe>
          <div style="display:flex;justify-content:space-between;padding:6px 14px;font-size:11px;color:#d6d3eb;">
            <span>9:41</span><span><strong>Instagram</strong></span><span>5G</span>
          </div>
          <div class="phone-screen-modal" style="position:relative;aspect-ratio:${isFeed ? '4/5' : '9/16'};background:#000;overflow:hidden;">
            ${videoUrl ? `<video src="${escapeHtml(videoUrl)}" controls playsinline style="width:100%;height:100%;object-fit:contain;object-position:center;background:#000;"></video>` : '<div class="muted" style="padding:16px;">Brak pliku wideo (podgląd roboczej planszy)</div>'}
            <div data-preview-headline style="position:absolute;max-width:84%;padding:4px 8px;border-radius:6px;background:${escapeHtml(d.textBgColor)};color:${escapeHtml(d.textColor)};font-weight:700;font-size:12px;pointer-events:none;${posStyle(d.endSlideLayout.title)}">${escapeHtml(d.headline)}</div>
            ${d.price ? `<div data-preview-price style="position:absolute;max-width:84%;padding:3px 8px;border-radius:6px;background:${escapeHtml(d.textBgColor)};color:${escapeHtml(d.textColor)};font-weight:700;font-size:11px;pointer-events:none;${posStyle(d.endSlideLayout.price)}">${escapeHtml(d.price)}</div>` : ''}
            ${d.endSlideText ? `<div data-preview-cta style="position:absolute;max-width:84%;padding:3px 8px;border-radius:6px;background:${escapeHtml(d.textBgColor)};color:${escapeHtml(d.textColor)};font-weight:700;font-size:11px;pointer-events:none;${posStyle(d.endSlideLayout.cta)}">${escapeHtml(d.endSlideText)}</div>` : ''}
          </div>
          <div class="phone-caption-box">
            <div style="display:flex;justify-content:space-between;"><span>♡  💬  ✈</span><span class="muted">${isFeed ? 'Feed / FB (4:5)' : 'Stories / Reels (9:16)'}</span></div>
            <div data-preview-caption style="white-space:pre-wrap;word-break:break-word;"><strong>Opis posta:</strong> ${escapeHtml(d.caption || d.headline)}</div>
            <div class="muted" data-preview-tags>${escapeHtml(d.tags.map((t) => `#${String(t).replace(/\s+/g, '')}`).join(' '))}</div>
          </div>
        </div>
        <button type="button" class="btn btn-sm" data-slide-next>→</button>
      </div>

      <div class="btn-row" style="justify-content:center;">
        <button type="button" class="btn btn-primary btn-sm" data-modal-decision="approve" ${submitting || isBusy ? 'disabled' : ''}>Zatwierdź</button>
        <button type="button" class="btn btn-sm" data-toggle-edit>${showEditPanel ? 'Ukryj poprawki' : 'Popraw'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-modal-decision="rework" ${submitting ? 'disabled' : ''}>Do poprawy</button>
      </div>

      ${showEditPanel ? `
        <div class="card" style="background:var(--surface-2);">
          <div class="row-between">
            <strong>Poprawki publikacji</strong>
            <div class="segmented">
              ${[['title', 'T'], ['price', 'C'], ['cta', 'CTA']].map(([k, l]) => `<button type="button" class="seg-btn ${activeGridSlot === k ? 'is-active' : ''}" data-grid-slot="${k}">${l}</button>`).join('')}
            </div>
          </div>
          <div data-modal-grid>${gridWidget.html}</div>
          <div class="form-row-2">
            <div><label class="field-label">Nagłówek</label><input class="input" data-ed="headline" value="${escapeHtml(d.headline)}" /></div>
            <div><label class="field-label">CTA</label><input class="input" data-ed="endSlideText" value="${escapeHtml(d.endSlideText)}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="field-label">Cena</label><input class="input" data-ed="price" value="${escapeHtml(d.price)}" /></div>
            <div><label class="field-label">Kolor tekstu</label><input type="color" class="input" style="padding:3px;height:36px;" data-ed="textColor" value="${escapeHtml(d.textColor)}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="field-label">Tło tekstu</label><input class="input" data-ed="textBgColor" value="${escapeHtml(d.textBgColor)}" /></div>
            <div><label class="field-label">Slajd końcowy (s)</label><input type="number" min="1" max="15" class="input" data-ed="endSlideSec" value="${d.endSlideSec}" /></div>
          </div>
          <div class="checks-row">
            <label><input type="checkbox" data-ed-bool="muteOriginalAudio" ${d.muteOriginalAudio ? 'checked' : ''} /> Usuń oryginalny dźwięk wideo</label>
            <label><input type="checkbox" data-ed-bool="musicEnabled" ${d.musicEnabled ? 'checked' : ''} /> Muzyka w tle</label>
          </div>
          <div><label class="field-label">Muzyka</label><select class="input" data-ed="musicUrl">${musicOptions.map((m) => `<option value="${escapeHtml(m.url)}" ${d.musicUrl === m.url ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}</select></div>
          <div class="form-row-2">
            <div><label class="field-label">Słowa kluczowe</label><input class="input" data-ed="keywords" value="${escapeHtml(d.keywords)}" /></div>
            <div><label class="field-label">Odłożona publikacja</label><input type="datetime-local" class="input" data-ed="publishAt" value="${escapeHtml(d.publishAt)}" /></div>
          </div>
          <div class="btn-row"><button type="button" class="btn btn-sm" data-fetch-kw>Szukaj słów kluczowych w sieci</button></div>
          <div class="tags-wrap">${d.tags.map((t) => `<button type="button" class="tag-chip" data-rm-tag="${escapeHtml(t)}">#${escapeHtml(String(t).replace(/\s+/g, ''))} ×</button>`).join('')}</div>
          <label class="field-label">Opis posta</label>
          <textarea rows="2" class="input" data-ed="caption">${escapeHtml(d.caption)}</textarea>
          <label class="field-label">Głos lektora</label>
          <select class="input" data-ed="voicePreset">${Object.entries(voices).map(([k, v]) => `<option value="${escapeHtml(k)}" ${d.voicePreset === k ? 'selected' : ''}>${escapeHtml(v.label || k)}</option>`).join('')}</select>
        </div>
      ` : ''}
    `;

    box.querySelector('[data-close-modal]')?.addEventListener('click', close);
    box.querySelector('[data-slide-prev]')?.addEventListener('click', () => { activeSlide = 0; paint(); });
    box.querySelector('[data-slide-next]')?.addEventListener('click', () => { activeSlide = 1; paint(); });
    box.querySelector('[data-toggle-edit]')?.addEventListener('click', () => { showEditPanel = !showEditPanel; paint(); });

    const phone = box.querySelector('[data-phone-swipe]');
    let startX = 0;
    phone?.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
    phone?.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - startX;
      if (dx < -45) { activeSlide = 1; paint(); }
      if (dx > 45) { activeSlide = 0; paint(); }
    }, { passive: true });

    const gm = box.querySelector('[data-modal-grid]');
    if (gm) gridWidget.bind(gm);
    box.querySelectorAll('[data-grid-slot]').forEach((b) => b.addEventListener('click', () => { activeGridSlot = b.dataset.gridSlot; paint(); }));

    box.querySelectorAll('[data-ed]').forEach((el) => {
      el.addEventListener('input', () => {
        const key = el.dataset.ed;
        const val = key === 'endSlideSec' ? Number(el.value) || 4 : el.value;
        store.setReviewDraft(cur.id, { [key]: val }, true);

        const nextDraft = getDraft(cur);
        const hEl = box.querySelector('[data-preview-headline]');
        if (hEl) {
          hEl.textContent = nextDraft.headline;
          hEl.style.color = nextDraft.textColor;
          hEl.style.background = nextDraft.textBgColor;
        }
        const pEl = box.querySelector('[data-preview-price]');
        if (pEl) {
          pEl.textContent = nextDraft.price;
          pEl.style.color = nextDraft.textColor;
          pEl.style.background = nextDraft.textBgColor;
        }
        const cEl = box.querySelector('[data-preview-cta]');
        if (cEl) {
          cEl.textContent = nextDraft.endSlideText;
          cEl.style.color = nextDraft.textColor;
          cEl.style.background = nextDraft.textBgColor;
        }
        const capEl = box.querySelector('[data-preview-caption]');
        if (capEl) {
          capEl.innerHTML = `<strong>Opis posta:</strong> ${escapeHtml(nextDraft.caption || nextDraft.headline)}`;
        }
      });
    });

    box.querySelectorAll('[data-ed-bool]').forEach((el) => {
      el.addEventListener('change', () => {
        store.setReviewDraft(cur.id, { [el.dataset.edBool]: Boolean(el.checked) });
        paint();
      });
    });

    box.querySelectorAll('[data-rm-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setReviewDraft(cur.id, { tags: d.tags.filter((t) => t !== btn.dataset.rmTag) });
        paint();
      });
    });

    box.querySelector('[data-fetch-kw]')?.addEventListener('click', async () => {
      const currentDraft = getDraft(cur);
      const res = await fetch(`/api/keywords/suggest?q=${encodeURIComponent(currentDraft.headline)}`)
        .then((r) => r.json())
        .catch(() => ({ primary: [], extra: [] }));
      const tags = [...new Set([...(res.primary || []), ...(currentDraft.tags || [])])].slice(0, 12);
      const nextKeywords = (res.primary || []).join(', ');
      const nextCaption = currentDraft.caption || `${currentDraft.headline}${nextKeywords ? ` — ${nextKeywords}` : ''}`.trim();
      store.setReviewDraft(cur.id, { keywords: nextKeywords, tags, caption: nextCaption });
      paint();
    });

    box.querySelectorAll('[data-modal-decision]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (submitting) return;
        submitting = true;
        paint();
        try {
          const payload = { decision: btn.dataset.modalDecision, ...getDraft(cur) };
          payload.suggestedTags = payload.tags;
          await api.submitSessionDecision(cur.id, payload);
          store.setDb(await api.getState());
          onUpdated?.(payload.decision === 'approve' ? 'Zatwierdzono i przekazano do Marketingu.' : 'Odesłano do poprawy.');
          close();
        } catch (err) {
          submitting = false;
          onUpdated?.(`Błąd: ${err.message || 'Nie udało się zapisać decyzji.'}`);
          paint();
        }
      });
    });
  };

  modal.classList.remove('hidden');
  paint();
}
