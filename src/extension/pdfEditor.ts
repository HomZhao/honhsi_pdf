/**
 * Applies webview draft edits to a PDF using pdf-lib. The edits are painted into the
 * page content stream (flattened) so they survive saving and appear in every PDF viewer.
 */
import {
  LineCapStyle,
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
  rgb,
  type PDFFont,
  type PDFPage,
  type PDFStream,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {
  EDIT_TEXT_BASELINE_RATIO,
  EDIT_TEXT_LINE_HEIGHT,
  HIGHLIGHT_OPACITY,
  editColorRgb,
  type EditColor,
  type HighlightEdit,
  type InkEdit,
  type PdfEdit,
  type ReplaceTextEdit,
  type TextEdit,
} from '../shared/edits';
import { removeTextAtRect, type PdfRect } from './pdfTextRemoval';

export interface PdfEditFonts {
  /** Noto Sans SC subset (Latin, CJK ideographs, kana). */
  sc: Uint8Array;
  /** Noto Sans KR subset (Latin and Hangul). */
  kr: Uint8Array;
}

export type PdfEditErrorCode = 'encrypted' | 'invalid' | 'font-load-failed';

export class PdfEditError extends Error {
  constructor(
    readonly code: PdfEditErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'PdfEditError';
  }
}

const PDF_RGB_EPSILON = 0.0001;

interface TextFontContext {
  scFont: PDFFont;
  krFont: PDFFont | null;
  scKit: { hasGlyphForCodePoint(codePoint: number): boolean };
  krKit: { hasGlyphForCodePoint(codePoint: number): boolean };
}

interface CharCell {
  char: string;
  font: PDFFont;
  advance: number;
  isSpace: boolean;
}

interface TextRun {
  text: string;
  font: PDFFont;
}

function isEncryptedError(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  const message = error instanceof Error ? error.message : String(error);
  return /encrypt/i.test(`${String(name ?? '')} ${message}`);
}

function charCells(paragraph: string, fontSize: number, context: TextFontContext): CharCell[] {
  const cells: CharCell[] = [];
  for (const rawChar of Array.from(paragraph)) {
    const original = rawChar === '\t' ? '    ' : rawChar;
    for (const char of Array.from(original)) {
      const codePoint = char.codePointAt(0);
      if (codePoint === undefined) {
        continue;
      }
      let chosenFont: PDFFont | null = null;
      let mapped = char;
      if (context.scKit.hasGlyphForCodePoint(codePoint)) {
        chosenFont = context.scFont;
      } else if (context.krFont && context.krKit.hasGlyphForCodePoint(codePoint)) {
        chosenFont = context.krFont;
      } else if (char === ' ' || char === '\u3000') {
        chosenFont = context.scFont;
      } else if (context.scKit.hasGlyphForCodePoint(0x3f)) {
        // Characters outside the bundled fonts (for example emoji) degrade predictably.
        mapped = '?';
        chosenFont = context.scFont;
      } else {
        continue;
      }
      cells.push({
        char: mapped,
        font: chosenFont,
        advance: chosenFont.widthOfTextAtSize(mapped, fontSize),
        isSpace: mapped === ' ' || mapped === '\t',
      });
    }
  }
  return cells;
}

function cellsWidth(cells: readonly CharCell[]): number {
  return cells.reduce((total, cell) => total + cell.advance, 0);
}

/** Greedy line wrapping that breaks at spaces when possible and between CJK characters otherwise. */
function wrapCells(cells: readonly CharCell[], maxWidth: number): CharCell[][] {
  const lines: CharCell[][] = [];
  let line: CharCell[] = [];
  let width = 0;
  for (const cell of cells) {
    if (line.length > 0 && width + cell.advance > maxWidth + PDF_RGB_EPSILON) {
      let breakIndex = -1;
      for (let index = line.length - 1; index >= 0; index -= 1) {
        if (line[index]?.isSpace) {
          breakIndex = index;
          break;
        }
      }
      if (breakIndex > 0) {
        const carry = line.slice(breakIndex + 1);
        const pushed = line.slice(0, breakIndex);
        if (pushed.length > 0) {
          lines.push(pushed);
        }
        line = carry;
        width = cellsWidth(carry);
      } else {
        lines.push(line);
        line = [];
        width = 0;
      }
      if (cell.isSpace && line.length === 0) {
        continue;
      }
      if (line.length > 0 && width + cell.advance > maxWidth + PDF_RGB_EPSILON) {
        lines.push(line);
        line = [];
        width = 0;
      }
    }
    if (line.length === 0 && cell.isSpace) {
      continue;
    }
    line.push(cell);
    width += cell.advance;
  }
  if (line.length > 0) {
    lines.push(line);
  }
  return lines;
}

function toRuns(cells: readonly CharCell[]): TextRun[] {
  const runs: TextRun[] = [];
  let currentFont: PDFFont | null = null;
  let currentText = '';
  for (const cell of cells) {
    if (cell.font !== currentFont) {
      if (currentFont && currentText.length > 0) {
        runs.push({ text: currentText, font: currentFont });
      }
      currentFont = cell.font;
      currentText = '';
    }
    currentText += cell.char;
  }
  if (currentFont && currentText.length > 0) {
    runs.push({ text: currentText, font: currentFont });
  }
  return runs;
}

interface TextBlock {
  x: number;
  baselineY: number;
  width: number;
  fontSize: number;
  color: EditColor;
  text: string;
}

function drawTextBlock(page: PDFPage, block: TextBlock, context: TextFontContext): void {
  const color = pdfColor(block.color);
  const lineStep = block.fontSize * EDIT_TEXT_LINE_HEIGHT;
  const firstBaseline = block.baselineY;
  let lineIndex = 0;
  for (const paragraph of block.text.split('\n')) {
    const cells = charCells(paragraph, block.fontSize, context);
    const wrapped = cells.length > 0 ? wrapCells(cells, block.width) : [[]];
    for (const lineCells of wrapped) {
      const baselineY = firstBaseline - lineIndex * lineStep;
      lineIndex += 1;
      if (lineCells.length === 0) {
        continue;
      }
      let cursorX = block.x;
      for (const run of toRuns(lineCells)) {
        page.drawText(run.text, {
          x: cursorX,
          y: baselineY,
          size: block.fontSize,
          font: run.font,
          color,
        });
        cursorX += run.font.widthOfTextAtSize(run.text, block.fontSize);
      }
    }
  }
}

function pdfColor(color: EditColor): ReturnType<typeof rgb> {
  const value = editColorRgb(color);
  return rgb(value.r, value.g, value.b);
}

function drawHighlight(page: PDFPage, edit: HighlightEdit): void {
  page.drawRectangle({
    x: edit.x,
    y: edit.y,
    width: edit.width,
    height: edit.height,
    color: pdfColor(edit.color),
    opacity: HIGHLIGHT_OPACITY,
    borderWidth: 0,
  });
}

function drawInk(page: PDFPage, edit: InkEdit): void {
  const color = pdfColor(edit.color);
  const points = edit.points;
  if (points.length === 1) {
    const only = points[0]!;
    page.drawCircle({
      x: only[0],
      y: only[1],
      size: Math.max(0.4, edit.width / 2),
      color,
      opacity: 1,
      borderWidth: 0,
    });
    return;
  }
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1]!;
    const end = points[index]!;
    if (start[0] === end[0] && start[1] === end[1]) {
      continue;
    }
    page.drawLine({
      start: { x: start[0], y: start[1] },
      end: { x: end[0], y: end[1] },
      thickness: edit.width,
      color,
      opacity: 1,
      lineCap: LineCapStyle.Round,
    });
  }
}

