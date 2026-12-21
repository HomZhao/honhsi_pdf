import type { ThemeId } from '../shared/protocol';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export type PresetThemeId = Exclude<ThemeId, 'auto'>;

export interface ThemeDefinition {
  id: PresetThemeId;
  name: string;
  description: string;
  paper: Rgb;
  ink: Rgb;
}

export interface ThemeEnvironment {
  kind: 'light' | 'dark' | 'high-contrast';
  editorBackground?: string;
  editorForeground?: string;
  /** VS Code's primary accent (button background), used for the auto-theme dot. */
  accentColor?: string;
}

export interface ResolvedTheme {
  /** The selected setting. `auto` remains `auto` even after it is resolved to concrete colors. */
  id: ThemeId;
  paper: Rgb;
  ink: Rgb;
  dark: boolean;
  chromaWeight: number;
}

export interface ViewerColors {
  stage: string;
  border: string;
  shadow: string;
  selection: string;
}

const rgb = (r: number, g: number, b: number): Rgb => ({ r, g, b });

export const THEME_DEFINITIONS: readonly ThemeDefinition[] = [
  {
    id: 'paper',
    name: '素白',
    description: '清爽纸白 · 墨色文字',
    paper: rgb(255, 253, 248),
    ink: rgb(39, 36, 31),
  },
  {
    id: 'sepia',
    name: '羊皮纸',
    description: '温暖米黄 · 深棕墨色',
    paper: rgb(244, 236, 216),
    ink: rgb(62, 49, 36),
  },
  {
    id: 'warm',
    name: '晨杏',
    description: '柔和杏色 · 温暖耐读',
    paper: rgb(253, 240, 221),
    ink: rgb(74, 49, 36),
  },
  {
    id: 'sage',
    name: '青笺',
    description: '低饱和青绿 · 舒缓双眼',
    paper: rgb(226, 237, 227),
    ink: rgb(37, 59, 47),
  },
  {
    id: 'mist',
    name: '雾蓝',
    description: '冷静雾蓝 · 专注阅读',
    paper: rgb(231, 239, 244),
    ink: rgb(36, 52, 66),
  },
  {
    id: 'midnight',
    name: '夜读',
    description: '深色纸张 · 柔光文字',
    paper: rgb(20, 24, 30),
    ink: rgb(211, 217, 226),
  },
];

export const AUTO_THEME_ENV: ThemeEnvironment = {
  kind: 'light',
  editorBackground: '#ffffff',
  editorForeground: '#1f1f1f',
};

export function isPresetThemeId(value: unknown): value is PresetThemeId {
  return THEME_DEFINITIONS.some((definition) => definition.id === value);
}

export function getThemeDefinition(id: PresetThemeId): ThemeDefinition {
  const definition = THEME_DEFINITIONS.find((item) => item.id === id);
  if (!definition) {
    throw new Error(`Unknown theme preset: ${id}`);
  }
  return definition;
}

function clampChannel(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function channelFromCssNumber(raw: string): number | null {
  const text = raw.trim();
  if (text.endsWith('%')) {
    const value = Number.parseFloat(text.slice(0, -1));
    return Number.isFinite(value) ? clampChannel((value / 100) * 255) : null;
  }
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? clampChannel(value) : null;
}

/**
 * Parses the CSS color formats VS Code themes use for their workbench colors.
 * Alpha is intentionally ignored: theme editor backgrounds/foregrounds are opaque.
 */
export function parseCssColor(input: string | undefined | null): Rgb | null {
  if (typeof input !== 'string') {
    return null;
  }
  const value = input.trim().toLowerCase();
  if (!value) {
    return null;
  }
  if (value === 'white') {
    return rgb(255, 255, 255);
  }
  if (value === 'black') {
    return rgb(0, 0, 0);
  }

  const hex = /^#([0-9a-f]{3,8})$/.exec(value)?.[1];
  if (hex) {
    if (hex.length === 3 || hex.length === 4) {
      return rgb(
        Number.parseInt(hex[0]! + hex[0]!, 16),
        Number.parseInt(hex[1]! + hex[1]!, 16),
        Number.parseInt(hex[2]! + hex[2]!, 16),
      );
    }
    if (hex.length === 6 || hex.length === 8) {
      return rgb(
        Number.parseInt(hex.slice(0, 2), 16),
        Number.parseInt(hex.slice(2, 4), 16),
        Number.parseInt(hex.slice(4, 6), 16),
      );
    }
    return null;
  }

  const functional = /^rgba?\((.+)\)$/.exec(value)?.[1];
  if (!functional) {
    return null;
  }
  const [colorPart] = functional.split('/');
  const components = colorPart!
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (components.length < 3) {
    return null;
  }
  const channels = components.slice(0, 3).map(channelFromCssNumber);
  if (channels.some((channel) => channel === null)) {
    return null;
  }
  return rgb(channels[0]!, channels[1]!, channels[2]!);
}

function toLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance in the range 0..1. */
export function relativeLuminance(color: Rgb): number {
  return 0.2126 * toLinear(color.r) + 0.7152 * toLinear(color.g) + 0.0722 * toLinear(color.b);
}

/** WCAG contrast ratio, from 1 (identical) to 21 (black on white). */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const lighter = Math.max(relativeLuminance(a), relativeLuminance(b));
  const darker = Math.min(relativeLuminance(a), relativeLuminance(b));
  return (lighter + 0.05) / (darker + 0.05);
}

