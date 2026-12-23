import { describe, expect, it } from 'vitest';
import {
  MAX_HIGHLIGHT_RECTS,
  MAX_INK_POINTS,
  MAX_PDF_EDITS,
  clonePdfEdits,
  editColorRgb,
  sanitizePdfEdits,
  subtractHighlightRects,
  type CommentEdit,
  type HighlightEdit,
  type InkEdit,
  type PdfEdit,
  type TextEdit,
} from '../../src/shared/edits';

function highlight(): HighlightEdit {
  return {
    id: 'highlight-1',
    type: 'highlight',
    page: 1,
    rects: [
      { x: 40, y: 500, width: 180, height: 22 },
      { x: 40, y: 470, width: 120, height: 22 },
    ],
    color: 'yellow',
  };
}

function ink(): InkEdit {
  return {
    id: 'ink-1',
    type: 'ink',
    page: 2,
    points: [
      [50, 400],
      [80, 430],
      [120, 410],
    ],
    color: 'blue',
    width: 3,
  };
}

function text(): TextEdit {
  return {
    id: 'text-1',
    type: 'text',
    page: 1,
    x: 40,
    y: 300,
    width: 240,
    fontSize: 16,
    fontFamily: 'builtin',
    color: 'black',
    text: 'Hello 世界\n日本語のテスト\n한국어 편집\n繁體中文',
  };
}

function comment(): CommentEdit {
  return {
    id: 'comment-1',
    type: 'comment',
    page: 3,
    x: 60,
    y: 720,
    width: 180,
    fontSize: 12,
    color: 'yellow',
    text: 'Please review this section.\n请检查这一节。',
  };
}

function validEdits(): PdfEdit[] {
  return [highlight(), ink(), text(), comment()];
}

