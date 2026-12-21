/**
 * Renders the supplied logo.svg onto a transparent 512×512 canvas and writes the 256×256
 * icon.png required by the VS Code extension manifest. No background tile is added.
 * Usage: node scripts/generate-icon.mjs
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = process.env.HONHSI_EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const logoSvg = await readFile(path.join(ROOT, 'logo.svg'), 'utf8');
const logoDataUrl = `data:image/svg+xml;base64,${Buffer.from(logoSvg).toString('base64')}`;

const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 512px; height: 512px; background: transparent; overflow: hidden; }
  body { display: flex; align-items: center; justify-content: center; }
  img { display: block; width: 418px; height: auto; background: transparent; }
</style>
</head>
<body>
  <img src="${logoDataUrl}" alt="">
</body>
</html>`;

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 512, height: 512 },
    deviceScaleFactor: 0.5,
  });
  await page.setContent(html, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const image = document.querySelector('img');
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
  });
  await page.screenshot({ path: path.join(ROOT, 'icon.png'), omitBackground: true });
  console.log('icon written: icon.png (256x256, transparent background, derived from logo.svg)');
} finally {
  await browser.close();
}
