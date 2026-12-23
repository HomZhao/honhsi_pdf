import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PDFDocument, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PdfEditError, applyPdfEdits, type PdfEditFonts } from '../../src/extension/pdfEditor';
import { loadSystemFont } from '../../src/extension/systemFonts';
import type { CommentEdit, HighlightEdit, InkEdit, PdfEdit, TextEdit } from '../../src/shared/edits';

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

describe('applyPdfEdits', () => {
  it('paints highlights, ink and multilingual text into the page content', async () => {
    const base = await makeBasePdf();
    const highlight: HighlightEdit = {
      id: 'highlight-1',
      type: 'highlight',
      page: 1,
      rects: [
        { x: 40, y: 480, width: 180, height: 24 },
        { x: 40, y: 510, width: 120, height: 24 },
      ],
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
      fontFamily: 'builtin',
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
      fontFamily: 'builtin',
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
      fontFamily: 'builtin',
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
      rects: [{ x: 0, y: 0, width: 20, height: 20 }],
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
      rects: [{ x: 70, y: 640, width: 120, height: 18 }],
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
      rects: [{ x: 20, y: 20, width: 100, height: 20 }],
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
      rects: [{ x: 20, y: 20, width: 100, height: 20 }],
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

  it('draws a colored comment marker without flattening its private note text', async () => {
    const base = await makeBasePdf(1);
    const comment: CommentEdit = {
      id: 'comment-1',
      type: 'comment',
      page: 1,
      x: 40,
      y: 540,
      width: 170,
      fontSize: 12,
      color: 'yellow',
      text: 'Please review this section.\n请检查这一节。\nこの節を確認してください。\n이 섹션을 검토하세요.',
    };
    const output = await applyPdfEdits(base, [comment], fonts);
    expect(output).not.toEqual(base);
    const extracted = await extractText(output, 1);
    expect(extracted).toBe('');
    const ops = await operatorNames(output, 1);
    expect(ops).toContain('constructPath');
    expect(ops).not.toContain('showText');
    const reloaded = await PDFDocument.load(output);
    expect(reloaded.getPageCount()).toBe(1);
  });

  it('embeds selected system fonts with Noto fallback for unsupported glyphs', async () => {
    const arial = await loadSystemFont('Arial');
    const yahei = await loadSystemFont('Microsoft YaHei');
    if (!arial) {
      return;
    }
    const base = await makeBasePdf(1);
    const systemFonts: NonNullable<PdfEditFonts['systemFonts']> = { Arial: arial };
    if (yahei) {
      systemFonts['Microsoft YaHei'] = yahei;
    }
    const edits: TextEdit[] = [
      {
        id: 'system-1',
        type: 'text',
        page: 1,
        x: 30,
        y: 540,
        width: 350,
        fontSize: 20,
        fontFamily: 'Arial',
        color: 'black',
        text: 'Arial system font 中文 한글',
      },
    ];
    if (yahei) {
      edits.push({
        id: 'system-2',
        type: 'text',
        page: 1,
        x: 30,
        y: 470,
        width: 350,
        fontSize: 20,
        fontFamily: 'Microsoft YaHei',
        color: 'blue',
        text: '微软雅黑 Microsoft YaHei',
      });
    }
    const output = await applyPdfEdits(base, edits, { ...fonts, systemFonts });
    const extracted = await extractText(output, 1);
    expect(extracted).toContain('Arial system font');
    expect(extracted).toContain('中文');
    expect(extracted.replace(/\s+/g, '')).toContain('한글');
    if (yahei) {
      expect(extracted).toContain('Microsoft YaHei');
    }
    const fallbackOutput = await applyPdfEdits(
      base,
      edits.map((edit) => ({ ...edit, fontFamily: 'builtin' })),
      fonts,
    );
    expect(Buffer.from(output).equals(Buffer.from(fallbackOutput))).toBe(false);
  });
});
