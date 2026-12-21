import { describe, expect, it } from 'vitest';
import {
  MAX_STORED_OUTLINE_DEPTH,
  MAX_STORED_OUTLINE_ENTRIES,
  buildOutlineTree,
  countOutlineEntries,
  detectOutline,
  sanitizeGeneratedOutline,
  type OutlinePageText,
} from '../../src/shared/outline';
import type { OutlineEntry } from '../../src/shared/protocol';

/** A text item with a plausible advance width so line segmentation behaves like PDF.js. */
function item(str: string, x: number, y: number, size: number, width?: number): {
  str: string;
  transform: number[];
  width: number;
} {
  const characters = Array.from(str.replace(/\s+/g, '')).length;
  return {
    str,
    transform: [size, 0, 0, size, x, y],
    width: width ?? characters * size * 0.9,
  };
}

function textLine(str: string, x: number, y: number, size: number): ReturnType<typeof item> {
  return item(str, x, y, size);
}

/** Enough prose to make 11pt the undisputed body size. */
function body(page: number, y: number, size = 11): ReturnType<typeof item> {
  return textLine(`这是正文内容，用来确定文档的正文字号并验证标题识别。第 ${page} 页的这一段文字足够长。`, 72, y, size);
}

describe('buildOutlineTree', () => {
  it('nests entries by depth and keeps skipping depths from losing items', () => {
    const tree = buildOutlineTree([
      { title: 'A', page: 1, depth: 0 },
      { title: 'B', page: 1, depth: 2 },
      { title: 'C', page: 2, depth: 2 },
      { title: 'D', page: 3, depth: 0 },
      { title: 'E', page: 4, depth: 1 },
    ]);
    expect(tree).toEqual([
      {
        title: 'A',
        page: 1,
        children: [
          { title: 'B', page: 1, children: [{ title: 'C', page: 2, children: [] }] },
        ],
      },
      { title: 'D', page: 3, children: [{ title: 'E', page: 4, children: [] }] },
    ]);
    expect(countOutlineEntries(tree)).toBe(5);
  });
});

