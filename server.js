const express = require('express');
const http = require('http');
const https = require('https');
const WebSocket = require('ws');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { createMediaService, VOICE_PRESETS } = require('./media');

const media = createMediaService(__dirname);
const { dirs, tools, ensureDefaultMusic, getMusicOptions, pickRandomMusic, synthesizeSpeech } = media;

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(dirs.uploadsDir));
app.use('/outputs', express.static(dirs.outputsDir));
app.use('/assets', express.static(path.join(dirs.root, 'assets')));
app.use(express.static(path.join(dirs.root, 'public')));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, dirs.uploadsDir),
    filename: (_, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`)
  }),
  limits: { fileSize: 150 * 1024 * 1024, files: 14 },
  fileFilter: (_, file, cb) => {
    const ok = /^(video|image)\//.test(file.mimetype || '');
    cb(ok ? null : new Error('Dozwolone tylko pliki wideo lub obrazy'), ok);
  }
});

const DEFAULT_END_LAYOUT = {
  title: { row: 0, col: 1 },
  price: { row: 1, col: 1 },
  cta: { row: 2, col: 1 }
};

const DEFAULT_DB = {
  departments: [
    { id: 'content', name: 'Tworzenie treÅci', color: '#7c3aed' },
    { id: 'marketing', name: 'Marketing', color: '#10b981' },
    { id: 'analytics', name: 'Analiza', color: '#3b82f6' },
    { id: 'accounting', name: 'KsiÄgowoÅÄ', color: '#f59e0b' }
  ],
  workers: [
    { id: 'w-copy', name: 'Tworzenie treÅci â¢ Teksty', departmentId: 'content', scriptFile: 'copy.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-video', name: 'Tworzenie treÅci â¢ Wideo', departmentId: 'content', scriptFile: 'video.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-slide', name: 'Tworzenie treÅci â¢ Pokaz slajdÃ³w', departmentId: 'content', scriptFile: 'slideshow.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-content-ana', name: 'Tworzenie treÅci â¢ Analityka', departmentId: 'content', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Podsumowanie dziaÅu', lastReport: null },
    { id: 'w-mkt', name: 'Marketing â¢ Kampanie', departmentId: 'marketing', scriptFile: 'publish.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-ana', name: 'Analiza â¢ Raporty', departmentId: 'analytics', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-acc', name: 'KsiÄgowoÅÄ â¢ Ewidencja', departmentId: 'accounting', scriptFile: 'accounting.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-custom', name: 'Zadania wÅasne', departmentId: 'accounting', scriptFile: 'custom.js', status: 'idle', progress: 0, lastLog: 'Zadania wÅasne', lastReport: null }
  ],
  integrations: {
    googleAds: { connected: false, accountId: '', updatedAt: null },
    meta: { connected: false, accountId: '', updatedAt: null }
  },
  activityLogs: [],
  errorLogs: [],
  sessions: [],
  departmentReports: { content: null, marketing: null, analytics: null, accounting: null }
};

// Ð¡ÐµÐºÑÐµÑÑ ÑÑÐ°Ð½Ð¸Ð¼ ÑÐ¾Ð»ÑÐºÐ¾ Ð² Ð¿Ð°Ð¼ÑÑÐ¸ Ð¿ÑÐ¾ÑÐµÑÑÐ°, Ð½Ðµ Ð¿Ð¸ÑÐµÐ¼ Ð² db.json Ð¸ Ð½Ðµ ÑÐ»ÑÐ¼ Ð¿Ð¾ WS
const integrationSecrets = { googleAds: '', meta: '' };

function loadDb() {
  if (process.env.RESET_DB === '1' || !fs.existsSync(dirs.dbFile)) {
    fs.writeFileSync(dirs.dbFile, JSON.stringify(DEFAULT_DB, null, 2));
    return structuredClone(DEFAULT_DB);
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(dirs.dbFile, 'utf8'));
    parsed.workers?.forEach((w) => {
      if (w.status === 'working') w.status = 'idle';
    });
    parsed.integrations = parsed.integrations || structuredClone(DEFAULT_DB.integrations);
    parsed.activityLogs = Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [];
    parsed.errorLogs = Array.isArray(parsed.errorLogs) ? parsed.errorLogs : [];
    parsed.sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    return parsed;
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

let db = loadDb();
ensureDefaultMusic().catch(() => {});

// ÐÑÐ»Ð¾Ð¶ÐµÐ½Ð½Ð°Ñ Ð°ÑÐ¾Ð¼Ð°ÑÐ½Ð°Ñ Ð·Ð°Ð¿Ð¸ÑÑ db.json Ð²Ð¼ÐµÑÑÐ¾ ÑÐ¸Ð½ÑÑÐ¾Ð½Ð½Ð¾Ð³Ð¾ writeFileSync Ð½Ð° ÐºÐ°Ð¶Ð´ÑÐ¹ broadcast
let persistTimer = null;
let writing = false;
let writePending = false;

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(async () => {
    persistTimer = null;
    if (writing) {
      writePending = true;
      return;
    }
    writing = true;
    try {
      const tmp = `${dirs.dbFile}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
      await fs.promises.rename(tmp, dirs.dbFile);
    } catch (e) {
      console.error('DB write error:', e.message);
    } finally {
      writing = false;
      if (writePending) {
        writePending = false;
        schedulePersist();
      }
    }
  }, 180);
}

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

