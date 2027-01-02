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

const PORT = Number(process.env.PORT || 3000);
const VAT_RATES = [23, 8, 5, 0];

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(dirs.uploadsDir));
app.use('/outputs', express.static(dirs.outputsDir));
app.use('/assets', express.static(path.join(dirs.root, 'assets')));
app.use(express.static(path.join(dirs.root, 'public')));

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'file'));
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'file';
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, dirs.uploadsDir),
    filename: (_, file, cb) => cb(null, `${Date.now()}-${sanitizeFilename(file.originalname)}`)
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
  scrumTasks: [],
  invoices: [],
  departmentReports: { content: null, marketing: null, analytics: null, accounting: null }
};

const integrationSecrets = { googleAds: '', meta: '' };
const activeSessionLocks = new Set();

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
    parsed.sessions?.forEach((s) => {
      if (s.status === 'compiling' || s.status === 'processing') s.status = 'rework';
    });
    parsed.integrations = parsed.integrations || structuredClone(DEFAULT_DB.integrations);
    for (const key of ['googleAds', 'meta']) {
      if (!integrationSecrets[key] && parsed.integrations[key]?.connected) {
        parsed.integrations[key].connected = false;
      }
    }
    parsed.activityLogs = Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [];
    parsed.errorLogs = Array.isArray(parsed.errorLogs) ? parsed.errorLogs : [];
    parsed.sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    parsed.scrumTasks = Array.isArray(parsed.scrumTasks) ? parsed.scrumTasks : [];
    parsed.invoices = Array.isArray(parsed.invoices) ? parsed.invoices : [];
    parsed.departmentReports = {
      ...structuredClone(DEFAULT_DB.departmentReports),
      ...(parsed.departmentReports && typeof parsed.departmentReports === 'object' ? parsed.departmentReports : {})
    };
    return parsed;
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

