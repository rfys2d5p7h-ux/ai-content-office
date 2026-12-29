module.exports = async function run(ctx) {
  const {
    fileName,
    videoUrl,
    headline,
    caption,
    voiceoverText,
    voicePreset = 'ru_female',
    subtitles,
    voiceover,
    price = '',
    endSlideFile = null,
    endSlideSec = 4,
    endSlideText = ''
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
    await ctx.tools.synthesizeSpeech(
      voiceoverText || headline || caption || 'Новое видео',
      voicePath,
      voicePreset
    );
  }

  const fontFile = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const hasFont = ctx.tools.fs.existsSync(fontFile);
  const esc = (p) => String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const writeTxt = (tag, text) => {
    const p = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-${tag}.txt`);
    ctx.tools.fs.writeFileSync(p, String(text || '').slice(0, 180), 'utf8');
    return esc(p);
  };

  const hasEndSlide = Boolean(
    endSlideFile && ctx.tools.fs.existsSync(ctx.tools.path.join(ctx.tools.uploadsDir, endSlideFile))
  );
  const slideSec = Math.max(1, Math.min(15, Number(endSlideSec) || 4));
  const endLabel = [headline, price ? `Цена: ${price}` : '', endSlideText].filter(Boolean).join(' • ');

  async function renderVariant(w, h, outPath, bottomY) {
    const vf = [
      `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p`,
      subtitles && hasFont && headline
        ? `drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}t`, headline)}':fontcolor=white:fontsize=34:box=1:boxcolor=black@0.75:boxborderw=10:x=(w-text_w)/2:y=70`
        : null,
      subtitles && hasFont && caption
        ? `drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}b`, caption)}':fontcolor=yellow:fontsize=28:box=1:boxcolor=black@0.75:boxborderw=10:x=(w-text_w)/2:y=${bottomY}`
        : null
    ].filter(Boolean).join(',');

    const mainFile = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-${w}x${h}-main.mp4`);
    const mainArgs = ['-y', '-i', inputPath];
    if (voicePath && ctx.tools.fs.existsSync(voicePath)) {
      mainArgs.push('-i', voicePath, '-filter_complex', `[0:v]${vf}[v]`, '-map', '[v]', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-c:a', 'aac', '-shortest', mainFile);
    } else {
      mainArgs.push('-vf', vf, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-an', mainFile);
    }
    await ctx.tools.execFFmpeg(mainArgs);

    if (!hasEndSlide) {
      ctx.tools.fs.copyFileSync(mainFile, outPath);
      return;
    }

    const endPath = ctx.tools.path.join(ctx.tools.uploadsDir, endSlideFile);
    const endClip = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-${w}x${h}-end.mp4`);
    const endVf = [
      `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p`,
      hasFont && endLabel
        ? `drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}e`, endLabel)}':fontcolor=white:fontsize=36:box=1:boxcolor=black@0.8:boxborderw=14:x=(w-text_w)/2:y=h-th-140`
        : null
    ].filter(Boolean).join(',');

    await ctx.tools.execFFmpeg([
      '-y', '-loop', '1', '-t', String(slideSec), '-i', endPath,
      '-f', 'lavfi', '-t', String(slideSec), '-i', 'anullsrc=r=44100:cl=stereo',
      '-vf', endVf, '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', endClip
    ]);

    const listPath = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-${w}x${h}.txt`);
    ctx.tools.fs.writeFileSync(listPath, `file '${mainFile}'\nfile '${endClip}'\n`, 'utf8');
    await ctx.tools.execFFmpeg([
      '-y', '-f', 'concat', '-safe', '0', '-i', listPath,
      '-c', 'copy', outPath
    ]).catch(async () => {
      await ctx.tools.execFFmpeg([
        '-y', '-i', mainFile, '-i', endClip,
        '-filter_complex', '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]',
        '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', outPath
      ]);
    });
  }

  let shortsUrl = videoUrl;
  let reelsUrl = videoUrl;
  try {
    await renderVariant(720, 1280, shortsPath, 'h-th-160');
    shortsUrl = `/outputs/${shortsFile}`;
    ctx.progress(65);

    await renderVariant(720, 900, reelsPath, 'h-th-90');
    reelsUrl = `/outputs/${reelsFile}`;
  } catch (e) {
    ctx.log('Фолбэк на оригинал: ' + e.message);
  }

  ctx.progress(100);
  return {
    summary: `9:16 и 4:5 готовы${hasEndSlide ? ` + слайд ${slideSec}с` : ''}`,
    variants: { shortsUrl, reelsUrl }
  };
};
