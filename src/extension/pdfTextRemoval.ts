/**
 * Best-effort removal of the text-showing operators that paint a text item on a page.
 *
 * PDF text is drawn by operators inside page content streams. For simple page-level text
 * (the common case for printed books, reports and generated PDFs) a text item starts with
 * a text matrix / line offset that resolves to the item's origin. We track the graphics
 * state enough to compute those origins, then blank out the matching Tj / TJ / ' / "
 * operators with whitespace so the original characters are no longer part of the page
 * content. More complex content (text inside Form XObjects, Type3 glyph procedures, ...)
 * is left untouched; callers fall back to a background patch in that case.
 */

export interface PdfRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextRemovalResult {
  bytes: Uint8Array;
  removed: number;
}

export interface TextOperatorOrigin {
  x: number;
  y: number;
  operator: string;
}

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

interface Token {
  type: 'operator' | 'operand';
  start: number;
  end: number;
  word: string;
  number: number | null;
}

function isWhitespace(byte: number): boolean {
  return byte === 0 || byte === 9 || byte === 10 || byte === 12 || byte === 13 || byte === 32;
}

function isDelimiter(byte: number): boolean {
  return (
    isWhitespace(byte) ||
    byte === 0x28 || // (
    byte === 0x29 || // )
    byte === 0x3c || // <
    byte === 0x3e || // >
    byte === 0x5b || // [
    byte === 0x5d || // ]
    byte === 0x7b || // {
    byte === 0x7d || // }
    byte === 0x2f || // /
    byte === 0x25 // %
  );
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let index = start; index < end; index += 1) {
    out += String.fromCharCode(bytes[index]!);
  }
  return out;
}

/** Returns the index just after a (...) literal string, honouring escapes and nesting. */
function skipLiteralString(bytes: Uint8Array, start: number): number {
  let depth = 0;
  let index = start;
  while (index < bytes.length) {
    const byte = bytes[index]!;
    if (byte === 0x5c) {
      index += 2;
      continue;
    }
    if (byte === 0x28) {
      depth += 1;
    } else if (byte === 0x29) {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
    index += 1;
  }
  return bytes.length;
}

/** Skips an array or dictionary composite token, returning the index just past its end. */
function skipComposite(bytes: Uint8Array, start: number): number {
  let index = start;
  let arrayDepth = 0;
  let dictDepth = 0;
  while (index < bytes.length) {
    const byte = bytes[index]!;
    if (byte === 0x25) {
      while (index < bytes.length && bytes[index] !== 10 && bytes[index] !== 13) {
        index += 1;
      }
      continue;
    }
    if (byte === 0x28) {
      index = skipLiteralString(bytes, index);
      continue;
    }
    if (byte === 0x3c) {
      if (bytes[index + 1] === 0x3c) {
        dictDepth += 1;
        index += 2;
        continue;
      }
      index += 1;
      while (index < bytes.length && bytes[index] !== 0x3e) {
        index += 1;
      }
      index += 1;
      continue;
    }
    if (byte === 0x3e && bytes[index + 1] === 0x3e) {
      dictDepth -= 1;
      index += 2;
      if (arrayDepth === 0 && dictDepth <= 0) {
        return index;
      }
      continue;
    }
    if (byte === 0x5b) {
      arrayDepth += 1;
    } else if (byte === 0x5d) {
      arrayDepth -= 1;
      if (arrayDepth === 0 && dictDepth <= 0) {
        return index + 1;
      }
    }
    index += 1;
  }
  return bytes.length;
}

function skipInlineImage(bytes: Uint8Array, start: number): number {
  // Find the ID keyword that starts the image data.
  let index = start;
  while (index < bytes.length) {
    while (index < bytes.length && isWhitespace(bytes[index]!)) {
      index += 1;
    }
    const wordStart = index;
    while (index < bytes.length && !isDelimiter(bytes[index]!)) {
      index += 1;
    }
    const word = ascii(bytes, wordStart, index);
    if (word === 'ID') {
      break;
    }
    if (word.length === 0) {
      index += 1;
    }
  }
  // Skip the single whitespace byte after ID, then search for whitespace + EI + delimiter.
  index += 1;
  while (index + 2 <= bytes.length) {
    if (
      isWhitespace(bytes[index]!) &&
      bytes[index + 1] === 0x45 &&
      bytes[index + 2] === 0x49 &&
      (index + 3 >= bytes.length || isDelimiter(bytes[index + 3]!) || isWhitespace(bytes[index + 3]!))
    ) {
      return index + 3;
    }
    index += 1;
  }
  return bytes.length;
}

function tokenize(bytes: Uint8Array): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < bytes.length) {
    const byte = bytes[index]!;
    if (isWhitespace(byte)) {
      index += 1;
      continue;
    }
    if (byte === 0x25) {
      while (index < bytes.length && bytes[index] !== 10 && bytes[index] !== 13) {
        index += 1;
      }
      continue;
    }
    const start = index;
    if (byte === 0x28) {
      index = skipLiteralString(bytes, index);
      tokens.push({ type: 'operand', start, end: index, word: '', number: null });
      continue;
    }
    if (byte === 0x3c && bytes[index + 1] === 0x3c) {
      index = skipComposite(bytes, index);
      tokens.push({ type: 'operand', start, end: index, word: '', number: null });
      continue;
    }
    if (byte === 0x3c) {
      // Hex string: <002E>.
      index += 1;
      while (index < bytes.length && bytes[index] !== 0x3e) {
        index += 1;
      }
      index += 1;
      tokens.push({ type: 'operand', start, end: index, word: '', number: null });
      continue;
    }
    if (byte === 0x5b) {
      index = skipComposite(bytes, index);
      tokens.push({ type: 'operand', start, end: index, word: '', number: null });
      continue;
    }
    if (byte === 0x2f) {
      index += 1;
      while (index < bytes.length && !isDelimiter(bytes[index]!)) {
        index += 1;
      }
      tokens.push({ type: 'operand', start, end: index, word: '', number: null });
      continue;
    }
    if (byte === 0x29 || byte === 0x3e || byte === 0x5d || byte === 0x7b || byte === 0x7d) {
      index += 1;
      continue;
    }
    while (index < bytes.length && !isDelimiter(bytes[index]!)) {
      index += 1;
    }
    const word = ascii(bytes, start, index);
    const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word) ? Number(word) : Number.NaN;
    if (Number.isFinite(numeric)) {
      tokens.push({ type: 'operand', start, end: index, word, number: numeric });
    } else {
      tokens.push({ type: 'operator', start, end: index, word, number: null });
      if (word === 'BI') {
        index = skipInlineImage(bytes, index);
      }
    }
  }
  return tokens;
}

