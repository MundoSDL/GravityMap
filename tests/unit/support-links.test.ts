import { describe, expect, it } from 'vitest';
import { activeSupportLinks, SUPPORT_LINKS, type SupportLink } from '../../src/support/links';
import { CONTENT } from '../../scripts/legal-content';
import { setLocale, t } from '../../src/i18n/index';
import indexHtml from '../../index.html?raw';
import viteConfig from '../../vite.config.ts?raw';
import headers from '../../public/_headers?raw';
import { DATA_ORIGINS } from '../../src/data/csp-origins';

describe('support links', () => {
  it('uses https links only, shown only when set', () => {
    for (const l of SUPPORT_LINKS) expect(l.url === '' || l.url.startsWith('https://')).toBe(true);
    const custom: SupportLink[] = [
      { id: 'kofi', label: 'supportKofi', url: '' },
      { id: 'github', label: 'supportGithub', url: 'https://github.com/sponsors/x' },
    ];
    expect(activeSupportLinks(custom).map((l) => l.id)).toEqual(['github']);
  });

  it('is plain links: the donation sites stay out of the CSP and recipients', () => {
    for (const l of SUPPORT_LINKS.filter((x) => x.url)) {
      expect(DATA_ORIGINS).not.toContain(new URL(l.url).origin);
    }
  });

  it('has text in every language', async () => {
    for (const lang of ['en', 'de', 'ar'] as const) {
      await setLocale(lang);
      for (const key of [
        'supportBody',
        'supportKofi',
        'supportKofiBtn',
        'supportGithub',
        'menuDonate',
      ] as const) {
        expect(t(key).length).toBeGreaterThan(3);
      }
      expect(CONTENT[lang].terms.length).toBeGreaterThanOrEqual(8);
    }
    await setLocale('en');
  });

  it('shows the same Ko-fi page on the welcome screen', () => {
    const kofi = SUPPORT_LINKS.find((l) => l.id === 'kofi');
    expect(kofi?.url).toMatch(/^https:\/\/ko-fi\.com\//);
    expect(indexHtml).toContain(`href="${kofi?.url}" target="_blank" rel="noopener noreferrer"`);
  });

  it('uses no script from Ko-fi (the button is a plain link)', () => {
    const widget = /storage\.ko-fi\.com|kofiwidget|Widget_2/i;
    // The page, the build's policy (which also adds origins outside DATA_ORIGINS) and the headers.
    for (const text of [indexHtml, viteConfig, headers]) expect(text).not.toMatch(widget);
    expect(DATA_ORIGINS.some((o) => o.includes('ko-fi'))).toBe(false);
    // The built policy comes from the config: no Ko-fi origin in any directive.
    expect(viteConfig).not.toMatch(/ko-fi/i);
  });
});
