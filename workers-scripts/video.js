module.exports = async function run(ctx) {
  const {
    fileName,
    videoUrl,
    headline,
    caption,
    voiceoverText,
    voicePreset = 'pl_female',
    subtitles,
    voiceover,
    muteOriginalAudio = false,
    musicEnabled = true,
    musicUrl = null,
    price = '',
    endSlideFile = null,
    endSlideSec = 4,
    endSlideText = '',
    endSlideLayout = null
  } = ctx.task?.payload || {};

  const inputPath = ctx.tools.path.join(ctx.tools.uploadsDir, fileName);
  const stamp = Date.now();
  const base = String(fileName || 'video').replace(/\.[^.]+$/, '');
  const shortsFile = `${base}-shorts-${stamp}.mp4`;
  const reelsFile = `${base}-reels-${stamp}.mp4`;
  const shortsPath = ctx.tools.path.join(ctx.tools.outputsDir, shortsFile);
  const reelsPath = ctx.tools.path.join(ctx.tools.outputsDir, reelsFile);

  ctx.log('Renderuję wideo (9:16 i 4:5)...');
  ctx.progress(20);

  const tempFiles = [];
  let voicePath = null;
  if (voiceover) {
    const candidate = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-voice.wav`);
    try {
      await ctx.tools.synthesizeSpeech(
        voiceoverText || headline || caption || 'Nowa reklama',
        candidate,
        voicePreset
      );
      if (ctx.tools.fs.existsSync(candidate)) {
        voicePath = candidate;
        tempFiles.push(candidate);
      }
    } catch {}
  }

  const fontFile = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
  const hasFont = ctx.tools.fs.existsSync(fontFile);
  const esc = (p) => String(p).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  const writeTxt = (tag, text) => {
    const p = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-${tag}.txt`);
    ctx.tools.fs.writeFileSync(p, String(text || '').slice(0, 180), 'utf8');
    tempFiles.push(p);
    return esc(p);
  };

  const layout = endSlideLayout || {
    title: { row: 0, col: 1 },
    price: { row: 1, col: 1 },
    cta: { row: 2, col: 1 }
  };

  function gridExpr(pos) {
    const r = Math.max(0, Math.min(2, Number(pos?.row ?? 1)));
    const c = Math.max(0, Math.min(2, Number(pos?.col ?? 1)));
    const x = c === 0 ? '40' : c === 2 ? 'w-text_w-40' : '(w-text_w)/2';
    const y = r === 0 ? '90' : r === 2 ? 'h-th-110' : '(h-text_h)/2';
    return { x, y };
  }

  const hasEndSlide = Boolean(
    endSlideFile &&
      ctx.tools.fs.existsSync(ctx.tools.path.join(ctx.tools.uploadsDir, endSlideFile))
  );
  const slideSec = Math.max(1, Math.min(15, Number(endSlideSec) || 4));

  const effectiveMusicUrl = musicEnabled === false ? null : musicUrl;
  const musicFile = effectiveMusicUrl
    ? ctx.tools.path.join(ctx.tools.root, effectiveMusicUrl.replace(/^\//, ''))
    : null;
  const hasMusic = Boolean(musicFile && ctx.tools.fs.existsSync(musicFile));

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
    tempFiles.push(mainFile);

    const mainArgs = ['-y', '-i', inputPath];
    const filters = [`[0:v]${vf}[v]`];
    const audioTracks = [];

    if (!muteOriginalAudio) {
      filters.push('[0:a]volume=1.0[oa]');
      audioTracks.push('[oa]');
    }

    if (voicePath) {
      const idx = mainArgs.length / 2;
      mainArgs.push('-i', voicePath);
      filters.push(`[${idx}:a]volume=1.15[va]`);
      audioTracks.push('[va]');
    }

    if (hasMusic) {
      const idx = mainArgs.length / 2;
      mainArgs.push('-stream_loop', '-1', '-i', musicFile);
      filters.push(`[${idx}:a]volume=${voicePath ? '0.22' : '0.45'}[ma]`);
      audioTracks.push('[ma]');
    }

    if (audioTracks.length > 1) {
      filters.push(`${audioTracks.join('')}amix=inputs=${audioTracks.length}:duration=first:dropout_transition=2,volume=1.15[aout]`);
      mainArgs.push(
        '-filter_complex', filters.join(';'),
        '-map', '[v]', '-map', '[aout]',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28',
        '-c:a', 'aac', '-shortest', mainFile
      );
    } else if (audioTracks.length === 1) {
      mainArgs.push(
        '-filter_complex', filters.join(';'),
        '-map', '[v]', '-map', audioTracks[0],
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28',
        '-c:a', 'aac', '-shortest', mainFile
      );
    } else {
      mainArgs.push(
        '-vf', vf,
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28',
        '-an', mainFile
      );
    }
    await ctx.tools.execFFmpeg(mainArgs);

    if (!hasEndSlide) {
      ctx.tools.fs.copyFileSync(mainFile, outPath);
      return;
    }

    const endPath = ctx.tools.path.join(ctx.tools.uploadsDir, endSlideFile);
    const endClip = ctx.tools.path.join(ctx.tools.outputsDir, `${base}-${stamp}-${w}x${h}-end.mp4`);
    tempFiles.push(endClip);

    const endFilters = [
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p`
    ];
    let endVLabel = '0:v';
    if (hasFont) {
      const chains = [];
      if (headline) {
        const p = gridExpr(layout.title);
        chains.push(`drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}et`, headline)}':fontcolor=white:fontsize=38:box=1:boxcolor=black@0.8:boxborderw=12:x=${p.x}:y=${p.y}`);
      }
      if (price) {
        const p = gridExpr(layout.price);
        chains.push(`drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}ep`, `Cena: ${price}`)}':fontcolor=yellow:fontsize=42:box=1:boxcolor=black@0.85:boxborderw=14:x=${p.x}:y=${p.y}`);
      }
      if (endSlideText) {
        const p = gridExpr(layout.cta);
        chains.push(`drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}ec`, endSlideText)}':fontcolor=white:fontsize=32:box=1:boxcolor=black@0.8:boxborderw=12:x=${p.x}:y=${p.y}`);
      }
      endFilters[0] = chains.length ? `${endFilters[0]},${chains.join(',')}[ev]` : `${endFilters[0]}[ev]`;
      endVLabel = '[ev]';
    }

    const endAudioArgs = hasMusic
      ? ['-stream_loop', '-1', '-i', musicFile]
      : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'];

    const endCmd = [
      '-y', '-loop', '1', '-t', String(slideSec), '-i', endPath,
      ...endAudioArgs, '-t', String(slideSec)
    ];
    if (endVLabel !== '0:v') {
      endCmd.push('-filter_complex', endFilters.join(';'), '-map', endVLabel);
    } else {
      endCmd.push('-map', '0:v');
    }
    endCmd.push('-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', endClip);
    await ctx.tools.execFFmpeg(endCmd);

    await ctx.tools.execFFmpeg([
      '-y', '-i', mainFile, '-i', endClip,
      '-filter_complex', '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]',
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', outPath
    ]);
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
    ctx.log('Fallback na oryginał: ' + e.message);
  } finally {
    tempFiles.forEach((f) => {
      try { ctx.tools.fs.unlinkSync(f); } catch {}
    });
  }

  ctx.progress(100);
  return {
    summary: `9:16 i 4:5 gotowe${hasEndSlide ? ` + slajd ${slideSec}s` : ''}`,
    variants: { shortsUrl, reelsUrl }
  };
};
