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
      if (ctx.tools.fs.existsSync(candidate) && ctx.tools.fs.statSync(candidate).size > 200) {
        voicePath = candidate;
        tempFiles.push(candidate);
      } else {
        ctx.log('Uwaga: plik lektora jest pusty lub nie powstał.');
      }
    } catch (e) {
      ctx.log(`Błąd syntezy lektora (TTS): ${e.message}`);
    }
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

  function resolveMusicFile(url) {
    if (!url) return null;
    const baseName = ctx.tools.path.basename(String(url));
    const cleanRel = String(url).replace(/^\/+/, '');
    const candidates = [
      ctx.tools.musicDir && ctx.tools.path.join(ctx.tools.musicDir, baseName),
      ctx.tools.path.join(ctx.tools.root, cleanRel),
      ctx.tools.path.join(ctx.tools.root, 'public', cleanRel),
      ctx.tools.path.join(ctx.tools.outputsDir, baseName)
    ].filter(Boolean);
    return candidates.find((p) => ctx.tools.fs.existsSync(p)) || null;
  }

  const effectiveMusicUrl = musicEnabled === false ? null : musicUrl;
  const musicFile = effectiveMusicUrl ? resolveMusicFile(effectiveMusicUrl) : null;
  const hasMusic = Boolean(musicFile);

  if (musicEnabled && !hasMusic) {
    ctx.log(`Uwaga: nie znaleziono pliku muzyki (${effectiveMusicUrl || 'brak'})`);
  }

  async function hasInputAudio(filePath) {
    if (typeof ctx.tools.execFFprobe === 'function') {
      try {
        const out = await ctx.tools.execFFprobe([
          '-v', 'error',
          '-select_streams', 'a:0',
          '-show_entries', 'stream=codec_type',
          '-of', 'csv=p=0',
          filePath
        ]);
        return String(out || '').trim().includes('audio');
      } catch {}
    }
    return true;
  }

  const origHasAudio = !muteOriginalAudio && (await hasInputAudio(inputPath));

  async function runMainRender(w, h, outPath, bottomY, includeOriginalAudio) {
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
    let inputIndex = 1;

    if (includeOriginalAudio) {
      const origVol = voicePath ? '0.25' : '1.0';
      filters.push(`[0:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=${origVol}[oa]`);
      audioTracks.push('[oa]');
    }

    if (voicePath) {
      mainArgs.push('-i', voicePath);
      filters.push(`[${inputIndex}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=2.2[va]`);
      audioTracks.push('[va]');
      inputIndex += 1;
    }

    if (hasMusic) {
      mainArgs.push('-stream_loop', '-1', '-i', musicFile);
      const musicVol = voicePath ? '0.14' : '0.45';
      filters.push(`[${inputIndex}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=${musicVol}[ma]`);
      audioTracks.push('[ma]');
      inputIndex += 1;
    }

    if (audioTracks.length > 1) {
      const weights = audioTracks.map((t) => (t === '[va]' ? '3' : '1')).join(' ');
      filters.push(
        `${audioTracks.join('')}amix=inputs=${audioTracks.length}:duration=first:weights=${weights}:dropout_transition=2,volume=1.6[aout]`
      );
      mainArgs.push(
        '-filter_complex', filters.join(';'),
        '-map', '[v]', '-map', '[aout]',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28',
        '-c:a', 'aac', '-b:a', '192k', '-shortest', mainFile
      );
    } else if (audioTracks.length === 1) {
      mainArgs.push(
        '-filter_complex', filters.join(';'),
        '-map', '[v]', '-map', audioTracks[0],
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28',
        '-c:a', 'aac', '-b:a', '192k', '-shortest', mainFile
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

    const endChains = [
      `[0:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p`
    ];
    if (hasFont) {
      const draws = [];
      if (headline) {
        const p = gridExpr(layout.title);
        draws.push(`drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}et`, headline)}':fontcolor=white:fontsize=38:box=1:boxcolor=black@0.8:boxborderw=12:x=${p.x}:y=${p.y}`);
      }
      if (price) {
        const p = gridExpr(layout.price);
        draws.push(`drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}ep`, `Cena: ${price}`)}':fontcolor=yellow:fontsize=42:box=1:boxcolor=black@0.85:boxborderw=14:x=${p.x}:y=${p.y}`);
      }
      if (endSlideText) {
        const p = gridExpr(layout.cta);
        draws.push(`drawtext=fontfile='${esc(fontFile)}':textfile='${writeTxt(`${w}ec`, endSlideText)}':fontcolor=white:fontsize=32:box=1:boxcolor=black@0.8:boxborderw=12:x=${p.x}:y=${p.y}`);
      }
      if (draws.length) {
        endChains[0] = `${endChains[0]},${draws.join(',')}`;
      }
    }
    endChains[0] = `${endChains[0]}[ev]`;

    const endAudioArgs = hasMusic
      ? ['-stream_loop', '-1', '-i', musicFile]
      : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'];

    const endFilters = [
      ...endChains,
      '[1:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[ea]'
    ];

    await ctx.tools.execFFmpeg([
      '-y', '-loop', '1', '-t', String(slideSec), '-i', endPath,
      ...endAudioArgs, '-t', String(slideSec),
      '-filter_complex', endFilters.join(';'),
      '-map', '[ev]', '-map', '[ea]',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-b:a', '128k', '-shortest',
      endClip
    ]);

    const mainHasAudio = includeOriginalAudio || Boolean(voicePath) || hasMusic;
    if (mainHasAudio) {
      await ctx.tools.execFFmpeg([
        '-y', '-i', mainFile, '-i', endClip,
        '-filter_complex', '[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]',
        '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-b:a', '128k', outPath
      ]);
    } else {
      await ctx.tools.execFFmpeg([
        '-y', '-i', mainFile, '-i', endClip,
        '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
        '-map', '[v]', '-an',
        '-c:v', 'libx264', '-preset', 'ultrafast', outPath
      ]);
    }
  }

  async function renderVariant(w, h, outPath, bottomY) {
    try {
      await runMainRender(w, h, outPath, bottomY, origHasAudio);
    } catch (e) {
      if (origHasAudio) {
        ctx.log('Retry bez oryginalnego audio: ' + e.message);
        await runMainRender(w, h, outPath, bottomY, false);
      } else {
        throw e;
      }
    }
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
    ctx.log('Błąd renderu FFmpeg: ' + e.message);
    throw e;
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
