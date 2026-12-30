module.exports = async function run(ctx) {
  const {
    stage,
    photos = [],
    slideTexts = [],
    headline,
    caption,
    voiceoverText,
    voiceover,
    voicePreset = 'pl_female',
    transition = 'fade',
    width = 1080,
    height = 1350,
    durationSec = 12,
    musicEnabled = true,
    musicUrl
  } = ctx.task?.payload || {};

  if (!Array.isArray(photos) || !photos.length) {
    throw new Error('Brak zdjęć do pokazu slajdów');
  }

  const w = Math.max(320, Math.min(1920, (Number(width) || 1080) & ~1));
  const h = Math.max(320, Math.min(1920, (Number(height) || 1350) & ~1));
  const totalSec = Math.max(4, Math.min(60, Number(durationSec) || 12));
  const count = photos.length;
  const perSlide = Math.max(1.5, totalSec / count);

  const allowedTransitions = ['fade', 'slideleft', 'wipeleft', 'circleopen'];
  const xfadeType = allowedTransitions.includes(transition) ? transition : 'fade';

  const slides = photos.map((p, i) => ({
    index: i + 1,
    fileName: p.fileName,
    url: p.url,
    text: slideTexts[i] || (i === 0 ? headline : caption) || headline || `Slajd ${i + 1}`
  }));

  const effectiveMusicUrl = musicEnabled === false ? null : (musicUrl || null);

  if (stage === 'preview') {
    ctx.progress(100);
    return {
      summary: `Podgląd: ${slides.length} slajdów (${xfadeType})`,
      slideshow: {
        width: w, height: h, durationSec: totalSec, transition: xfadeType,
        slides, musicEnabled: musicEnabled !== false, musicUrl: effectiveMusicUrl, mp4Url: null, gifUrl: null
      }
    };
  }

  const stamp = Date.now();
  const mp4File = `slideshow-${stamp}.mp4`;
  const gifFile = `slideshow-${stamp}.gif`;
  const mp4Path = ctx.tools.path.join(ctx.tools.outputsDir, mp4File);
  const gifPath = ctx.tools.path.join(ctx.tools.outputsDir, gifFile);

  const fontFile = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const hasFont = ctx.tools.fs.existsSync(fontFile);
  const esc = (p) => String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

  ctx.log(`Kompiluję MP4 (${xfadeType}) i GIF 600x600...`);
  ctx.progress(30);

  const inputs = [];
  const filters = [];
  const tempFiles = [];
  const fadeDur = Math.min(0.4, Math.max(0.15, perSlide * 0.2));

  slides.forEach((s, idx) => {
    const filePath = ctx.tools.path.join(ctx.tools.uploadsDir, s.fileName);
    inputs.push('-loop', '1', '-t', String(perSlide), '-i', filePath);

    const txtPath = ctx.tools.path.join(ctx.tools.outputsDir, `slide-${stamp}-${idx}.txt`);
    ctx.tools.fs.writeFileSync(txtPath, String(s.text || '').slice(0, 140), 'utf8');
    tempFiles.push(txtPath);

    const chain = [
      `[${idx}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease`,
      `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black`,
      'setsar=1', 'format=yuv420p',
      hasFont
        ? `drawtext=fontfile='${esc(fontFile)}':textfile='${esc(txtPath)}':fontcolor=white:fontsize=40:box=1:boxcolor=black@0.75:boxborderw=14:x=(w-text_w)/2:y=h-th-110`
        : null
    ].filter(Boolean).join(',');

    filters.push(`${chain}[v${idx}]`);
  });

  let vLabel = 'v0';
  if (slides.length > 1) {
    const step = Math.max(0.5, perSlide - fadeDur);
    let offset = step;
    for (let i = 1; i < slides.length; i++) {
      const next = i === slides.length - 1 ? 'vout' : `vx${i}`;
      filters.push(`[${vLabel}][v${i}]xfade=transition=${xfadeType}:duration=${fadeDur.toFixed(2)}:offset=${offset.toFixed(2)},format=yuv420p[${next}]`);
      vLabel = next;
      offset += step;
    }
  }

  let voicePath = null;
  if (voiceover) {
    const candidateVoice = ctx.tools.path.join(ctx.tools.outputsDir, `slide-${stamp}-voice.wav`);
    try {
      await ctx.tools.synthesizeSpeech(
        voiceoverText || slides.map((s) => s.text).join('. '),
        candidateVoice,
        voicePreset
      );
      if (ctx.tools.fs.existsSync(candidateVoice)) {
        voicePath = candidateVoice;
        tempFiles.push(candidateVoice);
      }
    } catch {}
  }

  const musicCandidate = effectiveMusicUrl
    ? ctx.tools.path.join(ctx.tools.root, effectiveMusicUrl.replace(/^\//, ''))
    : null;
  const hasMusic = Boolean(musicCandidate && ctx.tools.fs.existsSync(musicCandidate));

  const args = ['-y', ...inputs];
  let audioMap = null;

  if (voicePath && hasMusic) {
    const vIdx = slides.length;
    const mIdx = slides.length + 1;
    args.push('-i', voicePath, '-stream_loop', '-1', '-i', musicCandidate);
    filters.push(
      `[${vIdx}:a]volume=1.15[va]`,
      `[${mIdx}:a]volume=0.22[ma]`,
      `[va][ma]amix=inputs=2:duration=first:dropout_transition=2,volume=1.2[aout]`
    );
    audioMap = '[aout]';
  } else if (voicePath) {
    const vIdx = slides.length;
    args.push('-i', voicePath);
    audioMap = `${vIdx}:a`;
  } else if (hasMusic) {
    const mIdx = slides.length;
    args.push('-stream_loop', '-1', '-i', musicCandidate);
    filters.push(`[${mIdx}:a]volume=0.45[aout]`);
    audioMap = '[aout]';
  }

  args.push('-filter_complex', filters.join(';'), '-map', `[${vLabel}]`);
  if (audioMap) args.push('-map', audioMap, '-c:a', 'aac', '-shortest');
  args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', mp4Path);

  try {
    await ctx.tools.execFFmpeg(args);
    ctx.progress(75);

    await ctx.tools.execFFmpeg([
      '-y', '-i', mp4Path,
      '-vf', 'fps=10,scale=600:600:force_original_aspect_ratio=decrease,pad=600:600:(ow-iw)/2:(oh-ih)/2:black',
      gifPath
    ]);
  } finally {
    tempFiles.forEach((f) => {
      try { ctx.tools.fs.unlinkSync(f); } catch {}
    });
  }

  ctx.progress(100);
  return {
    summary: `Gotowe MP4 (${xfadeType}) i GIF (600x600)`,
    slideshow: {
      width: w, height: h, durationSec: totalSec, transition: xfadeType,
      slides, musicEnabled: musicEnabled !== false, musicUrl: effectiveMusicUrl,
      mp4Url: `/outputs/${mp4File}`, gifUrl: `/outputs/${gifFile}`
    }
  };
};
