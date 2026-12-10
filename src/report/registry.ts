// src/report/registry.ts
// The list of report pages. A feature that wants a page in the site report registers it here,
// from its own module, and imports that module from src/report/pages/index.ts. The report
// sorts the pages by `order`, numbers them, lists them on the cover and credits their sources.
import type { ReportPage } from './types';

const pages = new Map<string, ReportPage>();

/** Adds a page, or replaces the page with the same id (so a hot reload does not duplicate it). */
export function registerReportPage(page: ReportPage): void {
  pages.set(page.id, page);
}

export function unregisterReportPage(id: string): boolean {
  return pages.delete(id);
}

/** The registered pages in report order (ties by id, so the order never depends on loading). */
export function listReportPages(): ReportPage[] {
  return [...pages.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
