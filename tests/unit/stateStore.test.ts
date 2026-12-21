import { describe, expect, it } from 'vitest';
import {
  MAX_TITLE_LENGTH,
  MAX_ZOOM_PERCENT,
  MIN_ZOOM_PERCENT,
  type ReaderView,
} from '../../src/shared/protocol';
import {
  ReaderStateStore,
  normalizeBookmarkTitle,
  normalizeReaderView,
  type MementoLike,
} from '../../src/extension/stateStore';

class MemoryMemento implements MementoLike {
  data = new Map<string, unknown>();
  updates: Array<{ key: string; value: unknown }> = [];
  failNext = false;
  private updateWaiters: Array<() => void> = [];

  get<T>(key: string, defaultValue: T): T {
    return (this.data.has(key) ? structuredClone(this.data.get(key)) : defaultValue) as T;
  }

  async update(key: string, value: unknown): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('disk unavailable');
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    this.updates.push({ key, value: structuredClone(value) });
    this.data.set(key, structuredClone(value));
  }

  /** Test helper: resolves once all queued microtasks and timers settle. */
  async waitForUpdates(count: number): Promise<void> {
    for (let i = 0; i < 100; i += 1) {
      if (this.updates.length >= count || this.failNext) {
        return;
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
    }
  }
}

const DOC = 'file:///workspace/reading.pdf';

function createStore(memento = new MemoryMemento()): {
  store: ReaderStateStore;
  memento: MemoryMemento;
} {
  let id = 0;
  let now = 1_700_000_000_000;
  const store = new ReaderStateStore(memento, {
    newId: () => `bookmark-${++id}`,
    now: () => now++,
  });
  return { store, memento };
}

describe('normalizeBookmarkTitle', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeBookmarkTitle('  第一章\t 阅读\n 的方法  ', 3)).toBe('第一章 阅读 的方法');
  });

  it('uses a page-based fallback for empty or non-string values', () => {
    expect(normalizeBookmarkTitle('   ', 12)).toBe('第 12 页');
    expect(normalizeBookmarkTitle(undefined, 7)).toBe('第 7 页');
    expect(normalizeBookmarkTitle(123, 9)).toBe('第 9 页');
  });

  it('counts Unicode code points when enforcing the title limit', () => {
    const longTitle = '📚'.repeat(MAX_TITLE_LENGTH + 20);
    const normalized = normalizeBookmarkTitle(longTitle, 1);
    expect(Array.from(normalized)).toHaveLength(MAX_TITLE_LENGTH);
    expect(normalized.endsWith('📚')).toBe(true);
  });
});

describe('normalizeReaderView', () => {
  it('keeps valid values and rounds zoom to one decimal', () => {
    expect(
      normalizeReaderView({ page: 8, zoomMode: 'custom', zoomPercent: 123.456 }),
    ).toEqual({ page: 8, zoomMode: 'custom', zoomPercent: 123.5 });
  });

  it('clamps zoom and fills invalid fields from the fallback', () => {
    const fallback: ReaderView = { page: 4, zoomMode: 'fit-page', zoomPercent: 90 };
    expect(normalizeReaderView({ page: -1, zoomMode: 'nope', zoomPercent: 9999 }, fallback)).toEqual({
      page: 4,
      zoomMode: 'fit-page',
      zoomPercent: MAX_ZOOM_PERCENT,
    });
    expect(normalizeReaderView({ zoomPercent: Number.NaN }, fallback)).toEqual(fallback);
    expect(normalizeReaderView(null, fallback)).toEqual(fallback);
    expect(
      normalizeReaderView({ page: 2, zoomMode: 'custom', zoomPercent: 1 }, fallback).zoomPercent,
    ).toBe(MIN_ZOOM_PERCENT);
  });
});

