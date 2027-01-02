const express = require('express');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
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

const WORKER_SCRIPT_MAP = {
  'copy.js': 'keywords',
  'publish.js': 'campaign',
  'accounting.js': 'accounting',
  'custom.js': 'generic',
  'analytics.js': 'generic'
};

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
    const ext = path.extname(file.originalname || '').toLowerCase();
    const okMime = /^(video|image)\//.test(file.mimetype || '');
    const okExt = /\.(mp4|mov|m4v|webm|jpg|jpeg|png|webp|heic|heif)$/i.test(ext);
    cb(okMime || okExt ? null : new Error('Dozwolone tylko pliki wideo lub obrazy'));
  }
});

function runUpload(mw) {
  return (req, res, next) => {
    mw(req, res, (err) => {
      if (!err) return next();
      const msg = err?.code === 'LIMIT_FILE_SIZE'
        ? 'Plik jest za duży (limit 150 MB)'
        : (err?.message || 'Błąd przesyłania plików');
      pushError('Upload', msg, err?.code || '');
      broadcast();
      return res.status(400).json({ error: msg });
    });
  };
}

const invoiceUpload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, dirs.uploadsDir),
    filename: (_, file, cb) => cb(null, `inv-${Date.now()}-${sanitizeFilename(file.originalname)}`)
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_, file, cb) => {
    const ok = /^(image\/|application\/pdf$)/.test(file.mimetype || '');
    cb(ok ? null : new Error('Dozwolone tylko pliki PDF lub obrazy'));
  }
});

const DEFAULT_END_LAYOUT = {
  title: { row: 0, col: 1 },
  price: { row: 1, col: 1 },
  cta: { row: 2, col: 1 }
};

