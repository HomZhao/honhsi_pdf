/**
 * Types shared by the extension host and the webview.
 * Keep this file free of Node.js and DOM globals.
 */

export const THEME_IDS = ['auto', 'paper', 'sepia', 'warm', 'sage', 'mist', 'midnight'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const ZOOM_MODES = ['fit-width', 'fit-page', 'custom'] as const;
export type ZoomMode = (typeof ZOOM_MODES)[number];

export const DEFAULT_ZOOM_MODES = ['fit-width', 'fit-page'] as const;
export type DefaultZoomMode = (typeof DEFAULT_ZOOM_MODES)[number];

export const MIN_ZOOM_PERCENT = 25;
export const MAX_ZOOM_PERCENT = 400;
export const MAX_TITLE_LENGTH = 80;

export interface Bookmark {
  id: string;
  /** 1-based PDF page number. */
  page: number;
  title: string;
  /** Unix timestamp in milliseconds. */
  createdAt: number;
}

export interface ReaderView {
  page: number;
  zoomMode: ZoomMode;
  /** Effective zoom. Used as the starting point for zoom-in/out and custom zoom. */
  zoomPercent: number;
}

export const DEFAULT_VIEW: ReaderView = {
  page: 1,
  zoomMode: 'fit-width',
  zoomPercent: 100,
};

export interface ReaderSettings {
  theme: ThemeId;
  defaultZoom: DefaultZoomMode;
  restoreLastPage: boolean;
}

export interface DocumentResources {
  /** Human-readable file name. */
  name: string;
  /** Original document URI, useful for diagnostics and copy actions. */
  uri: string;
  pdfUri: string;
  workerUri: string;
  cMapUrl: string;
  standardFontDataUrl: string;
  wasmUrl: string;
  iccUrl: string;
}

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

export function isZoomMode(value: unknown): value is ZoomMode {
  return typeof value === 'string' && (ZOOM_MODES as readonly string[]).includes(value);
}

export function isDefaultZoomMode(value: unknown): value is DefaultZoomMode {
  return typeof value === 'string' && (DEFAULT_ZOOM_MODES as readonly string[]).includes(value);
}

/** Messages sent from the extension host to the webview. */
export type HostToWebviewMessage =
  | {
      type: 'init';
      resources: DocumentResources;
      bookmarks: Bookmark[];
      view: ReaderView;
      settings: ReaderSettings;
    }
  | { type: 'bookmarksChanged'; bookmarks: Bookmark[] }
  | { type: 'themeChanged'; theme: ThemeId }
  | { type: 'hostThemeChanged' };

/** Messages sent from the webview to the extension host. */
export type WebviewToHostMessage =
  | { type: 'ready' }
  | { type: 'setTheme'; theme: ThemeId }
  | { type: 'addBookmark'; page: number; title: string }
  | { type: 'renameBookmark'; id: string; title: string }
  | { type: 'removeBookmark'; id: string }
  | { type: 'restoreBookmark'; bookmark: Bookmark }
  | { type: 'saveView'; view: ReaderView }
  | { type: 'openLink'; url: string }
  | { type: 'openFile' };
