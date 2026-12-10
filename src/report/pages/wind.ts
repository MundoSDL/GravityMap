// src/report/pages/wind.ts
// Sheet 9: the wind rose for the year and for each season. The data is one year of Open-Meteo's
// ERA5 reanalysis; the page fetches it when the app has not (it is cached after the first fetch).
import { loadWindRoseForLocation, WIND_SPEED_CLASSES } from '../../analysis/wind';
import { windNote } from '../../analysis/design-notes';
import { windRose } from '../charts';
import { kvRows, legendRow, noteBlock, panel } from '../draw';
import { txt } from '../font';
import { registerReportPage } from '../registry';
import { C } from '../style';
import { resultKey, type WindRoseData } from '../types';
import { BODY, GAP, meanWindSpeed, noteText, num, pct, prevailingShare } from './shared';

type Season = 'DJF' | 'MAM' | 'JJA' | 'SON';
const SEASONS: ReadonlyArray<[Season, string]> = [
  ['DJF', 'Winter (Dec to Feb)'],
  ['MAM', 'Spring (Mar to May)'],
  ['JJA', 'Summer (Jun to Aug)'],
  ['SON', 'Autumn (Sep to Nov)'],
];

interface WindData {
  annual: WindRoseData | null;
  seasons: Partial<Record<Season, WindRoseData>>;
}
const WIND = resultKey<WindData>('report:wind');

registerReportPage({
  id: 'wind',
  order: 900,
  title: 'Wind',
  sources: ['open-meteo'],
  async prepare(ctx) {
    const { input, model } = ctx;
    let annual: WindRoseData | null = input.windRose ?? model.analysis.wind ?? null;
    const seasons: Partial<Record<Season, WindRoseData>> = { ...input.seasonalWindRoses };
    if (!input.offline) {
      const { lat, lon } = model.origin;
      const want: Array<Season | 'annual'> = [];
      if (!annual) want.push('annual');
      for (const [s] of SEASONS) if (!seasons[s]) want.push(s);
      const done = await Promise.allSettled(
        want.map((s) => loadWindRoseForLocation(lat, lon, s, AbortSignal.timeout(25_000))),
      );
      done.forEach((r, i) => {
        if (r.status !== 'fulfilled') return;
        const s = want[i]!;
        if (s === 'annual') annual = r.value.windRose;
        else seasons[s] = r.value.windRose;
      });
    }
    ctx.setResult(WIND, { annual, seasons });
  },
  availability: (ctx) =>
    ctx.result(WIND)?.annual
      ? true
      : {
          reason: 'No wind data was available.',
          hint: 'The wind rose comes from Open-Meteo and needs a connection. Open the Analysis tab, choose Wind and let the rose load, then make the report again.',
        },
  render(ctx, doc) {
    const data = ctx.result(WIND)!;
    const annual = data.annual!;
    const leftW = 118;

    // Annual rose.
    const p1 = panel(doc, { x: BODY.x, y: BODY.y, w: leftW, h: BODY.h }, 'Wind rose, whole year');
    windRose(doc, p1.x + p1.w / 2, p1.y + 47, 40, annual);
    legendRow(
      doc,
      WIND_SPEED_CLASSES.map((c) => ({ label: c.label.replace('–', ' to '), color: c.color })),
      p1.x + 2,
      p1.y + 98,
      p1.x + p1.w,
      4.2,
    );
    txt(doc, 'Petals point to where the wind comes from. Length is the share of hours.', p1.x, p1.y + 109, { size: 4.8, color: C.muted, maxWidth: p1.w });
    const share = prevailingShare(annual);
    kvRows(
      doc,
      p1.x,
      p1.y + 116,
      p1.w,
      [
        ['Prevailing direction', `${annual.prevailingDirection} · ${pct(share)} of hours`],
        ['Calm hours', `${num(annual.calmPercent, 1)} %`],
        ['Mean speed', `${num(meanWindSpeed(annual), 1)} m/s`],
        ['Data', `ERA5 reanalysis, year ${annual.year}`],
      ],
      { rowH: 5.2, size: 6.2 },
    );
    const dn = noteText(windNote(annual));
    if (dn) noteBlock(doc, p1.x, p1.y + 139, p1.w, 'Design note', dn, { maxLines: 3 });

    // Seasons.
    const gx = BODY.x + leftW + GAP;
    const gw = BODY.w - leftW - GAP;
    const cw = (gw - GAP) / 2;
    const ch = (BODY.h - GAP) / 2;
    SEASONS.forEach(([key, label], i) => {
      const box = { x: gx + (i % 2) * (cw + GAP), y: BODY.y + Math.floor(i / 2) * (ch + GAP), w: cw, h: ch };
      const p = panel(doc, box, label);
      const rose = data.seasons[key];
      if (!rose) {
        txt(doc, 'Not loaded', p.x + p.w / 2, p.y + p.h / 2, { size: 6.2, color: C.muted, align: 'center' });
        return;
      }
      windRose(doc, p.x + p.w / 2, p.y + 36, 29, rose, { rings: false });
      txt(doc, `Prevailing ${rose.prevailingDirection} · ${pct(prevailingShare(rose))}`, p.x, p.y + p.h - 5.4, { size: 6, weight: 'medium' });
      txt(doc, `Calm ${num(rose.calmPercent, 1)} %  ·  mean ${num(meanWindSpeed(rose), 1)} m/s`, p.x, p.y + p.h - 1.6, { size: 5.4, color: C.muted });
    });
  },
});
