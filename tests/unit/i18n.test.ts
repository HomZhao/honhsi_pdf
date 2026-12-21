import { describe, expect, it } from 'vitest';
import { LANGUAGE_IDS, isLanguageId } from '../../src/shared/protocol';
import {
  LANGUAGE_NATIVE_NAMES,
  MESSAGES,
  formatLocalizedBookmarkDate,
  getMessages,
  localizedZoomLabel,
  matchSystemLanguage,
  parseStoredLanguagePreference,
  resolveLanguagePreference,
  resolveSystemLanguage,
} from '../../src/shared/i18n';

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') {
    return { [prefix]: value };
  }
  if (typeof value === 'function') {
    return { [prefix]: 'function' };
  }
  if (value && typeof value === 'object') {
    const result: Record<string, string> = {};
    for (const [key, child] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${key}` : key;
      Object.assign(result, flatten(child, path));
    }
    return result;
  }
  return {};
}

describe('language identifiers', () => {
  it('offers Simplified Chinese, Traditional Chinese, English, Korean and Japanese', () => {
    expect([...LANGUAGE_IDS]).toEqual(['zh-CN', 'zh-TW', 'en', 'ko', 'ja']);
    for (const language of LANGUAGE_IDS) {
      expect(isLanguageId(language)).toBe(true);
      expect(LANGUAGE_NATIVE_NAMES[language].length).toBeGreaterThan(0);
    }
    expect(isLanguageId('zh-cn')).toBe(false);
    expect(isLanguageId('fr')).toBe(false);
    expect(isLanguageId(undefined)).toBe(false);
  });

  it('falls back to Simplified Chinese for unknown or missing settings', () => {
    expect(getMessages('not-a-language')).toBe(MESSAGES['zh-CN']);
    expect(getMessages(undefined)).toBe(MESSAGES['zh-CN']);
    expect(getMessages('ja')).toBe(MESSAGES.ja);
  });
});

describe('translation catalogs', () => {
  it('have identical, complete keys in every language', () => {
    const base = flatten(MESSAGES['zh-CN']);
    const baseKeys = Object.keys(base).sort();
    for (const language of LANGUAGE_IDS) {
      const catalog = flatten(MESSAGES[language]);
      expect(Object.keys(catalog).sort(), language).toEqual(baseKeys);
      for (const [key, value] of Object.entries(catalog)) {
        if (typeof value === 'string') {
          expect(value.trim().length, `${language}.${key}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('returns non-empty localized strings from message functions', () => {
    for (const language of LANGUAGE_IDS) {
      const t = MESSAGES[language];
      const samples = [
        t.pageStatus(2, 8),
        t.pageFallback(3),
        t.jumpToPage(4),
        t.openExternalLabel('https://example.com'),
        t.theme.autoDesc(t.theme.kindDark),
        t.theme.buttonAria('X'),
        t.zoom.presetAria(150),
        t.zoom.buttonAria('X', '100%'),
        t.zoom.buttonTitle('100%'),
        t.loading.progressRead('1 KB', '2 KB'),
        t.loading.layoutProgress(1, 2),
        t.nav.pageRange(10),
        t.nav.currentPageAria(10),
        t.bookmarks.editButtonAria(3),
        t.bookmarks.addedToast(3),
        t.bookmarks.deleteToast(3),
        t.bookmarks.date.minutesAgo(5),
        t.bookmarks.date.today('09:30'),
        t.bookmarks.date.yesterday('09:30'),
        t.bookmarks.date.monthDay(6, 21),
        t.bookmarks.date.yearMonthDay(2026, 6, 21),
        t.outline.progressAnalyzing(50),
        t.outline.summaryIntelligent(5, 'X'),
        t.outline.summaryBuiltin(5),
        t.outline.entryTitle('Title', 5),
        t.outline.generatedToast(5, 'X'),
        t.language.buttonAria('English'),
        t.language.switched('English'),
        t.host.actionFailed('X'),
      ];
      for (const sample of samples) {
        expect(sample.trim().length, language).toBeGreaterThan(0);
      }
    }
  });

  it('localizes zoom labels and bookmark timestamps', () => {
    expect(localizedZoomLabel(MESSAGES.en, 'fit-width', 100)).toBe('Fit width');
    expect(localizedZoomLabel(MESSAGES.ja, 'fit-page', 100)).toBe('ページに合わせる');
    expect(localizedZoomLabel(MESSAGES.ko, 'custom', 125.4)).toBe('125%');
    expect(localizedZoomLabel(MESSAGES['zh-TW'], 'fit-width', 100)).toBe('適合寬度');
    expect(localizedZoomLabel(MESSAGES['zh-CN'], 'fit-page', 100)).toBe('适合页面');

    const now = new Date(2026, 5, 21, 15, 30, 0).getTime();
    expect(formatLocalizedBookmarkDate(now - 10_000, MESSAGES.en.bookmarks.date, now)).toBe('Saved just now');
    expect(formatLocalizedBookmarkDate(now - 8 * 60_000, MESSAGES.en.bookmarks.date, now)).toBe('Saved 8 min ago');
    const today = new Date(2026, 5, 21, 9, 5, 0).getTime();
    expect(formatLocalizedBookmarkDate(today, MESSAGES.en.bookmarks.date, now)).toBe('Saved today at 09:05');
    const yesterday = new Date(2026, 5, 20, 22, 40, 0).getTime();
    expect(formatLocalizedBookmarkDate(yesterday, MESSAGES.ja.bookmarks.date, now)).toBe('昨日 22:40 に保存');
    const earlier = new Date(2026, 2, 8, 10, 0, 0).getTime();
    expect(formatLocalizedBookmarkDate(earlier, MESSAGES.ko.bookmarks.date, now)).toBe('3월 8일 저장');
    const lastYear = new Date(2025, 11, 31, 23, 0, 0).getTime();
    expect(formatLocalizedBookmarkDate(lastYear, MESSAGES['zh-TW'].bookmarks.date, now)).toBe('2025年12月31日收藏');
    expect(formatLocalizedBookmarkDate(lastYear, MESSAGES['zh-CN'].bookmarks.date, now)).toBe('2025年12月31日收藏');
  });
});