describe('sanitizePdfEdits', () => {
  it('accepts highlight, ink, multilingual text and comment edits', () => {
    const edits = validEdits();
    expect(sanitizePdfEdits(edits)).toEqual(edits);
  });

  it('returns an independent deep copy', () => {
    const edits = validEdits();
    const sanitized = sanitizePdfEdits(edits)!;
    (sanitized[0] as HighlightEdit).rects[0]!.x = 999;
    (sanitized[1] as InkEdit).points[0]![0] = 999;
    (sanitized[2] as TextEdit).text = 'changed';
    expect((edits[0] as HighlightEdit).rects[0]!.x).toBe(40);
    expect((edits[1] as InkEdit).points[0]![0]).toBe(50);
    expect((edits[2] as TextEdit).text).toContain('Hello');
    expect(clonePdfEdits(sanitized)[1]).not.toBe(sanitized[1]);
    expect(clonePdfEdits(sanitized)[0]).not.toBe(sanitized[0]);
  });

  it('normalizes CRLF line endings in text and comment edits', () => {
    const textEdit: TextEdit = { ...text(), text: 'a\r\nb\rc' };
    expect((sanitizePdfEdits([textEdit])![0] as TextEdit).text).toBe('a\nb\nc');
    const commentEdit: CommentEdit = { ...comment(), text: 'a\r\nb' };
    expect((sanitizePdfEdits([commentEdit])![0] as CommentEdit).text).toBe('a\nb');
  });

  it('rejects malformed payloads and unknown edit types', () => {
    expect(sanitizePdfEdits(null)).toBeNull();
    expect(sanitizePdfEdits('nope')).toBeNull();
    expect(sanitizePdfEdits({})).toBeNull();
    expect(sanitizePdfEdits([{ id: 'x', type: 'stamp', page: 1 }])).toBeNull();
    expect(sanitizePdfEdits([{ id: 'x', type: 'replace-text', page: 1 }])).toBeNull();
    expect(sanitizePdfEdits([null])).toBeNull();
  });

  it('rejects invalid highlight colors, rectangles and limits', () => {
    const base = highlight();
    expect(sanitizePdfEdits([{ ...base, color: 'red' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...base, color: 'purple' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...base, rects: [] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...base, rects: [{ x: 0, y: 0, width: 0, height: 10 }] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...base, rects: [{ x: Number.NaN, y: 0, width: 10, height: 10 }] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...base, page: 0 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...base, page: 1.5 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...base, id: '' }])).toBeNull();
    const tooManyRects = Array.from({ length: MAX_HIGHLIGHT_RECTS + 1 }, () => ({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    }));
    expect(sanitizePdfEdits([{ ...base, rects: tooManyRects }])).toBeNull();
  });

  it('rejects invalid ink, text and comment values', () => {
    const inkEdit = ink();
    expect(sanitizePdfEdits([{ ...inkEdit, points: [] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...inkEdit, points: [[0, Number.POSITIVE_INFINITY]] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...inkEdit, points: [[0, 0, 0]] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...inkEdit, width: 0.1 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...inkEdit, color: 'yellow' }])).toBeNull();
    const tooManyPoints = Array.from({ length: MAX_INK_POINTS + 1 }, () => [0, 0]);
    expect(sanitizePdfEdits([{ ...inkEdit, points: tooManyPoints }])).toBeNull();

    const textEdit = text();
    expect(sanitizePdfEdits([{ ...textEdit, text: '   \n  ' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, text: 'x'.repeat(4001) }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, fontSize: 0 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, fontSize: 101 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, fontFamily: '' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, fontFamily: 'Arial\u0000' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, fontFamily: 42 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, width: 2 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...textEdit, color: 'green' }])).toBeNull();

    const commentEdit = comment();
    expect(sanitizePdfEdits([{ ...commentEdit, text: '   \n ' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...commentEdit, text: 'x'.repeat(4001) }])).toBeNull();
    expect(sanitizePdfEdits([{ ...commentEdit, fontSize: 4 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...commentEdit, width: 10 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...commentEdit, color: 'red' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...commentEdit, y: Number.NaN }])).toBeNull();
  });

  it('supports 1–100 font sizes, system font families and legacy defaults', () => {
    const textEdit = text();
    expect(sanitizePdfEdits([{ ...textEdit, fontSize: 1 }])![0]).toMatchObject({ fontSize: 1 });
    expect(sanitizePdfEdits([{ ...textEdit, fontSize: 100 }])![0]).toMatchObject({ fontSize: 100 });
    const system: TextEdit = { ...textEdit, fontFamily: 'Microsoft YaHei', fontSize: 27.5 };
    expect(sanitizePdfEdits([system])).toEqual([system]);
    const legacy: Record<string, unknown> = { ...textEdit };
    delete legacy.fontFamily;
    expect((sanitizePdfEdits([legacy])![0] as TextEdit).fontFamily).toBe('builtin');
  });

  it('rejects duplicate ids and payloads above the edit limit', () => {
    const edits = validEdits();
    expect(sanitizePdfEdits([edits[0], { ...edits[0] }])).toBeNull();
    const tooMany = Array.from({ length: MAX_PDF_EDITS + 1 }, (_, index) => ({
      ...highlight(),
      id: `h-${index}`,
    }));
    expect(sanitizePdfEdits(tooMany)).toBeNull();
  });

  it('converts named colors to PDF RGB values', () => {
    expect(editColorRgb('yellow')).toEqual({ r: 1, g: 212 / 255, b: 59 / 255 });
    expect(editColorRgb('black')).toEqual({ r: 31 / 255, g: 35 / 255, b: 40 / 255 });
  });

  it('removes already highlighted rectangles from a new selection', () => {
    const original = { x: 10, y: 100, width: 80, height: 20 };
    expect(subtractHighlightRects([original], [])).toEqual([original]);
    expect(subtractHighlightRects([original], [original])).toEqual([]);
    expect(subtractHighlightRects([original], [{ ...original, x: 8, width: 84 }])).toEqual([]);
    const partial = subtractHighlightRects([{ ...original, width: 120 }], [
      { x: 10, y: 100, width: 60, height: 20 },
    ]);
    expect(partial).toHaveLength(1);
    expect(partial[0]).toEqual({ x: 70, y: 100, width: 60, height: 20 });
    const middle = subtractHighlightRects([original], [{ x: 40, y: 100, width: 20, height: 20 }]);
    expect(middle.map((rect) => [rect.x, rect.width])).toEqual([
      [10, 30],
      [60, 30],
    ]);
  });
});
