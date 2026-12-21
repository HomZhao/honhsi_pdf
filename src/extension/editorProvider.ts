import * as vscode from 'vscode';
import {
  DEFAULT_VIEW,
  isDefaultZoomMode,
  isThemeId,
  isZoomMode,
  type DocumentResources,
  type HostToWebviewMessage,
  type ReaderSettings,
  type ReaderView,
  type ThemeId,
} from '../shared/protocol';
import { normalizeExternalLink } from '../shared/links';
import { ReaderStateStore } from './stateStore';
import { buildWebviewHtml } from './webviewHtml';

export interface PdfCustomDocument extends vscode.CustomDocument {
  readonly uri: vscode.Uri;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readSettings(): ReaderSettings {
  const configuration = vscode.workspace.getConfiguration('honhsiPdf');
  const themeValue = configuration.get<unknown>('theme', 'auto');
  const zoomValue = configuration.get<unknown>('defaultZoom', 'fit-width');
  const restoreValue = configuration.get<unknown>('restoreLastPage', true);
  return {
    theme: isThemeId(themeValue) ? themeValue : 'auto',
    defaultZoom: isDefaultZoomMode(zoomValue) ? zoomValue : 'fit-width',
    restoreLastPage: typeof restoreValue === 'boolean' ? restoreValue : true,
  };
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
    let settings = readSettings();
    let ready = false;
    let disposed = false;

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
        view,
        settings,
      });
    };

    const reportFailure = async (action: string, error: unknown): Promise<void> => {
      this.log(`${action} failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
      void vscode.window.showErrorMessage(`Honhsi PDF：${action}失败，请重试。`);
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
            settings = readSettings();
            await reportFailure('保存文档主题', error);
            post({ type: 'themeChanged', theme: settings.theme });
          }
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
              void vscode.window.showWarningMessage('Honhsi PDF：无法在外部应用中打开这个链接。');
            }
          } catch (error) {
            await reportFailure('打开链接', error);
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
        await reportFailure('处理阅读器请求', error);
        if (ready) {
          post({ type: 'themeChanged', theme: readSettings().theme });
          postBookmarks();
        }
      });
    });

    const configurationSubscription = vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration('honhsiPdf')) {
        return;
      }
      const previousTheme: ThemeId = settings.theme;
      settings = readSettings();
      if (ready && settings.theme !== previousTheme) {
        post({ type: 'themeChanged', theme: settings.theme });
      }
    });

    const colorThemeSubscription = vscode.window.onDidChangeActiveColorTheme(() => {
      if (ready) {
        post({ type: 'hostThemeChanged' });
      }
    });

    const disposeSubscription = webviewPanel.onDidDispose(() => {
      disposed = true;
      messageSubscription.dispose();
      configurationSubscription.dispose();
      colorThemeSubscription.dispose();
      disposeSubscription.dispose();
    });

    this.log(`Editor resolved for ${docKey}`);
  }
}
