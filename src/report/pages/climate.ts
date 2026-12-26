// src/report/pages/climate.ts
// Sheet 10: the climate of the place by month: rain and rainy days, humidity and temperature,
// averaged over ten years of Open-Meteo's ERA5 record. The page fetches the record when the app
// has not (it is cached after the first fetch).
import { climateNote, loadClimateNormals, NORMALS_YEARS, type ClimateNormals } from '../../analysis/climate-normals';
import { rainBars, monthLine, rangeBars } from '../charts';
import { kvRows, noteBlock, panel, hint } from '../draw';
import { txt } from '../font';
import { registerReportPage } from '../registry';
import { C } from '../style';
import { resultKey } from '../types';
import { BODY, GAP, noteText, num } from './shared';

export const CLIMATE = resultKey<ClimateNormals>('report:climate');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = (m: number) => MONTHS[m - 1] ?? '';

registerReportPage({
  id: 'climate',
  order: 950,
  title: 'Rain and humidity',
  sources: ['open-meteo'],
  async prepare(ctx) {
    if (ctx.result(CLIMATE) || ctx.input.offline) return;
    const { lat, lon } = ctx.model.origin;
    try {
      ctx.setResult(CLIMATE, await loadClimateNormals(lat, lon, AbortSignal.timeout(30_000)));
    } catch {
      // Left unset: `availability` then says the record could not be loaded, in plain words,
      // instead of the page showing a raw service error such as "Open-Meteo HTTP 429".
    }
  },
  availability: (ctx) =>
    ctx.result(CLIMATE)
      ? true
      : {
          reason: 'No climate record was available.',
          hint: 'The climate record comes from Open-Meteo and needs a connection, and the service may be busy. Make the report again in a little while.',
        },
  render(ctx, doc) {
    const n = ctx.result(CLIMATE)!;
    const leftW = 188;
    const h1 = 62;
    const h2 = (BODY.h - h1 - 2 * GAP) / 2;
    // Room under the month letters for a caption (`caption` true), clear of the panel's edge.
    const chartBox = (p: { x: number; y: number; w: number; h: number }, caption = false) => ({
      x: p.x + 6,
      y: p.y + 5.5,
      w: p.w - 8,
      h: p.h - (caption ? 15 : 11),
    });
    const captionAt = (p: { x: number; y: number; w: number; h: number }, text: string) =>
      txt(doc, text, p.x + 2, p.y + p.h - 1.6, { size: 4.6, color: C.muted, maxWidth: p.w - 4 });

    const p1 = panel(doc, { x: BODY.x, y: BODY.y, w: leftW, h: h1 }, 'Rain by month, mm');
    rainBars(doc, chartBox(p1, true), n.months, '#2f7fb8');
    captionAt(p1, 'Bars: average rain of the month. Thin line: driest to wettest year. Figure above: average rainy days (1 mm or more).');

    const p2 = panel(doc, { x: BODY.x, y: BODY.y + h1 + GAP, w: leftW, h: h2 }, 'Humidity by month, %');
    monthLine(doc, chartBox(p2), n.months.map((m) => m.humidity), '#2a9d8f');
    const p3 = panel(doc, { x: BODY.x, y: BODY.y + h1 + GAP + h2 + GAP, w: leftW, h: h2 }, 'Temperature by month, °C');
    rangeBars(doc, chartBox(p3, true), n.months, C.clay);
    captionAt(p3, 'Bars: average night low to average afternoon high. Mark: mean.');

    const rx = BODY.x + leftW + GAP;
    const rw = BODY.w - leftW - GAP;
    const wet = month(n.wettestMonth);
    const dry = month(n.driestMonth);
    const rain = n.months;
    const noteH = 46;
    const p4 = panel(doc, { x: rx, y: BODY.y, w: rw, h: BODY.h - noteH - GAP }, 'Climate at the site');
    const yy = kvRows(
      doc,
      p4.x,
      p4.y + 2.6,
      p4.w,
      [
        ['Rain in a year', `${num(n.annual.rainMm)} mm`],
        ['Rainy days in a year', num(n.annual.wetDays)],
        ['Mean humidity', n.annual.humidity === null ? 'not available' : `${num(n.annual.humidity)} %`],
        ['Mean temperature', n.annual.tempMeanC === null ? 'not available' : `${num(n.annual.tempMeanC, 1)} °C`],
        ['Wettest month', `${wet}, ${num(rain[n.wettestMonth - 1]!.rainMm)} mm`],
        ['Driest month', `${dry}, ${num(rain[n.driestMonth - 1]!.rainMm)} mm`],
        ['Wettest three months', `${month(n.wetSeason.startMonth)} to ${month(((n.wetSeason.startMonth + 1) % 12) + 1)}, ${num(n.wetSeason.share * 100)} %`],
        ['Data', `ERA5, ${n.fromYear} to ${n.toYear}`],
      ],
      { rowH: 5.2, size: 6.2 },
    );
    const note = noteText(climateNote(n, month));
    if (note) noteBlock(doc, p4.x, yy + 1.5, p4.w, 'Design note', note, { maxLines: 8 });

    const p5 = panel(doc, { x: rx, y: BODY.y + BODY.h - noteH, w: rw, h: noteH }, 'What this is');
    hint(
      doc,
      `Averages of the last ${NORMALS_YEARS} full years of Open-Meteo's ERA5 reanalysis, on a grid about 25 km wide, in the local time zone of the place. ` +
        'A rainy day has 1 mm of rain or more. Rain can differ a lot over a few kilometres and in single years (see the thin lines), ' +
        'so use it to compare seasons and places, and ask the local weather service for design rainfall before sizing drainage.',
      p5.x,
      p5.y + 3,
      p5.w,
      { size: 5.6 },
    );
    return { scale: 'n/a' };
  },
});
