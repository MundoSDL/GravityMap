// tests/unit/report-pages.test.ts
// The site report is built from registered pages: order, numbering, "Not run" sheets, pages that
// features add later, and the findings and sources they draw on.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sunSamplesForDay } from '../../src/analysis/facade-radiation';
import { buildReport, createContext } from '../../src/report/build';
import { keyFindings } from '../../src/report/findings';
import { makeViewport, NICE_SCALES } from '../../src/report/geom';
import { sanitizePdfText } from '../../src/report/font';
import { reportSources } from '../../src/report/pages/sources';
import { listReportPages, registerReportPage, unregisterReportPage } from '../../src/report/registry';
import { clearPublishedResults, publishedResultsFor, publishReportResult, WALK_RESULT } from '../../src/report/results';
import { ensureNoise, ensureSkyView, ensureSunHours, ensureFacade, sunHoursOnSite } from '../../src/report/analyses';
import { drawFooterText } from '../../src/report/frame';
import { buildFullReportInput, buildSampleSite } from './fixtures/report-site';

const BUILT_IN = [
  'cover',
  'key-figures',
  'figure-ground',
  'walkshed',
  'terrain',
  'sun-shadows',
  'sun-hours',
  'sky-shade',
  'wind',
  'climate',
  'noise',
  'sections',
  'sources',
];

afterEach(() => {
  unregisterReportPage('thermal-comfort');
  unregisterReportPage('broken-render');
  unregisterReportPage('broken-prepare');
  clearPublishedResults();
});

describe('report page registry', () => {
  it('lists the thirteen built-in pages in report order', async () => {
    await buildReport(buildFullReportInput());
    // The sketch notes sheet is registered too, but only drawn when something was sketched.
    const registered = [...BUILT_IN];
    registered.splice(registered.indexOf('sources'), 0, 'sketches');
    expect(listReportPages().map((p) => p.id)).toEqual(registered);
    const orders = listReportPages().map((p) => p.order);
    expect([...orders].sort((a, b) => a - b)).toEqual(orders);
    expect(new Set(BUILT_IN).size).toBe(13);
  });

  it('adds a page from a feature between the others and renumbers the sheets', async () => {
    registerReportPage({
      id: 'thermal-comfort',
      order: 1050,
      title: 'Thermal comfort',
      sources: ['open-meteo'],
      render: () => ({ scale: 'n/a' }),
    });
    const built = await buildReport(buildFullReportInput());
    expect(built.errors).toEqual([]);
    expect(built.plan).toHaveLength(14);
    const ids = built.plan.map((p) => p.id);
    expect(ids.indexOf('thermal-comfort')).toBe(ids.indexOf('noise') + 1);
    expect(ids.at(-1)).toBe('sources');
    expect(built.plan.map((p) => p.sheet)).toEqual(
      Array.from({ length: 14 }, (_, i) => `A-${String(i + 1).padStart(2, '0')}`),
    );
    // Listed on the cover, numbered in the footer, and its source credited on the last sheet.
    expect(built.text[0]).toContain('Thermal comfort');
    built.text.forEach((lines, i) => expect(lines.some((l) => l.includes(`Page ${i + 1} of 14`))).toBe(true));
    const thermal = built.plan.find((p) => p.id === 'thermal-comfort')!;
    const sources = reportSources(built.plan, []);
    expect(sources.find((s) => s.id === 'open-meteo')?.pages).toContain(thermal.number);
  });

  it('replaces a page registered twice under one id', () => {
    registerReportPage({ id: 'thermal-comfort', order: 1050, title: 'First', render: () => undefined });
    registerReportPage({ id: 'thermal-comfort', order: 1050, title: 'Second', render: () => undefined });
    expect(listReportPages().filter((p) => p.id === 'thermal-comfort').map((p) => p.title)).toEqual(['Second']);
    expect(unregisterReportPage('thermal-comfort')).toBe(true);
    expect(unregisterReportPage('thermal-comfort')).toBe(false);
  });

  it('keeps the report going when one page fails to draw or to prepare', async () => {
    registerReportPage({
      id: 'broken-render',
      order: 1060,
      title: 'Broken render',
      render: () => {
        throw new Error('boom in render');
      },
    });
    registerReportPage({
      id: 'broken-prepare',
      order: 1070,
      title: 'Broken prepare',
      prepare: () => {
        throw new Error('boom in prepare');
      },
      render: () => undefined,
    });
    const spy = console.error;
    const warn = console.warn;
    console.error = () => undefined;
    console.warn = () => undefined;
    try {
      const built = await buildReport(buildFullReportInput());
      expect(built.plan).toHaveLength(15);
      expect(built.errors).toEqual([{ id: 'broken-render', message: 'boom in render' }]);
      const prepared = built.plan.find((p) => p.id === 'broken-prepare')!;
      expect(prepared.ready).toBe(false);
      expect(built.text[prepared.number - 1]).toContain('boom in prepare');
      // Every other sheet is still there.
      expect(built.plan.filter((p) => p.ready)).toHaveLength(14);
    } finally {
      console.error = spy;
      console.warn = warn;
    }
  });
});