function broadcast() {
  schedulePersist();
  const msg = JSON.stringify({ type: 'state', data: db });
  wss.clients.forEach((c) => {
    if (c.readyState === WebSocket.OPEN) c.send(msg);
  });
}

function pushActivity(departmentName, message) {
  db.activityLogs.unshift({ id: uuidv4(), at: new Date().toISOString(), departmentName, message });
  db.activityLogs = db.activityLogs.slice(0, 120);
}

function pushError(source, message, details = '') {
  db.errorLogs.unshift({
    id: uuidv4(),
    at: new Date().toISOString(),
    source,
    message: String(message || 'Nieznany bÅÄd'),
    details: String(details || '').slice(0, 2000)
  });
  db.errorLogs = db.errorLogs.slice(0, 80);
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 4500 }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

function localKeywordFallback(q) {
  const base = String(q || 'produkt').trim();
  return [
    base, `${base} cena`, `${base} opinie`, `${base} promocja`, `${base} warszawa`,
    `${base} polska`, `${base} nowoÅÄ`, `${base} sklep`, `${base} recenzja`, `${base} test`,
    `${base} ranking`, `${base} poradnik`, `${base} 2026`, `najlepszy ${base}`, `gdzie kupiÄ ${base}`
  ];
}

async function runWorker(worker, payload = {}) {
  const dept = db.departments.find((d) => d.id === worker.departmentId);
  const deptName = dept?.name || 'DziaÅ';
  const taskTitle = payload.headline || payload.title || 'Zadanie';

  worker.status = 'working';
  worker.progress = 15;
  worker.lastLog = taskTitle;
  pushActivity(deptName, `${deptName}: przetwarzanie Â«${taskTitle}Â»`);
  broadcast();

  const ctx = {
    task: { id: payload.id || uuidv4(), title: taskTitle, payload },
    tools,
    log: (m) => { worker.lastLog = String(m); pushActivity(deptName, `${deptName}: ${m}`); broadcast(); },
    progress: (p) => { worker.progress = Math.max(0, Math.min(100, p)); broadcast(); }
  };

  try {
    const scriptPath = path.join(dirs.scriptsDir, worker.scriptFile);
    if (!fs.existsSync(scriptPath)) {
      worker.status = 'idle';
      worker.progress = 100;
      worker.lastLog = 'PominiÄto (brak skryptu workera)';
      broadcast();
      return {};
    }
    delete require.cache[require.resolve(scriptPath)];
    const fn = require(scriptPath);
    const result = await fn(ctx);

    worker.status = 'idle';
    worker.progress = 100;
    worker.lastLog = result?.summary || 'Gotowe';
    const report = { id: uuidv4(), at: new Date().toISOString(), departmentName: deptName, ...result };
    worker.lastReport = report;
    db.departmentReports[worker.departmentId] = report;
    pushActivity(deptName, `${deptName}: ${worker.lastLog}`);
    broadcast();
    return result;
  } catch (e) {
    worker.status = 'error';
    worker.lastLog = e.message;
    pushError(deptName, e.message, e.stack || '');
    pushActivity(deptName, `${deptName} â bÅÄd: ${e.message}`);
    broadcast();
    throw e;
  }
}

