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
    return `<button class="dept" onclick="openDept('${d.id}')">
      <strong style="color:${d.color}">${d.name}</strong>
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

function openDept(deptId) {
  const dept = state.departments.find((d) => d.id === deptId);
  const workers = state.workers.filter((w) => w.departmentId === deptId);
  const rep = state.departmentReports?.[deptId];
  const contentActions = deptId === 'content' ? ContentActions.renderButtons({ openModal }) : '';
  const analystBlock = deptId === 'content' && rep?.posts ? `
    <details class="card">
      <summary><b>Аналитик отдела</b> — ${escAttr(rep.summary || '')}</summary>
      ${rep.posts.map((p) => `<div>• ${escAttr(p.title)}: ${p.views} просм., ${p.likes} лайков (${p.status})</div>`).join('')}
    </details>
  ` : '';

  openModal(`
    <div class="head"><h3>${dept.name}</h3><button class="ghost" onclick="closeModal()">✕</button></div>
    ${contentActions}
    ${analystBlock}
    ${workers.map((w) => `<div class="card"><b>${w.name}</b> — <small>${w.status}</small><div>${escAttr(w.lastLog || '')}</div></div>`).join('')}
  `);
}

function cycleHeadline(sessionId) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const opts = s.headlineOptions?.length ? s.headlineOptions : [s.headline, `${s.headline} — обзор`, `${s.headline} за 5 сек`];
  const input = document.getElementById('decHeadline');
  const idx = opts.indexOf((input?.value || '').trim());
  const next = opts[(idx + 1) % opts.length];
  s.headline = next;
  if (input) input.value = next;
}

function toggleTag(sessionId, tag) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const input = document.getElementById('decKeywords');
  const arr = (input?.value || '').split(',').map((x) => x.trim()).filter(Boolean);
  const i = arr.indexOf(tag);
  if (i >= 0) arr.splice(i, 1); else arr.push(tag);
  s.keywords = arr.join(', ');
  if (input) input.value = s.keywords;
}

function cycleSlideText(sessionId, idx) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const opts = s.slideOptions?.[idx] || [s.headline, `Детали: ${s.keywords || ''}`, 'Сохраняй и делись'];
  const input = document.getElementById(`sl-${idx}`);
  const next = opts[(opts.indexOf((input?.value || '').trim()) + 1) % opts.length];
  if (input) input.value = next;
}

async function testVoiceover() {
  const text = document.getElementById('decVoiceText')?.value || document.getElementById('decHeadline')?.value || '';
  const r = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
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
  const tags = s.suggestedTags || [];

  const slidesBlock = isSlideshow ? `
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
    ${(sh.musicUrl || s.musicUrl) ? `<div><small>Музыка (отдельно):</small><audio controls src="${escAttr(sh.musicUrl || s.musicUrl)}"></audio></div>` : ''}
    ${sh.mp4Url ? `<div class="grid-2"><video controls src="${escAttr(sh.mp4Url)}"></video><img src="${escAttr(sh.gifUrl)}" style="width:100%;border-radius:8px" /></div>` : ''}
  ` : `
    <div class="grid-2">
      <div><small>9:16</small><video controls src="${escAttr(s.variants?.shortsUrl || s.videoUrl)}"></video></div>
      <div><small>4:5</small><video controls src="${escAttr(s.variants?.reelsUrl || s.videoUrl)}"></video></div>
    </div>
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
      <input id="decVoiceText" class="field" style="flex:1" value="${escAttr(s.voiceoverText || s.headline || '')}" placeholder="Текст для озвучки" />
      <button type="button" class="ghost" onclick="testVoiceover()">Прослушать озвучку</button>
    </div>
    <div id="voicePlayerBox"></div>
    ${slidesBlock}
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
      transition: document.getElementById('decTransition')?.value || s?.transition || 'fade',
      slideTexts: slidesCount ? slideTexts : undefined
    })
  });
  closeModal();
}