describe('ReaderStateStore bookmarks', () => {
  it('adds a bookmark with a generated id and persists it', async () => {
    const { store, memento } = createStore();
    const result = await store.addBookmark(DOC, 3, '  第三章  ');

    expect(result.created).toBe(true);
    expect(result.bookmark).toEqual({
      id: 'bookmark-1',
      page: 3,
      title: '第三章',
      createdAt: 1_700_000_000_000,
    });
    expect(store.getBookmarks(DOC)).toEqual([result.bookmark]);
    expect(memento.updates).toHaveLength(1);
    expect(memento.updates[0]?.key).toBe(ReaderStateStore.storageKey);
  });

  it('allows only one bookmark per page and returns the existing one', async () => {
    const { store, memento } = createStore();
    const first = await store.addBookmark(DOC, 2, '第一节');
    const second = await store.addBookmark(DOC, 2, '另一个标题');

    expect(second.created).toBe(false);
    expect(second.bookmark).toEqual(first.bookmark);
    expect(store.getBookmarks(DOC)).toHaveLength(1);
    expect(memento.updates).toHaveLength(1);
  });

  it('keeps bookmarks sorted by page and isolates documents', async () => {
    const { store } = createStore();
    await store.addBookmark(DOC, 9, '九');
    await store.addBookmark(DOC, 2, '二');
    await store.addBookmark('file:///workspace/other.pdf', 1, '另一份');

    expect(store.getBookmarks(DOC).map((item) => item.page)).toEqual([2, 9]);
    expect(store.getBookmarks('file:///workspace/other.pdf')).toHaveLength(1);
    expect(store.getBookmarks('file:///workspace/missing.pdf')).toEqual([]);
  });

  it('returns copies so callers cannot mutate stored state', async () => {
    const { store } = createStore();
    const added = await store.addBookmark(DOC, 1, '封面');
    added.bookmark.title = '被改掉了';
    store.getBookmarks(DOC)[0]!.title = '也被改掉了';

    expect(store.getBookmarks(DOC)[0]?.title).toBe('封面');
  });

  it('renames with normalized text and falls back when cleared', async () => {
    const { store } = createStore();
    const added = await store.addBookmark(DOC, 5, '旧标题');

    const renamed = await store.renameBookmark(DOC, added.bookmark.id, '  新 \n 标题  ');
    expect(renamed?.title).toBe('新 标题');
    expect(store.getBookmarks(DOC)[0]?.title).toBe('新 标题');

    const cleared = await store.renameBookmark(DOC, added.bookmark.id, '   ');
    expect(cleared?.title).toBe('第 5 页');
    expect(store.getBookmarks(DOC)[0]?.title).toBe('第 5 页');
    expect(await store.renameBookmark(DOC, 'missing', 'x')).toBeNull();
  });

  it('removes bookmarks and drops empty document buckets', async () => {
    const { store } = createStore();
    const added = await store.addBookmark(DOC, 4, '待删除');

    expect(await store.removeBookmark(DOC, 'missing')).toBeNull();
    expect(await store.removeBookmark(DOC, added.bookmark.id)).toEqual(added.bookmark);
    expect(store.getBookmarks(DOC)).toEqual([]);
    expect(await store.removeBookmark(DOC, added.bookmark.id)).toBeNull();
  });

  it('restores an undone bookmark once and rejects colliding restores', async () => {
    const { store } = createStore();
    const added = await store.addBookmark(DOC, 6, '可撤销');
    await store.removeBookmark(DOC, added.bookmark.id);

    expect(await store.restoreBookmark(DOC, added.bookmark)).toBe(true);
    expect(await store.restoreBookmark(DOC, added.bookmark)).toBe(false);
    expect(store.getBookmarks(DOC)).toHaveLength(1);

    await store.addBookmark(DOC, 8, '同页');
    expect(
      await store.restoreBookmark(DOC, {
        id: 'different-id',
        page: 8,
        title: '冲突',
        createdAt: 1,
      }),
    ).toBe(false);
    expect(await store.restoreBookmark(DOC, { id: '', page: 20, title: 'bad', createdAt: 1 })).toBe(
      false,
    );
  });

  it('rejects invalid page numbers', async () => {
    const { store } = createStore();
    for (const page of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(store.addBookmark(DOC, page, 'x')).rejects.toBeInstanceOf(RangeError);
    }
  });
});

