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

async function synthesizeSpeech(text, outWavPath) {
  const clean = String(text || '').slice(0, 500);
  const piperModel = process.env.PIPER_MODEL;
  if (piperModel && fs.existsSync(piperModel)) {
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
  await execCmd('espeak-ng', ['-v', 'ru', '-w', outWavPath, clean]);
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
      '-y',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${p.freq}:duration=8`,
      '-af',
      'volume=0.08,afade=t=in:st=0:d=1,afade=t=out:st=6.5:d=1.5',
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
    parsed.workers?.forEach((w) => {
      if (w.status === 'working') w.status = 'idle';
    });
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
  wss.clients.forEach((c) => {
    if (c.readyState === WebSocket.OPEN) c.send(msg);
  });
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
  worker.status = 'working';
  worker.progress = 15;
  worker.lastLog = payload.title || payload.headline || 'В работе';
  broadcast();

  const ctx = {
    task: {
      id: payload.id || uuidv4(),
      title: payload.headline || payload.title || 'Задача',
      payload
    },
    tools,
    log: (m) => {
      worker.lastLog = String(m);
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
    const report = {
      id: uuidv4(),
      at: new Date().toISOString(),
      workerName: worker.name,
      ...result
    };
    worker.lastReport = report;
    db.departmentReports[worker.departmentId] = report;
    broadcast();
    return result;
  } catch (e) {
    worker.status = 'error';
    worker.lastLog = e.message;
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
  await runWorker(anaWorker, { scopeDepartmentId: 'content', posts });
}

app.get('/api/health', (_, res) => res.status(200).json({ ok: true }));
app.get('/api/state', (_, res) => res.json(db));

app.post('/api/tts', async (req, res) => {
  try {
    const file = `tts-${Date.now()}.wav`;
    const full = path.join(OUTPUTS_DIR, file);
    await synthesizeSpeech(req.body?.text || 'Проверка озвучки', full);
    res.json({ url: `/outputs/${file}` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/sessions/video', upload.single('video'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Нет видео' });
  const videoUrl = `/uploads/${req.file.filename}`;
  const session = {
    id: uuidv4(),
    departmentId: 'content',
    mode: 'video',
    title: req.body.title || req.file.originalname,
    headline: req.body.title || req.file.originalname,
    keywords: req.body.keywords || '',
    fileName: req.file.filename,
    videoUrl,
    variants: { shortsUrl: videoUrl, reelsUrl: videoUrl },
    subtitles: req.body.subtitles === 'true',
    voiceover: req.body.voiceover === 'true',
    metrics: { views: 0, likes: 0 },
    status: 'processing',
    createdAt: new Date().toISOString()
  };
  db.sessions.unshift(session);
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
});

app.post('/api/sessions/slideshow', upload.array('photos', 12), async (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Нужны фото' });

  const photos = files.map((f) => ({
    fileName: f.filename,
    url: `/uploads/${f.filename}`
  }));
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
    transition: 'fade',
    photos,
    musicUrl: pickRandomMusic(),
    metrics: { views: 0, likes: 0 },
    status: 'processing',
    createdAt: new Date().toISOString()
  };
  db.sessions.unshift(session);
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
  s.metrics = {
    views: Number(req.body.views) || 0,
    likes: Number(req.body.likes) || 0
  };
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
    publishAt
  } = req.body;

  if (typeof headline === 'string') session.headline = headline;
  if (Array.isArray(headlineOptions)) session.headlineOptions = headlineOptions;
  if (typeof caption === 'string') session.caption = caption;
  if (typeof keywords === 'string') session.keywords = keywords;
  if (Array.isArray(suggestedTags)) session.suggestedTags = suggestedTags;
  if (Array.isArray(slideTexts)) session.slideTexts = slideTexts;
  if (typeof transition === 'string') session.transition = transition;
  if (typeof publishAt === 'string') session.publishAt = publishAt;

  if (decision === 'rework') {
    session.status = 'rework';
    broadcast();
    return res.json(session);
  }

  session.status = 'compiling';
  broadcast();
  res.json(session);

  try {
    if (session.mode === 'slideshow') {
      const slideW = db.workers.find((w) => w.id === 'w-slide');
      if (slideW) {
        Object.assign(session, await runWorker(slideW, { ...session, stage: 'compile' }));
      }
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
  await runWorker(worker, {
    title: req.body.title || 'Задача',
    note: req.body.note || ''
  }).catch(() => {});
});

wss.on('connection', (ws) =>
  ws.send(JSON.stringify({ type: 'state', data: db }))
);

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () =>
  console.log(`AI Content Office v3 ready on port ${PORT}`)
);
