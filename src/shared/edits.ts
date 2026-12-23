/**
 * Draft edits made in the webview and later written into the PDF by the extension host.
 * Pure data, palettes and validation only: safe to import from the webview, host and tests.
 */

export type EditorTool = 'select' | 'highlight' | 'ink' | 'text' | 'comment';

export const EDIT_COLOR_NAMES = ['yellow', 'green', 'pink', 'red', 'blue', 'black'] as const;
export type EditColor = (typeof EDIT_COLOR_NAMES)[number];

export const EDIT_COLOR_HEX: Record<EditColor, string> = {
  yellow: '#ffd43b',
  green: '#8ce99a',
  pink: '#faa2c1',
  red: '#e03131',
  blue: '#1971c2',
  black: '#1f2328',
};

export const HIGHLIGHT_COLORS: readonly EditColor[] = ['yellow', 'green', 'pink'];
export const INK_COLORS: readonly EditColor[] = ['red', 'blue', 'black'];
export const TEXT_COLORS: readonly EditColor[] = ['black', 'red', 'blue'];
export const COMMENT_COLORS: readonly EditColor[] = ['yellow', 'green', 'pink', 'blue'];

export const INK_WIDTHS = [1.5, 3, 6] as const;
export const TEXT_FONT_SIZE_MIN = 1;
export const TEXT_FONT_SIZE_MAX = 100;
/** Sentinel for the bundled Noto Sans SC / KR fallback fonts. */
export const DEFAULT_TEXT_FONT_FAMILY = 'builtin';
export const MAX_TEXT_FONT_FAMILY_LENGTH = 80;
export const DEFAULT_INK_WIDTH = 3;
export const DEFAULT_TEXT_FONT_SIZE = 16;

export const DEFAULT_HIGHLIGHT_COLOR: EditColor = 'yellow';
export const DEFAULT_INK_COLOR: EditColor = 'red';
export const DEFAULT_TEXT_COLOR: EditColor = 'black';
export const DEFAULT_COMMENT_COLOR: EditColor = 'yellow';
export const DEFAULT_COMMENT_FONT_SIZE = 12;
export const COMMENT_PADDING = 6;
/** Size of the visible comment marker written into the page, in PDF points. */
export const COMMENT_ICON_SIZE = 14;

/** Opacity used when a highlight rectangle is painted into the PDF. */
export const HIGHLIGHT_OPACITY = 0.34;
/** Text layout metrics shared by the webview preview and the PDF writer. */
export const EDIT_TEXT_LINE_HEIGHT = 1.5;
/** Baseline position from the top of the line box for Noto Sans (ascent 1.16, descent 0.288). */
export const EDIT_TEXT_BASELINE_RATIO = 1.186;

export const MAX_PDF_EDITS = 500;
export const MAX_EDIT_TEXT_LENGTH = 4000;
export const MAX_INK_POINTS = 4000;
export const MAX_HIGHLIGHT_RECTS = 1000;
export const MAX_PDF_COORDINATE = 1_000_000;
export const MAX_EDIT_PAGE = 1_000_000;

export interface HighlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface HighlightEdit {
  id: string;
  type: 'highlight';
  /** 1-based page number. */
  page: number;
  /** One or more text-selection rectangles in PDF user-space points. */
  rects: HighlightRect[];
  color: EditColor;
}

export interface InkEdit {
  id: string;
  type: 'ink';
  page: number;
  /** Polyline points in PDF user-space points. */
  points: Array<[number, number]>;
  color: EditColor;
  /** Stroke width in PDF points. */
  width: number;
}

export interface TextEdit {
  id: string;
  type: 'text';
  page: number;
  /** Top-left corner of the text box in PDF user-space points. */
  x: number;
  y: number;
  /** Maximum line width in PDF points. */
  width: number;
  fontSize: number;
  /** System font family name, or the bundled fallback sentinel. */
  fontFamily: string;
  color: EditColor;
  text: string;
}

/** A sticky comment card anchored at its top-left corner in PDF user space. */
export interface CommentEdit {
  id: string;
  type: 'comment';
  page: number;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  color: EditColor;
  text: string;
}

