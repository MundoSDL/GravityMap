import { describe, expect, it } from 'vitest';

// Phase 10: each analysis tool's code loads only when its tab or section is opened.
const sources = import.meta.glob('../../src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('analysis tools are lazy-loaded', () => {
  it('no module statically imports a tool panel from src/ui/analysis/', () => {
    const offenders = Object.entries(sources)
      .filter(([path]) => !path.includes('/src/ui/analysis/'))
      .filter(([, text]) =>
        /^\s*import[^;]*from\s+['"][^'"]*\/analysis\/[A-Z][^'"]*Panel['"]/m.test(text),
      )
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
