import assert from 'node:assert/strict';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const EDGE = process.env.HONHSI_EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BAIL = process.env.HONHSI_E2E_BAIL === '1';
const FILTER = (process.env.HONHSI_E2E_FILTER || '').trim().toLowerCase();

const MIME = {
  '.bcmap': 'application/octet-stream',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.icc': 'application/octet-stream',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.pdf': 'application/pdf',
  '.pfb': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

function sendFile(request, response, absolutePath, contentType) {
  let stats;
  try {
    stats = statSync(absolutePath);
    if (!stats.isFile()) {
      throw new Error('not a file');
    }
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }
  const range = request.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : null;
      const end = match[2] ? Number(match[2]) : null;
      let from = start ?? 0;
      let to = end ?? stats.size - 1;
      if (start === null && end !== null) {
        from = Math.max(0, stats.size - end);
        to = stats.size - 1;
      }
      from = Math.max(0, Math.min(from, stats.size - 1));
      to = Math.max(from, Math.min(to, stats.size - 1));
      response.writeHead(206, {
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
        'Content-Length': String(to - from + 1),
        'Content-Range': `bytes ${from}-${to}/${stats.size}`,
        'Cache-Control': 'no-store',
      });
      if (request.method === 'HEAD') {
        response.end();
      } else {
        createReadStream(absolutePath, { start: from, end: to }).pipe(response);
      }
      return;
    }
  }
  response.writeHead(200, {
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType,
    'Content-Length': String(stats.size),
    'Cache-Control': 'no-store',
  });
  if (request.method === 'HEAD') {
    response.end();
  } else {
    createReadStream(absolutePath).pipe(response);
  }
}

function resolveUnder(base, relativePath) {
  const resolved = path.resolve(base, relativePath);
  const normalizedBase = path.resolve(base) + path.sep;
  return resolved.startsWith(normalizedBase) ? resolved : null;
}

const fixtureFiles = new Map([
  ['阅读示例.pdf', path.join(ROOT, 'samples', '阅读示例.pdf')],
  ['protected.pdf', path.join(ROOT, 'tests', 'fixtures', 'protected.pdf')],
  ['broken.pdf', path.join(ROOT, 'tests', 'fixtures', 'broken.pdf')],
  ['plain.pdf', path.join(ROOT, 'tests', 'fixtures', 'plain.pdf')],
  ['links.pdf', path.join(ROOT, 'tests', 'fixtures', 'links.pdf')],
]);

const server = http.createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://127.0.0.1');
  if (url.pathname === '/favicon.ico') {
    response.writeHead(204);
    response.end();
    return;
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    sendFile(request, response, path.join(ROOT, 'tests', 'harness', 'index.html'), MIME['.html']);
    return;
  }
  if (url.pathname === '/tests/harness/host-mock.js') {
    sendFile(request, response, path.join(ROOT, 'tests', 'harness', 'host-mock.js'), MIME['.js']);
    return;
  }
  if (url.pathname.startsWith('/dist/')) {
    const relativePath = decodeURIComponent(url.pathname.slice('/dist/'.length));
    const target = resolveUnder(DIST, relativePath);
    if (!target) {
      response.writeHead(403);
      response.end('Forbidden');
      return;
    }
    sendFile(request, response, target, MIME[path.extname(target).toLowerCase()] || 'application/octet-stream');
    return;
  }
  if (url.pathname.startsWith('/files/')) {
    const name = decodeURIComponent(url.pathname.slice('/files/'.length));
    const target = fixtureFiles.get(name);
    if (!target) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('No such fixture');
      return;
    }
    sendFile(request, response, target, MIME['.pdf']);
    return;
  }
  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end('Not found');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const BASE = `http://127.0.0.1:${server.address().port}`;

if (!existsSync(EDGE)) {
  throw new Error(`Edge was not found at ${EDGE}. Set HONHSI_EDGE to a Chromium-based browser path.`);
}
if (!existsSync(path.join(DIST, 'webview.js')) || !existsSync(path.join(DIST, 'pdf.worker.min.mjs'))) {
  throw new Error('dist/ is incomplete. Run "npm run build" before the E2E suite.');
}

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
});

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

function readerUrl(params = {}) {
  const search = new URLSearchParams();
  search.set('file', '阅读示例.pdf');
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      search.set(key, String(value));
    }
  }
  return `${BASE}/?${search.toString()}`;
}

