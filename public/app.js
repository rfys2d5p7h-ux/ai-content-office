let state = null;
const proto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${proto}://${location.host}`);

const DEFAULT_MUSIC_OPTIONS = [
  { id: 'track-1', label: 'Utwór 1 — Spokojne tło (Free)', url: '/assets/music/track-1.wav' },
  { id: 'track-2', label: 'Utwór 2 — Dynamiczny bit (Free)', url: '/assets/music/track-2.wav' },
  { id: 'track-3', label: 'Utwór 3 — Lekki puls (Free)', url: '/assets/music/track-3.wav' }
];

const draftEndLayouts = {};

function escAttr(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}

ws.onopen = () => { const el = document.getElementById('connStatus'); if (el) el.textContent = 'online'; };
ws.onclose = () => { const el = document.getElementById('connStatus'); if (el) el.textContent = 'ponowne łączenie...'; };
ws.onmessage = (e) => { const msg = JSON.parse(e.data); if (msg.type === 'state') { state = msg.data; render(); } };

function openModal(html) {
  document.getElementById('modalBox').innerHTML = html;
  document.getElementById('modal').classList.remove('hidden');
}
function closeModal() { document.getElementById('modal').classList.add('hidden'); }

function render() {
  if (!state) return;
  document.getElementById('departments').innerHTML = state.departments.map((d) => {
    const count = state.workers.filter((w) => w.departmentId === d.id).length;
    const rep = state.departmentReports?.[d.id];
    const mktWarn = d.id === 'marketing' && (!state.integrations?.googleAds?.connected || !state.integrations?.meta?.connected);
    return `<button class="dept" onclick="openDept('${d.id}')">
      <strong style="color:${d.color}">${d.name} ${mktWarn ? '<span class="badge warn">!</span>' : ''}</strong>
      <small>${count} os. • ${rep ? escAttr(rep.summary) : 'brak raportu'}</small>
    </button>`;
  }).join('');

  const sessions = state.sessions || [];
  const approvals = sessions.filter((s) => s.status === 'pending_approval' || s.status === 'published');
  document.getElementById('sessionsCount').textContent = sessions.length;
  document.getElementById('approvalsCount').textContent = approvals.length;

  document.getElementById('sessionsList').innerHTML = sessions.map((s) => `
    <div class="item" onclick="openSession('${s.id}')">
      <span>${s.mode === 'slideshow' ? '🎞' : '🎬'} ${escAttr(s.headline || s.title)}</span>
      <small>${s.status}</small>
    </div>
  `).join('') || '<small>Brak</small>';

  document.getElementById('approvalsList').innerHTML = approvals.map((s) => `
    <div class="item" onclick="openSession('${s.id}')">
      <span>${s.status === 'published' ? '✔' : '✅'} ${escAttr(s.headline || s.title)}</span>
      <small>${s.status === 'published' ? 'zatwierdzone' : 'oczekuje'}</small>
    </div>
  `).join('') || '<small>Brak pozycji</small>';
}

function openSettings() {
  const logs = state?.activityLogs || [];
  const errors = state?.errorLogs || [];
  openModal(`
    <div class="head"><h3>Ustawienia i dzienniki</h3><button class="ghost" onclick="closeModal()">✕</button></div>
    <details open class="card">
      <summary><b>Historia działań (${logs.length})</b></summary>
      <div class="list">
        ${logs.map((l) => `<div><small>${new Date(l.at).toLocaleTimeString()}</small> — ${escAttr(l.message)}</div>`).join('') || '<small>Pusto</small>'}
      </div>
    </details>
    <details ${errors.length ? 'open' : ''} class="card">
      <summary><b>Logi błędów (${errors.length})</b></summary>
      <div class="list">
        ${errors.map((e) => `<pre class="card">[${new Date(e.at).toLocaleTimeString()}] ${escAttr(e.source)}: ${escAttr(e.message)}\n${escAttr(e.details || '')}</pre>`).join('') || '<small>Brak błędów</small>'}
      </div>
    </details>
  `);
}

function renderMarketingIntegrations() {
  const g = state.integrations?.googleAds || {};
  const m = state.integrations?.meta || {};
  const card = (key, title, info) => `
    <div class="card">
      <div class="head">
        <b>${title}</b>
        ${info.connected
          ? '<span class="badge" style="background:#14532d;color:#86efac">Połączono</span>'
          : '<span class="badge warn">! Brak połączenia</span>'}
      </div>
      <div class="grid-2">
        <input id="acc-${key}" class="field" placeholder="ID konta" value="${escAttr(info.accountId || '')}" />
        <input id="key-${key}" class="field" type="password" placeholder="Klucz API / token" />
      </div>
      <div class="actions">
        <button class="ok" onclick="connectIntegration('${key}')">Połącz przez API</button>
        ${info.connected ? `<button class="ghost" onclick="disconnectIntegration('${key}')">Rozłącz</button>` : ''}
      </div>
    </div>
  `;
  return `
    <details open class="card">
      <summary><b>Statusy integracji reklamowych</b></summary>
      <div class="list">
        ${card('googleAds', 'Google Ads', g)}
        ${card('meta', 'Meta Ads', m)}
      </div>
    </details>
  `;
}

