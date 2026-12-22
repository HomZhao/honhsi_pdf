import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  DEFAULT_LANGUAGE,
  DEFAULT_VIEW,
  LANGUAGE_SETTING_IDS,
  MAX_TITLE_LENGTH,
  MAX_ZOOM_PERCENT,
  MIN_ZOOM_PERCENT,
  isLanguageId,
  isLanguageSettingId,
  isThemeId,
  isZoomMode,
  type Bookmark,
  type DocumentResources,
  type GeneratedOutline,
  type HostToWebviewMessage,
  type LanguageId,
  type LanguageSettingId,
  type OutlineEntry,
  type ReaderSettings,
  type ReaderView,
  type ThemeId,
  type WebviewToHostMessage,
  type ZoomMode,
} from '../shared/protocol';
import {
  destinationTopCoordinate,
  normalizeExternalLink,
  resolveNamedActionPage,
} from '../shared/links';
import {
  countOutlineEntries,
  detectOutline,
  sanitizeGeneratedOutline,
  type OutlinePageText,
} from '../shared/outline';
import {
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_INK_COLOR,
  DEFAULT_INK_WIDTH,
  DEFAULT_TEXT_COLOR,
  DEFAULT_TEXT_FONT_SIZE,
  EDIT_COLOR_HEX,
  EDIT_TEXT_BASELINE_RATIO,
  EDIT_TEXT_LINE_HEIGHT,
  HIGHLIGHT_COLORS,
  HIGHLIGHT_OPACITY,
  INK_COLORS,
  INK_WIDTHS,
  MAX_EDIT_TEXT_LENGTH,
  MAX_INK_POINTS,
  MAX_PDF_EDITS,
  TEXT_COLORS,
  TEXT_FONT_SIZES,
  clonePdfEdits,
  isEditorTool,
  sanitizePdfEdits,
  type EditColor,
  type EditorTool,
  type HighlightEdit,
  type InkEdit,
  type PdfEdit,
  type ReplaceTextEdit,
  type TextEdit,
} from '../shared/edits';
import {
  LANGUAGE_NATIVE_NAMES,
  formatLocalizedBookmarkDate,
  getMessages,
  localizedZoomLabel,
  type Messages,
} from '../shared/i18n';
import { byId, el, makeIconButton } from './dom';
import { icon } from './icons';
import {
  clampNumber,
  clampPageValue,
  deriveTitleFromTextItems,
  formatZoomPercent,
  nextZoomPercent,
  roundZoom,
  truncateTitle,
  type PdfTextItemLike,
} from './readerUtils';
import {
  THEME_DEFINITIONS,
  applyPaletteToImageData,
  cssRgb,
  getViewerColors,
  resolveTheme,
  resolveThemePrimaryColor,
  rgbToCss,
  type ResolvedTheme,
  type ThemeEnvironment,
} from './theme';

const vscode = acquireVsCodeApi();
const brandLogoUri =
  document.querySelector<HTMLMetaElement>('meta[name="honhsi-logo"]')?.content?.trim() ?? '';

type PdfLoadingTask = ReturnType<typeof pdfjsLib.getDocument>;
type PdfDocument = Awaited<PdfLoadingTask['promise']>;
type PdfPage = Awaited<ReturnType<PdfDocument['getPage']>>;
type PdfRenderTask = ReturnType<PdfPage['render']>;
type PdfTextLayer = InstanceType<typeof pdfjsLib.TextLayer>;
type PdfOutlineNode = NonNullable<Awaited<ReturnType<PdfDocument['getOutline']>>>[number];
type PdfViewport = ReturnType<PdfPage['getViewport']>;

/** PDF points are 1/72 inch; CSS pixels are 1/96 inch. 100% zoom means "actual size". */
const PDF_TO_CSS = 96 / 72;
const MIN_SCALE = (MIN_ZOOM_PERCENT / 100) * PDF_TO_CSS;
const MAX_SCALE = (MAX_ZOOM_PERCENT / 100) * PDF_TO_CSS;
const MAX_RENDER_PIXELS = 10_000_000;
const MAX_RENDER_DPR = 2.25;
const RENDER_CONCURRENCY = 2;
const RENDER_MARGIN_PX = 900;
const AUTOSAVE_DELAY_MS = 160;
const MAX_OUTLINE_DEPTH = 12;
/** PDF.js `AnnotationType.LINK`. */
const PDF_LINK_ANNOTATION = 2;
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_EDIT_HISTORY = 80;

type PageStatus = 'idle' | 'queued' | 'rendering' | 'rendered' | 'error';
type SidebarTab = 'bookmarks' | 'outline' | 'edit';
type PopoverKind = 'theme' | 'zoom' | 'language';

interface PageDimensions {
  width: number;
  height: number;
}

interface LinkRectStyle {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PdfTextItemMeta {
  str: string;
  /** PDF.js text item transform: [a, b, c, d, x, y] in PDF user space. */
  transform: number[];
  width: number;
  height: number;
}

interface ReplaceComposerTarget {
  original: string;
  x: number;
  baselineY: number;
  fontSize: number;
  rectX: number;
  rectY: number;
  rectWidth: number;
  rectHeight: number;
  layoutWidth: number;
}

interface PageView {
  number: number;
  el: HTMLDivElement;
  dims: PageDimensions;
  cssWidth: number;
  cssHeight: number;
  scale: number;
  status: PageStatus;
  renderVersion: number;
  renderTask: PdfRenderTask | null;
  textLayerTask: PdfTextLayer | null;
  canvas: HTMLCanvasElement | null;
  textLayer: HTMLDivElement | null;
  linkLayer: HTMLDivElement | null;
  viewport: PdfViewport | null;
  textItems: Array<PdfTextItemMeta | null> | null;
}

interface HighlightInteraction {
  kind: 'highlight';
  pointerId: number;
  view: PageView;
  viewport: PdfViewport;
  start: [number, number];
  current: [number, number];
  preview: HTMLDivElement;
}

interface InkInteraction {
  kind: 'ink';
  pointerId: number;
  view: PageView;
  viewport: PdfViewport;
  points: Array<[number, number]>;
  path: SVGPathElement;
}

type EditInteraction = HighlightInteraction | InkInteraction;

interface TextComposerState {
  mode: 'insert' | 'replace';
  replace: ReplaceComposerTarget | null;
  view: PageView;
  viewport: PdfViewport;
  /** Top-left corner and width in PDF user-space points. */
  x: number;
  y: number;
  width: number;
  fontSize: number;
  color: EditColor;
  wrapper: HTMLDivElement;
  input: HTMLTextAreaElement;
  hint: HTMLSpanElement;
  addButton: HTMLButtonElement;
  cancelButton: HTMLButtonElement;
}

interface OutlineState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  items: OutlineEntry[];
}

interface ScrollAnchor {
  page: number;
  ratio: number;
}

interface PendingAddition {
  page: number;
  mode: 'edit' | 'toast';
}

interface ToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

interface UiState {
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
}

interface DomRefs {
  sidebarToggle: HTMLButtonElement;
  docName: HTMLSpanElement;
  prevPage: HTMLButtonElement;
  pageInput: HTMLInputElement;
  pageTotal: HTMLSpanElement;
  nextPage: HTMLButtonElement;
  zoomOut: HTMLButtonElement;
  zoomMenuBtn: HTMLButtonElement;
  zoomLabel: HTMLSpanElement;
  zoomIn: HTMLButtonElement;
  bookmarkToggle: HTMLButtonElement;
  themeBtn: HTMLButtonElement;
  themeDot: HTMLSpanElement;
  themeLabel: HTMLSpanElement;
  languageBtn: HTMLButtonElement;
  languageMenu: HTMLDivElement;
  languageOptions: HTMLDivElement;
  fullscreenBtn: HTMLButtonElement;
  fullscreenExit: HTMLButtonElement;
  sidebar: HTMLElement;
  scrim: HTMLButtonElement;
  tabs: HTMLButtonElement[];
  bookmarkTab: HTMLButtonElement;
  outlineTab: HTMLButtonElement;
  editTab: HTMLButtonElement;
  editCount: HTMLSpanElement;
  bookmarkCount: HTMLSpanElement;
  bookmarksPanel: HTMLElement;
  outlinePanel: HTMLElement;
  editPanel: HTMLElement;
  editorRoot: HTMLDivElement;
  addBookmarkBtn: HTMLButtonElement;
  bookmarksList: HTMLDivElement;
  generateOutlineBtn: HTMLButtonElement;
  generateOutlineLabel: HTMLSpanElement;
  clearOutlineBtn: HTMLButtonElement;
  outlineProgress: HTMLDivElement;
  outlineProgressLabel: HTMLSpanElement;
  outlineList: HTMLDivElement;
  viewer: HTMLDivElement;
  pages: HTMLDivElement;
  stateLayer: HTMLDivElement;
  themeMenu: HTMLDivElement;
  themeOptions: HTMLDivElement;
  zoomMenu: HTMLDivElement;
  toastRegion: HTMLDivElement;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeIncomingBookmarks(raw: unknown): Bookmark[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const result: Bookmark[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || typeof item.title !== 'string') {
      continue;
    }
    if (typeof item.page !== 'number' || !Number.isInteger(item.page) || item.page < 1) {
      continue;
    }
    result.push({
      id: item.id,
      page: item.page,
      title: item.title,
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : 0,
    });
  }
  return sortBookmarks(result);
}

