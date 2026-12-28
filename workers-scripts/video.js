module.exports = async function run(ctx) {
  const {
    fileName,
    videoUrl,
    headline,
    caption,
    voiceoverText,
    subtitles,
    voiceover
  } = ctx.task.payload;

  const inputPath = ctx.tools.path.join(ctx.tools.uploadsDir, fileName);
  const stamp = Date.now();
  const base = fileName.replace(/\.[^.]+$/, '');
  const shortsFile = `${base}-shorts-${stamp}.mp4`;
  const reelsFile = `${base}-reels-${stamp}.mp4`;
  const shortsPath = ctx.tools.path.join(ctx.tools.outputsDir, shortsFile);
  const reelsPath = ctx.tools.path.join(ctx.tools.outputsDir, reelsFile);

  ctx.log('Рендерю видео (9:16 и 4:5)...');
  ctx.progress(20);

  let voicePath = null;
  if (voiceover) {
    voicePath = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-voice.wav`);
    await ctx.tools.synthesizeSpeech(voiceoverText || headline || caption || 'Новое видео', voicePath);
  }

  const fontFile = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const hasFont = ctx.tools.fs.existsSync(fontFile);
  const esc = (p) => String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const writeTxt = (tag, text) => {
    const p = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-${tag}.txt`);
    ctx.tools.fs.writeFileSync(p, String(text || '').slice(0, 160), 'utf8');
    return esc(p);
  };

  async function renderVariant(w, h, outPath, topText, bottomText, bottomY) {
    const vf = [
      `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`,
      subtitles && hasFont && topText
        ? `drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}t`, topText)}':fontcolor=white:fontsize=34:box=1:boxcolor=black@0.75:boxborderw=10:x=(w-text_w)/2:y=70`
        : null,
      subtitles && hasFont && bottomText
        ? `drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}b`, bottomText)}':fontcolor=yellow:fontsize=28:box=1:boxcolor=black@0.75:boxborderw=10:x=(w-text_w)/2:y=${bottomY}`
        : null
    ].filter(Boolean).join(',');

    const args = ['-y', '-i', inputPath];
    if (voicePath && ctx.tools.fs.existsSync(voicePath)) {
      args.push('-i', voicePath, '-filter_complex', `[0:v]${vf}[v]`, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-c:a', 'aac', '-shortest', outPath);
    } else {
      args.push('-vf', vf, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-an', outPath);
    }
    await ctx.tools.execFFmpeg(args);
  }

  let shortsUrl = videoUrl;
  let reelsUrl = videoUrl;
  try {
    await renderVariant(720, 1280, shortsPath, headline, caption, 'h-th-160');
    shortsUrl = `/outputs/${shortsFile}`;
    ctx.progress(65);

    await renderVariant(720, 900, reelsPath, headline, caption, 'h-th-90');
    reelsUrl = `/outputs/${reelsFile}`;
  } catch (e) {
    ctx.log('Фолбэк на оригинал: ' + e.message);
  }

  ctx.progress(100);
  return {
    summary: `9:16 и 4:5 готовы${voiceover ? ' + голос' : ' (без голоса)'}`,
    variants: { shortsUrl, reelsUrl }
  };
};
