import {
  DEFAULT_MUSIC,
  buildTags,
  escapeHtml,
  getFeedUrl,
  getStoriesUrl,
  normalizeLayout,
  renderGrid3x3
} from '../core/ui-core.js';

let activeSlide = 0; // 0: Stories/Reels 9:16, 1: Feed/Facebook 4:5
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
  showEditPanel = false;
  activeGridSlot = 'title';

  const getDraft = () => {
    const saved = store.getState().drafts.reviewDrafts?.[session.id] || {};
    return {
      headline: saved.headline ?? session.headline ?? session.title ?? '',
      keywords: saved.keywords ?? session.keywords ?? '',
      price: saved.price ?? session.price ?? '',
      endSlideText: saved.endSlideText ?? session.endSlideText ?? 'SprawdÅº teraz!',
      textBgColor: saved.textBgColor ?? session.textBgColor ?? 'rgba(0,0,0,0.62)',
      voicePreset: saved.voicePreset ?? session.voicePreset ?? 'pl_female',
      musicUrl: saved.musicUrl ?? session.musicUrl ?? DEFAULT_MUSIC[0].url,
      caption: saved.caption ?? session.caption ?? '',
      publishAt: saved.publishAt ?? session.publishAt ?? '',
      endSlideSec: Number(saved.endSlideSec ?? session.endSlideSec ?? 4),
      endSlideLayout: normalizeLayout(saved.endSlideLayout ?? session.endSlideLayout),
      tags: Array.isArray(saved.tags) ? saved.tags : buildTags(session, saved)
    };
  };

  const close = () => {
    modal.classList.add('hidden');
    box.innerHTML = '';
  };

  const paint = () => {
    const d = getDraft();
    const isFeed = activeSlide === 1;
    const formatLabel = isFeed
      ? '1080Ã1350 â W feedzie / Facebook'
      : '1080Ã1920 â Historia / Reels';
    const videoUrl = isFeed ? getFeedUrl(session) : getStoriesUrl(session);
    const musicOptions = session.musicOptions?.length ? session.musicOptions : DEFAULT_MUSIC;
    const gridWidget = renderGrid3x3(d.endSlideLayout, (row, col) => {
      const nextLayout = normalizeLayout({ ...d.endSlideLayout, [activeGridSlot]: { row, col } });
      store.setReviewDraft(session.id, { endSlideLayout: nextLayout });
      paint();
    });

    box.innerHTML = `
      <div class="row-between">
        <div>
          <strong>${escapeHtml(formatLabel)}</strong>
          <div class="muted small-meta">PrzesuÅ palcem lub kliknij strzaÅkÄ, aby przeÅÄczyÄ format</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-close-modal>â</button>
      </div>

      <div style="display:flex;justify-content:center;align-items:center;gap:12px;">
        <button type="button" class="btn btn-sm" data-slide-prev>â</button>
        <div data-phone-swipe style="width:min(320px,100%);border:4px solid #2b2748;border-radius:30px;background:#0a0912;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.5);">
          <div style="display:flex;justify-content:space-between;padding:8px 16px;font-size:11px;color:#d6d3eb;">
            <span>9:41</span><span><strong>Instagram</strong></span><span>5G 100%</span>
          </div>
          <div style="position:relative;aspect-ratio:${isFeed ? '4/5' : '9/16'};background:#000;overflow:hidden;">
            ${videoUrl ? `<video src="${escapeHtml(videoUrl)}" controls playsinline style="width:100%;height:100%;object-fit:cover;"></video>` : ''}
            <div style="position:absolute;max-width:84%;padding:4px 8px;border-radius:6px;background:${escapeHtml(d.textBgColor)};color:#fff;font-weight:700;font-size:13px;pointer-events:none;${posStyle(d.endSlideLayout.title)}">${escapeHtml(d.headline)}</div>
            ${d.price ? `<div style="position:absolute;max-width:84%;padding:3px 8px;border-radius:6px;background:${escapeHtml(d.textBgColor)};color:#fcd34d;font-weight:700;font-size:12px;pointer-events:none;${posStyle(d.endSlideLayout.price)}">${escapeHtml(d.price)}</div>` : ''}
            ${d.endSlideText ? `<div style="position:absolute;max-width:84%;padding:3px 8px;border-radius:6px;background:${escapeHtml(d.textBgColor)};color:#a78bfa;font-weight:700;font-size:12px;pointer-events:none;${posStyle(d.endSlideLayout.cta)}">${escapeHtml(d.endSlideText)}</div>` : ''}
          </div>
          <div style="padding:10px 12px;display:grid;gap:6px;font-size:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span>â¡ &nbsp; ð¬ &nbsp; â</span>
              <span class="muted">${isFeed ? 'Feed / FB' : 'Stories / Reels'}</span>
            </div>
            <div>${escapeHtml(d.caption || d.headline)}</div>
            <div class="muted">${escapeHtml(d.tags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' '))}</div>
          </div>
        </div>
        <button type="button" class="btn btn-sm" data-slide-next>â</button>
      </div>

      <div class="btn-row" style="justify-content:center;">
        <button type="button" class="btn btn-primary btn-sm" data-modal-decision="approve">ZatwierdÅº</button>
        <button type="button" class="btn btn-sm" data-toggle-edit>${showEditPanel ? 'Ukryj poprawki' : 'Popraw'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-modal-decision="rework">Do poprawy</button>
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
            <div><label class="field-label">NagÅÃ³wek</label><input class="input" data-ed="headline" value="${escapeHtml(d.headline)}" /></div>
            <div><label class="field-label">CTA</label><input class="input" data-ed="endSlideText" value="${escapeHtml(d.endSlideText)}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="field-label">Cena</label><input class="input" data-ed="price" value="${escapeHtml(d.price)}" /></div>
            <div><label class="field-label">TÅo tekstu (kolor)</label><input class="input" data-ed="textBgColor" value="${escapeHtml(d.textBgColor)}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="field-label">Muzyka</label><select class="input" data-ed="musicUrl">${musicOptions.map((m) => `<option value="${escapeHtml(m.url)}" ${d.musicUrl === m.url ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}</select></div>
            <div><label class="field-label">Slajd koÅcowy (s)</label><input type="number" min="1" max="15" class="input" data-ed="endSlideSec" value="${d.endSlideSec}" /></div>
          </div>
          <div class="form-row-2">
            <div><label class="field-label">SÅowa kluczowe</label><input class="input" data-ed="keywords" value="${escapeHtml(d.keywords)}" /></div>
            <div><label class="field-label">OdÅoÅ¼ona publikacja (puste = bez)</label><input type="datetime-local" class="input" data-ed="publishAt" value="${escapeHtml(d.publishAt)}" /></div>
          </div>
          <div class="btn-row"><button type="button" class="btn btn-sm" data-fetch-kw>Szukaj sÅÃ³w kluczowych w sieci</button></div>
          <div class="tags-wrap">${d.tags.map((t) => `<button type="button" class="tag-chip" data-rm-tag="${escapeHtml(t)}">#${escapeHtml(t.replace(/\s+/g, ''))} Ã</button>`).join('')}</div>
          <label class="field-label">Opis posta</label>
          <textarea rows="2" class="input" data-ed="caption">${escapeHtml(d.caption)}</textarea>
          <label class="field-label">GÅos lektora</label>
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
        store.setReviewDraft(session.id, { [el.dataset.ed]: el.dataset.ed === 'endSlideSec' ? Number(el.value) || 4 : el.value }, true);
      });
    });

    box.querySelectorAll('[data-rm-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTags = d.tags.filter((t) => t !== btn.dataset.rmTag);
        store.setReviewDraft(session.id, { tags: nextTags });
        paint();
      });
    });

    box.querySelector('[data-fetch-kw]')?.addEventListener('click', async () => {
      const res = await fetch(`/api/keywords/suggest?q=${encodeURIComponent(getDraft().headline)}`).then((r) => r.json()).catch(() => ({ primary: [], extra: [] }));
      const tags = [...new Set([...(res.primary || []), ...(d.tags || [])])].slice(0, 12);
      store.setReviewDraft(session.id, { keywords: (res.primary || []).join(', '), tags });
      paint();
    });

    box.querySelectorAll('[data-modal-decision]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const payload = { decision: btn.dataset.modalDecision, ...getDraft() };
        payload.suggestedTags = payload.tags;
        await api.submitSessionDecision(session.id, payload);
        store.setDb(await api.getState());
        onUpdated?.(payload.decision === 'approve' ? 'Zatwierdzono i przekazano do Marketingu.' : 'OdesÅano do poprawy.');
        close();
      });
    });
  };

  modal.classList.remove('hidden');
  paint();
}