function sortBookmarks(list: readonly Bookmark[]): Bookmark[] {
  return [...list].sort(
    (a, b) => a.page - b.page || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 KB';
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildShellMarkup(logoUri: string): string {
  const logoMarkup = logoUri
    ? `<img class="brand-logo" src="${escapeAttribute(logoUri)}" width="24" height="26" alt="">`
    : '<span class="brand-fallback" aria-hidden="true">h</span>';
  return `
  <header class="topbar" role="banner">
    <div class="topbar-left">
      <button id="sidebar-toggle" type="button" class="icon-btn" aria-label="收起侧栏" aria-controls="sidebar" aria-expanded="true" title="收起侧栏">${icon('panelLeft', 19)}</button>
      <div class="brand" aria-label="Honhsi PDF">
        <span class="brand-badge" aria-hidden="true">${logoMarkup}</span>
        <div class="doc-meta">
          <span id="doc-name" class="doc-name">正在打开…</span>
          <span class="doc-kind">PDF</span>
        </div>
      </div>
      <button id="language-btn" type="button" class="icon-btn language-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="language-menu" aria-label="更改界面语言" title="更改界面语言">${icon('globe', 18)}</button>
    </div>
    <div class="topbar-center" role="toolbar" aria-label="阅读控制" data-i18n-aria-label="readingControls">
      <div class="control-group page-nav" role="group" aria-label="翻页" data-i18n-aria-label="pageNav">
        <button id="prev-page" type="button" class="icon-btn sm" aria-label="上一页" data-i18n-aria-label="prevPage" title="上一页 (Alt + ←)" data-i18n-title="prevPageTitle" disabled>${icon('chevronLeft', 17)}</button>
        <label class="page-field" for="page-input">
          <span class="sr-only" data-i18n="currentPage">当前页</span>
          <input id="page-input" type="text" inputmode="numeric" maxlength="7" autocomplete="off" spellcheck="false" value="1" aria-label="当前页" disabled>
        </label>
        <span id="page-total" class="page-total" aria-hidden="true">/ 1</span>
        <button id="next-page" type="button" class="icon-btn sm" aria-label="下一页" data-i18n-aria-label="nextPage" title="下一页 (Alt + →)" data-i18n-title="nextPageTitle" disabled>${icon('chevronRight', 17)}</button>
      </div>
      <div class="control-group zoom-group" role="group" aria-label="缩放" data-i18n-aria-label="zoomControls">
        <button id="zoom-out" type="button" class="icon-btn sm" aria-label="缩小" data-i18n-aria-label="zoomOut" title="缩小" data-i18n-title="zoomOut" disabled>${icon('minus', 16)}</button>
        <button id="zoom-menu-btn" type="button" class="text-btn zoom-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="zoom-menu" aria-label="缩放方式" title="缩放方式" disabled>
          <span id="zoom-label">适合宽度</span>${icon('chevronDown', 13)}
        </button>
        <button id="zoom-in" type="button" class="icon-btn sm" aria-label="放大" data-i18n-aria-label="zoomIn" title="放大" data-i18n-title="zoomIn" disabled>${icon('plus', 16)}</button>
      </div>
    </div>
    <div class="topbar-right">
      <button id="bookmark-toggle" type="button" class="icon-btn bookmark-toggle" aria-label="添加书签" aria-pressed="false" title="添加书签 (B)" disabled>${icon('bookmark', 19)}</button>
      <button id="theme-btn" type="button" class="theme-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="theme-menu" aria-label="更改文档主题" title="更改文档主题">
        <span id="theme-dot" class="palette-dot" aria-hidden="true"></span>
        <span id="theme-label" class="theme-btn-label">跟随 VS Code</span>
        ${icon('chevronDown', 13)}
      </button>
      <button id="fullscreen-btn" type="button" class="icon-btn fullscreen-btn" aria-label="进入全屏 (F)" aria-pressed="false" title="进入全屏 (F)">${icon('maximize', 18)}</button>
    </div>
  </header>
  <div class="workspace">
    <aside id="sidebar" class="sidebar" aria-label="阅读导航" data-i18n-aria-label="readingNav">
      <div class="sidebar-tabs" role="tablist" aria-label="导航类型" data-i18n-aria-label="navType">
        <button id="tab-bookmarks" type="button" role="tab" class="sidebar-tab" aria-selected="true" aria-controls="bookmarks-panel" tabindex="0">
          ${icon('bookmark', 15)}<span data-i18n="tabBookmarks">书签</span><span id="bookmark-count" class="tab-count" hidden>0</span>
        </button>
        <button id="tab-outline" type="button" role="tab" class="sidebar-tab" aria-selected="false" aria-controls="outline-panel" tabindex="-1">
          ${icon('list', 16)}<span data-i18n="tabOutline">目录</span>
        </button>
        <button id="tab-edit" type="button" role="tab" class="sidebar-tab" aria-selected="false" aria-controls="edit-panel" tabindex="-1">
          ${icon('pencil', 15)}<span data-i18n="tabEdit">编辑</span><span id="edit-count" class="tab-count" hidden>0</span>
        </button>
      </div>
      <div class="sidebar-body">
        <section id="bookmarks-panel" class="sidebar-panel" role="tabpanel" aria-labelledby="tab-bookmarks">
          <button id="add-bookmark-btn" type="button" class="add-bookmark-btn" disabled>${icon('plus', 16)}<span>收藏当前页</span><kbd>B</kbd></button>
          <div id="bookmarks-list" class="bookmarks-list"></div>
        </section>
        <section id="outline-panel" class="sidebar-panel" role="tabpanel" aria-labelledby="tab-outline" hidden>
          <div class="outline-actions">
            <button id="generate-outline-btn" type="button" class="outline-generate-btn" title="自动识别文档中的标题，一键生成可点击跳转的目录" disabled>${icon('sparkles', 15)}<span id="generate-outline-label">一键生成目录</span></button>
            <button id="clear-outline-btn" type="button" class="outline-clear-btn" title="清除生成的目录" hidden>清除目录</button>
          </div>
          <div id="outline-progress" class="outline-progress" role="status" aria-live="polite" hidden>
            <span class="outline-progress-spinner" aria-hidden="true"></span>
            <span id="outline-progress-label" class="outline-progress-label">正在生成目录…</span>
          </div>
          <div id="outline-list" class="outline-list"></div>
        </section>
        <section id="edit-panel" class="sidebar-panel" role="tabpanel" aria-labelledby="tab-edit" hidden>
          <div id="editor-root" class="editor-panel"></div>
        </section>
      </div>
      <footer class="sidebar-footer"><span class="save-dot" aria-hidden="true"></span><span data-i18n="footerPrivacy">书签与阅读进度仅保存在本机</span></footer>
    </aside>
    <button id="sidebar-scrim" type="button" class="sidebar-scrim" aria-label="关闭侧栏" data-i18n-aria-label="closeSidebar" tabindex="-1" hidden></button>
    <main class="stage" aria-label="文档阅读区" data-i18n-aria-label="readingArea">
      <div id="viewer" class="viewer" tabindex="0" aria-label="PDF 文档内容" data-i18n-aria-label="pdfContent">
        <div id="pages" class="pages"></div>
      </div>
      <div id="state-layer" class="state-layer" hidden></div>
    </main>
  </div>
  <div id="theme-menu" class="popover theme-menu" role="menu" aria-label="文档主题" data-i18n-aria-label="themeMenuTitle" hidden>
    <div class="popover-heading"><span data-i18n="themeMenuTitle">文档主题</span><span class="popover-sub" data-i18n="themeMenuSub">纸张与墨色</span></div>
    <div id="theme-options" class="theme-options"></div>
  </div>
  <div id="language-menu" class="popover language-menu" role="menu" aria-label="界面语言" data-i18n-aria-label="languageMenuTitle" hidden>
    <div class="popover-heading"><span data-i18n="languageMenuTitle">界面语言</span><span class="popover-sub" data-i18n="languageMenuSub">选择阅读器界面语言</span></div>
    <div id="language-options" class="language-options"></div>
  </div>
  <div id="zoom-menu" class="popover zoom-menu" role="menu" aria-label="缩放方式" data-i18n-aria-label="zoomMenu" hidden></div>
  <button id="fullscreen-exit" type="button" class="fullscreen-exit" aria-label="退出全屏 (Esc)" title="退出全屏 (Esc)" hidden>${icon('minimize', 16)}<span>退出全屏</span><kbd>Esc</kbd></button>
  <div id="toast-region" class="toast-region" aria-live="polite" aria-atomic="true"></div>`;
}

class PdfReaderApp {
  private readonly app: HTMLDivElement;
  private readonly dom: DomRefs;

  private resources: DocumentResources | null = null;
  private settings: ReaderSettings = {
    theme: 'auto',
    defaultZoom: 'fit-width',
    restoreLastPage: true,
    language: DEFAULT_LANGUAGE,
    languageMode: 'auto',
    systemLanguage: DEFAULT_LANGUAGE,
  };
  private view: ReaderView = { ...DEFAULT_VIEW };
  private currentTheme: ThemeId = 'auto';
  private language: LanguageId = DEFAULT_LANGUAGE;
  private palette!: ResolvedTheme;
  private envSignature = '';
  private bookmarks: Bookmark[] = [];
  private currentPage = 1;
  private numPages = 0;
  private views: PageView[] = [];
  private outline: OutlineState = { status: 'idle', items: [] };
  private generatedOutline: GeneratedOutline | null = null;
  private outlineGenerating = false;
  private outlineGeneration = 0;

  private sidebarOpen = true;
  private sidebarTab: SidebarTab = 'bookmarks';
  private fullscreen = false;
  private editingBookmarkId: string | null = null;
  private pendingAddition: PendingAddition | null = null;
  private pendingAdditionTimer: number | null = null;
  private addingBookmark = false;

  private pdf: PdfDocument | null = null;
  private loadingTask: PdfLoadingTask | null = null;
  private loadGeneration = 0;
  private docReady = false;
  private pendingPasswordUpdate: ((password: string) => void) | null = null;

  private renderEpoch = 0;
  private pendingPages = new Set<number>();
  private activeRenders = 0;
  private pageObserver: IntersectionObserver | null = null;
  private viewerResizeObserver: ResizeObserver | null = null;
  private bodyObserver: MutationObserver | null = null;
  private envRefreshScheduled = false;
  private envObserverRaf: number | null = null;

  private popover: { kind: PopoverKind; menu: HTMLDivElement; trigger: HTMLButtonElement } | null = null;
  private toastTimer: number | null = null;
  private saveViewTimer: number | null = null;
  private resizeTimer: number | null = null;
  private pageDetectRaf: number | null = null;
  private lastWheelZoomAt = 0;

  private edits: PdfEdit[] = [];
  private undoStack: PdfEdit[][] = [];
  private redoStack: PdfEdit[][] = [];
  private editorTool: EditorTool = 'select';
  private highlightColor: EditColor = DEFAULT_HIGHLIGHT_COLOR;
  private inkColor: EditColor = DEFAULT_INK_COLOR;
  private inkWidth: number = DEFAULT_INK_WIDTH;
  private textColor: EditColor = DEFAULT_TEXT_COLOR;
  private textFontSize: number = DEFAULT_TEXT_FONT_SIZE;
  private editSequence = 0;
  private editInteraction: EditInteraction | null = null;
  private textComposer: TextComposerState | null = null;
  private documentRevision = 0;
  private savingEdits = false;

  constructor() {
    this.app = byId<HTMLDivElement>('app');
    this.app.className = 'app';
    this.app.setAttribute('aria-busy', 'true');
    this.app.innerHTML = buildShellMarkup(brandLogoUri);
    this.dom = this.cacheDom();
    this.app.dataset.language = this.language;
    document.documentElement.lang = this.language;

    const stored = this.readUiState();
    this.sidebarOpen = stored?.sidebarOpen ?? window.innerWidth >= 960;
    this.sidebarTab = stored?.sidebarTab ?? 'bookmarks';

    this.applyTheme('auto', { rerender: false });
    this.bindEvents();
    this.setSidebarOpen(this.sidebarOpen, false);
    this.setSidebarTab(this.sidebarTab, false);
    this.updateCurrentPageUi();
    this.updateZoomControls();
    this.updateBookmarkControls();
    this.updateFullscreenUi();
    this.updateLanguageButton();
    this.renderOutline();
    this.app.dataset.editorTool = this.editorTool;
    this.renderEditorPanel();
    this.updateEditCount();
    this.observeViewport();
    this.observeHostEnvironment();

    this.post({ type: 'ready' });
  }

  // ---------------------------------------------------------------------------
  // Bootstrap, DOM references, and UI persistence
  // ---------------------------------------------------------------------------

  private cacheDom(): DomRefs {
    const bookmarkTab = byId<HTMLButtonElement>('tab-bookmarks');
    const outlineTab = byId<HTMLButtonElement>('tab-outline');
    const editTab = byId<HTMLButtonElement>('tab-edit');
    return {
      sidebarToggle: byId('sidebar-toggle'),
      docName: byId('doc-name'),
      prevPage: byId('prev-page'),
      pageInput: byId('page-input'),
      pageTotal: byId('page-total'),
      nextPage: byId('next-page'),
      zoomOut: byId('zoom-out'),
      zoomMenuBtn: byId('zoom-menu-btn'),
      zoomLabel: byId('zoom-label'),
      zoomIn: byId('zoom-in'),
      bookmarkToggle: byId('bookmark-toggle'),
      themeBtn: byId('theme-btn'),
      themeDot: byId('theme-dot'),
      themeLabel: byId('theme-label'),
      languageBtn: byId('language-btn'),
      languageMenu: byId('language-menu'),
      languageOptions: byId('language-options'),
      fullscreenBtn: byId('fullscreen-btn'),
      fullscreenExit: byId('fullscreen-exit'),
      sidebar: byId('sidebar'),
      scrim: byId('sidebar-scrim'),
      tabs: [bookmarkTab, outlineTab, editTab],
      bookmarkTab,
      outlineTab,
      editTab,
      editCount: byId('edit-count'),
      bookmarkCount: byId('bookmark-count'),
      bookmarksPanel: byId('bookmarks-panel'),
      outlinePanel: byId('outline-panel'),
      editPanel: byId('edit-panel'),
      editorRoot: byId('editor-root'),
      addBookmarkBtn: byId('add-bookmark-btn'),
      bookmarksList: byId('bookmarks-list'),
      generateOutlineBtn: byId('generate-outline-btn'),
      generateOutlineLabel: byId('generate-outline-label'),
      clearOutlineBtn: byId('clear-outline-btn'),
      outlineProgress: byId('outline-progress'),
      outlineProgressLabel: byId('outline-progress-label'),
      outlineList: byId('outline-list'),
      viewer: byId('viewer'),
      pages: byId('pages'),
      stateLayer: byId('state-layer'),
      themeMenu: byId('theme-menu'),
      themeOptions: byId('theme-options'),
      zoomMenu: byId('zoom-menu'),
      toastRegion: byId('toast-region'),
    };
  }

  private readUiState(): UiState | null {
    try {
      const raw = vscode.getState();
      if (!isRecord(raw)) {
        return null;
      }
      const open = typeof raw.sidebarOpen === 'boolean' ? raw.sidebarOpen : null;
      const tab =
        raw.sidebarTab === 'outline' || raw.sidebarTab === 'bookmarks' || raw.sidebarTab === 'edit'
          ? raw.sidebarTab
          : null;
      if (open === null && tab === null) {
        return null;
      }
      return {
        sidebarOpen: open ?? window.innerWidth >= 960,
        sidebarTab: tab ?? 'bookmarks',
      };
    } catch {
      return null;
    }
  }

  private persistUiState(): void {
    try {
      vscode.setState({ sidebarOpen: this.sidebarOpen, sidebarTab: this.sidebarTab });
    } catch {
      // State persistence is a convenience; the reader remains fully functional without it.
    }
  }

  private get t(): Messages {
    return getMessages(this.language);
  }

  private post(message: WebviewToHostMessage): void {
    vscode.postMessage(message);
  }

  // ---------------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------------

  private bindEvents(): void {
    window.addEventListener('message', (event: MessageEvent) => {
      this.handleHostMessage(event.data);
    });
    window.addEventListener('keydown', (event: KeyboardEvent) => this.handleGlobalKeydown(event));
    window.addEventListener('resize', () => this.handleWindowResize());
    window.addEventListener('pagehide', () => this.flushSaveView());
    window.addEventListener('beforeunload', () => this.flushSaveView());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.flushSaveView();
      }
    });
    document.addEventListener(
      'pointerdown',
      (event: PointerEvent) => {
        const current = this.popover;
        if (!current) {
          return;
        }
        const target = event.target as Node | null;
        if (target && (current.menu.contains(target) || current.trigger.contains(target))) {
          return;
        }
        this.closePopover(false);
      },
      true,
    );

    this.dom.sidebarToggle.addEventListener('click', () => this.setSidebarOpen(!this.sidebarOpen));
    this.dom.scrim.addEventListener('click', () => this.setSidebarOpen(false));
    this.dom.prevPage.addEventListener('click', () => this.jumpToPage(this.currentPage - 1));
    this.dom.nextPage.addEventListener('click', () => this.jumpToPage(this.currentPage + 1));

    this.dom.pageInput.addEventListener('focus', () => this.dom.pageInput.select());
    this.dom.pageInput.addEventListener('input', () => {
      const cleaned = this.dom.pageInput.value.replace(/[^\d]/g, '').slice(0, 7);
      if (cleaned !== this.dom.pageInput.value) {
        this.dom.pageInput.value = cleaned;
      }
    });
    this.dom.pageInput.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        this.commitPageInput();
        this.dom.pageInput.select();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.dom.pageInput.value = String(this.currentPage);
        this.dom.pageInput.blur();
        this.dom.viewer.focus({ preventScroll: true });
      }
    });
    this.dom.pageInput.addEventListener('blur', () => this.commitPageInput());

    this.dom.zoomOut.addEventListener('click', () => this.zoomBy('out'));
    this.dom.zoomIn.addEventListener('click', () => this.zoomBy('in'));
    this.dom.zoomMenuBtn.addEventListener('click', () => this.togglePopover('zoom'));
    this.dom.themeBtn.addEventListener('click', () => this.togglePopover('theme'));
    this.dom.languageBtn.addEventListener('click', () => this.togglePopover('language'));
    this.dom.bookmarkToggle.addEventListener('click', () => this.toggleBookmarkAtCurrentPage());
    this.dom.addBookmarkBtn.addEventListener('click', () => this.handleAddBookmarkButton());
    this.dom.fullscreenBtn.addEventListener('click', () => {
      this.setFullscreen(!this.fullscreen, { restoreFocus: false });
    });
    this.dom.fullscreenExit.addEventListener('click', () => {
      this.setFullscreen(false, { restoreFocus: true });
    });
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) {
        if (this.fullscreen) {
          this.setFullscreen(false, { nativeChange: true });
        }
      } else if (!this.fullscreen) {
        // The browser fulfilled a pending request after the reader already left the mode.
        this.exitNativeFullscreen();
      }
    });
    this.dom.generateOutlineBtn.addEventListener('click', () => {
      void this.handleGenerateOutline();
    });
    this.dom.clearOutlineBtn.addEventListener('click', () => this.handleClearGeneratedOutline());

    this.dom.bookmarkTab.addEventListener('click', () => this.setSidebarTab('bookmarks'));
    this.dom.outlineTab.addEventListener('click', () => this.setSidebarTab('outline'));
    this.dom.editTab.addEventListener('click', () => this.setSidebarTab('edit'));
    for (const tab of this.dom.tabs) {
      tab.addEventListener('keydown', (event: KeyboardEvent) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
          return;
        }
        event.preventDefault();
        const current = Math.max(0, this.dom.tabs.indexOf(tab));
        const offset = event.key === 'ArrowRight' ? 1 : -1;
        const nextIndex = (current + offset + this.dom.tabs.length) % this.dom.tabs.length;
        const nextTab = this.dom.tabs[nextIndex]!;
        const next = nextTab === this.dom.editTab ? 'edit' : nextTab === this.dom.outlineTab ? 'outline' : 'bookmarks';
        this.setSidebarTab(next);
        nextTab.focus();
      });
    }

    this.dom.editorRoot.addEventListener('click', (event: MouseEvent) => {
      this.handleEditorPanelClick(event);
    });
    this.dom.pages.addEventListener('pointerdown', (event: PointerEvent) => {
      this.handlePagesPointerDown(event);
    });
    window.addEventListener('pointermove', (event: PointerEvent) => {
      this.handleEditPointerMove(event);
    });
    window.addEventListener('pointerup', (event: PointerEvent) => {
      this.handleEditPointerUp(event);
    });
    window.addEventListener('pointercancel', (event: PointerEvent) => {
      if (this.editInteraction?.pointerId === event.pointerId) {
        this.cancelEditInteraction();
      }
    });

    this.dom.bookmarksList.addEventListener('click', (event: MouseEvent) => this.handleBookmarkClick(event));
    this.dom.bookmarksList.addEventListener('keydown', (event: KeyboardEvent) =>
      this.handleBookmarkInputKeydown(event),
    );
    this.dom.bookmarksList.addEventListener('focusout', (event: FocusEvent) =>
      this.handleBookmarkInputBlur(event),
    );
    this.dom.outlineList.addEventListener('click', (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>('[data-outline-page]');
      if (!target) {
        return;
      }
      this.jumpToPage(Number(target.dataset.outlinePage));
    });

    this.dom.themeOptions.addEventListener('click', (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>('[data-theme-id]');
      const nextTheme = target?.dataset.themeId;
      if (!isThemeId(nextTheme)) {
        return;
      }
      this.closePopover(true);
      if (nextTheme !== this.currentTheme || nextTheme !== this.settings.theme) {
        this.settings = { ...this.settings, theme: nextTheme };
        this.applyTheme(nextTheme, { rerender: true });
        this.post({ type: 'setTheme', theme: nextTheme });
      }
    });
    this.dom.languageOptions.addEventListener('click', (event: MouseEvent) => {
      const target = (event.target as Element | null)?.closest<HTMLElement>('[data-language-id]');
      const nextSetting = target?.dataset.languageId;
      if (!isLanguageSettingId(nextSetting)) {
        return;
      }
      this.closePopover(true);
      if (nextSetting !== this.settings.languageMode) {
        this.settings = { ...this.settings, languageMode: nextSetting };
        this.post({ type: 'setLanguage', language: nextSetting });
        const effective =
          nextSetting === 'auto' ? this.settings.systemLanguage : nextSetting;
        this.applyLanguage(effective);
        this.showToast(this.t.language.switched(LANGUAGE_NATIVE_NAMES[effective]));
      }
    });

    this.dom.zoomMenu.addEventListener('click', (event: MouseEvent) => {
      const target = event.target as Element | null;
      // Scope to actual menu options: #app also carries data-zoom-mode and data-theme
      // attributes for styling/tests, so a bare closest('[data-zoom-mode]') would match it.
      const modeButton = target?.closest<HTMLElement>('.zoom-option[data-zoom-mode]');
      if (modeButton) {
        const mode = modeButton.dataset.zoomMode;
        if (mode === 'fit-width' || mode === 'fit-page') {
          this.closePopover(true);
          this.setZoomMode(mode);
        }
        return;
      }
      const percentButton = target?.closest<HTMLElement>('.zoom-chip[data-zoom-percent]');
      if (percentButton) {
        const value = Number(percentButton.dataset.zoomPercent);
        if (Number.isFinite(value)) {
          this.closePopover(true);
          this.setCustomZoom(value);
        }
      }
    });
    this.bindMenuNavigation(this.dom.themeMenu);
    this.bindMenuNavigation(this.dom.zoomMenu);
    this.bindMenuNavigation(this.dom.languageMenu);

    this.dom.viewer.addEventListener('scroll', () => this.schedulePageDetection(), { passive: true });
    this.dom.viewer.addEventListener('wheel', (event: WheelEvent) => this.handleViewerWheel(event), {
      passive: false,
    });
    this.dom.pages.addEventListener('click', (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (this.editorTool !== 'select') {
        event.preventDefault();
        return;
      }
      const link = target?.closest<HTMLAnchorElement>('a.pdf-link');
      if (link && this.dom.pages.contains(link)) {
        event.preventDefault();
        this.activatePdfLink(link);
        return;
      }
      const retry = target?.closest<HTMLElement>('[data-retry-page]');
      if (retry) {
        const page = Number(retry.dataset.retryPage);
        if (Number.isFinite(page)) {
          this.enqueueRender(page, true);
        }
      }
    });
    this.dom.pages.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key !== 'Enter') {
        return;
      }
      if (this.editorTool !== 'select') {
        return;
      }
      const target = event.target as Element | null;
      const link = target?.closest<HTMLAnchorElement>('a.pdf-link');
      if (!link || !this.dom.pages.contains(link)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.activatePdfLink(link);
    });
  }

  private bindMenuNavigation(menu: HTMLDivElement): void {
    menu.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Tab') {
        this.closePopover(false);
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        return;
      }
      const items = Array.from(
        menu.querySelectorAll<HTMLElement>('[role="menuitemradio"], .zoom-chip'),
      ).filter((item) => !(item as HTMLButtonElement).disabled);
      if (items.length === 0) {
        return;
      }
      event.preventDefault();
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      let index = active ? items.indexOf(active) : -1;
      if (event.key === 'Home') {
        index = 0;
      } else if (event.key === 'End') {
        index = items.length - 1;
      } else if (event.key === 'ArrowDown') {
        index = (index + 1 + items.length) % items.length;
      } else {
        index = (index - 1 + items.length) % items.length;
      }
      items[index]?.focus({ preventScroll: true });
    });
  }

  // ---------------------------------------------------------------------------
  // Host messages and loading lifecycle
  // ---------------------------------------------------------------------------

  private handleHostMessage(raw: unknown): void {
    if (!isRecord(raw) || typeof raw.type !== 'string') {
      return;
    }
    switch (raw.type) {
      case 'init': {
        const message = raw as unknown as Extract<HostToWebviewMessage, { type: 'init' }>;
        void this.handleInit(message).catch((error: unknown) => {
          console.error('[Honhsi PDF] 初始化失败', error);
          this.showError(this.t.loading.initError);
        });
        break;
      }
      case 'bookmarksChanged': {
        const next = sanitizeIncomingBookmarks(raw.bookmarks);
        if (next) {
          this.handleBookmarksChanged(next);
        }
        break;
      }
      case 'themeChanged': {
        if (isThemeId(raw.theme)) {
          this.applyHostTheme(raw.theme);
        }
        break;
      }
      case 'languageChanged': {
        const nextLanguage = isLanguageId(raw.language) ? raw.language : this.language;
        const nextMode = isLanguageSettingId(raw.languageMode)
          ? raw.languageMode
          : this.settings.languageMode;
        if (nextLanguage !== this.language || nextMode !== this.settings.languageMode) {
          this.settings = { ...this.settings, language: nextLanguage, languageMode: nextMode };
          this.applyLanguage(nextLanguage);
        }
        break;
      }
      case 'editsChanged': {
        const next = sanitizePdfEdits(raw.edits);
        if (!next) {
          break;
        }
        this.replaceEditsFromHost(next);
        if (raw.reload === true) {
          this.documentRevision += 1;
          void this.loadDocument();
        }
        break;
      }
      case 'editsSaved': {
        void this.handleEditsSaved();
        break;
      }
      case 'hostThemeChanged': {
        this.refreshEnvironmentFromHost();
        break;
      }
      default:
        break;
    }
  }

  private async handleInit(message: Extract<HostToWebviewMessage, { type: 'init' }>): Promise<void> {
    this.resources = message.resources;
    this.ensureEditFonts(message.resources);
    const initialLanguage = isLanguageId(message.settings?.language)
      ? message.settings.language
      : DEFAULT_LANGUAGE;
    const initialMode = isLanguageSettingId(message.settings?.languageMode)
      ? message.settings.languageMode
      : isLanguageId(message.settings?.language)
        ? message.settings.language
        : 'auto';
    this.settings = {
      theme: isThemeId(message.settings?.theme) ? message.settings.theme : 'auto',
      defaultZoom: message.settings?.defaultZoom === 'fit-page' ? 'fit-page' : 'fit-width',
      restoreLastPage: message.settings?.restoreLastPage !== false,
      language: initialLanguage,
      languageMode: initialMode,
      systemLanguage: isLanguageId(message.settings?.systemLanguage)
        ? message.settings.systemLanguage
        : initialLanguage,
    };
    this.bookmarks = sanitizeIncomingBookmarks(message.bookmarks) ?? [];
    this.generatedOutline = sanitizeGeneratedOutline(message.generatedOutline);
    this.edits = sanitizePdfEdits(message.edits) ?? [];
    this.undoStack = [];
    this.redoStack = [];
    this.editorTool = 'select';
    this.app.dataset.editorTool = this.editorTool;
    this.cancelEditInteraction();
    this.cancelTextComposer();
    this.textComposer = null;
    this.savingEdits = false;
    this.documentRevision = 0;
    this.editSequence = this.edits.length;
    this.outlineGeneration += 1;
    this.outlineGenerating = false;
    this.setOutlineProgress(null);
    const incoming = message.view ?? DEFAULT_VIEW;
    this.view = {
      page: clampPageValue(incoming.page, Number.MAX_SAFE_INTEGER),
      zoomMode: isZoomMode(incoming.zoomMode) ? incoming.zoomMode : this.settings.defaultZoom,
      zoomPercent: roundZoom(incoming.zoomPercent),
    };
    if (!this.settings.restoreLastPage) {
      this.view.page = 1;
    }
    this.currentPage = this.view.page;
    this.app.dataset.currentPage = String(this.currentPage);
    this.dom.docName.textContent = this.resources.name;
    this.dom.docName.title = this.resources.uri;
    document.title = `${this.resources.name} · Honhsi PDF`;
    pdfjsLib.GlobalWorkerOptions.workerSrc = this.resources.workerUri;

    this.applyLanguage(this.settings.language);
    this.applyTheme(this.settings.theme, { rerender: false });
    this.renderBookmarks();
    this.updateBookmarkControls();
    this.setSidebarOpen(this.sidebarOpen, false);
    this.setSidebarTab(this.sidebarTab, false);
    this.updateCurrentPageUi();
    this.updateZoomControls();
    await this.loadDocument();
  }

  /** Registers the bundled Noto subsets for exact multilingual text previews. */
  private ensureEditFonts(resources: DocumentResources): void {
    const escapeUrl = (uri: string): string => uri.replace(/["\\\r\n]/g, '');
    const rules: string[] = [];
    if (resources.editFontScUri) {
      rules.push(
        `@font-face{font-family:"Honhsi Noto Sans SC";src:url("${escapeUrl(resources.editFontScUri)}") format("woff2");font-weight:400;font-style:normal;font-display:swap;}`,
      );
    }
    if (resources.editFontKrUri) {
      rules.push(
        `@font-face{font-family:"Honhsi Noto Sans KR";src:url("${escapeUrl(resources.editFontKrUri)}") format("woff2");font-weight:400;font-style:normal;font-display:swap;}`,
      );
    }
    if (rules.length === 0) {
      return;
    }
    let style = document.getElementById('honhsi-edit-fonts');
    if (!(style instanceof HTMLStyleElement)) {
      style = document.createElement('style');
      style.id = 'honhsi-edit-fonts';
      document.head.append(style);
    }
    style.textContent = rules.join('\n');
  }

  private async loadDocument(): Promise<void> {
    const generation = ++this.loadGeneration;
    const resources = this.resources;
    if (!resources) {
      return;
    }
    this.releaseDocument();
    this.clearPendingAddition();
    this.addingBookmark = false;
    this.outlineGeneration += 1;
    this.outlineGenerating = false;
    this.setOutlineProgress(null);
    this.docReady = false;
    this.updateFullscreenUi();
    this.numPages = 0;
    this.outline = { status: 'loading', items: [] };
    this.renderOutline();
    this.updateCurrentPageUi();
    this.updateZoomControls();
    this.updateBookmarkControls();
    this.app.dataset.ready = 'false';
    this.app.setAttribute('aria-busy', 'true');
    this.showLoading(this.t.loading.openingTitle, this.t.loading.readingDetail);

    let task: PdfLoadingTask;
    try {
      const pdfUrl =
        this.documentRevision > 0
          ? `${resources.pdfUri}${resources.pdfUri.includes('?') ? '&' : '?'}honhsiRevision=${this.documentRevision}`
          : resources.pdfUri;
      task = pdfjsLib.getDocument({
        url: pdfUrl,
        cMapUrl: resources.cMapUrl,
        cMapPacked: true,
        standardFontDataUrl: resources.standardFontDataUrl,
        wasmUrl: resources.wasmUrl,
        iccUrl: resources.iccUrl,
      });
    } catch (error) {
      console.error('[Honhsi PDF] getDocument failed', error);
      if (generation === this.loadGeneration) {
        this.showError(this.describeLoadError(error));
      }
      return;
    }
    this.loadingTask = task;
    task.onProgress = (progress: { loaded: number; total: number }) => {
      if (generation !== this.loadGeneration || !this.isShowingLoading()) {
        return;
      }
      if (progress.total > 0) {
        const fraction = clampNumber(progress.loaded / progress.total, 0, 1);
        this.setLoadingProgress(
          fraction,
          this.t.loading.progressRead(formatBytes(progress.loaded), formatBytes(progress.total)),
        );
      } else {
        this.setLoadingProgress(null, this.t.loading.readingDetail);
      }
    };
    task.onPassword = (updatePassword: (password: string) => void, reason: number) => {
      if (generation !== this.loadGeneration) {
        return;
      }
      this.pendingPasswordUpdate = updatePassword;
      this.showPasswordPrompt(reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
    };

    try {
      const pdf = await task.promise;
      if (generation !== this.loadGeneration) {
        void task.destroy().catch(() => undefined);
        return;
      }
      this.pendingPasswordUpdate = null;
      await this.setupDocument(pdf, generation);
    } catch (error) {
      if (generation !== this.loadGeneration) {
        return;
      }
      if ((error as { name?: string } | null)?.name === 'PasswordException') {
        return;
      }
      console.error('[Honhsi PDF] 加载失败', error);
      this.showError(this.describeLoadError(error));
    }
  }

  private releaseDocument(): void {
    this.renderEpoch += 1;
    this.cancelEditInteraction();
    this.cancelTextComposer();
    this.pageObserver?.disconnect();
    this.pageObserver = null;
    for (const view of this.views) {
      this.cancelViewRender(view);
    }
    this.views = [];
    this.pendingPages.clear();
    this.dom.pages.replaceChildren();
    this.pdf = null;
    if (this.loadingTask) {
      const previous = this.loadingTask;
      this.loadingTask = null;
      void previous.destroy().catch(() => undefined);
    }
    this.pendingPasswordUpdate = null;
    this.docReady = false;
    this.savingEdits = false;
  }

  private async setupDocument(pdf: PdfDocument, generation: number): Promise<void> {
    this.pdf = pdf;
    const total = pdf.numPages;
    if (!Number.isFinite(total) || total < 1) {
      throw new Error('PDF has no pages');
    }
    this.numPages = total;
    this.showLoading(this.t.loading.layoutTitle, this.t.loading.layoutProgress(0, total));

    const dims: PageDimensions[] = new Array<PageDimensions>(total);
    let nextIndex = 1;
    let done = 0;
    const worker = async (): Promise<void> => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index > total) {
          return;
        }
        const page = await pdf.getPage(index);
        if (generation !== this.loadGeneration) {
          return;
        }
        const viewport = page.getViewport({ scale: 1 });
        dims[index - 1] = { width: viewport.width, height: viewport.height };
        done += 1;
        if (this.isShowingLoading()) {
          this.setLoadingProgress(done / total, this.t.loading.layoutProgress(done, total));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, total) }, () => worker()));
    if (generation !== this.loadGeneration) {
      return;
    }
    if (dims.some((dimension) => !dimension)) {
      throw new Error('Could not read page dimensions');
    }

    const fragment = document.createDocumentFragment();
    this.views = dims.map((dimension, index) => {
      const pageView = this.createPageView(index + 1, dimension);
      fragment.append(pageView.el);
      return pageView;
    });
    this.dom.pages.replaceChildren(fragment);
    this.docReady = true;
    this.renderEditorPanel();
    this.updateFullscreenUi();
    this.app.dataset.ready = 'true';
    this.app.dataset.totalPages = String(total);
    this.app.setAttribute('aria-busy', 'false');
    this.hideStateLayer();

    void this.loadOutline(pdf, generation);
    this.updateOutlineControls();

    const initialPage = clampPageValue(this.view.page, total);
    this.layoutPages(null);
    this.setupPageObserver();
    this.jumpToPage(initialPage, { announce: false });
    this.updateCurrentPageUi();
    this.updateZoomControls();
    this.updateBookmarkControls();
    this.renderBookmarks();
    if (this.sidebarOpen) {
      this.scrollActiveBookmarkIntoView();
    }
  }

  private createPageView(pageNumber: number, dims: PageDimensions): PageView {
    const pageEl = el('div', 'pdf-page');
    pageEl.dataset.page = String(pageNumber);
    pageEl.dataset.status = 'idle';
    pageEl.dataset.rendered = 'false';
    pageEl.setAttribute('role', 'group');
    pageEl.setAttribute('aria-label', this.t.pageStatus(pageNumber, this.numPages));
    const loading = el('div', 'page-loading');
    loading.setAttribute('aria-hidden', 'true');
    loading.append(el('span', 'page-spinner'));
    pageEl.append(loading);
    return {
      number: pageNumber,
      el: pageEl,
      dims,
      cssWidth: 0,
      cssHeight: 0,
      scale: 0,
      status: 'idle',
      renderVersion: 0,
      renderTask: null,
      textLayerTask: null,
      canvas: null,
      textLayer: null,
      linkLayer: null,
      viewport: null,
      textItems: null,
    };
  }

  private describeLoadError(error: unknown): string {
    const name = (error as { name?: string } | null)?.name ?? '';
    if (name === 'InvalidPDFException') {
      return this.t.errors.invalidPdf;
    }
    if (name === 'MissingPDFException') {
      return this.t.errors.missingPdf;
    }
    if (name === 'UnexpectedResponseException' || name === 'ResponseException') {
      return this.t.errors.unexpectedResponse;
    }
    return this.t.errors.generic;
  }

  // ---------------------------------------------------------------------------
  // Loading / password / error overlays
  // ---------------------------------------------------------------------------

  private isShowingLoading(): boolean {
    return this.dom.stateLayer.querySelector('.loading-card') !== null;
  }

  private showLoading(title: string, detail: string): void {
    const file = this.resources?.name ?? '';
    this.dom.stateLayer.hidden = false;
    this.dom.stateLayer.innerHTML = `
      <div class="state-card loading-card" role="status" aria-live="polite">
        <div class="state-icon loading-icon"><span class="state-spinner" aria-hidden="true"></span></div>
        <h2 id="state-title"></h2>
        <p class="state-filename" id="state-file"></p>
        <div class="progress-track" role="progressbar" aria-label="${escapeAttribute(this.t.loading.progressAria)}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill" id="state-progress"></div>
        </div>
        <p class="state-note" id="state-detail"></p>
      </div>`;
    byId('state-title').textContent = title;
    const fileEl = byId('state-file');
    fileEl.textContent = file;
    fileEl.hidden = !file;
    byId('state-detail').textContent = detail;
    this.setLoadingProgress(null);
  }

  private setLoadingProgress(fraction: number | null, detail?: string): void {
    const fill = this.dom.stateLayer.querySelector<HTMLElement>('.progress-fill');
    if (!fill) {
      return;
    }
    const track = fill.parentElement;
    if (fraction === null) {
      fill.style.width = '36%';
      fill.classList.add('is-indeterminate');
      track?.removeAttribute('aria-valuenow');
    } else {
      const percent = Math.round(clampNumber(fraction, 0, 1) * 100);
      fill.classList.remove('is-indeterminate');
      fill.style.width = `${percent}%`;
      track?.setAttribute('aria-valuenow', String(percent));
    }
    if (detail !== undefined) {
      const detailEl = this.dom.stateLayer.querySelector<HTMLElement>('.state-note');
      if (detailEl) {
        detailEl.textContent = detail;
      }
    }
  }

  private showPasswordPrompt(isIncorrect: boolean): void {
    const t = this.t.password;
    this.dom.stateLayer.hidden = false;
    this.dom.stateLayer.innerHTML = `
      <form id="password-form" class="state-card password-card" novalidate>
        <div class="state-icon password-icon">${icon('lock', 22)}</div>
        <h2>${t.title}</h2>
        <p>${t.body}</p>
        <p class="state-filename">${this.escapeHtml(this.resources?.name ?? '')}</p>
        <label class="password-field" for="pdf-password">
          <span class="password-label">${t.label}</span>
          <span class="password-control">
            <input id="pdf-password" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="password-error" required>
            <button id="password-visibility" type="button" class="icon-btn password-visibility" aria-label="${escapeAttribute(t.show)}" title="${escapeAttribute(t.show)}">${icon('eye', 17)}</button>
          </span>
        </label>
        <p id="password-error" class="password-error" role="alert" ${isIncorrect ? '' : 'hidden'}>${t.incorrect}</p>
        <div class="password-actions">
          <button id="password-cancel" type="button" class="btn-link">${t.cancel}</button>
          <button id="password-submit" type="submit" class="btn-primary">${t.submit}</button>
        </div>
        <p class="password-hint">${t.hint}</p>
      </form>`;
    const form = byId<HTMLFormElement>('password-form');
    const input = byId<HTMLInputElement>('pdf-password');
    const errorEl = byId('password-error');
    const visibility = byId<HTMLButtonElement>('password-visibility');
    const submit = byId<HTMLButtonElement>('password-submit');
    const cancel = byId<HTMLButtonElement>('password-cancel');
    input.focus();
    visibility.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      visibility.innerHTML = icon(showing ? 'eye' : 'eyeOff', 17);
      const label = showing ? this.t.password.show : this.t.password.hide;
      visibility.setAttribute('aria-label', label);
      visibility.title = label;
      input.focus();
    });
    cancel.addEventListener('click', () => {
      const generation = this.loadGeneration;
      this.showError(this.t.password.required);
      if (generation === this.loadGeneration) {
        void this.loadingTask?.destroy().catch(() => undefined);
      }
    });
    form.addEventListener('submit', (event: SubmitEvent) => {
      event.preventDefault();
      const password = input.value;
      if (!password) {
        errorEl.textContent = this.t.password.empty;
        errorEl.hidden = false;
        input.focus();
        return;
      }
      const updatePassword = this.pendingPasswordUpdate;
      if (!updatePassword) {
        return;
      }
      this.pendingPasswordUpdate = null;
      input.value = '';
      input.disabled = true;
      visibility.disabled = true;
      submit.disabled = true;
      submit.textContent = this.t.password.unlocking;
      this.showLoading(this.t.password.loadingTitle, this.t.password.verifying);
      updatePassword(password);
    });
  }

  private showError(message: string): void {
    const t = this.t.errors;
    this.dom.stateLayer.hidden = false;
    this.dom.stateLayer.innerHTML = `
      <div class="state-card error-card" role="alert">
        <div class="state-icon error-icon">${icon('alert', 26)}</div>
        <h2>${t.errorTitle}</h2>
        <p id="state-error-message"></p>
        <div class="state-actions">
          <button id="retry-load" type="button" class="btn-primary">${t.retry}</button>
          <button id="choose-other" type="button" class="btn-secondary">${t.chooseOther}</button>
        </div>
      </div>`;
    byId('state-error-message').textContent = message;
    byId('retry-load').addEventListener('click', () => {
      void this.loadDocument();
    });
    byId('choose-other').addEventListener('click', () => {
      this.post({ type: 'openFile' });
    });
    this.app.setAttribute('aria-busy', 'false');
  }

  private hideStateLayer(): void {
    this.dom.stateLayer.hidden = true;
    this.dom.stateLayer.replaceChildren();
  }

  private escapeHtml(raw: string): string {
    return raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---------------------------------------------------------------------------
  // Layout, zoom, and scroll position
  // ---------------------------------------------------------------------------

  private gutter(): number {
    const width = this.dom.viewer.clientWidth || 900;
    return Math.round(clampNumber(width * 0.045, 16, 64));
  }

  private fitScale(mode: 'fit-width' | 'fit-page'): number {
    const first = this.views[0];
    if (!first) {
      return PDF_TO_CSS;
    }
    const gutter = this.gutter();
    const availableWidth = Math.max(120, this.dom.viewer.clientWidth - gutter * 2);
    const availableHeight = Math.max(120, this.dom.viewer.clientHeight - 52);
    const widthScale = availableWidth / first.dims.width;
    const raw =
      mode === 'fit-width'
        ? widthScale
        : Math.min(widthScale, availableHeight / first.dims.height);
    return clampNumber(raw, MIN_SCALE, MAX_SCALE);
  }

  private activeScale(): number {
    if (this.view.zoomMode === 'fit-width' || this.view.zoomMode === 'fit-page') {
      return this.fitScale(this.view.zoomMode);
    }
    return clampNumber((this.view.zoomPercent / 100) * PDF_TO_CSS, MIN_SCALE, MAX_SCALE);
  }

  private captureAnchor(): ScrollAnchor | null {
    if (!this.views.length || this.dom.viewer.clientHeight === 0) {
      return null;
    }
    const page = clampPageValue(this.currentPage, this.views.length);
    const view = this.views[page - 1];
    if (!view) {
      return null;
    }
    const readingOffset = this.dom.viewer.clientHeight * 0.25;
    const readingY = this.dom.viewer.scrollTop + readingOffset;
    const ratio = clampNumber(
      (readingY - view.el.offsetTop) / Math.max(1, view.el.offsetHeight),
      0,
      1,
    );
    return { page, ratio };
  }

  private restoreAnchor(anchor: ScrollAnchor): void {
    const view = this.views[clampPageValue(anchor.page, this.views.length) - 1];
    if (!view) {
      return;
    }
    const readingOffset = this.dom.viewer.clientHeight * 0.25;
    this.dom.viewer.scrollTop = Math.max(
      0,
      view.el.offsetTop + anchor.ratio * view.el.offsetHeight - readingOffset,
    );
    this.currentPage = view.number;
    this.view.page = view.number;
    this.updateCurrentPageUi();
    this.syncCurrentBookmarkHighlight();
  }

  /**
   * Applies the active zoom mode, resizes every page placeholder, and invalidates old
   * rasterizations. When an anchor is supplied the reading line stays put across relayout.
   */
  private layoutPages(anchor: ScrollAnchor | null): void {
    if (!this.views.length) {
      return;
    }
    this.cancelEditInteraction();
    this.cancelTextComposer();
    const scale = this.activeScale();
    this.dom.pages.style.setProperty('--page-gutter', `${this.gutter()}px`);
    for (const view of this.views) {
      view.scale = scale;
      view.cssWidth = Math.max(48, view.dims.width * scale);
      view.cssHeight = Math.max(48, view.dims.height * scale);
      view.el.style.width = `${view.cssWidth}px`;
      view.el.style.height = `${view.cssHeight}px`;
      view.el.style.setProperty('--total-scale-factor', String(scale));
    }
    this.view.zoomPercent = roundZoom(this.view.zoomMode === 'custom'
      ? this.view.zoomPercent
      : (scale / PDF_TO_CSS) * 100);
    this.invalidateAllPages(false);
    if (anchor) {
      this.restoreAnchor(anchor);
    }
    this.updateZoomControls();
    this.renderVisiblePages();
  }

  private invalidateAllPages(andRender = true): void {
    this.renderEpoch += 1;
    this.pendingPages.clear();
    for (const view of this.views) {
      this.cancelViewRender(view);
    }
    if (andRender) {
      this.renderVisiblePages();
    }
  }

  private cancelViewRender(view: PageView): void {
    view.renderVersion += 1;
    if (this.editInteraction?.view === view) {
      this.cancelEditInteraction();
    }
    if (this.textComposer?.view === view) {
      this.cancelTextComposer();
    }
    if (view.renderTask) {
      try {
        view.renderTask.cancel();
      } catch {
        // The task may already have settled.
      }
      view.renderTask = null;
    }
    if (view.textLayerTask) {
      try {
        view.textLayerTask.cancel();
      } catch {
        // The layer may already have finished.
      }
      view.textLayerTask = null;
    }
    this.pendingPages.delete(view.number);
    view.status = 'idle';
    view.el.dataset.status = 'idle';
    view.el.dataset.rendered = 'false';
    view.canvas = null;
    view.textLayer = null;
    view.linkLayer = null;
    view.viewport = null;
    view.textItems = null;
    view.el
      .querySelectorAll(
        ':scope > canvas, :scope > .textLayer, :scope > .linkLayer, :scope > .editLayer, :scope > .edit-preview, :scope > .page-error',
      )
      .forEach((node) => node.remove());
  }

  private setZoomMode(mode: 'fit-width' | 'fit-page'): void {
    if (!this.docReady) {
      return;
    }
    if (this.view.zoomMode === mode) {
      return;
    }
    const anchor = this.captureAnchor();
    this.view.zoomMode = mode;
    this.layoutPages(anchor);
    this.scheduleSaveView();
  }

  private setCustomZoom(percent: number): void {
    if (!this.docReady) {
      return;
    }
    const next = roundZoom(percent);
    if (this.view.zoomMode === 'custom' && Math.abs(this.view.zoomPercent - next) < 0.05) {
      return;
    }
    const anchor = this.captureAnchor();
    this.view.zoomMode = 'custom';
    this.view.zoomPercent = next;
    this.layoutPages(anchor);
    this.scheduleSaveView();
  }

  private zoomBy(direction: 'in' | 'out'): void {
    if (!this.docReady) {
      return;
    }
    const current = this.view.zoomPercent;
    const next = nextZoomPercent(current, direction);
    if (Math.abs(next - current) < 0.05) {
      return;
    }
    this.setCustomZoom(next);
  }

  private handleViewerWheel(event: WheelEvent): void {
    if (!(event.ctrlKey || event.metaKey) || !this.docReady) {
      return;
    }
    event.preventDefault();
    if (event.deltaY === 0) {
      return;
    }
    const now = performance.now();
    if (now - this.lastWheelZoomAt < 90) {
      return;
    }
    this.lastWheelZoomAt = now;
    this.zoomBy(event.deltaY < 0 ? 'in' : 'out');
  }

  private jumpToPage(page: number, options: { announce?: boolean; offsetRatio?: number } = {}): void {
    if (!this.docReady || !this.views.length) {
      return;
    }
    const target = clampPageValue(page, this.numPages);
    const view = this.views[target - 1];
    if (!view) {
      return;
    }
    this.viewerScrollToPage(target, options.offsetRatio);
    this.currentPage = target;
    this.view.page = target;
    this.updateCurrentPageUi();
    this.syncCurrentBookmarkHighlight();
    this.scrollActiveBookmarkIntoView();
    this.scheduleSaveView();
    this.renderVisiblePages();
    this.releaseDistantPages();
    if (options.announce) {
      this.announcePage(target);
    }
  }

  private viewerScrollToPage(target: number, offsetRatio = 0): void {
    const view = this.views[target - 1];
    if (!view) {
      return;
    }
    const ratio = Number.isFinite(offsetRatio) ? clampNumber(offsetRatio, 0, 1) : 0;
    if (ratio > 0) {
      this.dom.viewer.scrollTop = Math.max(0, view.el.offsetTop + ratio * view.el.offsetHeight - 10);
      return;
    }
    const top = target <= 1 ? 0 : Math.max(0, view.el.offsetTop - 10);
    this.dom.viewer.scrollTop = top;
  }

  private announcePage(page: number): void {
    const message = el('span', 'sr-only', this.t.pageStatus(page, this.numPages));
    message.setAttribute('role', 'status');
    this.dom.toastRegion.append(message);
    window.setTimeout(() => message.remove(), 1200);
  }

  private schedulePageDetection(): void {
    if (this.pageDetectRaf !== null) {
      return;
    }
    this.pageDetectRaf = requestAnimationFrame(() => {
      this.pageDetectRaf = null;
      if (!this.docReady) {
        return;
      }
      const detected = this.detectCurrentPage();
      if (detected !== this.currentPage) {
        this.currentPage = detected;
        this.view.page = detected;
        this.updateCurrentPageUi();
        this.syncCurrentBookmarkHighlight();
        this.updateBookmarkControls();
        this.scrollActiveBookmarkIntoView();
        this.scheduleSaveView();
      }
      if (typeof IntersectionObserver === 'undefined') {
        this.renderVisiblePages();
      }
    });
  }

  /**
   * Picks the page with the largest overlap with a reading band (14%..72% of the viewport).
   * This behaves naturally for mixed page sizes and keeps the target page active when a
   * short final page cannot be scrolled all the way to the top.
   */
  private detectCurrentPage(): number {
    const viewer = this.dom.viewer;
    if (!this.views.length || viewer.clientHeight === 0) {
      return this.currentPage;
    }
    const bandTop = viewer.scrollTop + viewer.clientHeight * 0.14;
    const bandBottom = viewer.scrollTop + viewer.clientHeight * 0.72;
    const bandCenter = (bandTop + bandBottom) / 2;
    let bestPage = this.currentPage;
    let bestOverlap = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const view of this.views) {
      const top = view.el.offsetTop;
      const bottom = top + view.el.offsetHeight;
      const overlap = Math.max(0, Math.min(bottom, bandBottom) - Math.max(top, bandTop));
      const distance = Math.abs((top + bottom) / 2 - bandCenter);
      const clearlyMoreOverlap = overlap > bestOverlap + 0.5;
      const tiedOverlap = Math.abs(overlap - bestOverlap) <= 0.5;
      if (clearlyMoreOverlap || (tiedOverlap && distance < bestDistance)) {
        bestPage = view.number;
        bestOverlap = overlap;
        bestDistance = distance;
      }
    }
    return bestPage;
  }

  private handleWindowResize(): void {
    this.updateScrimVisibility();
    if (this.popover) {
      this.positionPopover(this.popover.menu, this.popover.trigger, this.popover.kind);
    }
    if (this.viewerResizeObserver) {
      return;
    }
    this.queueFitRelayout();
  }

  private queueFitRelayout(): void {
    if (!this.docReady || this.view.zoomMode === 'custom') {
      return;
    }
    if (this.resizeTimer !== null) {
      clearTimeout(this.resizeTimer);
    }
    this.resizeTimer = window.setTimeout(() => {
      this.resizeTimer = null;
      if (!this.docReady || this.view.zoomMode === 'custom' || !this.views.length) {
        return;
      }
      const nextScale = this.fitScale(this.view.zoomMode);
      if (Math.abs(nextScale - this.views[0]!.scale) < 0.0005) {
        return;
      }
      const anchor = this.captureAnchor();
      this.layoutPages(anchor);
      this.scheduleSaveView();
    }, 60);
  }

  private observeViewport(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.viewerResizeObserver = new ResizeObserver(() => this.queueFitRelayout());
      this.viewerResizeObserver.observe(this.dom.viewer);
    }
  }

  private commitPageInput(): void {
    if (!this.docReady) {
      this.dom.pageInput.value = String(this.currentPage);
      return;
    }
    const raw = this.dom.pageInput.value.trim();
    const parsed = Number(raw);
    if (!raw || !Number.isInteger(parsed) || parsed < 1 || parsed > this.numPages) {
      this.showToast(
        this.numPages === 1
          ? this.t.nav.pageOnlyOne
          : this.t.nav.pageRange(this.numPages),
      );
      this.dom.pageInput.value = String(this.currentPage);
      return;
    }
    if (parsed !== this.currentPage) {
      this.jumpToPage(parsed, { announce: true });
    }
    this.dom.pageInput.value = String(this.currentPage);
  }

  private scheduleSaveView(): void {
    if (!this.docReady) {
      return;
    }
    if (this.saveViewTimer !== null) {
      clearTimeout(this.saveViewTimer);
    }
    this.saveViewTimer = window.setTimeout(() => {
      this.saveViewTimer = null;
      this.flushSaveView();
    }, AUTOSAVE_DELAY_MS);
  }

  private flushSaveView(): void {
    if (this.saveViewTimer !== null) {
      clearTimeout(this.saveViewTimer);
      this.saveViewTimer = null;
    }
    if (!this.docReady || !this.views.length) {
      return;
    }
    this.post({
      type: 'saveView',
      view: {
        page: clampPageValue(this.view.page, this.numPages),
        zoomMode: this.view.zoomMode,
        zoomPercent: roundZoom(this.view.zoomPercent),
      },
    });
  }

  private updateCurrentPageUi(): void {
    this.app.dataset.currentPage = String(this.currentPage);
    this.app.dataset.totalPages = String(this.numPages || 0);
    if (document.activeElement !== this.dom.pageInput) {
      this.dom.pageInput.value = String(this.currentPage);
    }
    this.dom.pageInput.disabled = !this.docReady;
    this.dom.pageInput.setAttribute(
      'aria-label',
      this.numPages > 0
        ? this.t.nav.currentPageAria(this.numPages)
        : this.t.nav.currentPageAriaIdle,
    );
    this.dom.pageTotal.textContent = `/ ${this.numPages || 1}`;
    this.dom.prevPage.disabled = !this.docReady || this.currentPage <= 1;
    this.dom.nextPage.disabled = !this.docReady || this.currentPage >= this.numPages;
  }

  private updateZoomControls(): void {
    const t = this.t;
    const label = localizedZoomLabel(t, this.view.zoomMode, this.view.zoomPercent);
    this.dom.zoomLabel.textContent = label;
    this.dom.zoomOut.disabled = !this.docReady || this.view.zoomPercent <= MIN_ZOOM_PERCENT + 0.05;
    this.dom.zoomIn.disabled = !this.docReady || this.view.zoomPercent >= MAX_ZOOM_PERCENT - 0.05;
    this.dom.zoomMenuBtn.disabled = !this.docReady;
    this.dom.zoomMenuBtn.setAttribute(
      'aria-label',
      this.docReady
        ? t.zoom.buttonAria(label, formatZoomPercent(this.view.zoomPercent))
        : t.zoom.buttonAriaIdle,
    );
    this.dom.zoomMenuBtn.title = this.docReady
      ? t.zoom.buttonTitle(formatZoomPercent(this.view.zoomPercent))
      : t.zoom.buttonTitleIdle;
    this.app.dataset.zoomMode = this.view.zoomMode;
    this.app.dataset.zoomPercent = String(Math.round(this.view.zoomPercent));
    if (this.popover?.kind === 'zoom') {
      this.renderZoomMenu();
    }
  }

  // ---------------------------------------------------------------------------
  // Page rendering
  // ---------------------------------------------------------------------------

  private setupPageObserver(): void {
    this.pageObserver?.disconnect();
    this.pageObserver = null;
    if (typeof IntersectionObserver === 'undefined') {
      return;
    }
    this.pageObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const page = Number((entry.target as HTMLElement).dataset.page);
          if (!Number.isFinite(page) || page < 1) {
            continue;
          }
          if (entry.isIntersecting) {
            this.enqueueRender(page);
          } else {
            const view = this.views[page - 1];
            if (view && view.status !== 'idle') {
              this.cancelViewRender(view);
            }
          }
        }
      },
      { root: this.dom.viewer, rootMargin: `${RENDER_MARGIN_PX}px 0px`, threshold: 0.01 },
    );
    for (const view of this.views) {
      this.pageObserver.observe(view.el);
    }
  }

  private isPageNearViewport(index: number): boolean {
    const view = this.views[index];
    if (!view) {
      return false;
    }
    const top = view.el.offsetTop;
    const bottom = top + view.el.offsetHeight;
    const windowTop = this.dom.viewer.scrollTop - RENDER_MARGIN_PX;
    const windowBottom = this.dom.viewer.scrollTop + this.dom.viewer.clientHeight + RENDER_MARGIN_PX;
    return bottom >= windowTop && top <= windowBottom;
  }

  private renderVisiblePages(): void {
    if (!this.docReady) {
      return;
    }
    for (let index = 0; index < this.views.length; index += 1) {
      if (this.isPageNearViewport(index)) {
        this.enqueueRender(index + 1);
      }
    }
  }

  private releaseDistantPages(): void {
    for (let index = 0; index < this.views.length; index += 1) {
      const view = this.views[index]!;
      if (!this.isPageNearViewport(index) && view.status !== 'idle') {
        this.cancelViewRender(view);
      }
    }
  }

  private enqueueRender(pageNumber: number, force = false): void {
    const view = this.views[pageNumber - 1];
    if (!view || !this.pdf || !this.docReady) {
      return;
    }
    if (!force && view.status !== 'idle' && view.status !== 'error') {
      return;
    }
    if (this.pendingPages.has(pageNumber)) {
      return;
    }
    this.cancelViewRender(view);
    view.status = 'queued';
    view.el.dataset.status = 'queued';
    this.pendingPages.add(pageNumber);
    this.pumpRenderQueue();
  }

  private pumpRenderQueue(): void {
    while (this.activeRenders < RENDER_CONCURRENCY && this.pendingPages.size > 0) {
      let bestPage: number | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const page of [...this.pendingPages]) {
        const index = page - 1;
        if (!this.isPageNearViewport(index)) {
          this.pendingPages.delete(page);
          const stale = this.views[index];
          if (stale && stale.status === 'queued') {
            stale.status = 'idle';
            stale.el.dataset.status = 'idle';
          }
          continue;
        }
        const distance = Math.abs(page - this.currentPage);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestPage = page;
        }
      }
      if (bestPage === null) {
        break;
      }
      this.pendingPages.delete(bestPage);
      this.activeRenders += 1;
      void this.renderPage(bestPage).finally(() => {
        this.activeRenders = Math.max(0, this.activeRenders - 1);
        this.pumpRenderQueue();
      });
    }
  }

  private computeRenderDpr(viewport: { width: number; height: number }): number {
    let dpr = Math.min(window.devicePixelRatio || 1, MAX_RENDER_DPR);
    const area = viewport.width * viewport.height;
    if (area > 0 && area * dpr * dpr > MAX_RENDER_PIXELS) {
      dpr = Math.sqrt(MAX_RENDER_PIXELS / area);
    }
    return Math.max(0.5, dpr);
  }

  private async renderPage(pageNumber: number): Promise<void> {
    const view = this.views[pageNumber - 1];
    const pdf = this.pdf;
    const epoch = this.renderEpoch;
    if (!view || !pdf) {
      return;
    }
    const version = ++view.renderVersion;
    const isStale = (): boolean => epoch !== this.renderEpoch || version !== view.renderVersion;
    view.status = 'rendering';
    view.el.dataset.status = 'rendering';

    let canvas: HTMLCanvasElement | null = null;
    let textLayerEl: HTMLDivElement | null = null;
    try {
      const page = await pdf.getPage(pageNumber);
      if (isStale()) {
        return;
      }
      const viewport = page.getViewport({ scale: view.scale });
      view.viewport = viewport;
      canvas = document.createElement('canvas');
      const dpr = this.computeRenderDpr(viewport);
      canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
      canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.setAttribute('aria-hidden', 'true');

      view.renderTask = page.render({
        canvas,
        viewport,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        background: '#ffffff',
      });
      await view.renderTask.promise;
      if (isStale()) {
        return;
      }
      view.renderTask = null;

      this.applyThemeToCanvas(canvas);

      textLayerEl = document.createElement('div');
      textLayerEl.className = 'textLayer';
      textLayerEl.style.setProperty('--total-scale-factor', String(viewport.scale));
      textLayerEl.style.setProperty('--scale-round-x', '1px');
      textLayerEl.style.setProperty('--scale-round-y', '1px');
      textLayerEl.setAttribute('aria-hidden', 'false');

      view.el
        .querySelectorAll(
          ':scope > canvas, :scope > .textLayer, :scope > .linkLayer, :scope > .editLayer, :scope > .edit-preview, :scope > .page-error',
        )
        .forEach((node) => node.remove());
      view.el.append(canvas, textLayerEl);
      view.canvas = canvas;
      view.textLayer = textLayerEl;

      try {
        const textContent = await page.getTextContent();
        if (isStale()) {
          return;
        }
        const layer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container: textLayerEl,
          viewport,
        });
        view.textLayerTask = layer;
        await layer.render();
        view.textLayerTask = null;
        const divs = layer.textDivs;
        const items = textContent.items as unknown[];
        const meta: Array<PdfTextItemMeta | null> = [];
        for (let index = 0; index < divs.length; index += 1) {
          const span = divs[index];
          const item = items[index];
          if (!span || !isRecord(item) || typeof item.str !== 'string' || !Array.isArray(item.transform)) {
            meta[index] = null;
            continue;
          }
          span.dataset.textIndex = String(index);
          meta[index] = {
            str: item.str,
            transform: item.transform.map((value) => Number(value) || 0),
            width: typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0,
            height: typeof item.height === 'number' && Number.isFinite(item.height) ? item.height : 0,
          };
        }
        view.textItems = meta;
      } catch (layerError) {
        view.textLayerTask = null;
        if (!isStale()) {
          console.warn('[Honhsi PDF] 文字层创建失败，仅显示页面图像', layerError);
          if (textLayerEl.childElementCount === 0) {
            textLayerEl.remove();
            view.textLayer = null;
          }
        }
      }
      if (isStale()) {
        return;
      }
      try {
        await this.renderLinkLayer(page, viewport, view, isStale);
      } catch (linkError) {
        if (!isStale()) {
          console.warn('[Honhsi PDF] 链接层创建失败，页面仍可正常阅读', linkError);
        }
      }
      if (isStale()) {
        return;
      }
      this.renderEditLayer(view, viewport);
      view.status = 'rendered';
      view.el.dataset.status = 'rendered';
      view.el.dataset.rendered = 'true';
    } catch (error) {
      if (isStale()) {
        return;
      }
      const name = (error as { name?: string } | null)?.name ?? '';
      if (name === 'RenderingCancelledException' || name === 'AbortException') {
        return;
      }
      console.error(`[Honhsi PDF] 第 ${pageNumber} 页渲染失败`, error);
      view.renderTask = null;
      view.textLayerTask = null;
      view.canvas = null;
      view.textLayer = null;
      view.linkLayer = null;
      view.viewport = null;
      view.textItems = null;
      view.el
        .querySelectorAll(
          ':scope > canvas, :scope > .textLayer, :scope > .linkLayer, :scope > .editLayer, :scope > .edit-preview, :scope > .page-error',
        )
        .forEach((node) => node.remove());
      this.showPageError(view, this.t.errors.pageError);
      view.status = 'error';
      view.el.dataset.status = 'error';
      view.el.dataset.rendered = 'false';
    }
  }

  private applyThemeToCanvas(canvas: HTMLCanvasElement): void {
    try {
      const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      if (!context || canvas.width === 0 || canvas.height === 0) {
        return;
      }
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      applyPaletteToImageData(image.data, this.palette.paper, this.palette.ink, this.palette.chromaWeight);
      context.putImageData(image, 0, 0);
    } catch (error) {
      // A rendering failure here should never hide page content: keep the untinted canvas.
      console.warn('[Honhsi PDF] 主题着色失败，保留原始页面颜色', error);
    }
  }

  private showPageError(view: PageView, message: string): void {
    view.el.querySelectorAll(':scope > .page-error').forEach((node) => node.remove());
    const panel = el('div', 'page-error');
    panel.append(el('p', '', message));
    const retry = el('button', 'btn-secondary btn-small', this.t.errors.retryPage);
    retry.type = 'button';
    retry.dataset.retryPage = String(view.number);
    panel.append(retry);
    view.el.append(panel);
  }

  // ---------------------------------------------------------------------------
  // PDF links
  // ---------------------------------------------------------------------------

  /**
   * Adds transparent clickable hotspots above the text layer for every Link annotation
   * that has a usable external URL, internal destination or named action.
   */
  private async renderLinkLayer(
    page: PdfPage,
    viewport: ReturnType<PdfPage['getViewport']>,
    view: PageView,
    isStale: () => boolean,
  ): Promise<void> {
    const pdf = this.pdf;
    if (!pdf) {
      return;
    }
    let annotations: unknown[];
    try {
      annotations = await page.getAnnotations({ intent: 'display' });
    } catch (error) {
      if (!isStale()) {
        console.warn('[Honhsi PDF] 链接标注读取失败，页面仍可正常阅读', error);
      }
      return;
    }
    if (isStale() || !Array.isArray(annotations) || annotations.length === 0) {
      return;
    }
    const layer = document.createElement('div');
    layer.className = 'linkLayer';
    for (const raw of annotations) {
      if (!isRecord(raw) || raw.annotationType !== PDF_LINK_ANNOTATION) {
        continue;
      }
      const rect = this.linkRectStyle(raw.rect, viewport);
      if (!rect) {
        continue;
      }
      const anchor = await this.createLinkAnchor(raw, rect, viewport, pdf);
      if (isStale()) {
        return;
      }
      if (anchor) {
        layer.append(anchor);
      }
    }
    if (isStale() || layer.childElementCount === 0) {
      return;
    }
    view.el.append(layer);
    view.linkLayer = layer;
  }

  private linkRectStyle(rawRect: unknown, viewport: ReturnType<PdfPage['getViewport']>): LinkRectStyle | null {
    if (!Array.isArray(rawRect) || rawRect.length < 4) {
      return null;
    }
    const values = rawRect.slice(0, 4).map(Number);
    const [x1, y1, x2, y2] = values as [number, number, number, number];
    if (![x1, y1, x2, y2].every((value) => Number.isFinite(value))) {
      return null;
    }
    const [px1, py1] = viewport.convertToViewportPoint(Math.min(x1, x2), Math.min(y1, y2));
    const [px2, py2] = viewport.convertToViewportPoint(Math.max(x1, x2), Math.max(y1, y2));
    const left = clampNumber(Math.min(px1, px2), 0, viewport.width);
    const right = clampNumber(Math.max(px1, px2), 0, viewport.width);
    const top = clampNumber(Math.min(py1, py2), 0, viewport.height);
    const bottom = clampNumber(Math.max(py1, py2), 0, viewport.height);
    const width = right - left;
    const height = bottom - top;
    if (width < 1 || height < 1) {
      return null;
    }
    return { left, top, width, height };
  }

  private async createLinkAnchor(
    annotation: Record<string, unknown>,
    rect: LinkRectStyle,
    viewport: ReturnType<PdfPage['getViewport']>,
    pdf: PdfDocument,
  ): Promise<HTMLAnchorElement | null> {
    const anchor = document.createElement('a');
    anchor.className = 'pdf-link';
    anchor.setAttribute('role', 'link');
    anchor.tabIndex = 0;
    anchor.draggable = false;
    anchor.style.left = `${rect.left}px`;
    anchor.style.top = `${rect.top}px`;
    anchor.style.width = `${rect.width}px`;
    anchor.style.height = `${rect.height}px`;

    const externalUrl = normalizeExternalLink(annotation.url);
    if (externalUrl) {
      anchor.dataset.linkType = 'external';
      anchor.dataset.linkUrl = externalUrl;
      // Deliberately no href/target: VS Code webviews open real anchors themselves.
      // Combined with our openLink message that would open the URL twice, so every
      // activation goes through the host exactly once.
      anchor.title = externalUrl;
      anchor.setAttribute('aria-label', this.t.openExternalLabel(externalUrl));
      return anchor;
    }

    if (annotation.dest !== undefined && annotation.dest !== null) {
      const destination = await this.resolveLinkDestination(annotation.dest, pdf);
      if (!destination) {
        return null;
      }
      anchor.dataset.linkType = 'internal';
      anchor.dataset.linkPage = String(destination.page);
      const topCoordinate = destinationTopCoordinate(destination.array);
      if (topCoordinate !== null && viewport.rotation === 0) {
        const [, viewportY] = viewport.convertToViewportPoint(0, topCoordinate);
        const offsetRatio = clampNumber(viewportY / viewport.height, 0, 1);
        if (offsetRatio > 0.001) {
          anchor.dataset.linkOffset = offsetRatio.toFixed(4);
        }
      }
      const label = this.t.jumpToPage(destination.page);
      anchor.title = label;
      anchor.setAttribute('aria-label', label);
      return anchor;
    }

    if (typeof annotation.action === 'string') {
      const label = this.namedActionLabel(annotation.action);
      if (!label) {
        return null;
      }
      anchor.dataset.linkType = 'action';
      anchor.dataset.linkAction = annotation.action;
      anchor.title = label;
      anchor.setAttribute('aria-label', label);
      return anchor;
    }
    return null;
  }

  private async resolveLinkDestination(
    rawDestination: unknown,
    pdf: PdfDocument,
  ): Promise<{ page: number; array: readonly unknown[] } | null> {
    try {
      let destination: unknown = rawDestination;
      if (typeof destination === 'string') {
        destination = await pdf.getDestination(destination);
      }
      if (!Array.isArray(destination) || destination.length === 0) {
        return null;
      }
      const target = destination[0] as unknown;
      let page: number | null = null;
      if (typeof target === 'number' && Number.isInteger(target) && target >= 0) {
        page = clampPageValue(target + 1, this.numPages);
      } else if (target !== null && target !== undefined) {
        const index = await pdf.getPageIndex(target as never);
        if (Number.isInteger(index) && index >= 0) {
          page = clampPageValue(index + 1, this.numPages);
        }
      }
      return page === null ? null : { page, array: destination };
    } catch {
      return null;
    }
  }

  private namedActionLabel(action: string): string | null {
    switch (action) {
      case 'FirstPage':
        return this.t.links.firstPage;
      case 'LastPage':
        return this.t.links.lastPage;
      case 'NextPage':
        return this.t.links.nextPage;
      case 'PrevPage':
        return this.t.links.prevPage;
      default:
        return null;
    }
  }

  private activatePdfLink(link: HTMLAnchorElement): void {
    const kind = link.dataset.linkType;
    if (kind === 'external') {
      const url = normalizeExternalLink(link.dataset.linkUrl);
      if (url) {
        this.post({ type: 'openLink', url });
      }
      return;
    }
    if (kind === 'internal') {
      const page = Number(link.dataset.linkPage);
      if (!Number.isInteger(page) || page < 1) {
        return;
      }
      const rawOffset = Number(link.dataset.linkOffset);
      const offsetRatio =
        link.dataset.linkOffset !== undefined && Number.isFinite(rawOffset) ? rawOffset : undefined;
      this.jumpToPage(page, { announce: true, offsetRatio });
      return;
    }
    if (kind === 'action') {
      const target = resolveNamedActionPage(link.dataset.linkAction ?? '', this.currentPage, this.numPages);
      if (target !== null) {
        this.jumpToPage(target, { announce: true });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // PDF editing (highlight, ink, text)
  // ---------------------------------------------------------------------------

  private setEditorTool(tool: EditorTool): void {
    if (!isEditorTool(tool) || !this.docReady) {
      return;
    }
    if (tool === this.editorTool) {
      return;
    }
    this.cancelEditInteraction();
    this.cancelTextComposer();
    this.editorTool = tool;
    this.app.dataset.editorTool = tool;
    this.app.classList.toggle('is-editing', tool !== 'select');
    this.renderEditorPanel();
  }

  private handleEditorPanelClick(event: MouseEvent): void {
    const target = (event.target as Element | null)?.closest<HTMLElement>('[data-editor-action]');
    if (!target || !this.dom.editorRoot.contains(target) || (target as HTMLButtonElement).disabled) {
      return;
    }
    const action = target.dataset.editorAction;
    const value = target.dataset.editorValue;
    switch (action) {
      case 'tool': {
        const tool = target.dataset.editorTool;
        if (isEditorTool(tool)) {
          this.setEditorTool(tool);
        }
        break;
      }
      case 'color': {
        const palette = target.dataset.editorPalette;
        if (typeof value !== 'string') {
          break;
        }
        if (palette === 'highlight' && (HIGHLIGHT_COLORS as readonly string[]).includes(value)) {
          this.highlightColor = value as EditColor;
        } else if (palette === 'ink' && (INK_COLORS as readonly string[]).includes(value)) {
          this.inkColor = value as EditColor;
        } else if (
          (palette === 'text' || palette === 'replace') &&
          (TEXT_COLORS as readonly string[]).includes(value)
        ) {
          this.textColor = value as EditColor;
        } else {
          break;
        }
        this.renderEditorPanel();
        this.updateOpenComposerStyle();
        break;
      }
      case 'ink-width': {
        const width = Number(value);
        if ((INK_WIDTHS as readonly number[]).includes(width)) {
          this.inkWidth = width;
          this.renderEditorPanel();
        }
        break;
      }
      case 'font-size': {
        const size = Number(value);
        if ((TEXT_FONT_SIZES as readonly number[]).includes(size)) {
          this.textFontSize = size;
          this.renderEditorPanel();
          this.updateOpenComposerStyle();
        }
        break;
      }
      case 'undo':
        this.undoEdits();
        break;
      case 'redo':
        this.redoEdits();
        break;
      case 'clear':
        this.clearEdits();
        break;
      case 'save':
        this.requestSaveEdits();
        break;
      case 'edit-goto': {
        const edit = this.edits.find((item) => item.id === target.dataset.editId);
        if (edit) {
          this.jumpToPage(edit.page, { announce: true });
        }
        break;
      }
      case 'edit-delete': {
        const id = target.dataset.editId;
        if (id) {
          this.deleteEdit(id);
        }
        break;
      }
      default:
        break;
    }
  }

  private renderEditorPanel(): void {
    const root = this.dom.editorRoot;
    const active = document.activeElement;
    const activeControl =
      active instanceof HTMLElement && root.contains(active) ? active.dataset.editorControl ?? null : null;
    const t = this.t.editor;
    const fragment = document.createDocumentFragment();
    fragment.append(el('p', 'editor-intro', t.intro));

    const tools = el('div', 'editor-tools');
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', t.toolsLabel);
    const toolIcons: Record<EditorTool, Parameters<typeof icon>[0]> = {
      select: 'pointer',
      highlight: 'highlighter',
      ink: 'pencil',
      text: 'type',
      replace: 'replaceText',
    };
    for (const tool of ['select', 'highlight', 'ink', 'text', 'replace'] as const) {
      const button = el('button', 'editor-tool');
      button.type = 'button';
      button.dataset.editorAction = 'tool';
      button.dataset.editorTool = tool;
      button.dataset.editorControl = `tool-${tool}`;
      button.disabled = !this.docReady;
      button.setAttribute('aria-pressed', String(this.editorTool === tool));
      button.classList.toggle('is-active', this.editorTool === tool);
      button.title = t.tools[tool];
      button.innerHTML = icon(toolIcons[tool], 16);
      button.append(el('span', 'editor-tool-label', t.tools[tool]));
      tools.append(button);
    }
    fragment.append(tools);
    fragment.append(el('p', 'editor-hint', t.hints[this.editorTool]));

    if (this.editorTool !== 'select') {
      const options = el('div', 'editor-options');
      const colorPalette =
        this.editorTool === 'highlight'
          ? HIGHLIGHT_COLORS
          : this.editorTool === 'ink'
            ? INK_COLORS
            : TEXT_COLORS;
      const selectedColor =
        this.editorTool === 'highlight'
          ? this.highlightColor
          : this.editorTool === 'ink'
            ? this.inkColor
            : this.textColor;
      const colorRow = el('div', 'editor-option-row');
      colorRow.append(el('span', 'editor-option-label', t.colorLabel));
      const swatches = el('div', 'editor-swatches');
      for (const color of colorPalette) {
        const swatch = el('button', 'editor-swatch');
        swatch.type = 'button';
        swatch.dataset.editorAction = 'color';
        swatch.dataset.editorPalette = this.editorTool;
        swatch.dataset.editorValue = color;
        swatch.dataset.editorControl = `color-${this.editorTool}-${color}`;
        swatch.style.setProperty('--editor-swatch', EDIT_COLOR_HEX[color]);
        swatch.setAttribute('aria-pressed', String(color === selectedColor));
        swatch.setAttribute('aria-label', `${t.colorLabel}: ${t.colors[color]}`);
        swatch.title = t.colors[color];
        if (color === selectedColor) {
          swatch.innerHTML = icon('check', 12);
        }
        swatches.append(swatch);
      }
      colorRow.append(swatches);
      options.append(colorRow);

      if (this.editorTool === 'ink') {
        const strokeRow = el('div', 'editor-option-row');
        strokeRow.append(el('span', 'editor-option-label', t.strokeLabel));
        const sizes = el('div', 'editor-size-options');
        const strokeLabels = [t.strokeThin, t.strokeMedium, t.strokeThick];
        INK_WIDTHS.forEach((width, index) => {
          const button = el('button', 'editor-size-option', strokeLabels[index]);
          button.type = 'button';
          button.dataset.editorAction = 'ink-width';
          button.dataset.editorValue = String(width);
          button.dataset.editorControl = `ink-width-${width}`;
          button.setAttribute('aria-pressed', String(this.inkWidth === width));
          button.classList.toggle('is-active', this.inkWidth === width);
          button.title = `${t.strokeLabel}: ${strokeLabels[index] ?? width}`;
          sizes.append(button);
        });
        strokeRow.append(sizes);
        options.append(strokeRow);
      } else if (this.editorTool === 'text') {
        const sizeRow = el('div', 'editor-option-row');
        sizeRow.append(el('span', 'editor-option-label', t.fontSizeLabel));
        const sizes = el('div', 'editor-size-options');
        for (const size of TEXT_FONT_SIZES) {
          const button = el('button', 'editor-size-option', String(size));
          button.type = 'button';
          button.dataset.editorAction = 'font-size';
          button.dataset.editorValue = String(size);
          button.dataset.editorControl = `font-size-${size}`;
          button.setAttribute('aria-pressed', String(this.textFontSize === size));
          button.classList.toggle('is-active', this.textFontSize === size);
          button.setAttribute('aria-label', `${t.fontSizeLabel}: ${size}`);
          button.title = `${t.fontSizeLabel}: ${size}`;
          sizes.append(button);
        }
        sizeRow.append(sizes);
        options.append(sizeRow);
      }
      fragment.append(options);
    }

    const actions = el('div', 'editor-actions');
    const actionDefs: Array<{
      action: string;
      label: string;
      title: string;
      icon: Parameters<typeof icon>[0];
      disabled: boolean;
      extraClass?: string;
    }> = [
      {
        action: 'undo',
        label: t.undo,
        title: t.undoTitle,
        icon: 'undo',
        disabled: this.undoStack.length === 0,
      },
      {
        action: 'redo',
        label: t.redo,
        title: t.redoTitle,
        icon: 'redo',
        disabled: this.redoStack.length === 0,
      },
      {
        action: 'clear',
        label: t.clear,
        title: t.clearTitle,
        icon: 'trash',
        disabled: this.edits.length === 0,
      },
      {
        action: 'save',
        label: t.save,
        title: t.saveTitle,
        icon: 'save',
        disabled: !this.docReady || this.savingEdits,
        extraClass: 'editor-save',
      },
    ];
    for (const def of actionDefs) {
      const button = el('button', `editor-action${def.extraClass ? ` ${def.extraClass}` : ''}`);
      button.type = 'button';
      button.dataset.editorAction = def.action;
      button.dataset.editorControl = def.action;
      button.disabled = def.disabled;
      button.title = def.title;
      button.setAttribute('aria-label', def.title);
      button.innerHTML = icon(def.icon, 15);
      button.append(el('span', 'editor-action-label', def.label));
      actions.append(button);
    }
    fragment.append(actions);
    if (this.docReady) {
      fragment.append(el('p', 'editor-save-hint', t.saveHint));
    }

    fragment.append(el('div', 'editor-list-title', t.listTitle(this.edits.length)));
    if (this.edits.length === 0) {
      const empty = el('div', 'editor-empty');
      const art = el('div', 'editor-empty-art');
      art.setAttribute('aria-hidden', 'true');
      art.innerHTML = icon('pencil', 22);
      empty.append(art, el('p', 'editor-empty-title', t.emptyTitle), el('p', 'editor-empty-text', t.emptyText));
      fragment.append(empty);
    } else {
      const list = el('ul', 'editor-list');
      for (const edit of this.edits) {
        const item = el('li', 'editor-edit');
        item.dataset.editId = edit.id;
        const open = el('button', 'editor-edit-open');
        open.type = 'button';
        open.dataset.editorAction = 'edit-goto';
        open.dataset.editId = edit.id;
        open.dataset.editorControl = `goto-${edit.id}`;
        open.title = t.jumpToEdit(edit.page);
        open.setAttribute('aria-label', t.jumpToEdit(edit.page));
        const kind = el('span', 'editor-edit-kind');
        kind.style.setProperty('--editor-swatch', EDIT_COLOR_HEX[edit.color]);
        kind.innerHTML = icon(
          edit.type === 'highlight'
            ? 'highlighter'
            : edit.type === 'ink'
              ? 'pencil'
              : edit.type === 'replace-text'
                ? 'replaceText'
                : 'type',
          14,
        );
        const kindLabel =
          edit.type === 'highlight'
            ? t.itemHighlight
            : edit.type === 'ink'
              ? t.itemInk
              : edit.type === 'replace-text'
                ? t.itemReplace
                : t.itemText;
        kind.append(el('span', '', kindLabel));
        open.append(kind);
        if (edit.type === 'text' || edit.type === 'replace-text') {
          const previewText = edit.text.trim().length > 0 ? this.editTextPreview(edit.text) : t.itemCleared;
          open.append(el('span', 'editor-edit-preview', previewText));
        }
        open.append(el('span', 'editor-edit-page', t.itemPage(edit.page)));
        const remove = el('button', 'editor-edit-delete');
        remove.type = 'button';
        remove.dataset.editorAction = 'edit-delete';
        remove.dataset.editId = edit.id;
        remove.dataset.editorControl = `delete-${edit.id}`;
        remove.title = t.deleteEdit;
        remove.setAttribute('aria-label', t.deleteEdit);
        remove.innerHTML = icon('trash', 14);
        item.append(open, remove);
        list.append(item);
      }
      fragment.append(list);
    }
    root.replaceChildren(fragment);
    if (activeControl) {
      for (const node of root.querySelectorAll<HTMLElement>('[data-editor-control]')) {
        if (node.dataset.editorControl === activeControl) {
          node.focus({ preventScroll: true });
          break;
        }
      }
    }
  }

  private editTextPreview(raw: string): string {
    const compact = raw.replace(/\s+/g, ' ').trim();
    const chars = Array.from(compact);
    return chars.length > 34 ? `${chars.slice(0, 34).join('')}…` : compact;
  }

  private updateEditCount(): void {
    this.dom.editCount.textContent = String(this.edits.length);
    this.dom.editCount.hidden = this.edits.length === 0;
    this.app.dataset.editCount = String(this.edits.length);
  }

  private createEditId(kind: string): string {
    let id = '';
    do {
      this.editSequence += 1;
      id = `${kind}-${Date.now().toString(36)}-${this.editSequence}`;
    } while (this.edits.some((edit) => edit.id === id));
    return id;
  }

  private applyEditMutation(
    next: PdfEdit[],
    options: { history?: boolean; notifyHost?: boolean } = {},
  ): void {
    if (next.length > MAX_PDF_EDITS) {
      this.showToast(this.t.editor.maxEditsToast);
      return;
    }
    if (options.history !== false) {
      this.undoStack.push(clonePdfEdits(this.edits));
      if (this.undoStack.length > MAX_EDIT_HISTORY) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }
    this.edits = next;
    this.refreshEditLayers();
    this.updateEditCount();
    this.renderEditorPanel();
    if (options.notifyHost !== false) {
      this.post({ type: 'updateEdits', edits: clonePdfEdits(this.edits) });
    }
  }

  private addEdit(edit: PdfEdit): void {
    if (this.edits.length >= MAX_PDF_EDITS) {
      this.showToast(this.t.editor.maxEditsToast);
      return;
    }
    this.applyEditMutation([...this.edits, edit]);
  }

  private undoEdits(): void {
    this.cancelEditInteraction();
    const previous = this.undoStack.pop();
    if (!previous) {
      return;
    }
    this.redoStack.push(clonePdfEdits(this.edits));
    this.edits = previous;
    this.refreshEditLayers();
    this.updateEditCount();
    this.renderEditorPanel();
    this.post({ type: 'updateEdits', edits: clonePdfEdits(this.edits) });
  }

  private redoEdits(): void {
    this.cancelEditInteraction();
    const next = this.redoStack.pop();
    if (!next) {
      return;
    }
    this.undoStack.push(clonePdfEdits(this.edits));
    this.edits = next;
    this.refreshEditLayers();
    this.updateEditCount();
    this.renderEditorPanel();
    this.post({ type: 'updateEdits', edits: clonePdfEdits(this.edits) });
  }

  private clearEdits(): void {
    if (this.edits.length === 0) {
      return;
    }
    this.cancelEditInteraction();
    this.cancelTextComposer();
    this.applyEditMutation([], { history: true });
    const t = this.t.editor;
    this.showToast(t.clearedToast, {
      actionLabel: t.undo,
      onAction: () => this.undoEdits(),
    });
  }

  private deleteEdit(id: string): void {
    const next = this.edits.filter((edit) => edit.id !== id);
    if (next.length === this.edits.length) {
      return;
    }
    this.applyEditMutation(next, { history: true });
    const t = this.t.editor;
    this.showToast(t.deletedToast, {
      actionLabel: t.undo,
      onAction: () => this.undoEdits(),
    });
  }

  private requestSaveEdits(): void {
    if (!this.docReady || this.savingEdits) {
      return;
    }
    if (this.textComposer) {
      this.commitTextComposer();
    }
    this.savingEdits = true;
    this.renderEditorPanel();
    this.post({ type: 'requestSave' });
    window.setTimeout(() => {
      if (this.savingEdits) {
        this.savingEdits = false;
        this.renderEditorPanel();
      }
    }, 4000);
  }

  private async handleEditsSaved(): Promise<void> {
    this.savingEdits = false;
    this.edits = [];
    this.undoStack = [];
    this.redoStack = [];
    this.editorTool = 'select';
    this.app.dataset.editorTool = this.editorTool;
    this.app.classList.remove('is-editing');
    this.cancelEditInteraction();
    this.cancelTextComposer();
    this.updateEditCount();
    this.refreshEditLayers();
    this.renderEditorPanel();
    this.documentRevision += 1;
    await this.loadDocument();
    this.showToast(this.t.editor.savedToast);
  }

  private replaceEditsFromHost(next: PdfEdit[]): void {
    this.edits = next;
    this.undoStack = [];
    this.redoStack = [];
    this.editorTool = 'select';
    this.app.dataset.editorTool = this.editorTool;
    this.app.classList.remove('is-editing');
    this.cancelEditInteraction();
    this.cancelTextComposer();
    this.refreshEditLayers();
    this.updateEditCount();
    this.renderEditorPanel();
  }

  private refreshEditLayers(): void {
    for (const view of this.views) {
      if (view.viewport && view.status === 'rendered') {
        this.renderEditLayer(view, view.viewport);
      } else {
        view.el.querySelector(':scope > .editLayer')?.remove();
      }
    }
  }

  private placePdfRect(
    node: HTMLElement,
    x: number,
    y: number,
    width: number,
    height: number,
    viewport: PdfViewport,
  ): void {
    const [ax, ay] = viewport.convertToViewportPoint(x, y);
    const [bx, by] = viewport.convertToViewportPoint(x + width, y + height);
    node.style.left = `${Math.min(ax, bx)}px`;
    node.style.top = `${Math.min(ay, by)}px`;
    node.style.width = `${Math.abs(bx - ax)}px`;
    node.style.height = `${Math.abs(by - ay)}px`;
  }

  private pdfPointsToSvgPath(points: ReadonlyArray<readonly [number, number]>, viewport: PdfViewport): string {
    if (points.length === 0) {
      return '';
    }
    const parts: string[] = [];
    points.forEach((point, index) => {
      const [x, y] = viewport.convertToViewportPoint(point[0], point[1]);
      const px = Math.round(x * 100) / 100;
      const py = Math.round(y * 100) / 100;
      parts.push(`${index === 0 ? 'M' : 'L'} ${px} ${py}`);
    });
    if (points.length === 1) {
      parts.push('l 0.01 0');
    }
    return parts.join(' ');
  }

  /** Builds the DOM preview of every draft edit on a rendered page. */
  private renderEditLayer(view: PageView, viewport: PdfViewport): void {
    view.el.querySelector(':scope > .editLayer')?.remove();
    const pageEdits = this.edits.filter((edit) => edit.page === view.number);
    if (pageEdits.length === 0) {
      return;
    }
    const layer = el('div', 'editLayer');
    layer.setAttribute('aria-hidden', 'true');
    let svg: SVGSVGElement | null = null;
    for (const edit of pageEdits) {
      if (edit.type === 'highlight') {
        const node = el('div', 'edit-highlight');
        node.dataset.editId = edit.id;
        node.style.backgroundColor = EDIT_COLOR_HEX[edit.color];
        node.style.opacity = String(HIGHLIGHT_OPACITY);
        this.placePdfRect(node, edit.x, edit.y, edit.width, edit.height, viewport);
        layer.append(node);
      } else if (edit.type === 'ink') {
        if (!svg) {
          svg = document.createElementNS(SVG_NS, 'svg');
          svg.setAttribute('class', 'edit-ink-layer');
          svg.setAttribute('aria-hidden', 'true');
          svg.setAttribute('viewBox', `0 0 ${viewport.width} ${viewport.height}`);
          layer.append(svg);
        }
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', this.pdfPointsToSvgPath(edit.points, viewport));
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', EDIT_COLOR_HEX[edit.color]);
        path.setAttribute('stroke-width', String(Math.max(0.5, edit.width * view.scale)));
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.append(path);
      } else if (edit.type === 'text') {
        const node = el('div', 'edit-text');
        node.dataset.editId = edit.id;
        node.textContent = edit.text;
        const [left, top] = viewport.convertToViewportPoint(edit.x, edit.y);
        node.style.left = `${left}px`;
        node.style.top = `${top}px`;
        node.style.width = `${edit.width * view.scale}px`;
        node.style.fontSize = `${edit.fontSize * view.scale}px`;
        node.style.color = EDIT_COLOR_HEX[edit.color];
        layer.append(node);
      } else {
        const cover = el('div', 'edit-replace-cover');
        cover.dataset.editId = edit.id;
        this.placePdfRect(cover, edit.rectX, edit.rectY, edit.rectWidth, edit.rectHeight, viewport);
        layer.append(cover);
        if (edit.text.trim().length > 0) {
          const node = el('div', 'edit-text edit-replace-text');
          node.dataset.editId = edit.id;
          node.textContent = edit.text;
          const topPdf = edit.baselineY + edit.fontSize * EDIT_TEXT_BASELINE_RATIO;
          const [left, top] = viewport.convertToViewportPoint(edit.x, topPdf);
          node.style.left = `${left}px`;
          node.style.top = `${top}px`;
          node.style.width = `${edit.width * view.scale}px`;
          node.style.fontSize = `${edit.fontSize * view.scale}px`;
          node.style.color = EDIT_COLOR_HEX[edit.color];
          layer.append(node);
        }
      }
    }
    view.el.append(layer);
  }

  private clientToPdfPoint(
    view: PageView,
    viewport: PdfViewport,
    clientX: number,
    clientY: number,
  ): [number, number] {
    const rect = view.el.getBoundingClientRect();
    const localX = clampNumber(clientX - rect.left, 0, rect.width);
    const localY = clampNumber(clientY - rect.top, 0, rect.height);
    const [x, y] = viewport.convertToPdfPoint(localX, localY);
    return [x, y];
  }

  private handlePagesPointerDown(event: PointerEvent): void {
    if (!this.docReady || this.editorTool === 'select' || event.button !== 0 || this.editInteraction) {
      return;
    }
    const target = event.target as Element | null;
    if (!target || target.closest('.text-composer')) {
      return;
    }
    const pageEl = target.closest<HTMLElement>('.pdf-page');
    if (!pageEl || !this.dom.pages.contains(pageEl)) {
      return;
    }
    const view = this.views[Number(pageEl.dataset.page) - 1];
    const viewport = view?.viewport;
    if (!view || !viewport || view.status !== 'rendered') {
      return;
    }
    if (this.editorTool === 'replace') {
      const span = target.closest<HTMLElement>('.textLayer span[data-text-index]');
      if (!span) {
        this.showToast(this.t.editor.selectTextToReplace);
        return;
      }
      event.preventDefault();
      this.openReplaceComposer(view, viewport, span);
      return;
    }
    event.preventDefault();
    const point = this.clientToPdfPoint(view, viewport, event.clientX, event.clientY);
    if (this.editorTool === 'text') {
      this.openTextComposer(view, viewport, point[0], point[1]);
      return;
    }
    if (this.editorTool === 'highlight') {
      const preview = el('div', 'edit-highlight edit-preview');
      preview.style.backgroundColor = EDIT_COLOR_HEX[this.highlightColor];
      preview.style.opacity = String(HIGHLIGHT_OPACITY);
      view.el.append(preview);
      this.editInteraction = {
        kind: 'highlight',
        pointerId: event.pointerId,
        view,
        viewport,
        start: point,
        current: point,
        preview,
      };
      return;
    }
    if (this.editorTool === 'ink') {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'edit-ink-layer edit-preview');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('viewBox', `0 0 ${viewport.width} ${viewport.height}`);
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', EDIT_COLOR_HEX[this.inkColor]);
      path.setAttribute('stroke-width', String(Math.max(0.5, this.inkWidth * view.scale)));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
      view.el.append(svg);
      const points: Array<[number, number]> = [[point[0], point[1]]];
      path.setAttribute('d', this.pdfPointsToSvgPath(points, viewport));
      this.editInteraction = {
        kind: 'ink',
        pointerId: event.pointerId,
        view,
        viewport,
        points,
        path,
      };
    }
  }

  private handleEditPointerMove(event: PointerEvent): void {
    const interaction = this.editInteraction;
    if (!interaction || event.pointerId !== interaction.pointerId) {
      return;
    }
    event.preventDefault();
    const point = this.clientToPdfPoint(interaction.view, interaction.viewport, event.clientX, event.clientY);
    if (interaction.kind === 'highlight') {
      interaction.current = point;
      const x = Math.min(interaction.start[0], point[0]);
      const y = Math.min(interaction.start[1], point[1]);
      const width = Math.abs(point[0] - interaction.start[0]);
      const height = Math.abs(point[1] - interaction.start[1]);
      this.placePdfRect(interaction.preview, x, y, width, height, interaction.viewport);
      return;
    }
    const last = interaction.points[interaction.points.length - 1];
    if (!last) {
      return;
    }
    const minDistance = 0.75 / Math.max(0.1, interaction.view.scale);
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) < minDistance) {
      return;
    }
    if (interaction.points.length < MAX_INK_POINTS) {
      interaction.points.push(point);
      interaction.path.setAttribute('d', this.pdfPointsToSvgPath(interaction.points, interaction.viewport));
    }
  }

  private handleEditPointerUp(event: PointerEvent): void {
    const interaction = this.editInteraction;
    if (!interaction || event.pointerId !== interaction.pointerId) {
      return;
    }
    if (interaction.kind === 'highlight') {
      const point = this.clientToPdfPoint(
        interaction.view,
        interaction.viewport,
        event.clientX,
        event.clientY,
      );
      interaction.current = point;
      const x = Math.min(interaction.start[0], point[0]);
      const y = Math.min(interaction.start[1], point[1]);
      const width = Math.abs(point[0] - interaction.start[0]);
      const height = Math.abs(point[1] - interaction.start[1]);
      const page = interaction.view.number;
      this.cancelEditInteraction();
      if (width >= 1 && height >= 1) {
        const edit: HighlightEdit = {
          id: this.createEditId('highlight'),
          type: 'highlight',
          page,
          x,
          y,
          width,
          height,
          color: this.highlightColor,
        };
        this.addEdit(edit);
      }
      return;
    }
    const point = this.clientToPdfPoint(interaction.view, interaction.viewport, event.clientX, event.clientY);
    const last = interaction.points[interaction.points.length - 1];
    if (last && interaction.points.length < MAX_INK_POINTS) {
      const minDistance = 0.2 / Math.max(0.1, interaction.view.scale);
      if (Math.hypot(point[0] - last[0], point[1] - last[1]) >= minDistance) {
        interaction.points.push(point);
      }
    }
    const page = interaction.view.number;
    const points = interaction.points.map((entry) => [entry[0], entry[1]] as [number, number]);
    this.cancelEditInteraction();
    if (points.length >= 1) {
      const edit: InkEdit = {
        id: this.createEditId('ink'),
        type: 'ink',
        page,
        points,
        color: this.inkColor,
        width: this.inkWidth,
      };
      this.addEdit(edit);
    }
  }

  private cancelEditInteraction(): void {
    const interaction = this.editInteraction;
    if (!interaction) {
      return;
    }
    this.editInteraction = null;
    if (interaction.kind === 'highlight') {
      interaction.preview.remove();
    } else {
      interaction.path.parentElement?.remove();
    }
  }

  private openTextComposer(view: PageView, viewport: PdfViewport, pdfX: number, pdfY: number): void {
    if (this.editorTool !== 'text') {
      return;
    }
    if (viewport.rotation !== 0) {
      this.showToast(this.t.editor.rotatedTextUnsupported);
      return;
    }
    if (this.edits.length >= MAX_PDF_EDITS) {
      this.showToast(this.t.editor.maxEditsToast);
      return;
    }
    this.cancelTextComposer();
    const t = this.t.editor;
    const pageWidth = view.dims.width;
    const pageHeight = view.dims.height;
    const boxWidth = Math.min(280, Math.max(48, pageWidth - 24));
    const x = clampNumber(pdfX, 12, Math.max(12, pageWidth - boxWidth - 12));
    const fontSize = this.textFontSize;
    // Keep the composer (three input rows + footer) inside the page when clicking near the bottom.
    const estimatedCssHeight = fontSize * view.scale * (EDIT_TEXT_LINE_HEIGHT * 3) + 86;
    const estimatedPdfHeight = estimatedCssHeight / Math.max(0.1, view.scale);
    const minY = Math.min(pageHeight - 12, estimatedPdfHeight + 4);
    const y = clampNumber(pdfY, minY, Math.max(minY, pageHeight - 12));
    const [left, top] = viewport.convertToViewportPoint(x, y);

    const wrapper = el('div', 'text-composer');
    wrapper.dataset.page = String(view.number);
    wrapper.style.left = `${left}px`;
    wrapper.style.top = `${top}px`;
    wrapper.style.width = `${Math.max(80, boxWidth * view.scale)}px`;

    const input = el('textarea', 'text-composer-input');
    input.rows = 3;
    input.maxLength = MAX_EDIT_TEXT_LENGTH;
    input.placeholder = t.composerPlaceholder;
    input.setAttribute('aria-label', t.composerAria);
    input.style.fontSize = `${fontSize * view.scale}px`;
    input.style.color = EDIT_COLOR_HEX[this.textColor];

    const footer = el('div', 'text-composer-footer');
    const hint = el('span', 'text-composer-hint', t.composerHint);
    const buttons = el('div', 'text-composer-buttons');
    const cancelButton = el('button', 'btn-secondary btn-small text-composer-cancel', t.composerCancel);
    cancelButton.type = 'button';
    const addButton = el('button', 'btn-primary btn-small text-composer-add', t.composerAdd);
    addButton.type = 'button';
    buttons.append(cancelButton, addButton);
    footer.append(hint, buttons);
    wrapper.append(input, footer);

    wrapper.addEventListener('pointerdown', (event: PointerEvent) => event.stopPropagation());
    input.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.cancelTextComposer();
        return;
      }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.stopPropagation();
        this.commitTextComposer();
      }
    });
    cancelButton.addEventListener('click', (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.cancelTextComposer();
    });
    addButton.addEventListener('click', (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.commitTextComposer();
    });

    this.textComposer = {
      mode: 'insert',
      replace: null,
      view,
      viewport,
      x,
      y,
      width: boxWidth,
      fontSize,
      color: this.textColor,
      wrapper,
      input,
      hint,
      addButton,
      cancelButton,
    };
    view.el.append(wrapper);
    input.focus({ preventScroll: true });
  }

  /**
   * Opens the composer above an existing text item. On save the host removes the original
   * text operators and writes the replacement at the original baseline.
   */
  private openReplaceComposer(view: PageView, viewport: PdfViewport, span: HTMLElement): void {
    if (this.editorTool !== 'replace') {
      return;
    }
    if (viewport.rotation !== 0) {
      this.showToast(this.t.editor.rotatedTextUnsupported);
      return;
    }
    if (this.edits.length >= MAX_PDF_EDITS) {
      this.showToast(this.t.editor.maxEditsToast);
      return;
    }
    const index = Number(span.dataset.textIndex);
    const item = Number.isInteger(index) ? view.textItems?.[index] ?? null : null;
    if (!item || item.str.trim().length === 0) {
      this.showToast(this.t.editor.selectTextToReplace);
      return;
    }
    const [a, b, c, d, e, f] = item.transform;
    if (
      a === undefined ||
      b === undefined ||
      c === undefined ||
      d === undefined ||
      e === undefined ||
      f === undefined ||
      Math.abs(b) > 0.01 ||
      Math.abs(c) > 0.01 ||
      a <= 0 ||
      d <= 0
    ) {
      this.showToast(this.t.editor.rotatedTextUnsupported);
      return;
    }
    this.cancelTextComposer();
    this.cancelEditInteraction();
    const t = this.t.editor;
    const fontSize = Math.max(3, Math.abs(d));
    const originalWidth = Math.max(item.width, fontSize * 0.4);
    const rectX = e - 1.5;
    const rectY = f - fontSize * 0.35;
    const rectWidth = originalWidth + 3;
    const rectHeight = fontSize * 1.45;
    const pageWidth = view.dims.width;
    const layoutWidth = Math.max(originalWidth, Math.min(260, Math.max(40, pageWidth - e - 12)));
    const topPdf = f + fontSize * EDIT_TEXT_BASELINE_RATIO;
    const [left, top] = viewport.convertToViewportPoint(e, topPdf);

    const wrapper = el('div', 'text-composer text-composer-replace');
    wrapper.dataset.page = String(view.number);
    wrapper.style.left = `${left}px`;
    wrapper.style.top = `${top}px`;
    wrapper.style.width = `${Math.max(180, layoutWidth * view.scale)}px`;

    const input = el('textarea', 'text-composer-input');
    input.rows = 3;
    input.maxLength = MAX_EDIT_TEXT_LENGTH;
    input.spellcheck = false;
    input.value = item.str;
    input.setAttribute('aria-label', t.replaceAria);
    input.style.fontSize = `${Math.min(Math.max(12, fontSize * view.scale), 28)}px`;
    input.style.color = EDIT_COLOR_HEX[this.textColor];

    const footer = el('div', 'text-composer-footer');
    const hint = el('span', 'text-composer-hint', t.replaceHint);
    const buttons = el('div', 'text-composer-buttons');
    const cancelButton = el('button', 'btn-secondary btn-small text-composer-cancel', t.composerCancel);
    cancelButton.type = 'button';
    const addButton = el('button', 'btn-primary btn-small text-composer-add', t.replaceAction);
    addButton.type = 'button';
    buttons.append(cancelButton, addButton);
    footer.append(hint, buttons);
    wrapper.append(input, footer);

    wrapper.addEventListener('pointerdown', (event: PointerEvent) => event.stopPropagation());
    input.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.cancelTextComposer();
        return;
      }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.stopPropagation();
        this.commitTextComposer();
      }
    });
    cancelButton.addEventListener('click', (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.cancelTextComposer();
    });
    addButton.addEventListener('click', (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      this.commitTextComposer();
    });

    this.textComposer = {
      mode: 'replace',
      replace: {
        original: item.str,
        x: e,
        baselineY: f,
        fontSize,
        rectX,
        rectY,
        rectWidth,
        rectHeight,
        layoutWidth,
      },
      view,
      viewport,
      x: e,
      y: topPdf,
      width: layoutWidth,
      fontSize,
      color: this.textColor,
      wrapper,
      input,
      hint,
      addButton,
      cancelButton,
    };
    view.el.append(wrapper);
    input.focus({ preventScroll: true });
    input.select();
  }

  private updateOpenComposerStyle(): void {
    const composer = this.textComposer;
    if (!composer) {
      return;
    }
    composer.color = this.textColor;
    if (composer.mode === 'insert') {
      composer.fontSize = this.textFontSize;
      composer.input.style.fontSize = `${this.textFontSize * composer.view.scale}px`;
    } else {
      composer.input.style.fontSize = `${Math.min(Math.max(12, composer.fontSize * composer.view.scale), 28)}px`;
    }
    composer.input.style.color = EDIT_COLOR_HEX[this.textColor];
  }

  private refreshTextComposerLanguage(): void {
    const composer = this.textComposer;
    if (!composer) {
      return;
    }
    const t = this.t.editor;
    const replacing = composer.mode === 'replace';
    composer.input.placeholder = replacing ? '' : t.composerPlaceholder;
    composer.input.setAttribute('aria-label', replacing ? t.replaceAria : t.composerAria);
    composer.hint.textContent = replacing ? t.replaceHint : t.composerHint;
    composer.addButton.textContent = replacing ? t.replaceAction : t.composerAdd;
    composer.cancelButton.textContent = t.composerCancel;
    composer.addButton.title = replacing ? t.replaceAction : t.composerAdd;
    composer.cancelButton.title = t.composerCancel;
  }

  private commitTextComposer(): void {
    const composer = this.textComposer;
    if (!composer) {
      return;
    }
    let text = composer.input.value.replace(/\r\n?/g, '\n').trim();
    let truncated = false;
    const chars = Array.from(text);
    if (chars.length > MAX_EDIT_TEXT_LENGTH) {
      text = chars.slice(0, MAX_EDIT_TEXT_LENGTH).join('');
      truncated = true;
    }
    const hasAstral = /[\u{10000}-\u{10FFFF}]/u.test(text);
    this.cancelTextComposer();
    if (composer.mode === 'replace' && composer.replace) {
      const target = composer.replace;
      if (text === target.original.trim()) {
        return;
      }
      const edit: ReplaceTextEdit = {
        id: this.createEditId('replace'),
        type: 'replace-text',
        page: composer.view.number,
        x: target.x,
        baselineY: target.baselineY,
        width: target.layoutWidth,
        fontSize: target.fontSize,
        color: composer.color,
        text,
        rectX: target.rectX,
        rectY: target.rectY,
        rectWidth: target.rectWidth,
        rectHeight: target.rectHeight,
      };
      this.addEdit(edit);
      if (truncated) {
        this.showToast(this.t.editor.textTooLongToast);
      } else if (hasAstral) {
        this.showToast(this.t.editor.unsupportedGlyph);
      }
      return;
    }
    if (text.trim().length === 0) {
      return;
    }
    const edit: TextEdit = {
      id: this.createEditId('text'),
      type: 'text',
      page: composer.view.number,
      x: composer.x,
      y: composer.y,
      width: composer.width,
      fontSize: composer.fontSize,
      color: composer.color,
      text,
    };
    this.addEdit(edit);
    if (truncated) {
      this.showToast(this.t.editor.textTooLongToast);
    } else if (hasAstral) {
      this.showToast(this.t.editor.unsupportedGlyph);
    }
  }

  private cancelTextComposer(): void {
    const composer = this.textComposer;
    if (!composer) {
      return;
    }
    this.textComposer = null;
    composer.wrapper.remove();
  }

  // ---------------------------------------------------------------------------
  // Theme handling
  // ---------------------------------------------------------------------------

  private getThemeEnvironment(): ThemeEnvironment {
    const style = getComputedStyle(document.body);
    const classes = document.body.classList;
    const kind: ThemeEnvironment['kind'] = classes.contains('vscode-dark')
      ? 'dark'
      : classes.contains('vscode-high-contrast')
        ? 'high-contrast'
        : 'light';
    return {
      kind,
      editorBackground: style.getPropertyValue('--vscode-editor-background').trim() || undefined,
      editorForeground: style.getPropertyValue('--vscode-editor-foreground').trim() || undefined,
      accentColor: style.getPropertyValue('--vscode-button-background').trim() || undefined,
    };
  }

  private observeHostEnvironment(): void {
    if (typeof MutationObserver === 'undefined') {
      return;
    }
    this.bodyObserver = new MutationObserver(() => {
      if (this.envRefreshScheduled) {
        return;
      }
      this.envRefreshScheduled = true;
      this.envObserverRaf = requestAnimationFrame(() => {
        this.envRefreshScheduled = false;
        this.envObserverRaf = null;
        this.refreshEnvironmentFromHost();
      });
    });
    this.bodyObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-vscode-theme-kind'],
    });
  }

  private refreshEnvironmentFromHost(): void {
    const environment = this.getThemeEnvironment();
    const signature = JSON.stringify(environment);
    if (signature === this.envSignature) {
      return;
    }
    if (this.currentTheme === 'auto') {
      this.applyTheme('auto', { rerender: this.docReady });
    } else {
      this.envSignature = signature;
      this.renderThemeOptions();
    }
  }

  private applyHostTheme(theme: ThemeId): void {
    this.settings = { ...this.settings, theme };
    if (theme !== this.currentTheme) {
      this.applyTheme(theme, { rerender: this.docReady });
      return;
    }
    this.updateThemeButton();
    this.renderThemeOptions();
  }

  private applyTheme(
    theme: ThemeId,
    options: { rerender?: boolean; rebuildMenu?: boolean } = {},
  ): void {
    const environment = this.getThemeEnvironment();
    const envSignature = JSON.stringify(environment);
    this.envSignature = envSignature;
    const nextPalette = resolveTheme(theme, environment);
    const changed =
      !this.palette ||
      this.palette.paper.r !== nextPalette.paper.r ||
      this.palette.paper.g !== nextPalette.paper.g ||
      this.palette.paper.b !== nextPalette.paper.b ||
      this.palette.ink.r !== nextPalette.ink.r ||
      this.palette.ink.g !== nextPalette.ink.g ||
      this.palette.ink.b !== nextPalette.ink.b ||
      this.palette.chromaWeight !== nextPalette.chromaWeight;
    this.palette = nextPalette;
    this.currentTheme = theme;
    this.app.dataset.theme = theme;

    const colors = getViewerColors(nextPalette);
    this.app.style.setProperty('--paper', cssRgb(nextPalette.paper));
    this.app.style.setProperty('--ink', cssRgb(nextPalette.ink));
    this.app.style.setProperty('--viewer-stage', colors.stage);
    this.app.style.setProperty('--page-border', colors.border);
    this.app.style.setProperty('--page-shadow', colors.shadow);
    this.app.style.setProperty('--selection-bg', colors.selection);

    this.updateThemeButton();
    this.renderThemeOptions();
    if (options.rebuildMenu) {
      // Kept for callers that want explicit refresh even when environment is unchanged.
      this.renderThemeOptions();
    }
    if (options.rerender !== false && this.docReady && changed) {
      this.invalidateAllPages();
    }
  }

  private updateThemeButton(): void {
    const t = this.t;
    const name = this.currentTheme === 'auto' ? t.theme.autoName : t.theme.presets[this.currentTheme].name;
    const primary = resolveThemePrimaryColor(this.currentTheme, this.getThemeEnvironment(), this.palette);
    this.dom.themeLabel.textContent = name;
    this.dom.themeDot.style.setProperty('--dot-color', rgbToCss(primary));
    const description = t.theme.buttonAria(name);
    this.dom.themeBtn.setAttribute('aria-label', description);
    this.dom.themeBtn.title = description;
  }

  private renderThemeOptions(): void {
    const t = this.t.theme;
    const environment = this.getThemeEnvironment();
    const autoPalette = resolveTheme('auto', environment);
    const kindName =
      environment.kind === 'dark' || environment.kind === 'high-contrast' ? t.kindDark : t.kindLight;
    interface Option {
      id: ThemeId;
      name: string;
      description: string;
      paper: ReturnType<typeof resolveTheme>['paper'];
      ink: ReturnType<typeof resolveTheme>['ink'];
      auto?: boolean;
    }
    const options: Option[] = [
      {
        id: 'auto',
        name: t.autoName,
        description: t.autoDesc(kindName),
        paper: autoPalette.paper,
        ink: autoPalette.ink,
        auto: true,
      },
      ...THEME_DEFINITIONS.map((definition) => ({
        id: definition.id,
        name: t.presets[definition.id].name,
        description: t.presets[definition.id].description,
        paper: definition.paper,
        ink: definition.ink,
      })),
    ];
    const fragment = document.createDocumentFragment();
    for (const option of options) {
      const button = el('button', 'theme-option');
      button.type = 'button';
      button.setAttribute('role', 'menuitemradio');
      button.setAttribute('aria-checked', String(option.id === this.currentTheme));
      button.dataset.themeId = option.id;
      button.title = `${option.name} · ${option.description}`;

      const swatch = el('span', 'theme-swatch', 'Aa');
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.setProperty('--sw-paper', rgbToCss(option.paper));
      swatch.style.setProperty('--sw-ink', rgbToCss(option.ink));

      const copy = el('span', 'theme-copy');
      const name = el('span', 'theme-name');
      name.append(el('span', '', option.name));
      if (option.auto) {
        name.append(el('span', 'auto-tag', t.autoTag));
      }
      copy.append(name, el('span', 'theme-desc', option.description));

      const radio = el('span', 'theme-radio');
      radio.innerHTML = icon('check', 13);
      button.append(swatch, copy, radio);
      fragment.append(button);
    }
    this.dom.themeOptions.replaceChildren(fragment);
  }

  // ---------------------------------------------------------------------------
  // Popovers (theme picker, language picker and zoom menu)
  // ---------------------------------------------------------------------------

  private togglePopover(kind: PopoverKind): void {
    if (this.popover?.kind === kind) {
      this.closePopover(true);
      return;
    }
    this.closePopover(false);
    const menu =
      kind === 'theme' ? this.dom.themeMenu : kind === 'zoom' ? this.dom.zoomMenu : this.dom.languageMenu;
    const trigger =
      kind === 'theme' ? this.dom.themeBtn : kind === 'zoom' ? this.dom.zoomMenuBtn : this.dom.languageBtn;
    if (kind === 'theme') {
      this.renderThemeOptions();
    } else if (kind === 'zoom') {
      this.renderZoomMenu();
    } else {
      this.renderLanguageOptions();
    }
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    this.popover = { kind, menu, trigger };
    this.positionPopover(menu, trigger, kind);
    requestAnimationFrame(() => {
      if (this.popover?.menu !== menu) {
        return;
      }
      const checked = menu.querySelector<HTMLElement>('[aria-checked="true"]');
      (checked ?? menu.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    });
  }

  private closePopover(restoreFocus: boolean): void {
    const current = this.popover;
    if (!current) {
      return;
    }
    current.menu.hidden = true;
    current.trigger.setAttribute('aria-expanded', 'false');
    this.popover = null;
    if (restoreFocus) {
      current.trigger.focus({ preventScroll: true });
    }
  }

  private positionPopover(menu: HTMLDivElement, trigger: HTMLButtonElement, kind: PopoverKind): void {
    menu.style.visibility = 'hidden';
    menu.hidden = false;
    const triggerRect = trigger.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const margin = 10;
    let left =
      kind === 'theme'
        ? triggerRect.right - width
        : kind === 'language'
          ? triggerRect.left
          : triggerRect.left + triggerRect.width / 2 - width / 2;
    left = clampNumber(left, margin, Math.max(margin, window.innerWidth - width - margin));
    let top = triggerRect.bottom + 8;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, triggerRect.top - height - 8);
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = '';
  }

  private renderZoomMenu(): void {
    const t = this.t.zoom;
    const menu = this.dom.zoomMenu;
    const fragment = document.createDocumentFragment();
    const heading = el('div', 'zoom-section-label', t.menuHeading);
    fragment.append(heading);
    for (const mode of ['fit-width', 'fit-page'] as const) {
      const button = el('button', 'zoom-option');
      button.type = 'button';
      button.setAttribute('role', 'menuitemradio');
      button.setAttribute('aria-checked', String(this.view.zoomMode === mode));
      button.dataset.zoomMode = mode;
      const label = mode === 'fit-width' ? t.fitWidth : t.fitPage;
      button.append(el('span', 'zoom-option-label', label));
      button.append(
        el('span', 'zoom-value', formatZoomPercent(this.fitScale(mode) / PDF_TO_CSS * 100)),
      );
      const check = el('span', 'zoom-check');
      check.innerHTML = icon('check', 15);
      button.append(check);
      fragment.append(button);
    }
    fragment.append(el('div', 'zoom-divider'));
    const presetHeading = el('div', 'zoom-section-label', t.fixedHeading);
    fragment.append(presetHeading);
    const presets = el('div', 'zoom-presets');
    for (const percent of [50, 75, 100, 125, 150, 200, 300, 400]) {
      const chip = el('button', 'zoom-chip', `${percent}%`);
      chip.type = 'button';
      chip.dataset.zoomPercent = String(percent);
      chip.setAttribute('aria-pressed', String(
        this.view.zoomMode === 'custom' && Math.abs(this.view.zoomPercent - percent) < 0.5,
      ));
      if (this.view.zoomMode === 'custom' && Math.abs(this.view.zoomPercent - percent) < 0.5) {
        chip.classList.add('is-active');
      }
      chip.setAttribute(
        'aria-label',
        t.presetAria(percent),
      );
      presets.append(chip);
    }
    fragment.append(presets);
    fragment.append(el('p', 'popover-hint', t.hint));
    menu.replaceChildren(fragment);
  }

  private renderLanguageOptions(): void {
    const fragment = document.createDocumentFragment();
    for (const setting of LANGUAGE_SETTING_IDS) {
      const isAuto = setting === 'auto';
      const button = el('button', 'language-option');
      button.type = 'button';
      button.setAttribute('role', 'menuitemradio');
      button.setAttribute('aria-checked', String(setting === this.settings.languageMode));
      button.dataset.languageId = setting;
      if (setting === this.settings.languageMode) {
        button.classList.add('is-active');
      }
      const name = el(
        'span',
        'language-option-name',
        isAuto ? this.t.language.followSystem : LANGUAGE_NATIVE_NAMES[setting],
      );
      const code = el(
        'span',
        'language-option-code',
        isAuto ? LANGUAGE_NATIVE_NAMES[this.settings.systemLanguage] : setting,
      );
      const check = el('span', 'language-option-check');
      check.innerHTML = icon('check', 15);
      button.append(name, code, check);
      fragment.append(button);
    }
    this.dom.languageOptions.replaceChildren(fragment);
  }

  private updateLanguageButton(): void {
    const nativeName = LANGUAGE_NATIVE_NAMES[this.language];
    const label = this.t.language.buttonAria(nativeName);
    this.dom.languageBtn.setAttribute('aria-label', label);
    this.dom.languageBtn.title = label;
    this.dom.languageBtn.dataset.language = this.language;
    this.dom.languageBtn.dataset.languageMode = this.settings.languageMode;
  }

  private localizeStaticShell(): void {
    const shell = this.t.shell;
    const valueFor = (key: string | undefined): string | null => {
      if (!key || !(key in shell)) {
        return null;
      }
      const value = shell[key as keyof Messages['shell']];
      return typeof value === 'string' ? value : null;
    };
    for (const node of this.app.querySelectorAll<HTMLElement>('[data-i18n]')) {
      const value = valueFor(node.dataset.i18n);
      if (value !== null) {
        node.textContent = value;
      }
    }
    for (const node of this.app.querySelectorAll<HTMLElement>('[data-i18n-aria-label]')) {
      const value = valueFor(node.dataset.i18nAriaLabel);
      if (value !== null) {
        node.setAttribute('aria-label', value);
      }
    }
    for (const node of this.app.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
      const value = valueFor(node.dataset.i18nTitle);
      if (value !== null) {
        node.title = value;
      }
    }
  }

  /**
   * Switches every visible reader string (including dynamically rendered lists and
   * overlays' controls) to the selected language without rebuilding the page DOM.
   */
  private applyLanguage(language: LanguageId): void {
    this.language = language;
    this.settings = { ...this.settings, language };
    document.documentElement.lang = language;
    this.app.dataset.language = language;
    if (this.popover) {
      this.closePopover(false);
    }
    this.localizeStaticShell();
    this.updateLanguageButton();
    this.updateCurrentPageUi();
    this.updateZoomControls();
    this.updateThemeButton();
    this.renderThemeOptions();
    this.renderZoomMenu();
    this.renderLanguageOptions();
    this.updateBookmarkControls();
    this.updateFullscreenUi();
    this.updateOutlineControls();
    this.refreshTextComposerLanguage();
    this.renderEditorPanel();
    this.updateEditCount();
    this.setSidebarOpen(this.sidebarOpen, false);
    this.renderBookmarks();
    this.renderOutline();
    for (const view of this.views) {
      view.el.setAttribute('aria-label', this.t.pageStatus(view.number, this.numPages));
    }
  }

  private handleGlobalKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented) {
      return;
    }
    if (this.popover) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closePopover(true);
      }
      return;
    }
    if (event.key === 'Escape' && this.textComposer) {
      event.preventDefault();
      this.cancelTextComposer();
      return;
    }
    if (event.key === 'Escape' && this.editInteraction) {
      event.preventDefault();
      this.cancelEditInteraction();
      return;
    }
    const target = event.target;
    const typing =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLElement && target.isContentEditable);
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (this.docReady) {
        this.requestSaveEdits();
      }
      return;
    }
    if (event.key === 'Escape') {
      if (this.fullscreen) {
        event.preventDefault();
        this.setFullscreen(false, { restoreFocus: true });
        return;
      }
      if (!typing && this.editorTool !== 'select') {
        event.preventDefault();
        this.setEditorTool('select');
        return;
      }
      if (!typing && this.sidebarOpen && window.innerWidth <= 760) {
        this.setSidebarOpen(false);
      }
      return;
    }
    if (typing) {
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) {
          this.redoEdits();
        } else {
          this.undoEdits();
        }
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        this.redoEdits();
        return;
      }
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this.jumpToPage(this.currentPage - 1, { announce: true });
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this.jumpToPage(this.currentPage + 1, { announce: true });
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if ((event.key === 'f' || event.key === 'F' || event.key === 'F11') && this.docReady) {
      event.preventDefault();
      this.setFullscreen(!this.fullscreen);
      return;
    }
    if ((event.key === 'b' || event.key === 'B') && this.docReady) {
      event.preventDefault();
      this.toggleBookmarkAtCurrentPage();
    }
  }

  // ---------------------------------------------------------------------------
  // Fullscreen reading
  // ---------------------------------------------------------------------------

  private updateFullscreenUi(): void {
    const t = this.t.fullscreen;
    const active = this.fullscreen;
    this.app.classList.toggle('is-fullscreen', active);
    this.app.dataset.fullscreen = active ? 'true' : 'false';
    this.dom.fullscreenBtn.disabled = !this.docReady;
    this.dom.fullscreenBtn.setAttribute('aria-pressed', String(active));
    const label = active ? t.exitLabel : t.enterLabel;
    this.dom.fullscreenBtn.setAttribute('aria-label', label);
    this.dom.fullscreenBtn.title = label;
    this.dom.fullscreenBtn.innerHTML = icon(active ? 'minimize' : 'maximize', 18);
    this.dom.fullscreenExit.hidden = !active;
    this.dom.fullscreenExit.setAttribute('aria-label', t.exitLabel);
    this.dom.fullscreenExit.title = t.exitLabel;
    this.dom.fullscreenExit.innerHTML = `${icon('minimize', 16)}<span>${t.exitButton}</span><kbd>Esc</kbd>`;
  }

  private setFullscreen(
    active: boolean,
    options: { restoreFocus?: boolean; nativeChange?: boolean } = {},
  ): void {
    if (active === this.fullscreen) {
      return;
    }
    if (active && !this.docReady) {
      return;
    }
    this.fullscreen = active;
    this.updateFullscreenUi();
    this.updateScrimVisibility();
    this.post({ type: 'setWindowFullscreen', active });
    if (active) {
      this.closePopover(false);
      this.hideToast();
      this.dom.viewer.focus({ preventScroll: true });
      this.requestNativeFullscreen();
      this.showToast(this.t.fullscreen.enterToast, { duration: 3200 });
    } else {
      if (!options.nativeChange) {
        this.exitNativeFullscreen();
      }
      this.hideToast();
      if (options.restoreFocus) {
        this.dom.fullscreenBtn.focus({ preventScroll: true });
      }
    }
    this.queueFitRelayout();
    if (this.popover) {
      this.positionPopover(this.popover.menu, this.popover.trigger, this.popover.kind);
    }
  }

  /**
   * Asks the browser for true fullscreen. VS Code webviews may refuse the request (the
   * host controls the iframe's permissions); the in-reader immersive layout already
   * fills the webview and stays active in that case, so this is a progressive enhancement.
   */
  private requestNativeFullscreen(): void {
    if (document.fullscreenElement) {
      return;
    }
    try {
      const result = document.documentElement.requestFullscreen?.();
      if (result && typeof result.catch === 'function') {
        result.catch(() => undefined);
      }
    } catch {
      // Keep the immersive layout.
    }
  }

  private exitNativeFullscreen(): void {
    if (!document.fullscreenElement) {
      return;
    }
    try {
      const result = document.exitFullscreen?.();
      if (result && typeof result.catch === 'function') {
        result.catch(() => undefined);
      }
    } catch {
      // The browser may already have left fullscreen.
    }
  }

  // ---------------------------------------------------------------------------
  // Sidebar
  // ---------------------------------------------------------------------------

  private setSidebarOpen(open: boolean, persist = true): void {
    this.sidebarOpen = open;
    this.app.classList.toggle('sidebar-open', open);
    this.app.dataset.sidebar = open ? 'open' : 'closed';
    this.dom.sidebarToggle.setAttribute('aria-expanded', String(open));
    const label = open ? this.t.shell.collapseSidebar : this.t.shell.expandSidebar;
    this.dom.sidebarToggle.setAttribute('aria-label', label);
    this.dom.sidebarToggle.title = label;
    this.updateScrimVisibility();
    if (!open && this.editorTool !== 'select') {
      this.cancelEditInteraction();
      this.cancelTextComposer();
      this.editorTool = 'select';
      this.app.dataset.editorTool = this.editorTool;
      this.app.classList.remove('is-editing');
      this.renderEditorPanel();
    }
    if (persist) {
      this.persistUiState();
      if (open) {
        this.scrollActiveBookmarkIntoView();
      }
    }
  }

  private updateScrimVisibility(): void {
    this.dom.scrim.hidden = !(this.sidebarOpen && !this.fullscreen && window.innerWidth <= 760);
  }

  private setSidebarTab(tab: SidebarTab, persist = true): void {
    if (tab !== 'edit' && this.editorTool !== 'select') {
      this.cancelEditInteraction();
      this.cancelTextComposer();
      this.editorTool = 'select';
      this.app.dataset.editorTool = this.editorTool;
      this.app.classList.remove('is-editing');
    }
    this.sidebarTab = tab;
    const bookmarkSelected = tab === 'bookmarks';
    const outlineSelected = tab === 'outline';
    const editSelected = tab === 'edit';
    this.dom.bookmarkTab.setAttribute('aria-selected', String(bookmarkSelected));
    this.dom.outlineTab.setAttribute('aria-selected', String(outlineSelected));
    this.dom.editTab.setAttribute('aria-selected', String(editSelected));
    this.dom.bookmarkTab.tabIndex = bookmarkSelected ? 0 : -1;
    this.dom.outlineTab.tabIndex = outlineSelected ? 0 : -1;
    this.dom.editTab.tabIndex = editSelected ? 0 : -1;
    this.dom.bookmarksPanel.hidden = !bookmarkSelected;
    this.dom.outlinePanel.hidden = !outlineSelected;
    this.dom.editPanel.hidden = !editSelected;
    this.app.dataset.sidebarTab = tab;
    if (outlineSelected) {
      this.renderOutline();
    } else if (editSelected) {
      this.renderEditorPanel();
    }
    if (persist) {
      this.persistUiState();
    }
  }

  // ---------------------------------------------------------------------------
  // Bookmarks
  // ---------------------------------------------------------------------------

  private findBookmarkOnPage(page = this.currentPage): Bookmark | undefined {
    return this.bookmarks.find((bookmark) => bookmark.page === page);
  }

  private handleBookmarksChanged(next: Bookmark[]): void {
    const pending = this.pendingAddition;
    this.bookmarks = sortBookmarks(next);
    if (this.editingBookmarkId && !this.bookmarks.some((bookmark) => bookmark.id === this.editingBookmarkId)) {
      this.editingBookmarkId = null;
    }
    this.renderBookmarks();
    this.updateBookmarkControls();
    if (!pending) {
      return;
    }
    const added = this.findBookmarkOnPage(pending.page);
    if (!added) {
      // This can be a reply to an earlier request (for example a removal or undo).
      // Keep waiting for the addBookmark reply; its timer clears the pending state if
      // the host could not complete the request.
      return;
    }
    this.clearPendingAddition();
    this.addingBookmark = false;
    if (pending.mode === 'edit') {
      this.startEditingBookmark(added.id);
    } else {
      this.showToast(this.t.bookmarks.addedToast(added.page), {
        actionLabel: this.t.bookmarks.renameAction,
        onAction: () => this.startEditingBookmark(added.id),
        duration: 6000,
      });
    }
  }

  private handleAddBookmarkButton(): void {
    if (!this.docReady) {
      return;
    }
    const existing = this.findBookmarkOnPage();
    if (existing) {
      this.startEditingBookmark(existing.id);
    } else {
      this.startBookmarkAddition('edit');
    }
  }

  private toggleBookmarkAtCurrentPage(): void {
    if (!this.docReady) {
      return;
    }
    const existing = this.findBookmarkOnPage();
    if (existing) {
      this.removeBookmark(existing.id);
    } else {
      this.startBookmarkAddition('toast');
    }
  }

  private startBookmarkAddition(mode: 'edit' | 'toast'): void {
    if (!this.docReady || this.addingBookmark) {
      return;
    }
    const existing = this.findBookmarkOnPage();
    if (existing) {
      if (mode === 'edit') {
        this.startEditingBookmark(existing.id);
      } else {
        this.showToast(this.t.bookmarks.alreadyToast, {
          actionLabel: this.t.bookmarks.renameAction,
          onAction: () => this.startEditingBookmark(existing.id),
        });
      }
      return;
    }
    this.addingBookmark = true;
    const page = this.currentPage;
    const generation = this.loadGeneration;
    void this.deriveBookmarkTitle(page)
      .then((title) => {
        if (generation !== this.loadGeneration || !this.docReady) {
          this.addingBookmark = false;
          return;
        }
        if (this.findBookmarkOnPage(page)) {
          this.addingBookmark = false;
          const duplicate = this.findBookmarkOnPage(page);
          if (mode === 'edit' && duplicate) {
            this.startEditingBookmark(duplicate.id);
          }
          return;
        }
        this.sendBookmarkAddition(page, title, mode);
      })
      .catch((error: unknown) => {
        console.warn('[Honhsi PDF] 无法生成书签标题', error);
        this.addingBookmark = false;
        if (generation === this.loadGeneration && this.docReady && !this.findBookmarkOnPage(page)) {
          this.sendBookmarkAddition(page, this.t.pageFallback(page), mode);
        }
      });
  }

  private sendBookmarkAddition(page: number, title: string, mode: 'edit' | 'toast'): void {
    this.pendingAddition = { page, mode };
    this.post({ type: 'addBookmark', page, title });
    if (this.pendingAdditionTimer !== null) {
      clearTimeout(this.pendingAdditionTimer);
    }
    this.pendingAdditionTimer = window.setTimeout(() => {
      this.pendingAdditionTimer = null;
      if (this.pendingAddition?.page === page) {
        this.pendingAddition = null;
        this.addingBookmark = false;
      }
    }, 3000);
  }

  private clearPendingAddition(): void {
    this.pendingAddition = null;
    if (this.pendingAdditionTimer !== null) {
      clearTimeout(this.pendingAdditionTimer);
      this.pendingAdditionTimer = null;
    }
  }

  private async deriveBookmarkTitle(page: number): Promise<string> {
    const pdf = this.pdf;
    if (!pdf) {
      return this.t.pageFallback(page);
    }
    try {
      const pdfPage = await pdf.getPage(page);
      const content = await pdfPage.getTextContent();
      const title = deriveTitleFromTextItems(content.items as unknown as PdfTextItemLike[]);
      return title || this.t.pageFallback(page);
    } catch {
      return this.t.pageFallback(page);
    }
  }

  private removeBookmark(id: string): void {
    const bookmark = this.bookmarks.find((item) => item.id === id);
    if (!bookmark) {
      return;
    }
    this.bookmarks = this.bookmarks.filter((item) => item.id !== id);
    this.clearPendingAddition();
    if (this.editingBookmarkId === id) {
      this.editingBookmarkId = null;
    }
    this.renderBookmarks();
    this.updateBookmarkControls();
    this.post({ type: 'removeBookmark', id });
    this.showToast(this.t.bookmarks.deleteToast(bookmark.page), {
      actionLabel: this.t.bookmarks.undoAction,
      onAction: () => this.undoRemoveBookmark(bookmark),
      duration: 7000,
    });
  }

  private undoRemoveBookmark(bookmark: Bookmark): void {
    if (this.bookmarks.some((item) => item.id === bookmark.id || item.page === bookmark.page)) {
      this.showToast(this.t.bookmarks.cannotUndo);
      return;
    }
    this.bookmarks = sortBookmarks([...this.bookmarks, { ...bookmark }]);
    this.renderBookmarks();
    this.updateBookmarkControls();
    this.post({ type: 'restoreBookmark', bookmark: { ...bookmark } });
  }

  private startEditingBookmark(id: string): void {
    if (!this.bookmarks.some((bookmark) => bookmark.id === id)) {
      return;
    }
    this.editingBookmarkId = id;
    if (this.sidebarTab !== 'bookmarks') {
      this.setSidebarTab('bookmarks');
    }
    if (!this.sidebarOpen) {
      this.setSidebarOpen(true);
    }
    this.renderBookmarks();
    requestAnimationFrame(() => {
      const input = this.dom.bookmarksList.querySelector<HTMLInputElement>('.bookmark-edit-input');
      if (input) {
        input.focus({ preventScroll: true });
        input.select();
        input.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  private commitBookmarkEdit(id: string, rawValue: string): void {
    if (this.editingBookmarkId !== id) {
      return;
    }
    this.editingBookmarkId = null;
    const bookmark = this.bookmarks.find((item) => item.id === id);
    if (!bookmark) {
      this.renderBookmarks();
      return;
    }
    const title = truncateTitle(rawValue);
    if (!title) {
      this.renderBookmarks();
      this.showToast(this.t.bookmarks.emptyTitleToast);
      return;
    }
    if (title === bookmark.title) {
      this.renderBookmarks();
      return;
    }
    bookmark.title = title;
    this.renderBookmarks();
    this.updateBookmarkControls();
    this.post({ type: 'renameBookmark', id, title });
  }

  private cancelBookmarkEdit(): void {
    if (this.editingBookmarkId === null) {
      return;
    }
    this.editingBookmarkId = null;
    this.renderBookmarks();
  }

  private handleBookmarkClick(event: MouseEvent): void {
    const target = (event.target as Element | null)?.closest<HTMLElement>('[data-action]');
    if (!target || !this.dom.bookmarksList.contains(target)) {
      return;
    }
    const id = target.dataset.id;
    if (!id) {
      return;
    }
    switch (target.dataset.action) {
      case 'open': {
        const bookmark = this.bookmarks.find((item) => item.id === id);
        if (bookmark) {
          this.jumpToPage(bookmark.page, { announce: true });
        }
        break;
      }
      case 'edit':
        this.startEditingBookmark(id);
        break;
      case 'delete':
        this.removeBookmark(id);
        break;
      case 'save': {
        const input = target
          .closest('.bookmark-item')
          ?.querySelector<HTMLInputElement>('.bookmark-edit-input');
        this.commitBookmarkEdit(id, input?.value ?? '');
        break;
      }
      case 'cancel':
        this.cancelBookmarkEdit();
        break;
      default:
        break;
    }
  }

  private handleBookmarkInputKeydown(event: KeyboardEvent): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.classList.contains('bookmark-edit-input')) {
      return;
    }
    const id = input.dataset.bookmarkInput;
    if (!id) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.commitBookmarkEdit(id, input.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancelBookmarkEdit();
    }
  }

  private handleBookmarkInputBlur(event: FocusEvent): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.classList.contains('bookmark-edit-input')) {
      return;
    }
    const id = input.dataset.bookmarkInput;
    if (!id || this.editingBookmarkId !== id) {
      return;
    }
    const next = event.relatedTarget as Node | null;
    const item = input.closest('.bookmark-item');
    if (next && item && item.contains(next)) {
      return;
    }
    this.commitBookmarkEdit(id, input.value);
  }

  private updateBookmarkControls(): void {
    const t = this.t.bookmarks;
    const bookmark = this.docReady ? this.findBookmarkOnPage() : undefined;
    const hasBookmark = Boolean(bookmark);
    this.dom.bookmarkToggle.disabled = !this.docReady;
    this.dom.bookmarkToggle.classList.toggle('is-active', hasBookmark);
    this.dom.bookmarkToggle.setAttribute('aria-pressed', String(hasBookmark));
    const toggleLabel = hasBookmark ? t.toggleRemove : t.toggleAdd;
    this.dom.bookmarkToggle.innerHTML = icon(hasBookmark ? 'bookmarkFilled' : 'bookmark', 19);
    this.dom.bookmarkToggle.setAttribute('aria-label', toggleLabel);
    this.dom.bookmarkToggle.title = toggleLabel;

    this.dom.addBookmarkBtn.disabled = !this.docReady;
    this.dom.addBookmarkBtn.classList.toggle('is-saved', hasBookmark);
    this.dom.addBookmarkBtn.innerHTML = hasBookmark
      ? `${icon('pencil', 16)}<span>${t.editButton}</span>`
      : `${icon('plus', 16)}<span>${t.addButton}</span><kbd>B</kbd>`;
    this.dom.addBookmarkBtn.setAttribute(
      'aria-label',
      hasBookmark ? t.editButtonAria(this.currentPage) : t.addButtonAria,
    );
    this.app.dataset.bookmarkCount = String(this.bookmarks.length);
  }

  private renderBookmarks(): void {
    const t = this.t.bookmarks;
    const list = this.dom.bookmarksList;
    list.replaceChildren();
    const count = this.bookmarks.length;
    this.dom.bookmarkCount.textContent = String(count);
    this.dom.bookmarkCount.hidden = count === 0;
    this.app.dataset.bookmarkCount = String(count);
    if (count === 0) {
      list.append(
        this.makeEmptyState(
          'bookmark',
          t.emptyTitle,
          t.emptyTextHtml,
        ),
      );
      return;
    }
    const ul = el('ul', 'bookmark-items');
    for (const bookmark of this.bookmarks) {
      ul.append(this.renderBookmarkItem(bookmark));
    }
    list.append(ul);
  }

  private renderBookmarkItem(bookmark: Bookmark): HTMLLIElement {
    const t = this.t.bookmarks;
    const isEditing = bookmark.id === this.editingBookmarkId;
    const isCurrent = bookmark.page === this.currentPage;
    const li = el(
      'li',
      `bookmark-item${isCurrent ? ' is-current' : ''}${isEditing ? ' is-editing' : ''}`,
    );
    li.dataset.bookmarkId = bookmark.id;
    if (isEditing) {
      const editor = el('div', 'bookmark-edit');
      const input = el('input', 'bookmark-edit-input');
      input.type = 'text';
      input.value = bookmark.title;
      input.maxLength = MAX_TITLE_LENGTH;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.dataset.bookmarkInput = bookmark.id;
      input.setAttribute('aria-label', t.editInputAria);
      const save = el('button', 'mini-btn primary');
      save.type = 'button';
      save.dataset.action = 'save';
      save.dataset.id = bookmark.id;
      save.title = t.saveTitle;
      save.setAttribute('aria-label', t.saveAria);
      save.innerHTML = icon('check', 14);
      save.append(el('span', '', t.saveText));
      const cancel = el('button', 'mini-btn');
      cancel.type = 'button';
      cancel.dataset.action = 'cancel';
      cancel.dataset.id = bookmark.id;
      cancel.title = t.cancelTitle;
      cancel.setAttribute('aria-label', t.cancelAria);
      cancel.innerHTML = icon('close', 14);
      cancel.append(el('span', '', t.cancelText));
      editor.append(input, save, cancel, el('p', 'edit-hint', t.editHint));
      li.append(editor);
      return li;
    }

    const link = el('button', 'bookmark-link');
    link.type = 'button';
    link.dataset.action = 'open';
    link.dataset.id = bookmark.id;
    link.title = this.t.jumpToPage(bookmark.page);
    if (isCurrent) {
      link.setAttribute('aria-current', 'page');
    }
    const chip = el('span', 'page-chip');
    chip.setAttribute('aria-hidden', 'true');
    chip.append(el('span', 'page-chip-num', String(bookmark.page)), el('span', 'page-chip-unit', t.pageUnit));
    const copy = el('span', 'bookmark-copy');
    copy.append(
      el('span', 'bookmark-title', bookmark.title),
      el('span', 'bookmark-meta', formatLocalizedBookmarkDate(bookmark.createdAt, t.date)),
    );
    link.append(chip, copy);

    const actions = el('div', 'bookmark-actions');
    const edit = makeIconButton('bookmark-action', icon('pencil', 15), t.renameBookmarkAria);
    edit.dataset.action = 'edit';
    edit.dataset.id = bookmark.id;
    const remove = makeIconButton('bookmark-action delete', icon('trash', 15), t.deleteBookmarkAria);
    remove.dataset.action = 'delete';
    remove.dataset.id = bookmark.id;
    actions.append(edit, remove);
    li.append(link, actions);
    return li;
  }

  private syncCurrentBookmarkHighlight(): void {
    const items = this.dom.bookmarksList.querySelectorAll<HTMLElement>('.bookmark-item');
    for (const item of items) {
      const id = item.dataset.bookmarkId;
      const bookmark = this.bookmarks.find((entry) => entry.id === id);
      const current = bookmark?.page === this.currentPage;
      item.classList.toggle('is-current', Boolean(current));
      const link = item.querySelector<HTMLButtonElement>('.bookmark-link');
      if (link) {
        if (current) {
          link.setAttribute('aria-current', 'page');
        } else {
          link.removeAttribute('aria-current');
        }
      }
    }
  }

  private scrollActiveBookmarkIntoView(): void {
    if (!this.sidebarOpen || this.sidebarTab !== 'bookmarks' || this.editingBookmarkId !== null) {
      return;
    }
    const active = this.dom.bookmarksList.querySelector<HTMLElement>('.bookmark-item.is-current');
    active?.scrollIntoView({ block: 'nearest' });
  }

  private makeEmptyState(iconName: Parameters<typeof icon>[0], title: string, html: string): HTMLDivElement {
    const wrapper = el('div', 'empty-state');
    const art = el('div', 'empty-art');
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML = icon(iconName, 28);
    const copy = el('div', 'empty-copy');
    copy.append(el('p', 'empty-title', title));
    const text = el('p', 'empty-text');
    text.innerHTML = html;
    copy.append(text);
    wrapper.append(art, copy);
    return wrapper;
  }

  // ---------------------------------------------------------------------------
  // Outline
  // ---------------------------------------------------------------------------

  private async loadOutline(pdf: PdfDocument, generation: number): Promise<void> {
    try {
      const raw = await pdf.getOutline();
      if (generation !== this.loadGeneration) {
        return;
      }
      const items = raw?.length ? await this.resolveOutline(pdf, raw, 0) : [];
      if (generation !== this.loadGeneration) {
        return;
      }
      this.outline = { status: 'ready', items };
    } catch (error) {
      if (generation !== this.loadGeneration) {
        return;
      }
      console.warn('[Honhsi PDF] 目录读取失败', error);
      this.outline = { status: 'error', items: [] };
    }
    this.renderOutline();
  }

  private async resolveOutline(
    pdf: PdfDocument,
    nodes: PdfOutlineNode[],
    depth: number,
  ): Promise<OutlineEntry[]> {
    if (depth > MAX_OUTLINE_DEPTH) {
      return [];
    }
    const entries: OutlineEntry[] = [];
    for (const node of nodes) {
      let page: number | null = null;
      try {
        let destination = node.dest;
        if (typeof destination === 'string') {
          destination = await pdf.getDestination(destination);
        }
        if (Array.isArray(destination) && destination.length > 0) {
          const ref = destination[0] as unknown;
          if (typeof ref === 'number' && Number.isInteger(ref) && ref >= 0) {
            page = clampPageValue(ref + 1, this.numPages);
          } else if (ref !== null && ref !== undefined) {
            const index = await pdf.getPageIndex(ref as never);
            page = clampPageValue(index + 1, this.numPages);
          }
        }
      } catch {
        page = null;
      }
      const children = node.items?.length
        ? await this.resolveOutline(pdf, node.items, depth + 1)
        : [];
      if (page === null && children.length === 0) {
        continue;
      }
      const title = (node.title || '').replace(/\s+/g, ' ').trim() || this.t.unnamedChapter;
      entries.push({ title, page, children });
    }
    return entries;
  }

  private renderOutline(): void {
    const t = this.t.outline;
    const host = this.dom.outlineList;
    host.replaceChildren();
    this.updateOutlineControls();
    if (this.generatedOutline) {
      const entries = this.generatedOutline.entries;
      const sourceLabel =
        this.generatedOutline.source === 'headings'
          ? t.sourceHeadings
          : this.generatedOutline.source === 'bookmarks'
            ? t.sourceBookmarks
            : t.sourcePages;
      const summary = el(
        'p',
        'outline-summary outline-summary-generated',
        t.summaryIntelligent(countOutlineEntries(entries), sourceLabel),
      );
      summary.title = t.localOnlyTitle;
      const root = el('ul', 'outline-tree outline-tree-generated');
      for (const item of entries) {
        root.append(this.renderOutlineEntry(item, 0));
      }
      host.append(summary, root);
      return;
    }
    if (this.outline.status === 'idle' || this.outline.status === 'loading') {
      host.append(this.makeOutlineSkeleton([82, 66, 74, 52, 70], t.skeletonReading));
      return;
    }
    if (this.outlineGenerating && this.outline.items.length === 0) {
      host.append(this.makeOutlineSkeleton([78, 58, 86, 64], t.skeletonGenerating));
      return;
    }
    if (this.outline.status === 'error') {
      host.append(
        this.makeEmptyState(
          'alert',
          t.errorTitle,
          t.errorTextHtml,
        ),
      );
      return;
    }
    if (this.outline.items.length === 0) {
      host.append(
        this.makeEmptyState(
          'fileText',
          t.emptyTitle,
          t.emptyTextHtml,
        ),
      );
      return;
    }
    const count = countOutlineEntries(this.outline.items);
    const summary = el('p', 'outline-summary', t.summaryBuiltin(count));
    const root = el('ul', 'outline-tree');
    for (const item of this.outline.items) {
      root.append(this.renderOutlineEntry(item, 0));
    }
    host.append(summary, root);
  }

  private makeOutlineSkeleton(widths: readonly number[], label: string): HTMLDivElement {
    const skeleton = el('div', 'outline-skeleton');
    skeleton.setAttribute('aria-label', label);
    for (const width of widths) {
      const row = el('div', 'skeleton-row');
      const bar = el('span', 'skeleton-bar');
      bar.style.width = `${width}%`;
      row.append(bar);
      skeleton.append(row);
    }
    return skeleton;
  }

  private updateOutlineControls(): void {
    const t = this.t.outline;
    const generating = this.outlineGenerating;
    const hasGenerated = this.generatedOutline !== null;
    this.dom.generateOutlineBtn.disabled = !this.docReady || generating;
    this.dom.generateOutlineBtn.setAttribute('aria-busy', String(generating));
    this.dom.generateOutlineLabel.textContent = generating
      ? t.generating
      : hasGenerated
        ? t.regenerate
        : t.generate;
    this.dom.generateOutlineBtn.title = generating
      ? t.generatingTitle
      : hasGenerated
        ? t.regenerateTitle
        : t.generateTitle;
    this.dom.generateOutlineBtn.setAttribute(
      'aria-label',
      hasGenerated && !generating ? t.regenerateAria : t.generateAria,
    );
    this.dom.clearOutlineBtn.hidden = !hasGenerated;
    this.dom.clearOutlineBtn.disabled = generating;
    const builtinAvailable = this.outline.items.length > 0;
    this.dom.clearOutlineBtn.textContent = builtinAvailable ? t.restoreBuiltin : t.clear;
    this.dom.clearOutlineBtn.title = builtinAvailable
      ? t.restoreTitle
      : t.clearTitle;
    this.dom.outlinePanel.setAttribute('aria-busy', String(generating));
  }

  private setOutlineProgress(done: number | null, total = this.numPages): void {
    const t = this.t.outline;
    const progress = this.dom.outlineProgress;
    if (done === null || total <= 0) {
      progress.hidden = true;
      this.dom.outlineProgressLabel.textContent = t.progressInitial;
      return;
    }
    progress.hidden = false;
    const percent = Math.round(clampNumber(done / total, 0, 1) * 100);
    this.dom.outlineProgressLabel.textContent =
      done >= total ? t.progressOrganizing : t.progressAnalyzing(percent);
  }

  private async handleGenerateOutline(): Promise<void> {
    const pdf = this.pdf;
    if (!this.docReady || !pdf || this.outlineGenerating) {
      return;
    }
    const generation = this.loadGeneration;
    const token = ++this.outlineGeneration;
    const total = this.numPages;
    this.outlineGenerating = true;
    this.setOutlineProgress(0, total);
    this.renderOutline();
    try {
      const pages: OutlinePageText[] = [];
      for (let pageNumber = 1; pageNumber <= total; pageNumber += 1) {
        if (generation !== this.loadGeneration || token !== this.outlineGeneration) {
          return;
        }
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        if (generation !== this.loadGeneration || token !== this.outlineGeneration) {
          return;
        }
        pages.push({
          page: pageNumber,
          items: content.items as unknown as OutlinePageText['items'],
        });
        this.setOutlineProgress(pageNumber, total);
        if (pageNumber % 4 === 0) {
          // Let the progress indicator paint while large documents are being scanned.
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        }
      }
      this.setOutlineProgress(total, total);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      if (generation !== this.loadGeneration || token !== this.outlineGeneration) {
        return;
      }
      const generated = detectOutline(pages, { bookmarks: this.bookmarks });
      if (generation !== this.loadGeneration || token !== this.outlineGeneration) {
        return;
      }
      if (!generated) {
        this.showToast(this.t.outline.noTextToast);
        return;
      }
      this.generatedOutline = generated;
      this.post({ type: 'saveGeneratedOutline', outline: generated });
      const count = countOutlineEntries(generated.entries);
      const sourceLabel =
        generated.source === 'headings'
          ? this.t.outline.toastSourceHeadings
          : generated.source === 'bookmarks'
            ? this.t.outline.toastSourceBookmarks
            : this.t.outline.toastSourcePages;
      this.showToast(this.t.outline.generatedToast(count, sourceLabel), { duration: 4500 });
    } catch (error) {
      if (generation === this.loadGeneration && token === this.outlineGeneration) {
        console.warn('[Honhsi PDF] 生成目录失败', error);
        this.showToast(this.t.outline.failedToast);
      }
    } finally {
      if (token === this.outlineGeneration) {
        this.outlineGenerating = false;
        this.setOutlineProgress(null);
        this.renderOutline();
      }
    }
  }

  private handleClearGeneratedOutline(): void {
    if (!this.generatedOutline || this.outlineGenerating) {
      return;
    }
    this.generatedOutline = null;
    this.post({ type: 'saveGeneratedOutline', outline: null });
    this.renderOutline();
    this.showToast(
      this.outline.items.length > 0 ? this.t.outline.clearedBuiltinToast : this.t.outline.clearedToast,
    );
  }

  private renderOutlineEntry(entry: OutlineEntry, depth: number): HTMLLIElement {
    const li = el('li', 'outline-item');
    const cappedDepth = Math.min(depth, 6);
    if (entry.page !== null) {
      const button = el('button', 'outline-link');
      button.type = 'button';
      button.dataset.outlinePage = String(entry.page);
      button.style.setProperty('--depth', String(cappedDepth));
      button.title = this.t.outline.entryTitle(entry.title, entry.page);
      button.append(el('span', 'outline-marker'), el('span', 'outline-title', entry.title));
      button.append(el('span', 'outline-page', String(entry.page)));
      li.append(button);
    } else {
      const label = el('div', 'outline-label');
      label.style.setProperty('--depth', String(cappedDepth));
      label.append(el('span', 'outline-title', entry.title));
      li.append(label);
    }
    if (entry.children.length > 0) {
      const children = el('ul', 'outline-children');
      for (const child of entry.children) {
        children.append(this.renderOutlineEntry(child, depth + 1));
      }
      li.append(children);
    }
    return li;
  }

  // ---------------------------------------------------------------------------
  // Toasts
  // ---------------------------------------------------------------------------

  private showToast(message: string, options: ToastOptions = {}): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    const region = this.dom.toastRegion;
    region.replaceChildren();
    const toast = el('div', 'toast');
    toast.setAttribute('role', 'status');
    toast.append(el('span', 'toast-message', message));
    const actionLabel = options.actionLabel;
    const onAction = options.onAction;
    if (actionLabel && onAction) {
      const action = el('button', 'toast-action', actionLabel);
      action.type = 'button';
      action.addEventListener('click', () => {
        this.hideToast();
        onAction();
      });
      toast.append(action);
    }
    const dismiss = makeIconButton('toast-dismiss', icon('close', 14), this.t.toast.dismiss);
    dismiss.addEventListener('click', () => this.hideToast());
    toast.append(dismiss);
    region.append(toast);
    this.toastTimer = window.setTimeout(() => this.hideToast(), options.duration ?? 5000);
  }

  private hideToast(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.dom.toastRegion.replaceChildren();
  }
}

function detectBrowserLanguage(): LanguageId {
  const raw = (typeof navigator !== 'undefined' ? navigator.language : '').toLowerCase();
  if (raw.startsWith('zh')) {
    return /hant|tw|hk|mo/.test(raw) ? 'zh-TW' : 'zh-CN';
  }
  if (raw.startsWith('ko')) {
    return 'ko';
  }
  if (raw.startsWith('ja')) {
    return 'ja';
  }
  if (raw.startsWith('en')) {
    return 'en';
  }
  return DEFAULT_LANGUAGE;
}

function showFatalShellError(error: unknown): void {
  console.error('[Honhsi PDF] 启动失败', error);
  const t = getMessages(detectBrowserLanguage()).fatal;
  const root = document.getElementById('app');
  if (!root) {
    return;
  }
  root.className = 'boot';
  root.innerHTML = '';
  const card = el('div', 'boot-card');
  card.append(el('div', 'boot-name', t.title));
  card.append(el('div', 'boot-note', t.note));
  root.append(card);
}

try {
  new PdfReaderApp();
} catch (error) {
  showFatalShellError(error);
}
