module.exports = async function run(ctx) {
  const { title, keywords, slidesCount, mode } = ctx.task.payload;
  const kw = String(keywords || '').trim();
  const headline = (title || 'Новый пост').trim();
  const count = Math.max(1, Number(slidesCount) || 4);

  ctx.log('Формирую тексты...');
  ctx.progress(50);

  const caption = kw
    ? `${headline} — ${kw}. Сохраняй и делись!`
    : `${headline}. Смотри подробности.`;

  const voiceoverText = kw
    ? `${headline}. Главное: ${kw}.`
    : `${headline}. Смотри короткий разбор.`;

  const slideTexts = Array.from({ length: count }, (_, i) => {
    if (i === 0) return headline;
    if (i === count - 1) return kw ? `Детали: ${kw}` : 'Подробнее в профиле';
    const parts = kw ? kw.split(',').map((s) => s.trim()).filter(Boolean) : [];
    return parts[i - 1] || `Слайд ${i + 1}`;
  });

  ctx.progress(100);
  return {
    summary: mode === 'slideshow' ? `Тексты для ${count} слайдов` : 'Заголовок и описание готовы',
    headline,
    caption,
    voiceoverText,
    slideTexts
  };
};
