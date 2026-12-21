/**
 * One-click table of contents generation.
 *
 * PDFs do not carry semantic headings, so the generator looks at the typography that is
 * actually available in the text layer: lines set noticeably larger than the body text
 * are treated as headings, grouped by size into hierarchy levels, and consecutive lines of
 * the same heading block are joined back together. When a document has no visible heading
 * hierarchy the reader falls back to the user's bookmarks or to one title per page.
 *
 * This module is pure (no DOM or Node.js globals) so both the extension host and the
 * webview can validate generated outlines, and the heuristics can be unit tested.
 */
import {
  MAX_TITLE_LENGTH,
  OUTLINE_SOURCES,
  type Bookmark,
  type GeneratedOutline,
  type OutlineEntry,
  type OutlineSource,
} from './protocol';

export interface OutlineTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
}

export interface OutlinePageText {
  /** 1-based page number. */
  page: number;
  items: readonly OutlineTextItemLike[];
}

export interface DetectOutlineOptions {
  /** Used as a flat table of contents when no typographic headings can be found. */
  bookmarks?: readonly Bookmark[];
}

export const MAX_OUTLINE_ENTRIES = 500;
export const MAX_OUTLINE_DEPTH = 4;
export const MAX_STORED_OUTLINE_DEPTH = 12;
export const MAX_STORED_OUTLINE_ENTRIES = 2000;

const MAX_PAGE = 1_000_000;
const MAX_ITEMS_PER_PAGE = 6000;
const HEADING_SCALE = 1.2;
const HEADING_MIN_EXTRA = 2;
/** Adjacent heading sizes within this ratio belong to the same hierarchy level. */
const HIERARCHY_RATIO = 1.3;
/** A wrapped heading keeps its lines at most this far apart (in font sizes). */
const WRAP_GAP_RATIO = 1.45;

const LETTER_PATTERN = /\p{L}/u;

interface RawItem {
  x: number;
  end: number;
  y: number;
  size: number;
  str: string;
}

interface ExtractedLine {
  page: number;
  x: number;
  end: number;
  y: number;
  /** Font size that owns most of the characters on this line (ignores drop caps). */
  size: number;
  text: string;
}

interface Candidate {
  line: ExtractedLine;
  lineIndex: number;
  depth: number;
}

