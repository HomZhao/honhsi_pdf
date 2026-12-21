import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Builds the CSP-locked shell document. All scripts, styles, fonts, and the PDF.js worker
 * come from extension-local resources or the opened document itself; nothing loads from the web.
 */
export function buildWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri): string {
  const distUri = vscode.Uri.joinPath(extensionUri, 'dist');
  const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'webview.js'));
  const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'webview.css'));
  const logoUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'logo.svg'));
  const nonce = randomBytes(16).toString('base64');
  const cspSource = webview.cspSource;
  const csp = [
    "default-src 'none'",
    `img-src ${cspSource} data: blob:`,
    `font-src ${cspSource} data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
    `worker-src ${cspSource} blob:`,
    `child-src ${cspSource} blob:`,
    `connect-src ${cspSource} blob: data:`,
  ].join('; ');
  const logoSrc = escapeAttribute(logoUri.toString());

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="color-scheme" content="light dark">
  <meta name="honhsi-logo" content="${logoSrc}">
  <link rel="stylesheet" href="${escapeAttribute(styleUri.toString())}">
  <title>Honhsi PDF</title>
</head>
<body>
  <div id="app" class="boot" aria-busy="true">
    <div class="boot-card" role="status" aria-live="polite">
      <div class="boot-logo" aria-hidden="true">
        <img src="${logoSrc}" alt="" width="76" height="84">
      </div>
      <div class="boot-name">Honhsi PDF</div>
      <div class="boot-note">正在准备你的阅读空间…</div>
      <div class="boot-bar" aria-hidden="true"><span></span></div>
    </div>
  </div>
  <script type="module" nonce="${nonce}" src="${escapeAttribute(scriptUri.toString())}"></script>
</body>
</html>`;
}
