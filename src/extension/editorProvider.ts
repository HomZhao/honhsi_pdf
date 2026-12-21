import * as vscode from 'vscode';
import {
  DEFAULT_VIEW,
  isDefaultZoomMode,
  isLanguageSettingId,
  isThemeId,
  isZoomMode,
  type DocumentResources,
  type HostToWebviewMessage,
  type LanguageId,
  type LanguageSettingId,
  type ReaderSettings,
  type ReaderView,
  type ThemeId,
} from '../shared/protocol';
import {
  getMessages,
  parseStoredLanguagePreference,
  resolveLanguagePreference,
  resolveSystemLanguage,
  type StoredLanguagePreference,
} from '../shared/i18n';
import { normalizeExternalLink } from '../shared/links';
import { sanitizeGeneratedOutline } from '../shared/outline';
import { ReaderStateStore } from './stateStore';
import { buildWebviewHtml } from './webviewHtml';

export interface PdfCustomDocument extends vscode.CustomDocument {
  readonly uri: vscode.Uri;
}

const LANGUAGE_STATE_KEY = 'honhsiPdf.languagePreference';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseView(value: unknown): ReaderView | null {
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.page !== 'number' || !isZoomMode(value.zoomMode) || typeof value.zoomPercent !== 'number') {
    return null;
  }
  return {
    page: value.page,
    zoomMode: value.zoomMode,
    zoomPercent: value.zoomPercent,
  };
}

/**
 * VS Code custom editor provider. The extension host owns persistence and configuration;
 * the webview only renders and sends intent messages.
 */
