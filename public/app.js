let state = null;
const proto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${proto}://${location.host}`);

function escAttr(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

ws.onopen = () => { const el = document.getElementById('connStatus'); if (el) el.textContent = 'онлайн'; };
ws.onclose = () => { const el = document.getElementById('connStatus'); if (el) el.textContent = 'переподключение...'; };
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
      <small>${count} чел. • ${rep ? rep.summary : 'нет отчёта'}</small>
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
  `).join('') || '<small>Пусто</small>';

  document.getElementById('approvalsList').innerHTML = approvals.map((s) => `
    <div class="item" onclick="openSession('${s.id}')">
      <span>${s.status === 'published' ? '✔' : '✅'} ${escAttr(s.headline || s.title)}</span>
      <small>${s.status === 'published' ? 'утверждено' : 'ждёт'}</small>
    </div>
  `).join('') || '<small>Нет работ</small>';
}

function openSettings() {
  const logs = state?.activityLogs || [];
  const errors = state?.errorLogs || [];
  openModal(`
    <div class="head"><h3>Настройки и журнал</h3><button class="ghost" onclick="closeModal()">✕</button></div>
    <details open class="card">
      <summary><b>История действий (${logs.length})</b></summary>
      <div class="list">
        ${logs.map((l) => `<div><small>${new Date(l.at).toLocaleTimeString()}</small> — ${escAttr(l.message)}</div>`).join('') || '<small>Пока пусто</small>'}
      </div>
    </details>
    <details ${errors.length ? 'open' : ''} class="card">
      <summary><b>Логи ошибок (${errors.length})</b></summary>
      <div class="list">
        ${errors.map((e) => `<pre class="card">[${new Date(e.at).toLocaleTimeString()}] ${escAttr(e.source)}: ${escAttr(e.message)}\n${escAttr(e.details || '')}</pre>`).join('') || '<small>Ошибок нет</small>'}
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
          ? '<span class="badge" style="background:#14532d;color:#86efac">Подключено</span>'
          : '<span class="badge warn">! Не подключено</span>'}
      </div>
      <div class="grid-2">
        <input id="acc-${key}" class="field" placeholder="ID аккаунта" value="${escAttr(info.accountId || '')}" />
        <input id="key-${key}" class="field" type="password" placeholder="API-ключ / токен" />
      </div>
      <div class="actions">
        <button class="ok" onclick="connectIntegration('${key}')">Подключить по API</button>
        ${info.connected ? `<button class="ghost" onclick="disconnectIntegration('${key}')">Отключить</button>` : ''}
      </div>
    </div>
  `;
  return `
    <details open class="card">
      <summary><b>Подключения рекламы</b></summary>
      <div class="list">
        ${card('googleAds', 'Google Ads', g)}
        ${card('meta', 'Meta Ads', m)}
      </div>
    </details>
  `;
}

async function connectIntegration(provider) {
  const accountId = document.getElementById(`acc-${provider}`)?.value || '';
  const apiKey = document.getElementById(`key-${provider}`)?.value || '';
  await fetch(`/api/integrations/${provider}/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId, apiKey })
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

function cycleHeadline(sessionId) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const opts = s.headlineOptions?.length ? s.headlineOptions : [s.headline, `${s.headline} — обзор`];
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
  const opts = s.slideOptions?.[idx] || [s.headline, `Детали: ${s.keywords || ''}`];
  const input = document.getElementById(`sl-${idx}`);
  const next = opts[(opts.indexOf((input?.value || '').trim()) + 1) % opts.length];
  if (input) input.value = next;
}

