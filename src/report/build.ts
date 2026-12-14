// src/report/build.ts
// Makes the report: works out what each registered page needs, plans the page numbers, then
// draws every sheet. A page whose study was not run becomes a "Not run" sheet (or is left out),
// and a page that fails to draw does not stop the others.
import { siteToLocal } from '../analysis/metrics';
import { rect } from './draw';
import { drawFooter, drawHeader } from './frame';
import { applyFont, paragraph, registerReportFonts, startTextLog, txt } from './font';
import { parseAnalysisYear, generateSiteReportMetrics } from './metrics';
import { ensureBuiltInPages } from './pages';
import { listReportPages } from './registry';
import { C, PAGE } from './style';
import type {
  Availability,
  PdfDoc,
  PlannedPage,
  ReportContext,
  ReportPage,
  ResultKey,
  SiteReportInput,
} from './types';

export interface BuiltReport {
  doc: PdfDoc;
  plan: PlannedPage[];
  /** The text drawn on each page, in order, for tests and the page index. */
  text: string[][];
  /** Pages that threw while drawing: id and message. */
  errors: Array<{ id: string; message: string }>;
}

export function createContext(input: SiteReportInput): ReportContext {
  const { model } = input;
  const year = parseAnalysisYear(input.analysisDateISO ?? model.analysis.sun?.dateIso ?? model.createdAt);
  const dateIso = input.analysisDateISO ?? model.analysis.sun?.dateIso ?? `${year}-12-21`;
  const store = new Map<string, unknown>(input.results ?? []);
  return {
    input,
    model,
    metrics: generateSiteReportMetrics(input),
    year,
    dateIso,
    local: siteToLocal(model),
    plan: [],
    result: <T>(key: ResultKey<T>) => store.get(key.id) as T | undefined,
    setResult: <T>(key: ResultKey<T>, value: T) => {
      store.set(key.id, value);
    },
  };
}

async function resolve(
  page: ReportPage,
  ctx: ReportContext,
): Promise<Availability> {
  try {
    await page.prepare?.(ctx);
  } catch (err) {
    console.warn(`Report page "${page.id}" could not prepare its data`, err);
    return {
      reason: 'The data for this page could not be worked out.',
      hint: err instanceof Error ? err.message : 'Run the study again, then remake the report.',
    };
  }
  return page.availability ? page.availability(ctx) : true;
}

/** A sheet for a page whose study was not run. */
function drawNotRun(doc: PdfDoc, reason: string, hint: string): void {
  const cx = PAGE.w / 2;
  const cy = 98;
  rect(doc, { x: cx - 70, y: cy - 24, w: 140, h: 48 }, C.bg, C.linePanel, 0.2, 2);
  txt(doc, 'NOT RUN', cx, cy - 10, { size: 6, color: C.clay, charSpace: 0.3, align: 'center', weight: 'medium' });
  applyFont(doc, { size: 10, weight: 'medium' });
  txt(doc, reason, cx, cy, { size: 9, weight: 'medium', align: 'center', maxWidth: 128 });
  paragraph(doc, hint, cx - 62, cy + 8, 124, { size: 6.6, color: C.muted, lineH: 3.4, align: 'left' });
}

export async function buildReport(input: SiteReportInput): Promise<BuiltReport> {
  ensureBuiltInPages();
  const { jsPDF } = await import('jspdf');
  const ctx = createContext(input);

  const registered = listReportPages();
  const resolved: Array<{ page: ReportPage; availability: Availability }> = [];
  for (const page of registered) {
    resolved.push({ page, availability: await resolve(page, ctx) });
  }
  const policy = input.missingPages ?? 'placeholder';
  const kept = resolved.filter(
    (r) => r.availability === true || (policy === 'placeholder' && !r.page.optional),
  );

  ctx.plan = kept.map(({ page, availability }, i) => ({
    id: page.id,
    number: i + 1,
    sheet: `A-${String(i + 1).padStart(2, '0')}`,
    title: page.title,
    ready: availability === true,
    sources: page.sources ?? [],
  }));

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  registerReportFonts(doc);
  const log = startTextLog(doc);
  doc.setProperties({
    title: `${input.projectTitle} - site report`,
    subject: 'Site analysis report',
    creator: 'GravityMap',
    keywords: 'site analysis, GravityMap',
  });

  const text: string[][] = [];
  const errors: BuiltReport['errors'] = [];
  const total = kept.length;
  kept.forEach(({ page, availability }, i) => {
    if (i > 0) doc.addPage('a4', 'landscape');
    const planned = ctx.plan[i]!;
    const mark = log.length;
    rect(doc, { x: 0, y: 0, w: PAGE.w, h: PAGE.h }, C.paper, null);
    drawHeader(doc, {
      sheet: planned.sheet,
      title: page.title,
      projectTitle: input.projectTitle,
      origin: ctx.model.origin,
    });
    let scale = 'n/a';
    try {
      if (availability === true) {
        const out = page.render(ctx, doc, { number: planned.number, total, sheet: planned.sheet });
        if (out?.scale) scale = out.scale;
      } else {
        drawNotRun(doc, availability.reason, availability.hint);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Report page "${page.id}" failed to draw`, err);
      errors.push({ id: page.id, message });
      drawNotRun(doc, 'This page could not be drawn.', message);
    }
    drawFooter(doc, { scale, page: planned.number, total });
    text.push(log.slice(mark));
  });
  return { doc, plan: ctx.plan, text, errors };
}
