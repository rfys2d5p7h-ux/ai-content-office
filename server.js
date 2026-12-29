const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(express.json({ limit: '5mb' }));

const ROOT = __dirname;
const UPLOADS_DIR = path.join(ROOT, 'uploads');
const OUTPUTS_DIR = path.join(ROOT, 'outputs');
const DATA_DIR = path.join(ROOT, 'data');
const MUSIC_DIR = path.join(ROOT, 'assets', 'music');
const SCRIPTS_DIR = path.join(ROOT, 'workers-scripts');
const DB_FILE = path.join(DATA_DIR, 'db.json');

[UPLOADS_DIR, OUTPUTS_DIR, DATA_DIR, MUSIC_DIR, SCRIPTS_DIR].forEach((d) =>
  fs.mkdirSync(d, { recursive: true })
);

app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/outputs', express.static(OUTPUTS_DIR));
app.use('/assets', express.static(path.join(ROOT, 'assets')));
app.use(express.static(path.join(ROOT, 'public')));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, UPLOADS_DIR),
    filename: (_, file, cb) =>
      cb(null, `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`)
  })
});

const VOICE_PRESETS = {
  ru_female: { label: 'Русский (мягкий)', voice: 'ru+f3', speed: '165' },
  ru_male: { label: 'Русский (низкий)', voice: 'ru+m3', speed: '155' },
  ru_fast: { label: 'Русский (динамичный)', voice: 'ru+f2', speed: '190' },
  en_clear: { label: 'English (neutral)', voice: 'en-us', speed: '170' }
};

function pickRandomMusic() {
  const files = fs
    .readdirSync(MUSIC_DIR)
    .filter((f) => /\.(mp3|wav|m4a|ogg)$/i.test(f));
  if (!files.length) return null;
  return `/assets/music/${files[Math.floor(Math.random() * files.length)]}`;
}

function execCmd(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(stdout);
    });
  });
}

async function synthesizeSpeech(text, outWavPath, voiceKey = 'ru_female') {
  const clean = String(text || '').slice(0, 500);
  const piperModel = process.env.PIPER_MODEL;
  if (voiceKey === 'piper' && piperModel && fs.existsSync(piperModel)) {
    return new Promise((resolve, reject) => {
      const proc = execFile(
        'piper',
        ['--model', piperModel, '--output_file', outWavPath],
        (err, _, stderr) => {
          if (err) reject(new Error(stderr || err.message));
          else resolve();
        }
      );
      proc.stdin.write(clean);
      proc.stdin.end();
    });
  }
  const preset = VOICE_PRESETS[voiceKey] || VOICE_PRESETS.ru_female;
  await execCmd('espeak-ng', ['-v', preset.voice, '-s', preset.speed, '-w', outWavPath, clean]);
}

async function ensureDefaultMusic() {
  const existing = fs
    .readdirSync(MUSIC_DIR)
    .filter((f) => /\.(mp3|wav|m4a|ogg)$/i.test(f));
  if (existing.length) return;
  const presets = [
    { name: 'track-1.wav', freq: 220 },
    { name: 'track-2.wav', freq: 293.66 },
    { name: 'track-3.wav', freq: 329.63 }
  ];
  for (const p of presets) {
    const out = path.join(MUSIC_DIR, p.name);
    await execCmd('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', `sine=frequency=${p.freq}:duration=8`,
      '-af', 'volume=0.08,afade=t=in:st=0:d=1,afade=t=out:st=6.5:d=1.5',
      out
    ]).catch(() => {});
  }
}