describe('ReaderStateStore reading position', () => {
  it('saves and returns a normalized view', async () => {
    const { store } = createStore();
    expect(store.getView(DOC)).toBeNull();

    const saved = await store.saveView(DOC, { page: 14, zoomMode: 'custom', zoomPercent: 1000 });
    expect(saved).toEqual({ page: 14, zoomMode: 'custom', zoomPercent: MAX_ZOOM_PERCENT });
    expect(store.getView(DOC)).toEqual(saved);
  });

  it('skips redundant writes when the position is unchanged', async () => {
    const { store, memento } = createStore();
    await store.saveView(DOC, { page: 3, zoomMode: 'fit-width', zoomPercent: 117.2 });
    await store.saveView(DOC, { page: 3, zoomMode: 'fit-width', zoomPercent: 117.2 });
    expect(memento.updates).toHaveLength(1);
  });
});

describe('ReaderStateStore generated outlines', () => {
  const outline = {
    source: 'headings' as const,
    entries: [
      { title: '第一章', page: 2, children: [{ title: '小节', page: 2, children: [] }] },
      { title: '第二章', page: 5, children: [] },
    ],
  };

  it('saves, returns copies of, persists, and clears a generated outline', async () => {
    const memento = new MemoryMemento();
    const { store } = createStore(memento);
    expect(store.getGeneratedOutline(DOC)).toBeNull();

    await store.saveGeneratedOutline(DOC, outline);
    expect(store.getGeneratedOutline(DOC)).toEqual(outline);
    expect(memento.updates).toHaveLength(1);

    const copy = store.getGeneratedOutline(DOC)!;
    copy.entries[0]!.title = '被改掉了';
    expect(store.getGeneratedOutline(DOC)).toEqual(outline);

    const reloaded = createStore(memento).store;
    expect(reloaded.getGeneratedOutline(DOC)).toEqual(outline);
    expect(reloaded.getGeneratedOutline('file:///workspace/other.pdf')).toBeNull();

    await reloaded.saveGeneratedOutline(DOC, null);
    expect(reloaded.getGeneratedOutline(DOC)).toBeNull();
    expect(createStore(memento).store.getGeneratedOutline(DOC)).toBeNull();
  });

  it('skips redundant writes for an unchanged outline', async () => {
    const { store, memento } = createStore();
    await store.saveGeneratedOutline(DOC, outline);
    await store.saveGeneratedOutline(DOC, JSON.parse(JSON.stringify(outline)));
    expect(memento.updates).toHaveLength(1);
    await store.saveGeneratedOutline(DOC, null);
    await store.saveGeneratedOutline(DOC, null);
    expect(memento.updates).toHaveLength(2);
  });

  it('rejects malformed outlines and normalizes accepted ones', async () => {
    const { store, memento } = createStore();
    expect(await store.saveGeneratedOutline(DOC, { source: 'nope', entries: [] })).toBeNull();
    expect(await store.saveGeneratedOutline(DOC, 'not-an-outline')).toBeNull();
    expect(store.getGeneratedOutline(DOC)).toBeNull();
    expect(memento.updates).toHaveLength(0);

    const sanitized = await store.saveGeneratedOutline(DOC, {
      source: 'pages',
      entries: [
        {
          title: '  封面  ',
          page: 1,
          children: [
            { title: '  嵌套子条目  ', page: 1, children: [] },
            { title: '坏页', page: 0, children: [] },
          ],
        },
        { title: '', page: 2, children: [] },
      ],
      extra: 'ignored',
    });
    expect(sanitized).toEqual({
      source: 'pages',
      entries: [{ title: '封面', page: 1, children: [{ title: '嵌套子条目', page: 1, children: [] }] }],
    });
  });
});

