let state = null;
const proto = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${proto}://${location.host}`);

function escAttr(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;');
}

ws.onopen = () => {
  const el = document.getElementById('connStatus');
  if (el) el.textContent = 'онлайн';
};
ws.onclose = () => {
  const el = document.getElementById('connStatus');
  if (el) el.textContent = 'переподключение...';
};
ws.onmessage = (e) => {
  const msg = JSON.parse(e.data);
  if (msg.type === 'state') { state = msg.data; render(); }
};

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
  const approvals = sessions.filter((s) => s.status === 'pending_approval');
  document.getElementById('sessionsCount').textContent = sessions.length;
  document.getElementById('approvalsCount').textContent = approvals.length;

  document.getElementById('sessionsList').innerHTML = sessions.map((s) => `
    <div class="item" onclick="openSession('${s.id}')">
      <span>${s.mode === 'slideshow' ? '🎞' : '🎬'} ${s.headline || s.title}</span>
      <small>${s.status}</small>
    </div>
  `).join('') || '<small>Пусто</small>';

  document.getElementById('approvalsList').innerHTML = approvals.map((s) => `
    <div class="item" onclick="openSession('${s.id}')">
      <span>✅ ${s.headline || s.title}</span>
      <small>открыть</small>
    </div>
  `).join('') || '<small>Нет ожидающих</small>';
}

function openDept(deptId) {
  const dept = state.departments.find((d) => d.id === deptId);
  const workers = state.workers.filter((w) => w.departmentId === deptId);
  const rep = state.departmentReports?.[deptId];
  const contentActions = deptId === 'content' ? ContentActions.renderButtons({ openModal }) : '';

  const analystBlock = deptId === 'content' && rep?.posts ? `
    <details class="card">
      <summary><b>Аналитик отдела (подробно по постам)</b> — ${rep.summary || ''}</summary>
      ${rep.posts.map((p) => `<div>• ${p.title}: ${p.views} просм., ${p.likes} лайков (${p.status})</div>`).join('')}
    </details>
  ` : '';

  openModal(`
    <h3>${dept.name}</h3>
    ${contentActions}
    <div class="actions">
      <button class="ghost" onclick="openReport('${deptId}')">Последний отчёт</button>
    </div>
    ${analystBlock}
    ${workers.map((w) => `
      <div class="card">
        <b>${w.name}</b> — <small>${w.status}</small>
        <div>${w.lastLog || ''}</div>
      </div>
    `).join('')}
    <button class="ghost" onclick="closeModal()">Закрыть</button>
  `);
}

function openReport(deptId) {
  const rep = state.departmentReports?.[deptId];
  openModal(`
    <h3>Последний отчёт</h3>
    <pre class="card">${JSON.stringify(rep || { info: 'Отчётов пока нет' }, null, 2)}</pre>
    <button class="ghost" onclick="openDept('${deptId}')">Назад</button>
  `);
}

function toggleTag(sessionId, tag) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const input = document.getElementById('decKeywords');
  const current = (input ? input.value : s.keywords || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const idx = current.indexOf(tag);
  if (idx >= 0) current.splice(idx, 1);
  else current.push(tag);
  s.keywords = current.join(', ');
  if (input) input.value = s.keywords;
}

function cycleSlideText(sessionId, idx) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const opts = s.slideOptions?.[idx] || [
    s.headline || 'Слайд',
    `Детали: ${s.keywords || s.headline || ''}`,
    'Сохраняй и делись'
  ];
  const input = document.getElementById(`sl-${idx}`);
  const cur = input ? input.value.trim() : (s.slideTexts?.[idx] || '');
  const curIdx = opts.indexOf(cur);
  const next = opts[(curIdx + 1) % opts.length];
  s.slideTexts = s.slideTexts || [];
  s.slideTexts[idx] = next;
  if (input) input.value = next;
}

function openSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;

  const suggestedTags = s.suggestedTags || [];
  const tagsChips = suggestedTags.length
    ? `<div class="actions">${suggestedTags.map((t) =>
        `<button type="button" class="ghost" onclick="toggleTag('${s.id}', '${escAttr(t)}')">+ ${escAttr(t)}</button>`
      ).join('')}</div>`
    : '';

  const isSlideshow = s.mode === 'slideshow';
  const sh = s.slideshow || {};
  const slides = sh.slides || s.photos || [];

  const slidesBlock = isSlideshow ? `
    <div class="slides">
      ${slides.map((sl, i) => {
        const txt = s.slideTexts?.[i] ?? sl.text ?? '';
        return `
          <div class="card">
            <img src="${escAttr(sl.url)}" />
            <input class="field" id="sl-${i}" value="${escAttr(txt)}" />
            <button type="button" class="ghost" onclick="cycleSlideText('${s.id}', ${i})">Другой текст</button>
          </div>
        `;
      }).join('')}
    </div>
    ${sh.musicUrl ? `<div><small>Музыка (отдельно):</small><audio controls src="${escAttr(sh.musicUrl)}"></audio></div>` : ''}
    ${sh.mp4Url ? `<div class="grid-2"><video controls src="${escAttr(sh.mp4Url)}"></video><img src="${escAttr(sh.gifUrl)}" style="width:100%;border-radius:8px" /></div>` : ''}
  ` : `
    <div class="grid-2">
      <div><small>9:16</small><video controls src="${escAttr(s.variants?.shortsUrl || s.videoUrl)}"></video></div>
      <div><small>4:5</small><video controls src="${escAttr(s.variants?.reelsUrl || s.videoUrl)}"></video></div>
    </div>
  `;

  openModal(`
    <h3>Утверждение: ${escAttr(s.headline || s.title)}</h3>
    <label><small>Заголовок</small><input id="decHeadline" class="field" value="${escAttr(s.headline || s.title || '')}" /></label>
    <label><small>Текст поста</small><input id="decCap" class="field" value="${escAttr(s.caption || '')}" /></label>
    <label><small>Теги / ключевые слова</small><input id="decKeywords" class="field" value="${escAttr(s.keywords || '')}" /></label>
    ${tagsChips}
    ${slidesBlock}
    <div class="grid-2">
      <input id="mViews" class="field" type="number" value="${Number(s.metrics?.views) || 0}" placeholder="Просмотры" />
      <input id="mLikes" class="field" type="number" value="${Number(s.metrics?.likes) || 0}" placeholder="Лайки" />
    </div>
    <div class="actions">
      <button class="ghost" onclick="saveMetrics('${s.id}')">Сохранить метрики</button>
      <button class="ok" onclick="decide('${s.id}','approve',${isSlideshow ? slides.length : 0})">Утвердить всё</button>
      <button class="warn" onclick="decide('${s.id}','rework',0)">На доработку</button>
    </div>
  `);
}

async function saveMetrics(id) {
  await fetch(`/api/sessions/${id}/metrics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      views: Number(document.getElementById('mViews').value) || 0,
      likes: Number(document.getElementById('mLikes').value) || 0
    })
  });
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
      caption: document.getElementById('decCap')?.value || '',
      keywords: document.getElementById('decKeywords')?.value || '',
      suggestedTags: s?.suggestedTags || [],
      slideTexts: slidesCount ? slideTexts : undefined
    })
  });
  closeModal();
}
