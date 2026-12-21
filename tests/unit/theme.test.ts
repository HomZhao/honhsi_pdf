import { describe, expect, it } from 'vitest';
import {
  AUTO_THEME_ENV,
  THEME_DEFINITIONS,
  applyPaletteToImageData,
  contrastRatio,
  cssRgb,
  getViewerColors,
  mixRgb,
  parseCssColor,
  relativeLuminance,
  resolveTheme,
  resolveThemePrimaryColor,
  rgbToCss,
} from '../../src/webview/theme';

describe('parseCssColor', () => {
  it('parses hex colors with and without alpha', () => {
    expect(parseCssColor('#1e1e1e')).toEqual({ r: 30, g: 30, b: 30 });
    expect(parseCssColor('#FFF')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseCssColor('#0f08')).toEqual({ r: 0, g: 255, b: 0 });
    expect(parseCssColor('#112233cc')).toEqual({ r: 17, g: 34, b: 51 });
  });

  it('parses rgb() and rgba() in comma and space syntax', () => {
    expect(parseCssColor('rgb(12, 34, 56)')).toEqual({ r: 12, g: 34, b: 56 });
    expect(parseCssColor('rgba(12, 34, 56, 0.5)')).toEqual({ r: 12, g: 34, b: 56 });
    expect(parseCssColor('rgb(12 34 56 / 60%)')).toEqual({ r: 12, g: 34, b: 56 });
    expect(parseCssColor('rgb(100%, 50%, 0%)')).toEqual({ r: 255, g: 128, b: 0 });
  });

  it('handles named basics and rejects unsupported values', () => {
    expect(parseCssColor(' white ')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseCssColor('BLACK')).toEqual({ r: 0, g: 0, b: 0 });
    for (const invalid of [undefined, null, '', 'transparent', 'var(--x)', '#12', '#ggg', 'rgb(1,2)']) {
      expect(parseCssColor(invalid)).toBeNull();
    }
  });

  it('clamps out-of-range numeric channels', () => {
    expect(parseCssColor('rgb(999, -20, 128)')).toEqual({ r: 255, g: 0, b: 128 });
  });
});

describe('theme presets', () => {
  it('defines six distinct, readable presets', () => {
    expect(THEME_DEFINITIONS.map((theme) => theme.id)).toEqual([
      'paper',
      'sepia',
      'warm',
      'sage',
      'mist',
      'midnight',
    ]);
    expect(new Set(THEME_DEFINITIONS.map((theme) => theme.name)).size).toBe(6);
    for (const definition of THEME_DEFINITIONS) {
      expect(contrastRatio(definition.paper, definition.ink)).toBeGreaterThanOrEqual(7);
    }
  });

  it('marks only the midnight preset as dark', () => {
    for (const definition of THEME_DEFINITIONS) {
      const resolved = resolveTheme(definition.id);
      expect(resolved.id).toBe(definition.id);
      expect(resolved.dark).toBe(definition.id === 'midnight');
      expect(resolved.paper).toEqual(definition.paper);
      expect(resolved.ink).toEqual(definition.ink);
    }
  });
});

describe('resolveTheme auto mode', () => {
  it('uses the editor background and foreground colors supplied by VS Code', () => {
    const resolved = resolveTheme('auto', {
      kind: 'dark',
      editorBackground: '#1f2430',
      editorForeground: '#d6dae5',
    });
    expect(resolved).toMatchObject({
      id: 'auto',
      paper: { r: 31, g: 36, b: 48 },
      ink: { r: 214, g: 218, b: 229 },
      dark: true,
    });
  });

  it('uses accessible fallbacks when CSS variables are absent or unreadable', () => {
    expect(resolveTheme('auto', { kind: 'light' })).toMatchObject({
      paper: { r: 255, g: 255, b: 255 },
      ink: { r: 31, g: 31, b: 31 },
      dark: false,
    });
    expect(resolveTheme('auto', { kind: 'dark', editorBackground: 'banana' })).toMatchObject({
      paper: { r: 30, g: 30, b: 30 },
      ink: { r: 212, g: 212, b: 212 },
      dark: true,
    });
    expect(resolveTheme('auto', { kind: 'high-contrast' }).dark).toBe(true);
    expect(resolveTheme('auto', AUTO_THEME_ENV).dark).toBe(false);
  });
});

