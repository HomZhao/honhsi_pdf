/*
 * Browser harness for the webview bundle. It emulates the extension-host side of the
 * protocol closely enough to exercise rendering, bookmarks, themes, and persistence.
 * This file is a test utility and is not shipped in the VSIX.
 */
(() => {
  const params = new URLSearchParams(location.search);
  const file = params.get('file') || '阅读示例.pdf';
  const storageKey = `honhsi-e2e:${file}`;

  const themePresets = {
    dark: {
      className: 'vscode-dark',
      vars: {
        '--vscode-editor-background': '#1e1e1e',
        '--vscode-editor-foreground': '#d4d4d4',
        '--vscode-sideBar-background': '#181818',
        '--vscode-descriptionForeground': '#9d9d9d',
        '--vscode-panel-border': '#2b2b2b',
        '--vscode-toolbar-hoverBackground': 'rgba(90, 93, 94, 0.31)',
        '--vscode-toolbar-activeBackground': 'rgba(99, 102, 103, 0.31)',
        '--vscode-focusBorder': '#007fd4',
        '--vscode-input-background': '#313131',
        '--vscode-input-foreground': '#cccccc',
        '--vscode-input-border': '#3c3c3c',
        '--vscode-button-background': '#007acc',
        '--vscode-button-foreground': '#ffffff',
        '--vscode-button-hoverBackground': '#0062a3',
        '--vscode-editorWidget-background': '#252526',
        '--vscode-widget-border': '#454545',
        '--vscode-errorForeground': '#f48771',
        '--vscode-icon-foreground': '#c5c5c5',
        '--vscode-notifications-background': '#252526',
        '--vscode-notifications-foreground': '#cccccc',
        '--vscode-keybindingLabel-background': 'rgba(128, 128, 128, 0.17)',
        '--vscode-scrollbarSlider-background': 'rgba(121, 121, 121, 0.4)',
      },
    },
    light: {
      className: 'vscode-light',
      vars: {
        '--vscode-editor-background': '#ffffff',
        '--vscode-editor-foreground': '#333333',
        '--vscode-sideBar-background': '#f3f3f3',
        '--vscode-descriptionForeground': '#717171',
        '--vscode-panel-border': '#d4d4d4',
        '--vscode-toolbar-hoverBackground': 'rgba(0, 0, 0, 0.08)',
        '--vscode-toolbar-activeBackground': 'rgba(0, 0, 0, 0.13)',
        '--vscode-focusBorder': '#0090f1',
        '--vscode-input-background': '#ffffff',
        '--vscode-input-foreground': '#333333',
        '--vscode-input-border': '#cecece',
        '--vscode-button-background': '#007acc',
        '--vscode-button-foreground': '#ffffff',
        '--vscode-button-hoverBackground': '#0062a3',
        '--vscode-editorWidget-background': '#ffffff',
        '--vscode-widget-border': '#d4d4d4',
        '--vscode-errorForeground': '#a1260d',
        '--vscode-icon-foreground': '#424242',
        '--vscode-notifications-background': '#ffffff',
        '--vscode-notifications-foreground': '#333333',
        '--vscode-keybindingLabel-background': 'rgba(128, 128, 128, 0.12)',
        '--vscode-scrollbarSlider-background': 'rgba(100, 100, 100, 0.3)',
      },
    },
    hc: {
      className: 'vscode-high-contrast',
      vars: {
        '--vscode-editor-background': '#000000',
        '--vscode-editor-foreground': '#ffffff',
        '--vscode-sideBar-background': '#000000',
        '--vscode-descriptionForeground': '#ffffff',
        '--vscode-panel-border': '#6fc3df',
        '--vscode-toolbar-hoverBackground': 'rgba(255, 255, 255, 0.15)',
        '--vscode-toolbar-activeBackground': 'rgba(255, 255, 255, 0.25)',
        '--vscode-focusBorder': '#f38518',
        '--vscode-input-background': '#000000',
        '--vscode-input-foreground': '#ffffff',
        '--vscode-input-border': '#6fc3df',
        '--vscode-button-background': '#0e639c',
        '--vscode-button-foreground': '#ffffff',
        '--vscode-button-hoverBackground': '#1177bb',
        '--vscode-editorWidget-background': '#000000',
        '--vscode-widget-border': '#6fc3df',
        '--vscode-errorForeground': '#f48771',
        '--vscode-icon-foreground': '#ffffff',
        '--vscode-notifications-background': '#000000',
        '--vscode-notifications-foreground': '#ffffff',
      },
    },
  };

  function applyHostTheme(kind, background, foreground, notify) {
    const preset = themePresets[kind] || themePresets.dark;
    document.body.className = preset.className;
    for (const [name, value] of Object.entries(preset.vars)) {
      document.body.style.setProperty(name, value);
    }
    if (background) {
      document.body.style.setProperty('--vscode-editor-background', background);
    }
    if (foreground) {
      document.body.style.setProperty('--vscode-editor-foreground', foreground);
    }
    host.kind = themePresets[kind] ? kind : 'dark';
    if (notify) {
      setTimeout(() => window.postMessage({ type: 'hostThemeChanged' }, '*'), 8);
    }
  }

  let saved = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(storageKey) || '{}') || {};
  } catch {
    saved = {};
  }
  const SUPPORTED_LANGUAGES = ['zh-CN', 'zh-TW', 'en', 'ko', 'ja'];
  const LANGUAGE_SETTINGS = ['auto', ...SUPPORTED_LANGUAGES];
  function matchSystemLanguage(raw) {
    const tag = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    if (!tag) return null;
    if (tag === 'zh' || tag.startsWith('zh-')) {
      return /(?:^|-)hant(?:-|$)|^zh-(?:tw|hk|mo)(?:-|$)/.test(tag) ? 'zh-TW' : 'zh-CN';
    }
    if (/^ko(?:-|$)/.test(tag)) return 'ko';
    if (/^ja(?:-|$)/.test(tag)) return 'ja';
    if (/^en(?:-|$)/.test(tag)) return 'en';
    return null;
  }
  const systemLanguage =
    matchSystemLanguage(params.get('systemLanguage') || 'zh-CN') || 'en';
  const requestedMode = [
    saved.languageMode,
    SUPPORTED_LANGUAGES.includes(saved.language) ? saved.language : null,
    params.get('languageMode'),
    params.get('language'),
  ].find((value) => LANGUAGE_SETTINGS.includes(value));
  const languageMode = requestedMode || 'auto';
  const host = {
    file,
    kind: params.get('kind') || 'dark',
    messages: [],
    opened: 0,
    links: [],
    edits: Array.isArray(saved.edits) ? JSON.parse(JSON.stringify(saved.edits)) : [],
    savedEdits: Array.isArray(saved.edits) ? JSON.parse(JSON.stringify(saved.edits)) : [],
    saveRequests: 0,
    respondDelay: 10,
    settings: {
      theme: saved.theme || params.get('theme') || 'auto',
      defaultZoom: params.get('defaultZoom') === 'fit-page' ? 'fit-page' : 'fit-width',
      restoreLastPage: params.get('restore') !== '0',
      language: languageMode === 'auto' ? systemLanguage : languageMode,
      languageMode,
      systemLanguage,
    },
    view: saved.view || {
      page: Number(params.get('page') || 1),
      zoomMode: params.get('zoomMode') || params.get('defaultZoom') || 'fit-width',
      zoomPercent: Number(params.get('zoomPercent') || 100),
    },
    bookmarks: Array.isArray(saved.bookmarks) ? saved.bookmarks : [],
    generatedOutline: saved.generatedOutline || null,
    windowFullscreen: false,
    fullscreenEvents: [],
    uiState: undefined,
    setHostTheme: applyHostTheme,
    emit(message) {
      window.postMessage(message, '*');
    },
    persist() {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          bookmarks: host.bookmarks,
          view: host.view,
          theme: host.settings.theme,
          language: host.settings.language,
          languageMode: host.settings.languageMode,
          generatedOutline: host.generatedOutline,
          edits: host.savedEdits,
        }),
      );
    },
  };
  window.__host = host;
  applyHostTheme(host.kind, params.get('bg'), params.get('fg'), false);

  const displayNames = {
    '阅读示例.pdf': '阅读示例.pdf',
    'protected.pdf': '加密的阅读示例.pdf',
    'broken.pdf': '损坏的文件.pdf',
    'plain.pdf': '单页文档.pdf',
  };
  const resources = {
    name: params.get('name') || displayNames[file] || file,
    uri: `file:///workspace/${encodeURIComponent(file)}`,
    pdfUri: `/files/${encodeURIComponent(file)}`,
    workerUri: '/dist/pdf.worker.min.mjs',
    cMapUrl: '/dist/cmaps/',
    standardFontDataUrl: '/dist/standard_fonts/',
    wasmUrl: '/dist/wasm/',
    iccUrl: '/dist/iccs/',
    editFontScUri: '/dist/fonts/NotoSansSC-Regular.woff2',
    editFontKrUri: '/dist/fonts/NotoSansKR-Regular.woff2',
  };

  let bookmarkSequence = host.bookmarks.length;

  function reply(message, delay = host.respondDelay) {
    setTimeout(() => window.postMessage(message, '*'), delay);
  }

  function normalizeTitle(raw, page) {
    const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
    return Array.from(text || `第 ${page} 页`).slice(0, 80).join('');
  }

  function sortBookmarks() {
    host.bookmarks.sort((a, b) => a.page - b.page || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  function sendBookmarks(delay = host.respondDelay) {
    reply({ type: 'bookmarksChanged', bookmarks: host.bookmarks.map((bookmark) => ({ ...bookmark })) }, delay);
  }

  function handleMessage(message) {
    if (!message || typeof message.type !== 'string') {
      return;
    }
    host.messages.push(message.type);
    switch (message.type) {
      case 'ready':
        reply(
          {
            type: 'init',
            resources,
            bookmarks: host.bookmarks.map((bookmark) => ({ ...bookmark })),
            generatedOutline: host.generatedOutline ? JSON.parse(JSON.stringify(host.generatedOutline)) : null,
            edits: JSON.parse(JSON.stringify(host.edits)),
            systemFonts: ['Microsoft YaHei', 'SimSun', 'Arial', 'Times New Roman', 'Courier New'],
            view: { ...host.view },
            settings: { ...host.settings },
          },
          15,
        );
        break;
      case 'setTheme':
        host.settings.theme = message.theme;
        host.persist();
        reply({ type: 'themeChanged', theme: message.theme }, 8);
        break;
      case 'setLanguage':
        host.settings.languageMode = LANGUAGE_SETTINGS.includes(message.language)
          ? message.language
          : 'auto';
        host.settings.language =
          host.settings.languageMode === 'auto'
            ? host.settings.systemLanguage
            : host.settings.languageMode;
        host.persist();
        reply(
          {
            type: 'languageChanged',
            language: host.settings.language,
            languageMode: host.settings.languageMode,
          },
          8,
        );
        break;
      case 'addBookmark': {
        const existing = host.bookmarks.find((bookmark) => bookmark.page === message.page);
        if (!existing) {
          bookmarkSequence += 1;
          host.bookmarks.push({
            id: `bm-${bookmarkSequence}`,
            page: message.page,
            title: normalizeTitle(message.title, message.page),
            createdAt: Date.now(),
          });
          sortBookmarks();
          host.persist();
        }
        sendBookmarks();
        break;
      }
      case 'renameBookmark': {
        const bookmark = host.bookmarks.find((item) => item.id === message.id);
        if (bookmark) {
          bookmark.title = normalizeTitle(message.title, bookmark.page);
          host.persist();
        }
        sendBookmarks();
        break;
      }
      case 'removeBookmark':
        host.bookmarks = host.bookmarks.filter((bookmark) => bookmark.id !== message.id);
        host.persist();
        sendBookmarks();
        break;
      case 'restoreBookmark':
        if (
          message.bookmark &&
          !host.bookmarks.some((item) => item.id === message.bookmark.id || item.page === message.bookmark.page)
        ) {
          host.bookmarks.push({ ...message.bookmark });
          sortBookmarks();
          host.persist();
        }
        sendBookmarks();
        break;
      case 'saveView':
        host.view = { ...message.view };
        host.persist();
        break;
      case 'saveGeneratedOutline':
        host.generatedOutline = message.outline ? JSON.parse(JSON.stringify(message.outline)) : null;
        host.persist();
        break;
      case 'setWindowFullscreen':
        host.windowFullscreen = message.active === true;
        host.fullscreenEvents.push(host.windowFullscreen);
        break;
      case 'openFile':
        host.opened += 1;
        break;
      case 'openLink':
        host.links.push(message.url);
        break;
      case 'updateEdits':
        host.edits = Array.isArray(message.edits) ? JSON.parse(JSON.stringify(message.edits)) : [];
        break;
      case 'requestSave':
        host.saveRequests += 1;
        host.savedEdits = JSON.parse(JSON.stringify(host.edits));
        host.persist();
        reply({ type: 'editsSaved' }, 12);
        break;
      default:
        break;
    }
  }

  window.acquireVsCodeApi = () => ({
    postMessage(message) {
      handleMessage(message);
    },
    getState() {
      return host.uiState;
    },
    setState(state) {
      host.uiState = state;
    },
  });
})();
