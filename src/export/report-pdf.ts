// src/export/report-pdf.ts
// The site report PDF (A4 landscape). The report is built from registered pages (src/report/pages);
// this module keeps the export entry points and the names other code and tests import.
import { buildReport } from '../report/build';
import { generateSiteReportMetrics, getSourceMetadata, REPORT_DISCLAIMER_TEXT } from '../report/metrics';
import type {
  SiteReportComputedMetrics,
  SiteReportInput,
  SunAnalysisResult,
  SunHoursGrid,
  WindRoseData,
} from '../report/types';

export { generateSiteReportMetrics, getSourceMetadata, REPORT_DISCLAIMER_TEXT };
export type { SiteReportComputedMetrics, SiteReportInput, SunAnalysisResult, SunHoursGrid, WindRoseData };

/**
 * Makes the report and returns the PDF bytes: A4 landscape, one sheet per registered page whose
 * study has run (a "Not run" sheet for the others unless `missingPages` is 'omit').
 */
export async function exportSiteReportPdfBytes(input: SiteReportInput): Promise<Uint8Array> {
  const { doc } = await buildReport(input);
  return new Uint8Array(doc.output('arraybuffer'));
}

export async function exportSiteReportPdfBlob(input: SiteReportInput): Promise<Blob> {
  const bytes = await exportSiteReportPdfBytes(input);
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
