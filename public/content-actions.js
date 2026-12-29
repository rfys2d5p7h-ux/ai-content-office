window.ContentActions = {
  renderButtons(api) {
    this.api = api;
    return `
      <div class="actions">
        <button onclick="ContentActions.openVideo()">Wideo</button>
        <button class="ghost" onclick="ContentActions.openSlideshow()">Pokaz slajdów / GIF</button>
        <button class="ghost" onclick="ContentActions.openCustom()">Zadanie</button>
      </div>
    `;
  },
  openVideo() {
    this.api.openModal(`
      <div class="head"><h3>Nowe wideo</h3><button class="ghost" onclick="closeModal()">✕</button></div>
      <input id="vTitle" class="field" placeholder="Nazwa / nagłówek" />
      <input id="vKw" class="field" placeholder="Słowa kluczowe" />
      <div class="grid-2">
        <input id="vPrice" class="field" placeholder="Cena (np. 199 zł)" />
        <input id="vEndSec" class="field" type="number" value="4" min="1" max="15" placeholder="Slajd końcowy (s)" />
      </div>
      <input id="vEndText" class="field" placeholder="Krótki CTA na slajdzie końcowym" />
      <label><small>Głos lektora</small>
        <select id="vVoicePreset" class="field">
          <option value="pl_female">Polski (kobieta, naturalny)</option>
          <option value="pl_male">Polski (mężczyzna, reklama)</option>
          <option value="pl_fast">Polski (dynamiczny)</option>
          <option value="pl_piper">Polski (Piper HD — lokalnie)</option>
          <option value="en_clear">English (neutral)</option>
        </select>
      </label>
      <label><input id="vSub" type="checkbox" checked /> Napisy na kadrze</label>
      <label><input id="vVoice" type="checkbox" /> Lektor (TTS)</label>
      <label><small>Plik wideo</small><input id="vFile" type="file" accept="video/*" class="field" /></label>
      <label><small>Zdjęcie slajdu końcowego (opcjonalnie)</small><input id="vEndFile" type="file" accept="image/*" class="field" /></label>
      <div class="actions">
        <button class="ok" onclick="ContentActions.submitVideo()">Uruchom</button>
        <button class="ghost" onclick="closeModal()">Anuluj</button>
      </div>
    `);
  },
  async submitVideo() {
    const file = document.getElementById('vFile').files[0];
    if (!file) return;
    const endFile = document.getElementById('vEndFile').files[0];
    const fd = new FormData();
    fd.append('title', document.getElementById('vTitle').value);
    fd.append('keywords', document.getElementById('vKw').value);
    fd.append('price', document.getElementById('vPrice').value);
    fd.append('endSlideSec', document.getElementById('vEndSec').value || '4');
    fd.append('endSlideText', document.getElementById('vEndText').value);
    fd.append('voicePreset', document.getElementById('vVoicePreset').value);
    fd.append('subtitles', String(document.getElementById('vSub').checked));
    fd.append('voiceover', String(document.getElementById('vVoice').checked));
    fd.append('video', file);
    if (endFile) fd.append('endSlide', endFile);
    await fetch('/api/sessions/video', { method: 'POST', body: fd });
    closeModal();
  },
  openSlideshow() {
    this.api.openModal(`
      <div class="head"><h3>Pokaz slajdów (MP4 + GIF 600x600)</h3><button class="ghost" onclick="closeModal()">✕</button></div>
      <input id="sTitle" class="field" placeholder="Nazwa / nagłówek" />
      <input id="sKw" class="field" placeholder="Słowa kluczowe" />
      <div class="grid-2">
        <input id="sW" class="field" type="number" value="1080" placeholder="Szerokość px" />
        <input id="sH" class="field" type="number" value="1350" placeholder="Wysokość px" />
      </div>
      <input id="sDur" class="field" type="number" value="12" placeholder="Czas trwania (s)" />
      <label><small>Głos lektora</small>
        <select id="sVoicePreset" class="field">
          <option value="pl_female">Polski (kobieta, naturalny)</option>
          <option value="pl_male">Polski (mężczyzna, reklama)</option>
          <option value="pl_fast">Polski (dynamiczny)</option>
          <option value="pl_piper">Polski (Piper HD — lokalnie)</option>
          <option value="en_clear">English (neutral)</option>
        </select>
      </label>
      <label><input id="sVoice" type="checkbox" /> Lektor (TTS)</label>
      <input id="sFiles" type="file" accept="image/*" multiple class="field" />
      <div class="actions">
        <button class="ok" onclick="ContentActions.submitSlideshow()">Podgląd slajdów</button>
        <button class="ghost" onclick="closeModal()">Anuluj</button>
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
    fd.append('voicePreset', document.getElementById('sVoicePreset').value);
    fd.append('voiceover', String(document.getElementById('sVoice').checked));
    [...files].forEach((f) => fd.append('photos', f));
    await fetch('/api/sessions/slideshow', { method: 'POST', body: fd });
    closeModal();
  },
  openCustom() {
    this.api.openModal(`
      <div class="head"><h3>Zadanie własne</h3><button class="ghost" onclick="closeModal()">✕</button></div>
      <input id="cTitle" class="field" placeholder="Tytuł zadania" />
      <input id="cNote" class="field" placeholder="Opis / parametry" />
      <div class="actions">
        <button class="ok" onclick="ContentActions.submitCustom()">Wykonaj</button>
        <button class="ghost" onclick="closeModal()">Anuluj</button>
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