describe('language preference resolution', () => {
  it('maps system and VS Code locales to the supported languages', () => {
    expect(matchSystemLanguage('zh-CN')).toBe('zh-CN');
    expect(matchSystemLanguage('zh_CN')).toBe('zh-CN');
    expect(matchSystemLanguage('zh-Hans-CN')).toBe('zh-CN');
    expect(matchSystemLanguage('zh-TW')).toBe('zh-TW');
    expect(matchSystemLanguage('zh_Hant_TW')).toBe('zh-TW');
    expect(matchSystemLanguage('zh-HK')).toBe('zh-TW');
    expect(matchSystemLanguage('en-US')).toBe('en');
    expect(matchSystemLanguage('en')).toBe('en');
    expect(matchSystemLanguage('ko-KR')).toBe('ko');
    expect(matchSystemLanguage('ja-JP')).toBe('ja');
    expect(matchSystemLanguage('fr-FR')).toBeNull();
    expect(matchSystemLanguage(undefined)).toBeNull();
    expect(resolveSystemLanguage(['fr-FR', 'zh-TW'])).toBe('zh-TW');
    expect(resolveSystemLanguage('de-DE')).toBe('en');
    expect(resolveSystemLanguage(['de-DE', 'en-GB'], 'zh-CN')).toBe('en');
  });

  it('parses remembered language records and rejects malformed ones', () => {
    expect(parseStoredLanguagePreference({ setting: 'auto', configured: 'auto' })).toEqual({
      setting: 'auto',
      configured: 'auto',
    });
    // Legacy record written by the first implementation.
    expect(parseStoredLanguagePreference({ language: 'en', configured: 'zh-CN' })).toEqual({
      setting: 'en',
      configured: 'zh-CN',
    });
    expect(parseStoredLanguagePreference({ language: 'ko', configured: 'nope' })).toEqual({
      setting: 'ko',
      configured: null,
    });
    expect(parseStoredLanguagePreference('ja')).toEqual({ setting: 'ja', configured: null });
    expect(parseStoredLanguagePreference('auto')).toEqual({ setting: 'auto', configured: null });
    expect(parseStoredLanguagePreference(null)).toBeNull();
    expect(parseStoredLanguagePreference({ language: 'fr' })).toBeNull();
    expect(parseStoredLanguagePreference({ setting: 'fr' })).toBeNull();
    expect(parseStoredLanguagePreference(['en'])).toBeNull();
  });

  it('follows the system language by default', () => {
    expect(
      resolveLanguagePreference({ explicit: null, stored: null, systemLanguage: 'ko' }),
    ).toEqual({ setting: 'auto', language: 'ko', remembered: null });
    expect(
      resolveLanguagePreference({ explicit: null, stored: null, systemLanguage: 'zh-TW' }),
    ).toEqual({ setting: 'auto', language: 'zh-TW', remembered: null });
    expect(
      resolveLanguagePreference({
        explicit: 'auto',
        stored: null,
        systemLanguage: 'ja',
      }),
    ).toEqual({
      setting: 'auto',
      language: 'ja',
      remembered: { setting: 'auto', configured: 'auto' },
    });
    expect(
      resolveLanguagePreference({ explicit: 'ja', stored: null, systemLanguage: 'zh-CN' }),
    ).toEqual({ setting: 'ja', language: 'ja', remembered: { setting: 'ja', configured: 'ja' } });
  });

  it('keeps the remembered language when the setting could not be written', () => {
    // Right after an upgrade VS Code can still cache the old manifest, so the setting
    // stays absent/default while the reader already remembered English.
    const stored = { setting: 'en' as const, configured: null };
    expect(
      resolveLanguagePreference({ explicit: null, stored, systemLanguage: 'zh-CN' }),
    ).toEqual({ setting: 'en', language: 'en', remembered: null });
    expect(
      resolveLanguagePreference({
        explicit: 'zh-CN',
        stored: { setting: 'en', configured: 'zh-CN' },
        systemLanguage: 'zh-CN',
      }),
    ).toEqual({ setting: 'en', language: 'en', remembered: null });
  });

  it('adopts an explicit setting that was edited outside the reader', () => {
    expect(
      resolveLanguagePreference({
        explicit: 'ko',
        stored: { setting: 'en', configured: 'en' },
        systemLanguage: 'zh-CN',
      }),
    ).toEqual({ setting: 'ko', language: 'ko', remembered: { setting: 'ko', configured: 'ko' } });
    // Choosing "follow system" in settings switches back to the system language.
    expect(
      resolveLanguagePreference({
        explicit: 'auto',
        stored: { setting: 'en', configured: 'en' },
        systemLanguage: 'zh-CN',
      }),
    ).toEqual({
      setting: 'auto',
      language: 'zh-CN',
      remembered: { setting: 'auto', configured: 'auto' },
    });
    // A remembered auto choice resolves against the current system language each time.
    expect(
      resolveLanguagePreference({
        explicit: null,
        stored: { setting: 'auto', configured: null },
        systemLanguage: 'ja',
      }),
    ).toEqual({ setting: 'auto', language: 'ja', remembered: null });
  });
});
