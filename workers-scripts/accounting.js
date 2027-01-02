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

  const amountMatch = src.match(/(?:RAZEM|BRUTTO|TOTAL|DO ZAPÅATY)[^0-9]{0,12}(\d[\d\s.,]{1,12})/i);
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

module.exports = async function accountingWorker(ctx) {
  const payload = ctx?.task?.payload || {};
  ctx?.log?.('Analiza dokumentÃ³w ksiÄgowych i OCR...');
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
};