const DEFAULT_DB = {
  departments: [
    { id: 'content', name: 'Создание контента', color: '#3b82f6' },
    { id: 'marketing', name: 'Маркетинг', color: '#f59e0b' },
    { id: 'analytics', name: 'Аналитика', color: '#8b5cf6' },
    { id: 'accounting', name: 'Учёт', color: '#10b981' }
  ],
  workers: [
    { id: 'w-copy', name: 'Мария (Тексты)', departmentId: 'content', scriptFile: 'copy.js', status: 'idle', progress: 0, lastLog: 'Готова', lastReport: null },
    { id: 'w-video', name: 'Алекс (Видео)', departmentId: 'content', scriptFile: 'video.js', status: 'idle', progress: 0, lastLog: 'Готов', lastReport: null },
    { id: 'w-slide', name: 'Никита (Слайдшоу/GIF)', departmentId: 'content', scriptFile: 'slideshow.js', status: 'idle', progress: 0, lastLog: 'Готов', lastReport: null },
    { id: 'w-content-ana', name: 'Аналитик отдела', departmentId: 'content', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Сводка по отделу', lastReport: null },
    { id: 'w-mkt', name: 'Макс (Кампании)', departmentId: 'marketing', scriptFile: 'publish.js', status: 'idle', progress: 0, lastLog: 'Готов', lastReport: null },
    { id: 'w-ana', name: 'Ольга (Сквозная)', departmentId: 'analytics', scriptFile: 'analytics.js', status: 'idle', progress: 0, lastLog: 'Готова', lastReport: null },
    { id: 'w-acc', name: 'Елена (Учёт)', departmentId: 'accounting', scriptFile: 'accounting.js', status: 'idle', progress: 0, lastLog: 'Готова', lastReport: null },
    { id: 'w-custom', name: 'Универсальный', departmentId: 'accounting', scriptFile: 'custom.js', status: 'idle', progress: 0, lastLog: 'Любые задачи', lastReport: null }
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
  if (process.env.RESET_DB === '1' || !fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2));
    return structuredClone(DEFAULT_DB);
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    parsed.workers?.forEach((w) => { if (w.status === 'working') w.status = 'idle'; });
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
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  const msg = JSON.stringify({ type: 'state', data: db });
  wss.clients.forEach((c) => { if (c.readyState === WebSocket.OPEN) c.send(msg); });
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
    message: String(message || 'Неизвестная ошибка'),
    details: String(details || '').slice(0, 2000)
  });
  db.errorLogs = db.errorLogs.slice(0, 80);
}

const tools = {
  fs,
  path,
  root: ROOT,
  uploadsDir: UPLOADS_DIR,
  outputsDir: OUTPUTS_DIR,
  execFFmpeg: (args) => execCmd('ffmpeg', args),
  synthesizeSpeech
};

async function runWorker(worker, payload = {}) {
  const dept = db.departments.find((d) => d.id === worker.departmentId);
  const deptName = dept?.name || 'Отдел';
  const taskTitle = payload.headline || payload.title || 'Задача';

  worker.status = 'working';
  worker.progress = 15;
  worker.lastLog = taskTitle;
  pushActivity(deptName, `${deptName} обрабатывает «${taskTitle}» (${worker.name})`);
  broadcast();

  const ctx = {
    task: { id: payload.id || uuidv4(), title: taskTitle, payload },
    tools,
    log: (m) => {
      worker.lastLog = String(m);
      pushActivity(deptName, `${worker.name}: ${m}`);
      broadcast();
    },
    progress: (p) => {
      worker.progress = Math.max(0, Math.min(100, p));
      broadcast();
    }
  };

  try {
    const scriptPath = path.join(SCRIPTS_DIR, worker.scriptFile);
    delete require.cache[require.resolve(scriptPath)];
    const fn = require(scriptPath);
    const result = await fn(ctx);

    worker.status = 'idle';
    worker.progress = 100;
    worker.lastLog = result?.summary || 'Готово';
    const report = { id: uuidv4(), at: new Date().toISOString(), workerName: worker.name, ...result };
    worker.lastReport = report;
    db.departmentReports[worker.departmentId] = report;
    pushActivity(deptName, `${worker.name} завершил: ${worker.lastLog}`);
    broadcast();
    return result;
  } catch (e) {
    worker.status = 'error';
    worker.lastLog = e.message;
    pushError(`${deptName} / ${worker.name}`, e.message, e.stack || '');
    pushActivity(deptName, `Ошибка у ${worker.name}: ${e.message}`);
    broadcast();
    throw e;
  }
}

async function refreshContentAnalytics() {
  const anaWorker = db.workers.find((w) => w.id === 'w-content-ana');
  if (!anaWorker) return;
  const posts = db.sessions.filter((s) => s.departmentId === 'content').map((s) => ({
    id: s.id,
    title: s.headline || s.title,
    mode: s.mode,
    status: s.status,
    views: Number(s.metrics?.views) || 0,
    likes: Number(s.metrics?.likes) || 0
  }));
  await runWorker(anaWorker, { scopeDepartmentId: 'content', posts });
}

app.get('/api/health', (_, res) => res.status(200).json({ ok: true }));
app.get('/api/state', (_, res) => res.json(db));
app.get('/api/voices', (_, res) => res.json(VOICE_PRESETS));