export type PdfEdit = HighlightEdit | InkEdit | TextEdit | CommentEdit;

export interface EditPaletteChoices {
  highlight: EditColor;
  ink: EditColor;
  text: EditColor;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isCoordinate(value: unknown): value is number {
  return isFiniteNumber(value) && Math.abs(value) <= MAX_PDF_COORDINATE;
}

function isEditColor(value: unknown): value is EditColor {
  return typeof value === 'string' && (EDIT_COLOR_NAMES as readonly string[]).includes(value);
}

function isPageNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_EDIT_PAGE;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 96 && !/[\u0000-\u001f]/.test(value);
}

/** Normalizes line endings and validates a single edit. Returns null for malformed input. */
function sanitizeEdit(raw: unknown, seenIds: Set<string>): PdfEdit | null {
  if (!isRecord(raw) || !isId(raw.id) || seenIds.has(raw.id) || !isPageNumber(raw.page)) {
    return null;
  }
  const id = raw.id;
  const page = raw.page;
  switch (raw.type) {
    case 'highlight': {
      const { rects, color } = raw;
      if (
        !Array.isArray(rects) ||
        rects.length < 1 ||
        rects.length > MAX_HIGHLIGHT_RECTS ||
        !isEditColor(color) ||
        !HIGHLIGHT_COLORS.includes(color)
      ) {
        return null;
      }
      const cleanRects: HighlightRect[] = [];
      for (const rect of rects) {
        if (!isRecord(rect)) {
          return null;
        }
        const { x, y, width, height } = rect;
        if (
          !isCoordinate(x) ||
          !isCoordinate(y) ||
          !isCoordinate(width) ||
          !isCoordinate(height) ||
          width < 0.25 ||
          height < 0.25
        ) {
          return null;
        }
        cleanRects.push({ x, y, width, height });
      }
      seenIds.add(id);
      return { id, type: 'highlight', page, rects: cleanRects, color };
    }
    case 'ink': {
      const { points, color, width } = raw;
      if (
        !Array.isArray(points) ||
        points.length < 1 ||
        points.length > MAX_INK_POINTS ||
        !isEditColor(color) ||
        !INK_COLORS.includes(color) ||
        !isFiniteNumber(width) ||
        width < 0.25 ||
        width > 64
      ) {
        return null;
      }
      const cleanPoints: Array<[number, number]> = [];
      for (const point of points) {
        if (!Array.isArray(point) || point.length !== 2 || !isCoordinate(point[0]) || !isCoordinate(point[1])) {
          return null;
        }
        cleanPoints.push([point[0], point[1]]);
      }
      seenIds.add(id);
      return { id, type: 'ink', page, points: cleanPoints, color, width };
    }
    case 'text': {
      const { x, y, width, fontSize, color, text } = raw;
      const fontFamily = raw.fontFamily === undefined ? DEFAULT_TEXT_FONT_FAMILY : raw.fontFamily;
      if (
        !isCoordinate(x) ||
        !isCoordinate(y) ||
        !isFiniteNumber(width) ||
        width < 8 ||
        width > 10_000 ||
        !isFiniteNumber(fontSize) ||
        fontSize < TEXT_FONT_SIZE_MIN ||
        fontSize > TEXT_FONT_SIZE_MAX ||
        typeof fontFamily !== 'string' ||
        fontFamily.length === 0 ||
        fontFamily.length > MAX_TEXT_FONT_FAMILY_LENGTH ||
        /[\u0000-\u001f]/.test(fontFamily) ||
        !isEditColor(color) ||
        !TEXT_COLORS.includes(color) ||
        typeof text !== 'string' ||
        text.length === 0 ||
        text.length > MAX_EDIT_TEXT_LENGTH
      ) {
        return null;
      }
      const normalized = text.replace(/\r\n?/g, '\n');
      if (normalized.trim().length === 0) {
        return null;
      }
      seenIds.add(id);
      return { id, type: 'text', page, x, y, width, fontSize, fontFamily, color, text: normalized };
    }
    case 'comment': {
      const { x, y, width, fontSize, color, text } = raw;
      if (
        !isCoordinate(x) ||
        !isCoordinate(y) ||
        !isFiniteNumber(width) ||
        width < 24 ||
        width > 2000 ||
        !isFiniteNumber(fontSize) ||
        fontSize < 6 ||
        fontSize > 72 ||
        !isEditColor(color) ||
        !COMMENT_COLORS.includes(color) ||
        typeof text !== 'string' ||
        text.length === 0 ||
        text.length > MAX_EDIT_TEXT_LENGTH ||
        text.trim().length === 0
      ) {
        return null;
      }
      seenIds.add(id);
      return {
        id,
        type: 'comment',
        page,
        x,
        y,
        width,
        fontSize,
        color,
        text: text.replace(/\r\n?/g, '\n'),
      };
    }
    default:
      return null;
  }
}