describe('ReaderStateStore persistence and recovery', () => {
  it('reloads bookmarks and views from the memento', async () => {
    const memento = new MemoryMemento();
    const first = createStore(memento).store;
    const added = await first.addBookmark(DOC, 10, '结论');
    await first.saveView(DOC, { page: 10, zoomMode: 'custom', zoomPercent: 140 });

    const reloaded = createStore(memento).store;
    expect(reloaded.getBookmarks(DOC)).toEqual([added.bookmark]);
    expect(reloaded.getView(DOC)).toEqual({ page: 10, zoomMode: 'custom', zoomPercent: 140 });
  });

  it('drops malformed, duplicate, and unsafe entries instead of crashing', () => {
    const memento = new MemoryMemento();
    const hostile = JSON.parse(
      '{"bookmarks":{"__proto__":[{"id":"x","page":1,"title":"bad","createdAt":1}],"file:///doc.pdf":[{"id":"a","page":2,"title":"  有效  ","createdAt":10},{"id":"a","page":3,"title":"重复 id","createdAt":11},{"id":"b","page":2,"title":"重复页","createdAt":12},{"id":"c","page":0,"title":"坏页","createdAt":13},{"id":"d","page":5,"title":"","createdAt":"bad"}]},"views":{"file:///doc.pdf":{"page":3,"zoomMode":"custom","zoomPercent":9999}}}',
    ) as Record<string, unknown>;
    memento.data.set(ReaderStateStore.storageKey, hostile);

    const { store } = createStore(memento);
    expect(store.getBookmarks('file:///doc.pdf')).toEqual([
      { id: 'a', page: 2, title: '有效', createdAt: 10 },
      { id: 'd', page: 5, title: '第 5 页', createdAt: 0 },
    ]);
    expect(store.getView('file:///doc.pdf')).toEqual({
      page: 3,
      zoomMode: 'custom',
      zoomPercent: MAX_ZOOM_PERCENT,
    });
    expect(store.getBookmarks('__proto__')).toEqual([]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it('keeps valid stored outlines and drops malformed or unsafe ones', () => {
    const memento = new MemoryMemento();
    const stored = JSON.parse(
      '{"outlines":{"file:///doc.pdf":{"source":"headings","entries":[{"title":"第一章","page":1,"children":[{"title":"小节","page":2,"children":[]}]},{"title":"空条目","page":null,"children":[]},{"title":"坏页","page":-1,"children":[]}]},"file:///bad.pdf":{"source":"unknown","entries":[{"title":"x","page":1,"children":[]}]},"__proto__":{"source":"headings","entries":[{"title":"原型污染","page":1,"children":[]}]}}}',
    ) as unknown;
    memento.data.set(ReaderStateStore.storageKey, stored);

    const { store } = createStore(memento);
    expect(store.getGeneratedOutline('file:///doc.pdf')).toEqual({
      source: 'headings',
      entries: [
        { title: '第一章', page: 1, children: [{ title: '小节', page: 2, children: [] }] },
      ],
    });
    expect(store.getGeneratedOutline('file:///bad.pdf')).toBeNull();
    expect(store.getGeneratedOutline('__proto__')).toBeNull();
  });

  it('recovers the write queue after a transient persistence failure', async () => {
    const memento = new MemoryMemento();
    const { store } = createStore(memento);
    memento.failNext = true;

    await expect(store.addBookmark(DOC, 1, '先写入')).rejects.toThrow('disk unavailable');
    // Memory stays authoritative; the next mutation snapshots both bookmarks.
    await expect(store.addBookmark(DOC, 2, '后写入')).resolves.toMatchObject({ created: true });
    await store.flush();

    expect(store.getBookmarks(DOC).map((item) => item.page)).toEqual([1, 2]);
    const persisted = memento.data.get(ReaderStateStore.storageKey) as {
      bookmarks: Record<string, Array<{ page: number }>>;
    };
    expect(persisted.bookmarks[DOC]?.map((item) => item.page)).toEqual([1, 2]);
  });
});