interface HeadingBlock {
  page: number;
  depth: number;
  text: string;
  lastIndex: number;
  lastY: number;
  lastSize: number;
  lastX: number;
  lastEnd: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isOutlineSource(value: unknown): value is OutlineSource {
  return typeof value === 'string' && (OUTLINE_SOURCES as readonly string[]).includes(value);
}

function truncate(raw: string, max: number): string {
  return Array.from(raw).slice(0, max).join('').trim();
}

function normalizeTitle(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  return truncate(text, MAX_TITLE_LENGTH);
}

function joinLineItems(items: ReadonlyArray<{ x: number; str: string }>): string {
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

function dominantSize(items: readonly RawItem[]): number {
  const weights = new Map<number, number>();
  for (const item of items) {
    const bucket = Math.round(item.size * 2) / 2;
    const weight = item.str.replace(/\s+/g, '').length;
    weights.set(bucket, (weights.get(bucket) ?? 0) + weight);
  }
  let best = 0;
  let bestWeight = -1;
  for (const [size, weight] of weights) {
    if (weight > bestWeight || (weight === bestWeight && size > best)) {
      best = size;
      bestWeight = weight;
    }
  }
  return best;
}

/**
 * Turns the text items of one page into visual lines. Items that share a baseline but are
 * separated by a large horizontal gap (for example two newspaper columns, or a running
 * header with its page number) become separate lines.
 */
function collectPageLines(page: number, items: readonly OutlineTextItemLike[]): ExtractedLine[] {
  const raw: RawItem[] = [];
  let scanned = 0;
  for (const item of items) {
    if (scanned >= MAX_ITEMS_PER_PAGE) {
      break;
    }
    const text = typeof item.str === 'string' ? item.str.replace(/\s+/g, ' ').trim() : '';
    if (!text) {
      continue;
    }
    const transform = item.transform;
    if (!Array.isArray(transform) || transform.length < 6) {
      continue;
    }
    const [a, b, c, d, x, y] = transform.slice(0, 6).map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    if (![a, b, c, d, x, y].every(Number.isFinite)) {
      continue;
    }
    scanned += 1;
    const size = Math.max(Math.hypot(c, d), Math.hypot(a, b), 1);
    const measured =
      typeof item.width === 'number' && Number.isFinite(item.width) && item.width > 0
        ? item.width
        : Array.from(text).length * size * 0.55;
    raw.push({ x, end: x + measured, y, size, str: text });
  }
  if (raw.length === 0) {
    return [];
  }
  raw.sort((left, right) => right.y - left.y || left.x - right.x);

  const baselineGroups: RawItem[][] = [];
  for (const item of raw) {
    let target: RawItem[] | undefined;
    for (let index = baselineGroups.length - 1; index >= Math.max(0, baselineGroups.length - 4); index -= 1) {
      const group = baselineGroups[index]!;
      const reference = group[0]!;
      // Use the median size (not the largest) so an oversized decorative glyph cannot
      // swallow several neighbouring text lines into its baseline group.
      const typical = medianSize(group);
      const tolerance = Math.max(1.5, Math.min(typical, item.size) * 0.45 + 1.5);
      if (Math.abs(reference.y - item.y) <= tolerance) {
        target = group;
        break;
      }
    }
    if (target) {
      target.push(item);
    } else {
      baselineGroups.push([item]);
    }
  }

  const lines: ExtractedLine[] = [];
  for (const group of baselineGroups) {
    group.sort((left, right) => left.x - right.x);
    let segment: RawItem[] = [];
    const flush = (): void => {
      if (segment.length === 0) {
        return;
      }
      const dominant = dominantSize(segment);
      // Drop drop caps / oversized quotation ornaments from the line's text.
      const kept = segment.filter((item) => item.size <= dominant * 2.2 + 0.5);
      const text = joinLineItems(kept);
      if (text) {
        const x = Math.min(...kept.map((item) => item.x));
        const end = Math.max(...kept.map((item) => item.end));
        const y = kept.reduce((sum, item) => sum + item.y, 0) / kept.length;
        lines.push({ page, x, end, y, size: dominant, text });
      }
      segment = [];
    };
    for (const item of group) {
      const previous = segment.at(-1);
      if (previous) {
        const gap = item.x - previous.end;
        const tolerance = Math.max(previous.size, item.size) * 1.6;
        if (gap > tolerance) {
          flush();
        }
      }
      segment.push(item);
    }
    flush();
  }
  lines.sort((left, right) => right.y - left.y || left.x - right.x);
  return lines;
}

function medianSize(items: readonly RawItem[]): number {
  const sizes = items.map((item) => item.size).sort((left, right) => left - right);
  return sizes[Math.floor((sizes.length - 1) / 2)] ?? 0;
}

/**
 * Body text is the size most of the running prose uses. Long lines only: labels, chart
 * annotations and captions are short and may collectively outnumber the prose, but they
 * are not what a reader thinks of as the body of the document.
 */
function detectBodySize(lines: readonly ExtractedLine[]): number | null {
  const weights = new Map<number, number>();
  for (const minimumLength of [12, 4]) {
    for (const line of lines) {
      const length = line.text.replace(/\s+/g, '').length;
      if (length < minimumLength) {
        continue;
      }
      const bucket = Math.round(line.size * 2) / 2;
      weights.set(bucket, (weights.get(bucket) ?? 0) + length);
    }
    if (weights.size > 0) {
      break;
    }
  }
  let best: number | null = null;
  let bestWeight = 0;
  for (const [size, weight] of weights) {
    if (weight > bestWeight || (weight === bestWeight && best !== null && size < best)) {
      best = size;
      bestWeight = weight;
    }
  }
  return best;
}

function repeatKey(text: string): string {
  // Exact text only: replacing digits would make "Chapter 1" and "Chapter 2" look like
  // the same running header and could drop every numbered chapter heading.
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Rejects page furniture and running text that would otherwise look like a heading:
 * page numbers, dot-leader lines, figure captions, bare URLs and pull quotes.
 */
function isUsableTitle(text: string): boolean {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 2 || compact.length > 200) {
    return false;
  }
  if (!LETTER_PATTERN.test(compact)) {
    return false;
  }
  if (/^(?:page|p\.?)?\s*\d{1,4}(?:\s*(?:\/|of|—|-)\s*\d{1,4})?$/i.test(text)) {
    return false;
  }
  if (/^(?:https?:\/\/|www\.|mailto:)\S+$/i.test(text)) {
    return false;
  }
  if (/\.{3,}|…{2,}|·{3,}/.test(text)) {
    return false;
  }
  if (/^(?:图|表|figure|fig\.?|table|tab\.?)\s*[\dA-Za-z一二三四五六七八九十]/i.test(text)) {
    return false;
  }
  if (/^[“「『"']/.test(text) || /[”」』"']$/.test(text)) {
    return false;
  }
  return true;
}

function linesAlignHorizontally(previous: HeadingBlock, line: ExtractedLine): boolean {
  const overlap = Math.min(previous.lastEnd, line.end) - Math.max(previous.lastX, line.x);
  const minWidth = Math.max(1, Math.min(previous.lastEnd - previous.lastX, line.end - line.x));
  return overlap >= minWidth * 0.3 || Math.abs(previous.lastX - line.x) <= Math.max(line.size, previous.lastSize) * 0.8;
}

function isQuoteBoundaryLine(text: string): boolean {
  return /^[“「『"']/.test(text) || /[”」』"']$/.test(text);
}

/** True when a line sits right next to a quote-marked line of a multi-line pull quote. */
function isQuotedFragment(lines: readonly ExtractedLine[], index: number, line: ExtractedLine): boolean {
  // Lines are ordered by y only, so lines of a neighbouring column can sit in between
  // the lines of the quote. Look at every near-by line instead of just index ± 1.
  for (let step = -1; step <= 1; step += 2) {
    for (let index2 = index + step; index2 >= 0 && index2 < lines.length; index2 += step) {
      const neighbor = lines[index2]!;
      const gap = Math.abs(neighbor.y - line.y);
      if (gap > Math.max(line.size, neighbor.size) * 2.2) {
        break;
      }
      const ratio = Math.abs(neighbor.size - line.size) / Math.max(line.size, neighbor.size, 1);
      if (ratio > 0.12) {
        continue;
      }
      const overlap = Math.min(line.end, neighbor.end) - Math.max(line.x, neighbor.x);
      const minWidth = Math.max(1, Math.min(line.end - line.x, neighbor.end - neighbor.x));
      if (overlap < minWidth * 0.3 && Math.abs(line.x - neighbor.x) > line.size * 0.8) {
        continue;
      }
      if (isQuoteBoundaryLine(neighbor.text)) {
        return true;
      }
    }
  }
  return false;
}

function joinWrappedLines(previous: string, next: string): string {
  const left = previous.at(-1) ?? '';
  const right = next[0] ?? '';
  const needsSpace = /[A-Za-z0-9.,;:!?)]/.test(left) && /[A-Za-z0-9(]/.test(right);
  return `${previous}${needsSpace ? ' ' : ''}${next}`;
}

/**
 * Builds a nested outline from a flat reading-order sequence. `depth` is clamped to the
 * deepest open ancestor, so an unexpected jump never loses an entry.
 */
export function buildOutlineTree(
  items: ReadonlyArray<{ title: string; page: number | null; depth: number }>,
): OutlineEntry[] {
  const root: OutlineEntry[] = [];
  const stack: OutlineEntry[] = [];
  for (const item of items) {
    const targetDepth = Math.max(0, Math.min(item.depth, stack.length));
    stack.length = targetDepth;
    const node: OutlineEntry = { title: item.title, page: item.page, children: [] };
    if (stack.length === 0) {
      root.push(node);
    } else {
      stack[stack.length - 1]!.children.push(node);
    }
    stack.push(node);
  }
  return root;
}

function fallbackOutline(
  pageLines: readonly (readonly ExtractedLine[])[],
  repeatedKeys: ReadonlySet<string>,
  bookmarks: readonly Bookmark[] | undefined,
): GeneratedOutline | null {
  const bookmarkEntries: OutlineEntry[] = [];
  const seenPages = new Set<number>();
  for (const bookmark of [...(bookmarks ?? [])].sort((left, right) => left.page - right.page)) {
    if (!bookmark || !Number.isInteger(bookmark.page) || bookmark.page < 1 || bookmark.page > MAX_PAGE) {
      continue;
    }
    if (seenPages.has(bookmark.page)) {
      continue;
    }
    const title = normalizeTitle(bookmark.title);
    if (!title) {
      continue;
    }
    seenPages.add(bookmark.page);
    bookmarkEntries.push({ title, page: bookmark.page, children: [] });
    if (bookmarkEntries.length >= MAX_OUTLINE_ENTRIES) {
      break;
    }
  }
  if (bookmarkEntries.length > 0) {
    return { source: 'bookmarks', entries: bookmarkEntries };
  }

  const entries: OutlineEntry[] = [];
  for (const lines of pageLines) {
    if (entries.length >= MAX_OUTLINE_ENTRIES) {
      break;
    }
    const usable = lines.filter((line) => isUsableTitle(line.text) && line.text.replace(/\s+/g, '').length >= 2);
    if (usable.length === 0) {
      continue;
    }
    const top = usable.slice(0, 8);
    const distinctive = top.filter((line) => !repeatedKeys.has(repeatKey(line.text)));
    const pool = distinctive.length > 0 ? distinctive : top;
    const maxSize = Math.max(...pool.map((line) => line.size));
    const winner = pool.find((line) => line.size >= maxSize * 0.94) ?? pool[0]!;
    const title = normalizeTitle(winner.text);
    if (title) {
      entries.push({ title, page: lines[0]!.page, children: [] });
    }
  }
  return entries.length > 0 ? { source: 'pages', entries } : null;
}

/**
 * Generates a table of contents from the text layer of a document.
 * Returns null when the document has no usable text and no bookmarks.
 */
export function detectOutline(
  pages: readonly OutlinePageText[],
  options: DetectOutlineOptions = {},
): GeneratedOutline | null {
  const orderedPages = [...pages]
    .filter(
      (page) =>
        isRecord(page) &&
        typeof page.page === 'number' &&
        Number.isInteger(page.page) &&
        page.page >= 1 &&
        page.page <= MAX_PAGE &&
        Array.isArray(page.items),
    )
    .sort((left, right) => left.page - right.page);
  const pageLines = orderedPages.map((page) => collectPageLines(page.page, page.items));
  const allLines = pageLines.flat();
  if (allLines.length === 0) {
    return fallbackOutline(pageLines, new Set(), options.bookmarks);
  }

  const keyPages = new Map<string, Set<number>>();
  for (const line of allLines) {
    const key = repeatKey(line.text);
    if (!key) {
      continue;
    }
    let set = keyPages.get(key);
    if (!set) {
      set = new Set();
      keyPages.set(key, set);
    }
    set.add(line.page);
  }
  const repeatedKeys = new Set<string>();
  const textPageCount = pageLines.filter((lines) => lines.length > 0).length;
  if (textPageCount >= 4) {
    const threshold = Math.max(3, Math.ceil(textPageCount * 0.33));
    for (const [key, set] of keyPages) {
      if (set.size >= threshold) {
        repeatedKeys.add(key);
      }
    }
  }

  const body = detectBodySize(allLines);
  if (body === null) {
    return fallbackOutline(pageLines, repeatedKeys, options.bookmarks);
  }
  const headingThreshold = Math.max(body * HEADING_SCALE, body + HEADING_MIN_EXTRA);

  const candidates: Candidate[] = [];
  for (const lines of pageLines) {
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex]!;
      if (line.size + 0.01 < headingThreshold) {
        continue;
      }
      if (!isUsableTitle(line.text) || repeatedKeys.has(repeatKey(line.text))) {
        continue;
      }
      if (isQuotedFragment(lines, lineIndex, line)) {
        continue;
      }
      candidates.push({ line, lineIndex, depth: 0 });
    }
  }

  // The same decorative text repeated on one page (for example "Aa" colour swatches)
  // is a graphic, not a list of headings.
  const titleCounts = new Map<string, number>();
  for (const candidate of candidates) {
    const key = `${candidate.line.page}\u0000${candidate.line.text.replace(/\s+/g, '').toLowerCase()}`;
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }
  const uniqueCandidates = candidates.filter((candidate) => {
    const key = `${candidate.line.page}\u0000${candidate.line.text.replace(/\s+/g, '').toLowerCase()}`;
    return (titleCounts.get(key) ?? 0) === 1;
  });
  if (uniqueCandidates.length === 0) {
    return fallbackOutline(pageLines, repeatedKeys, options.bookmarks);
  }

  // Assign hierarchy levels from distinct heading sizes. Sizes chained within 1.3× of
  // their neighbour (a cover title, a closing page, chapter titles) stay on one level.
  const uniqueSizes = [...new Set(uniqueCandidates.map((candidate) => candidate.line.size))].sort(
    (left, right) => right - left,
  );
  const depthBySize = new Map<number, number>();
  let depth = -1;
  let previousSize = Number.POSITIVE_INFINITY;
  for (const size of uniqueSizes) {
    if (size < previousSize / HIERARCHY_RATIO - 0.01) {
      depth += 1;
    }
    depthBySize.set(size, Math.max(0, depth));
    previousSize = size;
  }
  for (const candidate of uniqueCandidates) {
    candidate.depth = depthBySize.get(candidate.line.size) ?? 0;
  }

  // Join wrapped heading lines (same level, adjacent in reading order, close vertically
  // and aligned horizontally) back into one title.
  const blocks: HeadingBlock[] = [];
  for (const candidate of uniqueCandidates) {
    const line = candidate.line;
    const previous = blocks.at(-1);
    const gap = previous ? Math.abs(previous.lastY - line.y) : Number.POSITIVE_INFINITY;
    const sizeRatio = previous
      ? Math.abs(previous.lastSize - line.size) / Math.max(previous.lastSize, line.size, 1)
      : 1;
    if (
      previous &&
      previous.page === line.page &&
      previous.depth === candidate.depth &&
      previous.lastIndex + 1 === candidate.lineIndex &&
      gap <= Math.max(previous.lastSize, line.size) * WRAP_GAP_RATIO &&
      sizeRatio <= 0.12 &&
      linesAlignHorizontally(previous, line)
    ) {
      previous.text = joinWrappedLines(previous.text, line.text);
      previous.lastIndex = candidate.lineIndex;
      previous.lastY = line.y;
      previous.lastSize = line.size;
      previous.lastX = line.x;
      previous.lastEnd = line.end;
      continue;
    }
    blocks.push({
      page: line.page,
      depth: candidate.depth,
      text: line.text,
      lastIndex: candidate.lineIndex,
      lastY: line.y,
      lastSize: line.size,
      lastX: line.x,
      lastEnd: line.end,
    });
  }

  // A lone oversized heading on the cover is the document title, not the parent of every
  // chapter; demote the hierarchy by one level so chapters remain top-level entries.
  const topLevel = blocks.filter((block) => block.depth === 0);
  if (
    topLevel.length === 1 &&
    topLevel[0]!.page === 1 &&
    blocks.some((block) => block.depth > 0)
  ) {
    for (const block of blocks) {
      block.depth = Math.max(0, block.depth - 1);
    }
  }

  const flat = blocks
    .map((block) => ({
      title: normalizeTitle(block.text),
      page: block.page,
      depth: Math.min(block.depth, MAX_OUTLINE_DEPTH - 1),
    }))
    .filter((item) => item.title.length > 0)
    .slice(0, MAX_OUTLINE_ENTRIES);
  if (flat.length === 0) {
    return fallbackOutline(pageLines, repeatedKeys, options.bookmarks);
  }
  return { source: 'headings', entries: buildOutlineTree(flat) };
}

/** Counts every entry, including nested children. */
export function countOutlineEntries(entries: readonly OutlineEntry[]): number {
  let total = 0;
  for (const entry of entries) {
    total += 1 + countOutlineEntries(entry.children);
  }
  return total;
}

/**
 * Defensive validation for outlines that arrive from a webview message or from storage.
 * Invalid entries are dropped; a null result means "no generated outline".
 */
export function sanitizeGeneratedOutline(raw: unknown): GeneratedOutline | null {
  if (!isRecord(raw) || !isOutlineSource(raw.source) || !Array.isArray(raw.entries)) {
    return null;
  }
  let count = 0;
  const walk = (list: readonly unknown[], depth: number): OutlineEntry[] => {
    if (depth > MAX_STORED_OUTLINE_DEPTH || count >= MAX_STORED_OUTLINE_ENTRIES) {
      return [];
    }
    const result: OutlineEntry[] = [];
    for (const item of list) {
      if (count >= MAX_STORED_OUTLINE_ENTRIES) {
        break;
      }
      if (!isRecord(item)) {
        continue;
      }
      const title = normalizeTitle(item.title);
      if (!title) {
        continue;
      }
      let page: number | null = null;
      if (item.page !== null && item.page !== undefined) {
        if (
          typeof item.page !== 'number' ||
          !Number.isInteger(item.page) ||
          item.page < 1 ||
          item.page > MAX_PAGE
        ) {
          continue;
        }
        page = item.page;
      }
      const children = Array.isArray(item.children) ? walk(item.children, depth + 1) : [];
      if (page === null && children.length === 0) {
        continue;
      }
      count += 1;
      result.push({ title, page, children });
    }
    return result;
  };
  const entries = walk(raw.entries, 0);
  if (entries.length === 0) {
    return null;
  }
  return { source: raw.source, entries };
}