/**
 * Strictly validates an edit list coming from the webview (or a backup). Returns null
 * when the payload itself is malformed or any entry is invalid.
 */
export function sanitizePdfEdits(raw: unknown): PdfEdit[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PDF_EDITS) {
    return null;
  }
  const seenIds = new Set<string>();
  const result: PdfEdit[] = [];
  for (const item of raw) {
    const edit = sanitizeEdit(item, seenIds);
    if (!edit) {
      return null;
    }
    result.push(edit);
  }
  return result;
}

/** Deep copy for the local undo/redo stacks. */
export function clonePdfEdits(edits: readonly PdfEdit[]): PdfEdit[] {
  return edits.map((edit) => {
    if (edit.type === 'ink') {
      return { ...edit, points: edit.points.map((point) => [point[0], point[1]] as [number, number]) };
    }
    if (edit.type === 'highlight') {
      return { ...edit, rects: edit.rects.map((rect) => ({ ...rect })) };
    }
    return { ...edit };
  });
}

function subtractHighlightBlocker(piece: HighlightRect, blocker: HighlightRect): HighlightRect[] {
  const left = Math.max(piece.x, blocker.x);
  const right = Math.min(piece.x + piece.width, blocker.x + blocker.width);
  const bottom = Math.max(piece.y, blocker.y);
  const top = Math.min(piece.y + piece.height, blocker.y + blocker.height);
  if (right - left <= 0.05 || top - bottom <= 0.05) {
    return [piece];
  }
  const pieces: HighlightRect[] = [];
  const add = (x: number, y: number, width: number, height: number): void => {
    if (width >= 0.25 && height >= 0.25) {
      pieces.push({ x, y, width, height });
    }
  };
  add(piece.x, piece.y, piece.width, bottom - piece.y);
  add(piece.x, top, piece.width, piece.y + piece.height - top);
  add(piece.x, bottom, left - piece.x, top - bottom);
  add(right, bottom, piece.x + piece.width - right, top - bottom);
  return pieces;
}

/** Removes areas already covered by existing highlight rectangles from new selection rects. */
export function subtractHighlightRects(
  rects: readonly HighlightRect[],
  existing: readonly HighlightRect[],
): HighlightRect[] {
  let remaining = rects.map((rect) => ({ ...rect }));
  for (const blocker of existing) {
    const next: HighlightRect[] = [];
    for (const piece of remaining) {
      next.push(...subtractHighlightBlocker(piece, blocker));
    }
    remaining = next;
    if (remaining.length === 0) {
      break;
    }
  }
  return remaining;
}

export function isEditColorName(value: unknown): value is EditColor {
  return isEditColor(value);
}

export function isEditorTool(value: unknown): value is EditorTool {
  return (
    value === 'select' ||
    value === 'highlight' ||
    value === 'ink' ||
    value === 'text' ||
    value === 'comment'
  );
}

/** RGB triplet (0..1) for a named edit color, used by the PDF writer. */
export function editColorRgb(color: EditColor): { r: number; g: number; b: number } {
  const hex = EDIT_COLOR_HEX[color];
  return {
    r: parseInt(hex.slice(1, 3), 16) / 255,
    g: parseInt(hex.slice(3, 5), 16) / 255,
    b: parseInt(hex.slice(5, 7), 16) / 255,
  };
}
