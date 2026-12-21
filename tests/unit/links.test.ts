import { describe, expect, it } from 'vitest';
import {
  MAX_LINK_URL_LENGTH,
  destinationTopCoordinate,
  normalizeExternalLink,
  resolveNamedActionPage,
} from '../../src/shared/links';

describe('normalizeExternalLink', () => {
  it('keeps normalized http, https and mailto targets', () => {
    expect(normalizeExternalLink('https://example.com/honhsi?from=pdf&x=1')).toBe(
      'https://example.com/honhsi?from=pdf&x=1',
    );
    expect(normalizeExternalLink('  https://example.com:443/a  ')).toBe('https://example.com/a');
    expect(normalizeExternalLink('http://example.com')).toBe('http://example.com/');
    expect(normalizeExternalLink('HTTPS://Example.COM/Path')).toBe('https://example.com/Path');
    expect(normalizeExternalLink('mailto:reader@example.com')).toBe('mailto:reader@example.com');
    expect(normalizeExternalLink('mailto:reader@example.com?subject=hello%20pdf')).toBe(
      'mailto:reader@example.com?subject=hello%20pdf',
    );
  });

  it('rejects non-string, empty and overlong values', () => {
    expect(normalizeExternalLink(undefined)).toBeNull();
    expect(normalizeExternalLink(null)).toBeNull();
    expect(normalizeExternalLink(42)).toBeNull();
    expect(normalizeExternalLink({ href: 'https://example.com' })).toBeNull();
    expect(normalizeExternalLink('')).toBeNull();
    expect(normalizeExternalLink('   ')).toBeNull();
    expect(normalizeExternalLink(`https://example.com/${'a'.repeat(MAX_LINK_URL_LENGTH)}`)).toBeNull();
  });

  it('rejects unsafe schemes and malformed targets', () => {
    for (const value of [
      'javascript:alert(document.domain)',
      'JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///C:/Windows/System32/calc.exe',
      'ftp://example.com/file.pdf',
      'vscode://ms-vscode.test/command',
      'relative/path.html',
      '//example.com/path',
      'http://',
      'mailto:',
      'https://exa mple.com/',
    ]) {
      expect(normalizeExternalLink(value), value).toBeNull();
    }
  });

  it('rejects embedded control characters', () => {
    expect(normalizeExternalLink('https://example.com/\nnext')).toBeNull();
    expect(normalizeExternalLink('https://example.com/\u0000x')).toBeNull();
    expect(normalizeExternalLink('mailto:reader@example.com\r\nBcc:other@example.com')).toBeNull();
  });
});

describe('destinationTopCoordinate', () => {
  it('reads the top edge from FitH, FitBH, XYZ and FitR destinations', () => {
    expect(destinationTopCoordinate([{ num: 1, gen: 0 }, { name: 'FitH' }, 680])).toBe(680);
    expect(destinationTopCoordinate([{ num: 1, gen: 0 }, { name: 'FitBH' }, 500])).toBe(500);
    expect(destinationTopCoordinate([1, 'FitH', 420])).toBe(420);
    expect(destinationTopCoordinate([1, { name: 'XYZ' }, null, 720, 0])).toBe(720);
    expect(destinationTopCoordinate([1, { name: 'FitR' }, 10, 20, 300, 640])).toBe(640);
  });

  it('returns null when the destination has no usable top edge', () => {
    expect(destinationTopCoordinate([{ num: 1, gen: 0 }, { name: 'Fit' }])).toBeNull();
    expect(destinationTopCoordinate([1, 'FitV', 10])).toBeNull();
    expect(destinationTopCoordinate([1, 'Fit'])).toBeNull();
    expect(destinationTopCoordinate([1, { name: 'XYZ' }, 20, null, 1.5])).toBeNull();
    expect(destinationTopCoordinate([1, 'FitH'])).toBeNull();
    expect(destinationTopCoordinate([1, 'FitH', Number.NaN])).toBeNull();
    expect(destinationTopCoordinate([1, 'Unknown', 100])).toBeNull();
    expect(destinationTopCoordinate([1])).toBeNull();
    expect(destinationTopCoordinate([])).toBeNull();
  });
});

describe('resolveNamedActionPage', () => {
  it('moves to the first, last, next and previous page', () => {
    expect(resolveNamedActionPage('FirstPage', 3, 8)).toBe(1);
    expect(resolveNamedActionPage('LastPage', 3, 8)).toBe(8);
    expect(resolveNamedActionPage('NextPage', 3, 8)).toBe(4);
    expect(resolveNamedActionPage('PrevPage', 3, 8)).toBe(2);
  });

  it('clamps at the document edges', () => {
    expect(resolveNamedActionPage('PrevPage', 1, 8)).toBe(1);
    expect(resolveNamedActionPage('NextPage', 8, 8)).toBe(8);
    expect(resolveNamedActionPage('FirstPage', 99, 8)).toBe(1);
    expect(resolveNamedActionPage('NextPage', 0, 8)).toBe(2);
  });

  it('ignores unknown actions and invalid documents', () => {
    expect(resolveNamedActionPage('Print', 3, 8)).toBeNull();
    expect(resolveNamedActionPage('GoToPage', 3, 8)).toBeNull();
    expect(resolveNamedActionPage('LastPage', 3, 0)).toBeNull();
    expect(resolveNamedActionPage('LastPage', 3, 2.5)).toBeNull();
  });
});
