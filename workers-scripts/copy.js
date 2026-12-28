async function fetchRelatedKeywords(query) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  try {
    const url = `https://duckduckgo.com/ac/?q=${encodeURIComponent(clean)}&type=list`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4000),
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data?.[1]) ? data[1] : [];
    return list
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 10);
  } catch {
    return [];
  }
}

module.exports = async function run(ctx) {
  const { title, keywords, slidesCount, mode } = ctx.task.payload;
  const headline = String(title || 'Новый пост').trim();
  const count = Math.max(1, Number(slidesCount) || 4);

  ctx.log('Подбираю похожие ключевые слова...');
  ctx.progress(35);

  const userTags = String(keywords || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const remoteTags = await fetchRelatedKeywords(headline);
  const fallbackTags = [
    `${headline} обзор`,
    `${headline} отзывы`,
    `купить ${headline}`,
    `${headline} лайфхаки`,
    'короткое видео',
    'рекомендации'
  ];

  const suggestedTags = [...new Set([...userTags, ...remoteTags, ...fallbackTags])].slice(0, 12);
  const mergedKeywords = (userTags.length ? userTags : suggestedTags.slice(0, 5)).join(', ');

  ctx.log('Формирую варианты текстов и слайдов...');
  ctx.progress(75);

  const caption = `${headline} — ${mergedKeywords}. Сохраняй и делись!`;
  const voiceoverText = `${headline}. Главное: ${mergedKeywords}.`;

  const slideOptions = Array.from({ length: count }, (_, i) => {
    const tagA = suggestedTags[i % suggestedTags.length] || headline;
    const tagB = suggestedTags[(i + 1) % suggestedTags.length] || 'детали';
    const tagC = suggestedTags[(i + 2) % suggestedTags.length] || 'результат';

    if (i === 0) {
      return [
        headline,
        `${headline} — смотри за 5 секунд`,
        `Почему выбирают: ${tagA}`,
        `Разбор: ${tagB}`
      ];
    }
    return [
      `${tagA}`,
      `Фишка: ${tagB}`,
      `Для кого: ${tagC}`,
      `Сохрани, чтобы не потерять`
    ];
  });

  const slideTexts = slideOptions.map((opts) => opts[0]);

  ctx.progress(100);
  return {
    summary: mode === 'slideshow'
      ? `Теги (${suggestedTags.length}) и тексты для ${count} слайдов готовы`
      : `Теги (${suggestedTags.length}) и текст готовы`,
    headline,
    caption,
    keywords: mergedKeywords,
    suggestedTags,
    voiceoverText,
    slideOptions,
    slideTexts
  };
};