describe('the full report', () => {
  it('draws all thirteen sheets when every study has data, without errors', async () => {
    const built = await buildReport(buildFullReportInput());
    expect(built.errors).toEqual([]);
    expect(built.plan).toHaveLength(13);
    expect(built.plan.every((p) => p.ready)).toBe(true);
    expect(built.plan.map((p) => p.id)).toEqual(BUILT_IN);
    // Sheets are numbered A-01 … A-13 and the last page says so.
    expect(built.plan[12]!.sheet).toBe('A-13');
    expect(built.text[12]!.some((l) => l.includes('Page 13 of 13'))).toBe(true);
    // Every sheet carries text, and the sheets with a plan give a scale.
    built.text.forEach((lines) => expect(lines.length).toBeGreaterThan(8));
    const scales = built.text.map((lines) => lines.find((l) => l.startsWith('Scale 1:')));
    expect(scales[0]).toMatch(/^Scale 1:[\d,]+ @ A4L/);
    expect(scales[1]).toBeUndefined();
  });

  it('writes the findings as numbers without advice', async () => {
    const input = buildFullReportInput();
    const ctx = createContext(input);
    ensureSunHours(ctx);
    ensureSkyView(ctx);
    ensureNoise(ctx);
    ensureFacade(ctx);
    const lines = keyFindings(ctx);
    const text = lines.join('\n');
    expect(text).toMatch(/Footprint coverage \d+ %, open share \d+ %/);
    expect(text).toMatch(/Direct sun on 21 Dec 2026: [\d.]+ h average; \d+ % of open ground under 4 h/);
    expect(text).toMatch(/Prevailing wind W, \d+ % of hours\. Mean 4\.0 m\/s\./);
    expect(text).toMatch(/Fall across the site \d+ m, mean slope \d+ %/);
    expect(text).toMatch(/Estimated daytime street noise \d+ to \d+ dB\(A\)/);
    expect(text).toMatch(/Mean sky view factor [\d.]+/);
    expect(text).toMatch(/Streets within a 10-minute walk/);
    expect(text).not.toMatch(/\b(should|consider|recommend|avoid|better|ideal|good|poor)\b/i);
    // The same lines are on page 2.
    const built = await buildReport(input);
    for (const line of lines) expect(built.text[1]).toContain(line);
  });

  it('leaves a finding out when its study has no result', () => {
    const input = { ...buildFullReportInput(), windRose: null, terrain: null, results: new Map(), offline: true };
    input.model.terrain = undefined;
    const lines = keyFindings(createContext(input));
    expect(lines.join('\n')).not.toMatch(/wind|Fall across|walk/i);
    expect(lines[0]).toMatch(/^Footprint coverage/);
  });

  it('says the climate record could not be loaded in plain words, not with the raw service error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })));
    try {
      const input = { ...buildFullReportInput(), results: new Map<string, unknown>(), offline: false };
      const built = await buildReport(input);
      const climate = built.plan.find((p) => p.id === 'climate')!;
      expect(climate.ready).toBe(false);
      const text = built.text[climate.number - 1]!.join('\n');
      expect(text).not.toContain('HTTP 429');
      expect(text).toContain('Open-Meteo');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the Not run sheets in the contents and out of the credits', async () => {
    const input = { ...buildFullReportInput(), results: new Map<string, unknown>() };
    const built = await buildReport(input);
    expect(built.plan.filter((p) => !p.ready).map((p) => p.id)).toEqual(['walkshed', 'climate', 'sections']);
    expect(built.text[0]).toContain('Not run');
    const used = reportSources(built.plan, []);
    expect(used.find((s) => s.id === 'overture-places')).toBeUndefined();
  });
});