async function refreshContentAnalytics() {
  const anaWorker = db.workers.find((w) => w.id === 'w-content-ana');
  if (!anaWorker) return;
  const posts = db.sessions
    .filter((s) => s.departmentId === 'content')
    .map((s) => ({
      id: s.id,
      title: s.headline || s.title,
      mode: s.mode,
      status: s.status,
      views: Number(s.metrics?.views) || 0,
      likes: Number(s.metrics?.likes) || 0
    }));
  await runWorker(anaWorker, { scopeDepartmentId: 'content', posts }).catch(() => {});
}

app.get('/api/health', (_, res) => res.status(200).json({ ok: true }));
app.get('/api/state', (_, res) => res.json(db));
app.get('/api/voices', (_, res) => res.json(VOICE_PRESETS));

// ÐÐ²ÑÐ¾Ð¿Ð¾Ð´Ð±Ð¾Ñ ÐºÐ»ÑÑÐµÐ²ÑÑ ÑÐ»Ð¾Ð² Ð¿Ð¾ Ð·Ð°Ð³Ð¾Ð»Ð¾Ð²ÐºÑ (Ð±ÐµÑÐ¿Ð»Ð°ÑÐ½ÑÐ¹ Google Suggest + fallback)
app.get('/api/keywords/suggest', async (req, res) => {
  const q = String(req.query?.q || '').trim();
  if (!q) return res.json({ primary: [], extra: [] });
  let list = [];
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=pl&q=${encodeURIComponent(q)}`;
    const json = await fetchJson(url);
    if (Array.isArray(json?.[1])) list = json[1].map((s) => String(s).trim()).filter(Boolean);
  } catch {}
  const fallback = localKeywordFallback(q);
  const merged = [...new Set([...list, ...fallback])];
  res.json({ primary: merged.slice(0, 6), extra: merged.slice(6, 16) });
});

// ÐÐ±Ð½Ð¾Ð²Ð»ÐµÐ½Ð¸Ðµ Ð¼ÐµÑÑÐ¸Ðº Meta API Ð¿ÑÐ¸ Ð²ÑÐ¾Ð´Ðµ Ð² Analiza
app.post('/api/analytics/refresh', async (_, res) => {
  const meta = db.integrations.meta || {};
  const token = integrationSecrets.meta || process.env.META_ACCESS_TOKEN || '';
  const published = db.sessions.filter((s) => s.status === 'published' || s.publishedAt);
  let updated = 0;

  for (const s of published) {
    if (meta.connected && token && s.metaMediaId) {
      try {
        const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(s.metaMediaId)}?fields=like_count,insights.metric(plays,reach)&access_token=${encodeURIComponent(token)}`;
        const data = await fetchJson(url);
        const plays = data?.insights?.data?.find((m) => m.name === 'plays')?.values?.[0]?.value;
        s.metrics = {
          views: Number(plays ?? s.metrics?.views ?? 0),
          likes: Number(data?.like_count ?? s.metrics?.likes ?? 0),
          updatedAt: new Date().toISOString()
        };
        updated += 1;
      } catch {}
    } else if (!s.metrics?.updatedAt) {
      s.metrics = {
        views: Number(s.metrics?.views) || 0,
        likes: Number(s.metrics?.likes) || 0,
        updatedAt: new Date().toISOString()
      };
    }
  }
  pushActivity('Analiza', `OdÅwieÅ¼ono metryki Meta (${updated} z API, ${published.length} opublikowanych)`);
  await refreshContentAnalytics();
  broadcast();
  res.json({ ok: true, updated, totalPublished: published.length, sessions: db.sessions });
});