const DEFAULT_DB = {
  departments: [
    { id: 'content', name: 'Tworzenie treści', color: '#7c3aed' },
    { id: 'marketing', name: 'Marketing', color: '#10b981' },
    { id: 'analytics', name: 'Analiza', color: '#3b82f6' },
    { id: 'accounting', name: 'Księgowość', color: '#f59e0b' }
  ],
  workers: [
    { id: 'w-copy', name: 'Tworzenie treści • Teksty', departmentId: 'content', scriptFile: 'copy.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-video', name: 'Tworzenie treści • Wideo', departmentId: 'content', scriptFile: 'video.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-slide', name: 'Tworzenie treści • Pokaz slajdów', departmentId: 'content', scriptFile: 'slideshow.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-content-ana', name: 'Tworzenie treści • Analityka', departmentId: 'content', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Podsumowanie działu', lastReport: null },
    { id: 'w-mkt', name: 'Marketing • Kampanie', departmentId: 'marketing', scriptFile: 'publish.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-ana', name: 'Analiza • Raporty', departmentId: 'analytics', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-acc', name: 'Księgowość • Ewidencja', departmentId: 'accounting', scriptFile: 'accounting.js', status: 'idle', progress: 0, lastLog: 'Gotowe', lastReport: null },
    { id: 'w-custom', name: 'Zadania własne', departmentId: 'accounting', scriptFile: 'custom.js', status: 'idle', progress: 0, lastLog: 'Zadania własne', lastReport: null }
  ],
  integrations: {
    googleAds: { connected: false, accountId: '', updatedAt: null },
    meta: { connected: false, accountId: '', updatedAt: null }
  },
  settings: {
    defaultVoice: { voiceId: 'pl_female', provider: 'edge_tts', stability: 0.65, similarityBoost: 0.8, speed: 1.0 },
    defaultVoicePreset: 'pl_female',
    voiceSampleText: 'Dzień dobry! Sprawdź naszą nową ofertę promocyjną.',
    integrations: {
      metaConnected: false,
      instagramConnected: false,
      facebookConnected: false,
      metaPageName: '',
      metaAccountId: '',
      openaiConnected: false,
      openaiModel: 'gpt-4o-mini',
      elevenlabsConnected: false,
      elevenLabsConnected: false,
      webhookUrl: ''
    },
    accounting: { companyName: '', nip: '', currency: 'PLN', vatRate: 23, autoFlagInvoices: true }
  },
  activityLogs: [],
  errorLogs: [],
  sessions: [],
  scrumTasks: [],
  invoices: [],
  scheduledPublications: [],
  departmentReports: { content: null, marketing: null, analytics: null, accounting: null }
};

const secretsFilePath = path.join(dirs.root, 'secrets.enc.json');

function getSecretsCipherKey() {
  const seed = process.env.SECRETS_KEY || `${dirs.root}:studiopro-secrets-v1`;
  return crypto.createHash('sha256').update(seed).digest();
}

function loadSecrets() {
  const empty = {
    googleAds: '',
    meta: '',
    instagramToken: '',
    facebookToken: '',
    openaiApiKey: '',
    elevenLabsApiKey: ''
  };
  try {
    if (!fs.existsSync(secretsFilePath)) return empty;
    const raw = JSON.parse(fs.readFileSync(secretsFilePath, 'utf8'));
    if (!raw?.iv || !raw?.tag || !raw?.data) return empty;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getSecretsCipherKey(),
      Buffer.from(raw.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(raw.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(raw.data, 'base64')),
      decipher.final()
    ]);
    return { ...empty, ...JSON.parse(dec.toString('utf8')) };
  } catch {
    return empty;
  }
}

function saveSecrets(secretsObj) {
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', getSecretsCipherKey(), iv);
    const plaintext = Buffer.from(JSON.stringify(secretsObj), 'utf8');
    const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    const tmp = `${secretsFilePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: enc.toString('base64')
    }), 'utf8');
    fs.renameSync(tmp, secretsFilePath);
  } catch (e) {
    console.error('Secrets write error:', e.message);
  }
}

const integrationSecrets = loadSecrets();
if (!integrationSecrets.meta && process.env.META_ACCESS_TOKEN) {
  integrationSecrets.meta = String(process.env.META_ACCESS_TOKEN).trim();
}
if (!integrationSecrets.openaiApiKey && process.env.OPENAI_API_KEY) {
  integrationSecrets.openaiApiKey = String(process.env.OPENAI_API_KEY).trim();
}
if (!integrationSecrets.elevenLabsApiKey && process.env.ELEVENLABS_API_KEY) {
  integrationSecrets.elevenLabsApiKey = String(process.env.ELEVENLABS_API_KEY).trim();
}

function syncRuntimeEnvSecrets() {
  if (integrationSecrets.openaiApiKey) process.env.OPENAI_API_KEY = integrationSecrets.openaiApiKey;
  if (integrationSecrets.elevenLabsApiKey) process.env.ELEVENLABS_API_KEY = integrationSecrets.elevenLabsApiKey;
  const metaToken = integrationSecrets.meta || integrationSecrets.facebookToken || integrationSecrets.instagramToken;
  if (metaToken) process.env.META_ACCESS_TOKEN = metaToken;
}

syncRuntimeEnvSecrets();

const activeSessionLocks = new Set();

function loadDb() {
  if (process.env.RESET_DB === '1' || !fs.existsSync(dirs.dbFile)) {
    fs.writeFileSync(dirs.dbFile, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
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
    parsed.integrations = {
      ...structuredClone(DEFAULT_DB.integrations),
      ...(parsed.integrations && typeof parsed.integrations === 'object' ? parsed.integrations : {})
    };
    for (const key of ['googleAds', 'meta']) {
      const hasSecret = Boolean(integrationSecrets[key]);
      parsed.integrations[key] = {
        ...(parsed.integrations[key] || {}),
        connected: hasSecret && Boolean(parsed.integrations[key]?.connected || hasSecret)
      };
    }

    const hasIg = Boolean(integrationSecrets.instagramToken || integrationSecrets.meta);
    const hasFb = Boolean(integrationSecrets.facebookToken || integrationSecrets.meta);
    const hasOpenAi = Boolean(integrationSecrets.openaiApiKey);
    const hasEleven = Boolean(integrationSecrets.elevenLabsApiKey);

    parsed.settings = {
      ...structuredClone(DEFAULT_DB.settings),
      ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
      integrations: {
        ...structuredClone(DEFAULT_DB.settings.integrations),
        ...(parsed.settings?.integrations && typeof parsed.settings.integrations === 'object' ? parsed.settings.integrations : {}),
        instagramConnected: hasIg,
        facebookConnected: hasFb,
        metaConnected: hasIg && hasFb,
        openaiConnected: hasOpenAi,
        elevenlabsConnected: hasEleven,
        elevenLabsConnected: hasEleven
      }
    };
    parsed.activityLogs = Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [];
    parsed.errorLogs = Array.isArray(parsed.errorLogs) ? parsed.errorLogs : [];
    parsed.sessions = Array.isArray(parsed.sessions) ? parsed.sessions : [];
    parsed.scrumTasks = Array.isArray(parsed.scrumTasks) ? parsed.scrumTasks : [];
    parsed.invoices = Array.isArray(parsed.invoices) ? parsed.invoices : [];
    parsed.scheduledPublications = Array.isArray(parsed.scheduledPublications) ? parsed.scheduledPublications : [];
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
const wss = new WebSocket.Server({ server, path: '/ws' });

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
    message: String(message || 'Nieznany błąd'),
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
    `${base} polska`, `${base} nowość`, `${base} sklep`, `${base} recenzja`, `${base} test`,
    `${base} ranking`, `${base} poradnik`, `${base} 2027`, `najlepszy ${base}`, `gdzie kupić ${base}`
  ];
}

function resolveWorkerScript(worker) {
  const scriptFile = String(worker?.scriptFile || '');
  const directPath = scriptFile ? path.join(dirs.scriptsDir, scriptFile) : null;
  if (directPath && fs.existsSync(directPath)) {
    return { scriptPath: directPath, workerKey: WORKER_SCRIPT_MAP[scriptFile] || null };
  }
  const bundlePath = path.join(dirs.scriptsDir, 'workers.bundle.js');
  if (fs.existsSync(bundlePath)) {
    return { scriptPath: bundlePath, workerKey: WORKER_SCRIPT_MAP[scriptFile] || 'generic' };
  }
  return { scriptPath: null, workerKey: null };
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

  const { scriptPath, workerKey } = resolveWorkerScript(worker);

  const ctx = {
    task: {
      id: payload.id || uuidv4(),
      title: taskTitle,
      worker: workerKey || payload.worker,
      type: workerKey || payload.type,
      payload
    },
    tools,
    log: (m) => { worker.lastLog = String(m); pushActivity(deptName, `${deptName}: ${m}`); broadcast(); },
    progress: (p) => { worker.progress = Math.max(0, Math.min(100, p)); broadcast(); }
  };

  try {
    if (!scriptPath) {
      worker.status = 'idle';
      worker.progress = 100;
      worker.lastLog = 'Pominięto (brak skryptu workera)';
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

function markSessionReadyForMarketing(sessionId) {
  if (!sessionId) return;
  const s = (db.sessions || []).find((x) => x.id === sessionId);
  if (!s) return;
  s.readyForMarketing = true;
  if (!s.marketingStatus || s.marketingStatus === 'pending') {
    s.marketingStatus = 'ready';
  }
  if (s.status === 'pending_approval' || s.status === 'rework') {
    s.status = 'approved_unpublished';
  }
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
      title: session.headline || 'Materiał do akceptacji',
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
  if (mappedStatus === 'done') {
    markSessionReadyForMarketing(session.id);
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

function extractNipsFromText(text) {
  const matches = [];
  const regex = /(?:NIP|VAT)?[^0-9]{0,12}(\d[\d\s-]{8,13}\d)/gi;
  let m;
  while ((m = regex.exec(String(text || ''))) !== null) {
    const clean = normalizeInvoiceNip(m[1]);
    if (clean.length === 10 && !matches.includes(clean)) matches.push(clean);
  }
  return matches;
}

function parseOcrInvoicePayload(body = {}, file = null) {
  const text = String(body.ocrText || body.rawText || '');
  const docType = ['receipt', 'scik', 'paragon'].includes(String(body.docType || '').toLowerCase())
    ? 'receipt'
    : 'invoice';

  const nipsInText = extractNipsFromText(text);
  const sellerNip = normalizeInvoiceNip(body.sellerNip || body.nip || nipsInText[0] || '');
  const buyerNip = normalizeInvoiceNip(body.buyerNip || nipsInText[1] || '');
  const sellerNipValid = isValidInvoiceNip(sellerNip);
  const buyerNipValid = buyerNip ? isValidInvoiceNip(buyerNip) : false;

  const numMatch = text.match(/(?:FV|FA|FAKTURA|PARAGON|NR)[^\w]{0,6}([A-Z0-9/_-]{3,24})/i);
  const grossMatch = text.match(/(?:RAZEM|BRUTTO|TOTAL|DO ZAPŁATY|SUMA)[^0-9]{0,12}(\d[\d\s.,]{1,12})/i);
  const rateMatch = text.match(/\b(23|8|5|0)\s*%/);
  const qtyMatch = text.match(/(?:ILOŚĆ|ILOSC|QTY|SZT)[^0-9]{0,8}(\d+(?:[.,]\d+)?)/i);

  const vatRate = body.vatRate !== undefined ? normalizeInvoiceRate(body.vatRate) : normalizeInvoiceRate(rateMatch?.[1] || 23);
  const gross = Math.max(0, parseInvoiceAmount(body.gross ?? body.amount ?? grossMatch?.[1], 0));
  const net = body.net !== undefined ? Math.max(0, parseInvoiceAmount(body.net, 0)) : Number((gross / (1 + vatRate / 100)).toFixed(2));
  const vat = body.vat !== undefined ? Math.max(0, parseInvoiceAmount(body.vat, 0)) : Number((gross - net).toFixed(2));

  let items = [];
  if (Array.isArray(body.items)) {
    items = body.items;
  } else if (typeof body.items === 'string' && body.items.trim()) {
    try { items = JSON.parse(body.items); } catch { items = []; }
  }

  const quantity = Math.max(
    1,
    parseInvoiceAmount(
      body.quantity ??
        qtyMatch?.[1] ??
        (items.length ? items.reduce((s, it) => s + (Number(it?.qty) || 1), 0) : 1),
      1
    )
  );

  const sellerName = String(body.sellerName || body.vendor || 'Sprzedawca').trim() || 'Sprzedawca';
  const buyerName = String(body.buyerName || body.buyer || '').trim();
  const hasFile = Boolean(file);
  const verified = (sellerNipValid || docType === 'receipt') && gross > 0;

  return {
    id: `inv_${uuidv4().slice(0, 8)}`,
    docType,
    number: String(body.number || numMatch?.[1] || `${docType === 'receipt' ? 'PAR' : 'FV'}/${Date.now().toString().slice(-4)}`).trim(),
    vendor: sellerName,
    sellerName,
    buyerName,
    nip: sellerNip,
    nipValid: sellerNipValid,
    sellerNip,
    sellerNipValid,
    buyerNip,
    buyerNipValid,
    quantity,
    items,
    issueDate: String(body.issueDate || new Date().toISOString().slice(0, 10)),
    currency: String(body.currency || 'PLN').toUpperCase(),
    vatRate,
    net: Number(net.toFixed(2)),
    vat: Number(vat.toFixed(2)),
    gross: Number(gross.toFixed(2)),
    fileUrl: hasFile ? `/uploads/${file.filename}` : (body.fileUrl || null),
    fileName: hasFile ? file.originalname : (body.fileName || null),
    mimeType: hasFile ? file.mimetype : (body.mimeType || null),
    status: verified ? 'verified' : 'needs_attention',
    createdAt: new Date().toISOString()
  };
}

function applySettingsPatch(patch = {}) {
  const integPatch = patch.integrations && typeof patch.integrations === 'object' ? patch.integrations : patch;
  let secretsChanged = false;

  if (typeof integPatch.instagramToken === 'string') {
    integrationSecrets.instagramToken = integPatch.instagramToken.trim();
    secretsChanged = true;
  }
  if (typeof integPatch.facebookToken === 'string') {
    integrationSecrets.facebookToken = integPatch.facebookToken.trim();
    secretsChanged = true;
  }
  if (typeof integPatch.openaiApiKey === 'string') {
    integrationSecrets.openaiApiKey = integPatch.openaiApiKey.trim();
    secretsChanged = true;
  }
  if (typeof integPatch.elevenLabsApiKey === 'string') {
    integrationSecrets.elevenLabsApiKey = integPatch.elevenLabsApiKey.trim();
    secretsChanged = true;
  }
  if (integPatch.instagramToken || integPatch.facebookToken) {
    integrationSecrets.meta = integPatch.facebookToken?.trim() || integPatch.instagramToken?.trim() || integrationSecrets.meta;
    secretsChanged = true;
  }

  if (secretsChanged) {
    saveSecrets(integrationSecrets);
    syncRuntimeEnvSecrets();
  }

  const igConnected = Boolean(integrationSecrets.instagramToken || integrationSecrets.meta);
  const fbConnected = Boolean(integrationSecrets.facebookToken || integrationSecrets.meta);
  const metaConnected = Boolean(igConnected || fbConnected);
  const openaiConnected = Boolean(integrationSecrets.openaiApiKey);
  const elevenConnected = Boolean(integrationSecrets.elevenLabsApiKey);

  const nextDefaultVoicePreset =
    typeof patch.defaultVoicePreset === 'string' && patch.defaultVoicePreset.trim()
      ? patch.defaultVoicePreset.trim()
      : patch.defaultVoice?.voiceId || db.settings?.defaultVoicePreset || 'pl_female';

  db.settings = {
    ...(db.settings || {}),
    ...(patch.defaultVoice ? { defaultVoice: { ...(db.settings?.defaultVoice || {}), ...patch.defaultVoice, voiceId: nextDefaultVoicePreset } } : {}),
    defaultVoicePreset: nextDefaultVoicePreset,
    ...(typeof patch.voiceSampleText === 'string' ? { voiceSampleText: patch.voiceSampleText } : {}),
    ...(patch.accounting ? { accounting: { ...(db.settings?.accounting || {}), ...patch.accounting } } : {}),
    integrations: {
      ...(db.settings?.integrations || {}),
      ...(patch.integrations && typeof patch.integrations === 'object' ? patch.integrations : {}),
      metaConnected,
      instagramConnected: igConnected,
      facebookConnected: fbConnected,
      openaiConnected,
      elevenlabsConnected: elevenConnected,
      elevenLabsConnected: elevenConnected
    }
  };

  db.integrations.meta = {
    ...(db.integrations.meta || {}),
    connected: metaConnected,
    accountId: integPatch.metaAccountId || db.integrations.meta?.accountId || '',
    updatedAt: new Date().toISOString()
  };
}

async function executeSessionDecision(session, body = {}) {
  if (activeSessionLocks.has(session.id)) {
    return { status: 409, data: { error: 'Sesja jest właśnie przetwarzana' } };
  }

  const {
    decision = 'approve',
    headline, headlineOptions, caption, keywords, suggestedTags,
    slideTexts, transition, voicePreset, musicEnabled, musicUrl, price,
    endSlideSec, endSlideText, endSlideLayout, textColor, textBgColor, publishAt, muteOriginalAudio
  } = body || {};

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
    pushActivity('Akceptacje', `Sesja «${session.headline}» odesłana do poprawy`);
    schedulePersist();
    broadcast();
    return { status: 200, data: session };
  }

  activeSessionLocks.add(session.id);

  if (decision === 'approve') {
    session.status = 'compiling';
    session.approvedForPublish = true;
    upsertContentApprovalScrumTask(session, 'pending_approval');
    pushActivity('Akceptacje', `Zatwierdzono «${session.headline}» (do publikacji w Marketingu)`);
    schedulePersist();
    broadcast();

    setImmediate(async () => {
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
      } catch (e) {
        session.lastError = e?.message || 'Błąd kompilacji';
        session.status = 'rework';
        session.approvedForPublish = false;
      } finally {
        activeSessionLocks.delete(session.id);
      }
      await refreshContentAnalytics();
      broadcast();
    });

    return { status: 200, data: session };
  }

  session.status = 'compiling';
  pushActivity('Marketing', `Publikacja «${session.headline}»`);
  broadcast();

  setImmediate(async () => {
    try {
      const mktW = db.workers.find((w) => w.id === 'w-mkt');
      const accW = db.workers.find((w) => w.id === 'w-acc');
      if (mktW) await runWorker(mktW, session);
      session.status = 'published';
      session.publishedAt = new Date().toISOString();
      session.approvedForPublish = true;
      session.readyForMarketing = true;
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

  return { status: 200, data: session };
}

app.get('/api/health', (_, res) => res.status(200).json({ ok: true }));
app.get('/api/state', (_, res) => res.json({ ...db, musicOptions: getMusicOptions() }));
app.get('/api/voices', (_, res) => res.json(VOICE_PRESETS));

app.get('/api/voices/preview', async (req, res) => {
  try {
    const preset = String(req.query?.preset || db.settings?.defaultVoicePreset || 'pl_female')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64) || 'pl_female';
    const text = String(req.query?.text || 'Cześć! To próbka głosu lektora w StudioPro.')
      .trim()
      .slice(0, 300);

    if (!text) return res.status(400).json({ error: 'Brak tekstu próbki' });

    const hash = crypto.createHash('sha1').update(`${preset}:${text}`).digest('hex').slice(0, 16);
    const file = `preview-${preset}-${hash}.wav`;
    const full = path.join(dirs.outputsDir, file);

    if (!fs.existsSync(full) || fs.statSync(full).size <= 200) {
      await synthesizeSpeech(text, full, preset);
    }

    if (!fs.existsSync(full) || fs.statSync(full).size <= 200) {
      return res.status(502).json({ error: 'Nie udało się wygenerować próbki audio' });
    }

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(full).pipe(res);
  } catch (e) {
    pushError('TTS preview', e.message, e.stack || '');
    broadcast();
    res.status(500).json({ error: e.message });
  }
});

app.patch('/api/settings', (req, res) => {
  applySettingsPatch(req.body || {});
  pushActivity('Ustawienia', 'Zaktualizowano konfigurację systemu');
  schedulePersist();
  broadcast();
  res.json({ ok: true, settings: db.settings, integrations: db.integrations });
});

app.post('/api/settings', (req, res) => {
  applySettingsPatch(req.body || {});
  pushActivity('Ustawienia', 'Zaktualizowano konfigurację systemu');
  schedulePersist();
  broadcast();
  res.json({ ok: true, settings: db.settings, integrations: db.integrations });
});

app.post('/api/settings/integrations', (req, res) => {
  applySettingsPatch({ integrations: req.body || {} });
  pushActivity('Ustawienia', 'Zapisano klucze integracji');
  schedulePersist();
  broadcast();
  res.json({ ok: true, settings: db.settings, integrations: db.integrations });
});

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
  const token = integrationSecrets.meta || integrationSecrets.facebookToken || process.env.META_ACCESS_TOKEN || '';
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
  pushActivity('Analiza', `Odświeżono metryki Meta (${updated} z API, ${published.length} opublikowanych)`);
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
  if (provider === 'meta') {
    integrationSecrets.instagramToken = integrationSecrets.instagramToken || apiKey;
    integrationSecrets.facebookToken = integrationSecrets.facebookToken || apiKey;
  }
  saveSecrets(integrationSecrets);
  syncRuntimeEnvSecrets();

  db.integrations[provider] = { connected: true, accountId, updatedAt: new Date().toISOString() };
  if (provider === 'meta') {
    db.settings.integrations = {
      ...(db.settings.integrations || {}),
      metaConnected: true,
      instagramConnected: true,
      facebookConnected: true,
      metaAccountId: accountId
    };
  }
  pushActivity('Marketing', `Połączono ${provider === 'googleAds' ? 'Google Ads' : 'Meta'} (${accountId})`);
  broadcast();
  res.json(db.integrations[provider]);
});

app.post('/api/integrations/:provider/disconnect', (req, res) => {
  const { provider } = req.params;
  if (!['googleAds', 'meta'].includes(provider)) return res.status(400).json({ error: 'Nieznany dostawca' });
  integrationSecrets[provider] = '';
  if (provider === 'meta') {
    integrationSecrets.instagramToken = '';
    integrationSecrets.facebookToken = '';
  }
  saveSecrets(integrationSecrets);
  syncRuntimeEnvSecrets();

  db.integrations[provider] = { connected: false, accountId: '', updatedAt: new Date().toISOString() };
  if (provider === 'meta') {
    db.settings.integrations = {
      ...(db.settings.integrations || {}),
      metaConnected: false,
      instagramConnected: false,
      facebookConnected: false
    };
  }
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
  runUpload(upload.fields([{ name: 'video', maxCount: 1 }, { name: 'endSlide', maxCount: 1 }])),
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
      voicePreset: req.body.voicePreset || db.settings?.defaultVoicePreset || 'pl_female',
      metrics: { views: 0, likes: 0 },
      status: 'processing',
      readyForMarketing: false,
      marketingStatus: 'pending',
      createdAt: new Date().toISOString()
    };

    db.sessions.unshift(session);
    pushActivity('Tworzenie treści', `Uruchomiono wideo «${session.headline}»`);
    broadcast();
    res.json(session);

    try {
      const copyW = db.workers.find((w) => w.id === 'w-copy');
      const vidW = db.workers.find((w) => w.id === 'w-video');
      if (copyW) mergeWorkerOutput(session, await runWorker(copyW, session));
      if (vidW) mergeWorkerOutput(session, await runWorker(vidW, session));
      session.status = 'pending_approval';
    } catch (e) {
      session.lastError = e?.message || 'Błąd wideo';
      session.status = 'rework';
    }
    await refreshContentAnalytics();
    broadcast();
  }
);

app.post('/api/sessions/slideshow', runUpload(upload.array('photos', 12)), async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Dodaj zdjęcia' });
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
    title: req.body.title || 'Pokaz slajdów',
    headline: req.body.title || 'Pokaz slajdów',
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
    voicePreset: req.body.voicePreset || db.settings?.defaultVoicePreset || 'pl_female',
    transition: req.body.transition || 'fade',
    photos,
    musicOptions,
    musicEnabled,
    musicUrl: musicEnabled ? (req.body.musicUrl || musicOptions[0]?.url || pickRandomMusic()) : null,
    metrics: { views: 0, likes: 0 },
    status: 'processing',
    readyForMarketing: false,
    marketingStatus: 'pending',
    createdAt: new Date().toISOString()
  };

  db.sessions.unshift(session);
  pushActivity('Tworzenie treści', `Uruchomiono pokaz slajdów «${session.headline}»`);
  broadcast();
  res.json(session);

  try {
    const copyW = db.workers.find((w) => w.id === 'w-copy');
    const slideW = db.workers.find((w) => w.id === 'w-slide');
    if (copyW) mergeWorkerOutput(session, await runWorker(copyW, session));
    if (slideW) mergeWorkerOutput(session, await runWorker(slideW, { ...session, stage: 'preview' }));
    session.status = 'pending_approval';
  } catch (e) {
    session.lastError = e?.message || 'Błąd pokazu slajdów';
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

app.post('/api/sessions/:id/marketing-ready', (req, res) => {
  const s = db.sessions.find((x) => x.id === req.params.id);
  if (!s) return res.status(404).json({ error: 'Nie znaleziono sesji' });
  markSessionReadyForMarketing(s.id);
  pushActivity('Marketing', `Materiał «${s.headline || s.title}» przekazany do Marketingu`);
  schedulePersist();
  broadcast();
  res.json(s);
});

app.post('/api/sessions/:id/decision', async (req, res) => {
  const session = db.sessions.find((s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Nie znaleziono' });
  const result = await executeSessionDecision(session, req.body || {});
  res.status(result.status).json(result.data);
});

app.post('/api/sessions/:id/publish', async (req, res) => {
  const session = db.sessions.find((s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Nie znaleziono' });
  const result = await executeSessionDecision(session, { ...(req.body || {}), decision: 'publish' });
  res.status(result.status).json(result.data);
});

app.post('/api/marketing/schedule', (req, res) => {
  const sessionId = String(req.body?.sessionId || '').trim();
  const publishAt = String(req.body?.publishAt || '').trim();
  const rawChannels = Array.isArray(req.body?.channels)
    ? req.body.channels
    : req.body?.channel === 'both'
      ? ['instagram', 'facebook']
      : [req.body?.channel].filter(Boolean);

  const channels = [...new Set(rawChannels.map((c) => String(c).toLowerCase()))].filter((c) =>
    ['instagram', 'facebook'].includes(c)
  );

  if (!sessionId) return res.status(400).json({ error: 'Wybierz materiał wideo/sesję' });
  if (!channels.length) return res.status(400).json({ error: 'Wybierz kanał: Instagram, Facebook lub oba' });
  if (!publishAt) return res.status(400).json({ error: 'Podaj datę i godzinę publikacji' });

  const session = (db.sessions || []).find((s) => s.id === sessionId);
  if (!session) return res.status(404).json({ error: 'Nie znaleziono sesji' });

  const metaInteg = db.integrations?.meta || {};
  const settingsInteg = db.settings?.integrations || {};
  const hasMetaSecret = Boolean(
    integrationSecrets.meta ||
    integrationSecrets.instagramToken ||
    integrationSecrets.facebookToken ||
    process.env.META_ACCESS_TOKEN
  );

  const igOk = Boolean((settingsInteg.instagramConnected ?? metaInteg.connected) && hasMetaSecret);
  const fbOk = Boolean((settingsInteg.facebookConnected ?? metaInteg.connected) && hasMetaSecret);

  const missing = [];
  if (channels.includes('instagram') && !igOk) missing.push('Instagram API');
  if (channels.includes('facebook') && !fbOk) missing.push('Facebook API');

  if (missing.length) {
    const msg = `Brak połączenia API: ${missing.join(', ')}`;
    pushError('Marketing', msg, JSON.stringify({ sessionId, channels, publishAt }));
    broadcast();
    return res.status(400).json({ error: msg, missing });
  }

  const job = {
    id: `sched_${uuidv4().slice(0, 8)}`,
    sessionId,
    title: session.headline || session.title || 'Materiał',
    channels,
    publishAt,
    status: 'scheduled',
    createdAt: new Date().toISOString()
  };

  db.scheduledPublications.unshift(job);
  session.readyForMarketing = true;
  session.marketingStatus = 'scheduled';
  session.publishAt = publishAt;

  pushActivity('Marketing', `Zaplanowano «${job.title}» (${channels.join(' + ')}) na ${publishAt}`);
  schedulePersist();
  broadcast();
  res.status(201).json(job);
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
    return res.status(409).json({ error: 'Zadanie o takim ID już istnieje' });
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
  if (task.status === 'done' && task.sessionId) markSessionReadyForMarketing(task.sessionId);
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
    if (task.status === 'done' && task.sessionId) {
      markSessionReadyForMarketing(task.sessionId);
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
    if (!t) return res.status(400).json({ error: 'Nazwa zadania nie może być pusta' });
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
  if (task.status === 'done' && task.sessionId) {
    markSessionReadyForMarketing(task.sessionId);
  }
  schedulePersist();
  broadcast();
  res.json(task);
});

app.delete('/api/scrum-tasks/:id', (req, res) => {
  const idx = (db.scrumTasks || []).findIndex((t) => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Nie znaleziono zadania' });
  const [removed] = db.scrumTasks.splice(idx, 1);
  pushActivity('Scrum', `Usunięto zadanie «${removed.title}»`);
  schedulePersist();
  broadcast();
  res.json({ ok: true, deletedId: removed.id });
});

// --- Accounting / Invoices / OCR / Export ---
app.get('/api/invoices', (_, res) => {
  res.json({ invoices: db.invoices || [] });
});

app.post('/api/invoices', invoiceUpload.single('file'), (req, res) => {
  const invoice = parseOcrInvoicePayload(req.body || {}, req.file || null);
  db.invoices.unshift(invoice);
  pushActivity('Księgowość', `Dodano dokument ${invoice.number} (${invoice.gross.toFixed(2)} ${invoice.currency})`);
  broadcast();
  res.status(201).json(invoice);
});

async function handleInvoiceOcr(req, res) {
  const body = req.body || {};
  const file = req.file || null;

  const accWorker = db.workers.find((w) => w.id === 'w-acc');
  let workerOutput = null;
  if (accWorker) {
    workerOutput = await runWorker(accWorker, {
      file: file ? {
        path: file.path,
        filename: file.filename,
        originalname: file.originalname,
        mimetype: file.mimetype,
        url: `/uploads/${file.filename}`
      } : null,
      ocrText: body.ocrText || body.rawText || '',
      docType: body.docType || 'invoice',
      invoices: db.invoices
    }).catch(() => null);
  }

  const mergedPayload = {
    ...body,
    ...(workerOutput?.invoice && typeof workerOutput.invoice === 'object' ? workerOutput.invoice : {}),
    ocrText: workerOutput?.ocrText || body.ocrText || body.rawText || ''
  };

  const invoice = parseOcrInvoicePayload(mergedPayload, file);
  db.invoices.unshift(invoice);
  pushActivity('Księgowość', `OCR dokumentu ${invoice.number} (${invoice.gross.toFixed(2)} ${invoice.currency})`);
  broadcast();
  res.status(201).json(invoice);
}

app.post('/api/invoices/ocr', invoiceUpload.single('file'), handleInvoiceOcr);
app.post('/api/invoices/upload', invoiceUpload.single('invoice'), handleInvoiceOcr);

app.delete('/api/invoices/:id', (req, res) => {
  const idx = (db.invoices || []).findIndex((x) => x.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Nie znaleziono faktury' });
  const [removed] = db.invoices.splice(idx, 1);
  pushActivity('Księgowość', `Usunięto fakturę ${removed.number}`);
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
    'id', 'docType', 'number', 'sellerName', 'buyerName',
    'sellerNip', 'sellerNipValid', 'buyerNip', 'buyerNipValid',
    'quantity', 'issueDate', 'vatRate', 'net', 'vat', 'gross', 'currency', 'status'
  ];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    headers.join(','),
    ...invoices.map((inv) => headers.map((h) => esc(inv[h])).join(','))
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="invoices.csv"');
  res.send('\uFEFF' + lines.join('\n'));
});

app.use((err, _req, res, _next) => {
  pushError('Express', err?.message || 'Nieznany błąd serwera', err?.stack || '');
  broadcast();
  res.status(err?.status || 500).json({ error: err?.message || 'Błąd serwera' });
});

ensureDefaultMusic?.();

server.listen(PORT, () => {
  console.log(`StudioPro server listening on http://localhost:${PORT}`);
});