export function rgbToCss(color: Rgb, alpha = 1): string {
  if (alpha >= 1) {
    return `#${[color.r, color.g, color.b]
      .map((channel) => clampChannel(channel).toString(16).padStart(2, '0'))
      .join('')}`;
  }
  return `rgba(${clampChannel(color.r)}, ${clampChannel(color.g)}, ${clampChannel(color.b)}, ${alpha})`;
}

export function mixRgb(from: Rgb, to: Rgb, amount: number): Rgb {
  const t = Math.min(1, Math.max(0, amount));
  return rgb(
    clampChannel(from.r + (to.r - from.r) * t),
    clampChannel(from.g + (to.g - from.g) * t),
    clampChannel(from.b + (to.b - from.b) * t),
  );
}

/** Resolve a theme setting into concrete paper and ink colors. */
export function resolveTheme(theme: ThemeId, environment: ThemeEnvironment = AUTO_THEME_ENV): ResolvedTheme {
  if (theme !== 'auto') {
    const definition = getThemeDefinition(theme);
    return {
      id: theme,
      paper: definition.paper,
      ink: definition.ink,
      dark: relativeLuminance(definition.paper) < 0.25,
      chromaWeight: 0.3,
    };
  }

  const darkEnvironment = environment.kind !== 'light';
  const fallbackPaper = darkEnvironment ? rgb(30, 30, 30) : rgb(255, 255, 255);
  const fallbackInk = darkEnvironment ? rgb(212, 212, 212) : rgb(31, 31, 31);
  const paper = parseCssColor(environment.editorBackground) ?? fallbackPaper;
  const ink = parseCssColor(environment.editorForeground) ?? fallbackInk;
  return {
    id: 'auto',
    paper,
    ink,
    dark: relativeLuminance(paper) < 0.25,
    chromaWeight: 0.3,
  };
}

/**
 * The single primary color shown in the theme button's dot.
 * - `auto` follows VS Code itself and uses the host theme's primary accent
 *   (`--vscode-button-background`), falling back to VS Code's default blue.
 * - A preset theme uses its paper color, the dominant color of that palette.
 */
export function resolveThemePrimaryColor(
  theme: ThemeId,
  environment: ThemeEnvironment = AUTO_THEME_ENV,
  resolved: ResolvedTheme = resolveTheme(theme, environment),
): Rgb {
  if (theme === 'auto') {
    return parseCssColor(environment.accentColor) ?? rgb(0, 120, 212);
  }
  return resolved.paper;
}

/**
 * Turns a rendered white-paper PDF page into a themed page.
 * Luminance decides where a pixel lands between ink and paper, while up to 30% of the
 * original color deviation is kept so highlights, charts, and stamps remain recognizable.
 * Operates in place on RGBA data (the format returned by CanvasRenderingContext2D).
 */
export function applyPaletteToImageData(
  data: Uint8ClampedArray,
  paper: Rgb,
  ink: Rgb,
  chromaWeight = 0.3,
): void {
  const lutR = new Float32Array(256);
  const lutG = new Float32Array(256);
  const lutB = new Float32Array(256);
  for (let level = 0; level < 256; level += 1) {
    const t = level / 255;
    lutR[level] = ink.r + (paper.r - ink.r) * t;
    lutG[level] = ink.g + (paper.g - ink.g) * t;
    lutB[level] = ink.b + (paper.b - ink.b) * t;
  }

  const chroma = Math.min(1, Math.max(0, chromaWeight));
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!;
    if (alpha === 0) {
      continue;
    }
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const level = Math.min(255, Math.max(0, Math.round(luminance)));
    data[i] = lutR[level]! + (r - luminance) * chroma;
    data[i + 1] = lutG[level]! + (g - luminance) * chroma;
    data[i + 2] = lutB[level]! + (b - luminance) * chroma;
  }
}

/** Stage, page border, shadow and text-selection colors derived from the page palette. */
export function getViewerColors(theme: ResolvedTheme): ViewerColors {
  const stage = theme.dark
    ? mixRgb(theme.paper, rgb(0, 0, 0), 0.32)
    : mixRgb(theme.paper, rgb(72, 64, 54), 0.13);
  const shadow = theme.dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(52, 42, 30, 0.18)';
  const accent = theme.dark ? rgb(113, 177, 255) : rgb(38, 110, 220);
  return {
    stage: rgbToCss(stage),
    border: rgbToCss(theme.ink, theme.dark ? 0.18 : 0.1),
    shadow,
    selection: rgbToCss(accent, theme.dark ? 0.4 : 0.24),
  };
}

export function cssRgb(color: Rgb): string {
  return `rgb(${clampChannel(color.r)}, ${clampChannel(color.g)}, ${clampChannel(color.b)})`;
}