describe('detectOutline', () => {
  it('builds a nested table of contents from heading font sizes', () => {
    const pages: OutlinePageText[] = [
      {
        page: 1,
        items: [
          textLine('第一章 阅读的方法', 72, 720, 24),
          body(1, 680),
          body(1, 660),
          body(1, 640),
          textLine('1.1 保持专注', 72, 600, 16),
          body(1, 560),
          body(1, 540),
        ],
      },
      {
        page: 2,
        items: [
          textLine('第二章 纸张的温度', 72, 720, 24),
          body(2, 680),
          body(2, 660),
          body(2, 640),
          textLine('2.1 夜读模式', 72, 600, 16),
          body(2, 560),
        ],
      },
    ];
    const outline = detectOutline(pages);
    expect(outline).toEqual({
      source: 'headings',
      entries: [
        {
          title: '第一章 阅读的方法',
          page: 1,
          children: [{ title: '1.1 保持专注', page: 1, children: [] }],
        },
        {
          title: '第二章 纸张的温度',
          page: 2,
          children: [{ title: '2.1 夜读模式', page: 2, children: [] }],
        },
      ],
    });
  });

  it('joins wrapped heading lines and keeps a big cover title at the top level', () => {
    const pages: OutlinePageText[] = [
      {
        page: 1,
        items: [
          textLine('把重要的页面，', 72, 700, 32),
          textLine('留在手边。', 72, 655, 32),
          body(1, 600),
          body(1, 580),
          body(1, 560),
        ],
      },
      {
        page: 2,
        items: [
          textLine('第一章', 72, 700, 22),
          textLine('开始阅读', 72, 670, 22),
          body(2, 620),
          body(2, 600),
          body(2, 580),
          body(2, 560),
        ],
      },
    ];
    const outline = detectOutline(pages);
    expect(outline?.source).toBe('headings');
    expect(outline?.entries).toEqual([
      { title: '把重要的页面，留在手边。', page: 1, children: [] },
      { title: '第一章开始阅读', page: 2, children: [] },
    ]);
  });

  it('joins wrapped English heading lines with a space', () => {
    const pages: OutlinePageText[] = [
      {
        page: 1,
        items: [
          textLine('The Art', 72, 720, 26),
          textLine('of Reading', 72, 686, 26),
          textLine('Body copy that establishes the running text size for this document.', 72, 620, 11),
          textLine('Another body line follows here with enough characters to count.', 72, 600, 11),
          textLine('And a third line of ordinary prose closes the paragraph for us.', 72, 580, 11),
        ],
      },
    ];
    const outline = detectOutline(pages);
    expect(outline?.entries.map((entry) => entry.title)).toEqual(['The Art of Reading']);
  });

  it('ignores running headers, page numbers, captions, dot leaders and pull quotes', () => {
    const pages: OutlinePageText[] = [];
    for (let page = 1; page <= 4; page += 1) {
      const chapter = ['第一章 起程', '第二章 远行', '第三章 回望', '第四章 归途'][page - 1]!;
      pages.push({
        page,
        items: [
          textLine('Honhsi 阅读手册', 57, 800, 20),
          textLine(String(page * 12), 500, 800, 24),
          textLine(chapter, 72, 720, 24),
          body(page, 680),
          body(page, 660),
          body(page, 640),
          textLine('图 1 图表标题看起来也不像章节', 72, 600, 20),
          textLine('第一章 目录 .............. 12', 72, 560, 20),
          textLine('“我们读过的每一页，', 360, 500, 17),
          textLine('都会在某个时刻', 360, 470, 17),
          textLine('重新照亮我们。”', 360, 440, 17),
          body(page, 400),
          body(page, 380),
        ],
      });
    }
    const outline = detectOutline(pages);
    expect(outline?.source).toBe('headings');
    expect(outline?.entries.map((entry) => [entry.title, entry.page])).toEqual([
      ['第一章 起程', 1],
      ['第二章 远行', 2],
      ['第三章 回望', 3],
      ['第四章 归途', 4],
    ]);
  });

  it('drops decorative text that repeats on the same page', () => {
    const pages: OutlinePageText[] = [
      {
        page: 1,
        items: [
          textLine('第一章 起程', 72, 720, 24),
          body(1, 680),
          body(1, 660),
          body(1, 640),
          textLine('Aa 文', 72, 560, 23),
          textLine('Aa 文', 220, 560, 23),
          textLine('Aa 文', 72, 420, 23),
          body(1, 360),
					body(1, 340),
        ],
      },
    ];
    const titles = detectOutline(pages)?.entries.map((entry) => entry.title) ?? [];
    expect(titles).toEqual(['第一章 起程']);
  });

  it('falls back to the bookmarks, sorted by page, when there are no heading sizes', () => {
    const pages: OutlinePageText[] = [
      {
        page: 1,
        items: [
          textLine('第一页的正文段落，字体和后面的每一页完全相同。', 72, 700, 12),
          textLine('这里没有更大的标题字号，所以只能使用书签。', 72, 676, 12),
        ],
      },
      {
        page: 2,
        items: [
          textLine('第二页的正文段落，字体和前后的每一页完全相同。', 72, 700, 12),
          textLine('书签标题应该被整理成可以跳转的目录条目。', 72, 676, 12),
        ],
      },
    ];
    const outline = detectOutline(pages, {
      bookmarks: [
        { id: 'b', page: 2, title: '  第二章  记忆  ', createdAt: 2 },
        { id: 'a', page: 1, title: '第一章 开始', createdAt: 1 },
        { id: 'bad', page: 0, title: '坏页', createdAt: 3 },
        { id: 'dup', page: 2, title: '同页重复书签', createdAt: 4 },
      ],
    });
    expect(outline).toEqual({
      source: 'bookmarks',
      entries: [
        { title: '第一章 开始', page: 1, children: [] },
        { title: '第二章 记忆', page: 2, children: [] },
      ],
    });
  });

  it('falls back to one title per page, preferring lines that are not running headers', () => {
    const pages: OutlinePageText[] = [];
    for (let page = 1; page <= 4; page += 1) {
      pages.push({
        page,
        items: [
          textLine('阅读手册', 72, 800, 12),
          textLine(`第 ${page} 节 各自的页面标题`, 72, 720, 12),
          textLine(`这一页的正文同样使用十二磅字体，所以没有字号更大的标题。`, 72, 680, 12),
          textLine(`更多正文内容继续写在同一页上，保持正文字号一致。`, 72, 656, 12),
        ],
      });
    }
    const outline = detectOutline(pages);
    expect(outline).toEqual({
      source: 'pages',
      entries: [
        { title: '第 1 节 各自的页面标题', page: 1, children: [] },
        { title: '第 2 节 各自的页面标题', page: 2, children: [] },
        { title: '第 3 节 各自的页面标题', page: 3, children: [] },
        { title: '第 4 节 各自的页面标题', page: 4, children: [] },
      ],
    });
  });

  it('can fall back to bookmarks even when the document has no text layer at all', () => {
    const outline = detectOutline([{ page: 1, items: [] }], {
      bookmarks: [{ id: 'a', page: 1, title: '扫描件的第一页', createdAt: 1 }],
    });
    expect(outline).toEqual({
      source: 'bookmarks',
      entries: [{ title: '扫描件的第一页', page: 1, children: [] }],
    });
  });

  it('returns null for blank documents without bookmarks and for malformed page lists', () => {
    expect(detectOutline([])).toBeNull();
    expect(detectOutline([{ page: 1, items: [] }])).toBeNull();
    expect(
      detectOutline([
        { page: 1, items: [{ str: '   ', transform: [11, 0, 0, 11, 0, 0] }] },
        { page: Number.NaN, items: [textLine('无效页码', 0, 0, 24)] },
      ]),
    ).toBeNull();
  });

  it('never returns more entries than the generation limit', () => {
    const pages: OutlinePageText[] = [];
    for (let index = 0; index < 600; index += 1) {
      pages.push({
        page: index + 1,
        items: [
          textLine(`第 ${index + 1} 章 标题`, 72, 720, 24),
          body(index + 1, 680),
          body(index + 1, 660),
        ],
      });
    }
    const outline = detectOutline(pages);
    expect(outline).not.toBeNull();
    expect(outline?.source).toBe('headings');
    expect(countOutlineEntries(outline!.entries)).toBe(500);
  });
});

