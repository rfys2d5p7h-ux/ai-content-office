const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

const FREE_MUSIC_TRACKS = [
  { id: 'track-1', label: 'Utwór 1 — Spokojne tło (Free)', file: 'track-1.wav', freq: 220 },
  { id: 'track-2', label: 'Utwór 2 — Dynamiczny bit (Free)', file: 'track-2.wav', freq: 293.66 },
  { id: 'track-3', label: 'Utwór 3 — Lekki puls (Free)', file: 'track-3.wav', freq: 329.63 }
];

const VOICE_PRESETS = {
  pl_female: { label: 'Polski (kobieta, naturalny)', voice: 'pl+f3', speed: '152' },
  pl_male: { label: 'Polski (mężczyzna, reklama)', voice: 'pl+m3', speed: '148' },
  pl_fast: { label: 'Polski (dynamiczny)', voice: 'pl+f2', speed: '175' },
  pl_piper: { label: 'Polski (Piper HD — lokalnie)', voice: 'piper', speed: '155' },
  en_clear: { label: 'English (neutral)', voice: 'en-us', speed: '165' }
};

function sanitizeSpeechText(raw) {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function createMediaService(rootDir) {
  const dirs = {
    root: rootDir,
    uploadsDir: path.join(rootDir, 'uploads'),
    outputsDir: path.join(rootDir, 'outputs'),
    dataDir: path.join(rootDir, 'data'),
    musicDir: path.join(rootDir, 'assets', 'music'),
    voicesDir: path.join(rootDir, 'assets', 'voices'),
    scriptsDir: path.join(rootDir, 'workers-scripts'),
    dbFile: path.join(rootDir, 'data', 'db.json')
  };

  Object.values(dirs).forEach((p) => {
    if (!path.extname(p)) fs.mkdirSync(p, { recursive: true });
  });

  function execCmd(cmd, args) {
    return new Promise((resolve, reject) => {
      execFile(
        cmd,
        args,
        { maxBuffer: 10 * 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            if (err.code === 'ENOENT') {
              reject(new Error(`Brak wymaganego narzędzia: ${cmd}`));
              return;
            }
            reject(new Error((stderr || err.message || '').trim() || `Błąd: ${cmd}`));
          } else {
            resolve(stdout);
          }
        }
      );
    });
  }

  async function isBinaryAvailable(cmd) {
    try {
      await execCmd(cmd, ['--version']);
      return true;
    } catch (e) {
      if (String(e?.message || '').includes('Brak wymaganego narzędzia:')) return false;
      return true;
    }
  }

  function listMusicFiles() {
    if (!fs.existsSync(dirs.musicDir)) return [];
    return fs
      .readdirSync(dirs.musicDir)
      .filter((f) => /\.(mp3|wav|m4a|ogg)$/i.test(f))
      .sort((a, b) => a.localeCompare(b));
  }

  async function ensureDefaultMusic() {
    if (listMusicFiles().length) return;
    if (!(await isBinaryAvailable('ffmpeg'))) return;

    for (const track of FREE_MUSIC_TRACKS) {
      const out = path.join(dirs.musicDir, track.file);
      if (fs.existsSync(out) && fs.statSync(out).size > 0) continue;
      await execCmd('ffmpeg', [
        '-y',
        '-f',
        'lavfi',
        '-i',
        `sine=frequency=${track.freq}:duration=12`,
        '-af',
        'volume=0.07,afade=t=in:st=0:d=1.2,afade=t=out:st=9.5:d=2.5',
        out
      ]).catch(() => {});
    }
  }

  function getMusicOptions() {
    const existing = listMusicFiles().slice(0, 3);
    if (!existing.length) {
      return FREE_MUSIC_TRACKS.map((t) => ({
        id: t.id,
        label: t.label,
        url: `/assets/music/${t.file}`
      }));
    }

    return existing.map((file, idx) => ({
      id: `music-${idx + 1}`,
      label: FREE_MUSIC_TRACKS[idx]?.label || `Utwór ${idx + 1} — ${file} (Free)`,
      url: `/assets/music/${file}`
    }));
  }

  function pickRandomMusic() {
    const options = getMusicOptions();
    if (!options.length) return null;
    return options[Math.floor(Math.random() * options.length)].url;
  }

  async function synthesizeSpeech(text, outWavPath, voiceKey = 'pl_female') {
    const clean = sanitizeSpeechText(text) || 'Nowa kampania reklamowa';
    const piperBin = process.env.PIPER_BIN || 'piper';
    const piperModel =
      process.env.PIPER_PL_MODEL ||
      process.env.PIPER_MODEL ||
      path.join(dirs.voicesDir, 'pl_PL.onnx');

    if (voiceKey === 'pl_piper' && fs.existsSync(piperModel)) {
      try {
        await new Promise((resolve, reject) => {
          const proc = execFile(
            piperBin,
            ['--model', piperModel, '--output_file', outWavPath],
            (err, _, stderr) => {
              if (err) {
                if (err.code === 'ENOENT') reject(new Error(`Brak wymaganego narzędzia: ${piperBin}`));
                else reject(new Error((stderr || err.message || '').trim()));
              } else {
                resolve();
              }
            }
          );
          proc.on('error', (err) => {
            if (err.code === 'ENOENT') reject(new Error(`Brak wymaganego narzędzia: ${piperBin}`));
            else reject(err);
          });
          proc.stdin.write(clean);
          proc.stdin.end();
        });
        if (fs.existsSync(outWavPath) && fs.statSync(outWavPath).size > 0) return;
      } catch {
        // Fallback to espeak-ng when Piper is not installed or fails
      }
    }

    if (!(await isBinaryAvailable('espeak-ng'))) {
      throw new Error('TTS niedostępne: zainstaluj espeak-ng lub skonfiguruj Piper (PIPER_PL_MODEL).');
    }

    const preset = VOICE_PRESETS[voiceKey] || VOICE_PRESETS.pl_female;
    const rawWav = `${outWavPath}.raw.wav`;
    await execCmd('espeak-ng', ['-v', preset.voice, '-s', preset.speed, '-w', rawWav, clean]);

    if (await isBinaryAvailable('ffmpeg')) {
      await execCmd('ffmpeg', [
        '-y',
        '-i',
        rawWav,
        '-af',
        'highpass=f=90,lowpass=f=7500,acompressor=threshold=-18dB:ratio=3:attack=10:release=120,loudnorm=I=-16:TP=-1.5:LRA=11',
        outWavPath
      ]).catch(() => fs.copyFileSync(rawWav, outWavPath));
    } else {
      fs.copyFileSync(rawWav, outWavPath);
    }

    fs.rmSync(rawWav, { force: true });
  }

  return {
    dirs,
    execCmd,
    ensureDefaultMusic,
    getMusicOptions,
    pickRandomMusic,
    synthesizeSpeech,
    voicePresets: VOICE_PRESETS,
    tools: {
      fs,
      path,
      root: dirs.root,
      musicDir: dirs.musicDir,
      uploadsDir: dirs.uploadsDir,
      outputsDir: dirs.outputsDir,
      execFFmpeg: (args) => execCmd('ffmpeg', args),
      execFFprobe: (args) => execCmd('ffprobe', args),
      synthesizeSpeech
    }
  };
}

module.exports = { createMediaService, VOICE_PRESETS };