describe('sun hours on the site', () => {
  it('measures the open ground inside the site', () => {
    const ctx = createContext(buildFullReportInput());
    ensureSunHours(ctx);
    const s = sunHoursOnSite(ctx)!;
    expect(s.cells).toBeGreaterThan(20);
    expect(s.mean).toBeGreaterThan(0);
    expect(s.mean).toBeLessThanOrEqual(s.maxPossible);
    expect(s.bands.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    // 21 December in Amman: about 10 hours of daylight.
    expect(s.maxPossible).toBeGreaterThan(9);
    expect(s.maxPossible).toBeLessThan(11);
    expect(sunSamplesForDay('2026-12-21', 31.95, 35.92).length).toBeGreaterThan(100);
  });
});

describe('published results', () => {
  it('are kept per site and removed with null', () => {
    const data = { walkshed: {} as never, places: null, loadedOnly: false };
    publishReportResult(WALK_RESULT, 'site-a', data);
    expect(publishedResultsFor('site-a').get(WALK_RESULT.id)).toBe(data);
    expect(publishedResultsFor('site-b').size).toBe(0);
    publishReportResult(WALK_RESULT, 'site-a', null);
    expect(publishedResultsFor('site-a').size).toBe(0);
  });

  it('feed a page: the walkshed sheet is drawn once it is published', async () => {
    const base = buildFullReportInput();
    const walk = base.results!.get(WALK_RESULT.id);
    publishReportResult(WALK_RESULT, base.model.id, walk as never);
    const built = await buildReport({ ...base, results: publishedResultsFor(base.model.id) });
    expect(built.plan.find((p) => p.id === 'walkshed')?.ready).toBe(true);
  });
});

describe('plan geometry and text', () => {
  it('fits a plan to its box at a round scale', () => {
    const vp = makeViewport({ x: 10, y: 20, w: 100, h: 80 }, { minX: -150, minY: -100, maxX: 150, maxY: 100 });
    expect(NICE_SCALES).toContain(vp.scale);
    // At that scale the whole extent fits the box.
    expect(300 * vp.mmPerM).toBeLessThanOrEqual(100);
    expect(200 * vp.mmPerM).toBeLessThanOrEqual(80);
    expect(vp.scaleLabel).toBe(`1:${new Intl.NumberFormat('en-US').format(vp.scale)}`);
    const [cx, cy] = vp.pt(0, 0);
    expect(cx).toBeCloseTo(60, 6);
    expect(cy).toBeCloseTo(60, 6);
  });

  it('cleans text to what Montserrat can draw', () => {
    expect(sanitizePdfText('Σ 5 ≥ 3 → 4 – ok')).toBe('Sum 5 >= 3 -> 4 – ok');
    expect(sanitizePdfText('A–A′ · 20 °C, café')).toBe('A–A′ · 20 °C, café');
    expect(sanitizePdfText('مرحبا 😀 hello')).toBe('  hello');
  });

  it('gives the footer text with and without a scale', () => {
    expect(drawFooterText({ scale: '1:2,500', page: 3, total: 12 })).toBe('Scale 1:2,500 @ A4L  ·  Page 3 of 12');
    expect(drawFooterText({ scale: 'n/a', page: 2, total: 12 })).toBe('Page 2 of 12');
  });

  it('builds a site without terrain and still makes a report', async () => {
    const model = buildSampleSite({ noTerrain: true });
    const input = { ...buildFullReportInput(model), terrain: null };
    const built = await buildReport(input);
    expect(built.errors).toEqual([]);
    expect(built.plan.find((p) => p.id === 'terrain')?.ready).toBe(false);
  });
});
