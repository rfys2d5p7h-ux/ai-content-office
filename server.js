const express = require('express');
const http = require('http');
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
    filename: (_, file, cb) =>
      cb(null, `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`)
  })
});

const DEFAULT_END_LAYOUT = {
  title: { row: 0, col: 1 },
  price: { row: 1, col: 1 },
  cta: { row: 2, col: 1 }
};

const DEFAULT_DB = {
  departments: [
    { id: 'content', name: 'Tworzenie treści', color: '#7c3aed' },
    { id: 'marketing', name: 'Marketing', color: '#f59e0b' },
    { id: 'analytics', name: 'Analityka', color: '#3b82f6' },
    { id: 'accounting', name: 'Księgowość', color: '#10b981' }
  ],
  workers: [
    { id: 'w-copy', name: 'Tworzenie treści • Teksty', departmentId: 'content', scriptFile: 'copy.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-video', name: 'Tworzenie treści • Wideo', departmentId: 'content', scriptFile: 'video.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-slide', name: 'Tworzenie treści • Pokaz slajdów', departmentId: 'content', scriptFile: 'slideshow.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-content-ana', name: 'Tworzenie treści • Analityka', departmentId: 'content', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Podsumowanie działu', lastReport: null },
    { id: 'w-mkt', name: 'Marketing • Kampanie', departmentId: 'marketing', scriptFile: 'publish.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-ana', name: 'Analityka • Raporty', departmentId: 'analytics', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-acc', name: 'Księgowość • Ewidencja', departmentId: 'accounting', scriptFile: 'accounting.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-custom', name: 'Księgowość • Zadania własne', departmentId: 'accounting', scriptFile: 'custom.js', status: 'idle', progress: 0, lastLog: 'Zadania własne', lastReport: null }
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

function loadDb() {
  if (process.env.RESET_DB === '1' || !fs.existsSync(dirs.dbFile)) {
    fs.writeFileSync(dirs.dbFile, JSON.stringify(DEFAULT_DB, null, 2));
    return structuredClone(DEFAULT_DB);
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(dirs.dbFile, 'utf8'));
    parsed.workers?.forEach((w) => {
      if (w.status === 'working') w.status = 'idle';
      const deptName = parsed.departments?.find((d) => d.id === w.departmentId)?.name;
      if (deptName && w.name) {
        w.name = w.name.replace(/^[A-Za-zÀ-ž]+\s*\(([^)]+)\)/, `${deptName} • $1`);
      }
    });
    parsed.integrations = parsed.integrations || structuredClone(DEFAULT_DB.integrations);
    parsed.activityLogs = Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [];
    parsed.errorLogs = Array.isArray(parsed.errorLogs) ? parsed.errorLogs : [];
    return parsed;
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

let db = loadDb();
ensureDefaultMusic().catch(() => {});

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

function broadcast() {
  fs.writeFileSync(dirs.dbFile, JSON.stringify(db, null, 2));
  const msg = JSON.stringify({ type: 'state', data: db });
  wss.clients.forEach((c) => {
    if (c.readyState === WebSocket.OPEN) c.send(msg);
  });
}

function pushActivity(departmentName, message) {
  db.activityLogs.unshift({
    id: uuidv4(),
    at: new Date().toISOString(),
    departmentName,
    message
  });
  db.activityLogs = db.activityLogs.slice(0, 120);
}

function pushError(source, message, details = '') {
  db.errorLogs.unshift({
    id: uuidv4(),
    at: new Date().toISOString(),
    source,
    message: String(message || 'Nieznany błąd'),
    details: String(details || '').slice(0, 2000)
  });
  db.errorLogs = db.errorLogs.slice(0, 80);
}

async function runWorker(worker, payload = {}) {
  const dept = db.departments.find((d) => d.id === worker.departmentId);
  const deptName = dept?.name || 'Dział';
  const taskTitle = payload.headline || payload.title || 'Zadanie';

  worker.status = 'working';
  worker.progress = 15;
  worker.lastLog = taskTitle;
  pushActivity(deptName, `${deptName}: przetwarzanie «${taskTitle}»`);
  broadcast();

  const ctx = {
    task: { id: payload.id || uuidv4(), title: taskTitle, payload },
    tools,
    log: (m) => {
      worker.lastLog = String(m);
      pushActivity(deptName, `${deptName}: ${m}`);
      broadcast();
    },
    progress: (p) => {
      worker.progress = Math.max(0, Math.min(100, p));
      broadcast();
    }
  };

  try {
    const scriptPath = path.join(dirs.scriptsDir, worker.scriptFile);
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
    pushActivity(deptName, `${deptName} — błąd: ${e.message}`);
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

app.post('/api/integrations/:provider/connect', (req, res) => {
  const { provider } = req.params;
  if (!['googleAds', 'meta'].includes(provider)) {
    return res.status(400).json({ error: 'Nieznany dostawca' });
  }
  const accountId = String(req.body?.accountId || '').trim();
  const apiKey = String(req.body?.apiKey || '').trim();
  if (!accountId || !apiKey) {
    pushError('Marketing', `Brak ID lub klucza API dla ${provider}`);
    broadcast();
    return res.status(400).json({ error: 'Podaj ID konta i klucz API' });
  }
  db.integrations[provider] = { connected: true, accountId, updatedAt: new Date().toISOString() };
  pushActivity('Marketing', `Połączono ${provider === 'googleAds' ? 'Google Ads' : 'Meta'} (${accountId})`);
  broadcast();
  res.json(db.integrations[provider]);
});

app.post('/api/integrations/:provider/disconnect', (req, res) => {
  const { provider } = req.params;
  if (!['googleAds', 'meta'].includes(provider)) {
    return res.status(400).json({ error: 'Nieznany dostawca' });
  }
  db.integrations[provider] = { connected: false, accountId: '', updatedAt: new Date().toISOString() };
  pushActivity('Marketing', `Rozłączono ${provider === 'googleAds' ? 'Google Ads' : 'Meta'}`);
  broadcast();
  res.json(db.integrations[provider]);
});

app.post('/api/tts', async (req, res) => {
  try {
    const file = `tts-${Date.now()}.wav`;
    const full = path.join(dirs.outputsDir, file);
    await synthesizeSpeech(req.body?.text || 'Podgląd lektora', full, req.body?.voice || 'pl_female');
    res.json({ url: `/outputs/${file}` });
  } catch (e) {
    pushError('TTS', e.message, e.stack || '');
    broadcast();
    res.status(500).json({ error: e.message });
  }
});

app.post(
  '/api/sessions/video',
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'endSlide', maxCount: 1 }
  ]),
  async (req, res) => {
    const videoFile = req.files?.video?.[0];
    if (!videoFile) return res.status(400).json({ error: 'Brak pliku wideo' });

    const endSlideFile = req.files?.endSlide?.[0] || null;
    const videoUrl = `/uploads/${videoFile.filename}`;
    const musicOptions = getMusicOptions();

    const session = {
      id: uuidv4(),
      departmentId: 'content',
      mode: 'video',
      title: req.body.title || videoFile.originalname,
      headline: req.body.title || videoFile.originalname,
      keywords: req.body.keywords || '',
      price: req.body.price || '',
      fileName: videoFile.filename,
      videoUrl,
      endSlideFile: endSlideFile ? endSlideFile.filename : null,
      endSlideUrl: endSlideFile ? `/uploads/${endSlideFile.filename}` : null,
      endSlideSec: Math.max(1, Math.min(15, Number(req.body.endSlideSec) || 4)),
      endSlideText: req.body.endSlideText || '',
      endSlideLayout: structuredClone(DEFAULT_END_LAYOUT),
      musicOptions,
      musicUrl: musicOptions[0]?.url || pickRandomMusic(),
      variants: { shortsUrl: videoUrl, reelsUrl: videoUrl },
      subtitles: req.body.subtitles === 'true',
      voiceover: req.body.voiceover === 'true',
      voicePreset: req.body.voicePreset || 'pl_female',
      metrics: { views: 0, likes: 0 },
      status: 'processing',
      createdAt: new Date().toISOString()
    };

    db.sessions.unshift(session);
    pushActivity('Tworzenie treści', `Uruchomiono wideo «${session.headline}»`);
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
  if (!files.length) return res.status(400).json({ error: 'Dodaj zdjęcia' });

  const photos = files.map((f) => ({ fileName: f.filename, url: `/uploads/${f.filename}` }));
  const musicOptions = getMusicOptions();

  const session = {
    id: uuidv4(),
    departmentId: 'content',
    mode: 'slideshow',
    title: req.body.title || 'Pokaz slajdów',
    headline: req.body.title || 'Pokaz slajdów',
    keywords: req.body.keywords || '',
    width: Number(req.body.width) || 1080,
    height: Number(req.body.height) || 1350,
    durationSec: Number(req.body.durationSec) || 12,
    slidesCount: photos.length,
    voiceover: req.body.voiceover === 'true',
    voicePreset: req.body.voicePreset || 'pl_female',
    transition: 'fade',
    photos,
    musicOptions,
    musicUrl: musicOptions[0]?.url || pickRandomMusic(),
    metrics: { views: 0, likes: 0 },
    status: 'processing',
    createdAt: new Date().toISOString()
  };

  db.sessions.unshift(session);
  pushActivity('Tworzenie treści', `Uruchomiono pokaz slajdów «${session.headline}»`);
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
  s.metrics = { views: Number(req.body.views) || 0, likes: Number(req.body.likes) || 0 };
  await refreshContentAnalytics();
  broadcast();
  res.json(s);
});

app.post('/api/sessions/:id/decision', async (req, res) => {
  const session = db.sessions.find((s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Nie znaleziono' });

  const {
    decision,
    headline,
    headlineOptions,
    caption,
    keywords,
    suggestedTags,
    slideTexts,
    transition,
    voicePreset,
    musicUrl,
    price,
    endSlideSec,
    endSlideText,
    endSlideLayout,
    publishAt
  } = req.body;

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
  if (endSlideLayout && typeof endSlideLayout === 'object') session.endSlideLayout = endSlideLayout;
  if (typeof publishAt === 'string') session.publishAt = publishAt;

  if (decision === 'rework') {
    session.status = 'rework';
    pushActivity('Akceptacje', `Sesja «${session.headline}» odesłana do poprawy`);
    broadcast();
    return res.json(session);
  }

  session.status = 'compiling';
  pushActivity('Akceptacje', `Zaakceptowano «${session.headline}», trwa kompilacja`);
  broadcast();
  res.json(session);

  try {
    if (session.mode === 'video') {
      const vidW = db.workers.find((w) => w.id === 'w-video');
      if (vidW) Object.assign(session, await runWorker(vidW, session));
    }
    if (session.mode === 'slideshow') {
      const slideW = db.workers.find((w) => w.id === 'w-slide');
      if (slideW) Object.assign(session, await runWorker(slideW, { ...session, stage: 'compile' }));
    }
    const mktW = db.workers.find((w) => w.id === 'w-mkt');
    const accW = db.workers.find((w) => w.id === 'w-acc');
    if (mktW) await runWorker(mktW, session);
    session.status = 'published';
    if (accW) {
      await runWorker(accW, {
        sessionsCount: db.sessions.length,
        publishedCount: db.sessions.filter((x) => x.status === 'published').length
      });
    }
  } catch {
    session.status = 'rework';
  }
  await refreshContentAnalytics();
  broadcast();
});

app.post('/api/tasks/custom', async (req, res) => {
  const worker =
    db.workers.find((w) => w.id === req.body.workerId) ||
    db.workers.find((w) => w.id === 'w-custom');
  if (!worker) return res.status(404).json({ error: 'Brak pracownika' });
  res.json({ ok: true });
  await runWorker(worker, { title: req.body.title || 'Zadanie', note: req.body.note || '' }).catch(() => {});
});

wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'state', data: db })));

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`StudioPro AI Office ready on port ${PORT}`));
