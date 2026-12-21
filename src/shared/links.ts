/**
 * Pure helpers for PDF link annotations. Shared by the webview, the extension host
 * and unit tests, so this module must stay free of DOM and Node.js globals.
 */

/** Longest external URL accepted from a PDF annotation. */
export const MAX_LINK_URL_LENGTH = 8192;

/**
 * Link schemes that may be handed to the operating system. Everything else
 * (javascript:, file:, data:, custom application schemes, ...) is rejected.
 */
const EXTERNAL_LINK_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'mailto:']);

/**
 * Validates an external link read from a PDF and returns its normalized href.
 * Returns null for malformed values, control characters and unsupported schemes.
 */
export function normalizeExternalLink(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_LINK_URL_LENGTH) {
    return null;
  }
  // URL parsing silently strips some ASCII whitespace; reject it explicitly instead.
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (!EXTERNAL_LINK_PROTOCOLS.has(url.protocol)) {
    return null;
  }
  if ((url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length === 0) {
    return null;
  }
  if (url.protocol === 'mailto:' && url.pathname.length === 0) {
    return null;
  }
  return url.href;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Extracts the vertical destination coordinate from a PDF.js destination array.
 * Supports the destination kinds that carry a top edge (XYZ, FitH, FitBH, FitR).
 * Coordinates are PDF user-space units, measured from the bottom of the page.
 */
export function destinationTopCoordinate(destination: readonly unknown[]): number | null {
  if (destination.length < 2) {
    return null;
  }
  const fit = destination[1];
  let name: string | null = null;
  if (typeof fit === 'string') {
    name = fit;
  } else if (isRecord(fit) && typeof fit.name === 'string') {
    name = fit.name;
  }
  if (name === null) {
    return null;
  }
  name = name.replace(/^\//, '');
  let top: unknown;
  switch (name) {
    case 'XYZ':
      top = destination[3];
      break;
    case 'FitH':
    case 'FitBH':
      top = destination[2];
      break;
    case 'FitR':
      top = destination[5];
      break;
    default:
      return null;
  }
  return typeof top === 'number' && Number.isFinite(top) ? top : null;
}

/** Resolves the standard PDF named actions that simply move through the document. */
export function resolveNamedActionPage(
  action: string,
  currentPage: number,
  totalPages: number,
): number | null {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return null;
  }
  const current = Math.min(Math.max(1, Math.trunc(currentPage) || 1), totalPages);
  switch (action) {
    case 'FirstPage':
      return 1;
    case 'LastPage':
      return totalPages;
    case 'NextPage':
      return Math.min(totalPages, current + 1);
    case 'PrevPage':
      return Math.max(1, current - 1);
    default:
      return null;
  }
}
