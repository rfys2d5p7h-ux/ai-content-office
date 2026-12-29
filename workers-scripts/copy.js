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
    return list
      .map((item) => String(item || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 16);
  } catch {
    return [];
  }
}

function uniqueCaseInsensitive(items, limit) {
  const seen = new Set();
  const out = [];
  for (const raw of items) {
    const val = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
    if (limit && out.length >= limit) break;
  }
  return out;
}

module.exports = async function run(ctx) {
  const { title, keywords, slidesCount, mode } = ctx.task.payload || {};
  const headline = String(title || 'Nowy post').replace(/\s+/g, ' ').trim() || 'Nowy post';
  const count = Math.max(1, Math.min(20, Number(slidesCount) || 4));

  ctx.log('Dobieram słowa kluczowe i nagłówki (PL)...');
  ctx.progress(35);

  const userTags = uniqueCaseInsensitive(
    String(keywords || '').split(','),
    12
  );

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

  const suggestedTags = uniqueCaseInsensitive(
    [...userTags, ...remoteTags, ...templates],
    24
  );
  const mergedKeywords = (userTags.length ? userTags : suggestedTags.slice(0, 6)).join(', ');

  const headlineOptions = uniqueCaseInsensitive(
    [
      headline,
      `${headline}: szybki test w 10 sekund`,
      `Czy warto kupić ${headline}?`,
      `3 powody, dla których warto sprawdzić ${headline}`,
      `${headline} — co warto wiedzieć`,
      `W skrócie: ${headline}`
    ],
    6
  );

  const caption = `${headline} — ${mergedKeywords}. Zapisz i udostępnij!`;
  const voiceoverText = `${headline}. Najważniejsze: ${mergedKeywords}.`;

  const slideOptions = Array.from({ length: count }, (_, i) => {
    const t1 = suggestedTags[i % Math.max(1, suggestedTags.length)] || headline;
    const t2 = suggestedTags[(i + 3) % Math.max(1, suggestedTags.length)] || 'szczegóły';
    const t3 = suggestedTags[(i + 7) % Math.max(1, suggestedTags.length)] || 'efekt';
    return i === 0
      ? uniqueCaseInsensitive([headline, `${headline} — zobacz`, `Test: ${t1}`, `Fakt: ${t2}`], 4)
      : uniqueCaseInsensitive([t1, `Atut: ${t2}`, `Dla kogo: ${t3}`, 'Zapisz na później'], 4);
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
