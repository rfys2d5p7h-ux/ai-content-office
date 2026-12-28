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
    return list.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 16);
  } catch {
    return [];
  }
}

module.exports = async function run(ctx) {
  const { title, keywords, slidesCount, mode } = ctx.task.payload;
  const headline = String(title || 'Новый пост').trim();
  const count = Math.max(1, Number(slidesCount) || 4);

  ctx.log('Подбираю расширенный список ключевых слов и заголовков...');
  ctx.progress(35);

  const userTags = String(keywords || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const remoteTags = await fetchRelatedKeywords(headline);
  const templates = [
    `${headline} обзор`, `${headline} отзывы`, `купить ${headline}`, `${headline} цена`,
    `${headline} лайфхаки`, `${headline} сравнение`, `${headline} плюсы и минусы`,
    `${headline} как выбрать`, `${headline} новинка`, `${headline} 2026`,
    'короткое видео', 'рекомендации', 'тренды', 'топ покупок', 'разбор', 'советы'
  ];

  const suggestedTags = [...new Set([...userTags, ...remoteTags, ...templates])].slice(0, 24);
  const mergedKeywords = (userTags.length ? userTags : suggestedTags.slice(0, 6)).join(', ');

  const headlineOptions = [...new Set([
    headline,
    `${headline}: честный разбор за 10 секунд`,
    `Стоит ли брать ${headline}?`,
    `3 причины обратить внимание на ${headline}`,
    `${headline} — что скрывают в описании`,
    `Коротко о главном: ${headline}`
  ])];

  const caption = `${headline} — ${mergedKeywords}. Сохраняй и делись!`;
  const voiceoverText = `${headline}. Главное: ${mergedKeywords}.`;

  const slideOptions = Array.from({ length: count }, (_, i) => {
    const t1 = suggestedTags[i % suggestedTags.length] || headline;
    const t2 = suggestedTags[(i + 3) % suggestedTags.length] || 'детали';
    const t3 = suggestedTags[(i + 7) % suggestedTags.length] || 'результат';
    return i === 0
      ? [headline, `${headline} — смотри`, `Тест: ${t1}`, `Факт: ${t2}`]
      : [t1, `Фишка: ${t2}`, `Для кого: ${t3}`, 'Сохрани, чтобы не потерять'];
  });

  ctx.progress(100);
  return {
    summary: mode === 'slideshow'
      ? `Тегов: ${suggestedTags.length}, заголовков: ${headlineOptions.length}`
      : `Тегов: ${suggestedTags.length}, текст готов`,
    headline,
    headlineOptions,
    caption,
    keywords: mergedKeywords,
    suggestedTags,
    voiceoverText,
    slideOptions,
    slideTexts: slideOptions.map((o) => o[0])
  };
};
