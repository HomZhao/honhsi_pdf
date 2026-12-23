/**
 * Applies webview draft edits to a PDF using pdf-lib. The edits are painted into the
 * page content stream (flattened) so they survive saving and appear in every PDF viewer.
 */
import {
  LineCapStyle,
  PDFDocument,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import PDFFontInternal from 'pdf-lib/cjs/api/PDFFont';
import CustomFontSubsetEmbedder from 'pdf-lib/cjs/core/embedders/CustomFontSubsetEmbedder';
import {
  DEFAULT_TEXT_FONT_FAMILY,
  EDIT_TEXT_BASELINE_RATIO,
  EDIT_TEXT_LINE_HEIGHT,
  HIGHLIGHT_OPACITY,
  COMMENT_ICON_SIZE,
  editColorRgb,
  type CommentEdit,
  type EditColor,
  type HighlightEdit,
  type InkEdit,
  type PdfEdit,
  type TextEdit,
} from '../shared/edits';

export interface PdfEditFonts {
  /** Noto Sans SC subset (Latin, CJK ideographs, kana). */
  sc: Uint8Array;
  /** Noto Sans KR subset (Latin and Hangul). */
  kr: Uint8Array;
  /** Optional system font files selected by individual text edits. */
  systemFonts?: Record<string, PdfSystemFontSource>;
}

export interface PdfSystemFontSource {
  bytes: Uint8Array;
  /** Face index inside a .ttc collection. */
  faceIndex?: number;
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
  systemFonts: Map<string, { font: PDFFont; kit: { hasGlyphForCodePoint(codePoint: number): boolean } }>;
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

function charCells(
  paragraph: string,
  fontSize: number,
  context: TextFontContext,
  fontFamily: string,
): CharCell[] {
  const cells: CharCell[] = [];
  const primary =
    fontFamily !== DEFAULT_TEXT_FONT_FAMILY ? context.systemFonts.get(fontFamily) ?? null : null;
  for (const rawChar of Array.from(paragraph)) {
    const original = rawChar === '\t' ? '    ' : rawChar;
    for (const char of Array.from(original)) {
      const codePoint = char.codePointAt(0);
      if (codePoint === undefined) {
        continue;
      }
      let chosenFont: PDFFont | null = null;
      let mapped = char;
      if (primary && primary.kit.hasGlyphForCodePoint(codePoint)) {
        chosenFont = primary.font;
      } else if (context.scKit.hasGlyphForCodePoint(codePoint)) {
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
  fontFamily: string;
  color: EditColor;
  text: string;
}

function wrapTextLines(
  text: string,
  width: number,
  fontSize: number,
  context: TextFontContext,
  fontFamily: string,
): CharCell[][] {
  const lines: CharCell[][] = [];
  for (const paragraph of text.split('\n')) {
    const cells = charCells(paragraph, fontSize, context, fontFamily);
    if (cells.length === 0) {
      lines.push([]);
    } else {
      lines.push(...wrapCells(cells, width));
    }
  }
  return lines;
}

function drawLineCells(
  page: PDFPage,
  lineCells: readonly CharCell[],
  x: number,
  baselineY: number,
  fontSize: number,
  color: ReturnType<typeof rgb>,
): void {
  if (lineCells.length === 0) {
    return;
  }
  let cursorX = x;
  for (const run of toRuns(lineCells)) {
    page.drawText(run.text, {
      x: cursorX,
      y: baselineY,
      size: fontSize,
      font: run.font,
      color,
    });
    cursorX += run.font.widthOfTextAtSize(run.text, fontSize);
  }
}

function drawTextBlock(page: PDFPage, block: TextBlock, context: TextFontContext): void {
  const color = pdfColor(block.color);
  const lineStep = block.fontSize * EDIT_TEXT_LINE_HEIGHT;
  const lines = wrapTextLines(block.text, block.width, block.fontSize, context, block.fontFamily);
  lines.forEach((lineCells, lineIndex) => {
    drawLineCells(page, lineCells, block.x, block.baselineY - lineIndex * lineStep, block.fontSize, color);
  });
}

function pdfColor(color: EditColor): ReturnType<typeof rgb> {
  const value = editColorRgb(color);
  return rgb(value.r, value.g, value.b);
}

function drawHighlight(page: PDFPage, edit: HighlightEdit): void {
  const color = pdfColor(edit.color);
  for (const rect of edit.rects) {
    page.drawRectangle({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      color,
      opacity: HIGHLIGHT_OPACITY,
      borderWidth: 0,
    });
  }
}

function drawComment(page: PDFPage, edit: CommentEdit): void {
  const size = COMMENT_ICON_SIZE;
  const x = edit.x;
  const y = edit.y - size;
  const background = pdfColor(edit.color);
  const ink = edit.color === 'blue' ? rgb(1, 1, 1) : rgb(0.12, 0.14, 0.16);
  page.drawRectangle({
    x,
    y,
    width: size,
    height: size,
    color: background,
    opacity: 1,
    borderColor: rgb(1, 1, 1),
    borderWidth: 1.5,
  });
  // Speech bubble outline with a small tail and two text lines.
  const bubbleX = x + size * 0.2;
  const bubbleY = y + size * 0.29;
  const bubbleWidth = size * 0.6;
  const bubbleHeight = size * 0.38;
  page.drawRectangle({
    x: bubbleX,
    y: bubbleY,
    width: bubbleWidth,
    height: bubbleHeight,
    borderColor: ink,
    borderWidth: 1.15,
  });
  page.drawLine({
    start: { x: bubbleX + bubbleWidth * 0.22, y: bubbleY },
    end: { x: bubbleX + bubbleWidth * 0.12, y: bubbleY - bubbleHeight * 0.42 },
    thickness: 1.15,
    color: ink,
  });
  page.drawLine({
    start: { x: bubbleX + bubbleWidth * 0.12, y: bubbleY - bubbleHeight * 0.42 },
    end: { x: bubbleX + bubbleWidth * 0.52, y: bubbleY },
    thickness: 1.15,
    color: ink,
  });
  page.drawLine({
    start: { x: bubbleX + bubbleWidth * 0.18, y: bubbleY + bubbleHeight * 0.62 },
    end: { x: bubbleX + bubbleWidth * 0.82, y: bubbleY + bubbleHeight * 0.62 },
    thickness: 1,
    color: ink,
  });
  page.drawLine({
    start: { x: bubbleX + bubbleWidth * 0.18, y: bubbleY + bubbleHeight * 0.32 },
    end: { x: bubbleX + bubbleWidth * 0.64, y: bubbleY + bubbleHeight * 0.32 },
    thickness: 1,
    color: ink,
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

async function embedSystemFont(
  pdf: PDFDocument,
  source: PdfSystemFontSource,
): Promise<{ font: PDFFont; kit: { hasGlyphForCodePoint(codePoint: number): boolean } } | null> {
  try {
    const parsed = fontkit.create(source.bytes) as unknown as {
      hasGlyphForCodePoint?: (codePoint: number) => boolean;
      fonts?: unknown[];
    };
    if (typeof parsed.hasGlyphForCodePoint === 'function') {
      const font = await pdf.embedFont(source.bytes, { subset: true });
      return { font, kit: parsed as { hasGlyphForCodePoint(codePoint: number): boolean } };
    }
    if (Array.isArray(parsed.fonts) && parsed.fonts.length > 0) {
      const index = Math.min(Math.max(0, source.faceIndex ?? 0), parsed.fonts.length - 1);
      const face = parsed.fonts[index] as
        | { hasGlyphForCodePoint?: (codePoint: number) => boolean }
        | undefined;
      if (!face || typeof face.hasGlyphForCodePoint !== 'function') {
        return null;
      }
      // pdf-lib's public embedFont only accepts bytes. For a face inside a .ttc
      // collection, build its subset embedder from the extracted fontkit face.
      const Embedder = CustomFontSubsetEmbedder as unknown as new (
        font: unknown,
        fontData: Uint8Array,
      ) => unknown;
      const embedder = new Embedder(face, source.bytes);
      const ref = pdf.context.nextRef();
      const font = PDFFontInternal.of(ref, pdf, embedder as never);
      (pdf as unknown as { fonts: PDFFont[] }).fonts.push(font);
      return { font, kit: face as { hasGlyphForCodePoint(codePoint: number): boolean } };
    }
    return null;
  } catch {
    // A missing or incompatible system font falls back to the bundled Noto fonts.
    return null;
  }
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
    (edit): edit is TextEdit => edit.type === 'text' && edit.page <= pages.length,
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
    context = { scFont, krFont, scKit, krKit, systemFonts: new Map() };
    const families = new Set(
      textEdits
        .map((edit) => edit.fontFamily)
        .filter((family) => family !== DEFAULT_TEXT_FONT_FAMILY),
    );
    for (const family of families) {
      const source = fonts.systemFonts?.[family];
      if (!source) {
        continue;
      }
      const embedded = await embedSystemFont(pdf, source);
      if (embedded) {
        context.systemFonts.set(family, embedded);
      }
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
              fontFamily: edit.fontFamily,
              color: edit.color,
              text: edit.text,
            },
            context,
          );
        }
        break;
      case 'comment':
        drawComment(page, edit);
        break;
      default:
        break;
    }
  }
  return pdf.save();
}
