/**
 * Captures clean product screenshots from the real webview bundle for the README.
 * Usage: node tests/capture-screenshots.mjs
 */
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const EDGE = process.env.HONHSI_EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
mkdirSync(OUT, { recursive: true });

const MIME = {
  '.bcmap': 'application/octet-stream',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.icc': 'application/octet-stream',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.pdf': 'application/pdf',
  '.pfb': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

function sendFile(request, response, absolutePath, contentType) {
  let stats;
  try {
    stats = statSync(absolutePath);
  } catch {
    response.writeHead(404);
    response.end('Not found');
    return;
  }
  response.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stats.size,
    'Cache-Control': 'no-store',
  });
  createReadStream(absolutePath).pipe(response);
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://127.0.0.1');
  if (url.pathname === '/favicon.ico') {
    response.writeHead(204);
    response.end();
  } else if (url.pathname === '/') {
    sendFile(request, response, path.join(ROOT, 'tests', 'harness', 'index.html'), MIME['.html']);
  } else if (url.pathname === '/tests/harness/host-mock.js') {
    sendFile(request, response, path.join(ROOT, 'tests', 'harness', 'host-mock.js'), MIME['.js']);
  } else if (url.pathname.startsWith('/dist/')) {
    const relative = decodeURIComponent(url.pathname.slice('/dist/'.length));
    const target = path.resolve(DIST, relative);
    if (target.startsWith(DIST + path.sep)) {
      sendFile(request, response, target, MIME[path.extname(target).toLowerCase()] || 'application/octet-stream');
    } else {
      response.writeHead(403);
      response.end('Forbidden');
    }
  } else if (url.pathname === '/files/%E9%98%85%E8%AF%BB%E7%A4%BA%E4%BE%8B.pdf' || url.pathname === '/files/阅读示例.pdf') {
    sendFile(request, response, path.join(ROOT, 'samples', '阅读示例.pdf'), MIME['.pdf']);
  } else {
    response.writeHead(404);
    response.end('Not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-color-profile=srgb'],
});

async function openContext(viewport, kind) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(`${BASE}/?file=${encodeURIComponent('阅读示例.pdf')}&kind=${kind}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#app[data-ready="true"]', { timeout: 25_000 });
  await page.waitForFunction(() => document.querySelector('.pdf-page[data-rendered="true"] canvas'), null, { timeout: 25_000 });
  return { context, page };
}

async function waitForPageRendered(page, number) {
  await page.waitForFunction(
    (n) => document.querySelector(`.pdf-page[data-page="${n}"]`)?.dataset.rendered === 'true',
    number,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(260);
}

async function goToPage(page, number) {
  await page.fill('#page-input', String(number));
  await page.press('#page-input', 'Enter');
  await page.waitForFunction(
    (n) => document.querySelector('#app')?.dataset.currentPage === String(n),
    number,
    { timeout: 8000 },
  );
  await page.locator('#page-input').press('Escape');
  await waitForPageRendered(page, number);
}

async function addBookmarkThroughToast(page, title) {
  await page.keyboard.press('b');
  await page.waitForSelector('.toast-action', { timeout: 8000 });
  await page.locator('.toast-action').click();
  await page.waitForSelector('.bookmark-edit-input');
  await page.fill('.bookmark-edit-input', title);
  await page.press('.bookmark-edit-input', 'Enter');
  await page.waitForFunction(
    (value) => [...document.querySelectorAll('.bookmark-title')].some((node) => node.textContent === value),
    title,
    { timeout: 8000 },
  );
}

async function addBookmarkThroughSidebar(page, title) {
  await page.locator('#add-bookmark-btn').click();
  await page.waitForSelector('.bookmark-edit-input');
  await page.fill('.bookmark-edit-input', title);
  await page.press('.bookmark-edit-input', 'Enter');
  await page.waitForFunction(
    (value) => [...document.querySelectorAll('.bookmark-title')].some((node) => node.textContent === value),
    title,
    { timeout: 8000 },
  );
}

// 1. Main hero: warm paper, two bookmarks, light VS Code chrome.
{
  const { context, page } = await openContext({ width: 1320, height: 900 }, 'light');
  await goToPage(page, 2);
  await addBookmarkThroughToast(page, '阅读，是一处随身携带的安静');
  await goToPage(page, 4);
  await addBookmarkThroughSidebar(page, '开始阅读前的三件小事');
  await page.locator('.bookmark-link').first().click();
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.currentPage === '2');
  await page.click('#theme-btn');
  await page.waitForSelector('#theme-menu:not([hidden])');
  await page.click('.theme-option[data-theme-id="sepia"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.theme === 'sepia');
  await page.waitForFunction(
    () => document.querySelector('.pdf-page[data-page="2"]')?.dataset.rendered === 'true',
    null,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(450);
  await page.mouse.move(650, 400);
  await page.screenshot({ path: path.join(OUT, 'hero-sepia.png') });
  console.log('saved hero-sepia.png');
  await context.close();
}

// 2. Theme picker on the colorful page with auto theme in a light editor.
{
  const { context, page } = await openContext({ width: 1320, height: 900 }, 'light');
  await goToPage(page, 3);
  await page.click('#theme-btn');
  await page.waitForSelector('#theme-menu:not([hidden])');
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, 'theme-picker.png') });
  console.log('saved theme-picker.png');
  await context.close();
}

// 3. Midnight reading theme with bookmarks open.
{
  const { context, page } = await openContext({ width: 1320, height: 900 }, 'dark');
  await goToPage(page, 4);
  await addBookmarkThroughToast(page, '开始阅读前的三件小事');
  await goToPage(page, 2);
  await addBookmarkThroughSidebar(page, '阅读，是一处随身携带的安静');
  await page.locator('.bookmark-link').first().click();
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.currentPage === '2');
  await page.click('#theme-btn');
  await page.waitForSelector('#theme-menu:not([hidden])');
  await page.click('.theme-option[data-theme-id="midnight"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.theme === 'midnight');
  await page.waitForFunction(
    () => document.querySelector('.pdf-page[data-page="2"]')?.dataset.rendered === 'true',
    null,
    { timeout: 20_000 },
  );
  await page.waitForTimeout(450);
  await page.mouse.move(650, 400);
  await page.screenshot({ path: path.join(OUT, 'midnight-reading.png') });
  console.log('saved midnight-reading.png');
  await context.close();
}

// 4. Narrow/mobile layout with the overlay sidebar open.
{
  const { context, page } = await openContext({ width: 480, height: 860 }, 'light');
  await goToPage(page, 2);
  await page.locator('#sidebar-toggle').click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, 'mobile-sidebar.png') });
  console.log('saved mobile-sidebar.png');
  await context.close();
}

await browser.close();
await new Promise((resolve) => server.close(resolve));
console.log(`Screenshots written to ${OUT}`);