export class PdfEditorProvider implements vscode.CustomReadonlyEditorProvider<PdfCustomDocument> {
  static readonly viewType = 'honhsiPdf.reader';

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: ReaderStateStore,
    private readonly log: (message: string) => void,
  ) {}

  /** Language explicitly present in settings.json (workspace/folder overrides first). */
  private explicitConfiguredLanguage(): LanguageSettingId | null {
    try {
      const inspected = vscode.workspace.getConfiguration('honhsiPdf').inspect<unknown>('language');
      if (!inspected) {
        return null;
      }
      for (const value of [
        inspected.workspaceFolderValue,
        inspected.workspaceValue,
        inspected.globalValue,
      ]) {
        if (isLanguageSettingId(value)) {
          return value;
        }
      }
    } catch (error) {
      this.log(`Could not inspect honhsiPdf.language: ${String(error)}`);
    }
    return null;
  }

  private readStoredLanguage(): StoredLanguagePreference | null {
    return parseStoredLanguagePreference(this.context.globalState.get<unknown>(LANGUAGE_STATE_KEY));
  }

  private async rememberLanguage(preference: StoredLanguagePreference): Promise<void> {
    const previous = this.readStoredLanguage();
    if (
      previous &&
      previous.setting === preference.setting &&
      previous.configured === preference.configured
    ) {
      return;
    }
    await this.context.globalState.update(LANGUAGE_STATE_KEY, preference);
  }

  /** Best supported match for the current system / VS Code display language. */
  private systemLanguage(): LanguageId {
    const candidates: unknown[] = [];
    try {
      candidates.push(vscode.env.language);
    } catch {
      // vscode.env.language is always present in real VS Code builds.
    }
    try {
      candidates.push(Intl.DateTimeFormat().resolvedOptions().locale);
    } catch {
      // Intl is optional in stripped-down runtimes.
    }
    return resolveSystemLanguage(candidates, 'en');
  }

  /**
   * Reads settings. The language chosen in the reader is also mirrored into
   * globalState: right after upgrading the extension VS Code can still have the old
   * configuration schema cached for the current window, which makes writing
   * `honhsiPdf.language` fail. The local preference keeps the switch working and
   * survives reloads even in that window. An explicit setting edited elsewhere takes
   * precedence as soon as its value differs from the last value we synced.
   */
  private readSettings(): ReaderSettings {
    const configuration = vscode.workspace.getConfiguration('honhsiPdf');
    const themeValue = configuration.get<unknown>('theme', 'auto');
    const zoomValue = configuration.get<unknown>('defaultZoom', 'fit-width');
    const restoreValue = configuration.get<unknown>('restoreLastPage', true);
    const explicit = this.explicitConfiguredLanguage();
    const stored = this.readStoredLanguage();
    const systemLanguage = this.systemLanguage();
    const resolved = resolveLanguagePreference({
      explicit,
      stored,
      systemLanguage,
    });
    if (resolved.remembered) {
      void this.rememberLanguage(resolved.remembered);
    }
    return {
      theme: isThemeId(themeValue) ? themeValue : 'auto',
      defaultZoom: isDefaultZoomMode(zoomValue) ? zoomValue : 'fit-width',
      restoreLastPage: typeof restoreValue === 'boolean' ? restoreValue : true,
      language: resolved.language,
      languageMode: resolved.setting,
      systemLanguage,
    };
  }

  /**
   * Best effort: mirror a locally remembered language back into user settings once
   * VS Code has a schema that knows the setting (for example after a window reload).
   */
  syncLanguageSetting(): void {
    const stored = this.readStoredLanguage();
    if (!stored) {
      return;
    }
    const explicit = this.explicitConfiguredLanguage();
    if (explicit === stored.setting || explicit !== stored.configured) {
      return;
    }
    void vscode.workspace
      .getConfiguration('honhsiPdf')
      .update('language', stored.setting, vscode.ConfigurationTarget.Global)
      .then(
        () => this.rememberLanguage({ setting: stored.setting, configured: stored.setting }),
        (error: unknown) =>
          this.log(`Could not mirror the interface language into settings: ${String(error)}`),
      );
  }

  /** Effective interface language, used by extension-side notifications and dialogs. */
  getCurrentLanguage(): LanguageId {
    return this.readSettings().language;
  }

  openCustomDocument(
    uri: vscode.Uri,
    _openContext: vscode.CustomDocumentOpenContext,
    _token: vscode.CancellationToken,
  ): PdfCustomDocument {
    return {
      uri,
      dispose() {
        // No native resources are held by the document itself.
      },
    };
  }

  resolveCustomEditor(
    document: PdfCustomDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): void {
    const webview = webviewPanel.webview;
    const distUri = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
    const documentFolder = vscode.Uri.joinPath(document.uri, '..');
    webview.options = {
      enableScripts: true,
      localResourceRoots: [distUri, documentFolder],
    };
    webview.html = buildWebviewHtml(webview, this.context.extensionUri);

    const docKey = document.uri.toString();
    let settings = this.readSettings();
    let ready = false;
    let disposed = false;
    let hostFullscreen = false;
    let fullscreenRequest: Promise<void> = Promise.resolve();
    interface TemporarySetting {
      section: string;
      key: string;
      previous: unknown;
      target: vscode.ConfigurationTarget;
    }
    let temporarySettings: TemporarySetting[] = [];

    const post = (message: HostToWebviewMessage): void => {
      if (!disposed) {
        void webview.postMessage(message).then(
          (delivered) => {
            if (!delivered) {
              this.log(`Webview did not receive message: ${message.type}`);
            }
          },
          (error: unknown) => this.log(`Failed to post ${message.type}: ${String(error)}`),
        );
      }
    };

    const assetUri = (name: string): string =>
      webview.asWebviewUri(vscode.Uri.joinPath(distUri, name)).toString();
    const resources: DocumentResources = {
      name: vscode.workspace.asRelativePath(document.uri, false).split(/[\\/]/).pop() || 'document.pdf',
      uri: document.uri.toString(),
      pdfUri: webview.asWebviewUri(document.uri).toString(),
      workerUri: assetUri('pdf.worker.min.mjs'),
      cMapUrl: `${assetUri('cmaps')}/`,
      standardFontDataUrl: `${assetUri('standard_fonts')}/`,
      wasmUrl: `${assetUri('wasm')}/`,
      iccUrl: `${assetUri('iccs')}/`,
    };

    const postBookmarks = (): void => {
      post({ type: 'bookmarksChanged', bookmarks: this.store.getBookmarks(docKey) });
    };

    const sendInit = (): void => {
      const saved = this.store.getView(docKey);
      const view: ReaderView = saved
        ? { ...saved, page: settings.restoreLastPage ? saved.page : 1 }
        : { ...DEFAULT_VIEW, zoomMode: settings.defaultZoom, page: 1 };
      post({
        type: 'init',
        resources,
        bookmarks: this.store.getBookmarks(docKey),
        generatedOutline: this.store.getGeneratedOutline(docKey),
        view,
        settings,
      });
    };

    type HostActionKey = 'saveTheme' | 'saveLanguage' | 'openLink' | 'handleRequest';
    const reportFailure = async (action: HostActionKey, error: unknown): Promise<void> => {
      this.log(`${action} failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
      const host = getMessages(settings.language).host;
      void vscode.window.showErrorMessage(host.actionFailed(host[action]));
    };

    /**
     * Temporarily overrides a user setting while the reader is fullscreen and restores
     * the exact previous value (or removes our override) afterwards. Used to hide the
     * tab bar and breadcrumbs inside Zen Mode so the PDF can cover the whole display.
     */
    const setTemporarySetting = async (
      section: string,
      key: string,
      value: unknown,
    ): Promise<void> => {
      try {
        const configuration = vscode.workspace.getConfiguration(section, document.uri);
        if (configuration.get<unknown>(key) === value) {
          return;
        }
        const inspected = configuration.inspect<unknown>(key);
        if (!inspected) {
          return;
        }
        let target = vscode.ConfigurationTarget.Global;
        let previous: unknown;
        if (inspected.workspaceFolderValue !== undefined) {
          target = vscode.ConfigurationTarget.WorkspaceFolder;
          previous = inspected.workspaceFolderValue;
        } else if (inspected.workspaceValue !== undefined) {
          target = vscode.ConfigurationTarget.Workspace;
          previous = inspected.workspaceValue;
        } else if (inspected.globalValue !== undefined) {
          target = vscode.ConfigurationTarget.Global;
          previous = inspected.globalValue;
        }
        await configuration.update(key, value, target);
        temporarySettings.push({ section, key, previous, target });
      } catch (error) {
        this.log(`Could not adjust ${section}.${key} for fullscreen: ${String(error)}`);
      }
    };

    const restoreTemporarySettings = async (): Promise<void> => {
      const entries = temporarySettings;
      temporarySettings = [];
      for (const entry of [...entries].reverse()) {
        try {
          await vscode.workspace
            .getConfiguration(entry.section, document.uri)
            .update(entry.key, entry.previous, entry.target);
        } catch (error) {
          this.log(`Could not restore ${entry.section}.${entry.key}: ${String(error)}`);
        }
      }
    };

    /**
     * VS Code blocks requestFullscreen() inside sandboxed webviews. Zen Mode hides all of
     * the workbench chrome and switches the window to full screen by default, which is
     * what makes the reader cover the whole display. Requests are queued so rapid toggles
     * cannot interleave two workbench commands.
     */
    const applyHostFullscreen = (active: boolean): Promise<void> => {
      fullscreenRequest = fullscreenRequest
        .catch(() => undefined)
        .then(async () => {
          if (disposed || active === hostFullscreen) {
            return;
          }
          try {
            await vscode.commands.executeCommand('workbench.action.toggleZenMode');
            if (active) {
              // Zen Mode centers the editor by default; turn that off so the reader
              // stretches edge to edge. Exiting Zen restores the previous layout state.
              const centerLayout = vscode.workspace
                .getConfiguration('zenMode')
                .get<boolean>('centerLayout', true);
              if (centerLayout) {
                await vscode.commands
                  .executeCommand('workbench.action.toggleCenteredLayout')
                  .then(undefined, (error: unknown) =>
                    this.log(`Could not leave centered layout for fullscreen: ${String(error)}`),
                  );
              }
              await setTemporarySetting('zenMode', 'showTabs', 'none');
              await setTemporarySetting('breadcrumbs', 'enabled', false);
            } else {
              await restoreTemporarySettings();
            }
            hostFullscreen = active;
          } catch (error) {
            this.log(`Zen Mode command failed: ${String(error)}`);
            try {
              await vscode.commands.executeCommand('workbench.action.toggleFullScreen');
              hostFullscreen = active;
            } catch (fallbackError) {
              this.log(`Full screen command failed: ${String(fallbackError)}`);
            }
          }
        });
      return fullscreenRequest;
    };

    const handleMessage = async (raw: unknown): Promise<void> => {
      if (!isRecord(raw) || typeof raw.type !== 'string') {
        return;
      }
      switch (raw.type) {
        case 'ready': {
          ready = true;
          sendInit();
          break;
        }
        case 'setTheme': {
          if (!isThemeId(raw.theme)) {
            return;
          }
          const requested = raw.theme;
          settings = { ...settings, theme: requested };
          try {
            await vscode.workspace
              .getConfiguration('honhsiPdf')
              .update('theme', requested, vscode.ConfigurationTarget.Global);
          } catch (error) {
            settings = this.readSettings();
            await reportFailure('saveTheme', error);
            post({ type: 'themeChanged', theme: settings.theme });
          }
          break;
        }
        case 'setLanguage': {
          if (!isLanguageSettingId(raw.language)) {
            return;
          }
          const requested = raw.language;
          const systemLanguage = this.systemLanguage();
          const effective = requested === 'auto' ? systemLanguage : requested;
          settings = { ...settings, language: effective, languageMode: requested, systemLanguage };
          // Remember the choice locally first. This always succeeds, even when VS Code
          // still caches the previous manifest and cannot write `honhsiPdf.language`.
          await this.rememberLanguage({ setting: requested, configured: this.explicitConfiguredLanguage() });
          try {
            await vscode.workspace
              .getConfiguration('honhsiPdf')
              .update('language', requested, vscode.ConfigurationTarget.Global);
            await this.rememberLanguage({ setting: requested, configured: requested });
          } catch (error) {
            this.log(
              `Could not save honhsiPdf.language to user settings; keeping the local language preference: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
            await this.rememberLanguage({
              setting: requested,
              configured: this.explicitConfiguredLanguage(),
            });
          }
          post({ type: 'languageChanged', language: effective, languageMode: requested });
          break;
        }
        case 'setWindowFullscreen': {
          if (!ready || typeof raw.active !== 'boolean') {
            return;
          }
          await applyHostFullscreen(raw.active);
          break;
        }
        case 'addBookmark': {
          if (!ready || typeof raw.page !== 'number') {
            return;
          }
          const result = await this.store.addBookmark(docKey, raw.page, raw.title);
          if (result.created) {
            this.log(`Bookmark added on page ${result.bookmark.page}`);
          }
          postBookmarks();
          break;
        }
        case 'renameBookmark': {
          if (!ready || typeof raw.id !== 'string') {
            return;
          }
          await this.store.renameBookmark(docKey, raw.id, raw.title);
          postBookmarks();
          break;
        }
        case 'removeBookmark': {
          if (!ready || typeof raw.id !== 'string') {
            return;
          }
          await this.store.removeBookmark(docKey, raw.id);
          postBookmarks();
          break;
        }
        case 'restoreBookmark': {
          if (!ready) {
            return;
          }
          await this.store.restoreBookmark(docKey, raw.bookmark);
          postBookmarks();
          break;
        }
        case 'saveView': {
          if (!ready) {
            return;
          }
          const view = parseView(raw.view);
          if (view) {
            await this.store.saveView(docKey, view);
          }
          break;
        }
        case 'saveGeneratedOutline': {
          if (!ready) {
            return;
          }
          if (raw.outline !== null && raw.outline !== undefined) {
            const outline = sanitizeGeneratedOutline(raw.outline);
            if (!outline) {
              this.log('Ignored a malformed generated outline');
              return;
            }
            await this.store.saveGeneratedOutline(docKey, outline);
          } else {
            await this.store.saveGeneratedOutline(docKey, null);
          }
          break;
        }
        case 'openLink': {
          if (!ready) {
            return;
          }
          const url = normalizeExternalLink(raw.url);
          if (!url) {
            this.log('Ignored a link with an unsupported or malformed target');
            return;
          }
          try {
            const opened = await vscode.env.openExternal(vscode.Uri.parse(url, true));
            if (!opened) {
              void vscode.window.showWarningMessage(getMessages(settings.language).host.openLinkWarning);
            }
          } catch (error) {
            await reportFailure('openLink', error);
          }
          break;
        }
        case 'openFile': {
          await vscode.commands.executeCommand('honhsiPdf.openFile');
          break;
        }
        default:
          break;
      }
    };

    const messageSubscription = webview.onDidReceiveMessage((raw: unknown) => {
      void handleMessage(raw).catch(async (error: unknown) => {
        await reportFailure('handleRequest', error);
        if (ready) {
          post({ type: 'themeChanged', theme: this.readSettings().theme });
          postBookmarks();
        }
      });
    });

    const configurationSubscription = vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('honhsiPdf')) {
        return;
      }
      const previousTheme: ThemeId = settings.theme;
      const previousLanguage: LanguageId = settings.language;
      const previousMode: LanguageSettingId = settings.languageMode;
      settings = this.readSettings();
      if (ready && settings.theme !== previousTheme) {
        post({ type: 'themeChanged', theme: settings.theme });
      }
      if (ready && (settings.language !== previousLanguage || settings.languageMode !== previousMode)) {
        post({ type: 'languageChanged', language: settings.language, languageMode: settings.languageMode });
      }
    });

    const colorThemeSubscription = vscode.window.onDidChangeActiveColorTheme(() => {
      if (ready) {
        post({ type: 'hostThemeChanged' });
      }
    });

    const disposeSubscription = webviewPanel.onDidDispose(() => {
      disposed = true;
      if (hostFullscreen) {
        hostFullscreen = false;
        void Promise.resolve(vscode.commands.executeCommand('workbench.action.toggleZenMode'))
          .then(
            () => restoreTemporarySettings(),
            (error: unknown) =>
              this.log(`Could not leave Zen Mode while closing the reader: ${String(error)}`),
          );
      }
      messageSubscription.dispose();
      configurationSubscription.dispose();
      colorThemeSubscription.dispose();
      disposeSubscription.dispose();
    });

    this.log(`Editor resolved for ${docKey}`);
  }
}