function decodeStreamBytes(stream: unknown): Uint8Array | null {
  if (stream instanceof PDFRawStream) {
    return decodePDFRawStream(stream).decode();
  }
  const decodable = stream as PDFStream & { getUnencodedContents?: () => Uint8Array };
  if (decodable && typeof decodable.getUnencodedContents === 'function') {
    return decodable.getUnencodedContents();
  }
  return null;
}

function pageContentBytes(page: PDFPage): Uint8Array | null {
  const contents = page.node.Contents();
  if (!contents) {
    return null;
  }
  if (contents instanceof PDFArray) {
    const parts: Uint8Array[] = [];
    for (let index = 0; index < contents.size(); index += 1) {
      const bytes = decodeStreamBytes(contents.lookup(index));
      if (bytes) {
        parts.push(bytes);
      }
    }
    if (parts.length === 0) {
      return null;
    }
    const total = parts.reduce((sum, part) => sum + part.length + 1, 0);
    const joined = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      joined.set(part, offset);
      offset += part.length;
      joined[offset] = 0x0a;
      offset += 1;
    }
    return joined;
  }
  return decodeStreamBytes(contents);
}

/**
 * Removes the text-showing operators at a rectangle from the page-level content stream.
 * Returns the number of removed operators (0 means the text could not be located there).
 */
function removeOriginalText(pdf: PDFDocument, page: PDFPage, rect: PdfRect): number {
  const bytes = pageContentBytes(page);
  if (!bytes) {
    return 0;
  }
  const result = removeTextAtRect(bytes, rect);
  if (result.removed === 0) {
    return 0;
  }
  const streamRef = pdf.context.register(pdf.context.flateStream(result.bytes));
  page.node.set(PDFName.of('Contents'), streamRef);
  return result.removed;
}