app.post('/api/integrations/:provider/connect', (req, res) => {
  const { provider } = req.params;
  if (!['googleAds', 'meta'].includes(provider)) return res.status(400).json({ error: 'Nieznany dostawca' });
  const accountId = String(req.body?.accountId || '').trim();
  const apiKey = String(req.body?.apiKey || '').trim();
  if (!accountId || !apiKey) {
    pushError('Marketing', `Brak ID lub klucza API dla ${provider}`);
    broadcast();
    return res.status(400).json({ error: 'Podaj ID konta i klucz API' });
  }
  integrationSecrets[provider] = apiKey;
  db.integrations[provider] = { connected: true, accountId, updatedAt: new Date().toISOString() };
  pushActivity('Marketing', `PoÅÄczono ${provider === 'googleAds' ? 'Google Ads' : 'Meta'} (${accountId})`);
  broadcast();
  res.json(db.integrations[provider]);
});

app.post('/api/integrations/:provider/disconnect', (req, res) => {
  const { provider } = req.params;
  if (!['googleAds', 'meta'].includes(provider)) return res.status(400).json({ error: 'Nieznany dostawca' });
  integrationSecrets[provider] = '';
  db.integrations[provider] = { connected: false, accountId: '', updatedAt: new Date().toISOString() };
  pushActivity('Marketing', `RozÅÄczono ${provider === 'googleAds' ? 'Google Ads' : 'Meta'}`);
  broadcast();
  res.json(db.integrations[provider]);
});

app.post('/api/tts', async (req, res) => {
  try {
    const file = `tts-${Date.now()}.wav`;
    const full = path.join(dirs.outputsDir, file);
    await synthesizeSpeech(req.body?.text || 'PodglÄd lektora', full, req.body?.voice || 'pl_female');
    res.json({ url: `/outputs/${file}` });
  } catch (e) {
    pushError('TTS', e.message, e.stack || '');
    broadcast();
    res.status(500).json({ error: e.message });
  }
});

app.post(
  '/api/sessions/video',
  upload.fields([{ name: 'video', maxCount: 1 }, { name: 'endSlide', maxCount: 1 }]),
  async (req, res) => {
    const videoFile = req.files?.video?.[0];
    if (!videoFile) return res.status(400).json({ error: 'Brak pliku wideo' });
    const endSlideFile = req.files?.endSlide?.[0] || null;
    const videoUrl = `/uploads/${videoFile.filename}`;
    const musicOptions = getMusicOptions();

    let endSlideLayout = structuredClone(DEFAULT_END_LAYOUT);
    try { if (req.body.endSlideLayout) endSlideLayout = JSON.parse(req.body.endSlideLayout); } catch {}
    let suggestedTags = [];
    try { if (req.body.suggestedTags) suggestedTags = JSON.parse(req.body.suggestedTags); } catch {}

    const session = {
      id: uuidv4(),
      departmentId: 'content',
      mode: 'video',
      title: req.body.title || videoFile.originalname,
      headline: req.body.title || videoFile.originalname,
      keywords: req.body.keywords || '',
      suggestedTags,
      price: req.body.price || '',
      fileName: videoFile.filename,
      videoUrl,
      endSlideFile: endSlideFile ? endSlideFile.filename : null,
      endSlideUrl: endSlideFile ? `/uploads/${endSlideFile.filename}` : null,
      endSlideSec: Math.max(1, Math.min(15, Number(req.body.endSlideSec) || 4)),
      endSlideText: req.body.endSlideText || '',
      textBgColor: req.body.textBgColor || 'rgba(0,0,0,0.62)',
      endSlideLayout,
      musicOptions,
      musicUrl: req.body.musicUrl || musicOptions[0]?.url || pickRandomMusic(),
      variants: { shortsUrl: videoUrl, reelsUrl: videoUrl },
      subtitles: req.body.subtitles === 'true',
      voiceover: req.body.voiceover === 'true',
      voicePreset: req.body.voicePreset || 'pl_female',
      metrics: { views: 0, likes: 0 },
      status: 'processing',
      createdAt: new Date().toISOString()
    };

    db.sessions.unshift(session);
    pushActivity('Tworzenie treÅci', `Uruchomiono wideo Â«${session.headline}Â»`);
    broadcast();
    res.json(session);

    try {
      const copyW = db.workers.find((w) => w.id === 'w-copy');
      const vidW = db.workers.find((w) => w.id === 'w-video');
      if (copyW) Object.assign(session, await runWorker(copyW, session));
      if (vidW) Object.assign(session, await runWorker(vidW, session));
      session.status = 'pending_approval';
    } catch {
      session.status = 'rework';
    }
    await refreshContentAnalytics();
    broadcast();
  }
);

