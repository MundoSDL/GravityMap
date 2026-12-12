import { describe, expect, it } from 'vitest';
import { DATA_ORIGINS, TURNSTILE_ORIGIN } from '../../src/data/csp-origins';

/**
 * The production CSP (vite.config.ts) only allows origins listed in DATA_ORIGINS, while tests
 * and the dev server run without a CSP. This test catches a new provider URL in `src/` that
 * was not added to the list, which would otherwise only fail in production.
 */

/** Every source file's text, keyed by its path relative to `src/` (Vite glob, raw text). */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../src/**/*.{ts,tsx}', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  ).map(([path, text]) => [path.replace('../../src/', ''), text]),
);

/**
 * Files that only hold attribution, licence and documentation links (rendered as
 * hyperlinks or written into export metadata), never fetched by the app.
 */
const LINK_ONLY_FILES = new Set(['data/sources.ts', 'privacy/recipients.ts', 'support/links.ts']);

/** Origins that appear in `src/` but are not fetched at runtime. */
const NOT_FETCHED: Record<string, string> = {
  'https://openstreetmap.org': 'attribution text in the PDF report',
  'https://opensite.arch': 'Rhino 3DM file metadata URL',
};

/** Origins of `https://` URLs in code, ignoring `//` and `*` comment lines. */
function originsIn(text: string): string[] {
  const code = text
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  return [...code.matchAll(/https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?=[/'"`:?$]|\s)/gi)].map(
    (m) => new URL(m[0]).origin,
  );
}

describe('CSP data origins', () => {
  it('covers every runtime URL origin used in src/', () => {
    const missing: string[] = [];
    for (const [rel, text] of Object.entries(SOURCES)) {
      if (LINK_ONLY_FILES.has(rel)) continue;
      for (const origin of originsIn(text)) {
        if (
          !DATA_ORIGINS.includes(origin) &&
          origin !== TURNSTILE_ORIGIN &&
          !(origin in NOT_FETCHED)
        ) {
          missing.push(`${origin} (${rel})`);
        }
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });

  it('detects the origins it is meant to check', () => {
    // Guard against the scan silently matching nothing.
    expect(Object.keys(SOURCES).length).toBeGreaterThan(20);
    const scanned = new Set(Object.values(SOURCES).flatMap(originsIn));
    expect(scanned.has('https://tiles.openfreemap.org')).toBe(true);
    expect(scanned.has('https://archive-api.open-meteo.com')).toBe(true);
  });

  it('lists only https origins without paths', () => {
    for (const origin of DATA_ORIGINS) {
      expect(new URL(origin).origin).toBe(origin);
      expect(origin.startsWith('https://')).toBe(true);
    }
  });
});
