import { describe, expect, it } from 'vitest';
import {
  ZOOM_STEPS,
  clampPageValue,
  deriveTitleFromTextItems,
  formatBookmarkDate,
  formatZoomPercent,
  nextZoomPercent,
  roundZoom,
  zoomModeLabel,
} from '../../src/webview/readerUtils';

describe('zoom helpers', () => {
  it('uses an increasing ladder ending at 400%', () => {
    expect([...ZOOM_STEPS]).toEqual([...ZOOM_STEPS].sort((a, b) => a - b));
    expect(ZOOM_STEPS.at(-1)).toBe(400);
  });

  it('finds the next higher and lower zoom steps', () => {
    expect(nextZoomPercent(100, 'in')).toBe(110);
    expect(nextZoomPercent(124, 'in')).toBe(125);
    expect(nextZoomPercent(400, 'in')).toBe(400);
    expect(nextZoomPercent(100, 'out')).toBe(90);
    expect(nextZoomPercent(124, 'out')).toBe(110);
    expect(nextZoomPercent(25, 'out')).toBe(25);
  });

  it('rounds and clamps zoom values', () => {
    expect(roundZoom(123.456)).toBe(123.5);
    expect(roundZoom(1)).toBe(25);
    expect(roundZoom(9999)).toBe(400);
    expect(formatZoomPercent(117.4)).toBe('117%');
  });

  it('labels fit modes and custom percentages', () => {
    expect(zoomModeLabel('fit-width', 111)).toBe('适合宽度');
    expect(zoomModeLabel('fit-page', 88)).toBe('适合页面');
    expect(zoomModeLabel('custom', 150)).toBe('150%');
  });

  it('clamps page numbers', () => {
    expect(clampPageValue(-2, 10)).toBe(1);
    expect(clampPageValue(4.9, 10)).toBe(4);
    expect(clampPageValue(99, 10)).toBe(10);
    expect(clampPageValue(Number.NaN, 10)).toBe(1);
  });
});

describe('deriveTitleFromTextItems', () => {
  const item = (str: string, x: number, y: number, size: number): { str: string; transform: number[] } => ({
    str,
    transform: [size, 0, 0, size, x, y],
  });

  it('prefers the largest heading near the top over smaller body copy', () => {
    const title = deriveTitleFromTextItems([
      item('第一章', 72, 760, 26),
      item('阅读的方法', 72, 728, 26),
      item('正文从这里开始，字号较小。', 72, 680, 11),
      item('更多正文内容。', 72, 660, 11),
    ]);
    expect(title).toBe('第一章');
  });

  it('joins English fragments on the same line with a space', () => {
    const title = deriveTitleFromTextItems([
      item('The Art', 72, 760, 24),
      item('of Reading', 180, 760, 24),
      item('by Someone', 72, 720, 11),
    ]);
    expect(title).toBe('The Art of Reading');
  });

  it('returns an empty string for pages without usable text', () => {
    expect(deriveTitleFromTextItems([])).toBe('');
    expect(deriveTitleFromTextItems([{ str: '   ', transform: [10, 0, 0, 10, 0, 10] }])).toBe('');
    expect(deriveTitleFromTextItems([{ str: 'x', transform: [10, 0, 0, 10, Number.NaN, 10] }])).toBe('');
  });

  it('bounds the generated title length', () => {
    const title = deriveTitleFromTextItems([item('长'.repeat(100), 72, 760, 30)]);
    expect(Array.from(title)).toHaveLength(46);
  });
});

describe('formatBookmarkDate', () => {
  const now = new Date(2026, 5, 21, 15, 30, 0).getTime();

  it('formats recent timestamps relatively', () => {
    expect(formatBookmarkDate(now - 10_000, now)).toBe('刚刚收藏');
    expect(formatBookmarkDate(now - 8 * 60_000, now)).toBe('8 分钟前收藏');
  });

  it('formats today, yesterday, and earlier dates', () => {
    expect(formatBookmarkDate(new Date(2026, 5, 21, 9, 5).getTime(), now)).toBe('今天 09:05 收藏');
    expect(formatBookmarkDate(new Date(2026, 5, 20, 22, 40).getTime(), now)).toBe('昨天 22:40 收藏');
    expect(formatBookmarkDate(new Date(2026, 2, 8, 10, 0).getTime(), now)).toBe('3月8日收藏');
    expect(formatBookmarkDate(new Date(2025, 11, 31, 23, 0).getTime(), now)).toBe('2025年12月31日收藏');
  });
});
