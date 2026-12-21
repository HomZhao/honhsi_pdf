import {
  MAX_TITLE_LENGTH,
  MAX_ZOOM_PERCENT,
  MIN_ZOOM_PERCENT,
  type ReaderView,
  type ZoomMode,
} from '../shared/protocol';

export const ZOOM_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400] as const;
export const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200, 300, 400] as const;
export const AUTO_TITLE_LENGTH = 46;

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundZoom(percent: number): number {
  return Math.round(clampNumber(percent, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT) * 10) / 10;
}

export function clampPageValue(value: number, total: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  return clampNumber(Math.trunc(value), 1, Math.max(1, total));
}

/** Next zoom level in the fixed ladder, relative to the current effective percentage. */
export function nextZoomPercent(current: number, direction: 'in' | 'out'): number {
  const safeCurrent = clampNumber(current, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT);
  if (direction === 'in') {
    return ZOOM_STEPS.find((step) => step > safeCurrent + 0.5) ?? MAX_ZOOM_PERCENT;
  }
  const lower = [...ZOOM_STEPS].reverse().find((step) => step < safeCurrent - 0.5);
  return lower ?? MIN_ZOOM_PERCENT;
}

export function formatZoomPercent(percent: number): string {
  return `${Math.round(percent)}%`;
}

export function zoomModeLabel(mode: ZoomMode, percent: number): string {
  if (mode === 'fit-width') {
    return '适合宽度';
  }
  if (mode === 'fit-page') {
    return '适合页面';
  }
  return formatZoomPercent(percent);
}

export function formatReaderViewLabel(view: Pick<ReaderView, 'zoomMode' | 'zoomPercent'>): string {
  return zoomModeLabel(view.zoomMode, view.zoomPercent);
}

export function formatBookmarkDate(timestamp: number, now = Date.now()): string {
  const diff = Math.max(0, now - timestamp);
  const minute = 60_000;
  const hour = 60 * minute;
  if (diff < minute) {
    return '刚刚收藏';
  }
  if (diff < hour) {
    return `${Math.floor(diff / minute)} 分钟前收藏`;
  }
  const date = new Date(timestamp);
  const current = new Date(now);
  const pad = (value: number): string => String(value).padStart(2, '0');
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate();
  if (sameDay) {
    return `今天 ${clock} 收藏`;
  }
  const yesterday = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${clock} 收藏`;
  }
  if (date.getFullYear() === current.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日收藏`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日收藏`;
}

export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
}

interface TextLine {
  y: number;
  fontSize: number;
  items: Array<{ x: number; str: string }>;
}

/**
 * Heuristically picks a meaningful title from the first lines of a page: the topmost line
 * with the largest font usually is the chapter/section heading or document title.
 */
export function deriveTitleFromTextItems(items: readonly PdfTextItemLike[]): string {
  const lines: TextLine[] = [];
  let scanned = 0;

  for (const item of items) {
    if (scanned >= 60 || lines.length >= 10) {
      break;
    }
    const text = typeof item.str === 'string' ? item.str.replace(/\s+/g, ' ').trim() : '';
    if (!text || !Array.isArray(item.transform) || item.transform.length < 6) {
      continue;
    }
    const t = item.transform;
    const x = t[4] ?? 0;
    const y = t[5] ?? 0;
    if (![x, y].every(Number.isFinite)) {
      continue;
    }
    const c = t[2] ?? 0;
    const d = t[3] ?? 0;
    const a = t[0] ?? 0;
    const b = t[1] ?? 0;
    const fontSize = Math.max(Math.hypot(c, d), Math.hypot(a, b), 1);
    scanned += 1;

    const existing = lines.find((line) => Math.abs(line.y - y) <= Math.max(2, fontSize * 0.45));
    if (existing) {
      existing.items.push({ x, str: text });
      existing.fontSize = Math.max(existing.fontSize, fontSize);
      existing.y = (existing.y + y) / 2;
    } else {
      lines.push({ y, fontSize, items: [{ x, str: text }] });
    }
  }

  if (lines.length === 0) {
    return '';
  }
  // PDF text matrices grow upward, so the largest y values are the visual top of the page.
  lines.sort((a, b) => b.y - a.y);
  const candidates = lines
    .map((line) => ({
      ...line,
      text: joinLineItems(line.items),
    }))
    .filter((line) => line.text.length >= 2);
  if (candidates.length === 0) {
    return '';
  }
  const maxFont = Math.max(...candidates.slice(0, 7).map((line) => line.fontSize));
  const winner =
    candidates.slice(0, 7).find((line) => line.fontSize >= maxFont * 0.94) ?? candidates[0]!;
  return Array.from(winner.text).slice(0, AUTO_TITLE_LENGTH).join('').trim();
}

function joinLineItems(items: Array<{ x: number; str: string }>): string {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let result = '';
  for (const item of sorted) {
    const previous = result.at(-1);
    const next = item.str[0];
    if (
      previous &&
      next &&
      /[A-Za-z0-9]/.test(previous) &&
      /[A-Za-z0-9]/.test(next) &&
      !result.endsWith(' ')
    ) {
      result += ' ';
    }
    result += item.str;
  }
  return result.replace(/\s+/g, ' ').trim();
}

export function truncateTitle(raw: string, max = MAX_TITLE_LENGTH): string {
  return Array.from(raw.replace(/\s+/g, ' ').trim()).slice(0, max).join('');
}
