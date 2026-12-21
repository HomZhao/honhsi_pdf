import { randomUUID } from 'node:crypto';
import {
  DEFAULT_VIEW,
  MAX_TITLE_LENGTH,
  MAX_ZOOM_PERCENT,
  MIN_ZOOM_PERCENT,
  isZoomMode,
  type Bookmark,
  type GeneratedOutline,
  type ReaderView,
} from '../shared/protocol';
import { sanitizeGeneratedOutline } from '../shared/outline';

const STORAGE_KEY = 'honhsiPdf.library.v1';
const MAX_PAGE = 1_000_000;

/** The subset of vscode.Memento used by the store, kept small for unit tests. */
export interface MementoLike {
  get<T>(key: string, defaultValue: T): T;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

interface StoreDependencies {
  now: () => number;
  newId: () => string;
}

interface LibraryData {
  bookmarks: Map<string, Bookmark[]>;
  views: Map<string, ReaderView>;
  outlines: Map<string, GeneratedOutline>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeKey(key: string): boolean {
  return key.length > 0 && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function isValidPage(page: unknown): page is number {
  return typeof page === 'number' && Number.isInteger(page) && page >= 1 && page <= MAX_PAGE;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Collapse whitespace, trim, and bound the visible title. Empty titles get a sensible default. */
export function normalizeBookmarkTitle(raw: unknown, page: number): string {
  const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  const bounded = Array.from(text).slice(0, MAX_TITLE_LENGTH).join('');
  return bounded || `第 ${page} 页`;
}

/** Coerce an unknown value into a valid reading position. */
export function normalizeReaderView(raw: unknown, fallback: ReaderView = DEFAULT_VIEW): ReaderView {
  if (!isRecord(raw)) {
    return { ...fallback };
  }

  const page = isValidPage(raw.page) ? raw.page : fallback.page;
  const zoomMode = isZoomMode(raw.zoomMode) ? raw.zoomMode : fallback.zoomMode;
  const rawPercent =
    typeof raw.zoomPercent === 'number' && Number.isFinite(raw.zoomPercent)
      ? raw.zoomPercent
      : fallback.zoomPercent;
  const zoomPercent = Math.round(clamp(rawPercent, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT) * 10) / 10;
  return { page, zoomMode, zoomPercent };
}

function sanitizeBookmark(raw: unknown): Bookmark | null {
  if (!isRecord(raw) || !isValidPage(raw.page)) {
    return null;
  }
  if (typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 160) {
    return null;
  }
  const createdAt =
    typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) && raw.createdAt >= 0
      ? raw.createdAt
      : 0;
  return {
    id: raw.id,
    page: raw.page,
    title: normalizeBookmarkTitle(raw.title, raw.page),
    createdAt,
  };
}

function compareBookmarks(a: Bookmark, b: Bookmark): number {
  return a.page - b.page || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

function emptyLibrary(): LibraryData {
  return { bookmarks: new Map(), views: new Map(), outlines: new Map() };
}

/**
 * Defensive deserialization. Storage can outlive extension versions or be edited by hand,
 * so bad entries are dropped instead of breaking the reader.
 */
export function sanitizeLibrary(raw: unknown): LibraryData {
  const result = emptyLibrary();
  if (!isRecord(raw)) {
    return result;
  }

  if (isRecord(raw.bookmarks)) {
    for (const [docKey, entries] of Object.entries(raw.bookmarks)) {
      if (!isSafeKey(docKey) || !Array.isArray(entries)) {
        continue;
      }
      const ids = new Set<string>();
      const pages = new Set<number>();
      const list: Bookmark[] = [];
      for (const entry of entries) {
        const bookmark = sanitizeBookmark(entry);
        if (!bookmark || ids.has(bookmark.id) || pages.has(bookmark.page)) {
          continue;
        }
        ids.add(bookmark.id);
        pages.add(bookmark.page);
        list.push(bookmark);
      }
      if (list.length > 0) {
        result.bookmarks.set(docKey, list.sort(compareBookmarks));
      }
    }
  }

  if (isRecord(raw.views)) {
    for (const [docKey, view] of Object.entries(raw.views)) {
      if (isSafeKey(docKey) && isRecord(view)) {
        result.views.set(docKey, normalizeReaderView(view));
      }
    }
  }

  if (isRecord(raw.outlines)) {
    for (const [docKey, outline] of Object.entries(raw.outlines)) {
      if (!isSafeKey(docKey)) {
        continue;
      }
      const sanitized = sanitizeGeneratedOutline(outline);
      if (sanitized) {
        result.outlines.set(docKey, sanitized);
      }
    }
  }
  return result;
}

/**
 * Stores bookmarks and reading positions in the local VS Code profile, keyed by document URI.
 * All mutations update memory synchronously and persist snapshots in order.
 */
export class ReaderStateStore {
  static readonly storageKey = STORAGE_KEY;

  private readonly state: LibraryData;
  private readonly deps: StoreDependencies;
  private persistChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly memento: MementoLike,
    deps: Partial<StoreDependencies> = {},
  ) {
    this.deps = {
      now: deps.now ?? (() => Date.now()),
      newId: deps.newId ?? (() => randomUUID()),
    };
    this.state = sanitizeLibrary(memento.get<unknown>(STORAGE_KEY, undefined));
  }

  getBookmarks(docKey: string): Bookmark[] {
    return (this.state.bookmarks.get(docKey) ?? []).map((bookmark) => ({ ...bookmark }));
  }

  getView(docKey: string): ReaderView | null {
    const view = this.state.views.get(docKey);
    return view ? { ...view } : null;
  }

  getGeneratedOutline(docKey: string): GeneratedOutline | null {
    const outline = this.state.outlines.get(docKey);
    return outline ? structuredClone(outline) : null;
  }

  async saveGeneratedOutline(docKey: string, raw: unknown): Promise<GeneratedOutline | null> {
    if (raw === null || raw === undefined) {
      if (this.state.outlines.delete(docKey)) {
        await this.commit();
      }
      return null;
    }
    const outline = sanitizeGeneratedOutline(raw);
    if (!outline) {
      return null;
    }
    if (JSON.stringify(this.state.outlines.get(docKey)) === JSON.stringify(outline)) {
      return structuredClone(outline);
    }
    this.state.outlines.set(docKey, outline);
    await this.commit();
    return structuredClone(outline);
  }

  addBookmark(
    docKey: string,
    page: number,
    title: unknown,
  ): Promise<{ bookmark: Bookmark; created: boolean }> {
    if (!isValidPage(page)) {
      return Promise.reject(new RangeError('页码无效'));
    }
    const list = this.state.bookmarks.get(docKey) ?? [];
    const existing = list.find((bookmark) => bookmark.page === page);
    if (existing) {
      return Promise.resolve({ bookmark: { ...existing }, created: false });
    }

    const bookmark: Bookmark = {
      id: this.deps.newId(),
      page,
      title: normalizeBookmarkTitle(title, page),
      createdAt: this.deps.now(),
    };
    list.push(bookmark);
    list.sort(compareBookmarks);
    this.state.bookmarks.set(docKey, list);
    return this.commit().then(() => ({ bookmark: { ...bookmark }, created: true }));
  }

  async renameBookmark(docKey: string, id: string, title: unknown): Promise<Bookmark | null> {
    const bookmark = this.state.bookmarks.get(docKey)?.find((item) => item.id === id);
    if (!bookmark) {
      return null;
    }
    const nextTitle = normalizeBookmarkTitle(title, bookmark.page);
    if (nextTitle === bookmark.title) {
      return { ...bookmark };
    }
    bookmark.title = nextTitle;
    await this.commit();
    return { ...bookmark };
  }

  async removeBookmark(docKey: string, id: string): Promise<Bookmark | null> {
    const list = this.state.bookmarks.get(docKey);
    if (!list) {
      return null;
    }
    const index = list.findIndex((bookmark) => bookmark.id === id);
    if (index === -1) {
      return null;
    }
    const [removed] = list.splice(index, 1);
    if (list.length === 0) {
      this.state.bookmarks.delete(docKey);
    }
    await this.commit();
    return removed ? { ...removed } : null;
  }

  async restoreBookmark(docKey: string, raw: unknown): Promise<boolean> {
    const bookmark = sanitizeBookmark(raw);
    if (!bookmark) {
      return false;
    }
    const list = this.state.bookmarks.get(docKey) ?? [];
    if (list.some((item) => item.id === bookmark.id || item.page === bookmark.page)) {
      return false;
    }
    list.push(bookmark);
    list.sort(compareBookmarks);
    this.state.bookmarks.set(docKey, list);
    await this.commit();
    return true;
  }

  async saveView(docKey: string, rawView: unknown): Promise<ReaderView> {
    const previous = this.state.views.get(docKey) ?? DEFAULT_VIEW;
    const next = normalizeReaderView(rawView, previous);
    if (!previous || previous.page !== next.page || previous.zoomMode !== next.zoomMode || previous.zoomPercent !== next.zoomPercent) {
      this.state.views.set(docKey, next);
      await this.commit();
    }
    return { ...next };
  }

  /** Resolves after all writes queued so far have been handed to the Memento. */
  async flush(): Promise<void> {
    await this.persistChain;
  }

  private serialize(): unknown {
    return {
      version: 1,
      bookmarks: Object.fromEntries(
        [...this.state.bookmarks.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, list]) => [key, list.map((bookmark) => ({ ...bookmark }))]),
      ),
      views: Object.fromEntries(
        [...this.state.views.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, view]) => [key, { ...view }]),
      ),
      outlines: Object.fromEntries(
        [...this.state.outlines.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, outline]) => [key, outline]),
      ),
    };
  }

  /**
   * Snapshots are stringified before queueing, so an earlier failed write cannot corrupt
   * a later one. A failed write rejects the caller's promise but the queue keeps going.
   */
  private commit(): Promise<void> {
    const snapshot = JSON.parse(JSON.stringify(this.serialize())) as unknown;
    const write = this.persistChain.catch(() => undefined).then(() => this.memento.update(STORAGE_KEY, snapshot));
    this.persistChain = write.catch(() => undefined);
    return write;
  }
}
