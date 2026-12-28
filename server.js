const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const { execFile } = require('child_process');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(express.json({ limit: '5mb' }));

const ROOT = __dirname;
const UPLOADS_DIR = path.join(ROOT, 'uploads');
const OUTPUTS_DIR = path.join(ROOT, 'outputs');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

[UPLOADS_DIR, OUTPUTS_DIR, DATA_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));

app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/outputs', express.static(OUTPUTS_DIR));
app.use(express.static(path.join(ROOT, 'public')));

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, UPLOADS_DIR),
    filename: (_, file, cb) => cb(null, `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`)
  })
});

const DEFAULT_DB = {
  departments: [
    { id: 'video', name: 'Видеомонтаж', color: '#3b82f6' },
    { id: 'copy', name: 'Копирайтинг', color: '#10b981' },
    { id: 'publish', name: 'Публикация', color: '#f59e0b' },
    { id: 'analytics', name: 'Аналитика', color: '#8b5cf6' }
  ],
  workers: [
    {
      id: 'w-video',
      name: 'Алекс (Reels/Shorts)',
      departmentId: 'video',
      status: 'idle',
      progress: 0,
      lastLog: 'Ждёт запуска сессии',
      stats: { completed: 0, failed: 0 },
      config: { aspect: '9:16', subtitles: true, width: 1080, height: 1920 },
      script: `async function run(ctx) {
  ctx.log("Готовлю монтаж и субтитры...");
  ctx.progress(35);
  await new Promise(r => setTimeout(r, 1200));
  ctx.progress(100);
  return {
    summary: "Собран ролик " + (ctx.config.aspect || "9:16"),
    videoUrl: "/uploads/" + ctx.task.payload.fileName
  };
}`
    },
    {
      id: 'w-copy',
      name: 'Мария (Текст)',
      departmentId: 'copy',
      status: 'idle',
      progress: 0,
      lastLog: 'Готова писать заголовки',
      stats: { completed: 0, failed: 0 },
      config: { tone: 'viral', hashtags: 5 },
      script: `async function run(ctx) {
  ctx.log("Пишу заголовок и описание...");
  ctx.progress(60);
  await new Promise(r => setTimeout(r, 900));
  ctx.progress(100);
  return {
    summary: "Заголовок и хештеги готовы",
    caption: "Разбор за 30 секунд #reels #shorts"
  };
}`
    },
    {
      id: 'w-pub',
      name: 'Макс (API Публикация)',
      departmentId: 'publish',
      status: 'idle',
      progress: 0,
      lastLog: 'Ждёт утверждения',
      stats: { completed: 0, failed: 0 },
      config: { platform: 'instagram_reels', endpoint: '' },
      script: `async function run(ctx) {
  const { publishAt, caption, videoUrl } = ctx.task.payload;
  ctx.log("Отправляю в API (слот: " + (publishAt || "сейчас") + ")...");
  ctx.progress(50);
  // Подключи здесь реальный вызов Meta Graph API через ctx.tools.fetch
  await new Promise(r => setTimeout(r, 1000));
  ctx.progress(100);
  return {
    summary: "Опубликовано / поставлено в очередь API",
    report: { platform: ctx.config.platform || "instagram", publishAt: publishAt || "now", videoUrl, caption }
  };
}`
    },
    {
      id: 'w-analytics',
      name: 'Ольга (Аналитика)',
      departmentId: 'analytics',
      status: 'idle',
      progress: 0,
      lastLog: 'Готова собирать статистику',
      stats: { completed: 0, failed: 0 },
      config: { trackViews: true, trackLikes: true },
      script: `async function run(ctx) {
  ctx.log("Собираю метрики по ролику...");
  ctx.progress(50);
  await new Promise(r => setTimeout(r, 800));
  ctx.progress(100);
  return {
    summary: "Отчёт собран: просмотры/лайки готовы к API"
  };
}`
    }
  ],
  sessions: [],
  departmentBoards: { video: [], copy: [], publish: [], analytics: [] },
  mainBoard: []
};

function loadDb() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(DEFAULT_DB, null, 2));
    return structuredClone(DEFAULT_DB);
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (Array.isArray(parsed.workers)) {
      parsed.workers.forEach(w => { if (w.status === 'working') w.status = 'idle'; });
    }
    return parsed;
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

let db = loadDb();
function saveAndBroadcast() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  const payload = JSON.stringify({ type: 'state', data: db });
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(payload); });
}

const tools = {
  fs,
  path,
  fetch: global.fetch,
  execFFmpeg: (args) => new Promise((resolve, reject) => {
    execFile('ffmpeg', args, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(stdout);
    });
  })
};

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

function pushToBoards(item) {
  if (!db.departmentBoards[item.departmentId]) db.departmentBoards[item.departmentId] = [];
  db.departmentBoards[item.departmentId].unshift(item);
  db.mainBoard.unshift(item);
}