app.post('/api/integrations/:provider/connect', (req, res) => {
  const provider = req.params.provider;
  if (!['googleAds', 'meta'].includes(provider)) {
    return res.status(400).json({ error: 'Неизвестный сервис' });
  }
  const accountId = String(req.body?.accountId || '').trim();
  const apiKey = String(req.body?.apiKey || '').trim();
  if (!accountId || !apiKey) {
    pushError('Маркетинг', `Не удалось подключить ${provider}: не указан ID или API-ключ`);
    broadcast();
    return res.status(400).json({ error: 'Укажите ID аккаунта и API-ключ/токен' });
  }
  db.integrations[provider] = {
    connected: true,
    accountId,
    updatedAt: new Date().toISOString()
  };
  pushActivity('Маркетинг', `Подключён ${provider === 'googleAds' ? 'Google Ads' : 'Meta'} (${accountId})`);
  broadcast();
  res.json(db.integrations[provider]);
});

app.post('/api/integrations/:provider/disconnect', (req, res) => {
  const provider = req.params.provider;
  if (!['googleAds', 'meta'].includes(provider)) {
    return res.status(400).json({ error: 'Неизвестный сервис' });
  }
  db.integrations[provider] = { connected: false, accountId: '', updatedAt: new Date().toISOString() };
  pushActivity('Маркетинг', `Отключён ${provider === 'googleAds' ? 'Google Ads' : 'Meta'}`);
  broadcast();
  res.json(db.integrations[provider]);
});

app.post('/api/tts', async (req, res) => {
  try {
    const file = `tts-${Date.now()}.wav`;
    const full = path.join(OUTPUTS_DIR, file);
    await synthesizeSpeech(req.body?.text || 'Проверка озвучки', full, req.body?.voice || 'ru_female');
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
    if (!videoFile) return res.status(400).json({ error: 'Нет видео' });
    const endSlideFile = req.files?.endSlide?.[0] || null;
    const videoUrl = `/uploads/${videoFile.filename}`;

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
      variants: { shortsUrl: videoUrl, reelsUrl: videoUrl },
      subtitles: req.body.subtitles === 'true',
      voiceover: req.body.voiceover === 'true',
      voicePreset: req.body.voicePreset || 'ru_female',
      metrics: { views: 0, likes: 0 },
      status: 'processing',
      createdAt: new Date().toISOString()
    };

    db.sessions.unshift(session);
    pushActivity('Создание контента', `Запущено видео «${session.headline}»`);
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
  if (!files.length) return res.status(400).json({ error: 'Нужны фото' });

  const photos = files.map((f) => ({ fileName: f.filename, url: `/uploads/${f.filename}` }));
  const session = {
    id: uuidv4(),
    departmentId: 'content',
    mode: 'slideshow',
    title: req.body.title || 'Слайдшоу',
    headline: req.body.title || 'Слайдшоу',
    keywords: req.body.keywords || '',
    width: Number(req.body.width) || 1080,
    height: Number(req.body.height) || 1350,
    durationSec: Number(req.body.durationSec) || 12,
    slidesCount: photos.length,
    voiceover: req.body.voiceover === 'true',
    voicePreset: req.body.voicePreset || 'ru_female',
    transition: 'fade',
    photos,
    musicUrl: pickRandomMusic(),
    metrics: { views: 0, likes: 0 },
    status: 'processing',
    createdAt: new Date().toISOString()
  };
  db.sessions.unshift(session);
  pushActivity('Создание контента', `Запущено слайдшоу «${session.headline}»`);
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
  if (!s) return res.status(404).json({ error: 'Не найдено' });
  s.metrics = { views: Number(req.body.views) || 0, likes: Number(req.body.likes) || 0 };
  await refreshContentAnalytics();
  broadcast();
  res.json(s);
});

app.post('/api/sessions/:id/decision', async (req, res) => {
  const session = db.sessions.find((s) => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Не найдено' });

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
    price,
    endSlideSec,
    endSlideText,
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
  if (typeof price === 'string') session.price = price;
  if (endSlideSec !== undefined) session.endSlideSec = Math.max(1, Math.min(15, Number(endSlideSec) || 4));
  if (typeof endSlideText === 'string') session.endSlideText = endSlideText;
  if (typeof publishAt === 'string') session.publishAt = publishAt;

  if (decision === 'rework') {
    session.status = 'rework';
    pushActivity('Утверждения', `Сессия «${session.headline}» отправлена на доработку`);
    broadcast();
    return res.json(session);
  }

  session.status = 'compiling';
  pushActivity('Утверждения', `Утверждена «${session.headline}», собираю финальный вариант`);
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
  if (!worker) return res.status(404).json({ error: 'Воркер не найден' });
  res.json({ ok: true });
  await runWorker(worker, { title: req.body.title || 'Задача', note: req.body.note || '' }).catch(() => {});
});

wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'state', data: db })));
const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`AI Content Office v3 ready on port ${PORT}`));