function watchPage(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console.error: ${message.text()}`);
    }
  });
  return errors;
}

async function newPage(context) {
  const page = await context.newPage();
  const errors = watchPage(page);
  return { page, errors };
}

async function gotoReader(page, params = {}) {
  await page.goto(readerUrl(params), { waitUntil: 'domcontentloaded' });
}

async function waitForReady(page, expectedPage = null) {
  await page.waitForSelector('#app[data-ready="true"]', { timeout: 25_000 });
  await page.waitForFunction(
    (pageNumber) => {
      const selector =
        pageNumber === null
          ? '.pdf-page[data-rendered="true"] canvas'
          : `.pdf-page[data-page="${pageNumber}"][data-rendered="true"] canvas`;
      return Boolean(document.querySelector(selector));
    },
    expectedPage,
    { timeout: 25_000 },
  );
}

async function openReader(context, params = {}) {
  const { page, errors } = await newPage(context);
  await gotoReader(page, params);
  await waitForReady(page);
  return { page, errors };
}

async function waitForCurrentPage(page, number) {
  await page.waitForFunction(
    (expected) => document.querySelector('#app')?.dataset.currentPage === String(expected),
    number,
    { timeout: 8000 },
  );
}

async function waitForToast(page, text) {
  await page.waitForFunction(
    (expected) => document.querySelector('.toast-message')?.textContent?.includes(expected),
    text,
    { timeout: 6000 },
  );
}

async function cornerPixel(page, pageNumber = 1) {
  return page.evaluate((number) => {
    const canvas = document.querySelector(`.pdf-page[data-page="${number}"] canvas`);
    if (!(canvas instanceof HTMLCanvasElement)) {
      return null;
    }
    return Array.from(canvas.getContext('2d').getImageData(4, 4, 1, 1).data);
  }, pageNumber);
}

async function waitForCorner(page, expected, pageNumber = 1) {
  await page.waitForFunction(
    ({ number, rgb }) => {
      const pageEl = document.querySelector(`.pdf-page[data-page="${number}"]`);
      const canvas = pageEl?.querySelector('canvas');
      if (!(canvas instanceof HTMLCanvasElement) || pageEl.dataset.rendered !== 'true') {
        return false;
      }
      const pixel = canvas.getContext('2d').getImageData(4, 4, 1, 1).data;
      return rgb.every((channel, index) => Math.abs(pixel[index] - channel) <= 2);
    },
    { number: pageNumber, rgb: expected },
    { timeout: 15_000 },
  );
}

async function openZoomMenu(page) {
  await page.click('#zoom-menu-btn');
  await page.waitForSelector('#zoom-menu:not([hidden])');
}

async function chooseZoomMode(page, label) {
  await openZoomMenu(page);
  await page.locator('.zoom-option', { hasText: label }).click();
}

async function openThemeMenu(page) {
  await page.click('#theme-btn');
  await page.waitForSelector('#theme-menu:not([hidden])');
}

async function chooseTheme(page, themeId) {
  await openThemeMenu(page);
  await page.click(`.theme-option[data-theme-id="${themeId}"]`);
  await page.waitForSelector('#theme-menu', { state: 'hidden' });
}

async function waitForHost(page, predicate, argument = undefined) {
  await page.waitForFunction(predicate, argument, { timeout: 6000 });
}

async function waitForSavedView(page, expected) {
  await page.waitForFunction(
    (view) =>
      window.__host.view.page === view.page &&
      window.__host.view.zoomMode === view.zoomMode,
    expected,
    { timeout: 6000 },
  );
}

async function blurPageInput(page) {
  await page.locator('#page-input').press('Escape');
}

async function themeDotColor(page) {
  return page.locator('#theme-dot').evaluate((node) => getComputedStyle(node).backgroundColor);
}

async function waitForThemeDotColor(page, expected) {
  await page.waitForFunction(
    (rgb) => getComputedStyle(document.querySelector('#theme-dot')).backgroundColor === rgb,
    expected,
    { timeout: 3000 },
  );
}

// ---------------------------------------------------------------------------
// 01 · Initial load, rendering, text layer, theme variables
// ---------------------------------------------------------------------------

test('loads a PDF, renders pages, and exposes accessible toolbar state', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });
  assert.equal(await page.locator('.pdf-page').count(), 5);
  assert.equal(await page.locator('#doc-name').textContent(), '阅读示例.pdf');
  assert.equal(await page.title(), '阅读示例.pdf · Honhsi PDF');
  assert.equal(await page.getAttribute('.brand', 'aria-label'), 'Honhsi PDF');
  const brandLogo = await page.evaluate(() => {
    const image = document.querySelector('.brand-logo');
    return image instanceof HTMLImageElement
      ? { loaded: image.complete && image.naturalWidth > 0, src: image.getAttribute('src') }
      : null;
  });
  assert.equal(brandLogo?.loaded, true, 'the honhsi logo should load in the toolbar');
  assert.match(brandLogo?.src ?? '', /logo\.svg/);
  const brandBackdrop = await page.locator('.brand-badge').evaluate((node) => {
    const style = getComputedStyle(node);
    return { color: style.backgroundColor, image: style.backgroundImage };
  });
  assert.deepEqual(brandBackdrop, { color: 'rgba(0, 0, 0, 0)', image: 'none' });
  assert.equal(await page.inputValue('#page-input'), '1');
  assert.equal((await page.locator('#page-total').textContent())?.trim(), '/ 5');
  assert.equal(await page.isDisabled('#prev-page'), true);
  assert.equal(await page.isDisabled('#next-page'), false);
  assert.equal(await page.getAttribute('#app', 'data-theme'), 'auto');
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '1');
  assert.equal(await themeDotColor(page), 'rgb(0, 122, 204)', 'auto dots use the VS Code accent color');
  assert.equal(await page.getAttribute('#theme-btn', 'aria-expanded'), 'false');
  assert.equal(await page.locator('#state-layer').isVisible(), false);
  assert.equal(await page.locator('.pdf-page[data-page="1"] canvas').count(), 1);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .textLayer span').count() > 8, true);

  const corner = await cornerPixel(page, 1);
  // The cover has a warm off-white printed background, so it maps slightly above
  // the pure #1e1e1e paper while still reading as a dark page.
  assert.equal(corner[3], 255);
  assert.ok(corner[0] < 70 && corner[1] < 70 && corner[2] < 70, `cover should be dark, got ${corner}`);
  const ink = await page.locator('#app').evaluate((node) => node.style.getPropertyValue('--ink').trim());
  assert.equal(ink, 'rgb(212, 212, 212)');

  const textGeometry = await page.evaluate(() => {
    const pageEl = document.querySelector('.pdf-page[data-page="1"]');
    const layer = pageEl.querySelector('.textLayer');
    const spans = [...layer.querySelectorAll('span')];
    const pageRect = pageEl.getBoundingClientRect();
    const layerRect = layer.getBoundingClientRect();
    return {
      spanCount: spans.length,
      layerWidth: Math.round(layerRect.width),
      pageWidth: Math.round(pageRect.width),
      layerHeight: Math.round(layerRect.height),
      pageHeight: Math.round(pageRect.height),
      someVisibleText: spans.some((span) => {
        const rect = span.getBoundingClientRect();
        return rect.width > 1 && rect.height > 1;
      }),
    };
  });
  assert.equal(textGeometry.someVisibleText, true);
  assert.ok(Math.abs(textGeometry.layerWidth - textGeometry.pageWidth) <= 2, JSON.stringify(textGeometry));
  assert.ok(Math.abs(textGeometry.layerHeight - textGeometry.pageHeight) <= 2, JSON.stringify(textGeometry));

  // The transparent text layer really participates in native selection.
  const selection = await page.evaluate(() => {
    const layer = document.querySelector('.pdf-page[data-page="1"] .textLayer');
    const range = document.createRange();
    range.selectNodeContents(layer);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString().replace(/\s+/g, '');
  });
  assert.ok(selection.length > 10, 'selecting the text layer should produce copied text');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 02 · Page navigation and input validation
// ---------------------------------------------------------------------------

test('navigates with buttons, the page field, and keyboard shortcuts', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });

  await page.click('#next-page');
  await waitForCurrentPage(page, 2);
  await page.click('#next-page');
  await waitForCurrentPage(page, 3);

  await page.fill('#page-input', '5');
  await page.press('#page-input', 'Enter');
  await waitForCurrentPage(page, 5);
  assert.equal(await page.inputValue('#page-input'), '5');
  assert.equal(await page.isDisabled('#next-page'), true);
  assert.equal(await page.isDisabled('#prev-page'), false);
  await waitForReady(page, 5);

  await page.fill('#page-input', '9');
  await page.press('#page-input', 'Enter');
  await waitForToast(page, '1–5');
  await waitForCurrentPage(page, 5);
  assert.equal(await page.inputValue('#page-input'), '5');
  await page.locator('.toast-dismiss').click();

  await page.fill('#page-input', '4');
  await page.press('#page-input', 'Enter');
  await waitForCurrentPage(page, 4);
  await blurPageInput(page);
  await page.keyboard.press('Alt+ArrowLeft');
  await waitForCurrentPage(page, 3);
  await waitForReady(page, 3);
  await page.keyboard.press('Alt+ArrowRight');
  await waitForCurrentPage(page, 4);

  // Non-digits are stripped rather than treated as a page number.
  await page.fill('#page-input', '2x');
  assert.equal(await page.inputValue('#page-input'), '2');
  await page.press('#page-input', 'Enter');
  await waitForCurrentPage(page, 2);
  await waitForReady(page, 2);
  const scrollTop = await page.locator('#viewer').evaluate((node) => node.scrollTop);
  assert.ok(scrollTop > 200, `expected the viewer to scroll to page 2, got ${scrollTop}`);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 03 · Bookmarks: add, undo, rename, persistence, jump, delete
// ---------------------------------------------------------------------------

test('bookmarks can be added, renamed, persisted, revisited, deleted, and undone', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'light' });

  await page.fill('#page-input', '2');
  await page.press('#page-input', 'Enter');
  await waitForCurrentPage(page, 2);
  await blurPageInput(page);
  await page.keyboard.press('b');
  await waitForHost(page, () => window.__host.bookmarks.length === 1);
  await waitForToast(page, '已添加书签');
  assert.equal(await page.locator('.bookmark-item').count(), 1);
  const first = await page.evaluate(() => window.__host.bookmarks[0]);
  assert.equal(first.page, 2);
  assert.equal(first.title.length > 0, true);
  assert.equal(await page.locator('.bookmark-title').textContent(), first.title);
  assert.equal(await page.getAttribute('#bookmark-toggle', 'aria-pressed'), 'true');
  assert.equal(await page.locator('#bookmark-toggle.is-active').count(), 1);

  // Typing inside the rename field (including the "b" shortcut letter) must not toggle bookmarks.
  await page.locator('.toast-action').click();
  await page.waitForSelector('.bookmark-edit-input');
  assert.equal(await page.inputValue('.bookmark-edit-input'), first.title);
  await page.keyboard.press('End');
  await page.keyboard.type('b');
  assert.equal(await page.locator('.pdf-page').count(), 5);
  await waitForHost(page, () => window.__host.bookmarks.length === 1);

  await page.fill('.bookmark-edit-input', '01 · 阅读的安静');
  await page.press('.bookmark-edit-input', 'Enter');
  await waitForHost(page, () => window.__host.bookmarks[0]?.title === '01 · 阅读的安静');
  await page.waitForSelector('.bookmark-edit-input', { state: 'detached' });
  assert.equal(await page.locator('.bookmark-title').textContent(), '01 · 阅读的安静');

  // The sidebar Favorite button saves a bookmark immediately with an automatic title.
  await page.fill('#page-input', '4');
  await page.press('#page-input', 'Enter');
  await waitForCurrentPage(page, 4);
  await page.locator('#add-bookmark-btn').click();
  await waitForHost(page, () => window.__host.bookmarks.length === 2);
  await waitForToast(page, '已添加书签');
  assert.equal(await page.locator('.bookmark-edit-input').count(), 0);
  const autoSecond = await page.evaluate(() => window.__host.bookmarks.find((bookmark) => bookmark.page === 4));
  assert.ok(autoSecond && autoSecond.title.length > 0, JSON.stringify(autoSecond));
  assert.equal(
    (await page.locator('.bookmark-item.is-current .bookmark-title').innerText()).trim(),
    autoSecond.title,
  );
  // Renaming remains optional through the toast action.
  await page.locator('.toast-action').click();
  await page.waitForSelector('.bookmark-edit-input');
  await page.fill('.bookmark-edit-input', '重点：开始阅读的三件事');
  await page.press('.bookmark-edit-input', 'Enter');
  await waitForHost(page, () => window.__host.bookmarks[1]?.title === '重点：开始阅读的三件事');
  await page.waitForFunction(
    () => [...document.querySelectorAll('.bookmark-title')].some((node) => node.textContent === '重点：开始阅读的三件事'),
  );
  const pages = await page.locator('.bookmark-item .page-chip-num').allTextContents();
  assert.deepEqual(pages, ['2', '4']);
  assert.equal(await page.locator('.bookmark-item.is-current .bookmark-title').textContent(), '重点：开始阅读的三件事');

  // Escape cancels an edit without changing the title.
  await page.locator('#add-bookmark-btn').click();
  await page.waitForSelector('.bookmark-edit-input');
  await page.fill('.bookmark-edit-input', '不应保存这个标题');
  await page.press('.bookmark-edit-input', 'Escape');
  await page.waitForSelector('.bookmark-edit-input', { state: 'detached' });
  assert.equal(await page.locator('.bookmark-title').nth(1).textContent(), '重点：开始阅读的三件事');
  assert.equal(await page.evaluate(() => window.__host.bookmarks[1].title), '重点：开始阅读的三件事');

  // Reading position and zoom are saved after a short debounce and restored on reload.
  await page.waitForFunction(
    () => window.__host.view.page === 4 && window.__host.view.zoomMode === 'fit-width',
    null,
    { timeout: 6000 },
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page, 4);
  await waitForCurrentPage(page, 4);
  assert.equal(await page.locator('.bookmark-item').count(), 2);
  assert.deepEqual(await page.locator('.bookmark-title').allTextContents(), [
    '01 · 阅读的安静',
    '重点：开始阅读的三件事',
  ]);
  assert.equal(await page.getAttribute('#bookmark-toggle', 'aria-pressed'), 'true');
  assert.equal(await page.locator('#bookmark-toggle.is-active').count(), 1);
  assert.equal(await page.locator('#add-bookmark-btn').textContent(), '编辑当前页书签');

  // Jumping through a bookmark updates the page indicator and scroll position.
  await page.locator('.bookmark-link').first().click();
  await waitForCurrentPage(page, 2);
  await waitForReady(page, 2);
  assert.equal(await page.locator('.bookmark-item.is-current .bookmark-title').textContent(), '01 · 阅读的安静');
  assert.equal(await page.getAttribute('.bookmark-link >> nth=0', 'aria-current'), 'page');

  // B on a bookmarked page removes it; the toast action restores the exact same bookmark.
  await page.locator('.bookmark-link').first().click();
  await waitForCurrentPage(page, 2);
  await page.locator('#bookmark-toggle').click();
  await waitForHost(page, () => window.__host.bookmarks.length === 1);
  await waitForToast(page, '已删除书签');
  assert.equal(await page.locator('.bookmark-item').count(), 1);
  assert.equal(await page.getAttribute('#bookmark-toggle', 'aria-pressed'), 'false');
  const removedId = first.id;
  await page.locator('.toast-action').click();
  await waitForHost(page, () => window.__host.bookmarks.length === 2);
  await page.waitForFunction(
    (id) => [...document.querySelectorAll('.bookmark-item')].some((node) => node.dataset.bookmarkId === id),
    removedId,
  );
  assert.equal(await page.locator('.bookmark-item').count(), 2);

  // Delete via the hover action and undo once more.
  const secondItem = page.locator('.bookmark-item').nth(1);
  await secondItem.hover();
  await secondItem.locator('.bookmark-action.delete').click();
  await waitForHost(page, () => window.__host.bookmarks.length === 1);
  await waitForToast(page, '已删除书签 · 第 4 页');
  await page.locator('.toast-action').click();
  await waitForHost(page, () => window.__host.bookmarks.length === 2);
  await page.waitForFunction(() => document.querySelectorAll('.bookmark-item').length === 2);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 04 · Themes: presets, pixel tinting, auto-follow, persistence
// ---------------------------------------------------------------------------

test('theme picker retints the page, tracks VS Code in auto mode, and persists', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  // A blank page is pure white, so its corner reveals the exact resolved paper color.
  const { page, errors } = await openReader(context, { file: 'plain.pdf', kind: 'light' });
  assert.deepEqual(await cornerPixel(page, 1), [255, 255, 255, 255]);
  assert.equal(await themeDotColor(page), 'rgb(0, 122, 204)', 'auto uses VS Code button.background');

  await openThemeMenu(page);
  assert.equal(await page.locator('.theme-option').count(), 7);
  assert.equal(await page.locator('.theme-option[aria-checked="true"]').getAttribute('data-theme-id'), 'auto');
  assert.equal(await page.locator('.theme-option[data-theme-id="auto"] .auto-tag').textContent(), '自动');
  await page.locator('.theme-option[data-theme-id="sepia"]').click();
  await page.waitForSelector('#theme-menu', { state: 'hidden' });
  assert.equal(await page.getAttribute('#app', 'data-theme'), 'sepia');
  assert.equal((await page.locator('#theme-label').textContent())?.trim(), '羊皮纸');
  await waitForThemeDotColor(page, 'rgb(244, 236, 216)');
  const paper = await page.locator('#app').evaluate((node) => node.style.getPropertyValue('--paper').trim());
  assert.equal(paper, 'rgb(244, 236, 216)');
  await waitForCorner(page, [244, 236, 216], 1);
  assert.equal(await page.evaluate(() => window.__host.settings.theme), 'sepia');

  await chooseTheme(page, 'midnight');
  await waitForCorner(page, [20, 24, 30], 1);
  assert.equal(await page.getAttribute('#app', 'data-theme'), 'midnight');
  await waitForThemeDotColor(page, 'rgb(20, 24, 30)');
  const darkInk = await page.locator('#app').evaluate((node) => node.style.getPropertyValue('--ink').trim());
  assert.equal(darkInk, 'rgb(211, 217, 226)');
  const darkStage = await page.locator('#app').evaluate((node) => node.style.getPropertyValue('--viewer-stage').trim());
  assert.match(darkStage, /^#[0-9a-f]{6}$/);

  await chooseTheme(page, 'auto');
  await waitForCorner(page, [255, 255, 255], 1);
  assert.equal(await page.getAttribute('#app', 'data-theme'), 'auto');
  assert.equal((await page.locator('#theme-label').textContent())?.trim(), '跟随 VS Code');
  await waitForThemeDotColor(page, 'rgb(0, 122, 204)');

  // Simulate VS Code switching from a light theme to a customized dark theme.
  await page.evaluate(() => window.__host.setHostTheme('dark', '#202833', '#e4e8ef', true));
  await page.waitForFunction(
    () => document.querySelector('#app').style.getPropertyValue('--paper').trim() === 'rgb(32, 40, 51)',
    null,
    { timeout: 5000 },
  );
  await waitForCorner(page, [32, 40, 51], 1);
  assert.equal(await page.getAttribute('#app', 'data-theme'), 'auto');
  await waitForThemeDotColor(page, 'rgb(0, 122, 204)');
  const inkAfter = await page.locator('#app').evaluate((node) => node.style.getPropertyValue('--ink').trim());
  assert.equal(inkAfter, 'rgb(228, 232, 239)');
  await openThemeMenu(page);
  assert.equal(await page.locator('.theme-option[data-theme-id="auto"] .theme-desc').textContent(), '随编辑器主题自动切换 · 当前深色');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#theme-menu', { state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'theme-btn');

  // Another host change (light with custom colors) also flows through automatically.
  await page.evaluate(() => window.__host.setHostTheme('light', '#faf7f2', '#2b2b2b', true));
  await waitForCorner(page, [250, 247, 242], 1);
  const paperLight = await page.locator('#app').evaluate((node) => node.style.getPropertyValue('--paper').trim());
  assert.equal(paperLight, 'rgb(250, 247, 242)');

  // Explicit choice persists across reloads; auto-follow is not applied over it.
  await chooseTheme(page, 'warm');
  await waitForCorner(page, [253, 240, 221], 1);
  await waitForThemeDotColor(page, 'rgb(253, 240, 221)');
  await page.waitForFunction(() => window.__host.settings.theme === 'warm');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page, 1);
  await waitForCorner(page, [253, 240, 221], 1);
  assert.equal(await page.getAttribute('#app', 'data-theme'), 'warm');
  assert.equal((await page.locator('#theme-label').textContent())?.trim(), '晨杏');
  await waitForThemeDotColor(page, 'rgb(253, 240, 221)');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 05 · Zoom controls, fit modes, wheel zoom, sidebar relayout, saved view
// ---------------------------------------------------------------------------

test('zoom modes resize pages, preserve the reading position, and are remembered', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });

  const metrics = () =>
    page.evaluate(() => {
      const viewer = document.querySelector('#viewer');
      const firstPage = document.querySelector('.pdf-page[data-page="1"]');
      const current = document.querySelector('.pdf-page[data-page="3"]');
      const gutter = Math.round(Math.min(64, Math.max(16, (viewer.clientWidth || 900) * 0.045)));
      return {
        viewerWidth: viewer.clientWidth,
        viewerHeight: viewer.clientHeight,
        firstWidth: firstPage.getBoundingClientRect().width,
        firstHeight: firstPage.getBoundingClientRect().height,
        thirdWidth: current?.getBoundingClientRect().width ?? 0,
        thirdTop: current?.offsetTop ?? 0,
        scrollTop: viewer.scrollTop,
        gutter,
      };
    });

  let m = await metrics();
  assert.equal((await page.locator('#zoom-label').textContent())?.trim(), '适合宽度');
  assert.ok(Math.abs(m.firstWidth - (m.viewerWidth - 2 * m.gutter)) <= 2, JSON.stringify(m));

  await page.fill('#page-input', '3');
  await page.press('#page-input', 'Enter');
  await waitForCurrentPage(page, 3);
  await waitForReady(page, 3);
  await openZoomMenu(page);
  assert.equal(await page.locator('.zoom-option').count(), 2);
  assert.equal(await page.locator('.zoom-chip').count(), 8);
  await page.locator('.zoom-option', { hasText: '适合页面' }).click();
  await page.waitForSelector('#zoom-menu', { state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '适合页面');
  assert.equal(await page.getAttribute('#app', 'data-zoom-mode'), 'fit-page');
  await waitForReady(page, 3);
  m = await metrics();
  assert.ok(m.firstHeight <= m.viewerHeight - 30, JSON.stringify(m));
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '3');
  await waitForSavedView(page, { page: 3, zoomMode: 'fit-page' });

  await openZoomMenu(page);
  await page.locator('.zoom-chip[data-zoom-percent="150"]').click();
  await page.waitForSelector('#zoom-menu', { state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '150%', null, { timeout: 4000 });
  await waitForReady(page, 3);
  const fitPageWidth = m.firstWidth;
  m = await metrics();
  assert.ok(m.firstWidth > fitPageWidth, '150% should be wider than fit-page on this viewport');
  assert.equal(await page.getAttribute('#app', 'data-zoom-mode'), 'custom');
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '3');
  await waitForSavedView(page, { page: 3, zoomMode: 'custom' });

  await page.click('#zoom-in');
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '175%');
  await page.click('#zoom-out');
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '150%');

  // Ctrl + wheel uses the same zoom ladder.
  await waitForReady(page, 3);
  await page.locator('#viewer').evaluate((node) => {
    node.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '175%');
  await page.click('#zoom-out');
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '150%');

  // Back to fit-width, then collapsing the sidebar must widen pages while keeping page 3 anchored.
  await chooseZoomMode(page, '适合宽度');
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '适合宽度');
  await waitForReady(page, 3);
  await waitForCurrentPage(page, 3);
  const beforeCollapse = await metrics();
  await page.click('#sidebar-toggle');
  await page.waitForFunction(() => !document.querySelector('#app').classList.contains('sidebar-open'));
  await page.waitForFunction(
    (previousWidth) => document.querySelector('.pdf-page[data-page="1"]').getBoundingClientRect().width > previousWidth + 30,
    beforeCollapse.firstWidth,
    { timeout: 8000 },
  );
  await page.waitForFunction(
    () => document.querySelector('.pdf-page[data-page="3"]')?.dataset.rendered === 'true',
    null,
    { timeout: 15_000 },
  );
  await waitForCurrentPage(page, 3);
  m = await metrics();
  assert.ok(m.firstWidth > beforeCollapse.firstWidth + 30);
  assert.ok(Math.abs(m.firstWidth - (m.viewerWidth - 2 * m.gutter)) <= 2, JSON.stringify(m));
  assert.equal(await page.getAttribute('#sidebar-toggle', 'aria-expanded'), 'false');

  await page.click('#sidebar-toggle');
  await page.waitForFunction(() => document.querySelector('#app').classList.contains('sidebar-open'));
  await page.waitForFunction(
    (previousWidth) => document.querySelector('.pdf-page[data-page="1"]').getBoundingClientRect().width <= previousWidth + 2,
    beforeCollapse.firstWidth,
    { timeout: 8000 },
  );
  await waitForCurrentPage(page, 3);
  const expanded = await metrics();
  assert.ok(Math.abs(expanded.firstWidth - beforeCollapse.firstWidth) <= 2, JSON.stringify(expanded));

  // Max zoom disables the zoom-in button; the menu does not exceed 400%.
  await openZoomMenu(page);
  await page.locator('.zoom-chip[data-zoom-percent="400"]').click();
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '400%');
  await waitForReady(page, 3);
  assert.equal(await page.isDisabled('#zoom-in'), true);
  assert.equal(await page.isDisabled('#zoom-out'), false);

  // Saved zoom mode and percentage survive a reload.
  await page.waitForFunction(
    () => window.__host.view.zoomMode === 'custom' && Math.round(window.__host.view.zoomPercent) === 400,
    null,
    { timeout: 6000 },
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page, 3);
  await waitForCurrentPage(page, 3);
  assert.equal((await page.locator('#zoom-label').textContent())?.trim(), '400%');
  assert.equal(await page.getAttribute('#app', 'data-zoom-mode'), 'custom');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 06 · PDF outline (nested) and sidebar tabs
// ---------------------------------------------------------------------------

test('outline tab shows nested PDF outline entries and jumps to their pages', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });

  await page.click('#tab-outline');
  await page.waitForSelector('#outline-panel:not([hidden])');
  await page.waitForFunction(() => document.querySelectorAll('.outline-link').length === 6, null, { timeout: 8000 });
  assert.equal(await page.getAttribute('#tab-outline', 'aria-selected'), 'true');
  assert.equal(await page.getAttribute('#tab-bookmarks', 'aria-selected'), 'false');
  assert.equal(await page.locator('.outline-children .outline-link').count(), 1);
  const titles = await page.locator('.outline-link .outline-title').allTextContents();
  assert.ok(titles.includes('封面'));
  assert.ok(titles.includes('03 · 专注，是把页面还给文字'));
  assert.ok(titles.includes('快捷键与主题'));
  assert.equal(await page.locator('.outline-summary').textContent(), '文档目录 · 6 个条目');

  await page.locator('.outline-children .outline-link').click();
  await waitForCurrentPage(page, 4);
  await waitForReady(page, 4);
  assert.equal(await page.getAttribute('#app', 'data-sidebar-tab'), 'outline');

  // Roving tabindex + arrow keys switch tabs.
  await page.locator('#tab-outline').focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.getAttribute('#tab-bookmarks', 'aria-selected'), 'true');
  assert.equal(await page.locator('#bookmarks-panel').isVisible(), true);
  assert.equal(await page.locator('#outline-panel').isVisible(), false);
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.getAttribute('#tab-outline', 'aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 07 · Password-protected PDFs
// ---------------------------------------------------------------------------

test('password-protected PDFs show an accessible prompt and unlock locally', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await newPage(context);
  await gotoReader(page, { file: 'protected.pdf', kind: 'dark' });
  await page.waitForSelector('#password-form', { timeout: 15_000 });
  assert.equal(await page.locator('#password-form h2').textContent(), '这份 PDF 受密码保护');
  assert.equal(await page.locator('#password-error').isVisible(), false);
  assert.equal(await page.inputValue('#pdf-password'), '');
  assert.equal(await page.locator('#pdf-password').getAttribute('type'), 'password');

  await page.click('#password-visibility');
  assert.equal(await page.locator('#pdf-password').getAttribute('type'), 'text');
  await page.click('#password-visibility');
  assert.equal(await page.locator('#pdf-password').getAttribute('type'), 'password');

  await page.fill('#pdf-password', 'not-the-password');
  await page.click('#password-submit');
  await page.waitForFunction(
    () => {
      const error = document.querySelector('#password-error');
      return error instanceof HTMLElement && !error.hidden && error.textContent?.includes('密码不正确');
    },
    null,
    { timeout: 12_000 },
  );
  assert.equal(await page.inputValue('#pdf-password'), '');

  await page.fill('#pdf-password', 'honhsi');
  await page.click('#password-submit');
  await waitForReady(page, 1);
  assert.equal(await page.locator('.pdf-page').count(), 5);
  assert.equal(await page.locator('#password-form').count(), 0);
  assert.equal(await page.locator('#state-layer').isVisible(), false);
  assert.doesNotMatch(await page.locator('body').innerText(), /not-the-password/);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 08 · Error state, retry, and choose another file
// ---------------------------------------------------------------------------

test('invalid PDFs render a helpful error state with retry and file picker actions', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await newPage(context);
  await gotoReader(page, { file: 'broken.pdf', kind: 'dark' });
  await page.waitForSelector('.error-card', { timeout: 15_000 });
  assert.equal(await page.locator('.error-card h2').textContent(), '无法打开这份 PDF');
  const message = await page.locator('#state-error-message').textContent();
  assert.ok(message && message.length > 8);
  assert.equal(await page.isDisabled('#page-input'), true);
  assert.equal(await page.isDisabled('#bookmark-toggle'), true);
  assert.equal(await page.locator('.pdf-page').count(), 0);

  await page.click('#choose-other');
  await waitForHost(page, () => window.__host.opened === 1);

  await page.click('#retry-load');
  await page.waitForSelector('.loading-card', { timeout: 5000 });
  await page.waitForSelector('.error-card', { timeout: 15_000 });
  assert.equal(await page.locator('#state-error-message').textContent(), message);
  // The webview logs load failures for diagnostics; both expected attempts should produce one.
  assert.equal(errors.length, 2, JSON.stringify(errors));
  assert.equal(errors.every((entry) => entry.includes('[Honhsi PDF] 加载失败')), true, JSON.stringify(errors));
  await context.close();
});

// ---------------------------------------------------------------------------
// 09 · Single-page PDF without outline: empty states and guards
// ---------------------------------------------------------------------------

test('single-page PDFs without an outline show empty states and sensible guards', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'plain.pdf', kind: 'light' });
  assert.equal(await page.locator('.pdf-page').count(), 1);
  assert.equal((await page.locator('#page-total').textContent())?.trim(), '/ 1');
  assert.equal(await page.isDisabled('#prev-page'), true);
  assert.equal(await page.isDisabled('#next-page'), true);
  assert.equal(await page.locator('#bookmarks-panel .empty-title').textContent(), '还没有书签');

  await page.click('#tab-outline');
  await page.waitForFunction(
    () => document.querySelector('#outline-panel .empty-title')?.textContent === '没有内置目录',
    null,
    { timeout: 8000 },
  );
  assert.ok((await page.locator('#outline-panel .empty-text').textContent()).includes('书签'));

  await page.click('#tab-bookmarks');
  await page.fill('#page-input', '2');
  await page.press('#page-input', 'Enter');
  await waitForToast(page, '只有 1 页');
  assert.equal(await page.inputValue('#page-input'), '1');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 10 · Narrow layout and mobile sidebar overlay
// ---------------------------------------------------------------------------

test('narrow layouts keep controls on screen and use an overlay sidebar', async () => {
  const context = await browser.newContext({ viewport: { width: 480, height: 780 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });

  const initial = await page.evaluate(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector);
      const box = node.getBoundingClientRect();
      return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width };
    };
    return {
      sidebarOpen: document.querySelector('#app').classList.contains('sidebar-open'),
      sidebarDisplay: getComputedStyle(document.querySelector('#sidebar')).display,
      scrimHidden: document.querySelector('#sidebar-scrim').hidden,
      docMetaDisplay: getComputedStyle(document.querySelector('.doc-meta')).display,
      pageTotalDisplay: getComputedStyle(document.querySelector('#page-total')).display,
      left: rect('.topbar-left'),
      center: rect('.topbar-center'),
      right: rect('.topbar-right'),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  assert.equal(initial.sidebarOpen, false);
  assert.equal(initial.sidebarDisplay, 'none');
  assert.equal(initial.scrimHidden, true);
  assert.equal(initial.docMetaDisplay, 'none');
  assert.equal(initial.pageTotalDisplay, 'none');
  assert.ok(initial.left.left >= 0 && initial.left.right <= 480, JSON.stringify(initial));
  assert.ok(initial.center.left >= 0 && initial.center.right <= 480, JSON.stringify(initial));
  assert.ok(initial.right.left >= 0 && initial.right.right <= 480, JSON.stringify(initial));
  assert.ok(initial.overflow <= 0, `document overflows by ${initial.overflow}px`);

  await page.click('#sidebar-toggle');
  await page.waitForSelector('#sidebar-scrim:not([hidden])');
  const overlay = await page.evaluate(() => {
    const side = document.querySelector('#sidebar').getBoundingClientRect();
    return {
      open: document.querySelector('#app').classList.contains('sidebar-open'),
      position: getComputedStyle(document.querySelector('#sidebar')).position,
      width: side.width,
      left: side.left,
    };
  });
  assert.equal(overlay.open, true);
  assert.equal(overlay.position, 'absolute');
  assert.ok(overlay.width <= 316 && overlay.left === 0, JSON.stringify(overlay));
  assert.equal(await page.locator('#bookmark-toggle').isVisible(), true);

  await page.click('#sidebar-scrim', { position: { x: 440, y: 300 } });
  await page.waitForFunction(() => !document.querySelector('#app').classList.contains('sidebar-open'));
  assert.equal(await page.locator('#sidebar-scrim').isVisible(), false);

  // The same viewport can still open the overlay with the keyboard and close it with Escape.
  await page.locator('#sidebar-toggle').focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('#sidebar-scrim:not([hidden])');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#app').classList.contains('sidebar-open'));

  // Wide viewport uses the docked sidebar again; resizing back should restore fit-width.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForFunction(() => window.innerWidth === 1280);
  await page.click('#sidebar-toggle');
  await page.waitForFunction(() => document.querySelector('#app').classList.contains('sidebar-open'));
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('#sidebar')).position === 'relative',
  );
  const docked = await page.locator('#sidebar').evaluate((node) => node.getBoundingClientRect().width);
  assert.equal(Math.round(docked), 288);
  assert.equal(await page.locator('#sidebar-scrim').isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 11 · PDF link annotations
// ---------------------------------------------------------------------------

test('PDF links: annotate safe targets, align hotspots and follow zoom', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });

  const links = await page.locator('.pdf-page[data-page="1"] a.pdf-link').evaluateAll((nodes) =>
    nodes.map((node) => ({
      type: node.dataset.linkType,
      url: node.dataset.linkUrl ?? null,
      page: node.dataset.linkPage ?? null,
      action: node.dataset.linkAction ?? null,
      label: node.getAttribute('aria-label'),
      href: node.getAttribute('href'),
      target: node.getAttribute('target'),
      rel: node.getAttribute('rel'),
      role: node.getAttribute('role'),
      tabIndex: node.tabIndex,
    })),
  );
  assert.equal(links.length, 5, JSON.stringify(links));
  const external = links.filter((link) => link.type === 'external');
  assert.deepEqual(
    external.map((link) => link.url).sort(),
    ['https://example.com/honhsi?from=pdf&x=1', 'mailto:reader@example.com'].sort(),
  );
  for (const link of external) {
    assert.ok(link.label?.includes(link.url ?? ''));
    // VS Code opens real anchors by itself; a navigable href here would open the URL
    // a second time in addition to the host's openLink message.
    assert.equal(link.href, null);
    assert.equal(link.target, null);
    assert.equal(link.rel, null);
  }
  assert.ok(links.every((link) => link.href === null), 'link hotspots must not be navigable anchors');
  assert.ok(links.every((link) => link.role === 'link' && link.tabIndex === 0));
  assert.deepEqual(
    links
      .filter((link) => link.type === 'internal')
      .map((link) => link.page)
      .sort(),
    ['2', '3'],
  );
  assert.deepEqual(
    links.filter((link) => link.type === 'action').map((link) => link.action),
    ['LastPage'],
  );
  assert.ok(links.every((link) => typeof link.label === 'string' && link.label.length > 0));
  // Unsafe or dangling annotations never become anchors.
  assert.ok(!links.some((link) => /^javascript:|^file:|missing-destination/i.test(link.url ?? '')));
  assert.equal(await page.locator('.pdf-page[data-page="1"] a.pdf-link').count(), 5);

  const geometry = await page.evaluate(() => {
    const pageEl = document.querySelector('.pdf-page[data-page="1"]');
    const pageRect = pageEl.getBoundingClientRect();
    const items = [...pageEl.querySelectorAll('a.pdf-link')].map((node) => {
      const rect = node.getBoundingClientRect();
      return {
        type: node.dataset.linkType,
        url: node.dataset.linkUrl ?? null,
        left: rect.left - pageRect.left,
        top: rect.top - pageRect.top,
        width: rect.width,
        height: rect.height,
      };
    });
    return { pageWidth: pageRect.width, pageHeight: pageRect.height, items };
  });
  const scale = geometry.pageWidth / 612;
  const https = geometry.items.find((item) => item.url === 'https://example.com/honhsi?from=pdf&x=1');
  assert.ok(https, 'HTTPS link hotspot is missing');
  // Annotation rect is [70, 656, 300, 680] in PDF user space (origin bottom-left).
  assert.ok(Math.abs(https.left - 70 * scale) < 1, JSON.stringify({ https, scale }));
  assert.ok(Math.abs(https.top - (792 - 680) * scale) < 1, JSON.stringify({ https, scale }));
  assert.ok(Math.abs(https.width - 230 * scale) < 1, JSON.stringify({ https, scale }));
  assert.ok(Math.abs(https.height - 24 * scale) < 1, JSON.stringify({ https, scale }));
  for (const item of geometry.items) {
    assert.ok(item.width > 10 && item.height > 10, JSON.stringify(item));
    assert.ok(item.left >= -0.5 && item.top >= -0.5, JSON.stringify(item));
    assert.ok(item.left + item.width <= geometry.pageWidth + 0.5, JSON.stringify(item));
    assert.ok(item.top + item.height <= geometry.pageHeight + 0.5, JSON.stringify(item));
  }
  assert.equal(await page.locator('.pdf-page[data-page="1"] .linkLayer').count(), 1);

  // Hovering gives a visible affordance without changing the rendered page.
  const externalLink = page.locator('.pdf-page[data-page="1"] a.pdf-link[data-link-type="external"]').first();
  await externalLink.hover();
  await page.waitForFunction(() => {
    const link = document.querySelector('.pdf-page[data-page="1"] a.pdf-link[data-link-type="external"]');
    return link !== null && getComputedStyle(link).backgroundColor !== 'rgba(0, 0, 0, 0)';
  });

  // Links are rebuilt and stay aligned with the page after zooming.
  await page.click('#zoom-menu-btn');
  await page.locator('.zoom-chip[data-zoom-percent="200"]').click();
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '200%');
  await waitForReady(page, 1);
  const zoomed = await page.evaluate(() => {
    const pageEl = document.querySelector('.pdf-page[data-page="1"]');
    const pageRect = pageEl.getBoundingClientRect();
    const link = pageEl.querySelector('a.pdf-link[data-link-type="external"]');
    const rect = link.getBoundingClientRect();
    return {
      pageWidth: pageRect.width,
      links: pageEl.querySelectorAll('a.pdf-link').length,
      layers: pageEl.querySelectorAll('.linkLayer').length,
      left: rect.left - pageRect.left,
      top: rect.top - pageRect.top,
      width: rect.width,
      height: rect.height,
    };
  });
  assert.ok(zoomed.pageWidth > geometry.pageWidth * 1.2, JSON.stringify({ zoomed, geometry }));
  assert.equal(zoomed.links, 5);
  assert.equal(zoomed.layers, 1);
  const zoomedScale = zoomed.pageWidth / 612;
  assert.ok(Math.abs(zoomed.left - 70 * zoomedScale) < 1, JSON.stringify({ zoomed, zoomedScale }));
  assert.ok(Math.abs(zoomed.top - (792 - 680) * zoomedScale) < 1, JSON.stringify({ zoomed, zoomedScale }));
  assert.ok(Math.abs(zoomed.width - 230 * zoomedScale) < 1, JSON.stringify({ zoomed, zoomedScale }));
  assert.ok(Math.abs(zoomed.height - 24 * zoomedScale) < 1, JSON.stringify({ zoomed, zoomedScale }));
  assert.deepEqual(errors, []);
  await context.close();
});

test('PDF links: external links go through the host and keep the reader in place', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });
  let popups = 0;
  context.on('page', () => {
    popups += 1;
  });
  const readerUrlBefore = page.url();

  await page.locator('a.pdf-link[data-link-type="external"][data-link-url^="https://"]').click();
  await page.waitForFunction(() => window.__host.links.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__host.links), [
    'https://example.com/honhsi?from=pdf&x=1',
  ]);
  assert.equal(page.url(), readerUrlBefore);
  assert.equal(popups, 0, 'external links must not open a browser tab from inside the webview');
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '1');
  assert.equal(await page.getAttribute('#app', 'data-ready'), 'true');

  // Anchors are keyboard focusable and Enter activates them too.
  const mailto = page.locator('a.pdf-link[data-link-type="external"][data-link-url^="mailto:"]');
  await mailto.focus();
  assert.equal(await mailto.evaluate((node) => node === document.activeElement), true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__host.links.length === 2);
  assert.deepEqual(await page.evaluate(() => window.__host.links), [
    'https://example.com/honhsi?from=pdf&x=1',
    'mailto:reader@example.com',
  ]);
  assert.equal(page.url(), readerUrlBefore);
  assert.equal(popups, 0, 'keyboard activation must not open a browser tab from inside the webview');

  // Clicking where the unsafe annotations sit must not trigger the host.
  const unsafePoint = await page.evaluate(() => {
    const pageEl = document.querySelector('.pdf-page[data-page="1"]');
    const rect = pageEl.getBoundingClientRect();
    const scale = rect.width / 612;
    return { x: rect.left + 150 * scale, y: rect.top + (792 - 498) * scale };
  });
  await page.mouse.click(unsafePoint.x, unsafePoint.y);
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => window.__host.links.length), 2);
  assert.equal(page.url(), readerUrlBefore);
  assert.deepEqual(errors, []);
  await context.close();
});

test('PDF links: internal destinations and named actions move within the document', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });

  const toPage2 = page.locator(
    '.pdf-page[data-page="1"] a.pdf-link[data-link-type="internal"][data-link-page="2"]',
  );
  assert.equal(await toPage2.getAttribute('data-link-offset'), null);
  await toPage2.click();
  await waitForCurrentPage(page, 2);
  await waitForReady(page, 2);
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '2');

  const backToPage1 = page.locator(
    '.pdf-page[data-page="2"] a.pdf-link[data-link-type="internal"][data-link-page="1"]',
  );
  await backToPage1.click();
  await waitForCurrentPage(page, 1);
  await waitForReady(page, 1);

  const toPage3 = page.locator(
    '.pdf-page[data-page="1"] a.pdf-link[data-link-type="internal"][data-link-page="3"]',
  );
  const offsetRatio = Number(await toPage3.getAttribute('data-link-offset'));
  assert.ok(offsetRatio > 0.14 && offsetRatio < 0.15, `Unexpected destination offset: ${offsetRatio}`);
  await toPage3.click();
  await waitForCurrentPage(page, 3);
  await waitForReady(page, 3);
  const scrolled = await page.evaluate(() => {
    const viewer = document.querySelector('#viewer');
    const target = document.querySelector('.pdf-page[data-page="3"]');
    return { scrollTop: viewer.scrollTop, offsetTop: target.offsetTop, height: target.offsetHeight };
  });
  assert.ok(scrolled.scrollTop > scrolled.offsetTop, JSON.stringify(scrolled));
  assert.ok(
    Math.abs(scrolled.scrollTop - (scrolled.offsetTop + offsetRatio * scrolled.height - 10)) < 2,
    JSON.stringify({ scrolled, offsetRatio }),
  );

  // LastPage is a named action rather than a destination.
  await page.fill('#page-input', '1');
  await page.press('#page-input', 'Enter');
  await waitForCurrentPage(page, 1);
  await waitForReady(page, 1);
  await page.locator('a.pdf-link[data-link-type="action"][data-link-action="LastPage"]').click();
  await waitForCurrentPage(page, 4);
  await waitForReady(page, 4);
  assert.equal(await page.getAttribute('#app', 'data-total-pages'), '4');
  // Pages without link annotations do not get an empty link layer.
  assert.equal(await page.locator('.pdf-page[data-page="4"] .linkLayer').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 14 · Fullscreen reading mode
// ---------------------------------------------------------------------------

test('fullscreen mode hides reader chrome, keeps the reading position, and restores on exit', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });
  await page.click('#next-page');
  await waitForCurrentPage(page, 2);
  await waitForReady(page, 2);
  assert.equal(await page.getAttribute('#fullscreen-btn', 'aria-pressed'), 'false');
  assert.equal(await page.locator('#fullscreen-exit').isVisible(), false);

  const before = await page.evaluate(() => {
    const viewer = document.querySelector('#viewer').getBoundingClientRect();
    const pageEl = document.querySelector('.pdf-page[data-page="2"]').getBoundingClientRect();
    return { viewerWidth: viewer.width, viewerHeight: viewer.height, pageWidth: pageEl.width };
  });

  await page.click('#fullscreen-btn');
  await page.waitForSelector('#app[data-fullscreen="true"]');
  await waitForHost(page, () => window.__host.windowFullscreen === true);
  assert.equal(await page.getAttribute('#fullscreen-btn', 'aria-pressed'), 'true');
  assert.match(await page.getAttribute('#fullscreen-btn', 'aria-label'), /退出全屏/);
  assert.equal(await page.locator('.topbar').isVisible(), false);
  assert.equal(await page.locator('#sidebar').isVisible(), false);
  assert.equal(await page.locator('#fullscreen-exit').isVisible(), true);
  await waitForToast(page, '已进入全屏');
  const during = await page.evaluate(() => {
    const viewer = document.querySelector('#viewer').getBoundingClientRect();
    return { left: viewer.left, top: viewer.top, width: viewer.width, height: viewer.height, innerWidth, innerHeight };
  });
  assert.equal(Math.round(during.left), 0);
  assert.equal(Math.round(during.top), 0);
  assert.equal(Math.round(during.width), during.innerWidth);
  assert.ok(Math.abs(during.height - during.innerHeight) <= 1, JSON.stringify(during));
  assert.ok(
    during.width > before.viewerWidth + 100,
    `viewer should grow in fullscreen: ${JSON.stringify({ before, during })}`,
  );

  // Fit-width re-layouts to the wider viewport, and the reading position survives it.
  await page.waitForFunction(
    (previous) => {
      const pageEl = document.querySelector('.pdf-page[data-page="2"]');
      const canvas = pageEl?.querySelector('canvas');
      return Boolean(
        canvas &&
          pageEl.dataset.rendered === 'true' &&
          pageEl.getBoundingClientRect().width > previous + 20,
      );
    },
    before.pageWidth,
    { timeout: 8000 },
  );
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '2');
  assert.equal(await page.getAttribute('#app', 'data-zoom-mode'), 'fit-width');
  assert.equal(await page.locator('#fullscreen-btn').isVisible(), false);
  assert.equal(await page.locator('#fullscreen-exit').isVisible(), true);

  // Esc leaves fullscreen, restores the chrome and keeps reading the same page.
  await page.keyboard.press('Escape');
  await page.waitForSelector('#app[data-fullscreen="false"]');
  await waitForHost(page, () => window.__host.windowFullscreen === false);
  assert.equal(await page.locator('.topbar').isVisible(), true);
  assert.equal(await page.locator('#sidebar').isVisible(), true);
  assert.equal(await page.locator('#fullscreen-exit').isVisible(), false);
  assert.equal(await page.getAttribute('#fullscreen-btn', 'aria-pressed'), 'false');
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '2');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'fullscreen-btn');
  await waitForReady(page, 2);

  // The F key and the floating exit button also toggle the mode.
  await page.keyboard.press('f');
  await page.waitForSelector('#app[data-fullscreen="true"]');
  await waitForHost(page, () => window.__host.windowFullscreen === true);
  await page.click('#fullscreen-exit');
  await page.waitForSelector('#app[data-fullscreen="false"]');
  await waitForHost(page, () => window.__host.windowFullscreen === false);
  assert.equal(await page.locator('#sidebar').isVisible(), true);
  assert.equal(await page.getAttribute('#app', 'data-current-page'), '2');
  assert.deepEqual(await page.evaluate(() => window.__host.fullscreenEvents), [true, false, true, false]);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 15 · One-click outline generation
// ---------------------------------------------------------------------------

test('one-click outline generation builds a clickable TOC from headings and persists it', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });
  await page.click('#tab-outline');
  await page.waitForFunction(() => document.querySelectorAll('.outline-link').length === 6, null, {
    timeout: 8000,
  });
  assert.equal(await page.isDisabled('#generate-outline-btn'), false);
  assert.equal((await page.locator('#generate-outline-label').textContent())?.trim(), '一键生成目录');
  assert.equal(await page.locator('#clear-outline-btn').isVisible(), false);
  assert.equal(await page.locator('.outline-summary').textContent(), '文档目录 · 6 个条目');

  await page.click('#generate-outline-btn');
  await page.waitForSelector('.outline-summary-generated', { timeout: 15000 });
  assert.equal(await page.locator('.outline-summary').textContent(), '智能生成目录 · 5 个条目 · 按标题识别');
  assert.equal(await page.locator('.outline-tree-generated .outline-link').count(), 5);
  assert.equal(await page.locator('.outline-tree-generated .outline-children').count(), 0);
  assert.deepEqual(await page.locator('.outline-tree-generated .outline-title').allTextContents(), [
    '把重要的页面，留在手边。',
    '阅读，是一处随身携带的安静。',
    '色彩，是阅读的温度。',
    '专注，是把页面还给文字。',
    '你的下一份 PDF，从这里开始。',
  ]);
  assert.deepEqual(
    await page
      .locator('.outline-tree-generated .outline-link')
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.outlinePage)),
    ['1', '2', '3', '4', '5'],
  );
  assert.equal((await page.locator('#generate-outline-label').textContent())?.trim(), '重新生成目录');
  assert.equal((await page.locator('#clear-outline-btn').textContent())?.trim(), '恢复内置目录');
  assert.equal(await page.locator('#clear-outline-btn').isVisible(), true);
  assert.equal(await page.locator('#outline-progress').isVisible(), false);
  await waitForHost(
    page,
    () =>
      window.__host.generatedOutline?.source === 'headings' &&
      window.__host.generatedOutline.entries.length === 5,
  );
  await waitForToast(page, '已生成目录 · 5 个条目');

  // Generated entries navigate like built-in ones.
  await page.locator('.outline-tree-generated .outline-link').nth(4).click();
  await waitForCurrentPage(page, 5);
  await waitForReady(page, 5);

  // The generated outline survives a reload and is not silently regenerated.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await page.click('#tab-outline');
  await page.waitForSelector('.outline-summary-generated', { timeout: 8000 });
  assert.equal(await page.locator('.outline-tree-generated .outline-link').count(), 5);
  assert.equal((await page.locator('#generate-outline-label').textContent())?.trim(), '重新生成目录');
  assert.equal(
    await page.locator('.outline-summary').textContent(),
    '智能生成目录 · 5 个条目 · 按标题识别',
  );

  // Clearing returns to the PDF's own outline and is persisted too.
  await page.click('#clear-outline-btn');
  await page.waitForFunction(
    () => document.querySelector('.outline-summary')?.textContent === '文档目录 · 6 个条目',
  );
  assert.equal(await page.locator('.outline-tree-generated').count(), 0);
  assert.equal(await page.locator('.outline-link').count(), 6);
  assert.equal((await page.locator('#generate-outline-label').textContent())?.trim(), '一键生成目录');
  assert.equal(await page.locator('#clear-outline-btn').isVisible(), false);
  await waitForHost(page, () => window.__host.generatedOutline === null);
  await waitForToast(page, '恢复内置目录');
  assert.deepEqual(errors, []);
  await context.close();
});

test('outline generation reports documents without usable text and leaves their state alone', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'plain.pdf', kind: 'light' });
  await page.click('#tab-outline');
  await page.waitForFunction(
    () => document.querySelector('#outline-panel .empty-title')?.textContent === '没有内置目录',
    null,
    { timeout: 8000 },
  );
  assert.equal(await page.isDisabled('#generate-outline-btn'), false);
  assert.ok((await page.locator('#outline-panel .empty-text').textContent()).includes('一键生成目录'));

  await page.click('#generate-outline-btn');
  await waitForToast(page, '未识别到可生成目录的文字');
  await page.waitForFunction(() => document.querySelector('#generate-outline-btn')?.disabled === false);
  assert.equal((await page.locator('#generate-outline-label').textContent())?.trim(), '一键生成目录');
  assert.equal(await page.locator('#outline-progress').isVisible(), false);
  assert.equal(await page.locator('.outline-summary-generated').count(), 0);
  assert.equal(await page.locator('#outline-panel .empty-title').textContent(), '没有内置目录');
  assert.equal(await page.evaluate(() => window.__host.generatedOutline), null);
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// 17 · Interface languages
// ---------------------------------------------------------------------------

test('language picker translates the reader into all five languages and persists', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { kind: 'dark' });
  assert.equal(await page.getAttribute('#app', 'data-language'), 'zh-CN');
  assert.equal(await page.getAttribute('#language-btn', 'aria-label'), '更改界面语言，当前：简体中文');

  await page.click('#language-btn');
  await page.waitForSelector('#language-menu:not([hidden])');
  assert.deepEqual(await page.locator('.language-option-name').allTextContents(), [
    '跟随系统',
    '简体中文',
    '繁體中文',
    'English',
    '한국어',
    '日本語',
  ]);
  assert.deepEqual(
    await page.locator('.language-option').evaluateAll((nodes) => nodes.map((node) => node.dataset.languageId)),
    ['auto', 'zh-CN', 'zh-TW', 'en', 'ko', 'ja'],
  );
  assert.equal(await page.getAttribute('.language-option[data-language-id="auto"]', 'aria-checked'), 'true');
  assert.equal(await page.getAttribute('.language-option[data-language-id="zh-CN"]', 'aria-checked'), 'false');
  assert.equal(
    (await page.locator('.language-option[data-language-id="auto"] .language-option-code').textContent()).trim(),
    '简体中文',
  );

  await page.click('.language-option[data-language-id="en"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'en');
  await page.waitForSelector('#language-menu', { state: 'hidden' });
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), 'Bookmarks');
  assert.equal((await page.locator('#tab-outline').innerText()).trim(), 'Contents');
  assert.equal((await page.locator('#zoom-label').textContent()).trim(), 'Fit width');
  assert.equal((await page.locator('#theme-label').textContent()).trim(), 'Follow VS Code');
  assert.equal(await page.getAttribute('#fullscreen-btn', 'aria-label'), 'Enter fullscreen (F)');
  assert.equal(await page.getAttribute('#sidebar-toggle', 'aria-label'), 'Collapse sidebar');
  assert.equal(await page.getAttribute('#page-input', 'aria-label'), 'Current page, 5 pages in total');
  assert.equal(await page.locator('#bookmarks-panel .empty-title').textContent(), 'No bookmarks yet');
  assert.ok((await page.locator('#bookmarks-panel .empty-text').textContent()).includes('press B'));
  assert.ok((await page.locator('.sidebar-footer').textContent()).includes('stay on this device'));
  assert.ok((await page.locator('#add-bookmark-btn').innerText()).includes('Bookmark this page'));
  assert.equal(await page.title(), '阅读示例.pdf · Honhsi PDF');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  assert.equal(await page.evaluate(() => document.querySelector('#app').dataset.sidebarTab), 'bookmarks');
  await waitForHost(page, () => window.__host.settings.language === 'en' && window.__host.settings.languageMode === 'en');
  await waitForToast(page, 'Interface language switched to English');

  // Popover menus use the new language too.
  await page.click('#theme-btn');
  await page.waitForSelector('#theme-menu:not([hidden])');
  assert.ok((await page.locator('.theme-option[data-theme-id="paper"] .theme-name').innerText()).includes('Paper'));
  assert.equal(
    (await page.locator('#theme-menu .popover-heading').innerText()).replace(/\s+/g, ' ').trim(),
    'Document theme Paper and ink',
  );
  await page.keyboard.press('Escape');
  await page.click('#zoom-menu-btn');
  await page.waitForSelector('#zoom-menu:not([hidden])');
  assert.deepEqual(await page.locator('.zoom-option-label').allTextContents(), ['Fit width', 'Fit page']);
  assert.ok((await page.locator('.zoom-menu .popover-hint').textContent()).includes('Hold Ctrl'));
  await page.keyboard.press('Escape');

  await page.click('#tab-outline');
  await page.waitForFunction(() => document.querySelectorAll('.outline-link').length === 6);
  assert.equal(await page.locator('.outline-summary').textContent(), 'Document outline · 6 entries');
  assert.equal((await page.locator('#generate-outline-label').textContent()).trim(), 'Generate contents');
  await page.click('#generate-outline-btn');
  await page.waitForSelector('.outline-summary-generated');
  assert.equal(
    await page.locator('.outline-summary').textContent(),
    'Generated contents · 5 entries · from heading sizes',
  );
  await waitForToast(page, 'Contents generated · 5 entries');

  // The choice is persisted by the host and restored on reload.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'en');
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), 'Bookmarks');
  assert.equal(await page.getAttribute('#fullscreen-btn', 'aria-label'), 'Enter fullscreen (F)');
  await page.click('#tab-outline');
  await page.waitForSelector('.outline-summary-generated');
  assert.equal(
    await page.locator('.outline-summary').textContent(),
    'Generated contents · 5 entries · from heading sizes',
  );

  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="ja"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'ja');
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), 'ブックマーク');
  assert.equal((await page.locator('#tab-outline').innerText()).trim(), '目次');
  assert.equal((await page.locator('#zoom-label').textContent()).trim(), '幅に合わせる');
  assert.equal((await page.locator('#theme-label').textContent()).trim(), 'VS Code に合わせる');
  assert.equal(await page.getAttribute('#fullscreen-btn', 'aria-label'), '全画面表示 (F)');
  assert.equal(await page.locator('.outline-summary').textContent(), '自動生成の目次 · 5 項目 · 見出しから認識');
  assert.equal((await page.locator('#generate-outline-label').textContent()).trim(), '目次を再生成');
  assert.equal((await page.locator('#clear-outline-btn').textContent()).trim(), '組み込み目次に戻す');

  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="ko"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'ko');
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), '책갈피');
  assert.equal((await page.locator('#tab-outline').innerText()).trim(), '목차');
  assert.equal((await page.locator('#zoom-label').textContent()).trim(), '너비에 맞추기');
  assert.equal((await page.locator('#theme-label').textContent()).trim(), 'VS Code 따르기');
  assert.equal(await page.locator('.outline-summary').textContent(), '스마트 생성 목차 · 5개 항목 · 제목 기준 인식');
  assert.equal((await page.locator('#generate-outline-label').textContent()).trim(), '목차 다시 생성');

  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="zh-TW"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'zh-TW');
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), '書籤');
  assert.equal((await page.locator('#tab-outline').innerText()).trim(), '目錄');
  assert.equal((await page.locator('#zoom-label').textContent()).trim(), '適合寬度');
  assert.equal((await page.locator('#theme-label').textContent()).trim(), '跟隨 VS Code');
  assert.equal(await page.locator('.outline-summary').textContent(), '智慧產生目錄 · 5 個項目 · 依標題辨識');
  assert.equal((await page.locator('#clear-outline-btn').textContent()).trim(), '還原內建目錄');

  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="zh-CN"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'zh-CN');
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), '书签');
  assert.equal((await page.locator('#zoom-label').textContent()).trim(), '适合宽度');
  assert.equal(await page.locator('.outline-summary').textContent(), '智能生成目录 · 5 个条目 · 按标题识别');
  assert.equal((await page.locator('#clear-outline-btn').textContent()).trim(), '恢复内置目录');
  await waitForHost(page, () => window.__host.settings.languageMode === 'zh-CN');

  // "Follow system" returns to the system language and is persisted as the mode.
  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="auto"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'zh-CN');
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), '书签');
  await waitForHost(page, () => window.__host.settings.languageMode === 'auto' && window.__host.settings.language === 'zh-CN');
  await page.click('#language-btn');
  assert.equal(await page.getAttribute('.language-option[data-language-id="auto"]', 'aria-checked'), 'true');
  assert.equal(await page.getAttribute('.language-option[data-language-id="zh-CN"]', 'aria-checked'), 'false');
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  await context.close();
});

test('defaults to the current system language when no preference is saved', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const cases = [
    { systemLanguage: 'zh-CN', expected: 'zh-CN', tab: '书签', zoom: '适合宽度', native: '简体中文' },
    { systemLanguage: 'zh-TW', expected: 'zh-TW', tab: '書籤', zoom: '適合寬度', native: '繁體中文' },
    { systemLanguage: 'en-US', expected: 'en', tab: 'Bookmarks', zoom: 'Fit width', native: 'English' },
    { systemLanguage: 'ko-KR', expected: 'ko', tab: '책갈피', zoom: '너비에 맞추기', native: '한국어' },
    { systemLanguage: 'ja-JP', expected: 'ja', tab: 'ブックマーク', zoom: '幅に合わせる', native: '日本語' },
    { systemLanguage: 'fr-FR', expected: 'en', tab: 'Bookmarks', zoom: 'Fit width', native: 'English' },
    { systemLanguage: 'zh_Hant_HK', expected: 'zh-TW', tab: '書籤', zoom: '適合寬度', native: '繁體中文' },
  ];
  for (const item of cases) {
    const { page, errors } = await openReader(context, {
      kind: 'dark',
      systemLanguage: item.systemLanguage,
    });
    assert.equal(await page.getAttribute('#app', 'data-language'), item.expected, item.systemLanguage);
    assert.equal(await page.evaluate(() => document.documentElement.lang), item.expected);
    assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), item.tab);
    assert.equal((await page.locator('#zoom-label').textContent()).trim(), item.zoom);
    assert.ok((await page.getAttribute('#language-btn', 'aria-label')).includes(item.native));
    await page.click('#language-btn');
    await page.waitForSelector('#language-menu:not([hidden])');
    assert.equal(await page.getAttribute('.language-option[data-language-id="auto"]', 'aria-checked'), 'true');
    assert.equal(
      (await page.locator('.language-option[data-language-id="auto"] .language-option-code').textContent()).trim(),
      item.native,
    );
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    await page.close();
  }

  // Choosing a language pins it; choosing "Follow system" returns to the system language.
  const { page, errors } = await openReader(context, { kind: 'dark', systemLanguage: 'ko-KR' });
  assert.equal(await page.getAttribute('#app', 'data-language'), 'ko');
  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="en"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'en');
  await waitForHost(
    page,
    () => window.__host.settings.languageMode === 'en' && window.__host.settings.language === 'en',
  );
  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="auto"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'ko');
  await waitForHost(
    page,
    () => window.__host.settings.languageMode === 'auto' && window.__host.settings.language === 'ko',
  );
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), '책갈피');

  // Reloading while in auto mode keeps resolving the system language.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReady(page);
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'ko');
  assert.equal((await page.locator('#tab-bookmarks').innerText()).trim(), '책갈피');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// PDF editing (highlight, ink, multilingual text)
// ---------------------------------------------------------------------------

test('PDF editing: editor panel and its controls are localized in all five languages', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });
  await page.click('#tab-edit');
  await page.waitForSelector('#edit-panel:not([hidden])');
  assert.equal(await page.getAttribute('#tab-edit', 'aria-selected'), 'true');
  assert.equal(await page.getAttribute('#app', 'data-sidebar-tab'), 'edit');
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-editor-control="tool-highlight"]');
    return button instanceof HTMLButtonElement && !button.disabled;
  });

  const expectations = [
    {
      lang: 'zh-CN',
      tab: '编辑',
      tools: ['浏览', '高亮', '画笔', '文本', '批注'],
      save: '保存',
      empty: '还没有编辑',
    },
    {
      lang: 'zh-TW',
      tab: '編輯',
      tools: ['瀏覽', '螢光標記', '畫筆', '文字', '批註'],
      save: '儲存',
      empty: '還沒有編輯',
    },
    {
      lang: 'en',
      tab: 'Edit',
      tools: ['Browse', 'Highlight', 'Draw', 'Text', 'Comment'],
      save: 'Save',
      empty: 'No edits yet',
    },
    {
      lang: 'ko',
      tab: '편집',
      tools: ['둘러보기', '형광펜', '그리기', '텍스트', '주석'],
      save: '저장',
      empty: '아직 편집이 없습니다',
    },
    {
      lang: 'ja',
      tab: '編集',
      tools: ['閲覧', 'ハイライト', 'ペン', 'テキスト', 'コメント'],
      save: '保存',
      empty: 'まだ編集はありません',
    },
  ];

  for (const expected of expectations) {
    if (expected.lang !== 'zh-CN') {
      await page.click('#language-btn');
      await page.click(`.language-option[data-language-id="${expected.lang}"]`);
      await page.waitForFunction(
        (language) => document.querySelector('#app')?.dataset.language === language,
        expected.lang,
      );
    }
    assert.equal((await page.locator('#tab-edit').innerText()).trim(), expected.tab, expected.lang);
    assert.deepEqual(
      await page.locator('.editor-tool .editor-tool-label').allTextContents(),
      expected.tools,
      expected.lang,
    );
    assert.equal(
      (await page.locator('.editor-save .editor-action-label').innerText()).trim(),
      expected.save,
      expected.lang,
    );
    assert.equal((await page.locator('.editor-empty-title').innerText()).trim(), expected.empty, expected.lang);
    assert.ok((await page.locator('.editor-intro').innerText()).trim().length > 0, expected.lang);
    assert.ok((await page.locator('.editor-hint').innerText()).trim().length > 0, expected.lang);
  }

  // The active tool options, composer and toast strings follow the same language.
  await page.click('#language-btn');
  await page.click('.language-option[data-language-id="en"]');
  await page.waitForFunction(() => document.querySelector('#app')?.dataset.language === 'en');
  await page.click('[data-editor-control="tool-text"]');
  assert.equal((await page.locator('.editor-option-label').first().innerText()).trim(), 'Color');
  assert.equal((await page.locator('.editor-option-label').nth(1).innerText()).trim(), 'Font');
  assert.equal((await page.locator('.editor-option-label').nth(2).innerText()).trim(), 'Font size');
  const fontOptions = await page
    .locator('[data-editor-control="font-family"] option')
    .evaluateAll((options) => options.map((option) => ({ value: option.value, label: option.textContent })));
  assert.equal(fontOptions[0].value, 'builtin');
  assert.equal(fontOptions[0].label, 'Built-in Noto Sans');
  assert.ok(fontOptions.some((option) => option.value === 'Microsoft YaHei'), JSON.stringify(fontOptions));
  const fontInput = page.locator('[data-editor-control="font-family"]');
  assert.equal(await fontInput.inputValue(), 'builtin');
  const sizeInput = page.locator('[data-editor-control="font-size"]');
  assert.equal(await sizeInput.getAttribute('min'), '1');
  assert.equal(await sizeInput.getAttribute('max'), '100');
  assert.equal(await sizeInput.getAttribute('list'), null);
  assert.equal(await sizeInput.inputValue(), '16');
  const box = await page.locator('.pdf-page[data-page="1"]').boundingBox();
  await page.mouse.click(box.x + 150, box.y + 360);
  await page.waitForSelector('.text-composer');
  assert.equal(await page.locator('.text-composer-input').getAttribute('placeholder'), 'Type text to add to the PDF…');
  assert.equal((await page.locator('.text-composer-add').innerText()).trim(), 'Add text');
  assert.equal((await page.locator('.text-composer-cancel').innerText()).trim(), 'Cancel');
  await page.locator('.text-composer-cancel').click();
  await page.click('[data-editor-control="tool-comment"]');
  await page.mouse.click(box.x + 150, box.y + 360);
  await page.waitForSelector('.text-composer-comment');
  assert.equal(await page.locator('.text-composer-input').getAttribute('placeholder'), 'Write a comment…');
  assert.equal((await page.locator('.text-composer-add').innerText()).trim(), 'Add comment');
  await page.locator('.text-composer-cancel').click();
  assert.deepEqual(errors, []);
  await context.close();
});

test('PDF editing: highlight and ink drafts support undo, redo, delete, clear and zoom', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });
  await page.click('#tab-edit');
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-editor-control="tool-highlight"]');
    return button instanceof HTMLButtonElement && !button.disabled;
  });

  const pageBox = await page.locator('.pdf-page[data-page="1"]').boundingBox();
  const firstSpan = page
    .locator('.pdf-page[data-page="1"] .textLayer span', { hasText: 'Open project website' })
    .first();
  const secondSpan = page
    .locator('.pdf-page[data-page="1"] .textLayer span', { hasText: 'Email the reader team' })
    .first();
  const firstSpanBox = await firstSpan.boundingBox();
  const secondSpanBox = await secondSpan.boundingBox();
  await page.click('[data-editor-control="tool-highlight"]');
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'highlight');
  assert.equal(
    await page.locator('.pdf-page[data-page="1"]').evaluate((node) => getComputedStyle(node).cursor),
    'text',
  );
  assert.equal(
    await firstSpan.evaluate((node) => getComputedStyle(node).cursor),
    'text',
  );
  await page.mouse.move(firstSpanBox.x + 1, firstSpanBox.y + firstSpanBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    secondSpanBox.x + secondSpanBox.width - 1,
    secondSpanBox.y + secondSpanBox.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
  await page.waitForFunction(() => window.__host.edits.length === 1);
  const highlight = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(highlight.type, 'highlight');
  assert.equal(highlight.page, 1);
  assert.equal(highlight.color, 'yellow');
  assert.ok(Array.isArray(highlight.rects) && highlight.rects.length >= 2, JSON.stringify(highlight));
  for (const rect of highlight.rects) {
    assert.ok(rect.width > 10 && rect.height > 4, JSON.stringify(rect));
    assert.ok(rect.x > 0 && rect.y > 0 && rect.x + rect.width <= 612, JSON.stringify(rect));
  }
  const highlightOverlays = page.locator('.pdf-page[data-page="1"] .editLayer .edit-highlight');
  assert.equal(await highlightOverlays.count(), highlight.rects.length);
  const highlightBox = await highlightOverlays.first().boundingBox();
  assert.ok(Math.abs(highlightBox.x - firstSpanBox.x) <= 3, JSON.stringify({ highlightBox, firstSpanBox }));
  assert.ok(Math.abs(highlightBox.width - firstSpanBox.width) <= 4, JSON.stringify({ highlightBox, firstSpanBox }));
  assert.ok(highlightBox.height > 4 && highlightBox.width > 50, JSON.stringify(highlightBox));
  assert.equal(await page.locator('.editor-edit').count(), 1);
  assert.equal((await page.locator('#edit-count').innerText()).trim(), '1');
  assert.equal(await page.locator('#edit-count').isVisible(), true);

  // Selecting the same text again must not add a duplicate highlight or darken it twice.
  await page.mouse.move(firstSpanBox.x + 1, firstSpanBox.y + firstSpanBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    secondSpanBox.x + secondSpanBox.width - 1,
    secondSpanBox.y + secondSpanBox.height / 2,
    { steps: 12 },
  );
  await page.mouse.up();
  await page.waitForTimeout(180);
  assert.equal(await page.evaluate(() => window.__host.edits.length), 1);
  assert.equal(await page.locator('.editor-edit').count(), 1);
  assert.equal(await highlightOverlays.count(), highlight.rects.length);
  assert.deepEqual(await page.evaluate(() => window.__host.edits[0].rects), highlight.rects);

  // Ink with a non-default color and thickness.
  await page.click('[data-editor-control="tool-ink"]');
  const inkCursor = await page
    .locator('.pdf-page[data-page="1"]')
    .evaluate((node) => getComputedStyle(node).cursor);
  assert.ok(inkCursor.includes('data:image/svg+xml'), inkCursor);
  await page.click('[data-editor-action="color"][data-editor-palette="ink"][data-editor-value="blue"]');
  await page.click('[data-editor-control="ink-width-6"]');
  const points = [
    [pageBox.x + 90, pageBox.y + 300],
    [pageBox.x + 140, pageBox.y + 340],
    [pageBox.x + 190, pageBox.y + 300],
    [pageBox.x + 240, pageBox.y + 350],
  ];
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  for (const point of points.slice(1)) {
    await page.mouse.move(point[0], point[1], { steps: 5 });
  }
  await page.mouse.up();
  await page.waitForFunction(() => window.__host.edits.length === 2);
  const ink = await page.evaluate(() => window.__host.edits[1]);
  assert.equal(ink.type, 'ink');
  assert.equal(ink.page, 1);
  assert.equal(ink.color, 'blue');
  assert.equal(ink.width, 6);
  assert.ok(ink.points.length > 4, JSON.stringify(ink));
  const inkPath = await page.locator('.pdf-page[data-page="1"] .editLayer .edit-ink-layer path').evaluate((node) => ({
    stroke: node.getAttribute('stroke'),
    d: node.getAttribute('d'),
    width: Number(node.getAttribute('stroke-width')),
  }));
  assert.equal(inkPath.stroke, '#1971c2');
  assert.ok(inkPath.d.startsWith('M '), inkPath.d);
  assert.ok(inkPath.width > 0, JSON.stringify(inkPath));
  assert.equal(await page.locator('.editor-edit').count(), 2);

  await page.click('[data-editor-control="undo"]');
  await page.waitForFunction(() => window.__host.edits.length === 1);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-ink-layer').count(), 0);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-highlight').count(), highlight.rects.length);
  await page.click('[data-editor-control="redo"]');
  await page.waitForFunction(() => window.__host.edits.length === 2);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-ink-layer path').count(), 1);

  await page.locator('.editor-edit-delete').last().click();
  await page.waitForFunction(() => window.__host.edits.length === 1 && window.__host.edits[0].type === 'highlight');
  await page.click('.toast-action');
  await page.waitForFunction(() => window.__host.edits.length === 2);
  assert.equal(await page.locator('.editor-edit').count(), 2);

  await page.click('[data-editor-control="clear"]');
  await page.waitForFunction(() => window.__host.edits.length === 0);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer').count(), 0);
  assert.equal((await page.locator('#edit-count').innerText()).trim(), '0');
  assert.equal(await page.locator('#edit-count').isVisible(), false);
  await page.click('[data-editor-control="undo"]');
  await page.waitForFunction(() => window.__host.edits.length === 2);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-highlight').count(), highlight.rects.length);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-ink-layer path').count(), 1);

  // Overlays stay aligned with the page when zooming.
  const zoomBefore = await page.evaluate(() => {
    const pageEl = document.querySelector('.pdf-page[data-page="1"]');
    return pageEl.getBoundingClientRect().width;
  });
  await page.click('#zoom-menu-btn');
  await page.locator('.zoom-chip[data-zoom-percent="200"]').click();
  await page.waitForFunction(() => document.querySelector('#zoom-label')?.textContent === '200%');
  await waitForReady(page, 1);
  const zoomed = await page.evaluate(() => {
    const pageEl = document.querySelector('.pdf-page[data-page="1"]');
    const highlight = pageEl.querySelector('.editLayer .edit-highlight');
    return {
      pageWidth: pageEl.getBoundingClientRect().width,
      highlightWidth: highlight?.getBoundingClientRect().width ?? 0,
      highlights: pageEl.querySelectorAll('.editLayer .edit-highlight').length,
      inkPaths: pageEl.querySelectorAll('.editLayer .edit-ink-layer path').length,
    };
  });
  assert.ok(zoomed.pageWidth > zoomBefore * 1.2, JSON.stringify({ zoomBefore, zoomed }));
  assert.ok(
    Math.abs(zoomed.highlightWidth / zoomed.pageWidth - highlight.rects[0].width / 612) < 0.002,
    JSON.stringify({ zoomed, highlight }),
  );
  assert.equal(zoomed.highlights, highlight.rects.length);
  assert.equal(zoomed.inkPaths, 1);

  // Leaving the editor tab returns the page to normal reading/click mode.
  await page.click('#tab-outline');
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'select');
  await page.click('#tab-edit');
  assert.equal(await page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-editor-tool'), 'select');
  assert.deepEqual(errors, []);
  await context.close();
});

test('PDF editing: multilingual text drafts, keyboard shortcuts and font previews work', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });
  await page.click('#tab-edit');
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-editor-control="tool-text"]');
    return button instanceof HTMLButtonElement && !button.disabled;
  });
  await page.click('[data-editor-control="tool-text"]');
  await page.locator('[data-editor-control="font-family"]').selectOption('Microsoft YaHei');
  const initialSizeInput = page.locator('[data-editor-control="font-size"]');
  await initialSizeInput.fill('150');
  await initialSizeInput.press('Tab');
  assert.equal(await initialSizeInput.inputValue(), '100');
  await initialSizeInput.fill('0');
  await initialSizeInput.press('Tab');
  assert.equal(await initialSizeInput.inputValue(), '1');
  await initialSizeInput.fill('20');
  await initialSizeInput.press('Tab');
  assert.equal(await initialSizeInput.inputValue(), '20');
  await page.click('[data-editor-action="color"][data-editor-palette="text"][data-editor-value="blue"]');
  const pageBox = await page.locator('.pdf-page[data-page="1"]').boundingBox();
  await page.mouse.click(pageBox.x + 130, pageBox.y + 360);
  await page.waitForSelector('.text-composer');
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains('text-composer-input')),
    true,
  );
  const sample = 'Hello 世界\n日本語のテスト\n한국어 편집\n繁體中文';
  const composerInput = page.locator('.text-composer-input');
  await composerInput.fill('Hi');
  const shortComposer = await page.locator('.text-composer').boundingBox();
  await composerInput.fill('A much longer line with 世界 and 한국어');
  const longComposer = await page.locator('.text-composer').boundingBox();
  assert.ok(longComposer.width > shortComposer.width + 30, JSON.stringify({ shortComposer, longComposer }));
  await composerInput.fill(sample);
  await page.click('.text-composer-add');
  await page.waitForFunction(() => window.__host.edits.length === 1);
  const edit = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(edit.type, 'text');
  assert.equal(edit.page, 1);
  assert.equal(edit.text, sample);
  assert.equal(edit.fontSize, 20);
  assert.equal(edit.fontFamily, 'Microsoft YaHei');
  assert.equal(edit.color, 'blue');
  assert.ok(edit.width > 80 && edit.width < 280, JSON.stringify(edit));
  assert.equal(await page.locator('.text-composer').count(), 0);
  const overlay = page.locator('.pdf-page[data-page="1"] .editLayer .edit-text');
  assert.equal(await overlay.count(), 1);
  assert.equal(await overlay.textContent(), sample);
  const overlayBox = await overlay.boundingBox();
  const firstPageBox = await page.locator('.pdf-page[data-page="1"]').boundingBox();
  assert.ok(
    Math.abs(overlayBox.width - (edit.width / 612) * firstPageBox.width) <= 2,
    JSON.stringify({ overlayBox, edit, firstPageBox }),
  );
  const overlayStyle = await overlay.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      color: style.color,
      fontSize: Number.parseFloat(style.fontSize),
      fontFamily: style.fontFamily,
      backgroundColor: style.backgroundColor,
      boxShadow: style.boxShadow,
    };
  });
  assert.equal(overlayStyle.color, 'rgb(25, 113, 194)');
  assert.ok(overlayStyle.fontFamily.includes('Microsoft YaHei'), overlayStyle.fontFamily);
  assert.equal(overlayStyle.backgroundColor, 'rgba(0, 0, 0, 0)');
  assert.equal(overlayStyle.boxShadow, 'none');
  assert.ok(overlayStyle.fontSize > 20, JSON.stringify(overlayStyle));

  // The bundled SC/KR fonts are available to the preview so CJK, kana and Hangul render.
  const fontStatus = await page.evaluate(async () => {
    await document.fonts.load('20px "Honhsi Noto Sans SC"', '世界日本語繁體');
    await document.fonts.load('20px "Honhsi Noto Sans KR"', '한국어 편집');
    await document.fonts.ready;
    return {
      sc: document.fonts.check('20px "Honhsi Noto Sans SC"', '世界日本語繁體'),
      kr: document.fonts.check('20px "Honhsi Noto Sans KR"', '한국어 편집'),
      faces: [...document.fonts].filter((face) => face.family.includes('Honhsi')).map((face) => face.status),
    };
  });
  assert.equal(fontStatus.sc, true, JSON.stringify(fontStatus));
  assert.equal(fontStatus.kr, true, JSON.stringify(fontStatus));
  assert.ok(fontStatus.faces.length >= 2, JSON.stringify(fontStatus));

  // Ctrl+Enter commits the composer; Escape discards it.
  await page.mouse.click(pageBox.x + 430, pageBox.y + 480);
  await page.waitForSelector('.text-composer');
  await page.locator('.text-composer-input').fill('Second note');
  await page.locator('.text-composer-input').press('Control+Enter');
  await page.waitForFunction(() => window.__host.edits.length === 2);
  const secondEdit = await page.evaluate(() => window.__host.edits[1]);
  assert.equal(secondEdit.text, 'Second note');
  assert.ok(secondEdit.width < edit.width, JSON.stringify({ secondEdit, firstEdit: edit }));
  assert.ok(secondEdit.width < 140, JSON.stringify(secondEdit));
  await page.mouse.click(pageBox.x + 130, pageBox.y + 600);
  await page.waitForSelector('.text-composer');
  await page.locator('.text-composer-input').fill('Discard me');
  await page.locator('.text-composer-input').press('Escape');
  await page.waitForFunction(() => !document.querySelector('.text-composer'));
  assert.equal(await page.evaluate(() => window.__host.edits.length), 2);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-text').count(), 2);

  // Toolbar delete removes a text edit from the list and the page.
  await page.locator('.editor-edit-delete').last().click();
  await page.waitForFunction(() => window.__host.edits.length === 1);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-text').count(), 1);

  // Browse mode can drag a placed text box with the left mouse button; one undo reverts the drag.
  await page.click('[data-editor-control="tool-select"]');
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'select');
  const textOverlay = page.locator('.pdf-page[data-page="1"] .editLayer .edit-text');
  const beforeDragBox = await textOverlay.boundingBox();
  const beforeDrag = await page.evaluate(() => window.__host.edits[0]);
  await page.mouse.move(beforeDragBox.x + 14, beforeDragBox.y + 14);
  await page.mouse.down();
  await page.mouse.move(beforeDragBox.x + 74, beforeDragBox.y + 54, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(
    (original) => Math.abs(window.__host.edits[0].x - original.x) > 1 || Math.abs(window.__host.edits[0].y - original.y) > 1,
    beforeDrag,
  );
  const dragged = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(dragged.type, 'text');
  assert.equal(dragged.text, beforeDrag.text);
  assert.equal(dragged.width, beforeDrag.width);
  assert.ok(dragged.x > beforeDrag.x + 20, JSON.stringify({ beforeDrag, dragged }));
  assert.ok(dragged.y < beforeDrag.y - 10, JSON.stringify({ beforeDrag, dragged }));
  const afterDragBox = await textOverlay.boundingBox();
  assert.ok(afterDragBox.x > beforeDragBox.x + 25, JSON.stringify({ beforeDragBox, afterDragBox }));
  assert.ok(afterDragBox.y > beforeDragBox.y + 15, JSON.stringify({ beforeDragBox, afterDragBox }));
  assert.equal(await page.locator('.text-composer').count(), 0);

  await page.click('[data-editor-control="undo"]');
  await page.waitForFunction(
    (original) => {
      const edit = window.__host.edits[0];
      return edit && Math.abs(edit.x - original.x) < 0.05 && Math.abs(edit.y - original.y) < 0.05;
    },
    beforeDrag,
  );
  const restoredBox = await textOverlay.boundingBox();
  assert.ok(Math.abs(restoredBox.x - beforeDragBox.x) <= 1 && Math.abs(restoredBox.y - beforeDragBox.y) <= 1);
  await page.click('[data-editor-control="redo"]');
  await page.waitForFunction(
    (target) => window.__host.edits[0] && Math.abs(window.__host.edits[0].x - target.x) < 0.05,
    dragged,
  );

  // Double-clicking the text box in Browse opens an editor prefilled with its content.
  await textOverlay.dblclick();
  await page.waitForSelector('.text-composer');
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'text');
  assert.equal(await page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-editor-tool'), 'text');
  assert.equal(await page.locator('[data-editor-control="font-family"]').inputValue(), 'Microsoft YaHei');
  assert.equal(await page.locator('[data-editor-control="font-size"]').inputValue(), '20');
  const editTextInput = page.locator('.text-composer-input');
  assert.equal(await editTextInput.inputValue(), sample);
  assert.equal(await editTextInput.getAttribute('aria-label'), '编辑文本');
  assert.equal((await page.locator('.text-composer-add').innerText()).trim(), '保存修改');
  await page.locator('[data-editor-control="font-family"]').selectOption('SimSun');
  const editedSizeInput = page.locator('[data-editor-control="font-size"]');
  await editedSizeInput.fill('28');
  await editedSizeInput.press('Tab');
  assert.equal(await editedSizeInput.inputValue(), '28');
  const editedText = '编辑后的文字\nEdited note 한국어';
  await editTextInput.fill(editedText);
  await page.click('.text-composer-add');
  await page.waitForFunction((expected) => window.__host.edits[0]?.text === expected, editedText);
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'select');
  assert.equal(await page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-editor-tool'), 'select');
  assert.equal(await page.evaluate(() => window.__host.edits.length), 1);
  const edited = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(edited.id, dragged.id);
  assert.equal(edited.x, dragged.x);
  assert.equal(edited.y, dragged.y);
  assert.equal(edited.color, dragged.color);
  assert.equal(edited.fontFamily, 'SimSun');
  assert.equal(edited.fontSize, 28);
  assert.equal(await textOverlay.textContent(), editedText);
  assert.ok(
    (await textOverlay.evaluate((node) => getComputedStyle(node).fontFamily)).includes('SimSun'),
  );

  // Inserted text can be selected with the Highlight tool like original PDF text.
  const firstLineRect = await textOverlay.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const textNode = walker.nextNode();
    if (!textNode) {
      return null;
    }
    const value = textNode.textContent || '';
    const newline = value.indexOf('\n');
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, newline >= 0 ? newline : value.length);
    const rect = Array.from(range.getClientRects()).find((item) => item.width > 1 && item.height > 1);
    return rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null;
  });
  assert.ok(firstLineRect, 'expected a selectable first line in the inserted text');
  await page.click('[data-editor-control="tool-highlight"]');
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'highlight');
  assert.equal(
    await textOverlay.evaluate((node) => getComputedStyle(node).cursor),
    'text',
  );
  const insertedLineCenterY = (firstLineRect.top + firstLineRect.bottom) / 2;
  await page.mouse.move(firstLineRect.left + 1, insertedLineCenterY);
  await page.mouse.down();
  await page.mouse.move(firstLineRect.right - 1, insertedLineCenterY, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__host.edits.length === 2);
  const textHighlight = await page.evaluate(() => window.__host.edits[1]);
  assert.equal(textHighlight.type, 'highlight');
  assert.equal(textHighlight.page, 1);
  assert.equal(textHighlight.color, 'yellow');
  assert.ok(textHighlight.rects.length >= 1, JSON.stringify(textHighlight));
  assert.equal(
    await page.locator('.editLayer .edit-highlight').count(),
    textHighlight.rects.length,
  );
  assert.equal(await page.locator('.editLayer .edit-text').textContent(), editedText);
  assert.deepEqual(errors, []);
  await context.close();
});

test('PDF editing: saved records persist, reload and can still be deleted', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });
  await page.click('#tab-edit');
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-editor-control="tool-highlight"]');
    return button instanceof HTMLButtonElement && !button.disabled;
  });
  await page.click('[data-editor-control="tool-highlight"]');
  const pageBox = await page.locator('.pdf-page[data-page="1"]').boundingBox();
  const selectable = page
    .locator('.pdf-page[data-page="1"] .textLayer span', { hasText: 'Open project website' })
    .first();
  const selectableBox = await selectable.boundingBox();
  await page.mouse.move(selectableBox.x + 1, selectableBox.y + selectableBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(selectableBox.x + selectableBox.width - 1, selectableBox.y + selectableBox.height / 2, {
    steps: 6,
  });
  await page.mouse.up();
  await page.waitForFunction(() => window.__host.edits.length === 1);
  const firstEdit = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(firstEdit.type, 'highlight');
  assert.ok(firstEdit.rects.length >= 1, JSON.stringify(firstEdit));

  // Saving keeps the record list, overlays and edit history available.
  await page.click('[data-editor-control="save"]');
  await page.waitForFunction(() => window.__host.saveRequests === 1);
  await page.waitForFunction(() => window.__host.savedEdits.length === 1);
  assert.equal(await page.evaluate(() => window.__host.savedEdits[0].type), 'highlight');
  assert.deepEqual(await page.evaluate(() => window.__host.savedEdits[0].rects), firstEdit.rects);
  assert.equal(await page.evaluate(() => window.__host.edits.length), 1);
  assert.equal(await page.locator('.editor-edit').count(), 1);
  assert.equal(await page.locator('#edit-count').innerText(), '1');
  assert.equal(await page.locator('.editLayer .edit-highlight').count(), firstEdit.rects.length);
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'highlight');
  await page.waitForFunction(() => document.querySelector('.toast-message')?.textContent?.includes('PDF 编辑已保存'));

  // Adding another edit after saving keeps the earlier saved record too.
  await page.click('[data-editor-control="tool-ink"]');
  await page.mouse.move(pageBox.x + 100, pageBox.y + 300);
  await page.mouse.down();
  await page.mouse.move(pageBox.x + 200, pageBox.y + 350, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => window.__host.edits.length === 2);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.__host.saveRequests === 2);
  await page.waitForFunction(() => window.__host.savedEdits.length === 2);
  assert.deepEqual(
    await page.evaluate(() => window.__host.savedEdits.map((edit) => edit.type)),
    ['highlight', 'ink'],
  );
  assert.equal(await page.evaluate(() => window.__host.edits.length), 2);
  assert.equal(await page.locator('.editor-edit').count(), 2);
  assert.equal(await page.locator('.editLayer .edit-highlight').count(), firstEdit.rects.length);
  assert.equal(await page.locator('.editLayer .edit-ink-layer path').count(), 1);

  // Reopening the mock document restores saved records from storage.
  await page.reload();
  await waitForReady(page, 1);
  await page.click('#tab-edit');
  await page.waitForFunction(() => window.__host.edits.length === 2);
  await page.waitForFunction(() => document.querySelectorAll('.editor-edit').length === 2);
  assert.equal(await page.locator('.editor-edit').count(), 2);
  assert.equal(await page.locator('.editLayer .edit-highlight').count(), firstEdit.rects.length);
  assert.equal(await page.locator('.editLayer .edit-ink-layer path').count(), 1);

  // A saved highlight can be deleted and the next save writes the reduced record set.
  await page.locator('.editor-edit-delete').first().click();
  await page.waitForFunction(() => window.__host.edits.length === 1 && window.__host.edits[0].type === 'ink');
  assert.equal(await page.locator('.editor-edit').count(), 1);
  assert.equal(await page.locator('.editLayer .edit-highlight').count(), 0);
  assert.equal(await page.locator('.editLayer .edit-ink-layer path').count(), 1);
  await page.click('[data-editor-control="save"]');
  await page.waitForFunction(() => window.__host.saveRequests === 1);
  await page.waitForFunction(() => window.__host.savedEdits.length === 1);
  assert.equal(await page.evaluate(() => window.__host.savedEdits[0].type), 'ink');
  assert.equal(await page.evaluate(() => window.__host.edits.length), 1);
  assert.equal(await page.locator('.editor-edit').count(), 1);

  await page.reload();
  await waitForReady(page, 1);
  await page.click('#tab-edit');
  await page.waitForFunction(() => window.__host.edits.length === 1);
  await page.waitForFunction(() => document.querySelectorAll('.editor-edit').length === 1);
  assert.equal(await page.evaluate(() => window.__host.edits[0].type), 'ink');
  assert.equal(await page.locator('.editLayer .edit-highlight').count(), 0);
  assert.equal(await page.locator('.editLayer .edit-ink-layer path').count(), 1);

  // Deleting the final saved record and saving clears the stored record list as well.
  await page.locator('.editor-edit-delete').first().click();
  await page.waitForFunction(() => window.__host.edits.length === 0);
  assert.equal(await page.locator('.editor-edit').count(), 0);
  assert.equal(await page.locator('.editLayer').count(), 0);
  await page.click('[data-editor-control="save"]');
  await page.waitForFunction(() => window.__host.saveRequests === 1);
  await page.waitForFunction(() => window.__host.savedEdits.length === 0);
  await page.reload();
  await waitForReady(page, 1);
  await page.click('#tab-edit');
  await page.waitForFunction(() => window.__host.edits.length === 0);
  assert.equal(await page.locator('.editor-edit').count(), 0);
  assert.equal(await page.locator('.editLayer').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('PDF editing: comment icons drag in Browse, show content on hover and edit on double-click', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const { page, errors } = await openReader(context, { file: 'links.pdf', kind: 'dark' });
  await page.click('#tab-edit');
  await page.waitForFunction(() => {
    const button = document.querySelector('[data-editor-control="tool-comment"]');
    return button instanceof HTMLButtonElement && !button.disabled;
  });
  await page.click('[data-editor-control="tool-comment"]');
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'comment');
  assert.equal(await page.locator('[data-editor-action="color"][data-editor-palette="comment"]').count(), 4);
  const pageBox = await page.locator('.pdf-page[data-page="1"]').boundingBox();
  const firstClick = { x: pageBox.x + 110, y: pageBox.y + 370 };
  await page.mouse.click(firstClick.x, firstClick.y);
  await page.waitForSelector('.text-composer-comment');
  const composer = page.locator('.text-composer-comment');
  const composerInput = composer.locator('.text-composer-input');
  assert.equal(await composerInput.inputValue(), '');
  await composerInput.fill('Hi');
  const shortComposer = await composer.boundingBox();
  await composerInput.fill('A much longer comment line with 世界 and 한국어');
  const longComposer = await composer.boundingBox();
  assert.ok(longComposer.width > shortComposer.width + 30, JSON.stringify({ shortComposer, longComposer }));

  const originalText = '请检查这一节。\nPlease review 한글 메모';
  await composerInput.fill(originalText);
  await page.click('.text-composer-add');
  await page.waitForFunction(() => window.__host.edits.length === 1);
  const comment = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(comment.type, 'comment');
  assert.equal(comment.page, 1);
  assert.equal(comment.color, 'yellow');
  assert.equal(comment.fontSize, 12);
  assert.equal(comment.text, originalText);
  assert.ok(comment.width >= 60 && comment.width <= 240, JSON.stringify(comment));
  assert.equal(await page.locator('.text-composer').count(), 0);

  const markers = page.locator('.pdf-page[data-page="1"] .editLayer .edit-comment-marker');
  assert.equal(await markers.count(), 1);
  assert.equal(await page.locator('.pdf-page[data-page="1"] .editLayer .edit-comment').count(), 0);
  const markerBox = await markers.first().boundingBox();
  assert.ok(Math.abs(markerBox.x - firstClick.x) <= 2, JSON.stringify({ markerBox, firstClick }));
  assert.ok(Math.abs(markerBox.y - firstClick.y) <= 2, JSON.stringify({ markerBox, firstClick }));
  const expectedIconSize = (14 / 612) * pageBox.width;
  assert.ok(Math.abs(markerBox.width - expectedIconSize) <= 1, JSON.stringify({ markerBox, expectedIconSize }));
  assert.ok(Math.abs(markerBox.height - expectedIconSize) <= 1, JSON.stringify({ markerBox, expectedIconSize }));
  assert.equal(
    await markers.first().evaluate((node) => getComputedStyle(node).backgroundColor),
    'rgb(255, 212, 59)',
  );

  // Hover shows the full multi-line note in a tooltip, and leaving hides it again.
  await markers.first().hover();
  await page.waitForSelector('.comment-tooltip:not([hidden])');
  const tooltip = page.locator('.comment-tooltip');
  assert.equal(await tooltip.innerText(), originalText);
  const tooltipBox = await tooltip.boundingBox();
  assert.ok(
    tooltipBox.x >= 0 && tooltipBox.y >= 0 && tooltipBox.x + tooltipBox.width <= 1280 && tooltipBox.y + tooltipBox.height <= 860,
    JSON.stringify(tooltipBox),
  );
  await page.mouse.move(pageBox.x + 6, pageBox.y + 6);
  await page.waitForFunction(() => document.querySelector('.comment-tooltip')?.hidden === true);

  // Browse mode: left-drag moves the comment icon, double-click edits its content.
  await page.click('[data-editor-control="tool-select"]');
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'select');
  const beforeDrag = await page.evaluate(() => window.__host.edits[0]);
  const markerBefore = await markers.first().boundingBox();
  await page.mouse.move(markerBefore.x + markerBefore.width / 2, markerBefore.y + markerBefore.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    markerBefore.x + markerBefore.width / 2 + 64,
    markerBefore.y + markerBefore.height / 2 + 36,
    { steps: 8 },
  );
  await page.mouse.up();
  await page.waitForFunction(
    (original) => Math.abs(window.__host.edits[0].x - original.x) > 1 || Math.abs(window.__host.edits[0].y - original.y) > 1,
    beforeDrag,
  );
  const dragged = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(dragged.id, comment.id);
  assert.equal(dragged.text, originalText);
  assert.ok(dragged.x > beforeDrag.x + 20, JSON.stringify({ beforeDrag, dragged }));
  assert.ok(dragged.y < beforeDrag.y - 10, JSON.stringify({ beforeDrag, dragged }));
  const markerAfter = await markers.first().boundingBox();
  assert.ok(markerAfter.x > markerBefore.x + 25, JSON.stringify({ markerBefore, markerAfter }));
  assert.ok(markerAfter.y > markerBefore.y + 15, JSON.stringify({ markerBefore, markerAfter }));
  assert.equal(await page.locator('.text-composer').count(), 0);

  await page.click('[data-editor-control="undo"]');
  await page.waitForFunction(
    (original) => {
      const edit = window.__host.edits[0];
      return edit && Math.abs(edit.x - original.x) < 0.05 && Math.abs(edit.y - original.y) < 0.05;
    },
    beforeDrag,
  );
  await page.click('[data-editor-control="redo"]');
  await page.waitForFunction(
    (target) => window.__host.edits[0] && Math.abs(window.__host.edits[0].x - target.x) < 0.05,
    dragged,
  );

  await markers.first().dblclick();
  await page.waitForSelector('.text-composer-comment');
  const editStacking = await page.evaluate(() => {
    const commentLayer = document.querySelector('.commentLayer');
    const composer = document.querySelector('.text-composer-comment');
    return {
      commentLayer: Number(commentLayer ? getComputedStyle(commentLayer).zIndex : Number.NaN),
      composer: Number(composer ? getComputedStyle(composer).zIndex : Number.NaN),
    };
  });
  assert.ok(editStacking.commentLayer > editStacking.composer, JSON.stringify(editStacking));
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'comment');
  assert.equal(await page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-editor-tool'), 'comment');
  assert.equal(await page.locator('[data-editor-action="color"][data-editor-palette="comment"]').count(), 4);
  const editInput = page.locator('.text-composer-comment .text-composer-input');
  assert.equal(await editInput.inputValue(), originalText);
  assert.equal(await editInput.getAttribute('aria-label'), '编辑批注');
  assert.equal((await page.locator('.text-composer-add').innerText()).trim(), '保存修改');
  assert.equal(
    await editInput.evaluate((node) => node === document.activeElement),
    true,
  );
  const updatedText = '更新后的批注\nUpdate note with 한국어';
  await editInput.fill(updatedText);
  await page.click('.text-composer-add');
  await page.waitForFunction((expected) => window.__host.edits[0]?.text === expected, updatedText);
  assert.equal(await page.getAttribute('#app', 'data-editor-tool'), 'select');
  assert.equal(await page.locator('.editor-tool[aria-pressed="true"]').getAttribute('data-editor-tool'), 'select');
  assert.equal(await page.evaluate(() => window.__host.edits.length), 1);
  const updated = await page.evaluate(() => window.__host.edits[0]);
  assert.equal(updated.id, comment.id);
  assert.equal(updated.x, dragged.x);
  assert.equal(updated.y, dragged.y);
  assert.equal(updated.color, comment.color);
  assert.equal(updated.text, updatedText);
  assert.equal(await markers.count(), 1);

  await markers.first().hover();
  await page.waitForSelector('.comment-tooltip:not([hidden])');
  assert.equal(await page.locator('.comment-tooltip').innerText(), updatedText);
  await page.mouse.move(pageBox.x + 6, pageBox.y + 6);
  await page.waitForFunction(() => document.querySelector('.comment-tooltip')?.hidden === true);

  // A second comment can use another color.
  await page.click('[data-editor-control="tool-comment"]');
  await page.click('[data-editor-action="color"][data-editor-palette="comment"][data-editor-value="blue"]');
  await page.mouse.click(pageBox.x + 320, pageBox.y + 470);
  await page.waitForSelector('.text-composer-comment');
  await page.locator('.text-composer-input').fill('Second review note');
  await page.locator('.text-composer-input').press('Control+Enter');
  await page.waitForFunction(() => window.__host.edits.length === 2);
  const second = await page.evaluate(() => window.__host.edits[1]);
  assert.equal(second.type, 'comment');
  assert.equal(second.color, 'blue');
  assert.equal(second.text, 'Second review note');
  assert.equal(await markers.count(), 2);
  assert.equal(
    await markers.nth(1).evaluate((node) => getComputedStyle(node).backgroundColor),
    'rgb(25, 113, 194)',
  );

  // Saving and reopening keeps both icon records and markers.
  await page.click('[data-editor-control="save"]');
  await page.waitForFunction(() => window.__host.saveRequests === 1);
  await page.waitForFunction(() => window.__host.savedEdits.length === 2);
  assert.deepEqual(
    await page.evaluate(() => window.__host.savedEdits.map((edit) => edit.type)),
    ['comment', 'comment'],
  );
  await page.reload();
  await waitForReady(page, 1);
  await page.click('#tab-edit');
  await page.waitForFunction(() => window.__host.edits.length === 2);
  await page.waitForFunction(() => document.querySelectorAll('.editor-edit').length === 2);
  await page.waitForFunction(() => document.querySelectorAll('.edit-comment-marker').length === 2);
  const reloadedMarkers = page.locator('.editLayer .edit-comment-marker');
  assert.equal(await reloadedMarkers.count(), 2);
  await reloadedMarkers.first().hover();
  await page.waitForSelector('.comment-tooltip:not([hidden])');
  assert.equal(await page.locator('.comment-tooltip').innerText(), updatedText);

  // Deleting a saved comment removes its marker and record.
  await page.mouse.move(pageBox.x + 6, pageBox.y + 6);
  await page.waitForFunction(() => document.querySelector('.comment-tooltip')?.hidden === true);
  await page.locator('.editor-edit-delete').first().click();
  await page.waitForFunction(() => window.__host.edits.length === 1);
  assert.equal(await page.locator('.editor-edit').count(), 1);
  assert.equal(await reloadedMarkers.count(), 1);
  await reloadedMarkers.first().hover();
  await page.waitForSelector('.comment-tooltip:not([hidden])');
  assert.equal(await page.locator('.comment-tooltip').innerText(), 'Second review note');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

let failed = 0;
let passed = 0;
const startedAt = Date.now();
const selectedTests = FILTER ? tests.filter(({ name }) => name.toLowerCase().includes(FILTER)) : tests;
for (let index = 0; index < selectedTests.length; index += 1) {
  const { name, fn } = selectedTests[index];
  const t0 = Date.now();
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${String(index + 1).padStart(2, '0')}  ${name} (${Date.now() - t0} ms)`);
  } catch (error) {
    failed += 1;
    console.error(`  ✗ ${String(index + 1).padStart(2, '0')}  ${name} (${Date.now() - t0} ms)`);
    console.error(String(error?.stack || error).split('\n').map((line) => `      ${line}`).join('\n'));
    if (BAIL) {
      break;
    }
  }
}
await browser.close();
await new Promise((resolve) => server.close(resolve));

console.log(`\n${passed}/${selectedTests.length} E2E checks passed in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
if (failed > 0 || selectedTests.length === 0) {
  process.exitCode = 1;
}
