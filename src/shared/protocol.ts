/**
 * Types shared by the extension host and the webview.
 * Keep this file free of Node.js and DOM globals.
 */
import type { PdfEdit } from './edits';

export const THEME_IDS = ['auto', 'paper', 'sepia', 'warm', 'sage', 'mist', 'midnight'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const ZOOM_MODES = ['fit-width', 'fit-page', 'custom'] as const;
export type ZoomMode = (typeof ZOOM_MODES)[number];

export const DEFAULT_ZOOM_MODES = ['fit-width', 'fit-page'] as const;
export type DefaultZoomMode = (typeof DEFAULT_ZOOM_MODES)[number];

export const LANGUAGE_IDS = ['zh-CN', 'zh-TW', 'en', 'ko', 'ja'] as const;
export type LanguageId = (typeof LANGUAGE_IDS)[number];
export const LANGUAGE_SETTING_IDS = ['auto', ...LANGUAGE_IDS] as const;
export type LanguageSettingId = (typeof LANGUAGE_SETTING_IDS)[number];
export const DEFAULT_LANGUAGE: LanguageId = 'zh-CN';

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
  /** Effective interface language after resolving `auto` to the system language. */
  language: LanguageId;
  /** What the user selected: `auto` (follow the system) or a pinned locale. */
  languageMode: LanguageSettingId;
  /** The supported language that best matches the current system/VS Code language. */
  systemLanguage: LanguageId;
}

/** One entry of the document table of contents (built-in or generated). */
export interface OutlineEntry {
  title: string;
  /** 1-based PDF page number, or null when the entry is only a heading for its children. */
  page: number | null;
  children: OutlineEntry[];
}

export const OUTLINE_SOURCES = ['headings', 'bookmarks', 'pages'] as const;
export type OutlineSource = (typeof OUTLINE_SOURCES)[number];

/** A table of contents generated locally by the reader, stored per document. */
export interface GeneratedOutline {
  source: OutlineSource;
  entries: OutlineEntry[];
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
  /** Bundled Unicode fonts used to preview and embed edited text. */
  editFontScUri?: string;
  editFontKrUri?: string;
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

export function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === 'string' && (LANGUAGE_IDS as readonly string[]).includes(value);
}

export function isLanguageSettingId(value: unknown): value is LanguageSettingId {
  return value === 'auto' || isLanguageId(value);
}

/** Messages sent from the extension host to the webview. */
export type HostToWebviewMessage =
  | {
      type: 'init';
      resources: DocumentResources;
      bookmarks: Bookmark[];
      generatedOutline?: GeneratedOutline | null;
      /** Pending draft edits restored from a hot-exit backup. */
      edits?: PdfEdit[];
      /** Installed system font families offered by the text font picker. */
      systemFonts?: string[];
      view: ReaderView;
      settings: ReaderSettings;
    }
  | { type: 'bookmarksChanged'; bookmarks: Bookmark[] }
  | { type: 'themeChanged'; theme: ThemeId }
  | { type: 'languageChanged'; language: LanguageId; languageMode?: LanguageSettingId }
  | { type: 'editsChanged'; edits: PdfEdit[]; reload?: boolean }
  | { type: 'editsSaved' }
  | { type: 'hostThemeChanged' };

/** Messages sent from the webview to the extension host. */
export type WebviewToHostMessage =
  | { type: 'ready' }
  | { type: 'setTheme'; theme: ThemeId }
  | { type: 'setLanguage'; language: LanguageSettingId }
  | { type: 'addBookmark'; page: number; title: string }
  | { type: 'renameBookmark'; id: string; title: string }
  | { type: 'removeBookmark'; id: string }
  | { type: 'restoreBookmark'; bookmark: Bookmark }
  | { type: 'saveView'; view: ReaderView }
  | { type: 'saveGeneratedOutline'; outline: GeneratedOutline | null }
  | { type: 'setWindowFullscreen'; active: boolean }
  | { type: 'openLink'; url: string }
  | { type: 'updateEdits'; edits: PdfEdit[] }
  | { type: 'requestSave' }
  | { type: 'openFile' };
