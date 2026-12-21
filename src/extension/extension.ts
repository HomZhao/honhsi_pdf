import * as vscode from 'vscode';
import { getMessages } from '../shared/i18n';
import { PdfEditorProvider } from './editorProvider';
import { ReaderStateStore } from './stateStore';

function defaultDialogFolder(): vscode.Uri | undefined {
  const activeTextEditor = vscode.window.activeTextEditor;
  if (activeTextEditor) {
    return vscode.Uri.joinPath(activeTextEditor.document.uri, '..');
  }
  const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;
  if (activeTab?.input instanceof vscode.TabInputCustom) {
    return vscode.Uri.joinPath(activeTab.input.uri, '..');
  }
  return vscode.workspace.workspaceFolders?.[0]?.uri;
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Honhsi PDF');
  context.subscriptions.push(output);
  const log = (message: string): void => {
    output.appendLine(`[${new Date().toISOString()}] ${message}`);
  };

  // Bookmarks belong to a PDF, not to a particular folder. globalState keeps them when
  // a document is opened directly (without a workspace) or from another workspace.
  const store = new ReaderStateStore(context.globalState);
  const provider = new PdfEditorProvider(context, store, log);
  provider.syncLanguageSetting();
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(PdfEditorProvider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    }),
  );

  const openFileCommand = vscode.commands.registerCommand('honhsiPdf.openFile', async () => {
    const messages = getMessages(vscode.workspace.getConfiguration('honhsiPdf').get<unknown>('language'));
    const selection = await vscode.window.showOpenDialog({
      title: messages.host.openDialogTitle,
      openLabel: messages.host.openDialogLabel,
      canSelectMany: false,
      defaultUri: defaultDialogFolder(),
      filters: { [messages.host.pdfFilter]: ['pdf'] },
    });
    if (selection?.[0]) {
      try {
        await vscode.commands.executeCommand('vscode.openWith', selection[0], PdfEditorProvider.viewType);
      } catch (error) {
        log(`Open file failed: ${String(error)}`);
        void vscode.window.showErrorMessage(messages.host.openFileFailed);
      }
    }
  });
  context.subscriptions.push(openFileCommand);
  log('Extension activated');
}

export function deactivate(): void {
  // VS Code disposes all subscriptions registered in activate().
}