async function connectIntegration(provider) {
  await fetch(`/api/integrations/${provider}/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accountId: document.getElementById(`acc-${provider}`)?.value || '',
      apiKey: document.getElementById(`key-${provider}`)?.value || ''
    })
  });
}

async function disconnectIntegration(provider) {
  await fetch(`/api/integrations/${provider}/disconnect`, { method: 'POST' });
}

function openDept(deptId) {
  const dept = state.departments.find((d) => d.id === deptId);
  const workers = state.workers.filter((w) => w.departmentId === deptId);
  const rep = state.departmentReports?.[deptId];
  const contentActions = deptId === 'content' ? ContentActions.renderButtons({ openModal }) : '';
  const mktBlock = deptId === 'marketing' ? renderMarketingIntegrations() : '';

  openModal(`
    <div class="head"><h3>${dept.name}</h3><button class="ghost" onclick="closeModal()">✕</button></div>
    ${contentActions}
    ${mktBlock}
    ${workers.map((w) => `<div class="card"><b>${w.name}</b> — <small>${w.status}</small><div>${escAttr(w.lastLog || '')}</div></div>`).join('')}
    ${rep ? `<pre class="card">${escAttr(JSON.stringify(rep, null, 2))}</pre>` : ''}
  `);
}

function getSessionLayout(s) {
  if (draftEndLayouts[s.id]) return draftEndLayouts[s.id];
  const base = s.endSlideLayout || {
    title: { row: 0, col: 1 },
    price: { row: 1, col: 1 },
    cta: { row: 2, col: 1 }
  };
  draftEndLayouts[s.id] = {
    title: { ...base.title },
    price: { ...base.price },
    cta: { ...base.cta }
  };
  return draftEndLayouts[s.id];
}

function layerStyle(pos) {
  const r = Number(pos?.row ?? 1);
  const c = Number(pos?.col ?? 1);
  const top = r === 0 ? '10%' : r === 2 ? 'auto' : '50%';
  const bottom = r === 2 ? '10%' : 'auto';
  const left = c === 0 ? '8%' : c === 2 ? 'auto' : '50%';
  const right = c === 2 ? '8%' : 'auto';
  const tx = c === 1 ? '-50%' : '0';
  const ty = r === 1 ? '-50%' : '0';
  return `top:${top};bottom:${bottom};left:${left};right:${right};transform:translate(${tx},${ty});`;
}

function renderPad3x3(sessionId, key, currentPos) {
  const cells = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const active = currentPos.row === r && currentPos.col === c ? 'active' : '';
      cells.push(`<button type="button" class="pad-cell ${active}" onclick="setEndLayoutPos('${sessionId}','${key}',${r},${c})"></button>`);
    }
  }
  return `<div class="pad-3x3">${cells.join('')}</div>`;
}

function setEndLayoutPos(sessionId, key, row, col) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  getSessionLayout(s)[key] = { row, col };
  openEndSlideEditor(sessionId);
}

function openEndSlideEditor(sessionId) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const layout = getSessionLayout(s);
  const titleVal = document.getElementById('decHeadline')?.value ?? s.headline ?? '';
  const priceVal = document.getElementById('decPrice')?.value ?? s.price ?? '';
  const ctaVal = document.getElementById('decEndText')?.value ?? s.endSlideText ?? '';

  s.headline = titleVal;
  s.price = priceVal;
  s.endSlideText = ctaVal;

  openModal(`
    <div class="head"><h3>Slajd końcowy: wyrównanie</h3><button class="ghost" onclick="openSession('${s.id}')">✕</button></div>
    <div class="end-editor">
      <div class="end-canvas">
        ${s.endSlideUrl ? `<img src="${escAttr(s.endSlideUrl)}" />` : ''}
        <div class="end-layer" style="${layerStyle(layout.title)}">${escAttr(titleVal || 'Nagłówek')}</div>
        <div class="end-layer" style="${layerStyle(layout.price)}">${escAttr(priceVal ? `Cena: ${priceVal}` : 'Cena')}</div>
        <div class="end-layer" style="${layerStyle(layout.cta)}">${escAttr(ctaVal || 'CTA')}</div>
      </div>
      <div class="grid-pads">
        <div class="pad-box"><small>Nagłówek</small>${renderPad3x3(s.id, 'title', layout.title)}</div>
        <div class="pad-box"><small>Cena</small>${renderPad3x3(s.id, 'price', layout.price)}</div>
        <div class="pad-box"><small>CTA (opis)</small>${renderPad3x3(s.id, 'cta', layout.cta)}</div>
      </div>
    </div>
    <div class="actions"><button class="ok" onclick="openSession('${s.id}')">Gotowe</button></div>
  `);
}

function renderMusicPicker(s) {
  const options = s.musicOptions?.length ? s.musicOptions : DEFAULT_MUSIC_OPTIONS;
  const selected = s.musicUrl || options[0].url;
  return `
    <div class="card">
      <small>Darmowa muzyka (3 opcje)</small>
      <select id="decMusic" class="field" onchange="previewSelectedMusic()">
        ${options.map((m) => `<option value="${escAttr(m.url)}" ${selected === m.url ? 'selected' : ''}>${escAttr(m.label)}</option>`).join('')}
      </select>
      <audio id="musicPreviewAudio" controls src="${escAttr(selected)}"></audio>
    </div>
  `;
}

function previewSelectedMusic() {
  const sel = document.getElementById('decMusic');
  const audio = document.getElementById('musicPreviewAudio');
  if (sel && audio) audio.src = sel.value;
}

function cycleHeadline(sessionId) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const opts = s.headlineOptions?.length ? s.headlineOptions : [s.headline, `${s.headline} — test`];
  const input = document.getElementById('decHeadline');
  const next = opts[(opts.indexOf((input?.value || '').trim()) + 1) % opts.length];
  if (input) input.value = next;
}

function toggleTag(sessionId, tag) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const input = document.getElementById('decKeywords');
  const arr = (input?.value || '').split(',').map((x) => x.trim()).filter(Boolean);
  const i = arr.indexOf(tag);
  if (i >= 0) arr.splice(i, 1); else arr.push(tag);
  if (input) input.value = arr.join(', ');
}

function cycleSlideText(sessionId, idx) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const opts = s.slideOptions?.[idx] || [s.headline, `Szczegóły: ${s.keywords || ''}`];
  const input = document.getElementById(`sl-${idx}`);
  const next = opts[(opts.indexOf((input?.value || '').trim()) + 1) % opts.length];
  if (input) input.value = next;
}

async function testVoiceover() {
  const text = document.getElementById('decVoiceText')?.value || document.getElementById('decHeadline')?.value || '';
  const voice = document.getElementById('decVoicePreset')?.value || 'pl_female';
  const r = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice })
  });
  const data = await r.json();
  const box = document.getElementById('voicePlayerBox');
  if (box && data.url) box.innerHTML = `<audio controls autoplay src="${escAttr(data.url)}"></audio>`;
}

function openSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;

  const isSlideshow = s.mode === 'slideshow';
  const sh = s.slideshow || {};
  const slides = sh.slides || s.photos || [];
  const curTrans = s.transition || sh.transition || 'fade';
  const curVoice = s.voicePreset || 'pl_female';
  const tags = s.suggestedTags || [];

  const mediaBlock = isSlideshow ? `
    <label><small>Przejście między slajdami</small>
      <select id="decTransition" class="field">
        <option value="fade" ${curTrans === 'fade' ? 'selected' : ''}>Przenikanie (fade)</option>
        <option value="slideleft" ${curTrans === 'slideleft' ? 'selected' : ''}>Przesunięcie w lewo (slideleft)</option>
        <option value="wipeleft" ${curTrans === 'wipeleft' ? 'selected' : ''}>Kurtyna w lewo (wipeleft)</option>
        <option value="circleopen" ${curTrans === 'circleopen' ? 'selected' : ''}>Koło (circleopen)</option>
      </select>
    </label>
    <div class="slides">
      ${slides.map((sl, i) => `
        <div class="card">
          <img src="${escAttr(sl.url)}" />
          <input class="field" id="sl-${i}" value="${escAttr(s.slideTexts?.[i] ?? sl.text ?? '')}" />
          <button type="button" class="ghost" onclick="cycleSlideText('${s.id}', ${i})">Inny tekst</button>
        </div>
      `).join('')}
    </div>
    ${renderMusicPicker(s)}
    ${sh.mp4Url ? `<div class="grid-2"><video controls src="${escAttr(sh.mp4Url)}"></video><img src="${escAttr(sh.gifUrl)}" style="width:100%;border-radius:8px" /></div>` : ''}
  ` : `
    <div class="grid-2">
      <div><small>9:16</small><video controls src="${escAttr(s.variants?.shortsUrl || s.videoUrl)}"></video></div>
      <div><small>4:5</small><video controls src="${escAttr(s.variants?.reelsUrl || s.videoUrl)}"></video></div>
    </div>
    ${!s.voiceover ? renderMusicPicker(s) : ''}
    <div class="grid-2">
      <input id="decPrice" class="field" placeholder="Cena" value="${escAttr(s.price || '')}" />
      <input id="decEndSec" class="field" type="number" min="1" max="15" value="${Number(s.endSlideSec) || 4}" placeholder="Slajd końcowy (s)" />
    </div>
    <input id="decEndText" class="field" placeholder="CTA na slajdzie końcowym" value="${escAttr(s.endSlideText || '')}" />
    ${s.endSlideUrl ? `
      <div class="card">
        <img src="${escAttr(s.endSlideUrl)}" style="max-height:160px;border-radius:8px;object-fit:cover" />
        <button type="button" class="ghost" onclick="openEndSlideEditor('${s.id}')">Ustaw pozycję (siatka 3×3)</button>
      </div>
    ` : ''}
  `;

  openModal(`
    <div class="head"><h3>${escAttr(s.headline || s.title)} <small>(${s.status})</small></h3><button class="ghost" onclick="closeModal()">✕</button></div>
    <div class="actions">
      <input id="decHeadline" class="field" style="flex:1" value="${escAttr(s.headline || s.title || '')}" />
      <button type="button" class="ghost" onclick="cycleHeadline('${s.id}')">Zmień nagłówek</button>
    </div>
    <input id="decCap" class="field" value="${escAttr(s.caption || '')}" placeholder="Opis posta" />
    <input id="decKeywords" class="field" value="${escAttr(s.keywords || '')}" placeholder="Słowa kluczowe" />
    <div class="actions">${tags.map((t) => `<button type="button" class="ghost" onclick="toggleTag('${s.id}','${escAttr(t)}')">+ ${escAttr(t)}</button>`).join('')}</div>
    <div class="actions">
      <select id="decVoicePreset" class="field" style="max-width:240px">
        <option value="pl_female" ${curVoice === 'pl_female' ? 'selected' : ''}>Polski (kobieta, naturalny)</option>
        <option value="pl_male" ${curVoice === 'pl_male' ? 'selected' : ''}>Polski (mężczyzna, reklama)</option>
        <option value="pl_fast" ${curVoice === 'pl_fast' ? 'selected' : ''}>Polski (dynamiczny)</option>
        <option value="pl_piper" ${curVoice === 'pl_piper' ? 'selected' : ''}>Polski (Piper HD)</option>
        <option value="en_clear" ${curVoice === 'en_clear' ? 'selected' : ''}>English (neutral)</option>
      </select>
      <input id="decVoiceText" class="field" style="flex:1" value="${escAttr(s.voiceoverText || s.headline || '')}" placeholder="Tekst lektora" />
      <button type="button" class="ghost" onclick="testVoiceover()">Odsłuchaj</button>
    </div>
    <div id="voicePlayerBox"></div>
    ${mediaBlock}
    <div class="actions">
      <button class="ok" onclick="decide('${s.id}','approve',${isSlideshow ? slides.length : 0})">Zatwierdź wszystko</button>
      <button class="warn" onclick="decide('${s.id}','rework',0)">Do poprawy</button>
      <button class="ghost" onclick="closeModal()">Zamknij bez akceptacji</button>
    </div>
  `);
}

async function decide(id, decision, slidesCount) {
  const s = state.sessions.find((x) => x.id === id);
  const slideTexts = Array.from({ length: slidesCount }, (_, i) => document.getElementById(`sl-${i}`)?.value || '');
  await fetch(`/api/sessions/${id}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      decision,
      headline: document.getElementById('decHeadline')?.value || '',
      headlineOptions: s?.headlineOptions || [],
      caption: document.getElementById('decCap')?.value || '',
      keywords: document.getElementById('decKeywords')?.value || '',
      suggestedTags: s?.suggestedTags || [],
      voicePreset: document.getElementById('decVoicePreset')?.value || s?.voicePreset || 'pl_female',
      musicUrl: document.getElementById('decMusic')?.value || s?.musicUrl || null,
      transition: document.getElementById('decTransition')?.value || s?.transition || 'fade',
      price: document.getElementById('decPrice')?.value ?? s?.price ?? '',
      endSlideSec: document.getElementById('decEndSec')?.value ?? s?.endSlideSec ?? 4,
      endSlideText: document.getElementById('decEndText')?.value ?? s?.endSlideText ?? '',
      endSlideLayout: draftEndLayouts[id] || s?.endSlideLayout || null,
      slideTexts: slidesCount ? slideTexts : undefined
    })
  });
  closeModal();
}
