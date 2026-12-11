import { describe, expect, it } from 'vitest';
import { gzipSync, strToU8 } from 'fflate';
import html from '../../index.html?raw';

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

  it('stays under 5.5 KB gzipped', () => {
    // 5 KB until the donation line and its German and Arabic text were added (v0.26.2).
    expect(gzipSync(strToU8(welcome)).length).toBeLessThanOrEqual(5.5 * 1024);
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
});