let db = loadDb();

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
  const payload = JSON.stringify({ type: 'state', data: { ...db, musicOptions: getMusicOptions() } });
  wss.clients.forEach((c) => {
    if (c.readyState === WebSocket.OPEN) c.send(payload);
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

function mergeWorkerOutput(session, output) {
  if (!output || typeof output !== 'object') return;
  if (output.variants && typeof output.variants === 'object') {
    session.variants = { ...(session.variants || {}), ...output.variants };
  }
  if (output.slideshow && typeof output.slideshow === 'object') {
    session.slideshow = { ...(session.slideshow || {}), ...output.slideshow };
  }
  if (typeof output.headline === 'string' && output.headline.trim()) session.headline = output.headline;
  if (Array.isArray(output.headlineOptions)) session.headlineOptions = output.headlineOptions;
  if (typeof output.caption === 'string' && !session.caption) session.caption = output.caption;
  if (typeof output.keywords === 'string') session.keywords = output.keywords;
  if (Array.isArray(output.suggestedTags)) session.suggestedTags = output.suggestedTags;
  if (typeof output.voiceoverText === 'string') session.voiceoverText = output.voiceoverText;
  if (Array.isArray(output.slideTexts) && (!Array.isArray(session.slideTexts) || !session.slideTexts.length)) {
    session.slideTexts = output.slideTexts;
  }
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

function estimateSearchVolume(tag, index) {
  const clean = String(tag || '').toLowerCase();
  let hash = 0;
  for (let i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) % 100000;
  const base = Math.max(400, 38000 - index * 2100 + (hash % 4500));
  return Math.round(base / 50) * 50;
}

function localKeywordFallback(q) {
  const base = String(q || 'produkt').trim();
  return [
    base, `${base} opinie`, `${base} cena`, `${base} promocja`, `${base} warszawa`,
    `${base} polska`, `${base} nowoÅÄ`, `${base} sklep`, `${base} recenzja`, `${base} test`,
    `${base} ranking`, `${base} poradnik`, `${base} 2027`, `najlepszy ${base}`, `gdzie kupiÄ ${base}`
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

function normalizeScrumColor(color) {
  return ['green', 'yellow', 'red'].includes(color) ? color : 'green';
}

function normalizeScrumStatus(status) {
  return ['todo', 'in_progress', 'review', 'done'].includes(status) ? status : 'todo';
}

function appendScrumHistory(task, action, details = {}) {
  if (!Array.isArray(task.history)) task.history = [];
  task.history.unshift({
    id: uuidv4(),
    at: new Date().toISOString(),
    action,
    ...details
  });
  task.history = task.history.slice(0, 50);
}

function upsertContentApprovalScrumTask(session, decisionStatus) {
  if (!session || !session.id) return null;
  if (!Array.isArray(db.scrumTasks)) db.scrumTasks = [];
  const now = new Date().toISOString();
  const mappedStatus =
    decisionStatus === 'published' || decisionStatus === 'approved_unpublished'
      ? 'done'
      : decisionStatus === 'rework'
        ? 'in_progress'
        : 'review';
  const mappedColor =
    decisionStatus === 'rework' ? 'red' : mappedStatus === 'done' ? 'green' : 'yellow';

  let task = db.scrumTasks.find(
    (t) => t.kind === 'content_approval' && t.sessionId === session.id
  );

  if (!task) {
    task = {
      id: `scrum-content-${session.id}`,
      kind: 'content_approval',
      sessionId: session.id,
      title: session.headline || 'MateriaÅ do akceptacji',
      description: session.caption || '',
      color: mappedColor,
      status: mappedStatus,
      previewUrl: session.variants?.stories?.url || session.variants?.feed?.url || session.videoUrl || session.outputUrl || '',
      sessionStatus: decisionStatus,
      createdAt: session.createdAt || now,
      updatedAt: now,
      history: []
    };
    appendScrumHistory(task, 'created_from_content', { status: mappedStatus, sessionStatus: decisionStatus });
    db.scrumTasks.unshift(task);
  } else {
    const prevStatus = task.status;
    task.title = session.headline || task.title;
    task.description = typeof session.caption === 'string' ? session.caption : task.description;
    task.previewUrl = session.variants?.stories?.url || session.variants?.feed?.url || session.videoUrl || session.outputUrl || task.previewUrl || '';
    task.sessionStatus = decisionStatus;
    task.status = mappedStatus;
    task.color = mappedColor;
    task.updatedAt = now;
    appendScrumHistory(task, 'synced_from_content', {
      fromStatus: prevStatus,
      toStatus: mappedStatus,
      sessionStatus: decisionStatus
    });
  }
  return task;
}

function normalizeInvoiceRate(rate) {
  const n = Number(rate);
  return VAT_RATES.includes(n) ? n : 23;
}

function normalizeInvoiceNip(raw) {
  return String(raw || '').replace(/[^0-9]/g, '').slice(0, 10);
}

function isValidInvoiceNip(nip) {
  if (!/^\d{10}$/.test(nip)) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(nip[i]), 0);
  return sum % 11 === Number(nip[9]);
}

function parseInvoiceAmount(val, fallback = 0) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const cleaned = String(val || '')
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function parseOcrInvoicePayload(body = {}) {
  const text = String(body.ocrText || body.rawText || '');
  const nipMatch = text.match(/(?:NIP|VAT)[^0-9]{0,10}(\d[\d\s-]{8,13}\d)/i);
  const numMatch = text.match(/(?:FV|FA|FAKTURA|NR)[^\w]{0,6}([A-Z0-9/_-]{3,24})/i);
  const grossMatch = text.match(/(?:RAZEM|BRUTTO|TOTAL|DO ZAPÅATY)[^0-9]{0,12}(\d[\d\s.,]{1,12})/i);
  const rateMatch = text.match(/\b(23|8|5|0)\s*%/);

  const nip = normalizeInvoiceNip(body.nip || nipMatch?.[1] || '');
  const vatRate = body.vatRate !== undefined ? normalizeInvoiceRate(body.vatRate) : normalizeInvoiceRate(rateMatch?.[1] || 23);
  const gross = Math.max(0, parseInvoiceAmount(body.gross ?? body.amount ?? grossMatch?.[1], 0));
  const net = Number((gross / (1 + vatRate / 100)).toFixed(2));
  const vat = Number((gross - net).toFixed(2));
  const nipValid = isValidInvoiceNip(nip);

  return {
    id: `inv_${uuidv4().slice(0, 8)}`,
    number: String(body.number || numMatch?.[1] || `FV/${Date.now().toString().slice(-4)}`).trim(),
    vendor: String(body.vendor || 'Kontrahent').trim() || 'Kontrahent',
    nip,
    nipValid,
    issueDate: String(body.issueDate || new Date().toISOString().slice(0, 10)),
    currency: 'PLN',
    vatRate,
    net,
    vat,
    gross: Number(gross.toFixed(2)),
    status: nipValid && gross > 0 ? 'verified' : 'needs_attention',
    createdAt: new Date().toISOString()
  };
}

app.get('/api/health', (_, res) => res.status(200).json({ ok: true }));
app.get('/api/state', (_, res) => res.json({ ...db, musicOptions: getMusicOptions() }));
app.get('/api/voices', (_, res) => res.json(VOICE_PRESETS));

app.get('/api/keywords/suggest', async (req, res) => {
  const q = String(req.query?.q || '').trim();
  if (!q) return res.json({ primary: [], extra: [], volumes: {} });
  let list = [];
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=pl&q=${encodeURIComponent(q)}`;
    const json = await fetchJson(url);
    if (Array.isArray(json?.[1])) list = json[1].map((s) => String(s).trim()).filter(Boolean);
  } catch {}
  const fallback = localKeywordFallback(q);
  const merged = [...new Set([...list, ...fallback])];
  const volumes = {};
  merged.slice(0, 16).forEach((tag, i) => {
    volumes[tag] = estimateSearchVolume(tag, i);
  });
  res.json({ primary: merged.slice(0, 6), extra: merged.slice(6, 16), volumes });
});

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
      } catch (e) {
        pushError('Meta API', e.message, s.metaMediaId);
      }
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
    const musicEnabled = req.body.musicEnabled !== 'false';
    const muteOriginalAudio = req.body.muteOriginalAudio === 'true';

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
      caption: req.body.caption || '',
      keywords: req.body.keywords || '',
      suggestedTags,
      price: req.body.price || '',
      fileName: videoFile.filename,
      videoUrl,
      endSlideFile: endSlideFile ? endSlideFile.filename : null,
      endSlideUrl: endSlideFile ? `/uploads/${endSlideFile.filename}` : null,
      endSlideSec: Math.max(1, Math.min(15, Number(req.body.endSlideSec) || 4)),
      endSlideText: req.body.endSlideText || '',
      textColor: req.body.textColor || '#ffffff',
      textBgColor: req.body.textBgColor || 'rgba(0,0,0,0.62)',
      endSlideLayout,
      musicOptions,
      musicEnabled,
      muteOriginalAudio,
      musicUrl: musicEnabled ? (req.body.musicUrl || musicOptions[0]?.url || pickRandomMusic()) : null,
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
      if (copyW) mergeWorkerOutput(session, await runWorker(copyW, session));
      if (vidW) mergeWorkerOutput(session, await runWorker(vidW, session));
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
  const musicEnabled = req.body.musicEnabled !== 'false';

  let slideTexts = [];
  let suggestedTags = [];
  let endSlideLayout = structuredClone(DEFAULT_END_LAYOUT);
  try { if (req.body.slideTexts) slideTexts = JSON.parse(req.body.slideTexts); } catch {}
  try { if (req.body.suggestedTags) suggestedTags = JSON.parse(req.body.suggestedTags); } catch {}
  try { if (req.body.endSlideLayout) endSlideLayout = JSON.parse(req.body.endSlideLayout); } catch {}

  const session = {
    id: uuidv4(),
    departmentId: 'content',
    mode: 'slideshow',
    title: req.body.title || 'Pokaz slajdÃ³w',
    headline: req.body.title || 'Pokaz slajdÃ³w',
    caption: req.body.caption || '',
    keywords: req.body.keywords || '',
    suggestedTags,
    slideTexts,
    price: req.body.price || '',
    endSlideText: req.body.endSlideText || '',
    textColor: req.body.textColor || '#ffffff',
    textBgColor: req.body.textBgColor || 'rgba(0,0,0,0.62)',
    endSlideLayout,
    width: Number(req.body.width) || 1080,
    height: Number(req.body.height) || 1350,
    durationSec: Number(req.body.durationSec) || 12,
    slidesCount: photos.length,
    voiceover: req.body.voiceover === 'true',
    voicePreset: req.body.voicePreset || 'pl_female',
    transition: req.body.transition || 'fade',
    photos,
    musicOptions,
    musicEnabled,
    musicUrl: musicEnabled ? (req.body.musicUrl || musicOptions[0]?.url || pickRandomMusic()) : null,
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
    if (copyW) mergeWorkerOutput(session, await runWorker(copyW, session));
    if (slideW) mergeWorkerOutput(session, await runWorker(slideW, { ...session, stage: 'preview' }));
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

app.post('/api/sessions/:id/decision', async (req, res) => {
  const session = db.sessions.find((s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Nie znaleziono' });
  if (activeSessionLocks.has(session.id)) {
    return res.status(409).json({ error: 'Sesja jest wÅaÅnie przetwarzana' });
  }

  const {
    decision = 'approve',
    headline, headlineOptions, caption, keywords, suggestedTags,
    slideTexts, transition, voicePreset, musicEnabled, musicUrl, price,
    endSlideSec, endSlideText, endSlideLayout, textColor, textBgColor, publishAt, muteOriginalAudio
  } = req.body || {};

  if (typeof headline === 'string') session.headline = headline;
  if (Array.isArray(headlineOptions)) session.headlineOptions = headlineOptions;
  if (typeof caption === 'string') session.caption = caption;
  if (typeof keywords === 'string') session.keywords = keywords;
  if (Array.isArray(suggestedTags)) session.suggestedTags = suggestedTags;
  if (Array.isArray(slideTexts)) session.slideTexts = slideTexts;
  if (typeof transition === 'string') session.transition = transition;
  if (typeof voicePreset === 'string') session.voicePreset = voicePreset;
  if (typeof musicEnabled === 'boolean') session.musicEnabled = musicEnabled;
  if (typeof muteOriginalAudio === 'boolean') session.muteOriginalAudio = muteOriginalAudio;
  if (typeof musicUrl === 'string') session.musicUrl = musicUrl || null;
  if (typeof price === 'string') session.price = price;
  if (endSlideSec !== undefined) session.endSlideSec = Math.max(1, Math.min(15, Number(endSlideSec) || 4));
  if (typeof endSlideText === 'string') session.endSlideText = endSlideText;
  if (typeof textColor === 'string') session.textColor = textColor;
  if (typeof textBgColor === 'string') session.textBgColor = textBgColor;
  if (endSlideLayout && typeof endSlideLayout === 'object') session.endSlideLayout = endSlideLayout;
  if (typeof publishAt === 'string') session.publishAt = publishAt;

  if (decision === 'rework') {
    session.status = 'rework';
    session.approvedForPublish = false;
    upsertContentApprovalScrumTask(session, 'rework');
    pushActivity('Akceptacje', `Sesja Â«${session.headline}Â» odesÅana do poprawy`);
    schedulePersist();
    broadcast();
    return res.json(session);
  }

  activeSessionLocks.add(session.id);

  if (decision === 'approve') {
    session.status = 'compiling';
    session.approvedForPublish = true;
    upsertContentApprovalScrumTask(session, 'pending_approval');
    pushActivity('Akceptacje', `Zatwierdzono Â«${session.headline}Â» (do publikacji w Marketingu)`);
    schedulePersist();
    broadcast();
    res.json(session);

    try {
      if (session.mode === 'video') {
        const vidW = db.workers.find((w) => w.id === 'w-video');
        if (vidW) mergeWorkerOutput(session, await runWorker(vidW, session));
      } else if (session.mode === 'slideshow') {
        const slideW = db.workers.find((w) => w.id === 'w-slide');
        if (slideW) mergeWorkerOutput(session, await runWorker(slideW, { ...session, stage: 'compile' }));
      }
      session.status = 'approved_unpublished';
      upsertContentApprovalScrumTask(session, 'approved_unpublished');
    } catch {
      session.status = 'rework';
      session.approvedForPublish = false;
    } finally {
      activeSessionLocks.delete(session.id);
    }
    await refreshContentAnalytics();
    broadcast();
    return;
  }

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
    upsertContentApprovalScrumTask(session, 'published');
    if (accW) {
      await runWorker(accW, {
        invoices: db.invoices,
        sessionsCount: db.sessions.length,
        publishedCount: db.sessions.filter((x) => x.status === 'published').length
      });
    }
  } catch {
    session.status = 'approved_unpublished';
  } finally {
    activeSessionLocks.delete(session.id);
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

// --- Scrum CRUD ---
app.get('/api/scrum-tasks', (_, res) => {
  res.json({ tasks: db.scrumTasks || [] });
});

app.post('/api/scrum-tasks', (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) return res.status(400).json({ error: 'Nazwa zadania jest wymagana' });
  const incomingId = String(req.body?.id || '').trim();
  if (incomingId && (db.scrumTasks || []).some((t) => t.id === incomingId)) {
    return res.status(409).json({ error: 'Zadanie o takim ID juÅ¼ istnieje' });
  }
  const now = new Date().toISOString();
  const task = {
    id: incomingId || `task_${uuidv4().slice(0, 8)}`,
    kind: req.body?.kind === 'content_approval' ? 'content_approval' : 'manual',
    sessionId: req.body?.sessionId || null,
    title,
    description: String(req.body?.description || '').trim(),
    color: normalizeScrumColor(req.body?.color),
    status: normalizeScrumStatus(req.body?.status),
    createdAt: now,
    updatedAt: now,
    history: []
  };
  appendScrumHistory(task, 'created', { status: task.status, color: task.color });
  db.scrumTasks.unshift(task);
  schedulePersist();
  broadcast();
  res.status(201).json(task);
});

app.put('/api/scrum-tasks', (req, res) => {
  const incoming = req.body?.tasks;
  if (!Array.isArray(incoming)) {
    return res.status(400).json({ error: 'Oczekiwano tablicy tasks' });
  }
  const prevById = new Map((db.scrumTasks || []).map((t) => [t.id, t]));
  const seenIds = new Set();
  const now = new Date().toISOString();

  const normalized = incoming.map((raw) => {
    const baseId = String(raw?.id || '').trim() || `task_${uuidv4().slice(0, 8)}`;
    const id = seenIds.has(baseId) ? `${baseId}_${uuidv4().slice(0, 4)}` : baseId;
    seenIds.add(id);

    const prev = prevById.get(id);
    const title = String(raw?.title ?? prev?.title ?? '').trim() || 'Zadanie';
    const description = String(raw?.description ?? prev?.description ?? '').trim();
    const color = normalizeScrumColor(raw?.color ?? prev?.color);
    const status = normalizeScrumStatus(raw?.status ?? prev?.status);
    const kind = raw?.kind || prev?.kind || 'manual';
    const sessionId = raw?.sessionId ?? prev?.sessionId ?? null;
    const previewUrl = raw?.previewUrl ?? prev?.previewUrl ?? '';
    const history = Array.isArray(prev?.history) ? [...prev.history] : [];

    const task = {
      ...(prev || {}),
      id,
      kind,
      sessionId,
      previewUrl,
      title,
      description,
      color,
      status,
      createdAt: prev?.createdAt || raw?.createdAt || now,
      updatedAt: now,
      history
    };

    if (!prev) {
      appendScrumHistory(task, 'created', { status, color });
    } else if (prev.status !== status || prev.color !== color || prev.title !== title || prev.description !== description) {
      appendScrumHistory(task, 'updated', {
        fromStatus: prev.status,
        toStatus: status,
        fromColor: prev.color,
        toColor: color
      });
    }
    return task;
  });

  db.scrumTasks = normalized;
  schedulePersist();
  broadcast();
  res.json({ tasks: db.scrumTasks });
});

app.patch('/api/scrum-tasks/:id', (req, res) => {
  const task = (db.scrumTasks || []).find((t) => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Nie znaleziono zadania' });

  const prevStatus = task.status;
  const prevColor = task.color;
  if (typeof req.body?.title === 'string') {
    const t = req.body.title.trim();
    if (!t) return res.status(400).json({ error: 'Nazwa zadania nie moÅ¼e byÄ pusta' });
    task.title = t;
  }
  if (typeof req.body?.description === 'string') task.description = req.body.description.trim();
  if (req.body?.color !== undefined) task.color = normalizeScrumColor(req.body.color);
  if (req.body?.status !== undefined) task.status = normalizeScrumStatus(req.body.status);
  task.updatedAt = new Date().toISOString();
  appendScrumHistory(task, 'patched', {
    fromStatus: prevStatus,
    toStatus: task.status,
    fromColor: prevColor,
    toColor: task.color
  });
  schedulePersist();
  broadcast();
  res.json(task);
});

app.delete('/api/scrum-tasks/:id', (req, res) => {
  const idx = (db.scrumTasks || []).findIndex((t) => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Nie znaleziono zadania' });
  const [removed] = db.scrumTasks.splice(idx, 1);
  pushActivity('Scrum', `UsuniÄto zadanie Â«${removed.title}Â»`);
  schedulePersist();
  broadcast();
  res.json({ ok: true, deletedId: removed.id });
});

// --- Accounting / Invoices / OCR / Export ---
app.get('/api/invoices', (_, res) => {
  res.json({ invoices: db.invoices || [] });
});

app.post('/api/invoices', (req, res) => {
  const invoice = parseOcrInvoicePayload(req.body || {});
  db.invoices.unshift(invoice);
  pushActivity('KsiÄgowoÅÄ', `Dodano fakturÄ ${invoice.number} (${invoice.gross.toFixed(2)} PLN)`);
  broadcast();
  res.status(201).json(invoice);
});

app.post('/api/invoices/ocr', async (req, res) => {
  const invoice = parseOcrInvoicePayload(req.body || {});
  db.invoices.unshift(invoice);

  const accWorker = db.workers.find((w) => w.id === 'w-acc');
  if (accWorker) {
    await runWorker(accWorker, { invoices: db.invoices }).catch(() => {});
  }
  pushActivity('KsiÄgowoÅÄ', `OCR faktury ${invoice.number} (${invoice.gross.toFixed(2)} PLN)`);
  broadcast();
  res.status(201).json(invoice);
});

app.delete('/api/invoices/:id', (req, res) => {
  const idx = (db.invoices || []).findIndex((x) => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Nie znaleziono faktury' });
  const [removed] = db.invoices.splice(idx, 1);
  pushActivity('KsiÄgowoÅÄ', `UsuniÄto fakturÄ ${removed.number}`);
  broadcast();
  res.json({ ok: true, deletedId: removed.id });
});

app.get('/api/invoices/export', (req, res) => {
  const format = String(req.query?.format || 'csv').toLowerCase();
  const invoices = Array.isArray(db.invoices) ? db.invoices : [];

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="invoices.json"');
    return res.send(JSON.stringify(invoices, null, 2));
  }

  const headers = [
    'id', 'number', 'vendor', 'nip', 'nipValid', 'issueDate',
    'vatRate', 'net', 'vat', 'gross', 'currency', 'status'
  ];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    headers.join(','),
    ...invoices.map((inv) => headers.map((h) => esc(inv[h])).join(','))
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="invoices.csv"');
  res.send(lines.join('\n'));
});

app.use((err, _req, res, _next) => {
  pushError('Express', err?.message || 'Nieznany bÅÄd serwera', err?.stack || '');
  broadcast();
  res.status(err?.status || 500).json({ error: err?.message || 'BÅÄd serwera' });
});

ensureDefaultMusic?.();

server.listen(PORT, () => {
  console.log(`StudioPro server listening on http://localhost:${PORT}`);
});
