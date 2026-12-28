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

const VIDEO_WORKER_SCRIPT = [
  'async function run(ctx) {',
  '  const { fileName, videoUrl, subtitles, voiceover, headline, caption, voiceoverText } = ctx.task.payload;',
  '  const inputPath = ctx.tools.path.join(ctx.tools.uploadsDir, fileName);',
  '  const stamp = Date.now();',
  '  const base = fileName.replace(/\\.[^.]+$/, "");',
  '  const shortsFile = base + "-shorts-" + stamp + ".mp4";',
  '  const reelsFile = base + "-reels-" + stamp + ".mp4";',
  '  const shortsPath = ctx.tools.path.join(ctx.tools.outputsDir, shortsFile);',
  '  const reelsPath = ctx.tools.path.join(ctx.tools.outputsDir, reelsFile);',
  '',
  '  ctx.log("Рендерю Shorts (9:16) и Reels/ленту (4:5)...");',
  '  ctx.progress(20);',
  '',
  '  const fontFile = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";',
  '  const hasFont = ctx.tools.fs.existsSync(fontFile);',
  '',
  '  function wrapLines(text, maxChars, maxLines) {',
  '    const clean = String(text || "").replace(/\\s+/g, " ").trim();',
  '    if (!clean) return "";',
  '    const words = clean.split(" ");',
  '    const lines = [];',
  '    let cur = "";',
  '    for (const w of words) {',
  '      const next = cur ? cur + " " + w : w;',
  '      if (next.length <= maxChars) cur = next;',
  '      else {',
  '        if (cur) lines.push(cur);',
  '        cur = w;',
  '      }',
  '    }',
  '    if (cur) lines.push(cur);',
  '    return lines.slice(0, maxLines || 4).join("\\n");',
  '  }',
  '',
  '  function writeTxt(tag, text) {',
  '    const p = ctx.tools.path.join(ctx.tools.outputsDir, base + "-" + stamp + "-" + tag + ".txt");',
  '    ctx.tools.fs.writeFileSync(p, text, "utf8");',
  '    return p;',
  '  }',
  '',
  '  function escPath(p) {',
  '    return String(p).replace(/\\\\/g, "/").replace(/:/g, "\\\\:").replace(/\'/g, "\\\\\'");',
  '  }',
  '',
  '  function buildFilter(opts) {',
  '    const { w, h, topText, bottomText, bottomColor, topY, bottomY } = opts;',
  '    const padFilter = "scale=" + w + ":" + h + ":force_original_aspect_ratio=decrease,pad=" + w + ":" + h + ":(ow-iw)/2:(oh-ih)/2:black,setsar=1";',
  '    if (!subtitles || !hasFont) return padFilter;',
  '    const parts = [padFilter];',
  '    const fontEsc = escPath(fontFile);',
  '    if (topText) {',
  '      const topFile = escPath(writeTxt("top-" + w + "x" + h, wrapLines(topText, 26, 2)));',
  '      parts.push("drawtext=fontfile=\'" + fontEsc + "\':textfile=\'" + topFile + "\':reload=0:fontcolor=white:fontsize=32:box=1:boxcolor=black@0.75:boxborderw=12:x=(w-text_w)/2:y=" + topY);',
  '    }',
  '    if (bottomText) {',
  '      const botFile = escPath(writeTxt("bot-" + w + "x" + h, wrapLines(bottomText, 28, 3)));',
  '      parts.push("drawtext=fontfile=\'" + fontEsc + "\':textfile=\'" + botFile + "\':reload=0:fontcolor=" + bottomColor + ":fontsize=30:box=1:boxcolor=black@0.78:boxborderw=12:x=(w-text_w)/2:y=" + bottomY);',
  '    }',
  '    return parts.join(",");',
  '  }',
  '',
  '  let shortsUrl = videoUrl;',
  '  let reelsUrl = videoUrl;',
  '  const errors = [];',
  '',
  '  try {',
  '    const shortsVf = buildFilter({',
  '      w: 720, h: 1280,',
  '      topText: headline || "SHORTS",',
  '      bottomText: voiceoverText || caption || "",',
  '      bottomColor: "yellow",',
  '      topY: 90,',
  '      bottomY: "h-th-180"',
  '    });',
  '    await ctx.tools.execFFmpeg(["-y", "-i", inputPath, "-vf", shortsVf, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-c:a", "aac", "-shortest", shortsPath]);',
  '    shortsUrl = "/outputs/" + shortsFile;',
  '    ctx.progress(60);',
  '  } catch (e) {',
  '    errors.push("Shorts: " + e.message);',
  '  }',
  '',
  '  try {',
  '    const reelsVf = buildFilter({',
  '      w: 720, h: 900,',
  '      topText: "REELS / ЛЕНТА",',
  '      bottomText: caption || headline || voiceoverText || "",',
  '      bottomColor: "white",',
  '      topY: 40,',
  '      bottomY: "h-th-90"',
  '    });',
  '    await ctx.tools.execFFmpeg(["-y", "-i", inputPath, "-vf", reelsVf, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-c:a", "aac", "-shortest", reelsPath]);',
  '    reelsUrl = "/outputs/" + reelsFile;',
  '    ctx.progress(90);',
  '  } catch (e) {',
  '    errors.push("Reels: " + e.message);',
  '  }',
  '',
  '  ctx.progress(100);',
  '  if (errors.length === 2) throw new Error(errors.join(" | "));',
  '  return {',
  '    summary: errors.length ? ("Частично: " + errors.join(" | ")) : ("Готовы Shorts 720x1280 и Reels 720x900" + (subtitles ? " + текст" : "") + (voiceover ? " + озвучка" : "")),',
  '    variants: { shortsUrl, reelsUrl }',
  '  };',
  '}'
].join('\n');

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
      name: 'Алекс (Shorts/Reels)',
      departmentId: 'video',
      status: 'idle',
      progress: 0,
      lastLog: 'Ждёт запуска сессии',
      stats: { completed: 0, failed: 0 },
      history: [],
      config: { shorts: '720x1280', reels: '720x900' },
      script: VIDEO_WORKER_SCRIPT
    },
    {
      id: 'w-copy',
      name: 'Мария (Текст и озвучка)',
      departmentId: 'copy',
      status: 'idle',
      progress: 0,
      lastLog: 'Готова писать заголовки и озвучку',
      stats: { completed: 0, failed: 0 },
      history: [],
      config: { tone: 'viral', hashtags: 5 },
      script: `async function run(ctx) {
  const title = ctx.task.title;
  ctx.log("Пишу заголовки, текст и озвучку...");
  ctx.progress(60);
  await new Promise(r => setTimeout(r, 700));
  ctx.progress(100);
  return {
    summary: "Заголовок, описание и текст озвучки готовы",
    headline: "Разбор: " + title,
    caption: "Смотри до конца и сохраняй! #shorts #reels #контент",
    voiceoverText: "Привет! За 15 секунд покажу главное из ролика «" + title + "». Подпишись, чтобы не пропустить разборы."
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
      history: [],
      config: { platform: 'shorts_and_reels', endpoint: '' },
      script: `async function run(ctx) {
  const { publishAt, caption, headline, variants, subtitles, voiceover } = ctx.task.payload;
  ctx.log("Отправляю Shorts и Reels в API (слот: " + (publishAt || "сейчас") + ")...");
  ctx.progress(55);
  await new Promise(r => setTimeout(r, 800));
  ctx.progress(100);
  return {
    summary: "Поставлено в очередь API (" + (publishAt || "сейчас") + ")",
    report: { headline, caption, variants, subtitles, voiceover }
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
      history: [],
      config: { trackViews: true, trackLikes: true },
      script: `async function run(ctx) {
  ctx.log("Собираю метрики по Shorts и Reels...");
  ctx.progress(60);
  await new Promise(r => setTimeout(r, 600));
  ctx.progress(100);
  return { summary: "Отчёт по сессии сформирован" };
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
      parsed.workers.forEach(w => {
        if (w.status === 'working') w.status = 'idle';
        if (!Array.isArray(w.history)) w.history = [];
        if (w.id === 'w-video') w.script = VIDEO_WORKER_SCRIPT;
      });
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
  uploadsDir: UPLOADS_DIR,
  outputsDir: OUTPUTS_DIR,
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

function appendWorkerHistory(worker, entry) {
  if (!Array.isArray(worker.history)) worker.history = [];
  worker.history.unshift({
    id: uuidv4(),
    createdAt: new Date().toISOString(),
    ...entry
  });
  worker.history = worker.history.slice(0, 50);
}

async function runWorker(worker, session, extraPayload = {}) {
  worker.status = 'working';
  worker.progress = 10;
  worker.lastLog = `Сессия: ${session.headline || session.title}`;
  appendWorkerHistory(worker, {
    sessionId: session.id,
    title: session.headline || session.title,
    status: 'started',
    summary: `Запущена обработка (${session.subtitles ? 'субтитры' : 'без субтитров'}, ${session.voiceover ? 'озвучка' : 'без озвучки'})`
  });
  saveAndBroadcast();

  const ctx = {
    task: {
      id: session.id,
      title: session.headline || session.title,
      payload: {
        fileName: session.fileName,
        videoUrl: session.videoUrl,
        variants: session.variants || {},
        headline: session.headline,
        caption: session.caption,
        voiceoverText: session.voiceoverText,
        subtitles: !!session.subtitles,
        voiceover: !!session.voiceover,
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
    if (result?.headline && !session.headline) session.headline = result.headline;
    if (result?.caption && !session.caption) session.caption = result.caption;
    if (result?.voiceoverText && !session.voiceoverText) session.voiceoverText = result.voiceoverText;
    if (result?.variants) {
      session.variants = { ...(session.variants || {}), ...result.variants };
    }

    appendWorkerHistory(worker, {
      sessionId: session.id,
      title: session.headline || session.title,
      status: 'completed',
      summary: result?.summary || 'Готово'
    });

    pushToBoards({
      id: uuidv4(),
      sessionId: session.id,
      title: session.headline || session.title,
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
    appendWorkerHistory(worker, {
      sessionId: session.id,
      title: session.headline || session.title,
      status: 'error',
      summary: err.message
    });
    saveAndBroadcast();
    throw err;
  }
}

app.get('/api/health', (_, res) => res.json({ ok: true }));
app.get('/api/state', (_, res) => res.json(db));

app.post('/api/sessions/upload', upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не получен' });
  const videoUrl = `/uploads/${req.file.filename}`;
  const session = {
    id: uuidv4(),
    title: req.body.title || req.file.originalname,
    headline: req.body.title || req.file.originalname,
    fileName: req.file.filename,
    videoUrl,
    variants: { shortsUrl: videoUrl, reelsUrl: videoUrl },
    subtitles: false,
    voiceover: false,
    status: 'draft',
    caption: '',
    voiceoverText: '',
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

  if (typeof req.body?.subtitles === 'boolean') session.subtitles = req.body.subtitles;
  if (typeof req.body?.voiceover === 'boolean') session.voiceover = req.body.voiceover;

  session.status = 'processing';
  saveAndBroadcast();
  res.json({ ok: true });

  const videoWorker = db.workers.find(w => w.departmentId === 'video');
  const copyWorker = db.workers.find(w => w.departmentId === 'copy');

  try {
    if (copyWorker) await runWorker(copyWorker, session);
    if (videoWorker) await runWorker(videoWorker, session);
    session.status = 'pending_approval';
  } catch {
    session.status = 'rework';
  }
  saveAndBroadcast();
});

app.post('/api/sessions/:id/decision', async (req, res) => {
  const { decision, publishAt, caption, title, voiceoverText, subtitles, voiceover } = req.body;
  const session = db.sessions.find(s => s.id === req.params.id);
  if (!session) return res.status(404).json({ error: 'Сессия не найдена' });

  if (typeof title === 'string') session.headline = title;
  if (typeof caption === 'string') session.caption = caption;
  if (typeof voiceoverText === 'string') session.voiceoverText = voiceoverText;
  if (typeof publishAt === 'string') session.publishAt = publishAt;
  if (typeof subtitles === 'boolean') session.subtitles = subtitles;
  if (typeof voiceover === 'boolean') session.voiceover = voiceover;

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
    history: [],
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

db.sessions.filter(s => s.status === 'scheduled').forEach(schedulePublish);

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`AI Content Office running on port ${PORT}`));
