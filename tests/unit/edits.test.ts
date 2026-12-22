import { describe, expect, it } from 'vitest';
import {
  MAX_INK_POINTS,
  MAX_PDF_EDITS,
  clonePdfEdits,
  editColorRgb,
  sanitizePdfEdits,
  type HighlightEdit,
  type InkEdit,
  type PdfEdit,
  type ReplaceTextEdit,
  type TextEdit,
} from '../../src/shared/edits';

function validEdits(): PdfEdit[] {
  const highlight: HighlightEdit = {
    id: 'highlight-1',
    type: 'highlight',
    page: 1,
    x: 40,
    y: 500,
    width: 180,
    height: 22,
    color: 'yellow',
  };
  const ink: InkEdit = {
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
  const text: TextEdit = {
    id: 'text-1',
    type: 'text',
    page: 1,
    x: 40,
    y: 300,
    width: 240,
    fontSize: 16,
    color: 'black',
    text: 'Hello 世界\n日本語のテスト\n한국어 편집\n繁體中文',
  };
  return [highlight, ink, text];
}

describe('sanitizePdfEdits', () => {
  it('accepts highlight, ink and multilingual text edits', () => {
    const edits = validEdits();
    expect(sanitizePdfEdits(edits)).toEqual(edits);
  });

  it('returns an independent deep copy', () => {
    const edits = validEdits();
    const sanitized = sanitizePdfEdits(edits)!;
    (sanitized[1] as InkEdit).points[0]![0] = 999;
    (sanitized[2] as TextEdit).text = 'changed';
    expect((edits[1] as InkEdit).points[0]![0]).toBe(50);
    expect((edits[2] as TextEdit).text).toContain('Hello');
    expect(clonePdfEdits(sanitized)[1]).not.toBe(sanitized[1]);
  });

  it('normalizes CRLF line endings in text edits', () => {
    const edit: TextEdit = { ...(validEdits()[2] as TextEdit), text: 'a\r\nb\rc' };
    expect((sanitizePdfEdits([edit])![0] as TextEdit).text).toBe('a\nb\nc');
  });

  it('rejects malformed payloads and unknown edit types', () => {
    expect(sanitizePdfEdits(null)).toBeNull();
    expect(sanitizePdfEdits('nope')).toBeNull();
    expect(sanitizePdfEdits({})).toBeNull();
    expect(sanitizePdfEdits([{ id: 'x', type: 'stamp', page: 1 }])).toBeNull();
    expect(sanitizePdfEdits([null])).toBeNull();
  });

  it('rejects invalid colors, geometry and limits', () => {
    const base = validEdits();
    const highlight = base[0] as HighlightEdit;
    expect(sanitizePdfEdits([{ ...highlight, color: 'red' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...highlight, color: 'purple' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...highlight, width: 0 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...highlight, x: Number.NaN }])).toBeNull();
    expect(sanitizePdfEdits([{ ...highlight, page: 0 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...highlight, page: 1.5 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...highlight, id: '' }])).toBeNull();

    const ink = base[1] as InkEdit;
    expect(sanitizePdfEdits([{ ...ink, points: [] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...ink, points: [[0, Number.POSITIVE_INFINITY]] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...ink, points: [[0, 0, 0]] }])).toBeNull();
    expect(sanitizePdfEdits([{ ...ink, width: 0.1 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...ink, color: 'yellow' }])).toBeNull();
    const tooManyPoints = Array.from({ length: MAX_INK_POINTS + 1 }, () => [0, 0]);
    expect(sanitizePdfEdits([{ ...ink, points: tooManyPoints }])).toBeNull();

    const text = base[2] as TextEdit;
    expect(sanitizePdfEdits([{ ...text, text: '   \n  ' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...text, text: 'x'.repeat(4001) }])).toBeNull();
    expect(sanitizePdfEdits([{ ...text, fontSize: 4 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...text, width: 2 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...text, color: 'green' }])).toBeNull();
  });

  it('rejects duplicate ids and payloads above the edit limit', () => {
    const edits = validEdits();
    expect(sanitizePdfEdits([edits[0], { ...edits[0] }])).toBeNull();
    const tooMany = Array.from({ length: MAX_PDF_EDITS + 1 }, (_, index) => ({
      ...(edits[0] as HighlightEdit),
      id: `h-${index}`,
    }));
    expect(sanitizePdfEdits(tooMany)).toBeNull();
  });

  it('converts named colors to PDF RGB values', () => {
    expect(editColorRgb('yellow')).toEqual({ r: 1, g: 212 / 255, b: 59 / 255 });
    expect(editColorRgb('black')).toEqual({ r: 31 / 255, g: 35 / 255, b: 40 / 255 });
  });

  it('accepts original-text replacements including an empty deletion', () => {
    const replacement: ReplaceTextEdit = {
      id: 'replace-1',
      type: 'replace-text',
      page: 3,
      x: 72,
      baselineY: 700,
      width: 260,
      fontSize: 14.5,
      color: 'red',
      text: '新标题 / 新しい見出し',
      rectX: 70,
      rectY: 695,
      rectWidth: 180,
      rectHeight: 21,
    };
    expect(sanitizePdfEdits([replacement])).toEqual([replacement]);
    expect((sanitizePdfEdits([{ ...replacement, text: '' }])![0] as ReplaceTextEdit).text).toBe('');
    expect((sanitizePdfEdits([{ ...replacement, text: 'a\r\nb' }])![0] as ReplaceTextEdit).text).toBe('a\nb');
  });

  it('rejects malformed original-text replacements', () => {
    const replacement: ReplaceTextEdit = {
      id: 'r',
      type: 'replace-text',
      page: 1,
      x: 72,
      baselineY: 700,
      width: 100,
      fontSize: 12,
      color: 'black',
      text: 'new',
      rectX: 70,
      rectY: 695,
      rectWidth: 80,
      rectHeight: 18,
    };
    expect(sanitizePdfEdits([{ ...replacement, fontSize: 1 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...replacement, rectWidth: 0 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...replacement, rectHeight: -1 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...replacement, width: 2 }])).toBeNull();
    expect(sanitizePdfEdits([{ ...replacement, color: 'yellow' }])).toBeNull();
    expect(sanitizePdfEdits([{ ...replacement, text: 'x'.repeat(4001) }])).toBeNull();
    expect(sanitizePdfEdits([{ ...replacement, baselineY: Number.NaN }])).toBeNull();
  });
});
