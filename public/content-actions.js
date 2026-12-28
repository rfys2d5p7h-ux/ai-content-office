window.ContentActions = {
  renderButtons(api) {
    this.api = api;
    return `
      <div class="actions">
        <button onclick="ContentActions.openVideo()">Видео</button>
        <button class="ghost" onclick="ContentActions.openSlideshow()">Слайдшоу / GIF</button>
        <button class="ghost" onclick="ContentActions.openCustom()">Задача</button>
      </div>
    `;
  },
  openVideo() {
    this.api.openModal(`
      <h3>Новое видео</h3>
      <input id="vTitle" class="field" placeholder="Название" />
      <input id="vKw" class="field" placeholder="Ключевые слова" />
      <label><input id="vSub" type="checkbox" checked /> Текст на кадре</label>
      <label><input id="vVoice" type="checkbox" /> Озвучка голосом (локально)</label>
      <input id="vFile" type="file" accept="video/*" class="field" />
      <div class="actions">
        <button class="ok" onclick="ContentActions.submitVideo()">Запустить</button>
        <button class="ghost" onclick="closeModal()">Отмена</button>
      </div>
    `);
  },
  async submitVideo() {
    const file = document.getElementById('vFile').files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('title', document.getElementById('vTitle').value);
    fd.append('keywords', document.getElementById('vKw').value);
    fd.append('subtitles', String(document.getElementById('vSub').checked));
    fd.append('voiceover', String(document.getElementById('vVoice').checked));
    fd.append('video', file);
    await fetch('/api/sessions/video', { method: 'POST', body: fd });
    closeModal();
  },
  openSlideshow() {
    this.api.openModal(`
      <h3>Слайдшоу (MP4 + GIF 600x600)</h3>
      <input id="sTitle" class="field" placeholder="Название (например: Колонка Bluetooth)" />
      <input id="sKw" class="field" placeholder="Ключевые слова" />
      <div class="grid-2">
        <input id="sW" class="field" type="number" value="1080" placeholder="Ширина px" />
        <input id="sH" class="field" type="number" value="1350" placeholder="Высота px" />
      </div>
      <input id="sDur" class="field" type="number" value="12" placeholder="Длина (сек)" />
      <label><input id="sVoice" type="checkbox" /> Озвучка голосом (иначе случайный трек)</label>
      <input id="sFiles" type="file" accept="image/*" multiple class="field" />
      <div class="actions">
        <button class="ok" onclick="ContentActions.submitSlideshow()">Превью слайдов</button>
        <button class="ghost" onclick="closeModal()">Отмена</button>
      </div>
    `);
  },
  async submitSlideshow() {
    const files = document.getElementById('sFiles').files;
    if (!files.length) return;
    const fd = new FormData();
    fd.append('title', document.getElementById('sTitle').value);
    fd.append('keywords', document.getElementById('sKw').value);
    fd.append('width', document.getElementById('sW').value);
    fd.append('height', document.getElementById('sH').value);
    fd.append('durationSec', document.getElementById('sDur').value);
    fd.append('voiceover', String(document.getElementById('sVoice').checked));
    [...files].forEach((f) => fd.append('photos', f));
    await fetch('/api/sessions/slideshow', { method: 'POST', body: fd });
    closeModal();
  },
  openCustom() {
    this.api.openModal(`
      <h3>Произвольная задача</h3>
      <input id="cTitle" class="field" placeholder="Название задачи" />
      <input id="cNote" class="field" placeholder="Описание / параметры" />
      <div class="actions">
        <button class="ok" onclick="ContentActions.submitCustom()">Выполнить</button>
        <button class="ghost" onclick="closeModal()">Отмена</button>
      </div>
    `);
  },
  async submitCustom() {
    await fetch('/api/tasks/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workerId: 'w-custom',
        title: document.getElementById('cTitle').value,
        note: document.getElementById('cNote').value
      })
    });
    closeModal();
  }
};
