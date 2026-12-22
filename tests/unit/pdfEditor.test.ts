import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PDFDocument, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PdfEditError, applyPdfEdits, type PdfEditFonts } from '../../src/extension/pdfEditor';
import type { HighlightEdit, InkEdit, PdfEdit, ReplaceTextEdit, TextEdit } from '../../src/shared/edits';

const font = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`../../src/assets/fonts/${name}`, import.meta.url)));
const fonts: PdfEditFonts = {
  sc: font('NotoSansSC-Regular.ttf'),
  kr: font('NotoSansKR-Regular.ttf'),
};

async function makeBasePdf(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1) {
    const page = doc.addPage([420, 600]);
    page.drawRectangle({ x: 0, y: 0, width: 420, height: 600, color: rgb(1, 1, 1) });
  }
  return doc.save();
}

async function extractText(bytes: Uint8Array, pageNumber = 1): Promise<string> {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  return content.items
    .map((item) => ('str' in item ? item.str : ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function operatorNames(bytes: Uint8Array, pageNumber = 1): Promise<string[]> {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await doc.getPage(pageNumber);
  const list = await page.getOperatorList();
  const ops = pdfjs.OPS as unknown as Record<string, number>;
  return list.fnArray.map((fn) => Object.keys(ops).find((name) => ops[name] === fn) ?? String(fn));
}

async function textItems(bytes: Uint8Array, pageNumber = 1) {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  return content.items
    .filter((item) => 'str' in item && item.str.trim().length > 0)
    .map((item) => {
      const text = item as { str: string; transform: number[]; width: number; height: number };
      return text;
    });
}

function replacementFor(
  item: { str: string; transform: number[]; width: number; height: number },
  text: string,
  overrides: Partial<ReplaceTextEdit> = {},
): ReplaceTextEdit {
  const fontSize = Math.abs(item.transform[3]!) || item.height;
  return {
    id: 'replace-1',
    type: 'replace-text',
    page: 1,
    x: item.transform[4]!,
    baselineY: item.transform[5]!,
    width: Math.max(item.width, 260),
    fontSize,
    color: 'black',
    text,
    rectX: item.transform[4]! - 1.5,
    rectY: item.transform[5]! - fontSize * 0.35,
    rectWidth: item.width + 3,
    rectHeight: fontSize * 1.45,
    ...overrides,
  };
}

describe('applyPdfEdits', () => {
  it('paints highlights, ink and multilingual text into the page content', async () => {
    const base = await makeBasePdf();
    const highlight: HighlightEdit = {
      id: 'highlight-1',
      type: 'highlight',
      page: 1,
      x: 40,
      y: 480,
      width: 180,
      height: 24,
      color: 'yellow',
    };
    const ink: InkEdit = {
      id: 'ink-1',
      type: 'ink',
      page: 1,
      points: [
        [50, 400],
        [80, 430],
        [120, 410],
        [160, 440],
      ],
      color: 'blue',
      width: 3,
    };
    const text: TextEdit = {
      id: 'text-1',
      type: 'text',
      page: 1,
      x: 40,
      y: 360,
      width: 300,
      fontSize: 18,
      color: 'black',
      text: 'Hello 世界\n日本語のテスト\n한국어 편집\n繁體中文 😀',
    };
    const korean: TextEdit = {
      id: 'text-2',
      type: 'text',
      page: 2,
      x: 30,
      y: 500,
      width: 250,
      fontSize: 16,
      color: 'blue',
      text: '둘째 쪽의 한글 메모',
    };
    const edits: PdfEdit[] = [highlight, ink, text, korean];
    const output = await applyPdfEdits(base, edits, fonts);
    expect(output).not.toEqual(base);
    expect(Buffer.from(base).toString('latin1')).not.toContain('Hello');

    const reloaded = await PDFDocument.load(output);
    expect(reloaded.getPageCount()).toBe(2);

    const firstText = await extractText(output, 1);
    expect(firstText).toContain('Hello');
    expect(firstText).toContain('世界');
    expect(firstText).toContain('日本語のテスト');
    expect(firstText).toContain('한국어 편집');
    expect(firstText).toContain('繁體中文');
    expect(firstText).toContain('?');
    expect(firstText).not.toContain('😀');
    const secondText = await extractText(output, 2);
    expect(secondText).toContain('둘째 쪽의 한글 메모');

    const ops = await operatorNames(output, 1);
    expect(ops).toContain('showText');
    expect(ops).toContain('constructPath');
    expect(ops).toContain('setStrokeRGBColor');
  });

  it('wraps long text inside the requested width without losing content', async () => {
    const base = await makeBasePdf(1);
    const text: TextEdit = {
      id: 'wrap-1',
      type: 'text',
      page: 1,
      x: 30,
      y: 520,
      width: 90,
      fontSize: 16,
      color: 'black',
      text: 'A long English sentence that needs wrapping 以及一段需要自动换行的中文文字。',
    };
    const output = await applyPdfEdits(base, [text], fonts);
    const extracted = await extractText(output, 1);
    const compact = extracted.replace(/\s+/g, '');
    for (const fragment of ['long', 'wrapping', '需要自动换行', '中文文字']) {
      expect(compact).toContain(fragment);
    }
    // Wrapping inserts line breaks inside the page, so the text spans multiple showText runs.
    const ops = await operatorNames(output, 1);
    expect(ops.filter((name) => name === 'showText').length).toBeGreaterThan(2);
  });

  it('supports a single-point ink dot and ignores out-of-range pages', async () => {
    const base = await makeBasePdf(1);
    const dot: InkEdit = {
      id: 'dot',
      type: 'ink',
      page: 1,
      points: [[100, 100]],
      color: 'red',
      width: 4,
    };
    const missingPage: HighlightEdit = {
      id: 'missing',
      type: 'highlight',
      page: 99,
      x: 0,
      y: 0,
      width: 20,
      height: 20,
      color: 'pink',
    };
    const output = await applyPdfEdits(base, [dot, missingPage], fonts);
    const reloaded = await PDFDocument.load(output);
    expect(reloaded.getPageCount()).toBe(1);
    const ops = await operatorNames(output, 1);
    expect(ops).toContain('constructPath');
  });

  it('keeps existing link annotations when saving an edited PDF', async () => {
    const links = new Uint8Array(
      readFileSync(new URL('../fixtures/links.pdf', import.meta.url)),
    );
    const edit: HighlightEdit = {
      id: 'h',
      type: 'highlight',
      page: 1,
      x: 70,
      y: 640,
      width: 120,
      height: 18,
      color: 'green',
    };
    const output = await applyPdfEdits(links, [edit], fonts);
    const doc = await pdfjs.getDocument({ data: output.slice() }).promise;
    const page = await doc.getPage(1);
    const annotations = await page.getAnnotations({ intent: 'display' });
    const linkAnnotations = annotations.filter(
      (annotation: { annotationType?: number }) => annotation.annotationType === 2,
    );
    expect(linkAnnotations.length).toBe(8);
  });

  it('rejects encrypted PDFs with a dedicated error code', async () => {
    const encrypted = new Uint8Array(
      readFileSync(new URL('../fixtures/protected.pdf', import.meta.url)),
    );
    const edit: HighlightEdit = {
      id: 'h',
      type: 'highlight',
      page: 1,
      x: 20,
      y: 20,
      width: 100,
      height: 20,
      color: 'yellow',
    };
    await expect(applyPdfEdits(encrypted, [edit], fonts)).rejects.toMatchObject({
      name: 'PdfEditError',
      code: 'encrypted',
    });
  });

  it('rejects bytes that are not a PDF', async () => {
    const edit: HighlightEdit = {
      id: 'h',
      type: 'highlight',
      page: 1,
      x: 20,
      y: 20,
      width: 100,
      height: 20,
      color: 'yellow',
    };
    const error = await applyPdfEdits(new Uint8Array(Buffer.from('not a pdf')), [edit], fonts).catch(
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(PdfEditError);
    expect((error as PdfEditError).code).toBe('invalid');
  });

  it('returns a copy of the baseline when there are no edits', async () => {
    const base = await makeBasePdf(1);
    const output = await applyPdfEdits(base, [], fonts);
    expect(output).not.toBe(base);
    expect(output).toEqual(base);
  });

  it('replaces original page-level text and writes a multilingual replacement', async () => {
    const base = new Uint8Array(readFileSync(new URL('../fixtures/links.pdf', import.meta.url)));
    const items = await textItems(base, 1);
    const heading = items.find((item) => item.str === 'Honhsi PDF link fixture')!;
    expect(heading).toBeTruthy();
    const edit = replacementFor(heading, 'Honhsi 编辑后的标题\nEdited title 한글', {
      color: 'blue',
      width: 300,
    });
    const output = await applyPdfEdits(base, [edit], fonts);
    const extracted = await extractText(output, 1);
    expect(extracted).toContain('Honhsi 编辑后的标题');
    expect(extracted).toContain('Edited title 한글');
    expect(extracted).not.toContain('link fixture');
    // Other original lines and other pages survive the content stream rewrite.
    expect(extracted).toContain('Open project website');
    expect(extracted).toContain('Broken destination link');
    expect(await extractText(output, 2)).toContain('Back to page 1');
  });

  it('supports clearing the replacement to delete original text', async () => {
    const base = new Uint8Array(readFileSync(new URL('../fixtures/links.pdf', import.meta.url)));
    const items = await textItems(base, 1);
    const line = items.find((item) => item.str === 'Page 1')!;
    const edit = replacementFor(line, '', { id: 'delete-text', fontSize: 11 });
    const output = await applyPdfEdits(base, [edit], fonts);
    const extracted = await extractText(output, 1);
    expect(extracted).not.toContain('Page 1');
    expect(extracted).toContain('Broken destination link');
  });

  it('falls back to a white patch when original text cannot be located in the page stream', async () => {
    const base = new Uint8Array(readFileSync(new URL('../fixtures/links.pdf', import.meta.url)));
    const items = await textItems(base, 1);
    const line = items.find((item) => item.str === 'Go to last page')!;
    // A deliberately displaced rectangle does not contain any text operator origin.
    const edit = replacementFor(line, 'Replacement at another place', {
      id: 'fallback',
      rectX: 500,
      rectY: 50,
      rectWidth: 10,
      rectHeight: 10,
    });
    const output = await applyPdfEdits(base, [edit], fonts);
    const extracted = await extractText(output, 1);
    expect(extracted).toContain('Replacement at another place');
    // The fallback keeps the original operator and covers it visually.
    expect(extracted).toContain('Go to last page');
  });

  it('tracks transformation matrices on text inside Chromium-printed pages', async () => {
    const base = new Uint8Array(
      readFileSync(new URL('../../samples/阅读示例.pdf', import.meta.url)),
    );
    const items = await textItems(base, 1);
    const item = items.find(
      (candidate) =>
        candidate.str.trim().length >= 2 &&
        Math.abs(candidate.transform[1]!) < 0.01 &&
        Math.abs(candidate.transform[2]!) < 0.01 &&
        candidate.transform[0]! > 0 &&
        candidate.height > 5 &&
        candidate.width > 10,
    );
    if (!item) {
      return;
    }
    const edit = replacementFor(item, 'Edited heading');
    const output = await applyPdfEdits(base, [edit], fonts);
    const extracted = await extractText(output, 1);
    expect(extracted).toContain('Edited heading');
    if (!/^\s+$/.test(item.str)) {
      expect(extracted).not.toContain(item.str);
    }
  });
});
