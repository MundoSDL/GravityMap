import { describe, expect, it, vi } from 'vitest';
import { gzipSync, strToU8 } from 'fflate';
import html from '../../index.html?raw';
import packageJson from '../../package.json';

/**
 * The welcome screen lives in index.html so it shows before any JavaScript runs.
 * These checks keep it small, accessible and fully translated.
 */

const start = html.indexOf('<!-- Welcome screen');
const end = html.indexOf('<script type="module"');
const welcome = html.slice(start, end);

const i18n = JSON.parse(
  /<script type="application\/json" id="gmw-i18n">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}',
) as Record<string, Record<string, string>>;

const markupKeys = [...html.matchAll(/data-k="([^"]+)"/g)].map((m) => m[1]);

describe('welcome screen (index.html)', () => {
  it('is found', () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
  });

  it('stays under 8.5 KB gzipped', () => {
    // 5 KB until the donation line (v0.26.2), 5.5 KB until the What's new tab, its picture and three more languages of text (v0.29.0).
    expect(gzipSync(strToU8(welcome)).length).toBeLessThanOrEqual(8.5 * 1024);
  });

  it('is labelled as a modal dialog with Start focused first', () => {
    expect(html).toMatch(/id="gmw" role="dialog" aria-modal="true" aria-labelledby="gmw-t"/);
    expect(html).toMatch(/id="gmw-go"[^>]*autofocus/);
  });

  it('has German and Arabic text for every translated element, plus the progress line', () => {
    for (const lang of ['de', 'ar']) {
      expect(Object.keys(i18n[lang] ?? {}).sort()).toEqual(
        [...new Set([...markupKeys, 'l'])].sort(),
      );
      for (const text of Object.values(i18n[lang] ?? {})) expect(text.trim()).not.toBe('');
    }
    expect(i18n.en?.l).toContain('{n}');
    expect(i18n.de?.l).toContain('{n}');
    expect(i18n.ar?.l).toContain('{n}');
  });

  it('loads no images or video and no third-party fonts', () => {
    expect(welcome).not.toMatch(/<img|<video|<picture/);
    // The one outside address is the plain Donate link, which loads nothing until it is clicked.
    const withoutDonateLink = welcome.replace(/<a data-k="supa"[^>]*>/, '');
    expect(withoutDonateLink).not.toMatch(/https?:\/\//);
  });

  it('wraps every storage access in try/catch', () => {
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
    for (const line of scripts.split('\n').filter((l) => l.includes('localStorage'))) {
      expect(line).toMatch(/try \{/);
    }
  });

  it('counts only the app\'s own ./assets/ files as a failed load', () => {
    const early = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
    expect(early).toContain("new URL('assets/', document.baseURI)");
    expect(early).toContain('u.indexOf(own) === 0');
  });

  it('does not show the failure message once the app has started', () => {
    expect(html).toMatch(/fail: function \(\) \{ if \(ready\) return;/);
  });

  describe("What's new tab", () => {
    const news = /<div id="gmw-pn"[\s\S]*?<!-- What's new|<div id="gmw-pn"[\s\S]*?<\/svg>[\s\S]*?<\/ul>[\s\S]*?<\/div>\s*<\/div>/.exec(welcome)?.[0] ?? '';

    it('is a pair of real tabs, Welcome first and What\'s new hidden until picked', () => {
      expect(welcome).toMatch(/role="tablist"/);
      expect(welcome).toMatch(/id="gmw-tw"[^>]*role="tab"[^>]*aria-selected="true"/);
      expect(welcome).toMatch(/id="gmw-tn"[^>]*role="tab"[^>]*aria-selected="false"/);
      expect(welcome).toMatch(/id="gmw-pn" role="tabpanel"[^>]*hidden/);
    });

    it('has a release id in the same shape as the app version, never ahead of it', () => {
      const rel = /var REL = '(\d+)\.(\d+)\.(\d+)'/.exec(html);
      expect(rel).not.toBeNull();
      const [major, minor] = [Number(rel![1]), Number(rel![2])];
      const [pm, pn] = packageJson.version.split('.').map(Number) as [number, number];
      expect(major * 1000 + minor).toBeLessThanOrEqual(pm * 1000 + pn);
      expect(welcome).toContain(`<bdi>${rel![1]}.${rel![2]}.${rel![3]}</bdi>`);
    });

    it('keeps its text in the language blocks and loads nothing from outside', () => {
      for (const k of ['nt', 'nd', 'nb1', 'nb2', 'nb3', 'ntry', 'nok', 'tw', 'tn', 'nv']) {
        expect(markupKeys, k).toContain(k);
        expect(i18n.de?.[k], k).toBeTruthy();
        expect(i18n.ar?.[k], k).toBeTruthy();
      }
      expect(news.length).toBeGreaterThan(200);
      // The picture is drawn in the page and carries no words: it reads the same in every language.
      expect(news).toContain('<svg class="ill"');
      expect(news).not.toMatch(/<text/);
    });

    it('stores the last release seen inside gm.welcome and says so in the data pages', () => {
      expect(html).toContain("(mark ? '@' + mark : '')");
      expect(html).toContain("window.gmNewsStart = fresh && !!s");
    });

    // Runs the real first script of index.html (it decides, before the first paint, who sees what).
    describe('who sees the news (first script)', () => {
      const script = /<script>\s*\/\/ Runs before the first paint[\s\S]*?<\/script>/.exec(html)![0]
        .replace(/^<script>/, '')
        .replace(/<\/script>$/, '');
      const rel = /var REL = '([^']+)'/.exec(script)![1]!;
      const visit = (stored: string | null) => {
        localStorage.clear();
        if (stored !== null) localStorage.setItem('gm.welcome', stored);
        document.documentElement.removeAttribute('data-gmw');
        const w = window as unknown as Record<string, unknown>;
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        new Function(script)();
        return {
          off: document.documentElement.getAttribute('data-gmw') === 'off',
          auto: w.gmNewsAuto,
          start: w.gmNewsStart,
          fresh: w.gmNewsFresh,
        };
      };

      it('shows the screen on What\'s new to a visitor who hid it before this release', () => {
        for (const old of ['hide', 'hide@0.28.0', 'hide@', 'hide@garbage']) {
          expect(visit(old), old).toMatchObject({ off: false, auto: true, start: true, fresh: true });
        }
      });

      it('opens a visitor who never ticked "don\'t show again" on What\'s new, with no auto flag', () => {
        for (const old of ['show', 'show@0.28.0']) {
          expect(visit(old), old).toMatchObject({ off: false, auto: false, start: true, fresh: true });
        }
      });

      it('shows the plain welcome to a first visit', () => {
        expect(visit(null)).toMatchObject({ off: false, auto: false, start: false, fresh: true });
      });

      it('stays out of the way once this release has been seen', () => {
        expect(visit(`hide@${rel}`)).toMatchObject({ off: true, auto: false, start: false, fresh: false });
        expect(visit(`show@${rel}`)).toMatchObject({ off: false, start: false, fresh: false });
      });
    });
  });
});
