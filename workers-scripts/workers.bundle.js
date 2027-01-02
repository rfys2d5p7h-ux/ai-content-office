const VAT_RATES = [23, 8, 5, 0];

function normalizeNip(raw) {
  return String(raw || '').replace(/[^0-9]/g, '').slice(0, 10);
}

function isValidNip(nip) {
  if (!/^\d{10}$/.test(nip)) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const sum = weights.reduce((acc, w, i) => acc + w * Number(nip[i]), 0);
  return sum % 11 === Number(nip[9]);
}

function parseAmount(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const cleaned = String(value || '')
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function extractFromOcrText(text = '') {
  const src = String(text || '');
  const nipMatch = src.match(/(?:NIP|VAT)[^0-9]{0,10}(\d[\d\s-]{8,13}\d)/i);
  const nip = normalizeNip(nipMatch?.[1] || '');

  const invoiceMatch = src.match(/(?:FV|FA|FAKTURA|NR)[^\w]{0,6}([A-Z0-9/_-]{3,24})/i);
  const number = invoiceMatch?.[1] || '';

  const amountMatch = src.match(/(?:RAZEM|BRUTTO|TOTAL|DO ZAPŁATY|DO ZAPÅATY)[^0-9]{0,12}(\d[\d\s.,]{1,12})/i);
  const gross = parseAmount(amountMatch?.[1], 0);

  const vatMatch = src.match(/\b(23|8|5|0)\s*%/);
  const vatRate = vatMatch ? Number(vatMatch[1]) : 23;

  return { nip, number, gross, vatRate };
}

function calculateVatBreakdown(gross, vatRate) {
  const rate = VAT_RATES.includes(Number(vatRate)) ? Number(vatRate) : 23;
  const grossNum = Math.max(0, Number(gross) || 0);
  const net = Number((grossNum / (1 + rate / 100)).toFixed(2));
  const vat = Number((grossNum - net).toFixed(2));
  return {
    currency: 'PLN',
    vatRate: rate,
    net,
    vat,
    gross: Number(grossNum.toFixed(2))
  };
}

async function accountingWorker(ctx) {
  const payload = ctx?.task?.payload || {};
  ctx?.log?.('Analiza dokumentów księgowych i OCR...');
  ctx?.progress?.(35);

  const rawInvoices = Array.isArray(payload.invoices) ? payload.invoices : [];
  const parsed = rawInvoices.map((inv, idx) => {
    const ocr = extractFromOcrText(inv.ocrText || inv.rawText || '');
    const nip = normalizeNip(inv.nip || ocr.nip);
    const gross = parseAmount(inv.gross ?? inv.amount ?? ocr.gross, 0);
    const vatRate = VAT_RATES.includes(Number(inv.vatRate)) ? Number(inv.vatRate) : ocr.vatRate;
    const calc = calculateVatBreakdown(gross, vatRate);
    const nipValid = isValidNip(nip);

    return {
      id: inv.id || `inv-${idx + 1}`,
      number: inv.number || ocr.number || `FV/${idx + 1}`,
      vendor: inv.vendor || 'Kontrahent',
      nip,
      nipValid,
      issueDate: inv.issueDate || new Date().toISOString().slice(0, 10),
      status: nipValid && gross > 0 ? 'verified' : 'needs_attention',
      ...calc
    };
  });

  ctx?.progress?.(80);

  const totals = parsed.reduce(
    (acc, item) => {
      acc.net += item.net;
      acc.vat += item.vat;
      acc.gross += item.gross;
      if (item.status === 'needs_attention') acc.warnings += 1;
      return acc;
    },
    { net: 0, vat: 0, gross: 0, warnings: 0 }
  );

  const summary = `Faktury: ${parsed.length}, brutto: ${totals.gross.toFixed(2)} PLN, uwagi: ${totals.warnings}`;
  ctx?.progress?.(100);

  return {
    summary,
    invoices: parsed,
    totals: {
      net: Number(totals.net.toFixed(2)),
      vat: Number(totals.vat.toFixed(2)),
      gross: Number(totals.gross.toFixed(2)),
      warnings: totals.warnings
    }
  };
}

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

async function keywordsWorker(ctx) {
  const { title, keywords, slidesCount, mode } = ctx?.task?.payload || {};
  const headline = String(title || 'Nowy post').replace(/\s+/g, ' ').trim() || 'Nowy post';
  const count = Math.max(1, Math.min(20, Number(slidesCount) || 4));

  ctx?.log?.('Dobieram słowa kluczowe i nagłówki (PL)...');
  ctx?.progress?.(35);

  const userTags = uniqueCaseInsensitive(String(keywords || '').split(','), 12);
  const remoteTags = await fetchRelatedKeywords(headline);
  const templates = [
    `${headline} opinie`, `${headline} recenzja`, `kup ${headline}`, `${headline} cena`,
    `${headline} promocja`, `${headline} porównanie`, `${headline} zalety i wady`,
    `${headline} jak wybrać`, `${headline} nowość`, `${headline} 2026`,
    'krótkie wideo', 'polecane', 'trendy', 'top zakupy', 'okazja', 'poradnik'
  ];

  const suggestedTags = uniqueCaseInsensitive([...userTags, ...remoteTags, ...templates], 24);
  const mergedKeywords = (userTags.length ? userTags : suggestedTags.slice(0, 6)).join(', ');

  const headlineOptions = uniqueCaseInsensitive([
    headline,
    `${headline}: szybki test w 10 sekund`,
    `Czy warto kupić ${headline}?`,
    `3 powody, dla których warto sprawdzić ${headline}`,
    `${headline} — co warto wiedzieć`,
    `W skrócie: ${headline}`
  ], 6);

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

  ctx?.progress?.(100);
  return {
    summary: mode === 'slideshow'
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
}

async function genericTaskWorker(ctx) {
  const payload = ctx?.task?.payload || {};
  ctx?.log?.('Выполняю произвольную задачу...');
  ctx?.progress?.(100);
  return {
    summary: `Задача «${ctx?.task?.title || 'Zadanie'}» выполнена`,
    echo: payload.note || payload
  };
}

async function campaignWorker(ctx) {
  const payload = ctx?.task?.payload || {};
  ctx?.log?.('Запускаю кампанию и публикацию...');
  ctx?.progress?.(100);
  return { summary: `Кампания поставлена (${payload.publishAt || 'сейчас'})` };
}

const WORKERS = {
  accounting: accountingWorker,
  keywords: keywordsWorker,
  generic: genericTaskWorker,
  campaign: campaignWorker
};

function resolveWorker(ctx) {
  const task = ctx?.task || {};
  const payload = task.payload || {};
  const key = String(task.worker || task.type || payload.worker || '').toLowerCase();

  if (WORKERS[key]) return WORKERS[key];
  if (Array.isArray(payload.invoices)) return accountingWorker;
  if (payload.publishAt !== undefined) return campaignWorker;
  if (payload.title || payload.keywords || payload.slidesCount || payload.mode === 'slideshow') {
    return keywordsWorker;
  }
  return genericTaskWorker;
}

async function run(ctx) {
  const worker = resolveWorker(ctx);
  return worker(ctx);
}

module.exports = run;
module.exports.run = run;
module.exports.workers = WORKERS;
module.exports.accountingWorker = accountingWorker;
module.exports.keywordsWorker = keywordsWorker;
module.exports.genericTaskWorker = genericTaskWorker;
module.exports.campaignWorker = campaignWorker;