app.post('/api/sessions/slideshow', upload.array('photos', 12), async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Dodaj zdjÄcia' });
  const photos = files.map((f) => ({ fileName: f.filename, url: `/uploads/${f.filename}` }));
  const musicOptions = getMusicOptions();

  let slideTexts = [];
  let suggestedTags = [];
  try { if (req.body.slideTexts) slideTexts = JSON.parse(req.body.slideTexts); } catch {}
  try { if (req.body.suggestedTags) suggestedTags = JSON.parse(req.body.suggestedTags); } catch {}

  const session = {
    id: uuidv4(),
    departmentId: 'content',
    mode: 'slideshow',
    title: req.body.title || 'Pokaz slajdÃ³w',
    headline: req.body.title || 'Pokaz slajdÃ³w',
    keywords: req.body.keywords || '',
    suggestedTags,
    slideTexts,
    price: req.body.price || '',
    endSlideText: req.body.endSlideText || '',
    width: Number(req.body.width) || 1080,
    height: Number(req.body.height) || 1350,
    durationSec: Number(req.body.durationSec) || 12,
    slidesCount: photos.length,
    voiceover: req.body.voiceover === 'true',
    voicePreset: req.body.voicePreset || 'pl_female',
    transition: req.body.transition || 'fade',
    photos,
    musicOptions,
    musicUrl: req.body.musicUrl || musicOptions[0]?.url || pickRandomMusic(),
    metrics: { views: 0, likes: 0 },
    status: 'processing',
    createdAt: new Date().toISOString()
  };

  db.sessions.unshift(session);
  pushActivity('Tworzenie treÅci', `Uruchomiono pokaz slajdÃ³w Â«${session.headline}Â»`);
  broadcast();
  res.json(session);

  try {
    const copyW = db.workers.find((w) => w.id === 'w-copy');
    const slideW = db.workers.find((w) => w.id === 'w-slide');
    if (copyW) Object.assign(session, await runWorker(copyW, session));
    if (slideW) Object.assign(session, await runWorker(slideW, { ...session, stage: 'preview' }));
    session.status = 'pending_approval';
  } catch {
    session.status = 'rework';
  }
  await refreshContentAnalytics();
  broadcast();
});

app.post('/api/sessions/:id/metrics', async (req, res) => {
  const s = db.sessions.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Nie znaleziono' });
  s.metrics = { views: Number(req.body.views) || 0, likes: Number(req.body.likes) || 0, updatedAt: new Date().toISOString() };
  await refreshContentAnalytics();
  broadcast();
  res.json(s);
});

