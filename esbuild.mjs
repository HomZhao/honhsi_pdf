import { copyFile, cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const pdfjsRoot = path.join(root, 'node_modules', 'pdfjs-dist');
const watch = process.argv.includes('--watch');

const extensionOptions = {
  entryPoints: [path.join(root, 'src/extension/extension.ts')],
  outfile: path.join(dist, 'extension.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  external: ['vscode'],
  sourcemap: false,
  minify: false,
  logLevel: 'info',
};

const webviewOptions = {
  entryPoints: [path.join(root, 'src/webview/main.ts')],
  outfile: path.join(dist, 'webview.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: ['chrome114'],
  sourcemap: false,
  minify: true,
  legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
};

const cssOptions = {
  entryPoints: [path.join(root, 'src/webview/styles.css')],
  outfile: path.join(dist, 'webview.css'),
  bundle: true,
  target: ['chrome114'],
  minify: true,
  logLevel: 'info',
};

async function copyPdfJsAssets() {
  await mkdir(dist, { recursive: true });
  await Promise.all([
    copyFile(path.join(pdfjsRoot, 'legacy/build/pdf.worker.min.mjs'), path.join(dist, 'pdf.worker.min.mjs')),
    copyFile(path.join(root, 'logo.svg'), path.join(dist, 'logo.svg')),
    cp(path.join(pdfjsRoot, 'cmaps'), path.join(dist, 'cmaps'), { recursive: true }),
    cp(path.join(pdfjsRoot, 'standard_fonts'), path.join(dist, 'standard_fonts'), { recursive: true }),
    cp(path.join(pdfjsRoot, 'wasm'), path.join(dist, 'wasm'), { recursive: true }),
    cp(path.join(pdfjsRoot, 'iccs'), path.join(dist, 'iccs'), { recursive: true }),
    cp(path.join(root, 'src/assets/fonts'), path.join(dist, 'fonts'), { recursive: true }),
  ]);
}

await rm(dist, { recursive: true, force: true });
await copyPdfJsAssets();

if (watch) {
  const contexts = await Promise.all([
    context(extensionOptions),
    context(webviewOptions),
    context(cssOptions),
  ]);
  await Promise.all(contexts.map((ctx) => ctx.watch()));
  console.log('Watching extension, webview, and styles…');
} else {
  await Promise.all([build(extensionOptions), build(webviewOptions), build(cssOptions)]);
  console.log('Built extension, webview bundle, CSS, and PDF.js runtime assets.');
}