async function testVoiceover() {
  const text = document.getElementById('decVoiceText')?.value || document.getElementById('decHeadline')?.value || '';
  const voice = document.getElementById('decVoicePreset')?.value || 'ru_female';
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
  const curVoice = s.voicePreset || 'ru_female';
  const tags = s.suggestedTags || [];

  const mediaBlock = isSlideshow ? `
    <label><small>Переход между слайдами</small>
      <select id="decTransition" class="field">
        <option value="fade" ${curTrans === 'fade' ? 'selected' : ''}>Плавное затемнение (fade)</option>
        <option value="slideleft" ${curTrans === 'slideleft' ? 'selected' : ''}>Сдвиг влево (slideleft)</option>
        <option value="wipeleft" ${curTrans === 'wipeleft' ? 'selected' : ''}>Шторка влево (wipeleft)</option>
        <option value="circleopen" ${curTrans === 'circleopen' ? 'selected' : ''}>Круг (circleopen)</option>
      </select>
    </label>
    <div class="slides">
      ${slides.map((sl, i) => `
        <div class="card">
          <img src="${escAttr(sl.url)}" />
          <input class="field" id="sl-${i}" value="${escAttr(s.slideTexts?.[i] ?? sl.text ?? '')}" />
          <button type="button" class="ghost" onclick="cycleSlideText('${s.id}', ${i})">Другой текст</button>
        </div>
      `).join('')}
    </div>
    ${(sh.musicUrl || s.musicUrl) ? `<div><small>Музыка:</small><audio controls src="${escAttr(sh.musicUrl || s.musicUrl)}"></audio></div>` : ''}
    ${sh.mp4Url ? `<div class="grid-2"><video controls src="${escAttr(sh.mp4Url)}"></video><img src="${escAttr(sh.gifUrl)}" style="width:100%;border-radius:8px" /></div>` : ''}
  ` : `
    <div class="grid-2">
      <div><small>9:16</small><video controls src="${escAttr(s.variants?.shortsUrl || s.videoUrl)}"></video></div>
      <div><small>4:5</small><video controls src="${escAttr(s.variants?.reelsUrl || s.videoUrl)}"></video></div>
    </div>
    <div class="grid-2">
      <input id="decPrice" class="field" placeholder="Цена" value="${escAttr(s.price || '')}" />
      <input id="decEndSec" class="field" type="number" min="1" max="15" value="${Number(s.endSlideSec) || 4}" placeholder="Финальный слайд (сек)" />
    </div>
    <input id="decEndText" class="field" placeholder="Текст на финальном слайде" value="${escAttr(s.endSlideText || '')}" />
    ${s.endSlideUrl ? `<img src="${escAttr(s.endSlideUrl)}" style="max-height:160px;border-radius:8px;object-fit:cover" />` : ''}
  `;

  openModal(`
    <div class="head"><h3>${escAttr(s.headline || s.title)} <small>(${s.status})</small></h3><button class="ghost" onclick="closeModal()">✕</button></div>
    <div class="actions">
      <input id="decHeadline" class="field" style="flex:1" value="${escAttr(s.headline || s.title || '')}" />
      <button type="button" class="ghost" onclick="cycleHeadline('${s.id}')">Заменить заголовок</button>
    </div>
    <input id="decCap" class="field" value="${escAttr(s.caption || '')}" placeholder="Текст поста" />
    <input id="decKeywords" class="field" value="${escAttr(s.keywords || '')}" placeholder="Ключевые слова" />
    <div class="actions">${tags.map((t) => `<button type="button" class="ghost" onclick="toggleTag('${s.id}','${escAttr(t)}')">+ ${escAttr(t)}</button>`).join('')}</div>
    <div class="actions">
      <select id="decVoicePreset" class="field" style="max-width:220px">
        <option value="ru_female" ${curVoice === 'ru_female' ? 'selected' : ''}>Русский (мягкий)</option>
        <option value="ru_male" ${curVoice === 'ru_male' ? 'selected' : ''}>Русский (низкий)</option>
        <option value="ru_fast" ${curVoice === 'ru_fast' ? 'selected' : ''}>Русский (динамичный)</option>
        <option value="en_clear" ${curVoice === 'en_clear' ? 'selected' : ''}>English (neutral)</option>
        <option value="piper" ${curVoice === 'piper' ? 'selected' : ''}>Piper</option>
      </select>
      <input id="decVoiceText" class="field" style="flex:1" value="${escAttr(s.voiceoverText || s.headline || '')}" placeholder="Текст для озвучки" />
      <button type="button" class="ghost" onclick="testVoiceover()">Прослушать</button>
    </div>
    <div id="voicePlayerBox"></div>
    ${mediaBlock}
    <div class="actions">
      <button class="ok" onclick="decide('${s.id}','approve',${isSlideshow ? slides.length : 0})">Утвердить всё</button>
      <button class="warn" onclick="decide('${s.id}','rework',0)">На доработку</button>
      <button class="ghost" onclick="closeModal()">Закрыть без утверждения</button>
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
      voicePreset: document.getElementById('decVoicePreset')?.value || s?.voicePreset || 'ru_female',
      transition: document.getElementById('decTransition')?.value || s?.transition || 'fade',
      price: document.getElementById('decPrice')?.value ?? s?.price ?? '',
      endSlideSec: document.getElementById('decEndSec')?.value ?? s?.endSlideSec ?? 4,
      endSlideText: document.getElementById('decEndText')?.value ?? s?.endSlideText ?? '',
      slideTexts: slidesCount ? slideTexts : undefined
    })
  });
  closeModal();
}