describe('sanitizeGeneratedOutline', () => {
  it('rejects malformed outlines and empty entry lists', () => {
    expect(sanitizeGeneratedOutline(null)).toBeNull();
    expect(sanitizeGeneratedOutline({})).toBeNull();
    expect(sanitizeGeneratedOutline({ source: 'headings' })).toBeNull();
    expect(sanitizeGeneratedOutline({ source: 'unknown', entries: [{ title: 'x', page: 1, children: [] }] })).toBeNull();
    expect(sanitizeGeneratedOutline({ source: 'headings', entries: [] })).toBeNull();
    expect(sanitizeGeneratedOutline({ source: 'headings', entries: [{ title: '', page: 1, children: [] }] })).toBeNull();
  });

  it('normalizes titles, drops invalid entries, and recurses into children', () => {
    const sanitized = sanitizeGeneratedOutline({
      source: 'headings',
      entries: [
        { title: '  第一章\t 阅读  ', page: 1, children: [
          { title: '1.1 小节', page: 1, children: [] },
          { title: '坏页', page: 0, children: [] },
          { title: '非整数页', page: 2.5, children: [] },
          { title: '   ', page: 2, children: [] },
        ] },
        { title: '只有标题的分组', page: null, children: [{ title: '子条目', page: 3, children: [] }] },
        { title: '什么都没有', page: null, children: [] },
        { title: '缺页', children: [] },
        'not an object',
        { title: '长'.repeat(120), page: 4, children: [] },
      ],
    });
    expect(sanitized).not.toBeNull();
    expect(sanitized!.source).toBe('headings');
    expect(sanitized!.entries).toHaveLength(3);
    expect(sanitized!.entries[0]).toEqual({
      title: '第一章 阅读',
      page: 1,
      children: [{ title: '1.1 小节', page: 1, children: [] }],
    });
    expect(sanitized!.entries[1]).toEqual({
      title: '只有标题的分组',
      page: null,
      children: [{ title: '子条目', page: 3, children: [] }],
    });
    expect(Array.from(sanitized!.entries[2]!.title)).toHaveLength(80);
    expect(sanitized!.entries[2]!.page).toBe(4);
  });

  it('bounds recursion depth and the total number of entries', () => {
    let deep: OutlineEntry = { title: '叶子', page: 1, children: [] };
    for (let depth = 0; depth < 40; depth += 1) {
      deep = { title: `第 ${depth} 层`, page: depth + 1, children: [deep] };
    }
    const deepResult = sanitizeGeneratedOutline({ source: 'headings', entries: [deep] });
    expect(deepResult).not.toBeNull();
    let maxDepth = 0;
    const walk = (entries: OutlineEntry[], depth: number): void => {
      for (const entry of entries) {
        maxDepth = Math.max(maxDepth, depth);
        walk(entry.children, depth + 1);
      }
    };
    walk(deepResult!.entries, 0);
    expect(maxDepth).toBeLessThanOrEqual(MAX_STORED_OUTLINE_DEPTH);

    const many = Array.from({ length: MAX_STORED_OUTLINE_ENTRIES + 500 }, (_, index) => ({
      title: `标题 ${index}`,
      page: (index % 50) + 1,
      children: [],
    }));
    const manyResult = sanitizeGeneratedOutline({ source: 'pages', entries: many });
    expect(countOutlineEntries(manyResult!.entries)).toBe(MAX_STORED_OUTLINE_ENTRIES);
  });
});