describe('resolveThemePrimaryColor', () => {
  it('uses the host accent for auto and falls back to VS Code blue', () => {
    const environment = {
      kind: 'dark' as const,
      editorBackground: '#1f2430',
      editorForeground: '#d6dae5',
      accentColor: '#007acc',
    };
    expect(resolveThemePrimaryColor('auto', environment)).toEqual({ r: 0, g: 122, b: 204 });
    expect(resolveThemePrimaryColor('auto', { kind: 'light' })).toEqual({ r: 0, g: 120, b: 212 });
    expect(
      resolveThemePrimaryColor('auto', { kind: 'light', accentColor: 'not-a-color' }),
    ).toEqual({ r: 0, g: 120, b: 212 });
  });

  it('uses the preset paper as its dominant color and ignores the host accent', () => {
    const environment = {
      kind: 'dark' as const,
      editorBackground: '#1e1e1e',
      editorForeground: '#d4d4d4',
      accentColor: '#007acc',
    };
    for (const definition of THEME_DEFINITIONS) {
      expect(resolveThemePrimaryColor(definition.id, environment)).toEqual(definition.paper);
    }
  });
});

describe('applyPaletteToImageData', () => {
  const paper = { r: 250, g: 240, b: 220 };
  const ink = { r: 40, g: 30, b: 20 };

  it('maps black to ink and white to paper while keeping alpha', () => {
    const data = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 200]);
    applyPaletteToImageData(data, paper, ink);
    expect(Array.from(data.slice(0, 4))).toEqual([40, 30, 20, 255]);
    expect(Array.from(data.slice(4, 8))).toEqual([250, 240, 220, 200]);
  });

  it('interpolates gray values between ink and paper', () => {
    const data = new Uint8ClampedArray([128, 128, 128, 255]);
    applyPaletteToImageData(data, paper, ink, 0);
    expect(data[0]).toBeCloseTo(145, 0);
    expect(data[1]).toBeCloseTo(135, 0);
    expect(data[2]).toBeCloseTo(120, 0);
  });

  it('leaves fully transparent pixels alone', () => {
    const data = new Uint8ClampedArray([255, 0, 0, 0]);
    applyPaletteToImageData(data, paper, ink);
    expect(Array.from(data)).toEqual([255, 0, 0, 0]);
  });

  it('retains a controlled amount of chroma for colored content', () => {
    const source = new Uint8ClampedArray([220, 40, 40, 255]);
    const tinted = new Uint8ClampedArray(source);
    const grayWeighted = new Uint8ClampedArray(source);
    applyPaletteToImageData(tinted, paper, ink, 0.3);
    applyPaletteToImageData(grayWeighted, paper, ink, 0);
    expect(tinted[0]!).toBeGreaterThan(grayWeighted[0]!);
    expect(tinted[1]!).toBeLessThan(grayWeighted[1]!);
    expect(tinted[0]!).toBeLessThanOrEqual(255);
    expect(tinted[1]!).toBeGreaterThanOrEqual(0);
  });

  it('is safe for dark themes and a large buffer', () => {
    const data = new Uint8ClampedArray(4 * 5000);
    for (let i = 0; i < data.length; i += 4) {
      const level = (i / 4) % 256;
      data[i] = level;
      data[i + 1] = level;
      data[i + 2] = level;
      data[i + 3] = 255;
    }
    const dark = resolveTheme('midnight');
    applyPaletteToImageData(data, dark.paper, dark.ink);
    // In a dark theme the mapping is reversed: black ink becomes the light color,
    // while white paper becomes the dark background.
    expect(Array.from(data.slice(0, 4))).toEqual([211, 217, 226, 255]);
    expect(Array.from(data.slice(255 * 4, 255 * 4 + 4))).toEqual([20, 24, 30, 255]);
    expect(data[128 * 4 + 0]).toBeLessThan(180);
  });
});

describe('color helpers', () => {
  it('computes luminance and contrast consistently', () => {
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 3);
  });

  it('mixes and formats colors', () => {
    expect(mixRgb({ r: 0, g: 100, b: 200 }, { r: 100, g: 200, b: 100 }, 0.5)).toEqual({
      r: 50,
      g: 150,
      b: 150,
    });
    expect(rgbToCss({ r: 1, g: 2, b: 3 })).toBe('#010203');
    expect(rgbToCss({ r: 1, g: 2, b: 3 }, 0.5)).toBe('rgba(1, 2, 3, 0.5)');
    expect(cssRgb({ r: 1.4, g: 2.6, b: 300 })).toBe('rgb(1, 3, 255)');
  });

  it('derives a darker stage for dark themes and tinted stage for light themes', () => {
    const light = resolveTheme('sepia');
    const lightColors = getViewerColors(light);
    expect(lightColors.stage).toMatch(/^#[0-9a-f]{6}$/);
    expect(relativeLuminance(parseCssColor(lightColors.stage)!)).toBeLessThan(
      relativeLuminance(light.paper),
    );

    const dark = resolveTheme('midnight');
    const darkColors = getViewerColors(dark);
    expect(relativeLuminance(parseCssColor(darkColors.stage)!)).toBeLessThan(
      relativeLuminance(dark.paper),
    );
    expect(darkColors.selection).toContain('rgba(');
  });
});
