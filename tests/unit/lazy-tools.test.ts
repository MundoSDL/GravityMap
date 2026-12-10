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

  // v0.22.0: the Fabricate tab's code (the sheet planner and writers) loads when the tab opens.
  it('no module statically imports the Fabricate panel or its planner', () => {
    const offenders = Object.entries(sources)
      .filter(([path]) => !/\/src\/(ui\/FabricatePanel|state\/fabricate)\.tsx?$/.test(path))
      .filter(([, text]) =>
        /^\s*import[^;]*from\s+['"][^'"]*\/(FabricatePanel|state\/fabricate|export\/fabricate(-files)?)['"]/m.test(
          text,
        ),
      )
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});