// Ð Ð°Ð·Ð´ÐµÐ»ÐµÐ½Ð¸Ðµ decision: 'rework' | 'approve' (approved_unpublished) | 'publish' (published)
app.post('/api/sessions/:id/decision', async (req, res) => {
  const session = db.sessions.find((s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Nie znaleziono' });

  const {
    decision = 'approve',
    headline, headlineOptions, caption, keywords, suggestedTags,
    slideTexts, transition, voicePreset, musicUrl, price,
    endSlideSec, endSlideText, endSlideLayout, textBgColor, publishAt
  } = req.body || {};

  if (typeof headline === 'string') session.headline = headline;
  if (Array.isArray(headlineOptions)) session.headlineOptions = headlineOptions;
  if (typeof caption === 'string') session.caption = caption;
  if (typeof keywords === 'string') session.keywords = keywords;
  if (Array.isArray(suggestedTags)) session.suggestedTags = suggestedTags;
  if (Array.isArray(slideTexts)) session.slideTexts = slideTexts;
  if (typeof transition === 'string') session.transition = transition;
  if (typeof voicePreset === 'string') session.voicePreset = voicePreset;
  if (typeof musicUrl === 'string') session.musicUrl = musicUrl;
  if (typeof price === 'string') session.price = price;
  if (endSlideSec !== undefined) session.endSlideSec = Math.max(1, Math.min(15, Number(endSlideSec) || 4));
  if (typeof endSlideText === 'string') session.endSlideText = endSlideText;
  if (typeof textBgColor === 'string') session.textBgColor = textBgColor;
  if (endSlideLayout && typeof endSlideLayout === 'object') session.endSlideLayout = endSlideLayout;
  if (typeof publishAt === 'string') session.publishAt = publishAt;

  if (decision === 'rework') {
    session.status = 'rework';
    session.approvedForPublish = false;
    pushActivity('Akceptacje', `Sesja Â«${session.headline}Â» odesÅana do poprawy`);
    broadcast();
    return res.json(session);
  }

  if (decision === 'approve') {
    session.status = 'compiling';
    session.approvedForPublish = true;
    pushActivity('Akceptacje', `Zatwierdzono Â«${session.headline}Â» (do publikacji w Marketingu)`);
    broadcast();
    res.json(session);

    try {
      if (session.mode === 'video') {
        const vidW = db.workers.find((w) => w.id === 'w-video');
        if (vidW) Object.assign(session, await runWorker(vidW, session));
      } else if (session.mode === 'slideshow') {
        const slideW = db.workers.find((w) => w.id === 'w-slide');
        if (slideW) Object.assign(session, await runWorker(slideW, { ...session, stage: 'compile' }));
      }
      session.status = 'approved_unpublished';
    } catch {
      session.status = 'rework';
    }
    await refreshContentAnalytics();
    broadcast();
    return;
  }

  // decision === 'publish'
  session.status = 'compiling';
  pushActivity('Marketing', `Publikacja Â«${session.headline}Â»`);
  broadcast();
  res.json(session);

  try {
    const mktW = db.workers.find((w) => w.id === 'w-mkt');
    const accW = db.workers.find((w) => w.id === 'w-acc');
    if (mktW) await runWorker(mktW, session);
    session.status = 'published';
    session.publishedAt = new Date().toISOString();
    session.approvedForPublish = true;
    if (accW) {
      await runWorker(accW, {
        sessionsCount: db.sessions.length,
        publishedCount: db.sessions.filter((x) => x.status === 'published').length
      });
    }
  } catch {
    session.status = 'approved_unpublished';
  }
  await refreshContentAnalytics();
  broadcast();
});

app.post('/api/tasks/custom', async (req, res) => {
  const worker = db.workers.find((w) => w.id === req.body?.workerId) || db.workers.find((w) => w.id === 'w-custom');
  if (!worker) return res.status(404).json({ error: 'Brak pracownika' });
  res.json({ ok: true });
  await runWorker(worker, { title: req.body?.title || 'Zadanie', note: req.body?.note || '' }).catch(() => {});
});

wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'state', data: db })));
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`StudioPro AI Office ready on port ${PORT}`));