/** pdf.js matrix multiply for [a, b, c, d, e, f] arrays (applies m1 then m2). */
function multiply(m1: readonly number[], m2: readonly number[]): Matrix {
  return [
    m1[0]! * m2[0]! + m1[2]! * m2[1]!,
    m1[1]! * m2[0]! + m1[3]! * m2[1]!,
    m1[0]! * m2[2]! + m1[2]! * m2[3]!,
    m1[1]! * m2[2]! + m1[3]! * m2[3]!,
    m1[0]! * m2[4]! + m1[2]! * m2[5]! + m1[4]!,
    m1[1]! * m2[4]! + m1[3]! * m2[5]! + m1[5]!,
  ];
}

function insideRect(x: number, y: number, rect: PdfRect, tolerance = 2): boolean {
  return (
    x >= rect.x - tolerance &&
    x <= rect.x + rect.width + tolerance &&
    y >= rect.y - tolerance &&
    y <= rect.y + rect.height + tolerance
  );
}

/**
 * Blanks out text-showing operators whose text origin falls inside `rect` (PDF user space).
 * The returned bytes have the same length as the input; ranges are overwritten with spaces.
 */
export function removeTextAtRect(
  contentBytes: Uint8Array,
  rect: PdfRect,
  origins?: TextOperatorOrigin[],
): TextRemovalResult {
  const tokens = tokenize(contentBytes);
  const output = contentBytes.slice();
  let removed = 0;
  const mask = (start: number, end: number): void => {
    for (let index = start; index < end; index += 1) {
      output[index] = 0x20;
    }
  };

  let ctm: Matrix = IDENTITY.slice() as Matrix;
  const stack: Matrix[] = [];
  let textMatrix: Matrix = IDENTITY.slice() as Matrix;
  let lineX = 0;
  let lineY = 0;
  let textX = 0;
  let textY = 0;
  let leading = 0;
  let textRise = 0;
  let operands: Token[] = [];

  const numberOf = (token: Token | undefined): number =>
    token && token.type === 'operand' && token.number !== null ? token.number : Number.NaN;
  const numbers = (): number[] => operands.map((token) => numberOf(token));
  const moveLine = (tx: number, ty: number): void => {
    lineX += tx;
    lineY += ty;
    textX = lineX;
    textY = lineY;
  };
  const maybeMaskShow = (operator: Token): void => {
    const matrix = multiply(multiply(ctm, textMatrix), [1, 0, 0, 1, textX, textY + textRise]);
    const startX = matrix[4];
    const startY = matrix[5];
    if (origins) {
      origins.push({ x: startX, y: startY, operator: operator.word });
    }
    if (insideRect(startX, startY, rect)) {
      const first = operands[0];
      const maskStart = first ? first.start : operator.start;
      if (operator.end > maskStart) {
        mask(maskStart, operator.end);
        removed += 1;
      }
    }
  };

  for (const token of tokens) {
    if (token.type === 'operand') {
      operands.push(token);
      continue;
    }
    const op = token.word;
    switch (op) {
      case 'q':
        stack.push(ctm.slice() as Matrix);
        break;
      case 'Q':
        ctm = (stack.pop() ?? IDENTITY.slice()) as Matrix;
        break;
      case 'cm': {
        const args = numbers();
        if (args.length >= 6) {
          ctm = multiply(ctm, args.slice(-6));
        }
        break;
      }
      case 'BT':
        textMatrix = IDENTITY.slice() as Matrix;
        lineX = 0;
        lineY = 0;
        textX = 0;
        textY = 0;
        break;
      case 'ET':
        break;
      case 'Tm': {
        const args = numbers();
        if (args.length >= 6) {
          textMatrix = args.slice(-6) as Matrix;
          lineX = 0;
          lineY = 0;
          textX = 0;
          textY = 0;
        }
        break;
      }
      case 'Td': {
        const args = numbers();
        moveLine(args[0] ?? 0, args[1] ?? 0);
        break;
      }
      case 'TD': {
        const args = numbers();
        leading = -(args[1] ?? 0);
        moveLine(args[0] ?? 0, args[1] ?? 0);
        break;
      }
      case 'TL':
        leading = numbers()[0] ?? leading;
        break;
      case 'T*':
        moveLine(0, -leading);
        break;
      case 'Ts':
        textRise = numbers()[0] ?? textRise;
        break;
      case "'":
        moveLine(0, -leading);
        maybeMaskShow(token);
        break;
      case '"': {
        const args = numbers();
        moveLine(0, -leading);
        maybeMaskShow(token);
        void args;
        break;
      }
      case 'Tj':
      case 'TJ':
        maybeMaskShow(token);
        break;
      default:
        break;
    }
    operands = [];
  }
  return { bytes: output, removed };
}