async function runWorker(worker, session, extraPayload = {}) {
  worker.status = 'working';
  worker.progress = 10;
  worker.lastLog = `Сессия: ${session.title}`;
  saveAndBroadcast();

  const ctx = {
    task: {
      id: session.id,
      title: session.title,
      payload: {
        fileName: session.fileName,
        videoUrl: session.videoUrl,
        caption: session.caption,
        publishAt: session.publishAt,
        ...extraPayload
      }
    },
    config: worker.config || {},
    tools,
    log: (msg) => { worker.lastLog = String(msg); saveAndBroadcast(); },
    progress: (p) => { worker.progress = Math.max(0, Math.min(100, p)); saveAndBroadcast(); }
  };

  try {
    const sandbox = { ctx, setTimeout, Promise, console };
    const wrapped = `(async () => {\n${worker.script}\nreturn await run(ctx);\n})()`;
    const result = await vm.runInNewContext(wrapped, sandbox, { timeout: 300000 });

    worker.status = 'idle';
    worker.progress = 100;
    worker.stats.completed = (worker.stats.completed || 0) + 1;
    worker.lastLog = `Готово: ${result?.summary || 'ок'}`;

    session.results[worker.departmentId] = result;
    if (result?.caption) session.caption = result.caption;

    pushToBoards({
      id: uuidv4(),
      sessionId: session.id,
      title: session.title,
      workerName: worker.name,
      departmentId: worker.departmentId,
      result,
      createdAt: new Date().toISOString()
    });
    saveAndBroadcast();
    return result;
  } catch (err) {
    worker.status = 'error';
    worker.stats.failed = (worker.stats.failed || 0) + 1;
    worker.lastLog = `Ошибка: ${err.message}`;
    saveAndBroadcast();
    throw err;
  }
}

app.get('/api/health', (_, res) => res.json({ ok: true }));
app.get('/api/state', (_, res) => res.json(db));

app.post('/api/sessions/upload', upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не получен' });
  const session = {
    id: uuidv4(),
    title: req.body.title || req.file.originalname,
    fileName: req.file.filename,
    videoUrl: `/uploads/${req.file.filename}`,
    status: 'draft',
    caption: '',
    publishAt: '',
    results: {},
    createdAt: new Date().toISOString()
  };
  db.sessions.unshift(session);
  saveAndBroadcast();
  res.json(session);
});

app.post('/api/sessions/:id/process', async (req, res) => {
  const session = db.sessions.find(s => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Сессия не найдена' });

  session.status = 'processing';
  saveAndBroadcast();
  res.json({ ok: true });

  const videoWorker = db.workers.find(w => w.departmentId === 'video');
  const copyWorker = db.workers.find(w => w.departmentId === 'copy');

  try {
    await Promise.all([
      videoWorker ? runWorker(videoWorker, session) : null,
      copyWorker ? runWorker(copyWorker, session) : null
    ]);
    session.status = 'pending_approval';
  } catch {
    session.status = 'rework';
  }
  saveAndBroadcast();
});

app.post('/api/sessions/:id/decision', async (req, res) => {
  const { decision, publishAt, caption } = req.body;
  const session = db.sessions.find(s => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Сессия не найдена' });

  if (typeof caption === 'string') session.caption = caption;
  if (typeof publishAt === 'string') session.publishAt = publishAt;

  if (decision === 'rework') {
    session.status = 'rework';
    saveAndBroadcast();
    return res.json(session);
  }

  session.status = 'scheduled';
  saveAndBroadcast();
  res.json(session);

  schedulePublish(session);
});

function schedulePublish(session) {
  const pubWorker = db.workers.find(w => w.departmentId === 'publish');
  const analyticsWorker = db.workers.find(w => w.departmentId === 'analytics');
  const targetTime = session.publishAt ? new Date(session.publishAt).getTime() : Date.now();
  const delay = Math.max(0, targetTime - Date.now());

  setTimeout(async () => {
    try {
      if (pubWorker) await runWorker(pubWorker, session);
      session.status = 'published';
      if (analyticsWorker) await runWorker(analyticsWorker, session);
      saveAndBroadcast();
    } catch {
      session.status = 'rework';
      saveAndBroadcast();
    }
  }, delay);
}

app.post('/api/workers', (req, res) => {
  const { name, departmentId, config, script } = req.body;
  const worker = {
    id: uuidv4(),
    name: name || 'Новый работник',
    departmentId: departmentId || 'video',
    status: 'idle',
    progress: 0,
    lastLog: 'Готов к работе',
    stats: { completed: 0, failed: 0 },
    config: config || {},
    script
  };
  db.workers.push(worker);
  saveAndBroadcast();
  res.json(worker);
});

app.put('/api/workers/:id', (req, res) => {
  const w = db.workers.find(x => x.id === req.params.id);
  if (!w) return res.status(404).json({ error: 'Not found' });
  const { name, departmentId, config, script } = req.body;
  if (name !== undefined) w.name = name;
  if (departmentId !== undefined) w.departmentId = departmentId;
  if (config !== undefined) w.config = config;
  if (script !== undefined) w.script = script;
  saveAndBroadcast();
  res.json(w);
});

wss.on('connection', (ws) => ws.send(JSON.stringify({ type: 'state', data: db })));

// Восстанавливаем запланированные сессии при перезапуске
db.sessions.filter(s => s.status === 'scheduled').forEach(schedulePublish);

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`AI Content Office running on port ${PORT}`));
