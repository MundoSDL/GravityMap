// src/report/pages/sources.ts
// The last sheet: every data source behind the report with its provider, licence and the pages
// it feeds, then how the numbers are made and a notice to verify before design decisions. The
// list is built from the pages that are in the report plus the sources the site was loaded from.
import { getAttributionsForSources } from '../../data/sources';
import { paragraph, txt, wrap } from '../font';
import { panel, table, type Column } from '../draw';
import { canonicalizeSourceId, getSourceMetadata } from '../metrics';
import { registerReportPage } from '../registry';
import { C } from '../style';
import { BODY, GAP } from './shared';

/** Sources in report order: first by the first page that uses them, then the rest by name. */
export function reportSources(
  plan: ReadonlyArray<{ number: number; ready: boolean; sources: readonly string[] }>,
  siteSources: readonly string[],
): Array<{ id: string; pages: number[] }> {
  const pagesOf = new Map<string, number[]>();
  for (const p of plan) {
    if (!p.ready) continue;
    for (const raw of p.sources) {
      const id = canonicalizeSourceId(raw);
      const list = pagesOf.get(id) ?? [];
      if (!list.includes(p.number)) list.push(p.number);
      pagesOf.set(id, list);
    }
  }
  const rest = [...new Set(siteSources.map(canonicalizeSourceId))].filter((id) => !pagesOf.has(id)).sort();
  return [
    ...[...pagesOf.entries()].sort((a, b) => a[1][0]! - b[1][0]!).map(([id, pages]) => ({ id, pages })),
    ...rest.map((id) => ({ id, pages: [] as number[] })),
  ];
}

registerReportPage({
  id: 'sources',
  order: 1200,
  title: 'Sources, licences and notice',
  render(ctx, doc) {
    const list = reportSources(ctx.plan, ctx.model.sourcesUsed);
    const noticeH = 52;
    const tableH = BODY.h - noticeH - GAP;
    const p1 = panel(doc, { x: BODY.x, y: BODY.y, w: BODY.w, h: tableH }, 'Data sources');
    const rowH = Math.max(5.2, Math.min(8.2, (p1.h - 8) / Math.max(1, list.length)));
    const two = rowH >= 7;
    const cols: Column[] = [
      { label: 'Source', w: 70 },
      { label: 'Provider and credit', w: 100 },
      { label: 'Licence', w: 46 },
      { label: 'Commercial use', w: 24 },
      { label: 'Used on pages', w: p1.w - 240, align: 'right' },
    ];
    // Header and rules from table(); the second line of each row is drawn on top.
    const rows = list.map(({ id, pages }) => {
      const s = getSourceMetadata(id);
      return [
        s.name,
        s.provider,
        s.license,
        (s.commercialUseAllowed ?? s.commercialUse) ? 'Yes' : 'No',
        pages.length ? pages.join(', ') : '-',
      ];
    });
    table(doc, p1.x, p1.y + 3, cols, rows, { rowH, size: 6, boldFirst: true, ruleAt: two ? 4.7 : 1.5 });
    if (two) {
      list.forEach(({ id }, i) => {
        const s = getSourceMetadata(id);
        const y = p1.y + 3 + rowH + 0.4 + i * rowH + 2.6;
        txt(doc, s.id, p1.x, y, { size: 4.6, color: C.muted });
        const credit = wrap(doc, s.attribution, cols[1]!.w - 2, { size: 4.6 })[0] ?? '';
        txt(doc, credit, p1.x + cols[0]!.w, y, { size: 4.6, color: C.muted, maxWidth: cols[1]!.w - 2 });
      });
    }

    // Method and notice.
    const y2 = BODY.y + tableH + GAP;
    const half = (BODY.w - GAP) / 2;
    const p2 = panel(doc, { x: BODY.x, y: y2, w: half, h: noticeH }, 'How the numbers are made');
    const method = [
      'Coordinates: features are stored in WGS84 and projected to the local metric UTM zone (in Jordan the national grid, EPSG:28193, is shown too).',
      'Building heights: a measured height, else the floor count times 3.2 m, else a typical height for the class, else 9 m.',
      'Terrain: contours and slope come from AWS Terrarium elevation tiles; slope by Horn’s method.',
      'Sun: positions by SunCalc in the site’s local time zone, including daylight saving.',
      'Wind: one year of ERA5 reanalysis from Open-Meteo, not a long-term average.',
      'Rain and humidity: the average of ten years of ERA5 daily values from Open-Meteo.',
      'Noise and facade sunlight are quick estimates from road class and a clear sky.',
    ];
    let yy = p2.y + 2.8;
    for (const m of method) {
      yy = paragraph(doc, `• ${m}`, p2.x, yy, p2.w, { size: 5.4, lineH: 2.6 }) + 0.7;
    }
    const p3 = panel(doc, { x: BODY.x + half + GAP, y: y2, w: half, h: noticeH }, 'Notice');
    yy = paragraph(
      doc,
      'This report is made from open data that can be incomplete, out of date or wrong in places, and from simple models. ' +
        'Verify every figure against a survey and the rules that apply before you rely on it for a design, permit or purchase. ' +
        'Heights and floor areas are estimates. Section drawings and plans are not survey drawings.',
      p3.x,
      p3.y + 2.8,
      p3.w,
      { size: 5.6, lineH: 2.8 },
    );
    const credits = getAttributionsForSources(list.map((l) => l.id)).slice(0, 4).join('  |  ');
    paragraph(doc, `Credits: ${credits}`, p3.x, yy + 2, p3.w, { size: 4.6, color: C.muted, lineH: 2.2, maxLines: 6 });
    return { scale: 'n/a' };
  },
});
