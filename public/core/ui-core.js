export const DEFAULT_MUSIC = [
  { label: 'Ambient Chill (PL)', url: '/assets/music/ambient-chill.mp3' },
  { label: 'Upbeat Promo', url: '/assets/music/upbeat-promo.mp3' },
  { label: 'Minimal Synth', url: '/assets/music/minimal-synth.mp3' }
];

export const STATUS_LABELS = {
  draft: 'Szkic',
  working: 'W trakcie',
  processing: 'Przetwarzanie',
  compiling: 'Kompilacja',
  pending_approval: 'Do akceptacji',
  approved_unpublished: 'Zatwierdzone',
  published: 'Opublikowane',
  rework: 'Do poprawy',
  error: 'Błąd',
  needs_attention: 'Wymaga uwagi'
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderStatusBanner(message) {
  const text = String(message ?? '').trim();
  if (!text) return '';
  return `<div class="status-banner" role="status">${escapeHtml(text)}</div>`;
}

export function getEffectiveStatus(session) {
  if (!session || typeof session !== 'object') return 'draft';
  return session.status || session.effectiveStatus || 'draft';
}

export function getStatusLabel(status) {
  return STATUS_LABELS[status] || status || 'Nieznany';
}

export function getStoriesUrl(session) {
  return (
    session?.variants?.stories?.url ||
    session?.storiesUrl ||
    session?.videoUrl ||
    session?.outputUrl ||
    ''
  );
}

export function getFeedUrl(session) {
  return (
    session?.variants?.feed?.url ||
    session?.feedUrl ||
    session?.videoUrl ||
    session?.outputUrl ||
    ''
  );
}

export function hasRenderedVariants(session) {
  return Boolean(session?.variants?.stories?.url || session?.variants?.feed?.url);
}

export function normalizeLayout(layout) {
  const fallback = {
    title: { row: 0, col: 1 },
    price: { row: 1, col: 1 },
    cta: { row: 2, col: 1 }
  };
  if (!layout || typeof layout !== 'object') return fallback;

  const normCell = (cell, def) => {
    const row = Math.max(0, Math.min(2, Number(cell?.row ?? def.row)));
    const col = Math.max(0, Math.min(2, Number(cell?.col ?? def.col)));
    return {
      row: Number.isFinite(row) ? row : def.row,
      col: Number.isFinite(col) ? col : def.col
    };
  };

  return {
    title: normCell(layout.title, fallback.title),
    price: normCell(layout.price, fallback.price),
    cta: normCell(layout.cta, fallback.cta)
  };
}

export function extractTitleTags(title = '') {
  const stopwords = new Set([
    'i', 'w', 'na', 'z', 'do', 'od', 'dla', 'oraz', 'lub', 'czy', 'jak',
    'ten', 'ta', 'to', 'te', 'jest', 'są', 'po', 'przy', 'ze', 'we'
  ]);
  const tokens = String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s#-]+/gu, ' ')
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, '').trim())
    .filter((t) => t.length >= 2 && !stopwords.has(t));

  const phrase = tokens.slice(0, 3).join('');
  const combined = [...tokens, phrase].filter(Boolean);
  return [...new Set(combined)].slice(0, 12);
}

export function buildTags(session, savedDraft = {}) {
  const raw = Array.isArray(savedDraft?.tags)
    ? savedDraft.tags
    : Array.isArray(session?.suggestedTags)
      ? session.suggestedTags
      : String(savedDraft?.keywords || session?.keywords || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

  const normalized = [...new Set(raw.map((t) => String(t).trim()).filter(Boolean))];
  if (normalized.length) return normalized.slice(0, 12);

  const fallbackTitle = savedDraft?.headline ?? session?.headline ?? session?.title ?? '';
  return extractTitleTags(fallbackTitle);
}

export function estimateSearchVolume(title = '') {
  const clean = String(title || '').trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).filter(Boolean).length;
  const base = Math.max(120, clean.length * 45);
  return Math.round(base / Math.max(1, words * 0.7));
}

export function renderGrid3x3(layout, onSelect) {
  const norm = normalizeLayout(layout);
  const cells = [];

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const marks = [];
      if (norm.title.row === r && norm.title.col === c) marks.push('T');
      if (norm.price.row === r && norm.price.col === c) marks.push('C');
      if (norm.cta.row === r && norm.cta.col === c) marks.push('CTA');
      const active = marks.length > 0 ? '1' : '0';
      const label = marks.length ? marks.join('/') : `${r + 1},${c + 1}`;
      cells.push(
        `<button type="button" class="grid-3x3-cell" data-row="${r}" data-col="${c}" data-active="${active}">${escapeHtml(label)}</button>`
      );
    }
  }

  return {
    html: `<div class="grid-3x3">${cells.join('')}</div>`,
    bind(root) {
      root.querySelectorAll('.grid-3x3-cell').forEach((btn) => {
        btn.addEventListener('click', () => {
          const row = Number(btn.dataset.row);
          const col = Number(btn.dataset.col);
          onSelect?.(row, col);
        });
      });
    }
  };
}
