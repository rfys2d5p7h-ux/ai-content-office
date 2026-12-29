async function fetchRelatedKeywords(query) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  try {
    const url = `https://duckduckgo.com/ac/?q=${encodeURIComponent(clean)}&kl=pl-pl&type=list`;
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
  const headline = String(title || 'Nowy post').trim();
  const count = Math.max(1, Number(slidesCount) || 4);

  ctx.log('Dobieram słowa kluczowe i nagłówki (PL)...');
  ctx.progress(35);

  const userTags = String(keywords || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const remoteTags = await fetchRelatedKeywords(headline);
  const templates = [
    `${headline} opinie`,
    `${headline} recenzja`,
    `kup ${headline}`,
    `${headline} cena`,
    `${headline} promocja`,
    `${headline} porównanie`,
    `${headline} zalety i wady`,
    `${headline} jak wybrać`,
    `${headline} nowość`,
    `${headline} 2026`,
    'krótkie wideo',
    'polecane',
    'trendy',
    'top zakupy',
    'okazja',
    'poradnik'
  ];

  const suggestedTags = [...new Set([...userTags, ...remoteTags, ...templates])].slice(0, 24);
  const mergedKeywords = (userTags.length ? userTags : suggestedTags.slice(0, 6)).join(', ');

  const headlineOptions = [
    ...new Set([
      headline,
      `${headline}: szybki test w 10 sekund`,
      `Czy warto kupić ${headline}?`,
      `3 powody, dla których warto sprawdzić ${headline}`,
      `${headline} — co warto wiedzieć`,
      `W skrócie: ${headline}`
    ])
  ];

  const caption = `${headline} — ${mergedKeywords}. Zapisz i udostępnij!`;
  const voiceoverText = `${headline}. Najważniejsze: ${mergedKeywords}.`;

  const slideOptions = Array.from({ length: count }, (_, i) => {
    const t1 = suggestedTags[i % suggestedTags.length] || headline;
    const t2 = suggestedTags[(i + 3) % suggestedTags.length] || 'szczegóły';
    const t3 = suggestedTags[(i + 7) % suggestedTags.length] || 'efekt';
    return i === 0
      ? [headline, `${headline} — zobacz`, `Test: ${t1}`, `Fakt: ${t2}`]
      : [t1, `Atut: ${t2}`, `Dla kogo: ${t3}`, 'Zapisz na później'];
  });

  ctx.progress(100);
  return {
    summary:
      mode === 'slideshow'
        ? `Tagi: ${suggestedTags.length}, nagłówki: ${headlineOptions.length}`
        : `Tagi: ${suggestedTags.length}, tekst gotowy`,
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