/**
 * Returns a new PDF with all edits painted in. The input document is never mutated, so
 * saving again after an undo/redo always rebuilds from the clean baseline.
 */
export async function applyPdfEdits(
  baseBytes: Uint8Array,
  edits: readonly PdfEdit[],
  fonts: PdfEditFonts,
): Promise<Uint8Array> {
  if (edits.length === 0) {
    return baseBytes.slice();
  }
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(baseBytes, {
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
  } catch (error) {
    if (isEncryptedError(error)) {
      throw new PdfEditError('encrypted', error instanceof Error ? error.message : String(error));
    }
    throw new PdfEditError('invalid', error instanceof Error ? error.message : String(error));
  }
  if (pdf.isEncrypted) {
    throw new PdfEditError('encrypted');
  }
  const pages = pdf.getPages();
  const textEdits = edits.filter(
    (edit): edit is TextEdit | ReplaceTextEdit =>
      (edit.type === 'text' || edit.type === 'replace-text') && edit.page <= pages.length,
  );
  let context: TextFontContext | null = null;
  if (textEdits.length > 0) {
    let scKit;
    let krKit;
    try {
      scKit = fontkit.create(fonts.sc);
      krKit = fontkit.create(fonts.kr);
      pdf.registerFontkit(fontkit);
    } catch (error) {
      throw new PdfEditError('font-load-failed', error instanceof Error ? error.message : String(error));
    }
    let needsKorean = false;
    for (const edit of textEdits) {
      for (const char of Array.from(edit.text)) {
        const codePoint = char.codePointAt(0);
        if (
          codePoint !== undefined &&
          !scKit.hasGlyphForCodePoint(codePoint) &&
          krKit.hasGlyphForCodePoint(codePoint)
        ) {
          needsKorean = true;
          break;
        }
      }
      if (needsKorean) {
        break;
      }
    }
    let scFont: PDFFont;
    let krFont: PDFFont | null = null;
    try {
      // The bundled fonts are already pre-subset to our supported Unicode ranges.
      // Embedding them whole keeps the font program valid in every PDF viewer.
      scFont = await pdf.embedFont(fonts.sc, { subset: false });
      if (needsKorean) {
        krFont = await pdf.embedFont(fonts.kr, { subset: false });
      }
    } catch (error) {
      throw new PdfEditError('font-load-failed', error instanceof Error ? error.message : String(error));
    }
    context = { scFont, krFont, scKit, krKit };
  }

  // Remove original text operators before any pdf-lib drawing appends its own content stream.
  const removedReplacements = new Set<string>();
  for (const edit of edits) {
    if (edit.type !== 'replace-text' || edit.page < 1 || edit.page > pages.length) {
      continue;
    }
    const page = pages[edit.page - 1]!;
    try {
      const removed = removeOriginalText(pdf, page, {
        x: edit.rectX - 1.5,
        y: edit.rectY - 1.5,
        width: edit.rectWidth + 3,
        height: edit.rectHeight + 3,
      });
      if (removed > 0) {
        removedReplacements.add(edit.id);
      }
    } catch {
      // Keep the draft: the white background patch fallback below still hides the original.
    }
  }

  for (const edit of edits) {
    if (edit.page < 1 || edit.page > pages.length) {
      continue;
    }
    const page = pages[edit.page - 1]!;
    switch (edit.type) {
      case 'highlight':
        drawHighlight(page, edit);
        break;
      case 'ink':
        drawInk(page, edit);
        break;
      case 'text':
        if (context) {
          drawTextBlock(
            page,
            {
              x: edit.x,
              baselineY: edit.y - edit.fontSize * EDIT_TEXT_BASELINE_RATIO,
              width: edit.width,
              fontSize: edit.fontSize,
              color: edit.color,
              text: edit.text,
            },
            context,
          );
        }
        break;
      case 'replace-text':
        if (!removedReplacements.has(edit.id)) {
          // Complex content (for example text inside Form XObjects) was not removed from the
          // content stream; cover the original glyph box so the replacement is still readable.
          page.drawRectangle({
            x: edit.rectX - 1.5,
            y: edit.rectY - 1.5,
            width: edit.rectWidth + 3,
            height: edit.rectHeight + 3,
            color: rgb(1, 1, 1),
            opacity: 1,
            borderWidth: 0,
          });
        }
        if (context && edit.text.trim().length > 0) {
          drawTextBlock(
            page,
            {
              x: edit.x,
              baselineY: edit.baselineY,
              width: edit.width,
              fontSize: edit.fontSize,
              color: edit.color,
              text: edit.text,
            },
            context,
          );
        }
        break;
      default:
        break;
    }
  }
  return pdf.save();
}
